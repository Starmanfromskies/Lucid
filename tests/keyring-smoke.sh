#!/usr/bin/env bash
# Runs Lucid against a real GNOME keyring that is locked, as it is after an automatic login.
# Needs xvfb, dbus, gnome-keyring, gcr, openbox and xdotool. All state is temporary.
# Usage: bash tests/keyring-smoke.sh [--packaged]
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${LUCID_KEYRING_STAGE:-}" ]; then
  LUCID_TEST_HOME=$(mktemp -d)
  trap 'rm -rf "$LUCID_TEST_HOME"' EXIT
  export LUCID_TEST_HOME XDG_CURRENT_DESKTOP=GNOME
  args=("$@")
  # phase <name> <folder of its home> <first display number>
  phase() {
    (
      trap - EXIT
      export HOME="$LUCID_TEST_HOME/$2"
      export XDG_DATA_HOME="$HOME/data" XDG_CONFIG_HOME="$HOME/config" XDG_CACHE_HOME="$HOME/cache"
      export XDG_RUNTIME_DIR="$HOME/run" LUCID_TEST_PROFILE="$HOME/config"
      mkdir -p "$XDG_DATA_HOME" "$XDG_CONFIG_HOME" "$XDG_CACHE_HOME"
      install -d -m 0700 "$XDG_RUNTIME_DIR"
      echo "== $1"
      code=0
      LUCID_KEYRING_STAGE=$1 timeout 90 xvfb-run -a -n "$3" dbus-run-session -- bash "$0" ${args[@]+"${args[@]}"} || code=$?
      # The document portal of the desktop can leave its folder mounted, which then cannot be removed.
      fusermount3 -uz "$XDG_RUNTIME_DIR/doc" 2>/dev/null || true
      exit $code
    )
  }
  if [ -z "${LUCID_KEYRING_PARALLEL:-}" ]; then
    for stage in ${LUCID_KEYRING_PHASES:-crash prepare unlocked unlock dismiss}; do phase "$stage" home 99; done
    exit
  fi
  # Each phase has its own display and its own copy of what prepare saved.
  phase crash crash 300 &
  jobs=($!)
  phase prepare home 320
  display=340
  for stage in unlocked unlock dismiss; do
    mkdir -p "$LUCID_TEST_HOME/$stage"
    cp -a "$LUCID_TEST_HOME/home/data" "$LUCID_TEST_HOME/home/config" "$LUCID_TEST_HOME/$stage/"
    phase "$stage" "$stage" $display &
    jobs+=($!)
    display=$((display + 20))
  done
  failed=0
  for job in "${jobs[@]}"; do wait "$job" || failed=1; done
  exit $failed
fi
stage=$LUCID_KEYRING_STAGE
password='test keyring'
openbox >/dev/null 2>&1 &
case $stage in
  crash | prepare | unlocked) printf %s "$password" | gnome-keyring-daemon --daemonize --unlock --components=secrets ;;
  *) gnome-keyring-daemon --daemonize --components=secrets ;;
esac >/dev/null
rm -f "$LUCID_TEST_PROFILE/answer"
# Leaves the prompt open for a while, then answers it like a person would.
answer() {
  xdotool search --sync --onlyvisible --class gcr-prompter >/dev/null
  echo 'Keyring prompt is open'
  for _ in $(seq 1 "${LUCID_PROMPT_WAIT:-20}"); do
    [ -e "$LUCID_TEST_PROFILE/answer" ] && break
    sleep 1
  done
  sleep 1
  if [ "$stage" = unlock ]; then
    xdotool type --delay 40 "$password"
    xdotool key Return
  else
    xdotool key Escape
  fi
  echo 'Keyring prompt answered'
}
case $stage in unlock | dismiss) answer & ;; esac
node_modules/electron/dist/electron tests/keyring-smoke.cjs "--phase=$stage" "$@"
