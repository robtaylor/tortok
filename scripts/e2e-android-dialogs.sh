#!/usr/bin/env bash
# Clear the Android emulator's screen of system error dialogs before the
# end-to-end tests, and keep new ones from showing.
#
# A dialog such as "Pixel Launcher isn't responding" takes window focus, and
# Detox then fails every test waiting for the app's window to have it. One can
# be up before any step of ours runs: the emulator action presses a key as
# soon as the emulator has booted, and when the launcher takes more than five
# seconds to draw, Android reports it as not responding.
#
#   hide_error_dialogs    Android shows no new error dialog; it closes the app
#                         concerned without asking. Takes effect when written.
#   CLOSE_SYSTEM_DIALOGS  closes a dialog already showing, as "Close app" does.
#
# Fails, naming the dialog, if one is still up afterwards: that is a clearer
# failure than every test timing out.
#
# Used by CI (.github/workflows/e2e.yml), with the emulator booted and `adb`
# on PATH.

set -euo pipefail

# The system error dialogs on screen, by window title, one per line. Android
# titles them "Application Not Responding: <process>" and "Application Error:
# <process>" (AppNotRespondingDialog and AppErrorDialog in its source), and
# lists each window as "Window{<id> u<user> <title>}". Other lines repeat the
# title in other forms, so only that one is read.
dialogs() {
  adb shell dumpsys window windows \
    | sed -nE 's/.*Window[{][0-9a-f]+ u[0-9]+ (Application (Not Responding|Error): [^}]+)[}].*/\1/p' \
    | sort -u \
    || { echo "::error::Couldn't list the emulator's windows." >&2; return 1; }
}

adb shell settings put global hide_error_dialogs 1

# A failed listing must not read as a clear screen, so it stops the script.
found="$(dialogs)" || exit 1
[ -n "$found" ] || exit 0

for _ in $(seq 10); do
  adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS > /dev/null
  # The dialog goes a moment after the broadcast is delivered.
  sleep 1
  left="$(dialogs)" || exit 1
  if [ -z "$left" ]; then
    echo "::notice::Closed a system dialog on the emulator before the tests: ${found//$'\n'/, }"
    exit 0
  fi
done

echo "::error::A system dialog is covering the emulator's screen and didn't close: ${left//$'\n'/, }"
exit 1
