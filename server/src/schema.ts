// Union schema: the 11 Kronos Space tables/fields verbatim and first
// (Space field order, so exportReadOnly's explicit Space field lists are
// a prefix of each shared table), PLUS the pre-parity standalone repo's
// extra tables/columns retained after them for migration safety
// (migration 0022 is additive only; nothing is dropped or rewritten).
// The Space brain/actions never read or write the repo extras; legacy
// rows/values in them are preserved untouched. One deliberate widening:
// windows.status keeps the repo's legacy 'void' value in its enum (and
// DB check) so pre-parity void rows stay representable — the Space code
// never writes it. Index/check declarations on shared tables keep the
// repo names that exist in standalone databases.
import { check, index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

export const windows = sqliteTable("windows", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticker: text("ticker").notNull().unique(),
  openTime: integer("open_time", { mode: "timestamp_ms" }).notNull(),
  closeTime: integer("close_time", { mode: "timestamp_ms" }).notNull(),
  floorStrike: real("floor_strike").notNull(),
  status: text("status", { enum: ["pending", "graded", "missed", "void"] }).notNull(), // + legacy repo-only "void" (see header)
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
  recordMinute: real("record_minute"),
  late: integer("late").notNull().default(0),
  factorsJson: text("factors_json"),
  // Brain version tag: null = original 29-factor v1 rows, 'extreme-v2' =
  // preserved Extreme-era rows (removed 2026-12-26; separately tagged,
  // component breakdown kept in extreme_json), 'kronos29' = 29-factor
  // rows recorded after the removal. History is never rewritten/regraded.
  brainVersion: text("brain_version"),
  extremeJson: text("extreme_json"),
  result: text("result", { enum: ["UP", "DOWN"] }),
  expirationValue: real("expiration_value"),
  correct: integer("correct"),
  pnl: real("pnl"),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
  // K-BUG-03 (2026-12-27): status='missed' rows carry why no call was
  // recorded (data-quality floor / no fresh spot at eligibility end).
  // Nullable; historical rows stay null, never rewritten.
  missedReason: text("missed_reason"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  // ---- Repo-only extras (pre-parity standalone; retained, unused by
  // the Space brain, never exported, never backfilled) ----
  lockedAt: integer("locked_at", { mode: "timestamp_ms" }),
  entryCost: real("entry_cost"),
  fetchMs: integer("fetch_ms"),
  lockDelayMs: integer("lock_delay_ms"),
  graceMs: integer("grace_ms"),
  gateVersion: text("gate_version"),
  lockReceiptSource: text("lock_receipt_source"),
  factorInputsJson: text("factor_inputs_json"),
  quiet: integer("quiet"),
  uncappedProbDir: real("uncapped_prob_dir"),
  fillStatus: text("fill_status"),
  fillAskDepth: real("fill_ask_depth"),
  fillPlannedContracts: real("fill_planned_contracts"),
  settlementResultRaw: text("settlement_result_raw"),
  settlementValue: real("settlement_value"),
  settlementStatus: text("settlement_status"),
  settlementTs: text("settlement_ts"),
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
}, (t) => [
  index("snapshots_taken_at").on(t.takenAt),
]);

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
  // Shadow definition version (K-BUG-25/42 honesty fixes): null = v1 rows
  // recorded before 2026-12-27, 'quiet-shadow-v2' = new rows only.
  // History is never rewritten or retagged.
  shadowVersion: text("shadow_version"),
  spot: real("spot"),
  result: text("result", { enum: ["UP", "DOWN"] }),
  expirationValue: real("expiration_value"),
  correct: integer("correct"),
  wouldPnl: real("would_pnl"),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  // Repo-only extra (retained, unused by Space brain, not exported):
  voidedAt: integer("voided_at", { mode: "timestamp_ms" }),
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
  // Gate E2 (2026-12-28): stored executable asks (percent) at the
  // radar logged instant (labeled radar instant, not a minute-5
  // lock if different), same market read as the row. Null on
  // pre-E2 rows / absent or >=100% quotes = unpriced, never
  // derived (100 - UP ask forbidden). No backfill.
  marketAskUp: real("market_ask_up"),
  marketAskDown: real("market_ask_down"),
  shadow12Agreeing: integer("shadow12_agreeing"),
  shadow12Available: integer("shadow12_available"),
  // Shadow definition version (K-BUG-26/27/28/31/45/46): null = v1 rows
  // recorded before 2026-12-27, 'radar-shadow-v2' = new rows only.
  shadowVersion: text("shadow_version"),
  result: text("result", { enum: ["UP", "DOWN"] }),
  expirationValue: real("expiration_value"),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  // Repo-only extra (retained, unused by Space brain, not exported):
  voidedAt: integer("voided_at", { mode: "timestamp_ms" }),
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
  // Methodology A (2026-12-28): new tau rows are version-tagged so
  // aggregates never pool the pre-era brain comparator with the new
  // era; pre-existing rows stay null, never rewritten.
  shadowVersion: text("shadow_version"),
  result: text("result", { enum: ["UP", "DOWN"] }),
  expirationValue: real("expiration_value"),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  // Repo-only extra (retained, unused by Space brain, not exported):
  voidedAt: integer("voided_at", { mode: "timestamp_ms" }),
}, (t) => [
  // Created by migration 0008; declared here so schema and DB no longer drift (H14).
  uniqueIndex("tau_lens_log_ticker_stratum").on(t.ticker, t.stratum),
  index("tau_lens_log_result_close_time").on(t.result, t.closeTime),
  index("tau_lens_log_close_time").on(t.closeTime),
  check("tau_lens_log_result_check", sql`${t.result} IS NULL OR ${t.result} IN ('UP','DOWN')`),
]);

// Coverage-scaled adjScore shadow log (K-BUG-05, owner-approved
// 2026-12-27, recommendation A): one row per RECORDED window, written
// in the same pass as the windows row from the identical brain read.
// Shadow variant scales adjScore by available non-factor-1 base
// weight fraction; otherwise identical equation/inputs. Weight 0:
// never moves live probability, call, Quiet, trade, record, grading,
// or headline. Below the recording floor no window records and no
// shadow row is written. Graded on official yes/no only; paired
// same-window Brier vs live kronos29 primary cohort + market.
export const coverageShadowLog = sqliteTable("coverage_shadow_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticker: text("ticker").notNull().unique(),
  openTime: integer("open_time", { mode: "timestamp_ms" }).notNull(),
  closeTime: integer("close_time", { mode: "timestamp_ms" }).notNull(),
  floorStrike: real("floor_strike").notNull(),
  recordedAt: integer("recorded_at", { mode: "timestamp_ms" }).notNull(),
  recordMinute: real("record_minute").notNull(),
  late: integer("late").notNull().default(0),
  direction: text("direction", { enum: ["UP", "DOWN"] }).notNull(),
  shadowDirection: text("shadow_direction", { enum: ["UP", "DOWN"] }).notNull(),
  quiet: integer("quiet").notNull().default(0),
  liveUncappedProbUp: real("live_uncapped_prob_up").notNull(),
  liveCappedProbUp: real("live_capped_prob_up").notNull(),
  shadowUncappedProbUp: real("shadow_uncapped_prob_up").notNull(),
  shadowCappedProbUp: real("shadow_capped_prob_up").notNull(),
  marketMidUp: real("market_mid_up"),
  // Gate E2 (2026-12-28): stored executable asks (percent) from
  // the same market read/instant as the row; neither existed
  // before. Null on pre-E2 rows / absent or >=100% quotes =
  // unpriced, never derived. No backfill.
  marketAskUp: real("market_ask_up"),
  marketAskDown: real("market_ask_down"),
  coverage: real("coverage").notNull(),
  availableNonF1Weight: real("available_non_f1_weight").notNull(),
  totalNonF1Weight: real("total_non_f1_weight").notNull(),
  availableBaseWeight: real("available_base_weight").notNull(),
  adjScore: real("adj_score").notNull(),
  scaledAdjScore: real("scaled_adj_score").notNull(),
  shadowVersion: text("shadow_version").notNull(),
  result: text("result", { enum: ["UP", "DOWN"] }),
  expirationValue: real("expiration_value"),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  index("coverage_shadow_log_close_time_idx").on(t.closeTime),
  index("coverage_shadow_log_result_close_time_idx").on(t.result, t.closeTime),
]);

// Batch 4 shadow 3a (owner-authorized 2026-12-27): factor-16
// market-free, weight 0. Same 29 legs/equation/inputs as live
// kronos29 with factor 16 (Prediction-market gap, the Kalshi-price
// import) removed: treated unavailable (weight 0) and the adjustment
// renormalizes over the remaining available non-factor-1 weight —
// exactly the live coverage semantics for an unavailable factor, no
// other renormalization. Coverage is reported identical to live and
// the live Quiet state/cap 58 applies identically, so any difference
// from live attributes to factor 16 alone. One row per recorded
// window (same pass/instant as the windows row; below the recording
// floor no window and no shadow row), status='unavailable' with a
// reason when the shadow itself cannot compute — never invented.
// Graded on official yes/no only; paired Brier vs live + market.
// Separate identity/storage/aggregates from every other shadow and
// from the live record/headline/$5 book, which it never moves.
export const factor16ShadowLog = sqliteTable("factor16_shadow_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticker: text("ticker").notNull().unique(),
  openTime: integer("open_time", { mode: "timestamp_ms" }).notNull(),
  closeTime: integer("close_time", { mode: "timestamp_ms" }).notNull(),
  floorStrike: real("floor_strike").notNull(),
  recordedAt: integer("recorded_at", { mode: "timestamp_ms" }).notNull(),
  recordMinute: real("record_minute").notNull(),
  late: integer("late").notNull().default(0),
  status: text("status", { enum: ["available", "unavailable"] }).notNull(),
  unavailableReason: text("unavailable_reason"),
  direction: text("direction", { enum: ["UP", "DOWN"] }).notNull(),
  shadowDirection: text("shadow_direction", { enum: ["UP", "DOWN"] }),
  quiet: integer("quiet").notNull().default(0),
  liveUncappedProbUp: real("live_uncapped_prob_up").notNull(),
  liveCappedProbUp: real("live_capped_prob_up").notNull(),
  shadowUncappedProbUp: real("shadow_uncapped_prob_up"),
  shadowCappedProbUp: real("shadow_capped_prob_up"),
  marketMidUp: real("market_mid_up"),
  marketAskUp: real("market_ask_up"),
  // Gate E2 (2026-12-28): stored NO ask (percent), same instant
  // and rule as marketAskUp. Null on pre-E2 rows / absent or
  // >=100% quote = unpriced, never derived. No backfill.
  marketAskDown: real("market_ask_down"),
  coverage: real("coverage").notNull(),
  availableNonF1Weight: real("available_non_f1_weight").notNull(),
  totalNonF1Weight: real("total_non_f1_weight").notNull(),
  availableBaseWeight: real("available_base_weight").notNull(),
  adjScore: real("adj_score").notNull(),
  shadowAdjScore: real("shadow_adj_score"),
  factor16Score: real("factor16_score"),
  factor16Available: integer("factor16_available").notNull().default(0),
  shadowVersion: text("shadow_version").notNull(),
  result: text("result", { enum: ["UP", "DOWN"] }),
  expirationValue: real("expiration_value"),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  index("factor16_shadow_log_close_time_idx").on(t.closeTime),
  index("factor16_shadow_log_result_close_time_idx").on(t.result, t.closeTime),
]);

// Batch 4 shadow 3b (owner-authorized 2026-12-27): factor-4
// genuinely-prior snapshot + no-renormalization coverage, weight 0.
// Factor 4's decay compares current imbalance only against a stored
// snapshot with a distinct identity, age 45-300s at the brain as-of
// (self/near-self comparison impossible by construction); with no
// such prior, shadow factor 4 is unavailable (weight 0). The shadow
// adjScore divides by the TOTAL non-factor-1 base weight (96.5),
// never renormalizing over available weight; coverage is reported
// and the shadow is unavailable below the stated floor (shadow
// available base weight >= 75, the recording floor). Factor 16 and
// the live Quiet state/cap 58 are identical to live. Reconciliation
// with the K-BUG-05 coverage-scaled shadow: no-renorm adjScore is
// adjScore x coverage given identical factor scores (up to live
// adjScore's rounded factor-1 weight, ~1e-4),
// so 3b differs from K-BUG-05 essentially only through the genuine-prior
// factor-4 score/availability — separate log/aggregates, evidence
// counts are never pooled or double-counted across the two.
// Prior snapshot identity/taken-at/imbalance are stored on the row
// so the comparison stays auditable after snapshots prune (48h).
export const factor4CoverageShadowLog = sqliteTable("factor4_coverage_shadow_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticker: text("ticker").notNull().unique(),
  openTime: integer("open_time", { mode: "timestamp_ms" }).notNull(),
  closeTime: integer("close_time", { mode: "timestamp_ms" }).notNull(),
  floorStrike: real("floor_strike").notNull(),
  recordedAt: integer("recorded_at", { mode: "timestamp_ms" }).notNull(),
  recordMinute: real("record_minute").notNull(),
  late: integer("late").notNull().default(0),
  status: text("status", { enum: ["available", "unavailable"] }).notNull(),
  unavailableReason: text("unavailable_reason"),
  direction: text("direction", { enum: ["UP", "DOWN"] }).notNull(),
  shadowDirection: text("shadow_direction", { enum: ["UP", "DOWN"] }),
  quiet: integer("quiet").notNull().default(0),
  liveUncappedProbUp: real("live_uncapped_prob_up").notNull(),
  liveCappedProbUp: real("live_capped_prob_up").notNull(),
  shadowUncappedProbUp: real("shadow_uncapped_prob_up"),
  shadowCappedProbUp: real("shadow_capped_prob_up"),
  marketMidUp: real("market_mid_up"),
  marketAskUp: real("market_ask_up"),
  // Gate E2 (2026-12-28): stored NO ask (percent), same instant
  // and rule as marketAskUp. Null on pre-E2 rows / absent or
  // >=100% quote = unpriced, never derived. No backfill.
  marketAskDown: real("market_ask_down"),
  coverage: real("coverage").notNull(),
  availableNonF1Weight: real("available_non_f1_weight").notNull(),
  totalNonF1Weight: real("total_non_f1_weight").notNull(),
  availableBaseWeight: real("available_base_weight").notNull(),
  shadowAvailableBaseWeight: real("shadow_available_base_weight").notNull(),
  coverageFloor: real("coverage_floor").notNull(),
  adjScore: real("adj_score").notNull(),
  shadowAdjScore: real("shadow_adj_score"),
  factor4LiveScore: real("factor4_live_score"),
  factor4ShadowScore: real("factor4_shadow_score"),
  factor4Available: integer("factor4_available").notNull().default(0),
  currentImbalance: real("current_imbalance"),
  priorSnapshotId: integer("prior_snapshot_id"),
  priorSnapshotTakenAt: integer("prior_snapshot_taken_at", { mode: "timestamp_ms" }),
  priorSnapshotAgeSec: real("prior_snapshot_age_sec"),
  priorImbalance: real("prior_imbalance"),
  shadowVersion: text("shadow_version").notNull(),
  result: text("result", { enum: ["UP", "DOWN"] }),
  expirationValue: real("expiration_value"),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  index("factor4_coverage_shadow_log_close_time_idx").on(t.closeTime),
  index("factor4_coverage_shadow_log_result_close_time_idx").on(t.result, t.closeTime),
]);

// Methodology A M9 settlement-shaped shadow (owner-approved
// 2026-12-28, weight 0): standalone settlement-average probability
// with exact Brownian final-60s-average variance (tau_eff), drift-
// adjusted forecast average, final-minute locked-print estimate
// labeled (observed 1s prints unavailable), and constituent-spread
// uncertainty. Separate identity/storage/aggregates/display from
// radar lens/tau and every other shadow; logged in the same pass as
// the recorded window, graded official yes/no only, paired Brier vs
// live brain + market on identical primary windows. Never moves the
// live call, Quiet, $5 book, record, or headline.
export const settlementShadowLog = sqliteTable("settlement_shadow_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticker: text("ticker").notNull().unique(),
  openTime: integer("open_time", { mode: "timestamp_ms" }).notNull(),
  closeTime: integer("close_time", { mode: "timestamp_ms" }).notNull(),
  floorStrike: real("floor_strike").notNull(),
  recordedAt: integer("recorded_at", { mode: "timestamp_ms" }).notNull(),
  recordMinute: real("record_minute").notNull(),
  late: integer("late").notNull().default(0),
  status: text("status", { enum: ["available", "unavailable"] }).notNull(),
  unavailableReason: text("unavailable_reason"),
  direction: text("direction", { enum: ["UP", "DOWN"] }).notNull(),
  shadowDirection: text("shadow_direction", { enum: ["UP", "DOWN"] }),
  quiet: integer("quiet").notNull().default(0),
  liveUncappedProbUp: real("live_uncapped_prob_up").notNull(),
  liveCappedProbUp: real("live_capped_prob_up").notNull(),
  shadowUncappedProbUp: real("shadow_uncapped_prob_up"),
  shadowCappedProbUp: real("shadow_capped_prob_up"),
  marketMidUp: real("market_mid_up"),
  marketAskUp: real("market_ask_up"),
  // Gate E2 (2026-12-28): stored NO ask (percent), same instant
  // and rule as marketAskUp. Null on pre-E2 rows / absent or
  // >=100% quote = unpriced, never derived. No backfill.
  marketAskDown: real("market_ask_down"),
  coverage: real("coverage").notNull(),
  availableNonF1Weight: real("available_non_f1_weight").notNull(),
  totalNonF1Weight: real("total_non_f1_weight").notNull(),
  availableBaseWeight: real("available_base_weight").notNull(),
  adjScore: real("adj_score").notNull(),
  shadowAdjScore: real("shadow_adj_score"),
  forecastAvg: real("forecast_avg"),
  tauEffSec: real("tau_eff_sec"),
  sigmaAvgPct: real("sigma_avg_pct"),
  driftPctMin: real("drift_pct_min"),
  lockedPrintsEst: integer("locked_prints_est"),
  lockedAvgEst: real("locked_avg_est"),
  spreadUsd: real("spread_usd"),
  shadowVersion: text("shadow_version").notNull(),
  result: text("result", { enum: ["UP", "DOWN"] }),
  expirationValue: real("expiration_value"),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  index("settlement_shadow_log_close_time_idx").on(t.closeTime),
  index("settlement_shadow_log_result_close_time_idx").on(t.result, t.closeTime),
]);

// Methodology A M10 sign-correction shadow (owner-approved
// 2026-12-28, weight 0): verified Coinbase trade `side` is the MAKER
// side (official docs + live tape), so live factors 5/13/15/17 and
// buyers% read the tape inverted; Kraken/OKX sides are taker side
// and stay as-is. This shadow recomputes the identical 29-factor
// equation with only the Coinbase-side signs corrected (5/13/15,
// Coinbase leg of 17, buyers%) plus word-boundary RSS tone for
// factor 24 (substring matching false-fires, e.g. "bank" -> "ban").
// Factor 16 double-count is covered by the separate 3a shadow.
// Live brain unchanged by M10; corrections earn weight only via
// paired-Brier evidence + owner approval + a new era.
export const signcheckShadowLog = sqliteTable("signcheck_shadow_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticker: text("ticker").notNull().unique(),
  openTime: integer("open_time", { mode: "timestamp_ms" }).notNull(),
  closeTime: integer("close_time", { mode: "timestamp_ms" }).notNull(),
  floorStrike: real("floor_strike").notNull(),
  recordedAt: integer("recorded_at", { mode: "timestamp_ms" }).notNull(),
  recordMinute: real("record_minute").notNull(),
  late: integer("late").notNull().default(0),
  status: text("status", { enum: ["available", "unavailable"] }).notNull(),
  unavailableReason: text("unavailable_reason"),
  direction: text("direction", { enum: ["UP", "DOWN"] }).notNull(),
  shadowDirection: text("shadow_direction", { enum: ["UP", "DOWN"] }),
  quiet: integer("quiet").notNull().default(0),
  liveUncappedProbUp: real("live_uncapped_prob_up").notNull(),
  liveCappedProbUp: real("live_capped_prob_up").notNull(),
  shadowUncappedProbUp: real("shadow_uncapped_prob_up"),
  shadowCappedProbUp: real("shadow_capped_prob_up"),
  marketMidUp: real("market_mid_up"),
  marketAskUp: real("market_ask_up"),
  // Fixes 1-6 (2026-12-28): stored NO ask (percent) so the M10
  // review packet after-fee book prices DOWN shadow calls from a
  // stored executable ask, never derived/invented. Null on rows
  // recorded before this column — excluded from after-fee, counted.
  marketAskDown: real("market_ask_down"),
  coverage: real("coverage").notNull(),
  availableNonF1Weight: real("available_non_f1_weight").notNull(),
  totalNonF1Weight: real("total_non_f1_weight").notNull(),
  availableBaseWeight: real("available_base_weight").notNull(),
  adjScore: real("adj_score").notNull(),
  shadowAdjScore: real("shadow_adj_score"),
  liveBuyersPct: real("live_buyers_pct"),
  correctedBuyersPct: real("corrected_buyers_pct"),
  correctionsJson: text("corrections_json"),
  rssToneLive: real("rss_tone_live"),
  rssToneCorrected: real("rss_tone_corrected"),
  shadowVersion: text("shadow_version").notNull(),
  result: text("result", { enum: ["UP", "DOWN"] }),
  expirationValue: real("expiration_value"),
  gradedAt: integer("graded_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  index("signcheck_shadow_log_close_time_idx").on(t.closeTime),
  index("signcheck_shadow_log_result_close_time_idx").on(t.result, t.closeTime),
]);

// Methodology A M18 canonical server-side Quiet counters
// (owner-approved 2026-12-28): brain-zone calling/observing state
// entries observed by server passes (polls + 1-minute cron) for the
// current window, validated inputs only (live brain + current
// market + data-quality floor). Replaces device-observed counters;
// flips between server passes can still be missed and are labeled
// as such. One row per window; history rows are never rewritten
// except the live window's own counter transitions.
export const quietCounters = sqliteTable("quiet_counters", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ticker: text("ticker").notNull().unique(),
  openTime: integer("open_time", { mode: "timestamp_ms" }).notNull(),
  closeTime: integer("close_time", { mode: "timestamp_ms" }).notNull(),
  calls: integer("calls").notNull().default(0),
  observing: integer("observing").notNull().default(0),
  observations: integer("observations").notNull().default(0),
  lastCategory: text("last_category", { enum: ["calling", "observing"] }),
  counterVersion: text("counter_version").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
}, (t) => [
  index("quiet_counters_close_time_idx").on(t.closeTime),
]);

// ---- Repo-only tables (pre-parity standalone; retained for migration
// safety, unused by the Space brain/actions, never exported) ----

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
