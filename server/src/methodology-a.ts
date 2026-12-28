// Methodology A batch (audit 2026-12-28: M5/M8/M9/M10/M18/L1/L2).
//
// Prospective era/cohort boundary. History is never rewritten: rows recorded
// before this boundary keep their brain/gate tags and values exactly as
// recorded; rows from the first lock under this code carry the new era tag.
// The boundary timestamp is when this batch was directed/started from main
// 3ad6497; the exact shipping commit is named in the delivery report and in
// METHODOLOGY-A.md once committed (a commit cannot contain its own hash).
export const METHODOLOGY_A_BOUNDARY_ISO = "2026-12-28T15:08:29.000Z";
export const METHODOLOGY_A_BASE_COMMIT = "3ad6497";
export const BRAIN_ERA = "kronos29-mA-2026-12-28";
export const BRAIN_ERA_LABEL =
  "29-factor brain · Methodology A era (M8 HMM-underflow WAIT + L1 exact direction, from 2026-12-28)";
export const SETTLEMENT_SHADOW_VERSION = "m9-settlement-shaped-shadow-2026-12-28";
export const SIGN_SHADOW_VERSION = "m10-corrected-signs-shadow-2026-12-28";
export const QUIET_COUNTER_VERSION = "m18-server-quiet-counters-2026-12-28";
export const LIFETIME_SCOPE_LABEL =
  "Lifetime aggregates — all recorded rows, no rolling window / no rolloff";
export const HEADLINE_BRIER_LABEL =
  "Headline Brier: lifetime on-time minute-5 displayed (Quiet-capped) probUp vs official result";
export const PAIRED_BRIER_LABEL =
  "Paired comparator Brier: same displayed (Quiet-capped) probUp definition, paired subset with a same-instant market mid (n labeled) — not a second brain Brier definition";

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** L1 display rounding: half-up to 1 decimal (49.95 -> 50.0), float-safe. */
export function roundHalfUp1(x: number): number {
  if (!Number.isFinite(x)) return x;
  const sign = x < 0 ? -1 : 1;
  return sign * Math.floor(Math.abs(x) * 10 + 0.5 + 1e-9) / 10;
}

/**
 * L1: direction is decided by the EXACT probability, display is half-up.
 * Exact 49.96% is DOWN even though it displays 50.0; exact 50.04% is UP
 * displaying 50.0. Rounding never flips the recorded direction.
 */
export function directionFromExact(probUpExact: number): {
  direction: "UP" | "DOWN";
  probUpDisplay: number;
  probDirDisplay: number;
  probDirExact: number;
} {
  const direction = probUpExact >= 50 ? "UP" : "DOWN";
  const probDirExact = direction === "UP" ? probUpExact : 100 - probUpExact;
  return {
    direction,
    probUpDisplay: roundHalfUp1(probUpExact),
    probDirDisplay: roundHalfUp1(probDirExact),
    probDirExact,
  };
}

// ---------- M8: HMM underflow ----------
export type HmmResult =
  | { ok: true; pDown: number; pChop: number; pUp: number; chopPct: number }
  | { ok: false; reason: "underflow" | "insufficient" | "non-finite" };

/**
 * 3-state Gaussian HMM forward filter (same states/transitions as the
 * original factor 10). M8: when a jump return makes every Gaussian
 * likelihood underflow to 0 in double precision, the posterior is UNKNOWN
 * (null chop) — never an all-zero posterior reading as chop 0% / "no chop"
 * in exactly the jump conditions the Quiet Zone exists for. Callers must
 * fail closed (Quiet WAIT, cap 58) on `underflow`. No silent log-space
 * rescue in this era: that would be a different estimator and needs its
 * own shadow evidence before it can move the call.
 */
export function hmmPosterior(returns: number[], sigma1m: number): HmmResult {
  if (returns.length < 60) return { ok: false, reason: "insufficient" };
  if (!Number.isFinite(sigma1m) || sigma1m <= 0 || returns.some((r) => !Number.isFinite(r))) {
    return { ok: false, reason: "non-finite" };
  }
  const tail = returns.slice(-60);
  const m = tail.reduce((a, v) => a + v, 0) / tail.length;
  const sd60 = Math.sqrt(tail.reduce((a, v) => a + (v - m) ** 2, 0) / tail.length);
  const mu = Math.max(sd60 * 0.55, 0.0002);
  const states = [
    { mean: -mu, sd: sigma1m * 1.25 },
    { mean: 0, sd: sigma1m * 0.7 },
    { mean: mu, sd: sigma1m * 1.25 },
  ];
  let post = [1 / 3, 1 / 3, 1 / 3];
  const trans = [[0.92, 0.06, 0.02], [0.05, 0.9, 0.05], [0.02, 0.06, 0.92]];
  for (const r of returns.slice(-90)) {
    const prior = [0, 1, 2].map((j) => post.reduce((a, p, i) => a + p * (trans[i]?.[j] ?? 0), 0));
    const like = states.map((st) => Math.exp(-((r - st.mean) ** 2) / (2 * st.sd ** 2)) / st.sd);
    const un = prior.map((p, j) => p * (like[j] ?? 0));
    const sum = un.reduce((a, b) => a + b, 0);
    // M8: all-zero / non-finite normalizer = underflow, posterior unknown.
    if (!(sum > 0) || !Number.isFinite(sum) || un.some((v) => !Number.isFinite(v))) {
      return { ok: false, reason: "underflow" };
    }
    post = un.map((v) => v / sum);
  }
  const [pDown = 0, pChop = 0, pUp = 0] = post;
  if (![pDown, pChop, pUp].every(Number.isFinite)) return { ok: false, reason: "non-finite" };
  return { ok: true, pDown, pChop, pUp, chopPct: pChop * 100 };
}

// ---------- M9: settlement-shaped shadow (weight 0) ----------
function phi(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x >= 0 ? 1 - p : p;
}

export type SettlementShadowInput = {
  spot: number;
  target: number;
  sigma1m: number;
  /** Minutes to close (may be fractional). */
  minsLeft: number;
  /**
   * Estimated average of the already-locked portion of the final 60s
   * (only inside the final minute). Null when locked prints cannot be
   * estimated with enough coverage — the shadow is then unavailable,
   * never invented from current spot.
   */
  lockedAvgEst: number | null;
  /** Seconds of the final minute already locked (0 before it). */
  lockedSecs: number;
  /** Fraction of locked seconds with an observed proxy print, 0..1. */
  lockedCoverage: number | null;
};

export type SettlementShadow = {
  /** P(final-60s average >= target), 0..1. */
  pUp: number;
  forecastAvg: number;
  lockedSecs: number;
  lockedCoverage: number | null;
  stratum: string;
};

/**
 * Settlement-shaped probability: the outcome is the final-60s AVERAGE, not
 * the close print. Before the final minute the average's variance-time is
 * T - 2/3 minutes. Inside the final minute the locked portion contributes
 * its (estimated) locked average at weight lockedSecs/60 and only the
 * remaining h seconds are random, with variance-time h^3/3 (h in minutes)
 * for the remaining integral — a spot that has crossed the target can
 * still lose the average, and locked prints are not assumed to equal
 * current spot. Returns null when inputs are invalid or locked-print
 * coverage inside the final minute is below 50%.
 */
export function settlementShadowProb(inp: SettlementShadowInput): SettlementShadow | null {
  const { spot, target, sigma1m, minsLeft } = inp;
  if (![spot, target, sigma1m, minsLeft].every(Number.isFinite)
    || spot <= 0 || target <= 0 || sigma1m <= 0 || minsLeft < 0) return null;
  const secsLeft = minsLeft * 60;
  const stratum = secsLeft > 60
    ? (minsLeft <= 10.5 && minsLeft >= 8.5 ? "minute-5 baseline" : "pre-final")
    : secsLeft > 45 ? "60-45s"
    : secsLeft > 30 ? "45-30s"
    : secsLeft > 15 ? "30-15s"
    : secsLeft >= 5 ? "15-5s"
    : "<5s excluded";
  if (secsLeft > 60) {
    const effT = Math.max(minsLeft - 2 / 3, 1e-9);
    const z = Math.log(spot / target) / (sigma1m * Math.sqrt(effT));
    return { pUp: clamp(phi(z), 0.001, 0.999), forecastAvg: spot, lockedSecs: 0, lockedCoverage: null, stratum };
  }
  const lockedSecs = clamp(inp.lockedSecs, 0, 60);
  if (lockedSecs > 0) {
    if (inp.lockedAvgEst == null || !Number.isFinite(inp.lockedAvgEst) || inp.lockedAvgEst <= 0) return null;
    if (inp.lockedCoverage == null || inp.lockedCoverage < 0.5) return null;
  }
  const hMin = Math.max(secsLeft, 0) / 60;
  const forecastAvg = lockedSecs > 0 && inp.lockedAvgEst != null
    ? (lockedSecs * inp.lockedAvgEst + Math.max(secsLeft, 0) * spot) / 60
    : spot;
  if (secsLeft <= 0) {
    return {
      pUp: forecastAvg >= target ? 0.999 : 0.001,
      forecastAvg, lockedSecs, lockedCoverage: inp.lockedCoverage, stratum,
    };
  }
  const effT = Math.max((hMin ** 3) / 3, 1e-9);
  const z = Math.log(forecastAvg / target) / (sigma1m * Math.sqrt(effT));
  return { pUp: clamp(phi(z), 0.001, 0.999), forecastAvg, lockedSecs, lockedCoverage: inp.lockedCoverage, stratum };
}

/**
 * Locked-average estimate from proxy trade prints inside the final minute:
 * last print price per elapsed second, averaged over covered seconds.
 * Coverage is covered/locked seconds. This is a Coinbase-print proxy for
 * BRTI prints, labeled as such wherever it is shown/logged.
 */
export function lockedAvgFromPrints(
  prints: Array<{ price: number; time: number }>,
  finalMinuteStartMs: number,
  nowMs: number,
): { lockedAvgEst: number | null; lockedSecs: number; lockedCoverage: number | null } {
  const lockedSecs = clamp((nowMs - finalMinuteStartMs) / 1000, 0, 60);
  if (lockedSecs <= 0) return { lockedAvgEst: null, lockedSecs: 0, lockedCoverage: null };
  const bySecond = new Map<number, number>();
  for (const p of prints) {
    if (!Number.isFinite(p.price) || p.price <= 0 || !Number.isFinite(p.time)) continue;
    if (p.time < finalMinuteStartMs || p.time > nowMs) continue;
    bySecond.set(Math.floor((p.time - finalMinuteStartMs) / 1000), p.price);
  }
  const covered = bySecond.size;
  const coverage = covered / Math.max(1, Math.ceil(lockedSecs));
  if (!covered) return { lockedAvgEst: null, lockedSecs, lockedCoverage: 0 };
  const avg = [...bySecond.values()].reduce((a, v) => a + v, 0) / covered;
  return { lockedAvgEst: avg, lockedSecs, lockedCoverage: clamp(coverage, 0, 1) };
}

// ---------- M10: verified trade-side semantics ----------
/**
 * Coinbase Exchange REST trades: `side` is the MAKER order side
 * (docs.cdp.coinbase.com get-product-trades, checked 2026-12-28: "A buy
 * side indicates a down-tick because the maker was a buy order"). Taker
 * side is therefore the opposite. The live brain historically read it as
 * taker side, inverting Coinbase flow in factors 5/13/15/17 and buyers%;
 * the correction runs as a weight-0 shadow only in this batch — the brain
 * does not change on a sign fix without prospective evidence (owner
 * decision). Kraken spot trade side is the taker side (Kraken docs,
 * spot WS v2 trade channel); OKX market trades side is the taker side.
 * Kraken REST b/s is treated as the same taker convention — documented as
 * an assumption in METHODOLOGY-A.md, not separately proven for REST.
 */
export function coinbaseTakerSide(makerSide: string): "buy" | "sell" | null {
  if (makerSide === "sell") return "buy";
  if (makerSide === "buy") return "sell";
  return null;
}

export function signedFlowImbalance(
  trades: Array<{ side: string; size: number }>,
  takerSideOf: (side: string) => "buy" | "sell" | null,
): { buyVol: number; sellVol: number; imbalance: number | null; buyPct: number | null } {
  let buyVol = 0, sellVol = 0;
  for (const t of trades) {
    if (!Number.isFinite(t.size) || t.size <= 0) continue;
    const side = takerSideOf(t.side);
    if (side === "buy") buyVol += t.size;
    else if (side === "sell") sellVol += t.size;
  }
  const total = buyVol + sellVol;
  return {
    buyVol, sellVol,
    imbalance: total > 0 ? (buyVol - sellVol) / total : null,
    buyPct: total > 0 ? buyVol / total : null,
  };
}

/** M10 RSS correction: word-boundary tone (no "ban" in "bank"), no future-dated items. */
export const RSS_BULL_WORDS = [
  "rally", "surge", "soar", "record high", "inflow", "approval", "approved",
  "gains", "jump", "climb", "bullish", "adoption", "breakout", "all-time high",
  "buying", "accumulation", "accumulating",
] as const;
export const RSS_BEAR_WORDS = [
  "crash", "plunge", "outflow", "hack", "ban", "lawsuit", "selloff", "sell-off",
  "fear", "slump", "decline", "drop", "falls", "bearish", "liquidation",
  "bankrupt", "fraud", "warning",
] as const;

function wordBoundaryHit(titleLower: string, phrase: string): boolean {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![a-z])${escaped}(?![a-z])`).test(titleLower);
}

export function rssToneCorrected(
  items: Array<{ title: string; at: number }>,
  nowMs: number,
): { tone: number; count3h: number; countPrior9h: number } {
  const relevant = items.filter((i) => Number.isFinite(i.at) && i.at <= nowMs);
  const last3h = relevant.filter((i) => nowMs - i.at <= 3 * 3600_000);
  const prior9h = relevant.filter((i) => nowMs - i.at > 3 * 3600_000 && nowMs - i.at <= 12 * 3600_000);
  let sum = 0;
  for (const i of last3h) {
    const t = i.title.toLowerCase();
    const bull = RSS_BULL_WORDS.some((w) => wordBoundaryHit(t, w)) ? 1 : 0;
    const bear = RSS_BEAR_WORDS.some((w) => wordBoundaryHit(t, w)) ? 1 : 0;
    sum += bull - bear;
  }
  return {
    tone: last3h.length ? sum / last3h.length : 0,
    count3h: last3h.length,
    countPrior9h: prior9h.length,
  };
}

// ---------- M18: server Quiet counters (validated, canonical) ----------
export type QuietCounterState = {
  ticker: string;
  calls: number;
  observing: number;
  lastState: "calling" | "observing" | null;
};

export function validateQuietCounterState(v: unknown): QuietCounterState | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (typeof r.ticker !== "string" || !r.ticker || r.ticker.length > 100) return null;
  const count = (x: unknown) => typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 100_000;
  if (!count(r.calls) || !count(r.observing)) return null;
  if (r.lastState !== "calling" && r.lastState !== "observing" && r.lastState !== null) return null;
  return {
    ticker: r.ticker,
    calls: r.calls as number,
    observing: r.observing as number,
    lastState: r.lastState as QuietCounterState["lastState"],
  };
}

/**
 * One server observation of the canonical Quiet state for a window.
 * Counts transitions into calling / observing (first observation counts
 * once). Invalid prior state restarts from zero for that ticker — counts
 * are never taken from the client.
 */
export function nextQuietCounter(
  prev: unknown,
  ticker: string,
  quietActive: boolean,
): QuietCounterState {
  const valid = validateQuietCounterState(prev);
  const base: QuietCounterState = valid && valid.ticker === ticker
    ? valid
    : { ticker, calls: 0, observing: 0, lastState: null };
  const state = quietActive ? "observing" : "calling";
  if (base.lastState === state) return base;
  return state === "observing"
    ? { ...base, observing: base.observing + 1, lastState: state }
    : { ...base, calls: base.calls + 1, lastState: state };
}

// ---------- M5: lifetime aggregate helpers ----------
export function brierOf(
  rows: Array<{ probUp: number | null; result: string | null }>,
): { brier: number | null; n: number } {
  const usable = rows.filter((r) => r.probUp != null && Number.isFinite(r.probUp)
    && (r.result === "UP" || r.result === "DOWN"));
  if (!usable.length) return { brier: null, n: 0 };
  const mean = usable.reduce(
    (a, r) => a + ((r.probUp ?? 50) / 100 - (r.result === "UP" ? 1 : 0)) ** 2, 0,
  ) / usable.length;
  return { brier: Math.round(mean * 1000) / 1000, n: usable.length };
}
