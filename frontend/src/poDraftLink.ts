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

export interface PurchaseOrderLinkTaxPrompt {
  draftLabel: string;
  sourceLabel: string;
  onChoose: (choice: "keep" | "source") => void;
  onCancel: () => void;
}

export type PurchaseOrderDraftTaxChoice = "" | "keep" | "source";

export interface PurchaseOrderDraftTaxBasisDTO {
  TaxZone: string;
  TaxType: string;
  ServiceCategory: string;
  TaxCategory: string;
  PpnBps: number;
}

export interface PurchaseOrderDraftLinkPreviewDTO {
  Order: PurchaseOrderDTO;
  Source: PurchaseOrderSourceDTO;
  DocumentState: string;
  DraftTax: PurchaseOrderDraftTaxBasisDTO;
  SourceTax: PurchaseOrderDraftTaxBasisDTO;
  TaxChoiceRequired: boolean;
  PastValidity?: boolean;
  ValidUntil?: string | null;
  DaysPastValidity?: number;
}

export interface PurchaseOrderDraftLinkInput {
  ID: number;
  ExpectedVersion: number;
  TargetQuotationID: number;
  TargetRevisionNumber: number;
  Decisions: Array<{ Key: string; Choice: POReviewChoice }>;
  AcknowledgedMissing: string[];
  AcknowledgedExtra: number[];
  TaxChoice: string;
  AcceptPastValidity?: boolean;
  LateValidityNote?: string;
}

export interface PurchaseOrderDraftLinkReviewDTO {
  Order: PurchaseOrderDTO;
  Source: PurchaseOrderSourceDTO;
  DocumentState: string;
  DraftTax: PurchaseOrderDraftTaxBasisDTO;
  SourceTax: PurchaseOrderDraftTaxBasisDTO;
  TaxChoiceRequired: boolean;
  PastValidity?: boolean;
  ValidUntil?: string | null;
  DaysPastValidity?: number;
}

export function formatPpnBps(bps: number): string {
  const percent = bps / 100;
  return `${Number.isInteger(percent) ? percent : percent.toFixed(2)}%`;
}

export function draftTaxBasisLabel(basis: PurchaseOrderDraftTaxBasisDTO): string {
  const parts = [basis.TaxZone, basis.TaxType, basis.ServiceCategory]
    .map((part) => part.trim())
    .filter((part) => part !== "");
  const ppn = ppnLabel(basis);
  return parts.length === 0 ? ppn : `${parts.join(" / ")} · ${ppn}`;
}

export function ppnLabel(basis: PurchaseOrderDraftTaxBasisDTO): string {
  return basis.PpnBps > 0 ? `${formatPpnBps(basis.PpnBps)} PPN` : "no PPN";
}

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

export function draftLinkTaxChoiceFor(
  taxChoiceRequired: boolean,
  basisTouched: boolean
): PurchaseOrderDraftTaxChoice | null {
  if (!taxChoiceRequired) return "keep";
  return basisTouched ? null : "source";
}

export function draftLinkRefusalMessage(message: string): string {
  if (/closed/i.test(message)) return "This quotation is closed";
  if (/quotation_expired|validity date|quotation expired/i.test(message)) {
    return "This quotation has passed its validity date";
  }
  return message;
}

export function draftLinkBasisLabel(basis: PurchaseOrderDraftTaxBasisDTO): string {
  return draftTaxBasisLabel(basis);
}

export interface DraftLinkPlan {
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

export function draftLinkConflictWarning(conflict: PurchaseOrderConflictDTO): string {
  const time = formatHistoryTime(conflict.UpdatedAt);
  return `${conflictActorName(conflict)} saved version ${conflict.CurrentVersion}${
    time === "" ? "" : ` at ${time}`
  }. The link was not applied; review the draft again.`;
}
