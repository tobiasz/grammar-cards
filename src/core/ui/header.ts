// Header states above the chart: live values of entities, and values of the card's datasets (`data:`) with their
// change against another one (`vs:`), each with its unit and name. Items are compiled once per config and their
// nodes made once: a hass update only sets text, and only when an entity item's state object changed; dataset items
// change with the rows (show). Items with an entity, or with actions, are buttons: Home Assistant runs their actions
// (ui/actions.ts), the more-info dialog of the entity when a tap has none.

import type { Hass, HassEntity } from '../adapters/home-assistant.ts';
import { createFormatter, type Formatter } from '../adapters/format.ts';
import { type ActionTarget, doesSomething, type PressKind } from '../domain/actions.ts';
import type { DatasetsConfig } from '../domain/datasets.ts';
import {
  datasetEntity,
  headerActions,
  headerChange,
  type HeaderItemConfig,
  headerItemProblem,
  headerValues,
} from '../domain/header.ts';
import { compileHeaderTransform } from '../domain/expression.ts';
import { ownValue } from '../domain/objects.ts';
import type { Datasets } from '../domain/rows.ts';
import { errorText } from './error-text.ts';
import { Press } from '../adapters/press.ts';

/** A header item with its `transform` compiled; a broken item carries its problem instead. */
interface HeaderItem {
  config: HeaderItemConfig;
  problem: string | null;
  transform: ((v: number, hass: unknown) => unknown) | null;
  /** The entity its actions and its unit and name come from, if any. */
  entity: string | undefined;
  actions: ActionTarget;
}

function compileItem(raw: unknown, datasets: DatasetsConfig | undefined): HeaderItem {
  const config: HeaderItemConfig = raw && typeof raw === 'object' ? { ...raw } : {};
  const problem = headerItemProblem(config, datasets);
  const actions = problem ? {} : headerActions(config, datasets);
  const item: HeaderItem = { config, problem, transform: null, entity: actions.entity, actions };
  if (!problem && config.transform != null) {
    try {
      item.transform = compileHeaderTransform(config.transform);
    } catch (e) {
      item.problem = errorText(e);
    }
  }
  return item;
}

interface ItemNodes {
  item: HTMLElement;
  value: HTMLElement;
  unit: HTMLElement;
  delta: HTMLElement;
  label: HTMLElement;
}

export interface HeaderOptions {
  /** The card's datasets (`data:`), for dataset items. */
  datasets?: DatasetsConfig | undefined;
  /** Hands an item's action to Home Assistant. */
  act?: (config: ActionTarget, kind: PressKind) => void;
}

/** The presses an item answers: a tap opens its entity unless its tap_action is `none`; holds only when set. */
function pressesOf(item: HeaderItem): { tap: boolean; hold: boolean; doubleTap: boolean } {
  const { tap_action: tap, hold_action: hold, double_tap_action: doubleTap } = item.actions;
  return {
    tap: tap === undefined ? Boolean(item.entity) : doesSomething(tap),
    hold: doesSomething(hold),
    doubleTap: doesSomething(doubleTap),
  };
}

export class Header {
  readonly #items: HeaderItem[];
  readonly #nodes: ItemNodes[];
  // What the header last showed: states and locale are replaced, never changed, by Home Assistant.
  #seen: { locale: unknown; states: (HassEntity | undefined)[] } | null = null;
  #hass: Hass | null = null;
  #rows: { data: Datasets; datasets: DatasetsConfig | undefined; now: number } | null = null;

  /** The items of `header:` with their nodes in `box` (hidden without items). */
  constructor(items: unknown, box: HTMLElement, options: HeaderOptions = {}) {
    this.#items = (Array.isArray(items) ? items : []).map((raw) => compileItem(raw, options.datasets));
    this.#nodes = this.#items.map((h) => {
      const item = document.createElement('div');
      const value = document.createElement('b');
      const unit = document.createElement('i');
      const delta = document.createElement('small');
      const label = document.createElement('span');
      item.append(value, unit, delta, label);
      box.append(item);
      const presses = pressesOf(h);
      if (options.act && (presses.tap || presses.hold || presses.doubleTap)) {
        const act = options.act;
        item.setAttribute('role', 'button');
        item.setAttribute('tabindex', '0');
        item.dataset['action'] = '';
        new Press(item, { hold: presses.hold, doubleTap: presses.doubleTap, keys: true }, (kind) => {
          if (kind !== 'tap' || presses.tap) act(h.actions, kind);
        });
      }
      return { item, value, unit, delta, label };
    });
    box.style.display = this.#items.length ? '' : 'none';
  }

  /**
   * Shows the states of `hass`; nothing happens unless a header entity's state object (or the locale) changed.
   * A transform reading other entities through `hass` updates with its own entity.
   */
  render(hass: Hass | null): void {
    if (!hass || !this.#items.length) return;
    this.#hass = hass;
    const states = this.#items.map((h) => (h.entity ? ownValue(hass.states, h.entity) : undefined));
    const seen = this.#seen;
    if (seen && seen.locale === hass.locale && states.every((st, k) => st === seen.states[k])) return;
    const localeChanged = seen?.locale !== hass.locale;
    this.#seen = { locale: hass.locale, states };
    const fmt = createFormatter(hass.locale);
    this.#items.forEach((h, k) => {
      const nodes = this.#nodes[k];
      if (!nodes) return;
      if (h.config.data === undefined) showEntityItem(nodes, h, states[k], hass, fmt);
      else if (localeChanged || !this.#rows) this.#showDataItem(nodes, h, states[k], fmt);
    });
  }

  /** Shows the dataset items with the card's rows (`datasets`: the config they were fetched with). */
  show(data: Datasets | null, datasets: DatasetsConfig | undefined, now: number): void {
    if (!data || !this.#items.some((h) => h.config.data !== undefined)) return;
    this.#rows = { data, datasets, now };
    const hass = this.#hass;
    const fmt = createFormatter(hass?.locale);
    this.#items.forEach((h, k) => {
      const nodes = this.#nodes[k];
      const st = h.entity && hass ? ownValue(hass.states, h.entity) : undefined;
      if (nodes && h.config.data !== undefined) this.#showDataItem(nodes, h, st, fmt);
    });
  }

  #showDataItem(nodes: ItemNodes, h: HeaderItem, st: HassEntity | undefined, fmt: Formatter): void {
    const { config } = h;
    const rows = this.#rows;
    let problem = h.problem;
    let value: number | null = null;
    let base: number | null = null;
    if (!problem && rows) {
      try {
        ({ value, base } = headerValues(config, rows.data, rows.datasets, rows.now));
        value = transformed(h, value, this.#hass);
        base = transformed(h, base, this.#hass);
      } catch (e) {
        problem = `transform: ${errorText(e)}`;
      }
    }
    const unit = config.unit ?? unitOf(st) ?? '';
    showValue(nodes, value ?? Number.NaN, unit, config.precision ?? 1, fmt);
    showChange(nodes.delta, config, value, base, unit, fmt);
    const entity = datasetEntity(rows?.datasets, config.data, config.value);
    const name = config.name || friendlyName(st) || entity || config.data || '';
    showLabel(nodes, name, problem);
  }
}

function transformed(h: HeaderItem, v: number | null, hass: Hass | null): number | null {
  if (v === null || !h.transform) return v;
  const out = Number(h.transform(v, hass));
  return Number.isFinite(out) ? out : null;
}

function showEntityItem(nodes: ItemNodes, h: HeaderItem, st: HassEntity | undefined, hass: Hass, fmt: Formatter): void {
  const { config } = h;
  let v: unknown = Number.NaN;
  let problem = h.problem;
  if (!problem && st) {
    try {
      const parsed = parseFloat(String(config.attribute ? ownValue(st.attributes, config.attribute) : st.state));
      v = h.transform && Number.isFinite(parsed) ? h.transform(parsed, hass) : parsed;
    } catch (e) {
      problem = `transform: ${errorText(e)}`;
    }
  }
  const unit = config.unit ?? (config.attribute ? undefined : unitOf(st)) ?? '';
  showValue(nodes, v, unit, config.precision ?? 1, fmt);
  nodes.delta.hidden = true;
  showLabel(nodes, config.name || friendlyName(st) || config.entity || '', problem);
}

function showValue(nodes: ItemNodes, v: unknown, unit: string, precision: number, fmt: Formatter): void {
  nodes.value.textContent = fmt.number(v, precision);
  nodes.unit.textContent = unit;
  // No gap where Home Assistant writes no space: "21°", "45%".
  nodes.unit.className = unit && !fmt.unitSpace(unit) ? 'tight' : '';
}

function showLabel(nodes: ItemNodes, name: string, problem: string | null): void {
  nodes.label.textContent = problem ? [name, problem].filter(Boolean).join(': ') : name;
  nodes.item.className = problem ? 'state failed' : 'state';
}

const signed = (v: number, text: string): string => `${v < 0 ? '−' : v > 0 ? '+' : ''}${text}`;

// The change against `vs`: an arrow and the signed change ("▼ −12,9%"), colored when `better` says which way is good.
function showChange(
  delta: HTMLElement,
  config: HeaderItemConfig,
  value: number | null,
  base: number | null,
  unit: string,
  fmt: Formatter,
): void {
  if (config.vs === undefined || value === null || base === null) {
    delta.hidden = config.vs === undefined;
    delta.textContent = config.vs === undefined ? '' : '–';
    delta.className = 'delta';
    return;
  }
  const { difference, percent } = headerChange(value, base);
  const precision = config.precision ?? 1;
  const diffText = signed(difference, fmt.withUnit(fmt.number(Math.abs(difference), precision), unit));
  const percentText = percent === null ? null : signed(percent, fmt.withUnit(fmt.number(Math.abs(percent), 1), '%'));
  const mode = config.delta ?? 'percent';
  const text =
    percentText === null || mode === 'difference'
      ? diffText
      : mode === 'both'
        ? `${diffText} (${percentText})`
        : percentText;
  const arrow = difference > 0 ? '▲' : difference < 0 ? '▼' : '';
  const good = config.better === undefined || difference === 0 ? null : difference < 0 === (config.better === 'lower');
  delta.hidden = false;
  delta.className = `delta${good === null ? '' : good ? ' good' : ' bad'}`;
  const mark = document.createElement('span');
  mark.setAttribute('aria-hidden', 'true');
  mark.textContent = arrow ? `${arrow} ` : '';
  delta.replaceChildren(mark);
  delta.append(text);
}

function unitOf(st: HassEntity | undefined): string | undefined {
  const unit = ownValue(st?.attributes, 'unit_of_measurement');
  return unit == null ? undefined : String(unit);
}

function friendlyName(st: HassEntity | undefined): string | undefined {
  const name = ownValue(st?.attributes, 'friendly_name');
  return name ? String(name) : undefined;
}
