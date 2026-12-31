import type { backend } from "@backend/models";
import type { CurrencyInfo } from "./format";
import type { POReviewDecisions, PurchaseOrderSourceLineDTO } from "./poFinalize";
import {
  formatQuantityScaled,
  parseDiscountPercent,
  parseQuantityScaled,
  parseUnitPriceMinor,
} from "./purchaseOrder";

export interface ReconciliationHistoryEvent {
  Kind: string;
  SourceLineRef?: string | null;
  POValue: unknown;
  SourceValue: unknown;
  Status: string;
  Resolution?: string | null;
  ActorID: number;
  At: string;
}

export interface ReconciliationLineIdentity {
  Key: string;
  ID?: number | null;
  Removed: boolean;
}

export interface ReconciliationItem {
  Key: string;
  Field: string;
  Kind: string;
  LineKey?: string | null;
  SourceLineRef?: string | null;
  Label: string;
  POValue: unknown;
  SourceValue: unknown;
  Status: string;
  Resolution?: string | null;
  ActorID: number;
  UpdatedAt: string;
  History: ReconciliationHistoryEvent[];
}

export interface ReconciliationSession {
  ID: number;
  PurchaseOrderID: number;
  SourceQuotationID: number;
  SourceRevision: number;
  POVersion: number;
  Active: boolean;
  ReadOnly: boolean;
  CreatedBy: number;
  CreatedAt: string;
  UpdatedAt: string;
  LineIdentities: ReconciliationLineIdentity[];
  Items: ReconciliationItem[];
}

const _sessionFromWails: ReconciliationSession =
  null as unknown as backend.POReconciliationSession;
const _itemFromWails: ReconciliationItem =
  null as unknown as backend.POReconciliationItem;
const _eventFromWails: ReconciliationHistoryEvent =
  null as unknown as backend.POReconciliationHistoryEvent;
const _identityFromWails: ReconciliationLineIdentity =
  null as unknown as backend.POReconciliationLineIdentity;
void [_sessionFromWails, _itemFromWails, _eventFromWails, _identityFromWails];

export function normalizeSession(
  session: ReconciliationSession
): ReconciliationSession {
  const nullish = <T>(value: T | null | undefined): T | null =>
    value === undefined ? null : value;
  return {
    ...session,
    LineIdentities: (session.LineIdentities ?? []).map((identity) => ({
      ...identity,
      ID: nullish(identity.ID),
    })),
    Items: (session.Items ?? []).map((item) => ({
      ...item,
      LineKey: nullish(item.LineKey),
      SourceLineRef: nullish(item.SourceLineRef),
      Resolution: nullish(item.Resolution),
      History: (item.History ?? []).map((event) => ({
        ...event,
        SourceLineRef: nullish(event.SourceLineRef),
        Resolution: nullish(event.Resolution),
      })),
    })),
  };
}

export type HeaderFieldKey =
  | "header:paymentTerms"
  | "header:incoterms";

export interface HeaderFieldDef {
  key: HeaderFieldKey;
  label: string;
  required: boolean;
  kind: "text" | "percent";
}

export const HEADER_FIELDS: Record<HeaderFieldKey, HeaderFieldDef> = {
  "header:paymentTerms": {
    key: "header:paymentTerms",
    label: "Payment terms",
    required: false,
    kind: "text",
  },
  "header:incoterms": {
    key: "header:incoterms",
    label: "Incoterms",
    required: false,
    kind: "text",
  },
};

export type CommitNotice = "empty" | "matched" | null;

export interface CommitInput {
  field: HeaderFieldDef;
  poValue: string;
  sourceValue: string | number;
  existingItem: ReconciliationItem | null;
  actorId: number;
  now: string;
}

export interface CommitResult {
  notice: CommitNotice;
  item: ReconciliationItem | null;
  itemChanged: boolean;
  validationError: string | null;
}

function canonicalText(raw: string): string {
  return raw.trim();
}

function canonicalPercent(raw: string): number | null {
  const text = raw.trim();
  if (text === "") return 0;
  if (!/^\d+$/.test(text)) return null;
  const percent = Number(text);
  if (!Number.isSafeInteger(percent) || percent < 0 || percent > 100) return null;
  return percent;
}

function scalarOf(item: ReconciliationItem): string | number {
  return item.POValue as string | number;
}

function historyEventOf(
  item: ReconciliationItem,
  status: "unresolved" | "resolved",
  resolution: string | null,
  actorId: number,
  now: string
): ReconciliationHistoryEvent {
  return {
    Kind: item.Kind,
    SourceLineRef: item.SourceLineRef,
    POValue: item.POValue,
    SourceValue: item.SourceValue,
    Status: status,
    Resolution: resolution,
    ActorID: actorId,
    At: now,
  };
}

export function resolveKept(
  item: ReconciliationItem,
  actorId: number,
  now: string
): ReconciliationItem {
  if (item.Status !== "unresolved") return item;
  return {
    ...item,
    Status: "resolved",
    Resolution: "kept_po",
    ActorID: actorId,
    UpdatedAt: now,
    History: [
      ...item.History,
      historyEventOf(item, "resolved", "kept_po", actorId, now),
    ],
  };
}

export function commitHeaderField(input: CommitInput): CommitResult {
  const { field, existingItem, actorId, now } = input;

  if (field.kind === "percent") {
    const percent = canonicalPercent(input.poValue);
    if (percent === null) {
      return {
        notice: null,
        item: null,
        itemChanged: false,
        validationError: `${field.label} must be between 0 and 100.`,
      };
    }
    const sourcePercent =
      typeof input.sourceValue === "number"
        ? input.sourceValue
        : canonicalPercent(String(input.sourceValue));
    if (sourcePercent === null) {
      return {
        notice: null,
        item: null,
        itemChanged: false,
        validationError: `${field.label} must be between 0 and 100.`,
      };
    }
    return commitCanonical(field, percent, sourcePercent, existingItem, actorId, now);
  }

  const poText = canonicalText(input.poValue);
  const sourceText = canonicalText(String(input.sourceValue ?? ""));
  if (poText === "" && field.required) {
    return { notice: "empty", item: null, itemChanged: false, validationError: null };
  }
  return commitCanonical(field, poText, sourceText, existingItem, actorId, now);
}

function commitCanonical(
  field: HeaderFieldDef,
  poValue: string | number,
  sourceValue: string | number,
  existingItem: ReconciliationItem | null,
  actorId: number,
  now: string
): CommitResult {
  const idle = { validationError: null };
  if (poValue === sourceValue) {
    if (existingItem === null) {
      return { notice: "matched", item: null, itemChanged: false, ...idle };
    }
    if (scalarOf(existingItem) === poValue && existingItem.Status === "resolved") {
      return { notice: null, item: existingItem, itemChanged: false, ...idle };
    }
    const resolved: ReconciliationItem = {
      ...existingItem,
      POValue: poValue,
      SourceValue: sourceValue,
      Status: "resolved",
      Resolution: "values_now_match",
      ActorID: actorId,
      UpdatedAt: now,
      History: [
        ...existingItem.History,
        historyEventOf(
          { ...existingItem, POValue: poValue, SourceValue: sourceValue },
          "resolved",
          "values_now_match",
          actorId,
          now
        ),
      ],
    };
    return { notice: null, item: resolved, itemChanged: true, ...idle };
  }

  if (existingItem === null) {
    const created: ReconciliationItem = {
      Key: field.key,
      Field: field.key,
      Kind: "difference",
      LineKey: null,
      SourceLineRef: null,
      Label: field.label,
      POValue: poValue,
      SourceValue: sourceValue,
      Status: "unresolved",
      Resolution: null,
      ActorID: actorId,
      UpdatedAt: now,
      History: [],
    };
    return { notice: null, item: created, itemChanged: true, ...idle };
  }

  if (existingItem.Status === "unresolved" && scalarOf(existingItem) === poValue) {
    return { notice: null, item: existingItem, itemChanged: false, ...idle };
  }
  const reopened: ReconciliationItem = {
    ...existingItem,
    POValue: poValue,
    SourceValue: sourceValue,
    Status: "unresolved",
    Resolution: null,
    ActorID: actorId,
    UpdatedAt: now,
  };
  return { notice: null, item: reopened, itemChanged: true, ...idle };
}

export function applyKeepResolution(
  item: ReconciliationItem,
  actorId: number,
  now: string
): ReconciliationItem {
  return {
    ...item,
    Status: "resolved",
    Resolution: "kept_po",
    ActorID: actorId,
    UpdatedAt: now,
    History: [
      ...item.History,
      historyEventOf(item, "resolved", "kept_po", actorId, now),
    ],
  };
}

export function applyUseResolution(
  item: ReconciliationItem,
  actorId: number,
  now: string
): { item: ReconciliationItem; value: string | number } {
  return {
    item: {
      ...item,
      Status: "resolved",
      Resolution: "used_quotation",
      ActorID: actorId,
      UpdatedAt: now,
      History: [
        ...item.History,
        historyEventOf(item, "resolved", "used_quotation", actorId, now),
      ],
    },
    value: item.SourceValue as string | number,
  };
}

export function isHeaderItem(item: ReconciliationItem): boolean {
  return item.Field === "header:paymentTerms" || item.Field === "header:incoterms";
}

export function countUnresolvedHeaderItems(items: ReconciliationItem[]): number {
  return items.filter((item) => isHeaderItem(item) && item.Status === "unresolved")
    .length;
}

export type PaneFilter = "all" | "unresolved" | "resolved";

export interface LatestNotice {
  field: string;
  label: string;
  kind: "empty" | "matched";
}

export interface ReconciliationSourceValues {
  paymentTerms: string;
  incoterms: string;
}

function updatedAtOf(item: ReconciliationItem): string {
  return typeof item.UpdatedAt === "string" ? item.UpdatedAt : "";
}

export function orderPaneItems(
  items: ReconciliationItem[],
  filter: PaneFilter
): ReconciliationItem[] {
  const visible =
    filter === "all" ? items : items.filter((item) => item.Status === filter);
  const byRecency = (a: ReconciliationItem, b: ReconciliationItem) =>
    updatedAtOf(b).localeCompare(updatedAtOf(a));
  return [
    ...visible.filter((item) => item.Status === "unresolved").sort(byRecency),
    ...visible.filter((item) => item.Status === "resolved").sort(byRecency),
  ];
}

export function paneFilterCounts(items: ReconciliationItem[]): {
  all: number;
  unresolved: number;
  resolved: number;
} {
  return {
    all: items.length,
    unresolved: items.filter((item) => item.Status === "unresolved").length,
    resolved: items.filter((item) => item.Status === "resolved").length,
  };
}

export interface HeaderSourceValues {
  PaymentTerms: string;
  Incoterms: string;
}

export interface HeaderCurrentValues {
  paymentTerms: string;
  incoterms: string;
}

export function prefillDecisionsFromSession(
  items: ReconciliationItem[],
  current: HeaderCurrentValues,
  source: HeaderSourceValues
): POReviewDecisions {
  const decisions: POReviewDecisions = {};
  const currentByKey: Record<HeaderFieldKey, string | number> = {
    "header:paymentTerms": canonicalText(current.paymentTerms),
    "header:incoterms": canonicalText(current.incoterms),
  };
  const sourceByKey: Record<HeaderFieldKey, string | number> = {
    "header:paymentTerms": canonicalText(source.PaymentTerms),
    "header:incoterms": canonicalText(source.Incoterms),
  };
  for (const item of items) {
    if (item.Field !== "header:paymentTerms" && item.Field !== "header:incoterms") {
      continue;
    }
    if (item.Status !== "resolved") continue;
    const key = item.Field as HeaderFieldKey;
    if (item.Resolution === "kept_po") {
      if (scalarOf(item) !== currentByKey[key]) continue;
      if ((item.SourceValue as string | number) !== sourceByKey[key]) continue;
      if (currentByKey[key] === sourceByKey[key]) continue;
      decisions[key] = "po";
    } else if (item.Resolution === "used_quotation") {
      if (scalarOf(item) !== currentByKey[key]) continue;
      if ((item.SourceValue as string | number) !== sourceByKey[key]) continue;
      if (currentByKey[key] === sourceByKey[key]) continue;
      decisions[key] = "quotation";
    }
  }
  return decisions;
}

export function emptyLocalSession(options: {
  purchaseOrderId: number;
  sourceQuotationId: number;
  sourceRevision: number;
  poVersion: number;
}): ReconciliationSession {
  return {
    ID: 0,
    PurchaseOrderID: options.purchaseOrderId,
    SourceQuotationID: options.sourceQuotationId,
    SourceRevision: options.sourceRevision,
    POVersion: options.poVersion,
    Active: true,
    ReadOnly: false,
    CreatedBy: 0,
    CreatedAt: "",
    UpdatedAt: "",
    LineIdentities: [],
    Items: [],
  } as ReconciliationSession;
}
