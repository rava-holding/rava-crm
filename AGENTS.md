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

## Hard Business Rule (P0): Personal Workspace Privacy

The CRM has two owner workspaces on `followups`: **BUSINESS** (default) and **PERSONAL** (owner-private life tasks). PERSONAL data is strictly internal—like execution-team identities in client reports.

1. **Default BUSINESS:** Every row defaults to `BUSINESS`. Standalone tasks without `companyId`/`projectId` are not personal until the owner migrates or creates them in the personal workspace.
2. **PERSONAL invariants (server):** `projectId` and `companyId` must be null; `sharedWithClient` must be false; parent and child share the same `workspaceType`. Enforced via `applyPersonalInvariants()` in `src/lib/crm.ts`, `followupValues`, and DB CHECK constraints.
3. **Never expose PERSONAL in client-facing channels:** client portal (`/api/client/*`), `sharedTasks`, `buildClientReport` / `getClientReport`, weekly/PDF reports, MCP report preview/send tools, company open-task SQL aggregates, or future client exports.
4. **Enforce on the server** in `portal.ts` / `crm.ts`—UI filtering alone is insufficient. `listFollowups` defaults to `BUSINESS`.
5. **Owner/admin + MCP** may read/write PERSONAL via admin API and MCP with `workspaceType: PERSONAL`. Omitting `workspaceType` on `list_followups` returns BUSINESS-only; pass `workspaceType: ALL` for both workspaces (sidebar «همه»). Do not mention personal task titles in client emails or report drafts.
6. **Global search:** In BUSINESS mode, PERSONAL titles must not appear (`GlobalSearch` + active workspace).
7. **Logging:** Avoid logging full PERSONAL titles in shared production logs; prefer IDs where possible.
8. **Accounting:** PERSONAL finance fields (Phase 2+) must never flow into `accounting.ts` or client money summaries.
9. **Migration:** Promoting tasks to PERSONAL requires owner-confirmed UI or explicit MCP `migrate_followup_workspace`—no automatic heuristics.
10. **Regression tests:** Maintain `src/lib/__tests__/personal-task-privacy.test.ts` with `npm test`. Every personal-workspace UI capability ships with matching MCP tools in the same change (`CLAUDE.md` MCP parity rule).
