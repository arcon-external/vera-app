import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  CorrectPurchaseOrder,
  CreatePurchaseOrderBlankDraft,
  FinalizePurchaseOrder,
  GetPurchaseOrderReview,
  LinkPurchaseOrderDraftSource,
  PreviewPurchaseOrderDraftLink,
  UpdatePurchaseOrderDraft,
} from "@backend/backend/Quotation";
import { backend } from "@backend/models";
import type { CompanyUnitOption } from "../companyUnits";
import { errorMessage } from "../errors";
import type { CurrencyInfo } from "../format";
import {
  conflictNeedsCorrection,
  correctionReasonError,
  trimCorrectionReason,
  writeOutcome,
  type PurchaseOrderConflictDTO,
} from "../poCorrection";
import {
  buildFinalizeInput,
  comparePurchaseOrder,
  decisionsForCurrentValues,
  evaluateReview,
  type PurchaseOrderReviewDTO,
  type PurchaseOrderSourceDTO,
  type PurchaseOrderSourceLineDTO,
} from "../poFinalize";
import {
  buildPurchaseOrderUpdate,
  calculatePurchaseOrder,
  listValidationBlockers,
  initialPurchaseOrderEditorState,
  isPurchaseOrderBusinessCategory,
  isPurchaseOrderDirty,
  latestPersistedVersion,
  lineKindFor,
  newPurchaseOrderLineKey,
  parseQuantityScaled,
  parseUnitPriceMinor,
  purchaseOrderVarianceBadges,
  PURCHASE_ORDER_BUSINESS_CATEGORY_OPTIONS,
  PURCHASE_ORDER_LINK_REQUIRED_COPY,
  purchaseOrderEditorReducer,
  sourceStateOf,
  type PurchaseOrderBusinessCategory,
  type PurchaseOrderDTO,
  type PurchaseOrderEditorAction,
  type PurchaseOrderEditorState,
  type PurchaseOrderLine,
  type PurchaseOrderLineKind,
  type PurchaseOrderUpdateInput,
} from "../purchaseOrder";
import {
  aggregateDisplayUnitPriceMinor,
  aggregateKeyOf,
  aggregateTotalMinor,
  groupIntoAggregate,
} from "../poAggregate";
import {
  draftLinkConflictWarning,
  draftLinkCurrencyRemedy,
  draftLinkRefusalMessage,
  draftLinkTaxChoiceFor,
  draftTaxBasisLabel,
  planDraftLink,
  type PurchaseOrderDraftLinkPreviewDTO,
  type PurchaseOrderDraftTaxChoice,
  type PurchaseOrderLinkTaxPrompt,
} from "../poDraftLink";
import { focusFirstInvalidField, quantityError, unitPriceError } from "../invalidField";
import type { POSourceAvailability } from "../poSelector";
import {
  applyMatches,
  claimedRefs,
  clearMatch,
  ghostGroups as buildGhostGroups,
  isLegacyLine,
  lineFromLeaf,
  lineRef,
  matchLines,
  matchPickerOptions,
  sourceLeaves,
  unknownRefs,
  type MatchCandidate,
  type SourceLeaf,
} from "../poSourceMatch";
import {
  applySelection,
  clearSelection,
  pruneSelection,
  type SelectionGesture,
  type SelectionState,
} from "../lineSelection";
import {
  InlineQuoteField,
  InlineQuoteSelect,
  type InlineQuoteMode,
  type InlineQuoteValue,
} from "./QuoteInlineField";
import { PurchaseOrderAggregateHeader } from "./PurchaseOrderAggregateHeader";
import {
  PurchaseOrderGhostPanel,
  PurchaseOrderSelectionBar,
} from "./PurchaseOrderGhostPanel";
import {
  PurchaseOrderLineMatch,
  type LineMatchOption,
  type LineMatchState,
} from "./PurchaseOrderLineMatch";
import { PurchaseOrderDocumentPanel } from "./PurchaseOrderDocumentPanel";
import { PurchaseOrderConflictPrompt } from "./PurchaseOrderConflictPrompt";
import { emitFeaturesTutorialAdvance } from "./FeaturesTutorial";
import {
  QUOTE_BAR_CHOICE_REVEAL,
  QUOTE_BAR_RESOLVED_EVENT,
  QUOTE_BAR_REVEAL,
} from "../tutorialAnchors";
import { PurchaseOrderFinalConfirmationView } from "./PurchaseOrderFinalize";
import { PurchaseOrderTotals } from "./PurchaseOrderTotals";
import {
  ItemEditor,
  type EditorItem,
  type EditorLineField,
  type EditorSubItem,
} from "./ItemEditor";
import {
  addSubLine,
  editorItemsFromGroups,
  groupPurchaseOrderLines,
  moveSubLine,
  patchGroupParentDescription,
  patchLine,
  patchSubLine,
  removeGroup,
  splitPlainLine,
} from "../purchaseOrderLines";
import { Select } from "./Select";
import {
  SERVICE_CATEGORY_OPTIONS,
  TAX_TYPE_OPTIONS,
  TAX_ZONE_OPTIONS,
} from "../tax";
import {
  Badge,
  Button,
  Card,
  Field,
  SectionHeading,
  StatusBanner,
  TextAreaField,
  fieldClass,
} from "./ui";
import type {
  HeaderFieldKey,
  ReconciliationSourceValues,
} from "../poReconciliation";
import { hasAckRecording, type LineField } from "../poReconciliation.lines";
import {
  wailsReconciliationTransport,
  type ReconciliationTransport,
} from "../poReconciliationAdapter";
import { useReconciliationSession } from "../useReconciliationSession";

// Issue #468: the PO draft workspace. The header keeps the customer snapshot
// read-only (a directory edit must not rewrite this order) while the agreed
// commercial details stay editable; the lines are the customer's order, with
// quantity as a 4-decimal string and money in the PO's own currency.
//
// The calculation (#470) is shown beside the entry: row discounts,
// customer-facing PPN, and the grand total. The source
// quotation's printed figures stay in their own group. Differences, PDF and
// confirmation number belong to #471/#472/#474. A draft is deliberately
// unfinished, so Save draft only stores what was entered.

export interface HeaderFieldErrors {
  businessCategory?: string;
  poNumber?: string;
  poDate?: string;
  receivedDate?: string;
  requestedDeliveryDate?: string;
  paymentTerms?: string;
}

export interface FinalSaveBlockerLink {
  key: string;
  label: string;
  message: string;
  onFocus: () => void;
}

interface EditorStableActions {
  aggregateKeyOf: (item: EditorItem) => string;
  renderAggregateHeader: (key: string) => React.ReactNode;
  renderItemMeta: (item: EditorItem, index: number) => React.ReactNode;
  renderSubItemMeta: (
    item: EditorItem,
    sub: EditorSubItem,
    index: number,
    subIndex: number
  ) => React.ReactNode;
  onItemSelect: (
    itemKey: number,
    index: number,
    gesture: SelectionGesture
  ) => void;
  itemTone: (item: EditorItem) => "error" | "warning" | "matched" | undefined;
  fieldError: (
    item: EditorItem,
    sub: EditorSubItem | null,
    field: "description" | "quantity" | "unitPrice" | "uom"
  ) => string | null;
  onToggleAggregate: (key: string) => void;
  onLineFieldFocus: (itemKey: number, field: EditorLineField, subId?: number) => void;
  onLineFieldBlur: (itemKey: number, field: EditorLineField, subId?: number) => void;
  onLineSelectCommit: (
    itemKey: number,
    field: EditorLineField,
    value: string,
    subId?: number
  ) => void;
  onAddItem: () => void;
  onRemoveItem: (key: number) => void;
  onChange: (
    key: number,
    field: keyof EditorItem,
    value: string | string[] | boolean
  ) => void;
  onAddBullet: (key: number) => void;
  onRemoveBullet: (key: number, bulletIndex: number) => void;
  onBulletChange: (key: number, bulletIndex: number, value: string) => void;
  onEnableSubItems: (key: number) => void;
  onAddSubRow: (key: number) => void;
  onRemoveSubRow: (key: number, subId: number) => void;
  onPatchSubRow: (key: number, subId: number, patch: Partial<EditorSubItem>) => void;
  onMoveSubRow: (key: number, subId: number, direction: -1 | 1) => void;
  onAddSubBullet: (key: number, subId: number) => void;
  onRemoveSubBullet: (key: number, subId: number, bulletIndex: number) => void;
  onSubBulletChange: (
    key: number,
    subId: number,
    bulletIndex: number,
    value: string
  ) => void;
}

const noop = () => undefined;
type AutoMatchLineSnapshot = {
  lineKind: PurchaseOrderLineKind;
  quotationItemNo: number | null;
  quotationSubNo: number | null;
  groupKey: string;
  parentDescription: string;
  quotedUnitPriceMinor?: number | null;
  remainingQuantityScaled?: number | null;
};
const EMPTY_CURRENCY_OPTIONS: CurrencyInfo[] = [];
const EMPTY_HEADER_ERRORS: HeaderFieldErrors = {};
const EMPTY_BLOCKERS: FinalSaveBlockerLink[] = [];

export interface PurchaseOrderEditorViewProps {
  state: PurchaseOrderEditorState;
  dispatch: (action: PurchaseOrderEditorAction) => void;
  currency: CurrencyInfo;
  /** The loaded currency catalogue; the basis is editable before linking. */
  currencyOptions?: CurrencyInfo[];
  uomOptions: CompanyUnitOption[];
  incotermOptions: { value: string; label: string }[];
  /** Exact quotation values for the inline field bars and ghost items. */
  quoteSource?: ReconciliationSourceValues | null;
  quoteLines?: PurchaseOrderSourceLineDTO[] | null;
  /** #653: the current bought state, used for remaining-quantity badges. */
  availability?: POSourceAvailability | null;
  /** Safe deferred linking for #497; it never replaces or creates a record. */
  onLinkQuotation?: () => void;
  onSave: () => void;
  onCancel: () => void;
  /** Opens the final-save confirmation. */
  onFinalSave: () => void;
  /** True while the confirmation's exact source is being loaded. */
  finalSaving: boolean;
  /** "correction" replaces a saved record and requires the reason (#473). */
  mode?: "draft" | "correction";
  correctionReason?: string;
  onCorrectionReasonChange?: (value: string) => void;
  /** Shown read-only in correction mode; there is no input for it. */
  confirmationNumber?: string;
  /**
   * Ticket 02: the Save draft / Final Save buttons live in the shell action
   * bar instead of this footer. When true the footer keeps only Cancel and
   * the status line, so the two primary actions never render twice. The
   * standalone harnesses leave this unset and keep the footer buttons.
   */
  actionsInShell?: boolean;
  onCommitField?: (field: HeaderFieldKey, explicitValue?: string) => void;
  onFocusField?: (field: HeaderFieldKey) => void;
  onFocusLine?: (lineKey: string, field: LineField) => void;
  /** U1: removal that moves focus and announces; falls back to plain dispatch. */
  onRemoveLine?: (lineKey: string) => void;
  /** U1: adding a line focuses the new description and announces it. */
  onAddLine?: () => void;
  /**
   * Ticket 05: line reconciliation wiring: blur commits each line field;
   * feedback keys are `clientKey:field`. Absent in harnesses without a source.
   */
  onCommitLine?: (
    lineKey: string,
    field: LineField,
    explicitRaw?: string | { enabled: boolean; percent: string | number }
  ) => void;
  /**
   * Ticket 04: the Final Save gate also applies to the standalone footer.
   * When unresolved items block, the button stays focusable with
   * aria-disabled and activates the same blocked path as the shell slot.
   */
  gateUnresolvedCount?: number;
  gateBlockedMessage?: string | null;
  onBlockedActivate?: () => void;
  /**
   * The page renders totals in the sticky rail beside the form. Standalone
   * harnesses leave this unset and keep the totals below the lines.
   */
  totalsInRail?: boolean;
  /** The page's rail owns the source card; standalone harnesses keep it inline. */
  sourcePanelInRail?: boolean;
  /**
   * Issue #604: the active tutorial step's reveal key. `quote-bar` keeps the
   * Payment terms bar open while the guide explains it; `quote-bar-choice`
   * additionally lets either bar action resolve the step.
   */
  tutorialReveal?: string | null;
  /** Issue #606: the ghost lesson targets the ✓/✕ pair of each ghost card. */
  tutorial?: boolean;
  /** rc3: per-header-field validation messages shown after a Final Save try. */
  headerErrors?: HeaderFieldErrors;
  /** rc3: every reason Final Save cannot proceed, listed near the action bar. */
  finalSaveBlockers?: FinalSaveBlockerLink[];
  /** rc3: bumped after a draft link commits; the view auto-matches once. */
  autoMatchToken?: number;
  /** rc3: true after a Final Save attempt (line field errors become visible). */
  validationAttempted?: boolean;
}

export interface PurchaseOrderEditorPageProps {
  order: PurchaseOrderDTO;
  currency: CurrencyInfo;
  currencyOptions?: CurrencyInfo[];
  uomOptions: CompanyUnitOption[];
  incotermOptions: { value: string; label: string }[];
  /** #497: the shared selector confirmed an exact pair; link it inline. */
  onLinkQuotation?: () => void;
  /**
   * #653: reads the current bought state for this draft's source, so ghost
   * lines use the remaining quantity and the inline badges compare against the
   * current answer. Optional for standalone harnesses.
   */
  loadAvailability?: (
    quotationId: number,
    revision: number
  ) => Promise<POSourceAvailability>;
  /**
   * Reports the stored record. `corrected` is true when this save went through
   * the correction flow, including a draft that was transitioned into one after
   * an intervening finalization (wave 2 of #473), so the page can word its
   * success message truthfully.
   */
  onSaved: (order: PurchaseOrderDTO, corrected?: boolean) => void;
  onCancel: () => void;
  /**
   * Reports whether the draft holds unsaved changes, so the page that owns
   * navigation (App) can ask before unmounting this editor. The editor stays
   * the only place that decides dirtiness; App never re-derives it.
   */
  onDirtyChange?: (dirty: boolean) => void;
  /**
   * Wave 2 of #473: the editor moved a draft write into the correction flow
   * after an intervening finalization. App should treat this record as a
   * correction from now on, so Cancel returns to the saved view instead of the
   * archive.
   */
  onCorrectionStart?: () => void;
  /** "correction" edits a saved record; every save then needs a reason. */
  mode?: "draft" | "correction";
  /**
   * #497: the exact source App's shared selector confirmed for this draft.
   * The editor persists its working copy, links immediately and clears the
   * target through onLinkTargetHandled.
   */
  pendingLinkTarget?: { quotationId: number; revisionNumber: number } | null;
  onLinkTargetHandled?: () => void;
  /** #497: the link committed; App words its success message. */
  onLinked?: (order: PurchaseOrderDTO) => void;
  /**
   * rc3: the link attempt either committed or was refused. App settles the
   * selector's awaiting confirm promise so a refusal shows inline at step 2.
   */
  /**
   * rc3: after a link commits, wave 2 fills this optional auto-match hook.
   * Wave 1 deliberately does no matching here.
   */
  onLinkedAutoMatch?: () => void;
  onLinkResult?: (
    result:
      | { ok: true; order: PurchaseOrderDTO }
      | { ok: false; error: string }
  ) => void;
  /**
   * rc3: a touched draft whose tax basis differs asks for the inline keep/use
   * choice. When supplied, the prompt is delegated (App renders it in selector
   * step 2); otherwise the editor renders the same card inline.
   */
  onLinkTaxChoice?: (prompt: PurchaseOrderLinkTaxPrompt | null) => void;
  /**
   * Ticket 02: renders Save draft / Final Save in the shell action bar. When
   * true the footer keeps only Cancel; the entry view reports its actions
   * through onShellActions so App can render them in the sticky shell slot
   * that stays reachable while the form scrolls. The confirmation view keeps
   * its own buttons and reports null.
   */
  actionsInShell?: boolean;
  onShellActions?: (actions: POEditorShellActions | null) => void;
  /**
   * Ticket 04: the reconciliation backend. Defaults to the Wails bindings;
   * component tests pass a fake. The pane never touches bindings directly.
   */
  reconciliationTransport?: ReconciliationTransport;
  /** Attribution for local keep/use decisions; the server stamps its own. */
  actorId?: number;
  actorName?: string;
  /**
   * Issue #595: the Features Tutorial runs on a client-only practice order.
   * The editor still shows the real controls, but Save and Final Save are
   * practice actions and the source review is supplied, never fetched.
   */
  tutorial?: boolean;
  tutorialReview?: PurchaseOrderReviewDTO | null;
  onTutorialAction?: () => void;
  /** Issue #604: the active step's reveal key, mapped to the quote bar. */
  tutorialReveal?: string | null;
}

/**
 * Ticket 02: the PO editor's primary actions as App's shell renders them.
 * The editor owns the enabled rules (saving, source-less) and the callbacks;
 * App only places the buttons in the sticky action-bar slot. Kept separate
 * from the footer markup so Jessy's visual follow-up touches one place.
 *
 * Ticket 04 extends the bridge with the reconciliation gate: the unresolved
 * header count, the blocked message, and the blocked-activation path that
 * focuses the first unresolved item instead of saving.
 */
export interface POEditorShellActions {
  mode: "draft" | "correction";
  dirty: boolean;
  saving: boolean;
  reviewLoading: boolean;
  sourceLess: boolean;
  unresolvedCount: number;
  blockedMessage: string | null;
  /** rc3: the blocker summary near the action bar, each focusing its field. */
  finalSaveBlockers?: FinalSaveBlockerLink[];
  onSave: () => void;
  onFinalSave: () => void;
  onCancel: () => void;
  onBlockedActivate: () => void;
}

/**
 * The one discard confirmation. Both paths that can lose a draft's unsaved
 * state -- the editor's Cancel button and App's navigation guard -- open this
 * same component from one pending decision, so two confirmations can never
 * stand at once.
 *
 * It is modal: focus enters on Keep editing, Tab and Shift+Tab wrap inside the
 * dialog, Escape means Keep editing, and closing restores focus to the control
 * that opened it. The caller marks the background inert (AppShell's `inert`
 * prop); keeping that explicit rather than reaching outside this component
 * makes the ownership of the page visible where the page is composed.
 */
const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusableWithin(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
}

export function PurchaseOrderDiscardPrompt({
  onKeepEditing,
  onDiscard,
  returnFocus,
  description = "The draft was saved earlier. Changes since then will be lost.",
}: {
  onKeepEditing: () => void;
  onDiscard: () => void;
  /**
   * The control focused when the decision opened, captured before the shell
   * became inert. Null falls back to whatever holds focus at mount.
   */
  returnFocus?: HTMLElement | null;
  /**
   * Issue #491: the same modal now covers Quotation and Company edits, so the
   * sentence names what is actually being discarded. The default keeps the PO
   * draft wording for every existing call site.
   */
  description?: string;
}) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  // The effect owns the mounting decision; callbacks stay in refs so a parent
  // re-render cannot re-run it and steal focus a second time.
  const keepEditing = useRef(onKeepEditing);
  const discard = useRef(onDiscard);
  keepEditing.current = onKeepEditing;
  discard.current = onDiscard;
  const restoreTo = useRef<HTMLElement | null>(returnFocus ?? null);
  useEffect(() => {
    // A second navigation while the dialog stands (a tab click replacing the
    // Cancel action) moves the restoration target to the newer control.
    if (returnFocus !== null && returnFocus !== undefined) {
      restoreTo.current = returnFocus;
    }
  }, [returnFocus]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (
      restoreTo.current === null &&
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
    ) {
      restoreTo.current = document.activeElement;
    }
    const initial = dialog === null ? null : focusableWithin(dialog)[0] ?? dialog;
    initial?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // The dialog owns Escape; App's global shortcut listener must not
        // treat the same key as a page action.
        event.preventDefault();
        event.stopPropagation();
        keepEditing.current();
        return;
      }
      if (event.key !== "Tab" || dialog === null) return;
      const focusable = focusableWithin(dialog);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      const inside = dialog.contains(active);
      if (event.shiftKey && (active === first || !inside)) {
        event.preventDefault();
        last.focus();
        return;
      }
      if (!event.shiftKey && (active === last || !inside)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      const target = restoreTo.current;
      if (target !== null && target.isConnected) {
        target.focus();
      }
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink-950/45 p-5"
      role="presentation"
    >
      <div className="w-full max-w-md">
        <Card className="border-danger-200 p-4">
          <div
            ref={dialogRef}
            role="alertdialog"
            aria-modal="true"
            aria-label="Discard unsaved changes?"
            tabIndex={-1}
          >
            <p className="text-lead font-medium text-ink-900">
              Discard unsaved changes?
            </p>
            <p className="mt-1 text-small text-ink-500">{description}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button aria-label="Keep editing" onClick={onKeepEditing}>
                Keep editing
              </Button>
              <Button
                variant="danger"
                aria-label="Discard changes"
                onClick={onDiscard}
              >
                Discard changes
              </Button>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

/**
 * The correction payload must not carry the source-basis fields, even when a
 * never-linked draft happens to hold them: a saved-record correction has no
 * editable currency or tax basis and the server refuses those fields by name.
 */
function withoutSourceBasis(input: PurchaseOrderUpdateInput): Record<string, unknown> {
  const { Currency, TaxZone, TaxType, ServiceCategory, ...rest } = input;
  void Currency;
  void TaxZone;
  void TaxType;
  void ServiceCategory;
  return rest;
}

export interface FinalSaveBlockerItem {
  key: string;
  label: string;
  message: string;
  fieldLabel: string;
  target: "link" | "field" | "line-add" | "match";
}

/**
 * Every reason Final Save cannot proceed, in the order the controls appear.
 * Advisory reconciliation items are deliberately absent; Save draft never
 * consults this list.
 */
export function finalSaveBlockersFor(
  state: PurchaseOrderEditorState,
  validationBlockers: ReturnType<typeof listValidationBlockers>,
  reconciliationBlockers: ReadonlyArray<{ kind: string; label: string }>,
  availability: POSourceAvailability | null = null
): FinalSaveBlockerItem[] {
  const blockers: FinalSaveBlockerItem[] = [];
  if (state.sourceState !== "live") {
    blockers.push({
      key: "quotationLink",
      label: "Quotation link",
      message: PURCHASE_ORDER_LINK_REQUIRED_COPY,
      fieldLabel: "Link quotation",
      target: "link",
    });
  } else if (availability?.closed === true) {
    blockers.push({
      key: "quotationClosed",
      label: "Quotation link",
      message: "This quotation is closed",
      fieldLabel: "Link quotation",
      target: "link",
    });
  } else if (availability?.allBought === true) {
    blockers.push({
      key: "quotationAllBought",
      label: "Quotation link",
      message: "Every item on this revision is already bought",
      fieldLabel: "Link quotation",
      target: "link",
    });
  }
  if (!isPurchaseOrderBusinessCategory(state.header.businessCategory)) {
    blockers.push({
      key: "header:businessCategory",
      label: "Business category",
      message: "Choose a business category before Final Save.",
      fieldLabel: "Business category",
      target: "field",
    });
  }
  if (state.header.poNumber.trim() === "") {
    blockers.push({
      key: "header:poNumber",
      label: "Customer PO number",
      message: "A customer PO number is required before the PO can be saved.",
      fieldLabel: "Customer PO number",
      target: "field",
    });
  }
  // rc3 C8: a line's description is required alongside its quantity and price.
  // Listed before the numeric validation blockers so the focus helper reaches
  // the description input first, matching document order.
  state.lines.forEach((line, index) => {
    if (line.description.trim() !== "") return;
    blockers.push({
      key: `line:${index + 1}:description`,
      label: `Line ${index + 1} description`,
      message: `Line ${index + 1}: Enter a description.`,
      fieldLabel: `Description for line ${index + 1}`,
      target: "field",
    });
  });
  for (const entry of validationBlockers) {
    blockers.push({
      key: entry.key,
      label: entry.label,
      message: entry.message,
      fieldLabel: entry.fieldLabel,
      target: entry.key.startsWith("line:") ? "field" : "field",
    });
  }
  if (state.lines.length === 0) {
    blockers.push({
      key: "lines:none",
      label: "Line items",
      message: "Add at least one line before Final Save.",
      fieldLabel: "Add extra line",
      target: "line-add",
    });
  }
  for (const entry of reconciliationBlockers) {
    blockers.push({
      key: `reconciliation:${entry.kind}:${entry.label}`,
      label: entry.label,
      message: entry.label,
      fieldLabel: "Change quotation match",
      target: "match",
    });
  }
  return blockers;
}

function LockedField({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1.5">
      <span className="text-small font-medium text-ink-700">{label}</span>
      <div
        aria-readonly="true"
        className="flex h-10 cursor-default items-center justify-between gap-2 rounded-md border border-blue-500 bg-white px-3 text-body text-ink-900 shadow-sm ring-1 ring-blue-200/80"
      >
        <span className="truncate">{value}</span>
        <svg
          aria-hidden="true"
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          className="shrink-0 text-ink-400"
        >
          <path
            d="M3 4.5L6 7.5L9 4.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
}

/** A YYYY-MM-DD field reads as "10 Nov 2026" in the hero; the form keeps the
 *  ISO value because that is what the date input and the payload use. */
function displayPurchaseOrderDate(raw: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (match === null) return raw.trim() === "" ? "-" : raw;
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  );
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * One empty editor line, with the stable alias every write submits. The kind
 * defaults to quotation because a fresh split part of a sourced line fulfils
 * the same leaf; the explicit "Add extra line" action names extra itself.
 */
function newEditorLine(
  key: number,
  uom: string,
  lineKind: PurchaseOrderLineKind = "quotation"
): PurchaseOrderLine {
  return {
    key,
    clientKey: newPurchaseOrderLineKey(),
    persistedId: undefined,
    persistedClientKey: null,
    description: "",
    quantity: "1",
    uom,
    unitPrice: "0",
    discountEnabled: false,
    discountPercent: "0",
    quotationItemNo: null,
    quotationSubNo: null,
    lineKind,
    groupKey: "",
    parentDescription: "",
    descriptionLines: [],
    aggregateKey: null,
  };
}

/** A split-line identity. Source groups use `q:<itemNo>`; an extra group
 *  needs a value no other group can claim, so it gets a UUID. */
function newGroupKey(): string {
  const cryptoObject = globalThis.crypto;
  const uuid =
    cryptoObject !== undefined && typeof cryptoObject.randomUUID === "function"
      ? cryptoObject.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `g:${uuid}`;
}

/**
 * One line's entry controls: the customer's description, quantity, UoM and
 * unit price, then the row's own discount and the exact line total it
 * produces. Exported so the snapshot harness can show this row at 360/1280 --
 * the full editor page pushes it below the fold.
 */
export function FinalSaveBlockerSummary({
  blockers,
}: {
  blockers: FinalSaveBlockerLink[];
}) {
  if (blockers.length === 0) return null;
  return (
    <div
      role="group"
      aria-label="Final Save blockers"
      className="rounded-xl border border-rule bg-paper-subtle/70 px-4 py-3"
    >
      <p className="text-small font-medium text-ink-900">
        {blockers.length} {blockers.length === 1 ? "thing" : "things"} to fix
        before Final Save
      </p>
      <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
        {blockers.map((entry) => (
          <li key={entry.key}>
            <button
              type="button"
              onClick={entry.onFocus}
              className="cursor-pointer text-left text-small text-accent-700 underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
            >
              {entry.message}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PurchaseOrderEditorView({
  state,
  dispatch,
  currency,
  currencyOptions = EMPTY_CURRENCY_OPTIONS,
  uomOptions,
  incotermOptions,
  quoteSource = null,
  quoteLines = null,
  availability = null,
  onLinkQuotation,
  onSave,
  onCancel,
  onFinalSave,
  finalSaving,
  mode = "draft",
  correctionReason = "",
  onCorrectionReasonChange,
  confirmationNumber = "",
  actionsInShell = false,
  onCommitField,
  onFocusField,
  onFocusLine,
  onRemoveLine,
  onAddLine,
  onCommitLine,
  gateUnresolvedCount = 0,
  gateBlockedMessage = null,
  onBlockedActivate,
  totalsInRail = false,
  sourcePanelInRail = false,
  tutorialReveal = null,
  tutorial = false,
  headerErrors = EMPTY_HEADER_ERRORS,
  finalSaveBlockers = EMPTY_BLOCKERS,
  autoMatchToken = 0,
  validationAttempted = false,
}: PurchaseOrderEditorViewProps) {
  const dirty = useMemo(() => isPurchaseOrderDirty(state), [state]);
  const correcting = mode === "correction";
  const quoteBarForcedOpen =
    tutorialReveal === QUOTE_BAR_REVEAL ||
    tutorialReveal === QUOTE_BAR_CHOICE_REVEAL;
  const quoteBarResolvesTutorial = tutorialReveal === QUOTE_BAR_CHOICE_REVEAL;
  const resolveQuoteBar = quoteBarResolvesTutorial
    ? () => emitFeaturesTutorialAdvance(QUOTE_BAR_RESOLVED_EVENT)
    : undefined;
  const activeCurrency =
    currencyOptions.find((option) => option.code === state.currency) ?? currency;
  // The panel and the save guard read the same pure calculation, so the number
  // on screen is the number the payload will carry.
  const calculation = useMemo(
    () => calculatePurchaseOrder(state, activeCurrency),
    [state, activeCurrency]
  );

  // #573: the flat rows are grouped for the quotation line-item component.
  // Every edit maps back onto the rows that own the value; the parent row of a
  // split line is a presentation, never a row of its own.
  const groups = useMemo(() => groupPurchaseOrderLines(state.lines), [state.lines]);
  const plainGroupCount = groups.filter((group) => group.groupKey === "").length;
  const subItemCount = state.lines.length - plainGroupCount;
  const editorItems = useMemo(
    () => editorItemsFromGroups(groups, activeCurrency),
    [groups, activeCurrency]
  );
  const groupByKey = useMemo(
    () => new Map(groups.map((group) => [group.key, group] as const)),
    [groups]
  );
  const [inlineUsedFields, setInlineUsedFields] = useState<Set<string>>(new Set());
  const [inlineOriginalFields, setInlineOriginalFields] = useState<Set<string>>(new Set());
  const inlineOriginalValues = useRef<Record<string, string>>({});

  // rc3 C4/C6: reference-based ghosts. A leaf is claimed by its reference
  // alone (never by price or quantity); hidden refs last this session only.
  const leaves = useMemo(
    () => sourceLeaves(quoteLines ?? [], availability),
    [quoteLines, availability]
  );
  const [hiddenRefs, setHiddenRefs] = useState<Set<string>>(() => new Set());
  const ghostGroups = useMemo(
    () => buildGhostGroups(leaves, state.lines, hiddenRefs),
    [leaves, state.lines, hiddenRefs]
  );
  const ghostLeafRefs = useMemo(
    () => ghostGroups.flatMap((group) => group.leaves.map((leaf) => leaf.ref)),
    [ghostGroups]
  );
  const ghostCount = ghostLeafRefs.length;

  const claims = useMemo(() => claimedRefs(state.lines), [state.lines]);
  const unknownByLineKey = useMemo(
    () =>
      quoteLines === null
        ? new Map<number, string>()
        : unknownRefs(state.lines, leaves),
    [state.lines, leaves, quoteLines]
  );
  const lineNumberByKey = useMemo(() => {
    const map = new Map<number, number>();
    state.lines.forEach((line, index) => map.set(line.key, index + 1));
    return map;
  }, [state.lines]);
  const hiddenLeafCount = useMemo(() => {
    if (hiddenRefs.size === 0) return 0;
    const leafByRef = new Map(leaves.map((leaf) => [leaf.ref, leaf] as const));
    let count = 0;
    for (const ref of hiddenRefs) {
      const leaf = leafByRef.get(ref);
      if (leaf === undefined) continue;
      if (claims.claimed.has(ref)) continue;
      if (
        leaf.remainingQuantityScaled !== null &&
        leaf.remainingQuantityScaled <= 0
      ) {
        continue;
      }
      count += 1;
    }
    return count;
  }, [hiddenRefs, leaves, claims.claimed]);
  const hasLinkedQuotation =
    state.sourceState === "live" && quoteLines !== null;
  const pickerRefsSignature = state.lines
    .map((line) => `${line.key}:${lineRef(line) ?? ""}`)
    .join("|");
  const pickerOptionsCacheRef = useRef<{
    leaves: SourceLeaf[];
    signature: string;
    map: Map<number, LineMatchOption[]>;
  } | null>(null);
  const pickerOptionsByLineKey = useMemo(() => {
    if (!hasLinkedQuotation || quoteLines === null) {
      pickerOptionsCacheRef.current = null;
      return null;
    }
    const cached = pickerOptionsCacheRef.current;
    if (
      cached !== null &&
      cached.leaves === leaves &&
      cached.signature === pickerRefsSignature
    ) {
      return cached.map;
    }
    const byLine = new Map<number, LineMatchOption[]>();
    for (const line of state.lines) {
      const next = matchPickerOptions(leaves, state.lines, line.key);
      const previous = cached?.map.get(line.key);
      if (
        cached !== null &&
        cached.leaves === leaves &&
        previous !== undefined &&
        previous.length === next.length
      ) {
        // Update the existing option objects in place so rows that are not
        // re-rendered still see current claimed-by line numbers when their
        // picker opens (LineMatch reads the same array reference).
        for (let index = 0; index < next.length; index++) {
          Object.assign(previous[index], next[index]);
        }
        byLine.set(line.key, previous);
      } else {
        byLine.set(line.key, next);
      }
    }
    pickerOptionsCacheRef.current = {
      leaves,
      signature: pickerRefsSignature,
      map: byLine,
    };
    return byLine;
  }, [hasLinkedQuotation, quoteLines, leaves, state.lines, pickerRefsSignature]);

  // rc3 C5: suggestions/ambiguous results per clientKey; auto-matched lines
  // remember they can still be undone back to a manual extra.
  const [matchHints, setMatchHints] = useState<
    Record<string, { suggestion?: MatchCandidate | null; ambiguous?: MatchCandidate[] | null }>
  >({});
  const [autoMatchedKeys, setAutoMatchedKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [autoMatchNotice, setAutoMatchNotice] = useState<{
    count: number;
    snapshots: ReadonlyMap<string, AutoMatchLineSnapshot>;
  } | null>(null);
  const autoMatchHandledRef = useRef(autoMatchToken);
  useEffect(() => {
    if (autoMatchToken === autoMatchHandledRef.current) return;
    autoMatchHandledRef.current = autoMatchToken;
    if (state.sourceState !== "live" || quoteLines === null) return;
    const matchLeaves = sourceLeaves(quoteLines, availability);
    const result = matchLines(state.lines, matchLeaves);
    if (result.suggestions.size > 0 || result.ambiguous.size > 0) {
      setMatchHints((current) => {
        const next = { ...current };
        for (const [clientKey, candidate] of result.suggestions) {
          next[clientKey] = { suggestion: candidate, ambiguous: null };
        }
        for (const [clientKey, candidates] of result.ambiguous) {
          next[clientKey] = { suggestion: null, ambiguous: candidates };
        }
        return next;
      });
    }
    if (result.assignments.size === 0) return;
    const snapshots = new Map<string, AutoMatchLineSnapshot>();
    for (const line of state.lines) {
      if (!result.assignments.has(line.clientKey)) continue;
      snapshots.set(line.clientKey, {
        lineKind: line.lineKind,
        quotationItemNo: line.quotationItemNo,
        quotationSubNo: line.quotationSubNo,
        groupKey: line.groupKey,
        parentDescription: line.parentDescription,
        quotedUnitPriceMinor: line.quotedUnitPriceMinor,
        remainingQuantityScaled: line.remainingQuantityScaled,
      });
    }
    const matchedLines = applyMatches(
      state.lines,
      matchLeaves,
      result.assignments,
      "auto"
    );
    dispatch({ type: "linesReplaced", lines: matchedLines });
    setAutoMatchNotice({ count: result.assignments.size, snapshots });
  }, [autoMatchToken, state.lines, state.sourceState, quoteLines, availability, dispatch]);

  // rc3 C8.1: field errors appear after that field was blurred once or after
  // a Final Save attempt.
  const [blurredFields, setBlurredFields] = useState<Set<string>>(() => new Set());
  const [collapsedAggregateKeys, setCollapsedAggregateKeys] = useState<Set<string>>(
    () => new Set()
  );

  // rc3 C2/D4: the comparison panel beside the editor lists advisory
  // differences for reports; it never gates Final Save and carries no
  // resolve/choose actions. Only a live linked source is compared.
  const quoteComparison = useMemo(() => {
    if (state.sourceState !== "live" || quoteLines === null || quoteSource === null) {
      return null;
    }
    const source: PurchaseOrderSourceDTO = {
      QuotationID: 0,
      RevisionNumber: state.sourceRevision,
      QuoteNumber: state.quoteNumber,
      CustomerID: 0,
      CustomerName: state.customerName,
      Currency: state.currency,
      PaymentTerms: quoteSource.paymentTerms,
      Incoterms: quoteSource.incoterms,
      DiscountPercent: 0,
      Lines: quoteLines,
      PrintedSubtotalMinor: 0,
      PrintedDiscountMinor: 0,
      PrintedPpnMinor: 0,
      PrintedGrandTotalMinor: 0,
    };
    return comparePurchaseOrder(state, source, activeCurrency);
  }, [
    state,
    quoteLines,
    quoteSource,
    activeCurrency,
  ]);

  // rc3 C7: one selection state for display groups and ghost leaves. The
  // order is display items first, then ghost refs in panel order.
  const [selection, setSelection] = useState<SelectionState>(() =>
    clearSelection()
  );
  const [focusAggregateKey, setFocusAggregateKey] = useState<number | null>(null);

  const selectionOrder = useMemo(
    () => [
      ...editorItems.map((item) => `item:${item.key}`),
      ...ghostLeafRefs.map((ref) => `ghost:${ref}`),
    ],
    [editorItems, ghostLeafRefs]
  );
  const ghostSelectionSignature = ghostLeafRefs
    .map((ref) => (selection.selected.has(`ghost:${ref}`) ? "1" : "0"))
    .join("");
  const selectedGhostRefsOrdered = useMemo(
    () =>
      ghostLeafRefs.filter((ref) => selection.selected.has(`ghost:${ref}`)),
    // Only the ghost part of the selection matters here; a line selection
    // gesture must not re-render the ghost panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ghostLeafRefs, ghostSelectionSignature]
  );
  const selectedItemKeySet = useMemo(
    () =>
      new Set(
        editorItems
          .filter((item) => selection.selected.has(`item:${item.key}`))
          .map((item) => item.key)
      ),
    [editorItems, selection.selected]
  );
  const selectedGhostRefSet = useMemo(
    () => new Set(selectedGhostRefsOrdered),
    [selectedGhostRefsOrdered]
  );
  const selectedCount = selectedItemKeySet.size + selectedGhostRefSet.size;
  const selectedMatchedCount = useMemo(() => {
    let matched = 0;
    for (const key of selectedItemKeySet) {
      const group = groupByKey.get(key);
      if (group !== undefined && group.lines.some((line) => lineRef(line) !== null)) {
        matched += 1;
      }
    }
    return matched;
  }, [selectedItemKeySet, groupByKey]);

  useEffect(() => {
    setSelection((current) => pruneSelection(current, selectionOrder));
  }, [selectionOrder]);

  useEffect(() => {
    if (selection.selected.size === 0) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === "TEXTAREA") return;
        if (tag === "INPUT") {
          const type = (target as HTMLInputElement).type;
          if (
            !["checkbox", "radio", "button", "submit", "reset", "file", "range", "color"].includes(
              type
            )
          ) {
            return;
          }
        }
        if (target.isContentEditable) return;
      }
      setSelection(clearSelection());
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selection.selected.size]);

  const aggregateGroupByKey = useMemo(
    () => new Map(state.aggregateGroups.map((group) => [group.key, group] as const)),
    [state.aggregateGroups]
  );

  const aggregateKeyForItem = (item: EditorItem): string => {
    const group = groupByKey.get(item.key);
    const key = group?.lines[0] !== undefined ? aggregateKeyOf(group.lines[0]) : null;
    return key === null ? "" : String(key);
  };

  useEffect(() => {
    if (focusAggregateKey === null) return;
    setFocusAggregateKey(null);
    const input = document.querySelector<HTMLInputElement>(
      `[data-aggregate-title-input="${focusAggregateKey}"]`
    );
    if (input === null) return;
    input.focus();
    input.select();
  }, [focusAggregateKey, state.aggregateGroups.length]);

  const toggleCollapsedAggregate = (key: string) => {
    setCollapsedAggregateKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const defaultAggregateUoM = () =>
    uomOptions.some((option) => option.value === "Lot")
      ? "Lot"
      : uomOptions[0]?.value ?? "";

  const handleItemSelect = (
    itemKey: number,
    _index: number,
    gesture: SelectionGesture
  ) => {
    setSelection((current) =>
      applySelection(current, `item:${itemKey}`, selectionOrder, gesture)
    );
  };

  const handleGhostSelect = (ref: string, gesture: SelectionGesture) => {
    setSelection((current) =>
      applySelection(current, `ghost:${ref}`, selectionOrder, gesture)
    );
  };

  const clearSelected = () => setSelection(clearSelection());

  /**
   * Materializes the selected ghosts, moves every selected display group into
   * one new aggregate at the earliest selected position, then drops any header
   * left childless by the move.
   */
  const groupSelection = () => {
    if (selectedCount === 0) return;
    const leafByRef = new Map(leaves.map((leaf) => [leaf.ref, leaf] as const));
    let startKey = Math.max(
      state.nextKey,
      ...state.lines.map((line) => line.key + 1),
      1
    );
    const fresh: PurchaseOrderLine[] = [];
    for (const ref of selectedGhostRefsOrdered) {
      const leaf = leafByRef.get(ref);
      if (leaf === undefined) continue;
      fresh.push(lineFromLeaf(leaf, activeCurrency, startKey));
      startKey += 1;
    }
    const key = state.nextAggregateKey;
    const lines = groupIntoAggregate(
      state.lines,
      [...selectedItemKeySet],
      fresh,
      key
    );
    dispatch({ type: "linesReplaced", lines });
    dispatch({
      type: "aggregateAdded",
      group: {
        key,
        title: "Combined items",
        orderedQuantity: "1",
        orderedUoM: defaultAggregateUoM(),
        showChildrenToCustomer: false,
      },
      lineKeys: lines
        .filter((line) => aggregateKeyOf(line) === key)
        .map((line) => line.key),
    });
    dispatch({ type: "aggregatePruned" });
    setSelection(clearSelection());
    setFocusAggregateKey(key);
  };

  const deleteSelection = () => {
    if (selectedCount === 0) return;
    let lines = [...state.lines];
    const removedKeys = new Set<number>();
    for (const itemKey of selectedItemKeySet) {
      const group = groupByKey.get(itemKey);
      if (group === undefined) continue;
      if (group.groupKey === "") {
        removedKeys.add(group.lines[0].key);
      } else {
        for (const line of group.lines) removedKeys.add(line.key);
      }
    }
    if (removedKeys.size > 0) {
      lines = lines.filter((line) => !removedKeys.has(line.key));
      dispatch({ type: "linesReplaced", lines });
      dispatch({ type: "aggregatePruned" });
    }
    if (selectedGhostRefSet.size > 0) {
      setHiddenRefs((current) => {
        const next = new Set(current);
        for (const ref of selectedGhostRefSet) next.add(ref);
        return next;
      });
    }
    setSelection(clearSelection());
  };

  const aggregateHeaderFor = (key: string) => {
    const numeric = Number(key);
    const group = aggregateGroupByKey.get(numeric);
    if (group === undefined) return null;
    const index = state.aggregateGroups.findIndex((entry) => entry.key === numeric);
    const total = aggregateTotalMinor(state.lines, numeric, activeCurrency);
    const quantity = parseQuantityScaled(group.orderedQuantity);
    const unitPrice =
      total === null || quantity === null
        ? null
        : aggregateDisplayUnitPriceMinor(total, quantity);
    const collapsed = collapsedAggregateKeys.has(key);
    return (
      <PurchaseOrderAggregateHeader
        group={group}
        index={index}
        childCount={
          editorItems.filter((item) => aggregateKeyForItem(item) === key).length
        }
        totalMinor={total}
        displayUnitPriceMinor={unitPrice}
        currency={activeCurrency}
        uomOptions={uomOptions}
        onChange={(patch) =>
          dispatch({ type: "aggregateChanged", key: numeric, patch })
        }
        onUngroup={() =>
          dispatch({ type: "aggregateUngrouped", key: numeric })
        }
        collapsed={collapsed}
        onToggleCollapsed={() => toggleCollapsedAggregate(key)}
      />
    );
  };

  // #654: the server can return a group whose children were deleted out of
  // band (rule 5 in the plan). The reducer prunes a group the moment its last
  // child is removed in this editor, but a loaded childless group must still
  // be visible and ungroupable, or the save would be blocked by a header the
  // staff member cannot reach. Rendered after the line list, below.
  const orphanAggregateGroups = () =>
    state.aggregateGroups.filter(
      (group) =>
        !editorItems.some(
          (item) => aggregateKeyForItem(item) === String(group.key)
        )
    );

  const addGhostRefs = (refs: string[]) => {
    if (refs.length === 0) return;
    const leafByRef = new Map(leaves.map((leaf) => [leaf.ref, leaf] as const));
    const claimed = new Set(
      state.lines.map((line) => lineRef(line)).filter((ref): ref is string => ref !== null)
    );
    const lines = [...state.lines];
    let nextKey = Math.max(
      state.nextKey,
      ...state.lines.map((line) => line.key + 1),
      1
    );
    const added: string[] = [];
    for (const ref of refs) {
      if (claimed.has(ref) || added.includes(ref)) continue;
      const leaf = leafByRef.get(ref);
      if (leaf === undefined) continue;
      let insertAt = lines.length;
      let aggregateKey: number | null = null;
      if (leaf.groupKey !== "") {
        let lastSibling = -1;
        for (let index = 0; index < lines.length; index++) {
          if (lines[index].groupKey === leaf.groupKey) lastSibling = index;
        }
        if (lastSibling !== -1) {
          insertAt = lastSibling + 1;
          aggregateKey = aggregateKeyOf(lines[lastSibling]);
        }
      }
      lines.splice(
        insertAt,
        0,
        lineFromLeaf(leaf, activeCurrency, nextKey++, aggregateKey)
      );
      claimed.add(ref);
      added.push(ref);
    }
    if (added.length === 0) return;
    setHiddenRefs((current) => {
      if (!added.some((ref) => current.has(ref))) return current;
      const next = new Set(current);
      for (const ref of added) next.delete(ref);
      return next;
    });
    dispatch({ type: "linesReplaced", lines });
  };

  const hideGhostRefs = (refs: string[]) => {
    if (refs.length === 0) return;
    setHiddenRefs((current) => {
      const next = new Set(current);
      for (const ref of refs) next.add(ref);
      return next;
    });
  };

  const varianceTextsFor = (line: PurchaseOrderLine): string[] =>
    purchaseOrderVarianceBadges(
      {
        quantityScaled: parseQuantityScaled(line.quantity) ?? 0,
        unitPriceMinor: parseUnitPriceMinor(activeCurrency, line.unitPrice),
        quotedUnitPriceMinor: line.quotedUnitPriceMinor,
        remainingQuantityScaled: line.remainingQuantityScaled,
      },
      activeCurrency
    ).map((badge) => badge.label);

  const intrinsicLineFieldError = (
    line: PurchaseOrderLine,
    field: EditorLineField
  ): string | null => {
    if (field === "description") {
      return line.description.trim() === "" ? "Enter a description." : null;
    }
    if (field === "quantity") return quantityError(line.quantity);
    if (field === "unitPrice") {
      return unitPriceError(
        parseUnitPriceMinor(activeCurrency, line.unitPrice),
        line.unitPrice
      );
    }
    return null;
  };

  const lineFieldError = (
    line: PurchaseOrderLine,
    field: EditorLineField
  ): string | null => {
    if (!validationAttempted && !blurredFields.has(`${line.key}:${field}`)) {
      return null;
    }
    return intrinsicLineFieldError(line, field);
  };

  const fieldErrorFor = (
    item: EditorItem,
    sub: EditorSubItem | null,
    field: "description" | "quantity" | "unitPrice" | "uom"
  ): string | null => {
    if (sub === null) {
      const group = groupByKey.get(item.key);
      if (group === undefined || group.groupKey !== "") return null;
      const line = group.lines[0];
      return line === undefined ? null : lineFieldError(line, field);
    }
    const line = state.lines.find((entry) => entry.key === sub.id);
    return line === undefined ? null : lineFieldError(line, field);
  };

  const itemToneFor = (item: EditorItem): "error" | "warning" | "matched" | undefined => {
    const group = groupByKey.get(item.key);
    if (group === undefined || group.lines.length === 0) return undefined;
    const rowError = group.lines.some((line) => {
      if (isLegacyLine(line)) return false;
      const ref = lineRef(line);
      if (ref === null) return false;
      if (unknownByLineKey.has(line.key)) return true;
      const duplicates = claims.duplicates.get(ref);
      if (duplicates !== undefined && duplicates.length > 1) return true;
      return (
        lineFieldError(line, "description") !== null ||
        lineFieldError(line, "quantity") !== null ||
        lineFieldError(line, "unitPrice") !== null
      );
    });
    if (rowError) return "error";
    const warning = group.lines.some(
      (line) =>
        isLegacyLine(line) ||
        lineRef(line) === null ||
        varianceTextsFor(line).length > 0
    );
    if (warning) return "warning";
    if (
      group.lines.every(
        (line) =>
          lineRef(line) !== null &&
          !isLegacyLine(line) &&
          varianceTextsFor(line).length === 0
      )
    ) {
      return "matched";
    }
    return undefined;
  };

  const lineMatchStateFor = (line: PurchaseOrderLine): LineMatchState => {
    if (isLegacyLine(line)) return { kind: "legacy" };
    const ref = lineRef(line);
    if (ref === null) return { kind: "extra" };
    const unknown = unknownByLineKey.get(line.key);
    if (unknown !== undefined) return { kind: "unknown", ref: unknown };
    const duplicates = claims.duplicates.get(ref);
    if (duplicates !== undefined && duplicates.length > 1) {
      return {
        kind: "duplicate",
        ref,
        otherLines: duplicates
          .filter((key) => key !== line.key)
          .map((key) => lineNumberByKey.get(key) ?? key),
      };
    }
    return {
      kind: "matched",
      ref,
      origin: line.matchOrigin === "auto" ? "auto" : "manual",
    };
  };

  const rowItemCacheRef = useRef<{
    currency: CurrencyInfo;
    leaves: SourceLeaf[];
    validationAttempted: boolean;
    entries: Map<
      number,
      {
        item: EditorItem;
        parentDescription: string;
        groupKey: string;
        lines: PurchaseOrderLine[];
        blurSig: string;
        hintRefs: unknown[];
        autoFlags: boolean[];
        matchSig: string;
        tone: string;
      }
    >;
  } | null>(null);
  const cachedEditorItems = useMemo(() => {
    const previous = rowItemCacheRef.current;
    const reusableGlobal =
      previous !== null &&
      previous.currency === activeCurrency &&
      previous.leaves === leaves &&
      previous.validationAttempted === validationAttempted;
    const entries = new Map<
      number,
      {
        item: EditorItem;
        parentDescription: string;
        groupKey: string;
        lines: PurchaseOrderLine[];
        blurSig: string;
        hintRefs: unknown[];
        autoFlags: boolean[];
        matchSig: string;
        tone: string;
      }
    >();
    const items = editorItems.map((item, index) => {
      const group = groups[index];
      if (group === undefined) return item;
      const blurSig = group.lines
        .map(
          (line) =>
            `${line.key}:${blurredFields.has(`${line.key}:description`) ? 1 : 0}${
              blurredFields.has(`${line.key}:quantity`) ? 1 : 0
            }${blurredFields.has(`${line.key}:unitPrice`) ? 1 : 0}`
        )
        .join(",");
      const hintRefs = group.lines.map(
        (line) => matchHints[line.clientKey] as unknown
      );
      const autoFlags = group.lines.map((line) =>
        autoMatchedKeys.has(line.clientKey)
      );
      const matchSig = group.lines
        .map((line) => {
          const state = lineMatchStateFor(line);
          switch (state.kind) {
            case "matched":
              return `m:${state.ref}:${state.origin}`;
            case "unknown":
              return `u:${state.ref}`;
            case "duplicate":
              return `d:${state.ref}:${state.otherLines.join(",")}`;
            case "extra":
              return "e";
            case "legacy":
              return "l";
          }
        })
        .join("|");
      const tone = itemToneFor(item) ?? "";
      const before = previous?.entries.get(group.key);
      const canReuse =
        reusableGlobal &&
        before !== undefined &&
        before.parentDescription === group.parentDescription &&
        before.groupKey === group.groupKey &&
        before.lines.length === group.lines.length &&
        before.lines.every(
          (line, lineIndex) => line === group.lines[lineIndex]
        ) &&
        before.blurSig === blurSig &&
        before.matchSig === matchSig &&
        before.tone === tone &&
        before.hintRefs.length === hintRefs.length &&
        before.hintRefs.every(
          (hint, hintIndex) => hint === hintRefs[hintIndex]
        ) &&
        before.autoFlags.length === autoFlags.length &&
        before.autoFlags.every(
          (flag, flagIndex) => flag === autoFlags[flagIndex]
        );
      const chosen =
        canReuse && before !== undefined ? before.item : { ...item };
      entries.set(group.key, {
        item: chosen,
        parentDescription: group.parentDescription,
        groupKey: group.groupKey,
        lines: group.lines,
        blurSig,
        hintRefs,
        autoFlags,
        matchSig,
        tone,
      });
      return chosen;
    });
    rowItemCacheRef.current = {
      currency: activeCurrency,
      leaves,
      validationAttempted,
      entries,
    };
    return items;
  }, [
    editorItems,
    groups,
    activeCurrency,
    leaves,
    validationAttempted,
    blurredFields,
    matchHints,
    autoMatchedKeys,
  ]);

  const clearMatchHint = (clientKey: string) => {
    setMatchHints((current) => {
      if (!(clientKey in current)) return current;
      const next = { ...current };
      delete next[clientKey];
      return next;
    });
  };

  const clearAutoMatchedKey = (clientKey: string) => {
    setAutoMatchedKeys((current) => {
      if (!current.has(clientKey)) return current;
      const next = new Set(current);
      next.delete(clientKey);
      return next;
    });
  };

  const chooseLineMatch = (line: PurchaseOrderLine, ref: string | null) => {
    clearMatchHint(line.clientKey);
    clearAutoMatchedKey(line.clientKey);
    if (ref === null) {
      dispatch({
        type: "linesReplaced",
        lines: state.lines.map((entry) =>
          entry.clientKey === line.clientKey ? clearMatch(entry) : entry
        ),
      });
      return;
    }
    dispatch({
      type: "linesReplaced",
      lines: applyMatches(
        state.lines,
        leaves,
        new Map([[line.clientKey, ref]]),
        "manual"
      ),
    });
  };

  const acceptLineSuggestion = (
    line: PurchaseOrderLine,
    candidate: MatchCandidate
  ) => {
    clearMatchHint(line.clientKey);
    clearAutoMatchedKey(line.clientKey);
    dispatch({
      type: "linesReplaced",
      lines: applyMatches(
        state.lines,
        leaves,
        new Map([[line.clientKey, candidate.ref]]),
        "manual"
      ),
    });
  };

  const dismissLineSuggestion = (line: PurchaseOrderLine) => {
    clearMatchHint(line.clientKey);
    clearAutoMatchedKey(line.clientKey);
    dispatch({
      type: "lineChanged",
      key: line.key,
      patch: { matchOrigin: "manual" },
    });
  };

  const undoAutoLineMatch = (line: PurchaseOrderLine) => {
    clearMatchHint(line.clientKey);
    clearAutoMatchedKey(line.clientKey);
    dispatch({
      type: "linesReplaced",
      lines: state.lines.map((entry) =>
        entry.clientKey === line.clientKey ? clearMatch(entry) : entry
      ),
    });
  };

  const markFieldBlurred = (lineKey: number, field: EditorLineField) => {
    setBlurredFields((current) => {
      const key = `${lineKey}:${field}`;
      if (current.has(key)) return current;
      const next = new Set(current);
      next.add(key);
      return next;
    });
  };

  const runBlurAutoMatch = (line: PurchaseOrderLine) => {
    if (quoteLines === null || leaves.length === 0) return;
    const result = matchLines(state.lines, leaves, {
      onlyClientKeys: new Set([line.clientKey]),
    });
    if (result.assignments.has(line.clientKey)) {
      clearMatchHint(line.clientKey);
      setAutoMatchedKeys((current) => {
        const next = new Set(current);
        next.add(line.clientKey);
        return next;
      });
      dispatch({
        type: "linesReplaced",
        lines: applyMatches(state.lines, leaves, result.assignments, "auto"),
      });
      return;
    }
    const suggestion = result.suggestions.get(line.clientKey);
    if (suggestion !== undefined) {
      setMatchHints((current) => ({
        ...current,
        [line.clientKey]: { suggestion, ambiguous: null },
      }));
      return;
    }
    const ambiguous = result.ambiguous.get(line.clientKey);
    if (ambiguous !== undefined) {
      setMatchHints((current) => ({
        ...current,
        [line.clientKey]: { suggestion: null, ambiguous },
      }));
      return;
    }
    clearMatchHint(line.clientKey);
  };

  const undoAutoMatchNotice = () => {
    if (autoMatchNotice === null) return;
    const { snapshots } = autoMatchNotice;
    const keys = new Set(snapshots.keys());
    const lines = state.lines.map((line) => {
      const snapshot = snapshots.get(line.clientKey);
      if (snapshot === undefined) return line;
      return {
        ...line,
        ...snapshot,
        matchOrigin: "manual" as const,
      };
    });
    setAutoMatchNotice(null);
    setAutoMatchedKeys((current) => {
      if (![...keys].some((key) => current.has(key))) return current;
      const next = new Set(current);
      for (const key of keys) next.delete(key);
      return next;
    });
    setMatchHints((current) => {
      let changed = false;
      const next = { ...current };
      for (const key of keys) {
        if (key in next) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : current;
    });
    dispatch({ type: "linesReplaced", lines });
  };

  const inlineMode = (
    key: string,
    value: string,
    sourceValue: string | undefined
  ): InlineQuoteMode | undefined => {
    if (sourceValue === undefined || sourceValue.trim() === "") return undefined;
    if (inlineUsedFields.has(key)) return "used";
    if (inlineOriginalFields.has(key)) return "original";
    return value.trim() === sourceValue.trim() ? "used" : "available";
  };

  const inlineQuote = (
    key: string,
    value: string,
    sourceValue: string | undefined,
    apply: (next: string) => void
  ): InlineQuoteValue | undefined => {
    const mode = inlineMode(key, value, sourceValue);
    if (mode === undefined || sourceValue === undefined) return undefined;
    return {
      value: sourceValue,
      mode,
      onUse: () => {
        inlineOriginalValues.current[key] = value;
        setInlineUsedFields((current) => new Set(current).add(key));
        setInlineOriginalFields((current) => {
          const next = new Set(current);
          next.delete(key);
          return next;
        });
        apply(sourceValue);
        onCommitField?.(key as HeaderFieldKey, sourceValue);
      },
      onUseMine: () => {
        const original = inlineOriginalValues.current[key] ?? value;
        setInlineUsedFields((current) => {
          const next = new Set(current);
          next.delete(key);
          return next;
        });
        setInlineOriginalFields((current) => new Set(current).add(key));
        apply(original);
        onCommitField?.(key as HeaderFieldKey, original);
      },
    };
  };

  const changeInlineField = (key: string, value: string) => {
    setInlineUsedFields((current) => {
      const next = new Set(current);
      next.delete(key);
      return next;
    });
    setInlineOriginalFields((current) => new Set(current).add(key));
    inlineOriginalValues.current[key] = value;
  };
  const replaceLines = (lines: PurchaseOrderLine[]) =>
    dispatch({ type: "linesReplaced", lines });
  // #654: a removal that goes through `linesReplaced` (the standalone view's
  // remove control and a sub-row removal) must also drop a header left with no
  // children. The page's own remove path dispatches `lineRemoved`, which
  // prunes in the reducer.
  const replaceLinesAndPrune = (lines: PurchaseOrderLine[]) => {
    dispatch({ type: "linesReplaced", lines });
    dispatch({ type: "aggregatePruned" });
  };
  const groupForItem = (key: number) =>
    groups.find((group) => group.key === key);
  const lineForKey = (key: number) =>
    state.lines.find((line) => line.key === key);

  const addLine = () => {
    if (onAddLine !== undefined) onAddLine();
    else dispatch({ type: "lineAdded", uom: uomOptions[0]?.value ?? "" });
  };

  const changeEditorItem = (
    key: number,
    field: keyof EditorItem,
    value: string | string[] | boolean
  ) => {
    const group = groupForItem(key);
    if (group === undefined) return;
    if (group.groupKey === "") {
      replaceLines(patchLine(state.lines, key, field, value, activeCurrency));
      return;
    }
    if (field === "description" && typeof value === "string") {
      replaceLines(
        patchGroupParentDescription(state.lines, group.groupKey, value)
      );
    }
  };

  const removeEditorItem = (key: number) => {
    const group = groupForItem(key);
    if (group === undefined) return;
    if (group.groupKey === "" && onRemoveLine !== undefined) {
      onRemoveLine(group.lines[0].clientKey);
      return;
    }
    replaceLinesAndPrune(removeGroup(state.lines, group.groupKey, key));
  };

  const addBullet = (key: number) => {
    const line = lineForKey(key);
    if (line === undefined) return;
    replaceLines(
      patchLine(
        state.lines,
        key,
        "bullets",
        [...line.descriptionLines, ""],
        activeCurrency
      )
    );
  };
  const removeBullet = (key: number, bulletIndex: number) => {
    const line = lineForKey(key);
    if (line === undefined) return;
    replaceLines(
      patchLine(
        state.lines,
        key,
        "bullets",
        line.descriptionLines.filter((_, index) => index !== bulletIndex),
        activeCurrency
      )
    );
  };
  const changeBullet = (key: number, bulletIndex: number, value: string) => {
    const line = lineForKey(key);
    if (line === undefined) return;
    replaceLines(
      patchLine(
        state.lines,
        key,
        "bullets",
        line.descriptionLines.map((lineText, index) =>
          index === bulletIndex ? value : lineText
        ),
        activeCurrency
      )
    );
  };

  const enableSubItems = (key: number) => {
    const line = lineForKey(key);
    if (line === undefined) return;
    // A line matched to a source item keeps that item's group key, so the
    // split stays tied to the quotation line it came from. A line with no
    // match (or one whose group already exists) gets its own identity.
    const sourceKey =
      line.quotationItemNo !== null ? `q:${line.quotationItemNo}` : "";
    const groupKey =
      sourceKey !== "" && !groups.some((group) => group.groupKey === sourceKey)
        ? sourceKey
        : newGroupKey();
    replaceLines(
      splitPlainLine(
        state.lines,
        key,
        groupKey,
        // A new part of a split line belongs to the same kind as the line it
        // splits; an extra split stays extra and a quotation split stays
        // quotation-backed.
        newEditorLine(
          state.nextKey,
          line.uom || uomOptions[0]?.value || "",
          line.lineKind
        )
      )
    );
  };

  const focusEditorLineField = (
    itemKey: number,
    field: EditorLineField,
    subId?: number
  ) => {
    // A split line's parent title is a PO-only presentation, not a source
    // line; committing it would overwrite the first sub-item's description.
    const group = groupForItem(itemKey);
    if (subId === undefined && group?.groupKey !== "" && field === "description") {
      return;
    }
    const line = subId !== undefined ? lineForKey(subId) : lineForKey(itemKey);
    if (line !== undefined) onFocusLine?.(line.clientKey, field);
  };

  const commitEditorLineField = (
    itemKey: number,
    field: EditorLineField,
    subId?: number
  ) => {
    const group = groupForItem(itemKey);
    if (subId === undefined && group?.groupKey !== "" && field === "description") {
      return;
    }
    const line = subId !== undefined ? lineForKey(subId) : lineForKey(itemKey);
    if (line === undefined) return;
    if (field === "description" || field === "quantity" || field === "unitPrice" || field === "uom") {
      markFieldBlurred(line.key, field);
    }
    onCommitLine?.(line.clientKey, field);
    if (field === "description" || field === "uom") {
      runBlurAutoMatch(line);
    }
  };

  const commitEditorSelect = (
    itemKey: number,
    field: EditorLineField,
    value: string,
    subId?: number
  ) => {
    const line = subId !== undefined ? lineForKey(subId) : lineForKey(itemKey);
    if (line !== undefined) onCommitLine?.(line.clientKey, field, value);
  };

  const addSubRow = (key: number) => {
    const group = groupForItem(key);
    if (group === undefined || group.groupKey === "") return;
    replaceLines(
      addSubLine(
        state.lines,
        group.groupKey,
        newEditorLine(
          state.nextKey,
          group.lines[0]?.uom ?? "",
          group.lines[0]?.lineKind ?? "quotation"
        )
      )
    );
  };

  const removeSubRow = (_key: number, subId: number) => {
    replaceLinesAndPrune(state.lines.filter((line) => line.key !== subId));
  };

  const patchSubRow = (
    _key: number,
    subId: number,
    patch: Partial<EditorSubItem>
  ) => {
    replaceLines(patchSubLine(state.lines, subId, patch, activeCurrency));
  };

  const moveSubRow = (key: number, subId: number, direction: -1 | 1) => {
    const group = groupForItem(key);
    if (group === undefined) return;
    replaceLines(moveSubLine(state.lines, group.groupKey, subId, direction));
  };

  const addSubBullet = (_key: number, subId: number) => {
    const line = lineForKey(subId);
    if (line === undefined) return;
    replaceLines(
      patchSubLine(
        state.lines,
        subId,
        {
          bullets: [...line.descriptionLines, ""],
        },
        activeCurrency
      )
    );
  };
  const removeSubBullet = (
    _key: number,
    subId: number,
    bulletIndex: number
  ) => {
    const line = lineForKey(subId);
    if (line === undefined) return;
    replaceLines(
      patchSubLine(
        state.lines,
        subId,
        {
          bullets: line.descriptionLines.filter((_, index) => index !== bulletIndex),
        },
        activeCurrency
      )
    );
  };
  const changeSubBullet = (
    _key: number,
    subId: number,
    bulletIndex: number,
    value: string
  ) => {
    const line = lineForKey(subId);
    if (line === undefined) return;
    replaceLines(
      patchSubLine(
        state.lines,
        subId,
        {
          bullets: line.descriptionLines.map((lineText, index) =>
            index === bulletIndex ? value : lineText
          ),
        },
        activeCurrency
      )
    );
  };

  const renderLineMatch = (line: PurchaseOrderLine, label: string) => {
    const hint = matchHints[line.clientKey];
    const options =
      pickerOptionsByLineKey === null
        ? undefined
        : pickerOptionsByLineKey.get(line.key);
    const legacyDiscountPercent = line.discountEnabled
      ? Number.isFinite(Number(line.discountPercent))
        ? Number(line.discountPercent)
        : 0
      : null;
    const hasMatchOption = options !== undefined;
    return (
      <PurchaseOrderLineMatch
        lineLabel={label}
        state={lineMatchStateFor(line)}
        options={options}
        variance={varianceTextsFor(line)}
        suggestion={hint?.suggestion ?? null}
        ambiguous={hint?.ambiguous ?? null}
        justAutoMatched={autoMatchedKeys.has(line.clientKey)}
        legacyDiscountPercent={legacyDiscountPercent}
        onChoose={
          hasMatchOption ? (ref) => chooseLineMatch(line, ref) : undefined
        }
        onAcceptSuggestion={
          hint?.suggestion
            ? () => acceptLineSuggestion(line, hint.suggestion as MatchCandidate)
            : undefined
        }
        onDismissSuggestion={
          hint?.suggestion || hint?.ambiguous
            ? () => dismissLineSuggestion(line)
            : undefined
        }
        onUndoAutoMatch={
          autoMatchedKeys.has(line.clientKey)
            ? () => undoAutoLineMatch(line)
            : undefined
        }
      />
    );
  };

  const renderItemMeta = (item: EditorItem, index: number) => {
    const group = groupForItem(item.key);
    if (group === undefined) return null;
    if (group.groupKey === "") {
      return renderLineMatch(group.lines[0], `Line ${index + 1}`);
    }
    const first = group.lines[0];
    return (
      <span className="text-caption text-ink-500">
        {first?.quotationItemNo != null
          ? `Quotation item ${first.quotationItemNo}`
          : "Split line"}{" "}
        · {group.lines.length} sub-item
        {group.lines.length === 1 ? "" : "s"}
      </span>
    );
  };

  const renderSubItemMeta = (
    _item: EditorItem,
    sub: EditorSubItem,
    index: number,
    subIndex: number
  ) => {
    const line = lineForKey(sub.id);
    if (line === undefined) return null;
    return renderLineMatch(line, `Sub-item ${subIndex + 1} of line ${index + 1}`);
  };

  // #718 performance: ItemEditor memoizes each row. Route every callback
  // through one stable object so a selection gesture only re-renders the
  // rows whose selection changed, not all 200 rows.
  const editorActionsRef = useRef<EditorStableActions | null>(null);
  editorActionsRef.current = {
    aggregateKeyOf: aggregateKeyForItem,
    renderAggregateHeader: (key) => aggregateHeaderFor(key),
    renderItemMeta: (item, index) => renderItemMeta(item, index),
    renderSubItemMeta: (item, sub, index, subIndex) =>
      renderSubItemMeta(item, sub, index, subIndex),
    onItemSelect: handleItemSelect,
    itemTone: itemToneFor,
    fieldError: fieldErrorFor,
    onToggleAggregate: toggleCollapsedAggregate,
    onLineFieldFocus: focusEditorLineField,
    onLineFieldBlur: commitEditorLineField,
    onLineSelectCommit: commitEditorSelect,
    onAddItem: addLine,
    onRemoveItem: removeEditorItem,
    onChange: changeEditorItem,
    onAddBullet: addBullet,
    onRemoveBullet: removeBullet,
    onBulletChange: changeBullet,
    onEnableSubItems: enableSubItems,
    onAddSubRow: addSubRow,
    onRemoveSubRow: removeSubRow,
    onPatchSubRow: patchSubRow,
    onMoveSubRow: moveSubRow,
    onAddSubBullet: addSubBullet,
    onRemoveSubBullet: removeSubBullet,
    onSubBulletChange: changeSubBullet,
  };
  const stableEditorActions = useMemo<EditorStableActions>(() => {
    const current = () => editorActionsRef.current as EditorStableActions;
    return {
      aggregateKeyOf: (item) => current().aggregateKeyOf(item),
      renderAggregateHeader: (key) => current().renderAggregateHeader(key),
      renderItemMeta: (item, index) => current().renderItemMeta(item, index),
      renderSubItemMeta: (item, sub, index, subIndex) =>
        current().renderSubItemMeta(item, sub, index, subIndex),
      onItemSelect: (itemKey, index, gesture) =>
        current().onItemSelect(itemKey, index, gesture),
      itemTone: (item) => current().itemTone(item),
      fieldError: (item, sub, field) => current().fieldError(item, sub, field),
      onToggleAggregate: (key) => current().onToggleAggregate(key),
      onLineFieldFocus: (itemKey, field, subId) =>
        current().onLineFieldFocus(itemKey, field, subId),
      onLineFieldBlur: (itemKey, field, subId) =>
        current().onLineFieldBlur(itemKey, field, subId),
      onLineSelectCommit: (itemKey, field, value, subId) =>
        current().onLineSelectCommit(itemKey, field, value, subId),
      onAddItem: () => current().onAddItem(),
      onRemoveItem: (key) => current().onRemoveItem(key),
      onChange: (key, field, value) => current().onChange(key, field, value),
      onAddBullet: (key) => current().onAddBullet(key),
      onRemoveBullet: (key, bulletIndex) =>
        current().onRemoveBullet(key, bulletIndex),
      onBulletChange: (key, bulletIndex, value) =>
        current().onBulletChange(key, bulletIndex, value),
      onEnableSubItems: (key) => current().onEnableSubItems(key),
      onAddSubRow: (key) => current().onAddSubRow(key),
      onRemoveSubRow: (key, subId) => current().onRemoveSubRow(key, subId),
      onPatchSubRow: (key, subId, patch) =>
        current().onPatchSubRow(key, subId, patch),
      onMoveSubRow: (key, subId, direction) =>
        current().onMoveSubRow(key, subId, direction),
      onAddSubBullet: (key, subId) => current().onAddSubBullet(key, subId),
      onRemoveSubBullet: (key, subId, bulletIndex) =>
        current().onRemoveSubBullet(key, subId, bulletIndex),
      onSubBulletChange: (key, subId, bulletIndex, value) =>
        current().onSubBulletChange(key, subId, bulletIndex, value),
    };
  }, []);

  const ghostActionsRef = useRef<{
    onSelect: (ref: string, gesture: SelectionGesture) => void;
    onAdd: (refs: string[]) => void;
    onHide: (refs: string[]) => void;
    onShowHidden: () => void;
  } | null>(null);
  ghostActionsRef.current = {
    onSelect: handleGhostSelect,
    onAdd: addGhostRefs,
    onHide: hideGhostRefs,
    onShowHidden: () => setHiddenRefs(new Set()),
  };
  const stableGhostActions = useMemo(
    () => ({
      onSelect: (ref: string, gesture: SelectionGesture) =>
        (ghostActionsRef.current as NonNullable<typeof ghostActionsRef.current>).onSelect(
          ref,
          gesture
        ),
      onAdd: (refs: string[]) =>
        (ghostActionsRef.current as NonNullable<typeof ghostActionsRef.current>).onAdd(
          refs
        ),
      onHide: (refs: string[]) =>
        (ghostActionsRef.current as NonNullable<typeof ghostActionsRef.current>).onHide(
          refs
        ),
      onShowHidden: () =>
        (
          ghostActionsRef.current as NonNullable<
            typeof ghostActionsRef.current
          >
        ).onShowHidden(),
    }),
    []
  );
  const ghostPanel = useMemo(
    () => (
      <PurchaseOrderGhostPanel
        groups={ghostGroups}
        currency={activeCurrency}
        selectedRefs={selectedGhostRefSet}
        onSelect={stableGhostActions.onSelect}
        onAdd={stableGhostActions.onAdd}
        onHide={stableGhostActions.onHide}
        tutorial={tutorial}
        hiddenCount={hiddenLeafCount}
        onShowHidden={stableGhostActions.onShowHidden}
      />
    ),
    [
      ghostGroups,
      activeCurrency,
      selectedGhostRefSet,
      stableGhostActions,
      tutorial,
      hiddenLeafCount,
    ]
  );

  const neverLinked = state.sourceState === "never";
  const sourceLess = state.sourceState !== "live";
  const transient = state.orderId === 0;
  const basisLabel =
    state.taxType !== ""
      ? `${state.taxType}${state.serviceCategory !== "" ? ` / ${state.serviceCategory}` : ""}`
      : state.taxCategory;
  // Keep the static form chrome out of selection-driven renders: selection
  // lives in this view, and React skips a memoized element whose identity is
  // unchanged even while the line grid updates on each selection gesture.
  const chromeSections = useMemo(
    () => (
      <>
          <section className="relative overflow-hidden rounded-[14px] bg-accent-800 px-5 py-5 text-white shadow-card sm:px-6 sm:py-6">
            <div className="pointer-events-none absolute -bottom-8 right-4 select-none text-[122px] font-bold leading-none tracking-[-0.08em] text-white/5">
              PO
            </div>
            <div className="relative z-10 flex items-center justify-between gap-3">
              <span className="text-micro uppercase tracking-[0.18em] text-accent-200">
                Purchase order
              </span>
              <span className="rounded-md border border-white/25 bg-white/10 px-2 py-0.5 text-micro uppercase tracking-wide">
                {correcting ? "Correction" : "Draft"}
              </span>
            </div>
            <div className="relative z-10 mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
              <div className="min-w-0">
                <h1 className="tnum text-[30px] font-semibold leading-none tracking-[-0.035em] sm:text-[34px]">
                  {state.header.poNumber.trim() !== ""
                    ? state.header.poNumber
                    : "New purchase order"}
                </h1>
                <p className="mt-2 truncate text-small text-accent-100">
                  {neverLinked ? "No customer yet" : state.customerName}
                  {state.header.billingAddress !== "" ? ` · ${state.header.billingAddress}` : ""}
                </p>
              </div>
              <div className="shrink-0 text-micro uppercase tracking-[0.1em] text-accent-300 sm:text-right">
                <span>Source quotation</span>
                <strong className="mt-1 block text-small normal-case tracking-normal text-white">
                  {neverLinked
                    ? "Not linked"
                    : `${state.quoteNumber} · rev ${String(state.sourceRevision).padStart(2, "0")}`}
                </strong>
              </div>
            </div>
            <div className="relative z-10 mt-5 flex flex-wrap gap-x-7 gap-y-3 border-t border-white/15 pt-3 text-small text-accent-100">
              <span>
                <span className="block text-[9px] uppercase tracking-[0.14em] text-accent-300">Issued</span>
                {displayPurchaseOrderDate(state.header.poDate)}
              </span>
              <span>
                <span className="block text-[9px] uppercase tracking-[0.14em] text-accent-300">Delivery</span>
                {displayPurchaseOrderDate(state.header.requestedDeliveryDate)}
              </span>
              <span>
                <span className="block text-[9px] uppercase tracking-[0.14em] text-accent-300">Terms</span>
                {state.header.incoterms || "-"} · {state.currency.toUpperCase()}
              </span>
              <span>
                <span className="block text-[9px] uppercase tracking-[0.14em] text-accent-300">Tax</span>
                {basisLabel || "-"}
              </span>
            </div>
            <p className="relative z-10 mt-3 text-caption text-accent-200">
              {correcting
                ? `Editing version ${state.version}. The previous values are kept in the correction history.`
                : transient
                  ? "Not saved yet. Save draft stores it so you can continue later."
                  : `Loaded at version ${state.version}.`}
              {sourceLess ? " · Source missing" : ""}
            </p>
          </section>
    
          {/* rc3 C2: the one clear header link row. Unlinked drafts show "Quotation
              · Not linked" with the Link quotation control; a live draft shows
              the quotation number, revision and customer with a draft-only Change
              action. A correction has its own repair path and no re-link here. */}
          <section
            data-tutorial="po-link"
            aria-label="Quotation link"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rule bg-white px-4 py-3 shadow-card"
          >
            {state.sourceState === "live" ? (
              <>
                <p className="text-small text-ink-700">
                  <span className="font-semibold text-ink-950">Quotation</span>{" "}
                  <span className="tnum font-medium text-ink-900">{state.quoteNumber}</span>{" "}
                  · Revision <span className="tnum">{state.sourceRevision}</span> ·{" "}
                  {state.customerName}
                </p>
                {!correcting && onLinkQuotation !== undefined ? (
                  <Button
                    size="sm"
                    aria-label="Change"
                    data-tutorial="po-link-button"
                    onClick={onLinkQuotation}
                  >
                    Change
                  </Button>
                ) : null}
              </>
            ) : (
              <>
                <p className="text-small text-ink-700">
                  <span className="font-semibold text-ink-950">Quotation</span> · Not linked
                  {state.sourceState === "former" ? (
                    <span className="text-caption text-ink-500">
                      {" "}
                      · The previous source was removed.
                    </span>
                  ) : null}
                </p>
                {!correcting ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="border-accent-300 text-accent-800 hover:border-accent-500 hover:bg-accent-50"
                    aria-label="Link quotation"
                    data-tutorial="po-link-button"
                    onClick={onLinkQuotation}
                    disabled={onLinkQuotation === undefined}
                  >
                    Link quotation
                  </Button>
                ) : null}
              </>
            )}
          </section>
    
          {quoteComparison !== null ? (
            <Card className="p-4" aria-label="Comparison with the quotation">
              <SectionHeading
                title="Differences from the quotation (for reports — nothing to resolve)"
                hint="Advisory evidence for reports"
              />
              {quoteComparison.differences.length === 0 &&
              quoteComparison.missing.length === 0 &&
              quoteComparison.extraLineNumbers.length === 0 ? (
                <p className="mt-2 text-small text-ink-500">
                  Every compared value matches the quotation revision.
                </p>
              ) : (
                <ul className="mt-2 grid gap-2 text-small">
                  {quoteComparison.differences.map((difference) => (
                    <li
                      key={`difference:${difference.key}`}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-rule bg-paper-subtle/60 px-3 py-2"
                    >
                      <Badge tone="neutral">Difference</Badge>
                      <span className="font-medium text-ink-900">
                        {difference.label}
                      </span>
                      <span className="text-ink-600">
                        PO <span className="tnum">{difference.poValue || "(empty)"}</span>{" "}
                        · Quotation{" "}
                        <span className="tnum">{difference.sourceValue || "(empty)"}</span>
                      </span>
                    </li>
                  ))}
                  {quoteComparison.missing.map((line) => (
                    <li
                      key={`missing:${line.LineLabel}`}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-rule bg-paper-subtle/60 px-3 py-2"
                    >
                      <Badge tone="internal">Missing</Badge>
                      <span className="font-medium text-ink-900">
                        Quotation line {line.LineLabel}
                      </span>
                      <span className="text-ink-600">{line.Description}</span>
                    </li>
                  ))}
                  {quoteComparison.extraLineNumbers.map((lineNumber) => {
                    const line = state.lines[lineNumber - 1];
                    return (
                      <li
                        key={`extra:${lineNumber}`}
                        className="flex flex-wrap items-center gap-2 rounded-lg border border-rule bg-paper-subtle/60 px-3 py-2"
                      >
                        <Badge tone="internal">Extra</Badge>
                        <span className="font-medium text-ink-900">
                          Line {lineNumber}
                        </span>
                        <span className="text-ink-600">
                          {line?.description || "(no description)"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-3 text-caption text-ink-500">
                These differences are recorded for reports; nothing here needs a
                decision before Final Save.
              </p>
            </Card>
          ) : null}
    
          {/* #580: the PO-owned details sit directly under the hero, which reads
              the same state and updates as they change. The customer, quotation
              identity, currency and tax basis are source snapshots, not controls
              here. */}
          <Card className="p-4" data-tutorial="po-header">
            <SectionHeading
              title="Purchase order details"
              hint="Editable on this purchase order"
            />
            {state.sourceState === "live" ? (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-rule bg-paper-subtle/60 px-3 py-2 text-[10px] text-ink-600">
                <span className="font-semibold uppercase tracking-[0.1em] text-ink-500">
                  Legend
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-3 rounded-sm border border-rule bg-white" />
                  Your value
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-3 rounded-sm border border-blue-500 bg-blue-50" />
                  Quotation value available
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-3 rounded-sm border border-success-400 bg-success-50" />
                  Using quotation value
                </span>
              </div>
            ) : null}
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <span className="text-small font-medium text-ink-700">
                  Business category
                </span>
                <Select
                  ariaLabel="Business category"
                  value={state.header.businessCategory}
                  options={PURCHASE_ORDER_BUSINESS_CATEGORY_OPTIONS}
                  invalid={headerErrors.businessCategory !== undefined}
                  errorMessage={headerErrors.businessCategory}
                  onChange={(value) =>
                    dispatch({
                      type: "headerChanged",
                      patch: {
                        businessCategory: value as PurchaseOrderBusinessCategory,
                      },
                    })
                  }
                />
                <p
                  className={
                    state.header.businessCategory === "" &&
                    headerErrors.businessCategory === undefined
                      ? "text-caption font-medium text-danger-700"
                      : "text-caption text-ink-500"
                  }
                >
                  {state.header.businessCategory === ""
                    ? "Required before Final Save or a correction."
                    : "Used in purchase order reports."}
                </p>
              </div>
              <Field
                label="Customer PO number"
                value={state.header.poNumber}
                placeholder="Required before Final Save"
                invalid={headerErrors.poNumber !== undefined}
                errorMessage={headerErrors.poNumber}
                onChange={(value) =>
                  dispatch({ type: "headerChanged", patch: { poNumber: value } })
                }
              />
              <Field
                label="PO date"
                type="date"
                value={state.header.poDate}
                invalid={headerErrors.poDate !== undefined}
                errorMessage={headerErrors.poDate}
                onChange={(value) =>
                  dispatch({ type: "headerChanged", patch: { poDate: value } })
                }
              />
              <Field
                label="Received date"
                type="date"
                value={state.header.receivedDate}
                invalid={headerErrors.receivedDate !== undefined}
                errorMessage={headerErrors.receivedDate}
                onChange={(value) =>
                  dispatch({ type: "headerChanged", patch: { receivedDate: value } })
                }
              />
              <Field
                label="Requested delivery date"
                type="date"
                value={state.header.requestedDeliveryDate}
                invalid={headerErrors.requestedDeliveryDate !== undefined}
                errorMessage={headerErrors.requestedDeliveryDate}
                onChange={(value) =>
                  dispatch({
                    type: "headerChanged",
                    patch: { requestedDeliveryDate: value },
                  })
                }
              />
              <div className="grid gap-1.5">
                <InlineQuoteField
                  dataTutorial="po-payment-terms"
                  label="Payment terms"
                  value={state.header.paymentTerms}
                  placeholder="e.g. 50% advance, balance 30 days after delivery"
                  forcedOpen={quoteBarForcedOpen}
                  quoteBarTutorialAnchor="po-quote-bar"
                  offerBothChoices={quoteBarForcedOpen}
                  onQuoteResolved={resolveQuoteBar}
                  quote={inlineQuote(
                    "header:paymentTerms",
                    state.header.paymentTerms,
                    quoteSource?.paymentTerms,
                    (next) =>
                      dispatch({ type: "headerChanged", patch: { paymentTerms: next } })
                  )}
                  onChange={(value) => {
                    changeInlineField("header:paymentTerms", value);
                    dispatch({ type: "headerChanged", patch: { paymentTerms: value } });
                  }}
                  onFocus={() => onFocusField?.("header:paymentTerms")}
                  onBlur={() => onCommitField?.("header:paymentTerms")}
                />
                {headerErrors.paymentTerms !== undefined ? (
                  <p className="text-caption font-medium text-danger-600">
                    {headerErrors.paymentTerms}
                  </p>
                ) : null}
              </div>
              <InlineQuoteSelect
                label="Incoterms"
                value={state.header.incoterms}
                options={incotermOptions}
                quote={inlineQuote(
                  "header:incoterms",
                  state.header.incoterms,
                  quoteSource?.incoterms,
                  (next) =>
                    dispatch({ type: "headerChanged", patch: { incoterms: next } })
                )}
                onChange={(value) => {
                  changeInlineField("header:incoterms", value);
                  dispatch({ type: "headerChanged", patch: { incoterms: value } });
                }}
                onFocus={() => onFocusField?.("header:incoterms")}
                onBlur={() => onCommitField?.("header:incoterms")}
              />
            </div>
            {correcting ? null : (
              <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-rule bg-white p-3 transition hover:border-rule-strong focus-within:ring-2 focus-within:ring-accent-500/30">
                <input
                  type="checkbox"
                  aria-label="Generate a confirmation number when this purchase order is saved"
                  className="peer sr-only"
                  checked={state.header.confirmationRequested}
                  onChange={(event) =>
                    dispatch({
                      type: "headerChanged",
                      patch: { confirmationRequested: event.target.checked },
                    })
                  }
                />
                <span
                  aria-hidden="true"
                  className="relative mt-0.5 h-5 w-9 shrink-0 rounded-full bg-paper-muted transition after:absolute after:left-0.5 after:top-0.5 after:size-4 after:rounded-full after:bg-white after:shadow-sm after:transition after:content-[''] peer-checked:bg-accent-800 peer-checked:after:translate-x-4 peer-focus-visible:ring-2 peer-focus-visible:ring-accent-500/40"
                />
                <span className="grid gap-0.5">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-small font-medium text-ink-900">
                      Generate a confirmation number
                    </span>
                    <span className="rounded-full border border-internal-200 bg-internal-50 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-internal-700">
                      Optional
                    </span>
                  </span>
                  <span className="text-caption text-ink-500">
                    Issued at Final Save and cannot be edited afterwards. Saving a
                    draft does not use a number.
                  </span>
                </span>
              </label>
            )}
            <p className="mt-4 text-caption text-ink-500">
              {state.sourceState === "never"
                ? "Customer, quotation link and printed totals are filled when a quotation is linked. Currency and tax basis below are editable until then."
                : state.sourceState === "former"
                  ? "The former quotation remains the reference for the printed totals and lines. Currency and tax basis below are editable until a new link."
                  : "The customer, quotation number and revision, currency and tax basis are snapshots of the issued quotation revision and cannot be edited here."}
            </p>
          </Card>
    
          {!correcting && state.sourceState === "live" ? (
            <Card className="p-4" data-tutorial="po-source-basis">
              <SectionHeading
                title="Source basis"
                hint={`From quotation ${state.quoteNumber} · revision ${state.sourceRevision}`}
              />
              <div className="mt-3 grid gap-4 sm:grid-cols-3">
                <LockedField
                  label="Currency"
                  value={`${activeCurrency.code} (${activeCurrency.symbol})`}
                />
                <LockedField
                  label="Tax zone"
                  value={
                    TAX_ZONE_OPTIONS.find((option) => option.value === state.taxZone)
                      ?.label ?? state.taxZone
                  }
                />
                <LockedField
                  label="Tax type"
                  value={
                    TAX_TYPE_OPTIONS.find((option) => option.value === state.taxType)
                      ?.label ?? state.taxType
                  }
                />
              </div>
              <p className="mt-3 text-caption text-ink-500">
                Currency and tax basis come from the linked quotation and are part of
                its snapshot. They cannot be changed without a correction.
              </p>
            </Card>
          ) : null}
    
          {state.error !== null ? (
            <StatusBanner tone="danger">{state.error}</StatusBanner>
          ) : null}
    
          {correcting ? (
            <Card className="p-4">
              <SectionHeading
                title="Correction"
                hint="A reason is required and kept with the replaced values"
              />
              <label className="mt-2 grid gap-1.5">
                <span className="text-small font-medium text-ink-700">
                  Reason for this correction
                </span>
                <textarea
                  aria-label="Correction reason"
                  className={`${fieldClass} min-h-20 resize-y`}
                  placeholder="What changed and why, for the people who will read this record later"
                  value={correctionReason}
                  onChange={(event) => onCorrectionReasonChange?.(event.target.value)}
                />
              </label>
              <div className="mt-3 grid gap-1 text-caption text-ink-500">
                <p>
                  <span className="font-medium text-ink-700">Customer PO number:</span>{" "}
                  <span className="tnum">{state.header.poNumber || "-"}</span>
                </p>
                <p>
                  <span className="font-medium text-ink-700">Confirmation number:</span>{" "}
                  <span className="tnum">{confirmationNumber || "Not assigned"}</span>
                </p>
                <p>
                  The customer, quotation link, currency, tax basis, UUID and
                  confirmation number are protected. They cannot be changed here;
                  repairing a quotation link is its own permission (#475).
                </p>
              </div>
            </Card>
          ) : null}
    
          {/* A never- or formerly-linked draft is still before a link, so the
              source basis stays editable until one commits. */}
          {sourceLess && !correcting ? (
            <Card className="p-4">
              <SectionHeading
                title="Source basis"
                hint={
                  state.sourceState === "former"
                    ? "Editable until a new quotation is linked; the former source remains the reference and the server computes PPN"
                    : "Editable until a quotation is linked; the server computes PPN"
                }
              />
              <div className="mt-3 grid gap-4 sm:grid-cols-3">
                <div className="grid gap-1.5">
                  <span className="text-small font-medium text-ink-700">Currency</span>
                  <Select
                    ariaLabel="Currency"
                    value={state.currency}
                    options={currencyOptions.map((option) => ({
                      value: option.code,
                      label: `${option.code} (${option.symbol})`,
                    }))}
                    onChange={(value) => {
                      const next = currencyOptions.find(
                        (option) => option.code === value
                      );
                      if (next === undefined || next.code === state.currency) return;
                      dispatch({
                        type: "currencyChanged",
                        code: next.code,
                        from: activeCurrency,
                        to: next,
                      });
                    }}
                  />
                </div>
                <div className="grid gap-1.5">
                  <span className="text-small font-medium text-ink-700">Tax zone</span>
                  <Select
                    ariaLabel="Tax zone"
                    value={state.taxZone}
                    options={TAX_ZONE_OPTIONS.map((option) => ({
                      value: option.value,
                      label: option.label,
                    }))}
                    onChange={(value) =>
                      dispatch({
                        type: "sourceBasisChanged",
                        patch: { taxZone: String(value) },
                      })
                    }
                  />
                </div>
                <div className="grid gap-1.5">
                  <span className="text-small font-medium text-ink-700">Tax type</span>
                  <Select
                    ariaLabel="Tax type"
                    value={state.taxType}
                    options={TAX_TYPE_OPTIONS.map((option) => ({
                      value: option.value,
                      label: option.label,
                    }))}
                    onChange={(value) =>
                      dispatch({
                        type: "sourceBasisChanged",
                        patch: { taxType: String(value) },
                      })
                    }
                  />
                </div>
                {state.taxType === "Services" ? (
                  <div className="grid gap-1.5">
                    <span className="text-small font-medium text-ink-700">
                      Service category
                    </span>
                    <Select
                      ariaLabel="Service category"
                      value={state.serviceCategory || "NonConstruction"}
                      options={SERVICE_CATEGORY_OPTIONS.map((option) => ({
                        value: option.value,
                        label: option.label,
                      }))}
                      onChange={(value) =>
                        dispatch({
                          type: "sourceBasisChanged",
                          patch: { serviceCategory: String(value) },
                        })
                      }
                    />
                  </div>
                ) : null}
              </div>
              <p className="mt-3 text-caption text-ink-500">
                Currency and tax basis are PO-owned until a quotation is linked.
                Choosing a different currency never converts an amount; amounts are
                entered in the selected currency. PPN is derived by the server from
                this basis; linking a quotation keeps it while the quotation values
                appear inline for comparison.
              </p>
            </Card>
          ) : null}
    
          <Card className="p-4">
            <SectionHeading
              title="Addresses and contacts"
              hint="Commercial contact details for this order"
            />
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <TextAreaField
                label="Billing address"
                value={state.header.billingAddress}
                onChange={(value) =>
                  dispatch({ type: "headerChanged", patch: { billingAddress: value } })
                }
              />
              <TextAreaField
                label="Delivery address"
                value={state.header.deliveryAddress}
                onChange={(value) =>
                  dispatch({ type: "headerChanged", patch: { deliveryAddress: value } })
                }
              />
            </div>
            <div className="mt-4 grid gap-4 border-t border-rule pt-4 sm:grid-cols-3">
              <Field
                label="Ship-to code"
                value={state.header.shipToCode}
                onChange={(value) =>
                  dispatch({ type: "headerChanged", patch: { shipToCode: value } })
                }
              />
              <Field
                label="Contact email"
                type="email"
                value={state.header.contactEmail}
                onChange={(value) =>
                  dispatch({ type: "headerChanged", patch: { contactEmail: value } })
                }
              />
              <Field
                label="Contact phone"
                value={state.header.contactPhone}
                onChange={(value) =>
                  dispatch({ type: "headerChanged", patch: { contactPhone: value } })
                }
              />
            </div>
          </Card>
      </>
    ),
    [
      state,
      dispatch,
      activeCurrency,
      currencyOptions,
      incotermOptions,
      quoteSource,
      quoteComparison,
      headerErrors,
      correcting,
      confirmationNumber,
      correctionReason,
      onCorrectionReasonChange,
      onCommitField,
      onFocusField,
      onLinkQuotation,
      quoteBarForcedOpen,
      tutorial,
      tutorialReveal,
      inlineUsedFields,
      inlineOriginalFields,
    ]
  );
  const tailSections = useMemo(
    () => (
      <>
            {totalsInRail ? null : (
              <>
                {calculation.error !== null ? (
                  <StatusBanner tone="danger">{calculation.error}</StatusBanner>
                ) : null}
                <PurchaseOrderTotals
                  totals={calculation.totals}
                  currency={activeCurrency}
                  ppnBps={state.ppnBps}
                  printedTotals={state.printedTotals}
                  sourceRevision={state.sourceRevision}
                  printedTotalsKnown={state.printedTotalsKnown}
                />
                {state.error !== null ? (
                  <StatusBanner tone="danger">{state.error}</StatusBanner>
                ) : null}
              </>
            )}
      
            {actionsInShell ? null : (
            <>
            <FinalSaveBlockerSummary blockers={finalSaveBlockers} />
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-4">
              <span className="text-caption text-ink-500">
                {dirty ? "Unsaved changes" : "All changes saved"} ·{" "}
                {correcting
                  ? "Saving keeps the replaced values and reason in the correction history."
                  : sourceLess
                    ? "Link a quotation before Final Save; this draft stays editable and keeps its values."
                    : "Final Save confirms the values shown here; the quotation values are already inline."}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {actionsInShell ? null : (
                  <>
                    <Button aria-label={correcting ? "Cancel correction" : "Cancel draft"} onClick={onCancel}>
                      Cancel
                    </Button>
                    <Button
                      aria-label={correcting ? "Save correction" : "Save draft"}
                      disabled={state.saving || finalSaving}
                      onClick={onSave}
                    >
                      {state.saving
                        ? "Saving…"
                        : correcting
                          ? "Save correction"
                          : "Save draft"}
                    </Button>
                    {correcting ? null : (
                      <Button
                        variant="primary"
                        aria-label="Final Save"
                        aria-disabled={gateUnresolvedCount > 0 ? true : undefined}
                        disabled={state.saving || finalSaving}
                        title={
                          gateUnresolvedCount > 0
                            ? gateBlockedMessage ?? undefined
                            : sourceLess
                              ? "Link a quotation before Final Save."
                              : undefined
                        }
                        onClick={() => {
                          if (gateUnresolvedCount > 0) onBlockedActivate?.();
                          else onFinalSave();
                        }}
                      >
                        {finalSaving ? "Preparing…" : "Final Save"}
                      </Button>
                    )}
                  </>
                )}
              </div>
            </div>
            </>
            )}
      </>
    ),
    [
      totalsInRail,
      calculation,
      activeCurrency,
      state,
      actionsInShell,
      finalSaveBlockers,
      dirty,
      correcting,
      sourceLess,
      finalSaving,
      gateUnresolvedCount,
      gateBlockedMessage,
      onCancel,
      onSave,
      onBlockedActivate,
      onFinalSave,
    ]
  );
  const lineSectionHeader = useMemo(
    () => (
              <SectionHeading
                title="Line items"
                hint={`${groups.length} ${groups.length === 1 ? "line" : "lines"}${
                  subItemCount > 0
                    ? ` · ${subItemCount} sub-item${subItemCount === 1 ? "" : "s"}`
                    : ""
                }${
                  ghostCount > 0
                    ? ` · ${ghostCount} quotation item${ghostCount === 1 ? "" : "s"} available`
                    : ""
                }`}
                action={
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      aria-label="Add extra line"
                      data-tutorial="po-add-line"
                      onClick={stableEditorActions.onAddItem}
                    >
                      Add extra line
                    </Button>
                  </div>
                }
              />
    ),
    [groups.length, subItemCount, ghostCount, stableEditorActions]
  );
  return (
    <div className="animate-step-in flex flex-col gap-6">
      {chromeSections}

      <div data-tutorial="po-lines">
        {lineSectionHeader}
        {autoMatchNotice !== null ? (
          <div
            role="status"
            className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-accent-200 bg-accent-50 px-3 py-2 text-small text-ink-800"
          >
            <span>
              Matched {autoMatchNotice.count}{" "}
              {autoMatchNotice.count === 1 ? "line" : "lines"} to quotation
              items by description and unit.
            </span>
            <Button
              size="xs"
              variant="secondary"
              aria-label="Undo auto-match"
              onClick={undoAutoMatchNotice}
            >
              Undo
            </Button>
            <Button
              size="xs"
              variant="ghost"
              aria-label="Dismiss auto-match notice"
              onClick={() => setAutoMatchNotice(null)}
            >
              Dismiss
            </Button>
          </div>
        ) : null}
        <PurchaseOrderSelectionBar
          count={selectedCount}
          canAggregate={selectedCount >= 2}
          matchedCount={selectedMatchedCount}
          ghostCount={selectedGhostRefSet.size}
          onAggregate={groupSelection}
          onDelete={deleteSelection}
          onClear={clearSelected}
        />
        {state.lines.length === 0 ? (
          <p className="rounded-lg border border-dashed border-rule px-4 py-8 text-center text-small text-ink-500">
            No lines yet. Add the customer's first line.
          </p>
        ) : (
          <ItemEditor
            items={cachedEditorItems}
            currency={activeCurrency}
            uomOptions={uomOptions}
            mode="purchase-order"
            allowMergeSubItems={false}
            allowEmpty
            aggregateKeyOf={stableEditorActions.aggregateKeyOf}
            renderAggregateHeader={stableEditorActions.renderAggregateHeader}
            renderItemMeta={stableEditorActions.renderItemMeta}
            renderSubItemMeta={stableEditorActions.renderSubItemMeta}
            selectedItemKeys={selectedItemKeySet}
            onItemSelect={stableEditorActions.onItemSelect}
            itemTone={stableEditorActions.itemTone}
            fieldError={stableEditorActions.fieldError}
            collapsedAggregateKeys={collapsedAggregateKeys}
            onToggleAggregate={stableEditorActions.onToggleAggregate}
            onLineFieldFocus={stableEditorActions.onLineFieldFocus}
            onLineFieldBlur={stableEditorActions.onLineFieldBlur}
            onLineSelectCommit={stableEditorActions.onLineSelectCommit}
            onAddItem={stableEditorActions.onAddItem}
            onRemoveItem={stableEditorActions.onRemoveItem}
            onChange={stableEditorActions.onChange}
            onAddBullet={stableEditorActions.onAddBullet}
            onRemoveBullet={stableEditorActions.onRemoveBullet}
            onBulletChange={stableEditorActions.onBulletChange}
            onEnableSubItems={stableEditorActions.onEnableSubItems}
            onDisableSubItems={noop}
            onAddSubRow={stableEditorActions.onAddSubRow}
            onRemoveSubRow={stableEditorActions.onRemoveSubRow}
            onPatchSubRow={stableEditorActions.onPatchSubRow}
            onMoveSubRow={stableEditorActions.onMoveSubRow}
            onPasteSubRows={noop}
            onAddSubBullet={stableEditorActions.onAddSubBullet}
            onRemoveSubBullet={stableEditorActions.onRemoveSubBullet}
            onSubBulletChange={stableEditorActions.onSubBulletChange}
            onPasteItems={noop}
          />
        )}

        {orphanAggregateGroups().map((group) => {
          const index = state.aggregateGroups.findIndex(
            (entry) => entry.key === group.key
          );
          const key = String(group.key);
          const collapsed = collapsedAggregateKeys.has(key);
          return (
            <div
              key={`orphan-aggregate:${group.key}`}
              className="mt-2 overflow-hidden rounded-xl border border-dashed border-rule bg-white"
            >
              <PurchaseOrderAggregateHeader
                group={group}
                index={index}
                childCount={0}
                totalMinor={0}
                displayUnitPriceMinor={null}
                currency={activeCurrency}
                uomOptions={uomOptions}
                onChange={(patch) =>
                  dispatch({ type: "aggregateChanged", key: group.key, patch })
                }
                onUngroup={() =>
                  dispatch({ type: "aggregateUngrouped", key: group.key })
                }
                collapsed={collapsed}
                onToggleCollapsed={() => toggleCollapsedAggregate(key)}
                invalid
              />
              <p className="border-t border-rule bg-paper-subtle px-3 py-2 text-caption text-ink-500">
                This saved aggregate has no lines left. Ungroup it to clear it.
              </p>
            </div>
          );
        })}

        {ghostPanel}
      </div>

      {tailSections}
    </div>
  );
}

/**
 * Reveal a live blocker target between the actual sticky chrome and focus
 * it without letting native focus scrolling undo the reveal. The header
 * height comes from the shell's live measurement, and the bottom save bar
 * is measured in place, so the target rests clear of both at the current
 * viewport instead of at a fixed offset. Shared by entry-gate and
 * validation focus routing.
 */
function revealIntoView(target: HTMLElement): void {
  const shell = document.querySelector<HTMLElement>("[data-app-shell]");
  const declared =
    shell === null ? "" : getComputedStyle(shell).getPropertyValue("--shell-header-h");
  const headerH = Number.parseFloat(declared) || 0;
  const bar = document.querySelector<HTMLElement>("div.sticky.bottom-0");
  const barH = bar === null ? 0 : bar.getBoundingClientRect().height;
  const freeTop = headerH + 8;
  const freeBottom = window.innerHeight - barH - 8;
  const rect = target.getBoundingClientRect();
  if (freeBottom > freeTop && (rect.top < freeTop || rect.bottom > freeBottom)) {
    const visibleH = Math.min(rect.height, freeBottom - freeTop);
    const offset = freeTop + Math.max(0, (freeBottom - freeTop - visibleH) / 2);
    window.scrollTo({ top: window.scrollY + rect.top - offset, behavior: "auto" });
  } else if (freeBottom <= freeTop) {
    target.scrollIntoView({ block: "center" });
  }
  target.focus({ preventScroll: true });
}

export function PurchaseOrderEditorPage({
  order,
  currency,
  currencyOptions = EMPTY_CURRENCY_OPTIONS,
  uomOptions,
  incotermOptions,
  onLinkQuotation,
  loadAvailability,
  pendingLinkTarget = null,
  onLinkTargetHandled,
  onLinked,
  onLinkedAutoMatch,
  onLinkResult,
  onLinkTaxChoice,
  onSaved,
  onCancel,
  onDirtyChange,
  onCorrectionStart,
  mode = "draft",
  actionsInShell = false,
  onShellActions,
  reconciliationTransport,
  actorId = 0,
  actorName = "You",
  tutorial = false,
  tutorialReview = null,
  onTutorialAction,
  tutorialReveal = null,
}: PurchaseOrderEditorPageProps) {
  // #473 wave 2: a draft write that meets an already-saved record keeps the
  // working copy and continues as a correction. The transition is local to this
  // editor; App still owns whether the record opened in correction mode.
  const [savedCorrection, setSavedCorrection] = useState(false);
  const correcting = mode === "correction" || savedCorrection;
  const [state, dispatch] = useReducer(
    purchaseOrderEditorReducer,
    undefined,
    () => initialPurchaseOrderEditorState(order, currency)
  );
  const activeCurrency =
    currencyOptions.find((option) => option.code === state.currency) ?? currency;
  // The final save is a confirmation view of this page, not a separate route:
  // it reads the exact source from the server so the confirmation can show the
  // document branch, while the inline editor already holds every choice.
  const [view, setView] = useState<"entry" | "confirm">("entry");
  const [review, setReview] = useState<PurchaseOrderReviewDTO | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [documentConfirmed, setDocumentConfirmed] = useState(false);
  // #474: optional and unchecked until staff ask for it on the final save.
  const [assignConfirmation, setAssignConfirmation] = useState(false);
  const [finalSaving, setFinalSaving] = useState(false);
  // #473: the required reason a correction carries, and the one warning a
  // stale save gets. The working copy is never touched by either.
  const [reason, setReason] = useState("");
  const [conflict, setConflict] = useState<PurchaseOrderConflictDTO | null>(null);
  // Which write the warning belongs to: Overwrite resumes the same one.
  const [pendingWrite, setPendingWrite] = useState<"save" | "finalize">("save");

  // #653: the current bought state for this draft's pinned source. It is
  // advisory: a failed read leaves the badges to the server DTO's own frozen
  // baseline/remaining values rather than blocking the editor.
  const [availability, setAvailability] = useState<POSourceAvailability | null>(
    null
  );
  useEffect(() => {
    if (
      loadAvailability === undefined ||
      order.QuotationID < 1 ||
      sourceStateOf(order) !== "live"
    ) {
      setAvailability(null);
      return;
    }
    let active = true;
    void loadAvailability(order.QuotationID, order.SourceRevision)
      .then((value) => {
        if (active) setAvailability(value);
      })
      .catch(() => {
        if (active) setAvailability(null);
      });
    return () => {
      active = false;
    };
  }, [
    loadAvailability,
    order.ID,
    order.QuotationID,
    order.SourceRevision,
    order.SourceState,
  ]);

  // #497: the link runs immediately. The exact source is previewed only to
  // learn what is available; every current PO value is kept, so the editor can
  // show the quotation values inline without asking for a second decision.
  const [linkLoading, setLinkLoading] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  // rc3: the inline tax-basis choice for a touched draft whose basis differs
  // from the quotation it is about to link. The external prompt (selector)
  // takes precedence when the page supplies one.
  const [pendingTaxLink, setPendingTaxLink] = useState<{
    target: { quotationId: number; revisionNumber: number };
    draftLabel: string;
    sourceLabel: string;
  } | null>(null);
  const initialTaxBasisRef = useRef<{
    taxZone: string;
    taxType: string;
    serviceCategory: string;
    taxCategory: string;
  } | null>(null);
  if (initialTaxBasisRef.current === null) {
    initialTaxBasisRef.current = {
      taxZone: state.taxZone,
      taxType: state.taxType,
      serviceCategory: state.serviceCategory,
      taxCategory: state.taxCategory,
    };
  }
  const taxBasisTouched = (): boolean => {
    const initial = initialTaxBasisRef.current;
    const current = editorStateRef.current;
    if (initial === null) return true;
    return (
      current.taxZone !== initial.taxZone ||
      current.taxType !== initial.taxType ||
      current.serviceCategory !== initial.serviceCategory ||
      current.taxCategory !== initial.taxCategory
    );
  };

  // The async save and upload paths must see the editor as it is now, not as
  // it was when the request was scheduled.
  const editorStateRef = useRef(state);
  editorStateRef.current = state;

  // Ticket 04: live reconciliation. The session the server created for the
  // linked revision, the blur-commit state machine, notices, filters, the
  // keep step and announcements. The editor owns the form values; the hook
  // only reads them at commit time and writes them back on Use Quotation.
  const [compareSource, setCompareSource] = useState<ReconciliationSourceValues | null>(null);
  // Ticket 05: source lines for line matching; loaded with the scalars.
  const [compareLines, setCompareLines] = useState<PurchaseOrderSourceLineDTO[] | null>(null);
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);
  const addLine = () => {
    const at = state.lines.length + 1;
    dispatch({ type: "lineAdded", uom: uomOptions[0]?.value ?? "" });
    setPendingFocus(`Description for line ${at}`);
    reconciliation.announce(`Extra line ${at} added.`);
  };
  useEffect(() => {
    if (pendingFocus === null) return;
    setPendingFocus(null);
    const target = document.querySelector<HTMLElement>(
      `[aria-label="${pendingFocus.replace(/"/g, "")}"]`
    );
    if (target !== null) {
      revealIntoView(target);
    }
  }, [pendingFocus, state.lines.length]);
  const [sessionBannerError, setSessionBannerError] = useState<string | null>(null);
  const focusedFieldRef = useRef<HeaderFieldKey | null>(null);
  const focusedLineRef = useRef<{ clientKey: string; field: LineField } | null>(null);
  // U8: validation readiness uses the same rules as the payload builder
  // (no new requiredness): named per-field blockers with focus targets.
  // Defined early so the shell gate and blocked activation can name every
  // validation blocker alongside every session blocker.
  const validationBlockers = useMemo(
    () => listValidationBlockers(state, activeCurrency),
    [state, activeCurrency]
  );
  const loadedSourceForRef = useRef<number | null>(null);

  const reconciliation = useReconciliationSession({
    transport: reconciliationTransport ?? wailsReconciliationTransport,
    orderId: state.orderId,
    sourceState: state.sourceState,
    sourceQuotationId: order.QuotationID,
    sourceRevision: order.SourceRevision,
    poVersion: state.version,
    readOnly: correcting || tutorial,
    source: compareSource,
    sourceLines: compareLines,
    lines: state.lines.map((line, index) => ({
      clientKey: line.clientKey,
      persistedId: line.persistedId,
      dtoAlias: line.persistedClientKey,
      displayNumber: index + 1,
      quotationItemNo: line.quotationItemNo,
      quotationSubNo: line.quotationSubNo,
      values: {
        description: line.description,
        uom: line.uom,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discountEnabled: line.discountEnabled,
        discountPercent: line.discountPercent,
      },
    })),
    currency: activeCurrency,
    actor: { id: actorId, name: actorName },
    getFieldValue: (field) =>
      field === "header:paymentTerms"
        ? editorStateRef.current.header.paymentTerms
        : field === "header:incoterms"
          ? editorStateRef.current.header.incoterms
          : "",
    applyFieldValue: (field, value) => {
      if (field === "header:paymentTerms") {
        dispatch({ type: "headerChanged", patch: { paymentTerms: value } });
      } else if (field === "header:incoterms") {
        dispatch({ type: "headerChanged", patch: { incoterms: String(value) } });
      }
    },
    applyLineFieldValue: (lineKey, field, value) => {
      const target = editorStateRef.current.lines.find((line) => line.clientKey === lineKey);
      if (target === undefined) return;
      if (field === "discount" && typeof value === "object") {
        dispatch({
          type: "lineChanged",
          key: target.key,
          patch: { discountEnabled: value.enabled, discountPercent: value.percent },
        });
        return;
      }
      if (typeof value === "string") {
        if (field === "description") dispatch({ type: "lineChanged", key: target.key, patch: { description: value } });
        else if (field === "uom") dispatch({ type: "lineChanged", key: target.key, patch: { uom: value } });
        else if (field === "quantity") dispatch({ type: "lineChanged", key: target.key, patch: { quantity: value } });
        else if (field === "unitPrice") dispatch({ type: "lineChanged", key: target.key, patch: { unitPrice: value } });
      }
    },
  });

  const [validationAttempted, setValidationAttempted] = useState(false);
  const [autoMatchToken, setAutoMatchToken] = useState(0);
  const [pendingBlockerFocus, setPendingBlockerFocus] =
    useState<FinalSaveBlockerItem | null>(null);
  const finalSaveBlockers = useMemo(
    () =>
      finalSaveBlockersFor(
        state,
        validationBlockers,
        reconciliation.blockers,
        availability
      ),
    [state, validationBlockers, reconciliation.blockers, availability]
  );

  const focusBlocker = useCallback((blocker: FinalSaveBlockerItem) => {
    let target: HTMLElement | null = null;
    if (blocker.target === "link") {
      target =
        document.querySelector<HTMLElement>('[data-tutorial="po-link-button"]') ??
        document.querySelector<HTMLElement>('[aria-label="Link quotation"]');
    } else if (blocker.target === "line-add") {
      target = document.querySelector<HTMLElement>('[aria-label="Add extra line"]');
    } else if (blocker.target === "match") {
      target =
        document.querySelector<HTMLElement>('[aria-label^="Quotation match for "]') ??
        document.querySelector<HTMLElement>('[data-quotation-ghost] button') ??
        document.querySelector<HTMLElement>('[aria-label^="Change quotation match"]');
    } else {
      const invalid = document.querySelector<HTMLElement>(
        `[data-invalid-field="${blocker.fieldLabel.replace(/"/g, "")}"]`
      );
      if (invalid !== null) {
        target = invalid.matches("input, textarea, select, button")
          ? invalid
          : invalid.querySelector<HTMLElement>("input, textarea, select, button");
      }
      if (target === null) {
        target = document.querySelector<HTMLElement>(
          `[aria-label="${blocker.fieldLabel.replace(/"/g, "")}"]`
        );
      }
    }
    if (target !== null) {
      revealIntoView(target);
      target.focus();
    }
  }, []);

  useEffect(() => {
    if (pendingBlockerFocus === null) return;
    const blocker = pendingBlockerFocus;
    setPendingBlockerFocus(null);
    if (
      blocker.target === "field" &&
      blocker.key === finalSaveBlockers[0]?.key
    ) {
      // W8's helper scrolls and focuses the first [data-invalid-field] in
      // document order; it returns its name when one was focused.
      const focused = focusFirstInvalidField();
      if (focused !== null) return;
    }
    focusBlocker(blocker);
  }, [pendingBlockerFocus, validationAttempted, focusBlocker, finalSaveBlockers]);

  const headerErrors: HeaderFieldErrors = validationAttempted
    ? {
        businessCategory: finalSaveBlockers.find(
          (entry) => entry.key === "header:businessCategory"
        )?.message,
        poNumber: finalSaveBlockers.find(
          (entry) => entry.key === "header:poNumber"
        )?.message,
        poDate: finalSaveBlockers.find((entry) => entry.key === "header:poDate")
          ?.message,
        receivedDate: finalSaveBlockers.find(
          (entry) => entry.key === "header:receivedDate"
        )?.message,
        requestedDeliveryDate: finalSaveBlockers.find(
          (entry) => entry.key === "header:requestedDeliveryDate"
        )?.message,
        paymentTerms: finalSaveBlockers.find(
          (entry) => entry.key === "header:paymentTerms"
        )?.message,
      }
    : {};
  const blockerLinks: FinalSaveBlockerLink[] = finalSaveBlockers.map((entry) => ({
    key: entry.key,
    label: entry.label,
    message: entry.message,
    onFocus: () => {
      setValidationAttempted(true);
      setPendingBlockerFocus(entry);
    },
  }));

  // An extra purchase-order line is the user's own entry: the inline editor
  // offers no ghost for it, so keeping it is the recorded default. Unknown
  // references stay unresolved (the match control is the only fix) and keep
  // blocking Final Save; a plain extra line is acknowledged once and stays
  // acknowledged in the session.
  useEffect(() => {
    if (correcting || state.sourceState !== "live") return;
    for (const item of reconciliation.items) {
      if (
        item.Kind === "extra_line" &&
        item.Status === "unresolved" &&
        typeof item.LineKey === "string" &&
        !hasAckRecording(item, "acknowledged_extra")
      ) {
        reconciliation.acknowledgeExtra(item.Key, { silent: true });
      }
    }
  }, [correcting, state.sourceState, reconciliation.items, reconciliation.acknowledgeExtra]);

  // Loads the exact source once per persisted live record: the commit handler
  // compares against it, never against typed input. Transient drafts have no
  // server row to review, so nothing loads until the first persist.
  useEffect(() => {
    // The practice tutorial never reads a server source: the fixture is the
    // exact revision, and its review is already in memory.
    if (tutorial && tutorialReview !== null) {
      setCompareSource({
        paymentTerms: tutorialReview.Source.PaymentTerms,
        incoterms: tutorialReview.Source.Incoterms,
      });
      setCompareLines(tutorialReview.Source.Lines);
      loadedSourceForRef.current = tutorialReview.Order.ID;
      return;
    }
    if (state.orderId < 1 || state.sourceState !== "live") {
      loadedSourceForRef.current = null;
      return;
    }
    if (loadedSourceForRef.current === state.orderId) return;
    let cancelled = false;
    // The binding throws synchronously with no Wails runtime (plain-browser
    // dev, partial harness mocks); the async wrapper turns that into a
    // rejection the catch below absorbs.
    void (async () => {
      try {
        const loaded = await GetPurchaseOrderReview(state.orderId);
        if (cancelled) return;
        setCompareSource({
          paymentTerms: loaded.Source.PaymentTerms,
          incoterms: loaded.Source.Incoterms,
        });
        setCompareLines(loaded.Source.Lines);
        loadedSourceForRef.current = state.orderId;
      } catch {
        if (cancelled) return;
        setCompareSource(null);
        setCompareLines(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [state.orderId, state.sourceState, tutorial, tutorialReview]);

  /**
   * Wave 2 of #473: carry the working copy into the correction flow at the
   * version the server named. Nothing is written here; the reason panel appears
   * and the next Save correction submits against `version`.
   */
  const beginSavedCorrection = (version: number) => {
    dispatch({ type: "versionAdopted", version });
    setSavedCorrection(true);
    onCorrectionStart?.();
    setConflict(null);
    setPendingWrite("save");
    setReview(null);
    setView("entry");
  };

  /**
   * Ticket 04: a draft save persists the session with the row version the
   * draft save just produced (R-04). A session failure never fails the draft
   * save: the record is stored, the banner names the sync problem, and the
   * next save retries with the same items. A session save that bumps the row
   * version is adopted, so the next submit names the version the server now
   * holds rather than the draft-save one (round-2 N3).
   */
  const adoptSessionVersion = (
    orderId: number,
    draftVersion: number,
    sessionVersion: number | undefined
  ) => {
    if (sessionVersion === undefined || sessionVersion === draftVersion) return;
    dispatch({ type: "versionAdopted", version: sessionVersion });
    persistedRef.current = {
      id: orderId,
      version: latestPersistedVersion(orderId, sessionVersion, persistedRef.current),
    };
  };

  const handleSaved = async (savedOrder: PurchaseOrderDTO, corrected?: boolean) => {
    const outcome = await reconciliation.persistAfterDraftSave(savedOrder.Version);
    if (!outcome.ok) {
      setSessionBannerError(
        "The reconciliation could not be saved. Your draft is stored; saving again retries the sync."
      );
    } else {
      setSessionBannerError(null);
      adoptSessionVersion(savedOrder.ID, savedOrder.Version, outcome.version);
    }
    onSaved(savedOrder, corrected);
  };

  /**
   * The answer to a draft write that met a saved record. The earlier warning's
   * actor and time are kept when there is one; a bare po_not_draft has only the
   * version, because the server validated it before its state rule refused.
   */
  const savedRecordAnswer = (version: number): PurchaseOrderConflictDTO => ({
    CurrentState: "saved",
    CurrentVersion: version,
    UpdatedBy: conflict?.UpdatedBy ?? 0,
    UpdatedByName: conflict?.UpdatedByName ?? "",
    UpdatedAt: conflict?.UpdatedAt ?? "",
  });

  // The dirty flag is lifted, not duplicated: the editor still owns the
  // baseline comparison, and App only consumes the answer so it can ask
  // before a tab navigation unmounts this component's reducer state.
  useEffect(() => {
    onDirtyChange?.(isPurchaseOrderDirty(state));
  }, [state, onDirtyChange]);

  // Ticket 02: the shell action-bar bridge. The report depends only on
  // primitives; the callbacks ride a ref updated every render, so a fresh
  // function identity never retriggers the report and App state never
  // ping-pongs. Entry view only: the confirmation view keeps its own buttons
  // and reports null so the shell bar stands down.
  const shellDirty = isPurchaseOrderDirty(state);
  const shellSourceLess = state.sourceState !== "live";
  const shellActionsRef = useRef<{
    save: (expectedVersion: number, overwrite: boolean) => Promise<void>;
    startReview: () => Promise<void>;
    blockedActivate: () => void;
  } | null>(null);

  // U8: a blocked Final Save never saves. It names every validation and
  // session blocker (no silent slicing after the third), announces them
  // assertively, and focuses the first blocker so its error becomes visible.
  // Validation blockers focus their field; a remaining quotation decision
  // focuses the first ghost (or the line-match control for an unknown
  // reference), because the inline editor is the only place to resolve it.
  const focusValidationBlocker = useCallback((fieldLabel: string) => {
    const target = document.querySelector<HTMLElement>(
      `[aria-label="${fieldLabel.replace(/"/g, "")}"]`
    );
    if (target !== null) {
      revealIntoView(target);
      return true;
    }
    return false;
  }, []);
  const announceBlockers = useCallback(
    (blockers: FinalSaveBlockerItem[]): boolean => {
      if (blockers.length === 0) return false;
      const first = blockers[0]!;
      dispatch({ type: "saveFailed", error: first.message });
      reconciliation.setBlockedAnnouncement(
        `Final Save is blocked. ${blockers.length} ${
          blockers.length === 1 ? "blocker" : "blockers"
        }: ${blockers.map((entry) => entry.message).join("; ")}.`
      );
      setValidationAttempted(true);
      setPendingBlockerFocus(first);
      return true;
    },
    [reconciliation.setBlockedAnnouncement]
  );
  const blockedActivate = useCallback(() => {
    if (!announceBlockers(finalSaveBlockers)) {
      reconciliation.setBlockedAnnouncement("Final Save is ready.");
    }
  }, [announceBlockers, finalSaveBlockers, reconciliation.setBlockedAnnouncement]);
  useEffect(() => {
    if (!actionsInShell) {
      onShellActions?.(null);
      return;
    }
    if (view !== "entry") {
      onShellActions?.(null);
      return;
    }
    const callbacks = shellActionsRef.current;
    if (callbacks === null) return;
    const version = state.version;
    const unresolved = finalSaveBlockers.length;
    onShellActions?.({
      mode: correcting ? "correction" : "draft",
      dirty: shellDirty,
      saving: state.saving,
      reviewLoading,
      sourceLess: shellSourceLess,
      unresolvedCount: unresolved,
      blockedMessage:
        unresolved > 0
          ? `${unresolved} ${unresolved === 1 ? "thing" : "things"} to fix before Final Save: ${finalSaveBlockers.map((entry) => entry.message).join("; ")}`
          : null,
      finalSaveBlockers: finalSaveBlockers.map((entry) => ({
        key: entry.key,
        label: entry.label,
        message: entry.message,
        onFocus: () => {
          setValidationAttempted(true);
          setPendingBlockerFocus(entry);
        },
      })),
      onSave: () => void callbacks.save(version, false),
      onFinalSave: () => void callbacks.startReview(),
      onCancel,
      onBlockedActivate: () => callbacks.blockedActivate(),
    });
  }, [
    actionsInShell,
    view,
    correcting,
    shellDirty,
    state.saving,
    state.version,
    reviewLoading,
    shellSourceLess,
    finalSaveBlockers,
    blockedActivate,
    onShellActions,
    reason,
  ]);
  useEffect(() => {
    if (!actionsInShell) return;
    return () => {
      onShellActions?.(null);
    };
  }, [actionsInShell, onShellActions]);

  /**
   * Persists the transient row the first time an action needs an id (Save
   * draft or PDF upload). The created id is adopted immediately, so
   * a failed attach or update retries against the same row instead of creating
   * a second one.
   */
  type PersistedDraft = { id: number; version: number };
  const persisting = useRef<Promise<PersistedDraft> | null>(null);
  // Retained after a write so a trigger that arrives after the create resolves
  // but before React renders the `created` action still sees the row as the
  // server now stands.
  const persistedRef = useRef<PersistedDraft | null>(null);
  /**
   * #584: every successful write advances the retained version, so the next
   * write names the row as the server now stands. The retained version never
   * moves backwards (a session save may already have adopted a newer one).
   */
  const retainPersistedVersion = (order: { ID: number; Version: number }) => {
    persistedRef.current = {
      id: order.ID,
      version: latestPersistedVersion(
        order.ID,
        order.Version,
        persistedRef.current
      ),
    };
  };
  const ensurePersisted = async (): Promise<PersistedDraft> => {
    const current = editorStateRef.current;
    if (current.orderId > 0) {
      // The editor state is the newer truth after an ordinary save: the
      // retained version must follow it or the next pre-save conflicts.
      const existing = {
        id: current.orderId,
        version: latestPersistedVersion(
          current.orderId,
          current.version,
          persistedRef.current
        ),
      };
      persistedRef.current = existing;
      return existing;
    }
    if (persistedRef.current !== null) return persistedRef.current;
    if (persisting.current !== null) return persisting.current;
    const promise = (async () => {
      const created = await CreatePurchaseOrderBlankDraft(
        new backend.PurchaseOrderBlankCreateInput({
          ReceivedDate: current.header.receivedDate,
          TaxZone: current.taxZone,
          TaxType: current.taxType,
          ServiceCategory: current.serviceCategory,
          BusinessCategory: current.header.businessCategory,
        })
      );
      dispatch({
        type: "created",
        orderId: created.ID,
        version: created.Version,
      });
      const result = { id: created.ID, version: created.Version };
      persistedRef.current = result;
      return result;
    })();
    persisting.current = promise;
    try {
      return await promise;
    } finally {
      persisting.current = null;
    }
  };

  /**
   * #493: one persistence of the working copy, shared by Save, the
   * upload's id resolver and the draft link. It creates the row once and then
   * writes the entered values with a single Update, so a concurrent Save and
   * upload produce one create and one successful update -- never a second row
   * or a version conflict. The retained version advances after the update, so a
   * failed attach retries at the latest version. The notification is delivered
   * once even when two callers await the same save: a Save and an upload never
   * notify twice. The upload itself passes `false`, so its save cannot remount
   * the editor and discard a failed attach's error.
   */
  type WorkingCopyOutcome =
    | { kind: "saved"; order: PurchaseOrderDTO }
    | { kind: "conflict"; conflict: PurchaseOrderConflictDTO }
    | { kind: "savedRecord" }
    | { kind: "error"; message: string };
  const workingCopyPersisting = useRef<{
    promise: Promise<WorkingCopyOutcome>;
    notified: boolean;
  } | null>(null);

  const persistWorkingCopy = async (notifySaved: boolean): Promise<WorkingCopyOutcome> => {
    // Validate the working copy before creating anything. An incomplete
    // transient draft must not leave a blank stored row behind just because an
    // upload or Link was clicked; the same rule Save follows.
    const preflight = buildPurchaseOrderUpdate(editorStateRef.current, activeCurrency);
    if (preflight.input === null) {
      return { kind: "error", message: preflight.error ?? "The draft is incomplete." };
    }
    let shared = workingCopyPersisting.current;
    if (shared === null) {
      const promise = (async (): Promise<WorkingCopyOutcome> => {
        const persisted = await ensurePersisted();
        const working = {
          ...editorStateRef.current,
          orderId: persisted.id,
          version: persisted.version,
        };
        const result = buildPurchaseOrderUpdate(working, activeCurrency);
        if (result.input === null) {
          return { kind: "error", message: result.error ?? "The draft is incomplete." };
        }
        const answer = await UpdatePurchaseOrderDraft(
          new backend.PurchaseOrderUpdateInput({
            ...result.input,
            ID: persisted.id,
            ExpectedVersion: persisted.version,
            Overwrite: false,
            Items: result.input.Items.map((item) => new backend.PurchaseOrderItemInput(item)),
          })
        );
        const outcome = writeOutcome(answer);
        if (outcome.kind === "saved") {
          // Advance the retained version: an attach retry after a failed
          // upload must write against the row as it now stands.
          retainPersistedVersion(outcome.order);
          dispatch({ type: "saveSucceeded", order: outcome.order, currency: activeCurrency });
          return { kind: "saved", order: outcome.order };
        }
        if (outcome.kind === "conflict") {
          return { kind: "conflict", conflict: outcome.conflict };
        }
        if (outcome.kind === "savedRecord") {
          return { kind: "savedRecord" };
        }
        return { kind: "error", message: "The server answered without a saved record. Try again." };
      })();
      const record = { promise, notified: false };
      workingCopyPersisting.current = record;
      const clear = () => {
        if (workingCopyPersisting.current === record) workingCopyPersisting.current = null;
      };
      void promise.then(clear, clear);
      shared = record;
    }
    const outcome = await shared.promise;
    if (outcome.kind === "saved" && notifySaved && !shared.notified) {
      shared.notified = true;
      void handleSaved(outcome.order, correcting);
    }
    return outcome;
  };

  /** Links the selector's confirmed exact pair and loads the inline source. */
  async function startDraftLink(
    target: { quotationId: number; revisionNumber: number },
    chosenTax?: "keep" | "source"
  ) {
    setLinkLoading(true);
    setLinkError(null);
    let sourceCurrency: string | null = null;
    try {
      // The review and the link compare the stored values, so an unsaved edit
      // must be saved first or the review would describe values the link does
      // not keep. This path does not add a second "draft saved" toast.
      const persistence = await persistWorkingCopy(false);
      if (persistence.kind === "conflict") {
        throw new Error(draftLinkConflictWarning(persistence.conflict));
      }
      if (persistence.kind === "savedRecord") {
        throw new Error("This purchase order was saved by someone else; reopen it before linking.");
      }
      if (persistence.kind === "error") {
        throw new Error(persistence.message);
      }
      const loaded = await PreviewPurchaseOrderDraftLink(
        persistence.order.ID,
        target.quotationId,
        target.revisionNumber
      );
      sourceCurrency = loaded.Source.Currency;
      const askTaxChoice = () => {
        const draftLabel = draftTaxBasisLabel(loaded.DraftTax);
        const sourceLabel = draftTaxBasisLabel(loaded.SourceTax);
        const choose = (choice: "keep" | "source") => {
          onLinkTaxChoice?.(null);
          setPendingTaxLink(null);
          void startDraftLink(target, choice);
        };
        const cancel = () => {
          onLinkTaxChoice?.(null);
          setPendingTaxLink(null);
          setLinkLoading(false);
          setLinkError(null);
          onLinkResult?.({ ok: false, error: "Tax basis choice cancelled." });
        };
        const prompt: PurchaseOrderLinkTaxPrompt = {
          draftLabel,
          sourceLabel,
          onChoose: choose,
          onCancel: cancel,
        };
        if (onLinkTaxChoice) {
          onLinkTaxChoice(prompt);
        } else {
          setPendingTaxLink({ target, draftLabel, sourceLabel });
        }
      };
      const taxDecision = draftLinkTaxChoiceFor(
        loaded.TaxChoiceRequired,
        taxBasisTouched()
      );
      if (
        loaded.TaxChoiceRequired &&
        taxDecision === null &&
        chosenTax === undefined
      ) {
        askTaxChoice();
        return;
      }
      const taxChoice: PurchaseOrderDraftTaxChoice =
        chosenTax ?? taxDecision ?? "keep";
      // The inline model links immediately. The quotation becomes the source
      // of truth for available values, but nothing is adopted: every current
      // PO value is kept and every missing/extra line is acknowledged. The
      // editor's blue/green fields and quotation ghosts take over from here.
      const linkedState: PurchaseOrderEditorState = {
        ...editorStateRef.current,
        orderId: persistence.order.ID,
        version: persistence.order.Version,
      };
      const comparison = comparePurchaseOrder(
        linkedState,
        loaded.Source,
        activeCurrency
      );
      const implicit = decisionsForCurrentValues(comparison);
      const plan = planDraftLink(
        linkedState,
        loaded,
        activeCurrency,
        implicit.decisions,
        implicit.acknowledgedMissing,
        implicit.acknowledgedExtra,
        taxChoice
      );
      if (plan.input === null) {
        throw new Error(plan.error ?? "The purchase order could not be linked.");
      }
      const linkedAnswer = await LinkPurchaseOrderDraftSource(
        new backend.PurchaseOrderDraftLinkInput({
          ID: persistence.order.ID,
          ExpectedVersion: persistence.order.Version,
          TargetQuotationID: plan.input.TargetQuotationID,
          TargetRevisionNumber: plan.input.TargetRevisionNumber,
          Decisions: plan.input.Decisions,
          AcknowledgedMissing: plan.input.AcknowledgedMissing,
          AcknowledgedExtra: plan.input.AcknowledgedExtra,
          TaxChoice: plan.input.TaxChoice,
        })
      );
      const linked = writeOutcome(linkedAnswer);
      if (linked.kind === "conflict") {
        throw new Error(draftLinkConflictWarning(linked.conflict));
      }
      if (linked.kind === "savedRecord") {
        throw new Error("This purchase order was saved by someone else; reopen it before linking.");
      }
      if (linked.kind !== "saved") {
        throw new Error("The server answered without a linked purchase order.");
      }
      onLinkTaxChoice?.(null);
      setPendingTaxLink(null);
      dispatch({ type: "saveSucceeded", order: linked.order, currency: activeCurrency });
      retainPersistedVersion(linked.order);
      setCompareSource({
        paymentTerms: loaded.Source.PaymentTerms,
        incoterms: loaded.Source.Incoterms,
      });
      setCompareLines(loaded.Source.Lines);
      loadedSourceForRef.current = linked.order.ID;
      reconciliation.reload();
      setAutoMatchToken((value) => value + 1);
      onLinked?.(linked.order);
      onLinkedAutoMatch?.();
      onLinkResult?.({ ok: true, order: linked.order });
    } catch (error) {
      const rawMessage = errorMessage(
        error,
        "The purchase order could not be saved. Try again."
      );
      const refusal = draftLinkRefusalMessage(rawMessage);
      const remedy =
        refusal !== rawMessage || sourceCurrency === null
          ? ""
          : draftLinkCurrencyRemedy(
              state.sourceState,
              state.currency,
              sourceCurrency
            );
      const message =
        refusal !== rawMessage
          ? refusal
          : remedy === ""
            ? rawMessage
            : `${rawMessage} ${remedy}`;
      onLinkTaxChoice?.(null);
      setPendingTaxLink(null);
      setLinkError(message);
      onLinkResult?.({ ok: false, error: message });
    } finally {
      setLinkLoading(false);
    }
  }

  // App confirms the shared selector's exact pair; the editor owns persistence
  // and the review because it owns the working copy.
  const handledLinkTarget = useRef<object | null>(null);
  useEffect(() => {
    if (pendingLinkTarget === null) return;
    if (handledLinkTarget.current === pendingLinkTarget) return;
    handledLinkTarget.current = pendingLinkTarget;
    onLinkTargetHandled?.();
    void startDraftLink(pendingLinkTarget);
    // The target object is the trigger; the callbacks read current values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingLinkTarget]);

  const save = async (expectedVersion: number, overwrite: boolean) => {
    if (tutorial) {
      onTutorialAction?.();
      return;
    }
    if (correcting) {
      const reasonProblem = correctionReasonError(reason);
      if (reasonProblem !== null) {
        dispatch({ type: "saveFailed", error: reasonProblem });
        return;
      }
    }
    // Validate before creating anything: an invalid form must not leave an
    // empty row behind.
    const preview = buildPurchaseOrderUpdate(state, activeCurrency);
    if (preview.input === null) {
      dispatch({ type: "saveFailed", error: preview.error ?? "The draft is incomplete." });
      return;
    }
    dispatch({ type: "saveStarted" });
    // The first Save of a transient draft goes through the same shared
    // persistence an upload uses. A concurrent Save + upload therefore makes
    // one create and one successful update, rather than two writes racing on
    // the same version or a second row.
    if (!correcting && !overwrite && expectedVersion < 1) {
      try {
        const outcome = await persistWorkingCopy(true);
        if (outcome.kind === "saved") {
          setConflict(null);
          return;
        }
        if (outcome.kind === "conflict") {
          dispatch({ type: "saveConflict" });
          setPendingWrite("save");
          setConflict(outcome.conflict);
          return;
        }
        if (outcome.kind === "savedRecord") {
          dispatch({ type: "saveConflict" });
          setPendingWrite("save");
          setConflict(savedRecordAnswer(expectedVersion));
          return;
        }
        dispatch({ type: "saveFailed", error: outcome.message });
      } catch (error) {
        dispatch({ type: "saveFailed", error: errorMessage(error, "The purchase order could not be saved. Try again.") });
      }
      return;
    }
    try {
      // Save and upload share one in-flight create. A Save whose
      // create is still running and a file choice made at the same time must
      // await the same row, never create a second one.
      let working = editorStateRef.current;
      if (!correcting) {
        const persisted = await ensurePersisted();
        working = { ...working, orderId: persisted.id, version: persisted.version };
      }
      const result = buildPurchaseOrderUpdate(working, activeCurrency);
      if (result.input === null) {
        dispatch({ type: "saveFailed", error: result.error ?? "The draft is incomplete." });
        return;
      }
      const payload = {
        ...result.input,
        ID: working.orderId,
        ExpectedVersion: expectedVersion < 1 ? working.version : expectedVersion,
        Overwrite: overwrite,
      };
      const items = payload.Items.map(
        (item) => new backend.PurchaseOrderItemInput(item)
      );
      const answer = correcting
        ? await CorrectPurchaseOrder(
            new backend.PurchaseOrderCorrectionInput({
              ...withoutSourceBasis(payload),
              Reason: trimCorrectionReason(reason),
              Items: items,
            })
          )
        : await UpdatePurchaseOrderDraft(
            new backend.PurchaseOrderUpdateInput({ ...payload, Items: items })
          );
      const outcome = writeOutcome(answer);
      if (outcome.kind === "saved") {
        dispatch({ type: "saveSucceeded", order: outcome.order, currency: activeCurrency });
        retainPersistedVersion(outcome.order);
        setConflict(null);
        void handleSaved(outcome.order, correcting);
        return;
      }
      if (outcome.kind === "conflict") {
        dispatch({ type: "saveConflict" });
        setPendingWrite("save");
        setConflict(outcome.conflict);
        return;
      }
      if (outcome.kind === "savedRecord") {
        // The record is saved: a draft write cannot replace it. Keep the work
        // and offer the correction transition rather than a dead end.
        dispatch({ type: "saveConflict" });
        setPendingWrite("save");
        setConflict(savedRecordAnswer(expectedVersion));
        return;
      }
      dispatch({
        type: "saveFailed",
        error: "The server answered without a saved record. Try again.",
      });
    } catch (error) {
      dispatch({ type: "saveFailed", error: errorMessage(error, "The purchase order could not be saved. Try again.") });
    }
  };

  const startReview = async () => {
    if (tutorial) {
      onTutorialAction?.();
      return;
    }
    // Contract section 7: commit the focused input first, before readiness.
    // The inline editor records a differing field as a deliberate keep, so
    // the commit resolves the session item instead of leaving it undecided.
    if (focusedLineRef.current !== null) {
      const target = focusedLineRef.current;
      focusedLineRef.current = null;
      const result = reconciliation.commitLine(target.clientKey, target.field, undefined, {
        autoKeep: true,
      });
      if (result !== null && result.validationError !== null) {
        dispatch({ type: "saveFailed", error: result.validationError });
        return;
      }
    } else if (focusedFieldRef.current !== null) {
      const field = focusedFieldRef.current;
      focusedFieldRef.current = null;
      const result = reconciliation.commitField(field, undefined, { autoKeep: true });
      if (result !== null && result.validationError !== null) {
        dispatch({ type: "saveFailed", error: result.validationError });
        return;
      }
    }
    // D4/C8: every integrity blocker runs validation, marks the invalid header
    // fields, announces them and focuses the first. Advisory reconciliation
    // differences never appear here. Save draft does not consult this gate.
    const liveValidation = listValidationBlockers(state, activeCurrency);
    const blockers = finalSaveBlockersFor(
      state,
      liveValidation,
      reconciliation.blockers,
      availability
    );
    if (announceBlockers(blockers)) {
      return;
    }
    const preview = buildPurchaseOrderUpdate(state, activeCurrency);
    if (preview.input === null) {
      dispatch({ type: "saveFailed", error: preview.error ?? "The draft is incomplete." });
      return;
    }
    setReviewLoading(true);
    try {
      // A Final Save without a manual Save Draft must still persist the
      // working copy and the session BEFORE the source is loaded: the backend
      // gate reads the persisted session, so unsaved decisions would finalize
      // against stale items.
      let persisted = { id: state.orderId, version: state.version };
      if (!correcting) {
        const saved = await persistWorkingCopy(false);
        if (saved.kind === "conflict") {
          dispatch({ type: "saveConflict" });
          setPendingWrite("save");
          setConflict(saved.conflict);
          return;
        }
        if (saved.kind === "savedRecord") {
          dispatch({ type: "saveConflict" });
          setPendingWrite("save");
          setConflict(savedRecordAnswer(state.version));
          return;
        }
        if (saved.kind === "error") {
          dispatch({ type: "saveFailed", error: saved.message });
          return;
        }
        const synced = await reconciliation.persistAfterDraftSave(saved.order.Version);
        if (!synced.ok) {
          setSessionBannerError(
            "The reconciliation could not be saved. Your draft is stored; saving again retries the sync."
          );
          dispatch({
            type: "saveFailed",
            error: synced.message ?? "The reconciliation decisions could not be saved yet.",
          });
          return;
        }
        setSessionBannerError(null);
        const finalVersion = synced.version ?? saved.order.Version;
        adoptSessionVersion(saved.order.ID, saved.order.Version, synced.version);
        persisted = { id: saved.order.ID, version: finalVersion };
      } else {
        persisted = await ensurePersisted();
      }
      const loaded = await GetPurchaseOrderReview(persisted.id);
      setCompareSource({
        paymentTerms: loaded.Source.PaymentTerms,
        incoterms: loaded.Source.Incoterms,
      });
      setCompareLines(loaded.Source.Lines);
      loadedSourceForRef.current = persisted.id;
      // The confirmation shows the exact source branch and totals, but the
      // choices are already visible in the editor: every remaining difference
      // is the PO's own value, every missing quotation line was left off, and
      // every extra line was entered deliberately.
      const comparison = comparePurchaseOrder(state, loaded.Source, activeCurrency);
      const implicit = decisionsForCurrentValues(comparison);
      const gate = evaluateReview(
        state,
        loaded.Source,
        activeCurrency,
        implicit.decisions,
        implicit.acknowledgedMissing,
        implicit.acknowledgedExtra,
        { advisory: true }
      );
      if (!gate.canContinue) {
        dispatch({
          type: "saveFailed",
          error: gate.blockers[0] ?? "The purchase order cannot be saved yet.",
        });
        reconciliation.setBlockedAnnouncement(
          `Final Save is blocked. ${gate.blockers.length} ${gate.blockers.length === 1 ? "blocker" : "blockers"}: ${gate.blockers.join("; ")}.`
        );
        const match = document.querySelector<HTMLElement>(
          '[aria-label^="Change quotation match"]'
        );
        if (match !== null) revealIntoView(match);
        return;
      }
      const applied = buildPurchaseOrderUpdate(gate.applied, activeCurrency);
      if (applied.input === null) {
        dispatch({
          type: "saveFailed",
          error: applied.error ?? "The purchase order is incomplete.",
        });
        return;
      }
      setReview(loaded);
      setDocumentConfirmed(false);
      setAssignConfirmation(state.header.confirmationRequested);
      setView("confirm");
    } catch (error) {
      dispatch({
        type: "saveFailed",
        error: errorMessage(error, "The purchase order could not be saved. Try again."),
      });
    } finally {
      setReviewLoading(false);
    }
  };

  // Ticket 02: keeps the shell callbacks fresh without retriggering the
  // report effect above. Assigned every render; the effect reads it.
  shellActionsRef.current = { save, startReview, blockedActivate };

  const finalSave = async (expectedVersion: number, overwrite: boolean) => {
    if (tutorial) {
      onTutorialAction?.();
      return;
    }
    if (review === null) return;
    const comparison = comparePurchaseOrder(state, review.Source, activeCurrency);
    const implicit = decisionsForCurrentValues(comparison);
    const result = buildFinalizeInput(
      state,
      review.Source,
      activeCurrency,
      review.DocumentState,
      implicit.decisions,
      implicit.acknowledgedMissing,
      implicit.acknowledgedExtra,
      documentConfirmed,
      assignConfirmation
    );
    if (result.input === null) {
      dispatch({ type: "saveFailed", error: result.error ?? "The purchase order cannot be saved yet." });
      setView("confirm");
      return;
    }
    const progressStarted = Date.now();
    const waitForProgress = async () => {
      const remaining = 300 - (Date.now() - progressStarted);
      if (remaining > 0) {
        await new Promise((resolve) => setTimeout(resolve, remaining));
      }
    };
    setFinalSaving(true);
    try {
      const saved = await FinalizePurchaseOrder(
        new backend.PurchaseOrderFinalizeInput({
          ...result.input,
          ExpectedVersion: expectedVersion,
          Overwrite: overwrite,
        })
      );
      const outcome = writeOutcome(saved);
      if (outcome.kind === "saved") {
        await waitForProgress();
        dispatch({ type: "saveSucceeded", order: outcome.order, currency: activeCurrency });
        retainPersistedVersion(outcome.order);
        setConflict(null);
        // Round-2 N2: the saved record (and its session) is read-only. Never
        // attempt a session write after success: the server refuses it and
        // the UI would show a false sync banner. Just clear any earlier sync
        // error and report the saved order.
        setSessionBannerError(null);
        onSaved(outcome.order, correcting);
        setReview(null);
        setView("entry");
        return;
      }
      if (outcome.kind === "conflict") {
        setPendingWrite("finalize");
        setConflict(outcome.conflict);
        return;
      }
      if (outcome.kind === "savedRecord") {
        // Someone finalized the record while the review was open. The final
        // save cannot become an overwrite; keep the reviewed working copy and
        // continue as a correction against the version just submitted, because
        // the server's version check passed before its state rule refused.
        dispatch({ type: "saveConflict" });
        setPendingWrite("save");
        setConflict(savedRecordAnswer(expectedVersion));
        return;
      }
      dispatch({
        type: "saveFailed",
        error: "The server answered without a saved record. Try again.",
      });
    } catch (error) {
      dispatch({ type: "saveFailed", error: errorMessage(error, "The purchase order could not be saved. Try again.") });
    } finally {
      setFinalSaving(false);
    }
  };

  const conflictPrompt =
    conflict === null ? null : (
      <PurchaseOrderConflictPrompt
        conflict={conflict}
        overwriting={state.saving || finalSaving}
        savedTransition={!correcting && conflictNeedsCorrection(conflict)}
        onCancel={() => setConflict(null)}
        onCorrectSaved={() => beginSavedCorrection(conflict.CurrentVersion)}
        onOverwrite={() => {
          if (pendingWrite === "finalize") {
            void finalSave(conflict.CurrentVersion, true);
          } else {
            void save(conflict.CurrentVersion, true);
          }
        }}
      />
    );

  // The final-save confirmation reads the same comparison as the editor:
  // every remaining difference is the purchase order's own value (using the
  // quotation value has already removed it), every missing quotation line was
  // left off deliberately, and every extra line was entered deliberately. The
  // inline editor has already asked the only questions that need asking.
  const currentComparison =
    review === null
      ? null
      : comparePurchaseOrder(state, review.Source, activeCurrency);
  const currentDecisions =
    currentComparison === null
      ? null
      : decisionsForCurrentValues(currentComparison);
  const evaluation =
    review === null || currentDecisions === null
      ? null
      : evaluateReview(
          state,
          review.Source,
          activeCurrency,
          currentDecisions.decisions,
          currentDecisions.acknowledgedMissing,
          currentDecisions.acknowledgedExtra,
          { advisory: true }
        );

  // U1: immediate removal keeps review history server-side; focus moves to
  // the next line's description (or Add extra line) and never falls to body.
  const removeLine = (clientKey: string) => {
    const at = state.lines.findIndex((line) => line.clientKey === clientKey);
    if (at === -1) return;
    const target = editorStateRef.current.lines[at + 1];
    dispatch({ type: "lineRemoved", key: state.lines[at]?.key ?? -1 });
    if (target !== undefined) {
      const nextAt = state.lines.findIndex((line) => line.clientKey === target.clientKey);
      setPendingFocus(
        `Description for line ${nextAt === -1 ? at + 1 : nextAt + 1}`
      );
    } else {
      setPendingFocus("Add extra line");
    }
    reconciliation.announce(`Line ${at + 1} removed.`);
  };

  if (view === "confirm" && review !== null && evaluation !== null) {
    // Build the displayed values from the state the confirmation will submit.
    // After the pre-save, that state carries the server's row ids and aliases;
    // a copy built before the save could omit them from the final payload.
    const confirmation = buildPurchaseOrderUpdate(state, activeCurrency);
    if (confirmation.input !== null) {
      return (
        <>
          <PurchaseOrderFinalConfirmationView
            review={review}
            evaluation={evaluation}
            payload={confirmation.input}
            currency={activeCurrency}
            documentConfirmed={documentConfirmed}
            onToggleDocumentConfirmed={() =>
              setDocumentConfirmed((current) => !current)
            }
            assignConfirmation={assignConfirmation}
            onToggleAssignConfirmation={() =>
              setAssignConfirmation((current) => !current)
            }
            onBack={() => setView("entry")}
            onFinalSave={() => void finalSave(state.version, false)}
            saving={finalSaving}
            error={state.error}
          />
          {conflictPrompt}
        </>
      );
    }
  }

  const railCalculation = calculatePurchaseOrder(state, activeCurrency);

  return (
    <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-6">
      {pendingTaxLink !== null ? (
        <Card className="p-4" role="group" aria-label="Tax basis choice">
          <SectionHeading
            title="Tax basis differs from the quotation"
            hint="Choose which basis the linked draft keeps"
          />
          <div className="mt-2 grid gap-2 text-small text-ink-700 sm:grid-cols-2">
            <p>
              <span className="font-medium text-ink-950">PO's basis:</span>{" "}
              {pendingTaxLink.draftLabel}
            </p>
            <p>
              <span className="font-medium text-ink-950">Quotation's basis:</span>{" "}
              {pendingTaxLink.sourceLabel}
            </p>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              variant="primary"
              aria-label="Keep PO's"
              onClick={() => {
                onLinkTaxChoice?.(null);
                const pending = pendingTaxLink;
                setPendingTaxLink(null);
                void startDraftLink(pending.target, "keep");
              }}
            >
              Keep PO's
            </Button>
            <Button
              aria-label="Use quotation's"
              onClick={() => {
                onLinkTaxChoice?.(null);
                const pending = pendingTaxLink;
                setPendingTaxLink(null);
                void startDraftLink(pending.target, "source");
              }}
            >
              Use quotation's
            </Button>
            <Button
              variant="ghost"
              aria-label="Cancel link"
              onClick={() => {
                onLinkTaxChoice?.(null);
                setPendingTaxLink(null);
                setLinkLoading(false);
                onLinkResult?.({ ok: false, error: "Tax basis choice cancelled." });
              }}
            >
              Cancel link
            </Button>
          </div>
        </Card>
      ) : null}
      {linkLoading ? (
        <StatusBanner tone="info">
          <span role="status">Saving the draft and linking the quotation…</span>
        </StatusBanner>
      ) : null}
      {linkError !== null ? (
        <StatusBanner tone="danger">{linkError}</StatusBanner>
      ) : null}
      {reconciliation.status === "error" ? (
        <StatusBanner tone="danger">
          The quotation comparison could not be loaded.{" "}
          {reconciliation.error ?? "Try again."}
        </StatusBanner>
      ) : null}
      {sessionBannerError !== null ? (
        <StatusBanner tone="danger">{sessionBannerError}</StatusBanner>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="@container min-w-0">
        <PurchaseOrderEditorView
          state={state}
          dispatch={dispatch}
          currency={activeCurrency}
          currencyOptions={currencyOptions}
          uomOptions={uomOptions}
          incotermOptions={incotermOptions}
          quoteSource={compareSource}
          quoteLines={compareLines}
          availability={availability}
          onLinkQuotation={onLinkQuotation}
          onSave={() => void save(state.version, false)}
          onCancel={onCancel}
          onFinalSave={() => void startReview()}
          finalSaving={reviewLoading}
          mode={correcting ? "correction" : "draft"}
          correctionReason={reason}
          onCorrectionReasonChange={setReason}
          confirmationNumber={order.ConfirmationNumber ?? ""}
          actionsInShell={actionsInShell}
          tutorialReveal={tutorialReveal}
          tutorial={tutorial}
          onCommitField={(field, explicitValue) => {
            focusedFieldRef.current = field;
            reconciliation.commitField(field, explicitValue, { autoKeep: true });
          }}
          onFocusField={(field) => {
            focusedFieldRef.current = field;
            focusedLineRef.current = null;
          }}
          onFocusLine={(lineKey, field) => {
            focusedFieldRef.current = null;
            focusedLineRef.current = { clientKey: lineKey, field };
          }}
          onRemoveLine={removeLine}
          onAddLine={addLine}
          autoMatchToken={autoMatchToken}
          validationAttempted={validationAttempted}
          onCommitLine={(lineKey, field, explicitRaw) =>
            reconciliation.commitLine(lineKey, field, explicitRaw, {
              autoKeep: true,
            })
          }
          gateUnresolvedCount={finalSaveBlockers.length}
          gateBlockedMessage={
            finalSaveBlockers.length > 0
              ? `${finalSaveBlockers.length} ${finalSaveBlockers.length === 1 ? "thing" : "things"} to fix before Final Save`
              : null
          }
          headerErrors={headerErrors}
          finalSaveBlockers={blockerLinks}
          onBlockedActivate={blockedActivate}
          totalsInRail
          sourcePanelInRail
        />
        </div>
        <aside
          aria-label="Source, totals and customer PO document"
          className="flex flex-col gap-4 lg:sticky lg:top-[88px] lg:max-h-[calc(100dvh-176px)] lg:self-start lg:overflow-y-auto"
        >
          {railCalculation.error !== null ? (
            <StatusBanner tone="danger">{railCalculation.error}</StatusBanner>
          ) : null}
          <PurchaseOrderTotals
            totals={railCalculation.totals}
            currency={activeCurrency}
            ppnBps={state.ppnBps}
            printedTotals={state.printedTotals}
            sourceRevision={state.sourceRevision}
            printedTotalsKnown={state.printedTotalsKnown}
          />
          {state.error !== null ? (
            <StatusBanner tone="danger">{state.error}</StatusBanner>
          ) : null}
          <div role="group" aria-label="Customer PO PDF (optional)" className="grid gap-4">
            <p className="sr-only">Customer PO PDF (optional)</p>
            <PurchaseOrderDocumentPanel
              compact
              purchaseOrderId={state.orderId}
              disabled={state.saving}
              tutorial={tutorial}
              resolvePurchaseOrderId={async () => {
                const outcome = await persistWorkingCopy(false);
                if (outcome.kind === "saved") return outcome.order.ID;
                if (outcome.kind === "conflict") {
                  throw new Error(draftLinkConflictWarning(outcome.conflict));
                }
                if (outcome.kind === "savedRecord") {
                  throw new Error(
                    "This purchase order was saved by someone else; reopen it before attaching the customer PO PDF."
                  );
                }
                throw new Error(outcome.message);
              }}
            />
          </div>
        </aside>
      </div>
      {conflictPrompt}
      <div role="status" aria-live="polite" className="sr-only">
        {reconciliation.announcement}
      </div>
      {reconciliation.blockedAnnouncement !== "" ? (
        <div role="alert" className="sr-only">
          {reconciliation.blockedAnnouncement}
        </div>
      ) : null}
    </div>
  );
}
