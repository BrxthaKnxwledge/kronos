// Smoke harness (K-BUG-51 safe part): pure-function checks only —
// no DB, no feeds, no recording. Run: bun test server/test/kronos-smoke.test.ts
// Ported verbatim from the Space tests except import path and the
// B6.2/B6.3 migration test, adapted to this repo: the shadow tables
// arrive in migration 0022 (Space parity) instead of Space 0012-0017,
// and radar asks already exist from repo 0021.
import { describe, expect, test } from "bun:test";
import { __test } from "../src/actions";

describe("returns validation (K-BUG-19)", () => {
  const c = (t: number, close: number) => ({ t, open: close, high: close, low: close, close, vol: 1 });
  test("gap, duplicate, and partial candles excluded", () => {
    const series = [c(0, 100), c(60_000, 101), c(180_000, 102), c(180_000, 102), c(240_000, 103)];
    // pairs: 0->60k ok; 60k->180k gap; dup dt=0; 180k->240k ok but partial if asOf<300k
    expect(__test.returns(series, 300_000)).toHaveLength(2);
    expect(__test.returns(series, 299_999)).toHaveLength(1);
  });
});

describe("paper decision (K-BUG-30)", () => {
  test("integer contracts, exact stake incl. fee <= $5", () => {
    const d = __test.paperDecision(70, 0.5);
    expect(d.trade).toBe(true);
    expect(Number.isInteger(d.contracts)).toBe(true);
    expect((d.contracts ?? 0) * 0.5 + (d.fee ?? 0)).toBeCloseTo(d.stake, 2);
    expect(d.stake).toBeLessThanOrEqual(5);
  });
  test("gross-pass / net-fail is NO TRADE", () => {
    expect(__test.paperDecision(58.5, 0.54).trade).toBe(false);
  });
});

describe("market mid comparator (K-BUG-22)", () => {
  test("crossed quote rejected", () => {
    expect(__test.marketMidUp({ yes_bid_dollars: "0.56", yes_ask_dollars: "0.54" })).toBeNull();
    expect(__test.marketMidUp({ yes_bid_dollars: "0.52", yes_ask_dollars: "0.54" })).toBe(53);
  });
});

describe("current market (K-BUG-02)", () => {
  test("expired/future never current", () => {
    const now = Date.UTC(2026, 11, 27, 17, 5);
    const m = { ticker: "KXBTC15M-X", floor_strike: 97000,
      open_time: new Date(now - 300_000).toISOString(), close_time: new Date(now + 600_000).toISOString() };
    expect(__test.isCurrentMarket(m, now)).toBe(true);
    expect(__test.isCurrentMarket(m, now + 900_000)).toBe(false);
  });
});

describe("missed reconciliation market validation (Batch 1)", () => {
  const open = Date.UTC(2026, 11, 27, 17, 0);
  const m = { ticker: "KXBTC15M-26DEC271200-00", series_ticker: "KXBTC15M",
    floor_strike: 97000, open_time: new Date(open).toISOString(),
    close_time: new Date(open + 900_000).toISOString() };
  test("observed settled market accepted with Kalshi fields verbatim", () => {
    expect(__test.observedMarket(m)).toEqual({
      ticker: m.ticker, openMs: open, closeMs: open + 900_000, floorStrike: 97000,
    });
  });
  test("invented/malformed markets rejected, never a missed row", () => {
    expect(__test.observedMarket(null)).toBeNull();
    expect(__test.observedMarket({ ...m, ticker: "KXETH15M-X" })).toBeNull();
    expect(__test.observedMarket({ ...m, floor_strike: 0 })).toBeNull();
    expect(__test.observedMarket({ ...m, floor_strike: "abc" })).toBeNull();
    expect(__test.observedMarket({ ...m, close_time: new Date(open + 3600_000).toISOString() })).toBeNull();
    expect(__test.observedMarket({ ...m, close_time: m.open_time })).toBeNull();
  });
});

describe("shadow aggregate versions (NEW-02 Batch 1)", () => {
  test("current definition versions are the tagged row versions", () => {
    expect(__test.QUIET_SHADOW_VERSION).toBe("quiet-shadow-v3");
    expect(__test.RADAR_SHADOW_VERSION).toBe("radar-shadow-v3");
    expect(__test.COVERAGE_SHADOW_VERSION).toBe("coverage-scaled-v2");
  });
});

describe("edge net basis (EDGE NET tile fix 2026-12-27)", () => {
  const quiet = { active: true, cap: 58, reasons: ["Trigger: test"] } as unknown as Parameters<typeof __test.paperDecision>[2];
  test("quiet edge is fee-adjusted on the capped basis, never gross", () => {
    const d = __test.paperDecision(58, 0.54, quiet);
    // Gross capped edge would be 4.00pts; net of fee/contract
    // (8 contracts, $0.14 fee) it is 2.25pts.
    expect(d.edgeBasis).toBe("capped");
    expect(d.edge).toBeCloseTo(0.0225, 10);
    expect(d.trade).toBe(false);
    expect(d.reason).toContain("Net edge 2.25pts after fee on capped 58.0 basis");
  });
  test("non-quiet edge is fee-adjusted on the uncapped basis", () => {
    const d = __test.paperDecision(70, 0.5);
    expect(d.edgeBasis).toBe("uncapped");
    expect(d.edge).toBeCloseTo(0.7 - 0.5 - 0.16 / 9, 10);
    expect(d.reason).toContain("uncapped 70.0 basis");
  });
  test("no live ask: edge unavailable in both bases, never invented", () => {
    expect(__test.paperDecision(58, null, quiet).edge).toBeNull();
    expect(__test.paperDecision(70, null).edge).toBeNull();
  });
});

describe("freshness gate fail-closed (Batch 2)", () => {
  const now = Date.UTC(2026, 11, 27, 17, 5);
  const candle = (t: number) => ({ t, open: 97000, high: 97010, low: 96990, close: 97000, vol: 1 });
  const freshSnap = () => ({
    at: now, completedAt: now,
    market: { ticker: "KXBTC15M-X", yes_bid_dollars: "0.52", yes_ask_dollars: "0.54", no_bid_dollars: "0.45", no_ask_dollars: "0.47" },
    book: { bids: [[96990, 1]], asks: [[97010, 1]] },
    trades: [{ side: "buy", size: 0.1, price: 97000, time: now - 5_000 }],
    candles: [candle(now - 60_000)],
    krakenCandles: [candle(now - 60_000)],
    ethCandles: [candle(now - 60_000)],
  }) as unknown as Parameters<typeof __test.freshnessGate>[0];
  const brain = (qualityOk = true) => ({
    quality: { ok: qualityOk, reasons: qualityOk ? [] : ["last 1m candle 900s old (floor ≤360s)"] },
    factors: Array.from({ length: 29 }, () => ({ score: 0.1 })),
  }) as unknown as Parameters<typeof __test.freshnessGate>[2];
  const freshSlow = () => ({
    fetchedAt: now,
    liq: { fetchedAt: now - 60_000, longUsd: 1, shortUsd: 1, count: 1, newestAgeMin: 10, spanMin: 30 },
    whale: { fetchedAt: now, stableFetchedAt: now - 5 * 60_000, whaleSampledAt: now - 2 * 60_000,
      stableTotalUsd: 1, stableChg1dPct: 0.1, stableChg7dPct: 0.1, whaleCount: 1, whaleLargestBtc: 10, whaleSampleMin: 30 },
    news: { fetchedAt: now, rssFetchedAt: now - 3 * 60_000, gdeltTone: 1, gdeltAgeMin: 30,
      rssTone: 0.1, rssCount3h: 1, rssCountPrior9h: 1, rssFeeds: "CoinDesk" },
  }) as unknown as Parameters<typeof __test.freshnessGate>[1];

  test("fresh inputs: gate inactive, normal paper verdict stands", () => {
    const gate = __test.freshnessGate(freshSnap(), freshSlow(), brain(), now);
    expect(gate.active).toBe(false);
    expect(gate.reasons).toEqual([]);
    expect(__test.paperDecision(70, 0.5, undefined, gate).trade).toBe(true);
  });

  test("stale snapshot at verdict/receipt gates to NO TRADE", () => {
    const gate = __test.freshnessGate(freshSnap(), freshSlow(), brain(), now + 46_000);
    expect(gate.active).toBe(true);
    expect(gate.reasons.join(" ")).toContain("snapshot 46s old");
    const d = __test.paperDecision(70, 0.5, undefined, gate);
    expect(d.trade).toBe(false);
    expect(d.stake).toBe(0);
    expect(d.reason).toContain("STALE — WAIT / NO TRADE (freshness gate, Batch 2)");
    expect(d.reason).toContain("Brain probability, direction, and Quiet cap 58.0 unchanged");
  });

  test("crossed Coinbase book and crossed Kalshi quote gate", () => {
    const snap = freshSnap() as unknown as Record<string, unknown>;
    snap.book = { bids: [[97010, 1]], asks: [[97000, 1]] };
    let gate = __test.freshnessGate(snap as never, freshSlow(), brain(), now);
    expect(gate.bookCrossed).toBe(true);
    expect(gate.active).toBe(true);
    snap.book = { bids: [[96990, 1]], asks: [[97010, 1]] };
    snap.market = { ticker: "KXBTC15M-X", yes_bid_dollars: "0.56", yes_ask_dollars: "0.54", no_bid_dollars: "0.45", no_ask_dollars: "0.47" };
    gate = __test.freshnessGate(snap as never, freshSlow(), brain(), now);
    expect(gate.kalshiCrossed).toBe(true);
    expect(gate.reasons.join(" ")).toContain("crossed Kalshi quote");
  });

  test("stale tape and stale Kraken/ETH candle legs gate", () => {
    const snap = freshSnap() as unknown as Record<string, unknown>;
    snap.trades = [{ side: "buy", size: 0.1, price: 97000, time: now - 121_000 }];
    let gate = __test.freshnessGate(snap as never, freshSlow(), brain(), now);
    expect(gate.reasons.join(" ")).toContain("stale Coinbase tape");
    snap.trades = [{ side: "buy", size: 0.1, price: 97000, time: now - 5_000 }];
    snap.krakenCandles = [candle(now - 361_000)];
    snap.ethCandles = [candle(now - 900_000)];
    gate = __test.freshnessGate(snap as never, freshSlow(), brain(), now);
    expect(gate.reasons.join(" ")).toContain("stale Kraken candles feeding factor 3");
    expect(gate.reasons.join(" ")).toContain("stale ETH candles feeding factor 20");
  });

  test("below data-quality floor (candle recency) gates verdict", () => {
    const gate = __test.freshnessGate(freshSnap(), freshSlow(), brain(false), now);
    expect(gate.active).toBe(true);
    expect(gate.reasons.join(" ")).toContain("below data-quality floor");
    expect(__test.paperDecision(70, 0.5, undefined, gate).trade).toBe(false);
  });

  test("slow-leg ages at use time gate; missing legs do not", () => {
    const slow = freshSlow() as unknown as Record<string, Record<string, unknown>>;
    // Liquidation leg fetched 20m ago (frozen newest age looked fine).
    slow.liq = { ...slow.liq, fetchedAt: now - 20 * 60_000 };
    let gate = __test.freshnessGate(freshSnap(), slow as never, brain(), now);
    expect(gate.reasons.join(" ")).toContain("stale liquidation leg");
    expect(gate.slowAgesMin.liqData).toBe(20);
    // Stablecoin + RSS legs aged past bounds; whale sample unknown age.
    const slow2 = freshSlow() as unknown as Record<string, Record<string, unknown>>;
    slow2.whale = { ...slow2.whale, stableFetchedAt: now - 31 * 60_000, whaleSampledAt: null };
    slow2.news = { ...slow2.news, rssFetchedAt: now - 21 * 60_000, gdeltAgeMin: 400 };
    gate = __test.freshnessGate(freshSnap(), slow2 as never, brain(), now);
    const joined = gate.reasons.join(" ");
    expect(joined).toContain("stale stablecoin leg");
    expect(joined).toContain("stale whale sample (sample age unknown");
    expect(joined).toContain("stale RSS news leg");
    expect(joined).toContain("stale GDELT tone");
    // Missing slow data = weight-0 factors, not a gate by itself.
    gate = __test.freshnessGate(freshSnap(), null, brain(), now);
    expect(gate.active).toBe(false);
  });

  test("gate preserves Quiet cap semantics: quiet + stale still WAIT, edge shown", () => {
    const quiet = { active: true, cap: 58, reasons: ["Trigger: test"] } as unknown as Parameters<typeof __test.paperDecision>[2];
    const gate = __test.freshnessGate(freshSnap(), freshSlow(), brain(), now + 60_000);
    const d = __test.paperDecision(58, 0.5, quiet, gate);
    expect(d.trade).toBe(false);
    expect(d.edgeBasis).toBe("capped");
    expect(d.edge).not.toBeNull();
    expect(d.reason).toContain("Quiet Zone is also active");
  });
});

describe("single-flight coalescing (Batch 3)", () => {
  test("concurrent same-key callers share one execution; settle clears", async () => {
    const inFlight = new Map<string, Promise<number>>();
    let calls = 0;
    const fn = async () => { calls++; await new Promise((r) => setTimeout(r, 5)); return calls; };
    const [a, b, c] = await Promise.all([
      __test.coalesce(inFlight, "k", fn),
      __test.coalesce(inFlight, "k", fn),
      __test.coalesce(inFlight, "k", fn),
    ]);
    expect(calls).toBe(1);
    expect([a, b, c]).toEqual([1, 1, 1]);
    // Not a TTL cache: after settle the next caller re-executes.
    expect(await __test.coalesce(inFlight, "k", fn)).toBe(2);
    expect(calls).toBe(2);
  });
});

describe("aggregate sections identical math (Batch 3 extraction)", () => {
  const d = (ms: number) => new Date(ms);
  const win = (over: Record<string, unknown>) => ({
    id: 1, ticker: "KXBTC15M-A", openTime: d(0), closeTime: d(900_000),
    floorStrike: 97000, status: "graded", direction: "UP", probUp: 60,
    probDir: 60, flipRisk: 40, askDir: 0.5, edge: 0.05, trade: 1, stake: 5,
    spot: 97010, buyersPct: 55, sellersPct: 45, recordMinute: 5, late: 0,
    brainVersion: "kronos29-methA", result: "UP", expirationValue: 97100,
    correct: 1, pnl: 4.5, missedReason: null, ...over,
  });
  test("record cohorts, missed, Brier, and version exclusion unchanged", () => {
    const rows = [
      win({ id: 3, ticker: "KXBTC15M-C", status: "missed", direction: null, probUp: null, probDir: null, result: null, correct: null, pnl: null, trade: 0, missedReason: "floor" }),
      win({ id: 2, ticker: "KXBTC15M-B", direction: "DOWN", probUp: 30, probDir: 70, result: "UP", correct: 0, pnl: -5 }),
      win({}),
    ];
    const quiet = [{
      id: 1, ticker: "KXBTC15M-A", openTime: d(0), closeTime: d(900_000),
      enteredMinute: 5, direction: "UP", reasonsJson: "[]",
      uncappedProbUp: 62, uncappedProbDir: 62, cappedProbUp: 58, cappedProbDir: 58,
      cap: 58, askDir: 0.5, edgeUncapped: 0.1, wouldTrade: 1, marketMidUp: 55,
      shadowVersion: "quiet-shadow-v1", result: "UP", correct: 1, wouldPnl: 4,
      expirationValue: 97100, floorStrike: 97000,
    }];
    const radar = [{
      direction: "UP", loggedMinute: 5, flipSettlePct: 20, lensUpPct: 60,
      weatherUpPct: 61, brainUncappedProbUp: 62, marketMidUp: 55,
      scalpState: "WATCH", scalpSide: "UP", result: "UP", shadowVersion: null,
    }];
    const coverage = [{
      late: 0, direction: "UP", shadowDirection: "UP", quiet: 0,
      liveUncappedProbUp: 60, liveCappedProbUp: 60, shadowUncappedProbUp: 58,
      shadowCappedProbUp: 58, marketMidUp: 55, coverage: 0.9, result: "UP",
      shadowVersion: "coverage-scaled-v2",
    }];
    const sec = __test.computeAggregateSections(
      rows as never, quiet as never, radar as never, [] as never, coverage as never,
    );
    expect(sec.record.recorded).toBe(2);
    expect(sec.record.graded).toBe(2);
    expect(sec.record.right).toBe(1);
    expect(sec.record.wrong).toBe(1);
    expect(sec.record.missed).toBe(1);
    expect(sec.record.pnl).toBe(-0.5);
    // Brier: ((0.6-1)^2 + (0.3-1)^2)/2 = 0.325
    expect(sec.record.brier).toBe(0.325);
    expect(sec.ledger).toHaveLength(3);
    expect(sec.ledger[2]?.quiet).toBe(true);
    // Batch 1 version filtering preserved through the extraction.
    expect(sec.quietLog.entered).toBe(0);
    expect(sec.quietLog.excludedOlderVersion).toBe(1);
    expect(sec.radarLog.logged).toBe(0);
    expect(sec.radarLog.excludedOlderVersion).toBe(1);
    expect(sec.coverageLog.primary.pairedN).toBe(1);
    expect(sec.coverageLog.primary.brierLiveUncapped).toBe(0.16);
    expect(sec.coverageLog.primary.brierShadowUncapped).toBe(0.1764);
    expect(sec.coverageLog.primary.deltaShadowMinusLive).toBe(0.0164);
  });
});

describe("radar/Weather compute-once memo (Batch 3)", () => {
  const now = Date.UTC(2026, 11, 27, 17, 5);
  const snap = (spot: number) => ({
    at: now, completedAt: now, spot,
    market: {
      ticker: "KXBTC15M-X", floor_strike: 97000,
      open_time: new Date(now - 300_000).toISOString(),
      close_time: new Date(now + 600_000).toISOString(),
      yes_ask_dollars: "0.60", yes_bid_dollars: "0.58",
      no_ask_dollars: "0.42", no_bid_dollars: "0.40",
    },
    candles: Array.from({ length: 60 }, (_, i) => ({
      t: now - (60 - i) * 60_000, open: spot, high: spot, low: spot, close: spot - 60 + i, vol: 1,
    })),
    spots: [{ name: "Coinbase", price: spot, ageSec: 1, included: true, excludeReason: null }],
    kalshiNear: null,
  }) as never;
  const brain = {
    direction: "UP", uncappedProbUp: 62, uncappedProbDir: 62,
    quiet: { active: false, chopPct: 30 }, sigma1m: 0.0004, buyersPct: 55,
    factors: Array.from({ length: 29 }, (_, i) => ({
      rank: i + 1, tier: "S", name: `f${i + 1}`, baseWeight: 1, weight: 1,
      score: 0.1, status: "LIVE", detail: "",
    })),
  } as never;
  test("identical inputs return the identical computed radar; changed spot recomputes", () => {
    const a = __test.radarFor(snap(97050), brain, []);
    const b = __test.radarFor(snap(97050), brain, []);
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(a?.weather.paths).toBe(10000);
    const c = __test.radarFor(snap(97150), brain, []);
    expect(c).not.toBe(a);
  });
});

describe("Batch 4 shadows 3a/3b (weight 0, live unchanged)", () => {
  const now = Date.UTC(2026, 11, 27, 17, 5);
  const candles = Array.from({ length: 240 }, (_, i) => {
    const close = 96900 + i * 0.6 + Math.sin(i / 7) * 8;
    return { t: now - (240 - i) * 60_000, open: close, high: close + 5, low: close - 5, close, vol: 10 };
  });
  const snap = (over: Record<string, unknown> = {}) => ({
    at: now, completedAt: now, spot: 97050,
    market: {
      ticker: "KXBTC15M-X", floor_strike: 97000,
      open_time: new Date(now - 300_000).toISOString(),
      close_time: new Date(now + 600_000).toISOString(),
      yes_bid_dollars: "0.58", yes_ask_dollars: "0.60",
      no_bid_dollars: "0.40", no_ask_dollars: "0.42",
    },
    settled: [],
    spots: [97048, 97050, 97052].map((price, i) => ({
      name: `V${i}`, price, ageSec: 2, included: true, excludeReason: null,
    })),
    candles, ethCandles: candles, krakenCandles: candles,
    book: { bids: [[97040, 2], [96900, 1]], asks: [[97060, 1], [97200, 1]] },
    trades: Array.from({ length: 60 }, (_, i) => ({
      side: i % 3 ? "buy" : "sell", size: 0.1, price: 97050, time: now - 5_000 - i * 1000,
    })),
    krakenTrades: [{ side: "b", size: 1 }, { side: "s", size: 0.5 }],
    okxTrades: [{ side: "buy", size: 1 }, { side: "sell", size: 0.5 }],
    perp: 97055, funding: 0.0001, oiUsd: 1e9, longShort: 1.2, dvol: 40,
    options: [], kalshiNear: null, errors: [],
    ...over,
  }) as never;
  const hist = (over: Record<string, unknown> = {}) => ({
    prevImbalance: 0.1, prevImbalanceAgeSec: 60, points: [],
    shadowPrior: { id: 7, takenAtMs: now - 60_000, imbalance: 0.1, ageSec: 60 },
    currentSnapshotId: 8,
    ...over,
  }) as never;

  test("versions and stated bounds are pinned", () => {
    expect(__test.FACTOR16_SHADOW_VERSION).toBe("factor16-shadow-v2");
    expect(__test.FACTOR4_COVERAGE_SHADOW_VERSION).toBe("factor4-coverage-shadow-v2");
    expect(__test.FACTOR4_PRIOR_MIN_AGE_SEC).toBe(45);
    expect(__test.FACTOR4_PRIOR_MAX_AGE_SEC).toBe(300);
    expect(__test.FACTOR4_COVERAGE_FLOOR).toBe(75);
  });

  test("live brain identical with/without shadow prior (golden)", () => {
    const a = __test.computeBrain(snap(), hist(), null);
    const b = __test.computeBrain(snap(), hist({ shadowPrior: null, currentSnapshotId: null }), null);
    expect(a).not.toBeNull(); expect(b).not.toBeNull();
    expect(a?.probUp).toBe(b?.probUp);
    expect(a?.uncappedProbUp).toBe(b?.uncappedProbUp);
    expect(a?.direction).toBe(b?.direction);
    expect(a?.factors.map((f) => [f.rank, f.score, f.weight]))
      .toEqual(b?.factors.map((f) => [f.rank, f.score, f.weight]));
    expect(a?.quiet).toEqual(b?.quiet);
  });

  test("3a removes factor 16 only; coverage identical to live", () => {
    const brain = __test.computeBrain(snap(), hist(), null);
    expect(brain?.factor16Shadow.available).toBe(true);
    expect(brain?.factor16Shadow.factor16Available).toBe(true);
    expect(brain?.factor16Shadow.coverage).toBe(brain?.coverageShadow?.coverage);
    const availNonF1 = brain?.coverageShadow?.availableNonF1Weight ?? 0;
    const numerator = (brain?.factors ?? [])
      .filter((f) => f.rank !== 1 && f.rank !== 16 && f.score != null)
      .reduce((acc, f) => acc + f.baseWeight * (f.score ?? 0), 0);
    expect(brain?.factor16Shadow.shadowAdjScore)
      .toBeCloseTo(numerator / (availNonF1 - 3.5), 10);
  });

  test("3a equals live when factor 16 already unavailable", () => {
    const s = snap() as unknown as Record<string, unknown>;
    s.market = { ...(s.market as Record<string, unknown>), yes_ask_dollars: null, yes_bid_dollars: null };
    const brain = __test.computeBrain(s as never, hist(), null);
    expect(brain?.factor16Shadow.factor16Available).toBe(false);
    expect(brain?.factor16Shadow.probUp).toBe(brain?.uncappedProbUp);
  });

  test("3b genuine prior: no-renorm adjScore reconciles with K-BUG-05", () => {
    const brain = __test.computeBrain(snap(), hist(), null);
    const sh = brain?.factor4CoverageShadow;
    expect(sh?.available).toBe(true);
    expect(sh?.factor4Available).toBe(true);
    expect(sh?.priorSnapshotId).toBe(7);
    expect(sh?.priorSnapshotAgeSec).toBe(60);
    // imbalance = (2-1)/3; score = clamp(imb*1.4 + (imb-0.1)*1.2)
    const imb = 1 / 3;
    expect(sh?.factor4ShadowScore).toBeCloseTo(imb * 1.4 + (imb - 0.1) * 1.2, 10);
    // Live decay used the same prior here, so no-renorm (3b) and
    // coverage-scaled (K-BUG-05) coincide up to live adjScore's
    // rounded factor-1 weight (~5e-5 here; identical 1-decimal
    // probability) — the stated reconciliation; separate evidence.
    expect(Math.abs((sh?.shadowAdjScore ?? 0) - (brain?.coverageShadow?.scaledAdjScore ?? 0)))
      .toBeLessThan(0.001);
    expect(sh?.probUp).toBe(brain?.coverageShadow?.probUp);
    expect(sh?.coverage).toBe(brain?.coverageShadow?.coverage);
  });

  test("3b too-young or self prior: factor 4 unavailable, weight 0, no renorm", () => {
    for (const over of [
      { shadowPrior: { id: 7, takenAtMs: now - 10_000, imbalance: 0.1, ageSec: 10 } },
      { shadowPrior: { id: 8, takenAtMs: now - 60_000, imbalance: 0.1, ageSec: 60 } },
      { shadowPrior: { id: 7, takenAtMs: now - 301_000, imbalance: 0.1, ageSec: 301 } },
      { shadowPrior: null },
    ]) {
      const brain = __test.computeBrain(snap(), hist(over), null);
      const sh = brain?.factor4CoverageShadow;
      expect(sh?.factor4Available).toBe(false);
      expect(sh?.priorSnapshotId).toBeNull();
      const numerator = (brain?.factors ?? [])
        .filter((f) => f.rank !== 1 && f.rank !== 4 && f.score != null)
        .reduce((acc, f) => acc + f.baseWeight * (f.score ?? 0), 0);
      expect(sh?.shadowAdjScore).toBeCloseTo(numerator / 96.5, 10);
      expect(sh?.availableNonF1Weight)
        .toBeCloseTo((brain?.coverageShadow?.availableNonF1Weight ?? 0) - 6, 10);
    }
  });

  test("3b below stated floor: unavailable with reason, never invented", () => {
    const brain = __test.computeBrain(
      snap({ candles: [], ethCandles: [], krakenCandles: [], trades: [], krakenTrades: [], okxTrades: [], perp: null, funding: null, longShort: null }),
      hist(), null);
    expect(brain).not.toBeNull();
    expect(brain?.factor4CoverageShadow.available).toBe(false);
    expect(brain?.factor4CoverageShadow.probUp).toBeNull();
    expect(brain?.factor4CoverageShadow.unavailableReason).toContain("below stated floor 75");
  });

  test("aggregates: separate, unavailable excluded from Brier, versions filtered", () => {
    const row = (over: Record<string, unknown>) => ({
      late: 0, status: "available", direction: "UP", shadowDirection: "UP", quiet: 0,
      liveUncappedProbUp: 60, liveCappedProbUp: 60, shadowUncappedProbUp: 58,
      shadowCappedProbUp: 58, marketMidUp: 55, coverage: 0.9, result: "UP",
      shadowVersion: "factor16-shadow-v2", ...over,
    });
    const f16 = [
      row({}),
      row({ status: "unavailable", shadowDirection: null, shadowUncappedProbUp: null, shadowCappedProbUp: null }),
      row({ late: 1 }),
    ];
    const f4 = [row({ shadowVersion: "factor4-coverage-shadow-v0" })];
    const sec = __test.computeAggregateSections(
      [] as never, [] as never, [] as never, [] as never, [] as never,
      f16 as never, f4 as never);
    expect(sec.factor16Log.logged).toBe(3);
    expect(sec.factor16Log.available).toBe(2);
    expect(sec.factor16Log.unavailable).toBe(1);
    expect(sec.factor16Log.primary.pairedN).toBe(1);
    expect(sec.factor16Log.primary.brierLiveUncapped).toBe(0.16);
    expect(sec.factor16Log.primary.brierShadowUncapped).toBe(0.1764);
    expect(sec.factor16Log.primary.brierMarket).toBe(0.2025);
    expect(sec.factor16Log.lateLogged).toBe(1);
    expect(sec.factor4Log.logged).toBe(0);
    expect(sec.factor4Log.excludedOlderVersion).toBe(1);
    expect(sec.factor4Log.primary.pairedN).toBe(0);
  });
});

describe("Methodology A (2026-12-28, all option A)", () => {
  test("era + shadow versions pinned", () => {
    expect(__test.BRAIN_VERSION).toBe("kronos29-methA");
    expect(__test.SETTLEMENT_SHADOW_VERSION).toBe("settlement-shadow-v1");
    expect(__test.SIGNCHECK_SHADOW_VERSION).toBe("signcheck-shadow-v1");
    expect(__test.TAU_SHADOW_VERSION).toBe("tau-shadow-v2");
    expect(__test.QUIET_COUNTER_VERSION).toBe("quiet-counters-server-v2-minute-bucket");
    expect(__test.BRIER_DEFINITION).toContain("mean((pUP/100 - outcome)^2)");
  });
  test("L1 exact-compare direction, half-up display", () => {
    expect(__test.exactDirection(49.96)).toBe("DOWN");
    expect(__test.displayHalfUp1(49.96)).toBe(50.0);
    expect(__test.exactDirection(50.0)).toBe("UP");
    expect(__test.exactDirection(50.04)).toBe("UP");
    expect(__test.displayHalfUp1(49.94)).toBe(49.9);
  });
  test("M5 one Brier definition, 4dp, identical-window pairing", () => {
    const rows = [{ result: "UP", p: 60 }, { result: "UP", p: 30 }];
    expect(__test.brierMean(rows, (r) => r.p)).toBe(0.325);
    expect(__test.brierMean([{ result: "DOWN", p: 33.333 }], (r) => r.p)).toBe(0.1111);
    expect(__test.brierMean([], (r: { p: number }) => r.p)).toBeNull();
  });
  test("M10 RSS word-boundary matching kills substring false-fires", () => {
    expect(__test.newsWordHit("bitcoin bank deposits climb", "ban")).toBe(false);
    expect(__test.newsWordHit("ban on crypto mining", "ban")).toBe(true);
    expect(__test.newsWordHit("waterfalls of liquidity return", "falls")).toBe(false);
    expect(__test.newsWordHit("bitcoin falls sharply", "falls")).toBe(true);
    expect(__test.newsWordHit("accumulation phase begins", "accumulat")).toBe(true);
  });
  test("M18 counter transitions: first entry, same, flips", () => {
    const a = __test.quietCounterTransition({ calls: 0, observing: 0, observations: 0, lastCategory: null }, "calling");
    expect(a).toEqual({ calls: 1, observing: 0, observations: 1, lastCategory: "calling" });
    const b = __test.quietCounterTransition(a, "calling");
    expect(b).toEqual({ calls: 1, observing: 0, observations: 2, lastCategory: "calling" });
    const c = __test.quietCounterTransition(b, "observing");
    expect(c).toEqual({ calls: 1, observing: 1, observations: 3, lastCategory: "observing" });
    const d = __test.quietCounterTransition(c, "calling");
    expect(d.calls).toBe(2);
  });
  test("L2 walked levels: integer contracts, per-level fees, stake <= $5", () => {
    const fill = __test.paperFillLevels([{ price: 0.5, size: 3 }, { price: 0.6, size: 100 }]);
    expect(fill).not.toBeNull();
    expect(Number.isInteger(fill?.contracts)).toBe(true);
    expect(fill?.levelsUsed).toBe(2);
    expect(fill?.walked).toBe(true);
    expect(fill?.stake).toBeLessThanOrEqual(5);
    // per-level: ceil(0.07*3*.5*.5*100)/100=0.06 + second level fee
    const c2 = (fill?.contracts ?? 0) - 3;
    const fee2 = Math.ceil(0.07 * c2 * 0.6 * 0.4 * 100) / 100;
    expect(fill?.fee).toBeCloseTo(0.06 + fee2, 10);
    expect(fill?.avgAsk).toBeCloseTo((3 * 0.5 + c2 * 0.6) / (fill?.contracts ?? 1), 10);
    expect(__test.paperFillLevels([]).contracts).toBe(0);
    expect(__test.paperFillLevels([{ price: 0.5, size: 0 }]).contracts).toBe(0);
  });
  test("L2 deep book: edge reconciles with displayed ask; quote/book skew uses executable ask", () => {
    // Deep 64c book, prob 64.3: 7 contracts, fee 12c, edge -1.41pts.
    const deep = __test.paperDecision(64.3, 0.64, undefined, null,
      [{ price: 0.64, size: 5554 }, { price: 0.65, size: 5820 }]);
    expect(deep.askDir).toBe(0.64);
    expect(deep.avgAsk).toBe(0.64);
    expect(deep.edge).toBeCloseTo(0.643 - 0.64 - 0.12 / 7, 10);
    // Stale quote 67c vs book cheapest 71c: ask/edge both on 71c.
    const skewed = __test.paperDecision(63.9, 0.67, undefined, null,
      [{ price: 0.71, size: 11229 }, { price: 0.72, size: 10609 }]);
    expect(skewed.askDir).toBe(0.71);
    expect(skewed.avgAsk).toBe(0.71);
    expect(skewed.edge).toBeCloseTo(0.639 - 0.71 - 0.09 / 6, 10);
  });
  test("M5 lifetime aggregates: >2000 windows counted, prior era separate", () => {
    const d = (ms: number) => new Date(ms);
    const mk = (i: number, bv: string) => ({
      id: i, ticker: `KXBTC15M-${i}`, openTime: d(i * 900_000), closeTime: d(i * 900_000 + 900_000),
      floorStrike: 97000, status: "graded", direction: "UP", probUp: 60, probDir: 60,
      flipRisk: 40, askDir: 0.5, edge: 0.05, trade: 0, stake: 0, spot: 97010,
      buyersPct: 55, sellersPct: 45, recordMinute: 5, late: 0, brainVersion: bv,
      result: "UP", expirationValue: 97100, correct: 1, pnl: 0, missedReason: null,
    });
    const rows = [
      ...Array.from({ length: 2100 }, (_, i) => mk(i, "kronos29-methA")),
      ...Array.from({ length: 50 }, (_, i) => mk(3000 + i, "kronos29")),
    ];
    const sec = __test.computeAggregateSections(rows as never, [] as never, [] as never, [] as never, [] as never);
    expect(sec.record.recorded).toBe(2100);
    expect(sec.record.graded).toBe(2100);
    const prior = sec.record.epochs.find((e) => e.epoch === "kronos29");
    expect(prior?.primary.recorded).toBe(50);
    expect(sec.record.eraBoundary.firstTicker).toBe("KXBTC15M-0");
  });

  const now = Date.UTC(2026, 11, 28, 15, 5);
  const candles = Array.from({ length: 240 }, (_, i) => {
    const close = 96900 + i * 0.6 + Math.sin(i / 7) * 8;
    return { t: now - (240 - i) * 60_000, open: close, high: close + 5, low: close - 5, close, vol: 10 };
  });
  const snap = (over: Record<string, unknown> = {}) => ({
    at: now, completedAt: now, spot: 97050,
    market: {
      ticker: "KXBTC15M-X", floor_strike: 97000,
      open_time: new Date(now - 300_000).toISOString(),
      close_time: new Date(now + 600_000).toISOString(),
      yes_bid_dollars: "0.58", yes_ask_dollars: "0.60",
      no_bid_dollars: "0.40", no_ask_dollars: "0.42",
    },
    settled: [],
    spots: [97048, 97050, 97052].map((price, i) => ({
      name: `V${i}`, price, ageSec: 2, included: true, excludeReason: null,
    })),
    candles, ethCandles: candles, krakenCandles: candles,
    book: { bids: [[97040, 2], [96900, 1]], asks: [[97060, 1], [97200, 1]] },
    trades: Array.from({ length: 60 }, (_, i) => ({
      side: i % 3 ? "buy" : "sell", size: 0.1, price: 97050, time: now - 5_000 - i * 1000,
    })),
    krakenTrades: [{ side: "b", size: 1 }, { side: "s", size: 0.5 }],
    okxTrades: [{ side: "buy", size: 1 }, { side: "sell", size: 0.5 }],
    perp: 97055, funding: 0.0001, oiUsd: 1e9, longShort: 1.2, dvol: 40,
    options: [], kalshiNear: null, errors: [],
    ...over,
  }) as never;
  const hist = {
    prevImbalance: 0.1, prevImbalanceAgeSec: 60, points: [],
    shadowPrior: { id: 7, takenAtMs: now - 60_000, imbalance: 0.1, ageSec: 60 },
    currentSnapshotId: 8,
  } as never;

  test("M9 settlement shadow available, finite, weight 0 (live unchanged)", () => {
    const brain = __test.computeBrain(snap(), hist, null);
    expect(brain).not.toBeNull();
    const sh = brain?.settlementShadow;
    expect(sh?.available).toBe(true);
    expect(sh?.forecastAvg).toBeGreaterThan(0);
    expect(Number.isFinite(sh?.tauEffSec ?? NaN)).toBe(true);
    expect(Number.isFinite(sh?.sigmaAvgPct ?? NaN)).toBe(true);
    expect(sh?.direction).toBe((sh?.probUp ?? 0) >= 50 ? "UP" : "DOWN");
  });
  test("M10 signcheck shadow: corrected buyers% flips Coinbase leg only", () => {
    const brain = __test.computeBrain(snap(), hist, null);
    const sh = brain?.signcheckShadow;
    expect(sh?.available).toBe(true);
    expect(sh?.liveBuyersPct).not.toBeNull();
    expect(sh?.correctedBuyersPct).not.toBeNull();
    expect(sh?.correctedBuyersPct).not.toBeCloseTo(sh?.liveBuyersPct ?? 0, 5);
    const ranks = (sh?.corrections ?? []).map((c) => c.rank);
    expect(ranks).toContain(5);
    expect(ranks).toContain(17);
  });
  test("M8 HMM unavailable fails Quiet closed, cap 58, chop null never 0", () => {
    const brain = __test.computeBrain(
      snap({ candles: candles.slice(0, 3), ethCandles: [], krakenCandles: [] }), hist, null);
    expect(brain).not.toBeNull();
    expect(brain?.quiet.chopPct).toBeNull();
    expect(brain?.quiet.failClosed).toBe(true);
    expect(brain?.quiet.active).toBe(true);
    expect(brain?.quiet.cap).toBe(58);
    expect(brain?.probDir).toBeLessThanOrEqual(58);
  });
});

describe("Fixes 1-6 (2026-12-28)", () => {
  test("fix5 minute-bucket dedupe key: same clock minute same bucket", () => {
    const t0 = Date.UTC(2026, 11, 28, 15, 5, 2);
    expect(__test.quietCounterBucket(t0)).toBe(__test.quietCounterBucket(t0 + 57_000));
    expect(__test.quietCounterBucket(t0 + 60_000)).toBe(__test.quietCounterBucket(t0) + 1);
  });
  test("fix3 M10 review packet: collecting below 100, after-fee priced/unpriced", () => {
    const mk = (_i: number, over: Record<string, unknown> = {}) => ({
      late: 0, status: "available", direction: "UP", shadowDirection: "UP", quiet: 0,
      liveUncappedProbUp: 60, liveCappedProbUp: 58,
      shadowUncappedProbUp: 70, shadowCappedProbUp: 58,
      marketMidUp: 55, marketAskUp: 56, marketAskDown: 46,
      coverage: 0.9, result: "UP", shadowVersion: "signcheck-shadow-v1",
      ...over,
    });
    const few = __test.signcheckReview([mk(0), mk(1, { marketAskDown: null, shadowDirection: "DOWN", shadowUncappedProbUp: 30 })] as never);
    expect(few.threshold).toBe(100);
    expect(few.pairedN).toBe(2);
    expect(few.reviewReady).toBe(false);
    expect(few.status).toBe("collecting");
    expect(few.brierBrain).toBe(0.16);
    expect(few.brierShadow).toBe(0.29); // (0.09 + 0.49) / 2
    expect(few.brierMarket).toBe(0.2025);
    // Row 2 shadow DOWN has no stored NO ask -> unpriced, excluded.
    expect(few.afterFee.pricedN).toBe(1);
    expect(few.afterFee.unpricedN).toBe(1);
    expect(few.afterFee.shadowTrades).toBe(1);
    expect(few.afterFee.shadowPnl).toBeGreaterThan(0);
    expect(few.promotion).toContain("NO auto-promote");
    const many = __test.signcheckReview(Array.from({ length: 100 }, (_, i) => mk(i)) as never);
    expect(many.pairedN).toBe(100);
    expect(many.reviewReady).toBe(true);
    expect(many.status).toBe("review-ready");
    // Late / unavailable / other-version rows never count as paired.
    const mixed = __test.signcheckReview([
      ...Array.from({ length: 99 }, (_, i) => mk(i)),
      mk(200, { late: 1 }), mk(201, { status: "unavailable", shadowUncappedProbUp: null }),
      mk(202, { shadowVersion: "signcheck-shadow-v0" }), mk(203, { result: null }),
    ] as never);
    expect(mixed.pairedN).toBe(99);
    expect(mixed.reviewReady).toBe(false);
  });
  test("prior era + books breakdowns separate; headline Record pools entire record since creation (owner 2026-12-28)", () => {
    const d = (ms: number) => new Date(ms);
    const mk = (i: number, bv: string, correct: number, pnl: number) => ({
      id: i, ticker: `KXBTC15M-${i}`, openTime: d(i * 900_000), closeTime: d(i * 900_000 + 900_000),
      floorStrike: 97000, status: "graded", direction: "UP", probUp: 60, probDir: 60,
      flipRisk: 40, askDir: 0.5, edge: 0.05, trade: 1, stake: 5, spot: 97010,
      buyersPct: 55, sellersPct: 45, recordMinute: 5, late: 0, brainVersion: bv,
      result: correct ? "UP" : "DOWN", expirationValue: 97100, correct, pnl, missedReason: null,
    });
    const rows = [
      mk(0, "kronos29-methA", 1, 4.25),
      mk(1, "kronos29", 1, 50.17), mk(2, "kronos29", 0, 0),
    ];
    const sec = __test.computeAggregateSections(rows as never, [] as never, [] as never, [] as never, [] as never);
    expect(sec.record.right).toBe(1);
    expect(sec.record.wrong).toBe(0);
    expect(sec.record.priorEra.epoch).toBe("kronos29");
    expect(sec.record.priorEra.primary.right).toBe(1);
    expect(sec.record.priorEra.primary.wrong).toBe(1);
    expect(sec.record.books.integerNewEra.pnl).toBe(4.25);
    expect(sec.record.books.fractionalLegacy.pnl).toBe(50.17);
    expect(sec.record.books.integerNewEra.label).toContain("integer-contract");
    expect(sec.record.books.fractionalLegacy.label).toContain("fractional-contract legacy");
    expect(sec.record.books.note).toContain("headline Record pools");
    // Pooled lifetime headline = all eras/cohorts since creation.
    expect(sec.record.allEpochs.right).toBe(2);
    expect(sec.record.allEpochs.wrong).toBe(1);
    expect(sec.record.allEpochs.pnl).toBeCloseTo(54.42);
    // signcheckLog always carries the review packet state field.
    expect(sec.signcheckLog.review.threshold).toBe(100);
    expect(sec.signcheckLog.review.reviewReady).toBe(false);
  });
});

describe("Gate E2 DOWN-ask storage (2026-12-28, spec Part B)", () => {
  test("B6.1 both asks same read, percent 0.1 rounding, honest nulls, never derived", () => {
    expect(__test.marketAsks({ yes_ask_dollars: "0.5649", no_ask_dollars: "0.446" }))
      .toEqual({ marketAskUp: 56.5, marketAskDown: 44.6 });
    // One side absent: the other side is null, never 100 - ask.
    expect(__test.marketAsks({ yes_ask_dollars: "0.565" }))
      .toEqual({ marketAskUp: 56.5, marketAskDown: null });
    expect(__test.marketAsks({ no_ask_dollars: 0.446 }))
      .toEqual({ marketAskUp: null, marketAskDown: 44.6 });
    // >=100%, zero, garbage, missing market: null per side.
    expect(__test.marketAsks({ yes_ask_dollars: "1.0000", no_ask_dollars: "0" }))
      .toEqual({ marketAskUp: null, marketAskDown: null });
    expect(__test.marketAsks({ yes_ask_dollars: "abc", no_ask_dollars: null }))
      .toEqual({ marketAskUp: null, marketAskDown: null });
    expect(__test.marketAsks(null)).toEqual({ marketAskUp: null, marketAskDown: null });
  });

  test("B6.2/B6.3 migration 0022 additive: old rows unchanged, shadow tables + asks store", async () => {
    const { Database } = await import("bun:sqlite");
    const { readdirSync, readFileSync } = await import("node:fs");
    const dir = `${import.meta.dir}/../../drizzle`;
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const db = new Database(":memory:");
    const apply = (f: string) => {
      for (const stmt of readFileSync(`${dir}/${f}`, "utf8").split("--> statement-breakpoint")) {
        if (stmt.trim()) db.exec(stmt);
      }
    };
    for (const f of files.filter((f) => f < "0022")) apply(f);
    const t0 = 1798477200000;
    db.exec(`INSERT INTO windows (ticker, open_time, close_time, floor_strike, status, created_at)
      VALUES ('OLD', ${t0}, ${t0 + 900000}, 97000, 'missed', ${t0})`);
    db.exec(`INSERT INTO radar_shadow_log (ticker, open_time, close_time, floor_strike, logged_at, logged_minute, direction, market_ask_up, market_ask_down, created_at)
      VALUES ('OLD', ${t0}, ${t0 + 900000}, 97000, ${t0 + 300000}, 5, 'DOWN', 56.5, 44.6, ${t0})`);
    const beforeWin = db.query("SELECT * FROM windows").all() as Record<string, unknown>[];
    const beforeRadar = db.query("SELECT * FROM radar_shadow_log").all() as Record<string, unknown>[];
    apply("0022_space_parity_shadow_logs_quiet_counters.sql");
    // Every pre-existing field byte-identical; new columns null.
    const afterWin = db.query("SELECT * FROM windows").all() as Record<string, unknown>[];
    for (const [k, v] of Object.entries(beforeWin[0]!)) expect(afterWin[0]?.[k]).toBe(v);
    expect(afterWin[0]?.missed_reason ?? null).toBeNull();
    const afterRadar = db.query("SELECT * FROM radar_shadow_log").all() as Record<string, unknown>[];
    for (const [k, v] of Object.entries(beforeRadar[0]!)) expect(afterRadar[0]?.[k]).toBe(v);
    expect(afterRadar[0]?.shadow_version ?? null).toBeNull();
    expect(afterRadar[0]?.market_ask_down).toBe(44.6);
    for (const tbl of ["quiet_zone_log", "tau_lens_log"]) {
      const cols = (db.query(`PRAGMA table_info(${tbl})`).all() as { name: string }[]).map((c) => c.name);
      expect(cols).toContain("shadow_version");
    }
    // New shadow tables store both asks; unavailable row keeps reason + asks.
    for (const table of ["coverage_shadow_log", "factor16_shadow_log", "factor4_coverage_shadow_log",
      "settlement_shadow_log", "signcheck_shadow_log", "quiet_counters"]) {
      const cols = (db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
      expect(cols.length).toBeGreaterThan(0);
      if (table !== "quiet_counters") {
        expect(cols).toContain("market_ask_up");
        expect(cols).toContain("market_ask_down");
      }
    }
    db.exec(`INSERT INTO factor16_shadow_log (ticker, open_time, close_time, floor_strike, recorded_at, record_minute, status, unavailable_reason, direction, live_uncapped_prob_up, live_capped_prob_up, market_ask_up, market_ask_down, coverage, available_non_f1_weight, total_non_f1_weight, available_base_weight, adj_score, shadow_version, created_at)
      VALUES ('NEW-UNAVAIL', ${t0}, ${t0 + 900000}, 97000, ${t0 + 300000}, 5, 'unavailable', 'test reason', 'DOWN', 40, 40, 56.5, 44.6, 0.9, 86.85, 96.5, 100, 0.1, 'v', ${t0})`);
    const unavail = db.query("SELECT status, unavailable_reason, shadow_direction, market_ask_up, market_ask_down FROM factor16_shadow_log WHERE ticker = 'NEW-UNAVAIL'").get() as Record<string, unknown>;
    expect(unavail).toEqual({ status: "unavailable", unavailable_reason: "test reason",
      shadow_direction: null, market_ask_up: 56.5, market_ask_down: 44.6 });
    db.close();
  });

  test("B6.5 aggregate priced/unpriced + direction split; B6.4 record/Brier unchanged by asks", () => {
    const row = (over: Record<string, unknown>) => ({
      late: 0, status: "available", direction: "DOWN", shadowDirection: "DOWN", quiet: 0,
      liveUncappedProbUp: 40, liveCappedProbUp: 40, shadowUncappedProbUp: 41,
      shadowCappedProbUp: 41, marketMidUp: 55, marketAskUp: 56.5, marketAskDown: 44.6,
      coverage: 0.9, result: "DOWN", shadowVersion: __test.FACTOR16_SHADOW_VERSION, ...over,
    });
    const f16 = [
      row({}), // post-E2 DOWN priced
      row({ marketAskDown: null }), // pre-E2 DOWN unpriced, UP ask preserved
      row({ direction: "UP", shadowDirection: "UP", marketAskDown: null, result: "UP" }), // pre-E2 UP priced
      row({ status: "unavailable", shadowDirection: null, shadowUncappedProbUp: null, shadowCappedProbUp: null }),
    ];
    const coverage = [
      { late: 0, direction: "DOWN", shadowDirection: "DOWN", quiet: 0,
        liveUncappedProbUp: 40, liveCappedProbUp: 40, shadowUncappedProbUp: 41,
        shadowCappedProbUp: 41, marketMidUp: 55, marketAskUp: null, marketAskDown: null,
        coverage: 0.9, result: "DOWN", shadowVersion: __test.COVERAGE_SHADOW_VERSION },
      { late: 0, direction: "UP", shadowDirection: "UP", quiet: 0,
        liveUncappedProbUp: 60, liveCappedProbUp: 60, shadowUncappedProbUp: 59,
        shadowCappedProbUp: 59, marketMidUp: 55, marketAskUp: 56.5, marketAskDown: 44.6,
        coverage: 0.9, result: "UP", shadowVersion: __test.COVERAGE_SHADOW_VERSION },
    ];
    const radar = [
      { direction: "DOWN", loggedMinute: 5, flipSettlePct: 20, lensUpPct: 40,
        weatherUpPct: 41, brainUncappedProbUp: 40, marketMidUp: 55,
        marketAskUp: null, marketAskDown: null, scalpState: "WATCH", scalpSide: "DOWN",
        result: "DOWN", shadowVersion: __test.RADAR_SHADOW_VERSION },
      { direction: "DOWN", loggedMinute: 5.2, flipSettlePct: 20, lensUpPct: 40,
        weatherUpPct: 41, brainUncappedProbUp: 40, marketMidUp: 55,
        marketAskUp: 56.5, marketAskDown: 44.6, scalpState: "WATCH", scalpSide: "DOWN",
        result: "DOWN", shadowVersion: __test.RADAR_SHADOW_VERSION },
      { direction: "UP", loggedMinute: 9, flipSettlePct: 20, lensUpPct: 60,
        weatherUpPct: 61, brainUncappedProbUp: 60, marketMidUp: 55,
        marketAskUp: 56.5, marketAskDown: 44.6, scalpState: "WATCH", scalpSide: "UP",
        result: "UP", shadowVersion: __test.RADAR_SHADOW_VERSION },
    ];
    const sec = __test.computeAggregateSections(
      [] as never, [] as never, radar as never, [] as never, coverage as never, f16 as never);
    const ap = sec.factor16Log.askPricing;
    expect(ap).toMatchObject({ logged: 4, priced: 2, unpriced: 2,
      upLogged: 1, upPriced: 1, upUnpriced: 0,
      downLogged: 2, downPriced: 1, downUnpriced: 1,
      noDirection: 1, upAskStored: 4, downAskStored: 2, bothAsksStored: 2 });
    // Unavailable row counted, excluded from paired Brier (B6.3).
    expect(sec.factor16Log.unavailable).toBe(1);
    expect(sec.factor16Log.primary.pairedN).toBe(3);
    expect(sec.coverageLog.askPricing).toMatchObject({ logged: 2, priced: 1, unpriced: 1,
      downLogged: 1, downPriced: 0, downUnpriced: 1, upPriced: 1, bothAsksStored: 1 });
    // Radar: late reading excluded from the pricing cohort.
    expect(sec.radarLog.askPricing).toMatchObject({ logged: 2, priced: 1, unpriced: 1,
      downLogged: 2, downPriced: 1, downUnpriced: 1, upLogged: 0 });
    expect(sec.radarLog.askPricing.note).toContain("radar instant");
    // B6.4: stripping asks changes nothing but askPricing.
    const strip = (rows: Record<string, unknown>[]) =>
      rows.map(({ marketAskUp: _u, marketAskDown: _d, ...rest }) => rest);
    const secNoAsks = __test.computeAggregateSections(
      [] as never, [] as never, strip(radar) as never, [] as never,
      strip(coverage) as never, strip(f16) as never);
    expect(secNoAsks.record).toEqual(sec.record);
    expect(secNoAsks.factor16Log.primary).toEqual(sec.factor16Log.primary);
    expect(secNoAsks.coverageLog.primary).toEqual(sec.coverageLog.primary);
    expect(secNoAsks.radarLog.brierLens).toBe(sec.radarLog.brierLens);
    expect(secNoAsks.factor16Log.askPricing.priced).toBe(0);
  });
});
