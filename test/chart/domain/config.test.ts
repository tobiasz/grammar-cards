// The checks setConfig makes (parseCardConfig): datasets (their own checks are datasets.test.ts), durations (their
// own are time.test.ts), habits of other cards, `accessibility:`, `highlight:`, `interactions:` and `legend:`; the
// entities the config's expressions read by name.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  type CardConfig,
  descriptionOption,
  expressionEntities,
  highlightMode,
  interactionOptions,
  isPieChart,
  polarMark,
  legendToggle,
  parseCardConfig,
  tableOption,
} from '../../../src/chart/domain/config.ts';

const card = (data: unknown): unknown => ({ data, marks: [] });

describe('datasets in the card config', () => {
  it('checks datasets at setConfig', () => {
    assert.throws(
      () => parseCardConfig(card({ a: { from: 'missing' } })),
      /dataset "a": from: no dataset "missing" in data:/,
    );
    assert.throws(() => parseCardConfig(card({ a: { list: 'sensor.a' } })), /dataset "a": list: needs attribute:/);
    assert.throws(
      () => parseCardConfig(card({ x: { entity: 'sensor.a' } })),
      /^Error: dataset "x": no source: give one of history, statistics, rows, list, forecast, state or from$/,
    );
    assert.throws(
      () => parseCardConfig(card({ a: { history: 'sensor.a', offset: '-1month' } })),
      /^Error: dataset "a": offset: "-1month" is not a duration/,
    );
  });

  it('checks the durations of the card: span, graph_span, refresh', () => {
    const config = (options: Record<string, unknown>): unknown => ({
      data: { a: { history: 'sensor.a' } },
      marks: [],
      ...options,
    });
    for (const options of [
      { span: '12mo' },
      { span: { length: '24h', start: 'day', offset: '-1d' } },
      { graph_span: '48h' },
      { refresh: false },
      { refresh: '30s' },
    ]) {
      assert.doesNotThrow(() => parseCardConfig(config(options)), JSON.stringify(options));
    }
    assert.throws(
      () => parseCardConfig(config({ span: '1month' })),
      /^Error: span: "1month" is not a duration \(s, min, h, d, w, mo, y: 1mo, 24h, 30d\)$/,
    );
    assert.throws(() => parseCardConfig(config({ span: '1 hour' })), /^Error: span: "1 hour" is not a duration/);
    assert.throws(
      () => parseCardConfig(config({ span: { length: '7d', offset: '-1month' } })),
      /^Error: span\.offset: "-1month" is not a duration/,
    );
    assert.throws(
      () => parseCardConfig(config({ refresh: '5minutes' })),
      /^Error: refresh: "5minutes" is not a duration/,
    );
    assert.throws(
      () => parseCardConfig(config({ graph_span: '1day' })),
      /^Error: graph_span: "1day" is not a duration/,
    );
  });

  it('finds the entities that expressions read by name, for live redraws', () => {
    const config = {
      data: {
        a: {
          history: 'sensor.a',
          transform: "v * Number(hass.states['input_number.factor'].state)",
          filter: 'd.v > 0',
        },
        b: {
          list: 'sensor.p',
          attribute: 'x',
          fields: { v: '= d.value + Number(hass.states["input_number.fee"]?.state)' },
        },
        c: {
          from: 'a',
          filter: "d.v < hass.states['input_number.limit'].state && hass.states?.['input_number.factor']",
        },
        // `hass` in a pipeline accessor is not in scope: not read.
        e: { from: 'a', pipeline: [{ map: { outputs: { x: "= hass.states['input_number.ignored']" } } }] },
      },
      marks: [
        { ruleY: { values: "= [Number(hass.states['input_number.target'].state)]" } },
        {
          lineY: {
            data: 'a',
            x: 't',
            y: 'v',
            stroke: "= hass.states[`sun.sun`].state === 'below_horizon' ? '#888' : '#fb3'",
          },
        },
      ],
    } as unknown as CardConfig;
    assert.deepEqual(expressionEntities(config), [
      'input_number.factor',
      'input_number.fee',
      'input_number.limit',
      'input_number.target',
      'sun.sun',
    ]);
    const built = {
      data: { a: { history: 'sensor.a', filter: "hass.states['sensor.' + room]" } },
      marks: [],
    } as unknown as CardConfig;
    assert.deepEqual(expressionEntities(built), [], 'a name built at run time');
  });
});

describe('habits of other cards', () => {
  const url = 'https://github.com/tobiasz/chart-grammar-card/blob/main/MIGRATION.md';

  it('names the card an option comes from when `data:` is missing', () => {
    const message =
      '`series:` is apexcharts-card syntax: this card takes datasets (`data:`) and layers (`marks:`), see ' + url;
    assert.throws(
      () => parseCardConfig({ series: [{ entity: 'sensor.a' }] }),
      (e: unknown) => e instanceof Error && e.message === message,
    );
    assert.throws(
      () => parseCardConfig({ entities: ['sensor.a'], marks: [] }),
      /^Error: `entities:` is mini-graph-card and history graph syntax: this card takes datasets/,
    );
    assert.throws(
      () => parseCardConfig({ entity: 'sensor.a', name: 'Power' }),
      /^Error: a top-level `entity:` is the syntax of one-entity cards \(sensor, gauge\): this card takes datasets/,
    );
    assert.throws(
      () => parseCardConfig({ series: [], entities: [] }),
      /^Error: `series:` is apexcharts-card syntax/,
      'the first habit found',
    );
  });

  it('keeps the plain messages without such an option, and ignores one next to data and marks', () => {
    assert.throws(() => parseCardConfig({ marks: [] }), /^Error: Missing `data:` \(datasets\)$/);
    assert.throws(
      () => parseCardConfig({ series: null, marks: [] }),
      /^Error: Missing `data:` \(datasets\)$/,
      'an option without a value',
    );
    assert.throws(
      () => parseCardConfig({ data: { a: { history: 'sensor.a' } }, series: [] }),
      /^Error: Missing `marks:` \(chart layers\)$/,
    );
    const stray = {
      data: { a: { history: 'sensor.a' } },
      marks: [],
      series: [{ entity: 'sensor.a' }],
      entities: ['sensor.a'],
      entity: 'sensor.a',
    };
    assert.doesNotThrow(() => parseCardConfig(stray));
    assert.doesNotThrow(() => parseCardConfig({ definition: 'return {marks: []}', entity: 'sensor.a' }));
  });
});

describe('accessibility options', () => {
  const config = (accessibility: unknown): CardConfig =>
    parseCardConfig({ data: { a: { history: 'sensor.a' } }, marks: [], accessibility });

  it('describes automatically and shows the table by default', () => {
    for (const a of [undefined, null, {}, { description: 'auto' }, { description: '  ' }]) {
      assert.deepEqual(descriptionOption(config(a)), { kind: 'auto' }, JSON.stringify(a));
      assert.equal(tableOption(config(a)), true);
    }
  });

  it('takes a fixed description, none, and no table', () => {
    assert.deepEqual(descriptionOption(config({ description: 'Heat pump flow and return' })), {
      kind: 'text',
      text: 'Heat pump flow and return',
    });
    assert.deepEqual(descriptionOption(config({ description: false })), { kind: 'none' });
    assert.equal(tableOption(config({ table: false })), false);
  });

  it('rejects options of the wrong type', () => {
    assert.throws(() => config('auto'), /^Error: accessibility: expected a mapping \(description, table\)$/);
    assert.throws(() => config({ description: 3 }), /^Error: accessibility.description: auto, a text or false$/);
    assert.throws(() => config({ description: true }), /accessibility.description/);
    assert.throws(() => config({ table: 'yes' }), /^Error: accessibility.table: true or false$/);
  });
});

describe('highlight', () => {
  const withHighlight = (highlight: unknown): unknown => ({ data: {}, marks: [], highlight });

  it('reads series and none, false as none, nothing as the default', () => {
    const mode = (highlight: unknown) => highlightMode(parseCardConfig(withHighlight(highlight)));
    assert.equal(mode(undefined), undefined);
    assert.equal(mode('series'), 'series');
    assert.equal(mode('none'), 'none');
    assert.equal(mode(false), 'none');
  });

  it('rejects anything else', () => {
    for (const highlight of [true, 'all', 'Series', 0, ['series'], null]) {
      assert.throws(
        () => parseCardConfig(withHighlight(highlight)),
        /^Error: highlight: .* is not series or none$/,
        JSON.stringify(highlight),
      );
    }
    assert.throws(() => parseCardConfig(withHighlight(true)), /highlight: true is not series or none/);
  });
});

describe('interactions', () => {
  const config = (interactions: unknown, extra: Record<string, unknown> = {}): CardConfig =>
    parseCardConfig({ data: {}, marks: [], interactions, ...extra });

  it('defaults to more-info and pinning, without zoom, brush or sync', () => {
    for (const i of [undefined, null, {}]) {
      assert.deepEqual(
        interactionOptions(config(i)),
        { tap: 'more-info', pin: true, zoom: false, brush: false, sync: null },
        JSON.stringify(i),
      );
    }
  });

  it('reads every option; brush implies zoom, a number is a group name', () => {
    assert.deepEqual(
      interactionOptions(config({ tap: 'none', pin: false, zoom: 'x', brush: false, sync: ' living-room ' })),
      { tap: 'none', pin: false, zoom: true, brush: false, sync: 'living-room' },
    );
    assert.deepEqual(interactionOptions(config({ brush: true })), {
      tap: 'more-info',
      pin: true,
      zoom: true,
      brush: true,
      sync: null,
    });
    assert.equal(interactionOptions(config({ zoom: 'none', sync: 2 })).sync, '2');
    assert.equal(interactionOptions(config({ zoom: 'none' })).zoom, false);
  });

  it('rejects unknown options and values of the wrong type', () => {
    assert.throws(() => config('x'), /^Error: interactions: expected a mapping \(tap, pin, zoom, brush, sync\)$/);
    assert.throws(
      () => config({ zoom: 'x', pan: true }),
      /^Error: interactions: unknown option "pan" \(tap, pin, zoom, brush, sync\)$/,
    );
    assert.throws(
      () => config({ tap: 'toggle' }),
      /^Error: interactions.tap: more-info, none or an action \(\{action: navigate, navigation_path: \/energy\}\), not "toggle"$/,
    );
    assert.throws(() => config({ tap: {} }), /^Error: interactions.tap: an action such as \{action: navigate/);
    assert.throws(
      () => config({ tap: { action: 'fly' } }),
      /^Error: interactions.tap: the action is one of more-info, /,
    );
    const navigate = { action: 'navigate', navigation_path: '/energy' };
    assert.deepEqual(interactionOptions(config({ tap: navigate })).tap, navigate);
    assert.throws(() => config({ zoom: true }), /^Error: interactions.zoom: none or x, not true$/);
    assert.throws(() => config({ pin: 'yes' }), /^Error: interactions.pin: true or false$/);
    assert.throws(() => config({ brush: 1 }), /^Error: interactions.brush: true or false$/);
    for (const sync of ['', '  ', true, {}, Number.NaN])
      assert.throws(() => config({ sync }), /^Error: interactions.sync: a group name/, String(sync));
  });

  it('rejects zoom and brush on small multiples and on a definition; tap, pin and sync work there', () => {
    assert.throws(
      () => config({ zoom: 'x' }, { facet: { by: 'series' } }),
      /^Error: interactions.zoom: not with facet:/,
    );
    assert.throws(
      () => config({ brush: true }, { definition: 'return {}' }),
      /^Error: interactions.brush: not with definition:/,
    );
    assert.doesNotThrow(() => config({ tap: 'none', pin: false, sync: 'a' }, { facet: { by: 'series' } }));
    assert.doesNotThrow(() => config({ zoom: 'none', sync: 'a' }, { definition: 'return {}' }));
  });
});

describe('legend', () => {
  const config = (color: unknown, legend?: unknown): CardConfig =>
    parseCardConfig({ data: {}, marks: [], color, legend });

  it('toggles series by default where a categorical legend is drawn', () => {
    assert.equal(legendToggle(config({ legend: true })), true);
    assert.equal(legendToggle(config({ domain: ['a', 'b'], legend: { label: 'rooms' } }, { toggle: true })), true);
    assert.equal(legendToggle(config({ legend: true }, { toggle: false })), false);
    assert.equal(legendToggle(config({ range: ['#fff'] })), false, 'no legend');
    assert.equal(legendToggle(config({ type: 'continuous', legend: true })), false, 'a gradient legend has no items');
    assert.equal(legendToggle(config(undefined)), false);
  });

  it('rejects anything but a mapping with toggle', () => {
    assert.throws(() => config({ legend: true }, true), /^Error: legend: expected a mapping \(toggle\)$/);
    assert.throws(
      () => config({ legend: true }, { label: 'x' }),
      /^Error: legend: unknown option "label" \(toggle; the legend itself is color.legend\)$/,
    );
    assert.throws(() => config({ legend: true }, { toggle: 'yes' }), /^Error: legend.toggle: true or false$/);
  });
});

describe('pie', () => {
  const pie = (o: unknown = {}, extra: object = {}): CardConfig =>
    parseCardConfig({ data: { e: { statistics: 'sensor.e' } }, marks: [{ pie: o }], ...extra });

  it('takes a pie alone with its options', () => {
    assert.ok(isPieChart(pie()));
    assert.doesNotThrow(() =>
      pie({
        value: 'v',
        reduce: 'mean',
        inner: 0.6,
        center: 'total',
        labels: 'percent',
        sort: 'none',
        angles: [-90, 90],
        gap: 0,
        corner: 4,
      }),
    );
    assert.doesNotThrow(() => pie({ center: '= total.toFixed(0)', labels: false }));
    assert.doesNotThrow(() => pie({}, { interactions: { tap: 'none', pin: false } }));
    assert.equal(isPieChart(pie({}, { definition: 'return {}' })), false, 'a definition draws instead');
  });

  it('rejects other layers, facets and what needs a time axis', () => {
    const base = { data: { e: { statistics: 'sensor.e' } } };
    assert.throws(
      () => parseCardConfig({ ...base, marks: [{ pie: {} }, { lineY: { x: 't', y: 'v' } }] }),
      /^Error: pie: draws alone/,
    );
    assert.throws(() => pie({}, { facet: { by: 'series' } }), /^Error: pie: not with facet:/);
    assert.throws(() => pie({}, { interactions: { zoom: 'x' } }), /^Error: interactions.zoom: not with pie:/);
    assert.throws(() => pie({}, { interactions: { brush: true } }), /^Error: interactions.brush: not with pie:/);
    assert.throws(() => pie({}, { interactions: { sync: 'house' } }), /^Error: interactions.sync: not with pie:/);
  });

  it('rejects options of the wrong kind', () => {
    assert.throws(() => pie({ reduce: 'avg' }), /^Error: pie.reduce: sum, mean/);
    assert.throws(() => pie({ inner: 1 }), /^Error: pie.inner: a number from 0/);
    assert.throws(() => pie({ inner: '60%' }), /^Error: pie.inner/);
    assert.throws(() => pie({ center: 'sum' }), /^Error: pie.center: total, or an expression/);
    assert.throws(() => pie({ labels: true }), /^Error: pie.labels: percent, value, name or false/);
    assert.throws(() => pie({ sort: 'desc' }), /^Error: pie.sort: value or none/);
    assert.throws(() => pie({ angles: [90, -90] }), /^Error: pie.angles/);
    assert.throws(() => pie({ angles: [0, 400] }), /^Error: pie.angles/);
    assert.throws(() => pie({ gap: -1 }), /^Error: pie.gap: a number from 0/);
    assert.throws(() => pie({ corner: 'round' }), /^Error: pie.corner/);
  });
});

describe('gauge', () => {
  const gauge = (o: unknown = {}, extra: object = {}): CardConfig =>
    parseCardConfig({ data: { e: { state: 'sensor.e' } }, marks: [{ gauge: o }], ...extra });

  it('takes a gauge alone with its options', () => {
    assert.equal(polarMark(gauge()), 'gauge');
    assert.equal(isPieChart(gauge()), false);
    assert.doesNotThrow(() =>
      gauge({
        value: 'v',
        reduce: 'sum',
        min: -5000,
        max: 5000,
        base: 0,
        steps: { '-5000': '#60a5fa', 0: '#34d399', 3000: '#f87171' },
        needle: true,
        angles: [-135, 135],
        inner: 0.8,
        center: false,
        labels: false,
        limits: true,
        corner: 'full',
      }),
    );
    assert.doesNotThrow(() => gauge({ max: "= Number(hass.states['sensor.f'].state)", center: '= rings.length' }));
    assert.doesNotThrow(() => gauge({ max: { door: 100, 'sensor.leak': '= 50' }, corner: 4 }));
  });

  it('rejects other layers and what needs a time axis, as a pie does', () => {
    assert.throws(
      () => parseCardConfig({ data: { e: { state: 'sensor.e' } }, marks: [{ gauge: {} }, { pie: {} }] }),
      /^Error: gauge: draws alone/,
    );
    assert.throws(() => gauge({}, { interactions: { sync: 'house' } }), /^Error: interactions.sync: not with gauge:/);
  });

  it('rejects scales, steps and switches of the wrong kind', () => {
    assert.throws(() => gauge({ max: '100' }), /^Error: gauge.max: a number, an expression/);
    assert.throws(() => gauge({ min: { door: 'low' } }), /^Error: gauge.min/);
    assert.throws(() => gauge({ min: 10, max: 10 }), /^Error: gauge: min \(10\) must be below max \(10\)$/);
    assert.throws(() => gauge({ max: 10, base: 20 }), /^Error: gauge.base: 20 is outside the scale/);
    assert.throws(() => gauge({ steps: ['#f00'] }), /^Error: gauge.steps: \{from: color\}/);
    assert.throws(() => gauge({ steps: { low: '#f00' } }), /^Error: gauge.steps/);
    assert.throws(() => gauge({ steps: {} }), /^Error: gauge.steps/);
    assert.throws(() => gauge({ needle: 'yes' }), /^Error: gauge.needle: true or false/);
    assert.throws(() => gauge({ center: 'total' }), /^Error: gauge.center: value, an expression/);
    assert.throws(() => gauge({ corner: 'round' }), /^Error: gauge.corner: full or a number/);
    assert.throws(() => gauge({ reduce: 'avg' }), /^Error: gauge.reduce: sum, mean/);
    assert.throws(() => gauge({ angles: [0, 400] }), /^Error: gauge.angles/);
  });
});
