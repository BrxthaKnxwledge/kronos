import { describe, expect, test } from "bun:test";
import {
  auditRow, isOverGrace, isProofCaptured, proofSourceLabel, recordedCardOf, rowOverGraceMs,
  summarizeAudit, summarizeTiming, type AuditRowInput,
} from "../src/audit";

function baseRow(overrides: Partial<AuditRowInput> = {}): AuditRowInput {
  return {
    ticker: "KXBTC15M-TEST-00",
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
    lockedAt: "2026-12-28T00:05:00Z",
    spot: 50000,
    floorStrike: 49900,
    brainVersion: "extreme-v2",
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

function emptyRow(overrides: Partial<AuditRowInput> = {}): AuditRowInput {
  return baseRow({
    status: "missed",
    direction: null,
    probUp: null,
    probDir: null,
    flipRisk: null,
    askDir: null,
    edge: null,
    trade: false,
    stake: 0,
    contracts: null,
    fee: null,
    cost: null,
    entryCost: null,
    lockedAt: null,
    result: null,
    expirationValue: null,
    correct: null,
    pnl: null,
    gradedAt: null,
    settlementResultRaw: null,
    settlementValue: null,
    settlementStatus: null,
    settlementTs: null,
    ...overrides,
  });
}

describe("audit rows", () => {
  test("accepts a complete graded paper trade", () => {
    const row = baseRow();
    const audit = auditRow(row);
    expect(audit.ok).toBe(true);
    expect(audit.mismatches).toBe(0);
    expect(audit.cardMatchesRow).toBe(true);
    expect(audit.lockOk).toBe(true);
    expect(audit.settlementOk).toBe(true);
    expect(audit.proofCaptured).toBe(true);
    expect(audit.failures).toEqual([]);
    // No point-in-time receipt on this row: no failure, but unknown — the
    // row must never count as matched (M11).
    expect(audit.status).toBe("unknown");
    expect(audit.inputOk).toBeNull();
  });

  test("flags card failures such as a wrong edge and pending P&L", () => {
    const wrongEdge = auditRow(baseRow({ edge: 0.06 }));
    expect(wrongEdge.ok).toBe(false);
    expect(wrongEdge.cardMatchesRow).toBe(false);
    expect(wrongEdge.cardFailures).toContain("Edge does not equal confidence − ask");

    const pendingWithPnl = auditRow(emptyRow({
      status: "pending",
      direction: "UP",
      probUp: 60,
      probDir: 60,
      flipRisk: 40,
      askDir: 0.55,
      edge: 0.05,
      spot: 50000,
      brainVersion: "extreme-v2",
      pnl: 1,
    }));
    expect(pendingWithPnl.cardFailures).toContain("Pending window already has P&L");
    expect(pendingWithPnl.ok).toBe(false);
  });

  test("flags lock receipt mismatches", () => {
    const badCost = auditRow(baseRow({ entryCost: 4.54 }));
    expect(badCost.lockOk).toBe(false);
    expect(badCost.lockFailures).toContain("Entry cost does not equal contracts × ask + fee");
    expect(badCost.lockFailures).toContain("Ledger cost does not equal stored entry cost");

    const incomplete = auditRow(baseRow({ lockedAt: null }));
    expect(incomplete.lockFailures).toContain("Lock receipt is incomplete");
  });

  test("checks point-in-time input timestamps against the lock time", () => {
    const lockedAt = "2026-12-28T00:05:00.000Z";
    const validReceipt = {
      version: 1, lockedAt, ok: true, checked: 29, afterLock: [],
      latestTimestamp: "2026-12-28T00:04:59.500Z",
    };
    const valid = auditRow(baseRow({ lockedAt, pointInTime: validReceipt }));
    expect(valid.inputOk).toBe(true);
    expect(valid.ok).toBe(true);

    const late = auditRow(baseRow({
      lockedAt,
      pointInTime: {
        ...validReceipt, ok: false, afterLock: [9], latestTimestamp: "2026-12-28T00:05:00.500Z",
      },
    }));
    expect(late.inputOk).toBe(false);
    expect(late.inputFailures).toEqual(["Factor input is after the lock time (rank 9)"]);
    expect(late.failures).toContain("Inputs: Factor input is after the lock time (rank 9)");

    const grace = auditRow(baseRow({
      lockedAt: "2026-12-28T00:05:10.000Z",
      pointInTime: { ...validReceipt, checked: 1, lockedAt: "2026-12-28T00:05:10.000Z" },
      factorInputs: [{ rank: 2, timestamp: "2026-12-28T00:05:10.000Z", fingerprint: "abc" }],
    }));
    expect(grace.inputOk).toBe(true);

    const lateFactor = auditRow(baseRow({
      lockedAt, pointInTime: { ...validReceipt, checked: 1 },
      factorInputs: [{ rank: 2, timestamp: "2026-12-28T00:05:21.000Z", fingerprint: "abc" }],
    }));
    expect(lateFactor.inputOk).toBe(false);
    expect(lateFactor.inputFailures)
      .toContain("Factor input is after the lock time (rank 2)");

    // A late lock is checked against openTime + 5 minutes plus grace, not lockedAt.
    const lateLock = auditRow(baseRow({
      openTime: "2026-12-28T00:00:00Z",
      lockedAt: "2026-12-28T00:07:00Z",
      pointInTime: { ...validReceipt, lockedAt: "2026-12-28T00:07:00Z" },
      factorInputs: [{ rank: 2, timestamp: "2026-12-28T00:05:30.000Z", fingerprint: "abc" }],
    }));
    expect(lateLock.lockFailures).toEqual([]);
    expect(lateLock.inputOk).toBe(false);
    expect(lateLock.inputFailures)
      .toContain("Factor input is after the lock time (rank 2)");

    const summary = summarizeAudit([
      baseRow({ lockedAt, pointInTime: validReceipt }),
      baseRow({ ticker: "KXBTC15M-LATE-00", lockedAt, pointInTime: { ...validReceipt, ok: false, afterLock: [9] } }),
    ]);
    expect(summary.inputMismatches).toBe(1);
    expect(summary.failed).toEqual([{
      ticker: "KXBTC15M-LATE-00",
      group: "inputs",
      message: "Factor input is after the lock time (rank 9)",
    }]);
  });

  test("uses each row's stored grace so later grace changes do not re-audit old rows", () => {
    const lockedAt = "2026-12-28T00:05:20.000Z";
    const receipt = {
      version: 1, lockedAt, ok: true, checked: 1, afterLock: [],
      latestTimestamp: "2026-12-28T00:05:10.000Z",
    };
    const factorAt = (timestamp: string) => [{ rank: 2, timestamp, fingerprint: "abc" }];
    // Stored grace 5s: an input 10s after minute 5 is after this row's cutoff.
    const narrow = auditRow(baseRow({
      lockedAt, graceMs: 5_000, pointInTime: receipt,
      factorInputs: factorAt("2026-12-28T00:05:10.000Z"),
    }));
    expect(narrow.inputOk).toBe(false);
    expect(narrow.inputFailures).toContain("Factor input is after the lock time (rank 2)");

    // Stored grace 30s: an input 25s after minute 5 passes for this row, even
    // though the current default grace is 20s.
    const wideReceipt = { ...receipt, latestTimestamp: "2026-12-28T00:05:25.000Z" };
    const wide = auditRow(baseRow({
      lockedAt, graceMs: 30_000, pointInTime: wideReceipt,
      factorInputs: factorAt("2026-12-28T00:05:25.000Z"),
    }));
    expect(wide.inputOk).toBe(true);

    // Legacy rows without a stored grace keep the original fixed 20s grace.
    const legacy = auditRow(baseRow({
      lockedAt, pointInTime: wideReceipt,
      factorInputs: factorAt("2026-12-28T00:05:25.000Z"),
    }));
    expect(legacy.inputOk).toBe(false);
    expect(legacy.inputFailures).toContain("Factor input is after the lock time (rank 2)");
  });

  test("flags settlement proof, result, and P&L mismatches", () => {
    const wrongPnl = auditRow(baseRow({ pnl: 2 }));
    expect(wrongPnl.settlementOk).toBe(false);
    expect(wrongPnl.settlementFailures).toContain("P&L does not match the win/loss formula for its cohort");

    const wrongRaw = auditRow(baseRow({ settlementResultRaw: "no" }));
    expect(wrongRaw.settlementFailures).toContain("Raw Kalshi result does not match the recorded result");

    const wrongPayout = auditRow(baseRow({ settlementValue: 0 }));
    expect(wrongPayout.settlementFailures).toContain("Kalshi payout value does not match the result");

    const wrongTarget = auditRow(baseRow({ expirationValue: 49899 }));
    expect(wrongTarget.settlementFailures)
      .toContain("Expiration value and target do not give the recorded result");
  });

  test("detects captured and legacy settlement proof", () => {
    expect(isProofCaptured(baseRow())).toBe(true);
    expect(isProofCaptured(baseRow({
      settlementResultRaw: null,
      settlementValue: null,
      settlementStatus: null,
      settlementTs: null,
    }))).toBe(false);
    // One field alone is partial proof, never a complete raw snapshot (M11).
    expect(isProofCaptured(baseRow({
      settlementResultRaw: null,
      settlementValue: null,
      settlementStatus: "settled",
      settlementTs: null,
    }))).toBe(false);
    expect(isProofCaptured(baseRow({ status: "pending" }))).toBe(false);
    expect(proofSourceLabel(baseRow())).toContain("complete raw snapshot");
    expect(proofSourceLabel(baseRow({ settlementResultRaw: null }))).toContain("Partial settlement proof");
    expect(proofSourceLabel(baseRow({ settlementResultRaw: null }))).toContain("missing rawResult");
    expect(proofSourceLabel(baseRow({ status: "pending" }))).toBe("");
  });

  test("recordedCardOf fills the UP side from direction and confidence", () => {
    const down = recordedCardOf(baseRow({ direction: "DOWN", probDir: 70, probUp: undefined }));
    expect(down.locked).toBe(true);
    expect(down.probUp).toBe(30);
    expect(down.cost).toBe(4.53);
  });
});

describe("audit summary", () => {
  test("counts matched, mismatched, pending, graded, and missed rows", () => {
    const validPending = emptyRow({
      status: "pending",
      direction: "UP",
      probUp: 60,
      probDir: 60,
      flipRisk: 40,
      askDir: 0.55,
      edge: 0.05,
      spot: 50000,
      brainVersion: "extreme-v2",
    });
    const missed = emptyRow({ ticker: "KXBTC15M-MISSED-00" });
    const bad = baseRow({ ticker: "KXBTC15M-BAD-00", pnl: 2 });
    const summary = summarizeAudit([baseRow(), bad, validPending, missed]);

    expect(summary.total).toBe(4);
    expect(summary.checked).toBe(3);
    // No receipts on these rows: unknown, never matched (M11).
    expect(summary.matched).toBe(0);
    expect(summary.unknown).toBe(2);
    expect(summary.mismatches).toBe(1);
    expect(summary.allMatch).toBe(false);
    expect(summary.cardMismatches).toBe(0);
    expect(summary.lockMismatches).toBe(0);
    expect(summary.settlementMismatches).toBe(1);
    expect(summary.proofCaptured).toBe(2);
    expect(summary.proofLegacy).toBe(0);
    expect(summary.pending).toBe(1);
    expect(summary.graded).toBe(2);
    expect(summary.missed).toBe(1);
    expect(summary.failed).toEqual([{
      ticker: "KXBTC15M-BAD-00",
      group: "settlement",
      message: "P&L does not match the win/loss formula for its cohort",
    }]);
  });

  test("accepts a partial fill whose stake is its real entry cost", () => {
    // 4 contracts at 55c = $2.20 + 7c fee = $2.27; win payout $4.00 - $2.27 = $1.73.
    const partial = auditRow(baseRow({
      contracts: 4, askDir: 0.55, fee: 0.07, cost: 2.27, entryCost: 2.27, stake: 2.27, pnl: 1.73,
    }));
    expect(partial.ok).toBe(true);
    expect(partial.lockOk).toBe(true);
    expect(partial.settlementOk).toBe(true);

    const badStake = auditRow(baseRow({
      contracts: 4, askDir: 0.55, fee: 0.07, cost: 2.27, entryCost: 2.27, stake: 3, pnl: 1.73,
    }));
    expect(badStake.lockOk).toBe(false);
    expect(badStake.lockFailures).toContain("Entry cost or stake is outside the $5 rule");
  });

  test("treats void rows as excluded from record checks", () => {
    const voidRow = emptyRow({
      ticker: "KXBTC15M-VOID-00",
      status: "void",
      direction: "UP",
      probUp: 60,
      probDir: 60,
      flipRisk: 40,
      askDir: 0.55,
      edge: 0.05,
      spot: 50000,
      brainVersion: "kronos29",
    });
    const audit = auditRow(voidRow);
    expect(audit.cardApplicable).toBe(false);
    expect(audit.cardMatchesRow).toBeNull();
    expect(audit.ok).toBe(true);
    expect(audit.failures).toEqual([]);
    const summary = summarizeAudit([voidRow, baseRow()]);
    expect(summary.void).toBe(1);
    expect(summary.checked).toBe(1);
    // baseRow has no input receipt: unknown, not matched (M11).
    expect(summary.matched).toBe(0);
    expect(summary.unknown).toBe(1);
    expect(summary.allMatch).toBe(false);
  });

  test("marks missed rows and legacy graded rows correctly", () => {
    const missed = auditRow(emptyRow());
    expect(missed.cardApplicable).toBe(false);
    expect(missed.cardMatchesRow).toBeNull();
    expect(missed.lockOk).toBeNull();
    expect(missed.settlementOk).toBeNull();
    expect(missed.ok).toBe(true);

    const summary = summarizeAudit([baseRow({
      settlementResultRaw: null,
      settlementValue: null,
      settlementStatus: null,
      settlementTs: null,
    })]);
    expect(summary.proofCaptured).toBe(0);
    expect(summary.proofPartial).toBe(0);
    expect(summary.proofLegacy).toBe(1);
    // Legacy row without a receipt is unknown — allMatch must not claim it.
    expect(summary.unknown).toBe(1);
    expect(summary.allMatch).toBe(false);
  });
});

describe("lock timing summary", () => {
  test("counts over-grace rows with stored and legacy grace", () => {
    const rows = [
      baseRow({ fetchMs: 1_000, lockDelayMs: 25_000, graceMs: 20_000 }),
      baseRow({ ticker: "KXBTC15M-WIDE-00", fetchMs: 3_000, lockDelayMs: 25_000, graceMs: 30_000 }),
      baseRow({ ticker: "KXBTC15M-LEGACY-00", fetchMs: 2_000, lockDelayMs: 21_000, graceMs: null }),
      baseRow({ ticker: "KXBTC15M-MISSED-00", fetchMs: null, lockDelayMs: null, graceMs: null }),
    ];
    expect(rowOverGraceMs(rows[0]!)).toBe(5_000);
    expect(isOverGrace(rows[0]!)).toBe(true);
    expect(rowOverGraceMs(rows[1]!)).toBe(-5_000);
    expect(isOverGrace(rows[1]!)).toBe(false);
    expect(isOverGrace(rows[2]!)).toBe(true);
    expect(rowOverGraceMs(rows[3]!)).toBeNull();
    expect(isOverGrace(rows[3]!)).toBe(false);
    expect(summarizeTiming(rows)).toEqual({
      timed: 3,
      withinGrace: 1,
      overGrace: 2,
      fetchAvgMs: 2_000,
      fetchMaxMs: 3_000,
      lockDelayAvgMs: 23_667,
      lockDelayMaxMs: 25_000,
      maxOverGraceMs: 5_000,
    });
  });

  test("returns zero counts and null values when no row has lock timing", () => {
    expect(summarizeTiming([
      baseRow({ fetchMs: null, lockDelayMs: null, graceMs: null }),
    ])).toEqual({
      timed: 0,
      withinGrace: 0,
      overGrace: 0,
      fetchAvgMs: null,
      fetchMaxMs: null,
      lockDelayAvgMs: null,
      lockDelayMaxMs: null,
      maxOverGraceMs: null,
    });
  });
});
