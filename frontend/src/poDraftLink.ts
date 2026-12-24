// Issue #497: the Staff draft link's pure decisions, separated from the editor.
//
// A link starts from the draft's entered values and compares them with the
// candidate revision. There is no link review page: the editor saves, links
// and shows the quotation values inline (#590). Everything here is pure: the
// tax choice the server will require, the currency remedy wording, the exact
// payload the binding sends, and the stale-version sentence. The comparison,
// matching and choice application are the existing finalize implementation,
// not a second one.

import { conflictActorName, formatHistoryTime, type PurchaseOrderConflictDTO } from "./poCorrection";
import type { CurrencyInfo } from "./format";
import {
  evaluateReview,
  sourceLabel,
  type POReviewChoice,
  type POReviewDecisions,
  type PurchaseOrderSourceDTO,
} from "./poFinalize";
import {
  buildPurchaseOrderUpdate,
  type PurchaseOrderDTO,
  type PurchaseOrderEditorState,
  type PurchaseOrderSourceState,
  type PurchaseOrderUpdateInput,
} from "./purchaseOrder";

/** The inline tax-basis choice when a touched draft's basis differs from the
 * quotation revision it is about to link. */
export interface PurchaseOrderLinkTaxPrompt {
  draftLabel: string;
  sourceLabel: string;
  onChoose: (choice: "keep" | "source") => void;
  onCancel: () => void;
}

/** The explicit tax-basis choice a link may need. */
export type PurchaseOrderDraftTaxChoice = "" | "keep" | "source";

/** One side of the link's tax decision, as the server reports it. */
export interface PurchaseOrderDraftTaxBasisDTO {
  TaxZone: string;
  TaxType: string;
  ServiceCategory: string;
  TaxCategory: string;
  PpnBps: number;
}

/**
 * The link preview: the same record/source/document shape a final save reads,
 * plus the two tax bases and whether a keep/source choice is required.
 */
export interface PurchaseOrderDraftLinkPreviewDTO {
  Order: PurchaseOrderDTO;
  Source: PurchaseOrderSourceDTO;
  DocumentState: string;
  DraftTax: PurchaseOrderDraftTaxBasisDTO;
  SourceTax: PurchaseOrderDraftTaxBasisDTO;
  TaxChoiceRequired: boolean;
}

/** The link payload the desktop binding sends, as the Go input names it. */
export interface PurchaseOrderDraftLinkInput {
  ID: number;
  ExpectedVersion: number;
  TargetQuotationID: number;
  TargetRevisionNumber: number;
  Decisions: Array<{ Key: string; Choice: POReviewChoice }>;
  AcknowledgedMissing: string[];
  AcknowledgedExtra: number[];
  TaxChoice: string;
}

/** "11%" for 1100 bps, "1.75%" for 175 bps. */
export function formatPpnBps(bps: number): string {
  const percent = bps / 100;
  return `${Number.isInteger(percent) ? percent : percent.toFixed(2)}%`;
}

/** One readable tax basis: "NonFTZ / Goods · 11% PPN". */
export function draftTaxBasisLabel(basis: PurchaseOrderDraftTaxBasisDTO): string {
  const parts = [basis.TaxZone, basis.TaxType, basis.ServiceCategory]
    .map((part) => part.trim())
    .filter((part) => part !== "");
  const ppn = ppnLabel(basis);
  return parts.length === 0 ? ppn : `${parts.join(" / ")} · ${ppn}`;
}

/** The PPN side of a tax basis: "11% PPN" or "no PPN". */
export function ppnLabel(basis: PurchaseOrderDraftTaxBasisDTO): string {
  return basis.PpnBps > 0 ? `${formatPpnBps(basis.PpnBps)} PPN` : "no PPN";
}

/**
 * The tax rule the server enforces: a choice is required exactly when the two
 * bases differ, and an unknown choice is never sent.
 */
export function draftLinkTaxChoiceError(
  review: PurchaseOrderDraftLinkPreviewDTO,
  choice: PurchaseOrderDraftTaxChoice
): string | null {
  if (choice !== "" && choice !== "keep" && choice !== "source") {
    return "Choose whether to keep the draft's tax basis or use the quotation's.";
  }
  if (review.TaxChoiceRequired && choice === "") {
    return "Choose whether to keep this purchase order's tax basis or use the quotation revision's.";
  }
  return null;
}

/**
 * What staff do about a currency mismatch. A never- or formerly-linked draft is
 * still before a link and can be edited; a live draft is frozen, so its remedy
 * is choosing a revision in its own currency. Neither path converts an amount.
 */
export function draftLinkCurrencyRemedy(
  sourceState: PurchaseOrderSourceState,
  draftCurrency: string,
  sourceCurrency: string
): string {
  if (draftCurrency === sourceCurrency) return "";
  if (sourceState !== "live") {
    return `This draft is in ${draftCurrency}; the quotation is in ${sourceCurrency}. Change the draft currency to ${sourceCurrency} in the editor's Source basis card, then link again. Amounts are never converted.`;
  }
  return `This draft is fixed in ${draftCurrency}; the quotation is in ${sourceCurrency}. Choose a quotation in ${draftCurrency}. Amounts are never converted.`;
}

/** The differences the review decided, in the payload's shape. Undecided
 * advisory differences are omitted rather than sent as undefined. */
function draftLinkDecisions(
  differences: Array<{ key: string }>,
  decisions: POReviewDecisions
): Array<{ Key: string; Choice: POReviewChoice }> {
  const result: Array<{ Key: string; Choice: POReviewChoice }> = [];
  for (const difference of differences) {
    const choice = decisions[difference.key];
    if (choice === undefined) continue;
    result.push({ Key: difference.key, Choice: choice });
  }
  return result;
}

/**
 * What staff do about a differing tax basis. If the quotation matches the
 * draft's basis no choice is needed; an untouched draft adopts the source
 * basis, while a basis staff edited is kept and asks for the inline choice.
 */
export function draftLinkTaxChoiceFor(
  taxChoiceRequired: boolean,
  basisTouched: boolean
): PurchaseOrderDraftTaxChoice | null {
  if (!taxChoiceRequired) return "keep";
  return basisTouched ? null : "source";
}

/** Plain words for a link refusal: a closed quotation or a fully bought one. */
export function draftLinkRefusalMessage(message: string): string {
  if (/closed/i.test(message)) return "This quotation is closed";
  if (/bought|no remaining quantity/i.test(message)) {
    return "Every item on this revision is already bought";
  }
  return message;
}

/** One readable tax basis side for the inline choice: "FTZ / Goods". */
export function draftLinkBasisLabel(basis: PurchaseOrderDraftTaxBasisDTO): string {
  return draftTaxBasisLabel(basis);
}

/**
 * Builds the link payload. The draft save is performed by the caller before
 * this request, so the payload states only the exact pair, resolved advisory
 * decisions and the tax choice; the misleading unused update field is gone.
 */
export interface DraftLinkPlan {
  /** The link request that becomes authoritative after the draft save. */
  input: PurchaseOrderDraftLinkInput | null;
  error: string | null;
}

export function planDraftLink(
  state: PurchaseOrderEditorState,
  review: PurchaseOrderDraftLinkPreviewDTO,
  currency: CurrencyInfo,
  decisions: POReviewDecisions,
  acknowledgedMissing: string[],
  acknowledgedExtra: number[],
  taxChoice: PurchaseOrderDraftTaxChoice
): DraftLinkPlan {
  const evaluation = evaluateReview(
    state,
    review.Source,
    currency,
    decisions,
    acknowledgedMissing,
    acknowledgedExtra,
    { advisory: true }
  );
  if (!evaluation.canContinue) {
    return {
      input: null,
      error: evaluation.blockers[0] ?? "Resolve the blocking errors before linking the source.",
    };
  }
  const taxError = draftLinkTaxChoiceError(review, taxChoice);
  if (taxError !== null) {
    return { input: null, error: taxError };
  }
  const update = buildPurchaseOrderUpdate(evaluation.applied, currency);
  if (update.input === null) {
    return { input: null, error: update.error ?? "The purchase order is incomplete." };
  }
  return {
    input: {
      ID: evaluation.applied.orderId,
      ExpectedVersion: evaluation.applied.version,
      TargetQuotationID: review.Source.QuotationID,
      TargetRevisionNumber: review.Source.RevisionNumber,
      Decisions: draftLinkDecisions(evaluation.comparison.differences, decisions),
      AcknowledgedMissing: evaluation.comparison.missing.map(sourceLabel),
      AcknowledgedExtra: [...evaluation.comparison.extraLineNumbers],
      TaxChoice: review.TaxChoiceRequired ? taxChoice : "keep",
    },
    error: null,
  };
}

/**
 * The link's stale-version sentence. Like a repair, there is no overwrite here:
 * a moved record means reviewing the draft again, because the link is what
 * makes identity authoritative.
 */
export function draftLinkConflictWarning(conflict: PurchaseOrderConflictDTO): string {
  const time = formatHistoryTime(conflict.UpdatedAt);
  return `${conflictActorName(conflict)} saved version ${conflict.CurrentVersion}${
    time === "" ? "" : ` at ${time}`
  }. The link was not applied; review the draft again.`;
}
