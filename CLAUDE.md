# پیگیر (Peygir) — rules for working on this codebase

## Every feature must also be exposed through MCP
Whenever a new feature, entity, field or capability is added to the web app, add matching MCP support in the same change:
- Read access (list/get) and create/update tools in `src/lib/mcp.ts`, backed by the shared functions in `src/lib/crm.ts` (never duplicate DB logic in the MCP layer).
- Update the server `instructions` string in `src/lib/mcp.ts` so AI clients know the feature exists and how to use it.
- New date fields accept Jalali or Gregorian via `normalizeDate`; results get `*Jalali` fields via `withJalali`.
- Exception: delete stays web-only (no delete tools over MCP) unless the user explicitly asks otherwise.
- Update the MCP page examples/steps (`src/components/McpSection.tsx`) when the feature changes how people use the AI.
- Test the new tools with real JSON-RPC calls before deploying.

## Other conventions
- UI text and replies to the user are in Persian; dates shown in Shamsi (`src/lib/dates.ts`).
- Dark mode: neutral graphite tokens in `globals.css`; check WCAG contrast for new colors.
- Schema changes: edit `src/db/schema.ts`, run `npx drizzle-kit generate --name <name>`, add any data migration SQL to the generated file; `scripts/deploy.sh` applies it on the server.
- Deploy: `scripts/deploy.sh` (builds locally; never build on the server, it also runs a VPN).
