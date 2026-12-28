import { describe, expect, setSystemTime, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { mapPool, singleFlight } from "../src/concurrency";
import { createActionTable, createApp, openDatabase, type Logger } from "../src/standalone";
import * as schema from "../src/schema";

const migrationsFolder = resolve(import.meta.dir, "..", "..", "drizzle");
const silentLogger: Logger = { log: () => {}, error: () => {} };

describe("H3/H5 concurrency helpers", () => {
  test("singleFlight joins concurrent callers and releases after", async () => {
    const flights = new WeakMap<object, Promise<number>>();
    const key = {};
    let runs = 0;
    const run = async () => { runs++; await Bun.sleep(10); return runs; };
    const [a, b] = await Promise.all([
      singleFlight(flights, key, run), singleFlight(flights, key, run),
    ]);
    expect(a).toBe(1);
    expect(b).toBe(1);
    expect(await singleFlight(flights, key, run)).toBe(2);
  });
  test("mapPool bounds concurrency and preserves order", async () => {
    let active = 0, peak = 0;
    const out = await mapPool([1, 2, 3, 4, 5, 6, 7, 8], 3, async (n) => {
      active++; peak = Math.max(peak, active);
      await Bun.sleep(5);
      active--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14, 16]);
    expect(peak).toBeLessThanOrEqual(3);
  });
});

describe("H4/H14 migration 0018 indexes and guards", () => {
  test("indexes exist, tau unique, value guard rejects bad status", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kronos-k3-test-"));
    const opened = await openDatabase({
      url: `file:${join(dir, "kronos.db")}`, migrationsFolder,
    });
    try {
      const idx = await opened.client.execute(
        "SELECT name FROM sqlite_master WHERE type='index'");
      const names = idx.rows.map((r) => String(r.name));
      for (const name of [
        "windows_status_close_time", "windows_close_time", "snapshots_taken_at",
        "quiet_zone_log_result_close_time", "radar_shadow_log_result_close_time",
        "tau_lens_log_ticker_stratum", "tau_lens_log_result_close_time",
        "push_alert_log_ticker",
      ]) expect(names).toContain(name);
      await expect(opened.client.execute(
        `INSERT INTO windows (ticker, open_time, close_time, floor_strike, status, created_at)
         VALUES ('BAD', 0, 1, 50000, 'bogus', 0)`,
      )).rejects.toThrow();
      // Legacy marking: pre-receipt row inserted now has null source until
      // code stamps it; captured rows are stamped by maybeRecord.
      const cols = await opened.client.execute("PRAGMA table_info(windows)");
      expect(cols.rows.map((r) => String(r.name))).toContain("lock_receipt_source");
    } finally {
      try { opened.client.close(); } catch { /* closed */ }
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("H5 shadow grading is bounded and void rows are terminal", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kronos-k3-shadow-"));
    const opened = await openDatabase({
      url: `file:${join(dir, "kronos.db")}`, migrationsFolder,
    });
    const originalFetch = globalThis.fetch;
    const now = Date.parse("2026-12-28T04:05:00.000Z");
    setSystemTime(new Date(now));
    // 60 closed ungraded radar rows: one tick grades at most 50.
    await opened.db.insert(schema.radarShadowLog).values(
      Array.from({ length: 60 }, (_, i) => ({
        ticker: `KXBTC15M-K3-${i}`,
        openTime: new Date(now - (i + 2) * 900_000),
        closeTime: new Date(now - (i + 1) * 900_000),
        floorStrike: 50000,
        loggedAt: new Date(now - (i + 1) * 900_000),
        loggedMinute: 5,
        direction: "UP" as const,
      })),
    );
    let marketFetches = 0;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = String(input);
      const m = url.match(/\/markets\/(KXBTC15M-K3-\d+)$/);
      if (m) {
        marketFetches++;
        return Response.json({ market: {
          ticker: m[1], status: "cancelled", result: "", expiration_value: "",
        } });
      }
      if (url.includes("status=open")) return Response.json({ markets: [] });
      if (url.includes("status=settled")) return Response.json({ markets: [] });
      return new Response("offline", { status: 503 });
    }) as unknown as typeof fetch;
    try {
      const app = createApp({
        db: opened.db, table: createActionTable(), clientDist: dir, logger: silentLogger,
      });
      const call = async () => {
        const res = await app(new Request("https://example.test/actions", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "recordMinute5", args: { dispatchAlerts: false } }),
        }), "127.0.0.1");
        expect(res.status).toBe(200);
        return JSON.parse(await res.text()) as { data: any };
      };
      await call();
      expect(marketFetches).toBeLessThanOrEqual(50);
      const afterFirst = await opened.db.select().from(schema.radarShadowLog);
      expect(afterFirst.filter((r) => r.voidedAt).length).toBe(marketFetches);
      // Second tick: voided rows are never re-fetched; only the rest grade.
      marketFetches = 0;
      await call();
      expect(marketFetches).toBe(60 - afterFirst.filter((r) => r.voidedAt).length);
      const afterSecond = await opened.db.select().from(schema.radarShadowLog);
      expect(afterSecond.every((r) => r.voidedAt)).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
      setSystemTime();
      try { opened.client.close(); } catch { /* closed */ }
      await rm(dir, { recursive: true, force: true });
    }
  });
});
