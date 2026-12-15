// The Home Assistant card element: lifecycle only. Data comes from the shared DataFeed (fetches, refreshes and
// rebuilds without a query, see core/ui/data-feed.ts), the chart from ChartBuilder; the header, styles and theme live
// next to this file.
//
// - setConfig rebuilds the DOM (destroying the previous chart host), compiles the header and configures the feed,
//   which drops the previous rows and fetches again; the feed draws through _render and fails through _showError.
// - The chart host (mountChart: document listeners, a ResizeObserver) and the timer live only while the element
//   is attached; the fetched rows are kept, so reattaching mounts the chart again without a fetch.
// - A failed refresh keeps the last chart and shows a small badge; the full error view is for "no chart yet".
// - Accessibility: the chart is named by the card name and described in words (ChartBuilder.description) on every
//   draw, so on every refresh and rebuild but never on hover. The table button in the corner switches the chart
//   area to the table view of the same build and back (a second press, or Escape in the table); a draw while the
//   table is open redraws the table. The chart host stays mounted, hidden, while the table is shown.
// - Interactions (interactions.ts) live with the chart host. The zoom window, the series hidden from the legend and
//   the sync group's membership are the card's: zoom and hidden series survive refreshes, live updates and
//   reattachment (not setConfig); the zoom follows a window that moved on (followWindow). A zoom gesture redraws once
//   per animation frame, without describing the chart again. A card in a sync group joins it when it mounts its
//   chart and leaves when it destroys it.
// - `range:` (core/domain/range.ts): the card joins its range group while attached (and leaves when detached or
//   configured again). _config is the config as set with the group's selection applied: a new selection fetches at
//   once, in the chart on screen (no new DOM); the zoom starts over, hidden series stay. With `range.options` the
//   card shows the group's buttons in a row under the header.
//
// Members starting with "_" are internal; the lifecycle tests read some of them.

import { type ChartHost, type ChartKey, type ChartPoint, mountChart } from '@tanstack/charts';
import type { LiveState, Recorded } from '../../core/application/load-datasets.ts';
import { createFormatter } from '../../core/adapters/format.ts';
import { type Hass, homeAssistantEntities } from '../../core/adapters/home-assistant.ts';
import { ChartBuilder, type ChartView } from '../adapters/tanstack/chart-builder.ts';
import { stepCursorHost, syncBinding } from '../adapters/tanstack/cursor.ts';
import { textsFor } from '../adapters/texts.ts';
import {
  type CardConfig,
  descriptionOption,
  expressionEntities,
  interactionOptions,
  type Interactions,
  parseCardConfig,
  tableOption,
} from '../domain/config.ts';
import { ownValue } from '../../core/domain/objects.ts';
import { applyRange, parseRange, type RangeOption, type RangeSpec, sameRange } from '../../core/domain/range.ts';
import type { Datasets } from '../../core/domain/rows.ts';
import { stubCandidates } from '../../core/domain/stub-entities.ts';
import { type ChartWindow, chartWindow } from '../../core/domain/time.ts';
import { chartStub } from '../domain/stub.ts';
import { followWindow, sameWindow, zoomedWindow, type ZoomWindow } from '../domain/zoom.ts';
import { CARD_TAG, CSS_PREFIX, EDITOR_TAG } from '../names.ts';
import { DataFeed } from '../../core/ui/data-feed.ts';
import { errorText } from '../../core/ui/error-text.ts';
import type { ZoomFrame } from './gestures.ts';
import { fireAction } from '../../core/ui/actions.ts';
import { Header } from '../../core/ui/header.ts';
import { joinRange, type RangeMembership } from '../../core/ui/range.ts';
import { RangePicker } from '../../core/ui/range-picker.ts';
import { ChartInteractions, type InteractionsCard } from './interactions.ts';
import { TEMPLATE } from './styles.ts';
import { joinSync, type SyncMembership } from './sync.ts';
import { TableView } from './table-view.ts';
import { themeFromCss } from './theme.ts';

const DEFAULT_HEIGHT = 180;
// The table view is at least this high (a sparkline's 72 px would show two rows), else as high as the chart.
const MIN_TABLE_HEIGHT = 150;

export class ChartGrammarCard extends HTMLElement {
  /** Custom marks by name, read on every draw (index.ts points it at window.chartGrammarCard.marks). */
  static customMarks: () => Readonly<Record<string, unknown>> = () => ({});

  /** The config drawn: the one set (_ownConfig) with the range group's selection applied. */
  _config: CardConfig | null = null;
  /** The config as set. */
  _ownConfig: CardConfig | null = null;
  /** `range:` of the config; null without one. */
  _rangeSpec: RangeSpec | null = null;
  /** The card in its range group, while attached. */
  _rangeGroup: RangeMembership | null = null;
  _rangePicker: RangePicker | null = null;
  /** The group's selection the feed fetches for; null: the card's own span. */
  _rangeShown: RangeOption | null = null;
  _hass: Hass | null = null;
  _header: Header | null = null;
  /** Fetches, refreshes and rebuilds the rows: they are drawn by _render, failures shown by _showError. */
  readonly _feed = new DataFeed({ draw: () => this._drawRows(), failed: (e) => this._showError(e) });
  _host: ChartHost | null = null;
  /** The build of the chart on screen: the table view reads its series. */
  _builder: ChartBuilder | null = null;
  _tableView: TableView | null = null;
  /** The table view is shown in place of the chart. */
  _tableOpen = false;
  _attached = false;
  _themeKey: string | undefined = undefined;
  /** The x zoom window (interactions.zoom); null: the whole window. */
  _zoom: ZoomWindow | null = null;
  /** The x extent of the last draw, which the zoom window lies in. */
  _zoomExtent: ZoomWindow | null = null;
  /** The first draw of a config shows `scales.x.viewport` as written; the card's zoom starts from what it shows. */
  _zoomAdopted = false;
  /** A zoom gesture's redraw waiting for the next animation frame. */
  _zoomPending = false;
  /** Series hidden from the legend (legend.toggle), by value. */
  _hidden = new Set<string>();
  _sync: SyncMembership | null = null;
  _interactions: ChartInteractions | null = null;
  /** The chart's description of the last full draw (a zoom redraw keeps it). */
  _description = '';
  /** The sync cursor's host extension: one per card, as TanStack requires (cursor.ts). */
  readonly _cursorHost = stepCursorHost(() => this._zoom);

  // The card picker passes hass and the dashboard's entities (those not on it yet first): the stub draws one of them.
  static getStubConfig(hass?: Hass, entities?: unknown, entitiesFallback?: unknown): CardConfig {
    const states = hass?.states ?? {};
    return chartStub(states, stubCandidates(states, entities, entitiesFallback));
  }

  // Home Assistant's card dialog shows this form; it throws for a config it cannot show, and the dialog keeps the code
  // editor (ui/editor.ts).
  static getConfigElement(): HTMLElement {
    return document.createElement(EDITOR_TAG);
  }

  setConfig(raw: unknown): void {
    const config = parseCardConfig(raw);
    this._leaveRange();
    this._ownConfig = config;
    this._rangeSpec = parseRange(config.range);
    this._forgetZoom();
    this._hidden = new Set();
    this._build(config);
    this._header?.render(this._hass);
    if (this._attached) this._joinRange();
    // Rows of the previous config may not fit this one (other dataset names): the feed drops them.
    this._configureFeed(this._rangeGroup?.selection() ?? null);
  }

  // The zoom of a new config or range: the first draw shows `scales.x.viewport` as written.
  _forgetZoom(): void {
    this._zoom = null;
    this._zoomExtent = null;
    this._zoomAdopted = false;
  }

  // The feed fetches the config with the range group's `selection` applied (null: the card's own span).
  _configureFeed(selection: RangeOption | null): void {
    const own = this._ownConfig;
    if (!own) return;
    const config = applyRange(own, selection);
    this._config = config;
    this._rangeShown = selection;
    this._rangePicker?.show(selection);
    this._feed.configure(config, {
      window: (now) => chartWindow(config, now),
      expressionEntities: expressionEntities(config),
    });
  }

  // The group's selection now: a new one is fetched at once and drawn in the chart on screen.
  _rangeChanged(selection: RangeOption | null): void {
    if (sameRange(selection, this._rangeShown)) {
      this._rangePicker?.show(selection);
      return;
    }
    this._forgetZoom();
    this._configureFeed(selection);
  }

  // The config's range group, while attached: it tells the selection after every card of the view has joined.
  _joinRange(): void {
    const spec = this._rangeSpec;
    if (!spec || this._rangeGroup) return;
    this._rangeGroup = joinRange(spec.group, { options: spec.options, changed: (s) => this._rangeChanged(s) });
  }

  _leaveRange(): void {
    this._rangeGroup?.leave();
    this._rangeGroup = null;
  }

  set hass(hass: Hass) {
    this._hass = hass;
    this._feed.setHass(hass);
    if (!this._config) return;
    this._header?.render(hass);
    this._rangePicker?.name(textsFor(hass.locale?.language).timeRange);
    // Theme switch (or dark mode): colors come from CSS variables, so draw again. Checked when the frame runs:
    // a setConfig in between drops the chart and its rows, and the next fetch draws with the new theme anyway.
    const themeKey = `${hass.themes?.theme}|${hass.themes?.darkMode}|${hass.selectedTheme?.theme}`;
    if (this._themeKey !== undefined && themeKey !== this._themeKey) {
      requestAnimationFrame(() => {
        if (this._host) this._render();
      });
    }
    this._themeKey = themeKey;
  }

  getCardSize(): number {
    return Math.ceil(((this._config && this._config.height) || DEFAULT_HEIGHT) / 50) + 1;
  }

  getGridOptions(): { columns: string } {
    return { columns: 'full' };
  }

  connectedCallback(): void {
    this._attached = true;
    this._joinRange();
    if (this._config && this._hass && !this._host && this._feed.data) this._render();
    this._feed.attach();
  }

  disconnectedCallback(): void {
    this._attached = false;
    this._leaveRange();
    this._feed.detach();
    this._destroyHost();
  }

  // The feed's state, read by _render and the lifecycle tests.
  get _data(): Datasets | null {
    return this._feed.data;
  }
  get _range(): ChartWindow | null {
    return this._feed.window;
  }
  get _recorded(): Recorded | null {
    return this._feed._recorded;
  }
  get _liveStates(): LiveState[] {
    return this._feed._liveStates;
  }
  get _loading(): Promise<void> | null {
    return this._feed._loading;
  }
  get _timer(): ReturnType<typeof setInterval> | null {
    return this._feed._timer;
  }
  _refresh(): Promise<void> {
    return this._feed.refresh();
  }

  _destroyHost(): void {
    const host = this._host;
    this._host = null;
    this._interactions?.destroy();
    this._interactions = null;
    if (host) host.destroy();
    this._sync?.leave();
    this._sync = null;
  }

  _part(selector: string): HTMLElement {
    const node = this.shadowRoot?.querySelector<HTMLElement>(selector);
    if (!node) throw new Error(`${CARD_TAG}: no ${selector} in the card`);
    return node;
  }

  _build(c: CardConfig): void {
    const root = this.shadowRoot || this.attachShadow({ mode: 'open' });
    this._destroyHost();
    this._builder = null;
    root.innerHTML = TEMPLATE;
    this._part('.header').hidden = !c.name && !c.icon;
    this._part('.name').textContent = c.name || '';
    this._part('ha-icon').setAttribute('icon', c.icon || '');
    this._part('.icon').style.display = c.icon ? '' : 'none';
    if (c.icon_color) this.style.setProperty(`${CSS_PREFIX}-icon-color`, c.icon_color);
    else this.style.removeProperty(`${CSS_PREFIX}-icon-color`);
    // Header nodes are made once per config; render only sets their text.
    this._header = new Header(c.header, this._part('.states'), {
      datasets: c.data,
      act: (config, kind) => fireAction(this, config, kind),
    });
    this._rangePicker = new RangePicker(this._part('.range'), this._rangeSpec?.options ?? [], (option) =>
      this._rangeGroup?.pick(option),
    );
    this._rangePicker.name(textsFor(this._hass?.locale?.language).timeRange);
    this._buildTable(c);
  }

  // The corner and the table view of a new shadow DOM: the button shows once a chart is drawn (it needs a build).
  _buildTable(c: CardConfig): void {
    const header = Boolean(c.name || c.icon);
    const buttons = Number(tableOption(c)) + Number(interactionOptions(c).zoom);
    this._part('.header').className = `header${buttons ? ' with-actions' : ''}${buttons > 1 ? ' two' : ''}`;
    this._part('.actions').className = `actions${header ? '' : ' overlay'}`;
    // Without a header the range buttons are the top row, beside the corner's buttons.
    this._part('.range').className =
      `range${!header && buttons ? ' with-actions' : ''}${!header && buttons > 1 ? ' two' : ''}`;
    const box = this._part('.table');
    box.className = `table${header ? '' : ' overlay'}`;
    const toggle = this._part('.table-toggle');
    toggle.setAttribute('aria-pressed', 'false');
    toggle.addEventListener('click', () => this._showTable(!this._tableOpen));
    // Escape in the table (or on the pressed button) brings the chart back, with the focus on the button.
    const escape = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || !this._tableOpen) return;
      e.stopPropagation();
      this._showTable(false);
      toggle.focus();
    };
    toggle.addEventListener('keydown', escape);
    box.addEventListener('keydown', escape);
    this._tableView = new TableView(box);
    this._tableOpen = false;
    this._part('.zoom-reset').addEventListener('click', () => this._resetZoom());
  }

  // The table view in place of the chart, or the chart again; only over a drawn chart.
  _showTable(open: boolean): void {
    if (open && !this._builder) return;
    this._tableOpen = open;
    this._part('.table-toggle').setAttribute('aria-pressed', String(open));
    this._part('.chart').hidden = open;
    this._part('.table').hidden = !open;
    if (open) this._drawTable();
    else this._tableView?.clear();
  }

  // The table of the chart's build: a `definition` from the points of its scene.
  _drawTable(): void {
    const c = this._config;
    const builder = this._builder;
    if (!c || !builder || !this._tableView) return;
    this._part('.table').style.height = `${Math.max(c.height || DEFAULT_HEIGHT, MIN_TABLE_HEIGHT)}px`;
    try {
      const points = c.definition ? (this._host?.getScene()?.points ?? []) : [];
      this._tableView.render(builder.table(points), textsFor(this._hass?.locale?.language).empty);
    } catch (e) {
      console.error(CARD_TAG, e);
      this._setBadge(e);
    }
  }

  // Draws the kept rows; a detached card only keeps them (mounting would register document listeners).
  // `zoomed`: a zoom redraw, which keeps the description of the last full draw.
  // New rows: the header's dataset items, then the chart (with the config the feed fetched).
  _drawRows(): void {
    this._header?.show(this._feed.data, this._config?.data, this._feed.window?.now ?? Date.now());
    this._render();
  }

  _render(zoomed = false): void {
    const c = this._config;
    if (!this._attached || !this._data || !this._range || !c || !this.shadowRoot) return;
    const box = this._part('.chart');
    try {
      const fmt = createFormatter(this._hass?.locale);
      const interactions = interactionOptions(c);
      if (interactions.sync && !this._sync) this._sync = joinSync(interactions.sync, box);
      const view: ChartView = {
        ...(interactions.zoom && this._zoomAdopted ? { zoom: this._zoom } : {}),
        hidden: this._hidden,
        onLegendToggle: (value, visible) => this._toggleSeries(value, visible),
        onLegendIsolate: (value, domain) => this._isolateSeries(value, domain),
        cursor: this._sync ? syncBinding(this._cursorHost, this._sync.controller, interactions.pin) : null,
      };
      const builder = new ChartBuilder({
        config: c,
        data: this._data,
        range: this._range,
        hass: this._hass,
        entities: homeAssistantEntities(this._hass),
        fmt,
        theme: themeFromCss(this),
        customMarks: ChartGrammarCard.customMarks(),
        view,
      });
      const definition = builder.build();
      const texts = textsFor(fmt.language);
      const described = descriptionOption(c);
      if (!zoomed) {
        const auto =
          described.kind === 'auto' ? `${builder.description()}${interactions.zoom ? ` ${texts.zoomKeys}` : ''}` : '';
        this._description = described.kind === 'text' ? described.text : auto;
      }
      const ariaDescription = this._description;
      const options = {
        definition,
        height: c.height || DEFAULT_HEIGHT,
        initialWidth: box.clientWidth || 600,
        ariaLabel: c.name || texts.chart,
        ...(ariaDescription ? { ariaDescription } : {}),
        onFocusChange: (point: ChartPoint | null) => this._interactions?.focused(point),
      };
      box.className = this._chartClass(c, interactions);
      if (this._host) this._host.update(options);
      else {
        box.replaceChildren();
        this._host = mountChart(box, options);
        this._interactions = new ChartInteractions(this._interactionsCard(box, interactions));
      }
      this._builder = builder;
      const toggle = this._part('.table-toggle');
      toggle.hidden = !tableOption(c);
      toggle.setAttribute('aria-label', texts.table);
      toggle.title = texts.table;
      if (this._tableOpen && !zoomed) this._drawTable();
      this._setBadge(this._feed.fetchError ?? this._feed.forecastError);
      this._afterDraw(c, interactions, texts.resetZoom);
    } catch (e) {
      this._showError(e);
    }
  }

  _chartClass(c: CardConfig, interactions: Interactions): string {
    const zoom = interactions.zoom
      ? ` zoomable${this._zoom ? ' zoomed' : ''}${interactions.brush ? ' brushable' : ''}`
      : '';
    return `chart${c.guides === false ? ' edge' : ''}${zoom}`;
  }

  // After a draw: the zoom starts from the viewport the first draw showed, and follows a window that moved on; the
  // reset button shows while zoomed. A changed window draws once more.
  _afterDraw(c: CardConfig, interactions: Interactions, resetText: string): void {
    const reset = this._part('.zoom-reset');
    reset.setAttribute('aria-label', resetText);
    reset.title = resetText;
    if (interactions.zoom) {
      const frame = this._zoomFrame();
      let next: ZoomWindow | null = null;
      if (frame) {
        if (!this._zoomAdopted) this._zoom = zoomedWindow(frame.window, frame.extent);
        next =
          this._zoom && this._zoomExtent
            ? followWindow(this._zoom, this._zoomExtent, frame.extent)
            : zoomedWindow(this._zoom, frame.extent);
      }
      this._zoomAdopted = true;
      this._zoomExtent = frame?.extent ?? null;
      const changed = !sameWindow(next, this._zoom);
      this._zoom = next;
      if (changed) {
        this._render(true);
        return;
      }
    }
    this._part('.chart').className = this._chartClass(c, interactions);
    reset.hidden = !interactions.zoom || !this._zoom;
  }

  /** The plot and its zoom in the chart on screen; null without a continuous x axis. */
  _zoomFrame(): ZoomFrame | null {
    const scene = this._host?.getScene();
    const x = scene?.scales['x'];
    if (!scene || !x || !x.invert) return null;
    const ends = (values: readonly unknown[]): ZoomWindow | null => {
      const [a, b] = values.map((v) => (v instanceof Date ? v.getTime() : typeof v === 'number' ? v : Number.NaN));
      if (a === undefined || b === undefined || !Number.isFinite(a) || !Number.isFinite(b) || a === b) return null;
      return [Math.min(a, b), Math.max(a, b)];
    };
    const extent = ends(x.viewport?.contentDomain ?? x.domain);
    if (!extent) return null;
    const { chart } = scene;
    return {
      plotX: chart.x,
      plotY: chart.y,
      plotWidth: chart.width,
      plotHeight: chart.height,
      extent,
      window: (x.viewport && ends(x.viewport.domain)) || extent,
    };
  }

  // A gesture's window: drawn on the next animation frame (one draw per frame however many events come).
  _setZoom(w: ZoomWindow | null): void {
    this._zoom = w && this._zoomExtent ? zoomedWindow(w, this._zoomExtent) : null;
    if (this._zoomPending) return;
    this._zoomPending = true;
    requestAnimationFrame(() => {
      this._zoomPending = false;
      if (this._host) this._render(true);
    });
  }

  // The reset button: the whole window, and the keyboard focus on the chart (the button hides).
  _resetZoom(): void {
    this._setZoom(null);
    const svg = Array.from(this._part('.chart').children).find((n) => n.tagName.toLowerCase() === 'svg') as
      | HTMLElement
      | undefined;
    svg?.focus();
  }

  // A legend button: the series hidden or shown, drawn again at once.
  _toggleSeries(value: ChartKey, visible: boolean): void {
    if (visible) this._hidden.delete(String(value));
    else this._hidden.add(String(value));
    this._render();
  }

  // `value` alone; when it already is, every series again.
  _isolateSeries(value: ChartKey, domain: readonly ChartKey[]): void {
    const keys = domain.map(String);
    const shown = String(value);
    const alone = keys.every((k) => (k === shown) !== this._hidden.has(k));
    this._hidden = new Set(alone ? [] : keys.filter((k) => k !== shown));
    this._render();
  }

  // Home Assistant's more-info dialog, as its own cards open it.
  _moreInfo(entityId: string): void {
    this.dispatchEvent(new CustomEvent('hass-more-info', { bubbles: true, composed: true, detail: { entityId } }));
  }

  _interactionsCard(box: HTMLElement, options: Interactions): InteractionsCard {
    return {
      box,
      options,
      host: () => this._host,
      frame: () => (options.zoom ? this._zoomFrame() : null),
      setZoom: (w) => this._setZoom(w),
      cursor: () => this._sync?.controller ?? null,
      entityOf: (point) => this._builder?.entityOf(point) ?? null,
      known: (entity) => ownValue(this._hass?.states, entity) !== undefined,
      moreInfo: (entity) => this._moreInfo(entity),
      action: (action, entity) => fireAction(this, { ...(entity ? { entity } : {}), tap_action: action }, 'tap'),
    };
  }

  _setBadge(e: unknown): void {
    const badge = this._part('.badge');
    badge.hidden = !e;
    badge.textContent = e ? `⚠ ${errorText(e)}` : '';
    badge.title = e ? `${CARD_TAG}: ${errorText(e)}` : '';
  }

  // With a chart on screen the error is a badge over it (a transient failure such as a Home Assistant restart
  // or "Recorder not ready" must not wipe a working chart); without one it replaces the chart area.
  _showError(e: unknown): void {
    console.error(CARD_TAG, e);
    if (this._host) {
      this._setBadge(e);
      return;
    }
    this._setBadge(null);
    if (this._tableOpen) this._showTable(false);
    const box = this._part('.chart');
    box.className = 'chart error';
    box.textContent = `${CARD_TAG}: ${errorText(e)}`;
  }
}
