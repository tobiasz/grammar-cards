// setOwn: every key from data ends up as an own, writable, enumerable data property, in insertion order, without
// touching the prototype; keys the object does not have are assigned (fast), the others defined.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dictionary, setOwn } from '../../../src/core/domain/objects.ts';

const descriptor = (o: object, key: string): PropertyDescriptor | undefined => Object.getOwnPropertyDescriptor(o, key);
const DATA = { writable: true, enumerable: true, configurable: true };

describe('setOwn', () => {
  it('makes own data properties for new keys, in order', () => {
    const row: Record<string, unknown> = {};
    for (const [i, key] of ['t', 'v', 'hour', '10', 'entity', '2'].entries()) setOwn(row, key, i);
    assert.deepEqual(Object.keys(row), ['2', '10', 't', 'v', 'hour', 'entity']);
    assert.deepEqual(descriptor(row, 't'), { value: 0, ...DATA });
  });

  it('keeps "__proto__" as data, the prototype as it was', () => {
    const row: Record<string, unknown> = {};
    setOwn(row, '__proto__', { polluted: true });
    assert.equal(Object.getPrototypeOf(row), Object.prototype);
    assert.deepEqual(descriptor(row, '__proto__'), { value: { polluted: true }, ...DATA });
    assert.equal(({} as Record<string, unknown>)['polluted'], undefined);
    assert.deepEqual(Object.keys(row), ['__proto__']);
  });

  it('shadows inherited names with own properties', () => {
    const row: Record<string, unknown> = {};
    for (const key of ['constructor', 'toString', 'hasOwnProperty', 'valueOf']) setOwn(row, key, key);
    for (const key of ['constructor', 'toString', 'hasOwnProperty', 'valueOf'])
      assert.deepEqual(descriptor(row, key), { value: key, ...DATA });
    assert.equal(Object.prototype.toString.call(row), '[object Object]');
  });

  it('replaces an own property, also one that was not writable or was a getter', () => {
    const row: Record<string, unknown> = { a: 1 };
    Object.defineProperty(row, 'b', { value: 2, writable: false, enumerable: false, configurable: true });
    Object.defineProperty(row, 'c', { get: () => 3, enumerable: true, configurable: true });
    setOwn(row, 'a', 10);
    setOwn(row, 'b', 20);
    setOwn(row, 'c', 30);
    assert.deepEqual(
      [descriptor(row, 'a'), descriptor(row, 'b'), descriptor(row, 'c')],
      [
        { value: 10, ...DATA },
        { value: 20, ...DATA },
        { value: 30, ...DATA },
      ],
    );
  });

  it('works on objects without a prototype', () => {
    const d = dictionary<unknown>();
    setOwn(d, '__proto__', 1);
    setOwn(d, 'constructor', 2);
    assert.equal(Object.getPrototypeOf(d), null);
    assert.deepEqual(Object.entries(d), [
      ['__proto__', 1],
      ['constructor', 2],
    ]);
  });
});
