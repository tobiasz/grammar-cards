# Table Grammar Card: guide for AI assistants

For table-grammar-card 0.5.0. Repository: https://github.com/tobiasz/table-grammar-card

You help someone write the YAML of the Home Assistant dashboard card `custom:table-grammar-card`. This file lists
every option the card has. Read all of it before you write a card.

## Rules

- Use only the options in this file. Never invent an option, a value or a field name. The card rejects unknown
  options of a column, of `sort` and of `group_by`, but it ignores unknown card options silently.
- This is not flex-table-card. There is no `entities:`, a column has no `name:`, `data:` or `modify:`, and there are
  no Jinja templates. Expressions are JavaScript in a text that starts with `=`.
- When you are not sure what an attribute holds or whether an option fits, write the smaller card and say what you
  are unsure of.
- `data:` (datasets) is shared with Chart Grammar Card. This file describes everything a table needs. Only for chart
  topics (marks, `pipeline` transforms in depth) read
  https://raw.githubusercontent.com/tobiasz/chart-grammar-card/main/AI.md.
- The card has no visual editor. The user pastes the YAML into the card's code editor.

## How to work

1. Ask for the entity ids. Do not guess them.
2. Ask the user to open Developer tools → States, pick the entity and copy its attributes. Find out:
   - which attribute holds the data, and whether it is a list of objects (`- issued: …`) or a map
     (`2026-11: {…}`, `Paper: 2026-12-09`);
   - the exact keys of the items (case matters);
   - how times are written: ISO 8601, a date `2026-12-05`, a month `2026-11`, epoch numbers.
3. Start with the smallest table that works: `data:` and two or three `columns:`. Add `sort`, `group_by` and
   `footer` once it shows rows.
4. When the card shows an error, read it. It names the option (`column "gross": precision: …`). Fix that option.
5. "No data" means no rows: a wrong entity or attribute, an attribute that is neither a list nor a map, a `filter`
   that drops every row, or no history or statistics inside `span`.
6. An empty column means its `value` matches no field of the rows. Compare it with the item keys.

## YAML pitfalls

- Quote every expression: `value: "= d.net + d.vat"`. Unquoted, it breaks on `: `, ` #` or a comma inside `{…}`.
- Quote `'on'`, `'off'`, `'yes'` and `'no'`. Unquoted, YAML-mode dashboards read them as booleans.
- Quote colors (`'#e57373'`, since `#` starts a comment) and time patterns with a colon (`'HH:mm'`).
- An option without a value (`label:` alone) is an option not set.

## Every option

A complete card. The comments name the other values and sources.

```yaml
type: custom:table-grammar-card
name: Energy bills                  # header title; no name and no icon: no header
icon: mdi:receipt-text-outline
icon_color: '#fbbf24'
header:                             # values next to the title: entity, attribute, name, unit, precision, transform
  - {entity: sensor.energy_bills, name: last bill, unit: €, precision: 2}
#  or a dataset value: {data: bills, value: gross, aggregate: sum (last | first | sum | mean | min | max)}, with
#  vs: another dataset (the change, counted up to now or the end of its own rows), delta: percent | difference | both, better: lower | higher;
#  tap_action, hold_action, double_tap_action: Home Assistant actions (an entity item opens more-info on a tap)
data:                               # datasets by name; each has one source; the table shows one dataset
  bills:
    list: sensor.energy_bills       # a list or a map in an attribute: a row per item, every item (span does not apply)
    attribute: bills                # required with list:; a list of attributes is joined in order
    fields: {t: issued}             # output field ← item key, or "= expression" over the item d
  # Other sources:
  # used: {statistics: sensor.house_energy, period: month, stat: change}
  #   period: 5minute | hour (default) | day | week | month; stat: mean (default) | min | max | sum | state | change
  #   energy per period is stat: change; a map {used: sensor.a, solar: sensor.b} gives a field per key
  # temps: {history: sensor.outdoor_temperature, resample: 1h}
  #   states inside span; resample: 15min, or {every: 1h, func: avg|min|max|sum|first|last, fill: last|'null'|zero}
  #   attribute: x reads an attribute's history; as: intervals, when: 'on' gives {start, end, state}
  # rooms: {state: [sensor.kitchen_temperature, sensor.office_temperature], names: {sensor.kitchen_temperature: Kitchen}}
  # days: {forecast: weather.home, type: daily}          # type: hourly (default) | daily | twice_daily
  # tariffs: {rows: [{zone: Day, price: 0.62}, {zone: Night, price: 0.38}]}   # literal rows
  # weeks: {from: used}                                  # the rows of another dataset (with filter, pipeline)
  # Any dataset: transform: "= v / 1000" (the value v), filter: "= d.v > 0" (false drops the row), names, offset: -1y
dataset: bills                      # the dataset shown; default the first
span: 24h                           # the window of history and statistics (default 24h): 7d, 12mo,
                                    # {length: 12mo, end: month}, {length: 7d, end: day}; units s min h d w mo y
refresh: 5min                       # refetch history and statistics (default 5min, at least 10s); false: only on load
live: true                          # follow entity changes (default); lists within 30 s, states within 10 s
columns:
  - {value: t, label: Issued, format: d.MM.yyyy}   # format: date | datetime | time | month | a time pattern | "= expr"
  - number                          # a field alone: the field is its label
  - {value: energy, label: Energy, unit: kWh, precision: 0, aggregate: sum, hide_below: 440}
  - value: gross                    # a row field, or "= expression" over d (the row), hass, range {start, end, now}
    id: amount                      # the name sort and group_by use; default the field, column_<n> for an expression
    label: Amount                   # header; default the id; '' for none
    unit: €                         # written after numbers
    precision: 2                    # exactly this many decimals (0–20); without it at most 2, not padded
    align: end                      # start | end | center; default end for numbers and dates, start for text
    strong: true                    # bold: true, or "= expression" over v, d, hass
    color: "= d.paid ? null : 'error'"   # success | warning | error | info | primary | muted, a CSS color, or "= expr"
    aggregate: sum                  # sum | mean | count | min | max: shown in group rows and the footer
    sortable: true                  # false: the header does not sort
    digit_grouping: always          # auto | always | never; default the card's
sort: {by: t, order: desc}          # by: a column id, a row field or "= expr"; order: asc | desc (or desc: true)
                                    # several keys: sort: [{by: year, desc: true}, number]; short: sort: t
group_by: {by: year, open: first, count: [bill, bills]}   # short: group_by: year
                                    # open: all (default) | first | none; count: true ("12 rows") or the noun's forms
footer: true                        # a totals row labelled "Total", or footer: My label; needs a column with aggregate
limit: 24                           # the first N rows in the order of sort, before grouping
empty: No bills yet                 # the text of a table without rows (default "No data")
digit_grouping: auto                # thousands: auto (the user's number format) | always (from 4 digits) | never
range: {group: house}               # follow the time range buttons of every card with this group (charts too)
# range: {group: house, options: [7d, {span: {length: 12mo, end: month}, label: Year, period: month}]}
#   options: this card shows the buttons; an option is a span or {span, label, period, resample}; period replaces
#   the statistics period, resample the history resample; lists are not changed; a second press clears it
```

## The fields of rows

A column, `sort` and `group_by` read these fields by name:

- `list:` with a list of objects: the `fields` first, then the time fields (see the last item), `entity` and
  `series`, then every key of the item as it is. A later field never overwrites an earlier one, except an item key
  named like a time field: the item's own value wins over the time field.
- `list:` with a map: one row per entry, in order. `key` is the key as text, `t` the key as a time when it is one, and
  `v` the value when it is a number or a text. When the value is an object, its keys are fields of the row
  (`{"2026-11": {paid: 147.6}}` gives `key: "2026-11"`, `t`, `paid`).
- `history:` and `statistics:` of one entity or a list: `t`, `v`, `entity`, `series` (the name). With a map
  `{used: sensor.a, solar: sensor.b}`: `t` and one field per key, `used` and `solar`.
- `state:`: `t` (now), `v` (the state as a number, else empty), `state` (as it is), `last_changed`, `last_updated`,
  every attribute by its name, `entity`, `series`.
- `forecast:`: `t`, then the item's keys: `temperature`, `templow` (daily only), `precipitation`,
  `precipitation_probability`, `humidity`, `wind_speed`, `condition`. There is no `v`.
- Rows with a time `t` also get `hour` (0–23), `day` ("12/6"), `weekday` ("Sun"), `month` ("Dec 2026"), `year`
  (2026) and `date` (local midnight), unless the item has a key of that name: then the field is the item's value.
- A time is ISO 8601, a date `2026-12-05` (local midnight), a month `2026-11` (the 1st), a local time
  `2026-12-06 00:15`, or epoch seconds or milliseconds. Give a list item's time to `t` with `fields: {t: <key>}`.

## How cells are written

- A column with `unit`, `precision` or `aggregate: sum` / `mean` holds numbers, numeric text too (`"12.5"`).
  Anything else in it is an empty cell.
- A column with a date `format` or a time pattern holds times. Without a format, a column holds dates when most
  values are Dates or day texts; such a date at midnight is written as a date, any other as a date and a time.
- Other values are text, as they are. `null`, `""`, a missing field and an invalid date are empty cells, sorted last.
- Time pattern tokens: `yyyy` 2026, `yy` 26, `MMMM` December, `MMM` Dec, `MM` 12, `ddd` Sun, `dd` 06, `d` 6,
  `HH` 14, `mm` 05. Any other text is written as it is.
- `format: month` writes "December", with the year only for another year ("December 2025").
- Expressions see:
  - `value`, `sort` and `group_by`: `d` (the row), `hass`, `range`;
  - `format`: `v` (the cell's value), `d` (null in group rows and the footer), `fmt`, `hass`. `fmt(v, 1)` writes a
    number; `fmt.date(v)`, `fmt.date(v, 'ddd d MMM')`, `fmt.time(v)`, `fmt.day(v)` and `fmt.month(v)` write times;
  - `strong` and `color`: `v`, `d`, `hass`. They decide for rows only; `strong: true` and a fixed color also apply
    to group rows and the footer.
- Numbers, dates and month names follow the user's Home Assistant profile. The card's own texts ("Total",
  "No data", "rows") are English or Polish. Write labels, `empty`, the `footer` label and `count` forms in the
  dashboard's language.

## Sorting, groups, footer, narrow cards

- Without `sort`, rows keep the dataset's order. Text sorts in the user's language, with numbers inside it by value.
- A click on a sortable header sorts by that column; the next click reverses it.
- `group_by` makes a heading row per value, with the group's aggregates in their columns and an open or closed
  toggle. `by` can be a field that is no column (`year`, `month`, `weekday` from `t`, or any item key).
- `count: [bill, bills]` writes "12 bills". Give as many forms as the language has: `[faktura, faktury, faktur]`.
- `footer` holds the aggregates over every row shown (after `limit`).
- `hide_below: 520` hides the column on a card narrower than 520 px and writes its values in a line under the row.
  A phone is 360 to 430 px wide. One column always stays.
- In a sections view the card spans the full width.

## Common mistakes

- `aggregate: avg` or `average`: write `mean`.
- `footer: true` without any column with `aggregate`: an error. Add an aggregate or remove the footer.
- `format: "0.00"` or `format: number`: an error, a format is not for numbers. Use `precision: 2` and `unit`.
- Tokens are case-sensitive: `dd/mm` writes minutes, the month is `MM`. Moment or strftime styles (`DD.MM.YYYY`,
  `%d.%m.%Y`) are wrong: write `dd.MM.yyyy`.
- The same field twice (a sum and a max of `gross`): give the second column its own `id:`. Two columns with one id are
  an error.
- `id:` starting with `~`: an error. That prefix belongs to the card.
- `hide_below: 520px` or `precision: '2'`: write plain numbers.
- `limit: 0`, `limit: all`: `limit` is a whole number above 0. Leave it out for every row.
- `sort: {by: t, direction: desc}`: only `by`, `order` and `desc` exist. `group_by` takes only `by`, `open`, `count`.
- `open: last` or `open: true`: write `all`, `first` or `none`.
- An item key named like a time field (`month`, `year`, `day`, `hour`, `weekday`, `date`) is the item's own value,
  not the one from `t`: bills with `month: "2024-01"` and `group_by: month` group by that text.
- `group_by: year` on rows without `t`: there is no `year` field. Map the time with `fields: {t: <key>}`.
- `list:` without `attribute:`, two sources in one dataset (`list:` and `state:`), or none (`{entity: sensor.x}`): an
  error.
- `span: 1month`, `span: 1 year`, `refresh: 5minutes`: an error that names the option (`span: "1month" is not a
  duration`). Write `1mo`, `1y`, `5min`; `refresh` takes no `mo` or `y`.
- `span` and a list: lists show every item whatever the span. Use `limit`, or a dataset
  `filter: "= +d.t >= range.now"` for future items only.
- `digit_grouping` on a column of `year` or `hour`: not needed, they are never grouped ("2026").
- Time range buttons: `range: {group, options}` only (no `ranges:` or `buttons:`), and the cards that follow them
  need `range: {group: <the same name>}`. A range changes history and statistics, never a list.
- flex-table-card habits: `name:` → `label:`, `data:` → `value:`, `modify:` → a `value` or `format` expression,
  `sort_by:` → `sort:`, `max_rows:` → `limit:`.

## Examples

Bills kept as a list in an attribute, grouped by year, with sums and a footer:

```yaml
type: custom:table-grammar-card
name: Energy bills
icon: mdi:receipt-text-outline
data:
  bills: {list: sensor.energy_bills, attribute: bills, fields: {t: issued}}
columns:
  - {value: t, label: Issued, format: d.MM.yyyy}
  - {value: number, label: Number, hide_below: 520}
  - {value: energy, label: Energy, unit: kWh, precision: 0, aggregate: sum}
  - {value: gross, label: Amount, unit: €, precision: 2, aggregate: sum, strong: true}
sort: {by: t, order: desc}
group_by: {by: year, open: first, count: [bill, bills]}
footer: true
```

Energy per month from long-term statistics, the last 12 months:

```yaml
type: custom:table-grammar-card
name: Energy per month
icon: mdi:lightning-bolt-outline
span: {length: 12mo, end: month}
data:
  months: {statistics: sensor.house_energy, period: month, stat: change}
columns:
  - {value: t, label: Month, format: month}
  - {value: v, label: Energy, unit: kWh, precision: 0, aggregate: sum}
sort: {by: t, order: desc}
footer: true
```

A daily weather forecast:

```yaml
type: custom:table-grammar-card
name: Forecast
icon: mdi:weather-partly-cloudy
data:
  days: {forecast: weather.home, type: daily}
columns:
  - {value: t, label: Day, format: ddd d MMM}
  - {value: condition, label: Sky}
  - {value: templow, label: Low, unit: °C, precision: 0, aggregate: min}
  - {value: temperature, label: High, unit: °C, precision: 0, aggregate: max}
  - {value: precipitation, label: Rain, unit: mm, precision: 1, aggregate: sum, hide_below: 440}
footer: All days
```

The most expensive hours from a map attribute `{"2026-12-06T14:00:00+01:00": 212, …}`:

```yaml
type: custom:table-grammar-card
name: Expensive hours
icon: mdi:cash-clock
data:
  prices: {list: sensor.spot_price, attribute: prices}
columns:
  - {value: t, label: Hour, format: 'ddd HH:mm'}
  - {value: v, label: Price, unit: EUR/MWh, precision: 0, aggregate: mean}
sort: {by: v, order: desc}
limit: 6
footer: Average
```
