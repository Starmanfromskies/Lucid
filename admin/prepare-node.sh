# New media hosts only. Preserve existing applications, firewall rules and global runtimes.
set -euo pipefail
umask 077
stage=preflight
step() { stage=$1; printf 'LUCID_STEP %s\n' "$stage" >&2; }
fail() { printf 'LUCID_ERROR %s\n' "$1" >&2; exit 1; }
trap 'echo "Failed at $stage" >&2' ERR
step preflight
[ "$(id -u)" = 0 ] || fail privilege
[ "$(uname -m)" = x86_64 ] || fail arch
[ -r /etc/os-release ] || fail os
. /etc/os-release
case "$ID" in ubuntu|debian) ;; *) fail os ;; esac
[ -d /run/systemd/system ] || fail systemd
[ "$(systemctl --version | awk 'NR==1 {print $2}')" -ge 249 ] || fail systemd
step prerequisites
tools=(flock curl tar sha256sum python3 xz openssl getent)
packages=(util-linux curl tar coreutils python3-minimal xz-utils openssl libc-bin)
missing=()
for i in "${!tools[@]}"; do
  if ! command -v "${tools[i]}" >/dev/null; then missing+=("${packages[i]}"); fi
done
if [ "${#missing[@]}" -ne 0 ]; then
  command -v apt-get >/dev/null || fail packages
  export LC_ALL=C DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1
  step packages
  apt-get update -qq || fail mirrors
  plan=$(apt-get --simulate --no-install-recommends --no-upgrade --no-remove install "${missing[@]}") || fail packages
  grep -q '^0 upgraded, .* 0 to remove' <<<"$plan" || fail packages
  apt-get -y --no-install-recommends --no-upgrade --no-remove install "${missing[@]}" || fail packages
fi
for tool in "${tools[@]}"; do command -v "$tool" >/dev/null || fail "missing-$tool"; done
exec 8>/run/lucid-media-install.lock
flock -n 8 || fail busy
base=/opt/lucid-media
units=/etc/systemd/system
services=(lucid-turn.service lucid-gateway.service lucid-livekit.service lucid-recover.service lucid-recover.timer)
[ ! -e "$base" ] && [ ! -L "$base" ] || fail existing
for unit in "${services[@]}"; do
  [ ! -e "$units/$unit" ] && [ ! -L "$units/$unit" ] || fail conflict
  [ "$(systemctl show "$unit" -p LoadState --value)" = not-found ] || fail conflict
done
step address
ip=$(getent ahostsv4 "$endpoint" | awk 'NR==1 {print $1}') || fail dns
[ -n "$ip" ] || fail dns
[ "$ip" != "$core" ] || fail samehost
step downloads
curl --proto '=https' --proto-redir '=https' --max-time 300 -fsSL --retry 2 -o node.tar.xz https://nodejs.org/dist/v24.20.0/node-v24.20.0-linux-x64.tar.xz
step livekit
curl --proto '=https' --proto-redir '=https' --max-time 300 -fsSL --retry 2 -o lk.tgz https://github.com/livekit/livekit/releases/download/v1.14.0/livekit_1.14.0_linux_amd64.tar.gz
step verification
echo '9e1e8fccab70d0b5c0c9a507e94d0935fa8aead7aeef9bb4140a1127a1af793b  lk.tgz' | sha256sum -c -
echo '2f2c0da162318f0de47665410c7c8c2ed3d36c8f3105de4bbc61176c70a7cbf2  node.tar.xz' | sha256sum -c -
step runtime
mkdir bundle
tar xzf lk.tgz livekit-server
install -m 0755 livekit-server bundle/livekit-server
tar xJf node.tar.xz
mv node-v24.20.0-linux-x64 bundle/runtime
export PATH="$PWD/bundle/runtime/bin:$PATH"
step dependencies
(cd server && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --cache "$work/npm-cache")
for file in server/*.mjs; do node --check "$file"; done
# node --check accepts broken .mts files, so strip the types instead.
node --no-warnings -e "const strip=require('node:module').stripTypeScriptTypes;for(const f of process.argv.slice(1))strip(require('node:fs').readFileSync(f,'utf8'))" server/*.mts
mv server bundle/server
chmod -R a+rX bundle/server bundle/runtime
install -m 0644 core.crt bundle/core.crt
ln -s /var/lib/lucid-media/updates bundle/updates
step ports
chosen=$(python3 ports.py "$sshport") || fail ports
read -r gateway signaling tcp udp <<<"$chosen"
turn=$(python3 ports.py --relay "$sshport" "$gateway" "$signaling" "$tcp" "$udp") || fail ports
echo "LUCID_PORTS $gateway $signaling $tcp $udp" >&2
step certificate
san="DNS:$endpoint"
if [ "$ip" = "$endpoint" ]; then san="IP:$ip"; fi
# Include the actual gateway URI in the public certificate already distributed by /routes.
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 3650 -keyout bundle/tls.key -out bundle/tls.crt -subj "/CN=$endpoint" -addext "subjectAltName=$san,URI:https://$endpoint:$gateway" -addext "extendedKeyUsage=serverAuth"
chmod 0644 bundle/tls.crt
key="DC$(openssl rand -hex 10)"
secret=$(openssl rand -hex 32)
cat >bundle/service.env <<EOF
PORT=$gateway
TURN_PORT=$turn
LK_PORT=$signaling
TLS_CERT=$base/tls.crt
CORE=$coreaddr
CORE_CERT=$base/core.crt
UPDATES=/var/lib/lucid-media/updates
CORE_FALLBACKS_FILE=/var/lib/lucid-media/core-fallbacks.json
TRAFFIC_STATE_FILE=/var/lib/lucid-media/traffic-state.json
LK_KEY=$key
LK_SECRET=$secret
EOF
printf '%s\n' "$endpoint" >bundle/media-endpoint
printf '%s\n' "$chosen" >bundle/ports
cat >bundle/livekit.yaml <<EOF
port: $signaling
bind_addresses:
  - "127.0.0.1"
rtc:
  node_ip: "$ip"
  use_external_ip: false
  udp_port: $udp
  tcp_port: $tcp
keys:
  $key: $secret
logging:
  level: warn
EOF
chmod 0600 bundle/tls.key bundle/service.env bundle/livekit.yaml
stage_turn bundle/service.env bundle/runtime/bin/node
install -m 0755 lucid-turn bundle/lucid-turn
install -m 0600 turn.env bundle/turn.env
step units
cat >lucid-gateway.service <<EOF
[Unit]
Description=Lucid media gateway
After=network-online.target lucid-livekit.service
Wants=lucid-livekit.service
StartLimitIntervalSec=0
[Service]
DynamicUser=yes
StateDirectory=lucid-media lucid-media/updates
WorkingDirectory=$base/server
LoadCredential=tls.key:$base/tls.key
Environment=TLS_KEY=%d/tls.key
EnvironmentFile=$base/service.env
ExecStart=$base/runtime/bin/node node.mjs
IPAccounting=yes
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
EOF
cat >lucid-livekit.service <<EOF
[Unit]
Description=Lucid LiveKit
After=network-online.target
StartLimitIntervalSec=0
[Service]
DynamicUser=yes
WorkingDirectory=$base
LoadCredential=livekit.yaml:$base/livekit.yaml
ExecStart=$base/livekit-server --config %d/livekit.yaml
IPAccounting=yes
LimitNOFILE=65536
EOF
for svc in lucid-gateway.service lucid-livekit.service; do
cat >>"$svc" <<'EOF'
Restart=always
RestartSec=5
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
NoNewPrivileges=true
[Install]
WantedBy=multi-user.target
EOF
done
cat >lucid-recover.service <<'EOF'
[Unit]
Description=Restore stopped Lucid media services
[Service]
Type=oneshot
ExecStart=/usr/bin/systemctl --no-block start lucid-livekit.service lucid-gateway.service lucid-turn.service
EOF
cat >lucid-recover.timer <<'EOF'
[Unit]
Description=Check Lucid media services every minute
[Timer]
OnBootSec=60
OnUnitActiveSec=60
AccuracySec=5
[Install]
WantedBy=timers.target
EOF
step activation
# Publish only after validation. If startup fails, roll back only files created by this run.
created=()
activated=0
rollback_node(){
  code=$?
  trap - EXIT
  if [ "$code" -ne 0 ]; then
    set +e
    if [ "$activated" -eq 1 ]; then
      systemctl disable --now lucid-turn.service lucid-recover.timer lucid-gateway.service lucid-livekit.service
    fi
    for target in "${created[@]}"; do unlink "$target"; done
    systemctl daemon-reload
    mv -T "$base" "$base.failed.$(date +%s).$$"
    echo 'LUCID_STEP rollback' >&2
  fi
  exit "$code"
}
mkdir -m 0755 "$base" || fail existing
trap rollback_node EXIT
cp -a bundle/. "$base/"
chmod 0755 "$base"
for unit in "${services[@]}"; do
  (set -o noclobber; cat "$unit" >"$units/$unit")
  created+=("$units/$unit")
  chmod 0644 "$units/$unit"
done
systemctl daemon-reload
activated=1
systemctl enable --now lucid-turn.service lucid-livekit.service lucid-gateway.service lucid-recover.timer
step health
healthy=0
for attempt in {1..15}; do
  if systemctl is-active --quiet lucid-turn && systemctl is-active --quiet lucid-livekit && systemctl is-active --quiet lucid-gateway &&
    systemctl is-active --quiet lucid-recover.timer &&
    curl --noproxy '*' -sS --max-time 2 --cacert "$base/tls.crt" --connect-to "$endpoint:$gateway:127.0.0.1:$gateway" "https://$endpoint:$gateway/health" | grep -q '"ok"' &&
    python3 -c 'import socket,sys; socket.create_connection(("127.0.0.1",int(sys.argv[1])),1).close()' "$signaling"; then
    healthy=1
    break
  fi
  sleep 1
done
if [ "$healthy" != 1 ]; then
  systemctl is-active --quiet lucid-livekit || fail mediastart
  systemctl is-active --quiet lucid-gateway || fail gatewaystart
  systemctl is-active --quiet lucid-recover.timer || fail timerstart
  fail startup
fi
step recovery
trap - EXIT
