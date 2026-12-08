// The card's YAML configuration: its types, its vocabulary (alignments, aggregates, how groups open, digit grouping)
// and the checks the card makes on it, with the messages users see. parseTableConfig turns the YAML into a
// TableSpec, where every option has one meaning: columns with their expressions compiled (a syntax error is a config
// error, shown at once), sort keys and the grouping resolved to columns.
//
// Values come from YAML or the UI editor, so the types describe what the card expects, not what it is guaranteed.
// Unknown options of a column, `sort` or `group_by` are errors (a typo would otherwise do nothing); unknown card
// options are not, since Home Assistant adds its own (grid_options, visibility, …). An option without a value
// (`label:` in YAML, which reads null) is an option not set, everywhere.
//
// The `data:` option is the shared datasets.ts (with its checks), header items are header.ts; `span`, `refresh` and
// `live` mean what they mean in every card of the family (core/ui/data-feed.ts); every card checks `span` and
// `refresh` the same way (checkTimeOptions, core/domain/time.ts).

import { checkDatasets, datasetExpressions, type DatasetsConfig } from '../../core/domain/datasets.ts';
import {
  compileExpression,
  entitiesReadIn,
  type Expression,
  type ExpressionFormat,
  isExpression,
} from '../../core/domain/expression.ts';
import type { HeaderItemConfig } from '../../core/domain/header.ts';
import { isRecord, ownValue } from '../../core/domain/objects.ts';
import { parseRange, type RangeConfig, type RangeSpec } from '../../core/domain/range.ts';
import type { Row, TimeFields } from '../../core/domain/rows.ts';
import {
  checkTimeOptions,
  type Duration,
  hasTimePatternToken,
  type SpanConfig,
  TIME_PATTERN_TOKENS,
} from '../../core/domain/time.ts';

// --- Vocabulary --------------------------------------------------------------------------------------------------

/** A cell's alignment, in the reading direction: numbers and dates default to `end`, text to `start`. */
export const ALIGNS = ['start', 'end', 'center'] as const;
export type Align = (typeof ALIGNS)[number];

/** What a column shows in group rows and in the footer: TanStack Table's aggregation functions of the same name. */
export const AGGREGATES = ['sum', 'mean', 'count', 'min', 'max'] as const;
export type AggregateName = (typeof AGGREGATES)[number];

/** Which groups are open when the card is drawn (the user's clicks win from then on). */
export const GROUP_OPEN = ['first', 'all', 'none'] as const;
export type GroupOpen = (typeof GROUP_OPEN)[number];

/**
 * Thousands grouping of numbers: `auto` as the user's Home Assistant number format does, `always` also where the
 * language groups only from five digits (Polish "1 234,50"), `never` not at all (years, numbers of things).
 * `always` and `never` win over the user's number format (`always` groups with its `none` too): the card's author
 * chose them, while `auto` leaves it to the user.
 */
export const DIGIT_GROUPINGS = ['auto', 'always', 'never'] as const;
export type DigitGrouping = (typeof DIGIT_GROUPINGS)[number];

/** Named date formats; any other `format:` text is a time pattern (yyyy, MMM, d, HH, …) or an expression. */
export const DATE_FORMATS = ['date', 'datetime', 'time', 'month'] as const;
export type DateFormatName = (typeof DATE_FORMATS)[number];

const SORT_ORDERS = ['asc', 'desc'] as const;

/**
 * Fields derived from a row's time that are whole numbers of the calendar or the clock: a column of one is written
 * without thousands grouping ("2026", never "2,026"), unless it has its own `digit_grouping`, a unit or a precision.
 */
const CALENDAR_NUMBERS: readonly (keyof TimeFields)[] = ['year', 'hour'];

/** Ids of the hidden key columns `sort` and `group_by` make for a field or an expression (`~year`). */
const KEY_PREFIX = '~';

// --- The YAML ----------------------------------------------------------------------------------------------------

/** One column as written: a row field (`- numer` for short) or an expression, and how its cells look. */
export interface ColumnConfig {
  /** A row field (`netto`) or "= expression" over the row `d`, `hass` and `range`. */
  value?: string;
  /** The name `sort` and `group_by` use (a number is read as text); default the field name. */
  id?: string | number;
  /** The header; default the id. */
  label?: string;
  /** Written after numbers, with a no-break space where Home Assistant writes a space ("12,50 zł", "45%"). */
  unit?: string;
  /** Exactly this many decimals (amounts line up); without it at most two. */
  precision?: number;
  /**
   * Dates: date, datetime, time, month or a time pattern ("d.MM.yyyy", "MMM yyyy"); "= …" over `v`, `d`, `fmt`,
   * which runs for values only (an empty cell stays empty) and has `d` null in group rows and the footer.
   */
  format?: string;
  align?: Align;
  /** Bold cells: true, or "= expression" over `v`, `d`, `hass`. */
  strong?: boolean | Expression;
  /** A CSS color, a theme color (success, warning, error, info, primary, muted) or "= expression" giving one. */
  color?: string;
  /** Shown in group rows and in the footer. */
  aggregate?: AggregateName;
  /** Below this card width (px) the column hides and its values move to the line under each row. */
  hide_below?: number;
  /** false: its header does not sort the table. */
  sortable?: boolean;
  digit_grouping?: DigitGrouping;
}

const COLUMN_OPTIONS: readonly string[] = [
  'value',
  'id',
  'label',
  'unit',
  'precision',
  'format',
  'align',
  'strong',
  'color',
  'aggregate',
  'hide_below',
  'sortable',
  'digit_grouping',
];

/** One sort key: a column id (or a row field, or "= expression"), ascending unless `desc` or `order: desc`. */
export type SortKeyConfig = string | { by?: string; desc?: boolean; order?: 'asc' | 'desc' };
/** The rows' order: one key or several (the next key orders rows the previous one finds equal). */
export type SortConfig = SortKeyConfig | readonly SortKeyConfig[];

/** Group rows under a heading per value of a column (or a row field, `year`), with aggregates and a toggle. */
export type GroupByConfig =
  | string
  | {
      by?: string;
      open?: GroupOpen;
      /** The number of rows after the heading: true (in the user's language) or the noun's plural forms. */
      count?: boolean | string | readonly string[];
    };

export interface CardConfig {
  type?: string;
  name?: string;
  icon?: string;
  icon_color?: string;
  header?: readonly HeaderItemConfig[];
  data?: DatasetsConfig;
  /** The dataset the table shows (default: the first). */
  dataset?: string;
  /** The window of history and statistics datasets; lists show every item whatever the span. */
  span?: SpanConfig;
  /** Data refresh interval; false: only on load and reconnect. */
  refresh?: Duration | false;
  /** false: entity changes do not rebuild the table (it waits for a refresh). */
  live?: boolean;
  columns?: readonly (string | ColumnConfig)[];
  sort?: SortConfig;
  group_by?: GroupByConfig;
  /** A totals row of every column's `aggregate`: true (labelled in the user's language) or its label. */
  footer?: boolean | string;
  /** The first N rows in the order of `sort` (a click on a header reorders only those). */
  limit?: number;
  /** The text of a table without rows. */
  empty?: string;
  /** Thousands grouping of every column without its own. */
  digit_grouping?: DigitGrouping;
  /** A time range shared with the other cards of a group, and the buttons that pick it (core/domain/range.ts). */
  range?: RangeConfig;
}

// --- The parsed card ---------------------------------------------------------------------------------------------

/** What expressions see besides the row: Home Assistant and the window ({start, end, now} in ms). */
export interface CellScope {
  readonly hass: unknown;
  readonly range: unknown;
}

/** How a column writes its values. */
export type CellFormat =
  | { kind: 'auto' }
  | { kind: 'date'; name: DateFormatName }
  | { kind: 'pattern'; pattern: string }
  | { kind: 'expression'; write: (v: unknown, d: Row | null, fmt: ExpressionFormat, hass: unknown) => unknown };

/** A column with one meaning per option and its expressions compiled. */
export interface Column {
  id: string;
  label: string;
  /** The row field it reads, or null for an expression. */
  field: string | null;
  /** Its value in a row (an expression may throw: the message names the column). */
  read(row: Row, scope: CellScope): unknown;
  unit: string | null;
  /** Fixed decimals, or null (at most two). */
  precision: number | null;
  format: CellFormat;
  /** null: by what the values are (numbers and dates at the end). */
  align: Align | null;
  strong(v: unknown, row: Row | null, hass: unknown): boolean;
  /** A theme color name or CSS color, or null. */
  color(v: unknown, row: Row | null, hass: unknown): string | null;
  aggregate: AggregateName | null;
  hideBelow: number | null;
  sortable: boolean;
  grouping: DigitGrouping;
  /** A key column: what `sort` or `group_by` names when no column has that id; never shown. */
  key: boolean;
}

export interface SortKey {
  /** A column id. */
  id: string;
  desc: boolean;
}

export interface Grouping {
  /** The column whose values make the groups. */
  id: string;
  open: GroupOpen;
  /** No count, the count in the user's language, or with these plural forms (one, few, many). */
  count: null | 'default' | readonly string[];
}

export interface TableSpec {
  config: CardConfig;
  /** The dataset shown. */
  dataset: string;
  /** The card's digit grouping (its columns have their own): the numbers of rows in group headings. */
  grouping: DigitGrouping;
  /** Shown columns first, in config order, then key columns. */
  columns: readonly Column[];
  sort: readonly SortKey[];
  group: Grouping | null;
  /** null: no footer; true: labelled in the user's language. */
  footer: string | true | null;
  limit: number | null;
  /** `range:`, checked; null without one. */
  range: RangeSpec | null;
  empty: string | null;
}

// --- Checks ------------------------------------------------------------------------------------------------------

const quote = (v: unknown): string => JSON.stringify(v) ?? String(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isSet = (v: unknown): boolean => v !== undefined && v !== null;
// A YAML mapping without its options that have no value (null): those are not set.
const withoutNulls = (o: Readonly<Record<string, unknown>>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null));
const unknownOptions = (o: Readonly<Record<string, unknown>>, known: readonly string[]): string[] =>
  Object.keys(o).filter((k) => !known.includes(k));
// isExpression without its type guard: where it is false, a text is still a text.
const isCode = (v: unknown): boolean => isExpression(v);
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T =>
  typeof v === 'string' && (list as readonly string[]).includes(v);

function choice<T extends string>(where: string, list: readonly T[], v: unknown): T | null {
  if (v === undefined || v === null) return null;
  if (!oneOf(list, v)) throw new Error(`${where}: ${list.join(', ')}, not ${quote(v)}`);
  return v;
}

/**
 * The checks setConfig makes before anything else: datasets (checkDatasets), the dataset shown, every column and
 * the options naming columns. Expressions are compiled here, so a syntax error shows when the config is set.
 */
export function parseTableConfig(raw: unknown): TableSpec {
  if (!isRecord(raw)) throw new Error('Invalid configuration');
  // The trust boundary: past these checks the config is read as typed.
  const config = raw as CardConfig;
  if (!isRecord(config.data)) throw new Error('Missing `data:` (datasets)');
  checkTimeOptions(config);
  checkDatasets(config.data);
  const names = Object.keys(config.data);
  if (!names.length) throw new Error('data: needs a dataset');
  if (isSet(config.dataset) && !(typeof config.dataset === 'string' && names.includes(config.dataset))) {
    throw new Error(`dataset: no dataset ${quote(config.dataset)} in data: (${names.join(', ')})`);
  }
  const dataset = typeof config.dataset === 'string' ? config.dataset : (names[0] ?? '');
  const grouping = choice('digit_grouping', DIGIT_GROUPINGS, config.digit_grouping) ?? 'auto';
  if (!isSet(config.columns)) throw new Error('Missing `columns:` (the table columns)');
  if (!Array.isArray(config.columns) || !config.columns.length) throw new Error('columns: expected a list of columns');
  const columns = config.columns.map((c: unknown, i) => parseColumn(c, i, grouping));
  const seen = new Set<string>();
  for (const c of columns) {
    if (seen.has(c.id)) throw new Error(`columns: two columns with id ${quote(c.id)} (give one its own id:)`);
    seen.add(c.id);
  }
  const keys: Column[] = [];
  // A column id, or a key column reading that field or expression (one per distinct reference).
  const resolve = (where: string, by: unknown): string => {
    if (!isText(by)) throw new Error(`${where}: a column id or a row field`);
    if (seen.has(by)) return by;
    const id = `${KEY_PREFIX}${by}`;
    if (!keys.some((k) => k.id === id)) keys.push(keyColumn(id, by, where));
    return id;
  };
  const sort = parseSort(config.sort, resolve);
  const group = parseGroup(config.group_by, resolve);
  const footer = config.footer;
  if (footer !== undefined && footer !== null && typeof footer !== 'boolean' && typeof footer !== 'string') {
    throw new Error('footer: true, false or its label');
  }
  // A footer holds the aggregates; without one it would be a lone label.
  if ((footer === true || isText(footer)) && !columns.some((c) => c.aggregate !== null)) {
    throw new Error(`footer: no column has an aggregate (${AGGREGATES.join(', ')})`);
  }
  const limit = config.limit;
  if (limit !== undefined && limit !== null && !(typeof limit === 'number' && Number.isInteger(limit) && limit > 0)) {
    throw new Error(`limit: a whole number of rows above 0, not ${quote(limit)}`);
  }
  if (config.empty !== undefined && config.empty !== null && typeof config.empty !== 'string')
    throw new Error('empty: a text');
  return {
    config,
    dataset,
    grouping,
    columns: [...columns, ...keys],
    sort,
    group,
    footer: footer === true ? true : isText(footer) ? footer : null,
    limit: typeof limit === 'number' ? limit : null,
    empty: typeof config.empty === 'string' ? config.empty : null,
    range: parseRange(config.range),
  };
}

// A column as written (a text is a field: `- numer`), checked and compiled.
function parseColumn(raw: unknown, index: number, cardGrouping: DigitGrouping): Column {
  if (typeof raw !== 'string' && !isRecord(raw))
    throw new Error(`column ${index + 1}: a row field or a mapping (value, label, …)`);
  const c = (typeof raw === 'string' ? { value: raw } : withoutNulls(raw)) as ColumnConfig;
  const unknown = unknownOptions(c as Readonly<Record<string, unknown>>, COLUMN_OPTIONS);
  // An id may be a number in YAML (`id: 2026`): the same name as text.
  const ownId = typeof c.id === 'number' && Number.isFinite(c.id) ? String(c.id) : c.id;
  const named = isText(ownId) ? ownId : isText(c.value) && !isCode(c.value) ? c.value : String(index + 1);
  const where = `column ${quote(named)}`;
  if (unknown.length)
    throw new Error(`${where}: unknown option ${unknown.map(quote).join(', ')} (${COLUMN_OPTIONS.join(', ')})`);
  if (!isText(c.value)) throw new Error(`${where}: needs value: (a row field or "= expression")`);
  if (ownId !== undefined && !isText(ownId)) throw new Error(`${where}: id: a name for sort and group_by`);
  const field = isCode(c.value) ? null : c.value.trim();
  const id = isText(ownId) ? ownId : (field ?? `column_${index + 1}`);
  if (id.startsWith(KEY_PREFIX)) {
    throw new Error(
      `${where}: id: ${quote(id)} starts with "${KEY_PREFIX}", which the card keeps for the fields sort and group_by name (give the column an id without it)`,
    );
  }
  if (c.label !== undefined && typeof c.label !== 'string' && typeof c.label !== 'number')
    throw new Error(`${where}: label: a text`);
  if (c.unit !== undefined && typeof c.unit !== 'string') throw new Error(`${where}: unit: a text`);
  const p = c.precision;
  if (p !== undefined && !(typeof p === 'number' && Number.isInteger(p) && p >= 0 && p <= 20)) {
    throw new Error(`${where}: precision: a whole number of decimals (0–20), not ${quote(p)}`);
  }
  if (c.format !== undefined && !isText(c.format))
    throw new Error(`${where}: format: ${DATE_FORMATS.join(', ')}, a time pattern or "= expression"`);
  // A text without a pattern token would be written as it is in every cell ("number", "0.00").
  if (!isCode(c.format) && !oneOf(DATE_FORMATS, c.format) && c.format !== undefined && !hasTimePatternToken(c.format)) {
    throw new Error(
      `${where}: format: ${quote(c.format)} is no time pattern (none of ${TIME_PATTERN_TOKENS.join(', ')}); a format is ${DATE_FORMATS.join(', ')}, a time pattern or "= expression" (numbers take unit and precision)`,
    );
  }
  if (c.strong !== undefined && typeof c.strong !== 'boolean' && !isExpression(c.strong))
    throw new Error(`${where}: strong: true, false or "= expression"`);
  if (c.color !== undefined && !isText(c.color))
    throw new Error(`${where}: color: a CSS color, a theme color or "= expression"`);
  const h = c.hide_below;
  if (h !== undefined && !(typeof h === 'number' && Number.isFinite(h) && h > 0))
    throw new Error(`${where}: hide_below: a card width in px, not ${quote(h)}`);
  if (c.sortable !== undefined && typeof c.sortable !== 'boolean') throw new Error(`${where}: sortable: true or false`);
  // Years and hours of a row's time are never grouped (see CALENDAR_NUMBERS); a column's own choice wins.
  const calendar =
    field !== null && (CALENDAR_NUMBERS as readonly string[]).includes(field) && !isText(c.unit) && p === undefined;
  return {
    id,
    // Every header has a name (a sort button without one has no accessible name).
    label: c.label !== undefined ? String(c.label) : id,
    field,
    read: reader(c.value, `${where}: value`),
    unit: isText(c.unit) ? c.unit : null,
    precision: typeof p === 'number' ? p : null,
    format: cellFormat(c.format, `${where}: format`),
    align: choice(`${where}: align`, ALIGNS, c.align),
    strong: strongOf(c.strong, `${where}: strong`),
    color: colorOf(c.color, `${where}: color`),
    aggregate: choice(`${where}: aggregate`, AGGREGATES, c.aggregate),
    hideBelow: typeof h === 'number' ? h : null,
    sortable: c.sortable !== false,
    grouping:
      choice(`${where}: digit_grouping`, DIGIT_GROUPINGS, c.digit_grouping) ?? (calendar ? 'never' : cardGrouping),
    key: false,
  };
}

// What `sort` or `group_by` names when no column has that id: a field or an expression, never shown.
function keyColumn(id: string, by: string, where: string): Column {
  return {
    id,
    label: '',
    field: isExpression(by) ? null : by,
    read: reader(by, where),
    unit: null,
    precision: null,
    format: { kind: 'auto' },
    align: null,
    strong: () => false,
    color: () => null,
    aggregate: null,
    hideBelow: null,
    sortable: true,
    grouping: 'never',
    key: true,
  };
}

// A field of the row, or an expression over the row `d`, `hass` and `range`; an error while it runs names `where`.
function reader(value: string, where: string): Column['read'] {
  if (!isCode(value)) {
    const field = value.trim();
    return (row) => ownValue(row, field);
  }
  const f = compileExpression<[d: Row, hass: unknown, range: unknown]>(value, ['d', 'hass', 'range'], where);
  return (row, scope) => guarded(where, () => f(row, scope.hass, scope.range));
}

function guarded<T>(where: string, run: () => T): T {
  try {
    return run();
  } catch (e) {
    throw new Error(`${where}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function cellFormat(format: string | undefined, where: string): CellFormat {
  if (format === undefined) return { kind: 'auto' };
  if (isExpression(format)) {
    const f = compileExpression<[v: unknown, d: Row | null, fmt: ExpressionFormat, hass: unknown]>(
      format,
      ['v', 'd', 'fmt', 'hass'],
      where,
    );
    return { kind: 'expression', write: (v, d, fmt, hass) => guarded(where, () => f(v, d, fmt, hass)) };
  }
  return oneOf(DATE_FORMATS, format) ? { kind: 'date', name: format } : { kind: 'pattern', pattern: format };
}

function strongOf(strong: boolean | Expression | undefined, where: string): Column['strong'] {
  if (!isCode(strong)) {
    const constant = strong === true;
    return () => constant;
  }
  const f = compileExpression<[v: unknown, d: Row | null, hass: unknown]>(strong, ['v', 'd', 'hass'], where);
  // An aggregate (no row) is strong only for a constant `strong: true`.
  return (v, d, hass) => d !== null && Boolean(guarded(where, () => f(v, d, hass)));
}

function colorOf(color: string | undefined, where: string): Column['color'] {
  if (!isCode(color)) {
    const constant = isText(color) ? color.trim() : null;
    return () => constant;
  }
  const f = compileExpression<[v: unknown, d: Row | null, hass: unknown]>(color, ['v', 'd', 'hass'], where);
  return (v, d, hass) => {
    if (d === null) return null;
    const c = guarded(where, () => f(v, d, hass));
    return isText(c) ? c.trim() : null;
  };
}

function parseSort(sort: unknown, resolve: (where: string, by: unknown) => string): SortKey[] {
  if (sort === undefined || sort === null) return [];
  const list: unknown[] = Array.isArray(sort) ? [...sort] : [sort];
  return list.map((item, i) => {
    const where = Array.isArray(sort) ? `sort ${i + 1}` : 'sort';
    if (typeof item === 'string') return { id: resolve(where, item), desc: false };
    if (!isRecord(item)) throw new Error(`${where}: a column id, or {by, order: asc | desc}`);
    const s = withoutNulls(item);
    const unknown = unknownOptions(s, ['by', 'desc', 'order']);
    if (unknown.length) throw new Error(`${where}: unknown option ${unknown.map(quote).join(', ')} (by, order, desc)`);
    const order = choice(`${where}.order`, SORT_ORDERS, s['order']);
    if (s['desc'] !== undefined && typeof s['desc'] !== 'boolean') throw new Error(`${where}.desc: true or false`);
    return { id: resolve(`${where}.by`, s['by']), desc: s['desc'] === true || order === 'desc' };
  });
}

function parseGroup(raw: unknown, resolve: (where: string, by: unknown) => string): Grouping | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'string') return { id: resolve('group_by', raw), open: 'all', count: null };
  if (!isRecord(raw)) throw new Error('group_by: a column id, or {by, open, count}');
  const group = withoutNulls(raw);
  const unknown = unknownOptions(group, ['by', 'open', 'count']);
  if (unknown.length) throw new Error(`group_by: unknown option ${unknown.map(quote).join(', ')} (by, open, count)`);
  const count = group['count'];
  const forms = typeof count === 'string' ? [count] : Array.isArray(count) ? [...count] : null;
  if (
    count !== undefined &&
    count !== null &&
    typeof count !== 'boolean' &&
    !(forms && forms.length && forms.every(isText))
  ) {
    throw new Error('group_by.count: true, or the plural forms of the noun ([invoice, invoices])');
  }
  return {
    id: resolve('group_by.by', group['by']),
    open: choice('group_by.open', GROUP_OPEN, group['open']) ?? 'all',
    count: count === true ? 'default' : forms ? forms.map((f) => String(f).trim()) : null,
  };
}

/**
 * Entities that the config's expressions read by name (`hass.states['input_number.limit']`): dataset `transform`,
 * `filter` and `fields`, the columns' `value`, `format`, `strong` and `color`, and `sort` and `group_by`. The table
 * is rebuilt when one of them changes; a name built at run time is not found (see statesRead).
 */
export function expressionEntities(config: Pick<CardConfig, 'data' | 'columns' | 'sort' | 'group_by'>): string[] {
  return entitiesReadIn([...datasetExpressions(config.data), config.columns, config.sort, config.group_by]);
}
