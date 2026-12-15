// The card picker's stub, from the user's own home: the energy of the last 7 days from an energy meter's long-term
// statistics, else the daily forecast of a weather entity, else the documented example (a list attribute).

import {
  attributeText,
  firstEntity,
  isNumericSensor,
  type StubEntity,
  type StubStates,
} from '../../core/domain/stub-entities.ts';
import { ownValue } from '../../core/domain/objects.ts';
import type { CardConfig } from './config.ts';

const EXAMPLE: CardConfig = {
  name: 'Energy bills',
  data: { bills: { list: 'sensor.energy_bills', attribute: 'bills', fields: { t: 'issued' } } },
  columns: [
    { value: 't', label: 'Issued', format: 'date' },
    { value: 'energy', label: 'Energy', unit: 'kWh', precision: 0, aggregate: 'sum' },
    { value: 'gross', label: 'Amount', unit: '€', precision: 2, aggregate: 'sum', strong: true },
  ],
  sort: { by: 't', order: 'desc' },
  limit: 12,
};

/** The stub's column labels, in the user's language (adapters/texts.ts). */
export interface StubLabels {
  day: string;
  energy: string;
  low: string;
  high: string;
  rain: string;
}

const ENGLISH: StubLabels = { day: 'Day', energy: 'Energy', low: 'Low', high: 'High', rain: 'Rain' };

/** Weather entities announce a daily forecast with bit 1 of supported_features. */
const DAILY_FORECAST = 1;

const isEnergyMeter = (entity: StubEntity, id: string): boolean =>
  isNumericSensor(entity, id) &&
  attributeText(entity, 'device_class') === 'energy' &&
  ['total', 'total_increasing'].includes(attributeText(entity, 'state_class') ?? '');

const hasDailyForecast = (entity: StubEntity, id: string): boolean =>
  id.startsWith('weather.') && (Number(attributeText(entity, 'supported_features')) & DAILY_FORECAST) !== 0;

export function tableStub(states: StubStates, candidates: readonly string[], labels: StubLabels = ENGLISH): CardConfig {
  const meter = firstEntity(states, candidates, isEnergyMeter);
  if (meter !== undefined) {
    const entity = ownValue(states, meter);
    const unit = attributeText(entity, 'unit_of_measurement');
    return {
      name: attributeText(entity, 'friendly_name') ?? meter,
      span: { length: '7d', end: 'day' },
      data: { days: { statistics: meter, period: 'day', stat: 'change' } },
      columns: [
        { value: 't', label: labels.day, format: 'date' },
        {
          value: 'v',
          label: labels.energy,
          ...(unit ? { unit } : {}),
          precision: unit === 'Wh' ? 0 : 1,
          aggregate: 'sum',
        },
      ],
      sort: { by: 't', order: 'desc' },
      footer: true,
    };
  }
  const weather = firstEntity(states, candidates, hasDailyForecast);
  if (weather !== undefined) {
    const entity = ownValue(states, weather);
    const degrees = attributeText(entity, 'temperature_unit');
    const rain = attributeText(entity, 'precipitation_unit');
    return {
      name: attributeText(entity, 'friendly_name') ?? weather,
      data: { days: { forecast: weather, type: 'daily' } },
      columns: [
        { value: 't', label: labels.day, format: 'ddd d MMM' },
        { value: 'templow', label: labels.low, ...(degrees ? { unit: degrees } : {}), precision: 0, aggregate: 'min' },
        {
          value: 'temperature',
          label: labels.high,
          ...(degrees ? { unit: degrees } : {}),
          precision: 0,
          aggregate: 'max',
        },
        { value: 'precipitation', label: labels.rain, ...(rain ? { unit: rain } : {}), precision: 1, aggregate: 'sum' },
      ],
    };
  }
  return EXAMPLE;
}
