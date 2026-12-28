// Official-settlement parsing (audit H6). A window/shadow row is graded only
// from a market whose status is settled/determined/finalized AND which carries
// an explicit yes/no result, whose ticker matches the row, and whose floor
// strike (when present) matches the recorded strike. Determined/settled with
// no result yet stays pending (result may post later) — never terminal-voided.
// Only an explicit void/cancelled status is terminal void. Expiration value
// alone never grades a row (it can appear before determination).
export type SettlementParse =
  | { kind: "graded"; result: "UP" | "DOWN"; expirationValue: number | null; rawResult: string; status: string }
  | { kind: "void"; expirationValue: number | null; status: string }
  | { kind: "pending"; reason: string };

const GRADEABLE = new Set(["settled", "determined", "finalized"]);
const VOID = new Set(["void", "voided", "cancelled", "canceled"]);

export function parseSettlement(
  mkt: any,
  expected: { ticker: string; floorStrike: number },
): SettlementParse {
  if (!mkt || typeof mkt !== "object") return { kind: "pending", reason: "no market payload" };
  if (typeof mkt.ticker === "string" && mkt.ticker !== expected.ticker) {
    return { kind: "pending", reason: `ticker mismatch: got ${mkt.ticker}, expected ${expected.ticker}` };
  }
  if (mkt.ticker == null) return { kind: "pending", reason: "market payload has no ticker" };
  const strikeRaw = mkt.floor_strike;
  if (strikeRaw != null && strikeRaw !== "") {
    const strike = Number(strikeRaw);
    if (!Number.isFinite(strike) || Math.abs(strike - expected.floorStrike) > 0.01) {
      return { kind: "pending", reason: `floor strike mismatch: got ${strikeRaw}, expected ${expected.floorStrike}` };
    }
  }
  const status = typeof mkt.status === "string" ? mkt.status.toLowerCase() : "";
  const expVal = mkt.expiration_value !== "" && mkt.expiration_value != null
    && Number.isFinite(Number(mkt.expiration_value)) ? Number(mkt.expiration_value) : null;
  if (VOID.has(status)) return { kind: "void", expirationValue: expVal, status };
  const rawResult = typeof mkt.result === "string" ? mkt.result.toLowerCase() : "";
  if (!GRADEABLE.has(status)) {
    return { kind: "pending", reason: `status ${status || "(missing)"} is not settled/determined/finalized` };
  }
  if (rawResult !== "yes" && rawResult !== "no") {
    return { kind: "pending", reason: `${status} with no yes/no result yet — stays pending, not voided` };
  }
  return {
    kind: "graded",
    result: rawResult === "yes" ? "UP" : "DOWN",
    expirationValue: expVal,
    rawResult,
    status,
  };
}
