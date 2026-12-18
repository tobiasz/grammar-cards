// A gauge's steps, scales and where a value sits on them (domain/gauge.ts).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { boundFor, fractionOf, gaugeSteps, stepColor } from '../../../src/chart/domain/gauge.ts';

describe('gauge', () => {
  it('orders steps by value and colours a value by the last step it reaches', () => {
    const steps = gaugeSteps({ 85: 'red', 0: 'green', 60: 'yellow', x: 'blue' });
    assert.deepEqual(
      steps.map((s) => s.from),
      [0, 60, 85],
      'in rising order, keys that are no numbers left out',
    );
    assert.equal(stepColor(steps, 59.9), 'green');
    assert.equal(stepColor(steps, 60), 'yellow');
    assert.equal(stepColor(steps, 200), 'red');
    assert.equal(stepColor(steps, -1), undefined, 'below the first step');
    assert.equal(stepColor(steps, Number.NaN), undefined);
    assert.deepEqual(gaugeSteps(undefined), []);
  });

  it("takes a ring's own bound by its name, then its entity, else the bound of every ring", () => {
    assert.equal(boundFor(100, 'door', 'sensor.door'), 100);
    assert.equal(boundFor('= 5', 'door', undefined), '= 5');
    const each = { door: 80, 'sensor.leak': 50 };
    assert.equal(boundFor(each, 'door', 'sensor.door'), 80);
    assert.equal(boundFor(each, 'leak', 'sensor.leak'), 50);
    assert.equal(boundFor(each, 'window', 'sensor.window'), undefined);
    assert.equal(boundFor(undefined, 'door', undefined), undefined);
  });

  it('places a value on its scale, held at the ends', () => {
    assert.equal(fractionOf(64, 0, 100), 0.64);
    assert.equal(fractionOf(0, -5, 5), 0.5);
    assert.equal(fractionOf(140, 0, 100), 1);
    assert.equal(fractionOf(-3, 0, 100), 0);
    assert.ok(Number.isNaN(fractionOf(Number.NaN, 0, 100)));
    assert.ok(Number.isNaN(fractionOf(5, 10, 10)), 'no scale');
  });
});
