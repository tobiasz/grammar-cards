// The table cards of the demo page, after the charts: every table example twice (light and dark theme), fed by the
// same deterministic fake Home Assistant. A module of its own, so the chart part of the page stays as it was; demo.js
// defines the stand-ins for Home Assistant's elements.
//
// When every table has drawn (or failed), <html data-tables-ready="true"> is set, for screenshot tools.

import { load } from 'js-yaml';
import { createFakeHass } from '../test/fixtures/fake-hass.js';
import '../dist/table-grammar-card.js';

// hacs/table-grammar-card/examples/*.yaml in page order (test/table/examples.test.ts checks that the list is complete).
const EXAMPLES = [
  'energy-bills.yaml',
  'energy-per-month.yaml',
  'energy-by-year.yaml',
  'weather-forecast.yaml',
  'waste-collection.yaml',
  'energy-in-range.yaml',
];

const hass = createFakeHass();
const status = document.getElementById('table-status');

async function fetchExample(file) {
  const res = await fetch(new URL(`../hacs/table-grammar-card/examples/${file}`, import.meta.url));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return load(await res.text());
}

function figure(grid, file) {
  const fig = document.createElement('figure');
  const caption = document.createElement('figcaption');
  caption.textContent = `examples/${file}`;
  fig.append(caption);
  grid.append(fig);
  return fig;
}

function failed(fig, error) {
  const box = document.createElement('div');
  box.className = 'failed';
  box.textContent = String(error && error.message ? error.message : error);
  fig.append(box);
  console.error(error);
}

// Resolves when the card shows a table or an error.
function drawn(card) {
  return new Promise((resolve) => {
    const started = performance.now();
    const check = () => {
      const box = card.shadowRoot && card.shadowRoot.querySelector('.table');
      if (box && box.classList.contains('error')) resolve(false);
      else if (box && box.querySelector('table')) resolve(true);
      else if (performance.now() - started > 15000) resolve(false);
      // A timer, not requestAnimationFrame: a headless browser draws no frames while nothing changes on screen.
      else setTimeout(check, 50);
    };
    check();
  });
}

async function main() {
  await Promise.all([customElements.whenDefined('ha-card'), customElements.whenDefined('ha-icon')]);
  // One request at a time: python's http.server drops connections beyond a small backlog.
  const configs = [];
  for (const file of EXAMPLES) {
    try {
      configs.push({ file, config: await fetchExample(file) });
    } catch (error) {
      configs.push({ file, error: new Error(`examples/${file}: ${error.message}`) });
    }
  }
  const waits = [];
  for (const id of ['table-light', 'table-dark']) {
    const grid = document.querySelector(`#${id} .grid`);
    for (const { file, config, error } of configs) {
      const fig = figure(grid, file);
      if (error) {
        failed(fig, error);
        waits.push(Promise.resolve(false));
        continue;
      }
      try {
        const card = document.createElement('table-grammar-card');
        card.setConfig(config);
        fig.append(card);
        // After the card is in the page, so `hide_below` compares its real width.
        card.hass = hass;
        waits.push(drawn(card));
      } catch (e) {
        failed(fig, e);
        waits.push(Promise.resolve(false));
      }
    }
  }
  const results = await Promise.all(waits);
  const bad = results.filter((ok) => !ok).length;
  status.textContent = bad
    ? `${bad} of ${results.length} tables failed, see the console.`
    : `${results.length} tables drawn.`;
  document.documentElement.dataset.tablesReady = 'true';
}

main().catch((e) => {
  status.textContent = `Demo failed: ${e.message}`;
  console.error(e);
  document.documentElement.dataset.tablesReady = 'true';
});
