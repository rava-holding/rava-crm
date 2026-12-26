# Employee benefit credits

The internal dashboard includes **اعتبارات و مزایا**. An authenticated staff member sees their own balance for each source and the transaction history; only the owner (staff ID 1) can select a different member or write. Client accounts and client reports have no benefit endpoint or data.

- Credit and actual consumption are separate append-only entries. A correction creates an opposite entry linked to the original; no edits or deletions are allowed.
- Amounts are integer IRR strings in API/MCP and displayed in tomans. Dates accept Jalali and Gregorian.
- Available credit cannot go below zero. Writes serialize by beneficiary; stable request keys make identical retries safe.
- Allocation is a commitment of employee benefit credit. It does not record cash, goods received, a client balance adjustment, or a duplicate finance posting. On actual barter receipt, record the real received item separately in the existing accounting workflow and record the actual amount used in the benefit ledger.
- Do not put live member names, compensation amounts, or identifiers into migrations, source files, fixtures, PRs or public documentation.

## Deploy and initial allocation

Apply the normal database migration `0025_employee_benefits.sql` before using the new page. Then access the owner's authenticated CRM, open the benefits page, select the verified active member, enter the source, agreed amount, date and description, and confirm once. This is the same operation as `post_benefit` through the authenticated owner MCP endpoint. Use a unique stable key for each authorized allocation, then verify the member's balance with `list_benefits`. No live compensation records are seeded automatically on deployment or on test databases.

MCP tools:
- `list_benefits`: optionally pass `userId` (owner only for other members), `before` for more history.
- `post_benefit`: pass `userId`, `source`, `kind` (grant/spend), `amount` (IRR string), `day`, `description`, and `key`.
- `reverse_benefit`: pass `entryId`, reason as `description`, `day`, `key`.

Only record confirmed benefit assignments or actual consumption. Corrections can fail when reversing a grant would make available credit negative; reverse the dependent consumption first if appropriate and authorized.
