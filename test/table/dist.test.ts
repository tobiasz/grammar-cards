// Smoke test of the built bundle (dist/table-grammar-card.js, as HACS installs it): loaded into the DOM shim, it
// registers the element, the card picker entry and window.tableGrammarCard, and draws a documented card from a list
// attribute. npm test builds the bundle first (pretest).

import { load } from 'js-yaml';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it, mock } from 'node:test';
import { CARD_TAG, GLOBAL_NAME, VERSION } from '../../src/table/names.ts';
import type { TableGrammarCard } from '../../src/table/ui/card.ts';
import '../fixtures/dom.ts';
import type { Element, ShadowRoot } from '../fixtures/dom.ts';
import { createFakeHass } from '../fixtures/fake-hass.js';

// The refresh timer is never fired here; held so the test ends.
Object.assign(globalThis, { setInterval: () => 1, clearInterval: () => {} });
// By URL: the bundle is JavaScript without types, and only its effects (the registrations) are used.
await import(new URL('../../dist/table-grammar-card.js', import.meta.url).href);
// A fixed clock: Sunday 2026-12-06, 14:45 in Warsaw.
const NOW = Date.parse('2026-12-06T13:45:00Z');
const page = window as unknown as Record<string, unknown> & { customCards?: { type: string }[] };

describe('dist/table-grammar-card.js', () => {
  it('registers the element, the card picker entry and the registry', () => {
    assert.ok(customElements.get(CARD_TAG), `<${CARD_TAG}> is defined`);
    assert.deepEqual(page.customCards?.map((c) => c.type), [CARD_TAG]);
    assert.deepEqual(page[GLOBAL_NAME], { version: VERSION }, 'the bundle is built from these sources (npm run build)');
  });

  it('draws a documented card', async () => {
    mock.method(Date, 'now', () => NOW);
    const Card = customElements.get(CARD_TAG) as typeof TableGrammarCard;
    const card = new Card();
    card.setConfig(load(readFileSync(new URL('../../hacs/table-grammar-card/examples/energy-by-year.yaml', import.meta.url), 'utf8')));
    card.hass = createFakeHass({ now: NOW, language: 'pl' }) as never;
    card.connectedCallback();
    await card._feed._loading;
    const box = (card.shadowRoot as unknown as ShadowRoot).querySelector('.table') ?? assert.fail('no table box');
    const rows = box.descendants().filter((e: Element) => e.tagName === 'TR');
    assert.equal(rows.length, 1 + 5 + 1, 'header, the last five years, the footer');
    assert.deepEqual(rows[1]?.children.map((c: Element) => c.textContent), ['2026', '3\u00a0217\u00a0kWh', '759,21\u00a0€', '0,236\u00a0€/kWh']);
    card.disconnectedCallback();
  });
});
