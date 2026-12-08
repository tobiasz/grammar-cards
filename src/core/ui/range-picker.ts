// The buttons of `range.options`: a row of its own between the header and the chart or table, aligned to the end
// and wrapping on a narrow card (card-styles.ts). A toolbar (`role="group"`, named in the user's language) of
// toggle buttons: the one of the group's selection is pressed (aria-pressed), the others not; a press goes to the
// group (core/ui/range.ts), which tells every card, this one too, what applies. Made once per config: a change only
// sets aria-pressed, so the keyboard focus stays on the button pressed.

import { type RangeOption, sameRange } from '../domain/range.ts';

export class RangePicker {
  readonly #box: HTMLElement;
  readonly #buttons: { option: RangeOption; button: HTMLElement }[];

  /** The buttons of `options` in `box` (hidden without options); a press calls `pick` with its option. */
  constructor(box: HTMLElement, options: readonly RangeOption[], pick: (option: RangeOption) => void) {
    this.#box = box;
    box.replaceChildren();
    box.hidden = options.length === 0;
    box.setAttribute('role', 'group');
    this.#buttons = options.map((option) => {
      const button = document.createElement('button');
      button.setAttribute('type', 'button');
      button.setAttribute('aria-pressed', 'false');
      button.textContent = option.label;
      button.addEventListener('click', () => pick(option));
      box.append(button);
      return { option, button };
    });
  }

  /** The group's selection (null: none): its button pressed, if this card offers it. */
  show(selection: RangeOption | null): void {
    for (const { option, button } of this.#buttons)
      button.setAttribute('aria-pressed', String(sameRange(option, selection)));
  }

  /** The row's accessible name ("Time range"), in the user's language. */
  name(text: string): void {
    if (this.#box.getAttribute('aria-label') !== text) this.#box.setAttribute('aria-label', text);
  }
}
