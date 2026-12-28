import { describe, expect, test } from "bun:test";
import { medianSpot, parseBitstampTicker, parseCoinbaseTicker } from "../src/public-feed";

describe("static public feed fallback", () => {
  test("parses public tickers and rejects malformed values", () => {
    expect(parseCoinbaseTicker({ price: "48679.79", time: "2026-12-28T15:28:47Z" })?.price).toBe(48679.79);
    expect(parseBitstampTicker({ last: "48680", timestamp: "1798471727" })?.source).toBe("Bitstamp");
    expect(parseCoinbaseTicker({ price: "nope" })).toBeNull();
    expect(parseBitstampTicker(null)).toBeNull();
  });
  test("median never invents a price", () => {
    expect(medianSpot([])).toBeNull();
    expect(medianSpot([
      { source: "a", price: 100, at: "" }, { source: "b", price: 102, at: "" },
    ])).toBe(101);
  });
});
