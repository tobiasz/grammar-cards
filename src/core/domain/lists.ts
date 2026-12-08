// Lists of items → rows: a list in an entity's attributes (`list:` datasets) or a weather forecast (`forecast:`).
//
//   fields: {t: start, v: value, price: "= d.value * 100"}   # output field ← item key, or "= expression" over `d`
//
// A row holds the mapped fields first, then the fields derived from `t` (hour, day, weekday, month, year, date),
// `entity` and `series`, then every other key of the item unchanged; none of them overwrites an earlier one. An item
// key named like a derived field is the exception: the item's own value wins over the derived one (`month:
// "2024-01"` stays "2024-01"), which fills in only for an item without that key. `t`, and `start` / `end` when they
// are mapped, are times (parseTime). In a window (charts), a row without a valid time is dropped, and rows are kept
// when `t` lies in the window [start, end) (an item at the window end belongs to the next window), or, with `start`
// and `end` mapped, when the interval [start, end) overlaps it, sorted by `t`. Without a window (tables), every item
// is a row, in list order; a time that is not valid is null. An entry of an object map there also keeps its key as
// `key` and a text value as it is in `v` ({"Paper": "2026-12-09"} → key "Paper", v "2026-12-09"), so a table shows
// them without `fields:`; in a window (charts) rows are as they were.

import { compileFieldExpression, type ExpressionScope, isExpression, NO_SCOPE } from './expression.ts';
import { hasOwn, isRecord, ownValue, setOwn } from './objects.ts';
import { type DateLabels, numberOrNull, type Row, timeFields } from './rows.ts';
import { parseTime } from './time.ts';

/** An item of a list: one object. */
export type Item = Readonly<Record<string, unknown>>;

/** `fields:` as written: output field → item key or "= expression". */
export type FieldsConfig = Readonly<Record<string, string>>;

/** `fields:` compiled: output field and how to read it from an item, in config order. */
export type CompiledFields = readonly (readonly [field: string, read: (item: Item) => unknown])[];

/**
 * `fields` (after `defaults`, which it overrides) as readers: an item key, or an expression over the item `d` (with
 * `hass` and `range` from `scope`). Anything else than text reads nothing.
 */
export function compileFields(
  fields: FieldsConfig | undefined,
  defaults: FieldsConfig = {},
  scope: ExpressionScope = NO_SCOPE,
): CompiledFields {
  const merged = new Map(Object.entries({ ...defaults, ...(isRecord(fields) ? fields : {}) }));
  return [...merged].map(([field, source]): readonly [string, (item: Item) => unknown] => {
    if (isExpression(source)) {
      const f = compileFieldExpression(source, scope);
      return [field, (item) => f(item)];
    }
    return [field, typeof source === 'string' ? (item) => ownValue(item, source) : () => undefined];
  });
}

// The key of each item made from an entry of an object map (attributeItems), for the rows without a window.
const mapKeys = new WeakMap<Item, string>();

/**
 * The items of an attribute value: the objects of a list, or one {t: key, v: value} per entry of an object map
 * ({"2026-12-06T10:00:00+01:00": 512}), with the keys of a value that is an object as well, after `t` and `v`
 * ({"2026-11": {net: 120}} → {t: "2026-11", v: {net: 120}, net: 120}); nothing for anything else.
 */
export function attributeItems(value: unknown): Item[] {
  if (Array.isArray(value)) return value.filter(isRecord);
  if (!isRecord(value)) return [];
  return Object.entries(value).map(([t, v]) => {
    const item: Record<string, unknown> = { t, v };
    if (isRecord(v)) for (const [key, field] of Object.entries(v)) if (!hasOwn(item, key)) setOwn(item, key, field);
    mapKeys.set(item, t);
    return item;
  });
}

export interface ItemRowsOptions {
  fields: CompiledFields;
  /**
   * The dataset's window on the axis, and the axis time of a recorded time (a dataset `offset`). The end is
   * exclusive, unless `includeEnd` (current states: their row is at now, where their data ends). null: no window,
   * every item is a row (see the top of this file).
   */
  bounds: { start: number; end: number; includeEnd?: boolean; toAxis: (t: number) => number } | null;
  entity: string;
  series: string;
  /** The dataset `transform` of `v` (null: a gap). */
  transform: ((v: number) => unknown) | null;
  /** One Date per instant (see sharedDates). */
  dateOf: (t: number) => Date;
  labels: DateLabels;
}

const INTERVAL_FIELDS = ['start', 'end'] as const;

/** Rows of `items` (see the top of this file): in a window sorted by `t`, without one in list order. */
export function itemRows(items: readonly Item[], o: ItemRowsOptions): Row[] {
  const mapped = new Set(o.fields.map(([field]) => field));
  const interval = INTERVAL_FIELDS.every((f) => mapped.has(f));
  // The previous valid time of each time field, so a local time that happens twice (DST) reads ascending.
  const previous = new Map<string, number>();
  const time = (field: string, value: unknown): number | null => {
    const t = parseTime(value, previous.get(field));
    if (t !== null) previous.set(field, t);
    return t === null || !o.bounds ? t : o.bounds.toAxis(t);
  };
  const value = (v: unknown): number | null => {
    const n = numberOrNull(v);
    return n === null || !o.transform ? n : numberOrNull(o.transform(n));
  };
  const out: [number, Row][] = [];
  for (const item of items) {
    const row: Record<string, unknown> = {};
    for (const [field, read] of o.fields) setOwn(row, field, read(item));
    const t = time('t', mapped.has('t') ? row['t'] : ownValue(item, 't'));
    if (t === null && o.bounds) continue;
    const date = t === null ? null : o.dateOf(t);
    row['t'] = date;
    let valid = true;
    for (const field of INTERVAL_FIELDS) {
      if (!mapped.has(field)) continue;
      const ms = time(field, row[field]);
      if (ms === null) valid = false;
      row[field] = ms === null ? null : o.dateOf(ms);
    }
    if (o.bounds && (!valid || t === null || !inWindow(row, t, interval, o.bounds))) continue;
    if (mapped.has('v')) row['v'] = value(row['v']);
    // The item's own key of a derived field's name wins over the field derived from `t` (see the top of this file).
    const derived = date
      ? Object.entries(timeFields(date, o.labels)).map(([key, v]): [string, unknown] => [
          key,
          hasOwn(item, key) ? ownValue(item, key) : v,
        ])
      : [];
    const rest: [string, unknown][] = [...derived, ['entity', o.entity], ['series', o.series]];
    // An entry of an object map without a window: its key, and a text value as it is (see the top of this file).
    const mapKey = o.bounds ? undefined : mapKeys.get(item);
    if (mapKey !== undefined) rest.push(['key', mapKey]);
    const itemValue = (v: unknown): unknown =>
      mapKey !== undefined && typeof v === 'string' && numberOrNull(v) === null ? v : value(v);
    for (const [key, v] of Object.entries(item)) rest.push([key, key === 'v' ? itemValue(v) : v]);
    for (const [key, v] of rest) if (!hasOwn(row, key)) setOwn(row, key, v);
    out.push([t ?? NaN, row]);
  }
  return o.bounds ? out.sort((a, b) => a[0] - b[0]).map(([, row]) => row) : out.map(([, row]) => row);
}

// In the window: the interval [start, end) overlaps it, or (without both ends mapped) `t` lies in [start, end).
function inWindow(
  row: Readonly<Record<string, unknown>>,
  t: number,
  interval: boolean,
  w: NonNullable<ItemRowsOptions['bounds']>,
): boolean {
  const start = row['start'];
  const end = row['end'];
  if (interval && start instanceof Date && end instanceof Date)
    return start.getTime() < w.end && end.getTime() > w.start;
  return t >= w.start && (t < w.end || (w.includeEnd === true && t === w.end));
}
