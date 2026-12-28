// Headline-record strata (audit C2). The headline record/Brier is on-time
// minute-5 calls only (recordMinute/enteredMinute <= 6.5, or the stored
// late flag when no minute was recorded). Late calls are preserved in
// history and reported as a separate labeled stratum — never deleted,
// never counted at full weight in the headline. A minute-14 call is far
// easier than a minute-5 call; mixing them silently inflates the record.
export const ON_TIME_MAX_MINUTE = 6.5;

export function isOnTimeCall(row: {
  recordMinute?: number | null;
  enteredMinute?: number | null;
  loggedMinute?: number | null;
  late?: number | boolean | null;
}): boolean {
  const minute = row.recordMinute ?? row.enteredMinute ?? row.loggedMinute ?? null;
  if (minute != null && Number.isFinite(minute)) return minute <= ON_TIME_MAX_MINUTE;
  return !(row.late === 1 || row.late === true);
}

export type RecordRow = {
  status: string;
  correct: number | boolean | null;
  trade: number | boolean;
  pnl: number | null;
  probUp: number | null;
  result: string | null;
  recordMinute?: number | null;
  late?: number | boolean | null;
};

export type RecordStratum = {
  label: string;
  right: number; wrong: number; pending: number; void: number;
  trades: number; tradeWins: number; tradeLosses: number;
  pnl: number; brier: number | null; brierN: number;
};

function stratum(label: string, rows: RecordRow[]): RecordStratum {
  const graded = rows.filter((r) => r.status === "graded");
  const isRight = (r: RecordRow) => r.correct === 1 || r.correct === true;
  const isWrong = (r: RecordRow) => r.correct === 0 || r.correct === false;
  const traded = graded.filter((r) => r.trade === 1 || r.trade === true);
  const brierRows = graded.filter((r) => r.probUp != null && (r.result === "UP" || r.result === "DOWN"));
  const brier = brierRows.length
    ? brierRows.reduce((a, r) => a + ((r.probUp ?? 50) / 100 - (r.result === "UP" ? 1 : 0)) ** 2, 0) / brierRows.length
    : null;
  return {
    label,
    right: graded.filter(isRight).length,
    wrong: graded.filter(isWrong).length,
    pending: rows.filter((r) => r.status === "pending").length,
    void: rows.filter((r) => r.status === "void").length,
    trades: traded.length,
    tradeWins: traded.filter(isRight).length,
    tradeLosses: traded.filter(isWrong).length,
    pnl: Math.round(graded.reduce((a, r) => a + (r.pnl ?? 0), 0) * 100) / 100,
    brier: brier != null ? Math.round(brier * 1000) / 1000 : null,
    brierN: brierRows.length,
  };
}

export function headlineRecord(rows: RecordRow[]): { onTime: RecordStratum; late: RecordStratum } {
  return {
    onTime: stratum("On-time minute-5 calls only (record minute ≤ 6.5) — headline record",
      rows.filter((r) => isOnTimeCall(r))),
    late: stratum("Late calls (record minute > 6.5) — separate stratum, excluded from headline",
      rows.filter((r) => !isOnTimeCall(r))),
  };
}
