// Shared display formatting (L5: App.tsx and AuditPanel.tsx each carried
// their own copies of these helpers; one definition now serves both).
// Null/undefined always renders "—" — never an invented value.

export const money = (x: number | null | undefined) =>
  x == null ? "—" : "$" + x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const cents = (x: number | null | undefined) =>
  x == null ? "—" : (x * 100).toFixed(1) + "¢";

export const pct1 = (x: number | null | undefined) =>
  x == null ? "—" : `${x.toFixed(1)}%`;

export const pts = (x: number | null | undefined) =>
  x == null ? "—" : (x * 100).toFixed(1) + "pts";

export const fmtPnl = (pnl: number | null | undefined) =>
  pnl == null ? "P&L pending" : `P&L ${pnl >= 0 ? "+" : "−"}$${Math.abs(pnl).toFixed(2)}`;

export const etTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

export const etDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export const etFull = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" });
