import type { ArchivedQuotation } from "./archive";
import { legacyServiceCategory, legacyTaxType } from "./tax";
import type { DetailsState } from "./components/DetailsPanel";
import type { EditorItem, EditorSubItem } from "./components/ItemEditor";
import type { ToastType } from "./toast";

export const QUOTATION_COPY_KIND = "vera.quotation-copy";
export const QUOTATION_COPY_VERSION = 1;

export interface QuotationCopySource {
  quoteNumber: string;
  revision: number;
}

export interface QuotationCopySubItem {
  description: string;
  qty: number;
  uom: string;
  unitCost: number;
  marginEnabled: boolean;
  marginPercent: number;
  discountEnabled: boolean;
  discountPercent: number;
  details: string[];
}

export interface QuotationCopyItem {
  description: string;
  qty: number;
  uom: string;
  unitCost: number;
  marginEnabled: boolean;
  marginPercent: number;
  discountEnabled: boolean;
  discountPercent: number;
  showSubPrices: boolean;
  subItems: QuotationCopySubItem[];
}

export interface QuotationCopyQuotation {
  customerCode: number;
  recipientName: string;
  recipientAddress: string;
  currency: string;
  subject: string;
  incoterm: string;
  validityDays: number;
  paymentTermDays: number;
  leadTimeYears: number;
  leadTimeMonths: number;
  leadTimeWeeks: number;
  leadTimeDays: number;
  discountPercent: number;
  taxZone: string;
  taxType: string;
  serviceCategory: string;
  taxCategory: string;
  note: string;
  items: QuotationCopyItem[];
}

export interface QuotationCopyPayload {
  kind: typeof QUOTATION_COPY_KIND;
  version: typeof QUOTATION_COPY_VERSION;
  source: QuotationCopySource;
  quotation: QuotationCopyQuotation;
}

export function splitRawDescription(raw: string): { description: string; bullets: string[] } {
  const lines = raw.split("\n").filter((line) => line.trim() !== "");
  const mainParts: string[] = [];
  const bullets: string[] = [];
  for (const line of lines) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      bullets.push(trimmed.slice(2).trim());
    } else {
      mainParts.push(trimmed);
    }
  }
  return { description: mainParts.join(" "), bullets };
}

export function buildQuotationCopy(quotation: ArchivedQuotation): string {
  const payload: QuotationCopyPayload = {
    kind: QUOTATION_COPY_KIND,
    version: QUOTATION_COPY_VERSION,
    source: { quoteNumber: quotation.QuoteNumber, revision: quotation.RevisionNumber },
    quotation: {
      customerCode: quotation.CustomerCode,
      recipientName: quotation.RecipientName,
      recipientAddress: quotation.RecipientAddress,
      currency: quotation.Currency,
      subject: quotation.Subject,
      incoterm: quotation.Incoterm,
      validityDays: quotation.ValidityDays,
      paymentTermDays: quotation.PaymentTermDays,
      leadTimeYears: quotation.LeadTimeYears,
      leadTimeMonths: quotation.LeadTimeMonths,
      leadTimeWeeks: quotation.LeadTimeWeeks,
      leadTimeDays: quotation.LeadTimeDays,
      discountPercent: 0,
      taxZone: quotation.TaxZone,
      taxType: quotation.TaxType,
      serviceCategory: quotation.ServiceCategory,
      taxCategory: quotation.TaxCategory,
      note: quotation.Note ?? "",
      items: quotation.Items.map((item) => ({
        description: item.Description,
        qty: item.Qty,
        uom: item.UoM,
        unitCost: item.UnitPrice,
        marginEnabled: item.MarginEnabled,
        marginPercent: item.MarginPercent,
        discountEnabled: item.DiscountEnabled ?? false,
        discountPercent: item.DiscountPercent ?? 0,
        showSubPrices: item.ShowSubPrices ?? false,
        subItems: (item.Subs ?? []).map((sub) => ({
          description: sub.Description,
          qty: sub.Qty,
          uom: sub.UoM,
          unitCost: sub.OriginalUnitPrice,
          marginEnabled: sub.MarginEnabled,
          marginPercent: sub.MarginPercent,
          discountEnabled: sub.DiscountEnabled ?? false,
          discountPercent: sub.DiscountPercent ?? 0,
          details: [...(sub.Details ?? [])],
        })),
      })),
    },
  };
  return JSON.stringify(payload);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function stringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  if (!value.every(isString)) return null;
  return [...value];
}

function parseSubItem(raw: unknown): QuotationCopySubItem | null {
  if (!isRecord(raw)) return null;
  if (
    !isString(raw.description) ||
    !isFiniteNumber(raw.qty) ||
    !isString(raw.uom) ||
    !isFiniteNumber(raw.unitCost) ||
    !isBoolean(raw.marginEnabled) ||
    !isFiniteNumber(raw.marginPercent) ||
    !isBoolean(raw.discountEnabled) ||
    !isFiniteNumber(raw.discountPercent)
  ) {
    return null;
  }
  const details = stringArray(raw.details);
  if (details === null) return null;
  return {
    description: raw.description,
    qty: Math.trunc(raw.qty),
    uom: raw.uom,
    unitCost: Math.trunc(raw.unitCost),
    marginEnabled: raw.marginEnabled,
    marginPercent: Math.trunc(raw.marginPercent),
    discountEnabled: raw.discountEnabled,
    discountPercent: Math.trunc(raw.discountPercent),
    details,
  };
}

function parseItem(raw: unknown): QuotationCopyItem | null {
  if (!isRecord(raw)) return null;
  if (
    !isString(raw.description) ||
    !isFiniteNumber(raw.qty) ||
    !isString(raw.uom) ||
    !isFiniteNumber(raw.unitCost) ||
    !isBoolean(raw.marginEnabled) ||
    !isFiniteNumber(raw.marginPercent) ||
    !isBoolean(raw.discountEnabled) ||
    !isFiniteNumber(raw.discountPercent) ||
    !isBoolean(raw.showSubPrices) ||
    !Array.isArray(raw.subItems)
  ) {
    return null;
  }
  const subItems: QuotationCopySubItem[] = [];
  for (const sub of raw.subItems) {
    const parsed = parseSubItem(sub);
    if (parsed === null) return null;
    subItems.push(parsed);
  }
  return {
    description: raw.description,
    qty: Math.trunc(raw.qty),
    uom: raw.uom,
    unitCost: Math.trunc(raw.unitCost),
    marginEnabled: raw.marginEnabled,
    marginPercent: Math.trunc(raw.marginPercent),
    discountEnabled: raw.discountEnabled,
    discountPercent: Math.trunc(raw.discountPercent),
    showSubPrices: raw.showSubPrices,
    subItems,
  };
}

export function parseQuotationCopy(text: string): QuotationCopyPayload | null {
  if (!text.includes(QUOTATION_COPY_KIND)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(raw)) return null;
  if (raw.kind !== QUOTATION_COPY_KIND) return null;
  if (raw.version !== QUOTATION_COPY_VERSION) return null;
  if (!isRecord(raw.source) || !isString(raw.source.quoteNumber) || !isFiniteNumber(raw.source.revision)) {
    return null;
  }
  const q = raw.quotation;
  if (!isRecord(q)) return null;
  if (
    !isFiniteNumber(q.customerCode) ||
    !isString(q.recipientName) ||
    !isString(q.recipientAddress) ||
    !isString(q.currency) ||
    q.currency.trim() === "" ||
    !isString(q.subject) ||
    !isString(q.incoterm) ||
    !isFiniteNumber(q.validityDays) ||
    !isFiniteNumber(q.paymentTermDays) ||
    !isFiniteNumber(q.leadTimeYears) ||
    !isFiniteNumber(q.leadTimeMonths) ||
    !isFiniteNumber(q.leadTimeWeeks) ||
    !isFiniteNumber(q.leadTimeDays) ||
    !isFiniteNumber(q.discountPercent) ||
    !isString(q.taxZone) ||
    !isString(q.taxType) ||
    !isString(q.serviceCategory) ||
    !isString(q.taxCategory) ||
    !Array.isArray(q.items)
  ) {
    return null;
  }
  const items: QuotationCopyItem[] = [];
  for (const item of q.items) {
    const parsed = parseItem(item);
    if (parsed === null) return null;
    items.push(parsed);
  }
  const note = q.note === undefined ? "" : q.note;
  if (!isString(note)) return null;
  return {
    kind: QUOTATION_COPY_KIND,
    version: QUOTATION_COPY_VERSION,
    source: { quoteNumber: raw.source.quoteNumber, revision: Math.trunc(raw.source.revision) },
    quotation: {
      customerCode: Math.trunc(q.customerCode),
      recipientName: q.recipientName,
      recipientAddress: q.recipientAddress,
      currency: q.currency,
      subject: q.subject,
      incoterm: q.incoterm,
      validityDays: Math.trunc(q.validityDays),
      paymentTermDays: Math.trunc(q.paymentTermDays),
      leadTimeYears: Math.trunc(q.leadTimeYears),
      leadTimeMonths: Math.trunc(q.leadTimeMonths),
      leadTimeWeeks: Math.trunc(q.leadTimeWeeks),
      leadTimeDays: Math.trunc(q.leadTimeDays),
      discountPercent: Math.trunc(q.discountPercent),
      taxZone: q.taxZone,
      taxType: q.taxType,
      serviceCategory: q.serviceCategory,
      taxCategory: q.taxCategory,
      note,
      items,
    },
  };
}

export type EditorItemDraft = Omit<EditorItem, "key" | "subItems"> & {
  subItems: Array<Omit<EditorSubItem, "id">>;
};

export interface ArchivedEditorDraft {
  details: DetailsState;
  customerCode: number;
  items: EditorItemDraft[];
}

export function archivedToEditorDraft(quotation: ArchivedQuotation): ArchivedEditorDraft {
  return {
    details: {
      subject: quotation.Subject,
      recipientName: quotation.RecipientName,
      validity: quotation.ValidityDays,
      paymentTerm: quotation.PaymentTermDays,
      leadTimeYears: quotation.LeadTimeYears,
      leadTimeMonths: quotation.LeadTimeMonths,
      leadTimeWeeks: quotation.LeadTimeWeeks,
      leadTimeDays: quotation.LeadTimeDays,
      discountPercent: 0,
      incoterm: quotation.Incoterm,
      taxZone: quotation.TaxZone,
      taxType: quotation.TaxType || legacyTaxType(quotation.TaxCategory),
      serviceCategory: quotation.ServiceCategory || legacyServiceCategory(quotation.TaxCategory),
      note: quotation.Note ?? "",
    },
    customerCode: quotation.CustomerCode,
    items: quotation.Items.map((item) => {
      const parsed = splitRawDescription(item.Description);
      return {
        no: item.ItemNo,
        nextSubNo:
          Math.max(0, ...(item.Subs ?? []).map((sub) => sub.SubNo)) + 1,
        description: parsed.description,
        bullets: parsed.bullets,
        qty: String(item.Qty),
        uom: item.UoM,
        unitPrice: String(item.UnitPrice),
        marginEnabled: item.MarginEnabled,
        marginPercent: String(item.MarginPercent),
        discountEnabled: item.DiscountEnabled ?? false,
        discountPercent: String(item.DiscountPercent ?? 0),
        showSubPrices: item.ShowSubPrices ?? false,
        subItems: (item.Subs ?? []).map((sub) => ({
          no: sub.SubNo,
          description: sub.Description,
          qty: String(sub.Qty),
          uom: sub.UoM,
          unitCost: String(sub.OriginalUnitPrice),
          marginEnabled: sub.MarginEnabled,
          marginPercent: String(sub.MarginPercent),
          discountEnabled: sub.DiscountEnabled ?? false,
          discountPercent: String(sub.DiscountPercent ?? 0),
          bullets: [...(sub.Details ?? [])],
        })),
      };
    }),
  };
}

export interface QuotationCopyApplied {
  ok: true;
  details: DetailsState;
  customerCode: number;
  items: EditorItem[];
  nextSubId: number;
}

export interface QuotationCopyRefused {
  ok: false;
  reason: "unknown-customer";
  customerCode: number;
}

export function applyQuotationCopy(
  payload: QuotationCopyPayload,
  customerOptions: ReadonlyArray<{ value: number; label: string }>
): QuotationCopyApplied | QuotationCopyRefused {
  const code = payload.quotation.customerCode;
  if (!customerOptions.some((option) => option.value === code)) {
    return { ok: false, reason: "unknown-customer", customerCode: code };
  }
  const q = payload.quotation;
  let subId = 1;
  const items: EditorItem[] = q.items.map((item, index) => {
    const parsed = splitRawDescription(item.description);
    return {
      key: index,
      no: index + 1,
      description: parsed.description,
      bullets: parsed.bullets,
      qty: String(item.qty),
      uom: item.uom,
      unitPrice: String(item.unitCost),
      marginEnabled: item.marginEnabled,
      marginPercent: String(item.marginPercent),
      discountEnabled: item.discountEnabled,
      discountPercent: String(item.discountPercent),
      showSubPrices: item.showSubPrices,
      nextSubNo: item.subItems.length + 1,
      subItems: item.subItems.map((sub, subIndex) => ({
        id: subId++,
        no: subIndex + 1,
        description: sub.description,
        qty: String(sub.qty),
        uom: sub.uom,
        unitCost: String(sub.unitCost),
        marginEnabled: sub.marginEnabled,
        marginPercent: String(sub.marginPercent),
        discountEnabled: sub.discountEnabled,
        discountPercent: String(sub.discountPercent),
        bullets: [...sub.details],
      })),
    };
  });
  return {
    ok: true,
    details: {
      subject: q.subject,
      recipientName: q.recipientName,
      validity: q.validityDays,
      paymentTerm: q.paymentTermDays,
      leadTimeYears: q.leadTimeYears,
      leadTimeMonths: q.leadTimeMonths,
      leadTimeWeeks: q.leadTimeWeeks,
      leadTimeDays: q.leadTimeDays,
      discountPercent: q.discountPercent,
      incoterm: q.incoterm,
      taxZone: q.taxZone,
      taxType: q.taxType || legacyTaxType(q.taxCategory),
      serviceCategory: q.serviceCategory || legacyServiceCategory(q.taxCategory),
      note: q.note,
    },
    customerCode: code,
    items,
    nextSubId: subId,
  };
}

export type CopyPasteDecision =
  | { action: "ignore" }
  | { action: "apply"; payload: QuotationCopyPayload }
  | { action: "confirm"; payload: QuotationCopyPayload }
  | { action: "refuse-unknown-customer"; customerCode: number }
  | { action: "refuse-currency-mismatch"; payloadCurrency: string; liveCurrency: string }
  | { action: "refuse-missing-currency" };

function sameCurrency(a: string, b: string): boolean {
  return a.trim().toUpperCase() === b.trim().toUpperCase();
}

function payloadMissingCurrency(text: string): boolean {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return false;
  }
  if (!isRecord(raw)) return false;
  if (raw.kind !== QUOTATION_COPY_KIND) return false;
  if (raw.version !== QUOTATION_COPY_VERSION) return false;
  const q = raw.quotation;
  if (!isRecord(q)) return false;
  return !(isString(q.currency) && q.currency.trim() !== "");
}

export function resolveCopyPasteText(
  text: string | null | undefined,
  opts: {
    dirty: boolean;
    customerOptions: ReadonlyArray<{ value: number; label: string }>;
    liveCurrency: string;
  }
): CopyPasteDecision {
  if (!text) return { action: "ignore" };
  if (payloadMissingCurrency(text)) return { action: "refuse-missing-currency" };
  const payload = parseQuotationCopy(text);
  if (payload === null) return { action: "ignore" };
  if (!sameCurrency(payload.quotation.currency, opts.liveCurrency)) {
    return {
      action: "refuse-currency-mismatch",
      payloadCurrency: payload.quotation.currency,
      liveCurrency: opts.liveCurrency,
    };
  }
  if (!opts.customerOptions.some((option) => option.value === payload.quotation.customerCode)) {
    return { action: "refuse-unknown-customer", customerCode: payload.quotation.customerCode };
  }
  return opts.dirty ? { action: "confirm", payload } : { action: "apply", payload };
}

export function formatCopyRevision(revision: number): string {
  return String(revision).padStart(2, "0");
}

function copySourceLabel(quoteNumber: string, revision: number): string {
  return `quotation ${quoteNumber} revision ${formatCopyRevision(revision)}`;
}

export async function copyQuotationToClipboard(
  quotation: ArchivedQuotation,
  clipboard: { writeText(text: string): Promise<void> },
  pushToast: (type: ToastType, message: string) => void
): Promise<void> {
  try {
    await clipboard.writeText(buildQuotationCopy(quotation));
    pushToast(
      "success",
      `Copied ${copySourceLabel(quotation.QuoteNumber, quotation.RevisionNumber)}. ` +
        "Paste it on the quotation editor to refill the form."
    );
  } catch {
    pushToast("error", "We couldn't copy this quotation. Try again.");
  }
}

export function pasteSuccessMessage(payload: QuotationCopyPayload): string {
  return (
    `Pasted ${copySourceLabel(payload.source.quoteNumber, payload.source.revision)}. ` +
    "Review and export when ready."
  );
}

export function unknownCustomerMessage(customerCode: number): string {
  return (
    `The copied quotation is for a customer (code ${customerCode}) that isn't ` +
    "in the client list, so nothing was pasted."
  );
}

export function currencyMismatchMessage(payloadCurrency: string, liveCurrency: string): string {
  return (
    `This quotation was issued in ${payloadCurrency}; the editor is set to ${liveCurrency}. ` +
    "Change the company currency or copy from a matching revision."
  );
}

export function missingCurrencyMessage(): string {
  return "This clipboard item has no currency and cannot be applied.";
}
