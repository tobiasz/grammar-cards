// What a cell holds and how it is written: what a column's values are (numbers, dates, text), each value made
// comparable as that (empty is undefined, which sorts last), its alignment, the text of a value or an aggregate,
// and the columns a narrow card hides (the UI writes their values in a line under each row instead).
//
// Writing goes through CellFormatter, the part of the card's formatter (core/adapters/format.ts) a cell needs, so the
// decisions stay here and Intl stays in the adapters.

import type { ExpressionFormat } from '../../core/domain/expression.ts';
import { numberOrNull, type Row } from '../../core/domain/rows.ts';
import { parseTime } from '../../core/domain/time.ts';
import type { AggregateName, Align, Column, DigitGrouping } from './config.ts';

/** What writing a cell needs from the card's formatter. */
export interface CellFormatter {
  /** Between `min` and `max` decimals, thousands grouped as `grouping` says. */
  decimals(value: unknown, min: unknown, max: unknown, grouping?: DigitGrouping): string;
  /** A time pattern (yyyy, MMMM, MMM, MM, ddd, dd, d, HH, mm). */
  pattern(p: string): (d: unknown) => string;
  time(d: Date): string;
  /** The space Home Assistant writes before a unit ("" before "°"). */
  unitSpace(unit: string): string;
  /** `fmt` in expressions; `fmt.date(d)` is the localized date. */
  expression: ExpressionFormat;
}

/** What a column's values are: it decides the sort, the alignment and how an empty column reads. */
export type ValueKind = 'number' | 'date' | 'text';

// Decimals of a number without `precision`: at most this many, never padded.
const DEFAULT_DECIMALS = 2;
const NBSP = '\u00a0';

const isValidDate = (v: unknown): v is Date => v instanceof Date && !Number.isNaN(v.getTime());

/** No value: null, undefined, "", NaN and an invalid Date (`new Date('garbage')` from an expression). */
export const isEmpty = (v: unknown): boolean =>
  v === undefined ||
  v === null ||
  v === '' ||
  (typeof v === 'number' && Number.isNaN(v)) ||
  (v instanceof Date && !isValidDate(v));

// A number in text as data gives it ("21.5", "-3", "1e3", Home Assistant states): not one with leading zeros ("007",
// a code that keeps its zeros), a comma or a unit.
const NUMERIC_TEXT = /^[+-]?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i;
const isNumeric = (v: unknown): boolean =>
  typeof v === 'number'
    ? Number.isFinite(v)
    : typeof v === 'string' && NUMERIC_TEXT.test(v.trim()) && Number.isFinite(Number(v));

// A time as data gives it: a valid Date or a time text of a day ("2026-11-05", ISO 8601). Not a number by itself,
// nor a month key ("2026-11"): written as a date it would say a day; `format: month` reads it as the month.
const DAY_TEXT = /^\d{4}-\d{2}-\d{2}/;
const isTime = (v: unknown): boolean =>
  isValidDate(v) || (typeof v === 'string' && DAY_TEXT.test(v.trim()) && parseTime(v) !== null);

/** A column of numbers whatever its values say: it has a unit or precision, or sums or averages them. */
export function isNumberColumn(column: Column): boolean {
  return column.unit !== null || column.precision !== null || column.aggregate === 'sum' || column.aggregate === 'mean';
}

/** A column of times: a date format or a time pattern, so its texts ("2026-11-05") are read as times. */
export function isDateColumn(column: Column): boolean {
  return column.format.kind === 'date' || column.format.kind === 'pattern';
}

/**
 * What the values of a column are, from the column and its values as rows give them:
 *   - numbers in a number column (isNumberColumn), and where every value is a number or a number in text;
 *   - dates in a date column (isDateColumn), and where most values are Dates or time texts of a day (one "n/a"
 *     among dates does not make the column text);
 *   - else numbers for `min` and `max` (of numbers, as `sum` and `mean` are), and text for the rest.
 * Empty values do not count.
 */
export function valueKind(column: Column, raws: readonly unknown[]): ValueKind {
  if (isNumberColumn(column)) return 'number';
  if (isDateColumn(column)) return 'date';
  const present = raws.filter((v) => !isEmpty(v));
  if (present.length && present.every(isNumeric)) return 'number';
  if (present.filter(isTime).length * 2 > present.length) return 'date';
  return column.aggregate === 'min' || column.aggregate === 'max' ? 'number' : 'text';
}

/**
 * A row's value as the table compares it in a column of `kind`: a number (numeric text too), a Date (time texts,
 * epoch numbers) or the value as it is; undefined for no value (null, "", NaN, an invalid Date) and for a value that
 * is not of the kind (text where a number or a time belongs), which sorts last.
 */
export function cellValue(kind: ValueKind, raw: unknown): unknown {
  if (isEmpty(raw)) return undefined;
  if (kind === 'number') return numberOrNull(raw) ?? undefined;
  if (kind === 'date') {
    if (raw instanceof Date) return raw;
    const t = parseTime(raw);
    return t === null ? undefined : new Date(t);
  }
  return raw;
}

/**
 * The column's alignment: as configured, else numbers and dates at the end (they line up), text at the start. The
 * first column heads its rows and starts where the group headings and the footer's label start, whatever it holds.
 */
export function cellAlign(column: Column, kind: ValueKind, first = false): Align {
  return column.align ?? (kind === 'text' || first ? 'start' : 'end');
}

/** What writing a cell needs besides the value. */
export interface CellContext {
  fmt: CellFormatter;
  /** The row, or null for an aggregate and a group heading. */
  row: Row | null;
  hass: unknown;
  /** Now (ms): `format: month` writes the year only for another year. */
  now: number;
}

/**
 * The text of a value in a column's cell: "" for no value (a format expression runs for values only). An error
 * while writing names the column.
 */
export function cellText(column: Column, value: unknown, ctx: CellContext): string {
  if (isEmpty(value)) return '';
  try {
    return valueText(column, value, ctx);
  } catch (e) {
    throw cellError(column, e);
  }
}

function valueText(column: Column, value: unknown, ctx: CellContext): string {
  const { format } = column;
  if (format.kind === 'expression') {
    const text = format.write(value, ctx.row, ctx.fmt.expression, ctx.hass);
    return text === undefined || text === null ? '' : String(text);
  }
  if (typeof value === 'number') return numberText(column, value, ctx.fmt);
  if (value instanceof Date) return dateText(column, value, ctx);
  if (typeof value === 'object') return JSON.stringify(value) ?? '';
  return String(value);
}

// An error while writing a cell of `column`, named by it (expression errors are named already).
function cellError(column: Column, e: unknown): Error {
  const message = e instanceof Error ? e.message : String(e);
  if (message.startsWith('column ')) return e instanceof Error ? e : new Error(message);
  return new Error(`column ${JSON.stringify(column.id)}: ${message}`);
}

/**
 * The text of an aggregate (group rows, the footer), whose `d` is null: a count is a whole number without the
 * unit, the others are written as the column's values.
 */
export function aggregateText(column: Column, aggregate: AggregateName, value: unknown, ctx: CellContext): string {
  if (aggregate === 'count') return typeof value === 'number' ? ctx.fmt.decimals(value, 0, 0, column.grouping) : '';
  return cellText(column, value, { ...ctx, row: null });
}

/** A number with the column's decimals (fixed with `precision`), grouping and unit ("1 234,50 zł", "45%"). */
export function numberText(column: Column, value: number, fmt: CellFormatter): string {
  const p = column.precision;
  const text = fmt.decimals(value, p ?? 0, p ?? DEFAULT_DECIMALS, column.grouping);
  const unit = column.unit;
  // A no-break space: the unit never wraps away from its number in a narrow column.
  return unit ? `${text}${fmt.unitSpace(unit) ? NBSP : ''}${unit}` : text;
}

function dateText(column: Column, d: Date, ctx: CellContext): string {
  const { fmt, now } = ctx;
  const { format } = column;
  const date = (): string => fmt.expression.date(d);
  if (format.kind === 'pattern') return fmt.pattern(format.pattern)(d);
  if (format.kind === 'date') {
    switch (format.name) {
      case 'date':
        return date();
      case 'time':
        return fmt.time(d);
      case 'datetime':
        return `${date()} ${fmt.time(d)}`;
      case 'month':
        return fmt.pattern(d.getFullYear() === new Date(now).getFullYear() ? 'MMMM' : 'MMMM yyyy')(d);
    }
  }
  // No format: the start of its day is a day, anything else a day and a time. The start, not 00:00: where DST skips
  // midnight (America/Santiago, 6 September 2026) a day starts at 01:00, and "2026-09-06" reads as that.
  const midnight = d.getTime() === new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return midnight ? date() : `${date()} ${fmt.time(d)}`;
}

/** The text of a group heading: the group column's own text, or for a key column a year as "2026", not "2,026". */
export function groupText(column: Column, value: unknown, ctx: CellContext): string {
  if (column.key && typeof value === 'number') return String(value);
  return cellText(column, value, { ...ctx, row: null });
}

/**
 * The columns hidden at a card `width` (px): those with a `hide_below` above it; none while the width is unknown.
 * One column always stays.
 */
export function hiddenColumns(columns: readonly Column[], width: number | null): Set<string> {
  const shown = columns.filter((c) => !c.key);
  if (width === null || !Number.isFinite(width) || width <= 0) return new Set();
  const hidden = shown.filter((c) => c.hideBelow !== null && width < c.hideBelow);
  if (hidden.length === shown.length) hidden.shift();
  return new Set(hidden.map((c) => c.id));
}
