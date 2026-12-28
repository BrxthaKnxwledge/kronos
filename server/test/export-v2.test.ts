import { describe, expect, test } from "bun:test";
import { getTableColumns } from "drizzle-orm";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { EXPORT_FIELDS, runExport } from "../src/exportReadOnly";
import * as schema from "../src/schema";
import { openDatabase } from "../src/standalone";

const migrationsFolder = resolve(import.meta.dir, "..", "..", "drizzle");
const ALL = ["windows", "snapshots", "quiet_zone_log", "radar_shadow_log",
  "tau_lens_log", "methodology_shadow_log", "quiet_counter_state"] as const;

async function freshDb() {
  const dir = await mkdtemp(join(tmpdir(), "kronos-export-"));
  return openDatabase({ url: `file:${join(dir, "k.db")}`, migrationsFolder });
}

describe("ExportSpec v2 standalone (Gate E1)", () => {
  test("field lists equal schema order incl E2 ask columns", () => {
    const tables = {
      windows: schema.windows, snapshots: schema.snapshots,
      quiet_zone_log: schema.quietZoneLog, radar_shadow_log: schema.radarShadowLog,
      tau_lens_log: schema.tauLensLog, methodology_shadow_log: schema.methodologyShadowLog,
      quiet_counter_state: schema.quietCounterState,
    } as const;
    for (const [name, table] of Object.entries(tables)) {
      expect(EXPORT_FIELDS[name as keyof typeof tables])
        .toEqual(Object.keys(getTableColumns(table)));
    }
    expect(EXPORT_FIELDS.radar_shadow_log).toContain("marketAskDown");
    expect(EXPORT_FIELDS.methodology_shadow_log).toContain("marketAskUp");
    expect(Object.keys(EXPORT_FIELDS)).not.toContain("push_config");
  });

  test("export hashes reproduce, state-as-of nulls grading, asks verbatim", async () => {
    const { db, client } = await freshDb();
    const open = new Date("2026-12-28T15:00:00Z");
    await db.insert(schema.windows).values({
      ticker: "KXBTC15M-TEST", openTime: open, closeTime: new Date(open.getTime() + 900_000),
      floorStrike: 48500, status: "graded", direction: "DOWN", probUp: 25.4, probDir: 74.6,
      brainVersion: "kronos29-mA-2026-12-28", result: "DOWN", correct: 1, pnl: 2.27,
      gradedAt: new Date("2026-12-28T16:00:00Z"), createdAt: open,
    });
    await db.insert(schema.methodologyShadowLog).values({
      ticker: "KXBTC15M-TEST", kind: "m10-signs", stratum: "minute-5 baseline",
      cohort: "test", openTime: open, closeTime: new Date(open.getTime() + 900_000),
      floorStrike: 48500, loggedAt: open, loggedMinute: 5, direction: "DOWN",
      shadowProbUp: 30, marketAskUp: 71.2, marketAskDown: 30.5, createdAt: open,
    });
    const asOf = "2026-12-28T15:30:00.000Z";
    const out = await runExport(db as never,
      { asOf, tables: [...ALL] }, Date.parse("2026-12-28T17:00:00Z"));
    expect(out.manifest.specVersion).toContain("exportspec-v2");
    const w = out.tables["windows"]![0]!;
    expect(w["result"]).toBeNull(); // graded after asOf -> nulled
    expect(w["status"]).toBe("pending");
    expect(out.manifest.perTable["windows"]!.stateAsOfNulled).toBe(1);
    expect(out.manifest.perTable["windows"]!.epochCounts!["kronos29-mA-2026-12-28"]).toBe(1);
    const m = out.tables["methodology_shadow_log"]![0]!;
    expect(m["marketAskUp"]).toBe("71.2");
    expect(m["marketAskDown"]).toBe("30.5");
    // Hash reproduces from transported rows (canonical v2).
    for (const t of ALL) {
      const canonical = t + "\n" + out.tables[t]!.map((r) => JSON.stringify(r)).join("\n");
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
      const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
      expect(hex).toBe(out.manifest.perTable[t]!.sha256);
    }
    await expect(runExport(db as never,
      { asOf, tables: ["windows", "windows"] }, Date.now())).rejects.toThrow("duplicate");
    await expect(runExport(db as never,
      { asOf: "2999-01-01T00:00:00Z", tables: ["windows"] }, Date.now())).rejects.toThrow("future");
    client.close();
  });
});
