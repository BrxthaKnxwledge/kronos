import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { defineAction, z } from "@hatch/space-sdk";
import {
  AUTH_FAIL_LIMIT, createApp, loadConfig, redactDatabaseUrl, sendUptimePing,
  startAlertLoop, startSchedulerLoop,
  type ActionTable, type AppDb, type Logger,
} from "../src/standalone";

const silentLogger: Logger = { log: () => {}, error: () => {} };
const fakeDb = {} as AppDb;

const pingAction = defineAction({
  description: "Test ping action.",
  request: z.object({ name: z.string().min(1) }),
  response: z.object({ message: z.string() }),
  async handler(_ctx, args) {
    return { message: `pong ${args.name}` };
  },
});
const notesAction = defineAction({
  description: "Test action with no context use.",
  request: z.object({}),
  response: z.object({ ok: z.boolean() }),
  async handler() {
    return { ok: true };
  },
});
const table: ActionTable = new Map<string, typeof pingAction | typeof notesAction>([
  ["ping", pingAction],
  ["notes", notesAction],
]) as unknown as ActionTable;

let clientDist = "";

beforeAll(async () => {
  clientDist = await mkdtemp(join(tmpdir(), "kronos-test-"));
  await mkdir(join(clientDist, "assets"), { recursive: true });
  await writeFile(join(clientDist, "index.html"), "<!doctype html><title>Kronos test</title>");
  await writeFile(join(clientDist, "assets", "app.js"), "console.log('ok');");
});

afterAll(async () => {
  if (clientDist) await rm(clientDist, { recursive: true, force: true });
});

function authHeader(user: string, password: string): string {
  return `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;
}

function actionRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request("https://example.test/actions", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("loadConfig", () => {
  test("fails closed without auth; explicit opt-out binds loopback by default", () => {
    expect(() => loadConfig({})).toThrow("ALLOW_UNAUTHENTICATED");
    expect(() => loadConfig({ HOST: "0.0.0.0" })).toThrow("Refusing to start without authentication");
    const config = loadConfig({ ALLOW_UNAUTHENTICATED: "1" });
    expect(config.port).toBe(3000);
    expect(config.hostname).toBe("127.0.0.1");
    expect(config.allowUnauthenticated).toBe(true);
    expect(loadConfig({ ALLOW_UNAUTHENTICATED: "1", HOST: "0.0.0.0" }).hostname).toBe("0.0.0.0");
    expect(config.alertIntervalMs).toBe(60_000);
    expect(config.lockIntervalMs).toBe(60_000);
    expect(config.alertsEnabled).toBe(true);
    expect(config.auth).toBeUndefined();
    expect(config.basePath).toBe("");
    expect(config.databaseUrl).toBe(`file:${resolve("./data/kronos.db")}`);
    expect(config.backupDir).toBe(join(resolve("./data"), "backups"));
    expect(config.backupKeep).toBe(5);
    expect(config.backupIntervalMs).toBe(24 * 3600_000);
    expect(config.uptimePingUrl).toBeNull();
    expect(config.trustProxy).toBe(false);
  });

  test("parses backup, uptime ping, and proxy trust settings", () => {
    const config = loadConfig({
      ALLOW_UNAUTHENTICATED: "1",
      BACKUP_DIR: "/tmp/kronos-backups",
      BACKUP_KEEP: "3",
      BACKUP_INTERVAL_MS: "0",
      UPTIME_PING_URL: "https://hc-ping.com/abc",
      TRUST_PROXY: "true",
    });
    expect(config.backupDir).toBe(resolve("/tmp/kronos-backups"));
    expect(config.backupKeep).toBe(3);
    expect(config.backupIntervalMs).toBe(0);
    expect(config.uptimePingUrl).toBe("https://hc-ping.com/abc");
    expect(config.trustProxy).toBe(true);
    expect(loadConfig({ ALLOW_UNAUTHENTICATED: "1", TRUST_PROXY: "false" }).trustProxy).toBe(false);

    expect(() => loadConfig({ ALLOW_UNAUTHENTICATED: "1", BACKUP_KEEP: "0" })).toThrow("BACKUP_KEEP");
    expect(() => loadConfig({ ALLOW_UNAUTHENTICATED: "1", BACKUP_KEEP: "51" })).toThrow("BACKUP_KEEP");
    expect(() => loadConfig({ ALLOW_UNAUTHENTICATED: "1", BACKUP_INTERVAL_MS: "1000" })).toThrow("BACKUP_INTERVAL_MS");
    expect(() => loadConfig({ ALLOW_UNAUTHENTICATED: "1", UPTIME_PING_URL: "ftp://example.test/ping" })).toThrow("UPTIME_PING_URL");
    expect(() => loadConfig({ ALLOW_UNAUTHENTICATED: "1", UPTIME_PING_URL: "not a url" })).toThrow("UPTIME_PING_URL");
    expect(() => loadConfig({ ALLOW_UNAUTHENTICATED: "1", TRUST_PROXY: "maybe" })).toThrow("TRUST_PROXY");
  });

  test("keeps the lock timer on when alerts are off and normalizes auth/base path", () => {
    const config = loadConfig({
      ALERT_INTERVAL_MS: "0",
      AUTH_USER: "kronos",
      AUTH_PASSWORD: "secret",
      BASE_PATH: "kronos/",
    });
    expect(config.alertIntervalMs).toBe(0);
    expect(config.alertsEnabled).toBe(false);
    expect(config.lockIntervalMs).toBe(60_000);
    expect(config.auth).toEqual({ user: "kronos", password: "secret" });
    expect(config.basePath).toBe("/kronos");

    expect(loadConfig({ ALLOW_UNAUTHENTICATED: "1", ALERT_INTERVAL_MS: "30000" }).lockIntervalMs).toBe(30_000);
    expect(loadConfig({ ALLOW_UNAUTHENTICATED: "1", ALERT_INTERVAL_MS: "0", LOCK_INTERVAL_MS: "15000" }).lockIntervalMs).toBe(15_000);
  });

  test("rejects invalid ports, intervals, and half-configured auth", () => {
    expect(() => loadConfig({ PORT: "70000" })).toThrow("PORT");
    expect(() => loadConfig({ ALERT_INTERVAL_MS: "100" })).toThrow("ALERT_INTERVAL_MS");
    expect(() => loadConfig({ LOCK_INTERVAL_MS: "100" })).toThrow("LOCK_INTERVAL_MS");
    expect(() => loadConfig({ AUTH_USER: "kronos" })).toThrow("AUTH_PASSWORD");
    expect(() => loadConfig({ AUTH_PASSWORD: "secret" })).toThrow("AUTH_USER");
  });
});

describe("standalone HTTP app", () => {
  test("serves healthz without auth and requires Basic auth for app routes", async () => {
    const app = createApp({
      db: fakeDb,
      table,
      clientDist,
      basePath: "/kronos",
      auth: { user: "kronos", password: "secret" },
      logger: silentLogger,
    });

    const health = await app(new Request("https://example.test/kronos/healthz"));
    expect(health.status).toBe(200);
    // Minimal liveness only: no DB/backup/config details leak unauthenticated.
    expect(await health.json()).toEqual({ ok: true });
    expect(health.headers.get("cache-control")).toBe("no-store");

    const head = await app(new Request("https://example.test/healthz", { method: "HEAD" }));
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");

    const denied = await app(new Request("https://example.test/kronos/"));
    expect(denied.status).toBe(401);
    expect(denied.headers.get("www-authenticate")).toContain('Basic realm="Kronos"');

    const wrong = await app(new Request("https://example.test/kronos/", {
      headers: { Authorization: authHeader("kronos", "wrong") },
    }));
    expect(wrong.status).toBe(401);

    const redirect = await app(new Request("https://example.test/kronos", {
      headers: { Authorization: authHeader("kronos", "secret") },
    }));
    expect(redirect.status).toBe(308);
    expect(redirect.headers.get("location")).toBe("https://example.test/kronos/");

    const home = await app(new Request("https://example.test/kronos/", {
      headers: { Authorization: authHeader("kronos", "secret") },
    }));
    expect(home.status).toBe(200);
    expect(await home.text()).toContain("Kronos test");
    expect(home.headers.get("cache-control")).toBe("no-cache");
    expect(home.headers.get("x-content-type-options")).toBe("nosniff");
  });

  test("rate limits failed Basic auth attempts, including GET /", async () => {
    const app = createApp({
      db: fakeDb, table, clientDist, logger: silentLogger,
      auth: { user: "kronos", password: "secret" },
    });
    const wrong = () => app(new Request("https://example.test/", {
      headers: { Authorization: authHeader("kronos", "wrong") },
    }), "10.9.9.9");
    for (let i = 0; i < AUTH_FAIL_LIMIT; i++) expect((await wrong()).status).toBe(401);
    const limited = await wrong();
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    // A different client is unaffected; credential-less probes never count.
    const other = await app(new Request("https://example.test/", {
      headers: { Authorization: authHeader("kronos", "wrong") },
    }), "10.9.9.10");
    expect(other.status).toBe(401);
    for (let i = 0; i < AUTH_FAIL_LIMIT + 5; i++) {
      expect((await app(new Request("https://example.test/"), "10.9.9.11")).status).toBe(401);
    }
    const ok = await app(new Request("https://example.test/", {
      headers: { Authorization: authHeader("kronos", "secret") },
    }), "10.9.9.11");
    expect(ok.status).toBe(200);
  });

  test("redacts database URL credentials for logs", () => {
    expect(redactDatabaseUrl("libsql://db.example.test?authToken=sekrit"))
      .toBe("libsql://db.example.test");
    expect(redactDatabaseUrl("postgres://user:pass@db.example.test:5432/kronos?sslmode=require"))
      .toBe("postgres://db.example.test:5432/kronos");
    expect(redactDatabaseUrl("file:/data/kronos.db")).toBe("file:/data/kronos.db");
    expect(redactDatabaseUrl("file::memory:")).toBe("file:(memory)");
  });

  test("uses the last X-Forwarded-For hop or X-Real-IP only when TRUST_PROXY is on", async () => {
    const app = createApp({ db: fakeDb, table, clientDist, logger: silentLogger, trustProxy: true });
    // M13: the trusted proxy APPENDS the client it saw as the last entry;
    // earlier entries are client-spoofable and must not mint fresh buckets.
    const forwarded = (spoofed: string, appended: string) => actionRequest({ action: "notes", args: {} }, {
      "X-Forwarded-For": `${spoofed}, ${appended}`,
    });
    for (let i = 0; i < 60; i++) {
      expect((await app(forwarded(`198.51.100.${i}`, "203.0.113.9"), "10.0.3.1")).status).toBe(200);
    }
    expect((await app(forwarded("198.51.100.250", "203.0.113.9"), "10.0.3.1")).status).toBe(429);
    // A different appended client keeps its own bucket despite the same socket address.
    expect((await app(forwarded("198.51.100.250", "203.0.113.10"), "10.0.3.1")).status).toBe(200);
    // X-Real-IP is the fallback when X-Forwarded-For is absent.
    const realIp = (ip: string) => actionRequest({ action: "notes", args: {} }, { "X-Real-IP": ip });
    for (let i = 0; i < 60; i++) expect((await app(realIp("198.51.100.7"), "10.0.3.2")).status).toBe(200);
    expect((await app(realIp("198.51.100.7"), "10.0.3.2")).status).toBe(429);
    expect((await app(realIp("198.51.100.8"), "10.0.3.2")).status).toBe(200);

    const untrusted = createApp({ db: fakeDb, table, clientDist, logger: silentLogger });
    const spoofed = (ip: string) => actionRequest({ action: "notes", args: {} }, { "X-Forwarded-For": ip });
    for (let i = 0; i < 60; i++) expect((await untrusted(spoofed("203.0.113.55"), "10.0.4.1")).status).toBe(200);
    expect((await untrusted(spoofed("203.0.113.56"), "10.0.4.1")).status).toBe(429);
  });

  test("runs JSON actions and reports validation errors", async () => {
    const app = createApp({ db: fakeDb, table, clientDist, logger: silentLogger });

    const ok = await app(actionRequest({ action: "ping", args: { name: "Kronos" } }), "10.0.0.1");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect(await ok.json()).toEqual({ data: { message: "pong Kronos" } });

    const get = await app(new Request("https://example.test/actions"), "10.0.0.2");
    expect(get.status).toBe(405);
    expect(get.headers.get("allow")).toBe("POST");

    const wrongType = await app(actionRequest({ action: "ping", args: { name: "x" } }, {
      "Content-Type": "text/plain",
    }), "10.0.0.3");
    expect(wrongType.status).toBe(415);

    const badJson = await app(actionRequest("{not json"), "10.0.0.4");
    expect(badJson.status).toBe(400);
    expect(await badJson.json()).toEqual({ error: "Request body is not valid JSON." });

    const missingAction = await app(actionRequest({ args: {} }), "10.0.0.5");
    expect(missingAction.status).toBe(400);
    expect(await missingAction.json()).toEqual({ error: "Missing action name." });

    const unknown = await app(actionRequest({ action: "nope", args: {} }), "10.0.0.6");
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual({ error: "Unknown action: nope" });

    const invalidArgs = await app(actionRequest({ action: "ping", args: { name: "" } }), "10.0.0.7");
    expect(invalidArgs.status).toBe(400);
    expect((await invalidArgs.json() as { error: string }).error).toContain("Invalid arguments for ping");
  });

  test("rejects large action bodies and rate limits each client address", async () => {
    const app = createApp({ db: fakeDb, table, clientDist, logger: silentLogger });

    const largeBody = JSON.stringify({ action: "notes", args: {}, pad: "a".repeat(65 * 1024) });
    const tooLarge = await app(actionRequest(largeBody), "10.0.1.1");
    expect(tooLarge.status).toBe(413);
    expect(await tooLarge.json()).toEqual({ error: "Request body is too large." });

    for (let i = 0; i < 60; i++) {
      const res = await app(actionRequest({ action: "notes", args: {} }), "10.0.2.1");
      expect(res.status).toBe(200);
    }
    const limited = await app(actionRequest({ action: "notes", args: {} }), "10.0.2.1");
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await limited.json()).toEqual({ error: "Too many requests. Try again shortly." });

    const otherClient = await app(actionRequest({ action: "notes", args: {} }), "10.0.2.2");
    expect(otherClient.status).toBe(200);
  });
});

describe("timer loops", () => {
  test("scheduler runs one at a time and stops cleanly", async () => {
    let calls = 0;
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolveGate) => { release = resolveGate; });

    const loop = startSchedulerLoop(async () => {
      calls++;
      await gate;
    }, 0, silentLogger, false);
    expect(calls).toBe(0);

    const first = loop.runNow();
    const second = loop.runNow();
    expect(second).toBe(first);
    await Promise.resolve();
    expect(calls).toBe(1);
    release?.();
    await loop.idle();
    expect(calls).toBe(1);

    loop.stop();
    await loop.runNow();
    expect(calls).toBe(1);
  });

  test("alert loop catches task errors and keeps state idle", async () => {
    let calls = 0;
    const errors: unknown[] = [];
    const loop = startAlertLoop(async () => {
      calls++;
      throw new Error("boom");
    }, 60_000, { error: (...args: unknown[]) => errors.push(args) }, false);

    await loop.runNow();
    expect(calls).toBe(1);
    expect(errors.length).toBe(1);
    await loop.idle();
    loop.stop();
    await loop.runNow();
    expect(calls).toBe(1);
  });
});

describe("uptime ping", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });

  test("GETs the ping URL and reports success or failure without throwing", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    let mode: "ok" | "fail" | "throw" = "ok";
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init });
      if (mode === "throw") throw new Error("offline");
      return new Response(null, { status: mode === "ok" ? 200 : 503 });
    }) as unknown as typeof fetch;
    expect(await sendUptimePing("https://hc-ping.com/abc")).toBe(true);
    expect(calls[0]?.url).toBe("https://hc-ping.com/abc");
    expect(calls[0]?.init?.method).toBe("GET");
    expect(calls[0]?.init?.redirect).toBe("error");
    mode = "fail";
    expect(await sendUptimePing("https://hc-ping.com/abc")).toBe(false);
    mode = "throw";
    expect(await sendUptimePing("https://hc-ping.com/abc")).toBe(false);
  });
});
