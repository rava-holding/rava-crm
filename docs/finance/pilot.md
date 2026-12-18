# Finance v1 pilot gates

1. Review baseline first. Run full CI and a production build on the combined tree. Check invoice due totals and final payment reversal even with both flags off. Those accounting fixes apply independently.
2. Back up staging and rehearse restore. Apply through migration 0023 using the normal migrator. Verify SQL grants and that user ID 1 is the intended owner. Stop on any mismatch. Use a restricted runtime role.
3. Build staging with NEXT_PUBLIC_RAVA_FINANCE=1 and set RAVA_FINANCE=1 on the staging server only. Run ledger tests on an isolated disposable database. Test owner, manager, granted reader, revoked reader and client separately.
4. Run node scripts/prepare-ava-finance.mjs on a scratch copy of the workspace skill. Review the diff before packaging. Test Persian ambiguous units, disabled tools, denied reads, replay, timeout after commit and modified preview. Require zero unauthorized writes or disclosures.
5. For each account document a cutoff, compare opening against a statement and reconcile each old payment exactly once. Mark covered only with evidence. Link later eligible receipts. Leave uncertain matches pending. Compare cash, outstanding claims, invoice payments, commissions and balanced entries independently. Review negative and duplicate scenarios with synthetic data before any live pilot.
6. Rehearse disabling server flag first, removing UI flag and rebuilding, restoring prior assistant package and checking legacy flows. Preserve the journal and matching guards. Flag rollback does not remove SQL triggers. Never drop financial history to roll back. Require explicit go-live review.

## Review evidence and limits

- Five scoped suites, 50 passing tests against a disposable PostgreSQL instance. Includes cleared and uncleared cheque returns, commission reversal, role denial, confirmation recovery, stale evidence, opening coverage, historical commission cutoffs, payment pagination, and flag disable/re-enable.
- TypeScript checked on the finance dependency graph. Chromium with simulated API responses at widths 390 and 1440 covered masking, account preview and submit, book isolation and read-only combined mode. MCP tests use real JSON-RPC requests against a disposable database.
- For a returned cheque the owner selects bounce in the web app, specifies payment ID, exact amount and reason, and supplies the original link ID if settled. The preview must match the source. On confirmation, the transaction voids the CRM payment and reverses the linked entry, if any. Resolve dependent entries first. No bank action occurs.
- For older cash receipts, post on the current open day. The source date determines rate eligibility. Review same-day opening evidence manually. Never count a covered payment twice. Reconcile only the explicitly selected payment in each preview.

## Before deployment

Run clean checkout CI, production build and live staging checks with the UI and assistant. Verify backups, opening evidence, rollback and the owner identity. Migration 0023 is pre-release. If applied from an earlier draft, recreate the disposable staging database from the baseline before testing. Do not edit an applied migration on production.

The pilot uses owner-selected matching, full-item barter, cash-only commission rules and project aggregate read grants. Multi-invoice allocation, automatic historical conversion, large-book query optimization and multi-party commissions remain outside the pilot. Summaries read the full book. Do not enable for large books before load testing.
