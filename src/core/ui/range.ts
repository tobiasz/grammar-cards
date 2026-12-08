// `range:` on the page: the cards of each group and the group's selection (core/domain/range.ts checks and applies
// it). Kept as the chart's sync groups are (chart/ui/sync.ts): a card joins its group while it is attached (from its
// connectedCallback, or a setConfig while attached) and leaves when it is detached or configured again; a group
// without cards is dropped, so nothing is kept for cards that are gone.
//
// - The selection is the group's: null at first (every card shows its own span), an option once a card's button
//   picks it, null again when the selected one is picked again.
// - It applies only while a card of the group that shows buttons (`options`) is attached: without one nobody could
//   see or clear it, so every card shows its own span. The group keeps it for a picker that comes back.
// - It is remembered per group in the browser's localStorage (`grammar-cards.range.<group>`) and restored when the
//   first card with buttons joins the group, if that card offers it. The same group name on two dashboards shares
//   the remembered choice. Storage may be missing or throw (private mode, a sandboxed frame): then nothing is kept.
// - Members hear of a change in a microtask, with the selection that applies then. A view's cards join (and leave)
//   one by one: by then all of them have, so a card does not fetch its own span just before the picker joins, or
//   when the picker leaves first, and the same news once is enough.
// - The groups are the page's, not this module's: each card of the family is a bundle of its own, with its own copy
//   of this file, so they meet in one map on the window (Symbol.for(REGISTRY)). Its groups' shape (Group, and the
//   members' RangeMember) is a contract between card versions: add to it, never change it.

import { type RangeOption, readStoredRange, sameRange, storedRange } from '../domain/range.ts';

/** Where selections are remembered: localStorage, or what a test gives (setRangeStorage). */
export interface RangeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** A card in a group. */
export interface RangeMember {
  /** The options the card shows as buttons; none: the card follows the group. */
  readonly options: readonly RangeOption[];
  /** The selection that applies now (null: none), after a pick, a join or a leave. Compare with what is shown. */
  changed(selection: RangeOption | null): void;
}

export interface RangeMembership {
  /** The selection that applies now: null without one, or while no card of the group shows buttons. */
  selection(): RangeOption | null;
  /** A button: `option` for the whole group, or no selection when it is the one selected. */
  pick(option: RangeOption): void;
  /** Leaves the group (once; later calls do nothing). */
  leave(): void;
}

/** A group on the page, shared by every bundle of the family: only add fields. */
interface Group {
  members: Set<RangeMember>;
  selected: RangeOption | null;
  /** The remembered selection was looked for (when the first picker joined). */
  restored: boolean;
  /** A notification waits for the microtask. */
  pending: boolean;
}

const KEY_PREFIX = 'grammar-cards.range.';
const REGISTRY = 'grammar-cards.range';

// The page's groups: one map for every card bundle on the page.
function pageGroups(): Map<string, Group> {
  const page = globalThis as unknown as Record<symbol, Map<string, Group> | undefined>;
  const key = Symbol.for(REGISTRY);
  return (page[key] ??= new Map<string, Group>());
}
const groups = pageGroups();

function pageStorage(): RangeStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

let storage: () => RangeStorage | null = pageStorage;

/** Tests: where selections are remembered (null: nowhere); undefined: localStorage again. */
export function setRangeStorage(s: RangeStorage | null | undefined): void {
  storage = s === undefined ? pageStorage : () => s;
}

function recall(name: string): RangeOption | null {
  try {
    return readStoredRange(storage()?.getItem(KEY_PREFIX + name) ?? null);
  } catch {
    return null;
  }
}

function remember(name: string, option: RangeOption | null): void {
  try {
    const s = storage();
    if (option) s?.setItem(KEY_PREFIX + name, storedRange(option));
    else s?.removeItem(KEY_PREFIX + name);
  } catch {
    // Full or forbidden: the selection holds until the page reloads.
  }
}

/** The groups with cards now (tests: nothing is left behind). */
export function rangeGroups(): string[] {
  return [...groups.keys()];
}

const hasPicker = (group: Group): boolean => [...group.members].some((m) => m.options.length > 0);

function effective(group: Group): RangeOption | null {
  return group.selected && hasPicker(group) ? group.selected : null;
}

// Tells every member of the group, once, after the current task's joins, leaves and picks.
function notify(name: string, group: Group): void {
  if (group.pending) return;
  group.pending = true;
  queueMicrotask(() => {
    group.pending = false;
    if (groups.get(name) !== group) return;
    const selection = effective(group);
    // A copy: changed() may make members join or leave; the ones that left meanwhile are skipped.
    // oxlint-disable-next-line unicorn/no-useless-spread
    for (const member of [...group.members]) {
      if (group.members.has(member)) member.changed(selection);
    }
  });
}

/** Joins the group `name` (made for its first card). */
export function joinRange(name: string, member: RangeMember): RangeMembership {
  let group = groups.get(name);
  if (!group) {
    group = { members: new Set(), selected: null, restored: false, pending: false };
    groups.set(name, group);
  }
  const joined = group;
  joined.members.add(member);
  if (!joined.restored && member.options.length) {
    joined.restored = true;
    const kept = recall(name);
    // Only an option this card offers: one no card offers could not be seen as pressed.
    joined.selected ??= member.options.find((o) => sameRange(o, kept)) ?? null;
  }
  notify(name, joined);
  let left = false;
  return {
    selection: () => (left ? null : effective(joined)),
    pick(option) {
      if (left) return;
      const current = effective(joined);
      joined.selected = current && sameRange(current, option) ? null : option;
      remember(name, joined.selected);
      notify(name, joined);
    },
    leave() {
      if (left) return;
      left = true;
      joined.members.delete(member);
      if (groups.get(name) !== joined) return;
      if (joined.members.size) notify(name, joined);
      else groups.delete(name);
    },
  };
}
