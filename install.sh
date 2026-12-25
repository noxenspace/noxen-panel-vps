#!/usr/bin/env bash
# NOXEN config panel - installs it as a service and prints the links + password.
#
#   bash /root/noxen/install.sh --domain vpn.example.com
# or, without a local copy:
#   bash <(curl -fsSL https://raw.githubusercontent.com/YOU/REPO/main/install.sh) --repo https://github.com/YOU/REPO
#
# Options:
#   --domain vpn.example.com   your domain (its A record must point to this server). Used in the printed link and in the configs.
#   --tls                      with --domain: get a real Let's Encrypt certificate and serve it on the panel port for ALL protocols
#                              (needs the domain's A record to point here and port 80 free while it is issued; renews itself).
#   --email you@example.com    optional e-mail for certificate expiry notices
#   --join 'nx1.…'             install this server as an EXTRA LOCATION of your main server (paste the JOIN value from the main panel's Locations tab).
#                              Works on small servers (256-512 MB). Add --domain/--tls for a real certificate on the location too.
#   --no-tune                  do not touch network settings at all
#   --countries DE,US          free extra countries (warp-plus / Psiphon), downloaded and kept running by the panel
#   --bbr                      also switch TCP congestion control to BBR (off by default: on lossy or long routes it can stall every 10 s)
#   --port 8080                panel port         --path noxen   address path (default: noxen)
#   --no-ask                   never ask for a domain
# Re-running keeps your data, password and settings.
set -euo pipefail

APP_DIR="/opt/noxen"; SERVICE="noxen"; RUN_USER="noxen"
PORT=""; PANEL_PATH=""; DOMAIN=""; REPO=""; TLS=0; ASK=1; TUNE=1; BBR=0; EMAIL=""; JOIN=""; COUNTRIES=""
while [ $# -gt 0 ]; do
  case "$1" in
    --port)   PORT="${2:-}"; shift 2 ;;
    --path)   PANEL_PATH="${2:-}"; shift 2 ;;
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --repo)   REPO="${2:-}"; shift 2 ;;
    --tls)    TLS=1; shift ;;
    --no-ask) ASK=0; shift ;;
    --no-tune) TUNE=0; shift ;;
    --bbr)     BBR=1; shift ;;
    --join)    JOIN="${2:-}"; shift 2 ;;
    --countries) COUNTRIES="${2:-}"; shift 2 ;;
    --email)  EMAIL="${2:-}"; shift 2 ;;
    *) echo "unknown option: $1"; exit 1 ;;
  esac
done
fail() { echo "ERROR: $*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || fail "run as root (sudo -i first)"
command -v systemctl >/dev/null 2>&1 || fail "this server has no systemd. Use docker compose up -d instead."
case "${PORT:-8080}" in ''|*[!0-9]*) fail "port must be a number" ;; esac
DOMAIN="$(printf '%s' "$DOMAIN" | tr 'A-Z' 'a-z' | sed -e 's#^[a-z]*://##' -e 's#[/:].*$##')"
if [ -n "$DOMAIN" ] && ! printf '%s' "$DOMAIN" | grep -Eq '^([a-z0-9-]+\.)+[a-z]{2,}$'; then fail "'$DOMAIN' is not a valid domain name"; fi
if [ "$TLS" -eq 1 ] && [ -z "$DOMAIN" ]; then fail "--tls needs --domain"; fi

echo "[1/6] Preparing system..."
if   command -v apt-get >/dev/null 2>&1; then PM=apt; export DEBIAN_FRONTEND=noninteractive; apt-get update -y >/dev/null 2>&1 || true; apt-get install -y curl ca-certificates tar unzip openssl >/dev/null 2>&1
elif command -v dnf     >/dev/null 2>&1; then PM=dnf; dnf install -y curl ca-certificates tar unzip openssl >/dev/null 2>&1
elif command -v yum     >/dev/null 2>&1; then PM=yum; yum install -y curl ca-certificates tar unzip openssl >/dev/null 2>&1
else PM=none; fi

# --- move an older install (/opt/panel, service "panel") to NOXEN, keeping data + password ---
if [ ! -d "$APP_DIR" ] && [ -d /opt/panel ]; then
  echo "      found an older install in /opt/panel - moving it to $APP_DIR (data kept)"
  systemctl stop panel >/dev/null 2>&1 || true; systemctl disable panel >/dev/null 2>&1 || true
  rm -f /etc/systemd/system/panel.service; mv /opt/panel "$APP_DIR"
  sed -i "s#/opt/panel/#$APP_DIR/#g" "$APP_DIR/.env" 2>/dev/null || true
fi

# --- find the files: next to this script, or download the repo ---
SRC=""
D="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || true)"
if [ -n "$D" ] && [ -f "$D/server.js" ]; then SRC="$D"; fi
if [ -z "$SRC" ]; then
  [ -n "$REPO" ] || fail "server.js not found. Add --repo https://github.com/YOU/REPO"
  echo "      downloading $REPO ..."
  T="$(mktemp -d)"; REPO="${REPO%/}"; REPO="${REPO%.git}"
  ok=0; for b in main master; do if curl -fsSL "$REPO/archive/refs/heads/$b.tar.gz" -o "$T/r.tgz" 2>/dev/null; then ok=1; break; fi; done
  [ "$ok" -eq 1 ] || fail "could not download the repo (is it public?)"
  tar -xzf "$T/r.tgz" -C "$T"
  F="$(find "$T" -maxdepth 3 -name server.js | head -n1)"; [ -n "$F" ] || fail "server.js not found in the repo"
  SRC="$(dirname "$F")"
fi

echo "[2/6] Installing Node.js..."
need_node=1
if command -v node >/dev/null 2>&1; then [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 18 ] && need_node=0; fi
if [ "$need_node" -eq 1 ]; then
  case "$PM" in
    apt)     curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null 2>&1; apt-get install -y nodejs >/dev/null 2>&1 ;;
    dnf|yum) curl -fsSL https://rpm.nodesource.com/setup_22.x | bash - >/dev/null 2>&1; "$PM" install -y nodejs >/dev/null 2>&1 ;;
    *) fail "install Node.js 18+ first, then run this again" ;;
  esac
fi
NODE_BIN="$(command -v node)"; [ -n "$NODE_BIN" ] || fail "Node.js install failed"

echo "[3/6] Installing NOXEN..."
id "$RUN_USER" >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin "$RUN_USER"
mkdir -p "$APP_DIR/data"
cp "$SRC/server.js" "$SRC/package.json" "$APP_DIR/"
FRESH=0
if [ ! -f "$APP_DIR/.env" ]; then
  FRESH=1
  cat > "$APP_DIR/.env" <<ENV
PORT=8080
NOXEN_PATH=noxen
NOXEN_PASSWORD=$(openssl rand -hex 10)
AUTO_SETUP=primary
LOG_LEVEL=warn
ENV
fi
if [ -n "$JOIN" ]; then sed -i '/^AUTO_SETUP=/d' "$APP_DIR/.env"; fi
setenv() { if grep -q "^$1=" "$APP_DIR/.env"; then sed -i "s|^$1=.*|$1=$2|" "$APP_DIR/.env"; else echo "$1=$2" >> "$APP_DIR/.env"; fi; }
# older installs used PANEL_* names and the path "panel": switch them to the NOXEN names
if grep -q '^PANEL_PATH=' "$APP_DIR/.env"; then
  old="$(grep '^PANEL_PATH=' "$APP_DIR/.env" | head -n1 | cut -d= -f2)"
  sed -i '/^PANEL_PATH=/d' "$APP_DIR/.env"; if [ "$old" = "panel" ] || [ -z "$old" ]; then old="noxen"; fi
  grep -q '^NOXEN_PATH=' "$APP_DIR/.env" || echo "NOXEN_PATH=$old" >> "$APP_DIR/.env"
fi
sed -i 's/^PANEL_PASSWORD=/NOXEN_PASSWORD=/; s/^PANEL_TOKEN=/NOXEN_TOKEN=/; s/^PANEL_RELAY_KEY=/NOXEN_RELAY_KEY=/' "$APP_DIR/.env"
sed -i '/^DNS_PORTAL=/d; /^DNS_PUBLIC_IP=/d; /^DNS_BIND=/d; /^DNS_UPSTREAM=/d' "$APP_DIR/.env"   # the Xbox DNS is a separate tool now (noxen-dns)
grep -q '^NOXEN_PATH=' "$APP_DIR/.env" || echo "NOXEN_PATH=noxen" >> "$APP_DIR/.env"
[ -n "$PORT" ]       && setenv PORT "$PORT"
[ -n "$PANEL_PATH" ] && setenv NOXEN_PATH "$PANEL_PATH"
if [ -n "$COUNTRIES" ]; then
  COUNTRIES="$(printf '%s' "$COUNTRIES" | tr 'a-z' 'A-Z')"
  printf '%s' "$COUNTRIES" | grep -Eq '^[A-Z]{2}(,[A-Z]{2})*$' || fail "--countries looks like DE,US,GB"
  setenv NX_FREE_COUNTRIES "$COUNTRIES"
fi

# --- domain: from --domain, from the saved settings, or one optional question ---
if [ -z "$DOMAIN" ] && grep -q '^DOMAIN=' "$APP_DIR/.env"; then DOMAIN="$(grep '^DOMAIN=' "$APP_DIR/.env" | head -n1 | cut -d= -f2)"; fi
if [ -z "$DOMAIN" ] && [ "$ASK" -eq 1 ] && [ -t 1 ]; then
  echo
  echo "      A domain gives a proper TLS name (TLS works badly on a bare IP)."
  { read -r -p "      Your domain (e.g. vpn.example.com), or press Enter to skip: " DOMAIN < /dev/tty; } 2>/dev/null || DOMAIN=""
  DOMAIN="$(printf '%s' "$DOMAIN" | tr 'A-Z' 'a-z' | sed -e 's#^[a-z]*://##' -e 's#[/:].*$##' -e 's/[[:space:]]//g')"
  if [ -n "$DOMAIN" ] && ! printf '%s' "$DOMAIN" | grep -Eq '^([a-z0-9-]+\.)+[a-z]{2,}$'; then echo "      '$DOMAIN' is not a valid domain - skipped."; DOMAIN=""; fi
fi
[ -n "$DOMAIN" ] && setenv DOMAIN "$DOMAIN"
chmod 600 "$APP_DIR/.env"
if [ -n "$JOIN" ]; then   # this server becomes an extra location: write its role file from the JOIN value
  mkdir -p "$APP_DIR/data"
  JT="$(mktemp)"; cat > "$JT" <<'JS'
const t = String(process.env.JOIN || '').trim().replace(/^JOIN\s*=\s*/i, '').replace(/^["']|["']$/g, '').trim();
const o = JSON.parse(Buffer.from(t.replace(/^nx1\./, ''), 'base64url').toString('utf8'));
if (!o || !o.u || !o.i || !o.t || !/^https?:\/\//i.test(String(o.u))) throw new Error('bad join');
require('fs').writeFileSync(process.env.APP_DIR + '/data/role.json', JSON.stringify({ v: 1, role: 'node', join: { u: String(o.u).replace(/\/+$/, ''), i: String(o.i), t: String(o.t) }, saved_at: new Date().toISOString() }), { mode: 0o600 });
JS
  JOIN="$JOIN" APP_DIR="$APP_DIR" "$NODE_BIN" "$JT" 2>/dev/null || { rm -f "$JT"; fail "that is not a valid JOIN value: copy it again from the main panel (Locations tab)"; }
  rm -f "$JT"
fi
PORT="$(grep '^PORT=' "$APP_DIR/.env" | cut -d= -f2)"
PATHNAME="$(grep '^NOXEN_PATH=' "$APP_DIR/.env" | cut -d= -f2)"
PW="$(grep '^NOXEN_PASSWORD=' "$APP_DIR/.env" | cut -d= -f2 || true)"
( cd "$APP_DIR" && npm install --omit=dev --no-audit --no-fund --loglevel=error >/dev/null 2>&1 ) || fail "npm install failed (does this server have internet access?)"
chown -R "$RUN_USER:$RUN_USER" "$APP_DIR"

fwopen() { if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then ufw allow "$1" >/dev/null 2>&1 || true; fi
           if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then firewall-cmd --permanent --add-port="$1" >/dev/null 2>&1 || true; fi; }
IP="$(curl -4 -fsS --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}' || echo YOUR-IP)"

# --- network settings: only safe ones by default (bigger socket buffers, listen backlog, file limit).
#     BBR is opt-in (--bbr): it re-measures the path every ~10 s and, on long / lossy routes, that shows up as a stall every 10 seconds. ---
TUNED=""
if [ "$TUNE" -eq 1 ] && command -v sysctl >/dev/null 2>&1; then
  WAS_BBR=0; grep -qs "tcp_congestion_control *= *bbr" /etc/sysctl.d/99-noxen.conf && WAS_BBR=1
  CCBLOCK=""
  if [ "$BBR" -eq 1 ]; then
    modprobe tcp_bbr >/dev/null 2>&1 || true
    if grep -qw bbr /proc/sys/net/ipv4/tcp_available_congestion_control 2>/dev/null; then CCBLOCK="net.core.default_qdisc = fq
net.ipv4.tcp_congestion_control = bbr"; fi
  elif [ "$WAS_BBR" -eq 1 ] && grep -qw cubic /proc/sys/net/ipv4/tcp_available_congestion_control 2>/dev/null; then
    sysctl -w net.ipv4.tcp_congestion_control=cubic >/dev/null 2>&1 || true
    echo "      BBR (switched on by an earlier NOXEN installer) is now switched back to cubic"
  fi
  cat > /etc/sysctl.d/99-noxen.conf <<SYS
# NOXEN network settings (delete this file and run: sysctl --system   to undo)
$CCBLOCK
net.core.rmem_max = 8388608
net.core.wmem_max = 8388608
net.ipv4.tcp_rmem = 4096 131072 8388608
net.ipv4.tcp_wmem = 4096 131072 8388608
net.core.somaxconn = 4096
net.ipv4.tcp_max_syn_backlog = 4096
fs.file-max = 1048576
SYS
  sysctl --system >/dev/null 2>&1 || true
  TUNED="$(sysctl -n net.ipv4.tcp_congestion_control 2>/dev/null || true)"
fi

echo "[4/6] Starting the service..."
cat > "/etc/systemd/system/$SERVICE.service" <<UNIT
[Unit]
Description=NOXEN
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$RUN_USER
Group=$RUN_USER
WorkingDirectory=$APP_DIR
EnvironmentFile=-$APP_DIR/.env
Environment=NX_SUPERVISE=0
Environment=NODE_ENV=production
ExecStart=$NODE_BIN $APP_DIR/server.js
Restart=always
RestartSec=2
LimitNOFILE=65535
# the VPS stays alive whatever happens: the kernel slows NOXEN down at 85% of the RAM and stops only NOXEN (systemd restarts it) at 92%;
# if memory really runs out, NOXEN is chosen before sshd or anything else
MemoryHigh=85%
MemoryMax=92%
OOMScoreAdjust=300
TasksMax=8192
AmbientCapabilities=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ProtectHome=true
ReadWritePaths=$APP_DIR

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null 2>&1
systemctl restart "$SERVICE"

HTTPS_OK=0
if [ "$TLS" -eq 1 ]; then
  echo "[5/6] Getting a real HTTPS certificate for $DOMAIN (Let's Encrypt)..."
  (
    case "$PM" in apt) apt-get install -y certbot >/dev/null 2>&1 ;; dnf|yum) "$PM" install -y certbot >/dev/null 2>&1 ;; *) echo "install certbot first"; exit 1 ;; esac
    command -v certbot >/dev/null 2>&1 || { echo "certbot could not be installed"; exit 1; }
    RIP="$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk '{print $1; exit}' || true)"
    if [ -z "$RIP" ]; then echo "The domain $DOMAIN does not resolve yet. Point its A record to $IP, wait a few minutes, then run this again."; exit 1; fi
    if [ "$RIP" != "$IP" ]; then echo "WARNING: $DOMAIN points to $RIP but this server is $IP - the certificate request will probably fail."; fi
    if command -v ss >/dev/null 2>&1 && ss -H -ltn "sport = :80" 2>/dev/null | grep -q .; then echo "Port 80 is used by another program; it must be free while the certificate is issued."; exit 1; fi
    fwopen 80/tcp
    command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1 && firewall-cmd --reload >/dev/null 2>&1 || true
    EM="--register-unsafely-without-email"; [ -n "$EMAIL" ] && EM="--email $EMAIL"
    # shellcheck disable=SC2086
    certbot certonly --standalone --non-interactive --agree-tos $EM -d "$DOMAIN" --preferred-challenges http || exit 1
    mkdir -p "$APP_DIR/certs" /etc/letsencrypt/renewal-hooks/deploy
    cat > /etc/letsencrypt/renewal-hooks/deploy/noxen.sh <<HOOK
#!/bin/sh
# copies the renewed certificate for NOXEN; it re-reads the files by itself (no restart needed)
L="\${RENEWED_LINEAGE:-/etc/letsencrypt/live/$DOMAIN}"
mkdir -p "$APP_DIR/certs"
cp "\$L/fullchain.pem" "$APP_DIR/certs/fullchain.pem" && cp "\$L/privkey.pem" "$APP_DIR/certs/privkey.pem"
chown $RUN_USER:$RUN_USER "$APP_DIR/certs/"*.pem; chmod 644 "$APP_DIR/certs/fullchain.pem"; chmod 640 "$APP_DIR/certs/privkey.pem"
HOOK
    chmod +x /etc/letsencrypt/renewal-hooks/deploy/noxen.sh
    RENEWED_LINEAGE="/etc/letsencrypt/live/$DOMAIN" /etc/letsencrypt/renewal-hooks/deploy/noxen.sh || exit 1
    [ -s "$APP_DIR/certs/fullchain.pem" ] || exit 1
  ) && HTTPS_OK=1 || echo "      Certificate step failed (the panel itself works, with its own certificate). Fix the message above and run again with --tls."
  if [ "$HTTPS_OK" -eq 1 ]; then
    setenv TLS_CERT_FILE "$APP_DIR/certs/fullchain.pem"; setenv TLS_KEY_FILE "$APP_DIR/certs/privkey.pem"
    systemctl restart "$SERVICE"
  fi
else
  echo "[5/6] (no certificate requested - add --domain your.domain --tls for a real Let's Encrypt certificate)"
fi

echo "[6/6] Opening the port and checking..."
fwopen "$PORT/tcp"
# ports of the engine protocols (only used when a customer has such a config): Reality 8443/tcp (+XHTTP 8449, gRPC 8450), Hysteria2 8444/udp, TUIC 8445/udp, Shadowsocks 8446/tcp+udp, VMess 8447/tcp, WireGuard 8448/udp
if [ -z "$JOIN" ]; then for pr in 8443/tcp 8446/tcp 8447/tcp 8449/tcp 8450/tcp 8444/udp 8445/udp 8446/udp 8448/udp; do fwopen "$pr"; done; fi
command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1 && firewall-cmd --reload >/dev/null 2>&1 || true
up=0
for _ in $(seq 1 40); do
  code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/healthz" 2>/dev/null || true)"
  if [ -n "$code" ] && [ "$code" != "000" ]; then up=1; break; fi
  sleep 1
done
if [ "$up" -ne 1 ]; then
  echo; echo "NOXEN did not start. Last lines of its log:"; journalctl -u "$SERVICE" -n 25 --no-pager || true; exit 1
fi
if [ -n "$JOIN" ]; then
echo
echo "=================================================================="
echo "  NOXEN extra location is running"
echo
echo "  Address of this server:   ${DOMAIN:-$IP}   port $PORT"
[ "$HTTPS_OK" -eq 1 ] && echo "  Certificate:              real (Let's Encrypt) for $DOMAIN"
[ -n "$TUNED" ] && echo "  Network settings applied (TCP congestion control stays: $TUNED)"
echo "=================================================================="
echo "  In the MAIN panel > Locations, the location must have exactly this host and port"
echo "  (if you typed something else when you created it, edit it there). It shows as online within seconds."
echo "  Open port $PORT in your provider's web firewall if needed."
exit 0
fi
echo
echo "=================================================================="
echo "  NOXEN is ready"
echo
echo "  By IP:        http://$IP:$PORT/$PATHNAME"
if [ -n "$DOMAIN" ]; then
  if [ "$HTTPS_OK" -eq 1 ]; then
if [ "$PORT" = "443" ]; then
echo "  By domain:    https://$DOMAIN/$PATHNAME      (real HTTPS certificate)"
else
echo "  By domain:    https://$DOMAIN:$PORT/$PATHNAME      (real HTTPS certificate; use --port 443 to drop the :$PORT)"
fi
  else
echo "  By domain:    http://$DOMAIN:$PORT/$PATHNAME"
  fi
else
echo "  By domain:    (none yet)  run again with:  bash install.sh --domain your.domain.com --tls"
echo "                free temporary name that points here:  http://$(printf '%s' "$IP" | tr . -).sslip.io:$PORT/$PATHNAME"
fi
echo
if [ "$FRESH" -eq 1 ]; then
echo "  Password:     $PW"
else
echo "  Password:     unchanged (kept in $APP_DIR/.env unless you changed it inside NOXEN)"
fi
echo "=================================================================="
[ -n "$DOMAIN" ] && echo "  Make sure the DNS A record of $DOMAIN points to $IP."
[ -n "$TUNED" ] && echo "  Network settings applied (TCP congestion control stays: $TUNED)"
echo "  (If the page does not open, also open port $PORT in your provider's web firewall.)"
echo "  The Xbox DNS is a separate tool: see the noxen-dns folder."
