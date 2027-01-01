import {
  evaluateReview,
  type POReviewChoice,
  type POReviewDecisions,
  type PurchaseOrderReviewDTO,
} from "./poFinalize";
import {
  buildPurchaseOrderUpdate,
  sourceStateOf,
  trimAdjustmentReason,
  type PurchaseOrderAggregateGroupInput,
  type PurchaseOrderDTO,
  type PurchaseOrderEditorState,
  type PurchaseOrderItemInput,
} from "./purchaseOrder";
import type { CurrencyInfo } from "./format";
import { conflictActorName, formatHistoryTime, type PurchaseOrderConflictDTO } from "./poCorrection";
import { lateValidityNoteError } from "./poLateValidity";

export const MAX_REPAIR_REASON_LENGTH = 500;

export function repairReasonError(value: string): string | null {
  const reason = trimAdjustmentReason(value);
  if (reason === "") {
    return "A source repair needs a reason.";
  }
  if (Array.from(reason).length > MAX_REPAIR_REASON_LENGTH) {
    return `A source repair reason must be ${MAX_REPAIR_REASON_LENGTH} characters or fewer.`;
  }
  return null;
}

export function trimRepairReason(value: string): string {
  return trimAdjustmentReason(value);
}

export function canRepairSource(order: PurchaseOrderDTO, isAdmin: boolean): boolean {
  return isAdmin && order.State === "saved";
}

export function sourceRepairActionLabel(order: PurchaseOrderDTO): string {
  return order.SourceMissing === true ? "Link Quotation" : "Repair source link";
}

export function sourceReferenceLabel(order: PurchaseOrderDTO): string {
  if (sourceStateOf(order) === "never") {
    return "no quotation linked";
  }
  const link = `quotation ${order.QuoteNumber} revision ${order.SourceRevision}`;
  return order.SourceMissing === true ? `former ${link}` : link;
}

export interface PurchaseOrderSourceRepairInput {
  ID: number;
  TargetQuotationID: number;
  TargetRevisionNumber: number;
  BillingAddress: string;
  DeliveryAddress: string;
  ShipToCode: string;
  ContactEmail: string;
  ContactPhone: string;
  PONumber: string;
  PODate: string;
  ReceivedDate: string;
  RequestedDeliveryDate: string;
  Incoterms: string;
  PaymentTerms: string;
  AdjustmentReason: string;
  Reason: string;
  Items: PurchaseOrderItemInput[];
  AggregateGroups: PurchaseOrderAggregateGroupInput[];
  Decisions: Array<{ Key: string; Choice: POReviewChoice }>;
  AcknowledgedMissing: string[];
  AcknowledgedExtra: number[];
  DiscountPercent: number;
  AdjustmentMinor: number;
  ExpectedVersion: number;
  AcceptPastValidity?: boolean;
  LateValidityNote?: string;
}

function sourceLabelOf(line: { LineLabel: string; QuotationItemNo: number; QuotationSubNo?: number | null }): string {
  if (line.LineLabel !== "") return line.LineLabel;
  return line.QuotationSubNo === null || line.QuotationSubNo === undefined
    ? String(line.QuotationItemNo)
    : `${line.QuotationItemNo}.${line.QuotationSubNo}`;
}

export interface RepairLateValidityAcceptance {
  acceptPastValidity?: boolean;
  lateValidityNote?: string;
}

export function buildSourceRepairInput(
  state: PurchaseOrderEditorState,
  review: PurchaseOrderReviewDTO,
  currency: CurrencyInfo,
  decisions: POReviewDecisions,
  acknowledgedMissing: string[],
  acknowledgedExtra: number[],
  reason: string,
  lateValidity?: RepairLateValidityAcceptance
): { input: PurchaseOrderSourceRepairInput | null; error: string | null } {
  const reasonError = repairReasonError(reason);
  if (reasonError !== null) {
    return { input: null, error: reasonError };
  }
  const acceptingLateValidity = lateValidity?.acceptPastValidity === true;
  const lateValidityNote = lateValidity?.lateValidityNote ?? "";
  if (acceptingLateValidity) {
    const noteError = lateValidityNoteError(lateValidityNote);
    if (noteError !== null) {
      return { input: null, error: noteError };
    }
  }
  const evaluation = evaluateReview(
    state,
    review.Source,
    currency,
    decisions,
    acknowledgedMissing,
    acknowledgedExtra
  );
  if (!evaluation.canContinue) {
    return {
      input: null,
      error: evaluation.blockers[0] ?? "Resolve every difference before repairing the source.",
    };
  }
  const update = buildPurchaseOrderUpdate(evaluation.applied, currency);
  if (update.input === null) {
    return { input: null, error: update.error ?? "The purchase order is incomplete." };
  }
  return {
    input: {
      ...update.input,
      ID: state.orderId,
      TargetQuotationID: review.Source.QuotationID,
      TargetRevisionNumber: review.Source.RevisionNumber,
      Reason: trimRepairReason(reason),
      Decisions: evaluation.comparison.differences.map((difference) => ({
        Key: difference.key,
        Choice: decisions[difference.key]!,
      })),
      AcknowledgedMissing: evaluation.comparison.missing.map(sourceLabelOf),
      AcknowledgedExtra: [...evaluation.comparison.extraLineNumbers],
      ExpectedVersion: state.version,
      ...(acceptingLateValidity
        ? {
            AcceptPastValidity: true,
            LateValidityNote: lateValidityNote.trim(),
          }
        : {}),
    },
    error: null,
  };
}

export function repairConflictWarning(conflict: PurchaseOrderConflictDTO): string {
  const time = formatHistoryTime(conflict.UpdatedAt);
  return `${conflictActorName(conflict)} saved version ${conflict.CurrentVersion}${
    time === "" ? "" : ` at ${time}`
  }. The repair was not applied; reload the purchase order and review the new source again.`;
}

export interface SourceRepairSummaryInput {
  PreviousQuoteNumber: string;
  PreviousSourceRevision: number;
  PreviousCustomerName: string;
  NewQuoteNumber: string;
  NewSourceRevision: number;
  NewCustomerName: string;
}

export function sourceRepairSummary(repair: SourceRepairSummaryInput): string {
  const link = `Quotation ${repair.PreviousQuoteNumber} · revision ${repair.PreviousSourceRevision} → Quotation ${repair.NewQuoteNumber} · revision ${repair.NewSourceRevision}`;
  if (repair.PreviousCustomerName === repair.NewCustomerName) {
    return link;
  }
  return `${link} · customer ${repair.PreviousCustomerName} → ${repair.NewCustomerName}`;
}

export function sourceRepairChoiceLabel(choice: string): string {
  return choice === "quotation" ? "Used Quotation" : "Kept PO entry";
}
