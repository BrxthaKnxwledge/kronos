// K6 regression tests: M11 audit honesty, L3 evidence caveats (labels),
// L8 chart domain, L9 export filename, L4 restore CLI parsing.
// Brain math / Quiet cap untouched by K6; nothing here moves a probability.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  auditRow, isProofCaptured, proofSourceLabel, proofStateOf, summarizeAudit,
  type AuditRowInput,
} from "../src/audit";
import {
  canonicalJson, fingerprintInput, isMalformedPointInTimeReceipt,
  parsePointInTimeReceipt,
} from "../src/point-in-time";
import { buildEvidence } from "../src/evidence";
import { parseRestoreArgs } from "../src/restore";
import { chartDomain, historyExportFilename } from "../src/display-helpers";

function gradedRow(overrides: Partial<AuditRowInput> = {}): AuditRowInput {
  return {
    ticker: "KXBTC15M-K6-00",
    openTime: "2026-12-28T00:00:00Z",
    status: "graded",
    direction: "UP",
    probUp: 60,
    probDir: 60,
    flipRisk: 40,
    askDir: 0.55,
    edge: 0.05,
    trade: true,
    stake: 5,
    contracts: 8,
    fee: 0.13,
    cost: 4.53,
    entryCost: 4.53,
    lockedAt: "2026-12-28T00:05:00.000Z",
    spot: 50000,
    floorStrike: 49900,
    brainVersion: "kronos29",
    result: "UP",
    expirationValue: 50010,
    correct: true,
    pnl: 3,
    gradedAt: "2026-12-28T00:15:05Z",
    settlementResultRaw: "yes",
    settlementValue: 1,
    settlementStatus: "settled",
    settlementTs: "2026-12-28T00:15:00Z",
    ...overrides,
  };
}

const validReceipt = {
  version: 2,
  lockedAt: "2026-12-28T00:05:00.000Z",
  ok: true,
  checked: 1,
  afterLock: [] as number[],
  latestTimestamp: "2026-12-28T00:04:59.000Z",
  latestReceivedAt: "2026-12-28T00:04:59.000Z",
  latestSourceAt: null,
};
const validFactorInputs = [{
  rank: 1,
  timestamp: "2026-12-28T00:04:59.000Z",
  receivedAt: "2026-12-28T00:04:59.000Z",
  sourceAt: null,
  fingerprint: "a".repeat(64),
}];

describe("M11 audit honesty", () => {
  test("no-receipt row is unknown, never matched, and breaks allMatch", () => {
    const row = gradedRow();
    const a = auditRow(row);
    expect(a.ok).toBe(true); // no known failure…
    expect(a.status).toBe("unknown"); // …but not verified
    expect(a.inputOk).toBeNull();
    expect(a.unknowns.join(" ")).toContain("no input receipt");
    const summary = summarizeAudit([row]);
    expect(summary.matched).toBe(0);
    expect(summary.unknown).toBe(1);
    expect(summary.mismatches).toBe(0);
    expect(summary.allMatch).toBe(false);
  });

  test("row with a valid receipt fully passes and counts as matched", () => {
    const row = gradedRow({ pointInTime: validReceipt, factorInputs: validFactorInputs });
    const a = auditRow(row);
    expect(a.status).toBe("pass");
    expect(a.inputOk).toBe(true);
    const summary = summarizeAudit([row]);
    expect(summary.matched).toBe(1);
    expect(summary.unknown).toBe(0);
    expect(summary.allMatch).toBe(true);
  });

  test("malformed stored receipt is a failure, not legacy unknown", () => {
    const a = auditRow(gradedRow({ pointInTime: null, pointInTimeMalformed: true }));
    expect(a.status).toBe("fail");
    expect(a.inputOk).toBe(false);
    expect(a.inputFailures.join(" ")).toContain("malformed");
  });

  test("proof-captured requires all four fields; partial is labeled partial", () => {
    expect(proofStateOf(gradedRow())).toBe("captured");
    expect(isProofCaptured(gradedRow())).toBe(true);
    for (const missing of [
      { settlementResultRaw: null },
      { settlementValue: null },
      { settlementStatus: null },
      { settlementTs: null },
      { settlementTs: "not-a-time" },
      { settlementResultRaw: "maybe" },
    ]) {
      const row = gradedRow(missing);
      expect(proofStateOf(row)).toBe("partial");
      expect(isProofCaptured(row)).toBe(false);
      expect(proofSourceLabel(row)).toContain("Partial settlement proof");
    }
    const legacy = gradedRow({
      settlementResultRaw: null, settlementValue: null,
      settlementStatus: null, settlementTs: null,
    });
    expect(proofStateOf(legacy)).toBe("legacy");
    const summary = summarizeAudit([gradedRow(), gradedRow({ ticker: "T2", settlementTs: null }), legacy]);
    expect(summary.proofCaptured).toBe(1);
    expect(summary.proofPartial).toBe(1);
    expect(summary.proofLegacy).toBe(1);
  });

  test("raw result with null expiration value is unknown, not a permanent settlement fail", () => {
    const row = gradedRow({
      expirationValue: null,
      pointInTime: validReceipt,
      factorInputs: validFactorInputs,
    });
    const a = auditRow(row);
    expect(a.settlementFailures).toEqual([]);
    expect(a.settlementOk).toBeNull();
    expect(a.status).toBe("unknown");
    expect(a.unknowns.join(" ")).toContain("strike check unknown");
    expect(a.unknowns.join(" ")).toContain("raw Kalshi result present");
    const summary = summarizeAudit([row]);
    expect(summary.settlementMismatches).toBe(0);
    expect(summary.matched).toBe(0);
    expect(summary.unknown).toBe(1);
  });

  test("receipt self-consistency: checked, duplicate ranks, bad timestamps fail", () => {
    const checkedMismatch = auditRow(gradedRow({
      pointInTime: { ...validReceipt, checked: 29 },
      factorInputs: validFactorInputs,
    }));
    expect(checkedMismatch.inputOk).toBe(false);
    expect(checkedMismatch.inputFailures.join(" ")).toContain("checked count");

    const dup = auditRow(gradedRow({
      pointInTime: { ...validReceipt, checked: 2 },
      factorInputs: [validFactorInputs[0]!, validFactorInputs[0]!],
    }));
    expect(dup.inputFailures.join(" ")).toContain("repeats factor rank 1");

    const badTs = auditRow(gradedRow({
      pointInTime: validReceipt,
      factorInputs: [{ ...validFactorInputs[0]!, timestamp: "garbage" }],
    }));
    expect(badTs.inputFailures.join(" ")).toContain("unparseable timestamp");
  });
});

describe("M11 receipt parsing + fingerprint encoding", () => {
  const receiptJson = (overrides: Record<string, unknown> = {}) => JSON.stringify({
    version: 2,
    lockedAt: "2026-12-28T00:05:00.000Z",
    ok: true,
    checked: 1,
    afterLock: [],
    latestTimestamp: "2026-12-28T00:04:59.000Z",
    latestReceivedAt: null,
    latestSourceAt: null,
    factors: validFactorInputs,
    ...overrides,
  });

  test("valid receipt parses; checked/rank/timestamp violations reject", () => {
    expect(parsePointInTimeReceipt(receiptJson())).not.toBeNull();
    expect(parsePointInTimeReceipt(receiptJson({ checked: 29 }))).toBeNull();
    expect(parsePointInTimeReceipt(receiptJson({
      checked: 2,
      factors: [validFactorInputs[0], validFactorInputs[0]],
    }))).toBeNull();
    expect(parsePointInTimeReceipt(receiptJson({
      factors: [{ ...validFactorInputs[0], rank: 30 }],
    }))).toBeNull();
    expect(parsePointInTimeReceipt(receiptJson({
      factors: [{ ...validFactorInputs[0], timestamp: "garbage" }],
    }))).toBeNull();
    expect(parsePointInTimeReceipt(receiptJson({
      factors: [{ ...validFactorInputs[0], receivedAt: "garbage" }],
    }))).toBeNull();
    expect(parsePointInTimeReceipt(receiptJson({ ok: true, afterLock: [1] }))).toBeNull();
    expect(parsePointInTimeReceipt(receiptJson({ version: 3 }))).toBeNull();
    expect(isMalformedPointInTimeReceipt(receiptJson({ checked: 29 }))).toBe(true);
    expect(isMalformedPointInTimeReceipt(null)).toBe(false);
    expect(isMalformedPointInTimeReceipt("")).toBe(false);
    expect(isMalformedPointInTimeReceipt(receiptJson())).toBe(false);
  });

  test("NaN/Infinity/-Infinity/-0/null fingerprints are all distinct", () => {
    const values = [null, NaN, Infinity, -Infinity, 0, -0, "NaN"];
    const prints = values.map((v) => fingerprintInput({ v }));
    expect(new Set(prints).size).toBe(values.length);
    expect(canonicalJson({ v: NaN })).toContain('"$number":"NaN"');
    expect(canonicalJson({ v: Infinity })).toContain('"$number":"Infinity"');
    // Finite encoding unchanged (existing fingerprints stay stable).
    expect(canonicalJson({ b: 1, a: [2, { d: 4, c: 3 }] })).toBe('{"a":[2,{"c":3,"d":4}],"b":1}');
  });
});

describe("L3 evidence caveats (labels only)", () => {
  test("evidence notes carry Quiet-pile, factor-Brier, market-mid, selection/post-hoc caveats", () => {
    const ev = buildEvidence([], []);
    expect(ev.note).toContain("pile into the 50–60% band");
    expect(ev.note).toContain("miscalibrated by construction");
    expect(ev.note).toContain("no bid/ask spread, no fees");
    expect(ev.note).toContain("selected subset");
    expect(ev.note).toContain("post-hoc");
    expect(ev.edgeConfidence.note).toContain("selection effect");
    expect(ev.edgeConfidence.note).toContain("post-hoc");
    expect(ev.edgeConfidence.note).toContain("no spread, no fees");
  });
});

describe("L8 chart domain", () => {
  const base = {
    openTime: "2026-12-28T00:00:00Z",
    closeTime: "2026-12-28T00:15:00Z",
    target: 50000,
    quietUsd: 100,
    lensAvg: null,
    cone: null,
    spot: null,
  };
  const points = [
    { t: "2026-12-27T23:50:00Z", close: 49000 }, // pre-window
    { t: "2026-12-28T00:01:00Z", close: 50010 },
    { t: "2026-12-28T00:05:00Z", close: 50020 },
  ];
  const off = { target: false, quiet: false, lens: false, cone: false };

  test("x domain is window open→close; pre-window points excluded", () => {
    const d = chartDomain({ ...base, points, show: off })!;
    expect(d.t0).toBe(Date.parse(base.openTime));
    expect(d.t1).toBe(Date.parse(base.closeTime));
    expect(d.plotted).toHaveLength(2);
    expect(d.excluded).toBe(1);
    // Pre-window 49000 must not drag the y domain down.
    expect(d.lo).toBeGreaterThan(49900);
  });

  test("y domain includes overlays only when on, separately", () => {
    const none = chartDomain({ ...base, points, show: off })!;
    const targetOnly = chartDomain({ ...base, points, show: { ...off, target: true } })!;
    const quietOnly = chartDomain({ ...base, points, show: { ...off, quiet: true } })!;
    // Target (50000) is below both closes: extends lo, but not by the band.
    expect(targetOnly.lo).toBeLessThan(none.lo);
    expect(targetOnly.lo).toBeGreaterThan(quietOnly.lo);
    // Quiet band reaches 49900..50100: extends both ends past target-only.
    expect(quietOnly.lo).toBeLessThan(targetOnly.lo);
    expect(quietOnly.hi).toBeGreaterThan(targetOnly.hi);
    expect(none.hi).toBeLessThan(quietOnly.hi);
  });
});

describe("L9 export filename", () => {
  test("dated filename with exported range; no silent overwrite name", () => {
    const now = new Date("2026-12-28T12:00:00Z");
    expect(historyExportFilename("json", [
      { openTime: "2026-12-27T23:45:00Z" },
      { openTime: "2026-12-26T00:00:00Z" },
    ], now)).toBe("kronos-ledger-2026-12-28_2026-12-26-to-2026-12-27.json");
    expect(historyExportFilename("csv", [], now)).toBe("kronos-ledger-2026-12-28.csv");
  });

  test("download revocation is delayed, not synchronous", () => {
    const src = readFileSync(join(import.meta.dir, "..", "..", "client", "src", "history.ts"), "utf8");
    expect(src).toContain("setTimeout(() => URL.revokeObjectURL(url), 60_000)");
  });
});

describe("L4 restore CLI strict parsing", () => {
  test("--list is a flag and never consumes the next argument", () => {
    expect(parseRestoreArgs(["--list"])).toEqual({ kind: "list", dir: "." });
    expect(parseRestoreArgs(["--dir", "/backups", "--list"]))
      .toEqual({ kind: "list", dir: "/backups" });
    // Old form `--list /backups` must error, not silently list ".".
    expect(() => parseRestoreArgs(["--list", "/backups"])).toThrow();
  });

  test("--db/--dir require a value; missing value never defaults", () => {
    expect(() => parseRestoreArgs(["--db"])).toThrow("--db requires a value");
    expect(() => parseRestoreArgs(["--db", "--list"])).toThrow("--db requires a value");
    expect(() => parseRestoreArgs(["--dir"])).toThrow("--dir requires a value");
    expect(parseRestoreArgs(["--db", "/data/kronos.db", "/backups/b.db"]))
      .toEqual({ kind: "restore", dbPath: "/data/kronos.db", backupPath: "/backups/b.db" });
    expect(parseRestoreArgs(["/backups/b.db"]))
      .toEqual({ kind: "restore", dbPath: null, backupPath: "/backups/b.db" });
  });

  test("unknown args, extras, and no backup file error", () => {
    expect(() => parseRestoreArgs(["--bogus", "b.db"])).toThrow("Unknown argument");
    expect(() => parseRestoreArgs(["a.db", "b.db"])).toThrow("extra argument");
    expect(() => parseRestoreArgs([])).toThrow();
    expect(() => parseRestoreArgs(["--dir", "/backups", "b.db"])).toThrow("--dir only applies");
    expect(parseRestoreArgs(["--help"])).toEqual({ kind: "help" });
  });
});
