// Keeps the documented table cards working: every examples/*.yaml and every complete card (a ```yaml block with
// `type: custom:table-grammar-card`) in README.md is parsed, loaded from the fake Home Assistant with every list item
// (as the card's feed loads them) and turned into a table with rows, in English and in Polish.

import { load } from 'js-yaml';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createFormatter } from '../../src/core/adapters/format.ts';
import { type Hass, homeAssistantEntities, homeAssistantHistory } from '../../src/core/adapters/home-assistant.ts';
import { tanstackTransforms } from '../../src/core/adapters/tanstack/transforms.ts';
import { loadDatasets } from '../../src/core/application/load-datasets.ts';
import { chartWindow } from '../../src/core/domain/time.ts';
import { tableModel } from '../../src/table/adapters/table-model.ts';
import { parseTableConfig } from '../../src/table/domain/config.ts';
import { createFakeHass } from '../fixtures/fake-hass.js';

const ROOT = new URL('../../hacs/table-grammar-card/', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), 'utf8');
// A fixed clock: Sunday 2026-12-06, 14:45 in Warsaw.
const NOW = Date.parse('2026-12-06T13:45:00Z');
const CARD = /^type:\s*custom:table-grammar-card\s*$/m;

const examples = readdirSync(new URL('examples/', ROOT)).filter((f) => f.endsWith('.yaml')).sort();
const readme = [...read('README.md').matchAll(/^```yaml\n([\s\S]*?)^```/gm)]
  .map((m, i) => ({ name: `README.md, card ${i + 1}`, yaml: m[1] ?? '' }))
  .filter((c) => CARD.test(c.yaml));
const cards = [...examples.map((f) => ({ name: `examples/${f}`, yaml: read(`examples/${f}`) })), ...readme];

describe('documented table cards', () => {
  it('has examples and a quick start', () => {
    assert.ok(examples.length >= 2, examples.join(', '));
    assert.equal(readme.length, 1);
  });

  for (const { name, yaml } of cards) {
    it(`${name} draws a table with rows`, async () => {
      const spec = parseTableConfig(load(yaml));
      for (const language of ['en', 'pl']) {
        const hass = createFakeHass({ now: NOW, language }) as unknown as Hass;
        const data = await loadDatasets(spec.config.data, chartWindow(spec.config, NOW), {
          source: homeAssistantHistory(hass), entities: homeAssistantEntities(hass), labels: createFormatter(hass.locale),
          transforms: tanstackTransforms, hass, items: 'all',
        });
        const rows = data[spec.dataset] ?? [];
        assert.ok(rows.length, `${name}: no rows in ${spec.dataset}`);
        const model = tableModel({
          spec, rows, fmt: createFormatter(hass.locale), hass, range: chartWindow(spec.config, NOW), sorting: null,
          toggled: new Map(), hidden: new Set(), now: NOW,
        });
        assert.equal(model.empty, null);
        const leaves = model.groups ? model.groups.flatMap((g) => g.rows) : model.rows;
        assert.ok(leaves.length, `${name}: no rows shown`);
        // Every shown column has a label and some text: a field name with a typo would write nothing.
        model.columns.forEach((c, i) => {
          assert.ok(c.label, `${name}: column ${c.id} has no label`);
          assert.ok(leaves.some((r) => r.cells[i]?.text), `${name}: column ${c.id} is empty`);
        });
        if (model.footer) assert.ok(model.footer.cells.some((c) => c.text), `${name}: an empty footer`);
      }
    });
  }

  it('writes the bills example in Polish: dates, amounts with grouped thousands, the counts', async () => {
    const spec = parseTableConfig(load(read('examples/energy-bills.yaml')));
    const hass = createFakeHass({ now: NOW, language: 'pl' }) as unknown as Hass;
    const data = await loadDatasets(spec.config.data, chartWindow(spec.config, NOW), {
      source: homeAssistantHistory(hass), entities: homeAssistantEntities(hass), labels: createFormatter(hass.locale),
      transforms: tanstackTransforms, hass, items: 'all',
    });
    const model = tableModel({
      spec, rows: data[spec.dataset] ?? [], fmt: createFormatter(hass.locale), hass, range: null, sorting: null,
      toggled: new Map(), hidden: new Set(), now: NOW,
    });
    assert.deepEqual(model.groups?.map((g) => [g.label, g.count, g.expanded]), [['2026', '12 bills', true], ['2025', '12 bills', false], ['2024', '11 bills', false]]);
    assert.deepEqual(model.groups?.[0]?.rows[0]?.cells.map((c) => c.text), ['5.12.2026', 'E/2026/11', '308\u00a0kWh', '17,08\u00a0€', '91,32\u00a0€']);
    assert.match(model.footer?.cells[2]?.text ?? '', /^\d{1,2}\u00a0\d{3}\u00a0kWh$/);
  });
});
