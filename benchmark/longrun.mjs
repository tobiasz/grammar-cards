// Long-running behaviour: what a card leaves behind when it is removed, and what live updates cost. See
// benchmark/README.md.
//
//   node benchmark/longrun.mjs [--source list|history] [--cycles 30] [--updates 30] [--every 2000] name=bundle.js …
//
// Cards as in run.mjs. For each card, on 1 series of 10,000 points:
//   leaks:   mount it `cycles` times in one page (each mount replaces the previous card), then remove it; after garbage
//            collection: how many of the removed cards are still in memory, the subscriptions and intervals still
//            open, and the heap after the first and the last mount and after the removal;
//   updates: mount it once, then give it `updates` new states, one every `every` ms (a new value of the sensor, as
//            Home Assistant sends it); how often its line changed, how long that took, the main thread's busy time
//            per update and the heap before and after.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cardConfig, cardPage, launch, parseCard } from './run.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCENARIO = { name: 'longrun', cards: 1, series: 1, points: 10000 };

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const source = option('source', 'list');
const cycles = Number(option('cycles', 30));
const updates = Number(option('updates', 30));
const every = Number(option('every', 2000));
const cards = args.map(parseCard).filter((c) => c.sources.includes(source));
if (!cards.length) throw new Error('no cards: name=bundle.js[@tag] …');

const MB = 2 ** 20;
const median = (xs) => {
  const s = xs.filter((x) => x != null).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

/** Heap in use after a full garbage collection, MB. */
async function heapAfterGc(page, cdp) {
  for (let i = 0; i < 2; i++) {
    await cdp.send('HeapProfiler.collectGarbage');
    await page.evaluate(() => new Promise((r) => setTimeout(r, 50)));
  }
  return (await cdp.send('Runtime.getHeapUsage')).usedSize / MB;
}

async function leaks(browser, card) {
  const { context, page, errors } = await cardPage(browser, card, SCENARIO);
  const cdp = await context.newCDPSession(page);
  const config = cardConfig(card, SCENARIO, source);
  const mount = () => page.evaluate(([t, c]) => runOnce(t, [c], window.benchHass, 1), [card.tag, config]);
  await mount();
  const first = await heapAfterGc(page, cdp);
  for (let i = 1; i < cycles; i++) await mount();
  const last = await heapAfterGc(page, cdp);
  await page.evaluate(() => {
    document.getElementById('host').replaceChildren();
    window.benchCards = [];
  });
  await page.evaluate(() => new Promise((r) => setTimeout(r, 500)));
  const removed = await heapAfterGc(page, cdp);
  const left = await page.evaluate(() => ({
    alive: benchRefs.filter((r) => r.deref() !== undefined).length,
    mounted: benchRefs.length,
    subscriptions: benchSubs.size,
    intervals: benchIntervals.size,
    timeouts: benchTimeouts.size,
  }));
  await context.close();
  return {
    ...left,
    heapMB: { firstMount: first, lastMount: last, removed },
    growthPerMountKB: ((last - first) * 1024) / (cycles - 1),
    errors: errors.slice(0, 3),
  };
}

async function live(browser, card) {
  const { context, page, errors } = await cardPage(browser, card, SCENARIO);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  const config = cardConfig(card, SCENARIO, source);
  await page.evaluate(([t, c]) => runOnce(t, [c], window.benchHass, 1), [card.tag, config]);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 1000)));
  const busy = async () =>
    Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const heapBefore = await heapAfterGc(page, cdp);
  const before = await busy();
  const latencies = await page.evaluate(([n, ms]) => runUpdates(n, ms), [updates, every]);
  await page.evaluate(() => new Promise((r) => setTimeout(r, 2000)));
  const after = await busy();
  const heapAfter = await heapAfterGc(page, cdp);
  await context.close();
  const perUpdate = (key) => ((after[key] - before[key]) * 1000) / updates;
  return {
    updates,
    redraws: latencies.filter((l) => l != null).length,
    latencyMs: median(latencies),
    busyMsPerUpdate: {
      task: perUpdate('TaskDuration'),
      script: perUpdate('ScriptDuration'),
      layout: perUpdate('LayoutDuration'),
    },
    heapMB: { before: heapBefore, after: heapAfter },
    errors: errors.slice(0, 3),
  };
}

const browser = await launch();
const results = {
  meta: {
    date: new Date().toISOString(),
    browser: browser.version(),
    platform: `${process.platform} ${process.arch}`,
    source,
    cycles,
    updates,
    every,
  },
  cards: {},
};
for (const card of cards) {
  const l = await leaks(browser, card);
  const u = await live(browser, card);
  results.cards[card.name] = { leaks: l, updates: u };
  console.log(
    `${card.name.padEnd(10)} leaks: ${l.alive}/${l.mounted} cards still in memory, ${l.subscriptions} subscriptions, ` +
      `${l.intervals} intervals, ${l.timeouts} timeouts, heap ${l.heapMB.firstMount.toFixed(1)} → ${l.heapMB.lastMount.toFixed(1)} MB ` +
      `(${l.growthPerMountKB.toFixed(0)} KB per mount), ${l.heapMB.removed.toFixed(1)} MB removed`,
  );
  console.log(
    `${''.padEnd(10)} updates: ${u.redraws}/${u.updates} redrawn, ${u.latencyMs == null ? '–' : u.latencyMs.toFixed(0)} ms to redraw, ` +
      `${u.busyMsPerUpdate.task.toFixed(1)} ms busy per update (script ${u.busyMsPerUpdate.script.toFixed(1)}), ` +
      `heap ${u.heapMB.before.toFixed(1)} → ${u.heapMB.after.toFixed(1)} MB${u.errors.length ? ` errors: ${u.errors[0]}` : ''}`,
  );
}
await browser.close();
mkdirSync(`${HERE}/results`, { recursive: true });
const out = `${HERE}/results/longrun-${source}-${results.meta.date.replace(/[:.]/g, '-')}.json`;
writeFileSync(out, `${JSON.stringify(results, null, 1)}\n`);
console.log(`→ ${out}`);
