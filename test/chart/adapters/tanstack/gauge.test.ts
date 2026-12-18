// `gauge:` built as the card draws it: one value on a half ring, several as rings, steps, a needle, scales of their
// own, the fit of a half ring to the card, the tooltip, more-info of a ring and the text alternatives.
import * as tc from '@tanstack/charts';
import { renderChartSvg } from '@tanstack/charts/svg';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CardConfig, GaugeMarkConfig } from '../../../../src/chart/domain/config.ts';
import type { Datasets } from '../../../../src/core/domain/rows.ts';
import type { TestHass } from '../../../fixtures/pipeline.ts';
import { at, builder, RANGE } from './helpers.ts';

const sensor = (name: string, unit: string, state = '0'): { state: string; attributes: Record<string, unknown> } => ({
  state,
  attributes: { unit_of_measurement: unit, friendly_name: name },
});
const HASS: TestHass = {
  locale: { language: 'en' },
  states: {
    'sensor.door': sensor('Door battery', '%'),
    'sensor.leak': sensor('Leak battery', '%'),
    'sensor.power': sensor('House power', 'W'),
    'sensor.budget': sensor('Power budget', 'W', '4000'),
  },
};
const BATTERIES: Datasets = {
  e: [
    { t: at(0), v: 92, series: 'door', entity: 'sensor.door' },
    { t: at(0), v: 12, series: 'leak', entity: 'sensor.leak' },
  ],
};
const POWER: Datasets = {
  e: [
    { t: at(0), v: 1000, series: 'House power', entity: 'sensor.power' },
    { t: at(12), v: 1500, series: 'House power', entity: 'sensor.power' },
  ],
};

const config = (o: GaugeMarkConfig = {}, extra: Partial<CardConfig> = {}): CardConfig => ({
  name: 'Gauge',
  data: { e: { state: ['sensor.door', 'sensor.leak'] } },
  marks: [{ gauge: o }],
  ...extra,
});

function draw(c: CardConfig, data: Datasets = BATTERIES, size = { width: 400, height: 240 }) {
  const b = builder(c, data, RANGE, { hass: HASS });
  const spec = b.spec();
  const scene = tc.createChartScene(b.build(), size);
  return { b, spec, scene, svg: renderChartSvg(scene, { ariaLabel: 'gauge' }) };
}
const ring = (p: unknown): { ring: string; fraction: number; start: number; color?: string } =>
  (p as { datum: { ring: string; fraction: number; start: number; color?: string } }).datum;

describe('gauge', () => {
  it('draws one value on a half ring: its last value on a scale from 0, the value in the middle, min and max', () => {
    const { spec, scene, svg } = draw(config({ max: 2000, precision: 0 }), POWER);
    assert.deepEqual(spec.scales, { x: null, y: null });
    assert.equal(scene.points.length, 1, 'one pointer target per ring');
    assert.equal(ring(scene.points[0]).fraction, 0.75, 'the last value, 1500 of 2000');
    assert.match(svg, />1,500 W</);
    assert.match(svg, />0</);
    assert.match(svg, />2,000 W</);
    assert.equal(spec.color?.legend, undefined, 'no legend: the card names it');
  });

  it('fits a half ring to a wide card: its center low, its radius from the width', () => {
    const { svg } = draw(config({ max: 2000 }), POWER, { width: 400, height: 200 });
    const [, y] = /class="ts-chart__polar"[^>]*transform="translate\(([\d.]+) ([\d.]+)\)"/.exec(svg)?.slice(1) ?? [];
    assert.ok(Number(y) > 150, `the center at y ${y}, not in the middle of the card (100)`);
  });

  it('needs a max, except for values in %, and takes one of its own per ring or from an expression', () => {
    assert.throws(() => draw(config(), POWER), /^Error: gauge.max: needed for "House power"/);
    const pct = draw(config());
    assert.deepEqual(
      pct.scene.points.map((p) => [ring(p).ring, ring(p).fraction]),
      [
        ['door', 0.92],
        ['leak', 0.12],
      ],
      'values in % from 0 to 100, the first ring first',
    );
    const own = draw(config({ max: { leak: 24 } }));
    assert.equal(ring(own.scene.points[1]).fraction, 0.5);
    const budget = draw(config({ max: "= Number(hass.states['sensor.budget'].state)" }), POWER);
    assert.equal(ring(budget.scene.points[0]).fraction, 1500 / 4000);
    assert.throws(() => draw(config({ min: 100 })), /^Error: gauge: min \(100\) must be below max \(100\) for "door"$/);
  });

  it('starts the arc at base, and colours it by its step', () => {
    const signed = draw(config({ min: -2000, max: 2000, base: 0 }), POWER);
    assert.equal(ring(signed.scene.points[0]).start, 0.5);
    const steps = { 0: '#f87171', 20: '#fbbf24', 40: '#34d399' };
    const { scene, svg } = draw(config({ steps }));
    assert.deepEqual(
      scene.points.map((p) => ring(p).color),
      ['#34d399', '#f87171'],
    );
    assert.match(svg, /fill="#34d399"/);
    assert.match(svg, /fill="#f87171"/);
  });

  it('draws several values as rings with their names at the start, or a legend on a full circle', () => {
    const { svg, spec } = draw(config({ precision: 0 }));
    assert.match(svg, />door 92%</);
    assert.match(svg, />leak 12%</);
    assert.equal(spec.color?.legend, undefined);
    const full = draw(config({ angles: [0, 360] }));
    assert.doesNotMatch(full.svg, />door 92%</);
    assert.ok(full.spec.color?.legend, 'the legend names the rings');
  });

  it('draws a needle over the steps of one value, and none for several', () => {
    const steps = { 0: '#34d399', 1200: '#fbbf24', 1800: '#f87171' };
    const { svg, scene } = draw(config({ max: 2000, needle: true, steps }), POWER);
    assert.equal(scene.points.length, 1);
    assert.match(svg, /data-ts-key="[^"]*needle/, 'the needle');
    for (const color of Object.values(steps)) assert.match(svg, new RegExp(`fill="${color}"`), `the step ${color}`);
    const plain = draw(config({ max: 2000, needle: true }), POWER);
    assert.match(plain.svg, /data-ts-key="[^"]*needle/, 'a needle without steps, over the track');
    assert.match(plain.svg, />1,500 W</);
    assert.throws(() => draw(config({ needle: true })), /^Error: gauge.needle: shows one value, and this gauge has 2/);
  });

  it('shows a ring with its value and where it sits on the scale, and opens its entity', () => {
    const { b, scene } = draw(config({ max: 2000, precision: 0 }), POWER);
    assert.equal(b.tooltip().format(scene.points[0] as never), 'House power\n1,500 W (75%)');
    const pct = draw(config());
    assert.equal(pct.b.tooltip().format(pct.scene.points[0] as never), 'door\n92%', 'a % from 0 to 100 once');
    assert.equal(pct.b.entityOf(pct.scene.points[1] as never), 'sensor.leak');
  });

  it('describes and tabulates the rings with their scales', () => {
    const { b, scene } = draw(config({ precision: 0 }));
    assert.match(b.description(), /\. door: 92% \(0–100%\)\. leak: 12% \(0–100%\)\.$/);
    const table = b.table(scene.points);
    assert.deepEqual(table.columns, ['Name', 'Value', 'Scale', 'Of the scale']);
    assert.deepEqual(table.rows[1], { header: 'leak', cells: ['12%', '0–100%', '12%'] });
  });

  it('dims the other rings on focus', () => {
    assert.ok(draw(config()).b.highlight);
    assert.equal(draw(config({ max: 2000 }), POWER).b.highlight, null, 'one ring: nothing to dim');
  });
});
