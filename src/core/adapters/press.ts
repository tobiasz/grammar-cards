// Tap, hold and double tap on one element, told apart as Home Assistant's own cards do. A hold is a press kept for
// HOLD_MS without moving away; the click that ends it is not a tap. A double tap is a second tap within
// DOUBLE_TAP_MS, and is waited for only when the element has one, since waiting delays the tap. A click from the
// keyboard (a button's Enter or Space) is a tap at once; with `keys`, Enter and Space on an element that is not a
// button are a tap too.

import type { PressKind } from '../domain/actions.ts';

export const HOLD_MS = 500;
export const DOUBLE_TAP_MS = 250;
/** A pointer that moves this far (px) from where it went down is no hold: it scrolls or drags. */
const MOVE_PX = 10;

export interface PressOptions {
  /** Listen for a hold. */
  hold: boolean;
  /** Wait for a second tap. */
  doubleTap: boolean;
  /** Enter and Space are a tap (an element that is not a button). */
  keys?: boolean;
}

/** The fields of browser events a press reads. */
export interface PressEvent {
  clientX?: number;
  clientY?: number;
  button?: number;
  key?: string;
  shiftKey?: boolean;
  /** A click's count: 0 for a click from the keyboard. */
  detail?: unknown;
  preventDefault(): void;
}

interface PressElement {
  addEventListener(type: string, listener: (event: PressEvent) => void): void;
}

export class Press {
  options: PressOptions;
  readonly #act: (kind: PressKind, event: PressEvent) => void;
  #holdTimer: ReturnType<typeof setTimeout> | null = null;
  #tapTimer: ReturnType<typeof setTimeout> | null = null;
  #down: { x: number; y: number } | null = null;
  /** A hold fired: the click that ends the press is its own. */
  #held = false;

  constructor(element: PressElement, options: PressOptions, act: (kind: PressKind, event: PressEvent) => void) {
    this.options = options;
    this.#act = act;
    element.addEventListener('pointerdown', (e) => this.#pointerDown(e));
    element.addEventListener('pointermove', (e) => this.#pointerMove(e));
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
      element.addEventListener(type, () => this.#endHold());
    }
    element.addEventListener('click', (e) => this.#click(e));
    element.addEventListener('keydown', (e) => this.#key(e));
    // A long press on a touch screen opens the context menu.
    element.addEventListener('contextmenu', (e) => {
      if (this.options.hold) e.preventDefault();
    });
  }

  #pointerDown(e: PressEvent): void {
    this.#endHold();
    this.#held = false;
    if (!this.options.hold || (e.button ?? 0) !== 0) return;
    this.#down = { x: e.clientX ?? 0, y: e.clientY ?? 0 };
    this.#holdTimer = setTimeout(() => {
      this.#holdTimer = null;
      this.#down = null;
      this.#held = true;
      this.#act('hold', e);
    }, HOLD_MS);
  }

  #pointerMove(e: PressEvent): void {
    const down = this.#down;
    if (down && Math.hypot((e.clientX ?? 0) - down.x, (e.clientY ?? 0) - down.y) > MOVE_PX) this.#endHold();
  }

  #endHold(): void {
    if (this.#holdTimer !== null) clearTimeout(this.#holdTimer);
    this.#holdTimer = null;
    this.#down = null;
  }

  #click(e: PressEvent): void {
    this.#endHold();
    if (this.#held) {
      this.#held = false;
      return;
    }
    if (!this.options.doubleTap || e.detail === 0) {
      this.#act('tap', e);
      return;
    }
    if (this.#tapTimer !== null) {
      clearTimeout(this.#tapTimer);
      this.#tapTimer = null;
      this.#act('double_tap', e);
      return;
    }
    this.#tapTimer = setTimeout(() => {
      this.#tapTimer = null;
      this.#act('tap', e);
    }, DOUBLE_TAP_MS);
  }

  #key(e: PressEvent): void {
    if (!this.options.keys || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    this.#act('tap', e);
  }
}
