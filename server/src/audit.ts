// Shared history audit and settlement-proof helpers. Pure functions used by
// the server (recorded card values) and the client (audit view) so the card
// and the checks read the same fields. Checks run on the client from the
// returned row, so they add no payload to getState.

export type AuditGroup = "card" | "lock" | "inputs" | "settlement";

export type AuditRowSummary = {
  cardApplicable: boolean;
  cardMatchesRow: boolean | null;
  lockOk: boolean | null;
  inputOk: boolean | null;
  settlementOk: boolean | null;
  proofCaptured: boolean;
  ok: boolean;
  cardFailures: string[];
  lockFailures: string[];
  inputFailures: string[];
  settlementFailures: string[];
  failures: string[];
  mismatches: number;
};

export type AuditFailure = { ticker: string; group: AuditGroup; message: string };

export type AuditSummary = {
  total: number;
  checked: number;
  matched: number;
  mismatches: number;
  allMatch: boolean;
  cardMismatches: number;
  lockMismatches: number;
  inputMismatches: number;
  settlementMismatches: number;
  proofCaptured: number;
  proofLegacy: number;
  pending: number;
  graded: number;
  missed: number;
  void: number;
  failed: AuditFailure[];
};

export type TimingSummary = {
  timed: number;
  withinGrace: number;
  overGrace: number;
  fetchAvgMs: number | null;
  fetchMaxMs: number | null;
  lockDelayAvgMs: number | null;
  lockDelayMaxMs: number | null;
  maxOverGraceMs: number | null;
};

export type AuditPointInTime = {
  version: number;
  lockedAt: string | null;
  ok: boolean;
  checked: number;
  afterLock: number[];
  latestTimestamp: string | null;
  latestReceivedAt?: string | null;
  latestSourceAt?: string | null;
};

export type AuditFactorInput = {
  rank: number;
  timestamp: string;
  receivedAt?: string | null;
  sourceAt?: string | null;
  fingerprint: string;
};

export type AuditRowInput = {
  ticker: string;
  openTime?: string | null;
  fetchMs?: number | null;
  lockDelayMs?: number | null;
  graceMs?: number | null;
  status: string;
  direction: string | null;
  probUp?: number | null;
  probDir: number | null;
  flipRisk: number | null;
  askDir: number | null;
  edge: number | null;
  trade: boolean;
  stake: number;
  contracts: number | null;
  fee: number | null;
  cost: number | null;
  entryCost?: number | null;
  lockedAt: string | null;
  spot: number | null;
  floorStrike: number;
  brainVersion: string | null;
  gateVersion?: string | null;
  result: string | null;
  expirationValue: number | null;
  correct: boolean | null;
  pnl: number | null;
  gradedAt: string | null;
  settlementResultRaw: string | null;
  settlementValue: number | null;
  settlementStatus: string | null;
  settlementTs: string | null;
  pointInTime?: AuditPointInTime | null;
  factorInputs?: AuditFactorInput[] | null;
};

export type RecordedCard = {
  locked: true;
  direction: string | null;
  probDir: number | null;
  probUp: number | null;
  flipRisk: number | null;
  askDir: number | null;
  edge: number | null;
  spot: number | null;
  floorStrike: number;
  trade: boolean;
  contracts: number | null;
  fee: number | null;
  cost: number | null;
  buyersPct: number | null;
  sellersPct: number | null;
  quiet: boolean;
  uncappedProbDir: number | null;
  brainVersion: string | null;
  gateVersion?: string | null;
  result: string | null;
  correct: boolean | null;
  pnl: number | null;
};

export const MINUTE_5_LOCK_OFFSET_MS = 5 * 60_000;
// A normal minute-5 timer tick starts at open + 5 minutes, but the feed fetch
// finishes just after that time. This small grace covers fetch time (the
// parallel feed timeouts can take about 20 seconds in the worst case) without
// weakening the look-ahead check. Inputs after the cutoff are after lock.
export const MINUTE_5_FETCH_GRACE_MS = 20_000;
// Rows recorded before grace_ms was stored keep this fixed 20-second grace.
// It is separate from the current constant so a later grace change cannot
// relabel or re-audit those rows.
export const LEGACY_MINUTE_5_FETCH_GRACE_MS = 20_000;

export function rowGraceMs(r: { graceMs?: number | null }): number {
  const stored = r.graceMs;
  return typeof stored === "number" && Number.isFinite(stored) && stored >= 0
    ? stored
    : LEGACY_MINUTE_5_FETCH_GRACE_MS;
}

// Positive means the lock landed after this row's stored grace. Null means
// the row has no lock-delay measurement (missed or old rows).
export function rowOverGraceMs(r: { lockDelayMs?: number | null; graceMs?: number | null }): number | null {
  const delay = r.lockDelayMs;
  if (typeof delay !== "number" || !Number.isFinite(delay)) return null;
  return delay - rowGraceMs(r);
}

export function isOverGrace(r: { lockDelayMs?: number | null; graceMs?: number | null }): boolean {
  const excess = rowOverGraceMs(r);
  return excess != null && excess > 0;
}

export function minute5InputCutoffMs(openMs: number, graceMs: number = MINUTE_5_FETCH_GRACE_MS): number {
  return openMs + MINUTE_5_LOCK_OFFSET_MS + graceMs;
}

const roundCents = (n: number) => Math.round(n * 100);
const sameCents = (a: number | null | undefined, b: number | null | undefined) =>
  a != null && b != null && Number.isFinite(a) && Number.isFinite(b) && roundCents(a) === roundCents(b);

// The values the live call card reads once a window has a recorded row.
export function recordedCardOf(r: AuditRowInput & { quiet?: boolean; uncappedProbDir?: number | null; buyersPct?: number | null; sellersPct?: number | null }): RecordedCard {
  const probUp = r.probUp ?? (r.direction === "UP"
    ? r.probDir
    : r.probDir != null ? Math.round((100 - r.probDir) * 10) / 10 : null);
  return {
    locked: true,
    direction: r.direction,
    probDir: r.probDir,
    probUp,
    flipRisk: r.flipRisk,
    askDir: r.askDir,
    edge: r.edge,
    spot: r.spot,
    floorStrike: r.floorStrike,
    trade: r.trade,
    contracts: r.contracts,
    fee: r.fee,
    cost: r.entryCost ?? r.cost,
    buyersPct: r.buyersPct ?? null,
    sellersPct: r.sellersPct ?? null,
    quiet: r.quiet ?? false,
    uncappedProbDir: r.uncappedProbDir ?? null,
    brainVersion: r.brainVersion,
    result: r.result,
    correct: r.correct,
    pnl: r.pnl,
  };
}

export function isProofCaptured(r: Pick<AuditRowInput, "status" | "settlementResultRaw" | "settlementValue" | "settlementStatus" | "settlementTs">): boolean {
  return r.status === "graded"
    && (r.settlementResultRaw != null || r.settlementValue != null || r.settlementStatus != null || r.settlementTs != null);
}

export function proofSourceLabel(r: Pick<AuditRowInput, "status" | "settlementResultRaw">): string {
  if (r.status !== "graded") return "";
  if (r.settlementResultRaw != null) return "Kalshi market API — raw result and settlement details captured when graded";
  return "Kalshi market API — settlement details captured when graded (raw result absent)";
}

function cardFailuresOf(r: AuditRowInput): string[] {
  if (r.status === "missed" || r.status === "void") return [];
  const f: string[] = [];
  const dirOk = r.direction === "UP" || r.direction === "DOWN";
  if (!dirOk) f.push("Call direction is missing");
  if (r.probDir == null || r.probDir < 0 || r.probDir > 100) f.push("Call confidence is missing or out of range");
  if (dirOk && r.probDir != null) {
    const card = recordedCardOf(r);
    const expectedUp = r.direction === "UP" ? r.probDir : Math.round((100 - r.probDir) * 10) / 10;
    if (card.probUp == null || Math.abs(card.probUp - expectedUp) > 0.11) f.push("UP/DOWN split does not match the call");
  }
  if (r.flipRisk == null || r.flipRisk < 0 || r.flipRisk > 100) f.push("Flip risk is missing or out of range");
  if (r.askDir != null && !(r.askDir > 0 && r.askDir < 1)) f.push("Ask is outside 0–100¢");
  if (r.trade && r.askDir == null) f.push("Traded window has no entry ask");
  if (r.probDir != null && r.askDir != null && r.askDir > 0 && r.askDir < 1) {
    const expectedEdge = r.probDir / 100 - r.askDir;
    if (r.edge == null || Math.abs(r.edge - expectedEdge) > 0.0002) f.push("Edge does not equal confidence − ask");
  }
  if (r.spot == null || !Number.isFinite(r.spot)) f.push("Spot is missing");
  if (r.brainVersion != null && r.brainVersion !== "kronos29" && r.brainVersion !== "extreme-v2") f.push("Brain version is not recognized");
  // Graded P&L is verified once in the settlement group; here only pending rows are checked.
  if (r.status === "pending" && r.pnl != null) f.push("Pending window already has P&L");
  return f;
}

function lockFailuresOf(r: AuditRowInput): string[] {
  const cost = r.entryCost ?? r.cost;
  if (!r.trade) {
    return r.stake === 0 && r.contracts == null && r.fee == null && cost == null
      ? [] : ["No-trade row has paper trade terms"];
  }
  const f: string[] = [];
  if (r.lockedAt == null || r.entryCost == null || r.contracts == null || r.fee == null || r.askDir == null) {
    f.push("Lock receipt is incomplete");
  }
  const computed = r.contracts != null && r.askDir != null && r.fee != null ? r.contracts * r.askDir + r.fee : null;
  if (!sameCents(computed, cost)) f.push("Entry cost does not equal contracts × ask + fee");
  if (!sameCents(r.entryCost ?? r.cost, r.cost)) f.push("Ledger cost does not equal stored entry cost");
  // H9 prospective cohort (gateVersion set): stake must equal entry cost.
  // Legacy rows keep the old convention (full fill stake 5.00 even when
  // cost < 5; partial stake = cost) — history is audited as recorded.
  const stakeOk = r.gateVersion
    ? (r.stake > 0 && r.stake <= 5 && sameCents(r.stake, cost))
    : (r.stake === 5 || (r.stake > 0 && r.stake <= 5 && sameCents(r.stake, cost)));
  if (cost == null || roundCents(cost) > 500 || !stakeOk) f.push("Entry cost or stake is outside the $5 rule");
  return f;
}

function inputFailuresOf(r: AuditRowInput): string[] {
  if (r.status === "missed" || r.status === "void") return [];
  const receipt = r.pointInTime ?? null;
  if (!receipt) return [];
  const f: string[] = [];
  // Check against the scheduled minute-5 lock time plus the grace stored on
  // this row at lock time, not the later actual record time or a later grace
  // constant. Legacy rows without a stored value keep the original 20s grace.
  // Rows without an open time keep the old cutoff.
  const scheduledMs = r.openTime ? minute5InputCutoffMs(Date.parse(r.openTime), rowGraceMs(r)) : NaN;
  const lockMs = Number.isFinite(scheduledMs) ? scheduledMs : (r.lockedAt ? Date.parse(r.lockedAt) : NaN);
  const isAfter = (timestamp: string | null | undefined): boolean => {
    if (!timestamp) return false;
    const ms = Date.parse(timestamp);
    return Number.isFinite(ms) && Number.isFinite(lockMs) && ms > lockMs;
  };
  const afterRanks = new Set<number>(receipt.afterLock ?? []);
  for (const input of r.factorInputs ?? []) {
    // C1: both the fetch-leg completion (receivedAt) and the source/data
    // timestamp (sourceAt) must be at or before the cutoff.
    if (isAfter(input.timestamp) || isAfter(input.receivedAt) || isAfter(input.sourceAt)) {
      afterRanks.add(input.rank);
    }
  }
  if ((isAfter(receipt.latestTimestamp) || isAfter(receipt.latestReceivedAt)
    || isAfter(receipt.latestSourceAt)) && afterRanks.size === 0) {
    f.push("Latest factor input timestamp is after the lock time");
  }
  if (afterRanks.size > 0) {
    const ranks = [...afterRanks].sort((a, b) => a - b).join(", ");
    f.push(`Factor input is after the lock time (rank ${ranks})`);
  }
  if (!receipt.ok && afterRanks.size === 0) f.push("Point-in-time input check failed");
  if (receipt.lockedAt != null && r.lockedAt != null && receipt.lockedAt !== r.lockedAt) {
    f.push("Input receipt lock time does not match row lockedAt");
  }
  return f;
}

function settlementFailuresOf(r: AuditRowInput): string[] {
  if (r.status !== "graded") return [];
  const f: string[] = [];
  const resultOk = r.result === "UP" || r.result === "DOWN";
  if (!resultOk) f.push("Official result is missing");
  if (r.expirationValue == null) {
    f.push("Expiration value is missing");
  } else if (resultOk) {
    const derived = r.expirationValue >= r.floorStrike ? "UP" : "DOWN";
    if (derived !== r.result) f.push("Expiration value and target do not give the recorded result");
  }
  if (r.direction === "UP" || r.direction === "DOWN") {
    const derivedCorrect = r.result === r.direction;
    if (r.correct == null || r.correct !== derivedCorrect) f.push("Correct flag does not match call vs result");
  } else {
    f.push("Recorded call is missing");
  }
  if (r.trade) {
    // Prospective cohort: win = contracts - cost, loss = -cost (stake = cost).
    // Legacy: win = contracts - stake, loss = -stake, as recorded.
    const basis = r.gateVersion ? (r.entryCost ?? r.cost ?? r.stake) : r.stake;
    const expectedPnl = r.correct == null || r.contracts == null ? null : r.correct ? r.contracts - basis : -basis;
    if (expectedPnl == null || r.pnl == null || !sameCents(expectedPnl, r.pnl)) f.push("P&L does not match the win/loss formula for its cohort");
  } else if (r.pnl != null) {
    f.push("No-trade row has P&L");
  }
  if (r.settlementResultRaw != null) {
    const mapped = r.settlementResultRaw === "yes" ? "UP" : r.settlementResultRaw === "no" ? "DOWN" : null;
    if (mapped == null || mapped !== r.result) f.push("Raw Kalshi result does not match the recorded result");
  }
  if (r.settlementValue != null && resultOk) {
    const expectedPayout = r.result === "UP" ? 1 : 0;
    if (Math.abs(r.settlementValue - expectedPayout) >= 0.005) f.push("Kalshi payout value does not match the result");
  }
  return f;
}

export function auditRow(r: AuditRowInput): AuditRowSummary {
  const cardApplicable = r.status !== "missed" && r.status !== "void";
  const cardFailures = cardFailuresOf(r);
  const lockFailures = lockFailuresOf(r);
  const inputFailures = inputFailuresOf(r);
  const settlementFailures = settlementFailuresOf(r);
  const cardMatchesRow = cardApplicable ? cardFailures.length === 0 : null;
  const lockOk = r.trade ? lockFailures.length === 0 : lockFailures.length ? false : null;
  const inputOk = cardApplicable && r.pointInTime ? inputFailures.length === 0 : null;
  const settlementOk = r.status === "graded" ? settlementFailures.length === 0 : null;
  const failures = [
    ...cardFailures.map((m) => `Card: ${m}`),
    ...lockFailures.map((m) => `Lock: ${m}`),
    ...inputFailures.map((m) => `Inputs: ${m}`),
    ...settlementFailures.map((m) => `Settlement: ${m}`),
  ];
  return {
    cardApplicable,
    cardMatchesRow,
    lockOk,
    inputOk,
    settlementOk,
    proofCaptured: isProofCaptured(r),
    ok: failures.length === 0,
    cardFailures,
    lockFailures,
    inputFailures,
    settlementFailures,
    failures,
    mismatches: failures.length,
  };
}

export function summarizeTiming(
  rows: Array<Pick<AuditRowInput, "fetchMs" | "lockDelayMs" | "graceMs">>,
): TimingSummary {
  let timed = 0;
  let withinGrace = 0;
  let overGrace = 0;
  let fetchCount = 0;
  let fetchSum = 0;
  let fetchMaxMs: number | null = null;
  let delayCount = 0;
  let delaySum = 0;
  let lockDelayMaxMs: number | null = null;
  let maxOverGraceMs: number | null = null;

  for (const r of rows) {
    const fetchMs = r.fetchMs;
    if (typeof fetchMs === "number" && Number.isFinite(fetchMs)) {
      fetchCount++;
      fetchSum += fetchMs;
      fetchMaxMs = fetchMaxMs == null ? fetchMs : Math.max(fetchMaxMs, fetchMs);
    }
    const excess = rowOverGraceMs(r);
    if (excess == null || r.lockDelayMs == null) continue;
    timed++;
    delayCount++;
    delaySum += r.lockDelayMs;
    lockDelayMaxMs = lockDelayMaxMs == null ? r.lockDelayMs : Math.max(lockDelayMaxMs, r.lockDelayMs);
    if (excess > 0) {
      overGrace++;
      maxOverGraceMs = maxOverGraceMs == null ? excess : Math.max(maxOverGraceMs, excess);
    } else {
      withinGrace++;
    }
  }

  return {
    timed,
    withinGrace,
    overGrace,
    fetchAvgMs: fetchCount ? Math.round(fetchSum / fetchCount) : null,
    fetchMaxMs,
    lockDelayAvgMs: delayCount ? Math.round(delaySum / delayCount) : null,
    lockDelayMaxMs,
    maxOverGraceMs,
  };
}

export function summarizeAudit(rows: AuditRowInput[]): AuditSummary {
  let cardMismatches = 0;
  let lockMismatches = 0;
  let inputMismatches = 0;
  let settlementMismatches = 0;
  let matched = 0;
  let checked = 0;
  let proofCaptured = 0;
  let proofLegacy = 0;
  let pending = 0;
  let graded = 0;
  let missed = 0;
  let voided = 0;
  const failed: AuditFailure[] = [];

  for (const r of rows) {
    const a = auditRow(r);
    if (r.status === "pending") pending++;
    if (r.status === "graded") graded++;
    if (r.status === "missed") missed++;
    if (r.status === "void") voided++;
    if (a.proofCaptured) proofCaptured++;
    if (r.status === "graded" && !a.proofCaptured) proofLegacy++;
    if (r.status === "missed" || r.status === "void") continue;
    checked++;
    if (a.ok) matched++;
    cardMismatches += a.cardFailures.length;
    lockMismatches += a.lockFailures.length;
    inputMismatches += a.inputFailures.length;
    settlementMismatches += a.settlementFailures.length;
    for (const [group, list] of [["card", a.cardFailures], ["lock", a.lockFailures], ["inputs", a.inputFailures], ["settlement", a.settlementFailures]] as const) {
      for (const message of list) failed.push({ ticker: r.ticker, group, message });
    }
  }

  return {
    total: rows.length,
    checked,
    matched,
    mismatches: failed.length,
    allMatch: failed.length === 0,
    cardMismatches,
    lockMismatches,
    inputMismatches,
    settlementMismatches,
    proofCaptured,
    proofLegacy,
    pending,
    graded,
    missed,
    void: voided,
    failed: failed.slice(0, 25),
  };
}
