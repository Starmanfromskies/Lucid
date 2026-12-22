#!/usr/bin/env bash
# Self-contained production installer & auto-updater for Lucid Web (PWA).
#
# Default deployment (subpath on existing landing-page domain, zero DNS changes):
#   ssh root@91.240.95.70 "curl -fsSL https://raw.githubusercontent.com/Starmanfromskies/Lucid/main/ops/deploy-lucid-web.sh | bash"
#
# Optional dedicated subdomain mode:
#   ssh root@91.240.95.70 "curl -fsSL https://raw.githubusercontent.com/Starmanfromskies/Lucid/main/ops/deploy-lucid-web.sh | DOMAIN=app.lucidapp.ir MOUNT_PATH=/ bash"
set -euo pipefail

LUCID_REPO="${LUCID_REPO:-Starmanfromskies/Lucid}"
DOMAIN="${DOMAIN:-lucidapp.ir}"
MOUNT_PATH="${MOUNT_PATH:-/app}"
WEB_HOST="${WEB_HOST:-127.0.0.1}"
WEB_PORT="${WEB_PORT:-4380}"
WEB_DIR="${WEB_DIR:-/opt/lucid-web}"
WEB_USER="${WEB_USER:-lucid-web}"
PROXY_CONF="${PROXY_CONF:-}"

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  echo "Error: run this script as root, for example:" >&2
  echo "  ssh root@91.240.95.70 \"curl -fsSL https://raw.githubusercontent.com/Starmanfromskies/Lucid/main/ops/deploy-lucid-web.sh | bash\"" >&2
  exit 1
fi

# Normalize & validate configuration variables
while [[ "$MOUNT_PATH" != "/" && "$MOUNT_PATH" == */ ]]; do
  MOUNT_PATH="${MOUNT_PATH%/}"
done
if [[ -z "$MOUNT_PATH" || "$MOUNT_PATH" != /* || ! "$MOUNT_PATH" =~ ^(/|(/[A-Za-z0-9._-]+)+)$ || "$MOUNT_PATH" =~ (^|/)\.\.?(/|$) ]]; then
  echo "Error: invalid MOUNT_PATH '${MOUNT_PATH}'. Expected '/' or a clean subpath like '/app'." >&2
  exit 1
fi

if [[ ! "$LUCID_REPO" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]]; then
  echo "Error: invalid LUCID_REPO '${LUCID_REPO}'." >&2
  exit 1
fi

if [[ ! "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]]; then
  echo "Error: invalid DOMAIN '${DOMAIN}'." >&2
  exit 1
fi

if [[ ! "$WEB_HOST" =~ ^[A-Za-z0-9.:_-]+$ ]]; then
  echo "Error: invalid WEB_HOST '${WEB_HOST}'." >&2
  exit 1
fi

if [[ ! "$WEB_PORT" =~ ^[0-9]+$ ]] || (( WEB_PORT < 1 || WEB_PORT > 65535 )); then
  echo "Error: invalid WEB_PORT '${WEB_PORT}'. Expected an integer between 1 and 65535." >&2
  exit 1
fi

while [[ "$WEB_DIR" != "/" && "$WEB_DIR" == */ ]]; do
  WEB_DIR="${WEB_DIR%/}"
done
if [[ -z "$WEB_DIR" || "$WEB_DIR" != /* || "$WEB_DIR" =~ [[:space:]\"\'\\\;\{\}] ]]; then
  echo "Error: invalid WEB_DIR '${WEB_DIR}'." >&2
  exit 1
fi

if [[ ! "$WEB_USER" =~ ^[a-z_][a-z0-9_-]*$ ]]; then
  echo "Error: invalid WEB_USER '${WEB_USER}'." >&2
  exit 1
fi

if [[ "$MOUNT_PATH" == "/" ]]; then
  MOUNT_PREFIX=""
else
  MOUNT_PREFIX="$MOUNT_PATH"
fi
PUBLIC_URL="https://${DOMAIN}${MOUNT_PREFIX}/"

format_connect_host() {
  local h="$1"
  if [[ "$h" == "0.0.0.0" ]]; then
    printf '127.0.0.1\n'
  elif [[ "$h" == "::" ]]; then
    printf '[::1]\n'
  elif [[ "$h" == *:* && "$h" != \[*\] ]]; then
    printf '[%s]\n' "$h"
  else
    printf '%s\n' "$h"
  fi
}

CONNECT_HOST=$(format_connect_host "$WEB_HOST")
LOCAL_BASE="http://${CONNECT_HOST}:${WEB_PORT}"

node_is_ge_20() {
  local bin="$1"
  [[ -n "$bin" && -x "$bin" ]] || return 1
  "$bin" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' >/dev/null 2>&1
}

pick_node() {
  local cand
  for cand in "/opt/driftcall/runtime/bin/node" "$(command -v node 2>/dev/null || true)"; do
    if node_is_ge_20 "$cand"; then
      printf '%s\n' "$cand"
      return 0
    fi
  done
  return 1
}

NODE_BIN=$(pick_node) || {
  echo "Error: Node.js 20+ is required (checked /opt/driftcall/runtime/bin/node and PATH)." >&2
  exit 1
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "Error: required command '$1' is not installed." >&2
    exit 1
  }
}

require_cmd curl
require_cmd systemctl

if ! command -v sha256sum >/dev/null 2>&1 && ! command -v shasum >/dev/null 2>&1; then
  echo "Error: neither 'sha256sum' nor 'shasum' is installed." >&2
  exit 1
fi

if ! command -v unzip >/dev/null 2>&1 && ! command -v python3 >/dev/null 2>&1 && ! command -v bsdtar >/dev/null 2>&1; then
  echo "Error: a zip extractor is required ('unzip', 'python3', or 'bsdtar')." >&2
  exit 1
fi

NODE_VER=$("$NODE_BIN" -v)
echo "==> Deploying Lucid Web PWA"
echo "    Repository : ${LUCID_REPO}"
echo "    Public URL : ${PUBLIC_URL}"
echo "    Gateway    : ${WEB_HOST}:${WEB_PORT} (${WEB_DIR})"
echo "    Node.js    : ${NODE_BIN} (${NODE_VER})"

TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

# ---------------------------------------------------------------------------
# 1. System user, directories & /etc/lucid-web.env
# ---------------------------------------------------------------------------
if ! id -u "${WEB_USER}" >/dev/null 2>&1; then
  if getent group "${WEB_USER}" >/dev/null 2>&1; then
    useradd --system -g "${WEB_USER}" --home "${WEB_DIR}" --shell /usr/sbin/nologin "${WEB_USER}"
  else
    useradd --system --home "${WEB_DIR}" --shell /usr/sbin/nologin "${WEB_USER}"
  fi
  echo "==> Created system user: ${WEB_USER}"
fi

# Ensure chosen Node binary is executable by WEB_USER (fall back to PATH node if needed)
if command -v runuser >/dev/null 2>&1; then
  if ! runuser -u "${WEB_USER}" -- "$NODE_BIN" -v >/dev/null 2>&1 </dev/null; then
    SYS_NODE=$(command -v node 2>/dev/null || true)
    if [[ -n "$SYS_NODE" && "$SYS_NODE" != "$NODE_BIN" ]] && node_is_ge_20 "$SYS_NODE" && runuser -u "${WEB_USER}" -- "$SYS_NODE" -v >/dev/null 2>&1 </dev/null; then
      echo "Warning: ${WEB_USER} cannot execute ${NODE_BIN}; falling back to ${SYS_NODE}." >&2
      NODE_BIN="$SYS_NODE"
    else
      echo "Error: user '${WEB_USER}' cannot execute '${NODE_BIN}'. Check directory permissions." >&2
      exit 1
    fi
  fi
fi

mkdir -p "${WEB_DIR}" /var/lib/lucid-web-sync
chmod 0755 "${WEB_DIR}" /var/lib/lucid-web-sync

# Preserve optional GITHUB_TOKEN if previously configured in /etc/lucid-web.env
EXISTING_GITHUB_TOKEN=""
if [[ -n "${GITHUB_TOKEN:-}" ]]; then
  EXISTING_GITHUB_TOKEN="$GITHUB_TOKEN"
elif [[ -f /etc/lucid-web.env ]]; then
  EXISTING_GITHUB_TOKEN=$(awk -F= '/^GITHUB_TOKEN=/ { sub(/^GITHUB_TOKEN=/, ""); gsub(/^["'\'']|["'\'']$/, ""); print; exit }' /etc/lucid-web.env 2>/dev/null || true)
fi

cat > /etc/lucid-web.env <<EOF
REPO="${LUCID_REPO}"
DOMAIN="${DOMAIN}"
MOUNT_PATH="${MOUNT_PATH}"
WEB_HOST="${WEB_HOST}"
WEB_PORT="${WEB_PORT}"
WEB_DIR="${WEB_DIR}"
WEB_USER="${WEB_USER}"
NODE_BIN="${NODE_BIN}"
EOF
if [[ -n "$EXISTING_GITHUB_TOKEN" ]]; then
  printf 'GITHUB_TOKEN="%s"\n' "$EXISTING_GITHUB_TOKEN" >> /etc/lucid-web.env
fi
chmod 0644 /etc/lucid-web.env

# ---------------------------------------------------------------------------
# 2. Install auto-sync script /usr/local/bin/lucid-web-sync.sh
# ---------------------------------------------------------------------------
cat > /usr/local/bin/lucid-web-sync.sh <<'SYNC_SCRIPT'
#!/usr/bin/env bash
set -euo pipefail

if [[ ! -f /etc/lucid-web.env ]]; then
  echo "Error: /etc/lucid-web.env not found." >&2
  exit 1
fi

# shellcheck disable=SC1091
source /etc/lucid-web.env

FORCE=0
for arg in "$@"; do
  case "$arg" in
    --force) FORCE=1 ;;
    -h|--help)
      echo "Usage: $0 [--force]"
      exit 0
      ;;
    *)
      echo "Error: unknown argument '$arg'" >&2
      exit 2
      ;;
  esac
done

STATE_DIR="/var/lib/lucid-web-sync"
ETAG_FILE="${STATE_DIR}/releases.etag"
mkdir -p "$STATE_DIR" "${WEB_DIR}"

if command -v flock >/dev/null 2>&1; then
  exec 9>"${STATE_DIR}/sync.lock"
  if ! flock -n 9; then
    echo "Another lucid-web-sync run is already in progress; exiting."
    exit 0
  fi
fi

if [[ -z "${NODE_BIN:-}" || ! -x "${NODE_BIN}" ]]; then
  if [[ -x /opt/driftcall/runtime/bin/node ]]; then
    NODE_BIN="/opt/driftcall/runtime/bin/node"
  else
    NODE_BIN=$(command -v node 2>/dev/null || true)
  fi
fi
if [[ -z "${NODE_BIN:-}" || ! -x "${NODE_BIN}" ]] || ! "$NODE_BIN" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' >/dev/null 2>&1; then
  echo "Error: Node.js 20+ not found." >&2
  exit 1
fi

if [[ "${WEB_HOST}" == "0.0.0.0" ]]; then
  CONNECT_HOST="127.0.0.1"
elif [[ "${WEB_HOST}" == "::" ]]; then
  CONNECT_HOST="[::1]"
elif [[ "${WEB_HOST}" == *:* && "${WEB_HOST}" != \[*\] ]]; then
  CONNECT_HOST="[${WEB_HOST}]"
else
  CONNECT_HOST="${WEB_HOST}"
fi

TMP_DIR=$(mktemp -d)
STAGE_DIR=""
REPLACED_BACKUP=""
cleanup() {
  rm -rf "$TMP_DIR"
  if [[ -n "$STAGE_DIR" && -d "$STAGE_DIR" ]]; then
    rm -rf "$STAGE_DIR"
  fi
}
trap cleanup EXIT

service_exists() {
  [[ -f /etc/systemd/system/lucid-web.service || -f /lib/systemd/system/lucid-web.service ]] || systemctl cat lucid-web.service >/dev/null 2>&1
}

ensure_service_active() {
  if service_exists; then
    if ! systemctl is-active --quiet lucid-web.service; then
      echo "Starting inactive lucid-web.service..."
      systemctl start lucid-web.service
    fi
  fi
}

verify_gateway_version() {
  local expected_ver="$1"
  "$NODE_BIN" - "$CONNECT_HOST" "$WEB_PORT" "$expected_ver" <<'NODE_POLL'
const http = require('node:http');
const [rawHost, rawPort, expected] = process.argv.slice(2);
const host = rawHost.replace(/^\[|\]$/g, '');
const port = Number(rawPort);

function checkOnce() {
  return new Promise((resolve) => {
    const req = http.get({ host, port, path: '/version.json', timeout: 2000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        if (res.statusCode !== 200) {
          return resolve({ ok: false, reason: 'HTTP ' + res.statusCode });
        }
        try {
          const parsed = JSON.parse(body);
          if (parsed && parsed.version === expected) {
            return resolve({ ok: true });
          }
          return resolve({ ok: false, reason: 'version mismatch: got ' + JSON.stringify(parsed && parsed.version) });
        } catch (err) {
          return resolve({ ok: false, reason: 'invalid JSON: ' + err.message });
        }
      });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, reason: 'request timeout' });
    });
    req.on('error', (err) => {
      resolve({ ok: false, reason: err.message });
    });
  });
}

(async () => {
  let lastReason = 'unknown error';
  for (let attempt = 1; attempt <= 20; attempt++) {
    const res = await checkOnce();
    if (res.ok) {
      process.exit(0);
    }
    lastReason = res.reason;
    if (attempt < 20) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  console.error('Gateway verification failed after 20 attempts: ' + lastReason);
  process.exit(1);
})();
NODE_POLL
}

API_URL="https://api.github.com/repos/${REPO}/releases?per_page=30"
HEADERS_FILE="${TMP_DIR}/headers.txt"
RAW_JSON="${TMP_DIR}/releases.json"

curl_args=(
  -sS
  --retry 2
  --connect-timeout 15
  --max-time 45
  -D "$HEADERS_FILE"
  -o "$RAW_JSON"
  -w '%{http_code}'
  -H "Accept: application/vnd.github+json"
  -H "User-Agent: lucid-web-sync"
)
if [[ -n "${GITHUB_TOKEN:-}" ]]; then
  curl_args+=(-H "Authorization: Bearer ${GITHUB_TOKEN}")
fi
if [[ "$FORCE" -eq 0 && -L "${WEB_DIR}/current" && -d "${WEB_DIR}/current" && -f "$ETAG_FILE" ]]; then
  etag=$(cat "$ETAG_FILE" 2>/dev/null || true)
  if [[ -n "$etag" ]]; then
    curl_args+=(-H "If-None-Match: ${etag}")
  fi
fi

HTTP_CODE=$(curl "${curl_args[@]}" "$API_URL" </dev/null) || {
  echo "Error: failed to query GitHub releases API (${API_URL})." >&2
  exit 1
}

if [[ "$HTTP_CODE" == "304" ]]; then
  echo "Up to date (304 Not Modified)."
  ensure_service_active
  exit 0
fi

if [[ "$HTTP_CODE" != "200" ]]; then
  echo "Error: GitHub releases API returned HTTP ${HTTP_CODE}." >&2
  exit 1
fi

NEW_ETAG=$(awk 'BEGIN{IGNORECASE=1} /^etag:/ { sub(/^[^:]*:[[:space:]]*/, ""); sub(/\r?$/, ""); print; exit }' "$HEADERS_FILE" || true)

SELECTION=$("$NODE_BIN" - "$RAW_JSON" <<'NODE_SELECT'
const fs = require('node:fs');
const rawPath = process.argv[2];
const releases = JSON.parse(fs.readFileSync(rawPath, 'utf8'));
if (!Array.isArray(releases)) {
  console.error('Error: GitHub releases response is not an array.');
  process.exit(1);
}

const isTrustedUrl = (u) =>
  typeof u === 'string' &&
  (u.startsWith('https://github.com/') || u.startsWith('https://objects.githubusercontent.com/'));

function parseSemver(v) {
  const m = String(v || '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] ? m[4].split('.') : [],
  };
}

function cmpSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (a.pre.length === 0 && b.pre.length === 0) return 0;
  if (a.pre.length === 0) return 1;
  if (b.pre.length === 0) return -1;
  const len = Math.max(a.pre.length, b.pre.length);
  for (let i = 0; i < len; i++) {
    if (i >= a.pre.length) return -1;
    if (i >= b.pre.length) return 1;
    const ai = a.pre[i];
    const bi = b.pre[i];
    const an = /^\d+$/.test(ai);
    const bn = /^\d+$/.test(bi);
    if (an && bn) {
      if (Number(ai) !== Number(bi)) return Number(ai) - Number(bi);
    } else if (an !== bn) {
      return an ? -1 : 1;
    } else if (ai !== bi) {
      return ai < bi ? -1 : 1;
    }
  }
  return 0;
}

const candidates = [];
for (const r of releases) {
  if (!r || r.draft || !Array.isArray(r.assets)) continue;
  for (const asset of r.assets) {
    if (!asset || typeof asset.name !== 'string') continue;
    const m = asset.name.match(/^Lucid-Web-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\.zip$/);
    if (!m) continue;
    const version = m[1];
    const sv = parseSemver(version);
    if (!sv) continue;
    const zipUrl = asset.browser_download_url || '';
    if (!isTrustedUrl(zipUrl)) {
      console.error('Error: untrusted zip download URL for ' + asset.name + ': ' + zipUrl);
      process.exit(1);
    }
    const shaAsset = r.assets.find((a) => a && a.name === asset.name + '.sha256');
    let shaUrl = '';
    if (shaAsset) {
      shaUrl = shaAsset.browser_download_url || '';
      if (!isTrustedUrl(shaUrl)) {
        console.error('Error: untrusted sha256 download URL for ' + shaAsset.name + ': ' + shaUrl);
        process.exit(1);
      }
    }
    candidates.push({
      version,
      sv,
      zipUrl,
      shaUrl,
      publishedAt: Date.parse(r.published_at || 0) || 0,
    });
  }
}

if (candidates.length === 0) {
  console.error('Error: no non-draft release contains a Lucid-Web-<version>.zip asset.');
  process.exit(1);
}

candidates.sort((a, b) => {
  const c = cmpSemver(b.sv, a.sv);
  if (c !== 0) return c;
  return b.publishedAt - a.publishedAt;
});

const best = candidates[0];
process.stdout.write(best.version + '\n' + best.zipUrl + '\n' + best.shaUrl + '\n');
NODE_SELECT
)

VER=$(printf '%s\n' "$SELECTION" | sed -n '1p')
ZIP_URL=$(printf '%s\n' "$SELECTION" | sed -n '2p')
SHA_URL=$(printf '%s\n' "$SELECTION" | sed -n '3p')

if [[ -z "$VER" || -z "$ZIP_URL" ]]; then
  echo "Error: failed to parse selected Lucid Web release." >&2
  exit 1
fi

PREV_TARGET=""
PREV_NAME=""
if [[ -L "${WEB_DIR}/current" ]]; then
  PREV_TARGET=$(readlink "${WEB_DIR}/current" || true)
  if [[ -n "$PREV_TARGET" ]]; then
    PREV_NAME=$(basename "$PREV_TARGET")
  fi
fi

if [[ "$FORCE" -eq 0 && "$PREV_NAME" == "lucid-web-${VER}" && -d "${WEB_DIR}/current" ]]; then
  if [[ -n "$NEW_ETAG" ]]; then
    printf '%s\n' "$NEW_ETAG" > "$ETAG_FILE"
  fi
  echo "Up to date (Lucid Web ${VER})."
  ensure_service_active
  exit 0
fi

echo "==> Downloading Lucid Web ${VER}..."
ZIP_FILE="${TMP_DIR}/Lucid-Web-${VER}.zip"
SHA_FILE="${TMP_DIR}/Lucid-Web-${VER}.zip.sha256"

curl -fsSL --retry 2 --connect-timeout 15 --max-time 180 "$ZIP_URL" -o "$ZIP_FILE" </dev/null

if [[ -n "$SHA_URL" ]]; then
  curl -fsSL --retry 2 --connect-timeout 15 --max-time 60 "$SHA_URL" -o "$SHA_FILE" </dev/null
  "$NODE_BIN" - "$ZIP_FILE" "$SHA_FILE" <<'NODE_SHA'
const fs = require('node:fs');
const crypto = require('node:crypto');
const [zipPath, shaPath] = process.argv.slice(2);
const raw = fs.readFileSync(shaPath, 'utf8').trim();
const match = raw.match(/\b([a-fA-F0-9]{64})\b/);
if (!match) {
  console.error('Error: could not parse SHA-256 digest from ' + shaPath);
  process.exit(1);
}
const expected = match[1].toLowerCase();
const hash = crypto.createHash('sha256');
const stream = fs.createReadStream(zipPath);
stream.on('data', (chunk) => hash.update(chunk));
stream.on('error', (err) => {
  console.error('Error reading archive for SHA-256 verification: ' + err.message);
  process.exit(1);
});
stream.on('end', () => {
  const actual = hash.digest('hex').toLowerCase();
  if (actual !== expected) {
    console.error('Error: SHA-256 mismatch! expected=' + expected + ' actual=' + actual);
    process.exit(1);
  }
  console.log('    SHA-256 verified: ' + actual);
});
NODE_SHA
else
  echo "    Note: no .sha256 asset found on release; skipping checksum verification."
fi

EXTRACT_DIR="${TMP_DIR}/extract"
mkdir -p "$EXTRACT_DIR"

if command -v unzip >/dev/null 2>&1; then
  unzip -q "$ZIP_FILE" -d "$EXTRACT_DIR" </dev/null
elif command -v python3 >/dev/null 2>&1; then
  python3 -m zipfile -e "$ZIP_FILE" "$EXTRACT_DIR" </dev/null
elif command -v bsdtar >/dev/null 2>&1; then
  bsdtar -xf "$ZIP_FILE" -C "$EXTRACT_DIR" </dev/null
elif command -v tar >/dev/null 2>&1; then
  tar -xf "$ZIP_FILE" -C "$EXTRACT_DIR" </dev/null
else
  echo "Error: no zip extraction tool available." >&2
  exit 1
fi

SRC_DIR=""
if [[ -d "${EXTRACT_DIR}/lucid-web-${VER}" ]]; then
  SRC_DIR="${EXTRACT_DIR}/lucid-web-${VER}"
elif [[ -f "${EXTRACT_DIR}/dist-web/version.json" && -f "${EXTRACT_DIR}/web/server.mjs" ]]; then
  SRC_DIR="${EXTRACT_DIR}"
else
  SRC_DIR=$(find "$EXTRACT_DIR" -maxdepth 2 -type d -name "lucid-web-${VER}" | head -n 1 || true)
fi

if [[ -z "$SRC_DIR" || ! -d "$SRC_DIR" ]]; then
  echo "Error: extracted archive does not contain lucid-web-${VER}/." >&2
  exit 1
fi

for req in \
  dist-web/index.html \
  dist-web/version.json \
  dist-web/manifest.webmanifest \
  dist-web/sw.js \
  dist-web/apple-touch-icon.png \
  web/server.mjs \
  desktop/host.json \
  desktop/server.crt; do
  if [[ ! -s "${SRC_DIR}/${req}" ]]; then
    echo "Error: extracted package is missing required file '${req}'." >&2
    exit 1
  fi
done

"$NODE_BIN" - "${SRC_DIR}/dist-web/version.json" "$VER" <<'NODE_VER'
const fs = require('node:fs');
const [verPath, expected] = process.argv.slice(2);
const data = JSON.parse(fs.readFileSync(verPath, 'utf8'));
if (!data || data.version !== expected) {
  console.error('Error: version.json reports ' + JSON.stringify(data && data.version) + ', expected ' + JSON.stringify(expected));
  process.exit(1);
}
NODE_VER

TARGET_DIR="${WEB_DIR}/lucid-web-${VER}"
STAGE_DIR="${WEB_DIR}/.lucid-web-${VER}.stage.$$"
rm -rf "$STAGE_DIR"
cp -a "$SRC_DIR" "$STAGE_DIR"
chown -R "root:${WEB_USER}" "$STAGE_DIR"
chmod 0755 "$STAGE_DIR"
chmod -R a+rX "$STAGE_DIR"

if [[ -d "$TARGET_DIR" ]]; then
  REPLACED_BACKUP="${WEB_DIR}/.lucid-web-${VER}.bak.$$"
  rm -rf "$REPLACED_BACKUP"
  mv "$TARGET_DIR" "$REPLACED_BACKUP"
fi
mv "$STAGE_DIR" "$TARGET_DIR"
STAGE_DIR=""

ln -sfn "lucid-web-${VER}" "${WEB_DIR}/current"

if service_exists; then
  echo "==> Restarting lucid-web.service and verifying ${VER}..."
  systemctl restart lucid-web.service || true
  if ! verify_gateway_version "$VER"; then
    echo "Error: lucid-web.service failed health verification for version ${VER}." >&2
    if [[ -n "$REPLACED_BACKUP" && -d "$REPLACED_BACKUP" ]]; then
      echo "==> Rolling back ${TARGET_DIR} to previous build..." >&2
      rm -rf "$TARGET_DIR"
      mv "$REPLACED_BACKUP" "$TARGET_DIR"
      REPLACED_BACKUP=""
      if [[ -n "$PREV_TARGET" ]]; then
        ln -sfn "$PREV_TARGET" "${WEB_DIR}/current"
      fi
      systemctl restart lucid-web.service || true
    elif [[ -n "$PREV_TARGET" && ( -d "${WEB_DIR}/${PREV_TARGET}" || -d "$PREV_TARGET" ) ]]; then
      echo "==> Rolling back ${WEB_DIR}/current to ${PREV_TARGET}..." >&2
      ln -sfn "$PREV_TARGET" "${WEB_DIR}/current"
      systemctl restart lucid-web.service || true
    else
      journalctl -u lucid-web.service -n 20 --no-pager >&2 || true
    fi
    exit 1
  fi
fi

if [[ -n "$REPLACED_BACKUP" && -d "$REPLACED_BACKUP" ]]; then
  rm -rf "$REPLACED_BACKUP"
  REPLACED_BACKUP=""
fi

if [[ -n "$NEW_ETAG" ]]; then
  printf '%s\n' "$NEW_ETAG" > "$ETAG_FILE"
fi

# Prune old lucid-web-* directories, keeping the newest 3 plus the active current target
"$NODE_BIN" - "$WEB_DIR" <<'NODE_PRUNE'
const fs = require('node:fs');
const path = require('node:path');
const webDir = process.argv[2];

let currentName = '';
try {
  currentName = path.basename(fs.readlinkSync(path.join(webDir, 'current')));
} catch {}

function parseSemver(name) {
  const m = String(name).match(/^lucid-web-(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) return null;
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ? m[4].split('.') : [] };
}

function cmpSemver(a, b) {
  if (a && !b) return 1;
  if (!a && b) return -1;
  if (!a && !b) return 0;
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  if (a.pre.length === 0 && b.pre.length === 0) return 0;
  if (a.pre.length === 0) return 1;
  if (b.pre.length === 0) return -1;
  const len = Math.max(a.pre.length, b.pre.length);
  for (let i = 0; i < len; i++) {
    if (i >= a.pre.length) return -1;
    if (i >= b.pre.length) return 1;
    const ai = a.pre[i], bi = b.pre[i];
    const an = /^\d+$/.test(ai), bn = /^\d+$/.test(bi);
    if (an && bn) {
      if (Number(ai) !== Number(bi)) return Number(ai) - Number(bi);
    } else if (an !== bn) {
      return an ? -1 : 1;
    } else if (ai !== bi) {
      return ai < bi ? -1 : 1;
    }
  }
  return 0;
}

const dirs = fs.readdirSync(webDir, { withFileTypes: true })
  .filter((e) => e.isDirectory() && e.name.startsWith('lucid-web-'))
  .map((e) => {
    const full = path.join(webDir, e.name);
    let mtime = 0;
    try { mtime = fs.statSync(full).mtimeMs; } catch {}
    return { name: e.name, full, sv: parseSemver(e.name), mtime };
  })
  .sort((a, b) => {
    const c = cmpSemver(b.sv, a.sv);
    if (c !== 0) return c;
    return b.mtime - a.mtime;
  });

const keep = new Set(dirs.slice(0, 3).map((d) => d.name));
if (currentName) keep.add(currentName);

for (const d of dirs) {
  if (!keep.has(d.name)) {
    fs.rmSync(d.full, { recursive: true, force: true });
    console.log('    Pruned old release: ' + d.name);
  }
}
NODE_PRUNE

echo "==> Installed Lucid Web ${VER} at ${WEB_DIR}/current."
SYNC_SCRIPT

chmod 0755 /usr/local/bin/lucid-web-sync.sh

# ---------------------------------------------------------------------------
# 3. Install systemd service & auto-sync timer
# ---------------------------------------------------------------------------
cat > /etc/systemd/system/lucid-web.service <<EOF
[Unit]
Description=Lucid web gateway (PWA)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=${WEB_USER}
WorkingDirectory=${WEB_DIR}/current
ExecStart=${NODE_BIN} web/server.mjs
Environment=HOST=${WEB_HOST}
Environment=PORT=${WEB_PORT}
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/lucid-web-sync.service <<'EOF'
[Unit]
Description=Sync Lucid Web PWA release from GitHub
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/lucid-web-sync.sh
EOF

cat > /etc/systemd/system/lucid-web-sync.timer <<'EOF'
[Unit]
Description=Check for new Lucid Web PWA releases every 10 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=10min
RandomizedDelaySec=30s
Persistent=true

[Install]
WantedBy=timers.target
EOF

systemctl daemon-reload </dev/null

echo "==> Running initial Lucid Web sync..."
/usr/local/bin/lucid-web-sync.sh --force </dev/null

systemctl enable --now lucid-web.service </dev/null
systemctl enable --now lucid-web-sync.timer </dev/null

INSTALLED_VER=$("$NODE_BIN" -e 'console.log(JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).version)' "${WEB_DIR}/current/dist-web/version.json")

# ---------------------------------------------------------------------------
# 4. Detect & patch reverse proxy (Nginx primary, Caddy fallback) with backup
# ---------------------------------------------------------------------------
detect_proxy() {
  "$NODE_BIN" - "$DOMAIN" "$MOUNT_PATH" "$PROXY_CONF" <<'NODE_DETECT'
const fs = require('node:fs');
const path = require('node:path');

const [domain, mountPath, manualConf] = process.argv.slice(2);
const domainLower = domain.toLowerCase();

function expandGlob(pattern) {
  const dir = path.dirname(pattern);
  const base = path.basename(pattern);
  if (!fs.existsSync(dir)) return [];
  if (!base.includes('*')) {
    return fs.existsSync(pattern) ? [pattern] : [];
  }
  const re = new RegExp('^' + base.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$');
  try {
    return fs.readdirSync(dir)
      .filter((name) => re.test(name))
      .sort()
      .map((name) => path.join(dir, name));
  } catch {
    return [];
  }
}

function isRegularFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function tokenizeNginx(text) {
  const blocks = [];
  const stack = [];
  let stmt = [];
  let i = 0;
  const n = text.length;

  while (i < n) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }
    if (ch === '#') {
      while (i < n && text[i] !== '\n') i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i++;
      let val = '';
      while (i < n && text[i] !== quote) {
        if (text[i] === '\\' && i + 1 < n) {
          val += text[i + 1];
          i += 2;
        } else {
          val += text[i];
          i++;
        }
      }
      if (i < n) i++;
      stmt.push({ value: val, start, end: i, quoted: true });
      continue;
    }
    if (ch === '{') {
      const name = stmt.length > 0 ? stmt[0].value : '';
      const parent = stack.length > 0 ? stack[stack.length - 1] : null;
      const block = {
        name,
        args: stmt.slice(1).map((t) => t.value),
        headerStart: stmt.length > 0 ? stmt[0].start : i,
        openBrace: i,
        closeBrace: -1,
        parent,
        statements: [],
        children: [],
      };
      if (parent) parent.children.push(block);
      stack.push(block);
      stmt = [];
      i++;
      continue;
    }
    if (ch === '}') {
      if (stack.length === 0) return null;
      const block = stack.pop();
      block.closeBrace = i;
      blocks.push(block);
      stmt = [];
      i++;
      continue;
    }
    if (ch === ';') {
      if (stack.length > 0 && stmt.length > 0) {
        stack[stack.length - 1].statements.push(stmt.map((t) => t.value));
      }
      stmt = [];
      i++;
      continue;
    }
    const start = i;
    let val = '';
    while (i < n && !' \t\r\n;{}'.includes(text[i])) {
      if (text[i] === '\\' && i + 1 < n) {
        val += text[i + 1];
        i += 2;
      } else {
        val += text[i];
        i++;
      }
    }
    stmt.push({ value: val, start, end: i, quoted: false });
  }
  if (stack.length !== 0) return null;
  return blocks;
}

function nginxServerMatchesDomain(block, exactOnly) {
  for (const st of block.statements) {
    if (st[0] !== 'server_name') continue;
    for (const raw of st.slice(1)) {
      const tok = raw.toLowerCase();
      if (tok === domainLower || tok === '.' + domainLower) return true;
      if (!exactOnly && tok.startsWith('*.')) {
        const suffix = tok.slice(1);
        if (domainLower.endsWith(suffix) && domainLower.length > suffix.length) return true;
      }
    }
  }
  return false;
}

function isPureRedirectLocation(loc) {
  if (loc.children.length > 0) return false;
  const meaningful = loc.statements.filter(
    (s) => s[0] !== 'access_log' && s[0] !== 'error_log' && s[0] !== 'add_header' && s[0] !== 'absolute_redirect'
  );
  if (meaningful.length === 0) return false;
  return meaningful.every(
    (s) => (s[0] === 'return' && (s[1] === '301' || s[1] === '308')) ||
           (s[0] === 'rewrite' && (s[s.length - 1] === 'permanent' || s[s.length - 1] === 'redirect'))
  );
}

function isAcmeLocation(loc) {
  return loc.args.some((a) => a.includes('/.well-known/acme-challenge'));
}

function nginxBlockScore(text, block) {
  const body = text.slice(block.openBrace + 1, block.closeBrace);
  const hasManaged = /# BEGIN LUCID-WEB/.test(body);
  const hasDirectRedirect = block.statements.some((s) => s[0] === 'return' && (s[1] === '301' || s[1] === '308'));
  if (hasDirectRedirect) return 0;

  const hasRoot = block.statements.some((s) => s[0] === 'root');
  let hasServingLoc = false;
  for (const child of block.children) {
    if (child.name !== 'location') continue;
    if (isAcmeLocation(child)) continue;
    if (isPureRedirectLocation(child)) continue;
    hasServingLoc = true;
    break;
  }
  if (hasRoot || hasServingLoc || hasManaged) return 2;
  if (mountPath === '/') {
    const hasCertbotRedirect = block.children.some(
      (c) => c.name === 'if' && c.statements.some((s) => s[0] === 'return' && (s[1] === '301' || s[1] === '308'))
    );
    if (!hasCertbotRedirect) return 1;
  }
  return 0;
}

function scoreNginxFile(filePath) {
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch {
    return 0;
  }
  const blocks = tokenizeNginx(text);
  if (!blocks) return 0;
  const servers = blocks.filter(
    (b) => b.name === 'server' && (!b.parent || b.parent.name === 'http')
  );
  let best = 0;
  for (const srv of servers) {
    if (nginxServerMatchesDomain(srv, true)) {
      best = Math.max(best, nginxBlockScore(text, srv) * 10);
    } else if (nginxServerMatchesDomain(srv, false)) {
      best = Math.max(best, nginxBlockScore(text, srv) * 5);
    }
  }
  return best;
}

function caddyHostMatches(label) {
  let s = label.trim().replace(/,$/, '');
  if (!s || s.startsWith('(')) return false;
  s = s.replace(/^https?:\/\//i, '');
  const slashIdx = s.indexOf('/');
  if (slashIdx !== -1) {
    const rest = s.slice(slashIdx);
    if (rest !== '/' && rest !== '/*') return false;
    s = s.slice(0, slashIdx);
  }
  if (s.startsWith('[')) {
    const end = s.indexOf(']');
    if (end !== -1) s = s.slice(1, end);
  } else {
    s = s.replace(/:\d+$/, '');
  }
  const lower = s.toLowerCase();
  if (lower === domainLower) return true;
  if (lower.startsWith('*.')) {
    const suffix = lower.slice(1);
    return domainLower.endsWith(suffix) && domainLower.length > suffix.length;
  }
  return false;
}

function scoreCaddyFile(filePath) {
  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch {
    return 0;
  }
  let depth = 0;
  let headerStart = 0;
  let inQuote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuote) {
      if (ch === '\\' && inQuote === '"' && i + 1 < text.length) { i++; continue; }
      if (ch === inQuote) inQuote = null;
      continue;
    }
    if (ch === '"' || ch === '`') { inQuote = ch; continue; }
    if (ch === '#') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) {
        const header = text
          .slice(headerStart, i)
          .split(/\r?\n/)
          .map((l) => l.replace(/#.*$/, '').trim())
          .filter(Boolean)
          .join(' ');
        const labels = header.split(/[\s,]+/).filter(Boolean);
        if (labels.some(caddyHostMatches)) return 10;
      }
      depth++;
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
      if (depth === 0) headerStart = i + 1;
    }
  }
  return 0;
}

function dedupeReal(paths) {
  const seen = new Set();
  const out = [];
  for (const p of paths) {
    if (!isRegularFile(p)) continue;
    let real;
    try { real = fs.realpathSync(p); } catch { continue; }
    if (path.basename(real) === 'lucid-web-upgrade-map.conf') continue;
    if (/\.(bak|orig|old|dpkg-.*|rpmnew|rpmsave)$/i.test(real)) continue;
    if (seen.has(real)) continue;
    seen.add(real);
    out.push(real);
  }
  return out;
}

if (manualConf) {
  if (!isRegularFile(manualConf)) {
    console.error('Error: PROXY_CONF does not exist or is not a file: ' + manualConf);
    process.exit(1);
  }
  const real = fs.realpathSync(manualConf);
  const text = fs.readFileSync(real, 'utf8');
  const looksLucidSite =
    /(^|\/)serve\.mjs$/i.test(real) ||
    (/\.m?c?js$/i.test(real) && /Lucid site/i.test(text));
  if (looksLucidSite) {
    process.stdout.write('lucid-site\t' + real + '\n');
    process.exit(0);
  }
  const looksCaddy =
    real.includes('/caddy/') ||
    /(^|\/)(Caddyfile|.*\.caddy)$/i.test(real) ||
    (!/\bserver_name\b/.test(text) && scoreCaddyFile(real) > 0);
  process.stdout.write((looksCaddy ? 'caddy' : 'nginx') + '\t' + real + '\n');
  process.exit(0);
}

const nginxCandidates = dedupeReal([
  ...expandGlob('/etc/nginx/sites-enabled/*'),
  ...expandGlob('/etc/nginx/conf.d/*'),
  '/etc/nginx/nginx.conf',
]);

let bestNginx = null;
for (const file of nginxCandidates) {
  const score = scoreNginxFile(file);
  if (score > 0 && (!bestNginx || score > bestNginx.score)) {
    bestNginx = { file, score };
  }
}
if (bestNginx) {
  process.stdout.write('nginx\t' + bestNginx.file + '\n');
  process.exit(0);
}

const caddyCandidates = dedupeReal([
  '/etc/caddy/Caddyfile',
  ...expandGlob('/etc/caddy/*.caddy'),
]);

for (const file of caddyCandidates) {
  if (scoreCaddyFile(file) > 0) {
    process.stdout.write('caddy\t' + file + '\n');
    process.exit(0);
  }
}

const lucidSiteDirs = [];
if (isRegularFile('/etc/lucid-site-sync.env')) {
  const envText = fs.readFileSync('/etc/lucid-site-sync.env', 'utf8');
  const m = envText.match(/^\s*SITE_DIR=["']?([^"'\r\n]+)["']?/m);
  if (m && m[1]) lucidSiteDirs.push(m[1].trim());
}
lucidSiteDirs.push('/opt/lucid-site');

for (const dir of [...new Set(lucidSiteDirs)]) {
  const servePath = path.join(dir, 'serve.mjs');
  if (!isRegularFile(servePath)) continue;
  const real = fs.realpathSync(servePath);
  const text = fs.readFileSync(real, 'utf8');
  if (/Lucid site/i.test(text) || isRegularFile('/etc/systemd/system/lucid-site.service')) {
    process.stdout.write('lucid-site\t' + real + '\n');
    process.exit(0);
  }
}

console.error('Error: could not find an Nginx, Caddy, or lucid-site.service configuration serving domain "' + domain + '".');
console.error('Checked /etc/nginx/sites-enabled/*, /etc/nginx/conf.d/*, /etc/nginx/nginx.conf, /etc/caddy/Caddyfile, /etc/caddy/*.caddy, /opt/lucid-site/serve.mjs.');
console.error('Re-run with PROXY_CONF=/path/to/your-site.conf if the config lives elsewhere.');
process.exit(1);
NODE_DETECT
}

PROXY_DETECTED=$(detect_proxy)
PROXY_TYPE=$(printf '%s' "$PROXY_DETECTED" | cut -f1)
REAL_PROXY_CONF=$(printf '%s' "$PROXY_DETECTED" | cut -f2)

echo "==> Detected ${PROXY_TYPE} config: ${REAL_PROXY_CONF}"

BACKUP_DIR="/var/backups/lucid-web-proxy-$(date -u +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"
chmod 0700 "$BACKUP_DIR"
cp -a "$REAL_PROXY_CONF" "${BACKUP_DIR}/proxy.conf.orig"
printf '%s\n' "$REAL_PROXY_CONF" > "${BACKUP_DIR}/proxy.conf.path"
echo "==> Backed up proxy config to: ${BACKUP_DIR}"

if [[ "$PROXY_TYPE" == "nginx" ]]; then
  require_cmd nginx

  MAP_FILE="/etc/nginx/conf.d/lucid-web-upgrade-map.conf"
  MAP_EXISTED=0
  MAP_WRITTEN=0
  CONN_HEADER="upgrade"

  INCLUDES_CONFD=$("$NODE_BIN" - <<'NODE_CONFD'
const fs = require('node:fs');
const confPath = '/etc/nginx/nginx.conf';
if (!fs.existsSync(confPath) || !fs.existsSync('/etc/nginx/conf.d') || !fs.statSync('/etc/nginx/conf.d').isDirectory()) {
  process.stdout.write('no');
  process.exit(0);
}
const text = fs.readFileSync(confPath, 'utf8');
const stack = [];
let stmt = [];
let found = false;
let i = 0;
const n = text.length;

while (i < n) {
  const ch = text[i];
  if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') { i++; continue; }
  if (ch === '#') { while (i < n && text[i] !== '\n') i++; continue; }
  if (ch === '"' || ch === "'") {
    const q = ch;
    i++;
    let v = '';
    while (i < n && text[i] !== q) {
      if (text[i] === '\\' && i + 1 < n) { v += text[i + 1]; i += 2; }
      else { v += text[i]; i++; }
    }
    if (i < n) i++;
    stmt.push(v);
    continue;
  }
  if (ch === '{') {
    stack.push(stmt[0] || '');
    stmt = [];
    i++;
    continue;
  }
  if (ch === '}') {
    stack.pop();
    stmt = [];
    i++;
    continue;
  }
  if (ch === ';') {
    if (stack.length === 1 && stack[0] === 'http' && stmt[0] === 'include' && stmt[1]) {
      const target = stmt[1].trim();
      if (
        target === '/etc/nginx/conf.d/*.conf' ||
        target === 'conf.d/*.conf' ||
        target === '/etc/nginx/conf.d/*' ||
        target === 'conf.d/*' ||
        target === '/etc/nginx/conf.d/lucid-web-upgrade-map.conf' ||
        target === 'conf.d/lucid-web-upgrade-map.conf'
      ) {
        found = true;
      }
    }
    stmt = [];
    i++;
    continue;
  }
  let v = '';
  while (i < n && !' \t\r\n;{}'.includes(text[i])) {
    if (text[i] === '\\' && i + 1 < n) { v += text[i + 1]; i += 2; }
    else { v += text[i]; i++; }
  }
  stmt.push(v);
}

process.stdout.write(found ? 'yes' : 'no');
NODE_CONFD
  )

  if [[ "$INCLUDES_CONFD" == "yes" ]]; then
    if [[ -f "$MAP_FILE" ]]; then
      MAP_EXISTED=1
      cp -a "$MAP_FILE" "${BACKUP_DIR}/lucid-web-upgrade-map.conf.orig"
    fi
    cat > "$MAP_FILE" <<'EOF'
map $http_upgrade $lucid_web_connection_upgrade {
    default upgrade;
    ''      close;
}
EOF
    chmod 0644 "$MAP_FILE"
    MAP_WRITTEN=1
    CONN_HEADER='$lucid_web_connection_upgrade'
    echo "==> Installed WebSocket Connection map: ${MAP_FILE}"
  else
    echo "    Note: /etc/nginx/nginx.conf does not include /etc/nginx/conf.d/*.conf inside http {}; using Connection 'upgrade'."
  fi

  STAGED_CONF="${TMP_DIR}/nginx.conf.patched"
  "$NODE_BIN" - "$REAL_PROXY_CONF" "$STAGED_CONF" "$DOMAIN" "$MOUNT_PATH" "$CONNECT_HOST" "$WEB_PORT" "$CONN_HEADER" <<'NODE_PATCH_NGINX'
const fs = require('node:fs');

const [inPath, outPath, domain, mountPath, connectHost, webPort, connHeader] = process.argv.slice(2);
const domainLower = domain.toLowerCase();
const original = fs.readFileSync(inPath, 'utf8');

function tokenizeNginx(text) {
  const blocks = [];
  const stack = [];
  let stmt = [];
  let i = 0;
  const n = text.length;

  while (i < n) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') { i++; continue; }
    if (ch === '#') { while (i < n && text[i] !== '\n') i++; continue; }
    if (ch === '"' || ch === "'") {
      const q = ch;
      const start = i;
      i++;
      let val = '';
      while (i < n && text[i] !== q) {
        if (text[i] === '\\' && i + 1 < n) { val += text[i + 1]; i += 2; }
        else { val += text[i]; i++; }
      }
      if (i < n) i++;
      stmt.push({ value: val, start, end: i, quoted: true });
      continue;
    }
    if (ch === '{') {
      const name = stmt.length > 0 ? stmt[0].value : '';
      const parent = stack.length > 0 ? stack[stack.length - 1] : null;
      const block = {
        name,
        args: stmt.slice(1).map((t) => t.value),
        headerStart: stmt.length > 0 ? stmt[0].start : i,
        openBrace: i,
        closeBrace: -1,
        parent,
        statements: [],
        children: [],
      };
      if (parent) parent.children.push(block);
      stack.push(block);
      stmt = [];
      i++;
      continue;
    }
    if (ch === '}') {
      if (stack.length === 0) {
        throw new Error('Unbalanced closing brace "}" in Nginx config at offset ' + i);
      }
      const block = stack.pop();
      block.closeBrace = i;
      blocks.push(block);
      stmt = [];
      i++;
      continue;
    }
    if (ch === ';') {
      if (stack.length > 0 && stmt.length > 0) {
        stack[stack.length - 1].statements.push(stmt.map((t) => t.value));
      }
      stmt = [];
      i++;
      continue;
    }
    const start = i;
    let val = '';
    while (i < n && !' \t\r\n;{}'.includes(text[i])) {
      if (text[i] === '\\' && i + 1 < n) { val += text[i + 1]; i += 2; }
      else { val += text[i]; i++; }
    }
    stmt.push({ value: val, start, end: i, quoted: false });
  }
  if (stack.length !== 0) {
    throw new Error('Unclosed "{" block in Nginx config (open count: ' + stack.length + ')');
  }
  return blocks;
}

function serverMatchesDomain(block, exactOnly) {
  for (const st of block.statements) {
    if (st[0] !== 'server_name') continue;
    for (const raw of st.slice(1)) {
      const tok = raw.toLowerCase();
      if (tok === domainLower || tok === '.' + domainLower) return true;
      if (!exactOnly && tok.startsWith('*.')) {
        const suffix = tok.slice(1);
        if (domainLower.endsWith(suffix) && domainLower.length > suffix.length) return true;
      }
    }
  }
  return false;
}

function isPureRedirectLocation(loc) {
  if (loc.children.length > 0) return false;
  const meaningful = loc.statements.filter(
    (s) => s[0] !== 'access_log' && s[0] !== 'error_log' && s[0] !== 'add_header' && s[0] !== 'absolute_redirect'
  );
  if (meaningful.length === 0) return false;
  return meaningful.every(
    (s) => (s[0] === 'return' && (s[1] === '301' || s[1] === '308')) ||
           (s[0] === 'rewrite' && (s[s.length - 1] === 'permanent' || s[s.length - 1] === 'redirect'))
  );
}

function isAcmeLocation(loc) {
  return loc.args.some((a) => a.includes('/.well-known/acme-challenge'));
}

function isServingServer(text, block, allowEmptyStub) {
  const body = text.slice(block.openBrace + 1, block.closeBrace);
  const hasDirectRedirect = block.statements.some((s) => s[0] === 'return' && (s[1] === '301' || s[1] === '308'));
  if (hasDirectRedirect) return false;

  const hasManaged = /^[ \t]*# BEGIN LUCID-WEB\b/m.test(body);
  const hasRoot = block.statements.some((s) => s[0] === 'root');
  let hasServingLoc = false;
  for (const child of block.children) {
    if (child.name !== 'location') continue;
    if (isAcmeLocation(child)) continue;
    if (isPureRedirectLocation(child)) continue;
    hasServingLoc = true;
    break;
  }
  if (hasRoot || hasServingLoc || hasManaged) return true;
  if (allowEmptyStub) {
    const hasCertbotRedirect = block.children.some(
      (c) => c.name === 'if' && c.statements.some((s) => s[0] === 'return' && (s[1] === '301' || s[1] === '308'))
    );
    return !hasCertbotRedirect;
  }
  return false;
}

function buildManagedBlock(indent) {
  const i1 = indent;
  const i2 = indent + '    ';
  const upstream = `http://${connectHost}:${webPort}`;
  if (mountPath === '/') {
    return [
      `${i1}# BEGIN LUCID-WEB`,
      `${i1}# Managed by ops/deploy-lucid-web.sh — Lucid Web PWA at https://${domain}/`,
      `${i1}location / {`,
      `${i2}proxy_pass ${upstream};`,
      `${i2}proxy_http_version 1.1;`,
      `${i2}proxy_set_header Host $host;`,
      `${i2}proxy_set_header Upgrade $http_upgrade;`,
      `${i2}proxy_set_header Connection ${connHeader};`,
      `${i2}proxy_set_header X-Real-IP $remote_addr;`,
      `${i2}proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`,
      `${i2}proxy_set_header X-Forwarded-Proto $scheme;`,
      `${i2}client_max_body_size 1100m;`,
      `${i2}proxy_read_timeout 7200s;`,
      `${i2}proxy_send_timeout 7200s;`,
      `${i2}proxy_request_buffering off;`,
      `${i2}proxy_buffering off;`,
      `${i2}# Defining add_header in this location suppresses inherited server-level`,
      `${i2}# landing-page CSP headers so web/server.mjs security headers apply cleanly.`,
      `${i2}add_header X-Lucid-Web "1" always;`,
      `${i1}}`,
      `${i1}# END LUCID-WEB`,
    ].join('\n');
  }
  return [
    `${i1}# BEGIN LUCID-WEB`,
    `${i1}# Managed by ops/deploy-lucid-web.sh — Lucid Web PWA at https://${domain}${mountPath}/`,
    `${i1}location = ${mountPath} {`,
    `${i2}absolute_redirect off;`,
    `${i2}return 301 ${mountPath}/;`,
    `${i1}}`,
    `${i1}location ^~ ${mountPath}/ {`,
    `${i2}proxy_pass ${upstream}/;`,
    `${i2}proxy_http_version 1.1;`,
    `${i2}proxy_set_header Host $host;`,
    `${i2}proxy_set_header X-Real-IP $remote_addr;`,
    `${i2}proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`,
    `${i2}proxy_set_header X-Forwarded-Proto $scheme;`,
    `${i2}proxy_buffering off;`,
    `${i2}# Defining add_header in this location suppresses inherited server-level`,
    `${i2}# landing-page CSP headers so web/server.mjs security headers apply cleanly.`,
    `${i2}add_header X-Lucid-Web "1" always;`,
    `${i1}}`,
    `${i1}location ~ ^/(api/[A-Za-z]+|ws|health|routes|rtc(?:/v1)?(?:/validate)?|media/[a-z0-9][a-z0-9.-]*/(?:rtc(?:/v1)?(?:/validate)?|health)|lucid-web/probe)$ {`,
    `${i2}proxy_pass ${upstream};`,
    `${i2}proxy_http_version 1.1;`,
    `${i2}proxy_set_header Host $host;`,
    `${i2}proxy_set_header Upgrade $http_upgrade;`,
    `${i2}proxy_set_header Connection ${connHeader};`,
    `${i2}proxy_set_header X-Real-IP $remote_addr;`,
    `${i2}proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`,
    `${i2}proxy_set_header X-Forwarded-Proto $scheme;`,
    `${i2}client_max_body_size 1100m;`,
    `${i2}proxy_read_timeout 7200s;`,
    `${i2}proxy_send_timeout 7200s;`,
    `${i2}proxy_request_buffering off;`,
    `${i2}proxy_buffering off;`,
    `${i2}add_header X-Lucid-Web "1" always;`,
    `${i1}}`,
    `${i1}# END LUCID-WEB`,
  ].join('\n');
}

const blocks = tokenizeNginx(original);
const allServers = blocks.filter((b) => b.name === 'server' && (!b.parent || b.parent.name === 'http'));

let matchingServers = allServers.filter((b) => serverMatchesDomain(b, true));
if (matchingServers.length === 0) {
  matchingServers = allServers.filter((b) => serverMatchesDomain(b, false));
}

let targets = matchingServers.filter((b) => isServingServer(original, b, false));
if (targets.length === 0 && mountPath === '/') {
  targets = matchingServers.filter((b) => isServingServer(original, b, true));
}

if (targets.length === 0) {
  console.error('Error: found no serving Nginx server {} block for domain "' + domain + '" in ' + inPath);
  process.exit(1);
}

// Patch from bottom to top so earlier byte offsets remain valid
targets.sort((a, b) => b.closeBrace - a.closeBrace);

let updated = original;
for (const srv of targets) {
  const rawBody = updated.slice(srv.openBrace + 1, srv.closeBrace);
  const beginCount = (rawBody.match(/^[ \t]*# BEGIN LUCID-WEB[ \t]*$/gm) || []).length;
  const endCount = (rawBody.match(/^[ \t]*# END LUCID-WEB[ \t]*$/gm) || []).length;
  if (beginCount !== endCount) {
    throw new Error('Mismatched # BEGIN LUCID-WEB / # END LUCID-WEB markers in ' + inPath);
  }

  const lastNl = rawBody.lastIndexOf('\n');
  const closeIndent = lastNl !== -1 && /^[ \t]*$/.test(rawBody.slice(lastNl + 1))
    ? rawBody.slice(lastNl + 1)
    : '';

  const stripped = rawBody.replace(
    /^[ \t]*# BEGIN LUCID-WEB[ \t]*\r?\n[\s\S]*?^[ \t]*# END LUCID-WEB[ \t]*(?:\r?\n)?/gm,
    ''
  );

  const firstIndentedLine = stripped.split(/\r?\n/).find((l) => l.trim().length > 0 && !l.trim().startsWith('#'));
  const innerIndent = firstIndentedLine
    ? (firstIndentedLine.match(/^([ \t]*)/) || ['', ''])[1]
    : closeIndent + '    ';

  const trimmedBody = stripped.replace(/[ \t]*(\r?\n)+[ \t]*$/, '').replace(/[ \t]+$/, '');
  const managed = buildManagedBlock(innerIndent);
  const separator = trimmedBody.trim().length > 0 ? '\n\n' : '\n';
  const newBody = trimmedBody + separator + managed + '\n' + closeIndent;

  updated = updated.slice(0, srv.openBrace + 1) + newBody + updated.slice(srv.closeBrace);
}

fs.writeFileSync(outPath, updated, 'utf8');
console.log('    Patched ' + targets.length + ' Nginx server block(s) in ' + inPath);
NODE_PATCH_NGINX

  cat "$STAGED_CONF" > "$REAL_PROXY_CONF"

  if ! nginx -t </dev/null; then
    echo "Error: nginx -t failed! Restoring previous configuration..." >&2
    cat "${BACKUP_DIR}/proxy.conf.orig" > "$REAL_PROXY_CONF"
    if [[ "$MAP_WRITTEN" -eq 1 ]]; then
      if [[ "$MAP_EXISTED" -eq 1 ]]; then
        cat "${BACKUP_DIR}/lucid-web-upgrade-map.conf.orig" > "$MAP_FILE"
      else
        rm -f "$MAP_FILE"
      fi
    fi
    exit 1
  fi

  systemctl reload nginx </dev/null || nginx -s reload </dev/null
  echo "==> Reloaded Nginx successfully."

elif [[ "$PROXY_TYPE" == "caddy" ]]; then
  require_cmd caddy

  STAGED_CONF="${TMP_DIR}/Caddyfile.patched"
  "$NODE_BIN" - "$REAL_PROXY_CONF" "$STAGED_CONF" "$DOMAIN" "$MOUNT_PATH" "$CONNECT_HOST" "$WEB_PORT" <<'NODE_PATCH_CADDY'
const fs = require('node:fs');

const [inPath, outPath, domain, mountPath, connectHost, webPort] = process.argv.slice(2);
const domainLower = domain.toLowerCase();
const original = fs.readFileSync(inPath, 'utf8');

function caddyHostMatches(label) {
  let s = label.trim().replace(/,$/, '');
  if (!s || s.startsWith('(')) return false;
  s = s.replace(/^https?:\/\//i, '');
  const slashIdx = s.indexOf('/');
  if (slashIdx !== -1) {
    const rest = s.slice(slashIdx);
    if (rest !== '/' && rest !== '/*') return false;
    s = s.slice(0, slashIdx);
  }
  if (s.startsWith('[')) {
    const end = s.indexOf(']');
    if (end !== -1) s = s.slice(1, end);
  } else {
    s = s.replace(/:\d+$/, '');
  }
  const lower = s.toLowerCase();
  if (lower === domainLower) return true;
  if (lower.startsWith('*.')) {
    const suffix = lower.slice(1);
    return domainLower.endsWith(suffix) && domainLower.length > suffix.length;
  }
  return false;
}

function findCaddySiteBlocks(text) {
  const blocks = [];
  let depth = 0;
  let headerStart = 0;
  let inQuote = null;
  let current = null;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuote) {
      if (ch === '\\' && inQuote === '"' && i + 1 < text.length) { i++; continue; }
      if (ch === inQuote) inQuote = null;
      continue;
    }
    if (ch === '"' || ch === '`') { inQuote = ch; continue; }
    if (ch === '#') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) {
        const header = text
          .slice(headerStart, i)
          .split(/\r?\n/)
          .map((l) => l.replace(/#.*$/, '').trim())
          .filter(Boolean)
          .join(' ');
        current = { header, openBrace: i, closeBrace: -1 };
      }
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth < 0) throw new Error('Unbalanced closing brace "}" in Caddyfile at offset ' + i);
      if (depth === 0) {
        if (current) {
          current.closeBrace = i;
          blocks.push(current);
          current = null;
        }
        headerStart = i + 1;
      }
    }
  }
  if (depth !== 0) throw new Error('Unclosed "{" block in Caddyfile');
  return blocks;
}

function isRedirectOnlyCaddy(body) {
  const lines = body
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*$/, '').trim())
    .filter(Boolean);
  return lines.length > 0 && lines.every((l) => /^redir\s+/i.test(l));
}

function buildManagedBlock(indent) {
  const i1 = indent;
  const i2 = indent + '    ';
  const i3 = indent + '        ';
  const upstream = `${connectHost}:${webPort}`;
  if (mountPath === '/') {
    return [
      `${i1}# BEGIN LUCID-WEB`,
      `${i1}# Managed by ops/deploy-lucid-web.sh — Lucid Web PWA at https://${domain}/`,
      `${i1}handle {`,
      `${i2}header Content-Security-Policy "frame-ancestors 'none'; base-uri 'none'; object-src 'none'"`,
      `${i2}header X-Lucid-Web "1"`,
      `${i2}reverse_proxy ${upstream} {`,
      `${i3}flush_interval -1`,
      `${i2}}`,
      `${i1}}`,
      `${i1}# END LUCID-WEB`,
    ].join('\n');
  }
  return [
    `${i1}# BEGIN LUCID-WEB`,
    `${i1}# Managed by ops/deploy-lucid-web.sh — Lucid Web PWA at https://${domain}${mountPath}/`,
    `${i1}redir ${mountPath} ${mountPath}/ 301`,
    `${i1}handle_path ${mountPath}/* {`,
    `${i2}header Content-Security-Policy "frame-ancestors 'none'; base-uri 'none'; object-src 'none'"`,
    `${i2}header X-Lucid-Web "1"`,
    `${i2}reverse_proxy ${upstream} {`,
    `${i3}flush_interval -1`,
    `${i2}}`,
    `${i1}}`,
    `${i1}@lucid_web_api path_regexp lucid_web_api ^/(api/[A-Za-z]+|ws|health|routes|rtc(?:/v1)?(?:/validate)?|media/[a-z0-9][a-z0-9.-]*/(?:rtc(?:/v1)?(?:/validate)?|health)|lucid-web/probe)$`,
    `${i1}handle @lucid_web_api {`,
    `${i2}header Content-Security-Policy "frame-ancestors 'none'; base-uri 'none'; object-src 'none'"`,
    `${i2}header X-Lucid-Web "1"`,
    `${i2}reverse_proxy ${upstream} {`,
    `${i3}flush_interval -1`,
    `${i2}}`,
    `${i1}}`,
    `${i1}# END LUCID-WEB`,
  ].join('\n');
}

const siteBlocks = findCaddySiteBlocks(original).filter((b) => {
  const labels = b.header.split(/[\s,]+/).filter(Boolean);
  return labels.some(caddyHostMatches);
});

let targets = siteBlocks.filter((b) => !isRedirectOnlyCaddy(original.slice(b.openBrace + 1, b.closeBrace)));
if (targets.length === 0) {
  console.error('Error: found no serving Caddy site block for domain "' + domain + '" in ' + inPath);
  process.exit(1);
}

targets.sort((a, b) => b.closeBrace - a.closeBrace);

let updated = original;
for (const site of targets) {
  const rawBody = updated.slice(site.openBrace + 1, site.closeBrace);
  const beginCount = (rawBody.match(/^[ \t]*# BEGIN LUCID-WEB[ \t]*$/gm) || []).length;
  const endCount = (rawBody.match(/^[ \t]*# END LUCID-WEB[ \t]*$/gm) || []).length;
  if (beginCount !== endCount) {
    throw new Error('Mismatched # BEGIN LUCID-WEB / # END LUCID-WEB markers in ' + inPath);
  }

  const lastNl = rawBody.lastIndexOf('\n');
  const closeIndent = lastNl !== -1 && /^[ \t]*$/.test(rawBody.slice(lastNl + 1))
    ? rawBody.slice(lastNl + 1)
    : '';

  const stripped = rawBody.replace(
    /^[ \t]*# BEGIN LUCID-WEB[ \t]*\r?\n[\s\S]*?^[ \t]*# END LUCID-WEB[ \t]*(?:\r?\n)?/gm,
    ''
  );

  const firstIndentedLine = stripped.split(/\r?\n/).find((l) => l.trim().length > 0 && !l.trim().startsWith('#'));
  const innerIndent = firstIndentedLine
    ? (firstIndentedLine.match(/^([ \t]*)/) || ['', ''])[1]
    : closeIndent + '    ';

  const managed = buildManagedBlock(innerIndent);
  // Insert before any catch-all `handle {` so subpath/API handlers match first
  const catchAllMatch = stripped.match(/^[ \t]*handle[ \t]*\{/m);
  let newBody;
  if (catchAllMatch && catchAllMatch.index !== undefined) {
    const before = stripped.slice(0, catchAllMatch.index).replace(/[ \t]*(\r?\n)+[ \t]*$/, '');
    const after = stripped.slice(catchAllMatch.index);
    const sep = before.trim().length > 0 ? '\n\n' : '\n';
    newBody = before + sep + managed + '\n\n' + after;
  } else {
    const trimmedBody = stripped.replace(/[ \t]*(\r?\n)+[ \t]*$/, '').replace(/[ \t]+$/, '');
    const sep = trimmedBody.trim().length > 0 ? '\n\n' : '\n';
    newBody = trimmedBody + sep + managed + '\n' + closeIndent;
  }

  updated = updated.slice(0, site.openBrace + 1) + newBody + updated.slice(site.closeBrace);
}

fs.writeFileSync(outPath, updated, 'utf8');
console.log('    Patched ' + targets.length + ' Caddy site block(s) in ' + inPath);
NODE_PATCH_CADDY

  cat "$STAGED_CONF" > "$REAL_PROXY_CONF"

  if ! caddy validate --config "$REAL_PROXY_CONF" --adapter caddyfile </dev/null; then
    echo "Error: caddy validate failed! Restoring previous configuration..." >&2
    cat "${BACKUP_DIR}/proxy.conf.orig" > "$REAL_PROXY_CONF"
    exit 1
  fi

  systemctl reload caddy </dev/null || caddy reload --config "$REAL_PROXY_CONF" --adapter caddyfile </dev/null
  echo "==> Reloaded Caddy successfully."
elif [[ "$PROXY_TYPE" == "lucid-site" ]]; then
  STAGED_SERVE=$(mktemp /tmp/lucid-site-serve.XXXXXX.mjs)
  trap 'rm -f "$STAGED_SERVE"' EXIT

  "$NODE_BIN" - "$STAGED_SERVE" "$MOUNT_PATH" "$CONNECT_HOST" "$WEB_PORT" <<'NODE_GEN_SITE_SERVE'
const fs = require('node:fs');
const [outPath, mountPath, rawHost, rawPort] = process.argv.slice(2);
const webHost = rawHost.replace(/^\[|\]$/g, '');
const webPort = Number(rawPort);

const source = `// Static server for the Lucid site + reverse proxy for Lucid Web PWA (${mountPath === '/' ? '/' : mountPath + '/'}).
// Managed by ops/deploy-lucid-web.sh — no external dependencies.
//
// Production: PORT=8080 HOST=0.0.0.0 SITE_CACHE=1 node serve.mjs (behind ArvanCloud)
import { createServer, request as httpRequest } from 'node:http'
import { connect as netConnect } from 'node:net'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const port = Number(process.env.PORT) || 4321
const host = process.env.HOST || '127.0.0.1'
const cache = process.env.SITE_CACHE === '1'
const webHost = process.env.LUCID_WEB_HOST || ${JSON.stringify(webHost)}
const webPort = Number(process.env.LUCID_WEB_PORT) || ${webPort}
const mountPath = ${JSON.stringify(mountPath)}

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}
const hidden = new Set(['serve.mjs', 'tools', 'README.md'])
const headers = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self' https://api.github.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
}
const hopByHop = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])
const apiPathRe =
  /^\\/(?:api\\/[A-Za-z]+|ws|health|routes|rtc(?:\\/v1)?(?:\\/validate)?|media\\/[a-z0-9][a-z0-9.-]{0,252}\\/(?:rtc(?:\\/v1)?(?:\\/validate)?|health)|lucid-web\\/probe)$/
const wsPathRe = /^\\/(?:ws|rtc(?:\\/v1)?|media\\/[a-z0-9][a-z0-9.-]{0,252}\\/rtc(?:\\/v1)?)$/

function cacheFor(ext) {
  if (!cache) return 'no-store'
  return ext === '.html' || ext === '.json' ? 'no-cache' : 'public, max-age=3600'
}

function resolveProxyTarget(rawUrl) {
  const url = new URL(rawUrl || '/', 'http://x')
  const p = url.pathname
  if (mountPath === '/') return { path: p + url.search }
  if (p === mountPath) return { redirect: mountPath + '/' + url.search }
  if (p.startsWith(mountPath + '/')) return { path: (p.slice(mountPath.length) || '/') + url.search }
  if (apiPathRe.test(p)) return { path: p + url.search }
  return null
}

function proxyHttp(req, res, targetPath) {
  const outHeaders = {}
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const name = req.rawHeaders[i].toLowerCase()
    if (hopByHop.has(name)) continue
    outHeaders[name] =
      outHeaders[name] === undefined ? req.rawHeaders[i + 1] : outHeaders[name] + ', ' + req.rawHeaders[i + 1]
  }
  const remoteIp = req.socket?.remoteAddress || ''
  if (remoteIp) {
    outHeaders['x-forwarded-for'] = outHeaders['x-forwarded-for']
      ? outHeaders['x-forwarded-for'] + ', ' + remoteIp
      : remoteIp
  }
  if (!outHeaders['x-forwarded-proto']) outHeaders['x-forwarded-proto'] = 'https'

  const out = httpRequest(
    {
      host: webHost,
      port: webPort,
      method: req.method,
      path: targetPath,
      headers: outHeaders,
    },
    (reply) => {
      const resHeaders = {}
      for (const [k, v] of Object.entries(reply.headers)) {
        if (hopByHop.has(k.toLowerCase()) || v === undefined) continue
        resHeaders[k] = v
      }
      resHeaders['X-Lucid-Web'] = '1'
      res.writeHead(reply.statusCode ?? 502, resHeaders)
      reply.pipe(res)
      reply.on('error', () => res.destroy())
    },
  )
  out.setTimeout(2 * 60 * 60 * 1000, () => out.destroy(new Error('Upstream timeout')))
  out.on('error', () => {
    if (res.headersSent) return res.destroy()
    res.writeHead(502, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Lucid-Web': '1',
    })
    res.end(JSON.stringify({ error: 'Lucid web gateway is temporarily unavailable.' }))
  })
  res.on('close', () => {
    if (!res.writableFinished) out.destroy()
  })
  req.pipe(out)
}

function proxyUpgrade(req, socket, head) {
  socket.on('error', () => socket.destroy())
  let targetPath
  try {
    const url = new URL(req.url || '/', 'http://x')
    if (req.headers.upgrade?.toLowerCase() === 'websocket' && wsPathRe.test(url.pathname)) {
      targetPath = url.pathname + url.search
    }
  } catch {}
  if (!targetPath) {
    socket.end('HTTP/1.1 404 Not Found\\r\\nConnection: close\\r\\n\\r\\n')
    return
  }

  const upstream = netConnect({ host: webHost, port: webPort })
  let connected = false
  upstream.on('error', () => {
    if (connected || socket.destroyed) socket.destroy()
    else socket.end('HTTP/1.1 502 Bad Gateway\\r\\nConnection: close\\r\\n\\r\\n')
    upstream.destroy()
  })
  socket.on('close', () => upstream.destroy())
  upstream.on('close', () => connected && socket.destroy())
  upstream.once('connect', () => {
    connected = true
    const lines = ['GET ' + targetPath + ' HTTP/1.1']
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      lines.push(req.rawHeaders[i] + ': ' + req.rawHeaders[i + 1])
    }
    upstream.write(lines.join('\\r\\n') + '\\r\\n\\r\\n')
    if (head?.length) upstream.write(head)
    socket.setNoDelay(true)
    upstream.setNoDelay(true)
    socket.setKeepAlive(true, 30000)
    upstream.setKeepAlive(true, 30000)
    socket.pipe(upstream)
    upstream.pipe(socket)
  })
}

const server = createServer(async (req, res) => {
  try {
    const target = resolveProxyTarget(req.url)
    if (target) {
      if (target.redirect) {
        res.writeHead(301, { Location: target.redirect, 'Cache-Control': 'no-cache' })
        return res.end()
      }
      return proxyHttp(req, res, target.path)
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD', ...headers })
      return res.end()
    }
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (path.endsWith('/')) path += 'index.html'
    const file = normalize(join(root, path))
    const first = path.split('/').filter(Boolean)[0]
    if (!file.startsWith(root) || file.includes(sep + '.') || hidden.has(first))
      throw Object.assign(new Error(), { code: 'ENOENT' })
    const info = await stat(file)
    if (!info.isFile()) throw Object.assign(new Error(), { code: 'ENOENT' })
    const ext = extname(file).toLowerCase()
    res.writeHead(200, {
      'Content-Type': types[ext] || 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': cacheFor(ext),
      'Last-Modified': info.mtime.toUTCString(),
      ...headers,
    })
    res.end(req.method === 'HEAD' ? undefined : await readFile(file))
  } catch (error) {
    const missing = error.code === 'ENOENT' || error instanceof URIError
    res.writeHead(missing ? 404 : 500, { 'Content-Type': 'text/plain; charset=utf-8', ...headers })
    res.end(missing ? 'Not found' : 'Server error')
  }
})

server.on('upgrade', proxyUpgrade)
server.on('clientError', (_err, socket) => socket.destroy())
server.listen(port, host, () => {
  console.log(\`Lucid site on http://\${host}:\${port}\${cache ? ' (cache headers on)' : ''} (web proxy -> \${webHost}:\${webPort})\`)
})
`;

fs.writeFileSync(outPath, source, 'utf8');
NODE_GEN_SITE_SERVE

  if ! "$NODE_BIN" --check "$STAGED_SERVE" </dev/null; then
    echo "Error: generated serve.mjs failed syntax check!" >&2
    exit 1
  fi

  cat "$STAGED_SERVE" > "$REAL_PROXY_CONF"
  chmod 0644 "$REAL_PROXY_CONF"

  SITE_PORT=$(systemctl show -p Environment lucid-site.service 2>/dev/null | grep -oE '(^|[[:space:]])PORT=[0-9]+' | head -n 1 | cut -d= -f2 || true)
  SITE_PORT="${SITE_PORT:-8080}"

  rollback_lucid_site() {
    echo "Error: lucid-site.service verification failed! Restoring previous serve.mjs..." >&2
    cat "${BACKUP_DIR}/proxy.conf.orig" > "$REAL_PROXY_CONF"
    chmod 0644 "$REAL_PROXY_CONF"
    systemctl restart lucid-site.service </dev/null || true
    exit 1
  }

  echo "==> Restarting lucid-site.service and verifying port ${SITE_PORT}..."
  if ! systemctl restart lucid-site.service </dev/null; then
    rollback_lucid_site
  fi

  if ! "$NODE_BIN" - "$SITE_PORT" "$MOUNT_PREFIX" "$INSTALLED_VER" <<'NODE_VERIFY_SITE'
const http = require('node:http');
const [rawPort, mountPrefix, expectedVer] = process.argv.slice(2);
const port = Number(rawPort);

function get(reqPath) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: reqPath, timeout: 4000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.on('error', reject);
  });
}

(async () => {
  let ok = false;
  for (let i = 0; i < 20; i++) {
    try {
      const home = await get('/');
      const ver = await get(mountPrefix + '/version.json');
      const man = await get(mountPrefix + '/manifest.webmanifest');
      if (
        home.status === 200 &&
        ver.status === 200 &&
        JSON.parse(ver.body).version === expectedVer &&
        man.status === 200 &&
        JSON.parse(man.body).display === 'standalone' &&
        !String(man.headers['content-security-policy'] || '').includes('unsafe-inline')
      ) {
        ok = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!ok) process.exit(1);
})();
NODE_VERIFY_SITE
  then
    rollback_lucid_site
  fi
  echo "==> Restarted lucid-site.service successfully (verified / and ${MOUNT_PREFIX}/version.json on port ${SITE_PORT})."
else
  echo "Error: unsupported proxy type '${PROXY_TYPE}'." >&2
  exit 1
fi

# ---------------------------------------------------------------------------
# 5. Trigger landing-page sync if installed (non-fatal)
# ---------------------------------------------------------------------------
if [[ -x /usr/local/bin/lucid-site-sync.sh ]]; then
  echo "==> Refreshing landing page via /usr/local/bin/lucid-site-sync.sh..."
  if ! /usr/local/bin/lucid-site-sync.sh </dev/null; then
    echo "Warning: /usr/local/bin/lucid-site-sync.sh exited non-zero; continuing." >&2
  fi
else
  echo "    Note: /usr/local/bin/lucid-site-sync.sh not found; skipping landing-page refresh."
fi

# ---------------------------------------------------------------------------
# 6. Final verification & summary
# ---------------------------------------------------------------------------
echo "==> Verifying local Lucid Web gateway (${LOCAL_BASE})..."
"$NODE_BIN" - "$CONNECT_HOST" "$WEB_PORT" "$INSTALLED_VER" <<'NODE_VERIFY'
const http = require('node:http');
const [rawHost, rawPort, expectedVer] = process.argv.slice(2);
const host = rawHost.replace(/^\[|\]$/g, '');
const port = Number(rawPort);
const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function fetchLocal(reqPath) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host, port, path: reqPath, timeout: 8000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, body: buf.toString('utf8'), buf });
      });
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.on('error', reject);
  });
}

(async () => {
  const ver = await fetchLocal('/version.json');
  if (ver.status !== 200 || JSON.parse(ver.body).version !== expectedVer) {
    throw new Error('/version.json check failed (HTTP ' + ver.status + ')');
  }
  console.log('    [OK] /version.json -> ' + expectedVer);

  const manifest = await fetchLocal('/manifest.webmanifest');
  if (manifest.status !== 200 || JSON.parse(manifest.body).display !== 'standalone') {
    throw new Error('/manifest.webmanifest check failed (HTTP ' + manifest.status + ')');
  }
  console.log('    [OK] /manifest.webmanifest -> standalone');

  const icon = await fetchLocal('/apple-touch-icon.png');
  if (icon.status !== 200 || icon.buf.length < 8 || !icon.buf.subarray(0, 8).equals(pngSig)) {
    throw new Error('/apple-touch-icon.png check failed (HTTP ' + icon.status + ')');
  }
  console.log('    [OK] /apple-touch-icon.png -> valid PNG (' + icon.buf.length + ' bytes)');

  try {
    const health = await fetchLocal('/health');
    if (health.status === 200) {
      console.log('    [OK] /health -> HTTP 200 ' + health.body.trim());
    } else {
      console.warn('    [WARN] /health returned HTTP ' + health.status + ' (core may be restarting)');
    }
  } catch (err) {
    console.warn('    [WARN] /health check failed: ' + err.message);
  }
})().catch((err) => {
  console.error('Error: local gateway verification failed: ' + err.message);
  process.exit(1);
});
NODE_VERIFY

echo "==> Checking public URLs (best-effort)..."
for pub_path in version.json manifest.webmanifest; do
  pub_url="https://${DOMAIN}${MOUNT_PREFIX}/${pub_path}"
  if curl -fsS --connect-timeout 10 --max-time 20 -H "Cache-Control: no-cache" "$pub_url" -o /dev/null </dev/null; then
    echo "    [OK] ${pub_url}"
  else
    echo "    [WARN] Could not verify ${pub_url} from this host (CDN cache or hairpin NAT may apply)." >&2
  fi
done

SVC_STATUS=$(systemctl is-active lucid-web.service 2>/dev/null || echo "unknown")
TIMER_STATUS=$(systemctl is-active lucid-web-sync.timer 2>/dev/null || echo "unknown")

echo ""
echo "==> Lucid Web PWA deployment complete!"
echo "    Public URL   : ${PUBLIC_URL}"
echo "    Version      : ${INSTALLED_VER}"
echo "    Service      : lucid-web.service (${SVC_STATUS})"
echo "    Auto-sync    : lucid-web-sync.timer (${TIMER_STATUS})"
echo "    Proxy config : ${REAL_PROXY_CONF} (${PROXY_TYPE})"
echo "    Backup dir   : ${BACKUP_DIR}"
