// The page's range groups (src/core/ui/range.ts): a selection shared by the cards of a group, cleared by picking it
// again, applied only while a card with buttons is in the group, remembered per group (whatever the storage does)
// and told to every member once, in a microtask; a group without cards is dropped.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { parseRange, type RangeOption } from '../../../src/core/domain/range.ts';
import {
  joinRange,
  type RangeMember,
  rangeGroups,
  type RangeStorage,
  setRangeStorage,
} from '../../../src/core/ui/range.ts';

const [day, week, month] =
  parseRange({ group: 'g', options: ['24h', '7d', { span: '30d', label: '30 days', period: 'day' }] })?.options ?? [];
if (!day || !week || !month) throw new Error('options');
// Another card's button for the same range as `month`, with its own label.
const otherMonth: RangeOption = { ...month, label: 'Month' };

/** A card in a group: what it was told, in order. */
function member(options: readonly RangeOption[] = []): RangeMember & { told: (string | null)[] } {
  const told: (string | null)[] = [];
  return { options, told, changed: (s) => told.push(s ? s.label : null) };
}

const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

class MemoryStorage implements RangeStorage {
  readonly items = new Map<string, string>();
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
}

let storage = new MemoryStorage();

describe('range groups', () => {
  beforeEach(() => {
    storage = new MemoryStorage();
    setRangeStorage(storage);
  });
  afterEach(() => {
    setRangeStorage(undefined);
    assert.deepEqual(rangeGroups(), [], 'every test leaves its groups');
  });

  it('shares a pick with every card of the group, once, after the microtask; another group is apart', async () => {
    const picker = member([day, week, month]);
    const follower = member();
    const other = member([week]);
    const a = joinRange('house', picker);
    const b = joinRange('house', follower);
    const c = joinRange('garage', other);
    assert.deepEqual(rangeGroups().sort(), ['garage', 'house']);
    assert.equal(a.selection(), null, 'no selection at first');
    await tick();
    assert.deepEqual(picker.told, [null], 'joins are told once');
    assert.deepEqual(follower.told, [null]);
    a.pick(month);
    assert.equal(b.selection(), month, 'the selection applies at once');
    assert.deepEqual(follower.told, [null], 'members hear in the microtask');
    await tick();
    assert.deepEqual(picker.told, [null, '30 days']);
    assert.deepEqual(follower.told, [null, '30 days']);
    assert.deepEqual(other.told, [null], 'garage is another group');
    assert.equal(c.selection(), null);
    for (const m of [a, b, c]) m.leave();
  });

  it('picking the selected range again clears it, from another card’s button too', async () => {
    const a = joinRange('house', member([month, week]));
    const b = joinRange('house', member([otherMonth]));
    a.pick(month);
    b.pick(otherMonth);
    assert.equal(a.selection(), null, 'the same range under another label');
    b.pick(otherMonth);
    a.pick(week);
    assert.equal(b.selection(), week, 'a pick of another range replaces it');
    a.leave();
    b.leave();
    await tick();
  });

  it('applies only while a card with buttons is in the group, and keeps the pick for one that comes back', async () => {
    const follower = member();
    const b = joinRange('house', follower);
    const a = joinRange('house', member([week]));
    a.pick(week);
    await tick();
    assert.deepEqual(follower.told, ['7d'], 'joins and a pick in one task: told once');
    a.leave();
    assert.equal(b.selection(), null, 'no picker: every card its own span');
    await tick();
    assert.deepEqual(follower.told, ['7d', null]);
    assert.deepEqual(rangeGroups(), ['house'], 'the follower keeps the group');
    const again = joinRange('house', member([day]));
    assert.equal(b.selection(), week, 'a picker is back, even one that does not offer it');
    await tick();
    assert.deepEqual(follower.told, ['7d', null, '7d']);
    again.leave();
    b.leave();
  });

  it('drops a group with its last card; leaving twice is once; a card that left hears nothing', async () => {
    const gone = member([week]);
    const a = joinRange('house', gone);
    const b = joinRange('house', member());
    a.pick(week);
    a.leave();
    a.leave();
    a.pick(day);
    assert.equal(a.selection(), null, 'a card that left has no selection');
    assert.deepEqual(rangeGroups(), ['house']);
    b.leave();
    assert.deepEqual(rangeGroups(), []);
    await tick();
    assert.deepEqual(gone.told, [], 'left before the microtask');
    const again = member();
    const c = joinRange('house', again);
    assert.equal(c.selection(), null, 'a new group starts without old state');
    c.leave();
  });

  it('remembers a pick per group and restores it when the first card with buttons joins, if it offers it', async () => {
    const a = joinRange('house', member([day, month]));
    a.pick(month);
    assert.deepEqual(JSON.parse(storage.getItem('grammar-cards.range.house') ?? 'null'), {
      span: '30d',
      period: 'day',
      resample: null,
    });
    a.leave();
    const follower = joinRange('house', member());
    assert.equal(follower.selection(), null);
    const picker = joinRange('house', member([day, otherMonth]));
    assert.equal(follower.selection()?.label, 'Month', 'restored, as the joining card’s button');
    picker.pick(otherMonth);
    assert.equal(storage.getItem('grammar-cards.range.house'), null, 'a cleared pick is forgotten');
    picker.pick(day);
    for (const m of [picker, follower]) m.leave();
    const without = joinRange('house', member([week]));
    assert.equal(without.selection(), null, 'not offered by the first picker: not restored');
    const later = joinRange('house', member([day]));
    assert.equal(later.selection(), null, 'restored only when the first picker joins');
    for (const m of [without, later]) m.leave();
    storage.setItem('grammar-cards.range.garage', '{"span": "7x"}');
    const broken = joinRange('garage', member([week]));
    assert.equal(broken.selection(), null, 'a remembered value that is no range');
    broken.leave();
    await tick();
  });

  it('works without storage, and with one that throws', async () => {
    const throwing: RangeStorage = {
      getItem() {
        throw new Error('SecurityError');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
      removeItem() {
        throw new Error('SecurityError');
      },
    };
    for (const s of [throwing, null]) {
      setRangeStorage(s);
      const told = member([week]);
      const a = joinRange('house', told);
      a.pick(week);
      assert.equal(a.selection(), week);
      a.pick(week);
      assert.equal(a.selection(), null);
      await tick();
      assert.deepEqual(told.told, [null]);
      a.leave();
    }
  });
});
