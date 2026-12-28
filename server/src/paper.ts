// Shared paper sizing math for the server decision and the client live display.
// Kalshi taker fee in cents: ceil(0.07 * C * P * (1-P) * 100). The epsilon
// keeps exact-cent results (e.g. 100 contracts at 50c = 175c) from rounding up
// because of binary floating-point noise.
//
// Prospective gate cohort (audit K2, 2026-12-28): rows recorded under
// GATE_VERSION are decided by net-of-fee edge, a VWAP re-run of the full
// gate on the actual fill, missing-book = NO TRADE, and stake = entry cost
// (win = contracts - cost, loss = -cost). Pre-cohort rows keep their
// legacy stake convention in grading/audit; history is never rewritten.
export const GATE_VERSION = "k2-net-edge-vwap-coverage-2026-12-28";
export const PAPER_BUDGET = 5;
export const MIN_NET_EDGE = 0.04;
export const MIN_PROB_DIR = 55;
export const MAX_ASK = 0.92;
export const MIN_ASK = 0.05;

export function kalshiFeeCents(contracts: number, price: number): number {
  return Math.max(0, Math.ceil(7 * contracts * price * (1 - price) - 1e-9));
}

// Total entry cost in dollars including the fee.
export function paperCost(contracts: number, askDir: number, fee: number): number {
  return contracts * askDir + fee;
}

// Largest fractional contract count whose price + cent-rounded fee fits the
// $5 budget. Binary search avoids fixed-point oscillation at fee steps.
// `cost` is the total entry cost in dollars, including the fee.
export function paperSize(askDir: number, stake = 5): { contracts: number; fee: number; cost: number } {
  const stakeCents = stake * 100;
  const priceCents = askDir * 100;
  let lo = 0, hi = stakeCents / priceCents;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const spendCents = mid * priceCents + kalshiFeeCents(mid, askDir);
    if (spendCents <= stakeCents - 1e-7) lo = mid; else hi = mid;
  }
  const fee = kalshiFeeCents(lo, askDir) / 100;
  return { contracts: lo, fee, cost: paperCost(lo, askDir, fee) };
}

/** Fee per contract in dollars at the planned size (cent-rounded total). */
export function feePerContract(askDir: number, contracts?: number): number {
  const n = contracts != null && contracts > 0 ? contracts : paperSize(askDir).contracts;
  if (!(n > 0) || !(askDir > 0) || askDir >= 1) return 0;
  return kalshiFeeCents(n, askDir) / 100 / n;
}

/** Gross edge (prob - ask) and net edge after the Kalshi taker fee (H8). */
export function netEdge(probDir: number, askDir: number, contracts?: number): {
  grossEdge: number; feePerContract: number; netEdge: number;
} {
  const grossEdge = probDir / 100 - askDir;
  const fee = feePerContract(askDir, contracts);
  return { grossEdge, feePerContract: fee, netEdge: grossEdge - fee };
}

export type PaperGate = {
  ok: boolean;
  grossEdge: number | null;
  netEdge: number | null;
  feePerContract: number | null;
  reasons: string[];
};

/**
 * Full paper gate at a given price (quoted ask or fill VWAP): prob >= 55,
 * ask within 5c-92c, and NET edge after fees >= 4pts (C3/H8). Re-run on
 * the VWAP of the actual fill — a fill that walks the book to a price
 * that destroys the edge is not a trade.
 */
export function evaluatePaperGate(
  probDir: number | null | undefined, askDir: number | null | undefined, contracts?: number,
): PaperGate {
  if (probDir == null || !Number.isFinite(probDir) || askDir == null
    || !Number.isFinite(askDir) || askDir <= 0 || askDir >= 1) {
    return { ok: false, grossEdge: null, netEdge: null, feePerContract: null, reasons: ["no live ask/probability"] };
  }
  const e = netEdge(probDir, askDir, contracts);
  const reasons: string[] = [];
  if (probDir < MIN_PROB_DIR) reasons.push(`lean ${probDir.toFixed(1)} < ${MIN_PROB_DIR}`);
  if (askDir < MIN_ASK || askDir > MAX_ASK) {
    reasons.push(`ask ${(askDir * 100).toFixed(1)}¢ outside ${MIN_ASK * 100}¢–${MAX_ASK * 100}¢ band`);
  }
  if (e.netEdge < MIN_NET_EDGE) {
    reasons.push(`net edge ${(e.netEdge * 100).toFixed(1)}pts after fees < ${(MIN_NET_EDGE * 100).toFixed(1)} required `
      + `(gross ${(e.grossEdge * 100).toFixed(1)}pts, fee ${(e.feePerContract * 100).toFixed(2)}¢/contract)`);
  }
  return { ok: reasons.length === 0, grossEdge: e.grossEdge, netEdge: e.netEdge, feePerContract: e.feePerContract, reasons };
}

export type AskLevel = { price: number; size: number };
export type FillStatus = "FILLED" | "PARTIAL" | "THIN" | "UNKNOWN" | "GATE_FAIL";
export type FillPlan = {
  status: FillStatus;
  plannedContracts: number | null;
  depthAtAsk: number | null;
  contracts: number | null;
  ask: number | null;
  fee: number | null;
  cost: number | null;
  /** Prospective cohort: stake always equals entry cost (H9). */
  stake: number;
  trade: boolean;
  gate: PaperGate;
  gateVersion: string;
};

function cleanLevels(levels: AskLevel[] | null | undefined): AskLevel[] {
  if (!Array.isArray(levels)) return [];
  return levels
    .map((l) => ({ price: Number(l.price), size: Number(l.size) }))
    .filter((l) => Number.isFinite(l.price) && l.price > 0 && l.price < 1 && Number.isFinite(l.size) && l.size > 0)
    .sort((a, b) => a.price - b.price);
}

/**
 * Realistic paper fill against the ask ladder (C3/C4/H9). A $5-budget
 * market order walks the book; the FULL gate (net edge >= 4pts after
 * fees, prob >= 55, VWAP <= 92c) is re-run on the fill VWAP. If the
 * planned size fails at its VWAP, the fill is reduced to the largest
 * gate-passing prefix and labeled PARTIAL; if no meaningful prefix
 * passes, it aborts as GATE_FAIL / NO TRADE. A missing order book is
 * UNKNOWN and NO TRADE — never a full quoted-ask fill. Depth at ask
 * counts only levels at the ask, not ask+0.5c. Stake = entry cost.
 */
export function planPaperFill(
  askDir: number,
  levels: AskLevel[] | null | undefined,
  stake = PAPER_BUDGET,
  probDir?: number | null,
): FillPlan {
  const planned = paperSize(askDir, stake);
  const noTrade = (status: FillStatus, depthAtAsk: number | null, gate: PaperGate): FillPlan => ({
    status, plannedContracts: planned.contracts, depthAtAsk,
    contracts: null, ask: askDir, fee: null, cost: null,
    stake: 0, trade: false, gate, gateVersion: GATE_VERSION,
  });
  if (levels == null) {
    // C4: missing book fails closed.
    return noTrade("UNKNOWN", null, evaluatePaperGate(probDir, askDir, planned.contracts));
  }
  const book = cleanLevels(levels);
  const depthAtAsk = book.filter((l) => l.price <= askDir + 1e-9).reduce((a, l) => a + l.size, 0);
  const totalDepth = book.reduce((a, l) => a + l.size, 0);
  if (totalDepth <= 1e-9) {
    return noTrade("THIN", depthAtAsk, evaluatePaperGate(probDir, askDir, planned.contracts));
  }
  const quote = (n: number) => {
    if (n <= 0) return { sum: 0, vwap: 0, feeCents: 0, totalCents: 0 };
    let need = n;
    let sum = 0;
    for (const level of book) {
      if (need <= 1e-12) break;
      const take = Math.min(need, level.size);
      sum += take * level.price;
      need -= take;
    }
    if (need > 1e-8) return null;
    const vwap = sum / n;
    const feeCents = kalshiFeeCents(n, vwap);
    return { sum, vwap, feeCents, totalCents: sum * 100 + feeCents };
  };
  // Largest size within budget whose VWAP still passes the full gate.
  // VWAP is non-decreasing in size, so gate passage is monotone enough
  // for binary search (fee rounding can wiggle by <0.1pt; the final
  // candidate is re-checked exactly below).
  const budgetCents = stake * 100;
  const passes = (n: number): boolean => {
    if (n <= 1e-9) return false;
    const q = quote(n);
    if (!q || q.totalCents > budgetCents - 1e-7) return false;
    return evaluatePaperGate(probDir, q.vwap, n).ok;
  };
  const maxN = Math.min(planned.contracts, totalDepth);
  let lo = 0, hi = maxN;
  if (passes(maxN)) {
    lo = maxN;
  } else {
    for (let i = 0; i < 80; i++) {
      const mid = (lo + hi) / 2;
      if (passes(mid)) lo = mid; else hi = mid;
    }
  }
  const filled = lo;
  const q = quote(filled);
  // A fraction-of-a-contract stub that only passes because the fee rounds
  // to a cent is not a trade; require at least half a contract.
  if (filled < 0.5 || !q) {
    const atPlanned = quote(Math.min(maxN, planned.contracts));
    return noTrade("GATE_FAIL", depthAtAsk,
      evaluatePaperGate(probDir, atPlanned?.vwap ?? askDir, Math.min(maxN, planned.contracts)));
  }
  const avgAsk = Math.round(q.vwap * 1e6) / 1e6;
  const gate = evaluatePaperGate(probDir, avgAsk, filled);
  if (!gate.ok) return noTrade("GATE_FAIL", depthAtAsk, gate);
  const fee = q.feeCents / 100;
  const cost = Math.round((filled * avgAsk + fee) * 100) / 100;
  const full = filled >= planned.contracts - 1e-6;
  return {
    status: full ? "FILLED" : "PARTIAL",
    plannedContracts: planned.contracts,
    depthAtAsk,
    contracts: filled,
    ask: avgAsk,
    fee,
    cost,
    stake: cost,
    trade: true,
    gate,
    gateVersion: GATE_VERSION,
  };
}
