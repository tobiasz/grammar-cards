// Hands an action to Home Assistant as its own cards do: the `hass-action` event with the element's actions, its
// entity and the kind of press. Home Assistant runs it, and opens the more-info dialog of the entity for a press that
// has no action of its own.

import type { ActionTarget, PressKind } from '../domain/actions.ts';

export function fireAction(
  from: { dispatchEvent(event: Event): boolean },
  config: ActionTarget,
  action: PressKind,
): void {
  from.dispatchEvent(new CustomEvent('hass-action', { bubbles: true, composed: true, detail: { config, action } }));
}
