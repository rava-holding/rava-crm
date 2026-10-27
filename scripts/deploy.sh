#!/usr/bin/env bash
# Build locally and ship the standalone bundle to the VPS. Usage: scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
HOST="${DEPLOY_HOST:-relay-46}"
export RSYNC_RSH="ssh -o ServerAliveInterval=10 -o ServerAliveCountMax=6"
APP=/opt/crm

echo "▸ typecheck"; npx tsc --noEmit
echo "▸ build"; npx next build
echo "▸ uploading app (the slow step, can take a few minutes; summary prints when done)"
rsync -az --stats --delete --exclude '.env*' --exclude 'node_modules/@img/sharp-*darwin*' .next/standalone/ "$HOST:$APP/app/"
rsync -az --delete .next/static/ "$HOST:$APP/app/.next/static/"
rsync -az --delete drizzle/ "$HOST:$APP/drizzle/"
rsync -az deploy/migrate.sh "$HOST:$APP/migrate.sh"
echo "▸ migrate + restart"
ssh -o ServerAliveInterval=10 "$HOST" "chown -R crm:crm $APP/app && bash $APP/migrate.sh && systemctl restart crm && sleep 3 && curl -fsS http://127.0.0.1:3100/api/health && echo ' deployed'"
