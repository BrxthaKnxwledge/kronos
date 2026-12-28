# Building Kronos on GitHub

This is the complete source for the public `BrxthaKnxwledge/kronos` repository: iOS Home Screen support, Web Push alerts, the test alert button, the full history and audit view, and all earlier fixes.

## Requirements

- Bun 1.3.10 (the repo's `packageManager` version).
- The Space SDK comes from the public repo `kenn/hatch-space-sdk`, pinned to the v0.14.0 commit in `package.json`.

## Build

```bash
bun install
bun run typecheck
bun run build
```

Outputs:

- `client/dist/` — the web app, including `assets/pwa/` (hashed manifest, icons, and service worker) and the injected PWA links in `index.html`.
- `server/dist/actions.js` — the server action bundle for the Space host.
- `server/dist/standalone.js` — the standalone Bun server bundle.

## Run the standalone Bun server

```bash
bun install
bun run build
bun run start
```

`bun run start` runs `server/src/standalone.ts` with Bun. On startup it:

- creates the database folder and opens SQLite at `DATABASE_PATH`;
- applies all Drizzle migrations in `drizzle/` (0001–0013); running again is safe. The server stops with a clear error if the migrations folder is missing;
- serves the built app from `client/dist` at `/` and handles `POST /actions` (JSON only, 64 KB body limit);
- serves `GET /healthz` (returns `{"ok":true}`; stays open when auth is on, for host health checks);
- starts its own minute-aligned lock/grade timer (`LOCK_INTERVAL_MS`, default 60 seconds): it runs `recordMinute5` at startup and on clock boundaries, so the minute-5 lock lands at :05/:20/:35/:50 UTC without a browser request. Each run records the minute-5 call, marks missed windows, grades settled windows, and sends timer-driven push alerts when enabled. No browser tab, refresh, or external cron is needed. `ALERT_INTERVAL_MS=0` makes timer ticks skip push alert checks; the lock timer keeps running. `getState` can still check alerts when a browser polls.
- can require HTTP Basic auth when `AUTH_USER` and `AUTH_PASSWORD` are set.

`SIGINT` / `SIGTERM` stops the timer, waits for any running alert check to finish, then closes the server and database.

You can also run the built bundle: `bun server/dist/standalone.js` (same settings; keep the `drizzle/` folder and `client/dist/` in place).

### Settings (environment variables)

Copy `.env.example` to `.env` if you want to change defaults. Bun loads `.env` automatically.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port. Hosts usually set this for you. |
| `HOST` | `0.0.0.0` | Network address to listen on. |
| `DATABASE_PATH` | `./data/kronos.db` | SQLite database file. Put it on a persistent disk. `DATABASE_URL` can be set instead. |
| `BASE_PATH` | empty | URL path prefix when served under a subpath, for example `/kronos`. |
| `LOCK_INTERVAL_MS` | `60000` | Milliseconds between the server's own minute-aligned lock/grade ticks. Minimum `5000`; `0` turns the lock timer off for local tests only. |
| `ALERT_INTERVAL_MS` | `60000` | Timer-driven alert check setting. Set `0` to make timer ticks skip push alert checks while the lock/grade timer keeps running. When positive and `LOCK_INTERVAL_MS` is unset, it also sets the lock timer interval. Minimum when on is `5000`. |
| `AUTH_USER` | empty | Username for optional HTTP Basic auth. Set it together with `AUTH_PASSWORD` to protect the app and `/actions` (except `/healthz`). |
| `AUTH_PASSWORD` | empty | Password for optional HTTP Basic auth. Set it together with `AUTH_USER`. Use HTTPS. |
| `CLIENT_DIST` | `./client/dist` | Folder with the built client. |
| `MIGRATIONS_DIR` | `./drizzle` | Folder with the Drizzle migration files. |

### Deployment notes

- **Docker with HTTPS and a persistent disk:** see [DEPLOY.md](DEPLOY.md) for the `Dockerfile`, `docker run` command, HTTPS reverse proxy example, and disk permissions.
- **GitHub Pages only serves static files.** It cannot run this server, so live data, saved windows, and alerts do not work on GitHub Pages. Use a host that runs a long-lived Bun process (for example Render, Railway, Fly.io, or a VPS).
- Use a persistent disk for `DATABASE_PATH`; otherwise each deploy loses the database. Use one server instance with file SQLite.
- The server needs outbound HTTPS access to the market data feeds and to the push services (Apple, Google, Mozilla, Microsoft).
- Use an HTTPS address (a reverse proxy or the host's HTTPS URL) for iPhone Home Screen install and Web Push. The server itself listens on plain HTTP.
- The standalone server has no login by default. Anyone with the URL can open the app and call its actions. For a public deployment, set `AUTH_USER` and `AUTH_PASSWORD` (the browser asks once with an HTTP Basic auth prompt), or put your own auth proxy in front. Use HTTPS either way.
- `POST /actions` requires `Content-Type: application/json` and rejects bodies over 64 KB. It is limited to 60 requests per minute per client address; extra requests get HTTP 429 with `Retry-After`. Behind a reverse proxy, all clients may share the proxy's address, so the limit can apply to the group. With auth off, anyone can still call the endpoint, so avoid exposing it unprotected.
- iPhone push alerts need a Home Screen install on iOS 16.4 or newer, and the server must keep running so its timer can send alerts.

## GitHub Actions

The workflow in `.github/workflows/ci.yml` runs on every push. It installs Bun 1.3.10, installs packages from the lockfile, runs the typecheck, builds the server (action bundle and standalone bundle), and builds the client.

Example GitHub Actions steps:

```yaml
- uses: oven-sh/setup-bun@v2
  with:
    bun-version: 1.3.10
- run: bun install --frozen-lockfile
- run: bun run typecheck
- run: bun run build
```

## Home Screen and alerts notes

- Built assets live under `./assets/*`; the manifest and service worker live under `./assets/pwa/`. The service worker scope is only `./assets/pwa/`.
- The manifest uses `crossorigin="use-credentials"` so cookies are sent when the browser fetches it (needed on the Space host, harmless on the standalone server).
- Alerts need HTTPS, a Home Screen install on iPhone/iPad (iOS 16.4+), and a running server. A locked $5 paper trade sends one settlement alert with Result and P&L when it is graded; event key `<ticker>:trade_settled` is claimed in `push_alert_log` so it cannot send twice. The Alerts card has a switch for it (`tradeSettled`, default on).
- The VAPID key pair is created on first use and stored in the `push_config` table. Subscriptions and the alert dedupe log are in `push_subscriptions` and `push_alert_log`.
- Alert checks run inside `getState` and `recordMinute5`. On the standalone server the dedicated lock timer calls `recordMinute5` on clock boundaries (default every minute). On the Space host, the 1-minute capture cron described in `DATA-PLAN.md` calls it.
- The action endpoint matches the Space host: `POST ./actions` with `Content-Type: application/json` and body `{ "action": name, "args": {...} }`; success is `{ "data": result }`, errors are HTTP 4xx/5xx with `{ "error": message }`. Requests without JSON content type get HTTP 415; bodies over 64 KB get HTTP 413.

## History and audit notes

- `getState` returns only the newest 25 ledger rows (plus the current window row when it falls outside the slice) and `ledgerTotal`; record stats and the audit summary cover every stored row. The 10-second poll stays bounded as history grows.
- `getHistory` is the paged history action: request `{ limit (1–100, default 25), offset (default 0), status, result, trade, flag, range, search }`; response `{ rows, total, filteredTotal, hasMore, summary, filtered: { right, wrong, trades, pnl } }`. Filters run on the server. `summary` is the audit summary over all rows; `filtered` totals cover all matching rows, not only the page.
- Migration `0013_audit_settlement_proof.sql` adds four settlement proof fields to `windows`: raw Kalshi result, payout value, market status, and settlement time. `gradePending` writes them in the same update as the grade. Earlier rows stay null and are labeled legacy: their proof is rebuilt from the stored result and expiration value.
- After a window locks, the live call card (cockpit, SIGNAL, confidence, sticky bar) reads only the recorded row: direction, confidence, UP/DOWN split, flip risk, ask, edge, target, spot, $5 paper terms, and P&L. Yes/No book quotes and the clock stay live.
- The `History · Audit` menu item opens the full history view with status, result, paper-trade, flag, date-range, and ticker filters. Rows load in pages of 25 on demand (Show 25 more, Show all, Refresh); exports fetch all matching rows. Each window expands to show its settlement proof and three compact check lines (card, lock receipt, settlement math). Failure details appear only when a check fails.
- `server/src/audit.ts` is shared by server and client. `server/src/actions.ts` builds the `getHistory` aggregate `summary` with `summarizeAudit`; per-row audit checks run on the client from the returned page rows. `getState` carries no per-row audit objects and no top-level audit summary. `summarizeAudit` and `auditRow` return pass/fail flags and failure messages.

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
- For GitHub builds only: SDK dependency pinned to its public repo, `@libsql/client` added, and the SDK build flag set in `client/build.mjs`.
