// Tests for docs/scripts/publish-site.sh, run against a bare repository in a
// temporary directory standing in for GitHub:
//   npm run test:scripts
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./publish-site.sh', import.meta.url));
const run = promisify(execFile);

let remote; // the bare repository
let work; // the checkout the script runs in
let site; // a built site
let edited; // the same site after an edit: one page changed, one gone

const env = () => ({
  ...process.env,
  PUBLISH_REMOTE: remote,
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
});

/** Runs the script; rejects when it exits non-zero. */
const publish = (args, { cwd = work, extra = {} } = {}) =>
  run('bash', [SCRIPT, ...args], { cwd, env: { ...env(), ...extra } });

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
/** Every file on the branch, sorted. */
const published = () => git(remote, 'ls-tree', '-r', '--name-only', 'gh-pages').split('\n');
const commits = () => Number(git(remote, 'rev-list', '--count', 'gh-pages'));

const SITE = ['docs/page.html', 'index.html'];
const preview = (n) => SITE.map((file) => `pr-preview/pr-${n}/${file}`);

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'publish-site-'));
  remote = join(dir, 'remote.git');
  work = join(dir, 'work');
  site = join(dir, 'site');
  edited = join(dir, 'site-edited');
  execFileSync('git', ['init', '--quiet', '--bare', remote]);
  execFileSync('git', ['init', '--quiet', work]);
  mkdirSync(join(site, 'docs'), { recursive: true });
  writeFileSync(join(site, 'index.html'), 'front');
  writeFileSync(join(site, 'docs', 'page.html'), 'page');
  mkdirSync(edited);
  writeFileSync(join(edited, 'index.html'), 'front, edited');
});

test('the first preview makes the branch, and later ones leave other previews alone', async () => {
  await publish(['preview', '1', site]);
  await publish(['preview', '2', site]);
  assert.deepEqual(published(), ['.nojekyll', ...preview(1), ...preview(2)]);
  assert.equal(commits(), 1, 'the branch keeps no history');
});

test('a preview replaces the one before: a page the site lost is gone', async () => {
  await publish(['preview', '1', site]);
  await publish(['preview', '1', edited]);
  assert.deepEqual(published(), ['.nojekyll', 'pr-preview/pr-1/index.html']);
  assert.equal(git(remote, 'show', 'gh-pages:pr-preview/pr-1/index.html'), 'front, edited');
});

test('publishing the same thing again pushes nothing', async () => {
  for (const args of [['preview', '1', site], ['site', site]]) {
    await publish(args);
    const before = git(remote, 'rev-parse', 'gh-pages');
    const { stdout } = await publish(args);
    assert.match(stdout, /nothing to push/);
    assert.equal(git(remote, 'rev-parse', 'gh-pages'), before);
  }
});

test('remove takes one preview and leaves the rest', async () => {
  await publish(['preview', '1', site]);
  await publish(['preview', '2', site]);
  await publish(['remove', '1']);
  assert.deepEqual(published(), ['.nojekyll', ...preview(2)]);
  // A preview that isn't there is not an error.
  await publish(['remove', '7']);
});

test('remove before anything is published leaves no branch behind', async () => {
  await publish(['remove', '1']);
  assert.equal(git(remote, 'for-each-ref', 'refs/heads'), '');
});

test('previews of closed pull requests go in the same push', async () => {
  await publish(['preview', '1', site]);
  await publish(['preview', '2', site]);
  await publish(['preview', '3', site], { extra: { PREVIEW_CLOSED: '1 2 9' } });
  assert.deepEqual(published(), ['.nojekyll', ...preview(3)]);
  await publish(['preview', '4', site]);
  await publish(['site', site], { extra: { PREVIEW_CLOSED: '3' } });
  assert.deepEqual(published(), ['.nojekyll', ...SITE, ...preview(4)]);
});

test('the site takes the root of the branch, and the previews stay', async () => {
  await publish(['site', site]);
  assert.deepEqual(published(), ['.nojekyll', ...SITE], 'the site can be the first thing published');
  await publish(['preview', '1', site]);
  await publish(['site', edited]);
  assert.deepEqual(published(), ['.nojekyll', 'index.html', ...preview(1)], 'a page the site lost is gone');
  assert.equal(git(remote, 'show', 'gh-pages:index.html'), 'front, edited');
  assert.equal(git(remote, 'show', 'gh-pages:pr-preview/pr-1/index.html'), 'front');
  assert.equal(commits(), 1);
});

test('a preview leaves the site alone, and so does removing one', async () => {
  await publish(['site', site]);
  await publish(['preview', '1', edited]);
  assert.deepEqual(published(), ['.nojekyll', ...SITE, 'pr-preview/pr-1/index.html']);
  await publish(['remove', '1']);
  assert.deepEqual(published(), ['.nojekyll', ...SITE]);
  assert.equal(git(remote, 'show', 'gh-pages:index.html'), 'front');
});

test('a site with a pr-preview of its own is refused', async () => {
  mkdirSync(join(site, 'pr-preview'));
  writeFileSync(join(site, 'pr-preview', 'index.html'), 'in the way');
  await assert.rejects(publish(['site', site]), /pr-preview of its own/);
  assert.equal(git(remote, 'for-each-ref', 'refs/heads'), '');
});

test('it works from a subdirectory, with a relative site path', async () => {
  const sub = join(work, 'sub');
  mkdirSync(sub);
  await publish(['preview', '1', '../../site'], { cwd: sub });
  await publish(['preview', '1', '../../site'], { cwd: sub });
  await publish(['site', '../../site'], { cwd: sub });
  await publish(['remove', '1'], { cwd: sub });
  assert.deepEqual(published(), ['.nojekyll', ...SITE]);
});

test('publishes that collide all land', async () => {
  const numbers = [11, 12, 13, 14, 15];
  // Each round has one winner, so six publishes need at most six of the
  // script's ten attempts, and waiting between them only slows the test.
  const extra = { PUBLISH_BACKOFF: '0' };
  await Promise.all([
    ...numbers.map((n) => publish(['preview', String(n), site], { extra })),
    publish(['site', site], { extra }),
  ]);
  assert.deepEqual(published(), ['.nojekyll', ...SITE, ...numbers.flatMap(preview)]);
  assert.equal(commits(), 1);
  assert.equal(git(work, 'for-each-ref', 'refs/publish-site'), '', 'no temporary ref is left');
});

test('a remote that cannot be reached is an error, in every mode', async () => {
  const extra = { PUBLISH_REMOTE: join(remote, 'nowhere') };
  for (const args of [['remove', '1'], ['preview', '1', site], ['site', site]]) {
    await assert.rejects(publish(args, { extra }), `went through: ${args.join(' ')}`);
  }
});

test('bad arguments are refused', async () => {
  const bad = [
    [],
    ['preview', 'x', site],
    ['preview', '1'],
    ['preview', '1', join(site, 'nowhere')],
    ['remove', '1', site],
    ['site'],
    ['site', '1', site],
    ['site', join(site, 'nowhere')],
    ['deploy', '1', site],
  ];
  for (const args of bad) {
    await assert.rejects(publish(args), `accepted: ${args.join(' ')}`);
  }
  await assert.rejects(publish(['remove', '1'], { extra: { PREVIEW_CLOSED: '1; rm -rf /' } }));
});
