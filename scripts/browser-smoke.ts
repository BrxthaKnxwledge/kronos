// Browser smoke test: starts the real standalone HTTP app with a temporary
// SQLite database and mocked public feeds, opens the built client in headless
// Chromium, and checks the main panels, menu navigation, and console errors.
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
  const candles = Array.from({ length: 30 }, (_, i) => {
    const t = Math.floor((now - (30 - i) * 60_000) / 1000);
    const close = 49995 + i * 0.9;
    return [t, close - 3, close + 3, close - 1, close, 10];
  });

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
    if (url.includes("/products/ETH-USD/candles")) return Response.json([]);
    if (url.includes("/products/BTC-USD/book")) {
      return Response.json({
        bids: [["50019.0", "2.0"], ["50000.0", "3.0"]],
        asks: [["50021.0", "1.5"], ["50040.0", "2.0"]],
      });
    }
    if (url.includes("/products/BTC-USD/trades")) return Response.json([]);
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
      if (message.type() === "error" && !/favicon/i.test(message.text())) {
        errors.push(`console: ${message.text()}`);
      }
    });

    await page.goto(`http://127.0.0.1:${server.port}/`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#kronos-brain", { timeout: 20_000 });
    await page.getByRole("heading", { level: 1 }).filter({ hasText: "KRONOS" }).waitFor();
    await page.waitForSelector("#kronos-call");

    const checks: Array<[string, string]> = [
      ["#kronos-brain", "THE 29 FACTORS"],
      ["#kronos-evidence", "FEED HEALTH · EVIDENCE SCORECARDS"],
      ["#kronos-evidence", "CALIBRATION · UNCERTAINTY SCORECARD"],
      ["#kronos-evidence", "EDGE CONFIDENCE · VS SIMPLE BASELINES"],
      ["#kronos-evidence", "FACTOR SCOREBOARD"],
      ["#kronos-evidence", "Kalshi open market"],
      ["#kronos-audit", "FULL HISTORY · AUDIT"],
      ["#kronos-alerts", "ALERTS · THIS DEVICE"],
    ];
    for (const [selector, text] of checks) {
      const body = await page.locator(selector).innerText();
      if (!body.includes(text)) throw new Error(`${selector} did not contain: ${text}`);
    }

    await page.getByRole("button", { name: "Open menu", exact: true }).click();
    const menu = page.getByRole("dialog", { name: "Kronos menu" });
    await menu.waitFor();
    await menu.getByRole("button", { name: /Evidence/ }).click();
    await menu.waitFor({ state: "detached" });
    const evidenceVisible = await page.locator("#kronos-evidence").isVisible();
    if (!evidenceVisible) throw new Error("Evidence section is not visible after menu navigation");
    if (errors.length) throw new Error(`Browser errors:\n${errors.join("\n")}`);

    console.log("Browser smoke test passed: page loaded, live call rendered, panels present, menu navigation worked, no console errors.");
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
