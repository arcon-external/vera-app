// rc3 (#718): the quotation items not yet on this purchase order, one card per
// quotation item, offering only unclaimed leaves. Identity is the quotation
// reference; a negotiated price or quantity on a line never re-opens a ghost.
//
// FROZEN INTERFACE — implemented by ticket 718-ghost-panel; wired by
// 718-editor-integration. Do not change the props without the lead.

import type { CurrencyInfo } from "../format";
import type { SelectionGesture } from "../lineSelection";
import type { GhostGroup } from "../poSourceMatch";

export interface PurchaseOrderGhostPanelProps {
  /** Unclaimed, offerable leaves grouped by quotation item (`ghostGroups`). */
  groups: GhostGroup[];
  currency: CurrencyInfo;
  /** Selection keys are `ghost:<ref>`; this set holds the bare refs. */
  selectedRefs: ReadonlySet<string>;
  onSelect: (ref: string, gesture: SelectionGesture) => void;
  /** Adds one leaf, a whole quotation item, or everything shown. */
  onAdd: (refs: string[]) => void;
  /** Hides for this editing session only (nothing is recorded). */
  onHide: (refs: string[]) => void;
  tutorial?: boolean;
}

export function PurchaseOrderGhostPanel(props: PurchaseOrderGhostPanelProps) {
  if (props.groups.length === 0) return null;
  return <div data-quotation-ghost-panel="" />;
}

export interface PurchaseOrderSelectionBarProps {
  /** Selected display lines plus selected ghosts. */
  count: number;
  /** Aggregate needs two or more selected items. */
  canAggregate: boolean;
  /** How many selected lines are matched to quotation items (Delete confirms then). */
  matchedCount: number;
  /** Selected ghosts among `count` (Delete hides them). */
  ghostCount: number;
  onAggregate: () => void;
  onDelete: () => void;
  onClear: () => void;
}

export function PurchaseOrderSelectionBar(props: PurchaseOrderSelectionBarProps) {
  if (props.count === 0) return null;
  return <div data-po-selection-bar="" />;
}
