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
