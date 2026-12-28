import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { auditRow, proofSourceLabel, proofStateOf, rowGraceMs, rowOverGraceMs, type AuditRowSummary } from "../../server/src/audit";
import {
  DEFAULT_HISTORY_FILTERS, HISTORY_PAGE_SIZE, downloadHistoryRows, fetchAllHistoryRows, historyMetaOf,
  type HistoryFilters, type HistoryMeta, type HistoryRow,
} from "./history";
import { cents, etDateTime, etFull, etTime, fmtPnl, money, pct1 as pct, pts } from "./format";

type Row = HistoryRow;

/* L2: whole contracts for new rows; legacy fractional rows keep 2dp. */
const fmtContracts = (c: number | null | undefined) =>
  c == null ? "—" : Number.isInteger(c) ? String(c) : c.toFixed(2);
const fmtTiming = (ms: number | null | undefined) => ms == null ? "—" : `${(ms / 1000).toFixed(2)}s`;
const dirText = (d: string | null) => (d === "UP" ? "▲ UP" : d === "DOWN" ? "▼ DOWN" : "—");
const marketApiUrl = (ticker: string) =>
  `https://api.elections.kalshi.com/trade-api/v2/markets/${encodeURIComponent(ticker)}`;

const selectClass = "w-full min-h-12 rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-1.5 text-sm text-[var(--text)]";

function StatusBadge({ r }: { r: Row }) {
  if (r.status === "graded") {
    return (
      <span className="text-[10px] px-1.5 py-0.5 rounded border font-bold"
        style={{ borderColor: "var(--accent)", color: "var(--up)" }}>GRADED</span>
    );
  }
  if (r.status === "missed") {
    return (
      <span className="text-[10px] px-1.5 py-0.5 rounded border font-bold"
        style={{ borderColor: "var(--crimson)", color: "var(--down)" }}>⚠ MISSED</span>
    );
  }
  if (r.status === "void") {
    return (
      <span className="text-[10px] px-1.5 py-0.5 rounded border font-bold"
        style={{ borderColor: "var(--crimson)", color: "var(--down)" }}>VOID · NO SETTLEMENT</span>
    );
  }
  return (
    <span className="text-[10px] px-1.5 py-0.5 rounded border font-bold"
      style={{ borderColor: "var(--border)", color: "var(--dim)" }}>PENDING</span>
  );
}

function SettlementProof({ r }: { r: Row }) {
  if (r.status !== "graded") {
    return (
      <p className="text-xs text-[var(--dim)] mt-3 leading-snug">
        <span className="font-bold tracking-[0.14em]">SETTLEMENT PROOF · </span>
        {r.status === "missed"
          ? "No minute-5 call was locked, so this window has no call, trade, or settlement proof. It is excluded from the record."
          : r.status === "void"
            ? "The market was void or cancelled and has no settlement result. This row is excluded from the record and audit checks."
            : "Pending — Kalshi has not finalized this market yet. Proof and final P&L appear after settlement."}
      </p>
    );
  }
  const proofState = proofStateOf(r);
  const captured = proofState === "captured";
  const rawMapped = r.settlementResultRaw === "yes" ? "UP" : r.settlementResultRaw === "no" ? "DOWN" : null;
  const derivedResult = r.expirationValue != null ? (r.expirationValue >= r.floorStrike ? "UP" : "DOWN") : null;
  const ruleOk = derivedResult != null && derivedResult === r.result;
  return (
    <div className="mt-3 rounded border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <h4 className="text-[10px] tracking-[0.18em] text-[var(--dim)] font-bold">SETTLEMENT PROOF</h4>
        <span className="text-[10px] px-1.5 py-0.5 rounded border font-bold"
          style={captured
            ? { borderColor: "var(--accent)", color: "var(--up)" }
            : { borderColor: "var(--border)", color: "var(--dim)" }}>
          {captured ? "RAW KALSHI SNAPSHOT" : proofState === "partial" ? "PARTIAL PROOF · NOT A FULL SNAPSHOT" : "LEGACY ROW · STORED FIELDS"}
        </span>
      </div>
      <p className="text-xs text-[var(--dim)] mt-1 leading-snug">
        {proofState === "legacy"
          ? "This window was graded before raw Kalshi proof capture; proof is rebuilt from the stored result and expiration value."
          : proofSourceLabel(r)}
      </p>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 mt-2 text-xs">
        <div>
          <dt className="text-[10px] tracking-[0.14em] text-[var(--dim)]">KALSHI TICKER</dt>
          <dd className="font-semibold break-all">
            {r.ticker}{" "}
            <a href={marketApiUrl(r.ticker)} target="_blank" rel="noreferrer"
              className="font-semibold underline" style={{ color: "var(--accent)" }}>JSON ↗</a>
          </dd>
        </div>
        <div>
          <dt className="text-[10px] tracking-[0.14em] text-[var(--dim)]">OFFICIAL RESULT</dt>
          <dd className="font-semibold" style={{ color: r.result === "UP" ? "var(--up)" : "var(--down)" }}>
            {r.result ?? "—"}
            {r.settlementResultRaw != null
              ? ` · raw "${r.settlementResultRaw}"${rawMapped ? ` → ${rawMapped}` : ""}`
              : " · raw result not captured"}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] tracking-[0.14em] text-[var(--dim)]">EXPIRATION VALUE / FLOOR STRIKE</dt>
          <dd className="font-semibold">{money(r.expirationValue)} vs {money(r.floorStrike)}</dd>
        </div>
        <div>
          <dt className="text-[10px] tracking-[0.14em] text-[var(--dim)]">STRIKE CHECK</dt>
          <dd className="font-semibold" style={{ color: ruleOk ? "var(--up)" : "var(--down)" }}>
            {ruleOk ? "✓" : "✕"} {derivedResult != null && r.expirationValue != null
              ? `${money(r.expirationValue)} ${r.expirationValue >= r.floorStrike ? "≥" : "<"} ${money(r.floorStrike)} → ${derivedResult}${ruleOk ? " (tie = UP)" : `, but recorded ${r.result ?? "—"}`}`
              : r.settlementResultRaw != null ? "expiration value not captured — strike check unknown, raw result checked separately" : "expiration value not captured — strike check unknown (legacy row)"}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] tracking-[0.14em] text-[var(--dim)]">SETTLEMENT</dt>
          <dd className="font-semibold">
            {r.settlementStatus ?? "—"}{r.settlementTs ? ` · ${r.settlementTs}` : " · time not captured"}
            {r.settlementValue != null ? ` · payout $${r.settlementValue.toFixed(2)}` : ""}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] tracking-[0.14em] text-[var(--dim)]">GRADED AT</dt>
          <dd className="font-semibold">{r.gradedAt ? `${etFull(r.gradedAt)} ET` : "—"}</dd>
        </div>
      </dl>
      <p className="text-xs mt-2 border-t border-[var(--border)] pt-2 leading-snug">
        <span className="text-[var(--dim)]">RESULT / P&amp;L: </span>
        {r.result ?? "—"} · call {r.direction ?? "—"} · {r.correct ? "RIGHT" : "WRONG"}
        {r.trade
          ? ` · ${fmtContracts(r.contracts)} contracts, stake ${money(r.stake)} → ${fmtPnl(r.pnl)}`
          : " · no $5 trade → no P&L"}
      </p>
    </div>
  );
}

function RowChecks({ r, a }: { r: Row; a: AuditRowSummary }) {
  if (r.status === "void") {
    return (
      <div className="mt-3">
        <h4 className="text-[10px] tracking-[0.18em] text-[var(--dim)] font-bold">AUDIT CHECKS</h4>
        <p className="text-xs leading-snug mt-1 text-[var(--dim)]">— Void or cancelled market — excluded from the record and audit checks.</p>
      </div>
    );
  }
  const items: { label: string; state: "pass" | "fail" | "none"; note?: string }[] = [
    { label: "Card values = recorded row", state: a.cardMatchesRow == null ? "none" : a.cardMatchesRow ? "pass" : "fail", note: a.cardMatchesRow == null ? "No call card for a missed window" : undefined },
    r.trade
      ? { label: "Lock receipt = contracts × ask + fee, cost ≤ $5", state: a.lockOk ? "pass" : "fail" }
      : { label: "Lock receipt", state: a.lockOk === false ? "fail" : "none", note: a.lockOk === false ? undefined : r.status === "missed" ? "No lock" : "No $5 trade" },
    r.pointInTimeMalformed
      ? { label: "Point-in-time inputs", state: "fail", note: "Stored input receipt is malformed and cannot be verified" }
      : r.pointInTime
        ? { label: "Point-in-time inputs = timestamps not after lock", state: a.inputOk ? "pass" : "fail" }
        : { label: "Point-in-time inputs", state: "none", note: r.status === "missed" ? "No lock" : "Unknown — legacy row, no input receipt (not a pass)" },
    r.status === "graded"
      ? a.settlementOk == null
        ? { label: "Settlement math", state: "none", note: "Unknown in part — expiration value not captured, strike check cannot run (not a failure, not a pass)" }
        : { label: "Settlement math = official result and P&L formula", state: a.settlementOk ? "pass" : "fail" }
      : { label: "Settlement math", state: "none", note: r.status === "pending" ? "Runs when Kalshi finalizes" : "No lock, no settlement" },
  ];
  const color = (state: "pass" | "fail" | "none") =>
    state === "pass" ? "var(--up)" : state === "fail" ? "var(--down)" : "var(--dim)";
  return (
    <div className="mt-3">
      <h4 className="text-[10px] tracking-[0.18em] text-[var(--dim)] font-bold">AUDIT CHECKS</h4>
      <ul className="mt-1 space-y-1">
        {items.map((item) => (
          <li key={item.label} className="text-xs leading-snug flex items-start gap-2">
            <span aria-hidden className="font-bold shrink-0" style={{ color: color(item.state) }}>
              {item.state === "pass" ? "✓" : item.state === "fail" ? "✕" : "—"}
            </span>
            <span style={{ color: color(item.state) }}>
              {item.label}{item.note ? ` · ${item.note}` : ""}
            </span>
          </li>
        ))}
      </ul>
      {a.unknowns.length > 0 && (
        <ul className="mt-2 space-y-1" aria-label="Checks that could not be verified">
          {a.unknowns.map((message) => (
            <li key={message} className="text-xs leading-snug text-[var(--dim)]">? {message}</li>
          ))}
        </ul>
      )}
      {a.failures.length > 0 && (
        <ul className="mt-2 space-y-1" aria-label="Checks that failed">
          {a.failures.map((message) => (
            <li key={message} className="text-xs leading-snug" style={{ color: "var(--down)" }}>⚠ {message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const AuditRowCard = memo(function AuditRowCard({ r, expanded, onToggle }: { r: Row; expanded: boolean; onToggle: (ticker: string) => void }) {
  const a = useMemo(() => auditRow(r), [r]);
  const resultColor = r.result === "UP" ? "var(--up)" : r.result === "DOWN" ? "var(--down)" : "var(--dim)";
  const checkText = r.status === "void"
    ? "void — excluded from checks"
    : !a.cardApplicable
      ? "no call card — missed window"
      : a.status === "pass"
        ? a.cardMatchesRow ? "✓ CARD = ROW · CHECKS PASS" : "✓ CHECKS PASS"
        : a.status === "unknown"
          ? "? CHECKS UNKNOWN — legacy row, not counted as matched"
          : `⚠ ${a.mismatches} CHECK${a.mismatches === 1 ? "" : "S"} FAIL`;
  const checkColor = !a.cardApplicable || a.status === "unknown" ? "var(--dim)" : a.status === "pass" ? "var(--up)" : "var(--down)";
  const proofText = r.status === "void" ? "Proof: none (market void)"
    : r.status !== "graded" ? "Proof: pending settlement"
      : a.proofState === "captured" ? "Proof: raw Kalshi snapshot"
        : a.proofState === "partial" ? "Proof: partial — not a complete raw snapshot"
          : "Proof: legacy row from stored fields";
  const graceMs = rowGraceMs(r);
  const overGraceMs = rowOverGraceMs(r);

  return (
    <article className="border-b border-[var(--border)]" aria-label={`Audit window ${r.ticker}`}>
      <button type="button" onClick={() => onToggle(r.ticker)} aria-expanded={expanded} className="w-full text-left py-3 min-h-12">
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="text-xs text-[var(--accent)] shrink-0">{etDateTime(r.openTime)}</span>
          <span className="text-sm font-semibold">{etTime(r.openTime)}–{etTime(r.closeTime)} ET</span>
          <StatusBadge r={r} />
          {r.status === "graded" && (
            <span className="text-xs font-bold" style={{ color: resultColor }}>{r.correct ? "RIGHT" : "WRONG"} · {r.result}</span>
          )}
          {r.quiet && <span className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--crimson)] text-[var(--down)]">⧗ QUIET</span>}
          {r.late && <span className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--crimson)] text-[var(--down)]">⚠ LATE</span>}
          <span className="text-[10px] text-[var(--dim)] break-all">{r.ticker}</span>
          <span className="ml-auto text-[10px] font-bold" style={{ color: checkColor }}>{checkText}</span>
        </div>
        <p className="text-xs text-[var(--dim)] mt-0.5 leading-snug">
          {r.status === "missed" ? "No minute-5 lock — excluded from record" : r.status === "void" ? (
            <>
              call {dirText(r.direction)} {pct(r.probDir)} · ask {cents(r.askDir)} · edge {pts(r.edge)} · market void or cancelled — excluded from record
            </>
          ) : (
            <>
              call {dirText(r.direction)} {pct(r.probDir)} · complement (100−confidence) {pct(r.flipRisk)} · ask {cents(r.askDir)} · edge {pts(r.edge)}
              {" · "}{r.trade
                ? `${r.fillStatus === "PARTIAL" ? `✓ partial $${r.stake.toFixed(2)} paper` : "✓ $5 paper"} · ${fmtContracts(r.contracts)} contracts · fee ${money(r.fee)} · entry cost ${money(r.cost)}${r.fillStatus ? ` · fill ${r.fillStatus}` : ""} · ${fmtPnl(r.pnl)}`
                : r.fillStatus === "THIN" ? "✕ NO TRADE · thin book" : "✕ NO TRADE"}
            </>
          )}
        </p>
        {(r.fetchMs != null || r.lockDelayMs != null || r.graceMs != null) && (
          <p className="text-[11px] text-[var(--dim)] mt-0.5 leading-snug">
            TIMING · <span className="whitespace-nowrap">fetch {fmtTiming(r.fetchMs)}</span> ·{" "}
            <span className="whitespace-nowrap">lock delay {fmtTiming(r.lockDelayMs)} from minute 5</span> ·{" "}
            <span className="whitespace-nowrap">grace {fmtTiming(graceMs)}</span>
            {overGraceMs != null && (
              <> · <span className="whitespace-nowrap font-semibold"
                style={{ color: overGraceMs > 0 ? "var(--down)" : "var(--up)" }}>
                {overGraceMs > 0 ? `⚠ over grace by ${fmtTiming(overGraceMs)}` : "✓ within grace"}
              </span></>
            )}
          </p>
        )}
        <p className="text-[11px] text-[var(--dim)] mt-0.5">
          {r.status === "missed" ? "Proof: none (no lock)" : r.status === "void" ? "Proof: none (market void)" : proofText}
          {" · "}<span style={{ color: "var(--accent)" }}>{expanded ? "Hide proof & checks ▴" : "Show proof & checks ▾"}</span>
        </p>
      </button>
      {expanded && (
        <div className="pb-3">
          <SettlementProof r={r} />
          <RowChecks r={r} a={a} />
        </div>
      )}
    </article>
  );
});

/* H19: cap rendered rows; paging the DOM is separate from fetching. */
const RENDER_CAP_STEP = 200;

export function AuditPanel({ refreshSignal }: { refreshSignal?: string }) {
  const [filters, setFilters] = useState<HistoryFilters>(DEFAULT_HISTORY_FILTERS);
  const [rows, setRows] = useState<Row[]>([]);
  const [meta, setMeta] = useState<HistoryMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exporting, setExporting] = useState<"json" | "csv" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [renderCap, setRenderCap] = useState(RENDER_CAP_STEP);
  const [asOf, setAsOf] = useState<string | null>(null);
  const requestSeq = useRef(0);

  // M15: page by cursor inside the first page's snapshot — new windows
  // recorded while paging can never duplicate/skip rows (offset is gone).
  const loadPage = async (append: boolean) => {
    const seq = ++requestSeq.current;
    if (append) setLoadingMore(true);
    else { setLoading(true); setRows([]); setMeta(null); }
    setError(null);
    try {
      const res = await api.getHistory({
        ...filters, limit: HISTORY_PAGE_SIZE, offset: 0,
        cursor: append ? meta?.nextCursor ?? null : null,
        snapshotMaxId: append ? meta?.snapshotMaxId ?? null : null,
      });
      if (seq !== requestSeq.current) return;
      setMeta(historyMetaOf(res));
      setAsOf(new Date().toISOString());
      setRows((prev) => {
        if (!append) return res.rows;
        const seen = new Set(prev.map((r) => r.id));
        return [...prev, ...res.rows.filter((r) => !seen.has(r.id))];
      });
    } catch (e) {
      if (seq === requestSeq.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (seq === requestSeq.current) { setLoading(false); setLoadingMore(false); }
    }
  };

  useEffect(() => {
    setExpanded(null);
    setRenderCap(RENDER_CAP_STEP);
    void loadPage(false);
    // Filters are the request inputs; reload the first page when any changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.status, filters.result, filters.trade, filters.flag, filters.range, filters.search]);

  const loadMore = () => {
    if (loading || loadingMore) return;
    void loadPage(true);
  };

  const loadAll = async () => {
    if (loading || loadingMore || !meta) return;
    const seq = ++requestSeq.current;
    setLoadingMore(true);
    setError(null);
    try {
      /* H19: accumulate pages locally; one setRows at the end instead of
         re-rendering the full list after every 100-row page. */
      let lastMeta: HistoryMeta | null = null;
      const allRows = await fetchAllHistoryRows(filters, (_rows, page) => {
        if (seq !== requestSeq.current) return false;
        lastMeta = historyMetaOf(page);
      });
      if (seq !== requestSeq.current) return;
      setRows(allRows);
      if (lastMeta) setMeta(lastMeta);
      setAsOf(new Date().toISOString());
    } catch (e) {
      if (seq === requestSeq.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (seq === requestSeq.current) setLoadingMore(false);
    }
  };

  /* H20: when the app poll sees a new/graded window, refresh the loaded
     rows in place (same count, filters and expansion preserved). */
  const rowsRef = useRef<Row[]>([]);
  useEffect(() => { rowsRef.current = rows; }, [rows]);
  const firstSignal = useRef(true);
  useEffect(() => {
    if (firstSignal.current) { firstSignal.current = false; return; }
    const count = Math.max(rowsRef.current.length, HISTORY_PAGE_SIZE);
    const seq = ++requestSeq.current;
    void (async () => {
      try {
        const collected: Row[] = [];
        const seen = new Set<number>();
        let lastMeta: HistoryMeta | null = null;
        let cursor: string | null = null;
        let snapshotMaxId: number | null = null;
        while (collected.length < count) {
          const res = await api.getHistory({
            ...filters, limit: Math.min(100, count - collected.length), offset: 0,
            cursor, snapshotMaxId,
          });
          if (seq !== requestSeq.current) return;
          snapshotMaxId = res.snapshotMaxId;
          for (const row of res.rows) {
            if (!seen.has(row.id)) { seen.add(row.id); collected.push(row); }
          }
          lastMeta = historyMetaOf(res);
          if (!res.hasMore || res.rows.length === 0 || !res.nextCursor) break;
          cursor = res.nextCursor;
        }
        if (seq !== requestSeq.current) return;
        setRows(collected);
        if (lastMeta) setMeta(lastMeta);
        setAsOf(new Date().toISOString());
      } catch { /* keep loaded rows; as-of label shows their age */ }
    })();
    // filters identity changes are handled by the filter effect above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshSignal]);

  const toggleRow = useCallback((ticker: string) => {
    setExpanded((cur) => (cur === ticker ? null : ticker));
  }, []);

  const exportFiltered = async (kind: "json" | "csv") => {
    if (exporting) return;
    setExporting(kind);
    setError(null);
    try {
      downloadHistoryRows(kind, await fetchAllHistoryRows(filters));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setExporting(null);
    }
  };

  const activeFilters = filters.status !== "all" || filters.result !== "all" || filters.trade !== "all"
    || filters.flag !== "all" || filters.range !== "all" || filters.search.trim() !== "";
  const set = <K extends keyof HistoryFilters,>(key: K, value: HistoryFilters[K]) => setFilters((prev) => ({ ...prev, [key]: value }));
  const a = meta?.summary ?? null;
  const t = meta?.timing ?? null;
  const f = meta?.filtered ?? null;
  const allMatch = a ? a.allMatch : true;
  const hasUnknown = !!a && a.unknown > 0 && a.mismatches === 0;
  // Server-reported hasMore inside the snapshot, not inferred from counts.
  const hasMore = !loading && !!meta && meta.hasMore;

  return (
    <section id="kronos-audit" aria-label="Full history and audit" className="panel p-4 mt-3" style={{ scrollMarginTop: 16 }}>
      <div className="flex items-baseline justify-between gap-2 pb-2 mb-1 border-b border-[var(--border)] flex-wrap">
        <h2 className="panel-title">▤ FULL HISTORY · AUDIT</h2>
        <span className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-[var(--dim)]">
            {meta ? `${meta.filteredTotal} of ${meta.total} windows${activeFilters ? " (filtered)" : ""}${asOf ? ` · as of ${etFull(asOf)} ET` : ""}` : error ? "History unavailable" : "Loading history…"}
          </span>
          <button type="button" aria-label="Refresh history" onClick={() => void loadPage(false)}
            disabled={loading || loadingMore}
            className="px-2 py-1 min-h-12 rounded border border-[var(--border)] text-xs font-semibold disabled:opacity-50">
            ⟳ Refresh
          </button>
        </span>
      </div>

      <div role="status" aria-label="Card to recorded row audit check"
        className="rounded border px-3 py-2.5 mt-2"
        style={{
          borderColor: allMatch ? "var(--accent)" : hasUnknown ? "var(--border)" : "var(--crimson)",
          background: "var(--surface)",
          boxShadow: allMatch || hasUnknown ? undefined : "0 0 16px rgba(193,39,45,.35)",
        }}>
        <div className="flex items-baseline justify-between gap-2 flex-wrap">
          <span className="text-[11px] font-bold tracking-[0.16em]" style={{ color: allMatch ? "var(--up)" : hasUnknown ? "var(--dim)" : "var(--down)" }}>
            {hasUnknown ? "? CARD ↔ ROW CHECK · ALL ROWS" : "✓ CARD ↔ ROW CHECK · ALL ROWS"}
          </span>
          <strong className="text-sm" style={{ color: allMatch ? "var(--up)" : hasUnknown ? "var(--dim)" : "var(--down)" }}>
            {!a
              ? (error ? "HISTORY UNAVAILABLE" : "LOADING HISTORY…")
              : a.checked === 0
                ? "NO RECORDED ROWS YET"
                : a.allMatch
                  ? `ALL MATCH · ${a.matched}/${a.checked} RECORDED ROWS`
                  : a.mismatches === 0
                    ? `? ${a.matched}/${a.checked} FULLY MATCHED · ${a.unknown} UNKNOWN (legacy, not counted as matched)`
                    : `⚠ ${a.mismatches} MISMATCH${a.mismatches === 1 ? "" : "ES"}${a.unknown ? ` · ${a.unknown} UNKNOWN` : ""}`}
          </strong>
        </div>
        {a ? (
          <>
            {activeFilters && (
              <p className="text-xs mt-1 leading-snug" style={{ color: "var(--accent)" }}>
                Scope: all rows. This check covers all {a.total} recorded rows, not only the {meta?.filteredTotal ?? 0} matching windows.
              </p>
            )}
            <p className="text-xs text-[var(--dim)] mt-1 leading-snug">
              After a window locks, the call card reads its recorded row. This check compares card values, lock receipt,
              point-in-time inputs, and settlement math to the stored row. Mismatches: card <strong style={{ color: a.cardMismatches ? "var(--down)" : "var(--up)" }}>{a.cardMismatches}</strong>
              {" "}· lock receipt <strong style={{ color: a.lockMismatches ? "var(--down)" : "var(--up)" }}>{a.lockMismatches}</strong>
              {" "}· inputs <strong style={{ color: a.inputMismatches ? "var(--down)" : "var(--up)" }}>{a.inputMismatches}</strong>
              {" "}· settlement <strong style={{ color: a.settlementMismatches ? "var(--down)" : "var(--up)" }}>{a.settlementMismatches}</strong>.
            </p>
            <p className="text-xs text-[var(--dim)] mt-1 leading-snug">
              History: {a.total} windows · {a.graded} graded · {a.pending} pending · {a.missed} missed · {a.void} void.
              Unknown (no failure, but a check could not be verified — legacy rows without an input receipt or expiration value):
              {" "}<strong style={{ color: "var(--dim)" }}>{a.unknown}</strong> — never counted as matched.
              Proof: <strong style={{ color: "var(--accent)" }}>{a.proofCaptured}</strong> complete raw Kalshi snapshots ·
              {" "}<strong style={{ color: a.proofPartial ? "var(--accent)" : "var(--dim)" }}>{a.proofPartial}</strong> partial proof ·
              {" "}<strong style={{ color: a.proofLegacy ? "var(--accent)" : "var(--dim)" }}>{a.proofLegacy}</strong> legacy rows from stored fields.
            </p>
            {t && (
              <div className="mt-2 pt-2 border-t border-[var(--border)]" role="group" aria-label="Timing summary">
                <div className="flex items-baseline justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-bold tracking-[0.16em] text-[var(--dim)]">⏱ TIMING SUMMARY{activeFilters ? " · FILTERED" : ""}</span>
                  <strong className="text-sm" style={{ color: t.overGrace > 0 ? "var(--down)" : "var(--up)" }}>
                    {t.overGrace > 0 ? `⚠ ${t.overGrace} OVER GRACE` : "✓ 0 OVER GRACE"}
                  </strong>
                </div>
                <p className="text-xs text-[var(--dim)] mt-1 leading-snug">
                  {t.timed} timed rows · {t.withinGrace} within grace · {t.overGrace} over grace.
                  Fetch avg {fmtTiming(t.fetchAvgMs)} · max {fmtTiming(t.fetchMaxMs)}.
                  Lock delay avg {fmtTiming(t.lockDelayAvgMs)} · max {fmtTiming(t.lockDelayMaxMs)}.
                  {t.maxOverGraceMs != null && <> Largest excess {fmtTiming(t.maxOverGraceMs)}.</>}
                  {t.timed === 0 && (activeFilters ? " No timed rows match these filters." : " New locks store fetch time, lock delay, and grace.")}
                </p>
              </div>
            )}
            {a.failed.length > 0 && (
              <ul className="mt-2 space-y-1" aria-label="Audit mismatches, all rows">
                {a.failed.map((failure, i) => (
                  <li key={`${failure.ticker}-${failure.group}-${i}`} className="text-xs leading-snug" style={{ color: "var(--down)" }}>
                    ⚠ {failure.ticker} · {failure.message}
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="text-xs text-[var(--dim)] mt-1 leading-snug">
            {error ? `History could not load: ${error}` : "Loading the audit summary and first page of windows…"}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 mt-3" role="group" aria-label="History filters">
        <label className="block text-[10px] tracking-[0.14em] text-[var(--dim)]">
          STATUS
          <select aria-label="Filter by status" className={selectClass} value={filters.status}
            onChange={(e) => set("status", e.target.value as HistoryFilters["status"])}>
            <option value="all">All</option>
            <option value="graded">Graded</option>
            <option value="pending">Pending</option>
            <option value="missed">Missed</option>
            <option value="void">Void</option>
          </select>
        </label>
        <label className="block text-[10px] tracking-[0.14em] text-[var(--dim)]">
          RESULT
          <select aria-label="Filter by result" className={selectClass} value={filters.result}
            onChange={(e) => set("result", e.target.value as HistoryFilters["result"])}>
            <option value="all">All</option>
            <option value="UP">UP</option>
            <option value="DOWN">DOWN</option>
          </select>
        </label>
        <label className="block text-[10px] tracking-[0.14em] text-[var(--dim)]">
          PAPER
          <select aria-label="Filter by paper trade" className={selectClass} value={filters.trade}
            onChange={(e) => set("trade", e.target.value as HistoryFilters["trade"])}>
            <option value="all">All</option>
            <option value="trade">$5 paper trade</option>
            <option value="none">No trade</option>
          </select>
        </label>
        <label className="block text-[10px] tracking-[0.14em] text-[var(--dim)]">
          FLAG
          <select aria-label="Filter by flag" className={selectClass} value={filters.flag}
            onChange={(e) => set("flag", e.target.value as HistoryFilters["flag"])}>
            <option value="all">All</option>
            <option value="quiet">Quiet Zone</option>
            <option value="late">Late lock</option>
            <option value="over-grace">Over grace</option>
          </select>
        </label>
        <label className="block text-[10px] tracking-[0.14em] text-[var(--dim)]">
          RANGE
          <select aria-label="Filter by date range" className={selectClass} value={filters.range}
            onChange={(e) => set("range", e.target.value as HistoryFilters["range"])}>
            <option value="all">All time</option>
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </select>
        </label>
        <label className="block text-[10px] tracking-[0.14em] text-[var(--dim)]">
          TICKER
          <input type="search" aria-label="Search by ticker" placeholder="KXBTC15M…" value={filters.search}
            onChange={(e) => set("search", e.target.value)}
            className={`${selectClass} placeholder:text-[var(--dim)]`} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-2">
        {activeFilters && (
          <button type="button" onClick={() => setFilters(DEFAULT_HISTORY_FILTERS)}
            className="px-3 py-2 min-h-12 rounded border border-[var(--border)] text-xs font-semibold">
            Clear filters
          </button>
        )}
        <span className="text-xs text-[var(--dim)]">
          {f && !loading
            ? (
              <>
                Filtered record: {f.right}R–{f.wrong}W · $5 book {f.pnl >= 0 ? "+" : "−"}${Math.abs(f.pnl).toFixed(2)} on {f.trades} trades ·{" "}
                <strong style={{ color: f.overGrace > 0 ? "var(--down)" : "var(--dim)" }}>{f.overGrace} over grace</strong>
              </>
            )
            : !loading && error ? "Filtered record unavailable" : "Loading filtered record…"}
        </span>
        {meta && meta.filteredTotal > 0 && !loading && (
          <span className="ml-auto flex gap-2 flex-wrap">
            <button type="button" disabled={exporting !== null} onClick={() => void exportFiltered("json")}
              className="px-3 py-2 min-h-12 rounded border border-[var(--border)] text-xs font-semibold disabled:opacity-50">
              {exporting === "json" ? "Exporting…" : "Export filtered JSON"}</button>
            <button type="button" disabled={exporting !== null} onClick={() => void exportFiltered("csv")}
              className="px-3 py-2 min-h-12 rounded border border-[var(--border)] text-xs font-semibold disabled:opacity-50">
              {exporting === "csv" ? "Exporting…" : "Export filtered CSV"}</button>
          </span>
        )}
      </div>

      <div className="mt-3">
        {loading && rows.length === 0 ? (
          <p className="text-sm text-[var(--dim)] py-4">Loading history…</p>
        ) : error && rows.length === 0 ? (
          <p className="text-sm py-4" style={{ color: "var(--down)" }}>
            Could not load history: {error}{" "}
            <button type="button" onClick={() => void loadPage(false)}
              className="px-3 py-2 min-h-12 rounded border border-[var(--border)] text-xs font-semibold">Retry</button>
          </p>
        ) : meta && meta.total === 0 ? (
          <p className="text-sm text-[var(--dim)] py-4">No windows recorded yet. History starts with the first minute-5 call — nothing backfilled, nothing invented.</p>
        ) : meta && meta.filteredTotal === 0 ? (
          <p className="text-sm text-[var(--dim)] py-4">No windows match these filters. Clear or change a filter to see history.</p>
        ) : (
          <>
            {rows.slice(0, renderCap).map((r) => (
              <AuditRowCard key={r.id} r={r} expanded={expanded === r.ticker} onToggle={toggleRow} />
            ))}
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <span className="text-xs text-[var(--dim)]">
                Showing {Math.min(renderCap, rows.length)} rendered of {rows.length} loaded · {meta?.filteredTotal ?? 0} matching windows · full history {meta?.total ?? 0} rows
              </span>
              {error && rows.length > 0 && (
                <span className="text-xs" style={{ color: "var(--down)" }}>Last request failed; showing loaded rows.</span>
              )}
              {rows.length > renderCap && (
                <button type="button" onClick={() => setRenderCap((c) => c + RENDER_CAP_STEP)}
                  className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold">
                  Render {Math.min(RENDER_CAP_STEP, rows.length - renderCap)} more loaded rows
                </button>
              )}
              {hasMore && (
                <>
                  <button type="button" disabled={loadingMore} onClick={loadMore}
                    className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold disabled:opacity-50">
                    {loadingMore ? "Loading…" : "Show 25 more"}
                  </button>
                  <button type="button" disabled={loadingMore} onClick={() => void loadAll()}
                    className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold disabled:opacity-50">
                    Show all {meta?.filteredTotal ?? 0}
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
