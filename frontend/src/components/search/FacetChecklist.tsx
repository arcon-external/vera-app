// rc5 (#733): a searchable multi-select for a filter panel (customers, …).
// Short lists are plain checkboxes; past `searchThreshold` options a picker
// SearchField narrows the list with the shared matching rule. The selection
// survives the narrowing.
//
// FROZEN INTERFACE (FacetOption, FacetChecklistProps).

import { useState } from "react";
import { HighlightMatches, matchesSearch } from "./match";
import { SearchField } from "./SearchField";

export interface FacetOption {
  value: number | string;
  label: string;
}

export interface FacetChecklistProps {
  /** Visible group label, e.g. "Customers". */
  label: string;
  /** Plural noun for the search label and empty text, e.g. "customers". */
  noun: string;
  options: readonly FacetOption[];
  selected: readonly (number | string)[];
  onToggle: (value: number | string) => void;
  /** "Clear" beside the selected count. */
  onClear?: () => void;
  /** Accessible name per checkbox; default the option label. */
  optionAriaLabel?: (option: FacetOption) => string;
  /** Shown when there are no options at all. */
  emptyText?: string;
  /** Options above this count get a search field. Default 6. */
  searchThreshold?: number;
  /** The search field's placeholder (the fields it matches). Default "Name". */
  searchPlaceholder?: string;
}

export function FacetChecklist({
  label,
  noun,
  options,
  selected,
  onToggle,
  onClear,
  optionAriaLabel,
  emptyText,
  searchThreshold = 6,
  searchPlaceholder,
}: FacetChecklistProps) {
  const [query, setQuery] = useState("");
  const searchable = options.length > searchThreshold;
  const visible = searchable
    ? options.filter((option) => matchesSearch(query, [option.label]))
    : options;

  return (
    <fieldset className="grid gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <legend className="float-left text-small font-medium text-ink-700">{label}</legend>
        {selected.length > 0 ? (
          <span className="flex items-baseline gap-2 text-small text-ink-500">
            <span className="tnum">{selected.length} selected</span>
            {onClear !== undefined ? (
              <button
                type="button"
                onClick={onClear}
                className="cursor-pointer rounded font-medium text-accent-700 underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
              >
                Clear
              </button>
            ) : null}
          </span>
        ) : null}
      </div>
      {options.length === 0 ? (
        <p className="text-small text-ink-400">{emptyText ?? `No ${noun} yet.`}</p>
      ) : (
        <div className="overflow-hidden rounded-md border border-rule">
          {searchable ? (
            <div className="border-b border-rule bg-paper-subtle/60 p-2">
              <SearchField
                size="picker"
                label={`Search ${noun}`}
                placeholder={searchPlaceholder ?? "Name"}
                value={query}
                onChange={setQuery}
              />
            </div>
          ) : null}
          {visible.length === 0 ? (
            <p className="px-3 py-3 text-small text-ink-500">
              No {noun} match “{query.trim()}”.
            </p>
          ) : (
            <ul className="max-h-44 overflow-y-auto scroll-thin py-1">
              {visible.map((option) => (
                <li key={String(option.value)}>
                  <label className="flex min-h-8 cursor-pointer items-center gap-2.5 px-3 py-1.5 text-small text-ink-700 transition-colors hover:bg-paper-subtle">
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 cursor-pointer rounded border-rule accent-accent-700"
                      checked={selected.includes(option.value)}
                      aria-label={optionAriaLabel?.(option) ?? option.label}
                      onChange={() => onToggle(option.value)}
                    />
                    <span className="min-w-0 truncate" title={option.label}>
                      <HighlightMatches text={option.label} query={query} />
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </fieldset>
  );
}
