// The card's CSS. Every visual default comes from Home Assistant theme variables; the card's own variables (prefix
// `P`) let a theme restyle just this card. The card, its header, states, error view and badge look as every card of
// the family does (cardCss).
//
// The table fills the card: text wraps (anywhere, long words too), headings between words, numbers and dates not at
// all; numbers line up in tabular figures. Columns with `hide_below` hide below a measured card width (card.ts), so a 390 px phone shows the rest
// without scrolling; should a table still be too wide, it scrolls inside the card rather than being cut off.

import { cardCss, HEADER_HTML } from '../../core/ui/card-styles.ts';
import { CSS_PREFIX as P } from '../names.ts';

export const STYLE = `${cardCss(P)}
  .corner { position: absolute; top: 10px; right: 12px; left: 40%; z-index: 2; display: flex; justify-content: flex-end;
    pointer-events: none; }
  .corner > * { pointer-events: auto; }
  .table { padding: 4px 16px 12px; overflow-x: auto; color: var(--primary-text-color);
    font: 14px/1.4 var(--ha-font-family-body, Roboto, sans-serif); }
  .table.error { padding: 16px; color: var(--error-color, #db4437); white-space: pre-wrap; font-size: 13px; }
  .table table { width: 100%; border-collapse: collapse; border-spacing: 0; font-variant-numeric: tabular-nums; }
  .table th, .table td { padding: 6px 6px; text-align: start; vertical-align: baseline; font-weight: 400;
    overflow-wrap: anywhere; }
  .table tr > :first-child { padding-inline-start: 0; }
  .table tr > :last-child { padding-inline-end: 0; }
  .table .end { text-align: end; white-space: nowrap; overflow-wrap: normal; }
  .table .nowrap { white-space: nowrap; overflow-wrap: normal; }
  .table .center { text-align: center; }
  .table .strong { font-weight: 600; }
  /* A line under every row (a row with a detail line: under that line), but not under the last one: the card's
     edge or the footer's line ends the table. A theme turns the lines off with a width of 0. */
  .table tbody tr > * { border-bottom: var(${P}-row-divider-width, 1px) solid
    var(${P}-row-divider-color, var(${P}-divider-color, var(--divider-color, rgba(0, 0, 0, 0.12)))); }
  .table tbody tr.with-detail > *, .table tbody:last-of-type tr:last-child > * { border-bottom: 0; }
  /* Headings break between words only: a column is at least as wide as its longest word. */
  .table thead th { overflow-wrap: normal; padding-top: 4px; font-size: 12px; font-weight: 500; line-height: 16px;
    color: var(${P}-header-color, var(--secondary-text-color));
    border-bottom: 1px solid var(${P}-divider-color, var(--divider-color, rgba(0, 0, 0, 0.12))); }
  /* A sortable header is a button that looks like its text; the arrow shows the current sort. */
  .sort { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; margin: 0; padding: 0; border: 0;
    background: none; font: inherit; color: inherit; text-align: inherit; cursor: pointer; border-radius: 4px; }
  .end .sort { flex-direction: row-reverse; }
  .sort:hover, th[aria-sort] .sort { color: var(--primary-text-color); }
  .sort:focus-visible, .toggle:focus-visible { outline: 2px solid var(--primary-color, #03a9f4); outline-offset: 2px; }
  .arrow { flex: 0 0 auto; display: none; width: 5px; height: 5px; margin: 0 2px; border: solid currentColor;
    border-width: 0 1.5px 1.5px 0; transform: translateY(-2px) rotate(45deg); }
  th[aria-sort] .arrow { display: inline-block; }
  th[aria-sort="ascending"] .arrow { transform: translateY(1px) rotate(-135deg); }
  /* Group rows: a toggle with the group's value and count, its aggregates in their columns. */
  .table tbody.group tr.heading > * { padding-top: 10px; font-weight: 500;
    border-top: 1px solid var(${P}-divider-color, var(--divider-color, rgba(0, 0, 0, 0.12))); }
  .table thead + tbody.group tr.heading > * { border-top: 0; }
  .table tbody.group tr.heading > .strong { font-weight: 600; }
  /* Inline content, not flex: the spaces between the label and the count are text (the button's name has them). */
  .toggle { display: inline-block; max-width: 100%; margin: 0; padding: 0; border: 0; background: none; font: inherit;
    color: inherit; text-align: start; cursor: pointer; border-radius: 4px; }
  .chevron { display: inline-block; vertical-align: middle; width: 6px; height: 6px; margin: -3px 9px 0 1px;
    border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(-45deg); transition: transform 0.15s; }
  .toggle[aria-expanded="true"] .chevron { transform: rotate(45deg); }
  .count { margin-inline-start: 4px; font-weight: 400; font-size: 12px; white-space: nowrap;
    color: var(${P}-detail-color, var(--secondary-text-color)); }
  /* The aggregate of a first column that shares the label's cell: at the cell's end when the column aligns there.
     A float, not flex: the space between the label and the value stays text. */
  .table .value.aside { float: right; float: inline-end; margin-inline-start: 12px; }
  /* The line under a row: the values of the columns hidden at this width. */
  .table tr.with-detail > * { padding-bottom: 1px; }
  .table tr.detail > td { padding-top: 0; padding-bottom: 6px; font-size: 12px; line-height: 16px;
    color: var(${P}-detail-color, var(--secondary-text-color)); }
  .detail-item { display: inline-block; margin-inline-end: 8px; }
  .detail-label { opacity: 0.8; }
  .table tfoot tr:first-child > * { padding-top: 8px; font-weight: 600;
    border-top: 1px solid var(${P}-divider-color, var(--divider-color, rgba(0, 0, 0, 0.12))); }
  .table td.empty { padding: 16px 0; text-align: center; color: var(--secondary-text-color); }
`;

/** Theme color names for `color:` (anything else is a CSS color as written). */
export const THEME_COLORS: Readonly<Record<string, string>> = {
  success: 'var(--success-color, #43a047)',
  warning: 'var(--warning-color, #ffa600)',
  error: 'var(--error-color, #db4437)',
  info: 'var(--info-color, #039be5)',
  primary: 'var(--primary-color, #03a9f4)',
  muted: 'var(--secondary-text-color)',
};

/**
 * The card's shadow DOM: header (icon, name), the corner (the error badge), header states, the time range buttons
 * and the table. The table box is filled by table-view.ts.
 */
export const TEMPLATE = `<style>${STYLE}</style><ha-card>
      ${HEADER_HTML}
      <div class="corner"><div class="badge" hidden></div></div>
      <div class="states"></div><div class="range" hidden></div><div class="table"></div></ha-card>`;
