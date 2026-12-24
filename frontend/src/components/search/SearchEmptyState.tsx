// rc5 (#733): the one "nothing matched" state for every searchable list.
// "No <noun> match “q”." plus the way out. The list's own never-had-anything
// empty state ("No quotations saved yet") stays the page's.
//
// FROZEN INTERFACE (SearchEmptyStateProps).

import { Button } from "../ui";

export interface SearchEmptyStateProps {
  /** Plural noun, e.g. "quotations". */
  noun: string;
  /** The committed search ("" when only filters narrowed the list). */
  query: string;
  onClearSearch?: () => void;
  filtersActive?: boolean;
  onClearFilters?: () => void;
  /** "page" = list card (default), "compact" = inside a picker. */
  density?: "page" | "compact";
}

export function SearchEmptyState({
  noun,
  query,
  onClearSearch,
  filtersActive = false,
  onClearFilters,
  density = "page",
}: SearchEmptyStateProps) {
  const term = query.trim();
  const message =
    term !== "" && filtersActive
      ? `No ${noun} match “${term}” with these filters.`
      : term !== ""
        ? `No ${noun} match “${term}”.`
        : `No ${noun} match these filters.`;
  return (
    <div
      data-search-empty=""
      className={`flex flex-col items-center gap-3 text-center ${
        density === "compact" ? "px-4 py-8" : "px-6 py-14"
      }`}
    >
      <p
        className={`max-w-md break-words font-medium text-ink-900 ${
          density === "compact" ? "text-body" : "text-lead"
        }`}
      >
        {message}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        {term !== "" && onClearSearch !== undefined ? (
          <Button size={density === "compact" ? "sm" : "md"} onClick={onClearSearch}>
            Clear search
          </Button>
        ) : null}
        {filtersActive && onClearFilters !== undefined ? (
          <Button size={density === "compact" ? "sm" : "md"} onClick={onClearFilters}>
            Clear filters
          </Button>
        ) : null}
      </div>
    </div>
  );
}
