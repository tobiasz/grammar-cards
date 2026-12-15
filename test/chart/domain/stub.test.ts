// The card picker's stub (src/chart/domain/stub.ts): one of the user's own sensors, picked in Home Assistant's
// order, a valid config every time.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { stubCandidates, type StubStates } from '../../../src/core/domain/stub-entities.ts';
import { parseCardConfig } from '../../../src/chart/domain/config.ts';
import { chartStub } from '../../../src/chart/domain/stub.ts';

const sensor = (state: string, attributes: Record<string, unknown>) => ({ state, attributes });
const STATES: StubStates = {
  'light.hall': { state: 'on' },
  'sensor.power': sensor('412', { unit_of_measurement: 'W', state_class: 'measurement', device_class: 'power' }),
  'sensor.kitchen_temperature': sensor('21.4', { unit_of_measurement: '°C', device_class: 'temperature' }),
  'sensor.office_temperature': sensor('20.1', {
    unit_of_measurement: '°C',
    device_class: 'temperature',
    state_class: 'measurement',
  }),
  'sensor.broken_temperature': sensor('unavailable', { unit_of_measurement: '°C', device_class: 'temperature' }),
};
const stub = (states: StubStates, ...lists: unknown[]) => chartStub(states, stubCandidates(states, ...lists));
const entityOf = (config: ReturnType<typeof chartStub>) => config.header?.[0]?.entity;

describe('chart stub', () => {
  it('draws a temperature of the home, in the order Home Assistant gives', () => {
    const config = stub(STATES, ['sensor.office_temperature'], ['sensor.kitchen_temperature']);
    assert.deepEqual(config, {
      header: [{ entity: 'sensor.office_temperature' }],
      data: { sensor: { history: 'sensor.office_temperature', resample: '15min' } },
      marks: [{ lineY: { data: 'sensor', x: 't', y: 'v', curve: 'smooth' } }],
    });
    assert.doesNotThrow(() => parseCardConfig(config));
  });

  it('without lists, takes the states in their order; skips a temperature that has no number now', () => {
    assert.equal(entityOf(stub(STATES)), 'sensor.kitchen_temperature');
    assert.equal(entityOf(stub(STATES, ['sensor.broken_temperature', 'light.hall'])), 'sensor.kitchen_temperature');
  });

  it('without a temperature, any measured sensor with a unit', () => {
    const { 'sensor.power': power, 'light.hall': light } = STATES;
    assert.equal(entityOf(stub({ 'light.hall': light!, 'sensor.power': power! })), 'sensor.power');
  });

  it('a home without a fitting sensor (or no hass) gets the documented example', () => {
    for (const config of [stub({}), stub({ 'light.hall': { state: 'on' } }, 'not a list', [42])]) {
      assert.equal(config.name, 'Temperature');
      assert.doesNotThrow(() => parseCardConfig(config));
    }
  });
});
