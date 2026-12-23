# Upgrade only Admin-managed nodes. Keep the existing LiveKit process and keys.
set -euo pipefail
stage=preflight
trap 'echo "Failed at $stage" >&2' ERR
echo LUCID_STEP preflight >&2
test "$(id -u)" = 0
test "$(uname -m)" = x86_64
exec 8>/run/lucid-media-install.lock
flock -n 8
base=/opt/lucid-media
unit=/etc/systemd/system/lucid-turn.service
test "$(cat "$base/media-endpoint")" = "$endpoint"
grep -Fxq "CORE=$coreaddr" "$base/service.env"
cmp "$base/core.crt" core.crt
cmp "$base/server/package-lock.json" server/package-lock.json
test -f server/package.json
"$base/runtime/bin/node" -e "JSON.parse(require('node:fs').readFileSync('server/package.json','utf8'))"
for file in server/*.mjs; do "$base/runtime/bin/node" --check "$file"; done
# node --check accepts broken .mts files, so strip the types instead.
"$base/runtime/bin/node" --no-warnings -e "const strip=require('node:module').stripTypeScriptTypes;for(const f of process.argv.slice(1))strip(require('node:fs').readFileSync(f,'utf8'))" server/*.mts
# Never replace newer modules with the older ones from an outdated panel.
have=$(sed -n 's/^ *"version": *"\([0-9][0-9.]*\)".*/\1/p' "$base/server/package.json" 2>/dev/null | head -n 1 || true)
ship=$(sed -n 's/^ *"version": *"\([0-9][0-9.]*\)".*/\1/p' server/package.json | head -n 1)
if [ -n "$have" ] && [ "$have" != "$ship" ] && [ "$(printf '%s\n%s\n' "$have" "$ship" | sort -V | tail -n 1)" = "$have" ]; then
  echo LUCID_ERROR newer >&2
  exit 1
fi
read -r gateway signaling tcp udp < "$base/ports"
ip=$(getent ahostsv4 "$endpoint" | awk 'NR==1 {print $1}')
test -n "$ip"
turn=$(sed -n 's/^TURN_PORT=//p' "$base/service.env")
prior=0
if [ -z "$turn" ]; then
  test ! -e "$unit" && test ! -L "$unit" || exit 1
  test "$(systemctl show lucid-turn.service -p LoadState --value)" = not-found
  test ! -e "$base/lucid-turn"
  test ! -e "$base/turn.env"
  turn=$(python3 ports.py --relay "$sshport" "$gateway" "$signaling" "$tcp" "$udp")
else
  test -f "$unit"
  grep -Fxq "ExecStart=$base/lucid-turn" "$unit"
  prior=1
fi
stage_turn "$base/service.env" "$base/runtime/bin/node"
stage=backup
echo LUCID_STEP backup >&2
save=$(mktemp -d /var/backups/lucid-relay-XXXXXXXX)
gwunit=/etc/systemd/system/lucid-gateway.service
cp -a "$base/server" "$base/service.env" "$save/"
if [ -f "$gwunit" ]; then cp -a "$gwunit" "$save/"; fi
if [ "$prior" = 1 ]; then cp -a "$unit" "$base/lucid-turn" "$base/turn.env" "$save/"; fi
rollback(){
  trap - ERR HUP INT TERM
  set +e
  echo "Failed at $stage" >&2
  systemctl stop lucid-turn.service
  cp -a "$save/server/." "$base/server/"
  cp -a "$save/service.env" "$base/"
  if [ -f "$save/lucid-gateway.service" ]; then cp -a "$save/lucid-gateway.service" "$gwunit"; fi
  if [ "$prior" = 1 ]; then
    cp -a "$save/lucid-turn" "$save/turn.env" "$base/"
    cp -a "$save/lucid-turn.service" "$unit"
  else
    systemctl disable lucid-turn.service
    rm -f -- "$unit" "$base/lucid-turn" "$base/turn.env" "$base/server/relay.mjs"
  fi
  systemctl daemon-reload
  if [ "$prior" = 1 ]; then systemctl start lucid-turn.service; fi
  systemctl restart lucid-gateway.service
  exit 1
}
trap rollback ERR HUP INT TERM
stage=upgrade
echo LUCID_STEP upgrade >&2
install -m 0644 server/*.mjs server/*.mts server/package.json "$base/server/"
# Replaced by entitlements.mts. The rollback copy still has it.
rm -f -- "$base/server/entitlements.mjs"
install -m 0755 lucid-turn "$base/lucid-turn"
install -m 0600 turn.env "$base/turn.env"
install -m 0644 lucid-turn.service "$unit"
if [ -f "$gwunit" ] && grep -Fxq 'DynamicUser=yes' "$gwunit" && ! grep -Fq 'StateDirectory=' "$gwunit"; then
  sed -i '/^DynamicUser=yes$/a StateDirectory=lucid-media lucid-media/updates' "$gwunit"
  if grep -Fxq "UPDATES=$base/updates" "$base/service.env"; then
    sed -i "s|^UPDATES=$base/updates$|UPDATES=/var/lib/lucid-media/updates|" "$base/service.env"
  fi
  if ! grep -Eq '^CORE_FALLBACKS_FILE=' "$base/service.env"; then
    printf '\nCORE_FALLBACKS_FILE=/var/lib/lucid-media/core-fallbacks.json\n' >>"$base/service.env"
  fi
fi
if ! grep -Eq '^TRAFFIC_STATE_FILE=' "$base/service.env"; then
  printf '\nTRAFFIC_STATE_FILE=/var/lib/lucid-media/traffic-state.json\n' >>"$base/service.env"
fi
if [ -f "$gwunit" ] && ! grep -Fq 'IPAccounting=' "$gwunit"; then
  sed -i '/^\[Service\]$/a IPAccounting=yes' "$gwunit"
fi
mkdir -p /etc/systemd/system/lucid-livekit.service.d
printf '[Service]\nIPAccounting=yes\n' >/etc/systemd/system/lucid-livekit.service.d/traffic.conf
if [ "$prior" = 0 ]; then
  printf '\nTURN_PORT=%s\n' "$turn" >>"$base/service.env"
  recover=/etc/systemd/system/lucid-recover.service
  if [ -f "$recover" ] && ! grep -Fq 'lucid-turn.service' "$recover"; then
    sed -i 's/lucid-gateway\.service$/lucid-gateway.service lucid-turn.service/' "$recover"
  fi
fi
systemctl daemon-reload
systemctl set-property lucid-livekit.service IPAccounting=yes 2>/dev/null || true
systemctl enable lucid-turn.service
systemctl restart lucid-turn.service
systemctl restart lucid-gateway.service
if [ -d "$base/updates" ] && [ ! -L "$base/updates" ] && [ -d /var/lib/lucid-media/updates ]; then
  cp -an "$base/updates/." /var/lib/lucid-media/updates/ 2>/dev/null || true
fi
stage=health
echo LUCID_STEP health >&2
ok=0
for attempt in {1..20}; do
  if systemctl is-active --quiet lucid-turn.service &&
     curl --noproxy '*' -fsS --max-time 2 --cacert "$base/tls.crt" --connect-to "$endpoint:$gateway:127.0.0.1:$gateway" "https://$endpoint:$gateway/health" 2>/dev/null | grep -q '"turn":true'; then ok=1;break;fi
  sleep 1
done
test "$ok" = 1
trap - ERR HUP INT TERM
echo "Backup $save"
echo "LUCID_RELAY_OK $turn"
