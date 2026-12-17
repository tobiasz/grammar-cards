// `pie:` built as the card draws it: slices with their shares, the legend, hidden slices, the tooltip, text on the
// slices and in a donut's center, more-info of a slice and the text alternatives.
import * as tc from '@tanstack/charts';
import { renderChartSvg } from '@tanstack/charts/svg';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CardConfig, PieMarkConfig } from '../../../../src/chart/domain/config.ts';
import type { Datasets } from '../../../../src/core/domain/rows.ts';
import type { TestHass } from '../../../fixtures/pipeline.ts';
import { at, builder, RANGE } from './helpers.ts';

const energy = (name: string): { state: string; attributes: Record<string, unknown> } => ({
  state: '0',
  attributes: { unit_of_measurement: 'kWh', friendly_name: name },
});
const HASS: TestHass = {
  locale: { language: 'en' },
  states: {
    'sensor.heat_pump': energy('Heat pump'),
    'sensor.washer': energy('Washer'),
    'sensor.oven': energy('Oven'),
  },
};
// Two days of daily energy per device: heat pump 6 + 6, washer 1 + 3, oven 0 + 0.
const DATA: Datasets = {
  e: [
    { t: at(0), v: 6, series: 'heat pump', entity: 'sensor.heat_pump' },
    { t: at(0), v: 1, series: 'washer', entity: 'sensor.washer' },
    { t: at(0), v: 0, series: 'oven', entity: 'sensor.oven' },
    { t: at(12), v: 6, series: 'heat pump', entity: 'sensor.heat_pump' },
    { t: at(12), v: 3, series: 'washer', entity: 'sensor.washer' },
    { t: at(12), v: 0, series: 'oven', entity: 'sensor.oven' },
  ],
};

const config = (o: PieMarkConfig = {}, extra: Partial<CardConfig> = {}): CardConfig => ({
  name: 'Energy',
  data: { e: { statistics: ['sensor.heat_pump', 'sensor.washer', 'sensor.oven'], period: 'day', stat: 'change' } },
  marks: [{ pie: o }],
  ...extra,
});

function draw(c: CardConfig, view?: { hidden: Set<string> }, data: Datasets = DATA) {
  const b = builder(c, data, RANGE, { hass: HASS, ...(view ? { view } : {}) });
  const spec = b.spec();
  const scene = tc.createChartScene(b.build(), { width: 400, height: 260 });
  return { b, spec, scene, svg: renderChartSvg(scene, { ariaLabel: 'pie' }) };
}

describe('pie', () => {
  it('draws a slice per series with the rows summed, the largest first, on no x or y scale', () => {
    const { spec, scene } = draw(config());
    assert.deepEqual(spec.scales, { x: null, y: null });
    assert.deepEqual(
      scene.points.map((p) => [(p.datum as { slice: string }).slice, (p.datum as { value: number }).value]),
      [
        ['heat pump', 12],
        ['washer', 4],
      ],
      'the oven has no energy: no slice',
    );
    assert.ok(spec.color?.legend, 'a legend by default');
    assert.equal(draw(config({}, { color: { legend: false } })).spec.color?.legend, undefined);
  });

  it('shows the slice, its value in the entity unit and its share', () => {
    const { b, scene } = draw(config({ precision: 0 }));
    assert.equal(b.tooltip().format(scene.points[0] as never), 'heat pump\n12 kWh (75%)');
    assert.equal(b.tooltip().format(scene.points[1] as never), 'washer\n4 kWh (25%)');
    const custom = draw(config({ tooltip: "= d.slice + ' is ' + fmt(d.share * 100, 0)" }));
    assert.equal(custom.b.tooltip().format(custom.scene.points[0] as never), 'heat pump\nheat pump is 75');
    const titled = draw(config({}, { tooltip: { title: "= 'Device ' + x" } }));
    assert.match(titled.b.tooltip().format(titled.scene.points[1] as never), /^Device washer\n/);
    assert.equal(draw(config({}, { tooltip: false })).spec.tooltip, undefined);
  });

  it('reduces with mean, takes a value expression and a slice field of its own', () => {
    const { scene } = draw(config({ reduce: 'mean', value: '= d.v * 1000', color: 'entity', unit: 'Wh' }));
    assert.deepEqual(
      scene.points.map((p) => [(p.datum as { slice: string }).slice, (p.datum as { value: number }).value]),
      [
        ['sensor.heat_pump', 6000],
        ['sensor.washer', 2000],
      ],
    );
  });

  it('leaves hidden slices out: the shares are of the slices shown, the colors stay', () => {
    const shown = draw(config({ precision: 0 }));
    const hidden = draw(config({ precision: 0 }), { hidden: new Set(['heat pump']) });
    assert.deepEqual(
      hidden.scene.points.map((p) => (p.datum as { share: number }).share),
      [1],
    );
    const color = (s: typeof shown, slice: string): unknown =>
      s.scene.points.find((p) => (p.datum as { slice: string }).slice === slice)?.color;
    assert.equal(color(hidden, 'washer'), color(shown, 'washer'));
  });

  it('opens the entity of a slice, and none for a slice of several entities', () => {
    const { b, scene } = draw(config());
    assert.equal(b.entityOf(scene.points[0] as never), 'sensor.heat_pump');
    const rooms: Datasets = {
      e: [
        { v: 1, room: 'kitchen', entity: 'sensor.washer' },
        { v: 2, room: 'kitchen', entity: 'sensor.oven' },
      ],
    };
    const mixed = draw(config({ color: 'room' }), undefined, rooms);
    assert.equal(mixed.b.entityOf(mixed.scene.points[0] as never), null);
  });

  it('labels slices of at least 8% and writes the total in the middle of a donut', () => {
    const data: Datasets = {
      e: [
        { v: 95, series: 'a', entity: 'sensor.washer' },
        { v: 5, series: 'b', entity: 'sensor.washer' },
      ],
    };
    const { svg, scene } = draw(
      config({ inner: 0.6, center: 'total', labels: 'percent', precision: 0 }),
      undefined,
      data,
    );
    assert.match(svg, />95%</);
    assert.doesNotMatch(svg, />5%</, 'too small to label');
    assert.match(svg, />100 kWh</);
    assert.equal(scene.points.length, 2, 'text takes no pointer');
    const expr = draw(config({ inner: 0.5, center: "= fmt(total, 0) + ' in ' + slices.length" }), undefined, data);
    assert.match(expr.svg, />100 in 2</);
  });

  it('dims the other slices on focus, unless highlight: none', () => {
    assert.ok(draw(config()).b.highlight);
    assert.equal(draw(config({}, { highlight: 'none' })).b.highlight, null);
  });

  it('describes and tabulates the slices shown', () => {
    const { b, scene } = draw(config({ precision: 0 }));
    assert.match(b.description(), /\. heat pump: 12 kWh \(75%\)\. washer: 4 kWh \(25%\)\.$/);
    assert.deepEqual(b.table(scene.points), {
      caption: `Energy · ${b.table(scene.points).caption.split(' · ')[1]}`,
      columns: ['Name', 'Value', 'Share'],
      rows: [
        { header: 'heat pump', cells: ['12 kWh', '75%'] },
        { header: 'washer', cells: ['4 kWh', '25%'] },
      ],
      total: 2,
    });
    const empty = draw(config(), undefined, { e: [] });
    assert.match(empty.b.description(), /\. no data\.$/);
    assert.deepEqual(empty.b.table([]).rows, []);
  });
});
