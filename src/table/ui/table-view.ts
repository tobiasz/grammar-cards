// The TableModel (adapters/table-model.ts) as a plain semantic table: column headers in <thead> (sortable ones are
// buttons, aria-sort on the sorted one), a <tbody> of rows or one per group (its heading row holds a toggle button
// with aria-expanded and the group's aggregates), the totals in <tfoot>. Each body cell's first column is the row's
// header (<th scope="row">). Columns hidden at the card's width are left out; their values go to a line under the row
// (empty ones are not written), for group headings and the footer too.
//
// The table is drawn again on every change (new rows, a sort, a toggle, a width): the button that was clicked gets
// the keyboard focus back in the new table.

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

/** The visible columns' cells of a row, and the line under it from the hidden ones. */
function split(columns: readonly ModelColumn[], cells: readonly ModelCell[]): { shown: [ModelColumn, ModelCell][]; detail: DetailItem[] } {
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
  const node = element(tag, [alignClass(column), column.kind === 'text' ? '' : 'nowrap', cell.strong ? 'strong' : ''].filter(Boolean).join(' '), cell.text);
  if (tag === 'th') node.setAttribute('scope', 'row');
  if (cell.color) node.style.setProperty('color', THEME_COLORS[cell.color] ?? cell.color);
  return node;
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

/** The leading visible columns without an aggregate: the heading's or footer label's cell spans them (at least 1). */
function labelSpan(shown: readonly [ModelColumn, ModelCell][]): number {
  const n = shown.findIndex(([c]) => c.aggregate !== null);
  return Math.max(1, n < 0 ? shown.length : n);
}

/** Rows (and the lines under them) after `target`. */
function appendRow(target: HTMLElement, tr: HTMLElement, detail: readonly DetailItem[], span: number): void {
  target.append(tr);
  if (!detail.length) return;
  tr.className = tr.className ? `${tr.className} with-detail` : 'with-detail';
  target.append(detailRow(detail, span));
}

/** Draws `model` into `box`; `focus` is the key of the button to focus afterwards ("sort:id", "group:id"). */
export function renderTable(box: HTMLElement, model: TableModel, actions: TableActions, label: string, focus: string | null): void {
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
      const n = labelSpan(shown);
      const tr = element('tr', 'heading');
      const th = element('th', '');
      th.setAttribute('scope', 'rowgroup');
      if (n > 1) th.setAttribute('colspan', String(n));
      const button = element('button', 'toggle');
      button.setAttribute('type', 'button');
      button.setAttribute('aria-expanded', String(group.expanded));
      button.append(element('span', 'chevron'), element('span', 'group-label', group.label));
      // A real space: the button's name is "2026 12 invoices", not "202612 invoices".
      if (group.count) button.append(' ', element('span', 'count', group.count));
      button.addEventListener('click', () => actions.toggle(group));
      buttons.set(`group:${group.id}`, button);
      th.append(button);
      tr.append(th);
      for (const [c, cell] of shown.slice(n)) tr.append(cellNode('td', c, cell));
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
    const n = labelSpan(shown);
    const tr = element('tr');
    const th = element('th', '', model.footer.label);
    th.setAttribute('scope', 'row');
    if (n > 1) th.setAttribute('colspan', String(n));
    tr.append(th);
    for (const [c, cell] of shown.slice(n)) tr.append(cellNode('td', c, cell));
    appendRow(foot, tr, detail, span);
    table.append(foot);
  }

  box.replaceChildren(table);
  if (focus) buttons.get(focus)?.focus();
}
