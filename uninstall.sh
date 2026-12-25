#!/usr/bin/env bash
# Removes the NOXEN service (and the optional HTTPS helper). Your data folder is kept unless you pass --purge.
set -e
[ "$(id -u)" -eq 0 ] || { echo "run as root"; exit 1; }
for s in noxen noxen-caddy panel; do systemctl disable --now "$s" 2>/dev/null || true; rm -f "/etc/systemd/system/$s.service"; done
systemctl daemon-reload
if [ "${1:-}" = "--purge" ]; then rm -rf /opt/noxen /opt/panel /etc/noxen /var/lib/noxen-caddy /usr/local/bin/noxen-caddy; userdel noxen 2>/dev/null || true; userdel noxen-caddy 2>/dev/null || true; echo "Removed everything."; else echo "Service removed. Data kept in /opt/noxen/data (use --purge to delete)."; fi
