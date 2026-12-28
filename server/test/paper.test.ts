import { describe, expect, test } from "bun:test";
import { kalshiFeeCents, paperCost, paperSize, planPaperFill } from "../src/paper";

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

  test("paperSize stays within the stake and uses the whole budget closely", () => {
    for (const ask of [0.05, 0.25, 0.5, 0.75, 0.95]) {
      for (const stake of [5, 10]) {
        const size = paperSize(ask, stake);
        expect(size.contracts).toBeGreaterThan(0);
        expect(size.fee).toBeCloseTo(kalshiFeeCents(size.contracts, ask) / 100, 10);
        expect(size.cost).toBeCloseTo(paperCost(size.contracts, ask, size.fee), 10);
        expect(size.cost).toBeLessThanOrEqual(stake + 1e-9);
        expect(size.cost).toBeGreaterThan(stake - 0.05);
      }
    }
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
    const plan = planPaperFill(0.55, [{ price: 0.55, size: 100 }]);
    const expected = paperSize(0.55, 5);
    expect(plan.status).toBe("FILLED");
    expect(plan.trade).toBe(true);
    expect(plan.contracts).toBe(expected.contracts);
    expect(plan.ask).toBe(0.55);
    expect(plan.cost).toBeCloseTo(expected.cost, 6);
    expect(plan.stake).toBe(5);
    expect(plan.depthAtAsk).toBe(100);
  });

  test("PARTIAL walks to worse levels and stores real entry cost as stake", () => {
    const planned = paperSize(0.55, 5);
    const plan = planPaperFill(0.55, [
      { price: 0.55, size: 2 },
      { price: 0.75, size: 20 },
    ]);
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
      const plan = planPaperFill(0.55, levels);
      expect(plan.status).toBe("THIN");
      expect(plan.trade).toBe(false);
      expect(plan.stake).toBe(0);
      expect(plan.contracts).toBeNull();
      expect(plan.depthAtAsk).toBe(0);
    }
  });

  test("UNKNOWN keeps the quoted-ask fill when the book is missing", () => {
    const plan = planPaperFill(0.60, null);
    const expected = paperSize(0.60, 5);
    expect(plan.status).toBe("UNKNOWN");
    expect(plan.trade).toBe(true);
    expect(plan.contracts).toBe(expected.contracts);
    expect(plan.ask).toBe(0.60);
    expect(plan.cost).toBeCloseTo(expected.cost, 6);
    expect(plan.depthAtAsk).toBeNull();
  });
});
