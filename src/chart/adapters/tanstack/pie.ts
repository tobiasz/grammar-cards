// `pie:` → a TanStack polar chart: the slices of domain/pie.ts as one ring (a pie, or a donut with `inner`), laid out
// by TanStack's pie() and drawn by radialArc in a polar container, with no x or y scale. Labels and the donut's
// center text are a second, decorative polar container over the same circle, so text never takes the pointer from
// a slice.
//
// The rest is the card's, as for other marks (polar-common.ts): the categorical legend (on by default) hides and
// shows slices, and the shares are of the slices shown; a focused slice dims the others (highlight.ts); the tooltip
// names the slice with its value and share; activating a slice opens its entity's more-info (the slice's `entity`
// when all its rows have one); the description and the table view list the slices.

import type { ChartKey } from '@tanstack/charts';
import { pie as allocate, polar, radialArc, radialText } from '@tanstack/charts/polar';
import { scaleLinear } from '@tanstack/charts/scales/linear';
import { type ColorConfig, highlightMode, type PieMarkConfig } from '../../domain/config.ts';
import { drawable, orderSlices } from '../../domain/pie.ts';
import { compileChartExpression } from '../../../core/domain/expression.ts';
import type { Datasets } from '../../../core/domain/rows.ts';
import type { AnyMark, CardContext } from './context.ts';
import { highlightOptions, highlightPlan } from './highlight.ts';
import { markOptions } from './marks.ts';
import {
  type Angles,
  type AnyPolarMark,
  arcAngles,
  decorativeLayer,
  fitArc,
  INSET,
  polarDescription,
  polarEntry,
  polarItems,
  polarSpec,
  polarTable,
  polarTooltip,
} from './polar-common.ts';
import type { BuiltSpec } from './spec.ts';

/** Slices smaller than this share of the ring get no label (it would not fit). */
export const LABEL_MIN_SHARE = 0.08;
/** Where a slice label sits: the middle of a donut's ring, or this far out on a pie (0 the center, 1 the edge). */
const PIE_LABEL_RADIUS = 0.62;
const DEFAULT_GAP = 1;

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

const percent = (ctx: CardContext, share: number): string =>
  ctx.fmt.withUnit(ctx.num(share * 100, share > 0 && share < 0.01 ? 1 : 0), '%');

const asSlice = (d: unknown): PieSlice | null => {
  const s = d as Partial<PieSlice> | null;
  return s && typeof s.slice === 'string' ? (s as PieSlice) : null;
};

/** The spec of a pie over `data`: no x or y scale, one polar container of slices and one of their text. */
export function pieSpec(ctx: CardContext, data: Datasets): BuiltSpec {
  const c = ctx.config;
  const { o, index } = polarEntry<PieMarkConfig>(ctx, 'pie');
  const id = String(o.id);
  const items = polarItems(ctx, o, data, 'sum');
  const color: ColorConfig = { legend: true, ...c.color };
  const all = orderSlices(items.all, o.sort ?? 'value', color.domain);

  const hidden = ctx.view.hidden;
  const shown = all.filter((s) => drawable(s) && !hidden?.has(s.slice));
  const total = shown.reduce((sum, s) => sum + s.value, 0);
  const slices: PieSlice[] = shown.map((s) => {
    const share = total > 0 ? s.value / total : 0;
    return {
      slice: s.slice,
      value: s.value,
      share,
      entity: s.entity,
      unit: items.unitOf(s),
      valueText: items.valueText(s.value, s),
      shareText: percent(ctx, share),
      rows: s.rows,
    };
  });

  const angles: Angles = o.angles ?? [0, 360];
  const gap = slices.length > 1 ? (o.gap ?? DEFAULT_GAP) * (Math.PI / 180) : 0;
  const { startAngle, endAngle } = arcAngles(angles);
  const laid = allocate(slices, { value: 'value', startAngle, endAngle, gapAngle: gap });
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
    fitArc(polar({ id: `${id}:ring`, inset: INSET, marks: [arcs], scales: { angle: null, radius: null } }), angles),
  ];
  const texts = textMarks(ctx, o, laid, slices, { inner, total, angles });
  if (texts.length) {
    // Slice angles are in radians already (pie() laid them out): an identity scale over the whole turn.
    const layer = decorativeLayer(
      `${id}:text`,
      texts,
      {
        angle: { scale: scaleLinear().domain([0, 2 * Math.PI]) },
        radius: { scale: scaleLinear().domain([0, 1]) },
      },
      [0, 360],
    );
    marks.push(fitArc(layer, angles));
  }

  const tooltip = polarTooltip(
    ctx,
    o.tooltip,
    asSlice,
    (s) => s.slice,
    (s) => `${s.valueText} (${s.shareText})`,
  );
  return polarSpec(ctx, {
    id,
    index,
    marks,
    desc: {
      name: 'pie',
      meta: items.meta,
      several: all.length > 1,
      rows: slices.flatMap((s) => s.rows),
      allRows: items.allRows,
      z: items.name,
    },
    color,
    domain: all.map((s) => s.slice),
    plan,
    tooltip,
    own: o,
    model: {
      tooltip,
      description: (t) =>
        polarDescription(
          ctx,
          t,
          slices.map((s) => t.single(s.slice, `${s.valueText} (${s.shareText})`)),
        ),
      table: (t) =>
        polarTable(
          ctx,
          t,
          [t.name, t.value, t.share],
          slices.map((s) => ({ header: s.slice, cells: [s.valueText, s.shareText] })),
        ),
    },
  });
}

// The text of a pie: labels on slices of at least LABEL_MIN_SHARE, and a donut's center text.
function textMarks(
  ctx: CardContext,
  o: PieMarkConfig,
  laid: readonly (PieSlice & { angle: number })[],
  slices: readonly PieSlice[],
  { inner, total, angles }: { inner: number; total: number; angles: Angles },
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
    const [from, to] = angles;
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
