-- Migration 0018 (audit 2026-12-28, K1/K3-server): record-integrity guards,
-- indexes, and provenance columns. Old migrations are NOT rewritten:
-- 0011 backfilled locked_at/entry_cost and 0002 dropped scaffold tables;
-- both are history. Rows whose lock receipt may have been backfilled by
-- 0011 are labeled 'legacy-backfilled-or-unknown' below instead of being
-- silently presented as captured. New rows are stamped 'captured' by code.
-- SQLite cannot add CHECK constraints to an existing table without a
-- destructive rebuild, so value guards are BEFORE INSERT/UPDATE triggers
-- that RAISE(ABORT) on invalid status/direction/probability/stake/trade/
-- result values (schema.ts declares the same checks for fresh databases).
ALTER TABLE windows ADD COLUMN gate_version text;
--> statement-breakpoint
ALTER TABLE windows ADD COLUMN lock_receipt_source text;
--> statement-breakpoint
ALTER TABLE quiet_zone_log ADD COLUMN voided_at integer;
--> statement-breakpoint
ALTER TABLE radar_shadow_log ADD COLUMN voided_at integer;
--> statement-breakpoint
ALTER TABLE tau_lens_log ADD COLUMN voided_at integer;
--> statement-breakpoint
UPDATE windows SET lock_receipt_source = 'captured'
  WHERE lock_receipt_source IS NULL AND factor_inputs_json IS NOT NULL;
--> statement-breakpoint
UPDATE windows SET lock_receipt_source = 'legacy-backfilled-or-unknown'
  WHERE lock_receipt_source IS NULL AND locked_at IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS windows_status_close_time ON windows (status, close_time);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS windows_close_time ON windows (close_time);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS windows_late_status ON windows (late, status);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS snapshots_taken_at ON snapshots (taken_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS quiet_zone_log_result_close_time ON quiet_zone_log (result, close_time);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS quiet_zone_log_close_time ON quiet_zone_log (close_time);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS radar_shadow_log_result_close_time ON radar_shadow_log (result, close_time);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS radar_shadow_log_close_time ON radar_shadow_log (close_time);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS tau_lens_log_ticker_stratum ON tau_lens_log (ticker, stratum);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tau_lens_log_result_close_time ON tau_lens_log (result, close_time);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tau_lens_log_close_time ON tau_lens_log (close_time);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS push_alert_log_ticker ON push_alert_log (ticker);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS windows_value_guard_insert
BEFORE INSERT ON windows
WHEN NEW.status NOT IN ('pending','graded','missed','void')
  OR (NEW.direction IS NOT NULL AND NEW.direction NOT IN ('UP','DOWN'))
  OR (NEW.result IS NOT NULL AND NEW.result NOT IN ('UP','DOWN'))
  OR (NEW.prob_dir IS NOT NULL AND (NEW.prob_dir < 0 OR NEW.prob_dir > 100))
  OR (NEW.prob_up IS NOT NULL AND (NEW.prob_up < 0 OR NEW.prob_up > 100))
  OR NEW.stake < 0
  OR NEW.trade NOT IN (0,1)
  OR NEW.late NOT IN (0,1)
BEGIN SELECT RAISE(ABORT, 'windows value guard'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS windows_value_guard_update
BEFORE UPDATE ON windows
WHEN NEW.status NOT IN ('pending','graded','missed','void')
  OR (NEW.direction IS NOT NULL AND NEW.direction NOT IN ('UP','DOWN'))
  OR (NEW.result IS NOT NULL AND NEW.result NOT IN ('UP','DOWN'))
  OR (NEW.prob_dir IS NOT NULL AND (NEW.prob_dir < 0 OR NEW.prob_dir > 100))
  OR (NEW.prob_up IS NOT NULL AND (NEW.prob_up < 0 OR NEW.prob_up > 100))
  OR NEW.stake < 0
  OR NEW.trade NOT IN (0,1)
  OR NEW.late NOT IN (0,1)
BEGIN SELECT RAISE(ABORT, 'windows value guard'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS quiet_zone_log_result_guard_insert
BEFORE INSERT ON quiet_zone_log
WHEN NEW.result IS NOT NULL AND NEW.result NOT IN ('UP','DOWN')
BEGIN SELECT RAISE(ABORT, 'quiet_zone_log result guard'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS quiet_zone_log_result_guard_update
BEFORE UPDATE ON quiet_zone_log
WHEN NEW.result IS NOT NULL AND NEW.result NOT IN ('UP','DOWN')
BEGIN SELECT RAISE(ABORT, 'quiet_zone_log result guard'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS radar_shadow_log_result_guard_insert
BEFORE INSERT ON radar_shadow_log
WHEN NEW.result IS NOT NULL AND NEW.result NOT IN ('UP','DOWN')
BEGIN SELECT RAISE(ABORT, 'radar_shadow_log result guard'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS radar_shadow_log_result_guard_update
BEFORE UPDATE ON radar_shadow_log
WHEN NEW.result IS NOT NULL AND NEW.result NOT IN ('UP','DOWN')
BEGIN SELECT RAISE(ABORT, 'radar_shadow_log result guard'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS tau_lens_log_result_guard_insert
BEFORE INSERT ON tau_lens_log
WHEN NEW.result IS NOT NULL AND NEW.result NOT IN ('UP','DOWN')
BEGIN SELECT RAISE(ABORT, 'tau_lens_log result guard'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS tau_lens_log_result_guard_update
BEFORE UPDATE ON tau_lens_log
WHEN NEW.result IS NOT NULL AND NEW.result NOT IN ('UP','DOWN')
BEGIN SELECT RAISE(ABORT, 'tau_lens_log result guard'); END;
