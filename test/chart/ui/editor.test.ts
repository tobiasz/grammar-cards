// The visual editor element (src/chart/ui/editor.ts) in the minimal DOM (fixtures/dom.ts), with Home Assistant's
// form elements as plain elements: what it hands them, what it sends back as `config-changed`, and that a card the
// form cannot show throws with its reasons in the user's language (Home Assistant then keeps the code editor).

import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Hass } from '../../../src/core/adapters/home-assistant.ts';
import type { ChartGrammarCardEditor } from '../../../src/chart/ui/editor.ts';
import { dispatched, type Element } from '../../fixtures/dom.ts';

const { CARD_TAG, EDITOR_TAG } = await import('../../../src/chart/names.ts');
await import('../../../src/chart/index.ts');
const Editor = customElements.get(EDITOR_TAG) as unknown as new () => ChartGrammarCardEditor;
const Card = customElements.get(CARD_TAG) as unknown as { getConfigElement(): { tagName: string } };

const hass = (language: string): Hass =>
  ({
    locale: { language },
    states: {
      'sensor.living_room_temperature': {
        state: '21.5',
        attributes: { friendly_name: 'Salon', state_class: 'measurement' },
      },
      'sensor.grid_import_energy': {
        state: '12000',
        attributes: { friendly_name: 'Pobór z sieci', state_class: 'total_increasing' },
      },
    },
    callWS: () => Promise.resolve(null),
  }) as Hass;

const STUB = {
  type: 'custom:chart-grammar-card',
  grid_options: { columns: 6 },
  header: [{ entity: 'sensor.living_room_temperature' }],
  data: { sensor: { history: 'sensor.living_room_temperature', resample: '15min' } },
  marks: [{ lineY: { data: 'sensor', x: 't', y: 'v', curve: 'smooth' } }],
};

interface FormElement extends Element {
  schema: { name: string; type?: string; schema?: { name: string }[] }[];
  data: Record<string, unknown>;
  computeLabel: (s: { name: string }) => string;
}
const part = <T = Element>(editor: ChartGrammarCardEditor, selector: string): T =>
  (editor.shadowRoot as unknown as { querySelector(s: string): T }).querySelector(selector);
const fields = (form: FormElement): string[] =>
  form.schema.flatMap((s) => (s.type === 'grid' ? (s.schema ?? []).map((c) => c.name) : [s.name]));
const sent = () =>
  dispatched.filter((e) => e.type === 'config-changed').map((e) => (e.detail as { config: unknown }).config);

function editor(config: unknown = STUB, language = 'pl'): ChartGrammarCardEditor {
  const e = new Editor();
  e.hass = hass(language);
  e.setConfig(config);
  return e;
}

beforeEach(() => {
  dispatched.length = 0;
});

describe('visual editor element', () => {
  it('is the card’s config element', () => {
    assert.equal(Card.getConfigElement().tagName, EDITOR_TAG.toUpperCase());
  });

  it("draws the stub's entity row and the sections' fields, labelled in the user's language", () => {
    const e = editor();
    const rows = part(e, '.rows').children;
    assert.equal(rows.length, 2, 'the entity and the empty picker that adds one');
    const picker = rows[0]?.children[0] as unknown as { value: string; label: string; tagName: string };
    assert.deepEqual(
      [picker.tagName, picker.value, picker.label],
      ['HA-SELECTOR', 'sensor.living_room_temperature', 'Encja'],
    );
    assert.equal((rows[1]?.children[0] as unknown as { label: string }).label, 'Dodaj encję');
    const chart = part<FormElement>(e, '.form-chart');
    assert.deepEqual(fields(chart), ['kind', 'smooth']);
    assert.equal(chart.computeLabel({ name: 'kind' }), 'Rodzaj wykresu');
    assert.deepEqual(fields(part<FormElement>(e, '.form-data')), ['source', 'resample']);
    assert.deepEqual(fields(part<FormElement>(e, '.form-time')), ['span', 'range']);
    assert.equal(part(e, '.title-data').textContent, 'Dane');
    assert.deepEqual(sent(), [], 'opening sends nothing');
  });

  it('sends the whole config on a change, the options it leaves alone kept, and keeps its fields', () => {
    const e = editor();
    const chart = part<FormElement>(e, '.form-chart');
    chart.dispatch('value-changed', { detail: { value: { ...chart.data, kind: 'area' } } });
    const config = sent()[0] as Record<string, unknown>;
    assert.deepEqual(Object.keys(config).slice(0, 2), ['type', 'grid_options']);
    assert.deepEqual(config['marks'], [
      { areaY: { data: 'e1', x: 't', y: 'v', gradient: [0.35, 0], decorative: true, curve: 'smooth' } },
      { lineY: { data: 'e1', x: 't', y: 'v', label: 'Salon', curve: 'smooth' } },
    ]);
    // Home Assistant sets the config it got back: the form stays as it is.
    e.setConfig(config);
    assert.equal(part<FormElement>(e, '.form-chart').data['kind'], 'area');
    const time = part<FormElement>(e, '.form-time');
    time.dispatch('value-changed', { detail: { value: { ...time.data, range: true } } });
    assert.deepEqual(fields(part<FormElement>(e, '.form-time')), ['span', 'range', 'group']);
    const range = (sent()[1] as { range: { options: { label: string }[] } }).range;
    assert.deepEqual(
      range.options.map((o) => o.label),
      ['24 h', '7 dni', '30 dni', 'Rok'],
    );
  });

  it('turns a meter into bars of what it used, from statistics', () => {
    const e = editor();
    const picker = part(e, '.rows').children[0]?.children[0];
    picker?.dispatch('value-changed', { detail: { value: 'sensor.grid_import_energy' } });
    const config = sent()[0] as Record<string, unknown>;
    assert.deepEqual(config['data'], {
      main: {
        statistics: 'sensor.grid_import_energy',
        period: 'hour',
        stat: 'change',
        names: { 'sensor.grid_import_energy': 'Pobór z sieci' },
      },
    });
    assert.deepEqual(config['span'], { length: '24h', end: 'day' });
    // Bars take their period from the span, which the time section names with the bar it stands on.
    assert.deepEqual(fields(part<FormElement>(e, '.form-data')), ['source', 'stat']);
    assert.deepEqual(fields(part<FormElement>(e, '.form-chart')), ['kind']);
    const time = part<FormElement>(e, '.form-time');
    assert.equal(time.computeLabel?.({ name: 'span' }), 'Pokaż');
    const span = (time.schema as { name: string; selector?: { select?: { options: { label: string }[] } } }[])[0];
    assert.equal(span?.selector?.select?.options[0]?.label, 'Dziś, co godzinę');
  });

  it('adds, recolors and removes entities', () => {
    const e = editor();
    const add = part(e, '.rows').children[1]?.children[0];
    add?.dispatch('value-changed', { detail: { value: 'sensor.grid_import_energy' } });
    assert.equal(part(e, '.rows').children.length, 3);
    const swatch = part(e, '.rows').children[1]?.children[1] as unknown as Element & { value: string };
    swatch.value = '#ff0000';
    swatch.dispatch('input');
    const colored = sent()[1] as { color: unknown };
    assert.deepEqual((colored.color as { range: string[] }).range[1], '#ff0000');
    const remove = part(e, '.rows').children[1]?.children[2];
    remove?.dispatch('click');
    assert.equal(part(e, '.rows').children.length, 2);
    assert.deepEqual((sent()[2] as { header: unknown }).header, [{ entity: 'sensor.living_room_temperature' }]);
  });

  it('throws for a card it cannot show, with the reasons in the user’s language', () => {
    assert.throws(
      () => editor({ ...STUB, facet: { by: 'series' }, marks: [{ cell: { x: 'hour', y: 'day' } }] }),
      /^Error: Ta karta używa tego, czego edytor wizualny nie pokazuje: opcja `facet`; warstwa `cell`/,
    );
    assert.throws(
      () => editor({ ...STUB, data: { sensor: { history: 'sensor.x', transform: 'v / 1000' } } }, 'en'),
      /`transform` in the dataset `sensor`/,
    );
  });
});
