// Home Assistant actions, as its own cards take them: `tap_action: {action: navigate, navigation_path: /energy}`.
// The cards do not run them. They hand them to Home Assistant (the `hass-action` event, ui/actions.ts), which runs
// them as it does for its own cards, `confirmation` included.

import { isRecord } from './objects.ts';

/** The actions Home Assistant runs. */
export const ACTION_NAMES = [
  'more-info',
  'toggle',
  'navigate',
  'url',
  'perform-action',
  'call-service',
  'assist',
  'fire-dom-event',
  'none',
] as const;

/** An action as written: its name and Home Assistant's own options (navigation_path, perform_action, data…). */
export type ActionConfig = Readonly<Record<string, unknown>> & { readonly action: string };

/** The presses Home Assistant tells apart. */
export type PressKind = 'tap' | 'hold' | 'double_tap';

/** The actions of an element, with the entity they act on: what the `hass-action` event carries. */
export interface ActionTarget {
  entity?: string;
  tap_action?: ActionConfig;
  hold_action?: ActionConfig;
  double_tap_action?: ActionConfig;
}

/** What is wrong with the action option `option` (undefined: not set), or null. */
export function actionProblem(value: unknown, option: string): string | null {
  if (value === undefined) return null;
  const name = isRecord(value) ? value['action'] : undefined;
  if (typeof name !== 'string') return `${option}: an action such as {action: navigate, navigation_path: /energy}`;
  if (!(ACTION_NAMES as readonly string[]).includes(name)) {
    return `${option}: the action is one of ${ACTION_NAMES.join(', ')}, not "${name}"`;
  }
  return null;
}

/** A valid action. */
export function isAction(value: unknown): value is ActionConfig {
  return value !== undefined && actionProblem(value, '') === null;
}

/** True for an action that does something (not `none`). */
export function doesSomething(action: ActionConfig | undefined): action is ActionConfig {
  return action !== undefined && action.action !== 'none';
}
