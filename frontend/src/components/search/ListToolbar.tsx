// rc5 (#733): the one row at the top of every list card. Search first (flex,
// at most 32rem), then filters (≤ 2 inline Selects or one FiltersPopover),
// then right-aligned secondary actions; active-filter chips sit on their own
// row underneath. Rows per page never lives here: it belongs to the Pager.
//
// FROZEN INTERFACE (ListToolbarProps).

import type { ReactNode } from "react";

export interface ListToolbarProps {
  /** A <SearchField size="list">. */
  search: ReactNode;
  /** Inline <Select>s (≤ 2) or one <FiltersPopover>. */
  filters?: ReactNode;
  /** Secondary actions (Refresh…). The page's primary action stays in the header. */
  actions?: ReactNode;
  /** A <FilterChips>; renders its own row only when it has chips. */
  chips?: ReactNode;
  /** Polite live-region text, e.g. "12 quotations match “pump”". */
  status?: string;
}

export function ListToolbar({ search, filters, actions, chips, status }: ListToolbarProps) {
  return (
    <div data-list-toolbar="" className="flex flex-col gap-3 border-b border-rule p-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-64 sm:max-w-[32rem]">{search}</div>
        {filters !== undefined && filters !== null ? (
          <div className="flex flex-wrap items-center gap-2">{filters}</div>
        ) : null}
        {actions !== undefined && actions !== null ? (
          <div className="ml-auto flex items-center gap-2">{actions}</div>
        ) : null}
      </div>
      {chips}
      <p role="status" aria-live="polite" className="sr-only">
        {status ?? ""}
      </p>
    </div>
  );
}
