#!/usr/bin/env bash
# Nightly Postgres dump, keeps 14 days (cron: /etc/cron.d/crm-backup).
set -euo pipefail
source /opt/crm/.env
mkdir -p /opt/crm/backups
pg_dump "$DATABASE_URL" | gzip > "/opt/crm/backups/crm-$(date +%F).sql.gz"
find /opt/crm/backups -name 'crm-*.sql.gz' -mtime +14 -delete
