export const QUOTE_LINE_GRID =
  "@3xl:grid @3xl:grid-cols-[24px_68px_52px_minmax(112px,1fr)_96px_96px_minmax(88px,0.8fr)_104px_32px] @3xl:items-start @3xl:gap-x-2";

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

export const QUOTE_LINE_WIDE_SPAN = "@3xl:col-start-2 @3xl:col-end-9";
