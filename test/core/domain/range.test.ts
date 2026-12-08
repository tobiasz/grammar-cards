// `range:` as written (src/core/domain/range.ts): the options checked with errors that name them, the labels, when
// two options are the same range, and the config a selection gives.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyRange,
  parseRange,
  type RangeOption,
  rangeKey,
  readStoredRange,
  sameRange,
  storedRange,
} from '../../../src/core/domain/range.ts';
import { chartWindow } from '../../../src/core/domain/time.ts';

const option = (o: Partial<RangeOption> & Pick<RangeOption, 'span'>): RangeOption => ({
  label: 'x',
  period: null,
  resample: null,
  ...o,
});

describe('range parsing', () => {
  it('has no range without range:, and a group without options follows the group', () => {
    assert.equal(parseRange(undefined), null);
    assert.equal(parseRange(null), null);
    assert.deepEqual(parseRange({ group: ' house ' }), { group: 'house', options: [] });
    assert.deepEqual(parseRange({ group: 'house', options: null }), { group: 'house', options: [] });
  });

  it('reads spans and option mappings; a label defaults to the span as written', () => {
    const spec = parseRange({
      group: 'house',
      options: [
        '24h',
        { span: '30d', label: '30 days', period: 'day' },
        { span: { length: '12mo', end: 'month' }, label: 'Year', period: 'month', resample: '1d' },
        { length: '7d', end: 'day' },
        { span: { length: '1y', start: 'year' } },
        { span: '90d', label: 90 },
      ],
    });
    assert.deepEqual(spec?.options, [
      { span: '24h', label: '24h', period: null, resample: null },
      { span: '30d', label: '30 days', period: 'day', resample: null },
      { span: { length: '12mo', end: 'month' }, label: 'Year', period: 'month', resample: '1d' },
      { span: { length: '7d', end: 'day' }, label: '7d', period: null, resample: null },
      { span: { length: '1y', start: 'year' }, label: '1y', period: null, resample: null },
      { span: '90d', label: '90', period: null, resample: null },
    ]);
  });

  it('reports mistakes, naming the option', () => {
    const errors: [unknown, RegExp][] = [
      ['7d', /^range: expected a mapping \(group, options\)$/],
      [{ group: 'house', option: ['7d'] }, /^range: unknown option "option" \(group, options\)$/],
      [{ options: ['7d'] }, /^range\.group: /],
      [{ group: '  ', options: ['7d'] }, /^range\.group: /],
      [{ group: 3, options: ['7d'] }, /^range\.group: /],
      [{ group: 'house', options: '7d' }, /^range\.options: a list of spans/],
      [{ group: 'house', options: [] }, /^range\.options: a list of spans/],
      [
        { group: 'house', options: ['7x'] },
        /^range option "7x": span: a duration such as 24h, 7d or 12mo, .*not "7x"$/,
      ],
      [{ group: 'house', options: ['7d', 12] }, /^range option "2": span: /],
      [
        { group: 'house', options: [{ span: '7d', label: 'Week', perod: 'day' }] },
        /^range option "Week": unknown option "perod" \(span, label, period, resample\)$/,
      ],
      [
        { group: 'house', options: [{ span: '30d', label: 'Month', period: 'days' }] },
        /^range option "Month": period: 5minute, hour, day, week, month, not "days"$/,
      ],
      [{ group: 'house', options: [{ span: '30d', resample: 'often' }] }, /^range option "30d": resample: a duration/],
      [
        { group: 'house', options: [{ span: '30d', resample: { every: '1h', fn: 'max' } }] },
        /^range option "30d": resample: unknown option "fn" \(every, func, fill\)$/,
      ],
      [
        { group: 'house', options: [{ span: '30d', resample: { every: 'x' } }] },
        /^range option "30d": resample\.every: /,
      ],
      [
        { group: 'house', options: [{ span: { length: '12mo', end: 'months' } }] },
        /^range option "1": span\.end: minute, hour, day, week, month, year, not "months"$/,
      ],
      [
        { group: 'house', options: [{ span: { end: 'month' }, label: 'Year' }] },
        /^range option "Year": span: needs length: /,
      ],
      [
        { group: 'house', options: [{ span: { length: '1d', offset: 'yesterday' } }] },
        /^range option "1": span\.offset: /,
      ],
      [
        { group: 'house', options: [{ span: { length: '1d', size: 2 } }] },
        /^range option "1": span: unknown option "size" \(length, start, end, offset\)$/,
      ],
      [{ group: 'house', options: [{ label: 'Year' }] }, /^range option "Year": needs span: /],
      [{ group: 'house', options: [{ length: '12mo', label: 'Year' }] }, /^range option "Year": needs span: /],
      [{ group: 'house', options: [{ span: '7d', label: ['a'] }] }, /^range option "7d": label: a text$/],
      [
        { group: 'house', options: ['24h', { span: '1d', label: 'Day' }] },
        /^range option "Day": the same range as option "24h"$/,
      ],
    ];
    for (const [raw, message] of errors) assert.throws(() => parseRange(raw), { message }, JSON.stringify(raw));
  });

  it('takes signed offsets', () => {
    const spec = parseRange({
      group: 'g',
      options: [{ span: { length: '1d', start: 'day', offset: '-1d' }, label: 'Yesterday' }],
    });
    assert.deepEqual(spec?.options[0]?.span, { length: '1d', start: 'day', offset: '-1d' });
  });
});

describe('the same range', () => {
  it('compares the window a span gives, the period and the resample; never the label', () => {
    assert.ok(sameRange(option({ span: '24h', label: 'a' }), option({ span: '1d', label: 'b' })));
    assert.ok(sameRange(option({ span: '12mo' }), option({ span: { length: '1y' } })));
    assert.ok(
      sameRange(
        option({ span: '7d', resample: '1h' }),
        option({ span: '7d', resample: { every: '60min', func: 'avg', fill: 'last' } }),
      ),
    );
    assert.ok(sameRange(null, null));
    assert.ok(!sameRange(option({ span: '7d' }), null));
    assert.ok(!sameRange(option({ span: '7d' }), option({ span: '30d' })));
    assert.ok(!sameRange(option({ span: '30d' }), option({ span: '30d', period: 'day' })));
    assert.ok(!sameRange(option({ span: '7d' }), option({ span: '7d', resample: '1h' })));
    assert.ok(!sameRange(option({ span: { length: '12mo', end: 'month' } }), option({ span: '12mo' })));
    assert.ok(
      !sameRange(
        option({ span: { length: '1d', start: 'day' } }),
        option({ span: { length: '1d', start: 'day', offset: '-1d' } }),
      ),
    );
    // chartWindow reads start before end: the end does not count then.
    assert.ok(
      sameRange(
        option({ span: { length: '1d', start: 'day', end: 'week' } }),
        option({ span: { length: '1d', start: 'day' } }),
      ),
    );
    assert.notEqual(rangeKey(option({ span: '7d' })), rangeKey(option({ span: '7d', period: 'hour' })));
  });

  it('remembers the range, not the label, and reads back only a valid range', () => {
    const o = option({ span: { length: '12mo', end: 'month' }, label: 'Year', period: 'month', resample: '1d' });
    const back = readStoredRange(storedRange(o));
    assert.ok(back && sameRange(back, o));
    assert.equal(readStoredRange(null), null);
    assert.equal(readStoredRange('not json'), null);
    assert.equal(readStoredRange('[1]'), null);
    assert.equal(readStoredRange('{"span":"7x"}'), null);
    assert.ok(sameRange(readStoredRange('{"span":"7d","period":null,"resample":null}'), option({ span: '7d' })));
  });
});

describe('the config of a selection', () => {
  const config = {
    name: 'House',
    span: '24h',
    graph_span: '24h',
    data: {
      power: { history: 'sensor.house_power', resample: '15min' },
      raw: { history: 'sensor.temperature' },
      heater: { history: 'switch.heater', as: 'intervals' as const, when: 'on' },
      energy: { statistics: 'sensor.energy', period: 'hour' as const, stat: 'change' as const },
      yesterday: { statistics: 'sensor.energy', offset: '-1d' },
      prices: { list: 'sensor.prices', attribute: 'prices' },
      now: { state: 'sensor.house_power' },
      fixed: { rows: [{ t: 0, v: 1 }] },
      derived: { from: 'power', filter: '= v > 0' },
      weather: { forecast: 'weather.home' },
    },
  };

  it('is the config itself without a selection', () => {
    assert.equal(applyRange(config, null), config);
  });

  it('takes the span (graph_span goes) and leaves the datasets when the option sets nothing else', () => {
    const applied = applyRange(config, option({ span: '7d' }));
    assert.equal(applied.span, '7d');
    assert.ok(!Object.hasOwn(applied, 'graph_span'));
    assert.deepEqual(applied.data, config.data);
    assert.equal(applied.name, 'House');
    assert.equal(config.span, '24h', 'the config as set stays');
  });

  it('sets the period of statistics and the resample of history datasets, nothing else', () => {
    const applied = applyRange(
      config,
      option({ span: { length: '12mo', end: 'month' }, period: 'month', resample: '1d' }),
    );
    const d = applied.data;
    assert.deepEqual(d.power, { history: 'sensor.house_power', resample: '1d' });
    assert.deepEqual(d.raw, { history: 'sensor.temperature', resample: '1d' });
    assert.equal(d.heater, config.data.heater, 'intervals are not resampled');
    assert.deepEqual(d.energy, { statistics: 'sensor.energy', period: 'month', stat: 'change' });
    assert.deepEqual(d.yesterday, { statistics: 'sensor.energy', offset: '-1d', period: 'month' });
    for (const key of ['prices', 'now', 'fixed', 'derived', 'weather'] as const)
      assert.equal(d[key], config.data[key], key);
    assert.equal(config.data.energy.period, 'hour', 'the config as set stays');
    const w = chartWindow(applied, new Date(2026, 11, 6, 13, 45).getTime());
    assert.equal(new Date(w.start).toDateString(), new Date(2026, 0, 1).toDateString());
    assert.equal(new Date(w.end).toDateString(), new Date(2027, 0, 1).toDateString());
  });

  it('keeps a dataset key that is no plain name', () => {
    const data = JSON.parse('{"__proto__": {"history": "sensor.x"}}') as Record<string, { history: string }>;
    const applied = applyRange({ data }, option({ span: '7d', resample: '1h' }));
    assert.deepEqual(Object.keys(applied.data), ['__proto__']);
    assert.deepEqual(Object.getOwnPropertyDescriptor(applied.data, '__proto__')?.value, {
      history: 'sensor.x',
      resample: '1h',
    });
  });
});
