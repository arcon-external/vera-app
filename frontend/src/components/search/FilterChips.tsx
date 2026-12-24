// rc5 (#733): active filters as removable chips under the ListToolbar. The
// search text is never a chip -- the field already shows it.
//
// FROZEN INTERFACE (FilterChip, FilterChipsProps).

export interface FilterChip {
  key: string;
  /** "Category: Fabrication", "Received 1 Oct–31 Oct 2026", "Source missing only". */
  label: string;
  onRemove: () => void;
}

export interface FilterChipsProps {
  chips: readonly FilterChip[];
  /** Shown as "Clear filters" once two or more chips are active. */
  onClearAll?: () => void;
}

export function FilterChips({ chips, onClearAll }: FilterChipsProps) {
  if (chips.length === 0) return null;
  return (
    <div data-filter-chips="" className="flex min-w-0 flex-wrap items-center gap-2">
      <ul aria-label="Active filters" className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        {chips.map((chip) => (
          <li key={chip.key} className="min-w-0 max-w-full">
            <button
              type="button"
              aria-label={`Remove ${chip.label} filter`}
              title={chip.label}
              onClick={chip.onRemove}
              className="inline-flex h-7 max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-rule bg-paper-subtle pl-3 pr-2 text-small text-ink-700 transition-colors duration-150 hover:border-ink-300 hover:text-ink-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 max-sm:h-9"
            >
              <span className="min-w-0 max-w-[16rem] truncate">{chip.label}</span>
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.25"
                strokeLinecap="round"
                aria-hidden="true"
                className="shrink-0 text-ink-400"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </li>
        ))}
      </ul>
      {onClearAll !== undefined && chips.length >= 2 ? (
        <button
          type="button"
          onClick={onClearAll}
          className="h-7 cursor-pointer rounded-md px-2 text-small font-medium text-accent-700 underline-offset-4 transition-colors hover:text-accent-800 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 max-sm:h-9"
        >
          Clear filters
        </button>
      ) : null}
    </div>
  );
}
