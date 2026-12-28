// Browser-only public spot feed for static hosting (GitHub Pages).
// Pages cannot run Kronos's server actions, so this intentionally shows
// only public BTC spot prints. It never computes a Kronos call, probability,
// record, or paper trade; those remain canonical in the Space/server.
export type PublicSpot = { source: string; price: number; at: string };

const num = (v: unknown) => {
  const n = typeof v === "string" ? Number(v) : typeof v === "number" ? v : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function parseCoinbaseTicker(v: unknown): PublicSpot | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const price = num(o.price);
  return price == null ? null : { source: "Coinbase", price, at: typeof o.time === "string" ? o.time : new Date().toISOString() };
}

export function parseBitstampTicker(v: unknown): PublicSpot | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const price = num(o.last);
  const ts = num(o.timestamp);
  return price == null ? null : { source: "Bitstamp", price, at: ts ? new Date(ts * 1000).toISOString() : new Date().toISOString() };
}

export function medianSpot(rows: PublicSpot[]): number | null {
  if (!rows.length) return null;
  const xs = rows.map((r) => r.price).sort((a, b) => a - b);
  const m = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[m]! : (xs[m - 1]! + xs[m]!) / 2;
}

export async function fetchPublicSpot(): Promise<PublicSpot[]> {
  const jobs: Array<[string, (v: unknown) => PublicSpot | null]> = [
    ["https://api.exchange.coinbase.com/products/BTC-USD/ticker", parseCoinbaseTicker],
    ["https://www.bitstamp.net/api/v2/ticker/btcusd/", parseBitstampTicker],
  ];
  const settled = await Promise.allSettled(jobs.map(async ([url, parse]) => {
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    const row = parse(await res.json());
    if (!row) throw new Error(`${url} malformed`);
    return row;
  }));
  const rows = settled.flatMap((r) => r.status === "fulfilled" ? [r.value] : []);
  if (!rows.length) throw new Error("public spot feeds unavailable");
  return rows;
}
