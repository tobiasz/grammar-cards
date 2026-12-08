// Keeps the documented table cards working: every examples/*.yaml and every complete card (a ```yaml block with
// `type: custom:table-grammar-card`) in README.md and AI.md (the guide for AI assistants) is parsed, loaded from the fake Home Assistant with every list item
// and the first forecast (as the card's feed loads them) and turned into a table with rows, in English and in Polish.
// Some examples are checked cell by cell, a card with time range buttons for each of them, and the demo page lists
// every example.

import { load } from 'js-yaml';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { createFormatter } from '../../src/core/adapters/format.ts';
import { type Hass, homeAssistantEntities, homeAssistantHistory } from '../../src/core/adapters/home-assistant.ts';
import { tanstackTransforms } from '../../src/core/adapters/tanstack/transforms.ts';
import { loadDatasets } from '../../src/core/application/load-datasets.ts';
import { applyRange, type RangeOption } from '../../src/core/domain/range.ts';
import { chartWindow } from '../../src/core/domain/time.ts';
import { type TableModel, tableModel } from '../../src/table/adapters/table-model.ts';
import { parseTableConfig } from '../../src/table/domain/config.ts';
import { VERSION } from '../../src/table/names.ts';
import { createFakeHass } from '../fixtures/fake-hass.js';
import { firstForecasts } from '../fixtures/pipeline.ts';

const ROOT = new URL('../../hacs/table-grammar-card/', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), 'utf8');
// A fixed clock: Sunday 2026-12-06, 14:45 in Warsaw.
const NOW = Date.parse('2026-12-06T13:45:00Z');
const CARD = /^type:\s*custom:table-grammar-card\s*$/m;

const examples = readdirSync(new URL('examples/', ROOT))
  .filter((f) => f.endsWith('.yaml'))
  .sort();
// The complete cards of a Markdown file: its ```yaml blocks with the card's type.
const cardsIn = (file: string): { name: string; yaml: string }[] =>
  [...read(file).matchAll(/^```yaml\n([\s\S]*?)^```/gm)]
    .map((m, i) => ({ name: `${file}, card ${i + 1}`, yaml: m[1] ?? '' }))
    .filter((c) => CARD.test(c.yaml));
const readme = cardsIn('README.md');
const guide = cardsIn('AI.md');
const cards = [...examples.map((f) => ({ name: `examples/${f}`, yaml: read(`examples/${f}`) })), ...readme, ...guide];

/** A card's table as the card draws it at NOW: its dataset's rows (list items, statistics, the first forecast). */
async function drawn(
  yaml: string,
  language: string,
  rows?: [],
  option: RangeOption | null = null,
): Promise<{ model: TableModel; rows: number }> {
  const spec = parseTableConfig(load(yaml));
  const hass = createFakeHass({ now: NOW, language }) as unknown as Hass;
  // A range button's span and period (core/domain/range.ts), as the card's feed fetches them.
  const config = applyRange(spec.config, option);
  const range = chartWindow(config, NOW);
  const data = await loadDatasets(config.data, range, {
    source: homeAssistantHistory(hass),
    entities: homeAssistantEntities(hass),
    labels: createFormatter(hass.locale),
    transforms: tanstackTransforms,
    hass,
    items: 'all',
    forecasts: await firstForecasts(hass, config.data),
  });
  const shown = rows ?? data[spec.dataset] ?? [];
  const model = tableModel({
    spec,
    rows: shown,
    fmt: createFormatter(hass.locale),
    hass,
    range,
    sorting: null,
    toggled: new Map(),
    hidden: new Set(),
    now: NOW,
  });
  return { model, rows: shown.length };
}

const leaves = (model: TableModel) => (model.groups ? model.groups.flatMap((g) => g.rows) : model.rows);
const texts = (model: TableModel, column: number): string[] => leaves(model).map((r) => r.cells[column]?.text ?? '');

describe('documented table cards', () => {
  it('has examples and a quick start', () => {
    assert.ok(examples.length >= 5, examples.join(', '));
    assert.ok(readme.length >= 1, 'no complete card in README.md');
  });

  it('has an AI guide for the version released, with its option reference and examples', () => {
    assert.equal(
      read('AI.md').match(/^For table-grammar-card (\S+?)\.\s/m)?.[1],
      VERSION,
      'AI.md names another version than src/table/names.ts',
    );
    assert.ok(guide.length >= 4, `only ${guide.length} complete cards in AI.md`);
  });

  for (const { name, yaml } of cards) {
    it(`${name} draws a table with rows`, async () => {
      for (const language of ['en', 'pl']) {
        const { model, rows } = await drawn(yaml, language);
        assert.ok(rows, `${name}: no rows in the dataset shown`);
        assert.equal(model.empty, null);
        assert.ok(leaves(model).length, `${name}: no rows shown`);
        // Every shown column has a label and some text: a field name with a typo would write nothing.
        model.columns.forEach((c, i) => {
          assert.ok(c.label, `${name}: column ${c.id} has no label`);
          assert.ok(
            leaves(model).some((r) => r.cells[i]?.text),
            `${name}: column ${c.id} is empty`,
          );
        });
        if (model.footer)
          assert.ok(
            model.footer.cells.some((c) => c.text),
            `${name}: an empty footer`,
          );
      }
      for (const option of parseTableConfig(load(yaml)).range?.options ?? []) {
        const { model } = await drawn(yaml, 'en', undefined, option);
        assert.ok(leaves(model).length, `${name}: no rows for the range button "${option.label}"`);
      }
    });
  }

  it('writes the bills example in Polish: dates, amounts with grouped thousands, the counts', async () => {
    const { model } = await drawn(read('examples/energy-bills.yaml'), 'pl');
    assert.deepEqual(
      model.groups?.map((g) => [g.label, g.count, g.expanded]),
      [
        ['2026', '12 bills', true],
        ['2025', '12 bills', false],
        ['2024', '11 bills', false],
      ],
    );
    assert.deepEqual(
      model.groups?.[0]?.rows[0]?.cells.map((c) => c.text),
      ['5.12.2026', 'E/2026/11', '308 kWh', '17,08 €', '91,32 €'],
    );
    assert.match(model.footer?.cells[2]?.text ?? '', /^\d{1,2} \d{3} kWh$/);
  });

  it('writes monthly statistics newest first, this year’s months without the year, with their totals', async () => {
    const { model } = await drawn(read('examples/energy-per-month.yaml'), 'en');
    assert.deepEqual(texts(model, 0), [
      'December',
      'November',
      'October',
      'September',
      'August',
      'July',
      'June',
      'May',
      'April',
      'March',
      'February',
      'January',
    ]);
    const sum = (column: number): number =>
      texts(model, column).reduce((s, t) => s + Number(t.replace(/[^\d]/g, '')), 0);
    assert.equal(model.footer?.label, 'Total');
    // The footer sums the values, the rows round them: at most half a kWh apart per month.
    const used = Number((model.footer?.cells[1]?.text ?? '').replace(/[^\d]/g, ''));
    assert.ok(Math.abs(used - sum(1)) <= 6, `${used} vs ${sum(1)}`);
    assert.match(model.footer?.cells[1]?.text ?? '', /^\d,\d{3} kWh$/);
  });

  it('writes the daily forecast: every day, the lowest low and the highest high below', async () => {
    const { model } = await drawn(read('examples/weather-forecast.yaml'), 'en');
    assert.equal(leaves(model).length, 7);
    assert.match(texts(model, 0)[0] ?? '', /^Sun 6 Dec$/);
    assert.ok(
      texts(model, 1).every((t) => /^[A-Z][a-z ]+$/.test(t)),
      texts(model, 1).join(', '),
    );
    const degrees = (t: string | undefined): number => Number.parseFloat(t ?? '');
    assert.equal(degrees(model.footer?.cells[2]?.text), Math.min(...texts(model, 2).map(degrees)));
    assert.equal(degrees(model.footer?.cells[3]?.text), Math.max(...texts(model, 3).map(degrees)));
    assert.equal(model.footer?.cells[1]?.text, '');
  });

  it('writes the next six pickups, tomorrow highlighted, and its own text without any', async () => {
    const yaml = read('examples/waste-collection.yaml');
    const { model, rows } = await drawn(yaml, 'en');
    assert.ok(rows > 6);
    assert.deepEqual(
      leaves(model).map((r) => r.cells.map((c) => c.text)),
      [
        ['Mon 7 Dec', 'Mixed waste', 'tomorrow'],
        ['Tue 8 Dec', 'Glass', 'in 2 days'],
        ['Thu 10 Dec', 'Plastic and metal', 'in 4 days'],
        ['Fri 11 Dec', 'Bio waste', 'in 5 days'],
        ['Wed 16 Dec', 'Paper', 'in 10 days'],
        ['Thu 17 Dec', 'Plastic and metal', 'in 11 days'],
      ],
    );
    assert.deepEqual(
      leaves(model)
        .slice(0, 2)
        .map((r) => [r.cells[2]?.strong, r.cells[2]?.color]),
      [
        [true, 'warning'],
        [false, null],
      ],
    );
    const { model: none } = await drawn(yaml, 'en', []);
    assert.equal(none.empty, 'No pickups planned');
  });
});

describe('demo page', () => {
  it('lists every table example', () => {
    const text = readFileSync(new URL('../../demo/examples.js', import.meta.url), 'utf8');
    const block = /export const TABLES = \[([^\]]*)\]/.exec(text)?.[1] ?? '';
    const listed = [...block.matchAll(/'([\w-]+\.yaml)'/g)].map((m) => m[1]).sort();
    assert.deepEqual(listed, examples, 'demo/examples.js TABLES must match examples/*.yaml');
  });
});
