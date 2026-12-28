// Kronos read-only export — ExportSpec v2 (Gate E1, owner go 2026-12-28).
// Spec: ~/workspace/your_files/kronos-exportspec-v2-down-ask-spec-2026-12-28.txt
// Part A. All 11 schema tables exported, every current column, explicit
// lists in schema order (incl. Gate E2 marketAskUp/marketAskDown columns
// per spec B6.6, and tau_lens_log.shadowVersion — tau and radar canonical
// hashes therefore differ from ExportSpec v1 for the same population,
// expected and versioned via the manifest specVersion; v1 hashes keep
// their original meaning). Epoch filter gains 'kronos29-methA'.
// quiet_counters values are as-exported (counters mutate on the live
// window); the manifest flags stateAsOfExact=false when any exported
// quiet_counters row has updatedAt > asOf — no reconstruction, live row
// never silently excluded (spec A5).
//
// Originally implemented 2026-12-27 (ExportSpec v1, 5 tables).
// Spec: ~/workspace/your_files/kronos29-readonly-export-specification-2026-12-27.md
// including §16 owner decisions: (1) exportReadOnly action in the Space,
// (2) state-as-of nulling for rows graded after the cutoff, (3) owner-only
// invocation via ctx.viewer.isOwner, (4) 500 rows/page max, fail closed over
// size caps with zero partial rows, (5) snapshots included in v1,
// (6) kept after Phase 2, removal only on owner instruction.
//
// SELECT-only by construction: this module imports only the schema, drizzle
// query operators, and WebCrypto. It never calls the state builder, the
// snapshot store, any grader, the minute-5 recorder, any shadow logger, the
// brain computation, or any external fetch. Explicit column lists per table
// (no SELECT *). Any error throws and returns zero rows (fail closed).
// Not wired into the client UI or any cron. Phase 2 audit is NOT authorized
// by this action existing; it only returns stored rows + manifest.
//
// Column lists reconciled to the CURRENT schema (spec §4 predates
// migrations 0010/0011): windows includes missedReason (0011);
// quiet_zone_log and radar_shadow_log include shadowVersion (0010).
// Every current column is exported; nothing omitted, nothing extra.
//
// Canonical serialization v2 (for the manifest SHA-256, per table;
// P2-01 fix 2026-12-27): the table name, a newline, then every eligible
// row (id ASC, after state-as-of nulling) serialized as JSON.stringify
// of an object whose keys are the table's fields in schema order;
// timestamps are ISO-8601 UTC strings, NUMBERS ARE DECIMAL STRINGS
// (exact shortest round-trip String(value); integers have no decimal
// point, -0 encodes as "0"), text verbatim (JSON-text columns byte-
// identical to stored values), nulls are null. Rows joined by "\n".
// SHA-256 hex of the UTF-8 bytes. Recomputing over concatenated pages
// (id ASC) must reproduce the manifest hash exactly, in any language,
// because every delivered value is a string or null — no number
// formatting is left to the auditor's runtime.
//
// Why v2 (root cause, Phase 2 finding P2-01): v1 delivered numbers as
// JSON numbers and hashed JSON.stringify of them. The action-result
// transport between this server and the auditor re-serializes long
// doubles (16-17 significant digits) with a 1-ULP error on ~6.5% of
// them (verified: 619 of 9,552 snapshot numbers in the Phase 2 pages
// differ from the stored doubles by exactly 1 ULP; values with <=15
// significant digits were always preserved, which is why radar/tau —
// all short rounded decimals — reproduced and windows/quiet/snapshots
// did not). A hash over JSON numbers therefore cannot reproduce from
// transported pages. Decimal strings cross that transport byte-exact
// and parse back to the exact stored double. V1 manifest hashes keep
// their original meaning (hash of the server-side JSON-number form)
// and are superseded, not redefined: they are not reproducible from
// transported pages for tables containing long doubles. The manifest
// declares canonicalVersion 2 + numberEncoding "decimal-string" so no
// auditor can mistake one form for the other.
//
// Caps (fail closed, never truncate): pageSize 1..500 (default 500);
// eligible population > 50,000 rows in any requested table -> error;
// canonical population > 64 MiB in any requested table -> error;
// serialized page payload > 4,000,000 bytes -> error directing a smaller
// pageSize. The full eligible population is read per call so the manifest
// hash/counts and the page slice are consistent within the call.
// Batch 3 performance: the row cap is enforced in SQL first (1-row
// COUNT aggregate + LIMIT cap+1 on the population read) so an
// over-cap table fails closed without downloading the population;
// epoch counts are a GROUP BY aggregate, not a full column scan into
// JS. Manifest, hash, rows, and fail-closed semantics are identical.
import { defineAction, z, type SpaceDb } from "@hatch/space-sdk";
import { and, asc, count, eq, isNull, lte } from "drizzle-orm";
import * as schema from "./schema";

type Db = SpaceDb<typeof schema>;
// Canonical v2: every value is a string or null. Numbers are decimal
// strings (see header) so transported pages reproduce the manifest
// hash byte-exactly.
type ExportRow = Record<string, string | null>;

const SPEC_VERSION = "kronos-exportspec-v2-2026-12-28+canonical-v2";
const CANONICAL_VERSION = 2;
const MAX_PAGE_SIZE = 500;
const MAX_ELIGIBLE_ROWS = 50_000;
const MAX_POPULATION_BYTES = 64 * 1024 * 1024;
const MAX_PAGE_BYTES = 4_000_000;

const TABLE_NAMES = [
  "windows", "snapshots", "quiet_zone_log", "radar_shadow_log", "tau_lens_log",
  "coverage_shadow_log", "factor16_shadow_log", "factor4_coverage_shadow_log",
  "settlement_shadow_log", "signcheck_shadow_log", "quiet_counters",
] as const;
type TableName = (typeof TABLE_NAMES)[number];
type Epoch = "all" | "original" | "extreme-v2" | "kronos29" | "kronos29-methA";

// Field order = schema order; also the canonical serialization key order.
const FIELDS: Record<TableName, readonly string[]> = {
  windows: [
    "id", "ticker", "openTime", "closeTime", "floorStrike", "status", "direction",
    "probUp", "probDir", "flipRisk", "askDir", "edge", "trade", "stake",
    "contracts", "fee", "spot", "buyersPct", "sellersPct", "recordedAt",
    "recordMinute", "late", "factorsJson", "brainVersion", "extremeJson",
    "result", "expirationValue", "correct", "pnl", "gradedAt", "missedReason",
    "createdAt",
  ],
  snapshots: [
    "id", "takenAt", "spot", "imbalance", "bidDepth", "askDepth",
    "askNear", "bidNear", "bestAsk", "bestBid",
  ],
  quiet_zone_log: [
    "id", "ticker", "openTime", "closeTime", "floorStrike", "enteredAt",
    "enteredMinute", "direction", "reasonsJson", "distUsd", "distBps",
    "distSigma", "chopPct", "sigma1mPct", "askDir", "edgeUncapped",
    "edgeCapped", "uncappedProbUp", "uncappedProbDir", "cappedProbUp",
    "cappedProbDir", "cap", "wouldTrade", "wouldStake", "wouldContracts",
    "marketMidUp", "shadowVersion", "spot", "result", "expirationValue",
    "correct", "wouldPnl", "gradedAt", "createdAt",
  ],
  radar_shadow_log: [
    "id", "ticker", "openTime", "closeTime", "floorStrike", "loggedAt",
    "loggedMinute", "direction", "quiet", "flipSettlePct", "flipLevel",
    "lensUpPct", "weatherUpPct", "scalpState", "scalpSide",
    "brainUncappedProbUp", "brainCappedProbUp", "marketMidUp",
    "marketAskUp", "marketAskDown",
    "shadow12Agreeing", "shadow12Available", "shadowVersion", "result",
    "expirationValue", "gradedAt", "createdAt",
  ],
  tau_lens_log: [
    "id", "ticker", "stratum", "openTime", "closeTime", "floorStrike",
    "loggedAt", "secsLeft", "tauEffSec", "tauUpPct", "lensUpPct",
    "brainProbUp", "kronos29ProbUp", "marketMidUp", "lockedPrintsEst",
    "shadowVersion", "result", "expirationValue", "gradedAt", "createdAt",
  ],
  coverage_shadow_log: [
    "id", "ticker", "openTime", "closeTime", "floorStrike", "recordedAt",
    "recordMinute", "late", "direction", "shadowDirection", "quiet",
    "liveUncappedProbUp", "liveCappedProbUp", "shadowUncappedProbUp",
    "shadowCappedProbUp", "marketMidUp", "marketAskUp", "marketAskDown",
    "coverage", "availableNonF1Weight", "totalNonF1Weight",
    "availableBaseWeight", "adjScore", "scaledAdjScore", "shadowVersion",
    "result", "expirationValue", "gradedAt", "createdAt",
  ],
  factor16_shadow_log: [
    "id", "ticker", "openTime", "closeTime", "floorStrike", "recordedAt",
    "recordMinute", "late", "status", "unavailableReason", "direction",
    "shadowDirection", "quiet", "liveUncappedProbUp", "liveCappedProbUp",
    "shadowUncappedProbUp", "shadowCappedProbUp", "marketMidUp",
    "marketAskUp", "marketAskDown", "coverage", "availableNonF1Weight",
    "totalNonF1Weight", "availableBaseWeight", "adjScore",
    "shadowAdjScore", "factor16Score", "factor16Available", "shadowVersion",
    "result", "expirationValue", "gradedAt", "createdAt",
  ],
  factor4_coverage_shadow_log: [
    "id", "ticker", "openTime", "closeTime", "floorStrike", "recordedAt",
    "recordMinute", "late", "status", "unavailableReason", "direction",
    "shadowDirection", "quiet", "liveUncappedProbUp", "liveCappedProbUp",
    "shadowUncappedProbUp", "shadowCappedProbUp", "marketMidUp",
    "marketAskUp", "marketAskDown", "coverage", "availableNonF1Weight",
    "totalNonF1Weight", "availableBaseWeight", "shadowAvailableBaseWeight",
    "coverageFloor", "adjScore", "shadowAdjScore", "factor4LiveScore",
    "factor4ShadowScore", "factor4Available", "currentImbalance",
    "priorSnapshotId", "priorSnapshotTakenAt", "priorSnapshotAgeSec",
    "priorImbalance", "shadowVersion", "result", "expirationValue",
    "gradedAt", "createdAt",
  ],
  settlement_shadow_log: [
    "id", "ticker", "openTime", "closeTime", "floorStrike", "recordedAt",
    "recordMinute", "late", "status", "unavailableReason", "direction",
    "shadowDirection", "quiet", "liveUncappedProbUp", "liveCappedProbUp",
    "shadowUncappedProbUp", "shadowCappedProbUp", "marketMidUp",
    "marketAskUp", "marketAskDown", "coverage", "availableNonF1Weight",
    "totalNonF1Weight", "availableBaseWeight", "adjScore",
    "shadowAdjScore", "forecastAvg", "tauEffSec", "sigmaAvgPct",
    "driftPctMin", "lockedPrintsEst", "lockedAvgEst", "spreadUsd",
    "shadowVersion", "result", "expirationValue", "gradedAt", "createdAt",
  ],
  signcheck_shadow_log: [
    "id", "ticker", "openTime", "closeTime", "floorStrike", "recordedAt",
    "recordMinute", "late", "status", "unavailableReason", "direction",
    "shadowDirection", "quiet", "liveUncappedProbUp", "liveCappedProbUp",
    "shadowUncappedProbUp", "shadowCappedProbUp", "marketMidUp",
    "marketAskUp", "marketAskDown", "coverage", "availableNonF1Weight",
    "totalNonF1Weight", "availableBaseWeight", "adjScore",
    "shadowAdjScore", "liveBuyersPct", "correctedBuyersPct",
    "correctionsJson", "rssToneLive", "rssToneCorrected", "shadowVersion",
    "result", "expirationValue", "gradedAt", "createdAt",
  ],
  quiet_counters: [
    "id", "ticker", "openTime", "closeTime", "calls", "observing",
    "observations", "lastCategory", "counterVersion", "updatedAt",
    "createdAt",
  ],
};

// Grading fields nulled when gradedAt > asOf (state-as-of, decision 2).
const GRADING_FIELDS: Record<TableName, readonly string[]> = {
  windows: ["result", "expirationValue", "correct", "pnl", "gradedAt"],
  snapshots: [],
  quiet_zone_log: ["result", "expirationValue", "correct", "wouldPnl", "gradedAt"],
  radar_shadow_log: ["result", "expirationValue", "gradedAt"],
  tau_lens_log: ["result", "expirationValue", "gradedAt"],
  coverage_shadow_log: ["result", "expirationValue", "gradedAt"],
  factor16_shadow_log: ["result", "expirationValue", "gradedAt"],
  factor4_coverage_shadow_log: ["result", "expirationValue", "gradedAt"],
  settlement_shadow_log: ["result", "expirationValue", "gradedAt"],
  signcheck_shadow_log: ["result", "expirationValue", "gradedAt"],
  quiet_counters: [],
};

const ELIGIBILITY_FIELD: Record<TableName, string> = {
  windows: "createdAt",
  snapshots: "takenAt",
  quiet_zone_log: "createdAt",
  radar_shadow_log: "createdAt",
  tau_lens_log: "createdAt",
  coverage_shadow_log: "createdAt",
  factor16_shadow_log: "createdAt",
  factor4_coverage_shadow_log: "createdAt",
  settlement_shadow_log: "createdAt",
  signcheck_shadow_log: "createdAt",
  quiet_counters: "createdAt",
};

const textEncoder = new TextEncoder();

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function utf8Bytes(text: string): number {
  return textEncoder.encode(text).length;
}

function canonicalTable(table: TableName, rows: ExportRow[]): string {
  return table + "\n" + rows.map((r) => JSON.stringify(r)).join("\n");
}

// Convert one raw drizzle row to an export row in canonical field order.
// Dates -> ISO-8601 UTC; nulls preserved; strings verbatim. Applies
// state-as-of nulling; returns whether nulling happened.
function convertRow(
  table: TableName,
  raw: Record<string, unknown>,
  asOfMs: number,
): { row: ExportRow; nulled: boolean } {
  const gradedAt = raw["gradedAt"];
  const nulled =
    GRADING_FIELDS[table].length > 0 &&
    gradedAt instanceof Date &&
    gradedAt.getTime() > asOfMs;
  const row: ExportRow = {};
  for (const field of FIELDS[table]) {
    if (nulled && GRADING_FIELDS[table].includes(field)) {
      row[field] = null;
      continue;
    }
    if (nulled && table === "windows" && field === "status" && raw[field] === "graded") {
      // Status as it stood at the cutoff: grading had not happened yet.
      row[field] = "pending";
      continue;
    }
    const v = raw[field];
    if (v === null || v === undefined) row[field] = null;
    else if (v instanceof Date) row[field] = v.toISOString();
    // Decimal-string encoding (canonical v2): String(number) is the
    // exact shortest round-trip decimal for the stored double.
    else if (typeof v === "number") row[field] = String(v);
    else if (typeof v === "string") row[field] = v;
    else throw new Error(`exportReadOnly: unexpected value type in ${table}.${field}; failing closed`);
  }
  return { row, nulled };
}

type FetchedTable = {
  rows: ExportRow[];
  stateAsOfNulled: number;
  epochCounts: Record<string, number> | null;
  // Spec A5: false only for quiet_counters when an exported row was
  // updated after asOf (values as-exported, not reconstructed).
  stateAsOfExact: boolean;
};

// SQL cap check (Batch 3): one COUNT aggregate row instead of
// downloading the population to discover it is over cap. Same
// fail-closed error as the post-read length check (kept as a belt
// against rows inserted between the count and the read, which is
// itself LIMIT cap+1).
async function assertPopulationWithinCap(
  db: Db,
  table: typeof schema.windows | typeof schema.snapshots
    | typeof schema.quietZoneLog | typeof schema.radarShadowLog
    | typeof schema.tauLensLog | typeof schema.coverageShadowLog
    | typeof schema.factor16ShadowLog | typeof schema.factor4CoverageShadowLog
    | typeof schema.settlementShadowLog | typeof schema.signcheckShadowLog
    | typeof schema.quietCounters,
  where: ReturnType<typeof lte> | ReturnType<typeof and>,
  tableName: TableName,
): Promise<void> {
  const r = await db.select({ n: count() })
    .from(table as typeof schema.windows).where(where);
  const n = r[0]?.n ?? 0;
  if (n > MAX_ELIGIBLE_ROWS) {
    throw new Error(
      `exportReadOnly: ${tableName} eligible population ${n} exceeds cap ${MAX_ELIGIBLE_ROWS}; failing closed with zero rows — narrow asOf`,
    );
  }
}

async function fetchTable(
  db: Db,
  table: TableName,
  asOf: Date,
  epoch: Epoch,
): Promise<FetchedTable> {
  const asOfMs = asOf.getTime();
  let rawRows: Record<string, unknown>[];
  let epochCounts: Record<string, number> | null = null;

  if (table === "windows") {
    const epochCond =
      epoch === "all" ? undefined
      : epoch === "original" ? isNull(schema.windows.brainVersion)
      : eq(schema.windows.brainVersion, epoch);
    const where = epochCond
      ? and(lte(schema.windows.createdAt, asOf), epochCond)
      : lte(schema.windows.createdAt, asOf);
    await assertPopulationWithinCap(db, schema.windows, where, table);
    rawRows = await db
      .select({
        id: schema.windows.id, ticker: schema.windows.ticker,
        openTime: schema.windows.openTime, closeTime: schema.windows.closeTime,
        floorStrike: schema.windows.floorStrike, status: schema.windows.status,
        direction: schema.windows.direction, probUp: schema.windows.probUp,
        probDir: schema.windows.probDir, flipRisk: schema.windows.flipRisk,
        askDir: schema.windows.askDir, edge: schema.windows.edge,
        trade: schema.windows.trade, stake: schema.windows.stake,
        contracts: schema.windows.contracts, fee: schema.windows.fee,
        spot: schema.windows.spot, buyersPct: schema.windows.buyersPct,
        sellersPct: schema.windows.sellersPct, recordedAt: schema.windows.recordedAt,
        recordMinute: schema.windows.recordMinute, late: schema.windows.late,
        factorsJson: schema.windows.factorsJson, brainVersion: schema.windows.brainVersion,
        extremeJson: schema.windows.extremeJson, result: schema.windows.result,
        expirationValue: schema.windows.expirationValue, correct: schema.windows.correct,
        pnl: schema.windows.pnl, gradedAt: schema.windows.gradedAt,
        missedReason: schema.windows.missedReason, createdAt: schema.windows.createdAt,
      })
      .from(schema.windows)
      .where(where)
      .orderBy(asc(schema.windows.id))
      .limit(MAX_ELIGIBLE_ROWS + 1);
    // Per-epoch counts over the asOf-eligible population, ignoring the
    // epoch filter, so a filtered export still shows what it excluded.
    // GROUP BY aggregate (Batch 3): identical counts, no row download.
    const epochRows = await db
      .select({ brainVersion: schema.windows.brainVersion, n: count() })
      .from(schema.windows)
      .where(lte(schema.windows.createdAt, asOf))
      .groupBy(schema.windows.brainVersion);
    epochCounts = { original: 0, "extreme-v2": 0, kronos29: 0, "kronos29-methA": 0 };
    for (const r of epochRows) {
      const key = r.brainVersion === null ? "original" : r.brainVersion;
      epochCounts[key] = (epochCounts[key] ?? 0) + r.n;
    }
  } else if (table === "snapshots") {
    await assertPopulationWithinCap(db, schema.snapshots, lte(schema.snapshots.takenAt, asOf), table);
    rawRows = await db
      .select({
        id: schema.snapshots.id, takenAt: schema.snapshots.takenAt,
        spot: schema.snapshots.spot, imbalance: schema.snapshots.imbalance,
        bidDepth: schema.snapshots.bidDepth, askDepth: schema.snapshots.askDepth,
        askNear: schema.snapshots.askNear, bidNear: schema.snapshots.bidNear,
        bestAsk: schema.snapshots.bestAsk, bestBid: schema.snapshots.bestBid,
      })
      .from(schema.snapshots)
      .where(lte(schema.snapshots.takenAt, asOf))
      .orderBy(asc(schema.snapshots.id))
      .limit(MAX_ELIGIBLE_ROWS + 1);
  } else if (table === "quiet_zone_log") {
    const t = schema.quietZoneLog;
    await assertPopulationWithinCap(db, t, lte(t.createdAt, asOf), table);
    rawRows = await db
      .select({
        id: t.id, ticker: t.ticker, openTime: t.openTime, closeTime: t.closeTime,
        floorStrike: t.floorStrike, enteredAt: t.enteredAt, enteredMinute: t.enteredMinute,
        direction: t.direction, reasonsJson: t.reasonsJson, distUsd: t.distUsd,
        distBps: t.distBps, distSigma: t.distSigma, chopPct: t.chopPct,
        sigma1mPct: t.sigma1mPct, askDir: t.askDir, edgeUncapped: t.edgeUncapped,
        edgeCapped: t.edgeCapped, uncappedProbUp: t.uncappedProbUp,
        uncappedProbDir: t.uncappedProbDir, cappedProbUp: t.cappedProbUp,
        cappedProbDir: t.cappedProbDir, cap: t.cap, wouldTrade: t.wouldTrade,
        wouldStake: t.wouldStake, wouldContracts: t.wouldContracts,
        marketMidUp: t.marketMidUp, shadowVersion: t.shadowVersion, spot: t.spot,
        result: t.result, expirationValue: t.expirationValue, correct: t.correct,
        wouldPnl: t.wouldPnl, gradedAt: t.gradedAt, createdAt: t.createdAt,
      })
      .from(t)
      .where(lte(t.createdAt, asOf))
      .orderBy(asc(t.id))
      .limit(MAX_ELIGIBLE_ROWS + 1);
  } else if (table === "radar_shadow_log") {
    const t = schema.radarShadowLog;
    await assertPopulationWithinCap(db, t, lte(t.createdAt, asOf), table);
    rawRows = await db
      .select({
        id: t.id, ticker: t.ticker, openTime: t.openTime, closeTime: t.closeTime,
        floorStrike: t.floorStrike, loggedAt: t.loggedAt, loggedMinute: t.loggedMinute,
        direction: t.direction, quiet: t.quiet, flipSettlePct: t.flipSettlePct,
        flipLevel: t.flipLevel, lensUpPct: t.lensUpPct, weatherUpPct: t.weatherUpPct,
        scalpState: t.scalpState, scalpSide: t.scalpSide,
        brainUncappedProbUp: t.brainUncappedProbUp, brainCappedProbUp: t.brainCappedProbUp,
        marketMidUp: t.marketMidUp, marketAskUp: t.marketAskUp,
        marketAskDown: t.marketAskDown, shadow12Agreeing: t.shadow12Agreeing,
        shadow12Available: t.shadow12Available, shadowVersion: t.shadowVersion,
        result: t.result, expirationValue: t.expirationValue,
        gradedAt: t.gradedAt, createdAt: t.createdAt,
      })
      .from(t)
      .where(lte(t.createdAt, asOf))
      .orderBy(asc(t.id))
      .limit(MAX_ELIGIBLE_ROWS + 1);
  } else if (table === "tau_lens_log") {
    const t = schema.tauLensLog;
    await assertPopulationWithinCap(db, t, lte(t.createdAt, asOf), table);
    rawRows = await db
      .select({
        id: t.id, ticker: t.ticker, stratum: t.stratum, openTime: t.openTime,
        closeTime: t.closeTime, floorStrike: t.floorStrike, loggedAt: t.loggedAt,
        secsLeft: t.secsLeft, tauEffSec: t.tauEffSec, tauUpPct: t.tauUpPct,
        lensUpPct: t.lensUpPct, brainProbUp: t.brainProbUp,
        kronos29ProbUp: t.kronos29ProbUp, marketMidUp: t.marketMidUp,
        lockedPrintsEst: t.lockedPrintsEst, shadowVersion: t.shadowVersion,
        result: t.result, expirationValue: t.expirationValue,
        gradedAt: t.gradedAt, createdAt: t.createdAt,
      })
      .from(t)
      .where(lte(t.createdAt, asOf))
      .orderBy(asc(t.id))
      .limit(MAX_ELIGIBLE_ROWS + 1);
  } else if (table === "coverage_shadow_log") {
    const t = schema.coverageShadowLog;
    await assertPopulationWithinCap(db, t, lte(t.createdAt, asOf), table);
    rawRows = await db
      .select({
        id: t.id, ticker: t.ticker, openTime: t.openTime, closeTime: t.closeTime,
        floorStrike: t.floorStrike, recordedAt: t.recordedAt, recordMinute: t.recordMinute,
        late: t.late, direction: t.direction, shadowDirection: t.shadowDirection,
        quiet: t.quiet, liveUncappedProbUp: t.liveUncappedProbUp,
        liveCappedProbUp: t.liveCappedProbUp, shadowUncappedProbUp: t.shadowUncappedProbUp,
        shadowCappedProbUp: t.shadowCappedProbUp, marketMidUp: t.marketMidUp,
        marketAskUp: t.marketAskUp, marketAskDown: t.marketAskDown,
        coverage: t.coverage, availableNonF1Weight: t.availableNonF1Weight,
        totalNonF1Weight: t.totalNonF1Weight, availableBaseWeight: t.availableBaseWeight,
        adjScore: t.adjScore, scaledAdjScore: t.scaledAdjScore,
        shadowVersion: t.shadowVersion, result: t.result,
        expirationValue: t.expirationValue, gradedAt: t.gradedAt, createdAt: t.createdAt,
      })
      .from(t)
      .where(lte(t.createdAt, asOf))
      .orderBy(asc(t.id))
      .limit(MAX_ELIGIBLE_ROWS + 1);
  } else if (table === "factor16_shadow_log") {
    const t = schema.factor16ShadowLog;
    await assertPopulationWithinCap(db, t, lte(t.createdAt, asOf), table);
    rawRows = await db
      .select({
        id: t.id, ticker: t.ticker, openTime: t.openTime, closeTime: t.closeTime,
        floorStrike: t.floorStrike, recordedAt: t.recordedAt, recordMinute: t.recordMinute,
        late: t.late, status: t.status, unavailableReason: t.unavailableReason,
        direction: t.direction, shadowDirection: t.shadowDirection, quiet: t.quiet,
        liveUncappedProbUp: t.liveUncappedProbUp, liveCappedProbUp: t.liveCappedProbUp,
        shadowUncappedProbUp: t.shadowUncappedProbUp, shadowCappedProbUp: t.shadowCappedProbUp,
        marketMidUp: t.marketMidUp, marketAskUp: t.marketAskUp, marketAskDown: t.marketAskDown,
        coverage: t.coverage, availableNonF1Weight: t.availableNonF1Weight,
        totalNonF1Weight: t.totalNonF1Weight, availableBaseWeight: t.availableBaseWeight,
        adjScore: t.adjScore, shadowAdjScore: t.shadowAdjScore,
        factor16Score: t.factor16Score, factor16Available: t.factor16Available,
        shadowVersion: t.shadowVersion, result: t.result,
        expirationValue: t.expirationValue, gradedAt: t.gradedAt, createdAt: t.createdAt,
      })
      .from(t)
      .where(lte(t.createdAt, asOf))
      .orderBy(asc(t.id))
      .limit(MAX_ELIGIBLE_ROWS + 1);
  } else if (table === "factor4_coverage_shadow_log") {
    const t = schema.factor4CoverageShadowLog;
    await assertPopulationWithinCap(db, t, lte(t.createdAt, asOf), table);
    rawRows = await db
      .select({
        id: t.id, ticker: t.ticker, openTime: t.openTime, closeTime: t.closeTime,
        floorStrike: t.floorStrike, recordedAt: t.recordedAt, recordMinute: t.recordMinute,
        late: t.late, status: t.status, unavailableReason: t.unavailableReason,
        direction: t.direction, shadowDirection: t.shadowDirection, quiet: t.quiet,
        liveUncappedProbUp: t.liveUncappedProbUp, liveCappedProbUp: t.liveCappedProbUp,
        shadowUncappedProbUp: t.shadowUncappedProbUp, shadowCappedProbUp: t.shadowCappedProbUp,
        marketMidUp: t.marketMidUp, marketAskUp: t.marketAskUp, marketAskDown: t.marketAskDown,
        coverage: t.coverage, availableNonF1Weight: t.availableNonF1Weight,
        totalNonF1Weight: t.totalNonF1Weight, availableBaseWeight: t.availableBaseWeight,
        shadowAvailableBaseWeight: t.shadowAvailableBaseWeight, coverageFloor: t.coverageFloor,
        adjScore: t.adjScore, shadowAdjScore: t.shadowAdjScore,
        factor4LiveScore: t.factor4LiveScore, factor4ShadowScore: t.factor4ShadowScore,
        factor4Available: t.factor4Available, currentImbalance: t.currentImbalance,
        priorSnapshotId: t.priorSnapshotId, priorSnapshotTakenAt: t.priorSnapshotTakenAt,
        priorSnapshotAgeSec: t.priorSnapshotAgeSec, priorImbalance: t.priorImbalance,
        shadowVersion: t.shadowVersion, result: t.result,
        expirationValue: t.expirationValue, gradedAt: t.gradedAt, createdAt: t.createdAt,
      })
      .from(t)
      .where(lte(t.createdAt, asOf))
      .orderBy(asc(t.id))
      .limit(MAX_ELIGIBLE_ROWS + 1);
  } else if (table === "settlement_shadow_log") {
    const t = schema.settlementShadowLog;
    await assertPopulationWithinCap(db, t, lte(t.createdAt, asOf), table);
    rawRows = await db
      .select({
        id: t.id, ticker: t.ticker, openTime: t.openTime, closeTime: t.closeTime,
        floorStrike: t.floorStrike, recordedAt: t.recordedAt, recordMinute: t.recordMinute,
        late: t.late, status: t.status, unavailableReason: t.unavailableReason,
        direction: t.direction, shadowDirection: t.shadowDirection, quiet: t.quiet,
        liveUncappedProbUp: t.liveUncappedProbUp, liveCappedProbUp: t.liveCappedProbUp,
        shadowUncappedProbUp: t.shadowUncappedProbUp, shadowCappedProbUp: t.shadowCappedProbUp,
        marketMidUp: t.marketMidUp, marketAskUp: t.marketAskUp, marketAskDown: t.marketAskDown,
        coverage: t.coverage, availableNonF1Weight: t.availableNonF1Weight,
        totalNonF1Weight: t.totalNonF1Weight, availableBaseWeight: t.availableBaseWeight,
        adjScore: t.adjScore, shadowAdjScore: t.shadowAdjScore,
        forecastAvg: t.forecastAvg, tauEffSec: t.tauEffSec, sigmaAvgPct: t.sigmaAvgPct,
        driftPctMin: t.driftPctMin, lockedPrintsEst: t.lockedPrintsEst,
        lockedAvgEst: t.lockedAvgEst, spreadUsd: t.spreadUsd,
        shadowVersion: t.shadowVersion, result: t.result,
        expirationValue: t.expirationValue, gradedAt: t.gradedAt, createdAt: t.createdAt,
      })
      .from(t)
      .where(lte(t.createdAt, asOf))
      .orderBy(asc(t.id))
      .limit(MAX_ELIGIBLE_ROWS + 1);
  } else if (table === "signcheck_shadow_log") {
    const t = schema.signcheckShadowLog;
    await assertPopulationWithinCap(db, t, lte(t.createdAt, asOf), table);
    rawRows = await db
      .select({
        id: t.id, ticker: t.ticker, openTime: t.openTime, closeTime: t.closeTime,
        floorStrike: t.floorStrike, recordedAt: t.recordedAt, recordMinute: t.recordMinute,
        late: t.late, status: t.status, unavailableReason: t.unavailableReason,
        direction: t.direction, shadowDirection: t.shadowDirection, quiet: t.quiet,
        liveUncappedProbUp: t.liveUncappedProbUp, liveCappedProbUp: t.liveCappedProbUp,
        shadowUncappedProbUp: t.shadowUncappedProbUp, shadowCappedProbUp: t.shadowCappedProbUp,
        marketMidUp: t.marketMidUp, marketAskUp: t.marketAskUp, marketAskDown: t.marketAskDown,
        coverage: t.coverage, availableNonF1Weight: t.availableNonF1Weight,
        totalNonF1Weight: t.totalNonF1Weight, availableBaseWeight: t.availableBaseWeight,
        adjScore: t.adjScore, shadowAdjScore: t.shadowAdjScore,
        liveBuyersPct: t.liveBuyersPct, correctedBuyersPct: t.correctedBuyersPct,
        correctionsJson: t.correctionsJson, rssToneLive: t.rssToneLive,
        rssToneCorrected: t.rssToneCorrected, shadowVersion: t.shadowVersion,
        result: t.result, expirationValue: t.expirationValue,
        gradedAt: t.gradedAt, createdAt: t.createdAt,
      })
      .from(t)
      .where(lte(t.createdAt, asOf))
      .orderBy(asc(t.id))
      .limit(MAX_ELIGIBLE_ROWS + 1);
  } else {
    const t = schema.quietCounters;
    await assertPopulationWithinCap(db, t, lte(t.createdAt, asOf), table);
    rawRows = await db
      .select({
        id: t.id, ticker: t.ticker, openTime: t.openTime, closeTime: t.closeTime,
        calls: t.calls, observing: t.observing, observations: t.observations,
        lastCategory: t.lastCategory, counterVersion: t.counterVersion,
        updatedAt: t.updatedAt, createdAt: t.createdAt,
      })
      .from(t)
      .where(lte(t.createdAt, asOf))
      .orderBy(asc(t.id))
      .limit(MAX_ELIGIBLE_ROWS + 1);
  }

  if (rawRows.length > MAX_ELIGIBLE_ROWS) {
    throw new Error(
      `exportReadOnly: ${table} eligible population ${rawRows.length} exceeds cap ${MAX_ELIGIBLE_ROWS}; failing closed with zero rows — narrow asOf`,
    );
  }
  let stateAsOfNulled = 0;
  const rows = rawRows.map((raw) => {
    const { row, nulled } = convertRow(table, raw, asOfMs);
    if (nulled) stateAsOfNulled += 1;
    return row;
  });
  // Spec A5: quiet_counters mutate on the live window; flag when any
  // exported row's updatedAt is after asOf (values as-exported).
  const stateAsOfExact =
    table !== "quiet_counters" ||
    !rawRows.some((raw) => raw["updatedAt"] instanceof Date && raw["updatedAt"].getTime() > asOfMs);
  return { rows, stateAsOfNulled, epochCounts, stateAsOfExact };
}

type Cursor = { v: 1; bind: string; last: Record<string, number> };

async function cursorBind(asOfIso: string, tables: TableName[], epoch: Epoch): Promise<string> {
  return sha256Hex(`${asOfIso}|${tables.join(",")}|${epoch}`);
}

function encodeCursor(cursor: Cursor): string {
  const bytes = textEncoder.encode(JSON.stringify(cursor));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeCursor(text: string, expectedBind: string, tables: TableName[]): Cursor {
  let parsed: unknown;
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("exportReadOnly: malformed cursor; failing closed with zero rows");
  }
  const c = parsed as Partial<Cursor> | null;
  if (
    !c || typeof c !== "object" || c.v !== 1 || c.bind !== expectedBind ||
    !c.last || typeof c.last !== "object" || Array.isArray(c.last)
  ) {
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

// Canonical v2 rows: strings (incl. decimal-string numbers) or null.
const rowSchema = z.record(z.string(), z.union([z.string(), z.null()]));

const tableManifestSchema = z.object({
  eligibleCount: z.number(),
  pageRowCount: z.number(),
  earliestEligibleAt: z.string().nullable(),
  latestEligibleAt: z.string().nullable(),
  eligibleMinId: z.number().nullable(),
  eligibleMaxId: z.number().nullable(),
  pageMinId: z.number().nullable(),
  pageMaxId: z.number().nullable(),
  sha256: z.string(),
  stateAsOfNulled: z.number(),
  marketMidUpNulls: z.number().nullable(),
  epochFilterApplied: z.boolean(),
  epochCounts: z.record(z.string(), z.number()).nullable(),
  // Spec A5/A6: true except quiet_counters rows updated after asOf.
  stateAsOfExact: z.boolean(),
});

const exportResponse = z.object({
  manifest: z.object({
    specVersion: z.string(),
    // Canonical serialization version (P2-01): 2 = decimal-string
    // numbers, hash reproducible from transported pages. V1 hashes
    // (no canonicalVersion field) keep their original meaning.
    canonicalVersion: z.literal(2),
    numberEncoding: z.literal("decimal-string"),
    asOf: z.string(),
    exportedAt: z.string(),
    tables: z.array(z.string()),
    epoch: z.string(),
    pageSize: z.number(),
    format: z.literal("json"),
    perTable: z.record(z.string(), tableManifestSchema),
  }),
  tables: z.record(z.string(), z.array(rowSchema)),
  nextCursor: z.string().nullable(),
});

type ExportArgs = {
  asOf: string;
  tables: TableName[];
  epoch?: Epoch;
  cursor?: string;
  pageSize?: number;
  format?: "json";
};

export async function runExport(
  db: Db,
  args: ExportArgs,
  nowMs: number,
): Promise<z.infer<typeof exportResponse>> {
  const asOfMs = Date.parse(args.asOf);
  if (!Number.isFinite(asOfMs)) {
    throw new Error("exportReadOnly: asOf is not a valid ISO-8601 timestamp; failing closed with zero rows");
  }
  if (asOfMs > nowMs) {
    throw new Error("exportReadOnly: asOf is in the future; failing closed with zero rows");
  }
  const asOf = new Date(asOfMs);
  const asOfIso = asOf.toISOString();
  const tables = args.tables;
  for (const t of tables) {
    if (!(TABLE_NAMES as readonly string[]).includes(t)) {
      throw new Error(`exportReadOnly: unknown table ${String(t)}; failing closed with zero rows`);
    }
  }
  if (new Set(tables).size !== tables.length) {
    throw new Error("exportReadOnly: duplicate table in tables; failing closed with zero rows");
  }
  const epoch: Epoch = args.epoch ?? "all";
  const pageSize = args.pageSize ?? MAX_PAGE_SIZE;
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    throw new Error(`exportReadOnly: pageSize must be an integer 1..${MAX_PAGE_SIZE}; failing closed with zero rows`);
  }
  const bind = await cursorBind(asOfIso, tables, epoch);
  const cursor = args.cursor ? decodeCursor(args.cursor, bind, tables) : null;

  const outTables: Record<string, ExportRow[]> = {};
  const perTable: Record<string, z.infer<typeof tableManifestSchema>> = {};
  const nextLast: Record<string, number> = {};
  let allExhausted = true;

  for (const table of tables) {
    const fetched = await fetchTable(db, table, asOf, epoch);
    const canonical = canonicalTable(table, fetched.rows);
    if (utf8Bytes(canonical) > MAX_POPULATION_BYTES) {
      throw new Error(
        `exportReadOnly: ${table} eligible population exceeds ${MAX_POPULATION_BYTES} canonical bytes; failing closed with zero rows — narrow asOf`,
      );
    }
    const afterId = cursor ? (cursor.last[table] ?? 0) : 0;
    // Canonical v2: id is a decimal string in the row; parse for paging.
    const rowId = (r: ExportRow | undefined): number => Number(r?.["id"]);
    const remaining = fetched.rows.filter((r) => rowId(r) > afterId);
    const page = remaining.slice(0, pageSize);
    const exhausted = remaining.length <= pageSize;
    if (!exhausted) allExhausted = false;
    nextLast[table] = page.length > 0 ? rowId(page[page.length - 1]) : afterId;
    outTables[table] = page;

    const eligField = ELIGIBILITY_FIELD[table];
    let earliest: string | null = null;
    let latest: string | null = null;
    for (const r of fetched.rows) {
      const ts = r[eligField];
      if (typeof ts === "string") {
        if (earliest === null || ts < earliest) earliest = ts;
        if (latest === null || ts > latest) latest = ts;
      }
    }
    const hasMarketMid = FIELDS[table].includes("marketMidUp");
    perTable[table] = {
      eligibleCount: fetched.rows.length,
      pageRowCount: page.length,
      earliestEligibleAt: earliest,
      latestEligibleAt: latest,
      eligibleMinId: fetched.rows.length ? rowId(fetched.rows[0]) : null,
      eligibleMaxId: fetched.rows.length ? rowId(fetched.rows[fetched.rows.length - 1]) : null,
      pageMinId: page.length ? rowId(page[0]) : null,
      pageMaxId: page.length ? rowId(page[page.length - 1]) : null,
      sha256: await sha256Hex(canonical),
      stateAsOfNulled: fetched.stateAsOfNulled,
      marketMidUpNulls: hasMarketMid
        ? fetched.rows.filter((r) => r["marketMidUp"] === null).length
        : null,
      epochFilterApplied: table === "windows" && epoch !== "all",
      epochCounts: fetched.epochCounts,
      stateAsOfExact: fetched.stateAsOfExact,
    };
  }

  if (utf8Bytes(JSON.stringify(outTables)) > MAX_PAGE_BYTES) {
    throw new Error(
      `exportReadOnly: page payload exceeds ${MAX_PAGE_BYTES} bytes; failing closed with zero rows — retry with a smaller pageSize`,
    );
  }

  return {
    manifest: {
      specVersion: SPEC_VERSION,
      canonicalVersion: CANONICAL_VERSION,
      numberEncoding: "decimal-string",
      asOf: asOfIso,
      exportedAt: new Date(nowMs).toISOString(),
      tables: [...tables],
      epoch,
      pageSize,
      format: "json",
      perTable,
    },
    tables: outTables,
    nextCursor: allExhausted ? null : encodeCursor({ v: 1, bind, last: nextLast }),
  };
}

export const exportReadOnly = defineAction({
  description:
    "Owner-only read-only audit export (ExportSpec v2) of all 11 Kronos stored tables (windows, snapshots, quiet_zone_log, radar_shadow_log, tau_lens_log, coverage_shadow_log, factor16_shadow_log, factor4_coverage_shadow_log, settlement_shadow_log, signcheck_shadow_log, quiet_counters) pinned to a caller-supplied asOf cutoff with state-as-of nulling (quiet_counters flagged stateAsOfExact=false when updated after asOf), cursor pagination (max 500 rows/page), and an integrity manifest with per-table SHA-256 (canonical v2: numeric values delivered as exact decimal strings so the hash reproduces from transported pages); SELECT-only, never records, grades, prunes, or fetches feeds.",
  request: z.object({
    asOf: z.string().min(1),
    tables: z.array(z.enum(TABLE_NAMES)).min(1).max(TABLE_NAMES.length),
    epoch: z.enum(["all", "original", "extreme-v2", "kronos29", "kronos29-methA"]).optional(),
    cursor: z.string().min(1).optional(),
    pageSize: z.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
    format: z.enum(["json"]).optional(),
  }),
  response: exportResponse,
  async handler(ctx, args) {
    // Owner-only (decision 3): isOwner is true only for the Space owner or
    // their Muse acting for them. Peers, share guests, on-behalf-of work,
    // and viewer-less helper tasks are all rejected, fail closed.
    if (ctx.viewer?.isOwner !== true) {
      throw new Error("exportReadOnly is owner-only; no rows exported");
    }
    return runExport(ctx.db<typeof schema>(), args, Date.now());
  },
});
