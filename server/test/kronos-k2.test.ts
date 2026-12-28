import { describe, expect, setSystemTime, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { auditRow, type AuditRowInput } from "../src/audit";
import { GATE_VERSION } from "../src/paper";
import { createActionTable, createApp, openDatabase, type Logger } from "../src/standalone";
import * as schema from "../src/schema";

const migrationsFolder = resolve(import.meta.dir, "..", "..", "drizzle");
const silentLogger: Logger = { log: () => {}, error: () => {} };

function tradedRow(over: Partial<AuditRowInput>): AuditRowInput {
  return {
    ticker: "T", status: "graded", direction: "UP", probUp: 70, probDir: 70,
    flipRisk: 30, askDir: 0.55, edge: 0.15, trade: true, stake: 5,
    contracts: 8, fee: 0.13, cost: 4.53, entryCost: 4.53,
    lockedAt: "2026-12-28T00:05:00.000Z", spot: 50020, floorStrike: 50000,
    brainVersion: "kronos29", result: "UP", expirationValue: 50020,
    correct: true, pnl: 3, gradedAt: "2026-12-28T00:16:00.000Z",
    settlementResultRaw: "yes", settlementValue: 1,
    settlementStatus: "settled", settlementTs: "2026-12-28T00:16:00Z",
    ...over,
  };
}

describe("H9 stake=cost prospective cohort audit", () => {
  test("legacy stake=5 cost<5 passes; K2 cohort requires stake=cost and cost-basis P&L", () => {
    expect(auditRow(tradedRow({})).ok).toBe(true);
    const k2Bad = auditRow(tradedRow({ gateVersion: GATE_VERSION }));
    expect(k2Bad.lockFailures.length + k2Bad.settlementFailures.length).toBeGreaterThan(0);
    const k2Good = auditRow(tradedRow({
      gateVersion: GATE_VERSION, stake: 4.53, pnl: 8 - 4.53,
    }));
    expect(k2Good.ok).toBe(true);
  });
});

describe("C5/H1 coverage gate integration", () => {
  test("candles down + one spot = WAIT, capped, NO TRADE (no manufactured 99%)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kronos-k2-test-"));
    const opened = await openDatabase({
      url: `file:${join(dir, "kronos.db")}`, migrationsFolder,
    });
    const originalFetch = globalThis.fetch;
    const now = Date.parse("2026-12-28T04:05:00.000Z");
    setSystemTime(new Date(now));
    const openTime = new Date(now - 5 * 60_000);
    const market = {
      ticker: "KXBTC15M-K2-COV-00",
      open_time: openTime.toISOString(),
      close_time: new Date(openTime.getTime() + 15 * 60_000).toISOString(),
      floor_strike: 48000, // spot far above: old code would call ~99% + trade
      yes_ask_dollars: "0.55", no_ask_dollars: "0.45",
      yes_bid_dollars: "0.54", no_bid_dollars: "0.46", status: "active",
    };
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("status=open")) return Response.json({ markets: [market] });
      if (url.includes("status=settled")) return Response.json({ markets: [] });
      if (url.includes("/products/BTC-USD/ticker")) {
        return Response.json({ price: "50020.0", time: new Date(now).toISOString() });
      }
      if (url.includes("/orderbook")) {
        return Response.json({ orderbook_fp: { yes_dollars: [["0.55", "100"]], no_dollars: [["0.45", "100"]] } });
      }
      if (url.includes("/products/BTC-USD/book")) {
        return Response.json({ bids: [["50019", "2"]], asks: [["50021", "2"]] });
      }
      return new Response("offline", { status: 503 }); // candles/trades/etc down
    }) as unknown as typeof fetch;
    try {
      const app = createApp({
        db: opened.db, table: createActionTable(), clientDist: dir, logger: silentLogger,
      });
      const call = async (action: string, args: Record<string, unknown> = {}) => {
        const res = await app(new Request("https://example.test/actions", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, args }),
        }), "127.0.0.1");
        const body = JSON.parse(await res.text()) as { data: any };
        return body.data;
      };
      await call("recordMinute5", { dispatchAlerts: false, intervalMs: 60_000 });
      const state = await call("getState");
      expect(state.brain.coverage.ok).toBe(false);
      expect(state.brain.coverage.state).toBe("WAIT");
      expect(state.brain.probDir).toBeLessThanOrEqual(58);
      expect(state.decision.trade).toBe(false);
      expect(state.decision.reason).toContain("WAIT");
      expect(state.stale.isStale).toBe(false);
      const rows = await opened.db.select().from(schema.windows);
      expect(rows.length).toBe(1);
      expect(rows[0]!.trade).toBe(0);
      expect(rows[0]!.probDir!).toBeLessThanOrEqual(58);
      expect(rows[0]!.gateVersion).toBe(GATE_VERSION);
    } finally {
      globalThis.fetch = originalFetch;
      setSystemTime();
      try { opened.client.close(); } catch { /* closed */ }
      await rm(dir, { recursive: true, force: true });
    }
  });
});
