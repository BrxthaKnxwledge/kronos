-- Gate E2 (Space parity 2026-12-28): symmetric UP/DOWN ask storage on
-- shadow logs. Additive nullable columns; pre-E2 rows stay null/unpriced,
-- never backfilled, DOWN ask never derived as 100 - UP ask.
ALTER TABLE `radar_shadow_log` ADD `market_ask_up` real;--> statement-breakpoint
ALTER TABLE `radar_shadow_log` ADD `market_ask_down` real;--> statement-breakpoint
ALTER TABLE `methodology_shadow_log` ADD `market_ask_up` real;--> statement-breakpoint
ALTER TABLE `methodology_shadow_log` ADD `market_ask_down` real;
