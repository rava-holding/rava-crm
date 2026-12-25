# Rava CRM — rules for working on this codebase

## Every feature must also be exposed through MCP
Whenever a new feature, entity, field or capability is added to the web app, add matching MCP support in the same change:
- Read access (list/get) and create/update tools in `src/lib/mcp.ts`, backed by the shared functions in `src/lib/crm.ts` (never duplicate DB logic in the MCP layer).
- Update the server `instructions` string in `src/lib/mcp.ts` so AI clients know the feature exists and how to use it.
- New date fields accept Jalali or Gregorian via `normalizeDate`; results get `*Jalali` fields via `withJalali`.
- Deleting: the 11 `delete_*` MCP tools are soft deletes (plus `delete_followup_comment` for hard-deleting internal comments with `confirm_token`) (`deletedAt`) with a two-step `confirm_token` (`src/lib/confirm.ts`), rules in `src/lib/deletion.ts` and an `audit_log` row. A new entity that can be deleted needs a `deletedAt` column, a filter in every read, and a case in `planDelete`. Run `npm test` (needs a local Postgres test DB, see `vitest.config.mts`).
- Agent safety (`src/lib/mcp-safety.ts`): unknown arguments are rejected automatically. A new list tool uses `pageArgs` + `page()`; a new create tool goes into `IDEMPOTENT_TOOLS`; an owner-only tool into `OWNER_TOOLS`; a tool that emails or shows something to a client, or locks a record, uses `confirmed()`.
- Update the MCP page examples/steps (`src/components/McpSection.tsx`) when the feature changes how people use the AI.
- Test the new tools with real JSON-RPC calls before deploying.

## Client report privacy (hard business rule)
The identity of Rava's execution team members (`time_entries.person`, `byPerson`, and `ownerSide === "team"` task `assignee`) is strictly internal company data and **must never** appear in any client-facing or client-accessible output (all period kinds: `week`, `month`, `quarter`, `all`, `custom`; all channels: PDF, email/summary, preview, client portal, client APIs, MCP `preview_report` / `preview_weekly_report`, and any future Excel/CSV/export).
- **Enforce on the server**: client paths must use `buildClientReport()`, `toClientReport()`, `getClientReport()`, and `sharedTasks()` in `src/lib/portal.ts` (`byPerson`, `byTagAll`, `entries[].person`, and team `assignee` are stripped server-side; owner comments normalize to `OWNER_NAME`).
- **Keep internal reporting intact**: DB tables and internal managerial views (`HoursSection`, `CompanyPortalPanel`, `CompanyReportsPage` via `GET /api/report?...&internal=1`, and MCP `get_time_summary` / `list_time_entries`) keep full per-person data.
- **Regression tests**: keep `src/lib/__tests__/client-report-privacy.test.ts` green on every change. See `docs/client-report-privacy.md` and `AGENTS.md`.

## Personal workspace privacy (hard business rule)
`followups.workspaceType`: **BUSINESS** (default) vs **PERSONAL** (owner-private). PERSONAL tasks must never appear in client portal, `sharedTasks`, client reports/PDF/email, MCP report tools, or company open-task aggregates. Enforce in `src/lib/workspace.ts`, `followupValues`, `portal.sharedTasks`, and SQL filters (`workspace_type = 'BUSINESS'`). PERSONAL rows must have null `projectId`/`companyId` and `sharedWithClient = false` (DB CHECK + app guards). MCP: omitting `workspaceType` on `list_followups` returns BUSINESS-only; use `workspaceType: PERSONAL` for private lists; ship `list_followup_migration_candidates` / `migrate_followup_workspace` with migration UI. Regression: `src/lib/__tests__/personal-task-privacy.test.ts`. See `AGENTS.md`.

## UI rules
- **Never use the browser's native dropdown** (`<select>`, `<datalist>`, native `<input type="date">` pickers). Always use the project's own components: `src/components/Select.tsx` (`Select` and `ComboInput`) and `JalaliDateInput`. Native dropdowns look different in every browser, ignore the dark theme and break RTL.
- **Header search**: `src/components/GlobalSearch.tsx` lives in the topbar (searches companies, projects, follow-ups, contacts; Persian/Arabic letter and digit normalisation; `⌘/Ctrl+K` focuses it). It takes the already-loaded `data` and an `onPick` callback, so add a new entity to its `Source` type and the `results` memo when a new searchable entity appears.
- Topbar tooltips (`data-tip`) open **downward** (`.topbar [data-tip]::after`), otherwise they are clipped by the top of the viewport.
- The overview has no stat cards and the sidebar has no AI-assistant card (the MCP nav item already leads there); do not re-add them.
- Hours are shown as plain numbers (`12`, `12.5`), never `12:00`; the smallest unit is half an hour (0.5). Use `formatHours` from `src/lib/dates.ts`.

## Brand (Rava family)
- Product is **Rava CRM** (Latin only inside logo/wordmark/title); Persian user copy says «مدیریت فروش» + the client org name, never «راوا».
- Brand files come from the `rava-brand` repo (set `RAVA_BRAND_DIR` or default sibling `../../marketing/rava-brand`): run `bash scripts/brand/apply-rava-brand.sh` to refresh `brand/rava/`, `public/brand/`, `src/app/icon.svg`. **Never edit those by hand**; change the brand repo, rebuild, re-sync.
- Colors only through tokens (`var(--brand-primary)`, `--brand-soft`, `--chart-1…`, `--success`…). No raw hex in components; server-side strings (email, PDF, SVG charts) read `C` from `src/lib/brand.ts` (from `tokens.json`). Coral is only for tiny "human" dots; success = `success` token + check icon, never the brand green.
- Loader = `<Loader />` (rava-inline), no generic spinners. No native `title=`: use `data-tip` (tooltip). Rules: `.claude/rules/rava-visual-identity.mdc`.
- MCP server/command name is `rava-crm` (`/rava-crm`); infra names `/opt/crm` and `crm.service` are unchanged. The public domain is `https://crm.hrcore.ir`.

## Email (Exchange / Outlook Web)
Report and login emails are opened in Exchange/OWA by clients (e.g. Yektanet), not just Gmail. Before changing `src/lib/email.ts` / `weekly.ts` or sending any email, read `.claude/rules/email-exchange-compat.mdc`: table-based boxes (no `div` cards), `dir="rtl"` on every element, inline styles only, Jalali dates as `۱۰ آبان ۱۴۰۵` (never slash dates), absolute non-localhost links, PNG logo, always a plain-text part, and send a review copy to the owner and open it in OWA before any client send.

## Performance rules (see `docs/performance-report.md`)
- `GET /api/crm` is the dashboard payload and is re-fetched after every save: **never add unbounded per-row collections to it.** Big/growing data is lazy: project activities (`?scope=activities`), a task's full thread (`?scope=comments`), time entries older than `DASHBOARD_TIME_MONTHS` (`?scope=time&month=`). Use `useLazyList` in the UI.
- New tables need indexes on every FK / soft-delete filter / sort column in `src/db/schema.ts` **and** an idempotent SQL file in `drizzle/` (`CREATE INDEX IF NOT EXISTS`).
- No queries inside loops: batch with `inArray`, join, or group in Maps. Filter dates/months in SQL (`jalaliMonthRange`), not after loading everything.
- Reads must not do per-row writes; recurrence expansion is single-flight + advisory-locked and must stay one query when idle.
- `src/lib/__tests__/performance.test.ts` guards query counts and payload shape; benchmark with `scripts/perf/seed.sql` + `scripts/perf/bench.mjs` (never on production).

## Other conventions
- **Local dev**: `npm run dev` on port 3000. Environment settings are in git-ignored `.env.local`. A password reset stored in `admin_settings` overrides `ADMIN_PASSWORD`; do not assume the environment password works. `.env*` is stripped from the deploy bundle, so it never reaches production. If Turbopack serves stale CSS after edits, restart the dev server (and remove `.next` if it persists).
- UI text and replies to the user are in Persian; dates shown in Shamsi (`src/lib/dates.ts`).
- Dark mode: neutral graphite tokens in `globals.css`; check WCAG contrast for new colors.
- Schema changes: edit `src/db/schema.ts`, run `npx drizzle-kit generate --name <name>`, add any data migration SQL to the generated file; `scripts/deploy.sh` applies it on the server.
- Deploy (default): `bash scripts/quick-sync.sh` — builds locally, rsyncs only changed files, syncs `node_modules` only if `package-lock.json` changed, runs migrations only if `drizzle/` changed, restarts, then checks health + BUILD_ID + public URL. Use `--dry-run` first when unsure; `--no-build` to retry an upload. `scripts/deploy.sh` (full bundle upload) is only for first installs or big dependency jumps. Never build on the server, it also runs a VPN. Pattern from `/Users/omid/My-Business/rava-hr/deploy/pars/03-quick-sync.sh`.

## Files and uploads
- Files live in Postgres (`files.dataUrl`, a base64 data URL), max ~5MB (`MAX_FILE_DATA_URL` in `src/lib/crm.ts`), categories `فایل` / `قرارداد` / `پیوست جلسه`.
- `attach_file` takes inline text/base64: fine for text you write, **never** for real binaries (hundreds of KB of base64 corrupts).
- To attach a file from the user's disk (a .docx/.pdf contract, an image) use the MCP tool `create_upload_link {projectId, category}` and then run the returned `curl -sS -F "file=@<path>" "<url>"`. The link is an HMAC-signed, 15-minute token (`createUploadToken` in `src/lib/auth.ts`, route `src/app/api/upload/[token]/route.ts`, public in `src/proxy.ts`). The JSON answer holds id, size and **sha256**; `read_file` also prints the sha256 in its header, so compare with `shasum -a 256 <file>` to verify the round trip. The category is stored as its index in `FILE_CATEGORIES` (non-ASCII text in a URL path breaks the signature), so keep that list append-only.
- Remove test files with `delete_file` (soft delete, confirm_token) or from the web UI.

## Production and servers (what is not obvious from the code)
- Current production server: `130.185.79.245`, confirmed by the owner on 2026-11-07. Public URL: `https://crm.hrcore.ir`. SSH: `ssh 130.185.79.245` (local alias: `pars-blog`). Do not deploy to the previous server `46.249.99.68` / `relay-46`.
- `scripts/deploy.sh` ships a standalone build to `$DEPLOY_HOST` (default `130.185.79.245`). Deployment paths are `/opt/crm/app`, `/opt/crm/drizzle`, `/opt/crm/.env`; service is `crm.service` on `127.0.0.1:3100`. Check the target service and paths over SSH before deployment. The target needs **Node 22** (PDF.js in `unpdf` needs `Iterator`; Node 20 gives "Iterator is not defined" in `read_file` on PDFs), `poppler-utils` (`pdftotext`, used first for Persian PDFs) and Google Chrome at `CHROME_PATH` (weekly-report PDFs).
- **SSH troubleshooting:** use a real authenticated command, not just a TCP connect test. On 2026-11-08 direct SSH worked while the relay path failed; the live UFW rules included a banbot deny for `46.249.99.68`. Do not assume a historical VPN egress is still allowed. Inspect current rules before changing anything. Reuse an SSH control connection during multi-step maintenance. Historical tunnel routing and IPv4/IPv6 socket issues can also cause banner timeouts; they are not a confirmed explanation for every failure.
- If SSH is unreachable, use the Parspack VNC console. A successful deploy script and HTTP 200 login page are necessary but insufficient: confirm the public main-app assets, authenticated search, and read-only MCP execution. See `deploy/README.md` for the current topology and verification checklist.
- Historical infrastructure: `relay-46` used the Cloudflare Tunnel `asre-de` and `crm.dailyrecipeboxx.com`. Those details do not describe the current server. Verify the current reverse proxy and TLS configuration on the target rather than reusing the former tunnel setup.
- There are no built-in schedulers: emails (reports, login links) are only sent on an explicit action (`send_report`, `send_weekly_report`, portal login), so running a second copy for tests does not double-email clients.
- A full migration package (code, `pg_dump`, service/cron files, `RESTORE.md`) was built on 2026-11-07; restore of the dump was verified (same row counts, same file sha256). Rebuild it with a fresh `pg_dump "$DATABASE_URL"` from `/opt/crm/.env` on the server.

### Production cutover completed 2026-11-08
- `crm.hrcore.ir` now routes to CRM on `130.185.79.245` itself. Previously the edge still proxied to `crm.dailyrecipeboxx.com` on `46.249.99.68`, so successful deployments to Pars did not update the public UI.
- The final source database was restored on Pars; all 23 tables matched by row counts and content hashes. Backups on both hosts: `/opt/crm/backups/move-20261108/`. Keep these for rollback; do not route back to the stale database after new writes.
- Edge container `yektacup_nginx` routes via `172.18.0.1:3100` to `crm-edge.socket` / `crm-edge.service` (systemd-socket-proxyd), then `127.0.0.1:3100` / `crm.service`. UFW permits this private bridge only. CRM remains loopback-bound.
- Persistent edge source: `/root/mohammad/yektacup/crm-hrcore-origin.conf`; its mount is recorded in that directory's `docker-compose.yml`. Current container configuration was copied in and nginx reloaded without recreating unrelated services.
- Verify public application chunks and authenticated search after deployment, not merely `/api/health` and `/login`. Shared login chunks can match across releases while the main app is stale.
- For repeated SSH operations use ControlMaster/ControlPersist to avoid connection rate limits. If direct access to the old host fails, jump through Pars; the reverse direction may be blocked by the SSH banbot.
- The old `crm.service` was stopped and disabled after cutover; retained data is a rollback snapshot, not a live source. Do not restart it or route traffic back without reconciling subsequent production writes.
- Public MCP validation passed on both Bearer and token-URL endpoints: initialize, tools/list (53 tools at that time; 63 after the delete tools), and tools/call list_companies. No write or outbound email was used in the smoke test.
