import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  LOCKED_PRINT_PROXY_LABEL, M10_REVIEW_AT_N, QUIET_COUNTER_MISSED_FLIP_LABEL,
  buildM10ReviewPacket, plainWaitReason, shadowWouldCall, type M10ReviewRow,
} from "../src/methodology-a";
import { bookRecord, eraOfRow, eraRecord, type RecordRow } from "../src/record";
import { GATE_VERSION } from "../src/paper";
import { loadConfig, MAX_LOCK_INTERVAL_MS } from "../src/standalone";

// Owner-approved fixes 1-7 (2026-12-28). Brain/Quiet cap 58 unchanged,
// shadows weight 0, history preserved, paper only.

const row = (over: Partial<RecordRow>): RecordRow => ({
  status: "graded", correct: 1, trade: 0, pnl: null, probUp: 60,
  result: "UP", recordMinute: 5, late: 0,
  brainVersion: "kronos29-mA-2026-12-28", gateVersion: GATE_VERSION, ...over,
});

describe("fix 1: both eras labeled, separate, never pooled", () => {
  test("era read from each row's own brain tag", () => {
    expect(eraOfRow({ brainVersion: "kronos29-mA-2026-12-28" })).toBe("methodologyA");
    expect(eraOfRow({ brainVersion: "kronos29" })).toBe("priorKronos29");
    expect(eraOfRow({ brainVersion: "extreme-v2" })).toBe("otherLegacy");
    expect(eraOfRow({ brainVersion: null })).toBe("otherLegacy");
  });

  test("prior cohort absent: structure still present with recorded=0", () => {
    const eras = eraRecord([row({}), row({ correct: 0, result: "DOWN" })]);
    expect(eras.methodologyA.right).toBe(1);
    expect(eras.methodologyA.wrong).toBe(1);
    expect(eras.methodologyA.present).toBe(true);
    expect(eras.priorKronos29.present).toBe(false);
    expect(eras.priorKronos29.recorded).toBe(0);
    expect(eras.priorKronos29.label).toContain("never pooled");
    expect(eras.methodologyA.label).toContain("never pooled");
  });

  test("prior cohort present: counted separately, late excluded from headline numbers", () => {
    const eras = eraRecord([
      row({}),
      row({ brainVersion: "kronos29", correct: 1 }),
      row({ brainVersion: "kronos29", correct: 0, result: "DOWN" }),
      row({ brainVersion: "kronos29", correct: 1, recordMinute: 14, late: 1 }),
      row({ brainVersion: "extreme-v2", correct: 1 }),
    ]);
    expect(eras.methodologyA.right).toBe(1);
    expect(eras.priorKronos29.right).toBe(1);
    expect(eras.priorKronos29.wrong).toBe(1);
    expect(eras.priorKronos29.recorded).toBe(3); // late row still proves presence
    expect(eras.otherLegacy.right).toBe(1);
  });

  test("era lines behind More; Call headline pooling disclosed, no pooled ALL-TIME", () => {
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("Methodology A era (new, from 2026-12-28)");
    expect(app).toContain("Prior kronos29 (separate, never pooled)");
    expect(app).toContain("no prior kronos29 rows in this standalone record");
    expect(app).not.toContain("ALL-TIME ");
    // Simplify: one headline on Call, pooling stated in its own label;
    // the separate era lines render only inside the More tab.
    expect(app).toContain("One headline, all eras pooled");
    expect(app.indexOf('tab === "more"')).toBeLessThan(app.indexOf("<EraRecordLines"));
    expect(app.split("<EraRecordLines").length - 1).toBe(1);
  });
});

describe("fix 6: integer book vs fractional legacy, separate, never pooled", () => {
  test("book cohort read from recorded gate tag", () => {
    const books = bookRecord([
      row({ trade: 1, correct: 1, pnl: 4.2 }),
      row({ trade: 1, correct: 0, result: "DOWN", pnl: -4.8 }),
      row({ trade: 1, correct: 1, pnl: 3.1, gateVersion: "k2-net-edge-vwap-coverage-2026-12-28", brainVersion: "kronos29" }),
      row({ trade: 1, correct: 0, result: "DOWN", pnl: -5, gateVersion: null, brainVersion: "kronos29" }),
      row({ trade: 1, correct: 1, pnl: 99, recordMinute: 14, late: 1 }), // late excluded
    ]);
    expect(books.integer.trades).toBe(2);
    expect(books.integer.pnl).toBeCloseTo(-0.6, 6);
    expect(books.integer.label).toContain("never pooled");
    expect(books.fractionalLegacy.trades).toBe(2);
    expect(books.fractionalLegacy.pnl).toBeCloseTo(-1.9, 6);
    expect(books.fractionalLegacy.label).toContain("Fractional legacy book");
  });
});

describe("fix 2: WAIT reason plain + shadow would-call weight 0", () => {
  const base = {
    quietActive: true, hmmUnderflow: false, nearTarget: true,
    chop: true, lowVol: true, lowEdge: false, coverageOk: true, cap: 58,
  };
  test("plain words first, cap + no-trade stated", () => {
    const r = plainWaitReason(base)!;
    expect(r).toContain("WAIT — BTC is sitting right at the target");
    expect(r).toContain("chopping sideways");
    expect(r).toContain("capped at 58.0");
    expect(r).toContain("no paper trade");
  });
  test("underflow and coverage variants are plain too", () => {
    expect(plainWaitReason({ ...base, hmmUnderflow: true })).toContain("sudden price jump");
    expect(plainWaitReason({ ...base, quietActive: false, coverageOk: false }))
      .toContain("isn't complete or fresh enough");
    expect(plainWaitReason({ ...base, quietActive: false })).toBeNull();
  });
  test("shadow would-call is labeled weight 0 and cannot move the book", () => {
    const w = shadowWouldCall("UP", 63.24);
    expect(w.weight).toBe(0);
    expect(w.probDir).toBe(63.2);
    expect(w.label).toContain("Shadow would-call (weight 0)");
    expect(w.label).toContain("does not move the call, the $5 book, or the record");
  });
});

describe("fix 3: M10 sign shadow fast-track review at n=100, no auto-promote", () => {
  const m10 = (n: number, over: Partial<M10ReviewRow> = {}): M10ReviewRow[] =>
    Array.from({ length: n }, (_, i) => ({
      result: i % 2 ? "DOWN" : "UP",
      shadowProbUp: i % 2 ? 40 : 60,
      brainProbUp: 55, marketMidUp: 50,
      direction: i % 2 ? "DOWN" : "UP",
      shadowAskDir: 0.5, ...over,
    }));

  test("flag flips automatically at paired n=100", () => {
    expect(M10_REVIEW_AT_N).toBe(100);
    const before = buildM10ReviewPacket(m10(99));
    expect(before.reviewDue).toBe(false);
    expect(before.flag).toBe("not-due");
    expect(before.remainingToReview).toBe(1);
    const due = buildM10ReviewPacket(m10(100));
    expect(due.reviewDue).toBe(true);
    expect(due.flag).toBe("review-due");
    expect(due.autoPromote).toBe(false);
    expect(due.weight).toBe(0);
    expect(due.note).toContain("REVIEW DUE");
    expect(due.note).toContain("no auto-promote");
  });

  test("packet carries paired Brier brain/market/shadow on identical windows", () => {
    const due = buildM10ReviewPacket(m10(100));
    expect(due.pairedN).toBe(100);
    // Shadow 60/40 correct-side: (0.4^2)=0.16 every row.
    expect(due.brierShadow).toBeCloseTo(0.16, 6);
    expect(due.brierMarket).toBeCloseTo(0.25, 6);
    expect(due.deltaShadowMinusMarket).toBeCloseTo(-0.09, 6);
    expect(due.brierBrain).not.toBeNull();
    // Unpaired rows never enter paired n.
    const mixed = buildM10ReviewPacket([...m10(100), ...m10(5, { marketMidUp: null })]);
    expect(mixed.pairedN).toBe(100);
    expect(mixed.graded).toBe(105);
  });

  test("after-fee packet uses stored ask only; pre-fix rows excluded, never mid-estimated", () => {
    const due = buildM10ReviewPacket(m10(100));
    expect(due.afterFee.n).toBe(100);
    expect(due.afterFee.trades).toBeGreaterThan(0);
    expect(due.afterFee.wins + due.afterFee.losses).toBe(due.afterFee.trades);
    const noAsk = buildM10ReviewPacket(m10(100, { shadowAskDir: null }));
    expect(noAsk.afterFee.n).toBe(0);
    expect(noAsk.afterFee.trades).toBe(0);
    expect(noAsk.afterFee.pnl).toBe(0);
    expect(noAsk.afterFee.label).toContain("never estimated from the mid");
  });
});

describe("fix 4: proxy label — locked-print estimate, not official BRTI", () => {
  test("label names proxy + official-settlement grading", () => {
    expect(LOCKED_PRINT_PROXY_LABEL).toContain("Locked-print estimate (proxy prints)");
    expect(LOCKED_PRINT_PROXY_LABEL).toContain("not official BRTI");
    expect(LOCKED_PRINT_PROXY_LABEL).toContain("official Kalshi settlement only");
  });
  test("UI/docs surfaces carry the label", () => {
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("SPOT MEDIAN (BRTI PROXY)");
    expect(app).toContain("not official BRTI; grading uses official Kalshi settlement only");
    expect(app).not.toContain("BRTI APPROX (MEDIAN)");
  });
});

describe("fix 5: Quiet counter pass every minute + missed-flip qualifier", () => {
  test("standalone interval capped at 60s whenever the timer is on", () => {
    expect(MAX_LOCK_INTERVAL_MS).toBe(60_000);
    expect(loadConfig({ ALLOW_UNAUTHENTICATED: "1", LOCK_INTERVAL_MS: "300000" }).lockIntervalMs).toBe(60_000);
    expect(loadConfig({ ALLOW_UNAUTHENTICATED: "1", ALERT_INTERVAL_MS: "300000" }).lockIntervalMs).toBe(60_000);
    expect(loadConfig({ ALLOW_UNAUTHENTICATED: "1", LOCK_INTERVAL_MS: "30000" }).lockIntervalMs).toBe(30_000);
    expect(loadConfig({ ALLOW_UNAUTHENTICATED: "1", LOCK_INTERVAL_MS: "0" }).lockIntervalMs).toBe(0);
  });
  test("missed-flip qualifier is explicit", () => {
    expect(QUIET_COUNTER_MISSED_FLIP_LABEL).toContain("every minute");
    expect(QUIET_COUNTER_MISSED_FLIP_LABEL).toContain("can be missed");
    const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain("a Quiet flip that starts and ends between passes can be missed");
  });
});

describe("fix 7: Pages preview banner", () => {
  test("banner text exact, no invented Space URL", () => {
    const feed = readFileSync(new URL("../../client/src/PublicFeed.tsx", import.meta.url), "utf8");
    expect(feed).toContain("Preview feed only — live Kronos call in Space");
    expect(feed).toContain("canonical record are in the Kronos Space (canonical)");
    expect(feed).not.toMatch(/href=/);
  });
});
