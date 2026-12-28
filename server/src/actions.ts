// Kronos — paper-only BTC 15-minute analyzer.
// BRAIN: the original 29 ranked factors in FACTORS below, and nothing
// else. Available factors weighted, unavailable weight 0, labeled, never
// invented, renormalized transparently. The 29-factor probability IS the
// call everywhere (cockpit, flip risk, edge/NO TRADE gates, minute-5
// recording/grading); the Quiet Zone cap (58.0 + NO TRADE) applies on top.
// Extreme Equation v2 was REMOVED completely on 2026-12-26 at the owner's
// direction — no blend, no chart/ensemble/settlement/flip components in
// the call. Windows recorded under it keep brain_version='extreme-v2'
// plus their stored component breakdown, preserved and separately tagged,
// never rewritten or regraded; new rows carry brain_version='kronos29'.
//
// Data-integrity batch K-BUG-01..04 (owner-approved 2026-12-27, prospective
// only; brain equation/weights/coefficients/Quiet cap/factor definitions
// unchanged, identical clean inputs -> identical probabilities):
// 01 non-finite external values are rejected at ingestion and a non-finite
//    factor score becomes UNAVAILABLE weight 0, never available/invented.
// 02 current market must satisfy open_time <= now < close_time with finite
//    floor_strike > 0 in the KXBTC15M series; no expired/future substitute.
// 03 recording floor: >=2 fresh constituents, >=60 candles with last candle
//    <=360s old and >=30 returns in the last 60, available base weight >=75
//    of 110.5. Below floor: display labeled degraded, nothing recorded
//    (missed row + reason only once eligibility has ended).
// 04 spot median includes only constituents with known age <=30s; stale or
//    unknown-age constituents are excluded and labeled, never silently fresh.
// Radar suite (Flip/Lens/Weather/Scalp/Shadow12/Tau_eff) is shadow/display
// weight 0 only — it never moves the call, $5 book, or graded record.
// K-BUG-05 coverage-scaled adjScore shadow (owner-approved 2026-12-27,
// recommendation A): adjScore scaled by available non-factor-1 base
// weight fraction, otherwise identical equation/inputs, logged per
// recorded window (coverage_shadow_log) and paired-Brier-graded vs the
// live kronos29 primary cohort + market. Weight 0 — never changes the
// live probability, call, Quiet, trade, record, grading, or headline.
// Promotion needs evidence + separate owner approval + a new brain
// version; pre-registration in DATA-PLAN.md.
// Batch 4 shadows (owner-authorized 2026-12-27, spec section 3, Space
// only, paper only, weight 0): TWO separable shadows, each with its
// own identity/version, storage, aggregates, and display, recorded
// prospectively in the same pass/instant as the recorded window,
// immutable, graded on official settlement only, paired Brier vs
// live brain + market on identical windows, promotion never
// automatic (3a: 200 paired; 3b: 100 interim / 200 promotion, each
// beating brain + market after fees + owner approval + new era).
//  3a factor16 market-free (factor16-shadow-v1): same 29 legs,
//     equation, and inputs; factor 16 removed (unavailable, weight
//     0, adjustment renormalizes over remaining available weight —
//     the live coverage semantics, nothing beyond it); coverage
//     reported identical to live; live Quiet state/cap 58 identical.
//     Difference from live attributes to factor 16 alone.
//  3b factor4/coverage (factor4-coverage-shadow-v1): factor-4 decay
//     only vs a genuinely-prior stored snapshot (distinct identity,
//     age 45-300s at brain as-of; self-comparison impossible), else
//     shadow factor 4 unavailable weight 0; adjScore divides by
//     total non-factor-1 weight 96.5 (NO coverage renormalization),
//     coverage reported, floor = shadow available base weight >= 75
//     (below: shadow unavailable, recorded as such, never invented);
//     factor 16 + Quiet identical to live. Reconciled with K-BUG-05:
//     no-renorm adjScore equals adjScore x coverage given identical
//     scores, so 3b differs from that shadow only via genuine-prior
//     factor 4 — separate logs/aggregates, never pooled/double-
//     counted. Neither shadow moves the live kronos29 probability,
//     call, Quiet, $5 book, record, cohort, or headline.
// Batch 1 record integrity (owner-approved 2026-12-27, NEW-02 +
// K-BUG-03 denominator): quiet/radar/coverage shadow aggregates count
// ONLY the current shadow-definition version (older/null-version rows
// are counted separately as excluded, never pooled); missed windows
// are reconciled from actually-observed Kalshi markets (current window
// at eligibility end, plus the settled-market list after close) so the
// denominator is complete without inventing windows or reasons; every
// grade update is result-IS-NULL guarded and verifies the returned
// ticker matches before counting. Brain/Quiet cap/history unchanged.
// Batch 2 freshness fail-closed (owner-approved 2026-12-27 16:23 EST):
// a verdict-only freshness gate forces STALE — WAIT / NO TRADE when
// the snapshot is >45s old at verdict/receipt, the Coinbase book or
// Kalshi quote is crossed, the Coinbase tape's newest print is >120s
// old, candle recency breaches the 360s floor (incl. Kraken/ETH legs
// still scoring), a present slow leg (liquidations/stablecoin/whale/
// RSS/GDELT) is older than its validity bound at use time, or the
// data-quality floor fails. DISCLOSED LIMIT: making crossed/stale
// inputs factor-UNAVAILABLE would move live probabilities, so factor
// scores/weights, the 29-factor equation, direction, Quiet cap 58.0,
// shadow definitions, and history are ALL unchanged — only the paper
// verdict (display + recorded trade/stake) is gated. A gated window
// still records its direction/probability above the quality floor
// with trade=0; NO TRADE never means no call.
// Batch 3 performance (owner-approved 2026-12-27 16:44 EST): performance
// only — single-flight/coalescing (state builds, identical upstream
// fetches, per-ticker grade fetches), completion-stamped cache TTLs with
// true data as-of preserved (snapshot cache stamped at completion, age
// still measured from snap.at so the Batch 2 freshness gate fires
// identically), SQL-aggregate fingerprint cache for the record/shadow
// aggregate sections (recomputed verbatim whenever any app write —
// insert or grade — changes the fingerprint), narrow column selects,
// parallel independent reads, compute-once radar/Weather per exact
// input set, additive indexes (drizzle/0013), and client memo/clock
// isolation. Same inputs -> identical probabilities (capped/uncapped),
// verdicts, aggregates, and history; brain/Quiet cap/gates untouched.
// Methodology A batch (owner-approved 2026-12-28, decisions file
// kronos-methodology-decisions-2026-12-28.txt; Space canonical only,
// GitHub separate): M5 lifetime aggregates (no 2,000/4,000 roll-off;
// one labeled Brier definition, 4dp, identical windows for paired
// series); M8 HMM likelihood underflow -> factor 10 UNAVAILABLE
// weight 0, chop null, Quiet fail-closed WAIT (cap 58 unchanged);
// M9 settlement-shaped shadow weight 0 (separate log/aggregate/
// display); M10 verified Coinbase trade side is MAKER side (live
// factors 5/13/15/17 + buyers% inverted — live brain unchanged by
// M10, corrections in signcheck shadow weight 0 only, incl.
// word-boundary RSS tone; factor-16 double-count stays 3a); M18
// canonical server-side Quiet counters (validated, replace device-
// observed); L1 exact-compare direction (49.96% = DOWN 50.0 display
// half-up); L2 integer contracts with fees rounded up per walked
// Kalshi book level. Prospective new era brain_version
// 'kronos29-methA' from the first window recorded after deploy;
// prior cohorts (original/extreme-v2/kronos29) preserved separate,
// never pooled, history never rewritten. Shadow definition versions
// bumped where the live comparator changed so evidence never pools
// across the era boundary. Paper only.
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
import { and, asc, count, desc, eq, isNull, lt, max, sql } from "drizzle-orm";
import * as schema from "./schema";
import { computeRadar, RADAR_SHADOW_VERSION, type KalshiNear, type Radar } from "./radar";
import { exportReadOnly } from "./exportReadOnly";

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
// clamp(NaN) stays NaN by design (K-BUG-01): callers that accept a score
// must finite-check it (factor set() converts non-finite to UNAVAILABLE);
// clamp never silently invents a bound value for malformed input.
const clamp = (x: number, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, x));
// Finite-number ingestion guard (K-BUG-01): only real numbers / numeric
// strings count; null/boolean/array/object/NaN/Infinity become null.
function numOrNull(v: unknown): number | null {
  if (typeof v !== "number" && typeof v !== "string") return null;
  if (typeof v === "string" && v.trim() === "") return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}
const posOrNull = (v: unknown): number | null => {
  const n = numOrNull(v);
  return n != null && n > 0 ? n : null;
};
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
const r1 = (x: number) => Math.round(x * 10) / 10;
// L1 (Methodology A): display rounding is half-up to one decimal;
// direction is decided on the EXACT unrounded probability, never on
// the rounded display value (raw 49.96% is DOWN, displayed 50.0).
const displayHalfUp1 = (x: number) => Math.floor(x * 10 + 0.5) / 10;
const exactDirection = (probUpExact: number): "UP" | "DOWN" =>
  probUpExact >= 50 ? "UP" : "DOWN";
// M5 one Brier definition: mean((pUP/100 - outcome)^2), outcome
// UP=1 / DOWN=0, on the stated probability series; paired series
// use identical graded windows. Reported to 4 decimals everywhere.
const BRIER_DEFINITION =
  "Brier = mean((pUP/100 - outcome)^2), outcome UP=1/DOWN=0, on the stated series; paired series on identical graded windows (4dp)";
function brierMean<T extends { result: string | null }>(
  rowsIn: T[], pick: (r: T) => number | null,
): number | null {
  const usable = rowsIn.filter((r) => r.result && pick(r) != null && isFinite(pick(r) ?? NaN));
  return usable.length
    ? Math.round((usable.reduce((a, r) => a + ((pick(r) ?? 50) / 100 - (r.result === "UP" ? 1 : 0)) ** 2, 0) / usable.length) * 10000) / 10000
    : null;
}
const fmt$ = (x: number) => "$" + x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Server logging (K-BUG-16): scope + error message only — never payloads,
// keys, or secrets (there are none; all feeds are keyless public).
function logErr(scope: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`[kronos] ${scope} failed: ${msg.slice(0, 300)}`);
}

// Response-size caps (K-BUG-17) sized well above legitimate payloads
// (Deribit all-options / DeFiLlama stablecoins are the largest JSON legs).
const MAX_JSON_BYTES = 8_000_000;
const MAX_TEXT_BYTES = 2_000_000;
// Per-host 429 backoff (K-BUG-14): honor Retry-After (capped), else 30s.
const hostBackoffUntil = new Map<string, number>();
function hostOf(url: string): string {
  try { return new URL(url).host; } catch { return url; }
}
function noteRateLimit(url: string, res: Response): void {
  if (res.status !== 429) return;
  const ra = Number(res.headers.get("retry-after"));
  const waitMs = isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 120_000) : 30_000;
  hostBackoffUntil.set(hostOf(url), Date.now() + waitMs);
  console.error(`[kronos] ${hostOf(url)} rate-limited (429); backing off ${Math.round(waitMs / 1000)}s`);
}
function inBackoff(url: string): boolean {
  const until = hostBackoffUntil.get(hostOf(url)) ?? 0;
  if (until <= Date.now()) {
    // Retention (Batch 3): expired backoff entries are pruned on read
    // so the map holds only currently-backed-off hosts.
    if (until) hostBackoffUntil.delete(hostOf(url));
    return false;
  }
  return true;
}

// Single-flight coalescing (Batch 3): concurrent callers with the same
// key share one in-flight promise instead of duplicating the work
// (upstream fetch, state build, grade fetch). The entry is removed on
// settle — this is never a TTL cache, so no caller can receive a
// result older than the build/fetch it joined, and freshness ages
// (measured from the data's own as-of) are unchanged.
function coalesce<K, V>(inFlight: Map<K, Promise<V>>, key: K, fn: () => Promise<V>): Promise<V> {
  const existing = inFlight.get(key);
  if (existing) return existing;
  const p = fn().finally(() => {
    if (inFlight.get(key) === p) inFlight.delete(key);
  });
  inFlight.set(key, p);
  return p;
}

const jsonInFlight = new Map<string, Promise<any | null>>();
const textInFlight = new Map<string, Promise<string | null>>();
// Identical URL+timeout fetches coalesce (Batch 3): concurrent polls,
// the minute-5 cron, and the five graders share one upstream request
// per URL instead of stampeding providers into 429s. Sequential
// callers still fetch fresh — no response is cached here.
async function getJson(url: string, timeoutMs = 7000): Promise<any | null> {
  return coalesce(jsonInFlight, `${timeoutMs}|${url}`, () => getJsonInner(url, timeoutMs));
}
// Streaming size cap (Batch 3): read the body in chunks and abort as
// soon as the decoded length passes the cap, instead of downloading
// the whole oversized payload first. Accept/reject is identical to
// the previous post-download length check (same cap, same null);
// only the wasted download/memory is gone.
async function readCappedText(res: Response, maxLen: number): Promise<string | null> {
  if (!res.body) {
    const text = await res.text();
    return text.length > maxLen ? null : text;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (text.length > maxLen) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
  }
  text += decoder.decode();
  return text.length > maxLen ? null : text;
}

async function getJsonInner(url: string, timeoutMs: number): Promise<any | null> {
  if (inBackoff(url)) return null;
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "Kronos-paper-analyzer/1.0", accept: "application/json" },
    });
    if (!res.ok) { noteRateLimit(url, res); return null; }
    const text = await readCappedText(res, MAX_JSON_BYTES);
    if (text == null) {
      console.error(`[kronos] oversized JSON from ${hostOf(url)} (>${MAX_JSON_BYTES} chars, aborted early) — treated unavailable`);
      return null;
    }
    try { return JSON.parse(text); } catch { return null; }
  } catch {
    return null;
  }
}

async function getText(url: string, timeoutMs = 9000): Promise<string | null> {
  return coalesce(textInFlight, `${timeoutMs}|${url}`, () => getTextInner(url, timeoutMs));
}
async function getTextInner(url: string, timeoutMs: number): Promise<string | null> {
  if (inBackoff(url)) return null;
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "Kronos-paper-analyzer/1.0", accept: "application/rss+xml, application/xml, text/xml" },
    });
    if (!res.ok) { noteRateLimit(url, res); return null; }
    const text = await readCappedText(res, MAX_TEXT_BYTES);
    if (text == null) {
      console.error(`[kronos] oversized text from ${hostOf(url)} (>${MAX_TEXT_BYTES} chars, aborted early) — treated unavailable`);
      return null;
    }
    return text;
  } catch {
    return null;
  }
}

type Candle = { t: number; low: number; high: number; open: number; close: number; vol: number };
// Every candle field finite-checked (K-BUG-01): a malformed time/OHLC/vol
// drops the candle instead of poisoning returns, sigma, or toISOString.
function validCandle(c: Candle): boolean {
  return isFinite(c.t) && c.t > 0
    && [c.low, c.high, c.open, c.close].every((v) => isFinite(v) && v > 0)
    && isFinite(c.vol) && c.vol >= 0 && c.high >= c.low;
}
function cbCandles(raw: any): Candle[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c: any) => Array.isArray(c))
    .slice(-1000)
    .map((c: any[]) => ({ t: Number(c[0]) * 1000, low: Number(c[1]), high: Number(c[2]), open: Number(c[3]), close: Number(c[4]), vol: Number(c[5]) }))
    .filter(validCandle)
    .sort((a, b) => a.t - b.t);
}
// Candle-return validation (K-BUG-19, owner-approved Batch A
// 2026-12-27): a return counts only between two complete, exactly
// 60s-spaced candles. Gaps (dt > 60s), duplicates/out-of-order
// (dt <= 0), and the still-forming partial last candle
// (t + 60s > asOf) are excluded — never scaled, interpolated, or
// treated as a full minute. For a clean, complete, evenly spaced
// series the output is identical to the pre-fix returns().
function returns(c: Candle[], asOfMs: number): number[] {
  const out: number[] = [];
  for (let i = 1; i < c.length; i++) {
    const prev = c[i - 1], cur = c[i];
    if (!prev || !cur) continue;
    if (cur.t - prev.t !== 60_000) continue;
    if (cur.t + 60_000 > asOfMs) continue; // partial candle, not a full minute
    if (prev.close > 0 && cur.close > 0) out.push(Math.log(cur.close / prev.close));
  }
  return out;
}
// Sigma sanity bound (K-BUG-19): sigma1m above 2%/min sustained over
// the last 60 returns is not a plausible BTC minute-vol regime — it
// means a bad print or corrupt candle series. Sigma is marked
// degraded via the recording floor (quality reason), never clamped
// to an invented value; display continues labeled degraded.
const SIGMA1M_MAX = 0.02;

// ---------- live snapshot ----------
type Snapshot = {
  // Brain as-of (K-BUG-18): when the feed fetch began. Every brain
  // input was requested at this instant; recording/stratum
  // boundaries are evaluated against `at`, never against a later
  // wall-clock write time, so a pre-minute-5 brain can never be
  // recorded as a minute-5 call. `completedAt` is when the last
  // feed (incl. the sequential orderbook) landed.
  at: number;
  completedAt: number;
  market: any | null;
  settled: any[];
  // included = in the spot median (known age <=30s, K-BUG-04); excluded
  // constituents stay listed with their reason, never silently fresh.
  spots: { name: string; price: number; ageSec: number | null; included: boolean; excludeReason: string | null }[];
  spot: number;
  candles: Candle[];
  ethCandles: Candle[];
  krakenCandles: Candle[];
  book: { bids: [number, number][]; asks: [number, number][] } | null;
  trades: { side: string; size: number; price: number; time: number }[];
  krakenTrades: { side: string; size: number }[];
  okxTrades: { side: string; size: number }[];
  perp: number | null;
  funding: number | null;
  oiUsd: number | null;
  longShort: number | null;
  dvol: number | null;
  options: { strike: number; oi: number; iv: number }[];
  kalshiNear: KalshiNear;
  // L2 walked-book levels (Methodology A): executable ask levels per
  // side derived from the Kalshi orderbook bids (buy YES walks NO
  // bids at 1-price; buy NO walks YES bids at 1-price), cheapest
  // first, integer contract sizes. Null when the book is unavailable
  // — the paper book then falls back to the single best ask level,
  // labeled in the decision reason, never invented depth.
  kalshiAskLevels: { yes: { price: number; size: number }[]; no: { price: number; size: number }[] } | null;
  errors: string[];
};

let cache: { at: number; snap: Snapshot } | null = null;
let snapInFlight: Promise<Snapshot> | null = null;

// Single-flight (K-BUG-14): concurrent polls + the 1-minute cron share one
// 19-feed fetch instead of stampeding providers into 429s. A forced caller
// joining an in-flight fetch gets a snapshot started moments ago.
// Current-market test (K-BUG-02): the exact BTC 15m series, finite
// floor_strike > 0, valid open < close, and open <= now < close. An
// expired or future market is never substituted for the current window.
function isCurrentMarket(m: any, now: number): boolean {
  if (!m || typeof m !== "object") return false;
  if (typeof m.ticker !== "string" || !m.ticker.startsWith("KXBTC15M-")) return false;
  if (m.event_ticker != null && !(typeof m.event_ticker === "string" && m.event_ticker.startsWith("KXBTC15M-"))) return false;
  if (m.series_ticker != null && m.series_ticker !== "KXBTC15M") return false;
  const floor = posOrNull(m.floor_strike);
  const openMs = new Date(m.open_time).getTime();
  const closeMs = new Date(m.close_time).getTime();
  return floor != null && isFinite(openMs) && isFinite(closeMs)
    && openMs < closeMs && openMs <= now && now < closeMs;
}

async function fetchSnapshot(force = false): Promise<Snapshot> {
  // A cached snapshot whose window has closed is never served as current
  // (K-BUG-02): refetch so the next window (or an honest gap) shows.
  if (!force && cache && Date.now() - cache.at < 8000
    && (!cache.snap.market || isCurrentMarket(cache.snap.market, Date.now()))) return cache.snap;
  if (!snapInFlight) {
    snapInFlight = fetchSnapshotInner().finally(() => { snapInFlight = null; });
  }
  return snapInFlight;
}

async function fetchSnapshotInner(): Promise<Snapshot> {
  const now = Date.now();
  const dvolStart = now - 26 * 3600_000;
  const [
    kalshiOpen, kalshiSettled, cbTick, krTick, bsTick, gmTick,
    cbCand, ethCand, krCand, cbBook, cbTrades, krTrades,
    okxTick, okxFund, okxOi, okxLs, okxTrades, deribitOpts, deribitDvol,
  ] = await Promise.all([
    getJson("https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXBTC15M&status=open&limit=5"),
    getJson("https://api.elections.kalshi.com/trade-api/v2/markets?series_ticker=KXBTC15M&status=settled&limit=6"),
    getJson("https://api.exchange.coinbase.com/products/BTC-USD/ticker"),
    getJson("https://api.kraken.com/0/public/Ticker?pair=XBTUSD"),
    getJson("https://www.bitstamp.net/api/v2/ticker/btcusd/"),
    getJson("https://api.gemini.com/v1/pubticker/btcusd"),
    getJson("https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=60"),
    getJson("https://api.exchange.coinbase.com/products/ETH-USD/candles?granularity=60"),
    getJson(`https://api.kraken.com/0/public/OHLC?pair=XBTUSD&interval=1&since=${Math.floor((now - 4 * 3600_000) / 1000)}`),
    getJson("https://api.exchange.coinbase.com/products/BTC-USD/book?level=2"),
    getJson("https://api.exchange.coinbase.com/products/BTC-USD/trades?limit=300"),
    getJson("https://api.kraken.com/0/public/Trades?pair=XBTUSD"),
    getJson("https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT-SWAP"),
    getJson("https://www.okx.com/api/v5/public/funding-rate?instId=BTC-USDT-SWAP"),
    getJson("https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=BTC-USDT-SWAP"),
    getJson("https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=BTC&period=5m"),
    getJson("https://www.okx.com/api/v5/market/trades?instId=BTC-USDT-SWAP&limit=100"),
    getJson("https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option"),
    getJson(`https://www.deribit.com/api/v2/public/get_volatility_index_data?currency=BTC&start_timestamp=${dvolStart}&end_timestamp=${now}&resolution=3600`),
  ]);

  // No identical-URL settled retry (K-BUG-14): one attempt per snapshot;
  // a failed leg is labeled unavailable, never hammered.
  const settledRaw = kalshiSettled;
  const errors: string[] = [];
  const markets: any[] = Array.isArray(kalshiOpen?.markets) ? kalshiOpen.markets : [];
  // Only a market that is open right now qualifies (K-BUG-02) — no
  // close+60s grace, no future window displayed as current. If none
  // qualifies the gap is labeled, never masked by substitution.
  const market = markets
    .filter((m) => isCurrentMarket(m, now))
    .sort((a, b) => new Date(a.close_time).getTime() - new Date(b.close_time).getTime())[0] ?? null;
  if (!market) {
    errors.push(kalshiOpen == null
      ? "Kalshi open-market fetch unavailable — no current window, nothing substituted"
      : "No current KXBTC15M window (open ≤ now < close, finite strike) — expired/future markets are not substituted");
  }
  // Kalshi near-market book for Flip/Scalp Radar shadows (weight 0).
  // Near = within 10c of best bid; failure -> null, labeled unavailable.
  let kalshiNear: KalshiNear = null;
  let kalshiAskLevels: Snapshot["kalshiAskLevels"] = null;
  if (market?.ticker) {
    const obRaw = await getJson(`https://api.elections.kalshi.com/trade-api/v2/markets/${market.ticker}/orderbook`, 6000);
    const ob = obRaw?.orderbook_fp ?? obRaw?.orderbook ?? null;
    if (ob) {
      // Unit detection (K-BUG-43): legacy levels may be cents, not
      // dollars. If the median raw price is > 1.5 the book is in cents
      // and is converted; zero valid levels on both sides means the
      // near book is UNAVAILABLE (null), never real zero depth.
      const levels = (lv: any) => {
        const raw = (Array.isArray(lv) ? lv : [])
          .slice(0, 1000)
          .map((l: any) => ({ price: parseFloat(l?.[0]), size: parseFloat(l?.[1]) }))
          .filter((l: any) => isFinite(l.price) && isFinite(l.size) && l.price > 0 && l.size > 0);
        const sorted = raw.map((l: any) => l.price).sort((a: number, b: number) => a - b);
        const medianPrice = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
        const scale = medianPrice > 1.5 ? 0.01 : 1;
        return raw
          .map((l: any) => ({ price: l.price * scale, size: l.size }))
          .filter((l: any) => l.price > 0.005 && l.price < 0.995);
      };
      const yes = levels(ob.yes_dollars ?? ob.yes);
      const no = levels(ob.no_dollars ?? ob.no);
      const bestOf = (lv: { price: number; size: number }[]) =>
        lv.reduce((a, l) => Math.max(a, l.price), 0);
      const near = (lv: { price: number; size: number }[]) => {
        if (!lv.length) return 0;
        const best = bestOf(lv);
        return Math.round(lv.filter((l) => l.price >= best - 0.10).reduce((a, l) => a + l.size, 0));
      };
      const wall = (lv: { price: number; size: number }[]) => {
        if (!lv.length) return null;
        const best = bestOf(lv);
        let top: { price: number; size: number } | null = null;
        for (const l of lv) {
          if (l.price < best - 0.10) continue;
          if (!top || l.size > top.size) top = l;
        }
        return top ? { priceCents: Math.round(top.price * 1000) / 10, size: Math.round(top.size) } : null;
      };
      const yesNear = near(yes), noNear = near(no);
      // L2: executable ask levels. Kalshi book levels are bids:
      // buying YES lifts NO bids (ask = 1 - noBid), buying NO lifts
      // YES bids (ask = 1 - yesBid). Cheapest ask first; sizes are
      // floored to whole contracts (fractional depth never fills a
      // fractional contract).
      const askLevelsFrom = (bids: { price: number; size: number }[]) => bids
        .map((l) => ({ price: Math.round((1 - l.price) * 10000) / 10000, size: Math.floor(l.size) }))
        .filter((l) => l.price > 0.005 && l.price < 0.995 && l.size >= 1)
        .sort((a, b) => a.price - b.price)
        .slice(0, 50);
      const yesAskLevels = askLevelsFrom(no);
      const noAskLevels = askLevelsFrom(yes);
      kalshiAskLevels = yesAskLevels.length || noAskLevels.length
        ? { yes: yesAskLevels, no: noAskLevels } : null;
      kalshiNear = yes.length + no.length === 0 ? null : {
        yesNear, noNear,
        imbalance: yesNear + noNear > 0 ? (yesNear - noNear) / (yesNear + noNear) : null,
        yesWall: wall(yes), noWall: wall(no),
      };
    }
  }

  // Constituent ages (K-BUG-04): every venue is age-bound from a source
  // timestamp — Coinbase ticker time, Bitstamp timestamp, Kraken's last
  // trade time (its ticker carries none). Gemini pubticker has no
  // last-trade timestamp (volume.timestamp is minute-bucketed), so its
  // age is honestly unknown. Only known age <=30s (factor 9's frozen
  // stale threshold) enters the spot median; stale/unknown-age prices
  // are excluded and labeled, never treated as fresh.
  const krTrAll: any[] = Array.isArray(krTrades?.result?.XXBTZUSD) ? krTrades.result.XXBTZUSD : [];
  const krLastTradeSec = krTrAll.length ? numOrNull(krTrAll[krTrAll.length - 1]?.[2]) : null;
  const spots: Snapshot["spots"] = [];
  const pushSpot = (name: string, price: any, tsMs: number | null) => {
    const p = posOrNull(price);
    if (p == null) return;
    // A source timestamp far in the future is not proof of freshness.
    const ageSec = tsMs != null && isFinite(tsMs) && tsMs <= now + 10_000
      ? Math.max(0, (now - tsMs) / 1000) : null;
    const included = ageSec != null && ageSec <= 30;
    spots.push({
      name, price: p, ageSec, included,
      excludeReason: included ? null
        : ageSec == null ? "age unknown — excluded from spot median, never assumed fresh"
        : `stale ${Math.floor(ageSec)}s (>30s) — excluded from spot median`,
    });
  };
  pushSpot("Coinbase", cbTick?.price, cbTick?.time ? new Date(cbTick.time).getTime() : null);
  pushSpot("Kraken", krTick?.result?.XXBTZUSD?.c?.[0], krLastTradeSec != null ? krLastTradeSec * 1000 : null);
  pushSpot("Bitstamp", bsTick?.last, bsTick?.timestamp ? Number(bsTick.timestamp) * 1000 : null);
  pushSpot("Gemini", gmTick?.last, null);
  const freshSpots = spots.filter((s) => s.included);
  if (freshSpots.length < 3) {
    const excluded = spots.filter((s) => !s.included).map((s) => `${s.name} (${s.excludeReason})`);
    errors.push(`Spot constituents degraded: ${freshSpots.length} fresh in median${excluded.length ? `; excluded ${excluded.join(", ")}` : ""}`);
  }

  const krRaw: any[] = Array.isArray(krCand?.result?.XXBTZUSD) ? krCand.result.XXBTZUSD.slice(-1000) : [];
  const krakenCandles: Candle[] = krRaw.filter((c: any) => Array.isArray(c)).map((c: any[]) => ({
    t: Number(c[0]) * 1000, open: Number(c[1]), high: Number(c[2]), low: Number(c[3]), close: Number(c[4]), vol: Number(c[6]),
  })).filter(validCandle).sort((a, b) => a.t - b.t);

  // Book/trade fields finite-checked (K-BUG-01): malformed levels/prints
  // are dropped; an empty side means the book is unavailable, not zero.
  const bookSide = (lv: any): [number, number][] => (Array.isArray(lv) ? lv : [])
    .slice(0, 200)
    .map((l: any) => [posOrNull(l?.[0]), numOrNull(l?.[1])] as [number | null, number | null])
    .filter((l): l is [number, number] => l[0] != null && l[1] != null && l[1] > 0);
  const bookBids = bookSide(cbBook?.bids), bookAsks = bookSide(cbBook?.asks);
  const book = bookBids.length && bookAsks.length ? { bids: bookBids, asks: bookAsks } : null;

  const trades = Array.isArray(cbTrades)
    ? cbTrades.slice(0, 300)
      .map((t: any) => ({ side: String(t?.side), size: posOrNull(t?.size), price: posOrNull(t?.price), time: new Date(t?.time).getTime() }))
      .filter((t): t is { side: string; size: number; price: number; time: number } =>
        (t.side === "buy" || t.side === "sell") && t.size != null && t.price != null && isFinite(t.time))
    : [];
  const krakenTrades = krTrAll.slice(-300)
    .map((t: any) => ({ side: String(t?.[3]), size: posOrNull(t?.[1]) }))
    .filter((t): t is { side: string; size: number } => (t.side === "b" || t.side === "s") && t.size != null);
  const okxTr: any[] = Array.isArray(okxTrades?.data) ? okxTrades.data : [];
  const okxTradeList = okxTr.slice(0, 100)
    .map((t: any) => ({ side: String(t?.side), size: posOrNull(t?.sz) }))
    .filter((t): t is { side: string; size: number } => (t.side === "buy" || t.side === "sell") && t.size != null);

  const opts: Snapshot["options"] = [];
  if (Array.isArray(deribitOpts?.result)) {
    for (const o of deribitOpts.result.slice(0, 5000)) {
      if (!o || typeof o !== "object") continue;
      const parts = String(o.instrument_name).split("-");
      const strike = posOrNull(parts[2]);
      const oi = posOrNull(o.open_interest);
      const iv = numOrNull(o.mark_iv);
      if (strike != null && oi != null) {
        opts.push({ strike, oi, iv: iv != null && iv >= 0 ? iv : 0 });
      }
    }
  }
  const dvolData: any[] = Array.isArray(deribitDvol?.result?.data) ? deribitDvol.result.data : [];
  const dvol = dvolData.length ? posOrNull(dvolData[dvolData.length - 1]?.[4]) : null;

  const completedAt = Date.now();
  const snap: Snapshot = {
    at: now,
    completedAt,
    market,
    settled: Array.isArray(settledRaw?.markets) ? settledRaw.markets : [],
    spots,
    // Fresh-only median (K-BUG-04); 0 = no fresh constituent, spot
    // unavailable — the brain and recording floor treat it as such.
    spot: freshSpots.length ? median(freshSpots.map((s) => s.price)) : 0,
    candles: cbCandles(cbCand),
    ethCandles: cbCandles(ethCand),
    krakenCandles,
    book,
    trades,
    krakenTrades,
    okxTrades: okxTradeList,
    perp: posOrNull(okxTick?.data?.[0]?.last),
    funding: numOrNull(okxFund?.data?.[0]?.fundingRate),
    oiUsd: posOrNull(okxOi?.data?.[0]?.oiUsd),
    longShort: posOrNull(okxLs?.data?.[0]?.[1]),
    dvol,
    options: opts,
    kalshiNear,
    kalshiAskLevels,
    errors,
  };
  // A slower older fetch never overwrites a newer cache entry; a partial
  // snapshot (no Kalshi market) is cached only briefly so the next poll
  // retries instead of serving 8s of known-missing market (K-BUG-14).
  if (!cache || completedAt >= cache.at) {
    cache = { at: market ? completedAt : completedAt - 6000, snap };
  }
  return snap;
}

// ---------- slow proxy factors (#11 liquidations, #22 whale/stablecoin,
// #24 news) — keyless public sources, cached server-side, refreshed every
// few minutes, never every tick. Each leg caches independently with its own
// TTL and retry floor; a failed leg yields null and the factor falls back
// to UNAVAILABLE weight 0 (or a labeled partial) — never invented. ----------
type LiqData = {
  fetchedAt: number; longUsd: number; shortUsd: number; count: number;
  newestAgeMin: number; spanMin: number;
};
type WhaleData = {
  fetchedAt: number;
  // Per-leg fetch instants (Batch 2): fetchedAt is only the slow
  // refresh that assembled this object — a cached stablecoin leg or
  // an old whale sample must carry its own age, never the refresh's.
  stableFetchedAt: number | null; whaleSampledAt: number | null;
  stableTotalUsd: number | null; stableChg1dPct: number | null; stableChg7dPct: number | null;
  whaleCount: number | null; whaleLargestBtc: number | null; whaleSampleMin: number;
};
type NewsData = {
  // M10 corrected RSS tone (word-boundary keyword matching) for the
  // signcheck shadow only; live factor 24 keeps the substring tone.
  rssToneCorrected?: number | null;
  fetchedAt: number;
  // Per-leg fetch instant for the RSS leg (Batch 2); GDELT carries
  // gdeltAgeMin measured at assembly, aged forward at use time.
  rssFetchedAt: number | null;
  gdeltTone: number | null; gdeltAgeMin: number | null;
  rssTone: number | null; rssCount3h: number; rssCountPrior9h: number; rssFeeds: string;
};
type SlowData = { liq: LiqData | null; whale: WhaleData | null; news: NewsData | null; fetchedAt: number };

let slowCache: SlowData | null = null;
let slowInFlight: Promise<SlowData> | null = null;
// Per-leg caches: { at, data } — data null means last attempt failed; the
// TTL doubles as a retry floor so a down/rate-limited source isn't hammered.
let liqLeg: { at: number; data: LiqData | null } | null = null;
let stableLeg: { at: number; data: { totalUsd: number; chg1dPct: number; chg7dPct: number } | null } | null = null;
let rssLeg: { at: number; data: { tone: number; toneCorrected: number; count3h: number; countPrior9h: number; feeds: string } | null } | null = null;
let lastGdeltAttempt = 0;
let lastGoodGdelt: { tone: number; at: number } | null = null;
// mempool.space /mempool/recent returns only the ~10 newest mempool txs, so
// whale activity is sampled by accumulating seen txids across refreshes.
const whaleTxSeen = new Map<string, { btc: number; seenAt: number }>();
let whaleSamplingSince = 0;
// Last successful whale sample instant (Batch 2 slow-leg age): a
// sample that stopped refreshing must age honestly, not inherit the
// slow-refresh timestamp.
let lastWhaleSampleAt = 0;

async function fetchLiquidations(now: number): Promise<LiqData | null> {
  // OKX public keyless liquidation orders, BTC-USDT swap only (partial
  // coverage — other venues are NOT included and the factor says so).
  // Contract value 0.01 BTC (verified via public instruments endpoint).
  const raw = await getJson(
    "https://www.okx.com/api/v5/public/liquidation-orders?instType=SWAP&uly=BTC-USDT&state=filled&limit=100",
    9000,
  );
  const details: any[] = Array.isArray(raw?.data?.[0]?.details) ? raw.data[0].details.slice(0, 500) : [];
  if (!details.length && raw?.code !== "0") return null;
  if (raw?.code !== "0") return null;
  // Score window is the last 60 minutes only; older orders in the batch
  // are context for the newest-print age, never part of the signal.
  let longUsd = 0, shortUsd = 0, newest = 0, oldest = Infinity, count = 0;
  for (const d of details) {
    if (!d || typeof d !== "object") continue;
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
    fetchedAt: now, longUsd, shortUsd, count,
    newestAgeMin: newest ? Math.max(0, (now - newest) / 60_000) : Infinity,
    spanMin: newest && isFinite(oldest) ? (newest - oldest) / 60_000 : 0,
  };
}

async function fetchStablecoins(): Promise<{ totalUsd: number; chg1dPct: number; chg7dPct: number } | null> {
  // DeFiLlama free stablecoin supply: total USD-pegged circulating and its
  // 1d/7d change — a mint/burn (dry-powder) proxy, not exchange flows.
  const raw = await getJson("https://stablecoins.llama.fi/stablecoins?includePrices=false", 15000);
  const assets: any[] = Array.isArray(raw?.peggedAssets) ? raw.peggedAssets.slice(0, 1000) : [];
  if (!assets.length) return null;
  let total = 0, prevDay = 0, prevWeek = 0;
  for (const a of assets) {
    if (a?.pegType !== "peggedUSD") continue;
    // Finite-only sums (K-BUG-01): one Infinity leg must not poison totals.
    total += posOrNull(a.circulating?.peggedUSD) ?? 0;
    prevDay += posOrNull(a.circulatingPrevDay?.peggedUSD) ?? 0;
    prevWeek += posOrNull(a.circulatingPrevWeek?.peggedUSD) ?? 0;
  }
  if (total <= 0 || prevDay <= 0 || prevWeek <= 0) return null;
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
  // Prune/cap before any early return so the map can never grow unbounded
  // across failed samples (K-BUG-17).
  for (const [txid, v] of whaleTxSeen) {
    if (now - v.seenAt > 90 * 60_000) whaleTxSeen.delete(txid);
  }
  while (whaleTxSeen.size > 5000) {
    const oldest = whaleTxSeen.keys().next().value;
    if (oldest == null) break;
    whaleTxSeen.delete(oldest);
  }
  const raw = await getJson("https://mempool.space/api/mempool/recent", 9000);
  if (!Array.isArray(raw)) return false;
  if (!whaleSamplingSince) whaleSamplingSince = now;
  lastWhaleSampleAt = now;
  for (const tx of raw.slice(0, 100)) {
    if (!tx || typeof tx !== "object") continue;
    const btc = Number(tx.value) / 1e8;
    if (tx.txid && isFinite(btc) && btc > 0 && !whaleTxSeen.has(String(tx.txid))) {
      whaleTxSeen.set(String(tx.txid), { btc, seenAt: now });
    }
  }
  return true;
}

const NEWS_BULL = ["rally", "surge", "soar", "record high", "inflow", "approval", "approved", "gains", "jump", "climb", "bullish", "adoption", "breakout", "all-time high", "buying", "accumulat"];
const NEWS_BEAR = ["crash", "plunge", "outflow", "hack", "ban", "lawsuit", "selloff", "sell-off", "fear", "slump", "decline", "drop", "falls", "bearish", "liquidation", "bankrupt", "fraud", "warning"];
const NEWS_RELEVANT = /bitcoin|\bbtc\b|etf|federal reserve|\bfed\b|inflation|\bcpi\b|jobs report|treasury|interest rate|crypto/i;

function parseRssItems(xml: string): { title: string; at: number }[] {
  const items: { title: string; at: number }[] = [];
  for (const chunk of xml.split("<item>").slice(1, 201)) {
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

// M10 RSS correction: word-boundary keyword matching. Substring
// matching false-fires ("bank" contains "ban", "waterfalls"
// contains "falls"); stems ending in a partial word ("accumulat")
// match as a word prefix. Live factor 24 is unchanged — this tone
// feeds only the signcheck shadow.
const newsWordHit = (titleLower: string, word: string) => {
  const esc = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Short complete words must end at a non-letter ("ban" must not
  // fire inside "bank"); long stems ("accumulat", "bankrupt") may
  // continue as a word prefix.
  const tail = word.length >= 7 ? "" : "(?![a-z])";
  return new RegExp(`\\b${esc}${tail}`).test(titleLower);
};
async function fetchRssNews(now: number): Promise<{ tone: number; toneCorrected: number; count3h: number; countPrior9h: number; feeds: string } | null> {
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
  let toneCorrectedSum = 0;
  for (const i of last3h) {
    const t = i.title.toLowerCase();
    const bull = NEWS_BULL.some((w) => t.includes(w)) ? 1 : 0;
    const bear = NEWS_BEAR.some((w) => t.includes(w)) ? 1 : 0;
    toneSum += bull - bear;
    const bullC = NEWS_BULL.some((w) => newsWordHit(t, w)) ? 1 : 0;
    const bearC = NEWS_BEAR.some((w) => newsWordHit(t, w)) ? 1 : 0;
    toneCorrectedSum += bullC - bearC;
  }
  return {
    tone: last3h.length ? toneSum / last3h.length : 0,
    toneCorrected: last3h.length ? toneCorrectedSum / last3h.length : 0,
    count3h: last3h.length,
    countPrior9h: prior9h.length,
    feeds: feeds.join("+"),
  };
}

async function fetchGdeltTone(now: number): Promise<void> {
  // GDELT DOC 2.0 keyless average-tone timeline (15-min resolution, so the
  // newest point already lags ~15m). Shared egress is 429-prone: attempt at
  // most every 15m, keep the last good tone with its age labeled, drop it
  // after 6h. Failure never invents a tone.
  if (now - lastGdeltAttempt < 15 * 60_000) return;
  lastGdeltAttempt = now;
  const raw = await getJson(
    "https://api.gdeltproject.org/api/v2/doc/doc?query=%28bitcoin%20OR%20%22bitcoin%20ETF%22%29&mode=timelinetone&timespan=1d&format=json",
    12000,
  );
  const data: any[] = Array.isArray(raw?.timeline?.[0]?.data) ? raw.timeline[0].data : [];
  const last = data.length ? data[data.length - 1] : null;
  const tone = last ? Number(last.value) : NaN;
  if (isFinite(tone)) lastGoodGdelt = { tone, at: now };
}

async function refreshSlow(): Promise<SlowData> {
  const now = Date.now();
  const jobs: Promise<unknown>[] = [];
  if (!liqLeg || now - liqLeg.at > 3 * 60_000) {
    jobs.push(fetchLiquidations(now).then((data) => { liqLeg = { at: Date.now(), data }; }).catch((err) => { logErr("liquidation leg", err); liqLeg = { at: Date.now(), data: null }; }));
  }
  if (!stableLeg || now - stableLeg.at > 10 * 60_000) {
    jobs.push(fetchStablecoins().then((data) => { stableLeg = { at: Date.now(), data }; }).catch((err) => { logErr("stablecoin leg", err); stableLeg = { at: Date.now(), data: null }; }));
  }
  if (!rssLeg || now - rssLeg.at > 5 * 60_000) {
    jobs.push(fetchRssNews(now).then((data) => { rssLeg = { at: Date.now(), data }; }).catch((err) => { logErr("rss news leg", err); rssLeg = { at: Date.now(), data: null }; }));
  }
  jobs.push(sampleWhaleTxs(now).catch((err) => { logErr("whale sample", err); return false; }));
  // GDELT is slow/429-prone: never block a tick on it. It fills
  // lastGoodGdelt in the background and joins the next slow refresh;
  // until then factor 24 runs on its RSS leg, labeled partial.
  void fetchGdeltTone(now).catch((err) => logErr("gdelt tone", err));
  await Promise.all(jobs);

  const after = Date.now();
  const whaleSampleMin = whaleSamplingSince ? Math.min(90, (after - whaleSamplingSince) / 60_000) : 0;
  const bigTxs = [...whaleTxSeen.values()].filter((v) => v.btc >= 10);
  const whale: WhaleData | null = stableLeg?.data || whaleSamplingSince
    ? {
        fetchedAt: after,
        stableFetchedAt: stableLeg?.data ? stableLeg.at : null,
        whaleSampledAt: lastWhaleSampleAt || null,
        stableTotalUsd: stableLeg?.data?.totalUsd ?? null,
        stableChg1dPct: stableLeg?.data?.chg1dPct ?? null,
        stableChg7dPct: stableLeg?.data?.chg7dPct ?? null,
        whaleCount: whaleSamplingSince ? bigTxs.length : null,
        whaleLargestBtc: whaleSamplingSince ? bigTxs.reduce((a, v) => Math.max(a, v.btc), 0) : null,
        whaleSampleMin,
      }
    : null;
  const gdeltFresh = lastGoodGdelt && after - lastGoodGdelt.at <= 6 * 3600_000 ? lastGoodGdelt : null;
  const news: NewsData | null = gdeltFresh || rssLeg?.data
    ? {
        fetchedAt: after,
        rssFetchedAt: rssLeg?.data ? rssLeg.at : null,
        gdeltTone: gdeltFresh?.tone ?? null,
        gdeltAgeMin: gdeltFresh ? (after - gdeltFresh.at) / 60_000 : null,
        rssTone: rssLeg?.data?.tone ?? null,
        rssToneCorrected: rssLeg?.data?.toneCorrected ?? null,
        rssCount3h: rssLeg?.data?.count3h ?? 0,
        rssCountPrior9h: rssLeg?.data?.countPrior9h ?? 0,
        rssFeeds: rssLeg?.data?.feeds ?? "",
      }
    : null;
  slowCache = { liq: liqLeg?.data ?? null, whale, news, fetchedAt: after };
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
// Batch 4 shadow 3b genuinely-prior snapshot: a stored book snapshot
// with a distinct row identity whose taken-at is 45-300s before the
// brain as-of. The minimum age makes self/near-self comparison
// impossible by construction (a row stored for this same snapshot
// carries taken-at ~= as-of, age ~0); the identity check in
// computeBrain is a second, independent guard. Live factor 4 keeps
// its existing prevImbalance semantics untouched.
export const FACTOR4_PRIOR_MIN_AGE_SEC = 45;
export const FACTOR4_PRIOR_MAX_AGE_SEC = 300;
type ShadowPriorSnapshot = { id: number; takenAtMs: number; imbalance: number; ageSec: number };
type BookHistory = {
  prevImbalance: number | null; prevImbalanceAgeSec: number | null; points: BookPoint[];
  shadowPrior: ShadowPriorSnapshot | null;
  currentSnapshotId: number | null;
};

// ---------- the brain: 29 factors, nothing else ----------
export type QuietZone = {
  active: boolean;
  // M8 fail-closed: HMM underflow/unavailable chop forces QUIET/WAIT.
  failClosed: boolean;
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
  sigma1mPct: number;
  askDir: number | null;
  edgeUncapped: number | null;
  edgeCapped: number | null;
};
// Methodology A era (2026-12-28): M8 fail-closed HMM + L1 exact
// direction + L2 per-level paper book change live behavior, so new
// recordings carry a new era tag from the first window recorded
// after deploy. Prior kronos29/original/extreme-v2 cohorts are
// preserved separate and never pooled into this headline.
export const BRAIN_VERSION = "kronos29-methA";
export const BRAIN_VERSION_LABEL = "29-factor brain · Methodology A era";
export const PRIOR_BRAIN_VERSION = "kronos29";
// Recording data-quality floor (K-BUG-03, owner-approved 2026-12-27).
// Thresholds chosen so a normal healthy window passes with margin
// (typically 3 fresh constituents, ~350 candles, ~100 of 110.5 base
// weight available at minute 5) while a degenerate feed cannot record:
//   fresh constituents (known age <=30s, in the median) >= 2
//   1m candles >= 60, last candle start <= 360s old (Coinbase's candle
//     endpoint intermittently serves a ~5m-stale cached response —
//     observed 306-311s lag on a healthy feed 2026-12-27, fresh on the
//     next poll — so 360s blocks truly stale candles without blocking
//     normal cache lag; spot constituents remain <=30s fresh), >= 30 returns in
//     the last 60 (sigma from real returns, not the 0.0002 floor alone)
//   available base weight >= 75 of 110.5 total (~68%)
export const RECORDING_FLOOR = {
  minFreshConstituents: 2,
  maxConstituentAgeSec: 30,
  minCandles: 60,
  maxCandleAgeSec: 360,
  minReturns60: 30,
  minAvailableBaseWeight: 75,
} as const;
export const TOTAL_BASE_WEIGHT = FACTORS.reduce((a, f) => a + f[3], 0);
// K-BUG-05 shadow constants: non-factor-1 base weight total is
// 110.5 - 14 = 96.5. Coverage = available non-factor-1 base weight /
// 96.5 at the recording instant. Shadow definition version is tagged
// on every row; a changed definition gets a new version and a fresh
// count, never a rewrite of these rows.
export const TOTAL_NON_F1_WEIGHT = FACTORS.reduce((a, f) => a + (f[0] === 1 ? 0 : f[3]), 0);
export const COVERAGE_SHADOW_VERSION = "coverage-scaled-v2";
// Batch 4 shadow identities (2026-12-27): tagged on every row; a
// changed definition gets a new version and a fresh count, never a
// rewrite of these rows.
export const FACTOR16_SHADOW_VERSION = "factor16-shadow-v2";
export const FACTOR4_COVERAGE_SHADOW_VERSION = "factor4-coverage-shadow-v2";
// 3b stated floor: shadow available base weight (live available
// base weight adjusted for shadow factor-4 availability) must reach
// the same 75-of-110.5 bound as the recording floor, else the
// shadow is unavailable that window (recorded as such).
export const FACTOR4_COVERAGE_FLOOR = RECORDING_FLOOR.minAvailableBaseWeight;
export type CoverageShadow = {
  // Uncapped shadow UP% (primary paired-Brier series) and the same
  // read with the live Quiet cap applied (deployment-view secondary).
  probUp: number; cappedProbUp: number;
  direction: "UP" | "DOWN"; probDir: number;
  coverage: number; availableNonF1Weight: number; totalNonF1Weight: number;
  adjScore: number; scaledAdjScore: number;
};
// Batch 4 shadow reads (weight 0, computed after the live
// probability is final; nothing here feeds back into it). Always an
// object when a brain exists: available=false carries the exact
// reason and null probabilities, so recording can store an honest
// unavailable row instead of inventing or silently skipping.
export type Batch4Shadow = {
  available: boolean; unavailableReason: string | null;
  probUp: number | null; cappedProbUp: number | null;
  direction: "UP" | "DOWN" | null; probDir: number | null;
  coverage: number; availableNonF1Weight: number; totalNonF1Weight: number;
  adjScore: number; shadowAdjScore: number | null;
};
export type Factor16Shadow = Batch4Shadow & {
  factor16Score: number | null; factor16Available: boolean;
};
export type Factor4CoverageShadow = Batch4Shadow & {
  factor4LiveScore: number | null; factor4ShadowScore: number | null;
  factor4Available: boolean;
  currentImbalance: number | null;
  priorSnapshotId: number | null; priorSnapshotTakenAtMs: number | null;
  priorSnapshotAgeSec: number | null; priorImbalance: number | null;
  shadowAvailableBaseWeight: number; coverageFloor: number;
};
export type DataQuality = {
  ok: boolean; reasons: string[];
  freshConstituents: number; candleCount: number;
  candleAgeSec: number | null; returns60: number;
  availableBaseWeight: number; totalBaseWeight: number;
};
type Brain = {
  factors: FactorOut[];
  version: string; versionLabel: string;
  // probUp/probDir/flipRisk are the DISPLAYED (capped in Quiet Zone) values;
  // uncapped* preserve the raw 29-factor brain output for shadow grading.
  probUp: number; direction: "UP" | "DOWN"; probDir: number; flipRisk: number;
  uncappedProbUp: number; uncappedProbDir: number; uncappedFlipRisk: number;
  quiet: QuietZone;
  sigma1m: number;
  buyersPct: number | null; sellersPct: number | null;
  weightedScore: number; availableCount: number; staleWarning: string | null;
  quality: DataQuality;
  // K-BUG-05 shadow read from the identical inputs (weight 0). Null
  // only if the shadow computation itself is non-finite — that
  // degrades the shadow alone, never the live brain.
  coverageShadow: CoverageShadow | null;
  // Batch 4 shadows 3a/3b (weight 0; see header). Display + logged
  // at recording only; never the call.
  factor16Shadow: Factor16Shadow;
  factor4CoverageShadow: Factor4CoverageShadow;
  // Methodology A shadows (weight 0): M9 settlement-shaped and M10
  // sign-correction reads. Display + logged at recording only.
  settlementShadow: Batch4Shadow & {
    forecastAvg: number | null; tauEffSec: number | null;
    sigmaAvgPct: number | null; driftPctMin: number | null;
    lockedPrintsEst: number | null; lockedAvgEst: number | null;
    spreadUsd: number | null;
  };
  signcheckShadow: Batch4Shadow & {
    liveBuyersPct: number | null; correctedBuyersPct: number | null;
    corrections: { rank: number; liveScore: number | null; correctedScore: number | null }[];
    rssToneLive: number | null; rssToneCorrected: number | null;
  };
  hmmUnderflow: boolean;
};
export const QUIET_CAP = 58.0;
// Shadow definition version for new quiet log rows (K-BUG-25/42):
// entry-minute cohort reporting + trigger/context reasons. v1 rows
// stay null, never rewritten.
export const QUIET_SHADOW_VERSION = "quiet-shadow-v3";
// Methodology A new shadows (weight 0) + canonical counters + tau tag.
export const SETTLEMENT_SHADOW_VERSION = "settlement-shadow-v1";
export const SIGNCHECK_SHADOW_VERSION = "signcheck-shadow-v1";
export const TAU_SHADOW_VERSION = "tau-shadow-v2";
export const QUIET_COUNTER_VERSION = "quiet-counters-server-v2-minute-bucket";
// Fixes 1-6 (2026-12-28): fast-track M10 sign-correction shadow
// review at n=100 paired (interim). Review-ready is a flag + packet
// only — NO auto-promote; promotion still needs the 200 paired
// primary bar beating brain + market after fees + owner approval +
// a new era.
export const M10_REVIEW_THRESHOLD = 100;

// Quiet Zone state for the uncapped 29-factor call probability/direction
// (low-edge depends on the called side's ask + uncapped edge).
function buildQuiet(args: {
  spot: number; target: number; dist: number; distBps: number; distSigma: number;
  nearTarget: boolean; chop: boolean | null; lowVol: boolean | null;
  hmmChopPct: number | null; sigma1m: number;
  direction: "UP" | "DOWN"; uncappedProbDir: number; askDir: number | null;
  failClosed?: boolean;
}): QuietZone {
  const { spot, target, dist, distBps, distSigma, nearTarget, chop, lowVol, hmmChopPct, sigma1m } = args;
  const qAsk = args.askDir;
  const edgeUncapped = qAsk != null ? args.uncappedProbDir / 100 - qAsk : null;
  const lowEdge = edgeUncapped == null ? null : edgeUncapped < 0.04;
  const failClosed = args.failClosed === true;
  const active = failClosed ||
    (nearTarget && (chop === true || lowVol === true)) ||
    (chop === true && lowVol === true && lowEdge === true);
  const reasons: string[] = [];
  if (failClosed) {
    reasons.push("Trigger: HMM chop unavailable (likelihood underflow / regime filter could not run) — Quiet fail-closed WAIT (M8); chop is null, never read as no-chop");
  }
  if (active && !failClosed) {
    // Triggering vs contextual (K-BUG-42): only the conditions that
    // actually activated QUIET are labeled Trigger; other true
    // conditions are context, never implied causes.
    const nearPath = nearTarget && (chop === true || lowVol === true);
    const trig = {
      near: nearPath,
      chop: chop === true && (nearPath || (lowVol === true && lowEdge === true)),
      lowVol: lowVol === true && (nearPath || (chop === true && lowEdge === true)),
      lowEdge: !nearPath && chop === true && lowVol === true && lowEdge === true,
    };
    const tag = (t: boolean) => (t ? "Trigger: " : "Also true (context, not a trigger): ");
    if (nearTarget) reasons.push(`${tag(trig.near)}Near target: spot ${fmt$(spot)} is ${fmt$(Math.abs(dist))} (${distBps.toFixed(1)}bp, ${distSigma.toFixed(2)}σ of remaining move) from target ${fmt$(target)}`);
    if (chop) reasons.push(`${tag(trig.chop)}Chop: regime HMM chop posterior ${(hmmChopPct ?? 0).toFixed(0)}% (≥45%)`);
    if (lowVol) reasons.push(`${tag(trig.lowVol)}Low volatility: σ1m ${(sigma1m * 100).toFixed(3)}%/min (<0.035%) and 5m vol not expanding`);
    if (lowEdge) reasons.push(`${tag(trig.lowEdge)}Low edge: uncapped gross edge (pre-fee) ${((edgeUncapped ?? 0) * 100).toFixed(2)}pts vs ${((qAsk ?? 0) * 100).toFixed(1)}¢ ask (<4.0pts required)`);
  }
  const probDir = active ? Math.min(args.uncappedProbDir, QUIET_CAP) : args.uncappedProbDir;
  return {
    active, failClosed, state: active ? "QUIET" : "ACTIVE", cap: QUIET_CAP, reasons,
    nearTarget, chop, lowVol, lowEdge,
    distUsd: Math.round(dist * 100) / 100,
    distBps: Math.round(distBps * 10) / 10,
    distSigma: Math.round(distSigma * 100) / 100,
    chopPct: hmmChopPct == null ? null : r1(hmmChopPct),
    sigma1mPct: Math.round(sigma1m * 100 * 1000) / 1000,
    askDir: qAsk, edgeUncapped,
    edgeCapped: qAsk != null ? probDir / 100 - qAsk : null,
  };
}

function computeBrain(s: Snapshot, hist: BookHistory, slow: SlowData | null): Brain | null {
  const prevImbalance = hist.prevImbalance;
  const m = s.market;
  // No brain for a non-current window or without a fresh spot
  // (K-BUG-01/02/04): probUp/direction can never be NaN from here.
  if (!m || !isFinite(s.spot) || s.spot <= 0 || !isCurrentMarket(m, s.at)) return null;
  const now = s.at;
  const target = posOrNull(m.floor_strike) ?? 0;
  const openMs = new Date(m.open_time).getTime();
  const closeMs = new Date(m.close_time).getTime();
  const minsLeft = Math.max(0, (closeMs - now) / 60_000);
  const spot = s.spot;
  const dist = spot - target;

  const rets = returns(s.candles, now);
  const rets60 = rets.slice(-60);
  const sigma1m = Math.max(stdev(rets60), 0.0002); // log-return vol per minute
  const trend15 = s.candles.length > 15
    ? Math.log((s.candles[s.candles.length - 1]?.close ?? spot) / (s.candles[s.candles.length - 16]?.close ?? spot))
    : 0;

  const raw = new Map<number, { score: number | null; status: string; detail: string }>();
  // Non-finite score -> UNAVAILABLE weight 0, labeled (K-BUG-01 gated
  // availability half, owner-approved): malformed data never counts as
  // a live factor and is never replaced with an invented value.
  const set = (rank: number, score: number | null, status: string, detail: string) => {
    if (score != null && !isFinite(score)) {
      raw.set(rank, { score: null, status: "UNAVAILABLE", detail: `${detail} — non-finite score from malformed feed data; weight 0, never invented` });
      return;
    }
    raw.set(rank, { score: score == null ? null : clamp(score), status, detail });
  };
  const unavail = (rank: number, detail: string) => set(rank, null, "UNAVAILABLE", detail);

  // 1 Settlement-average path: final-60s average vs strike, vol-scaled.
  const effT = Math.max(minsLeft - 2 / 3, 0.04);
  const zSettle = Math.log(spot / target) / (sigma1m * Math.sqrt(effT));
  const pSettle = phi(zSettle);
  set(1, 2 * pSettle - 1, "LIVE",
    `Spot ${fmt$(spot)} vs target ${fmt$(target)} (${dist >= 0 ? "+" : ""}${fmt$(dist)}), ${minsLeft.toFixed(1)}m left, σ1m ${(sigma1m * 100).toFixed(3)}% → final-60 avg path ${(pSettle * 100).toFixed(1)}% UP`);

  // 2 BRTI constituent divergence — fresh constituents only (K-BUG-04);
  // stale/unknown-age venues are excluded from the median and this read.
  const freshSpots = s.spots.filter((x) => x.included);
  const excludedSpots = s.spots.filter((x) => !x.included);
  if (freshSpots.length >= 3) {
    const devs = freshSpots.map((x) => x.price - spot);
    const spread = Math.max(...freshSpots.map((x) => x.price)) - Math.min(...freshSpots.map((x) => x.price));
    const above = freshSpots.filter((x) => x.price >= target).length;
    const score = clamp((above / freshSpots.length - 0.5) * 2 * Math.min(1, Math.abs(dist) / Math.max(spread, 1)) + tanh(mean(devs) / 25) * 0.2);
    set(2, score, "LIVE",
      `${freshSpots.map((x) => `${x.name} ${fmt$(x.price)}`).join(" · ")} — spread ${fmt$(spread)}, ${above}/${freshSpots.length} fresh constituents ≥ target${excludedSpots.length ? `; excluded ${excludedSpots.map((x) => `${x.name} (${x.excludeReason})`).join(", ")}` : ""}`);
  } else unavail(2, `Fewer than 3 fresh constituent feeds (${freshSpots.length} fresh${excludedSpots.length ? `; excluded ${excludedSpots.map((x) => `${x.name} (${x.excludeReason})`).join(", ")}` : ""})`);

  // 3 Cross-exchange lead-lag: Coinbase vs Kraken 1m return timing
  const krRets = returns(s.krakenCandles, now);
  if (rets.length > 20 && krRets.length > 20) {
    const cb5 = mean(rets.slice(-5)), kr5 = mean(krRets.slice(-5));
    const cb1 = rets[rets.length - 1] ?? 0, kr1 = krRets[krRets.length - 1] ?? 0;
    const lead = (cb1 - kr1) + (cb5 - kr5) * 2;
    set(3, tanh(lead / (sigma1m * 2.5)), "LIVE",
      `Coinbase vs Kraken 1m/5m return gap ${(lead * 10000).toFixed(1)}bp — ${lead >= 0 ? "Coinbase leading up" : "Coinbase leading down / Kraken ahead"}`);
  } else unavail(3, "Cross-exchange candles unavailable");

  // Book/tape validation honesty (K-BUG-23 + Batch 2): crossed book
  // and tape age are detected and labeled on the affected factors;
  // scores and weights are unchanged — rejecting stale/crossed
  // inputs (unavailable) would move live probabilities, so Batch 2
  // gates the paper verdict instead (freshnessGate below).
  const bestBid = s.book?.bids[0]?.[0] ?? null;
  const bestAsk = s.book?.asks[0]?.[0] ?? null;
  const bookCrossed = bestBid != null && bestAsk != null && bestBid >= bestAsk;
  const bookWarn = bookCrossed
    ? ` — CROSSED BOOK (best bid ${fmt$(bestBid ?? 0)} ≥ best ask ${fmt$(bestAsk ?? 0)}): depth read unreliable; factor score unchanged (brain preserved), paper verdict gated NO TRADE by the Batch 2 freshness gate`
    : "";
  const tapeNewest = s.trades.length ? Math.max(...s.trades.map((t) => t.time)) : null;
  const tapeOldest = s.trades.length ? Math.min(...s.trades.map((t) => t.time)) : null;
  const tapeAgeSec = tapeNewest != null ? Math.max(0, (now - tapeNewest) / 1000) : null;
  const tapeSpanSec = tapeNewest != null && tapeOldest != null ? (tapeNewest - tapeOldest) / 1000 : null;
  const tapeWarn = tapeAgeSec != null && tapeAgeSec > 120
    ? ` — STALE TAPE (newest print ${Math.floor(tapeAgeSec)}s old): factor score unchanged (brain preserved), paper verdict gated NO TRADE by the Batch 2 freshness gate`
    : "";

  // 4 Order-book imbalance decay
  let imbalance: number | null = null, bidDepth = 0, askDepth = 0;
  if (s.book) {
    bidDepth = s.book.bids.filter(([p]) => p > spot - 150).reduce((a, [, q]) => a + q, 0);
    askDepth = s.book.asks.filter(([p]) => p < spot + 150).reduce((a, [, q]) => a + q, 0);
    imbalance = bidDepth + askDepth > 0 ? (bidDepth - askDepth) / (bidDepth + askDepth) : 0;
    // prevImbalance age limit (K-BUG-24): decay vs a snapshot older
    // than 5m (e.g. after downtime) is not decay — term is 0 and
    // labeled, never compared across hours/days. Fresh-snapshot
    // behavior is identical to before.
    const prevAge = hist.prevImbalanceAgeSec;
    const prevFresh = prevImbalance != null && prevAge != null && prevAge <= 300;
    const decay = prevFresh ? imbalance - (prevImbalance ?? 0) : 0;
    set(4, clamp(imbalance * 1.4 + decay * 1.2), bookCrossed ? "PARTIAL" : "LIVE",
      `Coinbase ±$150 depth bid ${bidDepth.toFixed(2)} / ask ${askDepth.toFixed(2)} BTC, imbalance ${(imbalance * 100).toFixed(1)}%${prevFresh ? `, decay Δ ${(decay * 100).toFixed(1)}pts vs prior snapshot (${prevAge?.toFixed(0)}s ago)` : prevImbalance != null ? ` (prior snapshot ${prevAge != null ? `${Math.floor(prevAge)}s` : "age unknown"} old — decay not applied, K-BUG-24)` : " (decay arms after next snapshot)"}${bookWarn}`);
  } else unavail(4, "Coinbase book unavailable");

  // M10 sign-correction capture (shadow only): Coinbase trade `side`
  // is the MAKER side (verified 2026-12-28, official Coinbase docs +
  // live tape: sell prints upticked 73-6, buy prints downticked
  // 69-17), so the live reads below are inverted. Live scores are
  // UNCHANGED by M10; corrected scores are captured here for the
  // weight-0 signcheck shadow. Kraken/OKX sides are taker side.
  const correctedScores = new Map<number, number | null>();
  // 5 VPIN / toxicity: signed volume buckets (Coinbase trade side = taker side,
  // cross-checked live against Kraken/OKX taker tape)
  let takerBuyVol = 0, takerSellVol = 0;
  for (const t of s.trades) {
    if (t.side === "buy") takerBuyVol += t.size; else takerSellVol += t.size;
  }
  const totVol = takerBuyVol + takerSellVol;
  const flowImb = totVol > 0 ? (takerBuyVol - takerSellVol) / totVol : 0;
  if (s.trades.length >= 50) {
    const vpin = Math.abs(flowImb);
    correctedScores.set(5, clamp(-flowImb * (0.6 + vpin)));
    set(5, clamp(flowImb * (0.6 + vpin)), tapeWarn ? "PARTIAL" : "LIVE",
      `VPIN proxy ${vpin.toFixed(2)} over last ${s.trades.length} Coinbase trades${tapeSpanSec != null ? ` spanning ${tapeSpanSec.toFixed(0)}s, newest ${tapeAgeSec?.toFixed(0)}s old` : ""}; toxic flow ${flowImb >= 0 ? "buy-side" : "sell-side"} ${(Math.abs(flowImb) * 100).toFixed(1)}%${tapeWarn}`);
  } else unavail(5, "Trade tape too thin");

  // 6 Target-touch + time-to-flip (barrier approximation)
  const barrier = Math.abs(Math.log(spot / target));
  const touchP = minsLeft > 0.2
    ? clamp(2 * phi(-barrier / (sigma1m * Math.sqrt(minsLeft))), 0, 1)
    : (dist === 0 ? 1 : 0);
  const flipP = dist >= 0 ? 1 - pSettle : pSettle;
  set(6, clamp((dist >= 0 ? 1 : -1) * (1 - touchP) * 0.9 + (2 * pSettle - 1) * 0.4), "LIVE",
    `P(touch target before close) ${(touchP * 100).toFixed(1)}%, P(final avg flips side) ${(flipP * 100).toFixed(1)}%, ${minsLeft.toFixed(1)}m to flip`);

  // 7 Liquidity vacuum / stop-hunt: depth thinness above vs below
  if (s.book) {
    const depthBand = (lo: number, hi: number, side: [number, number][]) =>
      side.filter(([p]) => p >= lo && p <= hi).reduce((a, [, q]) => a + q, 0);
    const aboveThin = depthBand(spot, spot + 100, s.book.asks);
    const belowThin = depthBand(spot - 100, spot, s.book.bids);
    const vacuum = aboveThin + belowThin > 0 ? (belowThin - aboveThin) / (belowThin + aboveThin) : 0;
    const hunt = clamp(-dist / 120) * 0.3; // stops cluster beyond target
    set(7, clamp(vacuum * 1.2 + hunt), bookCrossed ? "PARTIAL" : "LIVE",
      `Depth next $100: above ${aboveThin.toFixed(2)} / below ${belowThin.toFixed(2)} BTC — ${vacuum > 0.1 ? "vacuum above, path up is thin" : vacuum < -0.1 ? "vacuum below, path down is thin" : "balanced shelves"}${bookWarn}`);
  } else unavail(7, "Book unavailable for vacuum map");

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
      `Snapshot-diff proxy (Coinbase book, not a true L3 cancel feed): ${pts.length} snapshots over ${(spanSec / 60).toFixed(1)}m; ask depth ≤$50 from spot ${first.askNear.toFixed(2)}→${last.askNear.toFixed(2)} BTC (min ${askMin.toFixed(2)}), cancel proxy ${(askCancel * 100).toFixed(0)}%, replenishment ${(Math.min(askRepl, 9.99) * 100).toFixed(0)}%; bid depth ${first.bidNear.toFixed(2)}→${last.bidNear.toFixed(2)} BTC. Asks pulled = less resistance (+); sellers refilling = resistance (−)`);
  } else {
    set(8, null, "UNAVAILABLE",
      `Snapshot-diff proxy arming: ${pts.length} book snapshot${pts.length === 1 ? "" : "s"} spanning ${spanSec.toFixed(0)}s; needs ≥3 over ≥50s (1-minute capture running). Not a true L3 cancel feed. Weight 0 until armed, never invented.`);
  }

  // 9 Feed latency / stale detector (quality gate, score 0 = pure dilution).
  // Frozen definition/threshold unchanged (known age >30s = stale, 0.7
  // pull below); K-BUG-04 only makes every constituent's age visible —
  // Kraken now age-bound via last trade, Gemini unknown-age excluded
  // from the median and labeled here (unknown alone never fires the
  // pull, or it would fire permanently).
  const ages = s.spots.map((x) => x.ageSec).filter((a): a is number => a != null);
  const maxAge = ages.length ? Math.max(...ages) : null;
  const stale = maxAge != null && maxAge > 30;
  const ageList = s.spots.map((x) => `${x.name} ${x.ageSec != null ? `${Math.floor(x.ageSec)}s` : "age unknown"}${x.included ? "" : " (excluded)"}`).join(" · ");
  set(9, 0, stale ? "STALE" : "LIVE",
    `${ageList}${stale ? " — STALE constituent excluded from median, confidence diluted" : " — included constituents fresh"}`);

  let hmmChopPct: number | null = null;
  let hmmUnderflow = false;
  // 10 Regime-switch HMM (3-state Gaussian forward filter on 1m returns)
  if (rets.length >= 60) {
    const mu = Math.max(stdev(rets60) * 0.55, 0.0002);
    const states = [
      { mean: -mu, sd: sigma1m * 1.25 },
      { mean: 0, sd: sigma1m * 0.7 },
      { mean: mu, sd: sigma1m * 1.25 },
    ];
    let post = [1 / 3, 1 / 3, 1 / 3];
    const trans = [[0.92, 0.06, 0.02], [0.05, 0.9, 0.05], [0.02, 0.06, 0.92]];
    for (const r of rets.slice(-90)) {
      const prior = [0, 1, 2].map((j) => post.reduce((a, p, i) => a + p * (trans[i]?.[j] ?? 0), 0));
      const like = states.map((st) => Math.exp(-((r - st.mean) ** 2) / (2 * st.sd ** 2)) / st.sd);
      const un = prior.map((p, j) => p * (like[j] ?? 0));
      const sum = un.reduce((a, b) => a + b, 0);
      // M8 fail-closed (Methodology A): a jump return can underflow
      // every Gaussian likelihood to ~0. The old `sum || 1` fallback
      // produced an all-zero posterior read as chop 0% (no chop)
      // exactly when a jump happened — fail-open. Now underflow (or
      // any non-finite/zero normalization) makes factor 10
      // UNAVAILABLE weight 0, chop null, and Quiet fail-closed WAIT.
      if (!isFinite(sum) || sum <= 0 || un.some((v) => !isFinite(v))) {
        hmmUnderflow = true;
        break;
      }
      post = un.map((v) => v / sum);
    }
    if (hmmUnderflow || post.some((v) => !isFinite(v))) {
      hmmUnderflow = true;
      hmmChopPct = null;
      unavail(10, "Regime HMM likelihood underflow on a jump return — posterior unavailable, chop null (never read as 0% no-chop); Quiet fail-closed WAIT (M8). Weight 0, renormalized, never invented.");
    } else {
      const [pDown = 0, pChop = 0, pUp = 0] = post;
      hmmChopPct = pChop * 100;
      set(10, clamp(pUp - pDown), "LIVE",
        `HMM posterior — trend-up ${(pUp * 100).toFixed(0)}%, chop ${(pChop * 100).toFixed(0)}%, trend-down ${(pDown * 100).toFixed(0)}%`);
    }
  } else unavail(10, "Not enough 1m returns for regime filter");

  // 11 Liquidation cascade — OKX public liquidation orders (keyless,
  // BTC-USDT swap only = partial coverage, labeled). Long liquidations are
  // forced selling (−), short liquidations forced buying (+); magnitude
  // scales with total notional so a quiet tape reads near-neutral, and a
  // stale newest print decays the score. Fetch failure → weight 0.
  const liq = slow?.liq ?? null;
  if (liq && liq.newestAgeMin > 75) {
    // Batch feed too stale to speak for the last-60m window — weight 0
    // rather than presenting old liquidations as a current cascade.
    unavail(11, `OKX liquidation feed stale: newest print ${liq.newestAgeMin.toFixed(0)}m ago, outside the last-60m score window. Weight 0 until it refreshes, never invented.`);
  } else if (liq) {
    const total = liq.longUsd + liq.shortUsd;
    const imb = total > 0 ? (liq.shortUsd - liq.longUsd) / total : 0;
    const ageDecay = liq.newestAgeMin > 30 ? 0.7 : 1;
    // Batch 2 slow-leg age honesty (detail only, score unchanged):
    // ages are aged forward from the leg's fetch instant to the
    // brain as-of, never frozen at fetch time after a cache gap.
    const liqDataAgeMin = Math.max(0, (now - liq.fetchedAt) / 60_000);
    const liqNewestEffMin = liq.newestAgeMin + liqDataAgeMin;
    set(11, clamp(imb * 1.3) * tanh(total / 800_000) * ageDecay, "LIVE",
      `OKX-only liquidation orders, last 60m (partial coverage, other venues not included): long $${(liq.longUsd / 1000).toFixed(0)}k vs short $${(liq.shortUsd / 1000).toFixed(0)}k liquidated, ${liq.count} orders in window, newest ${isFinite(liqNewestEffMin) ? liqNewestEffMin.toFixed(0) + "m ago" : "n/a"} at read time (leg fetched ${liqDataAgeMin.toFixed(0)}m ago; batch feed, refreshed ~3m). Long liqs = forced selling (−), short liqs = forced buying (+); quiet tape scales toward 0`);
  } else {
    unavail(11, "OKX public liquidation-orders fetch failed this refresh. Weight 0, never invented.");
  }

  // 12 Perp basis divergence
  if (s.perp) {
    const basisBps = ((s.perp - spot) / spot) * 10000;
    set(12, clamp(tanh(basisBps / 6) * 0.85), "LIVE",
      `OKX perp ${fmt$(s.perp)} vs spot median ${fmt$(spot)} — basis ${basisBps >= 0 ? "+" : ""}${basisBps.toFixed(1)}bp`);
  } else unavail(12, "OKX perp unavailable");

  // 13 CVD / footprint / absorption
  if (s.trades.length >= 50 && s.candles.length > 6) {
    const pxMove = Math.log(spot / (s.candles[s.candles.length - 6]?.close ?? spot));
    const absorption = Math.abs(flowImb) > 0.25 && Math.abs(pxMove) < sigma1m * 0.7
      ? -Math.sign(flowImb) * 0.45 : 0;
    correctedScores.set(13, clamp(-flowImb * 1.1 - absorption + tanh(pxMove / (sigma1m * 2)) * 0.3));
    set(13, clamp(flowImb * 1.1 + absorption + tanh(pxMove / (sigma1m * 2)) * 0.3), "LIVE",
      `CVD imbalance ${(flowImb * 100).toFixed(1)}% vs 5m price move ${(pxMove * 100).toFixed(3)}%${absorption ? " — absorption: heavy flow, no progress, fade it" : ""}`);
  } else unavail(13, "Trade tape unavailable");

  let vol5m: number | null = null;
  // 14 Vol term structure + jump risk
  if (rets.length >= 60) {
    const v5 = stdev(rets.slice(-5)), v15 = stdev(rets.slice(-15)), v60 = sigma1m;
    vol5m = v5;
    const jump = Math.max(...rets.slice(-15).map(Math.abs)) / Math.max(v60, 1e-6);
    const expansion = v5 / Math.max(v60, 1e-6) - 1;
    set(14, clamp(Math.sign(trend15) * tanh(expansion) * 0.7 + (jump > 3.5 ? -Math.sign(rets[rets.length - 1] ?? 0) * 0.3 : 0)), "LIVE",
      `Realized vol 5m ${(v5 * 100).toFixed(3)}% / 15m ${(v15 * 100).toFixed(3)}% / 60m ${(v60 * 100).toFixed(3)}% per min; jump ratio ${jump.toFixed(1)}×${jump > 3.5 ? " — jump risk live" : ""}`);
  } else unavail(14, "Not enough returns for vol term");

  // 15 Final-minute pressure — arms at T-90s (minsLeft <= 1.5).
  // Label corrected to match the frozen threshold (K-BUG-21,
  // label-only half; changing the threshold itself is gated and
  // would move live probabilities — not done without evidence +
  // owner approval). Minute-5 recorded call unaffected either way.
  if (minsLeft <= 1.5 && s.book && s.trades.length >= 30) {
    const recent = s.trades.slice(0, 100);
    let b = 0, sl = 0;
    for (const t of recent) { if (t.side === "buy") b += t.size; else sl += t.size; }
    const pImb = b + sl > 0 ? (b - sl) / (b + sl) : 0;
    correctedScores.set(15, clamp(-pImb * 1.3 + (imbalance ?? 0) * 0.6));
    set(15, clamp(pImb * 1.3 + (imbalance ?? 0) * 0.6), tapeWarn || bookCrossed ? "PARTIAL" : "LIVE",
      `Final-minute tape imbalance ${(pImb * 100).toFixed(1)}% into settlement average${tapeAgeSec != null ? ` (newest print ${tapeAgeSec.toFixed(0)}s old)` : ""}${tapeWarn}${bookWarn}`);
  } else {
    set(15, null, "NOT YET", `Arms at T-90s (${minsLeft.toFixed(1)}m left). Weight 0 until then — at minute 5 this factor is honestly silent.`);
  }

  // 16 Prediction-market gap: Kalshi implied vs settlement-path fair.
  // Crossed-quote honesty (K-BUG-22 + Batch 2): bid >= ask is
  // labeled in the detail; making the factor UNAVAILABLE on crossed
  // quotes would move live probabilities, so Batch 2 gates the
  // paper verdict instead. (The shadow Brier comparator already
  // rejects crossed quotes.)
  const yesAsk = posOrNull(m.yes_ask_dollars), yesBid = posOrNull(m.yes_bid_dollars);
  if (yesAsk != null && yesAsk < 1) {
    const implied = yesBid != null && yesBid < 1 ? (yesAsk + yesBid) / 2 : yesAsk;
    const gap = implied - pSettle;
    const crossed = yesBid != null && yesBid >= yesAsk;
    set(16, clamp(gap * 3.2), crossed ? "PARTIAL" : "LIVE",
      `Imports Kalshi market price (not market-blind): Kalshi implied UP ${(implied * 100).toFixed(1)}% (bid ${yesBid != null ? (yesBid * 100).toFixed(1) : "n/a"} / ask ${(yesAsk * 100).toFixed(1)}) vs settlement-path fair ${(pSettle * 100).toFixed(1)}% — gap ${gap >= 0 ? "+" : ""}${(gap * 100).toFixed(1)}pts${crossed ? " — CROSSED QUOTE (bid ≥ ask): implied is unreliable; factor score unchanged (brain preserved), paper verdict gated NO TRADE by the Batch 2 freshness gate" : ""}`);
  } else unavail(16, "Kalshi quote unavailable — this factor imports the Kalshi market price, so without a quote it is weight 0 (brain is not market-blind when it is live)");

  // 17 Taker ratio by exchange
  const ratios: { name: string; buyPct: number }[] = [];
  if (totVol > 0) ratios.push({ name: "Coinbase", buyPct: takerBuyVol / totVol });
  const krB = s.krakenTrades.filter((t) => t.side === "b").reduce((a, t) => a + t.size, 0);
  const krS = s.krakenTrades.filter((t) => t.side === "s").reduce((a, t) => a + t.size, 0);
  if (krB + krS > 0) ratios.push({ name: "Kraken", buyPct: krB / (krB + krS) });
  const okB = s.okxTrades.filter((t) => t.side === "buy").reduce((a, t) => a + t.size, 0);
  const okS = s.okxTrades.filter((t) => t.side === "sell").reduce((a, t) => a + t.size, 0);
  if (okB + okS > 0) ratios.push({ name: "OKX perp", buyPct: okB / (okB + okS) });
  if (ratios.length) {
    const avgBuy = mean(ratios.map((r) => r.buyPct));
    const correctedRatios = ratios.map((r) =>
      r.name === "Coinbase" ? { ...r, buyPct: 1 - r.buyPct } : r);
    correctedScores.set(17, clamp((mean(correctedRatios.map((r) => r.buyPct)) - 0.5) * 2.4));
    set(17, clamp((avgBuy - 0.5) * 2.4), "LIVE",
      ratios.map((r) => `${r.name} taker-buy ${(r.buyPct * 100).toFixed(1)}%`).join(" · "));
  } else unavail(17, "No taker tape available");

  // 18 Volume profile migration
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
      `POC migrated ${fmt$(pocPrior)} → ${fmt$(pocRecent)} (${mig >= 0 ? "+" : ""}${fmt$(mig)}); spot ${spot >= pocRecent ? "above" : "below"} value`);
  } else unavail(18, "Not enough candles for volume profile");

  // 19 Anchored VWAP deviation (anchored at window open; session fallback)
  const windowCandles = s.candles.filter((c) => c.t >= openMs - 60_000);
  const anchorSet = windowCandles.length >= 2 ? windowCandles : s.candles.slice(-60);
  if (anchorSet.length >= 2) {
    const vwap = anchorSet.reduce((a, c) => a + c.close * c.vol, 0) / Math.max(anchorSet.reduce((a, c) => a + c.vol, 0), 1e-9);
    const devBps = ((spot - vwap) / vwap) * 10000;
    set(19, clamp(tanh(devBps / 18) * 0.75), "LIVE",
      `Anchored VWAP ${fmt$(vwap)} (${windowCandles.length >= 2 ? "window anchor" : "60m anchor"}), spot deviation ${devBps >= 0 ? "+" : ""}${devBps.toFixed(1)}bp`);
  } else unavail(19, "VWAP anchor unavailable");

  // 20 Correlation break (BTC vs ETH 1m)
  const ethByT = new Map(s.ethCandles.map((c) => [c.t, c.close]));
  const alignedA: number[] = [], alignedB: number[] = [];
  for (let i = 1; i < s.candles.length; i++) {
    const c0 = s.candles[i - 1], c1 = s.candles[i];
    if (!c0 || !c1) continue;
    const e0 = ethByT.get(c0.t), e1 = ethByT.get(c1.t);
    if (e0 && e1) { alignedA.push(Math.log(c1.close / c0.close)); alignedB.push(Math.log(e1 / e0)); }
  }
  if (alignedA.length >= 60) {
    const a = alignedA.slice(-60), b = alignedB.slice(-60);
    const ma = mean(a), mb = mean(b);
    const cov = mean(a.map((v, i) => (v - ma) * ((b[i] ?? 0) - mb)));
    const corr = cov / Math.max(stdev(a) * stdev(b), 1e-12);
    set(20, clamp(Math.sign(trend15) * (1 - Math.abs(corr)) * 0.8 + tanh(trend15 / (sigma1m * 4)) * Math.abs(corr) * 0.3), "LIVE",
      `BTC–ETH 60m correlation ${corr.toFixed(2)}${Math.abs(corr) < 0.45 ? " — correlation break, BTC moving on its own flow" : " — moving with the complex"}`);
  } else unavail(20, "ETH candles unavailable");

  // 21 Funding / OI / long-short (borrow unavailable subpart).
  // Partial-leg honesty (K-BUG-20): one leg missing scores the other
  // at full renormalized weight — labeled PARTIAL, score/weight
  // unchanged; proportional-weight or unavailable-on-partial is a
  // live-probability change gated on shadow evidence + approval.
  if (s.funding != null || s.longShort != null) {
    const fundScore = s.funding != null ? -tanh(s.funding / 0.0003) * 0.5 : 0;
    const lsScore = s.longShort != null ? -tanh((s.longShort - 1.15) / 0.45) * 0.6 : 0;
    const partial21 = s.funding == null || s.longShort == null;
    set(21, clamp(fundScore + lsScore), partial21 ? "PARTIAL" : "LIVE",
      `OKX funding ${s.funding != null ? (s.funding * 100).toFixed(4) + "%" : "n/a"}, long/short ${s.longShort?.toFixed(2) ?? "n/a"}, OI ${s.oiUsd ? "$" + (s.oiUsd / 1e9).toFixed(2) + "B" : "n/a"}; borrow rate unavailable (subpart weight 0)${partial21 ? " — PARTIAL: one leg missing, surviving leg runs at full renormalized weight (K-BUG-20; proportional weight gated pending evidence + approval)" : ""}`);
  } else unavail(21, "OKX positioning unavailable");

  // 22 Whale / stablecoin flows — two honestly-labeled keyless legs.
  // Directional leg: DeFiLlama total USD-stablecoin supply change (mint/
  // burn dry-powder proxy; supply up +, down −). Whale leg: mempool.space
  // sampled large txs (≥10 BTC; outputs include change, to/from-exchange
  // direction unlabeled) scales magnitude only, never sign. Either leg
  // alone runs labeled partial; both down → weight 0.
  const whale = slow?.whale ?? null;
  if (whale && (whale.stableChg1dPct != null || whale.whaleCount != null)) {
    const whaleBoost = whale.whaleCount != null
      ? clamp(0.8 + Math.min(whale.whaleCount, 8) * 0.05, 0.8, 1.2)
      : 1;
    const stableScore = whale.stableChg1dPct != null
      ? tanh(whale.stableChg1dPct / 0.2) * 0.7 + tanh((whale.stableChg7dPct ?? 0) / 0.5) * 0.3
      : 0;
    // Batch 2 per-leg ages at read time (detail only, score unchanged).
    const stableAgeMin = whale.stableFetchedAt != null ? Math.max(0, (now - whale.stableFetchedAt) / 60_000) : null;
    const whaleSampleAgeMin = whale.whaleSampledAt != null ? Math.max(0, (now - whale.whaleSampledAt) / 60_000) : null;
    const stablePart = whale.stableTotalUsd != null
      ? `Stablecoin supply (DeFiLlama, all USD-pegged, leg fetched ${stableAgeMin != null ? stableAgeMin.toFixed(0) + "m ago" : "age unknown"}) $${(whale.stableTotalUsd / 1e9).toFixed(1)}B, ${(whale.stableChg1dPct ?? 0) >= 0 ? "+" : ""}${(whale.stableChg1dPct ?? 0).toFixed(2)}% 1d / ${(whale.stableChg7dPct ?? 0) >= 0 ? "+" : ""}${(whale.stableChg7dPct ?? 0).toFixed(2)}% 7d — mint/burn dry-powder proxy (up = +)`
      : "Stablecoin leg unavailable this refresh (partial)";
    const whalePart = whale.whaleCount != null
      ? `whale proxy (mempool.space sampled ~${whale.whaleSampleMin.toFixed(0)}m, last sample ${whaleSampleAgeMin != null ? whaleSampleAgeMin.toFixed(0) + "m ago" : "age unknown"}): ${whale.whaleCount} tx ≥10 BTC${whale.whaleLargestBtc ? `, largest ${whale.whaleLargestBtc.toFixed(1)} BTC` : ""}; outputs include change and direction is unlabeled, so this leg scales magnitude only, never sign`
      : "whale leg unavailable this refresh (partial)";
    // Partial-leg honesty (K-BUG-20): whale-only scores exactly 0
    // (directional leg missing) yet carries full renormalized
    // weight as neutral — labeled PARTIAL, score/weight unchanged;
    // the weight fix is gated on shadow evidence + approval.
    const partial22 = whale.stableChg1dPct == null || whale.whaleCount == null;
    set(22, clamp(stableScore * whaleBoost), partial22 ? "PARTIAL" : "LIVE",
      `${stablePart}; ${whalePart}${partial22 ? ` — PARTIAL: ${whale.stableChg1dPct == null ? "directional (stablecoin) leg missing, score is exactly 0 neutral" : "whale leg missing"} at full renormalized weight (K-BUG-20; proportional weight gated pending evidence + approval)` : ""}`);
  } else {
    unavail(22, "mempool.space and DeFiLlama fetches both failed this refresh. Weight 0, never invented.");
  }

  // 23 Options gamma / IV gap
  if (s.options.length > 20) {
    const byStrike = new Map<number, number>();
    for (const o of s.options) byStrike.set(o.strike, (byStrike.get(o.strike) ?? 0) + o.oi);
    let maxPain = 0, maxOi = -1;
    for (const [k, v] of byStrike) if (v > maxOi) { maxOi = v; maxPain = k; }
    const magnet = tanh((maxPain - spot) / 2500);
    const realizedAnn = sigma1m * Math.sqrt(60 * 24 * 365) * 100;
    const ivGap = s.dvol != null ? s.dvol - realizedAnn : 0;
    set(23, clamp(magnet * 0.7 - Math.sign(trend15) * tanh(ivGap / 25) * 0.25), "LIVE",
      `Max OI strike ${fmt$(maxPain)} (${maxOi.toFixed(0)} contracts) magnet; DVOL ${s.dvol?.toFixed(1) ?? "n/a"} vs realized ${realizedAnn.toFixed(1)} IV gap ${ivGap >= 0 ? "+" : ""}${ivGap.toFixed(1)}`);
  } else unavail(23, "Deribit options unavailable");

  // 24 Macro / ETF / news velocity — news-velocity/tone proxy only. ETF
  // flows themselves have no keyless source and are NOT included, ever.
  // Legs: GDELT DOC average tone (15m resolution, cached, 429-prone) and
  // CoinDesk+Cointelegraph RSS BTC/macro headline velocity + transparent
  // keyword tone. Velocity amplifies tone; it never sets direction alone.
  // Both legs down → weight 0.
  const news = slow?.news ?? null;
  if (news && (news.gdeltTone != null || news.rssTone != null)) {
    const legs: number[] = [];
    if (news.gdeltTone != null) legs.push(tanh(news.gdeltTone / 2.5));
    if (news.rssTone != null) legs.push(tanh(news.rssTone * 2));
    const rateRatio = news.rssCountPrior9h > 0
      ? (news.rssCount3h / 3) / (news.rssCountPrior9h / 9)
      : 1;
    const velBoost = clamp(0.7 + 0.3 * tanh(Math.log(Math.max(rateRatio, 0.05))), 0.5, 1.3);
    // Batch 2 per-leg ages aged forward to read time (detail only).
    const gdeltEffAgeMin = news.gdeltAgeMin != null
      ? news.gdeltAgeMin + Math.max(0, (now - news.fetchedAt) / 60_000) : null;
    const rssAgeMin = news.rssFetchedAt != null ? Math.max(0, (now - news.rssFetchedAt) / 60_000) : null;
    const gdeltPart = news.gdeltTone != null
      ? `GDELT avg tone ${news.gdeltTone >= 0 ? "+" : ""}${news.gdeltTone.toFixed(1)} (15m-resolution, fetched ${gdeltEffAgeMin?.toFixed(0) ?? "?"}m ago at read time, cached — shared egress is rate-limited)`
      : "GDELT leg unavailable/rate-limited this refresh (partial)";
    const rssPart = news.rssTone != null
      ? `RSS ${news.rssFeeds} (leg fetched ${rssAgeMin != null ? rssAgeMin.toFixed(0) + "m ago" : "age unknown"}): ${news.rssCount3h} BTC/macro headlines last 3h vs ${news.rssCountPrior9h} prior 9h (velocity ${rateRatio.toFixed(1)}×), keyword tone ${news.rssTone >= 0 ? "+" : ""}${news.rssTone.toFixed(2)} (transparent word list)`
      : "RSS leg unavailable this refresh (partial)";
    // Partial-leg honesty (K-BUG-20): a missing leg, or an RSS leg
    // with zero relevant headlines (tone exactly 0), still carries
    // full renormalized weight — labeled PARTIAL, score/weight
    // unchanged; the weight fix is gated on evidence + approval.
    const partial24 = news.gdeltTone == null || news.rssTone == null || news.rssCount3h === 0;
    const correctedLegs: number[] = [];
    if (news.gdeltTone != null) correctedLegs.push(tanh(news.gdeltTone / 2.5));
    if (news.rssToneCorrected != null) correctedLegs.push(tanh(news.rssToneCorrected * 2));
    else if (news.rssTone != null) correctedLegs.push(tanh(news.rssTone * 2));
    correctedScores.set(24, correctedLegs.length ? clamp(mean(correctedLegs) * velBoost) : null);
    set(24, clamp(mean(legs) * velBoost), partial24 ? "PARTIAL" : "LIVE",
      `News-velocity/tone proxy only — ETF flows have no keyless source and are NOT included. ${gdeltPart}; ${rssPart}. Velocity amplifies tone, never sets direction alone${partial24 ? ` — PARTIAL: ${news.rssTone != null && news.rssCount3h === 0 ? "RSS leg has zero relevant headlines (tone exactly 0 neutral)" : "one leg missing"} at full renormalized weight (K-BUG-20; proportional weight gated pending evidence + approval)` : ""}`);
  } else {
    unavail(24, "GDELT and RSS news fetches both failed/rate-limited this refresh. ETF flows have no keyless source and are never invented. Weight 0.");
  }

  // 25 Session / seasonality / weekend
  // Weekend/session via formatToParts with explicit hourCycle
  // (K-BUG-48): no locale-string parsing, no ICU hour-"24" midnight
  // edge flipping weekday/weekend. Same ET definitions as before.
  const etParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", weekday: "short", hour: "numeric", hourCycle: "h23",
  }).formatToParts(new Date(now));
  const etWeekday = etParts.find((p) => p.type === "weekday")?.value ?? "";
  const weekend = etWeekday === "Sat" || etWeekday === "Sun";
  const hourEt = Number(etParts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const session = hourEt >= 8 && hourEt < 16 ? "NY" : hourEt >= 3 && hourEt < 8 ? "London" : "Asia";
  const sessionRet = s.candles.length > 60
    ? Math.log(spot / (s.candles[s.candles.length - 61]?.close ?? spot)) : 0;
  set(25, clamp(tanh(sessionRet / (sigma1m * 8)) * (weekend ? 0.35 : 0.7)), "LIVE",
    `${session} session${weekend ? ", weekend liquidity discount applied" : ""}; trailing 60m drift ${(sessionRet * 100).toFixed(3)}%`);

  // 26 Mean-reversion half-life / trend exhaustion
  if (s.candles.length >= 90) {
    const closes = s.candles.slice(-90).map((c) => Math.log(c.close));
    const m90 = mean(closes);
    const dev = closes.map((c) => c - m90);
    let num = 0, den = 0;
    for (let i = 1; i < dev.length; i++) { num += (dev[i] ?? 0) * (dev[i - 1] ?? 0); den += (dev[i - 1] ?? 0) ** 2; }
    const phiAr = den > 0 ? clamp(num / den, -0.99, 0.999) : 0;
    const halfLife = phiAr > 0.01 && phiAr < 1 ? Math.log(0.5) / Math.log(phiAr) : Infinity;
    const lastDev = dev[dev.length - 1] ?? 0;
    const reversion = isFinite(halfLife) && halfLife < 45 ? -tanh(lastDev / (sigma1m * 6)) * 0.7 : 0;
    const exhaustion = Math.abs(trend15) > sigma1m * 6 ? -Math.sign(trend15) * 0.35 : 0;
    set(26, clamp(reversion + exhaustion), "LIVE",
      `AR(1) φ ${phiAr.toFixed(2)}, half-life ${isFinite(halfLife) ? halfLife.toFixed(0) + "m" : "∞ (trending)"}; deviation from 90m mean ${(lastDev * 100).toFixed(3)}%`);
  } else unavail(26, "Not enough candles for half-life");

  // 27 Market structure / sweep / Wyckoff
  if (s.candles.length >= 60) {
    const prior = s.candles.slice(-60, -10);
    const swingHi = Math.max(...prior.map((c) => c.high));
    const swingLo = Math.min(...prior.map((c) => c.low));
    const recent = s.candles.slice(-10);
    const sweptHi = recent.some((c) => c.high > swingHi) && spot < swingHi;
    const sweptLo = recent.some((c) => c.low < swingLo) && spot > swingLo;
    const bos = spot > swingHi ? 0.6 : spot < swingLo ? -0.6 : tanh((spot - (swingHi + swingLo) / 2) / Math.max(swingHi - swingLo, 1)) * 0.4;
    set(27, clamp(bos + (sweptLo ? 0.45 : 0) - (sweptHi ? 0.45 : 0)), "LIVE",
      `60m structure ${fmt$(swingLo)}–${fmt$(swingHi)}${sweptLo ? "; downside sweep + reclaim (Wyckoff spring)" : sweptHi ? "; upside sweep + rejection (upthrust)" : spot > swingHi ? "; break of structure up" : spot < swingLo ? "; break of structure down" : "; inside range"}`);
  } else unavail(27, "Not enough candles for structure");

  // 28 Round-number / prior-window
  const round500 = Math.round(spot / 500) * 500;
  const magnetScore = tanh((round500 - spot) / 160) * 0.55;
  const priorResults = s.settled
    .filter((x) => (x.result === "yes" || x.result === "no") && isFinite(new Date(x.close_time).getTime()))
    .sort((a, b) => new Date(b.close_time).getTime() - new Date(a.close_time).getTime())
    .slice(0, 4);
  const streak = priorResults.reduce((acc, x) => acc + (x.result === "yes" ? 1 : -1), 0);
  set(28, clamp(magnetScore - streak * 0.12), "LIVE",
    `Nearest round ${fmt$(round500)} (${fmt$(Math.abs(round500 - spot))} away) magnet; prior windows ${priorResults.map((x) => (x.result === "yes" ? "UP" : "DOWN")).join(", ") || "n/a"} carryover fade`);

  // 29 Fib (tiny) — harmonics/Elliott/miner unavailable subparts
  if (s.candles.length >= 120) {
    const seg = s.candles.slice(-120);
    const hi = Math.max(...seg.map((c) => c.high));
    const lo = Math.min(...seg.map((c) => c.low));
    const range = Math.max(hi - lo, 1);
    const pos = (spot - lo) / range;
    const fibLevels = [0.382, 0.5, 0.618];
    const nearest = fibLevels.reduce((best, f) => (Math.abs(pos - f) < Math.abs(pos - best) ? f : best), 0.5);
    set(29, clamp(tanh((nearest - pos) * 4) * 0.6), "LIVE",
      `120m range ${fmt$(lo)}–${fmt$(hi)}, spot at ${(pos * 100).toFixed(0)}% (nearest fib ${(nearest * 100).toFixed(1)}%); harmonics/Elliott/miner subparts unavailable, weight ~0`);
  } else unavail(29, "Not enough candles for fib range");

  // ---- renormalize over available, weighted score → probability ----
  const availBase = FACTORS.reduce((a, [rank, , , w]) => a + (raw.get(rank)?.score != null ? w : 0), 0);
  let weighted = 0;
  const factors: FactorOut[] = FACTORS.map(([rank, tier, name, baseWeight]) => {
    const f = raw.get(rank) ?? { score: null, status: "UNAVAILABLE", detail: "Not computed" };
    const weight = f.score != null && availBase > 0 ? (baseWeight / availBase) * 100 : 0;
    if (f.score != null) weighted += (weight / 100) * f.score;
    return { rank, tier, name, baseWeight, weight: r1(weight), score: f.score, status: f.status, detail: f.detail };
  });
  // Settlement path (factor 1) is the base probability in logit space; the
  // other 28 factors adjust it. All 29 determine the call, but neutral
  // factors cannot dilute a near-locked settlement path toward a coin flip.
  const f1 = factors[0];
  const w1 = f1 && f1.score != null ? f1.weight / 100 : 0;
  const adjScore = w1 < 1 ? (weighted - w1 * (f1?.score ?? 0)) / (1 - w1) : 0;
  const baseLogit = Math.log(clamp(pSettle, 0.01, 0.99) / (1 - clamp(pSettle, 0.01, 0.99)));
  let probUp = 1 / (1 + Math.exp(-(baseLogit * 0.85 + adjScore * 1.6)));
  if (stale) probUp = 0.5 + (probUp - 0.5) * 0.7;
  probUp = clamp(probUp * 100, 1.0, 99.0);
  // Final finite guard (K-BUG-01): a non-finite probability means no
  // brain at all — never a NaN direction defaulting DOWN, never an
  // insert, never a wholesale getState failure.
  if (!isFinite(probUp) || !isFinite(weighted) || !isFinite(sigma1m)) return null;
  // L1 exact-compare direction (Methodology A): direction from the
  // exact unrounded probability; one-decimal values are half-up
  // display only. Raw 49.96% records DOWN with probDir displayed
  // 50.0 — rounding can never flip the call. Prospective era only;
  // historical rows keep their recorded direction/probability.
  const direction = exactDirection(probUp);
  const uncappedProbUp = displayHalfUp1(probUp);
  const uncappedProbDirExact = direction === "UP" ? probUp : 100 - probUp;
  const uncappedProbDir = displayHalfUp1(uncappedProbDirExact);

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
  const qAskRaw = posOrNull(direction === "UP" ? m.yes_ask_dollars : m.no_ask_dollars);
  const qAsk = qAskRaw != null && qAskRaw < 1 ? qAskRaw : null;
  const quiet = buildQuiet({
    spot, target, dist, distBps, distSigma, nearTarget, chop, lowVol,
    hmmChopPct, sigma1m, direction, uncappedProbDir, askDir: qAsk,
    // M8 fail-closed: chop unavailable (underflow or filter could
    // not run) forces QUIET/WAIT, cap 58 unchanged.
    failClosed: hmmChopPct == null,
  });
  const probDir = quiet.active ? Math.min(uncappedProbDir, QUIET_CAP) : uncappedProbDir;
  const cappedProbUp = direction === "UP" ? probDir : r1(100 - probDir);

  // ---- K-BUG-05 coverage-scaled adjScore SHADOW (weight 0) ----
  // Live adjScore renormalizes over available non-factor-1 weight, so
  // thinner coverage can carry full-strength adjustment. The shadow
  // variant scales adjScore by the available non-factor-1 base weight
  // fraction (availableNonF1 / 96.5) and is otherwise the identical
  // equation on identical inputs: same baseLogit x0.85, same x1.6,
  // same stale pull, same 1-99 clamp, same one-decimal rounding, same
  // Quiet cap for the capped secondary series. Computed after the
  // live probability is final; nothing here feeds back into it.
  const availableNonF1Weight = factors.reduce(
    (a, f) => a + (f.rank !== 1 && f.score != null ? f.baseWeight : 0), 0);
  const coverage = TOTAL_NON_F1_WEIGHT > 0 ? availableNonF1Weight / TOTAL_NON_F1_WEIGHT : 0;
  const scaledAdjScore = adjScore * coverage;
  let shadowProbUpRaw = 1 / (1 + Math.exp(-(baseLogit * 0.85 + scaledAdjScore * 1.6)));
  if (stale) shadowProbUpRaw = 0.5 + (shadowProbUpRaw - 0.5) * 0.7;
  shadowProbUpRaw = clamp(shadowProbUpRaw * 100, 1.0, 99.0);
  // Weight-0 boundary: a non-finite shadow value degrades ONLY the
  // shadow read (null, labeled unavailable, no shadow row logged);
  // it can never null or alter the live brain above.
  const coverageShadow: CoverageShadow | null =
    isFinite(shadowProbUpRaw) && isFinite(coverage) && isFinite(scaledAdjScore)
      ? (() => {
          const shadowProbUp = displayHalfUp1(shadowProbUpRaw);
          const shadowDirection = exactDirection(shadowProbUpRaw);
          const shadowProbDir = displayHalfUp1(shadowDirection === "UP" ? shadowProbUpRaw : 100 - shadowProbUpRaw);
          const shadowCappedProbDir = quiet.active ? Math.min(shadowProbDir, QUIET_CAP) : shadowProbDir;
          return {
            probUp: shadowProbUp,
            cappedProbUp: shadowDirection === "UP" ? shadowCappedProbDir : r1(100 - shadowCappedProbDir),
            direction: shadowDirection,
            probDir: shadowProbDir,
            coverage,
            availableNonF1Weight: Math.round(availableNonF1Weight * 10) / 10,
            totalNonF1Weight: Math.round(TOTAL_NON_F1_WEIGHT * 10) / 10,
            adjScore,
            scaledAdjScore,
          };
        })()
      : null;

  // ---- Batch 4 shadows 3a/3b (weight 0) ----
  // Both reuse the identical equation tail as live/K-BUG-05: same
  // baseLogit x0.85, same adjScore x1.6, same stale pull, same 1-99
  // clamp, same one-decimal rounding, and the LIVE Quiet state/cap
  // 58 for the capped series (Quiet is never recomputed from a
  // shadow direction/edge). Computed after the live probability is
  // final; a shadow failure degrades only that shadow (unavailable
  // + reason), never the live brain above.
  const shadowProb = (shadowAdj: number) => {
    let rawP = 1 / (1 + Math.exp(-(baseLogit * 0.85 + shadowAdj * 1.6)));
    if (stale) rawP = 0.5 + (rawP - 0.5) * 0.7;
    rawP = clamp(rawP * 100, 1.0, 99.0);
    if (!isFinite(rawP)) return null;
    const probUpS = displayHalfUp1(rawP);
    const dirS = exactDirection(rawP);
    const probDirS = displayHalfUp1(dirS === "UP" ? rawP : 100 - rawP);
    const cappedDirS = quiet.active ? Math.min(probDirS, QUIET_CAP) : probDirS;
    return {
      probUp: probUpS,
      cappedProbUp: dirS === "UP" ? cappedDirS : r1(100 - cappedDirS),
      direction: dirS, probDir: probDirS,
    };
  };
  const nonF1Sum = (excludeRank: number, override?: { rank: number; score: number | null }) =>
    factors.reduce((a, f) => {
      if (f.rank === 1 || f.rank === excludeRank) return a;
      const score = override && f.rank === override.rank ? override.score : f.score;
      return score != null ? a + f.baseWeight * score : a;
    }, 0);
  // 3a factor-16 market-free: factor 16 unavailable (weight 0), the
  // adjustment renormalizes over the remaining available
  // non-factor-1 weight — exactly live semantics for an unavailable
  // factor. Coverage reported is the live coverage, identical by
  // construction, so the live-vs-shadow difference attributes to
  // factor 16 alone. If factor 16 was already unavailable live, the
  // shadow equals live.
  const f16 = factors.find((f) => f.rank === 16);
  const f16BaseWeight = f16?.baseWeight ?? 0;
  const f16Available = f16?.score != null;
  const availNonF1Excl16 = availableNonF1Weight - (f16Available ? f16BaseWeight : 0);
  const factor16Shadow: Factor16Shadow = (() => {
    const base = {
      coverage,
      availableNonF1Weight: Math.round(availableNonF1Weight * 10) / 10,
      totalNonF1Weight: Math.round(TOTAL_NON_F1_WEIGHT * 10) / 10,
      adjScore,
      factor16Score: f16?.score ?? null,
      factor16Available: f16Available,
    };
    if (!(availNonF1Excl16 > 0)) {
      return { ...base, available: false, shadowAdjScore: null,
        unavailableReason: "no available non-factor-1/16 weight to renormalize over",
        probUp: null, cappedProbUp: null, direction: null, probDir: null };
    }
    const shadowAdj = nonF1Sum(16) / availNonF1Excl16;
    const prob = isFinite(shadowAdj) ? shadowProb(shadowAdj) : null;
    if (!prob) {
      return { ...base, available: false, shadowAdjScore: null,
        unavailableReason: "non-finite shadow adjustment/probability from malformed inputs",
        probUp: null, cappedProbUp: null, direction: null, probDir: null };
    }
    return { ...base, available: true, unavailableReason: null,
      shadowAdjScore: shadowAdj, ...prob };
  })();
  // 3b factor-4 genuinely-prior + no-renormalization coverage.
  // Prior validity is re-checked here (not trusted from the store):
  // distinct snapshot identity from any row stored for this same
  // snapshot, age 45-300s at the brain as-of, finite imbalance.
  // Anything else -> shadow factor 4 unavailable (weight 0), never a
  // self/near-self decay and never invented. The shadow adjScore
  // divides by total non-factor-1 weight 96.5 (no renormalization);
  // unavailable factors contribute 0. Factor 16 score/availability
  // and Quiet are identical to live.
  const f4 = factors.find((f) => f.rank === 4);
  const f4BaseWeight = f4?.baseWeight ?? 0;
  const prior = hist.shadowPrior;
  const priorValid = prior != null
    && isFinite(prior.imbalance) && isFinite(prior.ageSec)
    && prior.ageSec >= FACTOR4_PRIOR_MIN_AGE_SEC
    && prior.ageSec <= FACTOR4_PRIOR_MAX_AGE_SEC
    && (hist.currentSnapshotId == null || prior.id !== hist.currentSnapshotId);
  const factor4ShadowScore = imbalance != null && priorValid && prior
    ? clamp(imbalance * 1.4 + (imbalance - prior.imbalance) * 1.2)
    : null;
  const factor4Available = factor4ShadowScore != null && isFinite(factor4ShadowScore);
  const shadowAvailNonF1 = availableNonF1Weight
    - (f4?.score != null ? f4BaseWeight : 0)
    + (factor4Available ? f4BaseWeight : 0);
  const shadowAvailableBaseWeight = availBase
    - (f4?.score != null ? f4BaseWeight : 0)
    + (factor4Available ? f4BaseWeight : 0);
  const coverage3b = TOTAL_NON_F1_WEIGHT > 0 ? shadowAvailNonF1 / TOTAL_NON_F1_WEIGHT : 0;
  const factor4CoverageShadow: Factor4CoverageShadow = (() => {
    const base = {
      coverage: coverage3b,
      availableNonF1Weight: Math.round(shadowAvailNonF1 * 10) / 10,
      totalNonF1Weight: Math.round(TOTAL_NON_F1_WEIGHT * 10) / 10,
      adjScore,
      factor4LiveScore: f4?.score ?? null,
      factor4ShadowScore: factor4Available ? factor4ShadowScore : null,
      factor4Available,
      currentImbalance: imbalance,
      priorSnapshotId: priorValid && prior ? prior.id : null,
      priorSnapshotTakenAtMs: priorValid && prior ? prior.takenAtMs : null,
      priorSnapshotAgeSec: priorValid && prior ? Math.round(prior.ageSec * 10) / 10 : null,
      priorImbalance: priorValid && prior ? prior.imbalance : null,
      shadowAvailableBaseWeight: Math.round(shadowAvailableBaseWeight * 10) / 10,
      coverageFloor: FACTOR4_COVERAGE_FLOOR,
    };
    if (shadowAvailableBaseWeight < FACTOR4_COVERAGE_FLOOR) {
      return { ...base, available: false, shadowAdjScore: null,
        unavailableReason: `shadow available base weight ${shadowAvailableBaseWeight.toFixed(1)} below stated floor ${FACTOR4_COVERAGE_FLOOR} of ${TOTAL_BASE_WEIGHT.toFixed(1)} (no renormalization; unavailable weight 0)`,
        probUp: null, cappedProbUp: null, direction: null, probDir: null };
    }
    // No renormalization: denominator is the total, not the
    // available weight. (AdjScore x coverage given identical
    // scores, up to live adjScore's rounded factor-1 weight
    // ~1e-4 — the K-BUG-05 reconciliation; the substantive
    // difference here is the genuine-prior factor-4 term.)
    const shadowAdj = nonF1Sum(-1, { rank: 4, score: factor4Available ? factor4ShadowScore : null })
      / TOTAL_NON_F1_WEIGHT;
    const prob = isFinite(shadowAdj) ? shadowProb(shadowAdj) : null;
    if (!prob) {
      return { ...base, available: false, shadowAdjScore: null,
        unavailableReason: "non-finite shadow adjustment/probability from malformed inputs",
        probUp: null, cappedProbUp: null, direction: null, probDir: null };
    }
    return { ...base, available: true, unavailableReason: null,
      shadowAdjScore: shadowAdj, ...prob };
  })();

  // ---- Methodology A M9 settlement-shaped SHADOW (weight 0) ----
  // Standalone final-60s settlement-average probability: exact
  // Brownian average variance (tau_eff: Var = sigma1m^2*(T-40)/60
  // before the final minute, sigma1m^2*h^3/(3*60^2) inside it),
  // drift-adjusted forecast average (3m velocity, clamped), final-
  // minute locked prints as a LABELED estimate (locked avg = current
  // constituent median; observed 1s BRTI prints unavailable, never
  // presented as observed), plus constituent half-spread uncertainty
  // in the variance. Separate identity/storage/aggregates/display;
  // paired Brier vs live brain + market decides promotion, never
  // automatic. Computed after the live probability is final.
  const settlementShadow: Brain["settlementShadow"] = (() => {
    const base = {
      coverage,
      availableNonF1Weight: Math.round(availableNonF1Weight * 10) / 10,
      totalNonF1Weight: Math.round(TOTAL_NON_F1_WEIGHT * 10) / 10,
      adjScore, shadowAdjScore: null as number | null,
    };
    const closes = s.candles.map((c) => c.close).filter((c) => isFinite(c) && c > 0);
    const ret3 = closes.length > 3 ? Math.log(spot / (closes[closes.length - 4] ?? spot)) : null;
    const velPerMin = ret3 != null && isFinite(ret3) ? ret3 / 3 : 0;
    const drift = clamp(velPerMin, -sigma1m * 1.5, sigma1m * 1.5);
    const secsLeft = Math.max(0, (closeMs - now) / 1000);
    const tauEffSec = secsLeft > 60 ? secsLeft - 40 : (secsLeft ** 3) / (3 * 60 ** 2);
    const spreadUsd = freshSpots.length >= 2
      ? Math.max(...freshSpots.map((x) => x.price)) - Math.min(...freshSpots.map((x) => x.price))
      : null;
    const spreadVar = spreadUsd != null && spot > 0 ? ((spreadUsd / 2) / spot) ** 2 : 0;
    const sigmaAvg = Math.sqrt(Math.max(sigma1m ** 2 * (tauEffSec / 60) + spreadVar, 1e-12));
    let forecastAvg: number;
    let lockedPrintsEst: number | null = null;
    let lockedAvgEst: number | null = null;
    if (secsLeft <= 60) {
      lockedPrintsEst = Math.round(clamp(60 - secsLeft, 0, 60));
      lockedAvgEst = spot;
      const remaining = Math.max(60 - lockedPrintsEst, 0);
      const remainingForecast = spot * Math.exp(drift * (remaining / 120));
      forecastAvg = (lockedAvgEst * lockedPrintsEst + remainingForecast * remaining) / 60;
    } else {
      forecastAvg = spot * Math.exp(drift * Math.max(minsLeft - 0.5, 0));
    }
    const rawP = forecastAvg > 0 && target > 0 && isFinite(sigmaAvg) && sigmaAvg > 0
      ? clamp(phi(Math.log(forecastAvg / target) / sigmaAvg) * 100, 1.0, 99.0)
      : NaN;
    const detail = {
      forecastAvg: isFinite(forecastAvg) ? Math.round(forecastAvg * 100) / 100 : null,
      tauEffSec: Math.round(tauEffSec * 100) / 100,
      sigmaAvgPct: isFinite(sigmaAvg) ? Math.round(sigmaAvg * 100 * 10000) / 10000 : null,
      driftPctMin: Math.round(drift * 100 * 10000) / 10000,
      lockedPrintsEst, lockedAvgEst,
      spreadUsd: spreadUsd != null ? Math.round(spreadUsd * 100) / 100 : null,
    };
    if (!isFinite(rawP)) {
      return { ...base, ...detail, available: false,
        unavailableReason: "non-finite settlement-shaped probability from malformed inputs",
        probUp: null, cappedProbUp: null, direction: null, probDir: null };
    }
    const probUpS = displayHalfUp1(rawP);
    const dirS = exactDirection(rawP);
    const probDirS = displayHalfUp1(dirS === "UP" ? rawP : 100 - rawP);
    const cappedDirS = quiet.active ? Math.min(probDirS, QUIET_CAP) : probDirS;
    return { ...base, ...detail, available: true, unavailableReason: null,
      probUp: probUpS,
      cappedProbUp: dirS === "UP" ? cappedDirS : displayHalfUp1(100 - cappedDirS),
      direction: dirS, probDir: probDirS };
  })();

  // ---- Methodology A M10 sign-correction SHADOW (weight 0) ----
  // Identical equation/inputs/weights/renormalization/Quiet cap as
  // live, with only the verified corrections: Coinbase maker-side
  // signs flipped in factors 5/13/15 + Coinbase leg of 17 (+ buyers%),
  // word-boundary RSS tone in factor 24. Kraken/OKX taker sides and
  // factor 16 unchanged here (16 double-count = separate 3a shadow;
  // correlated-factor overconfidence is not corrected by fiat — it
  // is what paired Brier evidence must show). Live brain unchanged.
  const signcheckShadow: Brain["signcheckShadow"] = (() => {
    const corrections = [5, 13, 15, 17, 24].map((rank) => ({
      rank,
      liveScore: factors.find((f) => f.rank === rank)?.score ?? null,
      correctedScore: correctedScores.has(rank) ? correctedScores.get(rank) ?? null : null,
    }));
    const correctedBuyers = ratios.length
      ? r1(mean(ratios.map((r) => r.name === "Coinbase" ? 1 - r.buyPct : r.buyPct)) * 100)
      : null;
    const base = {
      coverage,
      availableNonF1Weight: Math.round(availableNonF1Weight * 10) / 10,
      totalNonF1Weight: Math.round(TOTAL_NON_F1_WEIGHT * 10) / 10,
      adjScore,
      liveBuyersPct: ratios.length ? r1(mean(ratios.map((r) => r.buyPct)) * 100) : null,
      correctedBuyersPct: correctedBuyers,
      corrections,
      rssToneLive: slow?.news?.rssTone ?? null,
      rssToneCorrected: slow?.news?.rssToneCorrected ?? null,
    };
    let numerator = 0;
    let denominator = 0;
    for (const f of factors) {
      if (f.rank === 1) continue;
      const score = correctedScores.has(f.rank) ? correctedScores.get(f.rank) ?? null : f.score;
      if (score != null && isFinite(score)) {
        numerator += f.baseWeight * score;
        denominator += f.baseWeight;
      }
    }
    if (!(denominator > 0)) {
      return { ...base, available: false, shadowAdjScore: null,
        unavailableReason: "no available non-factor-1 weight for sign-correction shadow",
        probUp: null, cappedProbUp: null, direction: null, probDir: null };
    }
    const shadowAdj = numerator / denominator;
    const prob = isFinite(shadowAdj) ? shadowProb(shadowAdj) : null;
    if (!prob) {
      return { ...base, available: false, shadowAdjScore: null,
        unavailableReason: "non-finite sign-correction shadow probability from malformed inputs",
        probUp: null, cappedProbUp: null, direction: null, probDir: null };
    }
    return { ...base, available: true, unavailableReason: null,
      shadowAdjScore: shadowAdj, ...prob };
  })();

  const buyersPct = ratios.length ? r1(mean(ratios.map((r) => r.buyPct)) * 100) : null;
  // Recording data-quality floor (K-BUG-03): evaluated on every read so
  // the UI can label a degraded display; maybeRecord enforces it.
  const lastCandle = s.candles[s.candles.length - 1];
  const candleAgeSec = lastCandle ? Math.max(0, (now - lastCandle.t) / 1000) : null;
  const qualityReasons: string[] = [];
  if (freshSpots.length < RECORDING_FLOOR.minFreshConstituents) {
    qualityReasons.push(`only ${freshSpots.length} fresh constituent(s) in spot median (floor ≥${RECORDING_FLOOR.minFreshConstituents} with known age ≤${RECORDING_FLOOR.maxConstituentAgeSec}s)`);
  }
  if (s.candles.length < RECORDING_FLOOR.minCandles) {
    qualityReasons.push(`only ${s.candles.length} 1m candles (floor ≥${RECORDING_FLOOR.minCandles})`);
  }
  if (candleAgeSec == null || candleAgeSec > RECORDING_FLOOR.maxCandleAgeSec) {
    qualityReasons.push(`last 1m candle ${candleAgeSec == null ? "missing" : `${Math.floor(candleAgeSec)}s old`} (floor ≤${RECORDING_FLOOR.maxCandleAgeSec}s)`);
  }
  if (rets60.length < RECORDING_FLOOR.minReturns60) {
    qualityReasons.push(`only ${rets60.length} returns in last 60m (floor ≥${RECORDING_FLOOR.minReturns60}; sigma would rest on the floor)`);
  }
  // Sigma validation (K-BUG-19): implausible sigma or a stale last
  // complete candle marks sigma degraded — below floor, nothing
  // permanent records on it; the value is never clamped/invented.
  if (sigma1m > SIGMA1M_MAX) {
    qualityReasons.push(`sigma1m ${(sigma1m * 100).toFixed(3)}%/min exceeds sanity bound ${(SIGMA1M_MAX * 100).toFixed(1)}%/min — bad print or corrupt candles suspected, sigma degraded`);
  }
  // Candle recency stays governed by the K-BUG-03 floor above
  // (last candle ≤360s): the Coinbase endpoint intermittently serves
  // a ~5m-stale cached response on a healthy feed (observed
  // 306–311s), so a tighter sigma-freshness bound would block
  // recording on normal lag. K-BUG-19 recency validation is that
  // floor plus partial-candle exclusion in returns().
  if (availBase < RECORDING_FLOOR.minAvailableBaseWeight) {
    qualityReasons.push(`available base weight ${availBase.toFixed(1)} of ${TOTAL_BASE_WEIGHT.toFixed(1)} (floor ≥${RECORDING_FLOOR.minAvailableBaseWeight})`);
  }
  const quality: DataQuality = {
    ok: qualityReasons.length === 0,
    reasons: qualityReasons,
    freshConstituents: freshSpots.length,
    candleCount: s.candles.length,
    candleAgeSec: candleAgeSec != null ? Math.round(candleAgeSec) : null,
    returns60: rets60.length,
    availableBaseWeight: Math.round(availBase * 10) / 10,
    totalBaseWeight: Math.round(TOTAL_BASE_WEIGHT * 10) / 10,
  };
  return {
    factors,
    version: BRAIN_VERSION, versionLabel: BRAIN_VERSION_LABEL,
    probUp: cappedProbUp, direction, probDir,
    flipRisk: displayHalfUp1(100 - probDir),
    uncappedProbUp, uncappedProbDir,
    uncappedFlipRisk: displayHalfUp1(100 - uncappedProbDirExact),
    quiet,
    sigma1m,
    buyersPct,
    sellersPct: buyersPct != null ? r1(100 - buyersPct) : null,
    weightedScore: weighted,
    availableCount: factors.filter((f) => f.score != null).length,
    staleWarning: stale ? "A constituent feed is stale (>30s) and excluded from the spot median — probability pulled toward 50." : null,
    quality,
    coverageShadow,
    factor16Shadow,
    factor4CoverageShadow,
    settlementShadow,
    signcheckShadow,
    hmmUnderflow,
  };
}

// ---------- Batch 2 freshness gate (verdict only) ----------
// Fail-closed paper verdict on stale/crossed inputs WITHOUT touching
// the brain: factor scores/weights/equation/direction/Quiet cap are
// computed exactly as before (rejecting these inputs inside factors
// would move live probabilities — a methodology change, not done).
// The gate only forces the $5 paper decision to WAIT / NO TRADE, in
// display and in the recorded trade/stake. Thresholds reuse the
// existing labeled bounds where they exist (client STALE >45s, tape
// warn >120s, candle floor 360s, liquidation validity 75m, GDELT
// cache drop 6h); slow-leg bounds are ~3-5x each leg's refresh TTL
// so normal cache lag never gates, only a leg still scoring long
// after it stopped refreshing. A missing leg is already weight 0 /
// labeled partial and does not gate; a present-but-stale leg does.
export const FRESHNESS_GATE = {
  maxSnapshotAgeSec: 45,
  maxTapeAgeSec: 120,
  maxCandleAgeSec: RECORDING_FLOOR.maxCandleAgeSec,
  maxLiqDataAgeMin: 15,
  maxLiqNewestAgeMin: 75,
  maxStableAgeMin: 30,
  maxWhaleSampleAgeMin: 15,
  maxRssAgeMin: 20,
  maxGdeltAgeMin: 360,
} as const;
export type FreshnessGate = {
  active: boolean; reasons: string[];
  snapshotAgeSec: number; tapeAgeSec: number | null;
  candleAgeSec: number | null;
  bookCrossed: boolean; kalshiCrossed: boolean;
  slowAgesMin: {
    liqData: number | null; liqNewest: number | null;
    stable: number | null; whaleSample: number | null;
    rss: number | null; gdelt: number | null;
  };
};
function freshnessGate(
  snap: Snapshot, slow: SlowData | null, brain: Brain | null, nowMs: number,
): FreshnessGate {
  const reasons: string[] = [];
  const snapshotAgeSec = Math.max(0, (nowMs - snap.at) / 1000);
  if (snapshotAgeSec > FRESHNESS_GATE.maxSnapshotAgeSec) {
    reasons.push(`snapshot ${Math.floor(snapshotAgeSec)}s old at verdict/receipt (>${FRESHNESS_GATE.maxSnapshotAgeSec}s)`);
  }
  const bestBid = snap.book?.bids[0]?.[0] ?? null;
  const bestAsk = snap.book?.asks[0]?.[0] ?? null;
  const bookCrossed = bestBid != null && bestAsk != null && bestBid >= bestAsk;
  if (bookCrossed) {
    reasons.push(`crossed Coinbase book (best bid ${fmt$(bestBid ?? 0)} ≥ best ask ${fmt$(bestAsk ?? 0)})`);
  }
  const m = snap.market;
  const crossedSide = (bidV: unknown, askV: unknown) => {
    const bid = posOrNull(bidV), ask = posOrNull(askV);
    return bid != null && ask != null && bid >= ask;
  };
  const yesCrossed = crossedSide(m?.yes_bid_dollars, m?.yes_ask_dollars);
  const noCrossed = crossedSide(m?.no_bid_dollars, m?.no_ask_dollars);
  const kalshiCrossed = yesCrossed || noCrossed;
  if (kalshiCrossed) {
    reasons.push(`crossed Kalshi quote (${yesCrossed ? "YES" : "NO"} bid ≥ ask)`);
  }
  const tapeNewest = snap.trades.length ? Math.max(...snap.trades.map((t) => t.time)) : null;
  const tapeAgeSec = tapeNewest != null ? Math.max(0, (snap.at - tapeNewest) / 1000) : null;
  if (tapeAgeSec != null && tapeAgeSec > FRESHNESS_GATE.maxTapeAgeSec) {
    reasons.push(`stale Coinbase tape (newest print ${Math.floor(tapeAgeSec)}s old, >${FRESHNESS_GATE.maxTapeAgeSec}s)`);
  }
  const lastCandle = snap.candles[snap.candles.length - 1];
  const candleAgeSec = lastCandle ? Math.max(0, (snap.at - lastCandle.t) / 1000) : null;
  // Coinbase candle recency + the rest of the floor ride quality
  // (below floor already blocks recording; Batch 2 also blocks the
  // displayed/recorded paper verdict instead of showing PAPER TRADE
  // on a degraded read).
  if (brain && !brain.quality.ok) {
    reasons.push(`below data-quality floor (${brain.quality.reasons.join("; ")})`);
  }
  // Kraken/ETH candle legs still scoring on stale candles (factors
  // 3/20): present-but-stale gates the verdict; missing is weight 0.
  const legCandleAge = (cs: Candle[]) => {
    const last = cs[cs.length - 1];
    return last ? Math.max(0, (snap.at - last.t) / 1000) : null;
  };
  const krAge = legCandleAge(snap.krakenCandles);
  if (brain?.factors[2]?.score != null && krAge != null && krAge > FRESHNESS_GATE.maxCandleAgeSec) {
    reasons.push(`stale Kraken candles feeding factor 3 (last ${Math.floor(krAge)}s old, >${FRESHNESS_GATE.maxCandleAgeSec}s)`);
  }
  const ethAge = legCandleAge(snap.ethCandles);
  if (brain?.factors[19]?.score != null && ethAge != null && ethAge > FRESHNESS_GATE.maxCandleAgeSec) {
    reasons.push(`stale ETH candles feeding factor 20 (last ${Math.floor(ethAge)}s old, >${FRESHNESS_GATE.maxCandleAgeSec}s)`);
  }
  // Slow legs: ages at use time (nowMs), from each leg's own fetch
  // instant — never the assembled slow-cache timestamp.
  const ageMin = (at: number | null | undefined) =>
    at != null && isFinite(at) ? Math.max(0, (nowMs - at) / 60_000) : null;
  const liq = slow?.liq ?? null;
  const liqDataAge = liq ? ageMin(liq.fetchedAt) : null;
  const liqNewestAge = liq && liqDataAge != null && isFinite(liq.newestAgeMin)
    ? liq.newestAgeMin + liqDataAge : null;
  if (liq && liqDataAge != null && liqDataAge > FRESHNESS_GATE.maxLiqDataAgeMin) {
    reasons.push(`stale liquidation leg (fetched ${liqDataAge.toFixed(0)}m ago, >${FRESHNESS_GATE.maxLiqDataAgeMin}m)`);
  } else if (liq && liqNewestAge != null && liqNewestAge > FRESHNESS_GATE.maxLiqNewestAgeMin
    && liq.newestAgeMin <= FRESHNESS_GATE.maxLiqNewestAgeMin) {
    // Frozen-at-fetch age still scores in factor 11; effective age
    // has left the last-60m validity window since.
    reasons.push(`liquidation newest print ${liqNewestAge.toFixed(0)}m old at verdict (>${FRESHNESS_GATE.maxLiqNewestAgeMin}m validity)`);
  }
  const whale = slow?.whale ?? null;
  const stableAge = whale?.stableChg1dPct != null ? ageMin(whale.stableFetchedAt) : null;
  if (whale?.stableChg1dPct != null && (stableAge == null || stableAge > FRESHNESS_GATE.maxStableAgeMin)) {
    reasons.push(`stale stablecoin leg (${stableAge == null ? "fetch age unknown" : `fetched ${stableAge.toFixed(0)}m ago`}, >${FRESHNESS_GATE.maxStableAgeMin}m)`);
  }
  const whaleSampleAge = whale?.whaleCount != null ? ageMin(whale.whaleSampledAt) : null;
  if (whale?.whaleCount != null && (whaleSampleAge == null || whaleSampleAge > FRESHNESS_GATE.maxWhaleSampleAgeMin)) {
    reasons.push(`stale whale sample (${whaleSampleAge == null ? "sample age unknown" : `last sample ${whaleSampleAge.toFixed(0)}m ago`}, >${FRESHNESS_GATE.maxWhaleSampleAgeMin}m)`);
  }
  const news = slow?.news ?? null;
  const rssAge = news?.rssTone != null ? ageMin(news.rssFetchedAt) : null;
  if (news?.rssTone != null && (rssAge == null || rssAge > FRESHNESS_GATE.maxRssAgeMin)) {
    reasons.push(`stale RSS news leg (${rssAge == null ? "fetch age unknown" : `fetched ${rssAge.toFixed(0)}m ago`}, >${FRESHNESS_GATE.maxRssAgeMin}m)`);
  }
  const gdeltAge = news?.gdeltTone != null && news.gdeltAgeMin != null
    ? news.gdeltAgeMin + Math.max(0, (nowMs - news.fetchedAt) / 60_000) : null;
  if (gdeltAge != null && gdeltAge > FRESHNESS_GATE.maxGdeltAgeMin) {
    reasons.push(`stale GDELT tone (${gdeltAge.toFixed(0)}m old, >${FRESHNESS_GATE.maxGdeltAgeMin}m)`);
  }
  const r1n = (v: number | null) => v == null ? null : Math.round(v * 10) / 10;
  return {
    active: reasons.length > 0, reasons,
    snapshotAgeSec: Math.round(snapshotAgeSec * 10) / 10,
    tapeAgeSec: tapeAgeSec != null ? Math.round(tapeAgeSec) : null,
    candleAgeSec: candleAgeSec != null ? Math.round(candleAgeSec) : null,
    bookCrossed, kalshiCrossed,
    slowAgesMin: {
      liqData: r1n(liqDataAge), liqNewest: r1n(liqNewestAge),
      stable: r1n(stableAge), whaleSample: r1n(whaleSampleAge),
      rss: r1n(rssAge), gdelt: r1n(gdeltAge),
    },
  };
}

// ---------- paper book discipline ----------
// Paper-book execution honesty (K-BUG-30, owner-approved Batch C
// 2026-12-27): the edge gate is NET of the Kalshi taker fee per
// contract, contracts are integer, and stake/fee/PnL are exactly
// executable: max integer contracts C with C*ask + fee(C) <= $5,
// fee(C) = ceil(0.07*C*ask*(1-ask) to the cent), stake = actual
// spend (<= $5). Stored `edge` is net edge from this change on;
// historical rows keep their recorded gross edge, never rewritten.
// Quiet Zone low-edge trigger remains gross (labeled as such) —
// changing Quiet activation is a separate gated decision.
export type BookLevel = { price: number; size: number };
export type PaperFill = {
  contracts: number; fee: number; stake: number;
  avgAsk: number | null; levelsUsed: number; walked: boolean;
};
// L2 (Methodology A): integer contracts only, walked through the
// real Kalshi book levels cheapest-first, taker fee rounded UP to
// the cent PER LEVEL (fee_i = ceil(0.07*c_i*p_i*(1-p_i) to cent)),
// total spend incl. fees <= $5. A single VWAP fee understates the
// executable cost when the fill walks levels; per-level rounding
// is the honest executable book. Prospective era only.
function paperFillLevels(levels: BookLevel[], budget = 5): PaperFill {
  const sorted = levels
    .filter((l) => isFinite(l.price) && l.price > 0 && l.price < 1 && isFinite(l.size) && Math.floor(l.size) >= 1)
    .map((l) => ({ price: l.price, size: Math.floor(l.size) }))
    .sort((a, b) => a.price - b.price);
  let remaining = budget;
  let contracts = 0;
  let cost = 0;
  let fee = 0;
  let levelsUsed = 0;
  for (const level of sorted) {
    if (remaining <= 0) break;
    const feeFor = (c: number) => Math.ceil(0.07 * c * level.price * (1 - level.price) * 100) / 100;
    let c = Math.min(level.size, Math.floor(remaining / level.price));
    while (c > 0 && c * level.price + feeFor(c) > remaining + 1e-9) c--;
    if (c < 1) break;
    const levelFee = feeFor(c);
    contracts += c;
    cost += c * level.price;
    fee += levelFee;
    remaining -= c * level.price + levelFee;
    levelsUsed++;
  }
  fee = Math.round(fee * 100) / 100;
  return {
    contracts, fee,
    stake: Math.round((cost + fee) * 100) / 100,
    avgAsk: contracts > 0 ? cost / contracts : null,
    levelsUsed, walked: levelsUsed > 1,
  };
}
function paperFill(askDir: number): PaperFill {
  // Single-level fallback (book unavailable): same integer/per-level
  // math on the best ask alone, labeled as such in the reason —
  // depth is never invented.
  return paperFillLevels([{ price: askDir, size: Number.MAX_SAFE_INTEGER }]);
}
const askLevelsFor = (snap: Snapshot, direction: "UP" | "DOWN"): BookLevel[] | null => {
  const levels = direction === "UP" ? snap.kalshiAskLevels?.yes : snap.kalshiAskLevels?.no;
  return levels && levels.length ? levels : null;
};
function paperDecision(
  probDir: number, askDir: number | null, quiet?: QuietZone,
  gate?: FreshnessGate | null, levels?: BookLevel[] | null,
) {
  const fill = levels && levels.length
    ? paperFillLevels(levels)
    : askDir != null && askDir > 0 && askDir < 1 ? paperFill(askDir) : null;
  // L2 consistency: quote ask and orderbook are fetched at different
  // instants and can disagree by several cents in a fast window.
  // When book levels exist, the executable ask IS the cheapest
  // level — displayed/stored askDir must match the fill the edge
  // was computed on, never the older quote.
  const execAsk = levels && levels.length
    ? Math.min(...levels.map((l) => l.price))
    : (askDir ?? null);
  const avgAsk = fill?.avgAsk ?? null;
  const netEdge = fill && avgAsk != null && fill.contracts > 0
    ? probDir / 100 - avgAsk - fill.fee / fill.contracts : null;
  const fillLabel = fill && fill.contracts > 0
    ? fill.walked
      ? `walked ${fill.levelsUsed} book levels, avg ask ${(avgAsk! * 100).toFixed(1)}¢, fees rounded up per level`
      : levels && levels.length
        ? `filled at best book level ${(avgAsk! * 100).toFixed(1)}¢, fee rounded up per level`
        : `single-ask fallback ${(avgAsk! * 100).toFixed(1)}¢ (Kalshi book depth unavailable, never invented), fee rounded up`
    : "no fill";
  // Batch 2 freshness gate first: stale/crossed inputs force WAIT /
  // NO TRADE whatever the edge or Quiet state. Edge stays shown for
  // honesty; brain probability/direction/Quiet cap are untouched.
  if (gate?.active) {
    return {
      trade: false, edge: netEdge,
      edgeBasis: quiet?.active ? "capped" as const : "uncapped" as const,
      stake: 0, contracts: null as number | null, fee: null as number | null,
      avgAsk, levelsUsed: fill?.levelsUsed ?? 0, fillLabel, askDir: execAsk,
      reason: `STALE — WAIT / NO TRADE (freshness gate, Batch 2): ${gate.reasons.join("; ")}. Brain probability, direction, and Quiet cap 58.0 unchanged — verdict gated only, never a rewritten call.${quiet?.active ? " Quiet Zone is also active (WAIT)." : ""} ${netEdge != null ? `Net edge ${(netEdge * 100).toFixed(2)}pts after fee shown for honesty, not traded.` : "Net edge unavailable — no live ask."}`,
    };
  }
  // Probability basis of the edge, labeled everywhere it is shown
  // (EDGE NET tile fix, owner-approved 2026-12-27): quiet decisions
  // price off the capped displayed probability, all others off the
  // uncapped brain read. The fee adjustment is identical either way.
  const edgeBasis = quiet?.active ? "capped" as const : "uncapped" as const;
  const basisLabel = `${edgeBasis} ${probDir.toFixed(1)} basis`;
  if (quiet?.active) {
    return {
      trade: false, edge: netEdge, edgeBasis, stake: 0, contracts: null as number | null, fee: null as number | null,
      avgAsk, levelsUsed: fill?.levelsUsed ?? 0, fillLabel, askDir: execAsk,
      reason: `QUIET ZONE — WAIT. ${quiet.reasons.join("; ")}. Confidence capped at ${quiet.cap.toFixed(1)} (uncapped shown in shadow log) — NO TRADE forced. ${netEdge != null ? `Net edge ${(netEdge * 100).toFixed(2)}pts after fee on ${basisLabel}` : "Net edge unavailable — no live ask"}`,
    };
  }
  if (execAsk == null || execAsk <= 0 || execAsk >= 1 || !fill || fill.contracts < 1 || netEdge == null) {
    return { trade: false, edge: null as number | null, edgeBasis, stake: 0, contracts: null as number | null, fee: null as number | null, avgAsk, levelsUsed: 0, fillLabel, askDir: execAsk, reason: "No live ask — NO TRADE" };
  }
  const edge = netEdge;
  const trade = edge >= 0.04 && (avgAsk ?? execAsk) >= 0.05 && (avgAsk ?? execAsk) <= 0.92 && probDir >= 55;
  if (!trade) {
    return {
      trade: false, edge, edgeBasis, stake: 0, contracts: null, fee: null,
      avgAsk, levelsUsed: fill.levelsUsed, fillLabel, askDir: execAsk,
      reason: probDir < 55 ? `Lean too weak (${probDir.toFixed(1)} < 55.0) — NO TRADE. Net edge ${(edge * 100).toFixed(2)}pts after fee on ${basisLabel}`
        : edge < 0.04 ? `Net edge ${(edge * 100).toFixed(2)}pts (after fee, ${basisLabel}) < 4.0 required — NO TRADE, price not worth it`
        : `Ask outside 5¢–92¢ discipline band — NO TRADE. Net edge ${(edge * 100).toFixed(2)}pts after fee on ${basisLabel}`,
    };
  }
  return {
    trade: true, edge, edgeBasis, stake: fill.stake, contracts: fill.contracts, fee: fill.fee,
    avgAsk, levelsUsed: fill.levelsUsed, fillLabel, askDir: execAsk,
    reason: `Net edge ${(edge * 100).toFixed(2)}pts after per-level fees on ${basisLabel} — $5 paper trade (${fill.contracts} integer contracts, ${fillLabel}, $${fill.stake.toFixed(2)} incl. $${fill.fee.toFixed(2)} fees)`,
  };
}

// ---------- record + grade ----------
// Grader bounds (K-BUG-08 safe part): pending-only + already-closed rows,
// oldest first, capped per pass so a settlement lag/outage can never make
// a poll re-fetch every stuck row. The same ticker is fetched once per
// short window across all five graders (dedupe cache), fetches run with a
// small concurrency cap, and a ticker that fails or is not settled yet
// backs off instead of being refetched every ~10s poll.
// K-BUG-07 (owner-approved 2026-12-27): grading is official-result-only
// in all five graders — Kalshi result exactly "yes" -> UP or "no" ->
// DOWN. The expiration_value fallback is removed; expiration value is
// metadata recorded only alongside an official result, never a grading
// input. No official result = row stays pending. Already-graded rows
// are never regraded or rewritten.
const GRADE_BATCH = 24;
// `at` is the fetch COMPLETION instant (Batch 3): the 15s TTL runs
// from when the response landed, not from when the request started,
// so a slow fetch cannot expire its own cache entry on arrival.
const gradeMarketCache = new Map<string, { at: number; mkt: any | null }>();
const gradeBackoffUntil = new Map<string, number>();
const gradeInFlight = new Map<string, Promise<any | null>>();

async function fetchGradeMarket(ticker: string): Promise<any | null> {
  const now = Date.now();
  const cached = gradeMarketCache.get(ticker);
  if (cached && now - cached.at < 15_000) return cached.mkt;
  if ((gradeBackoffUntil.get(ticker) ?? 0) > now) return null;
  // Single-flight per ticker (Batch 3): the five graders plus a
  // concurrent poll/cron share one Kalshi fetch for the same window.
  return coalesce(gradeInFlight, ticker, async () => {
    const data = await getJson(`https://api.elections.kalshi.com/trade-api/v2/markets/${ticker}`);
    const completedAt = Date.now();
    const mkt = data?.market && typeof data.market === "object" ? data.market : null;
    // Retention (Batch 3): evict oldest entries past 200 instead of
    // clearing the whole cache (which forced a refetch burst).
    while (gradeMarketCache.size >= 200) {
      const oldest = gradeMarketCache.keys().next().value;
      if (oldest == null) break;
      gradeMarketCache.delete(oldest);
    }
    gradeMarketCache.set(ticker, { at: completedAt, mkt });
    if (!mkt) {
      gradeBackoffUntil.set(ticker, completedAt + 60_000);
    } else if (mkt.result !== "yes" && mkt.result !== "no") {
      // No official result yet (an expiration value alone never settles
      // a row, K-BUG-07) — recheck in 30s, not on every poll.
      gradeBackoffUntil.set(ticker, completedAt + 30_000);
    } else {
      gradeBackoffUntil.delete(ticker);
    }
    return mkt;
  });
}

async function settledOutcome(
  ticker: string,
): Promise<{ result: "UP" | "DOWN"; expVal: number | null } | null> {
  const mkt = await fetchGradeMarket(ticker);
  if (!mkt) return null;
  // Batch 1: the returned market must be the market asked for. A
  // mismatched ticker is never graded against this row; back off and
  // leave the row pending rather than settling it on another window.
  if (mkt.ticker !== ticker) {
    logErr("grade ticker mismatch", new Error(`requested ${ticker}, Kalshi returned ${String(mkt.ticker)}`));
    gradeBackoffUntil.set(ticker, Date.now() + 60_000);
    return null;
  }
  // Official result only (K-BUG-07): anything other than exactly
  // "yes"/"no" leaves the row pending, whatever expiration_value,
  // spot, or BRTI approximation says.
  if (mkt.result !== "yes" && mkt.result !== "no") return null;
  const rawExp = mkt.expiration_value !== "" && mkt.expiration_value != null
    ? Number(mkt.expiration_value) : null;
  const expVal = rawExp != null && isFinite(rawExp) ? rawExp : null;
  return { result: mkt.result === "yes" ? "UP" : "DOWN", expVal };
}

// Run fn over items with at most 4 in flight; returns how many returned true.
async function gradeBatch<T>(items: T[], fn: (item: T) => Promise<boolean>): Promise<number> {
  let graded = 0;
  for (let i = 0; i < items.length; i += 4) {
    const outcomes = await Promise.all(items.slice(i, i + 4).map((item) => fn(item)));
    graded += outcomes.filter(Boolean).length;
  }
  return graded;
}

async function gradePending(ctx: Ctx): Promise<number> {
  const db = ctx.db<typeof schema>();
  const w = schema.windows;
  const pending = await db.select({
    id: w.id, ticker: w.ticker, direction: w.direction,
    trade: w.trade, contracts: w.contracts, stake: w.stake,
  }).from(w)
    .where(and(eq(w.status, "pending"), lt(w.closeTime, new Date())))
    .orderBy(asc(w.closeTime))
    .limit(GRADE_BATCH);
  return gradeBatch(pending, async (w) => {
    const outcome = await settledOutcome(w.ticker);
    if (!outcome) return false;
    const { result, expVal } = outcome;
    const correct = w.direction === result ? 1 : 0;
    let pnl: number | null = null;
    if (w.trade && w.contracts != null) pnl = correct ? w.contracts - w.stake : -w.stake;
    // Batch 1 grade guard: only a still-pending, result-IS-NULL row
    // may transition, and the update must return this exact ticker —
    // a concurrent pass that graded first (or any mismatch) counts
    // as not graded here and never overwrites the stored grade.
    const updated = await db.update(schema.windows)
      .set({ status: "graded", result, expirationValue: expVal, correct, pnl, gradedAt: new Date() })
      .where(and(
        eq(schema.windows.id, w.id),
        eq(schema.windows.ticker, w.ticker),
        eq(schema.windows.status, "pending"),
        isNull(schema.windows.result),
      ))
      .returning({ ticker: schema.windows.ticker });
    return updated.length === 1 && updated[0]?.ticker === w.ticker;
  });
}

// Missed-row persistence (K-BUG-03 + Batch 1 denominator): a missed
// row is written only for a Kalshi market actually observed (the
// current window at eligibility end, or a settled market returned by
// Kalshi after close) and only when no row exists for that ticker —
// windows and reasons are never invented. Inside the window the row
// is written only once recording eligibility has ended (close-20s),
// so a transient floor failure that recovers can still record (late
// cohort rules unchanged). Batch 1 closes the old final-20-seconds
// hole: if no pass ran in [close-20s, close), the settled-market list
// in the next snapshot reconciles the window as missed, so the
// denominator stays complete. Missed rows never grade and are
// excluded from record cohorts; no call is ever backfilled.
const observedMissedReasons = new Map<string, { reason: string; at: number }>();
function rememberMissedReason(ticker: string, reason: string): void {
  const now = Date.now();
  for (const [k, v] of observedMissedReasons) {
    if (now - v.at > 2 * 3600_000) observedMissedReasons.delete(k);
  }
  if (observedMissedReasons.size > 50) observedMissedReasons.clear();
  observedMissedReasons.set(ticker, { reason: reason.slice(0, 500), at: now });
}

// A Kalshi market object is usable for a missed row only with the
// exact series/ticker shape, finite floor_strike > 0, and a sane
// 15-minute open<close span — every stored field comes from Kalshi.
function observedMarket(m: any): { ticker: string; openMs: number; closeMs: number; floorStrike: number } | null {
  if (!m || typeof m !== "object") return null;
  if (typeof m.ticker !== "string" || !m.ticker.startsWith("KXBTC15M-")) return null;
  if (m.event_ticker != null && !(typeof m.event_ticker === "string" && m.event_ticker.startsWith("KXBTC15M-"))) return null;
  if (m.series_ticker != null && m.series_ticker !== "KXBTC15M") return null;
  const floorStrike = posOrNull(m.floor_strike);
  const openMs = new Date(m.open_time).getTime();
  const closeMs = new Date(m.close_time).getTime();
  if (floorStrike == null || !isFinite(openMs) || !isFinite(closeMs)) return null;
  const spanMs = closeMs - openMs;
  if (spanMs < 10 * 60_000 || spanMs > 20 * 60_000) return null;
  return { ticker: m.ticker, openMs, closeMs, floorStrike };
}

async function insertMissedRow(
  ctx: Ctx,
  mkt: { ticker: string; openMs: number; closeMs: number; floorStrike: number },
  reason: string,
  spot: number | null,
): Promise<boolean> {
  const db = ctx.db<typeof schema>();
  const existing = await db.select({ id: schema.windows.id }).from(schema.windows)
    .where(eq(schema.windows.ticker, mkt.ticker)).limit(1);
  if (existing.length) {
    observedMissedReasons.delete(mkt.ticker);
    return false;
  }
  const inserted = await db.insert(schema.windows).values({
    ticker: mkt.ticker,
    openTime: new Date(mkt.openMs),
    closeTime: new Date(mkt.closeMs),
    floorStrike: mkt.floorStrike,
    status: "missed",
    direction: null, probUp: null, probDir: null, flipRisk: null,
    askDir: null, edge: null, trade: 0, stake: 0, contracts: null, fee: null,
    spot,
    buyersPct: null, sellersPct: null,
    recordedAt: null, recordMinute: null, late: 0,
    factorsJson: null, brainVersion: BRAIN_VERSION, extremeJson: null,
    missedReason: reason.slice(0, 500),
  }).onConflictDoNothing().returning({ id: schema.windows.id });
  if (inserted.length) observedMissedReasons.delete(mkt.ticker);
  return inserted.length > 0;
}

async function ensureMissedRow(ctx: Ctx, snap: Snapshot, reason: string): Promise<boolean> {
  const mkt = observedMarket(snap.market);
  if (!mkt) return false;
  // Remember the contemporaneous reason even before eligibility ends,
  // so post-close reconciliation stores what was actually observed
  // instead of a generic reason (same process only; after a restart
  // the generic reconciled reason is used — never invented detail).
  rememberMissedReason(mkt.ticker, reason);
  if (!isCurrentMarket(snap.market, Date.now())) return false;
  const elapsedMin = (Date.now() - mkt.openMs) / 60_000;
  if (elapsedMin < 5 || Date.now() <= mkt.closeMs - 20_000) return false;
  return insertMissedRow(ctx, mkt, reason,
    isFinite(snap.spot) && snap.spot > 0 ? snap.spot : null);
}

// Batch 1 missed reconciliation: every settled KXBTC15M market Kalshi
// returns in this snapshot that closed with no windows row is a
// missed window (no call was recorded before eligibility ended) and
// is recorded as missed so the denominator is complete. Bounded to
// the record era: only windows opening at/after the earliest existing
// row — pre-record windows are never retroactively added, and with no
// rows at all nothing is reconciled. Spot/reason detail from the time
// is not invented: spot stays null and the reason is the observed
// contemporaneous reason when this process saw one, else an explicit
// reconciled-after-close label.
async function reconcileMissedWindows(ctx: Ctx, snap: Snapshot): Promise<number> {
  const now = Date.now();
  const seen = new Set<string>();
  const candidates: { ticker: string; openMs: number; closeMs: number; floorStrike: number }[] = [];
  for (const m of snap.settled) {
    const mkt = observedMarket(m);
    if (!mkt || mkt.closeMs > now || seen.has(mkt.ticker)) continue;
    seen.add(mkt.ticker);
    candidates.push(mkt);
  }
  if (!candidates.length) return 0;
  const db = ctx.db<typeof schema>();
  const earliest = await db.select({ openTime: schema.windows.openTime })
    .from(schema.windows).orderBy(asc(schema.windows.openTime)).limit(1);
  const anchorOpenMs = earliest[0]?.openTime.getTime();
  if (anchorOpenMs == null) return 0;
  let wrote = 0;
  for (const mkt of candidates) {
    if (mkt.openMs < anchorOpenMs) continue;
    const reason = observedMissedReasons.get(mkt.ticker)?.reason
      ?? "Recording unavailable: no call recorded before eligibility ended (close-20s); window reconciled as missed from Kalshi's settled-market list after close — contemporaneous reason unavailable, no call backfilled";
    if (await insertMissedRow(ctx, mkt, reason, null)) wrote++;
  }
  return wrote;
}

async function maybeRecord(ctx: Ctx, snap: Snapshot, brain: Brain, slow: SlowData | null): Promise<string> {
  const m = snap.market;
  if (!m) return "no-current-market";
  if (!isCurrentMarket(m, Date.now())) return "no-current-market";
  const db = ctx.db<typeof schema>();
  const openMs = new Date(m.open_time).getTime();
  const closeMs = new Date(m.close_time).getTime();
  // As-of boundary (K-BUG-18): eligibility, recordMinute, and the
  // late flag come from the brain's as-of instant (snap.at), not
  // the later write time — a brain computed before minute 5 is
  // never recorded as the minute-5 call; the next fresh snapshot
  // records instead. Wall clock still bounds the far side below
  // (never write after close-20s).
  const elapsedMin = (snap.at - openMs) / 60_000;
  const existing = await db.select({ id: schema.windows.id }).from(schema.windows)
    .where(eq(schema.windows.ticker, m.ticker)).limit(1);
  if (existing.length) return "already-recorded";
  if (elapsedMin < 5) {
    // Batch 1: a pre-minute-5 brain read that only lands after the
    // recording cutoff means no eligible read existed in time — the
    // window is missed (reason observed now), never recorded late
    // from a stale as-of and never dropped from the denominator.
    if (Date.now() > closeMs - 20_000) {
      const reason = "Recording unavailable: no brain read at/after minute 5 landed before the recording cutoff (close-20s) — no call recorded";
      const wrote = await ensureMissedRow(ctx, snap, reason);
      return wrote ? `missed-${reason}` : "too-late-to-call";
    }
    return "before-minute-5";
  }
  // Data-quality floor (K-BUG-03): below floor nothing is recorded into
  // the permanent record. Display continues labeled degraded; if the
  // feed recovers before close-20s the call records then (late rules
  // unchanged), otherwise a missed row carries the reason.
  if (!brain.quality.ok) {
    const reason = `below data-quality floor — ${brain.quality.reasons.join("; ")}`;
    rememberMissedReason(m.ticker, `Recording unavailable: ${reason}`);
    if (Date.now() > closeMs - 20_000) {
      await ensureMissedRow(ctx, snap, `Recording unavailable: ${reason}`);
      return `missed-${reason}`;
    }
    return `recording-blocked-${reason}`;
  }
  if (Date.now() > closeMs - 20_000) {
    // Batch 1: healthy read, but first seen after the recording
    // cutoff (app closed / cron gap). No call may be recorded now;
    // the window is recorded as missed so the denominator is whole.
    const reason = "Recording unavailable: first eligible read arrived after the recording cutoff (close-20s) — no call recorded";
    const wrote = await ensureMissedRow(ctx, snap, reason);
    return wrote ? `missed-${reason}` : "too-late-to-call";
  }
  const floorStrike = posOrNull(m.floor_strike);
  if (floorStrike == null) return "no-current-market";
  const askDir = posOrNull(brain.direction === "UP" ? m.yes_ask_dollars : m.no_ask_dollars);
  // Batch 2: freshness gate at the recording verdict instant. A
  // gated window still records direction/probability (quality floor
  // already passed) with trade=0/stake=0 — NO TRADE, never no call,
  // and never a paper trade on stale/crossed inputs.
  const gate = freshnessGate(snap, slow, brain, Date.now());
  const dec = paperDecision(brain.probDir, askDir != null && askDir < 1 ? askDir : null, brain.quiet, gate, askLevelsFor(snap, brain.direction));
  const recordedAt = new Date();
  const inserted = await db.insert(schema.windows).values({
    ticker: m.ticker,
    openTime: new Date(openMs),
    closeTime: new Date(closeMs),
    floorStrike,
    status: "pending",
    direction: brain.direction,
    probUp: brain.probUp,
    probDir: brain.probDir,
    flipRisk: brain.flipRisk,
    askDir: dec.askDir != null && dec.askDir < 1 ? dec.askDir : null,
    edge: dec.edge,
    trade: dec.trade ? 1 : 0,
    stake: dec.stake,
    contracts: dec.contracts,
    fee: dec.fee,
    spot: snap.spot,
    buyersPct: brain.buyersPct,
    sellersPct: brain.sellersPct,
    recordedAt,
    recordMinute: Math.round(elapsedMin * 10) / 10,
    late: elapsedMin > 6.5 ? 1 : 0,
    factorsJson: JSON.stringify(brain.factors),
    brainVersion: brain.version,
    // extremeJson stays null on 29-factor rows; only the preserved
    // extreme-v2-era rows carry a stored component breakdown.
    extremeJson: null,
  }).onConflictDoNothing().returning({ id: schema.windows.id });
  // Shadow logs (K-BUG-05 coverage-scaled + Batch 4 3a factor16 +
  // 3b factor4/coverage, all weight 0): each logged only when this
  // pass actually recorded the window, from the identical brain
  // read, so every paired comparison is same-instant by
  // construction. Below the floor nothing records and no shadow row
  // exists. Each shadow writes independently: a failure or an
  // unavailable shadow never un-records/blocks the live call or the
  // other shadows — it is logged and named in the return note.
  // Batch 4 unavailable shadows still store their row (status +
  // reason, null probabilities) so stale/missing inputs are
  // recorded as unavailable, never invented or silently skipped.
  const shadowNotes: string[] = [];
  if (inserted.length) {
    const common = {
      ticker: m.ticker,
      openTime: new Date(openMs),
      closeTime: new Date(closeMs),
      floorStrike,
      recordedAt,
      recordMinute: Math.round(elapsedMin * 10) / 10,
      late: elapsedMin > 6.5 ? 1 : 0,
      direction: brain.direction,
      quiet: brain.quiet.active ? 1 : 0,
      liveUncappedProbUp: brain.uncappedProbUp,
      liveCappedProbUp: brain.probUp,
      marketMidUp: marketMidUp(m),
    };
    // Gate E2 (2026-12-28): both stored executable asks (percent)
    // from this same market read/instant, persisted on every
    // shadow row written in this pass (coverage/factor16/factor4/
    // settlement/signcheck) so DOWN shadow calls price from a
    // stored NO ask, never derived (100 - UP ask forbidden).
    // Null when a side has no valid quote — that row is unpriced
    // for that side, counted, never invented. No new fetch.
    const { marketAskUp, marketAskDown } = marketAsks(m);
    if (!brain.coverageShadow) {
      shadowNotes.push("coverage-shadow-unavailable");
    } else {
      try {
        const sh = brain.coverageShadow;
        await db.insert(schema.coverageShadowLog).values({
          ...common,
          shadowDirection: sh.direction,
          shadowUncappedProbUp: sh.probUp,
          shadowCappedProbUp: sh.cappedProbUp,
          marketAskUp,
          marketAskDown,
          coverage: sh.coverage,
          availableNonF1Weight: sh.availableNonF1Weight,
          totalNonF1Weight: sh.totalNonF1Weight,
          availableBaseWeight: brain.quality.availableBaseWeight,
          adjScore: sh.adjScore,
          scaledAdjScore: sh.scaledAdjScore,
          shadowVersion: COVERAGE_SHADOW_VERSION,
        }).onConflictDoNothing();
      } catch (err) {
        logErr("coverage shadow log write", err);
        shadowNotes.push("coverage-shadow-failed");
      }
    }
    try {
      const sh = brain.factor16Shadow;
      await db.insert(schema.factor16ShadowLog).values({
        ...common,
        status: sh.available ? "available" as const : "unavailable" as const,
        unavailableReason: sh.unavailableReason,
        shadowDirection: sh.direction,
        shadowUncappedProbUp: sh.probUp,
        shadowCappedProbUp: sh.cappedProbUp,
        marketAskUp,
        marketAskDown,
        coverage: sh.coverage,
        availableNonF1Weight: sh.availableNonF1Weight,
        totalNonF1Weight: sh.totalNonF1Weight,
        availableBaseWeight: brain.quality.availableBaseWeight,
        adjScore: sh.adjScore,
        shadowAdjScore: sh.shadowAdjScore,
        factor16Score: sh.factor16Score,
        factor16Available: sh.factor16Available ? 1 : 0,
        shadowVersion: FACTOR16_SHADOW_VERSION,
      }).onConflictDoNothing();
      if (!sh.available) shadowNotes.push("factor16-shadow-unavailable");
    } catch (err) {
      logErr("factor16 shadow log write", err);
      shadowNotes.push("factor16-shadow-failed");
    }
    try {
      const sh = brain.factor4CoverageShadow;
      await db.insert(schema.factor4CoverageShadowLog).values({
        ...common,
        status: sh.available ? "available" as const : "unavailable" as const,
        unavailableReason: sh.unavailableReason,
        shadowDirection: sh.direction,
        shadowUncappedProbUp: sh.probUp,
        shadowCappedProbUp: sh.cappedProbUp,
        marketAskUp,
        marketAskDown,
        coverage: sh.coverage,
        availableNonF1Weight: sh.availableNonF1Weight,
        totalNonF1Weight: sh.totalNonF1Weight,
        availableBaseWeight: brain.quality.availableBaseWeight,
        shadowAvailableBaseWeight: sh.shadowAvailableBaseWeight,
        coverageFloor: sh.coverageFloor,
        adjScore: sh.adjScore,
        shadowAdjScore: sh.shadowAdjScore,
        factor4LiveScore: sh.factor4LiveScore,
        factor4ShadowScore: sh.factor4ShadowScore,
        factor4Available: sh.factor4Available ? 1 : 0,
        currentImbalance: sh.currentImbalance,
        priorSnapshotId: sh.priorSnapshotId,
        priorSnapshotTakenAt: sh.priorSnapshotTakenAtMs != null
          ? new Date(sh.priorSnapshotTakenAtMs) : null,
        priorSnapshotAgeSec: sh.priorSnapshotAgeSec,
        priorImbalance: sh.priorImbalance,
        shadowVersion: FACTOR4_COVERAGE_SHADOW_VERSION,
      }).onConflictDoNothing();
      if (!sh.available) shadowNotes.push("factor4-coverage-shadow-unavailable");
    } catch (err) {
      logErr("factor4 coverage shadow log write", err);
      shadowNotes.push("factor4-coverage-shadow-failed");
    }
    try {
      const sh = brain.settlementShadow;
      await db.insert(schema.settlementShadowLog).values({
        ...common,
        status: sh.available ? "available" as const : "unavailable" as const,
        unavailableReason: sh.unavailableReason,
        shadowDirection: sh.direction,
        shadowUncappedProbUp: sh.probUp,
        shadowCappedProbUp: sh.cappedProbUp,
        marketAskUp,
        marketAskDown,
        coverage: sh.coverage,
        availableNonF1Weight: sh.availableNonF1Weight,
        totalNonF1Weight: sh.totalNonF1Weight,
        availableBaseWeight: brain.quality.availableBaseWeight,
        adjScore: sh.adjScore,
        shadowAdjScore: sh.shadowAdjScore,
        forecastAvg: sh.forecastAvg,
        tauEffSec: sh.tauEffSec,
        sigmaAvgPct: sh.sigmaAvgPct,
        driftPctMin: sh.driftPctMin,
        lockedPrintsEst: sh.lockedPrintsEst,
        lockedAvgEst: sh.lockedAvgEst,
        spreadUsd: sh.spreadUsd,
        shadowVersion: SETTLEMENT_SHADOW_VERSION,
      }).onConflictDoNothing();
      if (!sh.available) shadowNotes.push("settlement-shadow-unavailable");
    } catch (err) {
      logErr("settlement shadow log write", err);
      shadowNotes.push("settlement-shadow-failed");
    }
    try {
      const sh = brain.signcheckShadow;
      await db.insert(schema.signcheckShadowLog).values({
        ...common,
        status: sh.available ? "available" as const : "unavailable" as const,
        unavailableReason: sh.unavailableReason,
        shadowDirection: sh.direction,
        shadowUncappedProbUp: sh.probUp,
        shadowCappedProbUp: sh.cappedProbUp,
        marketAskUp,
        marketAskDown,
        coverage: sh.coverage,
        availableNonF1Weight: sh.availableNonF1Weight,
        totalNonF1Weight: sh.totalNonF1Weight,
        availableBaseWeight: brain.quality.availableBaseWeight,
        adjScore: sh.adjScore,
        shadowAdjScore: sh.shadowAdjScore,
        liveBuyersPct: sh.liveBuyersPct,
        correctedBuyersPct: sh.correctedBuyersPct,
        correctionsJson: JSON.stringify(sh.corrections),
        rssToneLive: sh.rssToneLive,
        rssToneCorrected: sh.rssToneCorrected,
        shadowVersion: SIGNCHECK_SHADOW_VERSION,
      }).onConflictDoNothing();
      if (!sh.available) shadowNotes.push("signcheck-shadow-unavailable");
    } catch (err) {
      logErr("signcheck shadow log write", err);
      shadowNotes.push("signcheck-shadow-failed");
    }
  }
  const baseNote = elapsedMin > 6.5 ? "recorded-late" : "recorded-minute-5";
  return shadowNotes.length ? `${baseNote}+${shadowNotes.join("+")}` : baseNote;
}

// ---------- Quiet Zone shadow log ----------
// One row per window, written on first QUIET entry at/after minute 5 (the
// decision point; price starts near target every window, so pre-minute-5
// entries would be trivial). Never written after close — no hindsight rows.
// Gate E2 (2026-12-28): stored executable asks from one market
// read, percent, rounded to 0.1, null when the side's quote is
// absent/invalid or >=100% — identical rule for UP and DOWN and
// for every shadow log (the rule signcheck already used). A null
// ask means unpriced for that side; deriving 100 - other-side
// ask is forbidden (the spread makes it wrong).
function marketAsks(m: any): { marketAskUp: number | null; marketAskDown: number | null } {
  const pct = (raw: unknown): number | null => {
    const v = posOrNull(raw);
    return v != null && v < 1 ? Math.round(v * 1000) / 10 : null;
  };
  return { marketAskUp: pct(m?.yes_ask_dollars), marketAskDown: pct(m?.no_ask_dollars) };
}

// Market-mid UP probability at the logging instant (paired Brier
// comparator). Null when no two-sided quote — never invented.
function marketMidUp(m: any): number | null {
  // Quote validation (K-BUG-22 comparator half): a crossed or
  // out-of-range quote is not a Brier comparator — null, excluded
  // from paired Brier, never invented. Shadow-only; no live
  // probability reads this.
  const bid = posOrNull(m?.yes_bid_dollars), ask = posOrNull(m?.yes_ask_dollars);
  return bid != null && ask != null && bid < ask && ask < 1
    ? Math.round(((bid + ask) / 2) * 1000) / 10 : null;
}

async function ensureQuietLog(ctx: Ctx, snap: Snapshot, brain: Brain): Promise<void> {
  const m = snap.market;
  // Below the data-quality floor nothing permanent is logged (K-BUG-03).
  if (!m || !brain.quiet.active || !brain.quality.ok || !isCurrentMarket(m, Date.now())) return;
  const openMs = new Date(m.open_time).getTime();
  const closeMs = new Date(m.close_time).getTime();
  // As-of boundary (K-BUG-18): entry minute/time are the brain's
  // as-of instant; wall clock only bounds the far side.
  const elapsedMin = (snap.at - openMs) / 60_000;
  if (elapsedMin < 5 || Date.now() > closeMs - 20_000) return;
  const db = ctx.db<typeof schema>();
  const existing = await db.select({ id: schema.quietZoneLog.id }).from(schema.quietZoneLog)
    .where(eq(schema.quietZoneLog.ticker, m.ticker)).limit(1);
  if (existing.length) return;
  const askDir = brain.quiet.askDir;
  const would = paperDecision(brain.uncappedProbDir, askDir, undefined, null, askLevelsFor(snap, brain.direction));
  await db.insert(schema.quietZoneLog).values({
    ticker: m.ticker,
    openTime: new Date(openMs),
    closeTime: new Date(closeMs),
    floorStrike: Number(m.floor_strike),
    enteredAt: new Date(snap.at),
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
    shadowVersion: QUIET_SHADOW_VERSION,
    spot: snap.spot,
  }).onConflictDoNothing();
}

async function gradeQuietLog(ctx: Ctx): Promise<number> {
  const db = ctx.db<typeof schema>();
  const q = schema.quietZoneLog;
  const rows = await db.select({
    id: q.id, ticker: q.ticker, direction: q.direction,
    wouldTrade: q.wouldTrade, wouldContracts: q.wouldContracts, wouldStake: q.wouldStake,
  }).from(q)
    .where(and(isNull(q.result), lt(q.closeTime, new Date())))
    .orderBy(asc(q.closeTime))
    .limit(GRADE_BATCH);
  return gradeBatch(rows, async (w) => {
    const outcome = await settledOutcome(w.ticker);
    if (!outcome) return false;
    const { result, expVal } = outcome;
    const correct = w.direction === result ? 1 : 0;
    const wouldPnl = w.wouldTrade && w.wouldContracts != null
      ? Math.round((correct ? w.wouldContracts - w.wouldStake : -w.wouldStake) * 100) / 100
      : null;
    // Batch 1 grade guard (see gradePending): result-IS-NULL only,
    // returned ticker must match, never overwrite a stored grade.
    const updated = await db.update(schema.quietZoneLog)
      .set({ result, expirationValue: expVal, correct, wouldPnl, gradedAt: new Date() })
      .where(and(
        eq(schema.quietZoneLog.id, w.id),
        eq(schema.quietZoneLog.ticker, w.ticker),
        isNull(schema.quietZoneLog.result),
      ))
      .returning({ ticker: schema.quietZoneLog.ticker });
    return updated.length === 1 && updated[0]?.ticker === w.ticker;
  });
}

// Radar shadow log: first reading at/after minute 5 per window, weight 0.
async function ensureRadarLog(ctx: Ctx, snap: Snapshot, brain: Brain, radar: Radar | null): Promise<void> {
  const m = snap.market;
  if (!m || !radar || !brain.quality.ok || !isCurrentMarket(m, Date.now())) return;
  const openMs = new Date(m.open_time).getTime();
  const closeMs = new Date(m.close_time).getTime();
  // As-of boundary (K-BUG-18): logged minute/time are the brain's
  // as-of instant; wall clock only bounds the far side.
  const elapsedMin = (snap.at - openMs) / 60_000;
  if (elapsedMin < 5 || Date.now() > closeMs - 20_000) return;
  const db = ctx.db<typeof schema>();
  const existing = await db.select({ id: schema.radarShadowLog.id }).from(schema.radarShadowLog)
    .where(eq(schema.radarShadowLog.ticker, m.ticker)).limit(1);
  if (existing.length) return;
  await db.insert(schema.radarShadowLog).values({
    ticker: m.ticker,
    openTime: new Date(openMs), closeTime: new Date(closeMs),
    floorStrike: Number(m.floor_strike),
    loggedAt: new Date(snap.at),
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
    // Gate E2: both asks from this same market read at the radar
    // logged instant (labeled radar instant — the first reading
    // at/after minute 5, not necessarily the minute-5 lock).
    ...marketAsks(m),
    scalpState: radar.scalp.state,
    scalpSide: radar.scalp.pick?.side ?? null,
    shadow12Agreeing: radar.shadow12.agreeing,
    shadow12Available: radar.shadow12.available,
    shadowVersion: radar.shadowVersion,
  }).onConflictDoNothing();
}

async function gradeRadarLog(ctx: Ctx): Promise<number> {
  const db = ctx.db<typeof schema>();
  const t = schema.radarShadowLog;
  const rows = await db.select({ id: t.id, ticker: t.ticker }).from(t)
    .where(and(isNull(t.result), lt(t.closeTime, new Date())))
    .orderBy(asc(t.closeTime))
    .limit(GRADE_BATCH);
  return gradeBatch(rows, async (w) => {
    const outcome = await settledOutcome(w.ticker);
    if (!outcome) return false;
    const { result, expVal } = outcome;
    // Batch 1 grade guard (see gradePending).
    const updated = await db.update(schema.radarShadowLog)
      .set({ result, expirationValue: expVal, gradedAt: new Date() })
      .where(and(
        eq(schema.radarShadowLog.id, w.id),
        eq(schema.radarShadowLog.ticker, w.ticker),
        isNull(schema.radarShadowLog.result),
      ))
      .returning({ ticker: schema.radarShadowLog.ticker });
    return updated.length === 1 && updated[0]?.ticker === w.ticker;
  });
}

// Tau_eff lens shadow log: one prospective reading per window+stratum
// (minute-5 baseline, 120-60s pre-final, final-minute 60-45/45-30/
// 30-15/15-5s; <5s and mid-window display-only). The 1-minute server
// pass captures baseline + 15-5s every window even with the app closed;
// other strata capture while polls run. Weight 0 — the 29-factor call, the $5
// book, and the graded record are untouched. No backfill, ever.
async function ensureTauLog(ctx: Ctx, snap: Snapshot, brain: Brain, radar: Radar | null): Promise<void> {
  const m = snap.market;
  if (!m || !radar || !brain.quality.ok || !isCurrentMarket(m, Date.now())) return;
  const tau = radar.lens.tauEff;
  if (["<5s excluded", "mid-window"].includes(tau.stratum)) return;
  const openMs = new Date(m.open_time).getTime();
  const closeMs = new Date(m.close_time).getTime();
  // As-of boundary (K-BUG-18): the stratum was computed from the
  // brain as-of (radarFor), so the logged row must satisfy the
  // same boundary at that instant — an older brain/lens read is
  // never relabeled as a later stratum. Wall clock still bounds
  // the far side (no write in the final 4s).
  if (snap.at < openMs || snap.at > closeMs - 4_000 || Date.now() > closeMs - 4_000) return;
  const db = ctx.db<typeof schema>();
  const existing = await db.select({ id: schema.tauLensLog.id }).from(schema.tauLensLog)
    .where(and(eq(schema.tauLensLog.ticker, m.ticker), eq(schema.tauLensLog.stratum, tau.stratum)))
    .limit(1);
  if (existing.length) return;
  await db.insert(schema.tauLensLog).values({
    ticker: m.ticker, stratum: tau.stratum,
    openTime: new Date(openMs), closeTime: new Date(closeMs),
    floorStrike: Number(m.floor_strike),
    loggedAt: new Date(snap.at),
    secsLeft: tau.secsLeft, tauEffSec: tau.tauEffSec,
    tauUpPct: tau.upPct, lensUpPct: radar.lens.upPct,
    brainProbUp: brain.uncappedProbUp,
    kronos29ProbUp: brain.uncappedProbUp,
    marketMidUp: marketMidUp(m),
    lockedPrintsEst: tau.lockedPrintsEst,
    shadowVersion: TAU_SHADOW_VERSION,
  }).onConflictDoNothing();
}

async function gradeTauLog(ctx: Ctx): Promise<number> {
  const db = ctx.db<typeof schema>();
  const t = schema.tauLensLog;
  const rows = await db.select({ id: t.id, ticker: t.ticker }).from(t)
    .where(and(isNull(t.result), lt(t.closeTime, new Date())))
    .orderBy(asc(t.closeTime))
    .limit(GRADE_BATCH);
  return gradeBatch(rows, async (w) => {
    const outcome = await settledOutcome(w.ticker);
    if (!outcome) return false;
    const { result, expVal } = outcome;
    // Batch 1 grade guard (see gradePending).
    const updated = await db.update(schema.tauLensLog)
      .set({ result, expirationValue: expVal, gradedAt: new Date() })
      .where(and(
        eq(schema.tauLensLog.id, w.id),
        eq(schema.tauLensLog.ticker, w.ticker),
        isNull(schema.tauLensLog.result),
      ))
      .returning({ ticker: schema.tauLensLog.ticker });
    return updated.length === 1 && updated[0]?.ticker === w.ticker;
  });
}

// Coverage shadow grading: official yes/no only (K-BUG-07), same
// settledOutcome path as every other grader. Expiration value is
// metadata only; no official result = row stays pending.
async function gradeCoverageShadowLog(ctx: Ctx): Promise<number> {
  const db = ctx.db<typeof schema>();
  const t = schema.coverageShadowLog;
  const rows = await db.select({ id: t.id, ticker: t.ticker }).from(t)
    .where(and(isNull(t.result), lt(t.closeTime, new Date())))
    .orderBy(asc(t.closeTime))
    .limit(GRADE_BATCH);
  return gradeBatch(rows, async (w) => {
    const outcome = await settledOutcome(w.ticker);
    if (!outcome) return false;
    const { result, expVal } = outcome;
    // Batch 1 grade guard (see gradePending).
    const updated = await db.update(schema.coverageShadowLog)
      .set({ result, expirationValue: expVal, gradedAt: new Date() })
      .where(and(
        eq(schema.coverageShadowLog.id, w.id),
        eq(schema.coverageShadowLog.ticker, w.ticker),
        isNull(schema.coverageShadowLog.result),
      ))
      .returning({ ticker: schema.coverageShadowLog.ticker });
    return updated.length === 1 && updated[0]?.ticker === w.ticker;
  });
}

// Batch 4 shadow grading (3a + 3b): official yes/no only, same
// settledOutcome path as every other grader. Available and
// unavailable rows both grade (outcome is a fact either way;
// unavailable rows stay excluded from Brier by their null
// probability). Expiration value is metadata only; no official
// result = row stays pending. Each shadow grades only its own rows.
async function gradeBatch4ShadowLog(
  ctx: Ctx,
  table: typeof schema.factor16ShadowLog,
): Promise<number> {
  const db = ctx.db<typeof schema>();
  const t = table;
  const rows = await db.select({ id: t.id, ticker: t.ticker }).from(t)
    .where(and(isNull(t.result), lt(t.closeTime, new Date())))
    .orderBy(asc(t.closeTime))
    .limit(GRADE_BATCH);
  return gradeBatch(rows, async (w) => {
    const outcome = await settledOutcome(w.ticker);
    if (!outcome) return false;
    const { result, expVal } = outcome;
    // Batch 1 grade guard (see gradePending): result-IS-NULL only,
    // returned ticker must match, never overwrite a stored grade.
    const updated = await db.update(t)
      .set({ result, expirationValue: expVal, gradedAt: new Date() })
      .where(and(eq(t.id, w.id), eq(t.ticker, w.ticker), isNull(t.result)))
      .returning({ ticker: t.ticker });
    return updated.length === 1 && updated[0]?.ticker === w.ticker;
  });
}
const gradeFactor16ShadowLog = (ctx: Ctx) =>
  gradeBatch4ShadowLog(ctx, schema.factor16ShadowLog);
// Identical grading columns by construction (see schema.ts); the
// cast is confined to this grader.
const gradeFactor4CoverageShadowLog = (ctx: Ctx) =>
  gradeBatch4ShadowLog(ctx, schema.factor4CoverageShadowLog as unknown as typeof schema.factor16ShadowLog);
const gradeSettlementShadowLog = (ctx: Ctx) =>
  gradeBatch4ShadowLog(ctx, schema.settlementShadowLog as unknown as typeof schema.factor16ShadowLog);
const gradeSigncheckShadowLog = (ctx: Ctx) =>
  gradeBatch4ShadowLog(ctx, schema.signcheckShadowLog as unknown as typeof schema.factor16ShadowLog);

// Compute-once radar/Weather memo (Batch 3): the 10,000-path Weather
// ensemble (inside computeRadar) runs once per exact input set. The
// key is the full serialized RadarInput, so a hit is by construction
// the identical computation — same seed, spot, sigma, quotes, factor
// scores, closes, and graded bias cohort — and returns the identical
// Radar object. Any input change misses and recomputes. One entry
// only (retention: no unbounded growth); concurrent poll + cron on
// the same snapshot share the result instead of re-running 10k paths.
let radarMemo: { key: string; radar: Radar | null } | null = null;

function radarFor(snap: Snapshot, brain: Brain, graded: { direction: string | null; probDir: number | null; result: string | null }[]): Radar | null {
  const m = snap.market;
  if (!m) return null;
  const openMs = new Date(m.open_time).getTime();
  const closeMs = new Date(m.close_time).getTime();
  const quoteOrNull = (v: any) => { const n = posOrNull(v); return n != null && n < 1 ? n : null; };
  const input = {
    seed: String(m.ticker),
    direction: brain.direction,
    uncappedProbUp: brain.uncappedProbUp,
    uncappedProbDir: brain.uncappedProbDir,
    quietActive: brain.quiet.active,
    spot: snap.spot,
    target: posOrNull(m.floor_strike) ?? 0,
    // As-of (K-BUG-18): radar/tau strata are computed at the brain's
    // as-of instant so a logged stratum always matches the brain
    // read it is paired with.
    minsLeft: Math.max(0, (closeMs - snap.at) / 60_000),
    elapsedMin: Math.max(0, (snap.at - openMs) / 60_000),
    closes: snap.candles.map((c) => c.close),
    sigma1m: brain.sigma1m,
    buyersPct: brain.buyersPct,
    chopPct: brain.quiet.chopPct,
    factors: brain.factors,
    // Fresh constituents only (K-BUG-04): radar coverage counts venues
    // actually in the median; excluded venues are labeled in state.
    spots: snap.spots.filter((x) => x.included),
    yesAsk: quoteOrNull(m.yes_ask_dollars), yesBid: quoteOrNull(m.yes_bid_dollars),
    noAsk: quoteOrNull(m.no_ask_dollars), noBid: quoteOrNull(m.no_bid_dollars),
    kalshiNear: snap.kalshiNear,
    graded,
  };
  const key = JSON.stringify(input);
  if (radarMemo && radarMemo.key === key) return radarMemo.radar;
  const radar = computeRadar(input);
  radarMemo = { key, radar };
  return radar;
}

let snapshotInserting = false;
async function storeSnapshot(ctx: Ctx, snap: Snapshot): Promise<BookHistory> {
  const db = ctx.db<typeof schema>();
  const sn = schema.snapshots;
  const recent = await db.select({
    id: sn.id,
    takenAt: sn.takenAt, spot: sn.spot, imbalance: sn.imbalance,
    askNear: sn.askNear, bidNear: sn.bidNear,
  }).from(sn)
    .orderBy(desc(sn.id)).limit(30);
  // Batch 4 shadow 3b genuinely-prior snapshot: the most recent
  // stored snapshot aged 45-300s at this brain's as-of. Read BEFORE
  // any insert for the current snapshot below, so it can never be
  // the current snapshot itself; the 45s minimum age also excludes
  // near-self rows stored seconds ago by a concurrent poll. No such
  // row -> null -> shadow factor 4 unavailable, never invented.
  const shadowPriorRow = recent.find((r) => {
    const ageSec = (snap.at - r.takenAt.getTime()) / 1000;
    return ageSec >= FACTOR4_PRIOR_MIN_AGE_SEC && ageSec <= FACTOR4_PRIOR_MAX_AGE_SEC
      && isFinite(r.imbalance);
  });
  const shadowPrior: ShadowPriorSnapshot | null = shadowPriorRow
    ? {
        id: shadowPriorRow.id,
        takenAtMs: shadowPriorRow.takenAt.getTime(),
        imbalance: shadowPriorRow.imbalance,
        ageSec: (snap.at - shadowPriorRow.takenAt.getTime()) / 1000,
      }
    : null;
  let currentSnapshotId: number | null = null;
  const prevImb = recent[0]?.imbalance ?? null;
  // Age of the prior snapshot vs this brain's as-of (K-BUG-24):
  // factor 4's decay is only meaningful against a recent snapshot.
  const prevImbalanceAgeSec = recent[0] ? Math.max(0, (snap.at - recent[0].takenAt.getTime()) / 1000) : null;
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
    // As-of (K-BUG-18): the book point is timestamped at the brain
    // as-of instant it was observed, not the later write time.
    if (snap.at - lastAt > 40_000 && !snapshotInserting) {
      // Check-and-set is synchronous, so a concurrent poll/cron that read
      // the same stale `recent` cannot insert a duplicate book point.
      snapshotInserting = true;
      try {
        const insertedSnap = await db.insert(schema.snapshots).values({
          takenAt: new Date(snap.at),
          spot: snap.spot, imbalance: imb, bidDepth, askDepth,
          askNear, bidNear, bestAsk, bestBid,
        }).returning({ id: schema.snapshots.id });
        currentSnapshotId = insertedSnap[0]?.id ?? null;
      } finally {
        snapshotInserting = false;
      }
      points.push({ t: snap.at, spot: snap.spot, askNear, bidNear });
      // Keep ~2 days of 1-minute captures; older points serve no factor.
      await db.delete(schema.snapshots)
        .where(lt(schema.snapshots.takenAt, new Date(Date.now() - 48 * 3600_000)))
        .catch((err) => logErr("snapshot prune", err));
    } else if (!points.length || snap.at - (points[points.length - 1]?.t ?? 0) > 15_000) {
      // Throttled insert: still hand the brain the current reading in-memory
      // so the diff span stays fresh between stored snapshots.
      points.push({ t: snap.at, spot: snap.spot, askNear, bidNear });
    }
  }
  return { prevImbalance: prevImb, prevImbalanceAgeSec, points, shadowPrior, currentSnapshotId };
}

// ---------- M18 canonical server-side Quiet counters ----------
// Brain-zone calling/observing state entries observed by server
// passes (getState polls + 1-minute cron), validated inputs only:
// live brain, current market, data-quality floor passed. First
// validated observation counts as an entry; each category change
// counts one entry. Flips between server passes can be missed —
// labeled in UI, never invented. Replaces device-observed counters
// (preference flips, closed-app flips, and unvalidated stored JSON
// can no longer move the canonical count). Your-zone ($ slider)
// live read may differ; counters are brain-zone canonical.
export type QuietCounterCategory = "calling" | "observing";
export function quietCounterTransition(
  prev: { calls: number; observing: number; observations: number; lastCategory: string | null },
  category: QuietCounterCategory,
): { calls: number; observing: number; observations: number; lastCategory: QuietCounterCategory } {
  const entered = prev.lastCategory !== category;
  return {
    calls: prev.calls + (entered && category === "calling" ? 1 : 0),
    observing: prev.observing + (entered && category === "observing" ? 1 : 0),
    observations: prev.observations + 1,
    lastCategory: category,
  };
}
type QuietCountersState = {
  ticker: string; calls: number; observing: number; observations: number;
  lastCategory: string | null; counterVersion: string; updatedAt: string;
  definition: string;
  // Fixes 1-6 fix 5 (2026-12-28): explicit pass cadence + qualifier.
  passCadence: string; missedFlipQualifier: string; lastPassAt: string;
};
const QUIET_COUNTER_DEFINITION =
  "Server-canonical brain-zone state entries, one counted observation per clock minute (minute-bucket deduped): the existing 1-minute server cron (recordMinute5) runs the pass every minute even with the app closed, and every state read also runs it — whichever pass lands first in a clock minute counts, later passes that minute are deduped. Validated live brain + quality floor only.";
const QUIET_COUNTER_CADENCE =
  "Every minute server-side via the existing 1-minute cron (recordMinute5), plus a pass on every state read; minute-bucket dedupe caps counted observations at 1 per clock minute per window, so poll frequency cannot inflate the counters.";
const QUIET_COUNTER_QUALIFIER =
  "Missed-flip qualifier: flips between minute passes can be missed — counters are a minute-sampled lower bound on state entries, never a complete flip count.";
// Minute bucket for Quiet counter dedupe (fix 5): at most one
// counted observation per clock minute per window.
export function quietCounterBucket(ms: number): number {
  return Math.floor(ms / 60_000);
}
function quietCountersState(row: {
  ticker: string; calls: number; observing: number; observations: number;
  lastCategory: string | null; counterVersion: string; updatedAt: Date;
}): QuietCountersState {
  const updatedAt = row.updatedAt.toISOString();
  return { ticker: row.ticker, calls: row.calls, observing: row.observing,
    observations: row.observations, lastCategory: row.lastCategory,
    counterVersion: row.counterVersion, updatedAt,
    definition: QUIET_COUNTER_DEFINITION,
    passCadence: QUIET_COUNTER_CADENCE,
    missedFlipQualifier: QUIET_COUNTER_QUALIFIER,
    lastPassAt: updatedAt };
}
async function updateQuietCounters(
  ctx: Ctx, snap: Snapshot, brain: Brain | null,
): Promise<QuietCountersState | null> {
  const m = snap.market;
  if (!m || !brain || !brain.quality.ok || !isCurrentMarket(m, Date.now())) return null;
  const openMs = new Date(m.open_time).getTime();
  const closeMs = new Date(m.close_time).getTime();
  if (!isFinite(openMs) || !isFinite(closeMs)) return null;
  const category: QuietCounterCategory = brain.quiet.active ? "observing" : "calling";
  const db = ctx.db<typeof schema>();
  const t = schema.quietCounters;
  const read = async () => (await db.select().from(t).where(eq(t.ticker, m.ticker)).limit(1))[0] ?? null;
  let row = await read();
  // Minute-bucket dedupe (fix 5): a pass already counted this clock
  // minute (cron or any state read) — report the canonical row
  // unchanged. The next clock minute's first validated pass counts.
  if (row && quietCounterBucket(row.updatedAt.getTime()) === quietCounterBucket(Date.now())) {
    return quietCountersState(row);
  }
  if (!row) {
    const first = quietCounterTransition(
      { calls: 0, observing: 0, observations: 0, lastCategory: null }, category);
    await db.insert(t).values({
      ticker: m.ticker, openTime: new Date(openMs), closeTime: new Date(closeMs),
      ...first, counterVersion: QUIET_COUNTER_VERSION, updatedAt: new Date(),
    }).onConflictDoNothing();
    row = await read();
    if (!row) return null;
    // If a concurrent pass created the row first, fall through to the
    // transition update below only when this pass is a new category.
    if (row.observations === 1 && row.lastCategory === category) {
      return quietCountersState(row);
    }
  }
  const next = quietCounterTransition(row, category);
  // Optimistic guard on observations: a concurrent pass that already
  // counted wins; this pass then reports the stored canonical row.
  const updated = await db.update(t)
    .set({ ...next, counterVersion: QUIET_COUNTER_VERSION, updatedAt: new Date() })
    .where(and(eq(t.id, row.id), eq(t.ticker, m.ticker), eq(t.observations, row.observations)))
    .returning({ id: t.id });
  const finalRow = updated.length ? { ...row, ...next, updatedAt: new Date() } : await read();
  if (!finalRow) return null;
  return quietCountersState({
    ...finalRow,
    updatedAt: finalRow.updatedAt instanceof Date ? finalRow.updatedAt : new Date(),
  });
}
async function readQuietCounters(ctx: Ctx, ticker: string | null): Promise<QuietCountersState | null> {
  if (!ticker) return null;
  const db = ctx.db<typeof schema>();
  const row = (await db.select().from(schema.quietCounters)
    .where(eq(schema.quietCounters.ticker, ticker)).limit(1))[0];
  if (!row) return null;
  return quietCountersState(row);
}

// ---------- schemas ----------
const factorSchema = z.object({
  rank: z.number(), tier: z.string(), name: z.string(), baseWeight: z.number(),
  weight: z.number(), score: z.number().nullable(), status: z.string(), detail: z.string(),
});
const windowSchema = z.object({
  id: z.number(), ticker: z.string(), openTime: z.string(), closeTime: z.string(),
  floorStrike: z.number(), status: z.string(), direction: z.string().nullable(),
  probDir: z.number().nullable(), flipRisk: z.number().nullable(), askDir: z.number().nullable(),
  edge: z.number().nullable(), trade: z.boolean(), stake: z.number(),
  spot: z.number().nullable(), buyersPct: z.number().nullable(), sellersPct: z.number().nullable(),
  recordMinute: z.number().nullable(), late: z.boolean(),
  result: z.string().nullable(), expirationValue: z.number().nullable(),
  correct: z.boolean().nullable(), pnl: z.number().nullable(),
  quiet: z.boolean(), uncappedProbDir: z.number().nullable(),
  brainVersion: z.string().nullable(),
  missedReason: z.string().nullable(),
});
const quietSchema = z.object({
  active: z.boolean(), failClosed: z.boolean(), state: z.string(), cap: z.number(),
  reasons: z.array(z.string()),
  nearTarget: z.boolean(), chop: z.boolean().nullable(),
  lowVol: z.boolean().nullable(), lowEdge: z.boolean().nullable(),
  distUsd: z.number(), distBps: z.number(), distSigma: z.number(),
  chopPct: z.number().nullable(), sigma1mPct: z.number(),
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
    available: z.number(), agreeing: z.number(), disagreeing: z.number(), neutral: z.number(), verdict: z.string(),
  }),
  shadowVersion: z.string(),
});
// One record cohort's stats (epoch x primary/late, P2-02).
const cohortStatsSchema = z.object({
  recorded: z.number(), graded: z.number(), missed: z.number(),
  right: z.number(), wrong: z.number(), pending: z.number(),
  trades: z.number(), tradeWins: z.number(), tradeLosses: z.number(),
  pnl: z.number(), brier: z.number().nullable(), brierN: z.number(),
});
// Batch 4 shadow evidence shape (3a + 3b, weight 0): primary
// cohort = kronos29 primary on-time recorded windows (late=0) with
// a shadow row; late rows counted separately, never pooled.
// Primary metric: paired same-window Brier delta, shadow uncapped
// minus live uncapped, identical graded available windows; capped
// pair (live Quiet cap on both) and market pair are secondaries on
// identical subsets. Unavailable rows count in logged/unavailable,
// never in Brier.
// Gate E2 (2026-12-28) B6.5: stored-ask pricing counts over the
// primary cohort — priced = stored executable ask exists for the
// chosen side; unpriced includes pre-E2 nulls and unavailable
// rows with no shadow direction. Direction split printed so a
// thin DOWN priced n can never masquerade as a full book.
const askPricingSchema = z.object({
  cohort: z.string(),
  logged: z.number(), priced: z.number(), unpriced: z.number(),
  upLogged: z.number(), upPriced: z.number(), upUnpriced: z.number(),
  downLogged: z.number(), downPriced: z.number(), downUnpriced: z.number(),
  noDirection: z.number(),
  upAskStored: z.number(), downAskStored: z.number(), bothAsksStored: z.number(),
  note: z.string(),
});
const batch4ShadowLogSchema = z.object({
  shadowVersion: z.string(), excludedOlderVersion: z.number(),
  logged: z.number(), available: z.number(), unavailable: z.number(),
  graded: z.number(), pending: z.number(),
  lateLogged: z.number(), lateGraded: z.number(),
  primary: z.object({
    logged: z.number(), available: z.number(), unavailable: z.number(),
    graded: z.number(), pending: z.number(),
    pairedN: z.number(),
    brierLiveUncapped: z.number().nullable(),
    brierShadowUncapped: z.number().nullable(),
    deltaShadowMinusLive: z.number().nullable(),
    brierLiveCapped: z.number().nullable(),
    brierShadowCapped: z.number().nullable(),
    pairedMarketN: z.number(),
    brierLiveMarketSubset: z.number().nullable(),
    brierShadowMarketSubset: z.number().nullable(),
    brierMarket: z.number().nullable(),
    directionFlips: z.number(),
    quietLogged: z.number(),
  }),
  coverage: z.object({
    n: z.number(),
    minPct: z.number().nullable(), medianPct: z.number().nullable(),
    meanPct: z.number().nullable(), maxPct: z.number().nullable(),
    buckets: z.array(z.object({ label: z.string(), count: z.number() })),
  }),
  askPricing: askPricingSchema,
  note: z.string(),
});
const stateResponse = z.object({
  ok: z.boolean(),
  error: z.string().nullable(),
  // Record/grade/read failures this pass, surfaced honestly in the UI
  // instead of swallowed (K-BUG-16). Null when everything ran clean.
  health: z.string().nullable(),
  fetchedAt: z.string(),
  window: z.object({
    ticker: z.string(), openTime: z.string(), closeTime: z.string(),
    floorStrike: z.number(), yesAsk: z.number().nullable(), noAsk: z.number().nullable(),
    yesBid: z.number().nullable(), noBid: z.number().nullable(),
  }).nullable(),
  spot: z.number().nullable(),
  spots: z.array(z.object({
    name: z.string(), price: z.number(), ageSec: z.number().nullable(),
    included: z.boolean(), excludeReason: z.string().nullable(),
  })),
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
    // Recording data-quality floor (K-BUG-03): ok=false = display-only
    // degraded read, recording blocked with reasons listed.
    quality: z.object({
      ok: z.boolean(), reasons: z.array(z.string()),
      freshConstituents: z.number(), candleCount: z.number(),
      candleAgeSec: z.number().nullable(), returns60: z.number(),
      availableBaseWeight: z.number(), totalBaseWeight: z.number(),
    }),
    // K-BUG-05 coverage-scaled adjScore shadow read (weight 0, display
    // + logged at recording only; never the call).
    coverageShadow: z.object({
      probUp: z.number(), cappedProbUp: z.number(),
      direction: z.string(), probDir: z.number(),
      coveragePct: z.number(),
      availableNonF1Weight: z.number(), totalNonF1Weight: z.number(),
      adjScore: z.number(), scaledAdjScore: z.number(),
    }).nullable(),
    // Batch 4 shadow reads (weight 0, display + logged at recording
    // only; never the call). available=false = labeled unavailable
    // with reason, probabilities null, never invented.
    factor16Shadow: z.object({
      available: z.boolean(), unavailableReason: z.string().nullable(),
      probUp: z.number().nullable(), cappedProbUp: z.number().nullable(),
      direction: z.string().nullable(), probDir: z.number().nullable(),
      coveragePct: z.number(),
      availableNonF1Weight: z.number(), totalNonF1Weight: z.number(),
      adjScore: z.number(), shadowAdjScore: z.number().nullable(),
      factor16Score: z.number().nullable(), factor16Available: z.boolean(),
    }).nullable(),
    factor4CoverageShadow: z.object({
      available: z.boolean(), unavailableReason: z.string().nullable(),
      probUp: z.number().nullable(), cappedProbUp: z.number().nullable(),
      direction: z.string().nullable(), probDir: z.number().nullable(),
      coveragePct: z.number(),
      availableNonF1Weight: z.number(), totalNonF1Weight: z.number(),
      adjScore: z.number(), shadowAdjScore: z.number().nullable(),
      factor4LiveScore: z.number().nullable(),
      factor4ShadowScore: z.number().nullable(), factor4Available: z.boolean(),
      priorSnapshotId: z.number().nullable(),
      priorSnapshotAgeSec: z.number().nullable(),
      shadowAvailableBaseWeight: z.number(), coverageFloor: z.number(),
    }).nullable(),
    settlementShadow: z.object({
      available: z.boolean(), unavailableReason: z.string().nullable(),
      probUp: z.number().nullable(), cappedProbUp: z.number().nullable(),
      direction: z.string().nullable(), probDir: z.number().nullable(),
      coveragePct: z.number(),
      forecastAvg: z.number().nullable(), tauEffSec: z.number().nullable(),
      sigmaAvgPct: z.number().nullable(), driftPctMin: z.number().nullable(),
      lockedPrintsEst: z.number().nullable(), lockedAvgEst: z.number().nullable(),
      spreadUsd: z.number().nullable(),
    }).nullable(),
    signcheckShadow: z.object({
      available: z.boolean(), unavailableReason: z.string().nullable(),
      probUp: z.number().nullable(), cappedProbUp: z.number().nullable(),
      direction: z.string().nullable(), probDir: z.number().nullable(),
      coveragePct: z.number(),
      liveBuyersPct: z.number().nullable(), correctedBuyersPct: z.number().nullable(),
      corrections: z.array(z.object({
        rank: z.number(), liveScore: z.number().nullable(), correctedScore: z.number().nullable(),
      })),
      rssToneLive: z.number().nullable(), rssToneCorrected: z.number().nullable(),
    }).nullable(),
    hmmUnderflow: z.boolean(),
    factors: z.array(factorSchema),
  }).nullable(),
  decision: z.object({
    trade: z.boolean(), edge: z.number().nullable(),
    edgeBasis: z.enum(["capped", "uncapped"]),
    stake: z.number(), reason: z.string(),
    askDir: z.number().nullable(),
    contracts: z.number().nullable(), fee: z.number().nullable(),
    avgAsk: z.number().nullable(), levelsUsed: z.number(), fillLabel: z.string(),
    bookLevels: z.array(z.object({ price: z.number(), size: z.number() })),
  }).nullable(),
  quietCounters: z.object({
    ticker: z.string(), calls: z.number(), observing: z.number(),
    observations: z.number(), lastCategory: z.string().nullable(),
    counterVersion: z.string(), updatedAt: z.string(), definition: z.string(),
    passCadence: z.string(), missedFlipQualifier: z.string(), lastPassAt: z.string(),
  }).nullable(),
  // Batch 2 freshness gate (verdict only; brain/Quiet cap unchanged).
  freshness: z.object({
    active: z.boolean(), reasons: z.array(z.string()),
    snapshotAgeSec: z.number(), tapeAgeSec: z.number().nullable(),
    candleAgeSec: z.number().nullable(),
    bookCrossed: z.boolean(), kalshiCrossed: z.boolean(),
    slowAgesMin: z.object({
      liqData: z.number().nullable(), liqNewest: z.number().nullable(),
      stable: z.number().nullable(), whaleSample: z.number().nullable(),
      rss: z.number().nullable(), gdelt: z.number().nullable(),
    }),
  }),
  recorded: z.object({
    direction: z.string().nullable(), probDir: z.number().nullable(),
    recordMinute: z.number().nullable(), late: z.boolean(), trade: z.boolean(),
    brainVersion: z.string().nullable(),
  }).nullable(),
  // Current window marked missed (data-quality floor, K-BUG-03).
  missed: z.object({ reason: z.string() }).nullable(),
  // Headline record = CURRENT BRAIN epoch (kronos29) PRIMARY on-time
  // minute-5 cohort only (recorded <= minute 6.5; K-BUG-06 late
  // separation preserved, P2-02 epoch separation 2026-12-27). The
  // top-level fields are that headline cohort; `late` is the kronos29
  // late cohort. Original (brainVersion null) and extreme-v2 (retired)
  // epochs are reported separately in `epochs`, each with its own
  // primary/late cohorts — never pooled into the headline. All-epoch
  // totals are secondary only and explicitly named allEpochs*.
  record: cohortStatsSchema.extend({
    epoch: z.string(),
    epochLabel: z.string(),
    brierDefinition: z.string(),
    eraBoundary: z.object({
      epoch: z.string(), label: z.string(),
      firstTicker: z.string().nullable(), firstOpenTime: z.string().nullable(),
      note: z.string(),
    }),
    late: cohortStatsSchema,
    priorEra: z.object({
      epoch: z.string(), label: z.string(),
      primary: cohortStatsSchema, late: cohortStatsSchema, note: z.string(),
    }),
    books: z.object({
      integerNewEra: z.object({
        pnl: z.number(), trades: z.number(), tradeWins: z.number(), tradeLosses: z.number(),
        right: z.number(), wrong: z.number(), graded: z.number(), pending: z.number(),
        label: z.string(),
      }),
      fractionalLegacy: z.object({
        pnl: z.number(), trades: z.number(), tradeWins: z.number(), tradeLosses: z.number(),
        right: z.number(), wrong: z.number(), graded: z.number(), pending: z.number(),
        label: z.string(),
      }),
      note: z.string(),
    }),
    epochs: z.array(z.object({
      epoch: z.string(),
      label: z.string(),
      primary: cohortStatsSchema,
      late: cohortStatsSchema,
    })),
    allEpochsPrimary: cohortStatsSchema,
    allEpochsLate: cohortStatsSchema,
    allEpochs: cohortStatsSchema,
  }),
  ledger: z.array(windowSchema),
  quietLog: z.object({
    // NEW-02 (Batch 1): aggregates count ONLY the current
    // shadow-definition version; older/null-version rows are reported
    // as excludedOlderVersion, never pooled into any figure below.
    shadowVersion: z.string(), excludedOlderVersion: z.number(),
    entered: z.number(), graded: z.number(), pending: z.number(),
    right: z.number(), wrong: z.number(),
    brierUncapped: z.number().nullable(), brierCapped: z.number().nullable(),
    brierMarket: z.number().nullable(), brierN: z.number(),
    wouldTrades: z.number(), wouldPnl: z.number(),
    // Entry-minute cohorts (K-BUG-25): primary = entered <= minute 6.5
    // (comparable to the minute-5 decision point); late entries are
    // reported separately, never pooled silently into the primary.
    primary: z.object({
      entered: z.number(), graded: z.number(), brierN: z.number(),
      brierUncapped: z.number().nullable(), brierCapped: z.number().nullable(),
      brierMarket: z.number().nullable(),
      wouldTrades: z.number(), wouldPnl: z.number(),
    }),
    lateEntered: z.number(), lateGraded: z.number(),
    rows: z.array(quietLogRowSchema),
  }),
  radar: radarSchema.nullable(),
  radarLog: z.object({
    // NEW-02 (Batch 1): current shadow-definition version only;
    // older/null-version rows excluded and counted, never pooled.
    // (Tau strata have no shadow version and are unchanged.)
    shadowVersion: z.string(), excludedOlderVersion: z.number(),
    logged: z.number(), graded: z.number(), pending: z.number(),
    brierFlip: z.number().nullable(), brierLens: z.number().nullable(), brierWeather: z.number().nullable(),
    brierBrain: z.number().nullable(), brierMarket: z.number().nullable(), brierN: z.number(),
    // Per-series paired counts (K-BUG-47): each Brier series reports its
    // own n instead of one cohort n implying identical subsets.
    brierNFlip: z.number(), brierNLens: z.number(), brierNWeather: z.number(),
    brierNBrain: z.number(), brierNMarket: z.number(),
    lateLogged: z.number(), scalpOpen: z.number(), scalpOpenRight: z.number(),
    askPricing: askPricingSchema,
    tau: z.object({
      shadowVersion: z.string(), excludedOlderVersion: z.number(),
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
  // K-BUG-05 coverage-scaled adjScore shadow evidence (weight 0).
  // Primary cohort = kronos29 primary on-time recorded windows
  // (late=0) with a shadow row; late rows counted separately, never
  // pooled. Primary metric (pre-registered): paired same-window Brier
  // delta, shadow uncapped minus live uncapped, identical graded
  // windows. Capped series = deployment view (Quiet cap on both).
  // Market series on the identical subset where a market mid exists.
  coverageLog: z.object({
    // NEW-02 (Batch 1): current shadow-definition version only;
    // other-version rows excluded and counted, never pooled.
    shadowVersion: z.string(), excludedOlderVersion: z.number(),
    logged: z.number(), graded: z.number(), pending: z.number(),
    lateLogged: z.number(), lateGraded: z.number(),
    primary: z.object({
      logged: z.number(), graded: z.number(), pending: z.number(),
      pairedN: z.number(),
      brierLiveUncapped: z.number().nullable(),
      brierShadowUncapped: z.number().nullable(),
      deltaShadowMinusLive: z.number().nullable(),
      brierLiveCapped: z.number().nullable(),
      brierShadowCapped: z.number().nullable(),
      pairedMarketN: z.number(),
      brierLiveMarketSubset: z.number().nullable(),
      brierShadowMarketSubset: z.number().nullable(),
      brierMarket: z.number().nullable(),
      directionFlips: z.number(),
      quietLogged: z.number(),
    }),
    coverage: z.object({
      n: z.number(),
      minPct: z.number().nullable(), medianPct: z.number().nullable(),
      meanPct: z.number().nullable(), maxPct: z.number().nullable(),
      buckets: z.array(z.object({ label: z.string(), count: z.number() })),
    }),
    askPricing: askPricingSchema,
    note: z.string(),
  }),
  // Batch 4 shadows (weight 0), separate identities/aggregates:
  // 3a factor-16 market-free; 3b factor-4 genuine-prior +
  // no-renormalization coverage (reconciled with, never pooled
  // into, the K-BUG-05 coverageLog above).
  factor16Log: batch4ShadowLogSchema,
  factor4Log: batch4ShadowLogSchema,
  settlementLog: batch4ShadowLogSchema,
  signcheckLog: batch4ShadowLogSchema.extend({
    review: z.object({
      threshold: z.number(), pairedN: z.number(), reviewReady: z.boolean(),
      status: z.enum(["collecting", "review-ready"]),
      brierBrain: z.number().nullable(), brierShadow: z.number().nullable(),
      deltaShadowMinusBrain: z.number().nullable(),
      pairedMarketN: z.number(),
      brierMarket: z.number().nullable(),
      brierBrainMarketSubset: z.number().nullable(),
      brierShadowMarketSubset: z.number().nullable(),
      deltaShadowMinusMarket: z.number().nullable(),
      afterFee: z.object({
        pricedN: z.number(), unpricedN: z.number(),
        shadowTrades: z.number(), shadowPnl: z.number(),
        brainTrades: z.number(), brainPnl: z.number(), note: z.string(),
      }),
      promotion: z.string(),
    }),
  }),
});

// Column-scoped aggregate reads (K-BUG-50): the per-poll stats path
// never hauls factors_json/extreme_json or unused columns for
// thousands of rows. Display slicing is unchanged.
async function loadWindowRows(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const w = schema.windows;
  return db.select({
    id: w.id, ticker: w.ticker, openTime: w.openTime, closeTime: w.closeTime,
    floorStrike: w.floorStrike, status: w.status, direction: w.direction,
    probUp: w.probUp, probDir: w.probDir, flipRisk: w.flipRisk, askDir: w.askDir,
    edge: w.edge, trade: w.trade, stake: w.stake, spot: w.spot,
    buyersPct: w.buyersPct, sellersPct: w.sellersPct,
    recordMinute: w.recordMinute, late: w.late, brainVersion: w.brainVersion,
    result: w.result, expirationValue: w.expirationValue, correct: w.correct, pnl: w.pnl,
    missedReason: w.missedReason,
  }).from(w).orderBy(desc(w.closeTime));
}
async function loadQuietRows(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const q = schema.quietZoneLog;
  return db.select({
    id: q.id, ticker: q.ticker, openTime: q.openTime, closeTime: q.closeTime,
    enteredMinute: q.enteredMinute, direction: q.direction, reasonsJson: q.reasonsJson,
    uncappedProbUp: q.uncappedProbUp, uncappedProbDir: q.uncappedProbDir,
    cappedProbUp: q.cappedProbUp, cappedProbDir: q.cappedProbDir, cap: q.cap,
    askDir: q.askDir, edgeUncapped: q.edgeUncapped, wouldTrade: q.wouldTrade,
    marketMidUp: q.marketMidUp, shadowVersion: q.shadowVersion,
    result: q.result, correct: q.correct, wouldPnl: q.wouldPnl,
    expirationValue: q.expirationValue, floorStrike: q.floorStrike,
  }).from(q).orderBy(desc(q.closeTime));
}
type WindowRows = Awaited<ReturnType<typeof loadWindowRows>>;
type QuietRows = Awaited<ReturnType<typeof loadQuietRows>>;
// Weather bias cohort (K-BUG-26): Kronos29 epoch only, minute-5
// (not late) only, uncapped probability (quiet rows via their shadow
// log uncapped value). Capped/late/mixed-epoch rows never train it.
function biasCohort(rows: WindowRows, quietByTicker: Map<string, QuietRows[number]>) {
  return rows
    .filter((r) => r.status === "graded" && r.brainVersion === BRAIN_VERSION && r.late === 0 && r.direction && r.result)
    .map((r) => ({
      direction: r.direction,
      probDir: quietByTicker.get(r.ticker)?.uncappedProbDir ?? r.probDir,
      result: r.result,
    }));
}


async function loadRadarAggRows(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const rl = schema.radarShadowLog;
  return db.select({
    direction: rl.direction, loggedMinute: rl.loggedMinute,
    flipSettlePct: rl.flipSettlePct, lensUpPct: rl.lensUpPct, weatherUpPct: rl.weatherUpPct,
    brainUncappedProbUp: rl.brainUncappedProbUp, marketMidUp: rl.marketMidUp,
    marketAskUp: rl.marketAskUp, marketAskDown: rl.marketAskDown,
    scalpState: rl.scalpState, scalpSide: rl.scalpSide, result: rl.result,
    shadowVersion: rl.shadowVersion,
  }).from(rl).orderBy(desc(rl.closeTime));
}
async function loadTauAggRows(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const tl = schema.tauLensLog;
  return db.select({
    stratum: tl.stratum, tauUpPct: tl.tauUpPct, lensUpPct: tl.lensUpPct,
    brainProbUp: tl.brainProbUp, marketMidUp: tl.marketMidUp, result: tl.result,
    shadowVersion: tl.shadowVersion,
  }).from(tl).orderBy(desc(tl.closeTime));
}
async function loadCoverageAggRows(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const cs = schema.coverageShadowLog;
  return db.select({
    late: cs.late, direction: cs.direction, shadowDirection: cs.shadowDirection,
    quiet: cs.quiet,
    liveUncappedProbUp: cs.liveUncappedProbUp, liveCappedProbUp: cs.liveCappedProbUp,
    shadowUncappedProbUp: cs.shadowUncappedProbUp, shadowCappedProbUp: cs.shadowCappedProbUp,
    marketMidUp: cs.marketMidUp, marketAskUp: cs.marketAskUp, marketAskDown: cs.marketAskDown,
    coverage: cs.coverage, result: cs.result,
    shadowVersion: cs.shadowVersion,
  }).from(cs).orderBy(desc(cs.closeTime));
}
async function loadFactor16AggRows(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const t = schema.factor16ShadowLog;
  return db.select({
    late: t.late, status: t.status, direction: t.direction,
    shadowDirection: t.shadowDirection, quiet: t.quiet,
    liveUncappedProbUp: t.liveUncappedProbUp, liveCappedProbUp: t.liveCappedProbUp,
    shadowUncappedProbUp: t.shadowUncappedProbUp, shadowCappedProbUp: t.shadowCappedProbUp,
    marketMidUp: t.marketMidUp, marketAskUp: t.marketAskUp, marketAskDown: t.marketAskDown, coverage: t.coverage, result: t.result,
    shadowVersion: t.shadowVersion,
  }).from(t).orderBy(desc(t.closeTime));
}
async function loadFactor4AggRows(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const t = schema.factor4CoverageShadowLog;
  return db.select({
    late: t.late, status: t.status, direction: t.direction,
    shadowDirection: t.shadowDirection, quiet: t.quiet,
    liveUncappedProbUp: t.liveUncappedProbUp, liveCappedProbUp: t.liveCappedProbUp,
    shadowUncappedProbUp: t.shadowUncappedProbUp, shadowCappedProbUp: t.shadowCappedProbUp,
    marketMidUp: t.marketMidUp, marketAskUp: t.marketAskUp, marketAskDown: t.marketAskDown, coverage: t.coverage, result: t.result,
    shadowVersion: t.shadowVersion,
  }).from(t).orderBy(desc(t.closeTime));
}
async function loadSettlementAggRows(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const t = schema.settlementShadowLog;
  return db.select({
    late: t.late, status: t.status, direction: t.direction,
    shadowDirection: t.shadowDirection, quiet: t.quiet,
    liveUncappedProbUp: t.liveUncappedProbUp, liveCappedProbUp: t.liveCappedProbUp,
    shadowUncappedProbUp: t.shadowUncappedProbUp, shadowCappedProbUp: t.shadowCappedProbUp,
    marketMidUp: t.marketMidUp, marketAskUp: t.marketAskUp, marketAskDown: t.marketAskDown, coverage: t.coverage, result: t.result,
    shadowVersion: t.shadowVersion,
  }).from(t).orderBy(desc(t.closeTime));
}
async function loadSigncheckAggRows(ctx: Ctx) {
  const db = ctx.db<typeof schema>();
  const t = schema.signcheckShadowLog;
  return db.select({
    late: t.late, status: t.status, direction: t.direction,
    shadowDirection: t.shadowDirection, quiet: t.quiet,
    liveUncappedProbUp: t.liveUncappedProbUp, liveCappedProbUp: t.liveCappedProbUp,
    shadowUncappedProbUp: t.shadowUncappedProbUp, shadowCappedProbUp: t.shadowCappedProbUp,
    marketMidUp: t.marketMidUp, marketAskUp: t.marketAskUp, marketAskDown: t.marketAskDown, coverage: t.coverage, result: t.result,
    shadowVersion: t.shadowVersion,
  }).from(t).orderBy(desc(t.closeTime));
}
type RadarAggRows = Awaited<ReturnType<typeof loadRadarAggRows>>;
type TauAggRows = Awaited<ReturnType<typeof loadTauAggRows>>;
type CoverageAggRows = Awaited<ReturnType<typeof loadCoverageAggRows>>;
type Batch4AggRows = Awaited<ReturnType<typeof loadFactor16AggRows>>;

// Gate E2 B6.5: priced/unpriced + direction-split counts from
// stored asks only. Priced = a stored executable ask (percent,
// >0 and <100) exists for the chosen side; pre-E2 rows (null
// DOWN/coverage/radar asks) and unavailable rows with no shadow
// direction are unpriced — counted, never derived or backfilled.
type AskPricingRow = { marketAskUp?: number | null; marketAskDown?: number | null };
function askPricingCounts<T extends AskPricingRow>(
  rows: T[],
  pickDirection: (r: T) => string | null | undefined,
  cohort: string,
  note: string,
) {
  const stored = (v: number | null | undefined) => v != null && v > 0 && v < 100;
  const side = (dir: "UP" | "DOWN") => {
    const inSide = rows.filter((r) => pickDirection(r) === dir);
    const priced = inSide.filter((r) => stored(dir === "UP" ? r.marketAskUp : r.marketAskDown)).length;
    return { logged: inSide.length, priced, unpriced: inSide.length - priced };
  };
  const up = side("UP"), down = side("DOWN");
  const priced = up.priced + down.priced;
  return {
    cohort,
    logged: rows.length, priced, unpriced: rows.length - priced,
    upLogged: up.logged, upPriced: up.priced, upUnpriced: up.unpriced,
    downLogged: down.logged, downPriced: down.priced, downUnpriced: down.unpriced,
    noDirection: rows.length - up.logged - down.logged,
    upAskStored: rows.filter((r) => stored(r.marketAskUp)).length,
    downAskStored: rows.filter((r) => stored(r.marketAskDown)).length,
    bothAsksStored: rows.filter((r) => stored(r.marketAskUp) && stored(r.marketAskDown)).length,
    note,
  };
}
const ASK_PRICING_NOTE = "Gate E2 stored-ask pricing counts (primary cohort): priced = stored executable ask for the shadow-chosen side (percent, same instant as the row); pre-E2 rows have null DOWN (coverage/radar: both) asks and stay unpriced — counted, excluded from any priced subset, never backfilled or derived (100 - UP ask forbidden). Direction split printed; a thin DOWN priced n keeps the economic verdict inconclusive-by-design, never UP-only as a full book. Counts only — no probability, call, Quiet, $5 book, or record change; shadow weight 0.";

// Batch 4 shadow aggregates (3a/3b share this exact math; separate
// row sets, versions, and notes — never pooled with each other or
// with K-BUG-05). Current shadow-definition version only; other-
// version rows excluded and counted. Primary = late=0; paired
// Brier on identical graded available windows.
function batch4ShadowAgg(rowsAll: Batch4AggRows, version: string, note: string) {
  const rows = rowsAll.filter((r) => r.shadowVersion === version);
  const primary = rows.filter((r) => r.late === 0);
  const primaryGraded = primary.filter((r) => r.result);
  const paired = primaryGraded.filter((r) => r.status === "available" && r.shadowUncappedProbUp != null);
  const brier4 = (rowsIn: Batch4AggRows, pick: (r: Batch4AggRows[number]) => number | null) =>
    brierMean(rowsIn, pick);
  const liveU = brier4(paired, (r) => r.liveUncappedProbUp);
  const shadowU = brier4(paired, (r) => r.shadowUncappedProbUp);
  const marketSubset = paired.filter((r) => r.marketMidUp != null);
  const pcts = primary.map((r) => r.coverage * 100).sort((a, b) => a - b);
  const medianPct = pcts.length
    ? (pcts.length % 2
      ? (pcts[Math.floor(pcts.length / 2)] ?? null)
      : (((pcts[pcts.length / 2 - 1] ?? 0) + (pcts[pcts.length / 2] ?? 0)) / 2))
    : null;
  const round1 = (v: number | null) => v == null ? null : Math.round(v * 10) / 10;
  return {
    shadowVersion: version,
    excludedOlderVersion: rowsAll.length - rows.length,
    logged: rows.length,
    available: rows.filter((r) => r.status === "available").length,
    unavailable: rows.filter((r) => r.status === "unavailable").length,
    graded: rows.filter((r) => r.result).length,
    pending: rows.filter((r) => !r.result).length,
    lateLogged: rows.length - primary.length,
    lateGraded: rows.filter((r) => r.late === 1 && r.result).length,
    primary: {
      logged: primary.length,
      available: primary.filter((r) => r.status === "available").length,
      unavailable: primary.filter((r) => r.status === "unavailable").length,
      graded: primaryGraded.length,
      pending: primary.length - primaryGraded.length,
      pairedN: paired.length,
      brierLiveUncapped: liveU,
      brierShadowUncapped: shadowU,
      deltaShadowMinusLive: liveU != null && shadowU != null
        ? Math.round((shadowU - liveU) * 10000) / 10000 : null,
      brierLiveCapped: brier4(paired, (r) => r.liveCappedProbUp),
      brierShadowCapped: brier4(paired, (r) => r.shadowCappedProbUp),
      pairedMarketN: marketSubset.length,
      brierLiveMarketSubset: brier4(marketSubset, (r) => r.liveUncappedProbUp),
      brierShadowMarketSubset: brier4(marketSubset, (r) => r.shadowUncappedProbUp),
      brierMarket: brier4(marketSubset, (r) => r.marketMidUp),
      directionFlips: primary.filter((r) => r.shadowDirection != null && r.shadowDirection !== r.direction).length,
      quietLogged: primary.filter((r) => r.quiet === 1).length,
    },
    coverage: {
      n: pcts.length,
      minPct: round1(pcts[0] ?? null),
      medianPct: round1(medianPct),
      meanPct: round1(pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : null),
      maxPct: round1(pcts[pcts.length - 1] ?? null),
      buckets: [
        { label: "<70%", count: pcts.filter((v) => v < 70).length },
        { label: "70–80%", count: pcts.filter((v) => v >= 70 && v < 80).length },
        { label: "80–90%", count: pcts.filter((v) => v >= 80 && v < 90).length },
        { label: "90%+", count: pcts.filter((v) => v >= 90).length },
      ],
    },
    askPricing: askPricingCounts(primary, (r) => r.shadowDirection,
      "primary on-time (late=0), current shadow version, shadow-chosen side", ASK_PRICING_NOTE),
    note,
  };
}


// Fixes 1-6 fix 3 (2026-12-28): M10 fast-track review packet.
// Pure function of the signcheck rows (current version, primary
// on-time cohort, paired graded available windows — identical set
// to batch4ShadowAgg primary). reviewReady flips at >=100 paired;
// it is a flag + packet ONLY: no auto-promote, weight stays 0,
// promotion still needs 200 paired beating brain + market after
// fees + owner approval + a new era. After-fee books are
// hypothetical $5 integer-contract books (same discipline as the
// live paper book: probDir >=55.0, net edge >=4.0pts after the
// per-contract fee, ask 5-92c, Quiet rows forced NO TRADE) priced
// from the STORED executable ask for each side (marketAskUp /
// marketAskDown, percent). Rows without a stored ask for the
// relevant side are unpriced: excluded and counted, never derived.
type SigncheckAggRow = Batch4AggRows[number] & { marketAskDown?: number | null };
function signcheckReview(rowsAll: SigncheckAggRow[]) {
  const rows = rowsAll.filter((r) => r.shadowVersion === SIGNCHECK_SHADOW_VERSION);
  const paired = rows.filter((r) => r.late === 0 && r.result
    && r.status === "available" && r.shadowUncappedProbUp != null);
  const marketSubset = paired.filter((r) => r.marketMidUp != null);
  const b = (rowsIn: SigncheckAggRow[], pick: (r: SigncheckAggRow) => number | null) =>
    brierMean(rowsIn, pick);
  const brierBrain = b(paired, (r) => r.liveUncappedProbUp);
  const brierShadow = b(paired, (r) => r.shadowUncappedProbUp);
  const brierMarket = b(marketSubset, (r) => r.marketMidUp);
  const brierShadowMarketSubset = b(marketSubset, (r) => r.shadowUncappedProbUp);
  const brierBrainMarketSubset = b(marketSubset, (r) => r.liveUncappedProbUp);
  const delta4 = (a: number | null, c: number | null) =>
    a != null && c != null ? Math.round((a - c) * 10000) / 10000 : null;
  // Hypothetical after-fee $5 integer book for one side's read.
  const bookFor = (probUp: number, direction: string, askPct: number | null | undefined,
    quiet: number, result: string) => {
    if (askPct == null || !(askPct > 0) || askPct >= 100) return null;
    const ask = askPct / 100;
    const probDir = direction === "UP" ? probUp : 100 - probUp;
    const fill = paperFillLevels([{ price: ask, size: Number.MAX_SAFE_INTEGER }]);
    if (fill.contracts < 1) return { trade: false, pnl: 0 };
    const edge = probDir / 100 - ask - fill.fee / fill.contracts;
    const trade = quiet !== 1 && probDir >= 55 && edge >= 0.04 && ask >= 0.05 && ask <= 0.92;
    return { trade, pnl: trade ? (direction === result ? fill.contracts - fill.stake : -fill.stake) : 0 };
  };
  let pricedN = 0, shadowTrades = 0, brainTrades = 0;
  let shadowPnl = 0, brainPnl = 0;
  for (const r of paired) {
    const result = r.result as string;
    const shadowAsk = r.shadowDirection === "UP" ? r.marketAskUp : r.marketAskDown;
    const brainAsk = r.direction === "UP" ? r.marketAskUp : r.marketAskDown;
    const sh = r.shadowDirection && r.shadowUncappedProbUp != null
      ? bookFor(r.shadowUncappedProbUp, r.shadowDirection, shadowAsk, r.quiet, result) : null;
    const br = bookFor(r.liveUncappedProbUp, r.direction, brainAsk, r.quiet, result);
    // Priced only when BOTH sides have a stored executable ask, so
    // the two hypothetical books cover identical windows.
    if (!sh || !br) continue;
    pricedN++;
    if (sh.trade) { shadowTrades++; shadowPnl += sh.pnl; }
    if (br.trade) { brainTrades++; brainPnl += br.pnl; }
  }
  const round2 = (v: number) => Math.round(v * 100) / 100;
  return {
    threshold: M10_REVIEW_THRESHOLD,
    pairedN: paired.length,
    reviewReady: paired.length >= M10_REVIEW_THRESHOLD,
    status: paired.length >= M10_REVIEW_THRESHOLD
      ? "review-ready" as const : "collecting" as const,
    brierBrain, brierShadow,
    deltaShadowMinusBrain: delta4(brierShadow, brierBrain),
    pairedMarketN: marketSubset.length,
    brierMarket, brierBrainMarketSubset, brierShadowMarketSubset,
    deltaShadowMinusMarket: delta4(brierShadowMarketSubset, brierMarket),
    afterFee: {
      pricedN,
      unpricedN: paired.length - pricedN,
      shadowTrades, shadowPnl: round2(shadowPnl),
      brainTrades, brainPnl: round2(brainPnl),
      note: "Hypothetical $5 integer-contract books, identical priced windows, live discipline (probDir >=55.0, net edge >=4.0pts after fee, ask 5-92c, Quiet = NO TRADE), priced from stored executable asks only; rows without a stored ask for either side are unpriced, excluded and counted, never derived. Shadow book is evidence only, weight 0 — not the live $5 book, never an order.",
    },
    promotion: "NO auto-promote: review-ready at 100 paired is a flag + packet only. M10 stays weight 0; promotion still requires 200 paired primary windows beating brain + market Brier after fees + separate owner approval + a new era/cohort.",
  };
}

// Aggregate sections (record/ledger/quiet/radar/tau/coverage) as a
// pure function of the capped row sets (Batch 3 extraction, verbatim
// math): identical rows in -> identical sections out, including every
// Batch 1 version filter and cohort rule. Extracted so buildState can
// cache the result behind a SQL-aggregate fingerprint (below) instead
// of re-reading ~16k row objects and re-running every filter pass on
// every 10s poll.
function computeAggregateSections(
  rows: WindowRows,
  quietRows: QuietRows,
  radarRowsAll: RadarAggRows,
  tauRows: TauAggRows,
  coverageRowsAll: CoverageAggRows,
  factor16RowsAll: Batch4AggRows = [],
  factor4RowsAll: Batch4AggRows = [],
  settlementRowsAll: Batch4AggRows = [],
  signcheckRowsAll: Batch4AggRows = [],
) {
  const quietByTicker = new Map(quietRows.map((q) => [q.ticker, q]));
  const quietAggRows = () => quietRows.filter((q) => q.shadowVersion === QUIET_SHADOW_VERSION);
  const qGraded = quietAggRows().filter((q) => q.result);
  // Paired Brier: uncapped vs capped vs market on IDENTICAL graded windows
  // (same entry instant). Pre-comparator rows (no market mid stored) stay
  // in entered/graded counts but are excluded from paired Brier only.
  const qPaired = qGraded.filter((q) => q.marketMidUp != null);
  const qBrier = (pick: (q: (typeof quietRows)[number]) => number | null) =>
    brierMean(qPaired, pick);
  // NEW-02 (Batch 1): radar shadow aggregates count ONLY the current
  // shadow-definition version; older/null-version rows are excluded
  // and counted separately, never pooled into logged/graded/Brier/
  // scalp figures. Rows themselves are untouched.
  const radarRows = radarRowsAll.filter((r) => r.shadowVersion === RADAR_SHADOW_VERSION);
  const rGraded = radarRows.filter((r) => r.result);
  // Paired primary Brier: minute-5 readings only (loggedMinute <= 6.5, the
  // same late threshold as the call record) with same-instant brain +
  // market comparators, identical windows for every series. Late or
  // pre-comparator rows stay logged/graded, excluded from paired Brier.
  const rPaired = rGraded.filter((r) => r.loggedMinute <= 6.5 && r.brainUncappedProbUp != null && r.marketMidUp != null);
  const rBrier = (pick: (r: (typeof radarRows)[number]) => number | null) => {
    return brierMean(rPaired, pick);
  };
  const rBrierN = (pick: (r: (typeof radarRows)[number]) => number | null) =>
    rPaired.filter((r) => pick(r) != null).length;
  const flipPick = (r: (typeof radarRows)[number]) =>
    r.flipSettlePct == null ? null : r.direction === "UP" ? 100 - r.flipSettlePct : r.flipSettlePct;  const tauStrataOrder = ["minute-5 baseline", "120-60s pre-final", "60-45s", "45-30s", "30-15s", "15-5s"];
  const tauAggRows = tauRows.filter((r) => r.shadowVersion === TAU_SHADOW_VERSION);
  const tauStrata = tauStrataOrder.map((stratum) => {
    const paired = tauAggRows.filter((r) => r.stratum === stratum && r.result
      && r.lensUpPct != null && r.brainProbUp != null && r.marketMidUp != null);
    const b = (pick: (r: (typeof tauRows)[number]) => number | null) => brierMean(paired, pick);
    const bTau = b((r) => r.tauUpPct), bLens = b((r) => r.lensUpPct);
    return {
      stratum, n: paired.length,
      graded: tauAggRows.filter((r) => r.stratum === stratum && r.result).length,
      brierTau: bTau, brierLens: bLens,
      brierBrain: b((r) => r.brainProbUp), brierMarket: b((r) => r.marketMidUp),
      deltaTauMinusLens: bTau != null && bLens != null
        ? Math.round((bTau - bLens) * 10000) / 10000 : null,
    };
  });  // NEW-02 (Batch 1): coverage shadow aggregates count ONLY the
  // current shadow-definition version; any other-version rows are
  // excluded and counted separately, never pooled into the paired
  // Brier, coverage distribution, or checkpoint counts.
  const coverageRows = coverageRowsAll.filter((r) => r.shadowVersion === COVERAGE_SHADOW_VERSION);
  const covPrimary = coverageRows.filter((r) => r.late === 0);
  const covPrimaryGraded = covPrimary.filter((r) => r.result);
  const covBrier4 = (rowsIn: typeof coverageRows, pick: (r: (typeof coverageRows)[number]) => number | null) =>
    brierMean(rowsIn, pick);
  const covLiveU = covBrier4(covPrimaryGraded, (r) => r.liveUncappedProbUp);
  const covShadowU = covBrier4(covPrimaryGraded, (r) => r.shadowUncappedProbUp);
  const covMarketSubset = covPrimaryGraded.filter((r) => r.marketMidUp != null);
  const covPcts = covPrimary.map((r) => r.coverage * 100).sort((a, b) => a - b);
  const covMedian = covPcts.length
    ? (covPcts.length % 2
      ? (covPcts[Math.floor(covPcts.length / 2)] ?? null)
      : (((covPcts[covPcts.length / 2 - 1] ?? 0) + (covPcts[covPcts.length / 2] ?? 0)) / 2))
    : null;
  const covRound1 = (v: number | null) => v == null ? null : Math.round(v * 10) / 10;
  const coverageLog = {
    shadowVersion: COVERAGE_SHADOW_VERSION,
    excludedOlderVersion: coverageRowsAll.length - coverageRows.length,
    logged: coverageRows.length,
    graded: coverageRows.filter((r) => r.result).length,
    pending: coverageRows.filter((r) => !r.result).length,
    lateLogged: coverageRows.length - covPrimary.length,
    lateGraded: coverageRows.filter((r) => r.late === 1 && r.result).length,
    primary: {
      logged: covPrimary.length,
      graded: covPrimaryGraded.length,
      pending: covPrimary.length - covPrimaryGraded.length,
      pairedN: covPrimaryGraded.length,
      brierLiveUncapped: covLiveU,
      brierShadowUncapped: covShadowU,
      deltaShadowMinusLive: covLiveU != null && covShadowU != null
        ? Math.round((covShadowU - covLiveU) * 10000) / 10000 : null,
      brierLiveCapped: covBrier4(covPrimaryGraded, (r) => r.liveCappedProbUp),
      brierShadowCapped: covBrier4(covPrimaryGraded, (r) => r.shadowCappedProbUp),
      pairedMarketN: covMarketSubset.length,
      brierLiveMarketSubset: covBrier4(covMarketSubset, (r) => r.liveUncappedProbUp),
      brierShadowMarketSubset: covBrier4(covMarketSubset, (r) => r.shadowUncappedProbUp),
      brierMarket: covBrier4(covMarketSubset, (r) => r.marketMidUp),
      directionFlips: covPrimary.filter((r) => r.shadowDirection !== r.direction).length,
      quietLogged: covPrimary.filter((r) => r.quiet === 1).length,
    },
    coverage: {
      n: covPcts.length,
      minPct: covRound1(covPcts[0] ?? null),
      medianPct: covRound1(covMedian),
      meanPct: covRound1(covPcts.length ? covPcts.reduce((a, b) => a + b, 0) / covPcts.length : null),
      maxPct: covRound1(covPcts[covPcts.length - 1] ?? null),
      buckets: [
        { label: "<70%", count: covPcts.filter((p) => p < 70).length },
        { label: "70–80%", count: covPcts.filter((p) => p >= 70 && p < 80).length },
        { label: "80–90%", count: covPcts.filter((p) => p >= 80 && p < 90).length },
        { label: "90%+", count: covPcts.filter((p) => p >= 90).length },
      ],
    },
    askPricing: askPricingCounts(covPrimary, (r) => r.shadowDirection,
      "primary on-time (late=0), current shadow version, shadow-chosen side", ASK_PRICING_NOTE),
    note: "SHADOW — coverage-scaled adjScore (K-BUG-05, weight 0): adjScore x available non-factor-1 base weight / 96.5, otherwise identical equation/inputs. Logged only when a window records (below the data-quality floor: no window, no shadow row), graded on Kalshi official yes/no only. Primary metric: paired same-window Brier delta (shadow uncapped - live uncapped) on the Methodology A era primary on-time cohort; capped pair and market pair are secondaries on identical windows. Checkpoints 100 paired interim / 200 paired promotion consideration — inconclusive is not a pass, and promotion requires evidence + separate owner approval + a new brain version. The recording floor bounds observed coverage, so this tests scaling inside floor-passing windows only. Lifetime aggregates (M5, no roll-off) count only the current shadow-definition version (coverage-scaled-v2; pre-era v1 rows excluded, never pooled); other-version rows are excluded and counted separately, never pooled. Live call, Quiet, $5 book, record, and headline are untouched.",
  };  // Record cohorts (K-BUG-06 + P2-02): headline = current-brain epoch
  // (kronos29) primary on-time minute-5 rows (late flag 0, recorded
  // <= minute 6.5). Late rows keep their own record/Brier/$5 book
  // within each epoch; original/extreme-v2 epochs are separate;
  // all-epoch totals are secondary only. Rows themselves are
  // untouched — only aggregate cohorting/presentation changes.
  const cohortStats = (cohortAll: WindowRows) => {
    // Missed rows (K-BUG-03) are counted separately, never as recorded
    // calls in headline/late/all cohorts.
    const cohort = cohortAll.filter((r) => r.status !== "missed");
    const graded = cohort.filter((r) => r.status === "graded");
    const traded = graded.filter((r) => r.trade === 1);
    const brierRows = graded.filter((r) => r.probUp != null && r.result);
    const brier = brierMean(brierRows, (r) => r.probUp);
    return {
      recorded: cohort.length,
      graded: graded.length,
      missed: cohortAll.length - cohort.length,
      right: graded.filter((r) => r.correct === 1).length,
      wrong: graded.filter((r) => r.correct === 0).length,
      pending: cohort.filter((r) => r.status === "pending").length,
      trades: traded.length,
      tradeWins: traded.filter((r) => r.correct === 1).length,
      tradeLosses: traded.filter((r) => r.correct === 0).length,
      pnl: Math.round(graded.reduce((a, r) => a + (r.pnl ?? 0), 0) * 100) / 100,
      brier,
      brierN: brierRows.length,
    };
  };
  // Epoch of a row: brainVersion null = original epoch; unknown future
  // versions keep their verbatim tag and their own cohort line.
  const epochOf = (r: WindowRows[number]) => r.brainVersion ?? "original";
  const EPOCH_LABELS: Record<string, string> = {
    [BRAIN_VERSION]: "Kronos29 · Methodology A era (current)",
    kronos29: "Kronos29 · pre-Methodology A",
    original: "Original v1 · 29F",
    "extreme-v2": "Extreme v2 · retired",
  };
  const epochKeys = [BRAIN_VERSION, "kronos29", "original", "extreme-v2"];
  for (const r of rows) {
    const k = epochOf(r);
    if (!epochKeys.includes(k)) epochKeys.push(k);
  }
  const epochRecords = epochKeys.map((epoch) => {
    const epochRows = rows.filter((r) => epochOf(r) === epoch);
    return {
      epoch,
      label: EPOCH_LABELS[epoch] ?? epoch,
      primary: cohortStats(epochRows.filter((r) => r.late === 0)),
      late: cohortStats(epochRows.filter((r) => r.late === 1)),
    };
  });
  const headlineEpoch = epochRecords[0] ?? {
    epoch: BRAIN_VERSION, label: EPOCH_LABELS[BRAIN_VERSION] ?? BRAIN_VERSION,
    primary: cohortStats([]), late: cohortStats([]),
  };
  const primaryRecord = headlineEpoch.primary;
  const lateRecord = headlineEpoch.late;
  // Fixes 1-6 fixes 1+6 (2026-12-28): prior pre-Methodology A
  // kronos29 primary cohort + the two $5 books, explicit in state
  // so the first screen labels BOTH eras from live server
  // aggregates (never hardcoded, never pooled). New-era book =
  // integer contracts, fees rounded up per walked level (L2).
  // Legacy book = pre-Methodology A fractional-contract sizing.
  const priorEpoch = epochRecords.find((e) => e.epoch === PRIOR_BRAIN_VERSION) ?? {
    epoch: PRIOR_BRAIN_VERSION, label: EPOCH_LABELS[PRIOR_BRAIN_VERSION] ?? PRIOR_BRAIN_VERSION,
    primary: cohortStats([]), late: cohortStats([]),
  };
  const bookOf = (c: ReturnType<typeof cohortStats>) => ({
    pnl: c.pnl, trades: c.trades, tradeWins: c.tradeWins, tradeLosses: c.tradeLosses,
    right: c.right, wrong: c.wrong, graded: c.graded, pending: c.pending,
  });
  const allEpochsPrimary = cohortStats(rows.filter((r) => r.late === 0));
  const allEpochsLate = cohortStats(rows.filter((r) => r.late === 1));
  const allEpochsRecord = cohortStats(rows);
  // Quiet entry-minute cohorts (K-BUG-25): primary entered <= 6.5 is
  // the cohort comparable to the minute-5 decision point; late entries
  // are counted separately. Overall figures above stay labeled all-entry.
  const qAggRows = quietAggRows();
  const qPrimaryRows = qAggRows.filter((q) => q.enteredMinute <= 6.5);
  const qPrimaryGraded = qPrimaryRows.filter((q) => q.result);
  const qPrimaryPaired = qPrimaryGraded.filter((q) => q.marketMidUp != null);
  const qPrimaryBrier = (pick: (q: QuietRows[number]) => number | null) =>
    brierMean(qPrimaryPaired, pick);  return {
    record: {
      ...primaryRecord,
      epoch: headlineEpoch.epoch,
      epochLabel: headlineEpoch.label,
      brierDefinition: BRIER_DEFINITION,
      eraBoundary: (() => {
        const eraRows = rows.filter((r) => r.brainVersion === BRAIN_VERSION && r.status !== "missed");
        const first = eraRows.length
          ? eraRows.reduce((a, r) => (r.openTime.getTime() < a.openTime.getTime() ? r : a))
          : null;
        return {
          epoch: BRAIN_VERSION,
          label: EPOCH_LABELS[BRAIN_VERSION] ?? BRAIN_VERSION,
          firstTicker: first?.ticker ?? null,
          firstOpenTime: first?.openTime.toISOString() ?? null,
          note: first
            ? "Methodology A era boundary = first window recorded after deploy (this ticker); era breakdowns preserved separate in More, headline Record pools the entire record since creation"
            : "Methodology A era starts with the first window recorded after deploy; no era window recorded yet — era breakdowns preserved separate in More, headline Record pools the entire record since creation",
        };
      })(),
      late: lateRecord,
      priorEra: {
        epoch: priorEpoch.epoch, label: priorEpoch.label,
        primary: priorEpoch.primary, late: priorEpoch.late,
        note: "Prior pre-Methodology A kronos29 primary minute-5 cohort, preserved as a separate breakdown in More; the headline Record pools the entire record since creation.",
      },
      books: {
        integerNewEra: {
          ...bookOf(primaryRecord),
          label: "Methodology A era $5 integer-contract book (fees rounded up per walked level)",
        },
        fractionalLegacy: {
          ...bookOf(priorEpoch.primary),
          label: "Prior kronos29 $5 fractional-contract legacy book (pre-Methodology A sizing)",
        },
        note: "Two $5 paper books shown as separate breakdown lines, primary minute-5 cohorts; the headline Record pools the $5 total since creation. Paper only, no orders.",
      },
      epochs: epochRecords,
      allEpochsPrimary,
      allEpochsLate,
      allEpochs: allEpochsRecord,
    },
    ledger: rows.slice(0, 120).map((r) => ({
      id: r.id, ticker: r.ticker,
      openTime: r.openTime.toISOString(), closeTime: r.closeTime.toISOString(),
      floorStrike: r.floorStrike, status: r.status, direction: r.direction,
      probDir: r.probDir, flipRisk: r.flipRisk, askDir: r.askDir, edge: r.edge,
      trade: r.trade === 1, stake: r.stake, spot: r.spot,
      buyersPct: r.buyersPct, sellersPct: r.sellersPct,
      recordMinute: r.recordMinute, late: r.late === 1,
      result: r.result, expirationValue: r.expirationValue,
      correct: r.correct == null ? null : r.correct === 1, pnl: r.pnl,
      quiet: quietByTicker.has(r.ticker),
      uncappedProbDir: quietByTicker.get(r.ticker)?.uncappedProbDir ?? null,
      brainVersion: r.brainVersion ?? null,
      missedReason: r.missedReason ?? null,
    })),
    quietLog: {
      shadowVersion: QUIET_SHADOW_VERSION,
      excludedOlderVersion: quietRows.length - qAggRows.length,
      entered: qAggRows.length,
      graded: qGraded.length,
      pending: qAggRows.length - qGraded.length,
      right: qGraded.filter((q) => q.correct === 1).length,
      wrong: qGraded.filter((q) => q.correct === 0).length,
      brierUncapped: qBrier((q) => q.uncappedProbUp),
      brierCapped: qBrier((q) => q.cappedProbUp),
      brierMarket: qBrier((q) => q.marketMidUp ?? 50),
      brierN: qPaired.length,
      wouldTrades: qGraded.filter((q) => q.wouldTrade === 1).length,
      wouldPnl: Math.round(qGraded.reduce((a, q) => a + (q.wouldPnl ?? 0), 0) * 100) / 100,
      primary: {
        entered: qPrimaryRows.length,
        graded: qPrimaryGraded.length,
        brierN: qPrimaryPaired.length,
        brierUncapped: qPrimaryBrier((q) => q.uncappedProbUp),
        brierCapped: qPrimaryBrier((q) => q.cappedProbUp),
        brierMarket: qPrimaryBrier((q) => q.marketMidUp ?? 50),
        wouldTrades: qPrimaryGraded.filter((q) => q.wouldTrade === 1).length,
        wouldPnl: Math.round(qPrimaryGraded.reduce((a, q) => a + (q.wouldPnl ?? 0), 0) * 100) / 100,
      },
      lateEntered: qAggRows.length - qPrimaryRows.length,
      lateGraded: qGraded.length - qPrimaryGraded.length,
      rows: qAggRows.slice(0, 30).map((q) => ({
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
    radarLog: {
      shadowVersion: RADAR_SHADOW_VERSION,
      excludedOlderVersion: radarRowsAll.length - radarRows.length,
      logged: radarRows.length,
      graded: rGraded.length,
      pending: radarRows.length - rGraded.length,
      brierFlip: rBrier(flipPick),
      brierLens: rBrier((r) => r.lensUpPct),
      brierWeather: rBrier((r) => r.weatherUpPct),
      brierBrain: rBrier((r) => r.brainUncappedProbUp),
      brierMarket: rBrier((r) => r.marketMidUp),
      brierN: rPaired.length,
      brierNFlip: rBrierN(flipPick),
      brierNLens: rBrierN((r) => r.lensUpPct),
      brierNWeather: rBrierN((r) => r.weatherUpPct),
      brierNBrain: rBrierN((r) => r.brainUncappedProbUp),
      brierNMarket: rBrierN((r) => r.marketMidUp),
      lateLogged: radarRows.filter((r) => r.loggedMinute > 6.5).length,
      scalpOpen: rGraded.filter((r) => r.loggedMinute <= 6.5 && r.scalpState === "OPEN").length,
      scalpOpenRight: rGraded.filter((r) => r.loggedMinute <= 6.5 && r.scalpState === "OPEN" && r.scalpSide === r.result).length,
      askPricing: askPricingCounts(
        radarRows.filter((r) => r.loggedMinute <= 6.5), (r) => r.direction,
        "primary radar readings (loggedMinute <= 6.5), current shadow version, brain direction at radar instant",
        "Gate E2 stored-ask pricing counts (radar): asks stored from the same market read at the radar logged instant (labeled radar instant, not necessarily the minute-5 lock); priced = stored executable ask for the brain direction at that instant. Pre-E2 rows have null asks and stay unpriced — counted, never backfilled or derived (100 - UP ask forbidden). Direction split printed. Counts only; radar weight 0, live call/record/$5 book untouched."),
      tau: {
        shadowVersion: TAU_SHADOW_VERSION,
        excludedOlderVersion: tauRows.length - tauAggRows.length,
        logged: tauAggRows.length,
        graded: tauAggRows.filter((r) => r.result).length,
        strata: tauStrata,
        note: "Tau_eff lens shadow (weight 0): Var = v(T-40) before the final minute, v*h^3/(3*60^2) inside it. Paired Brier on identical windows per stratum vs live lens, brain, and market (brain comparator is the brain read stored at logging instant). Checkpoints 100 interim / 200 primary per stratum — no verdict before. Lifetime aggregates (M5, no roll-off), current version tau-shadow-v2 only; pre-era rows excluded and counted, never pooled. 1-minute server pass captures baseline + 15-5s closed-app; other strata while polls run. 29-factor call and record untouched.",
      },
    },
    coverageLog,
    factor16Log: batch4ShadowAgg(factor16RowsAll, FACTOR16_SHADOW_VERSION,
      "SHADOW 3a — factor-16 market-free (Batch 4, weight 0): same 29 legs/equation/inputs as live kronos29 with factor 16 (Prediction-market gap, the Kalshi-price import) removed — unavailable weight 0, adjustment renormalized over remaining available weight (live coverage semantics, nothing beyond it), coverage reported identical to live, live Quiet state/cap 58 identical, so the difference attributes to factor 16 alone. Logged only when a window records (below the data-quality floor: no window, no shadow row); unavailable shadows are stored with their reason and excluded from Brier, never invented. Graded on Kalshi official yes/no only. Primary metric: paired same-window Brier delta (shadow uncapped - live uncapped) on the Methodology A era primary on-time cohort; capped pair and market pair are secondaries on identical windows. Bar: 200 paired graded windows beating brain + market Brier after fees + separate owner approval + a new era/cohort — no verdict before, inconclusive is not a pass, promotion never automatic. Lifetime aggregates (M5, no roll-off), current version factor16-shadow-v2 only (pre-era v1 excluded); other-version rows excluded and counted, never pooled. Live call, Quiet, $5 book, record, cohort, and headline are untouched."),
    factor4Log: batch4ShadowAgg(factor4RowsAll, FACTOR4_COVERAGE_SHADOW_VERSION,
      "SHADOW 3b — factor-4 genuine-prior + no-renormalization coverage (Batch 4, weight 0): factor-4 decay only vs a stored snapshot with distinct identity aged 45-300s at the brain as-of (self-comparison impossible; no such prior = shadow factor 4 unavailable, weight 0), adjScore divided by total non-factor-1 weight 96.5 with NO coverage renormalization, coverage reported, stated floor shadow available base weight >= 75 (below: shadow unavailable, recorded with reason, never invented); factor 16 and live Quiet state/cap 58 identical to live. Reconciled with the separate K-BUG-05 coverage-scaled shadow above: no-renorm adjScore equals adjScore x coverage given identical scores (up to live adjScore's rounded factor-1 weight, ~1e-4), so 3b differs from K-BUG-05 essentially only through genuine-prior factor 4 — separate logs/aggregates, evidence counts never pooled or double-counted across shadows. Logged only when a window records; graded on Kalshi official yes/no only. Primary metric: paired same-window Brier delta (shadow uncapped - live uncapped) on the Methodology A era primary on-time cohort; capped/market pairs are secondaries on identical windows. Bars: 100 paired interim read, 200 paired promotion consideration beating brain + market Brier after fees + separate owner approval + a new era/cohort — inconclusive is not a pass, promotion never automatic. Lifetime aggregates (M5, no roll-off), current version factor4-coverage-shadow-v2 only (pre-era v1 excluded); other-version rows excluded and counted, never pooled. Live call, Quiet, $5 book, record, cohort, and headline are untouched."),
    settlementLog: batch4ShadowAgg(settlementRowsAll, SETTLEMENT_SHADOW_VERSION,
      "SHADOW — settlement-shaped (M9, weight 0): standalone final-60s settlement-average probability with exact Brownian average variance (tau_eff), drift-adjusted forecast average, final-minute locked prints as a labeled estimate (observed 1s BRTI prints unavailable), and constituent half-spread uncertainty. Separate identity/storage/aggregates/display from radar lens/tau. Logged only when a window records; graded Kalshi official yes/no only. Primary metric: paired same-window Brier delta (shadow uncapped - live uncapped) on the Methodology A era primary on-time cohort; capped/market pairs secondaries on identical windows. Checkpoints 100 paired interim / 200 paired promotion consideration beating brain + market + separate owner approval + new era — no verdict before, inconclusive is not a pass, promotion never automatic. Lifetime aggregates (M5, no roll-off), current version settlement-shadow-v1 only. Live call, Quiet, $5 book, record, and headline untouched."),
    signcheckLog: { ...batch4ShadowAgg(signcheckRowsAll, SIGNCHECK_SHADOW_VERSION,
      "SHADOW — sign-correction (M10, weight 0): verified Coinbase trade side is the MAKER side (official docs + live tape 2026-12-28), so live factors 5/13/15/17 and buyers% read the tape inverted; Kraken/OKX sides are taker side and unchanged. This shadow recomputes the identical equation with only Coinbase-side signs corrected (5/13/15, Coinbase leg of 17, buyers%) plus word-boundary RSS tone for factor 24 (substring matching false-fires: bank->ban, waterfalls->falls). Factor-16 double-count is the separate 3a shadow; correlated-factor overconfidence is judged by paired Brier, not corrected by fiat. Live brain unchanged by M10. Logged only when a window records; graded official yes/no only. Primary metric: paired Brier delta (shadow uncapped - live uncapped) on the Methodology A era primary cohort; capped/market secondaries. Checkpoints 100 interim / 200 promotion consideration beating brain + market + owner approval + new era. Lifetime aggregates (M5), signcheck-shadow-v1 only."), review: signcheckReview(signcheckRowsAll as SigncheckAggRow[]) },
  };
}

type AggregateSections = ReturnType<typeof computeAggregateSections>;

// SQL-aggregate fingerprint of every table the aggregate sections
// read (Batch 3): per table, row count + max id + graded count +
// max graded_at, as five 1-row aggregate queries. Every app write
// path changes it — inserts move count/max-id, grades move graded
// count/max-graded_at — so a fingerprint match means the cached
// sections are exactly what a full re-read would compute, and any
// record/grade/missed/shadow write (this process or a concurrent
// cron/poll) forces a verbatim recompute on the next pass. Caps stay
// in SQL (LIMIT 2000/4000 on the loaders); steady-state polls read
// 5 fingerprint rows instead of ~16k aggregate row objects.
async function aggregateFingerprint(ctx: Ctx): Promise<string | null> {
  try {
    const db = ctx.db<typeof schema>();
    // All five tables share id/result/gradedAt columns; the cast is
    // confined to this aggregate read (column names are identical).
    type FpTable = typeof schema.windows;
    const fp = async (table: FpTable) => {
      const r = await db.select({
        n: count(),
        maxId: max(table.id),
        graded: sql<number>`sum(case when ${table.result} is not null then 1 else 0 end)`,
        maxGradedAt: max(table.gradedAt),
      }).from(table);
      const row = r[0];
      const mg = row?.maxGradedAt;
      return `${row?.n ?? 0}:${row?.maxId ?? 0}:${Number(row?.graded ?? 0)}:${mg instanceof Date ? mg.getTime() : mg ?? 0}`;
    };
    const parts = await Promise.all([
      fp(schema.windows),
      fp(schema.quietZoneLog as unknown as FpTable),
      fp(schema.radarShadowLog as unknown as FpTable),
      fp(schema.tauLensLog as unknown as FpTable),
      fp(schema.coverageShadowLog as unknown as FpTable),
      fp(schema.factor16ShadowLog as unknown as FpTable),
      fp(schema.factor4CoverageShadowLog as unknown as FpTable),
      fp(schema.settlementShadowLog as unknown as FpTable),
      fp(schema.signcheckShadowLog as unknown as FpTable),
    ]);
    return parts.join("|");
  } catch (err) {
    logErr("aggregate fingerprint", err);
    return null;
  }
}

let aggregateCache: {
  fingerprint: string;
  rows: WindowRows;
  quietRows: QuietRows;
  sections: AggregateSections;
} | null = null;

async function buildStateInner(ctx: Ctx): Promise<z.infer<typeof stateResponse>> {
  const health: string[] = [];
  const noteFailure = (scope: string, label: string) => (err: unknown) => {
    logErr(scope, err);
    if (!health.includes(label)) health.push(label);
  };
  // Fingerprint read runs beside the feed fetches (Batch 3): it is
  // independent of the snapshot and decides whether the aggregate
  // row sets below can come from cache.
  const [snap, slow, fingerprintAtStart] = await Promise.all([
    fetchSnapshot(),
    fetchSlow().catch((err) => { logErr("slow proxy refresh", err); return null; }),
    aggregateFingerprint(ctx),
  ]);
  const hist = await storeSnapshot(ctx, snap).catch((err) => {
    noteFailure("book snapshot store", "book snapshot store failed")(err);
    return { prevImbalance: null, prevImbalanceAgeSec: null, points: [] as BookPoint[], shadowPrior: null, currentSnapshotId: null };
  });
  // A malformed feed shape degrades to brain-unavailable, never a 500
  // for the whole state (K-BUG-15). Factor math itself is untouched.
  let brain29: Brain | null = null;
  try {
    brain29 = computeBrain(snap, hist, slow);
  } catch (err) {
    logErr("brain compute", err);
    health.push("brain compute failed on this refresh — call unavailable, nothing guessed");
  }
  // Record-before-grade (K-BUG-08 reorder, owner-approved Batch A
  // 2026-12-27): opportunistic grading runs only after the minute-5
  // recording + shadow ensures below, so a Kalshi settlement lag or
  // outage can never delay recording into late/missed. (The bounded/
  // deduped grader queries were the earlier K-BUG-08-safe half.)
  // Cumulative prospective stats (100 interim / 200 primary checkpoints
  // must not roll off): fetch well past 200, slice only for display.
  // Aggregate row sets (Batch 3): on a fingerprint match the cached
  // rows are exactly what a re-read would return (see
  // aggregateFingerprint), so the bias cohort below is identical
  // without hauling 4,000 rows. On a miss both capped reads run in
  // parallel (they are independent).
  let rows: WindowRows;
  let quietRows: QuietRows;
  if (aggregateCache && fingerprintAtStart != null
    && aggregateCache.fingerprint === fingerprintAtStart) {
    rows = aggregateCache.rows;
    quietRows = aggregateCache.quietRows;
  } else {
    [rows, quietRows] = await Promise.all([
      loadWindowRows(ctx)
        .catch((err) => { noteFailure("ledger read", "record read failed — ledger below may be incomplete")(err); return [] as WindowRows; }),
      loadQuietRows(ctx)
        .catch((err) => { noteFailure("quiet log read", "quiet shadow log read failed")(err); return [] as QuietRows; }),
    ]);
  }
  const quietByTicker = new Map(quietRows.map((q) => [q.ticker, q]));
  // The 29-factor brain IS the call. Radar is computed from that read
  // (flip leader = brain direction) as shadow/display weight 0 only;
  // recording/quiet/radar logs all use the brain directly.
  const brain = brain29;
  let radar: Radar | null = null;
  if (brain) {
    try {
      radar = radarFor(snap, brain, biasCohort(rows, quietByTicker));
    } catch (err) {
      logErr("radar compute", err);
      health.push("radar shadow compute failed — 29-factor call unaffected");
    }
  }
  const quietCounters = await updateQuietCounters(ctx, snap, brain)
    .catch((err) => { noteFailure("quiet counters", "server Quiet counters update failed")(err); return null; });
  if (brain) await maybeRecord(ctx, snap, brain, slow).catch((err) => {
    noteFailure("minute-5 record", "minute-5 recording failed — this window may be missed")(err);
    // Batch 1: if this window ends with no row, reconciliation stores
    // this observed failure as the missed reason (existing-row check
    // there prevents a missed row if the call did record).
    if (snap.market?.ticker) rememberMissedReason(snap.market.ticker,
      "Recording unavailable: minute-5 recording failed — no call recorded");
    return "record-error";
  });
  else if (snap.market) {
    // No brain (e.g. no fresh constituent) at eligibility end: missed
    // row with reason, never a guessed call (K-BUG-03/04).
    await ensureMissedRow(ctx, snap,
      `Recording unavailable: no live brain — ${snap.errors.join("; ") || "live feeds unavailable"}`)
      .catch(noteFailure("missed row write", "missed-row write failed"));
  }
  if (brain) await ensureQuietLog(ctx, snap, brain).catch(noteFailure("quiet log write", "quiet shadow log write failed"));
  if (brain && radar) await ensureRadarLog(ctx, snap, brain, radar).catch(noteFailure("radar log write", "radar shadow log write failed"));
  if (brain && radar) await ensureTauLog(ctx, snap, brain, radar).catch(noteFailure("tau log write", "tau shadow log write failed"));
  // Batch 1 missed denominator: reconcile settled windows with no row
  // as missed (observed Kalshi markets only) before grading/re-read,
  // so this pass already shows the complete denominator.
  await reconcileMissedWindows(ctx, snap)
    .catch((err) => { noteFailure("missed reconciliation", "missed-window reconciliation failed — denominator may lag")(err); return 0; });
  // All opportunistic grading after recording (K-BUG-08 reorder).
  await gradePending(ctx).catch((err) => { noteFailure("grade pending", "grading failed — record may lag")(err); return 0; });
  await gradeQuietLog(ctx).catch((err) => { noteFailure("grade quiet log", "quiet shadow grading failed")(err); return 0; });
  await gradeRadarLog(ctx).catch((err) => { noteFailure("grade radar log", "radar shadow grading failed")(err); return 0; });
  await gradeTauLog(ctx).catch((err) => { noteFailure("grade tau log", "tau shadow grading failed")(err); return 0; });
  await gradeCoverageShadowLog(ctx).catch((err) => { noteFailure("grade coverage shadow log", "coverage shadow grading failed")(err); return 0; });
  await gradeFactor16ShadowLog(ctx).catch((err) => { noteFailure("grade factor16 shadow log", "factor16 shadow grading failed")(err); return 0; });
  await gradeFactor4CoverageShadowLog(ctx).catch((err) => { noteFailure("grade factor4 coverage shadow log", "factor4 coverage shadow grading failed")(err); return 0; });
  await gradeSettlementShadowLog(ctx).catch((err) => { noteFailure("grade settlement shadow log", "settlement shadow grading failed")(err); return 0; });
  await gradeSigncheckShadowLog(ctx).catch((err) => { noteFailure("grade signcheck shadow log", "signcheck shadow grading failed")(err); return 0; });
  // Aggregate sections (Batch 3): re-fingerprint after the
  // record/grade pass. A match means nothing the sections read has
  // changed, so the cached sections are served verbatim — identical
  // record/ledger/shadow aggregates with no 16k-row re-read. Any
  // write above (record, missed, shadow ensure, grade) changes the
  // fingerprint and this pass re-reads (independent capped reads in
  // parallel) and recomputes exactly as before, then re-caches.
  // A failed read never poisons the cache.
  const fingerprintAfter = await aggregateFingerprint(ctx);
  let sections: AggregateSections;
  if (aggregateCache && fingerprintAfter != null
    && aggregateCache.fingerprint === fingerprintAfter) {
    rows = aggregateCache.rows;
    quietRows = aggregateCache.quietRows;
    sections = aggregateCache.sections;
  } else {
    let aggReadFailed = false;
    const aggCatch = <T,>(scope: string, label: string, fallback: T) => (err: unknown): T => {
      aggReadFailed = true;
      noteFailure(scope, label)(err);
      return fallback;
    };
    const [freshRows, freshQuiet, radarRowsAll, tauRows, coverageRowsAll, factor16RowsAll, factor4RowsAll, settlementRowsAll, signcheckRowsAll] = await Promise.all([
      loadWindowRows(ctx).catch(aggCatch("ledger re-read", "record re-read failed — ledger may lag one refresh", rows)),
      loadQuietRows(ctx).catch(aggCatch("quiet log re-read", "quiet shadow log re-read failed", quietRows)),
      loadRadarAggRows(ctx).catch(aggCatch("radar log read", "radar shadow log read failed", [] as RadarAggRows)),
      loadTauAggRows(ctx).catch(aggCatch("tau log read", "tau shadow log read failed", [] as TauAggRows)),
      loadCoverageAggRows(ctx).catch(aggCatch("coverage shadow log read", "coverage shadow log read failed", [] as CoverageAggRows)),
      loadFactor16AggRows(ctx).catch(aggCatch("factor16 shadow log read", "factor16 shadow log read failed", [] as Batch4AggRows)),
      loadFactor4AggRows(ctx).catch(aggCatch("factor4 coverage shadow log read", "factor4 coverage shadow log read failed", [] as Batch4AggRows)),
      loadSettlementAggRows(ctx).catch(aggCatch("settlement shadow log read", "settlement shadow log read failed", [] as Batch4AggRows)),
      loadSigncheckAggRows(ctx).catch(aggCatch("signcheck shadow log read", "signcheck shadow log read failed", [] as Batch4AggRows)),
    ]);
    rows = freshRows;
    quietRows = freshQuiet;
    sections = computeAggregateSections(rows, quietRows, radarRowsAll, tauRows, coverageRowsAll, factor16RowsAll, factor4RowsAll, settlementRowsAll, signcheckRowsAll);
    if (fingerprintAfter != null && !aggReadFailed) {
      aggregateCache = { fingerprint: fingerprintAfter, rows, quietRows, sections };
    }
  }
  const m = snap.market;
  const currentRow = m ? rows.find((r) => r.ticker === m.ticker) : undefined;
  const askDirRaw = brain && m
    ? posOrNull(brain.direction === "UP" ? m.yes_ask_dollars : m.no_ask_dollars)
    : null;
  const askDir = askDirRaw != null && askDirRaw < 1 ? askDirRaw : null;
  // Batch 2 freshness gate for the displayed verdict; snapshot age
  // is re-measured at send time in the response below so the client
  // can add receipt elapsed and gate on true age at receipt.
  const gate = freshnessGate(snap, slow, brain, Date.now());
  const dec = brain ? paperDecision(brain.probDir, askDir, brain.quiet, gate, askLevelsFor(snap, brain.direction)) : null;
  const currentMissed = currentRow?.status === "missed" ? currentRow : undefined;

  return {
    ok: !!brain,
    error: brain
      ? (snap.errors.length ? snap.errors.join("; ") : null)
      : (snap.errors.length ? snap.errors.join("; ") : "Live feeds unavailable right now — retry refresh."),
    health: health.length ? health.join("; ") : null,
    fetchedAt: new Date(snap.at).toISOString(),
    window: m ? {
      ticker: m.ticker,
      openTime: new Date(m.open_time).toISOString(),
      closeTime: new Date(m.close_time).toISOString(),
      floorStrike: posOrNull(m.floor_strike) ?? 0,
      yesAsk: posOrNull(m.yes_ask_dollars),
      noAsk: posOrNull(m.no_ask_dollars),
      yesBid: posOrNull(m.yes_bid_dollars),
      noBid: posOrNull(m.no_bid_dollars),
    } : null,
    spot: snap.spot || null,
    spots: snap.spots,
    chart: snap.candles.filter((c) => isFinite(c.t) && c.t > 0 && isFinite(c.close)).slice(-45)
      .map((c) => ({ t: new Date(c.t).toISOString(), close: c.close })),
    brain: brain ? {
      direction: brain.direction, probUp: brain.probUp, probDir: brain.probDir,
      flipRisk: brain.flipRisk, buyersPct: brain.buyersPct, sellersPct: brain.sellersPct,
      availableCount: brain.availableCount, staleWarning: brain.staleWarning,
      uncappedProbUp: brain.uncappedProbUp, uncappedProbDir: brain.uncappedProbDir,
      uncappedFlipRisk: brain.uncappedFlipRisk, quiet: brain.quiet,
      version: brain.version, versionLabel: brain.versionLabel,
      quality: brain.quality,
      coverageShadow: brain.coverageShadow ? {
        probUp: brain.coverageShadow.probUp,
        cappedProbUp: brain.coverageShadow.cappedProbUp,
        direction: brain.coverageShadow.direction,
        probDir: brain.coverageShadow.probDir,
        coveragePct: Math.round(brain.coverageShadow.coverage * 1000) / 10,
        availableNonF1Weight: brain.coverageShadow.availableNonF1Weight,
        totalNonF1Weight: brain.coverageShadow.totalNonF1Weight,
        adjScore: Math.round(brain.coverageShadow.adjScore * 10000) / 10000,
        scaledAdjScore: Math.round(brain.coverageShadow.scaledAdjScore * 10000) / 10000,
      } : null,
      factor16Shadow: {
        available: brain.factor16Shadow.available,
        unavailableReason: brain.factor16Shadow.unavailableReason,
        probUp: brain.factor16Shadow.probUp,
        cappedProbUp: brain.factor16Shadow.cappedProbUp,
        direction: brain.factor16Shadow.direction,
        probDir: brain.factor16Shadow.probDir,
        coveragePct: Math.round(brain.factor16Shadow.coverage * 1000) / 10,
        availableNonF1Weight: brain.factor16Shadow.availableNonF1Weight,
        totalNonF1Weight: brain.factor16Shadow.totalNonF1Weight,
        adjScore: Math.round(brain.factor16Shadow.adjScore * 10000) / 10000,
        shadowAdjScore: brain.factor16Shadow.shadowAdjScore == null ? null
          : Math.round(brain.factor16Shadow.shadowAdjScore * 10000) / 10000,
        factor16Score: brain.factor16Shadow.factor16Score,
        factor16Available: brain.factor16Shadow.factor16Available,
      },
      factor4CoverageShadow: {
        available: brain.factor4CoverageShadow.available,
        unavailableReason: brain.factor4CoverageShadow.unavailableReason,
        probUp: brain.factor4CoverageShadow.probUp,
        cappedProbUp: brain.factor4CoverageShadow.cappedProbUp,
        direction: brain.factor4CoverageShadow.direction,
        probDir: brain.factor4CoverageShadow.probDir,
        coveragePct: Math.round(brain.factor4CoverageShadow.coverage * 1000) / 10,
        availableNonF1Weight: brain.factor4CoverageShadow.availableNonF1Weight,
        totalNonF1Weight: brain.factor4CoverageShadow.totalNonF1Weight,
        adjScore: Math.round(brain.factor4CoverageShadow.adjScore * 10000) / 10000,
        shadowAdjScore: brain.factor4CoverageShadow.shadowAdjScore == null ? null
          : Math.round(brain.factor4CoverageShadow.shadowAdjScore * 10000) / 10000,
        factor4LiveScore: brain.factor4CoverageShadow.factor4LiveScore,
        factor4ShadowScore: brain.factor4CoverageShadow.factor4ShadowScore,
        factor4Available: brain.factor4CoverageShadow.factor4Available,
        priorSnapshotId: brain.factor4CoverageShadow.priorSnapshotId,
        priorSnapshotAgeSec: brain.factor4CoverageShadow.priorSnapshotAgeSec,
        shadowAvailableBaseWeight: brain.factor4CoverageShadow.shadowAvailableBaseWeight,
        coverageFloor: brain.factor4CoverageShadow.coverageFloor,
      },
      settlementShadow: {
        available: brain.settlementShadow.available,
        unavailableReason: brain.settlementShadow.unavailableReason,
        probUp: brain.settlementShadow.probUp,
        cappedProbUp: brain.settlementShadow.cappedProbUp,
        direction: brain.settlementShadow.direction,
        probDir: brain.settlementShadow.probDir,
        coveragePct: Math.round(brain.settlementShadow.coverage * 1000) / 10,
        forecastAvg: brain.settlementShadow.forecastAvg,
        tauEffSec: brain.settlementShadow.tauEffSec,
        sigmaAvgPct: brain.settlementShadow.sigmaAvgPct,
        driftPctMin: brain.settlementShadow.driftPctMin,
        lockedPrintsEst: brain.settlementShadow.lockedPrintsEst,
        lockedAvgEst: brain.settlementShadow.lockedAvgEst,
        spreadUsd: brain.settlementShadow.spreadUsd,
      },
      signcheckShadow: {
        available: brain.signcheckShadow.available,
        unavailableReason: brain.signcheckShadow.unavailableReason,
        probUp: brain.signcheckShadow.probUp,
        cappedProbUp: brain.signcheckShadow.cappedProbUp,
        direction: brain.signcheckShadow.direction,
        probDir: brain.signcheckShadow.probDir,
        coveragePct: Math.round(brain.signcheckShadow.coverage * 1000) / 10,
        liveBuyersPct: brain.signcheckShadow.liveBuyersPct,
        correctedBuyersPct: brain.signcheckShadow.correctedBuyersPct,
        corrections: brain.signcheckShadow.corrections,
        rssToneLive: brain.signcheckShadow.rssToneLive,
        rssToneCorrected: brain.signcheckShadow.rssToneCorrected,
      },
      hmmUnderflow: brain.hmmUnderflow,
      factors: brain.factors,
    } : null,
    decision: dec ? {
      trade: dec.trade, edge: dec.edge, edgeBasis: dec.edgeBasis, stake: dec.stake,
      reason: dec.reason, askDir: dec.askDir, contracts: dec.contracts, fee: dec.fee,
      avgAsk: dec.avgAsk, levelsUsed: dec.levelsUsed, fillLabel: dec.fillLabel,
      bookLevels: brain ? (askLevelsFor(snap, brain.direction) ?? []).slice(0, 20) : [],
    } : null,
    quietCounters: quietCounters ?? await readQuietCounters(ctx, m?.ticker ?? null).catch(() => null),
    // Batch 2: gate state + snapshot age at send. The client adds
    // time since receipt (dataUpdatedAt) to snapshotAgeSec — true
    // age at receipt with no phone/server clock-skew term.
    freshness: {
      ...gate,
      snapshotAgeSec: Math.round(Math.max(0, (Date.now() - snap.at) / 1000) * 10) / 10,
    },
    recorded: currentRow && currentRow.status !== "missed" ? {
      direction: currentRow.direction, probDir: currentRow.probDir,
      recordMinute: currentRow.recordMinute, late: currentRow.late === 1, trade: currentRow.trade === 1,
      brainVersion: currentRow.brainVersion ?? null,
    } : null,
    missed: currentMissed ? { reason: currentMissed.missedReason ?? "Recording unavailable — data-quality floor not met" } : null,
    record: sections.record,
    ledger: sections.ledger,
    quietLog: sections.quietLog,
    radar,
    radarLog: sections.radarLog,
    coverageLog: sections.coverageLog,
    factor16Log: sections.factor16Log,
    factor4Log: sections.factor4Log,
    settlementLog: sections.settlementLog,
    signcheckLog: sections.signcheckLog,
  };
}

// Single-flight state builds (Batch 3): concurrent getState polls
// share one build — one snapshot fetch, one brain/radar compute, one
// record/grade pass — instead of N duplicate builds stampeding feeds
// and the DB. Joiners receive the build they joined (snapshot age is
// still measured from snap.at at send, so the Batch 2 freshness gate
// and client receipt-age math are unchanged); nothing is cached past
// settle, so the next poll builds fresh. recordMinute5 stays a
// separate forced-snapshot path, as before.
const stateBuildInFlight = new Map<string, Promise<z.infer<typeof stateResponse>>>();
async function buildState(ctx: Ctx): Promise<z.infer<typeof stateResponse>> {
  return coalesce(stateBuildInFlight, "state", () => buildStateInner(ctx));
}

// Test hooks (pure functions only; not actions, no DB/feed access).
export const __test = { coalesce, computeAggregateSections, radarFor, numOrNull, posOrNull, isCurrentMarket, computeBrain, returns, marketMidUp, paperDecision, paperFillLevels, freshnessGate, FRESHNESS_GATE, SIGMA1M_MAX, RECORDING_FLOOR, TOTAL_BASE_WEIGHT, TOTAL_NON_F1_WEIGHT, COVERAGE_SHADOW_VERSION, FACTOR16_SHADOW_VERSION, FACTOR4_COVERAGE_SHADOW_VERSION, FACTOR4_COVERAGE_FLOOR, FACTOR4_PRIOR_MIN_AGE_SEC, FACTOR4_PRIOR_MAX_AGE_SEC, QUIET_SHADOW_VERSION, RADAR_SHADOW_VERSION, SETTLEMENT_SHADOW_VERSION, SIGNCHECK_SHADOW_VERSION, TAU_SHADOW_VERSION, QUIET_COUNTER_VERSION, BRAIN_VERSION, exactDirection, displayHalfUp1, brierMean, BRIER_DEFINITION, quietCounterTransition, quietCounterBucket, signcheckReview, M10_REVIEW_THRESHOLD, PRIOR_BRAIN_VERSION, newsWordHit, observedMarket, marketAsks, askPricingCounts };

export const Actions = {
  // Owner-only read-only audit export (2026-12-27). SELECT-only, isolated in
  // exportReadOnly.ts; never wired into the UI or any cron. Removal restores
  // the prior action list exactly (no schema/data change).
  exportReadOnly,

  getState: defineAction({
    description: "Returns Kronos's live window and Methodology A era 29-factor brain call (available factors weighted, unavailable weight 0, renormalized; HMM chop unavailable fails Quiet closed to WAIT, cap 58; exact-compare direction, display half-up; radar, coverage, Batch 4, settlement-shaped M9 and sign-correction M10 shadows weight 0), server-canonical Quiet counters, data-quality/recording-floor state, minute-5 call state, $5 paper decision (integer contracts, fees rounded up per walked book level), lifetime record/aggregates with era boundary and ledger; records the minute-5 call only when the data-quality floor passes, reconciles observed settled windows with no row as missed (never invented), shadow aggregates count only the current shadow-definition version, headline Record pools the entire record since creation with era breakdowns separate, and grades settled windows opportunistically on official yes/no only. Paper only, no orders.",
    request: z.object({}),
    response: stateResponse,
    async handler(ctx) {
      return buildState(ctx);
    },
  }),

  recordMinute5: defineAction({
    description: "Scheduled minute-5 job: records Kronos's Methodology A era 29-factor brain call (available factors weighted, unavailable weight 0, renormalized; QUIET/WAIT caps confidence at 58.0 and forces NO TRADE; HMM chop unavailable fails Quiet closed; exact-compare direction) for the current BTC 15-minute window only when the data-quality floor passes (below floor: no call recorded and no shadow rows, missed row with reason at eligibility end; settled windows with no row reconcile as missed from Kalshi's settled list, never invented), updates server-canonical Quiet counters, logs the weight-0 coverage, Batch 4, settlement-shaped M9, and sign-correction M10 shadows for recorded windows (unavailable shadows stored with reason, never invented), and grades any settled windows/shadow rows on official yes/no only. Paper only, no orders.",
    request: z.object({}),
    response: z.object({ note: z.string(), graded: z.number(), direction: z.string().nullable(), probDir: z.number().nullable(), health: z.string().nullable() }),
    async handler(ctx) {
      const health: string[] = [];
      const noteFailure = (scope: string, label: string) => (err: unknown) => {
        logErr(scope, err);
        if (!health.includes(label)) health.push(label);
      };
      const [snap, slow] = await Promise.all([
        fetchSnapshot(true),
        fetchSlow().catch((err) => { logErr("slow proxy refresh", err); return null; }),
      ]);
      const hist = await storeSnapshot(ctx, snap).catch((err) => {
        noteFailure("book snapshot store", "book snapshot store failed")(err);
        return { prevImbalance: null, prevImbalanceAgeSec: null, points: [] as BookPoint[], shadowPrior: null, currentSnapshotId: null };
      });
      let brain: Brain | null = null;
      try {
        brain = computeBrain(snap, hist, slow);
      } catch (err) {
        logErr("brain compute", err);
        health.push("brain compute failed — no call recorded, nothing guessed");
      }
      let radar: Radar | null = null;
      if (brain) {
        try {
          // Bias-cohort rows from the aggregate cache on a
          // fingerprint match (Batch 3) — identical cohort, no
          // 4,000-row re-read on the cron path either.
          const fpNow = await aggregateFingerprint(ctx);
          const [wRows, qRows] = aggregateCache && fpNow != null
            && aggregateCache.fingerprint === fpNow
            ? [aggregateCache.rows, aggregateCache.quietRows]
            : await Promise.all([
              loadWindowRows(ctx).catch(() => [] as WindowRows),
              loadQuietRows(ctx).catch(() => [] as QuietRows),
            ]);
          radar = radarFor(snap, brain, biasCohort(wRows, new Map(qRows.map((q) => [q.ticker, q]))));
        } catch (err) {
          logErr("radar compute", err);
          health.push("radar shadow compute failed — 29-factor call unaffected");
        }
      }
      // A recording race/failure must never abort the shadow logs or
      // grading below (K-BUG-09); the failure is logged + surfaced.
      let note: string;
      if (brain) {
        note = await maybeRecord(ctx, snap, brain, slow).catch((err) => {
          noteFailure("minute-5 record", "minute-5 recording failed — this window may be missed")(err);
          if (snap.market?.ticker) rememberMissedReason(snap.market.ticker,
            "Recording unavailable: minute-5 recording failed — no call recorded");
          return "record-error";
        });
      } else if (!snap.market) {
        note = "no-current-market";
      } else {
        const reason = `Recording unavailable: no live brain — ${snap.errors.join("; ") || "live feeds unavailable"}`;
        const wrote = await ensureMissedRow(ctx, snap, reason)
          .catch((err) => { noteFailure("missed row write", "missed-row write failed")(err); return false; });
        note = wrote ? `missed-${reason}` : "no-brain";
      }
      await updateQuietCounters(ctx, snap, brain)
        .catch(noteFailure("quiet counters", "server Quiet counters update failed"));
      if (brain) await ensureQuietLog(ctx, snap, brain).catch(noteFailure("quiet log write", "quiet shadow log write failed"));
      if (brain && radar) await ensureRadarLog(ctx, snap, brain, radar).catch(noteFailure("radar log write", "radar shadow log write failed"));
      if (brain && radar) await ensureTauLog(ctx, snap, brain, radar).catch(noteFailure("tau log write", "tau shadow log write failed"));
      // Batch 1 missed denominator (see buildState): settled windows
      // with no row reconcile as missed, never invented, never a call.
      await reconcileMissedWindows(ctx, snap)
        .catch((err) => { noteFailure("missed reconciliation", "missed-window reconciliation failed — denominator may lag")(err); return 0; });
      // Record-before-grade (K-BUG-08 reorder): grading only after
      // recording + shadow ensures, same as buildState.
      const graded = await gradePending(ctx).catch((err) => { noteFailure("grade pending", "grading failed — record may lag")(err); return 0; });
      await gradeQuietLog(ctx).catch((err) => { noteFailure("grade quiet log", "quiet shadow grading failed")(err); return 0; });
      await gradeRadarLog(ctx).catch((err) => { noteFailure("grade radar log", "radar shadow grading failed")(err); return 0; });
      await gradeTauLog(ctx).catch((err) => { noteFailure("grade tau log", "tau shadow grading failed")(err); return 0; });
      await gradeCoverageShadowLog(ctx).catch((err) => { noteFailure("grade coverage shadow log", "coverage shadow grading failed")(err); return 0; });
  await gradeFactor16ShadowLog(ctx).catch((err) => { noteFailure("grade factor16 shadow log", "factor16 shadow grading failed")(err); return 0; });
  await gradeFactor4CoverageShadowLog(ctx).catch((err) => { noteFailure("grade factor4 coverage shadow log", "factor4 coverage shadow grading failed")(err); return 0; });
  await gradeSettlementShadowLog(ctx).catch((err) => { noteFailure("grade settlement shadow log", "settlement shadow grading failed")(err); return 0; });
  await gradeSigncheckShadowLog(ctx).catch((err) => { noteFailure("grade signcheck shadow log", "signcheck shadow grading failed")(err); return 0; });
      ctx.invalidateQueries();
      return { note, graded, direction: brain?.direction ?? null, probDir: brain?.probDir ?? null, health: health.length ? health.join("; ") : null };
    },
  }),
} satisfies ActionsModule;
