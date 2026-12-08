// An example's YAML as in its file (comments kept): fetched from hacs/<card>/examples/ when the demo is served from
// the repository. The Pages build (scripts/pages.mjs) replaces this module with one that holds every text, so the
// published site needs no repository paths.

export async function exampleText(card, file) {
  const res = await fetch(new URL(`../hacs/${card}/examples/${file}`, import.meta.url));
  if (!res.ok) throw new Error(`examples/${file}: HTTP ${res.status}`);
  return res.text();
}
