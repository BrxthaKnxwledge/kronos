ALTER TABLE push_subscriptions ADD COLUMN owner_token_hash text;
--> statement-breakpoint
ALTER TABLE push_alert_log ADD COLUMN status text NOT NULL DEFAULT 'sent';
--> statement-breakpoint
ALTER TABLE push_alert_log ADD COLUMN attempts integer NOT NULL DEFAULT 1;
