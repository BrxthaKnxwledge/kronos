// Shared paper sizing math for the server decision and the client live display.
// Kalshi taker fee in cents: ceil(0.07 * C * P * (1-P) * 100). The epsilon
// keeps exact-cent results (e.g. 100 contracts at 50c = 175c) from rounding up
// because of binary floating-point noise.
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

export type AskLevel = { price: number; size: number };
export type FillStatus = "FILLED" | "PARTIAL" | "THIN" | "UNKNOWN";
export type FillPlan = {
  status: FillStatus;
  plannedContracts: number | null;
  depthAtAsk: number | null;
  contracts: number | null;
  ask: number | null;
  fee: number | null;
  cost: number | null;
  stake: number;
  trade: boolean;
};

function cleanLevels(levels: AskLevel[] | null | undefined): AskLevel[] {
  if (!Array.isArray(levels)) return [];
  return levels
    .map((l) => ({ price: Number(l.price), size: Number(l.size) }))
    .filter((l) => Number.isFinite(l.price) && l.price > 0 && l.price < 1 && Number.isFinite(l.size) && l.size > 0)
    .sort((a, b) => a.price - b.price);
}

/**
 * Realistic paper fill against the ask ladder. A $5 market order walks the
 * book: the best ask fills first, then worse levels. If the top ask has less
 * than the planned size, the average fill price is worse than the quote. A
 * partial fill keeps only the affordable contracts and sets stake to the real
 * entry cost (<= $5). A thin book with no affordable size is NO TRADE.
 * Missing order book data returns UNKNOWN and keeps the original quote fill.
 */
export function planPaperFill(askDir: number, levels: AskLevel[] | null | undefined, stake = 5): FillPlan {
  const planned = paperSize(askDir, stake);
  if (levels == null) {
    return {
      status: "UNKNOWN", plannedContracts: planned.contracts, depthAtAsk: null,
      contracts: planned.contracts, ask: askDir, fee: planned.fee, cost: planned.cost,
      stake, trade: true,
    };
  }
  const book = cleanLevels(levels);
  const depthAtAsk = book.filter((l) => l.price <= askDir + 0.005).reduce((a, l) => a + l.size, 0);
  if (depthAtAsk >= planned.contracts - 1e-9) {
    return {
      status: "FILLED", plannedContracts: planned.contracts, depthAtAsk,
      contracts: planned.contracts, ask: askDir, fee: planned.fee, cost: planned.cost,
      stake, trade: true,
    };
  }
  const totalDepth = book.reduce((a, l) => a + l.size, 0);
  if (totalDepth <= 1e-9) {
    return {
      status: "THIN", plannedContracts: planned.contracts, depthAtAsk, contracts: null,
      ask: askDir, fee: null, cost: null, stake: 0, trade: false,
    };
  }
  const maxN = Math.min(planned.contracts, totalDepth);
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
  const budgetCents = stake * 100;
  let lo = 0, hi = maxN;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const q = quote(mid);
    if (q && q.totalCents <= budgetCents - 1e-7) lo = mid; else hi = mid;
  }
  const filled = lo;
  const q = quote(filled);
  if (filled <= 1e-9 || !q) {
    return {
      status: "THIN", plannedContracts: planned.contracts, depthAtAsk, contracts: null,
      ask: askDir, fee: null, cost: null, stake: 0, trade: false,
    };
  }
  const avgAsk = Math.round(q.vwap * 1e6) / 1e6;
  const fee = q.feeCents / 100;
  const cost = Math.round((filled * avgAsk + fee) * 100) / 100;
  const full = filled >= planned.contracts - 1e-6;
  return {
    status: full ? "FILLED" : "PARTIAL",
    plannedContracts: planned.contracts,
    depthAtAsk,
    contracts: full ? planned.contracts : filled,
    ask: avgAsk,
    fee,
    cost,
    stake: full ? stake : cost,
    trade: true,
  };
}
