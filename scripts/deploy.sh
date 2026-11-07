#!/usr/bin/env bash
# Build locally and ship ONE compressed bundle to the VPS. Usage: scripts/deploy.sh
# (Thousands of small node_modules files over a high-latency link made rsync stall; a single ~4MB archive is robust.)
set -euo pipefail
cd "$(dirname "$0")/.."
HOST="${DEPLOY_HOST:-130.185.79.245}"
APP=/opt/crm
SSH_OPTS=(-o ServerAliveInterval=10 -o ServerAliveCountMax=6 -o ConnectTimeout=20)

echo "▸ typecheck"; npx tsc --noEmit
echo "▸ build"; npx next build

echo "▸ packaging"
STAGE="$(mktemp -d)"; trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/app"
cp -R .next/standalone/. "$STAGE/app/"
mkdir -p "$STAGE/app/.next/static" && cp -R .next/static/. "$STAGE/app/.next/static/"
mkdir -p "$STAGE/app/public" && cp -R public/. "$STAGE/app/public/"
rm -rf "$STAGE"/app/node_modules/@img/sharp-*darwin* "$STAGE"/app/.env*
cp -R drizzle "$STAGE/drizzle"
cp deploy/migrate.sh "$STAGE/migrate.sh"
BUNDLE="$STAGE.tgz"
COPYFILE_DISABLE=1 tar czf "$BUNDLE" -C "$STAGE" .
echo "  bundle: $(du -h "$BUNDLE" | cut -f1)"

echo "▸ uploading (resumes if the connection drops)"
uploaded=0
for attempt in 1 2 3 4 5 6; do
  if rsync -a --partial --timeout=60 -e "ssh ${SSH_OPTS[*]}" --progress "$BUNDLE" "$HOST:$APP/incoming.tgz"; then uploaded=1; break; fi
  echo "  interrupted (attempt $attempt/6), retrying..."; sleep 3
done
[ "$uploaded" = 1 ] || { echo "upload failed"; exit 1; }

echo "▸ install + migrate + restart"
ssh "${SSH_OPTS[@]}" "$HOST" "set -e
  rm -rf $APP/_incoming && mkdir -p $APP/_incoming && tar xzf $APP/incoming.tgz -C $APP/_incoming && rm -f $APP/incoming.tgz
  rsync -a --delete $APP/_incoming/app/ $APP/app/
  rsync -a --delete $APP/_incoming/drizzle/ $APP/drizzle/
  cp $APP/_incoming/migrate.sh $APP/migrate.sh && rm -rf $APP/_incoming
  chown -R crm:crm $APP/app
  bash $APP/migrate.sh
  systemctl restart crm && sleep 3 && curl -fsS http://127.0.0.1:3100/api/health && echo ' deployed'"
