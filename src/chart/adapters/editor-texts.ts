// The visual editor's texts, per language, as texts.ts has the card's: one plain record per language, English for a
// language without one. Option names in the reasons stay as written in YAML (`transform`), in backticks.

import type {
  QuickKind,
  QuickPeriod,
  QuickReason,
  QuickResample,
  QuickSource,
  QuickSpan,
  QuickStat,
} from '../domain/quick-form.ts';

export interface EditorTexts {
  /** The entity rows: their heading, a picker's label, the empty picker that adds one, a row's buttons. */
  entities: string;
  entity: string;
  addEntity: string;
  color: string;
  remove: string;
  /** The form's sections. */
  chart: string;
  data: string;
  time: string;
  card: string;
  /** Fields, and the choices of the fields with choices. */
  kind: string;
  kinds: Readonly<Record<QuickKind, string>>;
  smooth: string;
  /** A pie with a hole and the total in it. */
  donut: string;
  /** A gauge: its scale (under the max: what an empty one means) and its needle. */
  min: string;
  max: string;
  maxHint: string;
  needle: string;
  source: string;
  sources: Readonly<Record<QuickSource, string>>;
  /** Under the source: what it is, by source. */
  sourceHints: Readonly<Record<QuickSource, string>>;
  period: string;
  periods: Readonly<Record<QuickPeriod, string>>;
  stat: string;
  stats: Readonly<Record<QuickStat, string>>;
  resample: string;
  resamples: Readonly<Record<QuickResample, string>>;
  span: string;
  spans: Readonly<Record<QuickSpan, string>>;
  /** Bars: the span's label and choices, with the bar each stands on (24 hours: today, by the hour). */
  barSpan: string;
  barSpans: Readonly<Record<QuickSpan, string>>;
  /** A pie's (and gauge's) span choices: the window its slices add up (24 hours: today). */
  pieSpans: Readonly<Record<QuickSpan, string>>;
  /** Under the span: history of a span longer than the recorder usually keeps. */
  spanHint: string;
  range: string;
  /** Under the range switch: bars have no range buttons. */
  barsRangeHint: string;
  group: string;
  groupHint: string;
  /** The labels of the range buttons the form writes (24 hours, 7 days, 30 days, a year), in this language. */
  rangeLabels: readonly string[];
  name: string;
  icon: string;
  header: string;
  /** At the end of the form. */
  more: string;
  /** Home Assistant shows it when the form cannot show a card: "… doesn't show: " and the reasons. */
  unsupported: (reasons: readonly string[]) => string;
  reason: (reason: QuickReason) => string;
}

const code = (text: string): string => `\`${text}\``;

const en: EditorTexts = {
  entities: 'Entities',
  entity: 'Entity',
  addEntity: 'Add entity',
  color: 'Color',
  remove: 'Remove',
  chart: 'Chart',
  data: 'Data',
  time: 'Time',
  card: 'Card',
  kind: 'Chart type',
  kinds: { line: 'Line', area: 'Area', bar: 'Bars', pie: 'Pie', gauge: 'Gauge' },
  smooth: 'Smooth curve',
  donut: 'Donut with the total in the middle',
  min: 'Scale from',
  max: 'Scale to',
  maxHint: 'Empty: from 0 to 100 for values in %. One entity is a gauge, several are rings.',
  needle: 'Needle',
  source: 'Data source',
  sources: { history: 'History', statistics: 'Statistics', state: 'Now' },
  sourceHints: {
    history: 'Every recorded value, kept for about 10 days.',
    statistics: 'Hourly summaries Home Assistant keeps for good: for months and years.',
    state: 'The value of each entity right now.',
  },
  period: 'Per',
  periods: { auto: 'Automatic', hour: 'Hour', day: 'Day', week: 'Week', month: 'Month' },
  stat: 'Value',
  stats: { mean: 'Average', min: 'Minimum', max: 'Maximum', change: 'Used in the period (meters)' },
  resample: 'Average every',
  resamples: { '': 'Every change', '5min': '5 minutes', '15min': '15 minutes', '1h': 'Hour' },
  span: 'Show the last',
  spans: { '24h': '24 hours', '7d': '7 days', '30d': '30 days', '12mo': '12 months' },
  barSpan: 'Show',
  barSpans: {
    '24h': 'Today, by the hour',
    '7d': '7 days, by the day',
    '30d': '30 days, by the day',
    '12mo': '12 months, by the month',
  },
  pieSpans: { '24h': 'Today', '7d': 'Last 7 days', '30d': 'Last 30 days', '12mo': 'Last 12 months' },
  spanHint: 'History usually goes back about 10 days: for longer spans, pick long-term statistics.',
  range: 'Time range buttons on the card',
  barsRangeHint: 'Time range buttons come with lines and areas.',
  group: 'Group',
  groupHint: 'Cards with the same group follow these buttons, charts and tables alike.',
  rangeLabels: ['24 h', '7 days', '30 days', 'Year'],
  name: 'Title',
  icon: 'Icon',
  header: 'Current values in the header',
  more: 'More in the code editor: several layers, transforms, comparisons with yesterday, forecasts, heatmaps. The visual editor opens a card as long as it can show all of it.',
  unsupported: (reasons) => `This card uses what the visual editor doesn't show: ${reasons.join('; ')}.`,
  reason: (r) => {
    switch (r.kind) {
      case 'option':
        return `the option ${code(r.key)}`;
      case 'datasetOption':
        return `${code(r.key)} in the dataset ${code(r.dataset)}`;
      case 'markOption':
        return `${code(r.key)} on ${code(r.mark)}`;
      case 'layer':
        return `the layer ${code(r.mark || '?')}`;
      case 'source':
        return `the dataset ${code(r.dataset)}: not the history or statistics of entities (or their state, for a pie or gauge)`;
      case 'unusedDataset':
        return `the dataset ${code(r.dataset)}, which no layer draws`;
      case 'span':
        return `its own ${code('span')}`;
      case 'header':
        return 'a header with other values (names, units, datasets)';
      case 'rangeButtons':
        return 'its own time range buttons';
      case 'barsRange':
        return 'time range buttons with bars, a pie or a gauge';
      case 'layers':
        return 'layers other than one line or area per entity, or bars, a pie or a gauge alone';
      case 'sharedDataset':
        return 'several entities in one dataset of a line';
      case 'settings':
        return 'settings the form would write differently';
    }
  },
};

const pl: EditorTexts = {
  entities: 'Encje',
  entity: 'Encja',
  addEntity: 'Dodaj encję',
  color: 'Kolor',
  remove: 'Usuń',
  chart: 'Wykres',
  data: 'Dane',
  time: 'Czas',
  card: 'Karta',
  kind: 'Rodzaj wykresu',
  kinds: { line: 'Linia', area: 'Obszar', bar: 'Słupki', pie: 'Kołowy', gauge: 'Wskaźnik' },
  smooth: 'Wygładzona linia',
  donut: 'Pierścień z sumą w środku',
  min: 'Skala od',
  max: 'Skala do',
  maxHint: 'Puste: od 0 do 100 dla wartości w %. Jedna encja daje wskaźnik, kilka daje pierścienie.',
  needle: 'Wskazówka',
  source: 'Źródło danych',
  sources: { history: 'Historia', statistics: 'Statystyki', state: 'Teraz' },
  sourceHints: {
    history: 'Każda zapisana wartość, trzymana zwykle przez ok. 10 dni.',
    statistics: 'Godzinowe podsumowania, które Home Assistant trzyma na stałe: na miesiące i lata.',
    state: 'Bieżąca wartość każdej encji.',
  },
  period: 'Na',
  periods: { auto: 'Automatycznie', hour: 'Godzinę', day: 'Dzień', week: 'Tydzień', month: 'Miesiąc' },
  stat: 'Wartość',
  stats: { mean: 'Średnia', min: 'Minimum', max: 'Maksimum', change: 'Zużycie w okresie (liczniki)' },
  resample: 'Uśredniaj co',
  resamples: { '': 'Każda zmiana', '5min': '5 minut', '15min': '15 minut', '1h': 'Godzina' },
  span: 'Pokaż ostatnie',
  spans: { '24h': '24 godziny', '7d': '7 dni', '30d': '30 dni', '12mo': '12 miesięcy' },
  barSpan: 'Pokaż',
  barSpans: {
    '24h': 'Dziś, co godzinę',
    '7d': '7 dni, co dzień',
    '30d': '30 dni, co dzień',
    '12mo': '12 miesięcy, co miesiąc',
  },
  pieSpans: { '24h': 'Dziś', '7d': 'Ostatnie 7 dni', '30d': 'Ostatnie 30 dni', '12mo': 'Ostatnie 12 miesięcy' },
  spanHint: 'Historia sięga zwykle ok. 10 dni wstecz: dla dłuższych okresów wybierz statystyki długoterminowe.',
  range: 'Przyciski zakresu czasu na karcie',
  barsRangeHint: 'Przyciski zakresu działają z liniami i obszarami.',
  group: 'Grupa',
  groupHint: 'Karty z tą samą grupą idą za tymi przyciskami, wykresy i tabele.',
  rangeLabels: ['24 h', '7 dni', '30 dni', 'Rok'],
  name: 'Tytuł',
  icon: 'Ikona',
  header: 'Bieżące wartości w nagłówku',
  more: 'Więcej w edytorze kodu: kilka warstw, przekształcenia, porównania z wczoraj, prognozy, mapy cieplne. Edytor wizualny otwiera kartę, dopóki może pokazać ją całą.',
  unsupported: (reasons) => `Ta karta używa tego, czego edytor wizualny nie pokazuje: ${reasons.join('; ')}.`,
  reason: (r) => {
    switch (r.kind) {
      case 'option':
        return `opcja ${code(r.key)}`;
      case 'datasetOption':
        return `${code(r.key)} w zbiorze ${code(r.dataset)}`;
      case 'markOption':
        return `${code(r.key)} w ${code(r.mark)}`;
      case 'layer':
        return `warstwa ${code(r.mark || '?')}`;
      case 'source':
        return `zbiór ${code(r.dataset)}: nie historia ani statystyki encji (ani ich stan, przy wykresie kołowym lub wskaźniku)`;
      case 'unusedDataset':
        return `zbiór ${code(r.dataset)}, którego nie rysuje żadna warstwa`;
      case 'span':
        return `własny ${code('span')}`;
      case 'header':
        return 'nagłówek z innymi wartościami (nazwy, jednostki, zbiory)';
      case 'rangeButtons':
        return 'własne przyciski zakresu czasu';
      case 'barsRange':
        return 'przyciski zakresu czasu przy słupkach, wykresie kołowym lub wskaźniku';
      case 'layers':
        return 'warstwy inne niż linia lub obszar na encję albo same słupki, sam wykres kołowy lub sam wskaźnik';
      case 'sharedDataset':
        return 'kilka encji w jednym zbiorze linii';
      case 'settings':
        return 'ustawienia, które formularz zapisałby inaczej';
    }
  },
};

export const EDITOR_TEXTS: Readonly<Record<string, EditorTexts>> = { en, pl };

/** The editor's texts in a Home Assistant language ("pl", "pt-BR"); English for a language without a record. */
export function editorTextsFor(language: string | undefined): EditorTexts {
  const base =
    String(language ?? '')
      .toLowerCase()
      .split(/[-_]/)[0] ?? '';
  return Object.hasOwn(EDITOR_TEXTS, base) ? (EDITOR_TEXTS[base] ?? en) : en;
}
