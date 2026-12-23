set -euo pipefail
stage=preflight
echo "LUCID_STEP preflight" >&2
trap 'echo "Failed at $stage" >&2' ERR
test "$(id -u)" = 0
test ! -e /etc/driftcall/media-endpoint
test -f /opt/driftcall/server/index.mjs
cmp /opt/driftcall/server/package-lock.json server/package-lock.json
if [ "${SKIP_PRIMARY_PIN:-0}" = 1 ] || [ -n "${TARGET_CORE_CERT_SHA256:-}" ]; then
  actual_fp=$(openssl x509 -in /etc/driftcall/tls.crt -noout -fingerprint -sha256 | sed 's/^.*=//' | tr '[:lower:]' '[:upper:]')
  test -n "$actual_fp"
  if [ -n "${TARGET_CORE_CERT_SHA256:-}" ]; then
    test "$actual_fp" = "$TARGET_CORE_CERT_SHA256"
  fi
else
  test "$(openssl x509 -in /etc/driftcall/tls.crt -noout -fingerprint -sha256)" = "$(openssl x509 -in core.crt -noout -fingerprint -sha256)"
fi
export PATH=/opt/driftcall/runtime/bin:$PATH
test -f server/package.json
node -e "JSON.parse(require('node:fs').readFileSync('server/package.json','utf8'))"
for file in server/*.mjs; do node --check "$file"; done
# node --check accepts broken .mts files, so strip the types instead.
node --no-warnings -e "const strip=require('node:module').stripTypeScriptTypes;for(const f of process.argv.slice(1))strip(require('node:fs').readFileSync(f,'utf8'))" server/*.mts
# Never replace newer modules with the older ones from an outdated panel.
have=$(sed -n 's/^ *"version": *"\([0-9][0-9.]*\)".*/\1/p' /opt/driftcall/server/package.json 2>/dev/null | head -n 1 || true)
ship=$(sed -n 's/^ *"version": *"\([0-9][0-9.]*\)".*/\1/p' server/package.json | head -n 1)
if [ -n "$have" ] && [ "$have" != "$ship" ] && [ "$(printf '%s\n%s\n' "$have" "$ship" | sort -V | tail -n 1)" = "$have" ]; then
  echo LUCID_ERROR newer >&2
  exit 1
fi
db=$(sed -n 's/^DB=//p' /etc/driftcall/service.env)
test -f "$db"
test "$(dirname "$db")" = /var/lib/driftcall
stage=backup
echo "LUCID_STEP backup" >&2
save=$(mktemp -d /var/backups/lucid-upgrade-XXXXXXXX)
cp -a /opt/driftcall/server "$save/"
rollback(){
  trap - ERR HUP INT TERM
  set +e
  systemctl stop driftcall || true
  echo "Failed at $stage" >&2
  cp -a "$save/server/." /opt/driftcall/server/
  systemctl start driftcall
  exit 1
}
trap rollback ERR HUP INT TERM
systemctl stop driftcall
cp -a "$(dirname "$db")" "$save/data"
node backup.mjs --db "$db" --dir "$save/checked" --keep 1
stage=upgrade
echo "LUCID_STEP upgrade" >&2
install -o root -g root -m 0644 server/*.mjs server/*.mts server/package.json /opt/driftcall/server/
# Replaced by entitlements.mts. The rollback copy still has it.
rm -f -- /opt/driftcall/server/entitlements.mjs
mkdir -p /etc/systemd/system/drift-media.service.d
printf '[Service]\nIPAccounting=yes\n' >/etc/systemd/system/drift-media.service.d/traffic.conf
systemctl daemon-reload
systemctl set-property drift-media.service IPAccounting=yes 2>/dev/null || true
systemctl start driftcall
stage=health
echo "LUCID_STEP health" >&2
port=$(sed -n 's/^PORT=//p' /etc/driftcall/service.env | tr -d '\r')
port=${port:-443}
if [ "${SKIP_PRIMARY_PIN:-0}" = 1 ] || [ -n "${TARGET_CORE_CERT_SHA256:-}" ]; then
  curl --noproxy '*' --retry 8 --retry-connrefused --retry-delay 1 --max-time 8 -fsS --cacert /etc/driftcall/tls.crt --resolve "$endpoint:$port:127.0.0.1" "https://$endpoint:$port/health" | grep -q '"ok"'
else
  curl --noproxy '*' --retry 8 --retry-connrefused --retry-delay 1 --max-time 8 -fsS --cacert core.crt --resolve "$core:$port:127.0.0.1" "https://$core:$port/routes" | grep -q '"signature"'
fi
trap - ERR HUP INT TERM
echo "Backup $save"
