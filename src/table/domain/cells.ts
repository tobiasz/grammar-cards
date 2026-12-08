// What a cell holds and how it is written: a column's values made comparable (numbers, dates, text; empty is
// undefined, which sorts last), what the column's values are, its alignment, the text of a value or an aggregate,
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

const isEmpty = (v: unknown): boolean => v === undefined || v === null || v === '' || (typeof v === 'number' && Number.isNaN(v));

/** A column of numbers whatever its values say: it has a unit or precision, or sums or averages them. */
export function isNumberColumn(column: Column): boolean {
  return column.unit !== null || column.precision !== null || column.aggregate === 'sum' || column.aggregate === 'mean';
}

/** A column of times: a date format or a time pattern, so its texts ("2026-11-05") are read as times. */
export function isDateColumn(column: Column): boolean {
  return column.format.kind === 'date' || column.format.kind === 'pattern';
}

/**
 * A row's value as the table compares it: a number in a number column (numeric text too), a Date in a date column
 * (time texts, epoch numbers), anything else as it is; undefined for no value (null, "", NaN, text where a number
 * belongs), which sorts last.
 */
export function cellValue(column: Column, raw: unknown): unknown {
  if (isEmpty(raw)) return undefined;
  if (isNumberColumn(column)) return numberOrNull(raw) ?? undefined;
  if (isDateColumn(column) && !(raw instanceof Date)) {
    const t = parseTime(raw);
    return t === null ? raw : new Date(t);
  }
  return raw;
}

/** What the values of a column are: numbers or dates when every value is one, else text. */
export function valueKind(column: Column, values: readonly unknown[]): ValueKind {
  if (isNumberColumn(column)) return 'number';
  const present = values.filter((v) => v !== undefined);
  if (present.length && present.every((v) => typeof v === 'number')) return 'number';
  if (present.length && present.every((v) => v instanceof Date)) return 'date';
  return isDateColumn(column) && !present.length ? 'date' : 'text';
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
  /** The row, or null for an aggregate. */
  row: Row | null;
  hass: unknown;
  /** Now (ms): `format: month` writes the year only for another year. */
  now: number;
}

/** The text of a value in a column's cell: "" for no value. */
export function cellText(column: Column, value: unknown, ctx: CellContext): string {
  const { format } = column;
  if (format.kind === 'expression') {
    const text = format.write(value, ctx.row, ctx.fmt.expression, ctx.hass);
    return text === undefined || text === null ? '' : String(text);
  }
  if (isEmpty(value)) return '';
  if (typeof value === 'number') return numberText(column, value, ctx.fmt);
  if (value instanceof Date) return dateText(column, value, ctx);
  if (typeof value === 'object') return JSON.stringify(value) ?? '';
  return String(value);
}

/** The text of an aggregate (group rows, the footer): a count is a whole number without the unit. */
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
      case 'date': return date();
      case 'time': return fmt.time(d);
      case 'datetime': return `${date()} ${fmt.time(d)}`;
      case 'month': return fmt.pattern(d.getFullYear() === new Date(now).getFullYear() ? 'MMMM' : 'MMMM yyyy')(d);
    }
  }
  // No format: a date at local midnight is a day, anything else a day and a time.
  const midnight = d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0 && d.getMilliseconds() === 0;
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
