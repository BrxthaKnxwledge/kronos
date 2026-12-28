import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { defineAction, z } from "@hatch/space-sdk";
import {
  createApp, loadConfig, startAlertLoop, startSchedulerLoop,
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
  test("uses safe standalone defaults", () => {
    const config = loadConfig({});
    expect(config.port).toBe(3000);
    expect(config.hostname).toBe("0.0.0.0");
    expect(config.alertIntervalMs).toBe(60_000);
    expect(config.lockIntervalMs).toBe(60_000);
    expect(config.alertsEnabled).toBe(true);
    expect(config.auth).toBeUndefined();
    expect(config.basePath).toBe("");
    expect(config.databaseUrl).toBe(`file:${resolve("./data/kronos.db")}`);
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

    expect(loadConfig({ ALERT_INTERVAL_MS: "30000" }).lockIntervalMs).toBe(30_000);
    expect(loadConfig({ ALERT_INTERVAL_MS: "0", LOCK_INTERVAL_MS: "15000" }).lockIntervalMs).toBe(15_000);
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
