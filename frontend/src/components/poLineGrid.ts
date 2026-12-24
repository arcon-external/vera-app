// rc4 (#722): the one column template every PO line-item row shares — the
// header row, plain lines, sub-item rows and aggregate headers. Keeping it in
// one place is what makes the columns line up; never inline a copy.
//
// FROZEN INTERFACE — used by ItemEditor (PO mode), PurchaseOrderAggregateHeader
// and the column header. Change it only with the lead.
//
// Columns: select · number · description · UoM · Qty · Unit price · Total · menu
// The grid applies from the editor column's container width of 48rem (@3xl);
// below that each row stacks as a card.

/** Applied to every PO row container (header, line, sub-item, aggregate). */
export const PO_LINE_GRID =
  "@3xl:grid @3xl:grid-cols-[20px_32px_minmax(0,1fr)_84px_72px_132px_128px_32px] @3xl:items-center @3xl:gap-x-3";

/** Column positions (1-based) for explicit placement and spans. */
export const PO_LINE_COLUMN = {
  select: 1,
  number: 2,
  description: 3,
  uom: 4,
  qty: 5,
  unitPrice: 6,
  total: 7,
  menu: 8,
} as const;

/** The meta strip under a row's inputs spans description → total. */
export const PO_LINE_META_SPAN = "@3xl:col-start-3 @3xl:col-end-8";
