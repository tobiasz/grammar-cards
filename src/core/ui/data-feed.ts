// The data of a card over time: what to fetch and when, the rows built from the answers and the rebuilds without a
// query. The card draws (FeedView.draw) and shows failures (FeedView.failed); everything else is here.
//
// - The card calls configure on every setConfig (the rows of the previous config are dropped), setHass on every
//   hass, attach and detach from its connected and disconnected callbacks.
// - Data is fetched on the first hass, on every configure, on the refresh timer, when the websocket connection
//   comes back and on reattachment when the data is older than the refresh interval. One fetch runs at a time:
//   a request made while a fetch runs makes that fetch's result stale, and the fetch runs again afterwards.
// - Lists, current states, forecasts and live history change without a fetch. The recorder's answers of the last
//   fetch are kept, so the rows are rebuilt from them, without a query: at once on every forecast; when an entity of
//   a `history:` (without an offset) or `state:` dataset, or one that an expression reads, changes in hass.states,
//   at most once per LIVE_REBUILD_INTERVAL, and for a `list:` entity once per LIST_REBUILD_INTERVAL (changes in
//   between are coalesced). Every new state of a history entity is kept until the rebuild (or a fetch that settles
//   after it) appends it to the kept history (advanceRecorded), which moves the window on to now. `live: false`
//   turns these entity rebuilds off.
// - Forecast subscriptions (one per entity and type) run while the card is attached and the connection is up: they
//   follow configure, end on detach and start again on reattachment and when the connection comes back.
// - The timer runs only while the card is attached; the rows are kept, so a reattached card draws them at once.
//
// Members starting with "_" are internal; the cards' lifecycle tests read some of them through the card.

import { ForecastFeed } from '../application/forecasts.ts';
import {
  advanceRecorded,
  buildDatasets,
  fetchRecorded,
  type LiveState,
  type Recorded,
} from '../application/load-datasets.ts';
import { createFormatter } from '../adapters/format.ts';
import {
  type Hass,
  homeAssistantEntities,
  homeAssistantForecasts,
  homeAssistantHistory,
} from '../adapters/home-assistant.ts';
import { tanstackTransforms } from '../adapters/tanstack/transforms.ts';
import {
  type DatasetsConfig,
  type ForecastKey,
  forecastKeys,
  listEntities,
  liveHistory,
  stateEntities,
} from '../domain/datasets.ts';
import { ownValue } from '../domain/objects.ts';
import type { Datasets } from '../domain/rows.ts';
import { type ChartWindow, type Duration, parseDuration } from '../domain/time.ts';
import { errorText } from './error-text.ts';

const DEFAULT_REFRESH = 5 * 6e4;
// `refresh: 0s` must not turn into setInterval(…, 0) against Home Assistant.
const MIN_REFRESH = 10e3;
// Timers take at most 2^31 - 1 ms (24.8 days); a longer delay fires at once, again and again. `refresh: 30d`
// ("almost never") refreshes every 24.8 days instead.
const MAX_REFRESH = 2 ** 31 - 1;
// Rebuilds after a list entity changed: at most one per 30 s (a sensor may update its attributes often).
const LIST_REBUILD_INTERVAL = 30e3;
// Rebuilds after a history or state entity changed: at most one per 10 s (a power sensor may change every second).
const LIVE_REBUILD_INTERVAL = 10e3;

/** The options of a card's config the feed reads. */
export interface FeedConfig {
  data?: DatasetsConfig;
  /** Data refresh interval; false: only on load and reconnect. */
  refresh?: Duration | false;
  /** false: entity changes do not rebuild the rows (they wait for a refresh). */
  live?: boolean;
}

/** What the card adds to its config. */
export interface FeedOptions {
  /** The window at `now` (default: now), e.g. chartWindow over the config. */
  window(now?: number): ChartWindow;
  /** Entities that the config's expressions read by name: a change rebuilds the rows. */
  expressionEntities: readonly string[];
  /** `all`: every item of a list, not only those in the window (a table); default `window`. */
  items?: 'window' | 'all';
}

/** The card's side. */
export interface FeedView {
  /** New rows (a fetch or a rebuild): draw them, if the card is attached. */
  draw(): void;
  /** A failed fetch, rebuild or forecast subscription; the last rows stay. */
  failed(e: unknown): void;
}

export class DataFeed {
  /** Rows of the last successful fetch (or rebuild), and its window. */
  data: Datasets | null = null;
  window: ChartWindow | null = null;
  /** The failure of the last fetch, until one succeeds. */
  fetchError: unknown = null;
  /** The failure of a forecast subscription, shown until the next one arrives. */
  forecastError: unknown = null;

  readonly #view: FeedView;
  #config: FeedConfig | null = null;
  #options: FeedOptions | null = null;
  #hass: Hass | null = null;
  #attached = false;
  /** The recorder's answers of the last successful fetch, which rebuilds start from. */
  _recorded: Recorded | null = null;
  _fetchedAt = 0;
  readonly _forecasts = new ForecastFeed(
    () => this.#forecastArrived(),
    (e, key) => this.#forecastFailed(e, key),
  );
  /** Entities of `list:` datasets: a change of one rebuilds the rows (LIST_REBUILD_INTERVAL). */
  #listEntities: readonly string[] = [];
  /** Entities of `state:` datasets and of history datasets without an offset (LIVE_REBUILD_INTERVAL). */
  #stateEntities: readonly string[] = [];
  /** Entities that expressions read by name, `hass.states['…']` (LIVE_REBUILD_INTERVAL). */
  #expressionEntities: readonly string[] = [];
  #historyEntities: readonly string[] = [];
  /** New states of history entities since the last rebuild, oldest first. */
  _liveStates: LiveState[] = [];
  _rebuildTimer: ReturnType<typeof setTimeout> | null = null;
  /** When the pending rebuild runs. */
  _rebuildAt = 0;
  /** When rows were last built (fetch or rebuild). */
  _builtAt = 0;
  /** A rebuild came due while a fetch ran: left to the fetch, it runs after a fetch that failed. */
  #rebuildDue = false;
  /** Data requests so far; a fetch whose number is not the latest is stale. */
  _request = 0;
  /** The running fetch loop, until the latest request is served. */
  _loading: Promise<void> | null = null;
  _timer: ReturnType<typeof setInterval> | null = null;

  constructor(view: FeedView) {
    this.#view = view;
  }

  /** A new config: the previous rows are dropped and the data fetched again (once there is a hass). */
  configure(config: FeedConfig, options: FeedOptions): void {
    this.#config = config;
    this.#options = options;
    this.data = null;
    this.window = null;
    this._recorded = null;
    this._fetchedAt = 0;
    this.fetchError = null;
    this.forecastError = null;
    const live = config.live !== false;
    this.#listEntities = live ? listEntities(config.data) : [];
    this.#stateEntities = live ? stateEntities(config.data) : [];
    this.#expressionEntities = live ? options.expressionEntities : [];
    this.#historyEntities = live ? [...liveHistory(config.data).keys()] : [];
    this._liveStates = [];
    // The interval may have changed with the config.
    this.#stopTimer();
    this.#startTimer();
    this.#syncForecasts();
    void this.refresh();
  }

  /** Every hass: the first one fetches, a connection that came back fetches again, entity changes rebuild. */
  setHass(hass: Hass): void {
    const previous = this.#hass;
    this.#hass = hass;
    if (!this.#config) return;
    if (!previous) {
      this.#syncForecasts();
      void this.refresh();
    } else if (previous.connected === false && hass.connected !== false) this.#reconnected();
    else this.#entitiesChanged(previous, hass);
  }

  /** The card is attached: the timer and forecasts run, and data older than the refresh interval is fetched. */
  attach(): void {
    this.#attached = true;
    this.#startTimer();
    this.#syncForecasts();
    if (!this.#config || !this.#hass) return;
    // A running fetch draws when it settles; otherwise fetch when the kept rows are older than the interval.
    if (!this._loading && this.#stale()) void this.refresh();
  }

  /** The card is detached: no timer, no forecast subscriptions; the rows stay. */
  detach(): void {
    this.#attached = false;
    this.#stopTimer();
    this._forecasts.close();
  }

  /** Asks for fresh data; resolves when the latest request has been served. */
  refresh(): Promise<void> {
    if (!this.#hass || !this.#config) return Promise.resolve();
    this._request += 1;
    if (!this._loading) {
      this._loading = this.#fetchLatest().finally(() => {
        this._loading = null;
        // A fetch that failed built nothing: the list, state or forecast that changed while it ran is built now.
        if (this.#rebuildDue) this.#rebuild();
      });
    }
    return this._loading;
  }

  // Refresh interval in ms, or null for `refresh: false` (no timer).
  #interval(): number | null {
    const r = this.#config?.refresh;
    if (r === false) return null;
    return Math.min(MAX_REFRESH, Math.max(MIN_REFRESH, parseDuration(r, DEFAULT_REFRESH)));
  }

  #stale(): boolean {
    const interval = this.#interval();
    return !this._fetchedAt || (interval !== null && Date.now() - this._fetchedAt >= interval);
  }

  #startTimer(): void {
    if (this._timer || !this.#attached || !this.#config) return;
    const interval = this.#interval();
    if (interval === null) return;
    this._timer = setInterval(() => {
      // Skip while offline (the reconnect refreshes) and while a fetch runs: a tick must not make a slow fetch
      // stale, or a fetch longer than the interval would never get drawn.
      if (this.#hass?.connected !== false && !this._loading) void this.refresh();
    }, interval);
  }

  #stopTimer(): void {
    if (this._timer !== null) clearInterval(this._timer);
    this._timer = null;
  }

  // The websocket is back (Home Assistant restart, network): the data may have gaps or a failed refresh, and the
  // forecast subscriptions ended with the old connection.
  #reconnected(): void {
    this._forecasts.close();
    this.#syncForecasts();
    if (this.#attached) void this.refresh();
    else this._fetchedAt = 0;
  }

  // One subscription per forecast the config needs, while attached and connected.
  #syncForecasts(): void {
    const hass = this.#hass;
    if (!this.#attached || !this.#config || !hass || hass.connected === false) return;
    this._forecasts.sync(homeAssistantForecasts(hass), forecastKeys(this.#config.data));
  }

  #forecastArrived(): void {
    this.forecastError = null;
    this.#rebuild();
  }

  #forecastFailed(e: unknown, { entity, type }: ForecastKey): void {
    this.forecastError = new Error(`${entity}, ${type} forecast: ${errorText(e)}`);
    this.#view.failed(this.forecastError);
  }

  // Home Assistant replaces the state object of an entity that changed: keep the new states of history entities and
  // schedule a rebuild for them, for state entities, for entities that expressions read and for list entities.
  #entitiesChanged(previous: Hass, hass: Hass): void {
    const changed = (e: string): boolean => ownValue(previous.states, e) !== ownValue(hass.states, e);
    const history = this.#historyEntities.filter(changed);
    // Without kept answers and without a fetch running, the next fetch has these states anyway.
    if (history.length && (this._recorded || this._loading)) {
      const entities = homeAssistantEntities(hass);
      for (const entity of history) {
        const st = entities.state(entity);
        if (st)
          this._liveStates.push({
            entity,
            state: {
              time: Number.isFinite(st.lastUpdated) ? st.lastUpdated : Date.now(),
              state: st.state,
              attributes: st.attributes,
            },
          });
      }
    }
    if (history.length || this.#stateEntities.some(changed) || this.#expressionEntities.some(changed))
      this.#scheduleRebuild(LIVE_REBUILD_INTERVAL);
    else if (this.#listEntities.some(changed)) this.#scheduleRebuild(LIST_REBUILD_INTERVAL);
  }

  // Rebuild from the kept answers, at once unless the last build is less than `interval` ago; later changes until
  // then join the pending rebuild, which a change with a shorter interval brings forward.
  #scheduleRebuild(interval: number): void {
    const at = Math.max(Date.now(), this._builtAt + interval);
    if (this._rebuildTimer !== null) {
      if (this._rebuildAt <= at) return;
      clearTimeout(this._rebuildTimer);
    }
    this._rebuildAt = at;
    this._rebuildTimer = setTimeout(() => {
      this._rebuildTimer = null;
      this.#rebuild();
    }, at - Date.now());
  }

  // Rows again from the last fetch's answers and the current lists, states and forecasts, without a query; with
  // live updates, the answers moved on to the window at now with the new history states. Not while a fetch runs:
  // it builds from them when it settles, and should it fail, the rebuild runs after it (refresh).
  #rebuild(): void {
    const config = this.#config;
    if (!config || !this._recorded) return;
    if (this._loading) {
      this.#rebuildDue = true;
      return;
    }
    this.#rebuildDue = false;
    try {
      if (config.live !== false) {
        this._recorded = this.#advance(config, this._recorded);
        this.window = this._recorded.window;
      }
      this.data = this.#build(config, this._recorded);
      this.#view.draw();
    } catch (e) {
      this.#view.failed(e);
    }
  }

  // The answers moved on to the window at now (or at the newest state seen, should Home Assistant's clock be
  // ahead), with the history states seen since appended.
  #advance(config: FeedConfig, recorded: Recorded): Recorded {
    const states = this._liveStates.splice(0);
    const now = states.reduce((t, s) => Math.max(t, s.state.time), Date.now());
    return advanceRecorded(config.data, recorded, this.#windowAt(now), states);
  }

  #windowAt(now?: number): ChartWindow {
    if (!this.#options) throw new Error('the feed has no config');
    return this.#options.window(now);
  }

  #cancelRebuild(): void {
    if (this._rebuildTimer !== null) clearTimeout(this._rebuildTimer);
    this._rebuildTimer = null;
  }

  #build(config: FeedConfig, recorded: Recorded): Datasets {
    this._builtAt = Date.now();
    return buildDatasets(config.data, recorded, {
      hass: this.#hass,
      entities: homeAssistantEntities(this.#hass),
      labels: createFormatter(this.#hass?.locale),
      transforms: tanstackTransforms,
      forecasts: this._forecasts.latest,
      ...(this.#options?.items ? { items: this.#options.items } : {}),
    });
  }

  async #fetchLatest(): Promise<void> {
    let id;
    do {
      id = this._request;
      await this.#load(id);
    } while (id !== this._request);
  }

  async #load(id: number): Promise<void> {
    const config = this.#config;
    const hass = this.#hass;
    if (!config || !hass) return;
    try {
      let recorded = await fetchRecorded(config.data, this.#windowAt(), homeAssistantHistory(hass));
      if (id !== this._request) return; // superseded (configure, reconnect): #fetchLatest runs again
      // History states seen while the query ran: the ones newer than its answer are appended.
      if (this._liveStates.length) recorded = this.#advance(config, recorded);
      // Built now, with the lists, states and forecasts as they are after the query: a pending rebuild has nothing
      // left to do.
      const data = this.#build(config, recorded);
      this.#cancelRebuild();
      this.#rebuildDue = false;
      this._recorded = recorded;
      this.window = recorded.window;
      this.data = data;
      this._fetchedAt = Date.now();
      this.fetchError = null;
      this.#view.draw();
    } catch (e) {
      if (id !== this._request) return;
      this.fetchError = e;
      if (!this._recorded) this._liveStates = [];
      this.#view.failed(e);
    }
  }
}
