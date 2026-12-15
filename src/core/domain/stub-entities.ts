// The entities a card picker stub draws (getStubConfig). Home Assistant hands the card its states and the dashboard's
// entities in its own order; the stub takes the first one that fits, so the preview shows the user's own home rather
// than an example entity they do not have. `states` is hass.states.

import { isRecord, ownValue } from './objects.ts';

/** An entity as hass.states holds it: its state text and attributes. */
export interface StubEntity {
  readonly state: string;
  readonly attributes?: Readonly<Record<string, unknown>>;
}

export type StubStates = Readonly<Record<string, StubEntity>>;

/** The entity ids to try: Home Assistant's lists in their order, then every other entity, each once. */
export function stubCandidates(states: StubStates, ...lists: readonly unknown[]): string[] {
  const listed = lists.flatMap((list) => (Array.isArray(list) ? list.filter((id) => typeof id === 'string') : []));
  return [...new Set([...listed, ...Object.keys(states)])].filter((id) => isRecord(ownValue(states, id)));
}

/** The first candidate that passes `test`. */
export function firstEntity(
  states: StubStates,
  candidates: readonly string[],
  test: (entity: StubEntity, id: string) => boolean,
): string | undefined {
  return candidates.find((id) => {
    const entity = ownValue(states, id);
    return entity !== undefined && test(entity, id);
  });
}

/** An attribute as text, or undefined when the entity does not have it. */
export function attributeText(entity: StubEntity | undefined, name: string): string | undefined {
  const value = ownValue(entity?.attributes, name);
  return value == null || value === '' ? undefined : String(value);
}

/** A sensor whose state is a number now (not unavailable or unknown). */
export function isNumericSensor(entity: StubEntity, id: string): boolean {
  return id.startsWith('sensor.') && entity.state.trim() !== '' && Number.isFinite(Number(entity.state));
}
