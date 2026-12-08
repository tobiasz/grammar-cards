# Grammar Cards

Declarative Home Assistant dashboard cards on [TanStack](https://tanstack.com): you describe **datasets** from Home
Assistant (history, long-term statistics, intervals, lists kept in attributes, weather forecasts, current states),
shaped by data transforms, and the card draws them. This repository holds the sources of every card and the data
layer they share; each card is installed from its own repository (HACS installs one card per repository).

| Card | Install from | What it draws |
| --- | --- | --- |
| Chart Grammar Card | [tobiasz/chart-grammar-card](https://github.com/tobiasz/chart-grammar-card) | TanStack Charts marks (`lineY`, `barY`, `cell`, `facet`…) in YAML |

Documentation, examples and issues of a card are in its repository; their sources are under `hacs/<card>/` here.

## Layout

```
src/core/        what every card needs: datasets (`data:`) and their checks, fetching from Home Assistant, the
                 pipeline, formatting in the user's locale, the header
src/chart/       the chart card
src/table/       the table card
test/            mirrors src/ (test/core, test/chart, test/table), with a fake Home Assistant in test/fixtures
hacs/<card>/     what the card's HACS repository holds: README, MIGRATION, examples, images, hacs.json
demo/            every example in a page, light and dark, for screenshots; home.html: a home dashboard on a fake year
scripts/         publish.mjs: docs and releases to a card's repository
```

[docs/architecture.md](docs/architecture.md) describes the layers and the dependency rules, which
`test/architecture.test.ts` checks: core imports only core, a card imports only itself and core.

## Development

Strict TypeScript; Node 24 runs the sources and tests directly (type stripping), esbuild bundles each card.

```sh
npm install
npm test           # builds dist/, then node:test in three time zones, without a browser: core, the cards, every
                   # documented card and the built bundles
npm run typecheck  # tsc over src/ and test/
npm run lint       # oxlint with type-aware rules (tsgolint), e.g. promises left without await; .oxlintrc.json
npm run format     # oxfmt (Prettier style, 120 columns, single quotes; .oxfmtrc.json); CI runs format:check
npm run build      # dist/chart-grammar-card.js (minified, third-party licenses appended)
npm run dev        # dist/chart-grammar-card-dev.js, element <chart-grammar-card-dev>, next to an installed card
```

The demo: `npm run build && python3 -m http.server 8765`, then http://localhost:8765/demo/ (every example) or
http://localhost:8765/demo/home.html (four cards on one time range, as on a dashboard; `?theme=light` for the light theme).

## Publishing

A card's repository gets its files from `hacs/<card>/`, the license and the built bundle:

```sh
node scripts/publish.mjs chart-grammar-card --docs                 # README, docs and examples only
node scripts/publish.mjs chart-grammar-card --release notes.md     # a release: VERSION from src/chart/names.ts
```

`--dry-run` shows what would change. A release needs `main` clean, pushed and green in CI; it tags the card's
repository `v<VERSION>` with a GitHub release of the file (what HACS downloads) and this one `<card>-v<VERSION>`.

## License

MIT. The built files bundle TanStack (MIT) and d3 modules (ISC); their license texts are appended to each bundle.
