// The TableModel (adapters/table-model.ts) as a plain semantic table: column headers in <thead> (sortable ones are
// buttons, aria-sort on the sorted one), a <tbody> of rows or one per group (its heading row holds a toggle button
// with aria-expanded and the group's aggregates), the totals in <tfoot>. Each body cell's first column is the row's
// header (<th scope="row">). Columns hidden at the card's width are left out; their values go to a line under the row
// (empty ones are not written), for group headings and the footer too.
//
// A group heading's toggle and the footer's label span the leading visible columns without an aggregate; when the
// first visible column has one, the label shares its cell, the aggregate after it (see labelCell), so no aggregate
// is ever left out.
//
// The table is drawn again on every change (new rows, a sort, a toggle, a width, a live update): the button that
// had the keyboard focus (or was clicked) gets it back in the new table. Each button carries its key in `data-focus`
// ("sort:id", "group:id"), which the card reads from the focused element before it draws.

import { ownValue } from '../../core/domain/objects.ts';
import type { ModelCell, ModelColumn, ModelGroup, TableModel } from '../adapters/table-model.ts';
import { THEME_COLORS } from './styles.ts';

/** One value of the line under a row: a hidden column's label and text. */
interface DetailItem {
  label: string;
  text: string;
}

export interface TableActions {
  /** A sortable header was clicked. */
  sort(column: ModelColumn): void;
  /** A group heading was clicked. */
  toggle(group: ModelGroup): void;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

const alignClass = (c: ModelColumn): string => (c.align === 'start' ? '' : c.align);

/** The attribute holding a button's focus key ("sort:id", "group:id"). */
export const FOCUS_KEY = 'data-focus';

/** The visible columns' cells of a row, and the line under it from the hidden ones. */
function split(
  columns: readonly ModelColumn[],
  cells: readonly ModelCell[],
): { shown: [ModelColumn, ModelCell][]; detail: DetailItem[] } {
  const shown: [ModelColumn, ModelCell][] = [];
  const detail: DetailItem[] = [];
  columns.forEach((c, i) => {
    const cell = cells[i] ?? { text: '', strong: false, color: null };
    if (!c.hidden) shown.push([c, cell]);
    else if (cell.text !== '') detail.push({ label: c.label, text: cell.text });
  });
  return { shown, detail };
}

function cellNode(tag: 'td' | 'th', column: ModelColumn, cell: ModelCell): HTMLElement {
  // Numbers and dates stay on one line wherever they align; text wraps.
  const node = element(
    tag,
    [alignClass(column), column.kind === 'text' ? '' : 'nowrap', cell.strong ? 'strong' : ''].filter(Boolean).join(' '),
    cell.text,
  );
  if (tag === 'th') node.setAttribute('scope', 'row');
  colored(node, cell);
  return node;
}

// A theme color by name (own names only: `color: constructor` is a CSS color as written), else the CSS color.
function colored(node: HTMLElement, cell: ModelCell): void {
  if (cell.color) node.style.setProperty('color', ownValue(THEME_COLORS, cell.color) ?? cell.color);
}

// The line under a row: "VAT 17,08 € Number E/2026/11", with real spaces between the parts, so a screen reader
// (and a copy) reads words, not "17,08 €Number".
function detailRow(items: readonly DetailItem[], span: number): HTMLElement {
  const tr = element('tr', 'detail');
  const td = element('td');
  td.setAttribute('colspan', String(span));
  items.forEach((item, i) => {
    const part = element('span', 'detail-item');
    if (item.label) part.append(element('span', 'detail-label', item.label), ' ');
    part.append(element('span', 'detail-text', item.text));
    if (i) td.append(' ');
    td.append(part);
  });
  tr.append(td);
  return tr;
}

/**
 * Fills the label's cell `th` of a group heading or the footer (its label is in it) and returns the cells after it.
 * The label spans the leading visible columns without an aggregate. When the first visible column has one, the
 * label shares that column's cell: the label, a space (a screen reader and a copy read "Total 1 234 kWh"), then the
 * aggregate, at the cell's end when the column aligns at the end (it lines up with the values under it), else
 * right after the label.
 */
function labelCell(th: HTMLElement, shown: readonly [ModelColumn, ModelCell][]): [ModelColumn, ModelCell][] {
  const n = shown.findIndex(([c]) => c.aggregate !== null);
  const span = n < 0 ? shown.length : n;
  if (span > 1) th.setAttribute('colspan', String(span));
  if (span > 0) return shown.slice(span);
  const [first] = shown;
  if (!first) return [];
  const [column, cell] = first;
  const value = element(
    'span',
    [
      'value',
      column.align === 'end' ? 'aside' : '',
      column.kind === 'text' ? '' : 'nowrap',
      cell.strong ? 'strong' : '',
    ]
      .filter(Boolean)
      .join(' '),
    cell.text,
  );
  colored(value, cell);
  th.append(' ', value);
  return shown.slice(1);
}

/** Rows (and the lines under them) after `target`. */
function appendRow(target: HTMLElement, tr: HTMLElement, detail: readonly DetailItem[], span: number): void {
  target.append(tr);
  if (!detail.length) return;
  tr.className = tr.className ? `${tr.className} with-detail` : 'with-detail';
  target.append(detailRow(detail, span));
}

/** Draws `model` into `box`; `focus` is the key of the button to focus afterwards ("sort:id", "group:id"). */
export function renderTable(
  box: HTMLElement,
  model: TableModel,
  actions: TableActions,
  label: string,
  focus: string | null,
): void {
  const buttons = new Map<string, HTMLElement>();
  const visible = model.columns.filter((c) => !c.hidden);
  const span = Math.max(1, visible.length);
  const table = element('table');
  if (label) table.setAttribute('aria-label', label);

  const head = element('thead');
  const headRow = element('tr');
  for (const c of visible) {
    const th = element('th', alignClass(c));
    th.setAttribute('scope', 'col');
    if (c.sort) th.setAttribute('aria-sort', c.sort);
    if (c.sortable) {
      const button = element('button', 'sort');
      button.setAttribute('type', 'button');
      button.append(element('span', 'label', c.label), element('span', 'arrow'));
      button.addEventListener('click', () => actions.sort(c));
      button.setAttribute(FOCUS_KEY, `sort:${c.id}`);
      buttons.set(`sort:${c.id}`, button);
      th.append(button);
    } else th.textContent = c.label;
    headRow.append(th);
  }
  head.append(headRow);
  table.append(head);

  const rowsInto = (body: HTMLElement, rows: TableModel['rows']): void => {
    for (const row of rows) {
      const { shown, detail } = split(model.columns, row.cells);
      const tr = element('tr');
      shown.forEach(([c, cell], i) => tr.append(cellNode(i === 0 ? 'th' : 'td', c, cell)));
      appendRow(body, tr, detail, span);
    }
  };

  if (model.empty !== null) {
    const body = element('tbody');
    const tr = element('tr');
    const td = element('td', 'empty', model.empty);
    td.setAttribute('colspan', String(span));
    tr.append(td);
    body.append(tr);
    table.append(body);
  } else if (model.groups) {
    for (const group of model.groups) {
      const body = element('tbody', 'group');
      const { shown, detail } = split(model.columns, group.cells);
      const tr = element('tr', 'heading');
      const th = element('th', '');
      th.setAttribute('scope', 'rowgroup');
      const button = element('button', 'toggle');
      button.setAttribute('type', 'button');
      button.setAttribute('aria-expanded', String(group.expanded));
      button.append(element('span', 'chevron'), element('span', 'group-label', group.label));
      // A real space: the button's name is "2026 12 invoices", not "202612 invoices".
      if (group.count) button.append(' ', element('span', 'count', group.count));
      button.addEventListener('click', () => actions.toggle(group));
      button.setAttribute(FOCUS_KEY, `group:${group.id}`);
      buttons.set(`group:${group.id}`, button);
      th.append(button);
      tr.append(th);
      for (const [c, cell] of labelCell(th, shown)) tr.append(cellNode('td', c, cell));
      appendRow(body, tr, detail, span);
      rowsInto(body, group.rows);
      table.append(body);
    }
  } else {
    const body = element('tbody');
    rowsInto(body, model.rows);
    table.append(body);
  }

  if (model.footer && model.empty === null) {
    const foot = element('tfoot');
    const { shown, detail } = split(model.columns, model.footer.cells);
    const tr = element('tr');
    const th = element('th', '', model.footer.label);
    th.setAttribute('scope', 'row');
    tr.append(th);
    for (const [c, cell] of labelCell(th, shown)) tr.append(cellNode('td', c, cell));
    appendRow(foot, tr, detail, span);
    table.append(foot);
  }

  box.replaceChildren(table);
  if (focus) buttons.get(focus)?.focus();
}
