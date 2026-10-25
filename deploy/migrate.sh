#!/usr/bin/env bash
# Applies drizzle/*.sql files that have not run yet (runs on the server).
set -euo pipefail
source /opt/crm/.env
psql() { command psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -qAt "$@"; }
psql -c "create table if not exists _migrations (name text primary key, applied_at timestamp not null default now())"
for f in /opt/crm/drizzle/*.sql; do
  name=$(basename "$f")
  if [ -z "$(psql -c "select 1 from _migrations where name = '$name'")" ]; then
    echo "applying $name"
    sed 's/--> statement-breakpoint//' "$f" | psql -1 -f -
    psql -c "insert into _migrations (name) values ('$name')"
  fi
done
