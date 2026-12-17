// Row building in Node, without a browser: history rows (valueRows) and list rows (itemRows) of synthetic points,
// with the card's formatter and with dayLabels, as buildDatasets does.
//
//   node benchmark/rows.ts [points]        (100000 by default; one series over 23 hours)
import { createFormatter } from '../src/core/adapters/format.ts';
import { compileFields, itemRows } from '../src/core/domain/lists.ts';
import { dayLabels, sharedDates, valueRows } from '../src/core/domain/rows.ts';

const labels = createFormatter({ language: 'en' });
const n = Number(process.argv[2] ?? 100_000);
const end = Date.now();
const start = end - 23 * 3600e3;
const points: [number, number][] = Array.from({ length: n }, (_, i) => [
  start + (i * 23 * 3600e3) / n,
  20 + Math.sin(i / 300) * 4,
]);
const items = points.map(([t, v]) => ({ t: new Date(t).toISOString(), v }));
const fields = compileFields({ t: 't', v: 'v' });
const bounds = { start, end: end + 1, toAxis: (t: number): number => t };

function bench(name: string, f: () => unknown, runs = 9): void {
  for (let i = 0; i < 3; i++) f();
  const ms: number[] = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    f();
    ms.push(performance.now() - t0);
  }
  ms.sort((a, b) => a - b);
  console.log(`${name.padEnd(30)} median ${(ms[runs >> 1] ?? 0).toFixed(1)} ms`);
}

console.log(`${n} points`);
bench('history rows', () => valueRows(points, 'sensor.a', 'A', sharedDates(), labels));
bench('history rows, dayLabels', () => valueRows(points, 'sensor.a', 'A', sharedDates(), dayLabels(labels)));
const list = (l: typeof labels): unknown =>
  itemRows(items, {
    fields,
    bounds,
    entity: 'sensor.a',
    series: 'A',
    transform: null,
    dateOf: sharedDates(),
    labels: l,
  });
bench('list rows', () => list(labels));
bench('list rows, dayLabels', () => list(dayLabels(labels)));
bench('plain {t, v} objects', () => points.map(([t, v]) => ({ t: new Date(t), v })));
