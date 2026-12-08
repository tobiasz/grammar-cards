// The data of a card over time (src/core/ui/data-feed.ts) without a card: a view that records draws and failures, a
// fake Home Assistant whose websocket answers can be held back, a fixed clock and timers fired by hand, so fetches,
// the refresh timer, reconnects and rebuilds without a query are played in a fixed order. The chart card's lifecycle
// tests (test/chart/ui/card.test.ts) play the same through the element.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { Hass, HassEntity } from '../../../src/core/adapters/home-assistant.ts';
import { chartWindow } from '../../../src/core/domain/time.ts';
import { DataFeed, type FeedConfig, type FeedOptions } from '../../../src/core/ui/data-feed.ts';
import { createFakeHass } from '../../fixtures/fake-hass.js';

// Interval timers the test fires by hand (the refresh timer).
const intervals = new Map<unknown, { fn: () => void; ms: number }>();
let nextTimer = 1;
Object.assign(globalThis, {
  setInterval: (fn: () => void, ms: number) => {
    intervals.set(nextTimer, { fn, ms });
    return nextTimer++;
  },
  clearInterval: (id: unknown) => intervals.delete(id),
});
// Timeouts of a second or more are held for the test to fire (the rebuilds); shorter ones run.
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
const timeouts: { fn: () => void; ms: number }[] = [];
Object.assign(globalThis, {
  setTimeout: (fn: () => void, ms = 0) => {
    if (ms < 1000) return realSetTimeout(fn, ms);
    const held = { fn, ms };
    timeouts.push(held);
    return held;
  },
  clearTimeout: (id: unknown) => {
    const i = timeouts.findIndex((t) => t === id);
    if (i >= 0) timeouts.splice(i, 1);
    else realClearTimeout(id as Parameters<typeof clearTimeout>[0]);
  },
});
const fireTimeouts = (): void => {
  for (const t of timeouts.splice(0)) t.fn();
};
const timerOf = (feed: DataFeed): { fn: () => void; ms: number } | undefined => intervals.get(feed._timer);
const tick = (feed: DataFeed): void => {
  const timer = timerOf(feed);
  assert.ok(timer, 'the feed has a timer');
  timer.fn();
};

const flush = (): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
async function until(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !condition(); i++) await flush();
  assert.ok(condition(), `not reached: ${condition}`);
}
// Resolves when the feed has served its latest data request.
const settled = (feed: DataFeed): Promise<void> => feed._loading ?? Promise.resolve();

// The clock: Date.now() is `now`, which the tests move on. The fake Home Assistant follows it.
const T0 = Date.parse('2026-12-06T13:45:00Z');
let now = T0;
const H = 36e5;
const iso = (t: number): string => new Date(t).toISOString();

type Message = Readonly<Record<string, unknown>>;
interface TestHass extends Hass {
  states: Record<string, HassEntity>;
  connected: boolean;
  /** Every websocket request so far. */
  requests: Message[];
  /** Requests held back (gated): release() answers one, fail() rejects it. */
  waiting: { release(): void; fail(e: unknown): void }[];
}

/**
 * Fake hass that counts websocket requests; `gated`: each answer waits for `hass.waiting[i].release()`. `states` are
 * added to the fake's. Updates in a test copy it ({...hass, connected: false}), as Home Assistant replaces the object.
 */
function makeHass({
  gated = false,
  states = {},
}: { gated?: boolean; states?: Record<string, HassEntity> } = {}): TestHass {
  const fake = createFakeHass();
  const hass: TestHass = { ...fake, states: { ...fake.states, ...states }, connected: true, requests: [], waiting: [] };
  hass.callWS = (msg) => {
    hass.requests.push(msg);
    if (!gated) return fake.callWS(msg);
    return new Promise((resolve, reject) => {
      hass.waiting.push({
        release: () => {
          fake.callWS(msg).then(resolve, reject);
        },
        fail: reject,
      });
    });
  };
  return hass;
}
const waiting = (hass: TestHass, i: number): { release(): void; fail(e: unknown): void } =>
  hass.waiting[i] ?? assert.fail(`no request ${i} waiting`);

/** The card's side: counts draws, keeps failures. */
interface TestView {
  draws: number;
  failures: unknown[];
  draw(): void;
  failed(e: unknown): void;
}
function makeView(): TestView {
  const view: TestView = {
    draws: 0,
    failures: [],
    draw: () => {
      view.draws += 1;
    },
    failed: (e) => {
      view.failures.push(e);
    },
  };
  return view;
}

// A 24 h window ending now, as a card without `span:` has it.
const OPTIONS: FeedOptions = { window: (t) => chartWindow({}, t), expressionEntities: [] };

const feeds: DataFeed[] = [];
/** A feed configured with `config`, then given `hass` (when there is one), then attached (unless `attach: false`). */
function feedOf(
  config: FeedConfig,
  { hass, attach = true, options }: { hass?: Hass; attach?: boolean; options?: Partial<FeedOptions> } = {},
): { feed: DataFeed; view: TestView } {
  const view = makeView();
  const feed = new DataFeed(view);
  feeds.push(feed);
  feed.configure(config, { ...OPTIONS, ...options });
  if (hass) feed.setHass(hass);
  if (attach) feed.attach();
  return { feed, view };
}

const T = 'sensor.living_room_temperature';
const A: FeedConfig = { data: { a: { history: T } } };
const B: FeedConfig = { data: { b: { history: 'sensor.bedroom_temperature' } } };

beforeEach(() => {
  now = T0;
  mock.method(Date, 'now', () => now);
});
afterEach(() => {
  for (const feed of feeds.splice(0)) feed.detach();
  intervals.clear();
  timeouts.length = 0;
  mock.restoreAll();
});

describe('data feed: fetches', () => {
  it('fetches on the first hass after configure, not on later hass updates', async () => {
    const { feed, view } = feedOf(A);
    await feed.refresh();
    assert.equal(feed._request, 0, 'no hass: nothing to ask');
    const hass = makeHass();
    feed.setHass(hass);
    await settled(feed);
    assert.equal(hass.requests.length, 1);
    assert.equal(view.draws, 1);
    assert.ok((feed.data?.['a']?.length ?? 0) > 1, 'rows of the history');
    assert.deepEqual(feed.window, chartWindow({}, T0));
    assert.equal(feed._fetchedAt, T0);
    feed.setHass({ ...hass });
    feed.setHass({ ...hass, states: { ...hass.states, 'sensor.other': { state: '1' } } });
    await flush();
    assert.equal(hass.requests.length, 1, 'no fetch on later hass updates');
    assert.deepEqual(view.failures, []);
  });

  it('takes a hass before the config: fetches on configure, and again on every configure', async () => {
    const hass = makeHass();
    const view = makeView();
    const feed = new DataFeed(view);
    feeds.push(feed);
    feed.setHass(hass);
    assert.equal(hass.requests.length, 0, 'no config yet');
    feed.configure(A, OPTIONS);
    await settled(feed);
    assert.deepEqual(Object.keys(feed.data ?? {}), ['a']);
    feed.configure(B, OPTIONS);
    assert.equal(feed.data, null, 'the rows of the previous config are dropped at once');
    assert.equal(feed.window, null);
    await settled(feed);
    assert.deepEqual(Object.keys(feed.data ?? {}), ['b']);
    assert.deepEqual(
      hass.requests.map((m) => m['entity_ids']),
      [[T], ['sensor.bedroom_temperature']],
    );
    assert.equal(view.draws, 2);
  });

  it('runs one fetch at a time: requests during a fetch make its answer stale, and one more fetch serves them', async () => {
    const hass = makeHass({ gated: true });
    const { feed, view } = feedOf(A, { hass });
    await until(() => hass.waiting.length === 1);
    const first = feed.refresh();
    const second = feed.refresh();
    assert.equal(first, second, 'both wait for the running fetch loop');
    assert.equal(feed._request, 3);
    await flush();
    assert.equal(hass.requests.length, 1, 'one fetch at a time');
    waiting(hass, 0).release();
    await until(() => hass.waiting.length === 2);
    assert.equal(view.draws, 0, 'the stale answer is not drawn');
    assert.equal(feed.data, null);
    waiting(hass, 1).release();
    await first;
    assert.equal(view.draws, 1);
    assert.equal(hass.requests.length, 2, 'the two requests are served by one fetch');
    assert.equal(feed._loading, null);
  });

  it('a configure during a fetch makes its answer stale: the rows of the old config are never drawn', async () => {
    const hass = makeHass({ gated: true });
    const { feed, view } = feedOf(A, { hass });
    await until(() => hass.waiting.length === 1);
    feed.configure(B, OPTIONS);
    await flush();
    assert.equal(hass.waiting.length, 1, 'one fetch at a time');
    waiting(hass, 0).release();
    await until(() => hass.waiting.length === 2);
    assert.equal(view.draws, 0);
    assert.equal(feed.data, null);
    waiting(hass, 1).release();
    await settled(feed);
    assert.deepEqual(Object.keys(feed.data ?? {}), ['b']);
    assert.equal(view.draws, 1);
  });

  it('a failed fetch calls view.failed and keeps the rows; fetchError stays until a fetch succeeds', async () => {
    const hass = makeHass({ gated: true });
    const { feed, view } = feedOf(A, { hass });
    await until(() => hass.waiting.length === 1);
    waiting(hass, 0).release();
    await settled(feed);
    const { data, window } = feed;
    now += 6e4;
    const error = { code: 'home_assistant_error', message: 'Recorder not ready' };
    const failing = feed.refresh();
    await until(() => hass.waiting.length === 2);
    waiting(hass, 1).fail(error);
    await failing;
    assert.deepEqual(view.failures, [error]);
    assert.equal(view.draws, 1, 'nothing drawn');
    assert.equal(feed.data, data, 'the previous rows stay');
    assert.equal(feed.window, window);
    assert.equal(feed.fetchError, error);
    assert.equal(feed._fetchedAt, T0, 'as old as before');
    now += 6e4;
    const next = feed.refresh();
    await until(() => hass.waiting.length === 3);
    waiting(hass, 2).release();
    await next;
    assert.equal(feed.fetchError, null);
    assert.equal(view.draws, 2);
    assert.notEqual(feed.data, data);
    assert.equal(feed._fetchedAt, T0 + 12e4);
  });

  it('a failed first fetch leaves no rows; a stale fetch that fails shows nothing; configure clears the error', async () => {
    const hass = makeHass({ gated: true });
    const { feed, view } = feedOf(A, { hass });
    await until(() => hass.waiting.length === 1);
    const error = new Error('Connection lost');
    waiting(hass, 0).fail(error);
    await settled(feed);
    assert.equal(feed.data, null);
    assert.equal(feed.fetchError, error);
    assert.deepEqual(view.failures, [error]);
    const refreshed = feed.refresh();
    await until(() => hass.waiting.length === 2);
    void feed.refresh();
    waiting(hass, 1).fail(new Error('stale'));
    await until(() => hass.waiting.length === 3);
    assert.deepEqual(view.failures, [error], 'the failure of a stale fetch is not shown');
    waiting(hass, 2).release();
    await refreshed;
    assert.equal(feed.fetchError, null);
    assert.equal(view.draws, 1);
    feed.configure(B, OPTIONS);
    await until(() => hass.waiting.length === 4);
    waiting(hass, 3).fail(error);
    await settled(feed);
    assert.equal(feed.fetchError, error);
    feed.configure(A, OPTIONS);
    assert.equal(feed.fetchError, null, 'a new config starts without the error');
  });
});

describe('data feed: refresh timer', () => {
  it('runs only while attached', async () => {
    const hass = makeHass();
    const { feed } = feedOf(A, { hass, attach: false });
    await settled(feed);
    assert.equal(feed._timer, null);
    assert.equal(intervals.size, 0, 'no timer while detached');
    feed.attach();
    assert.equal(timerOf(feed)?.ms, 3e5);
    feed.attach();
    assert.equal(intervals.size, 1, 'one timer, however often attached');
    feed.detach();
    assert.equal(feed._timer, null);
    assert.equal(intervals.size, 0);
    feed.attach();
    assert.equal(intervals.size, 1);
  });

  it('every 5 min by default, at least every 10 s; refresh: false has none; configure replaces it', () => {
    const interval = (refresh: FeedConfig['refresh']): number | null =>
      timerOf(feedOf({ ...A, refresh }, { hass: makeHass() }).feed)?.ms ?? null;
    assert.equal(interval(undefined), 3e5);
    assert.equal(interval('2min'), 12e4);
    assert.equal(interval('30s'), 3e4);
    assert.equal(interval('10s'), 1e4);
    assert.equal(interval('1s'), 1e4);
    assert.equal(interval('0s'), 1e4);
    assert.equal(interval('soon'), 3e5, 'a duration that does not parse: the default');
    assert.equal(
      interval('30d'),
      2 ** 31 - 1,
      'at most the longest timer delay (24.8 days), never one that fires at once',
    );
    assert.equal(interval(false), null);
    feeds.splice(0).forEach((f) => f.detach());
    assert.equal(intervals.size, 0);
    const { feed } = feedOf({ ...A, refresh: '30s' }, { hass: makeHass() });
    feed.configure({ ...A, refresh: '1min' }, OPTIONS);
    assert.deepEqual(
      [...intervals.values()].map((t) => t.ms),
      [6e4],
      'the timer of the new interval only',
    );
    feed.configure({ ...A, refresh: false }, OPTIONS);
    assert.equal(intervals.size, 0);
    assert.equal(feed._timer, null);
  });

  it('a tick fetches; ticks skip while a fetch runs (not making it stale) and while offline', async () => {
    const hass = makeHass({ gated: true });
    const { feed, view } = feedOf(A, { hass });
    await until(() => hass.waiting.length === 1);
    tick(feed);
    assert.equal(feed._request, 1, 'the running fetch is not made stale');
    waiting(hass, 0).release();
    await settled(feed);
    assert.equal(view.draws, 1);
    now += 3e5;
    tick(feed);
    await until(() => hass.waiting.length === 2);
    waiting(hass, 1).release();
    await settled(feed);
    assert.equal(view.draws, 2);
    assert.equal(feed._fetchedAt, T0 + 3e5);
    feed.setHass({ ...hass, connected: false });
    tick(feed);
    await flush();
    assert.equal(hass.requests.length, 2, 'no fetch while offline');
    assert.equal(feed._loading, null);
  });
});

describe('data feed: attach and reconnect', () => {
  it('reattachment fetches only when the rows are as old as the refresh interval, and not during a fetch', async () => {
    const hass = makeHass();
    const { feed } = feedOf({ ...A, refresh: '1min' }, { hass });
    await settled(feed);
    feed.detach();
    now += 59e3;
    feed.attach();
    assert.equal(feed._loading, null, 'fresh rows: no fetch');
    feed.detach();
    now += 1e3;
    feed.attach();
    await settled(feed);
    assert.equal(hass.requests.length, 2);
    assert.equal(feed._fetchedAt, T0 + 6e4);
    const gated = makeHass({ gated: true });
    const running = feedOf(A, { hass: gated, attach: false }).feed;
    await until(() => gated.waiting.length === 1);
    running.attach();
    assert.equal(running._request, 1, 'the running fetch draws when it settles');
  });

  it('refresh: false: reattachment fetches only rows never fetched', async () => {
    const hass = makeHass({ gated: true });
    const { feed } = feedOf({ ...A, refresh: false }, { hass, attach: false });
    await until(() => hass.waiting.length === 1);
    waiting(hass, 0).fail(new Error('Recorder not ready'));
    await settled(feed);
    feed.attach();
    await until(() => hass.waiting.length === 2);
    waiting(hass, 1).release();
    await settled(feed);
    feed.detach();
    now += 864e5;
    feed.attach();
    assert.equal(feed._loading, null, 'a day later, still no fetch');
    assert.equal(hass.requests.length, 2);
  });

  it('the connection coming back fetches while attached, and on reattachment while detached', async () => {
    const hass = makeHass();
    // No timer: every fetch here comes from a reconnect.
    const { feed, view } = feedOf({ ...A, refresh: false }, { hass });
    await settled(feed);
    feed.setHass({ ...hass, connected: false });
    await flush();
    assert.equal(hass.requests.length, 1, 'nothing while offline');
    feed.setHass({ ...hass, connected: true });
    await settled(feed);
    assert.equal(hass.requests.length, 2);
    assert.equal(view.draws, 2);
    feed.setHass({ ...hass, connected: true });
    await flush();
    assert.equal(hass.requests.length, 2, 'only a change from offline fetches');
    feed.detach();
    feed.setHass({ ...hass, connected: false });
    feed.setHass({ ...hass, connected: true });
    await flush();
    assert.equal(hass.requests.length, 2, 'no fetch while detached');
    assert.equal(feed._fetchedAt, 0, 'the rows count as old');
    feed.attach();
    await settled(feed);
    assert.equal(hass.requests.length, 3);
    assert.equal(view.draws, 3);
  });
});

describe('data feed: rebuilds without a query', () => {
  /** A price sensor with an item per hour from 12 h ago (in the window). */
  const prices = (values: readonly number[]): HassEntity => ({
    state: String(values[0]),
    attributes: { prices: values.map((value, k) => ({ start: iso(T0 - 12 * H + k * H), value })) },
  });
  const temperature = (state: string, at: number): HassEntity => ({
    state,
    attributes: { unit_of_measurement: '°C' },
    last_changed: iso(at),
    last_updated: iso(at),
  });
  const LIVE: FeedConfig = {
    data: {
      p: {
        list: 'sensor.price',
        attribute: 'prices',
        fields: { t: 'start', v: 'value' },
        filter: "d.v <= Number(hass.states['input_number.limit'].state)",
      },
      a: { history: T },
      s: { state: 'sensor.goal' },
      yesterday: { history: 'sensor.bedroom_temperature', offset: '-1d' },
    },
  };
  const STATES: Record<string, HassEntity> = {
    'sensor.price': prices([1, 2]),
    'sensor.goal': { state: '410', attributes: {} },
    'input_number.limit': { state: '9', attributes: {} },
  };
  const values = (feed: DataFeed, key = 'p'): unknown[] => (feed.data?.[key] ?? []).map((r) => r['v']);
  const tail = (feed: DataFeed, key: string, n: number): [number, unknown][] =>
    (feed.data?.[key] ?? []).slice(-n).map((r) => [Number(r['t']), r['v']]);

  /** A fetched feed over `config` whose hass changes like Home Assistant's: a new states object, the changed entities replaced. */
  async function liveFeed(config: FeedConfig = LIVE) {
    const hass = makeHass({ states: STATES });
    let states = hass.states;
    const { feed, view } = feedOf(config, {
      hass: { ...hass, states },
      options: { expressionEntities: ['input_number.limit'] },
    });
    await settled(feed);
    const set = (changes: Record<string, HassEntity>): void => {
      states = { ...states, ...changes };
      feed.setHass({ ...hass, states });
    };
    return { feed, view, hass, set, requests: hass.requests.length };
  }

  it('a list entity change rebuilds at most once per 30 s; the changes until then join that rebuild', async () => {
    const { feed, view, hass, set, requests } = await liveFeed();
    assert.deepEqual(values(feed), [1, 2]);
    set({ 'sensor.price': prices([1, 2, 3]) });
    set({ 'sensor.price': prices([1, 2, 3, 4]) });
    assert.deepEqual(
      timeouts.map((t) => t.ms),
      [30e3],
      'one rebuild, 30 s after the fetch built the rows',
    );
    now += 30e3;
    fireTimeouts();
    assert.deepEqual(values(feed), [1, 2, 3, 4], 'the latest list');
    assert.equal(view.draws, 2);
    assert.equal(feed._builtAt, T0 + 30e3);
    // 30 s after the last build: at once.
    now += 30e3;
    set({ 'sensor.price': prices([5]) });
    await flush();
    assert.deepEqual(values(feed), [5]);
    assert.equal(view.draws, 3);
    // Entities no live dataset reads: an offset history and one no dataset reads.
    set({ 'sensor.bedroom_temperature': temperature('25', now), 'sensor.other': { state: '1' } });
    await flush();
    assert.equal(timeouts.length, 0);
    assert.equal(view.draws, 3);
    assert.equal(hass.requests.length, requests, 'no query');
  });

  it('a history, state or expression entity change rebuilds at most once per 10 s', async () => {
    const cases: [string, HassEntity, (feed: DataFeed) => void][] = [
      [
        T,
        temperature('30.5', T0 + 1e3),
        (feed) => {
          assert.deepEqual(
            tail(feed, 'a', 2),
            [
              [T0 + 1e3, 30.5],
              [T0 + 10e3, 30.5],
            ],
            'the new state, held until now',
          );
          assert.equal(feed.window?.now, T0 + 10e3, 'the window moved on to now');
          assert.equal(feed._liveStates.length, 0);
        },
      ],
      ['sensor.goal', { state: '425', attributes: {} }, (feed) => assert.deepEqual(values(feed, 's'), [425])],
      ['input_number.limit', { state: '1', attributes: {} }, (feed) => assert.deepEqual(values(feed), [1])],
    ];
    for (const [entity, state, check] of cases) {
      now = T0;
      const { feed, view, hass, set, requests } = await liveFeed();
      set({ [entity]: state });
      assert.deepEqual(
        timeouts.map((t) => t.ms),
        [10e3],
        entity,
      );
      assert.equal(view.draws, 1);
      now += 10e3;
      fireTimeouts();
      check(feed);
      assert.equal(view.draws, 2, entity);
      assert.equal(hass.requests.length, requests, `${entity}: no query`);
    }
  });

  it('keeps the new states of a history entity until the rebuild, which appends them all', async () => {
    const { feed, set } = await liveFeed();
    set({ [T]: temperature('30.5', T0 + 1e3) });
    set({ [T]: temperature('31', T0 + 2e3) });
    assert.equal(feed._liveStates.length, 2);
    assert.equal(timeouts.length, 1);
    now += 10e3;
    fireTimeouts();
    assert.deepEqual(tail(feed, 'a', 3), [
      [T0 + 1e3, 30.5],
      [T0 + 2e3, 31],
      [T0 + 10e3, 31],
    ]);
    assert.equal(feed._liveStates.length, 0);
  });

  it('a history change brings a pending list rebuild forward; a later list change joins it', async () => {
    const { feed, set } = await liveFeed();
    set({ 'sensor.price': prices([1, 2, 3]) });
    assert.deepEqual(
      timeouts.map((t) => t.ms),
      [30e3],
    );
    now += 5e3;
    set({ [T]: temperature('30.5', now) });
    assert.deepEqual(
      timeouts.map((t) => t.ms),
      [5e3],
      'one rebuild, 10 s after the last build',
    );
    set({ 'sensor.price': prices([1, 2, 3, 4]) });
    assert.deepEqual(
      timeouts.map((t) => t.ms),
      [5e3],
      'not put off to 30 s',
    );
    now += 5e3;
    fireTimeouts();
    assert.deepEqual(values(feed), [1, 2, 3, 4]);
    assert.deepEqual(tail(feed, 'a', 2), [
      [T0 + 5e3, 30.5],
      [T0 + 10e3, 30.5],
    ]);
  });

  it('a rebuild due during a fetch that fails runs when it settles; one due during a fetch that succeeds is its own', async () => {
    const hass = makeHass({ gated: true, states: STATES });
    let states = hass.states;
    const { feed, view } = feedOf(
      { data: { p: LIVE.data?.['p'] ?? {}, a: { history: T } } },
      { hass: { ...hass, states } },
    );
    const answer = async (fail?: unknown): Promise<void> => {
      await until(() => hass.waiting.length > 0);
      for (const w of hass.waiting.splice(0))
        if (fail) w.fail(fail);
        else w.release();
    };
    const change = async (list: readonly number[]): Promise<void> => {
      states = { ...states, 'sensor.price': prices(list) };
      feed.setHass({ ...hass, states });
      await flush();
    };
    await answer();
    await settled(feed);
    assert.deepEqual(values(feed), [1, 2]);
    now += 6e4;
    const failing = feed.refresh();
    await until(() => hass.waiting.length > 0);
    await change([1, 2, 3]);
    assert.equal(view.draws, 1, 'the rebuild came due during the fetch and was left to it');
    await answer(new Error('Recorder not ready'));
    await failing;
    assert.deepEqual(values(feed), [1, 2, 3], 'built after the failed fetch');
    assert.equal(view.draws, 2);
    now += 6e4;
    const ok = feed.refresh();
    await until(() => hass.waiting.length > 0);
    await change([4]);
    await answer();
    await ok;
    assert.deepEqual(values(feed), [4]);
    assert.equal(view.draws, 3, 'the fetch built the change: no rebuild after it');
  });

  it('a fetch that settles cancels the pending rebuild: it built the change', async () => {
    const { feed, view, set } = await liveFeed();
    set({ 'sensor.price': prices([1, 2, 3]) });
    assert.equal(timeouts.length, 1);
    await feed.refresh();
    assert.equal(timeouts.length, 0);
    assert.deepEqual(values(feed), [1, 2, 3]);
    assert.equal(view.draws, 2);
  });

  it('live: false: entity changes keep no states and rebuild nothing; the next fetch has them', async () => {
    const { feed, view, set } = await liveFeed({ ...LIVE, live: false });
    set({
      'sensor.price': prices([1, 2, 3, 4]),
      [T]: temperature('30.5', T0 + 1e3),
      'sensor.goal': { state: '425', attributes: {} },
      'input_number.limit': { state: '3', attributes: {} },
    });
    await flush();
    assert.equal(timeouts.length, 0);
    assert.equal(feed._liveStates.length, 0);
    assert.equal(view.draws, 1);
    assert.deepEqual(values(feed), [1, 2]);
    await feed.refresh();
    assert.deepEqual(values(feed), [1, 2, 3]);
    assert.deepEqual(values(feed, 's'), [425]);
    assert.equal(view.draws, 2);
  });
});

describe('data feed: items', () => {
  const BILLS: FeedConfig = { data: { bills: { list: 'sensor.bills', attribute: 'bills', fields: { t: 'issued' } } } };
  const bills = (...items: [string, string][]): HassEntity => ({
    state: String(items.length),
    attributes: { bills: items.map(([issued, number]) => ({ issued, number })) },
  });
  const numbers = (feed: DataFeed): unknown[] => (feed.data?.['bills'] ?? []).map((r) => r['number']);

  it("items: 'all' keeps list items outside the window, in rebuilds too; the default only those in it", async () => {
    const hass = makeHass({ states: { 'sensor.bills': bills(['2019-03-15', 'A/1'], [iso(T0 - H), 'A/2']) } });
    const all = feedOf(BILLS, { hass, options: { items: 'all' } }).feed;
    const windowed = feedOf(BILLS, { hass }).feed;
    await settled(all);
    await settled(windowed);
    assert.deepEqual(numbers(all), ['A/1', 'A/2']);
    assert.deepEqual(numbers(windowed), ['A/2']);
    all.setHass({
      ...hass,
      states: {
        ...hass.states,
        'sensor.bills': bills(['2019-03-15', 'A/1'], [iso(T0 - H), 'A/2'], ['2020-01-10', 'A/3']),
      },
    });
    now += 30e3;
    fireTimeouts();
    assert.deepEqual(numbers(all), ['A/1', 'A/2', 'A/3']);
    assert.equal(hass.requests.length, 0, 'lists need no query');
  });
});
