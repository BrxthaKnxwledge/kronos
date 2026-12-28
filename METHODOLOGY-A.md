# Kronos Methodology A (2026-12-28)

Audit batch M5/M8/M9/M10/M18/L1/L2, implemented on top of main `3ad6497`.
Boundary: **2026-12-28T15:08:29.000Z** (10:08:29 ET). The exact shipping
commit is named in the delivery report (a commit cannot contain its own
hash). Paper only. Quiet Zone cap stays **58.0**. History is never
rewritten or regraded: every change below is prospective, era/cohort
labeled, and rows before the boundary keep their recorded tags and values.

Brain changes in this batch are **only M8 + L1** (plus L2 paper sizing).
M9/M10 are weight-0 shadows: they never move the call, the $5 book, or
the graded record. Promotion of any shadow needs paired prospective
evidence at the stated checkpoints (100 interim / 200 primary paired
windows per stratum), beating brain and market, and explicit owner
approval — never automatic.

## M5 — Lifetime aggregates, one Brier, labeled

- Removed the silent rolling caps (quiet/radar `.limit(2000)`, tau
  `.limit(4000)`) from every aggregate read. Counts, Brier, and would-P&L
  are now lifetime over all recorded rows (light columns only; display
  slices are labeled "latest N of M lifetime").
- One brain Brier definition everywhere: the **displayed (Quiet-capped)
  probUp** vs official result. Headline Brier is lifetime on-time
  minute-5; paired/head-to-head/radar/methodology comparators use the
  same capped definition on their labeled paired subset (n shown).
  Uncapped reads remain only as explicitly labeled shadow comparators
  (Quiet uncapped-vs-capped, tau brain-at-logging-instant) — never a
  second headline.
- Trade-off, stated plainly: lifetime light-column scans grow with the
  record. That is the honest cost of no rolloff; reintroducing a cap
  would silently change what the numbers mean.

## M8 — HMM underflow: null chop, Quiet fail-closed WAIT (new era)

- Era tag: `kronos29-mA-2026-12-28`.
- When a jump return makes every Gaussian likelihood underflow to 0, the
  HMM posterior is **unknown**: chop = null (never 0%), factor 10
  UNAVAILABLE weight 0, and Quiet is active/WAIT with cap 58 and NO
  TRADE regardless of distance to target. The device Quiet toggle cannot
  switch this canonical rule off in the live read.
- No silent log-space rescue: that is a different estimator and would
  need its own shadow evidence before moving the call.

## M9 — Settlement-shaped shadow, weight 0

- Cohort: `m9-settlement-shaped-shadow-2026-12-28`, logged once per
  window per stratum (minute-5 baseline, 60-45s, 45-30s, 30-15s, 15-5s;
  <5s excluded, no backfill) into `methodology_shadow_log`, graded on
  official settlement with same-instant brain (capped + uncapped) and
  market-mid comparators stored.
- Model: outcome is the final-60s **average**, not the close print.
  Before the final minute, variance-time is T − 2/3 minutes. Inside the
  final minute, locked seconds enter at their estimated locked average
  (weight lockedSecs/60); only the remaining seconds are random
  (variance-time h³/3).
- Caveat: the locked average is estimated from Coinbase trade prints
  (last print per elapsed second, ≥50% coverage required, else the
  shadow is unavailable). It is a labeled proxy for BRTI prints, not
  observed BRTI. The minute-5 baseline is near-identical to the brain by
  construction; the final-minute strata are where M9 evidence matters.

## M10 — Factor-sign verification; corrections shadow weight 0

- Cohort: `m10-corrected-signs-shadow-2026-12-28`, one minute-5 reading
  per window, paired Brier vs displayed brain + market mid. Corrections
  are **bundled** in one shadow brain; individual attribution is not
  claimed. The live brain's signs do not change in this batch.

### Verification evidence (checked 2026-12-28)

- **Coinbase — confirmed maker side.** Coinbase Developer Documentation,
  "Get product trades"
  (https://docs.cdp.coinbase.com/api-reference/exchange-api/rest-api/products/get-product-trades):
  trade `side` indicates the **maker** order side; `buy` is a down-tick
  because the maker buy was removed. Taker side is therefore the
  opposite. The brain historically read Coinbase `side` as taker side,
  inverting Coinbase flow in factors 5/13/15/17 and buyers%. The shadow
  flips it.
- **Kraken — taker side.** Kraken spot trade side is the taker side
  (spot WS trade channel). The brain's Kraken `b`=taker buy / `s`=taker
  sell treatment stands; REST b/s treated as the same convention is an
  **assumption**, not separately proven for REST.
- **OKX — taker side, weaker evidence.** OKX market-trades `side` is
  treated as taker side on available documentation/search evidence; not
  overclaimed as officially proven here.
- **Kalshi fees.** Fee = 0.07 × C × P × (1−P), rounded up. Existing
  Kronos convention (kept per L2 decision) rounds up to whole cents;
  direct-account rounding may be finer (centicent). The whole-cent
  convention is conservative for paper sizing and is labeled, not
  silently changed.

### Shadow corrections bundled

1. Coinbase maker-side flip for factors 5/13/15, factor 17's Coinbase
   leg, and corrected buyers%.
2. Factor 16 (prediction-market gap) excluded (weight 0) — it
   double-counts the market already in factors 1/6 and contaminates
   brain-vs-market comparisons.
3. Factor 3 lead-lag on timestamp-aligned series.
4. Factor 17 taker ratio on a common last-5-minute aligned window.
5. Factor 20 correlation only over consecutive aligned pairs (no
   gap-spanning pairs).
6. Factor 24 RSS tone with word boundaries ("ban" no longer matches
   "bank") and future-dated headlines excluded.
7. Where an aligned/corrected input is unavailable, that factor keeps
   its brain score in the shadow (fallback, disclosed here); the shadow
   still never moves the call.

Correlated factors 1/2/6/16 and logit overconfidence are **not** "fixed"
in the brain by this batch; factor-16 exclusion exists only in the
shadow. Calibration/promotion needs prospective evidence.

### Factor sign table (code inspection, 2026-12-28)

Score + = UP pressure. "Shadow" = correction exists in M10 shadow only.

| # | Factor | Intended sign | Finding |
|---|--------|---------------|---------|
| 1 | Settlement-average path | spot above target → + | Correct as coded; M9 shapes the average in shadow |
| 2 | BRTI constituent divergence | constituents above target → + | Correct |
| 3 | Cross-exchange lead-lag | Coinbase leading up → + | Sign correct; windows unaligned → aligned in shadow |
| 4 | Order-book imbalance decay | bid imbalance → + | Correct |
| 5 | Microstructure toxicity / VPIN | buy flow → + | Coinbase leg inverted (maker side) → flipped in shadow |
| 6 | Target-touch + time-to-flip | touch/flip side | Correct as coded |
| 7 | Liquidity vacuum / stop-hunt | vacuum above → + | Correct |
| 8 | Ask replenishment + cancel ratio | asks pulled → + | Correct (labeled proxy) |
| 9 | Feed latency / stale detector | quality gate, no direction | Correct (neutral) |
| 10 | Regime-switch HMM | trend-up − trend-down | Correct; underflow fixed by M8 |
| 11 | Liquidation cascade | short liquidations → + | Correct (OKX-only proxy) |
| 12 | Perp basis divergence | positive basis → + | Correct |
| 13 | CVD / footprint / absorption | buy CVD → + | Coinbase leg inverted → flipped in shadow |
| 14 | Vol term structure + jump risk | trend/vol expansion | Correct as coded |
| 15 | Final-minute pressure | final-minute buy imbalance → + | Coinbase leg inverted → flipped in shadow |
| 16 | Prediction-market gap | market above brain → + | Sign correct; double-counts/contaminates → excluded in shadow |
| 17 | Taker ratio by exchange | taker buy → + | Coinbase leg inverted; windows unaligned → flipped + aligned in shadow |
| 18 | Volume profile migration | POC migration up → + | Correct |
| 19 | Anchored VWAP deviation | above VWAP → + | Correct |
| 20 | Correlation break | trend/correlation | Sign correct; gap-spanning pairs → consecutive-only in shadow |
| 21 | Funding / OI / long-short / borrow | crowded long → − (contrarian) | Correct as coded |
| 22 | Whale / stablecoin flows | stablecoin supply → + | Correct (labeled proxy) |
| 23 | Options gamma / IV gap | max-OI magnet / IV gap | Correct as coded |
| 24 | Macro / ETF / news velocity | news tone → + | Substring + future-dated flaws → word-boundary, no-future in shadow |
| 25 | Session / seasonality / weekend | session drift → + | Correct as coded |
| 26 | Mean-reversion half-life | deviation → − | Correct (contrarian by design) |
| 27 | Market structure / sweep / Wyckoff | structure up → + | Correct |
| 28 | Round-number / prior-window | magnet / streak fade | Correct as coded |
| 29 | Fib / harmonics / Elliott / miner | fib mean reversion | Correct as coded |

## M18 — Server Quiet counters, validated canonical

- Cohort: `m18-server-quiet-counters-2026-12-28`, table
  `quiet_counter_state`. The server observes the brain's own Quiet state
  on every state build / scheduler tick inside the window and counts
  transitions into calling/observing per ticker.
- Client localStorage counters are removed; the client only displays the
  server counters (labeled server-canonical). The user's slider/toggle
  preference stays device-local and never rewrites counters or the
  record. Invalid stored counter state is validated and restarts that
  ticker from zero; counts are never taken from the client.
- Caveat: transitions are observed at poll/tick cadence; a flip that
  starts and ends entirely between observations cannot be counted. That
  is labeled, not invented around.

## L1 — Exact-compare direction, half-up display (prospective)

- Direction from the exact probability: exact <50 = DOWN, exact ≥50 =
  UP. Display rounds half-up to 1 decimal: 49.96 displays 50.0 but
  records DOWN; 50.04 displays 50.0 and records UP. The Quiet cap
  applies to exact confidence before display rounding. Pre-boundary rows
  keep their recorded direction/values.

## L2 — Integer contracts, fees up per level (prospective cohort)

- Gate cohort: `mA-L2-integer-per-level-fees-2026-12-28` (legacy
  `k2-net-edge-vwap-coverage-2026-12-28` rows remain as recorded).
- Paper fills are whole contracts only; book level sizes floor to whole
  contracts; fee is rounded up to whole cents **per level walked** and
  summed; the net-edge gate re-runs on VWAP with the actual per-level
  fee per contract; the largest gate-passing integer prefix inside the
  $5 budget fills (minimum 1 contract, else NO TRADE). Integer sizing
  can leave real cash unspent — stake = actual entry cost.
- Legacy fractional rows display at 2dp; new whole-contract rows display
  as integers.

## Schema

Migration `0020_methodology_a_shadows_quiet_counters.sql` is append-only:
creates `methodology_shadow_log` and `quiet_counter_state` with guards;
no existing rows altered or backfilled.

## Fixes 1–7 (owner-approved 2026-12-28, on top of the Methodology A batch)

Brain and Quiet cap 58 unchanged; shadows weight 0; history preserved;
paper only. No schema migration: era/book strata are computed from each
row's own recorded brain/gate tags, and the M10 review packet reads the
existing shadow log.

1. **Both eras on the first screen.** The cockpit and record panel label
   the Methodology A era and the prior kronos29 era as separate records,
   never pooled (on-time minute-5 discipline, official-settlement
   grading). Era is read from each row's recorded brain tag. This
   standalone/GitHub record shows only its own rows: if no prior
   kronos29 rows exist in this database, the prior line still renders
   (0R–0W, labeled absent) and fills in automatically if such rows are
   ever present. Space numbers are never imported into the GitHub
   record. Other tags (extreme-v2/untagged) are their own labeled
   stratum, never folded into either era. The pooled "ALL-TIME" line is
   gone from the first screen.
2. **WAIT in plain words + shadow would-call.** WAIT (Quiet, HMM
   underflow, or coverage/freshness) leads with a plain reason
   ("BTC is sitting right at the target, the market is chopping
   sideways… confidence capped at 58.0, no paper trade"); technical
   reasons remain as labeled detail. The uncapped lean is shown as
   "Shadow would-call (weight 0)" and the M10 read likewise — neither
   moves the call, the $5 book, or the record.
3. **M10 sign shadow fast-track review at n=100.** `methodology.m10Review`
   in state (and `m10ReviewDue`/`m10PairedN` on every scheduler tick)
   flags automatically when paired graded n reaches 100. The packet
   carries paired Brier for shadow/brain/market on identical windows
   (with deltas) and hypothetical after-fee $5 integer-book P&L for
   shadow would-trades at the shadow-side ask stored at logging time
   (prospective from this fix; earlier rows have no stored ask and are
   excluded from the after-fee subset with its own n — never estimated
   from the market mid). Review is not promotion: weight stays 0, no
   auto-promote; promotion still needs primary-checkpoint (200) paired
   evidence beating brain and market plus explicit owner approval.
4. **Proxy label.** Locked-print numbers are labeled everywhere they
   appear: "Locked-print estimate (proxy prints) — not official BRTI;
   grading uses official Kalshi settlement only" (M9 detail, Settlement
   Lens/tau notes, methodology panel, footer). The spot tile reads
   "SPOT MEDIAN (BRTI PROXY)".
5. **Quiet counter pass every minute.** The standalone scheduler tick is
   the server Quiet-counter pass; any positive `LOCK_INTERVAL_MS` /
   alert-derived interval is capped at 60s so the pass runs every minute
   even with no browser open (`0` remains tests-only off). Qualifier,
   shown in the UI and counter label: a Quiet flip that starts and ends
   between passes can be missed — counters count observed transitions
   only.
6. **Integer vs fractional legacy book.** The record panel shows the
   integer book (L2 whole contracts, per-level fees) and the fractional
   legacy book (pre-L2 sizing/fees exactly as recorded) as separate
   lines, never pooled; cohort is read from each row's recorded gate
   tag. The sparkline is integer-book / Methodology-A-era only.
7. **Pages banner.** The static-preview fallback leads with "Preview
   feed only — live Kronos call in Space" and states the live call and
   canonical record are in the Kronos Space (canonical). No public
   Space URL is published in this repo, so no link is shown rather than
   inventing one.
