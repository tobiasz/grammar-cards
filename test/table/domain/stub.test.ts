// The card picker's stub (src/table/domain/stub.ts): an energy meter's last 7 days, else a weather forecast, else
// the documented example; a valid config every time.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stubCandidates, type StubStates } from '../../../src/core/domain/stub-entities.ts';
import { parseTableConfig } from '../../../src/table/domain/config.ts';
import { tableStub } from '../../../src/table/domain/stub.ts';

const METER = {
  state: '18234.6',
  attributes: {
    friendly_name: 'House energy',
    unit_of_measurement: 'kWh',
    device_class: 'energy',
    state_class: 'total_increasing',
  },
};
const WEATHER = {
  state: 'sunny',
  attributes: { friendly_name: 'Home', temperature_unit: '°C', precipitation_unit: 'mm', supported_features: 3 },
};
const stub = (states: StubStates, ...lists: unknown[]) => tableStub(states, stubCandidates(states, ...lists));

describe('table stub', () => {
  it("an energy meter: the energy of each of the last 7 days, newest first, in the meter's unit", () => {
    const config = stub({ 'weather.home': WEATHER, 'sensor.house_energy': METER });
    assert.deepEqual(config, {
      name: 'House energy',
      span: { length: '7d', end: 'day' },
      data: { days: { statistics: 'sensor.house_energy', period: 'day', stat: 'change' } },
      columns: [
        { value: 't', label: 'Day', format: 'date' },
        { value: 'v', label: 'Energy', unit: 'kWh', precision: 1, aggregate: 'sum' },
      ],
      sort: { by: 't', order: 'desc' },
      footer: true,
    });
    assert.doesNotThrow(() => parseTableConfig(config));
  });

  it('a forecast sensor (energy without a state class) is not a meter: the weather forecast instead', () => {
    const forecast = { state: '12.3', attributes: { unit_of_measurement: 'kWh', device_class: 'energy' } };
    const config = stub({ 'sensor.solar_forecast': forecast, 'weather.home': WEATHER });
    assert.deepEqual(config.data, { days: { forecast: 'weather.home', type: 'daily' } });
    assert.deepEqual(
      config.columns?.map((c) => typeof c === 'object' && [c.value, c.unit]),
      [
        ['t', undefined],
        ['templow', '°C'],
        ['temperature', '°C'],
        ['precipitation', 'mm'],
      ],
    );
    assert.doesNotThrow(() => parseTableConfig(config));
  });

  it('a weather entity with only an hourly forecast, or nothing fitting: the documented example', () => {
    const hourly = { ...WEATHER, attributes: { ...WEATHER.attributes, supported_features: 2 } };
    for (const config of [stub({ 'weather.home': hourly }), stub({})]) {
      assert.equal(config.name, 'Energy bills');
      assert.doesNotThrow(() => parseTableConfig(config));
    }
  });
});
