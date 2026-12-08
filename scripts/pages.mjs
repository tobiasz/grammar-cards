// Builds the GitHub Pages site in _site/ (published by .github/workflows/pages.yml), after `node build.mjs`:
//
//   index.html                the gallery (demo/gallery.html): every example of both cards with its YAML
//   home.html                 the dashboard demo (demo/home.html)
//   gallery.js, home-demo.js  the pages' scripts, bundled with js-yaml and the fake Home Assistants; the example
//                             texts are in gallery.js, so the site needs no repository paths
//   <card>.js                 the built cards as in dist/, their license notices included
//
//   npm run pages, then python3 -m http.server -d _site 8766   →   http://localhost:8766/
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as esbuild from 'esbuild';

const OUT = '_site';
const CARDS = ['chart-grammar-card', 'table-grammar-card'];

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT);

// Every hacs/<card>/examples/*.yaml, as the module demo/example-texts.js stands in for.
function exampleTexts() {
  const texts = {};
  for (const card of CARDS) {
    const dir = join('hacs', card, 'examples');
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.yaml'))) {
      texts[`${card}/${file}`] = readFileSync(join(dir, file), 'utf8');
    }
  }
  return texts;
}

const site = {
  name: 'pages',
  setup(build) {
    // The cards stay files of their own, next to the pages, as HACS installs them.
    build.onResolve({ filter: /\/dist\/[\w-]+-grammar-card\.js$/ }, (args) => ({
      path: `./${args.path.split('/').pop()}`,
      external: true,
    }));
    build.onResolve({ filter: /^\.\/example-texts\.js$/ }, () => ({ path: 'example-texts', namespace: 'pages' }));
    build.onLoad({ filter: /.*/, namespace: 'pages' }, () => ({
      contents: `const TEXTS = ${JSON.stringify(exampleTexts())};
        export async function exampleText(card, file) {
          const text = TEXTS[card + '/' + file];
          if (text === undefined) throw new Error('examples/' + file + ': not in the site');
          return text;
        }`,
      loader: 'js',
    }));
  },
};

const result = await esbuild.build({
  entryPoints: { gallery: 'demo/gallery.js', 'home-demo': 'demo/home-demo.js' },
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'none',
  metafile: true,
  outdir: OUT,
  plugins: [site],
});

// License notices: ours, and every package with code in a bundle (MIT/ISC require them), as build.mjs does.
const license = readFileSync('LICENSE', 'utf8').trim();
for (const [file, { inputs }] of Object.entries(result.metafile.outputs)) {
  const NM = 'node_modules/';
  const dirs = new Set();
  for (const [input, { bytesInOutput }] of Object.entries(inputs)) {
    const i = input.lastIndexOf(NM);
    if (i >= 0 && bytesInOutput)
      dirs.add(input.slice(0, i + NM.length) + /^(?:@[^/]+\/)?[^/]+/.exec(input.slice(i + NM.length))[0]);
  }
  const notices = [...dirs]
    .sort((a, b) => a.localeCompare(b))
    .map((dir) => {
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      const text = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f));
      return `${pkg.name} ${pkg.version} (${pkg.license})\n\n${text ? readFileSync(join(dir, text), 'utf8').trim() : ''}`;
    });
  const comment = [license, ...notices].join('\n\n---\n\n').replace(/\*\//g, '* /');
  writeFileSync(file, `${readFileSync(file, 'utf8')}\n/*\n${comment}\n*/\n`);
}

for (const card of CARDS) copyFileSync(join('dist', `${card}.js`), join(OUT, `${card}.js`));

// The pages: the gallery's import map points into node_modules, which the bundle no longer needs.
const gallery = readFileSync('demo/gallery.html', 'utf8').replace(/\s*<script type="importmap">[\s\S]*?<\/script>/, '');
if (gallery.includes('importmap')) throw new Error('demo/gallery.html: the import map was not removed');
writeFileSync(join(OUT, 'index.html'), gallery);
copyFileSync('demo/home.html', join(OUT, 'home.html'));

for (const file of readdirSync(OUT).sort()) {
  console.log(`${OUT}/${file}  ${(readFileSync(join(OUT, file)).length / 1024).toFixed(1)} kB`);
}
