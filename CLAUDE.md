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
- Hours are shown as plain numbers (`12`, `12.5`), never `12:00`; the smallest unit is half an hour (0.5). Use `formatHours` from `src/lib/dates.ts`.

## Brand (Rava family)
- Product is **Rava CRM** (Latin only inside logo/wordmark/title); Persian user copy says «مدیریت فروش» + the client org name, never «راوا».
- Brand files come from `/Users/omid/My-Business/rava-brand`: run `bash scripts/brand/apply-rava-brand.sh` to refresh `brand/rava/`, `public/brand/`, `src/app/icon.svg`. **Never edit those by hand**; change the brand repo, rebuild, re-sync.
- Colors only through tokens (`var(--brand-primary)`, `--brand-soft`, `--chart-1…`, `--success`…). No raw hex in components; server-side strings (email, PDF, SVG charts) read `C` from `src/lib/brand.ts` (from `tokens.json`). Coral is only for tiny "human" dots; success = `success` token + check icon, never the brand green.
- Loader = `<Loader />` (rava-inline), no generic spinners. No native `title=`: use `data-tip` (tooltip). Rules: `.claude/rules/rava-visual-identity.mdc`.
- MCP server/command name is `rava-crm` (`/rava-crm`); infra names (`/opt/crm`, `crm.service`, crm.dailyrecipeboxx.com) intentionally unchanged.

## Email (Exchange / Outlook Web)
Report and login emails are opened in Exchange/OWA by clients (e.g. Yektanet), not just Gmail. Before changing `src/lib/email.ts` / `weekly.ts` or sending any email, read `.claude/rules/email-exchange-compat.mdc`: table-based boxes (no `div` cards), `dir="rtl"` on every element, inline styles only, Jalali dates as `۱۰ آبان ۱۴۰۵` (never slash dates), absolute non-localhost links, PNG logo, always a plain-text part, and send a review copy to the owner and open it in OWA before any client send.

## Other conventions
- UI text and replies to the user are in Persian; dates shown in Shamsi (`src/lib/dates.ts`).
- Dark mode: neutral graphite tokens in `globals.css`; check WCAG contrast for new colors.
- Schema changes: edit `src/db/schema.ts`, run `npx drizzle-kit generate --name <name>`, add any data migration SQL to the generated file; `scripts/deploy.sh` applies it on the server.
- Deploy: `scripts/deploy.sh` (builds locally; never build on the server, it also runs a VPN).
