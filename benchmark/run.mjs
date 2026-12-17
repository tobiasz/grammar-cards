// Browser benchmark: how long chart cards take from mounting to drawn lines, on the same synthetic data. See
// benchmark/README.md for setup and method.
//
//   node benchmark/run.mjs [--source list|history] [--iterations 20] [--only 10k,100k] [--cpu-slowdown 6] name=bundle.js[@tag] …
//
// Each name=bundle is a card to measure: a chart-grammar-card bundle (the tag is chart-grammar-card, or give @tag for a
// dev build), apexcharts-card.js when the name starts with "apex" (list source only: it reads the data through a
// data_generator) or mini-graph-card-bundle.js when it starts with "mini" (history only). Writes
// benchmark/results/<source>-<time>.json and prints the medians.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const HERE = dirname(fileURLToPath(import.meta.url));

export const SCENARIOS = [
  { name: '1k', cards: 1, series: 1, points: 1000 },
  { name: '10k', cards: 1, series: 1, points: 10000 },
  { name: '50k', cards: 1, series: 5, points: 10000 },
  { name: '100k', cards: 1, series: 5, points: 20000 },
  { name: 'dashboard', cards: 10, series: 2, points: 1000 },
];

const entities = (n) => Array.from({ length: n }, (_, i) => `sensor.bench_${i}`);

/** The config of a card for a scenario: straight lines, no markers, no animation, no accessible description. */
export function cardConfig(card, scenario, source) {
  const ids = entities(scenario.series);
  // mini-graph-card averages states into points_per_hour buckets: as many buckets as points keeps every point.
  if (card.kind === 'mini')
    return {
      type: 'custom:mini-graph-card',
      entities: ids.map((entity) => ({ entity })),
      hours_to_show: 24,
      points_per_hour: Math.ceil(scenario.points / 23),
      height: 240,
      line_width: 2,
      smoothing: false,
      animate: false,
      cache: false,
      show: { name: false, icon: false, state: false, fill: false, points: false, extrema: false },
    };
  if (card.kind === 'apex')
    return {
      type: 'custom:apexcharts-card',
      graph_span: '24h',
      cache: false,
      apex_config: { chart: { height: 240, animations: { enabled: false } }, markers: { size: 0 } },
      series: ids.map((entity) => ({
        entity,
        curve: 'straight',
        stroke_width: 2,
        data_generator: 'return entity.attributes.data.map((p) => [new Date(p.t).getTime(), p.v]);',
      })),
    };
  return {
    type: `custom:${card.tag}`,
    span: '24h',
    height: 240,
    data: { d: source === 'history' ? { history: ids } : { list: ids, attribute: 'data', fields: { t: 't', v: 'v' } } },
    marks: [{ lineY: { data: 'd', x: 't', y: 'v', stroke: 'series' } }],
    accessibility: { description: false, table: false },
  };
}

// The other cards: their element and the data sources they are measured on.
const KINDS = {
  apex: { tag: 'apexcharts-card', sources: ['list'] },
  mini: { tag: 'mini-graph-card', sources: ['history'] },
  grammar: { tag: 'chart-grammar-card', sources: ['list', 'history'] },
};

/** name=bundle.js[@tag] → {name, file, tag, kind, sources}; the kind by the name's start (apex…, mini…). */
export function parseCard(spec) {
  const m = /^([^=]+)=(.+?)(?:@([a-z0-9-]+))?$/.exec(spec);
  if (!m) throw new Error(`not a card: ${spec} (name=bundle.js[@tag])`);
  const kind = m[1].startsWith('apex') ? 'apex' : m[1].startsWith('mini') ? 'mini' : 'grammar';
  return { name: m[1], file: resolve(m[2]), tag: m[3] ?? KINDS[kind].tag, kind, sources: KINDS[kind].sources };
}

export function launch() {
  return chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
    args: ['--enable-precise-memory-info'],
  });
}

/**
 * A fresh page with the card's bundle loaded and the scenario's fake hass ready. cpuSlowdown above 1 then slows the
 * page's CPU that many times (as DevTools does), to stand in for a slower device such as a wall tablet.
 */
export async function cardPage(browser, card, scenario, cpuSlowdown = 1) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`file://${HERE}/page.html`);
  await page.addScriptTag({ path: card.file, type: 'module' });
  await page.waitForFunction((tag) => !!customElements.get(tag), card.tag);
  await page.evaluate(([s, p]) => (window.benchHass = makeHass(s, p)), [scenario.series, scenario.points]);
  if (cpuSlowdown > 1)
    await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: cpuSlowdown });
  return { context, page, errors };
}

async function sample(browser, card, scenario, source, cpuSlowdown) {
  const { context, page, errors } = await cardPage(browser, card, scenario, cpuSlowdown);
  const configs = Array.from({ length: scenario.cards }, () => cardConfig(card, scenario, source));
  const r = await page.evaluate(
    ([tag, c, n]) => runOnce(tag, c, window.benchHass, n),
    [card.tag, configs, scenario.series],
  );
  const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
  const dom = await page.evaluate(() => deepAll(document, '*').length);
  await context.close();
  return { ms: r.ms, lines: r.lines, heapMB: heap && heap / 2 ** 20, dom, errors };
}

function stats(xs) {
  const s = xs.filter((x) => x != null).sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.round(p * (s.length - 1)))];
  return { median: q(0.5), p95: q(0.95), n: s.length };
}

async function main() {
  const args = process.argv.slice(2);
  const option = (name, fallback) => {
    const i = args.indexOf(`--${name}`);
    return i < 0 ? fallback : args.splice(i, 2)[1];
  };
  const source = option('source', 'list');
  const iterations = Number(option('iterations', 20));
  const only = option('only', null)?.split(',');
  const cpuSlowdown = Number(option('cpu-slowdown', 1));
  const cards = args.map(parseCard).filter((c) => c.sources.includes(source));
  if (!cards.length) throw new Error('no cards: name=bundle.js[@tag] …');
  const browser = await launch();
  const results = {
    meta: {
      date: new Date().toISOString(),
      browser: browser.version(),
      node: process.version,
      platform: `${process.platform} ${process.arch}`,
      source,
      iterations,
      cpuSlowdown,
    },
    cards: Object.fromEntries(cards.map((c) => [c.name, c.file.split('/').pop()])),
    scenarios: {},
  };
  for (const scenario of SCENARIOS.filter((s) => !only || only.includes(s.name))) {
    const samples = Object.fromEntries(cards.map((c) => [c.name, []]));
    // One sample of every card per round, the order reversed every other round; the first round warms up.
    for (let round = 0; round <= iterations; round++) {
      for (const card of round % 2 ? [...cards].reverse() : cards) {
        const s = await sample(browser, card, scenario, source, cpuSlowdown);
        if (round > 0) samples[card.name].push(s);
      }
    }
    results.scenarios[scenario.name] = {
      ...scenario,
      cards: Object.fromEntries(
        cards.map(({ name }) => {
          const xs = samples[name];
          return [
            name,
            {
              time: stats(xs.map((x) => x.ms)),
              heapMB: stats(xs.map((x) => x.heapMB)),
              dom: stats(xs.map((x) => x.dom)),
              timeouts: xs.filter((x) => x.ms == null).length,
              errors: [...new Set(xs.flatMap((x) => x.errors))].slice(0, 3),
              raw: xs.map((x) => x.ms),
            },
          ];
        }),
      ),
    };
    const line = cards.map(({ name }) => {
      const { time, timeouts } = results.scenarios[scenario.name].cards[name];
      return `${name} ${time.median?.toFixed(1)} ms (p95 ${time.p95?.toFixed(1)})${timeouts ? ` ${timeouts} timeouts` : ''}`;
    });
    console.log(scenario.name.padEnd(10), line.join(' | '));
  }
  await browser.close();
  mkdirSync(`${HERE}/results`, { recursive: true });
  const slow = cpuSlowdown > 1 ? `-cpu${cpuSlowdown}x` : '';
  const out = `${HERE}/results/${source}${slow}-${results.meta.date.replace(/[:.]/g, '-')}.json`;
  writeFileSync(out, `${JSON.stringify(results, null, 1)}\n`);
  console.log(`→ ${out}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
