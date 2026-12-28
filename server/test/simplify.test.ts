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
    expect(app.split("<MergedDecisionCard").length - 1).toBe(1); // one decision card (Space exact mock)
    expect(app).not.toContain("Decision cockpit");
    // Space exact UI: detail panels exist only behind More fold.
    const moreAt = app.indexOf('tab !== "more"');
    expect(app.indexOf('title="⧗ SIGNAL"')).toBeGreaterThan(moreAt);
    expect(app.indexOf('title="CONFIDENCE"')).toBeGreaterThan(moreAt);
    expect(app).not.toContain("StickyCallBar");
  });
});

describe("simplify: one headline lifetime record", () => {
  test("headline shows right, wrong (losses), and $5 with trade W-L", () => {
    expect(app).toContain("<h2>Record</h2>");
    expect(app).toContain("d.record.allEpochs.right}W");
    expect(app).toContain("d.record.allEpochs.wrong}L");
    expect(app).toContain("Since creation · {d.record.allEpochs.trades} trades");
  });

  test("pooling is disclosed, never silent; scope is on-time official settlement", () => {
    expect(app).toContain("entire record since creation, all eras and cohorts pooled (losses + $5 book)");
    expect(app).toContain("breakdowns below stay separate by era/cohort/book");
  });

  test("era/book lines render once, inside More only", () => {
    const moreAt = app.indexOf('tab !== "more"');
    expect(moreAt).toBeGreaterThan(-1);
    expect(app.indexOf("Books breakdown (separate lines")).toBeGreaterThan(moreAt);
    expect(app.indexOf("Weight-0 evidence panels")).toBeGreaterThan(moreAt);
  });
});

describe("simplify: history preserved + Pages banner retained", () => {
  test("History tab keeps latest calls, full audit, and exports", () => {
    const historyAt = app.indexOf('tab !== "history"');
    const moreAt = app.indexOf('tab !== "more"');
    expect(historyAt).toBeGreaterThan(-1);
    expect(app.indexOf("<HistoryPanel")).toBeGreaterThan(historyAt);
    expect(app.indexOf("<HistoryPanel")).toBeLessThan(moreAt);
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
