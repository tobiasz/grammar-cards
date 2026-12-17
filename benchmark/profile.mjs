// CPU profile of one card on one scenario: self time per function over three mounts after a warmup, the top 25.
//
//   node benchmark/profile.mjs [--source list|history] [--scenario 100k] name=bundle.js[@tag]
//
// Use a dev build (node build.mjs --dev, tag chart-grammar-card-dev) for readable function names.
import { cardConfig, cardPage, launch, parseCard, SCENARIOS } from './run.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const source = option('source', 'list');
const scenarioName = option('scenario', '100k');
const scenario = SCENARIOS.find((s) => s.name === scenarioName);
if (!scenario) throw new Error(`no scenario (${SCENARIOS.map((s) => s.name).join(', ')})`);
const card = parseCard(args[0] ?? '');

const browser = await launch();
const { page } = await cardPage(browser, card, scenario);
const configs = Array.from({ length: scenario.cards }, () => cardConfig(card, scenario, source));
const mount = () =>
  page.evaluate(([t, c, n]) => runOnce(t, c, window.benchHass, n), [card.tag, configs, scenario.series]);
await mount();
const cdp = await page.context().newCDPSession(page);
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
await cdp.send('Profiler.start');
const times = [];
for (let i = 0; i < 3; i++) times.push((await mount()).ms);
const { profile } = await cdp.send('Profiler.stop');
await browser.close();

const sampled = new Map();
profile.samples.forEach((id, i) => sampled.set(id, (sampled.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0)));
const self = new Map();
for (const node of profile.nodes) {
  const f = node.callFrame;
  const where = f.url ? ` ${f.url.split('/').pop()}:${f.lineNumber + 1}` : '';
  const key = `${f.functionName || '(anonymous)'}${where}`;
  self.set(key, (self.get(key) ?? 0) + (sampled.get(node.id) ?? 0) / 1000);
}
console.log(`${card.name}, ${source}, ${scenario.name}: mounts ${times.map((t) => t.toFixed(0)).join(', ')} ms`);
console.log('self time over the three mounts (ms):');
for (const [key, ms] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(ms.toFixed(0).padStart(6), key);
