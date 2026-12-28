# Building Kronos on GitHub

This is the complete source for the public `BrxthaKnxwledge/kronos` repository: iOS Home Screen support, Web Push alerts with delivery status and snooze/mute, automatic backups and restore, feed health, calibration and factor scorecards, realistic paper fills, void markets, the full history and audit view, and all earlier fixes.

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

- creates the database folder and opens SQLite at `DATABASE_PATH`;
- applies all Drizzle migrations in `drizzle/` (0001–0019); running again is safe. The server stops with a clear error if the migrations folder is missing;
- serves the built app from `client/dist` at `/` and handles `POST /actions` (JSON only, 64 KB body limit);
- serves `GET /healthz` (stays open when auth is on, for host health checks). It returns only `{"ok":true}` — no database size, backup count, or config state leaks to unauthenticated callers;
- writes an automatic SQLite backup with `VACUUM INTO` at startup and then every `BACKUP_INTERVAL_MS` (default 24 hours), keeping the newest `BACKUP_KEEP` files (default 5) in `BACKUP_DIR` (default `backups` beside the database). Set `BACKUP_INTERVAL_MS=0` only for tests. Restore with the server stopped: `bun run restore -- <backup-file>` or `bun run restore -- --dir <backup-dir> --list` (`--list` is a flag and takes no argument; `--db`/`--dir` require a value; unknown arguments are an error — the CLI never silently defaults a restore target). Restore validates SQLite integrity and the `windows` table, saves the old database as `*.before-restore-<stamp>.db`, and removes stale WAL/SHM files;
- starts its own minute-aligned lock/grade timer (`LOCK_INTERVAL_MS`, default 60 seconds): it runs `recordMinute5` at startup and on clock boundaries, so the minute-5 lock lands at :05/:20/:35/:50 UTC without a browser request. Each run records the minute-5 call, marks missed windows, grades settled windows, updates feed health, and sends timer-driven push alerts when enabled. After a successful scheduler tick it sends one GET to `UPTIME_PING_URL` when set. No browser tab, refresh, or external cron is needed. `ALERT_INTERVAL_MS=0` makes timer ticks skip push alert checks; the lock timer keeps running. `getState` can still check alerts when a browser polls.
- requires HTTP Basic auth (`AUTH_USER` + `AUTH_PASSWORD`) and refuses to start without it unless `ALLOW_UNAUTHENTICATED=1` is set explicitly (local development only); failed auth attempts are rate-limited on every route;

`SIGINT` / `SIGTERM` stops the timer, waits for any running alert check to finish, then closes the server and database.

You can also run the built bundle: `bun server/dist/standalone.js` (same settings; keep the `drizzle/` folder and `client/dist/` in place).

### Settings (environment variables)

Copy `.env.example` to `.env` if you want to change defaults. Bun loads `.env` automatically.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port. Hosts usually set this for you. |
| `HOST` | `127.0.0.1` | Network address to listen on. Set `0.0.0.0` only behind a trusted reverse proxy / with auth on (the Docker image sets it inside the container). |
| `DATABASE_PATH` | `./data/kronos.db` | SQLite database file. Put it on a persistent disk. |
| `DATABASE_URL` | empty | Full database URL alternative, e.g. `file:/data/kronos.db`. When set (non-empty) it takes precedence over `DATABASE_PATH`. Also documented in `.env.example`. |
| `ALLOW_UNAUTHENTICATED` | empty | `1` disables the required Basic auth for local development only. Never expose that. |
| `BASE_PATH` | empty | URL path prefix when served under a subpath, for example `/kronos`. |
| `LOCK_INTERVAL_MS` | `60000` | Milliseconds between the server's own minute-aligned lock/grade ticks. Minimum `5000`; values above `60000` are capped to `60000` so the server Quiet-counter pass runs every minute (a Quiet flip that starts and ends between passes can be missed — labeled in the UI); `0` turns the lock timer off for local tests only. |
| `ALERT_INTERVAL_MS` | `60000` | Timer-driven alert check setting. Set `0` to make timer ticks skip push alert checks while the lock/grade timer keeps running. When positive and `LOCK_INTERVAL_MS` is unset, it also sets the lock timer interval. Minimum when on is `5000`. |
| `AUTH_USER` | empty | Username for required HTTP Basic auth. Set it together with `AUTH_PASSWORD`; without both the server refuses to start unless `ALLOW_UNAUTHENTICATED=1`. |
| `AUTH_PASSWORD` | empty | Password for required HTTP Basic auth. Set it together with `AUTH_USER`. Use HTTPS. |
| `BACKUP_DIR` | `backups` beside `DATABASE_PATH` | Folder for automatic backup files. Put it on a separate disk in production when possible. |
| `BACKUP_KEEP` | `5` | Number of newest backup files to keep (1–50). Older ones are deleted after each new backup. |
| `BACKUP_INTERVAL_MS` | `86400000` | Milliseconds between automatic backups (24 hours). Minimum when on is `60000`; `0` turns automatic backups off for tests only. A startup backup runs when on. |
| `UPTIME_PING_URL` | empty | HTTP or HTTPS URL pinged with one GET after each successful scheduler tick, for an outside uptime monitor. |
| `TRUST_PROXY` | `false` | Set `true` only behind a trusted reverse proxy. The action rate limit then uses the first `X-Forwarded-For` address, or `X-Real-IP` when absent. |
| `CLIENT_DIST` | `./client/dist` | Folder with the built client. |
| `MIGRATIONS_DIR` | `./drizzle` | Folder with the Drizzle migration files. |

### Deployment notes

- **Docker with HTTPS and a persistent disk:** see [DEPLOY.md](DEPLOY.md) for the `Dockerfile`, `docker run` command, HTTPS reverse proxy example, and disk permissions.
- **GitHub Pages only serves static files.** It cannot run this server (`POST ./actions` returns 405), so the Kronos brain call, saved windows, record, grading, and alerts do not work on GitHub Pages. The client now falls back to a browser-only live public BTC spot feed (Coinbase + Bitstamp, CORS-enabled) under a "Preview feed only — live Kronos call in Space" banner; it shows no Kronos probability/call/record and invents nothing. The live call and canonical record remain in the Kronos Space (canonical); no public Space URL is published in this repo, so the banner shows no link rather than inventing one. For a full public Kronos, use a host that runs a long-lived Bun process (for example Render, Railway, Fly.io, or a VPS).
- **Simplify UI (2026-12-28):** three tabs — Call | History | More. Call shows one decision card plus ONE headline lifetime record (right–wrong with losses, $5 P&L with trade W–L, pending); the headline label discloses that all eras are pooled for that one line (on-time minute-5 only, official settlement). Era/book/shadow breakdowns, chart, Quiet Zone, radar, evidence, the 29 factors, alerts, and settings live behind More, separate and never pooled; History keeps latest calls, the full audit, and JSON/CSV exports. Client-only change: brain, Quiet cap 58, recording, and grading untouched. The Pages preview-feed banner above is retained.
- Use a persistent disk for `DATABASE_PATH`; otherwise each deploy loses the database. Use one server instance with file SQLite.
- The server needs outbound HTTPS access to the market data feeds and to the push services (Apple, Google, Mozilla, Microsoft).
- Use an HTTPS address (a reverse proxy or the host's HTTPS URL) for iPhone Home Screen install and Web Push. The server itself listens on plain HTTP.
- The standalone server fails closed: without `AUTH_USER` + `AUTH_PASSWORD` it refuses to start, unless `ALLOW_UNAUTHENTICATED=1` is set explicitly for local development (then anyone with the URL can call write actions — never expose that). Use HTTPS for any public deployment.
- `POST /actions` requires `Content-Type: application/json` and rejects bodies over 64 KB. It is limited to 60 requests per minute per client address; extra requests get HTTP 429 with `Retry-After`. Behind a trusted reverse proxy, set `TRUST_PROXY=true` so the limit uses the first forwarded client address instead of the proxy address. Leave it off when clients connect directly, because clients can spoof those headers. With auth off, anyone can still call the endpoint, so avoid exposing it unprotected.
- Snapshot rows older than 48 hours are pruned on the next snapshot write. Ledger rows are kept. Backup files are `0600` in a `0700` directory (they contain the VAPID private key and push secrets — still plaintext, keep them on an encrypted/access-controlled disk), and restore refuses while the server lock/pid file exists or a non-empty WAL sits beside the target.
- iPhone push alerts need a Home Screen install on iOS 16.4 or newer, and the server must keep running so its timer can send alerts. Real delivery to a physical iPhone cannot be verified by automated tests; use the Alerts card's Delivery status line and Send test alert on the device.

## GitHub Actions

The workflow in `.github/workflows/ci.yml` ("Build Kronos") runs on every
push, on pull requests, and on manual dispatch (`workflow_dispatch`). It
runs with a read-only token (`permissions: contents: read`,
`persist-credentials: false`), cancels superseded runs for the same ref
(`concurrency` with `cancel-in-progress`), and times out after 15 minutes.
Steps: checkout, install Bun 1.3.10, `bun install --frozen-lockfile`,
typecheck, tests, build server, build client, then the Playwright browser
smoke test (`scripts/browser-smoke.ts`) against the real standalone app
with a temporary database and mocked public feeds. Playwright Chromium is
cached (`~/.cache/ms-playwright`, keyed on the pinned Playwright version
from `package.json`): a cold cache installs Chromium plus apt deps
(`bunx playwright install --with-deps chromium`); a warm cache only
verifies the browser (`bunx playwright install chromium`).

```yaml
- uses: oven-sh/setup-bun@v2
  with:
    bun-version: 1.3.10
- run: bun install --frozen-lockfile
- run: bun run typecheck
- run: bun run test
- run: bun run build
- run: bunx playwright install --with-deps chromium
- run: bun run test:browser
```

## Home Screen and alerts notes

- Built assets live under `./assets/*`; the manifest and service worker live under `./assets/pwa/`. The service worker scope is only `./assets/pwa/`.
- The manifest uses `crossorigin="use-credentials"` so cookies are sent when the browser fetches it (needed on the Space host, harmless on the standalone server).
- Alerts need HTTPS, a Home Screen install on iPhone/iPad (iOS 16.4+), and a running server. A locked $5 paper trade sends one settlement alert with Result and P&L when it is graded; event key `<ticker>:trade_settled` is claimed in `push_alert_log` so it cannot send twice. The Alerts card has a switch for it (`tradeSettled`, default on).
- Alert switches: minute-5 call lock, paper trade settled, Flip risk HIGH/SEVERE, Quiet Zone on/off (capped at 2 transitions per window), and stale critical feed warning (10 minutes with no good reading). Each device can snooze all alerts for 1 or 4 hours, or mute the current ticker (live and settlement alerts) with `snoozePush` and `mutePushWindow`; test alerts ignore snooze and mute.
- Every send is retried once on a non-gone failure. The last result (ok, HTTP status, error, kind) is saved on the subscription and shown in the Alerts card under Delivery status (`getPushStatus` returns it with preferences, snooze, and mute state). Expired subscriptions (404/410) are removed.
- The VAPID key pair is created on first use and stored in the `push_config` table. Subscriptions and the alert dedupe log are in `push_subscriptions` and `push_alert_log`.
- Feed health (`feed_health` table) records check counts, failures, last good time, failing-since time, and the reason a feed contributes weight 0. Critical feeds stale for 10+ minutes send a stale-feed alert once per outage. The feed health section of the app shows every feed and its state.
- Alert checks run inside `getState` and `recordMinute5`. On the standalone server the dedicated lock timer calls `recordMinute5` on clock boundaries (default every minute). On the Space host, the 1-minute capture cron described in `DATA-PLAN.md` calls it.
- The action endpoint matches the Space host: `POST ./actions` with `Content-Type: application/json` and body `{ "action": name, "args": {...} }`; success is `{ "data": result }`, errors are HTTP 4xx/5xx with `{ "error": message }`. Requests without JSON content type get HTTP 415; bodies over 64 KB get HTTP 413.

## History and audit notes

- `getState` returns only the newest 25 ledger rows (plus the current window row when it falls outside the slice) and `ledgerTotal`; record stats and the audit summary cover every stored row. The 10-second poll stays bounded as history grows.
- `getHistory` is the paged history action: request `{ limit (1–100, default 25), offset (default 0), status, result, trade, flag, range, search }`; response `{ rows, total, filteredTotal, hasMore, summary, timing, filtered: { right, wrong, trades, pnl, overGrace } }`. `flag` accepts `all`, `quiet`, `late`, or `over-grace`. Filters run on the server. `summary` is the audit summary over all rows; `timing` is the lock timing summary over the matching rows, all rows when no filter is set (`timed`, `withinGrace`, `overGrace`, fetch and lock-delay averages/maxima, and largest over-grace excess); `filtered` totals cover all matching rows, not only the page.
- Migration `0013_audit_settlement_proof.sql` adds four settlement proof fields to `windows`: raw Kalshi result, payout value, market status, and settlement time. `gradePending` writes them in the same update as the grade. Earlier rows stay null and are labeled legacy: their proof is rebuilt from the stored result and expiration value. "Proof captured" means all four fields (raw result, payout value, status, settlement time); rows with only some fields are labeled partial proof, never a complete raw snapshot.
- After a window locks, the one decision card on the Call tab reads only the recorded row: direction, confidence, UP/DOWN split, flip risk, ask, edge, target, spot, $5 paper terms, and P&L. Yes/No book quotes and the clock stay live.
- The History tab opens the full history view with status, result, paper-trade, flag (including Over grace), date-range, and ticker filters. A timing summary follows the active filters and shows fetch and lock-delay averages and maxima, timed/within-grace/over-grace counts, and the largest over-grace excess for the matching rows only. The filtered record line also shows the matching over-grace count. Rows load in pages of 25 on demand (Show 25 more, Show all, Refresh); exports fetch all matching rows. Each window expands to show its settlement proof and three compact check lines (card, lock receipt, settlement math). Failure details appear only when a check fails.
- `server/src/audit.ts` is shared by server and client. `server/src/actions.ts` builds the `getHistory` aggregate `summary` with `summarizeAudit`; per-row audit checks run on the client from the returned page rows. `getState` carries no per-row audit objects and no top-level audit summary. `summarizeAudit` and `auditRow` return pass/fail/unknown status: a row with no point-in-time receipt (legacy) or no captured expiration value is unknown — counted separately (`summary.unknown`, `summary.proofPartial`), never as matched, and `allMatch` is false while any unknown exists. A stored receipt that fails strict parsing (checked count ≠ factor list, duplicate/out-of-range ranks, unparseable timestamps) is a failure (`pointInTimeMalformed`), not legacy. A graded row with a raw Kalshi result but no expiration value labels the strike check unknown instead of permanently failing settlement.
- Void rows (`status = "void"`) come from void/cancelled markets, or a settled/finalized market with no result. They are excluded from wins, losses, pending, P&L, and audit checks; the history filter has a Void option, and CSV exports include fill columns.
- Paper fill realism applies to new rows only. `server/src/paper.ts` `planPaperFill` walks the stored Kalshi ask ladder: `FILLED`, `PARTIAL` (walks to worse levels; stake stores the real entry cost, still <= $5), `THIN` (no trade when no depth), or `UNKNOWN` (legacy label: order book missing — new rows record NO TRADE instead of a quoted-ask fill). Old rows keep null fill fields and unchanged audit rules.
- `getState` also returns `feedHealth` and `evidence`: calibration bands with 95% Wilson intervals (minimum 20 graded calls per band), brain vs market paired Brier with 100/200 checkpoints, a 29-factor scoreboard from stored `factors_json` (high weight = 2% or more), and edge confidence against market favorite, always UP, coin flip, and momentum baselines on the same paired graded windows. Edge confidence shows Kronos hit rate, each baseline hit rate, the gap, a 95% range (paired normal for win/loss baselines; Wilson minus 50% for coin flip), and required total N for 80% power at the observed edge (minimum 20 paired windows). Retired `extreme-v2` rows are excluded. These are display evidence only and never move the call or weights.
- Point-in-time input audit (migration `0015_point_in_time_inputs.sql`): every new recorded row stores `factor_inputs_json`, with one newest input timestamp (ISO time) and one SHA-256 input fingerprint for each of the 29 factors. The lock check compares all 29 timestamps with the scheduled minute-5 lock time (`open_time` + 5 minutes) plus the fetch grace stored on the row at lock time, not the actual late record time (`locked_at`); any later input sets `ok=false` and lists its rank in `afterLock`. `getState` ledger rows carry the compact `pointInTime` summary and traded `lockReceipt` includes it; `getHistory` rows also carry the full `factorInputs` array, and JSON export includes both. Audit has a separate inputs check and mismatch count; legacy rows without a receipt audit as unknown (not matched) and stay unchanged. When any input is after the lock time, the new paper trade is blocked (`trade=0`, no stake, contracts, fee, or entry cost), the call is still recorded, and history is not rewritten.
- Lock timing fields (migration `0016_lock_timing.sql`): every new recorded row stores `fetch_ms` (data fetch duration for the lock attempt) and `lock_delay_ms` (`locked_at` minus `open_time` + 5 minutes) to check whether the 20-second grace fits production. Both appear in `getState` ledger rows, `getHistory` rows, JSON/CSV export, and the history audit timing line. Old and missed rows keep null.
- Lock grace storage (migration `0017_lock_grace.sql`): every new recorded row stores `grace_ms`, the fetch grace used by its input check at lock time. It appears in `getState` ledger rows, `getHistory` rows, JSON/CSV export, and the history audit timing line. The input audit and timing line use the row's stored grace, so a later grace change does not re-audit or relabel old rows. Rows without `grace_ms` keep the original fixed 20-second grace. Old and missed rows keep null.
- Lock timing summary: shared helpers in `server/src/audit.ts` (`rowOverGraceMs`, `isOverGrace`, `summarizeTiming`) use each row's stored grace (legacy rows use 20 seconds) and skip rows without `lock_delay_ms`. `getHistory` returns a timing summary for the matching rows (all rows when no filter is set) and a filtered over-grace count; the Over grace flag filter uses the same helper. The History tab audit shows the filtered summary, the over-grace count, and the filtered count.

## Changes from the original Kronos source

- `client/pwa/` (manifest, service worker, icons), PWA injection in `client/build.mjs`, and Apple/PWA tags in `client/index.html`.
- `server/src/push.ts` (VAPID + RFC 8291 encryption + endpoint allowlist) and `drizzle/0010_push_alerts.sql`.
- Push actions in `server/src/actions.ts`: `getPushKey`, `subscribePush`, `updatePushPrefs`, `unsubscribePush`, `sendTestPush`; alert dispatch in `getState` and `recordMinute5`.
- Alerts card in `client/src/App.tsx` with Enable alerts, four switches (minute-5 call lock, paper trade settled, Flip risk, Quiet Zone), Send test alert, and iPhone guidance.
- Earlier audit fixes and migration `0009_windows_quiet_uncapped.sql`, as recorded in `DATA-PLAN.md`.
- Standalone Bun server in `server/src/standalone.ts` with `bun run start`, `.env.example`, and the `standalone.js` build.
- `Dockerfile`, `.dockerignore`, and `DEPLOY.md` for running the standalone server with HTTPS and a persistent `/data` disk.
- Migration `0011_lock_receipt_scheduler.sql`: fixed lock receipt columns (`locked_at`, `entry_cost`) on `windows` with backfill for existing rows, plus `scheduler_state` for the autonomous lock timer heartbeat and missed-window tracking. The live card and ledger row show the same lock receipt, and the UI warns about late or missed locks.
- Migration `0012_push_trade_settled.sql`: adds `push_subscriptions.trade_settled` (default 1). `gradePending` sends one Web Push settlement alert per locked paper trade with Result and P&L, using the existing subscriptions, VAPID keys, and `push_alert_log` claim (`<ticker>:trade_settled`). No-trade rows and already-claimed settlements do not alert.
- Migration `0013_audit_settlement_proof.sql`, `server/src/audit.ts`, and `client/src/AuditPanel.tsx`: full history with filters, per-window Kalshi settlement proof captured at grade time, and a visible card-to-recorded-row check. The live call card uses the recorded row after lock.
- Migration `0014_ops_followups.sql`: fill columns on `windows`, push delivery/snooze/mute/feed-health columns on `push_subscriptions`, and the `feed_health` table. Adds backups/restore (`server/src/backups.ts`, `server/src/restore.ts`), outside uptime ping, proxy-aware rate limit, stale-feed alerts, paper fill checks, void grading, calibration/factor scorecards, alert snooze/mute with Quiet Zone cap, and the Playwright browser smoke test.
- Migration `0015_point_in_time_inputs.sql` and `server/src/point-in-time.ts`: adds `windows.factor_inputs_json` for the per-factor input timestamp and SHA-256 fingerprint receipt, the lock-time future-input check, and the audit inputs check.
- Migration `0016_lock_timing.sql`: adds `windows.fetch_ms` and `windows.lock_delay_ms` to measure fetch duration and lock delay in production.
- Migration `0017_lock_grace.sql`: adds `windows.grace_ms` to store the grace used at lock time for each row.
- Migration `0018_push_owner_token_claim_status.sql`: per-device push owner token (hash stored) and claim status for alert delivery recovery.
- Migration `0019_record_integrity_indexes.sql`: record-integrity indexes, gate version / lock-receipt source labeling, void timestamp, tau unique-index parity, and value-guard triggers. Old migrations are never edited; see `drizzle/README.md`.
- For GitHub builds only: SDK dependency pinned to its public repo, `@libsql/client` added, and the SDK build flag set in `client/build.mjs`.
