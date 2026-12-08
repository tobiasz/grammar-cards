// `range:`: a time range that every card of a group shares, as on a Grafana dashboard. A card with `options` shows
// them as buttons; a press selects that option for the whole group (core/ui/range.ts keeps the page's groups), a
// press on the selected one clears it. While an option is selected every card of the group fetches the option's
// span, with its statistics `period` and history `resample` when the option sets them; without a selection every
// card has its own span.
//
//   range:
//     group: house                  # required: the cards that share a range
//     options:                      # this card shows the buttons
//       - 24h                       # a span, as `span:` takes it (the button reads "24h")
//       - {span: 30d, label: 30 days, period: day}
//       - {span: {length: 12mo, end: month}, label: Year, period: month, resample: 1d}
//
// Here: the option as written, checked (errors name the option), the option a button and the group's selection are
// compared by (sameRange) and the config a selection gives (applyRange). No browser, no storage.

import {
  type DatasetConfig,
  type DatasetsConfig,
  type ResampleConfig,
  resampleOptions,
  sourceOf,
  STATISTICS_PERIODS,
  type StatisticsPeriod,
} from './datasets.ts';
import { isRecord } from './objects.ts';
import {
  calendarDuration,
  calendarOffset,
  type Duration,
  durationKey,
  isNoDuration,
  PERIOD_UNITS,
  type SpanConfig,
} from './time.ts';

/** An option as written: a span, or a mapping with its span, label, statistics period and history resample. */
export type RangeOptionConfig =
  | SpanConfig
  | {
      span?: SpanConfig;
      label?: string;
      period?: StatisticsPeriod;
      resample?: ResampleConfig;
    };

/** `range:` as written. */
export interface RangeConfig {
  group?: string;
  options?: readonly RangeOptionConfig[];
}

/** An option, checked. `period` and `resample` are null when the option leaves the datasets' own. */
export interface RangeOption {
  readonly span: SpanConfig;
  readonly label: string;
  readonly period: StatisticsPeriod | null;
  readonly resample: ResampleConfig | null;
}

/** `range:`, checked: the group and the options this card shows as buttons (none: the card follows the group). */
export interface RangeSpec {
  readonly group: string;
  readonly options: readonly RangeOption[];
}

const RANGE_KEYS = ['group', 'options'] as const;
const OPTION_KEYS = ['span', 'label', 'period', 'resample'] as const;
const SPAN_KEYS = ['length', 'start', 'end', 'offset'] as const;
const RESAMPLE_KEYS = ['every', 'func', 'fill'] as const;

const quote = (v: unknown): string => JSON.stringify(v) ?? String(v);
const unknownKeys = (o: Readonly<Record<string, unknown>>, known: readonly string[]): string[] =>
  Object.keys(o).filter((k) => !known.includes(k));
// An option without a value (`label:` in YAML reads null) is an option not set.
const isSet = (v: unknown): boolean => v !== undefined && v !== null;
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isDuration = (v: unknown): boolean => {
  const d = calendarDuration(v, null);
  return d !== null && !isNoDuration(d);
};

/** `range:` checked; null when the card has none. A mistake is a config error that names the option. */
export function parseRange(raw: unknown): RangeSpec | null {
  if (!isSet(raw)) return null;
  if (!isRecord(raw)) throw new Error(`range: expected a mapping (${RANGE_KEYS.join(', ')})`);
  const unknown = unknownKeys(raw, RANGE_KEYS);
  if (unknown.length)
    throw new Error(`range: unknown option ${unknown.map(quote).join(', ')} (${RANGE_KEYS.join(', ')})`);
  const { group, options } = raw as RangeConfig;
  if (!isText(group)) throw new Error("range.group: the name of the cards' group, such as house");
  if (!isSet(options)) return { group: group.trim(), options: [] };
  if (!Array.isArray(options) || !options.length)
    throw new Error('range.options: a list of spans, such as [24h, 7d, 30d]');
  const parsed = options.map((o: unknown, i) => parseOption(o, i));
  parsed.forEach((o, i) => {
    const twin = parsed.findIndex((other) => sameRange(other, o));
    if (twin !== i)
      throw new Error(`range option ${quote(o.label)}: the same range as option ${quote(parsed[twin]?.label)}`);
  });
  return { group: group.trim(), options: parsed };
}

// One option: a span (`7d`, `{length: 12mo, end: month}`) or {span, label, period, resample}.
function parseOption(raw: unknown, index: number): RangeOption {
  const mapping = isRecord(raw) && Object.hasOwn(raw, 'span') ? raw : null;
  const span: unknown = mapping ? mapping['span'] : raw;
  const label: unknown = mapping?.['label'];
  // Named by its label (in a mapping that lacks its span too), else its span, else its place.
  const given: unknown = isRecord(raw) ? raw['label'] : undefined;
  const named = isText(given) ? given : isText(span) ? span : String(index + 1);
  const where = `range option ${quote(named)}`;
  if (mapping) {
    const unknown = unknownKeys(mapping, OPTION_KEYS);
    if (unknown.length)
      throw new Error(`${where}: unknown option ${unknown.map(quote).join(', ')} (${OPTION_KEYS.join(', ')})`);
  } else if (
    isRecord(raw) &&
    (!SPAN_KEYS.some((k) => Object.hasOwn(raw, k)) || OPTION_KEYS.some((k) => Object.hasOwn(raw, k)))
  ) {
    // {label: Year} or {length: 12mo, label: Year}: an option mapping without its span.
    throw new Error(`${where}: needs span: (an option is a span, or a mapping of ${OPTION_KEYS.join(', ')})`);
  }
  checkSpan(where, span);
  if (isSet(label) && !isText(label) && typeof label !== 'number') throw new Error(`${where}: label: a text`);
  const period: unknown = mapping?.['period'];
  if (isSet(period) && !(STATISTICS_PERIODS as readonly unknown[]).includes(period)) {
    throw new Error(`${where}: period: ${STATISTICS_PERIODS.join(', ')}, not ${quote(period)}`);
  }
  const resample: unknown = mapping?.['resample'];
  if (isSet(resample)) checkResample(where, resample);
  return {
    span: span as SpanConfig,
    label: isSet(label) ? String(label).trim() : spanLabel(span as SpanConfig),
    period: isSet(period) ? (period as StatisticsPeriod) : null,
    resample: isSet(resample) ? (resample as ResampleConfig) : null,
  };
}

// A span as `span:` takes it: a duration, or {length, start, end, offset}; a range option needs its length.
function checkSpan(where: string, span: unknown): void {
  const units = PERIOD_UNITS.join(', ');
  if (isRecord(span)) {
    const unknown = unknownKeys(span, SPAN_KEYS);
    if (unknown.length)
      throw new Error(`${where}: span: unknown option ${unknown.map(quote).join(', ')} (${SPAN_KEYS.join(', ')})`);
    if (!isDuration(span['length'])) {
      throw new Error(
        `${where}: span: needs length: a duration such as 7d or 12mo, not ${quote(span['length'] ?? null)}`,
      );
    }
    for (const key of ['start', 'end'] as const) {
      const unit = span[key];
      if (isSet(unit) && !(PERIOD_UNITS as readonly unknown[]).includes(unit))
        throw new Error(`${where}: span.${key}: ${units}, not ${quote(unit)}`);
    }
    const offset = span['offset'];
    if (isSet(offset) && !isDuration(String(offset).replace(/^\s*[+-]/, ''))) {
      throw new Error(`${where}: span.offset: a signed duration such as -1d, not ${quote(offset)}`);
    }
    return;
  }
  if (!isDuration(span)) {
    throw new Error(
      `${where}: span: a duration such as 24h, 7d or 12mo, or {length, start, end, offset}, not ${quote(span ?? null)}`,
    );
  }
}

// A history `resample:`: a bucket length, or {every, func, fill} (func and fill as datasets take them).
function checkResample(where: string, resample: unknown): void {
  if (isRecord(resample)) {
    const unknown = unknownKeys(resample, RESAMPLE_KEYS);
    if (unknown.length)
      throw new Error(
        `${where}: resample: unknown option ${unknown.map(quote).join(', ')} (${RESAMPLE_KEYS.join(', ')})`,
      );
    if (!isSet(resample['every']) || isDuration(resample['every'])) return;
    throw new Error(`${where}: resample.every: a duration such as 1h, not ${quote(resample['every'])}`);
  }
  if (!isDuration(resample))
    throw new Error(`${where}: resample: a duration such as 1h, or {every, func, fill}, not ${quote(resample)}`);
}

/** A button's text without `label`: the span as written ("7d"; `{length: 12mo, end: month}` reads "12mo"). */
export function spanLabel(span: SpanConfig): string {
  return String(typeof span === 'object' && span !== null ? (span.length ?? '') : span).trim();
}

// The window a span gives, as text: equal for spans that give the same window (`24h` and `1d`, `12mo` and `1y`).
function spanKey(span: SpanConfig): string {
  const o =
    typeof span === 'object' && span !== null
      ? span
      : { length: span, start: undefined, end: undefined, offset: undefined };
  const length = calendarDuration(o.length, null);
  // chartWindow reads `start` before `end`.
  const anchor = o.start ? `start:${o.start}` : o.end ? `end:${o.end}` : 'now';
  return `${length ? durationKey(length) : '?'} ${anchor} ${durationKey(calendarOffset(o.offset))}`;
}

function resampleKey(resample: ResampleConfig | null): string {
  if (resample === null) return '-';
  const { step, func, fill } = resampleOptions(resample);
  return `${durationKey(step)} ${func} ${fill}`;
}

/** The option's range as text: equal for options with the same window, period and resample (labels aside). */
export function rangeKey(option: Pick<RangeOption, 'span' | 'period' | 'resample'>): string {
  return `${spanKey(option.span)} | ${option.period ?? '-'} | ${resampleKey(option.resample)}`;
}

/**
 * True when both are null or both give the same range: a button is pressed when its option is the group's selection,
 * which another card's button (with its own label) may have made.
 */
export function sameRange(a: RangeOption | null, b: RangeOption | null): boolean {
  if (a === b) return true;
  return a !== null && b !== null && rangeKey(a) === rangeKey(b);
}

/** The options of a card config that a range changes: the window and the datasets. */
export interface RangeTarget {
  span?: SpanConfig;
  graph_span?: Duration;
  data?: DatasetsConfig;
}

/**
 * The config with the selection applied (null: the config itself): the option's span replaces `span` (and
 * `graph_span`, its alias), its `period` that of every statistics dataset and its `resample` that of every history
 * dataset (not `as: intervals`, which has none), when the option sets them. Lists, states, forecasts, rows and
 * derived datasets stay as they are, and so do a dataset's own `span` and `offset`.
 */
export function applyRange<C extends RangeTarget>(config: C, option: RangeOption | null): C {
  if (!option) return config;
  const applied: Record<string, unknown> = { ...(config as Readonly<Record<string, unknown>>), span: option.span };
  delete applied['graph_span'];
  if (isRecord(config.data)) {
    applied['data'] = Object.fromEntries(
      Object.entries(config.data).map(([key, dataset]) => [key, rangeDataset(dataset, option)]),
    );
  }
  return applied as C;
}

function rangeDataset(dataset: DatasetConfig, option: RangeOption): DatasetConfig {
  if (!isRecord(dataset)) return dataset;
  const kind = sourceOf(dataset);
  if (kind === 'statistics' && option.period) return { ...dataset, period: option.period };
  if (kind === 'history' && option.resample !== null && dataset.as !== 'intervals')
    return { ...dataset, resample: option.resample };
  return dataset;
}

/** What the page remembers of a selection: the range, not the label (another card's button may have made it). */
export function storedRange(option: RangeOption): string {
  return JSON.stringify({ span: option.span, period: option.period, resample: option.resample });
}

/** A remembered selection read back; null when it is not one (another version, edited by hand). */
export function readStoredRange(text: string | null): RangeOption | null {
  if (text === null) return null;
  try {
    const o: unknown = JSON.parse(text);
    if (!isRecord(o)) return null;
    return parseOption({ span: o['span'], period: o['period'] ?? undefined, resample: o['resample'] ?? undefined }, 0);
  } catch {
    return null;
  }
}
