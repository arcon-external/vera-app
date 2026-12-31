export const QUOTE_LINE_GRID =
  "@3xl:grid @3xl:grid-cols-[24px_68px_52px_minmax(132px,1.05fr)_98px_minmax(108px,0.85fr)_minmax(140px,1.15fr)_32px] @3xl:items-start @3xl:gap-x-2";

export const QUOTE_LINE_COLUMN = {
  lead: 1,
  uom: 2,
  qty: 3,
  unitCost: 4,
  margin: 5,
  discount: 6,
  sellsFor: 7,
  menu: 8,
} as const;

export const QUOTE_LINE_WIDE_SPAN = "@3xl:col-start-2 @3xl:col-end-8";
