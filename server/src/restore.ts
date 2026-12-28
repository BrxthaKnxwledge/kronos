// Restore a Kronos SQLite database from a backup file.
//
// Stop the running Kronos server first, then run:
//   bun run restore -- /path/to/kronos-YYYYMMDD-HHMMSS-mmm.db
// or inside Docker:
//   docker run --rm -v kronos-data:/data -v kronos-backups:/backups kronos \
//     bun server/dist/restore.js /backups/kronos-YYYYMMDD-HHMMSS-mmm.db
//
// --db <path> overrides DATABASE_PATH; --list lists backups (with --dir
// <backup-dir> to choose the folder; default is the current directory).
import { resolve } from "node:path";
import { listBackups, restoreDatabase } from "./backups";

function usage(): string {
  return [
    "Usage: bun run restore -- [--db <database-file>] <backup-file>",
    "       bun run restore -- [--dir <backup-dir>] --list",
    "Stop the Kronos server before restoring. The old database, if any, is kept as *.before-restore-<stamp>.db.",
  ].join("\n");
}

export type RestoreArgs =
  | { kind: "help" }
  | { kind: "list"; dir: string }
  | { kind: "restore"; dbPath: string | null; backupPath: string };

/**
 * Strict CLI parsing (L4). --list is a flag and never consumes the next
 * argument; --db/--dir require a value (a missing or flag-like value is an
 * error, never a silent default — restoring over the wrong database is the
 * failure this prevents); unknown arguments and extra positionals error.
 */
export function parseRestoreArgs(argv: string[]): RestoreArgs {
  let dbPath: string | null = null;
  let backupPath: string | null = null;
  let list = false;
  let listDir: string | null = null;
  const valueFor = (flag: string, i: number): string => {
    const value = argv[i + 1];
    if (value == null || value === "" || value.startsWith("-")) {
      throw new Error(`${flag} requires a value.\n${usage()}`);
    }
    return value;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--db") {
      if (dbPath != null) throw new Error(`--db given more than once.\n${usage()}`);
      dbPath = valueFor("--db", i);
      i++;
    } else if (arg === "--dir") {
      if (listDir != null) throw new Error(`--dir given more than once.\n${usage()}`);
      listDir = valueFor("--dir", i);
      i++;
    } else if (arg === "--list") {
      list = true;
    } else if (arg === "--help" || arg === "-h") {
      return { kind: "help" };
    } else if (!arg.startsWith("-")) {
      if (backupPath != null) throw new Error(`Unexpected extra argument: ${arg}\n${usage()}`);
      backupPath = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}\n${usage()}`);
    }
  }
  if (list) {
    if (backupPath != null) throw new Error(`--list takes no backup file argument.\n${usage()}`);
    if (dbPath != null) throw new Error(`--db does not apply with --list.\n${usage()}`);
    return { kind: "list", dir: listDir ?? "." };
  }
  if (listDir != null) throw new Error(`--dir only applies with --list.\n${usage()}`);
  if (!backupPath) throw new Error(usage());
  return { kind: "restore", dbPath, backupPath };
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  let parsed: RestoreArgs;
  try {
    parsed = parseRestoreArgs(argv);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  if (parsed.kind === "help") {
    console.log(usage());
    return 0;
  }
  if (parsed.kind === "list") {
    const files = await listBackups(resolve(parsed.dir));
    if (!files.length) console.log(`No backups in ${resolve(parsed.dir)}`);
    else for (const f of files) console.log(f);
    return 0;
  }
  const target = parsed.dbPath || process.env.DATABASE_PATH?.trim() || "./data/kronos.db";
  try {
    const result = await restoreDatabase({ backupPath: parsed.backupPath, targetPath: target });
    console.log(`Restored ${result.targetPath} from ${result.restoredFrom}`);
    if (result.savedPrevious) console.log(`Previous database saved at ${result.savedPrevious}`);
    console.log("Start the Kronos server again.");
    return 0;
  } catch (error) {
    console.error(`Restore failed: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

if (import.meta.main) {
  main().then((code) => process.exit(code)).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
