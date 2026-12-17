# Benchmark

How long a chart card takes from being mounted to its lines being drawn, in a browser, on synthetic data. It is here
to find where Chart Grammar Card spends its time: it compares its builds with each other, and with ApexCharts Card and
mini-graph-card on the same data, as a reference. If a card is set up here in a way that makes it slower than it
needs to be, a correction is welcome.

## Running it

```sh
npm install
npm install --no-save playwright-core
npx playwright-core install chromium        # or CHROMIUM=/path/to/chromium for a browser you have
node build.mjs                              # dist/chart-grammar-card.js

mkdir -p benchmark/vendor
gh release download v0.12.0 -R tobiasz/chart-grammar-card -p chart-grammar-card.js -O benchmark/vendor/chart-grammar-card-0.12.0.js
gh release download v3.1.0 -R RomRider/apexcharts-card -p apexcharts-card.js -D benchmark/vendor
gh release download v0.13.0 -R kalkih/mini-graph-card -p mini-graph-card-bundle.js -D benchmark/vendor

node benchmark/run.mjs --source list \
  v0.12.0=benchmark/vendor/chart-grammar-card-0.12.0.js \
  now=dist/chart-grammar-card.js \
  apex=benchmark/vendor/apexcharts-card.js
node benchmark/run.mjs --source history \
  v0.12.0=benchmark/vendor/chart-grammar-card-0.12.0.js \
  now=dist/chart-grammar-card.js \
  mini=benchmark/vendor/mini-graph-card-bundle.js
```

- A card is `name=bundle.js`: a name starting with `apex` is ApexCharts Card (list only), `mini` mini-graph-card
  (history only), anything else a Chart Grammar Card build (`@tag` for a dev build's element name).
- `--iterations 20` (default) and `--only 10k,100k` choose how much to run, `--cpu-slowdown 6` slows the CPU (see
  [Slower devices](#slower-devices)). A full run of three cards takes about five minutes.
- The medians are printed; every sample, the heap and DOM size go to `benchmark/results/` (not in git).
- `node benchmark/profile.mjs --source history --scenario 100k dev=dist/chart-grammar-card-dev.js@chart-grammar-card-dev`,
  after `node build.mjs --dev`, prints the functions with the most CPU time over three mounts.
- `node benchmark/rows.ts` times row building alone, in Node.
- `node benchmark/longrun.mjs`: removed cards and live updates, see [Long-running](#long-running-removed-cards-and-live-updates).

Absolute times depend on the machine. Compare cards within one run, not numbers from different runs or computers.

## Method

- `page.html` has a stand-in `<ha-card>` and a fake `hass` with sensors `sensor.bench_0…`: `points` values each over
  the 23 hours up to now, the same timestamps and values for every card. They are in the attribute `data` as
  `[{t: ISO time, v}]`, and the fake recorder answers history with them: `history/history_during_period` over the
  websocket and the REST `history/period` (with `minimal_response`).
- **List**: Chart Grammar Card reads the attribute with a `list:` dataset (`fields: {t: t, v: v}`), ApexCharts Card with
  a `data_generator` that returns `[time, value]` pairs.
- **History**: Chart Grammar Card with a `history:` dataset, mini-graph-card with its own history request.
  mini-graph-card averages states into `points_per_hour` buckets; it gets as many buckets as there are points, so it
  draws all of them (by default it draws one point per two hours).
- Every card draws straight lines, 600 px wide and 240 px high, without point markers, fill or animation. Chart Grammar
  Card without its accessible description and table button, mini-graph-card without its name, icon and state.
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

MacBook Pro M1 Pro, macOS, headless Chromium 134, Playwright 1.51. Median time to drawn lines, ms; the 95th
percentile is within 10% of it. "now" is the main branch after the two changes below (day labels and setOwn).

| List      | Chart Grammar 0.12.0 | Chart Grammar now | ApexCharts Card 3.1.0 |
| --------- | -------------------: | ----------------: | --------------------: |
| 1k        |                   42 |                42 |                    49 |
| 10k       |                  115 |                92 |                    64 |
| 50k       |                  352 |               250 |                    97 |
| 100k      |                  656 |               411 |                   142 |
| dashboard |                  195 |               142 |                   165 |

| History   | Chart Grammar 0.12.0 | Chart Grammar now | mini-graph-card 0.13.0 |
| --------- | -------------------: | ----------------: | ---------------------: |
| 1k        |                   42 |                40 |                     22 |
| 10k       |                   87 |                70 |                     28 |
| 50k       |                  270 |               168 |                     63 |
| 100k      |                  470 |               308 |                    121 |
| dashboard |                  143 |               108 |                     44 |

Heap in use right after the lines are drawn (garbage included), MB:

| Scenario  | Chart Grammar now (list / history) | ApexCharts Card | mini-graph-card |
| --------- | ---------------------------------: | --------------: | --------------: |
| 1k        |                              6 / 7 |              22 |               4 |
| dashboard |                            21 / 27 |              38 |              12 |
| 100k      |                          100 / 107 |              58 |              52 |

Bundles: Chart Grammar Card 420 KB (139 KB gzip), ApexCharts Card 1.78 MB (515 KB gzip), mini-graph-card 124 KB.
DOM nodes of the dashboard: 619 (Chart Grammar), 1,370 (ApexCharts), 289 (mini-graph-card, which draws no axes).

The cards do different amounts: mini-graph-card draws a line without axes, ticks or grid; ApexCharts Card and Chart
Grammar Card draw axes, grid and legend, and Chart Grammar Card makes every point a row that marks, facets, tooltips,
tables and expressions can use.

## Slower devices

`--cpu-slowdown 6` slows the page's CPU that many times, as DevTools does. 6× and 10× slower than this laptop stand in,
roughly, for a mid-range and a cheap wall tablet; only the CPU is slowed, not the GPU or memory, so a real tablet can
differ. Typical sizes, 7 rounds, median ms, CPU 6× / 10× slower:

| Scenario  | Chart Grammar, list | ApexCharts Card | Chart Grammar, history | mini-graph-card |
| --------- | ------------------: | --------------: | ---------------------: | --------------: |
| 1k        |           215 / 419 |       384 / 706 |              215 / 385 |       124 / 225 |
| 10k       |           459 / 902 |       421 / 848 |              402 / 757 |       188 / 315 |
| dashboard |          948 / 1740 |     1361 / 2741 |             738 / 1355 |       348 / 636 |

A chart of a day of one sensor draws in a fifth to two fifths of a second, a dashboard of ten in one to two seconds.

## Long-running: removed cards and live updates

`node benchmark/longrun.mjs --source list|history name=bundle.js …`, one card of 1 series of 10,000 points:

- **Removed cards**: the card is mounted 30 times in one page (each mount replaces the previous card), then removed.
  After a full garbage collection: how many of the 30 cards are still in memory (weak references), what they left
  open (websocket subscriptions, intervals, timeouts of a second or more) and the heap.
- **Live updates**: the sensor gets a new value every 2 s for a minute, as a new `hass` object, as Home Assistant
  sends it. A MutationObserver notes when a line changes; the main thread's busy time comes from the browser's
  performance metrics.

| Removed cards        | Still in memory | Left open   | Heap with a card → after removal |
| -------------------- | --------------: | ----------- | -------------------------------- |
| Chart Grammar, list  |         1 of 30 | nothing     | 9.5 → 5.3 MB                     |
| Chart Grammar, hist. |         1 of 30 | nothing     | 10.0 → 5.8 MB                    |
| ApexCharts Card      |         0 of 30 | one timeout | 7.7 → 6.8 MB                     |
| mini-graph-card      |        30 of 30 | nothing     | 5.3 → 87.5 MB                    |

Chart Grammar Card keeps one card, the same one after 5, 10 or 30 mounts: something holds the last one, it does not
add up. mini-graph-card kept every card it drew here, about 2.9 MB each, with nothing left open on `window` or
`document`, no timers and no subscriptions, and not through the `hass` object; why, this benchmark does not show. It
matters where cards are made again (editing a dashboard), not where the same card is shown again.

| Live updates, a minute | Lines redrawn | Time to redraw | Main thread per update | Heap before → after |
| ---------------------- | ------------: | -------------: | ---------------------: | ------------------- |
| Chart Grammar, list    |       2 of 30 |     up to 30 s |                   7 ms | 9.5 → 9.9 MB        |
| ApexCharts Card, list  |      30 of 30 |         534 ms |                  40 ms | 7.7 → 9.2 MB        |
| Chart Grammar, history |       6 of 30 |     up to 10 s |                  14 ms | 10.0 → 12.1 MB      |
| mini-graph-card, hist. |      30 of 30 |        1025 ms |                  29 ms | 5.3 → 5.5 MB        |

Chart Grammar Card redraws a live chart at most once per 10 s for history and once per 30 s for lists, with every
change since then: it does less work per update, and its line is up to that much behind. ApexCharts Card and
mini-graph-card redraw for every new value, half a second to a second later.

## What the time goes into

ApexCharts Card keeps a point as a `[time, value]` pair; Chart Grammar Card makes a row `{t, v, hour, day, weekday,
month, year, date, entity, series, …}` of every point. That costs per point, so it barely shows at 1k and dominates
at 100k. Two changes so far:

- **Day labels** (`dayLabels`): `day`, `weekday` and `month` were formatted with Intl for every row, three calls per
  point; now once per local day of a build.
- **setOwn**: every field of a row was set with `Object.defineProperty` (so a key `__proto__` from data stays data);
  now a key the row does not have yet is assigned, which makes the same property.

A CPU profile at 100k points of history after them, per mount of about 230 ms in a build without any calendar fields:
about 115 ms in TanStack Charts (some 40 of them inferring and checking the key of every point, which a `key` given
by the card skips), 40 ms in the browser's layout and painting, 25 ms of garbage collection, and the card's own data
steps.

Tried and not pursued:

- **Calendar fields only when the card uses them**: a build with no calendar fields at all, the most this could give,
  is 10–12% faster at 50k and 100k points (history 100k: 280 ms instead of 316) and about the same at 1k. Not worth
  making the shape of a row depend on the config.
- **Calendar fields as lazy getters**: building and reading rows got slower, and the properties were no longer plain
  data.

Still open: keys for TanStack Charts from the card, building list rows without temporary arrays, a faster path for
ISO times.

## Limits

- A fake Home Assistant in headless Chromium, not a dashboard in Home Assistant: no websocket, no theme, no other
  cards.
- ApexCharts Card is measured through `data_generator` only. Its history goes through `history/stream` (with its own
  timers when the window ends now), which this page does not fake faithfully, so there is no history comparison with
  it; mini-graph-card reads history from the REST API, which it does fake.
- Loading the bundle (download, parsing) is not measured: the clock starts once it is loaded.
- The long-running test is a minute and 30 mounts, not days on a wall tablet.
