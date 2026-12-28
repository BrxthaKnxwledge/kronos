// Point-in-time input receipt helpers. Each of the 29 factors stores the
// timestamp of the newest input it used and a SHA-256 fingerprint of the
// canonical input values at the lock. The receipt check rejects any factor
// input timestamp later than the scheduled minute-5 lock time (open time +
// 5 minutes, plus the fetch grace stored on the row at lock time), not the
// later actual record time on a late lock.
import { createHash } from "node:crypto";

export type FactorInputProbe = {
  rank: number;
  at: number;
  data: unknown;
};

export type FactorInputReceipt = {
  rank: number;
  timestamp: string;
  fingerprint: string;
};

export type PointInTimeSummary = {
  version: number;
  lockedAt: string | null;
  ok: boolean;
  checked: number;
  afterLock: number[];
  latestTimestamp: string | null;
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

export function buildFactorInputReceipt(
  probes: FactorInputProbe[], lockedAtMs: number, scheduledLockAtMs = lockedAtMs,
): PointInTimeReceipt {
  const checkMs = Number.isFinite(scheduledLockAtMs) ? scheduledLockAtMs : lockedAtMs;
  const factors: FactorInputReceipt[] = [...probes]
    .sort((a, b) => a.rank - b.rank)
    .map((p) => ({
      rank: p.rank,
      timestamp: new Date(Number.isFinite(p.at) ? p.at : lockedAtMs).toISOString(),
      fingerprint: fingerprintInput(p.data),
    }));
  const afterLock = factors
    .filter((f) => Date.parse(f.timestamp) > checkMs)
    .map((f) => f.rank);
  let latestTimestamp: string | null = null;
  for (const f of factors) {
    if (latestTimestamp == null || Date.parse(f.timestamp) > Date.parse(latestTimestamp)) {
      latestTimestamp = f.timestamp;
    }
  }
  return {
    version: 1,
    lockedAt: new Date(lockedAtMs).toISOString(),
    ok: afterLock.length === 0,
    checked: factors.length,
    afterLock,
    latestTimestamp,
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
    return {
      version: v.version,
      lockedAt: typeof v.lockedAt === "string" ? v.lockedAt : null,
      ok: v.ok,
      checked: v.checked,
      afterLock: v.afterLock.filter((n): n is number => typeof n === "number"),
      latestTimestamp: typeof v.latestTimestamp === "string" ? v.latestTimestamp : null,
      factors: v.factors as FactorInputReceipt[],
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
