// The CSS every card of the family shares: the card (ha-card, restyled by the card's own variables, prefix `p`),
// its header (a 42 px icon circle, the name in 18 px / 600), the header states, the error view and the error badge.
// Every visual default comes from Home Assistant theme variables.

/** The header in the card's shadow DOM: the icon circle and the name (filled by the card). */
export const HEADER_HTML = '<div class="header"><div class="icon"><ha-icon></ha-icon></div><div class="name"></div></div>';

/** The shared CSS, with the card's variables under `p` (`--chart-grammar`: `--chart-grammar-card-background`, …). */
export function cardCss(p: string): string {
  return `
  :host { display: block; }
  ha-card {
    position: relative; height: 100%; overflow: hidden;
    background: var(${p}-card-background, var(--ha-card-background, var(--card-background-color, #fff)));
    border-radius: var(${p}-card-border-radius, var(--ha-card-border-radius, 12px));
    border-width: var(${p}-card-border-width, var(--ha-card-border-width, 1px));
    box-shadow: var(${p}-card-box-shadow, var(--ha-card-box-shadow, none));
    backdrop-filter: var(${p}-card-backdrop-filter, none);
    -webkit-backdrop-filter: var(${p}-card-backdrop-filter, none);
  }
  .header { display: flex; align-items: center; gap: 10px; padding: 8px 16px 0 8px; min-height: 42px; }
  .header[hidden] { display: none; }
  .icon { flex: 0 0 42px; width: 42px; height: 42px; border-radius: 50%; display: flex; align-items: center;
    justify-content: center; background: var(${p}-icon-background, rgba(127, 127, 127, 0.12)); }
  .icon ha-icon { --mdc-icon-size: 24px; color: var(${p}-icon-color, var(--primary-text-color)); }
  .name { font-size: 18px; font-weight: 600; line-height: 24px; color: var(--primary-text-color);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .states { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 28px; padding: 12px 16px 4px; }
  .state b { font-size: 28px; font-weight: 500; letter-spacing: -0.01em; color: var(--primary-text-color); }
  .state i { font-style: normal; font-size: 16px; margin-left: 3px; color: var(--primary-text-color); opacity: .85; }
  .state i.tight { margin-left: 0; }
  .state span { display: block; font-size: 12px; color: var(--secondary-text-color); }
  .state.failed span { color: var(--error-color, #db4437); }
  .error { padding: 16px; color: var(--error-color, #db4437); white-space: pre-wrap; font-size: 13px; }
  .badge { min-width: 0; padding: 1px 8px; border-radius: 10px;
    font-size: 11px; line-height: 18px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    color: var(--error-color, #db4437); background: var(--card-background-color, #fff);
    box-shadow: 0 0 0 1px var(--divider-color, rgba(0, 0, 0, 0.12)); }
  .badge[hidden] { display: none; }
`;
}
