# Deploy Kronos with Docker

This runs the standalone server in one container. It is the same app as
the Kronos Space (same client, brain, and three actions:
`exportReadOnly`, `getState`, `recordMinute5`; era `kronos29-methA`),
with its **own separate database and record** — never merged with or
imported from the canonical Space record. GitHub Pages is only a
labeled static preview; this hosted server is the full app.

It serves the web app and `/actions`, applies the database migrations
at startup (0001–0022; 0022 is additive Space-parity shadow
logs/quiet counters), and runs its own minute-aligned timer calling
`recordMinute5` every minute. No browser tab, manual refresh, or
external cron is needed for the minute-5 lock, grading, shadow logs,
or Quiet counters. The container listens on plain HTTP port 3000; put
HTTPS in front of it (Caddy, nginx, or your host's HTTPS proxy) —
Basic-auth credentials must not travel over plain HTTP.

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
cat > kronos.env <<'ENVEOF'
AUTH_USER=kronos
AUTH_PASSWORD=change-me-to-a-long-random-password
TRUST_PROXY=true
ENVEOF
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

- `/data` holds the SQLite database at `/data/kronos.db` — this
  server's own record. Persist it; keep one container using this disk.
  Do not run several copies on the same file database.
- The container runs as user `bun` (uid 1000). Docker named volumes work as they are. For a host bind mount or a platform disk at `/data`, make it writable by uid 1000, for example: `sudo chown -R 1000:1000 /srv/kronos-data`. If your host cannot do that, start the container with `--user 0:0`.
- `AUTH_USER` and `AUTH_PASSWORD` are required: the server refuses to start without them (fail-closed), because anyone with the URL could otherwise open the app and call write actions. Authenticated requests are the owner (so owner-only `exportReadOnly` works); the scheduler and unauthenticated local mode are non-owner and export fails closed there. `ALLOW_UNAUTHENTICATED=1` disables auth for local development only. The bare server binds `127.0.0.1` by default; the Docker image sets `HOST=0.0.0.0` inside the container, so control exposure with the port mapping / reverse proxy.
- Optional: `LOCK_INTERVAL_MS` (default `60000`, minimum `5000`, capped at `60000`; `0` turns the lock timer off for local tests only — do not set it in production). `BASE_PATH` only when serving under a path prefix. Pre-parity `ALERT_INTERVAL_MS` (push alerts, removed) is no longer read.
- Automatic backups run at startup and every 24 hours into `/data/backups` by default and keep the newest 5 files (`BACKUP_DIR`, `BACKUP_KEEP`, `BACKUP_INTERVAL_MS`). Each backup uses SQLite `VACUUM INTO`, so it is a consistent single file even with WAL on. Set `BACKUP_DIR` to a separate mounted disk for stronger protection. Set `BACKUP_INTERVAL_MS=0` only for local tests.
- Check it with `curl http://127.0.0.1:3000/healthz`. It returns only `{"ok":true}` (minimal liveness; no database or backup details for unauthenticated callers). The image also has a Docker health check on `/healthz`.
- To use an outside uptime check, set `UPTIME_PING_URL` to your monitor's ping URL (for example healthchecks.io). The server sends one GET after each successful scheduler tick. A failed ping is logged but does not stop the timer.
- Snapshot rows older than 48 hours are pruned by the Space snapshot store; ledger/shadow rows are never deleted.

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
- Persist `/data` so the record, shadow logs, and Quiet counters survive restarts. This record is separate from the canonical Space record — never copy/merge databases between them.
- Set `AUTH_USER` and `AUTH_PASSWORD`. Terminate HTTPS before the container.
- Leave `LOCK_INTERVAL_MS` at its default (`60000`) or another value of at least `5000`. The timer starts with an immediate tick and then aligns to clock boundaries.
- Check `/healthz`, then open the app: Call tab shows the decision card, Quiet Zone, countdown ring, and the one headline "Record"; History and More tabs load. After a window settles, its ledger row grades on official settlement.
- Upgrading a pre-parity database: startup applies migration 0022 (additive only — six Space shadow/counter tables plus `missed_reason`/`shadow_version` columns; old rows and repo-only tables/columns are preserved untouched, nothing backfilled). Back up first anyway.
- Run `bun run typecheck`, `bun run test`, and `bun run build` before shipping. The image applies migrations through 0022 automatically on startup.
- Backups: list them with `docker run --rm -v kronos-data:/data kronos bun server/dist/restore.js --dir /data/backups --list` (`--list` is a flag and takes no argument; `--dir` chooses the folder). Restore with the container stopped: `docker run --rm -v kronos-data:/data kronos bun server/dist/restore.js /data/backups/kronos-YYYYMMDD-HHMMSS-mmm.db`. The restore checks SQLite integrity and the `windows` table first, saves the previous database beside it as `*.before-restore-<stamp>.db`, and removes stale WAL/SHM files. Outside Docker use `bun run restore -- <backup-file>` (or `--db <database-file>` to override `DATABASE_PATH`).

## Managed hosts

Config-as-code is committed for three hosts. All of them: deploy this
repository's `Dockerfile`, attach a persistent volume at `/data`, set
`AUTH_USER` + `AUTH_PASSWORD` + `TRUST_PROXY=true`, keep exactly one
instance (single SQLite writer), health path `/healthz`. The hosted
record is separate from the canonical Space record — never merge them.
Prices checked 2026-12-28; re-check before committing a card.

### Railway (recommended — free, no card)

`railway.toml` at the repo root. Free plan: $0, no credit card, $5 of
usage credit every month (new accounts also get a one-time $5/30-day
trial), 0.5 GB volume, HTTPS on `*.up.railway.app`. Kronos idles at
~85 MB RAM, so metered usage is roughly $1.50/month — inside the free
credit. Free services sleep after ~5–10 minutes without outbound
traffic; Kronos polls market feeds every minute, which keeps it awake,
but if the credit ever runs out the service is suspended until the
next month (windows in between grade as missed — honest, not backfilled).
Hobby ($5/mo, card required) removes sleeping and raises the volume to
5 GB if that ever matters.

1. railway.com → sign in with GitHub → New Project → Deploy from GitHub
   repo → `BrxthaKnxwledge/kronos` (branch `main`).
2. Service → Variables: `AUTH_USER`, `AUTH_PASSWORD`, `TRUST_PROXY=true`,
   and `RAILWAY_RUN_UID=0` (Railway volumes mount root-owned; the image
   runs as `bun`/uid 1000 and could not write `/data` otherwise).
3. Service → Settings → Volumes → add volume, mount path `/data`.
4. Service → Settings → Networking → Generate Domain (public HTTPS URL).
5. Open the URL, sign in with the Basic-auth credentials, check the
   Call tab; `curl https://<domain>/healthz` should return `{"ok":true}`.

### Fly.io (free with card on file)

`fly.toml` at the repo root. Free plan: $5/month of usage included once
a card is added (no card = $1 credit, machines stopped after 5 minutes
— unusable). shared-cpu-1x/256 MB ($2.19/mo) + 1 GB volume ($0.15/mo)
≈ $2.34/mo, inside the allowance; exceeding $5 in a month bills the
whole month, so set a billing alert. `auto_stop_machines = "off"` and
`min_machines_running = 1` are already set — the timer must run 24/7.

```bash
fly launch --no-deploy            # accept/adjust the app name in fly.toml
fly volumes create kronos_data --size 1 --region iad
fly secrets set AUTH_USER=... AUTH_PASSWORD=...
fly deploy
```

### Render (paid only — Free does not work)

`render.yaml` blueprint. Render Free sleeps after 15 idle minutes and
cannot attach a persistent disk, so it cannot run Kronos. Starter
($7/mo) + 1 GB disk ($0.25/mo) = $7.25/mo. Prefer Railway or Fly.

### Not suitable

Cloudflare Containers requires the $5/mo Workers Paid plan and its disk
is ephemeral (resets on sleep) — no persistent SQLite volume, so it
cannot host Kronos as-is. Koyeb closed its free plan to new signups
($29/mo Pro). Oracle Cloud Always Free (ARM VM) is $0 but needs a
credit/debit card for identity verification and manual VM/Docker/Caddy
setup; idle instances can be reclaimed.

## After deploy

- On iPhone: open the HTTPS URL in Safari, tap Share, then Add to Home Screen. Open Kronos from its icon (PWA manifest/service worker + pull-to-refresh included).
- Automatic backups live in `/data/backups` by default. For an off-host copy, also copy the backup files to another machine or use `BACKUP_DIR` on a separate mounted disk. Manual cold copies still work: stop the container and copy `/data` including any `-wal` and `-shm` files.
- The server needs outbound HTTPS for the public market feeds. The image includes CA certificates for this.
