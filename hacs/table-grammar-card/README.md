# Table Grammar Card

A Home Assistant dashboard card for tables: lists kept in attributes (bills, alerts, forecasts), history, long-term
statistics and current states, as a sortable table with groups, totals and per-column formats, built on
[TanStack Table](https://tanstack.com/table). Its `data:` option is the same as in
[Chart Grammar Card](https://github.com/tobiasz/chart-grammar-card).

Status: early (0.x), not released yet. Built on TanStack Table 9. Not affiliated with TanStack.

## Installation

**HACS**: add this repository as a custom repository (category *Dashboard*), install *Table Grammar Card*, reload the
browser.

**Manual**: copy `dist/table-grammar-card.js` to `/config/www/`, then add it under *Settings → Dashboards → ⋮ →
Resources* as a JavaScript module: `/local/table-grammar-card.js`.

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

More in [examples/](examples/).

## Card options

| Option | Meaning |
|---|---|
| `name`, `icon`, `icon_color`, `header` | the card's header, as in Chart Grammar Card |
| `data` | datasets, as in Chart Grammar Card; a list shows every item (not only those inside `span`) |
| `dataset` | the dataset the table shows (default: the first) |
| `span`, `refresh`, `live` | the window of history and statistics, the refresh interval, live updates |
| `columns` | the columns (below); a plain field name is a column too: `- number` |
| `sort` | a column id (or row field), `{by, order: asc \| desc}` or `{by, desc: true}`, or a list of them |
| `group_by` | a column id or row field (`year`), or `{by, open: first \| all \| none, count: true \| [one, many]}` |
| `footer` | `true` (labelled in the user's language) or a label: a row of each column's `aggregate` |
| `limit` | the first N rows in the order of `sort`; a header click reorders only those |
| `empty` | the text of a table without rows |
| `digit_grouping` | `auto` (default: as the user's number format), `always` ("1 234,50" in Polish too), `never` |

## Column options

| Option | Meaning |
|---|---|
| `value` | a row field, or `"= expression"` over the row `d`, `hass` and `range` |
| `id` | the name `sort` and `group_by` use (default: the field) |
| `label` | the column header |
| `unit`, `precision` | "12,50 €": the unit after a no-break space, exactly `precision` decimals (at most two without) |
| `format` | `date`, `datetime`, `time`, `month`, a time pattern (`d.MM.yyyy`, `MMM yyyy`) or `"= expression"` over `v`, `d`, `fmt` |
| `align` | `start`, `end` or `center` (numbers and dates default to `end`, except in the first column) |
| `strong` | bold cells: `true` or `"= expression"` |
| `color` | a CSS color, a theme color (`success`, `warning`, `error`, `info`, `primary`, `muted`) or `"= expression"` |
| `aggregate` | `sum`, `mean`, `count`, `min` or `max`, shown in group rows and the footer |
| `hide_below` | a card width in px: below it the column hides and its values move to a line under each row |
| `sortable` | `false`: the header does not sort |
| `digit_grouping` | as the card option, for this column |

## Theming

The card follows Home Assistant's theme variables. These restyle just this card: `--table-grammar-card-background`,
`--table-grammar-card-border-radius`, `--table-grammar-card-border-width`, `--table-grammar-card-box-shadow`,
`--table-grammar-card-backdrop-filter`, `--table-grammar-icon-background`, `--table-grammar-icon-color`,
`--table-grammar-header-color` (column headers), `--table-grammar-detail-color` (counts, lines under rows) and
`--table-grammar-divider-color`.

## Security

`"= …"` expressions are JavaScript from the dashboard: they run in the browser of everyone who opens it, as in Chart
Grammar Card. Use only dashboards you trust.

## License

MIT
