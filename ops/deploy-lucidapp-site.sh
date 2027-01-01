#!/usr/bin/env bash
set -euo pipefail

REPO="${LUCID_REPO:-Starmanfromskies/Lucid}"
BRANCH="${LUCID_BRANCH:-main}"
RAW_BASE="https://raw.githubusercontent.com/${REPO}/${BRANCH}/ops/lucidapp-site"
SITE_DIR="${SITE_DIR:-}"

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  echo "Error: run this script as root (e.g. via ssh root@91.240.95.70 'bash -s')." >&2
  exit 1
fi

is_valid_site_dir() {
  local dir="$1"
  [[ -n "$dir" && -d "$dir" && -f "$dir/index.html" && -d "$dir/assets" ]]
}

detect_site_dir() {
  if [[ -n "$SITE_DIR" ]]; then
    if is_valid_site_dir "$SITE_DIR"; then
      printf '%s\n' "$SITE_DIR"
      return 0
    fi
    echo "Error: provided SITE_DIR '$SITE_DIR' does not contain index.html and assets/." >&2
    return 1
  fi

  local conf root_dir
  # 1. Inspect Nginx configs referencing lucidapp.ir
  for conf in /etc/nginx/sites-enabled/* /etc/nginx/conf.d/* /etc/nginx/nginx.conf; do
    [[ -f "$conf" ]] || continue
    if grep -q "lucidapp\.ir" "$conf" 2>/dev/null; then
      root_dir=$(awk '
        /server_name[^;]*lucidapp\.ir/ { in_block = 1 }
        in_block && /^[[:space:]]*root[[:space:]]+/ {
          gsub(/^[[:space:]]*root[[:space:]]+/, "")
          gsub(/;.*$/, "")
          gsub(/[[:space:]]+$/, "")
          print
          exit
        }
      ' "$conf")
      if [[ -z "$root_dir" ]]; then
        root_dir=$(awk '
          /^[[:space:]]*root[[:space:]]+/ {
            gsub(/^[[:space:]]*root[[:space:]]+/, "")
            gsub(/;.*$/, "")
            gsub(/[[:space:]]+$/, "")
            print
            exit
          }
        ' "$conf")
      fi
      if is_valid_site_dir "$root_dir"; then
        printf '%s\n' "$root_dir"
        return 0
      fi
    fi
  done

  # 2. Inspect Caddy configs referencing lucidapp.ir
  for conf in /etc/caddy/Caddyfile /etc/caddy/*.caddy; do
    [[ -f "$conf" ]] || continue
    if grep -q "lucidapp\.ir" "$conf" 2>/dev/null; then
      root_dir=$(awk '
        /lucidapp\.ir/ { in_block = 1 }
        in_block && /^[[:space:]]*root[[:space:]]+/ {
          sub(/^[[:space:]]*root[[:space:]]+(\*[[:space:]]+)?/, "")
          sub(/[[:space:]].*$/, "")
          print
          exit
        }
      ' "$conf")
      if is_valid_site_dir "$root_dir"; then
        printf '%s\n' "$root_dir"
        return 0
      fi
    fi
  done

  # 3. Fallback search for lucidapp.ir's unique font + assets layout
  local found
  for base in /var/www /srv /opt /home /root; do
    [[ -d "$base" ]] || continue
    found=$(find "$base" -maxdepth 5 -type f -path '*/fonts/vazirmatn-arabic.woff2' 2>/dev/null | head -n 1 || true)
    if [[ -n "$found" ]]; then
      root_dir=$(dirname "$(dirname "$found")")
      if is_valid_site_dir "$root_dir"; then
        printf '%s\n' "$root_dir"
        return 0
      fi
    fi
  done

  for base in /var/www /srv /opt /home /root; do
    [[ -d "$base" ]] || continue
    found=$(find "$base" -maxdepth 5 -type f -path '*/assets/site.js' 2>/dev/null | head -n 1 || true)
    if [[ -n "$found" ]]; then
      root_dir=$(dirname "$(dirname "$found")")
      if [[ -f "$root_dir/assets/mark.svg" ]] && is_valid_site_dir "$root_dir"; then
        printf '%s\n' "$root_dir"
        return 0
      fi
    fi
  done

  return 1
}

SITE_DIR=$(detect_site_dir) || {
  echo "Error: could not automatically locate lucidapp.ir web root." >&2
  echo "Re-run with: SITE_DIR=/path/to/lucidapp bash -s" >&2
  exit 1
}

echo "==> Found lucidapp.ir web root: ${SITE_DIR}"

OWNER_GROUP=$(stat -c '%u:%g' "${SITE_DIR}/index.html" 2>/dev/null || echo "0:0")
BACKUP_DIR="/var/backups/lucidapp-site-$(date -u +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"
for rel in index.html signup.html assets/site.js assets/signup.js assets/password-proof.js releases.json; do
  if [[ -f "${SITE_DIR}/${rel}" ]]; then
    mkdir -p "${BACKUP_DIR}/$(dirname "$rel")"
    cp -a "${SITE_DIR}/${rel}" "${BACKUP_DIR}/${rel}"
  fi
done
echo "==> Backed up previous files to: ${BACKUP_DIR}"

mkdir -p /var/lib/lucid-site-sync
cat > /etc/lucid-site-sync.env <<EOF
REPO="${REPO}"
BRANCH="${BRANCH}"
RAW_BASE="${RAW_BASE}"
SITE_DIR="${SITE_DIR}"
OWNER_GROUP="${OWNER_GROUP}"
EOF
chmod 644 /etc/lucid-site-sync.env

cat > /usr/local/bin/lucid-site-sync.sh <<'SYNC_SCRIPT'
#!/usr/bin/env bash
set -euo pipefail

# shellcheck disable=SC1091
source /etc/lucid-site-sync.env

STATE_DIR="/var/lib/lucid-site-sync"
ETAG_FILE="${STATE_DIR}/releases.etag"
TMP_DIR=$(mktemp -d)
trap 'rm -rf "$TMP_DIR"' EXIT

mkdir -p "$STATE_DIR"

pick_node() {
  if [[ -x /opt/driftcall/runtime/bin/node ]]; then
    echo "/opt/driftcall/runtime/bin/node"
  elif command -v node >/dev/null 2>&1; then
    command -v node
  else
    echo ""
  fi
}

install_atomic() {
  local src="$1"
  local dst="$2"
  mkdir -p "$(dirname "$dst")"
  if [[ -f "$dst" ]] && cmp -s "$src" "$dst"; then
    return 1
  fi
  local stage="${dst}.tmp.$$"
  cp "$src" "$stage"
  chmod 0644 "$stage"
  chown "${OWNER_GROUP}" "$stage" 2>/dev/null || true
  mv -f "$stage" "$dst"
  return 0
}

sync_static_file() {
  local rel="$1"
  local marker="$2"
  local url="${RAW_BASE}/${rel}"
  local out="${TMP_DIR}/$(basename "$rel")"

  if ! curl -fsSL --connect-timeout 15 --max-time 45 \
    -H "Cache-Control: no-cache" \
    "$url" -o "$out"; then
    echo "Warning: failed to download ${url}" >&2
    return 1
  fi

  if [[ ! -s "$out" ]] || ! grep -q "$marker" "$out"; then
    echo "Warning: unexpected content from ${url}; keeping existing ${rel}" >&2
    return 1
  fi

  if install_atomic "$out" "${SITE_DIR}/${rel}"; then
    echo "Updated ${SITE_DIR}/${rel}"
  else
    echo "Unchanged ${SITE_DIR}/${rel}"
  fi
}

sync_releases() {
  local api_url="https://api.github.com/repos/${REPO}/releases?per_page=100"
  local headers="${TMP_DIR}/headers.txt"
  local raw="${TMP_DIR}/raw-releases.json"
  local formatted="${TMP_DIR}/releases.json"
  local curl_args=(
    -sS
    --connect-timeout 15
    --max-time 45
    -D "$headers"
    -o "$raw"
    -w '%{http_code}'
    -H "Accept: application/vnd.github+json"
    -H "User-Agent: lucid-site-sync"
  )

  if [[ -n "${GITHUB_TOKEN:-}" ]]; then
    curl_args+=(-H "Authorization: Bearer ${GITHUB_TOKEN}")
  fi
  if [[ -f "$ETAG_FILE" && -f "${SITE_DIR}/releases.json" ]]; then
    local etag
    etag=$(cat "$ETAG_FILE" 2>/dev/null || true)
    if [[ -n "$etag" ]]; then
      curl_args+=(-H "If-None-Match: ${etag}")
    fi
  fi

  local code
  code=$(curl "${curl_args[@]}" "$api_url") || {
    echo "Warning: GitHub releases request failed" >&2
    return 1
  }

  if [[ "$code" == "304" ]]; then
    echo "Unchanged ${SITE_DIR}/releases.json (304 Not Modified)"
    return 0
  fi

  if [[ "$code" != "200" ]]; then
    echo "Warning: GitHub releases returned HTTP ${code}; keeping existing releases.json" >&2
    return 1
  fi

  local node_bin
  node_bin=$(pick_node)
  if [[ -n "$node_bin" ]]; then
    "$node_bin" - "$raw" "$formatted" "$REPO" <<'NODE_JS'
const fs = require('node:fs')
const [rawPath, outPath, repo] = process.argv.slice(2)
const raw = JSON.parse(fs.readFileSync(rawPath, 'utf8'))
if (!Array.isArray(raw) || raw.length === 0) {
  throw new Error('Empty or invalid releases array')
}
const parseVer = (tag) => {
  const m = String(tag || '').match(/(\d+)\.(\d+)\.(\d+)/)
  return m ? [+m[1], +m[2], +m[3]] : [0, 0, 0]
}
const cmpVer = (a, b) => {
  const va = parseVer(a.tag_name)
  const vb = parseVer(b.tag_name)
  for (let i = 0; i < 3; i++) {
    if (va[i] !== vb[i]) return vb[i] - va[i]
  }
  return Date.parse(b.published_at || 0) - Date.parse(a.published_at || 0)
}
const releases = raw
  .filter((r) => r && !r.draft)
  .sort(cmpVer)
  .map((r) => ({
    tag_name: r.tag_name || '',
    name: r.name || r.tag_name || '',
    html_url: r.html_url || '',
    published_at: r.published_at || '',
    prerelease: Boolean(r.prerelease),
    assets: (Array.isArray(r.assets) ? r.assets : []).map((a) => ({
      name: a.name || '',
      size: Number(a.size || 0),
      browser_download_url: a.browser_download_url || '',
    })),
  }))
const payload = {
  repo,
  fetched_at: new Date().toISOString(),
  releases,
}
fs.writeFileSync(outPath, JSON.stringify(payload, null, 1) + '\n', 'utf8')
NODE_JS
  elif command -v python3 >/dev/null 2>&1; then
    python3 - "$raw" "$formatted" "$REPO" <<'PY_CODE'
import datetime, json, re, sys
raw_path, out_path, repo = sys.argv[1:4]
with open(raw_path, 'r', encoding='utf-8') as f:
    raw = json.load(f)
if not isinstance(raw, list) or not raw:
    raise SystemExit('Empty or invalid releases array')
def ver_key(r):
    m = re.search(r'(\d+)\.(\d+)\.(\d+)', str(r.get('tag_name', '')))
    v = tuple(int(x) for x in m.groups()) if m else (0, 0, 0)
    return (v, str(r.get('published_at', '')))
releases = []
for r in sorted((x for x in raw if isinstance(x, dict) and not x.get('draft')), key=ver_key, reverse=True):
    releases.append({
        'tag_name': r.get('tag_name') or '',
        'name': r.get('name') or r.get('tag_name') or '',
        'html_url': r.get('html_url') or '',
        'published_at': r.get('published_at') or '',
        'prerelease': bool(r.get('prerelease')),
        'assets': [
            {
                'name': a.get('name') or '',
                'size': int(a.get('size') or 0),
                'browser_download_url': a.get('browser_download_url') or '',
            }
            for a in (r.get('assets') or [])
            if isinstance(a, dict)
        ],
    })
payload = {
    'repo': repo,
    'fetched_at': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z'),
    'releases': releases,
}
with open(out_path, 'w', encoding='utf-8') as f:
    json.dump(payload, f, indent=1)
    f.write('\n')
PY_CODE
  else
    echo "Error: neither node nor python3 found to build releases.json" >&2
    return 1
  fi

  local new_etag
  new_etag=$(awk 'BEGIN{IGNORECASE=1} /^etag:/ { sub(/^[^:]*:[[:space:]]*/, ""); sub(/\r?$/, ""); print; exit }' "$headers")
  if [[ -n "$new_etag" ]]; then
    printf '%s\n' "$new_etag" > "$ETAG_FILE"
  fi

  if install_atomic "$formatted" "${SITE_DIR}/releases.json"; then
    echo "Updated ${SITE_DIR}/releases.json"
  else
    echo "Unchanged ${SITE_DIR}/releases.json"
  fi
}

rc=0
sync_static_file "index.html" "data-i18n=" || rc=1
sync_static_file "assets/site.js" "Starmanfromskies/Lucid" || rc=1
sync_static_file "signup.html" "data-i18n=" || rc=1
sync_static_file "assets/signup.js" "lucid://signin" || rc=1
sync_static_file "assets/password-proof.js" "lucid-password-v1" || rc=1
sync_static_file "robots.txt" "Sitemap:" || rc=1
sync_static_file "sitemap.xml" "<urlset" || rc=1
sync_static_file "assets/og.png" "PNG" || rc=1
sync_static_file "assets/icon-180.png" "PNG" || rc=1
sync_releases || rc=1
exit "$rc"
SYNC_SCRIPT

chmod 0755 /usr/local/bin/lucid-site-sync.sh

cat > /etc/systemd/system/lucid-site-sync.service <<'EOF'
[Unit]
Description=Sync lucidapp.ir pages and Windows/Linux releases from GitHub
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/bin/lucid-site-sync.sh
EOF

cat > /etc/systemd/system/lucid-site-sync.timer <<'EOF'
[Unit]
Description=Refresh lucidapp.ir site and release links every 5 minutes

[Timer]
OnBootSec=1min
OnUnitActiveSec=5min
RandomizedDelaySec=20s
Persistent=true

[Install]
WantedBy=timers.target
EOF

# Force a fresh initial sync regardless of any earlier ETag
rm -f /var/lib/lucid-site-sync/releases.etag

echo "==> Running initial sync now..."
/usr/local/bin/lucid-site-sync.sh

systemctl daemon-reload
systemctl enable --now lucid-site-sync.timer

echo "==> Sync summary:"
echo "    Web root : ${SITE_DIR}"
echo "    Timer    : $(systemctl is-active lucid-site-sync.timer)"
if [[ -f "${SITE_DIR}/releases.json" ]]; then
  grep -m 1 '"tag_name"' "${SITE_DIR}/releases.json" | sed 's/^[[:space:]]*/    Latest   : /' || true
fi
echo "==> Done! https://lucidapp.ir/ is updated and will auto-sync every 5 minutes."
