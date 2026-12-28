# Kronos — paper-only BTC 15m (Space slug: kronos)

Brain = ONLY 29 ranked factors. Available weighted, unavailable weight 0
labeled, renormalize transparently. Base weights %: 1:14 2:7 3:7 4:6 5:6
6:8 7:5 8:4 9:3 10:6 11:4 12:4 13:4 14:3.5 15:3.5 16:3.5 17:3 18:2.5
19:2.5 20:2 21:2 22:1.5 23:1.5 24:1.5 25:1 26:1.5 27:1.5 28:1 29:0.5
(base sum 110.5; effective weights renormalized to 100 across available).
Exact Kalshi floor_strike, final-60 BRTI avg, tie UP. Minute-5 lock, $5
paper, NO TRADE discipline, Quiet Zone cap 58. No other bot references.
Paper only — no orders, no keys, no real money.

Public repository: https://github.com/BrxthaKnxwledge/kronos

## Three surfaces, one app

- **Kronos Space (canonical).** The live Space app and its record are
  canonical. Nothing here merges into, imports from, or rewrites it.
- **Hosted standalone server (this repo).** Functions exactly like the
  Space app: the same client, the same brain/actions
  (`server/src/actions.ts`, `radar.ts`, `exportReadOnly.ts` ported
  verbatim from the Space), and exactly the Space's three actions —
  `exportReadOnly`, `getState`, `recordMinute5`. Brain era tag
  `kronos29-methA`. It keeps its **own separate database and record** on
  its own disk; that record is never merged with the Space record.
  Its own minute-aligned timer calls `recordMinute5` every minute, so
  locking/grading/Quiet counters run with no browser open. Auth is
  fail-closed (see DEPLOY.md); backups and `/healthz` included.
- **GitHub Pages (static preview only).** Pages serves static files and
  cannot run the server, so when the actions endpoint is unreachable the
  client shows a labeled public BTC spot preview ("Preview feed only —
  live Kronos call in Space") with no call, probability, or record
  invented. That fallback is the only client divergence from the Space.

Pre-parity repo-only features (Web Push alerts, paged history/audit
action) were removed to match the Space exactly. Their tables/columns
are retained in the database (union schema, additive migration 0022)
for migration safety; the Space brain never reads or writes them, and
the owner-only export covers exactly the 11 Space tables.

See GITHUB-BUILD.md for build/run steps and DEPLOY.md for Docker with
HTTPS and a persistent SQLite disk.
