// The Home Assistant card element: lifecycle only. Data comes from the shared DataFeed (fetches, refreshes and
// rebuilds without a query, see core/ui/data-feed.ts), every list item included (`items: 'all'`: a table shows the
// whole list, `span` only limits history and statistics); the table from tableModel; header, styles and the table's
// DOM live next to this file.
//
// - setConfig parses the config (a bad one throws: Home Assistant shows its error card), rebuilds the DOM, compiles
//   the header and configures the feed, which drops the previous rows and fetches again; the feed draws through
//   _render and fails through _showError.
// - The user's sort (a header click) and open or closed groups are the card's: they survive refreshes and live
//   updates, not setConfig.
// - `hide_below` compares the card's width, measured by a ResizeObserver while the card is attached; a width that
//   hides or shows a column draws again, on the next animation frame (one draw per frame, never inside the
//   observer's callback: a draw there changes the size it reports, which the browser reports as a loop). Until the
//   card has a width (laid out when attached, or measured), every column shows.
// - Every draw keeps the keyboard focus on the button that had it (a live update while the user tabs through the
//   headers), or puts it on the one just clicked.
// - `range:` (core/domain/range.ts): the card joins its range group while attached (and leaves when detached or
//   configured again). The feed fetches the config with the group's selection applied: a new selection fetches at
//   once, into the table on screen (no new DOM); the user's sort and open or closed groups stay. With
//   `range.options` the card shows the group's buttons in a row under the header.
// - A failed refresh keeps the last table and shows a small badge; the full error view is for "no table yet". A cell
//   that cannot be written (see adapters/table-model.ts) reads "⚠", its error in the badge.
//
// Members starting with "_" are internal; the lifecycle tests read some of them.

import { createFormatter } from '../../core/adapters/format.ts';
import type { Hass } from '../../core/adapters/home-assistant.ts';
import { applyRange, type RangeOption, sameRange } from '../../core/domain/range.ts';
import { stubCandidates } from '../../core/domain/stub-entities.ts';
import { chartWindow } from '../../core/domain/time.ts';
import { DataFeed } from '../../core/ui/data-feed.ts';
import { errorText } from '../../core/ui/error-text.ts';
import { fireAction } from '../../core/ui/actions.ts';
import { Header } from '../../core/ui/header.ts';
import { joinRange, type RangeMembership } from '../../core/ui/range.ts';
import { RangePicker } from '../../core/ui/range-picker.ts';
import { nextSort, type ModelColumn, type ModelGroup, type TableModel, tableModel } from '../adapters/table-model.ts';
import { textsFor } from '../adapters/texts.ts';
import { hiddenColumns } from '../domain/cells.ts';
import { tableStub } from '../domain/stub.ts';
import {
  type CardConfig,
  expressionEntities,
  parseTableConfig,
  type SortKey,
  type TableSpec,
} from '../domain/config.ts';
import { CARD_TAG, CSS_PREFIX } from '../names.ts';
import { TEMPLATE } from './styles.ts';
import { FOCUS_KEY, renderTable } from './table-view.ts';

// Rows of about this height (px) for getCardSize, which counts in units of 50 px.
const ROW_HEIGHT = 33;

export class TableGrammarCard extends HTMLElement {
  _spec: TableSpec | null = null;
  /** The config the feed fetches: the spec's, with the range group's selection applied. */
  _fetched: CardConfig | null = null;
  _hass: Hass | null = null;
  _header: Header | null = null;
  /** Fetches, refreshes and rebuilds the rows: they are drawn by _render, failures shown by _showError. */
  readonly _feed = new DataFeed({ draw: () => this._drawRows(), failed: (e) => this._showError(e) });
  /** The table on screen, or null (none yet, or the error view). */
  _model: TableModel | null = null;
  /** The sort the user chose, or null: the config's. */
  _sorting: SortKey[] | null = null;
  /** Groups the user opened (true) or closed (false). */
  _toggled = new Map<string, boolean>();
  /** The card's width (px), or null before the first measurement. */
  _width: number | null = null;
  _resize: ResizeObserver | null = null;
  /** A width the observer reported waits for the next animation frame. */
  _resizePending = false;
  /** The button to focus in the next drawn table ("sort:id", "group:id"): the one clicked. */
  _focus: string | null = null;
  _attached = false;
  /** The card in its range group, while attached. */
  _rangeGroup: RangeMembership | null = null;
  _rangePicker: RangePicker | null = null;
  /** The group's selection the feed fetches for; null: the card's own span. */
  _rangeShown: RangeOption | null = null;

  // The card picker passes hass and the dashboard's entities (those not on it yet first): the stub reads one of them.
  static getStubConfig(hass?: Hass, entities?: unknown, entitiesFallback?: unknown): CardConfig {
    const states = hass?.states ?? {};
    const labels = textsFor(hass?.locale?.language).stub;
    return tableStub(states, stubCandidates(states, entities, entitiesFallback), labels);
  }

  setConfig(raw: unknown): void {
    const spec = parseTableConfig(raw);
    this._leaveRange();
    this._spec = spec;
    this._sorting = null;
    this._toggled = new Map();
    this._build(spec.config);
    this._header?.render(this._hass);
    if (this._attached) this._joinRange();
    // Rows of the previous config may not fit this one (other dataset names): the feed drops them.
    this._configureFeed(this._rangeGroup?.selection() ?? null);
  }

  // The feed fetches the config with the range group's `selection` applied (null: the card's own span).
  _configureFeed(selection: RangeOption | null): void {
    const spec = this._spec;
    if (!spec) return;
    const config = applyRange(spec.config, selection);
    this._fetched = config;
    this._rangeShown = selection;
    this._rangePicker?.show(selection);
    this._feed.configure(config, {
      window: (now) => chartWindow(config, now),
      expressionEntities: expressionEntities(config),
      items: 'all',
    });
  }

  // The group's selection now: a new one is fetched at once and drawn into the table on screen.
  _rangeChanged(selection: RangeOption | null): void {
    if (sameRange(selection, this._rangeShown)) this._rangePicker?.show(selection);
    else this._configureFeed(selection);
  }

  // The config's range group, while attached: it tells the selection after every card of the view has joined.
  _joinRange(): void {
    const range = this._spec?.range;
    if (!range || this._rangeGroup) return;
    this._rangeGroup = joinRange(range.group, { options: range.options, changed: (s) => this._rangeChanged(s) });
  }

  _leaveRange(): void {
    this._rangeGroup?.leave();
    this._rangeGroup = null;
  }

  set hass(hass: Hass) {
    const previous = this._hass;
    this._hass = hass;
    this._feed.setHass(hass);
    if (!this._spec) return;
    this._header?.render(hass);
    this._rangePicker?.name(textsFor(hass.locale?.language).timeRange);
    // The user's language or number format changed: write the table again (new rows draw on their own).
    if (previous && previous.locale !== hass.locale && this._model) this._render();
  }

  getCardSize(): number {
    const header = this._spec && (this._spec.config.name || this._spec.config.icon) ? 1 : 0;
    const m = this._model;
    const rows = m
      ? (m.groups ? m.groups.reduce((n, g) => n + 1 + g.rows.length, 0) : m.rows.length) + (m.footer ? 1 : 0)
      : 3;
    return header + Math.max(1, Math.ceil(((rows + 1) * ROW_HEIGHT) / 50));
  }

  getGridOptions(): { columns: string } {
    return { columns: 'full' };
  }

  connectedCallback(): void {
    this._attached = true;
    this._joinRange();
    // The width now, if the card is laid out already. A table drawn before the card was attached (the rows came
    // first) is drawn again when it shows other columns than this width does; the observer's first call reports the
    // same width and would change nothing.
    if (this.clientWidth > 0) this._resized(this.clientWidth);
    this._observe();
    this._feed.attach();
  }

  disconnectedCallback(): void {
    this._attached = false;
    this._leaveRange();
    this._feed.detach();
    this._resize?.disconnect();
    this._resize = null;
  }

  // The width is kept at once (a draw in between uses it); the table is drawn again on the next frame.
  _observe(): void {
    if (this._resize || typeof ResizeObserver !== 'function') return;
    this._resize = new ResizeObserver((entries) => {
      const width = entries[entries.length - 1]?.contentRect.width;
      if (width === undefined) return;
      this._width = width > 0 ? width : null;
      if (this._resizePending) return;
      this._resizePending = true;
      requestAnimationFrame(() => {
        this._resizePending = false;
        this._fitColumns();
      });
    });
    this._resize.observe(this);
  }

  /** A new card width, at once: drawn again when the table on screen hides other columns than this width does. */
  _resized(width: number): void {
    this._width = width > 0 ? width : null;
    this._fitColumns();
  }

  // Draws again when the table on screen hides other columns than the card's width does.
  _fitColumns(): void {
    const spec = this._spec;
    const model = this._model;
    if (!spec || !model) return;
    const drawn = new Set(model.columns.filter((c) => c.hidden).map((c) => c.id));
    const wanted = hiddenColumns(spec.columns, this._width);
    if (wanted.size !== drawn.size || [...wanted].some((id) => !drawn.has(id))) this._render();
  }

  _part(selector: string): HTMLElement {
    const node = this.shadowRoot?.querySelector<HTMLElement>(selector);
    if (!node) throw new Error(`${CARD_TAG}: no ${selector} in the card`);
    return node;
  }

  _build(c: CardConfig): void {
    const root = this.shadowRoot || this.attachShadow({ mode: 'open' });
    this._model = null;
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
    this._rangePicker = new RangePicker(this._part('.range'), this._spec?.range?.options ?? [], (option) =>
      this._rangeGroup?.pick(option),
    );
    this._rangePicker.name(textsFor(this._hass?.locale?.language).timeRange);
  }

  // Draws the kept rows of the shown dataset (detached too: the table is plain DOM, ready when attached).
  // New rows: the header's dataset items, then the table (with the config the feed fetched).
  _drawRows(): void {
    this._header?.show(this._feed.data, this._fetched?.data, this._feed.window?.now ?? Date.now());
    this._render();
  }

  _render(): void {
    const spec = this._spec;
    const data = this._feed.data;
    if (!spec || !data || !this.shadowRoot) return;
    const box = this._part('.table');
    try {
      const fmt = createFormatter(this._hass?.locale);
      const model = tableModel({
        spec,
        rows: data[spec.dataset] ?? [],
        fmt,
        hass: this._hass,
        range: this._feed.window,
        sorting: this._sorting,
        toggled: this._toggled,
        hidden: hiddenColumns(spec.columns, this._width),
        now: Date.now(),
      });
      box.className = 'table';
      // The button clicked, else the one that has the focus now (it is replaced with the whole table).
      const focus = this._focus ?? this.shadowRoot.activeElement?.getAttribute(FOCUS_KEY) ?? null;
      renderTable(
        box,
        model,
        { sort: (c) => this._sort(c), toggle: (g) => this._toggle(g) },
        spec.config.name || '',
        focus,
      );
      this._focus = null;
      this._model = model;
      if (model.problem) console.error(CARD_TAG, model.problem);
      this._setBadge(this._feed.fetchError ?? this._feed.forecastError ?? model.problem);
    } catch (e) {
      this._focus = null;
      this._showError(e);
    }
  }

  // A header click: that column's sort (or the other direction), drawn at once.
  _sort(column: ModelColumn): void {
    if (!this._spec) return;
    this._sorting = nextSort(this._sorting ?? this._spec.sort, column);
    this._focus = `sort:${column.id}`;
    this._render();
  }

  // A group heading's click: the group opens or closes, drawn at once.
  _toggle(group: ModelGroup): void {
    this._toggled.set(group.id, !group.expanded);
    this._focus = `group:${group.id}`;
    this._render();
  }

  _setBadge(e: unknown): void {
    const badge = this._part('.badge');
    badge.hidden = !e;
    badge.textContent = e ? `⚠ ${errorText(e)}` : '';
    badge.title = e ? `${CARD_TAG}: ${errorText(e)}` : '';
  }

  // With a table on screen the error is a badge over it (a transient failure such as a Home Assistant restart must
  // not wipe a working table); without one it replaces the table.
  _showError(e: unknown): void {
    console.error(CARD_TAG, e);
    if (!this.shadowRoot) return;
    if (this._model) {
      this._setBadge(e);
      return;
    }
    this._setBadge(null);
    const box = this._part('.table');
    box.className = 'table error';
    box.textContent = `${CARD_TAG}: ${errorText(e)}`;
  }
}
