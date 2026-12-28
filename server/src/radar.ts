// Kronos Radar suite — Flip Radar, Settlement Lens, Weather Ensemble,
// Scalp Radar, Shadow12. Adapted from KnxwledgeBot's radar shadows to
// Kronos's red/gold style and its existing live feeds.
//
// SHADOW / DISPLAY ONLY, WEIGHT 0: nothing here feeds the call. The brain
// is the original 29 factors alone (Extreme Equation v2 removed
// 2026-12-26); radar reads are computed from that 29-factor read (flip
// leader = brain direction), logged at minute 5, and Brier-graded against
// official settlement. Unavailable inputs are labeled unavailable, never
// invented. Radar never moves the call, $5 book, or graded record.
// clamp(NaN) stays NaN (K-BUG-01): computeRadar validates inputs finite
// up front and add() treats a non-finite score as unavailable.
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const r1 = (x: number) => Math.round(x * 10) / 10;
const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
function phi(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x >= 0 ? 1 - p : p;
}
const logit = (p: number) => Math.log(clamp(p, 0.005, 0.995) / (1 - clamp(p, 0.005, 0.995)));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const feeC = (priceC: number) => 0.07 * (priceC / 100) * (1 - priceC / 100) * 100;
// Shadow definition version (2026-12-27, safe fixes 7+9): weather bias
// cohort, final-minute variance, flip renormalization/definition,
// implicit max-pay, fee-inclusive scalp stake, stable RNG seed,
// Shadow12 neutral counts. New radar log rows carry this tag; v1 rows
// stay null and are never rewritten. Weight 0 throughout.
// Methodology A era (2026-12-28): live comparator era changed
// (M8/L1/L2), so new radar rows carry v3 and aggregates never pool
// pre-era rows. Scalp plan contracts are integer with fees rounded
// up (L2); radar remains shadow/display weight 0.
export const RADAR_SHADOW_VERSION = "radar-shadow-v3";
// Max-pay solves p = prob - feeC(p) - 5 implicitly (K-BUG-31): the fee
// belongs at the max-pay price, not at the current ask.
const maxPayFor = (probPct: number) => {
  let p = probPct - 5;
  for (let i = 0; i < 6; i++) p = probPct - feeC(clamp(p, 0.5, 99.5)) - 5;
  return r1(p);
};
const fmt$ = (x: number) => "$" + x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed$ = (x: number) => (x >= 0 ? "+" : "−") + fmt$(Math.abs(x));

export type RadarFactor = { name: string; available: boolean; detail: string; score: number; contribution: number };
export type KalshiNear = {
  yesNear: number; noNear: number; imbalance: number | null;
  yesWall: { priceCents: number; size: number } | null;
  noWall: { priceCents: number; size: number } | null;
} | null;

export type RadarInput = {
  seed: string;
  direction: "UP" | "DOWN";
  uncappedProbUp: number;
  uncappedProbDir: number;
  quietActive: boolean;
  spot: number;
  target: number;
  minsLeft: number;
  elapsedMin: number;
  closes: number[];
  sigma1m: number;
  buyersPct: number | null;
  chopPct: number | null;
  factors: { rank: number; name: string; score: number | null; status: string }[];
  spots: { name: string; price: number }[];
  yesAsk: number | null; yesBid: number | null; noAsk: number | null; noBid: number | null;
  kalshiNear: KalshiNear;
  graded: { direction: string | null; probDir: number | null; result: string | null }[];
};

export type SettlementLens = {
  approx: number; approxVsCoinbaseUsd: number | null; divergenceUsd: number | null;
  coverage: string; unavailable: string[];
  forecastAvg: number; forecastAvgVsTargetUsd: number;
  upPct: number; side: "UP" | "DOWN"; confPct: number; divergencePts: number;
  secsToSettlementMinute: number;
  tauEff: {
    upPct: number; side: "UP" | "DOWN"; confPct: number;
    secsLeft: number; tauEffSec: number; sdPct: number; legacySdPct: number;
    stratum: string; lockedPrintsEst: number | null; lockedWeightPct: number | null;
    divergencePts: number; note: string;
  };
  finalMinute: null | {
    secsLeft: number; printsLockedEst: number; printsRemaining: number;
    lockedAvgEst: number; requiredRemainingAvg: number; requiredMoveUsd: number;
    flipPct: number; flipSide: "UP" | "DOWN"; leaderSide: "UP" | "DOWN"; note: string;
  };
};
export type FlipRadar = {
  leaderSide: "UP" | "DOWN"; flipSide: "UP" | "DOWN";
  flipBy11Pct: number | null; flipSettlePct: number;
  level: "Watch" | "High" | "Severe";
  causes: RadarFactor[]; factors: RadarFactor[]; unavailable: string[];
  coveragePct: number;
  oppositeAskC: number | null; maxPayC: number; evC: number | null;
  valueWindow: string; valueNote: string;
};
export type Weather = {
  paths: number; upPct: number; side: "UP" | "DOWN"; confPct: number; divergencePts: number;
  scenarios: { name: string; weightPct: number; paths: number; upPct: number; medianAvg: number; note: string }[];
  cone: { p10: number; p25: number; p50: number; p75: number; p90: number; width80Usd: number; spreadLabel: string; confCapPct: number };
  nowcast: { vel1PctMin: number | null; vel3PctMin: number | null; vel5PctMin: number | null; accelPctMin: number | null; crossEtaMin: number | null; note: string };
  assimilation: { price: number; vsTargetUsd: number; spreadUsd: number | null; qualityPct: number; note: string };
  analog: { upPct: number | null; n: number; note: string };
  bias: { bucket: string; n: number; appliedBiasPts: number; correctedUpPct: number; note: string };
  regime: { label: string; drivers: string[] };
  warning: { level: string; flipPct: number; note: string };
  value: { askC: number | null; maxPayC: number; evC: number | null; note: string };
};
export type ScalpSide = {
  side: "UP" | "DOWN"; fairPct: number; askC: number | null; bidC: number | null;
  spreadC: number | null; edgeC: number | null; targetC: number | null; stopC: number | null;
  breakevenMoveC: number | null; score: number; reasons: string[]; blockers: string[];
};
export type ScalpRadar = {
  state: "OPEN" | "WATCH" | "NO SCALP"; pick: ScalpSide | null; sides: ScalpSide[];
  windowBlockers: string[]; timeStopNote: string; note: string;
  plan: null | { side: string; entryAskC: number; targetC: number; stopC: number; stakeUsd: number; contracts: number; profitAtTargetUsd: number; lossAtStopUsd: number; rewardRisk: number | null };
};
export type Shadow12 = {
  rows: { name: string; source: string; score: number | null; status: string; agrees: boolean | null }[];
  available: number; agreeing: number; disagreeing: number; neutral: number; verdict: string;
};
export type Radar = { flip: FlipRadar; lens: SettlementLens; weather: Weather; scalp: ScalpRadar; shadow12: Shadow12; shadowVersion: string };

function hashSeed(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function computeRadar(inp: RadarInput): Radar | null {
  // Finite-input gate (K-BUG-01): malformed values yield no radar read
  // (labeled unavailable in UI), never NaN probabilities in state/logs.
  const closes = inp.closes.filter((c) => isFinite(c) && c > 0);
  const spots = inp.spots.filter((x) => isFinite(x.price) && x.price > 0);
  const { spot, target, minsLeft, sigma1m } = inp;
  if (!isFinite(spot) || spot <= 0 || !isFinite(target) || target <= 0
    || !isFinite(minsLeft) || minsLeft < 0 || !isFinite(sigma1m) || sigma1m <= 0
    || !isFinite(inp.uncappedProbUp) || !isFinite(inp.uncappedProbDir)) return null;
  inp = {
    ...inp, closes, spots,
    buyersPct: inp.buyersPct != null && isFinite(inp.buyersPct) ? inp.buyersPct : null,
    chopPct: inp.chopPct != null && isFinite(inp.chopPct) ? inp.chopPct : null,
    factors: inp.factors.map((f) => ({ ...f, score: f.score != null && isFinite(f.score) ? f.score : null })),
    graded: inp.graded.filter((g) => g.probDir == null || isFinite(g.probDir)),
  };
  const factor = (rank: number) => inp.factors.find((f) => f.rank === rank);
  const ret = (mins: number) => {
    const c = closes[closes.length - 1 - mins];
    return c ? Math.log(spot / c) : null;
  };
  const vel1 = ret(1), vel3 = ret(3), vel5 = ret(5);
  const velPerMin = vel3 != null ? vel3 / 3 : vel1 ?? 0;
  const accel = vel1 != null && vel3 != null ? vel1 - (vel3 - vel1) / 2 : null;
  const dist = spot - target;

  // ---------- Settlement Lens ----------
  const approx = spot; // constituent median (Kronos spot), BRTI approximation
  const cb = inp.spots.find((s) => s.name === "Coinbase");
  const spread = inp.spots.length >= 2
    ? Math.max(...inp.spots.map((s) => s.price)) - Math.min(...inp.spots.map((s) => s.price)) : null;
  const drift = clamp(velPerMin, -sigma1m * 1.5, sigma1m * 1.5);
  const forecastAvg = spot * Math.exp(drift * Math.max(minsLeft - 0.5, 0));
  const avgVarMins = Math.max(minsLeft - 1, 0) + 1 / 3;
  const sigmaAvg = Math.max(sigma1m * Math.sqrt(avgVarMins), 1e-6);
  const secsLeft = Math.max(0, Math.round(minsLeft * 60));
  let lensUp = r1(clamp(phi(Math.log(forecastAvg / target) / sigmaAvg) * 100, 0.5, 99.5));
  let finalMinute: SettlementLens["finalMinute"] = null;
  let lensForecastAvg = forecastAvg;
  if (secsLeft <= 60) {
    const printsLockedEst = clamp(60 - secsLeft, 0, 60);
    const printsRemaining = Math.max(60 - printsLockedEst, 0);
    // No stored 1-second BRTI prints server-side: locked average is a
    // labeled estimate from the current approx, never observed prints.
    const lockedAvgEst = approx;
    const requiredRemainingAvg = printsRemaining > 0
      ? (60 * target - lockedAvgEst * printsLockedEst) / printsRemaining : lockedAvgEst;
    const leaderSide: "UP" | "DOWN" = lockedAvgEst >= target ? "UP" : "DOWN";
    const sigmaRem = Math.max(sigma1m * Math.sqrt(Math.max(printsRemaining / 60, 0.001) / 3), 1e-6);
    const z = Math.log(Math.max(requiredRemainingAvg, 1) / approx) / sigmaRem;
    const pUp = printsRemaining > 0 ? clamp(1 - phi(z), 0.001, 0.999) : leaderSide === "UP" ? 0.999 : 0.001;
    lensUp = r1(pUp * 100);
    lensForecastAvg = (lockedAvgEst * printsLockedEst + approx * printsRemaining) / 60;
    finalMinute = {
      secsLeft, printsLockedEst, printsRemaining, lockedAvgEst,
      requiredRemainingAvg, requiredMoveUsd: requiredRemainingAvg - approx,
      flipPct: r1((leaderSide === "UP" ? 1 - pUp : pUp) * 100),
      flipSide: leaderSide === "UP" ? "DOWN" : "UP", leaderSide,
      note: `~${printsLockedEst} prints locked (estimated from current constituent median — observed 1s prints unavailable server-side, never presented as observed). Remaining ${printsRemaining} must average ${signed$(requiredRemainingAvg - target)} vs target to flip — price can cross the target and still lose the average.`,
    };
  }
  // Tau_eff lens (shadow, weight 0; 2026-12-26): exact Brownian variance
  // of the final-60s settlement average. Variance rate v = sigma1m^2/60
  // per second, T seconds to close:
  //   before the final minute (T > 60): Var = v * (T - 40)
  //   inside it (h = T <= 60, locked prints known):
  //     Var = v * h^3 / (3 * 60^2)
  // Continuous at T = 60 (20v both ways). Same forecastAvg (final-minute
  // locked average is the labeled estimate above — observed 1s prints
  // unavailable, never presented as observed); only variance differs.
  // NOTE: the live lens already uses avgVarMins = (T-40)/60 pre-final and
  // the required-remaining-average form inside, which is Tau_eff-
  // equivalent to first order — this shadow verifies that equivalence
  // with paired Brier by stratum. 29-factor brain/call unchanged.
  const tauSecsLeft = Math.max(0, minsLeft * 60);
  const tauEffSec = tauSecsLeft > 60 ? tauSecsLeft - 40 : (tauSecsLeft ** 3) / (3 * 60 ** 2);
  const tauSd = Math.max(sigma1m * Math.sqrt(tauEffSec / 60), 1e-6);
  const tauUp = r1(clamp(phi(Math.log(lensForecastAvg / target) / tauSd) * 100, 0.5, 99.5));
  const tauElapsedSec = 900 - tauSecsLeft;
  const tauStratum = tauElapsedSec >= 300 && tauElapsedSec < 390 ? "minute-5 baseline"
    : tauSecsLeft > 60 && tauSecsLeft <= 120 ? "120-60s pre-final"
    : tauSecsLeft > 45 && tauSecsLeft <= 60 ? "60-45s"
    : tauSecsLeft > 30 && tauSecsLeft <= 45 ? "45-30s"
    : tauSecsLeft > 15 && tauSecsLeft <= 30 ? "30-15s"
    : tauSecsLeft >= 5 && tauSecsLeft <= 15 ? "15-5s"
    : tauSecsLeft < 5 ? "<5s excluded" : "mid-window";
  const tauEff = {
    upPct: tauUp, side: (tauUp >= 50 ? "UP" : "DOWN") as "UP" | "DOWN",
    confPct: r1(tauUp >= 50 ? tauUp : 100 - tauUp),
    secsLeft: Math.round(tauSecsLeft * 10) / 10,
    tauEffSec: Math.round(tauEffSec * 100) / 100,
    sdPct: Math.round(tauSd * 100 * 10000) / 10000,
    legacySdPct: Math.round(sigmaAvg * 100 * 10000) / 10000,
    stratum: tauStratum,
    lockedPrintsEst: finalMinute?.printsLockedEst ?? null,
    lockedWeightPct: finalMinute ? Math.round((finalMinute.printsLockedEst / 60) * 100) : null,
    divergencePts: r1(tauUp - lensUp),
    note: "Tau_eff shadow (weight 0): Var = v(T-40) before the final minute, v*h^3/(3*60^2) inside it (v = sigma1m^2/60 per sec). Locked average is the labeled estimate — observed 1s prints unavailable. Paired Brier vs live lens / brain / market on identical windows by stratum; 29-factor call unchanged.",
  };
  const lens: SettlementLens = {
    approx,
    approxVsCoinbaseUsd: cb ? Math.round((approx - cb.price) * 100) / 100 : null,
    divergenceUsd: spread != null ? Math.round(spread * 100) / 100 : null,
    coverage: `${inp.spots.length} constituent venues (${inp.spots.map((s) => s.name).join(", ") || "none"}) in median approx`,
    unavailable: ["Bullish", "LMAX Digital", "observed 1s BRTI prints"],
    forecastAvg: lensForecastAvg,
    forecastAvgVsTargetUsd: Math.round((lensForecastAvg - target) * 100) / 100,
    upPct: lensUp,
    side: lensUp >= 50 ? "UP" : "DOWN",
    confPct: r1(lensUp >= 50 ? lensUp : 100 - lensUp),
    divergencePts: r1(lensUp - inp.uncappedProbUp),
    secsToSettlementMinute: Math.max(0, secsLeft - 60),
    tauEff,
    finalMinute,
  };

  // ---------- Weather Ensemble (10,000 seeded paths, 7 scenarios) ----------
  const trendZ = sigma1m > 0 ? velPerMin / sigma1m : 0;
  const chopW = inp.chopPct != null ? inp.chopPct / 100 : 0.4;
  const scenDef = [
    { name: "Trend continuation", mu: drift, volMult: 1, mrK: 0, jump: 0, w: 0.2 + Math.min(Math.abs(trendZ), 1) * 0.12, note: "recent velocity persists into the settlement average" },
    { name: "Mean reversion", mu: -Math.log(spot / target) / Math.max(minsLeft, 1) * 0.5, volMult: 0.9, mrK: 0.5, jump: 0, w: 0.14 + chopW * 0.1, note: "stretch vs target unwinds toward the average" },
    { name: "Chop / range", mu: 0, volMult: 0.65, mrK: 0.3, jump: 0, w: 0.12 + chopW * 0.18, note: "HMM chop regime — range-bound, average decides" },
    { name: "Breakout up", mu: Math.abs(drift) + sigma1m * 0.8, volMult: 1.5, mrK: 0, jump: 0.06, w: 0.09, note: "upside expansion / short-cover jump risk" },
    { name: "Breakout down", mu: -Math.abs(drift) - sigma1m * 0.8, volMult: 1.5, mrK: 0, jump: -0.06, w: 0.09, note: "downside expansion / liquidation jump risk" },
    { name: "Vol expansion", mu: drift * 0.5, volMult: 1.9, mrK: 0, jump: 0, w: 0.1, note: "realized vol regime shifts up, cone widens" },
    { name: "Quiet drift", mu: drift * 0.4, volMult: 0.5, mrK: 0.15, jump: 0, w: 0.12, note: "low-vol drift — settlement average hugs spot" },
  ];
  const wSum = scenDef.reduce((s, x) => s + x.w, 0);
  const TOTAL = 10000;
  // Stable window seed (K-BUG-45): common random numbers across polls, so
  // the ensemble probability cannot jump at a minute boundary from
  // resampling alone. Monte Carlo error at 10,000 paths is ~±0.5pt max.
  const rng = mulberry32(hashSeed(`${inp.seed}|radar-shadow-v3`));
  const gauss = () => {
    let u = 0, v = 0;
    while (!u) u = rng();
    while (!v) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  const allAvgs: number[] = [];
  let allocated = 0;
  const scenarios = scenDef.map((sc, i) => {
    const n = i === scenDef.length - 1 ? TOTAL - allocated : Math.round((sc.w / wSum) * TOTAL);
    allocated += n;
    const avgs: number[] = [];
    // Final-minute variance collapses tau-effectively (K-BUG-27): inside
    // the settlement minute Var = v*h^3/(3*60^2), and paths center on the
    // lens forecast average (locked prints = labeled estimate) instead
    // of spot, so the ensemble converges to the locked average like the
    // Lens/Tau shadows. Pre-final behavior is unchanged.
    const weatherVarMins = secsLeft <= 60 ? tauEffSec / 60 : avgVarMins;
    const sd = sigma1m * sc.volMult * Math.sqrt(weatherVarMins);
    const center = secsLeft <= 60 ? lensForecastAvg : spot;
    const muScale = secsLeft <= 60 ? Math.max(secsLeft, 0) / 60 : 1;
    for (let k = 0; k < n; k++) {
      let logAvg = Math.log(center) + sc.mu * Math.max(minsLeft - 0.5, 0) * (1 - sc.mrK * 0.5) * muScale + sd * gauss();
      if (sc.jump && rng() < 0.08) logAvg += sc.jump * sigma1m * 10 * Math.abs(gauss());
      const avg = Math.exp(logAvg);
      avgs.push(avg); allAvgs.push(avg);
    }
    avgs.sort((a, b) => a - b);
    return {
      name: sc.name, weightPct: r1((n / TOTAL) * 100), paths: n,
      upPct: r1((avgs.filter((a) => a >= target).length / Math.max(n, 1)) * 100),
      medianAvg: avgs[Math.floor(avgs.length / 2)] ?? spot, note: sc.note,
    };
  });
  allAvgs.sort((a, b) => a - b);
  const pct = (q: number) => allAvgs[clamp(Math.floor(q * allAvgs.length), 0, allAvgs.length - 1)] ?? spot;
  const weatherUp = r1((allAvgs.filter((a) => a >= target).length / TOTAL) * 100);
  const cone = { p10: pct(0.1), p25: pct(0.25), p50: pct(0.5), p75: pct(0.75), p90: pct(0.9) };
  const width80 = cone.p90 - cone.p10;
  // Analog: past candle stretches with similar 5m trend sign/magnitude,
  // outcome = sign of the following horizon return. Real candles only.
  let analogUp: number | null = null, analogN = 0;
  if (closes.length > 80 && vel5 != null) {
    const horizon = clamp(Math.round(minsLeft), 3, 15);
    let ups = 0;
    for (let i = 10; i + horizon < closes.length - 1; i++) {
      const past5 = Math.log((closes[i] ?? 0) / (closes[i - 5] ?? 1));
      if (Math.sign(past5) === Math.sign(vel5) && Math.abs(past5 - vel5) < sigma1m * 3) {
        analogN++;
        if ((closes[i + horizon] ?? 0) > (closes[i] ?? 0)) ups++;
      }
    }
    if (analogN >= 8) analogUp = r1((ups / analogN) * 100);
  }
  // Bias correction from Kronos's own graded record, shrunk n/(n+25), ±6 cap.
  const bucketLo = Math.floor(inp.uncappedProbDir / 10) * 10;
  const bucketRows = inp.graded.filter((g) => g.probDir != null && g.result && g.direction
    && Math.floor((g.probDir ?? 0) / 10) * 10 === bucketLo);
  const bucketWin = bucketRows.length
    ? bucketRows.filter((g) => g.direction === g.result).length / bucketRows.length * 100 : null;
  const rawBias = bucketWin != null ? bucketWin - mean(bucketRows.map((g) => g.probDir ?? 50)) : null;
  const appliedBias = rawBias != null
    ? clamp(rawBias * (bucketRows.length / (bucketRows.length + 25)), -6, 6) : 0;
  const correctedConf = clamp(inp.uncappedProbDir + appliedBias, 50.5, 99);
  const correctedUp = r1(inp.direction === "UP" ? correctedConf : 100 - correctedConf);
  const regimeLabel = inp.chopPct != null && inp.chopPct >= 55 ? "Chop"
    : Math.abs(trendZ) > 0.7 ? "Trend" : sigma1m >= 0.0006 ? "Volatile" : "Normal";
  const drivers: string[] = [];
  if (inp.chopPct != null) drivers.push(`HMM chop ${inp.chopPct.toFixed(0)}%`);
  drivers.push(`σ1m ${(sigma1m * 100).toFixed(3)}%/min`);
  if (vel3 != null) drivers.push(`3m velocity ${(vel3 * 100).toFixed(3)}%`);
  if (inp.quietActive) drivers.push("Quiet Zone active");
  const wAskRaw = weatherUp >= 50 ? inp.yesAsk : inp.noAsk;
  const wAskC = wAskRaw != null && wAskRaw > 0.001 && wAskRaw < 0.9995 ? r1(wAskRaw * 100) : null;
  const wConf = weatherUp >= 50 ? weatherUp : 100 - weatherUp;
  const weather: Weather = {
    paths: TOTAL, upPct: weatherUp, side: weatherUp >= 50 ? "UP" : "DOWN",
    confPct: r1(wConf), divergencePts: r1(weatherUp - inp.uncappedProbUp),
    scenarios,
    cone: {
      ...cone, width80Usd: Math.round(width80 * 100) / 100,
      spreadLabel: width80 < spot * 0.0012 ? "narrow" : width80 < spot * 0.0025 ? "moderate" : "wide",
      confCapPct: r1(clamp(100 - (width80 / Math.max(spot, 1)) * 4000, 58, 95)),
    },
    nowcast: {
      vel1PctMin: vel1 != null ? Math.round(vel1 * 100 * 1000) / 1000 : null,
      vel3PctMin: vel3 != null ? Math.round((vel3 / 3) * 100 * 1000) / 1000 : null,
      vel5PctMin: vel5 != null ? Math.round((vel5 / 5) * 100 * 1000) / 1000 : null,
      accelPctMin: accel != null ? Math.round(accel * 100 * 1000) / 1000 : null,
      crossEtaMin: velPerMin !== 0 && Math.sign(velPerMin) !== Math.sign(dist)
        ? Math.round(Math.abs(Math.log(spot / target) / velPerMin) * 10) / 10 : null,
      note: vel3 == null ? "Nowcast unavailable — candle history too short."
        : `Velocity ${velPerMin >= 0 ? "up" : "down"} ${(Math.abs(velPerMin) * 100).toFixed(3)}%/min${accel != null ? `, ${accel * velPerMin > 0 ? "accelerating" : "decelerating"}` : ""}. Storm track for the shadow ensemble.`,
    },
    assimilation: {
      price: approx, vsTargetUsd: Math.round(dist * 100) / 100,
      spreadUsd: spread != null ? Math.round(spread * 100) / 100 : null,
      qualityPct: Math.round(clamp(inp.spots.length / 4, 0, 1) * (spread != null && spread > 40 ? 70 : 100)),
      note: `Assimilated constituent median ${fmt$(approx)} (${inp.spots.length} venues${spread != null ? `, spread ${fmt$(spread)}` : ""}).`,
    },
    analog: {
      upPct: analogUp, n: analogN,
      note: analogUp != null
        ? `Endpoint analog (not settlement-average): ${analogN} overlapping similar 5m-trend candle stretches (effective n smaller), ${(analogUp).toFixed(1)}% ended higher ~${clamp(Math.round(minsLeft), 3, 15)}m later; exact ties count as not-up.`
        : `Endpoint analog unavailable — only ${analogN} similar candle stretches (needs 8+), never invented.`,
    },
    bias: {
      bucket: `${bucketLo}–${bucketLo + 10}%`, n: bucketRows.length,
      appliedBiasPts: Math.round(appliedBias * 10) / 10, correctedUpPct: correctedUp,
      note: bucketRows.length
        ? `Kronos29 minute-5 uncapped graded record in the ${bucketLo}–${bucketLo + 10}% bucket: n=${bucketRows.length}, shrunk bias ${appliedBias >= 0 ? "+" : ""}${appliedBias.toFixed(1)}pts (cap ±6; corrected confidence floored at 50.5, so a negative bias cannot cross 50). Late, capped-only, and other-epoch rows are excluded.`
        : "Bias correction unavailable — no Kronos29 minute-5 uncapped graded calls in this confidence bucket yet. Applied 0, never invented.",
    },
    regime: { label: regimeLabel, drivers },
    warning: { level: "Watch", flipPct: 0, note: "" }, // filled after Flip Radar
    value: {
      askC: wAskC,
      maxPayC: maxPayFor(wConf),
      evC: wAskC != null ? r1((wConf / 100) * (100 - wAskC) - (1 - wConf / 100) * wAskC - feeC(wAskC)) : null,
      note: wAskC == null ? "No usable ask on the ensemble side."
        : wAskC <= maxPayFor(wConf)
          ? `Ensemble side ask ${wAskC.toFixed(1)}¢ inside max ${maxPayFor(wConf).toFixed(1)}¢ (fee solved at max-pay price) — ensemble value window.`
          : `Ensemble side ask ${wAskC.toFixed(1)}¢ above max ${maxPayFor(wConf).toFixed(1)}¢ (fee solved at max-pay price) — no ensemble value.`,
    },
  };

  // ---------- Flip Radar ----------
  const leaderSide = inp.direction;
  const flipSide: "UP" | "DOWN" = leaderSide === "UP" ? "DOWN" : "UP";
  const flipSign = leaderSide === "UP" ? -1 : 1;
  const toFlip = (upScore: number) => (leaderSide === "UP" ? -upScore : upScore);
  const factors: RadarFactor[] = [];
  const add = (name: string, available: boolean, detail: string, score: number, weight: number) => {
    const ok = available && isFinite(score);
    const s = ok ? clamp(score, -1, 1) : 0;
    available = ok;
    factors.push({ name, available, detail, score: Math.round(s * 100) / 100, contribution: Math.round(s * weight * 1000) / 1000 });
  };
  const distMult = Math.abs(Math.log(spot / target)) / Math.max(sigma1m * Math.sqrt(Math.max(minsLeft, 0.25)), 1e-9);
  const touchP = clamp(2 * phi(-distMult), 0, 1) * 100;
  add("Distance vs volatility/time", true,
    `${fmt$(Math.abs(dist))} from target · ${distMult.toFixed(2)}σ of remaining move · touch ${touchP.toFixed(1)}% · ${minsLeft.toFixed(1)}m left`,
    clamp(0.62 - distMult * 0.55 + (Math.sign(dist) !== (leaderSide === "UP" ? 1 : -1) ? 0.35 : 0) + (minsLeft > 8 ? 0.08 : 0), -0.7, 0.95), 0.34);
  if (vel3 != null) {
    const zVel = (flipSign * vel3) / Math.max(sigma1m * Math.sqrt(3), 1e-9);
    add("Velocity (3m)", true, `${(vel3 * 100).toFixed(3)}% in 3m (${zVel >= 0 ? "toward" : "away from"} flip, z ${zVel.toFixed(2)})`, Math.tanh(zVel * 0.65), 0.22);
  } else add("Velocity (3m)", false, "unavailable — candle history too short", 0, 0.22);
  if (accel != null) {
    const zAcc = (flipSign * accel) / Math.max(sigma1m, 1e-9);
    add("Acceleration (1m vs prior)", true, `${(accel * 100).toFixed(3)}%/min change (${zAcc >= 0 ? "speeding toward" : "slowing / away from"} flip)`, Math.tanh(zAcc * 0.55), 0.14);
  } else add("Acceleration (1m vs prior)", false, "unavailable — candle history too short", 0, 0.14);
  const f13 = factor(13), f17 = factor(17);
  if (inp.buyersPct != null || f13?.score != null) {
    const flowUp = clamp(((inp.buyersPct ?? 50) - 50) / 50 + (f13?.score ?? 0) * 0.5, -1, 1);
    add("Buyers/sellers + CVD proxy", true,
      `buyers ${inp.buyersPct?.toFixed(1) ?? "—"}% / sellers ${inp.buyersPct != null ? (100 - inp.buyersPct).toFixed(1) : "—"}% · CVD factor ${f13?.score != null ? f13.score.toFixed(2) : "unavailable"} (read of factor 13/17 inputs)`,
      toFlip(flowUp), 0.24);
  } else add("Buyers/sellers + CVD proxy", false, "unavailable — taker tape missing", 0, 0.24);
  void f17;
  if (inp.kalshiNear && inp.kalshiNear.imbalance != null) {
    const k = inp.kalshiNear;
    const nearImb = k.yesNear + k.noNear > 0 ? (k.yesNear - k.noNear) / (k.yesNear + k.noNear) : k.imbalance ?? 0;
    const wallFlip = k.yesWall && k.noWall
      ? toFlip(clamp(Math.log((k.yesWall.size + 1) / (k.noWall.size + 1)) / 2.2, -1, 1)) : null;
    const thin = k.yesNear + k.noNear < 1000 ? 0.18 : 0;
    add("Kalshi depth / walls", true,
      `near-market (≤10¢) imbalance ${nearImb >= 0 ? "+" : "−"}${Math.abs(nearImb).toFixed(3)} · near depth Yes ${k.yesNear} / No ${k.noNear}${k.yesWall && k.noWall ? ` · walls Yes ${k.yesWall.size} @ ${k.yesWall.priceCents.toFixed(0)}¢ / No ${k.noWall.size} @ ${k.noWall.priceCents.toFixed(0)}¢` : " · wall unavailable"}${thin ? " · thin near book" : ""}`,
      clamp(toFlip(clamp(nearImb * 2, -1, 1)) * 0.7 + (wallFlip ?? 0) * 0.3 + thin, -1, 1), 0.18);
  } else add("Kalshi depth / walls", false, "unavailable — Kalshi orderbook missing this refresh", 0, 0.18);
  // RSI14 / EMA9 slope from closes
  if (closes.length >= 30) {
    let gains = 0, losses = 0;
    for (let i = closes.length - 14; i < closes.length; i++) {
      const d = (closes[i] ?? 0) - (closes[i - 1] ?? 0);
      if (d > 0) gains += d; else losses -= d;
    }
    const rsi = losses === 0 ? 100 : 100 - 100 / (1 + gains / Math.max(losses, 1e-9));
    const ema = (n: number, end: number) => {
      let e = closes[end - n] ?? spot; const k = 2 / (n + 1);
      for (let i = end - n + 1; i <= end; i++) e = (closes[i] ?? e) * k + e * (1 - k);
      return e;
    };
    const slope = Math.log(ema(9, closes.length - 1) / ema(9, closes.length - 6)) / Math.max(sigma1m * Math.sqrt(5), 1e-9);
    const up = clamp(Math.tanh(slope * 0.6), -1, 1) * 0.45
      + (rsi > 75 ? -0.55 : rsi < 25 ? 0.55 : clamp((rsi - 50) / 35, -0.7, 0.7)) * 0.45;
    add("RSI / EMA slope", true, `RSI14 ${rsi.toFixed(1)}${rsi > 75 ? " overbought" : rsi < 25 ? " oversold" : ""} · EMA9 slope z ${slope.toFixed(2)}`, toFlip(clamp(up, -1, 1)), 0.18);
  } else add("RSI / EMA slope", false, "unavailable — candle history too short", 0, 0.18);
  const f3 = factor(3);
  if (f3?.score != null) add("Cross-exchange lead-lag", true, `factor 3 lead-lag score ${f3.score.toFixed(2)}; price-lead timing unavailable`, toFlip(f3.score), 0.12);
  else add("Cross-exchange lead-lag", false, "unavailable — factor 3 unavailable", 0, 0.12);
  const f21 = factor(21);
  if (f21?.score != null) add("Funding / OI / long-short", true, `factor 21 positioning score ${f21.score.toFixed(2)} contrarian`, toFlip(f21.score), 0.12);
  else add("Funding / OI / long-short", false, "unavailable — OKX positioning missing", 0, 0.12);
  if (inp.chopPct != null) {
    add("Chop / Quiet Zone", true,
      `HMM chop posterior ${inp.chopPct.toFixed(0)}%${inp.quietActive ? " · Quiet Zone ACTIVE — leader is fragile by definition" : ""}`,
      clamp((inp.chopPct - 40) / 60, -0.2, 1) + (inp.quietActive ? 0.25 : 0), 0.16);
  } else add("Chop / Quiet Zone", false, "unavailable — HMM chop unavailable, never invented as no-chop", 0, 0.16);
  const f10 = factor(10);
  add("Regime", f10?.score != null, f10?.score != null ? `${regimeLabel} regime (factor 10 score ${f10.score.toFixed(2)})` : "unavailable",
    regimeLabel === "Volatile" ? 0.4 : regimeLabel === "Chop" ? 0.3 : -0.05, 0.08);
  add("Settlement Lens (BRTI approx)", true,
    `lens ${lens.side} ${lens.confPct.toFixed(1)}% on final-60s avg ${signed$(lens.forecastAvgVsTargetUsd)} vs target (${lens.divergencePts >= 0 ? "+" : ""}${lens.divergencePts.toFixed(1)}pts vs brain uncapped) · venue spread ${lens.divergenceUsd != null ? fmt$(lens.divergenceUsd) : "—"}${lens.finalMinute ? ` · final-min flip ${lens.finalMinute.flipPct.toFixed(1)}%` : ""}`,
    clamp(toFlip(clamp((lens.upPct - inp.uncappedProbUp) / 25, -1, 1)) * 0.7
      + ((lens.divergenceUsd ?? 0) > 25 ? 0.2 : (lens.divergenceUsd ?? 0) > 12 ? 0.1 : 0), -1, 1), 0.16);
  const f24 = factor(24), f11 = factor(11);
  if (f24?.score != null) add("News / macro shadow", true, `factor 24 news score ${f24.score.toFixed(2)} — backdrop fragility only, no direction`, clamp(Math.abs(f24.score) * 0.6 - 0.1, -0.25, 1), 0.08);
  else add("News / macro shadow", false, "unavailable — factor 24 unavailable this refresh", 0, 0.08);
  if (f11?.score != null) add("Liquidations (OKX)", true, `factor 11 liquidation score ${f11.score.toFixed(2)} (OKX-only)`, clamp(Math.abs(f11.score), 0, 1) * 0.7, 0.08);
  else add("Liquidations (OKX)", false, "unavailable — factor 11 unavailable this refresh", 0, 0.08);
  add("Cross-exchange price-lead timing", false, "unavailable — no synchronized venue price-lead clock, never invented", 0, 0.06);

  const totalW = 0.34 + 0.22 + 0.14 + 0.24 + 0.18 + 0.18 + 0.12 + 0.12 + 0.16 + 0.08 + 0.16 + 0.08 + 0.08 + 0.06;
  const availW = factors.reduce((s, f, i) => s + (f.available ? [0.34, 0.22, 0.14, 0.24, 0.18, 0.18, 0.12, 0.12, 0.16, 0.08, 0.16, 0.08, 0.08, 0.06][i] ?? 0 : 0), 0);
  // Renormalize over available weight (K-BUG-28): missing inputs no
  // longer shrink the adjustment toward the base rate unlabeled.
  // Coverage % is displayed beside the read.
  const adj = clamp(
    factors.reduce((s, f) => s + f.contribution, 0) * 0.62 * (availW > 0 ? totalW / availW : 1),
    -0.9, 0.95);
  const baseFlip = clamp((100 - inp.uncappedProbDir) / 100, 0.01, 0.99);
  const flipSettle = clamp(sigmoid(logit(baseFlip) + adj), 0.005, 0.96);
  const horizon = minsLeft - 4;
  let flipBy11Pct: number | null = null;
  if (horizon > 0.05) {
    const sigmaH = sigma1m * Math.sqrt(horizon);
    const driftToward = clamp(adj, -0.6, 0.9) * sigma1m * 0.55 * horizon;
    const zEff = Math.max((Math.abs(Math.log(spot / target)) - driftToward) / Math.max(sigmaH, 1e-9), 0);
    const pCross = clamp(2 * (1 - phi(zEff)), 0.005, 0.985);
    // Leader-side reversal by minute 11 (K-BUG-28): a target touch is
    // only a reversal estimate while spot is still on the leader side.
    // If spot is already opposite the leader, the reversal has happened
    // at spot level and the by-11 read is the settlement-flip estimate.
    const spotOnLeaderSide = leaderSide === "UP" ? dist >= 0 : dist < 0;
    flipBy11Pct = spotOnLeaderSide
      ? r1(clamp(pCross * 0.72 + flipSettle * 0.28, 0.005, 0.985) * 100)
      : r1(flipSettle * 100);
  }
  const flipSettlePct = r1(flipSettle * 100);
  const heat = Math.max(flipSettlePct, (flipBy11Pct ?? 0) * 0.85);
  const level: FlipRadar["level"] = heat >= 55 ? "Severe" : heat >= 35 ? "High" : "Watch";
  const oppAskRaw = flipSide === "UP" ? inp.yesAsk : inp.noAsk;
  const oppositeAskC = oppAskRaw != null && oppAskRaw > 0.001 && oppAskRaw < 0.9995 ? r1(oppAskRaw * 100) : null;
  const maxPayC = maxPayFor(flipSettlePct);
  const evC = oppositeAskC != null
    ? r1((flipSettlePct / 100) * (100 - oppositeAskC) - (1 - flipSettlePct / 100) * oppositeAskC - feeC(oppositeAskC)) : null;
  const valueWindow = oppositeAskC == null ? "no-ask" : oppositeAskC <= maxPayC ? "open" : oppositeAskC <= 30 ? "cheap-not-enough" : "too-rich";
  const flip: FlipRadar = {
    leaderSide, flipSide, flipBy11Pct, flipSettlePct, level,
    causes: [...factors].filter((f) => f.available).sort((a, b) => b.contribution - a.contribution).slice(0, 3),
    factors,
    unavailable: factors.filter((f) => !f.available).map((f) => f.name),
    coveragePct: Math.round((availW / totalW) * 100),
    oppositeAskC, maxPayC, evC, valueWindow,
    valueNote: oppositeAskC == null ? `No usable ${flipSide} ask yet — radar still tracks the flip.`
      : valueWindow === "open" ? `${flipSide} ask ${oppositeAskC.toFixed(1)}¢ inside radar max ${maxPayC.toFixed(1)}¢ (EV ${evC != null && evC >= 0 ? "+" : ""}${evC?.toFixed(1)}¢) — shadow value window while cheap.`
      : valueWindow === "cheap-not-enough" ? `${flipSide} cheap at ${oppositeAskC.toFixed(1)}¢ but above radar max ${maxPayC.toFixed(1)}¢ — cheap is not value.`
      : `${flipSide} ask ${oppositeAskC.toFixed(1)}¢ above radar max ${maxPayC.toFixed(1)}¢ — no value window.`,
  };
  weather.warning = {
    level, flipPct: flipSettlePct,
    note: level === "Severe" ? "Severe flip warning — ensemble + radar agree the leader is fragile. "
      : level === "High" ? "High flip warning — treat leader confidence with suspicion. "
      : "Watch — no severe flip pressure in ensemble + radar. ",
  };

  // ---------- Scalp Radar ----------
  const fairUp = clamp((inp.uncappedProbUp * 0.5 + weatherUp * 0.3 + lensUp * 0.2), 1, 99);
  const sides: ScalpSide[] = (["UP", "DOWN"] as const).map((side) => {
    const fairPct = r1(side === "UP" ? fairUp : 100 - fairUp);
    const rawAsk = side === "UP" ? inp.yesAsk : inp.noAsk;
    const rawBid = side === "UP" ? inp.yesBid : inp.noBid;
    const askC = rawAsk != null && rawAsk > 0.001 && rawAsk < 0.9995 ? r1(rawAsk * 100) : null;
    const bidC = rawBid != null && rawBid > 0.001 && rawBid < 0.9995 ? r1(rawBid * 100) : null;
    const spreadC = askC != null && bidC != null ? r1(Math.max(askC - bidC, 0)) : null;
    const reasons: string[] = [], blockers: string[] = [];
    let score = 0;
    if (askC == null || bidC == null) {
      blockers.push(`no usable ${side} ask/bid yet`);
      return { side, fairPct, askC, bidC, spreadC, edgeC: null, targetC: null, stopC: null, breakevenMoveC: null, score: 0, reasons, blockers };
    }
    const edgeC = r1(fairPct - askC - feeC(askC));
    const targetC = r1(Math.min(askC + 15, 92));
    const stopC = r1(Math.max(askC - 8, 1));
    const breakevenMoveC = r1((spreadC ?? 0) + feeC(askC) + feeC(bidC));
    if (edgeC >= 8) { score += 34; reasons.push(`shadow fair ${fairPct.toFixed(1)}¢ vs ask ${askC.toFixed(1)}¢ — ${edgeC.toFixed(1)}¢ edge after entry fee`); }
    else if (edgeC >= 4) { score += 22; reasons.push(`${edgeC.toFixed(1)}¢ edge after entry fee`); }
    else if (edgeC > 0) { score += 10; reasons.push(`thin ${edgeC.toFixed(1)}¢ edge`); }
    else blockers.push(`ask ${askC.toFixed(1)}¢ at/above shadow fair ${fairPct.toFixed(1)}¢ — nothing cheap here`);
    if (side === leaderSide && inp.uncappedProbDir >= 65) { score += 14; reasons.push(`Kronos leader ${leaderSide} ${inp.uncappedProbDir.toFixed(1)}% uncapped`); }
    if (side === flipSide && flipSettlePct >= 35) {
      score += level === "Severe" ? 18 : level === "High" ? 14 : 8;
      reasons.push(`Flip Radar ${level} — ${flipSettlePct.toFixed(1)}% flip by settlement while ${side} is still cheap`);
    }
    if (weather.side === side && weather.confPct >= 60) { score += 12; reasons.push(`weather ensemble ${side} ${weather.confPct.toFixed(1)}% (${weather.paths} paths)`); }
    if (lens.side === side && lens.confPct >= 60) { score += 8; reasons.push(`settlement lens ${side} ${lens.confPct.toFixed(1)}% on final-60s average`); }
    const flowFor = inp.buyersPct != null ? (side === "UP" ? inp.buyersPct - 50 : 50 - inp.buyersPct) : 0;
    if (flowFor > 7.5) { score += 8; reasons.push("buyers/sellers flow behind this side"); }
    else if (flowFor < -7.5) { score -= 8; blockers.push("flow pushing against this side"); }
    if (spreadC != null && spreadC > 4) blockers.push(`spread ${spreadC.toFixed(1)}¢ eats the scalp (needs ≤4¢)`);
    else if (spreadC != null) score += spreadC <= 2 ? 8 : 4;
    if (askC > 65) blockers.push(`ask ${askC.toFixed(1)}¢ too rich to scalp — little room to run`);
    if (askC < 8) blockers.push(`ask ${askC.toFixed(1)}¢ is a lottery ticket, not a scalp`);
    const depth = inp.kalshiNear ? (side === "UP" ? inp.kalshiNear.yesNear : inp.kalshiNear.noNear) : null;
    if (depth != null && depth < 300) blockers.push(`thin near book (${depth} contracts) — exit may not fill`);
    else if (depth != null && depth >= 1000) score += 4;
    if (depth == null) reasons.push("near-book depth unavailable — not scored, never invented");
    if (targetC - askC < breakevenMoveC + 4) blockers.push(`target move ${(targetC - askC).toFixed(1)}¢ barely covers spread+fees (${breakevenMoveC.toFixed(1)}¢)`);
    return { side, fairPct, askC, bidC, spreadC, edgeC, targetC, stopC, breakevenMoveC, score: clamp(Math.round(score), 0, 100), reasons, blockers };
  });
  const windowBlockers: string[] = [];
  if (minsLeft < 4) windowBlockers.push("past minute 11 — time stop reached, no new scalp");
  if (minsLeft > 13) windowBlockers.push("too early — under 2 minutes in, let the window form");
  if (inp.quietActive) windowBlockers.push("Quiet Zone QUIET/WAIT — no scalp until breakaway");
  if (inp.chopPct != null && inp.chopPct >= 65) windowBlockers.push(`chop: HMM chop posterior ${inp.chopPct.toFixed(0)}% — scalps get whipsawed here`);
  if (inp.chopPct == null) windowBlockers.push("HMM chop unavailable — scalp capped at WATCH, never OPEN on invented chop");
  const pick = [...sides].sort((a, b) => b.score - a.score)[0] ?? null;
  const open = !!pick && pick.score >= 55 && pick.blockers.length === 0 && windowBlockers.length === 0 && pick.askC != null;
  const watch = !!pick && !open && pick.score >= 38 && minsLeft >= 4;
  const scalpState: ScalpRadar["state"] = open ? "OPEN" : watch ? "WATCH" : "NO SCALP";
  let plan: ScalpRadar["plan"] = null;
  // Plan only when OPEN (K-BUG-31): a WATCH/NO SCALP hypothetical plan
  // read as actionable. Stake is fee-inclusive: $5 total spend.
  if (scalpState === "OPEN" && pick && pick.askC != null && pick.targetC != null && pick.stopC != null) {
    // L2 integer contracts, entry/exit fees rounded UP to the cent.
    const feeUp = (c: number, priceC: number) =>
      Math.ceil(0.07 * c * (priceC / 100) * (1 - priceC / 100) * 100) / 100;
    let contracts = Math.floor(5 / (pick.askC / 100));
    while (contracts > 0 && contracts * (pick.askC / 100) + feeUp(contracts, pick.askC) > 5) contracts--;
    const entryCost = contracts * (pick.askC / 100) + feeUp(contracts, pick.askC);
    const atTarget = contracts * (pick.targetC / 100) - feeUp(contracts, pick.targetC) - entryCost;
    const atStop = contracts * (pick.stopC / 100) - feeUp(contracts, pick.stopC) - entryCost;
    plan = {
      side: pick.side, entryAskC: pick.askC, targetC: pick.targetC, stopC: pick.stopC,
      stakeUsd: Math.round(entryCost * 100) / 100, contracts,
      profitAtTargetUsd: Math.round(atTarget * 100) / 100,
      lossAtStopUsd: Math.round(atStop * 100) / 100,
      rewardRisk: atStop < 0 ? Math.round((atTarget / Math.abs(atStop)) * 100) / 100 : null,
    };
  }
  const scalp: ScalpRadar = {
    state: scalpState, pick, sides, windowBlockers,
    timeStopNote: minsLeft >= 4
      ? `Time stop at minute 11 (${(minsLeft - 4).toFixed(1)}m from now) — a scalp exits before settlement, win or lose.`
      : "Past minute 11 — time stop passed; any paper scalp should already be out.",
    note: scalpState === "OPEN" && pick && plan
      ? `Paper scalp OPEN on ${pick.side}: buy ${plan.entryAskC.toFixed(1)}¢, target ${plan.targetC.toFixed(1)}¢, stop ${plan.stopC.toFixed(1)}¢, out by minute 11. $5 total paper spend incl. entry fee ${plan.profitAtTargetUsd >= 0 ? "+" : "−"}$${Math.abs(plan.profitAtTargetUsd).toFixed(2)} at target vs −$${Math.abs(plan.lossAtStopUsd).toFixed(2)} at stop, fees in. Paper only — no order placed, $5 book untouched.`
      : scalpState === "WATCH" && pick
        ? `Watching ${pick.side} (score ${pick.score}/100): ${pick.reasons[0] ?? "setup forming"}${pick.blockers[0] ? ` — held back: ${pick.blockers[0]}` : windowBlockers[0] ? ` — held back: ${windowBlockers[0]}` : ""}.`
        : `No scalp: ${windowBlockers[0] ?? pick?.blockers[0] ?? "no side cheap enough with confirmation"}. Waiting is a position.`,
    plan,
  };

  // ---------- Shadow12 agreement board (weight 0) ----------
  const shadowDefs: [string, number][] = [
    ["Settlement path", 1], ["Target-touch / time-to-flip", 6], ["Regime HMM", 10],
    ["VPIN toxicity", 5], ["Book imbalance decay", 4], ["CVD / absorption", 13],
    ["Perp basis", 12], ["Funding / OI / long-short", 21], ["Liquidation cascade", 11],
    ["Whale / stablecoin", 22], ["News velocity", 24], ["Prediction-market gap", 16],
  ];
  const rows = shadowDefs.map(([name, rank]) => {
    const f = factor(rank);
    const score = f?.score ?? null;
    return {
      name, source: `factor ${rank} shadow read`,
      score: score != null ? Math.round(score * 100) / 100 : null,
      status: f?.status ?? "UNAVAILABLE",
      agrees: score == null || score === 0 ? null : (score > 0) === (leaderSide === "UP"),
    };
  });
  const agreeing = rows.filter((r) => r.agrees === true).length;
  const disagreeing = rows.filter((r) => r.agrees === false).length;
  const neutral = rows.filter((r) => r.score != null && r.agrees == null).length;
  const available = rows.filter((r) => r.score != null).length;
  const directional = agreeing + disagreeing;
  const shadow12: Shadow12 = {
    rows, available, agreeing, disagreeing, neutral,
    verdict: available === 0 ? "Shadow12 unavailable — no shadow reads live."
      : directional === 0 ? `Shadow12 neutral on ${leaderSide} (${neutral} neutral reads, none directional) — weight 0.`
      : agreeing >= disagreeing + 4 ? `Shadow12 strongly agrees with ${leaderSide} (${agreeing}/${directional} directional reads, ${neutral} neutral) — weight 0.`
      : disagreeing >= agreeing + 2 ? `Shadow12 pushes against ${leaderSide} (${disagreeing}/${directional} directional reads disagree, ${neutral} neutral) — fragile call, weight 0.`
      : `Shadow12 split on ${leaderSide} (${agreeing} agree / ${disagreeing} disagree of ${directional} directional, ${neutral} neutral) — weight 0.`,
  };

  return { flip, lens, weather, scalp, shadow12, shadowVersion: RADAR_SHADOW_VERSION };
}
