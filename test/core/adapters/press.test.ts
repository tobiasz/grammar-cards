// Tap, hold and double tap (src/core/adapters/press.ts) on an element of the minimal DOM, with mocked timers.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { DOUBLE_TAP_MS, HOLD_MS, Press, type PressOptions } from '../../../src/core/adapters/press.ts';
import { Element } from '../../fixtures/dom.ts';

function pressed(options: PressOptions): { element: Element; kinds: string[] } {
  const element = new Element('div');
  const kinds: string[] = [];
  new Press(element, options, (kind) => kinds.push(kind));
  return { element, kinds };
}

const down = (e: Element, x = 0): void => void e.dispatch('pointerdown', { button: 0, clientX: x, clientY: 0 });

describe('press', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout'] }));
  afterEach(() => mock.timers.reset());

  it('a click is a tap at once when the element has no double tap', () => {
    const { element, kinds } = pressed({ hold: false, doubleTap: false });
    element.dispatch('click', { detail: 1 });
    assert.deepEqual(kinds, ['tap']);
  });

  it('a hold fires after HOLD_MS, and the click that ends it is no tap; a pointer that moves away is no hold', () => {
    const { element, kinds } = pressed({ hold: true, doubleTap: false });
    down(element);
    mock.timers.tick(HOLD_MS - 1);
    assert.deepEqual(kinds, []);
    mock.timers.tick(1);
    element.dispatch('pointerup');
    element.dispatch('click', { detail: 1 });
    assert.deepEqual(kinds, ['hold']);
    down(element);
    element.dispatch('pointermove', { clientX: 30, clientY: 0 });
    mock.timers.tick(HOLD_MS);
    element.dispatch('click', { detail: 1 });
    assert.deepEqual(kinds, ['hold', 'tap']);
    down(element);
    element.dispatch('pointerup');
    mock.timers.tick(HOLD_MS);
    assert.deepEqual(kinds, ['hold', 'tap'], 'released early');
  });

  it('with a double tap, a tap waits for a second one; a keyboard click does not wait', () => {
    const { element, kinds } = pressed({ hold: false, doubleTap: true });
    element.dispatch('click', { detail: 1 });
    element.dispatch('click', { detail: 2 });
    assert.deepEqual(kinds, ['double_tap']);
    element.dispatch('click', { detail: 1 });
    mock.timers.tick(DOUBLE_TAP_MS);
    assert.deepEqual(kinds, ['double_tap', 'tap']);
    element.dispatch('click', { detail: 0 });
    assert.deepEqual(kinds, ['double_tap', 'tap', 'tap']);
  });

  it('with keys, Enter and Space are a tap; the context menu of a long press is stopped only with a hold', () => {
    const { element, kinds } = pressed({ hold: true, doubleTap: false, keys: true });
    assert.equal(element.dispatch('keydown', { key: 'Enter' }).prevented, true);
    element.dispatch('keydown', { key: ' ' });
    element.dispatch('keydown', { key: 'a' });
    assert.deepEqual(kinds, ['tap', 'tap']);
    assert.equal(element.dispatch('contextmenu').prevented, true);
    const plain = pressed({ hold: false, doubleTap: false });
    plain.element.dispatch('keydown', { key: 'Enter' });
    assert.deepEqual(plain.kinds, [], 'a button clicks on Enter by itself');
    assert.equal(plain.element.dispatch('contextmenu').prevented, false);
  });
});
