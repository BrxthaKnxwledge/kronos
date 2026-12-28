# Deploy Kronos with Docker

This runs the standalone server in one container. It serves the web app and `/actions`, applies the database migrations at startup (up to 0019), and runs its own minute-aligned lock/grade timer. No browser tab, manual refresh, or external cron is needed for the minute-5 lock and settlement grading. The container listens on plain HTTP port 3000. Put HTTPS in front of it (Caddy, nginx, or your host's HTTPS proxy), because iPhone Home Screen push alerts need HTTPS.

## 1. Build the image

The base image is version-tag pinned (`oven/bun:1.3.10-slim`), not digest
pinned — see the comment at the top of the `Dockerfile` for why and how to
pin a verified digest. The build stage prunes Playwright (CI-only
devDependency); it is never installed into the image.

```bash
docker build -t kronos .
```

## 2. Run with a persistent disk

Create an env file for the credentials first — never pass the password
with `-e` on the command line, where it lands in shell history and the
process list:

```bash
cat > kronos.env <<'EOF'
AUTH_USER=kronos
AUTH_PASSWORD=change-this-to-a-long-random-password
TRUST_PROXY=true
EOF
chmod 600 kronos.env
```

(The env file is still plaintext on the host, and anyone with Docker
access can read container env values with `docker inspect` — keep both
the file and Docker access restricted. The env file only keeps the
password out of shell history and `ps` output.)

```bash
docker volume create kronos-data

docker run -d --name kronos --restart unless-stopped \
  -p 127.0.0.1:3000:3000 \
  -v kronos-data:/data \
  --env-file kronos.env \
  kronos
```

- `/data` holds the SQLite database at `/data/kronos.db`. Keep one container using this disk. Do not run several copies on the same file database.
- The container runs as user `bun` (uid 1000). Docker named volumes work as they are. For a host bind mount or a platform disk at `/data`, make it writable by uid 1000, for example: `sudo chown -R 1000:1000 /srv/kronos-data`. If your host cannot do that, start the container with `--user 0:0`.
- `AUTH_USER` and `AUTH_PASSWORD` are required: the server refuses to start without them (fail-closed), because anyone with the URL could otherwise open the app and call write actions. `ALLOW_UNAUTHENTICATED=1` disables auth for local development only. The bare server binds `127.0.0.1` by default; the Docker image sets `HOST=0.0.0.0` inside the container, so control exposure with the port mapping / reverse proxy.
- Optional: set `LOCK_INTERVAL_MS` (default `60000`, minimum `5000`; `0` turns the lock timer off for local tests only) and `ALERT_INTERVAL_MS` (default `60000`; `0` makes timer ticks skip push alert checks, but keeps the lock/grade timer running). Set `BASE_PATH` only when serving under a path prefix. Do not set `LOCK_INTERVAL_MS=0` in production.
- Automatic backups run at startup and every 24 hours into `/data/backups` by default and keep the newest 5 files (`BACKUP_DIR`, `BACKUP_KEEP`, `BACKUP_INTERVAL_MS`). Each backup uses SQLite `VACUUM INTO`, so it is a consistent single file even with WAL on. Set `BACKUP_DIR` to a separate mounted disk for stronger protection. Set `BACKUP_INTERVAL_MS=0` only for local tests.
- Check it with `curl http://127.0.0.1:3000/healthz`. It returns only `{"ok":true}` (minimal liveness; no database or backup details for unauthenticated callers). The image also has a Docker health check on `/healthz`.
- To use an outside uptime check, set `UPTIME_PING_URL` to your monitor's ping URL (for example healthchecks.io). The server sends one GET after each successful scheduler tick. A failed ping is logged but does not stop the timer.
- Snapshot rows older than 48 hours are deleted automatically when a new snapshot is stored, which bounds database growth from the live order-book history. Ledger rows and settlement proof are never deleted.

## 3. Put HTTPS in front

Point your domain at the host and reverse-proxy HTTPS to `127.0.0.1:3000`. Caddy example (`/etc/caddy/Caddyfile`):

```
kronos.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

Caddy gets and renews the certificate automatically. nginx or your host's HTTPS proxy works too. Forward all paths: `/`, `/actions`, `/assets`, and `/healthz`.

Set `TRUST_PROXY=true` when a trusted reverse proxy sits in front of the container. The action rate limit (60 requests per minute) then uses the last `X-Forwarded-For` address — the one your single trusted proxy appended for the client it saw; earlier client-supplied entries are spoofable and ignored — or `X-Real-IP` when that header is absent, so each real client gets its own limit. This assumes exactly one appending proxy hop; with more hops the bucket is the nearest proxy (coarser, still not spoofable). Leave `TRUST_PROXY=false` when clients connect directly: otherwise a client can spoof the header and get extra requests. Only enable it behind a proxy that sets these headers. Keep `AUTH_USER` and `AUTH_PASSWORD` set (or add auth in the proxy) before public use.

## Deployment checklist

- Keep one container/instance using the `/data` SQLite file. Do not run two servers on the same database file.
- Persist `/data` so the schedule heartbeat, ledger, and lock receipts survive restarts.
- Set `AUTH_USER` and `AUTH_PASSWORD`. Terminate HTTPS before the container.
- Leave `LOCK_INTERVAL_MS` at its default (`60000`) or another value of at least `5000`. The timer starts with an immediate tick and then aligns to clock boundaries. `ALERT_INTERVAL_MS=0` is safe: it turns off timer-driven push alert checks only, not locking or grading.
- Check `/healthz`, then open the app and confirm the SIGNAL panel shows the live call and no lock-timer warning. After a settle, confirm the ledger row shows the lock receipt (`locked at`, entry ask, contracts, fee, entry cost, brain version) and `P&L`. Enable alerts on a device and confirm the Alerts card shows the Paper trade settled and Stale feed warning switches, the last delivery line, and the Snooze and Mute buttons. A test alert shows accepted or failed with HTTP status in Delivery status; a failed send is retried once.
- Open the Feed health / evidence panel. Confirm feed checks and stale flags show, and that calibration bands, brain vs market Brier, edge confidence against the four baselines, and the factor scoreboard load.
- After a lock, open History · Audit and confirm `Point-in-time inputs = timestamps not after lock` passes. New rows store 29 factor timestamps and SHA-256 fingerprints in `factor_inputs_json`; legacy rows show no input receipt and audit as unknown — never counted as matched. Any input after the scheduled minute-5 lock time (open time + 5 minutes) plus a 20-second fetch grace blocks the paper trade and fails the input check. New rows also store `fetch_ms` (data fetch duration), `lock_delay_ms` (actual lock time minus the scheduled minute-5 time), and `grace_ms` (the grace used for that row's input check at lock time). The audit timing line and input check use the row's stored grace, so later grace changes do not relabel old rows. Rows without `grace_ms` keep the original 20-second grace.
- Paper fill checks apply only to new rows: FILLED, PARTIAL (real entry cost as stake), THIN (no trade), or NO TRADE when the order book is missing (older rows may carry the legacy UNKNOWN fill label). A void or cancelled market grades as VOID, stays out of the record, and is skipped by audit checks. Old rows keep their values.
- Open Menu → History · Audit. Confirm the `CARD ↔ ROW CHECK · ALL ROWS` headline (always covers all rows, not only filtered rows; with active filters it shows a scope line): ALL MATCH only when every checked row fully verified; legacy rows without an input receipt/expiration value show as UNKNOWN (not matched, not a failure), filters work (including Void and Over grace), and a graded window shows its settlement proof (complete raw Kalshi snapshot — raw result, payout value, status, and settlement time — for rows graded on this version; partial proof and legacy rows are labeled as such). The `TIMING SUMMARY` shows fetch and lock-delay averages and maxima, the number of timed rows, and the over-grace count. Confirm the call card matches the recorded row after lock.
- Run `bun run typecheck`, `bun run build`, and `bun run test` before shipping. The image applies migrations through 0019 automatically on startup.
- Backups: list them with `docker run --rm -v kronos-data:/data kronos bun server/dist/restore.js --dir /data/backups --list` (`--list` is a flag and takes no argument; `--dir` chooses the folder). Restore with the container stopped: `docker run --rm -v kronos-data:/data kronos bun server/dist/restore.js /data/backups/kronos-YYYYMMDD-HHMMSS-mmm.db`. The restore checks SQLite integrity and the `windows` table first, saves the previous database beside it as `*.before-restore-<stamp>.db`, and removes stale WAL/SHM files. Outside Docker use `bun run restore -- <backup-file>` (or `--db <database-file>` to override `DATABASE_PATH`).

## Managed hosts

On Fly.io, Render, Railway, or a similar host: deploy this repository with the `Dockerfile`, attach a persistent disk or volume at `/data`, set `AUTH_USER` and `AUTH_PASSWORD`, and let the host provide HTTPS. Use container port `3000` and health path `/healthz`. Keep one instance.

## After deploy

- On iPhone: open the HTTPS URL in Safari, tap Share, then Add to Home Screen. Open Kronos from its icon, then turn alerts on.
- Automatic backups live in `/data/backups` by default. For an off-host copy, also copy the backup files to another machine or use `BACKUP_DIR` on a separate mounted disk. Manual cold copies still work: stop the container and copy `/data` including any `-wal` and `-shm` files.
- The server needs outbound HTTPS for the market feeds and push services. The image includes CA certificates for this.
