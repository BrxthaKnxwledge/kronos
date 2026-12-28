/* Space-parity adapter (2026-12-28): the GitHub/standalone server keeps
   its K0-K6 hardened getState; the client renders the exact Kronos Space
   UI. This maps repo state into the Space shape using only repo data.
   Space-only shadow logs (coverage / factor-16 / factor-4 separate
   tables) are honestly empty here — never imported from the Space,
   records never merged. M9/M10 map from methodology_shadow_log
   aggregates already in getState. Brain/record values pass through
   untouched; allEpochs is the pooled since-creation headline the owner
   directed, breakdowns stay separate. */
import type { ApiResponse } from "./api";
import type { api } from "./api";

export type RawState = ApiResponse<typeof api, "getState">;
type Stratum = RawState["record"]["onTime"];

export type CohortStats = {
  recorded: number; graded: number; missed: number;
  right: number; wrong: number; pending: number;
  trades: number; tradeWins: number; tradeLosses: number;
  pnl: number; brier: number | null; brierN: number;
};
const cohort = (s: Stratum, missed = 0): CohortStats => ({
  recorded: s.recorded, graded: s.right + s.wrong, missed,
  right: s.right, wrong: s.wrong, pending: s.pending,
  trades: s.trades, tradeWins: s.tradeWins, tradeLosses: s.tradeLosses,
  pnl: s.pnl, brier: s.brier, brierN: s.brierN,
});
const emptyCohort = (): CohortStats => ({
  recorded: 0, graded: 0, missed: 0, right: 0, wrong: 0, pending: 0,
  trades: 0, tradeWins: 0, tradeLosses: 0, pnl: 0, brier: null, brierN: 0,
});
const combine = (a: CohortStats, b: CohortStats): CohortStats => {
  const brierN = a.brierN + b.brierN;
  return {
    recorded: a.recorded + b.recorded, graded: a.graded + b.graded,
    missed: a.missed + b.missed, right: a.right + b.right, wrong: a.wrong + b.wrong,
    pending: a.pending + b.pending, trades: a.trades + b.trades,
    tradeWins: a.tradeWins + b.tradeWins, tradeLosses: a.tradeLosses + b.tradeLosses,
    pnl: Math.round((a.pnl + b.pnl) * 100) / 100,
    brier: brierN > 0 && a.brier != null && b.brier != null
      ? (a.brier * a.brierN + b.brier * b.brierN) / brierN
      : (a.brier ?? b.brier),
    brierN,
  };
};

export type AskPricing = {
  cohort: string; logged: number; priced: number; unpriced: number;
  upLogged: number; upPriced: number; upUnpriced: number;
  downLogged: number; downPriced: number; downUnpriced: number;
  noDirection: number; upAskStored: number; downAskStored: number;
  bothAsksStored: number; note: string;
};
const emptyAskPricing = (note: string): AskPricing => ({
  cohort: "standalone", logged: 0, priced: 0, unpriced: 0,
  upLogged: 0, upPriced: 0, upUnpriced: 0, downLogged: 0, downPriced: 0,
  downUnpriced: 0, noDirection: 0, upAskStored: 0, downAskStored: 0,
  bothAsksStored: 0, note,
});

export type Batch4Log = {
  shadowVersion: string; excludedOlderVersion: number;
  logged: number; available: number; unavailable: number;
  graded: number; pending: number; lateLogged: number; lateGraded: number;
  primary: {
    logged: number; available: number; unavailable: number;
    graded: number; pending: number; pairedN: number;
    brierLiveUncapped: number | null; brierShadowUncapped: number | null;
    deltaShadowMinusLive: number | null; brierLiveCapped: number | null;
    brierShadowCapped: number | null; pairedMarketN: number;
    brierLiveMarketSubset: number | null; brierShadowMarketSubset: number | null;
    brierMarket: number | null; directionFlips: number; quietLogged: number;
  };
  coverage: { n: number; minPct: number | null; medianPct: number | null; meanPct: number | null; maxPct: number | null; buckets: Array<{ label: string; count: number }> };
  askPricing: AskPricing; note: string;
};
const emptyBatch4 = (note: string): Batch4Log => ({
  shadowVersion: "standalone-none", excludedOlderVersion: 0,
  logged: 0, available: 0, unavailable: 0, graded: 0, pending: 0,
  lateLogged: 0, lateGraded: 0,
  primary: {
    logged: 0, available: 0, unavailable: 0, graded: 0, pending: 0, pairedN: 0,
    brierLiveUncapped: null, brierShadowUncapped: null, deltaShadowMinusLive: null,
    brierLiveCapped: null, brierShadowCapped: null, pairedMarketN: 0,
    brierLiveMarketSubset: null, brierShadowMarketSubset: null, brierMarket: null,
    directionFlips: 0, quietLogged: 0,
  },
  coverage: { n: 0, minPct: null, medianPct: null, meanPct: null, maxPct: null, buckets: [] },
  askPricing: emptyAskPricing(note), note,
});

const STANDALONE_NOTE =
  "Standalone GitHub record: this shadow is collected in the Kronos Space only; no rows are imported or merged here, so this panel honestly shows zero.";

export function adaptState(raw: RawState) {
  const onTime = cohort(raw.record.onTime);
  const late = cohort(raw.record.late);
  const allEpochs = combine(onTime, late);
  allEpochs.missed = raw.scheduler.missedCount;
  const meth = raw.methodology.shadows;
  const m9 = meth.find((s) => s.kind.includes("m9") || s.kind.includes("settlement"));
  const m10 = meth.find((s) => s.kind.includes("m10") || s.kind.includes("sign"));
  const fromMeth = (s: typeof m9, note: string): Batch4Log => {
    if (!s) return emptyBatch4(note);
    const log = emptyBatch4(note);
    log.shadowVersion = s.cohort;
    log.logged = s.logged; log.available = s.logged; log.graded = s.graded;
    log.pending = Math.max(0, s.logged - s.graded);
    log.primary = {
      ...log.primary, logged: s.logged, available: s.logged, graded: s.graded,
      pending: log.pending, pairedN: s.brierN,
      brierLiveUncapped: s.brierBrain, brierShadowUncapped: s.brierShadow,
      deltaShadowMinusLive: s.brierShadow != null && s.brierBrain != null
        ? s.brierShadow - s.brierBrain : null,
      pairedMarketN: s.brierMarket != null ? s.brierN : 0,
      brierMarket: s.brierMarket,
    };
    return log;
  };
  const brain = raw.brain ? {
    ...raw.brain,
    quiet: { ...raw.brain.quiet, failClosed: raw.brain.quiet.hmmUnderflow },
    quality: {
      ok: raw.brain.coverage.ok,
      reasons: raw.brain.coverage.reasons,
      freshConstituents: raw.brain.coverage.freshSpots,
      candleCount: raw.brain.coverage.candleCount,
      candleAgeSec: null, returns60: 0,
      availableBaseWeight: raw.brain.coverage.availableWeightPct,
      totalBaseWeight: 100,
    },
    coverageShadow: null as null | { probUp: number; cappedProbUp: number; direction: string; probDir: number; coveragePct: number; availableNonF1Weight: number; totalNonF1Weight: number; adjScore: number; scaledAdjScore: number },
    factor16Shadow: null as null | { available: boolean; unavailableReason: string | null; probUp: number | null; cappedProbUp: number | null; direction: string | null; probDir: number | null; coveragePct: number; availableNonF1Weight: number; totalNonF1Weight: number; adjScore: number; shadowAdjScore: number | null; factor16Score: number | null; factor16Available: boolean },
    factor4CoverageShadow: null as null | { available: boolean; unavailableReason: string | null; probUp: number | null; cappedProbUp: number | null; direction: string | null; probDir: number | null; coveragePct: number; availableNonF1Weight: number; totalNonF1Weight: number; adjScore: number; shadowAdjScore: number | null; factor4LiveScore: number | null; factor4ShadowScore: number | null; factor4Available: boolean; priorSnapshotId: number | null; priorSnapshotAgeSec: number | null; shadowAvailableBaseWeight: number; coverageFloor: number },
    settlementShadow: raw.brain.shadows.settlement ? {
      available: true, unavailableReason: null,
      probUp: raw.brain.shadows.settlement.probUp,
      cappedProbUp: Math.min(raw.brain.shadows.settlement.probUp, 100),
      direction: raw.brain.shadows.settlement.direction,
      probDir: raw.brain.shadows.settlement.direction === "UP"
        ? raw.brain.shadows.settlement.probUp : 100 - raw.brain.shadows.settlement.probUp,
      coveragePct: raw.brain.coverage.availableWeightPct,
      forecastAvg: raw.brain.shadows.settlement.forecastAvg,
      tauEffSec: null as number | null, sigmaAvgPct: null as number | null, driftPctMin: null as number | null,
      lockedPrintsEst: null as number | null, lockedAvgEst: null as number | null, spreadUsd: null as number | null,
    } : null,
    signcheckShadow: raw.brain.shadows.signs ? {
      available: true, unavailableReason: null,
      probUp: raw.brain.shadows.signs.probUp,
      cappedProbUp: Math.min(raw.brain.shadows.signs.probUp, 100),
      direction: raw.brain.shadows.signs.direction,
      probDir: raw.brain.shadows.signs.direction === "UP"
        ? raw.brain.shadows.signs.probUp : 100 - raw.brain.shadows.signs.probUp,
      coveragePct: raw.brain.coverage.availableWeightPct,
      liveBuyersPct: raw.brain.buyersPct,
      correctedBuyersPct: raw.brain.shadows.signs.buyersPctCorrected,
      corrections: [] as Array<{ rank: number; liveScore: number | null; correctedScore: number | null }>, rssToneLive: null as number | null, rssToneCorrected: null as number | null,
    } : null,
    hmmUnderflow: raw.brain.quiet.hmmUnderflow,
  } : null;
  const crossed = raw.window != null && raw.window.yesBid != null && raw.window.yesAsk != null
    && raw.window.yesBid > raw.window.yesAsk;
  return {
    ...raw,
    health: raw.operationalErrors.length ? raw.operationalErrors.join("; ") : null,
    spots: raw.spots.map((s) => ({ ...s, included: true, excludeReason: null as string | null })),
    brain,
    decision: raw.decision ? {
      ...raw.decision,
      edgeBasis: (raw.brain?.quiet.active ? "capped" : "uncapped") as "capped" | "uncapped",
      avgAsk: raw.decision.askDir, levelsUsed: 0,
      fillLabel: "standalone book", bookLevels: [] as Array<{ price: number; size: number }>,
    } : null,
    quietCounters: {
      ...raw.quietCounters,
      observations: raw.quietCounters.calls + raw.quietCounters.observing,
      lastCategory: raw.quietCounters.lastState,
      counterVersion: raw.quietCounters.cohort,
      updatedAt: raw.fetchedAt,
      definition: raw.quietCounters.label,
      passCadence: "server pass (standalone)",
      missedFlipQualifier: "flips between server passes can be missed",
      lastPassAt: raw.fetchedAt,
    },
    freshness: {
      active: raw.stale.isStale,
      reasons: raw.stale.isStale ? [`snapshot age ${raw.stale.snapshotAgeSec.toFixed(0)}s`] : [],
      snapshotAgeSec: raw.stale.snapshotAgeSec,
      tapeAgeSec: null, candleAgeSec: null,
      bookCrossed: crossed, kalshiCrossed: crossed,
      slowAgesMin: { liqData: null, liqNewest: null, stable: null, whaleSample: null, rss: null, gdelt: null },
    },
    missed: raw.scheduler.lastMissed && raw.window && raw.scheduler.lastMissed.ticker === raw.window.ticker
      ? { reason: "no call recorded for this window (standalone scheduler)" } : null,
    record: {
      ...raw.record,
      ...onTime,
      epoch: raw.methodology.era, epochLabel: "Methodology A era",
      brierDefinition: raw.record.brierLabel,
      eraBoundary: {
        epoch: raw.methodology.era, label: "Methodology A",
        firstTicker: null, firstOpenTime: null, note: raw.methodology.boundary,
      },
      late,
      priorEra: {
        epoch: "kronos29", label: "Prior kronos29",
        primary: cohort(raw.record.eras.priorKronos29), late: emptyCohort(),
        note: "Prior era separate, never pooled into era breakdowns; headline Record pools since creation by owner direction.",
      },
      books: {
        integerNewEra: {
          ...raw.record.books.integer, right: 0, wrong: 0, graded: 0, pending: 0,
        },
        fractionalLegacy: {
          ...raw.record.books.fractionalLegacy, right: 0, wrong: 0, graded: 0, pending: 0,
        },
        note: "Integer-contract book and fractional legacy book separate.",
      },
      epochs: [
        { epoch: "kronos29-methA", label: "Methodology A", primary: cohort(raw.record.eras.methodologyA), late: emptyCohort() },
        { epoch: "kronos29", label: "Prior kronos29", primary: cohort(raw.record.eras.priorKronos29), late: emptyCohort() },
        { epoch: "other", label: "Other legacy", primary: cohort(raw.record.eras.otherLegacy), late: emptyCohort() },
      ],
      allEpochsPrimary: onTime, allEpochsLate: late, allEpochs,
    },
    ledger: raw.ledger.map((r) => ({
      ...r,
      missedReason: r.status === "missed" ? "missed — no call recorded (standalone record)" : null as string | null,
    })),
    quietLog: {
      ...raw.quietLog,
      shadowVersion: "standalone", excludedOlderVersion: 0,
      primary: {
        entered: raw.quietLog.entered, graded: raw.quietLog.graded,
        brierN: raw.quietLog.brierN, brierUncapped: raw.quietLog.brierUncapped,
        brierCapped: raw.quietLog.brierCapped, brierMarket: raw.quietLog.brierMarket,
        wouldTrades: raw.quietLog.wouldTrades, wouldPnl: raw.quietLog.wouldPnl,
      },
      lateEntered: raw.quietLog.late.entered, lateGraded: raw.quietLog.late.graded,
    },
    radar: raw.radar ? {
      ...raw.radar,
      shadow12: { ...raw.radar.shadow12, neutral: Math.max(0, raw.radar.shadow12.available - raw.radar.shadow12.agreeing - raw.radar.shadow12.disagreeing) },
    } : null,
    radarLog: {
      ...raw.radarLog,
      shadowVersion: "standalone", excludedOlderVersion: 0,
      brierNFlip: raw.radarLog.brierFlipN, brierNLens: raw.radarLog.brierN,
      brierNWeather: raw.radarLog.brierN, brierNBrain: raw.radarLog.brierN,
      brierNMarket: raw.radarLog.brierN,
      askPricing: emptyAskPricing("Radar ask pricing counts are Space E2 evidence; standalone radar rows store asks from migration 0021 forward."),
      tau: { ...raw.radarLog.tau, shadowVersion: "standalone", excludedOlderVersion: 0 },
    },
    coverageLog: {
      shadowVersion: "standalone-none", excludedOlderVersion: 0,
      logged: 0, graded: 0, pending: 0, lateLogged: 0, lateGraded: 0,
      primary: emptyBatch4(STANDALONE_NOTE).primary,
      coverage: emptyBatch4(STANDALONE_NOTE).coverage,
      askPricing: emptyAskPricing(STANDALONE_NOTE), note: STANDALONE_NOTE,
    },
    factor16Log: emptyBatch4(STANDALONE_NOTE),
    factor4Log: emptyBatch4(STANDALONE_NOTE),
    settlementLog: fromMeth(m9, "M9 settlement-shaped shadow (standalone methodology log). Weight 0."),
    signcheckLog: {
      ...fromMeth(m10, "M10 corrected-signs shadow (standalone methodology log). Weight 0."),
      review: {
        threshold: raw.methodology.m10Review.reviewAtN,
        pairedN: raw.methodology.m10Review.pairedN,
        reviewReady: raw.methodology.m10Review.reviewDue,
        status: (raw.methodology.m10Review.reviewDue ? "review-ready" : "collecting") as "collecting" | "review-ready",
        brierBrain: raw.methodology.m10Review.brierBrain,
        brierShadow: raw.methodology.m10Review.brierShadow,
        deltaShadowMinusBrain: raw.methodology.m10Review.deltaShadowMinusBrain,
        pairedMarketN: raw.methodology.m10Review.brierMarket != null ? raw.methodology.m10Review.pairedN : 0,
        brierMarket: raw.methodology.m10Review.brierMarket,
        brierBrainMarketSubset: null, brierShadowMarketSubset: null,
        deltaShadowMinusMarket: raw.methodology.m10Review.deltaShadowMinusMarket,
        afterFee: {
          pricedN: raw.methodology.m10Review.afterFee.n, unpricedN: 0,
          shadowTrades: raw.methodology.m10Review.afterFee.trades,
          shadowPnl: raw.methodology.m10Review.afterFee.pnl,
          brainTrades: 0, brainPnl: 0, note: raw.methodology.m10Review.afterFee.label,
        },
        promotion: "No auto-promote; owner approval required.",
      },
    },
  };
}
export type State = ReturnType<typeof adaptState>;
