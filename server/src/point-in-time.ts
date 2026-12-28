// Point-in-time input receipt helpers (audit C1). Each of the 29 factors
// stores BOTH timestamps of the newest input it used: receivedAt (when the
// fetch leg that carried it completed — never fetch-start) and sourceAt
// (the newest source/data timestamp inside the payload, null when the
// source carries none), plus a SHA-256 fingerprint of the canonical input
// values at the lock. The receipt check rejects a factor when EITHER
// timestamp is later than the scheduled minute-5 lock time (open time +
// 5 minutes, plus the fetch grace stored on the row at lock time), not the
// later actual record time on a late lock. Slow legs fetched minutes
// earlier keep their real completion time; nothing is stamped fresh.
// Receipt v1 rows (single synthetic timestamp) still parse, with
// receivedAt/sourceAt null and the legacy timestamp checked as before.
import { createHash } from "node:crypto";

export type FactorInputProbe = {
  rank: number;
  /** Legacy single timestamp; effective time is max(at, receivedAt, sourceAt). */
  at?: number;
  /** Fetch-leg completion time (receipt), epoch ms. */
  receivedAt?: number | null;
  /** Newest source/data timestamp in the payload, epoch ms; null if none. */
  sourceAt?: number | null;
  data: unknown;
};

export type FactorInputReceipt = {
  rank: number;
  /** Effective input time: max(receivedAt, sourceAt) — both are checked. */
  timestamp: string;
  receivedAt: string | null;
  sourceAt: string | null;
  fingerprint: string;
};

export type PointInTimeSummary = {
  version: number;
  lockedAt: string | null;
  ok: boolean;
  checked: number;
  afterLock: number[];
  latestTimestamp: string | null;
  latestReceivedAt: string | null;
  latestSourceAt: string | null;
};

export type PointInTimeReceipt = PointInTimeSummary & {
  factors: FactorInputReceipt[];
};

function canonicalValue(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number") return Number.isFinite(value) ? JSON.stringify(value) : "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalValue).join(",")}]`;
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalValue(obj[k])}`).join(",")}}`;
  }
  return JSON.stringify(String(value));
}

/** Deterministic JSON: object keys are sorted so equal inputs get equal fingerprints. */
export function canonicalJson(value: unknown): string {
  return canonicalValue(value);
}

export function fingerprintInput(data: unknown): string {
  return createHash("sha256").update(canonicalJson(data)).digest("hex");
}

const isoOrNull = (ms: number | null | undefined): string | null =>
  ms != null && Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;

export function buildFactorInputReceipt(
  probes: FactorInputProbe[], lockedAtMs: number, scheduledLockAtMs = lockedAtMs,
): PointInTimeReceipt {
  const checkMs = Number.isFinite(scheduledLockAtMs) ? scheduledLockAtMs : lockedAtMs;
  const factors: FactorInputReceipt[] = [...probes]
    .sort((a, b) => a.rank - b.rank)
    .map((p) => {
      const receivedAt = p.receivedAt != null && Number.isFinite(p.receivedAt) && p.receivedAt > 0
        ? p.receivedAt : null;
      const sourceAt = p.sourceAt != null && Number.isFinite(p.sourceAt) && p.sourceAt > 0
        ? p.sourceAt : null;
      const legacy = p.at != null && Number.isFinite(p.at) && p.at > 0 ? p.at : null;
      // No usable timestamp at all: stamp the lock time so the factor is
      // checked (and passes only at the lock), never silently dropped.
      const effective = Math.max(receivedAt ?? 0, sourceAt ?? 0, legacy ?? 0) || lockedAtMs;
      return {
        rank: p.rank,
        timestamp: new Date(effective).toISOString(),
        receivedAt: isoOrNull(receivedAt),
        sourceAt: isoOrNull(sourceAt),
        fingerprint: fingerprintInput(p.data),
      };
    });
  const after = (iso: string | null) => iso != null && Date.parse(iso) > checkMs;
  const afterLock = factors
    .filter((f) => after(f.timestamp) || after(f.receivedAt) || after(f.sourceAt))
    .map((f) => f.rank);
  const latestOf = (pick: (f: FactorInputReceipt) => string | null): string | null => {
    let best: string | null = null;
    for (const f of factors) {
      const v = pick(f);
      if (v != null && (best == null || Date.parse(v) > Date.parse(best))) best = v;
    }
    return best;
  };
  return {
    version: 2,
    lockedAt: new Date(lockedAtMs).toISOString(),
    ok: afterLock.length === 0,
    checked: factors.length,
    afterLock,
    latestTimestamp: latestOf((f) => f.timestamp),
    latestReceivedAt: latestOf((f) => f.receivedAt),
    latestSourceAt: latestOf((f) => f.sourceAt),
    factors,
  };
}

export function parsePointInTimeReceipt(raw: string | null | undefined): PointInTimeReceipt | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<PointInTimeReceipt>;
    if (!v || typeof v !== "object" || typeof v.version !== "number"
      || typeof v.ok !== "boolean" || typeof v.checked !== "number"
      || !Array.isArray(v.afterLock) || !Array.isArray(v.factors)) return null;
    if (!v.factors.every((f) => f && typeof f.rank === "number"
      && typeof f.timestamp === "string" && typeof f.fingerprint === "string")) return null;
    const factors = (v.factors as FactorInputReceipt[]).map((f) => ({
      rank: f.rank,
      timestamp: f.timestamp,
      receivedAt: typeof f.receivedAt === "string" ? f.receivedAt : null,
      sourceAt: typeof f.sourceAt === "string" ? f.sourceAt : null,
      fingerprint: f.fingerprint,
    }));
    const latestOf = (pick: (f: FactorInputReceipt) => string | null): string | null => {
      let best: string | null = null;
      for (const f of factors) {
        const val = pick(f);
        if (val != null && (best == null || Date.parse(val) > Date.parse(best))) best = val;
      }
      return best;
    };
    return {
      version: v.version,
      lockedAt: typeof v.lockedAt === "string" ? v.lockedAt : null,
      ok: v.ok,
      checked: v.checked,
      afterLock: v.afterLock.filter((n): n is number => typeof n === "number"),
      latestTimestamp: typeof v.latestTimestamp === "string" ? v.latestTimestamp : latestOf((f) => f.timestamp),
      latestReceivedAt: typeof (v as PointInTimeReceipt).latestReceivedAt === "string"
        ? (v as PointInTimeReceipt).latestReceivedAt : latestOf((f) => f.receivedAt),
      latestSourceAt: typeof (v as PointInTimeReceipt).latestSourceAt === "string"
        ? (v as PointInTimeReceipt).latestSourceAt : latestOf((f) => f.sourceAt),
      factors,
    };
  } catch {
    return null;
  }
}

export function pointInTimeSummaryOf(raw: string | null | undefined): PointInTimeSummary | null {
  const receipt = parsePointInTimeReceipt(raw);
  if (!receipt) return null;
  const { factors: _factors, ...summary } = receipt;
  return summary;
}

export function factorInputsOf(raw: string | null | undefined): FactorInputReceipt[] {
  return parsePointInTimeReceipt(raw)?.factors ?? [];
}
