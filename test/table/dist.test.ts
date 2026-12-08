// Smoke test of the built bundle (dist/table-grammar-card.js, as HACS installs it): loaded into the DOM shim, it
// registers the element, the card picker entry and window.tableGrammarCard, draws a documented card from a list
// attribute and follows the range buttons of a chart card from the other bundle. npm test builds the bundles first
// (pretest).

import { load } from 'js-yaml';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it, mock } from 'node:test';
import { CARD_TAG, GLOBAL_NAME, VERSION } from '../../src/table/names.ts';
import type { ChartGrammarCard } from '../../src/chart/ui/card.ts';
import type { TableGrammarCard } from '../../src/table/ui/card.ts';
import { captureChartMarkup, type Element, type ShadowRoot } from '../fixtures/dom.ts';
import { createFakeHass } from '../fixtures/fake-hass.js';

// The refresh timer is never fired here; held so the test ends.
Object.assign(globalThis, { setInterval: () => 1, clearInterval: () => {} });
captureChartMarkup();
// By URL: the bundle is JavaScript without types, and only its effects (the registrations) are used.
await import(new URL('../../dist/table-grammar-card.js', import.meta.url).href);
const example = (card: string, file: string): unknown =>
  load(readFileSync(new URL(`../../hacs/${card}/examples/${file}`, import.meta.url), 'utf8'));
// A fixed clock: Sunday 2026-12-06, 14:45 in Warsaw.
const NOW = Date.parse('2026-12-06T13:45:00Z');
const page = window as unknown as Record<string, unknown> & { customCards?: { type: string }[] };

describe('dist/table-grammar-card.js', () => {
  it('registers the element, the card picker entry and the registry', () => {
    assert.ok(customElements.get(CARD_TAG), `<${CARD_TAG}> is defined`);
    assert.deepEqual(
      page.customCards?.map((c) => c.type),
      [CARD_TAG],
    );
    assert.deepEqual(page[GLOBAL_NAME], { version: VERSION }, 'the bundle is built from these sources (npm run build)');
  });

  it('draws a documented card', async () => {
    mock.method(Date, 'now', () => NOW);
    const Card = customElements.get(CARD_TAG) as typeof TableGrammarCard;
    const card = new Card();
    card.setConfig(example('table-grammar-card', 'energy-by-year.yaml'));
    card.hass = createFakeHass({ now: NOW, language: 'pl' }) as never;
    card.connectedCallback();
    await card._feed._loading;
    const box = (card.shadowRoot as unknown as ShadowRoot).querySelector('.table') ?? assert.fail('no table box');
    const rows = box.descendants().filter((e: Element) => e.tagName === 'TR');
    assert.equal(rows.length, 1 + 5 + 1, 'header, the last five years, the footer');
    assert.deepEqual(
      rows[1]?.children.map((c: Element) => c.textContent),
      ['2026', '3\u00a0217\u00a0kWh', '759,21\u00a0€', '0,236\u00a0€/kWh'],
    );
    card.disconnectedCallback();
  });

  it('follows the range buttons of a chart card: the two bundles share the page\u2019s range groups', async () => {
    mock.method(Date, 'now', () => NOW);
    mock.method(console, 'warn', () => {});
    await import(new URL('../../dist/chart-grammar-card.js', import.meta.url).href);
    const Chart = customElements.get('chart-grammar-card') as typeof ChartGrammarCard;
    const Table = customElements.get(CARD_TAG) as typeof TableGrammarCard;
    const hass = createFakeHass({ now: NOW }) as never;
    const chart = new Chart();
    chart.setConfig(example('chart-grammar-card', 'energy-time-range.yaml'));
    chart.hass = hass;
    chart.connectedCallback();
    const table = new Table();
    table.setConfig(example('table-grammar-card', 'energy-in-range.yaml'));
    table.hass = hass;
    table.connectedCallback();
    await Promise.all([chart._loading, table._feed._loading]);
    const days = (): number => {
      const w = table._feed.window ?? assert.fail('no window');
      return Math.round((w.end - w.start) / 864e5);
    };
    assert.equal(days(), 7, 'its own span');
    // The chart's Year button (the shim drops element listeners for TanStack's host: pressed through the group).
    const year = chart._rangeSpec?.options.find((o) => o.label === 'Year') ?? assert.fail('no Year button');
    for (const expected of [365, 7]) {
      chart._rangeGroup?.pick(year);
      await new Promise((resolve) => setImmediate(resolve));
      await table._feed._loading;
      assert.equal(days(), expected, expected === 7 ? 'cleared' : 'the chart\u2019s range');
    }
    chart.disconnectedCallback();
    table.disconnectedCallback();
  });
});
