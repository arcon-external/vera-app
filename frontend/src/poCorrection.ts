import { trimAdjustmentReason, type PurchaseOrderDTO } from "./purchaseOrder";

export interface PurchaseOrderConflictDTO {
  CurrentState: string;
  UpdatedByName: string;
  UpdatedAt: string;
  CurrentVersion: number;
  UpdatedBy: number;
}

export interface PurchaseOrderExpiredDTO {
  ValidUntil: string;
  DaysPastValidity: number;
}

export interface PurchaseOrderWriteResultDTO {
  Order?: PurchaseOrderDTO | null;
  Conflict?: PurchaseOrderConflictDTO | null;
  Expired?: PurchaseOrderExpiredDTO | null;
  SavedRecord?: boolean | null;
}

export interface PurchaseOrderHistoryItem {
  LineNumber: number;
  Description: string;
  QuantityScaled: number;
  UoM: string;
  UnitPriceMinor: number;
  DiscountMinor: number;
  NetMinor: number;
  AggregateGroupOrder?: number;
}

export interface PurchaseOrderHistoryGroup {
  DisplayOrder: number;
  Title: string;
  OrderedQuantityScaled: number;
  OrderedUoM: string;
  ShowChildrenToCustomer: boolean;
}

export type PurchaseOrderHistoryLineRow =
  | { kind: "group"; group: PurchaseOrderHistoryGroup }
  | { kind: "item"; item: PurchaseOrderHistoryItem };

export interface PurchaseOrderHistoryEntry {
  ID: number;
  UUID: string;
  Kind: string;
  State: string;
  Reason: string;
  SourceMissing?: boolean;
  ActorName: string;
  CreatedAt: string;
  QuoteNumber: string;
  CustomerName: string;
  SourceRevision: number;
  Currency: string;
  TaxZone: string;
  TaxCategory: string;
  BusinessCategory?: string;
  BillingAddress: string;
  DeliveryAddress: string;
  ShipToCode: string;
  ContactEmail: string;
  ContactPhone: string;
  PONumber: string;
  PODate?: string | null;
  ReceivedDate: string;
  RequestedDeliveryDate?: string | null;
  PaymentTerms: string;
  Incoterms: string;
  AdjustmentReason: string;
  PreviousVersion: number;
  ResultingVersion: number;
  DiscountPercent: number;
  SubtotalMinor: number;
  DiscountMinor: number;
  PpnBps: number;
  PpnMinor: number;
  AdjustmentMinor: number;
  GrandTotalMinor: number;
  Attachment?: { Version: number; SHA256: string; Filename: string } | null;
  Repair?: {
    PreviousQuoteNumber: string;
    PreviousSourceRevision: number;
    PreviousCustomerName: string;
    NewQuoteNumber: string;
    NewSourceRevision: number;
    NewCustomerName: string;
    Decisions?: Array<{ Key: string; Choice: string }>;
  } | null;
  Items: PurchaseOrderHistoryItem[];
  Groups?: PurchaseOrderHistoryGroup[];
}

export function historyLineRows(
  entry: Pick<PurchaseOrderHistoryEntry, "Items" | "Groups">
): PurchaseOrderHistoryLineRow[] {
  const groups = entry.Groups ?? [];
  if (groups.length === 0) {
    return entry.Items.map((item) => ({ kind: "item", item }));
  }
  const groupsByOrder = new Map(groups.map((group) => [group.DisplayOrder, group]));
  const emitted = new Set<number>();
  const rows: PurchaseOrderHistoryLineRow[] = [];
  for (const item of entry.Items) {
    const order = item.AggregateGroupOrder ?? 0;
    if (order !== 0 && !emitted.has(order)) {
      const group = groupsByOrder.get(order);
      if (group !== undefined) {
        rows.push({ kind: "group", group });
        emitted.add(order);
      }
    }
    rows.push({ kind: "item", item });
  }
  return rows;
}

export type PurchaseOrderWriteOutcome =
  | { kind: "saved"; order: PurchaseOrderDTO }
  | { kind: "conflict"; conflict: PurchaseOrderConflictDTO }
  | { kind: "expired"; expired: PurchaseOrderExpiredDTO }
  | { kind: "savedRecord" }
  | { kind: "empty" };

export function writeOutcome(result: PurchaseOrderWriteResultDTO): PurchaseOrderWriteOutcome {
  if (result.Order) return { kind: "saved", order: result.Order };
  if (result.Conflict) return { kind: "conflict", conflict: result.Conflict };
  if (result.Expired) return { kind: "expired", expired: result.Expired };
  if (result.SavedRecord === true) return { kind: "savedRecord" };
  return { kind: "empty" };
}

export const MAX_CORRECTION_REASON_LENGTH = 500;

export function trimCorrectionReason(value: string): string {
  return trimAdjustmentReason(value);
}

export function correctionReasonError(value: string): string | null {
  const reason = trimCorrectionReason(value);
  if (reason === "") {
    return "A correction needs a reason.";
  }
  if (Array.from(reason).length > MAX_CORRECTION_REASON_LENGTH) {
    return `A correction reason must be ${MAX_CORRECTION_REASON_LENGTH} characters or fewer.`;
  }
  return null;
}

export function conflictActorName(conflict: PurchaseOrderConflictDTO): string {
  const name = conflict.UpdatedByName.trim();
  return name === "" ? "Someone else" : name;
}

export function formatHistoryTime(iso: string): string {
  const text = iso.trim();
  if (text === "") return "";
  const match =
    /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.exec(text);
  if (match === null) return text;
  return `${match[1]} ${match[2]} ${match[3] === "Z" ? "UTC" : match[3]}`;
}

export function conflictNeedsCorrection(conflict: PurchaseOrderConflictDTO): boolean {
  return conflict.CurrentState !== "draft";
}

export function conflictWarning(
  conflict: PurchaseOrderConflictDTO,
  savedTransition = false
): string {
  const time = formatHistoryTime(conflict.UpdatedAt);
  const saved = `${conflictActorName(conflict)} saved version ${conflict.CurrentVersion}${
    time === "" ? "" : ` at ${time}`
  }.`;
  if (savedTransition) {
    return `${saved} A saved record cannot be overwritten as a draft. Correcting it keeps everything you have typed and requires a reason.`;
  }
  return `${saved} Overwriting applies your changes and keeps the previous version in the history.`;
}

export function correctionKindLabel(kind: string): string {
  if (kind === "draft_overwrite") return "Draft overwritten";
  if (kind === "source_repair") return "Source repaired";
  return "Correction";
}

export function attachmentReferenceLabel(
  attachment: { Version: number; SHA256: string; Filename: string } | null | undefined
): string {
  if (attachment === null || attachment === undefined) {
    return "No customer PO PDF was attached at that moment.";
  }
  const filename = attachment.Filename.trim() === "" ? "customer-po.pdf" : attachment.Filename;
  const digest = attachment.SHA256.length > 12 ? `${attachment.SHA256.slice(0, 12)}…` : attachment.SHA256;
  return `Customer PO PDF v${attachment.Version} · ${filename} · sha256 ${digest}`;
}

export function canCorrectPurchaseOrder(order: PurchaseOrderDTO): boolean {
  return order.State === "saved";
}
