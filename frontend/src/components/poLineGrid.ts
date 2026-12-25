// rc4 (#722): the one column template every PO line-item row shares — the
// header row, plain lines, sub-item rows, aggregate headers and the footer.
// Keeping it in one place is what makes the columns line up; never inline a
// copy.
//
// #747: the PO row uses the quotation's two-tier grammar on the same frame:
//   tier 1: lead · description (cols 2–6) · ⋯ menu
//   tier 2:        meta · UoM · Qty · Unit price · Total
// Both grids carry LINE_ROW_FRAME's lead column, menu column and gap, so the
// description is exactly as wide in the PO as in the quotation (the wide span
// is the container less the row padding, the lead, the menu and two gaps).
// lineRowGrammar.dom.test.tsx fails if either grid drifts from the frame.
//
// Columns: lead 24 · meta ≥0 (1fr) · UoM 88 · Qty 72 · Unit price 136 ·
// Total 132 · menu 32.
//
// The lead column carries the row number, and the selection checkbox takes the
// number's place on hover, keyboard focus or when the row is selected — the
// same cell, so no width is spent on an empty checkbox column. An aggregate
// header puts its collapse chevron there.
//
// The grid applies from the editor's container width of 48rem (@3xl); below
// that each row stacks as a card.

/** The frame both line grids share, in px (see quoteLineGrid.ts). */
export const LINE_ROW_FRAME = { lead: 24, menu: 32, gap: 8 } as const;

/** Applied to every PO row container (header, line, sub-item, aggregate). */
export const PO_LINE_GRID =
  "@3xl:grid @3xl:grid-cols-[24px_minmax(0,1fr)_88px_72px_136px_132px_32px] @3xl:items-start @3xl:gap-x-2";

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

/**
 * Tier 1's description and every full-width strip under a row (errors,
 * description lines) span lead → menu, exactly like QUOTE_LINE_WIDE_SPAN.
 */
export const PO_LINE_WIDE_SPAN = "@3xl:col-start-2 @3xl:col-end-7";

/** The strip under a row's inputs spans the same columns as the description. */
export const PO_LINE_META_SPAN = PO_LINE_WIDE_SPAN;

/**
 * Left inset that lands content on the description column's edge for blocks
 * that are not themselves grid rows (row padding 16 + lead 24 + gap 8).
 */
export const PO_LINE_DESCRIPTION_INSET = "@3xl:pl-[48px]";
