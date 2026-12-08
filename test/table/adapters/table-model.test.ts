import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createFormatter } from '../../../src/core/adapters/format.ts';
import type { Row } from '../../../src/core/domain/rows.ts';
import { type ModelInput, nextSort, type TableModel, tableModel } from '../../../src/table/adapters/table-model.ts';
import { parseTableConfig, type SortKey } from '../../../src/table/domain/config.ts';

const NOW = new Date(2026, 11, 6, 14, 45).getTime();
// Bills as a `list:` dataset gives them: `t` from `issued`, the derived `year`.
const bill = (issued: string, number: string, net: number | null, paid = true): Row => {
  const t = new Date(`${issued}T00:00:00`);
  return { t, year: t.getFullYear(), number, net, vat: net === null ? null : Math.round(net * 23) / 100, paid };
};
const BILLS: Row[] = [
  bill('2025-02-05', 'E/2025/01', 100),
  bill('2025-03-05', 'E/2025/02', 80),
  bill('2026-01-05', 'E/2025/12', 120),
  bill('2026-02-05', 'E/2026/01', null),
  bill('2026-03-05', 'E/2026/02', 90.5, false),
];
const COLUMNS = [
  { value: 't', label: 'Issued', format: 'd.MM.yyyy' },
  { value: 'number', label: 'Number' },
  { value: 'net', label: 'Net', unit: 'zł', precision: 2, aggregate: 'sum', color: "= d.paid ? null : 'error'" },
  { value: 'vat', label: 'VAT', unit: 'zł', precision: 2, aggregate: 'mean', strong: true },
];

function model(extra: Record<string, unknown>, o: Partial<Omit<ModelInput, 'spec'>> = {}): TableModel {
  const spec = parseTableConfig({
    data: { bills: { list: 'sensor.energy_bills', attribute: 'bills' } },
    columns: COLUMNS,
    ...extra,
  });
  return tableModel({
    spec,
    rows: BILLS,
    fmt: createFormatter({ language: 'pl' }),
    hass: null,
    range: null,
    sorting: null,
    toggled: new Map(),
    hidden: new Set(),
    now: NOW,
    ...o,
  });
}
const column = (m: TableModel, i: number): string[] => m.rows.map((r) => r.cells[i]?.text ?? '');
// The model of `rows` with columns and options of its own, in English.
const table = (
  extra: Record<string, unknown>,
  rows: Row[],
  o: Partial<Omit<ModelInput, 'spec' | 'rows'>> = {},
): TableModel =>
  tableModel({
    spec: parseTableConfig({ data: { d: { rows: [] } }, ...extra }),
    rows,
    fmt: createFormatter({ language: 'en' }),
    hass: null,
    range: null,
    sorting: null,
    toggled: new Map(),
    hidden: new Set(),
    now: NOW,
    ...o,
  });

describe('table model', () => {
  it('writes every cell in the locale, in list order without a sort', () => {
    const m = model({});
    assert.deepEqual(
      m.columns.map((c) => [c.id, c.label, c.align, c.kind, c.sort]),
      [
        ['t', 'Issued', 'start', 'date', null],
        ['number', 'Number', 'start', 'text', null],
        ['net', 'Net', 'end', 'number', null],
        ['vat', 'VAT', 'end', 'number', null],
      ],
    );
    assert.deepEqual(column(m, 0), ['5.02.2025', '5.03.2025', '5.01.2026', '5.02.2026', '5.03.2026']);
    assert.deepEqual(column(m, 2), ['100,00\u00a0zł', '80,00\u00a0zł', '120,00\u00a0zł', '', '90,50\u00a0zł']);
    assert.deepEqual(
      m.rows.map((r) => r.cells[2]?.color),
      [null, null, null, null, 'error'],
    );
    assert.deepEqual(
      m.rows.map((r) => r.cells[3]?.strong),
      [true, true, true, true, true],
    );
    assert.equal(m.size, 5);
    assert.equal(m.empty, null);
    assert.equal(m.groups, null);
  });

  it('sorts by the config, then by the user, empty values last either way', () => {
    assert.deepEqual(column(model({ sort: { by: 'net', order: 'desc' } }), 2), [
      '120,00\u00a0zł',
      '100,00\u00a0zł',
      '90,50\u00a0zł',
      '80,00\u00a0zł',
      '',
    ]);
    assert.deepEqual(column(model({ sort: 'net' }), 2), [
      '80,00\u00a0zł',
      '90,50\u00a0zł',
      '100,00\u00a0zł',
      '120,00\u00a0zł',
      '',
    ]);
    const user = model({ sort: 'net' }, { sorting: [{ id: 't', desc: true }] });
    assert.deepEqual(column(user, 1), ['E/2026/02', 'E/2026/01', 'E/2025/12', 'E/2025/02', 'E/2025/01']);
    assert.deepEqual(
      user.columns.map((c) => c.sort),
      ['descending', null, null, null],
    );
  });

  it('keeps a date column of dates when a value is no time: that cell is empty and sorts last', () => {
    const rows: Row[] = [
      { t: new Date(2026, 0, 5) },
      { t: 'n/a' },
      { t: new Date(2026, 1, 2) },
      { t: new Date(2025, 11, 7) },
    ];
    const formatted = table({ columns: [{ value: 't', format: 'd.MM.yyyy' }], sort: 't' }, rows);
    assert.equal(formatted.columns[0]?.kind, 'date');
    assert.deepEqual(column(formatted, 0), ['7.12.2025', '5.01.2026', '2.02.2026', '']);
    const plain = table({ columns: ['t'], sort: { by: 't', desc: true } }, [
      ...rows,
      { t: 'soon' },
      { t: '2026-03-01' },
    ]);
    assert.equal(plain.columns[0]?.kind, 'date', 'without a format: mostly dates');
    assert.deepEqual(column(plain, 0), ['3/1/2026', '2/2/2026', '1/5/2026', '12/7/2025', '', '']);
  });

  it('reads a column of numbers in text as numbers: sorted by value, with max and min', () => {
    const rows: Row[] = ['1.5', '1.25', '-5', '-10', '3'].map((x) => ({ x }));
    const m = table(
      {
        columns: ['n', { value: 'x', aggregate: 'max' }, { value: 'x', id: 'low', aggregate: 'min' }],
        sort: 'x',
        footer: true,
      },
      rows,
    );
    assert.equal(m.columns[1]?.kind, 'number');
    assert.deepEqual(column(m, 1), ['-10', '-5', '1.25', '1.5', '3']);
    assert.deepEqual(
      m.footer?.cells.map((c) => c.text),
      ['', '3', '-10'],
    );
    const mixed = table({ columns: [{ value: 'x', aggregate: 'max' }], footer: true }, [
      { x: '7' },
      { x: 'n/a' },
      { x: 12 },
    ]);
    assert.deepEqual(
      [column(mixed, 0), mixed.footer?.cells[0]?.text],
      [['7', '', '12'], '12'],
      'max is of numbers: text is empty',
    );
  });

  it('sorts text in the language, numbers in text by value', () => {
    const rows: Row[] = ['żółw', 'Zebra', 'ćma', 'cebula', 'B/10', 'B/9'].map((name) => ({ name }));
    const spec = parseTableConfig({ data: { d: { rows: [] } }, columns: ['name'], sort: 'name' });
    const m = tableModel({
      spec,
      rows,
      fmt: createFormatter({ language: 'pl' }),
      hass: null,
      range: null,
      sorting: null,
      toggled: new Map(),
      hidden: new Set(),
      now: NOW,
    });
    assert.deepEqual(column(m, 0), ['B/9', 'B/10', 'cebula', 'ćma', 'Zebra', 'żółw']);
  });

  it('keeps the first `limit` rows of the config sort; a header click reorders only those', () => {
    const latest = model({ sort: { by: 't', desc: true }, limit: 3 });
    assert.deepEqual(column(latest, 1), ['E/2026/02', 'E/2026/01', 'E/2025/12']);
    const reordered = model({ sort: { by: 't', desc: true }, limit: 3 }, { sorting: [{ id: 'number', desc: false }] });
    assert.deepEqual(column(reordered, 1), ['E/2025/12', 'E/2026/01', 'E/2026/02']);
    assert.equal(model({ limit: 2 }).rows.length, 2, 'without a sort: the first rows of the list');
  });

  it('groups rows with their aggregates, the groups in the order of the sort', () => {
    const m = model({
      sort: { by: 't', desc: true },
      group_by: { by: 'year', count: ['faktura', 'faktury', 'faktur'] },
    });
    assert.ok(m.groups);
    assert.deepEqual(
      m.groups.map((g) => [g.label, g.count, g.expanded, g.rows.length]),
      [
        ['2026', '3 faktury', true, 3],
        ['2025', '2 faktury', true, 2],
      ],
    );
    const [y2026, y2025] = m.groups;
    assert.deepEqual(
      y2026?.rows.map((r) => r.cells[1]?.text),
      ['E/2026/02', 'E/2026/01', 'E/2025/12'],
      'rows sorted inside their group',
    );
    assert.deepEqual(
      y2026?.cells.map((c) => c.text),
      ['', '', '210,50\u00a0zł', '24,21\u00a0zł'],
      'sum of net, mean of VAT (empty values left out)',
    );
    assert.deepEqual(
      y2025?.cells.map((c) => c.text),
      ['', '', '180,00\u00a0zł', '20,70\u00a0zł'],
    );
    assert.deepEqual(
      y2026?.cells.map((c) => c.strong),
      [false, false, false, true],
      'a constant `strong` holds for aggregates',
    );
    assert.deepEqual(
      y2026?.cells.map((c) => c.color),
      [null, null, null, null],
      'a color expression is for rows',
    );
    assert.deepEqual(
      model({ sort: 't', group_by: 'year' }).groups?.map((g) => g.label),
      ['2025', '2026'],
    );
    assert.deepEqual(
      model({ sort: { by: 'net', desc: true }, group_by: 'year' }).groups?.map((g) => g.label),
      ['2026', '2025'],
      'by their sum',
    );
  });

  it('heads the group of rows without a value with "—", apart from a text "undefined"', () => {
    const rows: Row[] = [
      { name: 'a', x: 1, year: 2026 },
      { name: 'b', x: 2, year: null },
      { name: 'c', x: 4 },
      { name: 'd', x: 8, year: 'undefined' },
    ];
    const m = table({ columns: ['name', { value: 'x', aggregate: 'sum' }], group_by: 'year' }, rows);
    assert.deepEqual(
      m.groups?.map((g) => [g.id, g.label, g.cells[1]?.text]),
      [
        ['~year:2026', '2026', '1'],
        ['~year:', '\u2014', '6'],
        ['~year:undefined', 'undefined', '8'],
      ],
    );
  });

  it('writes a group\u2019s number of rows with the card\u2019s digit grouping', () => {
    const rows: Row[] = Array.from({ length: 1500 }, () => ({ g: 'a', x: 1 }));
    const count = (digit_grouping: string, language = 'en') =>
      table(
        { columns: ['g', { value: 'x', aggregate: 'sum' }], group_by: { by: 'g', count: true }, digit_grouping },
        rows,
        { fmt: createFormatter({ language }) },
      ).groups?.[0]?.count;
    assert.equal(count('never'), '1500 rows');
    assert.equal(count('auto'), '1,500 rows');
    assert.equal(count('always', 'pl'), '1\u00a0500 wierszy');
  });

  it('heads groups of a year column as 2026, the derived year never grouped', () => {
    const m = table({ columns: ['year', 'n'], group_by: 'year', digit_grouping: 'always' }, [
      { year: 2026, n: 'a' },
      { year: 2025, n: 'b' },
    ]);
    assert.deepEqual(
      m.groups?.map((g) => [g.label, g.rows[0]?.cells[0]?.text]),
      [
        ['2026', '2026'],
        ['2025', '2025'],
      ],
    );
  });

  it('opens the first group, every group or none, and then as the user toggled them', () => {
    const open = (extra: Record<string, unknown>, toggled = new Map<string, boolean>()) =>
      model({ sort: { by: 't', desc: true }, ...extra }, { toggled }).groups?.map((g) => [
        g.label,
        g.expanded,
        g.rows.length,
      ]);
    assert.deepEqual(open({ group_by: { by: 'year', open: 'first' } }), [
      ['2026', true, 3],
      ['2025', false, 0],
    ]);
    assert.deepEqual(open({ group_by: { by: 'year', open: 'none' } }), [
      ['2026', false, 0],
      ['2025', false, 0],
    ]);
    const id = model({ group_by: 'year' }).groups?.find((g) => g.label === '2025')?.id ?? '';
    assert.deepEqual(open({ group_by: { by: 'year', open: 'first' } }, new Map([[id, true]])), [
      ['2026', true, 3],
      ['2025', true, 2],
    ]);
    assert.equal(model({ group_by: { by: 'year', count: true } }).groups?.[0]?.count, '2 wiersze');
    assert.equal(
      model({ group_by: { by: 'year', count: true } }, { fmt: createFormatter({ language: 'en' }) }).groups?.[0]?.count,
      '2 rows',
    );
    assert.equal(model({ group_by: 'year' }).groups?.[0]?.count, '', 'no count unless asked');
  });

  it('opens the first group of the config\u2019s sort, whatever the user sorts by', () => {
    const spec = { sort: { by: 't', desc: true }, group_by: { by: 'year', open: 'first' } };
    const open = (sorting: SortKey[] | null) => model(spec, { sorting }).groups?.map((g) => [g.label, g.expanded]);
    assert.deepEqual(open(null), [
      ['2026', true],
      ['2025', false],
    ]);
    assert.deepEqual(
      open([{ id: 't', desc: false }]),
      [
        ['2025', false],
        ['2026', true],
      ],
      'the groups reorder, 2026 stays open',
    );
    assert.deepEqual(open([{ id: 'net', desc: false }]), [
      ['2025', false],
      ['2026', true],
    ]);
  });

  it('adds the footer: every aggregate over all rows shown, in its label', () => {
    const m = model({ footer: true });
    assert.deepEqual(m.footer, {
      label: 'Razem',
      cells: [
        { text: '', strong: false, color: null },
        { text: '', strong: false, color: null },
        { text: '390,50\u00a0zł', strong: false, color: null },
        { text: '22,46\u00a0zł', strong: true, color: null },
      ],
    });
    assert.equal(
      model({ footer: 'Total', limit: 2, sort: 'net' }).footer?.cells[2]?.text,
      '170,50\u00a0zł',
      'after the limit',
    );
    assert.equal(model({ footer: true }, { fmt: createFormatter({ language: 'en' }) }).footer?.label, 'Total');
    const counted = parseTableConfig({
      data: { d: { rows: [] } },
      columns: [
        { value: 'number', aggregate: 'count' },
        { value: 't', format: 'd.MM.yyyy', aggregate: 'max' },
      ],
      footer: true,
    });
    const totals = tableModel({
      spec: counted,
      rows: BILLS,
      fmt: createFormatter({ language: 'pl' }),
      hass: null,
      range: null,
      sorting: null,
      toggled: new Map(),
      hidden: new Set(),
      now: NOW,
    });
    assert.deepEqual(
      totals.footer?.cells.map((c) => c.text),
      ['5', '5.03.2026'],
    );
  });

  it('leaves a sum of no numbers empty, as a mean of none; a count is the number of rows', () => {
    const rows: Row[] = [{ n: 'a', x: null, y: null, z: 1 }, { n: 'b', x: '', y: null }, { n: 'c' }];
    const m = table(
      {
        columns: [
          'n',
          { value: 'x', aggregate: 'sum', precision: 2 },
          { value: 'y', aggregate: 'mean', precision: 2 },
          { value: 'z', aggregate: 'count' },
        ],
        footer: true,
        group_by: 'n',
      },
      rows,
    );
    assert.deepEqual(
      m.footer?.cells.map((c) => c.text),
      ['', '', '', '3'],
    );
    assert.deepEqual(
      m.groups?.[0]?.cells.map((c) => c.text),
      ['', '', '', '1'],
    );
    assert.equal(
      table({ columns: ['n', { value: 'x', aggregate: 'sum', precision: 2 }], footer: true }, [
        { n: 'a', x: 0 },
        { n: 'b' },
      ]).footer?.cells[1]?.text,
      '0.00',
      'a sum of zeros is 0',
    );
  });

  it('writes a cell whose format throws as \u26a0, the rest of the table as usual, the error in `problem`', () => {
    const columns = [
      'n',
      { value: 'x', id: 'amount', aggregate: 'sum', format: "= d.paid ? fmt(v, 2) : '(' + fmt(v, 2) + ')'" },
    ];
    const m = table({ columns, footer: true, group_by: 'n' }, [
      { n: 'a', x: 1, paid: true },
      { n: 'b', x: 2, paid: false },
      { n: 'c', paid: true },
    ]);
    assert.deepEqual(
      m.groups?.flatMap((g) => g.rows.map((r) => r.cells[1]?.text)),
      ['1', '(2)', ''],
      'rows: the row is d; no value: no expression',
    );
    assert.deepEqual(
      m.groups?.map((g) => g.cells[1]?.text),
      ['\u26a0', '\u26a0', ''],
      'group rows: d is null',
    );
    assert.equal(m.footer?.cells[1]?.text, '\u26a0');
    assert.match(m.problem?.message ?? '', /^column "amount": format: .*null/);
    assert.equal(model({}).problem, null);
    const colored = table({ columns: [{ value: 'x', color: '= v.missing.name', strong: '= v.missing.name' }] }, [
      { x: 1 },
    ]);
    assert.deepEqual(
      colored.rows[0]?.cells[0],
      { text: '1', strong: false, color: null },
      'a throwing color or strong: the text stays',
    );
    assert.match(colored.problem?.message ?? '', /^column "x": strong: /, 'the first error');
    const heading = table({ columns: [{ value: 'g', format: '= v.missing.name' }, 'n'], group_by: 'g' }, [
      { g: 'a', n: 1 },
    ]);
    assert.equal(heading.groups?.[0]?.label, '\u26a0');
  });

  it('says the table is empty, in the config text or the language', () => {
    const none = (extra: Record<string, unknown>, language = 'pl') => {
      const spec = parseTableConfig({ data: { d: { rows: [] } }, columns: COLUMNS, footer: true, ...extra });
      return tableModel({
        spec,
        rows: [],
        fmt: createFormatter({ language }),
        hass: null,
        range: null,
        sorting: null,
        toggled: new Map(),
        hidden: new Set(),
        now: NOW,
      });
    };
    assert.equal(none({}).empty, 'Brak danych');
    assert.equal(none({}, 'en').empty, 'No data');
    assert.equal(none({ empty: 'No bills yet' }).empty, 'No bills yet');
    assert.equal(none({}).footer, null);
  });

  it('marks the columns hidden at the card width; key columns never show', () => {
    const m = model({ group_by: 'year' }, { hidden: new Set(['number']) });
    assert.deepEqual(
      m.columns.map((c) => [c.id, c.hidden]),
      [
        ['t', false],
        ['number', true],
        ['net', false],
        ['vat', false],
      ],
    );
  });

  it('reads expression columns with hass and the window', () => {
    const spec = parseTableConfig({
      data: { d: { rows: [] } },
      columns: [
        { value: "= d.net * hass.states['input_number.rate'].state", id: 'cost', precision: 1 },
        { value: '= range.end - range.start', id: 'span' },
      ],
    });
    const hass = { states: { 'input_number.rate': { state: '2' } } };
    const m = tableModel({
      spec,
      rows: [{ net: 1.5 }],
      fmt: createFormatter({ language: 'en' }),
      hass,
      range: { start: 0, end: 1000, now: 1000 },
      sorting: null,
      toggled: new Map(),
      hidden: new Set(),
      now: NOW,
    });
    assert.deepEqual(column(m, 0), ['3.0']);
    assert.deepEqual(column(m, 1), ['1,000']);
  });

  it('sorts by a clicked header: the other way when it sorts already, numbers and dates newest first', () => {
    const sort: SortKey[] = [{ id: 't', desc: true }];
    assert.deepEqual(nextSort(sort, { id: 't', kind: 'date' }), [{ id: 't', desc: false }]);
    assert.deepEqual(nextSort(sort, { id: 'net', kind: 'number' }), [{ id: 'net', desc: true }]);
    assert.deepEqual(nextSort([], { id: 'number', kind: 'text' }), [{ id: 'number', desc: false }]);
  });
});
