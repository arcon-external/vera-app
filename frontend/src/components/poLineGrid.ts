// rc4 (#722): the one column template every PO line-item row shares — the
// header row, plain lines, sub-item rows, aggregate headers and the footer.
// Keeping it in one place is what makes the columns line up; never inline a
// copy.
//
// Columns: lead · description · UoM · Qty · Unit price · Total · menu
//
// The lead column carries the row number, and the selection checkbox takes the
// number's place on hover, keyboard focus or when the row is selected — the
// same cell, so the description column starts where a spreadsheet's would and
// no width is spent on an empty checkbox column. An aggregate header puts its
// collapse chevron there.
//
// The grid applies from the editor's container width of 48rem (@3xl); below
// that each row stacks as a card.

/** Applied to every PO row container (header, line, sub-item, aggregate). */
export const PO_LINE_GRID =
  "@3xl:grid @3xl:grid-cols-[44px_minmax(0,1fr)_88px_72px_136px_132px_32px] @3xl:items-start @3xl:gap-x-3";

/** Column positions (1-based) for explicit placement and spans. */
export const PO_LINE_COLUMN = {
  lead: 1,
  description: 2,
  uom: 3,
  qty: 4,
  unitPrice: 5,
  total: 6,
  menu: 7,
} as const;

/** The meta strip under a row's inputs spans description → total. */
export const PO_LINE_META_SPAN = "@3xl:col-start-2 @3xl:col-end-7";

/**
 * Left inset that lands content on the description column's edge for blocks
 * that are not themselves grid rows (row padding 16 + lead 44 + gap 12).
 */
export const PO_LINE_DESCRIPTION_INSET = "@3xl:pl-[72px]";
