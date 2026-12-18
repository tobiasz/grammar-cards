// `gauge:` without TanStack: where each ring's value sits on its scale (min, max and the start of its arc, `base`)
// and the colour of its step. The rings themselves are the slices of domain/pie.ts (rows reduced per name, default
// `last`: the current value); the adapter (adapters/tanstack/gauge.ts) draws them.

/** `min:` / `max:` of a gauge: a number, an expression ("= …"), or either per ring name (or entity). */
export type GaugeBound = number | string | Readonly<Record<string, number | string>>;

/** A step of `steps:` ({from: color}): from this value up the arc takes this colour. */
export interface GaugeStep {
  from: number;
  color: string;
}

/** The steps of `steps:` in rising order; keys that are not numbers are skipped (config.ts reports them). */
export function gaugeSteps(steps: Readonly<Record<string, string>> | undefined): GaugeStep[] {
  if (!steps) return [];
  return Object.entries(steps)
    .map(([k, color]) => ({ from: Number(k), color }))
    .filter((s) => Number.isFinite(s.from) && typeof s.color === 'string')
    .sort((a, b) => a.from - b.from);
}

/** The colour of the step `value` falls in (the last step it reaches), or undefined below the first or without steps. */
export function stepColor(steps: readonly GaugeStep[], value: number): string | undefined {
  if (!Number.isFinite(value)) return undefined;
  let color: string | undefined;
  for (const s of steps) if (value >= s.from) color = s.color;
  return color;
}

/**
 * A ring's own entry of a per-ring bound (`max: {door: 100}`): by its name, then by its entity; a plain bound is
 * every ring's.
 */
export function boundFor(
  bound: GaugeBound | undefined,
  name: string,
  entity: string | undefined,
): number | string | undefined {
  if (bound === undefined || typeof bound !== 'object' || bound === null) return bound;
  if (Object.hasOwn(bound, name)) return bound[name];
  if (entity !== undefined && Object.hasOwn(bound, entity)) return bound[entity];
  return undefined;
}

/** Where `value` sits between `min` and `max`, 0–1, held at the ends; NaN without a value or a scale. */
export function fractionOf(value: number, min: number, max: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) return Number.NaN;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}
