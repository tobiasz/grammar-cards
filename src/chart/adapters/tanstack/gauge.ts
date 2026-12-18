// `gauge:` → a TanStack polar chart of rings: one value as a gauge, several as concentric rings, each on its own
// scale (`min` to `max`). The rings are the slices of domain/pie.ts (rows reduced per name, default `last`, the
// current value); domain/gauge.ts places each value on its scale and picks its step colour.
//
// Two polar containers over the same circle, fitted to the card (a half ring fills a wide card): the tracks, one
// pointer target per ring (the tooltip, more-info, the dimming of the other rings), and a decorative one with what
// is drawn over them: the value arcs (or a needle over the steps), the value in the middle, min and max under the
// ends and the ring labels. Angles run over a 0–1 scale (the share of the scale), radii over a band per ring, the
// first ring outermost.

import type { ChartKey } from '@tanstack/charts';
import { polar, radialBarAngle, radialDot, radialRule, radialText } from '@tanstack/charts/polar';
import { scaleBand } from '@tanstack/charts/scales/band';
import { scaleLinear } from '@tanstack/charts/scales/linear';
import { type ColorConfig, type GaugeMarkConfig, highlightMode } from '../../domain/config.ts';
import { boundFor, fractionOf, gaugeSteps, type GaugeStep, stepColor } from '../../domain/gauge.ts';
import { orderSlices, type Slice } from '../../domain/pie.ts';
import { compileChartExpression } from '../../../core/domain/expression.ts';
import type { Datasets } from '../../../core/domain/rows.ts';
import type { AnyMark, CardContext } from './context.ts';
import { highlightOptions, highlightPlan } from './highlight.ts';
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

/** A ring as drawn: its value on its scale, with its texts (the datum of its track, tooltips and expressions). */
export interface GaugeRing {
  ring: string;
  value: number;
  min: number;
  max: number;
  /** Where the value sits on the scale, 0–1 (held at the ends); NaN without a value. */
  fraction: number;
  /** Where its arc starts on the scale (`base`), 0–1. */
  start: number;
  entity: string | undefined;
  unit: string | undefined;
  /** The colour of the step the value reaches (with `steps`). */
  color: string | undefined;
  valueText: string;
  minText: string;
  maxText: string;
  /** Where the value sits as a percentage ("64%"). */
  percentText: string;
  /** The rows reduced into it. */
  rows: readonly unknown[];
}

// Defaults that depend on the rings: one ring (a gauge) or several.
const ONE = { angles: [-90, 90] as Angles, inner: 0.7, needleInner: 0.82 };
const SEVERAL = { angles: [0, 270] as Angles, inner: 0.3 };
/** Rings whose arc spans more than this (degrees) have no room for labels at their start, nor min and max. */
const OPEN_ARC = 300;
/** The track: the card's text colour, faint. */
const TRACK = { fill: 'currentColor', fillOpacity: 0.12 };
/** Pixels kept under the arc for min and max, or for the value under a needle. */
const LIMITS_SPACE = 20;
const NEEDLE_SPACE = 44;

const asRing = (d: unknown): GaugeRing | null => {
  const r = d as Partial<GaugeRing> | null;
  return r && typeof r.ring === 'string' && typeof r.fraction === 'number' ? (r as GaugeRing) : null;
};

/** The spec of a gauge over `data`: no x or y scale, its tracks and what is drawn over them. */
export function gaugeSpec(ctx: CardContext, data: Datasets): BuiltSpec {
  const c = ctx.config;
  const { o, index } = polarEntry<GaugeMarkConfig>(ctx, 'gauge');
  const id = String(o.id);
  const items = polarItems(ctx, o, data, 'last');
  const all = orderSlices(items.all, 'none', c.color?.domain);
  const single = all.length <= 1;
  if (o.needle && !single)
    throw new Error(`gauge.needle: shows one value, and this gauge has ${all.length} (${names(all)})`);

  const angles: Angles = o.angles ?? (single ? ONE.angles : SEVERAL.angles);
  const [from, to] = angles;
  const open = to - from > OPEN_ARC;
  const labels = o.labels ?? (!single && !open && from % 360 === 0);
  const limits = o.limits ?? (single && !open);
  const color: ColorConfig = { ...(!single && !labels ? { legend: true } : {}), ...c.color };
  const steps = gaugeSteps(o.steps);

  const hidden = ctx.view.hidden;
  const rings = all.filter((s) => !hidden?.has(s.slice)).map((s) => ringOf(ctx, o, items, s, steps));
  const inner = o.inner ?? (single ? (o.needle ? ONE.needleInner : ONE.inner) : SEVERAL.inner);
  const corner = o.corner ?? (o.needle ? 0 : 'full');
  const below = o.needle && from >= -90 && to <= 90 ? NEEDLE_SPACE : limits ? LIMITS_SPACE : 0;

  const plan = highlightPlan({
    mode: highlightMode(c),
    series: new Set<ChartKey>(rings.map((r) => r.ring)),
    plotSeries: rings.length,
    points: 0,
    focus: undefined,
  });
  const dimmed = (options: Record<string, unknown>): Record<string, unknown> =>
    plan ? highlightOptions('gauge', options, plan) : options;

  // The first ring outermost: the band scale runs from the hole outwards.
  const band = (): ReturnType<typeof scaleBand<string>> =>
    scaleBand<string>()
      .domain(rings.map((r) => r.ring).reverse())
      .paddingInner(single ? 0 : 0.28)
      .paddingOuter(0);
  const radius = {
    scale: band(),
    range: [({ radius: r }: { radius: number }) => r * inner, ({ radius: r }: { radius: number }) => r] as const,
  };
  // The middle of each ring on the 0–1 radius (text sits there).
  const middle = band().range([inner, 1]);
  const ringMiddle = (ring: string): number => (middle(ring) ?? inner) + middle.bandwidth() / 2;
  const share = { scale: scaleLinear().domain([0, 1]) };
  const unit = { channel: 'radius' as const, scale: scaleLinear().domain([0, 1]) };
  const cornerRadius = corner === 'full' ? 'full' : corner;

  // Steps drawn as bands under a needle: the track is then only the pointer target.
  const bands = o.needle && steps.length ? stepBands(rings[0], steps) : [];
  const track: AnyPolarMark = radialBarAngle(
    rings,
    dimmed({
      id,
      key: 'ring',
      radius: 'ring',
      z: 'ring',
      angle1: 0,
      angle: () => 1,
      ...(bands.length ? { fill: 'transparent' } : TRACK),
      ...(cornerRadius ? { cornerRadius } : {}),
    }) as never,
  );
  const marks: AnyMark[] = [
    fitArc(
      polar({ id: `${id}:ring`, inset: INSET, ...arcAngles(angles), marks: [track], scales: { angle: share, radius } }),
      angles,
      below,
    ),
  ];

  const over: AnyPolarMark[] = [];
  if (bands.length)
    over.push(
      radialBarAngle(bands, {
        id: `${id}:steps`,
        key: 'key',
        radius: 'ring',
        angle1: 'start',
        angle: 'end',
        fill: (b: { color: string }) => b.color,
      }),
    );
  if (!o.needle) {
    const ringColor = colorOf(ctx, color, all);
    over.push(
      radialBarAngle(
        rings.filter((r) => Number.isFinite(r.fraction)),
        dimmed({
          id: `${id}:value`,
          key: 'ring',
          radius: 'ring',
          z: 'ring',
          angle1: 'start',
          angle: 'fraction',
          ...(steps.length ? { fill: (r: GaugeRing) => r.color ?? ringColor(r.ring) } : { color: 'ring' }),
          ...(cornerRadius ? { cornerRadius } : {}),
        }) as never,
      ),
    );
  } else if (rings[0] && Number.isFinite(rings[0].fraction)) {
    const length = Math.max(0.4, inner - 0.08);
    over.push(
      radialRule([rings[0]], {
        id: `${id}:needle`,
        key: 'ring',
        angle: 'fraction',
        radiusScale: 'unit',
        radius1: 0,
        radius2: length,
        stroke: 'currentColor',
        strokeWidth: 3,
      }),
      radialDot([{ hub: 0 }], {
        id: `${id}:hub`,
        key: () => 'hub',
        angle: 0,
        radiusScale: 'unit',
        radius: 0,
        r: 6,
        fill: 'currentColor',
      } as never),
    );
  }
  over.push(...textMarks(ctx, o, rings, { single, labels, limits, inner, angles, ringMiddle }));
  if (over.length) {
    // TanStack takes a radius scale only when a mark draws on it: the value arcs and the steps do, a needle does not.
    const banded = bands.length > 0 || !o.needle;
    const scales = { angle: share, radius: banded ? radius : null, unit };
    marks.push(fitArc(decorativeLayer(`${id}:over`, over, scales, angles), angles, below));
  }

  const tooltip = polarTooltip(ctx, o.tooltip, asRing, (r) => r.ring, lineOf);
  return polarSpec(ctx, {
    id,
    index,
    marks,
    desc: {
      name: 'gauge',
      meta: items.meta,
      several: !single,
      rows: rings.flatMap((r) => r.rows),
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
          rings.map((r) => t.single(r.ring, `${r.valueText} (${scaleText(r)})`)),
        ),
      table: (t) =>
        polarTable(
          ctx,
          t,
          [t.name, t.value, t.scale, t.ofScale],
          rings.map((r) => ({ header: r.ring, cells: [r.valueText, scaleText(r), r.percentText] })),
        ),
    },
  });
}

const names = (slices: readonly Slice[]): string => slices.map((s) => s.slice).join(', ');

// A ring's scale and where its value sits on it.
function ringOf(
  ctx: CardContext,
  o: GaugeMarkConfig,
  items: ReturnType<typeof polarItems>,
  s: Slice,
  steps: readonly GaugeStep[],
): GaugeRing {
  const unit = items.unitOf(s);
  const bound = (b: GaugeMarkConfig['min'], fallback: number): number => {
    const v = boundFor(b, s.slice, s.entity);
    if (v === undefined) return fallback;
    if (typeof v === 'number') return v;
    const f = compileChartExpression<[d: unknown, hass: unknown]>(v, ['d', 'hass']);
    const out = f({ ring: s.slice, entity: s.entity, value: s.value, unit, rows: s.rows }, ctx.hass, ctx.num);
    return typeof out === 'number' ? out : Number(out);
  };
  const min = bound(o.min, 0);
  const max = bound(o.max, unit === '%' ? 100 : Number.NaN);
  if (!Number.isFinite(max))
    throw new Error(`gauge.max: needed for "${s.slice}" (a number, "= …", or {${s.slice}: …}); values in % have 100`);
  if (!(Number.isFinite(min) && min < max))
    throw new Error(`gauge: min (${min}) must be below max (${max}) for "${s.slice}"`);
  const fraction = fractionOf(s.value, min, max);
  const start = fractionOf(o.base ?? min, min, max);
  const text = (v: number): string => ctx.num(v, items.precisionOf(s.slice));
  return {
    ring: s.slice,
    value: s.value,
    min,
    max,
    fraction,
    start: Number.isFinite(start) ? start : 0,
    entity: s.entity,
    unit,
    color: stepColor(steps, s.value),
    valueText: Number.isFinite(s.value) ? items.valueText(s.value, s) : '–',
    minText: text(min),
    maxText: ctx.fmt.withUnit(text(max), unit),
    percentText: Number.isFinite(fraction)
      ? ctx.fmt.withUnit(ctx.num(((s.value - min) / (max - min)) * 100, 0), '%')
      : '–',
    rows: s.rows,
  };
}

const scaleText = (r: GaugeRing): string => `${r.minText}${r.min < 0 ? ' – ' : '–'}${r.maxText}`;

// The tooltip line: the value, and where it sits on the scale unless that says the same (a % from 0 to 100).
function lineOf(r: GaugeRing): string {
  const same = r.unit === '%' && r.min === 0 && r.max === 100;
  return same || !Number.isFinite(r.fraction) ? r.valueText : `${r.valueText} (${r.percentText})`;
}

// The colour of a ring by its name when no step colours it: the card's colour range, else the theme's palette.
function colorOf(ctx: CardContext, color: ColorConfig, all: readonly Slice[]): (ring: string) => string {
  const domain = (color.domain as readonly unknown[] | undefined)?.map(String) ?? all.map((s) => s.slice);
  const range = color.range?.length ? color.range : ctx.theme.palette;
  return (ring) => {
    const i = domain.indexOf(ring);
    return range[(i < 0 ? 0 : i) % range.length] ?? ctx.theme.foreground;
  };
}

// The steps of a ring's scale as bands from one step to the next (the track's colour below the first).
function stepBands(
  ring: GaugeRing | undefined,
  steps: readonly GaugeStep[],
): { key: string; ring: string; start: number; end: number; color: string }[] {
  if (!ring) return [];
  const at = (v: number): number => fractionOf(v, ring.min, ring.max);
  return steps
    .map((s, i) => ({
      key: `step${i}`,
      ring: ring.ring,
      start: at(s.from),
      end: at(steps[i + 1]?.from ?? ring.max),
      color: s.color,
    }))
    .filter((b) => Number.isFinite(b.start) && Number.isFinite(b.end) && b.end > b.start);
}

// The text of a gauge: its value in the middle (one ring), min and max under the ends, the names at the rings' start.
function textMarks(
  ctx: CardContext,
  o: GaugeMarkConfig,
  rings: readonly GaugeRing[],
  {
    single,
    labels,
    limits,
    inner,
    angles: [from, to],
    ringMiddle,
  }: {
    single: boolean;
    labels: boolean;
    limits: boolean;
    inner: number;
    angles: Angles;
    ringMiddle: (ring: string) => number;
  },
): AnyPolarMark[] {
  const out: AnyPolarMark[] = [];
  const muted = ctx.theme.muted;
  const center = o.center ?? (single ? 'value' : false);
  if (center !== false && rings.length) {
    const text =
      center === 'value'
        ? (rings[0]?.valueText ?? '')
        : String(
            compileChartExpression<[rings: readonly GaugeRing[], hass: unknown]>(center, ['rings', 'hass'])(
              rings,
              ctx.hass,
              ctx.num,
            ) ?? '',
          );
    const upper = from >= -90 && to <= 90;
    // Under a needle: below the hub on a half ring, else down in the gap of the arc, where the needle never points.
    const down = (180 - from) / (to - from);
    const place = !o.needle
      ? upper
        ? { angle: 0, radius: 0, baseline: 'auto' as const, dy: -6 }
        : { angle: 0, radius: 0, baseline: 'middle' as const }
      : upper
        ? { angle: 0, radius: 0, baseline: 'hanging' as const, dy: 14 }
        : { angle: down, radius: 0.5, baseline: 'middle' as const };
    out.push(
      radialText([{ text }], {
        id: `${o.id}:center`,
        key: () => 'center',
        radiusScale: 'unit',
        text: 'text',
        fill: 'currentColor',
        fontSize: single ? 24 : 18,
        fontWeight: 600,
        anchor: 'middle',
        ...place,
      }),
    );
  }
  const ring = rings[0];
  if (limits && ring) {
    out.push(
      radialText(
        [
          { key: 'min', at: 0, text: ring.minText },
          { key: 'max', at: 1, text: ring.maxText },
        ],
        {
          id: `${o.id}:limits`,
          key: 'key',
          angle: 'at',
          radiusScale: 'unit',
          radius: (inner + 1) / 2,
          text: 'text',
          fill: muted,
          fontSize: 11,
          anchor: 'middle',
          baseline: 'hanging',
          dy: 6,
        },
      ),
    );
  }
  if (labels && !single) {
    out.push(
      radialText(rings, {
        id: `${o.id}:labels`,
        key: 'ring',
        angle: () => 0,
        radiusScale: 'unit',
        radius: (r: GaugeRing) => ringMiddle(r.ring),
        text: (r: GaugeRing) => `${r.ring} ${r.valueText}`,
        fill: 'currentColor',
        fontSize: 11,
        anchor: 'end',
        baseline: 'middle',
        dx: -8,
      }),
    );
  }
  return out;
}
