// Every text the card writes itself, per language. One plain record per language: to add a text, add its key to
// `Texts` (with a comment saying where it appears), then to every record; the compiler points at a record that
// lacks it. A language without a record reads English (`textsFor`). Counts take the plural form Intl.PluralRules
// picks for the language ("1 wiersz", "3 wiersze", "5 wierszy").

import type { StubLabels } from '../domain/stub.ts';

export interface Texts {
  /** The footer's label for `footer: true`. */
  total: string;
  /** The only row of a table without rows (without `empty:`). */
  empty: string;
  /** The plural forms (one, few, many) of "row", for `group_by.count: true`. */
  rows: readonly string[];
  /** The accessible name of the time range buttons (`range.options`). */
  timeRange: string;
  /** Column labels of the card picker's stub (domain/stub.ts). */
  stub: StubLabels;
}

const en: Texts = {
  total: 'Total',
  empty: 'No data',
  rows: ['row', 'rows'],
  timeRange: 'Time range',
  stub: { day: 'Day', energy: 'Energy', low: 'Low', high: 'High', rain: 'Rain' },
};

const pl: Texts = {
  total: 'Razem',
  empty: 'Brak danych',
  rows: ['wiersz', 'wiersze', 'wierszy'],
  timeRange: 'Zakres czasu',
  stub: { day: 'Dzień', energy: 'Energia', low: 'Min.', high: 'Maks.', rain: 'Opady' },
};

const TEXTS: Readonly<Record<string, Texts>> = { en, pl };

/** The texts of a language ("pl", "pl-PL"); English for a language without its own. */
export function textsFor(language: string | undefined): Texts {
  const base =
    String(language ?? '')
      .toLowerCase()
      .split(/[-_]/)[0] ?? '';
  return Object.hasOwn(TEXTS, base) ? (TEXTS[base] ?? en) : en;
}

const rules = new Map<string, Intl.PluralRules>();

/**
 * The form of `forms` (one, few, many: as many as the language has, the last one for the rest) that goes with the
 * number `n` in `language`: ["faktura", "faktury", "faktur"] gives "faktury" for 3 and "faktur" for 5.
 */
export function pluralForm(forms: readonly string[], n: number, language: string): string {
  let r = rules.get(language);
  if (!r) {
    try {
      r = new Intl.PluralRules(language);
    } catch {
      r = new Intl.PluralRules('en');
    }
    rules.set(language, r);
  }
  const category = r.select(n);
  const index = category === 'one' ? 0 : category === 'two' || category === 'few' ? 1 : forms.length - 1;
  return forms[Math.min(index, forms.length - 1)] ?? '';
}
