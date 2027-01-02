import type { PurchaseOrderDTO } from "./purchaseOrder";
import {
  MAX_PAYMENT_TERMS_LENGTH,
  PO_LIST_MAX_PAGE_SIZE,
  PO_LIST_MIN_PAGE_SIZE,
  validDateField,
} from "./purchaseOrderLimits";

export const WORKSPACE_SETTINGS_VERSION = 1;

export const MIN_QUOTATION_DAYS = 1;
export const MAX_QUOTATION_DAYS = 255;

export const MAX_SUBJECT_LENGTH = 200;

export const MIN_PO_LIST_PAGE_SIZE = PO_LIST_MIN_PAGE_SIZE;
export const MAX_PO_LIST_PAGE_SIZE = PO_LIST_MAX_PAGE_SIZE;

export type SettingsTaxZone = "FTZ" | "NonFTZ";
export type SettingsTaxType = "Goods" | "Services";
export type SettingsServiceCategory = "" | "Construction" | "NonConstruction";

export interface QuotationSettings {
  validityDays: number;
  paymentTermDays: number;
  taxZone: SettingsTaxZone;
  taxType: SettingsTaxType;
  serviceCategory: SettingsServiceCategory;
  subject: string;
}

export interface PurchaseOrderSettings {
  paymentTerms: string;
  incoterms: string;
  receivedDate: string;
  listPageSize: number;
}

export interface WorkspaceSettings {
  quotation: QuotationSettings;
  purchaseOrder: PurchaseOrderSettings;
}

export const DEFAULT_QUOTATION_SETTINGS: QuotationSettings = {
  validityDays: 30,
  paymentTermDays: 90,
  taxZone: "FTZ",
  taxType: "Goods",
  serviceCategory: "",
  subject: "",
};

export const DEFAULT_PURCHASE_ORDER_SETTINGS: PurchaseOrderSettings = {
  paymentTerms: "",
  incoterms: "EXW",
  receivedDate: "",
  listPageSize: 15,
};

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  quotation: DEFAULT_QUOTATION_SETTINGS,
  purchaseOrder: DEFAULT_PURCHASE_ORDER_SETTINGS,
};

export const SETTINGS_INCOTERMS = [
  "EXW",
  "FCA",
  "FAS",
  "FOB",
  "CFR",
  "CIF",
  "CPT",
  "CIP",
  "DPU",
  "DAP",
  "DDP",
] as const;

export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function quotationSettingsKey(userId: number): string {
  return `vera-quotation-settings:${userId}`;
}

export function purchaseOrderSettingsKey(userId: number): string {
  return `vera-po-settings:${userId}`;
}

interface StoredRecord<T> {
  version: number;
  settings: T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function codePointLength(value: string): number {
  return Array.from(value).length;
}

function boundedInteger(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
    ? value
    : fallback;
}

function boundedString(value: unknown, max: number, fallback = ""): string {
  return typeof value === "string" && codePointLength(value) <= max
    ? value
    : fallback;
}

function sanitizeQuotation(value: unknown): QuotationSettings {
  const raw = isRecord(value) ? value : {};
  const taxType: SettingsTaxType =
    raw.taxType === "Services" ? "Services" : "Goods";
  const taxZone: SettingsTaxZone =
    raw.taxZone === "NonFTZ" ? "NonFTZ" : "FTZ";
  const serviceCategory: SettingsServiceCategory =
    taxType === "Services"
      ? raw.serviceCategory === "Construction"
        ? "Construction"
        : "NonConstruction"
      : "";
  return {
    validityDays: boundedInteger(
      raw.validityDays,
      MIN_QUOTATION_DAYS,
      MAX_QUOTATION_DAYS,
      DEFAULT_QUOTATION_SETTINGS.validityDays
    ),
    paymentTermDays: boundedInteger(
      raw.paymentTermDays,
      MIN_QUOTATION_DAYS,
      MAX_QUOTATION_DAYS,
      DEFAULT_QUOTATION_SETTINGS.paymentTermDays
    ),
    taxZone,
    taxType,
    serviceCategory,
    subject: boundedString(
      raw.subject,
      MAX_SUBJECT_LENGTH,
      DEFAULT_QUOTATION_SETTINGS.subject
    ),
  };
}

function sanitizePurchaseOrder(value: unknown): PurchaseOrderSettings {
  const raw = isRecord(value) ? value : {};
  const incoterms =
    typeof raw.incoterms === "string" &&
    (SETTINGS_INCOTERMS as readonly string[]).includes(raw.incoterms)
      ? raw.incoterms
      : DEFAULT_PURCHASE_ORDER_SETTINGS.incoterms;
  const receivedDate =
    typeof raw.receivedDate === "string" && validDateField(raw.receivedDate)
      ? raw.receivedDate.trim()
      : DEFAULT_PURCHASE_ORDER_SETTINGS.receivedDate;
  return {
    paymentTerms: boundedString(
      raw.paymentTerms,
      MAX_PAYMENT_TERMS_LENGTH,
      DEFAULT_PURCHASE_ORDER_SETTINGS.paymentTerms
    ),
    incoterms,
    receivedDate,
    listPageSize: boundedInteger(
      raw.listPageSize,
      MIN_PO_LIST_PAGE_SIZE,
      MAX_PO_LIST_PAGE_SIZE,
      DEFAULT_PURCHASE_ORDER_SETTINGS.listPageSize
    ),
  };
}

function readSection<T>(
  storage: SettingsStorage,
  key: string,
  sanitize: (value: unknown) => T,
  fallback: T
): T {
  let text: string | null;
  try {
    text = storage.getItem(key);
  } catch {
    return fallback;
  }
  if (text === null) return fallback;
  let decoded: unknown;
  try {
    decoded = JSON.parse(text);
  } catch {
    return fallback;
  }
  if (!isRecord(decoded) || decoded.version !== WORKSPACE_SETTINGS_VERSION) {
    return fallback;
  }
  return sanitize(decoded.settings);
}

function storageForUser(
  storage: SettingsStorage | null,
  userId: number | null
): { storage: SettingsStorage; userId: number } | null {
  if (storage === null || userId === null) return null;
  if (!Number.isInteger(userId) || userId < 1) return null;
  return { storage, userId };
}

export function readWorkspaceSettings(
  storage: SettingsStorage | null,
  userId: number | null
): WorkspaceSettings {
  const target = storageForUser(storage, userId);
  if (target === null) return DEFAULT_WORKSPACE_SETTINGS;
  return {
    quotation: readSection(
      target.storage,
      quotationSettingsKey(target.userId),
      sanitizeQuotation,
      DEFAULT_QUOTATION_SETTINGS
    ),
    purchaseOrder: readSection(
      target.storage,
      purchaseOrderSettingsKey(target.userId),
      sanitizePurchaseOrder,
      DEFAULT_PURCHASE_ORDER_SETTINGS
    ),
  };
}

function writeSection<T>(
  storage: SettingsStorage | null,
  userId: number | null,
  key: (userId: number) => string,
  sanitize: (value: unknown) => T,
  settings: T
): void {
  const target = storageForUser(storage, userId);
  if (target === null) return;
  const record: StoredRecord<T> = {
    version: WORKSPACE_SETTINGS_VERSION,
    settings: sanitize(settings),
  };
  try {
    target.storage.setItem(key(target.userId), JSON.stringify(record));
  } catch {
  }
}

export function writeQuotationSettings(
  storage: SettingsStorage | null,
  userId: number | null,
  settings: QuotationSettings
): void {
  writeSection(storage, userId, quotationSettingsKey, sanitizeQuotation, settings);
}

export function writePurchaseOrderSettings(
  storage: SettingsStorage | null,
  userId: number | null,
  settings: PurchaseOrderSettings
): void {
  writeSection(
    storage,
    userId,
    purchaseOrderSettingsKey,
    sanitizePurchaseOrder,
    settings
  );
}

function clearSection(
  storage: SettingsStorage | null,
  userId: number | null,
  key: (userId: number) => string
): void {
  const target = storageForUser(storage, userId);
  if (target === null) return;
  try {
    target.storage.removeItem(key(target.userId));
  } catch {
  }
}

export function clearQuotationSettings(
  storage: SettingsStorage | null,
  userId: number | null
): void {
  clearSection(storage, userId, quotationSettingsKey);
}

export function clearPurchaseOrderSettings(
  storage: SettingsStorage | null,
  userId: number | null
): void {
  clearSection(storage, userId, purchaseOrderSettingsKey);
}

export interface QuotationDefaults {
  subject: string;
  validity: number;
  paymentTerm: number;
  taxZone: string;
  taxType: string;
  serviceCategory: string;
}

export function quotationDefaultsFromSettings(
  settings: QuotationSettings
): QuotationDefaults {
  return {
    subject: settings.subject,
    validity: settings.validityDays,
    paymentTerm: settings.paymentTermDays,
    taxZone: settings.taxZone,
    taxType: settings.taxType,
    serviceCategory:
      settings.taxType === "Services" ? settings.serviceCategory : "",
  };
}

export function todayWIB(now: Date = new Date()): string {
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const year = wib.getUTCFullYear();
  const month = String(wib.getUTCMonth() + 1).padStart(2, "0");
  const day = String(wib.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;

export function msUntilNextWIBMidnight(now: Date = new Date()): number {
  const shifted = now.getTime() + WIB_OFFSET_MS;
  const elapsed = ((shifted % DAY_MS) + DAY_MS) % DAY_MS;
  return elapsed === 0 ? DAY_MS : DAY_MS - elapsed;
}

export function applyPurchaseOrderDefaults(
  order: PurchaseOrderDTO,
  settings: PurchaseOrderSettings,
  now: Date = new Date()
): PurchaseOrderDTO {
  return {
    ...order,
    PaymentTerms:
      order.PaymentTerms.trim() !== ""
        ? order.PaymentTerms
        : settings.paymentTerms,
    Incoterms:
      order.Incoterms.trim() !== "" ? order.Incoterms : settings.incoterms,
    ReceivedDate:
      order.ReceivedDate.trim() !== ""
        ? order.ReceivedDate
        : settings.receivedDate !== ""
          ? settings.receivedDate
          : todayWIB(now),
  };
}
