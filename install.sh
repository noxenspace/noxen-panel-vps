#!/usr/bin/env bash
# One command, no questions. Installs the panel as a service and prints the link + password.
#
#   git clone https://github.com/YOU/REPO /root/panel && bash /root/panel/install.sh
# or, without git:
#   bash <(curl -fsSL https://raw.githubusercontent.com/YOU/REPO/main/install.sh) --repo https://github.com/YOU/REPO
#
# Optional: --port 8080   --path panel   --domain vpn.example.com   --dns (turns on the Xbox DNS portal)
set -euo pipefail

APP_DIR="/opt/panel"; SERVICE="panel"
PORT=""; PANEL_PATH=""; DOMAIN=""; REPO=""; DNS=0
while [ $# -gt 0 ]; do
  case "$1" in
    --port)   PORT="${2:-}"; shift 2 ;;
    --path)   PANEL_PATH="${2:-}"; shift 2 ;;
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    --repo)   REPO="${2:-}"; shift 2 ;;
    --dns)    DNS=1; shift ;;
    *) echo "unknown option: $1"; exit 1 ;;
  esac
done
fail() { echo "ERROR: $*" >&2; exit 1; }
[ "$(id -u)" -eq 0 ] || fail "run as root (sudo -i first)"
command -v systemctl >/dev/null 2>&1 || fail "this server has no systemd. Use docker compose up -d instead."
case "${PORT:-8080}" in ''|*[!0-9]*) fail "port must be a number" ;; esac

echo "[1/5] Preparing system..."
if   command -v apt-get >/dev/null 2>&1; then PM=apt; export DEBIAN_FRONTEND=noninteractive; apt-get update -y >/dev/null 2>&1 || true; apt-get install -y curl ca-certificates tar unzip openssl >/dev/null 2>&1
elif command -v dnf     >/dev/null 2>&1; then PM=dnf; dnf install -y curl ca-certificates tar unzip openssl >/dev/null 2>&1
elif command -v yum     >/dev/null 2>&1; then PM=yum; yum install -y curl ca-certificates tar unzip openssl >/dev/null 2>&1
else PM=none; fi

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

echo "[2/5] Installing Node.js..."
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

echo "[3/5] Installing the panel..."
id panel >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin panel
mkdir -p "$APP_DIR/data"
cp "$SRC/server.js" "$SRC/package.json" "$APP_DIR/"
FRESH=0
if [ ! -f "$APP_DIR/.env" ]; then
  FRESH=1
  cat > "$APP_DIR/.env" <<ENV
PORT=8080
PANEL_PATH=panel
PANEL_PASSWORD=$(openssl rand -hex 10)
AUTO_SETUP=primary
LOG_LEVEL=warn
ENV
fi
setenv() { if grep -q "^$1=" "$APP_DIR/.env"; then sed -i "s|^$1=.*|$1=$2|" "$APP_DIR/.env"; else echo "$1=$2" >> "$APP_DIR/.env"; fi; }
[ -n "$PORT" ]       && setenv PORT "$PORT"
[ -n "$PANEL_PATH" ] && setenv PANEL_PATH "$PANEL_PATH"
[ -n "$DOMAIN" ]     && setenv DOMAIN "$DOMAIN"
[ "$DNS" -eq 1 ]    && setenv DNS_PORTAL true
chmod 600 "$APP_DIR/.env"
PORT="$(grep '^PORT=' "$APP_DIR/.env" | cut -d= -f2)"
PATHNAME="$(grep '^PANEL_PATH=' "$APP_DIR/.env" | cut -d= -f2)"
PW="$(grep '^PANEL_PASSWORD=' "$APP_DIR/.env" | cut -d= -f2)"
( cd "$APP_DIR" && npm install --omit=dev --no-audit --no-fund --loglevel=error >/dev/null 2>&1 ) || fail "npm install failed (does this server have internet access?)"
chown -R panel:panel "$APP_DIR"

echo "[4/5] Starting the service..."
cat > "/etc/systemd/system/$SERVICE.service" <<UNIT
[Unit]
Description=Panel
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=panel
Group=panel
WorkingDirectory=$APP_DIR
EnvironmentFile=-$APP_DIR/.env
Environment=NX_SUPERVISE=0
Environment=NODE_ENV=production
ExecStart=$NODE_BIN $APP_DIR/server.js
Restart=always
RestartSec=2
LimitNOFILE=65535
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

echo "[5/5] Opening the port and checking..."
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then ufw allow "$PORT/tcp" >/dev/null 2>&1 || true; fi
if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then firewall-cmd --permanent --add-port="$PORT/tcp" >/dev/null 2>&1 && firewall-cmd --reload >/dev/null 2>&1 || true; fi
if [ "$DNS" -eq 1 ]; then
  for pr in "53/udp" "53/tcp" "80/tcp" "443/tcp"; do
    if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then ufw allow "$pr" >/dev/null 2>&1 || true; fi
    if command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1; then firewall-cmd --permanent --add-port="$pr" >/dev/null 2>&1 || true; fi
  done
  command -v firewall-cmd >/dev/null 2>&1 && firewall-cmd --state >/dev/null 2>&1 && firewall-cmd --reload >/dev/null 2>&1 || true
  for pt in 80 443; do
    if command -v ss >/dev/null 2>&1 && ss -H -ltn "sport = :$pt" 2>/dev/null | grep -q .; then DNS_WARN="${DNS_WARN:-}  Port $pt is already used by another program (a web server?). The DNS portal needs it free.\n"; fi
  done
fi
up=0
for _ in $(seq 1 40); do
  code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/healthz" 2>/dev/null || true)"
  if [ -n "$code" ] && [ "$code" != "000" ]; then up=1; break; fi
  sleep 1
done
if [ "$up" -ne 1 ]; then
  echo; echo "The panel did not start. Last lines of its log:"; journalctl -u "$SERVICE" -n 25 --no-pager || true; exit 1
fi
IP="$(curl -4 -fsS --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}' || echo YOUR-IP)"
echo
echo "=============================================================="
echo "  Your panel:   http://$IP:$PORT/$PATHNAME"
if [ "$FRESH" -eq 1 ]; then
echo "  Password:     $PW"
else
echo "  Password:     unchanged (saved in $APP_DIR/.env unless you changed it in the panel)"
fi
echo "=============================================================="
if [ "$DNS" -eq 1 ]; then
echo
echo "  Xbox DNS portal: ON. Open the DNS tab in the panel."
echo "  DNS address for the console: $IP   (cloud firewalls must allow 53 UDP+TCP, 80, 443)"
[ -n "${DNS_WARN:-}" ] && printf "  WARNING:\n$DNS_WARN"
fi
echo "  (If the page does not open, also open port $PORT in your provider's web firewall.)"
