CREATE TABLE push_config (
  id integer PRIMARY KEY AUTOINCREMENT,
  public_key text NOT NULL,
  private_key text NOT NULL,
  created_at integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE push_subscriptions (
  id integer PRIMARY KEY AUTOINCREMENT,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  open_url text NOT NULL,
  icon_url text,
  minute5 integer NOT NULL DEFAULT 1,
  flip integer NOT NULL DEFAULT 1,
  quiet integer NOT NULL DEFAULT 1,
  created_at integer NOT NULL,
  updated_at integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE push_alert_log (
  id integer PRIMARY KEY AUTOINCREMENT,
  event_key text NOT NULL UNIQUE,
  ticker text NOT NULL,
  kind text NOT NULL,
  sent_at integer NOT NULL
);
