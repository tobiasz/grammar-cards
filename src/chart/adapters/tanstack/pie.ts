// `pie:` → a TanStack polar chart: the slices of domain/pie.ts as one ring (a pie, or a donut with `inner`), laid out
// by TanStack's pie() and drawn by radialArc in a polar container, with no x or y scale. Labels and the donut's
// center text are a second, decorative polar container over the same circle, so text never takes the pointer from
// a slice.
//
// The rest is the card's, as for other marks: the categorical legend (on by default) hides and shows slices, and
// the shares are of the slices shown; a focused slice dims the others (highlight.ts); the tooltip names the slice
// with its value and share; activating a slice opens its entity's more-info (the slice's `entity` when all its rows
// have one); the description and the table view list the slices.

import type { ChartKey } from '@tanstack/charts';
import { decorative } from '@tanstack/charts/mark/decorative';
import { pie as allocate, polar, type PolarMark, radialArc, radialText } from '@tanstack/charts/polar';
import { scaleLinear } from '@tanstack/charts/scales/linear';
import { tooltip } from '@tanstack/charts/tooltip';
import {
  type ColorConfig,
  highlightMode,
  interactionOptions,
  markEntry,
  type PieMarkConfig,
  type TooltipConfig,
} from '../../domain/config.ts';
import { drawable, orderSlices, type Slice, slicesOf } from '../../domain/pie.ts';
import { compileChartExpression } from '../../../core/domain/expression.ts';
import { dictionary, ownValue } from '../../../core/domain/objects.ts';
import type { Datasets } from '../../../core/domain/rows.ts';
import type { Texts } from '../texts.ts';
import { DESCRIBED_SERIES, type TableModel, windowText } from './accessible.ts';
import { colorOptions } from './color.ts';
import type { AnyMark, CardContext } from './context.ts';
import { highlightOptions, highlightPlan } from './highlight.ts';
import { datasetMeta, emptyMeta, fieldName, markDatasetKey, markRows, rowAccessor } from './mark-data.ts';
import { markOptions, type MarkDescription } from './marks.ts';
import type { BuiltSpec } from './spec.ts';
import type { CardTooltip, TooltipPoint } from './tooltip.ts';

/** Slices smaller than this share of the ring get no label (it would not fit). */
export const LABEL_MIN_SHARE = 0.08;
/** Where a slice label sits: the middle of a donut's ring, or this far out on a pie (0 the center, 1 the edge). */
const PIE_LABEL_RADIUS = 0.62;
const DEFAULT_GAP = 1;
const INSET = 4;
const RAD = Math.PI / 180;

// Radial marks the card builds, over rows of any shape (as AnyMark for Cartesian marks).
type AnyPolarMark = PolarMark<any, any, any, any, any>;

/** The pie's own options, removed before the rest goes to radialArc. */
const PIE_ONLY: readonly string[] = ['value', 'reduce', 'inner', 'center', 'labels', 'sort', 'angles', 'gap', 'corner'];

/** A slice as drawn: its value, share and texts (the datum of its arc, of tooltips and of expressions). */
export interface PieSlice {
  slice: string;
  value: number;
  /** Its share of the slices shown, 0–1. */
  share: number;
  entity: string | undefined;
  unit: string | undefined;
  /** The value with its unit, in the user's format. */
  valueText: string;
  /** The share as a percentage ("54%"). */
  shareText: string;
  /** The rows reduced into it. */
  rows: readonly unknown[];
}

/** What the text alternatives of a pie read. */
export interface PieModel {
  /** The slices shown, in drawing order. */
  slices: readonly PieSlice[];
  /** The tooltip of its slices. */
  tooltip: CardTooltip;
}

/** The `pie:` entry of the config (config.ts checks it is the only layer). */
function pieEntry(ctx: CardContext): { o: PieMarkConfig; index: number } {
  const marks = ctx.config.marks || [];
  const index = marks.findIndex((e) => markEntry(e)?.[0] === 'pie');
  return { o: { ...markEntry(marks[index])?.[1] }, index };
}

const percent = (ctx: CardContext, share: number): string =>
  ctx.fmt.withUnit(ctx.num(share * 100, share > 0 && share < 0.01 ? 1 : 0), '%');

/** The spec of a pie over `data`: no x or y scale, one polar container of slices and one of their text. */
export function pieSpec(ctx: CardContext, data: Datasets): BuiltSpec & { pie: PieModel } {
  const c = ctx.config;
  const { o, index } = pieEntry(ctx);
  const id = o.id || `m${index}`;
  o.id = id;
  const allRows = markRows(ctx, o, data);
  const key = markDatasetKey(ctx, o);
  const meta = key ? datasetMeta(ctx, key) : emptyMeta();
  const dataset = key === null ? undefined : ownValue(c.data, key);

  // A row's slice: its `color` channel (default `series`, the entity's name), else the mark's label or dataset.
  const nameOf = rowAccessor(ctx, o.color !== undefined ? o.color : 'series');
  const fallback = String(o.label ?? key ?? id);
  const name = (d: unknown): string => {
    const v = nameOf ? nameOf(d) : undefined;
    return (typeof v === 'string' && v !== '') || (typeof v === 'number' && Number.isFinite(v)) ? String(v) : fallback;
  };
  const valueChannel = o.value !== undefined ? o.value : 'v';
  const valueOf = rowAccessor(ctx, valueChannel) ?? (() => undefined);
  const valueField = fieldName(valueChannel);
  const reduce = o.reduce ?? 'sum';
  const color: ColorConfig = { legend: true, ...c.color };
  const all = orderSlices(slicesOf(allRows, name, valueOf, reduce), o.sort ?? 'value', color.domain);

  const unitOf = (s: Slice): string | undefined => {
    if (o.unit !== undefined) return o.unit;
    if (reduce === 'count') return undefined;
    if (valueField !== 'v') return (valueField !== null ? meta.units[valueField] : undefined) ?? meta.datasetUnit;
    if (dataset?.unit !== undefined) return dataset.unit;
    if (dataset?.attribute) return undefined;
    return s.entity ? ctx.entities.unit(s.entity) : meta.unit;
  };
  const precisionOf = (slice: string): number => {
    const p = o.precision;
    const v = typeof p === 'object' && p !== null ? ownValue(p, slice) : p;
    return typeof v === 'number' ? v : 1;
  };
  const hidden = ctx.view.hidden;
  const shown = all.filter((s) => drawable(s) && !hidden?.has(s.slice));
  const total = shown.reduce((sum, s) => sum + s.value, 0);
  const slices: PieSlice[] = shown.map((s) => {
    const share = total > 0 ? s.value / total : 0;
    const unit = unitOf(s);
    return {
      slice: s.slice,
      value: s.value,
      share,
      entity: s.entity,
      unit,
      valueText: ctx.fmt.withUnit(ctx.num(s.value, precisionOf(s.slice)), unit),
      shareText: percent(ctx, share),
      rows: s.rows,
    };
  });

  const [from, to] = o.angles ?? [0, 360];
  const gap = slices.length > 1 ? (o.gap ?? DEFAULT_GAP) * RAD : 0;
  const laid = allocate(slices, { value: 'value', startAngle: from * RAD, endAngle: to * RAD, gapAngle: gap });
  const inner = o.inner ?? 0;

  const plan = highlightPlan({
    mode: highlightMode(c),
    series: new Set<ChartKey>(slices.map((s) => s.slice)),
    plotSeries: slices.length,
    points: 0,
    focus: undefined,
  });
  const own = markOptions(ctx, o);
  for (const k of PIE_ONLY) delete own[k];
  const arcOptions: Record<string, unknown> = {
    ...own,
    id,
    key: 'slice',
    z: 'slice',
    color: 'slice',
    innerRadius: inner > 0 ? ({ radius }: { radius: number }) => radius * inner : 0,
    ...(o.corner ? { cornerRadius: o.corner } : {}),
  };
  const arcs = radialArc(laid, plan ? highlightOptions('pie', arcOptions, plan) : arcOptions);

  const marks: AnyMark[] = [
    polar({ id: `${id}:ring`, inset: INSET, marks: [arcs], scales: { angle: null, radius: null } }),
  ];
  const texts = textMarks(ctx, o, laid, slices, { inner, total });
  if (texts.length) {
    marks.push(
      decorative(
        polar({
          id: `${id}:text`,
          inset: INSET,
          marks: texts,
          scales: {
            angle: { scale: scaleLinear().domain([0, 2 * Math.PI]) },
            radius: { scale: scaleLinear().domain([0, 1]) },
          },
        }),
      ),
    );
  }

  const desc: MarkDescription = {
    name: 'pie',
    o: { ...markEntry((c.marks || [])[index])?.[1] },
    meta,
    label: o.label,
    unit: o.unit,
    precision: o.precision,
    tip: o.tooltip,
    seriesName: null,
    several: all.length > 1,
    rows: slices.flatMap((s) => s.rows),
    allRows,
    x: null,
    y: null,
    z: name,
  };
  const pctx: CardContext = { ...ctx, config: { ...c, color } };
  const spec: BuiltSpec['spec'] = {
    marks,
    gradients: [],
    clip: false,
    theme: ctx.theme,
    scales: { x: null, y: null },
    ...(c.margin !== undefined ? { margin: c.margin } : {}),
    color: colorOptions(pctx, color, undefined, { domain: all.map((s) => s.slice), hover: plan !== null }),
  };
  const tip = pieTooltip(ctx, desc);
  if (c.tooltip !== false && o.tooltip !== false) spec.tooltip = tip;
  return {
    spec,
    marks: { descriptions: dictionary({ [id]: desc }), order: [id] },
    focus: undefined,
    highlight: plan,
    colorDomain: all.map((s) => s.slice),
    pie: { slices, tooltip: tip },
  };
}

// The text of a pie: labels on slices of at least LABEL_MIN_SHARE, and a donut's center text.
function textMarks(
  ctx: CardContext,
  o: PieMarkConfig,
  laid: readonly (PieSlice & { angle: number })[],
  slices: readonly PieSlice[],
  { inner, total }: { inner: number; total: number },
): AnyPolarMark[] {
  const out: AnyPolarMark[] = [];
  const labels = o.labels;
  if (labels) {
    const text = (s: PieSlice): string =>
      labels === 'percent' ? s.shareText : labels === 'value' ? s.valueText : s.slice;
    out.push(
      radialText(
        laid.filter((s) => s.share >= LABEL_MIN_SHARE),
        {
          id: `${o.id}:labels`,
          key: 'slice',
          angle: 'angle',
          radius: inner > 0 ? (inner + 1) / 2 : PIE_LABEL_RADIUS,
          text,
          fill: '#fff',
          fontSize: 12,
          fontWeight: 600,
          anchor: 'middle',
          baseline: 'middle',
        },
      ),
    );
  }
  if (inner > 0 && o.center !== undefined) {
    const text = centerText(ctx, o, slices, total);
    // A ring over the top half only (a gauge): the text sits above its center, inside the arc.
    const [from, to] = o.angles ?? [0, 360];
    const upper = from >= -90 && to <= 90;
    out.push(
      radialText([{ text }], {
        id: `${o.id}:center`,
        key: () => 'center',
        angle: 0,
        radius: 0,
        text: 'text',
        fill: 'currentColor',
        fontSize: 18,
        fontWeight: 600,
        anchor: 'middle',
        baseline: upper ? 'auto' : 'middle',
        ...(upper ? { dy: -4 } : {}),
      }),
    );
  }
  return out;
}

// `center: total`: the sum of the slices shown, with their unit when they share one; else the expression's text.
function centerText(ctx: CardContext, o: PieMarkConfig, slices: readonly PieSlice[], total: number): string {
  if (o.center === 'total') {
    const units = new Set(slices.map((s) => s.unit));
    const [unit] = units;
    const precision = typeof o.precision === 'number' ? o.precision : 1;
    return ctx.fmt.withUnit(ctx.num(total, precision), units.size === 1 ? unit : undefined);
  }
  const f = compileChartExpression<[total: number, slices: readonly PieSlice[], hass: unknown]>(String(o.center), [
    'total',
    'slices',
    'hass',
  ]);
  return String(f(total, slices, ctx.hass, ctx.num) ?? '');
}

// The tooltip of a slice: its name (or `tooltip.title`), then its value and share, or the mark's own line.
function pieTooltip(ctx: CardContext, desc: MarkDescription): CardTooltip {
  const options: TooltipConfig = typeof ctx.config.tooltip === 'object' && ctx.config.tooltip ? ctx.config.tooltip : {};
  type TitleArgs = [x: unknown, points: readonly TooltipPoint[], hass: unknown, data: Datasets];
  const title = options.title
    ? compileChartExpression<TitleArgs>(options.title, ['x', 'points', 'hass', 'data'])
    : null;
  const tip =
    typeof desc.tip === 'string'
      ? compileChartExpression<[d: unknown, p: TooltipPoint, hass: unknown]>(desc.tip, ['d', 'p', 'hass'])
      : null;
  const slice = (p: TooltipPoint): PieSlice | null => {
    const d = p.datum as Partial<PieSlice> | null;
    return d && typeof d.slice === 'string' ? (d as PieSlice) : null;
  };
  const formatGroup = (points: readonly TooltipPoint[]): string => {
    const lines: string[] = [];
    for (const p of points) {
      const s = slice(p);
      if (!s) continue;
      const heading = title ? String(title(s.slice, points, ctx.hass, ctx.data, ctx.num)) : s.slice;
      const line = tip ? String(tip(s, p, ctx.hass, ctx.num)) : `${s.valueText} (${s.shareText})`;
      lines.push(...[heading, line].filter(Boolean));
    }
    return lines.join('\n');
  };
  const pin = interactionOptions(ctx.config).pin;
  return { use: tooltip, formatGroup, format: (p) => formatGroup([p]), ...(pin ? {} : { sticky: false as const }) };
}

/** The accessible description of a pie: the window, then each slice with its value and share. */
export function pieDescription(ctx: CardContext, model: PieModel, texts: Texts): string {
  const parts = model.slices
    .slice(0, DESCRIBED_SERIES)
    .map((s) => texts.single(s.slice, `${s.valueText} (${s.shareText})`));
  if (!model.slices.length) parts.push(texts.noData);
  if (model.slices.length > DESCRIBED_SERIES)
    parts.push(texts.more(ctx.fmt.number(model.slices.length - DESCRIBED_SERIES, 0)));
  return [windowText(ctx, texts), ...parts].map((p) => `${p}.`).join(' ');
}

/** The table view of a pie: a row per slice shown, with its value and share. */
export function pieTable(ctx: CardContext, model: PieModel, texts: Texts): TableModel {
  return {
    caption: [ctx.config.name, windowText(ctx, texts)].filter(Boolean).join(' · '),
    columns: [texts.name, texts.value, texts.share],
    rows: model.slices.map((s) => ({ header: s.slice, cells: [s.valueText, s.shareText] })),
    total: model.slices.length,
  };
}
