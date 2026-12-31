import type { poreport } from "@backend/models";
import type { CurrencyInfo } from "./format";
import { formatMoney } from "./format";
import { formatQuantityScaled } from "./purchaseOrder";

export const FULFILLMENT_DEFAULT_PAGE_SIZE = 10;

export interface FulfillmentPageSizeOption {
  value: number;
  label: string;
}

export const FULFILLMENT_PAGE_SIZE_OPTIONS: readonly FulfillmentPageSizeOption[] =
  [
    { value: 10, label: "10 per page" },
    { value: 25, label: "25 per page" },
    { value: 50, label: "50 per page" },
  ];

export const FULFILLMENT_STATUS_ORDER = [
  "open",
  "expired_unclosed",
  "all_bought",
  "closed",
] as const;

export type FulfillmentStatus = (typeof FULFILLMENT_STATUS_ORDER)[number];

export interface FulfillmentStatusOption {
  value: string;
  label: string;
}

export const FULFILLMENT_STATUS_OPTIONS: readonly FulfillmentStatusOption[] = [
  { value: "all", label: "All statuses" },
  { value: "open", label: "Open" },
  { value: "expired_unclosed", label: "Expired" },
  { value: "all_bought", label: "Target met" },
  { value: "closed", label: "Closed" },
];

const STATUS_LABELS = new Map(
  FULFILLMENT_STATUS_OPTIONS.map((option) => [option.value, option.label])
);

export function fulfillmentStatusLabel(status: string): string {
  return STATUS_LABELS.get(status) ?? status;
}

export type FulfillmentStatusTone =
  | "neutral"
  | "success"
  | "accent"
  | "danger";

export function fulfillmentStatusTone(status: string): FulfillmentStatusTone {
  switch (status) {
    case "open":
      return "success";
    case "expired_unclosed":
      return "accent";
    case "closed":
      return "danger";
    default:
      return "neutral";
  }
}

export interface PurchaseOrderFulfillmentQuery {
  currency: string;
  status: string;
  search: string;
  page: number;
  pageSize: number;
}

export interface PurchaseOrderFulfillmentContribution {
  id: number;
  poNumber: string;
  state: string;
  receivedDate: string;
  allocatedQuantityScaled: number;
}

export interface PurchaseOrderFulfillmentItem {
  quotationItemNo: number;
  quotationSubNo: number | null;
  label: string;
  description: string;
  groupTitle: string;
  removed: boolean;

  quotedQuantityScaled: number;
  boughtQuantityScaled: number;
  unsoldQuantityScaled: number;
  expiredUnboughtQuantityScaled: number;
  overBoughtQuantityScaled: number;

  realizedAmountMinor: number;
  realizedMarginMinor: number;
  unsoldAmountMinor: number;
  unsoldMarginMinor: number;
  expiredUnboughtAmountMinor: number;
  expiredUnboughtMarginMinor: number;

  quantityExtraIncomeAmountMinor: number;
  quantityExtraIncomeMarginMinor: number;
  priceExtraIncomeMinor: number;
  priceLossMinor: number;
  closedLossAmountMinor: number;
  closedLossMarginMinor: number;

  purchaseOrders: PurchaseOrderFulfillmentContribution[];
}

export interface PurchaseOrderFulfillmentExtraExpense {
  purchaseOrderId: number;
  poNumber: string;
  lineNumber: number;
  description: string;
  quantityScaled: number;
  uom: string;
  amountMinor: number;
  groupTitle: string;
}

export interface PurchaseOrderFulfillmentQuotation {
  quotationId: number;
  quoteNumber: string;
  customerName: string;
  subject?: string;
  currency: string;
  latestRevision: number;
  issuedAt: string;
  validUntil: string;
  status: string;
  items: PurchaseOrderFulfillmentItem[];
  extraExpenses: PurchaseOrderFulfillmentExtraExpense[];
}

export interface PurchaseOrderFulfillmentPage {
  asOf: string;
  filter: PurchaseOrderFulfillmentQuery;
  quotations: PurchaseOrderFulfillmentQuotation[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

function normalizeContribution(
  contribution: poreport.FulfillmentContribution
): PurchaseOrderFulfillmentContribution {
  return {
    id: contribution.id,
    poNumber: contribution.poNumber,
    state: contribution.state,
    receivedDate: contribution.receivedDate,
    allocatedQuantityScaled: contribution.allocatedQuantityScaled,
  };
}

function readFulfillmentNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function normalizeItem(item: poreport.FulfillmentItem): PurchaseOrderFulfillmentItem {
  return {
    quotationItemNo: item.quotationItemNo,
    quotationSubNo:
      typeof item.quotationSubNo === "number" ? item.quotationSubNo : null,
    label: item.label,
    description: item.description,
    groupTitle: item.groupTitle ?? "",
    removed: item.removed === true,
    quotedQuantityScaled: item.quotedQuantityScaled,
    boughtQuantityScaled: item.boughtQuantityScaled,
    unsoldQuantityScaled: item.unsoldQuantityScaled,
    expiredUnboughtQuantityScaled: readFulfillmentNumber(
      item.expiredUnboughtQuantityScaled
    ),
    overBoughtQuantityScaled: item.overBoughtQuantityScaled,
    realizedAmountMinor: item.realizedAmountMinor,
    realizedMarginMinor: item.realizedMarginMinor,
    unsoldAmountMinor: item.unsoldAmountMinor,
    unsoldMarginMinor: item.unsoldMarginMinor,
    expiredUnboughtAmountMinor: readFulfillmentNumber(
      item.expiredUnboughtAmountMinor
    ),
    expiredUnboughtMarginMinor: readFulfillmentNumber(
      item.expiredUnboughtMarginMinor
    ),
    quantityExtraIncomeAmountMinor: item.quantityExtraIncomeAmountMinor,
    quantityExtraIncomeMarginMinor: item.quantityExtraIncomeMarginMinor,
    priceExtraIncomeMinor: item.priceExtraIncomeMinor,
    priceLossMinor: item.priceLossMinor,
    closedLossAmountMinor: item.closedLossAmountMinor,
    closedLossMarginMinor: item.closedLossMarginMinor,
    purchaseOrders: Array.isArray(item.purchaseOrders)
      ? item.purchaseOrders.map(normalizeContribution)
      : [],
  };
}

function normalizeExtra(
  extra: poreport.FulfillmentExtraExpense
): PurchaseOrderFulfillmentExtraExpense {
  return {
    purchaseOrderId: extra.purchaseOrderId,
    poNumber: extra.poNumber,
    lineNumber: extra.lineNumber,
    description: extra.description,
    quantityScaled: extra.quantityScaled,
    uom: extra.uom,
    amountMinor: extra.amountMinor,
    groupTitle: extra.groupTitle ?? "",
  };
}

function normalizeQuotation(
  quotation: poreport.FulfillmentQuotation
): PurchaseOrderFulfillmentQuotation {
  const rawSubject = (quotation as { subject?: unknown }).subject;
  return {
    quotationId: quotation.quotationId,
    quoteNumber: quotation.quoteNumber,
    customerName: quotation.customerName,
    subject: typeof rawSubject === "string" ? rawSubject : "",
    currency: quotation.currency,
    latestRevision: quotation.latestRevision,
    issuedAt: quotation.issuedAt,
    validUntil: quotation.validUntil,
    status: quotation.status,
    items: Array.isArray(quotation.items)
      ? quotation.items.map(normalizeItem)
      : [],
    extraExpenses: Array.isArray(quotation.extraExpenses)
      ? quotation.extraExpenses.map(normalizeExtra)
      : [],
  };
}

export function normalizePurchaseOrderFulfillmentPage(
  page: poreport.FulfillmentPage
): PurchaseOrderFulfillmentPage {
  return {
    asOf: page.asOf,
    filter: {
      currency: page.filter.currency,
      status: page.filter.status,
      search: page.filter.search,
      page: page.filter.page,
      pageSize: page.filter.pageSize,
    },
    quotations: Array.isArray(page.quotations)
      ? page.quotations.map(normalizeQuotation)
      : [],
    page: page.page,
    pageSize: page.pageSize,
    total: page.total,
    totalPages: page.totalPages,
  };
}

export interface FulfillmentItemGroup {
  title: string;
  items: PurchaseOrderFulfillmentItem[];
}

export function groupFulfillmentItems(
  items: readonly PurchaseOrderFulfillmentItem[]
): FulfillmentItemGroup[] {
  const groups: FulfillmentItemGroup[] = [];
  for (const item of items) {
    const title = item.groupTitle.trim();
    const current = groups[groups.length - 1];
    if (current !== undefined && current.title === title) {
      current.items.push(item);
    } else {
      groups.push({ title, items: [item] });
    }
  }
  return groups;
}

export interface FulfillmentPageBounds {
  page: number;
  totalPages: number;
  hasPrevious: boolean;
  hasNext: boolean;
}

export function fulfillmentPageBounds(
  total: number,
  pageSize: number,
  page: number
): FulfillmentPageBounds {
  const safeSize =
    Number.isFinite(pageSize) && pageSize > 0
      ? Math.trunc(pageSize)
      : FULFILLMENT_DEFAULT_PAGE_SIZE;
  const safeTotal =
    Number.isFinite(total) && total > 0 ? Math.trunc(total) : 0;
  const totalPages = Math.max(1, Math.ceil(safeTotal / safeSize));
  const requested = Number.isFinite(page) ? Math.trunc(page) : 1;
  const current = Math.min(Math.max(1, requested), totalPages);
  return {
    page: current,
    totalPages,
    hasPrevious: current > 1,
    hasNext: current < totalPages,
  };
}

export function fulfillmentQueryKey(
  query: PurchaseOrderFulfillmentQuery
): string {
  return JSON.stringify([
    query.currency,
    query.status,
    query.search,
    query.page,
    query.pageSize,
  ]);
}

export function formatFulfillmentMoney(
  entry: CurrencyInfo | null,
  minor: number
): string {
  return entry === null ? "-" : formatMoney(entry, minor);
}

export function formatFulfillmentLoss(
  entry: CurrencyInfo | null,
  minor: number
): string {
  if (entry === null) return "-";
  if (minor === 0 || !Number.isFinite(minor)) {
    return formatFulfillmentMoney(entry, 0);
  }
  return `−${formatFulfillmentMoney(entry, Math.abs(minor))}`;
}

export function formatFulfillmentQuantity(scaled: number): string {
  return formatQuantityScaled(scaled);
}

export interface FulfillmentLeafSummary {
  leaves: number;
  fullyBought: number;
}

export function fulfillmentLeafSummary(
  items: readonly PurchaseOrderFulfillmentItem[]
): FulfillmentLeafSummary {
  let leaves = 0;
  let fullyBought = 0;
  for (const item of items) {
    if (item.removed) continue;
    leaves += 1;
    if (
      item.quotedQuantityScaled > 0 &&
      item.boughtQuantityScaled >= item.quotedQuantityScaled
    ) {
      fullyBought += 1;
    }
  }
  return { leaves, fullyBought };
}

export interface FulfillmentMoneySummary {
  realizedMinor: number;
  unsoldMinor: number;
  expiredUnboughtMinor: number;
  closedLossMinor: number;
}

export function fulfillmentMoneySummary(
  items: readonly PurchaseOrderFulfillmentItem[]
): FulfillmentMoneySummary {
  let realizedMinor = 0;
  let unsoldMinor = 0;
  let expiredUnboughtMinor = 0;
  let closedLossMinor = 0;
  for (const item of items) {
    realizedMinor += item.realizedAmountMinor;
    unsoldMinor += item.unsoldAmountMinor;
    expiredUnboughtMinor += item.expiredUnboughtAmountMinor;
    closedLossMinor += item.closedLossAmountMinor;
  }
  return { realizedMinor, unsoldMinor, expiredUnboughtMinor, closedLossMinor };
}

export function fulfillmentPageOutOfRange(
  total: number,
  totalPages: number,
  page: number
): boolean {
  const safeTotal =
    Number.isFinite(total) && total > 0 ? Math.trunc(total) : 0;
  if (safeTotal === 0) return false;
  const last = Math.max(
    1,
    Number.isFinite(totalPages) ? Math.trunc(totalPages) : 1
  );
  return page > last;
}

export function fulfillmentRangeLabel(
  total: number,
  pageSize: number,
  page: number
): string {
  const safeTotal =
    Number.isFinite(total) && total > 0 ? Math.trunc(total) : 0;
  if (safeTotal === 0) return "Showing 0 of 0";
  const safeSize =
    Number.isFinite(pageSize) && pageSize > 0
      ? Math.trunc(pageSize)
      : FULFILLMENT_DEFAULT_PAGE_SIZE;
  const totalPages = Math.max(1, Math.ceil(safeTotal / safeSize));
  const requested = Number.isFinite(page) ? Math.trunc(page) : 1;
  if (requested > totalPages) return `Showing 0 of ${safeTotal}`;
  const current = Math.min(Math.max(1, requested), totalPages);
  const first = (current - 1) * safeSize + 1;
  const last = Math.min(safeTotal, current * safeSize);
  return `Showing ${first}–${last} of ${safeTotal}`;
}

export type FulfillmentPageToken = number | "ellipsis";

export function fulfillmentPageNumbers(
  current: number,
  totalPages: number
): FulfillmentPageToken[] {
  const total = Math.max(
    1,
    Number.isFinite(totalPages) ? Math.trunc(totalPages) : 1
  );
  const active = Math.min(
    Math.max(1, Number.isFinite(current) ? Math.trunc(current) : 1),
    total
  );
  if (total <= 7) {
    return Array.from({ length: total }, (_, index) => index + 1);
  }
  const pages = new Set<number>([1, total, active - 1, active, active + 1]);
  if (active <= 4) {
    pages.add(2);
    pages.add(3);
    pages.add(4);
  }
  if (active >= total - 3) {
    pages.add(total - 1);
    pages.add(total - 2);
    pages.add(total - 3);
  }
  const sorted = Array.from(pages)
    .filter((page) => page >= 1 && page <= total)
    .sort((left, right) => left - right);
  const tokens: FulfillmentPageToken[] = [];
  let previous: number | null = null;
  for (const page of sorted) {
    if (previous !== null && page - previous > 1) tokens.push("ellipsis");
    tokens.push(page);
    previous = page;
  }
  return tokens;
}

export function fulfillmentSearchTokens(search: string): string[] {
  const tokens = search
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token !== "");
  return Array.from(new Set(tokens));
}

export interface FulfillmentHighlightSegment {
  text: string;
  highlighted: boolean;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function highlightFulfillmentText(
  text: string,
  search: string
): FulfillmentHighlightSegment[] {
  if (text === "") return [];
  const tokens = fulfillmentSearchTokens(search).sort(
    (left, right) => right.length - left.length
  );
  if (tokens.length === 0) return [{ text, highlighted: false }];
  const pattern = new RegExp(tokens.map(escapeRegExp).join("|"), "gi");
  const segments: FulfillmentHighlightSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    const matched = match[0];
    if (matched === "") continue;
    if (index > cursor) {
      segments.push({ text: text.slice(cursor, index), highlighted: false });
    }
    segments.push({ text: matched, highlighted: true });
    cursor = index + matched.length;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), highlighted: false });
  }
  if (segments.length === 0) return [{ text, highlighted: false }];
  return segments;
}
