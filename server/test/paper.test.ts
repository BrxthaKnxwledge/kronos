import { describe, expect, test } from "bun:test";
import { kalshiFeeCents, paperCost, paperSize } from "../src/paper";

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
