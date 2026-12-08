// The gallery, published on GitHub Pages: every example of both cards once, in the theme picked in the bar (Auto
// follows the system; ?theme=light|dark in the address), each with what it shows (the file's leading comment) and
// its YAML as in the file, with a copy button. Fed by the deterministic fake Home Assistant from the tests; loads
// the built cards, so run `npm run build` after changing src/.
//
//   npm run build && python3 -m http.server 8765   →   http://localhost:8765/demo/gallery.html
//   npm run pages                                  →   _site/, the published site (scripts/pages.mjs)

import { load } from 'js-yaml';
import { createFakeHass } from '../test/fixtures/fake-hass.js';
import '../dist/chart-grammar-card.js';
import '../dist/table-grammar-card.js';
import './ha-elements.js';
import { exampleText } from './example-texts.js';
import { CHARTS, TABLES } from './examples.js';

// ── Theme: Auto (the system's), Light or Dark; remembered on this device ─────────────────────────────────────────

const STORAGE_KEY = 'grammar-cards.gallery.theme';
const base = createFakeHass();
const cards = [];
const media = matchMedia('(prefers-color-scheme: dark)');
let choice = 'auto';
try {
  choice = localStorage.getItem(STORAGE_KEY) || 'auto';
} catch {
  // No storage (private window): Auto.
}
// ?theme=light|dark|auto in the address picks the theme for this visit (links, screenshots).
const asked = new URLSearchParams(location.search).get('theme');
if (asked === 'auto' || asked === 'light' || asked === 'dark') choice = asked;

function applyTheme() {
  const dark = choice === 'dark' || (choice === 'auto' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  for (const b of document.querySelectorAll('.theme button')) {
    b.setAttribute('aria-pressed', String(b.dataset.theme === choice));
  }
  // The cards redraw when hass says the theme changed.
  const hass = Object.assign(Object.create(base), { themes: { theme: 'default', darkMode: dark } });
  for (const card of cards) card.hass = hass;
}

for (const b of document.querySelectorAll('.theme button')) {
  b.addEventListener('click', () => {
    choice = b.dataset.theme;
    try {
      localStorage.setItem(STORAGE_KEY, choice);
    } catch {
      // Not remembered; still applied.
    }
    applyTheme();
  });
}
media.addEventListener('change', () => {
  if (choice === 'auto') applyTheme();
});

// ── Examples ─────────────────────────────────────────────────────────────────────────────────────────────────────

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Just enough colour to read the YAML: comments dimmed, keys in the primary colour.
function highlight(text) {
  return text
    .split('\n')
    .map((line) => {
      const comment = line.match(/^(\s*)(#.*)$/);
      if (comment) return `${comment[1]}<span class="c">${escape(comment[2])}</span>`;
      const key = line.match(/^(\s*(?:- )?)([\w-]+)(:)(.*)$/);
      if (key) return `${escape(key[1])}<span class="k">${escape(key[2])}</span>${key[3]}${escape(key[4])}`;
      return escape(line);
    })
    .join('\n');
}

// The file's leading comment, as one paragraph under the card.
function about(text) {
  const lines = [];
  for (const line of text.split('\n')) {
    if (!line.startsWith('#')) break;
    lines.push(line.replace(/^#\s?/, ''));
  }
  return lines.join(' ').trim();
}

function failed(parent, error) {
  const box = document.createElement('div');
  box.className = 'failed';
  box.textContent = String(error && error.message ? error.message : error);
  parent.prepend(box);
  console.error(error);
}

function item(grid, tag, file, text) {
  const fig = document.createElement('figure');
  // The card and what it shows; the YAML beside it (opened, on a wide screen) or under it.
  const preview = document.createElement('div');
  preview.className = 'preview';
  fig.append(preview);
  try {
    const card = document.createElement(tag);
    card.setConfig(load(text));
    preview.append(card);
    cards.push(card);
  } catch (e) {
    failed(preview, e);
  }
  const note = about(text);
  if (note) {
    const p = document.createElement('p');
    p.className = 'about';
    p.textContent = note;
    preview.append(p);
  }
  const details = document.createElement('details');
  details.innerHTML = `<summary><span class="file">examples/${escape(file)}</span>
    <button type="button" class="copy">Copy</button></summary><pre>${highlight(text.trimEnd())}</pre>`;
  const copy = details.querySelector('.copy');
  copy.addEventListener('click', async (e) => {
    e.preventDefault(); // Not a toggle of the details.
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = 'Select and copy';
      details.open = true;
    }
    setTimeout(() => (copy.textContent = 'Copy'), 1600);
  });
  fig.append(details);
  grid.append(fig);
}

async function section(id, card, files) {
  const grid = document.querySelector(`#${id} .grid`);
  document.getElementById(`${id}-count`).textContent = String(files.length);
  // One request at a time: python's http.server drops connections beyond a small backlog.
  for (const file of files) {
    try {
      item(grid, card, file, await exampleText(card, file));
    } catch (error) {
      const fig = document.createElement('figure');
      failed(fig, error);
      grid.append(fig);
    }
  }
}

async function main() {
  await section('charts', 'chart-grammar-card', CHARTS);
  await section('tables', 'table-grammar-card', TABLES);
  // After the cards are in the page, so they measure their real width.
  applyTheme();
  document.getElementById('status').textContent = `${cards.length} cards.`;
  document.documentElement.dataset.ready = 'true';
}

applyTheme();
main().catch((e) => {
  document.getElementById('status').textContent = `Gallery failed: ${e.message}`;
  console.error(e);
  document.documentElement.dataset.ready = 'true';
});
