-- Migration 0020 (Methodology A, audit M9/M10/M18, 2026-12-28):
-- prospective weight-0 shadow log (settlement-shaped + corrected-signs)
-- and server-canonical Quiet counter state. Append-only: no existing
-- table or row is altered, nothing is backfilled.
CREATE TABLE IF NOT EXISTS methodology_shadow_log (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  ticker text NOT NULL,
  kind text NOT NULL,
  stratum text NOT NULL,
  cohort text NOT NULL,
  open_time integer NOT NULL,
  close_time integer NOT NULL,
  floor_strike real NOT NULL,
  logged_at integer NOT NULL,
  logged_minute real NOT NULL,
  secs_left real,
  direction text NOT NULL,
  shadow_prob_up real NOT NULL,
  brain_prob_up real,
  brain_uncapped_prob_up real,
  market_mid_up real,
  detail_json text,
  result text,
  voided_at integer,
  expiration_value real,
  graded_at integer,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS methodology_shadow_log_ticker_kind_stratum
  ON methodology_shadow_log (ticker, kind, stratum);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS methodology_shadow_log_result_close_time
  ON methodology_shadow_log (result, close_time);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS methodology_shadow_log_close_time
  ON methodology_shadow_log (close_time);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS methodology_shadow_log_guard_insert
BEFORE INSERT ON methodology_shadow_log
WHEN NEW.kind NOT IN ('m9-settlement','m10-signs')
  OR NEW.direction NOT IN ('UP','DOWN')
  OR (NEW.result IS NOT NULL AND NEW.result NOT IN ('UP','DOWN'))
  OR NEW.shadow_prob_up < 0 OR NEW.shadow_prob_up > 100
BEGIN SELECT RAISE(ABORT, 'methodology_shadow_log value guard'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS methodology_shadow_log_guard_update
BEFORE UPDATE ON methodology_shadow_log
WHEN NEW.kind NOT IN ('m9-settlement','m10-signs')
  OR NEW.direction NOT IN ('UP','DOWN')
  OR (NEW.result IS NOT NULL AND NEW.result NOT IN ('UP','DOWN'))
  OR NEW.shadow_prob_up < 0 OR NEW.shadow_prob_up > 100
BEGIN SELECT RAISE(ABORT, 'methodology_shadow_log value guard'); END;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS quiet_counter_state (
  ticker text PRIMARY KEY NOT NULL,
  calls integer NOT NULL DEFAULT 0,
  observing integer NOT NULL DEFAULT 0,
  last_state text,
  cohort text NOT NULL,
  first_observed_at integer NOT NULL,
  last_observed_at integer NOT NULL
);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS quiet_counter_state_guard_insert
BEFORE INSERT ON quiet_counter_state
WHEN NEW.calls < 0 OR NEW.observing < 0
  OR (NEW.last_state IS NOT NULL AND NEW.last_state NOT IN ('calling','observing'))
BEGIN SELECT RAISE(ABORT, 'quiet_counter_state value guard'); END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS quiet_counter_state_guard_update
BEFORE UPDATE ON quiet_counter_state
WHEN NEW.calls < 0 OR NEW.observing < 0
  OR (NEW.last_state IS NOT NULL AND NEW.last_state NOT IN ('calling','observing'))
BEGIN SELECT RAISE(ABORT, 'quiet_counter_state value guard'); END;
