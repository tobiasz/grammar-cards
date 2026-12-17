# Benchmark

How long a chart card takes from being mounted to its lines being drawn, in a browser, on synthetic data. It compares
builds of Chart Grammar Card with each other and with ApexCharts Card on the same data.

## Running it

```sh
npm install
npm install --no-save playwright-core
npx playwright-core install chromium        # or CHROMIUM=/path/to/chromium for a browser you have
node build.mjs                              # dist/chart-grammar-card.js

mkdir -p benchmark/vendor
gh release download v3.1.0 -R RomRider/apexcharts-card -p apexcharts-card.js -D benchmark/vendor
gh release download v0.12.0 -R tobiasz/chart-grammar-card -p chart-grammar-card.js -O benchmark/vendor/chart-grammar-card-0.12.0.js

node benchmark/run.mjs \
  v0.12.0=benchmark/vendor/chart-grammar-card-0.12.0.js \
  now=dist/chart-grammar-card.js \
  apex=benchmark/vendor/apexcharts-card.js
```

- `--source history` reads history (`history:` datasets, through a fake `history/history_during_period`) instead of a
  list in an attribute; ApexCharts is left out there (see Limits).
- `--iterations 20` (default) and `--only 10k,100k` choose how much to run. A full run of three cards takes about five
  minutes.
- The medians are printed; every sample, the heap and DOM size go to `benchmark/results/` (not in git).
- `node benchmark/profile.mjs --scenario 100k dev=dist/chart-grammar-card-dev.js@chart-grammar-card-dev`, after
  `node build.mjs --dev`, prints the functions with the most CPU time over three mounts.
- `node benchmark/rows.ts` times row building alone, in Node.

Absolute times depend on the machine. Compare cards within one run, not numbers from different runs or computers.

## Method

- `page.html` has a stand-in `<ha-card>` and a fake `hass` with sensors `sensor.bench_0…`: `points` values each over
  the 23 hours up to now, the same timestamps and values for every card, as `[{t: ISO time, v}]` in the attribute
  `data`.
- Chart Grammar Card reads them with a `list:` dataset (`fields: {t: t, v: v}`) or from history; ApexCharts with a
  `data_generator` that returns `[time, value]` pairs. Both draw straight lines, 600 px wide and 240 px high, without
  point markers or animation; Chart Grammar Card without its accessible description and table button.
- A sample is a fresh browser context: the bundle is loaded and the data made first, then the clock starts, the cards
  are created and configured as Home Assistant does it (`setConfig`, `hass`, into the page) and it stops when every
  card has drawn one long SVG path per series, plus two animation frames.
- 20 samples per card and scenario after a warmup round, one of each card per round, the order reversed every other
  round. Median and 95th percentile.

| Scenario  | Cards | Series per card | Points per series |
| --------- | ----- | --------------- | ----------------- |
| 1k        | 1     | 1               | 1,000             |
| 10k       | 1     | 1               | 10,000            |
| 50k       | 1     | 5               | 10,000            |
| 100k      | 1     | 5               | 20,000            |
| dashboard | 10    | 2               | 1,000             |

## Results, 17 December 2026

MacBook Pro M1 Pro, macOS, headless Chromium 134, Playwright 1.51. Median time to drawn lines, ms (95th percentile
within 10% unless noted).

List in an attribute (both cards read the same data):

| Scenario  | 0.12.0 | + day labels | + setOwn | ApexCharts 3.1.0 |
| --------- | -----: | -----------: | -------: | ---------------: |
| 1k        |     45 |           44 |   **42** |               50 |
| 10k       |    109 |           92 |       92 |           **63** |
| 50k       |    380 |          285 |      246 |          **100** |
| 100k      |    671 |          498 |      437 |          **146** |
| dashboard |    198 |          160 |  **145** |              165 |

History (Chart Grammar Card only):

| Scenario  | 0.12.0 | + day labels |
| --------- | -----: | -----------: |
| 1k        |     40 |           37 |
| 10k       |     84 |           67 |
| 50k       |    260 |          182 |
| 100k      |    495 |          316 |
| dashboard |    168 |          127 |

Bundles: Chart Grammar Card 420 KB (139 KB gzip), ApexCharts Card 1.78 MB (515 KB gzip). Heap in use right after the
lines are drawn (garbage included): 6 MB against 24 MB at 1k, 28 MB against 38 MB for the dashboard, 100 MB against
52 MB at 100k. DOM nodes of the dashboard: 619 against 1,370.

## What the time goes into

A CPU profile at 100k points from a list (`profile.mjs`), per mount, before the setOwn change: about 300 ms build the
rows, 70 ms are TanStack Charts (30 of them checking and inferring the keys of groups, row by row) and 55 ms are the
browser's layout and painting. ApexCharts keeps a point as a `[time, value]` pair; Chart Grammar Card makes a row
`{t, v, hour, day, weekday, month, year, date, entity, series, …}` of every point, so the same card can show hours,
days, facets, tables and expressions over them. That costs per point, so it barely shows at 1k and dominates at 100k.

- **Day labels** (`dayLabels`): `day`, `weekday` and `month` were formatted with Intl for every row, three calls per
  point; now once per local day of a build.
- **setOwn**: every field of a row was set with `Object.defineProperty` (so a key `__proto__` from data stays data);
  now a key the row does not have yet is assigned, which makes the same property.
- Still open: deriving the calendar fields only when the card uses them, building list rows without temporary arrays,
  a faster path for ISO times, and explicit keys for TanStack Charts.
- Tried and dropped: calendar fields as lazy getters. Building and reading rows got slower, and the properties were no
  longer plain data.

## Limits

- A fake Home Assistant in headless Chromium, not a dashboard in Home Assistant: no websocket, no theme, no other
  cards.
- ApexCharts is measured through `data_generator` only. Its history goes through `history/stream` (with its own
  timers when the window ends now), which this page does not fake faithfully, so there is no history comparison.
- The time is the first draw. Updates (a new state every few seconds), long-running memory (a wall tablet) and loading
  the bundle are not measured yet.
