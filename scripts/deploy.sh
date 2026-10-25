#!/usr/bin/env bash
# Build locally and ship the standalone bundle to the VPS. Usage: scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
HOST="${DEPLOY_HOST:-relay-46}"
APP=/opt/crm

npx tsc --noEmit
npx next build
rsync -az --delete --exclude '.env*' --exclude 'node_modules/@img/sharp-*darwin*' .next/standalone/ "$HOST:$APP/app/"
rsync -az --delete .next/static/ "$HOST:$APP/app/.next/static/"
rsync -az --delete drizzle/ "$HOST:$APP/drizzle/"
rsync -az deploy/migrate.sh "$HOST:$APP/migrate.sh"
ssh "$HOST" "chown -R crm:crm $APP/app && bash $APP/migrate.sh && systemctl restart crm && sleep 3 && curl -fsS http://127.0.0.1:3100/api/health && echo ' deployed'"
