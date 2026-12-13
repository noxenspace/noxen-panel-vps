#!/usr/bin/env bash
# Run without Docker/systemd: loads .env (if present) and starts the panel.
cd "$(dirname "$0")" || exit 1
[ -d node_modules/express ] || npm install --omit=dev --no-audit --no-fund
if [ -f .env ]; then set -a; . ./.env; set +a; fi
exec node server.js
