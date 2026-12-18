// The visual editor's form ("quick start"): simple charts of a few entities as a handful of choices, and the card
// config they stand for, both ways. `formToConfig` writes the config of a form; `configToForm` reads a config back
// into a form, or says why the form cannot show it (`reasons`). The editor opens a card only when the form writes it
// back with the same meaning, so nothing is lost on the next change: after reading a form, configToForm writes it
// again and compares (`sameMeaning`: dataset names, series labels and `span: 24h` aside).
//
// - Lines and areas: a dataset and a line per entity (`e1`, `e2`, …), an area under each line for `area`; one entity
//   colors its line (`stroke`), several color theirs through the color scale by label, with a legend.
// - Bars: one dataset of every entity (labels in `names`), bars side by side per hour, day or month (`x`), by the
//   span: today by the hour (24 hours from midnight: the hour of the day names one bar only within a day), 7 or
//   30 days by the day, 12 months by the month; the statistics' period or the history's resample bucket follows.
//   No time range buttons: a button's span would not fit the bars' hours, days or months.
// - Pie: one dataset of every entity (labels in `names`), a slice per entity: their state now, the average of their
//   history over the span, or the reduce of their statistics over the span (today, 7 or 30 days, 12 months): the
//   sum of a meter's `change`, else the mean, minimum or maximum. A donut has the total in the middle. No time range
//   buttons, as for bars.
// - Gauge: the pie's dataset and spans; one entity is a gauge, several are rings, each on its scale from `min` to
//   `max` (empty: the gauge's own, 0 to 100 for values in %), its value the state now, the average of its history,
//   or the statistics over the span (a meter's `change` added up). A needle shows one value.
// - Options the form leaves alone (`height`, `interactions`, `scales`, Home Assistant's `grid_options`, …) are kept
//   as written (`keptOptions`); any other option is a reason.

import { isRecord } from '../../core/domain/objects.ts';

export const QUICK_KINDS = ['line', 'area', 'bar', 'pie', 'gauge'] as const;
/** `state` (the value now) only for a pie or gauge. */
export const QUICK_SOURCES = ['history', 'statistics', 'state'] as const;
export const QUICK_SPANS = ['24h', '7d', '30d', '12mo'] as const;
export const QUICK_PERIODS = ['auto', 'hour', 'day', 'week', 'month'] as const;
export const QUICK_STATS = ['mean', 'min', 'max', 'change'] as const;
/** History resampled to a mean per bucket; '' keeps every change. */
export const QUICK_RESAMPLES = ['', '5min', '15min', '1h'] as const;

export type QuickKind = (typeof QUICK_KINDS)[number];
export type QuickSource = (typeof QUICK_SOURCES)[number];
export type QuickSpan = (typeof QUICK_SPANS)[number];
export type QuickPeriod = (typeof QUICK_PERIODS)[number];
export type QuickStat = (typeof QUICK_STATS)[number];
export type QuickResample = (typeof QUICK_RESAMPLES)[number];

export interface QuickEntity {
  entity: string;
  /** A CSS color; none: the theme's palette. */
  color?: string;
  /** The series' name as the config has it (kept); none: the entity's name. */
  label?: string;
}

export interface QuickForm {
  name: string;
  icon: string;
  entities: QuickEntity[];
  kind: QuickKind;
  smooth: boolean;
  /** A pie with a hole and the total in it. */
  donut: boolean;
  /** A gauge's scale; null: the gauge's own (0, and 100 for values in %). */
  min: number | null;
  max: number | null;
  /** A gauge with a needle (one entity). */
  needle: boolean;
  source: QuickSource;
  period: QuickPeriod;
  stat: QuickStat;
  resample: QuickResample;
  span: QuickSpan;
  /** Time range buttons on the card (lines and areas). */
  range: boolean;
  group: string;
  /** The entities' current values above the chart. */
  header: boolean;
  /** The range buttons' labels as the config has them, kept when the form writes the buttons again. */
  rangeLabels?: readonly string[];
}

/** Why the form cannot show a config; the editor words it (texts.ts). */
export type QuickReason =
  | { kind: 'option'; key: string }
  | { kind: 'datasetOption'; key: string; dataset: string }
  | { kind: 'markOption'; key: string; mark: string }
  | { kind: 'layer'; mark: string }
  | { kind: 'source'; dataset: string }
  | { kind: 'unusedDataset'; dataset: string }
  | { kind: 'span' }
  | { kind: 'header' }
  | { kind: 'rangeButtons' }
  | { kind: 'barsRange' }
  | { kind: 'layers' }
  | { kind: 'sharedDataset' }
  | { kind: 'settings' };

export const DEFAULT_GROUP = 'house';

/** Top-level options the form writes. */
const OWN = new Set(['name', 'icon', 'span', 'range', 'header', 'data', 'marks', 'color']);
/** Top-level options kept as written: Home Assistant's own (layout, visibility, card-mod) and the card's that do not
 * change what the form shows. */
const KEPT = new Set([
  'type',
  'grid_options',
  'layout_options',
  'view_layout',
  'visibility',
  'card_mod',
  'height',
  'refresh',
  'live',
  'interactions',
  'legend',
  'tooltip',
  'highlight',
  'accessibility',
  'scales',
  'guides',
  'margin',
  'clip',
  'focus',
]);
const DATASET_KEYS = new Set(['history', 'statistics', 'state', 'period', 'stat', 'resample', 'names']);
const LINE_KEYS = new Set(['data', 'x', 'y', 'stroke', 'label', 'curve']);
const AREA_KEYS = new Set(['data', 'x', 'y', 'fill', 'curve', 'gradient', 'decorative']);
const BAR_KEYS = new Set(['data', 'x', 'y', 'z', 'fill', 'radius', 'layout']);
const PIE_KEYS = new Set(['data', 'inner', 'center', 'reduce']);
const GAUGE_KEYS = new Set(['data', 'min', 'max', 'needle', 'reduce']);
/** A donut as the form writes it. */
const DONUT = { inner: 0.6, center: 'total' } as const;
/** A pie's reduce of statistics by value: a meter's change adds up (the default), the others as they are. */
const PIE_REDUCE: Readonly<Record<QuickStat, string | undefined>> = {
  change: undefined,
  mean: 'mean',
  min: 'min',
  max: 'max',
};
/** A gauge's: the same over the span (its default is the last value, so a meter's change is added up). */
const GAUGE_REDUCE: Readonly<Record<QuickStat, string>> = { change: 'sum', mean: 'mean', min: 'min', max: 'max' };

const SPANS: Readonly<Record<QuickSpan, unknown>> = {
  '24h': '24h',
  '7d': { length: '7d', end: 'day' },
  '30d': { length: '30d', end: 'day' },
  '12mo': { length: '12mo', end: 'month' },
};
const AUTO_PERIOD: Readonly<Record<QuickSpan, Exclude<QuickPeriod, 'auto'>>> = {
  '24h': 'hour',
  '7d': 'day',
  '30d': 'day',
  '12mo': 'month',
};
/** Bars: the window (24 hours: today), the bucket of history and the derived field each bar stands on, by span. */
const BAR_SPANS: Readonly<Record<QuickSpan, unknown>> = { ...SPANS, '24h': { length: '24h', end: 'day' } };
const BAR_BUCKET: Readonly<Record<QuickSpan, string>> = { '24h': '1h', '7d': '1d', '30d': '1d', '12mo': '1mo' };
const BAR_X: Readonly<Record<QuickSpan, string>> = { '24h': 'hour', '7d': 'day', '30d': 'day', '12mo': 'month' };
/** The range buttons the form offers: its spans, the year by month (with daily history). */
const RANGE_OPTIONS: readonly Readonly<Record<string, unknown>>[] = [
  { span: '24h' },
  { span: { length: '7d', end: 'day' } },
  { span: { length: '30d', end: 'day' } },
  { span: { length: '12mo', end: 'month' }, period: 'month', resample: '1d' },
];

/** Colors for entities without one when another has its own, without a theme palette. */
const PALETTE_FALLBACK = ['#38bdf8', '#fbbf24', '#a78bfa', '#34d399', '#f87171', '#fb923c'] as const;

/**
 * What the form needs from around it: an entity's name, the range buttons' labels in the user's language, and the
 * theme's palette, whose colors entities without their own take when another has one (as the chart draws them).
 */
export interface QuickContext {
  nameOf: (entity: string) => string;
  rangeLabels: readonly string[];
  palette?: readonly string[];
}

/** Equal as data: the same values, keys in any order. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b))
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  if (isRecord(a) && isRecord(b)) {
    const keys = Object.keys(a).filter((k) => a[k] !== undefined);
    const other = Object.keys(b).filter((k) => b[k] !== undefined);
    return keys.length === other.length && keys.every((k) => sameValue(a[k], b[k]));
  }
  return a === b;
}

/** The card config of a form, without `type` and the options kept as written (the editor adds those). */
export function formToConfig(form: QuickForm, context: QuickContext): Record<string, unknown> {
  const entities = form.entities.filter((e) => e.entity);
  const ids = entities.map((e) => e.entity);
  const labels = entities.map((e) => e.label ?? context.nameOf(e.entity));
  const config: Record<string, unknown> = {};
  if (form.name) config['name'] = form.name;
  if (form.icon) config['icon'] = form.icon;
  const gauge = form.kind === 'gauge';
  const pie = form.kind === 'pie' || gauge;
  // A pie or gauge of states now has no span; others cover the bars' windows (24 hours: today).
  const span = (form.kind === 'bar' || pie ? BAR_SPANS : SPANS)[form.span];
  if (!sameValue(span, '24h') && !(pie && form.source === 'state')) config['span'] = span;
  if (form.range && form.kind !== 'bar' && !pie) {
    config['range'] = {
      group: form.group || DEFAULT_GROUP,
      options: RANGE_OPTIONS.map((o, i) => {
        const { span, ...settings } = o;
        return { span, label: form.rangeLabels?.[i] || context.rangeLabels[i] || '', ...settings };
      }),
    };
  }
  if (form.header && ids.length) config['header'] = ids.map((entity) => ({ entity }));
  // Bars: the period of their span (an hourly bar over days would stand on the hour of the day).
  const period = form.period === 'auto' || form.kind === 'bar' ? AUTO_PERIOD[form.span] : form.period;
  const source = (list: string | readonly string[]): Record<string, unknown> => {
    if (form.source === 'statistics') return { statistics: list, period, stat: form.stat };
    // State is a pie's source only: anything else reads history.
    if (form.kind === 'bar') return { history: list, resample: BAR_BUCKET[form.span] };
    return form.resample ? { history: list, resample: form.resample } : { history: list };
  };

  if (pie) {
    const names = Object.fromEntries(ids.map((id, i) => [id, labels[i] ?? id]));
    const list = ids.length === 1 ? (ids[0] ?? '') : ids;
    const dataset =
      form.source === 'state'
        ? { state: list }
        : form.source === 'statistics'
          ? { statistics: list, period: AUTO_PERIOD[form.span], stat: form.stat }
          : { history: list };
    config['data'] = { main: { ...dataset, names } };
    const reduce =
      form.source === 'statistics'
        ? (gauge ? GAUGE_REDUCE : PIE_REDUCE)[form.stat]
        : form.source === 'history'
          ? 'mean'
          : undefined;
    if (gauge) {
      const scale = {
        ...(form.min !== null ? { min: form.min } : {}),
        ...(form.max !== null ? { max: form.max } : {}),
      };
      const needle = form.needle && ids.length === 1 ? { needle: true } : {};
      config['marks'] = [{ gauge: { data: 'main', ...scale, ...needle, ...(reduce ? { reduce } : {}) } }];
      // The gauge names its rings itself (or with the legend): colours only when an entity has its own.
      const { legend: _legend, ...colors } = colorScale(labels, entities, context.palette);
      if (Object.keys(colors).length) config['color'] = colors;
      return config;
    }
    config['marks'] = [{ pie: { data: 'main', ...(form.donut ? DONUT : {}), ...(reduce ? { reduce } : {}) } }];
    config['color'] = colorScale(labels, entities, context.palette);
    return config;
  }

  if (form.kind === 'bar') {
    const one = ids.length === 1;
    const names = Object.fromEntries(ids.map((id, i) => [id, labels[i] ?? id]));
    config['data'] = { main: { ...source(one ? (ids[0] ?? '') : ids), names } };
    const bar: Record<string, unknown> = { data: 'main', x: BAR_X[form.span], y: 'v', radius: 3 };
    if (!one) Object.assign(bar, { z: 'series', layout: 'group' });
    else if (entities[0]?.color) bar['fill'] = entities[0].color;
    config['marks'] = [{ barY: bar }];
    if (!one) config['color'] = colorScale(labels, entities, context.palette);
    return config;
  }

  const data: Record<string, unknown> = {};
  const marks: Record<string, unknown>[] = [];
  entities.forEach((e, i) => {
    const key = `e${i + 1}`;
    data[key] = source(e.entity);
    if (form.kind === 'area') {
      const area: Record<string, unknown> = { data: key, x: 't', y: 'v', gradient: [0.35, 0], decorative: true };
      // Several entities: the area takes its line's color from the color scale (marks on one dataset share it).
      if (ids.length === 1 && e.color) area['fill'] = e.color;
      if (form.smooth) area['curve'] = 'smooth';
      marks.push({ areaY: area });
    }
    const line: Record<string, unknown> = { data: key, x: 't', y: 'v', label: labels[i] };
    if (ids.length === 1 && e.color) line['stroke'] = e.color;
    if (form.smooth) line['curve'] = 'smooth';
    marks.push({ lineY: line });
  });
  config['data'] = data;
  config['marks'] = marks;
  if (ids.length > 1) config['color'] = colorScale(labels, entities, context.palette);
  return config;
}

// Several entities: the legend, and their colors when one of them has its own (the others take the palette's).
function colorScale(
  labels: readonly string[],
  entities: readonly QuickEntity[],
  palette: readonly string[] = [],
): Record<string, unknown> {
  if (!entities.some((e) => e.color)) return { legend: true };
  const colors = palette.length ? palette : PALETTE_FALLBACK;
  const range = entities.map((e, i) => e.color ?? colors[i % colors.length]);
  return { domain: [...labels], range, legend: true };
}

/** The options of `config` the form keeps as written. */
export function keptOptions(config: unknown): Record<string, unknown> {
  const c = isRecord(config) ? config : {};
  return Object.fromEntries(Object.entries(c).filter(([key]) => KEPT.has(key)));
}

type Mark = { type: string; options: Readonly<Record<string, unknown>> };

/** The form showing `config`, or why it cannot. */
export function configToForm(config: unknown): { form: QuickForm } | { reasons: QuickReason[] } {
  const reasons: QuickReason[] = [];
  const why = (reason: QuickReason): void => {
    if (!reasons.some((r) => sameValue(r, reason))) reasons.push(reason);
  };
  const c = isRecord(config) ? config : {};
  for (const key of Object.keys(c)) if (!OWN.has(key) && !KEPT.has(key)) why({ kind: 'option', key });

  const data = isRecord(c['data']) ? c['data'] : {};
  const datasets = Object.entries(data).map(([name, d]) => [name, isRecord(d) ? d : {}] as const);
  for (const [name, d] of datasets) {
    for (const key of Object.keys(d)) if (!DATASET_KEYS.has(key)) why({ kind: 'datasetOption', key, dataset: name });
    const sources = ['history', 'statistics', 'state'].filter((k) => d[k] !== undefined);
    if (sources.length !== 1 || !isEntityList(d[sources[0] ?? ''])) why({ kind: 'source', dataset: name });
  }

  const marks: Mark[] = (Array.isArray(c['marks']) ? c['marks'] : []).map((m) => {
    const [type, options] = isRecord(m) ? (Object.entries(m)[0] ?? ['', {}]) : ['', {}];
    return { type, options: isRecord(options) ? options : {} };
  });
  for (const { type, options } of marks) {
    const keys =
      type === 'lineY'
        ? LINE_KEYS
        : type === 'areaY'
          ? AREA_KEYS
          : type === 'barY'
            ? BAR_KEYS
            : type === 'pie'
              ? PIE_KEYS
              : type === 'gauge'
                ? GAUGE_KEYS
                : null;
    if (!keys) why({ kind: 'layer', mark: type });
    else for (const key of Object.keys(options)) if (!keys.has(key)) why({ kind: 'markOption', key, mark: type });
  }
  for (const [name] of datasets)
    if (!marks.some((m) => m.options['data'] === name)) why({ kind: 'unusedDataset', dataset: name });

  const bars = marks.filter((m) => m.type === 'barY');
  const pies = marks.filter((m) => m.type === 'pie');
  const gauges = marks.filter((m) => m.type === 'gauge');
  const lines = marks.filter((m) => m.type === 'lineY');
  const areas = marks.filter((m) => m.type === 'areaY');
  const kind: QuickKind = gauges.length
    ? 'gauge'
    : pies.length
      ? 'pie'
      : bars.length
        ? 'bar'
        : areas.length
          ? 'area'
          : 'line';
  // Pies and gauges: one entry for both in what follows (their dataset, spans and entities are the same).
  const round = kind === 'pie' || kind === 'gauge';
  if (!marks.length || ((bars.length || round) && marks.length > 1)) why({ kind: 'layers' });
  const first = datasets[0]?.[1] ?? {};
  const states = first['state'] !== undefined;
  if (states && !round) why({ kind: 'source', dataset: datasets[0]?.[0] ?? '' });
  const spans = kind === 'bar' || round ? BAR_SPANS : SPANS;
  // A pie or gauge of states now: no span of its own (the form writes none).
  const span =
    states && round && c['span'] === undefined
      ? '24h'
      : QUICK_SPANS.find((k) => sameValue(spans[k], c['span'] ?? '24h'));
  if (!span) why({ kind: 'span' });

  const range = c['range'];
  let rangeLabels: string[] | undefined;
  if (range !== undefined) {
    if (kind === 'bar' || round) why({ kind: 'barsRange' });
    const options = isRecord(range) && Array.isArray(range['options']) ? range['options'] : null;
    const shown =
      isRecord(range) &&
      Object.keys(range).every((k) => k === 'group' || k === 'options') &&
      (range['group'] === undefined || typeof range['group'] === 'string') &&
      options !== null &&
      options.length === RANGE_OPTIONS.length &&
      options.every((o, i) => isRecord(o) && sameValue({ ...o, label: undefined }, RANGE_OPTIONS[i]));
    if (!shown) why({ kind: 'rangeButtons' });
    else rangeLabels = options.map((o) => (isRecord(o) && typeof o['label'] === 'string' ? o['label'] : ''));
  }

  // The entities in order, with their colors and labels.
  const color = isRecord(c['color']) ? c['color'] : {};
  const domain = Array.isArray(color['domain']) ? color['domain'] : [];
  const colors = Array.isArray(color['range']) ? color['range'] : [];
  const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
  const entities: QuickEntity[] = [];
  const add = (entity: string, own: unknown, label: unknown): void => {
    const e: QuickEntity = { entity };
    if (text(own)) e.color = String(own);
    if (text(label)) e.label = String(label);
    entities.push(e);
  };
  if (kind === 'bar' || round) {
    const bar = bars[0]?.options ?? {};
    const list = [first['history'] ?? first['statistics'] ?? first['state']]
      .flat()
      .filter((e): e is string => typeof e === 'string');
    const names = isRecord(first['names']) ? first['names'] : {};
    list.forEach((entity, i) => {
      const at = domain.indexOf(names[entity]);
      add(entity, kind === 'bar' && list.length === 1 ? bar['fill'] : colors[at >= 0 ? at : i], names[entity]);
    });
  } else {
    for (const line of lines) {
      const d = data[String(line.options['data'])];
      const entity = isRecord(d) ? (d['history'] ?? d['statistics']) : undefined;
      if (typeof entity !== 'string') {
        why({ kind: 'sharedDataset' });
        continue;
      }
      const at = domain.indexOf(line.options['label']);
      add(entity, lines.length === 1 ? line.options['stroke'] : colors[at], line.options['label']);
    }
  }

  const header = c['header'];
  const headerShown =
    Array.isArray(header) &&
    header.length === entities.length &&
    header.every((h, i) => isRecord(h) && Object.keys(h).join() === 'entity' && h['entity'] === entities[i]?.entity);
  if (header !== undefined && !headerShown) why({ kind: 'header' });
  if (reasons.length) return { reasons };

  const gaugeOptions = gauges[0]?.options ?? {};
  // A scale the form can show: a number, or none (an expression or one per ring is the code editor's).
  const scale = (key: 'min' | 'max'): number | null => {
    const v = gaugeOptions[key];
    if (v === undefined) return null;
    if (typeof v !== 'number') why({ kind: 'markOption', key, mark: 'gauge' });
    return typeof v === 'number' ? v : null;
  };
  const min = scale('min');
  const max = scale('max');
  if (reasons.length) return { reasons };
  const statistics = first['statistics'] !== undefined;
  const pie = pies[0]?.options ?? {};
  const period = (QUICK_PERIODS as readonly unknown[]).includes(first['period'])
    ? (first['period'] as QuickPeriod)
    : 'auto';
  const resample = first['resample'];
  const form: QuickForm = {
    name: text(c['name']) ?? '',
    icon: text(c['icon']) ?? '',
    entities,
    kind,
    smooth: kind === 'bar' || marks.some((m) => m.options['curve'] === 'smooth'),
    donut: pie['inner'] !== undefined,
    min,
    max,
    needle: gaugeOptions['needle'] === true,
    source: statistics ? 'statistics' : states ? 'state' : 'history',
    period: kind === 'bar' || round || period === AUTO_PERIOD[span ?? '24h'] ? 'auto' : period,
    stat: (QUICK_STATS as readonly unknown[]).includes(first['stat']) ? (first['stat'] as QuickStat) : 'mean',
    resample:
      kind !== 'bar' && !round && (QUICK_RESAMPLES as readonly unknown[]).includes(resample ?? '')
        ? ((resample ?? '') as QuickResample)
        : '15min',
    span: span ?? '24h',
    range: range !== undefined,
    group: isRecord(range) && typeof range['group'] === 'string' ? range['group'] : DEFAULT_GROUP,
    header: header !== undefined,
    ...(rangeLabels ? { rangeLabels } : {}),
  };
  // What the form writes must mean what the config says: settings it writes otherwise (another radius, gradient,
  // period, resample) would change the card on the next change.
  const written = formToConfig(form, { nameOf: (id) => id, rangeLabels: rangeLabels ?? [] });
  const own = Object.fromEntries(Object.entries(c).filter(([key]) => OWN.has(key)));
  if (!sameValue(meaning(written), meaning(own))) return { reasons: [{ kind: 'settings' }] };
  return { form };
}

const isEntityList = (v: unknown): boolean =>
  typeof v === 'string' || (Array.isArray(v) && v.length > 0 && v.every((e) => typeof e === 'string'));

// A config as the comparison sees it: datasets by their place in the marks, not their names; no series labels or
// legend domain (labels are kept in the form, the domain follows them); `span: 24h` as no span; a single range
// group of the default name as written or not.
function meaning(config: Readonly<Record<string, unknown>>): unknown {
  const data = isRecord(config['data']) ? config['data'] : {};
  const marks = Array.isArray(config['marks']) ? config['marks'] : [];
  const order: string[] = [];
  for (const m of marks) {
    const options = isRecord(m) ? Object.values(m)[0] : undefined;
    const name = isRecord(options) ? String(options['data']) : '';
    if (!order.includes(name)) order.push(name);
  }
  const datasets = order.map((name) => {
    const { names: _names, ...d } = isRecord(data[name]) ? data[name] : {};
    return d;
  });
  const layers = marks.map((m) => {
    if (!isRecord(m)) return m;
    const [type, options] = Object.entries(m)[0] ?? ['', {}];
    if (!isRecord(options)) return m;
    const { label: _label, data: name, ...rest } = options;
    return { [type]: { ...rest, data: order.indexOf(String(name)) } };
  });
  const { domain: _domain, ...color } = isRecord(config['color']) ? config['color'] : {};
  const range = isRecord(config['range'])
    ? {
        group: config['range']['group'] ?? DEFAULT_GROUP,
        options: (Array.isArray(config['range']['options']) ? config['range']['options'] : []).map((o) =>
          isRecord(o) ? { ...o, label: undefined } : o,
        ),
      }
    : config['range'];
  return {
    ...config,
    span: sameValue(config['span'], '24h') ? undefined : config['span'],
    data: datasets,
    marks: layers,
    color: Object.keys(color).length ? color : undefined,
    range,
  };
}

/**
 * The form after its entities changed: meters (energy, gas, water: a total, not a measurement) start as bars of the
 * amount used per period from statistics; when no meter is left, a meter's settings give way to a line of averages.
 */
export function guessFromEntities(form: QuickForm, isMeter: (entity: string) => boolean): QuickForm {
  const ids = form.entities.map((e) => e.entity).filter(Boolean);
  const meters = ids.filter(isMeter).length;
  if (meters && meters === ids.length && !(form.source === 'statistics' && form.stat === 'change'))
    return {
      ...form,
      source: 'statistics',
      stat: 'change',
      kind: form.kind === 'pie' || form.kind === 'gauge' ? form.kind : 'bar',
      range: false,
    };
  if (!meters && form.stat === 'change')
    return { ...form, stat: 'mean', kind: form.kind === 'bar' ? 'line' : form.kind };
  return form;
}
