// Header items: values in a card's header, next to its name. An item shows an entity's state (or attribute), or a
// value of one of the card's datasets (`data:`): a field of its rows reduced to one number, with its change against
// another dataset (`vs:`), usually the same one with an `offset`. Items take Home Assistant's actions.

import { type ActionConfig, actionProblem, isAction } from './actions.ts';
import { type DatasetsConfig, entitiesOf, rowStep, sourceOf } from './datasets.ts';
import type { Expression } from './expression.ts';
import { ownValue } from './objects.ts';
import type { Row } from './rows.ts';
import { addCalendar } from './time.ts';

/** How a dataset item reduces its rows: the last value (default), the first, or all of them. */
export const HEADER_AGGREGATES = ['last', 'first', 'sum', 'mean', 'min', 'max'] as const;
export type HeaderAggregate = (typeof HEADER_AGGREGATES)[number];
/** How the change against `vs` reads: in percent (default), as a difference in the unit, or both. */
export const HEADER_DELTAS = ['percent', 'difference', 'both'] as const;
export type HeaderDelta = (typeof HEADER_DELTAS)[number];
/** Which way the change is good: its color. Without `better`, a change has the secondary text color. */
export const HEADER_BETTER = ['lower', 'higher'] as const;
export type HeaderBetter = (typeof HEADER_BETTER)[number];

/** One header item: an entity or a dataset, with its name, unit, precision and actions. */
export interface HeaderItemConfig {
  entity?: string;
  attribute?: string;
  name?: string;
  unit?: string;
  precision?: number;
  /** An expression over the value `v` and `hass`. */
  transform?: Expression;
  /** A dataset of the card instead of an entity. */
  data?: string;
  /** The field of its rows (default `v`). */
  value?: string;
  aggregate?: HeaderAggregate;
  /** Another dataset to compare with, up to the same moment. */
  vs?: string;
  delta?: HeaderDelta;
  better?: HeaderBetter;
  tap_action?: ActionConfig;
  hold_action?: ActionConfig;
  double_tap_action?: ActionConfig;
}

const ACTION_OPTIONS = ['tap_action', 'hold_action', 'double_tap_action'] as const;

const oneOf = (option: string, value: unknown, names: readonly string[]): string | null =>
  value === undefined || names.includes(value as string)
    ? null
    : `${option}: ${names.join(', ')}, not "${String(value)}"`;

/** The problem with a header item, shown in the item instead of its value; null when there is none. */
export function headerItemProblem(item: HeaderItemConfig, datasets?: DatasetsConfig): string | null {
  const known = (name: string): boolean => Object.hasOwn(datasets ?? {}, name);
  if (item.entity && item.data !== undefined) return 'header item: `entity:` or `data:`, not both';
  if (!item.entity && item.data === undefined) return 'header item needs `entity:` (or `data:`, a dataset)';
  if (item.data !== undefined && !known(String(item.data))) return `data: no dataset "${String(item.data)}"`;
  if (item.vs !== undefined && item.data === undefined) return 'vs: compares a dataset (`data:`) with another one';
  if (item.vs !== undefined && !known(String(item.vs))) return `vs: no dataset "${String(item.vs)}"`;
  const problems = [
    oneOf('aggregate', item.aggregate, HEADER_AGGREGATES),
    oneOf('delta', item.delta, HEADER_DELTAS),
    oneOf('better', item.better, HEADER_BETTER),
    ...ACTION_OPTIONS.map((option) => actionProblem(item[option], option)),
  ];
  return problems.find((p) => p !== null) ?? null;
}

/** The item's actions with the entity they act on (an entity item's, or a dataset's only entity). */
export function headerActions(
  item: HeaderItemConfig,
  datasets?: DatasetsConfig,
): { entity?: string } & Pick<HeaderItemConfig, (typeof ACTION_OPTIONS)[number]> {
  const entity = item.entity || datasetEntity(datasets, item.data, item.value);
  const actions: { entity?: string } & Pick<HeaderItemConfig, (typeof ACTION_OPTIONS)[number]> = {};
  if (entity) actions.entity = entity;
  for (const option of ACTION_OPTIONS) {
    const action = item[option];
    if (isAction(action)) actions[option] = action;
  }
  return actions;
}

/**
 * The entity behind a dataset's field: its only entity, or the entity of the column `field` of a wide source
 * (`statistics: {used: sensor.a, solar: sensor.b}`); undefined for derived datasets, literal rows and lists of several.
 */
export function datasetEntity(
  datasets: DatasetsConfig | undefined,
  name: string | undefined,
  field: string | undefined,
): string | undefined {
  const dataset = name === undefined ? undefined : ownValue(datasets, name);
  const kind = dataset ? sourceOf(dataset) : null;
  if (!dataset || (kind !== 'history' && kind !== 'statistics' && kind !== 'state')) return undefined;
  const source = dataset[kind];
  if (source === undefined) return undefined;
  const { list, columns } = entitiesOf(source);
  if (columns) return field === undefined ? undefined : ownValue(columns, field);
  return list.length === 1 ? list[0] : undefined;
}

// --- Values of dataset items -------------------------------------------------------------------------------------

const timeOf = (row: Row): number => {
  const t = row['t'];
  return t instanceof Date ? t.getTime() : typeof t === 'number' ? t : Number.NaN;
};

/** A row's value of `field`, weighted: a number, or null when it has none. */
interface Weighted {
  v: number;
  weight: number;
}

function reduce(values: readonly Weighted[], aggregate: HeaderAggregate): number | null {
  if (!values.length) return null;
  switch (aggregate) {
    case 'first':
      return values[0]?.v ?? null;
    case 'last':
      return values[values.length - 1]?.v ?? null;
    case 'sum':
      return values.reduce((s, x) => s + x.v * x.weight, 0);
    case 'mean': {
      const weight = values.reduce((s, x) => s + x.weight, 0);
      return weight > 0 ? values.reduce((s, x) => s + x.v * x.weight, 0) / weight : null;
    }
    case 'min':
      return Math.min(...values.map((x) => x.v));
    case 'max':
      return Math.max(...values.map((x) => x.v));
  }
}

/**
 * A dataset's `field` over its rows, reduced. With `until` (a time in ms), only up to that moment: rows from later
 * are left out, and the row whose period holds the moment counts in a sum or a mean for the part of its period gone
 * by (`step`, the time between its rows: a statistics period or a resample bucket). Yesterday's energy "up to now"
 * is so a fair comparison for today's so far.
 */
export function reduceRows(
  rows: readonly Row[],
  field: string,
  aggregate: HeaderAggregate,
  until?: { now: number; step: Parameters<typeof addCalendar>[1] | null },
): number | null {
  const values: Weighted[] = [];
  for (const row of [...rows].sort((a, b) => timeOf(a) - timeOf(b))) {
    const v = row[field];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    let weight = 1;
    if (until) {
      const t = timeOf(row);
      if (!(t <= until.now)) continue;
      const end = until.step ? addCalendar(t, until.step) : t;
      if (end > until.now) weight = (until.now - t) / (end - t);
    }
    values.push({ v, weight });
  }
  return reduce(values, aggregate);
}

/** What a dataset item shows: its value and, with `vs`, the value compared with up to now (null: none). */
export function headerValues(
  item: HeaderItemConfig,
  data: Readonly<Record<string, readonly Row[]>>,
  datasets: DatasetsConfig | undefined,
  now: number,
): { value: number | null; base: number | null } {
  const field = item.value ?? 'v';
  const aggregate = item.aggregate ?? 'last';
  const rows = item.data === undefined ? [] : (ownValue(data, item.data) ?? []);
  const value = item.data === undefined ? null : reduceRows(rows, field, aggregate);
  if (item.vs === undefined) return { value, base: null };
  const step = item.data === undefined ? null : rowStep(datasets, item.data);
  const until = { now: Math.min(now, coveredUntil(rows, field, step) ?? now), step: rowStep(datasets, item.vs) };
  return { value, base: reduceRows(ownValue(data, item.vs) ?? [], field, aggregate, until) };
}

/**
 * The end of the last row with a number in `field`, `step` after it (null without a step or rows). Hourly statistics
 * have no row for the hour in progress: at 21:20 today's rows end at 21:00, and yesterday is compared up to 21:00,
 * not 21:20 with a third of its 21:00 hour.
 */
function coveredUntil(
  rows: readonly Row[],
  field: string,
  step: Parameters<typeof addCalendar>[1] | null,
): number | null {
  if (!step) return null;
  let last: number | null = null;
  for (const row of rows) {
    const v = row[field];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const t = timeOf(row);
    if (Number.isFinite(t) && (last === null || t > last)) last = t;
  }
  return last === null ? null : addCalendar(last, step);
}

/** The change of `value` against `base`: the difference, and in percent of the base (null for a base of 0). */
export function headerChange(value: number, base: number): { difference: number; percent: number | null } {
  const difference = value - base;
  return { difference, percent: base === 0 ? null : (difference / Math.abs(base)) * 100 };
}
