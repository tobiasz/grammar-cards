// `pie:` slices from rows, without TanStack: rows with the same slice name are reduced to one value (`reduce`,
// default `sum`: a week of daily energy per device is one slice per device), ordered (`sort`) and kept to those a
// ring can draw (a positive value). The adapter (adapters/tanstack/pie.ts) lays them out and draws them.

/** How the rows of a slice become its value. */
export const PIE_REDUCERS = ['sum', 'mean', 'median', 'min', 'max', 'first', 'last', 'count'] as const;
export type PieReducer = (typeof PIE_REDUCERS)[number];

/** `labels:` on the slices. */
export const PIE_LABELS = ['percent', 'value', 'name'] as const;
export type PieLabels = (typeof PIE_LABELS)[number];

/** `sort:` the largest slice first, or as the rows (or `color.domain`) give them. */
export const PIE_SORTS = ['value', 'none'] as const;
export type PieSort = (typeof PIE_SORTS)[number];

/** A slice: one name, one value. */
export interface Slice {
  /** Its name: the legend item, the color, the tooltip heading. */
  slice: string;
  /** The reduced value; NaN for none (no row with a number). */
  value: number;
  /** The entity of every row of the slice, else undefined (more-info opens it). */
  entity: string | undefined;
  /** The rows reduced into it. */
  rows: readonly unknown[];
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The reduced value of a slice's values; NaN when there are none to reduce (count counts every row). */
export function reduceValues(values: readonly unknown[], reduce: PieReducer): number {
  if (reduce === 'count') return values.length;
  const nums = values.filter(isNumber);
  if (!nums.length) return Number.NaN;
  switch (reduce) {
    case 'sum':
      return nums.reduce((a, b) => a + b, 0);
    case 'mean':
      return nums.reduce((a, b) => a + b, 0) / nums.length;
    case 'median': {
      const s = [...nums].sort((a, b) => a - b);
      const mid = s.length >> 1;
      return s.length % 2 ? (s[mid] ?? Number.NaN) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
    }
    case 'min':
      return Math.min(...nums);
    case 'max':
      return Math.max(...nums);
    case 'first':
      return nums[0] ?? Number.NaN;
    case 'last':
      return nums.at(-1) ?? Number.NaN;
  }
}

const entityOf = (d: unknown): unknown =>
  d && typeof d === 'object' ? (d as Readonly<Record<string, unknown>>)['entity'] : undefined;

/** The slices of `rows` in first-seen order: rows grouped by `name`, their `value`s reduced. */
export function slicesOf(
  rows: readonly unknown[],
  name: (d: unknown) => string,
  value: (d: unknown) => unknown,
  reduce: PieReducer,
): Slice[] {
  const groups = new Map<string, unknown[]>();
  for (const d of rows) {
    if (d == null) continue;
    const k = name(d);
    const list = groups.get(k);
    if (list) list.push(d);
    else groups.set(k, [d]);
  }
  return [...groups].map(([slice, list]) => {
    const entities = new Set(list.map(entityOf));
    const [only] = entities;
    return {
      slice,
      value: reduceValues(list.map(value), reduce),
      entity: entities.size === 1 && typeof only === 'string' && only ? only : undefined,
      rows: list,
    };
  });
}

/**
 * The slices in drawing order (clockwise from the start angle): by value, the largest first (ties and slices without
 * a value keep their order, at the end); with `none` as the rows give them, or with `domain` (`color.domain`) its
 * names first, in its order, then the others.
 */
export function orderSlices(slices: readonly Slice[], sort: PieSort, domain?: readonly (string | number)[]): Slice[] {
  if (sort === 'value') {
    const size = (s: Slice): number => (isNumber(s.value) ? s.value : Number.NEGATIVE_INFINITY);
    return [...slices].sort((a, b) => size(b) - size(a));
  }
  if (!domain?.length) return [...slices];
  const at = new Map(domain.map((k, i) => [String(k), i]));
  const rank = (s: Slice): number => at.get(s.slice) ?? domain.length;
  return [...slices].sort((a, b) => rank(a) - rank(b));
}

/** A slice a ring can draw: a positive value (zero, negative and missing values have no angle). */
export function drawable(s: Slice): boolean {
  return isNumber(s.value) && s.value > 0;
}
