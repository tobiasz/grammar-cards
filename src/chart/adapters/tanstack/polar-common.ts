// What the card's polar charts (`pie:` in pie.ts, `gauge:` in gauge.ts) share: their entry in `marks:`, the values
// of their slices or rings (rows grouped by name, reduced, with a unit and decimals each), the tooltip of an item,
// the text alternatives, the spec around their marks (no x or y scale) and the fit of a partial circle to the card.

import type { ChartBounds, ChartKey } from '@tanstack/charts';
import { decorative } from '@tanstack/charts/mark/decorative';
import { polar, type PolarMark, type PolarScales } from '@tanstack/charts/polar';
import { tooltip } from '@tanstack/charts/tooltip';
import {
  type ColorConfig,
  interactionOptions,
  markEntry,
  type MarkOptionsConfig,
  type TooltipConfig,
} from '../../domain/config.ts';
import { type PieReducer, type Slice, slicesOf } from '../../domain/pie.ts';
import { compileChartExpression } from '../../../core/domain/expression.ts';
import { dictionary, ownValue } from '../../../core/domain/objects.ts';
import type { Datasets } from '../../../core/domain/rows.ts';
import type { Texts } from '../texts.ts';
import { DESCRIBED_SERIES, type TableModel, windowText } from './accessible.ts';
import { colorOptions } from './color.ts';
import type { AnyMark, CardContext } from './context.ts';
import type { HighlightPlan } from './highlight.ts';
import { datasetMeta, emptyMeta, fieldName, markDatasetKey, markRows, rowAccessor } from './mark-data.ts';
import type { MarkDescription } from './marks.ts';
import type { BuiltSpec } from './spec.ts';
import type { CardTooltip, TooltipPoint } from './tooltip.ts';

// Radial marks the card builds, over rows of any shape (as AnyMark for Cartesian marks).
export type AnyPolarMark = PolarMark<any, any, any, any, any>;

/** Pixels between the circle and the edge of the plot. */
export const INSET = 4;
export const RAD = Math.PI / 180;

/** What the card's tooltip and text alternatives read of a polar chart. */
export interface PolarModel {
  tooltip: CardTooltip;
  description: (texts: Texts) => string;
  table: (texts: Texts) => TableModel;
}

/** The `pie:` or `gauge:` entry of the config (config.ts checks it is the only layer), with its mark id. */
export function polarEntry<T extends MarkOptionsConfig>(ctx: CardContext, name: string): { o: T; index: number } {
  const marks = ctx.config.marks || [];
  const index = marks.findIndex((e) => markEntry(e)?.[0] === name);
  const o = { ...markEntry(marks[index])?.[1] } as T;
  o.id = o.id || `m${index}`;
  return { o, index };
}

/** The options of a polar mark that make its items. */
interface ItemOptions extends MarkOptionsConfig {
  value?: MarkOptionsConfig['x'];
  reduce?: PieReducer;
}

/** The items of a polar chart: its rows grouped by name and reduced, with what their texts need. */
export interface PolarItems {
  /** Every item, in first-seen order (hidden ones too). */
  all: Slice[];
  allRows: readonly unknown[];
  meta: ReturnType<typeof datasetMeta>;
  /** The name of a row's item. */
  name: (d: unknown) => string;
  unitOf: (s: Slice) => string | undefined;
  precisionOf: (name: string) => number;
  /** A value in the user's format, with the item's unit. */
  valueText: (value: number, s: Slice) => string;
}

/**
 * The items of `o` over `data`: a row's item is its `color` channel (default `series`, the entity's name), else the
 * mark's label or dataset; its value is `value` (default `v`) reduced by `reduce` (default `fallback`).
 */
export function polarItems(ctx: CardContext, o: ItemOptions, data: Datasets, fallback: PieReducer): PolarItems {
  const c = ctx.config;
  const allRows = markRows(ctx, o, data);
  const key = markDatasetKey(ctx, o);
  const meta = key ? datasetMeta(ctx, key) : emptyMeta();
  const dataset = key === null ? undefined : ownValue(c.data, key);
  const nameOf = rowAccessor(ctx, o.color !== undefined ? o.color : 'series');
  const other = String(o.label ?? key ?? o.id);
  const name = (d: unknown): string => {
    const v = nameOf ? nameOf(d) : undefined;
    return (typeof v === 'string' && v !== '') || (typeof v === 'number' && Number.isFinite(v)) ? String(v) : other;
  };
  const valueChannel = o.value !== undefined ? o.value : 'v';
  const valueOf = rowAccessor(ctx, valueChannel) ?? (() => undefined);
  const valueField = fieldName(valueChannel);
  const reduce = o.reduce ?? fallback;
  const unitOf = (s: Slice): string | undefined => {
    if (o.unit !== undefined) return o.unit;
    if (reduce === 'count') return undefined;
    if (valueField !== 'v') return (valueField !== null ? meta.units[valueField] : undefined) ?? meta.datasetUnit;
    if (dataset?.unit !== undefined) return dataset.unit;
    if (dataset?.attribute) return undefined;
    return s.entity ? ctx.entities.unit(s.entity) : meta.unit;
  };
  const precisionOf = (item: string): number => {
    const p = o.precision;
    const v = typeof p === 'object' && p !== null ? ownValue(p, item) : p;
    return typeof v === 'number' ? v : 1;
  };
  return {
    all: slicesOf(allRows, name, valueOf, reduce),
    allRows,
    meta,
    name,
    unitOf,
    precisionOf,
    valueText: (value, s) => ctx.fmt.withUnit(ctx.num(value, precisionOf(s.slice)), unitOf(s)),
  };
}

/**
 * The tooltip of a polar item: its name (or `tooltip.title`, with x = the name), then `line` of it, or the mark's
 * own line (`tooltip: "= …"` over the item `d`, the point `p` and `hass`).
 */
export function polarTooltip<T>(
  ctx: CardContext,
  own: unknown,
  item: (datum: unknown) => T | null,
  name: (item: T) => string,
  line: (item: T) => string,
): CardTooltip {
  const options: TooltipConfig = typeof ctx.config.tooltip === 'object' && ctx.config.tooltip ? ctx.config.tooltip : {};
  type TitleArgs = [x: unknown, points: readonly TooltipPoint[], hass: unknown, data: Datasets];
  const title = options.title
    ? compileChartExpression<TitleArgs>(options.title, ['x', 'points', 'hass', 'data'])
    : null;
  const tip =
    typeof own === 'string'
      ? compileChartExpression<[d: unknown, p: TooltipPoint, hass: unknown]>(own, ['d', 'p', 'hass'])
      : null;
  const formatGroup = (points: readonly TooltipPoint[]): string => {
    const lines: string[] = [];
    for (const p of points) {
      const it = item(p.datum);
      if (it === null) continue;
      const heading = title ? String(title(name(it), points, ctx.hass, ctx.data, ctx.num)) : name(it);
      const text = tip ? String(tip(it, p, ctx.hass, ctx.num)) : line(it);
      lines.push(...[heading, text].filter(Boolean));
    }
    return lines.join('\n');
  };
  const pin = interactionOptions(ctx.config).pin;
  return { use: tooltip, formatGroup, format: (p) => formatGroup([p]), ...(pin ? {} : { sticky: false as const }) };
}

/** The accessible description of a polar chart: the window, then a text per item (the first few), or no data. */
export function polarDescription(ctx: CardContext, texts: Texts, items: readonly string[]): string {
  const parts = items.slice(0, DESCRIBED_SERIES);
  if (!items.length) parts.push(texts.noData);
  if (items.length > DESCRIBED_SERIES) parts.push(texts.more(ctx.fmt.number(items.length - DESCRIBED_SERIES, 0)));
  return [windowText(ctx, texts), ...parts].map((p) => `${p}.`).join(' ');
}

/** The table view of a polar chart: a row per item. */
export function polarTable(
  ctx: CardContext,
  texts: Texts,
  columns: readonly string[],
  rows: readonly { header: string; cells: readonly string[] }[],
): TableModel {
  return {
    caption: [ctx.config.name, windowText(ctx, texts)].filter(Boolean).join(' · '),
    columns: [...columns],
    rows: rows.map((r) => ({ header: r.header, cells: [...r.cells] })),
    total: rows.length,
  };
}

/** A polar container of text and other marks without pointer targets, over the same circle. */
export function decorativeLayer(id: string, marks: AnyPolarMark[], scales: PolarScales, angles: Angles): AnyMark {
  return decorative(polar({ id, inset: INSET, ...arcAngles(angles), marks, scales }));
}

/** Start and end angle in degrees, clockwise from 12 o'clock. */
export type Angles = readonly [number, number];

/** The polar container options of `angles`. */
export const arcAngles = ([from, to]: Angles): { startAngle: number; endAngle: number } => ({
  startAngle: from * RAD,
  endAngle: to * RAD,
});

// The box of an arc from `from` to `to` (degrees) on the unit circle, with its center: what a partial circle needs.
function arcBox([from, to]: Angles): { x0: number; x1: number; y0: number; y1: number } {
  const at = (deg: number): [number, number] => [Math.sin(deg * RAD), -Math.cos(deg * RAD)];
  const points: [number, number][] = [[0, 0], at(from), at(to)];
  for (let k = Math.ceil(from / 90) * 90; k <= to; k += 90) points.push(at(k));
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

/**
 * The polar mark drawn as large as its arc fits the plot, `below` px kept free under it (texts under its ends): a
 * half ring fills a wide card instead of the top half of a circle. TanStack centers a whole circle in the plot, so
 * the mark gets the square around the circle of the fitting size instead of the plot.
 */
export function fitArc(mark: AnyMark, angles: Angles, below = 0): AnyMark {
  const box = arcBox(angles);
  const bw = box.x1 - box.x0;
  const bh = box.y1 - box.y0;
  const fit = (chart: ChartBounds): ChartBounds => {
    const w = chart.width;
    const h = Math.max(0, chart.height - below);
    const r = Math.max(0, Math.min((w - 2 * INSET) / (bw || 1), (h - 2 * INSET) / (bh || 1)));
    const cx = chart.x + w / 2 - ((box.x0 + box.x1) / 2) * r;
    const cy = chart.y + h / 2 - ((box.y0 + box.y1) / 2) * r;
    const side = 2 * (r + INSET);
    return { x: cx - side / 2, y: cy - side / 2, width: side, height: side };
  };
  return {
    ...mark,
    initialize: (context) => {
      const m = mark.initialize(context);
      const render = m.render;
      return { ...m, render: (rc) => render({ ...rc, chart: fit(rc.chart) }) };
    },
  };
}

/** The spec of a polar chart around its marks: no x or y scale, the card's colours, legend and tooltip. */
export function polarSpec(
  ctx: CardContext,
  {
    id,
    index,
    marks,
    desc,
    color,
    domain,
    plan,
    tooltip: tip,
    model,
    own,
  }: {
    id: string;
    index: number;
    marks: AnyMark[];
    desc: Omit<MarkDescription, 'o' | 'label' | 'unit' | 'precision' | 'tip' | 'seriesName' | 'x' | 'y'>;
    color: ColorConfig;
    domain: readonly ChartKey[];
    plan: HighlightPlan | null;
    tooltip: CardTooltip;
    model: PolarModel;
    own: MarkOptionsConfig;
  },
): BuiltSpec {
  const c = ctx.config;
  const description: MarkDescription = {
    ...desc,
    o: { ...markEntry((c.marks || [])[index])?.[1] },
    label: own.label,
    unit: own.unit,
    precision: own.precision,
    tip: own.tooltip,
    seriesName: null,
    x: null,
    y: null,
  };
  const pctx: CardContext = { ...ctx, config: { ...c, color } };
  const spec: BuiltSpec['spec'] = {
    marks,
    gradients: [],
    clip: false,
    theme: ctx.theme,
    scales: { x: null, y: null },
    ...(c.margin !== undefined ? { margin: c.margin } : {}),
    color: colorOptions(pctx, color, undefined, { domain, hover: plan !== null }),
  };
  if (c.tooltip !== false && own.tooltip !== false) spec.tooltip = tip;
  return {
    spec,
    marks: { descriptions: dictionary({ [id]: description }), order: [id] },
    focus: undefined,
    highlight: plan,
    colorDomain: domain,
    polar: model,
  };
}
