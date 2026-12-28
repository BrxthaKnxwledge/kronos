import { api, type ApiResponse } from "./api";
import { buildCsv } from "../../server/src/robustness";
import { historyExportFilename } from "../../server/src/display-helpers";

export type HistoryPage = ApiResponse<typeof api, "getHistory">;
export type HistoryRow = HistoryPage["rows"][number];
export type HistoryMeta = Pick<
  HistoryPage,
  "total" | "filteredTotal" | "summary" | "filtered" | "timing" | "hasMore" | "nextCursor" | "snapshotMaxId"
>;

export type HistoryFilters = {
  status: "all" | "graded" | "pending" | "missed" | "void";
  result: "all" | "UP" | "DOWN";
  trade: "all" | "trade" | "none";
  flag: "all" | "quiet" | "late" | "over-grace";
  range: "all" | "24h" | "7d" | "30d";
  search: string;
};

export const DEFAULT_HISTORY_FILTERS: HistoryFilters = {
  status: "all", result: "all", trade: "all", flag: "all", range: "all", search: "",
};

export const HISTORY_PAGE_SIZE = 25;
const HISTORY_EXPORT_LIMIT = 100;

export const historyMetaOf = (page: HistoryPage): HistoryMeta => ({
  total: page.total, filteredTotal: page.filteredTotal, summary: page.summary, filtered: page.filtered,
  timing: page.timing, hasMore: page.hasMore, nextCursor: page.nextCursor,
  snapshotMaxId: page.snapshotMaxId,
});

/**
 * Fetch every row matching the filters, one page at a time.
 * M15: pages by cursor inside the first page's snapshot, so windows
 * recorded mid-export never duplicate or skip rows. onPage can stop the
 * loop by returning false (for stale Show all requests).
 */
export async function fetchAllHistoryRows(
  filters: HistoryFilters = DEFAULT_HISTORY_FILTERS,
  onPage?: (rows: HistoryRow[], page: HistoryPage) => boolean | void,
): Promise<HistoryRow[]> {
  const rows: HistoryRow[] = [];
  const seen = new Set<number>();
  let cursor: string | null = null;
  let snapshotMaxId: number | null = null;
  for (;;) {
    const page = await api.getHistory({
      ...filters, limit: HISTORY_EXPORT_LIMIT, offset: 0, cursor, snapshotMaxId,
    });
    snapshotMaxId = page.snapshotMaxId;
    for (const row of page.rows) {
      if (!seen.has(row.id)) { seen.add(row.id); rows.push(row); }
    }
    if (onPage?.(rows, page) === false) break;
    if (!page.hasMore || page.rows.length === 0 || !page.nextCursor) break;
    if (page.nextCursor === cursor) break; // defensive: never loop on a stuck cursor
    cursor = page.nextCursor;
  }
  return rows;
}

const HISTORY_CSV_HEADER = [
  "ticker", "open", "close", "window_status", "target", "direction", "prob_up", "prob",
  "uncapped_prob", "quiet", "ask", "edge", "flip_risk", "spot", "trade", "stake",
  "fill_status", "fill_ask_depth", "fill_planned_contracts", "contracts", "fee", "cost",
  "locked_at", "record_minute", "late", "fetch_ms", "lock_delay_ms", "grace_ms",
  "brain_version", "result", "expiration_value", "graded_at", "settlement_result_raw",
  "settlement_value", "settlement_status", "settlement_ts", "correct", "pnl",
  "inputs_ok", "inputs_checked", "inputs_after_lock", "latest_input_at",
] as const;

/** M16: RFC-4180 quoting + formula-injection neutralization via buildCsv. */
export function historyCsv(rows: HistoryRow[]): string {
  return buildCsv(HISTORY_CSV_HEADER, rows.map((r) => [
    r.ticker, r.openTime, r.closeTime, r.status, r.floorStrike, r.direction ?? "",
    r.probUp ?? "", r.probDir ?? "", r.uncappedProbDir ?? "", r.quiet ? 1 : 0,
    r.askDir ?? "", r.edge ?? "", r.flipRisk ?? "", r.spot ?? "", r.trade ? 1 : 0,
    r.stake, r.fillStatus ?? "", r.fillAskDepth ?? "", r.fillPlannedContracts ?? "",
    r.contracts ?? "", r.fee ?? "", r.cost ?? "", r.lockedAt ?? "", r.recordMinute ?? "",
    r.late ? 1 : 0, r.fetchMs ?? "", r.lockDelayMs ?? "", r.graceMs ?? "",
    r.brainVersion ?? "v1-29f", r.result ?? "", r.expirationValue ?? "", r.gradedAt ?? "",
    r.settlementResultRaw ?? "", r.settlementValue ?? "", r.settlementStatus ?? "",
    r.settlementTs ?? "", r.correct == null ? "" : r.correct ? 1 : 0, r.pnl ?? "",
    r.pointInTime ? (r.pointInTime.ok ? 1 : 0) : "", r.pointInTime?.checked ?? "",
    r.pointInTime?.afterLock.join(";") ?? "", r.pointInTime?.latestTimestamp ?? "",
  ]));
}

/** Download history rows as JSON or CSV. */
export function downloadHistoryRows(kind: "json" | "csv", rows: HistoryRow[]) {
  if (rows.length === 0) return;
  const blob = kind === "json"
    ? new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" })
    : new Blob([historyCsv(rows)], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = historyExportFilename(kind, rows);
  // Safari needs the anchor in the document for the download to start.
  document.body.appendChild(a);
  a.click();
  a.remove();
  // L9: revoking synchronously can cancel the download in Safari before it
  // reads the blob. Delay revocation well past the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
