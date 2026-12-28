import { describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as schema from "../src/schema";
import { openDatabase } from "../src/standalone";

const migrationsFolder = resolve(import.meta.dir, "..", "..", "drizzle");

describe("SQLite migrations", () => {
  test("apply every migration, create the expected tables and columns, and reopen safely", async () => {
    const tempDir = await mkdtemp(join(tmpdir(), "kronos-migration-test-"));
    const url = `file:${join(tempDir, "kronos.db")}`;
    let opened = await openDatabase({ url, migrationsFolder });
    try {
      const tablesResult = await opened.client.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
      );
      const tables = tablesResult.rows.map((r) => String(r.name));
      for (const name of [
        // Space 11 tables:
        "windows", "snapshots", "quiet_zone_log", "radar_shadow_log", "tau_lens_log",
        "coverage_shadow_log", "factor16_shadow_log", "factor4_coverage_shadow_log",
        "settlement_shadow_log", "signcheck_shadow_log", "quiet_counters",
        // Retained repo-only tables (migration safety):
        "push_config", "push_subscriptions", "push_alert_log", "scheduler_state", "feed_health",
        "methodology_shadow_log", "quiet_counter_state",
      ]) {
        expect(tables).toContain(name);
      }

      const columnNames = async (table: string): Promise<string[]> => {
        const res = await opened.client.execute(`PRAGMA table_info(${table})`);
        return res.rows.map((r) => String(r.name));
      };
      expect(await columnNames("windows")).toEqual(expect.arrayContaining([
        "locked_at", "entry_cost", "quiet", "uncapped_prob_dir", "brain_version",
        "extreme_json", "settlement_result_raw", "settlement_value",
        "settlement_status", "settlement_ts", "fill_status", "fill_ask_depth", "fill_planned_contracts",
        "factor_inputs_json", "fetch_ms", "lock_delay_ms", "grace_ms", "gate_version", "lock_receipt_source", "missed_reason",
      ]));
      expect(await columnNames("push_subscriptions")).toEqual(expect.arrayContaining([
        "minute5", "flip", "quiet", "trade_settled", "feed_health",
        "snooze_until", "muted_ticker",
        "last_delivery_at", "last_delivery_ok", "last_delivery_status", "last_delivery_error", "last_delivery_kind",
        "owner_token_hash",
      ]));
      expect(await columnNames("push_alert_log")).toEqual(expect.arrayContaining([
        "event_key", "ticker", "kind", "status", "attempts", "sent_at",
      ]));
      expect(await columnNames("feed_health")).toEqual(expect.arrayContaining([
        "feed_key", "name", "critical", "last_ok_at", "failing_since", "last_zero_reason",
        "consecutive_failures", "checks", "failures",
      ]));
      expect(await columnNames("push_alert_log")).toEqual(expect.arrayContaining(["event_key", "ticker", "kind"]));
      expect(await columnNames("scheduler_state")).toEqual(expect.arrayContaining([
        "first_started_at", "last_ok_at", "last_error", "last_note", "tick_count",
      ]));

      for (const tbl of ["quiet_zone_log", "radar_shadow_log", "tau_lens_log"]) {
        expect(await columnNames(tbl)).toContain("shadow_version");
      }
      expect(await columnNames("coverage_shadow_log")).toEqual(expect.arrayContaining([
        "market_ask_up", "market_ask_down", "scaled_adj_score", "shadow_version",
      ]));
      expect(await columnNames("quiet_counters")).toEqual(expect.arrayContaining([
        "calls", "observing", "observations", "last_category", "counter_version",
      ]));

      const migrationsResult = await opened.client.execute("SELECT count(*) AS n FROM __drizzle_migrations");
      expect(Number(migrationsResult.rows[0]?.n)).toBe(22);

      await opened.db.insert(schema.windows).values({
        ticker: "KXBTC15M-PERSIST-00",
        openTime: new Date(1_000),
        closeTime: new Date(2_000),
        floorStrike: 50000,
        status: "missed",
      });
      opened.client.close();

      opened = await openDatabase({ url, migrationsFolder });
      const rows = await opened.db.select().from(schema.windows);
      expect(rows.map((r) => r.ticker)).toEqual(["KXBTC15M-PERSIST-00"]);
      const migrationsAgain = await opened.client.execute("SELECT count(*) AS n FROM __drizzle_migrations");
      expect(Number(migrationsAgain.rows[0]?.n)).toBe(22);
    } finally {
      try { opened.client.close(); } catch { /* already closed */ }
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

