// rc3 (#718): the per-line quotation match control: what the line is matched
// to, the picker that changes it, and the auto-match / suggestion chips.
//
// FROZEN INTERFACE — implemented by ticket 718-line-match; wired by
// 718-editor-integration. Do not change the props without the lead.

import type { MatchCandidate } from "../poSourceMatch";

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

export function PurchaseOrderLineMatch(props: PurchaseOrderLineMatchProps) {
  return <div data-line-match={props.state.kind} />;
}
