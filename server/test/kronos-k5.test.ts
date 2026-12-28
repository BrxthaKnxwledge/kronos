// K5 regression tests (audit M3/M4/M7/M13/M14/M15/M16/M19/M20/M21).
// Pure helpers from server/src/robustness.ts plus scheduler/proxy behavior
// from standalone.ts. Brain math/Quiet 58 are untouched by K5; factor
// 22/24 zero-data cases assert UNAVAILABLE eligibility only.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildCsv, catchUpDue, csvCell, decisionAsk, decodeHistoryCursor,
  encodeHistoryCursor, finiteNumber, kalshiQuotesOf, marketWindowOf,
  newsFactorAvailable, nextBoundaryDelayMs, pageHistoryRows, parseGdeltDate,
  pruneWhaleTxs, quotePrice, rateLimitClientKey, readResponseTextCapped,
  selectCurrentMarket, whaleFactorAvailable, UpstreamBodyTooLargeError,
} from "../src/robustness";
import { startSchedulerLoop, waitForDrain } from "../src/standalone";

const NOW = Date.parse("2026-12-28T14:07:00.000Z");
const market = (over: Record<string, unknown> = {}) => ({
  ticker: "KXBTC15M-26DEC281415",
  open_time: "2026-12-28T14:00:00.000Z",
  close_time: "2026-12-28T14:15:00.000Z",
  floor_strike: "97000.00",
  status: "open",
  yes_bid_dollars: "0.5200", yes_ask_dollars: "0.5400",
  no_bid_dollars: "0.4500", no_ask_dollars: "0.4700",
  ...over,
});

describe("M3 market selection", () => {
  test("picks the current window, never expired or future", () => {
    const expired = market({
      ticker: "OLD", open_time: "2026-12-28T13:45:00.000Z",
      close_time: "2026-12-28T14:00:00.000Z",
    });
    const future = market({
      ticker: "NEXT", open_time: "2026-12-28T14:15:00.000Z",
      close_time: "2026-12-28T14:30:00.000Z",
    });
    expect(selectCurrentMarket([expired, future, market()], NOW)?.ticker)
      .toBe("KXBTC15M-26DEC281415");
    // 30s after close the old code still called it live; now no market.
    expect(selectCurrentMarket([expired, future], Date.parse("2026-12-28T14:00:30.000Z")))
      .toBeNull();
    expect(selectCurrentMarket([future], NOW)).toBeNull();
    expect(selectCurrentMarket([], NOW)).toBeNull();
    expect(selectCurrentMarket(null, NOW)).toBeNull();
  });
  test("rejects non-open status and invalid strike/times", () => {
    expect(selectCurrentMarket([market({ status: "closed" })], NOW)).toBeNull();
    expect(selectCurrentMarket([market({ status: "settled" })], NOW)).toBeNull();
    expect(selectCurrentMarket([market({ floor_strike: "abc" })], NOW)).toBeNull();
    expect(selectCurrentMarket([market({ floor_strike: 0 })], NOW)).toBeNull();
    expect(selectCurrentMarket([market({ floor_strike: NaN })], NOW)).toBeNull();
    expect(selectCurrentMarket([market({ open_time: "junk" })], NOW)).toBeNull();
    expect(selectCurrentMarket([market({ ticker: "" })], NOW)).toBeNull();
    expect(marketWindowOf(market())?.floorStrike).toBe(97000);
  });
});

describe("M3 crossed quotes + ask/book consistency", () => {
  test("crossed/locked/complement-violating quotes are rejected whole", () => {
    expect(kalshiQuotesOf(market()).crossed).toBe(false);
    expect(kalshiQuotesOf(market({ yes_bid_dollars: "0.5500" })).crossed).toBe(true);
    expect(kalshiQuotesOf(market({ yes_bid_dollars: "0.5400" })).crossed).toBe(true);
    expect(kalshiQuotesOf(market({ no_bid_dollars: "0.4700" })).crossed).toBe(true);
    expect(kalshiQuotesOf(market({
      yes_bid_dollars: "0.6000", yes_ask_dollars: "0.6200",
      no_bid_dollars: "0.5000", no_ask_dollars: "0.5200",
    })).crossed).toBe(true);
    expect(decisionAsk(market({ yes_bid_dollars: "0.5500" }), "UP", null)).toBeNull();
  });
  test("book best ask is the decision ask; empty side means no ask", () => {
    const levels = {
      UP: [{ price: 0.56, size: 10 }, { price: 0.55, size: 5 }],
      DOWN: [] as Array<{ price: number; size: number }>,
    };
    // Payload says 0.54, later book says 0.55 — gate and fill agree on book.
    expect(decisionAsk(market(), "UP", levels)).toBe(0.55);
    // Payload quotes a DOWN ask but the book side is empty: no ask.
    expect(decisionAsk(market(), "DOWN", levels)).toBeNull();
    expect(decisionAsk(market(), "UP", null)).toBe(0.54);
    expect(decisionAsk(market({ yes_ask_dollars: "junk" }), "UP", null)).toBeNull();
  });
});

describe("M4 finite checks", () => {
  test("finiteNumber/quotePrice reject NaN, Infinity, empty, junk", () => {
    expect(finiteNumber("12.5")).toBe(12.5);
    expect(finiteNumber(NaN)).toBeNull();
    expect(finiteNumber(Infinity)).toBeNull();
    expect(finiteNumber("")).toBeNull();
    expect(finiteNumber(null)).toBeNull();
    expect(finiteNumber(undefined)).toBeNull();
    expect(quotePrice("0.53")).toBe(0.53);
    expect(quotePrice(0)).toBeNull();
    expect(quotePrice(1)).toBeNull();
    expect(quotePrice("NaN")).toBeNull();
  });
});

describe("M7 slow-leg staleness", () => {
  test("whale prune by age regardless of fetch success", () => {
    const seen = new Map([
      ["a", { btc: 20, seenAt: NOW - 91 * 60_000 }],
      ["b", { btc: 20, seenAt: NOW - 89 * 60_000 }],
      ["c", { btc: 20, seenAt: NaN }],
    ]);
    expect(pruneWhaleTxs(seen, NOW)).toBe(2);
    expect([...seen.keys()]).toEqual(["b"]);
  });
  test("GDELT source date parses; junk is unknown, not fetch time", () => {
    expect(parseGdeltDate("20261228T134500Z")).toBe(Date.parse("2026-12-28T13:45:00.000Z"));
    expect(parseGdeltDate("2026-12-28T13:45:00Z")).toBe(Date.parse("2026-12-28T13:45:00.000Z"));
    expect(parseGdeltDate("junk")).toBeNull();
    expect(parseGdeltDate(undefined)).toBeNull();
  });
  test("factor 22/24 zero-data is unavailable, not LIVE 0", () => {
    expect(whaleFactorAvailable(null)).toBe(false);
    expect(whaleFactorAvailable({ stableChg1dPct: null })).toBe(false);
    expect(whaleFactorAvailable({ stableChg1dPct: 0 })).toBe(true);
    expect(newsFactorAvailable(null)).toBe(false);
    expect(newsFactorAvailable({ gdeltTone: null, rssTone: 0, rssCount3h: 0 })).toBe(false);
    expect(newsFactorAvailable({ gdeltTone: null, rssTone: 0, rssCount3h: 3 })).toBe(true);
    expect(newsFactorAvailable({ gdeltTone: 0.5, rssTone: null, rssCount3h: 0 })).toBe(true);
  });
});

describe("M13 scheduler boundaries + catch-up + proxy key", () => {
  test("next boundary delay aligns and never overshoots a full interval", () => {
    expect(nextBoundaryDelayMs(60_000, 60_000)).toBe(60_000);
    expect(nextBoundaryDelayMs(60_001, 60_000)).toBe(59_999);
    expect(nextBoundaryDelayMs(119_999, 60_000)).toBe(1);
    expect(nextBoundaryDelayMs(NaN, 60_000)).toBe(0);
  });
  test("catch-up only inside grace", () => {
    expect(catchUpDue(100_000, 130_000, 90_000)).toBe(true);
    expect(catchUpDue(100_000, 200_000, 90_000)).toBe(false);
    expect(catchUpDue(null, 130_000, 90_000)).toBe(false);
  });
  test("long tick does not skip the next boundary: catch-up runs on completion", async () => {
    // Interval 120ms; first tick (runOnStart) blocks ~260ms, spanning at
    // least one boundary. The missed boundary must catch up promptly after
    // completion (grace = min(interval, 90s) = 120ms — allow slack by
    // checking a second tick happens well before two more intervals).
    let calls = 0;
    const loop = startSchedulerLoop(async () => {
      calls++;
      if (calls === 1) await Bun.sleep(260);
    }, 120, { error: () => {} }, true);
    try {
      await Bun.sleep(700);
      expect(calls).toBeGreaterThanOrEqual(3);
    } finally {
      loop.stop();
      await loop.idle();
    }
  });
  test("waitForDrain drains or times out honestly", async () => {
    let n = 2;
    setTimeout(() => { n = 0; }, 60);
    expect(await waitForDrain(() => n, 2_000)).toBe(true);
    expect(await waitForDrain(() => 1, 80)).toBe(false);
    expect(await waitForDrain(() => 0, 80)).toBe(true);
  });
  test("TRUST_PROXY uses last XFF hop; spoofed prefix ignored", () => {
    const headers = (xff: string | null, real: string | null = null) => ({
      get: (name: string) => name === "x-forwarded-for" ? xff : real,
    });
    expect(rateLimitClientKey(headers("1.1.1.1, 203.0.113.9"), "10.0.0.1", true))
      .toBe("xff:203.0.113.9");
    expect(rateLimitClientKey(headers("9.9.9.9, 203.0.113.9"), "10.0.0.1", true))
      .toBe("xff:203.0.113.9");
    expect(rateLimitClientKey(headers(null, "198.51.100.7"), "10.0.0.1", true))
      .toBe("real:198.51.100.7");
    expect(rateLimitClientKey(headers("junk!!, also-junk"), "10.0.0.1", true))
      .toBe("10.0.0.1");
    expect(rateLimitClientKey(headers("203.0.113.9"), "10.0.0.1", false))
      .toBe("10.0.0.1");
  });
});

describe("M14 upstream body caps", () => {
  test("streaming cap rejects oversized bodies, accepts fitting ones", async () => {
    const big = new Response("x".repeat(10_000));
    await expect(readResponseTextCapped(big, 1_000))
      .rejects.toBeInstanceOf(UpstreamBodyTooLargeError);
    const small = new Response(JSON.stringify({ ok: true }));
    expect(await readResponseTextCapped(small, 1_000)).toBe('{"ok":true}');
    const declared = new Response("x", { headers: { "content-length": "999999" } });
    await expect(readResponseTextCapped(declared, 1_000))
      .rejects.toBeInstanceOf(UpstreamBodyTooLargeError);
  });
});

describe("M15 cursor + snapshot pagination", () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    id: i + 1,
    closeTime: new Date(NOW - (9 - i) * 900_000).toISOString(),
  })).reverse(); // newest first, ids 10..1
  test("cursor pages cover the snapshot exactly once, even as new rows land", () => {
    const snapshotMaxId = 10;
    const seen: number[] = [];
    let cursor: string | null = null;
    for (let pageNo = 0; pageNo < 6; pageNo++) {
      // A new window (id 11, newest) is recorded mid-export.
      const live = pageNo === 0 ? rows
        : [{ id: 11, closeTime: new Date(NOW + 900_000).toISOString() }, ...rows];
      const { page, hasMore, nextCursor }: ReturnType<typeof pageHistoryRows> =
        pageHistoryRows(live, {
          limit: 3, cursor, snapshotMaxId,
        });
      seen.push(...page.map((r) => r.id));
      if (!hasMore) break;
      cursor = nextCursor;
    }
    expect(seen).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  });
  test("cursor round-trips; invalid cursor throws; offset legacy works", () => {
    const encoded = encodeHistoryCursor({ closeMs: NOW, id: 7 });
    expect(decodeHistoryCursor(encoded)).toEqual({ closeMs: NOW, id: 7 });
    expect(decodeHistoryCursor("!!!")).toBeNull();
    expect(() => pageHistoryRows(rows, { limit: 3, cursor: "!!!", snapshotMaxId: 10 }))
      .toThrow("Invalid history cursor");
    expect(pageHistoryRows(rows, { limit: 2, offset: 2, snapshotMaxId: 10 })
      .page.map((r) => r.id)).toEqual([8, 7]);
  });
});

describe("M16 CSV escaping + formula injection", () => {
  test("quotes commas/quotes/newlines; neutralizes formulas; numbers stay numbers", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(csvCell("=2+5")).toBe("'=2+5");
    expect(csvCell("  @SUM(A1:A9)")).toBe("'  @SUM(A1:A9)");
    expect(csvCell("+cmd")).toBe("'+cmd");
    expect(csvCell("-2+3")).toBe("'-2+3");
    expect(csvCell(-2.5)).toBe("-2.5");
    expect(csvCell(NaN)).toBe("");
    expect(csvCell(null)).toBe("");
    const csv = buildCsv(["ticker", "note"], [["KX,1", "=evil"], ["KX2", "ok"]]);
    expect(csv).toBe('ticker,note\n"KX,1",\'=evil\nKX2,ok\n');
  });
});

describe("M19/M21 shipped artifacts", () => {
  const root = join(import.meta.dir, "..", "..");
  test("service worker validates icon/url and has offline shell handlers", () => {
    const sw = readFileSync(join(root, "client/pwa/sw.js"), "utf8");
    expect(sw).toContain("sameOriginIconUrl");
    expect(sw).toContain('addEventListener("fetch"');
    expect(sw).toContain("kronos-shell-");
    expect(sw).toContain("__KRONOS_PRECACHE__");
  });
  test("dependabot + CI audit + gitignore hygiene present", () => {
    const dependabot = readFileSync(join(root, ".github/dependabot.yml"), "utf8");
    expect(dependabot).toContain('package-ecosystem: "bun"');
    expect(dependabot).toContain('package-ecosystem: "github-actions"');
    const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
    expect(ci).toContain("bun audit --audit-level=high");
    const gitignore = readFileSync(join(root, ".gitignore"), "utf8");
    for (const entry of [".env.*", "*.db", "backups/", "*.zip", "*.bundle", "*.pem", "*.key"]) {
      expect(gitignore).toContain(entry);
    }
  });
});
