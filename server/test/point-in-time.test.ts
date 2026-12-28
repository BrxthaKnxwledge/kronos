import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  buildFactorInputReceipt, canonicalJson, factorInputsOf, fingerprintInput,
  parsePointInTimeReceipt, pointInTimeSummaryOf,
} from "../src/point-in-time";
import {
  createActionTable, createApp, openDatabase,
  type AppHandler, type Logger, type OpenedDatabase,
} from "../src/standalone";

const migrationsFolder = resolve(import.meta.dir, "..", "..", "drizzle");
const silentLogger: Logger = { log: () => {}, error: () => {} };

async function openTempDatabase(): Promise<OpenedDatabase & { dir: string; cleanup: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), "kronos-pit-test-"));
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

describe("point-in-time input receipt", () => {
  test("canonical JSON and fingerprints are stable and input-sensitive", () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 4, c: 3 }], e: undefined }))
      .toBe('{"a":[2,{"c":3,"d":4}],"b":1}');
    const a = fingerprintInput({ b: 1, a: [2, { d: 4, c: 3 }] });
    const b = fingerprintInput({ a: [2, { c: 3, d: 4 }], b: 1 });
    const c = fingerprintInput({ a: [2, { c: 3, d: 5 }], b: 1 });
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  test("builds one timestamp and fingerprint per factor and flags inputs after the lock", () => {
    const lockMs = Date.parse("2026-12-28T00:05:00.000Z");
    const receipt = buildFactorInputReceipt([
      { rank: 3, at: lockMs + 500, data: { tape: [1, 2, 3] } },
      { rank: 1, at: lockMs - 1_000, data: { spot: 50010 } },
      { rank: 2, at: lockMs, data: { spots: [50010, 50011] } },
    ], lockMs);
    expect(receipt.version).toBe(1);
    expect(receipt.checked).toBe(3);
    expect(receipt.factors.map((f) => f.rank)).toEqual([1, 2, 3]);
    expect(receipt.factors[0]).toEqual({
      rank: 1,
      timestamp: "2026-12-28T00:04:59.000Z",
      fingerprint: fingerprintInput({ spot: 50010 }),
    });
    expect(receipt.afterLock).toEqual([3]);
    expect(receipt.ok).toBe(false);
    expect(receipt.lockedAt).toBe("2026-12-28T00:05:00.000Z");
    expect(receipt.latestTimestamp).toBe("2026-12-28T00:05:00.500Z");

    const parsed = parsePointInTimeReceipt(JSON.stringify(receipt));
    expect(parsed).toEqual(receipt);
    expect(factorInputsOf(JSON.stringify(receipt))).toHaveLength(3);
    const summary = pointInTimeSummaryOf(JSON.stringify(receipt));
    expect(summary).toEqual({
      version: 1,
      lockedAt: "2026-12-28T00:05:00.000Z",
      ok: false,
      checked: 3,
      afterLock: [3],
      latestTimestamp: "2026-12-28T00:05:00.500Z",
    });
    expect(parsePointInTimeReceipt("not json")).toBeNull();
    expect(parsePointInTimeReceipt(null)).toBeNull();
  });

  test("inputs at or before the lock pass the check", () => {
    const lockMs = Date.parse("2026-12-28T00:05:00.000Z");
    const receipt = buildFactorInputReceipt([
      { rank: 1, at: lockMs, data: { spot: 50000 } },
      { rank: 2, at: lockMs - 10, data: { spots: [] } },
    ], lockMs);
    expect(receipt.ok).toBe(true);
    expect(receipt.afterLock).toEqual([]);
    expect(receipt.latestTimestamp).toBe("2026-12-28T00:05:00.000Z");
  });
});

describe("point-in-time recording and audit", () => {
  test("recordMinute5 stores 29 factor timestamps and fingerprints, and history audits a future feed time", async () => {
    const db = await openTempDatabase();
    const originalFetch = globalThis.fetch;
    const now = Date.now();
    const openTime = new Date(now - 5.5 * 60_000);
    const closeTime = new Date(openTime.getTime() + 15 * 60_000);
    const futureAt = new Date(Date.now() + 2 * 60_000).toISOString();
    const market = {
      ticker: "KXBTC15M-PIT-00",
      open_time: openTime.toISOString(),
      close_time: closeTime.toISOString(),
      floor_strike: 50000,
      yes_ask_dollars: "0.55",
      no_ask_dollars: "0.45",
      yes_bid_dollars: "0.54",
      no_bid_dollars: "0.46",
      status: "active",
    };
    const candles = Array.from({ length: 30 }, (_, i) => {
      const t = Math.floor((now - (30 - i) * 60_000) / 1000);
      const close = 49995 + i * 0.9;
      return [t, close - 3, close + 3, close - 1, close, 10];
    });
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("series_ticker=KXBTC15M&status=open")) return Response.json({ markets: [market] });
      if (url.includes("series_ticker=KXBTC15M&status=settled")) return Response.json({ markets: [] });
      if (url.includes("/products/BTC-USD/ticker")) {
        return Response.json({ price: "50020.0", time: futureAt });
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
      const result = await callAction(app, "recordMinute5", { dispatchAlerts: false, intervalMs: 60_000 });
      expect(result.note).toBe("recorded-minute-5");

      const rows = await db.db.select().from((await import("../src/schema")).windows);
      expect(rows.length).toBe(1);
      const receipt = parsePointInTimeReceipt(rows[0]!.factorInputsJson);
      expect(receipt).not.toBeNull();
      expect(receipt!.checked).toBe(29);
      expect(receipt!.factors).toHaveLength(29);
      expect(receipt!.factors.map((f) => f.rank)).toEqual(Array.from({ length: 29 }, (_, i) => i + 1));
      for (const factor of receipt!.factors) {
        expect(factor.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        expect(factor.fingerprint).toMatch(/^[0-9a-f]{64}$/);
      }
      expect(receipt!.ok).toBe(false);
      expect(receipt!.afterLock).toContain(2);
      expect(receipt!.afterLock).toContain(9);
      expect(receipt!.latestTimestamp).toBe(futureAt);

      const history = await callAction(app, "getHistory", { limit: 10 });
      expect(history.rows[0].pointInTime).toEqual({
        version: 1,
        lockedAt: receipt!.lockedAt,
        ok: false,
        checked: 29,
        afterLock: receipt!.afterLock,
        latestTimestamp: futureAt,
      });
      expect(history.rows[0].factorInputs).toHaveLength(29);
      expect(history.summary.allMatch).toBe(false);
      expect(history.summary.inputMismatches).toBeGreaterThan(0);
      const inputFailure = history.summary.failed.find((f: { group: string }) => f.group === "inputs");
      expect(inputFailure).toBeDefined();
      expect(inputFailure.message).toContain("after the lock time");
      expect(inputFailure.message).toContain("2");
    } finally {
      globalThis.fetch = originalFetch;
      await db.cleanup();
    }
  });
});
