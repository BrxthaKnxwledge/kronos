# Building Kronos on GitHub

This is the complete source for the public `BrxthaKnxwledge/kronos`
repository. The hosted standalone server functions **exactly like the
Kronos Space app** — same client, same brain/actions ported verbatim
from the Space (`server/src/actions.ts`, `radar.ts`,
`exportReadOnly.ts`), exactly the Space's three actions
(`exportReadOnly`, `getState`, `recordMinute5`), brain era
`kronos29-methA`, Quiet cap 58 — with its **own separate database and
record**. The Space remains canonical; records are never merged or
imported between surfaces. GitHub Pages is a labeled static preview
only (see below).

Pre-parity repo-only features (Web Push alerts, the paged
history/audit action, the client state adapter) were removed for exact
parity. Their tables/columns stay in the union schema for migration
safety (additive migration 0022); the Space brain never reads/writes
them and the owner-only export covers exactly the 11 Space tables.

## Requirements

- Bun 1.3.10 (the repo's `packageManager` version).
- The Space SDK comes from the public repo `kenn/hatch-space-sdk`, pinned to the v0.14.0 commit in `package.json`.

## Build

```bash
bun install
bun run typecheck
bun run test
bun run build
```

Browser smoke test (needs Playwright Chromium: `bunx playwright install chromium`):

```bash
bun run test:browser
```

Outputs:

- `client/dist/` — the web app, including `assets/pwa/` (hashed manifest, icons, and service worker) and the injected PWA links in `index.html`.
- `server/dist/actions.js` — the server action bundle for the Space host.
- `server/dist/standalone.js` — the standalone Bun server bundle.
- `server/dist/restore.js` — the backup restore command bundle.

## Run the standalone Bun server

```bash
bun install
bun run build
bun run start
```

`bun run start` runs `server/src/standalone.ts` with Bun. On startup it:

- creates the database folder and opens SQLite at `DATABASE_PATH` (its own record, separate from the Space);
- applies all Drizzle migrations in `drizzle/` (0001–0022); running again is safe. The server stops with a clear error if the migrations folder is missing;
- serves the built app from `client/dist` at `/` and handles `POST /actions` (JSON only, 64 KB body limit) for exactly `exportReadOnly`, `getState`, `recordMinute5`;
- serves `GET /healthz` (stays open when auth is on, for host health checks). It returns only `{"ok":true}` — no database size, backup count, or config state leaks to unauthenticated callers;
- writes an automatic SQLite backup with `VACUUM INTO` at startup and then every `BACKUP_INTERVAL_MS` (default 24 hours), keeping the newest `BACKUP_KEEP` files (default 5) in `BACKUP_DIR` (default `backups` beside the database). Set `BACKUP_INTERVAL_MS=0` only for tests. Restore with the server stopped: `bun run restore -- <backup-file>` or `bun run restore -- --dir <backup-dir> --list` (`--list` is a flag and takes no argument; `--db`/`--dir` require a value; unknown arguments are an error — the CLI never silently defaults a restore target). Restore validates SQLite integrity and the `windows` table, saves the old database as `*.before-restore-<stamp>.db`, and removes stale WAL/SHM files;
- starts its own minute-aligned lock/grade timer (`LOCK_INTERVAL_MS`, default 60 seconds, capped at 60s): it runs `recordMinute5` (Space shape: no args) at startup and on clock boundaries, so the minute-5 lock lands at :05/:20/:35/:50 UTC without a browser request, and the server Quiet-counter pass runs every minute. The scheduler context is non-owner; `exportReadOnly` stays fail-closed on that path. After a successful scheduler tick it sends one GET to `UPTIME_PING_URL` when set. No browser tab, refresh, or external cron is needed;
- requires HTTP Basic auth (`AUTH_USER` + `AUTH_PASSWORD`) and refuses to start without it unless `ALLOW_UNAUTHENTICATED=1` is set explicitly (local development only); failed auth attempts are rate-limited on every route. Authenticated requests are the owner, so owner-only `exportReadOnly` works over HTTP; unauthenticated local mode is non-owner and export fails closed.

`SIGINT` / `SIGTERM` stops the timers, drains in-flight requests/ticks (up to 15s), then closes the server and database.

You can also run the built bundle: `bun server/dist/standalone.js` (same settings; keep the `drizzle/` folder and `client/dist/` in place).

### Settings (environment variables)

Copy `.env.example` to `.env` if you want to change defaults. Bun loads `.env` automatically.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port. Hosts usually set this for you. |
| `HOST` | `127.0.0.1` | Network address to listen on. Set `0.0.0.0` only behind a trusted reverse proxy / with auth on (the Docker image sets it inside the container). |
| `DATABASE_PATH` | `./data/kronos.db` | SQLite database file (this server's own record). Put it on a persistent disk. |
| `DATABASE_URL` | empty | Full database URL alternative; takes precedence over `DATABASE_PATH`. Never commit credentials. |
| `ALLOW_UNAUTHENTICATED` | empty | `1` disables the required Basic auth for local development only. Never expose that. |
| `BASE_PATH` | empty | URL path prefix when served under a subpath, for example `/kronos`. |
| `LOCK_INTERVAL_MS` | `60000` | Milliseconds between the server's own minute-aligned lock/grade ticks. Minimum `5000`; values above `60000` are capped to `60000` so the server Quiet-counter pass runs every minute (a Quiet flip that starts and ends between passes can be missed — labeled in the UI); `0` turns the lock timer off for local tests only. |
| `AUTH_USER` | empty | Username for required HTTP Basic auth. Set it together with `AUTH_PASSWORD`; without both the server refuses to start unless `ALLOW_UNAUTHENTICATED=1`. |
| `AUTH_PASSWORD` | empty | Password for required HTTP Basic auth. Set it together with `AUTH_USER`. Use HTTPS. |
| `BACKUP_DIR` | `backups` beside `DATABASE_PATH` | Folder for automatic backup files. Put it on a separate disk in production when possible. |
| `BACKUP_KEEP` | `5` | Number of newest backup files to keep (1–50). Older ones are deleted after each new backup. |
| `BACKUP_INTERVAL_MS` | `86400000` | Milliseconds between automatic backups (24 hours). Minimum when on is `60000`; `0` turns automatic backups off for tests only. A startup backup runs when on. |
| `UPTIME_PING_URL` | empty | HTTP or HTTPS URL pinged with one GET after each successful scheduler tick, for an outside uptime monitor. |
| `TRUST_PROXY` | `false` | Set `true` only behind one trusted appending reverse proxy. The action rate limit then uses the last `X-Forwarded-For` address, or `X-Real-IP` when absent. |
| `CLIENT_DIST` | `./client/dist` | Folder with the built client. |
| `MIGRATIONS_DIR` | `./drizzle` | Folder with the Drizzle migration files. |

Pre-parity `ALERT_INTERVAL_MS` is no longer read (push alerts removed).

### Deployment notes

- **Docker with HTTPS and a persistent disk:** see [DEPLOY.md](DEPLOY.md) for the `Dockerfile`, `docker run` command, HTTPS reverse proxy example, and disk permissions.
- **GitHub Pages only serves static files — preview only.** It cannot run this server (`POST ./actions` returns 405), so the Kronos brain call, saved windows, record, and grading do not work on GitHub Pages. The client falls back to a browser-only live public BTC spot feed (Coinbase + Bitstamp, CORS-enabled) under a "Preview feed only — live Kronos call in Space" banner; it shows no Kronos probability/call/record and invents nothing. The live call and canonical record remain in the Kronos Space (canonical); no public Space URL is published in this repo, so the banner shows no link rather than inventing one. For the full app, run the standalone server on a host with a long-lived Bun process and a persistent disk (for example Render, Railway, Fly.io, or a VPS) behind HTTPS.
- **Simplify UI (Space exact):** three tabs — Call | History | More. Call shows one decision card, the Quiet Zone, the countdown ring by the call, and ONE headline lifetime record labeled only "Record" (right–wrong with losses, $5 P&L; pooling of all eras disclosed in its label). Era/book/shadow breakdowns, chart, radar, evidence, and the 29 factors live behind More, separate and never pooled; History keeps latest calls and JSON/CSV exports. K-clock logo + pull-to-refresh + PWA install included.
- Use a persistent disk for `DATABASE_PATH`; otherwise each deploy loses the database. Use one server instance with file SQLite.
- The server needs outbound HTTPS access to the public market data feeds.
- Use an HTTPS address (a reverse proxy or the host's HTTPS URL) for iPhone Home Screen install; Basic-auth credentials must not travel over plain HTTP. The server itself listens on plain HTTP.
- The standalone server fails closed: without `AUTH_USER` + `AUTH_PASSWORD` it refuses to start, unless `ALLOW_UNAUTHENTICATED=1` is set explicitly for local development (then anyone with the URL can call write actions — never expose that).
- `POST /actions` requires `Content-Type: application/json` and rejects bodies over 64 KB. It is limited to 60 requests per minute per client address; extra requests get HTTP 429 with `Retry-After`. Behind a trusted reverse proxy, set `TRUST_PROXY=true` so the limit uses the last forwarded client address instead of the proxy address. Leave it off when clients connect directly, because clients can spoof those headers.
- Snapshot rows older than 48 hours are pruned on the next snapshot write. Ledger/shadow rows are kept. Backup files are `0600` in a `0700` directory (legacy retained tables may hold secrets — still plaintext, keep them on an encrypted/access-controlled disk), and restore refuses while the server lock/pid file exists or a non-empty WAL sits beside the target.

## GitHub Actions

The workflow in `.github/workflows/ci.yml` ("Build Kronos") runs on every
push, on pull requests, and on manual dispatch (`workflow_dispatch`). It
runs with a read-only token (`permissions: contents: read`,
`persist-credentials: false`), cancels superseded runs for the same ref
(`concurrency` with `cancel-in-progress`), and times out after 15 minutes.
Steps: checkout, install Bun 1.3.10, `bun install --frozen-lockfile`,
`bun audit --audit-level=high`, typecheck, tests, build server, build
client, then the Playwright browser smoke test
(`scripts/browser-smoke.ts`) against the real standalone app with a
temporary database and mocked public feeds. Playwright Chromium is
cached (`~/.cache/ms-playwright`, keyed on the pinned Playwright version
from `package.json`): a cold cache installs Chromium plus apt deps
(`bunx playwright install --with-deps chromium`); a warm cache only
verifies the browser (`bunx playwright install chromium`).

## Schema and migrations

- 22 migrations (`drizzle/0001`–`0022`), append-only; old migrations are
  never edited (see `drizzle/README.md`).
- The 11 Space tables come first in `server/src/schema.ts` with Space
  fields in Space order: `windows`, `snapshots`, `quiet_zone_log`,
  `radar_shadow_log`, `tau_lens_log`, `coverage_shadow_log`,
  `factor16_shadow_log`, `factor4_coverage_shadow_log`,
  `settlement_shadow_log`, `signcheck_shadow_log`, `quiet_counters`.
- Migration `0022_space_parity_shadow_logs_quiet_counters.sql` is
  additive only: it creates the six Space tables the pre-parity repo
  lacked (in final Space form, incl. Gate E2 `market_ask_up/down`) and
  adds `windows.missed_reason` plus `shadow_version` on
  quiet/radar/tau logs. Existing rows are untouched; new columns on old
  rows stay null, never backfilled.
- Repo-only tables/columns from the pre-parity standalone
  (`push_*`, `feed_health`, `scheduler_state`,
  `methodology_shadow_log`, `quiet_counter_state`, windows
  lock/fill/settlement extras, shadow `voided_at`, legacy `void`
  status) are retained after the Space fields for migration safety.
  The Space brain never reads/writes them; they are not exported.
- `exportReadOnly` (owner-only, ExportSpec v2) exports exactly the 11
  Space tables with Space fields in Space order, state-as-of nulling,
  cursor pagination, and per-table SHA-256 manifest.

## Tests

- `server/test/kronos-smoke.test.ts` + `export-v2.test.ts` — ported from
  the Space tests (paths adapted; export fixture built from this repo's
  migrations; B6.2 migration test adapted to 0022).
- `server/test/parity.test.ts` — exact three-action surface, schema
  union, journal/fresh/upgrade-from-0021 migrations, getState shape
  keys, recordMinute5 shape, export owner fail-closed, scheduler helpers.
- `server/test/standalone.test.ts`, `database.test.ts`,
  `backups.test.ts`, `public-feed.test.ts`, `simplify.test.ts` —
  standalone server, migrations, backups/restore, Pages preview feed,
  simplify UI guards.
- `scripts/browser-smoke.ts` — Playwright smoke of the built client
  against the real standalone app with mocked feeds.
