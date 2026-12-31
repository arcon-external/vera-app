import { formatHistoryTime, type PurchaseOrderHistoryEntry } from "./poCorrection";
import {
  normalizeSession,
  type PaneFilter,
  type ReconciliationItem,
  type ReconciliationSession,
} from "./poReconciliation";
import type { PurchaseOrderDTO } from "./purchaseOrder";

export interface ReconciliationHistoryRecord {
  Generation: number;
  SourceAvailable: boolean;
  RepairCorrectionID: number | null;
  Session: ReconciliationSession;
}

export interface ReconciliationHistoryRead {
  PurchaseOrderID: number;
  POVersion: number;
  Sessions: ReconciliationHistoryRecord[];
}

export interface ReconciliationHistoryInput {
  PurchaseOrderID?: number;
  POVersion?: number;
  Sessions?: Array<{
    Generation?: number;
    SourceAvailable?: boolean;
    RepairCorrectionID?: number | null;
    Session?: ReconciliationSession;
  }> | null;
}

const EMPTY_SESSION: ReconciliationSession = {
  ID: 0,
  PurchaseOrderID: 0,
  SourceQuotationID: 0,
  SourceRevision: 0,
  POVersion: 0,
  Active: false,
  ReadOnly: true,
  CreatedBy: 0,
  CreatedAt: "",
  UpdatedAt: "",
  LineIdentities: [],
  Items: [],
};

export function normalizeReconciliationHistory(
  input: ReconciliationHistoryInput
): ReconciliationHistoryRead {
  const sessions = (input.Sessions ?? [])
    .map((record) => ({
      Generation: record.Generation ?? 0,
      SourceAvailable: record.SourceAvailable ?? true,
      RepairCorrectionID:
        record.RepairCorrectionID === undefined ? null : record.RepairCorrectionID,
      Session: normalizeSession(record.Session ?? EMPTY_SESSION),
    }))
    .sort(
      (a, b) =>
        b.Generation - a.Generation || b.Session.ID - a.Session.ID
    );
  return {
    PurchaseOrderID: input.PurchaseOrderID ?? 0,
    POVersion: input.POVersion ?? 0,
    Sessions: sessions,
  };
}

export type SavedReconciliationView =
  | { kind: "none" }
  | { kind: "stale" }
  | {
      kind: "ready";
      current: ReconciliationHistoryRecord;
      previous: ReconciliationHistoryRecord[];
    };

export function savedReconciliationView(
  read: ReconciliationHistoryRead,
  orderVersion: number
): SavedReconciliationView {
  if (read.Sessions.length === 0) return { kind: "none" };
  if (read.POVersion !== orderVersion) return { kind: "stale" };
  const current =
    read.Sessions.find((record) => record.Session.Active) ?? read.Sessions[0];
  if (current === undefined) return { kind: "none" };
  return {
    kind: "ready",
    current,
    previous: read.Sessions.filter((record) => record !== current),
  };
}

export interface SavedReconciliationCounts {
  all: number;
  resolved: number;
  unresolved: number;
}

export function savedReconciliationCounts(
  record: ReconciliationHistoryRecord
): SavedReconciliationCounts {
  const items: ReconciliationItem[] = record.Session.Items;
  return {
    all: items.length,
    resolved: items.filter((item) => item.Status === "resolved").length,
    unresolved: items.filter((item) => item.Status === "unresolved").length,
  };
}

export const SAVED_PANE_FILTERS: { id: PaneFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "resolved", label: "Resolved" },
];

export function savedReconciliationContext(
  record: ReconciliationHistoryRecord,
  isCurrent: boolean
): string {
  const prefix = isCurrent ? "Saved session" : "Previous saved session";
  return `${prefix} · revision ${record.Session.SourceRevision} · generation ${record.Generation}`;
}

export function savedSourceLabel(
  record: ReconciliationHistoryRecord,
  order: Pick<PurchaseOrderDTO, "QuotationID" | "QuoteNumber" | "SourceRevision">
): string {
  const matchesCurrentLink =
    record.Session.SourceQuotationID === order.QuotationID &&
    record.Session.SourceRevision === order.SourceRevision;
  const revision = record.Session.SourceRevision;
  if (matchesCurrentLink && order.QuoteNumber.trim() !== "") {
    return `QT-${order.QuoteNumber} · revision ${revision}`;
  }
  return `Quotation ${record.Session.SourceQuotationID} · revision ${revision}`;
}

export function savedSourceDeletedLabel(
  record: ReconciliationHistoryRecord
): string {
  return `Source deleted · Quotation ${record.Session.SourceQuotationID} · revision ${record.Session.SourceRevision}`;
}

export function savedRepairEntry(
  record: ReconciliationHistoryRecord,
  entries: PurchaseOrderHistoryEntry[]
): PurchaseOrderHistoryEntry | null {
  const id = record.RepairCorrectionID;
  if (id === null) return null;
  return (
    entries.find((entry) => entry.ID === id && entry.Kind === "source_repair") ??
    null
  );
}

export interface SavedHistoryRow {
  primary: string;
  secondary: string;
}

export function savedHistoryRow(
  record: ReconciliationHistoryRecord,
  entries: PurchaseOrderHistoryEntry[]
): SavedHistoryRow {
  const counts = savedReconciliationCounts(record);
  const revision = record.Session.SourceRevision;
  const at =
    formatHistoryTime(record.Session.CreatedAt) ||
    formatHistoryTime(record.Session.UpdatedAt);
  const primary = `Revision ${revision} · ${counts.resolved} resolved${
    at === "" ? "" : ` · ${at}`
  }`;
  const repair = savedRepairEntry(record, entries);
  const generation = record.Generation;
  let secondary: string;
  if (repair !== null && repair.Repair !== null && repair.Repair !== undefined) {
    const { PreviousQuoteNumber, PreviousSourceRevision, NewQuoteNumber, NewSourceRevision } =
      repair.Repair;
    secondary = `Source repaired · Quotation ${PreviousQuoteNumber} rev ${PreviousSourceRevision} → Quotation ${NewQuoteNumber} rev ${NewSourceRevision} · generation ${generation}`;
  } else if (!record.SourceAvailable) {
    secondary = `Source deleted · Quotation ${record.Session.SourceQuotationID} · revision ${revision} · generation ${generation}`;
  } else if (record.RepairCorrectionID !== null) {
    secondary = `Source repaired · details in correction history · generation ${generation}`;
  } else {
    secondary = `Quotation ${record.Session.SourceQuotationID} · generation ${generation}`;
  }
  return { primary, secondary };
}

export interface SavedTriggerWords {
  text: string;
  pill: boolean;
  ariaLabel: string;
}

export function savedTriggerState(
  status: "loading" | "error" | "ready" | "none" | "stale"
): SavedTriggerWords {
  if (status === "loading") {
    return {
      text: "Reconciliation · loading",
      pill: false,
      ariaLabel: "Reconciliation, loading. Open panel.",
    };
  }
  if (status === "error" || status === "stale") {
    return {
      text: "Reconciliation · unavailable",
      pill: false,
      ariaLabel: "Reconciliation, failed to load. Open panel.",
    };
  }
  return {
    text: "Reconciliation",
    pill: true,
    ariaLabel: "Reconciliation, read-only. Open panel.",
  };
}
