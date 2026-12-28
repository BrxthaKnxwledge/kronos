ALTER TABLE windows ADD COLUMN fill_status text;
--> statement-breakpoint
ALTER TABLE windows ADD COLUMN fill_ask_depth real;
--> statement-breakpoint
ALTER TABLE windows ADD COLUMN fill_planned_contracts real;
--> statement-breakpoint
ALTER TABLE push_subscriptions ADD COLUMN feed_health integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE push_subscriptions ADD COLUMN snooze_until integer;
--> statement-breakpoint
ALTER TABLE push_subscriptions ADD COLUMN muted_ticker text;
--> statement-breakpoint
ALTER TABLE push_subscriptions ADD COLUMN last_delivery_at integer;
--> statement-breakpoint
ALTER TABLE push_subscriptions ADD COLUMN last_delivery_ok integer;
--> statement-breakpoint
ALTER TABLE push_subscriptions ADD COLUMN last_delivery_status integer;
--> statement-breakpoint
ALTER TABLE push_subscriptions ADD COLUMN last_delivery_error text;
--> statement-breakpoint
ALTER TABLE push_subscriptions ADD COLUMN last_delivery_kind text;
--> statement-breakpoint
CREATE TABLE feed_health (
  feed_key text PRIMARY KEY NOT NULL,
  name text NOT NULL,
  critical integer NOT NULL DEFAULT 0,
  last_ok_at integer,
  failing_since integer,
  last_error_at integer,
  last_error text,
  last_zero_reason text,
  consecutive_failures integer NOT NULL DEFAULT 0,
  checks integer NOT NULL DEFAULT 0,
  failures integer NOT NULL DEFAULT 0,
  updated_at integer NOT NULL
);
