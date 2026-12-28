import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  BRAIN_ERA, HEADLINE_BRIER_LABEL, LIFETIME_SCOPE_LABEL, PAIRED_BRIER_LABEL,
  brierOf, coinbaseTakerSide, directionFromExact, hmmPosterior,
  lockedAvgFromPrints, nextQuietCounter, roundHalfUp1, rssToneCorrected,
  settlementShadowProb, signedFlowImbalance, validateQuietCounterState,
} from "../src/methodology-a";
import { kalshiFeeCents, planPaperFill } from "../src/paper";
import { buildHeadToHead, type RadarEvidenceRow } from "../src/evidence";

// Methodology A batch (2026-12-28): M5/M8/M9/M10/M18/L1/L2. Each test
// names the audit item it pins. History is never rewritten; cohorts are
// prospective and labeled.

describe("M5 lifetime aggregates, one Brier labeled", () => {
  test("labels name lifetime scope and the single capped definition", () => {
    expect(LIFETIME_SCOPE_LABEL).toContain("Lifetime");
    expect(LIFETIME_SCOPE_LABEL).toContain("no rolloff");
    expect(HEADLINE_BRIER_LABEL).toContain("displayed (Quiet-capped) probUp");
    expect(PAIRED_BRIER_LABEL).toContain("displayed (Quiet-capped) probUp");
    expect(BRAIN_ERA).toBe("kronos29-mA-2026-12-28");
  });

  test("aggregate reads carry no rolling caps (2000/4000 rolloff removed)", () => {
    const src = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");
    expect(src).not.toContain(".limit(2000)");
    expect(src).not.toContain(".limit(4000)");
    expect(src).toContain("lifetime aggregates, NO rolling cap");
  });

  test("head-to-head brain Brier uses capped probUp, not uncapped", () => {
    const row = (over: Partial<RadarEvidenceRow>): RadarEvidenceRow => ({
      ticker: "T", result: "UP", loggedMinute: 5,
      brainUncappedProbUp: 90, brainCappedProbUp: 58, marketMidUp: 50, ...over,
    });
    const h = buildHeadToHead([row({}), row({ ticker: "T2", result: "DOWN" })]);
    // Capped 58: ((0.58-1)^2 + 0.58^2)/2 = 0.2564. Uncapped 90 would be 0.41.
    expect(h.brainBrier).toBeCloseTo(0.256, 3);
    expect(h.n).toBe(2);
    // Rows without the capped comparator never enter the paired set.
    const none = buildHeadToHead([row({ brainCappedProbUp: null })]);
    expect(none.n).toBe(0);
    expect(none.brainBrier).toBeNull();
  });

  test("brierOf is exact on paired rows", () => {
    const { brier, n } = brierOf([
      { probUp: 60, result: "UP" }, { probUp: 60, result: "DOWN" },
      { probUp: null, result: "UP" }, { probUp: 60, result: null },
    ]);
    expect(n).toBe(2);
    expect(brier).toBeCloseTo((0.16 + 0.36) / 2, 6);
  });
});

describe("M8 HMM underflow -> null chop, fail-closed", () => {
  test("normal returns produce a posterior that sums to 1", () => {
    const rets = Array.from({ length: 90 }, (_, i) => (i % 2 ? 1 : -1) * 0.0004);
    const h = hmmPosterior(rets, 0.0006);
    expect(h.ok).toBe(true);
    if (h.ok) {
      expect(h.pDown + h.pChop + h.pUp).toBeCloseTo(1, 9);
      expect(h.chopPct).toBeGreaterThanOrEqual(0);
      expect(h.chopPct).toBeLessThanOrEqual(100);
    }
  });

  test("a jump return underflows every state: unknown, never chop=0", () => {
    // 2% one-minute jump vs floored sigma 0.02%: ~100 sigma. Every Gaussian
    // likelihood underflows to 0 — the old code read this as chop 0%.
    const rets = [...Array.from({ length: 89 }, () => 0.0001), 0.02];
    const h = hmmPosterior(rets, 0.0002);
    expect(h.ok).toBe(false);
    if (!h.ok) expect(h.reason).toBe("underflow");
  });

  test("insufficient/non-finite inputs are labeled, not zeroed", () => {
    expect(hmmPosterior([0.001, -0.001], 0.0006)).toEqual({ ok: false, reason: "insufficient" });
    const bad = hmmPosterior(Array.from({ length: 30 }, () => Number.NaN), 0.0006);
    expect(bad.ok).toBe(false);
  });
});

describe("M9 settlement-shaped shadow (weight 0)", () => {
  const base = { spot: 100_000, target: 100_000, sigma1m: 0.0006, minsLeft: 10 };
  test("minute-5 baseline stratum, near 50 at the strike", () => {
    const s = settlementShadowProb({ ...base, lockedSecs: 0, lockedAvgEst: null, lockedCoverage: null });
    expect(s).not.toBeNull();
    expect(s!.stratum).toBe("minute-5 baseline");
    expect(s!.pUp).toBeGreaterThan(0.49);
    expect(s!.pUp).toBeLessThan(0.51);
  });

  test("locked prints move the final-minute forecast average", () => {
    // 45s locked at +$200 over strike, spot back at strike, 15s left:
    // forecast avg is pulled up by the locked weight (45/60).
    const s = settlementShadowProb({
      spot: 100_000, target: 100_000, sigma1m: 0.0006,
      minsLeft: 0.25,
      lockedSecs: 45, lockedAvgEst: 100_200, lockedCoverage: 1,
    });
    expect(s).not.toBeNull();
    expect(s!.stratum).toBe("15-5s");
    expect(s!.forecastAvg).toBeCloseTo(100_150, 6);
    expect(s!.pUp).toBeGreaterThan(0.9);
    // Same instant with locked average below strike flips the read.
    const down = settlementShadowProb({
      spot: 100_000, target: 100_000, sigma1m: 0.0006,
      minsLeft: 0.25,
      lockedSecs: 45, lockedAvgEst: 99_800, lockedCoverage: 1,
    });
    expect(down!.pUp).toBeLessThan(0.1);
  });

  test("low locked coverage or <5s left: unavailable, never invented", () => {
    expect(settlementShadowProb({
      spot: 100_000, target: 100_000, sigma1m: 0.0006, minsLeft: 0.5,
      lockedSecs: 30, lockedAvgEst: 100_100, lockedCoverage: 0.4,
    })).toBeNull();
    // <5s is an excluded stratum (never logged), labeled as such.
    expect(settlementShadowProb({
      spot: 100_000, target: 100_000, sigma1m: 0.0006, minsLeft: 0.05,
      lockedSecs: 57, lockedAvgEst: 100_100, lockedCoverage: 1,
    })!.stratum).toBe("<5s excluded");
  });

  test("lockedAvgFromPrints averages last print per elapsed second", () => {
    const start = 1_000_000;
    const prints = [
      { time: start + 100, price: 100 }, { time: start + 900, price: 102 },
      { time: start + 1_100, price: 104 },
      { time: start - 5_000, price: 50 }, // before final minute: ignored
    ];
    const locked = lockedAvgFromPrints(prints, start, start + 2_000);
    expect(locked.lockedSecs).toBe(2);
    expect(locked.lockedAvgEst).toBeCloseTo(103, 9); // (102 + 104) / 2
    expect(locked.lockedCoverage).toBe(1);
    const sparse = lockedAvgFromPrints(prints.slice(0, 1), start, start + 10_000);
    expect(sparse.lockedCoverage).toBeCloseTo(0.1, 9);
  });
});

describe("M10 corrected-signs shadow (weight 0)", () => {
  test("Coinbase side is the maker side: taker is the opposite", () => {
    // Coinbase docs: side=buy means the maker buy was removed (down-tick),
    // so the taker sold. The brain reads it backwards; the shadow flips.
    expect(coinbaseTakerSide("buy")).toBe("sell");
    expect(coinbaseTakerSide("sell")).toBe("buy");
    expect(coinbaseTakerSide("unknown")).toBeNull();
  });

  test("signed flow imbalance flips with the corrected side", () => {
    const trades = [
      { side: "buy", size: 3 }, { side: "sell", size: 1 },
    ];
    // Brain reading (side = taker): (3-1)/4 = +0.5 buy pressure.
    expect(signedFlowImbalance(trades, (side) => side as "buy" | "sell").imbalance).toBeCloseTo(0.5, 9);
    // Corrected (Coinbase maker side): taker flow is -0.5.
    const corrected = signedFlowImbalance(trades, coinbaseTakerSide);
    expect(corrected.imbalance).toBeCloseTo(-0.5, 9);
    expect(corrected.buyPct).toBeCloseTo(0.25, 9);
    expect(signedFlowImbalance([], coinbaseTakerSide).imbalance).toBeNull();
  });

  test("RSS tone: word boundaries and no future headlines", () => {
    const now = 10_000_000_000;
    const items = [
      { title: "Bank expands custody", at: now - 60_000 },        // "ban" in bank: not bear
      { title: "Regulators ban leveraged tokens", at: now - 60_000 }, // real ban: bear
      { title: "Bitcoin rally accelerates", at: now - 60_000 },    // bull
      { title: "Bitcoin crash warning", at: now + 3_600_000 },     // future: excluded
    ];
    const tone = rssToneCorrected(items, now);
    expect(tone.count3h).toBe(3); // future headline excluded from the count
    // +1 rally, -1 ban, 0 bank (word boundary): net tone 0.
    expect(tone.tone).toBeCloseTo(0, 9);
  });
});

describe("M18 server Quiet counters, validated canonical", () => {
  test("validation rejects corrupt stored state", () => {
    expect(validateQuietCounterState({ ticker: "T", calls: 2, observing: 1, lastState: "calling" }))
      .toEqual({ ticker: "T", calls: 2, observing: 1, lastState: "calling" });
    for (const bad of [
      null, "x", { ticker: "T", calls: Number.NaN, observing: 0, lastState: null },
      { ticker: "T", calls: -1, observing: 0, lastState: null },
      { ticker: "T", calls: 1.5, observing: 0, lastState: null },
      { ticker: "T", calls: "3", observing: 0, lastState: null },
      { ticker: "", calls: 0, observing: 0, lastState: null },
      { ticker: "T", calls: 0, observing: 0, lastState: "sideways" },
    ]) expect(validateQuietCounterState(bad)).toBeNull();
  });

  test("transitions count once; same state does not recount", () => {
    let c = nextQuietCounter(null, "T", false);
    expect(c).toEqual({ ticker: "T", calls: 1, observing: 0, lastState: "calling" });
    c = nextQuietCounter(c, "T", false);
    expect(c.calls).toBe(1);
    c = nextQuietCounter(c, "T", true);
    expect(c).toEqual({ ticker: "T", calls: 1, observing: 1, lastState: "observing" });
    c = nextQuietCounter(c, "T", false);
    expect(c.calls).toBe(2);
  });

  test("invalid prior or new ticker restarts from zero", () => {
    const c = nextQuietCounter(
      validateQuietCounterState({ ticker: "T", calls: "junk", observing: 0, lastState: null }),
      "T", true);
    expect(c).toEqual({ ticker: "T", calls: 0, observing: 1, lastState: "observing" });
    const other = nextQuietCounter(
      { ticker: "OLD", calls: 9, observing: 9, lastState: "calling" }, "NEW", false);
    expect(other).toEqual({ ticker: "NEW", calls: 1, observing: 0, lastState: "calling" });
  });
});

describe("L1 exact-compare direction, half-up display", () => {
  test("49.96 displays 50.0 but records DOWN", () => {
    const d = directionFromExact(49.96);
    expect(d.direction).toBe("DOWN");
    expect(d.probUpDisplay).toBe(50.0);
    expect(d.probDirDisplay).toBe(50.0);
  });
  test("50.04 displays 50.0 and records UP; exact 50 is UP", () => {
    expect(directionFromExact(50.04).direction).toBe("UP");
    expect(directionFromExact(50.04).probUpDisplay).toBe(50.0);
    expect(directionFromExact(50).direction).toBe("UP");
  });
  test("half-up rounding, not banker's/float-truncated", () => {
    expect(roundHalfUp1(49.95)).toBe(50.0);
    expect(roundHalfUp1(50.05)).toBe(50.1);
    expect(roundHalfUp1(58.25)).toBe(58.3);
    expect(directionFromExact(49.95).direction).toBe("DOWN");
  });
});

describe("L2 integer contracts, fees up per level", () => {
  test("walked fill fees are per-level ceilings, not one VWAP fee", () => {
    // Two 1-contract levels at 50c: each level fee ceil(7*1*.5*.5)=2c,
    // total 4c. A single VWAP fee on 2 contracts would be ceil(3.5)=4c
    // here, so use levels where they differ: 1 @ 10c + 1 @ 90c.
    // Per level: ceil(7*.1*.9)=1c + ceil(7*.9*.1)=1c = 2c.
    // VWAP 50c on 2: ceil(7*2*.25)=4c. Per-level is the honest book cost.
    const plan = planPaperFill(0.10, [
      { price: 0.10, size: 1 }, { price: 0.90, size: 50 },
    ], 5, 99);
    expect(plan.trade).toBe(true);
    expect(Number.isInteger(plan.contracts)).toBe(true);
    // Largest gate-passing integer prefix inside $5 at prob 99.
    expect(plan.contracts!).toBeGreaterThan(2);
    // Fee equals the sum of per-level ceilings for the walked levels.
    const walked = plan.contracts!;
    const expectedFee = (kalshiFeeCents(1, 0.10) + kalshiFeeCents(walked - 1, 0.90)) / 100;
    expect(plan.fee).toBeCloseTo(expectedFee, 10);
    expect(plan.cost!).toBeLessThanOrEqual(5);
    expect(plan.gateVersion).toContain("L2-integer-per-level-fees");
  });

  test("fractional level sizes floor to whole contracts", () => {
    const plan = planPaperFill(0.55, [{ price: 0.55, size: 3.9 }], 5, 85);
    expect(plan.depthAtAsk).toBe(3);
    expect(plan.contracts).toBe(3);
    expect(plan.status).toBe("PARTIAL");
  });

  test("sub-one-contract depth is THIN, never a fractional fill", () => {
    const plan = planPaperFill(0.55, [{ price: 0.55, size: 0.5 }], 5, 85);
    expect(plan.status).toBe("THIN");
    expect(plan.trade).toBe(false);
    expect(plan.contracts).toBeNull();
  });
});
