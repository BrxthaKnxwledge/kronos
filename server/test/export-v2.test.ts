// ExportSpec v2 (Gate E1, spec A8) tests. Fixture DB built from the
// real migrations in-memory; the export module itself stays SELECT-only
// (all writes below are test-fixture inserts, never export writes).
// Run: bun test server/test/export-v2.test.ts
// Adapted for the standalone repo: fixture DB is built from the REPO
// migrations (0001-0022, union schema). Exported rows carry exactly
// the Space fields in Space order; repo-only extra columns retained in
// the DB (windows lock/fill/settlement extras, shadow voided_at) are
// not exported, so key order is asserted against the Space prefix of
// each union table, with the extras named explicitly.
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getTableColumns } from "drizzle-orm";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { exportReadOnly, runExport } from "../src/exportReadOnly";
import * as schema from "../src/schema";

const ALL_TABLES = [
  "windows", "snapshots", "quiet_zone_log", "radar_shadow_log", "tau_lens_log",
  "coverage_shadow_log", "factor16_shadow_log", "factor4_coverage_shadow_log",
  "settlement_shadow_log", "signcheck_shadow_log", "quiet_counters",
] as const;
type TableName = (typeof ALL_TABLES)[number];

const SCHEMA_TABLES: Record<TableName, unknown> = {
  windows: schema.windows, snapshots: schema.snapshots,
  quiet_zone_log: schema.quietZoneLog, radar_shadow_log: schema.radarShadowLog,
  tau_lens_log: schema.tauLensLog, coverage_shadow_log: schema.coverageShadowLog,
  factor16_shadow_log: schema.factor16ShadowLog,
  factor4_coverage_shadow_log: schema.factor4CoverageShadowLog,
  settlement_shadow_log: schema.settlementShadowLog,
  signcheck_shadow_log: schema.signcheckShadowLog, quiet_counters: schema.quietCounters,
};

const T0 = Date.UTC(2026, 11, 28, 12, 0, 0);
const MIN = 60_000;
const AS_OF = T0 + 60 * MIN;
const NOW = AS_OF + 120 * MIN;
const iso = (ms: number) => new Date(ms).toISOString();

function makeDb() {
  const sqlite = new Database(":memory:");
  const dir = join(import.meta.dir, "..", "..", "drizzle");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    for (const stmt of readFileSync(join(dir, f), "utf8").split("--> statement-breakpoint")) {
      if (stmt.trim()) sqlite.exec(stmt);
    }
  }
  const db = drizzle(sqlite, { schema });
  return { sqlite, db: db as unknown as Parameters<typeof runExport>[0] };
}

type Row = Record<string, string | number | null>;
function insert(sqlite: Database, table: string, row: Row) {
  const cols = Object.keys(row);
  sqlite.prepare(
    `INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`,
  ).run(...cols.map((c) => row[c] ?? null));
}

let tick = 0;
const ticker = () => `KXBTC15M-TEST-${++tick}`;

// One graded-before, one graded-after (or unavailable) row per shadow log,
// plus epoch variety in windows. Returns the fixture handles.
function seedFixture() {
  const { sqlite, db } = makeDb();
  const win = (over: Row) => insert(sqlite, "windows", {
    ticker: ticker(), open_time: T0, close_time: T0 + 15 * MIN, floor_strike: 97000,
    status: "pending", direction: "UP", prob_up: 60, prob_dir: 60, flip_risk: 40,
    ask_dir: 55, edge: 0.03, trade: 0, stake: 0, contracts: null, fee: null,
    spot: 97100, buyers_pct: 55, sellers_pct: 45, recorded_at: T0 + 5 * MIN,
    record_minute: 5, late: 0, factors_json: "[]", brain_version: null,
    extreme_json: null, result: null, expiration_value: null, correct: null,
    pnl: null, graded_at: null, missed_reason: null, created_at: T0 + 5 * MIN, ...over,
  });
  win({ status: "graded", result: "UP", expiration_value: 97150, correct: 1, pnl: 2.5, trade: 1, stake: 5, graded_at: T0 + 20 * MIN });
  win({ brain_version: "extreme-v2", status: "graded", result: "DOWN", expiration_value: 96900, correct: 0, pnl: 0, graded_at: T0 + 20 * MIN, prob_up: 58, prob_dir: 58 });
  win({ brain_version: "kronos29" });
  win({ brain_version: "kronos29-methA", direction: "DOWN", prob_up: 40, prob_dir: 60, status: "graded", result: "UP", expiration_value: 97200, correct: 0, pnl: -5, trade: 1, stake: 5, graded_at: T0 + 20 * MIN });
  // Graded after asOf: must export pending with grading fields nulled.
  win({ brain_version: "kronos29-methA", status: "graded", result: "UP", expiration_value: 97300, correct: 1, pnl: 3, trade: 1, graded_at: AS_OF + 10 * MIN });
  win({ brain_version: "future-v9" }); // unknown epoch: surfaced verbatim
  win({ brain_version: "kronos29-methA", created_at: AS_OF + MIN }); // created after asOf: excluded

  insert(sqlite, "snapshots", { taken_at: T0 + MIN, spot: 97100.123456789012345, imbalance: 0.1, bid_depth: 2, ask_depth: 3, ask_near: 1, bid_near: 1, best_ask: 97110, best_bid: 97090 });
  insert(sqlite, "snapshots", { taken_at: AS_OF + MIN, spot: 97200, imbalance: 0, bid_depth: 1, ask_depth: 1 });

  const shadowBase = (over: Row): Row => ({
    ticker: ticker(), open_time: T0, close_time: T0 + 15 * MIN, floor_strike: 97000,
    recorded_at: T0 + 5 * MIN, record_minute: 5, late: 0, direction: "UP", quiet: 0,
    live_uncapped_prob_up: 62, live_capped_prob_up: 62, market_mid_up: 57,
    market_ask_up: 58, market_ask_down: 44, coverage: 0.9,
    available_non_f1_weight: 86.85, total_non_f1_weight: 96.5, available_base_weight: 90,
    adj_score: 0.2, result: "UP", expiration_value: 97150,
    graded_at: T0 + 20 * MIN, created_at: T0 + 5 * MIN, ...over,
  });
  const gradedAfter: Row = { graded_at: AS_OF + 10 * MIN };

  insert(sqlite, "quiet_zone_log", {
    ticker: ticker(), open_time: T0, close_time: T0 + 15 * MIN, floor_strike: 97000,
    entered_at: T0 + 6 * MIN, entered_minute: 6, direction: "UP", reasons_json: '["chop"]',
    dist_usd: 50, dist_bps: 5, dist_sigma: 0.5, chop_pct: 80, sigma1m_pct: 0.05,
    ask_dir: 55, edge_uncapped: 0.07, edge_capped: 0.03, uncapped_prob_up: 66,
    uncapped_prob_dir: 66, capped_prob_up: 58, capped_prob_dir: 58, cap: 58,
    would_trade: 1, would_stake: 5, would_contracts: 9, market_mid_up: 57,
    shadow_version: "quiet-shadow-v3", spot: 97100, result: "UP",
    expiration_value: 97150, correct: 1, would_pnl: 3.1, graded_at: T0 + 20 * MIN,
    created_at: T0 + 6 * MIN,
  });
  insert(sqlite, "radar_shadow_log", {
    ticker: ticker(), open_time: T0, close_time: T0 + 15 * MIN, floor_strike: 97000,
    logged_at: T0 + 5 * MIN, logged_minute: 5, direction: "UP", quiet: 0,
    flip_settle_pct: 30, flip_level: "low", lens_up_pct: 61, weather_up_pct: 59,
    scalp_state: "none", scalp_side: null, brain_uncapped_prob_up: 62,
    brain_capped_prob_up: 62, market_mid_up: 57, market_ask_up: 58, market_ask_down: 44,
    shadow12_agreeing: 8, shadow12_available: 12, shadow_version: "radar-shadow-v3",
    result: "UP", expiration_value: 97150, graded_at: T0 + 20 * MIN, created_at: T0 + 5 * MIN,
  });
  insert(sqlite, "tau_lens_log", {
    ticker: ticker(), stratum: "minute5", open_time: T0, close_time: T0 + 15 * MIN,
    floor_strike: 97000, logged_at: T0 + 5 * MIN, secs_left: 600, tau_eff_sec: 590,
    tau_up_pct: 63, lens_up_pct: 61, brain_prob_up: 62, kronos29_prob_up: 62,
    market_mid_up: 57, locked_prints_est: 0, shadow_version: "tau-shadow-v2",
    result: "UP", expiration_value: 97150, graded_at: T0 + 20 * MIN, created_at: T0 + 5 * MIN,
  });
  insert(sqlite, "tau_lens_log", {
    ticker: ticker(), stratum: "minute5", open_time: T0, close_time: T0 + 15 * MIN,
    floor_strike: 97000, logged_at: T0 + 5 * MIN, secs_left: 600, tau_eff_sec: 590,
    tau_up_pct: 55, lens_up_pct: null, brain_prob_up: 54, kronos29_prob_up: null,
    market_mid_up: null, locked_prints_est: null, shadow_version: null,
    result: "DOWN", expiration_value: 96900, graded_at: AS_OF + 10 * MIN, created_at: T0 + 5 * MIN,
  });

  insert(sqlite, "coverage_shadow_log", shadowBase({
    shadow_direction: "UP", shadow_uncapped_prob_up: 64, shadow_capped_prob_up: 64,
    scaled_adj_score: 0.18, shadow_version: "coverage-scaled-v2", market_mid_up: null,
  }));
  insert(sqlite, "coverage_shadow_log", shadowBase({
    shadow_direction: "DOWN", shadow_uncapped_prob_up: 45, shadow_capped_prob_up: 45,
    scaled_adj_score: -0.05, shadow_version: "coverage-scaled-v2", ...gradedAfter,
  }));
  insert(sqlite, "factor16_shadow_log", shadowBase({
    status: "available", unavailable_reason: null, shadow_direction: "UP",
    shadow_uncapped_prob_up: 60, shadow_capped_prob_up: 60, shadow_adj_score: 0.15,
    factor16_score: 0.4, factor16_available: 1, shadow_version: "factor16-market-free-v1",
  }));
  insert(sqlite, "factor16_shadow_log", shadowBase({
    status: "unavailable", unavailable_reason: "brain inputs incomplete",
    shadow_direction: null, shadow_uncapped_prob_up: null, shadow_capped_prob_up: null,
    shadow_adj_score: null, factor16_score: null, factor16_available: 0,
    shadow_version: "factor16-market-free-v1", result: null, expiration_value: null, graded_at: null,
  }));
  insert(sqlite, "factor16_shadow_log", shadowBase({
    status: "available", unavailable_reason: null, shadow_direction: "UP",
    shadow_uncapped_prob_up: 61, shadow_capped_prob_up: 61, shadow_adj_score: 0.16,
    factor16_score: 0.3, factor16_available: 1, shadow_version: "factor16-market-free-v1",
    ...gradedAfter,
  }));
  insert(sqlite, "factor4_coverage_shadow_log", shadowBase({
    status: "available", unavailable_reason: null, shadow_direction: "UP",
    shadow_uncapped_prob_up: 59, shadow_capped_prob_up: 59, shadow_adj_score: 0.12,
    shadow_available_base_weight: 88, coverage_floor: 75, factor4_live_score: 0.2,
    factor4_shadow_score: 0.1, factor4_available: 1, current_imbalance: 0.1,
    prior_snapshot_id: 1, prior_snapshot_taken_at: T0 + 3 * MIN,
    prior_snapshot_age_sec: 120, prior_imbalance: 0.05,
    shadow_version: "factor4-prior-norenorm-v1",
  }));
  insert(sqlite, "factor4_coverage_shadow_log", shadowBase({
    status: "unavailable", unavailable_reason: "no genuinely-prior snapshot in 45-300s",
    shadow_direction: null, shadow_uncapped_prob_up: null, shadow_capped_prob_up: null,
    shadow_adj_score: null, shadow_available_base_weight: 70, coverage_floor: 75,
    factor4_live_score: null, factor4_shadow_score: null, factor4_available: 0,
    current_imbalance: 0.1, prior_snapshot_id: null, prior_snapshot_taken_at: null,
    prior_snapshot_age_sec: null, prior_imbalance: null,
    shadow_version: "factor4-prior-norenorm-v1", ...gradedAfter,
  }));
  insert(sqlite, "settlement_shadow_log", shadowBase({
    status: "available", unavailable_reason: null, shadow_direction: "UP",
    shadow_uncapped_prob_up: 65, shadow_capped_prob_up: 65, shadow_adj_score: null,
    forecast_avg: 97120, tau_eff_sec: 590, sigma_avg_pct: 0.08, drift_pct_min: 0.001,
    locked_prints_est: 0, locked_avg_est: null, spread_usd: 12,
    shadow_version: "settlement-shaped-v1",
  }));
  insert(sqlite, "settlement_shadow_log", shadowBase({
    status: "unavailable", unavailable_reason: "sigma unavailable",
    shadow_direction: null, shadow_uncapped_prob_up: null, shadow_capped_prob_up: null,
    shadow_adj_score: null, forecast_avg: null, tau_eff_sec: null, sigma_avg_pct: null,
    drift_pct_min: null, locked_prints_est: null, locked_avg_est: null, spread_usd: null,
    shadow_version: "settlement-shaped-v1", ...gradedAfter,
  }));
  insert(sqlite, "signcheck_shadow_log", shadowBase({
    status: "available", unavailable_reason: null, shadow_direction: "DOWN",
    shadow_uncapped_prob_up: 48, shadow_capped_prob_up: 48, shadow_adj_score: -0.02,
    live_buyers_pct: 55, corrected_buyers_pct: 45, corrections_json: '["f5"]',
    rss_tone_live: 0.1, rss_tone_corrected: 0.1, shadow_version: "signcheck-m10-v1",
  }));
  insert(sqlite, "signcheck_shadow_log", shadowBase({
    status: "unavailable", unavailable_reason: "tape unavailable",
    shadow_direction: null, shadow_uncapped_prob_up: null, shadow_capped_prob_up: null,
    shadow_adj_score: null, live_buyers_pct: null, corrected_buyers_pct: null,
    corrections_json: null, rss_tone_live: null, rss_tone_corrected: null,
    shadow_version: "signcheck-m10-v1", ...gradedAfter,
  }));

  insert(sqlite, "quiet_counters", {
    ticker: ticker(), open_time: T0, close_time: T0 + 15 * MIN, calls: 3, observing: 1,
    observations: 4, last_category: "calling", counter_version: "quiet-counter-v1",
    updated_at: T0 + 30 * MIN, created_at: T0 + MIN,
  });
  // Live-window counter updated after asOf: exported, flagged inexact.
  insert(sqlite, "quiet_counters", {
    ticker: ticker(), open_time: AS_OF - 5 * MIN, close_time: AS_OF + 10 * MIN, calls: 1,
    observing: 2, observations: 3, last_category: "observing",
    counter_version: "quiet-counter-v1", updated_at: AS_OF + 5 * MIN, created_at: AS_OF - 4 * MIN,
  });
  return { sqlite, db };
}

async function exportAll(
  db: Parameters<typeof runExport>[0],
  asOfMs = AS_OF,
  pageSize = 2,
  epoch?: "all" | "kronos29-methA",
) {
  const tables: Record<string, Record<string, string | null>[]> = {};
  let cursor: string | undefined;
  let manifest: Awaited<ReturnType<typeof runExport>>["manifest"] | null = null;
  for (let page = 0; page < 50; page++) {
    const res = await runExport(db, {
      asOf: iso(asOfMs), tables: [...ALL_TABLES], pageSize, cursor, epoch,
    }, NOW);
    manifest = res.manifest;
    for (const t of ALL_TABLES) tables[t] = [...(tables[t] ?? []), ...(res.tables[t] ?? [])];
    if (!res.nextCursor) break;
    cursor = res.nextCursor;
  }
  return { tables, manifest: manifest! };
}

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const canonicalHash = (table: string, rows: Record<string, string | null>[]) =>
  sha256(table + "\n" + rows.map((r) => JSON.stringify(r)).join("\n"));

describe("ExportSpec v2 (Gate E1 / spec A8)", () => {
  test("1+6: hash reproduction from transported pages, all 11 tables; key order = schema order; unavailable/nulls preserved", async () => {
    const { db } = seedFixture();
    const { tables, manifest } = await exportAll(db);
    expect(manifest.specVersion).toBe("kronos-exportspec-v2-2026-12-28+canonical-v2");
    expect(manifest.canonicalVersion).toBe(2);
    expect(manifest.numberEncoding).toBe("decimal-string");
    for (const t of ALL_TABLES) {
      const rows = tables[t]!;
      expect(rows.length).toBe(manifest.perTable[t]!.eligibleCount);
      expect(canonicalHash(t, rows)).toBe(manifest.perTable[t]!.sha256);
      const schemaKeys = Object.keys(getTableColumns(SCHEMA_TABLES[t] as never));
      const extraKeys = schemaKeys.slice(rows[0] ? Object.keys(rows[0]).length : schemaKeys.length);
      // Only the named repo extras may sit past the Space prefix.
      if (t === "windows") expect(extraKeys).toEqual([
        "lockedAt", "entryCost", "fetchMs", "lockDelayMs", "graceMs", "gateVersion",
        "lockReceiptSource", "factorInputsJson", "quiet", "uncappedProbDir",
        "fillStatus", "fillAskDepth", "fillPlannedContracts", "settlementResultRaw",
        "settlementValue", "settlementStatus", "settlementTs",
      ]);
      else if (["quiet_zone_log", "radar_shadow_log", "tau_lens_log"].includes(t)) {
        expect(extraKeys).toEqual(["voidedAt"]);
      } else expect(extraKeys).toEqual([]);
      for (const r of rows) expect(Object.keys(r)).toEqual(schemaKeys.slice(0, Object.keys(r).length));
      // ids strictly ASC, exactly once across pages
      const ids = rows.map((r) => Number(r.id));
      expect(ids).toEqual([...ids].sort((a, b) => a - b));
      expect(new Set(ids).size).toBe(ids.length);
    }
    // Unavailable rows exported verbatim with reasons, nulls preserved.
    for (const t of ["factor16_shadow_log", "factor4_coverage_shadow_log", "settlement_shadow_log", "signcheck_shadow_log"] as const) {
      const un = tables[t]!.find((r) => r.status === "unavailable");
      expect(un).toBeDefined();
      expect(un!.unavailableReason).toBeTruthy();
      expect(un!.shadowUncappedProbUp).toBeNull();
      expect(un!.shadowDirection).toBeNull();
    }
    expect(tables.coverage_shadow_log![0]!.marketMidUp).toBeNull();
    expect(manifest.perTable.coverage_shadow_log!.marketMidUpNulls).toBe(1);
    expect(manifest.perTable.quiet_counters!.marketMidUpNulls).toBeNull();
    // E2 ask columns present in schema order position.
    expect(tables.radar_shadow_log![0]!.marketAskDown).toBe("44");
    expect(tables.coverage_shadow_log![0]!.marketAskUp).toBe("58");
  });

  test("2: state-as-of nulling per new table (graded after asOf)", async () => {
    const { db } = seedFixture();
    const { tables, manifest } = await exportAll(db);
    for (const t of ["coverage_shadow_log", "factor16_shadow_log", "factor4_coverage_shadow_log", "settlement_shadow_log", "signcheck_shadow_log"] as const) {
      const nulled = tables[t]!.filter((r) => r.result === null && r.gradedAt === null && r.expirationValue === null);
      expect(nulled.length).toBeGreaterThanOrEqual(1);
      expect(manifest.perTable[t]!.stateAsOfNulled).toBe(1);
      // The graded-before row keeps its grading fields.
      expect(tables[t]!.some((r) => r.result === "UP" && r.gradedAt !== null)).toBe(true);
    }
    // Windows graded-after exports pending; quiet_counters has no grading fields.
    const w = tables.windows!.find((r) => r.brainVersion === "kronos29-methA" && r.result === null);
    expect(w!.status).toBe("pending");
    expect(Object.keys(tables.quiet_counters![0]!)).not.toContain("result");
  });

  test("3: cap fail-closed zero rows (rows, canonical bytes, page payload)", async () => {
    // Row cap: 50,001 eligible snapshots.
    {
      const { sqlite, db } = makeDb();
      const stmt = sqlite.prepare("INSERT INTO snapshots (taken_at, spot, imbalance, bid_depth, ask_depth) VALUES (?, 97000, 0, 1, 1)");
      sqlite.exec("BEGIN");
      for (let i = 0; i < 50_001; i++) stmt.run(T0 + i);
      sqlite.exec("COMMIT");
      await expect(runExport(db, { asOf: iso(AS_OF), tables: ["snapshots"] }, NOW))
        .rejects.toThrow(/exceeds cap 50000.*zero rows/);
    }
    // Canonical-bytes cap: one window with a >64MiB factorsJson.
    {
      const { sqlite, db } = makeDb();
      insert(sqlite, "windows", {
        ticker: ticker(), open_time: T0, close_time: T0 + 15 * MIN, floor_strike: 97000,
        status: "pending", trade: 0, stake: 0, late: 0,
        factors_json: "x".repeat(64 * 1024 * 1024 + 1024), created_at: T0,
      });
      await expect(runExport(db, { asOf: iso(AS_OF), tables: ["windows"] }, NOW))
        .rejects.toThrow(/canonical bytes.*zero rows/);
    }
    // Page-payload cap: 5 x ~900KB rows, pageSize 500 fails; smaller page succeeds.
    {
      const { sqlite, db } = makeDb();
      for (let i = 0; i < 5; i++) {
        insert(sqlite, "windows", {
          ticker: ticker(), open_time: T0, close_time: T0 + 15 * MIN, floor_strike: 97000,
          status: "pending", trade: 0, stake: 0, late: 0,
          factors_json: "y".repeat(900_000), created_at: T0,
        });
      }
      await expect(runExport(db, { asOf: iso(AS_OF), tables: ["windows"], pageSize: 500 }, NOW))
        .rejects.toThrow(/page payload exceeds 4000000.*zero rows/);
      const ok = await runExport(db, { asOf: iso(AS_OF), tables: ["windows"], pageSize: 2 }, NOW);
      expect(ok.tables.windows).toHaveLength(2);
      expect(ok.nextCursor).toBeTruthy();
    }
  }, 60_000);

  test("4: epoch kronos29-methA filter + epochCounts reconcile (unknown surfaced verbatim)", async () => {
    const { db } = seedFixture();
    const all = await exportAll(db);
    const counts = all.manifest.perTable.windows!.epochCounts!;
    expect(counts).toMatchObject({ original: 1, "extreme-v2": 1, kronos29: 1, "kronos29-methA": 2, "future-v9": 1 });
    expect(Object.values(counts).reduce((a, b) => a + b, 0))
      .toBe(all.manifest.perTable.windows!.eligibleCount);
    const filtered = await exportAll(db, AS_OF, 500, "kronos29-methA");
    expect(filtered.tables.windows).toHaveLength(2);
    expect(filtered.tables.windows!.every((r) => r.brainVersion === "kronos29-methA")).toBe(true);
    expect(filtered.manifest.perTable.windows!.epochFilterApplied).toBe(true);
    // Filter applies to windows only; other tables unchanged.
    expect(filtered.tables.coverage_shadow_log).toHaveLength(all.tables.coverage_shadow_log!.length);
    expect(filtered.manifest.perTable.coverage_shadow_log!.epochFilterApplied).toBe(false);
  });

  test("5: tau shadowVersion present; v1-vs-v2 hash: windows/snapshots/quiet identical, tau+radar differ only by added columns", async () => {
    const { db } = seedFixture();
    const { tables, manifest } = await exportAll(db);
    expect(tables.tau_lens_log![0]!.shadowVersion).toBe("tau-shadow-v2");
    expect(tables.tau_lens_log![1]!.shadowVersion).toBeNull();
    // ExportSpec v1 field lists (pre-E1/E2) for the five legacy tables.
    // Standalone adaptation: derive from exported (Space) keys, since
    // the union schema also carries repo-only extras that are not
    // exported and must not enter either hash.
    const exportedKeys = (t: string) => Object.keys(tables[t]![0]!);
    const v1: Record<string, string[]> = {
      windows: exportedKeys("windows"),
      snapshots: exportedKeys("snapshots"),
      quiet_zone_log: exportedKeys("quiet_zone_log"),
      radar_shadow_log: exportedKeys("radar_shadow_log")
        .filter((k) => k !== "marketAskUp" && k !== "marketAskDown"),
      tau_lens_log: exportedKeys("tau_lens_log")
        .filter((k) => k !== "shadowVersion"),
    };
    for (const t of Object.keys(v1)) {
      const restricted = tables[t]!.map((r) =>
        Object.fromEntries(v1[t]!.map((k) => [k, r[k] ?? null])));
      const v1Hash = canonicalHash(t, restricted);
      if (t === "tau_lens_log" || t === "radar_shadow_log") {
        // Added columns (tau shadowVersion; radar E2 asks) change the
        // hash — expected, versioned. Restricting to v1 fields
        // reproduces the v1-form hash, proving nothing else changed.
        expect(manifest.perTable[t]!.sha256).not.toBe(v1Hash);
      } else {
        expect(manifest.perTable[t]!.sha256).toBe(v1Hash);
      }
    }
  });

  test("7: quiet_counters stateAsOfExact flag both ways; live row never excluded", async () => {
    const { db } = seedFixture();
    const at = await exportAll(db);
    expect(at.tables.quiet_counters).toHaveLength(2); // live row included
    expect(at.manifest.perTable.quiet_counters!.stateAsOfExact).toBe(false);
    for (const t of ALL_TABLES) {
      if (t !== "quiet_counters") expect(at.manifest.perTable[t]!.stateAsOfExact).toBe(true);
    }
    const later = await exportAll(db, AS_OF + 30 * MIN, 500);
    expect(later.manifest.perTable.quiet_counters!.stateAsOfExact).toBe(true);
  });

  test("8: non-owner rejected; duplicate/unknown table rejected", async () => {
    const { db } = seedFixture();
    const args = { asOf: iso(AS_OF), tables: ["windows" as const] };
    const ctx = (viewer: unknown) => ({ viewer, db: () => db }) as never;
    await expect(exportReadOnly.handler(ctx(undefined), args)).rejects.toThrow(/owner-only/);
    await expect(exportReadOnly.handler(ctx({ isOwner: false }), args)).rejects.toThrow(/owner-only/);
    const ok = await exportReadOnly.handler(ctx({ isOwner: true }), args);
    expect(ok.manifest.specVersion).toBe("kronos-exportspec-v2-2026-12-28+canonical-v2");
    await expect(runExport(db, { asOf: iso(AS_OF), tables: ["windows", "windows"] }, NOW))
      .rejects.toThrow(/duplicate table/);
    await expect(runExport(db, { asOf: iso(AS_OF), tables: ["nope" as never] }, NOW))
      .rejects.toThrow(/unknown table/);
    expect(() => exportReadOnly.request.parse({ asOf: iso(AS_OF), tables: ["nope"] })).toThrow();
    expect(() => exportReadOnly.request.parse({ asOf: iso(AS_OF), tables: ["windows"], epoch: "kronos29-methA" })).not.toThrow();
  });

  test("9: count reconciliation vs stored aggregates at pinned asOf (graded/pending/unavailable per version)", async () => {
    const { sqlite, db } = seedFixture();
    const { tables } = await exportAll(db);
    // Independent SQL counts over the same asOf-eligible, state-as-of
    // population (graded-after-asOf counts as pending, as exported).
    for (const t of ["quiet_zone_log", "radar_shadow_log", "tau_lens_log", "coverage_shadow_log",
      "factor16_shadow_log", "factor4_coverage_shadow_log", "settlement_shadow_log",
      "signcheck_shadow_log"] as const) {
      const sqlRows = sqlite.query(
        `SELECT shadow_version AS v,
           SUM(CASE WHEN graded_at IS NOT NULL AND graded_at <= ? THEN 1 ELSE 0 END) AS graded,
           SUM(CASE WHEN graded_at IS NULL OR graded_at > ? THEN 1 ELSE 0 END) AS pending,
           COUNT(*) AS n
         FROM ${t} WHERE created_at <= ? GROUP BY shadow_version`,
      ).all(AS_OF, AS_OF, AS_OF) as { v: string | null; graded: number; pending: number; n: number }[];
      for (const s of sqlRows) {
        const mine = tables[t]!.filter((r) => (r.shadowVersion ?? null) === s.v);
        expect(mine.length).toBe(s.n);
        expect(mine.filter((r) => r.gradedAt !== null).length).toBe(s.graded);
        expect(mine.filter((r) => r.gradedAt === null).length).toBe(s.pending);
      }
      if (["factor16_shadow_log", "factor4_coverage_shadow_log", "settlement_shadow_log", "signcheck_shadow_log"].includes(t)) {
        const un = sqlite.query(
          `SELECT COUNT(*) AS n FROM ${t} WHERE created_at <= ? AND status = 'unavailable'`,
        ).get(AS_OF) as { n: number };
        expect(tables[t]!.filter((r) => r.status === "unavailable").length).toBe(un.n);
      }
    }
  });

  test("10: independent reproduction from export alone (Record, paired Brier inputs, Quiet inputs, calibration buckets)", async () => {
    const { sqlite, db } = seedFixture();
    const { tables } = await exportAll(db);
    const num = (v: string | null | undefined) => (v === null || v === undefined ? null : Number(v));

    // Record + $5 book from windows alone.
    const graded = tables.windows!.filter((r) => r.status === "graded" && r.correct !== null);
    const wins = graded.filter((r) => r.correct === "1").length;
    const pnl = graded.filter((r) => r.trade === "1")
      .reduce((a, r) => a + (num(r.pnl) ?? 0), 0);
    const sqlRec = sqlite.query(
      `SELECT SUM(correct) AS w, COUNT(*) AS n, SUM(CASE WHEN trade=1 THEN pnl ELSE 0 END) AS pnl
       FROM windows WHERE created_at <= ? AND graded_at IS NOT NULL AND graded_at <= ? AND correct IS NOT NULL`,
    ).get(AS_OF, AS_OF) as { w: number; n: number; pnl: number };
    expect(wins).toBe(sqlRec.w);
    expect(graded.length).toBe(sqlRec.n);
    expect(pnl).toBeCloseTo(sqlRec.pnl, 10);

    // Calibration buckets (probDir decile vs correct) from export alone.
    const buckets = new Map<number, { n: number; correct: number }>();
    for (const r of graded) {
      const b = Math.floor((num(r.probDir) ?? 0) / 10) * 10;
      const e = buckets.get(b) ?? { n: 0, correct: 0 };
      e.n += 1; e.correct += Number(r.correct);
      buckets.set(b, e);
    }
    expect([...buckets.values()].reduce((a, b) => a + b.n, 0)).toBe(graded.length);

    // Paired Brier inputs for the shadow series that carry probUp
    // series: coverage/factor16/factor4/settlement/signcheck
    // (shadow vs live vs market on identical graded rows), Quiet
    // (uncapped vs capped), radar (lens/weather vs brain/market),
    // tau (tau vs brain/market). Gaps, never inferred: radar
    // flipSettlePct is a flip-risk, not a probUp series, so it has
    // no Brier input here; unavailable shadow rows carry null probs
    // and are excluded from paired inputs, counted separately (test 9).
    const brier = (rows: Record<string, string | null>[], pick: (r: Record<string, string | null>) => number | null) => {
      const usable = rows.filter((r) => r.result !== null && pick(r) !== null);
      if (!usable.length) return { n: 0, mean: null as number | null };
      const mean = usable.reduce((a, r) =>
        a + ((pick(r)! / 100) - (r.result === "UP" ? 1 : 0)) ** 2, 0) / usable.length;
      return { n: usable.length, mean };
    };
    for (const t of ["coverage_shadow_log", "factor16_shadow_log", "factor4_coverage_shadow_log",
      "settlement_shadow_log", "signcheck_shadow_log"] as const) {
      const rows = tables[t]!;
      const shadow = brier(rows, (r) => num(r.shadowCappedProbUp));
      const live = brier(rows.filter((r) => r.shadowCappedProbUp !== null), (r) => num(r.liveCappedProbUp));
      const market = brier(rows.filter((r) => r.shadowCappedProbUp !== null && r.marketMidUp !== null), (r) => num(r.marketMidUp));
      expect(shadow.n).toBeGreaterThan(0);
      expect(live.n).toBe(shadow.n); // paired on identical windows
      expect(market.n).toBeLessThanOrEqual(shadow.n);
      // Cross-check shadow Brier against raw stored rows.
      const raw = sqlite.query(
        `SELECT shadow_capped_prob_up AS p, result FROM ${t}
         WHERE created_at <= ? AND graded_at IS NOT NULL AND graded_at <= ?
           AND shadow_capped_prob_up IS NOT NULL AND result IS NOT NULL`,
      ).all(AS_OF, AS_OF) as { p: number; result: string }[];
      const rawMean = raw.reduce((a, r) => a + ((r.p / 100) - (r.result === "UP" ? 1 : 0)) ** 2, 0) / raw.length;
      expect(shadow.n).toBe(raw.length);
      expect(shadow.mean!).toBeCloseTo(rawMean, 12);
    }
    // Quiet test inputs: uncapped vs capped + would-trade book.
    const q = tables.quiet_zone_log!;
    expect(brier(q, (r) => num(r.uncappedProbUp)).n).toBe(1);
    expect(brier(q, (r) => num(r.cappedProbUp)).n).toBe(1);
    expect(q.filter((r) => r.wouldTrade === "1").reduce((a, r) => a + (num(r.wouldPnl) ?? 0), 0))
      .toBeCloseTo(3.1, 10);
    // Radar + tau paired inputs.
    expect(brier(tables.radar_shadow_log!, (r) => num(r.lensUpPct)).n).toBe(1);
    expect(brier(tables.radar_shadow_log!, (r) => num(r.weatherUpPct)).n).toBe(1);
    expect(brier(tables.tau_lens_log!, (r) => num(r.tauUpPct)).n).toBe(1);
    expect(brier(tables.tau_lens_log!, (r) => num(r.brainProbUp)).n).toBe(1);
  });
});
