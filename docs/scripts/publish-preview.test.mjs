// Tests for docs/scripts/publish-preview.sh, run against a bare repository in
// a temporary directory standing in for GitHub:
//   npm run test:scripts
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./publish-preview.sh', import.meta.url));
const run = promisify(execFile);

let remote; // the bare repository
let work; // the checkout the script runs in
let site; // a built site

const env = () => ({
  ...process.env,
  PREVIEW_REMOTE: remote,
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

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'publish-preview-'));
  remote = join(dir, 'remote.git');
  work = join(dir, 'work');
  site = join(dir, 'site');
  execFileSync('git', ['init', '--quiet', '--bare', remote]);
  execFileSync('git', ['init', '--quiet', work]);
  mkdirSync(join(site, 'docs'), { recursive: true });
  writeFileSync(join(site, 'index.html'), 'front');
  writeFileSync(join(site, 'docs', 'page.html'), 'page');
});

test('the first deploy makes the branch, and later ones leave other previews alone', async () => {
  await publish(['deploy', '1', site]);
  await publish(['deploy', '2', site]);
  assert.deepEqual(published(), [
    '.nojekyll',
    'pr-preview/pr-1/docs/page.html',
    'pr-preview/pr-1/index.html',
    'pr-preview/pr-2/docs/page.html',
    'pr-preview/pr-2/index.html',
  ]);
  assert.equal(commits(), 1, 'the branch keeps no history');
});

test('a deploy replaces the preview: a page the site lost is gone', async () => {
  await publish(['deploy', '1', site]);
  const other = join(site, '..', 'site-2');
  mkdirSync(other);
  writeFileSync(join(other, 'index.html'), 'front, edited');
  await publish(['deploy', '1', other]);
  assert.deepEqual(published(), ['.nojekyll', 'pr-preview/pr-1/index.html']);
  assert.equal(git(remote, 'show', 'gh-pages:pr-preview/pr-1/index.html'), 'front, edited');
});

test('deploying the same site again pushes nothing', async () => {
  await publish(['deploy', '1', site]);
  const before = git(remote, 'rev-parse', 'gh-pages');
  const { stdout } = await publish(['deploy', '1', site]);
  assert.match(stdout, /nothing to push/);
  assert.equal(git(remote, 'rev-parse', 'gh-pages'), before);
});

test('remove takes one preview and leaves the rest', async () => {
  await publish(['deploy', '1', site]);
  await publish(['deploy', '2', site]);
  await publish(['remove', '1']);
  assert.deepEqual(published(), ['.nojekyll', 'pr-preview/pr-2/docs/page.html', 'pr-preview/pr-2/index.html']);
  // A preview that isn't there is not an error.
  await publish(['remove', '7']);
});

test('remove before any deploy leaves no branch behind', async () => {
  await publish(['remove', '1']);
  assert.equal(git(remote, 'for-each-ref', 'refs/heads'), '');
});

test('previews of closed pull requests go in the same push', async () => {
  await publish(['deploy', '1', site]);
  await publish(['deploy', '2', site]);
  await publish(['deploy', '3', site], { extra: { PREVIEW_CLOSED: '1 2 9' } });
  assert.deepEqual(published(), ['.nojekyll', 'pr-preview/pr-3/docs/page.html', 'pr-preview/pr-3/index.html']);
});

test('it works from a subdirectory, with a relative site path', async () => {
  const sub = join(work, 'sub');
  mkdirSync(sub);
  await publish(['deploy', '1', '../../site'], { cwd: sub });
  await publish(['deploy', '1', '../../site'], { cwd: sub });
  await publish(['remove', '1'], { cwd: sub });
  assert.deepEqual(published(), ['.nojekyll']);
});

test('deploys that collide all land', async () => {
  const numbers = [11, 12, 13, 14, 15];
  await Promise.all(numbers.map((n) => publish(['deploy', String(n), site])));
  const previews = git(remote, 'ls-tree', '--name-only', 'gh-pages:pr-preview').split('\n');
  assert.deepEqual(previews, numbers.map((n) => `pr-${n}`));
  assert.equal(commits(), 1);
  assert.equal(git(work, 'for-each-ref', 'refs/publish-preview'), '', 'no temporary ref is left');
});

test('a remote that cannot be reached is an error, in both modes', async () => {
  const extra = { PREVIEW_REMOTE: join(remote, 'nowhere') };
  await assert.rejects(publish(['remove', '1'], { extra }));
  await assert.rejects(publish(['deploy', '1', site], { extra }));
});

test('bad arguments are refused', async () => {
  for (const args of [[], ['deploy', 'x', site], ['deploy', '1'], ['remove', '1', site], ['prune', '1']]) {
    await assert.rejects(publish(args), `accepted: ${args.join(' ')}`);
  }
  await assert.rejects(publish(['remove', '1'], { extra: { PREVIEW_CLOSED: '1; rm -rf /' } }));
});
