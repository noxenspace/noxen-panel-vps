#!/usr/bin/env bash
# Removes the service. Your data folder is kept unless you pass --purge.
set -e
[ "$(id -u)" -eq 0 ] || { echo "run as root"; exit 1; }
systemctl disable --now panel 2>/dev/null || true
rm -f /etc/systemd/system/panel.service && systemctl daemon-reload
if [ "${1:-}" = "--purge" ]; then rm -rf /opt/panel; userdel panel 2>/dev/null || true; echo "Removed everything."; else echo "Service removed. Data kept in /opt/panel/data (use --purge to delete)."; fi
