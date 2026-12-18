// The card's visual editor in Home Assistant's card dialog (`getConfigElement`): the quick-start form of
// domain/quick-form.ts, drawn with Home Assistant's own form elements. Home Assistant shows the preview, the code
// editor and the switch between them; this element only turns the form into a config and back.
//
// - setConfig reads the config into the form; a config the form cannot show completely throws, and Home Assistant
//   keeps the code editor with the reasons ("The visual editor is not supported…"). The config this element sent
//   comes back through setConfig: the form stays as it is (no jump of the fields being edited).
// - A change fires `config-changed` with the whole config: `type` and the options the form leaves alone first, as
//   written, then what the form writes.
// - The entity rows are Home Assistant entity pickers (`ha-selector`), a color swatch and a remove button; an empty
//   picker under them adds an entity. Picking meters only (energy, gas, water) turns the chart to bars of the amount
//   used per period from statistics (guessFromEntities). The rest is one `ha-form` per section, whose fields follow
//   the choices (statistics: period and value, bars and pies the value only, their period following the span;
//   history: the resample of a line). A pie offers the state now as a source too (and then no span), and a donut.
// - Home Assistant loads its form elements lazily: before the first draw, the editor asks for a built-in card's
//   editor (which loads `ha-form` and `ha-selector`), as custom cards do.

import { defaultChartTheme } from '@tanstack/charts';
import type { Hass } from '../../core/adapters/home-assistant.ts';
import { type EditorTexts, editorTextsFor } from '../adapters/editor-texts.ts';
import {
  configToForm,
  formToConfig,
  guessFromEntities,
  keptOptions,
  QUICK_KINDS,
  QUICK_PERIODS,
  QUICK_RESAMPLES,
  QUICK_SOURCES,
  QUICK_SPANS,
  QUICK_STATS,
  type QuickEntity,
  type QuickForm,
  sameValue,
} from '../domain/quick-form.ts';
import { CSS_PREFIX } from '../names.ts';

/** The domains an entity picker offers: what has a numeric history (sensors with statistics among them). */
const ENTITY_DOMAINS = ['sensor', 'input_number', 'number', 'counter'];
const MDI_CLOSE =
  'M19,6.41L17.59,5L12,10.59L6.41,5L5,6.41L10.59,12L5,17.59L6.41,19L12,13.41L17.59,19L19,17.59L13.41,12L19,6.41Z';
const SECTIONS = [
  { key: 'chart', icon: 'mdi:chart-line' },
  { key: 'data', icon: 'mdi:database-outline' },
  { key: 'time', icon: 'mdi:clock-outline' },
  { key: 'card', icon: 'mdi:card-text-outline' },
] as const;
type Section = (typeof SECTIONS)[number]['key'];

const TEMPLATE = `
<style>
  :host { display: block; }
  .heading { display: flex; align-items: center; gap: 8px; margin: 20px 0 8px; font-weight: 500;
    color: var(--primary-text-color); font-size: 15px; }
  .heading:first-of-type { margin-top: 0; }
  .heading ha-icon { color: var(--secondary-text-color); --mdc-icon-size: 20px; }
  .row { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
  .row ha-selector { flex: 1; min-width: 0; }
  .swatch { width: 32px; height: 32px; padding: 0; border: 1px solid var(--divider-color); border-radius: 50%;
    background: none; cursor: pointer; flex: none; overflow: hidden; }
  .swatch::-webkit-color-swatch-wrapper { padding: 0; }
  .swatch::-webkit-color-swatch { border: none; border-radius: 50%; }
  .swatch::-moz-color-swatch { border: none; border-radius: 50%; }
  .more { margin-top: 20px; color: var(--secondary-text-color); font-size: 13px; line-height: 1.5; }
</style>
<div class="heading heading-entities"><ha-icon icon="mdi:format-list-bulleted"></ha-icon><span class="title-entities"></span></div>
<div class="rows"></div>
<div class="heading heading-chart"><ha-icon icon="mdi:chart-line"></ha-icon><span class="title-chart"></span></div>
<ha-form class="form-chart"></ha-form>
<div class="heading heading-data"><ha-icon icon="mdi:database-outline"></ha-icon><span class="title-data"></span></div>
<ha-form class="form-data"></ha-form>
<div class="heading heading-time"><ha-icon icon="mdi:clock-outline"></ha-icon><span class="title-time"></span></div>
<ha-form class="form-time"></ha-form>
<div class="heading heading-card"><ha-icon icon="mdi:card-text-outline"></ha-icon><span class="title-card"></span></div>
<ha-form class="form-card"></ha-form>
<p class="more"></p>
`;

/** The fields of the form `ha-form` edits, by name; the entities are rows of their own. */
// An empty scale field is no value (ha-form clears the field), not null.
type FormData = Omit<QuickForm, 'entities' | 'rangeLabels' | 'min' | 'max'> & { min?: number; max?: number };

// What an `ha-form` takes; Home Assistant's own types are not in this package.
interface HaForm extends HTMLElement {
  hass?: unknown;
  data?: unknown;
  schema?: unknown;
  computeLabel?: (schema: { name: string }) => string;
  computeHelper?: (schema: { name: string }) => string;
}
interface HaSelector extends HTMLElement {
  hass?: unknown;
  selector?: unknown;
  value?: unknown;
  label?: string;
  required?: boolean;
}

export class ChartGrammarCardEditor extends HTMLElement {
  _hass: Hass | null = null;
  /** The config as set, whose options the form leaves alone are kept. */
  _config: Readonly<Record<string, unknown>> | null = null;
  _form: QuickForm | null = null;
  /** The config this editor sent last: when Home Assistant sets it back, the form stays as it is. */
  _sent: unknown = null;
  _texts: EditorTexts = editorTextsFor(undefined);
  _loading: Promise<void> | null = null;
  _drawn = false;

  setConfig(config: unknown): void {
    if (this._form && this._sent !== null && sameValue(config, this._sent)) {
      this._config = config as Readonly<Record<string, unknown>>;
      return;
    }
    const read = configToForm(config);
    if ('reasons' in read) throw new Error(this._texts.unsupported(read.reasons.map((r) => this._texts.reason(r))));
    this._config = config as Readonly<Record<string, unknown>>;
    this._form = read.form;
    this._sent = null;
    this._draw();
  }

  set hass(hass: Hass) {
    const language = hass.locale?.language;
    const relabel = this._hass?.locale?.language !== language;
    this._hass = hass;
    this._texts = editorTextsFor(language);
    this._loading ??= loadFormElements();
    if (relabel) this._draw();
    else this._passHass();
  }

  get hass(): Hass | null {
    return this._hass;
  }

  connectedCallback(): void {
    this._draw();
  }

  _part<T extends HTMLElement = HTMLElement>(selector: string): T {
    const node = this.shadowRoot?.querySelector<T>(selector);
    if (!node) throw new Error(`chart-grammar-card editor: no ${selector}`);
    return node;
  }

  // The whole form from _form: the entity rows anew, the sections' fields and data.
  _draw(): void {
    if (!this._form) return;
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' }).innerHTML = TEMPLATE;
    if (!this._drawn) {
      this._drawn = true;
      for (const { key } of SECTIONS) {
        const form = this._part<HaForm>(`.form-${key}`);
        form.addEventListener('value-changed', (event) => this._fieldsChanged(event));
      }
      // Drawn again once Home Assistant's elements are there (their properties set before that are kept anyway).
      void (this._loading ?? Promise.resolve()).then(() => this._passHass());
    }
    const t = this._texts;
    this._part('.title-entities').textContent = t.entities;
    for (const { key } of SECTIONS) this._part(`.title-${key}`).textContent = t[key];
    this._part('.more').textContent = t.more;
    this._drawRows();
    this._drawFields();
  }

  _passHass(): void {
    if (!this._hass || !this.shadowRoot) return;
    for (const { key } of SECTIONS) this._part<HaForm>(`.form-${key}`).hass = this._hass;
    for (const picker of this._part('.rows').querySelectorAll?.<HaSelector>('ha-selector') ?? [])
      picker.hass = this._hass;
  }

  _drawRows(): void {
    const form = this._form;
    if (!form) return;
    const t = this._texts;
    const box = this._part('.rows');
    const palette = this._palette();
    const rows = form.entities.map((e, i) => {
      const row = document.createElement('div');
      row.className = 'row';
      const picker = this._picker(e.entity, t.entity, (value) => this._entityChanged(i, value));
      const swatch = document.createElement('input');
      swatch.type = 'color';
      swatch.className = 'swatch';
      swatch.value = e.color ?? palette[i % palette.length] ?? '#888888';
      swatch.title = t.color;
      swatch.setAttribute('aria-label', `${t.color}: ${e.entity}`);
      swatch.addEventListener('input', () => this._colorChanged(i, swatch.value));
      row.append(picker, swatch);
      if (form.entities.length > 1) {
        const remove = document.createElement('ha-icon-button') as HTMLElement & { path?: string; label?: string };
        remove.path = MDI_CLOSE;
        remove.label = t.remove;
        remove.addEventListener('click', () => this._removeEntity(i));
        row.append(remove);
      }
      return row;
    });
    const add = document.createElement('div');
    add.className = 'row';
    add.append(this._picker('', t.addEntity, (value) => value && this._addEntity(value), false));
    box.replaceChildren(...rows, add);
  }

  _picker(value: string, label: string, changed: (value: string) => void, required = true): HaSelector {
    const picker = document.createElement('ha-selector') as HaSelector;
    if (this._hass) picker.hass = this._hass;
    picker.selector = { entity: { filter: { domain: ENTITY_DOMAINS } } };
    picker.value = value;
    picker.label = label;
    picker.required = required;
    picker.addEventListener('value-changed', (event) => {
      const detail = (event as CustomEvent<{ value?: unknown }>).detail;
      changed(typeof detail?.value === 'string' ? detail.value : '');
    });
    return picker;
  }

  _drawFields(): void {
    const form = this._form;
    if (!form) return;
    const t = this._texts;
    const data: FormData = {
      name: form.name,
      icon: form.icon,
      kind: form.kind,
      smooth: form.smooth,
      donut: form.donut,
      min: form.min ?? undefined,
      max: form.max ?? undefined,
      needle: form.needle,
      source: form.source,
      period: form.period,
      stat: form.stat,
      resample: form.resample,
      span: form.span,
      range: form.range,
      group: form.group,
      header: form.header,
    };
    const labels: Record<string, string> = {
      kind: t.kind,
      smooth: t.smooth,
      donut: t.donut,
      min: t.min,
      max: t.max,
      needle: t.needle,
      source: t.source,
      period: t.period,
      stat: t.stat,
      resample: t.resample,
      span: form.kind === 'bar' || form.kind === 'pie' || form.kind === 'gauge' ? t.barSpan : t.span,
      range: t.range,
      group: t.group,
      name: t.name,
      icon: t.icon,
      header: t.header,
    };
    const longHistory = form.source === 'history' && (form.span === '30d' || form.span === '12mo');
    const helpers: Record<string, string> = {
      ...(longHistory
        ? { span: t.spanHint }
        : form.kind === 'bar' || form.kind === 'pie' || form.kind === 'gauge'
          ? { span: t.barsRangeHint }
          : {}),
      group: t.groupHint,
      max: t.maxHint,
    };
    for (const { key } of SECTIONS) {
      const element = this._part<HaForm>(`.form-${key}`);
      const fields = schema(key, form, t);
      element.schema = fields;
      // A section without fields (a pie of states now has no span) is not shown.
      element.hidden = this._part(`.heading-${key}`).hidden = fields.length === 0;
      element.data = data;
      element.computeLabel = (s) => labels[s.name] ?? '';
      element.computeHelper = (s) => helpers[s.name] ?? '';
      if (this._hass) element.hass = this._hass;
    }
  }

  _palette(): readonly string[] {
    let own = '';
    try {
      own = getComputedStyle(this).getPropertyValue(`${CSS_PREFIX}-palette`).trim();
    } catch {
      // Not in a document yet.
    }
    const colors = own
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);
    return colors.length ? colors : defaultChartTheme.palette;
  }

  _isMeter(entity: string): boolean {
    const stateClass = this._hass?.states?.[entity]?.attributes?.['state_class'];
    return stateClass === 'total' || stateClass === 'total_increasing';
  }

  _fieldsChanged(event: Event): void {
    event.stopPropagation();
    const form = this._form;
    const value = (event as CustomEvent<{ value?: unknown }>).detail?.value;
    if (!form || !value || typeof value !== 'object') return;
    const v = value as Readonly<Record<string, unknown>>;
    const number = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
    const pick = <T extends string>(choices: readonly T[], key: string, current: T): T =>
      (choices as readonly unknown[]).includes(v[key]) ? (v[key] as T) : current;
    const next: QuickForm = {
      ...form,
      name: typeof v['name'] === 'string' ? v['name'] : '',
      icon: typeof v['icon'] === 'string' ? v['icon'] : '',
      kind: pick(QUICK_KINDS, 'kind', form.kind),
      smooth: v['smooth'] === true,
      donut: v['donut'] === true,
      min: number(v['min']),
      max: number(v['max']),
      needle: v['needle'] === true,
      source: pick(QUICK_SOURCES, 'source', form.source),
      period: pick(QUICK_PERIODS, 'period', form.period),
      stat: pick(QUICK_STATS, 'stat', form.stat),
      resample: pick(QUICK_RESAMPLES, 'resample', form.resample),
      span: pick(QUICK_SPANS, 'span', form.span),
      range: v['range'] === true,
      group: typeof v['group'] === 'string' ? v['group'] : form.group,
      header: v['header'] === true,
    };
    // History has no "used in the period": a meter's history is drawn as its average.
    if (next.source === 'history' && next.stat === 'change') next.stat = 'mean';
    // The state now is a pie's or gauge's source only (a gauge starts with it); a pie starts as a donut.
    const round = next.kind === 'pie' || next.kind === 'gauge';
    if (!round && next.source === 'state') next.source = 'history';
    if (next.kind === 'pie' && form.kind !== 'pie') next.donut = true;
    if (next.kind === 'gauge' && form.kind !== 'gauge' && next.source !== 'statistics') next.source = 'state';
    this._change(next, { rows: false });
  }

  _entityChanged(index: number, entity: string): void {
    const form = this._form;
    if (!form) return;
    if (!entity) {
      if (form.entities.length > 1) this._removeEntity(index);
      return;
    }
    const entities = form.entities.map((e, i): QuickEntity => {
      if (i !== index) return e;
      return e.color ? { entity, color: e.color } : { entity };
    });
    this._change(guessFromEntities({ ...form, entities }, (id) => this._isMeter(id)));
  }

  _colorChanged(index: number, color: string): void {
    const form = this._form;
    if (!form) return;
    const entities = form.entities.map((e, i) => (i === index ? { ...e, color } : e));
    this._change({ ...form, entities }, { rows: false, fields: false });
  }

  _addEntity(entity: string): void {
    const form = this._form;
    if (!form) return;
    this._change(guessFromEntities({ ...form, entities: [...form.entities, { entity }] }, (id) => this._isMeter(id)));
  }

  _removeEntity(index: number): void {
    const form = this._form;
    if (!form || form.entities.length < 2) return;
    const entities = form.entities.filter((_, i) => i !== index);
    this._change(guessFromEntities({ ...form, entities }, (id) => this._isMeter(id)));
  }

  // The form changed: its config to Home Assistant, the rows and fields drawn again where they may differ.
  _change(form: QuickForm, redraw: { rows?: boolean; fields?: boolean } = {}): void {
    this._form = form;
    const states = this._hass?.states ?? {};
    const own = formToConfig(form, {
      nameOf: (id) => {
        const name = states[id]?.attributes?.['friendly_name'];
        return typeof name === 'string' && name ? name : id;
      },
      rangeLabels: this._texts.rangeLabels,
      palette: this._palette(),
    });
    const kept = keptOptions(this._config);
    const config = { type: kept['type'] ?? 'custom:chart-grammar-card', ...kept, ...own };
    this._sent = config;
    if (redraw.rows !== false) this._drawRows();
    if (redraw.fields !== false) this._drawFields();
    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
  }
}

// The fields of a section, by the form's choices.
function schema(section: Section, form: QuickForm, t: EditorTexts): unknown[] {
  // Every choice has a value: no clear button.
  const select = <T extends string>(
    name: string,
    choices: readonly T[],
    words: Readonly<Record<T, string>>,
    mode = 'dropdown',
  ) => ({
    name,
    required: true,
    selector: { select: { mode, options: choices.map((value) => ({ value, label: words[value] })) } },
  });
  const bars = form.kind === 'bar';
  const gauge = form.kind === 'gauge';
  // A gauge reads its data as a pie does.
  const pie = form.kind === 'pie' || gauge;
  const scale = { number: { mode: 'box', step: 'any' } };
  switch (section) {
    case 'chart':
      return [
        select('kind', QUICK_KINDS, t.kinds, 'box'),
        ...(gauge
          ? [
              {
                type: 'grid',
                name: '',
                schema: [
                  { name: 'min', selector: scale },
                  { name: 'max', selector: scale },
                ],
              },
              ...(form.entities.filter((e) => e.entity).length <= 1
                ? [{ name: 'needle', selector: { boolean: {} } }]
                : []),
            ]
          : bars
            ? []
            : [{ name: form.kind === 'pie' ? 'donut' : 'smooth', selector: { boolean: {} } }]),
      ];
    case 'data':
      return [
        {
          name: 'source',
          required: true,
          selector: {
            select: {
              mode: 'box',
              options: QUICK_SOURCES.filter((value) => pie || value !== 'state').map((value) => ({
                value,
                label: t.sources[value],
                description: t.sourceHints[value],
              })),
            },
          },
        },
        // Bars and pies: the period follows the span (the time section names it).
        ...(form.source === 'statistics'
          ? bars || pie
            ? [select('stat', QUICK_STATS, t.stats)]
            : [
                {
                  type: 'grid',
                  name: '',
                  schema: [select('period', QUICK_PERIODS, t.periods), select('stat', QUICK_STATS, t.stats)],
                },
              ]
          : bars || pie
            ? []
            : [select('resample', QUICK_RESAMPLES, t.resamples)]),
      ];
    case 'time':
      if (pie && form.source === 'state') return [];
      return [
        select('span', QUICK_SPANS, bars ? t.barSpans : pie ? t.pieSpans : t.spans),
        ...(bars || pie
          ? []
          : [
              { name: 'range', selector: { boolean: {} } },
              ...(form.range ? [{ name: 'group', selector: { text: {} } }] : []),
            ]),
      ];
    case 'card':
      return [
        { name: 'name', selector: { text: {} } },
        { name: 'icon', selector: { icon: {} } },
        { name: 'header', selector: { boolean: {} } },
      ];
  }
}

// Home Assistant defines `ha-form` (and with it `ha-selector`) when the first editor that uses it loads: a built-in
// card's editor loads it, as custom cards do. Without Home Assistant's helpers (a test, a page of its own) nothing
// waits.
async function loadFormElements(): Promise<void> {
  if (customElements.get('ha-form')) return;
  const page = window as Window & { loadCardHelpers?: () => Promise<unknown> };
  try {
    const helpers = (await page.loadCardHelpers?.()) as
      | { createCardElement?: (config: unknown) => { constructor?: { getConfigElement?: () => unknown } } }
      | undefined;
    const card = helpers?.createCardElement?.({ type: 'entity', entity: 'sun.sun' });
    await card?.constructor?.getConfigElement?.();
  } catch {
    // The fields stay empty until Home Assistant defines them; nothing else to do.
  }
}
