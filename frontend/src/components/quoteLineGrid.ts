// #735: the one column template every quotation line-item row shares — the
// column header, plain lines, split parents and their sub-items. It is the
// quotation sibling of PO_LINE_GRID (poLineGrid.ts): keeping it in one place is
// what makes the columns line up; never inline a copy.
//
// A quotation line carries more values than a PO line, so it is two tiers on
// one grid:
//   tier 1: # · description (cols 2–8) · ⋯ menu
//   tier 2:     UoM · Qty · Unit cost · Margin · Discount · Profit · Sells for
//
// Columns: lead 24 · UoM 68 · Qty 52 · Unit cost ≥112 · Margin 96 ·
// Discount 96 · Profit ≥88 · Sells for 104 · menu 32. Unit cost and Profit
// absorb the slack; Unit cost's floor fits "Rp12.500.000" with its prefix.
//
// The minimum width is 736px of row content (fixed columns + 8 gaps of 8px),
// which is exactly a 48rem (@3xl) container less the row's 16px padding on
// each side, so the grid never overflows where it applies. Below @3xl every
// row stacks as a card with visible captions.

/** Applied to every quotation row container (header, line, sub-item). */
export const QUOTE_LINE_GRID =
  "@3xl:grid @3xl:grid-cols-[24px_68px_52px_minmax(112px,1fr)_96px_96px_minmax(88px,0.8fr)_104px_32px] @3xl:items-start @3xl:gap-x-2";

/** Column positions (1-based) for explicit placement. */
export const QUOTE_LINE_COLUMN = {
  lead: 1,
  uom: 2,
  qty: 3,
  unitCost: 4,
  margin: 5,
  discount: 6,
  profit: 7,
  sellsFor: 8,
  menu: 9,
} as const;

/** Tier 1's description, and every full-width strip under a row (meta,
 *  description lines, errors), span UoM → Sells for. */
export const QUOTE_LINE_WIDE_SPAN = "@3xl:col-start-2 @3xl:col-end-9";
