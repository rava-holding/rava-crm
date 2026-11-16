# Production operations

Verified cutover: 2026-11-08. This records the deployed state; recheck live configuration before changing infrastructure.

## Current production

- Public application and MCP: `https://crm.hrcore.ir`.
- Host: `130.185.79.245` (`pars-blog`); SSH as configured locally.
- Application: `/opt/crm/app`; migrations: `/opt/crm/drizzle`; secrets: `/opt/crm/.env`.
- `crm.service` runs `/opt/node22/bin/node server.js` on `127.0.0.1:3100`.
- Node 22, Chrome, and `pdftotext` are installed. The repository's generic `crm.service` template uses `/usr/bin/node`; verify its version before installing that template. Do not overwrite the live unit blindly.

Traffic path:

```text
crm.hrcore.ir -> yektacup_nginx (TLS on new host)
             -> 172.18.0.1:3100 (crm-edge.socket / crm-edge.service)
             -> 127.0.0.1:3100 (crm.service)
```

The bridge service uses `/usr/lib/systemd/systemd-socket-proxyd`. Both the app and socket are enabled at boot. UFW allows `172.18.0.0/16` to `172.18.0.1:3100`; the app remains loopback-bound.

The nginx source is `/root/mohammad/yektacup/crm-hrcore-origin.conf`. Its bind mount is recorded in that directory's `docker-compose.yml`, targeting `/etc/nginx/conf.d/crm-hrcore-relay.conf`. During cutover the file was copied into the existing container and nginx reloaded; container recreation was not tested. Preserve the mount when updating Compose. The edge is shared with other applications: validate nginx and reload only the affected configuration; avoid unrelated container recreation.

## Deploy and verify

From the repository root (`app/`):

```sh
ssh 130.185.79.245 'hostname; systemctl is-active crm'
bash scripts/deploy.sh
curl -fsS https://crm.hrcore.ir/api/health
```

The script typechecks, builds locally, uploads the standalone bundle, applies pending migrations and restarts CRM. Never build on the production server. Keep the production environment file private and separate from the bundle.

Before calling deployment complete:

1. Confirm the local and server `.next/BUILD_ID` match.
2. Confirm public `/login` and the **main application** JS chunks return 200 and match the new build. Common login chunks alone do not identify the deployed application.
3. In an authenticated browser, verify header search returns results and selecting a result navigates correctly.
4. Verify MCP initialize, tools/list and a read-only tools/call such as `list_companies` over the public domain.

Do not print secrets, session cookies, token URLs, or customer records in test output. Report only status/counts. A database-stored reset password overrides `ADMIN_PASSWORD`; do not reset credentials for smoke testing. The cutover browser check used a short-lived signed test session, so password login itself was not validated. No email was sent.

## MCP

- Bearer endpoint: `https://crm.hrcore.ir/api/mcp` with `Authorization: Bearer <MCP_TOKEN>`.
- Token-URL endpoint: `https://crm.hrcore.ir/api/mcp/<MCP_TOKEN>`.
- Token and session secret were preserved across the migration. Existing connections using `crm.hrcore.ir` keep the same URL/token. Connections using the former domain must be updated privately.
- Verified both modes on 2026-11-08: initialization, discovery of 53 tools, and successful `list_companies`. Write tools and real email delivery were not exercised.

## Migration and rollback

Previously, nginx on the new host forwarded traffic to `crm.dailyrecipeboxx.com` on `46.249.99.68` (`relay-46`). This explained why successful new-host deployments were invisible publicly.

The old database was the authoritative source. Its service was stopped for the final dump, the dump was transferred with matching SHA-256, then restored transactionally on the new host. All 23 public tables matched by row counts and row-content hashes before switching traffic. Files are stored in PostgreSQL and were included.

Restricted backups remain under `/opt/crm/backups/move-20261108/`:

- Both hosts: `before.dump`, `env.before`.
- Old host: `final.dump`.
- New host: `source-final.dump`, `nginx.before.conf`, `compose.before.yml`.

The old CRM service is stopped and disabled. Preserve its backups; do not delete them as routine cleanup. After new production writes, simply re-enabling the old service or restoring the old proxy config would expose stale data. Any rollback must first reconcile current data and take a fresh backup.

## SSH reliability

Direct SSH worked at cutover; the reverse relay route was blocked. Use ControlMaster/ControlPersist for multi-step operations to reduce repeated handshakes and connection-rate issues. Do not alter firewall rules based on old egress assumptions. For historical-source inspection, the working direction was local -> new host -> old host.
