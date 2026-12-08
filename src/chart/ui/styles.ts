// The card's CSS. Every visual default comes from Home Assistant theme variables; the card's own variables
// (prefix `P`) let a theme restyle just this card (see README, "Theming"). The card, its header, states, error
// view and badge look as every card of the family does (cardCss).

import { cardCss, HEADER_HTML } from '../../core/ui/card-styles.ts';
import { CSS_PREFIX as P } from '../names.ts';

export const STYLE = `${cardCss(P)}
  .chart { color: var(--primary-text-color); padding: 4px 12px 10px;
    --ts-chart-tooltip-background: var(${P}-tooltip-background, var(--card-background-color, #fff));
    --ts-chart-tooltip-color: var(${P}-tooltip-color, var(--primary-text-color, #111));
    --ts-chart-tooltip-border: var(${P}-tooltip-border, 1px solid var(--divider-color, rgba(0, 0, 0, 0.12)));
    --ts-chart-tooltip-border-radius: var(${P}-tooltip-border-radius, 12px);
    --ts-chart-tooltip-shadow: var(${P}-tooltip-shadow, 0 6px 20px rgba(0, 0, 0, 0.18));
    --ts-chart-tooltip-font: 13px/1.45 var(--ha-font-family-body, Roboto, sans-serif); }
  .chart.edge { padding: 0; }
  /* The corner: the error badge, then the card's buttons (table view, …) at the top right, in the header row or,
     without a header, over the chart (buttons shown on hover, keyboard focus and touch screens). */
  .actions { position: absolute; top: 9px; right: 8px; left: 40%; z-index: 2; display: flex; align-items: center;
    justify-content: flex-end; gap: 4px; pointer-events: none; }
  .actions > * { pointer-events: auto; }
  .actions.overlay { top: 4px; right: 4px; }
  .header.with-actions { padding-right: 56px; }
  .action { flex: 0 0 auto; box-sizing: border-box; width: 40px; height: 40px; margin: 0; padding: 8px; border: 0;
    border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; cursor: pointer;
    background: transparent; color: var(--secondary-text-color); }
  .action[hidden] { display: none; }
  .action svg { display: block; width: 24px; height: 24px; }
  .action:hover { background: rgba(127, 127, 127, 0.12); }
  .action:focus-visible { outline: 2px solid var(--primary-color, #03a9f4); outline-offset: -2px; }
  .action[aria-pressed="true"] { background: rgba(127, 127, 127, 0.2); color: var(--primary-text-color); }
  .actions.overlay .action { opacity: 0; transition: opacity 0.15s;
    background: var(${P}-card-background, var(--ha-card-background, var(--card-background-color, #fff))); }
  ha-card:hover .actions.overlay .action, .actions.overlay .action:focus-visible,
  .actions.overlay .action[aria-pressed="true"] { opacity: 1; }
  @media (hover: none) { .actions.overlay .action { opacity: 1; } }
  .actions.overlay .action.zoom-reset { opacity: 1; }
  .header.with-actions.two { padding-right: 100px; }
  /* Without a header the time range buttons are the top row: they leave the corner's buttons their room. */
  .range.with-actions { padding-right: 56px; }
  .range.with-actions.two { padding-right: 100px; }
  .chart[hidden], .table[hidden] { display: none; }
  /* interactions.zoom: vertical swipes scroll the page, the rest (horizontal, pinch) is the chart's. */
  .chart.zoomable { touch-action: pan-y; }
  /* A drag pans or brushes: it must not select the axis labels' text on the way. */
  .chart.zoomable svg.ts-chart { -webkit-user-select: none; user-select: none; }
  .chart.zoomed svg.ts-chart { cursor: grab; }
  .chart.brushable svg.ts-chart { cursor: crosshair; }
  .brush { position: absolute; z-index: 1; pointer-events: none; box-sizing: border-box;
    background: rgba(127, 127, 127, 0.16); border: solid var(--primary-color, #03a9f4); border-width: 0 1px; }
  .brush[hidden] { display: none; }
  /* legend.toggle: a button per series. */
  .series-legend { font: 12px/1.2 var(--ha-font-family-body, Roboto, sans-serif); color: var(--primary-text-color); }
  .series-legend-label { align-self: end; font-size: 11px; font-weight: 600; color: var(--secondary-text-color); }
  .series-legend-label[hidden] { display: none; }
  .series-legend-status { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0);
    white-space: nowrap; }
  .series-toggle { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: flex-start;
    gap: 6px; min-width: 0; height: 28px; margin: 0; padding: 0 10px; font: inherit; color: inherit; cursor: pointer;
    background: transparent; border: 1px solid var(--divider-color, rgba(127, 127, 127, 0.3)); border-radius: 14px; }
  .series-toggle:hover { background: rgba(127, 127, 127, 0.12); }
  .series-toggle:focus-visible { outline: 2px solid var(--primary-color, #03a9f4); outline-offset: 1px; }
  .series-toggle[aria-pressed="false"] { color: var(--secondary-text-color); border-style: dashed; }
  .series-toggle[aria-pressed="false"] .series-name { text-decoration: line-through; }
  .series-toggle[aria-pressed="false"] .series-swatch { opacity: 0.45; }
  .series-swatch { flex: 0 0 auto; display: inline-flex; }
  .series-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Inset by a margin, not padding: sticky headers stick to the edge of the scrolled box, with nothing above them. */
  .table { box-sizing: content-box; overflow: auto; margin: 4px 12px 10px; padding: 0; color: var(--primary-text-color);
    font: 13px/1.4 var(--ha-font-family-body, Roboto, sans-serif); font-variant-numeric: tabular-nums;
    --cell-background: var(${P}-card-background, var(--ha-card-background, var(--card-background-color, #fff))); }
  .table:focus-visible { outline: 2px solid var(--primary-color, #03a9f4); outline-offset: -2px; }
  /* The chart takes the focus on a click or a drag too: the ring only for the keyboard. */
  .chart > svg:focus { outline: none; }
  .chart > svg:focus-visible { outline: 2px solid var(--primary-color, #03a9f4); outline-offset: -2px; border-radius: 4px; }
  .table table { min-width: 100%; border-collapse: separate; border-spacing: 0; }
  .table caption { caption-side: top; text-align: start; padding: 0 0 4px; font-size: 12px;
    color: var(--secondary-text-color); }
  .table.overlay caption { box-sizing: border-box; min-height: 40px; padding-right: 48px; }
  .table th, .table td { padding: 3px 8px; white-space: nowrap;
    border-bottom: 1px solid var(--divider-color, rgba(0, 0, 0, 0.12)); }
  .table thead th { position: sticky; top: 0; z-index: 1; background: var(--cell-background); font-weight: 500;
    color: var(--secondary-text-color); text-align: end; }
  .table thead th:first-child { left: 0; z-index: 2; text-align: start; }
  .table tbody th { position: sticky; left: 0; background: var(--cell-background); font-weight: 400; text-align: start; }
  .table td { text-align: end; }
`;

// The table view button's icon: a table (drawn here, no icon font needed), in the button's text color.
const TABLE_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4.5 5.5h15v13h-15z M4.5 10h15 M4.5 14.25h15 M10 5.5v13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"></path></svg>';

// The reset zoom button's icon: a magnifier with a minus (drawn here as the table icon).
const RESET_ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10.5 4.75a5.75 5.75 0 1 0 0 11.5a5.75 5.75 0 1 0 0-11.5z M14.6 14.6l4.9 4.9 M7.75 10.5h5.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"></path></svg>';

/**
 * The card's shadow DOM: header (icon, name), the corner (error badge, buttons), header states, the time range
 * buttons, the chart area and the table view in its place. The corner comes before the chart, so its buttons come
 * first in the tab order.
 */
export const TEMPLATE = `<style>${STYLE}</style><ha-card>
      ${HEADER_HTML}
      <div class="actions"><div class="badge" hidden></div><button class="action table-toggle" type="button" aria-pressed="false" hidden>${TABLE_ICON}</button><button class="action zoom-reset" type="button" hidden>${RESET_ICON}</button></div>
      <div class="states"></div><div class="range" hidden></div><div class="chart"></div><div class="table" role="region" tabindex="0" hidden></div></ha-card>`;
