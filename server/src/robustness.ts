// K5 safety/robustness pure helpers (audit M3/M4/M7/M13/M14/M15/M16).
// No brain math lives here: these helpers only validate inputs, reject
// malformed/crossed/expired data, cap upstream bodies, and page/export
// history consistently. Unavailable/invalid data stays weight 0 upstream —
// nothing here invents a value.

/** Finite number from a number or numeric string; null for anything else. */
export function finiteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function positiveFinite(value: unknown): number | null {
  const n = finiteNumber(value);
  return n != null && n > 0 ? n : null;
}

/** A Kalshi dollar quote: strictly inside (0, 1). 0/1/NaN/"" are no quote. */
export function quotePrice(value: unknown): number | null {
  const n = finiteNumber(value);
  return n != null && n > 0 && n < 1 ? n : null;
}

export type MarketWindow = {
  ticker: string;
  openMs: number;
  closeMs: number;
  floorStrike: number;
};

/**
 * Validate a Kalshi market's identity/window/strike (M3/M4). Returns null
 * for a missing ticker, non-finite or non-positive floor_strike, unparsable
 * open/close times, close <= open, or an implausible window length.
 */
export function marketWindowOf(market: any): MarketWindow | null {
  if (!market || typeof market !== "object") return null;
  const ticker = typeof market.ticker === "string" ? market.ticker.trim() : "";
  if (!ticker || ticker.length > 100) return null;
  const floorStrike = positiveFinite(market.floor_strike);
  if (floorStrike == null) return null;
  const openMs = typeof market.open_time === "string" ? Date.parse(market.open_time) : NaN;
  const closeMs = typeof market.close_time === "string" ? Date.parse(market.close_time) : NaN;
  if (!Number.isFinite(openMs) || !Number.isFinite(closeMs)) return null;
  const durationMs = closeMs - openMs;
  if (durationMs < 60_000 || durationMs > 2 * 3600_000) return null;
  return { ticker, openMs, closeMs, floorStrike };
}

const OPEN_MARKET_STATUSES = new Set(["open", "active"]);

/**
 * Pick the CURRENT window only (M3): open_time <= now < close_time, valid
 * strike/times, and an open/active status when the payload carries one.
 * Expired windows are never "live" for a grace period, and a missing
 * current window never falls through to the next future strike.
 */
export function selectCurrentMarket<T = any>(markets: unknown, nowMs: number): T | null {
  if (!Array.isArray(markets) || !Number.isFinite(nowMs)) return null;
  const candidates: Array<{ market: T; window: MarketWindow }> = [];
  for (const market of markets) {
    const window = marketWindowOf(market);
    if (!window) continue;
    if (window.openMs > nowMs || window.closeMs <= nowMs) continue;
    const status = (market as any)?.status;
    if (typeof status === "string" && status !== "" && !OPEN_MARKET_STATUSES.has(status.toLowerCase())) {
      continue;
    }
    candidates.push({ market: market as T, window });
  }
  candidates.sort((a, b) => a.window.closeMs - b.window.closeMs || a.window.openMs - b.window.openMs);
  return candidates[0]?.market ?? null;
}

export type KalshiQuotes = {
  yesBid: number | null;
  yesAsk: number | null;
  noBid: number | null;
  noAsk: number | null;
  /** True when two-sided quotes cross/lock or violate yes+no complementarity. */
  crossed: boolean;
  reason: string | null;
};

/**
 * Validate the four Kalshi quotes (M3). A crossed/locked book (bid >= ask,
 * yesBid + noBid > 1, or yesAsk + noAsk < 1, beyond tick tolerance) is
 * rejected as a whole: no side's ask may drive a decision from it.
 */
export function kalshiQuotesOf(market: any): KalshiQuotes {
  const yesBid = quotePrice(market?.yes_bid_dollars);
  const yesAsk = quotePrice(market?.yes_ask_dollars);
  const noBid = quotePrice(market?.no_bid_dollars);
  const noAsk = quotePrice(market?.no_ask_dollars);
  const eps = 0.002;
  let reason: string | null = null;
  if (yesBid != null && yesAsk != null && yesBid >= yesAsk) reason = "YES bid >= ask (crossed/locked)";
  else if (noBid != null && noAsk != null && noBid >= noAsk) reason = "NO bid >= ask (crossed/locked)";
  else if (yesBid != null && noBid != null && yesBid + noBid > 1 + eps) reason = "YES bid + NO bid > $1 (crossed)";
  else if (yesAsk != null && noAsk != null && yesAsk + noAsk < 1 - eps) reason = "YES ask + NO ask < $1 (crossed)";
  return { yesBid, yesAsk, noBid, noAsk, crossed: reason != null, reason };
}

/**
 * The one decision ask for a side (M3 ask/book consistency): when the
 * order book answered, its best ask level IS the ask (the fill ladder and
 * the gate can never disagree, and an empty side means no ask even if the
 * earlier market payload quoted one). Without a book, the payload ask is
 * used only when the quotes are not crossed. Null = no live ask, NO TRADE.
 */
export function decisionAsk(
  market: any,
  direction: "UP" | "DOWN",
  askLevels: { UP: Array<{ price: number; size: number }>; DOWN: Array<{ price: number; size: number }> } | null,
): number | null {
  if (askLevels) {
    const levels = askLevels[direction].filter(
      (l) => Number.isFinite(l.price) && l.price > 0 && l.price < 1
        && Number.isFinite(l.size) && l.size > 0,
    );
    if (!levels.length) return null;
    return Math.min(...levels.map((l) => l.price));
  }
  const quotes = kalshiQuotesOf(market);
  if (quotes.crossed) return null;
  return direction === "UP" ? quotes.yesAsk : quotes.noAsk;
}

// ---------- M14: capped streaming upstream bodies ----------

export class UpstreamBodyTooLargeError extends Error {
  constructor(public readonly capBytes: number) {
    super(`upstream response too large (>${capBytes} bytes)`);
    this.name = "UpstreamBodyTooLargeError";
  }
}

/**
 * Read a response body as text with a hard byte cap, streaming: an
 * oversized Content-Length is rejected before reading, and the stream is
 * cancelled the moment the cap is exceeded — a huge RSS/Deribit/stablecoin
 * payload is never fully buffered.
 */
export async function readResponseTextCapped(res: Response, capBytes: number): Promise<string> {
  const declared = finiteNumber(res.headers.get("content-length"));
  if (declared != null && declared > capBytes) {
    try { await res.body?.cancel(); } catch { /* already closed */ }
    throw new UpstreamBodyTooLargeError(capBytes);
  }
  if (!res.body) {
    const text = await res.text();
    if (new TextEncoder().encode(text).byteLength > capBytes) {
      throw new UpstreamBodyTooLargeError(capBytes);
    }
    return text;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > capBytes) {
        try { await reader.cancel(); } catch { /* already closed */ }
        throw new UpstreamBodyTooLargeError(capBytes);
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* already released */ }
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(merged);
}

// ---------- M7: slow-leg staleness ----------

/** Prune sampled whale txs older than maxAgeMs. Runs regardless of fetch success. */
export function pruneWhaleTxs(
  seen: Map<string, { btc: number; seenAt: number }>,
  nowMs: number,
  maxAgeMs = 90 * 60_000,
): number {
  let removed = 0;
  for (const [txid, v] of seen) {
    if (!Number.isFinite(v.seenAt) || nowMs - v.seenAt > maxAgeMs) {
      seen.delete(txid);
      removed++;
    }
  }
  return removed;
}

/**
 * Parse a GDELT timeline date ("20261228T123000Z", also ISO-ish variants)
 * to epoch ms. Null when unparsable — the caller must then treat the tone's
 * source time as unknown, never as fetch time.
 */
export function parseGdeltDate(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const compact = value.trim().match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/);
  if (compact) {
    const ms = Date.UTC(
      Number(compact[1]), Number(compact[2]) - 1, Number(compact[3]),
      Number(compact[4]), Number(compact[5]), Number(compact[6]),
    );
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Factor 22 has a directional score only from the stablecoin leg; the
 * whale leg scales magnitude and never sets sign. Whale-only (or zero
 * data) is UNAVAILABLE weight 0, not a LIVE score of 0 diluting adjScore.
 */
export function whaleFactorAvailable(whale: {
  stableChg1dPct: number | null;
} | null | undefined): boolean {
  return whale != null && whale.stableChg1dPct != null && Number.isFinite(whale.stableChg1dPct);
}

/**
 * Factor 24 needs actual tone data: a finite GDELT tone, or RSS headlines
 * in the last 3h. Zero headlines with tone 0 is zero data — UNAVAILABLE
 * weight 0, not a LIVE 0.
 */
export function newsFactorAvailable(news: {
  gdeltTone: number | null;
  rssTone: number | null;
  rssCount3h: number;
} | null | undefined): boolean {
  if (!news) return false;
  if (news.gdeltTone != null && Number.isFinite(news.gdeltTone)) return true;
  return news.rssTone != null && Number.isFinite(news.rssTone) && news.rssCount3h > 0;
}

// ---------- M13: scheduler boundaries, catch-up, proxy client key ----------

/** Delay from nowMs to the next interval boundary strictly after nowMs. */
export function nextBoundaryDelayMs(nowMs: number, intervalMs: number): number {
  if (!Number.isFinite(nowMs) || !Number.isFinite(intervalMs) || intervalMs <= 0) return 0;
  const next = Math.ceil((nowMs + 1) / intervalMs) * intervalMs;
  return Math.max(0, next - nowMs);
}

/**
 * A boundary missed while a tick was in flight is caught up immediately
 * only inside the grace window; older misses are skipped (the next aligned
 * tick still runs) rather than replayed stale.
 */
export function catchUpDue(missedBoundaryMs: number | null, nowMs: number, graceMs: number): boolean {
  return missedBoundaryMs != null && Number.isFinite(missedBoundaryMs)
    && nowMs >= missedBoundaryMs && nowMs - missedBoundaryMs <= graceMs;
}

const IPISH = /^[0-9a-fA-F:.]{2,64}$/;

/**
 * Rate-limit client key (M13). With TRUST_PROXY on, exactly one trusted
 * appending proxy is assumed: it appends the client address it saw as the
 * LAST X-Forwarded-For entry, so earlier (client-spoofable) entries are
 * ignored. X-Real-IP is the fallback when XFF is absent/invalid. With
 * trust off, forwarding headers are ignored entirely.
 */
export function rateLimitClientKey(
  headers: { get(name: string): string | null },
  fallback: string,
  trustProxy: boolean,
): string {
  if (!trustProxy) return fallback;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const entries = forwarded.split(",").map((s) => s.trim()).filter(Boolean);
    const last = entries[entries.length - 1];
    if (last && IPISH.test(last)) return `xff:${last}`;
  }
  const real = headers.get("x-real-ip")?.trim();
  if (real && IPISH.test(real)) return `real:${real}`;
  return fallback;
}

// ---------- M15: cursor + snapshot history pagination ----------

export type HistoryCursor = { closeMs: number; id: number };

export function encodeHistoryCursor(cursor: HistoryCursor): string {
  const json = JSON.stringify({ c: cursor.closeMs, i: cursor.id });
  // btoa/atob (not Buffer) so this module stays browser-bundle safe.
  return btoa(json).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeHistoryCursor(value: unknown): HistoryCursor | null {
  if (typeof value !== "string" || !value || value.length > 200) return null;
  try {
    const b64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const parsed = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))) as any;
    const closeMs = finiteNumber(parsed?.c);
    const id = finiteNumber(parsed?.i);
    if (closeMs == null || id == null || !Number.isInteger(id) || id < 0) return null;
    return { closeMs, id };
  } catch {
    return null;
  }
}

export type HistoryPageSlice<T> = {
  page: T[];
  hasMore: boolean;
  nextCursor: string | null;
};

/**
 * Page newest-first rows (closeTime desc, id desc) by cursor inside a
 * snapshot (id <= snapshotMaxId). New windows recorded mid-export have
 * higher ids and can never duplicate/skip rows in an in-flight export.
 * Offset is honored only as a legacy first-page fallback when no cursor
 * is supplied; nextCursor is always returned for switching to cursors.
 */
export function pageHistoryRows<T extends { id: number; closeTime: string }>(
  rows: readonly T[],
  args: { limit: number; cursor?: string | null; snapshotMaxId: number; offset?: number },
): HistoryPageSlice<T> {
  const eligible = rows
    .filter((r) => r.id <= args.snapshotMaxId)
    .sort((a, b) => {
      const byClose = Date.parse(b.closeTime) - Date.parse(a.closeTime);
      return byClose !== 0 ? byClose : b.id - a.id;
    });
  let start = 0;
  const cursor = args.cursor ? decodeHistoryCursor(args.cursor) : null;
  if (args.cursor && !cursor) throw new Error("Invalid history cursor");
  if (cursor) {
    start = eligible.findIndex((r) => {
      const closeMs = Date.parse(r.closeTime);
      return closeMs < cursor.closeMs || (closeMs === cursor.closeMs && r.id < cursor.id);
    });
    if (start === -1) start = eligible.length;
  } else if (args.offset && args.offset > 0) {
    start = Math.min(args.offset, eligible.length);
  }
  const page = eligible.slice(start, start + Math.max(0, args.limit));
  const hasMore = start + page.length < eligible.length;
  const last = page[page.length - 1];
  return {
    page,
    hasMore,
    nextCursor: hasMore && last
      ? encodeHistoryCursor({ closeMs: Date.parse(last.closeTime), id: last.id })
      : null,
  };
}

// ---------- M16: CSV escaping + formula injection ----------

/**
 * One CSV cell: RFC-4180 quoting (comma/quote/newline/edge spaces) plus
 * spreadsheet formula-injection neutralization for string cells whose
 * first non-space character is one of = + - @ | % (prefixed with ').
 * Numbers stay numbers (a negative P&L is not a formula); non-finite
 * numbers export as empty, never "NaN"/"Infinity".
 */
export function csvCell(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "1" : "0";
  let text = String(value);
  const first = text.replace(/^[\s\t\r]+/, "").charAt(0);
  if (first && "=+-@|%".includes(first)) text = `'${text}`;
  if (/[",\n\r]/.test(text) || text !== text.trim()) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCsv(header: readonly string[], rows: readonly (readonly unknown[])[]): string {
  const lines = [header.map(csvCell).join(",")];
  for (const row of rows) lines.push(row.map(csvCell).join(","));
  return lines.join("\n") + "\n";
}
