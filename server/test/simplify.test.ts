import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

// Kronos simplify (owner-directed 2026-12-28): Call | History | More,
// one decision card, ONE headline lifetime record (losses + $5 shown,
// pooling disclosed in the label), eras/books/shadows behind More never
// pooled silently, history preserved, Pages preview banner retained.
// Brain / Quiet cap 58 / recording / grading untouched (client-only).

const app = readFileSync(new URL("../../client/src/App.tsx", import.meta.url), "utf8");
const feed = readFileSync(new URL("../../client/src/PublicFeed.tsx", import.meta.url), "utf8");
const actions = readFileSync(new URL("../src/actions.ts", import.meta.url), "utf8");

describe("simplify: Call | History | More tabs", () => {
  test("exactly three tabs, no menu sheet", () => {
    expect(app).toContain('{ id: "call", label: "Call"');
    expect(app).toContain('{ id: "history", label: "History"');
    expect(app).toContain('{ id: "more", label: "More"');
    expect(app).not.toContain("MENU_ITEMS");
    expect(app).not.toContain("MenuSheet");
    expect(app).toContain('role="tablist"');
  });

  test("one decision card; duplicate call panels gone", () => {
    expect(app.split('aria-label="Decision card"').length - 1).toBe(2); // live + unavailable fallback
    expect(app).not.toContain("Decision cockpit");
    expect(app).not.toContain('title="⧗ SIGNAL"');
    expect(app).not.toContain('title="CONFIDENCE"');
    expect(app).not.toContain('title="LIVE TELEMETRY"');
    expect(app).not.toContain('title="ORDER FLOW"');
    expect(app).not.toContain("StickyCallBar");
  });
});

describe("simplify: one headline lifetime record", () => {
  test("headline shows right, wrong (losses), and $5 with trade W-L", () => {
    expect(app).toContain("Lifetime record:");
    expect(app).toContain("{r.right}R");
    expect(app).toContain("{r.wrong}W");
    expect(app).toContain("· $5 ");
    expect(app).toContain("{r.tradeWins}–{r.tradeLosses} on {r.trades} trades");
  });

  test("pooling is disclosed, never silent; scope is on-time official settlement", () => {
    expect(app).toContain(
      "One headline, all eras pooled — on-time minute-5 calls only, graded on official settlement, losses included.",
    );
    expect(app).toContain("Era, book, and shadow breakdowns stay separate in More, never pooled there.");
  });

  test("era/book lines render once, inside More only", () => {
    const moreAt = app.indexOf('tab === "more"');
    expect(moreAt).toBeGreaterThan(-1);
    expect(app.split("<EraRecordLines").length - 1).toBe(1);
    expect(app.split("<BookRecordLines").length - 1).toBe(1);
    expect(app.indexOf("<EraRecordLines")).toBeGreaterThan(moreAt);
    expect(app.indexOf("<BookRecordLines")).toBeGreaterThan(moreAt);
    // Shadows (radar/methodology) also live behind More.
    expect(app.indexOf("<FlipPanel")).toBeGreaterThan(moreAt);
    expect(app).toContain("Breakdowns and shadows live here — eras, books, and every shadow stay separate, never pooled.");
  });
});

describe("simplify: history preserved + Pages banner retained", () => {
  test("History tab keeps latest calls, full audit, and exports", () => {
    const historyAt = app.indexOf('tab === "history"');
    const moreAt = app.indexOf('tab === "more"');
    expect(historyAt).toBeGreaterThan(-1);
    expect(app.indexOf('title="HISTORY · LATEST CALLS"')).toBeGreaterThan(historyAt);
    expect(app.indexOf('title="HISTORY · LATEST CALLS"')).toBeLessThan(moreAt);
    expect(app.indexOf("<AuditPanel")).toBeGreaterThan(historyAt);
    expect(app.indexOf("<AuditPanel")).toBeLessThan(moreAt);
    expect(app).toContain("Export JSON");
    expect(app).toContain("Export CSV");
  });

  test("Pages preview feed banner retained verbatim", () => {
    expect(feed).toContain("Preview feed only — live Kronos call in Space");
    expect(feed).toContain("canonical record are in the Kronos Space (canonical)");
    expect(app).toContain("<PublicFeed");
  });

  test("Quiet cap 58 untouched in the brain", () => {
    expect(actions).toContain("export const QUIET_CAP = 58.0;");
  });
});
