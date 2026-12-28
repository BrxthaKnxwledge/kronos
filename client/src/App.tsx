import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";
import { auditRow, recordedCardOf } from "../../server/src/audit";
/* M21/H15: audit history is below the fold — lazy-load its chunk. */
const AuditPanel = lazy(() => import("./AuditPanel").then((m) => ({ default: m.AuditPanel })));
import { downloadHistoryRows, fetchAllHistoryRows } from "./history";
import { cents, etDateTime, etTime, fmtPnl, money, pct1 } from "./format";
import { chartDomain } from "../../server/src/display-helpers";
import { PublicFeed } from "./PublicFeed";

type State = ApiResponse<typeof api, "getState">;
type Factor = NonNullable<State["brain"]>["factors"][number];
type LedgerRow = State["ledger"][number];
type Radar = NonNullable<State["radar"]>;
type QuietLogRow = State["quietLog"]["rows"][number];

// Values shown on the call card. Before lock they are live; after lock they
// come only from the recorded row so the card cannot drift from history.
type CardView = {
  locked: boolean;
  direction: string | null; probDir: number | null; probUp: number | null;
  flipRisk: number | null; askDir: number | null; edge: number | null;
  spot: number | null; floorStrike: number; trade: boolean;
  contracts: number | null; fee: number | null; cost: number | null;
  quiet: boolean; uncappedProbDir: number | null; quietCap?: number | null;
  buyersPct: number | null; sellersPct: number | null;
  brainVersion: string | null; result: string | null; correct: boolean | null; pnl: number | null;
};

function CardRowCheck({ row }: { row: LedgerRow | null }) {
  if (!row) return null;
  const ok = auditRow(row).cardMatchesRow;
  if (ok == null) return null;
  return (
    <span className="text-[10px] px-1.5 py-0.5 rounded border font-bold whitespace-nowrap"
      title={ok ? "Card values equal this recorded row" : "Card values do not match this recorded row"}
      style={ok
        ? { borderColor: "var(--accent)", color: "var(--up)" }
        : { borderColor: "var(--crimson)", color: "var(--down)" }}>
      {ok ? "✓ CARD = RECORDED ROW" : "⚠ CARD ≠ RECORDED ROW"}
    </span>
  );
}

/* L2: new paper fills are whole contracts; legacy fractional rows keep 2dp. */
const fmtContracts = (contracts: number) =>
  Number.isInteger(contracts) ? String(contracts) : contracts.toFixed(2);
const tradeSizeText = (contracts: number | null, fee: number | null, cost: number | null) =>
  `${contracts != null ? fmtContracts(contracts) : "—"} contracts · fee ${fee != null ? `$${fee.toFixed(2)}` : "—"} · entry cost ${cost != null ? `$${cost.toFixed(2)}` : "—"}`;
const brainVersionLabel = (v: string | null | undefined) =>
  v === "extreme-v2" ? "EXTREME v2 · retired"
  : v === "kronos29-mA-2026-12-28" ? "29F · Methodology A"
  : v === "kronos29" ? "29F" : "—";
/* Fixes 1+6: both eras and both books, separate, never pooled. */
const fmtPnlSigned = (pnl: number) => `${pnl >= 0 ? "+" : "−"}$${Math.abs(pnl).toFixed(2)}`;
function EraRecordLines({ d, compact = false }: { d: State; compact?: boolean }) {
  const { methodologyA, priorKronos29, otherLegacy } = d.record.eras;
  const line = (name: string, e: typeof methodologyA, absentNote: string) => (
    <p className={compact ? "text-[11px] leading-snug" : "text-sm leading-snug"}>
      <span className="text-[var(--dim)]">{name}: </span>
      {e.present ? (
        <>
          <strong style={{ color: "var(--up)" }}>{e.right}R</strong>–<strong style={{ color: "var(--down)" }}>{e.wrong}W</strong>
          {e.right + e.wrong > 0 && <span className="text-[var(--dim)]"> ({((e.right / (e.right + e.wrong)) * 100).toFixed(1)}%)</span>}
          <span className="text-[var(--dim)]"> · $5 </span>
          <strong style={{ color: e.pnl >= 0 ? "var(--up)" : "var(--down)" }}>{fmtPnlSigned(e.pnl)}</strong>
          {e.pending > 0 && <span className="text-[var(--dim)]"> · {e.pending} pending</span>}
          {e.brier != null && <span className="text-[var(--dim)]"> · Brier {e.brier.toFixed(3)} (n={e.brierN})</span>}
        </>
      ) : <span className="text-[var(--dim)]">0R–0W · {absentNote}</span>}
    </p>
  );
  return (
    <div aria-label="Era records, separate, never pooled">
      {line("Methodology A era (new, from 2026-12-28)", methodologyA, "no Methodology A windows recorded in this standalone record yet")}
      {line("Prior kronos29 (separate, never pooled)", priorKronos29, "no prior kronos29 rows in this standalone record — shown separately whenever present, never imported from the Space")}
      {otherLegacy.present && line("Other legacy tags (separate, never pooled)", otherLegacy, "")}
    </div>
  );
}
function BookRecordLines({ d }: { d: State }) {
  const { integer, fractionalLegacy } = d.record.books;
  const line = (name: string, b: typeof integer) => (
    <p className="text-sm leading-snug">
      <span className="text-[var(--dim)]">{name}: </span>
      {b.present ? (
        <>
          <strong style={{ color: b.pnl >= 0 ? "var(--up)" : "var(--down)" }}>{fmtPnlSigned(b.pnl)}</strong>
          <span className="text-[var(--dim)]"> ({b.tradeWins}–{b.tradeLosses} on {b.trades} trades)</span>
        </>
      ) : <span className="text-[var(--dim)]">no graded trades yet in this book</span>}
    </p>
  );
  return (
    <div aria-label="Paper books, separate, never pooled">
      {line("Integer book (whole contracts, per-level fees)", integer)}
      {line("Fractional legacy book (pre-L2, as recorded)", fractionalLegacy)}
    </div>
  );
}
/* H17: the stored/live "flipRisk" is 100 - confidence (server sets it that
   way too) — a complement, not a modeled flip probability. Label it so.
   Modeled flip risk lives in Flip Radar (shadow). */
const complementLabel = "complement (100−confidence), not modeled flip risk";
/* H21: data is stale when the poll errored, the snapshot is >45s old, or
   the client clock is far behind the server stamp (age would clamp to 0). */
const isStaleData = (fetchedAt: string | null | undefined, now: number, pollError: boolean) => {
  if (pollError) return true;
  if (!fetchedAt) return true;
  const ageSec = (now - new Date(fetchedAt).getTime()) / 1000;
  return ageSec > 45 || ageSec < -30;
};
const fmtLockReceipt = (receipt: NonNullable<LedgerRow["lockReceipt"]>) => {
  const base = `Locked ${etDateTime(receipt.lockedAt)} ET · entry ask ${cents(receipt.entryAsk)} · ${fmtContracts(receipt.contracts)} contracts · fee $${receipt.fee.toFixed(2)} · entry cost $${receipt.cost.toFixed(2)} · ${brainVersionLabel(receipt.brainVersion)}`;
  const pit = receipt.pointInTime;
  if (!pit) return base;
  const check = pit.ok
    ? `inputs ${pit.checked} ✓ before lock`
    : `inputs ${pit.checked} ✕ after lock${pit.afterLock.length ? ` (rank ${pit.afterLock.join(", ")})` : ""}`;
  return `${base} · ${check}`;
};
function LockReceiptLine({ receipt, className = "" }: {
  receipt: NonNullable<LedgerRow["lockReceipt"]> | null | undefined; className?: string;
}) {
  if (!receipt) return null;
  return (
    <p className={`text-[11px] text-[var(--dim)] leading-snug ${className}`}>
      LOCK RECEIPT · {fmtLockReceipt(receipt)}
    </p>
  );
}

function useNow(stepMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), stepMs);
    return () => clearInterval(id);
  }, [stepMs]);
  return now;
}

/* H15: the 1s clock lives only in these small components (and Cockpit /
   sticky bar), so a tick never re-renders the whole app. */
function CountdownText({ closeTime }: { closeTime: string }) {
  const now = useNow();
  const secs = Math.max(0, Math.floor((new Date(closeTime).getTime() - now) / 1000));
  return <>{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, "0")}</>;
}
function ElapsedMinText({ openTime }: { openTime: string }) {
  const now = useNow();
  return <>{Math.max(0, (now - new Date(openTime).getTime()) / 60_000).toFixed(1)}</>;
}
function FreshnessLive({ d }: { d: State }) {
  const now = useNow();
  return <Freshness d={d} now={now} />;
}
function WindowProgress({ openTime, closeTime }: { openTime: string; closeTime: string }) {
  const now = useNow();
  const openMs = new Date(openTime).getTime(), closeMs = new Date(closeTime).getTime();
  const progress = Math.max(0, Math.min(1, (now - openMs) / Math.max(1, closeMs - openMs)));
  const secsLeft = Math.max(0, Math.floor((closeMs - now) / 1000));
  return (
    <div className="mt-3" aria-label={`Window progress ${(progress * 100).toFixed(0)} percent`}>
      <div className="flex justify-between text-[10px] tracking-[0.18em] text-[var(--dim)]">
        <span>{etTime(openTime)}</span><span>WINDOW</span><span>{etTime(closeTime)}</span>
      </div>
      <div className="relative h-2 mt-1 rounded bg-[var(--surface)] border border-[var(--border)]" aria-hidden>
        <div className="absolute inset-y-0 left-0 rounded" style={{
          width: `${progress * 100}%`,
          background: "linear-gradient(90deg, var(--crimson), var(--accent))",
          boxShadow: "0 0 10px rgba(193,39,45,.7)",
        }} />
        <div className="absolute inset-y-0 w-px bg-[var(--accent)]" style={{ left: `${(5 / 15) * 100}%` }} title="Minute 5" />
      </div>
      <p className="text-[10px] text-[var(--dim)] mt-1">gold tick = minute-5 lock · closes in {Math.floor(secsLeft / 60)}:{String(secsLeft % 60).padStart(2, "0")}</p>
    </div>
  );
}
/* Live status line under SIGNAL: owns its clock so stale/elapsed tick
   without re-rendering the app. */
function SignalStatusLine({ fetchedAt, pollError, openTime, closeTime }: {
  fetchedAt: string; pollError: boolean; openTime: string; closeTime: string;
}) {
  const now = useNow();
  const stale = isStaleData(fetchedAt, now, pollError);
  const elapsedMin = (now - new Date(openTime).getTime()) / 60_000;
  const secsLeft = Math.max(0, Math.floor((new Date(closeTime).getTime() - now) / 1000));
  return (
    <p className="text-xs mt-3 text-[var(--dim)]">
      {stale ? "⚠ STALE / WAIT — last reading shown, not a live call"
        : elapsedMin < 5 ? `Live preview — official call locks at minute 5 (${(5 - elapsedMin).toFixed(1)}m)`
        : secsLeft <= 0 ? "Window closed — awaiting the next window"
        : "Recording the minute-5 call…"}
    </p>
  );
}

function Panel({ title, right, children, className = "", id }: {
  title: string; right?: React.ReactNode; children: React.ReactNode; className?: string; id?: string;
}) {
  return (
    <section id={id} aria-label={title} className={`panel p-4 ${className}`} style={{ scrollMarginTop: 16 }}>
      <div className="flex items-baseline justify-between gap-2 pb-2 mb-1 border-b border-[var(--border)]">
        <h2 className="panel-title">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

function Tile({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-2.5 text-center">
      <div className="text-[10px] tracking-[0.18em] text-[var(--dim)]">{label}</div>
      <div className="text-base font-semibold mt-0.5" style={color ? { color } : undefined}>{value}</div>
    </div>
  );
}

/* Semicircular confidence gauge: fill = probDir, flip risk shown beneath. */
function Gauge({ probDir, flipRisk, direction }: { probDir: number | null; flipRisk: number | null; direction: string | null }) {
  const r = 80, cx = 100, cy = 92;
  const arc = (frac: number) => {
    const a = Math.PI * (1 - Math.max(0, Math.min(1, frac)));
    return { x: cx + r * Math.cos(a), y: cy - r * Math.sin(a) };
  };
  const start = arc(0), end = arc(1), tip = arc((probDir ?? 0) / 100);
  const color = direction === "UP" ? "var(--up)" : direction === "DOWN" ? "var(--down)" : "var(--dim)";
  return (
    <div className="text-center">
      <svg viewBox="0 0 200 108" className="w-full max-w-[260px] mx-auto" role="img"
        aria-label={probDir == null ? "Confidence unavailable" : `Confidence ${probDir.toFixed(1)} percent ${direction ?? "unavailable"}, ${complementLabel} ${flipRisk == null ? "unavailable" : `${flipRisk.toFixed(1)} percent`}`}>
        <path d={`M ${start.x} ${start.y} A ${r} ${r} 0 0 1 ${end.x} ${end.y}`} fill="none"
          stroke="var(--border)" strokeWidth="13" strokeLinecap="round" />
        <path d={`M ${start.x} ${start.y} A ${r} ${r} 0 0 1 ${tip.x} ${tip.y}`} fill="none"
          stroke={color} strokeWidth="13" strokeLinecap="round"
          style={{ filter: `drop-shadow(0 0 7px ${direction === "UP" ? "rgba(212,169,78,.8)" : direction === "DOWN" ? "rgba(193,39,45,.85)" : "transparent"})` }} />
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const p1 = arc(f), a = Math.PI * (1 - f);
          return <line key={f} x1={cx + (r - 12) * Math.cos(a)} y1={cy - (r - 12) * Math.sin(a)}
            x2={p1.x} y2={p1.y} stroke="var(--dim)" strokeWidth="1.5" />;
        })}
        <text x={cx} y={cy - 16} textAnchor="middle" fill="var(--text)" fontSize="30" fontWeight="700"
          fontFamily="IBM Plex Mono, monospace">{probDir == null ? "—" : `${probDir.toFixed(1)}%`}</text>
        <text x={cx} y={cy + 2} textAnchor="middle" fill="var(--dim)" fontSize="10" letterSpacing="2">{direction ?? "—"} CONFIDENCE</text>
      </svg>
      <p className="text-sm mt-1">
        <span className="text-[var(--dim)]">COMPLEMENT (100−CONFIDENCE) </span>
        <strong style={{ color: flipRisk != null && flipRisk >= 35 ? "var(--down)" : "var(--accent)" }}>{pct1(flipRisk)}</strong>
        <span className="block text-[10px] text-[var(--dim)]">not modeled flip risk — see Flip Radar (shadow)</span>
      </p>
    </div>
  );
}

const FactorRow = memo(function FactorRow({ f }: { f: Factor }) {
  const unavailable = f.score == null;
  const pct = f.score == null ? 0 : Math.abs(f.score) * 50;
  const color = f.score == null ? "var(--dim)" : f.score >= 0 ? "var(--up)" : "var(--down)";
  return (
    <div className={`py-2.5 border-b border-[var(--border)] ${unavailable ? "opacity-55" : ""}`}>
      <div className="flex items-baseline gap-2">
        <span className="text-xs text-[var(--accent)] w-6 shrink-0">#{f.rank}</span>
        <span className="text-sm flex-1 leading-tight">{f.name}</span>
        <span className="text-xs text-[var(--dim)] shrink-0">
          {unavailable ? "w 0.0%" : `w ${f.weight.toFixed(1)}%`}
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
      </p>
    </div>
  );
});

const LedgerRowView = memo(function LedgerRowView({ r }: { r: LedgerRow }) {
  const dirColor = r.direction === "UP" ? "var(--up)" : r.direction === "DOWN" ? "var(--down)" : "var(--dim)";
  return (
    <div className="py-2.5 border-b border-[var(--border)]">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="text-xs text-[var(--accent)] shrink-0">{etDateTime(r.openTime)}</span>
        <span className="text-sm font-semibold">{etTime(r.openTime)}–{etTime(r.closeTime)}</span>
        <span className="text-sm font-bold" style={{ color: dirColor }}>
          {r.direction === "UP" ? "▲ UP" : r.direction === "DOWN" ? "▼ DOWN" : "—"} {r.probDir != null ? r.probDir.toFixed(1) : ""}
        </span>
        <span className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--dim)]">
          {brainVersionLabel(r.brainVersion)}
        </span>
        {r.status === "missed" && <span className="text-xs px-1.5 py-0.5 rounded border border-[var(--crimson)] text-[var(--down)]">⚠ MISSED</span>}
        {r.status === "void" && <span className="text-xs px-1.5 py-0.5 rounded border border-[var(--crimson)] text-[var(--down)]">VOID · NO SETTLEMENT</span>}
        {r.quiet && <span className="text-xs px-1.5 py-0.5 rounded border border-[var(--crimson)] text-[var(--down)]">⧗ QUIET{r.uncappedProbDir != null ? ` uncapped ${r.uncappedProbDir.toFixed(1)}` : ""}</span>}
        {r.late && <span className="text-xs px-1.5 py-0.5 rounded border border-[var(--crimson)] text-[var(--down)]">⚠ LATE min {r.recordMinute?.toFixed(1)}</span>}
        {!r.late && r.status !== "missed" && r.recordMinute != null && <span className="text-xs text-[var(--dim)]">min {r.recordMinute.toFixed(1)}</span>}
        <span className="ml-auto text-sm">
          {r.status === "graded" ? (
            <span style={{ color: r.correct ? "var(--up)" : "var(--down)" }} className="font-bold">
              {r.correct ? "RIGHT" : "WRONG"} · {r.result}
            </span>
          ) : r.status === "missed" ? (
            <span style={{ color: "var(--down)" }} className="font-bold">NO LOCK</span>
          ) : r.status === "void" ? (
            <span style={{ color: "var(--dim)" }} className="font-bold">VOID</span>
          ) : (
            <span className="text-[var(--dim)]">PENDING</span>
          )}
        </span>
      </div>
      <p className="text-xs text-[var(--dim)] mt-0.5 leading-snug">
        target {money(r.floorStrike)} · spot {money(r.spot)} · ask {cents(r.askDir)}
        {r.edge != null && <> · edge {(r.edge * 100).toFixed(1)}pts</>}
        {" · "}{r.status === "missed" ? (
          <span style={{ color: "var(--down)" }}>⚠ no minute-5 lock — excluded from record</span>
        ) : r.status === "void" ? (
          <span>market void or cancelled — excluded from record and audit checks</span>
        ) : r.trade ? (
          <>
            {r.fillStatus === "PARTIAL" ? `✓ partial $${r.stake.toFixed(2)} paper` : "✓ $5 paper"}{r.contracts != null && <> · {fmtContracts(r.contracts)} contracts</>}{r.fee != null && <> · fee ${r.fee.toFixed(2)}</>}{r.cost != null && <> · entry cost ${r.cost.toFixed(2)}</>}
            {r.fillStatus && <> · fill {r.fillStatus}{r.fillAskDepth != null && <> (depth {r.fillAskDepth.toFixed(2)})</>}</>}{" · "}{fmtPnl(r.pnl)}
          </>
        ) : r.fillStatus === "THIN" ? "✕ NO TRADE · thin book" : "✕ NO TRADE"}
        {r.flipRisk != null && <> · complement {r.flipRisk.toFixed(1)}%</>}
        {r.buyersPct != null && <> · buyers {r.buyersPct.toFixed(1)}% / sellers {r.sellersPct != null ? `${r.sellersPct.toFixed(1)}%` : "—"}</>}
        {r.expirationValue != null && <> · settled {money(r.expirationValue)}</>}
      </p>
      <LockReceiptLine receipt={r.lockReceipt} className="mt-0.5" />
    </div>
  );
});

function ShadowBadge() {
  return <span className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--dim)]">SHADOW · WEIGHT 0</span>;
}
function Note({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-[var(--dim)] leading-snug mt-2">{children}</p>;
}
function BigRead({ label, value, color, sub }: { label: string; value: string; color?: string; sub?: string }) {
  return (
    <div className="text-center py-2">
      <div className="text-[10px] tracking-[0.22em] text-[var(--dim)]">{label}</div>
      <div className="font-engraved text-4xl font-black mt-1" style={color ? { color } : undefined}>{value}</div>
      {sub && <p className="text-xs text-[var(--dim)] mt-1 leading-snug">{sub}</p>}
    </div>
  );
}


/* ---- Deep Think Quiet Zone (user threshold wired to the brain) ----
   The slider/toggle preference persists on this device and replaces the
   near-target distance in the live Quiet Zone read: near = |BTC - target|
   <= user $. The brain's chop / low-vol / low-edge inputs, the server cap (q.cap),
   and forced NO TRADE are unchanged. The canonical minute-5 recorded call,
   shadow log, and graded record are never rewritten by this preference —
   a LOCKED call always shows, even inside the zone. */
type QuietPref = { on: boolean; usd: number };
const QUIET_PREF_KEY = "kronos-quiet-zone-pref";
/* M18: Quiet counters are server-canonical; the old device-local
   localStorage counter is retired (never read/written). Only the
   display preference above stays on this device. */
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
  decision: { trade: boolean; edge: number | null; reason: string; askDir: number | null; contracts: number | null; fee: number | null; cost: number | null } | null;
};
function effectiveQuiet(d: State, pref: QuietPref): EffectiveQuiet | null {
  const brain = d.brain;
  if (!brain) return null;
  const q = brain.quiet;
  const nearUserZone = Math.abs(q.distUsd) <= pref.usd;
  /* M8: HMM underflow = chop unknown -> Quiet fail-closed WAIT; the
     device toggle cannot switch this canonical rule off. */
  const active = q.hmmUnderflow || (pref.on && (
    (nearUserZone && (q.chop === true || q.lowVol === true)) ||
    (q.chop === true && q.lowVol === true && q.lowEdge === true)
  ));
  const reasons: string[] = [];
  if (active && q.hmmUnderflow) {
    reasons.push("HMM underflow — chop unknown (null, not 0%); Quiet fail-closed WAIT, confidence capped, NO TRADE");
  }
  if (active) {
    if (nearUserZone) reasons.push(`Inside your $${pref.usd} quiet zone: BTC is $${Math.abs(q.distUsd).toFixed(2)} ${q.distUsd >= 0 ? "above" : "below"} target`);
    if (q.chop) reasons.push(`Chop: regime HMM chop posterior ${(q.chopPct ?? 0).toFixed(0)}% (≥45%)`);
    if (q.lowVol) reasons.push(`Low volatility: σ1m ${q.sigma1mPct.toFixed(3)}%/min (<0.035%) and 5m vol not expanding`);
    if (q.lowEdge) reasons.push(`Low edge: uncapped edge ${((q.edgeUncapped ?? 0) * 100).toFixed(1)}pts (<4.0pts required)`);
  }
  const probDir = active ? Math.min(brain.uncappedProbDir, q.cap) : brain.uncappedProbDir;
  const probUp = brain.direction === "UP" ? probDir : Math.round((100 - probDir) * 10) / 10;
  const askDir = d.decision?.askDir ?? q.askDir;
  /* H16: the server decision is canonical. The client never fabricates a
     $5 trade the server did not decide (it cannot see fill depth); the
     only client override is the user's own Quiet Zone forcing WAIT. */
  let decision: EffectiveQuiet["decision"] = null;
  if (active) {
    decision = {
      trade: false, askDir, contracts: null, fee: null, cost: null,
      edge: askDir != null ? probDir / 100 - askDir : null,
      reason: `${brain.wait.plainReason ?? `WAIT — BTC is inside your $${pref.usd} quiet zone, so this window is too close to risk $5 on. Confidence is capped at ${q.cap.toFixed(1)} and no paper trade is taken.`} Shadow would-call (weight 0): ${brain.wait.shadowWouldCall.direction} ${brain.wait.shadowWouldCall.probDir.toFixed(1)}% uncapped — it does not move the call or the $5 book. (Detail: ${reasons.join("; ")}. The server's canonical minute-5 decision is unchanged.)`,
    };
  } else if (d.decision) {
    decision = {
      trade: d.decision.trade, edge: d.decision.edge, askDir: d.decision.askDir,
      contracts: d.decision.contracts, fee: d.decision.fee, cost: d.decision.cost,
      reason: `Server decision: ${d.decision.reason}`,
    };
  } else {
    decision = { trade: false, edge: null, askDir, contracts: null, fee: null, cost: null,
      reason: "Server decision unavailable — NO TRADE (client does not fabricate a trade)" };
  }
  /* H17: prefer the brain's own flip field; it is the complement of
     confidence, and the UI labels it as such. */
  const flipRisk = active ? Math.round((100 - probDir) * 10) / 10 : (brain.uncappedFlipRisk ?? brain.flipRisk);
  return { active, nearUserZone, reasons, probDir, probUp, flipRisk, decision };
}

function QuietZoneCard({ d, pref, setPref, eff, counters }: {
  d: State; pref: QuietPref; setPref: (p: QuietPref) => void;
  eff: EffectiveQuiet | null; counters: State["quietCounters"];
}) {
  const [showInfo, setShowInfo] = useState(false);
  const brain = d.brain;
  const q = brain?.quiet;
  const distUsd = q?.distUsd ?? null;
  const status = !brain ? "UNAVAILABLE" : q?.hmmUnderflow ? "OBSERVING — HMM UNDERFLOW (FAIL-CLOSED)" : !pref.on ? "OFF — CALLING NORMALLY" : eff?.active ? "OBSERVING" : "CALLING NORMALLY";
  const liveLine = brain && distUsd != null
    ? `BTC is $${Math.abs(distUsd).toFixed(2)} ${distUsd >= 0 ? "above" : "below"} target, ${eff?.nearUserZone ? "inside" : "outside"} your $${pref.usd} quiet zone — ${eff?.active ? "observing" : "calling normally"}${pref.on ? "" : " (Quiet Zone off)"}.`
    : "Live BTC-vs-target reading unavailable — labeled, never invented.";
  return (
    <section id="kronos-quiet" aria-label="Deep Think Quiet Zone early mode" className="panel p-4 mt-3" style={{ scrollMarginTop: 16 }}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="panel-title" style={{ fontSize: 11, letterSpacing: "0.16em" }}>⧗ DEEP THINK · QUIET ZONE · EARLY MODE</h2>
        <div className="flex items-center gap-2">
          <button type="button" role="switch" aria-checked={pref.on} aria-label="Quiet Zone on or off"
            onClick={() => setPref({ ...pref, on: !pref.on })}
            className="flex items-center gap-2 rounded-full border px-3 py-2 min-h-12 text-sm font-bold"
            style={{
              borderColor: pref.on ? "var(--accent)" : "var(--border)",
              color: pref.on ? "var(--on-accent)" : "var(--dim)",
              background: pref.on ? "linear-gradient(90deg, var(--crimson), var(--accent))" : "var(--surface)",
            }}>
            <span>{pref.on ? "On" : "Off"}</span>
            <span aria-hidden className="inline-block w-8 h-4 rounded-full relative" style={{ background: "rgba(0,0,0,.45)" }}>
              <span className="absolute top-0.5 w-3 h-3 rounded-full" style={{ background: "#f0e2c8", left: pref.on ? 18 : 2, transition: "left .15s" }} />
            </span>
          </button>
          <button type="button" aria-label="About the Quiet Zone" aria-expanded={showInfo}
            onClick={() => setShowInfo(!showInfo)}
            className="w-12 h-12 shrink-0 rounded-full border border-[var(--accent)] text-[var(--accent)] font-bold">i</button>
        </div>
      </div>
      <p className="text-sm text-[var(--dim)] mt-2 text-center">Observing near the target</p>
      <div className="text-center py-1">
        <span className="font-engraved text-6xl font-black glow-gold" style={{ color: "var(--accent)" }}>${pref.usd}</span>
        <p className="text-sm mt-1">Kronos pick: <strong style={{ color: "var(--accent)" }}>$40</strong></p>
        <p className="text-xs text-[var(--dim)]">from the target, either side</p>
      </div>
      <label className="block mt-3">
        <span className="sr-only">Quiet Zone distance in dollars</span>
        <input type="range" min={1} max={100} step={1} value={pref.usd}
          aria-label="Quiet Zone distance in dollars"
          className="kronos-range w-full"
          onChange={(e) => setPref({ ...pref, usd: Number(e.target.value) })} />
      </label>
      <div className="relative h-5 text-[11px] text-[var(--dim)]" aria-hidden>
        {[1, 25, 40, 60, 100].map((v) => (
          <span key={v} className="absolute whitespace-nowrap"
            style={{ left: `${((v - 1) / 99) * 100}%`, transform: v === 1 ? "none" : v === 100 ? "translateX(-100%)" : "translateX(-50%)", color: v === 40 ? "var(--accent)" : undefined, fontWeight: v === 40 ? 700 : undefined }}>
            ${v}{v === 40 ? " pick" : ""}
          </span>
        ))}
      </div>
      <p className="mt-2 rounded border px-3 py-2 text-sm text-center leading-snug"
        style={{ borderColor: eff?.active ? "var(--crimson)" : "var(--border)", boxShadow: eff?.active ? "0 0 16px rgba(193,39,45,.35)" : undefined }}>
        {liveLine}
      </p>
      {eff?.active && eff.reasons.length > 0 && (
        <ul className="mt-2 space-y-1">
          {eff.reasons.map((r) => <li key={r} className="text-sm leading-snug">· {r}</li>)}
        </ul>
      )}
      {d.recorded && (
        <p className="mt-2 text-center text-sm font-bold" style={{ color: "var(--accent)" }}>
          ⧗ LOCKED — minute-5 call {d.recorded.direction} {d.recorded.probDir?.toFixed(1)} stands{d.recorded.trade ? " · $5 paper" : " · NO TRADE"}, even inside the zone.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2 mt-3">
        <div className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-2.5 text-center">
          <div className="text-[10px] tracking-[0.18em] text-[var(--dim)]">CALLS THIS WINDOW (SERVER)</div>
          <div className="text-2xl font-bold mt-0.5">{brain ? counters.calls : "—"}</div>
          {!brain && <div className="text-[10px] text-[var(--dim)]">UNAVAILABLE</div>}
        </div>
        <div className="rounded border border-[var(--border)] bg-[var(--surface)] px-2 py-2.5 text-center">
          <div className="text-[10px] tracking-[0.18em] text-[var(--dim)]">OBSERVING (SERVER)</div>
          <div className="text-2xl font-bold mt-0.5" style={{ color: eff?.active ? "var(--down)" : undefined }}>{brain ? counters.observing : "—"}</div>
          <div className="text-[10px] tracking-wider" style={{ color: eff?.active ? "var(--down)" : "var(--dim)" }}>{status}</div>
        </div>
      </div>
      <p className="text-xs text-[var(--dim)] leading-snug mt-3">
        Early mode waits while BTC is within ${pref.usd} of the target (with chop and/or low volatility, or chop + low vol + low edge),
        then calls again once price breaks away. Inside the zone confidence is capped at {q ? q.cap.toFixed(1) : "the server cap"} and NO TRADE is forced.
        A LOCKED minute-5 call always shows, even inside the zone. Paper only — exact probabilities, and the graded record is unchanged.
        Counters are server-canonical transitions of the brain's own Quiet state this window (validated, not device-counted; your slider does not rewrite them); unavailable is labeled, never invented.
        The server Quiet-counter pass runs every minute; a Quiet flip that starts and ends between passes can be missed — counters count observed transitions only.
      </p>
      {showInfo && (
        <p className="text-xs text-[var(--dim)] leading-snug mt-2 border-t border-[var(--border)] pt-2">
          Your $ replaces the near-target distance in the live read; the brain's chop (HMM ≥45%), low-vol (σ1m &lt;0.035%/min, 5m not expanding),
          and low-edge (&lt;4.0pts) logic is unchanged, and unavailable inputs never count toward entry. Toggling Off restores the uncapped live read
          and normal $5 discipline. Your preference is saved on this device. The canonical minute-5 recording, Quiet Zone shadow log, and record
          keep running on the brain's own rules and are never rewritten by the slider or toggle.
          HMM underflow (chop unknown, null not 0%) forces Quiet WAIT fail-closed and cannot be toggled off.
        </p>
      )}
    </section>
  );
}

/* ---- Notification alerts (Web Push via the browser's push service) ----
   The Space host serves only index.html at the document base and built files
   under ./assets/* (root manifest/sw.js 404). The manifest, icons, and service
   worker live under assets/pwa/ with content-hashed names (client/build.mjs).
   The worker's scope is its own directory, so the page is not controlled by
   it; push subscription goes through the registration returned by register()
   — never navigator.serviceWorker.ready, which would wait for a worker that
   covers the page and never resolve. */
type PushPrefs = { minute5: boolean; flip: boolean; quiet: boolean; tradeSettled: boolean; feedHealth: boolean };
const PUSH_DEFAULT_PREFS: PushPrefs = { minute5: true, flip: true, quiet: true, tradeSettled: true, feedHealth: true };
type PushStatus = NonNullable<ApiResponse<typeof api, "getPushStatus">["status"]>;
const PUSH_BLOCKED_TEXT = "Notifications are blocked for Kronos. Allow them in system settings (on iPhone: Settings ▸ Notifications ▸ Kronos), then try again.";
type PushEnv = "ok" | "unsupported" | "needs-install" | "in-iframe";
type PwaConfig = { swUrl: string; scope: string; iconUrl: string; openUrl: string };

function pushEnvironment(): PushEnv {
  const nav = navigator as Navigator & { standalone?: boolean };
  let framed = false;
  try { framed = window.self !== window.top; } catch { framed = true; }
  if (framed) return "in-iframe";
  const ua = nav.userAgent || "";
  const ios = /iPad|iPhone|iPod/.test(ua) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
  const standalone = (typeof window.matchMedia === "function" && window.matchMedia("(display-mode: standalone)").matches) || nav.standalone === true;
  return ios && !standalone ? "needs-install"
    : "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.isSecureContext
      ? "ok" : "unsupported";
}

function readPwaConfig(): PwaConfig | null {
  const cfg = window.__KRONOS_PWA__;
  if (!cfg) return null;
  const base = document.baseURI;
  return {
    swUrl: new URL(cfg.swUrl, base).href,
    scope: new URL(cfg.scope, base).href,
    iconUrl: new URL(cfg.iconUrl, base).href,
    openUrl: new URL("./", base).href,
  };
}

function b64urlToBytes(value: string): Uint8Array {
  const base64 = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function pushErrorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/permission|denied|notallowed/i.test(msg)) return PUSH_BLOCKED_TEXT;
  if (/active service worker|invalidstate/i.test(msg)) return "The service worker is not active yet. Wait a moment and tap Enable alerts again.";
  if (/secure context/i.test(msg)) return "Alerts need an HTTPS page.";
  return `Alerts could not be enabled: ${msg}`;
}

async function registerKronosWorker(
  cfg: PwaConfig, isCancelled?: () => boolean,
): Promise<ServiceWorkerRegistration> {
  const reg = await navigator.serviceWorker.register(cfg.swUrl, { scope: cfg.scope });
  const started = Date.now();
  while (!reg.active) {
    // M20: unmount cancels the activation poll instead of spinning 12s.
    if (isCancelled?.()) throw new Error("Service worker registration cancelled");
    if (Date.now() - started > 12_000) throw new Error("Service worker did not activate");
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  return reg;
}

// Per-device push owner token: issued by the server at registration, stored
// only on this device, required for prefs/snooze/mute/test/unsubscribe so
// the endpoint string alone does not authorize changes.
const PUSH_OWNER_TOKEN_KEY = "kronos-push-owner-token";
function readPushOwnerToken(): string | undefined {
  try { return localStorage.getItem(PUSH_OWNER_TOKEN_KEY) ?? undefined; } catch { return undefined; }
}
function storePushOwnerToken(token: string | null | undefined): void {
  try {
    if (token) localStorage.setItem(PUSH_OWNER_TOKEN_KEY, token);
    else localStorage.removeItem(PUSH_OWNER_TOKEN_KEY);
  } catch { /* storage unavailable: token lasts for this page only via refs */ }
}

function pushKeysOf(sub: PushSubscription): { p256dh: string; auth: string } {
  const keys = sub.toJSON().keys;
  return { p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" };
}

const ALERT_OPTIONS: { key: keyof PushPrefs; label: string; hint: string }[] = [
  { key: "minute5", label: "Minute-5 call lock", hint: "When the official call is recorded for a window." },
  { key: "tradeSettled", label: "Paper trade settled", hint: "When a locked $5 paper trade settles. Shows result and P&L." },
  { key: "flip", label: "Flip risk HIGH / SEVERE", hint: "When Flip Radar reaches High or Severe (from minute 5)." },
  { key: "quiet", label: "Quiet Zone on / off", hint: "When Quiet Zone turns on or clears (from minute 5). Capped at 2 alerts per window." },
  { key: "feedHealth", label: "Stale feed warning", hint: "When a critical feed has no good reading for 10+ minutes." },
];

function AlertsCard({ ticker, refreshSignal }: { ticker: string | null; refreshSignal?: string }) {
  const [env] = useState<PushEnv>(() => (typeof navigator === "undefined" ? "unsupported" : pushEnvironment()));
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof Notification === "undefined" ? "default" : Notification.permission);
  const [checked, setChecked] = useState(false);
  const [active, setActive] = useState(false);
  const [prefs, setPrefs] = useState<PushPrefs>(PUSH_DEFAULT_PREFS);
  const [deliveryStatus, setDeliveryStatus] = useState<PushStatus | null>(null);
  const [statusAsOf, setStatusAsOf] = useState<string | null>(null);
  useEffect(() => { if (deliveryStatus) setStatusAsOf(new Date().toISOString()); }, [deliveryStatus]);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const endpointRef = useRef<string | null>(null);
  const regRef = useRef<ServiceWorkerRegistration | null>(null);
  const keyRef = useRef<string | null>(null);
  // M20: config is read once in a state initializer, never by mutating a
  // ref during render.
  const [cfg] = useState<PwaConfig | null>(() =>
    typeof window === "undefined" ? null : readPwaConfig());
  // M20: synchronous busy guard — React state alone races rapid taps
  // (toggle/snooze/mute checked `busy` but never set it). acquireBusy
  // returns a release token; only the holder may release.
  const busyRef = useRef(false);
  const acquireBusy = (): (() => void) | null => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(true);
    return () => { busyRef.current = false; setBusy(false); };
  };

  useEffect(() => {
    let cancelled = false;
    const finish = () => {
      if (cancelled) return;
      setPermission(typeof Notification === "undefined" ? "default" : Notification.permission);
      setChecked(true);
    };
    if (env !== "ok") { setChecked(true); return; }

    if (!cfg) { setChecked(true); setError("Alert config missing — rebuild the client bundle."); return; }
    void (async () => {
      try {
        // Register and prefetch the VAPID key on mount so enable() can call
        // pushManager.subscribe() right after the permission gesture resolves.
        const [reg, keyRes] = await Promise.all([
          registerKronosWorker(cfg, () => cancelled),
          api.getPushKey({}).catch(() => null),
        ]);
        regRef.current = reg;
        if (keyRes) keyRef.current = keyRes.publicKey;
        const sub = await reg.pushManager.getSubscription();
        if (cancelled) return;
        if (sub && Notification.permission === "granted") {
          const keys = pushKeysOf(sub);
          if (keys.p256dh && keys.auth) {
            const res = await api.subscribePush({
              endpoint: sub.endpoint, p256dh: keys.p256dh, auth: keys.auth,
              openUrl: cfg.openUrl, iconUrl: cfg.iconUrl,
              ownerToken: readPushOwnerToken(),
            });
            if (cancelled) return;
            if (res.ok) {
              storePushOwnerToken(res.ownerToken);
              endpointRef.current = sub.endpoint;
              setActive(true);
              setPrefs(res.prefs);
              setDeliveryStatus(res.status ?? null);
            } else {
              setError("This device's alert registration was rejected. Turn alerts off, then on again to re-register this device.");
            }
          }
        }
      } catch (e) {
        if (!cancelled) setError(pushErrorText(e));
      } finally {
        finish();
      }
    })();
    return () => { cancelled = true; };
  }, [env, cfg]);

  /* M20: OS permission can change while the page is open (system settings).
     Re-read it on focus/visibility return, on the Permissions API change
     event where available, and on each app-poll refresh signal. */
  useEffect(() => {
    const reread = () => {
      if (typeof Notification !== "undefined") setPermission(Notification.permission);
    };
    const onVisible = () => { if (document.visibilityState === "visible") reread(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", reread);
    let permStatus: PermissionStatus | null = null;
    let cancelled = false;
    try {
      void navigator.permissions?.query({ name: "notifications" as PermissionName })
        .then((status) => {
          if (cancelled) return;
          permStatus = status;
          status.onchange = reread;
        })
        .catch(() => undefined);
    } catch { /* Permissions API unavailable (iOS Safari) — focus re-read covers it */ }
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", reread);
      if (permStatus) permStatus.onchange = null;
    };
  }, []);
  useEffect(() => {
    if (typeof Notification !== "undefined") setPermission(Notification.permission);
  }, [refreshSignal]);

  /* H20: delivery status refreshes when the app poll sees a new window or
     grading (refreshSignal), not only on mount. */
  const firstSignal = useRef(true);
  useEffect(() => {
    if (firstSignal.current) { firstSignal.current = false; return; }
    const endpoint = endpointRef.current;

    if (!endpoint || !cfg || !active) return;
    let cancelled = false;
    void (async () => {
      try {
        const reg = regRef.current ?? await navigator.serviceWorker.getRegistration(cfg.scope);
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        if (!sub || cancelled) return;
        const keys = pushKeysOf(sub);
        if (!keys.p256dh || !keys.auth) return;
        const res = await api.subscribePush({
          endpoint: sub.endpoint, p256dh: keys.p256dh, auth: keys.auth,
          openUrl: cfg.openUrl, iconUrl: cfg.iconUrl,
        });
        if (!cancelled && res.ok) { setPrefs(res.prefs); setDeliveryStatus(res.status ?? null); }
      } catch { /* keep last status; as-of label shows its age */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshSignal]);

  const enable = async () => {
    if (env !== "ok" || !cfg) return;
    const release = acquireBusy();
    if (!release) return;
    setError(null); setNote(null);
    try {
      // First call in the tap handler: iOS requires a user gesture for the prompt.
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") {
        setError(perm === "denied"
          ? PUSH_BLOCKED_TEXT
          : "Notification permission was not given. Tap Enable alerts again and choose Allow.");
        return;
      }
      const publicKey = keyRef.current ?? (await api.getPushKey({})).publicKey;
      keyRef.current = publicKey;
      const keyBytes = b64urlToBytes(publicKey);
      const reg = regRef.current ?? await registerKronosWorker(cfg);
      regRef.current = reg;
      let sub = await reg.pushManager.getSubscription();
      if (sub) {
        const current = sub.options?.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
        if (current && !bytesEqual(current, keyBytes)) {
          await api.unsubscribePush({ endpoint: sub.endpoint, ownerToken: readPushOwnerToken() }).catch(() => undefined);
          await sub.unsubscribe();
          storePushOwnerToken(null);
          sub = null;
        }
      }
      if (!sub) {
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes });
      }
      const keys = pushKeysOf(sub);
      if (!keys.p256dh || !keys.auth) throw new Error("Push subscription did not return encryption keys");
      const res = await api.subscribePush({
        endpoint: sub.endpoint, p256dh: keys.p256dh, auth: keys.auth,
        openUrl: cfg.openUrl, iconUrl: cfg.iconUrl,
        ownerToken: readPushOwnerToken(),
      });
      if (!res.ok) throw new Error("The Space did not accept this subscription. Turn alerts off, then on again to re-register this device.");
      storePushOwnerToken(res.ownerToken);
      endpointRef.current = sub.endpoint;
      setActive(true);
      setPrefs(res.prefs);
      setDeliveryStatus(res.status ?? null);
      setNote("Alerts are on for this device.");
    } catch (e) {
      setError(pushErrorText(e));
    } finally {
      release();
    }
  };

  const disable = async () => {
    const release = acquireBusy();
    if (!release) return;
    setError(null); setNote(null);
    try {

      const known = endpointRef.current;
      if (cfg) {
        const reg = regRef.current ?? await navigator.serviceWorker.getRegistration(cfg.scope);
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        if (sub) {
          await api.unsubscribePush({ endpoint: sub.endpoint, ownerToken: readPushOwnerToken() }).catch(() => undefined);
          await sub.unsubscribe();
        }
      }
      if (known) await api.unsubscribePush({ endpoint: known, ownerToken: readPushOwnerToken() }).catch(() => undefined);
      storePushOwnerToken(null);
      endpointRef.current = null;
      setActive(false);
      setDeliveryStatus(null);
      setNote("Alerts are off for this device.");
    } catch (e) {
      setError(pushErrorText(e));
    } finally {
      release();
    }
  };

  const togglePref = async (key: keyof PushPrefs) => {
    const release = acquireBusy();
    if (!release) return;
    const prev = prefs;
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    setError(null);
    const endpoint = endpointRef.current;
    if (!endpoint) { setPrefs(prev); release(); return; }
    try {
      const res = await api.updatePushPrefs({ endpoint, prefs: next, ownerToken: readPushOwnerToken() });
      if (!res.ok) {
        setPrefs(prev);
        setError("This device's subscription was not found on the Space. Turn alerts off, then on again.");
        return;
      }
      setPrefs(res.prefs);
      if (res.status) setDeliveryStatus(res.status);
    } catch (e) {
      // Revert only this toggle's optimistic value; the busy guard means
      // no later toggle can have overwritten prefs in the meantime.
      setPrefs(prev);
      setError(pushErrorText(e));
    } finally {
      release();
    }
  };

  const snooze = async (minutes: number) => {
    const endpoint = endpointRef.current;
    if (!endpoint) return;
    const release = acquireBusy();
    if (!release) return;
    setError(null); setNote(null);
    try {
      const res = await api.snoozePush({ endpoint, minutes, ownerToken: readPushOwnerToken() });
      if (!res.ok) {
        setError("This device's subscription was not found on the Space. Turn alerts off, then on again.");
        return;
      }
      setDeliveryStatus(res.status);
      setNote(minutes > 0 ? `All alerts paused for ${minutes >= 60 ? `${minutes / 60}h` : `${minutes}m`}.` : "Snooze cleared.");
    } catch (e) {
      setError(pushErrorText(e));
    } finally {
      release();
    }
  };

  const muteWindow = async () => {
    const endpoint = endpointRef.current;
    if (!endpoint || !ticker) return;
    const release = acquireBusy();
    if (!release) return;
    const mute = deliveryStatus?.mutedTicker !== ticker;
    setError(null); setNote(null);
    try {
      const res = await api.mutePushWindow({ endpoint, ticker: mute ? ticker : "", ownerToken: readPushOwnerToken() });
      if (!res.ok) {
        setError("This device's subscription was not found on the Space. Turn alerts off, then on again.");
        return;
      }
      setDeliveryStatus(res.status);
      setNote(mute ? `Window alerts muted for ${ticker}.` : "Window mute cleared.");
    } catch (e) {
      setError(pushErrorText(e));
    } finally {
      release();
    }
  };

  const sendTest = async () => {
    if (testing) return;
    const endpoint = endpointRef.current;
    if (!endpoint) {
      setError("This device's subscription was not found. Turn alerts off, then on again.");
      return;
    }
    const release = acquireBusy();
    if (!release) return;
    setError(null); setNote(null);
    setTesting(true);
    try {
      const res = await api.sendTestPush({ endpoint, ownerToken: readPushOwnerToken() });
      if (res.status) setDeliveryStatus(res.status);
      if (res.ok) setNote(res.message); else setError(res.message);
    } catch (e) {
      setError(pushErrorText(e));
    } finally {
      setTesting(false);
      release();
    }
  };

  const isOn = active && permission === "granted";
  const snoozeMs = deliveryStatus?.snoozeUntil ? new Date(deliveryStatus.snoozeUntil).getTime() : 0;
  const snoozed = snoozeMs > Date.now();
  const muted = !!ticker && deliveryStatus?.mutedTicker === ticker;
  const status = env === "needs-install" ? "ADD TO HOME SCREEN"
    : env === "in-iframe" ? "OPEN FULL PAGE"
    : env === "unsupported" ? "NOT SUPPORTED"
    : !checked ? "CHECKING…"
    : isOn ? "ON"
    : permission === "denied" ? "BLOCKED" : "OFF";

  return (
    <section id="kronos-alerts" aria-label="Notification alerts" className="panel p-4 mt-3" style={{ scrollMarginTop: 16 }}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="panel-title" style={{ fontSize: 11, letterSpacing: "0.16em" }}>⧗ ALERTS · THIS DEVICE</h2>
        <span className="text-xs" style={{ color: isOn ? "var(--up)" : permission === "denied" ? "var(--down)" : "var(--dim)" }}>{status}</span>
      </div>
      {env === "needs-install" && (
        <p className="text-sm mt-2 leading-snug">
          On iPhone and iPad, alerts need the Home Screen app. Open Kronos in Safari, tap <strong>Share</strong> → <strong>Add to Home Screen</strong>, then open Kronos from its icon and turn alerts on here. Web Push on iPhone needs iOS 16.4 or newer.
        </p>
      )}
      {env === "in-iframe" && (
        <p className="text-sm mt-2 leading-snug">
          Alerts cannot be enabled inside an embedded view. Open the Kronos page directly in Safari (on iPhone or iPad, the Home Screen app) and turn alerts on there.
        </p>
      )}
      {env === "unsupported" && (
        <p className="text-sm mt-2 leading-snug">
          This browser does not support Web Push alerts. On iPhone and iPad, use Safari, add Kronos to your Home Screen, and open it from the icon (iOS 16.4 or newer).
        </p>
      )}
      {env === "ok" && (
        <>
          {!checked ? (
            <p className="text-sm text-[var(--dim)] mt-2">Checking this device…</p>
          ) : isOn ? (
            <>
              <p className="text-sm text-[var(--dim)] mt-2 leading-snug">Alerts are on for this device. Choose what sends a notification:</p>
              <div className="mt-2 space-y-1.5" role="group" aria-label="Alert types">
                {ALERT_OPTIONS.map((opt) => (
                  <button key={opt.key} type="button" role="switch" aria-checked={prefs[opt.key]} aria-label={opt.label}
                    disabled={busy} onClick={() => void togglePref(opt.key)}
                    className="w-full min-h-12 flex items-center justify-between gap-3 rounded px-3 py-2 text-left border"
                    style={{ borderColor: prefs[opt.key] ? "var(--accent)" : "var(--border)", background: "var(--surface)" }}>
                    <span>
                      <span className="block text-sm font-bold">{opt.label}</span>
                      <span className="block text-xs text-[var(--dim)] leading-snug">{opt.hint}</span>
                    </span>
                    <span aria-hidden className="inline-block w-9 h-5 shrink-0 rounded-full relative"
                      style={{ background: prefs[opt.key] ? "var(--accent)" : "rgba(0,0,0,.45)", border: "1px solid var(--border)" }}>
                      <span className="absolute top-0.5 w-4 h-4 rounded-full"
                        style={{ background: prefs[opt.key] ? "var(--on-accent)" : "var(--dim)", left: prefs[opt.key] ? 18 : 2, transition: "left .15s" }} />
                    </span>
                  </button>
                ))}
              </div>
              <div className="mt-3 rounded border border-[var(--border)] px-3 py-2.5" aria-label="Push delivery status">
                <p className="text-[10px] tracking-[0.16em] text-[var(--dim)] font-bold">DELIVERY STATUS{statusAsOf ? ` · AS OF ${new Date(statusAsOf).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", second: "2-digit" })} ET` : ""}</p>
                {deliveryStatus?.lastDelivery ? (
                  <p className="text-xs mt-1 leading-snug">
                    Last send: <strong style={{ color: deliveryStatus.lastDelivery.ok ? "var(--up)" : "var(--down)" }}>{deliveryStatus.lastDelivery.ok ? "accepted" : "failed"}</strong>
                    {" · "}{deliveryStatus.lastDelivery.kind ?? "alert"}
                    {" · "}{etDateTime(deliveryStatus.lastDelivery.at)} ET
                    {deliveryStatus.lastDelivery.status > 0 && <> · HTTP {deliveryStatus.lastDelivery.status}</>}
                    {deliveryStatus.lastDelivery.error && <> · {deliveryStatus.lastDelivery.error}</>}
                  </p>
                ) : (
                  <p className="text-xs text-[var(--dim)] mt-1 leading-snug">No send recorded yet. Use “Send test alert” to check this device.</p>
                )}
                <p className="text-[11px] text-[var(--dim)] mt-1 leading-snug">A failed send is retried once, then saved here. Test alerts ignore snooze and mute.</p>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void sendTest()} disabled={busy || testing}
                  className="px-4 py-2 min-h-12 rounded border text-sm font-semibold disabled:opacity-50"
                  style={{ borderColor: "var(--accent)", color: "var(--accent)" }}>
                  {testing ? "Sending…" : "Send test alert"}
                </button>
                <button type="button" onClick={() => void disable()} disabled={busy || testing}
                  className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold disabled:opacity-50">
                  {busy ? "Working…" : "Turn off alerts"}
                </button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2" aria-label="Snooze and mute alerts">
                {snoozed ? (
                  <button type="button" onClick={() => void snooze(0)} disabled={busy || testing}
                    className="px-3 py-2 min-h-12 rounded border text-xs font-semibold disabled:opacity-50"
                    style={{ borderColor: "var(--accent)", color: "var(--accent)" }}>
                    Clear snooze
                  </button>
                ) : (
                  <>
                    <button type="button" onClick={() => void snooze(60)} disabled={busy || testing}
                      className="px-3 py-2 min-h-12 rounded border border-[var(--border)] text-xs font-semibold disabled:opacity-50">
                      Snooze 1h
                    </button>
                    <button type="button" onClick={() => void snooze(240)} disabled={busy || testing}
                      className="px-3 py-2 min-h-12 rounded border border-[var(--border)] text-xs font-semibold disabled:opacity-50">
                      Snooze 4h
                    </button>
                  </>
                )}
                {ticker && (
                  <button type="button" onClick={() => void muteWindow()} disabled={busy || testing}
                    className="px-3 py-2 min-h-12 rounded border text-xs font-semibold disabled:opacity-50"
                    style={{ borderColor: muted ? "var(--accent)" : "var(--border)", color: muted ? "var(--accent)" : undefined }}>
                    {muted ? `Unmute ${ticker}` : `Mute ${ticker}`}
                  </button>
                )}
              </div>
              {snoozed && deliveryStatus?.snoozeUntil && (
                <p className="text-xs mt-1 leading-snug" style={{ color: "var(--accent)" }}>All alerts are paused until {etDateTime(deliveryStatus.snoozeUntil)} ET.</p>
              )}
              {muted && ticker && (
                <p className="text-xs mt-1 leading-snug" style={{ color: "var(--accent)" }}>{ticker} live alerts and its settlement alert are muted on this device.</p>
              )}
              <p className="text-xs text-[var(--dim)] leading-snug mt-2">
                Send test alert sends one notification to this device only. It is not a live call alert.
              </p>
            </>
          ) : (
            <>
              <p className="text-sm text-[var(--dim)] mt-2 leading-snug">
                Get a notification for the minute-5 call lock, settled $5 paper trades with result and P&L, Flip Radar at High or Severe, Quiet Zone turning on or off, and stale critical feeds. You can snooze all alerts or mute the current window after enabling. Web Push — no extra account or service to sign up for. On iPhone and iPad, add Kronos to your Home Screen first; alerts need iOS 16.4 or newer.
              </p>
              {permission === "denied" && (
                <p className="text-sm mt-2 leading-snug" style={{ color: "var(--down)" }}>{PUSH_BLOCKED_TEXT}</p>
              )}
              <button type="button" onClick={() => void enable()} disabled={busy}
                className="mt-3 px-5 py-2 min-h-12 rounded border font-bold text-sm disabled:opacity-50"
                style={{ borderColor: "var(--accent)", color: "var(--on-accent)", background: "linear-gradient(90deg, var(--crimson), var(--accent))" }}>
                {busy ? "Connecting…" : "Enable alerts"}
              </button>
            </>
          )}
          {note && <p className="text-xs text-[var(--dim)] mt-2">{note}</p>}
          {error && <p role="alert" className="text-sm mt-2 leading-snug" style={{ color: "var(--down)" }}>{error}</p>}
          <p className="text-xs text-[var(--dim)] leading-snug mt-3">
            Paper only. Alerts are sent when Kronos records a call, reads a live change (minute 5 through the window close), or settles a locked paper trade. If the Space is offline, nothing is sent. After enabling, the iPhone Home Screen app shows alerts while it is closed.
          </p>
        </>
      )}
    </section>
  );
}

// ---------- Discord webhook alerts (device-local) ----------
// Same behavior as the static-preview build: the webhook URL is stored only
// on this device (localStorage, password input, never embedded in the bundle
// or sent to the Kronos server), and the minute-5 call is posted while this
// page is open. Closed-page alerts need the server (Web Push above).
const DISCORD_PREF_KEY = "kronos-discord-alerts";
const DISCORD_SENT_KEY = "kronos-discord-sent";
type DiscordPref = { enabled: boolean; webhook: string };

function readDiscordPref(): DiscordPref {
  try {
    const parsed = JSON.parse(localStorage.getItem(DISCORD_PREF_KEY) || "{}") as Partial<DiscordPref>;
    return {
      enabled: parsed.enabled === true,
      webhook: typeof parsed.webhook === "string" ? parsed.webhook : "",
    };
  } catch {
    return { enabled: false, webhook: "" };
  }
}

function validDiscordWebhook(value: string): boolean {
  return /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(value.trim());
}

async function sendDiscord(webhook: string, content: string): Promise<void> {
  const res = await fetch(webhook.trim(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content: content.slice(0, 1900) }),
  });
  if (!res.ok) throw new Error(`Discord ${res.status}`);
}

function DiscordAlertsCard({ win, recorded }: {
  win: State["window"];
  recorded: State["recorded"];
}) {
  const [pref, setPref] = useState<DiscordPref>(() =>
    typeof localStorage === "undefined" ? { enabled: false, webhook: "" } : readDiscordPref());
  const [note, setNote] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const save = (next: DiscordPref) => {
    setPref(next);
    try { localStorage.setItem(DISCORD_PREF_KEY, JSON.stringify(next)); } catch { /* session only */ }
  };

  // Minute-5 alert while the page is open: once per window ticker, only for
  // the recorded call (never a live preview read).
  useEffect(() => {
    if (!pref.enabled || !validDiscordWebhook(pref.webhook) || !win || !recorded?.direction) return;
    let sent: string[] = [];
    try {
      const parsed = JSON.parse(localStorage.getItem(DISCORD_SENT_KEY) || "[]") as unknown;
      if (Array.isArray(parsed)) sent = parsed.filter((t): t is string => typeof t === "string");
    } catch { /* fresh list */ }
    if (sent.includes(win.ticker)) return;
    const side = recorded.direction === "UP" ? "▲ UP" : "▼ DOWN";
    const prob = recorded.probDir != null ? ` ${recorded.probDir.toFixed(1)}%` : "";
    const outcome = recorded.trade ? "$5 paper trade" : "NO TRADE";
    const content = `⏱️ KRONOS minute-5 — ${etTime(win.openTime)}–${etTime(win.closeTime)} ET · ${side}${prob} · ${outcome} · Paper only.`;
    let cancelled = false;
    void sendDiscord(pref.webhook, content)
      .then(() => {
        if (cancelled) return;
        try {
          localStorage.setItem(DISCORD_SENT_KEY, JSON.stringify([...sent, win.ticker].slice(-50)));
        } catch { /* dedupe best effort */ }
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [pref.enabled, pref.webhook, win, recorded]);

  const sendTest = async () => {
    if (!validDiscordWebhook(pref.webhook)) {
      setNote("Enter a valid Discord webhook URL first.");
      return;
    }
    setSending(true);
    setNote("Sending test…");
    try {
      await sendDiscord(pref.webhook, "⏱️ KRONOS test alert — Discord alerts connected. Paper only.");
      setNote("✓ Test sent to Discord.");
    } catch (e) {
      setNote(`Test failed: ${e instanceof Error ? e.message : "network error"}`);
    } finally {
      setSending(false);
    }
  };

  return (
    <section id="kronos-discord" aria-label="Discord alerts" className="panel p-4 mt-3" style={{ scrollMarginTop: 16 }}>
      <h2 className="panel-title" style={{ fontSize: 11, letterSpacing: "0.16em" }}>DISCORD ALERTS</h2>
      <p className="text-sm mt-2 leading-snug">
        Minute-5 Kronos call to your Discord channel while this page is open. Webhook is stored only on this device. Closed-page alerts need a server.
      </p>
      <label className="block mt-3 text-xs font-bold">
        Discord webhook URL
        <input
          type="password"
          autoComplete="off"
          value={pref.webhook}
          onChange={(e) => save({ ...pref, webhook: e.target.value })}
          placeholder="https://discord.com/api/webhooks/…"
          className="mt-1 block w-full min-h-12 px-3 rounded border border-[var(--border)] bg-transparent text-sm font-normal"
        />
      </label>
      <label className="mt-3 flex items-center gap-3 text-sm min-h-12">
        <input
          type="checkbox"
          checked={pref.enabled}
          onChange={(e) => save({ ...pref, enabled: e.target.checked })}
          className="h-5 w-5"
        />
        Send the minute-5 call to Discord while this page is open
      </label>
      <div className="mt-2 flex gap-2 flex-wrap">
        <button type="button" onClick={() => void sendTest()} disabled={sending}
          className="px-4 py-2 min-h-12 rounded border border-[var(--border)] font-bold text-sm disabled:opacity-50">
          {sending ? "Sending…" : "Send test"}
        </button>
        {pref.webhook && (
          <button type="button" onClick={() => { save({ enabled: false, webhook: "" }); setNote("Webhook cleared from this device."); }}
            className="px-4 py-2 min-h-12 rounded border border-[var(--border)] font-bold text-sm">
            Clear
          </button>
        )}
      </div>
      {note && <p className="text-xs text-[var(--dim)] mt-2">{note}</p>}
    </section>
  );
}

const EvidencePanel = memo(function EvidencePanel({ d }: { d: State }) {
  const ev = d.evidence;
  const ec = ev.edgeConfidence;
  const fh = d.feedHealth;
  const pct = (v: number | null) => v == null ? "—" : `${v.toFixed(1)}%`;
  const brier = (v: number | null) => v == null ? "—" : v.toFixed(3);
  const pts = (v: number | null) => v == null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)} pts`;
  const verdictColor = (v: string) => v === "ahead" ? "var(--up)" : v === "behind" ? "var(--down)" : "var(--dim)";
  const verdictText = (v: string) => v === "ahead" ? "Kronos ahead" : v === "behind" ? "Kronos behind" : v === "low n" ? `low n (need ${ec.minSample})` : "not clear yet";
  return (
    <section id="kronos-evidence" aria-label="Feed health and evidence scorecards" className="panel p-4 mt-3" style={{ scrollMarginTop: 16 }}>
      <h2 className="panel-title">◈ FEED HEALTH · EVIDENCE SCORECARDS</h2>

      <div className="mt-3">
        <h3 className="text-[11px] tracking-[0.16em] font-bold text-[var(--accent)]">FEED HEALTH</h3>
        <p className="text-xs text-[var(--dim)] mt-1 leading-snug">
          {fh.rows.length} feeds tracked · {fh.staleCount} stale. A critical feed is stale when it has no good reading for {fh.staleAfterMinutes} min; dependent factors show UNAVAILABLE and weight 0.
        </p>
        <div className="mt-1">
          {fh.rows.map((f) => (
            <div key={f.key} className="py-2 border-b border-[var(--border)]">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="text-sm font-semibold">{f.name}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--dim)]">{f.critical ? "CRITICAL" : "OPTIONAL"}</span>
                {f.stale ? (
                  <span className="text-xs font-bold" style={{ color: "var(--down)" }}>⚠ STALE{f.staleForSec != null ? ` ${Math.round(f.staleForSec / 60)}m` : ""}</span>
                ) : f.consecutiveFailures > 0 ? (
                  <span className="text-xs font-bold" style={{ color: "var(--accent)" }}>FAILING ×{f.consecutiveFailures}</span>
                ) : (
                  <span className="text-xs font-bold" style={{ color: "var(--up)" }}>OK</span>
                )}
                <span className="ml-auto text-xs text-[var(--dim)]">
                  error rate {f.errorRatePct != null ? `${f.errorRatePct.toFixed(1)}%` : "—"} ({f.failures}/{f.checks})
                </span>
              </div>
              <p className="text-xs text-[var(--dim)] mt-0.5 leading-snug">
                last good {f.lastOkAt ? `${etDateTime(f.lastOkAt)} ET` : "never"}
                {f.failingSince ? ` · failing since ${etDateTime(f.failingSince)} ET` : ""}
                {f.lastError ? ` · last error: ${f.lastError}` : ""}
              </p>
              {f.stale && f.lastZeroReason && (
                <p className="text-xs mt-0.5 leading-snug" style={{ color: "var(--down)" }}>{f.lastZeroReason}</p>
              )}
            </div>
          ))}
        </div>
        {fh.rows.length === 0 && <Note>No feed checks recorded yet. The next live refresh writes them.</Note>}
      </div>

      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <h3 className="text-[11px] tracking-[0.16em] font-bold text-[var(--accent)]">CALIBRATION · UNCERTAINTY SCORECARD</h3>
        <p className="text-xs text-[var(--dim)] mt-1 leading-snug">
          {ev.totalGraded} graded windows · minimum {ev.calibrationMinSample} per band · Wilson 95% interval · retired extreme-v2 rows excluded ({ev.excludedRetired}). Bands need enough data before a verdict.
          Caveat: bands use displayed (Quiet-capped) confidence, so Quiet calls pile into the 50–60% band at the cap — that band mixes capped and uncapped calls.
        </p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-xs" aria-label="Calibration by confidence band">
            <thead><tr className="text-[var(--dim)] text-left"><th>Band</th><th>n</th><th>Predicted</th><th>Actual</th><th>95% CI</th></tr></thead>
            <tbody>
              {ev.calibration.map((b) => (
                <tr key={b.label} className="border-t border-[var(--border)]">
                  <td className="py-1.5">{b.label}{!b.enoughData && <span className="text-[var(--dim)]"> · low n</span>}</td>
                  <td>{b.n}</td>
                  <td>{pct(b.predictedPct)}</td>
                  <td>{pct(b.actualPct)}</td>
                  <td>{b.ciLowPct == null || b.ciHighPct == null ? "—" : `${b.ciLowPct.toFixed(1)}–${b.ciHighPct.toFixed(1)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <h3 className="text-[11px] tracking-[0.16em] font-bold text-[var(--accent)]">BRAIN VS MARKET · HEAD TO HEAD</h3>
        <p className="text-xs text-[var(--dim)] mt-1 leading-snug">
          Not an independent comparison: factor 16 (Prediction-market gap) reads the Kalshi market price into the brain,
          so the brain contains market input. Kronos is not market-blind.
          Market Brier uses the market midpoint — no spread, no fees, not a tradable price.
          Paired windows are a selected subset; checkpoint reads are post-hoc looks, not pre-registered tests.
        </p>
        <p className="text-sm mt-1 leading-snug">
          n={ev.headToHead.n} · brain Brier <strong>{brier(ev.headToHead.brainBrier)}</strong> · market Brier <strong>{brier(ev.headToHead.marketBrier)}</strong>
          {ev.headToHead.brainMinusMarket != null && <> · brain − market <strong style={{ color: ev.headToHead.brainMinusMarket <= 0 ? "var(--up)" : "var(--down)" }}>{ev.headToHead.brainMinusMarket >= 0 ? "+" : ""}{ev.headToHead.brainMinusMarket.toFixed(3)}</strong></>}
          {" · "}checkpoint: <strong>{ev.headToHead.checkpoint}</strong>
        </p>
      </div>

      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <h3 className="text-[11px] tracking-[0.16em] font-bold text-[var(--accent)]">EDGE CONFIDENCE · VS SIMPLE BASELINES</h3>
        <p className="text-sm mt-1 leading-snug">
          n={ec.n} paired graded windows · Kronos hit rate <strong>{pct(ec.kronosAccuracyPct)}</strong>
          {" · "}{ec.minSample}+ paired windows before a verdict · required N = total paired windows for {ec.powerPct}% power at the edge seen now.
          Caveat: pairing selects windows with complete data (skipped windows could read differently), and required N is post-hoc at the observed edge — optimistic, not proof.
        </p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-xs" aria-label="Edge confidence against market favorite, always UP, coin flip, and momentum">
            <thead>
              <tr className="text-[var(--dim)] text-left">
                <th>Baseline</th><th>Hit rate</th><th>Gap</th><th>95% range</th><th>N needed</th><th>Verdict</th>
              </tr>
            </thead>
            <tbody>
              {ec.baselines.map((b) => (
                <tr key={b.key} className="border-t border-[var(--border)] align-top">
                  <td className="py-1.5 pr-2">
                    <div className="font-semibold">{b.name}</div>
                    <div className="text-[10px] text-[var(--dim)] leading-snug">{b.description}</div>
                  </td>
                  <td>{pct(b.accuracyPct)}</td>
                  <td style={{ color: b.gapPct == null ? undefined : b.gapPct > 0 ? "var(--up)" : b.gapPct < 0 ? "var(--down)" : undefined }}>{pts(b.gapPct)}</td>
                  <td>{b.ciLowPct == null || b.ciHighPct == null ? "—" : `${b.ciLowPct.toFixed(1)} to ${b.ciHighPct.toFixed(1)} pts`}</td>
                  <td>
                    {b.requiredN == null ? "—" : <>{b.requiredN.toLocaleString()}{b.requiredN > ec.n && <span className="text-[var(--dim)]"> ({b.requiredN - ec.n} more)</span>}</>}
                  </td>
                  <td style={{ color: verdictColor(b.verdict) }}>{verdictText(b.verdict)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Note>{ec.note}</Note>
      </div>

      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <h3 className="text-[11px] tracking-[0.16em] font-bold text-[var(--accent)]">FACTOR SCOREBOARD</h3>
        <p className="text-xs text-[var(--dim)] mt-1 leading-snug">
          Parsed from stored factor snapshots on graded windows. High weight = weight ≥ {ev.highWeightPct}%. No single-window factor is a verdict.
          Factor Brier is a diagnostic only: the score-to-probability map is arbitrary and miscalibrated by construction, so it is not comparable to brain/market Brier. High-weight rows are a selected subset.
        </p>
        <div className="mt-2">
          {ev.factors.map((f) => (
            <div key={f.rank} className="py-2 border-b border-[var(--border)]">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="text-xs text-[var(--accent)] w-6 shrink-0">#{f.rank}</span>
                <span className="text-sm flex-1 leading-tight">{f.name}</span>
                <span className="text-xs text-[var(--dim)]">n {f.gradedN} · avail {pct(f.availabilityPct)} · avg w {pct(f.avgWeightPct)}</span>
              </div>
              <p className="text-xs text-[var(--dim)] ml-8 mt-0.5 leading-snug">
                decided {f.decidedN} · hits {f.hits} · hit rate {pct(f.hitRatePct)} · Brier {brier(f.brier)}
                {" · "}high-weight n {f.highWeightN} · hit rate {pct(f.highWeightHitRatePct)} · Brier {brier(f.highWeightBrier)}
              </p>
            </div>
          ))}
        </div>
        <Note>{ev.note}</Note>
      </div>
    </section>
  );
});

/* ---- Menu sheet (Prophet-style, red/gold) ---- */
const MENU_ITEMS = [
  { id: "call", label: "Call", icon: "⧗" },
  { id: "chart", label: "Chart", icon: "▦" },
  { id: "brain", label: "Brain", icon: "◉" },
  { id: "radar", label: "Radar", icon: "◎" },
  { id: "record", label: "Record", icon: "☰" },
  { id: "audit", label: "History · Audit", icon: "▤" },
  { id: "evidence", label: "Evidence", icon: "◈" },
  { id: "more", label: "More", icon: "…" },
] as const;
type MenuId = (typeof MENU_ITEMS)[number]["id"];
function MenuSheet({ open, selected, onClose, onSelect }: {
  open: boolean; selected: MenuId; onClose: () => void; onSelect: (id: MenuId) => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center px-3" role="dialog" aria-modal="true" aria-label="Kronos menu">
      <button type="button" aria-label="Close menu" className="absolute inset-0" style={{ background: "rgba(5,2,3,.72)" }} onClick={onClose} />
      <div className="relative w-full max-w-md pb-safe">
      <div className="panel relative w-full mb-[168px] p-3 max-h-[70vh] overflow-y-auto" style={{ boxShadow: "0 0 32px rgba(193,39,45,.45)" }}>
        <div className="flex items-center justify-between px-2 pb-2 border-b border-[var(--border)]">
          <span className="panel-title">⧗ MENU</span>
          <button type="button" aria-label="Close menu" onClick={onClose}
            className="w-12 h-12 shrink-0 rounded-full border border-[var(--accent)] text-[var(--accent)] font-bold">✕</button>
        </div>
        <div className="mt-2 space-y-1.5">
          {MENU_ITEMS.map((item) => {
            const isSel = item.id === selected;
            return (
              <button key={item.id} type="button" aria-current={isSel ? "true" : undefined}
                onClick={() => onSelect(item.id)}
                className="w-full min-h-12 flex items-center gap-3 rounded px-4 py-3 text-left text-base font-semibold border"
                style={isSel ? {
                  background: "linear-gradient(90deg, var(--crimson), var(--accent))",
                  color: "var(--on-accent)", borderColor: "var(--accent)",
                  boxShadow: "0 0 16px rgba(212,169,78,.45)",
                } : { background: "var(--surface)", color: "var(--text)", borderColor: "var(--border)" }}>
                <span aria-hidden className="w-6 text-center">{item.icon}</span>
                <span className="flex-1">{item.label}</span>
                {isSel && <span aria-hidden className="font-black">✓</span>}
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-[var(--dim)] px-2 pt-2">Paper only · 29-factor brain · minute-5 call</p>
      </div>
      </div>
    </div>
  );
}

const QuietPanel = memo(function QuietPanel({ d }: { d: State }) {
  const brain = d.brain;
  const q = brain?.quiet;
  const log = d.quietLog;
  return (
    <Panel title="⧗ QUIET ZONE DETAIL · SHADOW LOG" className="mt-3"
      right={<span className="text-xs" style={{ color: q?.active ? "var(--down)" : "var(--dim)" }}>{q?.active ? "QUIET / WAIT" : "ACTIVE"}</span>}>
      {q && brain ? (
        <>
          {q.active ? (
            <div className="mt-2 rounded border border-[var(--crimson)] px-4 py-3" style={{ boxShadow: "0 0 18px rgba(193,39,45,.35)" }}>
              <p className="font-engraved font-bold tracking-[0.25em] text-center" style={{ color: "var(--down)" }}>⧗ QUIET / WAIT — NO TRADE FORCED</p>
              {brain.wait.plainReason && <p className="text-sm mt-2 leading-snug">{brain.wait.plainReason}</p>}
              <p className="text-sm mt-1 leading-snug"><span className="text-[var(--dim)]">{brain.wait.shadowWouldCall.label}.</span></p>
              <ul className="mt-2 space-y-1">
                {q.reasons.map((r) => <li key={r} className="text-sm leading-snug">· {r}</li>)}
              </ul>
              <p className="text-xs text-[var(--dim)] mt-2 text-center">
                Displayed confidence capped at {q.cap.toFixed(1)} (uncapped {brain.uncappedProbDir.toFixed(1)} {brain.direction} in shadow log).
                Direction and all 29 factors unchanged — the cap and NO TRADE are the only effects.
              </p>
            </div>
          ) : (
            <Note>Not quiet right now. Entry needs near-target (≤5bp or ≤0.35σ) with chop (HMM ≥45%) and/or low vol (σ1m &lt;0.035%/min, 5m not expanding), or chop + low vol + low edge (&lt;4.0pts) together, or HMM underflow (chop unknown → fail-closed WAIT). Other unavailable inputs never count toward entry.</Note>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
            <Tile label="DIST TO TARGET" value={`${q.distBps.toFixed(1)}bp · ${q.distSigma.toFixed(2)}σ`} color={q.nearTarget ? "var(--down)" : undefined} />
            <Tile label="CHOP (HMM)" value={q.chopPct != null ? `${q.chopPct.toFixed(0)}%` : "UNAVAILABLE"} color={q.chop ? "var(--down)" : undefined} />
            <Tile label="σ1M VOL" value={`${q.sigma1mPct.toFixed(3)}%/min`} color={q.lowVol ? "var(--down)" : undefined} />
            <Tile label="EDGE (UNCAPPED)" value={q.edgeUncapped != null ? `${(q.edgeUncapped * 100).toFixed(1)}pts` : "UNAVAILABLE"} color={q.lowEdge ? "var(--down)" : undefined} />
          </div>
        </>
      ) : <Note>Quiet Zone reading unavailable — live brain offline.</Note>}
      <div className="mt-4 border-t border-[var(--border)] pt-3">
        <p className="text-sm">
          Shadow log ({log.aggregateScope}): <strong>{log.entered}</strong> entered · {log.graded} graded · {log.pending} pending
          {log.graded > 0 && <> · direction {log.right}R–{log.wrong}W · paired Brier (n={log.brierN}) uncapped (shadow comparator) {log.brierUncapped?.toFixed(3) ?? "—"} vs capped (displayed, headline definition) {log.brierCapped?.toFixed(3) ?? "—"} vs market {log.brierMarket?.toFixed(3) ?? "—"} · would-have-traded {log.wouldTrades} ({log.wouldPnl >= 0 ? "+" : "−"}${Math.abs(log.wouldPnl).toFixed(2)} hypothetical)</>}
        </p>
        <Note>Evidence checkpoints: 100 graded interim / 200 graded primary — no verdict before. Brier is paired on identical windows at the same entry instant; rows logged before the market comparator existed count in entered/graded but not paired Brier. One shadow row per window on first QUIET entry at/after minute 5, graded on official settlement. The graded record, direction, and history rules are unchanged; would-have P&amp;L is hypothetical shadow evidence only.</Note>
        {log.rows.length > 0 && <p className="text-[10px] tracking-[0.18em] text-[var(--dim)] mt-3">LATEST {Math.min(6, log.rows.length)} OF {log.entered + log.late.entered} LIFETIME ENTRIES SHOWN</p>}
        {log.rows.slice(0, 6).map((r: QuietLogRow) => (
          <div key={r.id} className="py-2 border-b border-[var(--border)]">
            <p className="text-sm">
              <span className="text-[var(--accent)] text-xs">{etDateTime(r.openTime)}</span>{" "}
              <strong style={{ color: r.direction === "UP" ? "var(--up)" : "var(--down)" }}>{r.direction}</strong>{" "}
              uncapped {r.uncappedProbDir.toFixed(1)} → capped {r.cappedProbDir.toFixed(1)} · min {r.enteredMinute.toFixed(1)}
              {r.wouldTrade ? " · would have traded $5" : " · would not have traded"}
              <span className="float-right">{r.result ? <strong style={{ color: r.correct ? "var(--up)" : "var(--down)" }}>{r.correct ? "RIGHT" : "WRONG"} · {r.result}</strong> : <span className="text-[var(--dim)]">PENDING</span>}</span>
            </p>
            <p className="text-xs text-[var(--dim)] leading-snug">{r.reasons.join(" · ")}</p>
          </div>
        ))}
        {log.rows.length === 0 && <Note>No Quiet Zone entries logged yet — first entry at/after minute 5 starts the shadow evidence. Nothing backfilled.</Note>}
      </div>
    </Panel>
  );
});

const FlipPanel = memo(function FlipPanel({ radar }: { radar: Radar }) {
  const f = radar.flip;
  const color = f.level === "Severe" ? "var(--down)" : f.level === "High" ? "var(--accent)" : "var(--up)";
  return (
    <Panel title="⧗ FLIP RADAR" right={<ShadowBadge />}>
      <BigRead label={`BRAIN ${f.leaderSide === "UP" ? "▲" : "▼"} ${f.leaderSide} LEADER → FLIP ${f.flipSide} · ${f.level.toUpperCase()}`}
        value={`${f.flipSettlePct.toFixed(1)}%`} color={color}
        sub={`flip by settlement${f.flipBy11Pct != null ? ` · ${f.flipBy11Pct.toFixed(1)}% cross by minute 11` : " · minute 11 passed"} · coverage ${f.coveragePct}%`} />
      {f.causes.length > 0 && (
        <div className="mt-1">
          <p className="text-[10px] tracking-[0.22em] text-[var(--dim)]">TOP FLIP CAUSES</p>
          {f.causes.map((c) => <p key={c.name} className="text-xs leading-snug mt-1">· <strong>{c.name}</strong> — {c.detail}</p>)}
        </div>
      )}
      <Note>{f.valueNote}</Note>
      <details className="mt-2">
        <summary className="text-sm text-[var(--accent)] cursor-pointer min-h-12 flex items-center">All radar factors</summary>
        {f.factors.map((x) => (
          <p key={x.name} className={`text-xs leading-snug mt-1.5 ${x.available ? "" : "opacity-55"}`}>
            <strong>{x.name}</strong> {x.available ? x.score.toFixed(2) : "UNAVAILABLE"} — {x.detail}
          </p>
        ))}
      </details>
      <Note>Shadow only, weight 0 — never moves the call. Leader = 29-factor brain read.</Note>
    </Panel>
  );
});

const LensPanel = memo(function LensPanel({ radar }: { radar: Radar }) {
  const l = radar.lens;
  return (
    <Panel title="⧗ SETTLEMENT LENS" right={<ShadowBadge />}>
      <BigRead label={`FINAL-60S AVERAGE · ${l.side}`}
        value={`${l.confPct.toFixed(1)}%`} color={l.side === "UP" ? "var(--up)" : "var(--down)"}
        sub={`UP ${l.upPct.toFixed(1)}% · ${l.divergencePts >= 0 ? "+" : ""}${l.divergencePts.toFixed(1)}pts vs brain uncapped`} />
      <div className="grid grid-cols-2 gap-2 mt-2">
        <Tile label="FORECAST FINAL AVG" value={money(l.forecastAvg)} />
        <Tile label="AVG VS TARGET" value={`${l.forecastAvgVsTargetUsd >= 0 ? "+" : "−"}${money(Math.abs(l.forecastAvgVsTargetUsd))}`} color={l.forecastAvgVsTargetUsd >= 0 ? "var(--up)" : "var(--down)"} />
        <Tile label="SPOT MEDIAN (BRTI PROXY)" value={money(l.approx)} />
        <Tile label="VENUE SPREAD" value={l.divergenceUsd != null ? money(l.divergenceUsd) : "—"} />
      </div>
      <Note>{l.coverage}. Unavailable, never invented: {l.unavailable.join(", ")}.
        {l.finalMinute ? ` ${l.finalMinute.note}` : ` Settlement minute starts in ${Math.floor(l.secsToSettlementMinute / 60)}:${String(l.secsToSettlementMinute % 60).padStart(2, "0")}.`}</Note>
      <Note>Settlement is an average, not a print — a late cross can still lose. Locked-print estimate (proxy prints) — not official BRTI; grading uses official Kalshi settlement only. Shadow only, weight 0 — never moves the call.</Note>
      {l.tauEff && (
        <div className="mt-3 rounded border border-[var(--border)] bg-[var(--surface)] p-3" aria-label="Tau effective lens shadow">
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
            {l.tauEff.lockedPrintsEst != null && <> · ~{l.tauEff.lockedPrintsEst} locked prints est. ({l.tauEff.lockedWeightPct}%, locked-print estimate — proxy, not official BRTI)</>}
          </p>
          <Note>{l.tauEff.note}</Note>
        </div>
      )}
    </Panel>
  );
});

const WeatherPanel = memo(function WeatherPanel({ radar }: { radar: Radar }) {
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
              <div className="absolute inset-y-0 left-0 rounded" style={{ width: `${sc.upPct}%`, background: sc.upPct >= 50 ? "var(--accent)" : "var(--crimson)" }} />
              <div className="absolute inset-y-0 left-1/2 w-px bg-[var(--border)]" />
            </div>
            <p className="text-xs text-[var(--dim)] mt-0.5">{sc.note} · median avg {money(sc.medianAvg)}</p>
          </div>
        ))}
      </div>
      <Note>Nowcast: {w.nowcast.note}{w.nowcast.crossEtaMin != null ? ` Cross ETA ~${w.nowcast.crossEtaMin.toFixed(1)}m at current velocity.` : ""}</Note>
      <Note>{w.assimilation.note} Analog: {w.analog.note}</Note>
      <Note>Bias: {w.bias.note} Corrected UP {w.bias.correctedUpPct.toFixed(1)}%.</Note>
      <Note>Warning {w.warning.level}: {w.warning.note} {w.value.note}</Note>
    </Panel>
  );
});

const ScalpPanel = memo(function ScalpPanel({ radar }: { radar: Radar }) {
  const sc = radar.scalp;
  const color = sc.state === "OPEN" ? "var(--up)" : sc.state === "WATCH" ? "var(--accent)" : "var(--dim)";
  return (
    <Panel title="⧗ SCALP RADAR" right={<ShadowBadge />}>
      <BigRead label="PAPER SCALP · SHADOW FAIR = BRAIN 50 / WEATHER 30 / LENS 20"
        value={sc.state} color={color}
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
          {side.reasons.map((r) => <p key={r} className="text-xs text-[var(--dim)] leading-snug">+ {r}</p>)}
          {side.blockers.map((b) => <p key={b} className="text-xs leading-snug" style={{ color: "var(--down)" }}>✕ {b}</p>)}
        </div>
      ))}
      {sc.windowBlockers.map((b) => <p key={b} className="text-xs mt-1.5" style={{ color: "var(--down)" }}>✕ {b}</p>)}
      <Note>{sc.note}</Note>
      <Note>{sc.timeStopNote} Separate paper shadow — never the $5 book, never an order.</Note>
    </Panel>
  );
});

const Shadow12Panel = memo(function Shadow12Panel({ radar }: { radar: Radar }) {
  const sh = radar.shadow12;
  return (
    <Panel title="⧗ SHADOW12" right={<ShadowBadge />}>
      <BigRead label="12 SHADOW READS vs BRAIN LEADER"
        value={`${sh.agreeing}/${sh.available} AGREE`}
        color={sh.disagreeing >= sh.agreeing + 2 ? "var(--down)" : "var(--accent)"}
        sub={sh.verdict} />
      <div className="grid sm:grid-cols-2 gap-x-6">
        {sh.rows.map((r) => (
          <div key={r.name} className={`flex items-baseline gap-2 py-1.5 border-b border-[var(--border)] text-sm ${r.score == null ? "opacity-55" : ""}`}>
            <span className="flex-1 leading-tight">{r.name}<span className="block text-[10px] text-[var(--dim)]">{r.source}</span></span>
            <span className="text-xs" style={{ color: r.agrees == null ? "var(--dim)" : r.agrees ? "var(--up)" : "var(--down)" }}>
              {r.score == null ? "UNAVAILABLE" : `${r.score >= 0 ? "+" : ""}${r.score.toFixed(2)} ${r.agrees == null ? "· neutral" : r.agrees ? "· agrees" : "· disagrees"}`}
            </span>
          </div>
        ))}
      </div>
      <Note>Agreement board over inputs the 29 factors already use — Shadow12 and the whole radar suite stay weight 0; the call comes from the 29 factors alone.</Note>
    </Panel>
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

/* Freshness: snapshot age + per-venue constituent age. Constituent stale
   threshold matches the brain's factor-9 gate (>30s = STALE). */
function Freshness({ d, now }: { d: State; now: number }) {
  const rawAgeSec = (now - new Date(d.fetchedAt).getTime()) / 1000;
  const skew = rawAgeSec < -30;
  const ageSec = Math.max(0, rawAgeSec);
  const level = skew ? "STALE" : ageSec <= 20 ? "LIVE" : ageSec <= 45 ? "AGING" : "STALE";
  const color = level === "LIVE" ? "var(--up)" : level === "AGING" ? "var(--accent)" : "var(--down)";
  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap" aria-label={`Feed freshness ${level}, snapshot ${ageSec.toFixed(0)} seconds old`}>
      <span aria-hidden className={level === "LIVE" ? "fresh-dot inline-block w-2.5 h-2.5 rounded-full" : "inline-block w-2.5 h-2.5 rounded-full"}
        style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
      <strong style={{ color }}>{level === "LIVE" ? "● LIVE" : level === "AGING" ? "◐ AGING" : "⚠ STALE"}</strong>
      <span className="text-[var(--dim)]">{skew ? "clock skew vs server" : `${ageSec.toFixed(0)}s ago`}</span>
      {d.spots.map((s) => {
        const stale = s.ageSec != null && s.ageSec > 30;
        const c = s.ageSec == null ? "var(--dim)" : stale ? "var(--down)" : "var(--up)";
        return (
          <span key={s.name} className="inline-flex items-center gap-1 text-[var(--dim)]"
            title={`${s.name} ${money(s.price)}${s.ageSec == null ? " · age unknown" : ` · ${s.ageSec.toFixed(0)}s old${stale ? " · STALE (>30s)" : ""}`}`}>
            <span aria-hidden className="inline-block w-2 h-2 rounded-full" style={{ background: s.ageSec == null ? "transparent" : c, border: `1px solid ${c}` }} />
            {s.name}{s.ageSec != null ? ` ${s.ageSec.toFixed(0)}s` : " age unknown"}{stale ? " ⚠ STALE" : ""}
          </span>
        );
      })}
      {d.brain?.staleWarning && <span style={{ color: "var(--down)" }}>{d.brain.staleWarning}</span>}
    </span>
  );
}

/* First-screen decision cockpit: the whole call at a glance. */
const Cockpit = memo(function Cockpit({ d, card, lockedTrade, currentRow, pollError }: {
  d: State; card: CardView;
  lockedTrade: LedgerRow | null; currentRow: LedgerRow | null; pollError: boolean;
}) {
  const now = useNow();
  const brain = d.brain;
  const win = d.window;
  if (!brain || !win) return null;
  const secsLeft = Math.max(0, Math.floor((new Date(win.closeTime).getTime() - now) / 1000));
  const elapsedMin = (now - new Date(win.openTime).getTime()) / 60_000;
  const stale = isStaleData(d.fetchedAt, now, pollError);
  const dir = card.direction;
  const probDir = card.probDir;
  const probUp = card.probUp ?? (probDir == null ? null : dir === "UP" ? probDir : dir === "DOWN" ? Math.round((100 - probDir) * 10) / 10 : null);
  const flip = card.flipRisk;
  const dist = card.spot != null ? card.spot - card.floorStrike : null;
  /* H21: stale/poll-error data never renders as a live trade. A locked
     recorded trade stays labeled recorded, with STALE shown beside it. */
  const paperTrade = card.trade && (card.locked || !stale);
  const dirColor = dir === "UP" ? "var(--up)" : dir === "DOWN" ? "var(--down)" : "var(--dim)";
  const cells: { label: string; value: string; color?: string }[] = [
    { label: "COMPLEMENT", value: pct1(flip), color: flip != null && flip >= 35 ? "var(--down)" : "var(--accent)" },
    { label: `ASK ${dir ?? "—"}`, value: cents(card.askDir) },
    { label: "EDGE", value: card.edge != null ? `${(card.edge * 100).toFixed(1)}pts` : "—", color: card.edge != null ? (card.edge >= 0.04 ? "var(--up)" : "var(--down)") : undefined },
    { label: "SPOT VS TARGET", value: dist == null ? "—" : `${dist >= 0 ? "+" : "−"}$${Math.abs(dist).toFixed(2)}`, color: dist == null ? undefined : dist >= 0 ? "var(--up)" : "var(--down)" },
    { label: "CLOSES IN", value: `${Math.floor(secsLeft / 60)}:${String(secsLeft % 60).padStart(2, "0")}` },
    { label: "MINUTE", value: `${Math.max(0, elapsedMin).toFixed(1)} / 15` },
  ];
  return (
    <section aria-label="Decision cockpit" className="panel p-3 mb-3" style={{ boxShadow: "0 0 24px rgba(193,39,45,.35), 0 10px 30px rgba(0,0,0,.45)" }}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-baseline gap-3 min-w-0">
          <span className={`font-engraved text-5xl font-black leading-none ${dir === "UP" ? "glow-gold" : "glow-red"}`} style={{ color: dirColor }}>
            {dir === "UP" ? "▲ UP" : dir === "DOWN" ? "▼ DOWN" : "—"}
          </span>
          <span className="text-4xl font-bold whitespace-nowrap">{probDir == null ? "—" : <>{probDir.toFixed(1)}<span className="text-lg text-[var(--dim)]">%</span></>}</span>
        </div>
        <div className="text-right">
          <span className="text-xs font-bold px-2.5 py-1 rounded border whitespace-nowrap"
            style={paperTrade
              ? { borderColor: "var(--accent)", color: "var(--up)" }
              : { borderColor: "var(--border)", color: "var(--accent)" }}>
            {stale && !card.locked ? "⚠ STALE / WAIT — NO LIVE TRADE" : paperTrade ? `✓ $5 PAPER TRADE${card.locked ? "" : " · SERVER"}` : "✕ NO TRADE"}
          </span>
          {card.locked ? (
            <div className="text-[11px] font-semibold mt-1">
              <span style={{ color: paperTrade ? "var(--up)" : "var(--accent)" }}>
                LOCKED · {paperTrade ? tradeSizeText(card.contracts, card.fee, card.cost) : "NO TRADE"}
              </span>
              {paperTrade && (
                <>
                  {" · "}<span style={{ color: card.pnl == null ? "var(--dim)" : card.pnl >= 0 ? "var(--up)" : "var(--down)" }}>{fmtPnl(card.pnl)}</span>
                </>
              )}
              <LockReceiptLine receipt={lockedTrade?.lockReceipt} className="mt-1" />
            </div>
          ) : paperTrade && card.contracts != null && card.fee != null && card.cost != null && (
            <div className="text-[11px] font-semibold mt-1" style={{ color: "var(--up)" }}>
              {fmtContracts(card.contracts)} contracts · fee ${card.fee.toFixed(2)} · entry cost ${card.cost.toFixed(2)}
            </div>
          )}
          <div className="text-[11px] tracking-[0.14em] text-[var(--dim)] mt-1.5 whitespace-nowrap">
            UP {probUp == null ? "—" : probUp.toFixed(1)} · DOWN {probUp == null ? "—" : (100 - probUp).toFixed(1)}
          </div>
        </div>
      </div>
      <p className="text-[11px] font-bold tracking-[0.14em] mt-2 flex items-center justify-between gap-2 flex-wrap" style={{ color: "var(--accent)" }}>
        <span>
          ⧗ {brainVersionLabel(card.brainVersion).toUpperCase()} · {card.locked ? "RECORDED ROW" : `${brain.availableCount}/29 FACTORS LIVE`}
        </span>
        {card.locked && <CardRowCheck row={currentRow} />}
      </p>
      <div className="grid grid-cols-3 gap-1.5 mt-2">
        {cells.map((c) => (
          <div key={c.label} className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-1.5 text-center min-w-0">
            <div className="text-[9px] tracking-[0.12em] text-[var(--dim)] whitespace-nowrap">{c.label}</div>
            <div className="text-base font-bold whitespace-nowrap" style={c.color ? { color: c.color } : undefined}>{c.value}</div>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2 flex-wrap mt-2.5 pt-2 border-t border-[var(--border)] text-xs">
        <span className="font-semibold" style={{ color: card.quiet ? "var(--down)" : "var(--accent)" }}>
          {card.locked
            ? card.quiet ? "⧗ LOCKED · QUIET / WAIT · NO TRADE" : `⧗ LOCKED ${card.direction ?? "—"} ${card.probDir?.toFixed(1) ?? "—"}`
            : stale ? "⚠ STALE / WAIT — last reading, not live" : card.quiet ? `⧗ QUIET / WAIT · capped ${card.quietCap != null ? card.quietCap.toFixed(1) : "at server cap"}` : elapsedMin < 5 ? `Preview · locks min 5 (${(5 - elapsedMin).toFixed(1)}m)` : secsLeft <= 0 ? "Window closed — awaiting next window" : "Recording…"}
        </span>
        <Freshness d={d} now={now} />
      </div>
      <div className="mt-2 pt-2 border-t border-[var(--border)]">
        <EraRecordLines d={d} compact />
      </div>
    </section>
  );
});

/* Chart with toggleable overlays: target, Quiet band, Lens forecast,
   Weather cone (shadow). 1m Coinbase closes already fetched for the brain. */
const ChartPanel = memo(function ChartPanel({ d, quietUsd }: { d: State; quietUsd: number }) {
  const [show, setShow] = useState({ target: true, quiet: true, lens: true, cone: true });
  const win = d.window;
  const pts = d.chart;
  const toggle = (k: keyof typeof show) => setShow((s) => ({ ...s, [k]: !s[k] }));
  const chip = (k: keyof typeof show, label: string) => (
    <button key={k} type="button" aria-pressed={show[k]} aria-label={`Toggle ${label} overlay`}
      onClick={() => toggle(k)}
      className="px-3 py-2 min-h-12 rounded-full border text-xs font-bold"
      style={show[k]
        ? { borderColor: "var(--accent)", color: "var(--on-accent)", background: "linear-gradient(90deg, var(--crimson), var(--accent))" }
        : { borderColor: "var(--border)", color: "var(--dim)", background: "var(--surface)" }}>
      {label}
    </button>
  );
  let body: React.ReactNode;
  let plottedCount = 0;
  let excludedCount = 0;
  const lensAvg = d.radar?.lens.forecastAvg ?? null;
  const cone = d.radar?.weather.cone ?? null;
  const domain = win ? chartDomain({
    points: pts, openTime: win.openTime, closeTime: win.closeTime,
    target: win.floorStrike, quietUsd, show, lensAvg, cone, spot: d.spot,
  }) : null;
  if (!win || !domain) {
    body = <Note>Chart unavailable — no one-minute closes or overlays to plot this refresh. Labeled, never invented.</Note>;
  } else {
    const W = 640, H = 250, padL = 8, padR = 86, padT = 14, padB = 22;
    // L8: x domain is the window itself (open → close); y includes an
    // overlay only when that overlay is on. See display-helpers.ts.
    const { t0, t1, lo, hi, plotted } = domain;
    plottedCount = plotted.length;
    excludedCount = domain.excluded;
    const closeMs = t1;
    const openMs = t0;
    const target = win.floorStrike;
    const X = (t: number) => padL + ((t - t0) / Math.max(1, t1 - t0)) * (W - padL - padR);
    const Y = (v: number) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
    const line = plotted.map((p) => `${X(new Date(p.t).getTime()).toFixed(1)},${Y(p.close).toFixed(1)}`).join(" ");
    const first = plotted[0];
    const last = plotted[plotted.length - 1];
    const overlaysOn = [
      show.target ? `target ${money(target)}` : null,
      show.quiet ? `Quiet band ±$${quietUsd}` : null,
      show.lens && lensAvg != null ? `lens average ${money(lensAvg)}` : null,
      show.cone && cone ? `weather cone ${money(cone.p10)} to ${money(cone.p90)}` : null,
    ].filter(Boolean).join(", ");
    const vline = (t: number, label: string, color: string) => t >= t0 && t <= t1 ? (
      <g key={label}>
        <line x1={X(t)} x2={X(t)} y1={padT} y2={H - padB} stroke={color} strokeWidth="1" strokeDasharray="3 4" opacity="0.8" />
        <text x={X(t) + 3} y={H - 8} fill={color} fontSize="10">{label}</text>
      </g>
    ) : null;
    const hlabel = (v: number, label: string, color: string) => (
      <text x={W - padR + 6} y={Y(v) + 3} fill={color} fontSize="10.5" fontWeight="700">{label}</text>
    );
    body = (<>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img"
        aria-label={`BTC one-minute closes inside this window, ${etTime(win.openTime)} to ${etTime(win.closeTime)} ET, ${plotted.length} points${first ? `, first close ${money(first.close)}` : ""}${last ? `, latest close ${money(last.close)}` : ", no closes inside the window yet"}, spot ${money(d.spot)}${overlaysOn ? `, overlays on: ${overlaysOn}` : ", no overlays on"}. A data table follows the chart.`}>
        {show.quiet && (
          <rect x={padL} width={W - padL - padR} y={Y(target + quietUsd)} height={Math.max(1, Y(target - quietUsd) - Y(target + quietUsd))}
            fill="var(--crimson)" opacity="0.16" />
        )}
        {show.cone && cone && (
          <rect x={padL} width={W - padL - padR} y={Y(cone.p90)} height={Math.max(1, Y(cone.p10) - Y(cone.p90))}
            fill="var(--accent)" opacity="0.08" />
        )}
        {show.cone && cone && <>
          <line x1={padL} x2={W - padR} y1={Y(cone.p90)} y2={Y(cone.p90)} stroke="var(--accent)" strokeWidth="1" strokeDasharray="2 4" opacity="0.7" />
          <line x1={padL} x2={W - padR} y1={Y(cone.p10)} y2={Y(cone.p10)} stroke="var(--accent)" strokeWidth="1" strokeDasharray="2 4" opacity="0.7" />
          {hlabel(cone.p90, "cone p90", "var(--accent)")}
          {hlabel(cone.p10, "cone p10", "var(--accent)")}
        </>}
        {show.target && <>
          <line x1={padL} x2={W - padR} y1={Y(target)} y2={Y(target)} stroke="var(--accent)" strokeWidth="1.6" />
          {hlabel(target, `target ${money(target)}`, "var(--accent)")}
        </>}
        {show.quiet && hlabel(target + quietUsd, `quiet ±$${quietUsd}`, "var(--down)")}
        {show.lens && lensAvg != null && <>
          <line x1={padL} x2={W - padR} y1={Y(lensAvg)} y2={Y(lensAvg)} stroke="var(--text)" strokeWidth="1.2" strokeDasharray="6 4" opacity="0.85" />
          {hlabel(lensAvg, "lens avg", "var(--text)")}
        </>}
        {vline(openMs, "open", "var(--dim)")}
        {vline(openMs + 5 * 60_000, "min 5 lock", "var(--accent)")}
        {vline(closeMs, "close", "var(--down)")}
        <polyline points={line} fill="none" stroke="var(--text)" strokeWidth="2" strokeLinejoin="round"
          style={{ filter: "drop-shadow(0 0 5px rgba(212,169,78,.55))" }} />
        {last && <circle cx={X(new Date(last.t).getTime())} cy={Y(last.close)} r="4" fill="var(--accent)" stroke="var(--bg)" strokeWidth="1.5" />}
        {d.spot != null && hlabel(d.spot, `spot ${money(d.spot)}`, "var(--text)")}
        <text x={padL} y={12} fill="var(--dim)" fontSize="10">{"$" + Math.round(hi).toLocaleString("en-US")}</text>
        <text x={padL} y={H - padB - 3} fill="var(--dim)" fontSize="10">{"$" + Math.round(lo).toLocaleString("en-US")}</text>
      </svg>
      <details className="mt-1">
        <summary className="text-xs font-semibold min-h-12 flex items-center cursor-pointer" style={{ color: "var(--accent)" }}>
          Chart data table ({plotted.length} one-minute closes in this window)
        </summary>
        {plotted.length === 0 ? (
          <Note>No one-minute closes inside this window yet — nothing invented.</Note>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs" aria-label="Chart data: one-minute closes inside this window">
              <caption className="text-left text-[var(--dim)] py-1">
                Coinbase 1m closes from window open ({etTime(win.openTime)} ET) to close ({etTime(win.closeTime)} ET), vs target {money(target)}.
              </caption>
              <thead>
                <tr className="text-[var(--dim)] text-left">
                  <th scope="col">Time (ET)</th><th scope="col">Close</th><th scope="col">Vs target</th>
                </tr>
              </thead>
              <tbody>
                {plotted.map((p) => (
                  <tr key={p.t} className="border-t border-[var(--border)]">
                    <td className="py-1">{etTime(p.t)}</td>
                    <td>{money(p.close)}</td>
                    <td>{p.close >= target ? "+" : "−"}${Math.abs(p.close - target).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>
    </>);
  }
  return (
    <Panel id="kronos-chart" title="⧗ CHART · OVERLAYS" className="mt-3"
      right={<span className="text-xs text-[var(--dim)]">1m closes in window · {plottedCount} pts</span>}>
      <div className="flex gap-1.5 flex-wrap mt-1">
        {chip("target", "Target")}{chip("quiet", `Quiet ±$${quietUsd}`)}{chip("lens", "Lens avg")}{chip("cone", "Weather cone")}
      </div>
      <div className="mt-2">{body}</div>
      <Note>Coinbase 1m closes (the series the 29 factors read) vs exact floor strike. The x-axis is this window only (open → close){excludedCount > 0 ? `; ${excludedCount} pre-window close${excludedCount === 1 ? "" : "s"} not plotted` : ""}. The y-axis includes an overlay only while it is on. Quiet band follows your $ slider; Lens final-average and Weather p10–p90 cone are shadow overlays, weight 0.</Note>
    </Panel>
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
              aria-label={`Factor ${f.rank} ${f.name}: ${f.score == null ? "unavailable, weight 0" : `score ${f.score.toFixed(2)}, weight ${f.weight.toFixed(1)} percent`}`}
              onClick={() => setSelected(isSel ? null : f.rank)}
              className="rounded border px-1 py-1.5 min-h-12 text-center min-w-0"
              style={{
                background: bg,
                borderColor: isSel ? "var(--accent)" : "var(--border)",
                boxShadow: isSel ? "0 0 10px rgba(212,169,78,.6)" : undefined,
                opacity: f.score == null ? 0.55 : 1,
              }}>
              <span className="block text-[10px] font-bold">#{f.rank}</span>
              <span className="block text-[11px] font-semibold truncate">
                {f.score == null ? "—" : `${f.score >= 0 ? "+" : ""}${f.score.toFixed(2)}`}
              </span>
              <span className="block text-[9px] text-[var(--dim)]">{f.tier} · {f.score == null ? "w0" : `w${f.weight.toFixed(1)}`}</span>
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-[var(--dim)] mt-1.5">
        <span style={{ color: "var(--up)" }}>■ gold = UP pressure</span>{" · "}
        <span style={{ color: "var(--down)" }}>■ red = DOWN pressure</span>{" · deeper = stronger · dim — = unavailable, weight 0 · tap any cell"}
      </p>
      {sel && (
        <div className="mt-2 rounded border border-[var(--accent)] bg-[var(--surface)] px-3 py-2" aria-live="polite">
          <p className="text-sm">
            <strong className="text-[var(--accent)]">#{sel.rank} {sel.name}</strong>{" "}
            <span style={{ color: sel.score == null ? "var(--dim)" : sel.score >= 0 ? "var(--up)" : "var(--down)" }} className="font-bold">
              {sel.score == null ? "UNAVAILABLE · w 0.0%" : `${sel.score >= 0 ? "+" : ""}${sel.score.toFixed(2)} · w ${sel.weight.toFixed(1)}%`}
            </span>
          </p>
          <p className="text-xs text-[var(--dim)] leading-snug mt-0.5">
            <span className={sel.status === "LIVE" ? "text-[var(--up)]" : "text-[var(--accent)]"}>● {sel.status}</span>
            {" · tier "}{sel.tier}{" · base "}{sel.baseWeight}{" · "}{sel.detail}
          </p>
        </div>
      )}
    </div>
  );
});

/* Radar summary cards — tap to jump to the full shadow panel. */
const RadarCards = memo(function RadarCards({ radar }: { radar: Radar }) {
  const cards: { id: string; label: string; value: string; sub: string; color: string; badge: string }[] = [
    { id: "kronos-radar-flip", label: "FLIP RADAR", value: `${radar.flip.flipSettlePct.toFixed(1)}%`, sub: `${radar.flip.level} · flip ${radar.flip.flipSide}`, color: radar.flip.level === "Severe" ? "var(--down)" : radar.flip.level === "High" ? "var(--accent)" : "var(--up)", badge: "SHADOW · W0 ↓" },
    { id: "kronos-radar-lens", label: "SETTLEMENT LENS", value: `${radar.lens.confPct.toFixed(1)}%`, sub: `${radar.lens.side === "UP" ? "▲" : "▼"} ${radar.lens.side} · avg ${money(radar.lens.forecastAvg)}`, color: radar.lens.side === "UP" ? "var(--up)" : "var(--down)", badge: "SHADOW · W0 ↓" },
    { id: "kronos-radar-weather", label: "WEATHER", value: `${radar.weather.confPct.toFixed(1)}%`, sub: `${radar.weather.side === "UP" ? "▲" : "▼"} ${radar.weather.side} · ${radar.weather.regime.label}`, color: radar.weather.side === "UP" ? "var(--up)" : "var(--down)", badge: "SHADOW · W0 ↓" },
    { id: "kronos-radar-scalp", label: "SCALP RADAR", value: radar.scalp.state, sub: radar.scalp.pick ? `${radar.scalp.pick.side} ${radar.scalp.pick.score}/100` : "no pick", color: radar.scalp.state === "OPEN" ? "var(--up)" : radar.scalp.state === "WATCH" ? "var(--accent)" : "var(--dim)", badge: "SHADOW · W0 ↓" },
    { id: "kronos-radar-shadow12", label: "SHADOW12", value: `${radar.shadow12.agreeing}/${radar.shadow12.available}`, sub: "agree with brain", color: "var(--accent)", badge: "SHADOW · W0 ↓" },
  ];
  return (
    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mt-3" role="group" aria-label="Radar shadow cards">
      {cards.map((c, i) => (
        <button key={c.id} type="button" aria-label={`${c.label} ${c.value}, ${c.sub}. ${c.badge}. Jump to detail.`}
          onClick={() => document.getElementById(c.id)?.scrollIntoView({ behavior: "smooth", block: "start" })}
          className={`panel px-2 py-2.5 min-h-12 text-center min-w-0 ${i === cards.length - 1 ? "col-span-2 sm:col-span-1" : ""}`}>
          <span className="block text-[9px] tracking-[0.18em] text-[var(--dim)] truncate">{c.label}</span>
          <span className="block font-engraved text-2xl font-black mt-0.5 truncate" style={{ color: c.color }}>{c.value}</span>
          <span className="block text-[11px] text-[var(--dim)] truncate">{c.sub}</span>
          <span className="block text-[9px] tracking-wider text-[var(--dim)] mt-0.5">{c.badge}</span>
        </button>
      ))}
    </div>
  );
});

/* Record sparkline: cumulative $5 book P&L from the real graded ledger. */
const RecordSparkline = memo(function RecordSparkline({ ledger, totalPnl, gradedTotal }: { ledger: LedgerRow[]; totalPnl: number; gradedTotal: number }) {
  const graded = useMemo(() => [...ledger].filter((r) => r.status === "graded").reverse(), [ledger]);
  // The live poll carries recent rows only; start the line at the P&L before them
  // so the last point still equals the full $5 book total.
  const points = useMemo(() => {
    let cum = totalPnl - graded.reduce((sum, r) => sum + (r.pnl ?? 0), 0);
    return graded.map((r) => { cum += r.pnl ?? 0; return cum; });
  }, [graded, totalPnl]);
  if (gradedTotal === 0) {
    return <Note>No graded windows yet — the sparkline draws itself from the real record as windows settle. Nothing backfilled.</Note>;
  }
  if (graded.length === 0) {
    return <Note>Recent live rows have no graded windows. The full record keeps earlier graded windows — open History &amp; Audit.</Note>;
  }
  const W = 320, H = 84, pad = 8;
  const lo = Math.min(0, ...points), hi = Math.max(0, ...points);
  const span = Math.max(hi - lo, 1);
  const X = (i: number) => pad + (graded.length === 1 ? (W - 2 * pad) / 2 : (i / (graded.length - 1)) * (W - 2 * pad));
  const Y = (v: number) => pad + (1 - (v - lo) / span) * (H - 2 * pad);
  const color = totalPnl >= 0 ? "var(--up)" : "var(--down)";
  return (
    <div className="mt-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[10px] tracking-[0.18em] text-[var(--dim)]">INTEGER BOOK · METHODOLOGY A ERA ONLY · RECENT {graded.length} OF {gradedTotal} GRADED · LINE OFFSET TO INTEGER-BOOK TOTAL</span>
        <strong style={{ color }}>{totalPnl >= 0 ? "+" : "−"}${Math.abs(totalPnl).toFixed(2)}</strong>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full mt-1" role="img"
        aria-label={`Recent ${graded.length} of ${gradedTotal} graded Methodology A windows, cumulative integer-book paper P and L offset to the integer-book total ${totalPnl.toFixed(2)} dollars`}>
        <line x1={pad} x2={W - pad} y1={Y(0)} y2={Y(0)} stroke="var(--border)" strokeWidth="1" strokeDasharray="3 3" />
        {graded.length > 1 && (
          <polyline points={points.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ")}
            fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round"
            style={{ filter: "drop-shadow(0 0 4px rgba(212,169,78,.5))" }} />
        )}
        {points.map((v, i) => (
          <circle key={graded[i]?.id ?? i} cx={X(i)} cy={Y(v)} r="2.4"
            fill={graded[i]?.correct ? "var(--up)" : "var(--down)"} />
        ))}
      </svg>
      <div className="flex gap-1 flex-wrap mt-1" aria-label="Recent results, oldest to newest">
        {graded.slice(-24).map((r) => (
          <span key={r.id} title={`${etDateTime(r.openTime)} ${r.direction ?? ""} ${r.correct ? "RIGHT" : "WRONG"}`}
            className="inline-flex items-center justify-center w-5 h-5 rounded text-[10px] font-black border"
            style={r.correct
              ? { color: "var(--up)", borderColor: "var(--accent)" }
              : { color: "var(--down)", borderColor: "var(--crimson)" }}>
            {r.correct ? "R" : "W"}
          </span>
        ))}
        <span className="text-[10px] text-[var(--dim)] self-center">last {Math.min(24, graded.length)} graded{graded.length < gradedTotal ? ` · chart shows latest ${graded.length} of ${gradedTotal}` : " · dots on line = each window"}</span>
      </div>
    </div>
  );
});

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

/* Sticky call bar: owns the 1s clock (countdown + freshness age). */
const StickyCallBar = memo(function StickyCallBar({ card, win, fetchedAt, pollError }: {
  card: CardView | null; win: State["window"]; fetchedAt: string | null; pollError: boolean;
}) {
  const now = useNow();
  const secsLeft = win ? Math.max(0, Math.floor((new Date(win.closeTime).getTime() - now) / 1000)) : 0;
  const elapsedMin = win ? (now - new Date(win.openTime).getTime()) / 60_000 : 0;
  const stale = isStaleData(fetchedAt, now, pollError);
  const dirColor = card?.direction === "UP" ? "var(--up)" : card?.direction === "DOWN" ? "var(--down)" : "var(--dim)";
  return (
    <button type="button"
      aria-label={card ? `Current ${card.locked ? "recorded" : stale ? "stale, wait" : "live"} call ${card.direction ?? "unavailable"} ${card.probDir == null ? "probability unavailable" : `${card.probDir.toFixed(1)} percent`}, ${complementLabel} ${card.flipRisk == null ? "unavailable" : `${card.flipRisk.toFixed(1)} percent`}, ${stale && !card.locked ? "stale data, no live trade" : card.trade ? `${card.locked ? "locked " : ""}five dollar paper trade, ${card.contracts?.toFixed(2) ?? "—"} contracts, fee ${card.fee != null ? `$${card.fee.toFixed(2)}` : "—"}, entry cost ${card.cost != null ? `$${card.cost.toFixed(2)}` : "—"}, ${fmtPnl(card.pnl)}` : "no trade"}, closes in ${Math.floor(secsLeft / 60)} minutes ${secsLeft % 60} seconds. Jump to call.` : "Call unavailable right now. Jump to top."}
      onClick={() => document.getElementById("kronos-call")?.scrollIntoView({ behavior: "smooth", block: "start" })}
      className="w-full min-h-12 flex items-center justify-center gap-x-3 gap-y-0.5 flex-wrap px-3 py-2 text-sm font-bold border-b border-[var(--border)]">
      {card && win ? (
        <>
          <span style={{ color: dirColor }}>{card.direction === "UP" ? "▲ UP" : card.direction === "DOWN" ? "▼ DOWN" : "—"} {pct1(card.probDir)}</span>
          <span>complement {pct1(card.flipRisk)}</span>
          <span style={{ color: stale && !card.locked ? "var(--down)" : card.trade ? "var(--up)" : "var(--accent)" }}>{stale && !card.locked ? "⚠ STALE / WAIT" : card.trade ? card.locked ? "✓ $5 PAPER · LOCKED" : "✓ $5 PAPER · SERVER" : "✕ NO TRADE"}</span>
          <span className="text-[var(--dim)]">⏱ {Math.floor(secsLeft / 60)}:{String(secsLeft % 60).padStart(2, "0")} left</span>
          <span style={{ color: card.quiet ? "var(--down)" : "var(--accent)" }}>
            {stale && !card.locked ? "⚠ STALE" : card.quiet ? (card.locked ? "⧗ QUIET/WAIT · LOCKED" : "⧗ QUIET/WAIT") : card.locked ? "⧗ LOCKED" : elapsedMin < 5 ? "◐ PREVIEW · locks min 5" : secsLeft <= 0 ? "◐ CLOSED" : "◐ RECORDING"}
          </span>
          <span className="text-[var(--dim)] font-semibold">
            {(() => { const raw = (now - new Date(fetchedAt ?? now).getTime()) / 1000; if (pollError) return "⚠ POLL ERROR"; if (raw < -30) return "⚠ CLOCK SKEW"; const age = Math.max(0, raw); return age <= 20 ? `● LIVE ${age.toFixed(0)}s` : age <= 45 ? `◐ AGING ${age.toFixed(0)}s` : `⚠ STALE ${age.toFixed(0)}s`; })()}
          </span>
        </>
      ) : (
        <span style={{ color: "var(--down)" }}>⚠ Call unavailable — live feeds unreachable, retrying automatically</span>
      )}
    </button>
  );
});

export function App() {
  const queryClient = useQueryClient();
  /* H15: no root 1s clock — ticking lives in Cockpit/sticky/small clock
     components. Poll renders (10s) refresh everything else. */
  const [quietPref, setQuietPrefState] = useState<QuietPref>(loadQuietPref);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuSelected, setMenuSelected] = useState<MenuId>("call");
  const [theme, setThemeState] = useState<KronosTheme>(loadTheme);
  const [a11y, setA11yState] = useState<A11yPref>(loadA11y);
  const setA11y = (next: A11yPref) => {
    setA11yState(next);
    try { localStorage.setItem(A11Y_KEY, JSON.stringify(next)); } catch { /* session-only setting */ }
  };
  useEffect(() => {
    document.documentElement.style.fontSize = a11y.largeText ? "125%" : "";
  }, [a11y.largeText]);
  const setTheme = (t: KronosTheme) => {
    setThemeState(t);
    try { localStorage.setItem("kronos-theme", t); } catch { /* session-only theme */ }
  };
  const [pull, setPull] = useState(0);
  const pullStart = useRef<number | null>(null);
  const setQuietPref = useCallback((p: QuietPref) => {
    setQuietPrefState(p);
    try { localStorage.setItem(QUIET_PREF_KEY, JSON.stringify(p)); } catch { /* preference stays for this session */ }
  }, []);
  const selectSection = (id: MenuId) => {
    setMenuSelected(id);
    setMenuOpen(false);
    requestAnimationFrame(() => {
      document.getElementById(`kronos-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };
  const state = useQuery({
    queryKey: ["kronos-state"],
    queryFn: () => api.getState({}),
    refetchInterval: 10_000,
  });
  const refresh = useMutation({
    mutationFn: () => api.recordMinute5({}),
    onError: () => {},
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["kronos-state"] }),
  });
  const online = useOnline(() => { void state.refetch(); });

  const d = state.data;
  const brain = d?.brain;
  const win = d?.window;
  const eff = useMemo(() => (d ? effectiveQuiet(d, quietPref) : null), [d, quietPref]);
  const effDecision = eff?.decision ?? d?.decision ?? null;
  const ledger = d?.ledger ?? [];
  const ledgerTotal = d?.ledgerTotal ?? ledger.length;
  const currentRow = d && win ? ledger.find((r) => r.ticker === win.ticker) ?? null : null;
  const recordedRow = currentRow && currentRow.status !== "missed" && currentRow.status !== "void" ? currentRow : null;
  // The call card reads live state before lock, then only the recorded row.
  // This is the single source for the cockpit and SIGNAL panel values.
  const card: CardView | null = useMemo(() => recordedRow
    ? recordedCardOf(recordedRow)
    : brain && win
      ? {
          locked: false,
          direction: brain.direction,
          probDir: eff?.probDir ?? brain.probDir,
          probUp: eff?.probUp ?? brain.probUp,
          flipRisk: eff?.flipRisk ?? brain.flipRisk,
          askDir: effDecision?.askDir ?? null,
          edge: effDecision?.edge ?? null,
          spot: d?.spot ?? null,
          floorStrike: win.floorStrike,
          trade: !!effDecision?.trade,
          contracts: effDecision?.contracts ?? null,
          fee: effDecision?.fee ?? null,
          cost: effDecision?.cost ?? null,
          quiet: !!eff?.active,
          quietCap: brain.quiet.cap,
          uncappedProbDir: brain.uncappedProbDir,
          buyersPct: brain.buyersPct,
          sellersPct: brain.sellersPct,
          brainVersion: brain.version,
          result: null,
          correct: null,
          pnl: null,
        }
      : null, [recordedRow, brain, win, eff, effDecision, d?.spot]);
  const dirColor = card?.direction === "UP" ? "var(--up)" : card?.direction === "DOWN" ? "var(--down)" : "var(--dim)";
  /* Stale as of this render (poll/error); ticking stale lives in Cockpit,
     sticky bar, and SignalStatusLine. */
  const stale = d ? isStaleData(d.fetchedAt, Date.now(), state.isError) : state.isError;
  const lockedTrade = recordedRow?.trade ? recordedRow : null;
  const visibleLedger = ledger.slice(0, 12);
  const [announce, setAnnounce] = useState("");
  const announceProb = card?.probDir ?? eff?.probDir ?? brain?.probDir ?? null;
  const announceKey = brain && win
    ? `${win.ticker}|${brain.direction}|${eff?.active ? "quiet" : "active"}|${d?.recorded ? "locked" : "preview"}|${effDecision?.trade ? "paper" : "notrade"}|${stale ? "stale" : "live"}|p${announceProb == null ? "—" : Math.round(announceProb / 5) * 5}`
    : null;
  const lastAnnounceKey = useRef<string | null>(null);
  useEffect(() => {
    if (!announceKey || !brain || announceKey === lastAnnounceKey.current) return;
    lastAnnounceKey.current = announceKey;
    setAnnounce(
      `Kronos call ${card?.direction ?? brain.direction} ${announceProb == null ? "probability unavailable" : `${announceProb.toFixed(1)} percent`}, ${complementLabel} ${(card?.flipRisk ?? (eff?.flipRisk ?? brain.flipRisk)).toFixed(1)} percent. ` +
      `${stale && !card?.locked ? "Data is stale, wait, no live trade. " : ""}` +
      `${(card?.quiet ?? eff?.active) ? "Quiet Zone, wait, confidence capped, no trade. " : ""}` +
      `${card?.locked ? "Minute-5 call locked. " : "Live preview, locks at minute 5. "}` +
      `${(card?.trade ?? effDecision?.trade) ? "Five dollar paper trade." : "No trade."}`,
    );
    // announceKey includes a 5-point probability bucket, so large swings re-announce.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [announceKey]);
  const tiers = ["S", "A", "B", "C"] as const;

  const [exporting, setExporting] = useState<"json" | "csv" | null>(null);
  const exportAllHistory = async (kind: "json" | "csv") => {
    if (exporting) return;
    setExporting(kind);
    try {
      downloadHistoryRows(kind, await fetchAllHistoryRows());
    } catch {
      // Keep the current view; the button can be pressed again.
    } finally {
      setExporting(null);
    }
  };

  const pullReady = pull >= 55;
  return (
    <div data-theme={theme} data-contrast={a11y.contrast ? "true" : "false"} data-text={a11y.largeText ? "large" : "normal"} className="kronos-themed min-h-screen text-[var(--text)]"
      onTouchStart={(e) => {
        const t = e.touches[0];
        const target = e.target as HTMLElement;
        pullStart.current = t && window.scrollY <= 0 && !target.closest("input, [role='dialog']")
          ? t.clientY : null;
      }}
      onTouchMove={(e) => {
        const t = e.touches[0];
        if (pullStart.current == null || !t || window.scrollY > 0) return;
        const dy = t.clientY - pullStart.current;
        setPull(dy > 0 ? Math.min(90, dy * 0.5) : 0);
      }}
      onTouchEnd={() => {
        if (pullReady && !refresh.isPending) {
          refresh.mutate();
          void state.refetch();
        }
        pullStart.current = null;
        setPull(0);
      }}>
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <div aria-live="polite" className="overflow-hidden text-center text-xs font-bold"
        style={{ height: refresh.isPending ? 28 : pull, color: "var(--accent)", transition: pull === 0 ? "height .2s" : undefined }}>
        <span className="inline-block pt-1.5">
          {refresh.isPending ? "⟳ Refreshing…" : pullReady ? "Release to refresh ⟳" : pull > 8 ? "Pull to refresh ↓" : ""}
        </span>
      </div>
      <div aria-live="polite" role="status" className="sr-only">{announce}</div>
      <main className="max-w-5xl mx-auto px-3 sm:px-4 pb-64">
        {/* masthead — Kronos, god of time */}
        <MenuSheet open={menuOpen} selected={menuSelected} onClose={() => setMenuOpen(false)} onSelect={selectSection} />
        {/* Bottom menu bar — always reachable, opens upward */}
        <div className="fixed bottom-0 inset-x-0 z-40 pb-safe border-t border-[var(--accent)]"
          style={{ background: "color-mix(in srgb, var(--bg) 92%, transparent)", backdropFilter: "blur(10px)", boxShadow: "0 -8px 28px rgba(0,0,0,.55), 0 -1px 0 rgba(212,169,78,.25)" }}>
          <StickyCallBar card={card} win={win ?? null} fetchedAt={d?.fetchedAt ?? null} pollError={state.isError} />
        <nav aria-label="Kronos sections">
          <div className="max-w-md mx-auto px-3 py-2.5">
            <button type="button" aria-label="Open menu" aria-haspopup="dialog" aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
              className="w-full min-h-12 flex items-center justify-center gap-2.5 rounded border border-[var(--accent)] px-4 py-2.5 text-base font-bold text-[var(--accent)]"
              style={{ background: "linear-gradient(180deg, var(--surface2), var(--surface))", boxShadow: "0 0 18px rgba(193,39,45,.35)" }}>
              <span aria-hidden>☰</span>
              <span>Menu</span>
              <span className="text-[var(--dim)] font-semibold">· {MENU_ITEMS.find((i) => i.id === menuSelected)?.label ?? "Call"}</span>
              <span aria-hidden>{menuOpen ? "▾" : "▴"}</span>
            </button>
          </div>
        </nav>
        </div>
        <header className="pt-3 pb-2 text-center">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1" role="group" aria-label="Theme">
              {THEMES.map((t) => (
                <button key={t.id} type="button" aria-pressed={theme === t.id}
                  aria-label={`${t.label} theme`}
                  onClick={() => setTheme(t.id)}
                  className="px-3 py-2 min-h-12 rounded-full border text-xs font-bold whitespace-nowrap"
                  style={theme === t.id
                    ? { borderColor: "var(--accent)", color: "var(--on-accent)", background: "linear-gradient(90deg, var(--crimson), var(--accent))" }
                    : { borderColor: "var(--border)", color: "var(--dim)", background: "var(--surface)" }}>
                  {t.label}
                </button>
              ))}
            </div>
            <span className="text-[10px] tracking-[0.22em] text-[var(--dim)] shrink-0 font-bold">PAPER ONLY</span>
          </div>
          <h1 className="font-engraved text-3xl font-black tracking-[0.3em] mt-2 text-[var(--accent)] glow-gold">
            <span className="text-[var(--crimson)] glow-red" aria-hidden>⧗ </span>KRONOS
          </h1>
          <p className="text-[10px] text-[var(--dim)] mt-0.5 tracking-wider">GOD OF TIME · BTC 15-MINUTE · 29-FACTOR BRAIN · QUIET ZONE · MINUTE-5 CALL · PULL ↓ TO REFRESH</p>
          <div className="flex items-center justify-center gap-2 flex-wrap mt-2" role="group" aria-label="Accessibility settings">
            <button type="button" aria-pressed={a11y.contrast} aria-label="High contrast"
              onClick={() => setA11y({ ...a11y, contrast: !a11y.contrast })}
              className="px-3 py-2 min-h-12 rounded-full border text-xs font-bold"
              style={a11y.contrast
                ? { borderColor: "var(--accent)", color: "var(--on-accent)", background: "linear-gradient(90deg, var(--crimson), var(--accent))" }
                : { borderColor: "var(--border)", color: "var(--dim)", background: "var(--surface)" }}>
              ◐ High contrast {a11y.contrast ? "✓ On" : "Off"}
            </button>
            <button type="button" aria-pressed={a11y.largeText} aria-label="Larger text"
              onClick={() => setA11y({ ...a11y, largeText: !a11y.largeText })}
              className="px-3 py-2 min-h-12 rounded-full border text-xs font-bold"
              style={a11y.largeText
                ? { borderColor: "var(--accent)", color: "var(--on-accent)", background: "linear-gradient(90deg, var(--crimson), var(--accent))" }
                : { borderColor: "var(--border)", color: "var(--dim)", background: "var(--surface)" }}>
              A+ Larger text {a11y.largeText ? "✓ On" : "Off"}
            </button>
          </div>
          <div className="mt-2 h-px bg-gradient-to-r from-transparent via-[var(--accent)] to-transparent" aria-hidden />
        </header>

        {(() => {
          // Honest banner: navigator offline alone never claims feeds are
          // unreachable while fresh readings are still arriving. Show it
          // only when refreshes are actually failing or the reading is stale.
          const ageSec = d ? (Date.now() - new Date(d.fetchedAt).getTime()) / 1000 : Infinity;
          const feedsFailing = state.isError || (d != null && !brain) || ageSec > 45;
          return (!state.isPending && feedsFailing && (!online || state.isError || (d != null && !brain) || ageSec > 45));
        })() && (
          <div role="alert" className="panel p-4 mt-2 text-center" style={{ borderColor: "var(--crimson)", boxShadow: "0 0 18px rgba(193,39,45,.4)" }}>
            <p className="font-bold" style={{ color: "var(--down)" }}>
              ⚠ {!online ? "You are offline and the live reading has stopped updating" : "Live feeds are unreachable right now"}
            </p>
            <p className="text-sm text-[var(--dim)] mt-1 leading-snug">
              {!online
                ? "Kronos cannot reach the live price feeds without a connection. "
                : "The price feeds did not answer, so there is no live call to show — nothing is being guessed. "}
              {d
                ? `Showing the last reading from ${new Date(d.fetchedAt).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", second: "2-digit" })} ET; your record and history below are safe. `
                : "Your record and history are safe. "}
              This banner clears by itself when the connection returns.
            </p>
            <button type="button" className="mt-3 px-5 py-2 min-h-12 rounded border border-[var(--accent)] text-[var(--accent)] font-bold"
              onClick={() => { void state.refetch(); }}>
              ⟳ Try again now
            </button>
          </div>
        )}
        {state.isPending && <p className="py-16 text-center text-[var(--dim)]">Reading the feeds…</p>}
        {state.error && !d && <PublicFeed onRetry={() => void state.refetch()} />}

        {d && (
          <>
            <div className="flex items-center justify-between gap-2 flex-wrap mt-1 mb-3">
              <p className="text-sm">
                {win ? <>{etTime(win.openTime)}–{etTime(win.closeTime)} ET window</> : "No open window"}
                {win && <span className="text-[var(--dim)]"> · closes in <span className="text-[var(--text)] font-semibold"><CountdownText closeTime={win.closeTime} /></span> · minute <ElapsedMinText openTime={win.openTime} /></span>}
              </p>
              <div className="flex items-center gap-3">
                <p className="text-xs text-[var(--dim)]">
                  Updated {new Date(d.fetchedAt).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", second: "2-digit" })} ET
                  {d.error && brain ? ` · ${d.error}` : ""}
                </p>
                <button type="button" aria-label="Refresh now and record or grade if due"
                  className="px-4 py-2 min-h-12 rounded border border-[var(--accent)] text-[var(--accent)] text-sm font-bold disabled:opacity-50"
                  disabled={refresh.isPending} onClick={() => refresh.mutate()}>
                  {refresh.isPending ? "Refreshing…" : "⟳ Refresh"}
                </button>
              </div>
            </div>

            <Cockpit d={d} card={card ?? {
              locked: false, direction: null, probDir: null, probUp: null, flipRisk: null, askDir: null, edge: null,
              spot: null, floorStrike: win?.floorStrike ?? 0, trade: false, contracts: null, fee: null, cost: null,
              quiet: false, uncappedProbDir: null, buyersPct: null, sellersPct: null, brainVersion: null,
              result: null, correct: null, pnl: null,
            }} lockedTrade={lockedTrade} currentRow={recordedRow} pollError={state.isError} />

            {brain && win && card ? (
              <div id="kronos-call" className="grid gap-3 md:grid-cols-2" style={{ scrollMarginTop: 16 }}>
                {/* SIGNAL */}
                <Panel title="⧗ SIGNAL" right={
                  <span className="text-xs text-[var(--dim)]">{card.locked ? "recorded row" : `${brain.availableCount}/29 factors live`}</span>
                }>
                  {d.scheduler.warning && (
                    <div role="alert" className="mt-2 rounded border border-[var(--crimson)] px-3 py-2 text-center text-xs leading-snug" style={{ color: "var(--down)", background: "rgba(193,39,45,.08)" }}>
                      ⚠ {d.scheduler.warning}
                    </div>
                  )}
                  {(card.quiet || (!card.locked && brain.wait.active)) && (
                    <div className="mt-2 rounded border border-[var(--crimson)] px-3 py-2 text-center" style={{ boxShadow: "0 0 16px rgba(193,39,45,.4)" }}>
                      <span className="font-engraved font-bold tracking-[0.3em]" style={{ color: "var(--down)" }}>
                        {card.locked ? "⧗ LOCKED · QUIET / WAIT" : "⧗ WAIT — NO PAPER TRADE"}
                      </span>
                      <p className="text-sm mt-1 leading-snug">
                        {recordedRow?.quiet
                          ? `WAIT at lock — conditions were too close to risk $5 on, so confidence was capped and no paper trade was taken.`
                          : brain.wait.plainReason ?? eff?.reasons.join(" · ")}
                      </p>
                      <p className="text-xs text-[var(--dim)] mt-1 leading-snug">
                        {recordedRow?.quiet && card.uncappedProbDir != null
                          ? `Shadow would-call (weight 0): ${card.direction} ${card.uncappedProbDir.toFixed(1)}% uncapped at lock — it did not move the call or the $5 book.`
                          : `${brain.wait.shadowWouldCall.label}.`}
                        {brain.shadows.signs && <> M10 sign shadow would-call (weight 0): {brain.shadows.signs.direction} {brain.shadows.signs.probUp.toFixed(1)}% UP — corrected-signs read only, never the call.</>}
                      </p>
                      {!recordedRow?.quiet && eff?.reasons.length ? (
                        <p className="text-xs text-[var(--dim)] mt-1 leading-snug">Detail: {eff.reasons.join(" · ")}</p>
                      ) : null}
                    </div>
                  )}
                  <div className="text-center py-3">
                    <div className={`font-engraved text-7xl font-black tracking-wide ${card.direction === "UP" ? "glow-gold" : "glow-red"}`} style={{ color: dirColor }}>
                      {card.direction === "UP" ? "▲ UP" : card.direction === "DOWN" ? "▼ DOWN" : "—"}
                    </div>
                    <div className="text-4xl font-bold mt-2">{card.probDir == null ? "—" : <>{card.probDir.toFixed(1)}<span className="text-xl text-[var(--dim)]">%</span></>}</div>
                    <p className="text-xs text-[var(--dim)] mt-1">
                      UP {pct1(card.probUp)} · DOWN {card.probUp == null ? "—" : `${(100 - card.probUp).toFixed(1)}%`} · {complementLabel} {pct1(card.flipRisk)}
                      {card.quiet && <> · capped {card.locked ? "at lock" : `at ${card.quietCap != null ? card.quietCap.toFixed(1) : "server cap"}`}{card.uncappedProbDir != null ? ` (uncapped ${card.uncappedProbDir.toFixed(1)})` : ""}</>}
                    </p>
                    {card.locked ? (
                      <p className="text-xs mt-3 text-[var(--accent)]">
                        ⧗ LOCKED · Minute-5 call locked: {card.direction === "UP" ? "▲" : "▼"} {card.direction} {card.probDir?.toFixed(1)}
                        {` · ${brainVersionLabel(card.brainVersion)}`}
                        {recordedRow?.late ? ` (recorded late, min ${recordedRow.recordMinute?.toFixed(1)})` : ` (min ${recordedRow?.recordMinute?.toFixed(1)})`}
                        {card.trade ? " · $5 paper" : " · NO TRADE"}
                      </p>
                    ) : (
                      <SignalStatusLine fetchedAt={d.fetchedAt} pollError={state.isError} openTime={win.openTime} closeTime={win.closeTime} />
                    )}
                  </div>
                  {lockedTrade ? (
                    <div className="mt-2 rounded border border-[var(--accent)] px-4 py-3 text-center">
                      <span className="font-engraved font-bold tracking-[0.25em]" style={{ color: "var(--up)" }}>
                        ✓ $5 PAPER TRADE · LOCKED
                      </span>
                      <p className="text-sm font-bold mt-1">
                        <span style={{ color: "var(--up)" }}>{tradeSizeText(card.contracts, card.fee, card.cost)}</span>
                        {" · "}<span style={{ color: card.pnl == null ? "var(--dim)" : card.pnl >= 0 ? "var(--up)" : "var(--down)" }}>{fmtPnl(card.pnl)}</span>
                      </p>
                      <LockReceiptLine receipt={lockedTrade.lockReceipt} className="mt-1" />
                      {lockedTrade.late && (
                        <p className="text-xs mt-1" style={{ color: "var(--down)" }}>
                          ⚠ Locked late at minute {lockedTrade.recordMinute?.toFixed(1) ?? "?"} — missed the minute-5 timer.
                        </p>
                      )}
                      <p className="text-xs text-[var(--dim)] mt-1">{lockedTrade.late ? "This paper trade stays fixed even if the live price moves away." : "Locked at minute 5. This paper trade stays fixed even if the live price moves away."}</p>
                    </div>
                  ) : card.locked ? (
                    <div className="mt-2 rounded border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-center">
                      <span className="font-engraved font-bold tracking-[0.25em]" style={{ color: "var(--accent)" }}>✕ NO TRADE</span>
                      <p className="text-xs text-[var(--dim)] mt-1">Locked minute-5 call recorded NO TRADE. The call and its confidence stay fixed even if the live price moves away.</p>
                    </div>
                  ) : stale ? (
                    <div className="mt-2 rounded border border-[var(--crimson)] px-4 py-3 text-center">
                      <span className="font-engraved font-bold tracking-[0.25em]" style={{ color: "var(--down)" }}>⚠ STALE / WAIT — NO LIVE TRADE</span>
                      <p className="text-xs text-[var(--dim)] mt-1">Data is stale or the poll failed. The last reading above is not a live trade decision.</p>
                    </div>
                  ) : effDecision && (
                    <div className={`mt-2 rounded border px-4 py-3 text-center ${effDecision.trade ? "border-[var(--accent)]" : "border-[var(--border)] bg-[var(--surface)]"}`}>
                      <span className="font-engraved font-bold tracking-[0.25em]" style={{ color: effDecision.trade ? "var(--up)" : "var(--accent)" }}>
                        {effDecision.trade ? "✓ $5 PAPER TRADE · SERVER DECISION" : "✕ NO TRADE"}
                      </span>
                      {effDecision.trade && effDecision.contracts != null && effDecision.fee != null && effDecision.cost != null && (
                        <p className="text-sm font-bold mt-1" style={{ color: "var(--up)" }}>
                          {fmtContracts(effDecision.contracts)} contracts · fee ${effDecision.fee.toFixed(2)} · entry cost ${effDecision.cost.toFixed(2)}
                        </p>
                      )}
                      <p className="text-xs text-[var(--dim)] mt-1">{effDecision.reason}. Direction is called either way — price discipline only gates the paper money.</p>
                    </div>
                  )}
                  {brain.staleWarning && <p className="text-xs text-[var(--down)] mt-2 text-center">{brain.staleWarning}</p>}
                </Panel>

                {/* CONFIDENCE */}
                <Panel title="CONFIDENCE" right={<span className="text-xs text-[var(--dim)]">{card.locked ? "recorded row" : "exact 1-decimal"}</span>}>
                  <div className="py-2">
                    <Gauge probDir={card.probDir} flipRisk={card.flipRisk} direction={card.direction} />
                    <div className="grid grid-cols-2 gap-2 mt-3">
                      <Tile label="UP" value={pct1(card.probUp)} color="var(--up)" />
                      <Tile label="DOWN" value={card.probUp == null ? "—" : `${(100 - card.probUp).toFixed(1)}%`} color="var(--down)" />
                    </div>
                    <p className="text-xs text-[var(--dim)] mt-3 text-center">
                      {card.quiet
                        ? `Quiet Zone cap${card.locked ? " (at lock)" : card.quietCap != null ? ` ${card.quietCap.toFixed(1)}` : ""}: gauge shows capped ${pct1(card.probDir)} — uncapped brain read ${pct1(card.uncappedProbDir)} is shadow-logged, never displayed as high confidence in chop.`
                        : "A ~50% lean is a coin flip. NO TRADE never means no call — it means the price wasn't worth $5."}
                      {card.locked ? " Values come from the recorded row." : ""}
                    </p>
                  </div>
                </Panel>

                {/* LIVE TELEMETRY */}
                <Panel title="LIVE TELEMETRY" right={<span className="text-xs text-[var(--dim)]">minute <ElapsedMinText openTime={win.openTime} /> / 15</span>}>
                  <div className="grid grid-cols-2 gap-2 mt-2">
                    <Tile label="TARGET (FLOOR STRIKE)" value={money(card.floorStrike)} />
                    <Tile label="SPOT (CONSTITUENT MEDIAN)" value={money(card.spot)} />
                    <Tile label="SPOT VS TARGET" value={card.spot == null ? "—" : `${card.spot - card.floorStrike >= 0 ? "+" : "−"}${money(Math.abs(card.spot - card.floorStrike))}`}
                      color={card.spot == null ? undefined : card.spot - card.floorStrike >= 0 ? "var(--up)" : "var(--down)"} />
                    <Tile label={"ASK " + (card.direction ?? "—")} value={cents(card.askDir)} />
                    <Tile label="YES ASK / BID" value={`${cents(win.yesAsk)} / ${cents(win.yesBid)}`} />
                    <Tile label="NO ASK / BID" value={`${cents(win.noAsk)} / ${cents(win.noBid)}`} />
                  </div>
                  {card.locked && (
                    <p className="text-[11px] text-[var(--dim)] mt-2 text-center leading-snug">
                      Call, target, spot, ask, and P&amp;L are the recorded row values. YES/NO ask and bid remain live book quotes.
                    </p>
                  )}
                  <WindowProgress openTime={win.openTime} closeTime={win.closeTime} />
                  <p className="text-xs text-[var(--dim)] mt-2 text-center">
                    {d.spots.map((s) => `${s.name} ${money(s.price)}`).join(" · ")}
                  </p>
                  <p className="text-xs mt-1.5 text-center"><FreshnessLive d={d} /></p>
                </Panel>

                {/* ORDER FLOW */}
                <Panel title="ORDER FLOW" right={<span className="text-xs text-[var(--dim)]">{card.locked ? "recorded row" : "taker flow"}</span>}>
                  {card.buyersPct != null && card.sellersPct != null ? (
                    <div className="mt-2">
                      <div className="flex h-4 rounded overflow-hidden border border-[var(--border)]" aria-label={`Buyers ${card.buyersPct.toFixed(1)} percent, sellers ${card.sellersPct.toFixed(1)} percent`}>
                        <div style={{ width: `${card.buyersPct}%`, background: "var(--accent)", boxShadow: "inset 0 0 12px rgba(0,0,0,.35)" }} />
                        <div style={{ width: `${card.sellersPct}%`, background: "var(--crimson)", boxShadow: "inset 0 0 12px rgba(0,0,0,.35)" }} />
                      </div>
                      <div className="flex justify-between text-sm mt-1.5">
                        <span style={{ color: "var(--up)" }}>BUYERS {card.buyersPct.toFixed(1)}%</span>
                        <span style={{ color: "var(--down)" }}>SELLERS {card.sellersPct.toFixed(1)}%</span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-[var(--dim)] mt-2">Buyers/sellers unavailable from the listed factors right now — labeled, never invented.</p>
                  )}
                  <div className="grid grid-cols-2 gap-2 mt-3">
                    <Tile label={"ASK " + (card.direction ?? "—")} value={cents(card.askDir)} />
                    <Tile label="EDGE" value={card.edge != null ? `${(card.edge * 100).toFixed(1)}pts` : "—"}
                      color={card.edge != null ? (card.edge >= 0 ? "var(--up)" : "var(--down)") : undefined} />
                    <Tile label="YES ASK / BID" value={`${cents(win.yesAsk)} / ${cents(win.yesBid)}`} />
                    <Tile label="NO ASK / BID" value={`${cents(win.noAsk)} / ${cents(win.noBid)}`} />
                  </div>
                  {card.locked ? (
                    <p className="text-xs text-[var(--dim)] mt-3 text-center">Recorded call and $5 decision stand fixed. YES/NO ask and bid remain live book quotes.</p>
                  ) : effDecision && (
                    <p className="text-xs text-[var(--dim)] mt-3 text-center">{effDecision.reason}</p>
                  )}
                </Panel>
              </div>
            ) : (
              <div className="panel p-4 py-10 text-center text-[var(--dim)]">{d.error ?? "Live feeds unavailable."}</div>
            )}

            <ChartPanel d={d} quietUsd={quietPref.usd} />

            {/* DEEP THINK QUIET ZONE CARD + DETAIL + RADAR (all radar shadow weight 0) */}
            <QuietZoneCard d={d} pref={quietPref} setPref={setQuietPref} eff={eff} counters={d.quietCounters} />
            <AlertsCard ticker={win?.ticker ?? null} refreshSignal={`${win?.ticker ?? ""}|${ledgerTotal}|${d.record.right + d.record.wrong}`} />
            <DiscordAlertsCard win={win ?? null} recorded={d.recorded} />
            <QuietPanel d={d} />
            {d.radar ? (
              <>
                <div id="kronos-radar" style={{ scrollMarginTop: 16 }}>
                  <RadarCards radar={d.radar} />
                </div>
                <div className="grid gap-3 md:grid-cols-2 mt-3 items-start">
                  <div id="kronos-radar-flip" style={{ scrollMarginTop: 16 }}><FlipPanel radar={d.radar} /></div>
                  <div id="kronos-radar-lens" style={{ scrollMarginTop: 16 }}><LensPanel radar={d.radar} /></div>
                  <div id="kronos-radar-weather" style={{ scrollMarginTop: 16 }}><WeatherPanel radar={d.radar} /></div>
                  <div id="kronos-radar-scalp" style={{ scrollMarginTop: 16 }}><ScalpPanel radar={d.radar} /></div>
                </div>
                <div id="kronos-radar-shadow12" className="mt-3" style={{ scrollMarginTop: 16 }}><Shadow12Panel radar={d.radar} /></div>
                <p className="text-xs text-[var(--dim)] mt-2 text-center">
                  Radar evidence ({d.radarLog.aggregateScope}): {d.radarLog.logged} minute-5 readings logged · {d.radarLog.graded} graded · {d.radarLog.pending} pending
                  {d.radarLog.graded > 0 && <> · paired Brier (n={d.radarLog.brierN}) flip {d.radarLog.brierFlip?.toFixed(3) ?? "—"}{d.radarLog.brierFlipN !== d.radarLog.brierN ? ` (n=${d.radarLog.brierFlipN})` : ""} / lens {d.radarLog.brierLens?.toFixed(3) ?? "—"} / weather {d.radarLog.brierWeather?.toFixed(3) ?? "—"} vs brain (displayed capped probUp — same definition as headline Brier) {d.radarLog.brierBrain?.toFixed(3) ?? "—"} vs market {d.radarLog.brierMarket?.toFixed(3) ?? "—"} · scalp OPEN {d.radarLog.scalpOpen} ({d.radarLog.scalpOpenRight} settled on pick side)</>}
                  {" "}· checkpoints 100 interim / 200 primary · late (&gt;min 6.5) readings {d.radarLog.lateLogged} excluded from paired Brier · flip converts with the 29-factor brain leader (Extreme-era rows excluded from flip Brier only) · flip/lens/weather/scalp/Shadow12 all shadow weight 0 — none moves the call
                </p>
                {d.radarLog.tau && (
                  <div className="panel p-4 mt-3" aria-label="Tau effective lens paired Brier by stratum">
                    <h3 className="panel-title">τ<sub>eff</sub> LENS · PAIRED BRIER BY STRATUM <ShadowBadge /></h3>
                    <p className="text-xs text-[var(--dim)] mt-1">
                      {d.radarLog.tau.logged} strata reading(s) logged · {d.radarLog.tau.graded} graded ·
                      identical windows per stratum (τ<sub>eff</sub> vs live lens vs brain vs market)
                    </p>
                    <div className="mt-2">
                      {d.radarLog.tau.strata.map((row) => (
                        <p key={row.stratum} className="text-sm py-1.5 border-b border-[var(--border)] flex flex-wrap gap-x-2 justify-between">
                          <span>{row.stratum} <span className="text-[var(--dim)]">n={row.n}</span></span>
                          <span className="text-[var(--dim)]">
                            τ<sub>eff</sub> <strong className="text-[var(--text)]">{row.brierTau?.toFixed(3) ?? "—"}</strong>
                            {" "}· lens {row.brierLens?.toFixed(3) ?? "—"} · brain {row.brierBrain?.toFixed(3) ?? "—"} · market {row.brierMarket?.toFixed(3) ?? "—"}
                            {row.deltaTauMinusLens != null && <> · Δ {row.deltaTauMinusLens >= 0 ? "+" : ""}{row.deltaTauMinusLens.toFixed(3)}</>}
                          </span>
                        </p>
                      ))}
                    </div>
                    <Note>{d.radarLog.tau.note}</Note>
                  </div>
                )}
                <div className="panel p-4 mt-3" aria-label="Methodology A shadow cohorts">
                  <h3 className="panel-title">METHODOLOGY A SHADOWS <ShadowBadge /></h3>
                  <p className="text-xs text-[var(--dim)] mt-1">
                    Era {d.methodology.era} from {d.methodology.boundary} · {d.methodology.aggregateScope}.
                    M9 settlement-shaped and M10 corrected-signs shadows run at weight 0 — neither moves the call, $5 book, or record.
                    {brain?.shadows.settlement && <> Live M9 shadow read (weight 0): {brain.shadows.settlement.probUp.toFixed(1)}% UP ({brain.shadows.settlement.direction}, {brain.shadows.settlement.stratum}). Locked-print estimate (proxy prints) — not official BRTI; grading uses official Kalshi settlement only.</>}
                    {brain?.shadows.signs && <> Live M10 shadow would-call (weight 0): {brain.shadows.signs.probUp.toFixed(1)}% UP ({brain.shadows.signs.direction}{brain.shadows.signs.buyersPctCorrected != null ? `, corrected buyers ${brain.shadows.signs.buyersPctCorrected.toFixed(1)}%` : ""}).</>}
                  </p>
                  <div className="mt-2 rounded border px-3 py-2" style={{ borderColor: d.methodology.m10Review.reviewDue ? "var(--crimson)" : "var(--border)" }}
                    aria-label="M10 sign shadow fast-track review packet">
                    <p className="text-sm font-bold" style={{ color: d.methodology.m10Review.reviewDue ? "var(--down)" : "var(--accent)" }}>
                      {d.methodology.m10Review.reviewDue
                        ? `⚑ M10 SIGN SHADOW REVIEW DUE — paired n=${d.methodology.m10Review.pairedN} reached n=${d.methodology.m10Review.reviewAtN}`
                        : `M10 sign shadow review packet — paired n=${d.methodology.m10Review.pairedN} of ${d.methodology.m10Review.reviewAtN} (${d.methodology.m10Review.remainingToReview} to go)`}
                    </p>
                    <p className="text-xs text-[var(--dim)] mt-1 leading-snug">
                      Paired Brier (identical windows): shadow {d.methodology.m10Review.brierShadow?.toFixed(3) ?? "—"}
                      {" "}· brain {d.methodology.m10Review.brierBrain?.toFixed(3) ?? "—"} · market {d.methodology.m10Review.brierMarket?.toFixed(3) ?? "—"}
                      {d.methodology.m10Review.deltaShadowMinusBrain != null && <> · Δ vs brain {d.methodology.m10Review.deltaShadowMinusBrain >= 0 ? "+" : ""}{d.methodology.m10Review.deltaShadowMinusBrain.toFixed(3)}</>}
                      {d.methodology.m10Review.deltaShadowMinusMarket != null && <> · Δ vs market {d.methodology.m10Review.deltaShadowMinusMarket >= 0 ? "+" : ""}{d.methodology.m10Review.deltaShadowMinusMarket.toFixed(3)}</>}
                      {" "}· hypothetical after-fee $5 book: {fmtPnlSigned(d.methodology.m10Review.afterFee.pnl)}
                      {" "}({d.methodology.m10Review.afterFee.wins}–{d.methodology.m10Review.afterFee.losses} on {d.methodology.m10Review.afterFee.trades} would-trades, n={d.methodology.m10Review.afterFee.n} with stored ask)
                    </p>
                    <p className="text-xs text-[var(--dim)] mt-1 leading-snug">{d.methodology.m10Review.note} {d.methodology.m10Review.afterFee.label}.</p>
                  </div>
                  <div className="mt-2">
                    {d.methodology.shadows.map((row) => (
                      <p key={`${row.kind}-${row.stratum}`} className="text-sm py-1.5 border-b border-[var(--border)] flex flex-wrap gap-x-2 justify-between">
                        <span>{row.kind === "m9-settlement" ? "M9 settlement" : "M10 signs"} · {row.stratum} <span className="text-[var(--dim)]">logged {row.logged} · graded {row.graded} · n={row.brierN}</span></span>
                        <span className="text-[var(--dim)]">
                          shadow <strong className="text-[var(--text)]">{row.brierShadow?.toFixed(3) ?? "—"}</strong>
                          {" "}· brain {row.brierBrain?.toFixed(3) ?? "—"} · market {row.brierMarket?.toFixed(3) ?? "—"}
                        </span>
                      </p>
                    ))}
                  </div>
                  <Note>{d.methodology.pairedBrierLabel}. Promotion needs paired evidence at the stated checkpoints plus owner approval — never automatic.</Note>
                </div>
              </>
            ) : (
              <div id="kronos-radar" style={{ scrollMarginTop: 16 }} className="panel p-4 mt-3 text-center text-[var(--dim)] text-sm">⚠ Radar shadow unavailable — the live feeds did not answer this refresh. The 29-factor call is unaffected. Labeled, never invented.</div>
            )}

            {/* RECORD + INITIAL CALL LIVE FEED */}
            <div className="grid gap-3 md:grid-cols-2 mt-3 items-start">
              <Panel id="kronos-record" title="⧗ THE RECORD" right={<span className="text-xs text-[var(--dim)]">eras separate · official settlement</span>}>
                <p className="text-xs text-[var(--dim)] mt-1">On-time minute-5 record by era — separate, never pooled · graded on official settlement only (final-60s BRTI average, tie = UP). This standalone record shows its own rows only; Space numbers are never imported here.</p>
                <div className="mt-3 space-y-1">
                  <EraRecordLines d={d} />
                </div>
                <div className="mt-3 pt-2 border-t border-[var(--border)] space-y-1">
                  <BookRecordLines d={d} />
                  <p className="text-xs text-[var(--dim)]">Integer and fractional legacy books are separate, never pooled. Brier per era above uses the displayed (Quiet-capped) probUp definition.</p>
                </div>
                <RecordSparkline
                  ledger={ledger.filter((r) => r.brainVersion === "kronos29-mA-2026-12-28" && r.gateVersion === "mA-L2-integer-per-level-fees-2026-12-28")}
                  totalPnl={d.record.books.integer.pnl}
                  gradedTotal={d.record.eras.methodologyA.right + d.record.eras.methodologyA.wrong} />
                {ledgerTotal > 0 && (
                  <div className="flex gap-2 mt-4 flex-wrap">
                    <button type="button" disabled={exporting !== null} className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold disabled:opacity-50" onClick={() => void exportAllHistory("json")}>{exporting === "json" ? "Exporting…" : "Export JSON"}</button>
                    <button type="button" disabled={exporting !== null} className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold disabled:opacity-50" onClick={() => void exportAllHistory("csv")}>{exporting === "csv" ? "Exporting…" : "Export CSV"}</button>
                    <button type="button" className="px-4 py-2 min-h-12 rounded border text-sm font-semibold"
                      style={{ borderColor: "var(--accent)", color: "var(--accent)" }}
                      onClick={() => { setMenuSelected("audit"); document.getElementById("kronos-audit")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
                      Open History &amp; Audit ↓
                    </button>
                  </div>
                )}
              </Panel>

              <Panel title="INITIAL CALL · LIVE FEED" right={<span className="text-xs text-[var(--dim)]">latest {Math.min(12, ledgerTotal)} of {ledgerTotal} calls</span>}>
                {ledgerTotal === 0 ? (
                  <p className="text-sm text-[var(--dim)] py-4">No calls recorded yet. The first minute-5 call starts the record — nothing backfilled, nothing invented.</p>
                ) : (
                  <>
                    <div>{visibleLedger.map((r) => <LedgerRowView key={r.id} r={r} />)}</div>
                    {ledgerTotal > 12 && (
                      <button type="button" className="px-4 py-2 min-h-12 rounded border border-[var(--border)] text-sm font-semibold mt-3"
                        onClick={() => { setMenuSelected("audit"); document.getElementById("kronos-audit")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
                        Open full history · audit ({ledgerTotal}) ↓
                      </button>
                    )}
                  </>
                )}
              </Panel>
            </div>

            {/* FULL HISTORY + AUDIT: filters, per-window settlement proof, card ↔ row check */}
            <Suspense fallback={<div className="panel p-4 mt-3 text-sm text-[var(--dim)]">Loading history &amp; audit…</div>}>
              <AuditPanel refreshSignal={`${ledgerTotal}|${d.record.right}|${d.record.wrong}|${d.record.pending}`} />
            </Suspense>

            {/* FEED HEALTH + CALIBRATION + FACTOR SCOREBOARD */}
            <EvidencePanel d={d} />

            {/* 29 FACTORS */}
            {brain && (
              <Panel id="kronos-brain" title="THE 29 FACTORS" className="mt-3"
                right={<span className="text-xs text-[var(--dim)]">{brain.availableCount} live now</span>}>
                <p className="text-xs text-[var(--dim)] leading-snug mt-1">
                  All 29 factors form the brain — the call comes from these alone. Kronos is not market-blind:
                  factor 16 (Prediction-market gap) reads the Kalshi market price, so brain-vs-market comparisons
                  are not independent. {brain.availableCount} live now;
                  unavailable factors carry weight 0.0%, are labeled, and are never invented —
                  weights renormalize transparently over the live factors. Score + = UP pressure, − = DOWN.
                </p>
                <FactorHeatmap factors={brain.factors} />
                <div className="grid gap-x-8 lg:grid-cols-2">
                  {tiers.map((tier) => (
                    <div key={tier} className="mt-4">
                      <h3 className="font-engraved tracking-[0.3em] text-[var(--crimson)] font-bold" style={{ color: "var(--down)" }}>TIER {tier}</h3>
                      <div>
                        {brain.factors.filter((f) => f.tier === tier).map((f) => <FactorRow key={f.rank} f={f} />)}
                      </div>
                    </div>
                  ))}
                </div>
              </Panel>
            )}

            <footer id="kronos-more" style={{ scrollMarginTop: 16 }} className="mt-6 text-xs text-[var(--dim)] leading-relaxed border-t border-[var(--border)] pt-3">
              <p>⧗ Paper only — no orders, no keys, public feeds only (Kalshi, Coinbase, Kraken, Bitstamp, Gemini, OKX incl. liquidation orders, Deribit, mempool.space, DeFiLlama, GDELT, CoinDesk/Cointelegraph RSS). Factor 16 (Prediction-market gap) reads the Kalshi market price — Kronos is not market-blind, and brain-vs-market Brier is not an independent comparison. Factors 8/11/22/24 are labeled proxies — snapshot-diff book depth (not a true cancel feed), OKX-only liquidations, sampled whale txs + stablecoin supply, news tone/velocity (ETF flows not included, no keyless source). Spot is the constituent median, an approximation of BRTI; locked-print estimates are proxy prints, not official BRTI; grading uses Kalshi's official settlement only.</p>
              <p className="mt-1">Quiet Zone: your $ threshold (default $40, Kronos pick) replaces the near-target distance in the live read; canonical brain near target (≤5bp/≤0.35σ) with chop (HMM ≥45%) and/or low vol (σ1m &lt;0.035%/min), or chop+low vol+low edge (&lt;4.0pts) → QUIET/WAIT, confidence capped at the server Quiet cap{brain ? ` (currently ${brain.quiet.cap.toFixed(1)})` : ""}, NO TRADE forced, exact reasons labeled, uncapped vs capped shadow-logged and graded on official settlement. Record rules unchanged.</p>
              <p className="mt-1">Brain: the original 29 factors alone (including factor 16's Kalshi market-price input) — available factors weighted, unavailable weight 0, labeled, never invented, renormalized transparently. Flip Radar, Settlement Lens, Weather Ensemble (10,000 paths), Scalp Radar, Shadow12, and the τ<sub>eff</sub> lens are shadow/display weight 0 and never move the call, $5 book, or record; minute-5 radar readings are logged and Brier-graded. Earlier windows keep their recorded brain tag and graded history exactly as recorded — nothing rewritten or regraded.</p>
              <p className="mt-1">Methodology A era (from 2026-12-28): HMM underflow = chop unknown (null, not 0%) → Quiet fail-closed WAIT; direction decided on the exact probability (display half-up, so 49.96% shows 50.0 but records DOWN); paper fills are whole contracts with fees rounded up per book level; aggregates are lifetime with no rolloff and one headline Brier definition (displayed capped probUp); Quiet counters are server-canonical. M9 settlement-shaped and M10 corrected-signs (incl. Coinbase maker-side flip) shadows run weight 0. History before the boundary keeps its recorded tags and values — nothing rewritten.</p>
              <p className="mt-1">A ~50% lean is a coin flip. NO TRADE never means no call — it means the price wasn't worth $5.</p>
              {typeof window !== "undefined" && window.__KRONOS_BUILD__ && (
                <p className="mt-1">Build {window.__KRONOS_BUILD__.version} · {window.__KRONOS_BUILD__.builtAt.slice(0, 10)}</p>
              )}
            </footer>
          </>
        )}
      </main>
    </div>
  );
}
