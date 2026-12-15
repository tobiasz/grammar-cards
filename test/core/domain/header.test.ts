// Header items (src/core/domain/header.ts): their problems, the entity their actions act on, and the values of
// dataset items compared up to the same moment.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DatasetsConfig } from '../../../src/core/domain/datasets.ts';
import {
  datasetEntity,
  headerActions,
  headerChange,
  headerItemProblem,
  headerValues,
  reduceRows,
} from '../../../src/core/domain/header.ts';
import type { Row } from '../../../src/core/domain/rows.ts';

const DATASETS: DatasetsConfig = {
  week: { statistics: 'sensor.house_energy', period: 'day', stat: 'change' },
  last_week: { statistics: 'sensor.house_energy', period: 'day', stat: 'change', offset: '-7d' },
  wide: { statistics: { used: 'sensor.house_energy', solar: 'sensor.solar_energy' }, period: 'day' },
  literal: { rows: [{ v: 1 }] },
};

// Days of a week up to today, 15 December 2026, at 18:00 (three quarters of the day gone).
const day = (d: number): Date => new Date(2026, 11, d);
const NOW = new Date(2026, 11, 15, 18).getTime();
const rows = (values: readonly number[]): Row[] => values.map((v, k) => ({ t: day(9 + k), v }));

describe('header items', () => {
  it('names what is wrong: entity or data, known datasets, values of the options, actions', () => {
    const problem = (item: object) => headerItemProblem(item, DATASETS);
    assert.equal(problem({ entity: 'sensor.a' }), null);
    assert.equal(problem({ data: 'week', vs: 'last_week', aggregate: 'sum', delta: 'both', better: 'lower' }), null);
    assert.equal(problem({}), 'header item needs `entity:` (or `data:`, a dataset)');
    assert.equal(problem({ entity: 'sensor.a', data: 'week' }), 'header item: `entity:` or `data:`, not both');
    assert.equal(problem({ data: 'month' }), 'data: no dataset "month"');
    assert.equal(problem({ entity: 'sensor.a', vs: 'week' }), 'vs: compares a dataset (`data:`) with another one');
    assert.equal(problem({ data: 'week', vs: 'year' }), 'vs: no dataset "year"');
    assert.equal(
      problem({ data: 'week', aggregate: 'total' }),
      'aggregate: last, first, sum, mean, min, max, not "total"',
    );
    assert.equal(problem({ data: 'week', better: 'up' }), 'better: lower, higher, not "up"');
    assert.match(problem({ entity: 'sensor.a', hold_action: 'toggle' }) ?? '', /^hold_action: an action such as/);
    assert.match(problem({ entity: 'sensor.a', tap_action: { action: 'jump' } }) ?? '', /^tap_action: the action is/);
  });

  it("acts on the item's entity, or a dataset's only entity (a wide dataset's by its field)", () => {
    const hold = { action: 'navigate', navigation_path: '/energy' };
    assert.deepEqual(headerActions({ entity: 'sensor.a', hold_action: hold }), {
      entity: 'sensor.a',
      hold_action: hold,
    });
    assert.deepEqual(headerActions({ data: 'week' }, DATASETS), { entity: 'sensor.house_energy' });
    assert.equal(datasetEntity(DATASETS, 'wide', 'solar'), 'sensor.solar_energy');
    assert.equal(datasetEntity(DATASETS, 'wide', undefined), undefined);
    assert.equal(datasetEntity(DATASETS, 'literal', 'v'), undefined);
    assert.deepEqual(headerActions({ data: 'literal', tap_action: { action: 'bogus' } }, DATASETS), {});
  });

  it('reduces a field of the rows: last by default, first, sum, mean, min, max; no numbers, no value', () => {
    const r = rows([3, 1, 2]);
    assert.equal(reduceRows(r, 'v', 'last'), 2);
    assert.equal(reduceRows(r, 'v', 'first'), 3);
    assert.equal(reduceRows(r, 'v', 'sum'), 6);
    assert.equal(reduceRows(r, 'v', 'mean'), 2);
    assert.equal(reduceRows(r, 'v', 'min'), 1);
    assert.equal(reduceRows(r, 'v', 'max'), 3);
    assert.equal(reduceRows([{ t: day(9), v: 'on' }, { t: day(10) }], 'v', 'sum'), null);
  });

  it('compares up to the same moment: later rows out, the period now holds counted for its part gone by', () => {
    const week = rows([10, 10, 10, 10, 10, 10, 6]); // 9 to 15 December, today so far
    const lastWeek = rows([10, 10, 10, 10, 10, 10, 8, 10]); // the same days a week earlier, laid over this week
    const { value, base } = headerValues(
      { data: 'week', aggregate: 'sum', vs: 'last_week' },
      { week, last_week: lastWeek },
      DATASETS,
      NOW,
    );
    assert.equal(value, 66);
    assert.equal(base, 60 + 8 * 0.75, 'three quarters of the last full day, nothing of tomorrow');
    assert.deepEqual(headerChange(66, 66), { difference: 0, percent: 0 });
    assert.deepEqual(headerChange(5, 4), { difference: 1, percent: 25 });
    assert.deepEqual(headerChange(-3, -4), { difference: 1, percent: 25 });
    assert.deepEqual(headerChange(2, 0), { difference: 2, percent: null });
  });

  it('compares up to the end of its own rows: statistics have no row for the hour in progress', () => {
    const datasets: DatasetsConfig = {
      today: { statistics: 'sensor.house_energy', period: 'hour', stat: 'change' },
      yesterday: { statistics: 'sensor.house_energy', period: 'hour', stat: 'change', offset: '-1d' },
    };
    const hour = (h: number): Date => new Date(2026, 11, 15, h);
    const now = new Date(2026, 11, 15, 21, 20).getTime();
    const today = Array.from({ length: 21 }, (_, h) => ({ t: hour(h), v: 2 })); // 0:00 to 20:00, none for 21:00 yet
    const yesterday = Array.from({ length: 24 }, (_, h) => ({ t: hour(h), v: 3 })); // laid over today
    const { value, base } = headerValues(
      { data: 'today', aggregate: 'sum', vs: 'yesterday' },
      { today, yesterday },
      datasets,
      now,
    );
    assert.equal(value, 42);
    assert.equal(base, 63, 'up to 21:00, where the rows of today end, nothing of the 21:00 hour');
    const live = [...today, { t: hour(21), v: 0.5 }]; // a resampled bucket in progress does cover now
    assert.ok(
      Math.abs(
        (headerValues({ data: 'today', aggregate: 'sum', vs: 'yesterday' }, { today: live, yesterday }, datasets, now)
          .base ?? 0) -
          (63 + 3 / 3),
      ) < 1e-9,
    );
  });
});
