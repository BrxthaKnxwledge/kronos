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
