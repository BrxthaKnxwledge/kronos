# Migrations — history is append-only

Never edit or rewrite an applied migration. In particular:

- `0002_kronos_windows.sql` drops the scaffold `entries` tables
  unconditionally. It is history; do not "fix" it in place.
- `0011_lock_receipt_scheduler.sql` backfilled `locked_at` from
  `recorded_at`/`created_at` and `entry_cost` from a formula. Those legacy
  receipts are indistinguishable from captured ones at the value level, so
  migration `0019` labels pre-receipt rows
  `lock_receipt_source = 'legacy-backfilled-or-unknown'` and rows with a
  point-in-time receipt `'captured'`. New rows are stamped `'captured'` by
  the recording code. History is labeled, never rewritten.

`0019_record_integrity_indexes.sql` adds provenance/cohort columns
(`gate_version`, `lock_receipt_source`, shadow `voided_at`), the indexes
the poll/grading queries need, the tau `(ticker, stratum)` unique index
in schema parity with 0008, and value-guard triggers (SQLite cannot add
CHECKs to an existing table without a destructive rebuild; `schema.ts`
declares the same checks for fresh databases).

Known dead/duplicated schema kept deliberately (audit L5, held): the tau
log's `kronos29_prob_up` duplicates `brain_prob_up` at write time, the
scaffold `entries` migrations remain in history, and `push_config`'s
singleton shape is enforced by application code rather than a database
constraint. Dropping columns/tables or rebuilding tables to remove them
would touch recorded history for cosmetic gain, so they stay until a
separately approved schema migration. Likewise the client imports pure
helpers from `server/src/audit.ts`; that coupling is documented and
intentionally not refactored in passing.
