// Kronos — paper-only BTC 15-minute analyzer.
// BRAIN: the original 29 ranked factors in FACTORS below, and nothing
// else. Available factors weighted, unavailable weight 0, labeled, never
// invented, renormalized transparently. The 29-factor probability IS the
// call everywhere (cockpit, flip risk, edge/NO TRADE gates, minute-5
// recording/grading); the Quiet Zone cap (58.0 + NO TRADE) applies on top.
// Methodology A era (2026-12-28): M8 HMM-underflow = null chop + Quiet
// fail-closed WAIT, L1 exact-compare direction / half-up display, L2
// integer contracts + per-level fees (paper.ts). M9/M10 are weight-0
// shadows; M5 lifetime aggregates; M18 server Quiet counters. Brain
// changes in this batch are ONLY M8 + L1 (+ L2 paper sizing).
// Extreme Equation v2 was REMOVED completely on 2026-12-26 at the owner's
// direction — no blend, no chart/ensemble/settlement/flip components in
// the call. Windows recorded under it keep brain_version='extreme-v2'
// plus their stored component breakdown, preserved and separately tagged,
// never rewritten or regraded; new rows carry brain_version='kronos29'.
// Radar suite (Flip/Lens/Weather/Scalp/Shadow12/Tau_eff) is shadow/display
// weight 0 only — it never moves the call, $5 book, or graded record.
// Live public feeds only, no keys, no orders. Exact Kalshi floor_strike;
// settlement = final-60s BRTI average, tie (>= strike) resolves UP.
//
// Quiet Zone: when price is near target with chop and/or low volatility
// (or chop + low vol + low edge), state = QUIET/WAIT, displayed confidence
// is capped at 58.0, and the $5 paper book is forced NO TRADE with the exact
// reasons labeled from real data. Direction and all 29 factors are unchanged;
// uncapped vs capped confidence is shadow-logged (quiet_zone_log) and graded
// against official settlement without touching the graded record rules.
//
// Factors 8/11/22/24 run on honestly-labeled keyless proxies (see each
// factor's detail string): #8 snapshot-diff of Coinbase book depth (not a
// true L3 cancel feed), #11 OKX-only liquidation orders (partial coverage),
// #22 mempool.space large-tx sampling + DeFiLlama stablecoin supply change,
// #24 GDELT tone + CoinDesk/Cointelegraph RSS headline velocity/tone (ETF
// flows have no keyless source and are never included). Any proxy fetch
// failure → that factor is UNAVAILABLE at weight 0, never invented.
import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, asc, desc, eq, isNull, lt, sql } from "drizzle-orm";
import * as schema from "./schema";
import { exportReadOnly } from "./exportReadOnly";
import { computeRadar, type KalshiNear, type Radar } from "./radar";
import {
  generateOwnerToken, generateVapidKeys, hashOwnerToken, mapWithConcurrency,
  ownerTokenMatches, sendWebPush, validPushEndpoint,
  type PushPayload, type VapidKeys,
} from "./push";
import { evaluatePaperGate, GATE_VERSION, netEdge as paperNetEdge, paperCost, paperSize, planPaperFill, type AskLevel } from "./paper";
export { GATE_VERSION };
import {
  MINUTE_5_FETCH_GRACE_MS, MINUTE_5_LOCK_OFFSET_MS, isOverGrace, minute5InputCutoffMs,
  summarizeAudit, summarizeTiming,
} from "./audit";
import { buildEvidence } from "./evidence";
import {
  buildFactorInputReceipt, factorInputsOf, isMalformedPointInTimeReceipt, pointInTimeSummaryOf,
  type FactorInputProbe,
} from "./point-in-time";
import { parseSettlement } from "./settlement";
import { bookRecord, eraRecord, headlineRecord, isOnTimeCall } from "./record";
import { mapPool, singleFlight } from "./concurrency";
import {
  decisionAsk, finiteNumber, kalshiQuotesOf, marketWindowOf, newsFactorAvailable,
  pageHistoryRows, parseGdeltDate, positiveFinite, pruneWhaleTxs,
  readResponseTextCapped, selectCurrentMarket, whaleFactorAvailable,
} from "./robustness";
import {
  BRAIN_ERA, BRAIN_ERA_LABEL, HEADLINE_BRIER_LABEL, LIFETIME_SCOPE_LABEL,
  LOCKED_PRINT_PROXY_LABEL, METHODOLOGY_A_BOUNDARY_ISO, PAIRED_BRIER_LABEL,
  QUIET_COUNTER_MISSED_FLIP_LABEL, QUIET_COUNTER_VERSION,
  SETTLEMENT_SHADOW_VERSION, SIGN_SHADOW_VERSION,
  brierOf, buildM10ReviewPacket, coinbaseTakerSide, directionFromExact,
  hmmPosterior, lockedAvgFromPrints, nextQuietCounter, plainWaitReason,
  roundHalfUp1, rssToneCorrected, settlementShadowProb, shadowWouldCall,
  signedFlowImbalance, validateQuietCounterState, type ShadowWouldCall,
} from "./methodology-a";
export {
  BRAIN_ERA, METHODOLOGY_A_BOUNDARY_ISO, SETTLEMENT_SHADOW_VERSION,
  SIGN_SHADOW_VERSION, QUIET_COUNTER_VERSION,
};

// ---------- factor registry (rank, tier, base weight) ----------
const FACTORS = [
  [1, "S", "Settlement-average path", 14],
  [2, "S", "BRTI constituent divergence", 7],
  [3, "S", "Cross-exchange lead-lag", 7],
  [4, "S", "Order-book imbalance decay", 6],
  [5, "S", "Microstructure toxicity / VPIN", 6],
  [6, "S", "Target-touch + time-to-flip", 8],
  [7, "S", "Liquidity vacuum / stop-hunt", 5],
  [8, "S", "Ask replenishment + cancel ratio", 4],
  [9, "S", "Feed latency / stale detector", 3],
  [10, "S", "Regime-switch HMM", 6],
  [11, "A", "Liquidation cascade", 4],
  [12, "A", "Perp basis divergence", 4],
  [13, "A", "CVD / footprint / absorption", 4],
  [14, "A", "Vol term structure + jump risk", 3.5],
  [15, "A", "Final-minute pressure", 3.5],
  [16, "A", "Prediction-market gap", 3.5],
  [17, "A", "Taker ratio by exchange", 3],
  [18, "A", "Volume profile migration", 2.5],
  [19, "A", "Anchored VWAP deviation", 2.5],
  [20, "A", "Correlation break", 2],
  [21, "B", "Funding / OI / long-short / borrow", 2],
  [22, "B", "Whale / stablecoin flows", 1.5],
  [23, "B", "Options gamma / IV gap", 1.5],
  [24, "B", "Macro / ETF / news velocity", 1.5],
  [25, "B", "Session / seasonality / weekend", 1],
  [26, "B", "Mean-reversion half-life / trend exhaustion", 1.5],
  [27, "B", "Market structure / sweep / Wyckoff", 1.5],
  [28, "B", "Round-number / prior-window", 1],
  [29, "C", "Fib / harmonics / Elliott / miner stress", 0.5],
] as const;

type FactorOut = {
  rank: number; tier: string; name: string; baseWeight: number;
  weight: number; score: number | null; status: string; detail: string;
};

// ---------- helpers ----------
const clamp = (x: number, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, x));
const tanh = (x: number) => Math.tanh(x);
const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const stdev = (a: number[]) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(mean(a.map((v) => (v - m) ** 2)));
};
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] ?? 0) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
};
// standard normal CDF (Abramowitz-Stegun)
function phi(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x >= 0 ? 1 - p : p;
}
// L1: display rounding is half-up everywhere a probability is shown.
const r1 = roundHalfUp1;
const fmt$ = (x: number) => "$" + x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Timed fetch legs (audit C1/H13): every leg records when it STARTED and
// when it COMPLETED, plus the HTTP status / error on failure. Input
// receipts stamp completion (receivedAt) and source time — never the
// fetch start, which would let data landing after the lock look on-time.
// Failures are logged with host+path+status (query stripped), throttled
// per host/status so a down feed cannot flood the log.
export type TimedFetch<T> = {
  data: T | null;
  startedAt: number;
  completedAt: number;
  status: number | null;
  error: string | null;
};
const fetchLogThrottle = new Map<string, number>();
function logFetchFailure(url: string, status: number | null, error: string | null): void {
  let where = url;
  try { const u = new URL(url); where = `${u.host}${u.pathname}`; } catch { /* keep raw */ }
  const key = `${where}|${status ?? error ?? "?"}`;
  const now = Date.now();
  if (now - (fetchLogThrottle.get(key) ?? 0) < 60_000) return;
  fetchLogThrottle.set(key, now);
  console.error(`[kronos] fetch failed ${where} status=${status ?? "none"} error=${error ?? "none"}`);
}
// M14: upstream bodies are read streaming with a hard byte cap (default
// 8 MiB — the Coinbase level-2 book and Deribit option summary are the
// largest legitimate payloads; RSS text defaults to 2 MiB). Oversized
// bodies are cancelled mid-stream and the leg fails labeled, never buffered.
const MAX_UPSTREAM_JSON_BYTES = 8 * 1024 * 1024;
const MAX_UPSTREAM_TEXT_BYTES = 2 * 1024 * 1024;
async function getJsonTimed(
  url: string, timeoutMs = 7000, capBytes = MAX_UPSTREAM_JSON_BYTES,
): Promise<TimedFetch<any>> {
  const startedAt = Date.now();
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "Kronos-paper-analyzer/1.0", accept: "application/json" },
    });
    if (!res.ok) {
      try { await res.body?.cancel(); } catch { /* already closed */ }
      logFetchFailure(url, res.status, null);
      return { data: null, startedAt, completedAt: Date.now(), status: res.status, error: `HTTP ${res.status}` };
    }
    const data = JSON.parse(await readResponseTextCapped(res, capBytes));
    return { data, startedAt, completedAt: Date.now(), status: res.status, error: null };
  } catch (e) {
    const error = e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 160) : String(e).slice(0, 160);
    logFetchFailure(url, null, error);
    return { data: null, startedAt, completedAt: Date.now(), status: null, error };
  }
}
async function getJson(url: string, timeoutMs = 7000, capBytes?: number): Promise<any | null> {
  return (await getJsonTimed(url, timeoutMs, capBytes)).data;
}
async function getTextTimed(
  url: string, timeoutMs = 9000, capBytes = MAX_UPSTREAM_TEXT_BYTES,
): Promise<TimedFetch<string>> {
  const startedAt = Date.now();
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "Kronos-paper-analyzer/1.0", accept: "application/rss+xml, application/xml, text/xml" },
    });
    if (!res.ok) {
      try { await res.body?.cancel(); } catch { /* already closed */ }
      logFetchFailure(url, res.status, null);
      return { data: null, startedAt, completedAt: Date.now(), status: res.status, error: `HTTP ${res.status}` };
    }
    const data = await readResponseTextCapped(res, capBytes);
    return { data, startedAt, completedAt: Date.now(), status: res.status, error: null };
  } catch (e) {
    const error = e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 160) : String(e).slice(0, 160);
    logFetchFailure(url, null, error);
    return { data: null, startedAt, completedAt: Date.now(), status: null, error };
  }
}
async function getText(url: string, timeoutMs = 9000): Promise<string | null> {
  return (await getTextTimed(url, timeoutMs)).data;
}

type Candle = { t: number; low: number; high: number; open: number; close: number; vol: number };
function validCandle(c: Candle): boolean {
  return Number.isFinite(c.t) && c.t > 0
    && [c.low, c.high, c.open, c.close].every((v) => Number.isFinite(v) && v > 0)
    && Number.isFinite(c.vol) && c.vol >= 0 && c.high >= c.low;
}
function cbCandles(raw: any): Candle[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((c: any[]) => ({ t: Number(c?.[0]) * 1000, low: Number(c?.[1]), high: Number(c?.[2]), open: Number(c?.[3]), close: Number(c?.[4]), vol: Number(c?.[5]) }))
    .filter(validCandle)
    .sort((a, b) => a.t - b.t);
}
function returns(c: Candle[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < c.length; i++) {
    const a = c[i - 1]?.close ?? 0, b = c[i]?.close ?? 0;
    if (a > 0 && b > 0) out.push(Math.log(b / a));
  }
  return out;
}

// ---------- live snapshot ----------
type FeedProbe = { key: string; name: string; critical: boolean; ok: boolean; zeroReason: string; error?: string | null; ageSec?: number | null };
type LegTime = { startedAt: number; completedAt: number; status: number | null; error: string | null };
type Snapshot = {
  /** Snapshot completion time (assembly), never fetch start. */
  at: number;
  fetchStartedAt: number;
  completedAt: number;
  /** Per-leg fetch completion times for point-in-time receipts (C1). */
  legs: Record<string, LegTime>;
  market: any | null;
  settled: any[];
  spots: { name: string; price: number; ageSec: number | null; at: number; sourceAt: number | null; receivedAt: number }[];
  spot: number;
  candles: Candle[];
  ethCandles: Candle[];
  krakenCandles: Candle[];
  book: { bids: [number, number][]; asks: [number, number][] } | null;
  trades: { side: string; size: number; price: number; time: number }[];
  krakenTrades: { side: string; size: number; time: number | null }[];
  okxTrades: { side: string; size: number; time: number | null }[];
  perp: number | null;
  perpSourceAt: number | null;
  fundingSourceAt: number | null;
  oiSourceAt: number | null;
  longShortSourceAt: number | null;
  dvolSourceAt: number | null;
  funding: number | null;
  oiUsd: number | null;
  longShort: number | null;
  dvol: number | null;
  options: { strike: number; oi: number; iv: number }[];
  kalshiNear: KalshiNear;
  // Ask ladder for a $5 market buy (UP=YES offers = no-bid ladder flipped;
  // DOWN=NO offers = yes-bid ladder flipped). Null when the book is missing.
  askLevels: { UP: AskLevel[]; DOWN: AskLevel[] } | null;
  feeds: FeedProbe[];
  feedsRecorded?: boolean;
  errors: string[];
};

let cache: { at: number; snap: Snapshot } | null = null;

// H2: a snapshot whose fetch started before the current window's minute-5
// point can never become the minute-5 lock. If the minute-5 point has
// passed since the cached fetch started, the cache is bypassed and a fresh
// snapshot is fetched for the lock, however young the cache is.
export function cacheCrossedMinute5(
  fetchStartedAt: number, marketOpenMs: number | null, nowMs: number,
): boolean {
  if (marketOpenMs == null || !Number.isFinite(marketOpenMs)) return false;
  const lockPoint = marketOpenMs + 5 * 60_000;
  return fetchStartedAt < lockPoint && nowMs >= lockPoint;
}

async function fetchSnapshotInner(): Promise<Snapshot> {
  const fetchStartedAt = Date.now();
  const now = fetchStartedAt;
  const dvolStart = now - 26 * 3600_000;
  const legDefs: Array<[string, string]> = [
    ["kalshiOpen", "https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXBTC15M&status=open&limit=5"],
    // H7: settled lookback widened from 6 to a full page; markMissedWindows
    // paginates further when downtime exceeds this page.
    ["kalshiSettled", "https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXBTC15M&status=settled&limit=100"],
    ["cbTick", "https://api.exchange.coinbase.com/products/BTC-USD/ticker"],
    ["krTick", "https://api.kraken.com/0/public/Ticker?pair=XBTUSD"],
    ["bsTick", "https://www.bitstamp.net/api/v2/ticker/btcusd/"],
    ["gmTick", "https://api.gemini.com/v1/pubticker/btcusd"],
    ["cbCand", "https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=60"],
    ["ethCand", "https://api.exchange.coinbase.com/products/ETH-USD/candles?granularity=60"],
    ["krCand", `https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1&since=${Math.floor((now - 4 * 3600_000) / 1000)}`],
    ["cbBook", "https://api.exchange.coinbase.com/products/BTC-USD/book?level=2"],
    ["cbTrades", "https://api.exchange.coinbase.com/products/BTC-USD/trades?limit=300"],
    ["krTrades", "https://api.kraken.com/0/public/Trades?pair=XBTUSD"],
    ["okxTick", "https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT-SWAP"],
    ["okxFund", "https://www.okx.com/api/v5/public/funding-rate?instId=BTC-USDT-SWAP"],
    ["okxOi", "https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=BTC-USDT-SWAP"],
    ["okxLs", "https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=BTC&period=5m"],
    ["okxTrades", "https://www.okx.com/api/v5/market/trades?instId=BTC-USDT-SWAP&limit=100"],
    ["deribitOpts", "https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option"],
    ["deribitDvol", `https://www.deribit.com/api/v2/public/get_volatility_index_data?currency=BTC&start_timestamp=${dvolStart}&end_timestamp=${now}&resolution=3600`],
  ];
  const legResults = await Promise.all(legDefs.map(([, url]) => getJsonTimed(url)));
  const legs: Record<string, LegTime> = {};
  const legData: Record<string, any> = {};
  legDefs.forEach(([key], i) => {
    const r = legResults[i]!;
    legs[key] = { startedAt: r.startedAt, completedAt: r.completedAt, status: r.status, error: r.error };
    legData[key] = r.data;
  });
  const {
    kalshiOpen, cbTick, krTick, bsTick, gmTick,
    cbCand, ethCand, krCand, cbBook, cbTrades, krTrades,
    okxTick, okxFund, okxOi, okxLs, okxTrades, deribitOpts, deribitDvol,
  } = legData;
  let settledRaw = legData.kalshiSettled;
  if (!settledRaw?.markets?.length) {
    const retry = await getJsonTimed(
      "https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXBTC15M&status=settled&limit=100");
    legs.kalshiSettled = {
      startedAt: retry.startedAt, completedAt: retry.completedAt,
      status: retry.status, error: retry.error,
    };
    settledRaw = retry.data;
  }
  const errors: string[] = [];
  const markets: any[] = Array.isArray(kalshiOpen?.markets) ? kalshiOpen.markets : [];
  // M3: current window only — expired/future/invalid-strike markets are
  // rejected, never shown live or recorded against the next future strike.
  const market = selectCurrentMarket(markets, now);
  if (!market) {
    errors.push(markets.length
      ? "Kalshi open market unavailable (no current window; expired/future/invalid rejected)"
      : "Kalshi open market unavailable");
  }
  // Kalshi near-market book for Flip/Scalp Radar shadows (weight 0) and the
  // paper fill check. Near = within 10c of best bid; failure -> null, labeled.
  let kalshiNear: KalshiNear = null;
  let askLevels: Snapshot["askLevels"] = null;
  let kalshiBookOk = false;
  if (market?.ticker) {
    const obLeg = await getJsonTimed(
      `https://api.elections.kalshi.com/trade-api/v2/markets/${encodeURIComponent(market.ticker)}/orderbook`, 6000);
    legs.kalshiBook = {
      startedAt: obLeg.startedAt, completedAt: obLeg.completedAt,
      status: obLeg.status, error: obLeg.error,
    };
    const obRaw = obLeg.data;
    const ob = obRaw?.orderbook_fp ?? obRaw?.orderbook ?? null;
    if (ob) {
      const levels = (lv: any) => (Array.isArray(lv) ? lv : [])
        .map((l: any) => ({ price: parseFloat(l[0]), size: parseFloat(l[1]) }))
        .filter((l: any) => isFinite(l.price) && isFinite(l.size) && l.price > 0.005 && l.price < 0.995 && l.size > 0);
      const yes = levels(ob.yes_dollars ?? ob.yes);
      const no = levels(ob.no_dollars ?? ob.no);
      kalshiBookOk = Array.isArray(ob.yes_dollars ?? ob.yes)
        && Array.isArray(ob.no_dollars ?? ob.no);
      // Buying YES takes NO bids (price = 1 - no bid); buying NO takes YES bids.
      const asksFrom = (bids: { price: number; size: number }[]): AskLevel[] => bids
        .map((l) => ({ price: 1 - l.price, size: l.size }))
        .filter((l) => l.price > 0.005 && l.price < 0.995 && l.size > 0)
        .sort((a, b) => a.price - b.price);
      askLevels = { UP: asksFrom(no), DOWN: asksFrom(yes) };
      const near = (lv: { price: number; size: number }[]) => {
        if (!lv.length) return 0;
        const best = Math.max(...lv.map((l) => l.price));
        return Math.round(lv.filter((l) => l.price >= best - 0.10).reduce((a, l) => a + l.size, 0));
      };
      const wall = (lv: { price: number; size: number }[]) => {
        if (!lv.length) return null;
        const best = Math.max(...lv.map((l) => l.price));
        let top: { price: number; size: number } | null = null;
        for (const l of lv) {
          if (l.price < best - 0.10) continue;
          if (!top || l.size > top.size) top = l;
        }
        return top ? { priceCents: Math.round(top.price * 1000) / 10, size: Math.round(top.size) } : null;
      };
      const yesNear = near(yes), noNear = near(no);
      kalshiNear = {
        yesNear, noNear,
        imbalance: yesNear + noNear > 0 ? (yesNear - noNear) / (yesNear + noNear) : null,
        yesWall: wall(yes), noWall: wall(no),
      };
    }
  } else {
    legs.kalshiBook = { startedAt: fetchStartedAt, completedAt: Date.now(), status: null, error: "no market" };
  }

  const spots: Snapshot["spots"] = [];
  const pushSpot = (name: string, price: any, legKey: string, tsMs?: number) => {
    const p = Number(price);
    if (isFinite(p) && p > 0) {
      const receivedAt = legs[legKey]?.completedAt ?? Date.now();
      const sourceAt = tsMs != null && Number.isFinite(tsMs) && tsMs > 0 ? tsMs : null;
      spots.push({
        name, price: p,
        ageSec: sourceAt != null ? Math.max(0, (receivedAt - sourceAt) / 1000) : null,
        // `at` is the effective input time max(source, received) for legacy
        // readers; receipts use sourceAt/receivedAt separately (C1).
        at: Math.max(sourceAt ?? 0, receivedAt),
        sourceAt, receivedAt,
      });
    }
  };
  pushSpot("Coinbase", cbTick?.price, "cbTick", cbTick?.time ? new Date(cbTick.time).getTime() : undefined);
  pushSpot("Kraken", krTick?.result?.XXBTZUSD?.c?.[0], "krTick");
  pushSpot("Bitstamp", bsTick?.last, "bsTick", bsTick?.timestamp ? Number(bsTick.timestamp) * 1000 : undefined);
  pushSpot("Gemini", gmTick?.last, "gmTick");
  if (spots.length < 2) errors.push("Spot constituents degraded");

  const krRaw: any[] = krCand?.result?.XXBTZUSD ?? [];
  const krakenCandles: Candle[] = krRaw.map((c: any[]) => ({
    t: Number(c?.[0]) * 1000, open: Number(c?.[1]), high: Number(c?.[2]), low: Number(c?.[3]), close: Number(c?.[4]), vol: Number(c?.[6]),
  })).filter(validCandle).sort((a, b) => a.t - b.t);

  // M4: malformed book levels (NaN/non-positive price or size) are dropped;
  // a book with no valid level on either side is unavailable, not LIVE.
  const bookLevels = (raw: any): [number, number][] => (Array.isArray(raw) ? raw : [])
    .map((l: any) => [Number(l?.[0]), Number(l?.[1])] as [number, number])
    .filter(([price, size]) => Number.isFinite(price) && price > 0 && Number.isFinite(size) && size > 0)
    .slice(0, 200);
  const bookBids = bookLevels(cbBook?.bids).sort((a, b) => b[0] - a[0]);
  const bookAsks = bookLevels(cbBook?.asks).sort((a, b) => a[0] - b[0]);
  const book = bookBids.length && bookAsks.length
    ? { bids: bookBids, asks: bookAsks }
    : null;

  const trades = Array.isArray(cbTrades)
    ? cbTrades.map((t: any) => ({ side: String(t.side), size: Number(t.size), price: Number(t.price), time: new Date(t.time).getTime() }))
        .filter((t) => Number.isFinite(t.time) && Number.isFinite(t.size) && t.size > 0 && Number.isFinite(t.price) && t.price > 0)
    : [];
  const krTr: any[] = krTrades?.result?.XXBTZUSD ?? [];
  const krakenTrades = krTr.slice(-300).map((t: any[]) => ({
    side: String(t?.[3]), size: Number(t?.[1]),
    time: Number.isFinite(Number(t?.[2])) && Number(t?.[2]) > 0 ? Number(t[2]) * 1000 : null,
  })).filter((t) => (t.side === "b" || t.side === "s") && Number.isFinite(t.size) && t.size > 0);
  const okxTr: any[] = Array.isArray(okxTrades?.data) ? okxTrades.data : [];
  const okxTradeList = okxTr.map((t: any) => ({
    side: String(t?.side), size: Number(t?.sz),
    time: Number.isFinite(Number(t?.ts)) && Number(t?.ts) > 0 ? Number(t.ts) : null,
  })).filter((t) => (t.side === "buy" || t.side === "sell") && Number.isFinite(t.size) && t.size > 0);

  const opts: Snapshot["options"] = [];
  if (Array.isArray(deribitOpts?.result)) {
    for (const o of deribitOpts.result) {
      const parts = String(o.instrument_name).split("-");
      const strike = positiveFinite(parts[2]);
      const oi = positiveFinite(o?.open_interest);
      const iv = finiteNumber(o?.mark_iv);
      if (strike != null && oi != null && iv != null && iv >= 0) {
        opts.push({ strike, oi, iv });
      }
    }
  }
  const dvolData: any[] = deribitDvol?.result?.data ?? [];
  const dvol = dvolData.length ? positiveFinite(dvolData[dvolData.length - 1]?.[4]) : null;
  const dvolSourceAt = dvolData.length && Number.isFinite(Number(dvolData[dvolData.length - 1]?.[0]))
    ? Number(dvolData[dvolData.length - 1]?.[0]) : null;
  const okxTs = (v: any): number | null =>
    v != null && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null;

  const hasArray = (v: any) => Array.isArray(v) && v.length > 0;
  // H1: feed health is age-aware, not presence-only. A stale-but-well-formed
  // payload is a failing feed with the age in the error.
  const completedApprox = Date.now();
  const spotAge = (name: string) => spots.find((x) => x.name === name)?.ageSec ?? null;
  const candleAgeSec = (raw: any) => {
    const cs = cbCandles(raw);
    return cs.length ? (completedApprox - ((cs[cs.length - 1]?.t ?? 0) + 60_000)) / 1000 : null;
  };
  const cbCandleAge = candleAgeSec(cbCand);
  const tradeAgeSec = trades.length
    ? (completedApprox - Math.max(...trades.map((t) => t.time))) / 1000 : null;
  const perpAgeSec = okxTs(okxTick?.data?.[0]?.ts) != null
    ? (completedApprox - (okxTs(okxTick?.data?.[0]?.ts) ?? completedApprox)) / 1000 : null;
  const staleErr = (age: number | null, max: number) =>
    age != null && age > max ? `stale: source age ${Math.round(age)}s > ${max}s` : null;
  const probe = (key: string, name: string, critical: boolean, ok: boolean, zeroReason: string, legKey?: string): FeedProbe =>
    ({ key, name, critical, ok, zeroReason, error: ok ? null : (legKey ? legs[legKey]?.error ?? "No response" : "No response") });
  const feeds: FeedProbe[] = [
    probe("kalshi_open", "Kalshi open market", true, market != null,
      "Kalshi open market did not answer; no live window or minute-5 call (call factors weight 0).", "kalshiOpen"),
    probe("kalshi_settled", "Kalshi settled markets", true, settledRaw != null,
      "Kalshi settled markets did not answer; grading and the prior-window factor (28) may be delayed (weight 0).", "kalshiSettled"),
    probe("kalshi_orderbook", "Kalshi order book", true, kalshiBookOk,
      "Kalshi order book did not answer; paper fill is NO TRADE and Flip/Scalp depth is weight 0.", "kalshiBook"),
    probe("coinbase_spot", "Coinbase spot", true, cbTick?.price != null,
      "Coinbase spot did not answer; constituent median and factor 2 lose this leg (weight 0).", "cbTick"),
    probe("kraken_spot", "Kraken spot", false, krTick?.result?.XXBTZUSD?.c?.[0] != null,
      "Kraken spot did not answer; constituent median uses fewer feeds (weight 0 for this leg).", "krTick"),
    probe("bitstamp_spot", "Bitstamp spot", false, bsTick?.last != null,
      "Bitstamp spot did not answer; constituent median uses fewer feeds (weight 0 for this leg).", "bsTick"),
    probe("gemini_spot", "Gemini spot", false, gmTick?.last != null,
      "Gemini spot did not answer; constituent median uses fewer feeds (weight 0 for this leg).", "gmTick"),
    probe("coinbase_candles", "Coinbase 1m candles", true, hasArray(cbCand),
      "Coinbase candles did not answer; volatility, structure, regime, VWAP and fib factors show UNAVAILABLE weight 0.", "cbCand"),
    probe("eth_candles", "Coinbase ETH candles", false, hasArray(ethCand),
      "Coinbase ETH candles did not answer; correlation factor 20 shows UNAVAILABLE weight 0.", "ethCand"),
    probe("kraken_candles", "Kraken 1m candles", false, hasArray(krRaw),
      "Kraken candles did not answer; cross-exchange lead-lag factor 3 shows UNAVAILABLE weight 0.", "krCand"),
    probe("coinbase_book", "Coinbase order book", true, book != null,
      "Coinbase order book did not answer; depth, vacuum, toxicity and snapshot-diff factors show UNAVAILABLE weight 0.", "cbBook"),
    probe("coinbase_trades", "Coinbase trades", true, Array.isArray(cbTrades) && cbTrades.length > 0,
      "Coinbase trades did not answer; VPIN/CVD/taker factors show UNAVAILABLE weight 0.", "cbTrades"),
    probe("kraken_trades", "Kraken trades", false, krTrades?.result != null,
      "Kraken trades did not answer; taker-ratio factor 17 loses this leg (weight 0).", "krTrades"),
    probe("okx_perp", "OKX perp ticker", false, okxTick?.data?.[0]?.last != null,
      "OKX perp ticker did not answer; basis factor 12 is UNAVAILABLE weight 0.", "okxTick"),
    probe("okx_funding", "OKX funding rate", false, okxFund?.data?.[0]?.fundingRate != null,
      "OKX funding did not answer; funding factor 21 loses this leg (weight 0).", "okxFund"),
    probe("okx_open_interest", "OKX open interest", false, okxOi?.data?.[0]?.oiUsd != null,
      "OKX open interest did not answer; positioning factor 21 loses this leg (weight 0).", "okxOi"),
    probe("okx_long_short", "OKX long/short ratio", false, okxLs?.data?.[0]?.[1] != null,
      "OKX long/short ratio did not answer; positioning factor 21 loses this leg (weight 0).", "okxLs"),
    probe("okx_trades", "OKX trades", false, hasArray(okxTr),
      "OKX trades did not answer; cross-venue taker factor 17 loses this leg (weight 0).", "okxTrades"),
    probe("deribit_options", "Deribit options", false, hasArray(deribitOpts?.result),
      "Deribit options did not answer; options/OI factor 23 loses this leg (weight 0).", "deribitOpts"),
    probe("deribit_dvol", "Deribit DVOL", false, dvol != null,
      "Deribit DVOL did not answer; IV-gap factors 14/23 lose this leg (weight 0).", "deribitDvol"),
  ];

  const ageByKey: Record<string, { age: number | null; max: number }> = {
    coinbase_spot: { age: spotAge("Coinbase"), max: 60 },
    bitstamp_spot: { age: spotAge("Bitstamp"), max: 60 },
    coinbase_candles: { age: cbCandleAge, max: 180 },
    coinbase_trades: { age: tradeAgeSec, max: 300 },
    okx_perp: { age: perpAgeSec, max: 180 },
  };
  for (const f of feeds) {
    const a = ageByKey[f.key];
    if (!a) continue;
    f.ageSec = a.age;
    const err = staleErr(a.age, a.max);
    if (f.ok && err) { f.ok = false; f.error = err; }
  }
  const completedAt = Date.now();
  const snap: Snapshot = {
    at: completedAt,
    fetchStartedAt,
    completedAt,
    legs,
    market,
    settled: Array.isArray(settledRaw?.markets) ? settledRaw.markets : [],
    spots,
    spot: spots.length ? median(spots.map((s) => s.price)) : 0,
    candles: cbCandles(cbCand),
    ethCandles: cbCandles(ethCand),
    krakenCandles,
    book,
    trades,
    krakenTrades,
    okxTrades: okxTradeList,
    perp: positiveFinite(okxTick?.data?.[0]?.last),
    perpSourceAt: okxTs(okxTick?.data?.[0]?.ts),
    funding: finiteNumber(okxFund?.data?.[0]?.fundingRate),
    fundingSourceAt: okxTs(okxFund?.data?.[0]?.ts),
    oiUsd: positiveFinite(okxOi?.data?.[0]?.oiUsd),
    oiSourceAt: okxTs(okxOi?.data?.[0]?.ts),
    longShort: positiveFinite(okxLs?.data?.[0]?.[1]),
    longShortSourceAt: okxTs(okxLs?.data?.[0]?.[0]),
    dvol,
    dvolSourceAt,
    options: opts,
    kalshiNear,
    askLevels,
    feeds,
    feedsRecorded: false,
    errors,
  };
  cache = { at: completedAt, snap };
  return snap;
}

let snapshotInFlight: { promise: Promise<Snapshot>; startedAt: number } | null = null;
async function fetchSnapshot(force = false): Promise<Snapshot> {
  if (!force && cache && Date.now() - cache.at < 8000) {
    const openMs = cache.snap.market ? new Date(cache.snap.market.open_time).getTime() : null;
    if (!cacheCrossedMinute5(cache.snap.fetchStartedAt, openMs, Date.now())) {
      return cache.snap;
    }
    // H2: cached pre-minute-5 data must not become the lock — fetch fresh.
  }
  // H3 single-flight: concurrent polls/tabs/scheduler join one fetch.
  // A forced lock fetch joins only if the in-flight fetch started at or
  // after this window's minute-5 point; otherwise it waits, then fetches
  // fresh so pre-minute-5 data cannot become the lock (H2).
  if (snapshotInFlight) {
    const nowMs = Date.now();
    const windowStart = Math.floor(nowMs / 900_000) * 900_000;
    const crossedLock = snapshotInFlight.startedAt < windowStart + 300_000
      && nowMs >= windowStart + 300_000;
    if (!force || !crossedLock) return snapshotInFlight.promise;
    await snapshotInFlight.promise.catch(() => undefined);
    return fetchSnapshot(force);
  }
  const startedAt = Date.now();
  const promise = fetchSnapshotInner().finally(() => {
    if (snapshotInFlight?.promise === promise) snapshotInFlight = null;
  });
  snapshotInFlight = { promise, startedAt };
  return promise;
}


// ---------- slow proxy factors (#11 liquidations, #22 whale/stablecoin,
// #24 news) — keyless public sources, cached server-side, refreshed every
// few minutes, never every tick. Each leg caches independently with its own
// TTL and retry floor. M7: retention is consistent across legs — a failed
// refresh keeps the last good reading only inside that leg's retention cap,
// with its real age labeled in the factor detail; past the cap the leg is
// null and the factor falls back to UNAVAILABLE weight 0 (or a labeled
// partial) — never invented, never presented as fresh. ----------
type LiqData = {
  fetchedAt: number; longUsd: number; shortUsd: number; count: number;
  newestAt: number | null; newestAgeMin: number; spanMin: number;
};
type WhaleData = {
  fetchedAt: number;
  stableTotalUsd: number | null; stableChg1dPct: number | null; stableChg7dPct: number | null;
  /** When the stablecoin reading was actually fetched (retention age). */
  stableAt: number | null;
  whaleCount: number | null; whaleLargestBtc: number | null; whaleSampleMin: number;
  /** Last successful mempool sample; the whale leg is null when this is stale. */
  whaleLastOkAt: number | null;
};
type NewsData = {
  fetchedAt: number;
  gdeltTone: number | null; gdeltAgeMin: number | null;
  /** GDELT source-point time (not fetch time); age is measured from here. */
  gdeltAt: number | null; gdeltFetchedAt: number | null; gdeltSourceKnown: boolean;
  rssTone: number | null; rssCount3h: number; rssCountPrior9h: number; rssFeeds: string; rssAt: number | null;
  // M10 shadow inputs: word-boundary tone, future-dated items excluded.
  rssToneCorrected: number | null; rssCount3hCorrected: number; rssCountPrior9hCorrected: number;
};
type SlowData = { liq: LiqData | null; whale: WhaleData | null; news: NewsData | null; fetchedAt: number };

let slowCache: SlowData | null = null;
let slowInFlight: Promise<SlowData> | null = null;
// Per-leg caches: { at = last attempt, dataAt = when data was fetched }.
// The TTL doubles as a retry floor so a down/rate-limited source isn't
// hammered; data survives a failed attempt only inside its retention cap.
type SlowLeg<T> = { at: number; data: T | null; dataAt: number | null };
const LIQ_RETENTION_MS = 12 * 60_000;
const STABLE_RETENTION_MS = 2 * 3600_000;
const RSS_RETENTION_MS = 30 * 60_000;
const GDELT_RETENTION_MS = 6 * 3600_000;
const WHALE_SAMPLE_MAX_AGE_MS = 15 * 60_000;
function retainLeg<T>(
  prev: SlowLeg<T> | null, data: T | null, retentionMs: number,
): SlowLeg<T> {
  const now = Date.now();
  if (data != null) return { at: now, data, dataAt: now };
  const kept = prev?.data != null && prev.dataAt != null && now - prev.dataAt <= retentionMs
    ? prev.data : null;
  return { at: now, data: kept, dataAt: kept ? prev!.dataAt : null };
}
let liqLeg: SlowLeg<LiqData> | null = null;
let stableLeg: SlowLeg<{ totalUsd: number; chg1dPct: number; chg7dPct: number }> | null = null;
let rssLeg: SlowLeg<{ tone: number; count3h: number; countPrior9h: number; feeds: string; toneCorrected: number; count3hCorrected: number; countPrior9hCorrected: number }> | null = null;
let lastGdeltAttempt = 0;
let lastGoodGdelt: { tone: number; sourceAt: number; fetchedAt: number; sourceKnown: boolean } | null = null;
// mempool.space /mempool/recent returns only the ~10 newest mempool txs, so
// whale activity is sampled by accumulating seen txids across refreshes.
const whaleTxSeen = new Map<string, { btc: number; seenAt: number }>();
let whaleSamplingSince = 0;
let whaleLastOkAt: number | null = null;

async function fetchLiquidations(now: number): Promise<LiqData | null> {
  // OKX public keyless liquidation orders, BTC-USDT swap only (partial
  // coverage — other venues are NOT included and the factor says so).
  // Contract value 0.01 BTC (verified via public instruments endpoint).
  const raw = await getJson(
    "https://www.okx.com/api/v5/public/liquidation-orders?instType=SWAP&uly=BTC-USDT&state=filled&limit=100",
    9000,
  );
  const details: any[] = raw?.data?.[0]?.details ?? [];
  if (!Array.isArray(details) || raw?.code !== "0") return null;
  // Score window is the last 60 minutes only; older orders in the batch
  // are context for the newest-print age, never part of the signal.
  let longUsd = 0, shortUsd = 0, newest = 0, oldest = Infinity, count = 0;
  for (const d of details) {
    const notional = Number(d.sz) * 0.01 * Number(d.bkPx);
    const ts = Number(d.ts ?? d.time);
    if (!isFinite(notional) || notional <= 0 || !isFinite(ts)) continue;
    if (d.posSide !== "long" && d.posSide !== "short") continue;
    newest = Math.max(newest, ts);
    if (now - ts > 60 * 60_000) continue;
    if (d.posSide === "long") longUsd += notional;
    else shortUsd += notional;
    oldest = Math.min(oldest, ts);
    count++;
  }
  return {
    fetchedAt: Date.now(), longUsd, shortUsd, count,
    newestAt: newest || null,
    newestAgeMin: newest ? Math.max(0, (now - newest) / 60_000) : Infinity,
    spanMin: newest && isFinite(oldest) ? (newest - oldest) / 60_000 : 0,
  };
}

async function fetchStablecoins(): Promise<{ totalUsd: number; chg1dPct: number; chg7dPct: number } | null> {
  // DeFiLlama free stablecoin supply: total USD-pegged circulating and its
  // 1d/7d change — a mint/burn (dry-powder) proxy, not exchange flows.
  const raw = await getJson("https://stablecoins.llama.fi/stablecoins?includePrices=false", 15000);
  const assets: any[] = raw?.peggedAssets ?? [];
  if (!Array.isArray(assets) || !assets.length) return null;
  let total = 0, prevDay = 0, prevWeek = 0;
  for (const a of assets) {
    if (a?.pegType !== "peggedUSD") continue;
    total += positiveFinite(a.circulating?.peggedUSD) ?? 0;
    prevDay += positiveFinite(a.circulatingPrevDay?.peggedUSD) ?? 0;
    prevWeek += positiveFinite(a.circulatingPrevWeek?.peggedUSD) ?? 0;
  }
  if (!(total > 0) || !(prevDay > 0) || !(prevWeek > 0)
    || !Number.isFinite(total) || !Number.isFinite(prevDay) || !Number.isFinite(prevWeek)) return null;
  return {
    totalUsd: total,
    chg1dPct: (total / prevDay - 1) * 100,
    chg7dPct: (total / prevWeek - 1) * 100,
  };
}

async function sampleWhaleTxs(now: number): Promise<boolean> {
  // mempool.space keyless recent-mempool sample. Output value includes
  // change and direction (to/from an exchange) is unlabeled — the factor
  // detail says both, and this leg never sets the score's sign.
  // M7: prune by age FIRST, regardless of whether this fetch succeeds —
  // an outage must never leave txs older than the claimed <=90m sample.
  pruneWhaleTxs(whaleTxSeen, now);
  const raw = await getJson("https://mempool.space/api/mempool/recent", 9000);
  if (!Array.isArray(raw)) return false;
  if (!whaleSamplingSince || (whaleLastOkAt != null && now - whaleLastOkAt > 90 * 60_000)) {
    // Sampling (re)starts now; a >90m gap means the old sample is gone.
    whaleTxSeen.clear();
    whaleSamplingSince = now;
  }
  for (const tx of raw) {
    const btc = Number(tx?.value) / 1e8;
    if (tx?.txid && isFinite(btc) && btc > 0 && !whaleTxSeen.has(String(tx.txid))) {
      whaleTxSeen.set(String(tx.txid), { btc, seenAt: now });
    }
  }
  pruneWhaleTxs(whaleTxSeen, now);
  whaleLastOkAt = now;
  return true;
}

const NEWS_BULL = ["rally", "surge", "soar", "record high", "inflow", "approval", "approved", "gains", "jump", "climb", "bullish", "adoption", "breakout", "all-time high", "buying", "accumulat"];
const NEWS_BEAR = ["crash", "plunge", "outflow", "hack", "ban", "lawsuit", "selloff", "sell-off", "fear", "slump", "decline", "drop", "falls", "bearish", "liquidation", "bankrupt", "fraud", "warning"];
// BTC/macro only: generic "crypto" and bare "etf" substrings are not enough (an
// altcoin or equity-ETF headline must not count as BTC/macro news). ETF stories
// still count when the headline mentions Bitcoin/BTC.
const NEWS_RELEVANT = /bitcoin|\bbtc\b|federal reserve|\bfed\b|inflation|\bcpi\b|jobs report|treasury|interest rate/i;

function parseRssItems(xml: string): { title: string; at: number }[] {
  const items: { title: string; at: number }[] = [];
  for (const chunk of xml.split("<item>").slice(1)) {
    const titleM = chunk.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/);
    const dateM = chunk.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
    if (!titleM?.[1] || !dateM?.[1]) continue;
    const title = titleM[1]
      .replace(/&amp;/g, "&").replace(/&#8217;|&rsquo;/g, "'").replace(/&quot;/g, '"')
      .replace(/<[^>]+>/g, "").trim();
    const at = new Date(dateM[1].trim()).getTime();
    if (title && isFinite(at)) items.push({ title, at });
  }
  return items;
}

async function fetchRssNews(now: number): Promise<{ tone: number; count3h: number; countPrior9h: number; feeds: string; toneCorrected: number; count3hCorrected: number; countPrior9hCorrected: number } | null> {
  const [cd, ct] = await Promise.all([
    getText("https://www.coindesk.com/arc/outboundfeeds/rss/"),
    getText("https://cointelegraph.com/rss"),
  ]);
  const feeds: string[] = [];
  const items: { title: string; at: number }[] = [];
  if (cd) { feeds.push("CoinDesk"); items.push(...parseRssItems(cd)); }
  if (ct) { feeds.push("Cointelegraph"); items.push(...parseRssItems(ct)); }
  if (!feeds.length) return null;
  const relevant = items.filter((i) => NEWS_RELEVANT.test(i.title) && i.at <= now + 5 * 60_000);
  const last3h = relevant.filter((i) => now - i.at <= 3 * 3600_000);
  const prior9h = relevant.filter((i) => now - i.at > 3 * 3600_000 && now - i.at <= 12 * 3600_000);
  let toneSum = 0;
  for (const i of last3h) {
    const t = i.title.toLowerCase();
    const bull = NEWS_BULL.some((w) => t.includes(w)) ? 1 : 0;
    const bear = NEWS_BEAR.some((w) => t.includes(w)) ? 1 : 0;
    toneSum += bull - bear;
  }
  // M10 corrected shadow read over the same relevant headlines: word
  // boundaries (no "ban" in "bank") and no future-dated items at all
  // (brain leg tolerates +5m clock skew; shadow does not).
  const corrected = rssToneCorrected(
    items.filter((i) => NEWS_RELEVANT.test(i.title)), now);
  return {
    tone: last3h.length ? toneSum / last3h.length : 0,
    count3h: last3h.length,
    countPrior9h: prior9h.length,
    feeds: feeds.join("+"),
    toneCorrected: corrected.tone,
    count3hCorrected: corrected.count3h,
    countPrior9hCorrected: corrected.countPrior9h,
  };
}

async function fetchGdeltTone(now: number): Promise<void> {
  // GDELT DOC 2.0 keyless average-tone timeline (15-min resolution, so the
  // newest point already lags ~15m). Shared egress is 429-prone: attempt at
  // most every 15m, keep the last good tone with its age labeled, drop it
  // after 6h. Failure never invents a tone.
  // M7: age/retention run from the timeline point's SOURCE date, never the
  // fetch time (which understated age by >=15m). An unparsable date is
  // labeled source-unknown and aged fetch+15m, not presented as fresh.
  if (now - lastGdeltAttempt < 15 * 60_000) return;
  lastGdeltAttempt = now;
  const raw = await getJson(
    "https://api.gdeltproject.org/api/v2/doc/doc?query=%28bitcoin%20OR%20%22bitcoin%20ETF%22%29&mode=timelinetone&timespan=1d&format=json",
    12000, 1024 * 1024,
  );
  const data: any[] = Array.isArray(raw?.timeline?.[0]?.data) ? raw.timeline[0].data : [];
  const last = data.length ? data[data.length - 1] : null;
  const tone = finiteNumber(last?.value);
  if (tone == null) return;
  const fetchedAt = Date.now();
  const parsedSourceAt = parseGdeltDate(last?.date);
  if (parsedSourceAt != null && parsedSourceAt > fetchedAt + 5 * 60_000) return;
  lastGoodGdelt = {
    tone,
    sourceAt: parsedSourceAt ?? fetchedAt - 15 * 60_000,
    fetchedAt,
    sourceKnown: parsedSourceAt != null,
  };
}

async function refreshSlow(): Promise<SlowData> {
  const now = Date.now();
  const jobs: Promise<unknown>[] = [];
  if (!liqLeg || now - liqLeg.at > 3 * 60_000) {
    jobs.push(fetchLiquidations(now)
      .then((data) => { liqLeg = retainLeg(liqLeg, data, LIQ_RETENTION_MS); })
      .catch(() => { liqLeg = retainLeg(liqLeg, null, LIQ_RETENTION_MS); }));
  }
  if (!stableLeg || now - stableLeg.at > 10 * 60_000) {
    jobs.push(fetchStablecoins()
      .then((data) => { stableLeg = retainLeg(stableLeg, data, STABLE_RETENTION_MS); })
      .catch(() => { stableLeg = retainLeg(stableLeg, null, STABLE_RETENTION_MS); }));
  }
  if (!rssLeg || now - rssLeg.at > 5 * 60_000) {
    jobs.push(fetchRssNews(now)
      .then((data) => { rssLeg = retainLeg(rssLeg, data, RSS_RETENTION_MS); })
      .catch(() => { rssLeg = retainLeg(rssLeg, null, RSS_RETENTION_MS); }));
  }
  jobs.push(sampleWhaleTxs(now).catch(() => false));
  // GDELT is slow/429-prone: never block a tick on it. It fills
  // lastGoodGdelt in the background and joins the next slow refresh;
  // until then factor 24 runs on its RSS leg, labeled partial.
  void fetchGdeltTone(now).catch(() => undefined);
  await Promise.all(jobs);

  const after = Date.now();
  // Prune again at assembly: even if every slow fetch failed, the sample
  // handed to the brain contains only txs inside the claimed 90m.
  pruneWhaleTxs(whaleTxSeen, after);
  const whaleSampleFresh = whaleLastOkAt != null && after - whaleLastOkAt <= WHALE_SAMPLE_MAX_AGE_MS;
  const whaleSampleMin = whaleSamplingSince ? Math.min(90, (after - whaleSamplingSince) / 60_000) : 0;
  const bigTxs = [...whaleTxSeen.values()].filter((v) => v.btc >= 10);
  const whale: WhaleData | null = stableLeg?.data || whaleSampleFresh
    ? {
        fetchedAt: after,
        stableTotalUsd: stableLeg?.data?.totalUsd ?? null,
        stableChg1dPct: stableLeg?.data?.chg1dPct ?? null,
        stableChg7dPct: stableLeg?.data?.chg7dPct ?? null,
        stableAt: stableLeg?.data ? stableLeg.dataAt : null,
        // A stale sample (no successful fetch in 15m) understates the
        // count, so the leg is unavailable rather than a claimed count.
        whaleCount: whaleSampleFresh ? bigTxs.length : null,
        whaleLargestBtc: whaleSampleFresh ? (bigTxs.length ? Math.max(...bigTxs.map((v) => v.btc)) : 0) : null,
        whaleSampleMin,
        whaleLastOkAt,
      }
    : null;
  const gdeltFresh = lastGoodGdelt && after - lastGoodGdelt.sourceAt <= GDELT_RETENTION_MS
    ? lastGoodGdelt : null;
  const news: NewsData | null = gdeltFresh || rssLeg?.data
    ? {
        fetchedAt: after,
        gdeltTone: gdeltFresh?.tone ?? null,
        gdeltAgeMin: gdeltFresh ? Math.max(0, (after - gdeltFresh.sourceAt) / 60_000) : null,
        gdeltAt: gdeltFresh?.sourceAt ?? null,
        gdeltFetchedAt: gdeltFresh?.fetchedAt ?? null,
        gdeltSourceKnown: gdeltFresh?.sourceKnown ?? false,
        rssTone: rssLeg?.data?.tone ?? null,
        rssCount3h: rssLeg?.data?.count3h ?? 0,
        rssCountPrior9h: rssLeg?.data?.countPrior9h ?? 0,
        rssToneCorrected: rssLeg?.data?.toneCorrected ?? null,
        rssCount3hCorrected: rssLeg?.data?.count3hCorrected ?? 0,
        rssCountPrior9hCorrected: rssLeg?.data?.countPrior9hCorrected ?? 0,
        rssFeeds: rssLeg?.data?.feeds ?? "",
        rssAt: rssLeg?.data ? rssLeg.dataAt : null,
      }
    : null;
  // Retained liquidation data ages honestly: newest-print age is recomputed
  // at assembly, not frozen at fetch time.
  const liq = liqLeg?.data
    ? {
        ...liqLeg.data,
        newestAgeMin: liqLeg.data.newestAt != null
          ? Math.max(0, (after - liqLeg.data.newestAt) / 60_000)
          : Infinity,
      }
    : null;
  slowCache = { liq, whale, news, fetchedAt: after };
  return slowCache;
}

async function fetchSlow(): Promise<SlowData> {
  // Fresh enough: serve cache. Stale: serve cache and refresh in the
  // background (stale-while-revalidate) so a slow/429 source never blocks
  // the tick; factor details carry each leg's age. Cold: await one refresh.
  if (slowCache && Date.now() - slowCache.fetchedAt < 75_000) return slowCache;
  if (!slowInFlight) {
    slowInFlight = refreshSlow().finally(() => { slowInFlight = null; });
  }
  if (slowCache) {
    void slowInFlight.catch(() => undefined);
    return slowCache;
  }
  return slowInFlight;
}

// Book-snapshot history for factor 8's snapshot-diff proxy (and factor 4's
// imbalance decay). Points are Coinbase near-touch depth readings.
type BookPoint = { t: number; spot: number; askNear: number; bidNear: number };
type BookHistory = { prevImbalance: number | null; points: BookPoint[] };

// ---------- the brain: 29 factors, nothing else ----------
export type QuietZone = {
  active: boolean;
  state: "QUIET" | "ACTIVE";
  cap: number;
  reasons: string[];
  nearTarget: boolean;
  chop: boolean | null;
  lowVol: boolean | null;
  lowEdge: boolean | null;
  distUsd: number;
  distBps: number;
  distSigma: number;
  chopPct: number | null;
  /** M8: HMM likelihood underflow — chop unknown, Quiet fail-closed WAIT. */
  hmmUnderflow: boolean;
  sigma1mPct: number;
  askDir: number | null;
  edgeUncapped: number | null;
  edgeCapped: number | null;
};
export const BRAIN_VERSION = BRAIN_ERA;
export const BRAIN_VERSION_LABEL = BRAIN_ERA_LABEL;
export type MethodologyShadows = {
  settlement: {
    version: string; weight: 0; probUp: number; direction: "UP" | "DOWN";
    stratum: string; lockedSecs: number; lockedCoverage: number | null;
    forecastAvg: number; detail: string;
  } | null;
  signs: {
    version: string; weight: 0; probUp: number; direction: "UP" | "DOWN";
    buyersPctCorrected: number | null; detail: string;
  } | null;
};
type Brain = {
  factors: FactorOut[];
  inputProbes: FactorInputProbe[];
  version: string; versionLabel: string;
  // probUp/probDir/flipRisk are the DISPLAYED (capped in Quiet Zone) values;
  // uncapped* preserve the raw 29-factor brain output for shadow grading.
  probUp: number; direction: "UP" | "DOWN"; probDir: number; flipRisk: number;
  uncappedProbUp: number; uncappedProbDir: number; uncappedFlipRisk: number;
  quiet: QuietZone;
  /** Fix 2: plain-words WAIT + weight-0 shadow would-call (uncapped lean). */
  wait: { active: boolean; plainReason: string | null; shadowWouldCall: ShadowWouldCall };
  /** M9/M10 weight-0 shadow reads at this instant (never move the call). */
  shadows: MethodologyShadows;
  sigma1m: number;
  buyersPct: number | null; sellersPct: number | null;
  weightedScore: number; availableCount: number; staleWarning: string | null;
  coverage: CoverageGate;
};
export type CoverageGate = {
  ok: boolean;
  state: "OK" | "WAIT";
  reasons: string[];
  availableCount: number;
  availableWeightPct: number;
  freshSpots: number;
  candleCount: number;
  sigmaKnown: boolean;
  gateVersion: string;
};
export const QUIET_CAP = 58.0;

// Quiet Zone state for the uncapped 29-factor call probability/direction
// (low-edge depends on the called side's ask + uncapped edge).
function buildQuiet(args: {
  spot: number; target: number; dist: number; distBps: number; distSigma: number;
  nearTarget: boolean; chop: boolean | null; lowVol: boolean | null;
  hmmChopPct: number | null; hmmUnderflow?: boolean; sigma1m: number;
  direction: "UP" | "DOWN"; uncappedProbDir: number; askDir: number | null;
}): QuietZone {
  const { spot, target, dist, distBps, distSigma, nearTarget, chop, lowVol, hmmChopPct, sigma1m } = args;
  const qAsk = args.askDir;
  const edgeUncapped = qAsk != null ? args.uncappedProbDir / 100 - qAsk : null;
  // H8: low-edge is judged on NET edge after fees.
  const netEdgeUncapped = qAsk != null ? paperNetEdge(args.uncappedProbDir, qAsk).netEdge : null;
  const lowEdge = netEdgeUncapped == null ? null : netEdgeUncapped < 0.04;
  // C5 fail-closed: near target, unknown chop/low-vol caps confidence and
  // forces NO TRADE instead of failing open. Only known-false on both
  // clears the near-target cap.
  const nearUnknown = nearTarget && !(chop === false && lowVol === false)
    && !(chop === true || lowVol === true);
  // M8: HMM underflow is fail-closed WAIT regardless of distance — a jump
  // return is exactly when "no chop" must not be assumed.
  const hmmUnderflow = args.hmmUnderflow === true;
  const active =
    hmmUnderflow ||
    (nearTarget && (chop === true || lowVol === true)) ||
    nearUnknown ||
    (chop === true && lowVol === true && lowEdge === true);
  const reasons: string[] = [];
  if (active) {
    if (nearTarget) reasons.push(`Near target: spot ${fmt$(spot)} is ${fmt$(Math.abs(dist))} (${distBps.toFixed(1)}bp, ${distSigma.toFixed(2)}σ of remaining move) from target ${fmt$(target)}`);
    if (chop) reasons.push(`Chop: regime HMM chop posterior ${(hmmChopPct ?? 0).toFixed(0)}% (≥45%)`);
    if (lowVol) reasons.push(`Low volatility: σ1m ${(sigma1m * 100).toFixed(3)}%/min (<0.035%) and 5m vol not expanding`);
    if (nearUnknown) reasons.push(`Chop/low-vol unknown near target (chop ${chop == null ? "unknown" : chop}, low-vol ${lowVol == null ? "unknown" : lowVol}) — fail-closed cap, NO TRADE`);
    if (hmmUnderflow) reasons.push("HMM underflow: jump return made every regime likelihood underflow — chop unknown (null, not 0%), Quiet fail-closed WAIT, NO TRADE");
    if (lowEdge) reasons.push(`Low net edge: uncapped net edge ${((netEdgeUncapped ?? 0) * 100).toFixed(1)}pts after fees vs ${((qAsk ?? 0) * 100).toFixed(1)}¢ ask (<4.0pts required)`);
  }
  const probDir = active ? Math.min(args.uncappedProbDir, QUIET_CAP) : args.uncappedProbDir;
  return {
    active, state: active ? "QUIET" : "ACTIVE", cap: QUIET_CAP, reasons,
    nearTarget, chop, lowVol, lowEdge,
    distUsd: Math.round(dist * 100) / 100,
    distBps: Math.round(distBps * 10) / 10,
    distSigma: Math.round(distSigma * 100) / 100,
    chopPct: hmmChopPct == null ? null : r1(hmmChopPct),
    hmmUnderflow,
    sigma1mPct: Math.round(sigma1m * 100 * 1000) / 1000,
    askDir: qAsk, edgeUncapped,
    edgeCapped: qAsk != null ? probDir / 100 - qAsk : null,
  };
}

// H1 freshness view: stale-but-well-formed payloads are unavailable
// (weight 0), never LIVE. Source-timestamped legs are age-checked on
// source time; untimestamped legs on receipt age. Returns a shallow copy;
// the cached snapshot is never mutated.
function freshView(snap: Snapshot): { s: Snapshot; freshSpots: number; candleStale: boolean } {
  const nowMs = Date.now();
  const legAgeSec = (key: string) => (nowMs - (snap.legs[key]?.completedAt ?? snap.completedAt)) / 1000;
  const sourceAgeSec = (sourceAt: number | null) =>
    sourceAt == null ? null : (snap.completedAt - sourceAt) / 1000;
  const usableSpots = snap.spots.filter((x) =>
    x.sourceAt != null ? (sourceAgeSec(x.sourceAt) ?? Infinity) <= 60 : legAgeSec("cbTick") <= 30);
  const candleFresh = (cs: Candle[]) => {
    if (!cs.length) return false;
    const endAge = (snap.completedAt - ((cs[cs.length - 1]?.t ?? 0) + 60_000)) / 1000;
    return endAge <= 180;
  };
  const candlesOk = candleFresh(snap.candles);
  const newestTradeAge = snap.trades.length
    ? (snap.completedAt - Math.max(...snap.trades.map((t) => t.time))) / 1000 : null;
  const tapeOk = newestTradeAge != null && newestTradeAge <= 300;
  const krTapeAge = snap.krakenTrades.some((t) => t.time != null)
    ? (snap.completedAt - Math.max(...snap.krakenTrades.map((t) => t.time ?? 0))) / 1000 : null;
  const okxTapeAge = snap.okxTrades.some((t) => t.time != null)
    ? (snap.completedAt - Math.max(...snap.okxTrades.map((t) => t.time ?? 0))) / 1000 : null;
  const perpAge = sourceAgeSec(snap.perpSourceAt);
  const s: Snapshot = {
    ...snap,
    spots: usableSpots,
    spot: usableSpots.length ? median(usableSpots.map((x) => x.price)) : snap.spot,
    candles: candlesOk ? snap.candles : [],
    ethCandles: candleFresh(snap.ethCandles) ? snap.ethCandles : [],
    krakenCandles: candleFresh(snap.krakenCandles) ? snap.krakenCandles : [],
    book: legAgeSec("cbBook") <= 30 ? snap.book : null,
    trades: tapeOk ? snap.trades : [],
    krakenTrades: krTapeAge != null && krTapeAge <= 300 ? snap.krakenTrades : [],
    okxTrades: okxTapeAge != null && okxTapeAge <= 300 ? snap.okxTrades : [],
    perp: perpAge == null || perpAge <= 180 ? snap.perp : null,
    funding: (sourceAgeSec(snap.fundingSourceAt) ?? 0) <= 900 ? snap.funding : null,
    oiUsd: (sourceAgeSec(snap.oiSourceAt) ?? 0) <= 900 ? snap.oiUsd : null,
    longShort: (sourceAgeSec(snap.longShortSourceAt) ?? 0) <= 900 ? snap.longShort : null,
    dvol: (sourceAgeSec(snap.dvolSourceAt) ?? 0) <= 7200 ? snap.dvol : null,
    askLevels: legAgeSec("kalshiBook") <= 30 ? snap.askLevels : null,
    kalshiNear: legAgeSec("kalshiBook") <= 30 ? snap.kalshiNear : null,
  };
  return { s, freshSpots: usableSpots.length, candleStale: snap.candles.length > 0 && !candlesOk };
}

function computeBrain(snapIn: Snapshot, hist: BookHistory, slow: SlowData | null): Brain | null {
  const { s, freshSpots, candleStale } = freshView(snapIn);
  const prevImbalance = hist.prevImbalance;
  const m = s.market;
  if (!m || !Number.isFinite(s.spot) || s.spot <= 0) return null;
  const now = s.completedAt;
  // M3/M4: no brain for an invalid/expired/future window or bad strike —
  // a cached snapshot crossing the close must not produce an extreme
  // "live" probability for a window that is already over.
  const window = marketWindowOf(m);
  if (!window || now < window.openMs || now >= window.closeMs) return null;
  const target = window.floorStrike;
  const openMs = window.openMs;
  const closeMs = window.closeMs;
  const minsLeft = Math.max(0, (closeMs - now) / 60_000);
  const spot = s.spot;
  const dist = spot - target;

  const rets = returns(s.candles);
  const rets60 = rets.slice(-60);
  const rawSigma1m = stdev(rets60);
  // C5: the sigma floor is a prior, not evidence. With too few returns or
  // a degenerate (near-zero) realized vol, sigma is unknown and the
  // coverage gate WAITs/caps instead of manufacturing confidence.
  const sigmaKnown = rets.length >= 20 && rawSigma1m >= 0.00005;
  const sigma1m = Math.max(rawSigma1m, 0.0002); // log-return vol per minute
  const trend15 = s.candles.length > 15
    ? Math.log((s.candles[s.candles.length - 1]?.close ?? spot) / (s.candles[s.candles.length - 16]?.close ?? spot))
    : 0;

  const raw = new Map<number, { score: number | null; status: string; detail: string }>();
  const inputProbes = new Map<number, FactorInputProbe>();
  // C1: each factor probe carries receivedAt = completion time of the
  // fetch leg(s) that carried its inputs, and sourceAt = newest source/
  // data timestamp inside those payloads. Neither is fetch-start, and
  // slow legs keep their real (older) completion time.
  type InputStamp = { receivedAt?: number | null; sourceAt?: number | null; data: unknown };
  const noteInput = (rank: number, input: InputStamp) => {
    inputProbes.set(rank, {
      rank,
      receivedAt: input.receivedAt ?? null,
      sourceAt: input.sourceAt ?? null,
      data: input.data,
    });
  };
  const set = (rank: number, score: number | null, status: string, detail: string, input?: InputStamp) => {
    // M4: a non-finite score is malformed data, not a neutral LIVE factor
    // (and never a NaN probability defaulting DOWN): UNAVAILABLE weight 0.
    if (score != null && !Number.isFinite(score)) {
      raw.set(rank, { score: null, status: "UNAVAILABLE", detail: `${detail} (non-finite score rejected — weight 0)` });
    } else {
      raw.set(rank, { score: score == null ? null : clamp(score), status, detail });
    }
    if (input) noteInput(rank, input);
  };
  const unavail = (rank: number, detail: string, input?: InputStamp) =>
    set(rank, null, "UNAVAILABLE", detail, input);
  const legDone = (key: string): number => s.legs[key]?.completedAt ?? s.completedAt;
  const recv = (...keys: string[]): number => Math.max(...keys.map(legDone));
  const srcMax = (...times: Array<number | null | undefined>): number | null => {
    let max: number | null = null;
    for (const t of times) if (t != null && Number.isFinite(t) && t > 0 && (max == null || t > max)) max = t;
    return max;
  };
  // A 1m candle stamped t is only fully known at t+60s.
  const candleSourceAt = (cs: Candle[]): number | null =>
    cs.length ? (cs[cs.length - 1]?.t ?? 0) + 60_000 : null;
  const tradeSourceAt = (lastN = s.trades.length): number | null =>
    srcMax(...s.trades.slice(0, Math.max(0, lastN)).map((t) => t.time));
  const spotReceivedAt = s.spots.length ? Math.max(...s.spots.map((x) => x.receivedAt)) : recv("cbTick", "krTick", "bsTick", "gmTick");
  const spotSourceAt = srcMax(...s.spots.map((x) => x.sourceAt));
  const spotStamp = { receivedAt: spotReceivedAt, sourceAt: spotSourceAt };
  const spotSamples = s.spots.map((x) => [x.name, x.price, x.sourceAt, x.receivedAt]);
  const coinbaseTape = s.trades.map((t) => [t.side, t.size, t.price, t.time]);

  // 1 Settlement-average path: final-60s average vs strike, vol-scaled.
  // Variance time factor (minutes) of the final-60s average: T - 2/3 for
  // T ≥ 1 min to close, h³/3 inside the final minute (h = T). Continuous at
  // T = 1. The tiny floor only guards division by zero at the exact close.
  const effT = Math.max(minsLeft >= 1 ? minsLeft - 2 / 3 : (minsLeft ** 3) / 3, 1e-9);
  const zSettle = Math.log(spot / target) / (sigma1m * Math.sqrt(effT));
  const pSettle = phi(zSettle);
  set(1, 2 * pSettle - 1, "LIVE",
    `Spot ${fmt$(spot)} vs target ${fmt$(target)} (${dist >= 0 ? "+" : ""}${fmt$(dist)}), ${minsLeft.toFixed(1)}m left, σ1m ${(sigma1m * 100).toFixed(3)}% → final-60 avg path ${(pSettle * 100).toFixed(1)}% UP`, {
    receivedAt: Math.max(spotReceivedAt, legDone("cbCand"), legDone("kalshiOpen")),
    sourceAt: srcMax(spotSourceAt, candleSourceAt(s.candles)),
    data: { spot, target, openMs, closeMs, sigma1m, spots: spotSamples, candles: s.candles.slice(-60).map((c) => [c.t, c.close]) },
  });

  // 2 BRTI constituent divergence
  const brtiInput = { ...spotStamp, data: { target, spots: spotSamples } };
  if (s.spots.length >= 3) {
    const devs = s.spots.map((x) => x.price - spot);
    const spread = Math.max(...s.spots.map((x) => x.price)) - Math.min(...s.spots.map((x) => x.price));
    const above = s.spots.filter((x) => x.price >= target).length;
    const score = clamp((above / s.spots.length - 0.5) * 2 * Math.min(1, Math.abs(dist) / Math.max(spread, 1)) + tanh(mean(devs) / 25) * 0.2);
    set(2, score, "LIVE",
      `${s.spots.map((x) => `${x.name} ${fmt$(x.price)}`).join(" · ")} — spread ${fmt$(spread)}, ${above}/${s.spots.length} constituents ≥ target`, brtiInput);
  } else unavail(2, "Fewer than 3 constituent feeds live", brtiInput);

  // 3 Cross-exchange lead-lag: Coinbase vs Kraken 1m return timing
  const krRets = returns(s.krakenCandles);
  const leadLagInput = {
    receivedAt: recv("cbCand", "krCand"),
    sourceAt: srcMax(candleSourceAt(s.candles), candleSourceAt(s.krakenCandles)),
    data: {
      coinbase: s.candles.slice(-25).map((c) => [c.t, c.close]),
      kraken: s.krakenCandles.slice(-25).map((c) => [c.t, c.close]),
      sigma1m,
    },
  };
  if (rets.length > 20 && krRets.length > 20) {
    const cb5 = mean(rets.slice(-5)), kr5 = mean(krRets.slice(-5));
    const cb1 = rets[rets.length - 1] ?? 0, kr1 = krRets[krRets.length - 1] ?? 0;
    const lead = (cb1 - kr1) + (cb5 - kr5) * 2;
    set(3, tanh(lead / (sigma1m * 2.5)), "LIVE",
      `Coinbase vs Kraken 1m/5m return gap ${(lead * 10000).toFixed(1)}bp — ${lead >= 0 ? "Coinbase leading up" : "Coinbase leading down / Kraken ahead"}`, leadLagInput);
  } else unavail(3, "Cross-exchange candles unavailable", leadLagInput);

  // 4 Order-book imbalance decay
  let imbalance: number | null = null, bidDepth = 0, askDepth = 0;
  const bookInput = { receivedAt: legDone("cbBook"), sourceAt: null, data: { spot, book: s.book ? { bids: s.book.bids, asks: s.book.asks } : null, prevImbalance } };
  if (s.book) {
    bidDepth = s.book.bids.filter(([p]) => p > spot - 150).reduce((a, [, q]) => a + q, 0);
    askDepth = s.book.asks.filter(([p]) => p < spot + 150).reduce((a, [, q]) => a + q, 0);
    imbalance = bidDepth + askDepth > 0 ? (bidDepth - askDepth) / (bidDepth + askDepth) : 0;
    const decay = prevImbalance != null ? imbalance - prevImbalance : 0;
    set(4, clamp(imbalance * 1.4 + decay * 1.2), "LIVE",
      `Coinbase ±$150 depth bid ${bidDepth.toFixed(2)} / ask ${askDepth.toFixed(2)} BTC, imbalance ${(imbalance * 100).toFixed(1)}%${prevImbalance != null ? `, decay Δ ${(decay * 100).toFixed(1)}pts vs prior snapshot` : " (decay arms after next snapshot)"}`, bookInput);
  } else unavail(4, "Coinbase book unavailable", bookInput);

  // 5 VPIN / toxicity: signed volume buckets. M10 verified 2026-12-28:
  // Coinbase trade side is the MAKER side, so this brain leg reads flow
  // inverted; the corrected read runs weight-0 shadow only (brain change
  // needs prospective evidence + owner approval, not a silent sign flip).
  let takerBuyVol = 0, takerSellVol = 0;
  for (const t of s.trades) {
    if (t.side === "buy") takerBuyVol += t.size; else takerSellVol += t.size;
  }
  const totVol = takerBuyVol + takerSellVol;
  const flowImb = totVol > 0 ? (takerBuyVol - takerSellVol) / totVol : 0;
  const tapeInput = { receivedAt: legDone("cbTrades"), sourceAt: tradeSourceAt(), data: { count: s.trades.length, trades: coinbaseTape } };
  if (s.trades.length >= 50) {
    const vpin = Math.abs(flowImb);
    set(5, clamp(flowImb * (0.6 + vpin)), "LIVE",
      `VPIN proxy ${vpin.toFixed(2)} over last ${s.trades.length} Coinbase trades; toxic flow ${flowImb >= 0 ? "buy-side" : "sell-side"} ${(Math.abs(flowImb) * 100).toFixed(1)}%`, tapeInput);
  } else unavail(5, "Trade tape too thin", tapeInput);

  // 6 Target-touch + time-to-flip (barrier approximation)
  const barrier = Math.abs(Math.log(spot / target));
  const touchP = minsLeft > 0.2
    ? clamp(2 * phi(-barrier / (sigma1m * Math.sqrt(minsLeft))), 0, 1)
    : (dist === 0 ? 1 : 0);
  const flipP = dist >= 0 ? 1 - pSettle : pSettle;
  set(6, clamp((dist >= 0 ? 1 : -1) * (1 - touchP) * 0.9 + (2 * pSettle - 1) * 0.4), "LIVE",
    `P(touch target before close) ${(touchP * 100).toFixed(1)}%, P(final avg flips side) ${(flipP * 100).toFixed(1)}%, ${minsLeft.toFixed(1)}m to flip`, {
    receivedAt: Math.max(spotReceivedAt, legDone("cbCand")),
    sourceAt: srcMax(spotSourceAt, candleSourceAt(s.candles)),
    data: { spot, target, minsLeft, sigma1m },
  });

  // 7 Liquidity vacuum / stop-hunt: depth thinness above vs below
  const vacuumInput = { receivedAt: Math.max(legDone("cbBook"), spotReceivedAt), sourceAt: spotSourceAt, data: { spot, target, book: s.book ? { bids: s.book.bids, asks: s.book.asks } : null } };
  if (s.book) {
    const depthBand = (lo: number, hi: number, side: [number, number][]) =>
      side.filter(([p]) => p >= lo && p <= hi).reduce((a, [, q]) => a + q, 0);
    const aboveThin = depthBand(spot, spot + 100, s.book.asks);
    const belowThin = depthBand(spot - 100, spot, s.book.bids);
    const vacuum = aboveThin + belowThin > 0 ? (belowThin - aboveThin) / (belowThin + aboveThin) : 0;
    const hunt = clamp(-dist / 120) * 0.3; // stops cluster beyond target
    set(7, clamp(vacuum * 1.2 + hunt), "LIVE",
      `Depth next $100: above ${aboveThin.toFixed(2)} / below ${belowThin.toFixed(2)} BTC — ${vacuum > 0.1 ? "vacuum above, path up is thin" : vacuum < -0.1 ? "vacuum below, path down is thin" : "balanced shelves"}`, vacuumInput);
  } else unavail(7, "Book unavailable for vacuum map", vacuumInput);

  // 8 Ask replenishment + cancel ratio — snapshot-diff proxy: repeated
  // Coinbase public book snapshots (near-touch depth within $50 of spot).
  // Ask depth vanishing without price rising through it = cancel/pull proxy
  // (less resistance, +); depth refilling after depletion = sellers
  // replenishing (resistance, −); bid side mirrored at half weight. This is
  // NOT a true L3 cancel feed and the detail says so. Needs ≥3 snapshots
  // spanning ≥50s (1-minute capture keeps it armed); until then weight 0.
  const pts = hist.points.filter((p) => now - p.t <= 12 * 60_000);
  const spanSec = pts.length >= 2 ? ((pts[pts.length - 1]?.t ?? 0) - (pts[0]?.t ?? 0)) / 1000 : 0;
  const firstPt = pts[0];
  const lastPt = pts[pts.length - 1];
  const snapDiffInput = {
    receivedAt: legDone("cbBook"),
    sourceAt: srcMax(...pts.map((pt) => pt.t)),
    data: { points: pts.map((p) => [p.t, p.spot, p.askNear, p.bidNear]) },
  };
  if (pts.length >= 3 && spanSec >= 50 && firstPt && lastPt) {
    const first = firstPt, last = lastPt;
    const askMin = Math.min(...pts.map((p) => p.askNear));
    const bidMin = Math.min(...pts.map((p) => p.bidNear));
    // Depth vanishing while price moves through it is likely fills, not
    // cancels — discount the cancel proxy by the spot move over the span.
    const spotMove = last.spot - first.spot;
    const askCancel = clamp((first.askNear - last.askNear) / Math.max(first.askNear, 0.05), 0, 1)
      * clamp(1 - Math.max(0, spotMove) / 80, 0.25, 1);
    const bidCancel = clamp((first.bidNear - last.bidNear) / Math.max(first.bidNear, 0.05), 0, 1)
      * clamp(1 - Math.max(0, -spotMove) / 80, 0.25, 1);
    const askRepl = Math.max(0, last.askNear - askMin) / Math.max(askMin, 0.05);
    const bidRepl = Math.max(0, last.bidNear - bidMin) / Math.max(bidMin, 0.05);
    set(8, clamp(
      0.65 * tanh(askCancel * 2.2) - 0.65 * tanh(askRepl)
      + 0.35 * tanh(bidRepl) - 0.35 * tanh(bidCancel * 2.2),
    ), "LIVE",
      `Snapshot-diff proxy (Coinbase book, not a true L3 cancel feed): ${pts.length} snapshots over ${(spanSec / 60).toFixed(1)}m; ask depth ≤$50 from spot ${first.askNear.toFixed(2)}→${last.askNear.toFixed(2)} BTC (min ${askMin.toFixed(2)}), cancel proxy ${(askCancel * 100).toFixed(0)}%, replenishment ${(Math.min(askRepl, 9.99) * 100).toFixed(0)}%; bid depth ${first.bidNear.toFixed(2)}→${last.bidNear.toFixed(2)} BTC. Asks pulled = less resistance (+); sellers refilling = resistance (−)`, snapDiffInput);
  } else {
    set(8, null, "UNAVAILABLE",
      `Snapshot-diff proxy arming: ${pts.length} book snapshot${pts.length === 1 ? "" : "s"} spanning ${spanSec.toFixed(0)}s; needs ≥3 over ≥50s (1-minute capture running). Not a true L3 cancel feed. Weight 0 until armed, never invented.`, snapDiffInput);
  }

  // 9 Feed latency / stale detector (quality gate, score 0 = pure dilution)
  const ages = s.spots.map((x) => x.ageSec).filter((a): a is number => a != null);
  const maxAge = ages.length ? Math.max(...ages) : null;
  const stale = maxAge != null && maxAge > 30;
  set(9, 0, stale ? "STALE" : "LIVE",
    maxAge != null ? `Freshest constituent ages checked; oldest ${maxAge.toFixed(0)}s${stale ? " — STALE, confidence diluted" : " — feeds fresh"}` : "Constituent timestamps partial; gate neutral", {
    ...spotStamp,
    data: { maxAge, spots: s.spots.map((x) => [x.name, x.price, x.ageSec, x.sourceAt, x.receivedAt]) },
  });

  let hmmChopPct: number | null = null;
  let hmmUnderflow = false;
  // 10 Regime-switch HMM (3-state Gaussian forward filter on 1m returns).
  // M8: likelihood underflow => posterior UNKNOWN (chop null, factor
  // UNAVAILABLE weight 0) and Quiet fail-closed WAIT — never chop 0%.
  {
    const hmm = hmmPosterior(rets, sigma1m);
    if (hmm.ok) {
      hmmChopPct = hmm.chopPct;
      set(10, clamp(hmm.pUp - hmm.pDown), "LIVE",
        `HMM posterior — trend-up ${(hmm.pUp * 100).toFixed(0)}%, chop ${(hmm.pChop * 100).toFixed(0)}%, trend-down ${(hmm.pDown * 100).toFixed(0)}%`, {
        receivedAt: legDone("cbCand"), sourceAt: candleSourceAt(s.candles),
        data: { returns: rets.slice(-90) },
      });
    } else if (hmm.reason === "underflow" || hmm.reason === "non-finite") {
      hmmUnderflow = hmm.reason === "underflow";
      unavail(10, hmmUnderflow
        ? "HMM underflow: jump return vs floored sigma made every regime likelihood underflow to 0 — posterior unknown (chop null, not 0%), weight 0, Quiet fail-closed WAIT."
        : "HMM inputs non-finite — posterior unknown, weight 0.", {
        receivedAt: legDone("cbCand"), sourceAt: candleSourceAt(s.candles),
        data: { returns: rets.slice(-90), hmmReason: hmm.reason },
      });
    } else unavail(10, "Not enough 1m returns for regime filter", {
      receivedAt: legDone("cbCand"), sourceAt: candleSourceAt(s.candles),
      data: { returns: rets.slice(-60) },
    });
  }

  // 11 Liquidation cascade — OKX public liquidation orders (keyless,
  // BTC-USDT swap only = partial coverage, labeled). Long liquidations are
  // forced selling (−), short liquidations forced buying (+); magnitude
  // scales with total notional so a quiet tape reads near-neutral, and a
  // stale newest print decays the score. Fetch failure → weight 0.
  const liq = slow?.liq ?? null;
  const liqAgeTxt = liq ? (isFinite(liq.newestAgeMin) ? `${liq.newestAgeMin.toFixed(0)}m ago` : "none in the latest batch") : "";
  const liqInput = {
    receivedAt: liq?.fetchedAt ?? null, sourceAt: liq?.newestAt ?? null,
    data: liq ? {
      fetchedAt: liq.fetchedAt, longUsd: liq.longUsd, shortUsd: liq.shortUsd, count: liq.count,
      newestAt: liq.newestAt, newestAgeMin: liq.newestAgeMin, spanMin: liq.spanMin,
    } : { liquidations: null },
  };
  if (liq && liq.newestAgeMin > 75) {
    // Batch feed too stale to speak for the last-60m window — weight 0
    // rather than presenting old liquidations as a current cascade.
    unavail(11, `OKX liquidation feed stale: newest print: ${liqAgeTxt}, outside the last-60m score window. Weight 0 until it refreshes, never invented.`, liqInput);
  } else if (liq) {
    const total = liq.longUsd + liq.shortUsd;
    const imb = total > 0 ? (liq.shortUsd - liq.longUsd) / total : 0;
    const ageDecay = liq.newestAgeMin > 30 ? 0.7 : 1;
    set(11, clamp(imb * 1.3) * tanh(total / 800_000) * ageDecay, "LIVE",
      `OKX-only liquidation orders, last 60m (partial coverage, other venues not included): long $${(liq.longUsd / 1000).toFixed(0)}k vs short $${(liq.shortUsd / 1000).toFixed(0)}k liquidated, ${liq.count} orders in window, newest: ${liqAgeTxt} (batch feed, fetched ${Math.max(0, (now - liq.fetchedAt) / 60_000).toFixed(0)}m ago${now - liq.fetchedAt > 4 * 60_000 ? ", retained last-good" : ""}). Long liqs = forced selling (−), short liqs = forced buying (+); quiet tape scales toward 0`, liqInput);
  } else {
    unavail(11, "OKX public liquidation-orders fetch failed this refresh. Weight 0, never invented.", liqInput);
  }

  // 12 Perp basis divergence
  const perpInput = { receivedAt: Math.max(legDone("okxTick"), spotReceivedAt), sourceAt: srcMax(s.perpSourceAt, spotSourceAt), data: { perp: s.perp, spot } };
  if (s.perp) {
    const basisBps = ((s.perp - spot) / spot) * 10000;
    set(12, clamp(tanh(basisBps / 6) * 0.85), "LIVE",
      `OKX perp ${fmt$(s.perp)} vs spot median ${fmt$(spot)} — basis ${basisBps >= 0 ? "+" : ""}${basisBps.toFixed(1)}bp`, perpInput);
  } else unavail(12, "OKX perp unavailable", perpInput);

  // 13 CVD / footprint / absorption
  const cvdInput = {
    receivedAt: recv("cbTrades", "cbCand"),
    sourceAt: srcMax(tradeSourceAt(), candleSourceAt(s.candles)),
    data: { trades: coinbaseTape, candles: s.candles.slice(-6).map((c) => [c.t, c.close]), sigma1m },
  };
  if (s.trades.length >= 50 && s.candles.length > 6) {
    const pxMove = Math.log(spot / (s.candles[s.candles.length - 6]?.close ?? spot));
    const absorption = Math.abs(flowImb) > 0.25 && Math.abs(pxMove) < sigma1m * 0.7
      ? -Math.sign(flowImb) * 0.45 : 0;
    set(13, clamp(flowImb * 1.1 + absorption + tanh(pxMove / (sigma1m * 2)) * 0.3), "LIVE",
      `CVD imbalance ${(flowImb * 100).toFixed(1)}% vs 5m price move ${(pxMove * 100).toFixed(3)}%${absorption ? " — absorption: heavy flow, no progress, fade it" : ""}`, cvdInput);
  } else unavail(13, "Trade tape unavailable", cvdInput);

  let vol5m: number | null = null;
  // 14 Vol term structure + jump risk
  const volInput = {
    receivedAt: legDone("cbCand"), sourceAt: candleSourceAt(s.candles),
    data: { rets60, rets15: rets.slice(-15), trend15 },
  };
  if (rets.length >= 60) {
    const v5 = stdev(rets.slice(-5)), v15 = stdev(rets.slice(-15)), v60 = sigma1m;
    vol5m = v5;
    const jump = Math.max(...rets.slice(-15).map(Math.abs)) / Math.max(v60, 1e-6);
    const expansion = v5 / Math.max(v60, 1e-6) - 1;
    set(14, clamp(Math.sign(trend15) * tanh(expansion) * 0.7 + (jump > 3.5 ? -Math.sign(rets[rets.length - 1] ?? 0) * 0.3 : 0)), "LIVE",
      `Realized vol 5m ${(v5 * 100).toFixed(3)}% / 15m ${(v15 * 100).toFixed(3)}% / 60m ${(v60 * 100).toFixed(3)}% per min; jump ratio ${jump.toFixed(1)}×${jump > 3.5 ? " — jump risk live" : ""}`, volInput);
  } else unavail(14, "Not enough returns for vol term", volInput);

  // 15 Final-minute pressure — arms at T-60s only
  const finalMinuteInput = {
    receivedAt: recv("cbTrades", "cbBook"), sourceAt: tradeSourceAt(100),
    data: { minsLeft, imbalance, trades: s.trades.slice(0, 100).map((t) => [t.side, t.size, t.time]) },
  };
  if (minsLeft <= 1.0 && s.book && s.trades.length >= 30) {
    const recent = s.trades.slice(0, 100);
    let b = 0, sl = 0;
    for (const t of recent) { if (t.side === "buy") b += t.size; else sl += t.size; }
    const pImb = b + sl > 0 ? (b - sl) / (b + sl) : 0;
    set(15, clamp(pImb * 1.3 + (imbalance ?? 0) * 0.6), "LIVE",
      `Final-minute tape imbalance ${(pImb * 100).toFixed(1)}% into settlement average`, finalMinuteInput);
  } else {
    set(15, null, "NOT YET", `Arms at T-60s (${minsLeft.toFixed(1)}m left). Weight 0 until the settlement minute — at minute 5 this factor is honestly silent.`, finalMinuteInput);
  }

  // 16 Prediction-market gap: Kalshi implied vs settlement-path fair
  const quotes16 = kalshiQuotesOf(m);
  const yesAsk = quotes16.yesAsk, yesBid = quotes16.yesBid;
  const marketGapInput = {
    receivedAt: Math.max(legDone("kalshiOpen"), spotReceivedAt, legDone("cbCand")),
    sourceAt: srcMax(spotSourceAt, candleSourceAt(s.candles)),
    data: { yesAsk: m.yes_ask_dollars, yesBid: m.yes_bid_dollars, spot, target, sigma1m, minsLeft },
  };
  if (quotes16.crossed) {
    unavail(16, `Kalshi quotes crossed/locked (${quotes16.reason}) — rejected, weight 0, never averaged into a gap.`, marketGapInput);
  } else if (yesAsk != null) {
    const implied = yesBid != null ? (yesAsk + yesBid) / 2 : yesAsk;
    const gap = implied - pSettle;
    set(16, clamp(gap * 3.2), "LIVE",
      `Kalshi implied UP ${(implied * 100).toFixed(1)}% (bid ${yesBid != null ? (yesBid * 100).toFixed(1) : "—"} / ask ${(yesAsk * 100).toFixed(1)}) vs settlement-path fair ${(pSettle * 100).toFixed(1)}% — gap ${gap >= 0 ? "+" : ""}${(gap * 100).toFixed(1)}pts`, marketGapInput);
  } else unavail(16, "Kalshi quote unavailable", marketGapInput);

  // 17 Taker ratio by exchange
  const ratios: { name: string; buyPct: number }[] = [];
  if (totVol > 0) ratios.push({ name: "Coinbase", buyPct: takerBuyVol / totVol });
  const krB = s.krakenTrades.filter((t) => t.side === "b").reduce((a, t) => a + t.size, 0);
  const krS = s.krakenTrades.filter((t) => t.side === "s").reduce((a, t) => a + t.size, 0);
  if (krB + krS > 0) ratios.push({ name: "Kraken", buyPct: krB / (krB + krS) });
  const okB = s.okxTrades.filter((t) => t.side === "buy").reduce((a, t) => a + t.size, 0);
  const okS = s.okxTrades.filter((t) => t.side === "sell").reduce((a, t) => a + t.size, 0);
  if (okB + okS > 0) ratios.push({ name: "OKX perp", buyPct: okB / (okB + okS) });
  const takerInput = {
    receivedAt: recv("cbTrades", "krTrades", "okxTrades"),
    sourceAt: srcMax(tradeSourceAt(), srcMax(...s.krakenTrades.map((t) => t.time)), srcMax(...s.okxTrades.map((t) => t.time))),
    data: {
      coinbase: coinbaseTape,
      kraken: s.krakenTrades.map((t) => [t.side, t.size]),
      okx: s.okxTrades.map((t) => [t.side, t.size]),
    },
  };
  if (ratios.length) {
    const avgBuy = mean(ratios.map((r) => r.buyPct));
    set(17, clamp((avgBuy - 0.5) * 2.4), "LIVE",
      ratios.map((r) => `${r.name} taker-buy ${(r.buyPct * 100).toFixed(1)}%`).join(" · "), takerInput);
  } else unavail(17, "No taker tape available", takerInput);

  // 18 Volume profile migration
  const volumeInput = {
    receivedAt: Math.max(legDone("cbCand"), spotReceivedAt),
    sourceAt: srcMax(candleSourceAt(s.candles), spotSourceAt),
    data: { candles: s.candles.slice(-240).map((c) => [c.t, c.close, c.vol]), spot },
  };
  if (s.candles.length >= 180) {
    const poc = (cs: Candle[]) => {
      const buckets = new Map<number, number>();
      for (const c of cs) {
        const b = Math.round(c.close / 25) * 25;
        buckets.set(b, (buckets.get(b) ?? 0) + c.vol);
      }
      let best = 0, bestV = -1;
      for (const [b, v] of buckets) if (v > bestV) { bestV = v; best = b; }
      return best;
    };
    const pocRecent = poc(s.candles.slice(-60));
    const pocPrior = poc(s.candles.slice(-240, -60));
    const mig = pocRecent - pocPrior;
    set(18, clamp(tanh(mig / 150) * 0.8 + tanh((spot - pocRecent) / 200) * 0.3), "LIVE",
      `POC migrated ${fmt$(pocPrior)} → ${fmt$(pocRecent)} (${mig >= 0 ? "+" : ""}${fmt$(mig)}); spot ${spot >= pocRecent ? "above" : "below"} value`, volumeInput);
  } else unavail(18, "Not enough candles for volume profile", volumeInput);

  // 19 Anchored VWAP deviation (anchored at window open; session fallback)
  const windowCandles = s.candles.filter((c) => c.t >= openMs - 60_000);
  const anchorSet = windowCandles.length >= 2 ? windowCandles : s.candles.slice(-60);
  const vwapInput = {
    receivedAt: Math.max(legDone("cbCand"), spotReceivedAt),
    sourceAt: srcMax(candleSourceAt(anchorSet), spotSourceAt),
    data: { openMs, windowCount: windowCandles.length, anchor: anchorSet.map((c) => [c.t, c.close, c.vol]), spot },
  };
  if (anchorSet.length >= 2) {
    const vwap = anchorSet.reduce((a, c) => a + c.close * c.vol, 0) / Math.max(anchorSet.reduce((a, c) => a + c.vol, 0), 1e-9);
    const devBps = ((spot - vwap) / vwap) * 10000;
    set(19, clamp(tanh(devBps / 18) * 0.75), "LIVE",
      `Anchored VWAP ${fmt$(vwap)} (${windowCandles.length >= 2 ? "window anchor" : "60m anchor"}), spot deviation ${devBps >= 0 ? "+" : ""}${devBps.toFixed(1)}bp`, vwapInput);
  } else unavail(19, "VWAP anchor unavailable", vwapInput);

  // 20 Correlation break (BTC vs ETH 1m)
  const ethByT = new Map(s.ethCandles.map((c) => [c.t, c.close]));
  const alignedA: number[] = [], alignedB: number[] = [];
  for (let i = 1; i < s.candles.length; i++) {
    const c0 = s.candles[i - 1], c1 = s.candles[i];
    if (!c0 || !c1) continue;
    const e0 = ethByT.get(c0.t), e1 = ethByT.get(c1.t);
    if (e0 && e1) { alignedA.push(Math.log(c1.close / c0.close)); alignedB.push(Math.log(e1 / e0)); }
  }
  const correlationInput = {
    receivedAt: recv("cbCand", "ethCand"),
    sourceAt: srcMax(candleSourceAt(s.candles), candleSourceAt(s.ethCandles)),
    data: {
      btc: s.candles.slice(-61).map((c) => [c.t, c.close]),
      eth: s.ethCandles.slice(-61).map((c) => [c.t, c.close]),
      trend15, sigma1m,
    },
  };
  if (alignedA.length >= 60) {
    const a = alignedA.slice(-60), b = alignedB.slice(-60);
    const ma = mean(a), mb = mean(b);
    const cov = mean(a.map((v, i) => (v - ma) * ((b[i] ?? 0) - mb)));
    const corr = cov / Math.max(stdev(a) * stdev(b), 1e-12);
    set(20, clamp(Math.sign(trend15) * (1 - Math.abs(corr)) * 0.8 + tanh(trend15 / (sigma1m * 4)) * Math.abs(corr) * 0.3), "LIVE",
      `BTC–ETH 60m correlation ${corr.toFixed(2)}${Math.abs(corr) < 0.45 ? " — correlation break, BTC moving on its own flow" : " — moving with the complex"}`, correlationInput);
  } else unavail(20, "ETH candles unavailable", correlationInput);

  // 21 Funding / OI / long-short (borrow unavailable subpart)
  const positioningInput = { receivedAt: recv("okxFund", "okxOi", "okxLs"), sourceAt: srcMax(s.fundingSourceAt, s.oiSourceAt, s.longShortSourceAt), data: { funding: s.funding, longShort: s.longShort, oiUsd: s.oiUsd } };
  if (s.funding != null || s.longShort != null) {
    const fundScore = s.funding != null ? -tanh(s.funding / 0.0003) * 0.5 : 0;
    const lsScore = s.longShort != null ? -tanh((s.longShort - 1.15) / 0.45) * 0.6 : 0;
    set(21, clamp(fundScore + lsScore), "LIVE",
      `OKX funding ${s.funding != null ? (s.funding * 100).toFixed(4) + "%" : "n/a"}, long/short ${s.longShort?.toFixed(2) ?? "n/a"}, OI ${s.oiUsd ? "$" + (s.oiUsd / 1e9).toFixed(2) + "B" : "n/a"}; borrow rate unavailable (subpart weight 0)`, positioningInput);
  } else unavail(21, "OKX positioning unavailable", positioningInput);

  // 22 Whale / stablecoin flows — two honestly-labeled keyless legs.
  // Directional leg: DeFiLlama total USD-stablecoin supply change (mint/
  // burn dry-powder proxy; supply up +, down −). Whale leg: mempool.space
  // sampled large txs (≥10 BTC; outputs include change, to/from-exchange
  // direction unlabeled) scales magnitude only, never sign. Either leg
  // alone runs labeled partial; both down → weight 0.
  const whale = slow?.whale ?? null;
  const whaleInput = {
    receivedAt: whale?.fetchedAt ?? null, sourceAt: null,
    data: whale ? {
      fetchedAt: whale.fetchedAt, stableTotalUsd: whale.stableTotalUsd,
      stableChg1dPct: whale.stableChg1dPct, stableChg7dPct: whale.stableChg7dPct,
      whaleCount: whale.whaleCount, whaleLargestBtc: whale.whaleLargestBtc,
      whaleSampleMin: whale.whaleSampleMin, stableAt: whale.stableAt,
      whaleLastOkAt: whale.whaleLastOkAt,
    } : { whale: null },
  };
  // M7: whale-only data has no sign (magnitude scaler only) and zero data
  // is not a LIVE 0 — both are UNAVAILABLE weight 0 (standing rule).
  if (whale && whaleFactorAvailable(whale)) {
    const whaleBoost = whale.whaleCount != null
      ? clamp(0.8 + Math.min(whale.whaleCount, 8) * 0.05, 0.8, 1.2)
      : 1;
    const stableScore = whale.stableChg1dPct != null
      ? tanh(whale.stableChg1dPct / 0.2) * 0.7 + tanh((whale.stableChg7dPct ?? 0) / 0.5) * 0.3
      : 0;
    const stableAgeMin = whale.stableAt != null ? Math.max(0, (now - whale.stableAt) / 60_000) : null;
    const stablePart = whale.stableTotalUsd != null
      ? `Stablecoin supply (DeFiLlama, all USD-pegged, fetched ${stableAgeMin?.toFixed(0) ?? "?"}m ago${stableAgeMin != null && stableAgeMin > 15 ? ", retained last-good" : ""}) $${(whale.stableTotalUsd / 1e9).toFixed(1)}B, ${(whale.stableChg1dPct ?? 0) >= 0 ? "+" : ""}${(whale.stableChg1dPct ?? 0).toFixed(2)}% 1d / ${(whale.stableChg7dPct ?? 0) >= 0 ? "+" : ""}${(whale.stableChg7dPct ?? 0).toFixed(2)}% 7d — mint/burn dry-powder proxy (up = +)`
      : "Stablecoin leg unavailable this refresh (partial)";
    const whalePart = whale.whaleCount != null
      ? `whale proxy (mempool.space sampled ~${whale.whaleSampleMin.toFixed(0)}m, last sample ${whale.whaleLastOkAt != null ? Math.max(0, (now - whale.whaleLastOkAt) / 60_000).toFixed(0) : "?"}m ago, txs pruned >90m): ${whale.whaleCount} tx ≥10 BTC${whale.whaleLargestBtc ? `, largest ${whale.whaleLargestBtc.toFixed(1)} BTC` : ""}; outputs include change and direction is unlabeled, so this leg scales magnitude only, never sign`
      : "whale leg unavailable/stale this refresh (partial)";
    set(22, clamp(stableScore * whaleBoost), "LIVE", `${stablePart}; ${whalePart}`, whaleInput);
  } else {
    unavail(22, whale?.whaleCount != null
      ? "Stablecoin directional leg unavailable; whale sample alone has no sign (magnitude only), so factor 22 is UNAVAILABLE weight 0 — not a LIVE 0."
      : "mempool.space and DeFiLlama fetches both failed/stale this refresh. Weight 0, never invented.", whaleInput);
  }

  // 23 Options gamma / IV gap
  const optionsInput = {
    receivedAt: Math.max(recv("deribitOpts", "deribitDvol"), spotReceivedAt),
    sourceAt: srcMax(s.dvolSourceAt, spotSourceAt),
    data: { options: s.options.map((o) => [o.strike, o.oi, o.iv]), dvol: s.dvol, spot, sigma1m, trend15 },
  };
  if (s.options.length > 20) {
    const byStrike = new Map<number, number>();
    for (const o of s.options) byStrike.set(o.strike, (byStrike.get(o.strike) ?? 0) + o.oi);
    let maxPain = 0, maxOi = -1;
    for (const [k, v] of byStrike) if (v > maxOi) { maxOi = v; maxPain = k; }
    const magnet = tanh((maxPain - spot) / 2500);
    const realizedAnn = sigma1m * Math.sqrt(60 * 24 * 365) * 100;
    const ivGap = s.dvol != null ? s.dvol - realizedAnn : 0;
    set(23, clamp(magnet * 0.7 - Math.sign(trend15) * tanh(ivGap / 25) * 0.25), "LIVE",
      `Max OI strike ${fmt$(maxPain)} (${maxOi.toFixed(0)} contracts) magnet; DVOL ${s.dvol?.toFixed(1) ?? "n/a"} vs realized ${realizedAnn.toFixed(1)} IV gap ${ivGap >= 0 ? "+" : ""}${ivGap.toFixed(1)}`, optionsInput);
  } else unavail(23, "Deribit options unavailable", optionsInput);

  // 24 Macro / ETF / news velocity — news-velocity/tone proxy only. ETF
  // flows themselves have no keyless source and are NOT included, ever.
  // Legs: GDELT DOC average tone (15m resolution, cached, 429-prone) and
  // CoinDesk+Cointelegraph RSS BTC/macro headline velocity + transparent
  // keyword tone. Velocity amplifies tone; it never sets direction alone.
  // Both legs down → weight 0.
  const news = slow?.news ?? null;
  const newsInput = {
    receivedAt: srcMax(news?.gdeltAt, news?.rssAt), sourceAt: srcMax(news?.gdeltAt, news?.rssAt),
    data: news ? {
      fetchedAt: news.fetchedAt, gdeltTone: news.gdeltTone, gdeltAgeMin: news.gdeltAgeMin,
      gdeltAt: news.gdeltAt, gdeltFetchedAt: news.gdeltFetchedAt,
      gdeltSourceKnown: news.gdeltSourceKnown,
      rssTone: news.rssTone, rssCount3h: news.rssCount3h,
      rssCountPrior9h: news.rssCountPrior9h, rssFeeds: news.rssFeeds, rssAt: news.rssAt,
    } : { news: null },
  };
  // M7: zero headlines / zero tone data is UNAVAILABLE weight 0, not LIVE 0.
  if (news && newsFactorAvailable(news)) {
    const legs: number[] = [];
    if (news.gdeltTone != null && Number.isFinite(news.gdeltTone)) legs.push(tanh(news.gdeltTone / 2.5));
    if (news.rssTone != null && Number.isFinite(news.rssTone) && news.rssCount3h > 0) legs.push(tanh(news.rssTone * 2));
    const rateRatio = news.rssCountPrior9h > 0
      ? (news.rssCount3h / 3) / (news.rssCountPrior9h / 9)
      : 1;
    const velBoost = clamp(0.7 + 0.3 * tanh(Math.log(Math.max(rateRatio, 0.05))), 0.5, 1.3);
    const gdeltPart = news.gdeltTone != null
      ? `GDELT avg tone ${news.gdeltTone >= 0 ? "+" : ""}${news.gdeltTone.toFixed(1)} (15m-resolution, source point ${news.gdeltAgeMin?.toFixed(0) ?? "?"}m old${news.gdeltSourceKnown ? "" : ", source time unknown — aged fetch+15m"}, retained ≤6h — shared egress is rate-limited)`
      : "GDELT leg unavailable/rate-limited this refresh (partial)";
    const rssAgeMin = news.rssAt != null ? Math.max(0, (now - news.rssAt) / 60_000) : null;
    const rssPart = news.rssTone != null && news.rssCount3h > 0
      ? `RSS ${news.rssFeeds} (fetched ${rssAgeMin?.toFixed(0) ?? "?"}m ago${rssAgeMin != null && rssAgeMin > 10 ? ", retained last-good" : ""}): ${news.rssCount3h} BTC/macro headlines last 3h vs ${news.rssCountPrior9h} prior 9h (velocity ${rateRatio.toFixed(1)}×), keyword tone ${news.rssTone >= 0 ? "+" : ""}${news.rssTone.toFixed(2)} (transparent word list)`
      : "RSS leg unavailable or zero BTC/macro headlines last 3h this refresh (partial)";
    set(24, clamp(mean(legs) * velBoost), "LIVE",
      `News-velocity/tone proxy only — ETF flows have no keyless source and are NOT included. ${gdeltPart}; ${rssPart}. Velocity amplifies tone, never sets direction alone`, newsInput);
  } else {
    unavail(24, "No GDELT tone and no RSS BTC/macro headlines last 3h (zero data is weight 0, not a LIVE 0). ETF flows have no keyless source and are never invented.", newsInput);
  }

  // 25 Session / seasonality / weekend
  const et = new Date(now).toLocaleString("en-US", { timeZone: "America/New_York", hour12: false, weekday: "short", hour: "numeric" });
  const weekend = /Sat|Sun/.test(et);
  const hourEt = Number(new Date(now).toLocaleString("en-US", { timeZone: "America/New_York", hour12: false, hour: "numeric" })) % 24;
  const session = hourEt >= 8 && hourEt < 16 ? "NY" : hourEt >= 3 && hourEt < 8 ? "London" : "Asia";
  const trailingCandle = s.candles.length > 60 ? s.candles[s.candles.length - 61] : null;
  const sessionRet = trailingCandle
    ? Math.log(spot / (trailingCandle.close ?? spot)) : 0;
  set(25, clamp(tanh(sessionRet / (sigma1m * 8)) * (weekend ? 0.35 : 0.7)), "LIVE",
    `${session} session${weekend ? ", weekend liquidity discount applied" : ""}; trailing 60m drift ${(sessionRet * 100).toFixed(3)}%`, {
      receivedAt: Math.max(legDone("cbCand"), spotReceivedAt),
      sourceAt: srcMax(candleSourceAt(s.candles), spotSourceAt),
      data: {
        now, hourEt, session, weekend, spot, sigma1m,
        trailingCandle: trailingCandle ? [trailingCandle.t, trailingCandle.close] : null,
      },
    });

  // 26 Mean-reversion half-life / trend exhaustion
  const meanReversionInput = {
    receivedAt: legDone("cbCand"), sourceAt: candleSourceAt(s.candles),
    data: { closes: s.candles.slice(-90).map((c) => [c.t, c.close]), sigma1m, trend15 },
  };
  if (s.candles.length >= 90) {
    const closes = s.candles.slice(-90).map((c) => Math.log(c.close));
    const m90 = mean(closes);
    const dev = closes.map((c) => c - m90);
    let num = 0, den = 0;
    for (let i = 1; i < dev.length; i++) { num += (dev[i] ?? 0) * (dev[i - 1] ?? 0); den += (dev[i - 1] ?? 0) ** 2; }
    const phiAr = den > 0 ? clamp(num / den, -0.99, 0.999) : 0;
    // Half-life uses |φ|: negative AR coefficients oscillate but still mean-revert.
    const absPhi = Math.abs(phiAr);
    const halfLife = absPhi > 0.01 && absPhi < 1 ? Math.log(0.5) / Math.log(absPhi) : (absPhi <= 0.01 ? 0 : Infinity);
    const lastDev = dev[dev.length - 1] ?? 0;
    const reversion = isFinite(halfLife) && halfLife < 45 ? -tanh(lastDev / (sigma1m * 6)) * 0.7 : 0;
    const exhaustion = Math.abs(trend15) > sigma1m * 6 ? -Math.sign(trend15) * 0.35 : 0;
    set(26, clamp(reversion + exhaustion), "LIVE",
      `AR(1) φ ${phiAr.toFixed(2)}, half-life ${isFinite(halfLife) ? halfLife.toFixed(0) + "m" : "∞ (trending)"}; deviation from 90m mean ${(lastDev * 100).toFixed(3)}%`, meanReversionInput);
  } else unavail(26, "Not enough candles for half-life", meanReversionInput);

  // 27 Market structure / sweep / Wyckoff
  const structureInput = {
    receivedAt: Math.max(legDone("cbCand"), spotReceivedAt),
    sourceAt: srcMax(candleSourceAt(s.candles), spotSourceAt),
    data: { candles: s.candles.slice(-60).map((c) => [c.t, c.high, c.low, c.close]), spot },
  };
  if (s.candles.length >= 60) {
    const prior = s.candles.slice(-60, -10);
    const swingHi = Math.max(...prior.map((c) => c.high));
    const swingLo = Math.min(...prior.map((c) => c.low));
    const recent = s.candles.slice(-10);
    const sweptHi = recent.some((c) => c.high > swingHi) && spot < swingHi;
    const sweptLo = recent.some((c) => c.low < swingLo) && spot > swingLo;
    const bos = spot > swingHi ? 0.6 : spot < swingLo ? -0.6 : tanh((spot - (swingHi + swingLo) / 2) / Math.max(swingHi - swingLo, 1)) * 0.4;
    set(27, clamp(bos + (sweptLo ? 0.45 : 0) - (sweptHi ? 0.45 : 0)), "LIVE",
      `60m structure ${fmt$(swingLo)}–${fmt$(swingHi)}${sweptLo ? "; downside sweep + reclaim (Wyckoff spring)" : sweptHi ? "; upside sweep + rejection (upthrust)" : spot > swingHi ? "; break of structure up" : spot < swingLo ? "; break of structure down" : "; inside range"}`, structureInput);
  } else unavail(27, "Not enough candles for structure", structureInput);

  // 28 Round-number / prior-window
  const round500 = Math.round(spot / 500) * 500;
  const magnetScore = tanh((round500 - spot) / 160) * 0.55;
  const priorResults = s.settled
    .filter((x) => (x.result === "yes" || x.result === "no")
      && Number.isFinite(new Date(x.close_time).getTime()))
    .sort((a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime())
    .slice(0, 4);
  const streak = priorResults.reduce((acc, x) => acc + (x.result === "yes" ? 1 : -1), 0);
  set(28, clamp(magnetScore - streak * 0.12), "LIVE",
    `Nearest round ${fmt$(round500)} (${fmt$(Math.abs(round500 - spot))} away) magnet; prior windows ${priorResults.map((x) => (x.result === "yes" ? "UP" : "DOWN")).join(", ") || "n/a"} carryover fade`, {
      receivedAt: Math.max(legDone("kalshiSettled"), spotReceivedAt),
      sourceAt: srcMax(spotSourceAt, ...priorResults.map((x) => new Date(x.close_time).getTime())),
      data: {
        spot, round500,
        prior: priorResults.map((x) => [x.ticker ?? null, x.result ?? null, x.close_time ?? null]),
      },
    });

  // 29 Fib (tiny) — harmonics/Elliott/miner unavailable subparts
  const fibInput = {
    receivedAt: Math.max(legDone("cbCand"), spotReceivedAt),
    sourceAt: srcMax(candleSourceAt(s.candles), spotSourceAt),
    data: { candles: s.candles.slice(-120).map((c) => [c.t, c.high, c.low, c.close]), spot },
  };
  if (s.candles.length >= 120) {
    const seg = s.candles.slice(-120);
    const hi = Math.max(...seg.map((c) => c.high));
    const lo = Math.min(...seg.map((c) => c.low));
    const range = Math.max(hi - lo, 1);
    const pos = (spot - lo) / range;
    const fibLevels = [0.382, 0.5, 0.618];
    const nearest = fibLevels.reduce((best, f) => (Math.abs(pos - f) < Math.abs(pos - best) ? f : best), 0.5);
    set(29, clamp(tanh((nearest - pos) * 4) * 0.6), "LIVE",
      `120m range ${fmt$(lo)}–${fmt$(hi)}, spot at ${(pos * 100).toFixed(0)}% (nearest fib ${(nearest * 100).toFixed(1)}%); harmonics/Elliott/miner subparts unavailable, weight ~0`, fibInput);
  } else unavail(29, "Not enough candles for fib range", fibInput);

  // ---- renormalize over available, weighted score → probability ----
  const availBase = FACTORS.reduce((a, [rank, , , w]) => a + (raw.get(rank)?.score != null ? w : 0), 0);
  let weighted = 0;
  let rawW1 = 0; // exact (unrounded) factor-1 weight as a fraction, for adjScore
  const factors: FactorOut[] = FACTORS.map(([rank, tier, name, baseWeight]) => {
    const f = raw.get(rank) ?? { score: null, status: "UNAVAILABLE", detail: "Not computed" };
    const weight = f.score != null && availBase > 0 ? (baseWeight / availBase) * 100 : 0;
    if (f.score != null) weighted += (weight / 100) * f.score;
    if (rank === 1 && f.score != null) rawW1 = weight / 100;
    return { rank, tier, name, baseWeight, weight: r1(weight), score: f.score, status: f.status, detail: f.detail };
  });
  // Settlement path (factor 1) is the base probability in logit space; the
  // other 28 factors adjust it. All 29 determine the call, but neutral
  // factors cannot dilute a near-locked settlement path toward a coin flip.
  const f1 = factors[0];
  const w1 = f1 && f1.score != null ? rawW1 : 0;
  const adjScore = w1 < 1 ? (weighted - w1 * (f1?.score ?? 0)) / (1 - w1) : 0;
  const baseLogit = Math.log(clamp(pSettle, 0.01, 0.99) / (1 - clamp(pSettle, 0.01, 0.99)));
  let probUp = 1 / (1 + Math.exp(-(baseLogit * 0.85 + adjScore * 1.6)));
  if (stale) probUp = 0.5 + (probUp - 0.5) * 0.7;
  if (!Number.isFinite(probUp) || !Number.isFinite(weighted)) return null;
  probUp = clamp(probUp * 100, 1.0, 99.0);
  // L1: direction from the EXACT probability; display half-up. Exact
  // 49.96% records DOWN displaying 50.0 — rounding never flips direction.
  const exact = directionFromExact(probUp);
  const uncappedProbUp = exact.probUpDisplay;
  const direction = exact.direction;
  const uncappedProbDir = exact.probDirDisplay;
  const uncappedProbDirExact = exact.probDirExact;

  // ---- Quiet Zone (state layer over the 29 factors; no factor changes) ----
  // Near target: |spot-target| <= 5bp of target OR <= 0.35 sigma of the
  // remaining settlement-path move. Chop: factor-10 HMM chop posterior
  // >= 45% (null/unavailable if the HMM could not run — never invented).
  // Low vol: sigma1m < 0.035%/min and 5m vol not expanding vs 60m (null if
  // factor 14 could not run). Low edge: uncapped edge vs the live ask
  // < 4.0pts, the existing $5 discipline threshold (null if no live ask).
  // Enter QUIET when near-target with (chop or low vol), or when chop +
  // low vol + low edge coincide away from target.
  const distBps = target > 0 ? (Math.abs(dist) / target) * 10000 : Infinity;
  const distSigma = Math.abs(zSettle);
  const nearTarget = distBps <= 5 || distSigma <= 0.35;
  const chop = hmmChopPct == null ? null : hmmChopPct >= 45;
  const lowVol = vol5m == null ? null : sigma1m < 0.00035 && vol5m <= sigma1m * 1.05;
  const qAsk = decisionAsk(m, direction, s.askLevels);
  const quiet = buildQuiet({
    spot, target, dist, distBps, distSigma, nearTarget, chop, lowVol,
    hmmChopPct, hmmUnderflow, sigma1m, direction, uncappedProbDir, askDir: qAsk,
  });
  // ---- Coverage/freshness gate (C5/H1): WAIT + cap, never a confident
  // call/trade on one spot print or a floored sigma. ----
  const totalBase = FACTORS.reduce((a, [, , , w]) => a + w, 0);
  const availableCount = factors.filter((f) => f.score != null).length;
  const availableWeightPct = totalBase > 0 ? Math.round((availBase / totalBase) * 1000) / 10 : 0;
  const coverageReasons: string[] = [];
  if (freshSpots < 2) coverageReasons.push(`only ${freshSpots} fresh spot constituent(s), need ≥2`);
  if (candleStale) coverageReasons.push("1m candles stale (>180s since last candle end)");
  if (s.candles.length < 25 || rets.length < 20) {
    coverageReasons.push(`only ${s.candles.length} fresh 1m candles (${rets.length} returns), need ≥25/≥20`);
  }
  if (!sigmaKnown) coverageReasons.push("sigma unknown/degenerate — floor cannot manufacture confidence");
  if (availableCount < 8) coverageReasons.push(`only ${availableCount}/29 factors available, need ≥8`);
  if (availableWeightPct < 40) coverageReasons.push(`available factor weight ${availableWeightPct}% < 40%`);
  if (!s.book && s.trades.length < 50) coverageReasons.push("order book and trade tape both missing/stale");
  if (qAsk == null) coverageReasons.push("no live Kalshi ask for the called side");
  const coverage: CoverageGate = {
    ok: coverageReasons.length === 0,
    state: coverageReasons.length === 0 ? "OK" : "WAIT",
    reasons: coverageReasons,
    availableCount,
    availableWeightPct,
    freshSpots,
    candleCount: s.candles.length,
    sigmaKnown,
    gateVersion: GATE_VERSION,
  };
  // Cap applies to the exact confidence, then half-up display (L1).
  const cappedProbDirExact = quiet.active || !coverage.ok
    ? Math.min(uncappedProbDirExact, QUIET_CAP) : uncappedProbDirExact;
  const probDir = r1(cappedProbDirExact);
  const cappedProbUp = r1(direction === "UP" ? cappedProbDirExact : 100 - cappedProbDirExact);

  const buyersPct = ratios.length ? r1(mean(ratios.map((r) => r.buyPct)) * 100) : null;

  // ---- Methodology A shadows (M9/M10, weight 0, never move the call) ----
  const shadowProb = (baseP: number, adj: number) => {
    const logit = Math.log(clamp(baseP, 0.01, 0.99) / (1 - clamp(baseP, 0.01, 0.99)));
    let p = 1 / (1 + Math.exp(-(logit * 0.85 + adj * 1.6)));
    if (stale) p = 0.5 + (p - 0.5) * 0.7;
    return clamp(p * 100, 1.0, 99.0);
  };
  // M9 settlement-shaped: locked final-minute prints enter the average at
  // their locked weight (Coinbase-print proxy, coverage-gated); before the
  // final minute it is the exact final-60s-average variance shape.
  const locked = lockedAvgFromPrints(s.trades, closeMs - 60_000, now);
  const settleShadow = settlementShadowProb({
    spot, target, sigma1m, minsLeft,
    lockedAvgEst: locked.lockedAvgEst,
    lockedSecs: locked.lockedSecs,
    lockedCoverage: locked.lockedCoverage,
  });
  const settlementShadow: MethodologyShadows["settlement"] = settleShadow ? (() => {
    const pExact = shadowProb(settleShadow.pUp, adjScore);
    const d = directionFromExact(pExact);
    return {
      version: SETTLEMENT_SHADOW_VERSION, weight: 0 as const,
      probUp: d.probUpDisplay, direction: d.direction,
      stratum: settleShadow.stratum,
      lockedSecs: Math.round(settleShadow.lockedSecs * 10) / 10,
      lockedCoverage: settleShadow.lockedCoverage,
      forecastAvg: Math.round(settleShadow.forecastAvg * 100) / 100,
      detail: `Settlement-shaped shadow (weight 0): P(final-60s avg >= target) with locked prints at locked weight`
        + (settleShadow.lockedSecs > 0
          ? `; ~${settleShadow.lockedSecs.toFixed(0)}s locked, Coinbase-print proxy coverage ${((settleShadow.lockedCoverage ?? 0) * 100).toFixed(0)}%. ${LOCKED_PRINT_PROXY_LABEL}`
          : "; pre-final-minute exact average variance shape")
        + `. Brain/call unchanged.`,
    };
  })() : null;
  // M10 corrected-signs bundled shadow: Coinbase maker-side flip (5/13/15/17
  // + buyers%), factor 16 excluded (market double-count), timestamp-aligned
  // lead-lag (3) / taker window (17) / correlation pairs (20), RSS
  // word-boundary + no-future tone (24). Bundled: attribution to a single
  // correction is not claimed. Kraken/OKX side = taker (see METHODOLOGY-A.md).
  const signsShadow: MethodologyShadows["signs"] = (() => {
    const cbFlow = signedFlowImbalance(s.trades, coinbaseTakerSide);
    const flowCorr = cbFlow.imbalance;
    const modified = new Map<number, number | null>();
    if (flowCorr != null && s.trades.length >= 50) {
      modified.set(5, clamp(flowCorr * (0.6 + Math.abs(flowCorr))));
      if (s.candles.length > 6) {
        const pxMove = Math.log(spot / (s.candles[s.candles.length - 6]?.close ?? spot));
        const absorption = Math.abs(flowCorr) > 0.25 && Math.abs(pxMove) < sigma1m * 0.7
          ? -Math.sign(flowCorr) * 0.45 : 0;
        modified.set(13, clamp(flowCorr * 1.1 + absorption + tanh(pxMove / (sigma1m * 2)) * 0.3));
      }
    }
    if (minsLeft <= 1.0 && s.book && s.trades.length >= 30) {
      const recent = signedFlowImbalance(s.trades.slice(0, 100), coinbaseTakerSide);
      if (recent.imbalance != null) {
        modified.set(15, clamp(recent.imbalance * 1.3 + (imbalance ?? 0) * 0.6));
      }
    }
    // Aligned taker window: common last-5-minutes across venues.
    const windowStart = now - 5 * 60_000;
    const inWindow = <T extends { time: number | null }>(rows: T[]) =>
      rows.filter((t) => t.time != null && t.time >= windowStart && t.time <= now);
    const cbWin = signedFlowImbalance(inWindow(s.trades), coinbaseTakerSide);
    const krWin = signedFlowImbalance(inWindow(s.krakenTrades),
      (side) => side === "b" ? "buy" : side === "s" ? "sell" : null);
    const okWin = signedFlowImbalance(inWindow(s.okxTrades),
      (side) => side === "buy" || side === "sell" ? side : null);
    const buyPcts = [cbWin.buyPct, krWin.buyPct, okWin.buyPct]
      .filter((v): v is number => v != null);
    let buyersPctCorrected: number | null = null;
    if (buyPcts.length) {
      buyersPctCorrected = r1(mean(buyPcts) * 100);
      modified.set(17, clamp((mean(buyPcts) - 0.5) * 2.4));
    }
    // Timestamp-aligned lead-lag (consecutive minutes present on both).
    {
      const krByT = new Map(s.krakenCandles.map((c) => [c.t, c.close]));
      const pairs: Array<{ cb: number; kr: number }> = [];
      for (let i = 1; i < s.candles.length; i++) {
        const c0 = s.candles[i - 1], c1 = s.candles[i];
        if (!c0 || !c1 || c1.t - c0.t !== 60_000) continue;
        const k0 = krByT.get(c0.t), k1 = krByT.get(c1.t);
        if (k0 && k1) pairs.push({ cb: Math.log(c1.close / c0.close), kr: Math.log(k1 / k0) });
      }
      if (pairs.length > 20) {
        const last = pairs[pairs.length - 1]!;
        const lead = (last.cb - last.kr)
          + (mean(pairs.slice(-5).map((x) => x.cb)) - mean(pairs.slice(-5).map((x) => x.kr))) * 2;
        modified.set(3, tanh(lead / (sigma1m * 2.5)));
      }
    }
    // Correlation on consecutive aligned pairs only (no gap-spanning pairs).
    {
      const ethByT2 = new Map(s.ethCandles.map((c) => [c.t, c.close]));
      const a: number[] = [], b: number[] = [];
      for (let i = 1; i < s.candles.length; i++) {
        const c0 = s.candles[i - 1], c1 = s.candles[i];
        if (!c0 || !c1 || c1.t - c0.t !== 60_000) continue;
        const e0 = ethByT2.get(c0.t), e1 = ethByT2.get(c1.t);
        if (e0 && e1) { a.push(Math.log(c1.close / c0.close)); b.push(Math.log(e1 / e0)); }
      }
      if (a.length >= 60) {
        const aa = a.slice(-60), bb = b.slice(-60);
        const ma = mean(aa), mb = mean(bb);
        const cov = mean(aa.map((v, i) => (v - ma) * ((bb[i] ?? 0) - mb)));
        const corr = cov / Math.max(stdev(aa) * stdev(bb), 1e-12);
        modified.set(20, clamp(Math.sign(trend15) * (1 - Math.abs(corr)) * 0.8
          + tanh(trend15 / (sigma1m * 4)) * Math.abs(corr) * 0.3));
      }
    }
    // RSS corrected tone (24).
    if (news && (news.gdeltTone != null || news.rssCount3hCorrected > 0)) {
      const legs: number[] = [];
      if (news.gdeltTone != null && Number.isFinite(news.gdeltTone)) legs.push(tanh(news.gdeltTone / 2.5));
      if (news.rssToneCorrected != null && news.rssCount3hCorrected > 0) {
        legs.push(tanh(news.rssToneCorrected * 2));
      }
      if (legs.length) {
        const rateRatio = news.rssCountPrior9hCorrected > 0
          ? (news.rssCount3hCorrected / 3) / (news.rssCountPrior9hCorrected / 9) : 1;
        const velBoost = clamp(0.7 + 0.3 * tanh(Math.log(Math.max(rateRatio, 0.05))), 0.5, 1.3);
        modified.set(24, clamp(mean(legs) * velBoost));
      }
    }
    modified.set(16, null); // market-gap excluded: no double-count
    let availShadow = 0;
    for (const [rank, , , w] of FACTORS) {
      const score = modified.has(rank) ? modified.get(rank) : raw.get(rank)?.score;
      if (score != null) availShadow += w;
    }
    if (!(availShadow > 0)) return null;
    let weightedShadow = 0;
    let w1Shadow = 0;
    for (const [rank, , , w] of FACTORS) {
      const score = modified.has(rank) ? modified.get(rank) : raw.get(rank)?.score;
      if (score == null) continue;
      weightedShadow += (w / availShadow) * score;
      if (rank === 1) w1Shadow = w / availShadow;
    }
    const f1Score = raw.get(1)?.score ?? 0;
    const adjShadow = w1Shadow < 1
      ? (weightedShadow - w1Shadow * f1Score) / (1 - w1Shadow) : 0;
    const pExact = shadowProb(pSettle, adjShadow);
    const d = directionFromExact(pExact);
    return {
      version: SIGN_SHADOW_VERSION, weight: 0 as const,
      probUp: d.probUpDisplay, direction: d.direction,
      buyersPctCorrected,
      detail: "Corrected-signs shadow (weight 0, bundled): Coinbase maker-side flip, factor 16 excluded, aligned lead-lag/taker/correlation windows, RSS word-boundary/no-future tone. Brain/call unchanged; bundled corrections cannot be attributed individually.",
    };
  })();
  const shadows: MethodologyShadows = { settlement: settlementShadow, signs: signsShadow };
  for (const [rank] of FACTORS) {
    if (!inputProbes.has(rank)) noteInput(rank, { receivedAt: null, sourceAt: null, data: { rank, missing: true } });
  }
  return {
    factors,
    inputProbes: [...inputProbes.values()].sort((a, b) => a.rank - b.rank),
    version: BRAIN_VERSION, versionLabel: BRAIN_VERSION_LABEL,
    probUp: cappedProbUp, direction, probDir,
    flipRisk: r1(100 - probDir),
    uncappedProbUp, uncappedProbDir, uncappedFlipRisk: r1(100 - uncappedProbDir),
    quiet,
    wait: {
      active: quiet.active || !coverage.ok,
      plainReason: plainWaitReason({
        quietActive: quiet.active, hmmUnderflow: quiet.hmmUnderflow,
        nearTarget: quiet.nearTarget, chop: quiet.chop, lowVol: quiet.lowVol,
        lowEdge: quiet.lowEdge, coverageOk: coverage.ok, cap: QUIET_CAP,
      }),
      shadowWouldCall: shadowWouldCall(direction, uncappedProbDir),
    },
    shadows,
    sigma1m,
    buyersPct,
    sellersPct: buyersPct != null ? r1(100 - buyersPct) : null,
    weightedScore: weighted,
    availableCount,
    staleWarning: [
      stale ? "A constituent feed is stale — probability pulled toward 50." : null,
      !coverage.ok ? `WAIT — coverage/freshness gate: ${coverageReasons.join("; ")}. Confidence capped at ${QUIET_CAP}, NO TRADE.` : null,
    ].filter(Boolean).join(" ") || null,
    coverage,
  };
}

// ---------- paper book discipline ----------
function paperDecision(
  probDir: number, askDir: number | null, quiet?: QuietZone, coverage?: CoverageGate,
) {
  const base = {
    trade: false, edge: null as number | null, netEdge: null as number | null,
    stake: 0, contracts: null as number | null, fee: null as number | null,
    cost: null as number | null, gateVersion: GATE_VERSION,
  };
  if (coverage && !coverage.ok) {
    const gate = evaluatePaperGate(probDir, askDir);
    return {
      ...base, edge: gate.grossEdge, netEdge: gate.netEdge,
      reason: `${plainWaitReason({ quietActive: quiet?.active ?? false, hmmUnderflow: quiet?.hmmUnderflow ?? false, nearTarget: quiet?.nearTarget ?? false, chop: quiet?.chop ?? null, lowVol: quiet?.lowVol ?? null, lowEdge: quiet?.lowEdge ?? null, coverageOk: false, cap: QUIET_CAP })} (Detail: coverage/freshness gate — ${coverage.reasons.join("; ")}.)`,
    };
  }
  if (quiet?.active) {
    const gate = evaluatePaperGate(probDir, askDir);
    return {
      ...base, edge: gate.grossEdge, netEdge: gate.netEdge,
      reason: `${plainWaitReason({ quietActive: true, hmmUnderflow: quiet.hmmUnderflow, nearTarget: quiet.nearTarget, chop: quiet.chop, lowVol: quiet.lowVol, lowEdge: quiet.lowEdge, coverageOk: true, cap: quiet.cap })} (Detail: ${quiet.reasons.join("; ")}.)`,
    };
  }
  if (askDir == null || askDir <= 0 || askDir >= 1) {
    return { ...base, reason: "No live ask — NO TRADE" };
  }
  // H8/L2: gate on NET edge after fees; integer contracts; $5 budget,
  // stake = entry cost. Zero whole contracts affordable = NO TRADE.
  const { contracts, fee, cost } = paperSize(askDir, 5);
  if (contracts < 1) {
    const gate = evaluatePaperGate(probDir, askDir, contracts);
    return { ...base, edge: gate.grossEdge, netEdge: gate.netEdge,
      reason: "No whole contract fits the $5 budget at this ask after fees — NO TRADE" };
  }
  const gate = evaluatePaperGate(probDir, askDir, contracts);
  if (!gate.ok) {
    return {
      ...base, edge: gate.grossEdge, netEdge: gate.netEdge,
      reason: `${gate.reasons.join("; ")} — NO TRADE, price not worth it`,
    };
  }
  return {
    trade: true, edge: gate.grossEdge, netEdge: gate.netEdge,
    stake: cost, contracts, fee, cost, gateVersion: GATE_VERSION,
    reason: `Net edge ${((gate.netEdge ?? 0) * 100).toFixed(1)}pts after fees at ${(askDir * 100).toFixed(1)}¢ — $${cost.toFixed(2)} paper trade ($5 budget)`,
  };
}

// ---------- feed health (migration 0014) ----------
const FEED_STALE_MS = 10 * 60_000;

function slowFeedProbes(slow: SlowData | null): FeedProbe[] {
  return [
    { key: "slow_liquidations", name: "OKX liquidations (shadow)", critical: false, ok: slow?.liq != null,
      zeroReason: "OKX liquidation proxy did not answer; factor 11 is UNAVAILABLE weight 0." },
    { key: "slow_whale_stablecoin", name: "Whale / stablecoin supply", critical: false, ok: slow?.whale != null,
      zeroReason: "Whale/stablecoin proxy did not answer; factor 22 is UNAVAILABLE weight 0." },
    { key: "slow_news", name: "News / GDELT / RSS", critical: false, ok: slow?.news != null,
      zeroReason: "News tone/velocity did not answer; factor 24 is UNAVAILABLE weight 0." },
  ];
}

// M6: one atomic upsert per probe (counters incremented in SQL, no
// read-modify-write lost updates), issued in parallel, and throttled to
// once a minute per database so poll frequency cannot inflate checks or
// write-amplify. First call always writes.
const feedHealthLastWrite = new WeakMap<object, number>();
async function recordFeedHealth(ctx: Ctx, probes: FeedProbe[]): Promise<void> {
  if (!probes.length) return;
  const db = ctx.db<typeof schema>();
  const nowMs = Date.now();
  if (nowMs - (feedHealthLastWrite.get(db) ?? 0) < 55_000) return;
  feedHealthLastWrite.set(db, nowMs);
  const now = new Date(nowMs);
  const fh = schema.feedHealth;
  await Promise.all(probes.map((p) => db.insert(fh).values({
    key: p.key, name: p.name, critical: p.critical ? 1 : 0,
    lastOkAt: p.ok ? now : null,
    failingSince: p.ok ? null : now,
    lastErrorAt: p.ok ? null : now,
    lastError: p.ok ? null : (p.error ?? "No response"),
    lastZeroReason: p.ok ? null : p.zeroReason,
    consecutiveFailures: p.ok ? 0 : 1,
    checks: 1,
    failures: p.ok ? 0 : 1,
    updatedAt: now,
  }).onConflictDoUpdate({
    target: fh.key,
    set: {
      name: p.name,
      critical: p.critical ? 1 : 0,
      lastOkAt: p.ok ? now : sql`${fh.lastOkAt}`,
      failingSince: p.ok ? null : sql`coalesce(${fh.failingSince}, ${nowMs})`,
      lastErrorAt: p.ok ? sql`${fh.lastErrorAt}` : now,
      lastError: p.ok ? sql`${fh.lastError}` : (p.error ?? "No response"),
      lastZeroReason: p.ok ? sql`${fh.lastZeroReason}` : p.zeroReason,
      consecutiveFailures: p.ok ? 0 : sql`${fh.consecutiveFailures} + 1`,
      checks: sql`${fh.checks} + 1`,
      failures: sql`${fh.failures} + ${p.ok ? 0 : 1}`,
      updatedAt: now,
    },
  })));
}

async function syncFeedHealth(ctx: Ctx, snap: Snapshot, slow: SlowData | null, dispatchAlerts = true): Promise<void> {
  if (!snap.feedsRecorded) {
    await recordFeedHealth(ctx, [...snap.feeds, ...slowFeedProbes(slow)]);
    snap.feedsRecorded = true;
  }
  if (dispatchAlerts) {
    await dispatchFeedHealthAlerts(ctx);
    await retryFailedSettlementAlerts(ctx).catch(() => undefined);
  }
}

// ---------- record + grade ----------
async function gradePending(ctx: Ctx, opts?: { dispatchAlerts?: boolean }): Promise<{ graded: number; voided: number }> {
  const dispatchAlerts = opts?.dispatchAlerts !== false;
  const db = ctx.db<typeof schema>();
  // H5: bounded oldest-first batch, bounded concurrency — a backlog can
  // never serially blow past the next minute-5 lock.
  const pending = await db.select().from(schema.windows)
    .where(and(eq(schema.windows.status, "pending"), lt(schema.windows.closeTime, new Date())))
    .orderBy(asc(schema.windows.closeTime)).limit(50);
  let graded = 0;
  let voided = 0;
  await mapPool(pending, 5, async (w) => {
    const data = await getJson(
      `https://api.elections.kalshi.com/trade-api/v2/markets/${encodeURIComponent(w.ticker)}`);
    const mkt = data?.market;
    if (!mkt) return;
    // H6: grade only settled/determined/finalized WITH an explicit result,
    // ticker/strike validated. Determined-no-result stays pending.
    const parsed = parseSettlement(mkt, { ticker: w.ticker, floorStrike: w.floorStrike });
    if (parsed.kind === "pending") return;
    if (parsed.kind === "void") {
      const updated = await db.update(schema.windows)
        .set({
          status: "void", result: null, expirationValue: parsed.expirationValue,
          correct: null, pnl: null, gradedAt: new Date(),
          settlementResultRaw: null, settlementValue: null,
          settlementStatus: typeof mkt.status === "string" ? mkt.status : parsed.status,
          settlementTs: typeof mkt.settlement_ts === "string" ? mkt.settlement_ts : null,
        })
        .where(and(eq(schema.windows.id, w.id), eq(schema.windows.status, "pending")))
        .returning({ id: schema.windows.id });
      if (updated.length) voided++;
      return;
    }
    const result = parsed.result;
    const correct = w.direction === result ? 1 : 0;
    let pnl: number | null = null;
    if (w.trade && w.contracts != null) {
      // H9: prospective cohort win = contracts - cost, loss = -cost;
      // legacy rows keep stake basis as recorded.
      const basis = w.gateVersion ? (w.entryCost ?? w.stake) : w.stake;
      const rawPnl = correct ? w.contracts - basis : -basis;
      pnl = Number.isFinite(rawPnl) ? rawPnl : null;
    }
    const settlementValueNum = mkt.settlement_value_dollars != null && mkt.settlement_value_dollars !== ""
      ? Number(mkt.settlement_value_dollars) : null;
    const settlementValue = settlementValueNum != null && isFinite(settlementValueNum) ? settlementValueNum : null;
    const updated = await db.update(schema.windows)
      .set({
        status: "graded", result, expirationValue: parsed.expirationValue, correct, pnl,
        gradedAt: new Date(),
        settlementResultRaw: parsed.rawResult, settlementValue,
        settlementStatus: typeof mkt.status === "string" ? mkt.status : parsed.status,
        settlementTs: typeof mkt.settlement_ts === "string" ? mkt.settlement_ts : null,
      })
      .where(and(eq(schema.windows.id, w.id), eq(schema.windows.status, "pending")))
      .returning({ id: schema.windows.id });
    if (!updated.length) return;
    graded++;
    if (dispatchAlerts && w.trade === 1 && pnl != null) {
      await dispatchPaperSettlementAlert(ctx, {
        ticker: w.ticker, direction: w.direction, pnl, result, correct,
      }).catch(() => undefined);
    }
  });
  return { graded, voided };
}

async function maybeRecord(ctx: Ctx, snap: Snapshot, brain: Brain, fetchMs: number | null = null): Promise<string> {
  const m = snap.market;
  const window = marketWindowOf(m);
  if (!m || !window) return "no-market";
  if (!Number.isFinite(snap.spot) || snap.spot <= 0
    || !Number.isFinite(brain.probUp) || !Number.isFinite(brain.probDir)) return "invalid-inputs";
  const db = ctx.db<typeof schema>();
  const openMs = window.openMs;
  const closeMs = window.closeMs;
  const elapsedMin = (Date.now() - openMs) / 60_000;
  const existing = await db.select().from(schema.windows).where(eq(schema.windows.ticker, m.ticker));
  if (existing.length) return "already-recorded";
  if (elapsedMin < 5) return "before-minute-5";
  if (Date.now() > closeMs - 20_000) return "too-late-to-call";
  const askDir = decisionAsk(m, brain.direction, snap.askLevels);
  const dec = paperDecision(brain.probDir, askDir, brain.quiet, brain.coverage);
  const lockedAt = new Date();
  // Actual lock delay from the scheduled minute-5 time, and the data fetch
  // duration passed in by the caller. These let production check the grace.
  const lockDelayMs = Math.max(0, lockedAt.getTime() - (openMs + MINUTE_5_LOCK_OFFSET_MS));
  // Check inputs against the scheduled minute-5 lock time plus the fetch
  // grace, not the later actual record time of a late lock. Store the grace
  // used for this row so later grace changes do not re-audit old rows.
  const graceMs = MINUTE_5_FETCH_GRACE_MS;
  const scheduledLockAtMs = minute5InputCutoffMs(openMs, graceMs);
  const pointInTime = buildFactorInputReceipt(brain.inputProbes, lockedAt.getTime(), scheduledLockAtMs);
  // A factor input after the minute-5 lock time is look-ahead data. Block the
  // new paper trade: the call is still recorded, but trade stays 0 with no
  // paper terms. Old rows are untouched.
  const inputAfterLock = !pointInTime.ok;
  // Paper fill check against the ask ladder (L2 integer contracts,
  // per-level fees). Missing book = UNKNOWN / NO TRADE; a thin book is
  // NO TRADE; a partial fill keeps only affordable whole contracts and
  // stores the real entry cost as stake. Old rows are untouched.
  let trade = dec.trade && !inputAfterLock;
  let stake = inputAfterLock ? 0 : dec.stake;
  let contracts = inputAfterLock ? null : dec.contracts;
  let fee = inputAfterLock ? null : dec.fee;
  let cost = inputAfterLock ? null : dec.cost;
  let entryAsk = askDir;
  let edge = dec.edge;
  let fillStatus: string | null = null;
  let fillAskDepth: number | null = null;
  let fillPlannedContracts: number | null = null;
  if (!inputAfterLock && dec.trade && askDir != null) {
    const levels = snap.askLevels ? snap.askLevels[brain.direction] : null;
    const plan = planPaperFill(askDir, levels, 5, brain.probDir);
    fillStatus = plan.status;
    fillAskDepth = plan.depthAtAsk;
    fillPlannedContracts = plan.plannedContracts;
    trade = plan.trade;
    stake = plan.stake;
    contracts = plan.contracts;
    fee = plan.fee;
    cost = plan.cost;
    if (plan.ask != null) {
      entryAsk = plan.ask;
      edge = brain.probDir / 100 - plan.ask;
    }
  }
  const inserted = await db.insert(schema.windows).values({
    ticker: m.ticker,
    openTime: new Date(openMs),
    closeTime: new Date(closeMs),
    floorStrike: window.floorStrike,
    status: "pending",
    direction: brain.direction,
    probUp: brain.probUp,
    probDir: brain.probDir,
    flipRisk: brain.flipRisk,
    askDir: entryAsk,
    edge,
    trade: trade ? 1 : 0,
    stake,
    contracts,
    fee,
    spot: snap.spot,
    buyersPct: brain.buyersPct,
    sellersPct: brain.sellersPct,
    recordedAt: lockedAt,
    lockedAt,
    entryCost: trade ? cost : null,
    fillStatus,
    fillAskDepth,
    fillPlannedContracts,
    recordMinute: Math.round(elapsedMin * 10) / 10,
    late: elapsedMin > 6.5 ? 1 : 0,
    fetchMs,
    lockDelayMs,
    graceMs,
    lockReceiptSource: "captured",
    gateVersion: GATE_VERSION,
    factorsJson: JSON.stringify(brain.factors),
    factorInputsJson: JSON.stringify(pointInTime),
    quiet: brain.quiet.active ? 1 : 0,
    uncappedProbDir: brain.uncappedProbDir,
    brainVersion: brain.version,
    // extremeJson stays null on 29-factor rows; only the preserved
    // extreme-v2-era rows carry a stored component breakdown.
    extremeJson: null,
  }).onConflictDoNothing().returning({ id: schema.windows.id });
  // The standalone timer and a client poll can race at minute 5; only the
  // caller that inserted the row reports the recording.
  if (!inserted.length) return "already-recorded";
  return elapsedMin > 6.5 ? "recorded-late" : "recorded-minute-5";
}

// ---------- server lock scheduler + missed windows (migration 0011) ----------
const DEFAULT_SCHEDULER_INTERVAL_MS = 60_000;
const MIN_SCHEDULER_INTERVAL_MS = 5_000;
const LOCK_WARN_WINDOW_MS = 24 * 3600_000;

async function ensureSchedulerState(ctx: Ctx): Promise<typeof schema.schedulerState.$inferSelect> {
  const db = ctx.db<typeof schema>();
  const existing = (await db.select().from(schema.schedulerState).where(eq(schema.schedulerState.id, 1)))[0];
  if (existing) return existing;
  // H7: a restored DB without scheduler_state must not reset the
  // no-backfill boundary to "now" and silently skip the gap. Anchor the
  // boundary at the latest existing window close so windows after it are
  // still marked missed; a truly fresh DB anchors at now (no backfill).
  const latest = (await db.select({ closeTime: schema.windows.closeTime })
    .from(schema.windows).orderBy(desc(schema.windows.closeTime)).limit(1)
    .catch(() => [] as Array<{ closeTime: Date }>))[0];
  const now = latest?.closeTime ?? new Date();
  await db.insert(schema.schedulerState).values({
    id: 1, firstStartedAt: now, intervalMs: DEFAULT_SCHEDULER_INTERVAL_MS,
    tickCount: 0, updatedAt: now,
  }).onConflictDoNothing();
  const row = (await db.select().from(schema.schedulerState).where(eq(schema.schedulerState.id, 1)))[0];
  if (!row) throw new Error("scheduler_state row unavailable");
  return row;
}

// Any settled window (and any closed live market) that has no row and closed
// after this server first started is marked missed. Windows before first start
// are never backfilled, so a fresh database keeps an empty history.
let lastMissedDeepScanAt = 0;
async function fetchSettledPage(cursor: string | null): Promise<{ markets: any[]; cursor: string | null }> {
  const url = "https://api.elections.kalshi.com/trade-api/v2/markets"
    + `?series_ticker=KXBTC15M&status=settled&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
  const data = await getJson(url);
  return {
    markets: Array.isArray(data?.markets) ? data.markets : [],
    cursor: typeof data?.cursor === "string" && data.cursor ? data.cursor : null,
  };
}

async function markMissedWindows(ctx: Ctx, snap: Snapshot): Promise<number> {
  const db = ctx.db<typeof schema>();
  const state = await ensureSchedulerState(ctx);
  const startedMs = state.firstStartedAt.getTime();
  const now = Date.now();
  const candidates: any[] = [...(snap.settled ?? []), ...(snap.market ? [snap.market] : [])];
  // H7: downtime beyond the first settled page (~25h at limit=100, was
  // ~90min at limit=6) must not leave a silent gap. When the oldest
  // settled market on hand still closed after the no-backfill boundary,
  // paginate settled markets (throttled, bounded) until the boundary.
  const settledCloses = (snap.settled ?? [])
    .map((m) => new Date(m.close_time).getTime()).filter((t) => Number.isFinite(t));
  const oldestSettled = settledCloses.length ? Math.min(...settledCloses) : null;
  if (oldestSettled != null && oldestSettled > startedMs
    && (snap.settled?.length ?? 0) >= 100
    && now - lastMissedDeepScanAt > 10 * 60_000) {
    lastMissedDeepScanAt = now;
    let cursor: string | null = null;
    for (let page = 0; page < 20; page++) {
      const res: { markets: any[]; cursor: string | null } = await fetchSettledPage(cursor)
        .catch(() => ({ markets: [] as any[], cursor: null }));
      if (!res.markets.length) break;
      candidates.push(...res.markets);
      const closes = res.markets.map((m: any) => new Date(m.close_time).getTime())
        .filter((t: number) => Number.isFinite(t));
      if (!res.cursor || (closes.length && Math.min(...closes) <= startedMs)) break;
      cursor = res.cursor;
    }
  }
  const seen = new Set<string>();
  let missed = 0;
  for (const m of candidates) {
    const ticker = String(m?.ticker ?? "");
    if (!ticker || seen.has(ticker)) continue;
    seen.add(ticker);
    const missedWindow = marketWindowOf(m);
    if (!missedWindow) continue;
    const closeMs = missedWindow.closeMs;
    if (closeMs > now || closeMs <= startedMs) continue;
    const floor = missedWindow.floorStrike;
    const existing = await db.select({ id: schema.windows.id }).from(schema.windows)
      .where(eq(schema.windows.ticker, ticker)).limit(1);
    if (existing.length) continue;
    const openMs = missedWindow.openMs;
    const inserted = await db.insert(schema.windows).values({
      ticker, openTime: new Date(openMs), closeTime: new Date(closeMs), floorStrike: floor,
      status: "missed", trade: 0, stake: 0, late: 0,
    }).onConflictDoNothing().returning({ id: schema.windows.id });
    if (inserted.length) missed++;
  }
  return missed;
}

async function noteSchedulerTick(ctx: Ctx, tick: {
  ok: boolean; note?: string | null; ticker?: string | null; intervalMs?: number | null; error?: string | null;
}): Promise<void> {
  const state = await ensureSchedulerState(ctx);
  const db = ctx.db<typeof schema>();
  const now = new Date();
  const interval = tick.intervalMs != null && Number.isFinite(tick.intervalMs)
    ? Math.max(MIN_SCHEDULER_INTERVAL_MS, Math.floor(tick.intervalMs)) : state.intervalMs;
  await db.update(schema.schedulerState).set({
    lastTickAt: now,
    lastOkAt: tick.ok ? now : state.lastOkAt,
    lastError: tick.ok ? null : (tick.error ?? "scheduler tick failed").slice(0, 300),
    lastNote: tick.ok ? (tick.note ?? state.lastNote) : state.lastNote,
    lastWindowTicker: tick.ok ? (tick.ticker ?? null) : state.lastWindowTicker,
    intervalMs: interval,
    tickCount: state.tickCount + 1,
    updatedAt: now,
  }).where(eq(schema.schedulerState.id, 1));
}

// ---------- Quiet Zone shadow log ----------
// One row per window, written on first QUIET entry at/after minute 5 (the
// decision point; price starts near target every window, so pre-minute-5
// entries would be trivial). Never written after close — no hindsight rows.
// Market-mid UP probability at the logging instant (paired Brier
// comparator). Null when no two-sided quote — never invented.
function marketMidUp(m: any): number | null {
  const quotes = kalshiQuotesOf(m);
  if (quotes.crossed || quotes.yesBid == null || quotes.yesAsk == null) return null;
  return Math.round(((quotes.yesBid + quotes.yesAsk) / 2) * 1000) / 10;
}

async function ensureQuietLog(ctx: Ctx, snap: Snapshot, brain: Brain): Promise<void> {
  const m = snap.market;
  if (!m || !brain.quiet.active) return;
  const openMs = new Date(m.open_time).getTime();
  const closeMs = new Date(m.close_time).getTime();
  const elapsedMin = (Date.now() - openMs) / 60_000;
  if (elapsedMin < 5 || Date.now() > closeMs - 20_000) return;
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.quietZoneLog).where(eq(schema.quietZoneLog.ticker, m.ticker));
  if (existing.length) return;
  const askDir = brain.quiet.askDir;
  const would = paperDecision(brain.uncappedProbDir, askDir, undefined, brain.coverage);
  await db.insert(schema.quietZoneLog).values({
    ticker: m.ticker,
    openTime: new Date(openMs),
    closeTime: new Date(closeMs),
    floorStrike: marketWindowOf(m)?.floorStrike ?? 0,
    enteredAt: new Date(),
    enteredMinute: Math.round(elapsedMin * 10) / 10,
    direction: brain.direction,
    reasonsJson: JSON.stringify(brain.quiet.reasons),
    distUsd: brain.quiet.distUsd,
    distBps: brain.quiet.distBps,
    distSigma: brain.quiet.distSigma,
    chopPct: brain.quiet.chopPct,
    sigma1mPct: brain.quiet.sigma1mPct,
    askDir,
    edgeUncapped: brain.quiet.edgeUncapped,
    edgeCapped: brain.quiet.edgeCapped,
    uncappedProbUp: brain.uncappedProbUp,
    uncappedProbDir: brain.uncappedProbDir,
    cappedProbUp: brain.probUp,
    cappedProbDir: brain.probDir,
    cap: brain.quiet.cap,
    wouldTrade: would.trade ? 1 : 0,
    wouldStake: would.stake,
    wouldContracts: would.contracts,
    marketMidUp: marketMidUp(m),
    spot: snap.spot,
  });
}

async function gradeQuietLog(ctx: Ctx): Promise<number> {
  const db = ctx.db<typeof schema>();
  // H5: only ungraded, non-void, closed rows; bounded batch + concurrency.
  // Terminal-void rows (voidedAt) are never re-fetched.
  const rows = await db.select().from(schema.quietZoneLog)
    .where(and(isNull(schema.quietZoneLog.result), isNull(schema.quietZoneLog.voidedAt),
      lt(schema.quietZoneLog.closeTime, new Date())))
    .orderBy(asc(schema.quietZoneLog.closeTime)).limit(50);
  let graded = 0;
  await mapPool(rows, 5, async (w) => {
    const data = await getJson(
      `https://api.elections.kalshi.com/trade-api/v2/markets/${encodeURIComponent(w.ticker)}`);
    const parsed = parseSettlement(data?.market, { ticker: w.ticker, floorStrike: w.floorStrike });
    if (parsed.kind === "pending") return;
    if (parsed.kind === "void") {
      await db.update(schema.quietZoneLog)
        .set({ voidedAt: new Date(), expirationValue: parsed.expirationValue })
        .where(and(eq(schema.quietZoneLog.id, w.id), isNull(schema.quietZoneLog.result),
          isNull(schema.quietZoneLog.voidedAt)));
      return;
    }
    const correct = w.direction === parsed.result ? 1 : 0;
    const wouldPnl = w.wouldTrade && w.wouldContracts != null
      ? Math.round((correct ? w.wouldContracts - w.wouldStake : -w.wouldStake) * 100) / 100
      : null;
    const updated = await db.update(schema.quietZoneLog)
      .set({ result: parsed.result, expirationValue: parsed.expirationValue, correct, wouldPnl, gradedAt: new Date() })
      .where(and(eq(schema.quietZoneLog.id, w.id), isNull(schema.quietZoneLog.result)))
      .returning({ id: schema.quietZoneLog.id });
    if (updated.length) graded++;
  });
  return graded;
}


// Gate E2: stored ask percent (0.1 rounding), honest null when absent,
// crossed, >=100% or garbage; never derived as 100 - other side.
function storedAskPct(m: any, direction: "UP" | "DOWN", askLevels: Snapshot["askLevels"]): number | null {
  const ask = decisionAsk(m, direction, askLevels);
  if (ask == null || !Number.isFinite(ask) || ask <= 0 || ask >= 1) return null;
  return Math.round(ask * 1000) / 10;
}

async function ensureRadarLog(ctx: Ctx, snap: Snapshot, brain: Brain, radar: Radar | null): Promise<void> {
  const m = snap.market;
  if (!m || !radar) return;
  const openMs = new Date(m.open_time).getTime();
  const closeMs = new Date(m.close_time).getTime();
  const elapsedMin = (Date.now() - openMs) / 60_000;
  if (elapsedMin < 5 || Date.now() > closeMs - 20_000) return;
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.radarShadowLog).where(eq(schema.radarShadowLog.ticker, m.ticker));
  if (existing.length) return;
  await db.insert(schema.radarShadowLog).values({
    ticker: m.ticker,
    openTime: new Date(openMs), closeTime: new Date(closeMs),
    floorStrike: marketWindowOf(m)?.floorStrike ?? 0,
    loggedAt: new Date(),
    loggedMinute: Math.round(elapsedMin * 10) / 10,
    direction: brain.direction,
    quiet: brain.quiet.active ? 1 : 0,
    flipSettlePct: radar.flip.flipSettlePct,
    flipLevel: radar.flip.level,
    lensUpPct: radar.lens.upPct,
    weatherUpPct: radar.weather.upPct,
    brainUncappedProbUp: brain.uncappedProbUp,
    brainCappedProbUp: brain.probUp,
    marketMidUp: marketMidUp(m),
    marketAskUp: storedAskPct(m, "UP", snap.askLevels),
    marketAskDown: storedAskPct(m, "DOWN", snap.askLevels),
    scalpState: radar.scalp.state,
    scalpSide: radar.scalp.pick?.side ?? null,
    shadow12Agreeing: radar.shadow12.agreeing,
    shadow12Available: radar.shadow12.available,
  });
}

async function gradeRadarLog(ctx: Ctx): Promise<number> {
  const db = ctx.db<typeof schema>();
  // H5: only ungraded, non-void, closed rows; bounded batch + concurrency.
  // Terminal-void rows (voidedAt) are never re-fetched.
  const rows = await db.select().from(schema.radarShadowLog)
    .where(and(isNull(schema.radarShadowLog.result), isNull(schema.radarShadowLog.voidedAt),
      lt(schema.radarShadowLog.closeTime, new Date())))
    .orderBy(asc(schema.radarShadowLog.closeTime)).limit(50);
  let graded = 0;
  await mapPool(rows, 5, async (w) => {
    const data = await getJson(
      `https://api.elections.kalshi.com/trade-api/v2/markets/${encodeURIComponent(w.ticker)}`);
    const parsed = parseSettlement(data?.market, { ticker: w.ticker, floorStrike: w.floorStrike });
    if (parsed.kind === "pending") return;
    if (parsed.kind === "void") {
      await db.update(schema.radarShadowLog)
        .set({ voidedAt: new Date(), expirationValue: parsed.expirationValue })
        .where(and(eq(schema.radarShadowLog.id, w.id), isNull(schema.radarShadowLog.result),
          isNull(schema.radarShadowLog.voidedAt)));
      return;
    }
    const updated = await db.update(schema.radarShadowLog)
      .set({ result: parsed.result, expirationValue: parsed.expirationValue, gradedAt: new Date() })
      .where(and(eq(schema.radarShadowLog.id, w.id), isNull(schema.radarShadowLog.result)))
      .returning({ id: schema.radarShadowLog.id });
    if (updated.length) graded++;
  });
  return graded;
}

async function ensureTauLog(ctx: Ctx, snap: Snapshot, brain: Brain, radar: Radar | null): Promise<void> {
  const m = snap.market;
  if (!m || !radar) return;
  const tau = radar.lens.tauEff;
  if (["<5s excluded", "mid-window"].includes(tau.stratum)) return;
  const openMs = new Date(m.open_time).getTime();
  const closeMs = new Date(m.close_time).getTime();
  if (Date.now() > closeMs - 4_000) return;
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.tauLensLog)
    .where(eq(schema.tauLensLog.ticker, m.ticker));
  if (existing.some((r) => r.stratum === tau.stratum)) return;
  await db.insert(schema.tauLensLog).values({
    ticker: m.ticker, stratum: tau.stratum,
    openTime: new Date(openMs), closeTime: new Date(closeMs),
    floorStrike: marketWindowOf(m)?.floorStrike ?? 0,
    loggedAt: new Date(),
    secsLeft: tau.secsLeft, tauEffSec: tau.tauEffSec,
    tauUpPct: tau.upPct, lensUpPct: radar.lens.upPct,
    brainProbUp: brain.uncappedProbUp,
    kronos29ProbUp: brain.uncappedProbUp,
    marketMidUp: marketMidUp(m),
    lockedPrintsEst: tau.lockedPrintsEst,
  });
}

async function gradeTauLog(ctx: Ctx): Promise<number> {
  const db = ctx.db<typeof schema>();
  // H5: only ungraded, non-void, closed rows; bounded batch + concurrency.
  // Terminal-void rows (voidedAt) are never re-fetched.
  const rows = await db.select().from(schema.tauLensLog)
    .where(and(isNull(schema.tauLensLog.result), isNull(schema.tauLensLog.voidedAt),
      lt(schema.tauLensLog.closeTime, new Date())))
    .orderBy(asc(schema.tauLensLog.closeTime)).limit(50);
  let graded = 0;
  await mapPool(rows, 5, async (w) => {
    const data = await getJson(
      `https://api.elections.kalshi.com/trade-api/v2/markets/${encodeURIComponent(w.ticker)}`);
    const parsed = parseSettlement(data?.market, { ticker: w.ticker, floorStrike: w.floorStrike });
    if (parsed.kind === "pending") return;
    if (parsed.kind === "void") {
      await db.update(schema.tauLensLog)
        .set({ voidedAt: new Date(), expirationValue: parsed.expirationValue })
        .where(and(eq(schema.tauLensLog.id, w.id), isNull(schema.tauLensLog.result),
          isNull(schema.tauLensLog.voidedAt)));
      return;
    }
    const updated = await db.update(schema.tauLensLog)
      .set({ result: parsed.result, expirationValue: parsed.expirationValue, gradedAt: new Date() })
      .where(and(eq(schema.tauLensLog.id, w.id), isNull(schema.tauLensLog.result)))
      .returning({ id: schema.tauLensLog.id });
    if (updated.length) graded++;
  });
  return graded;
}

// ---------- Methodology A shadow log (M9/M10, weight 0) ----------
// M10 signs shadow: one minute-5 reading per window. M9 settlement shadow:
// minute-5 baseline + final-minute strata (where locked prints matter),
// mirroring the tau strata discipline. Paired comparators (brain displayed
// probUp, brain uncapped, market mid) are stored at the same instant.
// Nothing here moves the call, $5 book, or graded record; no backfill.
async function ensureMethodologyShadowLog(ctx: Ctx, snap: Snapshot, brain: Brain): Promise<void> {
  const m = snap.market;
  if (!m) return;
  const window = marketWindowOf(m);
  if (!window) return;
  const nowMs = Date.now();
  const elapsedMin = (nowMs - window.openMs) / 60_000;
  const secsLeft = (window.closeMs - nowMs) / 1000;
  if (elapsedMin < 5 || secsLeft < 4) return;
  const db = ctx.db<typeof schema>();
  const rows: Array<typeof schema.methodologyShadowLog.$inferInsert> = [];
  const base = {
    ticker: m.ticker,
    openTime: new Date(window.openMs), closeTime: new Date(window.closeMs),
    floorStrike: window.floorStrike,
    loggedAt: new Date(nowMs),
    loggedMinute: Math.round(elapsedMin * 10) / 10,
    secsLeft: Math.round(secsLeft * 10) / 10,
    brainProbUp: brain.probUp,
    brainUncappedProbUp: brain.uncappedProbUp,
    marketMidUp: marketMidUp(m),
    marketAskUp: storedAskPct(m, "UP", snap.askLevels),
    marketAskDown: storedAskPct(m, "DOWN", snap.askLevels),
  };
  if (brain.shadows.signs && elapsedMin <= 6.5) {
    rows.push({
      ...base, kind: "m10-signs", stratum: "minute-5 baseline",
      cohort: SIGN_SHADOW_VERSION,
      direction: brain.shadows.signs.direction,
      shadowProbUp: brain.shadows.signs.probUp,
      detailJson: JSON.stringify({
        weight: 0, buyersPctCorrected: brain.shadows.signs.buyersPctCorrected,
        boundary: METHODOLOGY_A_BOUNDARY_ISO,
        // Fix 3: stored at logging time so the n=100 review packet can
        // compute hypothetical after-fee P&L without estimating from mid.
        shadowAskDir: decisionAsk(m, brain.shadows.signs.direction, snap.askLevels),
        brainAskDir: decisionAsk(m, brain.direction, snap.askLevels),
      }),
    });
  }
  const settle = brain.shadows.settlement;
  if (settle && settle.stratum !== "pre-final" && settle.stratum !== "<5s excluded") {
    rows.push({
      ...base, kind: "m9-settlement", stratum: settle.stratum,
      cohort: SETTLEMENT_SHADOW_VERSION,
      direction: settle.direction,
      shadowProbUp: settle.probUp,
      detailJson: JSON.stringify({
        weight: 0, lockedSecs: settle.lockedSecs,
        lockedCoverage: settle.lockedCoverage, forecastAvg: settle.forecastAvg,
        boundary: METHODOLOGY_A_BOUNDARY_ISO,
      }),
    });
  }
  for (const row of rows) {
    await db.insert(schema.methodologyShadowLog).values(row).onConflictDoNothing();
  }
}

async function gradeMethodologyShadowLog(ctx: Ctx): Promise<number> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.methodologyShadowLog)
    .where(and(isNull(schema.methodologyShadowLog.result),
      isNull(schema.methodologyShadowLog.voidedAt),
      lt(schema.methodologyShadowLog.closeTime, new Date())))
    .orderBy(asc(schema.methodologyShadowLog.closeTime)).limit(50);
  let graded = 0;
  await mapPool(rows, 5, async (w) => {
    const data = await getJson(
      `https://api.elections.kalshi.com/trade-api/v2/markets/${encodeURIComponent(w.ticker)}`);
    const parsed = parseSettlement(data?.market, { ticker: w.ticker, floorStrike: w.floorStrike });
    if (parsed.kind === "pending") return;
    if (parsed.kind === "void") {
      await db.update(schema.methodologyShadowLog)
        .set({ voidedAt: new Date(), expirationValue: parsed.expirationValue })
        .where(and(eq(schema.methodologyShadowLog.id, w.id),
          isNull(schema.methodologyShadowLog.result),
          isNull(schema.methodologyShadowLog.voidedAt)));
      return;
    }
    const updated = await db.update(schema.methodologyShadowLog)
      .set({ result: parsed.result, expirationValue: parsed.expirationValue, gradedAt: new Date() })
      .where(and(eq(schema.methodologyShadowLog.id, w.id),
        isNull(schema.methodologyShadowLog.result)))
      .returning({ id: schema.methodologyShadowLog.id });
    if (updated.length) graded++;
  });
  return graded;
}

// ---------- M18 server Quiet counters (canonical, validated) ----------
// Observed by the server from the brain's own Quiet state on every state
// build / scheduler tick inside the window. Client localStorage counters
// are gone; the client only displays these. Invalid stored state restarts
// that ticker from zero (validated, never trusted blindly).
export type QuietCountersView = {
  ticker: string | null;
  calls: number;
  observing: number;
  lastState: "calling" | "observing" | null;
  source: string;
  cohort: string;
  label: string;
};

async function observeQuietCounters(
  ctx: Ctx, snap: Snapshot, brain: Brain | null,
): Promise<QuietCountersView> {
  const label = `Server-canonical Quiet counters (transitions observed by the server from the brain's Quiet state; not device-counted). ${QUIET_COUNTER_MISSED_FLIP_LABEL}.`;
  const m = snap.market;
  const window = m ? marketWindowOf(m) : null;
  if (!m || !window || !brain) {
    return { ticker: m?.ticker ?? null, calls: 0, observing: 0, lastState: null,
      source: "server", cohort: QUIET_COUNTER_VERSION, label };
  }
  const nowMs = Date.now();
  const db = ctx.db<typeof schema>();
  const existing = (await db.select().from(schema.quietCounterState)
    .where(eq(schema.quietCounterState.ticker, m.ticker)).limit(1)
    .catch(() => [] as (typeof schema.quietCounterState.$inferSelect)[]))[0];
  const prev = existing
    ? validateQuietCounterState({
        ticker: existing.ticker, calls: existing.calls,
        observing: existing.observing, lastState: existing.lastState,
      })
    : null;
  // Only count observations inside the window; a stale snapshot from a
  // closed window must not move this window's counters.
  const inside = nowMs >= window.openMs && nowMs < window.closeMs;
  const next = inside
    ? nextQuietCounter(prev, m.ticker, brain.quiet.active)
    : (prev ?? { ticker: m.ticker, calls: 0, observing: 0, lastState: null });
  if (inside) {
    const now = new Date(nowMs);
    await db.insert(schema.quietCounterState).values({
      ticker: m.ticker, calls: next.calls, observing: next.observing,
      lastState: next.lastState, cohort: QUIET_COUNTER_VERSION,
      firstObservedAt: existing?.firstObservedAt ?? now, lastObservedAt: now,
    }).onConflictDoUpdate({
      target: schema.quietCounterState.ticker,
      set: {
        calls: next.calls, observing: next.observing, lastState: next.lastState,
        cohort: QUIET_COUNTER_VERSION, lastObservedAt: now,
      },
    }).catch(() => undefined);
  }
  return {
    ticker: m.ticker, calls: next.calls, observing: next.observing,
    lastState: next.lastState, source: "server",
    cohort: QUIET_COUNTER_VERSION, label,
  };
}

function radarFor(snap: Snapshot, brain: Brain, graded: { direction: string | null; probDir: number | null; result: string | null; brainVersion: string | null }[]): Radar | null {
  const m = snap.market;
  if (!m) return null;
  const openMs = new Date(m.open_time).getTime();
  const closeMs = new Date(m.close_time).getTime();
  const radarQuotes = kalshiQuotesOf(m);
  return computeRadar({
    seed: String(m.ticker),
    direction: brain.direction,
    uncappedProbUp: brain.uncappedProbUp,
    uncappedProbDir: brain.uncappedProbDir,
    quietActive: brain.quiet.active,
    spot: snap.spot,
    target: marketWindowOf(m)?.floorStrike ?? 0,
    minsLeft: Math.max(0, (closeMs - Date.now()) / 60_000),
    elapsedMin: Math.max(0, (Date.now() - openMs) / 60_000),
    closes: snap.candles.map((c) => c.close),
    sigma1m: brain.sigma1m,
    buyersPct: brain.buyersPct,
    chopPct: brain.quiet.chopPct,
    factors: brain.factors,
    spots: snap.spots,
    // Crossed quotes reach the shadow radar as no quote, never averaged.
    yesAsk: radarQuotes.crossed ? null : radarQuotes.yesAsk,
    yesBid: radarQuotes.crossed ? null : radarQuotes.yesBid,
    noAsk: radarQuotes.crossed ? null : radarQuotes.noAsk,
    noBid: radarQuotes.crossed ? null : radarQuotes.noBid,
    kalshiNear: snap.kalshiNear,
    graded,
  });
}

let lastSnapshotPruneAt = 0;
async function storeSnapshot(ctx: Ctx, snap: Snapshot): Promise<BookHistory> {
  const db = ctx.db<typeof schema>();
  const recent = await db.select().from(schema.snapshots)
    .orderBy(desc(schema.snapshots.id)).limit(30);
  // M6: a days-old prior snapshot is not a decay baseline.
  const prevImb = recent[0] && Date.now() - recent[0].takenAt.getTime() <= 15 * 60_000
    ? recent[0].imbalance : null;
  const points: BookPoint[] = recent
    .filter((r) => r.askNear != null && r.bidNear != null)
    .map((r) => ({ t: r.takenAt.getTime(), spot: r.spot, askNear: r.askNear ?? 0, bidNear: r.bidNear ?? 0 }))
    .reverse();
  if (snap.book && snap.spot) {
    const bidDepth = snap.book.bids.filter(([p]) => p > snap.spot - 150).reduce((a, [, q]) => a + q, 0);
    const askDepth = snap.book.asks.filter(([p]) => p < snap.spot + 150).reduce((a, [, q]) => a + q, 0);
    const imb = bidDepth + askDepth > 0 ? (bidDepth - askDepth) / (bidDepth + askDepth) : 0;
    // Near-touch depth within $50 of spot — factor 8's snapshot-diff input.
    const askNear = snap.book.asks.filter(([p]) => p < snap.spot + 50).reduce((a, [, q]) => a + q, 0);
    const bidNear = snap.book.bids.filter(([p]) => p > snap.spot - 50).reduce((a, [, q]) => a + q, 0);
    const bestAsk = snap.book.asks[0]?.[0] ?? null;
    const bestBid = snap.book.bids[0]?.[0] ?? null;
    const lastAt = recent[0]?.takenAt.getTime() ?? 0;
    if (Date.now() - lastAt > 40_000) {
      await db.insert(schema.snapshots).values({
        spot: snap.spot, imbalance: imb, bidDepth, askDepth,
        askNear, bidNear, bestAsk, bestBid,
      });
      points.push({ t: Date.now(), spot: snap.spot, askNear, bidNear });
      // Keep ~2 days of 1-minute captures; older points serve no factor.
      // Indexed by snapshots_taken_at (0018); pruned at most hourly (M6).
      if (Date.now() - lastSnapshotPruneAt > 3600_000) {
        lastSnapshotPruneAt = Date.now();
        await db.delete(schema.snapshots)
          .where(lt(schema.snapshots.takenAt, new Date(Date.now() - 48 * 3600_000)))
          .catch(() => undefined);
      }
    } else if (!points.length || Date.now() - (points[points.length - 1]?.t ?? 0) > 15_000) {
      // Throttled insert: still hand the brain the current reading in-memory
      // so the diff span stays fresh between stored snapshots.
      points.push({ t: Date.now(), spot: snap.spot, askNear, bidNear });
    }
  }
  return { prevImbalance: prevImb, points };
}

// ---------- schemas ----------
const factorSchema = z.object({
  rank: z.number(), tier: z.string(), name: z.string(), baseWeight: z.number(),
  weight: z.number(), score: z.number().nullable(), status: z.string(), detail: z.string(),
});
const factorInputSchema = z.object({
  rank: z.number(), timestamp: z.string(),
  receivedAt: z.string().nullable(), sourceAt: z.string().nullable(),
  fingerprint: z.string(),
});
const pointInTimeSummarySchema = z.object({
  version: z.number(), lockedAt: z.string().nullable(), ok: z.boolean(),
  checked: z.number(), afterLock: z.array(z.number()), latestTimestamp: z.string().nullable(),
  latestReceivedAt: z.string().nullable(), latestSourceAt: z.string().nullable(),
});
const lockReceiptSchema = z.object({
  lockedAt: z.string(), entryAsk: z.number(), contracts: z.number(),
  fee: z.number(), cost: z.number(), brainVersion: z.string().nullable(),
  pointInTime: pointInTimeSummarySchema.nullable(),
});
function lockReceiptOf(r: Pick<WindowRowLight, "trade" | "contracts" | "fee" | "askDir" | "entryCost" | "lockedAt" | "brainVersion" | "factorInputsJson">): z.infer<typeof lockReceiptSchema> | null {
  if (r.trade !== 1 || r.contracts == null || r.fee == null || r.askDir == null
    || r.entryCost == null || r.lockedAt == null || !(r.askDir > 0)) return null;
  return {
    lockedAt: r.lockedAt.toISOString(), entryAsk: r.askDir, contracts: r.contracts,
    fee: r.fee, cost: r.entryCost, brainVersion: r.brainVersion ?? null,
    pointInTime: pointInTimeSummaryOf(r.factorInputsJson),
  };
}
const windowSchema = z.object({
  id: z.number(), ticker: z.string(), openTime: z.string(), closeTime: z.string(),
  floorStrike: z.number(), status: z.string(), direction: z.string().nullable(),
  probUp: z.number().nullable(), probDir: z.number().nullable(), flipRisk: z.number().nullable(), askDir: z.number().nullable(),
  edge: z.number().nullable(), trade: z.boolean(), stake: z.number(),
  contracts: z.number().nullable(), fee: z.number().nullable(), cost: z.number().nullable(),
  lockedAt: z.string().nullable(), entryCost: z.number().nullable(), lockReceipt: lockReceiptSchema.nullable(),
  spot: z.number().nullable(), buyersPct: z.number().nullable(), sellersPct: z.number().nullable(),
  recordMinute: z.number().nullable(), late: z.boolean(),
  fetchMs: z.number().nullable(), lockDelayMs: z.number().nullable(), graceMs: z.number().nullable(),
  result: z.string().nullable(), expirationValue: z.number().nullable(),
  gradedAt: z.string().nullable(),
  settlementResultRaw: z.string().nullable(), settlementValue: z.number().nullable(),
  settlementStatus: z.string().nullable(), settlementTs: z.string().nullable(),
  correct: z.boolean().nullable(), pnl: z.number().nullable(),
  quiet: z.boolean(), uncappedProbDir: z.number().nullable(),
  brainVersion: z.string().nullable(),
  gateVersion: z.string().nullable(), lockReceiptSource: z.string().nullable(),
  fillStatus: z.string().nullable(), fillAskDepth: z.number().nullable(), fillPlannedContracts: z.number().nullable(),
  pointInTime: pointInTimeSummarySchema.nullable(),
  pointInTimeMalformed: z.boolean(),
});
const historyRowSchema = windowSchema.extend({
  factorInputs: z.array(factorInputSchema),
});

// The live poll carries only recent rows (the current window is included).
// Full history is fetched on demand through getHistory in pages.
const RECENT_LEDGER_LIMIT = 25;
const HISTORY_MAX_LIMIT = 100;
const HISTORY_RANGE_MS = {
  "24h": 24 * 3600_000,
  "7d": 7 * 24 * 3600_000,
  "30d": 30 * 24 * 3600_000,
} as const;

type WindowRowLight = Omit<typeof schema.windows.$inferSelect, "factorsJson" | "extremeJson">;
const windowLightColumns = {
  id: schema.windows.id, ticker: schema.windows.ticker,
  openTime: schema.windows.openTime, closeTime: schema.windows.closeTime,
  floorStrike: schema.windows.floorStrike, status: schema.windows.status,
  direction: schema.windows.direction, probUp: schema.windows.probUp,
  probDir: schema.windows.probDir, flipRisk: schema.windows.flipRisk,
  askDir: schema.windows.askDir, edge: schema.windows.edge,
  trade: schema.windows.trade, stake: schema.windows.stake,
  contracts: schema.windows.contracts, fee: schema.windows.fee,
  spot: schema.windows.spot, buyersPct: schema.windows.buyersPct,
  sellersPct: schema.windows.sellersPct, recordedAt: schema.windows.recordedAt,
  lockedAt: schema.windows.lockedAt, entryCost: schema.windows.entryCost,
  recordMinute: schema.windows.recordMinute, late: schema.windows.late,
  fetchMs: schema.windows.fetchMs, lockDelayMs: schema.windows.lockDelayMs,
  graceMs: schema.windows.graceMs, gateVersion: schema.windows.gateVersion,
  lockReceiptSource: schema.windows.lockReceiptSource,
  factorInputsJson: schema.windows.factorInputsJson,
  quiet: schema.windows.quiet, uncappedProbDir: schema.windows.uncappedProbDir,
  brainVersion: schema.windows.brainVersion,
  fillStatus: schema.windows.fillStatus, fillAskDepth: schema.windows.fillAskDepth,
  fillPlannedContracts: schema.windows.fillPlannedContracts,
  result: schema.windows.result, expirationValue: schema.windows.expirationValue,
  settlementResultRaw: schema.windows.settlementResultRaw,
  settlementValue: schema.windows.settlementValue,
  settlementStatus: schema.windows.settlementStatus,
  settlementTs: schema.windows.settlementTs,
  correct: schema.windows.correct, pnl: schema.windows.pnl,
  gradedAt: schema.windows.gradedAt, createdAt: schema.windows.createdAt,
};
function ledgerRowOf(
  r: WindowRowLight,
  quietByTicker: ReadonlyMap<string, { uncappedProbDir: number | null }>,
) {
  return {
    id: r.id, ticker: r.ticker,
    openTime: r.openTime.toISOString(), closeTime: r.closeTime.toISOString(),
    floorStrike: r.floorStrike, status: r.status, direction: r.direction,
    probUp: r.probUp, probDir: r.probDir, flipRisk: r.flipRisk, askDir: r.askDir, edge: r.edge,
    trade: r.trade === 1, stake: r.stake, contracts: r.contracts, fee: r.fee,
    cost: r.entryCost ?? (r.trade === 1 && r.contracts != null && r.fee != null && r.askDir != null && r.askDir > 0 ? paperCost(r.contracts, r.askDir, r.fee) : null),
    lockedAt: r.lockedAt ? r.lockedAt.toISOString() : null,
    entryCost: r.entryCost,
    lockReceipt: lockReceiptOf(r),
    spot: r.spot,
    buyersPct: r.buyersPct, sellersPct: r.sellersPct,
    recordMinute: r.recordMinute, late: r.late === 1,
    fetchMs: r.fetchMs ?? null, lockDelayMs: r.lockDelayMs ?? null, graceMs: r.graceMs ?? null,
    result: r.result, expirationValue: r.expirationValue,
    gradedAt: r.gradedAt ? r.gradedAt.toISOString() : null,
    settlementResultRaw: r.settlementResultRaw ?? null,
    settlementValue: r.settlementValue ?? null,
    settlementStatus: r.settlementStatus ?? null,
    settlementTs: r.settlementTs ?? null,
    correct: r.correct == null ? null : r.correct === 1, pnl: r.pnl,
    // Recorded-call quiet state from the windows row (new rows); legacy rows
    // (column null) keep the quiet-log fallback for display only.
    quiet: r.quiet == null ? quietByTicker.has(r.ticker) : r.quiet === 1,
    uncappedProbDir: r.uncappedProbDir ?? quietByTicker.get(r.ticker)?.uncappedProbDir ?? null,
    brainVersion: r.brainVersion ?? null,
    gateVersion: r.gateVersion ?? null,
    lockReceiptSource: r.lockReceiptSource ?? null,
    fillStatus: r.fillStatus ?? null,
    fillAskDepth: r.fillAskDepth ?? null,
    fillPlannedContracts: r.fillPlannedContracts ?? null,
    pointInTime: pointInTimeSummaryOf(r.factorInputsJson),
    pointInTimeMalformed: isMalformedPointInTimeReceipt(r.factorInputsJson),
  };
}
const quietSchema = z.object({
  active: z.boolean(), state: z.string(), cap: z.number(),
  reasons: z.array(z.string()),
  nearTarget: z.boolean(), chop: z.boolean().nullable(),
  lowVol: z.boolean().nullable(), lowEdge: z.boolean().nullable(),
  distUsd: z.number(), distBps: z.number(), distSigma: z.number(),
  chopPct: z.number().nullable(), hmmUnderflow: z.boolean(), sigma1mPct: z.number(),
  askDir: z.number().nullable(),
  edgeUncapped: z.number().nullable(), edgeCapped: z.number().nullable(),
});
const quietLogRowSchema = z.object({
  id: z.number(), ticker: z.string(), openTime: z.string(), closeTime: z.string(),
  enteredMinute: z.number(), direction: z.string(), reasons: z.array(z.string()),
  uncappedProbDir: z.number(), cappedProbDir: z.number(), cap: z.number(),
  askDir: z.number().nullable(), edgeUncapped: z.number().nullable(),
  wouldTrade: z.boolean(), result: z.string().nullable(),
  correct: z.boolean().nullable(), wouldPnl: z.number().nullable(),
  expirationValue: z.number().nullable(), floorStrike: z.number(),
});
const radarFactorSchema = z.object({
  name: z.string(), available: z.boolean(), detail: z.string(),
  score: z.number(), contribution: z.number(),
});
const scalpSideSchema = z.object({
  side: z.string(), fairPct: z.number(), askC: z.number().nullable(), bidC: z.number().nullable(),
  spreadC: z.number().nullable(), edgeC: z.number().nullable(), targetC: z.number().nullable(),
  stopC: z.number().nullable(), breakevenMoveC: z.number().nullable(), score: z.number(),
  reasons: z.array(z.string()), blockers: z.array(z.string()),
});
const radarSchema = z.object({
  flip: z.object({
    leaderSide: z.string(), flipSide: z.string(), flipBy11Pct: z.number().nullable(),
    flipSettlePct: z.number(), level: z.string(),
    causes: z.array(radarFactorSchema), factors: z.array(radarFactorSchema),
    unavailable: z.array(z.string()), coveragePct: z.number(),
    oppositeAskC: z.number().nullable(), maxPayC: z.number(), evC: z.number().nullable(),
    valueWindow: z.string(), valueNote: z.string(),
  }),
  lens: z.object({
    approx: z.number(), approxVsCoinbaseUsd: z.number().nullable(),
    divergenceUsd: z.number().nullable(), coverage: z.string(), unavailable: z.array(z.string()),
    forecastAvg: z.number(), forecastAvgVsTargetUsd: z.number(),
    upPct: z.number(), side: z.string(), confPct: z.number(), divergencePts: z.number(),
    secsToSettlementMinute: z.number(),
    tauEff: z.object({
      upPct: z.number(), side: z.string(), confPct: z.number(),
      secsLeft: z.number(), tauEffSec: z.number(), sdPct: z.number(), legacySdPct: z.number(),
      stratum: z.string(), lockedPrintsEst: z.number().nullable(),
      lockedWeightPct: z.number().nullable(), divergencePts: z.number(), note: z.string(),
    }),
    finalMinute: z.object({
      secsLeft: z.number(), printsLockedEst: z.number(), printsRemaining: z.number(),
      lockedAvgEst: z.number(), requiredRemainingAvg: z.number(), requiredMoveUsd: z.number(),
      flipPct: z.number(), flipSide: z.string(), leaderSide: z.string(), note: z.string(),
    }).nullable(),
  }),
  weather: z.object({
    paths: z.number(), upPct: z.number(), side: z.string(), confPct: z.number(), divergencePts: z.number(),
    scenarios: z.array(z.object({ name: z.string(), weightPct: z.number(), paths: z.number(), upPct: z.number(), medianAvg: z.number(), note: z.string() })),
    cone: z.object({ p10: z.number(), p25: z.number(), p50: z.number(), p75: z.number(), p90: z.number(), width80Usd: z.number(), spreadLabel: z.string(), confCapPct: z.number() }),
    nowcast: z.object({ vel1PctMin: z.number().nullable(), vel3PctMin: z.number().nullable(), vel5PctMin: z.number().nullable(), accelPctMin: z.number().nullable(), crossEtaMin: z.number().nullable(), note: z.string() }),
    assimilation: z.object({ price: z.number(), vsTargetUsd: z.number(), spreadUsd: z.number().nullable(), qualityPct: z.number(), note: z.string() }),
    analog: z.object({ upPct: z.number().nullable(), n: z.number(), note: z.string() }),
    bias: z.object({ bucket: z.string(), n: z.number(), appliedBiasPts: z.number(), correctedUpPct: z.number(), note: z.string() }),
    regime: z.object({ label: z.string(), drivers: z.array(z.string()) }),
    warning: z.object({ level: z.string(), flipPct: z.number(), note: z.string() }),
    value: z.object({ askC: z.number().nullable(), maxPayC: z.number(), evC: z.number().nullable(), note: z.string() }),
  }),
  scalp: z.object({
    state: z.string(), pick: scalpSideSchema.nullable(), sides: z.array(scalpSideSchema),
    windowBlockers: z.array(z.string()), timeStopNote: z.string(), note: z.string(),
    plan: z.object({ side: z.string(), entryAskC: z.number(), targetC: z.number(), stopC: z.number(), stakeUsd: z.number(), contracts: z.number(), profitAtTargetUsd: z.number(), lossAtStopUsd: z.number(), rewardRisk: z.number().nullable() }).nullable(),
  }),
  shadow12: z.object({
    rows: z.array(z.object({ name: z.string(), source: z.string(), score: z.number().nullable(), status: z.string(), agrees: z.boolean().nullable() })),
    available: z.number(), agreeing: z.number(), disagreeing: z.number(), verdict: z.string(),
  }),
});
const pushPrefsSchema = z.object({
  minute5: z.boolean(), flip: z.boolean(), quiet: z.boolean(),
  tradeSettled: z.boolean().default(true),
  feedHealth: z.boolean().default(true),
});
const pushDeliverySchema = z.object({
  at: z.string(), ok: z.boolean(), status: z.number(), error: z.string().nullable(), kind: z.string().nullable(),
});
const pushStatusSchema = z.object({
  prefs: pushPrefsSchema,
  snoozeUntil: z.string().nullable(),
  mutedTicker: z.string().nullable(),
  lastDelivery: pushDeliverySchema.nullable(),
});
const feedHealthRowSchema = z.object({
  key: z.string(), name: z.string(), critical: z.boolean(),
  lastOkAt: z.string().nullable(), failingSince: z.string().nullable(),
  lastErrorAt: z.string().nullable(), lastError: z.string().nullable(),
  lastZeroReason: z.string().nullable(), consecutiveFailures: z.number(),
  checks: z.number(), failures: z.number(), errorRatePct: z.number().nullable(),
  stale: z.boolean(), staleForSec: z.number().nullable(),
});
const recordStratumSchema = z.object({
  label: z.string(), recorded: z.number(),
  right: z.number(), wrong: z.number(), pending: z.number(), void: z.number(),
  trades: z.number(), tradeWins: z.number(), tradeLosses: z.number(),
  pnl: z.number(), brier: z.number().nullable(), brierN: z.number(),
});
const stateResponse = z.object({
  ok: z.boolean(),
  error: z.string().nullable(),
  // H13: record/grade/shadow/feed failures are surfaced, never swallowed.
  recordNote: z.string(),
  operationalErrors: z.array(z.string()),
  fetchedAt: z.string(),
  window: z.object({
    ticker: z.string(), openTime: z.string(), closeTime: z.string(),
    floorStrike: z.number(), yesAsk: z.number().nullable(), noAsk: z.number().nullable(),
    yesBid: z.number().nullable(), noBid: z.number().nullable(),
  }).nullable(),
  spot: z.number().nullable(),
  spots: z.array(z.object({ name: z.string(), price: z.number(), ageSec: z.number().nullable() })),
  // Display-only 1m closes (already fetched for the brain) for chart overlays.
  // Never fed back into factors, probabilities, calls, or the record.
  chart: z.array(z.object({ t: z.string(), close: z.number() })),
  brain: z.object({
    direction: z.string(), probUp: z.number(), probDir: z.number(), flipRisk: z.number(),
    buyersPct: z.number().nullable(), sellersPct: z.number().nullable(),
    availableCount: z.number(), staleWarning: z.string().nullable(),
    uncappedProbUp: z.number(), uncappedProbDir: z.number(), uncappedFlipRisk: z.number(),
    version: z.string(), versionLabel: z.string(),
    quiet: quietSchema,
    wait: z.object({
      active: z.boolean(), plainReason: z.string().nullable(),
      shadowWouldCall: z.object({
        direction: z.string(), probDir: z.number(), weight: z.literal(0), label: z.string(),
      }),
    }),
    shadows: z.object({
      settlement: z.object({
        version: z.string(), weight: z.literal(0), probUp: z.number(),
        direction: z.string(), stratum: z.string(), lockedSecs: z.number(),
        lockedCoverage: z.number().nullable(), forecastAvg: z.number(),
        detail: z.string(),
      }).nullable(),
      signs: z.object({
        version: z.string(), weight: z.literal(0), probUp: z.number(),
        direction: z.string(), buyersPctCorrected: z.number().nullable(),
        detail: z.string(),
      }).nullable(),
    }),
    coverage: z.object({
      ok: z.boolean(), state: z.enum(["OK", "WAIT"]), reasons: z.array(z.string()),
      availableCount: z.number(), availableWeightPct: z.number(),
      freshSpots: z.number(), candleCount: z.number(), sigmaKnown: z.boolean(),
      gateVersion: z.string(),
    }),
    factors: z.array(factorSchema),
  }).nullable(),
  decision: z.object({
    trade: z.boolean(), edge: z.number().nullable(), netEdge: z.number().nullable(),
    stake: z.number(), reason: z.string(), gateVersion: z.string(),
    askDir: z.number().nullable(), contracts: z.number().nullable(), fee: z.number().nullable(), cost: z.number().nullable(),
  }).nullable(),
  // H21 (server side): explicit snapshot staleness so clients never render
  // an old snapshot as a live call.
  stale: z.object({
    snapshotAgeSec: z.number(), isStale: z.boolean(),
    fetchStartedAt: z.string(), completedAt: z.string(),
  }),
  recorded: z.object({
    direction: z.string().nullable(), probDir: z.number().nullable(),
    recordMinute: z.number().nullable(), late: z.boolean(), trade: z.boolean(),
    brainVersion: z.string().nullable(),
  }).nullable(),
  scheduler: z.object({
    firstStartedAt: z.string().nullable(), lastTickAt: z.string().nullable(), lastOkAt: z.string().nullable(),
    lastError: z.string().nullable(), lastNote: z.string().nullable(), intervalMs: z.number(),
    heartbeatAgeSec: z.number().nullable(), stale: z.boolean(),
    missedCount: z.number(), lastMissed: z.object({ ticker: z.string(), closeTime: z.string() }).nullable(),
    lateCount: z.number(), lastLate: z.object({ ticker: z.string(), closeTime: z.string(), recordMinute: z.number().nullable() }).nullable(),
    warning: z.string().nullable(),
  }),
  // C2: headline record is on-time minute-5 only; `late` is the separate
  // labeled stratum. Top-level fields mirror `onTime` for compatibility.
  record: z.object({
    right: z.number(), wrong: z.number(), pending: z.number(), void: z.number(),
    trades: z.number(), tradeWins: z.number(), tradeLosses: z.number(),
    pnl: z.number(), brier: z.number().nullable(), brierN: z.number(),
    brierLabel: z.string(), aggregateScope: z.string(),
    scope: z.string(),
    onTime: recordStratumSchema,
    late: recordStratumSchema,
    // Fixes 1+6: era and book strata, separate, never pooled. Both eras
    // are always present in the structure (recorded=0 when this standalone
    // database has no rows of that era yet).
    eras: z.object({
      methodologyA: recordStratumSchema.extend({ era: z.string(), present: z.boolean() }),
      priorKronos29: recordStratumSchema.extend({ era: z.string(), present: z.boolean() }),
      otherLegacy: recordStratumSchema.extend({ era: z.string(), present: z.boolean() }),
    }),
    books: z.object({
      integer: z.object({ label: z.string(), present: z.boolean(), trades: z.number(), tradeWins: z.number(), tradeLosses: z.number(), pnl: z.number() }),
      fractionalLegacy: z.object({ label: z.string(), present: z.boolean(), trades: z.number(), tradeWins: z.number(), tradeLosses: z.number(), pnl: z.number() }),
    }),
  }),
  feedHealth: z.object({
    staleAfterMinutes: z.number(), staleCount: z.number(), rows: z.array(feedHealthRowSchema),
  }),
  evidence: z.object({
    calibration: z.array(z.object({
      label: z.string(), lowPct: z.number(), highPct: z.number(), n: z.number(),
      predictedPct: z.number().nullable(), actualPct: z.number().nullable(),
      ciLowPct: z.number().nullable(), ciHighPct: z.number().nullable(), enoughData: z.boolean(),
    })),
    headToHead: z.object({
      n: z.number(), brainBrier: z.number().nullable(), marketBrier: z.number().nullable(),
      brainMinusMarket: z.number().nullable(),
      checkpoint: z.enum(["not enough data", "interim", "primary"]),
    }),
    edgeConfidence: z.object({
      n: z.number(), kronosAccuracyPct: z.number().nullable(),
      minSample: z.number(), powerPct: z.number(),
      baselines: z.array(z.object({
        key: z.enum(["market", "always_up", "coin_flip", "momentum"]),
        name: z.string(), description: z.string(), n: z.number(),
        accuracyPct: z.number().nullable(), gapPct: z.number().nullable(),
        ciLowPct: z.number().nullable(), ciHighPct: z.number().nullable(),
        requiredN: z.number().nullable(),
        verdict: z.enum(["ahead", "behind", "not clear yet", "low n"]),
      })),
      note: z.string(),
    }),
    factors: z.array(z.object({
      rank: z.number(), name: z.string(), baseWeight: z.number().nullable(),
      gradedN: z.number(), availableN: z.number(), availabilityPct: z.number().nullable(),
      avgWeightPct: z.number().nullable(), decidedN: z.number(), hits: z.number(),
      hitRatePct: z.number().nullable(), brier: z.number().nullable(),
      highWeightN: z.number(), highWeightHitRatePct: z.number().nullable(), highWeightBrier: z.number().nullable(),
    })),
    totalGraded: z.number(), excludedRetired: z.number(), lateExcluded: z.number(),
    calibrationMinSample: z.number(), highWeightPct: z.number(), note: z.string(),
  }),
  // Recent rows only (newest first, current window included). Full history:
  // getHistory, paged with totals and the audit summary over all rows.
  ledger: z.array(windowSchema),
  ledgerTotal: z.number(),
  quietCounters: z.object({
    ticker: z.string().nullable(), calls: z.number(), observing: z.number(),
    lastState: z.enum(["calling", "observing"]).nullable(),
    source: z.string(), cohort: z.string(), label: z.string(),
  }),
  methodology: z.object({
    era: z.string(), boundary: z.string(), aggregateScope: z.string(),
    pairedBrierLabel: z.string(),
    // Fix 3: M10 fast-track review packet; flag flips at paired n=100.
    m10Review: z.object({
      kind: z.string(), cohort: z.string(), weight: z.literal(0),
      reviewAtN: z.number(), logged: z.number(), graded: z.number(),
      pairedN: z.number(), remainingToReview: z.number(),
      reviewDue: z.boolean(), flag: z.enum(["review-due", "not-due"]),
      brierShadow: z.number().nullable(), brierBrain: z.number().nullable(),
      brierMarket: z.number().nullable(),
      deltaShadowMinusBrain: z.number().nullable(),
      deltaShadowMinusMarket: z.number().nullable(),
      afterFee: z.object({
        n: z.number(), trades: z.number(), wins: z.number(), losses: z.number(),
        pnl: z.number(), label: z.string(),
      }),
      autoPromote: z.literal(false), note: z.string(),
    }),
    shadows: z.array(z.object({
      kind: z.string(), cohort: z.string(), stratum: z.string(),
      logged: z.number(), graded: z.number(),
      brierShadow: z.number().nullable(), brierBrain: z.number().nullable(),
      brierMarket: z.number().nullable(), brierN: z.number(),
      note: z.string(),
    })),
  }),
  quietLog: z.object({
    aggregateScope: z.string(),
    entered: z.number(), graded: z.number(), pending: z.number(),
    right: z.number(), wrong: z.number(),
    brierUncapped: z.number().nullable(), brierCapped: z.number().nullable(),
    brierMarket: z.number().nullable(), brierN: z.number(),
    wouldTrades: z.number(), wouldPnl: z.number(),
    // C2: headline Quiet stats above are on-time entries only
    // (enteredMinute <= 6.5); late entries are this separate stratum.
    late: z.object({
      label: z.string(), entered: z.number(), graded: z.number(),
      right: z.number(), wrong: z.number(),
      brierUncapped: z.number().nullable(), brierCapped: z.number().nullable(),
      brierN: z.number(), wouldTrades: z.number(), wouldPnl: z.number(),
    }),
    rows: z.array(quietLogRowSchema),
  }),
  radar: radarSchema.nullable(),
  radarLog: z.object({
    aggregateScope: z.string(),
    logged: z.number(), graded: z.number(), pending: z.number(),
    brierFlip: z.number().nullable(), brierFlipN: z.number(),
    brierLens: z.number().nullable(), brierWeather: z.number().nullable(),
    brierBrain: z.number().nullable(), brierMarket: z.number().nullable(), brierN: z.number(),
    lateLogged: z.number(), scalpOpen: z.number(), scalpOpenRight: z.number(),
    tau: z.object({
      logged: z.number(), graded: z.number(),
      strata: z.array(z.object({
        stratum: z.string(), n: z.number(), graded: z.number(),
        brierTau: z.number().nullable(), brierLens: z.number().nullable(),
        brierBrain: z.number().nullable(), brierMarket: z.number().nullable(),
        deltaTauMinusLens: z.number().nullable(),
      })),
      note: z.string(),
    }),
  }),
});

const auditFailureSchema = z.object({
  ticker: z.string(), group: z.enum(["card", "lock", "inputs", "settlement"]), message: z.string(),
});
const historyRequest = z.object({
  limit: z.number().int().min(1).max(HISTORY_MAX_LIMIT).default(25),
  // M15: cursor + snapshot pagination. offset is a legacy first-page
  // fallback only; clients page with nextCursor inside snapshotMaxId so
  // windows recorded mid-export never duplicate/skip rows.
  offset: z.number().int().min(0).default(0),
  cursor: z.string().max(200).nullable().optional(),
  snapshotMaxId: z.number().int().min(0).nullable().optional(),
  status: z.enum(["all", "graded", "pending", "missed", "void"]).default("all"),
  result: z.enum(["all", "UP", "DOWN"]).default("all"),
  trade: z.enum(["all", "trade", "none"]).default("all"),
  flag: z.enum(["all", "quiet", "late", "over-grace"]).default("all"),
  range: z.enum(["all", "24h", "7d", "30d"]).default("all"),
  search: z.string().max(100).default(""),
});
const timingSummarySchema = z.object({
  timed: z.number(), withinGrace: z.number(), overGrace: z.number(),
  fetchAvgMs: z.number().nullable(), fetchMaxMs: z.number().nullable(),
  lockDelayAvgMs: z.number().nullable(), lockDelayMaxMs: z.number().nullable(),
  maxOverGraceMs: z.number().nullable(),
});
const historyResponse = z.object({
  rows: z.array(historyRowSchema),
  total: z.number(), filteredTotal: z.number(), hasMore: z.boolean(),
  nextCursor: z.string().nullable(), snapshotMaxId: z.number(),
  summary: z.object({
    total: z.number(), checked: z.number(), matched: z.number(), unknown: z.number(), mismatches: z.number(), allMatch: z.boolean(),
    cardMismatches: z.number(), lockMismatches: z.number(), inputMismatches: z.number(), settlementMismatches: z.number(),
    proofCaptured: z.number(), proofPartial: z.number(), proofLegacy: z.number(), pending: z.number(), graded: z.number(), missed: z.number(), void: z.number(),
    failed: z.array(auditFailureSchema),
  }),
  timing: timingSummarySchema,
  filtered: z.object({ right: z.number(), wrong: z.number(), trades: z.number(), pnl: z.number(), overGrace: z.number() }),
});

type HistoryArgs = z.infer<typeof historyRequest>;

async function buildHistory(ctx: Ctx, args: HistoryArgs): Promise<z.infer<typeof historyResponse>> {
  const db = ctx.db<typeof schema>();
  // H4: light columns only — factors_json blobs never enter list scans.
  const rows = await db.select(windowLightColumns).from(schema.windows)
    .orderBy(desc(schema.windows.closeTime));
  const quietRows = await db.select({
    ticker: schema.quietZoneLog.ticker, uncappedProbDir: schema.quietZoneLog.uncappedProbDir,
  }).from(schema.quietZoneLog).catch(() => []);
  const quietByTicker = new Map(quietRows.map((q) => [q.ticker, q]));
  const allRows = rows.map((r) => ({
    ...ledgerRowOf(r, quietByTicker),
    factorInputs: factorInputsOf(r.factorInputsJson),
  }));
  // M15 snapshot: the first page pins snapshotMaxId; later pages pass it
  // back and every total/summary/page below is computed inside that
  // snapshot, so a window recorded mid-export cannot shift the export.
  const snapshotMaxId = args.snapshotMaxId ?? allRows.reduce((mx, r) => Math.max(mx, r.id), 0);
  const snapshotRows = allRows.filter((r) => r.id <= snapshotMaxId);
  const cutoff = args.range === "all" ? null : Date.now() - HISTORY_RANGE_MS[args.range];
  const search = args.search.trim().toLowerCase();
  const filteredRows = snapshotRows.filter((r) => {
    if (args.status !== "all" && r.status !== args.status) return false;
    if (args.result !== "all" && r.result !== args.result) return false;
    if (args.trade === "trade" && !r.trade) return false;
    if (args.trade === "none" && r.trade) return false;
    if (args.flag === "quiet" && !r.quiet) return false;
    if (args.flag === "late" && !r.late) return false;
    if (args.flag === "over-grace" && !isOverGrace(r)) return false;
    if (cutoff != null && new Date(r.closeTime).getTime() < cutoff) return false;
    if (search && !r.ticker.toLowerCase().includes(search)) return false;
    return true;
  });
  let right = 0, wrong = 0, trades = 0, pnlTotal = 0, overGrace = 0;
  for (const r of filteredRows) {
    if (isOverGrace(r)) overGrace++;
    if (r.status !== "graded") continue;
    if (r.correct === true) right++;
    else if (r.correct === false) wrong++;
    if (r.trade) trades++;
    pnlTotal += r.pnl ?? 0;
  }
  const { page, hasMore, nextCursor } = pageHistoryRows(filteredRows, {
    limit: args.limit, cursor: args.cursor ?? null, snapshotMaxId, offset: args.offset,
  });
  return {
    rows: page,
    total: snapshotRows.length,
    filteredTotal: filteredRows.length,
    hasMore,
    nextCursor,
    snapshotMaxId,
    summary: summarizeAudit(snapshotRows),
    timing: summarizeTiming(filteredRows),
    filtered: { right, wrong, trades, pnl: Math.round(pnlTotal * 100) / 100, overGrace },
  };
}

// H4: evidence aggregates (calibration/factor scoreboard JSON-parse every
// graded row) are cached behind a fingerprint of the graded set; the
// factors_json query runs only when a new grade lands.
let evidenceCache: { fingerprint: string; value: ReturnType<typeof buildEvidence> } | null = null;
async function cachedEvidence(
  ctx: Ctx,
  rows: WindowRowLight[],
  radarRows: Array<{ ticker: string; result: string | null; loggedMinute: number; brainUncappedProbUp: number | null; brainCappedProbUp?: number | null; marketMidUp: number | null }>,
): Promise<ReturnType<typeof buildEvidence>> {
  const graded = rows.filter((r) => r.status === "graded");
  const radarGraded = radarRows.filter((r) => r.result);
  const fingerprint = [
    graded.length, graded[0]?.id ?? 0, graded[graded.length - 1]?.id ?? 0,
    graded.reduce((a, r) => a + (r.correct ?? 0) * 3 + (r.probDir ?? 0), 0).toFixed(1),
    radarGraded.length, radarRows[0]?.ticker ?? "", rows[0]?.ticker ?? "",
  ].join("|");
  if (evidenceCache?.fingerprint === fingerprint) return evidenceCache.value;
  const db = ctx.db<typeof schema>();
  const evidenceRows = await db.select({
    ticker: schema.windows.ticker, status: schema.windows.status,
    direction: schema.windows.direction, probDir: schema.windows.probDir,
    correct: schema.windows.correct, result: schema.windows.result,
    factorsJson: schema.windows.factorsJson, brainVersion: schema.windows.brainVersion,
    spot: schema.windows.spot, floorStrike: schema.windows.floorStrike,
    recordMinute: schema.windows.recordMinute, late: schema.windows.late,
  }).from(schema.windows).where(eq(schema.windows.status, "graded"))
    .catch(() => [] as never[]);
  const value = buildEvidence(evidenceRows, radarRows);
  evidenceCache = { fingerprint, value };
  return value;
}

const buildStateFlights = new WeakMap<object, Promise<z.infer<typeof stateResponse>>>();
async function buildState(ctx: Ctx): Promise<z.infer<typeof stateResponse>> {
  // H3: concurrent polls join one buildState (one fetch/record/grade pass).
  return singleFlight(buildStateFlights, ctx.db<typeof schema>(), () => buildStateInner(ctx));
}
async function buildStateInner(ctx: Ctx): Promise<z.infer<typeof stateResponse>> {
  const db = ctx.db<typeof schema>();
  const fetchStartedAt = Date.now();
  const [snap, slow] = await Promise.all([
    fetchSnapshot(),
    fetchSlow().catch(() => null),
  ]);
  const fetchMs = Math.max(0, Date.now() - fetchStartedAt);
  // H13: operational failures are collected and surfaced in state
  // (recordNote/operationalErrors/error), never silently swallowed.
  const operationalErrors: string[] = [];
  const op = async <T,>(label: string, run: () => Promise<T>, fallback: T): Promise<T> => {
    try { return await run(); } catch (e) {
      const msg = `${label}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 240);
      operationalErrors.push(msg);
      console.error(`[kronos] ${msg}`);
      return fallback;
    }
  };
  const hist = await op("storeSnapshot", () => storeSnapshot(ctx, snap),
    { prevImbalance: null, points: [] as BookPoint[] });
  const brain29 = computeBrain(snap, hist, slow);
  await op("gradePending", () => gradePending(ctx), { graded: 0, voided: 0 });
  await op("gradeQuietLog", () => gradeQuietLog(ctx), 0);
  const brain = brain29;
  // Radar flip calibration needs graded direction/prob/result only —
  // light columns, no factors_json (H4).
  const gradedLight = brain ? await db.select({
    direction: schema.windows.direction, probDir: schema.windows.probDir,
    result: schema.windows.result, brainVersion: schema.windows.brainVersion,
  }).from(schema.windows).where(eq(schema.windows.status, "graded"))
    .catch(() => [] as Array<{ direction: string | null; probDir: number | null; result: string | null; brainVersion: string | null }>)
    : [];
  const radar = brain ? radarFor(snap, brain, gradedLight) : null;
  await op("markMissedWindows", () => markMissedWindows(ctx, snap), 0);
  const recordNote = brain
    ? await op("maybeRecord", () => maybeRecord(ctx, snap, brain, fetchMs), "record-error")
    : "no-brain";
  if (brain) await op("ensureQuietLog", () => ensureQuietLog(ctx, snap, brain), undefined);
  if (brain && radar) await op("ensureRadarLog", () => ensureRadarLog(ctx, snap, brain, radar), undefined);
  if (brain && radar) await op("ensureTauLog", () => ensureTauLog(ctx, snap, brain, radar), undefined);
  if (brain) await op("ensureMethodologyShadowLog", () => ensureMethodologyShadowLog(ctx, snap, brain), undefined);
  const quietCounters = await op("observeQuietCounters",
    () => observeQuietCounters(ctx, snap, brain),
    { ticker: snap.market?.ticker ?? null, calls: 0, observing: 0, lastState: null,
      source: "server", cohort: QUIET_COUNTER_VERSION,
      label: `Server-canonical Quiet counters (unavailable this poll — labeled, never invented). ${QUIET_COUNTER_MISSED_FLIP_LABEL}.` } as QuietCountersView);
  if (brain) await op("dispatchWindowAlerts",
    () => dispatchWindowAlerts(ctx, snap, brain, radar, recordNote === "recorded-minute-5" || recordNote === "recorded-late"),
    undefined);
  await op("gradeRadarLog", () => gradeRadarLog(ctx), 0);
  await op("gradeTauLog", () => gradeTauLog(ctx), 0);
  await op("gradeMethodologyShadowLog", () => gradeMethodologyShadowLog(ctx), 0);
  await op("syncFeedHealth", () => syncFeedHealth(ctx, snap, slow), undefined);
  // Single light-column read after record/grade (H4): cumulative stats
  // must not roll off, but factors_json blobs never enter the poll scan.
  const rows = await db.select(windowLightColumns).from(schema.windows)
    .orderBy(desc(schema.windows.closeTime));
  // M5: lifetime aggregates, NO rolling cap (the old 2000/2000/4000 limits
  // silently truncated counts/Brier/would-P&L after ~21 days). Light
  // columns only; display slices are labeled "latest N" in the client.
  const quietRows = await db.select({
    id: schema.quietZoneLog.id, ticker: schema.quietZoneLog.ticker,
    openTime: schema.quietZoneLog.openTime, closeTime: schema.quietZoneLog.closeTime,
    enteredMinute: schema.quietZoneLog.enteredMinute,
    direction: schema.quietZoneLog.direction, reasonsJson: schema.quietZoneLog.reasonsJson,
    uncappedProbUp: schema.quietZoneLog.uncappedProbUp,
    cappedProbUp: schema.quietZoneLog.cappedProbUp,
    uncappedProbDir: schema.quietZoneLog.uncappedProbDir,
    cappedProbDir: schema.quietZoneLog.cappedProbDir, cap: schema.quietZoneLog.cap,
    askDir: schema.quietZoneLog.askDir, edgeUncapped: schema.quietZoneLog.edgeUncapped,
    wouldTrade: schema.quietZoneLog.wouldTrade, marketMidUp: schema.quietZoneLog.marketMidUp,
    result: schema.quietZoneLog.result, voidedAt: schema.quietZoneLog.voidedAt,
    expirationValue: schema.quietZoneLog.expirationValue,
    correct: schema.quietZoneLog.correct, wouldPnl: schema.quietZoneLog.wouldPnl,
    floorStrike: schema.quietZoneLog.floorStrike,
  }).from(schema.quietZoneLog)
    .orderBy(desc(schema.quietZoneLog.closeTime))
    .catch(() => [] as never[]);
  const quietByTicker = new Map(quietRows.map((q) => [q.ticker, q]));
  // C2: headline Quiet stats are on-time entries only; late entries are a
  // separate labeled stratum (preserved, excluded from headline Brier).
  const qOnTime = quietRows.filter((q) => isOnTimeCall({ enteredMinute: q.enteredMinute }));
  const qLate = quietRows.filter((q) => !isOnTimeCall({ enteredMinute: q.enteredMinute }));
  const qGraded = qOnTime.filter((q) => q.result);
  const qLateGraded = qLate.filter((q) => q.result);
  const qPaired = qGraded.filter((q) => q.marketMidUp != null);
  const qBrierOf = (rowsQ: typeof quietRows, pick: (q: (typeof quietRows)[number]) => number) => rowsQ.length
    ? Math.round((rowsQ.reduce((a, q) => a + (pick(q) / 100 - (q.result === "UP" ? 1 : 0)) ** 2, 0) / rowsQ.length) * 1000) / 1000
    : null;
  const qBrier = (pick: (q: (typeof quietRows)[number]) => number) => qBrierOf(qPaired, pick);
  const radarRows = await db.select({
    ticker: schema.radarShadowLog.ticker, closeTime: schema.radarShadowLog.closeTime,
    loggedMinute: schema.radarShadowLog.loggedMinute,
    direction: schema.radarShadowLog.direction,
    flipSettlePct: schema.radarShadowLog.flipSettlePct,
    lensUpPct: schema.radarShadowLog.lensUpPct,
    weatherUpPct: schema.radarShadowLog.weatherUpPct,
    brainUncappedProbUp: schema.radarShadowLog.brainUncappedProbUp,
    brainCappedProbUp: schema.radarShadowLog.brainCappedProbUp,
    marketMidUp: schema.radarShadowLog.marketMidUp,
    scalpState: schema.radarShadowLog.scalpState,
    scalpSide: schema.radarShadowLog.scalpSide,
    result: schema.radarShadowLog.result, voidedAt: schema.radarShadowLog.voidedAt,
  }).from(schema.radarShadowLog)
    .orderBy(desc(schema.radarShadowLog.closeTime))
    .catch(() => [] as never[]);
  const rGraded = radarRows.filter((r) => r.result);
  // Paired primary Brier: minute-5 readings only (loggedMinute <= 6.5, the
  // same late threshold as the call record) with same-instant brain +
  // market comparators, identical windows for every series. Late or
  // pre-comparator rows stay logged/graded, excluded from paired Brier.
  // M5 one Brier: paired brain comparator is the displayed (capped) probUp,
  // same definition as headline; uncapped stays a labeled shadow series.
  const rPaired = rGraded.filter((r) => r.loggedMinute <= 6.5 && r.brainCappedProbUp != null && r.marketMidUp != null);
  // Radar rows have no epoch tag; match by ticker to windows. Extreme-era rows
  // used a blended call direction, so flip Brier cannot convert them safely.
  const extremeTickers = new Set(rows.filter((r) => r.brainVersion === "extreme-v2").map((r) => r.ticker));
  const rBrier = (pick: (r: (typeof radarRows)[number]) => number | null) => {
    const usable = rPaired.filter((r) => pick(r) != null);
    return usable.length
      ? Math.round((usable.reduce((a, r) => a + ((pick(r) ?? 50) / 100 - (r.result === "UP" ? 1 : 0)) ** 2, 0) / usable.length) * 1000) / 1000
      : null;
  };
  // Tau_eff paired Brier by stratum: identical graded windows with
  // tau + live lens + brain + market all stored same-instant.
  // Strata from one window are correlated — n is windows per stratum.
  const tauRows = await db.select({
    stratum: schema.tauLensLog.stratum, result: schema.tauLensLog.result,
    tauUpPct: schema.tauLensLog.tauUpPct, lensUpPct: schema.tauLensLog.lensUpPct,
    brainProbUp: schema.tauLensLog.brainProbUp, marketMidUp: schema.tauLensLog.marketMidUp,
  }).from(schema.tauLensLog)
    .orderBy(desc(schema.tauLensLog.closeTime))
    .catch(() => [] as never[]);
  // M9/M10 shadow aggregates (lifetime, paired on identical windows).
  const methodologyRows = await db.select({
    kind: schema.methodologyShadowLog.kind, cohort: schema.methodologyShadowLog.cohort,
    stratum: schema.methodologyShadowLog.stratum, result: schema.methodologyShadowLog.result,
    direction: schema.methodologyShadowLog.direction,
    shadowProbUp: schema.methodologyShadowLog.shadowProbUp,
    brainProbUp: schema.methodologyShadowLog.brainProbUp,
    marketMidUp: schema.methodologyShadowLog.marketMidUp,
    detailJson: schema.methodologyShadowLog.detailJson,
  }).from(schema.methodologyShadowLog)
    .orderBy(desc(schema.methodologyShadowLog.closeTime))
    .catch(() => [] as never[]);
  const methodologyShadows = (() => {
    const keys = new Map<string, typeof methodologyRows>();
    for (const r of methodologyRows) {
      const key = `${r.kind}|${r.stratum}`;
      keys.set(key, [...(keys.get(key) ?? []), r]);
    }
    // Always surface both cohorts even before the first graded row.
    for (const [kind, stratum] of [["m10-signs", "minute-5 baseline"], ["m9-settlement", "minute-5 baseline"]] as const) {
      if (!keys.has(`${kind}|${stratum}`)) keys.set(`${kind}|${stratum}`, []);
    }
    return [...keys.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, rowsForKey]) => {
      const [kind, stratum] = key.split("|") as [string, string];
      const graded = rowsForKey.filter((r) => r.result === "UP" || r.result === "DOWN");
      const paired = graded.filter((r) => r.brainProbUp != null && r.marketMidUp != null);
      const shadow = brierOf(paired.map((r) => ({ probUp: r.shadowProbUp, result: r.result })));
      const brainB = brierOf(paired.map((r) => ({ probUp: r.brainProbUp, result: r.result })));
      const marketB = brierOf(paired.map((r) => ({ probUp: r.marketMidUp, result: r.result })));
      return {
        kind,
        cohort: rowsForKey[0]?.cohort
          ?? (kind === "m9-settlement" ? SETTLEMENT_SHADOW_VERSION : SIGN_SHADOW_VERSION),
        stratum,
        logged: rowsForKey.length,
        graded: graded.length,
        brierShadow: shadow.brier, brierBrain: brainB.brier,
        brierMarket: marketB.brier, brierN: paired.length,
        note: kind === "m9-settlement"
          ? "M9 settlement-shaped shadow, weight 0. Paired Brier on identical windows vs displayed brain + market mid; checkpoints 100 interim / 200 primary per stratum, no verdict before."
          : "M10 corrected-signs bundled shadow, weight 0. Paired Brier on identical windows vs displayed brain + market mid; fast-track review packet flags automatically at paired n=100 (review, not promotion), primary checkpoint 200, no verdict before. Bundled corrections are not individually attributable.",
      };
    });
  })();
  const m10Review = buildM10ReviewPacket(
    methodologyRows.filter((r) => r.kind === "m10-signs").map((r) => ({
      result: r.result, shadowProbUp: r.shadowProbUp, brainProbUp: r.brainProbUp,
      marketMidUp: r.marketMidUp, direction: r.direction,
      shadowAskDir: (() => {
        try {
          const d = JSON.parse(r.detailJson ?? "{}") as { shadowAskDir?: unknown };
          return typeof d.shadowAskDir === "number" ? d.shadowAskDir : null;
        } catch { return null; }
      })(),
    })),
  );
  const tauStrataOrder = ["minute-5 baseline", "120-60s pre-final", "60-45s", "45-30s", "30-15s", "15-5s"];
  const tauStrata = tauStrataOrder.map((stratum) => {
    const paired = tauRows.filter((r) => r.stratum === stratum && r.result
      && r.lensUpPct != null && r.brainProbUp != null && r.marketMidUp != null);
    const b = (pick: (r: (typeof tauRows)[number]) => number | null) => paired.length
      ? Math.round((paired.reduce((a, r) => a + ((pick(r) ?? 50) / 100 - (r.result === "UP" ? 1 : 0)) ** 2, 0) / paired.length) * 1000) / 1000
      : null;
    const bTau = b((r) => r.tauUpPct), bLens = b((r) => r.lensUpPct);
    return {
      stratum, n: paired.length,
      graded: tauRows.filter((r) => r.stratum === stratum && r.result).length,
      brierTau: bTau, brierLens: bLens,
      brierBrain: b((r) => r.brainProbUp), brierMarket: b((r) => r.marketMidUp),
      deltaTauMinusLens: bTau != null && bLens != null
        ? Math.round((bTau - bLens) * 1000) / 1000 : null,
    };
  });
  // C2: headline record/Brier on-time minute-5 only; late separate stratum.
  const headline = headlineRecord(rows);
  const right = headline.onTime.right;
  const wrong = headline.onTime.wrong;
  const traded = { length: headline.onTime.trades };
  const brier = headline.onTime.brier;

  const m = snap.market;
  const currentRow = m ? rows.find((r) => r.ticker === m.ticker) : undefined;
  const askDir = brain && m ? decisionAsk(m, brain.direction, snap.askLevels) : null;
  const dec = brain ? paperDecision(brain.probDir, askDir, brain.quiet, brain.coverage) : null;
  const schedRow = (await db.select().from(schema.schedulerState)
    .where(eq(schema.schedulerState.id, 1)).limit(1))[0] ?? null;
  const schedNow = Date.now();
  const schedInterval = schedRow?.intervalMs ?? DEFAULT_SCHEDULER_INTERVAL_MS;
  const staleAfterMs = Math.max(150_000, Math.ceil(schedInterval * 2.5));
  const lastOkMs = schedRow?.lastOkAt?.getTime() ?? null;
  const heartbeatAgeSec = lastOkMs != null
    ? Math.max(0, Math.round((schedNow - lastOkMs) / 1000))
    : schedRow ? Math.max(0, Math.round((schedNow - schedRow.firstStartedAt.getTime()) / 1000)) : null;
  const schedStale = !!schedRow && (lastOkMs != null
    ? schedNow - lastOkMs > staleAfterMs
    : schedNow - schedRow.firstStartedAt.getTime() > staleAfterMs);
  const missedRows = rows.filter((r) => r.status === "missed");
  const lateRows = rows.filter((r) => r.status !== "missed" && r.late === 1);
  const recentMissed = missedRows.filter((r) => schedNow - r.closeTime.getTime() <= LOCK_WARN_WINDOW_MS);
  const recentLate = lateRows.filter((r) => schedNow - r.closeTime.getTime() <= LOCK_WARN_WINDOW_MS);
  const lockWarnings: string[] = [];
  if (schedRow?.lastError) lockWarnings.push(`Last lock timer tick failed: ${schedRow.lastError}`);
  if (schedStale) lockWarnings.push(heartbeatAgeSec != null
    ? `Lock timer has not succeeded for ${heartbeatAgeSec}s — minute-5 locks may be late or missed.`
    : "Lock timer has not succeeded yet — minute-5 locks may be late or missed.");
  if (recentMissed.length) lockWarnings.push(`${recentMissed.length} missed window${recentMissed.length === 1 ? "" : "s"} in the last 24h: no minute-5 lock (last ${recentMissed[0]!.ticker}).`);
  if (currentRow?.late === 1) lockWarnings.push(`This window locked late at minute ${currentRow.recordMinute?.toFixed(1) ?? "?"}, not minute 5.`);
  else if (recentLate.length) lockWarnings.push(`Late lock in the last 24h: minute ${recentLate[0]!.recordMinute?.toFixed(1) ?? "?"} (${recentLate[0]!.ticker}).`);

  // Live poll ledger: recent rows only (newest first), plus the current
  // window if it is not already in that slice. getHistory serves older pages.
  const recentRows = rows.slice(0, RECENT_LEDGER_LIMIT);
  if (currentRow && !recentRows.includes(currentRow)) recentRows.push(currentRow);
  const ledger = recentRows.map((r) => ledgerRowOf(r, quietByTicker));
  const feedRows = await db.select().from(schema.feedHealth).catch(() => [] as (typeof schema.feedHealth.$inferSelect)[]);
  const feedNow = Date.now();
  const feedView = feedRows.map((f) => {
    const ref = f.lastOkAt?.getTime() ?? f.failingSince?.getTime() ?? null;
    const staleForMs = f.critical === 1 && ref != null ? Math.max(0, feedNow - ref) : null;
    return {
      key: f.key, name: f.name, critical: f.critical === 1,
      lastOkAt: f.lastOkAt ? f.lastOkAt.toISOString() : null,
      failingSince: f.failingSince ? f.failingSince.toISOString() : null,
      lastErrorAt: f.lastErrorAt ? f.lastErrorAt.toISOString() : null,
      lastError: f.lastError, lastZeroReason: f.lastZeroReason,
      consecutiveFailures: f.consecutiveFailures,
      checks: f.checks, failures: f.failures,
      errorRatePct: f.checks ? Math.round((f.failures / f.checks) * 1000) / 10 : null,
      stale: staleForMs != null && staleForMs > FEED_STALE_MS,
      staleForSec: staleForMs != null ? Math.round(staleForMs / 1000) : null,
    };
  }).sort((a, b) => Number(b.critical) - Number(a.critical) || Number(b.stale) - Number(a.stale) || a.name.localeCompare(b.name));
  const evidence = await cachedEvidence(ctx, rows, radarRows);

  const stateErrors = [...snap.errors, ...operationalErrors];
  const stateWindow = m ? marketWindowOf(m) : null;
  const stateQuotes = m ? kalshiQuotesOf(m) : null;
  return {
    ok: !!brain,
    error: brain
      ? (stateErrors.length ? stateErrors.join("; ") : null)
      : ["Live feeds unavailable right now — retry refresh.", ...operationalErrors].join("; "),
    recordNote,
    operationalErrors,
    fetchedAt: new Date(snap.completedAt).toISOString(),
    window: stateWindow ? {
      ticker: stateWindow.ticker,
      openTime: new Date(stateWindow.openMs).toISOString(),
      closeTime: new Date(stateWindow.closeMs).toISOString(),
      floorStrike: stateWindow.floorStrike,
      // Crossed/invalid quotes display as no quote, never a crossed price.
      yesAsk: stateQuotes?.crossed ? null : stateQuotes?.yesAsk ?? null,
      noAsk: stateQuotes?.crossed ? null : stateQuotes?.noAsk ?? null,
      yesBid: stateQuotes?.crossed ? null : stateQuotes?.yesBid ?? null,
      noBid: stateQuotes?.crossed ? null : stateQuotes?.noBid ?? null,
    } : null,
    spot: snap.spot || null,
    spots: snap.spots,
    chart: snap.candles.slice(-45).map((c) => ({ t: new Date(c.t).toISOString(), close: c.close })),
    brain: brain ? {
      direction: brain.direction, probUp: brain.probUp, probDir: brain.probDir,
      flipRisk: brain.flipRisk, buyersPct: brain.buyersPct, sellersPct: brain.sellersPct,
      availableCount: brain.availableCount, staleWarning: brain.staleWarning,
      uncappedProbUp: brain.uncappedProbUp, uncappedProbDir: brain.uncappedProbDir,
      uncappedFlipRisk: brain.uncappedFlipRisk, quiet: brain.quiet, wait: brain.wait, coverage: brain.coverage,
      version: brain.version, versionLabel: brain.versionLabel, shadows: brain.shadows,
      factors: brain.factors,
    } : null,
    decision: dec ? { trade: dec.trade, edge: dec.edge, netEdge: dec.netEdge, stake: dec.stake, reason: dec.reason, gateVersion: dec.gateVersion, askDir, contracts: dec.contracts, fee: dec.fee, cost: dec.cost } : null,
    stale: {
      snapshotAgeSec: Math.max(0, Math.round((Date.now() - snap.completedAt) / 1000)),
      isStale: Date.now() - snap.completedAt > 30_000,
      fetchStartedAt: new Date(snap.fetchStartedAt).toISOString(),
      completedAt: new Date(snap.completedAt).toISOString(),
    },
    recorded: currentRow ? {
      direction: currentRow.direction, probDir: currentRow.probDir,
      recordMinute: currentRow.recordMinute, late: currentRow.late === 1, trade: currentRow.trade === 1,
      brainVersion: currentRow.brainVersion ?? null,
    } : null,
    scheduler: {
      firstStartedAt: schedRow ? schedRow.firstStartedAt.toISOString() : null,
      lastTickAt: schedRow?.lastTickAt ? schedRow.lastTickAt.toISOString() : null,
      lastOkAt: schedRow?.lastOkAt ? schedRow.lastOkAt.toISOString() : null,
      lastError: schedRow?.lastError ?? null,
      lastNote: schedRow?.lastNote ?? null,
      intervalMs: schedInterval,
      heartbeatAgeSec,
      stale: schedStale,
      missedCount: missedRows.length,
      lastMissed: missedRows[0] ? { ticker: missedRows[0].ticker, closeTime: missedRows[0].closeTime.toISOString() } : null,
      lateCount: lateRows.length,
      lastLate: lateRows[0] ? {
        ticker: lateRows[0].ticker, closeTime: lateRows[0].closeTime.toISOString(),
        recordMinute: lateRows[0].recordMinute,
      } : null,
      warning: lockWarnings.length ? lockWarnings.join(" ") : null,
    },
    record: {
      right, wrong,
      pending: headline.onTime.pending,
      void: headline.onTime.void,
      trades: traded.length,
      tradeWins: headline.onTime.tradeWins,
      tradeLosses: headline.onTime.tradeLosses,
      pnl: headline.onTime.pnl,
      brier, brierN: headline.onTime.brierN,
      brierLabel: HEADLINE_BRIER_LABEL,
      aggregateScope: LIFETIME_SCOPE_LABEL,
      scope: headline.onTime.label,
      onTime: headline.onTime,
      late: headline.late,
      eras: eraRecord(rows),
      books: bookRecord(rows),
    },
    feedHealth: {
      staleAfterMinutes: FEED_STALE_MS / 60_000,
      staleCount: feedView.filter((f) => f.stale).length,
      rows: feedView,
    },
    evidence,
    ledger,
    ledgerTotal: rows.length,
    quietCounters,
    methodology: {
      era: BRAIN_ERA, boundary: METHODOLOGY_A_BOUNDARY_ISO,
      aggregateScope: LIFETIME_SCOPE_LABEL, pairedBrierLabel: PAIRED_BRIER_LABEL,
      m10Review,
      shadows: methodologyShadows,
    },
    quietLog: {
      aggregateScope: LIFETIME_SCOPE_LABEL,
      entered: qOnTime.length,
      graded: qGraded.length,
      pending: qOnTime.filter((q) => !q.result && !q.voidedAt).length,
      right: qGraded.filter((q) => q.correct === 1).length,
      wrong: qGraded.filter((q) => q.correct === 0).length,
      brierUncapped: qBrier((q) => q.uncappedProbUp),
      brierCapped: qBrier((q) => q.cappedProbUp),
      brierMarket: qBrier((q) => q.marketMidUp ?? 50),
      brierN: qPaired.length,
      wouldTrades: qGraded.filter((q) => q.wouldTrade === 1).length,
      wouldPnl: Math.round(qGraded.reduce((a, q) => a + (q.wouldPnl ?? 0), 0) * 100) / 100,
      late: {
        label: "Late Quiet entries (entered minute > 6.5) — separate stratum, excluded from headline Quiet stats",
        entered: qLate.length,
        graded: qLateGraded.length,
        right: qLateGraded.filter((q) => q.correct === 1).length,
        wrong: qLateGraded.filter((q) => q.correct === 0).length,
        brierUncapped: qBrierOf(qLateGraded.filter((q) => q.marketMidUp != null), (q) => q.uncappedProbUp),
        brierCapped: qBrierOf(qLateGraded.filter((q) => q.marketMidUp != null), (q) => q.cappedProbUp),
        brierN: qLateGraded.filter((q) => q.marketMidUp != null).length,
        wouldTrades: qLateGraded.filter((q) => q.wouldTrade === 1).length,
        wouldPnl: Math.round(qLateGraded.reduce((a, q) => a + (q.wouldPnl ?? 0), 0) * 100) / 100,
      },
      rows: quietRows.slice(0, 30).map((q) => ({
        id: q.id, ticker: q.ticker,
        openTime: q.openTime.toISOString(), closeTime: q.closeTime.toISOString(),
        enteredMinute: q.enteredMinute, direction: q.direction,
        reasons: (() => { try { const v = JSON.parse(q.reasonsJson); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } })(),
        uncappedProbDir: q.uncappedProbDir, cappedProbDir: q.cappedProbDir, cap: q.cap,
        askDir: q.askDir, edgeUncapped: q.edgeUncapped,
        wouldTrade: q.wouldTrade === 1, result: q.result,
        correct: q.correct == null ? null : q.correct === 1,
        wouldPnl: q.wouldPnl, expirationValue: q.expirationValue, floorStrike: q.floorStrike,
      })),
    },
    radar,
    radarLog: {
      aggregateScope: LIFETIME_SCOPE_LABEL,
      logged: radarRows.length,
      graded: rGraded.length,
      pending: radarRows.length - rGraded.length,
      // Flip Radar is measured against the 29-factor brain leader, which is the
      // recorded direction in this 29-factor-only build. Rows matched to an
      // extreme-v2 window are excluded from flip Brier only (logged/graded
      // counts and other series unchanged).
      brierFlip: rBrier((r) => r.flipSettlePct == null || extremeTickers.has(r.ticker) ? null
        : r.direction === "UP" ? 100 - r.flipSettlePct : r.flipSettlePct),
      brierFlipN: rPaired.filter((r) => r.flipSettlePct != null && !extremeTickers.has(r.ticker)).length,
      brierLens: rBrier((r) => r.lensUpPct),
      brierWeather: rBrier((r) => r.weatherUpPct),
      brierBrain: rBrier((r) => r.brainCappedProbUp),
      brierMarket: rBrier((r) => r.marketMidUp),
      brierN: rPaired.length,
      lateLogged: radarRows.filter((r) => r.loggedMinute > 6.5).length,
      scalpOpen: rGraded.filter((r) => r.loggedMinute <= 6.5 && r.scalpState === "OPEN").length,
      scalpOpenRight: rGraded.filter((r) => r.loggedMinute <= 6.5 && r.scalpState === "OPEN" && r.scalpSide === r.result).length,
      tau: {
        logged: tauRows.length,
        graded: tauRows.filter((r) => r.result).length,
        strata: tauStrata,
        note: "Tau_eff lens shadow (weight 0): Var = v(T-40) before the final minute, v*h^3/(3*60^2) inside it. Paired Brier on identical windows per stratum vs live lens, brain, and market (tau brain comparator is the UNCAPPED brain read stored at logging instant — a labeled shadow comparator, not the headline displayed Brier). Lifetime aggregates, no rolloff. Checkpoints 100 interim / 200 primary per stratum — no verdict before. 1-minute server pass captures baseline + 15-5s closed-app; other strata while polls run. 29-factor call and record untouched.",
      },
    },
  };
}

// ---------- Web Push alerts ----------
// Alert types: live window alerts (minute 5 through close) are call lock (once
// per window), Flip Radar High then Severe (once each per window), and Quiet
// Zone on/off transitions (each transition once). Settlement alerts fire once
// per locked traded window when gradePending marks it graded (Result + P&L).
// Prefs are per device subscription; events are deduped in push_alert_log so a
// 10s poll, the minute-5 job, or a repeated grade cannot send the same alert
// twice. Push payloads are short; delivery failures never affect the state
// response or the record.
type PushPrefs = { minute5: boolean; flip: boolean; quiet: boolean; tradeSettled: boolean; feedHealth: boolean };
const prefsFromRow = (r: { minute5: number; flip: number; quiet: number; tradeSettled: number; feedHealth?: number | null }): PushPrefs => ({
  minute5: r.minute5 === 1, flip: r.flip === 1, quiet: r.quiet === 1,
  tradeSettled: r.tradeSettled !== 0,
  feedHealth: r.feedHealth !== 0,
});
type PushStatus = z.infer<typeof pushStatusSchema>;
type PushSubscriptionRow = typeof schema.pushSubscriptions.$inferSelect;
function pushStatusOf(r: PushSubscriptionRow): PushStatus {
  return {
    prefs: prefsFromRow(r),
    snoozeUntil: r.snoozeUntil ? r.snoozeUntil.toISOString() : null,
    mutedTicker: r.mutedTicker ?? null,
    lastDelivery: r.lastDeliveryAt ? {
      at: r.lastDeliveryAt.toISOString(),
      ok: r.lastDeliveryOk === 1,
      status: r.lastDeliveryStatus ?? 0,
      error: r.lastDeliveryError ?? null,
      kind: r.lastDeliveryKind ?? null,
    } : null,
  };
}
function isSnoozed(s: { snoozeUntil?: Date | null }, now = Date.now()): boolean {
  return s.snoozeUntil != null && s.snoozeUntil.getTime() > now;
}
function isMutedFor(s: { mutedTicker?: string | null }, ticker: string): boolean {
  return s.mutedTicker != null && s.mutedTicker === ticker;
}
const MAX_QUIET_TRANSITIONS = 2;
// Cap open/icon URLs so the notification JSON stays well below the Web Push
// 4096-byte payload limit (MAX_PUSH_BYTES in push.ts).
function safeHttpUrl(value: string | undefined, max = 1000): string | null {
  if (!value || value.length > max) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.href.length <= max ? u.href : null;
  } catch { return null; }
}
function validPushKeys(p256dh: string, auth: string): boolean {
  if (p256dh.length > 200 || auth.length > 100) return false;
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(p256dh) || !/^[A-Za-z0-9_-]+={0,2}$/.test(auth)) return false;
  const pub = Buffer.from(p256dh.replace(/=+$/, ""), "base64url");
  const secret = Buffer.from(auth.replace(/=+$/, ""), "base64url");
  return pub.length === 65 && pub[0] === 4 && secret.length === 16;
}
async function ensureVapid(ctx: Ctx): Promise<VapidKeys> {
  const db = ctx.db<typeof schema>();
  const existing = await db.select().from(schema.pushConfig).limit(1);
  if (existing[0]) return { publicKey: existing[0].publicKey, privateKey: existing[0].privateKey };
  const keys = generateVapidKeys();
  await db.insert(schema.pushConfig).values({ id: 1, ...keys }).onConflictDoNothing();
  const row = (await db.select().from(schema.pushConfig).limit(1))[0];
  return row ? { publicKey: row.publicKey, privateKey: row.privateKey } : keys;
}

// Registry cap: owner devices only. Lowered from 500 so a flood of junk
// registrations cannot crowd out the owner or fan out to hundreds of
// endpoints; the cap is enforced atomically inside the INSERT below.
const MAX_PUSH_SUBSCRIPTIONS = 50;
const PUSH_FANOUT_CONCURRENCY = 20;
// A claim stuck in "claimed" longer than this (process died mid-send) may be
// reclaimed by a later dispatch.
const PUSH_CLAIM_STALE_MS = 10 * 60_000;
// Backoff before a failed claim may be retried, so a down push service is
// not hammered on every 10s poll.
const PUSH_CLAIM_RETRY_MS = 60_000;
type PendingAlert = { kind: string; logKey: string; pref: keyof PushPrefs; payload: PushPayload };

// Send one push, retry a non-gone failure once, save the result on the device
// subscription, and remove gone subscriptions (404/410). Never throws.
async function deliverPush(
  ctx: Ctx,
  sub: PushSubscriptionRow,
  payloadBase: PushPayload,
  keys: VapidKeys,
  kind: string,
): Promise<{ ok: boolean; status: number; gone: boolean }> {
  const db = ctx.db<typeof schema>();
  const payload: PushPayload = {
    ...payloadBase,
    ...(sub.openUrl ? { url: sub.openUrl } : {}),
    ...(sub.iconUrl ? { icon: sub.iconUrl } : {}),
  };
  const target = { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth };
  let res = await sendWebPush(target, payload, keys);
  if (!res.ok && !res.gone) res = await sendWebPush(target, payload, keys);
  if (res.gone) {
    await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, sub.id)).catch(() => undefined);
    return res;
  }
  await db.update(schema.pushSubscriptions)
    .set({
      lastDeliveryAt: new Date(),
      lastDeliveryOk: res.ok ? 1 : 0,
      lastDeliveryStatus: res.status,
      lastDeliveryError: res.ok ? null : (res.status === 0 ? "No answer from push service" : `HTTP ${res.status}`),
      lastDeliveryKind: kind,
    })
    .where(eq(schema.pushSubscriptions.id, sub.id))
    .catch(() => undefined);
  return res;
}

type PushDeliveryResult = { ok: boolean; status: number; gone: boolean };

/** Deliver to all targets with bounded concurrency (never 500-at-once). */
async function deliverToTargets(
  ctx: Ctx,
  targets: PushSubscriptionRow[],
  payloadBase: PushPayload,
  keys: VapidKeys,
  kind: string,
): Promise<PushDeliveryResult[]> {
  return mapWithConcurrency(targets, PUSH_FANOUT_CONCURRENCY, (sub) =>
    deliverPush(ctx, sub, payloadBase, keys, kind));
}

/**
 * Claim one alert event for delivery. Returns the log row id when this caller
 * owns the claim, or null when another caller already sent/owns it. A row
 * left "failed" by a total delivery failure (or "claimed" by a process that
 * died mid-send) is reclaimed atomically, so the alert is retried on the
 * next dispatch instead of being lost. Callers must compute targets first:
 * snoozed/muted/preference-off devices never cause a claim.
 */
async function claimPushEvent(
  ctx: Ctx, eventKey: string, ticker: string, kind: string,
): Promise<number | null> {
  const db = ctx.db<typeof schema>();
  const now = new Date();
  const inserted = await db.insert(schema.pushAlertLog)
    .values({ eventKey, ticker, kind, status: "claimed", attempts: 1, sentAt: now })
    .onConflictDoNothing()
    .returning({ id: schema.pushAlertLog.id });
  if (inserted.length) return inserted[0]!.id;
  const row = (await db.select().from(schema.pushAlertLog)
    .where(eq(schema.pushAlertLog.eventKey, eventKey)).limit(1))[0];
  if (!row || row.status === "sent") return null;
  const staleClaim = row.status === "claimed"
    && Date.now() - row.sentAt.getTime() > PUSH_CLAIM_STALE_MS;
  const retryReady = row.status === "failed"
    && Date.now() - row.sentAt.getTime() >= PUSH_CLAIM_RETRY_MS;
  if (!retryReady && !staleClaim) return null;
  const reclaimed = await db.update(schema.pushAlertLog)
    .set({ status: "claimed", attempts: row.attempts + 1, sentAt: now })
    .where(and(
      eq(schema.pushAlertLog.id, row.id),
      eq(schema.pushAlertLog.status, row.status),
      eq(schema.pushAlertLog.attempts, row.attempts),
    ))
    .returning({ id: schema.pushAlertLog.id });
  return reclaimed.length ? row.id : null;
}

/**
 * Close a claim after delivery: "sent" when at least one target accepted (or
 * every target was gone and removed); "failed" on total failure so the next
 * dispatch retries. Never throws.
 */
async function finishPushClaim(
  ctx: Ctx, claimId: number, results: PushDeliveryResult[],
): Promise<void> {
  const delivered = results.some((r) => r.ok) || results.every((r) => r.gone);
  const db = ctx.db<typeof schema>();
  await db.update(schema.pushAlertLog)
    .set({ status: delivered ? "sent" : "failed" })
    .where(eq(schema.pushAlertLog.id, claimId))
    .catch(() => undefined);
}

// Per-endpoint action rate limits (in-memory, per process). The endpoint is
// hashed into the bucket key so raw endpoints are not kept in a map. Test
// sends are the tightest: each one makes the server POST to a push service.
const pushActionBuckets = new Map<string, { start: number; count: number }>();
const PUSH_ACTION_LIMITS: Record<string, number> = {
  subscribePush: 20, updatePushPrefs: 60, unsubscribePush: 60,
  getPushStatus: 60, snoozePush: 60, mutePushWindow: 60, sendTestPush: 5,
};
// New registrations are also capped globally per process, so rotating
// endpoints cannot fill the registry in one burst.
const PUSH_NEW_REGISTRATION_LIMIT = 20;
const PUSH_NEW_REGISTRATION_WINDOW_MS = 3600_000;
let newRegistrationBucket = { start: 0, count: 0 };

function pushActionRateLimited(action: string, endpoint: string): boolean {
  const limit = PUSH_ACTION_LIMITS[action] ?? 60;
  const key = `${action}:${hashOwnerToken(endpoint).slice(0, 24)}`;
  const now = Date.now();
  let bucket = pushActionBuckets.get(key);
  if (!bucket || now - bucket.start >= 60_000) {
    if (pushActionBuckets.size >= 5000) {
      for (const [k, b] of pushActionBuckets) {
        if (now - b.start >= 60_000) pushActionBuckets.delete(k);
      }
      while (pushActionBuckets.size >= 5000) {
        const oldest = pushActionBuckets.keys().next().value as string | undefined;
        if (oldest === undefined) break;
        pushActionBuckets.delete(oldest);
      }
    }
    bucket = { start: now, count: 0 };
    pushActionBuckets.set(key, bucket);
  }
  bucket.count += 1;
  return bucket.count > limit;
}

function newRegistrationRateLimited(): boolean {
  const now = Date.now();
  if (now - newRegistrationBucket.start >= PUSH_NEW_REGISTRATION_WINDOW_MS) {
    newRegistrationBucket = { start: now, count: 0 };
  }
  newRegistrationBucket.count += 1;
  return newRegistrationBucket.count > PUSH_NEW_REGISTRATION_LIMIT;
}

/**
 * Authorize a push action on an existing subscription. Once an owner token
 * is bound, the token is required (endpoint alone is not enough). Legacy
 * rows with no token yet stay endpoint-authorized until their next subscribe
 * refresh binds one — documented backward compatibility, closed on the
 * client's next mount.
 */
function pushAuthorized(sub: PushSubscriptionRow, ownerToken: string | undefined): boolean {
  if (!sub.ownerTokenHash) return true;
  return ownerTokenMatches(ownerToken, sub.ownerTokenHash);
}

// Push a stale-feed warning for each critical feed that has had no good
// reading for FEED_STALE_MS. One event per feed and per outage (key includes
// the last good time or the start of the failure).
async function dispatchFeedHealthAlerts(ctx: Ctx): Promise<void> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.feedHealth);
  const now = Date.now();
  const stale = rows.filter((f) => {
    if (f.critical !== 1) return false;
    const ref = f.lastOkAt?.getTime() ?? f.failingSince?.getTime() ?? null;
    return ref != null && now - ref > FEED_STALE_MS;
  });
  if (!stale.length) return;
  const subs = await db.select().from(schema.pushSubscriptions).limit(MAX_PUSH_SUBSCRIPTIONS);
  const prefSubs = subs.filter((s) => prefsFromRow(s).feedHealth);
  if (!prefSubs.length) return;
  const targets = prefSubs.filter((s) => !isSnoozed(s, now));
  if (!targets.length) return;
  const keys = await ensureVapid(ctx);
  for (const f of stale) {
    const ref = f.lastOkAt?.getTime() ?? f.failingSince?.getTime() ?? now;
    const eventKey = `feed:${f.key}:stale:${ref}`;
    const claimId = await claimPushEvent(ctx, eventKey, `feed:${f.key}`, "feed_stale");
    if (claimId == null) continue;
    const mins = Math.max(1, Math.round((now - ref) / 60_000));
    const reason = f.lastZeroReason ?? "Dependent factors show UNAVAILABLE and weight 0.";
    const payloadBase: PushPayload = {
      title: `Kronos · Feed stale: ${f.name}`,
      body: `${f.name} has no good reading for ${mins} min. ${reason}`.slice(0, 300),
      tag: eventKey,
    };
    const results = await deliverToTargets(ctx, targets, payloadBase, keys, "feed_stale");
    await finishPushClaim(ctx, claimId, results);
  }
}

export async function dispatchWindowAlerts(
  ctx: Ctx, snap: Snapshot, brain: Brain, radar: Radar | null, justRecorded: boolean,
): Promise<void> {
  const m = snap.market;
  if (!m) return;
  const ticker = String(m.ticker);
  const openMs = new Date(m.open_time).getTime();
  const closeMs = new Date(m.close_time).getTime();
  const now = Date.now();
  // Alerts describe the live decision window: minute 5 through the close.
  if (now - openMs < 5 * 60_000 || now >= closeMs) return;
  const db = ctx.db<typeof schema>();
  const subs = await db.select().from(schema.pushSubscriptions).limit(MAX_PUSH_SUBSCRIPTIONS);
  if (!subs.length) return;
  const wants = (pref: keyof PushPrefs) => subs.some((s) => prefsFromRow(s)[pref]);
  const logRows = await db.select().from(schema.pushAlertLog)
    .where(eq(schema.pushAlertLog.ticker, ticker)).orderBy(schema.pushAlertLog.id);
  // A "failed" claim is retryable: it must not count as already-alerted.
  const loggedKinds = new Set(logRows.filter((r) => r.status !== "failed").map((r) => r.kind));
  const pending: PendingAlert[] = [];

  const recordedRow = wants("minute5") && !loggedKinds.has("call_lock")
    ? (await db.select().from(schema.windows)
      .where(eq(schema.windows.ticker, ticker)).limit(1))[0]
    : undefined;
  if ((justRecorded || recordedRow?.direction) && wants("minute5") && !loggedKinds.has("call_lock")) {
    // Read the recorded row so the alert matches what was locked: the fill
    // status, paper terms, quiet state, and point-in-time block come from the
    // stored row, not a fresh decision. Recovery path: a failed claim, or a
    // lock where every device was snoozed/muted (nothing claimed), alerts on
    // a later dispatch inside the same window.
    const row = recordedRow;
    const side = (row?.direction ?? brain.direction) === "UP" ? "▲ UP" : "▼ DOWN";
    const probDir = row?.probDir ?? brain.probDir;
    let outcome: string;
    if (row) {
      const pit = pointInTimeSummaryOf(row.factorInputsJson);
      const quiet = row.quiet == null ? brain.quiet.active : row.quiet === 1;
      if (row.trade === 1 && row.askDir != null) {
        const askPct = (row.askDir * 100).toFixed(1);
        outcome = row.fillStatus === "PARTIAL"
          ? `partial $${row.stake.toFixed(2)} paper fill at ${askPct}¢`
          : `$${row.stake.toFixed(2)} paper trade at ${askPct}¢`;
      } else if (pit && !pit.ok) {
        outcome = "NO TRADE (input after lock)";
      } else if (row.fillStatus === "THIN") {
        outcome = "NO TRADE (thin book)";
      } else if (row.fillStatus === "UNKNOWN") {
        outcome = "NO TRADE (order book missing)";
      } else if (row.fillStatus === "GATE_FAIL") {
        outcome = "NO TRADE (fill price destroys net edge)";
      } else if (quiet) {
        outcome = "QUIET/WAIT — NO TRADE";
      } else {
        outcome = "NO TRADE";
      }
    } else {
      const askDir = decisionAsk(m, brain.direction, snap.askLevels);
      const dec = paperDecision(brain.probDir, askDir, brain.quiet, brain.coverage);
      outcome = brain.quiet.active ? "QUIET/WAIT — NO TRADE" : "NO TRADE";
      if (!brain.quiet.active && dec.trade && askDir != null) {
        const levels = snap.askLevels ? snap.askLevels[brain.direction] : null;
        const plan = planPaperFill(askDir, levels, 5, brain.probDir);
        outcome = !plan.trade ? `NO TRADE (${plan.status === "UNKNOWN" ? "order book missing" : plan.status === "GATE_FAIL" ? "fill price destroys net edge" : "thin book"})`
          : plan.status === "PARTIAL" ? `partial $${plan.stake.toFixed(2)} paper fill at ${((plan.ask ?? askDir) * 100).toFixed(1)}¢`
            : `$${plan.stake.toFixed(2)} paper trade at ${((plan.ask ?? askDir) * 100).toFixed(1)}¢`;
      }
    }
    pending.push({
      kind: "call_lock", logKey: `${ticker}:call_lock`, pref: "minute5",
      payload: {
        title: "Kronos · Minute-5 call locked",
        body: `${side} ${probDir.toFixed(1)}% · ${outcome}`,
      },
    });
  }

  const level = radar?.flip.level;
  if (radar && (level === "High" || level === "Severe") && wants("flip")) {
    const kind = `flip_${level.toLowerCase()}`;
    if (!loggedKinds.has(kind)) {
      const f = radar.flip;
      const by11 = f.flipBy11Pct != null ? ` · ${f.flipBy11Pct.toFixed(1)}% by min 11` : "";
      pending.push({
        kind, logKey: `${ticker}:${kind}`, pref: "flip",
        payload: {
          title: `Kronos · Flip risk ${level.toUpperCase()}`,
          body: `${f.leaderSide} leader · ${f.flipSettlePct.toFixed(1)}% flip by settlement${by11}`,
        },
      });
    }
  }

  if (wants("quiet")) {
    const quietRows = logRows.filter(
      (r) => (r.kind === "quiet_on" || r.kind === "quiet_off") && r.status !== "failed",
    );
    const lastQuiet = quietRows[quietRows.length - 1]?.kind ?? null;
    const nextKind = brain.quiet.active ? "quiet_on" : "quiet_off";
    // Cap repeated Quiet Zone on/off alerts in one window (first on + first off).
    if (quietRows.length < MAX_QUIET_TRANSITIONS && lastQuiet !== nextKind && !(lastQuiet == null && !brain.quiet.active)) {
      const logKey = `${ticker}:quiet:${quietRows.length + 1}`;
      if (brain.quiet.active) {
        const labels = brain.quiet.reasons.map((r) => r.split(":")[0] ?? r.trim()).filter(Boolean).slice(0, 3).join(" + ");
        pending.push({
          kind: "quiet_on", logKey, pref: "quiet",
          payload: {
            title: "Kronos · Quiet Zone ON",
            body: `QUIET/WAIT — confidence capped at ${brain.quiet.cap.toFixed(1)}, NO TRADE forced${labels ? ` · ${labels}` : ""}`,
          },
        });
      } else {
        pending.push({
          kind: "quiet_off", logKey, pref: "quiet",
          payload: {
            title: "Kronos · Quiet Zone off",
            body: `Quiet Zone cleared — live read ${brain.direction} ${brain.probDir.toFixed(1)}% is active again.`,
          },
        });
      }
    }
  }

  if (!pending.length) return;
  const keys = await ensureVapid(ctx);
  for (const alert of pending) {
    // Targets first: if every interested device is snoozed/muted, do not
    // claim — the event stays available for a later dispatch.
    const targets = subs.filter((s) => prefsFromRow(s)[alert.pref] && !isSnoozed(s, now) && !isMutedFor(s, ticker));
    if (!targets.length) continue;
    const claimId = await claimPushEvent(ctx, alert.logKey, ticker, alert.kind);
    if (claimId == null) continue;
    // One tag per event: a later alert must never silently replace an earlier
    // one (High -> Severe, Quiet on -> off).
    const results = await deliverToTargets(ctx, targets, { ...alert.payload, tag: alert.logKey }, keys, alert.kind);
    await finishPushClaim(ctx, claimId, results);
  }
}

// Settlement alerts for locked $5 paper trades. Uses the same subscriptions,
// VAPID setup, Web Push sender, and push_alert_log dedupe as window alerts.
// Event key is <ticker>:trade_settled, so a ticker can alert only once even
// when getState and the lock timer race to grade the same row.
async function dispatchPaperSettlementAlert(ctx: Ctx, trade: {
  ticker: string; direction: string | null; pnl: number; result: "UP" | "DOWN"; correct: number;
}): Promise<void> {
  const db = ctx.db<typeof schema>();
  const subs = await db.select().from(schema.pushSubscriptions).limit(MAX_PUSH_SUBSCRIPTIONS);
  const prefTargets = subs.filter((s) => prefsFromRow(s).tradeSettled);
  if (!prefTargets.length) return;
  const now = Date.now();
  const targets = prefTargets.filter((s) => !isSnoozed(s, now) && !isMutedFor(s, trade.ticker));
  if (!targets.length) return;
  const keys = await ensureVapid(ctx);
  const eventKey = `${trade.ticker}:trade_settled`;
  const claimId = await claimPushEvent(ctx, eventKey, trade.ticker, "trade_settled");
  if (claimId == null) return;
  const pnlAbs = Math.abs(trade.pnl).toFixed(2);
  const pnlText = trade.pnl >= 0 ? `+$${pnlAbs}` : `−$${pnlAbs}`;
  const outcome = trade.correct === 1 ? "RIGHT" : "WRONG";
  const call = trade.direction ?? "—";
  const payloadBase: PushPayload = {
    title: "Kronos · Paper trade settled",
    body: `Result ${trade.result} · call ${call} ${outcome} · P&L ${pnlText}`,
    tag: eventKey,
  };
  const results = await deliverToTargets(ctx, targets, payloadBase, keys, "trade_settled");
  await finishPushClaim(ctx, claimId, results);
}

/**
 * Retry settlement alerts whose claim ended "failed" (total delivery
 * failure at grade time). Rebuilds the payload from the graded window row;
 * snoozed/muted devices do not consume the claim. Bounded per sweep.
 */
async function retryFailedSettlementAlerts(ctx: Ctx): Promise<void> {
  const db = ctx.db<typeof schema>();
  const failed = await db.select().from(schema.pushAlertLog)
    .where(and(eq(schema.pushAlertLog.kind, "trade_settled"), eq(schema.pushAlertLog.status, "failed")))
    .limit(10);
  for (const claim of failed) {
    const w = (await db.select().from(schema.windows)
      .where(eq(schema.windows.ticker, claim.ticker)).limit(1))[0];
    if (!w || w.trade !== 1 || w.pnl == null || (w.result !== "UP" && w.result !== "DOWN")) {
      // Nothing deliverable remains; close the claim so it stops retrying.
      await db.update(schema.pushAlertLog).set({ status: "sent" })
        .where(eq(schema.pushAlertLog.id, claim.id)).catch(() => undefined);
      continue;
    }
    await dispatchPaperSettlementAlert(ctx, {
      ticker: w.ticker, direction: w.direction, pnl: w.pnl, result: w.result, correct: w.correct ?? 0,
    });
  }
}

// Fix 3: automated M10 review flag, recomputed from the shadow log after
// grading on every scheduler tick and every state build. Flag only —
// weight stays 0, nothing auto-promotes.
async function m10ReviewFlag(ctx: Ctx): Promise<{ reviewDue: boolean; pairedN: number }> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select({
    result: schema.methodologyShadowLog.result,
    direction: schema.methodologyShadowLog.direction,
    shadowProbUp: schema.methodologyShadowLog.shadowProbUp,
    brainProbUp: schema.methodologyShadowLog.brainProbUp,
    marketMidUp: schema.methodologyShadowLog.marketMidUp,
    detailJson: schema.methodologyShadowLog.detailJson,
  }).from(schema.methodologyShadowLog)
    .where(eq(schema.methodologyShadowLog.kind, "m10-signs"))
    .catch(() => [] as never[]);
  const packet = buildM10ReviewPacket(rows.map((r) => ({
    result: r.result, shadowProbUp: r.shadowProbUp, brainProbUp: r.brainProbUp,
    marketMidUp: r.marketMidUp, direction: r.direction,
    shadowAskDir: (() => {
      try {
        const d = JSON.parse(r.detailJson ?? "{}") as { shadowAskDir?: unknown };
        return typeof d.shadowAskDir === "number" ? d.shadowAskDir : null;
      } catch { return null; }
    })(),
  })));
  return { reviewDue: packet.reviewDue, pairedN: packet.pairedN };
}

const recordMinute5Flights = new WeakMap<object, Promise<{
  note: string; graded: number; voided: number; missed: number;
  direction: string | null; probDir: number | null; errors: string[];
  m10ReviewDue: boolean; m10PairedN: number;
}>>();
async function recordMinute5Inner(
  ctx: Ctx, args: { dispatchAlerts?: boolean; intervalMs?: number },
) {
  const intervalMs = args.intervalMs ?? DEFAULT_SCHEDULER_INTERVAL_MS;
  try {
    const fetchStartedAt = Date.now();
    const [snap, slow] = await Promise.all([
      fetchSnapshot(true),
      fetchSlow().catch(() => null),
    ]);
    const fetchMs = Math.max(0, Date.now() - fetchStartedAt);
    // H13: substep failures are collected, returned, and recorded on
    // the scheduler heartbeat — a tick with failures is not "ok".
    const errors: string[] = [];
    const op = async <T,>(label: string, run: () => Promise<T>, fallback: T): Promise<T> => {
      try { return await run(); } catch (e) {
        const msg = `${label}: ${e instanceof Error ? e.message : String(e)}`.slice(0, 240);
        errors.push(msg);
        console.error(`[kronos] ${msg}`);
        return fallback;
      }
    };
    const hist = await op("storeSnapshot", () => storeSnapshot(ctx, snap),
      { prevImbalance: null, points: [] as BookPoint[] });
    const brain = computeBrain(snap, hist, slow);
    const radar = brain ? radarFor(snap, brain, []) : null;
    const missed = await op("markMissedWindows", () => markMissedWindows(ctx, snap), 0);
    const note = brain
      ? await op("maybeRecord", () => maybeRecord(ctx, snap, brain, fetchMs), "record-error")
      : "no-brain";
    if (brain) await op("ensureQuietLog", () => ensureQuietLog(ctx, snap, brain), undefined);
    if (brain && radar) await op("ensureRadarLog", () => ensureRadarLog(ctx, snap, brain, radar), undefined);
    if (brain && radar) await op("ensureTauLog", () => ensureTauLog(ctx, snap, brain, radar), undefined);
    if (brain) await op("ensureMethodologyShadowLog", () => ensureMethodologyShadowLog(ctx, snap, brain), undefined);
    await op("observeQuietCounters", () => observeQuietCounters(ctx, snap, brain), undefined);
    if (brain && args.dispatchAlerts !== false) {
      await op("dispatchWindowAlerts",
        () => dispatchWindowAlerts(ctx, snap, brain, radar, note === "recorded-minute-5" || note === "recorded-late"),
        undefined);
    }
    const gradeResult = await op("gradePending",
      () => gradePending(ctx, { dispatchAlerts: args.dispatchAlerts !== false }),
      { graded: 0, voided: 0 });
    const graded = gradeResult.graded;
    const voided = gradeResult.voided;
    await op("gradeQuietLog", () => gradeQuietLog(ctx), 0);
    await op("gradeRadarLog", () => gradeRadarLog(ctx), 0);
    await op("gradeTauLog", () => gradeTauLog(ctx), 0);
    await op("gradeMethodologyShadowLog", () => gradeMethodologyShadowLog(ctx), 0);
    const m10 = await op("m10ReviewFlag", () => m10ReviewFlag(ctx), { reviewDue: false, pairedN: 0 });
    await op("syncFeedHealth", () => syncFeedHealth(ctx, snap, slow, args.dispatchAlerts !== false), undefined);
    await noteSchedulerTick(ctx, {
      ok: errors.length === 0, note, ticker: snap.market?.ticker ?? null, intervalMs,
      error: errors.length ? errors.join("; ").slice(0, 300) : null,
    }).catch(() => undefined);
    ctx.invalidateQueries();
    return { note, graded, voided, missed, direction: brain?.direction ?? null, probDir: brain?.probDir ?? null, errors, m10ReviewDue: m10.reviewDue, m10PairedN: m10.pairedN };
  } catch (error) {
    await noteSchedulerTick(ctx, {
      ok: false, intervalMs, error: error instanceof Error ? error.message : String(error),
    }).catch(() => undefined);
    throw error;
  }
}

export const Actions = {
  exportReadOnly,
  getState: defineAction({
    description: "Returns Kronos's live window, original 29-factor brain call (available factors weighted, unavailable weight 0, renormalized; radar shadow weight 0), minute-5 call state, $5 paper decision, record totals, and recent ledger rows (latest 25, current window included) with settlement proof fields; full history is paged through getHistory. Records the minute-5 call and grades settled windows opportunistically.",
    request: z.object({}),
    response: stateResponse,
    async handler(ctx) {
      return buildState(ctx);
    },
  }),

  getHistory: defineAction({
    description: "Returns one page of the full Kronos window history (newest first) with server-side filters (status, result, paper trade, flag including over-grace, date range, ticker search), totals across all history and matching filters, audit summary over all rows, lock timing summary over the matching rows, and filtered record totals including over-grace count. Pages are limited to 100 rows and use cursor+snapshot pagination (nextCursor/snapshotMaxId) so concurrent recordings cannot duplicate or skip rows; no live feed fetch.",
    request: historyRequest,
    response: historyResponse,
    async handler(ctx, args) {
      return buildHistory(ctx, args);
    },
  }),

  recordMinute5: defineAction({
    description: "Scheduled lock/grade job: records Kronos's original 29-factor brain call (available factors weighted, unavailable weight 0, renormalized; QUIET/WAIT caps confidence at 58.0 and forces NO TRADE) for the current BTC 15-minute window, marks missed settled windows, grades any settled windows, and records a scheduler heartbeat. The standalone server runs this itself on a minute-aligned timer. Paper only, no orders.",
    request: z.object({
      dispatchAlerts: z.boolean().optional(),
      intervalMs: z.number().int().min(0).max(3_600_000).optional(),
    }),
    response: z.object({ note: z.string(), graded: z.number(), voided: z.number(), missed: z.number(), direction: z.string().nullable(), probDir: z.number().nullable(), errors: z.array(z.string()), m10ReviewDue: z.boolean(), m10PairedN: z.number() }),
    async handler(ctx, args) {
      // H3: concurrent scheduler/poll ticks join one lock/grade pass.
      return singleFlight(recordMinute5Flights, ctx.db<typeof schema>(),
        () => recordMinute5Inner(ctx, args));
    }
  }),

  getPushKey: defineAction({
    description: "Returns the Space's Web Push (VAPID) public key for enabling device alerts. Creates the key pair once and stores it in the Space database.",
    request: z.object({}),
    response: z.object({ publicKey: z.string() }),
    async handler(ctx) {
      const keys = await ensureVapid(ctx);
      return { publicKey: keys.publicKey };
    },
  }),

  subscribePush: defineAction({
    description: "Registers or refreshes this device's Web Push alert subscription (endpoint, encryption keys, app URL, icon) and returns its alert preferences (minute-5 call lock, Flip risk High/Severe, Quiet Zone on/off, settled paper trades, stale-feed warnings), snooze/mute state, last delivery result, and the per-device owner token. The owner token is issued at registration (store it on the device; only its hash is kept server-side) and is required for prefs/snooze/mute/test/unsubscribe once bound. Legacy subscriptions without a token bind one on refresh when the presented keys match the stored keys.",
    request: z.object({
      endpoint: z.string().max(2000), p256dh: z.string().max(200), auth: z.string().max(100),
      openUrl: z.string().max(1000).optional(), iconUrl: z.string().max(1000).optional(),
      prefs: pushPrefsSchema.optional(),
      ownerToken: z.string().max(200).optional(),
    }),
    response: z.object({
      ok: z.boolean(), prefs: pushPrefsSchema, status: pushStatusSchema.nullable(),
      ownerToken: z.string().nullable(),
    }),
    async handler(ctx, args) {
      const endpoint = validPushEndpoint(args.endpoint);
      const openUrl = safeHttpUrl(args.openUrl) ?? "";
      const iconUrl = safeHttpUrl(args.iconUrl);
      const fallbackPrefs: PushPrefs = args.prefs ?? { minute5: true, flip: true, quiet: true, tradeSettled: true, feedHealth: true };
      const denied = { ok: false, prefs: fallbackPrefs, status: null, ownerToken: null };
      if (!endpoint || !validPushKeys(args.p256dh, args.auth)) return denied;
      if (pushActionRateLimited("subscribePush", endpoint)) return denied;
      const db = ctx.db<typeof schema>();
      await ensureVapid(ctx);
      const selectExisting = async () => (await db.select().from(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.endpoint, endpoint)).limit(1))[0];
      let existing = await selectExisting();
      if (!existing) {
        if (newRegistrationRateLimited()) return denied;
        const ownerToken = generateOwnerToken();
        const nowMs = Date.now();
        // Atomic cap: the count check lives inside the INSERT, so concurrent
        // registrations cannot race past MAX_PUSH_SUBSCRIPTIONS.
        const inserted = await db.all<{ id: number }>(sql`
          INSERT INTO push_subscriptions
            (endpoint, owner_token_hash, p256dh, auth, open_url, icon_url,
             minute5, flip, quiet, trade_settled, feed_health, created_at, updated_at)
          SELECT ${endpoint}, ${hashOwnerToken(ownerToken)}, ${args.p256dh}, ${args.auth},
                 ${openUrl}, ${iconUrl},
                 ${fallbackPrefs.minute5 ? 1 : 0}, ${fallbackPrefs.flip ? 1 : 0},
                 ${fallbackPrefs.quiet ? 1 : 0}, ${fallbackPrefs.tradeSettled ? 1 : 0},
                 ${fallbackPrefs.feedHealth ? 1 : 0}, ${nowMs}, ${nowMs}
          WHERE (SELECT COUNT(*) FROM push_subscriptions) < ${MAX_PUSH_SUBSCRIPTIONS}
          ON CONFLICT(endpoint) DO NOTHING
          RETURNING id`);
        if (inserted.length) {
          const row = await selectExisting();
          return {
            ok: true, prefs: row ? prefsFromRow(row) : fallbackPrefs,
            status: row ? pushStatusOf(row) : null, ownerToken,
          };
        }
        // Cap reached, or a concurrent subscribe inserted this endpoint first.
        existing = await selectExisting();
        if (!existing) return denied;
      }
      // Existing subscription: refresh requires the owner token once bound.
      // Legacy unbound rows bind a fresh token only when the presented
      // encryption keys match the stored keys (endpoint knowledge alone
      // cannot hijack the binding).
      let ownerToken: string | null = null;
      if (existing.ownerTokenHash) {
        if (!ownerTokenMatches(args.ownerToken, existing.ownerTokenHash)) return denied;
        ownerToken = args.ownerToken ?? null;
      } else if (args.p256dh === existing.p256dh && args.auth === existing.auth) {
        ownerToken = generateOwnerToken();
      } else {
        return denied;
      }
      if (!ownerToken) return denied;
      const prefs = args.prefs ?? prefsFromRow(existing);
      await db.update(schema.pushSubscriptions)
        .set({
          p256dh: args.p256dh, auth: args.auth,
          ownerTokenHash: hashOwnerToken(ownerToken),
          openUrl: openUrl || existing.openUrl, iconUrl: iconUrl ?? existing.iconUrl,
          minute5: prefs.minute5 ? 1 : 0, flip: prefs.flip ? 1 : 0, quiet: prefs.quiet ? 1 : 0,
          tradeSettled: prefs.tradeSettled ? 1 : 0, feedHealth: prefs.feedHealth ? 1 : 0,
          updatedAt: new Date(),
        })
        .where(eq(schema.pushSubscriptions.id, existing.id));
      const updated = await selectExisting();
      return {
        ok: true, prefs: updated ? prefsFromRow(updated) : prefs,
        status: updated ? pushStatusOf(updated) : null, ownerToken,
      };
    },
  }),

  updatePushPrefs: defineAction({
    description: "Updates this device's alert preferences (minute-5 call lock, Flip risk High/Severe, Quiet Zone on/off, settled paper trades, stale-feed warnings) for an existing push subscription. Returns ok=false when the subscription is not registered.",
    request: z.object({ endpoint: z.string().max(2000), prefs: pushPrefsSchema, ownerToken: z.string().max(200).optional() }),
    response: z.object({ ok: z.boolean(), prefs: pushPrefsSchema, status: pushStatusSchema.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const endpoint = validPushEndpoint(args.endpoint) ?? args.endpoint;
      const selectExisting = async () => (await db.select().from(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.endpoint, endpoint)).limit(1))[0];
      if (pushActionRateLimited("updatePushPrefs", endpoint)) return { ok: false, prefs: args.prefs, status: null };
      const existing = await selectExisting();
      if (!existing || !pushAuthorized(existing, args.ownerToken)) return { ok: false, prefs: args.prefs, status: null };
      await db.update(schema.pushSubscriptions)
        .set({
          minute5: args.prefs.minute5 ? 1 : 0, flip: args.prefs.flip ? 1 : 0, quiet: args.prefs.quiet ? 1 : 0,
          tradeSettled: args.prefs.tradeSettled ? 1 : 0, feedHealth: args.prefs.feedHealth ? 1 : 0,
          updatedAt: new Date(),
        })
        .where(eq(schema.pushSubscriptions.id, existing.id));
      const updated = await selectExisting();
      return { ok: true, prefs: updated ? prefsFromRow(updated) : args.prefs, status: updated ? pushStatusOf(updated) : null };
    },
  }),

  unsubscribePush: defineAction({
    description: "Removes this device's Web Push alert subscription. No more notifications are sent to it.",
    request: z.object({ endpoint: z.string().max(2000), ownerToken: z.string().max(200).optional() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const endpoint = validPushEndpoint(args.endpoint) ?? args.endpoint;
      if (pushActionRateLimited("unsubscribePush", endpoint)) return { ok: false };
      const existing = (await db.select().from(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.endpoint, endpoint)).limit(1))[0];
      if (!existing) return { ok: true };
      if (!pushAuthorized(existing, args.ownerToken)) return { ok: false };
      await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, existing.id));
      return { ok: true };
    },
  }),

  getPushStatus: defineAction({
    description: "Returns this device's push preferences, active snooze and current-window mute, and last delivery result. Returns ok=false when the subscription is not registered.",
    request: z.object({ endpoint: z.string().max(2000), ownerToken: z.string().max(200).optional() }),
    response: z.object({ ok: z.boolean(), status: pushStatusSchema.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const endpoint = validPushEndpoint(args.endpoint) ?? args.endpoint;
      if (pushActionRateLimited("getPushStatus", endpoint)) return { ok: false, status: null };
      const sub = (await db.select().from(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.endpoint, endpoint)).limit(1))[0];
      return sub && pushAuthorized(sub, args.ownerToken)
        ? { ok: true, status: pushStatusOf(sub) } : { ok: false, status: null };
    },
  }),

  snoozePush: defineAction({
    description: "Snoozes all push alerts for this device for the given minutes (0 clears the snooze). Test alerts still work.",
    request: z.object({ endpoint: z.string().max(2000), minutes: z.number().int().min(0).max(10080), ownerToken: z.string().max(200).optional() }),
    response: z.object({ ok: z.boolean(), status: pushStatusSchema.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const endpoint = validPushEndpoint(args.endpoint) ?? args.endpoint;
      const selectExisting = async () => (await db.select().from(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.endpoint, endpoint)).limit(1))[0];
      if (pushActionRateLimited("snoozePush", endpoint)) return { ok: false, status: null };
      const existing = await selectExisting();
      if (!existing || !pushAuthorized(existing, args.ownerToken)) return { ok: false, status: null };
      const snoozeUntil = args.minutes > 0 ? new Date(Date.now() + args.minutes * 60_000) : null;
      await db.update(schema.pushSubscriptions)
        .set({ snoozeUntil, updatedAt: new Date() })
        .where(eq(schema.pushSubscriptions.id, existing.id));
      const updated = await selectExisting();
      return { ok: true, status: updated ? pushStatusOf(updated) : null };
    },
  }),

  mutePushWindow: defineAction({
    description: "Mutes live alerts and the settlement alert for one ticker on this device (empty ticker clears the mute).",
    request: z.object({ endpoint: z.string().max(2000), ticker: z.string().max(100), ownerToken: z.string().max(200).optional() }),
    response: z.object({ ok: z.boolean(), status: pushStatusSchema.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const endpoint = validPushEndpoint(args.endpoint) ?? args.endpoint;
      const selectExisting = async () => (await db.select().from(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.endpoint, endpoint)).limit(1))[0];
      if (pushActionRateLimited("mutePushWindow", endpoint)) return { ok: false, status: null };
      const existing = await selectExisting();
      if (!existing || !pushAuthorized(existing, args.ownerToken)) return { ok: false, status: null };
      const mutedTicker = args.ticker.trim() ? args.ticker.trim() : null;
      await db.update(schema.pushSubscriptions)
        .set({ mutedTicker, updatedAt: new Date() })
        .where(eq(schema.pushSubscriptions.id, existing.id));
      const updated = await selectExisting();
      return { ok: true, status: updated ? pushStatusOf(updated) : null };
    },
  }),

  sendTestPush: defineAction({
    description: "Sends one test Web Push notification to this device's subscription only (ignores alert preferences, snooze and mute and does not log a window alert), retries one failed send, and saves the delivery result.",
    request: z.object({ endpoint: z.string().max(2000), ownerToken: z.string().max(200).optional() }),
    response: z.object({ ok: z.boolean(), message: z.string(), status: pushStatusSchema.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const endpoint = validPushEndpoint(args.endpoint) ?? args.endpoint;
      if (pushActionRateLimited("sendTestPush", endpoint)) {
        return { ok: false, message: "Too many test alerts. Wait a minute and try again.", status: null };
      }
      const sub = (await db.select().from(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.endpoint, endpoint)).limit(1))[0];
      if (!sub || !pushAuthorized(sub, args.ownerToken)) return { ok: false, message: "This device's subscription was not found. Turn alerts off, then on again.", status: null };
      const keys = await ensureVapid(ctx);
      const payload: PushPayload = {
        title: "Kronos · Test alert",
        body: "Push alerts work on this device.",
        tag: `kronos-test-${Date.now()}`,
      };
      const res = await deliverPush(ctx, sub, payload, keys, "test");
      if (res.gone) {
        return { ok: false, message: "This device's subscription has expired. Turn alerts off, then on again.", status: null };
      }
      const current = (await db.select().from(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.id, sub.id)).limit(1))[0];
      const status = current ? pushStatusOf(current) : null;
      if (!res.ok) {
        return { ok: false, message: res.status === 0
          ? "The push service did not answer after one retry. Check the connection and try again."
          : `The push service refused the test alert after one retry (HTTP ${res.status}).`, status };
      }
      return { ok: true, message: "Test alert sent. Check this device's notifications.", status };
    },
  }),
} satisfies ActionsModule;
