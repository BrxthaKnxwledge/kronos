import { describe, expect, setSystemTime, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as schema from "../src/schema";
import { MINUTE_5_FETCH_GRACE_MS } from "../src/audit";
import {
  createActionTable, createApp, openDatabase,
  type AppHandler, type Logger, type OpenedDatabase,
} from "../src/standalone";

const migrationsFolder = resolve(import.meta.dir, "..", "..", "drizzle");
const silentLogger: Logger = { log: () => {}, error: () => {} };

async function openTempDatabase(): Promise<OpenedDatabase & { dir: string; cleanup: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), "kronos-db-test-"));
  const opened = await openDatabase({ url: `file:${join(dir, "kronos.db")}`, migrationsFolder });
  return {
    ...opened,
    dir,
    cleanup: async () => {
      try { opened.client.close(); } catch { /* already closed */ }
      await rm(dir, { recursive: true, force: true });
    },
  };
}

async function callAction(app: AppHandler, action: string, args: Record<string, unknown> = {}): Promise<any> {
  const res = await app(new Request("https://example.test/actions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, args }),
  }), "127.0.0.1");
  const text = await res.text();
  expect(res.status, text).toBe(200);
  const body = JSON.parse(text) as { data: unknown };
  return body.data;
}

function windowRow(
  row: Partial<typeof schema.windows.$inferInsert>
  & Pick<typeof schema.windows.$inferInsert, "ticker" | "status" | "openTime" | "closeTime">,
): typeof schema.windows.$inferInsert {
  return { floorStrike: 50000, trade: 0, stake: 0, ...row };
}

describe("SQLite migrations", () => {
  test("apply every migration, create the expected tables and columns, and reopen safely", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "kronos-migration-test-"));
    const url = `file:${join(tempDir, "kronos.db")}`;
    let opened = await openDatabase({ url, migrationsFolder });
    try {
      const tablesResult = await opened.client.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
      );
      const tables = tablesResult.rows.map((r) => String(r.name));
      for (const name of [
        "windows", "snapshots", "quiet_zone_log", "radar_shadow_log", "tau_lens_log",
        "push_config", "push_subscriptions", "push_alert_log", "scheduler_state", "feed_health",
        "methodology_shadow_log", "quiet_counter_state",
      ]) {
        expect(tables).toContain(name);
      }

      const columnNames = async (table: string): Promise<string[]> => {
        const res = await opened.client.execute(`PRAGMA table_info(${table})`);
        return res.rows.map((r) => String(r.name));
      };
      expect(await columnNames("windows")).toEqual(expect.arrayContaining([
        "locked_at", "entry_cost", "quiet", "uncapped_prob_dir", "brain_version",
        "extreme_json", "settlement_result_raw", "settlement_value",
        "settlement_status", "settlement_ts", "fill_status", "fill_ask_depth", "fill_planned_contracts",
        "factor_inputs_json", "fetch_ms", "lock_delay_ms", "grace_ms", "gate_version", "lock_receipt_source",
      ]));
      expect(await columnNames("push_subscriptions")).toEqual(expect.arrayContaining([
        "minute5", "flip", "quiet", "trade_settled", "feed_health",
        "snooze_until", "muted_ticker",
        "last_delivery_at", "last_delivery_ok", "last_delivery_status", "last_delivery_error", "last_delivery_kind",
        "owner_token_hash",
      ]));
      expect(await columnNames("push_alert_log")).toEqual(expect.arrayContaining([
        "event_key", "ticker", "kind", "status", "attempts", "sent_at",
      ]));
      expect(await columnNames("feed_health")).toEqual(expect.arrayContaining([
        "feed_key", "name", "critical", "last_ok_at", "failing_since", "last_zero_reason",
        "consecutive_failures", "checks", "failures",
      ]));
      expect(await columnNames("push_alert_log")).toEqual(expect.arrayContaining(["event_key", "ticker", "kind"]));
      expect(await columnNames("scheduler_state")).toEqual(expect.arrayContaining([
        "first_started_at", "last_ok_at", "last_error", "last_note", "tick_count",
      ]));

      const migrationsResult = await opened.client.execute("SELECT count(*) AS n FROM __drizzle_migrations");
      expect(Number(migrationsResult.rows[0]?.n)).toBe(21);

      await opened.db.insert(schema.windows).values({
        ticker: "KXBTC15M-PERSIST-00",
        openTime: new Date(1_000),
        closeTime: new Date(2_000),
        floorStrike: 50000,
        status: "missed",
      });
      opened.client.close();

      opened = await openDatabase({ url, migrationsFolder });
      const rows = await opened.db.select().from(schema.windows);
      expect(rows.map((r) => r.ticker)).toEqual(["KXBTC15M-PERSIST-00"]);
      const migrationsAgain = await opened.client.execute("SELECT count(*) AS n FROM __drizzle_migrations");
      expect(Number(migrationsAgain.rows[0]?.n)).toBe(21);
    } finally {
      try { opened.client.close(); } catch { /* already closed */ }
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

describe("database-backed actions", () => {
  test("getHistory pages, filters, and summarizes rows from SQLite", async () => {
    const db = await openTempDatabase();
    try {
      const now = Date.now();
      const hour = 3600_000;
      const minute = 60_000;
      const missedClose = new Date(now - 3 * hour);
      const winClose = new Date(now - 2 * hour);
      const lossClose = new Date(now - hour);
      const pendingClose = new Date(now + 5 * minute);

      await db.db.insert(schema.windows).values([
        windowRow({
          ticker: "KXBTC15M-DB-MISSED",
          status: "missed",
          openTime: new Date(missedClose.getTime() - 15 * minute),
          closeTime: missedClose,
        }),
        windowRow({
          ticker: "KXBTC15M-DB-WIN",
          status: "graded",
          openTime: new Date(winClose.getTime() - 15 * minute),
          closeTime: winClose,
          direction: "UP",
          probUp: 60,
          probDir: 60,
          flipRisk: 40,
          askDir: 0.55,
          edge: 0.05,
          trade: 1,
          stake: 5,
          contracts: 8,
          fee: 0.13,
          entryCost: 4.53,
          lockedAt: new Date(winClose.getTime() - 10 * minute),
          spot: 50010,
          brainVersion: "kronos29",
          quiet: 0,
          uncappedProbDir: 60,
          recordMinute: 5,
          late: 0,
          fetchMs: 1_000,
          lockDelayMs: 1_000,
          graceMs: 20_000,
          result: "UP",
          expirationValue: 50020,
          correct: 1,
          pnl: 3,
          gradedAt: new Date(winClose.getTime() + 5_000),
          settlementResultRaw: "yes",
          settlementValue: 1,
          settlementStatus: "settled",
          settlementTs: "2026-12-28T00:00:00Z",
        }),
        windowRow({
          ticker: "KXBTC15M-DB-LOSS",
          status: "graded",
          openTime: new Date(lossClose.getTime() - 15 * minute),
          closeTime: lossClose,
          direction: "DOWN",
          probUp: 40,
          probDir: 60,
          flipRisk: 40,
          askDir: 0.55,
          edge: 0.05,
          trade: 1,
          stake: 5,
          contracts: 8,
          fee: 0.13,
          entryCost: 4.53,
          lockedAt: new Date(lossClose.getTime() - 10 * minute),
          spot: 50010,
          brainVersion: "kronos29",
          quiet: 0,
          uncappedProbDir: 60,
          recordMinute: 5,
          late: 0,
          fetchMs: 4_000,
          lockDelayMs: 25_000,
          graceMs: 20_000,
          result: "UP",
          expirationValue: 50020,
          correct: 0,
          pnl: -5,
          gradedAt: new Date(lossClose.getTime() + 5_000),
          settlementResultRaw: "yes",
          settlementValue: 1,
          settlementStatus: "settled",
          settlementTs: "2026-12-28T00:00:00Z",
        }),
        windowRow({
          ticker: "KXBTC15M-DB-PENDING",
          status: "pending",
          openTime: new Date(pendingClose.getTime() - 15 * minute),
          closeTime: pendingClose,
          direction: "UP",
          probUp: 60,
          probDir: 60,
          flipRisk: 40,
          askDir: 0.55,
          edge: 0.05,
          spot: 50000,
          brainVersion: "kronos29",
          quiet: 0,
          uncappedProbDir: 60,
          recordMinute: 5,
          late: 0,
        }),
      ]);

      const app = createApp({
        db: db.db,
        table: createActionTable(),
        clientDist: db.dir,
        logger: silentLogger,
      });

      const first = await callAction(app, "getHistory", { limit: 2 });
      expect(first.total).toBe(4);
      expect(first.filteredTotal).toBe(4);
      expect(first.hasMore).toBe(true);
      expect(first.rows.map((r: { ticker: string }) => r.ticker))
        .toEqual(["KXBTC15M-DB-PENDING", "KXBTC15M-DB-LOSS"]);
      expect(first.rows[0].status).toBe("pending");
      expect(first.rows[0].fetchMs).toBeNull();
      expect(first.rows[0].lockDelayMs).toBeNull();
      expect(first.rows[0].graceMs).toBeNull();
      expect(first.rows[1].pnl).toBe(-5);
      expect(first.rows[1].fetchMs).toBe(4_000);
      expect(first.rows[1].lockDelayMs).toBe(25_000);
      expect(first.rows[1].graceMs).toBe(20_000);
      // Rows carry no point-in-time receipt: unknown, never matched (M11).
      expect(first.summary).toEqual({
        total: 4, checked: 3, matched: 0, unknown: 3, mismatches: 0, allMatch: false,
        cardMismatches: 0, lockMismatches: 0, inputMismatches: 0, settlementMismatches: 0,
        proofCaptured: 2, proofPartial: 0, proofLegacy: 0, pending: 1, graded: 2, missed: 1, void: 0, failed: [],
      });
      expect(first.timing).toEqual({
        timed: 2, withinGrace: 1, overGrace: 1,
        fetchAvgMs: 2_500, fetchMaxMs: 4_000,
        lockDelayAvgMs: 13_000, lockDelayMaxMs: 25_000,
        maxOverGraceMs: 5_000,
      });
      expect(first.filtered).toEqual({ right: 1, wrong: 1, trades: 2, pnl: -2, overGrace: 1 });

      const second = await callAction(app, "getHistory", { limit: 2, offset: 2 });
      expect(second.hasMore).toBe(false);
      expect(second.rows.map((r: { ticker: string }) => r.ticker))
        .toEqual(["KXBTC15M-DB-WIN", "KXBTC15M-DB-MISSED"]);
      expect(second.rows[0].lockReceipt).toEqual({
        lockedAt: new Date(winClose.getTime() - 10 * minute).toISOString(),
        entryAsk: 0.55, contracts: 8, fee: 0.13, cost: 4.53, brainVersion: "kronos29",
        pointInTime: null,
      });

      const filtered = await callAction(app, "getHistory", {
        status: "graded", trade: "trade", result: "UP", search: "db-",
      });
      expect(filtered.total).toBe(4);
      expect(filtered.filteredTotal).toBe(2);
      expect(filtered.hasMore).toBe(false);
      expect(filtered.rows.map((r: { ticker: string }) => r.ticker))
        .toEqual(["KXBTC15M-DB-LOSS", "KXBTC15M-DB-WIN"]);
      expect(filtered.filtered).toEqual({ right: 1, wrong: 1, trades: 2, pnl: -2, overGrace: 1 });
      expect(filtered.timing).toEqual(first.timing);
      expect(filtered.summary.mismatches).toBe(0);

      const overGrace = await callAction(app, "getHistory", { flag: "over-grace" });
      expect(overGrace.total).toBe(4);
      expect(overGrace.filteredTotal).toBe(1);
      expect(overGrace.rows.map((r: { ticker: string }) => r.ticker)).toEqual(["KXBTC15M-DB-LOSS"]);
      expect(overGrace.timing).toEqual({
        timed: 1, withinGrace: 0, overGrace: 1,
        fetchAvgMs: 4_000, fetchMaxMs: 4_000,
        lockDelayAvgMs: 25_000, lockDelayMaxMs: 25_000,
        maxOverGraceMs: 5_000,
      });
      expect(overGrace.filtered).toEqual({ right: 0, wrong: 1, trades: 1, pnl: -5, overGrace: 1 });

      const withinOnly = await callAction(app, "getHistory", { search: "db-win" });
      expect(withinOnly.filteredTotal).toBe(1);
      expect(withinOnly.timing).toEqual({
        timed: 1, withinGrace: 1, overGrace: 0,
        fetchAvgMs: 1_000, fetchMaxMs: 1_000,
        lockDelayAvgMs: 1_000, lockDelayMaxMs: 1_000,
        maxOverGraceMs: null,
      });
    } finally {
      await db.cleanup();
    }
  });

  test("recordMinute5 records a pending window and updates the scheduler heartbeat", async () => {
    const db = await openTempDatabase();
    const originalFetch = globalThis.fetch;
    const now = Date.parse("2026-12-28T04:05:00.000Z");
    setSystemTime(new Date(now));
    const openTime = new Date(now - 5 * 60_000);
    const closeTime = new Date(openTime.getTime() + 15 * 60_000);
    const market = {
      ticker: "KXBTC15M-DBREC-00",
      open_time: openTime.toISOString(),
      close_time: closeTime.toISOString(),
      floor_strike: 50000,
      yes_ask_dollars: "0.55",
      no_ask_dollars: "0.45",
      yes_bid_dollars: "0.54",
      no_bid_dollars: "0.46",
      status: "active",
    };
    const candles = Array.from({ length: 90 }, (_, i) => {
      const t = Math.floor((now - (90 - i) * 60_000) / 1000);
      const close = 50000 + Math.sin(i * 1.7) * 28 + i * 0.4;
      return [t, close - 3, close + 3, close - 1, close, 10];
    });

    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("series_ticker=KXBTC15M&status=open")) return Response.json({ markets: [market] });
      if (url.includes("series_ticker=KXBTC15M&status=settled")) return Response.json({ markets: [] });
      if (url.includes("/products/BTC-USD/ticker")) {
        return Response.json({ price: "50020.0", time: new Date().toISOString() });
      }
      if (url.includes("api.kraken.com/0/public/Ticker")) {
        return Response.json({ result: { XXBTZUSD: { c: ["50021.0"] } } });
      }
      if (url.includes("bitstamp.net/api/v2/ticker/btcusd")) {
        return Response.json({ last: "50019.0", timestamp: String(Math.floor(Date.now() / 1000)) });
      }
      if (url.includes("api.gemini.com/v1/pubticker/btcusd")) return Response.json({ last: "50020.0" });
      if (url.includes("/products/BTC-USD/candles")) return Response.json(candles);
      if (url.includes("/products/ETH-USD/candles")) return Response.json([]);
      if (url.includes("/products/BTC-USD/book")) {
        return Response.json({
          bids: [["50019.0", "2.0"], ["50000.0", "3.0"]],
          asks: [["50021.0", "1.5"], ["50040.0", "2.0"]],
        });
      }
      if (url.includes("/products/BTC-USD/trades")) return Response.json([]);
      if (url.includes("/orderbook")) {
        return Response.json({
          orderbook_fp: { yes_dollars: [["0.55", "100"]], no_dollars: [["0.45", "100"]] },
        });
      }
      return new Response("offline", { status: 503 });
    }) as unknown as typeof fetch;

    try {
      const app = createApp({
        db: db.db,
        table: createActionTable(),
        clientDist: db.dir,
        logger: silentLogger,
      });
      const result = await callAction(app, "recordMinute5", {
        dispatchAlerts: false,
        intervalMs: 60_000,
      });

      expect(result.note).toBe("recorded-minute-5");
      expect(result.graded).toBe(0);
      expect(result.voided).toBe(0);
      expect(result.missed).toBe(0);
      expect(["UP", "DOWN"]).toContain(result.direction);
      expect(typeof result.probDir).toBe("number");

      const rows = await db.db.select().from(schema.windows);
      expect(rows.length).toBe(1);
      const row = rows[0]!;
      expect(row.ticker).toBe(market.ticker);
      expect(row.status).toBe("pending");
      expect(row.direction).toBe(result.direction);
      expect(row.probDir).toBe(result.probDir);
      expect(row.brainVersion).toBe("kronos29-mA-2026-12-28");
      expect(row.recordMinute).toBeGreaterThanOrEqual(5);
      expect(row.recordMinute).toBeLessThanOrEqual(6.5);
      expect(row.late).toBe(0);
      expect(row.fetchMs).toBe(0);
      expect(row.lockDelayMs).toBe(0);
      expect(row.graceMs).toBe(MINUTE_5_FETCH_GRACE_MS);
      expect(row.factorInputsJson).not.toBeNull();
      const inputReceipt = JSON.parse(row.factorInputsJson!) as {
        ok: boolean; checked: number; afterLock: number[];
        factors: Array<{ rank: number; timestamp: string; fingerprint: string }>;
      };
      expect(inputReceipt.ok).toBe(true);
      expect(inputReceipt.checked).toBe(29);
      expect(inputReceipt.afterLock).toEqual([]);
      expect(inputReceipt.factors).toHaveLength(29);
      expect(inputReceipt.factors.every((f) => typeof f.timestamp === "string" && /^[0-9a-f]{64}$/.test(f.fingerprint))).toBe(true);
      expect(row.closeTime.getTime()).toBe(closeTime.getTime());
      if (row.trade === 1) {
        expect(row.stake).toBe(row.entryCost!);
        expect(row.contracts).toBeGreaterThan(0);
        expect(row.fee).toBeGreaterThanOrEqual(0);
        expect(row.entryCost).toBeLessThanOrEqual(5.000001);
        expect(row.lockedAt).toBeInstanceOf(Date);
      } else {
        expect(row.stake).toBe(0);
        expect(row.contracts).toBeNull();
        expect(row.fee).toBeNull();
        expect(row.entryCost).toBeNull();
      }

      if (row.trade === 1) expect(row.fillStatus).toBe("FILLED");
      else expect(row.fillStatus).toBeNull();
      const feedRows = await db.db.select().from(schema.feedHealth);
      expect(feedRows.length).toBeGreaterThan(0);
      expect(feedRows.some((f) => f.key === "kalshi_open" && f.critical === 1)).toBe(true);

      const stateRows = await db.db.select().from(schema.schedulerState);
      expect(stateRows.length).toBe(1);
      const state = stateRows[0]!;
      expect(state.tickCount).toBe(1);
      expect(state.lastWindowTicker).toBe(market.ticker);
      expect(state.lastNote).toBe("recorded-minute-5");
      expect(state.lastOkAt).toBeInstanceOf(Date);

      const history = await callAction(app, "getHistory", { limit: 10 });
      expect(history.total).toBe(1);
      expect(history.rows[0].ticker).toBe(market.ticker);
      expect(history.rows[0].status).toBe("pending");
      expect(history.rows[0].recordMinute).toBe(row.recordMinute);
      expect(history.rows[0].fetchMs).toBe(0);
      expect(history.rows[0].lockDelayMs).toBe(0);
      expect(history.rows[0].graceMs).toBe(MINUTE_5_FETCH_GRACE_MS);
    } finally {
      globalThis.fetch = originalFetch;
      setSystemTime();
      await db.cleanup();
    }
  });
});
