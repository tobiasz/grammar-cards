// Publishes a card to its HACS repository: what users install and read lives there (README, docs, examples,
// hacs.json, LICENSE, dist/<card>.js and the GitHub releases HACS downloads), the sources live here.
//
//   node scripts/publish.mjs <card> --docs [--dry-run]          README, docs and examples only; dist/ and releases
//                                                               stay as they are
//   node scripts/publish.mjs <card> --release <notes.md> [--dry-run]
//                                                               build, sync everything with dist/<card>.js, commit,
//                                                               tag v<VERSION>, a GitHub release with the file, and
//                                                               the tag <card>-v<VERSION> here
//
// The HACS repository is a clone next to this one (../<card>), cloned when missing. Its .github/ (the HACS check,
// Dependabot) is its own and is never touched. A release needs this repository clean, pushed and green in CI.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CARDS = {
  'chart-grammar-card': { names: 'src/chart/names.ts', repo: 'tobiasz/chart-grammar-card' },
  'table-grammar-card': { names: 'src/table/names.ts', repo: 'tobiasz/table-grammar-card' },
};
const KEEP = new Set(['.git', '.github', 'dist']); // top-level entries of the HACS repository the sync leaves alone

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [card, ...args] = process.argv.slice(2);
const docs = args.includes('--docs');
const dry = args.includes('--dry-run');
const notesIndex = args.indexOf('--release');
const notes = notesIndex >= 0 ? args[notesIndex + 1] : undefined;
const config = CARDS[card];
if (!config || docs === notesIndex >= 0 || (notesIndex >= 0 && !notes)) {
  console.error(
    `usage: node scripts/publish.mjs <${Object.keys(CARDS).join('|')}> (--docs | --release <notes.md>) [--dry-run]`,
  );
  process.exit(2);
}

const run = (cmd, argv, cwd = root) => execFileSync(cmd, argv, { cwd, encoding: 'utf8' }).trim();
const step = (cmd, argv, cwd = root) => {
  console.log(`$ ${cmd} ${argv.join(' ')}`);
  if (!dry) execFileSync(cmd, argv, { cwd, stdio: 'inherit' });
};
const fail = (message) => {
  console.error(`publish: ${message}`);
  process.exit(1);
};
const files = (dir, base = dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    return e.isDirectory() ? files(path, base) : [relative(base, path)];
  });

// --- This repository --------------------------------------------------------------------------------------------
const source = join(root, 'hacs', card);
const sha = run('git', ['rev-parse', 'HEAD']);
const version = /export const VERSION = '([^']+)'/.exec(readFileSync(join(root, config.names), 'utf8'))?.[1];
if (!version) fail(`no VERSION in ${config.names}`);
if (notes) {
  if (run('git', ['status', '--porcelain'])) fail('uncommitted changes here');
  if (run('git', ['rev-parse', '--abbrev-ref', 'HEAD']) !== 'main') fail('not on main');
  run('git', ['fetch', '-q', 'origin']);
  if (run('git', ['rev-parse', 'origin/main']) !== sha) fail('main is not pushed (or is behind origin)');
  const ci = JSON.parse(run('gh', ['run', 'list', '--commit', sha, '--json', 'status,conclusion,name']));
  if (!ci.length || ci.some((r) => r.status !== 'completed' || r.conclusion !== 'success')) {
    fail(`CI for ${sha.slice(0, 7)} is not green: ${JSON.stringify(ci)}`);
  }
  if (!existsSync(resolve(notes))) fail(`no notes file ${notes}`);
  step('npm', ['run', 'build']);
}

// --- The HACS repository ----------------------------------------------------------------------------------------
const target = resolve(root, '..', card);
if (!existsSync(target)) step('gh', ['repo', 'clone', config.repo, target]);
if (existsSync(target)) {
  if (run('git', ['status', '--porcelain'], target)) fail(`uncommitted changes in ${target}`);
  step('git', ['pull', '-q', '--ff-only'], target);
}
if (notes && existsSync(target) && run('git', ['tag', '--list', `v${version}`], target))
  fail(`v${version} is already released`);

// Everything of hacs/<card>/ and the license; files the source no longer has are removed (outside KEEP).
const wanted = new Map(files(source).map((f) => [f, join(source, f)]));
wanted.set('LICENSE', join(root, 'LICENSE'));
if (notes) wanted.set(`dist/${card}.js`, join(root, 'dist', `${card}.js`));
const present = existsSync(target) ? files(target).filter((f) => !KEEP.has(f.split('/')[0])) : [];
for (const f of present.filter((f) => !wanted.has(f))) {
  console.log(`remove ${f}`);
  if (!dry) rmSync(join(target, f));
}
for (const [f, from] of wanted) {
  if (dry) continue;
  mkdirSync(dirname(join(target, f)), { recursive: true });
  copyFileSync(from, join(target, f));
}
if (dry) {
  console.log(`would copy ${wanted.size} files to ${target}`);
  process.exit(0);
}

const short = sha.slice(0, 7);
step('git', ['add', '-A'], target);
if (!run('git', ['status', '--porcelain'], target)) {
  console.log('nothing changed in the HACS repository');
  if (!notes) process.exit(0);
} else {
  const message = notes ? `${version} (grammar-cards ${short})` : `Docs from grammar-cards ${short}`;
  step('git', ['commit', '-q', '-m', message], target);
  step('git', ['push', '-q', 'origin', 'main'], target);
}
if (notes) {
  step('git', ['tag', `v${version}`], target);
  step('git', ['push', '-q', 'origin', `v${version}`], target);
  step('gh', [
    'release',
    'create',
    `v${version}`,
    join(target, 'dist', `${card}.js`),
    '--repo',
    config.repo,
    '--verify-tag',
    '--title',
    `v${version}`,
    '--notes-file',
    resolve(notes),
    '--latest',
  ]);
  step('git', ['tag', `${card}-v${version}`, sha]);
  step('git', ['push', '-q', 'origin', `${card}-v${version}`]);
}
console.log(notes ? `released ${card} v${version}` : `docs of ${card} published`);
