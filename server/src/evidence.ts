// Evidence helpers: probability calibration with uncertainty and a per-factor
// scoreboard. Pure functions over graded rows so the client can read the same
// summary the server builds. These are display/evidence only; they never move
// the call, weights, Quiet Zone, or the paper record.

export const CALIBRATION_MIN_SAMPLE = 20;
export const HEAD_TO_HEAD_INTERIM = 100;
export const HEAD_TO_HEAD_PRIMARY = 200;
export const HIGH_WEIGHT_PCT = 2.0;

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

export type EvidenceSummary = {
  calibration: CalibrationBand[];
  headToHead: HeadToHead;
  factors: FactorScore[];
  totalGraded: number;
  excludedRetired: number;
  calibrationMinSample: number;
  highWeightPct: number;
  note: string;
};

export type EvidenceRow = {
  ticker: string;
  status: string;
  direction: string | null;
  probDir: number | null;
  correct: boolean | number | null;
  result: string | null;
  factorsJson: string | null;
  brainVersion?: string | null;
};

export type RadarEvidenceRow = {
  ticker: string;
  result: string | null;
  loggedMinute: number;
  brainUncappedProbUp: number | null;
  marketMidUp: number | null;
};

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
  const eligible = rows.filter((r) => r.status === "graded" && r.brainVersion !== "extreme-v2"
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
  const paired = radarRows.filter((r) => (r.result === "UP" || r.result === "DOWN")
    && r.loggedMinute <= 6.5 && r.brainUncappedProbUp != null && r.marketMidUp != null
    && !extremeTickers.has(r.ticker));
  const n = paired.length;
  const brain = brier(paired.map((r) => ({ p: (r.brainUncappedProbUp ?? 50) / 100, up: r.result === "UP" })));
  const market = brier(paired.map((r) => ({ p: (r.marketMidUp ?? 50) / 100, up: r.result === "UP" })));
  return {
    n,
    brainBrier: brain,
    marketBrier: market,
    brainMinusMarket: brain != null && market != null ? round3(brain - market) : null,
    checkpoint: n >= HEAD_TO_HEAD_PRIMARY ? "primary" : n >= HEAD_TO_HEAD_INTERIM ? "interim" : "not enough data",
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
  const graded = rows.filter((r) => r.status === "graded" && r.brainVersion !== "extreme-v2"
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
  const factorBoard = buildFactorScoreboard(rows);
  const excludedRetired = rows.filter((r) => r.status === "graded" && r.brainVersion === "extreme-v2").length;
  return {
    calibration: calibration.bands,
    headToHead: head,
    factors: factorBoard.factors,
    totalGraded: factorBoard.totalGraded,
    excludedRetired,
    calibrationMinSample: CALIBRATION_MIN_SAMPLE,
    highWeightPct: HIGH_WEIGHT_PCT,
    note: [
      "Calibration compares the average stated confidence in each band with the real right/wrong rate; the range is a 95% Wilson interval.",
      `A band needs at least ${CALIBRATION_MIN_SAMPLE} graded calls before it is shown as enough data.`,
      `Factor scoreboard uses stored factors_json from graded 29-factor rows; high weight means weight ≥ ${HIGH_WEIGHT_PCT.toFixed(1)}% at minute-5 lock.`,
      "Factor Brier maps factor score to a 50% ± 50% probability; it is a single-factor diagnostic, not the 29-factor brain Brier.",
      `Retired Extreme v2 rows are kept separate (${excludedRetired} excluded). Head-to-head brain vs market needs ${HEAD_TO_HEAD_INTERIM} paired windows for interim and ${HEAD_TO_HEAD_PRIMARY} for primary.`,
    ].join(" "),
  };
}
