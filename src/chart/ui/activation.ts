// What a press on a point does (`interactions.tap`, `interactions.pin`), without the DOM. A mouse click activates the
// point: hover has shown its tooltip already. A finger (or a pen) has no hover: its first tap shows the tooltip, and a
// second tap on the moment shown activates it. Enter and Space activate the focused point. Activating opens the
// more-info dialog of the point's entity (tap: more-info, when the row has one and Home Assistant knows it), or runs
// the action of `tap` (with the point's entity), else pins the tooltip or lets it go (pin: true), else does nothing.

import type { ActionConfig } from '../../core/domain/actions.ts';
import type { Interactions } from '../domain/config.ts';
import type { PointerKind } from './gestures.ts';

export type PressIntent = 'inspect' | 'activate';

export type Activation =
  | { kind: 'more-info'; entity: string }
  | { kind: 'action'; action: ActionConfig; entity: string | null }
  | { kind: 'pin' }
  | { kind: 'none' };

/** An activation that opens something: more-info or an action (not pinning or nothing). */
export type Opening = Extract<Activation, { kind: 'more-info' | 'action' }>;

export const opens = (act: Activation): act is Opening => act.kind === 'more-info' || act.kind === 'action';

const momentOf = (v: unknown): unknown => (v instanceof Date ? v.getTime() : v);

/** The same moment: x values alike (dates by time). */
export function sameMoment(a: unknown, b: unknown): boolean {
  return a != null && b != null && momentOf(a) === momentOf(b);
}

/** A press at x `pressed` while the tooltip showed x `shown` (null: none): inspect it, or activate it. */
export function pressIntent(kind: PointerKind, pressed: unknown, shown: unknown): PressIntent {
  return kind === 'mouse' || sameMoment(pressed, shown) ? 'activate' : 'inspect';
}

/** What activating a point of `entity` (null: its row has none) does; `known` tells an entity Home Assistant has. */
export function activationOf(
  entity: string | null,
  known: (entity: string) => boolean,
  interactions: Interactions,
): Activation {
  const { tap } = interactions;
  const ownEntity = entity && known(entity) ? entity : null;
  if (tap === 'more-info' && ownEntity) return { kind: 'more-info', entity: ownEntity };
  // An action of its own: a more-info one needs an entity (the point's, or its own `entity`), `none` does nothing.
  if (typeof tap === 'object' && tap.action !== 'none' && (tap.action !== 'more-info' || ownEntity || tap['entity'])) {
    return { kind: 'action', action: tap, entity: ownEntity };
  }
  return interactions.pin ? { kind: 'pin' } : { kind: 'none' };
}
