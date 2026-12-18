// The visual editor's form (src/chart/domain/quick-form.ts): every form written as a config reads back as the same
// form, the card picker's stub opens in it, the configs written are valid cards, and a card the form cannot show
// completely gives its reasons (every documented example among them, except the simple ones).

import { load } from 'js-yaml';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { parseCardConfig } from '../../../src/chart/domain/config.ts';
import {
  configToForm,
  formToConfig,
  guessFromEntities,
  keptOptions,
  QUICK_KINDS,
  QUICK_SOURCES,
  QUICK_SPANS,
  type QuickContext,
  type QuickForm,
  type QuickReason,
  sameValue,
} from '../../../src/chart/domain/quick-form.ts';
import { chartStub } from '../../../src/chart/domain/stub.ts';

const NAMES: Readonly<Record<string, string>> = {
  'sensor.living_room_temperature': 'Living room',
  'sensor.bedroom_temperature': 'Bedroom',
  'sensor.grid_import_energy': 'Grid import',
};
const CONTEXT: QuickContext = {
  nameOf: (id) => NAMES[id] ?? id,
  rangeLabels: ['24 h', '7 days', '30 days', 'Year'],
  palette: ['#111111', '#222222', '#333333'],
};
const BASE: QuickForm = {
  name: 'Rooms',
  icon: 'mdi:thermometer',
  entities: [{ entity: 'sensor.living_room_temperature' }],
  kind: 'line',
  smooth: true,
  donut: false,
  min: null,
  max: null,
  needle: false,
  source: 'history',
  period: 'auto',
  stat: 'mean',
  resample: '15min',
  span: '24h',
  range: false,
  group: 'house',
  header: true,
};

const read = (config: unknown): QuickForm => {
  const result = configToForm(config);
  assert.ok('form' in result, `no form: ${JSON.stringify('reasons' in result ? result.reasons : null)}`);
  return result.form;
};
const reasons = (config: unknown): QuickReason[] => {
  const result = configToForm(config);
  assert.ok('reasons' in result, 'the form shows it');
  return result.reasons;
};
// The form a config gives once written: the entities carry their labels from then on.
const labelled = (form: QuickForm): QuickForm => ({
  ...form,
  entities: form.entities.map((e) => ({ ...e, label: CONTEXT.nameOf(e.entity) })),
});

// Every combination of the choices that change what is written.
function* forms(): Generator<QuickForm> {
  const entitySets = [
    [{ entity: 'sensor.living_room_temperature' }],
    [{ entity: 'sensor.living_room_temperature', color: '#ff0000' }],
    [{ entity: 'sensor.living_room_temperature' }, { entity: 'sensor.bedroom_temperature' }],
    [{ entity: 'sensor.living_room_temperature' }, { entity: 'sensor.bedroom_temperature', color: '#00ff00' }],
  ];
  for (const kind of QUICK_KINDS) {
    const round = kind === 'pie' || kind === 'gauge';
    for (const source of QUICK_SOURCES.filter((s) => round || s !== 'state'))
      for (const span of source === 'state' ? (['24h'] as const) : QUICK_SPANS)
        for (const entities of entitySets)
          for (const range of kind === 'bar' || round ? [false] : [false, true])
            for (const header of [false, true])
              yield {
                ...BASE,
                kind,
                source,
                span,
                entities,
                range,
                header,
                smooth: kind === 'bar' || (!round && span !== '7d'),
                donut: kind === 'pie' && span !== '30d',
                // A gauge's scale, and a needle on one entity.
                min: kind === 'gauge' && header ? -10 : null,
                max: kind === 'gauge' && span !== '7d' ? 50 : null,
                needle: kind === 'gauge' && entities.length === 1 && span !== '30d',
                stat: source === 'statistics' ? (span === '30d' ? 'max' : 'mean') : 'mean',
                period: source === 'statistics' && span === '12mo' ? 'week' : 'auto',
                resample: kind === 'bar' ? '15min' : span === '7d' ? '1h' : '',
                name: span === '30d' ? '' : 'Rooms',
              };
  }
}

describe('visual editor form', () => {
  it('reads back every form it writes, and writes it again the same; the configs are valid cards', () => {
    let count = 0;
    for (const form of forms()) {
      const config = formToConfig(form, CONTEXT);
      assert.doesNotThrow(() => parseCardConfig(config), JSON.stringify(config));
      const back = read(config);
      // Bars have no range buttons and no resample choice; the form keeps the colors of the palette it wrote.
      const expected = labelled(form);
      if (form.entities.length > 1 && form.entities.some((e) => e.color))
        expected.entities = expected.entities.map((e, i) => ({ ...e, color: e.color ?? CONTEXT.palette?.[i] }));
      if (form.range) expected.rangeLabels = CONTEXT.rangeLabels;
      // Choices the config does not hold come back as the form's defaults: the resample of statistics and bars,
      // the value and period of history.
      const binned = form.kind === 'bar' || form.kind === 'pie' || form.kind === 'gauge';
      if (form.source === 'statistics' || binned) expected.resample = binned ? '15min' : '';
      if (form.source !== 'statistics') Object.assign(expected, { stat: 'mean', period: 'auto' });
      // Bars and pies take the period of their span.
      if (binned) expected.period = 'auto';
      assert.deepEqual(back, expected, JSON.stringify(config));
      assert.ok(sameValue(formToConfig(back, CONTEXT), config));
      count++;
    }
    assert.ok(count > 400, `${count} forms`);
  });

  it("opens the card picker's stub: one sensor's history, smooth, its value in the header", () => {
    const stub = chartStub({ 'sensor.t': { state: '21', attributes: { device_class: 'temperature' } } }, ['sensor.t']);
    assert.deepEqual(read({ type: 'custom:chart-grammar-card', ...stub }), {
      ...BASE,
      name: '',
      icon: '',
      entities: [{ entity: 'sensor.t' }],
    });
  });

  it('writes lines, areas and bars as the README does', () => {
    const two = [{ entity: 'sensor.living_room_temperature' }, { entity: 'sensor.bedroom_temperature' }];
    assert.deepEqual(formToConfig({ ...BASE, entities: two, header: false, span: '7d' }, CONTEXT), {
      name: 'Rooms',
      icon: 'mdi:thermometer',
      span: { length: '7d', end: 'day' },
      data: {
        e1: { history: 'sensor.living_room_temperature', resample: '15min' },
        e2: { history: 'sensor.bedroom_temperature', resample: '15min' },
      },
      marks: [
        { lineY: { data: 'e1', x: 't', y: 'v', label: 'Living room', curve: 'smooth' } },
        { lineY: { data: 'e2', x: 't', y: 'v', label: 'Bedroom', curve: 'smooth' } },
      ],
      color: { legend: true },
    });
    const meter: QuickForm = {
      ...BASE,
      name: '',
      icon: '',
      header: false,
      entities: [{ entity: 'sensor.grid_import_energy', color: '#60a5fa' }],
      kind: 'bar',
      source: 'statistics',
      stat: 'change',
      span: '7d',
    };
    assert.deepEqual(formToConfig(meter, CONTEXT), {
      span: { length: '7d', end: 'day' },
      data: {
        main: {
          statistics: 'sensor.grid_import_energy',
          period: 'day',
          stat: 'change',
          names: { 'sensor.grid_import_energy': 'Grid import' },
        },
      },
      marks: [{ barY: { data: 'main', x: 'day', y: 'v', radius: 3, fill: '#60a5fa' } }],
    });
    // Bars over 24 hours: today by the hour, one bar per hour of the day (a rolling day has two 9 o'clocks).
    const today = formToConfig({ ...meter, span: '24h', period: 'week' }, CONTEXT);
    assert.deepEqual(today['span'], { length: '24h', end: 'day' });
    assert.deepEqual(today['marks'], [{ barY: { data: 'main', x: 'hour', y: 'v', radius: 3, fill: '#60a5fa' } }]);
    assert.equal((today['data'] as { main: { period: string } }).main.period, 'hour');
    const area = formToConfig({ ...BASE, kind: 'area', smooth: false, header: false, resample: '' }, CONTEXT);
    assert.deepEqual(area['marks'], [
      { areaY: { data: 'e1', x: 't', y: 'v', gradient: [0.35, 0], decorative: true } },
      { lineY: { data: 'e1', x: 't', y: 'v', label: 'Living room' } },
    ]);
    assert.deepEqual(area['data'], { e1: { history: 'sensor.living_room_temperature' } });
  });

  it('writes the range buttons in the language given and keeps labels a config has', () => {
    const config = formToConfig({ ...BASE, range: true, group: '' }, CONTEXT);
    assert.deepEqual(config['range'], {
      group: 'house',
      options: [
        { span: '24h', label: '24 h' },
        { span: { length: '7d', end: 'day' }, label: '7 days' },
        { span: { length: '30d', end: 'day' }, label: '30 days' },
        { span: { length: '12mo', end: 'month' }, label: 'Year', period: 'month', resample: '1d' },
      ],
    });
    const own = structuredClone(config) as { range: { options: { label: string }[] } };
    own.range.options.forEach((o, i) => (o.label = `own ${i}`));
    const form = read(own);
    assert.deepEqual(form.rangeLabels, ['own 0', 'own 1', 'own 2', 'own 3']);
    assert.deepEqual(formToConfig(form, CONTEXT)['range'], own.range);
  });

  it('keeps the options it leaves alone, Home Assistant’s and the card’s', () => {
    const config = {
      type: 'custom:chart-grammar-card',
      grid_options: { columns: 12, rows: 4 },
      visibility: [{ condition: 'screen', media_query: '(min-width: 0px)' }],
      height: 240,
      interactions: { zoom: 'x' },
      scales: { y: { domain: [0, null] } },
      ...formToConfig(BASE, CONTEXT),
    };
    read(config);
    assert.deepEqual(Object.keys(keptOptions(config)), [
      'type',
      'grid_options',
      'visibility',
      'height',
      'interactions',
      'scales',
    ]);
  });

  it('says why it cannot show a card', () => {
    const line = formToConfig(BASE, CONTEXT) as { data: Record<string, Record<string, unknown>>; marks: unknown[] };
    const kinds = (config: unknown) => reasons(config).map((r) => r.kind);
    assert.deepEqual(reasons({ ...line, facet: { by: 'series' } }), [{ kind: 'option', key: 'facet' }]);
    assert.deepEqual(reasons({ ...line, data: { e1: { ...line.data['e1'], transform: 'v / 1000' } } }), [
      { kind: 'datasetOption', key: 'transform', dataset: 'e1' },
    ]);
    assert.deepEqual(reasons({ ...line, marks: [...line.marks, { ruleY: { y: 20 } }] }), [
      { kind: 'layer', mark: 'ruleY' },
    ]);
    assert.deepEqual(kinds({ ...line, header: [{ entity: 'sensor.living_room_temperature', name: 'now' }] }), [
      'header',
    ]);
    assert.deepEqual(kinds({ ...line, header: [{ data: 'e1', aggregate: 'max' }] }), ['header']);
    assert.deepEqual(kinds({ ...line, span: { length: '48h', start: 'day' } }), ['span']);
    assert.deepEqual(kinds({ ...line, range: { group: 'house', options: ['7d', '30d'] } }), ['rangeButtons']);
    assert.deepEqual(kinds({ ...line, data: { ...line.data, extra: { history: 'sensor.x' } } }), ['unusedDataset']);
    assert.ok(kinds({ ...line, data: { e1: { list: 'sensor.prices', attribute: 'prices' } } }).includes('source'));
    const bars = formToConfig({ ...BASE, kind: 'bar', header: false }, CONTEXT) as { marks: { barY: object }[] };
    assert.deepEqual(kinds({ ...bars, range: { group: 'house' } }), ['barsRange', 'rangeButtons']);
    // Written otherwise by the form: another radius, an hourly bar over days.
    assert.deepEqual(kinds({ ...bars, marks: [{ barY: { ...bars.marks[0]?.barY, radius: 2 } }] }), ['settings']);
    assert.deepEqual(kinds({ ...bars, span: { length: '7d', end: 'day' } }), ['settings']);
    assert.deepEqual(kinds({ ...line, data: { e1: { ...line.data['e1'], resample: '30min' } } }), ['settings']);
  });

  it('opens the simple documented examples only, and every other with a reason', () => {
    const root = new URL('../../../hacs/chart-grammar-card/examples/', import.meta.url);
    const files = readdirSync(root).filter((f) => f.endsWith('.yaml'));
    const opened = files.filter((f) => 'form' in configToForm(load(readFileSync(new URL(f, root), 'utf8'))));
    assert.ok(files.length > 10);
    // The examples show what the code editor can do: none is as simple as the form.
    assert.deepEqual(opened, []);
  });

  it('turns meters into bars of what they used, and back when no meter is left', () => {
    const isMeter = (id: string) => id.endsWith('_energy');
    const meter = guessFromEntities(
      { ...BASE, range: true, entities: [{ entity: 'sensor.grid_import_energy' }] },
      isMeter,
    );
    assert.deepEqual(
      { kind: meter.kind, source: meter.source, stat: meter.stat, range: meter.range },
      { kind: 'bar', source: 'statistics', stat: 'change', range: false },
    );
    const back = guessFromEntities({ ...meter, entities: [{ entity: 'sensor.living_room_temperature' }] }, isMeter);
    assert.deepEqual({ kind: back.kind, stat: back.stat }, { kind: 'line', stat: 'mean' });
    const mixed = guessFromEntities(
      { ...BASE, entities: [{ entity: 'sensor.grid_import_energy' }, { entity: 'sensor.living_room_temperature' }] },
      isMeter,
    );
    assert.equal(mixed.kind, 'line');
  });

  it('writes a pie: one dataset of every entity, a donut with the total, the reduce of its source', () => {
    const two = [{ entity: 'sensor.living_room_temperature' }, { entity: 'sensor.grid_import_energy' }];
    const meters = formToConfig(
      {
        ...BASE,
        kind: 'pie',
        donut: true,
        source: 'statistics',
        stat: 'change',
        span: '7d',
        header: false,
        entities: two,
      },
      CONTEXT,
    );
    assert.deepEqual(meters, {
      name: 'Rooms',
      icon: 'mdi:thermometer',
      span: { length: '7d', end: 'day' },
      data: {
        main: {
          statistics: ['sensor.living_room_temperature', 'sensor.grid_import_energy'],
          period: 'day',
          stat: 'change',
          names: { 'sensor.living_room_temperature': 'Living room', 'sensor.grid_import_energy': 'Grid import' },
        },
      },
      marks: [{ pie: { data: 'main', inner: 0.6, center: 'total' } }],
      color: { legend: true },
    });
    const now = formToConfig(
      { ...BASE, kind: 'pie', source: 'state', span: '30d', header: false, entities: two },
      CONTEXT,
    );
    assert.equal(now['span'], undefined, 'the state now has no span');
    assert.deepEqual((now['data'] as Record<string, Record<string, unknown>>)['main']?.['state'], [
      'sensor.living_room_temperature',
      'sensor.grid_import_energy',
    ]);
    const history = formToConfig({ ...BASE, kind: 'pie', source: 'history', span: '24h', entities: two }, CONTEXT);
    assert.deepEqual(history['marks'], [{ pie: { data: 'main', reduce: 'mean' } }]);
    assert.deepEqual(history['span'], { length: '24h', end: 'day' }, 'today');
  });

  it('keeps a pie with meters a pie, and leaves pies with their own options to the code editor', () => {
    const isMeter = (id: string): boolean => id.endsWith('_energy');
    const pie = guessFromEntities(
      { ...BASE, kind: 'pie', entities: [{ entity: 'sensor.grid_import_energy' }] },
      isMeter,
    );
    assert.deepEqual([pie.kind, pie.source, pie.stat], ['pie', 'statistics', 'change']);
    const card = (marks: unknown, extra: object = {}): unknown => ({
      data: { main: { state: ['sensor.a', 'sensor.b'] } },
      marks,
      ...extra,
    });
    assert.deepEqual(reasons(card([{ pie: { data: 'main', labels: 'percent' } }])), [
      { kind: 'markOption', key: 'labels', mark: 'pie' },
    ]);
    assert.deepEqual(reasons(card([{ pie: { data: 'main', inner: 0.4, center: 'total' } }])), [{ kind: 'settings' }]);
    assert.ok(
      reasons(card([{ lineY: { data: 'main', x: 't', y: 'v' } }])).some((r) => r.kind === 'source'),
      "the state is a pie's source only",
    );
    assert.ok(
      reasons(card([{ pie: { data: 'main' } }], { range: { group: 'g', options: ['7d'] } })).some(
        (r) => r.kind === 'barsRange',
      ),
    );
  });

  it('writes a gauge: the state now on its scale, a needle on one entity, rings of a meter used over the span', () => {
    const one = [{ entity: 'sensor.living_room_temperature' }];
    assert.deepEqual(
      formToConfig(
        { ...BASE, kind: 'gauge', source: 'state', header: false, min: 10, max: 30, needle: true, entities: one },
        CONTEXT,
      ),
      {
        name: 'Rooms',
        icon: 'mdi:thermometer',
        data: {
          main: { state: 'sensor.living_room_temperature', names: { 'sensor.living_room_temperature': 'Living room' } },
        },
        marks: [{ gauge: { data: 'main', min: 10, max: 30, needle: true } }],
      },
    );
    const two = [{ entity: 'sensor.grid_import_energy' }, { entity: 'sensor.bedroom_temperature', color: '#00ff00' }];
    const rings = formToConfig(
      {
        ...BASE,
        kind: 'gauge',
        source: 'statistics',
        stat: 'change',
        span: '24h',
        header: false,
        max: 20,
        needle: true,
        entities: two,
      },
      CONTEXT,
    );
    assert.deepEqual(rings['marks'], [{ gauge: { data: 'main', max: 20, reduce: 'sum' } }], 'no needle on rings');
    assert.deepEqual(
      rings['color'],
      { domain: ['Grid import', 'Bedroom'], range: ['#111111', '#00ff00'] },
      'no legend',
    );
    assert.deepEqual(rings['span'], { length: '24h', end: 'day' }, 'today');
  });

  it('keeps a gauge with meters a gauge, and leaves scales of its own to the code editor', () => {
    const gauge = guessFromEntities(
      { ...BASE, kind: 'gauge', entities: [{ entity: 'sensor.grid_import_energy' }] },
      (id) => id.endsWith('_energy'),
    );
    assert.deepEqual([gauge.kind, gauge.source, gauge.stat], ['gauge', 'statistics', 'change']);
    const card = (o: object): unknown => ({
      data: { main: { state: ['sensor.a', 'sensor.b'] } },
      marks: [{ gauge: { data: 'main', ...o } }],
    });
    assert.deepEqual(reasons(card({ max: "= Number(hass.states['input_number.x'].state)" })), [
      { kind: 'markOption', key: 'max', mark: 'gauge' },
    ]);
    assert.deepEqual(reasons(card({ max: { 'sensor.a': 5 } })), [{ kind: 'markOption', key: 'max', mark: 'gauge' }]);
    assert.deepEqual(reasons(card({ steps: { 0: '#f00' } })), [{ kind: 'markOption', key: 'steps', mark: 'gauge' }]);
    assert.deepEqual(read(card({ max: 5 })).max, 5);
  });
});
