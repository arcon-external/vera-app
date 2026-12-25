// rc3 (#718): the per-line quotation match control: what the line is matched
// to, the picker that changes it, and the auto-match / suggestion chips.
//
// FROZEN INTERFACE — implemented by ticket 718-line-match; wired by
// 718-editor-integration. Do not change the props without the lead.

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { MatchCandidate } from "../poSourceMatch";
import { HighlightMatches, matchesSearch } from "./search/match";
import { SearchField } from "./search/SearchField";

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

const PICKER_WIDTH = 360;
const PICKER_GAP = 4;
const PICKER_EDGE = 8;

/**
 * Where the open picker sits (#747): under its trigger, left edges aligned,
 * at least as wide as the trigger; above it when there is no room below.
 * Pure, so the flip is testable.
 */
export function pickerPlacement(
  trigger: { top: number; bottom: number; left: number; width: number },
  pickerHeight: number,
  viewport: { width: number; height: number }
): {
  top: number;
  left: number;
  width: number;
  placement: "top" | "bottom";
} {
  const maxWidth = Math.max(0, viewport.width - 2 * PICKER_EDGE);
  const width = Math.min(Math.max(PICKER_WIDTH, trigger.width), maxWidth);
  const left = Math.max(
    PICKER_EDGE,
    Math.min(trigger.left, viewport.width - width - PICKER_EDGE)
  );
  const below = trigger.bottom + PICKER_GAP;
  const fitsBelow = below + pickerHeight <= viewport.height - PICKER_EDGE;
  const above = trigger.top - PICKER_GAP - pickerHeight;
  if (!fitsBelow && above >= PICKER_EDGE) {
    return { top: above, left, width, placement: "top" };
  }
  return { top: below, left, width, placement: "bottom" };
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

  const [position, setPosition] = useState<{
    top: number;
    left: number;
    width: number;
    placement: "top" | "bottom";
  } | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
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
    const leaves: PickerOption[] = sourceOptions
      .filter((option) => {
        if (restrict !== null && !restrict.includes(option.ref)) return false;
        return matchesSearch(filter, [option.ref, option.label, option.description]);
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
    setPosition(null);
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

  const place = () => {
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (trigger === null || popover === null) return;
    setPosition(
      pickerPlacement(trigger.getBoundingClientRect(), popover.offsetHeight, {
        width: window.innerWidth,
        height: window.innerHeight,
      })
    );
  };

  // The filtered list changes the popover's height, so it is placed again.
  useLayoutEffect(() => {
    if (open) place();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query, restrictTo]);

  // Focus moves only once the popover is placed: until then it is
  // visibility:hidden and a browser refuses focus inside a hidden subtree.
  const placed = position !== null;
  useEffect(() => {
    if (!open || !placed) return;
    if (showSearch) searchRef.current?.focus({ preventScroll: true });
    else listRef.current?.focus({ preventScroll: true });
  }, [open, placed, showSearch]);

  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      ((rootRef.current?.contains(target) ?? false) ||
        (popoverRef.current?.contains(target) ?? false));
    const onMouseDown = (event: MouseEvent) => {
      if (!inside(event.target)) closeMenu(false);
    };
    // Anything that moves the trigger would leave the popover floating in
    // the wrong place, so it closes (the list's own scroll does not).
    const onMove = (event: Event) => {
      if (event.type === "scroll" && inside(event.target)) return;
      closeMenu(inside(document.activeElement));
    };
    document.addEventListener("mousedown", onMouseDown);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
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

  let chipTone: "success" | "internal" | "danger" | "neutral";
  let chipContent: React.ReactNode;
  let chipTitle: string | undefined;
  let chipInteractive = showPicker;
  switch (state.kind) {
    case "matched":
      chipTone = "success";
      chipTitle = undefined;
      chipContent = (
        <>
          <span aria-hidden="true" className="font-semibold">
            ✓
          </span>
          <span>Quotation {state.ref}</span>
          {state.origin === "auto" ? (
            <span
              title="Matched automatically by description and unit"
              className="inline-flex items-center gap-0.5 text-micro font-medium text-success-700"
            >
              <span aria-hidden="true">✦</span> auto
            </span>
          ) : null}
        </>
      );
      break;
    case "extra":
      chipTone = "internal";
      chipTitle = "Not on the quotation — counts as an extra expense in Reports";
      chipContent = <span>Extra expense</span>;
      break;
    case "legacy":
      chipTone = "neutral";
      chipTitle = undefined;
      chipInteractive = false;
      chipContent = <span>Legacy line — no quotation match</span>;
      break;
    case "unknown":
      chipTone = "danger";
      chipTitle = `Unknown reference ${state.ref}`;
      chipContent = (
        <span>
          {showPicker ? "Choose a match" : `Unknown reference ${state.ref}`}
        </span>
      );
      break;
    case "duplicate":
      chipTone = "danger";
      chipTitle = `Quotation ${state.ref} is also on ${linesText(state.otherLines)}`;
      chipContent = (
        <span>
          Quotation {state.ref} · also on {linesText(state.otherLines)}
        </span>
      );
      break;
  }

  const chipToneClass: Record<typeof chipTone, string> = {
    success: "border-success-200 bg-success-50 text-success-700",
    internal: "border-internal-200 bg-internal-50 text-internal-700",
    danger: "border-danger-200 bg-danger-50 text-danger-700",
    neutral: "border-rule bg-paper-subtle text-ink-500",
  };
  const chipHoverClass: Record<typeof chipTone, string> = {
    success: "hover:bg-success-100",
    internal: "hover:bg-internal-100",
    danger: "hover:bg-danger-100",
    neutral: "",
  };
  const chipClass = `inline-flex h-6 max-w-full items-center gap-1 whitespace-nowrap rounded-md border px-2 text-caption font-medium ${
    chipToneClass[chipTone]
  }${
    chipInteractive
      ? ` transition-colors duration-150 ease-out-quart ${chipHoverClass[chipTone]} outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40`
      : ""
  }`;
  const chipSuggestionClass =
    "inline-flex h-6 max-w-full items-center gap-1 whitespace-nowrap rounded-md border border-accent-200 bg-accent-50 px-2 text-caption font-medium text-accent-800";
  const activeDescendant =
    safeActive >= 0 ? `${listboxId}-opt-${safeActive}` : undefined;

  const statusChip = chipInteractive ? (
    <button
      ref={triggerRef}
      type="button"
      data-match-chip=""
      aria-label={`Quotation match for ${lineLabel}`}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={open ? listboxId : undefined}
      title={chipTitle}
      onClick={() => (open ? closeMenu() : openMenu())}
      onKeyDown={onTriggerKeyDown}
      className={chipClass}
    >
      {chipContent}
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
  ) : (
    <span data-match-chip="" title={chipTitle} className={chipClass}>
      {chipContent}
    </span>
  );

  return (
    <div
      ref={rootRef}
      data-line-match={state.kind}
      className="flex flex-wrap items-center gap-x-2 gap-y-1.5"
    >
      {chipInteractive ? (
        <div className="relative">
          {statusChip}
          {open && typeof document !== "undefined"
            ? createPortal(
            <div
              ref={popoverRef}
              data-line-match-popover=""
              data-placement={position?.placement ?? "bottom"}
              onKeyDown={onMenuKeyDown}
              style={{
                top: position?.top ?? 0,
                left: position?.left ?? 0,
                width: position?.width ?? PICKER_WIDTH,
                visibility: position === null ? "hidden" : undefined,
              }}
              className="fixed z-50 rounded-lg border border-rule bg-white py-1 shadow-pop"
            >
              {showSearch ? (
                <div className="border-b border-rule px-2 py-2">
                  <SearchField
                    size="picker"
                    inputRef={searchRef}
                    value={query}
                    onChange={onQueryChange}
                    label={`Filter quotation matches for ${lineLabel}`}
                    placeholder="Reference or description"
                    ariaControls={listboxId}
                    ariaActiveDescendant={activeDescendant}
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
                        ? "text-ink-300"
                        : index === safeActive
                          ? "bg-accent-50 font-medium text-accent-800"
                          : "text-ink-700"
                    }`}
                  >
                    <span className="truncate">
                      <HighlightMatches text={option.text} query={query} />
                    </span>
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
                {query.trim() !== "" && pickerOptions.length === 1 ? (
                  <p
                    data-line-match-empty=""
                    className="px-3 py-2 text-small text-ink-500"
                  >
                    No matches for “{query.trim()}”.
                  </p>
                ) : null}
              </div>
            </div>,
            document.body
          )
            : null}
        </div>
      ) : (
        statusChip
      )}
      {(variance ?? []).map((note, index) => (
        <span
          key={`${note}-${index}`}
          className="inline-flex min-h-6 max-w-full items-center rounded-md border border-internal-200 bg-internal-50 px-2 py-0.5 text-caption tabular-nums text-internal-700"
        >
          {note}
        </span>
      ))}
      {!readOnly && showSuggestion && suggestion !== null ? (
        <span
          title={suggestionReason(suggestion)}
          className={chipSuggestionClass}
        >
          <span>Match to Quotation {suggestion.ref}?</span>
          <button
            type="button"
            onClick={onAcceptSuggestion}
            className="font-semibold text-accent-700 underline underline-offset-2 outline-hidden hover:text-accent-900 focus-visible:ring-2 focus-visible:ring-accent-500/40"
          >
            Match
          </button>
          <button
            type="button"
            onClick={onDismissSuggestion}
            className="text-accent-600 underline underline-offset-2 outline-hidden hover:text-accent-800 focus-visible:ring-2 focus-visible:ring-accent-500/40"
          >
            Dismiss
          </button>
        </span>
      ) : null}
      {showPicker && hasAmbiguous ? (
        <button
          type="button"
          onClick={() => openMenu(ambiguousList.map((candidate) => candidate.ref))}
          className={`${chipSuggestionClass} transition-colors duration-150 ease-out-quart outline-hidden hover:bg-accent-100 focus-visible:ring-2 focus-visible:ring-accent-500/40`}
        >
          Choose match ({ambiguousList.length} candidates)
        </button>
      ) : null}
      {!readOnly && justAutoMatched && state.kind === "matched" ? (
        <span
          aria-live="polite"
          className="inline-flex h-6 flex-wrap items-center gap-1 rounded-md border border-success-200 bg-success-50 px-2 text-caption text-success-800"
        >
          <span>Matched to Quotation {state.ref} ·</span>
          <button
            type="button"
            onClick={onUndoAutoMatch}
            className="font-medium text-success-700 underline underline-offset-2 outline-hidden hover:text-success-900 focus-visible:ring-2 focus-visible:ring-success-500/40"
          >
            Undo
          </button>
        </span>
      ) : null}
      {legacyDiscountPercent !== null ? (
        <span
          data-legacy-discount=""
          title="Recorded before row discounts were retired; kept unchanged"
          className="tnum inline-flex h-6 items-center whitespace-nowrap rounded-md border border-rule bg-paper-subtle px-2 text-caption tabular-nums text-ink-600"
        >
          Legacy row discount {formatPercent(legacyDiscountPercent)}
        </span>
      ) : null}
    </div>
  );
}
