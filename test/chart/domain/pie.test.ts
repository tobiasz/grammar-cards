// Slices of `pie:` without TanStack: rows reduced per slice, their order, and which ones a ring can draw.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { drawable, orderSlices, reduceValues, slicesOf } from '../../../src/chart/domain/pie.ts';

const rows = [
  { series: 'washer', v: 1, entity: 'sensor.washer' },
  { series: 'heat pump', v: 4, entity: 'sensor.heat_pump' },
  { series: 'washer', v: 2, entity: 'sensor.washer' },
  { series: 'oven', v: null, entity: 'sensor.oven' },
];
const bySeries = (d: unknown): string => String((d as { series: string }).series);
const v = (d: unknown): unknown => (d as { v: unknown }).v;

describe('pie slices', () => {
  it('reduces the rows of each slice, in first-seen order', () => {
    const slices = slicesOf(rows, bySeries, v, 'sum');
    assert.deepEqual(
      slices.map((s) => [s.slice, s.value, s.entity, s.rows.length]),
      [
        ['washer', 3, 'sensor.washer', 2],
        ['heat pump', 4, 'sensor.heat_pump', 1],
        ['oven', Number.NaN, 'sensor.oven', 1],
      ],
    );
  });

  it('knows every reducer; values that are not numbers are left out, count counts rows', () => {
    const values = [3, 1, 'x', 2, null, 10];
    assert.equal(reduceValues(values, 'sum'), 16);
    assert.equal(reduceValues(values, 'mean'), 4);
    assert.equal(reduceValues(values, 'median'), 2.5);
    assert.equal(reduceValues([3, 1, 2], 'median'), 2);
    assert.equal(reduceValues(values, 'min'), 1);
    assert.equal(reduceValues(values, 'max'), 10);
    assert.equal(reduceValues(values, 'first'), 3);
    assert.equal(reduceValues(values, 'last'), 10);
    assert.equal(reduceValues(values, 'count'), 6);
    assert.ok(Number.isNaN(reduceValues([null, 'on'], 'sum')), 'nothing to sum');
  });

  it('gives a slice an entity only when all its rows have the same one', () => {
    const mixed = slicesOf(
      [
        { room: 'kitchen', v: 1, entity: 'sensor.a' },
        { room: 'kitchen', v: 1, entity: 'sensor.b' },
        { room: 'hall', v: 1 },
      ],
      (d) => String((d as { room: string }).room),
      v,
      'sum',
    );
    assert.deepEqual(
      mixed.map((s) => s.entity),
      [undefined, undefined],
    );
  });

  it('orders by value (largest first, no value last), as given, or by color.domain', () => {
    const slices = slicesOf(rows, bySeries, v, 'sum');
    assert.deepEqual(
      orderSlices(slices, 'value').map((s) => s.slice),
      ['heat pump', 'washer', 'oven'],
    );
    assert.deepEqual(
      orderSlices(slices, 'none').map((s) => s.slice),
      ['washer', 'heat pump', 'oven'],
    );
    assert.deepEqual(
      orderSlices(slices, 'none', ['oven', 'heat pump']).map((s) => s.slice),
      ['oven', 'heat pump', 'washer'],
    );
    assert.deepEqual(
      orderSlices(slices, 'value', ['oven', 'heat pump']).map((s) => s.slice),
      ['heat pump', 'washer', 'oven'],
      'sort: value wins over the domain (colors still follow it)',
    );
  });

  it('draws positive values only', () => {
    const slices = slicesOf(
      [
        { series: 'a', v: 2 },
        { series: 'b', v: 0 },
        { series: 'c', v: -1 },
        { series: 'd', v: null },
      ],
      bySeries,
      v,
      'sum',
    );
    assert.deepEqual(
      slices.filter(drawable).map((s) => s.slice),
      ['a'],
    );
  });
});
