import { fieldClass } from "./ui";

interface ListSearchFieldProps {
  /** Accessible name and visible placeholder lead, e.g. "Search quotations". */
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  /** Enter: search now instead of waiting for the debounce. */
  onSubmit: () => void;
  /** Esc or the clear button. */
  onClear: () => void;
}

// The magnifier search style used by the Reports fulfillment search, as a
// reusable control. Esc clears; the clear button appears only with text.
export function ListSearchField({
  label,
  placeholder,
  value,
  onChange,
  onSubmit,
  onClear,
}: ListSearchFieldProps) {
  return (
    <div className="relative w-full max-w-md">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-400"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      </span>
      <input
        aria-label={label}
        className={`${fieldClass} pl-9 pr-9 [&::-webkit-search-cancel-button]:hidden`}
        maxLength={200}
        placeholder={placeholder}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onSubmit();
          } else if (event.key === "Escape" && value !== "") {
            event.preventDefault();
            event.stopPropagation();
            onClear();
          }
        }}
      />
      {value === "" ? null : (
        <button
          type="button"
          aria-label="Clear search"
          className="absolute inset-y-0 right-0 flex w-9 cursor-pointer items-center justify-center rounded-r-md text-ink-400 transition-colors hover:text-ink-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
          onClick={onClear}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      )}
    </div>
  );
}
