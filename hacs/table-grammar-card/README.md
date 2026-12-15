# Table Grammar Card

A Home Assistant dashboard card for tables, built on [TanStack Table](https://tanstack.com/table). It shows lists kept
in entity attributes (bills, tariffs, upcoming pickups), long-term statistics, history, current states and weather
forecasts as a table you can sort, group and total, with a format of its own for every column: decimals and units,
dates, bold and colors. Its **datasets** (`data:`) are those of
[Chart Grammar Card](https://github.com/tobiasz/chart-grammar-card): what one card draws, the other can tabulate.

![Four example tables in a dark theme: energy bills grouped by year with sums, energy per month from statistics, a daily weather forecast and the next waste pickups](https://raw.githubusercontent.com/tobiasz/table-grammar-card/main/docs/images/overview-dark.png)

**[Live demo](https://tobiasz.github.io/grammar-cards/)**: every example of both cards, drawn in your browser from
made-up data, with its YAML to copy.

Status: early (0.x). Built on TanStack Table 9. Not affiliated with TanStack.

A table follows the time range buttons of a dashboard together with its charts (see
[Shared time range](#shared-time-range), with a recording).

Using an AI assistant to write your cards? Give it [AI.md](AI.md)
([raw](https://raw.githubusercontent.com/tobiasz/table-grammar-card/main/AI.md)): every option, the usual mistakes and
tested examples in one file.

## Installation

**Marketplace (HACS)**: search for *Table Grammar Card* in the Marketplace (HACS on Home Assistant before 2026.11),
download it and reload the browser. Or open it there straight away:

[![Open Marketplace repository on My Home Assistant](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=tobiasz&repository=table-grammar-card&category=plugin)

**Manual**: copy `dist/table-grammar-card.js` to `/config/www/`, then add it under *Settings → Dashboards → ⋮ →
Resources* as a JavaScript module: `/local/table-grammar-card.js`.

Then add it to a dashboard from the card picker (*Add card*, search for *Table Grammar*): the preview lists the last
7 days of one of your energy meters (or the daily weather forecast), as a starting point to edit in YAML.

The card is configured in YAML (there is no visual editor yet).

## Quick start

```yaml
type: custom:table-grammar-card
name: Energy bills
icon: mdi:receipt-text-outline
data:
  bills: {list: sensor.energy_bills, attribute: bills, fields: {t: issued}}
columns:
  - {value: t, label: Issued, format: d.MM.yyyy}
  - {value: number, label: Number, hide_below: 520}
  - {value: gross, label: Amount, unit: €, precision: 2, aggregate: sum, strong: true}
sort: {by: t, order: desc}
group_by: {by: year, open: first, count: [bill, bills]}
footer: true
```

A list of bills in an attribute of `sensor.energy_bills`, newest first, grouped by the year they were issued in (the
current year open), each year's sum in its heading and the total below. On a card narrower than 520 px the number
moves to a line under each row.

## Examples

Every file in [`examples/`](examples) is a complete card (tested in CI against a simulated Home Assistant):

| Example | Shows |
| --- | --- |
| [energy-bills](examples/energy-bills.yaml) | a list in an attribute grouped by year, with counts and sums in the group rows and the footer, an error color for unpaid bills, columns that hide on a narrow card |
| [energy-per-month](examples/energy-per-month.yaml) | monthly long-term statistics of four entities in one dataset (a column each), `format: month`, the totals in the footer |
| [energy-by-year](examples/energy-by-year.yaml) | `limit`, a column computed from the row (the price), a `mean` in the footer, thousands grouped in every language (years never) |
| [weather-forecast](examples/weather-forecast.yaml) | a daily `forecast:`, condition names in words from a `format` expression, `min` and `max` in the footer |
| [waste-collection](examples/waste-collection.yaml) | upcoming items without groups: `limit`, `empty`, a column computed from `range.now`, `strong` and `color` from an expression |
| [energy-in-range](examples/energy-in-range.yaml) | a table that follows the dashboard's [time range buttons](#shared-time-range): the days by month and the totals of the range |

Colors follow your Home Assistant theme; two of them in the default light theme:

![The yearly energy table and the next waste pickups in a light theme](https://raw.githubusercontent.com/tobiasz/table-grammar-card/main/docs/images/light-theme.png)

On a phone, columns with `hide_below` give way and their values move to a line under each row (see
[Narrow cards](#narrow-cards)):

![The energy bills and the yearly energy on a 390 px wide phone screen: the number, the VAT and the price are written under each row](https://raw.githubusercontent.com/tobiasz/table-grammar-card/main/docs/images/narrow-390.png)

To see all examples in a browser without Home Assistant, in a clone of
[tobiasz/grammar-cards](https://github.com/tobiasz/grammar-cards): `npm install && npm run build && python3 -m
http.server 8765`, then open <http://localhost:8765/demo/#table-light>.

## Card options

Every option at a glance (each is described below):

```yaml
type: custom:table-grammar-card
name: Energy bills                # header title (no name and no icon = no header)
icon: mdi:receipt-text-outline
icon_color: '#fbbf24'
header:                           # values above the table, as in Chart Grammar Card (see its Header)
  - {entity: sensor.energy_bills, name: last bill, precision: 2}
  # - {data: bills, value: gross, aggregate: sum, name: total}   # a value of a dataset; vs: the change
  # tap_action, hold_action, double_tap_action: Home Assistant actions (a tap opens the entity by default)
data:                             # datasets, as in Chart Grammar Card (see Data)
  bills: {list: sensor.energy_bills, attribute: bills, fields: {t: issued}}
dataset: bills                    # the dataset the table shows; default the first
span: 24h                         # the window of history and statistics (default 24h); lists show every item
refresh: 5min                     # data refresh; default 5 min, at least 10 s; false = only on load and reconnect
live: true                        # redraw when an entity changes (default); false = only on refresh
columns:                          # see Columns
  - {value: t, label: Issued, format: d.MM.yyyy}
  - number                        # a row field on its own: the field is its label
  - {value: gross, label: Amount, unit: €, precision: 2, aggregate: sum}
sort: {by: t, order: desc}        # see Sorting
group_by: {by: year, open: first, count: [bill, bills]}   # see Grouping
footer: true                      # see Footer and aggregates
limit: 24                         # see Limit
empty: No bills yet               # see Empty text
digit_grouping: auto              # see Number formatting
range: {group: house}             # see Shared time range
```

`name`, `icon`, `icon_color`, `span`, `refresh` and `live` mean what they mean in
[Chart Grammar Card](https://github.com/tobiasz/chart-grammar-card#card-options), and `header` (entity values, dataset
values with their change against another dataset, actions) what it means in its
[Header](https://github.com/tobiasz/chart-grammar-card#header-values-above-the-chart). An option without a value (`label:`
on its own, which YAML reads as null) is an option not set. Unknown options of a column, of `sort` and of `group_by`
are an error that names them (a typo would otherwise do nothing), as are two columns with one id, a `format` that is
no time pattern, a `footer` without any column that has an `aggregate`, a dataset without a source and a duration the
card cannot read (`span: "1month" is not a duration (s, min, h, d, w, mo, y: 1mo, 24h, 30d)`). In a sections view the
card spans the full width of its section by default.

## Data

`data:` is the same as in Chart Grammar Card: every key is a dataset, and its
[documentation](https://github.com/tobiasz/chart-grammar-card#data-datasets) describes every source and option
(`fields`, `transform`, `filter`, `resample`, `pipeline`, `names`, `offset`, `from`). The table shows one dataset
(`dataset:`, by default the first): one table row per row of the dataset, and any field of a row can be a column.

| Source | In a table |
| --- | --- |
| [`list:`](https://github.com/tobiasz/chart-grammar-card#lists-in-attributes-list) | every item of the list, in list order, past and future alike (`span` does not apply): bills, tariffs, upcoming events. A map (`{"Paper": "2026-12-09", …}`) gives a row per entry: `key` (the key as it is), `t` (the key as a time, when it is one) and `v` (its value: a number, or a text as it is) |
| `statistics:` | one row per period (`period: day`, `week`, `month`, …) inside `span`: energy per day or month; several entities as a map (`{used: sensor.a, solar: sensor.b}`) give a column each |
| `history:` | the states inside `span`: a row per change, or per period with `resample`; `limit` keeps a long history short |
| [`state:`](https://github.com/tobiasz/chart-grammar-card#current-states-state) | one row per entity: its state now (`v`, `state`), `last_changed`, `last_updated` and every attribute |
| [`forecast:`](https://github.com/tobiasz/chart-grammar-card#weather-forecasts-forecast) | every item of the latest forecast (`type: daily`, `hourly`, `twice_daily`), whatever the span |
| `rows:` | literal rows: a price list, thresholds |
| [`from:`](https://github.com/tobiasz/chart-grammar-card#derived-datasets-from) | the rows of other datasets after their `pipeline`, e.g. a `groupBy` that sums days into weeks |

Rows with a time `t` (statistics and history values, forecast items, a list item with `fields: {t: issued}`) also
have the derived fields `hour`, `day`, `weekday`, `month` (the short month and year as text: "Dec 2026"), `year` (a
number) and `date`, as in Chart Grammar Card; `group_by: year` uses one. A list item's own key of one of these names
wins over the derived field: bills with `month: "2024-01"` keep that text in `month`. A `state:` row's `t` is now;
its entities' names (`series`) come from `names` or the entity:

```yaml
type: custom:table-grammar-card
name: Rooms
icon: mdi:home-thermometer-outline
data:
  rooms:
    state: [sensor.living_room_temperature, sensor.bedroom_temperature, sensor.kitchen_temperature, sensor.office_temperature]
    names: {sensor.living_room_temperature: Living room, sensor.bedroom_temperature: Bedroom, sensor.kitchen_temperature: Kitchen, sensor.office_temperature: Office}
columns:
  - {value: series, label: Room}
  - {value: v, label: Temperature, unit: °C, precision: 1, aggregate: mean}
  - {value: last_changed, label: Changed, format: time}
sort: series
footer: Average
```

The card fetches history and statistics when it loads, every `refresh` and when the connection comes back, and
follows Home Assistant in between, as Chart Grammar Card does ([Live updates](https://github.com/tobiasz/chart-grammar-card#live-updates)):
a `list:` dataset is drawn again from the new list within 30 s, a `state:` dataset within 10 s, a forecast with every
new forecast, new history states are added; statistics change on the next refresh. `live: false` turns this off. The
sort and the open groups the user chose stay.

## Columns

`columns` is a list; each column shows one value of every row:

```yaml
columns:
  - number                                                   # a row field: its name is the label
  - {value: gross, label: Amount, unit: €, precision: 2}     # "91.32 €"
  - {value: "= d.net + d.vat", id: total, label: Total, unit: €, precision: 2}   # computed from the row
```

| Option | Default | Meaning |
| --- | --- | --- |
| `value` | (required) | a field of the row (`gross`), or `"= expression"` over the row `d`, `hass` and `range` (the window, `{start, end, now}` in ms) |
| `id` | the field; `column_<n>` for an expression | the name `sort` and `group_by` use (a number is fine: `id: 2026`); two columns cannot share one, and it cannot start with `~` |
| `label` | the id | the column header; `label: ''` for none |
| `unit` | none | written after numbers ("12.50 €"); see [Number formatting](#number-formatting) |
| `precision` | at most 2 decimals | exactly this many decimals (0 to 20) |
| `format` | by the value | `date`, `datetime`, `time`, `month`, a time pattern (`d.MM.yyyy`) or `"= expression"`; see [Dates](#dates) (numbers take `unit` and `precision`) |
| `align` | `end` for numbers and dates, `start` for text and in the first column | `start`, `end` or `center` |
| `strong` | `false` | bold: `true`, or `"= expression"` over `v`, `d`, `hass` for some cells (`"= v > 100"`) |
| `color` | none | a theme color (`success`, `warning`, `error`, `info`, `primary`, `muted`), a CSS color (`'#e57373'`) or `"= expression"` over `v`, `d`, `hass` giving one (or `null`) |
| `aggregate` | none | `sum`, `mean`, `count`, `min` or `max`, in group rows and the footer; see [Footer and aggregates](#footer-and-aggregates) |
| `hide_below` | none | a card width in px: on a narrower card the column hides and its values move to a line under each row; see [Narrow cards](#narrow-cards) |
| `sortable` | `true` | `false`: the header does not sort the table |
| `digit_grouping` | the card's (`auto`) | thousands grouping of this column: `auto`, `always`, `never` |

What a column holds decides how it is written, aligned and sorted:

- **Numbers**: a column with `unit`, `precision` or `aggregate: sum` / `mean` reads every value as a number, numeric
  text too (`"12.5"`); anything else is an empty cell. Other columns are numbers when every value is a number or a
  number in text (`"21.5"`, `"-3"`, Home Assistant states; not `"007"`, a code that keeps its zeros, nor `"1,5"`).
  A column with `aggregate: min` or `max` holds numbers unless its values are dates.
- **Dates**: a column with a date format or a time pattern reads text and numbers as times, as `list:` fields do
  (ISO 8601, a date `2026-12-05`, a month `2026-11`, epoch seconds or milliseconds), so they sort by time; a value
  that is no time is an empty cell. Without a format, a column is dates when most of its values are Dates (`t`,
  `last_changed`) or texts of a day (`2026-12-05`, ISO 8601); a month text (`2026-11`) stays text there.
- **Text**: everything else, as it is; `true` and `false` as words, objects as JSON. A `format` expression puts a
  value in words: `format: "= v ? 'paid' : 'due'"`.
- **Empty**: a missing field, `null`, `""`, `NaN` or an invalid date: an empty cell, sorted last.

Expressions see:

- `value`: the row `d`, `hass` (`hass.states['input_number.limit'].state`) and `range` (`{start, end, now}`);
- `format`: the value `v`, the row `d` (null in group headings, group rows and the footer), `fmt` (numbers and
  dates in the user's format, as in [Chart Grammar Card](https://github.com/tobiasz/chart-grammar-card#formats-and-fmt))
  and `hass`; it runs for values only, so an empty cell stays empty;
- `strong` and `color`: `v`, `d` and `hass`; an expression decides for rows only, while `strong: true` and a fixed
  color apply to the group rows and the footer too.

When an entity an expression reads by name (`hass.states['input_number.limit']`) changes, the table is drawn again.
An error while an expression runs names its column. A `format`, `strong` or `color` expression that fails leaves "⚠"
in its cell and the error in the card's badge, and the rest of the table is drawn. A `value` expression that fails
stops the table, since every row sorts and groups by its values: the card shows the error (as a badge over the last
table, if there is one).

## Sorting

```yaml
sort: t                                  # a column id (or a row field), ascending
sort: {by: t, order: desc}               # or {by: t, desc: true}
sort: [{by: year, desc: true}, number]   # the next key orders the rows the one before finds equal
```

- `by` is a column id, else a field of the rows, or `"= expression"` over the row `d`: a field that is no column
  sorts without being shown.
- Without `sort`, rows keep the order of the dataset: list order, time order for history, statistics and forecasts.
- Numbers sort by value, dates by time, text in the user's language with numbers inside it by value ("E/2" before
  "E/10"), ignoring case and accents. Empty cells come last in either direction.
- **Header clicks**: the header of a sortable column is a button. The first click sorts the table by that column
  alone, text from A, numbers and dates from the largest and newest; the next click reverses it. An arrow marks the
  column the table is sorted by (the first key; a header with `sortable: false` has none). The user's sort stays through refreshes and live updates, until the
  card's config changes. `sortable: false` leaves a header as text (the config's `sort` can still use the column).
- Rows sort within their group. Groups come in the order of their first row; when the sorted column has an
  `aggregate`, in the order of it (sorted by amount, the year with the largest sum first); sorted by the group
  field, in the order of their value.

## Grouping

```yaml
group_by: year            # every group open, no count
group_by:
  by: year                # a column id, a row field or "= expression"
  open: first             # all (default) | first | none
  count: [bill, bills]    # or true: "12 rows" in the user's language
```

- One group per value of `by`: a column id, a field of the rows (`year`, `month` or `weekday` from the row's time,
  any field of a list item) or an expression over the row (`"= d.gross > 100 ? 'large' : 'small'"`). A field that is
  no column groups without being shown.
- Each group starts with a heading row: a button with the group's value, written as its column writes it (a row
  field as it is: 2026; "—" for the rows without a value), the number of its rows with `count`, and the group's
  aggregates in their columns.
- `open`: the groups open when the table is first drawn: `all` (default), `first` (the first one in the order of
  `sort`; a header click reorders the groups, it does not open another) or `none`. A click on a heading opens or
  closes its group; those choices stay through refreshes and live updates, until the config changes.
- `count: true` writes "12 rows" ("12 wierszy" in Polish). A list gives the noun's forms, as many as the language has
  (one, few, many): `[bill, bills]` in English, `[faktura, faktury, faktur]` in Polish; a single text is written after
  every number.
- Groups come in the order of their first row in the current sort, or by their aggregate (see
  [Sorting](#sorting)). `group_by: month` (the derived "Dec 2026") gives the months in time order when the table is
  sorted by `t`.

## Shared time range

![Four cards of a home dashboard following the time range buttons: 7 days, 30 days and a year; the moment pointed at in one chart shows in all three](https://raw.githubusercontent.com/tobiasz/table-grammar-card/main/docs/images/shared-time-range.gif)

The table follows the time range buttons of a dashboard, as charts of
[Chart Grammar Card](https://github.com/tobiasz/chart-grammar-card#shared-time-range) do: every card with the same
`range.group`, charts and tables alike, fetches the range pressed. A card with `options` shows the buttons, a table
too:

```yaml
type: custom:table-grammar-card
name: Energy per day
span: {length: 7d, end: day}
range:
  group: house                    # the cards that share a range
  options:                        # this card shows the buttons; without options it only follows them
    - {span: {length: 7d, end: day}, label: 7 days}
    - {span: {length: 30d, end: day}, label: 30 days}
    - {span: {length: 12mo, end: month}, label: Year, period: month}
data:
  days: {statistics: {used: sensor.house_energy, solar: sensor.solar_energy}, period: day, stat: change}
columns:
  - {value: t, label: Day, format: date}
  - {value: used, label: Used, unit: kWh, precision: 1, aggregate: sum}
  - {value: solar, label: Solar, unit: kWh, precision: 1, aggregate: sum}
sort: {by: t, order: desc}
group_by: {by: month, open: first}
footer: true
```

- At first nothing is selected and every card shows its own `span`. A press selects that option for the group, and
  a second press on it clears the selection.
- An option is a span or `{span, label, period, resample}`: `period` replaces the `period` of statistics datasets,
  `resample` the `resample` of history datasets, when the option sets them. Lists, states, forecasts and literal
  rows are not changed: a list shows every item whatever the range.
- A new range fills the table on screen: the sort the user chose and the groups opened or closed stay.
- The selection applies while a card with buttons of the group is on screen. The browser remembers it per group (the
  same group name on two dashboards shares it). Every detail is in
  [Chart Grammar Card's README](https://github.com/tobiasz/chart-grammar-card#shared-time-range).

## Footer and aggregates

```yaml
columns:
  - {value: t, label: Issued, format: d.MM.yyyy}
  - {value: number, label: Bills, aggregate: count}
  - {value: gross, label: Amount, unit: €, precision: 2, aggregate: sum}
  - {value: gross, id: largest, label: Largest, unit: €, precision: 2, aggregate: max}
footer: true              # "Total"; or a label of your own: footer: Last 12 months
```

- `aggregate`: `sum` of the numbers (empty cells add nothing; with no numbers at all it is empty, as a `mean` is),
  `mean` of the cells with a number, `count` of the rows, with a value or not (a whole number, without the unit),
  `min` and `max` of numbers, or of dates in a column of dates.
- Every group row holds its group's aggregates; the footer holds them over every row shown (after `limit`), those of
  closed groups too.
- `footer: true` is labelled "Total" in the user's language ("Razem" in Polish); a text is the label; `false` (or no
  `footer`) leaves it out. A footer needs a column with an `aggregate` (else it is a config error), and a table
  without rows has none.
- An aggregate is written as its column writes values: unit, decimals, grouping, a date format.
- The label of the footer (and of a group heading) spans the first columns up to the first one with an aggregate.
  When the first column has one, the label and the aggregate share its cell: the aggregate after the label, at the
  cell's end when the column's values are (so it lines up with them).

## Limit

```yaml
sort: {by: t, order: desc}
limit: 12                 # the 12 newest rows
```

- `limit` keeps the first N rows in the order of `sort` (in the order of the dataset without one), before grouping.
- A header click sorts only those rows: the 12 newest bills by amount, not the 12 largest amounts.
- Group rows, counts and the footer count only them. `limit` is a whole number above 0.

## Empty text

A table without rows shows its column headers and one line: "No data" ("Brak danych" in Polish), or the text of
`empty`:

```yaml
empty: No pickups planned
```

There are no rows when the entity is missing, its attribute is empty or neither a list nor a map, a `filter` drops
every row, or the recorder has nothing in the span. Until the first data arrives, the card shows its header only.

## Number formatting

```yaml
columns:
  - {value: gross, label: Amount, unit: €, precision: 2}    # "1,234.50 €", "12.00 €"
  - {value: energy, label: Energy, unit: kWh}               # "308 kWh", "12.5 kWh", "0.25 kWh"
  - {value: customer, label: Customer, digit_grouping: never}   # "1203456": a number of things
  - {value: year, label: Year}                              # "2026": years and hours are never grouped
digit_grouping: always                                      # every column without its own
```

- Numbers follow the number format of the user's Home Assistant profile: its decimal and thousands separators.
- `precision` gives exactly that many decimals, so amounts line up ("12.50", "8.00"); without it a number has at most
  two, never padded ("12.5", "8").
- `unit` is written after the number with a no-break space, as Home Assistant writes units: none before "°", before
  "%" only in Czech, German, Finnish, French, Slovak and Swedish ("45%", "45 %"). Sums, means, minimums and maximums
  carry it too; a count does not.
- `digit_grouping` (of the card, or of a column, which wins): `auto` (default) groups thousands as the user's number
  format does, so not at all with the profile's "none", and in Polish only from five digits ("1234,50", "12 345,50");
  `always` groups from four digits whatever the language and number format ("1 234,50" in Polish too); `never` never
  groups (years, numbers of things).
- A column of the field `year` or `hour` is never grouped ("2026"), unless it has a unit, a precision or its own
  `digit_grouping`; group headings of a row field (`group_by: year`) are written as they are. The number of rows in
  a group heading (`count`) is grouped as the card's `digit_grouping` says.
- Numbers use tabular figures, so their digits line up from row to row.

## Dates

```yaml
columns:
  - {value: t, label: Issued, format: d.MM.yyyy}         # 5.12.2026
  - {value: t, label: Month, format: month}              # December; December 2025 for another year
  - {value: last_changed, label: Changed, format: datetime}
  - {value: t, label: Day, format: "= fmt.date(v, 'ddd') + ', ' + fmt.time(v)"}   # Sun, 2:00 PM
```

`format` names a date format, a time pattern or an expression:

| Format | Example |
| --- | --- |
| `date` | the localized date: 12/6/2026, 6.12.2026 |
| `datetime` | the date and the time of day: 12/6/2026 2:00 PM |
| `time` | the time of day as Home Assistant writes it (12 or 24 hours, from the profile): 2:00 PM, 14:00 |
| `month` | the month's name, with its year only for another year than this one: December, December 2025, grudzień |
| a time pattern | these tokens, any other text as it is (as in [Chart Grammar Card](https://github.com/tobiasz/chart-grammar-card#formats-and-fmt)); a pattern without any token is a config error |
| `"= expression"` | over `v`, `d`, `fmt`, `hass` (see [Columns](#columns)) |

| Token | Example | Token | Example |
| --- | --- | --- | --- |
| `yyyy` | 2026 | `ddd` | Sun, niedz. (short weekday) |
| `yy` | 26 | `dd` | 06 |
| `MMMM` | December, grudzień (with a day: "6 grudnia") | `d` | 6 |
| `MMM` | Dec, gru | `HH` | 14 |
| `MM` | 12 | `mm` | 05 |

- Without `format`, a date at the start of its day (local midnight, or the first moment of a day whose midnight
  daylight saving time skips) is written as a date (12/6/2026), any other as a date and a time.
- Month and weekday names follow the user's language; next to a day (`d MMMM`) a month takes the form a date writes,
  which differs in some languages.
- In a `format` expression `v` is the cell's value as its column reads it: a number in a column of numbers, a Date
  in a column of dates, otherwise as the row holds it, and the aggregate in group rows and the footer. `fmt.date`,
  `fmt.time`, `fmt.day` and `fmt.month` take Dates and time texts alike.

## Narrow cards

```yaml
columns:
  - {value: t, label: Issued, format: d.MM.yyyy}
  - {value: number, label: Number, hide_below: 520}
  - {value: vat, label: VAT, unit: €, precision: 2, hide_below: 440}
  - {value: gross, label: Amount, unit: €, precision: 2}
```

- `hide_below` compares the card's own width (not the screen's), measured whenever it changes: on a card narrower
  than 520 px the number column hides, below 440 px the VAT too. A phone in portrait is 360 to 430 px wide, the card a
  little less.
- The values of hidden columns move to a line under their row, each after its column's label: "Number E/2026/11
  VAT 17.08 €". Group headings and the footer get the line too, for their aggregates; empty values are left out.
- One column always stays, even when every `hide_below` is above the width. Until the card has a width (before it is
  laid out), every column shows.
- Numbers and dates never wrap; text wraps, long words too; headers wrap between words only. A table still too wide
  scrolls inside the card instead of being cut off.

## Accessibility

- The table is a real `<table>`, named by the card's `name`, with `<thead>`, a `<tbody>` per group and the footer in
  `<tfoot>`. Column headers are `<th scope="col">`; the first cell of every row is its row header
  (`<th scope="row">`), so a screen reader says which row a value belongs to.
- A sortable header holds a `<button>`; the column the table is sorted by has `aria-sort="ascending"` or
  `"descending"`.
- A group heading is a `<th scope="rowgroup">` with a button that has `aria-expanded`; its name is the group's value
  and count ("2026 12 bills"). A closed group's rows are not in the table.
- A column without a `label` is headed by its id, so every sort button has a name (unless you write `label: ''`).
- Keyboard: Tab reaches every sort and group button and Enter or Space presses it. Whenever the table is drawn again
  (that press, a live update, a refresh, a new card width), the focus stays on the button that had it. The focus
  ring is the theme's primary color.
- The line under a row of a narrow card is a row of its own, its values after their column labels.
- Colors are not read out: when a color means something (an unpaid bill), say it in words too, e.g. a column with
  `format: "= v ? 'paid' : 'due'"`.

## Theming

Colors follow the Home Assistant theme: `--primary-text-color` (cells), `--secondary-text-color`, `--divider-color`,
`--card-background-color`, `--ha-card-*`, `--primary-color` (the focus ring) and `--ha-font-family-body`. The theme
colors of `color:` are `--success-color`, `--warning-color`, `--error-color`, `--info-color`, `--primary-color` and
`--secondary-text-color` (`muted`). A theme can restyle just this card with these variables:

| Variable | Default |
| --- | --- |
| `table-grammar-card-background`, `-card-border-radius`, `-card-border-width`, `-card-box-shadow`, `-card-backdrop-filter` | the `ha-card` defaults |
| `table-grammar-icon-background`, `table-grammar-icon-color` | translucent gray, `primary-text-color` (`icon_color` sets the icon's color for one card) |
| `table-grammar-header-color` | `secondary-text-color`: the column headers |
| `table-grammar-divider-color` | `divider-color`: the lines under the headers, between groups and above the footer |
| `table-grammar-row-divider-width` | `1px`: the line under every row but the last; `0` turns these lines off |
| `table-grammar-row-divider-color` | `table-grammar-divider-color`: that line's color |
| `table-grammar-detail-color` | `secondary-text-color`: group counts and the line under a row |
| `table-grammar-range-color`, `-range-border-color` | `primary-text-color`, `divider-color`: the time range buttons |
| `table-grammar-range-active-background`, `-range-active-color` | `primary-color`, `text-primary-color`: the pressed one |

```yaml
# configuration.yaml
frontend:
  themes:
    my_theme:
      table-grammar-header-color: '#94a3b8'
      table-grammar-divider-color: 'rgba(148, 163, 184, 0.2)'
      table-grammar-row-divider-color: 'rgba(148, 163, 184, 0.1)' # fainter lines between the rows
      # table-grammar-row-divider-width: 0                         # or none at all
```

## Languages

The card writes four texts of its own: "Total" (`footer: true`), "No data" (a table without rows and without
`empty`), "row" / "rows" (`count: true`) and "Time range" (what screen readers call the range buttons). They come in
English and Polish, in the language of the user's Home Assistant profile; other languages get the English ones.
Numbers, dates, month and weekday names and the order of text follow the profile's language, number format and time
format in every language. Labels, `empty`, a `footer` label, `count` forms and range labels are yours: write them in
the language of your dashboard. Configuration errors are in English.

## Security

Expressions (`= …` in columns, `sort` and `group_by`, and a dataset's `transform`, `filter` and `fields`) are
JavaScript from the dashboard configuration and run in the browser of everyone who opens the dashboard, as with
`EVAL:` in apexcharts-card or config-template-card. Only dashboard administrators can change that configuration; do
not paste expressions you do not understand. Values from Home Assistant (states, attributes, list items) are written
as text, never as HTML.

## Development

The sources, the tests and the release script are in
[tobiasz/grammar-cards](https://github.com/tobiasz/grammar-cards), with the data layer this card shares with Chart
Grammar Card (datasets, Home Assistant, the pipeline, formatting); this repository holds what HACS installs and what
you read here. Report problems with the card here; pull requests with code go to grammar-cards.

## License

MIT. The built file bundles TanStack Table, TanStack Store and the data transforms of TanStack Charts (MIT) and d3
modules (ISC); their license texts are appended to `dist/table-grammar-card.js`.
