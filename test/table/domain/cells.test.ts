import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createFormatter } from '../../../src/core/adapters/format.ts';
import {
  aggregateText, cellAlign, type CellContext, cellText, cellValue, groupText, hiddenColumns, valueKind,
} from '../../../src/table/domain/cells.ts';
import { type Column, parseTableConfig } from '../../../src/table/domain/config.ts';

const NOW = new Date(2026, 11, 6, 14, 45).getTime();
const columns = (list: unknown[], extra: Record<string, unknown> = {}): Column[] => [...parseTableConfig({ data: { d: { rows: [] } }, columns: list, ...extra }).columns];
const column = (c: unknown, extra: Record<string, unknown> = {}): Column => columns([c], extra)[0] ?? assert.fail('a column');
const ctx = (language = 'pl', number_format?: string): CellContext => ({
  fmt: createFormatter({ language, ...(number_format ? { number_format } : {}) }), row: null, hass: null, now: NOW,
});
const text = (c: unknown, raw: unknown, language = 'pl', extra: Record<string, unknown> = {}): string => {
  const col = column(c, extra);
  return cellText(col, cellValue(col, raw), ctx(language));
};

describe('table cells', () => {
  it('reads numbers where a column is about numbers, times where it has a date format, empty as undefined', () => {
    const amount = column({ value: 'a', unit: '€' });
    assert.deepEqual([cellValue(amount, '12.5'), cellValue(amount, 'n/a'), cellValue(amount, ''), cellValue(amount, null)], [12.5, undefined, undefined, undefined]);
    const issued = column({ value: 'a', format: 'd.MM.yyyy' });
    assert.deepEqual(cellValue(issued, '2026-11-05'), new Date(2026, 10, 5));
    assert.equal(cellValue(issued, 'soon'), 'soon', 'not a time: as it is');
    const plain = column('a');
    assert.deepEqual([cellValue(plain, '12'), cellValue(plain, 12), cellValue(plain, Number.NaN)], ['12', 12, undefined]);
  });

  it('knows what a column holds and aligns numbers and dates at the end, except in the first column', () => {
    const plain = column('a');
    assert.equal(valueKind(plain, [1, undefined, 2]), 'number');
    assert.equal(valueKind(plain, [new Date(), undefined]), 'date');
    assert.equal(valueKind(plain, [1, 'x']), 'text');
    assert.equal(valueKind(plain, []), 'text');
    assert.equal(valueKind(column({ value: 'a', precision: 1 }), []), 'number');
    assert.equal(valueKind(column({ value: 'a', format: 'yyyy' }), []), 'date');
    assert.deepEqual(['number', 'date', 'text'].map((k) => cellAlign(plain, k as 'number')), ['end', 'end', 'start']);
    assert.equal(cellAlign(column({ value: 'a', align: 'center' }), 'number'), 'center');
    assert.equal(cellAlign(plain, 'date', true), 'start', 'the first column heads its rows');
    assert.equal(cellAlign(column({ value: 'a', align: 'end' }), 'date', true), 'end');
  });

  it('writes numbers with fixed decimals, the unit after a no-break space, grouped as asked', () => {
    assert.equal(text({ value: 'a', unit: 'zł', precision: 2 }, 1234.5), '1234,50\u00a0zł', 'Polish groups from five digits');
    assert.equal(text({ value: 'a', unit: 'zł', precision: 2 }, 1234.5, 'pl', { digit_grouping: 'always' }), '1\u00a0234,50\u00a0zł');
    assert.equal(text({ value: 'a', unit: 'zł', precision: 2, digit_grouping: 'auto' }, 1234.5, 'pl', { digit_grouping: 'always' }), '1234,50\u00a0zł', 'the column wins');
    assert.equal(text({ value: 'a', unit: '%' }, 45.678), '45,68%', 'at most two decimals, no space before %');
    assert.equal(text({ value: 'a', unit: '°C', precision: 1 }, 21), '21,0\u00a0°C');
    assert.equal(text('a', 2026, 'en'), '2,026');
    assert.equal(text({ value: 'a', digit_grouping: 'never' }, 2026, 'en'), '2026');
    assert.equal(text('a', 0.1 + 0.2, 'en'), '0.3');
    assert.equal(text({ value: 'a', unit: '€' }, 'n/a'), '', 'not a number in a number column: empty');
  });

  it('writes dates with a pattern, a named format, or by what they are', () => {
    const d = new Date(2026, 10, 5, 9, 30);
    assert.equal(text({ value: 't', format: 'd.MM.yyyy' }, d), '5.11.2026');
    assert.equal(text({ value: 't', format: 'MMM yyyy' }, '2026-11-05'), 'lis 2026');
    assert.equal(text({ value: 't', format: 'date' }, d), '5.11.2026');
    assert.equal(text({ value: 't', format: 'time' }, d), '09:30');
    assert.equal(text({ value: 't', format: 'datetime' }, d), '5.11.2026 09:30');
    assert.equal(text({ value: 't', format: 'month' }, d), 'listopad', 'this year: the month alone');
    assert.equal(text({ value: 't', format: 'month' }, new Date(2025, 10, 1)), 'listopad 2025');
    assert.equal(text('t', new Date(2026, 10, 5)), '5.11.2026', 'midnight: a day');
    assert.equal(text('t', d, 'en'), '11/5/2026 9:30 AM');
  });

  it('writes text as it is, objects as JSON, and a format expression with fmt and the row', () => {
    assert.equal(text('a', 'E/2026/11'), 'E/2026/11');
    assert.equal(text('a', true), 'true');
    assert.equal(text('a', { a: 1 }), '{"a":1}');
    const c = column({ value: 'a', format: "= v == null ? 'none' : fmt(v, 1) + ' ' + d.unit" });
    assert.equal(cellText(c, 2.25, { ...ctx(), row: { unit: 'kWh' } }), '2,3 kWh');
    assert.equal(cellText(c, undefined, { ...ctx(), row: { unit: 'x' } }), 'none');
    const broken = column({ value: 'a', id: 'x', format: '= v.missing.field' });
    assert.throws(() => cellText(broken, 1, ctx()), { message: /^column "x": format: / });
  });

  it('writes aggregates: a count as a whole number without the unit, min and max as values', () => {
    const c = column({ value: 'a', unit: 'zł', precision: 2 });
    assert.equal(aggregateText(c, 'count', 12, ctx()), '12');
    assert.equal(aggregateText(c, 'sum', 12, ctx()), '12,00\u00a0zł');
    assert.equal(aggregateText(column({ value: 't', format: 'd.MM' }), 'max', new Date(2026, 1, 3), ctx()), '3.02');
    assert.equal(aggregateText(c, 'mean', undefined, ctx()), '');
  });

  it('writes a group heading: a year of a key column as 2026', () => {
    const [, key] = columns(['a'], { group_by: 'year' });
    assert.ok(key?.key);
    assert.equal(groupText(key, 2026, ctx('en')), '2026');
    assert.equal(groupText(column({ value: 't', format: 'MMMM yyyy' }), new Date(2026, 0, 1), ctx()), 'styczeń 2026');
  });

  it('hides the columns whose hide_below is above the card width, keeping one', () => {
    const list = columns(['a', { value: 'b', hide_below: 600 }, { value: 'c', hide_below: 440 }], { group_by: 'year' });
    assert.deepEqual([...hiddenColumns(list, null)], [], 'width unknown: every column');
    assert.deepEqual([...hiddenColumns(list, 1300)], []);
    assert.deepEqual([...hiddenColumns(list, 500)], ['b']);
    assert.deepEqual([...hiddenColumns(list, 390)], ['b', 'c']);
    const all = columns([{ value: 'a', hide_below: 500 }, { value: 'b', hide_below: 500 }]);
    assert.deepEqual([...hiddenColumns(all, 300)], ['b']);
  });
});
