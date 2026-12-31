import { Button } from "../ui";

export interface SearchEmptyStateProps {
  noun: string;
  query: string;
  onClearSearch?: () => void;
  filtersActive?: boolean;
  onClearFilters?: () => void;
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
