import { describe, expect, setSystemTime, test } from "bun:test";
import { createDecipheriv, createECDH, createHmac, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  buildFactorInputReceipt, canonicalJson, factorInputsOf, fingerprintInput,
  parsePointInTimeReceipt, pointInTimeSummaryOf,
} from "../src/point-in-time";
import { MINUTE_5_FETCH_GRACE_MS, minute5InputCutoffMs } from "../src/audit";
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
    expect(receipt.version).toBe(2);
    expect(receipt.checked).toBe(3);
    expect(receipt.factors.map((f) => f.rank)).toEqual([1, 2, 3]);
    expect(receipt.factors[0]).toEqual({
      rank: 1,
      timestamp: "2026-12-28T00:04:59.000Z",
      receivedAt: null,
      sourceAt: null,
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
      version: 2,
      lockedAt: "2026-12-28T00:05:00.000Z",
      ok: false,
      checked: 3,
      afterLock: [3],
      latestTimestamp: "2026-12-28T00:05:00.500Z",
      latestReceivedAt: null,
      latestSourceAt: null,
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

  test("uses the scheduled lock time for late records", () => {
    const scheduledMs = Date.parse("2026-12-28T00:05:00.000Z");
    const lockedAtMs = Date.parse("2026-12-28T00:07:00.000Z");
    const receipt = buildFactorInputReceipt([
      { rank: 1, at: scheduledMs - 1, data: { spot: 50000 } },
      { rank: 2, at: scheduledMs, data: { spots: [] } },
      { rank: 3, at: scheduledMs + 30_000, data: { trades: [] } },
      { rank: 4, at: lockedAtMs, data: { book: null } },
    ], lockedAtMs, scheduledMs);
    expect(receipt.lockedAt).toBe("2026-12-28T00:07:00.000Z");
    expect(receipt.afterLock).toEqual([3, 4]);
    expect(receipt.ok).toBe(false);
    expect(receipt.latestTimestamp).toBe("2026-12-28T00:07:00.000Z");
  });
});

function pitCandles(now: number): number[][] {
  // Realistic 1m vol (~0.05%/min) so the coverage/sigma gate passes;
  // a flat line would (correctly) WAIT under the K2 gate.
  return Array.from({ length: 90 }, (_, i) => {
    const t = Math.floor((now - (90 - i) * 60_000) / 1000);
    const close = 50000 + Math.sin(i * 1.7) * 28 + i * 0.4;
    return [t, close - 3, close + 3, close - 1, close, 10];
  });
}

function pitMarket(ticker: string, floorStrike: number, now: number, openOffsetMs = 5 * 60_000) {
  const openTime = new Date(now - openOffsetMs);
  const closeTime = new Date(openTime.getTime() + 15 * 60_000);
  return {
    ticker,
    open_time: openTime.toISOString(),
    close_time: closeTime.toISOString(),
    floor_strike: floorStrike,
    yes_ask_dollars: "0.55",
    no_ask_dollars: "0.45",
    yes_bid_dollars: "0.54",
    no_bid_dollars: "0.46",
    status: "active",
  };
}

type PushCapture = { endpoint: string; bodies: Buffer[] };

function makePushKeys() {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  const authSecret = randomBytes(16);
  return {
    ua, authSecret,
    p256dh: ua.getPublicKey().toString("base64url"),
    auth: authSecret.toString("base64url"),
  };
}

function decryptPush(body: Buffer, keys: ReturnType<typeof makePushKeys>): Record<string, unknown> {
  const salt = body.subarray(0, 16);
  const asPublic = body.subarray(21, 86);
  const encrypted = body.subarray(86);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(keys.ua.getPrivateKey());
  const shared = ecdh.computeSecret(asPublic);
  const prkKey = createHmac("sha256", keys.authSecret).update(shared).digest();
  const ikm = createHmac("sha256", prkKey)
    .update(Buffer.from("WebPush: info\0", "utf8"))
    .update(keys.ua.getPublicKey())
    .update(asPublic)
    .update(Buffer.from([1]))
    .digest()
    .subarray(0, 32);
  const prk = createHmac("sha256", salt).update(ikm).digest();
  const cek = createHmac("sha256", prk)
    .update(Buffer.from("Content-Encoding: aes128gcm\0", "utf8"))
    .update(Buffer.from([1]))
    .digest()
    .subarray(0, 16);
  const nonce = createHmac("sha256", prk)
    .update(Buffer.from("Content-Encoding: nonce\0", "utf8"))
    .update(Buffer.from([1]))
    .digest()
    .subarray(0, 12);
  const tag = encrypted.subarray(encrypted.length - 16);
  const ciphertext = encrypted.subarray(0, encrypted.length - 16);
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plain.subarray(0, plain.length - 1).toString("utf8")) as Record<string, unknown>;
}

function mockPitFetch(
  market: Record<string, unknown>, candles: number[][], coinbaseTime: string, push?: PushCapture,
): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (push && url === push.endpoint) {
      push.bodies.push(Buffer.from(init?.body as Uint8Array));
      return new Response(null, { status: 201 });
    }
    if (url.includes("series_ticker=KXBTC15M&status=open")) return Response.json({ markets: [market] });
    if (url.includes("series_ticker=KXBTC15M&status=settled")) return Response.json({ markets: [] });
    if (url.includes("/products/BTC-USD/ticker")) {
      return Response.json({ price: "50020.0", time: coinbaseTime });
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
}

describe("point-in-time recording and audit", () => {
  test("recordMinute5 stores 29 factor timestamps and fingerprints, and history audits a future feed time", async () => {
    const db = await openTempDatabase();
    const originalFetch = globalThis.fetch;
    const now = Date.parse("2026-12-28T04:05:00.000Z");
    setSystemTime(new Date(now));
    const futureAt = new Date(now + 2 * 60_000).toISOString();
    const market = pitMarket("KXBTC15M-PIT-00", 50000, now);
    const candles = pitCandles(now);
    globalThis.fetch = mockPitFetch(market, candles, futureAt);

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
        version: 2,
        lockedAt: receipt!.lockedAt,
        ok: false,
        checked: 29,
        afterLock: receipt!.afterLock,
        latestTimestamp: futureAt,
        latestReceivedAt: receipt!.latestReceivedAt,
        latestSourceAt: futureAt,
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
      setSystemTime();
      await db.cleanup();
    }
  });

  test("blocks a new paper trade when a factor input is after the lock time", async () => {
    const originalFetch = globalThis.fetch;
    const now = Date.parse("2026-12-28T04:05:00.000Z");
    setSystemTime(new Date(now));
    const candles = pitCandles(now);
    // Floor strike far below spot: without the input check this call would
    // pass the edge, confidence, and fill gates and record a $5 paper trade.
    const run = async (ticker: string, coinbaseTime: string) => {
      const db = await openTempDatabase();
      globalThis.fetch = mockPitFetch(pitMarket(ticker, 48000, now), candles, coinbaseTime);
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
        return rows[0]!;
      } finally {
        await db.cleanup();
      }
    };
    try {
      const normal = await run("KXBTC15M-PIT-CTRL-00", new Date(now).toISOString());
      expect(parsePointInTimeReceipt(normal.factorInputsJson)!.ok).toBe(true);
      expect(normal.trade).toBe(1);
      expect(normal.stake).toBe(normal.entryCost!);
      expect(normal.gateVersion).toContain("mA-L2-integer-per-level-fees"); // L2 prospective cohort
      expect(normal.fillStatus).toBe("FILLED");

      const blocked = await run("KXBTC15M-PIT-BLOCK-00", new Date(now + 2 * 60_000).toISOString());
      const receipt = parsePointInTimeReceipt(blocked.factorInputsJson);
      expect(receipt).not.toBeNull();
      expect(receipt!.ok).toBe(false);
      expect(receipt!.afterLock.length).toBeGreaterThan(0);
      expect(blocked.trade).toBe(0);
      expect(blocked.stake).toBe(0);
      expect(blocked.contracts).toBeNull();
      expect(blocked.fee).toBeNull();
      expect(blocked.entryCost).toBeNull();
      expect(blocked.fillStatus).toBeNull();
      expect(blocked.lockedAt).toBeInstanceOf(Date);
      expect(blocked.direction).toBe(normal.direction);
      expect(blocked.probDir).toBe(normal.probDir);
      expect(blocked.quiet).toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
      setSystemTime();
    }
  });

  test("minute-5 call alert matches the recorded row when the input check blocks the trade", async () => {
    const originalFetch = globalThis.fetch;
    const now = Date.parse("2026-12-28T04:05:00.000Z");
    setSystemTime(new Date(now));
    const candles = pitCandles(now);
    const endpoint = "https://web.push.apple.com/test/pit";
    const run = async (ticker: string, coinbaseTime: string) => {
      const db = await openTempDatabase();
      const keys = makePushKeys();
      const bodies: Buffer[] = [];
      globalThis.fetch = mockPitFetch(
        pitMarket(ticker, 48000, now), candles, coinbaseTime, { endpoint, bodies },
      );
      try {
        const app = createApp({
          db: db.db,
          table: createActionTable(),
          clientDist: db.dir,
          logger: silentLogger,
        });
        const subscribed = await callAction(app, "subscribePush", {
          endpoint, p256dh: keys.p256dh, auth: keys.auth,
          openUrl: "https://kronos.example/", iconUrl: "https://kronos.example/icon.png",
        });
        expect(subscribed.ok).toBe(true);
        const updated = await callAction(app, "updatePushPrefs", {
          endpoint, ownerToken: subscribed.ownerToken,
          prefs: { minute5: true, flip: false, quiet: false, tradeSettled: false, feedHealth: false },
        });
        expect(updated.ok).toBe(true);
        const result = await callAction(app, "recordMinute5", { dispatchAlerts: true, intervalMs: 60_000 });
        expect(result.note).toBe("recorded-minute-5");
        const rows = await db.db.select().from((await import("../src/schema")).windows);
        expect(rows.length).toBe(1);
        expect(bodies.length).toBe(1);
        const payload = decryptPush(bodies[0]!, keys);
        return { row: rows[0]!, payload };
      } finally {
        globalThis.fetch = originalFetch;
        await db.cleanup();
      }
    };
    const sideOf = (direction: string | null) => direction === "UP" ? "▲ UP" : "▼ DOWN";
    try {
      const normal = await run("KXBTC15M-PIT-ALERT-CTRL-00", new Date(now).toISOString());
      expect(normal.row.trade).toBe(1);
      expect(normal.payload.title).toBe("Kronos · Minute-5 call locked");
      expect(normal.payload.body).toBe(
        `${sideOf(normal.row.direction)} ${normal.row.probDir!.toFixed(1)}% · $${normal.row.stake.toFixed(2)} paper trade at ${(normal.row.askDir! * 100).toFixed(1)}¢`,
      );

      const blocked = await run("KXBTC15M-PIT-ALERT-BLOCK-00", new Date(now + 2 * 60_000).toISOString());
      expect(blocked.row.trade).toBe(0);
      expect(blocked.payload.title).toBe("Kronos · Minute-5 call locked");
      expect(blocked.payload.body).toBe(
        `${sideOf(blocked.row.direction)} ${blocked.row.probDir!.toFixed(1)}% · NO TRADE (input after lock)`,
      );
      expect(String(blocked.payload.body)).not.toContain("paper trade at");
    } finally {
      globalThis.fetch = originalFetch;
      setSystemTime();
    }
  });

  test("normal on-time tick allows fetch inputs within the grace after minute 5", async () => {
    const db = await openTempDatabase();
    const originalFetch = globalThis.fetch;
    const openMs = Date.parse("2026-12-28T04:00:00.000Z");
    const scheduledMs = openMs + 5 * 60_000;
    const cutoffMs = minute5InputCutoffMs(openMs);
    const now = scheduledMs + 5_000;
    setSystemTime(new Date(now));
    const market = pitMarket("KXBTC15M-PIT-GRACE-00", 48000, now, 5 * 60_000 + 5_000);
    const candles = pitCandles(now);
    globalThis.fetch = mockPitFetch(market, candles, new Date(scheduledMs + 3_000).toISOString());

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
      const row = rows[0]!;
      expect(row.late).toBe(0);
      expect(row.lockedAt!.getTime()).toBe(now);
      const receipt = parsePointInTimeReceipt(row.factorInputsJson);
      expect(receipt).not.toBeNull();
      expect(receipt!.ok).toBe(true);
      expect(receipt!.afterLock).toEqual([]);
      expect(receipt!.latestTimestamp).not.toBeNull();
      expect(Date.parse(receipt!.latestTimestamp!)).toBeGreaterThan(scheduledMs);
      expect(Date.parse(receipt!.latestTimestamp!)).toBeLessThanOrEqual(cutoffMs);
      expect(row.trade).toBe(1);
      expect(row.stake).toBe(row.entryCost!);
      expect(row.fillStatus).toBe("FILLED");

      const history = await callAction(app, "getHistory", { limit: 10 });
      expect(history.rows[0].pointInTime.ok).toBe(true);
      expect(history.summary.inputMismatches).toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
      setSystemTime();
      await db.cleanup();
    }
  });

  test("recordMinute5 stores fetch duration and lock delay", async () => {
    const db = await openTempDatabase();
    const originalFetch = globalThis.fetch;
    const openMs = Date.parse("2026-12-28T04:00:00.000Z");
    const scheduledMs = openMs + 5 * 60_000;
    const fetchDelayMs = 1_500;
    setSystemTime(new Date(scheduledMs));
    const market = pitMarket("KXBTC15M-PIT-TIMING-00", 48000, scheduledMs);
    const candles = pitCandles(scheduledMs);
    const baseFetch = mockPitFetch(market, candles, new Date(scheduledMs).toISOString());
    let shifted = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      if (!shifted) {
        shifted = true;
        // Model a fetch that finishes 1.5 seconds after the timer tick.
        setSystemTime(new Date(scheduledMs + fetchDelayMs));
      }
      return baseFetch(input, init);
    }) as typeof fetch;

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
      const row = rows[0]!;
      expect(row.fetchMs).toBe(fetchDelayMs);
      expect(row.lockDelayMs).toBe(fetchDelayMs);
      expect(row.graceMs).toBe(MINUTE_5_FETCH_GRACE_MS);
      expect(row.lockedAt!.getTime()).toBe(scheduledMs + fetchDelayMs);

      const history = await callAction(app, "getHistory", { limit: 10 });
      expect(history.rows[0].fetchMs).toBe(fetchDelayMs);
      expect(history.rows[0].lockDelayMs).toBe(fetchDelayMs);
      expect(history.rows[0].graceMs).toBe(MINUTE_5_FETCH_GRACE_MS);

      const state = await callAction(app, "getState", {});
      const ledgerRow = state.ledger.find((r: { ticker: string }) => r.ticker === market.ticker);
      expect(ledgerRow.fetchMs).toBe(fetchDelayMs);
      expect(ledgerRow.lockDelayMs).toBe(fetchDelayMs);
      expect(ledgerRow.graceMs).toBe(MINUTE_5_FETCH_GRACE_MS);
    } finally {
      globalThis.fetch = originalFetch;
      setSystemTime();
      await db.cleanup();
    }
  });

  test("history uses each row's stored grace for the input audit", async () => {
    const db = await openTempDatabase();
    try {
      const openMs = Date.parse("2026-12-28T04:00:00.000Z");
      const lockedMs = openMs + 5 * 60_000 + 25_000;
      const lockedAt = new Date(lockedMs);
      const receipt = buildFactorInputReceipt(
        [{ rank: 2, at: lockedMs, data: { spots: [48000, 48001] } }],
        lockedMs,
        minute5InputCutoffMs(openMs, 30_000),
      );
      expect(receipt.ok).toBe(true);
      const base = {
        openTime: new Date(openMs), closeTime: new Date(openMs + 15 * 60_000),
        floorStrike: 48000, status: "pending" as const, direction: "UP" as const,
        probUp: 60, probDir: 60, flipRisk: 40, askDir: 0.55, edge: 0.05,
        trade: 0, stake: 0, spot: 50000, brainVersion: "kronos29", quiet: 0,
        uncappedProbDir: 60, recordedAt: lockedAt, lockedAt, recordMinute: 5.4, late: 0,
        fetchMs: 25_000, lockDelayMs: 25_000,
        factorsJson: "[]", factorInputsJson: JSON.stringify(receipt),
      };
      const { windows } = await import("../src/schema");
      await db.db.insert(windows).values([
        { ...base, ticker: "KXBTC15M-PIT-GRACE-WIDE", graceMs: 30_000 },
        { ...base, ticker: "KXBTC15M-PIT-GRACE-NARROW", graceMs: 20_000 },
      ]);
      const app = createApp({
        db: db.db,
        table: createActionTable(),
        clientDist: db.dir,
        logger: silentLogger,
      });
      const history = await callAction(app, "getHistory", { limit: 10 });
      const wide = history.rows.find((r: { ticker: string }) => r.ticker === "KXBTC15M-PIT-GRACE-WIDE");
      const narrow = history.rows.find((r: { ticker: string }) => r.ticker === "KXBTC15M-PIT-GRACE-NARROW");
      expect(wide.graceMs).toBe(30_000);
      expect(narrow.graceMs).toBe(20_000);
      expect(wide.pointInTime.ok).toBe(true);
      expect(narrow.pointInTime.ok).toBe(true);
      expect(history.summary.inputMismatches).toBe(1);
      expect(history.summary.failed).toContainEqual({
        ticker: "KXBTC15M-PIT-GRACE-NARROW", group: "inputs",
        message: "Factor input is after the lock time (rank 2)",
      });
      expect(history.timing).toEqual({
        timed: 2, withinGrace: 1, overGrace: 1,
        fetchAvgMs: 25_000, fetchMaxMs: 25_000,
        lockDelayAvgMs: 25_000, lockDelayMaxMs: 25_000,
        maxOverGraceMs: 5_000,
      });
      expect(history.filtered.overGrace).toBe(1);

      const overGrace = await callAction(app, "getHistory", { limit: 10, flag: "over-grace" });
      expect(overGrace.filteredTotal).toBe(1);
      expect(overGrace.rows.map((r: { ticker: string }) => r.ticker)).toEqual(["KXBTC15M-PIT-GRACE-NARROW"]);
      expect(overGrace.timing).toEqual({
        timed: 1, withinGrace: 0, overGrace: 1,
        fetchAvgMs: 25_000, fetchMaxMs: 25_000,
        lockDelayAvgMs: 25_000, lockDelayMaxMs: 25_000,
        maxOverGraceMs: 5_000,
      });
      expect(overGrace.filtered.overGrace).toBe(1);
    } finally {
      await db.cleanup();
    }
  });

  test("late lock checks factor inputs against the scheduled minute-5 lock time", async () => {
    const db = await openTempDatabase();
    const originalFetch = globalThis.fetch;
    const now = Date.parse("2026-12-28T04:07:00.000Z");
    setSystemTime(new Date(now));
    const openMs = Date.parse("2026-12-28T04:00:00.000Z");
    const scheduledMs = openMs + 5 * 60_000;
    const cutoffMs = minute5InputCutoffMs(openMs);
    const market = pitMarket("KXBTC15M-PIT-LATE-00", 48000, now, 7 * 60_000);
    const candles = pitCandles(now);
    globalThis.fetch = mockPitFetch(market, candles, new Date(scheduledMs + 60_000).toISOString());

    try {
      const app = createApp({
        db: db.db,
        table: createActionTable(),
        clientDist: db.dir,
        logger: silentLogger,
      });
      const result = await callAction(app, "recordMinute5", { dispatchAlerts: false, intervalMs: 60_000 });
      expect(result.note).toBe("recorded-late");

      const rows = await db.db.select().from((await import("../src/schema")).windows);
      expect(rows.length).toBe(1);
      const row = rows[0]!;
      expect(row.late).toBe(1);
      expect(row.lockedAt!.getTime()).toBe(now);
      const receipt = parsePointInTimeReceipt(row.factorInputsJson);
      expect(receipt).not.toBeNull();
      expect(receipt!.lockedAt).toBe(new Date(now).toISOString());
      expect(receipt!.ok).toBe(false);
      const expected = receipt!.factors
        .filter((f) => Date.parse(f.timestamp) > cutoffMs)
        .map((f) => f.rank);
      expect(expected.length).toBeGreaterThan(0);
      expect(receipt!.afterLock).toEqual(expected);
      for (const f of receipt!.factors) {
        expect(Date.parse(f.timestamp)).toBeLessThanOrEqual(row.lockedAt!.getTime());
      }
      expect(row.trade).toBe(0);
      expect(row.stake).toBe(0);
      expect(row.contracts).toBeNull();
      expect(row.fee).toBeNull();
      expect(row.entryCost).toBeNull();

      const history = await callAction(app, "getHistory", { limit: 10 });
      expect(history.rows[0].pointInTime.ok).toBe(false);
      expect(history.summary.inputMismatches).toBeGreaterThan(0);
      const inputFailure = history.summary.failed.find((f: { group: string }) => f.group === "inputs");
      expect(inputFailure).toBeDefined();
      expect(inputFailure.message).toContain("after the lock time");
    } finally {
      globalThis.fetch = originalFetch;
      setSystemTime();
      await db.cleanup();
    }
  });
});
