import { createContext, memo, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";
// Standalone/Pages-only divergence from the Space client: when the
// actions endpoint is unreachable (GitHub Pages static preview), show
// the labeled public-spot preview instead of the Space retry card.
// With a reachable server this never renders and the app is the Space app.
import { PublicFeed } from "./PublicFeed";
import kronosLogo from "./assets/kronos-logo.png";

type State = ApiResponse<typeof api, "getState">;
type Factor = NonNullable<State["brain"]>["factors"][number];
type LedgerRow = State["ledger"][number];
type Radar = NonNullable<State["radar"]>;
type QuietLogRow = State["quietLog"]["rows"][number];

const finite = (x: number | null | undefined): x is number => x != null && Number.isFinite(x);
const money = (x: number | null | undefined) =>
  !finite(x) ? "—" : (x < 0 ? "−$" : "$") + Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cents = (x: number | null | undefined) => (!finite(x) ? "—" : (x * 100).toFixed(1) + "¢");
// All displayed times are Eastern and labeled ET at each use site
// (K-BUG-38); invalid timestamps render "—", never "Invalid Date".
const etTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—"
    : d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
};
const etDateTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—"
    : d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};
const TIERS = ["S", "A", "B", "C"] as const;
const EMPTY_LEDGER: LedgerRow[] = [];
const clampPct = (x: number) => Math.max(0, Math.min(100, Number.isFinite(x) ? x : 0));

/* Batch 2 snapshot age at receipt: the server sends the snapshot's
   age at send time (freshness.snapshotAgeSec, measured from the
   brain as-of); the client adds only the time since THIS device
   received it (dataUpdatedAt). True data age with no phone/server
   clock-skew term — a cached snapshot can no longer read 0s LIVE
   just because the poll response arrived quickly. Server-now for
   the countdown is fetchedAt + that same age, so phone-clock skew
   cannot move the close countdown or expiry either. */
const snapshotAgeSec = (d: State, now: number, receivedAt: number) =>
  Math.max(0, d.freshness.snapshotAgeSec + (now - receivedAt) / 1000);
const serverNowMs = (d: State, now: number, receivedAt: number) =>
  new Date(d.fetchedAt).getTime() + snapshotAgeSec(d, now, receivedAt) * 1000;

/* Batch 3 clock isolation + Batch B (F-03): the 1s tick lives in a
   context provider, never in App. Only leaf components that display
   a countdown / data-age / freshness value consume it (ring, cockpit
   clock cells + badge/status, freshness, telemetry progress, sticky
   bar, stale banner), so a tick re-renders those leaves only — not
   App, the merged decision card, or the inline SIGNAL panels. Heavy
   static sections stay memo-isolated on the stable per-poll state
   object. Displayed values and formulas are identical; the Batch 2
   stale gate still flips on the same tick (age > 45s / expiry). */
function useNow(stepMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), stepMs);
    return () => clearInterval(id);
  }, [stepMs]);
  return now;
}
const ClockContext = createContext(Date.now());
function ClockProvider({ children }: { children: React.ReactNode }) {
  const now = useNow();
  return <ClockContext.Provider value={now}>{children}</ClockContext.Provider>;
}
const useClock = () => useContext(ClockContext);
/* All tick-derived display values, from the exact Batch 2 formulas:
   estimated server now (fetchedAt + true snapshot age) drives the
   countdown/expiry; true snapshot age drives staleness. */
function clockDerived(d: State, now: number, receivedAt: number) {
  const win = d.window;
  const closeMs = win ? new Date(win.closeTime).getTime() : 0;
  const openMs = win ? new Date(win.openTime).getTime() : 0;
  const srvNow = serverNowMs(d, now, receivedAt);
  const secsLeft = Math.max(0, Math.ceil((closeMs - srvNow) / 1000));
  const elapsedMin = win ? (srvNow - openMs) / 60_000 : 0;
  const dataAgeSec = snapshotAgeSec(d, now, receivedAt);
  const windowExpired = !!win && srvNow >= closeMs;
  return {
    srvNow, secsLeft, elapsedMin, dataAgeSec, windowExpired,
    noLiveCall: windowExpired || dataAgeSec > 45,
    progress: Math.max(0, Math.min(1, elapsedMin / 15)),
  };
}
/* F-07: JS smooth-scroll and haptics respect prefers-reduced-motion
   (CSS alone cannot override scrollIntoView behavior). */
const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/* Batch C U-09: the in-app Reduce motion setting counts everywhere
   the OS preference does (scroll, haptics; CSS via data-motion). */
const motionReduced = () =>
  prefersReducedMotion() ||
  (typeof document !== "undefined" && document.querySelector('[data-motion="reduce"]') != null);
function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  /* Long jumps go instant: smooth-scrolling past content-visibility
     panels expands them en route and the target moves (F-09/F-07).
     Short hops stay smooth unless reduced motion is preferred. */
  const distance = Math.abs(el.getBoundingClientRect().top);
  if (!motionReduced() && distance <= 1600) {
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  el.scrollIntoView({ behavior: "auto", block: "start" });
  /* Content-visibility sections above the target render/expand after
     the jump and push it down; re-anchor a few times until it settles
     at its scroll margin. */
  let attempts = 0;
  const correct = () => {
    if (++attempts > 6) return;
    if (Math.abs(el.getBoundingClientRect().top - 16) > 8) {
      el.scrollIntoView({ behavior: "auto", block: "start" });
    }
    window.setTimeout(correct, 120);
  };
  window.setTimeout(correct, 60);
}
/* F-02 selected-button style: solid accent + crimson border. The old
   crimson->accent gradient put dark --on-accent text on crimson at
   3.19:1 Olympus / 4.04:1 Ember / 2.58:1 Obsidian (darkening the
   crimson end only worsens dark text). Solid accent measures
   8.51 / 10.03 / 7.82 / 14.56:1 (high-contrast) — AA in all themes,
   red/gold identity kept via the crimson border. */
const SELECTED_BTN: React.CSSProperties = {
  background: "var(--accent)", color: "var(--on-accent)",
  borderColor: "var(--crimson)", boxShadow: "inset 0 0 0 1px var(--crimson)",
};

function Panel({ title, right, children, className = "", id }: {
  title: string; right?: React.ReactNode; children: React.ReactNode; className?: string; id?: string;
}) {
  const headingId = useId();
  return (
    <section id={id} aria-labelledby={headingId} className={`panel p-4 ${className}`} style={{ scrollMarginTop: 16 }}>
      <div className="flex items-baseline justify-between gap-2 pb-2 mb-1 border-b border-[var(--border)]">
        <h2 id={headingId} className="panel-title">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

/* Batch C U-02 (owner-approved 2026-12-28, preview mock): collapsible
   sections under the merged decision card. Display only — every panel
   that existed before still exists whole inside its fold, mounted but
   hidden while folded (state like chart overlays / heatmap selection /
   ledger paging survives a fold), so keyboard focus never lands inside
   a closed section and aria-expanded always tells the truth. Folds
   start closed on first visit; open/closed is remembered per device. */
type FoldId = "detail" | "chart" | "quiet" | "radar" | "shadows" | "record" | "brain" | "notes";
const FOLD_IDS: FoldId[] = ["detail", "chart", "quiet", "radar", "shadows", "record", "brain", "notes"];
type FoldState = Record<FoldId, boolean>;
const FOLD_PREF_KEY = "kronos-fold-pref-v1";
function loadFoldState(): FoldState {
  const closed: FoldState = {
    detail: false, chart: false, quiet: false, radar: false,
    shadows: false, record: false, brain: false, notes: false,
  };
  try {
    const raw = localStorage.getItem(FOLD_PREF_KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<Record<FoldId, unknown>>;
      for (const id of FOLD_IDS) closed[id] = v[id] === true;
    }
  } catch { /* storage unavailable — folds start closed */ }
  return closed;
}
function Fold({ id, sectionId, title, summary, shadow, open, onToggle, children }: {
  id: FoldId; sectionId: string; title: string; summary: string;
  shadow?: boolean; open: boolean; onToggle: (id: FoldId) => void;
  children: React.ReactNode;
}) {
  const bodyId = useId();
  const headingId = useId();
  return (
    <section id={sectionId} aria-labelledby={headingId} className="panel mt-3" style={{ scrollMarginTop: 16 }}>
      <h2 id={headingId} className="m-0">
        <button type="button" aria-expanded={open} aria-controls={bodyId}
          onClick={() => onToggle(id)}
          className="w-full min-h-[3.5rem] flex items-center gap-2.5 text-left px-3 py-3 rounded-[var(--radius)]">
          <span className="flex-1 min-w-0">
            <span className="panel-title block" style={{ letterSpacing: "0.22em" }}>⧗ {title}</span>
            <span className="block text-xs text-[var(--dim)] mt-1 leading-snug font-normal">{summary}</span>
          </span>
          {shadow && (
            <span className="text-[0.625rem] font-bold tracking-wider px-2 py-0.5 rounded-full border border-[var(--border)] text-[var(--dim)] whitespace-nowrap shrink-0">
              SHADOW · W0
            </span>
          )}
          <span aria-hidden className="text-[var(--accent)] text-lg shrink-0 transition-transform"
            style={{ transform: open ? "rotate(180deg)" : "none" }}>▾</span>
        </button>
      </h2>
      <div id={bodyId} hidden={!open} className="px-3 pb-3">
        {children}
      </div>
    </section>
  );
}

const Tile = memo(function Tile({ label, value, color, sub }: { label: string; value: string; color?: string; sub?: string }) {
  return (
    <div className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-2.5 text-center">
      <div className="text-[0.6875rem] tracking-[0.18em] text-[var(--dim)]">{label}</div>
      <div className="text-base font-semibold mt-0.5" style={color ? { color } : undefined}>{value}</div>
      {sub && <div className="text-[0.6875rem] text-[var(--dim)] mt-0.5">{sub}</div>}
    </div>
  );
});

/* Semicircular confidence gauge: fill = probDir, flip risk shown beneath. */
const Gauge = memo(function Gauge({ probDir, flipRisk, direction }: { probDir: number; flipRisk: number; direction: string }) {
  const r = 80, cx = 100, cy = 92;
  const arc = (frac: number) => {
    const a = Math.PI * (1 - Math.max(0, Math.min(1, frac)));
    return { x: cx + r * Math.cos(a), y: cy - r * Math.sin(a) };
  };
  const start = arc(0), end = arc(1), tip = arc(probDir / 100);
  const color = direction === "UP" ? "var(--up)" : "var(--down)";
  return (
    <div className="text-center">
      <svg viewBox="0 0 200 108" className="w-full max-w-[260px] mx-auto" role="img"
        aria-label={`Confidence ${probDir.toFixed(1)} percent ${direction}, flip risk ${flipRisk.toFixed(1)} percent`}>
        <path d={`M ${start.x} ${start.y} A ${r} ${r} 0 0 1 ${end.x} ${end.y}`} fill="none"
          stroke="var(--border)" strokeWidth="13" strokeLinecap="round" />
        <path d={`M ${start.x} ${start.y} A ${r} ${r} 0 0 1 ${tip.x} ${tip.y}`} fill="none"
          stroke={color} strokeWidth="13" strokeLinecap="round"
          />
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const p1 = arc(f), a = Math.PI * (1 - f);
          return <line key={f} x1={cx + (r - 12) * Math.cos(a)} y1={cy - (r - 12) * Math.sin(a)}
            x2={p1.x} y2={p1.y} stroke="var(--dim)" strokeWidth="1.5" />;
        })}
        <text x={cx} y={cy - 16} textAnchor="middle" fill="var(--text)" fontSize="30" fontWeight="700"
          fontFamily="IBM Plex Mono, monospace">{probDir.toFixed(1)}%</text>
        <text x={cx} y={cy + 2} textAnchor="middle" fill="var(--dim)" fontSize="10" letterSpacing="2">{direction} CONFIDENCE</text>
      </svg>
      <p className="text-sm mt-1">
        <span className="text-[var(--dim)]">FLIP RISK </span>
        <strong style={{ color: flipRisk >= 35 ? "var(--down)" : "var(--accent)" }}>{flipRisk.toFixed(1)}%</strong>
      </p>
    </div>
  );
});

/* F-09: memo comparators compare displayed fields, so a fresh poll
   payload object with identical values does not re-render rows. */
const sameFactor = (a: Factor, b: Factor) =>
  a.rank === b.rank && a.name === b.name && a.score === b.score &&
  a.weight === b.weight && a.baseWeight === b.baseWeight && a.tier === b.tier &&
  a.status === b.status && a.detail === b.detail;
const FactorRow = memo(function FactorRow({ f }: { f: Factor }) {
  const unavailable = f.score == null;
  const pct = f.score == null ? 0 : Math.min(50, Math.abs(f.score) * 50);
  const color = f.score == null ? "var(--dim)" : f.score >= 0 ? "var(--up)" : "var(--down)";
  return (
    <div className="py-2.5 border-b border-[var(--border)]">
      <div className="flex items-baseline gap-2">
        <span className="text-xs text-[var(--accent)] w-6 shrink-0">#{f.rank}</span>
        <span className={`text-sm flex-1 leading-tight ${unavailable ? "text-[var(--dim)]" : ""}`}>{f.name}</span>
        <span className="text-xs text-[var(--dim)] shrink-0">
          {unavailable ? (f.rank === 15 ? "w 0.0% at recording" : "w 0.0%") : `w ${f.weight.toFixed(1)}%`}
        </span>
        <span className="text-sm font-semibold w-14 text-right shrink-0" style={{ color }}>
          {f.score == null ? "—" : `${f.score >= 0 ? "+" : ""}${f.score.toFixed(2)}`}
        </span>
      </div>
      <div className="relative h-1.5 mt-1.5 ml-8 rounded bg-[var(--surface)]" aria-hidden>
        <div className="absolute left-1/2 top-0 bottom-0 w-px bg-[var(--border)]" />
        {f.score != null && (
          <div className="absolute top-0 bottom-0 rounded" style={{
            background: color,
            left: f.score >= 0 ? "50%" : `${50 - pct}%`,
            width: `${pct}%`,
          }} />
        )}
      </div>
      <p className="text-xs text-[var(--dim)] ml-8 mt-1 leading-snug">
        <span className={f.status === "LIVE" ? "text-[var(--up)]" : "text-[var(--accent)]"}>{f.status}</span>
        {" · base "}{f.baseWeight}{" · "}{f.detail}
        {f.rank === 15 && unavailable && " Not-yet-observable at the minute-5 recording — structural, not a missing-data failure; effective weight 0 at recording and the recorded probability is renormalized without it. No value invented."}
      </p>
    </div>
  );
}, (prev, next) => sameFactor(prev.f, next.f));

const LedgerRowView = memo(function LedgerRowView({ r }: { r: LedgerRow }) {
  const dirColor = r.direction === "UP" ? "var(--up)" : "var(--down)";
  return (
    <div className="py-2.5 border-b border-[var(--border)]">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="text-xs text-[var(--accent)] shrink-0">{etDateTime(r.openTime)} ET</span>
        <span className="text-sm font-semibold">{etTime(r.openTime)}–{etTime(r.closeTime)}</span>
        <span className="text-sm font-bold" style={{ color: dirColor }}>
          {r.direction === "UP" ? "▲ UP" : r.direction === "DOWN" ? "▼ DOWN" : "—"} {r.probDir != null ? r.probDir.toFixed(1) : ""}
        </span>
        <span className="text-[0.6875rem] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--dim)]">
          {r.brainVersion === "extreme-v2" ? "EXTREME v2 · retired" : r.brainVersion === "kronos29-methA" ? "29F · Meth A" : r.brainVersion === "kronos29" ? "29F · pre-A" : r.brainVersion == null ? "v1 · 29F" : r.brainVersion}
        </span>
        {r.quiet && <span className="text-xs px-1.5 py-0.5 rounded border border-[var(--crimson)] text-[var(--down)]">⧗ QUIET{r.uncappedProbDir != null ? ` uncapped ${r.uncappedProbDir.toFixed(1)}` : ""}</span>}
        {r.late && <span className="text-xs text-[var(--accent)]">LATE min {r.recordMinute?.toFixed(1)}</span>}
        {!r.late && r.recordMinute != null && <span className="text-xs text-[var(--dim)]">min {r.recordMinute.toFixed(1)}</span>}
        <span className="ml-auto text-sm">
          {r.status === "graded" ? (
            <span style={{ color: r.correct ? "var(--up)" : "var(--down)" }} className="font-bold">
              {r.correct ? "RIGHT" : "WRONG"} · {r.result}
            </span>
          ) : r.status === "missed" ? (
            <span style={{ color: "var(--down)" }} className="font-bold">⚠ MISSED — NO CALL RECORDED</span>
          ) : (
            <span className="text-[var(--dim)]">PENDING</span>
          )}
        </span>
      </div>
      <p className="text-xs text-[var(--dim)] mt-0.5 leading-snug">
        target {money(r.floorStrike)} · spot {money(r.spot)} · ask {cents(r.askDir)}
        {r.edge != null && <> · recorded edge {(r.edge * 100).toFixed(1)}pts</>}
        {" · "}{r.trade ? `✓ $5 paper${r.pnl != null ? ` → ${r.pnl >= 0 ? "+" : "−"}$${Math.abs(r.pnl).toFixed(2)}` : ""}` : "✕ NO TRADE"}
        {r.flipRisk != null && <> · flip {r.flipRisk.toFixed(1)}%</>}
        {r.buyersPct != null && <> · buyers {r.buyersPct.toFixed(1)}% / sellers {r.sellersPct != null ? `${r.sellersPct.toFixed(1)}%` : "—"}</>}
        {r.expirationValue != null && <> · settled {money(r.expirationValue)}</>}
        {r.status === "missed" && r.missedReason && <> · {r.missedReason}</>}
      </p>
    </div>
  );
}, (prev, next) => {
  const a = prev.r, b = next.r;
  return a.id === b.id && a.openTime === b.openTime && a.closeTime === b.closeTime &&
    a.direction === b.direction && a.probDir === b.probDir && a.brainVersion === b.brainVersion &&
    a.quiet === b.quiet && a.uncappedProbDir === b.uncappedProbDir && a.late === b.late &&
    a.recordMinute === b.recordMinute && a.status === b.status && a.correct === b.correct &&
    a.result === b.result && a.floorStrike === b.floorStrike && a.spot === b.spot &&
    a.askDir === b.askDir && a.edge === b.edge && a.trade === b.trade && a.pnl === b.pnl &&
    a.flipRisk === b.flipRisk && a.buyersPct === b.buyersPct && a.sellersPct === b.sellersPct &&
    a.expirationValue === b.expirationValue && a.missedReason === b.missedReason;
});

function ShadowBadge() {
  return <span className="text-[0.6875rem] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--dim)]">SHADOW · WEIGHT 0</span>;
}
function Note({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-[var(--dim)] leading-snug mt-2">{children}</p>;
}
const BigRead = memo(function BigRead({ label, value, color, sub }: { label: string; value: string; color?: string; sub?: string }) {
  return (
    <div className="text-center py-2">
      <div className="text-[0.6875rem] tracking-[0.22em] text-[var(--dim)]">{label}</div>
      <div className="font-engraved text-4xl font-black mt-1" style={color ? { color } : undefined}>{value}</div>
      {sub && <p className="text-xs text-[var(--dim)] mt-1 leading-snug">{sub}</p>}
    </div>
  );
});

/* ---- Deep Think Quiet Zone (user threshold wired to the brain) ----
   The slider/toggle preference persists on this device and replaces the
   near-target distance in the live Quiet Zone read: near = |BTC - target|
   <= user $. The brain's chop / low-vol / low-edge inputs, the 58.0 cap,
   and forced NO TRADE are unchanged. The canonical minute-5 recorded call,
   shadow log, and graded record are never rewritten by this preference —
   a LOCKED call always shows, even inside the zone. */
type QuietPref = { on: boolean; usd: number };
const QUIET_PREF_KEY = "kronos-quiet-zone-pref";
function loadQuietPref(): QuietPref {
  try {
    const raw = localStorage.getItem(QUIET_PREF_KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<QuietPref>;
      const usd = Math.max(1, Math.min(100, Math.round(Number(v.usd) || 40)));
      return { on: v.on !== false, usd };
    }
  } catch { /* storage unavailable — defaults apply */ }
  return { on: true, usd: 40 };
}
type EffectiveQuiet = {
  active: boolean; nearUserZone: boolean; reasons: string[];
  probDir: number; probUp: number; flipRisk: number;
  decision: { trade: boolean; edge: number | null; edgeBasis: "capped" | "uncapped"; reason: string; askDir: number | null } | null;
};
function effectiveQuiet(d: State, pref: QuietPref): EffectiveQuiet | null {
  const brain = d.brain;
  if (!brain) return null;
  const q = brain.quiet;
  const nearUserZone = Math.abs(q.distUsd) <= pref.usd;
  // M8 fail-closed: brain-zone HMM chop unavailable forces QUIET/WAIT
  // in the live read too — the toggle/slider cannot override it.
  const active = q.failClosed || (pref.on && (
    (nearUserZone && (q.chop === true || q.lowVol === true)) ||
    (q.chop === true && q.lowVol === true && q.lowEdge === true)
  ));
  const reasons: string[] = [];
  if (q.failClosed) reasons.push("Trigger: HMM chop unavailable — Quiet fail-closed WAIT (M8); chop is null, never no-chop");
  if (active && !q.failClosed) {
    // Trigger vs context (K-BUG-42), mirroring the brain-zone labels.
    const nearPath = nearUserZone && (q.chop === true || q.lowVol === true);
    const trig = {
      near: nearPath,
      chop: q.chop === true && (nearPath || (q.lowVol === true && q.lowEdge === true)),
      lowVol: q.lowVol === true && (nearPath || (q.chop === true && q.lowEdge === true)),
      lowEdge: !nearPath && q.chop === true && q.lowVol === true && q.lowEdge === true,
    };
    const tag = (t: boolean) => (t ? "Trigger: " : "Also true (context, not a trigger): ");
    if (nearUserZone) reasons.push(`${tag(trig.near)}Inside your $${pref.usd} quiet zone: BTC is $${Math.abs(q.distUsd).toFixed(2)} ${q.distUsd >= 0 ? "above" : "below"} target`);
    if (q.chop) reasons.push(`${tag(trig.chop)}Chop: regime HMM chop posterior ${q.chopPct != null ? `${q.chopPct.toFixed(0)}%` : "—"} (≥45%)`);
    if (q.lowVol) reasons.push(`${tag(trig.lowVol)}Low volatility: σ1m ${q.sigma1mPct.toFixed(3)}%/min (<0.035%) and 5m vol not expanding`);
    if (q.lowEdge) reasons.push(`${tag(trig.lowEdge)}Low edge: uncapped gross edge (pre-fee) ${q.edgeUncapped != null ? `${(q.edgeUncapped * 100).toFixed(2)}pts` : "—"} (<4.0pts required)`);
  }
  const probDir = active ? Math.min(brain.uncappedProbDir, q.cap) : brain.uncappedProbDir;
  const probUp = brain.direction === "UP" ? probDir : Math.round((100 - probDir) * 10) / 10;
  const askDir = d.decision?.askDir ?? q.askDir;
  // EDGE NET tile fix (owner-approved 2026-12-27): the displayed
  // decision edge uses the server paper book's exact fee-adjusted
  // calculation in EVERY state — including your-zone QUIET, which
  // previously showed gross capped edge (pre-fee) under the EDGE NET
  // label. Basis is the displayed probability: capped at the Quiet
  // cap while your zone is active, uncapped otherwise; the basis is
  // labeled on the tiles and in every reason. fee(C) =
  // ceil(0.07*C*ask*(1-ask) to the cent), max integer C with
  // C*ask+fee <= $5, edge = prob/100 - ask - fee/C (K-BUG-30 mirror).
  const edgeBasis = active ? "capped" as const : "uncapped" as const;
  const basisLabel = `${edgeBasis} ${probDir.toFixed(1)} basis`;
  const disagreeNote = active !== q.active
    ? " (your-zone live read — the recorded call follows the brain zone)"
    : "";
  let decision: EffectiveQuiet["decision"] = null;
  if (askDir == null || askDir <= 0 || askDir >= 1) {
    decision = {
      trade: false, edge: null, edgeBasis, askDir,
      reason: active
        ? `YOUR ZONE QUIET — WAIT. ${reasons.join("; ")}. Confidence capped at ${q.cap.toFixed(1)} (uncapped ${brain.uncappedProbDir.toFixed(1)}) — NO TRADE forced in your zone. Net edge unavailable — no live ask${disagreeNote}`
        : "No live ask — NO TRADE",
    };
  } else {
    // L2 mirror: walk the server-sent Kalshi book levels cheapest-
    // first, integer contracts, fee rounded up per level — identical
    // to the server paper book. No levels = single-ask fallback.
    const levels = d.decision?.bookLevels?.length
      ? [...d.decision.bookLevels].sort((a, b) => a.price - b.price)
      : [{ price: askDir, size: Number.MAX_SAFE_INTEGER }];
    let remaining = 5, contracts = 0, cost = 0, fee = 0, levelsUsed = 0;
    for (const level of levels) {
      if (remaining <= 0) break;
      const feeFor = (n: number) => Math.ceil(0.07 * n * level.price * (1 - level.price) * 100) / 100;
      let c = Math.min(Math.floor(level.size), Math.floor(remaining / level.price));
      while (c > 0 && c * level.price + feeFor(c) > remaining + 1e-9) c--;
      if (c < 1) break;
      contracts += c; cost += c * level.price; fee += feeFor(c);
      remaining -= c * level.price + feeFor(c); levelsUsed++;
    }
    const avgAsk = contracts > 0 ? cost / contracts : askDir;
    const edge = contracts > 0 ? probDir / 100 - avgAsk - fee / contracts : null;
    if (active) {
      decision = {
        trade: false, askDir, edge, edgeBasis,
        reason: `YOUR ZONE QUIET — WAIT. ${reasons.join("; ")}. Confidence capped at ${q.cap.toFixed(1)} (uncapped ${brain.uncappedProbDir.toFixed(1)}) — NO TRADE forced in your zone. ${edge != null ? `Net edge ${(edge * 100).toFixed(2)}pts after fee on ${basisLabel}` : "Net edge unavailable"}${disagreeNote}`,
      };
    } else if (edge == null) {
      decision = { trade: false, edge: null, edgeBasis, askDir, reason: "No live ask — NO TRADE" };
    } else {
      const trade = edge >= 0.04 && avgAsk >= 0.05 && avgAsk <= 0.92 && probDir >= 55;
      decision = {
        trade, edge, edgeBasis, askDir,
        reason: (trade
          ? `Net edge ${(edge * 100).toFixed(2)}pts after per-level fees on ${basisLabel} — $5 paper trade (${contracts} integer contracts${levelsUsed > 1 ? `, walked ${levelsUsed} levels, avg ${(avgAsk * 100).toFixed(1)}¢` : ''})`
          : probDir < 55 ? `Lean too weak (${probDir.toFixed(1)} < 55.0) — NO TRADE. Net edge ${(edge * 100).toFixed(2)}pts after fee on ${basisLabel}`
          : edge < 0.04 ? `Net edge ${(edge * 100).toFixed(2)}pts (after fee, ${basisLabel}) < 4.0 required — NO TRADE, price not worth it`
          : `Ask outside 5¢–92¢ discipline band — NO TRADE. Net edge ${(edge * 100).toFixed(2)}pts after fee on ${basisLabel}`) + disagreeNote,
      };
    }
  }
  // Batch 2 freshness gate overrides BOTH zones' live verdict: stale/
  // crossed inputs are WAIT / NO TRADE even if your zone is calling
  // and the edge passes. Brain probability and the 58.0 cap are
  // untouched; a LOCKED recorded call still stands as recorded.
  if (d.freshness.active && decision) {
    decision = {
      ...decision, trade: false,
      reason: `STALE — WAIT / NO TRADE (freshness gate, Batch 2): ${d.freshness.reasons.join("; ")}. Brain probability, direction, and Quiet cap 58.0 unchanged — verdict gated only.${decision.edge != null ? ` Net edge ${(decision.edge * 100).toFixed(2)}pts after fee on ${decision.edgeBasis} basis shown for honesty, not traded.` : ""}`,
    };
  }
  return { active, nearUserZone, reasons, probDir, probUp, flipRisk: Math.round((100 - probDir) * 10) / 10, decision };
}

const QuietZoneCard = memo(function QuietZoneCard({ d, pref, setPref, eff }: {
  d: State; pref: QuietPref; setPref: (p: QuietPref) => void;
  eff: EffectiveQuiet | null;
}) {
  const counters = d.quietCounters;
  const [showInfo, setShowInfo] = useState(false);
  const brain = d.brain;
  const q = brain?.quiet;
  const distUsd = q?.distUsd ?? null;
  const status = !brain ? "UNAVAILABLE" : eff?.active ? "OBSERVING" : !pref.on ? "OFF — CALLING NORMALLY" : "CALLING NORMALLY";
  const liveLine = brain && distUsd != null
    ? `BTC is $${Math.abs(distUsd).toFixed(2)} ${distUsd >= 0 ? "above" : "below"} target, ${eff?.nearUserZone ? "inside" : "outside"} your $${pref.usd} quiet zone — ${eff?.active ? "observing" : "calling normally"}${pref.on ? "" : " (Quiet Zone off)"}.`
    : "Live BTC-vs-target reading unavailable — labeled, never invented.";
  return (
    <section id="kronos-quiet" aria-labelledby="kronos-quiet-heading"
      className={`mock-quiet-panel${eff?.active ? " observing" : ""}`} style={{ scrollMarginTop: 16 }}>
      <div className="mock-quiet-head">
        <h2 id="kronos-quiet-heading">⧗ Deep Think · Quiet Zone · Early Mode</h2>
        <button type="button" role="switch" aria-checked={pref.on} aria-label="Quiet Zone on or off"
          onClick={() => setPref({ ...pref, on: !pref.on })}
          className="mock-quiet-toggle">
          <span>{pref.on ? "On" : "Off"}</span>
          <span className="track" aria-hidden><span className="knob" /></span>
        </button>
      </div>
      <p className="text-sm text-[var(--dim)] mt-3.5 text-center">Observing near the target</p>
      <div className="text-center py-1">
        <span className="mock-quiet-amount">${pref.usd}</span>
        <p className="text-sm mt-1">Kronos pick: <strong style={{ color: "var(--accent)" }}>$40</strong></p>
        <p className="text-xs text-[var(--dim)]">from the target, either side</p>
      </div>
      <label className="block mt-3">
        <span className="sr-only">Quiet Zone distance in dollars</span>
        <input type="range" min={1} max={100} step={1} value={pref.usd}
          aria-valuetext={`$${pref.usd} from target`}
          className="kronos-range w-full"
          onChange={(e) => setPref({ ...pref, usd: Number(e.target.value) })} />
      </label>
      <div className="relative h-5 text-[0.6875rem] text-[var(--dim)]" aria-hidden>
        {[1, 25, 40, 60, 100].map((v) => (
          <span key={v} className="absolute whitespace-nowrap"
            style={{ left: `${((v - 1) / 99) * 100}%`, transform: v === 1 ? "none" : v === 100 ? "translateX(-100%)" : "translateX(-50%)", color: v === 40 ? "var(--accent)" : undefined, fontWeight: v === 40 ? 700 : undefined }}>
            ${v}{v === 40 ? " pick" : ""}
          </span>
        ))}
      </div>
      <p className="mt-2 rounded border px-3 py-2 text-sm text-center leading-snug"
        style={{ borderColor: eff?.active ? "var(--crimson)" : "var(--border)", boxShadow: eff?.active ? "0 0 16px rgba(193,39,45,.35)" : undefined }}>
        <strong>YOUR ZONE:</strong> {liveLine}
      </p>
      {brain && (
        <p className="mt-2 text-sm text-center leading-snug" style={{ color: brain.quiet.active ? "var(--down)" : "var(--dim)" }}>
          <strong>BRAIN ZONE:</strong> {brain.quiet.active
            ? `QUIET / WAIT — canonical cap ${brain.quiet.cap.toFixed(1)}, NO TRADE forced on the recorded minute-5 call`
            : "ACTIVE — canonical brain zone is not quiet; the recorded minute-5 call follows brain-zone rules"}
          {eff && eff.active !== brain.quiet.active
            ? " · ⚠ your zone and the brain zone disagree right now — the live read above follows YOUR zone, the recorded call follows the BRAIN zone"
            : ""}
        </p>
      )}
      {eff?.active && eff.reasons.length > 0 && (
        <ul className="mt-2 space-y-1">
          {eff.reasons.map((r, i) => <li key={`${i}-${r}`} className="text-sm leading-snug">· {r}</li>)}
        </ul>
      )}
      {d.recorded && (
        <p className="mt-2 text-center text-sm font-bold" style={{ color: "var(--accent)" }}>
          ⧗ LOCKED — minute-5 call {d.recorded.direction} {d.recorded.probDir?.toFixed(1)} stands{d.recorded.trade ? " · $5 paper" : " · NO TRADE"}, even inside the zone.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 mt-3">
        <div className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-2.5 text-center">
          <div className="text-[0.6875rem] tracking-[0.18em] text-[var(--dim)]">CALLS THIS WINDOW</div>
          <div className="text-2xl font-bold mt-0.5">{counters ? counters.calls : "—"}</div>
          {!counters && <div className="text-[0.6875rem] text-[var(--dim)]">UNAVAILABLE</div>}
        </div>
        <div className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-2.5 text-center">
          <div className="text-[0.6875rem] tracking-[0.18em] text-[var(--dim)]">OBSERVING</div>
          <div className="text-2xl font-bold mt-0.5" style={{ color: eff?.active ? "var(--down)" : undefined }}>{counters ? counters.observing : "—"}</div>
          <div className="text-[0.6875rem] tracking-wider" style={{ color: eff?.active ? "var(--down)" : "var(--dim)" }}>{status}</div>
        </div>
      </div>
      <p className="text-xs text-[var(--dim)] leading-snug mt-3">
        Early mode waits while BTC is within ${pref.usd} of the target (with chop and/or low volatility, or chop + low vol + low edge),
        then calls again once price breaks away. Inside the zone confidence is capped at 58.0 and NO TRADE is forced.
        A LOCKED minute-5 call always shows, even inside the zone. Paper only — exact probabilities, and the graded record is unchanged.
        Counters are server-canonical brain-zone calling/observing state entries this window (M18 + fix 5: {counters ? counters.passCadence : "every minute server-side via the existing 1-minute cron, plus a pass on every state read, minute-bucket deduped"} Validated live brain + quality floor only{counters ? `; ${counters.observations} counted minute observations so far, last pass ${etTime(counters.lastPassAt)} ET` : ""}. {counters ? counters.missedFlipQualifier : "Missed-flip qualifier: flips between minute passes can be missed — counters are a minute-sampled lower bound, never a complete flip count."} Your-zone preference never moves them); unavailable is labeled, never invented.
      </p>
      <button type="button" className="mock-quiet-info-btn" aria-expanded={showInfo}
        aria-label="How the Quiet Zone works" onClick={() => setShowInfo(!showInfo)}>
        How the Quiet Zone works
      </button>
      {showInfo && (
        <p className="text-xs text-[var(--dim)] leading-snug mt-3 border-t border-[var(--border)] pt-3">
          Your $ replaces the near-target distance in the live read; the brain's chop (HMM ≥45%), low-vol (σ1m &lt;0.035%/min, 5m not expanding),
          and low-edge (&lt;4.0pts) logic is unchanged; HMM chop unavailable fails closed to QUIET/WAIT (M8) and cannot be toggled off. Toggling Off restores the uncapped live read
          and normal $5 discipline. Your preference is saved on this device. The canonical minute-5 recording, Quiet Zone shadow log, and record
          keep running on the brain's own rules and are never rewritten by the slider or toggle.
        </p>
      )}
    </section>
  );
});

/* ---- Simplify (owner-approved preview, 2026-12-28): three tabs
   Call | History | More. Display/client only — brain, Quiet cap 58,
   recording, grading, and history are untouched. One headline
   one lifetime Record since creation (all eras pooled, losses visible) on
   Call; eras/books/shadows detail lives behind More, never pooled
   silently. History below is the same loaded ledger rows, losses
   visible, with an era filter; lifetime aggregates stay in More. */
type KronosTab = "call" | "history" | "more";
type HistoryEra = "all" | "methA" | "prior" | "other";
const historyEraOf = (r: LedgerRow): Exclude<HistoryEra, "all"> =>
  r.brainVersion === "kronos29-methA" ? "methA"
    : r.brainVersion === "kronos29" ? "prior" : "other";
function HistoryPanel({ ledger, onExport }: {
  ledger: LedgerRow[]; onExport: (kind: "json" | "csv") => void;
}) {
  const [era, setEra] = useState<HistoryEra>("all");
  const [shown, setShown] = useState(12);
  const options: { id: HistoryEra; label: string }[] = [
    { id: "all", label: "All loaded" },
    { id: "methA", label: "Methodology A era" },
    { id: "prior", label: "Prior kronos29" },
    { id: "other", label: "Other / retired / missed" },
  ];
  const counts = (id: HistoryEra) => {
    const rows = ledger.filter((r) => id === "all" || historyEraOf(r) === id);
    const graded = rows.filter((r) => r.status === "graded");
    return {
      n: rows.length,
      w: graded.filter((r) => r.correct).length,
      l: graded.filter((r) => !r.correct).length,
      missed: rows.filter((r) => r.status === "missed").length,
      pending: rows.filter((r) => r.status === "pending").length,
    };
  };
  const filtered = ledger.filter((r) => era === "all" || historyEraOf(r) === era);
  const visible = filtered.slice(0, shown);
  return (
    <section id="kronos-history" aria-labelledby="kronos-history-heading"
      style={{ scrollMarginTop: 16 }}>
      <MockTopbar title="History" badge={<span className="mock-badge">LIVE</span>} />
      <div className="mock-fresh"><span>Graded on official settlement only</span><span>Losses shown</span></div>
      <h2 id="kronos-history-heading" className="sr-only">History, call by call</h2>
      <p className="text-xs text-[var(--dim)] mt-1 leading-snug">
        Latest {ledger.length} loaded windows (display page of 120; lifetime aggregates in More).
        Every row keeps its own era tag — eras are never pooled into one record here.
        WAIT / NO TRADE and missed windows stay in the list and the denominator.
      </p>
      <div className="flex gap-1.5 flex-wrap mt-2" role="group" aria-label="History era filter">
        {options.map((o) => {
          const c = counts(o.id);
          return (
            <button key={o.id} type="button" aria-pressed={era === o.id}
              aria-label={o.id === "all"
                ? `All loaded: ${c.n} rows across eras, not a pooled record`
                : `${o.label}: ${c.w} wins, ${c.l} losses, ${c.missed} missed, ${c.pending} pending, ${c.n} loaded`}
              onClick={() => { setEra(o.id); setShown(12); }}
              className="px-3 py-2 min-h-12 rounded-full border text-xs font-bold"
              style={era === o.id ? SELECTED_BTN
                : { borderColor: "var(--border)", color: "var(--dim)", background: "var(--surface)" }}>
              {o.id === "all"
                ? `${o.label} · ${c.n} rows`
                : `${o.label} · ${c.w}W–${c.l}L${c.missed ? ` · ${c.missed} missed` : ""}${c.pending ? ` · ${c.pending} pending` : ""}`}
            </button>
          );
        })}
      </div>
      {filtered.length === 0 ? (
        <p className="text-sm text-[var(--dim)] py-4">No loaded windows in this era yet — nothing backfilled, nothing invented.</p>
      ) : (
        <>
          <div>{visible.map((r) => <LedgerRowView key={r.id} r={r} />)}</div>
          <p className="text-xs text-[var(--dim)] leading-snug mt-2">
            Recorded edge is shown exactly as stored at recording (fee-adjusted from the
            2026-12-27 paper-book fix on, gross on earlier rows — history never rewritten).
            Export below is all {ledger.length} loaded rows, every era, each row era-tagged.
          </p>
          <div className="flex gap-2 flex-wrap mt-3 items-center">
            {shown < filtered.length && (
              <button type="button" className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold"
                onClick={() => setShown((v) => Math.min(filtered.length, v === 12 ? 40 : v + 40))}>
                Show more — {visible.length} of {filtered.length}
              </button>
            )}
            {shown > 12 && (
              <button type="button" className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold"
                onClick={() => setShown(12)}>Show fewer</button>
            )}
            <button type="button" className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold" onClick={() => onExport("json")}>Export JSON</button>
            <button type="button" className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold" onClick={() => onExport("csv")}>Export CSV</button>
          </div>
        </>
      )}
    </section>
  );
}

const QuietPanel = memo(function QuietPanel({ d }: { d: State }) {
  const brain = d.brain;
  const q = brain?.quiet;
  const log = d.quietLog;
  return (
    <Panel title="⧗ BRAIN ZONE · QUIET DETAIL · SHADOW LOG" className="mt-3 kronos-below-fold"
      right={<span className="text-xs" style={{ color: q?.active ? "var(--down)" : "var(--dim)" }}>{q ? (q.active ? "BRAIN ZONE: QUIET / WAIT" : "BRAIN ZONE: ACTIVE") : "BRAIN ZONE: UNAVAILABLE"}</span>}>
      {q && brain ? (
        <>
          {q.active ? (
            <div className="mt-2 rounded border border-[var(--crimson)] px-4 py-3" style={{ boxShadow: "0 0 18px rgba(193,39,45,.35)" }}>
              <p className="font-engraved font-bold tracking-[0.25em] text-center" style={{ color: "var(--down)" }}>⧗ BRAIN ZONE QUIET / WAIT — NO TRADE FORCED</p>
              <ul className="mt-2 space-y-1">
                {q.reasons.map((r, i) => <li key={`${i}-${r}`} className="text-sm leading-snug">· {r}</li>)}
              </ul>
              <p className="text-xs text-[var(--dim)] mt-2 text-center">
                Displayed confidence capped at {q.cap.toFixed(1)} (uncapped {brain.uncappedProbDir.toFixed(1)} {brain.direction} in shadow log).
                Direction and all 29 factors unchanged — the cap and NO TRADE are the only effects.
              </p>
            </div>
          ) : (
            <Note>Brain zone is not quiet right now (your $ zone above is a separate live-read preference). Entry needs near-target (≤5bp or ≤0.35σ) with chop (HMM ≥45%) and/or low vol (σ1m &lt;0.035%/min, 5m not expanding), or chop + low vol + low edge (&lt;4.0pts) together. Unavailable inputs never count toward entry.</Note>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
            <Tile label="DIST TO TARGET" value={`${q.distBps.toFixed(1)}bp · ${q.distSigma.toFixed(2)}σ`} color={q.nearTarget ? "var(--down)" : undefined} />
            <Tile label="CHOP (HMM)" value={q.chopPct != null ? `${q.chopPct.toFixed(0)}%` : "UNAVAILABLE"} color={q.chop ? "var(--down)" : undefined} />
            <Tile label="σ1M VOL" value={`${q.sigma1mPct.toFixed(3)}%/min`} color={q.lowVol ? "var(--down)" : undefined} />
            <Tile label="EDGE GROSS (UNCAPPED)" value={q.edgeUncapped != null ? `${(q.edgeUncapped * 100).toFixed(1)}pts` : "UNAVAILABLE"} color={q.lowEdge ? "var(--down)" : undefined} />
          </div>
        </>
      ) : <Note>Quiet Zone reading unavailable — live brain offline.</Note>}
      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <p className="text-sm">
          Shadow log ({log.shadowVersion} only — current definition; {log.excludedOlderVersion} older-version row{log.excludedOlderVersion === 1 ? "" : "s"} lifetime excluded, never pooled): <strong>{log.entered}</strong> entered · {log.graded} graded · {log.pending} pending
          {log.graded > 0 && <> · direction {log.right}W–{log.wrong}L · paired Brier (n={log.brierN}) uncapped {log.brierUncapped?.toFixed(4) ?? "—"} vs capped {log.brierCapped?.toFixed(4) ?? "—"} vs market {log.brierMarket?.toFixed(4) ?? "—"} · would-have-traded {log.wouldTrades} ({log.wouldPnl >= 0 ? "+" : "−"}${Math.abs(log.wouldPnl).toFixed(2)} hypothetical)</>}
        </p>
        <p className="text-sm mt-1">
          Primary cohort (entered ≤ minute 6.5, comparable to the minute-5 decision): <strong>{log.primary.entered}</strong> entered · {log.primary.graded} graded
          {log.primary.graded > 0 && <> · paired Brier (n={log.primary.brierN}) uncapped {log.primary.brierUncapped?.toFixed(4) ?? "—"} vs capped {log.primary.brierCapped?.toFixed(4) ?? "—"} vs market {log.primary.brierMarket?.toFixed(4) ?? "—"} · would-have-traded {log.primary.wouldTrades} ({log.primary.wouldPnl >= 0 ? "+" : "−"}${Math.abs(log.primary.wouldPnl).toFixed(2)} hypothetical)</>}
          {" "}· late entries (&gt; minute 6.5): {log.lateEntered} entered · {log.lateGraded} graded, reported separately — never pooled into the primary cohort
        </p>
        <Note>Evidence checkpoints: 100 graded interim / 200 graded primary — no verdict before. Brier is paired on identical windows at the same entry instant; rows logged before the market comparator existed count in entered/graded but not paired Brier. One shadow row per window on first QUIET entry at/after minute 5; current grading is Kalshi's official yes/no result only (from 2026-12-27), rows graded before that are fallback-era (expiration-value fallback possible). The graded record, direction, and history rules are unchanged; would-have P&amp;L is hypothetical shadow evidence only. Quiet shadow aggregates are lifetime (M5, no roll-off) and count only the current shadow-definition version ({log.shadowVersion}); older/null-version rows are excluded and counted above, never pooled — they remain in the database and export, untouched. The entry list below shows the latest 6 of the latest 30 current-version rows loaded.</Note>
        {log.rows.slice(0, 6).map((r: QuietLogRow) => (
          <div key={r.id} className="py-2 border-b border-[var(--border)]">
            <p className="text-sm">
              <span className="text-[var(--accent)] text-xs">{etDateTime(r.openTime)} ET</span>{" "}
              <strong style={{ color: r.direction === "UP" ? "var(--up)" : "var(--down)" }}>{r.direction}</strong>{" "}
              uncapped {r.uncappedProbDir.toFixed(1)} → capped {r.cappedProbDir.toFixed(1)} · min {r.enteredMinute.toFixed(1)}
              {r.wouldTrade ? " · would have traded $5" : " · would not have traded"}
              <span className="float-right">{r.result ? <strong style={{ color: r.correct ? "var(--up)" : "var(--down)" }}>{r.correct ? "RIGHT" : "WRONG"} · {r.result}</strong> : <span className="text-[var(--dim)]">PENDING</span>}</span>
            </p>
            <p className="text-xs text-[var(--dim)] leading-snug">{r.reasons.join(" · ")}</p>
          </div>
        ))}
        {log.rows.length === 0 && <Note>No {log.shadowVersion} Quiet Zone entries logged yet — first entry at/after minute 5 starts the current-version shadow evidence. Nothing backfilled.</Note>}
      </div>
    </Panel>
  );
});

function FlipPanel({ radar }: { radar: Radar }) {
  const f = radar.flip;
  const color = f.level === "Severe" ? "var(--down)" : f.level === "High" ? "var(--accent)" : "var(--up)";
  return (
    <Panel title="⧗ FLIP RADAR" right={<ShadowBadge />}>
      <BigRead label={`BRAIN ${f.leaderSide === "UP" ? "▲" : "▼"} ${f.leaderSide} LEADER → FLIP ${f.flipSide} · ${f.level.toUpperCase()}`}
        value={`${f.flipSettlePct.toFixed(1)}%`} color={color}
        sub={`flip by settlement${f.flipBy11Pct != null ? ` · ${f.flipBy11Pct.toFixed(1)}% leader-side reversal by minute 11` : " · minute 11 passed"} · coverage ${f.coveragePct}% (missing inputs renormalized, never shrunk silently)`} />
      {f.causes.length > 0 && (
        <div className="mt-1">
          <p className="text-[0.6875rem] tracking-[0.22em] text-[var(--dim)]">TOP FLIP CAUSES</p>
          {f.causes.map((c, i) => <p key={`${i}-${c.name}`} className="text-xs leading-snug mt-1">· <strong>{c.name}</strong> — {c.detail}</p>)}
        </div>
      )}
      <Note>{f.valueNote}</Note>
      <details className="mt-2">
        <summary className="text-sm text-[var(--accent)] cursor-pointer min-h-12 flex items-center">All radar factors</summary>
        {f.factors.map((x, i) => (
          <p key={`${i}-${x.name}`} className={`text-xs leading-snug mt-1.5 ${x.available ? "" : "text-[var(--dim)]"}`}>
            <strong>{x.name}</strong> {x.available ? x.score.toFixed(2) : "UNAVAILABLE"} — {x.detail}
          </p>
        ))}
      </details>
      <Note>Shadow only, weight 0 — never moves the call. Leader = 29-factor brain read.</Note>
    </Panel>
  );
}

function LensPanel({ radar }: { radar: Radar }) {
  const l = radar.lens;
  return (
    <Panel title="⧗ SETTLEMENT LENS" right={<ShadowBadge />}>
      <BigRead label={`FINAL-60S AVERAGE · ${l.side}`}
        value={`${l.confPct.toFixed(1)}%`} color={l.side === "UP" ? "var(--up)" : "var(--down)"}
        sub={`UP ${l.upPct.toFixed(1)}% · ${l.divergencePts >= 0 ? "+" : ""}${l.divergencePts.toFixed(1)}pts vs brain uncapped`} />
      <div className="grid grid-cols-2 gap-2 mt-2">
        <Tile label="FORECAST FINAL AVG" value={money(l.forecastAvg)} />
        <Tile label="AVG VS TARGET" value={`${l.forecastAvgVsTargetUsd >= 0 ? "+" : "−"}${money(Math.abs(l.forecastAvgVsTargetUsd))}`} color={l.forecastAvgVsTargetUsd >= 0 ? "var(--up)" : "var(--down)"} />
        <Tile label="BRTI PROXY (MEDIAN EST.)" value={money(l.approx)} />
        <Tile label="VENUE SPREAD" value={l.divergenceUsd != null ? money(l.divergenceUsd) : "—"} />
      </div>
      <Note>{l.coverage}. Unavailable, never invented: {l.unavailable.join(", ")}.
        {l.finalMinute ? ` ${l.finalMinute.note}` : ` Settlement minute starts in ${Math.floor(l.secsToSettlementMinute / 60)}:${String(l.secsToSettlementMinute % 60).padStart(2, "0")}.`}</Note>
      <Note>Settlement is an average, not a print — a late cross can still lose. Locked-print / settlement figures here are a proxy/estimate, not official BRTI. Grading uses official Kalshi/CF Benchmarks settlement only. Shadow only, weight 0 — never moves the call.</Note>
      {l.tauEff && (
        <div className="mt-3 rounded border border-[var(--border)] bg-[var(--surface)] p-3" role="group" aria-label="Tau effective lens shadow">
          <p className="text-sm">
            <strong>τ<sub>eff</sub> LENS</strong> <ShadowBadge />{" "}
            <strong style={{ color: l.tauEff.side === "UP" ? "var(--up)" : "var(--down)" }}>
              {l.tauEff.side === "UP" ? "▲" : "▼"} {l.tauEff.side} {l.tauEff.confPct.toFixed(1)}%
            </strong>
          </p>
          <p className="text-xs text-[var(--dim)] leading-snug mt-1">
            UP {l.tauEff.upPct.toFixed(1)}% ({l.tauEff.divergencePts >= 0 ? "+" : ""}{l.tauEff.divergencePts.toFixed(1)}pts vs live lens)
            · {l.tauEff.secsLeft.toFixed(0)}s left · τ<sub>eff</sub> {l.tauEff.tauEffSec.toFixed(1)}s
            · sd {l.tauEff.sdPct.toFixed(3)}% (lens {l.tauEff.legacySdPct.toFixed(3)}%)
            · stratum {l.tauEff.stratum}
            {l.tauEff.lockedPrintsEst != null && <> · ~{l.tauEff.lockedPrintsEst} locked prints proxy/estimate, not official BRTI ({l.tauEff.lockedWeightPct}%)</>}
          </p>
          <Note>{l.tauEff.note}</Note>
        </div>
      )}
    </Panel>
  );
}

function WeatherPanel({ radar }: { radar: Radar }) {
  const w = radar.weather;
  return (
    <Panel title="⧗ WEATHER ENSEMBLE" right={<ShadowBadge />}>
      <BigRead label={`${w.paths.toLocaleString()} PATHS · 7 SCENARIOS · ${w.side}`}
        value={`${w.confPct.toFixed(1)}%`} color={w.side === "UP" ? "var(--up)" : "var(--down)"}
        sub={`UP ${w.upPct.toFixed(1)}% · ${w.divergencePts >= 0 ? "+" : ""}${w.divergencePts.toFixed(1)}pts vs brain uncapped · ${w.regime.label} regime`} />
      <div className="grid grid-cols-3 gap-2 mt-2">
        <Tile label="CONE P10" value={money(w.cone.p10)} />
        <Tile label="CONE P50" value={money(w.cone.p50)} />
        <Tile label="CONE P90" value={money(w.cone.p90)} />
      </div>
      <Note>80% cone width {money(w.cone.width80Usd)} ({w.cone.spreadLabel}) · cone confidence cap {w.cone.confCapPct.toFixed(1)} · drivers: {w.regime.drivers.join(" · ")}</Note>
      <div className="mt-2">
        {w.scenarios.map((sc) => (
          <div key={sc.name} className="py-1.5 border-b border-[var(--border)]">
            <div className="flex items-baseline gap-2 text-sm">
              <span className="flex-1">{sc.name}</span>
              <span className="text-xs text-[var(--dim)]">{sc.weightPct.toFixed(1)}% · {sc.paths.toLocaleString()}</span>
              <strong style={{ color: sc.upPct >= 50 ? "var(--up)" : "var(--down)" }}>UP {sc.upPct.toFixed(1)}%</strong>
            </div>
            <div className="relative h-1.5 mt-1 rounded bg-[var(--surface)]" aria-hidden>
              <div className="absolute inset-y-0 left-0 rounded" style={{ width: `${clampPct(sc.upPct)}%`, background: sc.upPct >= 50 ? "var(--accent)" : "var(--crimson)" }} />
              <div className="absolute inset-y-0 left-1/2 w-px bg-[var(--border)]" />
            </div>
            <p className="text-xs text-[var(--dim)] mt-0.5">{sc.note} · median avg {money(sc.medianAvg)}</p>
          </div>
        ))}
      </div>
      <Note>Nowcast: {w.nowcast.note}{w.nowcast.crossEtaMin != null ? ` Cross ETA ~${w.nowcast.crossEtaMin.toFixed(1)}m at current velocity.` : ""}</Note>
      <Note>{w.assimilation.note} Analog: {w.analog.note}</Note>
      <Note>Bias: {w.bias.note} Corrected UP {w.bias.correctedUpPct.toFixed(1)}%.</Note>
      <Note>Warning {w.warning.level}: {w.warning.note} {w.value.note} Stable window seed (common random numbers) — Monte Carlo error ~±0.5pt max at 10,000 paths; final-minute paths collapse toward the locked settlement average (proxy/estimate, not official BRTI; grading is official Kalshi/CF Benchmarks settlement only).</Note>
    </Panel>
  );
}

function ScalpPanel({ radar, freshness }: { radar: Radar; freshness: State["freshness"] }) {
  const sc = radar.scalp;
  // Batch 2 display gate: a crossed/stale read never displays OPEN.
  // Shadow logging/grading definition is unchanged (weight 0).
  const gated = freshness.active && sc.state === "OPEN";
  const shownState = gated ? "STALE — NO SCALP" : sc.state;
  const color = gated ? "var(--down)" : sc.state === "OPEN" ? "var(--up)" : sc.state === "WATCH" ? "var(--accent)" : "var(--dim)";
  return (
    <Panel title="⧗ SCALP RADAR" right={<ShadowBadge />}>
      <BigRead label="PAPER SCALP · SHADOW FAIR = BRAIN 50 / WEATHER 30 / LENS 20"
        value={shownState} color={color}
        sub={sc.pick ? `${sc.pick.side} score ${sc.pick.score}/100 · fair ${sc.pick.fairPct.toFixed(1)}¢ vs ask ${sc.pick.askC?.toFixed(1) ?? "—"}¢` : undefined} />
      {sc.sides.map((side) => (
        <div key={side.side} className="py-2 border-b border-[var(--border)]">
          <p className="text-sm">
            <strong style={{ color: side.side === "UP" ? "var(--up)" : "var(--down)" }}>{side.side}</strong>{" "}
            fair {side.fairPct.toFixed(1)}¢ · ask {side.askC?.toFixed(1) ?? "—"}¢ / bid {side.bidC?.toFixed(1) ?? "—"}¢
            {side.edgeC != null && <> · edge {side.edgeC.toFixed(1)}¢</>}
            {side.targetC != null && <> · target {side.targetC.toFixed(1)}¢ stop {side.stopC?.toFixed(1)}¢</>}
            <span className="float-right font-semibold">{side.score}/100</span>
          </p>
          {side.reasons.map((r, i) => <p key={`${i}-${r}`} className="text-xs text-[var(--dim)] leading-snug">+ {r}</p>)}
          {side.blockers.map((b, i) => <p key={`${i}-${b}`} className="text-xs leading-snug" style={{ color: "var(--down)" }}>✕ {b}</p>)}
        </div>
      ))}
      {sc.windowBlockers.map((b, i) => <p key={`${i}-${b}`} className="text-xs mt-1.5" style={{ color: "var(--down)" }}>✕ {b}</p>)}
      {gated && <p className="text-xs mt-1.5" style={{ color: "var(--down)" }}>✕ Freshness gate (Batch 2): {freshness.reasons.join("; ")} — scalp OPEN suppressed on stale/crossed inputs; shadow evidence definition unchanged.</p>}
      <Note>{sc.note}</Note>
      <Note>{sc.timeStopNote} Separate paper shadow — never the $5 book, never an order. Evidence below grades settlement-direction agreement only, not scalp target/stop/time-stop exit outcomes.</Note>
    </Panel>
  );
}

function Shadow12Panel({ radar }: { radar: Radar }) {
  const sh = radar.shadow12;
  return (
    <Panel title="⧗ SHADOW12" right={<ShadowBadge />}>
      <BigRead label="12 SHADOW READS vs BRAIN LEADER"
        value={`${sh.agreeing}/${sh.agreeing + sh.disagreeing} AGREE`}
        color={sh.disagreeing >= sh.agreeing + 2 ? "var(--down)" : "var(--accent)"}
        sub={`${sh.verdict} ${sh.neutral} neutral · ${12 - sh.available} unavailable.`} />
      <div className="grid sm:grid-cols-2 gap-x-6">
        {sh.rows.map((r) => (
          <div key={r.name} className="flex items-baseline gap-2 py-1.5 border-b border-[var(--border)] text-sm">
            <span className={`flex-1 leading-tight ${r.score == null ? "text-[var(--dim)]" : ""}`}>{r.name}<span className="block text-[0.6875rem] text-[var(--dim)]">{r.source}</span></span>
            <span className="text-xs" style={{ color: r.agrees == null ? "var(--dim)" : r.agrees ? "var(--up)" : "var(--down)" }}>
              {r.score == null ? "UNAVAILABLE" : `${r.score >= 0 ? "+" : ""}${r.score.toFixed(2)} ${r.agrees == null ? "· neutral" : r.agrees ? "· agrees" : "· disagrees"}`}
            </span>
          </div>
        ))}
      </div>
      <Note>Agreement board over inputs the 29 factors already use — Shadow12 and the whole radar suite stay weight 0; the call comes from the 29 factors alone.</Note>
    </Panel>
  );
}

/* K-BUG-05 coverage-scaled adjScore shadow (weight 0). Display +
   evidence only: the live call, Quiet, $5 book, record, and headline
   never read this. Logged per recorded window, paired-Brier-graded
   vs the live Methodology A era primary cohort + market. */
const CoverageShadowPanel = memo(function CoverageShadowPanel({ d }: { d: State }) {
  const log = d.coverageLog;
  const p = log.primary;
  const cov = log.coverage;
  const sh = d.brain?.coverageShadow;
  const b4 = (v: number | null) => v == null ? "—" : v.toFixed(4);
  return (
    <Panel title="⧗ SHADOW — COVERAGE-SCALED ADJSCORE" className="mt-3 kronos-below-fold" right={<ShadowBadge />}>
      <p className="text-xs text-[var(--dim)] mt-1 leading-snug">
        K-BUG-05 test: live adjScore renormalizes over available non-factor-1 weight, so thinner
        coverage can carry full-strength adjustment. This shadow scales adjScore by coverage
        (available non-factor-1 base weight / 96.5), otherwise the identical equation and inputs.
        Weight 0 — it never moves the live probability, call, Quiet Zone, $5 book, record, or headline.
        This is the existing K-BUG-05 shadow, separate from Batch 4 shadow 3b below (genuine-prior
        factor 4 + no-renormalization): separate logs and evidence, never pooled or double-counted.
      </p>
      {sh && d.brain ? (
        <p className="text-sm mt-2 leading-relaxed">
          Current window shadow read:{" "}
          <strong style={{ color: sh.direction === "UP" ? "var(--up)" : "var(--down)" }}>
            {sh.direction === "UP" ? "▲" : "▼"} {sh.direction} {sh.probDir.toFixed(1)}%
          </strong>{" "}
          <span className="text-[var(--dim)]">
            (UP {sh.probUp.toFixed(1)}% uncapped vs live UP {d.brain.uncappedProbUp.toFixed(1)}% uncapped ·
            coverage {sh.coveragePct.toFixed(1)}% — {sh.availableNonF1Weight.toFixed(1)}/{sh.totalNonF1Weight.toFixed(1)} non-factor-1 base weight ·
            adjScore {sh.adjScore >= 0 ? "+" : ""}{sh.adjScore.toFixed(3)} → scaled {sh.scaledAdjScore >= 0 ? "+" : ""}{sh.scaledAdjScore.toFixed(3)})
          </span>
        </p>
      ) : (
        <p className="text-sm text-[var(--dim)] mt-2">Current shadow read unavailable this refresh — the live call is unaffected. Labeled, never invented.</p>
      )}
      <p className="text-sm mt-2 leading-relaxed">
        <strong className="text-[var(--accent)]">Primary cohort</strong>{" "}
        <span className="text-[var(--dim)]">(Methodology A era on-time recorded windows, late excluded):</span>{" "}
        {p.logged} logged · {p.graded} graded · {p.pending} pending
        {p.pairedN > 0 ? (
          <> · paired Brier (n={p.pairedN}) live uncapped <strong>{b4(p.brierLiveUncapped)}</strong> vs
            shadow uncapped <strong>{b4(p.brierShadowUncapped)}</strong>
            {p.deltaShadowMinusLive != null && <> · Δ shadow−live <strong style={{ color: p.deltaShadowMinusLive < 0 ? "var(--up)" : p.deltaShadowMinusLive > 0 ? "var(--down)" : undefined }}>
              {p.deltaShadowMinusLive >= 0 ? "+" : ""}{p.deltaShadowMinusLive.toFixed(4)}</strong> (negative = shadow better)</>}
            {" "}· capped pair live {b4(p.brierLiveCapped)} vs shadow {b4(p.brierShadowCapped)}
            {p.pairedMarketN > 0 && <> · market subset (n={p.pairedMarketN}) live {b4(p.brierLiveMarketSubset)} vs shadow {b4(p.brierShadowMarketSubset)} vs market {b4(p.brierMarket)}</>}
          </>
        ) : <> · paired Brier — (no graded primary windows yet)</>}
        {" "}· shadow direction differed from live on {p.directionFlips} logged · {p.quietLogged} Quiet
      </p>
      <p className="text-sm text-[var(--dim)] mt-1 leading-relaxed">
        Coverage distribution (primary, n={cov.n}):{" "}
        {cov.n > 0
          ? <>min {cov.minPct?.toFixed(1)}% · median {cov.medianPct?.toFixed(1)}% · mean {cov.meanPct?.toFixed(1)}% · max {cov.maxPct?.toFixed(1)}%
              {" "}· {cov.buckets.map((b) => `${b.label}: ${b.count}`).join(" · ")}
              {" "}(ceiling ≈96.4% at recording — factor #15 is structurally unavailable then)</>
          : "no primary shadow rows yet"}
        {" "}· late rows {log.lateLogged} logged / {log.lateGraded} graded, reported separately, never pooled
        {" "}· all rows {log.logged} logged / {log.graded} graded / {log.pending} pending · {log.shadowVersion} only
        ({log.excludedOlderVersion} other-version row{log.excludedOlderVersion === 1 ? "" : "s"} lifetime excluded, never pooled)
      </p>
      <p className="text-sm mt-1">
        Evidence checkpoints: <strong>{p.pairedN}/100</strong> paired interim · <strong>{p.pairedN}/200</strong> paired
        promotion consideration — no verdict before, inconclusive is not a pass.
      </p>
      <Note>{log.note}</Note>
    </Panel>
  );
});

/* Batch 4 shadows 3a/3b (weight 0). Display + evidence only: the
   live call, Quiet, $5 book, record, cohort, and headline never
   read these. Each has its own identity/log/aggregates; logged per
   recorded window (unavailable stored with reason), paired-Brier-
   graded vs the live Methodology A era primary cohort + market. */
type Batch4Log = State["factor16Log"];
function Batch4ShadowPanel({ title, intro, current, log, interim }: {
  title: string; intro: string; current: React.ReactNode;
  log: Batch4Log; interim: number | null;
}) {
  const p = log.primary;
  const cov = log.coverage;
  const b4 = (v: number | null) => v == null ? "—" : v.toFixed(4);
  const barPct = Math.min(100, (p.pairedN / 200) * 100);
  return (
    <Panel title={title} className="mt-3 kronos-below-fold" right={<ShadowBadge />}>
      <p className="text-xs text-[var(--dim)] mt-1 leading-snug">{intro}</p>
      {current}
      <p className="text-sm mt-2 leading-relaxed">
        <strong className="text-[var(--accent)]">Primary cohort</strong>{" "}
        <span className="text-[var(--dim)]">(Methodology A era on-time recorded windows, late excluded):</span>{" "}
        {p.logged} logged · {p.available} available · {p.unavailable} unavailable · {p.graded} graded · {p.pending} pending
        {p.pairedN > 0 ? (
          <> · paired Brier (n={p.pairedN}) brain uncapped <strong>{b4(p.brierLiveUncapped)}</strong> vs
            shadow uncapped <strong>{b4(p.brierShadowUncapped)}</strong>
            {p.deltaShadowMinusLive != null && <> · Δ shadow−brain <strong style={{ color: p.deltaShadowMinusLive < 0 ? "var(--up)" : p.deltaShadowMinusLive > 0 ? "var(--down)" : undefined }}>
              {p.deltaShadowMinusLive >= 0 ? "+" : ""}{p.deltaShadowMinusLive.toFixed(4)}</strong> (negative = shadow better)</>}
            {" "}· capped pair brain {b4(p.brierLiveCapped)} vs shadow {b4(p.brierShadowCapped)}
            {p.pairedMarketN > 0 && <> · market subset (n={p.pairedMarketN}) brain {b4(p.brierLiveMarketSubset)} vs shadow {b4(p.brierShadowMarketSubset)} vs market {b4(p.brierMarket)}</>}
          </>
        ) : <> · paired Brier — (no graded primary windows yet; evidence accumulates prospectively from n=0)</>}
        {" "}· shadow direction differed from live on {p.directionFlips} logged · {p.quietLogged} Quiet
      </p>
      <p className="text-sm text-[var(--dim)] mt-1 leading-relaxed">
        Coverage distribution (primary, n={cov.n}):{" "}
        {cov.n > 0
          ? <>min {cov.minPct?.toFixed(1)}% · median {cov.medianPct?.toFixed(1)}% · mean {cov.meanPct?.toFixed(1)}% · max {cov.maxPct?.toFixed(1)}%
              {" "}· {cov.buckets.map((b) => `${b.label}: ${b.count}`).join(" · ")}</>
          : "no primary shadow rows yet"}
        {" "}· late rows {log.lateLogged} logged / {log.lateGraded} graded, reported separately, never pooled
        {" "}· all rows {log.logged} logged / {log.available} available / {log.unavailable} unavailable / {log.graded} graded / {log.pending} pending · {log.shadowVersion} only
        ({log.excludedOlderVersion} other-version row{log.excludedOlderVersion === 1 ? "" : "s"} lifetime excluded, never pooled)
      </p>
      <div className="mt-2">
        <p className="text-sm">
          Evidence bar:{" "}
          {interim != null && <><strong>{p.pairedN}/{interim}</strong> paired interim read · </>}
          <strong>{p.pairedN}/200</strong> paired promotion consideration — beating brain + market Brier
          after fees + separate owner approval + a new era/cohort; no verdict before, inconclusive is
          not a pass, promotion never automatic.
        </p>
        <div className="mt-1.5 h-2.5 rounded-full border border-[var(--border)] overflow-hidden"
          role="progressbar" aria-label={`Paired graded evidence ${p.pairedN} of 200`}
          aria-valuenow={Math.min(p.pairedN, 200)} aria-valuemin={0} aria-valuemax={200}>
          <div className="h-full" style={{ width: `${barPct}%`, background: "linear-gradient(90deg, var(--crimson), var(--accent))" }} />
        </div>
      </div>
      <Note>{log.note}</Note>
    </Panel>
  );
}

const Factor16ShadowPanel = memo(function Factor16ShadowPanel({ d }: { d: State }) {
  const sh = d.brain?.factor16Shadow;
  return (
    <Batch4ShadowPanel
      title="⧗ SHADOW 3a — FACTOR-16 MARKET-FREE"
      interim={null}
      log={d.factor16Log}
      intro="Batch 4 test 3a: same 29 legs, equation, and inputs as the live brain with factor #16 Prediction-market gap (the Kalshi-price import) removed — unavailable weight 0, adjustment renormalized over the remaining available weight (live coverage semantics, nothing beyond it), coverage reported identical to live, live Quiet state/cap 58 identical. The difference from live attributes to factor 16 alone. Weight 0 — it never moves the live probability, call, Quiet Zone, $5 book, record, cohort, or headline."
      current={sh && d.brain ? (
        sh.available && sh.direction && sh.probDir != null && sh.probUp != null ? (
          <p className="text-sm mt-2 leading-relaxed">
            Current window shadow read:{" "}
            <strong style={{ color: sh.direction === "UP" ? "var(--up)" : "var(--down)" }}>
              {sh.direction === "UP" ? "▲" : "▼"} {sh.direction} {sh.probDir.toFixed(1)}%
            </strong>{" "}
            <span className="text-[var(--dim)]">
              (UP {sh.probUp.toFixed(1)}% uncapped vs live UP {d.brain.uncappedProbUp.toFixed(1)}% uncapped ·
              coverage {sh.coveragePct.toFixed(1)}% identical to live — {sh.availableNonF1Weight.toFixed(1)}/{sh.totalNonF1Weight.toFixed(1)} non-factor-1 base weight ·
              factor #16 {sh.factor16Available ? `live score ${sh.factor16Score != null ? (sh.factor16Score >= 0 ? "+" : "") + sh.factor16Score.toFixed(2) : "—"}, removed here` : "already unavailable live, so shadow = live"} ·
              adjScore {sh.adjScore >= 0 ? "+" : ""}{sh.adjScore.toFixed(3)} → shadow {sh.shadowAdjScore != null ? (sh.shadowAdjScore >= 0 ? "+" : "") + sh.shadowAdjScore.toFixed(3) : "—"})
            </span>
          </p>
        ) : (
          <p className="text-sm text-[var(--dim)] mt-2">Current shadow read unavailable this refresh{sh.unavailableReason ? ` — ${sh.unavailableReason}` : ""}. Recorded as unavailable at recording, never invented; the live call is unaffected.</p>
        )
      ) : (
        <p className="text-sm text-[var(--dim)] mt-2">Current shadow read unavailable this refresh — the live call is unaffected. Labeled, never invented.</p>
      )}
    />
  );
});

const Factor4ShadowPanel = memo(function Factor4ShadowPanel({ d }: { d: State }) {
  const sh = d.brain?.factor4CoverageShadow;
  return (
    <Batch4ShadowPanel
      title="⧗ SHADOW 3b — FACTOR-4 PRIOR + NO-RENORM COVERAGE"
      interim={100}
      log={d.factor4Log}
      intro="Batch 4 test 3b: factor #4 decay only vs a genuinely-prior stored snapshot (distinct identity, 45–300s old at the brain as-of; self-comparison impossible — no such prior means shadow factor #4 is unavailable, weight 0), and NO coverage renormalization (adjScore divided by total non-factor-1 weight 96.5, coverage reported, floor shadow available base weight ≥ 75). Factor #16 and live Quiet state/cap 58 are identical to live. Separate from the K-BUG-05 coverage-scaled shadow above — no-renorm equals adjScore × coverage given identical scores (up to live adjScore's rounded factor-1 weight, ~1e-4), so 3b differs from K-BUG-05 essentially only through genuine-prior factor #4; evidence is never pooled or double-counted. Weight 0 — it never moves the live probability, call, Quiet Zone, $5 book, record, cohort, or headline."
      current={sh && d.brain ? (
        sh.available && sh.direction && sh.probDir != null && sh.probUp != null ? (
          <p className="text-sm mt-2 leading-relaxed">
            Current window shadow read:{" "}
            <strong style={{ color: sh.direction === "UP" ? "var(--up)" : "var(--down)" }}>
              {sh.direction === "UP" ? "▲" : "▼"} {sh.direction} {sh.probDir.toFixed(1)}%
            </strong>{" "}
            <span className="text-[var(--dim)]">
              (UP {sh.probUp.toFixed(1)}% uncapped vs live UP {d.brain.uncappedProbUp.toFixed(1)}% uncapped ·
              coverage {sh.coveragePct.toFixed(1)}% — {sh.availableNonF1Weight.toFixed(1)}/{sh.totalNonF1Weight.toFixed(1)} non-factor-1 base weight, no renormalization ·
              shadow available base weight {sh.shadowAvailableBaseWeight.toFixed(1)} (floor {sh.coverageFloor.toFixed(0)}) ·
              factor #4 {sh.factor4Available
                ? `shadow score ${sh.factor4ShadowScore != null ? (sh.factor4ShadowScore >= 0 ? "+" : "") + sh.factor4ShadowScore.toFixed(2) : "—"} vs live ${sh.factor4LiveScore != null ? (sh.factor4LiveScore >= 0 ? "+" : "") + sh.factor4LiveScore.toFixed(2) : "—"} (prior snapshot #${sh.priorSnapshotId ?? "—"}, ${sh.priorSnapshotAgeSec != null ? sh.priorSnapshotAgeSec.toFixed(0) + "s old" : "age —"})`
                : "unavailable in shadow (no genuinely-prior snapshot), weight 0"} ·
              adjScore {sh.adjScore >= 0 ? "+" : ""}{sh.adjScore.toFixed(3)} → shadow {sh.shadowAdjScore != null ? (sh.shadowAdjScore >= 0 ? "+" : "") + sh.shadowAdjScore.toFixed(3) : "—"})
            </span>
          </p>
        ) : (
          <p className="text-sm text-[var(--dim)] mt-2">Current shadow read unavailable this refresh{sh.unavailableReason ? ` — ${sh.unavailableReason}` : ""}. Recorded as unavailable at recording, never invented; the live call is unaffected.</p>
        )
      ) : (
        <p className="text-sm text-[var(--dim)] mt-2">Current shadow read unavailable this refresh — the live call is unaffected. Labeled, never invented.</p>
      )}
    />
  );
});

/* Methodology A M9 settlement-shaped shadow (weight 0). Separate
   identity/storage/aggregates/display from radar lens/tau. */
const SettlementShadowPanel = memo(function SettlementShadowPanel({ d }: { d: State }) {
  const sh = d.brain?.settlementShadow;
  return (
    <Batch4ShadowPanel
      title="⧗ SHADOW — SETTLEMENT-SHAPED (M9)"
      interim={100}
      log={d.settlementLog}
      intro="Methodology A test M9: standalone final-60s settlement-average probability — exact Brownian average variance (tau_eff), drift-adjusted forecast average, final-minute locked prints as a proxy/estimate, not official BRTI (observed 1s BRTI prints unavailable, never presented as observed), constituent half-spread uncertainty. Grading uses official Kalshi/CF Benchmarks settlement only — this shadow never grades anything. The live settlement model can be overconfident near close; this shadow must beat brain + market on paired Brier before any promotion. Weight 0 — it never moves the live probability, call, Quiet Zone, $5 book, record, or headline."
      current={sh && d.brain ? (
        sh.available && sh.direction && sh.probDir != null && sh.probUp != null ? (
          <p className="text-sm mt-2 leading-relaxed">
            Current window shadow read:{" "}
            <strong style={{ color: sh.direction === "UP" ? "var(--up)" : "var(--down)" }}>
              {sh.direction === "UP" ? "▲" : "▼"} {sh.direction} {sh.probDir.toFixed(1)}%
            </strong>{" "}
            <span className="text-[var(--dim)]">
              (UP {sh.probUp.toFixed(1)}% uncapped vs live UP {d.brain.uncappedProbUp.toFixed(1)}% uncapped ·
              forecast settlement avg {sh.forecastAvg != null ? `$${sh.forecastAvg.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"} ·
              tau_eff {sh.tauEffSec != null ? `${sh.tauEffSec.toFixed(1)}s` : "—"} · sigma_avg {sh.sigmaAvgPct != null ? `${sh.sigmaAvgPct.toFixed(4)}%` : "—"} ·
              drift {sh.driftPctMin != null ? `${sh.driftPctMin >= 0 ? "+" : ""}${sh.driftPctMin.toFixed(4)}%/min` : "—"}
              {sh.lockedPrintsEst != null ? ` · ~${sh.lockedPrintsEst} prints locked (proxy/estimate, not official BRTI)` : ""}
              {sh.spreadUsd != null ? ` · constituent spread $${sh.spreadUsd.toFixed(2)}` : ""})
            </span>
          </p>
        ) : (
          <p className="text-sm text-[var(--dim)] mt-2">Current shadow read unavailable this refresh{sh.unavailableReason ? ` — ${sh.unavailableReason}` : ""}. Recorded as unavailable at recording, never invented; the live call is unaffected.</p>
        )
      ) : (
        <p className="text-sm text-[var(--dim)] mt-2">Current shadow read unavailable this refresh — the live call is unaffected. Labeled, never invented.</p>
      )}
    />
  );
});

/* Methodology A M10 sign-correction shadow (weight 0). Verified:
   Coinbase trade side is the MAKER side, so live factors
   5/13/15/17 + buyers% are inverted; live brain unchanged. */
const SigncheckShadowPanel = memo(function SigncheckShadowPanel({ d }: { d: State }) {
  const sh = d.brain?.signcheckShadow;
  const review = d.signcheckLog.review;
  const b4 = (v: number | null) => v == null ? "—" : v.toFixed(4);
  const signed = (v: number) => `${v >= 0 ? "+" : "−"}$${Math.abs(v).toFixed(2)}`;
  const reviewPacket = (
    <div className={`mt-2 rounded border px-3 py-2 ${review.reviewReady ? "border-[var(--accent)]" : "border-[var(--border)]"}`}
      role="status" aria-label="M10 fast-track review packet">
      <p className="text-sm">
        <strong className="text-[var(--accent)]">Fast-track review (fix 3): {review.pairedN}/{review.threshold} paired</strong>{" "}
        — {review.reviewReady
          ? <strong>REVIEW-READY. Packet below; NO auto-promote, weight stays 0.</strong>
          : <>collecting — review flags automatically at {review.threshold} paired graded windows; no verdict before.</>}
      </p>
      <p className="text-sm mt-1 leading-relaxed">
        Paired Brier (n={review.pairedN}, identical windows): brain <strong>{b4(review.brierBrain)}</strong> ·
        M10 shadow <strong>{b4(review.brierShadow)}</strong>
        {review.deltaShadowMinusBrain != null && <> · Δ shadow−brain <strong>{review.deltaShadowMinusBrain >= 0 ? "+" : ""}{review.deltaShadowMinusBrain.toFixed(4)}</strong> (negative = shadow better)</>}
        {review.pairedMarketN > 0
          ? <> · market subset (n={review.pairedMarketN}): brain {b4(review.brierBrainMarketSubset)} · shadow {b4(review.brierShadowMarketSubset)} · market {b4(review.brierMarket)}
              {review.deltaShadowMinusMarket != null && <> · Δ shadow−market <strong>{review.deltaShadowMinusMarket >= 0 ? "+" : ""}{review.deltaShadowMinusMarket.toFixed(4)}</strong></>}</>
          : <> · market Brier — (no paired market-mid windows yet)</>}
      </p>
      <p className="text-sm mt-1 leading-relaxed">
        After-fee hypothetical $5 integer books (priced n={review.afterFee.pricedN}
        {review.afterFee.unpricedN > 0 ? `, ${review.afterFee.unpricedN} unpriced — no stored ask, excluded` : ""}):
        M10 shadow <strong>{signed(review.afterFee.shadowPnl)}</strong> on {review.afterFee.shadowTrades} trades ·
        brain <strong>{signed(review.afterFee.brainPnl)}</strong> on {review.afterFee.brainTrades} trades.
        <span className="text-[var(--dim)]"> {review.afterFee.note}</span>
      </p>
      <p className="text-xs text-[var(--dim)] mt-1">{review.promotion}</p>
    </div>
  );
  return (
    <Batch4ShadowPanel
      title="⧗ SHADOW — SIGN-CORRECTION (M10)"
      interim={100}
      log={d.signcheckLog}
      intro="Methodology A test M10: verified 2026-12-28 — Coinbase trade side is the MAKER side (official docs + live tape), so live factors #5/#13/#15/#17 and buyers% read the tape inverted; Kraken/OKX sides are taker side and unchanged. This shadow recomputes the identical equation with only Coinbase-side signs corrected plus word-boundary RSS tone for factor #24 (substring matching false-fires: bank→ban, waterfalls→falls). Factor-16 double-count is the separate 3a shadow. Live brain is unchanged by M10 — corrections earn weight only via paired-Brier evidence + owner approval + a new era. Weight 0."
      current={<>{sh && d.brain ? (
        sh.available && sh.direction && sh.probDir != null && sh.probUp != null ? (
          <p className="text-sm mt-2 leading-relaxed">
            Current window shadow read:{" "}
            <strong style={{ color: sh.direction === "UP" ? "var(--up)" : "var(--down)" }}>
              {sh.direction === "UP" ? "▲" : "▼"} {sh.direction} {sh.probDir.toFixed(1)}%
            </strong>{" "}
            <span className="text-[var(--dim)]">
              (UP {sh.probUp.toFixed(1)}% uncapped vs live UP {d.brain.uncappedProbUp.toFixed(1)}% uncapped ·
              buyers live {sh.liveBuyersPct != null ? `${sh.liveBuyersPct.toFixed(1)}%` : "—"} → corrected {sh.correctedBuyersPct != null ? `${sh.correctedBuyersPct.toFixed(1)}%` : "—"} ·
              {sh.corrections.map((c) => `#${c.rank} ${c.liveScore != null ? (c.liveScore >= 0 ? "+" : "") + c.liveScore.toFixed(2) : "—"}→${c.correctedScore != null ? (c.correctedScore >= 0 ? "+" : "") + c.correctedScore.toFixed(2) : "—"}`).join(" · ")}
              {sh.rssToneLive != null || sh.rssToneCorrected != null
                ? ` · RSS tone ${sh.rssToneLive != null ? sh.rssToneLive.toFixed(2) : "—"}→${sh.rssToneCorrected != null ? sh.rssToneCorrected.toFixed(2) : "—"} (word-boundary)`
                : ""})
            </span>
          </p>
        ) : (
          <p className="text-sm text-[var(--dim)] mt-2">Current shadow read unavailable this refresh{sh.unavailableReason ? ` — ${sh.unavailableReason}` : ""}. Recorded as unavailable at recording, never invented; the live call is unaffected.</p>
        )
      ) : (
        <p className="text-sm text-[var(--dim)] mt-2">Current shadow read unavailable this refresh — the live call is unaffected. Labeled, never invented.</p>
      )}
      {reviewPacket}
    </>
    }
    />
  );
});

/* ---- UI upgrade layer (display only — never feeds the brain) ---- */
type KronosTheme = "olympus" | "ember" | "obsidian";
const THEMES: { id: KronosTheme; label: string }[] = [
  { id: "olympus", label: "Olympus" },
  { id: "ember", label: "Ember" },
  { id: "obsidian", label: "Obsidian" },
];
function loadTheme(): KronosTheme {
  try {
    const v = localStorage.getItem("kronos-theme");
    if (v === "ember" || v === "obsidian" || v === "olympus") return v;
  } catch { /* default theme */ }
  return "olympus";
}

/* Freshness (K-BUG-11/12 + Batch 2): age is the snapshot's true age
   — server-measured age at send plus time since this device
   received it — never phone-clock vs server-timestamp, and never
   receipt time alone (a cached snapshot must not read 0s LIVE).
   Per-venue age adds that snapshot age to the server's constituent
   age; stale threshold matches factor 9's gate (>30s). An active
   Batch 2 freshness gate is named here with its reasons. */
function Freshness({ d, receivedAt }: { d: State; receivedAt: number }) {
  const now = useClock();
  const ageSec = snapshotAgeSec(d, now, receivedAt);
  const level = ageSec <= 20 ? "LIVE" : ageSec <= 45 ? "AGING" : "STALE";
  const color = level === "LIVE" ? "var(--up)" : level === "AGING" ? "var(--accent)" : "var(--down)";
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap">
      <span aria-hidden className={level === "LIVE" ? "fresh-dot inline-block w-2.5 h-2.5 rounded-full" : "inline-block w-2.5 h-2.5 rounded-full"}
        style={{ background: color }} />
      <strong style={{ color }}>{level === "LIVE" ? "● LIVE" : level === "AGING" ? "◐ AGING" : "⚠ STALE"}</strong>
      <span className="text-[var(--dim)]">{Math.floor(ageSec)}s ago</span>
      {d.spots.map((s) => {
        const venueAge = s.ageSec == null ? null : s.ageSec + ageSec;
        const stale = venueAge != null && venueAge > 30;
        const c = venueAge == null ? "var(--dim)" : stale ? "var(--down)" : "var(--up)";
        return (
          <span key={s.name} className="inline-flex items-center gap-1 text-[var(--dim)]">
            <span aria-hidden className="inline-block w-2 h-2 rounded-full" style={{ background: venueAge == null ? "transparent" : c, border: `1px solid ${c}` }} />
            {s.name}{venueAge != null ? ` ${Math.floor(venueAge)}s` : " age unknown"}{stale ? " ⚠ STALE" : ""}{!s.included ? " · excluded" : ""}
            {/* F-11: venue detail as readable text, not title-only */}
            <span className="sr-only">
              {` (${s.name} ${money(s.price)}${venueAge == null ? ", age unknown" : `, ${Math.floor(venueAge)} seconds old${stale ? ", stale over 30 seconds" : ""}`}${s.included ? ", in spot median" : `, excluded from spot median${s.excludeReason ? ` (${s.excludeReason})` : ""}`})`}
            </span>
          </span>
        );
      })}
      {d.freshness.active && (
        <span style={{ color: "var(--down)" }}>
          ⚠ STALE — WAIT / NO TRADE (freshness gate): {d.freshness.reasons.join("; ")}
        </span>
      )}
      {d.brain?.staleWarning && <span style={{ color: "var(--down)" }}>{d.brain.staleWarning}</span>}
    </span>
  );
}

/* Merged-card cells / badge / status line (Batch C U-01: formerly the
   separate Cockpit panel, now part of the one decision card so the
   call and record each appear once above the folds). Batch B (F-03)
   clock isolation preserved: only these leaves consume the 1s tick.
   Values and stale/expired flip timing are unchanged. */
/* ---- Merged decision card (Batch C U-01, owner-approved 2026-12-28;
   display-only first screen, 25 UI items, 2026-12-27) ----
   Reads ONLY existing getState data already on screen. Nothing here
   feeds the brain, probability, gate, record, or history; unavailable
   values are labeled, never invented. Items: 1 one-window-one-call,
   2 ring countdown, 3 record strip (losses shown; also sticky below),
   4 Atlas plain-words chart, 5 target line + distance $, 6 locked-at-
   minute-5 stamp, 7 plain-English why, 8 flip-risk bar, 9 buyers vs
   sellers, 10 odds ¢+%, 11 live pulse/1s clock label, 12 spike W/L
   chart, 13 next-window countdown, 14 share/record card, 15 stale/WAIT,
   16 edge ¢ fees-included, 17 Quiet Zone badge, 18 history dots,
   19 pull-to-refresh hint (gesture already wired in App), 20 haptics
   (effect in App), 21 factor count, 22 top factors plain names,
   23 final-60s settlement countdown, 24 paper-only label, 25 red/gold. */
const PLAIN_FACTOR: Record<number, string> = {
  1: "Settlement-average path", 2: "Exchanges disagreeing", 3: "Which exchange moves first",
  4: "Buy vs sell orders waiting", 5: "Aggressive trading pressure", 6: "Distance to target + time left",
  7: "Thin liquidity / stop hunt", 8: "Sellers refilling / orders pulled", 9: "Feed freshness",
  10: "Calm vs choppy market", 11: "Forced liquidations", 12: "Futures vs spot gap",
  13: "Buying vs selling volume", 14: "Volatility + jump risk", 15: "Final-minute pressure",
  16: "Market price gap", 17: "Buyers vs sellers by exchange", 18: "Where volume is trading",
  19: "Price vs average price paid", 20: "Markets moving together or apart",
  21: "Futures funding / open interest", 22: "Whale + stablecoin flows", 23: "Options positioning",
  24: "News / macro flow", 25: "Time of day / weekend", 26: "Trend getting tired",
  27: "Market structure / sweeps", 28: "Round numbers / prior window", 29: "Chart patterns / miner stress",
};

/* Batch B (F-03): the merged card is memoized on per-poll data; only
   the status pill, stale alert, ring, locked stamp, and next-window
   leaves below consume the 1s tick. Derivations (top factors, spikes,
   dots, Atlas points) are useMemo-keyed on brain/ledger/chart.
   Countdown, locked stamp, stale flip (age > 45s / expiry / freshness
   gate), and settlement-countdown behavior are identical. */
function firstScreenStale(d: State, now: number, receivedAt: number) {
  const { dataAgeSec, windowExpired } = clockDerived(d, now, receivedAt);
  return {
    ageSec: dataAgeSec, expired: windowExpired,
    stale: !d.brain || !d.window || windowExpired || dataAgeSec > 45 || d.freshness.active,
  };
}
function FirstScreenStaleAlert({ d, receivedAt }: { d: State; receivedAt: number }) {
  const now = useClock();
  const { stale, expired, ageSec } = firstScreenStale(d, now, receivedAt);
  if (!stale) return null;
  /* F-08: role="alert" text is static per state; the ticking age and
     gate reasons sit in an adjacent non-live line, so screen readers
     are not re-announced every second. */
  const detail = expired || !d.brain || !d.window ? null
    : d.freshness.reasons.length ? d.freshness.reasons.join("; ")
    : `${Math.floor(ageSec)}s old`;
  return (
    <>
      <p role="alert" className="mt-2 rounded border px-3 py-2 text-center font-black tracking-wide"
        style={{ borderColor: "var(--crimson)", color: "var(--down)" }}>
        ⚠ {expired ? "WINDOW CLOSED — WAIT FOR NEXT WINDOW" : !d.brain || !d.window ? "WAIT — NO LIVE CALL (UNAVAILABLE)" : "STALE — WAIT / NO TRADE"}
      </p>
      {detail && <p className="mt-1 text-center text-xs" style={{ color: "var(--down)" }}>{detail}</p>}
    </>
  );
}
/* ---- Batch C U-04 edge ladder + U-09 settings sheet + U-12 share
   image (owner-approved preview mock, 2026-12-28). Display/client
   only: reads the same live state already on screen, recomputes the
   paper-book fee per hypothetical ask exactly as effectiveQuiet does,
   and persists display preferences on this device. Nothing here feeds
   the 29-factor brain, probabilities, Quiet cap 58.0, gates,
   recording, grading, the record, or history; ladder taps and sheet
   switches record nothing. Locked items stay locked non-settings. */
type SectionsDefault = "collapsed" | "remember" | "expanded";
type OverlayPref = { target: boolean; quiet: boolean; lens: boolean; cone: boolean };
type DisplayPref = {
  sections: SectionsDefault;
  overlays: OverlayPref;
  refreshSecs: 5 | 10 | 30;
  reduceMotion: boolean;
};
const DISPLAY_PREF_KEY = "kronos-display-pref-v1";
const DEFAULT_DISPLAY_PREF: DisplayPref = {
  sections: "remember",
  overlays: { target: true, quiet: true, lens: true, cone: true },
  refreshSecs: 10,
  reduceMotion: false,
};
function loadDisplayPref(): DisplayPref {
  try {
    const raw = localStorage.getItem(DISPLAY_PREF_KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<DisplayPref> & { overlays?: Partial<OverlayPref> };
      const o: Partial<OverlayPref> = v.overlays ?? {};
      return {
        sections: v.sections === "collapsed" || v.sections === "expanded" ? v.sections : "remember",
        overlays: {
          target: o.target !== false, quiet: o.quiet !== false,
          lens: o.lens !== false, cone: o.cone !== false,
        },
        refreshSecs: v.refreshSecs === 5 || v.refreshSecs === 30 ? v.refreshSecs : 10,
        reduceMotion: v.reduceMotion === true,
      };
    }
  } catch { /* storage unavailable — defaults apply */ }
  return DEFAULT_DISPLAY_PREF;
}
function saveDisplayPref(p: DisplayPref) {
  try { localStorage.setItem(DISPLAY_PREF_KEY, JSON.stringify(p)); } catch { /* session-only prefs */ }
}

/* Exact paper-book edge at a hypothetical ask: fee(C) =
   ceil(0.07*C*ask*(1-ask) to the cent), max integer C with
   C*ask+fee <= $5, edge = prob/100 - ask - fee/C. Identical to
   effectiveQuiet's live calculation (K-BUG-30 mirror), so the
   market-ask rung always matches the EDGE NET tile. */
const paperEdgeAt = (probDir: number, ask: number): number | null => {
  if (!(ask > 0 && ask < 1) || !Number.isFinite(probDir)) return null;
  const feeFor = (n: number) => Math.ceil(0.07 * n * ask * (1 - ask) * 100) / 100;
  let contracts = Math.floor(5 / ask);
  while (contracts > 0 && contracts * ask + feeFor(contracts) > 5) contracts--;
  return contracts > 0 ? probDir / 100 - ask - feeFor(contracts) / contracts : null;
};
/* Ask at which the fee-adjusted edge equals targetPts (edge falls as
   ask rises, fee steps included — binary search on the exact edge). */
const askForEdge = (probDir: number, targetPts: number): number => {
  let lo = 0.01, hi = 0.99;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const e = paperEdgeAt(probDir, mid);
    if (e == null) break;
    if (e * 100 > targetPts) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
};
function ladderGate(d: State, eff: EffectiveQuiet | null): string | null {
  const locked = d.recorded ? " The LOCKED minute-5 call stands as recorded." : "";
  if (d.missed) return `Missed window — no call was recorded; the ladder is price honesty only.`;
  if (d.freshness.active) return `Freshness gate forces NO TRADE at every rung — the ladder is price honesty only.${locked}`;
  if (eff?.active) return `Quiet Zone forces NO TRADE at every rung — the ladder is price honesty only.${locked}`;
  if (d.brain && !d.brain.quality.ok && !d.recorded)
    return "Degraded data — recording blocked below the data-quality floor; NO TRADE at every rung.";
  return null;
}
const ladderVerdict = (probDir: number, ask: number, gate: string | null): string => {
  if (gate) return "NO TRADE (gate)";
  const edge = paperEdgeAt(probDir, ask);
  if (edge == null) return "NO TRADE (no live ask)";
  if (probDir < 55) return "NO TRADE (lean under 55.0)";
  if (ask < 0.05 || ask > 0.92) return "NO TRADE (ask outside 5¢–92¢ band)";
  return Math.round(edge * 10000) / 10000 >= 0.04 ? "$5 PAPER TRADE" : "NO TRADE";
};
const edgeZone = (rawPts: number): { label: string; color: string } => {
  const edgePts = Math.round(rawPts * 100) / 100;
  return edgePts >= 8 ? { label: "STRONG", color: "var(--up)" }
    : edgePts >= 4 ? { label: "TRADE LINE ✓", color: "var(--up)" }
    : edgePts >= 0 ? { label: "WATCH", color: "var(--accent)" }
    : { label: "NO EDGE", color: "var(--down)" };
};
const signedPts = (pts: number) => `${pts >= 0 ? "+" : ""}${pts.toFixed(2)}pts`;

function EdgeLadder({ d, eff, effDecision }: {
  d: State; eff: EffectiveQuiet | null; effDecision: EffectiveQuiet["decision"];
}) {
  const [hypoAsk, setHypoAsk] = useState<number | null>(null);
  const brain = d.brain;
  const probDir = brain ? (eff?.probDir ?? brain.probDir) : null;
  const ask = effDecision?.askDir ?? null;
  const basis = effDecision?.edgeBasis ?? (eff?.active ? "capped" : "uncapped");
  const shell = (children: React.ReactNode) => (
    <div id="kronos-edge-ladder" className="mt-3 rounded-lg border border-[var(--border)] p-3"
      style={{ background: "rgba(0,0,0,.22)", scrollMarginTop: 16 }}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="panel-title" style={{ letterSpacing: "0.18em" }}>⧗ EDGE LADDER</p>
        <span className="text-[0.625rem] tracking-[0.12em] text-[var(--dim)]">
          EDGE AFTER FEES · {basis.toUpperCase()} BASIS
        </span>
      </div>
      {children}
    </div>
  );
  if (!brain || probDir == null || ask == null || !(ask > 0 && ask < 1)) {
    return shell(
      <p className="text-sm text-[var(--dim)] mt-2">
        Edge ladder unavailable — no live brain read or no live ask this refresh. Labeled, never invented.
      </p>,
    );
  }
  const gate = ladderGate(d, eff);
  const marketEdge = paperEdgeAt(probDir, ask);
  type Rung = { ask: number; edgePts: number; current: boolean };
  const rungs: Rung[] = [8, 4, 2, 0, -4].map((target) => {
    const rungAsk = askForEdge(probDir, target);
    const edge = paperEdgeAt(probDir, rungAsk);
    return { ask: rungAsk, edgePts: edge != null ? edge * 100 : target, current: false };
  });
  let merged = false;
  for (const r of rungs) {
    if (Math.abs(r.ask - ask) < 0.0005) { r.current = true; r.ask = ask; r.edgePts = (marketEdge ?? 0) * 100; merged = true; }
  }
  if (!merged) rungs.push({ ask, edgePts: (marketEdge ?? 0) * 100, current: true });
  rungs.sort((a, b) => b.ask - a.ask);
  const tradeAsk = askForEdge(probDir, 4);
  const breakAsk = askForEdge(probDir, 0);
  const hypo = hypoAsk != null && Math.abs(hypoAsk - ask) >= 0.0005 ? hypoAsk : null;
  const readAsk = hypo ?? ask;
  const readEdge = paperEdgeAt(probDir, readAsk);
  return shell(
    <>
      <p className="text-sm text-[var(--dim)] mt-1.5 leading-snug">
        What the {brain.direction} ask would have to be for each verdict. Trade line{" "}
        <strong className="text-[var(--accent)]">≤{(tradeAsk * 100).toFixed(1)}¢</strong> (edge ≥ +4.0) ·
        break-even <strong className="text-[var(--text)]">≤{(breakAsk * 100).toFixed(1)}¢</strong>.
        Cheaper ask = more edge; fees are recomputed per rung on the {basis} {probDir.toFixed(1)} basis
        (max contracts with stake + fee ≤ $5).
      </p>
      <div>
        {rungs.map((r) => {
          const zone = edgeZone(r.edgePts);
          const isHypo = hypo != null && Math.abs(hypo - r.ask) < 0.0005 && !r.current;
          const width = Math.max(4, Math.min(100, ((r.edgePts + 8) / 20) * 100));
          return (
            <button key={`${r.ask.toFixed(4)}-${r.current ? "now" : "rung"}`} type="button"
              aria-pressed={r.current || isHypo}
              aria-label={`Ask ${(r.ask * 100).toFixed(1)} cents, edge ${signedPts(r.edgePts)}, ${zone.label}${r.current ? ", current market ask" : ", tap for hypothetical"}`}
              onClick={() => setHypoAsk(r.current ? null : r.ask)}
              className="grid grid-cols-[88px_1fr_100px] sm:grid-cols-[96px_1fr_118px] gap-2 items-center w-full text-left rounded-lg border px-2.5 py-2 mt-1.5 min-h-[52px] text-sm bg-[var(--surface)]"
              style={r.current
                ? { borderColor: "var(--accent)", background: "rgba(212,169,78,.12)", boxShadow: "inset 0 0 0 1px var(--accent)" }
                : isHypo
                  ? { borderColor: "var(--down)", background: "rgba(193,39,45,.14)" }
                  : { borderColor: "var(--border)" }}>
              <span className="font-bold whitespace-nowrap">
                {r.current ? "" : "≤"}{(r.ask * 100).toFixed(1)}¢
                {(r.current || isHypo) && (
                  <span className="block text-[0.5rem] tracking-wide whitespace-nowrap"
                    style={{ color: r.current ? "var(--accent)" : "var(--down)" }}>
                    {r.current ? "MARKET ASK NOW" : "HYPOTHETICAL"}
                  </span>
                )}
              </span>
              <span aria-hidden className="block h-2.5 rounded border border-[var(--border)] overflow-hidden bg-[var(--bg)]">
                <span className="block h-full" style={{ width: `${width}%`, background: zone.color }} />
              </span>
              <span className="font-bold text-[0.6875rem] tracking-wide text-right leading-snug" style={{ color: zone.color }}>
                {signedPts(r.edgePts)}<br />{zone.label}
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-sm mt-2.5 leading-snug" role="status">
        {hypo != null ? (
          <>
            Hypothetical only: at ask {(readAsk * 100).toFixed(1)}¢ the edge would be{" "}
            <strong>{readEdge != null ? signedPts(readEdge * 100) : "unavailable"}</strong> →{" "}
            <strong>{ladderVerdict(probDir, readAsk, gate)}</strong>. Tapping rungs records nothing.{" "}
            <button type="button" onClick={() => setHypoAsk(null)}
              className="px-3 py-1.5 min-h-11 rounded-full border border-[var(--border)] bg-[var(--surface)] text-xs font-bold text-[var(--dim)]">
              Back to market ask
            </button>
          </>
        ) : (
          <>
            At the market ask <strong>{(ask * 100).toFixed(1)}¢</strong>: edge{" "}
            <strong>{marketEdge != null ? signedPts(marketEdge * 100) : "unavailable"}</strong> →{" "}
            <strong>{ladderVerdict(probDir, ask, gate)}</strong>. Tap a rung to ask “what if the price moved?”
          </>
        )}
      </p>
      {gate && (
        <p className="text-sm mt-1.5 font-bold" style={{ color: "var(--down)" }}>⚠ {gate}</p>
      )}
      {!gate && !d.recorded && !d.missed && (
        <p className="text-sm mt-1.5 text-[var(--dim)]">
          Preview only: nothing records until minute 5, whatever the rung.
        </p>
      )}
      {brain.quiet.active && !eff?.active && (
        <p className="text-sm mt-1.5" style={{ color: "var(--down)" }}>
          Brain zone QUIET/WAIT: the recorded minute-5 call is capped at {brain.quiet.cap.toFixed(1)} with
          NO TRADE forced — this ladder follows your-zone live read ({basis} basis).
        </p>
      )}
    </>,
  );
}

/* Bottom sheet shell shared by settings + share image: backdrop tap,
   Escape, focus trap, focus restored to the opener, body scroll
   locked while open. */
function SheetShell({ open, onClose, labelledBy, children }: {
  open: boolean; onClose: () => void; labelledBy: string; children: React.ReactNode;
}) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const focusables = () => Array.from(
      sheetRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled])") ?? []);
    focusables()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { closeRef.current(); return; }
      if (e.key !== "Tab") return;
      const els = focusables();
      if (!els.length) return;
      const first = els[0], last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center"
      role="dialog" aria-modal="true" aria-labelledby={labelledBy}>
      <div aria-hidden="true" className="absolute inset-0" style={{ background: "rgba(4,1,2,.72)" }} onClick={onClose} />
      <div ref={sheetRef}
        className="relative w-full max-w-[640px] max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border border-[var(--accent)] px-4 pt-2.5 pb-safe"
        style={{ background: "linear-gradient(180deg, var(--surface2), var(--surface))", boxShadow: "0 -12px 44px rgba(0,0,0,.65)" }}>
        <div aria-hidden className="w-[52px] h-[5px] rounded bg-[var(--border)] mx-auto mt-1 mb-2.5" />
        {children}
        <div className="pb-4" aria-hidden />
      </div>
    </div>
  );
}
function SheetHead({ id, title, onClose, closeLabel }: {
  id: string; title: string; onClose: () => void; closeLabel: string;
}) {
  return (
    <div className="flex items-center justify-between gap-2.5">
      <h2 id={id} className="font-engraved font-bold tracking-[0.22em] text-[var(--accent)] text-sm">{title}</h2>
      <button type="button" aria-label={closeLabel} onClick={onClose}
        className="w-12 h-12 shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] font-bold">✕</button>
    </div>
  );
}
function PrefSwitch({ checked, onToggle, label }: {
  checked: boolean; onToggle: () => void; label: string;
}) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={onToggle}
      className="relative w-16 h-12 shrink-0 rounded-full border bg-[var(--surface)]"
      style={{ borderColor: checked ? "var(--accent)" : "var(--border)" }}>
      <span aria-hidden className="absolute top-1/2 -translate-y-1/2 w-[22px] h-[22px] rounded-full"
        style={{
          left: checked ? 34 : 6,
          background: checked ? "var(--accent)" : "var(--dim)",
          transition: "left .18s ease, background .18s ease",
        }} />
    </button>
  );
}
function PrefSeg<T extends string>({ label, value, options, onPick }: {
  label: string; value: T; options: { id: T; label: string }[]; onPick: (id: T) => void;
}) {
  return (
    <div className="flex border border-[var(--border)] rounded-full overflow-hidden bg-[var(--surface)]"
      role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onPick(o.id)}
          className="flex-1 min-h-12 px-1.5 py-2.5 text-sm font-bold"
          style={value === o.id ? SELECTED_BTN : { color: "var(--dim)", background: "transparent" }}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
const SET_ROW = "flex items-center justify-between gap-3 py-3 border-b border-[var(--border)]";
const SET_BLOCK = "py-3 border-b border-[var(--border)]";

function SettingsSheet({ open, onClose, quietPref, setQuietPref, display, updateDisplay,
  onSections, theme, setTheme, a11y, setA11y, onNotes, onReset }: {
  open: boolean; onClose: () => void;
  quietPref: QuietPref; setQuietPref: (p: QuietPref) => void;
  display: DisplayPref; updateDisplay: (p: DisplayPref) => void;
  onSections: (mode: SectionsDefault) => void;
  theme: KronosTheme; setTheme: (t: KronosTheme) => void;
  a11y: A11yPref; setA11y: (p: A11yPref) => void;
  onNotes: () => void; onReset: () => void;
}) {
  const [msg, setMsg] = useState("");
  useEffect(() => { if (open) setMsg(""); }, [open ]);
  const overlayChip = (key: keyof OverlayPref, label: string) => (
    <button key={key} type="button" aria-pressed={display.overlays[key]}
      aria-label={`Chart overlay default: ${label}`}
      onClick={() => updateDisplay({ ...display, overlays: { ...display.overlays, [key]: !display.overlays[key] } })}
      className="px-3.5 py-2 min-h-12 rounded-full border text-sm font-bold"
      style={display.overlays[key] ? SELECTED_BTN
        : { borderColor: "var(--border)", color: "var(--dim)", background: "var(--surface)" }}>
      {label}
    </button>
  );
  return (
    <SheetShell open={open} onClose={onClose} labelledBy="kronos-settings-heading">
      <SheetHead id="kronos-settings-heading" title="⚙ SETTINGS" onClose={onClose} closeLabel="Close settings" />
      <p className="text-sm text-[var(--dim)] mt-1.5 leading-snug">
        Display preferences only, remembered on this device. Nothing here can move the brain,
        the Quiet cap, the lock, or the record.
      </p>

      <div className={SET_ROW}>
        <div>
          <div className="font-bold">Quiet Zone</div>
          <div className="text-xs text-[var(--dim)] leading-snug mt-0.5">
            Your distance zone. Inside it: confidence capped at 58.0, NO TRADE forced.
          </div>
        </div>
        <PrefSwitch checked={quietPref.on} label="Quiet Zone (settings)"
          onToggle={() => setQuietPref({ ...quietPref, on: !quietPref.on })} />
      </div>
      <div className={SET_BLOCK}>
        <label className="block text-sm text-[var(--dim)]" htmlFor="kronos-settings-quiet-range">
          Quiet zone distance: <strong className="text-[var(--accent)]">${quietPref.usd}</strong>{" "}
          <span className="text-xs">(Kronos pick: $40)</span>
        </label>
        <input id="kronos-settings-quiet-range" type="range" min={1} max={100} step={1} value={quietPref.usd}
          aria-label="Settings quiet zone distance in dollars"
          aria-valuetext={`$${quietPref.usd} from target`}
          className="kronos-range w-full"
          onChange={(e) => setQuietPref({ ...quietPref, usd: Number(e.target.value) })} />
      </div>

      <div className={SET_BLOCK}>
        <div className="font-bold">Sections open by default</div>
        <div className="text-xs text-[var(--dim)] leading-snug mt-0.5 mb-2">
          How the collapsible sections start each visit.
        </div>
        <PrefSeg label="Sections open by default" value={display.sections}
          options={[
            { id: "collapsed", label: "Collapsed" },
            { id: "remember", label: "Remember mine" },
            { id: "expanded", label: "Expand all" },
          ]}
          onPick={(mode) => {
            onSections(mode);
            setMsg(mode === "remember"
              ? "Remember mine: each section reopens the way you left it on this device."
              : `Sections set to ${mode === "expanded" ? "expand all" : "collapsed"} — applied behind this sheet.`);
          }} />
      </div>

      <div className={SET_BLOCK}>
        <div className="font-bold">Chart overlays</div>
        <div className="text-xs text-[var(--dim)] leading-snug mt-0.5 mb-2">
          Defaults for the Atlas chart. Lens + Weather are shadow, weight 0.
        </div>
        <div className="flex gap-1.5 flex-wrap" role="group" aria-label="Chart overlay defaults">
          {overlayChip("target", "Target")}
          {overlayChip("quiet", "Quiet band")}
          {overlayChip("lens", "Lens avg")}
          {overlayChip("cone", "Weather cone")}
        </div>
      </div>

      <div className={SET_BLOCK}>
        <div className="font-bold">Display refresh</div>
        <div className="text-xs text-[var(--dim)] leading-snug mt-0.5 mb-2">
          How often the screen repaints. Recording and grading never depend on this.
        </div>
        <PrefSeg label="Display refresh" value={String(display.refreshSecs)}
          options={[
            { id: "5", label: "5s" },
            { id: "10", label: "10s" },
            { id: "30", label: "30s" },
          ]}
          onPick={(v) => {
            const secs = (v === "5" ? 5 : v === "30" ? 30 : 10) as DisplayPref["refreshSecs"];
            updateDisplay({ ...display, refreshSecs: secs });
            setMsg(`Display refresh ${secs}s. Recording never depends on it.`);
          }} />
      </div>

      <div className={SET_BLOCK}>
        <div className="font-bold">Theme</div>
        <div className="text-xs text-[var(--dim)] leading-snug mt-0.5 mb-2">Red/gold god-Kronos, three ways.</div>
        <PrefSeg label="Theme" value={theme}
          options={THEMES.map((t) => ({ id: t.id, label: t.label }))}
          onPick={(t) => setTheme(t)} />
      </div>

      <div className={SET_ROW}>
        <div>
          <div className="font-bold">High contrast</div>
          <div className="text-xs text-[var(--dim)] leading-snug mt-0.5">Brighter text and borders on near-black.</div>
        </div>
        <PrefSwitch checked={a11y.contrast} label="High contrast (settings)"
          onToggle={() => setA11y({ ...a11y, contrast: !a11y.contrast })} />
      </div>
      <div className={SET_ROW}>
        <div>
          <div className="font-bold">Reduce motion</div>
          <div className="text-xs text-[var(--dim)] leading-snug mt-0.5">Stops the freshness pulse and sheet transitions.</div>
        </div>
        <PrefSwitch checked={display.reduceMotion} label="Reduce motion"
          onToggle={() => updateDisplay({ ...display, reduceMotion: !display.reduceMotion })} />
      </div>
      <div className={SET_ROW}>
        <div>
          <div className="font-bold">Larger text</div>
          <div className="text-xs text-[var(--dim)] leading-snug mt-0.5">Bumps the whole screen up one step.</div>
        </div>
        <PrefSwitch checked={a11y.largeText} label="Larger text (settings)"
          onToggle={() => setA11y({ ...a11y, largeText: !a11y.largeText })} />
      </div>

      <div className="mt-3.5 rounded-lg border border-dashed border-[var(--crimson)] px-3 py-2.5 text-sm leading-relaxed"
        style={{ background: "rgba(193,39,45,.08)" }}>
        <strong style={{ color: "var(--down)" }}>Not settings — locked:</strong> 29-factor brain ·
        Quiet Zone cap 58.0 · minute-5 lock · $5 paper book · official-settlement grading ·
        the recorded history. No switch here, or anywhere, rewrites them.
      </div>

      <div className="flex gap-2 flex-wrap mt-3.5">
        <button type="button" onClick={onNotes}
          className="flex-1 min-w-[150px] px-4 py-2.5 min-h-12 rounded-lg border border-[var(--border)] text-sm font-bold">
          Notes · feeds, grading, gates
        </button>
        <button type="button"
          onClick={() => { onReset(); setMsg("Display prefs reset to Kronos defaults."); }}
          className="flex-1 min-w-[150px] px-4 py-2.5 min-h-12 rounded-lg border border-[var(--border)] text-sm font-bold">
          Reset display prefs
        </button>
        <button type="button" onClick={onClose}
          className="flex-1 min-w-[150px] px-4 py-2.5 min-h-12 rounded-lg border text-sm font-bold" style={SELECTED_BTN}>
          Done
        </button>
      </div>
      {msg && <p className="text-sm text-[var(--dim)] mt-2.5" role="status">{msg}</p>}
    </SheetShell>
  );
}

/* Share verdict/lock wording mirrors the merged card badge exactly:
   stale/missed/degraded gates first, then the paper verdict. */
function shareVerdict(d: State, effDecision: EffectiveQuiet["decision"]): { badge: string; trade: boolean; lock: string } {
  const brain = d.brain;
  const lock = d.recorded ? "LOCKED at minute 5"
    : d.missed ? "MISSED — no call recorded"
    : "Preview — locks at minute 5";
  if (!brain) return { badge: "⚠ WAIT — NO LIVE CALL", trade: false, lock };
  if (d.missed) return { badge: "⚠ MISSED — NO CALL RECORDED", trade: false, lock };
  if (d.freshness.active && !d.recorded) return { badge: "⚠ STALE — WAIT / NO TRADE", trade: false, lock };
  if (!brain.quality.ok && !d.recorded) return { badge: "⚠ DEGRADED DATA — NO RECORDING", trade: false, lock };
  return effDecision?.trade
    ? { badge: "✓ $5 PAPER TRADE", trade: true, lock }
    : { badge: "✕ NO TRADE", trade: false, lock };
}
function shareText(d: State, eff: EffectiveQuiet | null, effDecision: EffectiveQuiet["decision"]): string {
  const brain = d.brain;
  const win = d.window;
  const probDir = brain ? (eff?.probDir ?? brain.probDir) : null;
  const flipRisk = brain ? (eff?.flipRisk ?? brain.flipRisk) : null;
  const { badge, lock } = shareVerdict(d, effDecision);
  return [
    "⧗ KRONOS — one window, one call (paper only)",
    win ? `${etTime(win.openTime)}–${etTime(win.closeTime)} ET · target ${money(win.floorStrike)} · ${lock}` : "Window unavailable",
    brain && probDir != null
      ? `Call: ${brain.direction} ${probDir.toFixed(1)}% · flip risk ${flipRisk?.toFixed(1)}% · ask ${cents(effDecision?.askDir)} · edge ${effDecision?.edge != null ? signedPts(effDecision.edge * 100) : "unavailable"}`
      : "Call unavailable — labeled, never invented",
    `Verdict: ${badge}`,
    `Record: ${d.record.allEpochs.right}W–${d.record.allEpochs.wrong}L (${d.record.allEpochs.wrong} losses) since creation · $5 book ${d.record.allEpochs.pnl >= 0 ? "+" : "−"}$${Math.abs(d.record.allEpochs.pnl).toFixed(2)}`,
    "Paper only — no orders, no promised profits. A ~50% lean is a coin flip.",
  ].join("\n");
}
function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function drawShareCard(cv: HTMLCanvasElement, d: State, eff: EffectiveQuiet | null,
  effDecision: EffectiveQuiet["decision"], dist: number | null) {
  const ctx = cv.getContext("2d");
  if (!ctx) return;
  const brain = d.brain;
  const win = d.window;
  const probDir = brain ? (eff?.probDir ?? brain.probDir) : null;
  const probUp = brain ? (eff?.probUp ?? brain.probUp) : null;
  const flipRisk = brain ? (eff?.flipRisk ?? brain.flipRisk) : null;
  const { badge, trade, lock } = shareVerdict(d, effDecision);
  const root = document.querySelector(".kronos-themed");
  const cs = root ? getComputedStyle(root) : null;
  const v = (name: string, fallback: string) => {
    const raw = cs?.getPropertyValue(name).trim();
    return raw ? raw : fallback;
  };
  const gold = v("--accent", "#d4a94e"), up = v("--up", "#e0b45a"), down = v("--down", "#ff6a5c"),
    crimson = v("--crimson", "#c1272d"), text = v("--text", "#f0e2c8"), dim = v("--dim", "#c4a888"),
    border = v("--border", "#4a2320"), surface = v("--surface", "#180a0c"),
    surface2 = v("--surface2", "#221013"), bg = v("--bg", "#0a0405");
  const dirCol = brain?.direction === "UP" ? up : down;
  const W = 1080, H = 1350, cx = W / 2;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, surface2); g.addColorStop(0.45, surface); g.addColorStop(1, bg);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const rg = ctx.createRadialGradient(cx, -120, 60, cx, -120, 780);
  rg.addColorStop(0, "rgba(193,39,45,.5)"); rg.addColorStop(1, "rgba(193,39,45,0)");
  ctx.fillStyle = rg; ctx.fillRect(0, 0, W, 700);
  ctx.strokeStyle = gold; ctx.lineWidth = 4; ctx.strokeRect(34, 34, W - 68, H - 68);
  ctx.strokeStyle = crimson; ctx.lineWidth = 1.5; ctx.strokeRect(50, 50, W - 100, H - 100);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const fit = (label: string, weight: number, size: number, family: string, maxWidth: number) => {
    let s = size;
    ctx.font = `${weight} ${s}px ${family}`;
    while (s > 18 && ctx.measureText(label).width > maxWidth) {
      s -= 2;
      ctx.font = `${weight} ${s}px ${family}`;
    }
  };
  const mono = "'IBM Plex Mono', monospace", engraved = "Cinzel, Georgia, serif";
  /* paper-only pill */
  const pill = "PAPER ONLY — NO ORDERS";
  fit(pill, 700, 30, mono, W - 240);
  const pw = ctx.measureText(pill).width + 64;
  roundRectPath(ctx, cx - pw / 2, 84, pw, 56, 28);
  ctx.fillStyle = "rgba(212,169,78,.12)"; ctx.fill();
  ctx.strokeStyle = gold; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = gold; ctx.fillText(pill, cx, 113);
  /* name */
  ctx.font = `900 96px ${engraved}`;
  ctx.shadowColor = "rgba(212,169,78,.65)"; ctx.shadowBlur = 34;
  ctx.fillStyle = gold; ctx.fillText("KRONOS", cx, 228);
  ctx.shadowBlur = 0;
  ctx.font = `400 27px ${mono}`; ctx.fillStyle = dim;
  ctx.fillText("GOD OF TIME · BTC 15-MINUTE · 29-FACTOR BRAIN", cx, 292);
  const windowLine = win
    ? `${etTime(win.openTime)}–${etTime(win.closeTime)} ET · ${lock}`
    : `Window unavailable · ${lock}`;
  fit(windowLine, 400, 30, mono, W - 180);
  ctx.fillStyle = text; ctx.fillText(windowLine, cx, 338);
  const targetLine = win
    ? `Target ${money(win.floorStrike)} · BTC ${money(d.spot)}`
    : "Target unavailable — never invented";
  fit(targetLine, 400, 28, mono, W - 180);
  ctx.fillStyle = dim; ctx.fillText(targetLine, cx, 376);
  const lg = ctx.createLinearGradient(140, 0, W - 140, 0);
  lg.addColorStop(0, "rgba(212,169,78,0)"); lg.addColorStop(0.5, gold); lg.addColorStop(1, "rgba(212,169,78,0)");
  ctx.fillStyle = lg; ctx.fillRect(140, 404, W - 280, 2);
  /* call */
  if (brain && probDir != null && probUp != null) {
    ctx.font = `900 158px ${engraved}`;
    ctx.shadowColor = brain.direction === "UP" ? "rgba(212,169,78,.7)" : "rgba(193,39,45,.8)";
    ctx.shadowBlur = 40; ctx.fillStyle = dirCol;
    ctx.fillText(`${brain.direction === "UP" ? "▲" : "▼"} ${brain.direction}`, cx, 500);
    ctx.shadowBlur = 0;
    ctx.font = `700 118px ${mono}`; ctx.fillStyle = text;
    ctx.fillText(`${probDir.toFixed(1)}%`, cx, 624);
    ctx.font = `400 32px ${mono}`; ctx.fillStyle = dim;
    ctx.fillText(`UP ${probUp.toFixed(1)}% · DOWN ${(100 - probUp).toFixed(1)}%`, cx, 692);
  } else {
    ctx.font = `900 120px ${engraved}`; ctx.fillStyle = down;
    ctx.fillText("WAIT", cx, 500);
    ctx.font = `700 44px ${mono}`; ctx.fillStyle = text;
    ctx.fillText("call unavailable", cx, 624);
    ctx.font = `400 32px ${mono}`; ctx.fillStyle = dim;
    ctx.fillText("labeled, never invented", cx, 692);
  }
  /* verdict badge */
  fit(badge, 700, 38, mono, W - 260);
  const bw = ctx.measureText(badge).width + 72;
  roundRectPath(ctx, cx - bw / 2, 730, bw, 68, 12);
  ctx.fillStyle = surface; ctx.fill();
  ctx.strokeStyle = trade ? gold : crimson; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.fillStyle = trade ? up : down;
  ctx.fillText(badge, cx, 765);
  /* stat boxes */
  const stats: [string, string, string][] = [
    ["FLIP RISK", flipRisk != null ? `${flipRisk.toFixed(1)}%` : "—",
      flipRisk != null && flipRisk >= 35 ? down : gold],
    [`ASK ${brain?.direction ?? ""}`.trim(), cents(effDecision?.askDir), text],
    ["EDGE NET", effDecision?.edge != null ? signedPts(effDecision.edge * 100) : "—",
      effDecision?.edge != null && effDecision.edge >= 0.04 ? up : down],
    ["SPOT VS TARGET", dist == null ? "—" : `${dist >= 0 ? "+" : "−"}$${Math.abs(dist).toFixed(2)}`,
      dist == null ? dim : dist >= 0 ? up : down],
  ];
  stats.forEach((st, i) => {
    const x = 110 + (i % 2) * 450, y = 836 + Math.floor(i / 2) * 128;
    roundRectPath(ctx, x, y, 410, 108, 12);
    ctx.fillStyle = surface; ctx.fill();
    ctx.strokeStyle = border; ctx.lineWidth = 2; ctx.stroke();
    ctx.font = `400 24px ${mono}`; ctx.fillStyle = dim;
    ctx.fillText(st[0], x + 205, y + 32);
    fit(st[1], 700, 46, mono, 380);
    ctx.fillStyle = st[2];
    ctx.fillText(st[1], x + 205, y + 74);
  });
  /* buyers / sellers */
  if (brain?.buyersPct != null && brain.sellersPct != null) {
    ctx.font = `700 27px ${mono}`;
    ctx.textAlign = "left"; ctx.fillStyle = up;
    ctx.fillText(`BUYERS ${brain.buyersPct.toFixed(1)}%`, 110, 1118);
    ctx.textAlign = "right"; ctx.fillStyle = down;
    ctx.fillText(`SELLERS ${brain.sellersPct.toFixed(1)}%`, W - 110, 1118);
    ctx.textAlign = "center";
    roundRectPath(ctx, 110, 1140, W - 220, 22, 11); ctx.fillStyle = crimson; ctx.fill();
    ctx.save();
    roundRectPath(ctx, 110, 1140, W - 220, 22, 11); ctx.clip();
    ctx.fillStyle = gold; ctx.fillRect(110, 1140, ((W - 220) * clampPct(brain.buyersPct)) / 100, 22);
    ctx.restore();
  } else {
    ctx.font = `400 27px ${mono}`; ctx.fillStyle = dim;
    ctx.fillText("BUYERS / SELLERS UNAVAILABLE", cx, 1130);
  }
  /* record — losses always shown */
  ctx.font = `400 27px ${mono}`; ctx.fillStyle = dim;
  ctx.fillText("RECORD", cx, 1200);
  const recordLine = `${d.record.allEpochs.right}W–${d.record.allEpochs.wrong}L (${d.record.allEpochs.wrong} losses) since creation · $5 ${d.record.allEpochs.pnl >= 0 ? "+" : "−"}$${Math.abs(d.record.allEpochs.pnl).toFixed(2)}${d.record.allEpochs.pending > 0 ? ` · ${d.record.allEpochs.pending} pending` : ""}`;
  fit(recordLine, 700, 44, mono, W - 160);
  ctx.fillStyle = text;
  ctx.fillText(recordLine, cx, 1246);
  ctx.font = `400 26px ${mono}`; ctx.fillStyle = dim;
  ctx.fillText("Paper only — no orders, no promised profits.", cx, 1290);
}
function ShareSheet({ open, onClose, d, eff, effDecision, dist }: {
  open: boolean; onClose: () => void; d: State;
  eff: EffectiveQuiet | null; effDecision: EffectiveQuiet["decision"]; dist: number | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => { if (open) setMsg(""); }, [open ]);
  useEffect(() => {
    if (!open) return;
    const draw = () => { if (canvasRef.current) drawShareCard(canvasRef.current, d, eff, effDecision, dist); };
    draw();
    if (document.fonts?.ready) void document.fonts.ready.then(draw);
  }, [open, d, eff, effDecision, dist]);
  const download = () => {
    const cv = canvasRef.current;
    if (!cv) { setMsg("Download unavailable here — use Copy text instead."); return; }
    drawShareCard(cv, d, eff, effDecision, dist);
    const fail = () => setMsg("Download unavailable here — use Copy text instead.");
    if (!cv.toBlob) { fail(); return; }
    cv.toBlob((blob) => {
      if (!blob) { fail(); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `kronos-${(d.window?.ticker ?? "share").replace(/[^A-Za-z0-9_-]/g, "-")}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setMsg("PNG downloading — check your downloads.");
    }, "image/png");
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareText(d, eff, effDecision));
      setMsg("Share text copied — losses and paper-only label included.");
    } catch {
      setMsg("Copy unavailable on this device — nothing was sent.");
    }
  };
  const brain = d.brain;
  return (
    <SheetShell open={open} onClose={onClose} labelledBy="kronos-share-heading">
      <SheetHead id="kronos-share-heading" title="⧗ SHARE IMAGE" onClose={onClose} closeLabel="Close share image" />
      <p className="text-sm text-[var(--dim)] mt-1.5 leading-snug">
        A real PNG rendered from the live state on screen — record with losses, paper-only label,
        no promised profits.
      </p>
      <canvas ref={canvasRef} width={1080} height={1350}
        className="w-full h-auto block rounded-[10px] border border-[var(--border)] mt-3 bg-[var(--bg)]"
        role="img"
        aria-label={brain
          ? `Kronos share card: ${brain.direction} ${(eff?.probDir ?? brain.probDir).toFixed(1)} percent, ${shareVerdict(d, effDecision).badge}, record ${d.record.allEpochs.right} right, ${d.record.allEpochs.wrong} wrong (${d.record.allEpochs.wrong} losses) since creation, $5 book ${d.record.allEpochs.pnl >= 0 ? "+" : "−"}$${Math.abs(d.record.allEpochs.pnl).toFixed(2)}. Paper only.`
          : `Kronos share card: call unavailable, record ${d.record.allEpochs.right} right, ${d.record.allEpochs.wrong} wrong (${d.record.allEpochs.wrong} losses) since creation. Paper only.`} />
      <div className="flex gap-2 flex-wrap mt-3.5">
        <button type="button" onClick={download}
          className="flex-1 min-w-[150px] px-4 py-2.5 min-h-12 rounded-lg border text-sm font-bold" style={SELECTED_BTN}>
          Download PNG
        </button>
        <button type="button" onClick={() => { void copy(); }}
          className="flex-1 min-w-[150px] px-4 py-2.5 min-h-12 rounded-lg border border-[var(--border)] text-sm font-bold">
          Copy text instead
        </button>
      </div>
      {msg && <p className="text-sm text-[var(--dim)] mt-2.5" role="status">{msg}</p>}
    </SheetShell>
  );
}


/* Fixes 1-6 fix 2 (2026-12-28): WAIT reason in plain language on
   the first screen + what the M9/M10 weight-0 shadows would call.
   Display only: brain, Quiet cap 58.0, decision, and record are
   untouched; shadows never move the live call. */

/* Mock-exact leaves: logo mark, snapshot age, countdown (1s tick).
   Logo = owner-supplied K clock image (2026-12-28), cropped from
   the blue screenshot background into assets/kronos-logo.png; the
   same image is the pull-to-refresh indicator below. */
function MockLogo() {
  return <img className="mock-logo" src={kronosLogo} alt="" aria-hidden width={38} height={38} />;
}
function MockFreshAge({ d, receivedAt }: { d: State; receivedAt: number }) {
  const now = useClock();
  const age = Math.floor(snapshotAgeSec(d, now, receivedAt));
  return <span className="mock-mono">{age < 60 ? `${age}s` : `${Math.floor(age / 60)}m ${String(age % 60).padStart(2, "0")}s`}</span>;
}
/* Countdown ring (restored 2026-12-28 at owner request; dropped in
   the simplify-mock redesign): gold arc = fraction of the 15-minute
   window remaining, draining clockwise from the top on the same 1s
   tick and server-now math as before; small tick at the minute-5
   lock point (1/3 around); arc turns crimson in the final 60s
   settlement minute. Display only — same secsLeft/labels as the
   plain countdown it replaces. */
function MockCountdown({ d, receivedAt }: { d: State; receivedAt: number }) {
  const now = useClock();
  const { secsLeft, windowExpired, progress } = clockDerived(d, now, receivedAt);
  const label = windowExpired ? "Closed" : secsLeft <= 60 ? "Settlement" : "To close";
  const time = windowExpired ? "00:00" : `${String(Math.floor(secsLeft / 60)).padStart(2, "0")}:${String(secsLeft % 60).padStart(2, "0")}`;
  const r = 40;
  const circ = 2 * Math.PI * r;
  const remaining = windowExpired ? 0 : Math.max(0, Math.min(1, 1 - progress));
  const lockAngle = (5 / 15) * 2 * Math.PI - Math.PI / 2;
  const lockX = 48 + r * Math.cos(lockAngle);
  const lockY = 48 + r * Math.sin(lockAngle);
  return (
    <div className="mock-countdown" role="img"
      aria-label={windowExpired ? "Window closed" : `${Math.floor(secsLeft / 60)} minutes ${secsLeft % 60} seconds ${label.toLowerCase()}`}>
      <svg className="mock-ring" viewBox="0 0 96 96" aria-hidden>
        <circle className="mock-ring-track" cx="48" cy="48" r={r} />
        <circle className={`mock-ring-arc${!windowExpired && secsLeft <= 60 ? " settlement" : ""}`}
          cx="48" cy="48" r={r}
          strokeDasharray={circ}
          strokeDashoffset={circ * (1 - remaining)}
          transform="rotate(-90 48 48)" />
        <circle className="mock-ring-lock" cx={lockX} cy={lockY} r="3" />
      </svg>
      <div className="mock-ring-center" aria-hidden>
        <div className="t">{time}</div>
        <div className="l">{label}</div>
      </div>
    </div>
  );
}
function MockTopbar({ title, badge }: { title: string; badge: React.ReactNode }) {
  return (
    <div className="mock-topbar">
      <div className="mock-wordmark">
        {title === "KRONOS" && <MockLogo />}
        <span className="mock-name" style={title === "KRONOS" ? undefined : { letterSpacing: ".08em" }}>{title}</span>
      </div>
      {badge}
    </div>
  );
}

const MergedDecisionCard = memo(function MergedDecisionCard({ d, eff, effDecision, receivedAt, dist, ledger, onRefresh, refreshing, quietPref, setQuietPref }: {
  d: State; eff: EffectiveQuiet | null; effDecision: EffectiveQuiet["decision"];
  receivedAt: number; dist: number | null; ledger: LedgerRow[];
  onRefresh: () => void; refreshing: boolean;
  quietPref: QuietPref; setQuietPref: (p: QuietPref) => void;
}) {
  const brain = d.brain;
  const win = d.window;
  const flipRisk = brain ? (eff?.flipRisk ?? brain.flipRisk) : null;
  const topFactors = useMemo(() => brain
    ? [...brain.factors].filter((f) => f.score != null)
        .sort((a, b) => Math.abs((b.score ?? 0) * b.weight) - Math.abs((a.score ?? 0) * a.weight)).slice(0, 3)
    : [], [brain]);
  const why = useMemo(() => {
    const aligned = topFactors.filter((f) => brain && ((f.score ?? 0) >= 0) === (brain.direction === "UP"));
    return !brain ? "Why: unavailable — no live brain read this refresh, so no reason is invented."
      : `Why ${brain.direction}: BTC is ${dist == null ? "distance unavailable" : `$${Math.abs(dist).toFixed(2)} ${dist >= 0 ? "above" : "below"} target`}` +
        `${brain.buyersPct != null ? `, buyers ${brain.buyersPct.toFixed(1)}% vs sellers ${brain.sellersPct?.toFixed(1) ?? "—"}%` : ", buyers/sellers unavailable"}` +
        `${aligned.length ? `; strongest push: ${aligned.map((f) => PLAIN_FACTOR[f.rank] ?? f.name).join(", ")}` : "; no single factor dominates"}.` +
        `${eff?.active ? " Quiet Zone is capping confidence — wait." : ""}`;
  }, [brain, dist, eff, topFactors]);
  const dots = useMemo(() => ledger.slice(0, 8), [ledger]);
  /* Max ask worth paying: ask where fee-adjusted edge = +4.0pts
     (the trade line), same exact paper-book math as the edge
     ladder now behind More. Display only. */
  const maxAsk = brain ? askForEdge(eff?.probDir ?? brain.probDir, 4) : null;
  const watch = !brain
    ? "One thing to watch: fresh data landing — until then this is WAIT, no call is guessed."
    : d.freshness.active && !d.recorded
      ? "One thing to watch: data freshness — stale/crossed inputs gate this to WAIT / NO TRADE."
      : eff?.active || brain.quiet.active
        ? `One thing to watch: BTC breaking away from the target out of the Quiet Zone (cap ${brain.quiet.cap.toFixed(1)}, NO TRADE forced while quiet).`
        : flipRisk != null && flipRisk >= 35
          ? `One thing to watch: flip risk at ${flipRisk.toFixed(1)}% — this call can still turn before close.`
          : dist != null && Math.abs(dist) < 40
            ? `One thing to watch: BTC only $${Math.abs(dist).toFixed(2)} from target — a small move flips the side.`
            : effDecision && !effDecision.trade
              ? `One thing to watch: the ask dropping to ${maxAsk != null ? cents(maxAsk) : "the trade line"} or below — above that the price is not worth $5.`
              : "One thing to watch: flip risk and distance to target holding until close.";
  /* Mock-exact state mapping (live): No trade / Wait / Skipped,
     plus the $5 paper-trade pill when the price leaves edge. */
  const probDir = brain ? (eff?.probDir ?? brain.probDir) : null;
  const waitState = !brain || (!d.recorded && (d.freshness.active || brain.quiet.failClosed || !!eff?.active || brain.quiet.active || !brain.quality.ok));
  const stateKey = d.missed ? "skipped" : waitState ? "wait" : effDecision?.trade || d.recorded?.trade ? "trade" : "notrade";
  const pill = stateKey === "skipped" ? { text: "SKIPPED", cls: "mock-state-pill skipped" }
    : stateKey === "wait" ? { text: "WAIT", cls: "mock-state-pill wait" }
    : stateKey === "trade" ? { text: "$5 PAPER TRADE", cls: "mock-state-pill trade" }
    : { text: "NO TRADE", cls: "mock-state-pill" };
  const plain = d.missed
    ? `Skipped — ${d.missed.reason}. Recorded, not hidden.`
    : !brain ? "A required check is unavailable, so Kronos waits."
    : d.recorded ? `Locked at minute 5${d.recorded.late ? ` (late, min ${d.recorded.recordMinute?.toFixed(1)})` : ""} — ${d.recorded.direction ?? "—"} ${d.recorded.probDir?.toFixed(1) ?? "—"}% stands.`
    : d.freshness.active ? "Data is stale or crossed, so Kronos waits for fresh inputs."
    : brain.quiet.failClosed ? `The chop check could not run — fail-closed, capped at ${brain.quiet.cap.toFixed(1)}% (uncapped lean ${brain.direction} ${brain.uncappedProbDir.toFixed(1)}%).`
    : eff?.active || brain.quiet.active ? `Quiet market — confidence capped at ${brain.quiet.cap.toFixed(1)}%, no paper trade (uncapped lean ${brain.direction} ${brain.uncappedProbDir.toFixed(1)}%).`
    : !brain.quality.ok ? "Data quality is below the recording floor — display only until feeds recover."
    : effDecision?.trade ? "Price leaves edge after fees — $5 paper stake taken."
    : effDecision?.askDir != null && maxAsk != null && effDecision.askDir > maxAsk ? "Price is too high for this probability."
    : "No edge worth $5 at this price.";
  const whyText = why.replace(/^Why (UP|DOWN): /, "").replace(/^Why: /, "");
  /* Quiet Zone status line inside the decision card (owner-approved
     preview, 2026-12-28): same live eff/brain read as the panel
     below — display only, cap/gates/recording untouched. */
  const quietStatus = !brain ? "UNAVAILABLE" : eff?.active ? "OBSERVING" : !quietPref.on ? "OFF — CALLING NORMALLY" : "CALLING NORMALLY";
  const quietDetail = !brain
    ? "live reading unavailable — labeled, never invented."
    : brain.quiet.failClosed
      ? `HMM chop unavailable — fail-closed WAIT (M8), cap ${brain.quiet.cap.toFixed(1)}, cannot be toggled off.`
      : eff?.active
        ? eff.nearUserZone
          ? `inside your $${quietPref.usd} zone with a chop/low-vol trigger — capped at ${brain.quiet.cap.toFixed(1)}, NO TRADE forced.`
          : `chop + low vol + low edge trigger — capped at ${brain.quiet.cap.toFixed(1)}, NO TRADE forced.`
        : !quietPref.on
          ? "uncapped live read, normal $5 discipline. Brain zone still records on its own rules."
          : eff?.nearUserZone
            ? `inside your $${quietPref.usd} zone, but no chop or low-vol trigger.`
            : `BTC is $${Math.abs(brain.quiet.distUsd).toFixed(2)} ${brain.quiet.distUsd >= 0 ? "above" : "below"} target, outside your $${quietPref.usd} zone.`;
  const ask = effDecision?.askDir ?? null;
  const flipLabel = flipRisk == null ? "Unknown" : flipRisk < 25 ? "Low" : flipRisk < 40 ? "Moderate" : "High";
  const recentRows = ledger.slice(0, 4);
  return (
    <section id="kronos-first" aria-labelledby="kronos-first-heading" style={{ scrollMarginTop: 16 }}>
      <h2 id="kronos-first-heading" className="sr-only">Call</h2>
      <MockTopbar title="KRONOS" badge={
        <button type="button" className="mock-badge" aria-label="Refresh now and record or grade if due"
          disabled={refreshing} onClick={onRefresh}>{refreshing ? "REFRESHING…" : "LIVE · ⟳"}</button>
      } />
      <div className="mock-fresh">
        <span><span className="dot" aria-hidden />Live snapshot · <MockFreshAge d={d} receivedAt={receivedAt} /> old</span>
        <span>Paper only · No orders</span>
      </div>
      <div className="mock-window">
        <div className="when">
          {win ? `${etTime(win.openTime)}–${etTime(win.closeTime)} ET` : "Window unavailable"}
          <span>BTC 15-minute window · {d.recorded ? "Locked at minute 5" : d.missed ? "Skipped" : "Preview, locks at minute 5"}</span>
        </div>
      </div>
      <div className="mock-state-switch" role="group" aria-label={`Current state: ${pill.text}`}>
        <span aria-current={stateKey === "notrade" || stateKey === "trade" ? "true" : undefined}>No trade</span>
        <span aria-current={stateKey === "wait" ? "true" : undefined}>Wait</span>
        <span aria-current={stateKey === "skipped" ? "true" : undefined}>Skipped</span>
      </div>
      <p className="mock-switch-note">Live state — how this window reads right now</p>
      <FirstScreenStaleAlert d={d} receivedAt={receivedAt} />
      <article className={`mock-decision${brain?.direction === "UP" ? " up" : ""}`} aria-live="polite">
        {/* Countdown ring next to the call (owner request 2026-12-28):
            same ring/tick/labels, moved from the window row. */}
        <div className="mock-call-row">
          <div className="mock-call-main">
            <p className="mock-lean-label">{brain ? "Kronos lean" : "No call yet"}</p>
            <div className="mock-big-call">
              <span className={`dir ${brain?.direction === "UP" ? "up" : "down"}`}>{brain ? brain.direction : "WAIT"}</span>
              <span className="pct">{probDir != null ? `${probDir.toFixed(1)}%` : "—"}</span>
            </div>
          </div>
          <MockCountdown d={d} receivedAt={receivedAt} />
        </div>
        <div className="mock-state-row">
          <span className={pill.cls}>{pill.text}</span>
          <span className="mock-state-plain">{plain}</span>
        </div>
        <p className="mock-why"><span className="tag">Why</span>{whyText}</p>
        <p className={`mock-quiet-line${eff?.active ? " observing" : !quietPref.on && brain && !brain.quiet.failClosed ? " off" : ""}`}>
          <span className="qicon" aria-hidden>⧗</span>
          <span><b>QUIET ZONE · {quietStatus}</b> — {quietDetail}</span>
        </p>
      </article>
      {d.signcheckLog.review.reviewReady && (
        <p className="mt-3 rounded-2xl border border-[var(--accent)] px-3 py-2 text-sm text-center" role="status">
          <strong className="text-[var(--accent)]">M10 shadow review-ready</strong> — {d.signcheckLog.review.pairedN} paired graded windows.
          Packet in More. No auto-promote: weight stays 0.
        </p>
      )}
      <div className="mock-facts">
        <div className="mock-fact">
          <p className="k">Spot vs target</p>
          <p className="v" style={{ color: dist == null ? undefined : dist >= 0 ? "var(--up)" : "var(--down)" }}>
            {dist == null ? "—" : `${dist >= 0 ? "+" : "−"}$${Math.abs(dist).toFixed(2)}`}
          </p>
          <p className="s">Spot {money(d.spot)} · Target {win ? money(win.floorStrike) : "unavailable"}</p>
        </div>
        <div className="mock-fact">
          <p className="k">Ask vs max for edge</p>
          <p className="v">{cents(ask)} <span style={{ color: "var(--faint)", fontSize: 14 }}>/ max</span> {maxAsk != null ? cents(maxAsk) : "—"}</p>
          <p className="s">{ask != null && maxAsk != null
            ? ask > maxAsk ? `${((ask - maxAsk) * 100).toFixed(1)}¢ over the max — no edge at this price.`
              : `${((maxAsk - ask) * 100).toFixed(1)}¢ under the max — edge after fees.`
            : "No live ask — never invented."}</p>
        </div>
        <div className="mock-fact">
          <p className="k">Flip risk</p>
          <p className="v">{flipRisk == null ? "Unknown" : `${flipLabel} · ${Math.round(flipRisk)}/100`}</p>
          <div className="mock-flipbar" role="img" aria-label={`Flip risk ${flipRisk?.toFixed(1) ?? "unavailable"} percent`}>
            <i style={{ width: `${flipRisk == null ? 0 : clampPct(flipRisk)}%` }} />
          </div>
          <p className="s">{flipRisk == null ? "Not estimated on partial data."
            : brain?.direction === "DOWN" ? "A reclaim of target would weaken this lean."
            : "A loss of target would weaken this lean."}</p>
        </div>
        <div className="mock-fact">
          <p className="k">Paper stake</p>
          <p className="v">{stateKey === "trade" ? "$5.00 taken" : "$0.00 taken"}</p>
          <p className="s">{stateKey === "trade" ? "$5.00 book is in on this window, fees included."
            : stateKey === "skipped" ? "Skipped windows are recorded, not hidden."
            : stateKey === "wait" ? "Waiting costs nothing. Guessing might."
            : "$5.00 book stays flat on a no-trade."}</p>
        </div>
      </div>
      <div className="mock-watch">
        <span className="bar" aria-hidden />
        <div>
          <p className="tag">One thing to watch</p>
          <p>{watch.replace(/^One thing to watch: /, "")}</p>
        </div>
      </div>
      <QuietZoneCard d={d} pref={quietPref} setPref={setQuietPref} eff={eff} />
      {/* Owner 2026-12-28: headline is the ONE entire record since
          creation (all eras/cohorts pooled, losses + $5 book),
          labeled exactly "Record". Era/cohort/book breakdowns stay
          separate in More — nothing deleted, history unchanged. */}
      <div className="mock-section-head"><h2>Record</h2></div>
      <div className="mock-era" aria-label={`Record: ${d.record.allEpochs.right} wins, ${d.record.allEpochs.wrong} losses since creation`}>
        <p className="wl">{d.record.allEpochs.right}W – <span className="l">{d.record.allEpochs.wrong}L</span></p>
        <p className="pl" style={{ color: d.record.allEpochs.pnl >= 0 ? "var(--up)" : "var(--down)" }}>
          {d.record.allEpochs.pnl >= 0 ? "+" : "−"}${Math.abs(d.record.allEpochs.pnl).toFixed(2)} paper
        </p>
        <p className="note">
          Since creation · {d.record.allEpochs.trades} trades
          {d.record.allEpochs.pending > 0 ? ` · ${d.record.allEpochs.pending} pending` : ""}
          {d.record.allEpochs.missed > 0 ? ` · ${d.record.allEpochs.missed} skipped` : ""}
          {d.record.allEpochs.brier != null ? ` · Brier ${d.record.allEpochs.brier.toFixed(4)} (n=${d.record.allEpochs.brierN})` : ""}
          {" "}· Breakdowns in More.
        </p>
      </div>
      <div className="mock-section-head"><h2>Recent windows</h2><span>Newest first</span></div>
      <ul className="mock-dots" aria-label="Recent window results, newest first">
        {dots.length ? dots.map((r) => (
          <li key={r.id} className={r.status === "graded" ? (r.correct ? "w" : "l") : "s"}
            aria-label={`${etDateTime(r.openTime)} ET ${r.direction ?? "no call"} · ${r.status === "graded" ? (r.correct ? "WIN" : "LOSS") : r.status.toUpperCase()}`}>
            <span aria-hidden>{r.status === "graded" ? (r.correct ? "W" : "L") : "–"}</span>
          </li>
        )) : <li className="s" aria-label="No windows loaded">–</li>}
      </ul>
      <div className="mock-rows">
        {recentRows.length ? recentRows.map((r) => (
          <div className="mock-row" key={r.id}>
            <span className="time">{etTime(r.openTime)}</span>
            <span className="call">
              <b>{r.direction ?? "—"} {r.probDir != null ? `${r.probDir.toFixed(1)}%` : ""}</b>
              <span>{r.status === "missed" ? `Skipped · ${r.missedReason ?? "no call recorded"}`
                : r.trade ? `Ask ${cents(r.askDir)} · Edge taken`
                : r.quiet ? "Quiet · No paper trade"
                : `Ask ${cents(r.askDir)} · No trade, price`}</span>
            </span>
            <span className="res" style={{ color: r.status === "graded" ? (r.correct ? "var(--up)" : "var(--down)") : "var(--faint)" }}>
              {r.pnl != null && r.trade ? `${r.pnl >= 0 ? "+" : "−"}$${Math.abs(r.pnl).toFixed(2)}` : "$0.00"}
              <small>{r.status === "graded" ? (r.correct ? "WIN" : "LOSS") : r.status === "missed" ? "SKIPPED" : r.trade ? "PENDING" : "NO TRADE"}</small>
            </span>
          </div>
        )) : <div className="mock-row"><span className="time">—</span><span className="call"><b>No windows loaded</b></span><span className="res">—</span></div>}
      </div>
      <p className="mock-paper-note">
        Paper only — a lean is a probability, never a promise.<br />
        Spot is a proxy, not official BRTI · grading on official settlement only · GitHub Pages is a preview, the live call is here.
      </p>
      <p className="text-xs mt-3"><Freshness d={d} receivedAt={receivedAt} /></p>
    </section>
  );
});

/* Chart with toggleable overlays: target, Quiet band, Lens forecast,
   Weather cone (shadow). 1m Coinbase closes already fetched for the brain. */
const ChartPanel = memo(function ChartPanel({ d, quietUsd, overlays, onToggleOverlay }: {
  d: State; quietUsd: number; overlays: OverlayPref;
  onToggleOverlay: (k: keyof OverlayPref) => void;
}) {
  const win = d.window;
  const pts = d.chart.filter((pt) => Number.isFinite(pt.close) && !Number.isNaN(new Date(pt.t).getTime()));
  const chip = (k: keyof OverlayPref, label: string) => (
    <button key={k} type="button" aria-pressed={overlays[k]} aria-label={`Toggle ${label} overlay`}
      onClick={() => onToggleOverlay(k)}
      className="px-3 py-2 min-h-12 rounded-full border text-xs font-bold"
      style={overlays[k] ? SELECTED_BTN
        : { borderColor: "var(--border)", color: "var(--dim)", background: "var(--surface)" }}>
      {label}
    </button>
  );
  let body: React.ReactNode;
  if (!win || pts.length < 2) {
    body = <Note>Chart unavailable — fewer than 2 one-minute closes this refresh. Labeled, never invented.</Note>;
  } else {
    const W = 640, H = 250, padL = 8, padR = 86, padT = 14, padB = 22;
    const t0 = new Date(pts[0]?.t ?? win.openTime).getTime();
    const closeMs = new Date(win.closeTime).getTime();
    const openMs = new Date(win.openTime).getTime();
    const t1 = Math.max(new Date(pts[pts.length - 1]?.t ?? win.closeTime).getTime(), closeMs);
    const target = win.floorStrike;
    const lensAvg = d.radar?.lens.forecastAvg ?? null;
    const cone = d.radar?.weather.cone ?? null;
    const ys = pts.map((p) => p.close);
    if (overlays.target || overlays.quiet) ys.push(target - quietUsd, target + quietUsd);
    if (overlays.lens && lensAvg != null) ys.push(lensAvg);
    if (overlays.cone && cone) ys.push(cone.p10, cone.p90);
    if (d.spot != null) ys.push(d.spot);
    let lo = Infinity, hi = -Infinity;
    for (const y of ys) { if (Number.isFinite(y)) { lo = Math.min(lo, y); hi = Math.max(hi, y); } }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = target - 100; hi = target + 100; }
    const pad = Math.max((hi - lo) * 0.12, 5);
    lo -= pad; hi += pad;
    const X = (t: number) => padL + ((t - t0) / Math.max(1, t1 - t0)) * (W - padL - padR);
    const Y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
    const line = pts.map((p) => `${X(new Date(p.t).getTime()).toFixed(1)},${Y(p.close).toFixed(1)}`).join(" ");
    const last = pts[pts.length - 1];
    const vline = (t: number, label: string, color: string) => t >= t0 && t <= t1 ? (
      <g key={label}>
        <line x1={X(t)} x2={X(t)} y1={padT} y2={H - padB} stroke={color} strokeWidth="1" strokeDasharray="3 4" opacity="0.8" />
        <text x={X(t) + 3} y={H - 8} fill={color} fontSize="10">{label}</text>
      </g>
    ) : null;
    const hlabel = (v: number, label: string, color: string) => (
      <text x={W - padR + 6} y={Y(v) + 3} fill={color} fontSize="10.5" fontWeight="700">{label}</text>
    );
    body = (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img"
        aria-label={`BTC one-minute closes, target ${money(target)}, spot ${money(d.spot)}`}>
        {overlays.quiet && (
          <rect x={padL} width={W - padL - padR} y={Y(target + quietUsd)} height={Math.max(1, Y(target - quietUsd) - Y(target + quietUsd))}
            fill="var(--crimson)" opacity="0.16" />
        )}
        {overlays.cone && cone && (
          <rect x={padL} width={W - padL - padR} y={Y(cone.p90)} height={Math.max(1, Y(cone.p10) - Y(cone.p90))}
            fill="var(--accent)" opacity="0.08" />
        )}
        {overlays.cone && cone && <>
          <line x1={padL} x2={W - padR} y1={Y(cone.p90)} y2={Y(cone.p90)} stroke="var(--accent)" strokeWidth="1" strokeDasharray="2 4" opacity="0.7" />
          <line x1={padL} x2={W - padR} y1={Y(cone.p10)} y2={Y(cone.p10)} stroke="var(--accent)" strokeWidth="1" strokeDasharray="2 4" opacity="0.7" />
          {hlabel(cone.p90, "cone p90", "var(--accent)")}
          {hlabel(cone.p10, "cone p10", "var(--accent)")}
        </>}
        {overlays.target && <>
          <line x1={padL} x2={W - padR} y1={Y(target)} y2={Y(target)} stroke="var(--accent)" strokeWidth="1.6" />
          {hlabel(target, `target ${money(target)}`, "var(--accent)")}
        </>}
        {overlays.quiet && hlabel(target + quietUsd, `quiet ±$${quietUsd}`, "var(--down)")}
        {overlays.lens && lensAvg != null && <>
          <line x1={padL} x2={W - padR} y1={Y(lensAvg)} y2={Y(lensAvg)} stroke="var(--text)" strokeWidth="1.2" strokeDasharray="6 4" opacity="0.85" />
          {hlabel(lensAvg, "lens avg", "var(--text)")}
        </>}
        {vline(openMs, "open", "var(--dim)")}
        {vline(openMs + 5 * 60_000, "min 5 lock", "var(--accent)")}
        {vline(closeMs, "close", "var(--down)")}
        <polyline points={line} fill="none" stroke="var(--text)" strokeWidth="2" strokeLinejoin="round" />
        {last && <circle cx={X(new Date(last.t).getTime())} cy={Y(last.close)} r="4" fill="var(--accent)" stroke="var(--bg)" strokeWidth="1.5" />}
        {d.spot != null && hlabel(d.spot, `spot ${money(d.spot)}`, "var(--text)")}
        <text x={padL} y={12} fill="var(--dim)" fontSize="10">{"$" + Math.round(hi).toLocaleString("en-US")}</text>
        <text x={padL} y={H - padB - 3} fill="var(--dim)" fontSize="10">{"$" + Math.round(lo).toLocaleString("en-US")}</text>
      </svg>
    );
  }
  return (
    <div className="kronos-below-fold">
      <p className="text-xs text-[var(--dim)] mt-1">1m closes · {pts.length} pts</p>
      <div className="flex gap-1.5 flex-wrap mt-1">
        {chip("target", "Target")}{chip("quiet", `Quiet ±$${quietUsd}`)}{chip("lens", "Lens avg")}{chip("cone", "Weather cone")}
      </div>
      <div className="mt-2">{body}</div>
      <Note>Coinbase 1m closes (the series the 29 factors read) vs exact floor strike. Quiet band follows your $ slider; Lens final-average and Weather p10–p90 cone are shadow overlays, weight 0.</Note>
    </div>
  );
});

/* Factor heatmap: all 29 at a glance, tap for detail. */
const FactorHeatmap = memo(function FactorHeatmap({ factors }: { factors: Factor[] }) {
  const [selected, setSelected] = useState<number | null>(null);
  const sel = factors.find((f) => f.rank === selected) ?? null;
  return (
    <div className="mt-3">
      <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5" role="group" aria-label="Factor heatmap, tap a factor for detail">
        {factors.map((f) => {
          const intensity = f.score == null ? 0 : Math.round(18 + Math.min(1, Math.abs(f.score)) * 72);
          const bg = f.score == null
            ? "var(--surface)"
            : `color-mix(in srgb, ${f.score >= 0 ? "var(--up)" : "var(--down)"} ${intensity}%, var(--surface))`;
          const isSel = selected === f.rank;
          return (
            <button key={f.rank} type="button" aria-pressed={isSel}
              aria-label={`Factor ${f.rank} ${f.name}: ${f.score == null ? (f.rank === 15 ? "not yet observable at the minute-5 recording, effective weight 0 at recording, arms at T-90s — structural, not missing data" : "unavailable, weight 0") : `score ${f.score.toFixed(2)}, weight ${f.weight.toFixed(1)} percent`}`}
              onClick={() => setSelected(isSel ? null : f.rank)}
              className="rounded border px-1 py-1.5 min-h-12 text-center min-w-0"
              style={{
                background: bg,
                borderColor: isSel ? "var(--accent)" : "var(--border)",
                boxShadow: isSel ? "0 0 10px rgba(212,169,78,.6)" : undefined,
                color: f.score == null ? "var(--dim)" : undefined,
              }}>
              <span className="block text-[0.6875rem] font-bold">#{f.rank}</span>
              <span className="block text-[0.6875rem] font-semibold truncate">
                {f.score == null ? "—" : `${f.score >= 0 ? "+" : ""}${f.score.toFixed(2)}`}
              </span>
              <span className="block text-[0.625rem] text-[var(--dim)]">{f.tier} · {f.score == null ? "w0" : `w${f.weight.toFixed(1)}`}</span>
            </button>
          );
        })}
      </div>
      <p className="text-[0.6875rem] text-[var(--dim)] mt-1.5">
        <span style={{ color: "var(--up)" }}>■ gold = UP pressure</span>{" · "}
        <span style={{ color: "var(--down)" }}>■ red = DOWN pressure</span>{" · deeper = stronger · dim — = unavailable, weight 0 (#15 dim = not-yet-observable at minute-5 recording, not missing data) · tap any cell"}
      </p>
      {sel && (
        <div className="mt-2 rounded border border-[var(--accent)] bg-[var(--surface)] px-3 py-2" aria-live="polite">
          <p className="text-sm">
            <strong className="text-[var(--accent)]">#{sel.rank} {sel.name}</strong>{" "}
            <span style={{ color: sel.score == null ? "var(--dim)" : sel.score >= 0 ? "var(--up)" : "var(--down)" }} className="font-bold">
              {sel.score == null ? (sel.rank === 15 ? "NOT YET OBSERVABLE AT RECORDING · w 0.0%" : "UNAVAILABLE · w 0.0%") : `${sel.score >= 0 ? "+" : ""}${sel.score.toFixed(2)} · w ${sel.weight.toFixed(1)}%`}
            </span>
          </p>
          <p className="text-xs text-[var(--dim)] leading-snug mt-0.5">
            <span className={sel.status === "LIVE" ? "text-[var(--up)]" : "text-[var(--accent)]"}>● {sel.status}</span>
            {" · tier "}{sel.tier}{" · base "}{sel.baseWeight}{" · "}{sel.detail}
            {sel.rank === 15 && sel.score == null && " Structural at minute-5 recording (0/83 recorded windows in the 2026-12-27 Phase 2 audit), not a missing-data failure; recorded probability renormalized without it."}
          </p>
        </div>
      )}
    </div>
  );
}, (prev, next) =>
  prev.factors.length === next.factors.length &&
  prev.factors.every((f, i) => { const g = next.factors[i]; return g != null && sameFactor(f, g); }));

/* Radar summary cards — tap to jump to the full shadow panel. */
const RadarCards = memo(function RadarCards({ radar, freshness }: { radar: Radar; freshness: State["freshness"] }) {
  const cards: { id: string; label: string; value: string; sub: string; color: string; badge: string }[] = [
    { id: "kronos-radar-flip", label: "FLIP RADAR", value: `${radar.flip.flipSettlePct.toFixed(1)}%`, sub: `${radar.flip.level} · flip ${radar.flip.flipSide}`, color: radar.flip.level === "Severe" ? "var(--down)" : radar.flip.level === "High" ? "var(--accent)" : "var(--up)", badge: "SHADOW · W0 ↓" },
    { id: "kronos-radar-lens", label: "SETTLEMENT LENS", value: `${radar.lens.confPct.toFixed(1)}%`, sub: `${radar.lens.side === "UP" ? "▲" : "▼"} ${radar.lens.side} · avg ${money(radar.lens.forecastAvg)}`, color: radar.lens.side === "UP" ? "var(--up)" : "var(--down)", badge: "SHADOW · W0 ↓" },
    { id: "kronos-radar-weather", label: "WEATHER", value: `${radar.weather.confPct.toFixed(1)}%`, sub: `${radar.weather.side === "UP" ? "▲" : "▼"} ${radar.weather.side} · ${radar.weather.regime.label}`, color: radar.weather.side === "UP" ? "var(--up)" : "var(--down)", badge: "SHADOW · W0 ↓" },
    { id: "kronos-radar-scalp", label: "SCALP RADAR", value: freshness.active && radar.scalp.state === "OPEN" ? "STALE — NO SCALP" : radar.scalp.state, sub: radar.scalp.pick ? `${radar.scalp.pick.side} ${radar.scalp.pick.score}/100` : "no pick", color: freshness.active && radar.scalp.state === "OPEN" ? "var(--down)" : radar.scalp.state === "OPEN" ? "var(--up)" : radar.scalp.state === "WATCH" ? "var(--accent)" : "var(--dim)", badge: "SHADOW · W0 ↓" },
    { id: "kronos-radar-shadow12", label: "SHADOW12", value: `${radar.shadow12.agreeing}/${radar.shadow12.agreeing + radar.shadow12.disagreeing}`, sub: "agree (directional)", color: "var(--accent)", badge: "SHADOW · W0 ↓" },
  ];
  return (
    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-3" role="group" aria-label="Radar shadow cards">
      {cards.map((c, i) => (
        <button key={c.id} type="button" aria-label={`${c.label} ${c.value}, ${c.sub}. ${c.badge}. Jump to detail.`}
          onClick={() => scrollToId(c.id)}
          className={`panel px-2 py-2.5 min-h-12 text-center min-w-0 ${i === cards.length - 1 ? "col-span-2 sm:col-span-1" : ""}`}>
          <span className="block text-[0.625rem] tracking-[0.18em] text-[var(--dim)] truncate">{c.label}</span>
          <span className="block font-engraved text-2xl font-black mt-0.5 truncate" style={{ color: c.color }}>{c.value}</span>
          <span className="block text-[0.6875rem] text-[var(--dim)] truncate">{c.sub}</span>
          <span className="block text-[0.625rem] tracking-wider text-[var(--dim)] mt-0.5">{c.badge}</span>
        </button>
      ))}
    </div>
  );
});

/* Record sparkline: cumulative KRONOS29 PRIMARY $5 book P&L (current
   brain epoch, on-time minute-5 cohort only — K-BUG-06 late rows and
   P2-02 original/Extreme v2 epoch rows never pooled into the headline). */
const RecordSparkline = memo(function RecordSparkline({ ledger, epoch }: { ledger: LedgerRow[]; epoch: string }) {
  const graded = [...ledger].filter((r) => r.status === "graded" && !r.late && r.brainVersion === epoch).reverse();
  if (graded.length === 0) {
    return <Note>No graded Methodology A era on-time minute-5 windows yet — the sparkline draws itself from the Methodology A era primary record as windows settle on official results. Nothing backfilled.</Note>;
  }
  let cum = 0;
  const points = graded.map((r) => { cum += r.pnl ?? 0; return cum; });
  const W = 320, H = 84, pad = 8;
  let lo = 0, hi = 0;
  for (const v of points) { if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
  const span = Math.max(hi - lo, 1);
  const X = (i: number) => pad + (graded.length === 1 ? (W - 2 * pad) / 2 : (i / (graded.length - 1)) * (W - 2 * pad));
  const Y = (v: number) => pad + (1 - (v - lo) / span) * (H - 2 * pad);
  const lastCum = points[points.length - 1] ?? 0;
  const color = lastCum >= 0 ? "var(--up)" : "var(--down)";
  return (
    <div className="mt-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[0.6875rem] tracking-[0.18em] text-[var(--dim)]">METHODOLOGY A ERA PRIMARY $5 BOOK · CUMULATIVE P&amp;L · {graded.length} GRADED ON-TIME (within latest-120 ledger display)</span>
        <strong style={{ color }}>{lastCum >= 0 ? "+" : "−"}${Math.abs(lastCum).toFixed(2)}</strong>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full mt-1" role="img"
        aria-label={`Cumulative Methodology A era primary paper P and L ${lastCum.toFixed(2)} dollars over ${graded.length} graded on-time minute-5 windows`}>
        <line x1={pad} x2={W - pad} y1={Y(0)} y2={Y(0)} stroke="var(--border)" strokeWidth="1" strokeDasharray="3 3" />
        {graded.length > 1 && (
          <polyline points={points.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ")}
            fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
        )}
        {points.map((v, i) => {
          // Cap rendered dots (K-BUG-41): at most ~120 circles however
          // long the record grows; the line itself stays complete.
          const stride = Math.max(1, Math.ceil(points.length / 120));
          if (i % stride !== 0 && i !== points.length - 1) return null;
          return (
            <circle key={graded[i]?.id ?? i} cx={X(i)} cy={Y(v)} r="2.4"
              fill={graded[i]?.correct ? "var(--up)" : "var(--down)"} />
          );
        })}
      </svg>
      <ul className="flex gap-1 flex-wrap mt-1" aria-label="Recent results, oldest to newest">
        {graded.slice(-24).map((r) => (
          <li key={r.id} aria-label={`${etDateTime(r.openTime)} ET ${r.direction ?? ""} ${r.correct ? "RIGHT" : "WRONG"}`}
            className="inline-flex items-center justify-center w-5 h-5 rounded text-[0.625rem] font-black border"
            style={r.correct
              ? { color: "var(--up)", borderColor: "var(--accent)" }
              : { color: "var(--down)", borderColor: "var(--crimson)" }}>
            <span aria-hidden>{r.correct ? "R" : "W"}</span>
          </li>
        ))}
        <li className="text-[0.625rem] text-[var(--dim)] self-center">last {Math.min(24, graded.length)} graded on-time · dots on line = each window</li>
      </ul>
    </div>
  );
}, (prev, next) =>
  prev.ledger.length === next.ledger.length &&
  prev.ledger.every((r, i) => {
    const q = next.ledger[i];
    return q != null && r.id === q.id && r.status === q.status && r.late === q.late &&
      r.brainVersion === q.brainVersion && r.pnl === q.pnl && r.correct === q.correct &&
      r.openTime === q.openTime && r.direction === q.direction;
  }));

/* ---- Accessibility settings: high contrast + larger text, persisted ---- */
type A11yPref = { contrast: boolean; largeText: boolean };
const A11Y_KEY = "kronos-a11y-pref";
function loadA11y(): A11yPref {
  try {
    const raw = localStorage.getItem(A11Y_KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<A11yPref>;
      return { contrast: v.contrast === true, largeText: v.largeText === true };
    }
  } catch { /* defaults apply */ }
  return { contrast: false, largeText: false };
}

/* Online/offline: plain-language banner, auto-clear + refetch on reconnect. */
function useOnline(onReconnect: () => void) {
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine);
  const cb = useRef(onReconnect);
  cb.current = onReconnect;
  useEffect(() => {
    const goOffline = () => setOnline(false);
    const goOnline = () => { setOnline(true); cb.current(); };
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, []);
  return online;
}

/* ---- Batch B (F-03) tick leaves for the inline App sections ----
   Each consumes the 1s clock so App and the SIGNAL/CONFIDENCE/
   TELEMETRY/ORDER FLOW panels re-render only on poll/state change.
   Formulas, thresholds, and text are identical to the pre-fix inline
   versions; the stale/expired flip still lands on the same tick. */
function StaleFeedBanner({ d, receivedAt, online, pending, onRetry }: {
  d: State; receivedAt: number; online: boolean; pending: boolean; onRetry: () => void;
}) {
  const now = useClock();
  const { dataAgeSec } = clockDerived(d, now, receivedAt);
  if (pending || (d.brain && dataAgeSec <= 45)) return null;
  return (
    <div role="alert" className="panel p-4 mt-2 text-center" style={{ borderColor: "var(--crimson)" }}>
      <p className="font-bold" style={{ color: "var(--down)" }}>
        ⚠ {!online ? "You are offline and the live reading has stopped updating" : "Live feeds are unreachable right now"}
      </p>
      <p className="text-sm text-[var(--dim)] mt-1 leading-snug">
        {!online
          ? "Kronos cannot reach the live price feeds without a connection. "
          : "The price feeds did not answer, so there is no live call to show — nothing is being guessed. "}
        {`Showing the last reading from ${new Date(d.fetchedAt).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", second: "2-digit" })} ET; your record and history below are safe. `}
        This banner clears by itself when the connection returns.
      </p>
      <button type="button" className="mt-3 px-5 py-2 min-h-12 rounded border border-[var(--accent)] text-[var(--accent)] font-bold"
        onClick={onRetry}>
        ⟳ Try again now
      </button>
    </div>
  );
}
function SignalLockLine({ d, receivedAt }: { d: State; receivedAt: number }) {
  const now = useClock();
  const brain = d.brain;
  if (!brain) return null;
  const { elapsedMin, windowExpired } = clockDerived(d, now, receivedAt);
  return d.recorded ? (
    <p className="text-xs mt-3 text-[var(--accent)]">
      ⧗ LOCKED · Minute-5 call locked: {d.recorded.direction === "UP" ? "▲" : "▼"} {d.recorded.direction} {d.recorded.probDir?.toFixed(1)}
      {d.recorded.brainVersion === "extreme-v2" ? " · EXTREME v2 · retired" : d.recorded.brainVersion === "kronos29-methA" ? " · 29F · Methodology A era" : d.recorded.brainVersion === "kronos29" ? " · 29F · pre-Methodology A" : d.recorded.brainVersion == null ? " · v1 · 29F" : ` · ${d.recorded.brainVersion}`}
      {d.recorded.late ? ` (recorded late, min ${d.recorded.recordMinute?.toFixed(1)})` : ` (min ${d.recorded.recordMinute?.toFixed(1)})`}
      {d.recorded.trade ? " · $5 paper" : " · NO TRADE"}
    </p>
  ) : d.missed ? (
    <p className="text-xs mt-3" style={{ color: "var(--down)" }}>
      ⚠ MISSED — no call recorded this window. {d.missed.reason}. Nothing backfilled.
    </p>
  ) : (
    <p className="text-xs mt-3 text-[var(--dim)]">
      {windowExpired ? "Window closed — no live call; awaiting the next window."
        : !brain.quality.ok ? `⚠ DEGRADED DATA — display only, recording blocked below the data-quality floor: ${brain.quality.reasons.join("; ")}. If feeds recover before close the call records then; otherwise this window is marked missed with the reason.`
        : elapsedMin < 5 ? elapsedMin >= 4.95 ? "Live preview — official call locks now (minute 5)" : `Live preview — official call locks at minute 5 (${(5 - elapsedMin).toFixed(1)}m)` : "Recording the minute-5 call…"}
    </p>
  );
}
function SignalDecision({ d, eff, effDecision, receivedAt }: {
  d: State; eff: EffectiveQuiet | null; effDecision: EffectiveQuiet["decision"]; receivedAt: number;
}) {
  const now = useClock();
  const brain = d.brain;
  if (!brain || !effDecision) return null;
  const { windowExpired, noLiveCall } = clockDerived(d, now, receivedAt);
  return (
    <div className={`mt-2 rounded border px-4 py-3 text-center ${!noLiveCall && effDecision.trade ? "border-[var(--accent)]" : "border-[var(--border)] bg-[var(--surface)]"}`}
      style={noLiveCall ? { borderColor: "var(--crimson)" } : undefined}>
      <span className="font-engraved font-bold tracking-[0.25em]" style={{ color: noLiveCall ? "var(--down)" : effDecision.trade ? "var(--up)" : "var(--accent)" }}>
        {noLiveCall ? "⚠ STALE/EXPIRED — NO LIVE CALL" : d.missed ? "⚠ MISSED — NO CALL RECORDED" : d.freshness.active && !d.recorded ? "⚠ STALE — WAIT / NO TRADE" : !brain.quality.ok && !d.recorded ? "⚠ DEGRADED DATA — NO RECORDING" : effDecision.trade ? "✓ $5 PAPER TRADE" : "✕ NO TRADE"}
      </span>
      <p className="text-xs text-[var(--dim)] mt-1">
        {noLiveCall
          ? `${windowExpired ? "This window has closed" : "This reading is stale"} — the last decision shown was: ${effDecision.reason}. It is not actionable.`
          : d.missed
            ? `${d.missed.reason}. No paper trade was recorded.`
            : !brain.quality.ok && !d.recorded
              ? `Below the data-quality floor (${brain.quality.reasons.join("; ")}) — this read is display-only and will not be recorded unless feeds recover before close.`
              : `${effDecision.reason}. Direction is called either way — price discipline only gates the paper money.`}
      </p>
      {!noLiveCall && eff && eff.active !== brain.quiet.active && (
        <p className="text-xs mt-1" style={{ color: "var(--down)" }}>
          ⚠ YOUR ZONE: {eff.active ? "QUIET / WAIT" : "CALLING"} · BRAIN ZONE: {brain.quiet.active ? "QUIET / WAIT" : "ACTIVE"} — zones disagree; live read follows your zone, recorded call follows the brain zone.
        </p>
      )}
    </div>
  );
}
function TelemetryMinute({ d, receivedAt }: { d: State; receivedAt: number }) {
  const now = useClock();
  const { elapsedMin } = clockDerived(d, now, receivedAt);
  return <span className="text-xs text-[var(--dim)]">minute {Math.min(15, Math.max(0, elapsedMin)).toFixed(1)} / 15</span>;
}
function WindowProgress({ d, receivedAt }: { d: State; receivedAt: number }) {
  const now = useClock();
  const win = d.window;
  if (!win) return null;
  const { secsLeft, progress } = clockDerived(d, now, receivedAt);
  return (
    <div className="mt-3" role="img" aria-label={`Window progress ${(progress * 100).toFixed(0)} percent`}>
      <div className="flex justify-between text-[0.6875rem] tracking-[0.18em] text-[var(--dim)]">
        <span>{etTime(win.openTime)} ET</span><span>WINDOW</span><span>{etTime(win.closeTime)} ET</span>
      </div>
      <div className="relative h-2 mt-1 rounded bg-[var(--surface)] border border-[var(--border)]" aria-hidden>
        <div className="absolute inset-y-0 left-0 rounded" style={{
          width: `${progress * 100}%`,
          background: "linear-gradient(90deg, var(--crimson), var(--accent))",
        }} />
        <div className="absolute inset-y-0 w-px bg-[var(--accent)]" style={{ left: `${(5 / 15) * 100}%` }} />
      </div>
      <p className="text-[0.6875rem] text-[var(--dim)] mt-1">gold tick = minute-5 lock · closes in {Math.floor(secsLeft / 60)}:{String(secsLeft % 60).padStart(2, "0")}</p>
    </div>
  );
}
/* Bottom tabs — mock-exact: icon + label + red dot, blur bar. */
function StickyBar({ tab, onTab }: {
  tab: KronosTab; onTab: (t: KronosTab) => void;
}) {
  const items: { id: KronosTab; label: string; icon: React.ReactNode }[] = [
    { id: "call", label: "Call", icon: (
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none" /></svg>) },
    { id: "history", label: "History", icon: (
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M4 6h16M4 12h16M4 18h10" /></svg>) },
    { id: "more", label: "More", icon: (
      <svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>) },
  ];
  return (
    <div className="fixed bottom-0 inset-x-0 z-40 pb-safe">
      <nav aria-label="Kronos tabs" className="max-w-[480px] mx-auto">
        <div className="mock-tabs" role="tablist" aria-label="Kronos">
          {items.map((it) => (
            <button key={it.id} type="button" role="tab" aria-selected={tab === it.id}
              aria-label={it.label}
              onClick={() => { onTab(it.id); requestAnimationFrame(() => window.scrollTo({ top: 0 })); }}>
              {it.icon}
              {it.label}
              <span className="mock-tabdot" aria-hidden />
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

export function App() {
  const queryClient = useQueryClient();
  const [ledgerShown, setLedgerShown] = useState(12);
  const [quietPref, setQuietPrefState] = useState<QuietPref>(loadQuietPref);
  const [tab, setTab] = useState<KronosTab>("call");
  /* Batch C U-09: display prefs (sections default, chart overlays,
     refresh, reduce motion) remembered per device. */
  const [display, setDisplayState] = useState<DisplayPref>(loadDisplayPref);
  const updateDisplay = useCallback((next: DisplayPref) => {
    setDisplayState(next);
    saveDisplayPref(next);
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  /* Batch C U-02/U-09: folds start per the sections-default setting —
     collapsed/expanded apply on load, remember restores the last
     per-device fold state (the pre-U-09 behavior, still the default). */
  const [folds, setFoldsState] = useState<FoldState>(() => {
    const sections = loadDisplayPref().sections;
    if (sections === "expanded") return Object.fromEntries(FOLD_IDS.map((id) => [id, true])) as FoldState;
    if (sections === "collapsed") return Object.fromEntries(FOLD_IDS.map((id) => [id, false])) as FoldState;
    return loadFoldState();
  });
  const setFoldsRaw = (next: FoldState) => {
    setFoldsState(next);
    try { localStorage.setItem(FOLD_PREF_KEY, JSON.stringify(next)); } catch { /* session-only folds */ }
  };
  /* A manual fold change means "remember mine" from then on. */
  const setFolds = (next: FoldState) => {
    setFoldsRaw(next);
    if (display.sections !== "remember") updateDisplay({ ...display, sections: "remember" });
  };
  const setSectionsDefault = (mode: SectionsDefault) => {
    updateDisplay({ ...display, sections: mode });
    if (mode === "expanded") setFoldsRaw(Object.fromEntries(FOLD_IDS.map((id) => [id, true])) as FoldState);
    else if (mode === "collapsed") setFoldsRaw(Object.fromEntries(FOLD_IDS.map((id) => [id, false])) as FoldState);
  };
  const toggleOverlay = useCallback((k: keyof OverlayPref) => {
    setDisplayState((prev) => {
      const next = { ...prev, overlays: { ...prev.overlays, [k]: !prev.overlays[k] } };
      saveDisplayPref(next);
      return next;
    });
  }, []);
  const toggleFold = (id: FoldId) => setFolds({ ...folds, [id]: !folds[id] });
  const setAllFolds = (open: boolean) =>
    setFolds(Object.fromEntries(FOLD_IDS.map((id) => [id, open])) as FoldState);
  const [theme, setThemeState] = useState<KronosTheme>(loadTheme);
  const [a11y, setA11yState] = useState<A11yPref>(loadA11y);
  const setA11y = (next: A11yPref) => {
    setA11yState(next);
    try { localStorage.setItem(A11Y_KEY, JSON.stringify(next)); } catch { /* session-only setting */ }
  };
  useEffect(() => {
    document.documentElement.style.fontSize = a11y.largeText ? "125%" : "";
    return () => { document.documentElement.style.fontSize = ""; };
  }, [a11y.largeText]);
  // Cross-tab preference sync (K-BUG-57): a second tab never drives the
  // live read from a stale quiet/theme/a11y preference.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === QUIET_PREF_KEY) setQuietPrefState(loadQuietPref());
      else if (e.key === FOLD_PREF_KEY) setFoldsState(loadFoldState());
      else if (e.key === "kronos-theme") setThemeState(loadTheme());
      else if (e.key === A11Y_KEY) setA11yState(loadA11y());
      else if (e.key === DISPLAY_PREF_KEY) setDisplayState(loadDisplayPref());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  const setTheme = (t: KronosTheme) => {
    setThemeState(t);
    try { localStorage.setItem("kronos-theme", t); } catch { /* session-only theme */ }
  };
  /* F-17: pull-to-refresh drives the indicator via refs/DOM style —
     touchmove never re-renders App. Phase text changes only on
     threshold crossings. */
  const pullRef = useRef(0);
  const pullStart = useRef<number | null>(null);
  const pullIndicatorRef = useRef<HTMLDivElement>(null);
  const pullLogoRef = useRef<HTMLImageElement>(null);
  const pullTextRef = useRef<HTMLSpanElement>(null);
  const pullPhaseRef = useRef("");
  const setQuietPref = useCallback((p: QuietPref) => {
    setQuietPrefState(p);
    try { localStorage.setItem(QUIET_PREF_KEY, JSON.stringify(p)); } catch { /* preference stays for this session */ }
  }, []);
  const state = useQuery({
    queryKey: ["kronos-state"],
    queryFn: () => api.getState({}),
    refetchInterval: display.refreshSecs * 1000,
  });
  // Pull/button refresh (K-BUG-34): the mutation alone — no parallel
  // refetch that can return pre-record state and flicker LOCKED ->
  // preview. State invalidates on success only; a failure is shown
  // inline, never swallowed as implied success.
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const refresh = useMutation({
    mutationFn: () => api.recordMinute5({}),
    onMutate: () => setRefreshError(null),
    onError: (err) => setRefreshError(`Refresh/recording failed: ${err instanceof Error ? err.message : "unknown error"} — the locked record above is unchanged; pull again to retry.`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["kronos-state"] }),
  });
  const online = useOnline(() => { void state.refetch(); });

  const d = state.data;
  const brain = d?.brain;
  const win = d?.window;
  /* Receipt instant for the Batch 2 true-age math (stable per poll;
     tick leaves add elapsed time via clockDerived). dataUpdatedAt is
     set on every successful fetch, so the fallback only covers the
     pre-first-data render. */
  const receivedAt = state.dataUpdatedAt || Date.now();
  const dist = d?.spot != null && win ? d.spot - win.floorStrike : null;
  const dirColor = brain?.direction === "UP" ? "var(--up)" : "var(--down)";
  const eff = useMemo(() => (d ? effectiveQuiet(d, quietPref) : null), [d, quietPref]);
  const effDecision = eff?.decision ?? d?.decision ?? null;
  // M18: Quiet counters are server-canonical (d.quietCounters) —
  // no device counting, no stored-JSON validation surface.
  const [announce, setAnnounce] = useState("");
  const announceKey = brain && win
    ? `${win.ticker}|${brain.direction}|${eff?.active ? "quiet" : "active"}|${d?.recorded ? "locked" : "preview"}|${effDecision?.trade ? "paper" : "notrade"}`
    : null;
  const lastAnnounceKey = useRef<string | null>(null);
  useEffect(() => {
    if (!announceKey || !brain || announceKey === lastAnnounceKey.current) return;
    lastAnnounceKey.current = announceKey;
    setAnnounce(
      `Kronos call ${brain.direction} ${(eff?.probDir ?? brain.probDir).toFixed(1)} percent, flip risk ${(eff?.flipRisk ?? brain.flipRisk).toFixed(1)} percent. ` +
      `${eff?.active ? "Quiet Zone, wait, confidence capped, no trade. " : ""}` +
      `${d?.recorded ? "Minute-5 call locked. " : "Live preview, locks at minute 5. "}` +
      `${effDecision?.trade ? "Five dollar paper trade." : "No trade."}`,
    );
    // announceKey captures every announced change; prob ticks alone never re-announce.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [announceKey]);
  // Item 20 haptics (display only): buzz once when the minute-5 call
  // locks, double-buzz if the live direction flips inside the same
  // window. Guarded — unsupported devices/browsers simply skip it;
  // never fires on first load or across a window change.
  const hapticPrev = useRef<{ ticker: string; direction: string; locked: boolean } | null>(null);
  useEffect(() => {
    if (!brain || !win) return;
    const cur = { ticker: win.ticker, direction: brain.direction, locked: !!d?.recorded };
    const prev = hapticPrev.current;
    hapticPrev.current = cur;
    if (!prev || prev.ticker !== cur.ticker) return;
    if (motionReduced()) return;
    try {
      if (!prev.locked && cur.locked) navigator.vibrate?.(60);
      else if (prev.direction !== cur.direction) navigator.vibrate?.([30, 40, 30]);
    } catch { /* haptics unavailable — display unaffected */ }
  }, [brain, win, d?.recorded]);
  const ledger = d?.ledger ?? EMPTY_LEDGER;
  const visibleLedger = useMemo(
    () => ledger.slice(0, ledgerShown),
    [ledger, ledgerShown],
  );

  /* Batch C U-09 reset: display prefs only — quiet zone, theme,
     contrast/text, overlays, refresh, motion, sections. Locked
     items (brain, cap, lock, book, grading, history) untouched. */
  const resetDisplayPrefs = () => {
    setQuietPref({ on: true, usd: 40 });
    setTheme("olympus");
    setA11y({ contrast: false, largeText: false });
    updateDisplay({ ...DEFAULT_DISPLAY_PREF, sections: "collapsed" });
    setFoldsRaw(Object.fromEntries(FOLD_IDS.map((id) => [id, false])) as FoldState);
  };
  const openNotesFromSettings = () => {
    setSettingsOpen(false);
    setTab("more");
    if (!folds.notes) setFolds({ ...folds, notes: true });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => scrollToId("kronos-more")));
  };
  const exportLedger = (kind: "json" | "csv") => {
    // RFC-4180 quoting + spreadsheet-formula neutralization (K-BUG-55).
    const csvCell = (v: string | number) => {
      let text = String(v);
      if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
      return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const blob = kind === "json"
      ? new Blob([JSON.stringify(ledger, null, 2)], { type: "application/json" })
      : new Blob([
          "ticker,open,close,target,direction,prob,uncapped_prob,quiet,ask,edge,trade,result,correct,pnl,brain_version,record_minute,late,cohort,status,missed_reason\r\n" +
          ledger.map((r) => [r.ticker, r.openTime, r.closeTime, r.floorStrike, r.direction ?? "", r.probDir ?? "", r.uncappedProbDir ?? "", r.quiet ? 1 : 0, r.askDir ?? "", r.edge ?? "", r.trade ? 1 : 0, r.result ?? "", r.correct == null ? "" : r.correct ? 1 : 0, r.pnl ?? "", r.brainVersion ?? "v1-29f", r.recordMinute ?? "", r.late ? 1 : 0, r.status === "missed" ? "missed" : `${r.brainVersion ?? "original"}-${r.late ? "late" : "primary"}`, r.status, r.missedReason ?? ""].map(csvCell).join(",")).join("\r\n"),
        ], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kronos-ledger.${kind}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Deferred revoke: an immediate revoke can cancel mobile downloads.
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const setPullIndicator = (height: number, phase: string, text: string, animate = false) => {
    const el = pullIndicatorRef.current;
    if (el) {
      el.style.transition = animate ? "height .2s" : "";
      el.style.height = `${height}px`;
    }
    /* Owner K clock logo is the pull indicator: it turns like a
       clock hand as you pull (full turn at the release line),
       scales in, and spins while the refresh runs. Ref/DOM only,
       same as the height — touchmove never re-renders App. */
    const logo = pullLogoRef.current;
    if (logo) {
      if (phase === "pending") {
        logo.style.transform = "";
        logo.style.opacity = "1";
        logo.classList.add("kronos-pull-spinning");
      } else {
        logo.classList.remove("kronos-pull-spinning");
        const t = Math.min(1, height / 55);
        logo.style.opacity = String(Math.min(1, height / 24));
        logo.style.transform = `rotate(${t * 360}deg) scale(${0.55 + 0.45 * t})`;
      }
    }
    if (pullPhaseRef.current !== phase) {
      pullPhaseRef.current = phase;
      if (pullTextRef.current) pullTextRef.current.textContent = text;
    }
  };
  useEffect(() => {
    if (refresh.isPending) setPullIndicator(58, "pending", "Refreshing…");
    else if (pullRef.current === 0) setPullIndicator(0, "", "", true);
    // setPullIndicator is ref-only; pending transitions drive it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh.isPending]);
  const endPull = (commit: boolean) => {
    if (commit && pullRef.current >= 55 && !refresh.isPending) refresh.mutate();
    pullStart.current = null;
    pullRef.current = 0;
    if (!refresh.isPending) setPullIndicator(0, "", "", true);
  };
  return (
    <div data-theme={theme} data-contrast={a11y.contrast ? "true" : "false"} data-text={a11y.largeText ? "large" : "normal"} data-motion={display.reduceMotion ? "reduce" : "normal"} className="kronos-themed min-h-screen text-[var(--text)]"
      onTouchStart={(e) => {
        const t = e.touches[0];
        const target = e.target as HTMLElement;
        pullStart.current = t && window.scrollY <= 0 && !refresh.isPending &&
          !target.closest("button, a, input, select, textarea, summary, [role='dialog'], [role='switch']")
          ? t.clientY : null;
      }}
      onTouchMove={(e) => {
        const t = e.touches[0];
        if (pullStart.current == null || !t || window.scrollY > 0) return;
        const dy = t.clientY - pullStart.current;
        const next = dy > 0 ? Math.min(90, dy * 0.5) : 0;
        if (Math.abs(pullRef.current - next) < 1 && next !== 0) return;
        pullRef.current = next;
        if (next >= 55) setPullIndicator(next, "ready", "Release to refresh");
        else if (next > 8) setPullIndicator(next, "pull", "Pull to refresh");
        else setPullIndicator(next, "", "");
      }}
      onTouchEnd={() => endPull(true)}
      onTouchCancel={() => endPull(false)}>
      <ClockProvider>
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <div ref={pullIndicatorRef} aria-live="polite" className="kronos-pull overflow-hidden text-center text-xs font-bold"
        style={{ height: 0, color: "var(--accent)" }}>
        <img ref={pullLogoRef} className="kronos-pull-logo" src={kronosLogo} alt="" aria-hidden
          width={40} height={40} style={{ opacity: 0 }} />
        <span ref={pullTextRef} />
      </div>
      {refreshError && (
        <p role="alert" className="mx-3 mt-2 rounded border border-[var(--down)] px-3 py-2 text-center text-xs font-bold text-[var(--down)]">{refreshError}</p>
      )}
      <div aria-live="polite" role="status" className="sr-only">{announce}</div>
      <main inert={settingsOpen || shareOpen} className="max-w-[480px] mx-auto px-5 pt-5 pb-32">
        {!online && (
          <p role="status" className="mt-2 text-center text-sm font-bold" style={{ color: "var(--down)" }}>
            ⚠ Offline — live readings cannot update until the connection returns
          </p>
        )}
        {d && (
          <StaleFeedBanner d={d} receivedAt={receivedAt} online={online}
            pending={state.isPending} onRetry={() => { void state.refetch(); }} />
        )}
        {d?.health && (
          <div role="alert" className="panel p-3 mt-2 text-center" style={{ borderColor: "var(--crimson)" }}>
            <p className="text-sm font-bold" style={{ color: "var(--down)" }}>⚠ Recording/grading issue</p>
            <p className="text-sm text-[var(--dim)] mt-1 leading-snug">
              {d.health}. The live call above is unaffected; the record may lag until this clears — nothing is hidden or backfilled.
            </p>
          </div>
        )}
        {state.isPending && <p className="py-16 text-center text-[var(--dim)]">Reading the feeds…</p>}
        {state.error && !d && <PublicFeed onRetry={() => void state.refetch()} />}

        {d && (
          <>
          {/* Simplify tabs: panels stay mounted (fold/heatmap/ledger
              state survives), hidden tabs are display:none via the
              hidden attribute so focus never lands inside them. */}
          <div hidden={tab !== "call"} role="tabpanel" aria-label="Call">
            <MergedDecisionCard d={d} eff={eff} effDecision={effDecision} receivedAt={receivedAt} dist={dist} ledger={ledger} onRefresh={() => refresh.mutate()} refreshing={refresh.isPending} quietPref={quietPref} setQuietPref={setQuietPref} />
          </div>

          <div hidden={tab !== "history"} role="tabpanel" aria-label="History">
            <HistoryPanel ledger={ledger} onExport={exportLedger} />
          </div>

          <div hidden={tab !== "more"} role="tabpanel" aria-label="More">
            <section aria-labelledby="kronos-more-controls-heading">
              <MockTopbar title="More" badge={<span className="mock-badge">LIVE</span>} />
              <div className="mock-fresh"><span>Advanced panels, folded</span><span>Weight 0 shadows labeled</span></div>
              <h2 id="kronos-more-controls-heading" className="sr-only">More, settings, share and display</h2>
              <p className="text-sm leading-relaxed text-[var(--dim)] mt-4">
                Nothing was removed. It just stopped competing with the call. Open only what you came for.
              </p>
              <div className="flex gap-2 flex-wrap mt-3">
                <button type="button" aria-label="Open settings" aria-haspopup="dialog"
                  onClick={() => setSettingsOpen(true)}
                  className="px-4 py-2 min-h-12 rounded border border-[var(--accent)] text-[var(--accent)] text-sm font-bold">⚙ Settings</button>
                <button type="button" aria-label="Share image" aria-haspopup="dialog"
                  onClick={() => setShareOpen(true)}
                  className="px-4 py-2 min-h-12 rounded border border-[var(--accent)] text-[var(--accent)] text-sm font-bold">⧗ Share image</button>
                <button type="button" aria-pressed={a11y.contrast} aria-label="High contrast"
                  onClick={() => setA11y({ ...a11y, contrast: !a11y.contrast })}
                  className="px-4 py-2 min-h-12 rounded border text-sm font-bold"
                  style={a11y.contrast ? SELECTED_BTN : { borderColor: "var(--border)", color: "var(--dim)", background: "var(--surface)" }}>
                  ◐ High contrast {a11y.contrast ? "✓ On" : "Off"}</button>
                <button type="button" aria-pressed={a11y.largeText} aria-label="Larger text"
                  onClick={() => setA11y({ ...a11y, largeText: !a11y.largeText })}
                  className="px-4 py-2 min-h-12 rounded border text-sm font-bold"
                  style={a11y.largeText ? SELECTED_BTN : { borderColor: "var(--border)", color: "var(--dim)", background: "var(--surface)" }}>
                  A+ Larger text {a11y.largeText ? "✓ On" : "Off"}</button>
              </div>
              <div className="flex items-center gap-1 flex-wrap mt-3" role="group" aria-label="Theme">
                <span className="text-[0.6875rem] tracking-[0.18em] text-[var(--dim)] mr-1">THEME</span>
                {THEMES.map((t) => (
                  <button key={t.id} type="button" aria-pressed={theme === t.id}
                    aria-label={`${t.label} theme`} onClick={() => setTheme(t.id)}
                    className="px-3 py-2 min-h-12 rounded-full border text-xs font-bold whitespace-nowrap"
                    style={theme === t.id ? SELECTED_BTN
                      : { borderColor: "var(--border)", color: "var(--dim)", background: "var(--surface)" }}>
                    {t.label}
                  </button>
                ))}
              </div>
            </section>

            <div className="flex items-center justify-between gap-2 flex-wrap mt-3">
              <span className="text-[0.6875rem] tracking-[0.18em] text-[var(--dim)]">SECTIONS</span>
              <span className="flex gap-2">
                <button type="button" aria-label="Expand all sections" onClick={() => setAllFolds(true)}
                  className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold">Expand all</button>
                <button type="button" aria-label="Collapse all sections" onClick={() => setAllFolds(false)}
                  className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold">Collapse all</button>
              </span>
            </div>

            <Fold id="detail" sectionId="kronos-detail" title="DETAIL · SIGNAL / CONFIDENCE / TELEMETRY / ORDER FLOW"
              summary={brain
                ? `${brain.direction} ${(eff?.probDir ?? brain.probDir).toFixed(1)}% · ask ${cents(effDecision?.askDir)} · edge ${effDecision?.edge != null ? `${effDecision.edge >= 0 ? "+" : ""}${(effDecision.edge * 100).toFixed(2)}¢ after fee` : "unavailable"} · flip ${(eff?.flipRisk ?? brain.flipRisk).toFixed(1)}% — the four detail panels, kept whole`
                : "Signal, confidence, telemetry, and order flow — unavailable right now, labeled, never invented"}
              open={folds.detail} onToggle={toggleFold}>
            <EdgeLadder key={`${win?.ticker ?? "no-window"}-${brain?.direction ?? "none"}`}
              d={d} eff={eff} effDecision={effDecision} />
            {brain && win ? (
              <div className="grid gap-3 md:grid-cols-2 mt-1">
                {/* SIGNAL */}
                <Panel title="⧗ SIGNAL" right={<span className="text-xs text-[var(--dim)]">{brain.availableCount}/29 factors live</span>}>
                  {eff?.active && (
                    <div className="mt-2 rounded border border-[var(--crimson)] px-3 py-2 text-center" style={{ boxShadow: "0 0 16px rgba(193,39,45,.4)" }}>
                      <span className="font-engraved font-bold tracking-[0.3em]" style={{ color: "var(--down)" }}>⧗ YOUR ZONE: QUIET / WAIT</span>
                      <p className="text-xs text-[var(--dim)] mt-1 leading-snug">{eff.reasons.join(" · ")}</p>
                    </div>
                  )}
                  <div className="text-center py-3">
                    <div className={`font-engraved text-7xl font-black tracking-wide ${brain.direction === "UP" ? "glow-gold" : "glow-red"}`} style={{ color: dirColor }}>
                      {brain.direction === "UP" ? "▲ UP" : "▼ DOWN"}
                    </div>
                    <div className="text-4xl font-bold mt-2">{(eff?.probDir ?? brain.probDir).toFixed(1)}<span className="text-xl text-[var(--dim)]">%</span></div>
                    <p className="text-xs text-[var(--dim)] mt-1">
                      UP {(eff?.probUp ?? brain.probUp).toFixed(1)}% · DOWN {(100 - (eff?.probUp ?? brain.probUp)).toFixed(1)}% · flip risk {(eff?.flipRisk ?? brain.flipRisk).toFixed(1)}%
                      {eff?.active && <> · capped at {brain.quiet.cap.toFixed(1)} (uncapped {brain.uncappedProbDir.toFixed(1)})</>}
                    </p>
                    <SignalLockLine d={d} receivedAt={receivedAt} />
                  </div>
                  <SignalDecision d={d} eff={eff} effDecision={effDecision} receivedAt={receivedAt} />
                  {brain.staleWarning && <p className="text-xs text-[var(--down)] mt-2 text-center">{brain.staleWarning}</p>}
                </Panel>

                {/* CONFIDENCE */}
                <Panel title="CONFIDENCE" right={<span className="text-xs text-[var(--dim)]">exact 1-decimal</span>}>
                  <div className="py-2">
                    <Gauge probDir={eff?.probDir ?? brain.probDir} flipRisk={eff?.flipRisk ?? brain.flipRisk} direction={brain.direction} />
                    <div className="grid grid-cols-2 gap-2 mt-3">
                      <Tile label="UP" value={`${(eff?.probUp ?? brain.probUp).toFixed(1)}%`} color="var(--up)" />
                      <Tile label="DOWN" value={`${(100 - (eff?.probUp ?? brain.probUp)).toFixed(1)}%`} color="var(--down)" />
                    </div>
                    <p className="text-xs text-[var(--dim)] mt-3 text-center">
                      {eff?.active
                        ? `Quiet Zone cap: gauge shows capped ${(eff?.probDir ?? brain.probDir).toFixed(1)} — uncapped brain read ${brain.uncappedProbDir.toFixed(1)} is shadow-logged, never displayed as high confidence in chop.`
                        : "A ~50% lean is a coin flip. NO TRADE never means no call — it means the price wasn't worth $5."}
                    </p>
                  </div>
                </Panel>

                {/* LIVE TELEMETRY */}
                <Panel title="LIVE TELEMETRY" right={<TelemetryMinute d={d} receivedAt={receivedAt} />}>
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    <Tile label="TARGET (FLOOR STRIKE)" value={money(win.floorStrike)} />
                    <Tile label="SPOT (FRESH CONSTITUENT MEDIAN)" value={money(d.spot)} />
                    <Tile label="SPOT VS TARGET" value={dist == null ? "—" : `${dist >= 0 ? "+" : "−"}${money(Math.abs(dist))}`}
                      color={dist == null ? undefined : dist >= 0 ? "var(--up)" : "var(--down)"} />
                    <Tile label={"ASK " + brain.direction} value={cents(effDecision?.askDir)} />
                    <Tile label="YES ASK / BID" value={`${cents(win.yesAsk)} / ${cents(win.yesBid)}`} />
                    <Tile label="NO ASK / BID" value={`${cents(win.noAsk)} / ${cents(win.noBid)}`} />
                  </div>
                  <WindowProgress d={d} receivedAt={receivedAt} />
                  <p className="text-xs text-[var(--dim)] mt-2 text-center">
                    {d.spots.map((s) => `${s.name} ${money(s.price)}${s.included ? "" : " (excluded)"}`).join(" · ")}
                  </p>
                  <p className="text-xs mt-1.5 text-center"><Freshness d={d} receivedAt={receivedAt} /></p>
                </Panel>

                {/* ORDER FLOW */}
                <Panel title="ORDER FLOW" right={<span className="text-xs text-[var(--dim)]">taker flow</span>}>
                  {brain.buyersPct != null && brain.sellersPct != null ? (
                    <div className="mt-2">
                      <div className="flex h-4 rounded overflow-hidden border border-[var(--border)]" role="img" aria-label={`Buyers ${brain.buyersPct.toFixed(1)} percent, sellers ${brain.sellersPct.toFixed(1)} percent`}>
                        <div style={{ width: `${clampPct(brain.buyersPct)}%`, background: "var(--accent)", boxShadow: "inset 0 0 12px rgba(0,0,0,.35)" }} />
                        <div style={{ width: `${clampPct(brain.sellersPct)}%`, background: "var(--crimson)", boxShadow: "inset 0 0 12px rgba(0,0,0,.35)" }} />
                      </div>
                      <div className="flex justify-between text-sm mt-1.5">
                        <span style={{ color: "var(--up)" }}>BUYERS {brain.buyersPct.toFixed(1)}%</span>
                        <span style={{ color: "var(--down)" }}>SELLERS {brain.sellersPct.toFixed(1)}%</span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-[var(--dim)] mt-2">Buyers/sellers unavailable from the listed factors right now — labeled, never invented.</p>
                  )}
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    <Tile label={"ASK " + brain.direction} value={cents(effDecision?.askDir)} />
                    <Tile label="EDGE NET" value={effDecision?.edge != null ? `${(effDecision.edge * 100).toFixed(2)}pts` : "—"}
                      sub={effDecision ? `${effDecision.edgeBasis} basis · after fee` : undefined}
                      color={effDecision?.edge != null ? (effDecision.edge >= 0.04 ? "var(--up)" : "var(--down)") : undefined} />
                    <Tile label="YES ASK / BID" value={`${cents(win.yesAsk)} / ${cents(win.yesBid)}`} />
                    <Tile label="NO ASK / BID" value={`${cents(win.noAsk)} / ${cents(win.noBid)}`} />
                  </div>
                  {effDecision && <p className="text-xs text-[var(--dim)] mt-3 text-center">{effDecision.reason}</p>}
                </Panel>
              </div>
            ) : (
              <div className="panel p-4 py-10 mt-1 text-center text-[var(--dim)]">{d.error ?? "Live feeds unavailable."}</div>
            )}
            </Fold>

            <Fold id="chart" sectionId="kronos-chart" title="CHART · OVERLAYS"
              summary={`Target, Quiet ±$${quietPref.usd} band, Lens average, Weather cone — 1m closes · ${d.chart.length} pts`}
              open={folds.chart} onToggle={toggleFold}>
              <ChartPanel d={d} quietUsd={quietPref.usd} overlays={display.overlays} onToggleOverlay={toggleOverlay} />
            </Fold>

            {/* QUIET DETAIL + SHADOW LOG (controls live on the Call page) */}
            <Fold id="quiet" sectionId="kronos-quiet-zone" title="QUIET DETAIL · SHADOW LOG"
              summary={`Controls on the Call page · your $${quietPref.usd} zone · cap ${brain ? brain.quiet.cap.toFixed(1) : "58.0"} · ${!brain ? "reading unavailable" : eff?.active ? "YOUR ZONE QUIET/WAIT" : brain.quiet.active ? "BRAIN ZONE QUIET/WAIT" : "calling (not quiet)"} · brain-zone detail + shadow log inside`}
              open={folds.quiet} onToggle={toggleFold}>
              <QuietPanel d={d} />
            </Fold>
            <Fold id="radar" sectionId="kronos-radar" title="RADAR · FLIP / LENS / WEATHER / SCALP / SHADOW12" shadow
              summary={d.radar
                ? `Flip ${d.radar.flip.flipSettlePct.toFixed(1)}% · Lens ${d.radar.lens.side === "UP" ? "▲" : "▼"} ${d.radar.lens.side} ${d.radar.lens.confPct.toFixed(1)}% · Weather ${d.radar.weather.side === "UP" ? "▲" : "▼"} ${d.radar.weather.side} ${d.radar.weather.confPct.toFixed(1)}% · Scalp ${d.freshness.active && d.radar.scalp.state === "OPEN" ? "STALE — NO SCALP" : d.radar.scalp.state} · Shadow12 ${d.radar.shadow12.agreeing}/${d.radar.shadow12.agreeing + d.radar.shadow12.disagreeing}`
                : "Radar shadow unavailable — the 29-factor call is unaffected"}
              open={folds.radar} onToggle={toggleFold}>
            {d.radar ? (
              <>
                <RadarCards radar={d.radar} freshness={d.freshness} />
                <div className="grid gap-3 md:grid-cols-2 mt-3 items-start">
                  <div id="kronos-radar-flip" className="kronos-below-fold" style={{ scrollMarginTop: 16 }}><FlipPanel radar={d.radar} /></div>
                  <div id="kronos-radar-lens" className="kronos-below-fold" style={{ scrollMarginTop: 16 }}><LensPanel radar={d.radar} /></div>
                  <div id="kronos-radar-weather" className="kronos-below-fold" style={{ scrollMarginTop: 16 }}><WeatherPanel radar={d.radar} /></div>
                  <div id="kronos-radar-scalp" className="kronos-below-fold" style={{ scrollMarginTop: 16 }}><ScalpPanel radar={d.radar} freshness={d.freshness} /></div>
                </div>
                <div id="kronos-radar-shadow12" className="mt-3 kronos-below-fold" style={{ scrollMarginTop: 16 }}><Shadow12Panel radar={d.radar} /></div>
                <p className="text-xs text-[var(--dim)] mt-2 text-center">
                  Radar evidence ({d.radarLog.shadowVersion} only — current definition; {d.radarLog.excludedOlderVersion} older-version row{d.radarLog.excludedOlderVersion === 1 ? "" : "s"} lifetime excluded, never pooled): {d.radarLog.logged} minute-5 readings logged · {d.radarLog.graded} graded · {d.radarLog.pending} pending
                  {d.radarLog.graded > 0 && <> · paired Brier flip {d.radarLog.brierFlip?.toFixed(4) ?? "—"} (n={d.radarLog.brierNFlip}) / lens {d.radarLog.brierLens?.toFixed(4) ?? "—"} (n={d.radarLog.brierNLens}) / weather {d.radarLog.brierWeather?.toFixed(4) ?? "—"} (n={d.radarLog.brierNWeather}) vs brain {d.radarLog.brierBrain?.toFixed(4) ?? "—"} (n={d.radarLog.brierNBrain}) vs market {d.radarLog.brierMarket?.toFixed(4) ?? "—"} (n={d.radarLog.brierNMarket}) · scalp OPEN {d.radarLog.scalpOpen} ({d.radarLog.scalpOpenRight} settled on pick side — settlement-direction agreement, not scalp exit outcome)</>}
                  {" "}· checkpoints 100 interim / 200 primary · late (&gt;min 6.5) readings {d.radarLog.lateLogged} excluded from paired Brier · flip/lens/weather/scalp/Shadow12 all shadow weight 0 — none moves the call · radar aggregates are lifetime (M5, no roll-off), current shadow-definition version only
                </p>
                {d.radarLog.tau && (
                  <div className="panel p-4 mt-3 kronos-below-fold">
                    <h3 className="panel-title">τ<sub>eff</sub> LENS · PAIRED BRIER BY STRATUM <ShadowBadge /></h3>
                    <p className="text-xs text-[var(--dim)] mt-1">
                      {d.radarLog.tau.logged} strata reading(s) logged · {d.radarLog.tau.graded} graded ·
                      identical windows per stratum (τ<sub>eff</sub> vs live lens vs brain vs market) · lifetime aggregates (M5, no roll-off), current tau version only; pre-era rows excluded, never pooled
                    </p>
                    <div className="mt-2">
                      {d.radarLog.tau.strata.map((row) => (
                        <p key={row.stratum} className="text-sm py-1.5 border-b border-[var(--border)] flex flex-wrap gap-x-2 justify-between">
                          <span>{row.stratum} <span className="text-[var(--dim)]">n={row.n}</span></span>
                          <span className="text-[var(--dim)]">
                            τ<sub>eff</sub> <strong className="text-[var(--text)]">{row.brierTau?.toFixed(3) ?? "—"}</strong>
                            {" "}· lens {row.brierLens?.toFixed(4) ?? "—"} · brain {row.brierBrain?.toFixed(4) ?? "—"} · market {row.brierMarket?.toFixed(4) ?? "—"}
                            {row.deltaTauMinusLens != null && <> · Δ {row.deltaTauMinusLens >= 0 ? "+" : ""}{row.deltaTauMinusLens.toFixed(3)}</>}
                          </span>
                        </p>
                      ))}
                    </div>
                    <Note>{d.radarLog.tau.note}</Note>
                  </div>
                )}
              </>
            ) : (
              <div className="panel p-4 mt-3 text-center text-[var(--dim)] text-sm">⚠ Radar shadow unavailable — the live feeds did not answer this refresh. The 29-factor call is unaffected. Labeled, never invented.</div>
            )}
            </Fold>

            <Fold id="shadows" sectionId="kronos-shadows" title="SHADOWS · COVERAGE / 3a / 3b" shadow
              summary={`Weight-0 evidence panels — never move the call · paired graded: coverage ${d.coverageLog.primary.pairedN} · 3a factor-16 ${d.factor16Log.primary.pairedN} · 3b factor-4 ${d.factor4Log.primary.pairedN}`}
              open={folds.shadows} onToggle={toggleFold}>
              <CoverageShadowPanel d={d} />
              <Factor16ShadowPanel d={d} />
              <Factor4ShadowPanel d={d} />
              <SettlementShadowPanel d={d} />
              <SigncheckShadowPanel d={d} />
            </Fold>

            {/* RECORD + INITIAL CALL LIVE FEED */}
            <Fold id="record" sectionId="kronos-record" title="THE RECORD · LEDGER"
              summary={`Record ${d.record.allEpochs.right}W–${d.record.allEpochs.wrong}L (${d.record.allEpochs.wrong} losses) since creation · $5 ${d.record.allEpochs.pnl >= 0 ? "+" : "−"}$${Math.abs(d.record.allEpochs.pnl).toFixed(2)} · era/cohort breakdowns, spikes, live feed, export`}
              open={folds.record} onToggle={toggleFold}>
            <div className="grid gap-3 md:grid-cols-2 mt-1 items-start kronos-below-fold kronos-below-fold-lg">
              <Panel title="⧗ THE RECORD" right={<span className="text-xs text-[var(--dim)]">official yes/no now · fallback era disclosed</span>}>
                <p className="text-xs text-[var(--dim)] mt-1">Headline <strong className="text-[var(--text)]">Record</strong> = the entire record since creation, all eras and cohorts pooled (losses + $5 book). The breakdowns below stay separate by era/cohort/book so the pooled headline can always be audited. {d.record.eraBoundary.note}{d.record.eraBoundary.firstTicker ? ` (${d.record.eraBoundary.firstTicker})` : ""}. Current grading (from the 2026-12-27 K-BUG-07 fix) is official Kalshi/CF Benchmarks settlement (Kalshi's official yes/no result) only — locked-print/settlement shadows are proxy/estimates, not official BRTI, and never grade anything; the expiration value is metadata, never a grading input, so rows without an official result stay pending. Rows graded before that fix are fallback-era — the old grader could use the expiration value. The Phase 2 audit (2026-12-27) checked the 83 rows graded by then against Kalshi's official results: 81 fallback-era rows, all 83 matched. History stands as recorded — nothing regraded. Aggregates on this panel are lifetime (M5, no roll-off — older windows never drop out). {d.record.brierDefinition}. Record Brier is scored on the recorded (Quiet-capped, cap 58.0 when Quiet was active) probability, not the uncapped probability.</p>
                <p className="text-[0.6875rem] tracking-[0.18em] text-[var(--dim)] mt-3">{d.record.epochLabel.toUpperCase()} · PRIMARY · LIFETIME</p>
                <div className="flex flex-wrap gap-x-6 gap-y-1 mt-1 text-base">
                  <span><strong style={{ color: "var(--up)" }}>{d.record.right}W</strong>–<strong style={{ color: "var(--down)" }}>{d.record.wrong}L</strong>
                    {d.record.right + d.record.wrong > 0 && <span className="text-[var(--dim)] text-sm"> ({((d.record.right / (d.record.right + d.record.wrong)) * 100).toFixed(1)}%)</span>}
                  </span>
                  <span>$5 book: <strong style={{ color: d.record.pnl >= 0 ? "var(--up)" : "var(--down)" }}>{d.record.pnl >= 0 ? "+" : "−"}${Math.abs(d.record.pnl).toFixed(2)}</strong>
                    <span className="text-[var(--dim)] text-sm"> ({d.record.tradeWins}–{d.record.tradeLosses} on {d.record.trades} trades)</span>
                  </span>
                  {d.record.brier != null && <span className="text-sm text-[var(--dim)]">Brier (capped prob) {d.record.brier.toFixed(4)} (n={d.record.brierN})</span>}
                  {d.record.pending > 0 && <span className="text-sm text-[var(--dim)]">{d.record.pending} pending official result</span>}
                </div>
                <p className="text-sm text-[var(--dim)] mt-3 leading-relaxed">
                  <strong className="text-[var(--accent)]">{d.record.epochLabel} late cohort</strong> (recorded &gt; minute 6.5, reported separately):{" "}
                  {d.record.late.recorded === 0
                    ? "none recorded yet."
                    : <>{d.record.late.recorded} recorded · {d.record.late.graded} graded · <strong style={{ color: "var(--up)" }}>{d.record.late.right}W</strong>–<strong style={{ color: "var(--down)" }}>{d.record.late.wrong}L</strong>
                      {d.record.late.right + d.record.late.wrong > 0 && <> ({((d.record.late.right / (d.record.late.right + d.record.late.wrong)) * 100).toFixed(1)}%)</>}
                      {" "}· $5 book <strong style={{ color: d.record.late.pnl >= 0 ? "var(--up)" : "var(--down)" }}>{d.record.late.pnl >= 0 ? "+" : "−"}${Math.abs(d.record.late.pnl).toFixed(2)}</strong> ({d.record.late.tradeWins}–{d.record.late.tradeLosses} on {d.record.late.trades} trades)
                      {d.record.late.brier != null && <> · Brier {d.record.late.brier.toFixed(4)} (n={d.record.late.brierN})</>}
                      {d.record.late.pending > 0 && <> · {d.record.late.pending} pending official result</>}</>}
                </p>
                {d.record.epochs.filter((e) => e.epoch !== d.record.epoch && (e.primary.recorded + e.late.recorded + e.primary.missed + e.late.missed) > 0).map((e) => (
                  <p key={e.epoch} className="text-sm text-[var(--dim)] mt-2 leading-relaxed">
                    <strong className="text-[var(--accent)]">{e.label}</strong> primary:{" "}
                    {e.primary.recorded} recorded · {e.primary.graded} graded · <strong style={{ color: "var(--up)" }}>{e.primary.right}W</strong>–<strong style={{ color: "var(--down)" }}>{e.primary.wrong}L</strong>
                    {e.primary.right + e.primary.wrong > 0 && <> ({((e.primary.right / (e.primary.right + e.primary.wrong)) * 100).toFixed(1)}%)</>}
                    {" "}· $5 book <strong style={{ color: e.primary.pnl >= 0 ? "var(--up)" : "var(--down)" }}>{e.primary.pnl >= 0 ? "+" : "−"}${Math.abs(e.primary.pnl).toFixed(2)}</strong> ({e.primary.tradeWins}–{e.primary.tradeLosses} on {e.primary.trades} trades)
                    {e.primary.brier != null && <> · Brier {e.primary.brier.toFixed(4)} (n={e.primary.brierN})</>}
                    {e.primary.pending > 0 && <> · {e.primary.pending} pending official result</>}
                    {e.late.recorded > 0 && <><br />{e.label} late cohort: {e.late.recorded} recorded · {e.late.graded} graded · <strong style={{ color: "var(--up)" }}>{e.late.right}W</strong>–<strong style={{ color: "var(--down)" }}>{e.late.wrong}L</strong>
                      {" "}· $5 book <strong style={{ color: e.late.pnl >= 0 ? "var(--up)" : "var(--down)" }}>{e.late.pnl >= 0 ? "+" : "−"}${Math.abs(e.late.pnl).toFixed(2)}</strong> ({e.late.tradeWins}–{e.late.tradeLosses} on {e.late.trades} trades)
                      {e.late.brier != null && <> · Brier {e.late.brier.toFixed(4)} (n={e.late.brierN})</>}
                      {e.late.pending > 0 && <> · {e.late.pending} pending official result</>}</>}
                  </p>
                ))}
                <p className="text-sm mt-3">
                  <strong className="text-[var(--accent)]">Books breakdown (separate lines; the headline Record pools the $5 total):</strong>{" "}
                  {d.record.books.integerNewEra.label}: <strong style={{ color: d.record.books.integerNewEra.pnl >= 0 ? "var(--up)" : "var(--down)" }}>{d.record.books.integerNewEra.pnl >= 0 ? "+" : "−"}${Math.abs(d.record.books.integerNewEra.pnl).toFixed(2)}</strong> ({d.record.books.integerNewEra.tradeWins}–{d.record.books.integerNewEra.tradeLosses} on {d.record.books.integerNewEra.trades} trades) ·{" "}
                  {d.record.books.fractionalLegacy.label}: <strong style={{ color: d.record.books.fractionalLegacy.pnl >= 0 ? "var(--up)" : "var(--down)" }}>{d.record.books.fractionalLegacy.pnl >= 0 ? "+" : "−"}${Math.abs(d.record.books.fractionalLegacy.pnl).toFixed(2)}</strong> ({d.record.books.fractionalLegacy.tradeWins}–{d.record.books.fractionalLegacy.tradeLosses} on {d.record.books.fractionalLegacy.trades} trades).
                  <span className="text-[var(--dim)]"> {d.record.books.note} {d.record.priorEra.note}</span>
                </p>
                <p className="text-xs text-[var(--dim)] mt-3">
                  All-eras primary-only breakdown (on-time minute-5 rows): {d.record.allEpochsPrimary.right}W–{d.record.allEpochsPrimary.wrong}L · $5 {d.record.allEpochsPrimary.pnl >= 0 ? "+" : "−"}${Math.abs(d.record.allEpochsPrimary.pnl).toFixed(2)} ({d.record.allEpochsPrimary.tradeWins}–{d.record.allEpochsPrimary.tradeLosses} on {d.record.allEpochsPrimary.trades} trades)
                  {d.record.allEpochsPrimary.brier != null && <> · Brier {d.record.allEpochsPrimary.brier.toFixed(4)} (n={d.record.allEpochsPrimary.brierN})</>}
                  {d.record.allEpochsPrimary.pending > 0 && <> · {d.record.allEpochsPrimary.pending} pending</>}
                </p>
                <p className="text-xs text-[var(--dim)] mt-1">
                  Record — entire record since creation (all eras, primary + late pooled; the headline): {d.record.allEpochs.right}W–{d.record.allEpochs.wrong}L · $5 {d.record.allEpochs.pnl >= 0 ? "+" : "−"}${Math.abs(d.record.allEpochs.pnl).toFixed(2)} ({d.record.allEpochs.tradeWins}–{d.record.allEpochs.tradeLosses} on {d.record.allEpochs.trades} trades)
                  {d.record.allEpochs.brier != null && <> · Brier {d.record.allEpochs.brier.toFixed(4)} (n={d.record.allEpochs.brierN})</>}
                  {d.record.allEpochs.pending > 0 && <> · {d.record.allEpochs.pending} pending</>}
                  {d.record.allEpochs.missed > 0 && <> · {d.record.allEpochs.missed} missed (no call recorded — data-quality floor / no live brain / first read after the cutoff / reconciled from Kalshi's settled list after close; reasons in the ledger, shown as skipped, not counted as wins or losses)</>}
                </p>
                <RecordSparkline ledger={ledger} epoch={d.record.epoch} />
                {ledger.length > 0 && (
                  <div className="flex gap-2 mt-4 flex-wrap">
                    <button type="button" className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold" onClick={() => exportLedger("json")}>Export JSON</button>
                    <button type="button" className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold" onClick={() => exportLedger("csv")}>Export CSV</button>
                  </div>
                )}
              </Panel>

              <Panel title="INITIAL CALL · LIVE FEED" right={<span className="text-xs text-[var(--dim)]">latest {ledger.length} calls (display page of 120; aggregates lifetime)</span>}>
                {ledger.length === 0 ? (
                  <p className="text-sm text-[var(--dim)] py-4">No calls recorded yet. The first minute-5 call starts the record — nothing backfilled, nothing invented.</p>
                ) : (
                  <>
                    <div>{visibleLedger.map((r) => <LedgerRowView key={r.id} r={r} />)}</div>
                    <p className="text-xs text-[var(--dim)] leading-snug mt-2">Recorded edge is shown exactly as stored at recording: net of the Kalshi taker fee from the 2026-12-27 paper-book fix on, gross (pre-fee) on earlier rows — history is never rewritten or relabeled. The ⧗ QUIET badge means the Quiet shadow entered that window; it does not by itself prove the recorded probability was capped. The live EDGE NET tiles above are always fee-adjusted on the labeled capped/uncapped basis. This ledger list and the JSON/CSV export show the latest 120 windows (display page) — aggregates above are lifetime and include every window.</p>
                    {ledger.length > 12 && (
                      <div className="flex gap-2 flex-wrap mt-3 items-center">
                        {ledgerShown < ledger.length && (
                          <button type="button" className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold"
                            onClick={() => setLedgerShown((shown) => Math.min(ledger.length, shown === 12 ? 40 : shown + 40))}>
                            Show more — showing {visibleLedger.length} of {ledger.length} loaded (latest-120 display page)
                          </button>
                        )}
                        {ledgerShown > 12 && (
                          <button type="button" className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold"
                            onClick={() => setLedgerShown(12)}>
                            Show fewer
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </Panel>
            </div>
            </Fold>

            {/* 29 FACTORS */}
            <Fold id="brain" sectionId="kronos-brain" title="THE 29 FACTORS"
              summary={brain
                ? `${brain.availableCount}/29 live now · tiers S/A/B/C · unavailable = weight 0, labeled`
                : "29-factor brain unavailable right now — labeled, never invented"}
              open={folds.brain} onToggle={toggleFold}>
            {brain ? (
              <div className="kronos-below-fold kronos-below-fold-lg">
                <p className="text-xs text-[var(--dim)] mt-1">{brain.availableCount} live now</p>
                <p className="text-xs text-[var(--dim)] leading-snug mt-1">
                  All 29 factors form the brain — the call comes from these alone. {brain.availableCount} live now;
                  unavailable factors carry weight 0.0%, are labeled, and are never invented —
                  weights renormalize transparently over the live factors. Score + = UP pressure, − = DOWN.
                  Factor #15 Final-minute pressure is not-yet-observable at the minute-5 recording — it arms at
                  T-90s, so at recording it is UNAVAILABLE at effective weight 0.0% (0/83 recorded
                  windows in the 2026-12-27 Phase 2 audit) and the recorded probability is always renormalized
                  without it. That is structural, not a missing-data failure; it may read LIVE later in the
                  window for display, but the locked minute-5 call never includes it. Factor #16
                  Prediction-market gap imports the Kalshi market price (implied UP from the Kalshi
                  bid/ask vs the settlement-path fair value) — the brain is not market-blind.
                </p>
                <FactorHeatmap factors={brain.factors} />
                <div className="grid gap-x-8 lg:grid-cols-2">
                  {TIERS.map((tier) => (
                    <div key={tier} className="mt-4">
                      <h3 className="font-engraved tracking-[0.3em] text-[var(--crimson)] font-bold" style={{ color: "var(--down)" }}>TIER {tier}</h3>
                      <div>
                        {brain.factors.filter((f) => f.tier === tier).map((f) => <FactorRow key={f.rank} f={f} />)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-sm text-[var(--dim)] mt-1">The 29 factors are unavailable this refresh — the live feeds did not answer. Labeled, never invented; the record above stands as recorded.</p>
            )}
            </Fold>

            <Fold id="notes" sectionId="kronos-more" title="NOTES · FEEDS, GRADING, GATES"
              summary="Paper-only terms, freshness gate, factor proxies — the long version"
              open={folds.notes} onToggle={toggleFold}>
            <footer className="mt-1 kronos-below-fold kronos-below-fold-md text-xs text-[var(--dim)] leading-relaxed pt-1">
              <p>⧗ Paper only — no orders, no keys, public feeds only (Kalshi, Coinbase, Kraken, Bitstamp, Gemini, OKX incl. liquidation orders, Deribit, mempool.space, DeFiLlama, GDELT, CoinDesk/Cointelegraph RSS). Factors 8/11/22/24 are labeled proxies — snapshot-diff book depth (not a true cancel feed), OKX-only liquidations, sampled whale txs + stablecoin supply, news tone/velocity (ETF flows not included, no keyless source). Spot is the constituent median, a proxy/estimate, not official BRTI; locked-print/settlement shadows are likewise proxy/estimates, not official BRTI; current grading (from 2026-12-27) uses official Kalshi/CF Benchmarks settlement (Kalshi's official yes/no result) only — rows graded before that fix are fallback-era (expiration-value fallback possible), independently verified 2026-12-27: the 83 rows graded by then (81 fallback-era) all matched Kalshi's official results, history stands as recorded.</p>
              <p className="mt-1">Quiet Zone: your $ threshold (default $40, Kronos pick) replaces the near-target distance in the live read; canonical brain near target (≤5bp/≤0.35σ) with chop (HMM ≥45%) and/or low vol (σ1m &lt;0.035%/min), or chop+low vol+low edge (&lt;4.0pts) → QUIET/WAIT, confidence capped at 58.0, NO TRADE forced, exact reasons labeled, uncapped vs capped shadow-logged; current grading is Kalshi's official yes/no result only (from 2026-12-27; expiration value is metadata, never a grading input), shadow rows graded before that fix are fallback-era. Headline Record/Brier/$5 book = the entire record since creation, all eras/cohorts pooled, lifetime aggregates with no roll-off (M5); one Brier definition everywhere — mean((pUP/100 − outcome)²), outcome UP=1/DOWN=0, paired series on identical graded windows, 4dp — headline Brier scored on the recorded Quiet-capped probability (cap 58.0), not uncapped; era/cohort/book breakdowns (Methodology A, pre-Methodology A, original, Extreme v2, late) reported separately in More so the pooled Record can be audited. Methodology A (2026-12-28): HMM underflow fails Quiet closed to WAIT (M8, cap 58 unchanged), exact-compare direction (49.96% = DOWN, display half-up; L1), integer contracts with fees rounded up per walked book level (L2), server-canonical Quiet counters (M18), settlement-shaped (M9) and sign-correction (M10) shadows weight 0 — verified Coinbase side is maker side, so live factors #5/#13/#15/#17 + buyers% are inverted and the correction lives only in the shadow until evidence + approval.</p>
              <p className="mt-1">Brain: the original 29 factors alone — available factors weighted, unavailable weight 0, labeled, never invented, renormalized transparently. Factor #16 Prediction-market gap imports the Kalshi market price (implied UP from the Kalshi bid/ask), so the brain is not market-blind. Factor #15 Final-minute pressure is not-yet-observable at the minute-5 recording (arms at T-90s; 0/83 recorded windows in the 2026-12-27 Phase 2 audit), so the recorded probability is always renormalized without it at effective weight 0 — structural, not missing data. Flip Radar, Settlement Lens, Weather Ensemble (10,000 paths), Scalp Radar, Shadow12, the τ<sub>eff</sub> lens, and the coverage-scaled adjScore shadow (K-BUG-05: adjScore × available non-factor-1 base weight / 96.5, identical equation otherwise, logged per recorded window) are shadow/display weight 0 and never move the call, $5 book, or record; minute-5 radar readings are logged and Brier-graded, and the coverage shadow is paired-Brier-graded vs the live primary cohort + market (100 paired interim / 200 paired promotion consideration; promotion needs evidence + separate owner approval + a new brain version). Batch 4 adds two separable weight-0 shadows (2026-12-27): 3a factor-16 market-free (factor #16 removed, coverage/Quiet identical to live; 200 paired bar) and 3b factor-4 genuine-prior + no-renormalization coverage (prior snapshot distinct identity 45–300s old or factor #4 unavailable, adjScore over total 96.5, floor shadow available base weight ≥ 75, factor #16/Quiet identical; 100 interim / 200 promotion) — separate logs/aggregates, unavailable recorded with reason, never pooled with each other or K-BUG-05, and neither moves the live call, record, cohort, or headline. Earlier windows keep their recorded brain tag and graded history exactly as recorded — nothing rewritten or regraded.</p>
              <p className="mt-1">Data integrity (from 2026-12-27): the current window must be open right now (no expired/future substitution); spot is the median of constituents with known age ≤30s only — stale or unknown-age venues (incl. Gemini, which publishes no last-trade timestamp) are excluded and labeled; malformed/non-finite feed values make that factor UNAVAILABLE at weight 0. A call records only above the data-quality floor (≥2 fresh constituents, ≥60 one-minute candles with the last ≤360s old and ≥30 returns in the last 60, available base weight ≥75 of 110.5); below it the read is display-only degraded and the window is marked missed with the reason if feeds don't recover; settled windows that closed with no row (app closed, cron gap, first read after the close−20s cutoff) are reconciled as missed from Kalshi's settled-market list — observed markets only, windows/reasons never invented, no call backfilled — so the missed denominator stays complete. Quiet/radar/coverage shadow aggregates count only the current shadow-definition version; older-version rows are excluded and counted, never pooled. Brain equation, weights, and Quiet cap unchanged; earlier rows keep their recorded semantics.</p>
              <p className="mt-1">Freshness gate (Batch 2, from 2026-12-27): the paper verdict fails closed to STALE — WAIT / NO TRADE when the snapshot is &gt;45s old at verdict/receipt (true age = server age at send + time since this device received it; the countdown runs on estimated server time, so phone-clock skew moves neither), the Coinbase book or Kalshi quote is crossed, the Coinbase tape's newest print is &gt;120s old, candle recency breaches the 360s floor (incl. Kraken/ETH legs still scoring), a present slow leg is past its validity bound at read time (liquidations fetched &gt;15m ago or newest print &gt;75m, stablecoin &gt;30m, whale sample &gt;15m, RSS &gt;20m, GDELT &gt;6h; per-leg ages shown in factor details), or the data-quality floor fails. Disclosed limit: crossed/stale inputs still score inside their factors — making them factor-unavailable would move live probabilities, so the 29-factor brain, weights, direction, Quiet cap 58.0, shadow definitions (incl. Quiet would-have-traded, a pre-gate hypothetical), and history are unchanged; only the displayed/recorded paper verdict is gated. A gated window above the quality floor still records its call with NO TRADE.</p>
              <p className="mt-1">Surfaces: this Space is canonical — the live Kronos call, minute-5 recording, grading, and record live here. The <a href="https://brxthaknxwledge.github.io/kronos/" target="_blank" rel="noreferrer" className="underline decoration-dotted underline-offset-2">GitHub Pages preview</a> is a preview feed only (public spot feed, no Kronos call or record) and never substitutes for the Space.</p>
              <p className="mt-1">A ~50% lean is a coin flip. NO TRADE never means no call — it means the price wasn't worth $5.</p>
            </footer>
            </Fold>
          </div>
          </>
        )}
        {/* Bottom tabs — Call | History | More, always reachable */}
        <StickyBar tab={tab} onTab={setTab} />
      </main>
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)}
        quietPref={quietPref} setQuietPref={setQuietPref}
        display={display} updateDisplay={updateDisplay} onSections={setSectionsDefault}
        theme={theme} setTheme={setTheme} a11y={a11y} setA11y={setA11y}
        onNotes={openNotesFromSettings} onReset={resetDisplayPrefs} />
      {d && (
        <ShareSheet open={shareOpen} onClose={() => setShareOpen(false)}
          d={d} eff={eff} effDecision={effDecision} dist={dist} />
      )}
      </ClockProvider>
    </div>
  );
}
