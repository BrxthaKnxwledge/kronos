// Restore a Kronos SQLite database from a backup file.
//
// Stop the running Kronos server first, then run:
//   bun run restore -- /path/to/kronos-YYYYMMDD-HHMMSS-mmm.db
// or inside Docker:
//   docker run --rm -v kronos-data:/data -v kronos-backups:/backups kronos \
//     bun server/dist/restore.js /backups/kronos-YYYYMMDD-HHMMSS-mmm.db
//
// --db <path> overrides DATABASE_PATH; --list [dir] lists backups.
import { resolve } from "node:path";
import { listBackups, restoreDatabase } from "./backups";

function usage(): string {
  return [
    "Usage: bun run restore -- [--db <database-file>] <backup-file>",
    "       bun run restore -- [--dir <backup-dir>] --list",
    "Stop the Kronos server before restoring. The old database, if any, is kept as *.before-restore-<stamp>.db.",
  ].join("\n");
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  let dbPath: string | null = null;
  let backupPath: string | null = null;
  let listDir: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--db") { dbPath = argv[++i] ?? ""; }
    else if (arg === "--list") { listDir = argv[++i] ?? "."; i++; }
    else if (arg === "--dir") { listDir = argv[++i] ?? "."; }
    else if (arg === "--help" || arg === "-h") { console.log(usage()); return 0; }
    else if (!arg.startsWith("-") && !backupPath) backupPath = arg;
    else { console.error(`Unknown argument: ${arg}\n${usage()}`); return 1; }
  }
  if (listDir != null) {
    const files = await listBackups(resolve(listDir));
    if (!files.length) console.log(`No backups in ${resolve(listDir)}`);
    else for (const f of files) console.log(f);
    return 0;
  }
  if (!backupPath) { console.error(usage()); return 1; }
  const target = dbPath || process.env.DATABASE_PATH?.trim() || "./data/kronos.db";
  try {
    const result = await restoreDatabase({ backupPath, targetPath: target });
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
