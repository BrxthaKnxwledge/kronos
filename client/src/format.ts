// Display formatting for the Pages-preview PublicFeed (the Space App
// carries its own helpers verbatim). Null always renders "—".
export const money = (x: number | null | undefined) =>
  x == null ? "—" : "$" + x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
