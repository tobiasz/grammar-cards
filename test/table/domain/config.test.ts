import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { expressionEntities, parseTableConfig } from '../../../src/table/domain/config.ts';

const DATA = {
  bills: { list: 'sensor.energy_bills', attribute: 'bills' },
  years: { list: 'sensor.energy_by_year', attribute: 'years' },
};
const parse = (extra: Record<string, unknown>) => parseTableConfig({ data: DATA, columns: ['number'], ...extra });
const throws = (extra: Record<string, unknown>, message: RegExp | string): void => {
  assert.throws(() => parse(extra), { message });
};

describe('table config', () => {
  it('shows the first dataset unless `dataset` names another', () => {
    assert.equal(parse({}).dataset, 'bills');
    assert.equal(parse({ dataset: 'years' }).dataset, 'years');
    throws({ dataset: 'invoices' }, 'dataset: no dataset "invoices" in data: (bills, years)');
  });

  it('needs datasets and columns, and checks the datasets as every card does', () => {
    assert.throws(() => parseTableConfig(null), { message: 'Invalid configuration' });
    assert.throws(() => parseTableConfig({ columns: ['a'] }), { message: 'Missing `data:` (datasets)' });
    assert.throws(() => parseTableConfig({ data: {}, columns: ['a'] }), { message: 'data: needs a dataset' });
    assert.throws(() => parseTableConfig({ data: DATA }), { message: 'Missing `columns:` (the table columns)' });
    throws({ columns: [] }, 'columns: expected a list of columns');
    throws({ columns: 'number' }, 'columns: expected a list of columns');
    assert.throws(
      () => parseTableConfig({ data: { a: { list: 'sensor.x', from: 'b' } }, columns: ['v'] }),
      /dataset "a"/,
    );
    assert.throws(() => parseTableConfig({ data: { a: { entity: 'sensor.x' } }, columns: ['v'] }), {
      message: 'dataset "a": no source: give one of history, statistics, rows, list, forecast, state or from',
    });
    throws(
      { data: { a: { history: 'sensor.x', resample: '1 hour' } } },
      'dataset "a": resample: "1 hour" is not a duration (s, min, h, d, w, mo, y, more than 0: 15min, 1h, 1mo)',
    );
  });

  it('checks span and refresh as every card of the family does', () => {
    for (const extra of [
      { span: '12mo' },
      { span: { length: '12mo', end: 'month' } },
      { span: null },
      { refresh: false },
      { refresh: '1h' },
    ]) {
      assert.doesNotThrow(() => parse(extra), JSON.stringify(extra));
    }
    throws({ span: '1month' }, 'span: "1month" is not a duration (s, min, h, d, w, mo, y: 1mo, 24h, 30d)');
    throws({ span: { length: '1 year', end: 'month' } }, /^span\.length: "1 year" is not a duration/);
    throws({ span: { length: '12mo', end: 'months' } }, /^span\.end: "months" is not a period/);
    throws({ refresh: '1mo' }, 'refresh: "1mo" is not a duration (s, min, h, d, w: 30s, 5min, 1h)');
  });

  it('reads a column: a field for short, its id, label and options with one meaning each', () => {
    const spec = parse({
      columns: [
        'number',
        {
          value: 'gross',
          label: 'Amount',
          unit: '€',
          precision: 2,
          aggregate: 'sum',
          strong: true,
          hide_below: 440,
          align: 'center',
        },
        {
          value: '= d.net + d.vat',
          id: 'total',
          format: '= fmt(v, 1)',
          color: 'success',
          sortable: false,
          digit_grouping: 'never',
        },
        { value: '= d.x' },
      ],
      digit_grouping: 'always',
    });
    const [number, gross, total, fourth] = spec.columns;
    assert.ok(number && gross && total && fourth);
    assert.deepEqual(
      [number.id, number.label, number.field, number.grouping, number.sortable],
      ['number', 'number', 'number', 'always', true],
    );
    assert.deepEqual(
      [
        gross.id,
        gross.label,
        gross.unit,
        gross.precision,
        gross.aggregate,
        gross.hideBelow,
        gross.align,
        gross.strong(1, {}, null),
      ],
      ['gross', 'Amount', '€', 2, 'sum', 440, 'center', true],
    );
    assert.deepEqual(
      [total.id, total.label, total.field, total.grouping, total.sortable, total.color(1, {}, null)],
      ['total', 'total', null, 'never', false, 'success'],
    );
    assert.equal(total.read({ net: 10, vat: 2.3 }, { hass: null, range: null }), 12.3);
    assert.equal(total.format.kind, 'expression');
    assert.deepEqual(
      [fourth.id, fourth.label],
      ['column_4', 'column_4'],
      'an expression without an id is named by its place, its header too',
    );
    assert.equal(parse({ columns: [{ value: 't', id: 'issued' }] }).columns[0]?.label, 'issued', 'no label: the id');
    assert.equal(gross.read({ gross: 5, constructor: 1 }, { hass: null, range: null }), 5);
    assert.equal(
      parse({ columns: ['constructor'] }).columns[0]?.read({}, { hass: null, range: null }),
      undefined,
      'own fields only',
    );
  });

  it('knows date formats from time patterns and expressions', () => {
    const kinds = parse({
      columns: [
        { value: 't', format: 'month' },
        { value: 'a', format: 'd.MM.yyyy' },
        { value: 'b', format: '= v' },
        'c',
      ],
    }).columns.map((c) => c.format.kind);
    assert.deepEqual(kinds, ['date', 'pattern', 'expression', 'auto']);
    assert.equal(parse({ columns: [{ value: 't', format: 'HH:mm' }] }).columns[0]?.format.kind, 'pattern');
  });

  it('rejects a format that is no time pattern, naming the column and the tokens', () => {
    throws(
      { columns: [{ value: 'net', format: 'number' }] },
      'column "net": format: "number" is no time pattern (none of yyyy, yy, MMMM, MMM, MM, ddd, dd, d, HH, mm); a format is date, datetime, time, month, a time pattern or "= expression" (numbers take unit and precision)',
    );
    throws({ columns: [{ value: 'net', format: '0.00' }] }, /^column "net": format: "0\.00" is no time pattern/);
  });

  it('reads an option without a value (YAML null) as not set', () => {
    const [c] = parse({
      columns: [
        {
          value: 'a',
          label: null,
          unit: null,
          precision: null,
          format: null,
          align: null,
          hide_below: null,
          strong: null,
          color: null,
          aggregate: null,
          sortable: null,
          digit_grouping: null,
          id: null,
        },
      ],
    }).columns;
    assert.ok(c);
    assert.deepEqual(
      [
        c.id,
        c.label,
        c.unit,
        c.precision,
        c.format.kind,
        c.align,
        c.hideBelow,
        c.strong(1, {}, null),
        c.color(1, {}, null),
        c.aggregate,
        c.sortable,
        c.grouping,
      ],
      ['a', 'a', null, null, 'auto', null, null, false, null, null, true, 'auto'],
    );
    assert.equal(parse({ dataset: null }).dataset, 'bills');
    assert.deepEqual(parse({ sort: { by: 'number', desc: null, order: null } }).sort, [{ id: 'number', desc: false }]);
    assert.deepEqual(parse({ group_by: { by: 'number', open: null, count: null } }).group, {
      id: 'number',
      open: 'all',
      count: null,
    });
    assert.throws(() => parseTableConfig({ data: DATA, columns: null }), {
      message: 'Missing `columns:` (the table columns)',
    });
  });

  it('reads a number id as text', () => {
    const spec = parse({ columns: [{ value: 'a', id: 2026 }], sort: '2026' });
    assert.deepEqual(
      [spec.columns[0]?.id, spec.columns[0]?.label, spec.sort],
      ['2026', '2026', [{ id: '2026', desc: false }]],
    );
  });

  it('keeps ids starting with "~" for the fields sort and group_by name', () => {
    throws(
      { columns: [{ value: 'a', id: '~b' }], sort: 'b' },
      'column "~b": id: "~b" starts with "~", which the card keeps for the fields sort and group_by name (give the column an id without it)',
    );
    throws({ columns: ['~b'] }, /^column "~b": id: "~b" starts with "~"/);
  });

  it('turns sort and group_by into column ids, with a hidden key column for a row field', () => {
    const spec = parse({
      columns: ['number', { value: 't', id: 'issued' }],
      sort: { by: 'issued', order: 'desc' },
      group_by: { by: 'year', open: 'first', count: ['bill', 'bills'] },
    });
    assert.deepEqual(spec.sort, [{ id: 'issued', desc: true }]);
    assert.deepEqual(spec.group, { id: '~year', open: 'first', count: ['bill', 'bills'] });
    const key = spec.columns.at(-1);
    assert.deepEqual(
      [key?.id, key?.key, key?.read({ year: 2026 }, { hass: null, range: null })],
      ['~year', true, 2026],
    );
    assert.deepEqual(parse({ sort: 'number' }).sort, [{ id: 'number', desc: false }]);
    assert.deepEqual(parse({ sort: [{ by: 'number', desc: true }, 'gross'] }).sort, [
      { id: 'number', desc: true },
      { id: '~gross', desc: false },
    ]);
    assert.equal(
      parse({ sort: 'year', group_by: 'year' }).columns.filter((c) => c.key).length,
      1,
      'one key column per reference',
    );
    assert.deepEqual(parse({ group_by: 'number' }).group, { id: 'number', open: 'all', count: null });
    assert.deepEqual(parse({ group_by: { by: 'number', count: true } }).group?.count, 'default');
    assert.deepEqual(parse({ group_by: { by: 'number', count: 'bills' } }).group?.count, ['bills']);
  });

  it('reads footer, limit and empty', () => {
    const totals = (footer: unknown) => parse({ columns: [{ value: 'gross', aggregate: 'sum' }], footer }).footer;
    assert.deepEqual(
      [parse({}).footer, totals(true), totals('Total'), parse({ footer: false }).footer],
      [null, true, 'Total', null],
    );
    assert.equal(parse({ limit: 12 }).limit, 12);
    assert.equal(parse({ empty: 'No bills' }).empty, 'No bills');
  });

  it('says what is wrong, naming the column', () => {
    throws({ columns: [{ label: 'x' }] }, 'column "1": needs value: (a row field or "= expression")');
    throws({ columns: [{ value: 'net', order: 'desc' }] }, /^column "net": unknown option "order" \(value, id, label/);
    throws(
      { columns: [{ value: 'net', precision: 'two' }] },
      'column "net": precision: a whole number of decimals (0–20), not "two"',
    );
    throws({ columns: [{ value: 'net', precision: 1.5 }] }, /precision: a whole number/);
    throws(
      { columns: [{ value: 'net', aggregate: 'avg' }] },
      'column "net": aggregate: sum, mean, count, min, max, not "avg"',
    );
    throws({ columns: [{ value: 'net', align: 'right' }] }, 'column "net": align: start, end, center, not "right"');
    throws(
      { columns: [{ value: 'net', hide_below: '400px' }] },
      'column "net": hide_below: a card width in px, not "400px"',
    );
    throws(
      { columns: [{ value: 'net', digit_grouping: 'yes' }] },
      'column "net": digit_grouping: auto, always, never, not "yes"',
    );
    throws({ columns: [{ value: 'net', strong: 'yes' }] }, 'column "net": strong: true, false or "= expression"');
    throws({ columns: [{ value: 'net', sortable: 'no' }] }, 'column "net": sortable: true or false');
    throws({ columns: [42] }, 'column 1: a row field or a mapping (value, label, …)');
    throws(
      { columns: ['net', { value: '= d.x', id: 'net' }] },
      'columns: two columns with id "net" (give one its own id:)',
    );
    throws({ columns: [{ value: '= d.net +', id: 'broken' }] }, /^column "broken": value " d\.net \+": Unexpected/);
    throws({ columns: [{ value: 'net', format: '= (' }] }, /^column "net": format " \(": /);
    throws({ digit_grouping: 'sometimes' }, 'digit_grouping: auto, always, never, not "sometimes"');
  });

  it('says what is wrong with sort, group_by, footer, limit and empty', () => {
    throws({ sort: { by: 'number', order: 'down' } }, 'sort.order: asc, desc, not "down"');
    throws({ sort: { by: 'number', direction: 'desc' } }, 'sort: unknown option "direction" (by, order, desc)');
    throws({ sort: { order: 'desc' } }, 'sort.by: a column id or a row field');
    throws({ sort: [{ by: 'number' }, 5] }, 'sort 2: a column id, or {by, order: asc | desc}');
    throws({ group_by: { by: 'year', open: 'last' } }, 'group_by.open: first, all, none, not "last"');
    throws(
      { group_by: { by: 'year', count: 3 } },
      'group_by.count: true, or the plural forms of the noun ([invoice, invoices])',
    );
    throws({ group_by: { by: 'year', collapsed: true } }, 'group_by: unknown option "collapsed" (by, open, count)');
    throws({ group_by: 5 }, 'group_by: a column id, or {by, open, count}');
    throws({ footer: 1 }, 'footer: true, false or its label');
    throws({ footer: true }, 'footer: no column has an aggregate (sum, mean, count, min, max)');
    throws(
      { footer: 'Total', group_by: { by: 'year' } },
      'footer: no column has an aggregate (sum, mean, count, min, max)',
    );
    throws({ limit: 0 }, 'limit: a whole number of rows above 0, not 0');
    throws({ limit: '10' }, 'limit: a whole number of rows above 0, not "10"');
    throws({ empty: false }, 'empty: a text');
  });

  it('finds the entities that dataset, column, sort and group_by expressions read by name', () => {
    const config = {
      data: { bills: { list: 'sensor.energy_bills', filter: "= d.gross > hass.states['input_number.limit'].state" } },
      columns: [
        { value: "= d.energy * hass.states['input_number.price'].state", id: 'cost' },
        { value: 'gross', color: "= hass.states['sensor.x'].state" },
      ],
      sort: [{ by: "= hass.states['input_select.order'].state === 'a' ? d.a : d.b" }],
      group_by: { by: "= d.v > Number(hass.states['input_number.split'].state)" },
    };
    assert.deepEqual(expressionEntities(config).sort(), [
      'input_number.limit',
      'input_number.price',
      'input_number.split',
      'input_select.order',
      'sensor.x',
    ]);
    assert.deepEqual(
      expressionEntities({
        data: {},
        columns: [],
        sort: "= hass.states['sensor.y'].state",
        group_by: "= hass.states['sensor.z'].state",
      }).sort(),
      ['sensor.y', 'sensor.z'],
    );
  });
});
