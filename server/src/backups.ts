// Automatic SQLite backups and a tested restore path.
//
// Backups use SQLite's VACUUM INTO, which writes a consistent standalone copy
// even while the database is in WAL mode. The backup folder is separate from
// the live file (set BACKUP_DIR to another disk in production) so one lost
// disk does not erase both the record and its copies.
import { createClient } from "@libsql/client";
import { copyFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

export type BackupClient = { execute(query: string): Promise<unknown> };
export type BackupResult = { path: string; filename: string; kept: number; removed: string[] };

export const BACKUP_PREFIX = "kronos-";
export const BACKUP_SUFFIX = ".db";

function decodeFileUrl(url: string): string | null {
  if (!url.startsWith("file:")) return null;
  let raw = url.slice("file:".length);
  if (!raw || raw.startsWith(":memory:")) return null;
  const q = raw.indexOf("?");
  if (q >= 0) raw = raw.slice(0, q);
  try { raw = decodeURIComponent(raw); } catch { /* keep raw */ }
  return isAbsolute(raw) ? raw : resolve(raw);
}

/** Local file path of a SQLite file URL, or null for memory/remote databases. */
export function databaseFilePath(url: string): string | null {
  return decodeFileUrl(url);
}

function sqlQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function stamp(date: Date): string {
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}-${pad(date.getUTCMilliseconds(), 3)}`;
}

export function backupDirFromEnv(env: Record<string, string | undefined>, dbPath: string | null): string {
  const explicit = env.BACKUP_DIR?.trim();
  if (explicit) return resolve(explicit);
  if (dbPath) return join(dirname(dbPath), "backups");
  return resolve("./backups");
}

export async function listBackups(backupDir: string): Promise<string[]> {
  let names: string[];
  try { names = await readdir(backupDir); } catch { return []; }
  return names
    .filter((name) => name.startsWith(BACKUP_PREFIX) && name.endsWith(BACKUP_SUFFIX))
    .sort()
    .map((name) => join(backupDir, name));
}

/** Keep only the newest `keep` backup files in the folder. */
export async function pruneBackups(backupDir: string, keep: number, protect?: string): Promise<string[]> {
  if (!Number.isFinite(keep) || keep < 0) return [];
  const files = await listBackups(backupDir);
  const protectedName = protect ? basename(protect) : null;
  const keepSet = new Set<string>();
  if (protectedName && files.some((f) => basename(f) === protectedName)) keepSet.add(protectedName);
  for (let i = files.length - 1; i >= 0 && keepSet.size < Math.max(1, keep); i--) {
    keepSet.add(basename(files[i]!));
  }
  const removed: string[] = [];
  for (const file of files) {
    if (keepSet.has(basename(file))) continue;
    try {
      await rm(file, { force: true });
      removed.push(basename(file));
    } catch { /* keep best effort; a lock on an old copy must not block the backup */ }
  }
  return removed;
}

/**
 * Write one consistent SQLite backup into backupDir and prune old copies.
 * `keep` includes the new backup. Returns the new file path.
 */
export async function createBackup(options: {
  client: BackupClient;
  url: string;
  backupDir: string;
  keep?: number;
  now?: Date;
}): Promise<BackupResult> {
  const dbPath = databaseFilePath(options.url);
  if (!dbPath) throw new Error("Backups need a local file database (file: URL).");
  const keep = Math.max(1, Math.floor(options.keep ?? 5));
  const dir = resolve(options.backupDir);
  await mkdir(dir, { recursive: true });
  const base = `${BACKUP_PREFIX}${stamp(options.now ?? new Date())}`;
  let filePath = join(dir, `${base}${BACKUP_SUFFIX}`);
  for (let n = 1; ; n++) {
    try {
      await stat(filePath);
      filePath = join(dir, `${base}-${n}${BACKUP_SUFFIX}`);
    } catch {
      break;
    }
  }
  try {
    await options.client.execute(`VACUUM INTO ${sqlQuote(filePath)}`);
    const info = await stat(filePath);
    if (!info.isFile() || info.size <= 0) throw new Error("Backup file was not created.");
  } catch (error) {
    await rm(filePath, { force: true }).catch(() => undefined);
    throw error;
  }
  const removed = await pruneBackups(dir, keep, filePath);
  const remaining = await listBackups(dir);
  return { path: filePath, filename: basename(filePath), kept: remaining.length, removed };
}

/** Check that a file is a readable SQLite database with the Kronos tables. */
export async function validateBackup(backupPath: string): Promise<void> {
  const path = resolve(backupPath);
  let info;
  try { info = await stat(path); } catch { throw new Error(`Backup file not found: ${path}`); }
  if (!info.isFile() || info.size <= 0) throw new Error(`Backup file is empty or not a file: ${path}`);
  const client = createClient({ url: `file:${path}` });
  try {
    const integrity = await client.execute("PRAGMA integrity_check");
    const verdict = String(integrity.rows[0]?.integrity_check ?? "");
    if (verdict.toLowerCase() !== "ok") throw new Error(`Backup failed SQLite integrity check: ${verdict || "unknown"}`);
    const tables = await client.execute("SELECT name FROM sqlite_master WHERE type = 'table'");
    const names = new Set(tables.rows.map((r) => String(r.name)));
    if (!names.has("windows")) throw new Error("Backup is not a Kronos database (windows table missing).");
  } finally {
    try { client.close(); } catch { /* ignore */ }
  }
}

export type RestoreResult = {
  restoredFrom: string;
  targetPath: string;
  savedPrevious: string | null;
};

/**
 * Replace the live SQLite file with a validated backup. Stop the server first.
 * The old live file (if any) is kept beside it as *.before-restore-<stamp>.db.
 */
export async function restoreDatabase(options: {
  backupPath: string;
  targetPath: string;
  now?: Date;
}): Promise<RestoreResult> {
  const backupPath = resolve(options.backupPath);
  const targetPath = resolve(options.targetPath);
  if (backupPath === targetPath) throw new Error("Backup path and target path must be different files.");
  await validateBackup(backupPath);
  const targetDir = dirname(targetPath);
  await mkdir(targetDir, { recursive: true });

  let savedPrevious: string | null = null;
  try {
    const existing = await stat(targetPath);
    if (existing.isFile()) {
      savedPrevious = join(targetDir, `${basename(targetPath)}.before-restore-${stamp(options.now ?? new Date())}`);
      await copyFile(targetPath, savedPrevious);
    }
  } catch { /* no live file: fresh restore after a lost disk */ }

  const tmpPath = join(targetDir, `.${basename(targetPath)}.restore-${process.pid}-${Date.now()}.tmp`);
  try {
    await copyFile(backupPath, tmpPath);
    await validateBackup(tmpPath);
    // A stale WAL next to the replaced file would corrupt the restored view.
    await rm(`${targetPath}-wal`, { force: true }).catch(() => undefined);
    await rm(`${targetPath}-shm`, { force: true }).catch(() => undefined);
    try {
      await rename(tmpPath, targetPath);
    } catch {
      await rm(targetPath, { force: true });
      await rename(tmpPath, targetPath);
    }
  } catch (error) {
    await rm(tmpPath, { force: true }).catch(() => undefined);
    throw error;
  }
  return { restoredFrom: backupPath, targetPath, savedPrevious };
}
