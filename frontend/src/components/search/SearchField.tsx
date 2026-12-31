import { useId, useRef, type KeyboardEvent, type Ref } from "react";

export type SearchFieldSize = "list" | "picker";

export interface SearchFieldProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  onSubmit?: () => void;
  size?: SearchFieldSize;
  showLabel?: boolean;
  busy?: boolean;
  shortcutHint?: string;
  autoFocus?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  id?: string;
  ariaControls?: string;
  ariaActiveDescendant?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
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
            className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-md text-ink-400 transition-colors hover:text-ink-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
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
