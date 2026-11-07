# Rava CRM — rules for working on this codebase

## Every feature must also be exposed through MCP
Whenever a new feature, entity, field or capability is added to the web app, add matching MCP support in the same change:
- Read access (list/get) and create/update tools in `src/lib/mcp.ts`, backed by the shared functions in `src/lib/crm.ts` (never duplicate DB logic in the MCP layer).
- Update the server `instructions` string in `src/lib/mcp.ts` so AI clients know the feature exists and how to use it.
- New date fields accept Jalali or Gregorian via `normalizeDate`; results get `*Jalali` fields via `withJalali`.
- Exception: delete stays web-only (no delete tools over MCP) unless the user explicitly asks otherwise.
- Update the MCP page examples/steps (`src/components/McpSection.tsx`) when the feature changes how people use the AI.
- Test the new tools with real JSON-RPC calls before deploying.

## UI rules
- **Never use the browser's native dropdown** (`<select>`, `<datalist>`, native `<input type="date">` pickers). Always use the project's own components: `src/components/Select.tsx` (`Select` and `ComboInput`) and `JalaliDateInput`. Native dropdowns look different in every browser, ignore the dark theme and break RTL.
- **Header search**: `src/components/GlobalSearch.tsx` lives in the topbar (searches companies, projects, follow-ups, contacts; Persian/Arabic letter and digit normalisation; `⌘/Ctrl+K` focuses it). It takes the already-loaded `data` and an `onPick` callback, so add a new entity to its `Source` type and the `results` memo when a new searchable entity appears.
- Topbar tooltips (`data-tip`) open **downward** (`.topbar [data-tip]::after`), otherwise they are clipped by the top of the viewport.
- The overview has no stat cards and the sidebar has no AI-assistant card (the MCP nav item already leads there); do not re-add them.
- Hours are shown as plain numbers (`12`, `12.5`), never `12:00`; the smallest unit is half an hour (0.5). Use `formatHours` from `src/lib/dates.ts`.

## Brand (Rava family)
- Product is **Rava CRM** (Latin only inside logo/wordmark/title); Persian user copy says «مدیریت فروش» + the client org name, never «راوا».
- Brand files come from `/Users/omid/My-Business/rava-brand`: run `bash scripts/brand/apply-rava-brand.sh` to refresh `brand/rava/`, `public/brand/`, `src/app/icon.svg`. **Never edit those by hand**; change the brand repo, rebuild, re-sync.
- Colors only through tokens (`var(--brand-primary)`, `--brand-soft`, `--chart-1…`, `--success`…). No raw hex in components; server-side strings (email, PDF, SVG charts) read `C` from `src/lib/brand.ts` (from `tokens.json`). Coral is only for tiny "human" dots; success = `success` token + check icon, never the brand green.
- Loader = `<Loader />` (rava-inline), no generic spinners. No native `title=`: use `data-tip` (tooltip). Rules: `.claude/rules/rava-visual-identity.mdc`.
- MCP server/command name is `rava-crm` (`/rava-crm`); infra names `/opt/crm` and `crm.service` are unchanged. The public domain is `https://crm.hrcore.ir`.

## Email (Exchange / Outlook Web)
Report and login emails are opened in Exchange/OWA by clients (e.g. Yektanet), not just Gmail. Before changing `src/lib/email.ts` / `weekly.ts` or sending any email, read `.claude/rules/email-exchange-compat.mdc`: table-based boxes (no `div` cards), `dir="rtl"` on every element, inline styles only, Jalali dates as `۱۰ آبان ۱۴۰۵` (never slash dates), absolute non-localhost links, PNG logo, always a plain-text part, and send a review copy to the owner and open it in OWA before any client send.

## Other conventions
- **Local dev**: `npm run dev` on port 3000 (`.claude/launch.json` name `crm`). The local login password is `ADMIN_PASSWORD` in `.env.local` (git-ignored; set to `admin` locally). `.env*` is stripped from the deploy bundle, so it never reaches production. If Turbopack serves stale CSS after edits, restart the dev server (and remove `.next` if it persists).
- UI text and replies to the user are in Persian; dates shown in Shamsi (`src/lib/dates.ts`).
- Dark mode: neutral graphite tokens in `globals.css`; check WCAG contrast for new colors.
- Schema changes: edit `src/db/schema.ts`, run `npx drizzle-kit generate --name <name>`, add any data migration SQL to the generated file; `scripts/deploy.sh` applies it on the server.
- Deploy: `scripts/deploy.sh` (builds locally; never build on the server, it also runs a VPN).

## Files and uploads
- Files live in Postgres (`files.dataUrl`, a base64 data URL), max ~5MB (`MAX_FILE_DATA_URL` in `src/lib/crm.ts`), categories `فایل` / `قرارداد` / `پیوست جلسه`.
- `attach_file` takes inline text/base64: fine for text you write, **never** for real binaries (hundreds of KB of base64 corrupts).
- To attach a file from the user's disk (a .docx/.pdf contract, an image) use the MCP tool `create_upload_link {projectId, category}` and then run the returned `curl -sS -F "file=@<path>" "<url>"`. The link is an HMAC-signed, 15-minute token (`createUploadToken` in `src/lib/auth.ts`, route `src/app/api/upload/[token]/route.ts`, public in `src/proxy.ts`). The JSON answer holds id, size and **sha256**; `read_file` also prints the sha256 in its header, so compare with `shasum -a 256 <file>` to verify the round trip. The category is stored as its index in `FILE_CATEGORIES` (non-ASCII text in a URL path breaks the signature), so keep that list append-only.
- The web app has no delete-over-MCP; remove test files from the web UI or the DB.

## Production and servers (what is not obvious from the code)
- Current production server: `130.185.79.245`, confirmed by the owner on 2026-11-07. Public URL: `https://crm.hrcore.ir`. SSH: `ssh 130.185.79.245` (local alias: `pars-blog`). Do not deploy to the previous server `46.249.99.68` / `relay-46`.
- `scripts/deploy.sh` ships a standalone build to `$DEPLOY_HOST` (default `130.185.79.245`). Deployment paths are `/opt/crm/app`, `/opt/crm/drizzle`, `/opt/crm/.env`; service is `crm.service` on `127.0.0.1:3100`. Check the target service and paths over SSH before deployment. The target needs **Node 22** (PDF.js in `unpdf` needs `Iterator`; Node 20 gives "Iterator is not defined" in `read_file` on PDFs), `poppler-utils` (`pdftotext`, used first for Persian PDFs) and Google Chrome at `CHROME_PATH` (weekly-report PDFs).
- **Deploy over SSH needs a clean network path.** The firewall (Parspack panel, default policy DROP) allows TCP 22 only from the IPs listed there; the owner's stable egress IP is `46.249.99.68` (the proxy/tunnel exit). Troubleshooting from 2026-11-07: (1) the owner's tunnel app had an IP rule `130.185.0.0/15` that made every TCP connect to the server "succeed" locally (even closed ports) and never return the SSH banner, so `ssh` failed with "Connection timed out during banner exchange". Remove that rule; with it gone SSH goes out with `46.249.99.68` and works. (2) Do not add extra ports via a `ssh.socket` override with a bare `ListenStream=22`: it binds IPv6 only and IPv4 then answers RST. Ubuntu's `ssh.socket` ignores `Port` in `sshd_config`; the default `0.0.0.0:22` + `[::]:22` must stay. (3) A "succeeded" from `nc`/`ssh -v` "Connection established" proves nothing while a TUN proxy is active; check the banner (`ssh -v`) or `tcpdump -ni any 'tcp port 22'` on the server.
- If SSH is unreachable, use the Parspack VNC console (paste commands with its **Paste** button; typing long lines garbles them). Deploy is only done when `scripts/deploy.sh` ends with `{"ok":true} deployed`; then check `https://crm.hrcore.ir/login` returns 200.
- Historical infrastructure: `relay-46` used the Cloudflare Tunnel `asre-de` and `crm.dailyrecipeboxx.com`. Those details do not describe the current server. Verify the current reverse proxy and TLS configuration on the target rather than reusing the former tunnel setup.
- There are no built-in schedulers: emails (reports, login links) are only sent on an explicit action (`send_report`, `send_weekly_report`, portal login), so running a second copy for tests does not double-email clients.
- A full migration package (code, `pg_dump`, service/cron files, `RESTORE.md`) was built on 2026-11-07; restore of the dump was verified (same row counts, same file sha256). Rebuild it with a fresh `pg_dump "$DATABASE_URL"` from `/opt/crm/.env` on the server.
