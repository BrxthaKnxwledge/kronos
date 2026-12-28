CREATE TABLE tau_lens_log (
  id integer PRIMARY KEY AUTOINCREMENT,
  ticker text NOT NULL,
  stratum text NOT NULL,
  open_time integer NOT NULL,
  close_time integer NOT NULL,
  floor_strike real NOT NULL,
  logged_at integer NOT NULL,
  secs_left real NOT NULL,
  tau_eff_sec real NOT NULL,
  tau_up_pct real NOT NULL,
  lens_up_pct real,
  brain_prob_up real,
  kronos29_prob_up real,
  market_mid_up real,
  locked_prints_est integer,
  result text,
  expiration_value real,
  graded_at integer,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX tau_lens_log_ticker_stratum ON tau_lens_log (ticker, stratum);
