ALTER TABLE windows ADD COLUMN locked_at integer;
--> statement-breakpoint
ALTER TABLE windows ADD COLUMN entry_cost real;
--> statement-breakpoint
UPDATE windows SET locked_at = COALESCE(recorded_at, created_at) WHERE locked_at IS NULL;
--> statement-breakpoint
UPDATE windows SET entry_cost = contracts * ask_dir + fee WHERE trade = 1 AND entry_cost IS NULL AND contracts IS NOT NULL AND fee IS NOT NULL AND ask_dir IS NOT NULL;
--> statement-breakpoint
CREATE TABLE scheduler_state (
  id integer PRIMARY KEY,
  first_started_at integer NOT NULL,
  last_tick_at integer,
  last_ok_at integer,
  last_error text,
  last_note text,
  last_window_ticker text,
  interval_ms integer NOT NULL DEFAULT 60000,
  tick_count integer NOT NULL DEFAULT 0,
  updated_at integer NOT NULL
);
