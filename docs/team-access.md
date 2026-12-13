# Internal accounts and task notifications

## Rollout

1. Take a database backup and rehearse the upgrade on an isolated copy. Apply the numbered SQL migrations in filename order, including both 0020 files, with the deployment migration runner. Run 0021 in a single transaction with permission to create the `crm_scope` schema. Deploy the application in the same maintenance window. Keep staff invitations closed until the owner has checked the migrated data.
2. Keep the existing password, `SESSION_SECRET`, owner recovery address, `OWNER_NAME` and `MCP_TOKEN`. Account 1 is the protected owner. Sign in with the current password and an empty email or the configured owner address. Existing internal sessions are retired. Client sessions and client login links are independent. Regenerate outstanding upload links.
3. Check that the owner's tasks, categories, pinned dates, snoozes, existing notes and client time totals match. Company note text moves to private owner notes linked to the company. Original legacy project activities of kind یادداشت remain owner-only until explicitly released. Other business activity stays visible to people with project access.
4. In کاربران و نقش‌ها, review the owner-only queues. Linking old textual assignees and time entries preserves labels, sends no assignment notifications and keeps unknown historical creators unknown. Check the recipient's project rights before assigning a live task.
5. Check the public HTTPS `APP_URL` and configured SMTP service using a controlled internal mailbox. Invite a user with an explicit role and scope. Invitation links expire in 24 hours, password resets in 30 minutes. Each is single-use. A replacement revokes the previous link. No staff account or external email is created by the migration.
6. Verify two independent logins, private notes and selective sharing, a task assignment and completion, and one report preview. Review customer-facing free text for aliases or unusual spellings before sending. The server masks known names and email addresses. Report rows keep original IDs for existing comment threads. Public totals include all contributors. The owner remains the public author of owner-side replies.

## Access rules

- For each row, use the project role first, followed by company and then global. A narrower grant replaces the broader permissions for its scope. The global and company scopes include future projects. Standalone business rows require global permissions. Full team administration requires all business permissions in one global grant. Managers cannot alter the owner or their own access.
- Keep shared database operations inside `withStaff` on internal HTTP routes or `inTool` on MCP calls. These bind a transaction to the active account and select scoped views for ORM queries. Write triggers validate the previous and proposed targets. The two insert views exist for columns calculated by the read views. Do not query these views for lists. Avoid schema-qualified public reads in staff handlers. Unscoped access is reserved for authentication, dedicated client endpoints, migrations and trusted jobs.
- A personal workspace is per account. Independent notes start private even when linked to a project. Sharing grants read-only access to the named recipients while the corresponding project or company access remains valid. Internal task comments follow task visibility. Client users never receive staff notifications.
- Each member can create, rotate or revoke their own MCP key. Save a newly issued key once. The existing server key remains owner-only. Suspension removes member sessions, active links and keys. Reassigning open business tasks is a separate action. Historical work remains attached to its original account.
- Notifications are created in the same transaction as the task change. Queries join to currently visible tasks. The active browser polls every 30 seconds and on return to the tab. Read state is stored per recipient. The team access history omits private sharing events.

## Recovery

Before a migration commits, roll back the transaction on error. If a rollback is needed after activation, stop traffic and jobs, preserve a complete copy of the upgraded database, and disable staff access. Do not point the previous single-user build at the multi-user database. It cannot isolate accounts. Restore the pre-upgrade backup into a separate instance and verify the owner and client paths before routing traffic. Reconcile any changes made after the backup from the preserved copy before enabling writes. Prefer a forward fix once production members have contributed private content.

## Verification

Run `npm run typecheck`, `npm run lint`, `npm test` with a disposable `TEST_DATABASE_URL`, and `npm run build`. The team integration tests use synthetic identities, mock invitation delivery and exercise authenticated web and MCP routes. No live customer delivery is required.
