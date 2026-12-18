# Finance v1 pilot gates

1. Review baseline first. Run full CI and a production build on the combined tree. Check invoice due totals and final payment reversal even with both flags off. Those accounting fixes apply independently.
2. Back up staging and rehearse restore. Apply through migration 0023 using the normal migrator. Verify SQL grants and that user ID 1 is the intended owner. Stop on any mismatch. Use a restricted runtime role.
3. Build staging with NEXT_PUBLIC_RAVA_FINANCE=1 and set RAVA_FINANCE=1 on the staging server only. Run ledger tests on an isolated disposable database. Test owner, manager, granted reader, revoked reader and client separately.
4. Run node scripts/prepare-ava-finance.mjs on a scratch copy of the workspace skill. Review the diff before packaging. Test Persian ambiguous units, disabled tools, denied reads, replay, timeout after commit and modified preview. Require zero unauthorized writes or disclosures.
5. For each account document a cutoff, compare opening against a statement and reconcile each old payment exactly once. Mark covered only with evidence. Link later eligible receipts. Leave uncertain matches pending. Compare cash, outstanding claims, invoice payments, commissions and balanced entries independently. Review negative and duplicate scenarios with synthetic data before any live pilot.
6. Rehearse disabling server flag first, removing UI flag and rebuilding, restoring prior assistant package and checking legacy flows. Preserve the journal and matching guards. Flag rollback does not remove SQL triggers. Never drop financial history to roll back. Require explicit go-live review.

## Remaining release work

Full checkout CI, browser and assistant scenario evaluation, opening reconciliation and recovery rehearsal are pending. Manual matching, full-item barter, cash-only commission rules and project aggregate read grants limit pilot scope. Complete cheque lifecycle, multi-invoice allocation, commission adjustments, historical migration previews, bounded ledger queries and large-book tests before general rollout.
