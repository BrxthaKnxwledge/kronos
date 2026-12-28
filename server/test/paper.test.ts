import { describe, expect, test } from "bun:test";
import { evaluatePaperGate, GATE_VERSION, kalshiFeeCents, netEdge, paperCost, paperSize, planPaperFill } from "../src/paper";

describe("paper sizing", () => {
  test("kalshiFeeCents rounds the Kalshi taker fee up to whole cents", () => {
    expect(kalshiFeeCents(0, 0.5)).toBe(0);
    expect(kalshiFeeCents(100, 0.5)).toBe(175);
    expect(kalshiFeeCents(10, 0.5)).toBe(18);
    expect(kalshiFeeCents(100, 0.4)).toBe(168);
    expect(kalshiFeeCents(100, 0)).toBe(0);
    expect(kalshiFeeCents(100, 1)).toBe(0);
  });

  test("paperCost adds contract cost and fee", () => {
    expect(paperCost(10, 0.5, 0.18)).toBeCloseTo(5.18, 10);
  });

  test("L2: paperSize is whole contracts, largest count inside the budget", () => {
    for (const ask of [0.05, 0.25, 0.5, 0.75, 0.95]) {
      for (const stake of [5, 10]) {
        const size = paperSize(ask, stake);
        expect(Number.isInteger(size.contracts)).toBe(true);
        expect(size.contracts).toBeGreaterThan(0);
        expect(size.fee).toBeCloseTo(kalshiFeeCents(size.contracts, ask) / 100, 10);
        expect(size.cost).toBeCloseTo(paperCost(size.contracts, ask, size.fee), 10);
        expect(size.cost).toBeLessThanOrEqual(stake + 1e-9);
        // One more whole contract would break the budget (integer sizing
        // can leave real cash unspent — that is the point, not a bug).
        const next = size.contracts + 1;
        expect(next * ask + kalshiFeeCents(next, ask) / 100).toBeGreaterThan(stake);
      }
    }
    // Exact: 55c, $5 -> 8 contracts (440c + 14c fee); 9 would be 495+16=511c.
    expect(paperSize(0.55, 5)).toEqual({ contracts: 8, fee: 0.14, cost: 4.54 });
    // No whole contract fits -> zero, never a fractional fill.
    expect(paperSize(0.99, 0.5).contracts).toBe(0);
  });

  test("paperSize uses fewer contracts at higher prices", () => {
    expect(paperSize(0.3).contracts).toBeGreaterThan(paperSize(0.7).contracts);
  });

  test("paperSize defaults to a $5 stake", () => {
    expect(paperSize(0.5)).toEqual(paperSize(0.5, 5));
  });
});

describe("paper fill realism", () => {
  test("FILLED when the top ask has enough depth for the planned size", () => {
    const plan = planPaperFill(0.55, [{ price: 0.55, size: 100 }], 5, 70);
    const expected = paperSize(0.55, 5);
    expect(plan.status).toBe("FILLED");
    expect(plan.trade).toBe(true);
    expect(plan.contracts).toBe(expected.contracts);
    expect(plan.ask).toBe(0.55);
    expect(plan.cost).toBeCloseTo(expected.cost, 6);
    // H9 prospective cohort: stake = entry cost, not the $5 budget.
    expect(plan.stake).toBe(plan.cost!);
    expect(plan.stake).toBeLessThanOrEqual(5);
    expect(plan.depthAtAsk).toBe(100);
    expect(plan.gateVersion).toBe(GATE_VERSION);
  });

  test("PARTIAL walks to worse levels and stores real entry cost as stake", () => {
    const planned = paperSize(0.55, 5);
    const plan = planPaperFill(0.55, [
      { price: 0.55, size: 2 },
      { price: 0.75, size: 20 },
    ], 5, 85);
    expect(plan.status).toBe("PARTIAL");
    expect(plan.trade).toBe(true);
    expect(plan.contracts!).toBeGreaterThan(0);
    expect(plan.contracts!).toBeLessThan(planned.contracts);
    expect(plan.ask!).toBeGreaterThan(0.55);
    expect(plan.cost!).toBeLessThanOrEqual(5 + 1e-9);
    expect(plan.stake).toBe(plan.cost!);
    expect(plan.depthAtAsk).toBe(2);
    expect(plan.plannedContracts).toBe(planned.contracts as number | null);
  });

  test("THIN is NO TRADE when the book has no depth", () => {
    for (const levels of [[], [{ price: 0.55, size: 0 }], [{ price: 0.80, size: -2 }]]) {
      const plan = planPaperFill(0.55, levels, 5, 70);
      expect(plan.status).toBe("THIN");
      expect(plan.trade).toBe(false);
      expect(plan.stake).toBe(0);
      expect(plan.contracts).toBeNull();
      expect(plan.depthAtAsk).toBe(0);
    }
  });

  test("C4: UNKNOWN missing book is NO TRADE, never a quoted-ask fill", () => {
    const plan = planPaperFill(0.60, null, 5, 80);
    expect(plan.status).toBe("UNKNOWN");
    expect(plan.trade).toBe(false);
    expect(plan.contracts).toBeNull();
    expect(plan.cost).toBeNull();
    expect(plan.stake).toBe(0);
    expect(plan.depthAtAsk).toBeNull();
  });

  test("C3: VWAP gate aborts/reduces a fill that destroys net edge", () => {
    // Quoted 55c passes at prob 62 (net edge ~5.3pts), but walking to 99c
    // destroys it: only the gate-passing prefix may fill, labeled PARTIAL.
    const plan = planPaperFill(0.55, [
      { price: 0.55, size: 1 },
      { price: 0.99, size: 100 },
    ], 5, 62);
    expect(plan.trade).toBe(true);
    expect(plan.status).toBe("PARTIAL");
    expect(plan.ask!).toBeLessThan(0.58);
    expect(plan.gate.ok).toBe(true);
    expect(plan.gate.netEdge!).toBeGreaterThanOrEqual(0.04);
    // No gate-passing prefix at all -> GATE_FAIL NO TRADE.
    const abort = planPaperFill(0.90, [{ price: 0.99, size: 100 }], 5, 95);
    expect(abort.status).toBe("GATE_FAIL");
    expect(abort.trade).toBe(false);
    // VWAP above 92c band never trades even at prob 99.
    const band = planPaperFill(0.93, [{ price: 0.93, size: 100 }], 5, 99);
    expect(band.trade).toBe(false);
  });

  test("H8: gate uses net edge after fees, not gross", () => {
    // Gross edge 4.5pts at 50c, fee ~1.75c/contract -> net ~2.75pts: fail.
    const gate = evaluatePaperGate(54.5 + 5, 0.55);
    expect(gate.grossEdge!).toBeCloseTo(0.045, 6);
    expect(gate.netEdge!).toBeLessThan(0.04);
    expect(gate.ok).toBe(false);
    expect(netEdge(70, 0.55).netEdge).toBeGreaterThan(0.04);
    expect(evaluatePaperGate(54, 0.40).ok).toBe(false); // prob < 55
  });

  test("depthAtAsk counts only levels at the ask", () => {
    const plan = planPaperFill(0.55, [
      { price: 0.55, size: 3 },
      { price: 0.554, size: 100 },
    ], 5, 70);
    expect(plan.depthAtAsk).toBe(3);
  });
});
