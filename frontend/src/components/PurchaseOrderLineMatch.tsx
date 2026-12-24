// rc3 (#718): the per-line quotation match control: what the line is matched
// to, the picker that changes it, and the auto-match / suggestion chips.
//
// FROZEN INTERFACE — implemented by ticket 718-line-match; wired by
// 718-editor-integration. Do not change the props without the lead.

import { useEffect, useId, useRef, useState } from "react";
import type { MatchCandidate } from "../poSourceMatch";
import { Badge } from "./ui";

export type LineMatchState =
  | { kind: "matched"; ref: string; origin: "auto" | "manual" }
  | { kind: "extra" }
  | { kind: "legacy" }
  | { kind: "unknown"; ref: string }
  | { kind: "duplicate"; ref: string; otherLines: number[] };

export interface LineMatchOption {
  ref: string;
  label: string;
  description: string;
  /** 1-based display line number of the line that already claims it. */
  claimedByLine: number | null;
}

export interface PurchaseOrderLineMatchProps {
  /** "Line 3" or "Sub-item 2 of line 3", for accessible names. */
  lineLabel: string;
  state: LineMatchState;
  /** Absent when no quotation is linked: the control shows the state only. */
  options?: LineMatchOption[];
  /** Advisory variance notes, e.g. "Price 5% below quotation". */
  variance?: string[];
  suggestion?: MatchCandidate | null;
  ambiguous?: MatchCandidate[] | null;
  /** True right after the matcher assigned this line: shows "Matched · Undo". */
  justAutoMatched?: boolean;
  /** A stored legacy row discount (D6): read-only badge; null hides it. */
  legacyDiscountPercent?: number | null;
  /** A ref, or null for "Extra line (no quotation match)". */
  onChoose?: (ref: string | null) => void;
  onAcceptSuggestion?: () => void;
  onDismissSuggestion?: () => void;
  onUndoAutoMatch?: () => void;
}

interface PickerOption {
  key: string;
  ref: string | null;
  text: string;
  disabled: boolean;
  selected: boolean;
}

function linesText(otherLines: number[]): string {
  if (otherLines.length === 0) return "another line";
  if (otherLines.length === 1) return `line ${otherLines[0]}`;
  if (otherLines.length === 2) {
    return `lines ${otherLines[0]} and ${otherLines[1]}`;
  }
  return `lines ${otherLines.slice(0, -1).join(", ")} and ${
    otherLines[otherLines.length - 1]
  }`;
}

function suggestionReason(candidate: MatchCandidate): string {
  switch (candidate.reason) {
    case "description":
      return "Same description, different unit";
    case "similar":
      return "Similar description";
    case "exact":
      return "Same description and unit";
  }
}

function formatPercent(percent: number): string {
  if (Number.isInteger(percent)) return `${percent}%`;
  return `${String(Number(percent.toFixed(2)))}%`;
}

export function PurchaseOrderLineMatch(props: PurchaseOrderLineMatchProps) {
  const {
    lineLabel,
    state,
    options,
    variance,
    suggestion = null,
    ambiguous = null,
    justAutoMatched = false,
    legacyDiscountPercent = null,
    onChoose,
    onAcceptSuggestion,
    onDismissSuggestion,
    onUndoAutoMatch,
  } = props;

  const readOnly = options === undefined || options === null;
  const showPicker = !readOnly && onChoose !== undefined;
  const sourceOptions = options ?? [];
  const showSearch = sourceOptions.length > 8;
  const ambiguousList = ambiguous ?? [];
  const hasAmbiguous = ambiguousList.length > 0;
  const showSuggestion = state.kind === "extra" && suggestion !== null;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [restrictTo, setRestrictTo] = useState<string[] | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const listboxId = `${baseId}-listbox`;

  const currentRef =
    state.kind === "matched" ||
    state.kind === "duplicate" ||
    state.kind === "unknown"
      ? state.ref
      : null;

  const buildOptions = (
    restrict: string[] | null,
    filter: string
  ): PickerOption[] => {
    const extra: PickerOption = {
      key: "__extra__",
      ref: null,
      text: "Extra line (no quotation match)",
      disabled: false,
      selected: state.kind === "extra",
    };
    const needle = filter.trim().toLowerCase();
    const leaves: PickerOption[] = sourceOptions
      .filter((option) => {
        if (restrict !== null && !restrict.includes(option.ref)) return false;
        if (needle === "") return true;
        return (
          option.ref.toLowerCase().includes(needle) ||
          option.label.toLowerCase().includes(needle) ||
          option.description.toLowerCase().includes(needle)
        );
      })
      .map((option) => {
        const label =
          option.description !== ""
            ? `${option.ref} — ${option.description}`
            : option.ref;
        const claimed = option.claimedByLine !== null;
        return {
          key: option.ref,
          ref: option.ref,
          text: claimed
            ? `${label} — used on line ${option.claimedByLine}`
            : label,
          disabled: claimed,
          selected: currentRef !== null && option.ref === currentRef,
        };
      });
    return [extra, ...leaves];
  };

  const pickerOptions = buildOptions(restrictTo, query);
  const enabledIndices: number[] = [];
  pickerOptions.forEach((option, index) => {
    if (!option.disabled) enabledIndices.push(index);
  });
  const safeActive = enabledIndices.includes(activeIndex)
    ? activeIndex
    : (enabledIndices[0] ?? -1);

  const closeMenu = (refocus = true) => {
    setOpen(false);
    setQuery("");
    setRestrictTo(null);
    if (refocus) triggerRef.current?.focus();
  };

  const openMenu = (restricted: string[] | null = null) => {
    const next = buildOptions(restricted, "");
    const selected = next.findIndex(
      (option) => option.selected && !option.disabled
    );
    const first = next.findIndex((option) => !option.disabled);
    setRestrictTo(restricted);
    setQuery("");
    setActiveIndex(selected >= 0 ? selected : first >= 0 ? first : 0);
    setOpen(true);
  };

  const chooseOption = (option: PickerOption | undefined) => {
    if (option === undefined || option.disabled) return;
    onChoose?.(option.ref);
    closeMenu();
  };

  useEffect(() => {
    if (!open) return;
    if (showSearch) searchRef.current?.focus();
    else listRef.current?.focus();
  }, [open, showSearch]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (
        rootRef.current !== null &&
        !rootRef.current.contains(event.target as Node)
      ) {
        closeMenu(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [open]);

  const onTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (!open) {
      if (
        event.key === "Enter" ||
        event.key === " " ||
        event.key === "ArrowDown" ||
        event.key === "ArrowUp"
      ) {
        event.preventDefault();
        openMenu();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu();
    }
  };

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      return;
    }
    if (event.key === "Tab") {
      closeMenu(false);
      return;
    }
    if (enabledIndices.length === 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const current = enabledIndices.indexOf(safeActive);
      let next: number;
      if (current < 0) {
        next = event.key === "ArrowDown" ? 0 : enabledIndices.length - 1;
      } else if (event.key === "ArrowDown") {
        next = (current + 1) % enabledIndices.length;
      } else {
        next = (current - 1 + enabledIndices.length) % enabledIndices.length;
      }
      setActiveIndex(enabledIndices[next]);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(enabledIndices[0]);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(enabledIndices[enabledIndices.length - 1]);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      chooseOption(pickerOptions[safeActive]);
    }
  };

  const onQueryChange = (value: string) => {
    setQuery(value);
    const next = buildOptions(restrictTo, value);
    const first = next.findIndex((option) => !option.disabled);
    setActiveIndex(first >= 0 ? first : 0);
  };

  let badge: React.ReactNode;
  switch (state.kind) {
    case "matched":
      badge = (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <Badge tone="success">Quotation {state.ref}</Badge>
          {state.origin === "auto" ? (
            <span
              title="Matched automatically by description and unit"
              className="inline-flex items-center gap-0.5 text-micro font-medium uppercase tracking-wide text-success-700"
            >
              <span aria-hidden="true">✦</span> auto
            </span>
          ) : null}
        </span>
      );
      break;
    case "extra":
      badge = (
        <span title="Not on the quotation — counts as an extra expense in Reports">
          <Badge tone="internal">Extra expense</Badge>
        </span>
      );
      break;
    case "legacy":
      badge = <Badge tone="neutral">Legacy line — no quotation match</Badge>;
      break;
    case "unknown":
      badge = <Badge tone="danger">Unknown reference {state.ref}</Badge>;
      break;
    case "duplicate":
      badge = (
        <Badge tone="danger">
          Quotation {state.ref} is also on {linesText(state.otherLines)}
        </Badge>
      );
      break;
  }

  const emphasizePicker = state.kind === "unknown" || state.kind === "duplicate";
  const triggerClass = `inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-caption font-medium outline-hidden transition duration-150 ease-out-quart focus-visible:ring-2 focus-visible:ring-accent-500/40 ${
    emphasizePicker
      ? "border-danger-400 bg-danger-50 text-danger-700 hover:bg-danger-100"
      : "border-rule-strong bg-white text-ink-600 hover:border-ink-300 hover:text-ink-900"
  }`;
  const activeDescendant =
    safeActive >= 0 ? `${listboxId}-opt-${safeActive}` : undefined;

  return (
    <div
      ref={rootRef}
      data-line-match={state.kind}
      className="flex flex-wrap items-center gap-2"
    >
      {badge}
      {state.kind === "unknown" && showPicker ? (
        <span className="text-caption font-medium text-danger-600">
          Choose a match
        </span>
      ) : null}
      {(variance ?? []).map((note, index) => (
        <span
          key={`${note}-${index}`}
          className="inline-flex items-center rounded-md border border-internal-200 bg-internal-50 px-1.5 py-0.5 text-caption text-internal-700"
        >
          {note}
        </span>
      ))}
      {showPicker ? (
        <div className="relative">
          <button
            ref={triggerRef}
            type="button"
            aria-label={`Quotation match for ${lineLabel}`}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-controls={open ? listboxId : undefined}
            onClick={() => (open ? closeMenu() : openMenu())}
            onKeyDown={onTriggerKeyDown}
            className={triggerClass}
          >
            <span>Quotation match</span>
            <svg
              width="10"
              height="10"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              className={`shrink-0 transition-transform duration-150 ease-out-quart ${
                open ? "rotate-180" : ""
              }`}
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          {open ? (
            <div
              onKeyDown={onMenuKeyDown}
              className="absolute left-0 top-full z-50 mt-1 w-max min-w-64 max-w-sm rounded-lg border border-rule bg-white py-1 shadow-pop"
            >
              {showSearch ? (
                <div className="border-b border-rule px-2 py-1.5">
                  <input
                    ref={searchRef}
                    type="text"
                    value={query}
                    aria-label={`Filter quotation matches for ${lineLabel}`}
                    aria-controls={listboxId}
                    aria-activedescendant={activeDescendant}
                    placeholder="Filter by reference or description"
                    onChange={(event) => onQueryChange(event.target.value)}
                    className="w-full rounded-md border border-rule bg-white px-2 py-1 text-small text-ink-900 outline-hidden placeholder:text-ink-300 focus:border-accent-400 focus:ring-2 focus:ring-accent-500/20"
                  />
                </div>
              ) : null}
              <div
                ref={listRef}
                id={listboxId}
                role="listbox"
                tabIndex={-1}
                aria-label={`Quotation match options for ${lineLabel}`}
                aria-activedescendant={showSearch ? undefined : activeDescendant}
                className="max-h-64 overflow-auto scroll-thin outline-hidden"
              >
                {pickerOptions.map((option, index) => (
                  <button
                    key={option.key}
                    id={`${listboxId}-opt-${index}`}
                    type="button"
                    role="option"
                    aria-selected={option.selected}
                    aria-disabled={option.disabled ? "true" : undefined}
                    disabled={option.disabled}
                    tabIndex={-1}
                    data-index={index}
                    onMouseEnter={() => {
                      if (!option.disabled) setActiveIndex(index);
                    }}
                    onClick={() => chooseOption(option)}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-small transition-colors duration-100 ${
                      option.disabled
                        ? "cursor-not-allowed text-ink-300"
                        : index === safeActive
                          ? "bg-accent-50 font-medium text-accent-800"
                          : "text-ink-700"
                    }`}
                  >
                    <span className="truncate">{option.text}</span>
                    {option.selected ? (
                      <svg
                        width="12"
                        height="12"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        aria-hidden="true"
                        className="shrink-0"
                      >
                        <path d="M3 8.5l3.5 3.5L13 4.5" />
                      </svg>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      {!readOnly && showSuggestion && suggestion !== null ? (
        <span
          title={suggestionReason(suggestion)}
          className="inline-flex flex-wrap items-center gap-1 rounded-md border border-accent-200 bg-accent-50 px-2 py-0.5 text-caption font-medium text-accent-800"
        >
          <span>Match to Quotation {suggestion.ref}?</span>
          <button
            type="button"
            onClick={onAcceptSuggestion}
            className="cursor-pointer font-semibold text-accent-700 underline underline-offset-2 outline-hidden hover:text-accent-900 focus-visible:ring-2 focus-visible:ring-accent-500/40"
          >
            Match
          </button>
          <button
            type="button"
            onClick={onDismissSuggestion}
            className="cursor-pointer text-accent-600 underline underline-offset-2 outline-hidden hover:text-accent-800 focus-visible:ring-2 focus-visible:ring-accent-500/40"
          >
            Dismiss
          </button>
        </span>
      ) : null}
      {showPicker && hasAmbiguous ? (
        <button
          type="button"
          onClick={() => openMenu(ambiguousList.map((candidate) => candidate.ref))}
          className="inline-flex cursor-pointer items-center rounded-md border border-accent-200 bg-accent-50 px-2 py-0.5 text-caption font-medium text-accent-800 outline-hidden hover:bg-accent-100 focus-visible:ring-2 focus-visible:ring-accent-500/40"
        >
          Choose match ({ambiguousList.length} candidates)
        </button>
      ) : null}
      {!readOnly && justAutoMatched && state.kind === "matched" ? (
        <span
          aria-live="polite"
          className="inline-flex flex-wrap items-center gap-1 rounded-md border border-success-200 bg-success-50 px-2 py-0.5 text-caption text-success-800"
        >
          <span>Matched to Quotation {state.ref} ·</span>
          <button
            type="button"
            onClick={onUndoAutoMatch}
            className="cursor-pointer font-medium text-success-700 underline underline-offset-2 outline-hidden hover:text-success-900 focus-visible:ring-2 focus-visible:ring-success-500/40"
          >
            Undo
          </button>
        </span>
      ) : null}
      {legacyDiscountPercent !== null ? (
        <span title="Recorded before row discounts were retired; kept unchanged">
          <Badge tone="neutral">
            Legacy row discount {formatPercent(legacyDiscountPercent)}
          </Badge>
        </span>
      ) : null}
    </div>
  );
}
