# Rava CRM — Agent Instructions

See `CLAUDE.md` for full repository conventions (MCP parity, UI rules, Rava brand tokens, Exchange/OWA email rules, database migrations, and deployment).

## Hard Business Rule (P0): Confidentiality of Rava Execution Team Identities

**The identities of Rava's execution team members are strictly internal company data and MUST NEVER appear in any client-facing or client-accessible report, export, API response, or UI.**

### Non-negotiable requirements
1. **No team member fields in client outputs:** Never expose `person`, `byPerson`, `سهم هر نفر`, `به تفکیک نفر`, `نفر`, or internal `team`-side `assignee` in any client output across all periods (`week`, `month`, `quarter`, `all`, `custom`).
2. **All client-facing channels covered:** This applies to PDFs (`src/lib/pdf.ts`), emails & plain-text summaries (`src/lib/weekly.ts`, `src/lib/email.ts`), client report previews (`GET /api/report` without `internal=1`, `src/components/ReportModal.tsx`, MCP `preview_report` / `preview_weekly_report`), the client portal (`GET /api/client/report`, `src/components/ClientPortal.tsx`), and any future Excel, CSV, webhook, or download exports.
3. **Server-side enforcement (defense in depth):** Never rely on UI hiding alone. Always construct or sanitize client-facing payloads on the server using `buildClientReport()` / `toClientReport()` / `getClientReport()` / `sharedTasks()` in `src/lib/portal.ts`.
4. **Internal managerial views and DB stay intact:** Do NOT alter or drop `time_entries.person`, `followups.assignee`, internal `get_time_summary` / `list_time_entries` MCP tools, `HoursSection`, `CompanyPortalPanel`, or `CompanyReportsPage` (`GET /api/report?...&internal=1`).
5. **Comments & descriptions:** Owner-side report comments shown to clients use `OWNER_NAME` (`getClientReport` normalizes `authorKind === "owner"`). Do not write internal team member names into client-facing `time_entries.description`, selected `activityIds` notes, or `sharedWithClient` task titles.
6. **Regression tests required:** Any change to reports, portal endpoints, exports, or MCP report tools must preserve and pass `src/lib/__tests__/client-report-privacy.test.ts` (`npm test`).
7. **Never send client emails unapproved:** Always generate/send review copies (`onlyToOwner: true` or local/read-only inspection) and obtain explicit owner approval before emailing any client.
