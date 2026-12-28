// Pure display helpers shared by client and tests (same pattern as
// audit.ts: client imports pure functions from server/src; no server
// runtime is pulled into the client bundle).
//
// Chart domain rules (L8).
//
// - X domain is exactly the window: open → close. Pre-window closes are
//   not plotted (they compressed the window and hid where it started).
// - Y domain includes an overlay's values only when that overlay is on:
//   target alone adds the target line, Quiet alone adds target ± band;
//   neither drags the other's values into the scale.

export type ChartPoint = { t: string; close: number };
export type ChartOverlays = { target: boolean; quiet: boolean; lens: boolean; cone: boolean };

export type ChartDomain = {
  t0: number;
  t1: number;
  lo: number;
  hi: number;
  /** Points inside the window, in input order — the plotted series. */
  plotted: ChartPoint[];
  /** Points outside the window (before open / after close), not plotted. */
  excluded: number;
};

export function chartDomain(input: {
  points: ChartPoint[];
  openTime: string;
  closeTime: string;
  target: number;
  quietUsd: number;
  show: ChartOverlays;
  lensAvg: number | null;
  cone: { p10: number; p90: number } | null;
  spot: number | null;
}): ChartDomain | null {
  const t0 = new Date(input.openTime).getTime();
  const t1 = new Date(input.closeTime).getTime();
  if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 <= t0) return null;
  const plotted = input.points.filter((p) => {
    const t = new Date(p.t).getTime();
    return Number.isFinite(t) && t >= t0 && t <= t1 && Number.isFinite(p.close);
  });
  const ys = plotted.map((p) => p.close);
  if (input.show.target) ys.push(input.target);
  if (input.show.quiet) ys.push(input.target - input.quietUsd, input.target + input.quietUsd);
  if (input.show.lens && input.lensAvg != null && Number.isFinite(input.lensAvg)) ys.push(input.lensAvg);
  if (input.show.cone && input.cone) ys.push(input.cone.p10, input.cone.p90);
  if (input.spot != null && Number.isFinite(input.spot)) ys.push(input.spot);
  if (ys.length === 0) return null;
  let lo = Math.min(...ys);
  let hi = Math.max(...ys);
  const pad = Math.max((hi - lo) * 0.12, 5);
  lo -= pad;
  hi += pad;
  return { t0, t1, lo, hi, plotted, excluded: input.points.length - plotted.length };
}

/**
 * Dated history-export filename with the exported window range (L9), so
 * repeated exports never silently overwrite each other:
 * kronos-ledger-2026-12-28_2026-12-27-to-2026-12-28.json
 * (export date, then earliest-to-latest window open date, UTC).
 */
export function historyExportFilename(
  kind: "json" | "csv",
  rows: Array<{ openTime: string }>,
  now: Date = new Date(),
): string {
  const day = (iso: string) => iso.slice(0, 10);
  const exportDay = now.toISOString().slice(0, 10);
  const opens = rows.map((r) => r.openTime).filter(Boolean).sort();
  const range = opens.length
    ? `_${day(opens[0]!)}-to-${day(opens[opens.length - 1]!)}`
    : "";
  return `kronos-ledger-${exportDay}${range}.${kind}`;
}
