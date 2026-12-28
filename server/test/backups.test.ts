import { describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as schema from "../src/schema";
import { createBackup, listBackups, restoreDatabase, validateBackup, type BackupResult } from "../src/backups";
import { parseRestoreArgs } from "../src/restore";
import { openDatabase } from "../src/standalone";

const migrationsFolder = resolve(import.meta.dir, "..", "..", "drizzle");

describe("automatic backups and restore", () => {
  test("creates consistent backups, keeps the newest N, and restores after a change", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kronos-backup-test-"));
    const dbPath = join(dir, "kronos.db");
    const url = `file:${dbPath}`;
    const backupDir = join(dir, "backups");
    let opened = await openDatabase({ url, migrationsFolder });
    try {
      await opened.db.insert(schema.windows).values({
        ticker: "KXBTC15M-BACKUP-1", openTime: new Date(1_000), closeTime: new Date(2_000),
        floorStrike: 50000, status: "missed", trade: 0, stake: 0,
      });
      const base = Date.UTC(2026, 11, 28, 0, 0, 0);
      const created: BackupResult[] = [];
      for (let i = 0; i < 7; i++) {
        created.push(await createBackup({
          client: opened.client, url, backupDir, keep: 3, now: new Date(base + i * 1000),
        }));
      }
      expect(created[6]!.kept).toBe(3);
      const kept = await listBackups(backupDir);
      expect(kept.length).toBe(3);
      expect(kept.some((f) => f.endsWith(created[0]!.filename))).toBe(false);
      expect(kept.some((f) => f.endsWith(created[6]!.filename))).toBe(true);
      for (const file of kept) await validateBackup(file);
      // Backups hold secrets: files 0600, directory 0700.
      expect((await stat(kept.at(-1)!)).mode & 0o777).toBe(0o600);
      expect((await stat(backupDir)).mode & 0o777).toBe(0o700);

      const source = kept.at(-1)!;
      await opened.db.insert(schema.windows).values({
        ticker: "KXBTC15M-BACKUP-2", openTime: new Date(3_000), closeTime: new Date(4_000),
        floorStrike: 50000, status: "missed", trade: 0, stake: 0,
      });
      opened.client.close();

      // Restore refuses while a server lock/pid file exists...
      await writeFile(`${dbPath}.lock`, JSON.stringify({ pid: 12345 }));
      await expect(restoreDatabase({ backupPath: source, targetPath: dbPath }))
        .rejects.toThrow("Server lock present");
      await rm(`${dbPath}.lock`, { force: true });
      // ...or while a non-empty WAL sits beside the target.
      await writeFile(`${dbPath}-wal`, "uncheckpointed");
      await expect(restoreDatabase({ backupPath: source, targetPath: dbPath }))
        .rejects.toThrow("Non-empty WAL");
      await rm(`${dbPath}-wal`, { force: true });
      const restored = await restoreDatabase({ backupPath: source, targetPath: dbPath });
      expect(restored.savedPrevious).not.toBeNull();
      expect((await stat(restored.savedPrevious!)).size).toBeGreaterThan(0);
      opened = await openDatabase({ url, migrationsFolder });
      const rows = await opened.db.select().from(schema.windows);
      expect(rows.map((r) => r.ticker)).toEqual(["KXBTC15M-BACKUP-1"]);

      const corrupt = join(dir, "bad.db");
      await writeFile(corrupt, "not a sqlite database");
      await expect(validateBackup(corrupt)).rejects.toThrow();
      await expect(restoreDatabase({ backupPath: corrupt, targetPath: dbPath })).rejects.toThrow();
      const afterFailedRestore = await opened.db.select().from(schema.windows);
      expect(afterFailedRestore.map((r) => r.ticker)).toEqual(["KXBTC15M-BACKUP-1"]);
      expect((await readdir(dir)).some((name) => name.includes(".restore-"))).toBe(false);
    } finally {
      try { opened.client.close(); } catch { /* ignore */ }
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("L4 restore CLI strict parsing", () => {
  test("--list is a flag and never consumes the next argument", () => {
    expect(parseRestoreArgs(["--list"])).toEqual({ kind: "list", dir: "." });
    expect(parseRestoreArgs(["--dir", "/backups", "--list"]))
      .toEqual({ kind: "list", dir: "/backups" });
    // Old form `--list /backups` must error, not silently list ".".
    expect(() => parseRestoreArgs(["--list", "/backups"])).toThrow();
  });

  test("--db/--dir require a value; missing value never defaults", () => {
    expect(() => parseRestoreArgs(["--db"])).toThrow("--db requires a value");
    expect(() => parseRestoreArgs(["--db", "--list"])).toThrow("--db requires a value");
    expect(() => parseRestoreArgs(["--dir"])).toThrow("--dir requires a value");
    expect(parseRestoreArgs(["--db", "/data/kronos.db", "/backups/b.db"]))
      .toEqual({ kind: "restore", dbPath: "/data/kronos.db", backupPath: "/backups/b.db" });
    expect(parseRestoreArgs(["/backups/b.db"]))
      .toEqual({ kind: "restore", dbPath: null, backupPath: "/backups/b.db" });
  });

  test("unknown args, extras, and no backup file error", () => {
    expect(() => parseRestoreArgs(["--bogus", "b.db"])).toThrow("Unknown argument");
    expect(() => parseRestoreArgs(["a.db", "b.db"])).toThrow("extra argument");
    expect(() => parseRestoreArgs([])).toThrow();
    expect(() => parseRestoreArgs(["--dir", "/backups", "b.db"])).toThrow("--dir only applies");
    expect(parseRestoreArgs(["--help"])).toEqual({ kind: "help" });
  });
});
