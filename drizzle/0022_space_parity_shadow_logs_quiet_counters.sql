-- Migration 0022 (Space parity, 2026-12-28): additive only.
-- Brings a pre-parity standalone database (through 0021) to the Kronos
-- Space schema: the six Space tables the repo lacked
-- (coverage/factor16/factor4_coverage/settlement/signcheck shadow logs
-- + quiet_counters, in their final Space form incl. Gate E2
-- market_ask_up/market_ask_down), plus windows.missed_reason and
-- shadow_version on quiet_zone_log / radar_shadow_log / tau_lens_log.
-- Existing repo tables/columns/rows are untouched (retained for
-- migration safety, unused by the Space brain); nothing is backfilled,
-- merged, or imported — the standalone record stays its own, separate
-- from the canonical Space record. New shadow_version/missed_reason
-- values on old rows stay null, never invented.
ALTER TABLE windows ADD COLUMN missed_reason text;
--> statement-breakpoint
ALTER TABLE quiet_zone_log ADD COLUMN shadow_version text;
--> statement-breakpoint
ALTER TABLE radar_shadow_log ADD COLUMN shadow_version text;
--> statement-breakpoint
ALTER TABLE tau_lens_log ADD COLUMN shadow_version text;
--> statement-breakpoint
CREATE TABLE coverage_shadow_log (
  id integer PRIMARY KEY AUTOINCREMENT,
  ticker text NOT NULL,
  open_time integer NOT NULL,
  close_time integer NOT NULL,
  floor_strike real NOT NULL,
  recorded_at integer NOT NULL,
  record_minute real NOT NULL,
  late integer NOT NULL DEFAULT 0,
  direction text NOT NULL,
  shadow_direction text NOT NULL,
  quiet integer NOT NULL DEFAULT 0,
  live_uncapped_prob_up real NOT NULL,
  live_capped_prob_up real NOT NULL,
  shadow_uncapped_prob_up real NOT NULL,
  shadow_capped_prob_up real NOT NULL,
  market_mid_up real,
  market_ask_up real,
  market_ask_down real,
  coverage real NOT NULL,
  available_non_f1_weight real NOT NULL,
  total_non_f1_weight real NOT NULL,
  available_base_weight real NOT NULL,
  adj_score real NOT NULL,
  scaled_adj_score real NOT NULL,
  shadow_version text NOT NULL,
  result text,
  expiration_value real,
  graded_at integer,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX coverage_shadow_log_ticker ON coverage_shadow_log (ticker);
--> statement-breakpoint
CREATE INDEX coverage_shadow_log_close_time_idx ON coverage_shadow_log (close_time);
--> statement-breakpoint
CREATE INDEX coverage_shadow_log_result_close_time_idx ON coverage_shadow_log (result, close_time);
--> statement-breakpoint
CREATE TABLE factor16_shadow_log (
  id integer PRIMARY KEY AUTOINCREMENT,
  ticker text NOT NULL,
  open_time integer NOT NULL,
  close_time integer NOT NULL,
  floor_strike real NOT NULL,
  recorded_at integer NOT NULL,
  record_minute real NOT NULL,
  late integer NOT NULL DEFAULT 0,
  status text NOT NULL,
  unavailable_reason text,
  direction text NOT NULL,
  shadow_direction text,
  quiet integer NOT NULL DEFAULT 0,
  live_uncapped_prob_up real NOT NULL,
  live_capped_prob_up real NOT NULL,
  shadow_uncapped_prob_up real,
  shadow_capped_prob_up real,
  market_mid_up real,
  market_ask_up real,
  market_ask_down real,
  coverage real NOT NULL,
  available_non_f1_weight real NOT NULL,
  total_non_f1_weight real NOT NULL,
  available_base_weight real NOT NULL,
  adj_score real NOT NULL,
  shadow_adj_score real,
  factor16_score real,
  factor16_available integer NOT NULL DEFAULT 0,
  shadow_version text NOT NULL,
  result text,
  expiration_value real,
  graded_at integer,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX factor16_shadow_log_ticker ON factor16_shadow_log (ticker);
--> statement-breakpoint
CREATE INDEX factor16_shadow_log_close_time_idx ON factor16_shadow_log (close_time);
--> statement-breakpoint
CREATE INDEX factor16_shadow_log_result_close_time_idx ON factor16_shadow_log (result, close_time);
--> statement-breakpoint
CREATE TABLE factor4_coverage_shadow_log (
  id integer PRIMARY KEY AUTOINCREMENT,
  ticker text NOT NULL,
  open_time integer NOT NULL,
  close_time integer NOT NULL,
  floor_strike real NOT NULL,
  recorded_at integer NOT NULL,
  record_minute real NOT NULL,
  late integer NOT NULL DEFAULT 0,
  status text NOT NULL,
  unavailable_reason text,
  direction text NOT NULL,
  shadow_direction text,
  quiet integer NOT NULL DEFAULT 0,
  live_uncapped_prob_up real NOT NULL,
  live_capped_prob_up real NOT NULL,
  shadow_uncapped_prob_up real,
  shadow_capped_prob_up real,
  market_mid_up real,
  market_ask_up real,
  market_ask_down real,
  coverage real NOT NULL,
  available_non_f1_weight real NOT NULL,
  total_non_f1_weight real NOT NULL,
  available_base_weight real NOT NULL,
  shadow_available_base_weight real NOT NULL,
  coverage_floor real NOT NULL,
  adj_score real NOT NULL,
  shadow_adj_score real,
  factor4_live_score real,
  factor4_shadow_score real,
  factor4_available integer NOT NULL DEFAULT 0,
  current_imbalance real,
  prior_snapshot_id integer,
  prior_snapshot_taken_at integer,
  prior_snapshot_age_sec real,
  prior_imbalance real,
  shadow_version text NOT NULL,
  result text,
  expiration_value real,
  graded_at integer,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX factor4_coverage_shadow_log_ticker ON factor4_coverage_shadow_log (ticker);
--> statement-breakpoint
CREATE INDEX factor4_coverage_shadow_log_close_time_idx ON factor4_coverage_shadow_log (close_time);
--> statement-breakpoint
CREATE INDEX factor4_coverage_shadow_log_result_close_time_idx ON factor4_coverage_shadow_log (result, close_time);
--> statement-breakpoint
CREATE TABLE settlement_shadow_log (
  id integer PRIMARY KEY AUTOINCREMENT,
  ticker text NOT NULL,
  open_time integer NOT NULL,
  close_time integer NOT NULL,
  floor_strike real NOT NULL,
  recorded_at integer NOT NULL,
  record_minute real NOT NULL,
  late integer NOT NULL DEFAULT 0,
  status text NOT NULL,
  unavailable_reason text,
  direction text NOT NULL,
  shadow_direction text,
  quiet integer NOT NULL DEFAULT 0,
  live_uncapped_prob_up real NOT NULL,
  live_capped_prob_up real NOT NULL,
  shadow_uncapped_prob_up real,
  shadow_capped_prob_up real,
  market_mid_up real,
  market_ask_up real,
  market_ask_down real,
  coverage real NOT NULL,
  available_non_f1_weight real NOT NULL,
  total_non_f1_weight real NOT NULL,
  available_base_weight real NOT NULL,
  adj_score real NOT NULL,
  shadow_adj_score real,
  forecast_avg real,
  tau_eff_sec real,
  sigma_avg_pct real,
  drift_pct_min real,
  locked_prints_est integer,
  locked_avg_est real,
  spread_usd real,
  shadow_version text NOT NULL,
  result text,
  expiration_value real,
  graded_at integer,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX settlement_shadow_log_ticker ON settlement_shadow_log (ticker);
--> statement-breakpoint
CREATE INDEX settlement_shadow_log_close_time_idx ON settlement_shadow_log (close_time);
--> statement-breakpoint
CREATE INDEX settlement_shadow_log_result_close_time_idx ON settlement_shadow_log (result, close_time);
--> statement-breakpoint
CREATE TABLE signcheck_shadow_log (
  id integer PRIMARY KEY AUTOINCREMENT,
  ticker text NOT NULL,
  open_time integer NOT NULL,
  close_time integer NOT NULL,
  floor_strike real NOT NULL,
  recorded_at integer NOT NULL,
  record_minute real NOT NULL,
  late integer NOT NULL DEFAULT 0,
  status text NOT NULL,
  unavailable_reason text,
  direction text NOT NULL,
  shadow_direction text,
  quiet integer NOT NULL DEFAULT 0,
  live_uncapped_prob_up real NOT NULL,
  live_capped_prob_up real NOT NULL,
  shadow_uncapped_prob_up real,
  shadow_capped_prob_up real,
  market_mid_up real,
  market_ask_up real,
  market_ask_down real,
  coverage real NOT NULL,
  available_non_f1_weight real NOT NULL,
  total_non_f1_weight real NOT NULL,
  available_base_weight real NOT NULL,
  adj_score real NOT NULL,
  shadow_adj_score real,
  live_buyers_pct real,
  corrected_buyers_pct real,
  corrections_json text,
  rss_tone_live real,
  rss_tone_corrected real,
  shadow_version text NOT NULL,
  result text,
  expiration_value real,
  graded_at integer,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX signcheck_shadow_log_ticker ON signcheck_shadow_log (ticker);
--> statement-breakpoint
CREATE INDEX signcheck_shadow_log_close_time_idx ON signcheck_shadow_log (close_time);
--> statement-breakpoint
CREATE INDEX signcheck_shadow_log_result_close_time_idx ON signcheck_shadow_log (result, close_time);
--> statement-breakpoint
CREATE TABLE quiet_counters (
  id integer PRIMARY KEY AUTOINCREMENT,
  ticker text NOT NULL,
  open_time integer NOT NULL,
  close_time integer NOT NULL,
  calls integer NOT NULL DEFAULT 0,
  observing integer NOT NULL DEFAULT 0,
  observations integer NOT NULL DEFAULT 0,
  last_category text,
  counter_version text NOT NULL,
  updated_at integer NOT NULL,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX quiet_counters_ticker ON quiet_counters (ticker);
--> statement-breakpoint
CREATE INDEX quiet_counters_close_time_idx ON quiet_counters (close_time);
