// The table card element (src/table/ui/card.ts) in a minimal DOM (fixtures/dom.ts) with a fake Home Assistant that
// has list entities: the table drawn from a list attribute in the user's locale, sorting and group toggles from the
// keyboard-reachable buttons (the focus kept through every draw), columns hidden at a narrow width with their values
// under the row (on the frame after a resize), aggregates of a first column beside the label, and the error view and
// badge.

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { Hass } from '../../../src/core/adapters/home-assistant.ts';
import { rangeGroups, setRangeStorage } from '../../../src/core/ui/range.ts';
import type { CardConfig } from '../../../src/table/domain/config.ts';
import type { TableGrammarCard } from '../../../src/table/ui/card.ts';
import { type Element, focus, frames, runFrames, type ShadowRoot } from '../../fixtures/dom.ts';
import { createFakeHass } from '../../fixtures/fake-hass.js';

const { CARD_TAG, GLOBAL_NAME, VERSION } = await import('../../../src/table/names.ts');
await import('../../../src/table/index.ts');
const Card = customElements.get(CARD_TAG) as typeof TableGrammarCard;

// The refresh timer is never fired here; held so a test file ends.
Object.assign(globalThis, { setInterval: () => 1, clearInterval: () => {} });

// A fixed clock: Sunday 2026-12-06, 14:45 in Warsaw.
const NOW = Date.parse('2026-12-06T13:45:00Z');

const BILLS: CardConfig = {
  name: 'Energy bills',
  icon: 'mdi:receipt-text-outline',
  data: { bills: { list: 'sensor.energy_bills', attribute: 'bills', fields: { t: 'issued' } } },
  columns: [
    { value: 't', label: 'Wystawiona', format: 'd.MM.yyyy' },
    { value: 'number', label: 'Numer', hide_below: 520 },
    { value: 'energy', label: 'Energia', unit: 'kWh', precision: 0, aggregate: 'sum' },
    { value: 'vat', label: 'VAT', unit: '€', precision: 2, aggregate: 'sum', hide_below: 440 },
    {
      value: 'gross',
      label: 'Kwota',
      unit: '€',
      precision: 2,
      aggregate: 'sum',
      strong: true,
      color: "= d.paid ? null : 'error'",
    },
  ],
  sort: { by: 't', order: 'desc' },
  group_by: { by: 'year', open: 'first', count: ['faktura', 'faktury', 'faktur'] },
  footer: true,
  digit_grouping: 'always',
};

const cards: TableGrammarCard[] = [];
afterEach(() => {
  for (const c of cards.splice(0)) c.disconnectedCallback();
  mock.restoreAll();
});

async function drawn(
  config: CardConfig,
  hass: Hass = createFakeHass({ now: NOW, language: 'pl' }) as unknown as Hass,
): Promise<TableGrammarCard> {
  mock.method(Date, 'now', () => NOW);
  const card = new Card();
  cards.push(card);
  card.setConfig(config);
  card.hass = hass;
  card.connectedCallback();
  await card._feed._loading;
  return card;
}

const box = (card: TableGrammarCard): Element =>
  (card.shadowRoot as unknown as ShadowRoot).querySelector('.table') ?? assert.fail('no .table');
const all = (root: Element, tag: string): Element[] =>
  root.descendants().filter((e) => e.tagName === tag.toUpperCase());
/** Every row of the table: its cells' texts (header cells too). */
const rows = (card: TableGrammarCard, section = 'tbody'): string[][] =>
  all(box(card), section)
    .flatMap((s) => all(s, 'tr'))
    .map((tr) => tr.children.map((cell) => cell.textContent));
const button = (card: TableGrammarCard, label: string): Element =>
  all(box(card), 'button').find((b) => b.textContent.startsWith(label)) ?? assert.fail(`no button ${label}`);

describe('table card', () => {
  it('registers the element, its card picker entry and the version', () => {
    assert.ok(customElements.get(CARD_TAG));
    const page = window as unknown as Record<string, unknown> & { customCards?: { type: string }[] };
    assert.deepEqual(
      page.customCards?.map((c) => c.type),
      [CARD_TAG],
    );
    assert.deepEqual(page[GLOBAL_NAME], { version: VERSION });
    assert.doesNotThrow(() => new Card().setConfig(Card.getStubConfig()));
  });

  it("the card picker's stub draws the home's own energy meter: its last 7 days and their total, in Polish", async () => {
    const hass = createFakeHass({ now: NOW, language: 'pl' }) as unknown as Hass;
    const card = await drawn(Card.getStubConfig(hass, ['light.hall'], []), hass);
    assert.equal(card._spec?.config.name, 'House energy');
    const head = all(box(card), 'th').filter((th) => th.getAttribute('scope') === 'col');
    assert.deepEqual(
      head.map((th) => th.textContent.trim()),
      ['Dzień', 'Energia'],
    );
    const days = rows(card);
    assert.equal(days.length, 7);
    assert.match(days[0]?.[0] ?? '', /6\.12\.2026/);
    assert.match(days[0]?.[1] ?? '', /^\d+,\d\s?kWh$/);
    assert.equal(rows(card, 'tfoot').length, 1);
  });

  it('draws a list attribute as a table: groups by year, newest first, the footer, all in Polish', async () => {
    const card = await drawn(BILLS);
    const table = all(box(card), 'table')[0] ?? assert.fail('no table');
    assert.equal(table.getAttribute('aria-label'), 'Energy bills');
    const head = all(table, 'th').filter((th) => th.getAttribute('scope') === 'col');
    assert.deepEqual(
      head.map((th) => th.textContent),
      ['Wystawiona', 'Numer', 'Energia', 'VAT', 'Kwota'],
    );
    assert.deepEqual(
      head.map((th) => th.getAttribute('aria-sort')),
      ['descending', null, null, null, null],
    );
    const body = rows(card);
    // 2026 (12 bills) is open, 2025 and 2024 are closed.
    assert.equal(body.length, 1 + 12 + 2);
    assert.deepEqual(body[0]?.slice(0, 1), ['2026 12 faktur']);
    assert.deepEqual(body[1], ['5.12.2026', 'E/2026/11', '308\u00a0kWh', '17,08\u00a0€', '91,32\u00a0€']);
    assert.deepEqual(body.at(-1)?.[0], '2024 11 faktur');
    const footer = rows(card, 'tfoot')[0] ?? assert.fail('no footer');
    assert.equal(footer[0], 'Razem');
    assert.match(
      footer.at(-1) ?? '',
      /^\d\u00a0\d{3},\d{2}\u00a0€$/,
      'thousands grouped always, even with four digits',
    );
    // The unpaid bill in the error color, every amount bold.
    const first = all(all(box(card), 'tbody')[0] ?? assert.fail(), 'tr')[1] ?? assert.fail();
    const amount = first.children.at(-1);
    assert.equal(amount?.style.getPropertyValue('color'), 'var(--error-color, #db4437)');
    assert.match(amount?.className ?? '', /\bstrong\b/);
    assert.equal(first.children[0]?.tagName, 'TH', 'the first cell heads its row');
    const toggles = all(box(card), 'button').filter((b) => b.className === 'toggle');
    assert.deepEqual(
      toggles.map((b) => b.getAttribute('aria-expanded')),
      ['true', 'false', 'false'],
    );
    assert.ok(card.getCardSize() > 3);
  });

  it('sorts by a header click, the focus staying on that header', async () => {
    const card = await drawn({ ...BILLS, group_by: undefined, footer: false, limit: 4 });
    assert.deepEqual(
      rows(card).map((r) => r[1]),
      ['E/2026/11', 'E/2026/10', 'E/2026/09', 'E/2026/08'],
    );
    button(card, 'Energia').dispatch('click');
    const sorted = rows(card).map((r) => Number.parseInt(r[2] ?? '', 10));
    assert.deepEqual(
      sorted,
      [...sorted].sort((a, b) => b - a),
      'numbers: the largest first',
    );
    assert.equal(sorted.length, 4, 'only the rows `limit` kept');
    const header = all(box(card), 'th').find((th) => th.textContent === 'Energia');
    assert.equal(header?.getAttribute('aria-sort'), 'descending');
    assert.equal(focus.element, button(card, 'Energia'), 'the new table\u2019s button has the focus');
    button(card, 'Energia').dispatch('click');
    assert.equal(
      all(box(card), 'th')
        .find((th) => th.textContent === 'Energia')
        ?.getAttribute('aria-sort'),
      'ascending',
    );
  });

  it('opens and closes a group from its heading', async () => {
    const card = await drawn(BILLS);
    button(card, '2025').dispatch('click');
    assert.equal(button(card, '2025').getAttribute('aria-expanded'), 'true');
    assert.equal(rows(card).length, 1 + 12 + 1 + 12 + 1);
    assert.equal(focus.element, button(card, '2025'));
    button(card, '2026').dispatch('click');
    assert.equal(rows(card).length, 1 + 1 + 12 + 1);
    // A refresh keeps what the user opened and closed.
    card._render();
    assert.deepEqual(
      all(box(card), 'button')
        .filter((b) => b.className === 'toggle')
        .map((b) => b.getAttribute('aria-expanded')),
      ['false', 'true', 'false'],
    );
  });

  it('hides hide_below columns on a narrow card and writes their values under each row', async () => {
    const card = await drawn(BILLS);
    card._resized(390);
    const head = all(box(card), 'th')
      .filter((th) => th.getAttribute('scope') === 'col')
      .map((th) => th.textContent);
    assert.deepEqual(head, ['Wystawiona', 'Energia', 'Kwota']);
    const body = rows(card);
    assert.deepEqual(body[0], ['2026 12 faktur', body[0]?.[1], body[0]?.[2]]);
    assert.match(body[1]?.[0] ?? '', /^VAT/, 'the heading\u2019s hidden aggregate in its line');
    assert.deepEqual(body[2], ['5.12.2026', '308\u00a0kWh', '91,32\u00a0€']);
    assert.deepEqual(body[3], ['Numer E/2026/11 VAT 17,08\u00a0€']);
    const detail = all(box(card), 'tr').filter((tr) => tr.className === 'detail')[1];
    assert.equal(detail?.children[0]?.getAttribute('colspan'), '3');
    card._resized(480);
    assert.deepEqual(
      all(box(card), 'th')
        .filter((th) => th.getAttribute('scope') === 'col')
        .map((th) => th.textContent),
      ['Wystawiona', 'Energia', 'VAT', 'Kwota'],
    );
    card._resized(1300);
    assert.equal(all(box(card), 'tr').filter((tr) => tr.className === 'detail').length, 0);
  });

  it('a table drawn before the card was attached hides the columns of its width once attached', async () => {
    const card = await drawn(BILLS);
    const head = (): unknown[] =>
      all(box(card), 'th')
        .filter((th) => th.getAttribute('scope') === 'col')
        .map((th) => th.textContent);
    assert.equal(head().length, 5, 'no width yet: every column');
    Object.defineProperty(card, 'clientWidth', { value: 390, configurable: true });
    card.connectedCallback();
    assert.deepEqual(head(), ['Wystawiona', 'Energia', 'Kwota']);
    // The observer's first call reports the same width: nothing changes, nothing is drawn again.
    const table = box(card).children[0];
    card._resized(390);
    assert.equal(box(card).children[0], table);
  });

  it('follows the user\u2019s language: a new locale writes the table again', async () => {
    const hass = createFakeHass({ now: NOW, language: 'pl' }) as unknown as Hass;
    const card = await drawn(BILLS, hass);
    card.hass = { ...hass, locale: { language: 'en' } };
    assert.equal(rows(card, 'tfoot')[0]?.[0], 'Total');
    assert.equal(rows(card)[0]?.[0], '2026 12 faktur', 'the count forms are the config\u2019s');
    assert.equal(rows(card)[1]?.[1], 'E/2026/11');
  });

  it('says when there are no rows', async () => {
    const card = await drawn({ ...BILLS, data: { bills: { list: 'sensor.energy_bills', attribute: 'missing' } } });
    assert.deepEqual(rows(card), [['Brak danych']]);
    assert.deepEqual(rows(card, 'tfoot'), []);
  });

  it('rejects a bad config in setConfig and shows an error that comes with the data', async () => {
    assert.throws(() => new Card().setConfig({ ...BILLS, columns: [{ value: 'net', aggregate: 'avg' }] }), {
      message: /aggregate: sum, mean/,
    });
    mock.method(console, 'error', () => {});
    const card = await drawn({ ...BILLS, columns: [{ value: '= d.missing.field', id: 'broken' }], footer: false });
    assert.equal(box(card).className, 'table error');
    assert.match(box(card).textContent, /^table-grammar-card: column "broken": value: /);
  });

  it('keeps a drawn table when a refresh fails, with a badge', async () => {
    mock.method(console, 'error', () => {});
    const card = await drawn(BILLS);
    card._showError(new Error('Connection lost'));
    const badge = (card.shadowRoot as unknown as ShadowRoot).querySelector('.badge') ?? assert.fail();
    assert.equal(badge.hidden, false);
    assert.equal(badge.textContent, '⚠ Connection lost');
    assert.ok(rows(card).length > 1, 'the table stays');
    card._render();
    assert.equal(badge.hidden, true, 'the next draw without a failure clears it');
  });

  it('writes the aggregates of a first column in the label\u2019s cell, after the label', async () => {
    const card = await drawn({
      ...BILLS,
      columns: [{ value: 'gross', label: 'Kwota', unit: '€', precision: 2, aggregate: 'sum' }, 'number'],
    });
    const [heading] = rows(card);
    assert.equal(heading?.length, 2);
    assert.match(
      heading?.[0] ?? '',
      /^2026 12 faktur [\d\u00a0]+,\d{2}\u00a0€$/,
      'the toggle with its count, then the sum',
    );
    assert.equal(button(card, '2026').textContent, '2026 12 faktur', 'the toggle holds the label and the count only');
    const footer = rows(card, 'tfoot')[0];
    assert.equal(footer?.length, 2);
    assert.match(footer?.[0] ?? '', /^Razem \d\u00a0\d{3},\d{2}\u00a0€$/);
    const value =
      all(all(box(card), 'tfoot')[0] ?? assert.fail(), 'span').find((e) => e.className.startsWith('value')) ??
      assert.fail('no value');
    assert.equal(value.className, 'value nowrap', 'the first column aligns at the start: right after the label');
  });

  it('keeps the aggregate when the first visible column has one at a narrow width, at the cell\u2019s end', async () => {
    const card = await drawn({
      ...BILLS,
      columns: [
        { value: 't', format: 'd.MM.yyyy', hide_below: 500 },
        { value: 'gross', label: 'Kwota', unit: '€', precision: 2, aggregate: 'sum' },
      ],
    });
    card._resized(390);
    const [heading] = rows(card);
    assert.deepEqual(heading?.length, 1);
    assert.match(heading?.[0] ?? '', /^2026 12 faktur [\d\u00a0]+,\d{2}\u00a0€$/);
    assert.match(rows(card, 'tfoot')[0]?.[0] ?? '', /^Razem \d\u00a0\d{3},\d{2}\u00a0€$/);
    const value =
      all(all(box(card), 'tfoot')[0] ?? assert.fail(), 'span').find((e) => e.className.startsWith('value')) ??
      assert.fail('no value');
    assert.equal(value.className, 'value aside nowrap', 'an end-aligned column: at the end, under its values');
  });

  it('keeps the keyboard focus on its button through a draw nobody clicked for', async () => {
    const card = await drawn(BILLS);
    button(card, 'Energia').focus();
    card._render(); // a live update, a refresh
    assert.equal(focus.element, button(card, 'Energia'), 'the new table\u2019s button');
    button(card, '2025').focus();
    card._resized(390);
    assert.equal(focus.element, button(card, '2025'));
    focus.element = null;
    card._render();
    assert.equal(focus.element, null, 'nothing focused, nothing to keep');
  });

  it('draws for a new width on the next animation frame, once for every width of that frame', async () => {
    const observers: ((entries: { contentRect: { width: number } }[]) => void)[] = [];
    Object.assign(globalThis, {
      ResizeObserver: class {
        constructor(report: (typeof observers)[number]) {
          observers.push(report);
        }
        observe() {}
        disconnect() {}
      },
    });
    try {
      frames.splice(0);
      const card = await drawn(BILLS);
      const head = (): unknown[] =>
        all(box(card), 'th')
          .filter((th) => th.getAttribute('scope') === 'col')
          .map((th) => th.textContent);
      const report = observers.at(-1) ?? assert.fail('no observer');
      const table = box(card).children[0];
      report([{ contentRect: { width: 480 } }]);
      report([{ contentRect: { width: 390 } }]);
      assert.equal(box(card).children[0], table, 'not drawn in the observer\u2019s callback');
      assert.equal(card._width, 390, 'the width is kept at once');
      assert.equal(frames.length, 1, 'one frame for both');
      runFrames();
      assert.deepEqual(head(), ['Wystawiona', 'Energia', 'Kwota']);
    } finally {
      Reflect.deleteProperty(globalThis, 'ResizeObserver');
    }
  });

  it('names the toggle of the group of rows without a value', async () => {
    const card = await drawn({ ...BILLS, group_by: { by: 'paid_on', count: true } });
    const toggles = all(box(card), 'button').filter((b) => b.className === 'toggle');
    assert.deepEqual(
      toggles.map((b) => b.textContent),
      ['\u2014 35 wierszy'],
    );
  });

  it('writes a cell whose format throws as \u26a0 and its error in the badge, the table drawn', async () => {
    const errors = mock.method(console, 'error', () => {});
    const card = await drawn({
      ...BILLS,
      columns: [
        ...(BILLS.columns ?? []).slice(0, 4),
        { value: 'gross', label: 'Kwota', aggregate: 'sum', format: "= d.paid ? fmt(v, 2) : '?'" },
      ],
    });
    assert.equal(box(card).className, 'table');
    assert.deepEqual([rows(card)[1]?.[4], rows(card)[2]?.[4]], ['?', '78,12'], 'rows are written, with their row as d');
    assert.equal(rows(card)[0]?.at(-1), '\u26a0', 'the group row (d is null) is marked');
    const badge = (card.shadowRoot as unknown as ShadowRoot).querySelector('.badge') ?? assert.fail();
    assert.equal(badge.hidden, false);
    assert.match(badge.textContent, /^⚠ column "gross": format: /);
    assert.ok(errors.mock.callCount() > 0, 'and in the console');
  });

  it('reads a color name only as a theme color, never a property of objects', async () => {
    const card = await drawn({
      ...BILLS,
      group_by: undefined,
      columns: ['number', { value: 'gross', aggregate: 'sum', color: 'constructor' }],
    });
    const cell = all(box(card), 'td')[0] ?? assert.fail();
    assert.equal(cell.style.getPropertyValue('color'), 'constructor', 'a CSS color as written');
  });
});

describe('table card: shared time range', () => {
  const DAILY: CardConfig = {
    name: 'Energia dziennie',
    span: '7d',
    data: { e: { statistics: 'sensor.house_energy', period: 'day', stat: 'change' } },
    columns: [
      { value: 't', label: 'Dzień', format: 'date' },
      { value: 'v', label: 'Energia', unit: 'kWh', precision: 1 },
    ],
    sort: { by: 't', order: 'desc' },
    group_by: { by: 'month', open: 'first' },
    range: {
      group: 'house',
      options: [
        '7d',
        { span: '30d', label: '30 dni' },
        { span: { length: '12mo', end: 'month' }, label: 'Rok', period: 'month' },
      ],
    },
  };
  const FOLLOWER: CardConfig = { ...DAILY, name: 'Energia', range: { group: 'house' } };
  beforeEach(() => setRangeStorage(null));
  afterEach(() => setRangeStorage(undefined));

  const row = (card: TableGrammarCard): Element =>
    (card.shadowRoot as unknown as ShadowRoot).querySelector('.range') ?? assert.fail('no .range');
  const pressed = (card: TableGrammarCard): (string | null)[] =>
    row(card).children.map((b) => b.getAttribute('aria-pressed'));
  const press = (card: TableGrammarCard, label: string): void => {
    (row(card).children.find((b) => b.textContent === label) ?? assert.fail(`no button ${label}`)).dispatch('click');
  };
  // The group tells its cards in a microtask; then they fetch.
  const fetchedAll = async (...cards: TableGrammarCard[]): Promise<void> => {
    await new Promise((resolve) => setImmediate(resolve));
    await Promise.all(cards.flatMap((c) => c._feed._loading ?? []));
  };
  const days = (card: TableGrammarCard): number => {
    const w = card._feed.window ?? assert.fail('no window');
    return Math.round((w.end - w.start) / 864e5);
  };

  it('shows the buttons, fetches every card of the group for a press, keeps the sort and the open groups', async () => {
    const picker = await drawn(DAILY);
    const follower = await drawn(FOLLOWER);
    const alone = await drawn({ ...DAILY, range: undefined });
    assert.equal(row(picker).hidden, false);
    assert.equal(row(picker).getAttribute('role'), 'group');
    assert.equal(row(picker).getAttribute('aria-label'), 'Zakres czasu');
    assert.deepEqual(
      row(picker).children.map((b) => [b.getAttribute('type'), b.textContent]),
      [
        ['button', '7d'],
        ['button', '30 dni'],
        ['button', 'Rok'],
      ],
    );
    assert.deepEqual(pressed(picker), ['false', 'false', 'false']);
    assert.equal(row(follower).hidden, true);
    assert.equal(row(alone).hidden, true);
    assert.equal(days(follower), 7);
    button(follower, 'Energia').dispatch('click');
    button(follower, 'lis 2026').dispatch('click');
    const sorting = follower._sorting;
    const toggled = [...follower._toggled];
    const table = box(follower);
    press(picker, 'Rok');
    await fetchedAll(picker, follower, alone);
    assert.deepEqual(pressed(picker), ['false', 'false', 'true']);
    assert.ok(days(follower) >= 365 && days(follower) <= 366, 'the option’s span');
    // Grouped by month: twelve groups of one row each (two open: the first and the one the user opened).
    assert.equal(rows(follower).filter((r) => r.length === 1).length, 12, 'twelve months');
    assert.equal(rows(follower).filter((r) => r.length > 1).length, 2, 'a row per month: the option’s period');
    assert.equal(follower._sorting, sorting, 'the user’s sort stays');
    assert.deepEqual([...follower._toggled], toggled, 'and the groups opened or closed');
    assert.equal(box(follower), table, 'no new DOM');
    assert.equal(days(alone), 7, 'a card without range: its own span');
    press(picker, '30 dni');
    await fetchedAll(picker, follower);
    assert.deepEqual(pressed(picker), ['false', 'true', 'false']);
    assert.equal(days(follower), 30);
    press(picker, '30 dni');
    await fetchedAll(picker, follower);
    assert.deepEqual(pressed(picker), ['false', 'false', 'false'], 'a second press clears it');
    assert.equal(days(follower), 7);
    for (const c of [picker, follower, alone]) c.disconnectedCallback();
    assert.deepEqual(rangeGroups(), [], 'nothing left behind');
  });

  it('rejects a bad range in setConfig, naming the option', () => {
    assert.throws(
      () => new Card().setConfig({ ...DAILY, range: { group: 'house', options: [{ span: '30d', period: 'days' }] } }),
      {
        message: /^range option "30d": period: /,
      },
    );
    assert.throws(() => new Card().setConfig({ ...DAILY, range: { options: ['7d'] } }), { message: /^range\.group: / });
  });
});
