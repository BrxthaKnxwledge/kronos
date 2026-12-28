// Kronos standalone Bun server (outside the Space host).
//
// What it does:
//   - Applies the Drizzle migrations in ./drizzle to a SQLite database at startup.
//   - Serves the built client (client/dist) at / (or under BASE_PATH).
//   - Exposes POST ./actions using the same request/response shape as the Space
//     host: request { action, args, actionCallId }, success { data }, error { error }.
//   - Runs its own minute-aligned lock/grade timer (LOCK_INTERVAL_MS, default
//     60s). It calls the Space recordMinute5 action (no args) without
//     needing any browser request. Missed windows are marked and reported.
//   - The action surface is exactly the Space's three actions
//     (exportReadOnly, getState, recordMinute5). This server's database
//     is its OWN record, separate from the canonical Kronos Space
//     record — never merged or imported.
//   - HTTP Basic auth with AUTH_USER + AUTH_PASSWORD is REQUIRED (fail-closed):
//     the server refuses to start without it unless ALLOW_UNAUTHENTICATED=1 is
//     set explicitly (local development only). Binds 127.0.0.1 by default;
//     set HOST=0.0.0.0 only behind a trusted reverse proxy / with auth on.
//
// Run: bun run start
import { createClient } from "@libsql/client";
import { isAction, type ActionDefinition, type Ctx } from "@hatch/space-sdk";
import { createHash, timingSafeEqual } from "node:crypto";
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { hostname as osHostname } from "node:os";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { Actions } from "./actions";
import { backupDirFromEnv, createBackup, databaseFilePath, serverLockPath } from "./backups";
import * as schema from "./schema";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(HERE, "..", "..");
const MAX_ACTION_BODY_BYTES = 64 * 1024;
const MIN_LOCK_INTERVAL_MS = 5_000;
const DEFAULT_LOCK_INTERVAL_MS = 60_000;
// Fix 5: the scheduler tick is also the server Quiet-counter pass, so it
// runs at least every minute whenever it is on. A configured interval
// above 60s is capped to 60s (0 = off, tests only). A Quiet flip that
// starts and ends between passes can still be missed — labeled in the UI.
export const MAX_LOCK_INTERVAL_MS = 60_000;
const ACTION_RATE_LIMIT = 60;
// Failed Basic-auth attempts (credentials presented but wrong), per client:
// brute force against GET / or /actions is capped, not just action volume.
export const AUTH_FAIL_LIMIT = 20;
export const AUTH_FAIL_WINDOW_MS = 5 * 60_000;
const ACTION_RATE_WINDOW_MS = 60_000;
const MAX_RATE_LIMIT_CLIENTS = 5_000;
const DEFAULT_BACKUP_KEEP = 5;
const DEFAULT_BACKUP_INTERVAL_MS = 24 * 3600_000;
const MIN_BACKUP_INTERVAL_MS = 60_000;

export type AppDb = LibSQLDatabase<typeof schema>;
export type DbClient = ReturnType<typeof createClient>;
export type Logger = {
  log: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
};
export type BasicAuth = { user: string; password: string };
export type ActionTable = ReadonlyMap<string, ActionDefinition>;

type Env = Record<string, string | undefined>;

export class ActionError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ActionError";
    this.status = status;
  }
}

class BodyTooLargeError extends Error {}

// ---------- configuration ----------

function normalizeBasePath(raw: string | undefined): string {
  if (!raw) return "";
  let value = raw.trim();
  if (!value || value === "/") return "";
  if (!value.startsWith("/")) value = `/${value}`;
  return value.replace(/\/+$/, "");
}

function databaseUrlFromEnv(env: Env): string {
  const explicit = env.DATABASE_URL?.trim();
  if (explicit) return explicit;
  const raw = env.DATABASE_PATH?.trim() || "./data/kronos.db";
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return raw;
  return `file:${resolve(raw)}`;
}

/** Database URL safe to log: never includes credentials or query secrets. */
export function redactDatabaseUrl(url: string): string {
  if (url.startsWith("file:")) {
    const path = databaseFilePath(url);
    return path ? `file:${path}` : "file:(memory)";
  }
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
  } catch {
    return "(database url hidden)";
  }
}

function migrationsDirFromEnv(env: Env): string {
  const explicit = env.MIGRATIONS_DIR?.trim();
  return explicit ? resolve(explicit) : join(ROOT_DIR, "drizzle");
}

export type ServerConfig = {
  port: number;
  hostname: string;
  lockIntervalMs: number;
  databaseUrl: string;
  migrationsFolder: string;
  clientDist: string;
  basePath: string;
  auth?: BasicAuth;
  allowUnauthenticated: boolean;
  backupDir: string;
  backupKeep: number;
  backupIntervalMs: number;
  uptimePingUrl: string | null;
  trustProxy: boolean;
};

function parseBoolEnv(raw: string | undefined, name: string, fallback = false): boolean {
  const value = raw?.trim().toLowerCase();
  if (!value) return fallback;
  if (["1", "true", "yes", "on"].includes(value)) return true;
  if (["0", "false", "no", "off"].includes(value)) return false;
  throw new Error(`${name} must be true or false.`);
}

function parseUptimeUrl(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("UPTIME_PING_URL must be a valid http or https URL."); }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.href.length > 2000) {
    throw new Error("UPTIME_PING_URL must be an http or https URL of at most 2000 characters.");
  }
  return url.href;
}

export function loadConfig(env: Env = process.env): ServerConfig {
  const portRaw = env.PORT?.trim();
  const port = portRaw === undefined || portRaw === "" ? 3000 : Number(portRaw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("PORT must be an integer from 0 to 65535.");
  }
  const hostname = env.HOST?.trim() || "127.0.0.1";
  // The lock/grade scheduler runs recordMinute5 on a minute-aligned
  // timer. LOCK_INTERVAL_MS=0 is only for local tests and turns it off.
  // Any positive interval is capped at 60s so the server Quiet-counter
  // pass runs every minute even with no browser open (Space parity:
  // the Space cron + polls drive the same counters there).
  // ALERT_INTERVAL_MS (pre-parity push alerts) is no longer read.
  const lockRaw = env.LOCK_INTERVAL_MS?.trim();
  let lockIntervalMs: number;
  if (lockRaw === undefined || lockRaw === "") {
    lockIntervalMs = DEFAULT_LOCK_INTERVAL_MS;
  } else {
    lockIntervalMs = Number(lockRaw);
    if (!Number.isInteger(lockIntervalMs) || lockIntervalMs < 0
      || (lockIntervalMs > 0 && lockIntervalMs < MIN_LOCK_INTERVAL_MS)) {
      throw new Error(`LOCK_INTERVAL_MS must be 0 (off; tests only) or an integer of at least ${MIN_LOCK_INTERVAL_MS} milliseconds.`);
    }
  }
  if (lockIntervalMs > MAX_LOCK_INTERVAL_MS) lockIntervalMs = MAX_LOCK_INTERVAL_MS;
  const user = env.AUTH_USER?.trim() ?? "";
  const password = env.AUTH_PASSWORD ?? "";
  if ((user.length > 0) !== (password.length > 0)) {
    throw new Error("Set both AUTH_USER and AUTH_PASSWORD to turn on HTTP Basic auth, or leave both empty.");
  }
  const allowUnauthenticated = parseBoolEnv(env.ALLOW_UNAUTHENTICATED, "ALLOW_UNAUTHENTICATED");
  if (user.length === 0 && !allowUnauthenticated) {
    throw new Error(
      "Refusing to start without authentication: set AUTH_USER and AUTH_PASSWORD, "
      + "or set ALLOW_UNAUTHENTICATED=1 for local development only (anyone who can "
      + "reach the port could then call write actions).",
    );
  }
  const clientDistRaw = env.CLIENT_DIST?.trim();
  const databaseUrl = databaseUrlFromEnv(env);
  const dbPath = databaseFilePath(databaseUrl);
  const backupDir = backupDirFromEnv(env, dbPath);
  const keepRaw = env.BACKUP_KEEP?.trim();
  const backupKeep = keepRaw === undefined || keepRaw === "" ? DEFAULT_BACKUP_KEEP : Number(keepRaw);
  if (!Number.isInteger(backupKeep) || backupKeep < 1 || backupKeep > 50) {
    throw new Error("BACKUP_KEEP must be an integer from 1 to 50.");
  }
  const backupRaw = env.BACKUP_INTERVAL_MS?.trim();
  const backupIntervalMs = backupRaw === undefined || backupRaw === "" ? DEFAULT_BACKUP_INTERVAL_MS : Number(backupRaw);
  if (!Number.isInteger(backupIntervalMs) || backupIntervalMs < 0
    || (backupIntervalMs > 0 && backupIntervalMs < MIN_BACKUP_INTERVAL_MS)) {
    throw new Error(`BACKUP_INTERVAL_MS must be 0 (off; tests only) or an integer of at least ${MIN_BACKUP_INTERVAL_MS} milliseconds.`);
  }
  return {
    port,
    hostname,
    lockIntervalMs,
    databaseUrl,
    migrationsFolder: migrationsDirFromEnv(env),
    clientDist: resolve(clientDistRaw || join(ROOT_DIR, "client/dist")),
    basePath: normalizeBasePath(env.BASE_PATH),
    auth: user.length > 0 ? { user, password } : undefined,
    allowUnauthenticated,
    backupDir,
    backupKeep,
    backupIntervalMs,
    uptimePingUrl: parseUptimeUrl(env.UPTIME_PING_URL),
    trustProxy: parseBoolEnv(env.TRUST_PROXY, "TRUST_PROXY"),
  };
}


// ---------- scheduler / rate-limit helpers ----------
// (Moved verbatim from the pre-parity robustness.ts when its
// history/audit helpers were removed with those actions.)

export function nextBoundaryDelayMs(nowMs: number, intervalMs: number): number {
  if (!Number.isFinite(nowMs) || !Number.isFinite(intervalMs) || intervalMs <= 0) return 0;
  const next = Math.ceil((nowMs + 1) / intervalMs) * intervalMs;
  return Math.max(0, next - nowMs);
}

/**
 * A boundary missed while a tick was in flight is caught up immediately
 * only inside the grace window; older misses are skipped (the next aligned
 * tick still runs) rather than replayed stale.
 */
export function catchUpDue(missedBoundaryMs: number | null, nowMs: number, graceMs: number): boolean {
  return missedBoundaryMs != null && Number.isFinite(missedBoundaryMs)
    && nowMs >= missedBoundaryMs && nowMs - missedBoundaryMs <= graceMs;
}

const IPISH = /^[0-9a-fA-F:.]{2,64}$/;

/**
 * Rate-limit client key (M13). With TRUST_PROXY on, exactly one trusted
 * appending proxy is assumed: it appends the client address it saw as the
 * LAST X-Forwarded-For entry, so earlier (client-spoofable) entries are
 * ignored. X-Real-IP is the fallback when XFF is absent/invalid. With
 * trust off, forwarding headers are ignored entirely.
 */
export function rateLimitClientKey(
  headers: { get(name: string): string | null },
  fallback: string,
  trustProxy: boolean,
): string {
  if (!trustProxy) return fallback;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const entries = forwarded.split(",").map((s) => s.trim()).filter(Boolean);
    const last = entries[entries.length - 1];
    if (last && IPISH.test(last)) return `xff:${last}`;
  }
  const real = headers.get("x-real-ip")?.trim();
  if (real && IPISH.test(real)) return `real:${real}`;
  return fallback;
}

// ---------- database + migrations ----------

async function ensureDatabaseDir(url: string): Promise<void> {
  if (!url.startsWith("file:")) return;
  const raw = url.slice("file:".length);
  if (!raw || raw.startsWith(":memory:")) return;
  let filePath = raw;
  try { filePath = decodeURIComponent(raw); } catch { /* keep raw */ }
  const abs = isAbsolute(filePath) ? filePath : resolve(filePath);
  await mkdir(dirname(abs), { recursive: true });
}

export type OpenedDatabase = {
  client: DbClient;
  db: AppDb;
  url: string;
  migrationsFolder: string;
};

export async function openDatabase(options: { url?: string; migrationsFolder?: string } = {}): Promise<OpenedDatabase> {
  const url = options.url ?? databaseUrlFromEnv(process.env);
  const migrationsFolder = options.migrationsFolder ?? migrationsDirFromEnv(process.env);
  try {
    await access(join(migrationsFolder, "meta", "_journal.json"));
  } catch {
    throw new Error(`Migrations folder is missing or incomplete: ${migrationsFolder}`);
  }
  await ensureDatabaseDir(url);
  const client = createClient({ url });
  try {
    if (url.startsWith("file:")) {
      try {
        await client.execute("PRAGMA journal_mode = WAL");
        await client.execute("PRAGMA busy_timeout = 5000");
      } catch {
        // Pragmas are a local-file tuning only; never block startup on them.
      }
    }
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder });
    return { client, db, url, migrationsFolder };
  } catch (error) {
    try { client.close(); } catch { /* ignore */ }
    throw error;
  }
}

// ---------- actions ----------

export function createActionTable(): ActionTable {
  const table = new Map<string, ActionDefinition>();
  for (const [name, value] of Object.entries(Actions)) {
    if (isAction(value)) table.set(name, value);
  }
  return table;
}

// The action handlers only use ctx.db and ctx.invalidateQueries. Fill the rest
// of Ctx with no-op / unavailable stubs so the same handlers run unchanged.
// Exported for parity tests: scheduler ctx is non-owner (isOwner=false),
// authenticated HTTP requests are the owner.
export function createStandaloneCtx(db: AppDb, isOwner = false): Ctx {
  const unavailable = (what: string): never => {
    throw new Error(`${what} is not available in the standalone server.`);
  };
  const stub = new Proxy<Record<string, unknown>>({}, {
    get: (_target, prop) => (..._args: unknown[]) => unavailable(`ctx.${String(prop)}`),
  });
  return {
    slug: "kronos",
    // Authenticated standalone requests are the owner (Basic auth gate
    // runs before action dispatch); unauthenticated local mode and the
    // scheduler are not, so owner-only actions fail closed there.
    viewer: { isOwner } as unknown as Ctx["viewer"],
    invocationId: crypto.randomUUID(),
    spaceDir: ROOT_DIR,
    db: (() => db) as unknown as Ctx["db"],
    blobs: stub as unknown as Ctx["blobs"],
    executePrivileged: (() => unavailable("ctx.executePrivileged")) as unknown as Ctx["executePrivileged"],
    agent: stub as unknown as Ctx["agent"],
    inference: stub as unknown as Ctx["inference"],
    tool: stub as unknown as Ctx["tool"],
    emit: () => {},
    invalidateQueries: () => {},
  };
}

export async function runAction(table: ActionTable, ctx: Ctx, name: string, rawArgs: unknown): Promise<unknown> {
  const action = table.get(name);
  if (!action) throw new ActionError(404, `Unknown action: ${name}`);
  const args = action.request.safeParse(rawArgs ?? {});
  if (!args.success) {
    const detail = args.error.issues
      .map((issue) => `${issue.path.length ? issue.path.map(String).join(".") : "args"}: ${issue.message}`)
      .join("; ");
    throw new ActionError(400, `Invalid arguments for ${name}: ${detail}`);
  }
  const handler = action.handler as (ctx: Ctx, args: unknown) => Promise<unknown> | unknown;
  const result = await handler(ctx, args.data);
  const parsed = action.response.safeParse(result);
  if (!parsed.success) throw new Error(`Action ${name} returned an invalid response.`);
  return parsed.data;
}

// ---------- HTTP helpers ----------

function textResponse(message: string, status: number): Response {
  return new Response(message, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function jsonResponse(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

// Drop expired clients, then the oldest entries, so the map stays bounded.
function pruneRateLimitBuckets(
  buckets: Map<string, { start: number }>, now: number, windowMs = ACTION_RATE_WINDOW_MS,
): void {
  for (const [key, bucket] of buckets) {
    if (now - bucket.start >= windowMs) buckets.delete(key);
  }
  while (buckets.size >= MAX_RATE_LIMIT_CLIENTS) {
    const oldest = buckets.keys().next().value as string | undefined;
    if (oldest === undefined) break;
    buckets.delete(oldest);
  }
}

function safeEqual(a: string, b: string): boolean {
  const left = createHash("sha256").update(a, "utf8").digest();
  const right = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(left, right);
}

function hasValidBasicAuth(req: Request, auth: BasicAuth): boolean {
  const header = req.headers.get("authorization");
  if (!header) return false;
  const match = /^Basic\s+(\S+)$/i.exec(header.trim());
  if (!match) return false;
  const decoded = Buffer.from(match[1]!, "base64").toString("utf8");
  const sep = decoded.indexOf(":");
  if (sep < 0) return false;
  const userOk = safeEqual(decoded.slice(0, sep), auth.user);
  const passOk = safeEqual(decoded.slice(sep + 1), auth.password);
  return userOk && passOk;
}

function isJsonContentType(req: Request): boolean {
  const value = req.headers.get("content-type");
  if (!value) return false;
  return value.split(";")[0]!.trim().toLowerCase() === "application/json";
}

async function readBodyText(req: Request, limit: number): Promise<string> {
  const declared = req.headers.get("content-length");
  if (declared !== null && Number(declared) > limit) throw new BodyTooLargeError();
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        try { await reader.cancel(); } catch { /* ignore */ }
        throw new BodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
  return Buffer.concat(chunks).toString("utf8");
}

// ---------- HTTP app ----------

export type StandaloneConfig = {
  db: AppDb;
  table?: ActionTable;
  clientDist?: string;
  basePath?: string;
  auth?: BasicAuth;
  logger?: Logger;
  // Trust forwarding headers for the per-client rate limit when the server
  // sits behind ONE trusted appending reverse proxy: the last
  // X-Forwarded-For entry (appended by that proxy) is the client; earlier
  // client-spoofable entries are ignored. X-Real-IP is the fallback.
  // Default off.
  trustProxy?: boolean;
};

export type AppHandler = (req: Request, clientAddress?: string) => Promise<Response>;

export function createApp(config: StandaloneConfig): AppHandler {
  const log: Logger = config.logger ?? console;
  const table = config.table ?? createActionTable();
  const clientDist = resolve(config.clientDist ?? join(ROOT_DIR, "client/dist"));
  const assetsDir = join(clientDist, "assets");
  const indexFile = join(clientDist, "index.html");
  const basePath = normalizeBasePath(config.basePath);
  // One fixed window per client address: 60 action requests per minute.
  const actionBuckets = new Map<string, { start: number; count: number }>();
  const authFailBuckets = new Map<string, { start: number; count: number }>();
  const rateLimitClient = (req: Request, clientAddress?: string): string =>
    rateLimitClientKey(req.headers, clientAddress || "local", config.trustProxy === true);

  function unauthorized(): Response {
    return new Response("Authentication required.", {
      status: 401,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "WWW-Authenticate": 'Basic realm="Kronos", charset="UTF-8"',
      },
    });
  }

  async function serveStatic(pathname: string, headOnly: boolean): Promise<Response> {
    let filePath: string;
    if (pathname === "/" || pathname === "/index.html") {
      filePath = indexFile;
    } else if (pathname.startsWith("/assets/")) {
      const rel = pathname.slice("/assets/".length);
      if (!rel) return textResponse("Not found", 404);
      const parts = rel.split("/");
      if (parts.some((part) => part === "" || part === "." || part === ".." || part.includes("\\") || part.includes("\0"))) {
        return textResponse("Not found", 404);
      }
      const abs = resolve(assetsDir, rel);
      if (!abs.startsWith(assetsDir + sep)) return textResponse("Not found", 404);
      filePath = abs;
    } else {
      return textResponse("Not found", 404);
    }
    const file = Bun.file(filePath);
    if (!(await file.exists())) {
      if (filePath === indexFile) return textResponse("Kronos client is not built. Run: bun run build", 503);
      return textResponse("Not found", 404);
    }
    const headers: Record<string, string> = {
      "Content-Type": file.type || "application/octet-stream",
      "Cache-Control": filePath === indexFile ? "no-cache" : "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    };
    if (headOnly) return new Response(null, { status: 200, headers });
    return new Response(file, { headers });
  }

  async function handleAction(req: Request): Promise<Response> {
    const started = Date.now();
    if (!isJsonContentType(req)) {
      return jsonResponse({ error: "Content-Type must be application/json." }, 415);
    }
    let raw: string;
    try {
      raw = await readBodyText(req, MAX_ACTION_BODY_BYTES);
    } catch (error) {
      if (error instanceof BodyTooLargeError) return jsonResponse({ error: "Request body is too large." }, 413);
      return jsonResponse({ error: "Could not read the request body." }, 400);
    }
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return jsonResponse({ error: "Request body is not valid JSON." }, 400);
    }
    if (typeof body !== "object" || body === null) {
      return jsonResponse({ error: "Request body must be a JSON object." }, 400);
    }
    const { action: actionName, args } = body as { action?: unknown; args?: unknown };
    if (typeof actionName !== "string" || actionName.length === 0 || actionName.length > 100) {
      return jsonResponse({ error: "Missing action name." }, 400);
    }
    const ctx = createStandaloneCtx(config.db, config.auth != null);
    try {
      const data = await runAction(table, ctx, actionName, args ?? {});
      log.log(`[action] ${actionName} ${Date.now() - started}ms ok`);
      return Response.json({ data }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      if (error instanceof ActionError) {
        log.log(`[action] ${actionName} ${Date.now() - started}ms ${error.status}`);
        return jsonResponse({ error: error.message }, error.status);
      }
      log.error(`[action] ${actionName} ${Date.now() - started}ms failed`, error);
      return jsonResponse({ error: "Action failed." }, 500);
    }
  }

  return async function handle(req: Request, clientAddress?: string): Promise<Response> {
    const url = new URL(req.url);
    let pathname: string;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      return textResponse("Bad request", 400);
    }
    const isHealthPath = pathname === "/healthz" || (basePath.length > 0 && pathname === `${basePath}/healthz`);
    if (isHealthPath && (req.method === "GET" || req.method === "HEAD")) {
      // Minimal liveness only: no DB size, backup count, or config state for
      // unauthenticated callers.
      const headers = { "Cache-Control": "no-store" };
      if (req.method === "HEAD") return new Response(null, { status: 200, headers });
      return Response.json({ ok: true }, { headers });
    }
    if (config.auth && !hasValidBasicAuth(req, config.auth)) {
      // Rate-limit presented-but-wrong credentials on every route (incl.
      // GET /), so Basic auth cannot be brute-forced at line speed. Requests
      // with no credentials (browser prompt, probes) are not counted, so they
      // cannot lock the owner out from a shared address.
      if (req.headers.get("authorization")) {
        const client = rateLimitClient(req, clientAddress);
        const now = Date.now();
        let bucket = authFailBuckets.get(client);
        if (!bucket || now - bucket.start >= AUTH_FAIL_WINDOW_MS) {
          if (authFailBuckets.size >= MAX_RATE_LIMIT_CLIENTS) pruneRateLimitBuckets(authFailBuckets, now, AUTH_FAIL_WINDOW_MS);
          bucket = { start: now, count: 0 };
          authFailBuckets.set(client, bucket);
        }
        bucket.count += 1;
        if (bucket.count > AUTH_FAIL_LIMIT) {
          const retryAfter = Math.max(1, Math.ceil((bucket.start + AUTH_FAIL_WINDOW_MS - now) / 1000));
          log.log(`[auth] rate limited ${client} (retry ${retryAfter}s)`);
          return jsonResponse(
            { error: "Too many failed authentication attempts. Try again shortly." },
            429, { "Retry-After": String(retryAfter) },
          );
        }
      }
      return unauthorized();
    }
    if (basePath) {
      if (pathname === basePath) {
        if (req.method === "GET" || req.method === "HEAD") {
          url.pathname = `${basePath}/`;
          return Response.redirect(url.toString(), 308);
        }
        return textResponse("Not found", 404);
      }
      if (pathname.startsWith(`${basePath}/`)) pathname = pathname.slice(basePath.length);
      else return textResponse("Not found", 404);
    }
    if (pathname === "/actions") {
      if (req.method !== "POST") {
        return Response.json({ error: "Use POST for actions." }, { status: 405, headers: { Allow: "POST" } });
      }
      const client = rateLimitClient(req, clientAddress);
      const now = Date.now();
      let bucket = actionBuckets.get(client);
      if (!bucket || now - bucket.start >= ACTION_RATE_WINDOW_MS) {
        if (actionBuckets.size >= MAX_RATE_LIMIT_CLIENTS) pruneRateLimitBuckets(actionBuckets, now);
        bucket = { start: now, count: 0 };
        actionBuckets.set(client, bucket);
      }
      if (bucket.count >= ACTION_RATE_LIMIT) {
        const retryAfter = Math.max(1, Math.ceil((bucket.start + ACTION_RATE_WINDOW_MS - now) / 1000));
        log.log(`[action] rate limited ${client} (retry ${retryAfter}s)`);
        return jsonResponse({ error: "Too many requests. Try again shortly." }, 429, { "Retry-After": String(retryAfter) });
      }
      bucket.count += 1;
      return handleAction(req);
    }
    if (req.method === "GET" || req.method === "HEAD") return serveStatic(pathname, req.method === "HEAD");
    return textResponse("Not found", 404);
  };
}

// ---------- timers ----------

export type IntervalLoop = {
  stop: () => void;
  runNow: () => Promise<void>;
  idle: () => Promise<void>;
};

// Minute-aligned scheduler loop: first run starts immediately (when runOnStart
// is true), then runs on clock boundaries that divide the interval. With the
// default 60s interval, ticks land at :05:00, :20:00, :35:00 and :50:00 UTC,
// so the minute-5 lock does not wait for a browser request or drift with
// process start time. Overlapping ticks run one at a time.
// M13: the boundary timer is independent of tick duration — a long tick no
// longer shifts/skips the schedule. A boundary that passes while a tick is
// in flight is caught up immediately on completion when still inside the
// grace window (min(interval, 90s), covering the 20s fetch grace + lock
// window); older misses are skipped, never replayed stale, and the next
// aligned boundary still runs.
export function startSchedulerLoop(
  task: () => Promise<void>,
  intervalMs: number,
  log: Pick<Logger, "error"> = console,
  runOnStart = true,
): IntervalLoop {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;
  let missedBoundaryMs: number | null = null;
  const catchUpGraceMs = Math.min(intervalMs, 90_000);

  const runNow = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    if (inFlight) return inFlight;
    const current = Promise.resolve().then(task).catch((error) => {
      log.error("[lock] tick failed", error);
    }).finally(() => {
      inFlight = null;
      if (!stopped && catchUpDue(missedBoundaryMs, Date.now(), catchUpGraceMs)) {
        missedBoundaryMs = null;
        void runNow();
      } else {
        missedBoundaryMs = null;
      }
    });
    inFlight = current;
    return current;
  };

  const scheduleNext = () => {
    if (stopped) return;
    const now = Date.now();
    const delay = nextBoundaryDelayMs(now, intervalMs);
    const boundaryMs = now + delay;
    timer = setTimeout(() => {
      if (stopped) return;
      // Arm the following boundary first, so tick duration cannot shift it.
      scheduleNext();
      if (inFlight) {
        if (missedBoundaryMs == null) missedBoundaryMs = boundaryMs;
        return;
      }
      void runNow();
    }, delay);
  };

  if (Number.isFinite(intervalMs) && intervalMs > 0) {
    if (runOnStart) void runNow();
    scheduleNext();
  }

  return {
    stop() {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
    runNow,
    async idle() {
      if (inFlight) await inFlight;
    },
  };
}

export function startIntervalLoop(
  task: () => Promise<void>,
  intervalMs: number,
  log: Pick<Logger, "error"> = console,
  runOnStart = true,
  label = "interval",
): IntervalLoop {
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let inFlight: Promise<void> | null = null;

  const runNow = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    if (inFlight) return inFlight;
    const current = Promise.resolve().then(task).catch((error) => {
      log.error(`[${label}] check failed`, error);
    }).finally(() => {
      inFlight = null;
    });
    inFlight = current;
    return current;
  };

  if (Number.isFinite(intervalMs) && intervalMs > 0) {
    timer = setInterval(() => { void runNow(); }, intervalMs);
    if (runOnStart) void runNow();
  }

  return {
    stop() {
      stopped = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    runNow,
    async idle() {
      if (inFlight) await inFlight;
    },
  };
}

// ---------- process entry ----------

/** GET an external uptime monitor ping URL (for example a healthchecks.io URL). Never throws. */
export async function sendUptimePing(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "error",
      headers: { "user-agent": "Kronos-uptime/1.0" },
      signal: AbortSignal.timeout(5000),
    });
    try { await res.body?.cancel(); } catch { /* already closed */ }
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Wait until no HTTP requests are in flight, up to timeoutMs (M13 graceful
 * shutdown drain). Returns true when drained, false on timeout — the
 * caller then force-stops, having given in-flight inserts their chance.
 */
export async function waitForDrain(
  inFlightCount: () => number, timeoutMs: number, pollMs = 25,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (inFlightCount() > 0) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, Math.min(pollMs, Math.max(1, deadline - Date.now()))));
  }
  return true;
}

async function main(): Promise<void> {
  const config = loadConfig();
  const { client, db, url, migrationsFolder } = await openDatabase({
    url: config.databaseUrl,
    migrationsFolder: config.migrationsFolder,
  });
  const table = createActionTable();
  const app = createApp({
    db,
    table,
    clientDist: config.clientDist,
    basePath: config.basePath,
    auth: config.auth,
    trustProxy: config.trustProxy,
  });
  // Server lock/pid beside a file database: restore refuses while it exists,
  // so a restore cannot run under a live server. A stale lock from a crashed
  // process on this host (pid no longer alive) or another host is replaced.
  const dbFilePath = databaseFilePath(url);
  const lockPath = dbFilePath ? serverLockPath(dbFilePath) : null;
  if (lockPath) {
    try {
      const prior = JSON.parse(await readFile(lockPath, "utf8")) as { pid?: unknown; host?: unknown };
      if (prior.host === osHostname() && typeof prior.pid === "number" && prior.pid !== process.pid) {
        let alive = false;
        try { process.kill(prior.pid, 0); alive = true; } catch { alive = false; }
        if (alive) throw new Error(`Another Kronos server (pid ${prior.pid}) holds ${lockPath}. Stop it first.`);
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Another Kronos server")) throw error;
      // Missing or unreadable lock: take it over below.
    }
    await writeFile(lockPath, JSON.stringify({ pid: process.pid, host: osHostname(), startedAt: new Date().toISOString() }), { mode: 0o600 });
  }
  let httpInFlight = 0;
  const server = Bun.serve({
    port: config.port,
    hostname: config.hostname,
    idleTimeout: 60,
    maxRequestBodySize: MAX_ACTION_BODY_BYTES,
    fetch: async (req, srv) => {
      httpInFlight++;
      try {
        return await app(req, srv.requestIP(req)?.address ?? "local");
      } finally {
        httpInFlight--;
      }
    },
  });

  console.log(`[server] Kronos standalone server on http://${config.hostname}:${server.port}${config.basePath}/`);
  console.log(`[server] database: ${redactDatabaseUrl(url)}`);
  console.log(`[server] migrations: ${migrationsFolder}`);
  console.log(`[server] client: ${config.clientDist}`);
  console.log(`[server] HTTP Basic auth: ${config.auth ? "on" : "OFF (ALLOW_UNAUTHENTICATED=1; local development only)"}`);
  console.log(`[server] proxy trust: ${config.trustProxy ? "on" : "off"} · backups: ${config.backupIntervalMs > 0 ? `${config.backupDir} (keep ${config.backupKeep}, every ${Math.round(config.backupIntervalMs / 3600_000)}h)` : "off"}`);

  let backupLoop: IntervalLoop | null = null;
  const runBackup = async () => {
    const result = await createBackup({ client, url, backupDir: config.backupDir, keep: config.backupKeep });
    console.log(`[backup] ${result.filename} · ${result.kept} kept${result.removed.length ? ` · removed ${result.removed.length} old` : ""}`);
    return result;
  };
  if (config.backupIntervalMs > 0) {
    try { await runBackup(); } catch (error) { console.error("[backup] startup backup failed", error); }
    backupLoop = startIntervalLoop(async () => { await runBackup(); }, config.backupIntervalMs, console, false, "backup");
  } else {
    console.log("[backup] automatic backups are off (BACKUP_INTERVAL_MS=0; tests only)");
  }

  let scheduler: IntervalLoop | null = null;
  if (config.lockIntervalMs > 0) {
    const tick = async () => {
      const started = Date.now();
      // Scheduler ctx is non-owner: recordMinute5 needs no owner, and
      // owner-only exportReadOnly stays fail-closed on this path.
      // Space request/response shape: no args; health surfaces failures.
      const ctx = createStandaloneCtx(db);
      const result = await runAction(table, ctx, "recordMinute5", {}) as {
        note?: string; graded?: number; direction?: string | null; probDir?: number | null;
        health?: string | null;
      };
      const call = result.direction
        ? `${result.direction} ${result.probDir != null ? result.probDir.toFixed(1) : "?"}%`
        : "no call";
      if (config.uptimePingUrl) {
        const pinged = await sendUptimePing(config.uptimePingUrl);
        if (!pinged) console.error("[uptime] external ping failed");
      }
      console.log(`[lock] tick ${Date.now() - started}ms · ${result.note ?? "?"} · graded ${result.graded ?? 0} · ${call}`
        + (result.health ? ` · health: ${result.health}` : ""));
    };
    scheduler = startSchedulerLoop(tick, config.lockIntervalMs, console, true);
    console.log(`[server] lock scheduler every ${Math.round(config.lockIntervalMs / 1000)}s, aligned to clock boundaries (Quiet-counter pass every minute)`);
  } else {
    console.log("[server] lock scheduler is off (LOCK_INTERVAL_MS=0)");
  }

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) {
      // Second signal: operator wants out now.
      console.log(`[server] ${signal} received again, forcing exit`);
      process.exit(130);
    }
    closing = true;
    console.log(`[server] ${signal} received, shutting down`);
    scheduler?.stop();
    backupLoop?.stop();
    // M13: drain, don't cut — scheduler/backup ticks and in-flight HTTP
    // requests (a minute-5 insert may be mid-flight) get up to 15s to
    // finish before the server is force-stopped.
    try { await scheduler?.idle(); } catch { /* ignore */ }
    try { await backupLoop?.idle(); } catch { /* ignore */ }
    const drained = await waitForDrain(() => httpInFlight, 15_000);
    if (!drained) console.error(`[server] shutdown drain timed out with ${httpInFlight} request(s) in flight; force-stopping`);
    server.stop(true);
    try { client.close(); } catch { /* ignore */ }
    if (lockPath) await rm(lockPath, { force: true }).catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", () => { void shutdown("SIGINT"); });
  process.on("SIGTERM", () => { void shutdown("SIGTERM"); });
}

if (import.meta.main) {
  main().catch((error) => {
    console.error("[server] failed to start", error);
    process.exit(1);
  });
}
