import type { poreport } from "@backend/models";
import type { CurrencyInfo } from "./format";
import { formatMoney } from "./format";
import { daysBetween, shortDate } from "./home";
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
  | "internal"
  | "danger";

export function fulfillmentStatusTone(status: string): FulfillmentStatusTone {
  switch (status) {
    case "open":
      return "accent";
    case "all_bought":
      return "success";
    case "expired_unclosed":
      return "internal";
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

export interface FulfillmentProgressSummary {
  activeItems: number;
  atTargetItems: number;
  targetLabel: string;
  progressPercent: number;
  overBoughtItemCount: number;
  overBoughtQuantityScaled: number;
  extraLabel: string;
}

function itemQuotedTargetValueMinor(
  item: PurchaseOrderFulfillmentItem
): number {
  const boughtAtQuoted =
    item.realizedAmountMinor -
    item.priceExtraIncomeMinor +
    item.priceLossMinor;
  const quotedBoughtAtQuoted = Math.max(
    boughtAtQuoted - item.quantityExtraIncomeAmountMinor,
    0
  );
  const unbought =
    item.unsoldAmountMinor +
    item.expiredUnboughtAmountMinor +
    item.closedLossAmountMinor;
  const total = quotedBoughtAtQuoted + unbought;
  return total > 0 ? total : Math.max(unbought, 0);
}

export function fulfillmentProgressSummary(
  items: readonly PurchaseOrderFulfillmentItem[]
): FulfillmentProgressSummary {
  let activeItems = 0;
  let atTargetItems = 0;
  let overBoughtItemCount = 0;
  let overBoughtQuantityScaled = 0;
  let totalWeight = 0n;
  let completedWeight = 0n;
  for (const item of items) {
    if (item.removed) continue;
    activeItems += 1;
    const quoted = item.quotedQuantityScaled;
    const bought = item.boughtQuantityScaled;
    if (bought >= quoted) atTargetItems += 1;
    if (item.overBoughtQuantityScaled > 0) {
      overBoughtItemCount += 1;
      overBoughtQuantityScaled += item.overBoughtQuantityScaled;
    }
    const weight = itemQuotedTargetValueMinor(item);
    if (weight > 0 && quoted > 0 && bought > 0) {
      const weightBig = BigInt(Math.trunc(weight));
      const quotedBig = BigInt(Math.trunc(quoted));
      const cappedBought = BigInt(Math.trunc(Math.min(bought, quoted)));
      totalWeight += weightBig;
      completedWeight += (weightBig * cappedBought) / quotedBig;
    } else if (weight > 0 && quoted > 0) {
      totalWeight += BigInt(Math.trunc(weight));
    }
  }
  let progressPercent = 0;
  if (activeItems > 0) {
    if (totalWeight > 0n) {
      const rounded =
        (completedWeight * 100n + totalWeight / 2n) / totalWeight;
      progressPercent = Number(
        rounded < 0n ? 0n : rounded > 100n ? 100n : rounded
      );
    } else {
      progressPercent = Math.min(
        100,
        Math.max(0, Math.round((atTargetItems * 100) / activeItems))
      );
    }
  }
  const targetLabel =
    activeItems === 0
      ? "No active items"
      : `${atTargetItems}/${activeItems} target`;
  let extraLabel = "";
  if (overBoughtItemCount === 1) {
    extraLabel = `+${formatQuantityScaled(overBoughtQuantityScaled)} extra`;
  } else if (overBoughtItemCount > 1) {
    extraLabel = `+${overBoughtItemCount} items extra`;
  }
  return {
    activeItems,
    atTargetItems,
    targetLabel,
    progressPercent,
    overBoughtItemCount,
    overBoughtQuantityScaled,
    extraLabel,
  };
}

export interface FulfillmentValiditySummary {
  daysLeft: number;
  text: string;
  expired: boolean;
}

export function fulfillmentValiditySummary(
  status: string,
  validUntil: string,
  asOf: string
): FulfillmentValiditySummary {
  const trimmed = validUntil.trim();
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
  const short = validDate ? shortDate(trimmed) : trimmed;
  const daysLeft =
    validDate && /^\d{4}-\d{2}-\d{2}$/.test(asOf.trim())
      ? daysBetween(asOf.trim(), trimmed)
      : 0;
  if (status === "closed") {
    return {
      daysLeft,
      text: `Closed early · valid until ${short}`,
      expired: daysLeft < 0,
    };
  }
  if (status === "expired_unclosed") {
    return {
      daysLeft,
      text: `Expired ${short}`,
      expired: true,
    };
  }
  if (daysLeft > 0) {
    return {
      daysLeft,
      text: `Valid until ${short} · ${daysLeft}d left`,
      expired: false,
    };
  }
  if (daysLeft === 0) {
    return {
      daysLeft,
      text: `Valid until ${short} · Last valid day`,
      expired: false,
    };
  }
  return {
    daysLeft,
    text: `Validity ended ${short}`,
    expired: true,
  };
}

export function fulfillmentTargetMetBanner(
  status: string,
  validUntil: string,
  asOf: string
): string {
  if (status !== "all_bought") return "";
  const validity = fulfillmentValiditySummary(status, validUntil, asOf);
  return validity.expired
    ? "Original target reached · validity has ended"
    : "Original target reached · still orderable for repurchases";
}

export function fulfillmentCloseDescription(status: string): string {
  switch (status) {
    case "expired_unclosed":
      return "The expired unbought remainder becomes Closed loss. Reopening restores Expired status with its expired unbought remainder; the who, when and why stay in the record.";
    case "all_bought":
      return "The original target is already met. Closing stops further repurchase orders before validity ends; the who, when and why stay in the record.";
    default:
      return "The unbought remainder stops being Unsold and becomes Closed loss. Reopening restores it; the who, when and why stay in the record.";
  }
}

export function fulfillmentCloseToastMessage(): string {
  return "Quotation closed. Unbought remainder, if any, is Closed loss and ordering is halted until it is reopened.";
}

export function fulfillmentReopenToastMessage(updated: unknown): string {
  const expired =
    typeof updated === "object" &&
    updated !== null &&
    (updated as { ExpiredUnclosed?: unknown }).ExpiredUnclosed === true;
  if (expired) {
    return "Quotation reopened. It is Expired again with its remaining unbought quantity as Expired unbought.";
  }
  return "Quotation reopened. It returns to its validity-derived status; saved purchase orders are unchanged.";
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

export type FulfillmentHighlighter = (
  text: string
) => FulfillmentHighlightSegment[];

export function compileFulfillmentHighlighter(
  search: string
): FulfillmentHighlighter {
  const tokens = fulfillmentSearchTokens(search).sort(
    (left, right) => right.length - left.length
  );
  if (tokens.length === 0) {
    return (text) => (text === "" ? [] : [{ text, highlighted: false }]);
  }
  const pattern = new RegExp(tokens.map(escapeRegExp).join("|"), "gi");
  return (text) => {
    if (text === "") return [];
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
  };
}

export function highlightFulfillmentText(
  text: string,
  search: string
): FulfillmentHighlightSegment[] {
  return compileFulfillmentHighlighter(search)(text);
}
