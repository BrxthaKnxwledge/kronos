import { afterEach, describe, expect, test } from "bun:test";
import { createECDH, randomBytes } from "node:crypto";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as schema from "../src/schema";
import { createBackup, listBackups, restoreDatabase, validateBackup, type BackupResult } from "../src/backups";
import {
  createActionTable, createApp, openDatabase,
  type AppHandler, type Logger, type OpenedDatabase,
} from "../src/standalone";

const migrationsFolder = resolve(import.meta.dir, "..", "..", "drizzle");
const silentLogger: Logger = { log: () => {}, error: () => {} };

async function openTempDatabase(): Promise<OpenedDatabase & { dir: string; cleanup: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), "kronos-followup-test-"));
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

function makePushKeys(): { p256dh: string; auth: string } {
  const ua = createECDH("prime256v1");
  ua.generateKeys();
  return {
    p256dh: ua.getPublicKey().toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
  };
}

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

function pendingWindow(ticker: string, overrides: Partial<typeof schema.windows.$inferInsert> = {}) {
  const closeMs = Date.now() - 60_000;
  const openMs = closeMs - 15 * 60_000;
  return {
    ticker,
    openTime: new Date(openMs),
    closeTime: new Date(closeMs),
    floorStrike: 50000,
    status: "pending",
    direction: "UP",
    probUp: 60,
    probDir: 60,
    flipRisk: 40,
    askDir: 0.55,
    edge: 0.05,
    trade: 0,
    stake: 0,
    recordMinute: 5,
    late: 0,
    spot: 50010,
    brainVersion: "kronos29",
    quiet: 0,
    uncappedProbDir: 60,
    recordedAt: new Date(openMs + 5 * 60_000),
    ...overrides,
  } satisfies typeof schema.windows.$inferInsert;
}

describe("automatic backups and restore", () => {
  test("creates consistent backups, keeps the newest N, and restores after a change", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kronos-backup-test-"));
    const dbPath = join(dir, "kronos.db");
    const url = `file:${dbPath}`;
    const backupDir = join(dir, "backups");
    let opened = await openDatabase({ url, migrationsFolder });
    try {
      await opened.db.insert(schema.windows).values({
        ticker: "KXBTC15M-BACKUP-1", openTime: new Date(1_000), closeTime: new Date(2_000),
        floorStrike: 50000, status: "missed", trade: 0, stake: 0,
      });
      const base = Date.UTC(2026, 11, 28, 0, 0, 0);
      const created: BackupResult[] = [];
      for (let i = 0; i < 7; i++) {
        created.push(await createBackup({
          client: opened.client, url, backupDir, keep: 3, now: new Date(base + i * 1000),
        }));
      }
      expect(created[6]!.kept).toBe(3);
      const kept = await listBackups(backupDir);
      expect(kept.length).toBe(3);
      expect(kept.some((f) => f.endsWith(created[0]!.filename))).toBe(false);
      expect(kept.some((f) => f.endsWith(created[6]!.filename))).toBe(true);
      for (const file of kept) await validateBackup(file);
      // Backups hold secrets: files 0600, directory 0700.
      expect((await stat(kept.at(-1)!)).mode & 0o777).toBe(0o600);
      expect((await stat(backupDir)).mode & 0o777).toBe(0o700);

      const source = kept.at(-1)!;
      await opened.db.insert(schema.windows).values({
        ticker: "KXBTC15M-BACKUP-2", openTime: new Date(3_000), closeTime: new Date(4_000),
        floorStrike: 50000, status: "missed", trade: 0, stake: 0,
      });
      opened.client.close();

      // Restore refuses while a server lock/pid file exists...
      await writeFile(`${dbPath}.lock`, JSON.stringify({ pid: 12345 }));
      await expect(restoreDatabase({ backupPath: source, targetPath: dbPath }))
        .rejects.toThrow("Server lock present");
      await rm(`${dbPath}.lock`, { force: true });
      // ...or while a non-empty WAL sits beside the target.
      await writeFile(`${dbPath}-wal`, "uncheckpointed");
      await expect(restoreDatabase({ backupPath: source, targetPath: dbPath }))
        .rejects.toThrow("Non-empty WAL");
      await rm(`${dbPath}-wal`, { force: true });
      const restored = await restoreDatabase({ backupPath: source, targetPath: dbPath });
      expect(restored.savedPrevious).not.toBeNull();
      expect((await stat(restored.savedPrevious!)).size).toBeGreaterThan(0);
      opened = await openDatabase({ url, migrationsFolder });
      const rows = await opened.db.select().from(schema.windows);
      expect(rows.map((r) => r.ticker)).toEqual(["KXBTC15M-BACKUP-1"]);

      const corrupt = join(dir, "bad.db");
      await writeFile(corrupt, "not a sqlite database");
      await expect(validateBackup(corrupt)).rejects.toThrow();
      await expect(restoreDatabase({ backupPath: corrupt, targetPath: dbPath })).rejects.toThrow();
      const afterFailedRestore = await opened.db.select().from(schema.windows);
      expect(afterFailedRestore.map((r) => r.ticker)).toEqual(["KXBTC15M-BACKUP-1"]);
      expect((await readdir(dir)).some((name) => name.includes(".restore-"))).toBe(false);
    } finally {
      try { opened.client.close(); } catch { /* ignore */ }
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("push delivery status, retry, snooze, and mute", () => {
  test("retries one failure, saves the result, and persists snooze and mute", async () => {
    const db = await openTempDatabase();
    try {
      const endpoint = "https://web.push.apple.com/test/followup";
      const keys = makePushKeys();
      let pushCalls = 0;
      let statuses: number[] = [];
      globalThis.fetch = (async (input: string | URL | Request) => {
        const url = String(input);
        if (url !== endpoint) throw new Error(`unexpected fetch: ${url}`);
        pushCalls++;
        const status = statuses.shift() ?? 201;
        return new Response(null, { status });
      }) as unknown as typeof fetch;
      const app = createApp({ db: db.db, table: createActionTable(), clientDist: db.dir, logger: silentLogger });

      const subscribed = await callAction(app, "subscribePush", {
        endpoint, ...keys,
        openUrl: "https://kronos.example/", iconUrl: "https://kronos.example/icon.png",
      });
      expect(subscribed.ok).toBe(true);
      const ownerToken = subscribed.ownerToken as string;
      expect(ownerToken.length).toBeGreaterThan(20);
      // Endpoint alone no longer authorizes once a token is bound.
      const endpointOnly = await callAction(app, "sendTestPush", { endpoint });
      expect(endpointOnly.ok).toBe(false);
      expect(pushCalls).toBe(0);
      const wrongToken = await callAction(app, "updatePushPrefs", {
        endpoint, ownerToken: "wrong-token",
        prefs: { minute5: false, flip: false, quiet: false, tradeSettled: false, feedHealth: false },
      });
      expect(wrongToken.ok).toBe(false);
      expect(subscribed.prefs.feedHealth).toBe(true);
      expect(subscribed.status).not.toBeNull();
      expect(subscribed.status.lastDelivery).toBeNull();

      statuses = [503, 201];
      const delivered = await callAction(app, "sendTestPush", { endpoint, ownerToken });
      expect(delivered.ok).toBe(true);
      expect(pushCalls).toBe(2);
      expect(delivered.status.lastDelivery).toMatchObject({ ok: true, status: 201, kind: "test", error: null });

      statuses = [503, 503];
      const failed = await callAction(app, "sendTestPush", { endpoint, ownerToken });
      expect(failed.ok).toBe(false);
      expect(failed.message).toContain("after one retry");
      expect(pushCalls).toBe(4);
      expect(failed.status.lastDelivery).toMatchObject({ ok: false, status: 503, kind: "test", error: "HTTP 503" });

      const snoozed = await callAction(app, "snoozePush", { endpoint, ownerToken, minutes: 60 });
      expect(snoozed.ok).toBe(true);
      expect(new Date(snoozed.status.snoozeUntil).getTime()).toBeGreaterThan(Date.now() + 59 * 60_000);
      const muted = await callAction(app, "mutePushWindow", { endpoint, ownerToken, ticker: "KXBTC15M-TEST" });
      expect(muted.ok).toBe(true);
      expect(muted.status.mutedTicker).toBe("KXBTC15M-TEST");

      const persisted = await callAction(app, "getPushStatus", { endpoint, ownerToken });
      expect(persisted.ok).toBe(true);
      expect(persisted.status.mutedTicker).toBe("KXBTC15M-TEST");
      expect(persisted.status.snoozeUntil).toBe(snoozed.status.snoozeUntil);

      // Test alerts ignore snooze and mute.
      statuses = [201];
      const testWhilePaused = await callAction(app, "sendTestPush", { endpoint, ownerToken });
      expect(testWhilePaused.ok).toBe(true);
      expect(pushCalls).toBe(5);

      const updated = await callAction(app, "updatePushPrefs", {
        endpoint, ownerToken,
        prefs: { minute5: true, flip: true, quiet: true, tradeSettled: true, feedHealth: false },
      });
      expect(updated.ok).toBe(true);
      expect(updated.prefs.feedHealth).toBe(false);
      expect(updated.status.prefs.feedHealth).toBe(false);

      const clearedMute = await callAction(app, "mutePushWindow", { endpoint, ownerToken, ticker: "" });
      expect(clearedMute.status.mutedTicker).toBeNull();
      const clearedSnooze = await callAction(app, "snoozePush", { endpoint, ownerToken, minutes: 0 });
      expect(clearedSnooze.status.snoozeUntil).toBeNull();

      statuses = [410];
      const gone = await callAction(app, "sendTestPush", { endpoint, ownerToken });
      expect(gone.ok).toBe(false);
      expect(gone.message).toContain("expired");
      expect(gone.status).toBeNull();
      expect(pushCalls).toBe(6);
      const missing = await callAction(app, "getPushStatus", { endpoint, ownerToken });
      expect(missing.ok).toBe(false);
      expect(missing.status).toBeNull();
    } finally {
      await db.cleanup();
    }
  });
});

describe("void markets", () => {
  test("closed cancelled markets grade to void and stay out of record checks", async () => {
    const db = await openTempDatabase();
    try {
      await db.db.insert(schema.windows).values(pendingWindow("KXBTC15M-VOID-00", {
        trade: 1, stake: 5, contracts: 8, fee: 0.13, entryCost: 4.53,
        lockedAt: new Date(Date.now() - 10 * 60_000),
      }));
      globalThis.fetch = (async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("/markets/KXBTC15M-VOID-00")) {
          return Response.json({ market: { ticker: "KXBTC15M-VOID-00", status: "cancelled", result: "", expiration_value: "" } });
        }
        return new Response("offline", { status: 503 });
      }) as unknown as typeof fetch;
      const app = createApp({ db: db.db, table: createActionTable(), clientDist: db.dir, logger: silentLogger });
      const tick = await callAction(app, "recordMinute5", { dispatchAlerts: false, intervalMs: 60_000 });
      expect(tick.graded).toBe(0);
      expect(tick.voided).toBe(1);

      const rows = await db.db.select().from(schema.windows);
      const row = rows.find((r) => r.ticker === "KXBTC15M-VOID-00")!;
      expect(row.status).toBe("void");
      expect(row.correct).toBeNull();
      expect(row.pnl).toBeNull();
      expect(row.settlementResultRaw).toBeNull();
      expect(row.settlementStatus).toBe("cancelled");
      expect(row.gradedAt).toBeInstanceOf(Date);

      const history = await callAction(app, "getHistory", { status: "void" });
      expect(history.rows.map((r: { ticker: string }) => r.ticker)).toEqual(["KXBTC15M-VOID-00"]);
      expect(history.summary.void).toBe(1);
      expect(history.summary.checked).toBe(0);
      expect(history.summary.allMatch).toBe(true);
      expect(history.filtered).toEqual({ right: 0, wrong: 0, trades: 0, pnl: 0, overGrace: 0 });
    } finally {
      await db.cleanup();
    }
  });
});

describe("feed health and stale alerts", () => {
  test("records feed checks and sends stale critical alerts after snooze clears", async () => {
    const db = await openTempDatabase();
    try {
      const endpoint = "https://web.push.apple.com/test/feed";
      const keys = makePushKeys();
      let pushCalls = 0;
      globalThis.fetch = (async (input: string | URL | Request) => {
        const url = String(input);
        if (url === endpoint) {
          pushCalls++;
          return new Response(null, { status: 201 });
        }
        return new Response("offline", { status: 503 });
      }) as unknown as typeof fetch;
      const app = createApp({ db: db.db, table: createActionTable(), clientDist: db.dir, logger: silentLogger });
      const feedSub = await callAction(app, "subscribePush", { endpoint, ...keys });
      const ownerToken = feedSub.ownerToken as string;

      const now = Date.now();
      const staleAt = new Date(now - 20 * 60_000);
      await db.db.insert(schema.feedHealth).values({
        key: "manual_critical", name: "Manual critical feed", critical: 1,
        lastOkAt: staleAt, failingSince: new Date(now - 21 * 60_000),
        lastErrorAt: new Date(now - 1_000), lastError: "No response",
        lastZeroReason: "Manual factor is UNAVAILABLE weight 0.",
        consecutiveFailures: 3, checks: 10, failures: 3, updatedAt: new Date(now),
      });

      await callAction(app, "recordMinute5", { dispatchAlerts: true, intervalMs: 60_000 });
      expect(pushCalls).toBe(1);
      const feedRows = await db.db.select().from(schema.feedHealth);
      expect(feedRows.some((f) => f.key === "kalshi_open" && f.critical === 1)).toBe(true);
      let logs = await db.db.select().from(schema.pushAlertLog);
      expect(logs.filter((l) => l.kind === "feed_stale").map((l) => l.eventKey))
        .toEqual([`feed:manual_critical:stale:${staleAt.getTime()}`]);
      let subs = await db.db.select().from(schema.pushSubscriptions);
      expect(subs[0]?.lastDeliveryKind).toBe("feed_stale");
      expect(subs[0]?.lastDeliveryOk).toBe(1);

      // Snooze suppresses the next stale alert without consuming its event.
      await callAction(app, "snoozePush", { endpoint, ownerToken, minutes: 60 });
      const secondStale = new Date(now - 30 * 60_000);
      await db.db.insert(schema.feedHealth).values({
        key: "manual_critical_2", name: "Manual critical feed 2", critical: 1,
        lastOkAt: secondStale, failingSince: new Date(now - 31 * 60_000),
        lastZeroReason: "Second manual factor is UNAVAILABLE weight 0.",
        consecutiveFailures: 2, checks: 5, failures: 2, updatedAt: new Date(now),
      });
      await callAction(app, "recordMinute5", { dispatchAlerts: true, intervalMs: 60_000 });
      expect(pushCalls).toBe(1);
      logs = await db.db.select().from(schema.pushAlertLog);
      expect(logs.some((l) => l.eventKey.startsWith("feed:manual_critical_2:"))).toBe(false);

      await callAction(app, "snoozePush", { endpoint, ownerToken, minutes: 0 });
      await callAction(app, "recordMinute5", { dispatchAlerts: true, intervalMs: 60_000 });
      expect(pushCalls).toBe(2);
      logs = await db.db.select().from(schema.pushAlertLog);
      expect(logs.some((l) => l.eventKey === `feed:manual_critical_2:stale:${secondStale.getTime()}`)).toBe(true);
    } finally {
      await db.cleanup();
    }
  });

  test("muting one window suppresses its settlement alert while other tickers still alert", async () => {
    const db = await openTempDatabase();
    try {
      const endpoint = "https://web.push.apple.com/test/settle";
      const keys = makePushKeys();
      let pushCalls = 0;
      globalThis.fetch = (async (input: string | URL | Request) => {
        const url = String(input);
        if (url === endpoint) {
          pushCalls++;
          return new Response(null, { status: 201 });
        }
        if (url.includes("series_ticker=KXBTC15M&status=")) return Response.json({ markets: [] });
        if (url.includes("/markets/KXBTC15M-SET-")) {
          const ticker = url.split("/markets/")[1]!.split("?")[0]!;
          return Response.json({
            market: {
              ticker, status: "settled", result: "yes", expiration_value: "50020",
              settlement_value_dollars: "1.00", settlement_ts: "2026-12-28T00:15:00Z",
            },
          });
        }
        return new Response("offline", { status: 503 });
      }) as unknown as typeof fetch;
      const app = createApp({ db: db.db, table: createActionTable(), clientDist: db.dir, logger: silentLogger });
      const settleSub = await callAction(app, "subscribePush", { endpoint, ...keys });
      const ownerToken = settleSub.ownerToken as string;
      await callAction(app, "mutePushWindow", { endpoint, ownerToken, ticker: "KXBTC15M-SET-1" });

      const tradeFields = {
        trade: 1, stake: 5, contracts: 8, fee: 0.13, entryCost: 4.53,
        lockedAt: new Date(Date.now() - 10 * 60_000),
      };
      await db.db.insert(schema.windows).values(pendingWindow("KXBTC15M-SET-1", tradeFields));

      await callAction(app, "recordMinute5", { dispatchAlerts: true, intervalMs: 60_000 });
      expect(pushCalls).toBe(0);
      let logs = await db.db.select().from(schema.pushAlertLog);
      expect(logs.some((l) => l.kind === "trade_settled")).toBe(false);
      let rows = await db.db.select().from(schema.windows);
      expect(rows.find((r) => r.ticker === "KXBTC15M-SET-1")?.status).toBe("graded");

      await callAction(app, "mutePushWindow", { endpoint, ownerToken, ticker: "" });
      await db.db.insert(schema.windows).values(pendingWindow("KXBTC15M-SET-2", tradeFields));
      await callAction(app, "recordMinute5", { dispatchAlerts: true, intervalMs: 60_000 });
      expect(pushCalls).toBe(1);
      logs = await db.db.select().from(schema.pushAlertLog);
      expect(logs.filter((l) => l.kind === "trade_settled").map((l) => l.eventKey))
        .toEqual(["KXBTC15M-SET-2:trade_settled"]);
      rows = await db.db.select().from(schema.windows);
      expect(rows.find((r) => r.ticker === "KXBTC15M-SET-2")?.status).toBe("graded");
      const subs = await db.db.select().from(schema.pushSubscriptions);
      expect(subs[0]?.lastDeliveryKind).toBe("trade_settled");
      expect(subs[0]?.lastDeliveryOk).toBe(1);
    } finally {
      await db.cleanup();
    }
  });
});

describe("push claim recovery", () => {
  test("total settlement delivery failure is retryable, then sent once", async () => {
    const db = await openTempDatabase();
    try {
      const endpoint = "https://web.push.apple.com/test/retry";
      const keys = makePushKeys();
      let pushCalls = 0;
      let pushStatus = 503;
      globalThis.fetch = (async (input: string | URL | Request) => {
        const url = String(input);
        if (url === endpoint) {
          pushCalls++;
          return new Response(null, { status: pushStatus });
        }
        if (url.includes("/markets/KXBTC15M-RETRY-1")) {
          return Response.json({
            market: {
              ticker: "KXBTC15M-RETRY-1", status: "settled", result: "yes",
              expiration_value: "50020", settlement_value_dollars: "1.00",
              settlement_ts: "2026-12-28T00:15:00Z",
            },
          });
        }
        return new Response("offline", { status: 503 });
      }) as unknown as typeof fetch;
      const app = createApp({ db: db.db, table: createActionTable(), clientDist: db.dir, logger: silentLogger });
      await callAction(app, "subscribePush", { endpoint, ...keys });
      await db.db.insert(schema.windows).values(pendingWindow("KXBTC15M-RETRY-1", {
        trade: 1, stake: 5, contracts: 8, fee: 0.13, entryCost: 4.53,
        lockedAt: new Date(Date.now() - 10 * 60_000),
      }));

      await callAction(app, "recordMinute5", { dispatchAlerts: true, intervalMs: 60_000 });
      // One send + one retry, both failed: claim released as failed.
      expect(pushCalls).toBe(2);
      let logs = await db.db.select().from(schema.pushAlertLog);
      const claim = logs.find((l) => l.kind === "trade_settled")!;
      expect(claim.status).toBe("failed");
      expect(claim.attempts).toBe(1);

      // Backoff: an immediate tick does not hammer the push service.
      await callAction(app, "recordMinute5", { dispatchAlerts: true, intervalMs: 60_000 });
      expect(pushCalls).toBe(2);

      // After backoff, the sweep retries and the claim closes as sent.
      const { eq } = await import("drizzle-orm");
      await db.db.update(schema.pushAlertLog)
        .set({ sentAt: new Date(Date.now() - 61_000) })
        .where(eq(schema.pushAlertLog.id, claim.id));
      pushStatus = 201;
      await callAction(app, "recordMinute5", { dispatchAlerts: true, intervalMs: 60_000 });
      expect(pushCalls).toBe(3);
      logs = await db.db.select().from(schema.pushAlertLog);
      const retried = logs.find((l) => l.kind === "trade_settled")!;
      expect(retried.status).toBe("sent");
      expect(retried.attempts).toBe(2);

      // Sent claims never resend.
      await callAction(app, "recordMinute5", { dispatchAlerts: true, intervalMs: 60_000 });
      expect(pushCalls).toBe(3);
    } finally {
      await db.cleanup();
    }
  });
});
