export const LINE_ROW_FRAME = { lead: 24, menu: 32, gap: 8 } as const;

export const PO_LINE_GRID =
  "@3xl:grid @3xl:grid-cols-[24px_minmax(0,1fr)_88px_72px_136px_132px_32px] @3xl:items-start @3xl:gap-x-2";

export const PO_LINE_COLUMN = {
  lead: 1,
  description: 2,
  uom: 3,
  qty: 4,
  unitPrice: 5,
  total: 6,
  menu: 7,
} as const;

export const PO_LINE_WIDE_SPAN = "@3xl:col-start-2 @3xl:col-end-7";

export const PO_LINE_META_SPAN = PO_LINE_WIDE_SPAN;

export const PO_LINE_DESCRIPTION_INSET = "@3xl:pl-[48px]";
