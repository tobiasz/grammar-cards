// A home dashboard for a screen recording: four cards in one `range` group, the energy chart with the buttons, and
// the three charts in one `sync` group (the moment pointed at in one shows in all three). Fed by the fake home of
// demo/home-hass.js: a year of a made-up house with a heat pump, solar panels and an electric car.
// The page loads the built cards, so run `npm run build` after changing src/.
//
//   npm install && npm run build && python3 -m http.server 8765   →   http://localhost:8765/demo/home.html
//   ?theme=light for Home Assistant's light theme; the dark one by default.
//
// Icons come from the Material Design Icons package on jsdelivr (as Home Assistant draws them); offline the cards
// show none. When every card has drawn (or failed), <html data-ready="true"> is set, for screenshot tools.

import { createHomeHass } from './home-hass.js';
import '../dist/chart-grammar-card.js';
import '../dist/table-grammar-card.js';

const GROUP = 'home';

// The buttons: each sets the range of every card below and how fine their data is (statistics by the hour, the
// day or the month; history in buckets of 10 minutes to a week).
const OPTIONS = [
  { span: '24h', label: '24 h', period: 'hour', resample: '10min' },
  { span: { length: '7d', end: 'day' }, label: '7 days', period: 'day', resample: '1h' },
  { span: { length: '30d', end: 'day' }, label: '30 days', period: 'day', resample: '6h' },
  { span: { length: '12mo', end: 'month' }, label: 'Year', period: 'month', resample: '1w' },
];

const GRID = {
  type: 'custom:chart-grammar-card',
  name: 'Grid',
  icon: 'mdi:transmission-tower',
  span: '24h',
  height: 210,
  range: { group: GROUP, options: OPTIONS },
  interactions: { sync: GROUP },
  data: {
    grid: {
      statistics: { bought: 'sensor.grid_import_energy', sold: 'sensor.grid_export_energy' },
      period: 'hour',
      stat: 'change',
      transform: { sold: '-v' },
    },
  },
  marks: [
    { barY: { data: 'grid', x: 't', y: 'bought', label: 'bought', inset: 0.5, radius: 2, unit: 'kWh', precision: 1 } },
    {
      barY: {
        data: 'grid',
        x: 't',
        y: 'sold',
        label: 'sold',
        inset: 0.5,
        radius: 2,
        unit: 'kWh',
        precision: 1,
        tooltip: "= 'sold: ' + fmt(-d.sold, 1) + ' kWh'",
      },
    },
    { ruleY: { values: [0], stroke: '#9ca3af', strokeOpacity: 0.5, decorative: true } },
  ],
  color: { domain: ['bought', 'sold'], range: ['#60a5fa', '#fbbf24'], legend: true },
  scales: { y: { format: "= fmt(Math.abs(v), 1) + ' kWh'" } },
};

const DEVICES = {
  type: 'custom:table-grammar-card',
  name: 'Where the energy went',
  icon: 'mdi:home-lightning-bolt-outline',
  span: '24h',
  range: { group: GROUP },
  data: {
    devices: {
      statistics: [
        'sensor.heat_pump_energy',
        'sensor.car_charger_energy',
        'sensor.washer_energy',
        'sensor.dishwasher_energy',
        'sensor.oven_energy',
        'sensor.other_energy',
      ],
      period: 'hour',
      stat: 'change',
      names: {
        'sensor.heat_pump_energy': 'Heat pump',
        'sensor.car_charger_energy': 'Car charger',
        'sensor.washer_energy': 'Washer',
        'sensor.dishwasher_energy': 'Dishwasher',
        'sensor.oven_energy': 'Oven',
        'sensor.other_energy': 'Everything else',
      },
      pipeline: [
        { groupBy: { by: 'series', outputs: { kwh: { value: 'v', reduce: 'sum' } } } },
        { normalize: { value: 'kwh', as: 'share' } },
      ],
    },
  },
  columns: [
    { value: 'series', label: 'Device' },
    { value: 'kwh', label: 'Energy', unit: 'kWh', precision: 1, aggregate: 'sum', strong: true },
    { value: '= d.share * 100', id: 'share', label: 'Share', unit: '%', precision: 0, hide_below: 360 },
    {
      value: '= d.kwh / Math.max(1, (Math.min(range.end, range.now) - range.start) / 864e5)',
      id: 'per_day',
      label: 'Per day',
      unit: 'kWh',
      precision: 1,
      aggregate: 'sum',
      hide_below: 420,
    },
  ],
  sort: { by: 'kwh', order: 'desc' },
  footer: true,
};

const POWER = {
  type: 'custom:chart-grammar-card',
  name: 'Solar and house',
  icon: 'mdi:solar-power-variant',
  span: '24h',
  height: 190,
  range: { group: GROUP },
  interactions: { sync: GROUP },
  header: [
    { entity: 'sensor.solar_power', name: 'solar', unit: 'kW', precision: 2, transform: 'v / 1000' },
    { entity: 'sensor.house_power', name: 'house', unit: 'kW', precision: 2, transform: 'v / 1000' },
  ],
  data: {
    power: {
      history: { solar: 'sensor.solar_power', house: 'sensor.house_power' },
      resample: '10min',
      transform: 'v / 1000',
      units: { solar: 'kW', house: 'kW' },
    },
  },
  marks: [
    {
      differenceY: {
        data: 'power',
        x: 't',
        y1: 'house',
        y2: 'solar',
        positiveFill: '#fbbf24',
        negativeFill: '#60a5fa',
        fillOpacity: 0.3,
        stroke: '#f59e0b',
        comparisonStroke: '#60a5fa',
        strokeWidth: 1.5,
        precision: 2,
      },
    },
  ],
  scales: { y: { domain: [0, null], format: { unit: 'kW', precision: 1 } } },
};

const CLIMATE = {
  type: 'custom:chart-grammar-card',
  name: 'Temperature',
  icon: 'mdi:home-thermometer-outline',
  span: '24h',
  height: 190,
  range: { group: GROUP },
  interactions: { sync: GROUP },
  header: [
    { entity: 'sensor.living_room_temperature', name: 'indoor', precision: 1 },
    { entity: 'sensor.outdoor_temperature', name: 'outdoor', precision: 1 },
  ],
  data: {
    temperature: {
      history: { indoor: 'sensor.living_room_temperature', outdoor: 'sensor.outdoor_temperature' },
      resample: '10min',
      units: { indoor: '°C', outdoor: '°C' },
    },
  },
  marks: [
    {
      lineY: {
        data: 'temperature',
        x: 't',
        y: 'outdoor',
        stroke: '#60a5fa',
        strokeWidth: 1.5,
        curve: 'smooth',
        label: 'outdoor',
        unit: '°C',
        precision: 1,
      },
    },
    {
      lineY: {
        data: 'temperature',
        x: 't',
        y: 'indoor',
        stroke: '#fb923c',
        strokeWidth: 2,
        curve: 'smooth',
        label: 'indoor',
        unit: '°C',
        precision: 1,
      },
    },
  ],
  scales: { y: { format: { unit: '°C', precision: 0 } } },
};

// Stand-ins for Home Assistant's elements (as in demo.js), with icons this time.
class HaCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = `<style>
      :host {
        display: block; position: relative; box-sizing: border-box;
        background: var(--ha-card-background, var(--card-background-color, #fff));
        color: var(--primary-text-color);
        border-radius: var(--ha-card-border-radius, 12px);
        border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color, #e0e0e0));
        box-shadow: var(--ha-card-box-shadow, none);
        padding: var(--ha-card-padding, 0);
      }
    </style><slot></slot>`;
  }
}

const ICONS = 'https://cdn.jsdelivr.net/npm/@mdi/svg@7.4.47/svg/';
const paths = new Map();

// The icon's path from the package's SVG file, drawn in the current color (only the path is kept).
function iconPath(name) {
  if (!paths.has(name)) {
    paths.set(
      name,
      fetch(`${ICONS}${encodeURIComponent(name)}.svg`)
        .then((r) => (r.ok ? r.text() : ''))
        .then(
          (text) =>
            new DOMParser().parseFromString(text, 'image/svg+xml').querySelector('path')?.getAttribute('d') ?? '',
        )
        .catch(() => ''),
    );
  }
  return paths.get(name);
}

class HaIcon extends HTMLElement {
  static observedAttributes = ['icon'];

  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = `<style>
      :host { display: inline-flex; width: var(--mdc-icon-size, 24px); height: var(--mdc-icon-size, 24px); }
      svg { width: 100%; height: 100%; fill: currentColor; }
    </style><svg viewBox="0 0 24 24" aria-hidden="true"><path></path></svg>`;
  }

  attributeChangedCallback() {
    const icon = this.getAttribute('icon') || '';
    this.title = icon;
    const path = this.shadowRoot.querySelector('path');
    path.removeAttribute('d');
    if (!icon.startsWith('mdi:')) return;
    iconPath(icon.slice(4)).then((d) => {
      if (d && this.getAttribute('icon') === icon) path.setAttribute('d', d);
    });
  }

  set icon(value) {
    this.setAttribute('icon', value);
  }
}

if (!customElements.get('ha-card')) customElements.define('ha-card', HaCard);
if (!customElements.get('ha-icon')) customElements.define('ha-icon', HaIcon);

// Resolves when the card shows its chart or table, or an error.
function drawn(card, selector, content) {
  return new Promise((resolve) => {
    const started = performance.now();
    const check = () => {
      const box = card.shadowRoot && card.shadowRoot.querySelector(selector);
      if (box && box.classList.contains('error')) resolve(false);
      else if (box && box.querySelector(content)) resolve(true);
      else if (performance.now() - started > 20000) resolve(false);
      else setTimeout(check, 50);
    };
    check();
  });
}

function mount(slot, config, hass) {
  const tag = config.type.replace('custom:', '');
  const card = document.createElement(tag);
  card.setConfig(config);
  document.getElementById(slot).append(card);
  card.hass = hass;
  return tag === 'table-grammar-card' ? drawn(card, '.table', 'table') : drawn(card, '.chart', 'svg, canvas');
}

async function main() {
  const light = new URLSearchParams(location.search).get('theme') === 'light';
  document.body.classList.toggle('light', light);
  const { hass } = createHomeHass({ dark: !light });
  const results = await Promise.all([
    mount('grid', GRID, hass),
    mount('devices', DEVICES, hass),
    mount('power', POWER, hass),
    mount('climate', CLIMATE, hass),
  ]);
  const bad = results.filter((ok) => !ok).length;
  if (bad) document.getElementById('status').textContent = `${bad} of ${results.length} cards failed, see the console.`;
  document.documentElement.dataset.ready = 'true';
}

main().catch((e) => {
  document.getElementById('status').textContent = `Demo failed: ${e.message}`;
  console.error(e);
  document.documentElement.dataset.ready = 'true';
});
