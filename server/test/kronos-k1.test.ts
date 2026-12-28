import { describe, expect, test } from "bun:test";
import { buildFactorInputReceipt, parsePointInTimeReceipt } from "../src/point-in-time";
import { parseSettlement } from "../src/settlement";
import { headlineRecord, isOnTimeCall } from "../src/record";
import { buildCalibration } from "../src/evidence";
import { cacheCrossedMinute5 } from "../src/actions";

describe("C1 per-leg completion + source timestamps", () => {
  test("fetch landing after cutoff fails even if it started before", () => {
    const cutoff = Date.parse("2026-12-28T00:05:20.000Z");
    // Leg started 00:05:00, completed 00:05:25, source data at 00:05:10.
    const receipt = buildFactorInputReceipt([
      { rank: 1, receivedAt: cutoff + 5_000, sourceAt: cutoff - 10_000, data: { spot: 1 } },
      { rank: 2, receivedAt: cutoff - 60_000, sourceAt: cutoff + 1_000, data: { spot: 2 } },
      { rank: 3, receivedAt: cutoff - 120_000, sourceAt: cutoff - 180_000, data: { spot: 3 } },
    ], cutoff + 5_000, cutoff);
    expect(receipt.ok).toBe(false);
    expect(receipt.afterLock).toEqual([1, 2]);
    expect(receipt.factors[2]!.receivedAt).toBe(new Date(cutoff - 120_000).toISOString());
    expect(receipt.latestReceivedAt).toBe(new Date(cutoff + 5_000).toISOString());
    expect(receipt.latestSourceAt).toBe(new Date(cutoff + 1_000).toISOString());
  });
  test("v1 receipts still parse with null received/source", () => {
    const v1 = JSON.stringify({
      version: 1, lockedAt: "2026-12-28T00:05:00.000Z", ok: true, checked: 1,
      afterLock: [], latestTimestamp: "2026-12-28T00:05:00.000Z",
      factors: [{ rank: 1, timestamp: "2026-12-28T00:05:00.000Z", fingerprint: "a".repeat(64) }],
    });
    const parsed = parsePointInTimeReceipt(v1);
    expect(parsed?.factors[0]?.receivedAt).toBeNull();
    expect(parsed?.latestReceivedAt).toBeNull();
  });
});

describe("H2 cache cannot become minute-5 lock", () => {
  test("pre-minute-5 fetch crossing the lock point is rejected", () => {
    const open = Date.parse("2026-12-28T00:00:00.000Z");
    expect(cacheCrossedMinute5(open + 4 * 60_000 + 57_000, open, open + 5 * 60_000 + 4_000)).toBe(true);
    expect(cacheCrossedMinute5(open + 5 * 60_000 + 1_000, open, open + 5 * 60_000 + 4_000)).toBe(false);
    expect(cacheCrossedMinute5(open + 4 * 60_000, open, open + 4 * 60_000 + 30_000)).toBe(false);
  });
});

describe("C2 headline on-time only, late separate stratum", () => {
  const row = (over: Record<string, unknown>) => ({
    status: "graded", correct: 1, trade: 0, pnl: null, probUp: 60,
    result: "UP", recordMinute: 5, late: 0, ...over,
  }) as never;
  test("late wins do not inflate headline record or Brier", () => {
    const { onTime, late } = headlineRecord([
      row({ correct: 1 }), row({ correct: 0, result: "DOWN" }),
      row({ correct: 1, recordMinute: 14.5, late: 1 }),
      row({ correct: 1, recordMinute: 14.7, late: 1 }),
    ]);
    expect(onTime.right).toBe(1);
    expect(onTime.wrong).toBe(1);
    expect(late.right).toBe(2);
    expect(late.label).toContain("separate stratum");
    expect(isOnTimeCall({ recordMinute: null, late: 1 })).toBe(false);
    expect(isOnTimeCall({ enteredMinute: 6.5 })).toBe(true);
  });
  test("calibration excludes late rows", () => {
    const base = {
      ticker: "T", status: "graded", direction: "UP", probDir: 65,
      correct: true, result: "UP", factorsJson: null, brainVersion: "kronos29",
    };
    const { totalEligible } = buildCalibration([
      { ...base, ticker: "A", recordMinute: 5 },
      { ...base, ticker: "B", recordMinute: 14 },
    ]);
    expect(totalEligible).toBe(1);
  });
});

describe("H6 settlement grading guards", () => {
  const exp = { ticker: "KXBTC15M-X", floorStrike: 50000 };
  test("determined with no result stays pending, never void", () => {
    expect(parseSettlement(
      { ticker: exp.ticker, status: "determined", result: "", expiration_value: "50010", floor_strike: 50000 }, exp,
    ).kind).toBe("pending");
    expect(parseSettlement(
      { ticker: exp.ticker, status: "settled", result: "", expiration_value: "" }, exp,
    ).kind).toBe("pending");
  });
  test("expiration value alone never grades; status must be final", () => {
    expect(parseSettlement(
      { ticker: exp.ticker, status: "active", result: "yes", expiration_value: "50010" }, exp,
    ).kind).toBe("pending");
  });
  test("ticker/strike mismatch never grades", () => {
    expect(parseSettlement(
      { ticker: "OTHER", status: "settled", result: "yes" }, exp,
    ).kind).toBe("pending");
    expect(parseSettlement(
      { ticker: exp.ticker, status: "settled", result: "yes", floor_strike: 51000 }, exp,
    ).kind).toBe("pending");
  });
  test("settled with result grades; explicit void is terminal", () => {
    expect(parseSettlement(
      { ticker: exp.ticker, status: "finalized", result: "no", expiration_value: "49990", floor_strike: 50000 }, exp,
    )).toMatchObject({ kind: "graded", result: "DOWN" });
    expect(parseSettlement(
      { ticker: exp.ticker, status: "cancelled", result: "" }, exp,
    ).kind).toBe("void");
  });
});
