export const MIN_ROWS_PER_PAGE = 3;
export const STACKED_ROWS_PER_PAGE = 5;

export function pageCount(total: number, perPage: number): number {
  return Math.max(1, Math.ceil(total / Math.max(1, perPage)));
}

export function rowsPerPage({ sideBySide, listHeight, rowHeight }: { sideBySide: boolean; listHeight: number; rowHeight: number }): number {
  if (!sideBySide) return STACKED_ROWS_PER_PAGE;
  if (!(rowHeight > 0) || !(listHeight > 0)) return MIN_ROWS_PER_PAGE;
  return Math.max(MIN_ROWS_PER_PAGE, Math.floor(listHeight / rowHeight));
}

export function pageOf(start: number, perPage: number, total: number): number {
  return Math.min(pageCount(total, perPage) - 1, Math.floor(Math.max(0, start) / Math.max(1, perPage)));
}

export function pageStart(page: number, perPage: number): number {
  return page * perPage;
}

export function pageRange(page: number, perPage: number, total: number): { from: number; to: number; total: number } {
  if (total === 0) return { from: 0, to: 0, total };
  return { from: page * perPage + 1, to: Math.min(total, (page + 1) * perPage), total };
}
