// Browser smoke test: starts the real standalone HTTP app with a temporary
// SQLite database and mocked public feeds, opens the built client in headless
// Chromium, and checks the Call/History/More tabs, and console errors.
//
// Run after a client build: bun run build && bun run test:browser
import { chromium } from "playwright";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createApp, createActionTable, openDatabase } from "../server/src/standalone";

const root = resolve(import.meta.dir, "..");
const clientDist = join(root, "client/dist");
const migrationsFolder = join(root, "drizzle");

async function main(): Promise<number> {
  try {
    await access(join(clientDist, "index.html"));
  } catch {
    console.error("client/dist/index.html is missing. Run: bun run build");
    return 1;
  }

  const now = Date.now();
  const openTime = new Date(now - 5.5 * 60_000);
  const closeTime = new Date(openTime.getTime() + 15 * 60_000);
  const market = {
    ticker: "KXBTC15M-SMOKE-00",
    open_time: openTime.toISOString(),
    close_time: closeTime.toISOString(),
    floor_strike: 50000,
    yes_ask_dollars: "0.55",
    no_ask_dollars: "0.45",
    yes_bid_dollars: "0.54",
    no_bid_dollars: "0.46",
    status: "active",
  };
  // Space recording floor: >=60 fresh candles, >=2 fresh constituents,
  // available base weight >=75 — mock enough legs for a real recorded
  // row so History exports render (empty ledger hides them honestly).
  const candles = Array.from({ length: 180 }, (_, i) => {
    const t = Math.floor((now - (180 - i) * 60_000) / 1000);
    const close = 49900 + i * 0.7 + Math.sin(i / 9) * 8;
    return [t, close - 3, close + 3, close - 1, close, 10];
  });
  const ethCandles = candles.map(([t, lo, hi, open, close, vol]) =>
    [t, lo / 20, hi / 20, open / 20, close / 20, vol]);
  const krakenCandles = candles.map(([t, lo, hi, open, close, vol]) =>
    [t, String(open), String(hi), String(lo), String(close), String(close), String(vol), 10]);
  const cbTrades = Array.from({ length: 120 }, (_, i) => ({
    side: i % 3 === 0 ? "sell" : "buy", size: "0.05", price: "50020",
    time: new Date(now - i * 1000).toISOString(),
  }));

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes("series_ticker=KXBTC15M&status=open")) return Response.json({ markets: [market] });
    if (url.includes("series_ticker=KXBTC15M&status=settled")) return Response.json({ markets: [] });
    if (url.includes("/products/BTC-USD/ticker")) {
      return Response.json({ price: "50020.0", time: new Date().toISOString() });
    }
    if (url.includes("api.kraken.com/0/public/Ticker")) {
      return Response.json({ result: { XXBTZUSD: { c: ["50021.0"] } } });
    }
    if (url.includes("bitstamp.net/api/v2/ticker/btcusd")) {
      return Response.json({ last: "50019.0", timestamp: String(Math.floor(Date.now() / 1000)) });
    }
    if (url.includes("api.gemini.com/v1/pubticker/btcusd")) return Response.json({ last: "50020.0" });
    if (url.includes("/products/BTC-USD/candles")) return Response.json(candles);
    if (url.includes("/products/ETH-USD/candles")) return Response.json(ethCandles);
    if (url.includes("api.kraken.com/0/public/OHLC")) {
      return Response.json({ result: { XXBTZUSD: krakenCandles } });
    }
    if (url.includes("api.kraken.com/0/public/Trades")) {
      return Response.json({ result: { XXBTZUSD: Array.from({ length: 60 }, (_, i) =>
        ["50021", "0.05", Math.floor(now / 1000) - i, i % 3 === 0 ? "s" : "b"]) } });
    }
    if (url.includes("okx.com/api/v5/market/ticker")) {
      return Response.json({ data: [{ last: "50025" }] });
    }
    if (url.includes("okx.com/api/v5/public/funding-rate")) {
      return Response.json({ data: [{ fundingRate: "0.0001" }] });
    }
    if (url.includes("okx.com/api/v5/public/open-interest")) {
      return Response.json({ data: [{ oiUsd: "1000000000" }] });
    }
    if (url.includes("long-short-account-ratio")) {
      return Response.json({ data: [[String(now), "1.1"]] });
    }
    if (url.includes("okx.com/api/v5/market/trades")) {
      return Response.json({ data: Array.from({ length: 60 }, (_, i) =>
        ({ side: i % 3 === 0 ? "sell" : "buy", sz: "1" })) });
    }
    if (url.includes("deribit.com/api/v2/public/get_book_summary_by_currency")) {
      return Response.json({ result: [
        { instrument_name: "BTC-28DEC26-50000-C", open_interest: 100, mark_iv: 40 },
        { instrument_name: "BTC-28DEC26-51000-P", open_interest: 80, mark_iv: 42 },
      ] });
    }
    if (url.includes("get_volatility_index_data")) {
      return Response.json({ result: { data: [[now - 3600_000, 40, 41, 39, 40]] } });
    }
    if (url.includes("/products/BTC-USD/book")) {
      return Response.json({
        bids: [["50019.0", "2.0"], ["50000.0", "3.0"]],
        asks: [["50021.0", "1.5"], ["50040.0", "2.0"]],
      });
    }
    if (url.includes("/products/BTC-USD/trades")) return Response.json(cbTrades);
    if (url.includes("/orderbook")) {
      return Response.json({
        orderbook_fp: { yes_dollars: [["0.55", "100"]], no_dollars: [["0.45", "100"]] },
      });
    }
    return new Response("offline", { status: 503 });
  }) as unknown as typeof fetch;

  const dir = await mkdtemp(join(tmpdir(), "kronos-browser-smoke-"));
  const opened = await openDatabase({ url: `file:${join(dir, "kronos.db")}`, migrationsFolder });
  const app = createApp({
    db: opened.db,
    table: createActionTable(),
    clientDist,
    logger: { log: () => {}, error: () => {} },
  });
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (req, srv) => app(req, srv.requestIP(req)?.address ?? "local"),
  });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error" && !/favicon|ERR_TUNNEL|fonts\.googleapis|fonts\.gstatic/i.test(message.text())) {
        errors.push(`console: ${message.text()}`);
      }
    });

    await page.goto(`http://127.0.0.1:${server.port}/`, { waitUntil: "domcontentloaded" });
    // Space exact UI: Call tab first — decision card, Quiet Zone on the
    // first page, pooled headline labeled only "Record".
    await page.waitForSelector("#kronos-first", { timeout: 30_000 });
    const callBody = await page.locator("main").innerText();
    for (const text of ["KRONOS", "QUIET ZONE", "RECORD", "Since creation"]) {
      if (!callBody.includes(text)) throw new Error(`Call tab did not contain: ${text}\n---\n${callBody.slice(0, 1200)}`);
    }
    if (await page.locator("#kronos-brain").isVisible().catch(() => false)) {
      throw new Error("Brain fold should be behind More, not visible on Call");
    }

    // History tab: call-by-call rows + exports preserved.
    await page.getByRole("tab", { name: "History", exact: true }).click();
    await page.waitForSelector("#kronos-history", { timeout: 20_000 });
    const historyBody = await page.locator("#kronos-history").innerText();
    if (!historyBody.includes("Export JSON")) throw new Error("#kronos-history did not contain: Export JSON");

    // More tab: record/brain/shadow folds present.
    await page.getByRole("tab", { name: "More", exact: true }).click();
    await page.waitForSelector("#kronos-brain", { timeout: 20_000 });
    const checks: Array<[string, string]> = [
      ["#kronos-record", "THE RECORD"],
      ["#kronos-brain", "THE 29 FACTORS"],
      ["#kronos-shadows", "SHADOWS"],
      ["#kronos-more", "NOTES"],
    ];
    for (const [selector, text] of checks) {
      const body = await page.locator(selector).innerText();
      if (!body.includes(text)) throw new Error(`${selector} did not contain: ${text}`);
    }

    // Back to Call: decision card again.
    await page.getByRole("tab", { name: "Call", exact: true }).click();
    await page.waitForSelector("#kronos-first", { timeout: 20_000 });
    if (errors.length) throw new Error(`Browser errors:\n${errors.join("\n")}`);

    console.log("Browser smoke test passed: Space exact Call/Quiet/Record, History exports, More folds, tab navigation, no console errors.");
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  } finally {
    try { await browser?.close(); } catch { /* ignore */ }
    try { server.stop(true); } catch { /* ignore */ }
    try { opened.client.close(); } catch { /* ignore */ }
    globalThis.fetch = originalFetch;
    await rm(dir, { recursive: true, force: true });
  }
}

process.exit(await main());
