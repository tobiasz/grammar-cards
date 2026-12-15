// The card picker's stub: the last 24 hours of one of the user's own sensors, its current value in the header. A
// temperature first (most homes have one), any other measured sensor with a unit next (humidity, power), and the
// documented example when the home has neither.

import {
  attributeText,
  firstEntity,
  isNumericSensor,
  type StubEntity,
  type StubStates,
} from '../../core/domain/stub-entities.ts';
import type { CardConfig } from './config.ts';

const EXAMPLE: CardConfig = {
  name: 'Temperature',
  data: { temp: { history: 'sensor.temperature', resample: '15min' } },
  marks: [{ lineY: { data: 'temp', x: 't', y: 'v', curve: 'smooth' } }],
};

const isTemperature = (entity: StubEntity, id: string): boolean =>
  isNumericSensor(entity, id) && attributeText(entity, 'device_class') === 'temperature';

const isMeasured = (entity: StubEntity, id: string): boolean =>
  isNumericSensor(entity, id) &&
  attributeText(entity, 'state_class') === 'measurement' &&
  attributeText(entity, 'unit_of_measurement') !== undefined;

export function chartStub(states: StubStates, candidates: readonly string[]): CardConfig {
  const entity = firstEntity(states, candidates, isTemperature) ?? firstEntity(states, candidates, isMeasured);
  if (entity === undefined) return EXAMPLE;
  return {
    header: [{ entity }],
    data: { sensor: { history: entity, resample: '15min' } },
    marks: [{ lineY: { data: 'sensor', x: 't', y: 'v', curve: 'smooth' } }],
  };
}
