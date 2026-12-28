// Space-parity guards (2026-12-28): the standalone GitHub server must
// function exactly like the Kronos Space app — same three actions,
// same brain era, same 11 Space tables/fields, same getState shape —
// while its database/record stays separate from the canonical Space
// record (never merged/imported) and GitHub Pages stays a labeled
// static preview. Repo-only tables/columns are retained in the schema
// for migration safety only; no repo-only action may reappear.
import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { getTableColumns } from "drizzle-orm";
import { Actions, __test } from "../src/actions";
import * as schema from "../src/schema";
import {
  catchUpDue, createActionTable, createApp, createStandaloneCtx,
  nextBoundaryDelayMs, openDatabase, rateLimitClientKey, runAction,
} from "../src/standalone";

const root = resolve(import.meta.dir, "..", "..");
const migrationsFolder = join(root, "drizzle");
const silent = { log: () => {}, error: () => {} };

const SPACE_TABLES = [
  "windows", "snapshots", "quiet_zone_log", "radar_shadow_log", "tau_lens_log",
  "coverage_shadow_log", "factor16_shadow_log", "factor4_coverage_shadow_log",
  "settlement_shadow_log", "signcheck_shadow_log", "quiet_counters",
] as const;
const REPO_ONLY_TABLES = [
  "push_config", "push_subscriptions", "push_alert_log", "feed_health",
  "scheduler_state", "methodology_shadow_log", "quiet_counter_state",
] as const;

// Space getState top-level keys (stateResponse in the Space actions.ts).
const SPACE_STATE_KEYS = [
  "ok", "error", "health", "fetchedAt", "window", "spot", "spots", "chart",
  "brain", "decision", "quietCounters", "freshness", "recorded", "missed",
  "record", "ledger", "quietLog", "radar", "radarLog", "coverageLog",
  "factor16Log", "factor4Log", "settlementLog", "signcheckLog",
];

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

async function tempDb() {
  const dir = await mkdtemp(join(tmpdir(), "kronos-parity-test-"));
  const opened = await openDatabase({
    url: `file:${join(dir, "kronos.db")}`, migrationsFolder,
  });
  return {
    ...opened,
    cleanup: async () => {
      try { opened.client.close(); } catch { /* already closed */ }
      await rm(dir, { recursive: true, force: true });
    },
  };
}

describe("parity: action surface is exactly the Space three", () => {
  test("exportReadOnly, getState, recordMinute5 — nothing else", () => {
    expect(Object.keys(Actions).sort()).toEqual(
      ["exportReadOnly", "getState", "recordMinute5"]);
    expect([...createActionTable().keys()].sort()).toEqual(
      ["exportReadOnly", "getState", "recordMinute5"]);
    // Era tag + Quiet cap are the Space values.
    expect(__test.BRAIN_VERSION).toBe("kronos29-methA");
  });

  test("removed repo actions are unknown (404), not silently served", async () => {
    const db = await tempDb();
    try {
      const app = createApp({ db: db.db, clientDist: join(root, "client/dist"), logger: silent });
      for (const action of ["getHistory", "getPushKey", "subscribePush", "sendTestPush"]) {
        const res = await app(new Request("https://example.test/actions", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, args: {} }),
        }), "127.0.0.1");
        expect(res.status).toBe(404);
      }
    } finally { await db.cleanup(); }
  });

  test("client has no adapter/history/audit modules; PublicFeed is fallback-only", () => {
    for (const f of ["spaceState.ts", "AuditPanel.tsx", "history.ts"]) {
      expect(existsSync(join(root, "client/src", f))).toBe(false);
    }
    const app = readFileSync(join(root, "client/src/App.tsx"), "utf8");
    expect(app).not.toContain("spaceState");
    expect(app).not.toContain("adaptState");
    expect(app).toContain('type State = ApiResponse<typeof api, "getState">;');
    expect(app).toContain("{state.error && !d && <PublicFeed");
    const feed = readFileSync(join(root, "client/src/PublicFeed.tsx"), "utf8");
    expect(feed).toContain("Preview feed only — live Kronos call in Space");
    expect(feed).toContain("canonical record are in the Kronos Space (canonical)");
  });
});

describe("parity: schema union", () => {
  test("11 Space tables present with Space fields; repo extras retained after", () => {
    const byName: Record<string, unknown> = {
      windows: schema.windows, snapshots: schema.snapshots,
      quiet_zone_log: schema.quietZoneLog, radar_shadow_log: schema.radarShadowLog,
      tau_lens_log: schema.tauLensLog, coverage_shadow_log: schema.coverageShadowLog,
      factor16_shadow_log: schema.factor16ShadowLog,
      factor4_coverage_shadow_log: schema.factor4CoverageShadowLog,
      settlement_shadow_log: schema.settlementShadowLog,
      signcheck_shadow_log: schema.signcheckShadowLog,
      quiet_counters: schema.quietCounters,
      push_config: schema.pushConfig, push_subscriptions: schema.pushSubscriptions,
      push_alert_log: schema.pushAlertLog, feed_health: schema.feedHealth,
      scheduler_state: schema.schedulerState,
      methodology_shadow_log: schema.methodologyShadowLog,
      quiet_counter_state: schema.quietCounterState,
    };
    for (const t of [...SPACE_TABLES, ...REPO_ONLY_TABLES]) {
      expect(byName[t], t).toBeDefined();
    }
    const keys = (t: string) => Object.keys(getTableColumns(byName[t] as never));
    // Missing-in-repo Space columns now present, in Space position.
    expect(keys("windows")).toContain("missedReason");
    expect(keys("windows").indexOf("missedReason"))
      .toBe(keys("windows").indexOf("createdAt") - 1);
    for (const t of ["quiet_zone_log", "radar_shadow_log", "tau_lens_log"]) {
      expect(keys(t)).toContain("shadowVersion");
      expect(keys(t).at(-1)).toBe("voidedAt"); // repo extra, after Space fields
    }
    for (const t of SPACE_TABLES.slice(5, 10)) {
      expect(keys(t)).toContain("marketAskUp");
      expect(keys(t)).toContain("marketAskDown");
      expect(keys(t)).toContain("shadowVersion");
    }
    expect(keys("quiet_counters")).toEqual([
      "id", "ticker", "openTime", "closeTime", "calls", "observing",
      "observations", "lastCategory", "counterVersion", "updatedAt", "createdAt",
    ]);
  });

  test("journal matches migration files, 22 entries through 0022", () => {
    const journal = JSON.parse(
      readFileSync(join(migrationsFolder, "meta/_journal.json"), "utf8")) as {
      entries: { idx: number; tag: string }[];
    };
    const files = readdirSync(migrationsFolder)
      .filter((f) => f.endsWith(".sql")).sort();
    expect(journal.entries).toHaveLength(22);
    expect(journal.entries.map((e) => e.idx)).toEqual(
      Array.from({ length: 22 }, (_, i) => i));
    expect(journal.entries.map((e) => `${e.tag}.sql`)).toEqual(files);
    expect(files.at(-1)).toBe("0022_space_parity_shadow_logs_quiet_counters.sql");
  });

  test("fresh DB has exactly Space + retained repo tables", async () => {
    const db = await tempDb();
    try {
      const res = await db.client.execute(
        "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name");
      const tables = res.rows.map((r) => String(r.name))
        .filter((n) => !n.startsWith("sqlite_") && n !== "__drizzle_migrations");
      expect(tables.sort()).toEqual([...SPACE_TABLES, ...REPO_ONLY_TABLES].sort());
    } finally { await db.cleanup(); }
  });

  test("upgrade from 0021 fixture: legacy rows preserved, 0022 additive", () => {
    const sqlite = new Database(":memory:");
    const files = readdirSync(migrationsFolder)
      .filter((f) => f.endsWith(".sql")).sort();
    const apply = (f: string) => {
      for (const stmt of readFileSync(join(migrationsFolder, f), "utf8")
        .split("--> statement-breakpoint")) {
        if (stmt.trim()) sqlite.exec(stmt);
      }
    };
    for (const f of files.filter((f) => f < "0022")) apply(f);
    const t0 = 1798477200000;
    // Legacy graded + void windows, push + methodology rows: all retained.
    sqlite.exec(`INSERT INTO windows (ticker, open_time, close_time, floor_strike, status, direction, prob_dir, brain_version, locked_at, settlement_result_raw, created_at)
      VALUES ('LEGACY-1', ${t0}, ${t0 + 900000}, 97000, 'graded', 'UP', 60, 'kronos29', ${t0 + 300000}, 'yes', ${t0})`);
    sqlite.exec(`INSERT INTO windows (ticker, open_time, close_time, floor_strike, status, created_at)
      VALUES ('LEGACY-VOID', ${t0 + 900000}, ${t0 + 1800000}, 97000, 'void', ${t0})`);
    sqlite.exec(`INSERT INTO push_config (public_key, private_key, created_at) VALUES ('pub', 'priv', ${t0})`);
    sqlite.exec(`INSERT INTO methodology_shadow_log (ticker, kind, stratum, cohort, open_time, close_time, floor_strike, logged_at, logged_minute, direction, shadow_prob_up, created_at)
      VALUES ('LEGACY-1', 'm9-settlement', 'minute5', 'c', ${t0}, ${t0 + 900000}, 97000, ${t0 + 300000}, 5, 'UP', 61, ${t0})`);
    const before = sqlite.query("SELECT * FROM windows ORDER BY id").all() as Record<string, unknown>[];
    apply("0022_space_parity_shadow_logs_quiet_counters.sql");
    const after = sqlite.query("SELECT * FROM windows ORDER BY id").all() as Record<string, unknown>[];
    expect(after).toHaveLength(2);
    for (let i = 0; i < 2; i++) {
      for (const [k, v] of Object.entries(before[i]!)) expect(after[i]?.[k]).toBe(v);
      expect(after[i]?.missed_reason ?? null).toBeNull(); // never backfilled/invented
    }
    expect(sqlite.query("SELECT count(*) AS n FROM push_config").get())
      .toEqual({ n: 1 });
    expect(sqlite.query("SELECT count(*) AS n FROM methodology_shadow_log").get())
      .toEqual({ n: 1 });
    for (const t of SPACE_TABLES.slice(5)) {
      expect(sqlite.query(`SELECT count(*) AS n FROM ${t}`).get()).toEqual({ n: 0 });
    }
    sqlite.close();
  });
});

describe("parity: getState / recordMinute5 / export owner gates", () => {
  test("offline feeds: recordMinute5 + getState keep exact Space shapes", async () => {
    const db = await tempDb();
    try {
      // Seed one graded methA window so ledger/aggregate paths run.
      const now = Date.now();
      await db.db.insert(schema.windows).values({
        ticker: "KXBTC15M-PARITY-1",
        openTime: new Date(now - 3600_000), closeTime: new Date(now - 2700_000),
        floorStrike: 97000, status: "graded", direction: "UP",
        probUp: 60, probDir: 60, flipRisk: 40, trade: 0, stake: 0,
        brainVersion: "kronos29-methA", result: "UP",
        expirationValue: 97100, correct: 1, pnl: 0,
        gradedAt: new Date(now - 2600_000),
        createdAt: new Date(now - 3300_000),
      });
      globalThis.fetch = (async () =>
        new Response("offline", { status: 503 })) as unknown as typeof fetch;
      const table = createActionTable();
      // Scheduler ctx is non-owner; recordMinute5 still runs (no owner
      // needed) and returns exactly the Space response keys.
      const tick = await runAction(
        table, createStandaloneCtx(db.db, false), "recordMinute5", {},
      ) as Record<string, unknown>;
      expect(Object.keys(tick).sort()).toEqual(
        ["direction", "graded", "health", "note", "probDir"]);
      expect(tick.direction).toBeNull();

      const state = await runAction(
        table, createStandaloneCtx(db.db, false), "getState", {},
      ) as Record<string, any>;
      expect(Object.keys(state)).toEqual(SPACE_STATE_KEYS);
      expect(state.ledger).toHaveLength(1);
      expect(state.ledger[0].ticker).toBe("KXBTC15M-PARITY-1");
      expect(state.ledger[0].missedReason).toBeNull();
      expect(state.record.allEpochs.right).toBe(1);
      // No fake zero shadows: shadow logs are real (empty) aggregates.
      expect(state.coverageLog.logged).toBe(0);
      expect(state.factor16Log.logged).toBe(0);
      expect(state.settlementLog.logged).toBe(0);
      expect(state.signcheckLog.review.threshold).toBe(100);
    } finally { await db.cleanup(); }
  });

  test("exportReadOnly fails closed for non-owner, works for owner", async () => {
    const db = await tempDb();
    try {
      const table = createActionTable();
      const args = {
        asOf: new Date(Date.now() - 1000).toISOString(),
        tables: [...SPACE_TABLES],
      };
      await expect(runAction(
        table, createStandaloneCtx(db.db, false), "exportReadOnly", args,
      )).rejects.toThrow("owner-only");
      const out = await runAction(
        table, createStandaloneCtx(db.db, true), "exportReadOnly", args,
      ) as { manifest: { specVersion: string; tables: string[] } };
      expect(out.manifest.specVersion)
        .toBe("kronos-exportspec-v2-2026-12-28+canonical-v2");
      expect(out.manifest.tables).toEqual([...SPACE_TABLES]);

      // HTTP: unauthenticated local mode is non-owner (500, zero rows);
      // Basic-authenticated requests are the owner.
      const open = createApp({ db: db.db, clientDist: join(root, "client/dist"), logger: silent });
      const denied = await open(new Request("https://example.test/actions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "exportReadOnly", args }),
      }), "127.0.0.1");
      expect(denied.status).toBe(500);
      const authed = createApp({
        db: db.db, clientDist: join(root, "client/dist"), logger: silent,
        auth: { user: "owner", password: "test-only" },
      });
      const ok = await authed(new Request("https://example.test/actions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Basic ${Buffer.from("owner:test-only").toString("base64")}`,
        },
        body: JSON.stringify({ action: "exportReadOnly", args }),
      }), "127.0.0.1");
      expect(ok.status).toBe(200);
    } finally { await db.cleanup(); }
  });
});

describe("parity: standalone scheduler helpers", () => {
  test("boundary alignment + catch-up grace", () => {
    expect(nextBoundaryDelayMs(60_000, 60_000)).toBe(60_000);
    expect(nextBoundaryDelayMs(60_001, 60_000)).toBe(59_999);
    expect(nextBoundaryDelayMs(0, 0)).toBe(0);
    expect(catchUpDue(1000, 2000, 5000)).toBe(true);
    expect(catchUpDue(1000, 7000, 5000)).toBe(false);
    expect(catchUpDue(null, 2000, 5000)).toBe(false);
  });

  test("rate-limit key ignores forwarding headers unless proxy trusted", () => {
    const headers = { get: (n: string) => n === "x-forwarded-for" ? "1.2.3.4, 5.6.7.8" : null };
    expect(rateLimitClientKey(headers, "local", false)).toBe("local");
    expect(rateLimitClientKey(headers, "local", true)).toBe("xff:5.6.7.8");
  });
});
