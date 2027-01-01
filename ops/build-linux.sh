#!/usr/bin/env bash
# Builds and tests the Linux packages on the owner's Linux PC. Publishes nothing.
#
# Usage, from this checkout on the Windows PC (Git Bash):
#   bash ops/build-linux.sh            builds the current commit
#   bash ops/build-linux.sh v1.0.58    builds a tag or another commit
# The SSH name of that PC is private and stays in the local Git settings:
#   git config lucid.linuxHost <ssh name>
#
# ~/lucid-build on that PC keeps the source, node_modules, Node.js and Electron between builds.
# Nothing is cloned or fetched from GitHub: this script sends only the new commits over SSH.
# npm runs again only when package-lock.json has changed.
set -euo pipefail

if [ "${1:-}" != --remote ]; then
  cd "$(dirname "$0")/.."
  host=${LUCID_LINUX_HOST:-$(git config lucid.linuxHost || true)}
  [ -n "$host" ] || { echo 'Set the build PC first: git config lucid.linuxHost <ssh name>'; exit 1; }
  commit=$(git rev-parse --verify "${1:-HEAD}^{commit}")
  [ -z "$(git status --porcelain --untracked-files=no)" ] || echo 'Note: uncommitted changes are not part of this build.'
  ssh "$host" 'mkdir -p ~/lucid-build/src && cd ~/lucid-build/src && { [ -d .git ] || git init -q; }'
  git push -q --force --no-verify "$host:lucid-build/src" "$commit:refs/heads/incoming"
  ssh "$host" 'cat > ~/lucid-build/build-linux.sh' < ops/build-linux.sh
  # A low priority and a memory limit, because somebody works on that PC.
  ssh "$host" "systemctl --user reset-failed lucid-build 2>/dev/null
    systemd-run --user --quiet --collect --wait --pipe --unit=lucid-build -p Nice=15 -p IOSchedulingClass=idle \
      -p CPUQuota=400% -p MemoryHigh=2300M -p MemoryMax=2800M bash ~/lucid-build/build-linux.sh --remote $commit" && result=0 || result=$?
  # 3 means: built, but a start check failed. Any other error has no packages.
  [ "$result" = 0 ] || [ "$result" = 3 ] || exit "$result"
  mkdir -p release
  version=$(git show "$commit:package.json" | node -p 'JSON.parse(require("fs").readFileSync(0)).version')
  scp -q "$host:lucid-build/src/release/Lucid-$version-linux-*" release/
  (cd release && sha256sum -c "Lucid-$version-linux-SHA256SUMS.txt")
  [ "$result" = 0 ] || echo 'DO NOT PUBLISH: a start check failed, see above.'
  exit "$result"
fi

commit=$2
base=$HOME/lucid-build
node=24.24.0
node_sum=e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17
mkdir -p "$base/tools"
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
export PATH="$base/tools/node/bin:$PATH:$base/tools/x/usr/bin"
export LD_LIBRARY_PATH="$base/tools/x/usr/lib/x86_64-linux-gnu"
export npm_config_cache="$base/cache/npm" ELECTRON_CACHE="$base/cache/electron" electron_config_cache="$base/cache/electron"
export ELECTRON_BUILDER_CACHE="$base/cache/builder" NODE_OPTIONS=--max-old-space-size=1536

cd src
git checkout -q --force --detach "$commit"
git log -1 --format='Building %h %s'
lock=$(sha256sum package-lock.json | cut -d' ' -f1)
if [ "$(cat node_modules/.lucid-lock 2>/dev/null)" != "$lock" ]; then
  echo '== dependencies changed'
  npm ci --prefer-offline --no-audit --no-fund
  echo "$lock" > node_modules/.lucid-lock
else
  echo '== dependencies kept'
fi
echo '== tests'
npm test > "$base/test.log" 2>&1 || { grep -E '^✖|not ok' "$base/test.log" | head -20; echo "See $base/test.log"; exit 1; }
grep -E '^(ℹ|#) (pass|fail|skipped)' "$base/test.log"
echo '== build'
rm -rf release
npm run build:linux > "$base/build.log" 2>&1 || { tail -30 "$base/build.log"; exit 1; }
version=$(node -p "require('./package.json').version")
cd release
sha256sum "Lucid-$version-linux-x86_64.AppImage" "Lucid-$version-linux-amd64.deb" | tee "Lucid-$version-linux-SHA256SUMS.txt"
cd ..
echo '== start the built app'
# Only the virtual display. Otherwise the test windows open on the desktop of that person.
unset NODE_OPTIONS WAYLAND_DISPLAY DISPLAY
export XDG_SESSION_TYPE=x11
failed=0
check() {
  echo "-- $1"
  "${@:2}" > "$base/$1.log" 2>&1 || { failed=3; echo "FAILED, see $base/$1.log"; }
  grep -E 'passed|^(== |Error|AssertionError)' "$base/$1.log" || true
}
check start xvfb-run -a node_modules/electron/dist/electron tests/linux-smoke.cjs --packaged
check keyring bash tests/keyring-smoke.sh --packaged
exit $failed
