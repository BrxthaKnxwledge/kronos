import {
  BRAIN_ERA, METHODOLOGY_A_ERA_LABEL, PRIOR_BRAIN_ERA, PRIOR_BRAIN_ERA_LABEL,
} from "./methodology-a";
import { GATE_VERSION } from "./paper";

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
  brainVersion?: string | null;
  gateVersion?: string | null;
};

export type RecordStratum = {
  label: string;
  /** All rows in the stratum, including missed/void (presence detection). */
  recorded: number;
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
    recorded: rows.length,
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

// ---------- Fixes 1 + 6 (owner-approved 2026-12-28): era and book strata,
// separate, never pooled ----------
// Era is read from each row's own recorded brain tag — never from dates
// alone and never from another surface's numbers. The standalone/GitHub
// record shows only its own rows: if no prior kronos29 rows exist in this
// database the prior stratum is present in the structure with recorded=0
// (labeled as such in the UI), and it fills in automatically if/when such
// rows are present. Space numbers are never imported into this record.
// Rows with any other tag (extreme-v2, untagged legacy) are their own
// labeled stratum — never folded into prior kronos29 or Methodology A.
export type EraKey = "methodologyA" | "priorKronos29" | "otherLegacy";

export function eraOfRow(row: { brainVersion?: string | null }): EraKey {
  if (row.brainVersion === BRAIN_ERA) return "methodologyA";
  if (row.brainVersion === PRIOR_BRAIN_ERA) return "priorKronos29";
  return "otherLegacy";
}

export type EraStratum = RecordStratum & { era: EraKey; present: boolean };
export type BookStratum = {
  label: string;
  present: boolean;
  trades: number; tradeWins: number; tradeLosses: number; pnl: number;
};

const ON_TIME_SUFFIX = " · on-time minute-5 calls only (record minute ≤ 6.5), graded on official settlement";

export function eraRecord(rows: RecordRow[]): Record<EraKey, EraStratum> {
  const onTime = rows.filter((r) => isOnTimeCall(r));
  const make = (era: EraKey, label: string): EraStratum => {
    const eraRows = onTime.filter((r) => eraOfRow(r) === era);
    // Presence counts every recorded row of the era (incl. late/missed),
    // while the record numbers stay on-time headline discipline.
    const recordedAll = rows.filter((r) => eraOfRow(r) === era).length;
    return { ...stratum(label, eraRows), recorded: recordedAll, era, present: recordedAll > 0 };
  };
  return {
    methodologyA: make("methodologyA", METHODOLOGY_A_ERA_LABEL + ON_TIME_SUFFIX),
    priorKronos29: make("priorKronos29", PRIOR_BRAIN_ERA_LABEL + ON_TIME_SUFFIX),
    otherLegacy: make("otherLegacy",
      "Other legacy tags (extreme-v2 / untagged) — separate stratum, never pooled into either era" + ON_TIME_SUFFIX),
  };
}

/**
 * Fix 6: integer book vs fractional legacy book, separate, never pooled.
 * Cohort is read from each row's recorded gate tag: the L2 gate
 * (mA-L2-integer-per-level-fees) is whole contracts with per-level fees;
 * every earlier gate (k2 / pre-k2 untagged) is the fractional-era sizing
 * and fees exactly as recorded. On-time graded trades only, matching the
 * headline book discipline.
 */
export function bookRecord(rows: RecordRow[]): { integer: BookStratum; fractionalLegacy: BookStratum } {
  const gradedTraded = rows.filter((r) => isOnTimeCall(r) && r.status === "graded"
    && (r.trade === 1 || r.trade === true));
  const make = (label: string, pick: (r: RecordRow) => boolean): BookStratum => {
    const book = gradedTraded.filter(pick);
    const isRight = (r: RecordRow) => r.correct === 1 || r.correct === true;
    const isWrong = (r: RecordRow) => r.correct === 0 || r.correct === false;
    return {
      label,
      present: book.length > 0,
      trades: book.length,
      tradeWins: book.filter(isRight).length,
      tradeLosses: book.filter(isWrong).length,
      pnl: Math.round(book.reduce((a, r) => a + (r.pnl ?? 0), 0) * 100) / 100,
    };
  };
  return {
    integer: make(
      `Integer book (L2 whole contracts, fees rounded up per book level, gate ${GATE_VERSION}) — separate, never pooled with the fractional legacy book`,
      (r) => r.gateVersion === GATE_VERSION),
    fractionalLegacy: make(
      "Fractional legacy book (pre-L2 fractional-era sizing/fees exactly as recorded) — separate, never pooled with the integer book",
      (r) => r.gateVersion !== GATE_VERSION),
  };
}
