import type { DetailsState } from "./components/DetailsPanel";
import type { EditorItem, EditorSubItem } from "./components/ItemEditor";
import type { backend } from "@backend/models";

export interface DraftPayload {
  items: EditorItem[];
  details: DetailsState;
  customerId: number;
}

export type LoadedDraft = backend.DraftDTO;

export type DraftSummaryDTO = backend.DraftSummaryDTO;

export const DEFAULT_CURRENCY_CODE = "IDR";

export function normalizeCurrencyCode(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_CURRENCY_CODE;
  const code = value.trim().toUpperCase();
  return code === "" ? DEFAULT_CURRENCY_CODE : code;
}

export type EditCurrencySource =
  | { kind: "draft"; name: string }
  | { kind: "revision"; quoteNumber: string; revision: number };

export function currencyEditBlockMessage(
  storedCurrency: unknown,
  liveCurrency: unknown,
  source: EditCurrencySource
): string | null {
  const stored = normalizeCurrencyCode(storedCurrency);
  const live = normalizeCurrencyCode(liveCurrency);
  if (stored === live) return null;
  const remedy = `Switch the company currency back to ${stored} to edit it.`;
  if (source.kind === "draft") {
    const name = source.name.trim() === "" ? "This draft" : `Draft "${source.name.trim()}"`;
    return (
      `${name} was saved in ${stored}, but the company currency is now ${live}. ` +
      `Its amounts would be reinterpreted, so it cannot be opened for editing. ${remedy}`
    );
  }
  const revision = `Revision ${String(source.revision).padStart(2, "0")} of quotation ${source.quoteNumber}`;
  return (
    `${revision} was issued in ${stored}, but the company currency is now ${live}. ` +
    `Its amounts would be reinterpreted, so it cannot be edited. ${remedy}`
  );
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asBoolean(value: unknown): boolean {
  return value === true;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

function asLineNo(value: unknown): number {
  const no = asNumber(value, 0);
  return Number.isFinite(no) && no > 0 ? Math.trunc(no) : 0;
}

function restoreSubItem(raw: unknown, id: number): EditorSubItem {
  const sub = (raw ?? {}) as Record<string, unknown>;
  return {
    id,
    no: asLineNo(sub.no),
    description: asString(sub.description),
    qty: asString(sub.qty, "1"),
    uom: asString(sub.uom, "Lot"),
    unitCost: asString(sub.unitCost),
    marginEnabled: asBoolean(sub.marginEnabled),
    marginPercent: asString(sub.marginPercent, "0"),
    discountEnabled: asBoolean(sub.discountEnabled),
    discountPercent: asString(sub.discountPercent, "0"),
    bullets: asStringArray(sub.bullets),
  };
}

function restoreItem(raw: unknown, key: number): EditorItem {
  const item = (raw ?? {}) as Record<string, unknown>;
  const subs = Array.isArray(item.subItems) ? item.subItems : [];
  const restored: EditorItem = {
    key,
    no: asLineNo(item.no),
    description: asString(item.description),
    bullets: asStringArray(item.bullets),
    qty: asString(item.qty, "1"),
    uom: asString(item.uom, "Lot"),
    unitPrice: asString(item.unitPrice),
    marginEnabled: asBoolean(item.marginEnabled),
    marginPercent: asString(item.marginPercent, "0"),
    discountEnabled: asBoolean(item.discountEnabled),
    discountPercent: asString(item.discountPercent, "0"),
    subItems: subs.map((sub, index) => restoreSubItem(sub, index + 1)),
    showSubPrices: asBoolean(item.showSubPrices),
  };
  const nextSubNo = asLineNo(item.nextSubNo);
  if (nextSubNo > 0) restored.nextSubNo = nextSubNo;
  return restored;
}

export function parseDraftPayload(payload: string): DraftPayload | null {
  let decoded: unknown;
  try {
    decoded = JSON.parse(payload);
  } catch {
    return null;
  }
  if (typeof decoded !== "object" || decoded === null || Array.isArray(decoded)) {
    return null;
  }
  const draft = decoded as Record<string, unknown>;
  const rawItems = Array.isArray(draft.items) ? draft.items : [];
  const rawDetails = (draft.details ?? {}) as Record<string, unknown>;
  const details = rawDetails as unknown as DetailsState & { leadTime?: unknown };
  const restored: DetailsState & Record<string, unknown> = {
    ...details,
    subject: asString(details.subject),
    recipientName: asString(details.recipientName),
    validity: asNumber(details.validity, 30),
    paymentTerm: asNumber(details.paymentTerm, 90),
    leadTimeYears: asNumber(details.leadTimeYears, 0),
    leadTimeMonths: asNumber(details.leadTimeMonths, 0),
    leadTimeWeeks: asNumber(details.leadTimeWeeks, 0),
    leadTimeDays: asNumber(details.leadTimeDays, asNumber(details.leadTime, 0)),
    discountPercent: asNumber(details.discountPercent, 0),
    incoterm: asString(details.incoterm, "EXW"),
    taxZone: asString(details.taxZone, "FTZ"),
    taxType: asString(details.taxType, "Goods"),
    serviceCategory: asString(details.serviceCategory),
    note: asString(details.note),
  };
  delete restored.leadTime;
  return {
    items: rawItems.map((item, index) => restoreItem(item, index)),
    details: restored,
    customerId: asNumber(draft.customerId, 0),
  };
}

export function countDraftItems(items: EditorItem[]): number {
  return items.filter(
    (item) =>
      item.description.trim() !== "" ||
      item.bullets.some((line) => line.trim() !== "") ||
      item.subItems.some((sub) => sub.description.trim() !== "")
  ).length;
}

export function relativeSavedAt(iso: string): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return "";
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  if (days < 31) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(then).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}