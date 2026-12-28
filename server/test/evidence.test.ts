import { describe, expect, test } from "bun:test";
import {
  buildCalibration, buildEvidence, buildFactorScoreboard, buildHeadToHead, wilsonInterval,
  CALIBRATION_MIN_SAMPLE, type EvidenceRow, type RadarEvidenceRow,
} from "../src/evidence";

function gradedRow(overrides: Partial<EvidenceRow> = {}): EvidenceRow {
  return {
    ticker: "KXBTC15M-EV-00",
    status: "graded",
    direction: "UP",
    probDir: 65,
    correct: true,
    result: "UP",
    factorsJson: null,
    brainVersion: "kronos29",
    ...overrides,
  };
}

function radarRow(overrides: Partial<RadarEvidenceRow> = {}): RadarEvidenceRow {
  return {
    ticker: "KXBTC15M-EV-00",
    result: "UP",
    loggedMinute: 5,
    brainUncappedProbUp: 60,
    marketMidUp: 50,
    ...overrides,
  };
}

function factorRow(rank: number, score: number | null, weight: number, name = `Factor ${rank}`) {
  return { rank, name, baseWeight: weight, weight: score == null ? 0 : weight, score };
}

describe("calibration and uncertainty", () => {
  test("Wilson interval brackets the sample rate and handles empty samples", () => {
    expect(wilsonInterval(0, 0)).toBeNull();
    const [lo, hi] = wilsonInterval(80, 100)!;
    expect(lo).toBeGreaterThan(70);
    expect(lo).toBeLessThan(80);
    expect(hi).toBeGreaterThan(80);
    expect(hi).toBeLessThan(90);
    expect(wilsonInterval(0, 20)).toEqual([0, 16.11]);
  });

  test("groups graded calls into confidence bands and requires the minimum sample", () => {
    const rows: EvidenceRow[] = [];
    for (let i = 0; i < 25; i++) {
      rows.push(gradedRow({ ticker: `HI-${i}`, probDir: 65, correct: i < 20, result: i < 20 ? "UP" : "DOWN" }));
    }
    for (let i = 0; i < CALIBRATION_MIN_SAMPLE - 1; i++) {
      rows.push(gradedRow({ ticker: `LO-${i}`, probDir: 55, correct: i < 5, result: i < 5 ? "UP" : "DOWN" }));
    }
    // Excluded: retired Extreme v2, pending rows, and rows without a result.
    rows.push(gradedRow({ ticker: "EXTREME-1", probDir: 95, correct: true, brainVersion: "extreme-v2" }));
    rows.push(gradedRow({ ticker: "PENDING-1", status: "pending", probDir: 75, correct: null, result: null }));
    rows.push(gradedRow({ ticker: "NO-RESULT", probDir: 95, correct: null, result: null }));

    const { bands, totalEligible } = buildCalibration(rows);
    expect(totalEligible).toBe(44);
    expect(bands.map((b) => b.label)).toEqual(["50–60%", "60–70%", "70–80%", "80–90%", "90–100%"]);
    const low = bands[0]!;
    expect(low.n).toBe(19);
    expect(low.enoughData).toBe(false);
    expect(low.predictedPct).toBe(55);
    expect(low.actualPct).toBeCloseTo(26.3, 1);
    expect(low.ciLowPct).not.toBeNull();
    expect(low.ciHighPct).not.toBeNull();
    const mid = bands[1]!;
    expect(mid.n).toBe(25);
    expect(mid.enoughData).toBe(true);
    expect(mid.predictedPct).toBe(65);
    expect(mid.actualPct).toBe(80);
    expect(mid.ciLowPct!).toBeLessThan(80);
    expect(mid.ciHighPct!).toBeGreaterThan(80);
    const empty = bands[2]!;
    expect(empty.n).toBe(0);
    expect(empty.predictedPct).toBeNull();
    expect(empty.ciLowPct).toBeNull();
    expect(empty.enoughData).toBe(false);
  });
});

describe("brain vs market head to head", () => {
  test("uses paired minute-5 windows and applies 100/200 checkpoints", () => {
    const rows = (n: number, prefix = "R") => Array.from({ length: n }, (_, i) =>
      radarRow({ ticker: `${prefix}-${i}` }));
    const small = buildHeadToHead(rows(99));
    expect(small.n).toBe(99);
    expect(small.checkpoint).toBe("not enough data");
    expect(small.brainBrier).toBe(0.16);
    expect(small.marketBrier).toBe(0.25);
    expect(small.brainMinusMarket).toBe(-0.09);

    const interim = buildHeadToHead(rows(100));
    expect(interim.n).toBe(100);
    expect(interim.checkpoint).toBe("interim");
    expect(buildHeadToHead(rows(200)).checkpoint).toBe("primary");

    const filtered = buildHeadToHead([
      ...rows(100),
      radarRow({ ticker: "LATE-1", loggedMinute: 7 }),
      radarRow({ ticker: "NO-MARKET", marketMidUp: null }),
      radarRow({ ticker: "NO-BRAIN", brainUncappedProbUp: null }),
      radarRow({ ticker: "EXTREME-1" }),
    ], new Set(["EXTREME-1"]));
    expect(filtered.n).toBe(100);
    expect(filtered.checkpoint).toBe("interim");
  });
});

describe("factor scoreboard", () => {
  test("reads stored factors_json, handles missing factors, and flags high weight", () => {
    const rows: EvidenceRow[] = [
      gradedRow({
        ticker: "F-1", result: "UP",
        factorsJson: JSON.stringify([
          factorRow(1, 0.5, 3.0, "Momentum"),
          factorRow(2, -0.2, 1.0, "Book pressure"),
          factorRow(3, null, 0, "Missing feed"),
        ]),
      }),
      gradedRow({
        ticker: "F-2", result: "DOWN", correct: false, probDir: 65,
        factorsJson: JSON.stringify([
          factorRow(1, -0.5, 3.0, "Momentum"),
          factorRow(2, -0.2, 1.0, "Book pressure"),
          factorRow(3, null, 0, "Missing feed"),
        ]),
      }),
      gradedRow({
        ticker: "F-EXTREME", result: "UP", brainVersion: "extreme-v2",
        factorsJson: JSON.stringify([factorRow(1, 1.0, 9.0, "Momentum")]),
      }),
      gradedRow({ ticker: "F-PENDING", status: "pending", result: null, factorsJson: JSON.stringify([factorRow(1, 1, 9)]) }),
    ];

    const board = buildFactorScoreboard(rows);
    expect(board.totalGraded).toBe(2);
    expect(board.factors.map((f) => f.rank)).toEqual([1, 2, 3]);

    const momentum = board.factors[0]!;
    expect(momentum.name).toBe("Momentum");
    expect(momentum.gradedN).toBe(2);
    expect(momentum.availableN).toBe(2);
    expect(momentum.availabilityPct).toBe(100);
    expect(momentum.avgWeightPct).toBe(3);
    expect(momentum.decidedN).toBe(2);
    expect(momentum.hits).toBe(2);
    expect(momentum.hitRatePct).toBe(100);
    expect(momentum.brier).toBe(0.063);
    expect(momentum.highWeightN).toBe(2);
    expect(momentum.highWeightHitRatePct).toBe(100);
    expect(momentum.highWeightBrier).toBe(0.063);

    const pressure = board.factors[1]!;
    expect(pressure.decidedN).toBe(2);
    expect(pressure.hits).toBe(1);
    expect(pressure.hitRatePct).toBe(50);
    expect(pressure.brier).toBe(0.26);
    expect(pressure.highWeightN).toBe(0);
    expect(pressure.highWeightHitRatePct).toBeNull();

    const missing = board.factors[2]!;
    expect(missing.availableN).toBe(0);
    expect(missing.availabilityPct).toBe(0);
    expect(missing.avgWeightPct).toBeNull();
    expect(missing.hitRatePct).toBeNull();
    expect(missing.brier).toBeNull();
  });

  test("buildEvidence carries totals, retired rows, thresholds, and notes", () => {
    const rows: EvidenceRow[] = [
      gradedRow({ ticker: "E-1", factorsJson: JSON.stringify([factorRow(1, 0.5, 2.0, "Momentum")]) }),
      gradedRow({ ticker: "E-2", result: "DOWN", correct: false, factorsJson: JSON.stringify([factorRow(1, -0.2, 1.0, "Momentum")]) }),
      gradedRow({ ticker: "E-EXTREME", brainVersion: "extreme-v2" }),
    ];
    const radar: RadarEvidenceRow[] = [radarRow({ ticker: "E-1" }), radarRow({ ticker: "E-2", result: "DOWN" })];
    const evidence = buildEvidence(rows, radar);
    expect(evidence.totalGraded).toBe(2);
    expect(evidence.excludedRetired).toBe(1);
    expect(evidence.calibrationMinSample).toBe(20);
    expect(evidence.highWeightPct).toBe(2);
    expect(evidence.headToHead.n).toBe(2);
    expect(evidence.factors).toHaveLength(1);
    expect(evidence.note).toContain("Wilson");
    expect(evidence.note).toContain("excluded");
  });
});
