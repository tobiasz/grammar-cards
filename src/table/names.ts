// Every public name of the card in one place, so a rename is a one-file change.
// A dev build overrides the element name (see package.json "dev") so it can run next to the installed card.

// Replaced by esbuild's `define` in a dev build (build.mjs); undeclared everywhere else.
declare const CARD_TAG_OVERRIDE: string | undefined;

export const CARD_TAG: string = typeof CARD_TAG_OVERRIDE !== 'undefined' ? CARD_TAG_OVERRIDE : 'table-grammar-card';
export const CARD_TITLE = 'Table Grammar Card';
export const CARD_DESCRIPTION =
  'Sortable, grouped tables with totals from Home Assistant lists, history and statistics, built on TanStack Table';
export const DOCUMENTATION_URL = 'https://github.com/tobiasz/table-grammar-card';
// window[GLOBAL_NAME]: {version} for other modules.
export const GLOBAL_NAME = 'tableGrammarCard';
// Theme variables: --<prefix>-card-background, --<prefix>-icon-color, … (see README, "Theming").
export const CSS_PREFIX = '--table-grammar';
export const VERSION = '0.3.0';
