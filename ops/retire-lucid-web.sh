#!/usr/bin/env bash
# Takes the retired web version offline on a website host and keeps lucidapp.ir running.
# Nothing is erased: the old site server is copied to /var/backups and /opt/lucid-web stays in place.
#
#   ssh root@<website host> "curl -fsSL https://raw.githubusercontent.com/Starmanfromskies/Lucid/main/ops/retire-lucid-web.sh | bash -s -- --check"  only reports
#   ssh root@<website host> "curl -fsSL https://raw.githubusercontent.com/Starmanfromskies/Lucid/main/ops/retire-lucid-web.sh | bash"                changes the host
set -euo pipefail

SITE_DIR="${SITE_DIR:-/opt/lucid-site}"
SOURCE="${LUCID_SITE_SERVER:-https://raw.githubusercontent.com/Starmanfromskies/Lucid/main/ops/lucidapp-site/serve.mjs}"
SERVE="${SITE_DIR}/serve.mjs"
WEB_UNITS=(lucid-web-sync.timer lucid-web-sync.service lucid-web.service)

[[ "$(id -u)" -eq 0 ]] || { echo "Run this as root." >&2; exit 1; }
[[ -f "$SERVE" ]] || { echo "No ${SERVE} on this host." >&2; exit 1; }

PORT=$(systemctl show -p Environment --value lucid-site.service | grep -oE '(^| )PORT=[0-9]+' | cut -d= -f2 || true)
PORT="${PORT:-8080}"
NODE=/opt/driftcall/runtime/bin/node
[[ -x "$NODE" ]] || NODE=$(command -v node)

status() { curl -s -o /dev/null -m 10 -w '%{http_code}' "http://127.0.0.1:${PORT}$1" || true; }
report() {
  local unit
  for unit in lucid-site.service "${WEB_UNITS[@]}"; do
    printf '%-24s %s\n' "$unit" "$(systemctl is-active "$unit" 2>/dev/null || true)"
  done
  echo "website / ................ $(status /)"
  echo "web version /app/ ........ $(status /app/)  (410 = retired)"
  echo "open web app sockets ..... $(ss -Htn state established '( sport = :4380 )' | wc -l)"
}

report
[[ "${1:-}" == "--check" ]] && exit 0

STAGED=$(mktemp --suffix=.mjs)
trap 'rm -f "$STAGED"' EXIT
curl -fsSL --connect-timeout 15 --max-time 45 "$SOURCE" -o "$STAGED"
grep -q 'retiredPage' "$STAGED" || { echo "Unexpected content from ${SOURCE}." >&2; exit 1; }
"$NODE" --check "$STAGED"

BACKUP="/var/backups/lucid-web-retired-$(date -u +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP"
cp -p "$SERVE" "$BACKUP/serve.mjs"

cat "$STAGED" > "$SERVE"
systemctl restart lucid-site.service || true
for _ in $(seq 1 20); do
  [[ "$(status /)" == 200 ]] && break
  sleep 0.5
done
if [[ "$(status /)" != 200 || "$(status /app/)" != 410 || "$(status /releases.json)" != 200 ]]; then
  echo "The website did not answer as expected. Restoring the previous server." >&2
  cat "$BACKUP/serve.mjs" > "$SERVE"
  systemctl restart lucid-site.service
  exit 1
fi

for unit in "${WEB_UNITS[@]}"; do
  systemctl disable --now "$unit" 2>/dev/null || true
done
echo
report
echo
echo "Done. To go back: cp ${BACKUP}/serve.mjs ${SERVE} && systemctl restart lucid-site && systemctl enable --now lucid-web.service lucid-web-sync.timer"
