// Rows of a dataset → the table on screen, through TanStack Table: every column's value per row (domain/cells.ts),
// sorted, limited, grouped with aggregates and expanded, with the footer's totals, written in the user's locale.
// The UI draws the TableModel it returns; TanStack's types stay in this file.
//
// - `limit` keeps the first N rows in the order of the config's `sort` (in list order without one); the user's sort
//   (a header click) reorders only those.
// - Groups come in the order of their first row in the current sort; a group row sorts by its aggregate when the sort
//   column has one (TanStack sorts group rows by their own values, and keeps the rest in index order). The group of
//   rows without a value reads "—".
// - `group_by.open: first` opens the first group in the order of the config's `sort`: a header click reorders the
//   groups, not which one is open.
// - A sum of no numbers is empty, as a mean of none is; a count is the number of rows, with a value or not.
// - A cell that cannot be written (a `format`, `strong` or `color` expression that throws) reads "⚠" and the model
//   carries the first such error, which the card shows in its badge: one cell does not stop the table, as one
//   header item does not stop the header. A `value` expression that throws stops it (the card's error view, or the
//   badge over the last table): values sort and group every row, as a chart channel draws every point.
// - Text sorts with Intl.Collator in the user's language (numbers in text by value: "FV/2" before "FV/10").
// - Which groups are open is the card's (the user's clicks, then `group_by.open`): a closed group's rows are left out
//   of the model. Which columns show is the card's too (key columns never, `hide_below` by width), so TanStack's
//   expanding and visibility features have nothing to add.

import {
  aggregationFn_count,
  aggregationFn_max,
  aggregationFn_mean,
  aggregationFn_min,
  aggregationFn_sum,
  columnGroupingFeature,
  constructAggregationFn,
  constructSortFn,
  constructTable,
  createColumnHelper,
  createGroupedRowModel,
  createSortedRowModel,
  rowAggregationFeature,
  rowSortingFeature,
  sortFn_basic,
  sortFn_datetime,
  tableFeatures,
} from '@tanstack/table-core';
import { storeReactivityBindings } from '@tanstack/table-core/store-reactivity-bindings';
import type { Formatter } from '../../core/adapters/format.ts';
import type { Row } from '../../core/domain/rows.ts';
import type { ChartWindow } from '../../core/domain/time.ts';
import {
  aggregateText,
  cellAlign,
  type CellContext,
  cellText,
  cellValue,
  groupText,
  isEmpty,
  type ValueKind,
  valueKind,
} from '../domain/cells.ts';
import type { AggregateName, Align, Column, SortKey, TableSpec } from '../domain/config.ts';
import { pluralForm, textsFor } from './texts.ts';

/** A column on screen (key columns are not). */
export interface ModelColumn {
  id: string;
  label: string;
  align: Align;
  kind: ValueKind;
  /** Its header sorts the table. */
  sortable: boolean;
  /** The current sort by this column (only the first sort key shows). */
  sort: 'ascending' | 'descending' | null;
  /** Hidden at the card's width: its values go to the line under each row. */
  hidden: boolean;
  aggregate: AggregateName | null;
}

export interface ModelCell {
  text: string;
  strong: boolean;
  /** A theme color name or a CSS color. */
  color: string | null;
}

export interface ModelRow {
  id: string;
  /** One per model column. */
  cells: ModelCell[];
}

export interface ModelGroup {
  id: string;
  /** The heading: the group's value ("—" for rows without one). */
  label: string;
  /** "3 invoices", or "" without `count`. */
  count: string;
  expanded: boolean;
  /** The aggregates, one per model column ("" without one). */
  cells: ModelCell[];
  /** Its rows, when expanded. */
  rows: ModelRow[];
}

export interface TableModel {
  columns: ModelColumn[];
  /** The groups (with group_by), or null. */
  groups: ModelGroup[] | null;
  /** The rows without group_by. */
  rows: ModelRow[];
  /** The footer's label and aggregates (one per model column), or null. */
  footer: { label: string; cells: ModelCell[] } | null;
  /** The text of a table without rows, or null when it has rows. */
  empty: string | null;
  /** Rows shown (after `limit`), collapsed groups' rows too. */
  size: number;
  /** The first error of a cell that could not be written (it reads "⚠"), or null. */
  problem: Error | null;
}

export interface ModelInput {
  spec: TableSpec;
  rows: readonly Row[];
  fmt: Formatter;
  hass: unknown;
  /** The window of the data (`range` in expressions). */
  range: ChartWindow | null;
  /** The sort the user chose with a header, or null: the config's. */
  sorting: readonly SortKey[] | null;
  /** Groups the user opened (true) or closed (false), by id; the others open as `group_by.open` says. */
  toggled: ReadonlyMap<string, boolean>;
  /** Columns hidden at the card's width. */
  hidden: ReadonlySet<string>;
  now: number;
}

/** A row with its value in every column (spec.columns order). */
interface Entry {
  row: Row;
  values: unknown[];
}

const EMPTY_CELL: ModelCell = { text: '', strong: false, color: null };
/** The text of a cell that could not be written. */
const FAILED = '\u26a0';
/** The heading of the group of rows without a value. */
const NO_VALUE = '\u2014';

// TanStack's sum counts a value that is not a number as 0, so a sum of no numbers would read "0,00 zł" where a mean
// of none is empty: none is undefined here too.
const sumOfNumbers = constructAggregationFn({
  aggregate: (context) =>
    context.rows.some((r) => typeof context.getValue(r) === 'number')
      ? aggregationFn_sum.aggregate(context)
      : undefined,
});

// The key a row's value groups by (TanStack groups by its text, and its group row id is "column:key"): no value is
// "", so the group of rows without one is not the group of the text "undefined".
const groupKey = (v: unknown): string => {
  if (isEmpty(v)) return '';
  if (v instanceof Date) return v.toISOString();
  return typeof v === 'object' && v !== null ? (JSON.stringify(v) ?? '') : String(v);
};

// The features, per language (the text sort's collator).
function makeFeatures(language: string) {
  const collator = new Intl.Collator(language, { numeric: true, sensitivity: 'base' });
  return tableFeatures({
    coreReactivityFeature: storeReactivityBindings(),
    rowSortingFeature,
    sortedRowModel: createSortedRowModel(),
    sortFns: {
      basic: sortFn_basic,
      datetime: sortFn_datetime,
      text: constructSortFn({ sort: (a: unknown, b: unknown) => collator.compare(String(a), String(b)) }),
    },
    rowAggregationFeature,
    // `count` is the number of rows, whatever their values (empty ones too): "12 bills" counts bills.
    aggregationFns: {
      sum: sumOfNumbers,
      mean: aggregationFn_mean,
      count: aggregationFn_count,
      min: aggregationFn_min,
      max: aggregationFn_max,
    },
    columnGroupingFeature,
    groupedRowModel: createGroupedRowModel(),
  });
}
type Features = ReturnType<typeof makeFeatures>;
const featuresByLanguage = new Map<string, Features>();
function featuresFor(language: string): Features {
  let features = featuresByLanguage.get(language);
  if (!features) {
    features = makeFeatures(language);
    featuresByLanguage.set(language, features);
  }
  return features;
}

const SORT_FN: Readonly<Record<ValueKind, 'basic' | 'datetime' | 'text'>> = {
  number: 'basic',
  date: 'datetime',
  text: 'text',
};

/** The table of `input.rows` as the card shows it (see the top of this file). */
export function tableModel(input: ModelInput): TableModel {
  const { spec, fmt, hidden } = input;
  const scope = { hass: input.hass, range: input.range };
  // What a column holds is decided on all its values as the rows give them; then each value is read as that.
  const raws = input.rows.map((row) => spec.columns.map((c) => c.read(row, scope)));
  const kinds: ValueKind[] = spec.columns.map((c, i) =>
    valueKind(
      c,
      raws.map((r) => r[i]),
    ),
  );
  const records: Entry[] = input.rows.map((row, n) => ({
    row,
    values: kinds.map((kind, i) => cellValue(kind, raws[n]?.[i])),
  }));
  const features = featuresFor(fmt.language);
  const h = createColumnHelper<Features, Entry>();
  const defs = h.columns(
    spec.columns.map((c, i) =>
      h.accessor((r: Entry) => r.values[i], {
        id: c.id,
        sortFn: SORT_FN[kinds[i] ?? 'text'],
        sortUndefined: 'last',
        // Given as undefined without an aggregate: left out, TanStack would sum every number column ("auto").
        aggregationFn: c.aggregate ?? undefined,
        getGroupingValue: (r: Entry) => groupKey(r.values[i]),
      }),
    ),
  );
  const sorted = (data: readonly Entry[], sorting: readonly SortKey[]): Entry[] => {
    if (!sorting.length) return [...data];
    const table = constructTable({
      features,
      columns: defs,
      data: [...data],
      state: { sorting: sorting.map((s) => ({ ...s })) },
    });
    return table.getSortedRowModel().rows.map((r) => r.original);
  };
  const limited = spec.limit === null ? records : sorted(records, spec.sort).slice(0, spec.limit);
  const sorting = input.sorting ?? spec.sort;
  const group = spec.group;
  const grouped = (order: readonly SortKey[]) =>
    constructTable({
      features,
      columns: defs,
      // In that order already: groups come in the order of their first row.
      data: sorted(limited, order),
      state: {
        sorting: order.map((s) => ({ ...s })),
        grouping: group ? [group.id] : [],
      },
      groupedColumnMode: false,
    });
  const table = grouped(sorting);

  const shown = spec.columns.map((c, i) => ({ c, i })).filter(({ c }) => !c.key);
  const ctx = (row: Row | null): CellContext => ({ fmt, row, hass: input.hass, now: input.now });
  let problem: Error | null = null;
  // A part of a cell, or `failed` when writing it throws (the first error is the model's problem).
  const safely = <T>(failed: T, write: () => T): T => {
    try {
      return write();
    } catch (e) {
      problem ??= e instanceof Error ? e : new Error(String(e));
      return failed;
    }
  };
  const cell = (c: Column, text: () => string, v: unknown, row: Row | null): ModelCell => ({
    text: safely(FAILED, text),
    strong: safely(false, () => c.strong(v, row, input.hass)),
    color: safely(null, () => c.color(v, row, input.hass)),
  });
  const leaf = (record: Entry, id: string): ModelRow => ({
    id,
    cells: shown.map(({ c, i }) => {
      const v = record.values[i];
      return cell(c, () => cellText(c, v, ctx(record.row)), v, record.row);
    }),
  });
  const aggregates = (value: (c: Column) => unknown): ModelCell[] =>
    shown.map(({ c }) => {
      const aggregate = c.aggregate;
      return aggregate ? cell(c, () => aggregateText(c, aggregate, value(c), ctx(null)), undefined, null) : EMPTY_CELL;
    });

  const language = fmt.language;
  const groups: ModelGroup[] = [];
  const rows: ModelRow[] = [];
  if (group) {
    const groupColumn = spec.columns.find((c) => c.id === group.id);
    const forms = group.count === 'default' ? textsFor(language).rows : group.count;
    const isGroup = (r: { getIsGrouped(): boolean }): boolean => r.getIsGrouped();
    // The first group in the order of the config's sort, whatever the user's.
    const first =
      group.open === 'first'
        ? (input.sorting ? grouped(spec.sort) : table).getRowModel().rows.find(isGroup)?.id
        : undefined;
    for (const r of table.getRowModel().rows) {
      if (!isGroup(r)) continue;
      const open = group.open === 'all' || r.id === first;
      const expanded = input.toggled.get(r.id) ?? open;
      const size = r.subRows.length;
      const label = groupColumn ? safely(FAILED, () => groupText(groupColumn, r.getValue(group.id), ctx(null))) : '';
      groups.push({
        id: r.id,
        label: label || NO_VALUE,
        // A number of rows, not a value of the group column: grouped as the card's numbers are.
        count: forms ? `${fmt.decimals(size, 0, 0, spec.grouping)} ${pluralForm(forms, size, language)}` : '',
        expanded,
        cells: aggregates((c) => r.getValue(c.id)),
        rows: expanded ? r.subRows.map((sub) => leaf(sub.original, sub.id)) : [],
      });
    }
  } else {
    for (const r of table.getRowModel().rows) rows.push(leaf(r.original, r.id));
  }

  const first = sorting[0];
  const columns: ModelColumn[] = shown.map(({ c, i }, n) => ({
    id: c.id,
    label: c.label,
    align: cellAlign(c, kinds[i] ?? 'text', n === 0),
    kind: kinds[i] ?? 'text',
    sortable: c.sortable,
    sort: first && first.id === c.id ? (first.desc ? 'descending' : 'ascending') : null,
    hidden: hidden.has(c.id),
    aggregate: c.aggregate,
  }));
  const texts = textsFor(language);
  const footer =
    spec.footer !== null && limited.length
      ? {
          label: spec.footer === true ? texts.total : spec.footer,
          cells: aggregates((c) => table.getColumn(c.id)?.getAggregationValue()),
        }
      : null;
  return {
    columns,
    groups: group ? groups : null,
    rows,
    footer,
    empty: limited.length ? null : (spec.empty ?? texts.empty),
    size: limited.length,
    problem,
  };
}

/**
 * The sort after a click on a column's header: the other direction when it sorts the table already, else that
 * column alone, ascending for text and descending for numbers and dates (the largest, the newest first).
 */
export function nextSort(current: readonly SortKey[], column: Pick<ModelColumn, 'id' | 'kind'>): SortKey[] {
  const first = current[0];
  if (first && first.id === column.id) return [{ id: column.id, desc: !first.desc }];
  return [{ id: column.id, desc: column.kind !== 'text' }];
}
