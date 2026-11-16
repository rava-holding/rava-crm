#!/usr/bin/env bash
# Quick sync: build locally, send ONLY the changed files (rsync delta), restart, verify.
# Pattern borrowed from rava-hr/deploy/pars/03-quick-sync.sh (SSH multiplexing, in-place rsync, retries, build-id check).
#
# Usage: scripts/quick-sync.sh [--no-build] [--dry-run] [--force-deps] [--force-migrate]
#   --no-build       reuse the existing .next build (e.g. a retry after a failed upload)
#   --dry-run        build + show what would be transferred, change nothing on the server
#   --force-deps     also sync node_modules even if package-lock.json is unchanged
#   --force-migrate  run drizzle migrations even if drizzle/ is unchanged
# Automatic: node_modules syncs only when package-lock.json changed; migrations run only when drizzle/ changed.
# Full rebuild/upload of everything stays available as scripts/deploy.sh (first install, big dependency jumps).
set -euo pipefail
cd "$(dirname "$0")/.."

HOST="${DEPLOY_HOST:-130.185.79.245}"
APP=/opt/crm
PUBLIC_URL="${DEPLOY_PUBLIC_URL:-https://crm.hrcore.ir}"
BUILD=1 DRY=0 FORCE_DEPS=0 FORCE_MIGRATE=0
for a in "$@"; do case "$a" in
  --no-build) BUILD=0 ;; --dry-run) DRY=1 ;; --force-deps) FORCE_DEPS=1 ;; --force-migrate) FORCE_MIGRATE=1 ;;
  *) echo "unknown option: $a"; exit 2 ;; esac; done

# One multiplexed SSH connection for the whole run: fewer handshakes, no fail2ban/banbot noise.
MUX_DIR="$HOME/.cache/rava-crm-ssh"; mkdir -p "$MUX_DIR"
SSH_OPTS=(-o ControlMaster=auto -o "ControlPath=$MUX_DIR/%C" -o ControlPersist=600 -o ServerAliveInterval=10 -o ServerAliveCountMax=6 -o ConnectTimeout=30)
remote() { ssh "${SSH_OPTS[@]}" "$HOST" "$@"; }
log() { printf '\033[0;36m[sync]\033[0m %s\n' "$*"; }
ok()  { printf '\033[0;32m  ✓\033[0m %s\n' "$*"; }
die() { printf '\033[0;31m  ✗\033[0m %s\n' "$*" >&2; exit 1; }
retry() { local n=1; until "$@"; do [ "$n" -ge 4 ] && return 1; echo "  retry $n/4 in $((n*5))s…"; sleep $((n*5)); n=$((n+1)); done; }
START=$(date +%s)

log "server check"; remote 'systemctl is-active crm >/dev/null' || die "crm.service is not active on $HOST"

if [ "$BUILD" = 1 ]; then log "build (next build also typechecks)"; npx next build >/tmp/crm-build.log 2>&1 || { tail -30 /tmp/crm-build.log; die "build failed (full log: /tmp/crm-build.log)"; }; ok "built"; fi
[ -f .next/BUILD_ID ] && [ -d .next/standalone ] || die "no build found; run without --no-build"
BUILD_ID=$(cat .next/BUILD_ID)

# Local stage keeps mtimes between runs, so rsync only has to look at what changed.
STAGE=.deploy-stage; mkdir -p "$STAGE/app"
rsync -a --delete --exclude '.env*' --exclude '@img/sharp-*darwin*' .next/standalone/ "$STAGE/app/"
mkdir -p "$STAGE/app/.next/static" "$STAGE/app/public"
rsync -a --delete .next/static/ "$STAGE/app/.next/static/"
rsync -a --delete public/ "$STAGE/app/public/"

DEPS_HASH=$(shasum -a 256 package-lock.json | cut -d' ' -f1)
MIG_HASH=$(find drizzle -type f -print0 | sort -z | xargs -0 shasum -a 256 | shasum -a 256 | cut -d' ' -f1)
read -r R_DEPS R_MIG <<<"$(remote "echo \$(cat $APP/.deps-hash 2>/dev/null || echo none) \$(cat $APP/.drizzle-hash 2>/dev/null || echo none)")"
SYNC_DEPS=0; [ "$DEPS_HASH" != "$R_DEPS" ] || [ "$FORCE_DEPS" = 1 ] && SYNC_DEPS=1
RUN_MIG=0;   [ "$MIG_HASH" != "$R_MIG" ] || [ "$FORCE_MIGRATE" = 1 ] && RUN_MIG=1
EXCL=(--exclude '.env*'); [ "$SYNC_DEPS" = 1 ] || EXCL+=(--exclude '/node_modules/')
log "plan: build $BUILD_ID · node_modules $([ $SYNC_DEPS = 1 ] && echo SYNC || echo skip) · migrations $([ $RUN_MIG = 1 ] && echo RUN || echo skip)"

RSYNC=(rsync -az --delete -c --partial --timeout=60 --chown=crm:crm "${EXCL[@]}" -e "ssh ${SSH_OPTS[*]}")
if [ "$DRY" = 1 ]; then
  log "dry run — files that would change:"; "${RSYNC[@]}" -n --itemize-changes "$STAGE/app/" "$HOST:$APP/app/" | grep -v '^\.' | head -40 || true
  log "dry run done; nothing changed on the server"; exit 0
fi

log "uploading changes"
retry "${RSYNC[@]}" --stats "$STAGE/app/" "$HOST:$APP/app/" | grep -E 'Number of (regular )?files transferred|Total transferred file size' || true
if [ "$RUN_MIG" = 1 ]; then
  log "migrations"
  retry rsync -az --delete --chown=crm:crm -e "ssh ${SSH_OPTS[*]}" drizzle/ "$HOST:$APP/drizzle/"
  retry rsync -az -e "ssh ${SSH_OPTS[*]}" deploy/migrate.sh "$HOST:$APP/migrate.sh"
  remote "bash $APP/migrate.sh" || die "migration failed; app NOT restarted (old code still running)"
  remote "echo $MIG_HASH > $APP/.drizzle-hash"
fi
[ "$SYNC_DEPS" = 1 ] && remote "echo $DEPS_HASH > $APP/.deps-hash"

log "restart + verify"
remote "systemctl restart crm"
for i in $(seq 1 15); do
  sleep 2; code=$(remote "curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://127.0.0.1:3100/api/health" || echo 000)
  [ "$code" = 200 ] && break
  [ "$i" = 15 ] && { remote "journalctl -u crm -n 25 --no-pager"; die "health check failed ($code)"; }
done
ok "health 200 on loopback"
R_BUILD=$(remote "cat $APP/app/.next/BUILD_ID"); [ "$R_BUILD" = "$BUILD_ID" ] && ok "server BUILD_ID matches ($BUILD_ID)" || die "BUILD_ID mismatch (local $BUILD_ID, server $R_BUILD)"
pub=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$PUBLIC_URL/api/health" || true)
[ "$pub" = 200 ] && ok "public $PUBLIC_URL/api/health 200" || echo "  ⚠ public health returned $pub (check the edge: see deploy/README.md)"
echo; ok "deployed in $(( $(date +%s) - START ))s"
