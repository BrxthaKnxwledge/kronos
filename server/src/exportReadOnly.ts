// Kronos read-only export — ExportSpec v2, standalone-repo adaptation
// (Space parity 2026-12-28, Gate E1). The Space exports its 11 tables;
// this repo's evidence tables are 7 (methodology_shadow_log holds the
// M9/M10 shadows; quiet_counter_state holds the counters). Push tables
// (VAPID private key, subscriptions, alert log), feed_health and
// scheduler_state are ops/secret state and are NEVER exported.
// Owner-only fail-closed, SELECT-only, explicit column lists in schema
// order (built from the schema definition, no SELECT *), state-as-of
// nulling, cursor pagination <=500, caps fail closed with zero rows,
// canonical-v2 decimal-string numbers so the manifest SHA-256
// reproduces from transported pages. Never records/grades/fetches.
import { defineAction, z, type SpaceDb } from "@hatch/space-sdk";
import { and, asc, count, eq, getTableColumns, isNull, lte } from "drizzle-orm";
import * as schema from "./schema";

type Db = SpaceDb<typeof schema>;
type ExportRow = Record<string, string | null>;

const SPEC_VERSION = "kronos-exportspec-v2-standalone-2026-12-28+canonical-v2";
const MAX_PAGE_SIZE = 500;
const MAX_ELIGIBLE_ROWS = 50_000;
const MAX_POPULATION_BYTES = 64 * 1024 * 1024;
const MAX_PAGE_BYTES = 4_000_000;

const TABLES = {
  windows: schema.windows,
  snapshots: schema.snapshots,
  quiet_zone_log: schema.quietZoneLog,
  radar_shadow_log: schema.radarShadowLog,
  tau_lens_log: schema.tauLensLog,
  methodology_shadow_log: schema.methodologyShadowLog,
  quiet_counter_state: schema.quietCounterState,
} as const;
type TableName = keyof typeof TABLES;
const TABLE_NAMES = Object.keys(TABLES) as TableName[];
type Epoch = "all" | "original" | "extreme-v2" | "kronos29" | "kronos29-mA-2026-12-28";

const FIELDS: Record<TableName, string[]> = Object.fromEntries(
  TABLE_NAMES.map((t) => [t, Object.keys(getTableColumns(TABLES[t]))]),
) as Record<TableName, string[]>;
export const EXPORT_FIELDS = FIELDS;

const GRADING_FIELDS: Record<TableName, string[]> = {
  windows: ["result", "expirationValue", "correct", "pnl", "gradedAt",
    "settlementResultRaw", "settlementValue", "settlementStatus", "settlementTs"],
  snapshots: [],
  quiet_zone_log: ["result", "expirationValue", "correct", "wouldPnl", "gradedAt", "voidedAt"],
  radar_shadow_log: ["result", "expirationValue", "gradedAt", "voidedAt"],
  tau_lens_log: ["result", "expirationValue", "gradedAt", "voidedAt"],
  methodology_shadow_log: ["result", "expirationValue", "gradedAt", "voidedAt"],
  quiet_counter_state: [],
};
const ELIGIBILITY_FIELD: Record<TableName, string> = {
  windows: "createdAt", snapshots: "takenAt", quiet_zone_log: "createdAt",
  radar_shadow_log: "createdAt", tau_lens_log: "createdAt",
  methodology_shadow_log: "createdAt", quiet_counter_state: "firstObservedAt",
};

const enc = new TextEncoder();
async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function convertRow(table: TableName, raw: Record<string, unknown>, asOfMs: number) {
  const gradedAt = raw["gradedAt"];
  const nulled = GRADING_FIELDS[table].length > 0
    && gradedAt instanceof Date && gradedAt.getTime() > asOfMs;
  const row: ExportRow = {};
  for (const field of FIELDS[table]) {
    if (nulled && GRADING_FIELDS[table].includes(field)) { row[field] = null; continue; }
    if (nulled && table === "windows" && field === "status" && raw[field] === "graded") {
      row[field] = "pending"; continue;
    }
    const v = raw[field];
    if (v == null) row[field] = null;
    else if (v instanceof Date) row[field] = v.toISOString();
    else if (typeof v === "number") row[field] = String(v);
    else if (typeof v === "string") row[field] = v;
    else throw new Error(`exportReadOnly: unexpected value type in ${table}.${field}; failing closed`);
  }
  return { row, nulled };
}

async function fetchTable(db: Db, table: TableName, asOf: Date, epoch: Epoch) {
  const t = TABLES[table] as typeof schema.windows;
  const cols = getTableColumns(TABLES[table]) as unknown as Record<string, never>;
  const elig = (cols as Record<string, unknown>)[ELIGIBILITY_FIELD[table]] as never;
  let where: ReturnType<typeof lte> | ReturnType<typeof and> = lte(elig, asOf);
  let epochCounts: Record<string, number> | null = null;
  if (table === "windows" && epoch !== "all") {
    const cond = epoch === "original"
      ? isNull(schema.windows.brainVersion)
      : eq(schema.windows.brainVersion, epoch);
    where = and(lte(schema.windows.createdAt, asOf), cond)!;
  }
  const countRows = await db.select({ n: count() }).from(t).where(where);
  const n = countRows[0]?.n ?? 0;
  if (n > MAX_ELIGIBLE_ROWS) {
    throw new Error(`exportReadOnly: ${table} eligible population ${n} exceeds cap ${MAX_ELIGIBLE_ROWS}; failing closed with zero rows — narrow asOf`);
  }
  const selectCols = Object.fromEntries(FIELDS[table].map((f) => [f, cols[f]]));
  const orderCol = (cols["id"] ?? cols["ticker"]) as never;
  const rawRows = await db.select(selectCols as Record<string, never>).from(t).where(where)
    .orderBy(asc(orderCol)).limit(MAX_ELIGIBLE_ROWS + 1) as Record<string, unknown>[];
  if (rawRows.length > MAX_ELIGIBLE_ROWS) {
    throw new Error(`exportReadOnly: ${table} eligible population exceeds cap; failing closed with zero rows`);
  }
  if (table === "windows") {
    const epochRows = await db.select({ brainVersion: schema.windows.brainVersion, n: count() })
      .from(schema.windows).where(lte(schema.windows.createdAt, asOf))
      .groupBy(schema.windows.brainVersion);
    epochCounts = { original: 0, "extreme-v2": 0, kronos29: 0, "kronos29-mA-2026-12-28": 0 };
    for (const r of epochRows) {
      const key = r.brainVersion === null ? "original" : r.brainVersion;
      epochCounts[key] = (epochCounts[key] ?? 0) + r.n;
    }
  }
  let nulled = 0;
  const rows = rawRows.map((raw) => {
    const c = convertRow(table, raw, asOf.getTime());
    if (c.nulled) nulled++;
    return c.row;
  });
  // quiet_counter_state mutates on the live window: flag inexact when a
  // row was observed after asOf; values as-exported, never reconstructed.
  const stateAsOfExact = table !== "quiet_counter_state" || !rawRows.some((r) => {
    const v = r["lastObservedAt"];
    return v instanceof Date && v.getTime() > asOf.getTime();
  });
  return { rows, stateAsOfNulled: nulled, epochCounts, stateAsOfExact };
}

type Cursor = { v: 1; bind: string; last: Record<string, number> };
const cursorBind = (asOfIso: string, tables: TableName[], epoch: Epoch) =>
  sha256Hex(`${asOfIso}|${tables.join(",")}|${epoch}`);
function encodeCursor(c: Cursor): string {
  const bytes = enc.encode(JSON.stringify(c));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function decodeCursor(text: string, bind: string, tables: TableName[]): Cursor {
  let parsed: unknown;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    parsed = JSON.parse(new TextDecoder().decode(
      Uint8Array.from(binary, (ch) => ch.charCodeAt(0))));
  } catch {
    throw new Error("exportReadOnly: malformed cursor; failing closed with zero rows");
  }
  const c = parsed as Partial<Cursor> | null;
  if (!c || typeof c !== "object" || c.v !== 1 || c.bind !== bind
    || !c.last || typeof c.last !== "object" || Array.isArray(c.last)) {
    throw new Error("exportReadOnly: cursor does not match this asOf/tables/epoch request; failing closed with zero rows");
  }
  for (const table of tables) {
    const v = c.last[table];
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0) {
      throw new Error("exportReadOnly: cursor missing/invalid position for a requested table; failing closed with zero rows");
    }
  }
  return c as Cursor;
}

const rowSchema = z.record(z.string(), z.union([z.string(), z.null()]));
const tableManifestSchema = z.object({
  eligibleCount: z.number(), pageRowCount: z.number(),
  earliestEligibleAt: z.string().nullable(), latestEligibleAt: z.string().nullable(),
  eligibleMinId: z.number().nullable(), eligibleMaxId: z.number().nullable(),
  pageMinId: z.number().nullable(), pageMaxId: z.number().nullable(),
  sha256: z.string(), stateAsOfNulled: z.number(),
  marketMidUpNulls: z.number().nullable(), epochFilterApplied: z.boolean(),
  epochCounts: z.record(z.string(), z.number()).nullable(),
  stateAsOfExact: z.boolean(),
});
const exportResponse = z.object({
  manifest: z.object({
    specVersion: z.string(), canonicalVersion: z.literal(2),
    numberEncoding: z.literal("decimal-string"), asOf: z.string(),
    exportedAt: z.string(), tables: z.array(z.string()), epoch: z.string(),
    pageSize: z.number(), format: z.literal("json"),
    perTable: z.record(z.string(), tableManifestSchema),
  }),
  tables: z.record(z.string(), z.array(rowSchema)),
  nextCursor: z.string().nullable(),
});

export type ExportArgs = {
  asOf: string; tables: TableName[]; epoch?: Epoch;
  cursor?: string; pageSize?: number; format?: "json";
};

export async function runExport(db: Db, args: ExportArgs, nowMs: number) {
  const asOfMs = Date.parse(args.asOf);
  if (!Number.isFinite(asOfMs)) throw new Error("exportReadOnly: asOf is not a valid ISO-8601 timestamp; failing closed with zero rows");
  if (asOfMs > nowMs) throw new Error("exportReadOnly: asOf is in the future; failing closed with zero rows");
  const asOf = new Date(asOfMs);
  const tables = args.tables;
  for (const t of tables) {
    if (!TABLE_NAMES.includes(t)) throw new Error(`exportReadOnly: unknown table ${String(t)}; failing closed with zero rows`);
  }
  if (new Set(tables).size !== tables.length) throw new Error("exportReadOnly: duplicate table in tables; failing closed with zero rows");
  const epoch: Epoch = args.epoch ?? "all";
  const pageSize = args.pageSize ?? MAX_PAGE_SIZE;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    throw new Error(`exportReadOnly: pageSize must be an integer 1..${MAX_PAGE_SIZE}; failing closed with zero rows`);
  }
  const bind = await cursorBind(asOf.toISOString(), tables, epoch);
  const cursor = args.cursor ? decodeCursor(args.cursor, bind, tables) : null;
  const outTables: Record<string, ExportRow[]> = {};
  const perTable: Record<string, z.infer<typeof tableManifestSchema>> = {};
  const nextLast: Record<string, number> = {};
  let allExhausted = true;
  for (const table of tables) {
    const fetched = await fetchTable(db, table, asOf, epoch);
    const canonical = table + "\n" + fetched.rows.map((r) => JSON.stringify(r)).join("\n");
    if (enc.encode(canonical).length > MAX_POPULATION_BYTES) {
      throw new Error(`exportReadOnly: ${table} eligible population exceeds canonical byte cap; failing closed with zero rows — narrow asOf`);
    }
    const afterId = cursor ? (cursor.last[table] ?? 0) : 0;
    const rowId = (r: ExportRow | undefined) => Number(r?.["id"] ?? 0);
    const remaining = fetched.rows.filter((r) => rowId(r) > afterId);
    const page = remaining.slice(0, pageSize);
    if (remaining.length > pageSize) allExhausted = false;
    nextLast[table] = page.length ? rowId(page[page.length - 1]) : afterId;
    outTables[table] = page;
    const eligField = ELIGIBILITY_FIELD[table];
    let earliest: string | null = null, latest: string | null = null;
    for (const r of fetched.rows) {
      const ts = r[eligField];
      if (typeof ts === "string") {
        if (earliest === null || ts < earliest) earliest = ts;
        if (latest === null || ts > latest) latest = ts;
      }
    }
    perTable[table] = {
      eligibleCount: fetched.rows.length, pageRowCount: page.length,
      earliestEligibleAt: earliest, latestEligibleAt: latest,
      eligibleMinId: fetched.rows.length ? rowId(fetched.rows[0]) : null,
      eligibleMaxId: fetched.rows.length ? rowId(fetched.rows[fetched.rows.length - 1]) : null,
      pageMinId: page.length ? rowId(page[0]) : null,
      pageMaxId: page.length ? rowId(page[page.length - 1]) : null,
      sha256: await sha256Hex(canonical),
      stateAsOfNulled: fetched.stateAsOfNulled,
      marketMidUpNulls: FIELDS[table].includes("marketMidUp")
        ? fetched.rows.filter((r) => r["marketMidUp"] === null).length : null,
      epochFilterApplied: table === "windows" && epoch !== "all",
      epochCounts: fetched.epochCounts,
      stateAsOfExact: fetched.stateAsOfExact,
    };
  }
  if (enc.encode(JSON.stringify(outTables)).length > MAX_PAGE_BYTES) {
    throw new Error(`exportReadOnly: page payload exceeds ${MAX_PAGE_BYTES} bytes; failing closed with zero rows — retry with a smaller pageSize`);
  }
  return {
    manifest: {
      specVersion: SPEC_VERSION, canonicalVersion: 2 as const,
      numberEncoding: "decimal-string" as const, asOf: asOf.toISOString(),
      exportedAt: new Date(nowMs).toISOString(), tables: [...tables],
      epoch, pageSize, format: "json" as const, perTable,
    },
    tables: outTables,
    nextCursor: allExhausted ? null : encodeCursor({ v: 1, bind, last: nextLast }),
  };
}

export const exportReadOnly = defineAction({
  description:
    "Owner-only read-only audit export (ExportSpec v2 standalone adaptation) of the 7 Kronos evidence tables (windows, snapshots, quiet_zone_log, radar_shadow_log, tau_lens_log, methodology_shadow_log, quiet_counter_state) pinned to asOf with state-as-of nulling, cursor pagination (max 500/page), per-table SHA-256 manifest (canonical v2 decimal-string numbers). Push/secret and ops tables are never exported. SELECT-only; never records, grades, prunes, or fetches.",
  request: z.object({
    asOf: z.string().min(1),
    tables: z.array(z.enum(TABLE_NAMES as [TableName, ...TableName[]])).min(1).max(TABLE_NAMES.length),
    epoch: z.enum(["all", "original", "extreme-v2", "kronos29", "kronos29-mA-2026-12-28"]).optional(),
    cursor: z.string().min(1).optional(),
    pageSize: z.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
    format: z.enum(["json"]).optional(),
  }),
  response: exportResponse,
  async handler(ctx, args) {
    if ((ctx as { viewer?: { isOwner?: boolean } }).viewer?.isOwner !== true) {
      throw new Error("exportReadOnly is owner-only; no rows exported");
    }
    return runExport(ctx.db<typeof schema>(), args, Date.now());
  },
});
