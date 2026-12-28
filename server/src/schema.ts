import { check, index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const windows = sqliteTable("windows", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticker: text("ticker").notNull().unique(),
  openTime: integer("open_time", { mode: "timestamp_ms" }).notNull(),
  closeTime: integer("close_time", { mode: "timestamp_ms" }).notNull(),
  floorStrike: real("floor_strike").notNull(),
  status: text("status", { enum: ["pending", "graded", "missed", "void"] }).notNull(),
  direction: text("direction", { enum: ["UP", "DOWN"] }),
  probUp: real("prob_up"),
  probDir: real("prob_dir"),
  flipRisk: real("flip_risk"),
  askDir: real("ask_dir"),
  edge: real("edge"),
  trade: integer("trade").notNull().default(0),
  stake: real("stake").notNull().default(0),
  contracts: real("contracts"),
  fee: real("fee"),
  spot: real("spot"),
  buyersPct: real("buyers_pct"),
  sellersPct: real("sellers_pct"),
  recordedAt: integer("recorded_at", { mode: "timestamp_ms" }),
  // Fixed lock receipt (migration 0011): the actual lock time and the stored
  // entry cost. Together with askDir/contracts/fee/brainVersion these values
  // never change after recording. Null on missed rows and old untraded rows.
  lockedAt: integer("locked_at", { mode: "timestamp_ms" }),
  entryCost: real("entry_cost"),
  recordMinute: real("record_minute"),
  late: integer("late").notNull().default(0),
  // Lock timing (migration 0016): fetch_ms is the data fetch duration for the
  // lock attempt; lock_delay_ms is locked_at minus the scheduled minute-5
  // time (open_time + 5 minutes). Null on old and missed rows; never backfilled.
  fetchMs: integer("fetch_ms"),
  lockDelayMs: integer("lock_delay_ms"),
  // Lock grace (migration 0017): the fetch grace used by this row's input
  // check at lock time. Null on old and missed rows; never backfilled.
  graceMs: integer("grace_ms"),
  // Prospective gate cohort (migration 0019, audit K2): null = pre-K2 rows
  // graded/audited under the legacy stake convention; new rows carry the
  // gate version that decided them (net-edge/VWAP/coverage, stake = cost).
  gateVersion: text("gate_version"),
  // Lock-receipt provenance (migration 0019, audit H14): 'captured' = locked_at/
  // entry_cost recorded at lock time; 'legacy-backfilled-or-unknown' = rows
  // predating receipt capture whose locked_at/entry_cost may have been
  // backfilled by migration 0011 and are indistinguishable from captured.
  // History is never rewritten to pretend otherwise.
  lockReceiptSource: text("lock_receipt_source"),
  factorsJson: text("factors_json"),
  // Point-in-time input receipt (migration 0015): per-factor newest input
  // timestamp and SHA-256 input fingerprint captured at the minute-5 lock.
  // Null on old rows; history is never backfilled or rewritten.
  factorInputsJson: text("factor_inputs_json"),
  // Recorded-call Quiet Zone state + uncapped read at minute-5 recording
  // (migration 0009). Nullable: rows recorded before the column exist fall
  // back to the quiet shadow log for display only — never backfilled.
  quiet: integer("quiet"),
  uncappedProbDir: real("uncapped_prob_dir"),
  // Brain version tag: null = original 29-factor v1 rows, 'extreme-v2' =
  // preserved Extreme-era rows (removed 2026-12-26; separately tagged,
  // component breakdown kept in extreme_json), 'kronos29' = 29-factor
  // rows recorded after the removal. History is never rewritten/regraded.
  brainVersion: text("brain_version"),
  extremeJson: text("extreme_json"),
  // Paper fill check (migration 0014). Null on old rows; new traded rows store
  // FILLED, PARTIAL, THIN, or UNKNOWN when the order book was unavailable.
  fillStatus: text("fill_status"),
  fillAskDepth: real("fill_ask_depth"),
  fillPlannedContracts: real("fill_planned_contracts"),
  result: text("result", { enum: ["UP", "DOWN"] }),
  expirationValue: real("expiration_value"),
  // Official Kalshi settlement proof captured at grade time (migration 0013).
  // Null on rows graded before proof capture; audit rebuilds proof from the
  // stored result and expiration value and labels those rows as legacy.
  settlementResultRaw: text("settlement_result_raw"),
  settlementValue: real("settlement_value"),
  settlementStatus: text("settlement_status"),
  settlementTs: text("settlement_ts"),
  correct: integer("correct"),
  pnl: real("pnl"),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  index("windows_status_close_time").on(t.status, t.closeTime),
  index("windows_close_time").on(t.closeTime),
  index("windows_late_status").on(t.late, t.status),
  check("windows_status_check", sql`${t.status} IN ('pending','graded','missed','void')`),
  check("windows_direction_check", sql`${t.direction} IS NULL OR ${t.direction} IN ('UP','DOWN')`),
  check("windows_prob_dir_check", sql`${t.probDir} IS NULL OR (${t.probDir} >= 0 AND ${t.probDir} <= 100)`),
  check("windows_stake_check", sql`${t.stake} >= 0`),
  check("windows_trade_check", sql`${t.trade} IN (0,1)`),
]);

export const snapshots = sqliteTable("snapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  takenAt: integer("taken_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  spot: real("spot").notNull(),
  imbalance: real("imbalance").notNull(),
  bidDepth: real("bid_depth").notNull(),
  askDepth: real("ask_depth").notNull(),
  // Near-touch depth (within $50 of spot) for factor 8's snapshot-diff
  // ask-replenishment/cancel proxy. Nullable: rows from before this
  // migration have no near-touch reading and are ignored by factor 8.
  askNear: real("ask_near"),
  bidNear: real("bid_near"),
  bestAsk: real("best_ask"),
  bestBid: real("best_bid"),
}, (t) => [index("snapshots_taken_at").on(t.takenAt)]);

// Quiet Zone shadow log: one row per window that entered QUIET/WAIT at or
// after minute 5. Separate from `windows` so the graded record rules and
// history are untouched; graded later against official settlement to compare
// uncapped vs capped confidence (Brier) and the would-have-traded $5 book.
export const quietZoneLog = sqliteTable("quiet_zone_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticker: text("ticker").notNull().unique(),
  openTime: integer("open_time", { mode: "timestamp_ms" }).notNull(),
  closeTime: integer("close_time", { mode: "timestamp_ms" }).notNull(),
  floorStrike: real("floor_strike").notNull(),
  enteredAt: integer("entered_at", { mode: "timestamp_ms" }).notNull(),
  enteredMinute: real("entered_minute").notNull(),
  direction: text("direction", { enum: ["UP", "DOWN"] }).notNull(),
  reasonsJson: text("reasons_json").notNull(),
  distUsd: real("dist_usd"),
  distBps: real("dist_bps"),
  distSigma: real("dist_sigma"),
  chopPct: real("chop_pct"),
  sigma1mPct: real("sigma1m_pct"),
  askDir: real("ask_dir"),
  edgeUncapped: real("edge_uncapped"),
  edgeCapped: real("edge_capped"),
  uncappedProbUp: real("uncapped_prob_up").notNull(),
  uncappedProbDir: real("uncapped_prob_dir").notNull(),
  cappedProbUp: real("capped_prob_up").notNull(),
  cappedProbDir: real("capped_prob_dir").notNull(),
  cap: real("cap").notNull(),
  wouldTrade: integer("would_trade").notNull().default(0),
  wouldStake: real("would_stake").notNull().default(0),
  wouldContracts: real("would_contracts"),
  // Market-mid UP at entry instant: paired Brier comparator (null on
  // pre-comparator rows; those are excluded from paired Brier only).
  marketMidUp: real("market_mid_up"),
  spot: real("spot"),
  result: text("result", { enum: ["UP", "DOWN"] }),
  // Terminal explicit-void marker (migration 0019): set only on a void/
  // cancelled market status, never on determined-with-no-result.
  voidedAt: integer("voided_at", { mode: "timestamp_ms" }),
  expirationValue: real("expiration_value"),
  correct: integer("correct"),
  wouldPnl: real("would_pnl"),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  index("quiet_zone_log_result_close_time").on(t.result, t.closeTime),
  index("quiet_zone_log_close_time").on(t.closeTime),
  check("quiet_zone_log_result_check", sql`${t.result} IS NULL OR ${t.result} IN ('UP','DOWN')`),
]);

// Radar shadow log: one minute-5 reading per window (Flip/Lens/Weather/
// Scalp/Shadow12), weight 0, Brier-graded vs official settlement. Separate
// from `windows`; never moves the call, $5 book, or graded record.
export const radarShadowLog = sqliteTable("radar_shadow_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticker: text("ticker").notNull().unique(),
  openTime: integer("open_time", { mode: "timestamp_ms" }).notNull(),
  closeTime: integer("close_time", { mode: "timestamp_ms" }).notNull(),
  floorStrike: real("floor_strike").notNull(),
  loggedAt: integer("logged_at", { mode: "timestamp_ms" }).notNull(),
  loggedMinute: real("logged_minute").notNull(),
  direction: text("direction", { enum: ["UP", "DOWN"] }).notNull(),
  quiet: integer("quiet").notNull().default(0),
  flipSettlePct: real("flip_settle_pct"),
  flipLevel: text("flip_level"),
  lensUpPct: real("lens_up_pct"),
  weatherUpPct: real("weather_up_pct"),
  scalpState: text("scalp_state"),
  scalpSide: text("scalp_side"),
  // Same-instant comparators for paired Brier vs brain + market.
  brainUncappedProbUp: real("brain_uncapped_prob_up"),
  brainCappedProbUp: real("brain_capped_prob_up"),
  marketMidUp: real("market_mid_up"),
  // Gate E2 (migration 0021): same-instant executable asks, percent.
  marketAskUp: real("market_ask_up"),
  marketAskDown: real("market_ask_down"),
  shadow12Agreeing: integer("shadow12_agreeing"),
  shadow12Available: integer("shadow12_available"),
  result: text("result", { enum: ["UP", "DOWN"] }),
  voidedAt: integer("voided_at", { mode: "timestamp_ms" }),
  expirationValue: real("expiration_value"),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  index("radar_shadow_log_result_close_time").on(t.result, t.closeTime),
  index("radar_shadow_log_close_time").on(t.closeTime),
  check("radar_shadow_log_result_check", sql`${t.result} IS NULL OR ${t.result} IN ('UP','DOWN')`),
]);

// Tau_eff lens shadow log: one prospective reading per window+stratum
// (minute-5 baseline, 120-60s pre-final, final-minute 60-45/45-30/
// 30-15/15-5s), weight 0. Same-instant live-lens / brain / market
// comparators for paired Brier on identical windows per stratum
// (brain_prob_up is the brain read stored at logging instant).
// Separate from `windows` and `radar_shadow_log`; never moves the
// 29-factor call, $5 book, or graded record.
export const tauLensLog = sqliteTable("tau_lens_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticker: text("ticker").notNull(),
  stratum: text("stratum").notNull(),
  openTime: integer("open_time", { mode: "timestamp_ms" }).notNull(),
  closeTime: integer("close_time", { mode: "timestamp_ms" }).notNull(),
  floorStrike: real("floor_strike").notNull(),
  loggedAt: integer("logged_at", { mode: "timestamp_ms" }).notNull(),
  secsLeft: real("secs_left").notNull(),
  tauEffSec: real("tau_eff_sec").notNull(),
  tauUpPct: real("tau_up_pct").notNull(),
  lensUpPct: real("lens_up_pct"),
  brainProbUp: real("brain_prob_up"),
  kronos29ProbUp: real("kronos29_prob_up"),
  marketMidUp: real("market_mid_up"),
  lockedPrintsEst: integer("locked_prints_est"),
  result: text("result", { enum: ["UP", "DOWN"] }),
  voidedAt: integer("voided_at", { mode: "timestamp_ms" }),
  expirationValue: real("expiration_value"),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  // Created by migration 0008; declared here so schema and DB no longer drift (H14).
  uniqueIndex("tau_lens_log_ticker_stratum").on(t.ticker, t.stratum),
  index("tau_lens_log_result_close_time").on(t.result, t.closeTime),
  index("tau_lens_log_close_time").on(t.closeTime),
  check("tau_lens_log_result_check", sql`${t.result} IS NULL OR ${t.result} IN ('UP','DOWN')`),
]);

// Web Push alerts (migration 0010). Device subscriptions are per browser /
// Home Screen app; the VAPID key pair is generated once by the Space and
// stored here (no third-party push provider, no env secret). push_alert_log
// dedupes one-shot events per window (call lock, flip High, flip Severe) and
// records Quiet Zone transitions (sequential event_key = ticker:quiet:N).
export const pushConfig = sqliteTable("push_config", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const pushSubscriptions = sqliteTable("push_subscriptions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  endpoint: text("endpoint").notNull().unique(),
  // SHA-256 hash of the per-device owner token issued at registration
  // (migration 0018). Prefs/snooze/mute/test/unsubscribe require the token
  // once set; the endpoint string alone no longer authorizes. Null only on
  // legacy rows, which bind a token on their next subscribe refresh.
  ownerTokenHash: text("owner_token_hash"),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  openUrl: text("open_url").notNull(),
  iconUrl: text("icon_url"),
  minute5: integer("minute5").notNull().default(1),
  flip: integer("flip").notNull().default(1),
  quiet: integer("quiet").notNull().default(1),
  tradeSettled: integer("trade_settled").notNull().default(1),
  feedHealth: integer("feed_health").notNull().default(1),
  // Per-device quiet controls (migration 0014). A null snooze/mute means off.
  snoozeUntil: integer("snooze_until", { mode: "timestamp_ms" }),
  mutedTicker: text("muted_ticker"),
  // Last live or test push result for this device (migration 0014).
  lastDeliveryAt: integer("last_delivery_at", { mode: "timestamp_ms" }),
  lastDeliveryOk: integer("last_delivery_ok"),
  lastDeliveryStatus: integer("last_delivery_status"),
  lastDeliveryError: text("last_delivery_error"),
  lastDeliveryKind: text("last_delivery_kind"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const pushAlertLog = sqliteTable("push_alert_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  eventKey: text("event_key").notNull().unique(),
  ticker: text("ticker").notNull(),
  kind: text("kind").notNull(),
  // Claim lifecycle (migration 0018): claimed -> sent (at least one delivery
  // accepted, or every target gone) or failed (total failure; the claim is
  // released so the next dispatch retries instead of losing the alert).
  // Legacy rows default to sent. sent_at is the latest claim time.
  status: text("status", { enum: ["claimed", "sent", "failed"] }).notNull().default("sent"),
  attempts: integer("attempts").notNull().default(1),
  sentAt: integer("sent_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [index("push_alert_log_ticker").on(t.ticker)]);

// Per-feed health (migration 0014): last success/error, failure streak, error
// rate counters, and the reason dependent factors are weight 0 when missing.
export const feedHealth = sqliteTable("feed_health", {
  key: text("feed_key").primaryKey(),
  name: text("name").notNull(),
  critical: integer("critical").notNull().default(0),
  lastOkAt: integer("last_ok_at", { mode: "timestamp_ms" }),
  failingSince: integer("failing_since", { mode: "timestamp_ms" }),
  lastErrorAt: integer("last_error_at", { mode: "timestamp_ms" }),
  lastError: text("last_error"),
  lastZeroReason: text("last_zero_reason"),
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  checks: integer("checks").notNull().default(0),
  failures: integer("failures").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// Server lock scheduler heartbeat (migration 0011). One row (id = 1).
// first_started_at keeps the no-backfill boundary: settled windows that close
// after this time with no recorded row are marked missed. last_ok_at lets the
// UI warn when the timer or cron has stopped locking at minute 5.
export const schedulerState = sqliteTable("scheduler_state", {
  id: integer("id").primaryKey(),
  firstStartedAt: integer("first_started_at", { mode: "timestamp_ms" }).notNull(),
  lastTickAt: integer("last_tick_at", { mode: "timestamp_ms" }),
  lastOkAt: integer("last_ok_at", { mode: "timestamp_ms" }),
  lastError: text("last_error"),
  lastNote: text("last_note"),
  lastWindowTicker: text("last_window_ticker"),
  intervalMs: integer("interval_ms").notNull().default(60000),
  tickCount: integer("tick_count").notNull().default(0),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

// Methodology A shadow log (migration 0020, audit M9/M10): prospective
// weight-0 candidate reads — settlement-shaped (M9) and corrected-signs
// (M10) — one row per window+kind+stratum, Brier-graded against official
// settlement on identical windows vs the brain/market comparators stored
// at the same instant. Separate from `windows`; never moves the call,
// $5 book, or graded record. Cohort/version labels the boundary; no
// backfill of pre-boundary windows.
export const methodologyShadowLog = sqliteTable("methodology_shadow_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticker: text("ticker").notNull(),
  kind: text("kind", { enum: ["m9-settlement", "m10-signs"] }).notNull(),
  stratum: text("stratum").notNull(),
  cohort: text("cohort").notNull(),
  openTime: integer("open_time", { mode: "timestamp_ms" }).notNull(),
  closeTime: integer("close_time", { mode: "timestamp_ms" }).notNull(),
  floorStrike: real("floor_strike").notNull(),
  loggedAt: integer("logged_at", { mode: "timestamp_ms" }).notNull(),
  loggedMinute: real("logged_minute").notNull(),
  secsLeft: real("secs_left"),
  direction: text("direction", { enum: ["UP", "DOWN"] }).notNull(),
  shadowProbUp: real("shadow_prob_up").notNull(),
  brainProbUp: real("brain_prob_up"),
  brainUncappedProbUp: real("brain_uncapped_prob_up"),
  marketMidUp: real("market_mid_up"),
  // Gate E2 (migration 0021): same-instant executable asks, percent;
  // pre-E2 rows stay null/unpriced, never backfilled or derived 100-up.
  marketAskUp: real("market_ask_up"),
  marketAskDown: real("market_ask_down"),
  detailJson: text("detail_json"),
  result: text("result", { enum: ["UP", "DOWN"] }),
  voidedAt: integer("voided_at", { mode: "timestamp_ms" }),
  expirationValue: real("expiration_value"),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  uniqueIndex("methodology_shadow_log_ticker_kind_stratum").on(t.ticker, t.kind, t.stratum),
  index("methodology_shadow_log_result_close_time").on(t.result, t.closeTime),
  index("methodology_shadow_log_close_time").on(t.closeTime),
  check("methodology_shadow_log_result_check", sql`${t.result} IS NULL OR ${t.result} IN ('UP','DOWN')`),
  check("methodology_shadow_log_prob_check", sql`${t.shadowProbUp} >= 0 AND ${t.shadowProbUp} <= 100`),
]);

// Server Quiet counters (migration 0020, audit M18): canonical transition
// counts per window, observed by the server from the brain's own Quiet
// state — never from client localStorage. Validated on read/write
// (methodology-a.ts); invalid state restarts that ticker from zero.
export const quietCounterState = sqliteTable("quiet_counter_state", {
  ticker: text("ticker").primaryKey(),
  calls: integer("calls").notNull().default(0),
  observing: integer("observing").notNull().default(0),
  lastState: text("last_state", { enum: ["calling", "observing"] }),
  cohort: text("cohort").notNull(),
  firstObservedAt: integer("first_observed_at", { mode: "timestamp_ms" }).notNull(),
  lastObservedAt: integer("last_observed_at", { mode: "timestamp_ms" }).notNull(),
}, (t) => [
  check("quiet_counter_state_counts_check", sql`${t.calls} >= 0 AND ${t.observing} >= 0`),
]);
