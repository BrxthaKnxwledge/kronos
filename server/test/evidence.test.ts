import { describe, expect, test } from "bun:test";
import {
  buildCalibration, buildEdgeConfidence, buildEvidence, buildFactorScoreboard, buildHeadToHead, wilsonInterval,
  CALIBRATION_MIN_SAMPLE, EDGE_MIN_SAMPLE, type EvidenceRow, type RadarEvidenceRow,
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
    brainCappedProbUp: 60,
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
      radarRow({ ticker: "NO-BRAIN", brainUncappedProbUp: null, brainCappedProbUp: null }),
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
      gradedRow({ ticker: "E-1", factorsJson: JSON.stringify([factorRow(1, 0.5, 2.0, "Momentum")]), spot: 50010, floorStrike: 50000 }),
      gradedRow({ ticker: "E-2", result: "DOWN", correct: false, factorsJson: JSON.stringify([factorRow(1, -0.2, 1.0, "Momentum")]), spot: 49990, floorStrike: 50000 }),
      gradedRow({ ticker: "E-EXTREME", brainVersion: "extreme-v2" }),
    ];
    const radar: RadarEvidenceRow[] = [
      radarRow({ ticker: "E-1", marketMidUp: 60 }),
      radarRow({ ticker: "E-2", result: "DOWN", marketMidUp: 40 }),
    ];
    const evidence = buildEvidence(rows, radar);
    expect(evidence.totalGraded).toBe(2);
    expect(evidence.excludedRetired).toBe(1);
    expect(evidence.calibrationMinSample).toBe(20);
    expect(evidence.highWeightPct).toBe(2);
    expect(evidence.headToHead.n).toBe(2);
    expect(evidence.edgeConfidence.n).toBe(2);
    expect(evidence.edgeConfidence.baselines.map((b) => b.key))
      .toEqual(["market", "always_up", "coin_flip", "momentum"]);
    expect(evidence.factors).toHaveLength(1);
    expect(evidence.note).toContain("Wilson");
    expect(evidence.note).toContain("excluded");
  });
});

describe("edge confidence against simple baselines", () => {
  test("pairs all four baselines on identical windows and computes accuracy, range, and N", () => {
    const specs = [
      { direction: "UP", result: "UP", marketMidUp: 60, spot: 50010 },
      { direction: "DOWN", result: "DOWN", marketMidUp: 40, spot: 49990 },
      { direction: "UP", result: "DOWN", marketMidUp: 40, spot: 49995 },
      { direction: "DOWN", result: "UP", marketMidUp: 55, spot: 50005 },
      { direction: "UP", result: "UP", marketMidUp: 45, spot: 49995 },
    ] as const;
    const rows = specs.map((s, i) => gradedRow({
      ticker: `EDGE-${i}`, direction: s.direction, result: s.result,
      correct: s.direction === s.result, spot: s.spot, floorStrike: 50000,
    }));
    const radar = specs.map((s, i) => radarRow({
      ticker: `EDGE-${i}`, result: s.result, marketMidUp: s.marketMidUp,
    }));
    const edge = buildEdgeConfidence(rows, radar);
    expect(edge.n).toBe(5);
    expect(edge.kronosAccuracyPct).toBe(60);
    expect(edge.minSample).toBe(EDGE_MIN_SAMPLE);
    expect(edge.powerPct).toBe(80);
    expect(edge.baselines.map((b) => b.key)).toEqual(["market", "always_up", "coin_flip", "momentum"]);
    const byKey = Object.fromEntries(edge.baselines.map((b) => [b.key, b]));

    expect(byKey.market!).toMatchObject({
      n: 5, accuracyPct: 80, gapPct: -20, ciLowPct: -93.34, ciHighPct: 53.34,
      requiredN: null, verdict: "low n",
    });
    expect(byKey.always_up!).toMatchObject({
      accuracyPct: 60, gapPct: 0, ciLowPct: -61.98, ciHighPct: 61.98,
      requiredN: null, verdict: "low n",
    });
    expect(byKey.coin_flip!).toMatchObject({
      accuracyPct: 50, gapPct: 10, requiredN: 189, verdict: "low n",
    });
    expect(byKey.coin_flip!.ciLowPct!).toBeCloseTo(-26.9, 1);
    expect(byKey.coin_flip!.ciHighPct!).toBeCloseTo(38.2, 1);
    expect(byKey.momentum!).toMatchObject({
      accuracyPct: 80, gapPct: -20, ciLowPct: -93.34, ciHighPct: 53.34,
      requiredN: null, verdict: "low n",
    });
    expect(edge.note).toContain("80% power");
  });

  test("shows ahead, unclear, and required N with 25 paired windows; skips unusable rows", () => {
    const rows: EvidenceRow[] = [];
    const radar: RadarEvidenceRow[] = [];
    const add = (i: number, direction: "UP" | "DOWN", result: "UP" | "DOWN", marketMidUp: number, spot = 49990) => {
      const ticker = `EDGE25-${i}`;
      rows.push(gradedRow({
        ticker, direction, result, correct: direction === result, spot, floorStrike: 50000,
      }));
      radar.push(radarRow({ ticker, result, marketMidUp }));
    };
    // 10: Kronos hit, market favorite and momentum miss. 10: all three hit.
    // 5: Kronos misses, market favorite and momentum hit.
    for (let i = 0; i < 10; i++) add(i, "UP", "UP", 40);
    for (let i = 10; i < 20; i++) add(i, "DOWN", "DOWN", 40);
    for (let i = 20; i < 25; i++) add(i, "UP", "DOWN", 40);

    const excluded: Array<{ row: Partial<EvidenceRow>; radar?: Partial<RadarEvidenceRow> }> = [
      { row: { ticker: "EX-EXTREME", brainVersion: "extreme-v2" }, radar: { ticker: "EX-EXTREME", marketMidUp: 60 } },
      { row: { ticker: "EX-PENDING", status: "pending" }, radar: { ticker: "EX-PENDING", marketMidUp: 60 } },
      { row: { ticker: "EX-LATE" }, radar: { ticker: "EX-LATE", loggedMinute: 7, marketMidUp: 60 } },
      { row: { ticker: "EX-TIE" }, radar: { ticker: "EX-TIE", marketMidUp: 50 } },
      { row: { ticker: "EX-FLAT", spot: 50000 } },
      { row: { ticker: "EX-NOSPOT", spot: null }, radar: { ticker: "EX-NOSPOT", marketMidUp: 60 } },
      { row: { ticker: "EX-NOSTRIKE", floorStrike: null }, radar: { ticker: "EX-NOSTRIKE", marketMidUp: 60 } },
      { row: { ticker: "EX-NORADAR" } },
      { row: { ticker: "EX-NOMID" }, radar: { ticker: "EX-NOMID", marketMidUp: null } },
    ];
    for (const e of excluded) {
      rows.push(gradedRow({ spot: 50010, floorStrike: 50000, ...e.row } as Partial<EvidenceRow>));
      if (e.radar) radar.push(radarRow(e.radar));
    }

    const edge = buildEdgeConfidence(rows, radar);
    expect(edge.n).toBe(25);
    expect(edge.kronosAccuracyPct).toBe(80);
    const byKey = Object.fromEntries(edge.baselines.map((b) => [b.key, b]));

    expect(byKey.market!).toMatchObject({
      n: 25, accuracyPct: 60, gapPct: 20, ciLowPct: -9.94, ciHighPct: 49.94,
      requiredN: 115, verdict: "not clear yet",
    });
    expect(byKey.always_up!).toMatchObject({
      accuracyPct: 40, gapPct: 40, ciLowPct: 20.4, ciHighPct: 59.6,
      requiredN: 20, verdict: "ahead",
    });
    expect(byKey.coin_flip!).toMatchObject({
      accuracyPct: 50, gapPct: 30, requiredN: 20, verdict: "ahead",
    });
    expect(byKey.coin_flip!.ciLowPct!).toBeGreaterThan(0);
    expect(byKey.coin_flip!.ciHighPct!).toBeLessThan(50);
    expect(byKey.momentum!).toMatchObject({
      accuracyPct: 60, gapPct: 20, ciLowPct: -9.94, ciHighPct: 49.94,
      requiredN: 115, verdict: "not clear yet",
    });
    expect(edge.note).toContain("50–50 market quotes");
  });

  test("reports behind when the range stays below zero", () => {
    const rows: EvidenceRow[] = [];
    const radar: RadarEvidenceRow[] = [];
    for (let i = 0; i < EDGE_MIN_SAMPLE; i++) {
      const ticker = `BEHIND-${i}`;
      rows.push(gradedRow({ ticker, direction: "UP", result: "DOWN", correct: false, spot: 49990, floorStrike: 50000 }));
      radar.push(radarRow({ ticker, result: "DOWN", marketMidUp: 40 }));
    }
    const edge = buildEdgeConfidence(rows, radar);
    expect(edge.n).toBe(EDGE_MIN_SAMPLE);
    expect(edge.kronosAccuracyPct).toBe(0);
    const byKey = Object.fromEntries(edge.baselines.map((b) => [b.key, b]));
    expect(byKey.market!).toMatchObject({
      accuracyPct: 100, gapPct: -100, ciLowPct: -100, ciHighPct: -100,
      requiredN: null, verdict: "behind",
    });
    expect(byKey.coin_flip!).toMatchObject({
      gapPct: -50, requiredN: null, verdict: "behind",
    });
    expect(byKey.coin_flip!.ciHighPct!).toBeLessThan(0);
  });
});
