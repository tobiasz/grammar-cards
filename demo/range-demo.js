// The shared time range on the demo page: two charts and a table in one `range` group, as on a dashboard. The
// energy chart (examples/energy-time-range.yaml) has the buttons; the power chart and the energy table
// (table-grammar-card's examples/energy-in-range.yaml) follow them. They get a group of their own here, apart from
// the same examples in the grids above. demo.js defines the stand-ins for Home Assistant's elements.
//
// When the three cards have drawn (or failed), <html data-range-ready="true"> is set, for screenshot tools.

import { load } from 'js-yaml';
import { createFakeHass } from '../test/fixtures/fake-hass.js';
import '../dist/chart-grammar-card.js';
import '../dist/table-grammar-card.js';

const GROUP = 'demo';

// A card that only follows the group: the house power from history, its own span 24 h in 15-minute buckets.
const POWER = {
  type: 'custom:chart-grammar-card',
  name: 'House power',
  icon: 'mdi:home-lightning-bolt',
  span: '24h',
  range: { group: GROUP },
  data: { power: { history: 'sensor.house_power', resample: '15min', transform: 'v / 1000', unit: 'kW' } },
  marks: [
    {
      areaY: { data: 'power', x: 't', y: 'v', fill: '#60a5fa', gradient: [0.35, 0], curve: 'smooth', decorative: true },
    },
    {
      lineY: {
        data: 'power',
        x: 't',
        y: 'v',
        stroke: '#60a5fa',
        strokeWidth: 1.5,
        curve: 'smooth',
        label: 'house',
        precision: 2,
      },
    },
  ],
  scales: { y: { domain: [0, null], format: { unit: 'kW', precision: 1 } } },
};

const hass = createFakeHass();
const status = document.getElementById('range-status');

async function fetchExample(card, file) {
  const res = await fetch(new URL(`../hacs/${card}/examples/${file}`, import.meta.url));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const config = load(await res.text());
  return { ...config, range: { ...config.range, group: GROUP } };
}

// Resolves when the card shows its chart or table, or an error.
function drawn(card, selector, content) {
  return new Promise((resolve) => {
    const started = performance.now();
    const check = () => {
      const box = card.shadowRoot && card.shadowRoot.querySelector(selector);
      if (box && box.classList.contains('error')) resolve(false);
      else if (box && box.querySelector(content)) resolve(true);
      else if (performance.now() - started > 15000) resolve(false);
      else setTimeout(check, 50);
    };
    check();
  });
}

async function main() {
  await Promise.all([customElements.whenDefined('ha-card'), customElements.whenDefined('ha-icon')]);
  const grid = document.querySelector('#range .grid');
  const cards = [
    {
      tag: 'chart-grammar-card',
      caption: 'examples/energy-time-range.yaml',
      config: await fetchExample('chart-grammar-card', 'energy-time-range.yaml'),
    },
    { tag: 'chart-grammar-card', caption: 'range: {group: demo} (history)', config: POWER },
    {
      tag: 'table-grammar-card',
      caption: 'examples/energy-in-range.yaml',
      config: await fetchExample('table-grammar-card', 'energy-in-range.yaml'),
    },
  ];
  const waits = cards.map(({ tag, caption, config }) => {
    const fig = document.createElement('figure');
    const text = document.createElement('figcaption');
    text.textContent = caption;
    fig.append(text);
    grid.append(fig);
    const card = document.createElement(tag);
    card.setConfig(config);
    fig.append(card);
    card.hass = hass;
    return tag === 'table-grammar-card' ? drawn(card, '.table', 'table') : drawn(card, '.chart', 'svg, canvas');
  });
  const results = await Promise.all(waits);
  const bad = results.filter((ok) => !ok).length;
  status.textContent = bad
    ? `${bad} of ${results.length} cards failed, see the console.`
    : 'Press a button of the energy chart.';
  document.documentElement.dataset.rangeReady = 'true';
}

main().catch((e) => {
  status.textContent = `Demo failed: ${e.message}`;
  console.error(e);
  document.documentElement.dataset.rangeReady = 'true';
});
