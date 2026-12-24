// rc5 (#733): the one search field in Vera. Every list, picker and table
// filter renders this — see /home/tristan/dev/vera-agents/rc5/search-pattern.md.
//
// FROZEN INTERFACE (SearchFieldProps). The field is controlled and immediate:
// it never debounces. A server list debounces at its data layer
// (usePagedList, the PO list effect) so the field never lies about its value.

import { useId, useRef, type KeyboardEvent, type Ref } from "react";

export type SearchFieldSize = "list" | "picker";

export interface SearchFieldProps {
  /** Accessible name, e.g. "Search quotations". Visible only with showLabel. */
  label: string;
  /** "Search <fields>", e.g. "Search number, customer, subject" (≤ 34 chars). */
  placeholder: string;
  value: string;
  /** Every keystroke, immediately. */
  onChange: (value: string) => void;
  /** After ✕ or Esc emptied the field (onChange("") has already run). */
  onClear?: () => void;
  /** Enter: search now instead of waiting for the debounce. */
  onSubmit?: () => void;
  /** "list" = 40px (list toolbars), "picker" = 36px (pickers, popovers). */
  size?: SearchFieldSize;
  /** Show the label above the field (forms only). Default: sr-only. */
  showLabel?: boolean;
  /** A server search is in flight: spinner replaces the magnifier. */
  busy?: boolean;
  /** The focus-search key to hint while empty, e.g. "/". Wide screens only. */
  shortcutHint?: string;
  autoFocus?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  id?: string;
  /** Picker wiring: the listbox this field drives. */
  ariaControls?: string;
  ariaActiveDescendant?: string;
  /** Picker wiring: arrow keys etc. Runs after the field's own Esc/Enter. */
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  /** Width/flex classes for the wrapper. Default "w-full". */
  className?: string;
  maxLength?: number;
}

const SIZE = {
  list: { box: "h-10", icon: "w-9", pad: "pl-9" },
  picker: { box: "h-9", icon: "w-8", pad: "pl-8" },
} as const;

function MagnifierIcon() {
  return (
    <svg
      data-search-icon=""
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
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg
      data-search-spinner=""
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="animate-spin"
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export function SearchField({
  label,
  placeholder,
  value,
  onChange,
  onClear,
  onSubmit,
  size = "list",
  showLabel = false,
  busy = false,
  shortcutHint,
  autoFocus,
  inputRef,
  id,
  ariaControls,
  ariaActiveDescendant,
  onKeyDown,
  className = "w-full",
  maxLength = 200,
}: SearchFieldProps) {
  const generated = useId();
  const inputId = id ?? `search-${generated}`;
  const ownRef = useRef<HTMLInputElement | null>(null);
  const metrics = SIZE[size];
  const empty = value === "";
  const hint = empty && shortcutHint !== undefined && shortcutHint !== "";

  const setRefs = (node: HTMLInputElement | null) => {
    ownRef.current = node;
    if (typeof inputRef === "function") inputRef(node);
    else if (inputRef) (inputRef as { current: HTMLInputElement | null }).current = node;
  };

  const clear = () => {
    onChange("");
    onClear?.();
  };

  return (
    <div
      className={`${showLabel ? "grid gap-1.5" : ""} ${className}`}
      data-search-field=""
      data-search-size={size}
    >
      <label
        htmlFor={inputId}
        className={showLabel ? "text-small font-medium text-ink-700" : "sr-only"}
      >
        {label}
      </label>
      <div className="relative">
        <span
          className={`pointer-events-none absolute inset-y-0 left-0 flex ${metrics.icon} items-center justify-center text-ink-400`}
        >
          {busy ? <Spinner /> : <MagnifierIcon />}
        </span>
        <input
          ref={setRefs}
          id={inputId}
          type="search"
          aria-label={label}
          aria-busy={busy || undefined}
          aria-controls={ariaControls}
          aria-activedescendant={ariaActiveDescendant}
          autoComplete="off"
          spellCheck={false}
          autoFocus={autoFocus}
          maxLength={maxLength}
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && value !== "") {
              event.preventDefault();
              event.stopPropagation();
              clear();
              return;
            }
            if (event.key === "Enter" && onSubmit !== undefined) {
              event.preventDefault();
              onSubmit();
              return;
            }
            onKeyDown?.(event);
          }}
          className={`${metrics.box} ${metrics.pad} ${empty ? (hint ? "pr-3 sm:pr-10" : "pr-3") : "pr-9"} w-full truncate rounded-md border border-rule bg-white text-body text-ink-900 outline-hidden transition placeholder:text-ink-350 hover:border-ink-300 focus:border-accent-400 focus:ring-2 focus:ring-accent-500/20 [&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden`}
        />
        {hint ? (
          <kbd
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-3 my-auto hidden h-5 min-w-5 items-center justify-center rounded border border-rule bg-paper-subtle px-1 font-mono text-caption text-ink-400 sm:flex"
          >
            {shortcutHint}
          </kbd>
        ) : null}
        {empty ? null : (
          <button
            type="button"
            aria-label="Clear search"
            className="absolute inset-y-0 right-0 flex w-9 cursor-pointer items-center justify-center rounded-r-md text-ink-400 transition-colors hover:text-ink-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
            onClick={() => {
              clear();
              ownRef.current?.focus();
            }}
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
    </div>
  );
}
