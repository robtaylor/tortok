// Tests for scripts/e2e-android-dialogs.sh, run against a stand-in `adb`:
//   npm run test:scripts
//
// The stand-in records each call and answers `dumpsys window windows` from a
// file. A CLOSE_SYSTEM_DIALOGS broadcast swaps that file for the "after" one
// when a test provides it, as a dialog closing would. A stand-in `sleep`
// keeps the waits out of the tests.
//
// Both are shell functions, which bash reads from $BASH_ENV before it runs the
// script. Stand-in files on PATH work too, but macOS checks each new
// executable the first time it runs, and that check can take minutes.

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./e2e-android-dialogs.sh', import.meta.url));

const STAND_INS = `
adb() {
  echo "$*" >> "$FAKE/calls"
  case "$*" in
    "shell dumpsys window windows")
      [ -f "$FAKE/offline" ] && { echo "adb: device offline" >&2; return 1; }
      cat "$FAKE/windows" ;;
    *CLOSE_SYSTEM_DIALOGS*)
      [ -f "$FAKE/windows-after-close" ] && cp "$FAKE/windows-after-close" "$FAKE/windows"
      echo "Broadcast completed: result=0" ;;
  esac
  return 0
}
sleep() { :; }
`;

const LAUNCHER = 'com.google.android.apps.nexuslauncher/com.google.android.apps.nexuslauncher.NexusLauncherActivity';
const NOT_RESPONDING = 'Application Not Responding: com.google.android.apps.nexuslauncher';
const CRASHED = 'Application Error: com.android.systemui';

// `dumpsys window windows` as the CI emulator prints it (Android 15, API 35),
// cut down to the lines that name a window: the home screen, with these
// dialogs over it. A window's title comes up three times, and the script must
// count it once.
const screen = (...dialogs) => 'WINDOW MANAGER WINDOWS (dumpsys window windows)\n'
  + ['StatusBar', LAUNCHER, ...dialogs].map((title, n) => `  Window #${n} Window{f5bfaf3 u0 ${title}}:\n`
    + `    WindowStateAnimator{a03b1ac ${title}}:\n`
    + `       mAnimationIsEntrance=true      mSurface=Surface(name=${title})/@0xabd3e75\n`).join('');
const HOME = screen();

const HIDE = 'shell settings put global hide_error_dialogs 1';
const NOTICE = '::notice::Closed a system dialog on the emulator before the tests: ';

/**
 * Run the script with the stand-in adb; `files` are what the stand-in reads.
 * PATH holds the system's own tools and nothing else, so no mistake here can
 * reach the Android SDK's adb and a developer's emulator.
 */
function run(files) {
  const fake = mkdtempSync(join(tmpdir(), 'tortok-fake-adb-'));
  const standIns = join(fake, 'stand-ins.sh');
  writeFileSync(standIns, STAND_INS);
  for (const [name, content] of Object.entries(files)) writeFileSync(join(fake, name), content);
  return new Promise((resolve) => {
    execFile('bash', [SCRIPT], { env: { BASH_ENV: standIns, FAKE: fake, PATH: '/usr/bin:/bin' } },
      (error, stdout, stderr) => {
        const calls = existsSync(join(fake, 'calls')) ? readFileSync(join(fake, 'calls'), 'utf8').trim().split('\n') : [];
        resolve({ code: error ? error.code : 0, out: stdout + stderr, calls });
      });
  });
}

const broadcasts = (calls) => calls.filter((call) => call.includes('CLOSE_SYSTEM_DIALOGS')).length;

test('a clear screen: hides new dialogs, sends no broadcast and says nothing', async () => {
  const { code, out, calls } = await run({ windows: HOME });
  assert.equal(code, 0, out);
  assert.deepEqual(calls, [HIDE, 'shell dumpsys window windows']);
  assert.equal(out, '');
});

test('a not-responding dialog: new ones hidden first, then closed, and the run says which', async () => {
  const { code, out, calls } = await run({ windows: screen(NOT_RESPONDING), 'windows-after-close': HOME });
  assert.equal(code, 0, out);
  assert.equal(calls[0], HIDE);
  assert.equal(broadcasts(calls), 1);
  assert.equal(out, `${NOTICE}${NOT_RESPONDING}\n`);
});

test('a crash dialog counts too, and two dialogs are both named', async () => {
  const { code, out } = await run({ windows: screen(NOT_RESPONDING, CRASHED), 'windows-after-close': HOME });
  assert.equal(code, 0, out);
  assert.equal(out, `${NOTICE}${CRASHED}, ${NOT_RESPONDING}\n`);
});

test('a dialog that stays up fails the step, by name', async () => {
  const { code, out, calls } = await run({ windows: screen(NOT_RESPONDING) });
  assert.equal(code, 1);
  assert.equal(broadcasts(calls), 10);
  assert.equal(calls.at(-1), 'shell dumpsys window windows', 'the last broadcast is checked too');
  assert.equal(out, `::error::A system dialog is covering the emulator's screen and didn't close: ${NOT_RESPONDING}\n`);
});

test("an emulator that can't be asked fails the step: no answer is not a clear screen", async () => {
  const { code, out, calls } = await run({ windows: HOME, offline: '' });
  assert.equal(code, 1);
  assert.equal(broadcasts(calls), 0);
  assert.match(out, /::error::Couldn't list the emulator's windows\.\n$/);
});
