// Shared paper sizing math for the server decision and the client live display.
// Kalshi taker fee in cents: ceil(0.07 * C * P * (1-P) * 100). The epsilon
// keeps exact-cent results (e.g. 100 contracts at 50c = 175c) from rounding up
// because of binary floating-point noise.
//
// Prospective gate cohorts: K2 (2026-12-28) decided rows by net-of-fee
// edge, a VWAP re-run of the full gate on the actual fill, missing-book =
// NO TRADE, and stake = entry cost (win = contracts - cost, loss = -cost).
// L2 / Methodology A (2026-12-28, boundary in methodology-a.ts) adds:
// INTEGER contracts only (Kalshi contracts are whole), and the taker fee
// rounded UP to whole cents PER BOOK LEVEL walked, not once on the VWAP.
// Rows recorded under earlier cohorts keep their fractional contracts /
// single-VWAP fee exactly as recorded; history is never rewritten.
export const GATE_VERSION = "mA-L2-integer-per-level-fees-2026-12-28";
export const LEGACY_GATE_VERSION_K2 = "k2-net-edge-vwap-coverage-2026-12-28";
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

// Largest INTEGER contract count whose price + cent-rounded fee fits the
// budget (L2). Zero when even one contract + fee exceeds the budget.
export function paperSize(askDir: number, stake = 5): { contracts: number; fee: number; cost: number } {
  if (!Number.isFinite(askDir) || askDir <= 0 || askDir >= 1 || !(stake > 0)) {
    return { contracts: 0, fee: 0, cost: 0 };
  }
  const budgetCents = Math.round(stake * 100);
  let contracts = Math.floor(budgetCents / (askDir * 100));
  while (contracts > 0
    && contracts * askDir * 100 + kalshiFeeCents(contracts, askDir) > budgetCents + 1e-9) {
    contracts--;
  }
  while ((contracts + 1) * askDir * 100 + kalshiFeeCents(contracts + 1, askDir) <= budgetCents + 1e-9) {
    contracts++;
  }
  const fee = kalshiFeeCents(contracts, askDir) / 100;
  return { contracts, fee, cost: Math.round(paperCost(contracts, askDir, fee) * 100) / 100 };
}

/** Fee per contract in dollars at the planned size (cent-rounded total). */
export function feePerContract(askDir: number, contracts?: number): number {
  const n = contracts != null && contracts > 0 ? contracts : paperSize(askDir).contracts;
  if (!(n > 0) || !(askDir > 0) || askDir >= 1) return 0;
  return kalshiFeeCents(n, askDir) / 100 / n;
}

/** Gross edge (prob - ask) and net edge after the Kalshi taker fee (H8). */
export function netEdge(
  probDir: number, askDir: number, contracts?: number, feePerContractOverride?: number,
): { grossEdge: number; feePerContract: number; netEdge: number } {
  const grossEdge = probDir / 100 - askDir;
  const fee = feePerContractOverride != null && Number.isFinite(feePerContractOverride)
    ? feePerContractOverride
    : feePerContract(askDir, contracts);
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
  feePerContractOverride?: number,
): PaperGate {
  if (probDir == null || !Number.isFinite(probDir) || askDir == null
    || !Number.isFinite(askDir) || askDir <= 0 || askDir >= 1) {
    return { ok: false, grossEdge: null, netEdge: null, feePerContract: null, reasons: ["no live ask/probability"] };
  }
  const e = netEdge(probDir, askDir, contracts, feePerContractOverride);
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
 * Realistic paper fill against the ask ladder (C3/C4/H9 + L2). Integer
 * contracts only; each book level walked is a separate fill whose taker
 * fee rounds UP to whole cents at that level's price (per-level fees sum
 * to more than one fee on the VWAP — that is the point). The FULL gate
 * (net edge >= 4pts after the actual per-level fees, prob >= 55, VWAP
 * <= 92c) is re-run on the fill; the largest gate-passing integer prefix
 * within budget fills, labeled PARTIAL when below planned size. Missing
 * book = UNKNOWN / NO TRADE. Depth at ask counts whole contracts at the
 * ask. Stake = entry cost.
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
    return noTrade("UNKNOWN", null, evaluatePaperGate(probDir, askDir, planned.contracts));
  }
  const book = cleanLevels(levels)
    .map((l) => ({ price: l.price, size: Math.floor(l.size) }))
    .filter((l) => l.size >= 1);
  const depthAtAsk = book.filter((l) => l.price <= askDir + 1e-9).reduce((a, l) => a + l.size, 0);
  const totalDepth = book.reduce((a, l) => a + l.size, 0);
  if (totalDepth < 1 || planned.contracts < 1) {
    return noTrade("THIN", depthAtAsk, evaluatePaperGate(probDir, askDir, planned.contracts));
  }
  const budgetCents = Math.round(stake * 100);
  type Quote = {
    contracts: number; sumCents: number; feeCents: number; totalCents: number;
    vwap: number; levelsUsed: Array<{ price: number; take: number; feeCents: number }>;
  };
  const quote = (n: number): Quote | null => {
    if (!Number.isInteger(n) || n < 1) return null;
    let need = n;
    let sumCents = 0;
    let feeCents = 0;
    const levelsUsed: Quote["levelsUsed"] = [];
    for (const level of book) {
      if (need <= 0) break;
      const take = Math.min(need, level.size);
      const levelFeeCents = kalshiFeeCents(take, level.price); // L2: ceil per level
      sumCents += take * level.price * 100;
      feeCents += levelFeeCents;
      levelsUsed.push({ price: level.price, take, feeCents: levelFeeCents });
      need -= take;
    }
    if (need > 0) return null;
    return {
      contracts: n, sumCents, feeCents, totalCents: sumCents + feeCents,
      vwap: sumCents / 100 / n, levelsUsed,
    };
  };
  const gateFor = (q: Quote) => evaluatePaperGate(
    probDir, Math.round(q.vwap * 1e6) / 1e6, q.contracts,
    q.feeCents / 100 / q.contracts,
  );
  const maxN = Math.min(planned.contracts, totalDepth);
  let chosen: Quote | null = null;
  for (let n = maxN; n >= 1; n--) {
    const q = quote(n);
    if (!q || q.totalCents > budgetCents + 1e-9) continue;
    if (gateFor(q).ok) { chosen = q; break; }
  }
  if (!chosen) {
    const atMax = quote(maxN);
    return noTrade("GATE_FAIL", depthAtAsk,
      atMax ? gateFor(atMax) : evaluatePaperGate(probDir, askDir, planned.contracts));
  }
  const avgAsk = Math.round(chosen.vwap * 1e6) / 1e6;
  const gate = gateFor(chosen);
  const fee = chosen.feeCents / 100;
  const cost = Math.round(chosen.totalCents) / 100;
  return {
    status: chosen.contracts >= planned.contracts ? "FILLED" : "PARTIAL",
    plannedContracts: planned.contracts,
    depthAtAsk,
    contracts: chosen.contracts,
    ask: avgAsk,
    fee,
    cost,
    stake: cost,
    trade: true,
    gate,
    gateVersion: GATE_VERSION,
  };
}
