import { useQuery } from "@tanstack/react-query";
import { fetchPublicSpot, medianSpot } from "../../server/src/public-feed";
import { money } from "./format";

/** Shown only when the Kronos server action endpoint is unreachable
 * (for example GitHub Pages, which serves static files only). */
export function PublicFeed({ onRetry }: { onRetry: () => void }) {
  const q = useQuery({ queryKey: ["kronos-public-spot"], queryFn: fetchPublicSpot, refetchInterval: 5_000 });
  const rows = q.data ?? [];
  const median = medianSpot(rows);
  const newest = rows.length ? Math.max(...rows.map((r) => new Date(r.at).getTime())) : null;
  const ageSec = newest == null ? null : Math.max(0, Math.round((Date.now() - newest) / 1000));
  return (
    <section aria-label="Live public BTC feed" className="panel p-4 mt-2 text-center">
      <p role="note" className="rounded border border-[var(--accent)] px-3 py-2 text-sm font-bold leading-snug">
        Preview feed only — live Kronos call in Space
        <span className="block text-xs font-normal text-[var(--dim)] mt-0.5">
          The live Kronos call and canonical record are in the Kronos Space (canonical). This page is a static preview with spot context only.
        </span>
      </p>
      <p className="text-[10px] tracking-[0.22em] text-[var(--accent)] font-bold mt-3">LIVE PUBLIC FEED · STATIC PREVIEW</p>
      <p className="text-4xl font-black mt-2">{money(median)}</p>
      <p className="text-sm text-[var(--dim)] mt-1">
        BTC spot median{ageSec == null ? "" : ` · newest print ${ageSec}s old`} · refreshes every 5s
      </p>
      <div className="grid grid-cols-2 gap-2 mt-3 text-sm">
        {rows.map((r) => (
          <div key={r.source} className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-2">
            <div className="text-[10px] tracking-[0.18em] text-[var(--dim)]">{r.source.toUpperCase()}</div>
            <div className="font-semibold">{money(r.price)}</div>
          </div>
        ))}
      </div>
      {q.isPending && <p className="text-sm text-[var(--dim)] mt-3">Reading Coinbase + Bitstamp…</p>}
      {q.isError && <p className="text-sm mt-3" style={{ color: "var(--down)" }}>Public spot feeds unavailable right now — nothing invented.</p>}
      <p className="text-sm text-[var(--dim)] leading-snug mt-3">
        GitHub Pages serves static files only, so it cannot run Kronos's server brain, minute-5 lock,
        record, or grading. This feed is spot context only — no Kronos call or probability is shown here.
        The live Kronos call and canonical record remain in the Space.
      </p>
      <button type="button" className="mt-3 px-5 py-2 min-h-12 rounded border border-[var(--accent)] text-[var(--accent)] font-bold"
        onClick={() => { void q.refetch(); onRetry(); }}>
        ⟳ Retry Kronos server
      </button>
    </section>
  );
}
