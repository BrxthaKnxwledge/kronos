// Evidence helpers: probability calibration with uncertainty and a per-factor
// scoreboard. Pure functions over graded rows so the client can read the same
// summary the server builds. These are display/evidence only; they never move
// the call, weights, Quiet Zone, or the paper record.

export const CALIBRATION_MIN_SAMPLE = 20;
export const HEAD_TO_HEAD_INTERIM = 100;
export const HEAD_TO_HEAD_PRIMARY = 200;
export const HIGH_WEIGHT_PCT = 2.0;
export const EDGE_MIN_SAMPLE = 20;
export const EDGE_POWER_PCT = 80;
const Z_95 = 1.96;
const Z_POWER = 0.8416212335729143;

export const CALIBRATION_BANDS = [
  { label: "50–60%", lowPct: 50, highPct: 60 },
  { label: "60–70%", lowPct: 60, highPct: 70 },
  { label: "70–80%", lowPct: 70, highPct: 80 },
  { label: "80–90%", lowPct: 80, highPct: 90 },
  { label: "90–100%", lowPct: 90, highPct: 100.0001 },
] as const;

export type CalibrationBand = {
  label: string;
  lowPct: number;
  highPct: number;
  n: number;
  predictedPct: number | null;
  actualPct: number | null;
  ciLowPct: number | null;
  ciHighPct: number | null;
  enoughData: boolean;
};

export type FactorScore = {
  rank: number;
  name: string;
  baseWeight: number | null;
  gradedN: number;
  availableN: number;
  availabilityPct: number | null;
  avgWeightPct: number | null;
  decidedN: number;
  hits: number;
  hitRatePct: number | null;
  brier: number | null;
  highWeightN: number;
  highWeightHitRatePct: number | null;
  highWeightBrier: number | null;
};

export type HeadToHead = {
  n: number;
  brainBrier: number | null;
  marketBrier: number | null;
  brainMinusMarket: number | null;
  checkpoint: "not enough data" | "interim" | "primary";
};

export type EdgeVerdict = "ahead" | "behind" | "not clear yet" | "low n";

export type EdgeBaselineResult = {
  key: "market" | "always_up" | "coin_flip" | "momentum";
  name: string;
  description: string;
  n: number;
  accuracyPct: number | null;
  gapPct: number | null;
  ciLowPct: number | null;
  ciHighPct: number | null;
  requiredN: number | null;
  verdict: EdgeVerdict;
};

export type EdgeConfidence = {
  n: number;
  kronosAccuracyPct: number | null;
  minSample: number;
  powerPct: number;
  baselines: EdgeBaselineResult[];
  note: string;
};

export type EvidenceSummary = {
  calibration: CalibrationBand[];
  headToHead: HeadToHead;
  edgeConfidence: EdgeConfidence;
  factors: FactorScore[];
  totalGraded: number;
  excludedRetired: number;
  lateExcluded: number;
  calibrationMinSample: number;
  highWeightPct: number;
  note: string;
};

export type EvidenceRow = {
  ticker: string;
  status: string;
  recordMinute?: number | null;
  late?: number | boolean | null;
  direction: string | null;
  probDir: number | null;
  correct: boolean | number | null;
  result: string | null;
  factorsJson: string | null;
  brainVersion?: string | null;
  spot?: number | null;
  floorStrike?: number | null;
};

export type RadarEvidenceRow = {
  ticker: string;
  result: string | null;
  loggedMinute: number;
  brainUncappedProbUp: number | null;
  /** Displayed (Quiet-capped) probUp — the ONE brain Brier definition (M5). */
  brainCappedProbUp?: number | null;
  marketMidUp: number | null;
};

// C2: headline calibration/factor evidence is on-time minute-5 only;
// late rows are counted separately (lateExcluded), never pooled.
export function isOnTimeEvidenceRow(r: EvidenceRow): boolean {
  if (r.recordMinute != null && Number.isFinite(r.recordMinute)) return r.recordMinute <= 6.5;
  return !(r.late === 1 || r.late === true);
}
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const round1 = (n: number) => Math.round(n * 100) / 100;

/** Wilson score 95% interval for a binomial proportion, as 0–100 percents. */
export function wilsonInterval(hits: number, n: number, z = 1.96): [number, number] | null {
  if (!Number.isFinite(hits) || !Number.isFinite(n) || n <= 0) return null;
  const p = clamp01(hits / n);
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return [round1(clamp01(center - margin) * 100), round1(clamp01(center + margin) * 100)];
}

function isCorrect(v: boolean | number | null): boolean | null {
  if (v == null) return null;
  return typeof v === "boolean" ? v : v === 1;
}

export function buildCalibration(rows: EvidenceRow[]): { bands: CalibrationBand[]; totalEligible: number } {
  const eligible = rows.filter((r) => r.status === "graded" && isOnTimeEvidenceRow(r) && r.brainVersion !== "extreme-v2"
    && (r.direction === "UP" || r.direction === "DOWN") && r.probDir != null
    && r.probDir >= 50 && r.probDir <= 100 && isCorrect(r.correct) != null);
  return {
    totalEligible: eligible.length,
    bands: CALIBRATION_BANDS.map((band) => {
      const inBand = eligible.filter((r) => (r.probDir ?? 0) >= band.lowPct && (r.probDir ?? 0) < band.highPct);
      const n = inBand.length;
      if (!n) {
        return {
          label: band.label, lowPct: band.lowPct, highPct: Math.min(100, band.highPct),
          n: 0, predictedPct: null, actualPct: null, ciLowPct: null, ciHighPct: null, enoughData: false,
        };
      }
      const predicted = inBand.reduce((a, r) => a + (r.probDir ?? 0), 0) / n;
      const hits = inBand.filter((r) => isCorrect(r.correct) === true).length;
      const actual = (hits / n) * 100;
      const ci = wilsonInterval(hits, n);
      return {
        label: band.label, lowPct: band.lowPct, highPct: Math.min(100, band.highPct),
        n,
        predictedPct: round1(predicted),
        actualPct: round1(actual),
        ciLowPct: ci ? ci[0] : null,
        ciHighPct: ci ? ci[1] : null,
        enoughData: n >= CALIBRATION_MIN_SAMPLE,
      };
    }),
  };
}

const brier = (items: Array<{ p: number; up: boolean }>) => {
  if (!items.length) return null;
  return round3(items.reduce((a, x) => a + (x.p - (x.up ? 1 : 0)) ** 2, 0) / items.length);
};

export function buildHeadToHead(radarRows: RadarEvidenceRow[], extremeTickers: ReadonlySet<string> = new Set()): HeadToHead {
  // M5: one brain Brier definition everywhere — the displayed
  // (Quiet-capped) probUp, same as the headline record Brier. The paired
  // subset (same-instant market mid present) is labeled by n; rows without
  // a stored capped comparator are excluded from pairing, never backfilled
  // from the uncapped read.
  const paired = radarRows.filter((r) => (r.result === "UP" || r.result === "DOWN")
    && r.loggedMinute <= 6.5 && r.brainCappedProbUp != null && r.marketMidUp != null
    && !extremeTickers.has(r.ticker));
  const n = paired.length;
  const brain = brier(paired.map((r) => ({ p: (r.brainCappedProbUp ?? 50) / 100, up: r.result === "UP" })));
  const market = brier(paired.map((r) => ({ p: (r.marketMidUp ?? 50) / 100, up: r.result === "UP" })));
  return {
    n,
    brainBrier: brain,
    marketBrier: market,
    brainMinusMarket: brain != null && market != null ? round3(brain - market) : null,
    checkpoint: n >= HEAD_TO_HEAD_PRIMARY ? "primary" : n >= HEAD_TO_HEAD_INTERIM ? "interim" : "not enough data",
  };
}

function edgeVerdict(n: number, ciLowPct: number | null, ciHighPct: number | null): EdgeVerdict {
  if (n < EDGE_MIN_SAMPLE) return "low n";
  if (ciLowPct != null && ciLowPct > 0) return "ahead";
  if (ciHighPct != null && ciHighPct < 0) return "behind";
  return "not clear yet";
}

function requiredPairedN(n: number, meanD: number, sd: number | null): number | null {
  if (n < 1 || meanD <= 0) return null;
  if (sd == null || n < 2) return EDGE_MIN_SAMPLE;
  const factor = (Z_95 + Z_POWER) ** 2;
  return Math.max(EDGE_MIN_SAMPLE, Math.ceil(factor * sd * sd / (meanD * meanD)));
}

function requiredCoinN(n: number, p: number, gap: number): number | null {
  if (n < 1 || gap <= 0) return null;
  const factor = (Z_95 + Z_POWER) ** 2;
  return Math.max(EDGE_MIN_SAMPLE, Math.ceil(factor * p * (1 - p) / (gap * gap)));
}

/**
 * Edge confidence against simple baselines on identical paired windows.
 * Hit = the recorded call equals the official result. Kronos uses its stored
 * minute-5 direction; market favorite uses the side above 50% in the stored
 * minute-5 market mid; always UP picks UP; momentum picks spot vs floor strike
 * at lock; coin flip uses the 50% expected hit rate of a fair coin.
 */
export function buildEdgeConfidence(rows: EvidenceRow[], radarRows: RadarEvidenceRow[]): EdgeConfidence {
  const radarByTicker = new Map<string, RadarEvidenceRow>();
  for (const r of radarRows) if (!radarByTicker.has(r.ticker)) radarByTicker.set(r.ticker, r);

  type Paired = { k: boolean; market: boolean; alwaysUp: boolean; momentum: boolean };
  const paired: Paired[] = [];
  for (const row of rows) {
    if (row.status !== "graded" || row.brainVersion === "extreme-v2" || !isOnTimeEvidenceRow(row)) continue;
    if ((row.result !== "UP" && row.result !== "DOWN") || (row.direction !== "UP" && row.direction !== "DOWN")) continue;
    const radar = radarByTicker.get(row.ticker);
    if (!radar || radar.loggedMinute > 6.5) continue;
    const mid = radar.marketMidUp;
    if (mid == null || !Number.isFinite(mid) || mid <= 0 || mid >= 100 || mid === 50) continue;
    const spot = row.spot;
    const strike = row.floorStrike;
    if (spot == null || strike == null || !Number.isFinite(spot) || !Number.isFinite(strike)
      || spot <= 0 || strike <= 0 || spot === strike) continue;
    const resultUp = row.result === "UP";
    paired.push({
      k: (row.direction === "UP") === resultUp,
      market: (mid > 50) === resultUp,
      alwaysUp: resultUp,
      momentum: (spot > strike) === resultUp,
    });
  }

  const n = paired.length;
  const kronosHits = paired.filter((p) => p.k).length;
  const kronosAccuracyPct = n ? round1((kronosHits / n) * 100) : null;

  const pairedBaseline = (
    key: "market" | "always_up" | "momentum",
    name: string,
    description: string,
    hit: (p: Paired) => boolean,
  ): EdgeBaselineResult => {
    const hits = paired.filter(hit).length;
    const diffs = paired.map((p) => (p.k ? 1 : 0) - (hit(p) ? 1 : 0));
    const meanD = n ? diffs.reduce((a, d) => a + d, 0) / n : null;
    let sd: number | null = null;
    let ciLowPct: number | null = null;
    let ciHighPct: number | null = null;
    let requiredN: number | null = null;
    if (meanD != null && n >= 2) {
      sd = Math.sqrt(diffs.reduce((a, d) => a + (d - meanD) ** 2, 0) / (n - 1));
      const margin = Z_95 * sd / Math.sqrt(n);
      ciLowPct = round1(clamp01((meanD - margin + 1) / 2) * 200 - 100);
      ciHighPct = round1(clamp01((meanD + margin + 1) / 2) * 200 - 100);
      requiredN = requiredPairedN(n, meanD, sd);
    } else if (meanD != null && n === 1) {
      requiredN = requiredPairedN(n, meanD, null);
    }
    return {
      key, name, description, n,
      accuracyPct: n ? round1((hits / n) * 100) : null,
      gapPct: meanD == null ? null : round1(meanD * 100),
      ciLowPct, ciHighPct, requiredN,
      verdict: edgeVerdict(n, ciLowPct, ciHighPct),
    };
  };

  const coinFlip = (): EdgeBaselineResult => {
    const ci = n ? wilsonInterval(kronosHits, n) : null;
    const gap = n ? kronosHits / n - 0.5 : null;
    const ciLowPct = ci ? round1(Math.max(-100, ci[0] - 50)) : null;
    const ciHighPct = ci ? round1(Math.min(100, ci[1] - 50)) : null;
    return {
      key: "coin_flip",
      name: "Coin flip",
      description: "Fair coin expected hit rate: 50%.",
      n,
      accuracyPct: n ? 50 : null,
      gapPct: gap == null ? null : round1(gap * 100),
      ciLowPct, ciHighPct,
      requiredN: n && gap != null ? requiredCoinN(n, kronosHits / n, gap) : null,
      verdict: edgeVerdict(n, ciLowPct, ciHighPct),
    };
  };

  return {
    n,
    kronosAccuracyPct,
    minSample: EDGE_MIN_SAMPLE,
    powerPct: EDGE_POWER_PCT,
    baselines: [
      pairedBaseline("market", "Market favorite", "Picks the side above 50% in the minute-5 market quote.", (p) => p.market),
      pairedBaseline("always_up", "Always UP", "Picks UP in every window.", (p) => p.alwaysUp),
      coinFlip(),
      pairedBaseline("momentum", "Momentum", "Picks the first 5 minutes: lock spot vs floor strike.", (p) => p.momentum),
    ],
    note: "Same paired graded 29-factor windows for every row: minute-5 market quote, lock spot, and floor strike; retired extreme-v2, 50–50 market quotes, flat momentum, and rows with missing data are skipped — that pairing is a selection effect: the paired subset is not every graded window, and skipped windows could read differently. Kronos hit = recorded direction equals the official result. Gap = Kronos hit rate minus baseline hit rate. The 95% range is a paired normal interval for win/loss baselines and the Wilson interval of Kronos accuracy minus 50% for coin flip. A verdict needs at least 20 paired windows and a range that excludes 0. Required N is the total paired windows for 80% power at the edge seen now (minimum 20); no N shows when the edge is zero or negative. Caveats: N and the edge are read post-hoc from the same windows being judged, so required N is optimistic (it assumes the observed edge is the true edge), and repeated looks at growing N are multiple comparisons — a range that excludes 0 on one look is not a pre-registered proof. The market comparator is the quote midpoint: no spread, no fees, not a tradable price.",
  };
}

type StoredFactor = { rank: number; name: string; baseWeight?: number; weight?: number; score?: number | null; status?: string };

function parseFactors(raw: string | null): StoredFactor[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((f) => f && Number.isFinite(Number(f.rank))) : [];
  } catch {
    return [];
  }
}

export function buildFactorScoreboard(rows: EvidenceRow[]): { factors: FactorScore[]; totalGraded: number } {
  const graded = rows.filter((r) => r.status === "graded" && isOnTimeEvidenceRow(r) && r.brainVersion !== "extreme-v2"
    && (r.result === "UP" || r.result === "DOWN"));
  type Acc = {
    rank: number; name: string; baseWeight: number | null;
    available: number; weightSum: number; decided: number; hits: number;
    brierSum: number; brierN: number;
    highN: number; highDecided: number; highHits: number; highBrierSum: number; highBrierN: number;
  };
  const map = new Map<number, Acc>();
  for (const row of graded) {
    const up = row.result === "UP";
    for (const f of parseFactors(row.factorsJson)) {
      const rank = Number(f.rank);
      if (!Number.isInteger(rank) || rank < 1 || rank > 29) continue;
      let acc = map.get(rank);
      if (!acc) {
        acc = {
          rank, name: String(f.name ?? `Factor ${rank}`),
          baseWeight: Number.isFinite(Number(f.baseWeight)) ? Number(f.baseWeight) : null,
          available: 0, weightSum: 0, decided: 0, hits: 0, brierSum: 0, brierN: 0,
          highN: 0, highDecided: 0, highHits: 0, highBrierSum: 0, highBrierN: 0,
        };
        map.set(rank, acc);
      }
      const score = f.score;
      const weight = Number(f.weight);
      if (score == null || !Number.isFinite(Number(score)) || !Number.isFinite(weight) || weight <= 0) continue;
      const s = Math.max(-1, Math.min(1, Number(score)));
      acc.available++;
      acc.weightSum += weight;
      const p = clamp01(0.5 + 0.5 * s);
      const err = (p - (up ? 1 : 0)) ** 2;
      acc.brierSum += err;
      acc.brierN++;
      if (Math.abs(s) > 1e-9) {
        acc.decided++;
        if ((s > 0 && up) || (s < 0 && !up)) acc.hits++;
      }
      if (weight >= HIGH_WEIGHT_PCT) {
        acc.highN++;
        acc.highBrierSum += err;
        acc.highBrierN++;
        if (Math.abs(s) > 1e-9) {
          acc.highDecided++;
          if ((s > 0 && up) || (s < 0 && !up)) acc.highHits++;
        }
      }
    }
  }
  const total = graded.length;
  const factors: FactorScore[] = [...map.values()].sort((a, b) => a.rank - b.rank).map((a) => ({
    rank: a.rank,
    name: a.name,
    baseWeight: a.baseWeight,
    gradedN: total,
    availableN: a.available,
    availabilityPct: total ? round1((a.available / total) * 100) : null,
    avgWeightPct: a.available ? round1(a.weightSum / a.available) : null,
    decidedN: a.decided,
    hits: a.hits,
    hitRatePct: a.decided ? round1((a.hits / a.decided) * 100) : null,
    brier: a.brierN ? round3(a.brierSum / a.brierN) : null,
    highWeightN: a.highN,
    highWeightHitRatePct: a.highDecided ? round1((a.highHits / a.highDecided) * 100) : null,
    highWeightBrier: a.highBrierN ? round3(a.highBrierSum / a.highBrierN) : null,
  }));
  return { factors, totalGraded: total };
}

export function buildEvidence(rows: EvidenceRow[], radarRows: RadarEvidenceRow[]): EvidenceSummary {
  const extremeTickers = new Set(rows.filter((r) => r.brainVersion === "extreme-v2").map((r) => r.ticker));
  const calibration = buildCalibration(rows);
  const head = buildHeadToHead(radarRows, extremeTickers);
  const edgeConfidence = buildEdgeConfidence(rows, radarRows);
  const factorBoard = buildFactorScoreboard(rows);
  const excludedRetired = rows.filter((r) => r.status === "graded" && r.brainVersion === "extreme-v2").length;
  const lateExcluded = rows.filter((r) => r.status === "graded" && !isOnTimeEvidenceRow(r)).length;
  return {
    calibration: calibration.bands,
    headToHead: head,
    edgeConfidence,
    factors: factorBoard.factors,
    totalGraded: factorBoard.totalGraded,
    excludedRetired,
    lateExcluded,
    calibrationMinSample: CALIBRATION_MIN_SAMPLE,
    highWeightPct: HIGH_WEIGHT_PCT,
    note: [
      `Headline calibration/factor evidence is on-time minute-5 calls only (record minute ≤ 6.5); ${lateExcluded} late graded call(s) are a separate stratum, excluded here and preserved in history.`,
      "Calibration compares the average stated confidence in each band with the real right/wrong rate; the range is a 95% Wilson interval. Caveat: stated confidence is the displayed (Quiet-capped) probability, so Quiet Zone calls pile into the 50–60% band at the cap — that band mixes capped and uncapped calls and its predicted average is not the brain's uncapped belief.",
      `A band needs at least ${CALIBRATION_MIN_SAMPLE} graded calls before it is shown as enough data.`,
      `Factor scoreboard uses stored factors_json from graded 29-factor rows; high weight means weight ≥ ${HIGH_WEIGHT_PCT.toFixed(1)}% at minute-5 lock.`,
      "Factor Brier maps factor score to a 50% ± 50% probability; it is a single-factor diagnostic, not the 29-factor brain Brier. Caveat: that score-to-probability mapping is arbitrary and miscalibrated by construction — a factor score was never a calibrated probability — so factor Brier ranks factors only roughly and is not comparable to brain or market Brier. High-weight rows are also a selected subset (weight ≥ threshold at lock), not a random sample.",
      `Retired Extreme v2 rows are kept separate (${excludedRetired} excluded). Head-to-head brain Brier uses the same displayed (Quiet-capped) probUp definition as the headline record Brier (one brain Brier; the paired subset and its n are labeled, uncapped shadow comparators are separate and never pooled). Head-to-head brain vs market needs ${HEAD_TO_HEAD_INTERIM} paired windows for interim and ${HEAD_TO_HEAD_PRIMARY} for primary. Caveats: the market comparator is the market midpoint (mid) — no bid/ask spread, no fees, no slippage — so it is not a price anyone could have traded at; and factor 16 reads the Kalshi market price into the brain, so brain-vs-market is not an independent comparison. Paired windows are a selected subset (both reads present, on-time), and checkpoint reads are post-hoc looks at accumulating data, not pre-registered tests.`,
    ].join(" "),
  };
}
