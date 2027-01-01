#!/usr/bin/env bash
# Builds and tests Lucid on the owner's Linux PC. Publishes nothing.
#
# Usage, from this checkout on the Windows PC (Git Bash):
#   bash ops/build-linux.sh            release build of the current commit: all tests, both packages, start checks
#   bash ops/build-linux.sh v1.0.58    the same for a tag or another commit
#   bash ops/build-linux.sh --quick    the files as they are now, also uncommitted ones, as an app that starts.
#                                      No unit tests and no packages, so never publish from it.
# The SSH name of that PC is private and stays in the local Git settings:
#   git config lucid.linuxHost <ssh name>
#
# ~/lucid-build on that PC keeps the source, node_modules, Node.js and Electron between builds.
# Nothing is cloned or fetched from GitHub: this script sends only what is new over SSH.
# npm runs again only when package-lock.json has changed.
set -euo pipefail

if [ "${1:-}" != --remote ]; then
  cd "$(dirname "$0")/.."
  SECONDS=0
  mode=release
  if [ "${1:-}" = --quick ]; then
    mode=quick
    shift
  fi
  host=${LUCID_LINUX_HOST:-$(git config lucid.linuxHost || true)}
  [ -n "$host" ] || { echo 'Set the build PC first: git config lucid.linuxHost <ssh name>'; exit 1; }
  # Private and overwritten by every build, so it stays inside .git.
  work=$(git rev-parse --git-path lucid-build)
  mkdir -p "$work"
  # The SSH settings may try several addresses for every connection. Ask them once.
  {
    echo 'Host lucid-build-pc'
    ssh -G "$host" 2>/dev/null </dev/null |
      grep -iE '^(user|hostname|port|hostkeyalias|identityfile|identitiesonly|stricthostkeychecking|proxyjump|serveraliveinterval) ' || true
    echo 'ConnectTimeout 10'
  } > "$work/ssh"
  export GIT_SSH_COMMAND="ssh -F '$work/ssh'"
  pc() { ssh -F "$work/ssh" lucid-build-pc "$@"; }

  if [ "$mode" = quick ]; then
    # A commit of the files as they are, made with a separate index. The real index, the branch and the
    # files stay untouched, and the commit belongs to no branch.
    cp "$(git rev-parse --git-path index)" "$work/index"
    commit=$(
      export GIT_INDEX_FILE="$work/index"
      git add -u 2>/dev/null
      git add -- src desktop server tests public build ops 2>/dev/null
      git commit-tree "$(git write-tree)" -p HEAD -m 'Quick build'
    )
  else
    commit=$(git rev-parse --verify "${1:-HEAD}^{commit}")
    [ -z "$(git status --porcelain --untracked-files=no)" ] || echo 'Note: uncommitted changes are not part of this build.'
  fi
  send() { git push -q --force --no-verify lucid-build-pc:lucid-build/src "$commit:refs/heads/incoming"; }
  send 2>/dev/null || {
    pc 'mkdir -p ~/lucid-build/src && cd ~/lucid-build/src && { [ -d .git ] || git init -q; }'
    send
  }
  echo "sent after ${SECONDS}s"
  version=$(git show "$commit:package.json" | node -p 'JSON.parse(require("fs").readFileSync(0)).version')
  mkdir -p release
  # Copies each package while the rest is still running. The checksums are compared at the end.
  copies=()
  fetch() {
    scp -q -F "$work/ssh" "lucid-build-pc:lucid-build/src/release/Lucid-$version-linux-$1" release/ &
    copies+=($!)
  }
  follow() {
    local line job code=0
    while IFS= read -r line; do
      echo "$line"
      case $line in
        'appimage '*ok) fetch x86_64.AppImage ;;
        'deb '*ok) fetch amd64.deb ;;
      esac
    done
    for job in "${copies[@]}"; do wait "$job" || code=1; done
    return $code
  }
  # Somebody works on that PC. Their programs always come first, and the memory has a limit.
  pc "cat > ~/lucid-build/build-linux.sh
    systemctl --user reset-failed lucid-build 2>/dev/null
    systemd-run --user --quiet --collect --wait --pipe --unit=lucid-build -p Nice=15 -p IOSchedulingClass=idle \
      -p CPUWeight=idle -p CPUQuota=800% -p MemoryHigh=2300M -p MemoryMax=2800M -p TimeoutStopSec=2 \
      bash ~/lucid-build/build-linux.sh --remote $commit $mode < /dev/null" < ops/build-linux.sh | follow && result=0 || result=${PIPESTATUS[0]}
  if [ "$mode" = quick ]; then
    echo "Total ${SECONDS}s. On the build PC: ~/lucid-build/src/release/linux-unpacked/lucid"
    exit "$result"
  fi
  # 3 means: built, but a start check failed. Any other error has no packages.
  [ "$result" = 0 ] || [ "$result" = 3 ] || exit "$result"
  scp -q -F "$work/ssh" "lucid-build-pc:lucid-build/src/release/Lucid-$version-linux-SHA256SUMS.txt" release/
  (cd release && sha256sum -c "Lucid-$version-linux-SHA256SUMS.txt")
  echo "Total ${SECONDS}s with the copy"
  [ "$result" = 0 ] || echo 'DO NOT PUBLISH: a start check failed, see above.'
  exit "$result"
fi

commit=$2
mode=${3:-release}
base=$HOME/lucid-build
node=24.24.0
node_sum=e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17
mkdir -p "$base/tools" "$base/tmp"
cd "$base"
if [ "$(tools/node/bin/node -v 2>/dev/null)" != "v$node" ]; then
  curl -fsSL --retry 3 -o node.tar.xz "https://nodejs.org/dist/v$node/node-v$node-linux-x64.tar.xz"
  echo "$node_sum  node.tar.xz" | sha256sum -c -
  rm -rf tools/node && mkdir tools/node
  tar -xJf node.tar.xz -C tools/node --strip-components=1
  rm node.tar.xz
fi
# The virtual display comes from Ubuntu packages unpacked here, so no root is needed.
if [ ! -x tools/x/usr/bin/xvfb-run ]; then
  mkdir -p debs tools/x
  (cd debs && apt-get download xvfb xauth openbox xdotool libxdo3)
  for deb in debs/*.deb; do dpkg-deb -x "$deb" tools/x; done
fi
export TMPDIR="$base/tmp"
export PATH="$base/tools/node/bin:$PATH:$base/tools/x/usr/bin"
export LD_LIBRARY_PATH="$base/tools/x/usr/lib/x86_64-linux-gnu"
export npm_config_cache="$base/cache/npm" ELECTRON_CACHE="$base/cache/electron" electron_config_cache="$base/cache/electron"
export ELECTRON_BUILDER_CACHE="$base/cache/builder"
# Only the virtual display. Otherwise the test windows open on the desktop of that person.
unset WAYLAND_DISPLAY DISPLAY
export XDG_SESSION_TYPE=x11

# Runs one stage with its own log and reports its time. A failed stage shows what went wrong.
stage() {
  local name=$1 began=$EPOCHREALTIME code=0 result=ok
  shift
  "$@" > "$base/$name.log" 2>&1 || code=$?
  [ $code = 0 ] || result="FAILED, see $base/$name.log"
  printf '%-9s %5.1fs  %s\n' "$name" "$(bc <<< "$EPOCHREALTIME - $began")" "$result"
  [ $code = 0 ] || grep -E '^✖|not ok|Error|error TS' "$base/$name.log" | head -15 || tail -15 "$base/$name.log"
  return $code
}
# Waits for every job, so one failure does not hide another.
all() {
  local code=0 job
  for job in "$@"; do wait "$job" || code=1; done
  return $code
}
packages() {
  NODE_OPTIONS=--max-old-space-size=1024 node_modules/.bin/electron-builder --linux "$@" --x64 --publish never
}
# The page and the app around it, not packed yet. A quick build keeps a page whose sources are the same.
app() {
  local inputs
  inputs=$(git ls-tree -r HEAD -- src public server desktop index.html vite.config.mjs package.json package-lock.json tsconfig.json | sha256sum)
  if [ "$mode" = quick ] && [ -f dist/index.html ] && [ "$(cat "$base/page-inputs" 2>/dev/null)" = "$inputs" ]; then
    echo 'page      kept'
  else
    echo none > "$base/page-inputs"
    stage page node_modules/.bin/vite build || return 1
    echo "$inputs" > "$base/page-inputs"
  fi
  stage app packages dir
}
start_check() {
  xvfb-run -a -n 200 node_modules/electron/dist/electron tests/linux-smoke.cjs --packaged
}

cd src
git checkout -q --force --detach "$commit"
git log -1 --format='Building %h %s'
lock=$(sha256sum package-lock.json | cut -d' ' -f1)
if [ "$(cat node_modules/.lucid-lock 2>/dev/null)" != "$lock" ]; then
  stage npm npm ci --prefer-offline --no-audit --no-fund
  stage electron node node_modules/electron/install.js
  echo "$lock" > node_modules/.lucid-lock
fi
rm -rf release

if [ "$mode" = quick ]; then
  stage types npm run typecheck &
  types=$!
  app || exit 1
  code=0
  stage start start_check || code=3
  # The app starts despite a type error, but the error has to be seen.
  wait $types || code=1
  exit $code
fi

stage tests npm test &
tests=$!
stage types npm run typecheck &
types=$!
app &
built=$!
all $tests $types $built || exit 1
grep -E '^(ℹ|#) (pass|fail|skipped)' "$base/tests.log"
version=$(node -p "require('./package.json').version")
# Both packages are made from the same unpacked app that the start checks open.
XZ_DEFAULTS=-T6 stage deb packages deb --prepackaged release/linux-unpacked &
deb=$!
stage appimage packages AppImage --prepackaged release/linux-unpacked &
image=$!
stage start start_check &
start=$!
LUCID_KEYRING_PARALLEL=1 stage keyring bash tests/keyring-smoke.sh --packaged &
keyring=$!
checks=0
all $start $keyring || checks=3
all $deb $image || exit 1
cd release
sha256sum "Lucid-$version-linux-x86_64.AppImage" "Lucid-$version-linux-amd64.deb" | tee "Lucid-$version-linux-SHA256SUMS.txt"
exit $checks
