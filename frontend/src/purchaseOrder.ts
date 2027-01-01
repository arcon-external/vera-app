import {
  formatMoney,
  type CurrencyInfo,
} from "./format";
import {
  MAX_DISCOUNT_PERCENT,
  MAX_EXACT_MINOR,
  QUANTITY_SCALE,
  buildAggregatePayload,
  lineGrossMinor,
  parseDiscountPercent,
  parseQuantityScaled,
  parseUnitPriceMinor,
  pruneEmptyAggregates,
  rowDiscountMinor,
  toMoneyMinor,
  ungroupAggregate,
  validateAggregateLayout,
} from "./poAggregate";
import { legacyServiceCategory, legacyTaxType } from "./tax";

export {
  MAX_DISCOUNT_PERCENT,
  MAX_EXACT_MINOR,
  QUANTITY_SCALE,
  parseDiscountPercent,
  parseQuantityScaled,
  parseUnitPriceMinor,
};

export type PurchaseOrderLineKind = "quotation" | "extra";

export const PURCHASE_ORDER_LINK_REQUIRED_COPY =
  "Link a quotation before Final Save.";

export function purchaseOrderLineKindOf(
  raw: string | null | undefined
): PurchaseOrderLineKind {
  return raw === "extra" ? "extra" : "quotation";
}

export function lineKindFor(
  quotationItemNo: number | null,
  _quotationSubNo: number | null
): PurchaseOrderLineKind {
  return quotationItemNo === null ? "extra" : "quotation";
}

export function isLegacyPurchaseOrderLine(line: {
  lineKind: PurchaseOrderLineKind;
  quotationItemNo: number | null;
  quotationSubNo: number | null;
}): boolean {
  return (
    line.lineKind === "quotation" &&
    line.quotationItemNo === null &&
    line.quotationSubNo === null
  );
}

export interface PurchaseOrderDTOItem {
  ID?: number;
  ClientKey?: string | null;
  QuotationItemNo?: number | null;
  QuotationSubNo?: number | null;
  LineKind?: string;
  LineNumber: number;
  Description: string;
  QuantityScaled: number;
  UoM: string;
  UnitPriceMinor: number;
  DiscountEnabled: boolean;
  DiscountPercent: number;
  GrossMinor: number;
  DiscountMinor: number;
  NetMinor: number;
  GroupKey?: string;
  ParentDescription?: string;
  DescriptionLines?: string[];
  QuotedUnitPriceMinor?: number | null;
  RemainingQuantityScaled?: number | null;
  AggregateGroupID?: number | null;
}

export interface PurchaseOrderDTOAggregateGroup {
  ID?: number;
  DisplayOrder: number;
  Title: string;
  OrderedQuantityScaled: number;
  OrderedUoM: string;
  ShowChildrenToCustomer: boolean;
  TotalMinor: number;
  DisplayUnitPriceMinor?: number | null;
}

export interface PurchaseOrderPrintedTotals {
  subtotalMinor: number;
  discountMinor: number;
  ppnMinor: number;
  grandTotalMinor: number;
}

export type PurchaseOrderBusinessCategory = "" | "FM" | "FAB" | "SUPPLY_GEN" | "OTHERS";

export interface PurchaseOrderBusinessCategoryOption {
  value: PurchaseOrderBusinessCategory;
  label: string;
}

export const PURCHASE_ORDER_BUSINESS_CATEGORY_OPTIONS: readonly PurchaseOrderBusinessCategoryOption[] =
  [
    { value: "", label: "Unassigned" },
    { value: "FM", label: "Facility Management" },
    { value: "FAB", label: "Fabrication" },
    { value: "SUPPLY_GEN", label: "Goods Supply & General" },
    { value: "OTHERS", label: "Others" },
  ];

export function purchaseOrderBusinessCategoryLabel(
  value: string | undefined
): string {
  if (value === undefined || value.trim() === "") return "Unassigned";
  const option = PURCHASE_ORDER_BUSINESS_CATEGORY_OPTIONS.find(
    (entry) => entry.value === value
  );
  return option?.label ?? value;
}

export function isPurchaseOrderBusinessCategory(
  value: string
): value is Exclude<PurchaseOrderBusinessCategory, ""> {
  return (
    value === "FM" ||
    value === "FAB" ||
    value === "SUPPLY_GEN" ||
    value === "OTHERS"
  );
}

export type PurchaseOrderSourceState = "live" | "never" | "former";

export interface PurchaseOrderDTO {
  PODate?: string | null;
  RequestedDeliveryDate?: string | null;
  UUID: string;
  State: string;
  QuoteNumber: string;
  CustomerName: string;
  BillingAddress: string;
  DeliveryAddress: string;
  ShipToCode: string;
  ContactEmail: string;
  ContactPhone: string;
  PONumber: string;
  ReceivedDate: string;
  Incoterms: string;
  Currency: string;
  TaxZone: string;
  TaxType?: string;
  ServiceCategory?: string;
  TaxCategory: string;
  BusinessCategory?: string;
  AdjustmentReason: string;
  CreatedAt: string;
  UpdatedAt: string;
  Items: PurchaseOrderDTOItem[];
  ID: number;
  QuotationID: number;
  SourceRevision: number;
  CustomerID: number;
  PaymentTerms: string;
  DiscountPercent: number;
  PpnBps: number;
  SubtotalMinor: number;
  DiscountMinor: number;
  PpnMinor: number;
  AdjustmentMinor: number;
  GrandTotalMinor: number;
  PrintedSubtotalMinor: number;
  PrintedDiscountMinor: number;
  PrintedPpnMinor: number;
  PrintedGrandTotalMinor: number;
  SavedAt?: string | null;
  SavedBy?: number | null;
  PdfAbsentConfirmed?: boolean;
  SourceMissing?: boolean;
  SourceState?: string;
  PrintedTotalsKnown?: boolean;
  ConfirmationNumber?: string | null;
  ConfirmationAssignedAt?: string | null;
  ConfirmationWarn?: boolean;
  ConfirmationRequested?: boolean;
  Version: number;
  LateValidityAcceptedAt?: string | null;
  LateValidityAcceptedBy?: number | null;
  LateValidityDaysPast?: number | null;
  LateValidityNote?: string | null;
  LateValidityReceivedDate?: string | null;
  LateValidityValidUntil?: string | null;
  AggregateGroups?: PurchaseOrderDTOAggregateGroup[];
}

export interface PurchaseOrderLine {
  key: number;
  clientKey: string;
  persistedId?: number;
  persistedClientKey?: string | null;
  description: string;
  quantity: string;
  uom: string;
  unitPrice: string;
  discountEnabled: boolean;
  discountPercent: string;
  quotationItemNo: number | null;
  quotationSubNo: number | null;
  lineKind: PurchaseOrderLineKind;
  groupKey: string;
  parentDescription: string;
  descriptionLines: string[];
  quotedUnitPriceMinor?: number | null;
  remainingQuantityScaled?: number | null;
  aggregateKey: number | null;
  matchOrigin?: "auto" | "manual";
}

export interface PurchaseOrderAggregateGroupState {
  key: number;
  persistedId?: number;
  title: string;
  orderedQuantity: string;
  orderedUoM: string;
  showChildrenToCustomer: boolean;
}

export interface PurchaseOrderHeader {
  billingAddress: string;
  deliveryAddress: string;
  shipToCode: string;
  contactEmail: string;
  contactPhone: string;
  poNumber: string;
  poDate: string;
  receivedDate: string;
  requestedDeliveryDate: string;
  paymentTerms: string;
  incoterms: string;
  businessCategory: PurchaseOrderBusinessCategory;
  confirmationRequested: boolean;
}

export interface PurchaseOrderEditorState {
  orderId: number;
  quoteNumber: string;
  customerName: string;
  sourceRevision: number;
  sourceState: PurchaseOrderSourceState;
  printedTotalsKnown: boolean;
  currency: string;
  taxZone: string;
  taxType: string;
  serviceCategory: string;
  taxCategory: string;
  header: PurchaseOrderHeader;
  lines: PurchaseOrderLine[];
  ppnBps: number;
  printedTotals: PurchaseOrderPrintedTotals;
  version: number;
  baseline: string;
  nextKey: number;
  aggregateGroups: PurchaseOrderAggregateGroupState[];
  nextAggregateKey: number;
  saving: boolean;
  error: string | null;
}

export function newPurchaseOrderLineKey(): string {
  try {
    const id: unknown = globalThis.crypto?.randomUUID?.();
    if (typeof id === "string" && id.length > 0) return `client:${id}`;
  } catch {
  }
  return `client:local-${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffffffff).toString(36)}`;
}

export type PurchaseOrderEditorAction =
  | { type: "headerChanged"; patch: Partial<PurchaseOrderHeader> }
  | { type: "lineChanged"; key: number; patch: Partial<PurchaseOrderLine> }
  | { type: "lineAdded"; uom: string }
  | { type: "lineAddedFromSource"; uom: string; quotationItemNo: number; quotationSubNo: number | null }
  | { type: "lineRemoved"; key: number }
  | { type: "linesReplaced"; lines: PurchaseOrderLine[] }
  | { type: "aggregateAdded"; group: PurchaseOrderAggregateGroupState; lineKeys: number[] }
  | {
      type: "aggregateChanged";
      key: number;
      patch: Partial<
        Pick<
          PurchaseOrderAggregateGroupState,
          "title" | "orderedQuantity" | "orderedUoM" | "showChildrenToCustomer"
        >
      >;
    }
  | { type: "aggregateUngrouped"; key: number }
  | { type: "aggregatePruned" }
  | {
      type: "sourceBasisChanged";
      patch: Partial<
        Pick<
          PurchaseOrderEditorState,
          "taxZone" | "taxType" | "serviceCategory" | "taxCategory"
        >
      >;
    }
  | { type: "currencyChanged"; code: string; from: CurrencyInfo; to: CurrencyInfo }
  | { type: "created"; orderId: number; version: number }
  | { type: "saveStarted" }
  | { type: "saveConflict" }
  | { type: "saveStopped" }
  | { type: "versionAdopted"; version: number }
  | { type: "valuesReplaced"; header: PurchaseOrderHeader; lines: PurchaseOrderLine[] }
  | { type: "saveFailed"; error: string }
  | { type: "saveSucceeded"; order: PurchaseOrderDTO; currency: CurrencyInfo };

export interface PurchaseOrderAggregateGroupInput {
  Title: string;
  OrderedQuantityScaled: number;
  OrderedUoM: string;
  ShowChildrenToCustomer: boolean;
}

export interface PurchaseOrderItemInput {
  ID?: number | null;
  ClientKey?: string | null;
  QuotationItemNo?: number | null;
  QuotationSubNo?: number | null;
  LineKind: PurchaseOrderLineKind;
  Description: string;
  QuantityScaled: number;
  UoM: string;
  UnitPriceMinor: number;
  DiscountEnabled: boolean;
  DiscountPercent: number;
  GroupKey: string;
  ParentDescription: string;
  DescriptionLines: string[];
  AggregateGroupIndex?: number;
}

export interface PurchaseOrderUpdateInput {
  ID: number;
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
  BusinessCategory: PurchaseOrderBusinessCategory;
  ConfirmationRequested: boolean;
  Items: PurchaseOrderItemInput[];
  AggregateGroups: PurchaseOrderAggregateGroupInput[];
  DiscountPercent: number;
  AdjustmentMinor: number;
  Currency: string;
  TaxZone: string;
  TaxType: string;
  ServiceCategory: string;
  ExpectedVersion: number;
  Overwrite: boolean;
  AcceptPastValidity?: boolean;
  LateValidityNote?: string;
}

export interface PurchaseOrderVarianceBadge {
  kind: "unsold" | "quantityExtra" | "priceLoss" | "priceExtra";
  tone: "neutral" | "positive" | "danger";
  label: string;
}

export function purchaseOrderVarianceBadges(input: {
  quantityScaled: number;
  unitPriceMinor: number | null;
  quotedUnitPriceMinor?: number | null;
  remainingQuantityScaled?: number | null;
}, currency: CurrencyInfo): PurchaseOrderVarianceBadge[] {
  const badges: PurchaseOrderVarianceBadge[] = [];
  const remaining = input.remainingQuantityScaled;
  if (
    typeof remaining === "number" &&
    Number.isFinite(remaining) &&
    remaining >= 0 &&
    Number.isFinite(input.quantityScaled) &&
    input.quantityScaled > 0
  ) {
    if (input.quantityScaled < remaining) {
      badges.push({
        kind: "unsold",
        tone: "neutral",
        label: `${formatQuantityScaled(remaining - input.quantityScaled)} remaining (Unsold)`,
      });
    } else if (input.quantityScaled > remaining) {
      badges.push({
        kind: "quantityExtra",
        tone: "positive",
        label: `+${formatQuantityScaled(input.quantityScaled - remaining)} over quoted (Extra income)`,
      });
    }
  }
  const baseline = input.quotedUnitPriceMinor;
  if (
    typeof baseline === "number" &&
    Number.isFinite(baseline) &&
    baseline >= 0 &&
    typeof input.unitPriceMinor === "number" &&
    Number.isFinite(input.unitPriceMinor)
  ) {
    const difference = input.unitPriceMinor - baseline;
    if (difference < 0) {
      badges.push({
        kind: "priceLoss",
        tone: "danger",
        label: `−${formatMoney(currency, -difference)}/unit vs quoted (Price loss)`,
      });
    } else if (difference > 0) {
      badges.push({
        kind: "priceExtra",
        tone: "positive",
        label: `+${formatMoney(currency, difference)}/unit vs quoted (Price extra income)`,
      });
    }
  }
  return badges;
}

export function formatQuantityScaled(scaled: number): string {
  if (!Number.isFinite(scaled) || scaled <= 0) return "0";
  const whole = Math.trunc(scaled / QUANTITY_SCALE);
  const fraction = String(scaled % QUANTITY_SCALE)
    .padStart(4, "0")
    .replace(/0+$/, "");
  return fraction === "" ? String(whole) : `${whole}.${fraction}`;
}

export function formatUnitPriceMinor(
  currency: CurrencyInfo,
  minor: number
): string {
  return formatMoney(currency, minor);
}

export function purchaseOrderPpnBps(
  zone: string,
  taxType: string,
  serviceCategory: string,
  legacyCategory: string
): number | null {
  let type = taxType;
  let service = serviceCategory;
  if (type === "") {
    if (zone === "FTZ") {
      if (legacyCategory !== "") return null;
      type = "Goods";
    } else {
      const mapped = legacyPOToTaxType(legacyCategory);
      if (mapped === null) return null;
      type = mapped.taxType;
      service = mapped.serviceCategory;
    }
  }
  if (zone !== "FTZ" && zone !== "NonFTZ") return null;
  if (type === "Goods") {
    if (service !== "") return null;
    return zone === "NonFTZ" ? 1100 : 0;
  }
  if (type === "Services") {
    if (service !== "NonConstruction" && service !== "Construction") return null;
    return 0;
  }
  return null;
}

function legacyPOToTaxType(
  category: string
): { taxType: string; serviceCategory: string } | null {
  switch (category) {
    case "SupplyOnly":
      return { taxType: "Goods", serviceCategory: "" };
    case "SupplyInstall":
      return { taxType: "Services", serviceCategory: "NonConstruction" };
    case "SupplyInstallConstruction":
      return { taxType: "Services", serviceCategory: "Construction" };
    default:
      return null;
  }
}

export function sourceStateOf(
  order: Pick<PurchaseOrderDTO, "SourceState" | "SourceMissing" | "QuotationID">
): PurchaseOrderSourceState {
  if (
    order.SourceState === "live" ||
    order.SourceState === "never" ||
    order.SourceState === "former"
  ) {
    return order.SourceState;
  }
  if (order.SourceMissing === true) return "former";
  if ((order.QuotationID ?? 0) > 0) return "live";
  return "never";
}

export function printedTotalsKnownOf(
  order: Pick<PurchaseOrderDTO, "PrintedTotalsKnown" | "SourceState" | "SourceMissing" | "QuotationID">
): boolean {
  if (order.PrintedTotalsKnown !== undefined) return order.PrintedTotalsKnown;
  return sourceStateOf(order) !== "never";
}

export interface BlankPurchaseOrderOptions {
  currency: string;
  taxZone: string;
  taxType: string;
  serviceCategory: string;
  taxCategory?: string;
  receivedDate: string;
  paymentTerms?: string;
  incoterms?: string;
}

export function blankPurchaseOrderDraft(
  options: BlankPurchaseOrderOptions
): PurchaseOrderDTO {
  const taxCategory = options.taxCategory ?? "";
  return {
    PODate: null,
    RequestedDeliveryDate: null,
    UUID: "",
    State: "draft",
    QuoteNumber: "",
    CustomerName: "",
    BillingAddress: "",
    DeliveryAddress: "",
    ShipToCode: "",
    ContactEmail: "",
    ContactPhone: "",
    PONumber: "",
    ReceivedDate: options.receivedDate,
    Incoterms: options.incoterms ?? "",
    Currency: options.currency,
    TaxZone: options.taxZone,
    TaxType: options.taxType,
    ServiceCategory: options.serviceCategory,
    TaxCategory: taxCategory,
    BusinessCategory: "",
    AdjustmentReason: "",
    CreatedAt: "",
    UpdatedAt: "",
    Items: [],
    ID: 0,
    QuotationID: 0,
    SourceRevision: 0,
    CustomerID: 0,
    PaymentTerms: options.paymentTerms ?? "",
    DiscountPercent: 0,
    PpnBps:
      purchaseOrderPpnBps(
        options.taxZone,
        options.taxType,
        options.serviceCategory,
        taxCategory
      ) ?? 0,
    SubtotalMinor: 0,
    DiscountMinor: 0,
    PpnMinor: 0,
    AdjustmentMinor: 0,
    GrandTotalMinor: 0,
    PrintedSubtotalMinor: 0,
    PrintedDiscountMinor: 0,
    PrintedPpnMinor: 0,
    PrintedGrandTotalMinor: 0,
    SavedAt: null,
    SavedBy: null,
    PdfAbsentConfirmed: false,
    SourceMissing: true,
    SourceState: "never",
    PrintedTotalsKnown: false,
    ConfirmationNumber: null,
    ConfirmationAssignedAt: null,
    ConfirmationWarn: false,
    Version: 0,
  };
}

function isAdjustmentReasonWhitespace(codePoint: number): boolean {
  return (
    (codePoint >= 0x0009 && codePoint <= 0x000d) ||
    codePoint === 0x0020 ||
    codePoint === 0x0085 ||
    codePoint === 0x00a0 ||
    codePoint === 0x1680 ||
    (codePoint >= 0x2000 && codePoint <= 0x200a) ||
    codePoint === 0x2028 ||
    codePoint === 0x2029 ||
    codePoint === 0x202f ||
    codePoint === 0x205f ||
    codePoint === 0x3000
  );
}

export function trimAdjustmentReason(value: string): string {
  const characters = Array.from(value);
  let start = 0;
  let end = characters.length;
  while (
    start < end &&
    isAdjustmentReasonWhitespace(characters[start].codePointAt(0)!)
  ) {
    start++;
  }
  while (
    end > start &&
    isAdjustmentReasonWhitespace(characters[end - 1].codePointAt(0)!)
  ) {
    end--;
  }
  return characters.slice(start, end).join("");
}

export interface PurchaseOrderLineCalculation {
  grossMinor: number;
  discountMinor: number;
  netMinor: number;
}

export interface PurchaseOrderTotals {
  grossMinor: number | null;
  rowDiscountMinor: number | null;
  subtotalMinor: number;
  discountMinor: number;
  afterDiscountMinor: number;
  ppnMinor: number;
  grandTotalMinor: number;
}

export interface PurchaseOrderCalculation {
  lines: Array<PurchaseOrderLineCalculation | null>;
  totals: PurchaseOrderTotals | null;
  error: string | null;
}

function basisPointsMinor(amount: number, bps: number): number | null {
  return toMoneyMinor((BigInt(amount) * BigInt(bps)) / 10000n);
}

export function calculatePurchaseOrder(
  state: PurchaseOrderEditorState,
  currency: CurrencyInfo
): PurchaseOrderCalculation {
  const lineResults: Array<PurchaseOrderLineCalculation | null> = [];
  let grossTotal = 0n;
  let rowDiscountTotal = 0n;
  let subtotal = 0n;
  let firstError: string | null = null;

  for (let index = 0; index < state.lines.length; index++) {
    const line = state.lines[index];
    const quantity = parseQuantityScaled(line.quantity);
    if (quantity === null) {
      lineResults.push(null);
      firstError ??= `Line ${index + 1}: quantity must be positive with up to 4 decimal places and within the supported range.`;
      continue;
    }
    const price = parseUnitPriceMinor(currency, line.unitPrice);
    if (price === null) {
      lineResults.push(null);
      firstError ??= `Line ${index + 1}: unit price must be a nonnegative ${currency.code} amount within the supported range.`;
      continue;
    }
    const percent = parseDiscountPercent(line.discountPercent);
    if (percent === null) {
      lineResults.push(null);
      firstError ??= `Line ${index + 1}: discount must be between 0 and ${MAX_DISCOUNT_PERCENT}.`;
      continue;
    }
    const gross = lineGrossMinor(quantity, price);
    if (gross === null) {
      lineResults.push(null);
      firstError ??= `Line ${index + 1}: the line total exceeds the supported amount range.`;
      continue;
    }
    const discount = line.discountEnabled ? rowDiscountMinor(gross, percent) : 0;
    if (discount === null) {
      lineResults.push(null);
      firstError ??= `Line ${index + 1}: the line discount exceeds the supported amount range.`;
      continue;
    }
    const net = gross - discount;
    lineResults.push({ grossMinor: gross, discountMinor: discount, netMinor: net });
    grossTotal += BigInt(gross);
    rowDiscountTotal += BigInt(discount);
    subtotal += BigInt(net);
  }

  const error = firstError;
  if (error !== null) {
    return { lines: lineResults, totals: null, error };
  }

  const subtotalMinor = toMoneyMinor(subtotal);
  if (subtotalMinor === null) {
    return {
      lines: lineResults,
      totals: null,
      error: "The subtotal exceeds the supported amount range.",
    };
  }

  const ppn = basisPointsMinor(subtotalMinor, state.ppnBps);
  if (ppn === null) {
    return {
      lines: lineResults,
      totals: null,
      error: "PPN exceeds the supported amount range.",
    };
  }
  const grandBig = BigInt(subtotalMinor) + BigInt(ppn);
  if (grandBig > BigInt(MAX_EXACT_MINOR)) {
    return {
      lines: lineResults,
      totals: null,
      error: "The purchase order total exceeds the supported amount range.",
    };
  }

  return {
    lines: lineResults,
    totals: {
      grossMinor: toMoneyMinor(grossTotal),
      rowDiscountMinor: toMoneyMinor(rowDiscountTotal),
      subtotalMinor,
      discountMinor: 0,
      afterDiscountMinor: subtotalMinor,
      ppnMinor: ppn,
      grandTotalMinor: Number(grandBig),
    },
    error: null,
  };
}

export const MAX_PAYMENT_TERMS_LENGTH = 500;

export const MAX_PARENT_DESCRIPTION_LENGTH = 500;
export const MAX_DESCRIPTION_LINES = 50;
export const MAX_DESCRIPTION_LINE_LENGTH = 500;

export function characterCount(value: string): number {
  return Array.from(value).length;
}

export function validDateField(raw: string): boolean {
  const text = raw.trim();
  if (text === "") return true;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function headerFromOrder(
  order: PurchaseOrderDTO,
  currency: CurrencyInfo
): PurchaseOrderHeader {
  return {
    billingAddress: order.BillingAddress,
    deliveryAddress: order.DeliveryAddress,
    shipToCode: order.ShipToCode,
    contactEmail: order.ContactEmail,
    contactPhone: order.ContactPhone,
    poNumber: order.PONumber,
    poDate: order.PODate ?? "",
    receivedDate: order.ReceivedDate,
    requestedDeliveryDate: order.RequestedDeliveryDate ?? "",
    paymentTerms: order.PaymentTerms,
    incoterms: order.Incoterms,
    businessCategory: isPurchaseOrderBusinessCategory(order.BusinessCategory ?? "")
      ? (order.BusinessCategory as Exclude<PurchaseOrderBusinessCategory, "">)
      : "",
    confirmationRequested: order.ConfirmationRequested ?? false,
  };
}

export function initialPurchaseOrderEditorState(
  order: PurchaseOrderDTO,
  currency: CurrencyInfo
): PurchaseOrderEditorState {
  const groupKeyByID = new Map<number, number>();
  const aggregateGroups: PurchaseOrderAggregateGroupState[] = (
    order.AggregateGroups ?? []
  ).map((entry, index) => {
    if (typeof entry.ID === "number" && entry.ID > 0) {
      groupKeyByID.set(entry.ID, index);
    }
    return {
      key: index,
      persistedId: entry.ID,
      title: entry.Title,
      orderedQuantity: formatQuantityScaled(entry.OrderedQuantityScaled),
      orderedUoM: entry.OrderedUoM,
      showChildrenToCustomer: entry.ShowChildrenToCustomer ?? false,
    };
  });
  const lines = order.Items.map((item, index) => ({
    key: index,
    clientKey:
      typeof item.ClientKey === "string" && item.ClientKey !== ""
        ? item.ClientKey
        : newPurchaseOrderLineKey(),
    persistedId: item.ID,
    persistedClientKey: item.ClientKey ?? null,
    description: item.Description,
    quantity: formatQuantityScaled(item.QuantityScaled),
    uom: item.UoM,
    unitPrice: formatUnitPriceMinor(currency, item.UnitPriceMinor),
    discountEnabled: item.DiscountEnabled ?? false,
    discountPercent: String(item.DiscountPercent ?? 0),
    quotationItemNo: item.QuotationItemNo ?? null,
    quotationSubNo: item.QuotationSubNo ?? null,
    lineKind: purchaseOrderLineKindOf(item.LineKind),
    groupKey: item.GroupKey ?? "",
    parentDescription: item.ParentDescription ?? "",
    descriptionLines: item.DescriptionLines ?? [],
    quotedUnitPriceMinor: item.QuotedUnitPriceMinor ?? null,
    remainingQuantityScaled: item.RemainingQuantityScaled ?? null,
    aggregateKey:
      typeof item.AggregateGroupID === "number" && item.AggregateGroupID > 0
        ? groupKeyByID.get(item.AggregateGroupID) ?? null
        : null,
  }));
  const state: PurchaseOrderEditorState = {
    orderId: order.ID,
    quoteNumber: order.QuoteNumber,
    customerName: order.CustomerName,
    sourceRevision: order.SourceRevision,
    sourceState: sourceStateOf(order),
    printedTotalsKnown: printedTotalsKnownOf(order),
    currency: order.Currency,
    taxZone: order.TaxZone,
    taxType:
      order.TaxType !== undefined && order.TaxType !== ""
        ? order.TaxType
        : legacyTaxType(order.TaxCategory),
    serviceCategory:
      order.ServiceCategory !== undefined && order.ServiceCategory !== ""
        ? order.ServiceCategory
        : legacyServiceCategory(order.TaxCategory),
    taxCategory: order.TaxCategory,
    header: headerFromOrder(order, currency),
    lines,
    ppnBps: order.PpnBps ?? 0,
    printedTotals: {
      subtotalMinor: order.PrintedSubtotalMinor ?? 0,
      discountMinor: order.PrintedDiscountMinor ?? 0,
      ppnMinor: order.PrintedPpnMinor ?? 0,
      grandTotalMinor: order.PrintedGrandTotalMinor ?? 0,
    },
    version: order.Version,
    baseline: "",
    nextKey: lines.length,
    aggregateGroups,
    nextAggregateKey: aggregateGroups.length,
    saving: false,
    error: null,
  };
  state.baseline = serializePurchaseOrderEditor(state);
  return state;
}

export function serializePurchaseOrderEditor(
  state: PurchaseOrderEditorState
): string {
  const positionByGroupKey = new Map<number, number>();
  state.aggregateGroups.forEach((group, index) => {
    positionByGroupKey.set(group.key, index + 1);
  });
  return JSON.stringify({
    header: state.header,
    currency: state.currency,
    taxZone: state.taxZone,
    taxType: state.taxType,
    serviceCategory: state.serviceCategory,
    taxCategory: state.taxCategory,
    aggregateGroups: state.aggregateGroups.map((group) => ({
      title: group.title,
      orderedQuantity: group.orderedQuantity,
      orderedUoM: group.orderedUoM,
      showChildrenToCustomer: group.showChildrenToCustomer,
    })),
    lines: state.lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      uom: line.uom,
      unitPrice: line.unitPrice,
      discountEnabled: line.discountEnabled,
      discountPercent: line.discountPercent,
      quotationItemNo: line.quotationItemNo,
      quotationSubNo: line.quotationSubNo,
      lineKind: line.lineKind,
      groupKey: line.groupKey,
      parentDescription: line.parentDescription,
      descriptionLines: line.descriptionLines,
      aggregateIndex:
        line.aggregateKey === null
          ? 0
          : positionByGroupKey.get(line.aggregateKey) ?? 0,
    })),
  });
}

export function isPurchaseOrderDirty(state: PurchaseOrderEditorState): boolean {
  return serializePurchaseOrderEditor(state) !== state.baseline;
}

export const CONFIRMATION_NUMBER_NOT_ASSIGNED = "Not assigned";

export function confirmationNumberOf(order: PurchaseOrderDTO): string {
  return (order.ConfirmationNumber ?? "").trim();
}

export function confirmationNumberLabel(order: PurchaseOrderDTO): string {
  const number = confirmationNumberOf(order);
  return number === "" ? CONFIRMATION_NUMBER_NOT_ASSIGNED : number;
}

export function canAssignConfirmationNumber(order: PurchaseOrderDTO): boolean {
  return order.State === "saved" && confirmationNumberOf(order) === "";
}

export function latestPersistedVersion(
  orderId: number,
  stateVersion: number,
  retained: { id: number; version: number } | null
): number {
  if (retained === null || retained.id !== orderId) return stateVersion;
  return Math.max(stateVersion, retained.version);
}

export function buildPurchaseOrderUpdate(
  state: PurchaseOrderEditorState,
  currency: CurrencyInfo
): { input: PurchaseOrderUpdateInput | null; error: string | null } {
  if (!validDateField(state.header.poDate)) {
    return { input: null, error: "PO date must be YYYY-MM-DD." };
  }
  if (state.header.receivedDate.trim() === "" || !validDateField(state.header.receivedDate)) {
    return { input: null, error: "Received date must be YYYY-MM-DD." };
  }
  if (!validDateField(state.header.requestedDeliveryDate)) {
    return {
      input: null,
      error: "Requested delivery date must be YYYY-MM-DD.",
    };
  }
  const paymentTerms = state.header.paymentTerms.trim();
  if (characterCount(paymentTerms) > MAX_PAYMENT_TERMS_LENGTH) {
    return {
      input: null,
      error: `Payment terms must be ${MAX_PAYMENT_TERMS_LENGTH} characters or fewer.`,
    };
  }
  const aggregateError = validateAggregateLayout(state, currency);
  if (aggregateError !== null) {
    return { input: null, error: aggregateError };
  }
  const aggregatePayload = buildAggregatePayload(state.aggregateGroups, state.lines);
  if (aggregatePayload.error !== null) {
    return { input: null, error: aggregatePayload.error };
  }

  const items: PurchaseOrderItemInput[] = [];
  for (let index = 0; index < state.lines.length; index++) {
    const line = state.lines[index];
    const quantity = parseQuantityScaled(line.quantity);
    if (quantity === null) {
      return {
        input: null,
        error: `Line ${index + 1}: quantity must be positive with up to 4 decimal places and within the supported range.`,
      };
    }
    const price = parseUnitPriceMinor(currency, line.unitPrice);
    if (price === null) {
      return {
        input: null,
        error: `Line ${index + 1}: unit price must be a nonnegative ${currency.code} amount within the supported range.`,
      };
    }
    const discountPercent = parseDiscountPercent(line.discountPercent);
    if (discountPercent === null) {
      return {
        input: null,
        error: `Line ${index + 1}: discount must be between 0 and ${MAX_DISCOUNT_PERCENT}.`,
      };
    }
    if (characterCount(line.parentDescription) > MAX_PARENT_DESCRIPTION_LENGTH) {
      return {
        input: null,
        error: `Line ${index + 1}: the split-line title must be ${MAX_PARENT_DESCRIPTION_LENGTH} characters or fewer.`,
      };
    }
    if (line.descriptionLines.length > MAX_DESCRIPTION_LINES) {
      return {
        input: null,
        error: `Line ${index + 1}: at most ${MAX_DESCRIPTION_LINES} description lines are allowed.`,
      };
    }
    for (const descriptionLine of line.descriptionLines) {
      if (characterCount(descriptionLine) > MAX_DESCRIPTION_LINE_LENGTH) {
        return {
          input: null,
          error: `Line ${index + 1}: each description line must be ${MAX_DESCRIPTION_LINE_LENGTH} characters or fewer.`,
        };
      }
    }
    const aggregateGroupIndex =
      line.aggregateKey === null
        ? 0
        : aggregatePayload.indexByGroupKey.get(line.aggregateKey) ?? 0;
    items.push({
      ID: line.persistedId ?? null,
      ClientKey: line.clientKey,
      QuotationItemNo: line.quotationItemNo,
      QuotationSubNo: line.quotationSubNo,
      LineKind: line.lineKind,
      Description: line.description,
      QuantityScaled: quantity,
      UoM: line.uom,
      UnitPriceMinor: price,
      DiscountEnabled: line.discountEnabled,
      DiscountPercent: discountPercent,
      GroupKey: line.groupKey,
      ParentDescription: line.parentDescription,
      DescriptionLines: line.descriptionLines,
      ...(aggregateGroupIndex > 0 ? { AggregateGroupIndex: aggregateGroupIndex } : {}),
    });
  }
  const calculation = calculatePurchaseOrder(state, currency);
  if (calculation.error !== null) {
    return { input: null, error: calculation.error };
  }

  return {
    input: {
      ID: state.orderId,
      BillingAddress: state.header.billingAddress,
      DeliveryAddress: state.header.deliveryAddress,
      ShipToCode: state.header.shipToCode,
      ContactEmail: state.header.contactEmail,
      ContactPhone: state.header.contactPhone,
      PONumber: state.header.poNumber,
      PODate: state.header.poDate,
      ReceivedDate: state.header.receivedDate,
      RequestedDeliveryDate: state.header.requestedDeliveryDate,
      Incoterms: state.header.incoterms,
      PaymentTerms: paymentTerms,
      BusinessCategory: state.header.businessCategory,
      AdjustmentReason: "",
      ConfirmationRequested: state.header.confirmationRequested,
      Items: items,
      AggregateGroups: aggregatePayload.groups,
      DiscountPercent: 0,
      AdjustmentMinor: 0,
      Currency: state.sourceState !== "live" ? state.currency : "",
      TaxZone: state.sourceState !== "live" ? state.taxZone : "",
      TaxType: state.sourceState !== "live" ? state.taxType : "",
      ServiceCategory: state.sourceState !== "live" ? state.serviceCategory : "",
      ExpectedVersion: state.version,
      Overwrite: false,
    },
    error: null,
  };
}

export interface ValidationBlocker {
  key: string;
  label: string;
  message: string;
  fieldLabel: string;
}

export function listValidationBlockers(
  state: PurchaseOrderEditorState,
  currency: CurrencyInfo
): ValidationBlocker[] {
  const blockers: ValidationBlocker[] = [];
  if (!validDateField(state.header.poDate)) {
    blockers.push({
      key: "header:poDate",
      label: "PO date",
      message: "PO date must be YYYY-MM-DD.",
      fieldLabel: "PO date",
    });
  }
  if (state.header.receivedDate.trim() === "" || !validDateField(state.header.receivedDate)) {
    blockers.push({
      key: "header:receivedDate",
      label: "Received date",
      message: "Received date must be YYYY-MM-DD.",
      fieldLabel: "Received date",
    });
  }
  if (!validDateField(state.header.requestedDeliveryDate)) {
    blockers.push({
      key: "header:requestedDeliveryDate",
      label: "Requested delivery date",
      message: "Requested delivery date must be YYYY-MM-DD.",
      fieldLabel: "Requested delivery date",
    });
  }
  const paymentTerms = state.header.paymentTerms.trim();
  if (characterCount(paymentTerms) > MAX_PAYMENT_TERMS_LENGTH) {
    blockers.push({
      key: "header:paymentTerms",
      label: "Payment terms",
      message: `Payment terms must be ${MAX_PAYMENT_TERMS_LENGTH} characters or fewer.`,
      fieldLabel: "Payment terms",
    });
  }
  const aggregateError = validateAggregateLayout(state, currency);
  if (aggregateError !== null) {
    blockers.push({
      key: "aggregate:layout",
      label: "Aggregate lines",
      message: aggregateError,
      fieldLabel: "Aggregate lines",
    });
  }
  state.lines.forEach((line, index) => {
    const display = `Line ${index + 1}`;
    if (parseQuantityScaled(line.quantity) === null) {
      blockers.push({
        key: `line:${index + 1}:quantity`,
        label: `${display} quantity`,
        message: `Line ${index + 1}: quantity must be positive with up to 4 decimal places and within the supported range.`,
        fieldLabel: `Quantity for line ${index + 1}`,
      });
    }
    if (parseUnitPriceMinor(currency, line.unitPrice) === null) {
      blockers.push({
        key: `line:${index + 1}:unitPrice`,
        label: `${display} unit price`,
        message: `Line ${index + 1}: unit price must be a nonnegative ${currency.code} amount within the supported range.`,
        fieldLabel: `Unit price for line ${index + 1}`,
      });
    }
    if (parseDiscountPercent(line.discountPercent) === null) {
      blockers.push({
        key: `line:${index + 1}:discount`,
        label: `${display} discount`,
        message: `Line ${index + 1}: discount must be between 0 and ${MAX_DISCOUNT_PERCENT}.`,
        fieldLabel: `Discount percentage for line ${index + 1}`,
      });
    }
    if (characterCount(line.parentDescription) > MAX_PARENT_DESCRIPTION_LENGTH) {
      blockers.push({
        key: `line:${index + 1}:parentDescription`,
        label: `${display} split-line title`,
        message: `Line ${index + 1}: the split-line title must be ${MAX_PARENT_DESCRIPTION_LENGTH} characters or fewer.`,
        fieldLabel: `Description for line ${index + 1}`,
      });
    }
    if (line.descriptionLines.length > MAX_DESCRIPTION_LINES) {
      blockers.push({
        key: `line:${index + 1}:descriptionLines`,
        label: `${display} description lines`,
        message: `Line ${index + 1}: at most ${MAX_DESCRIPTION_LINES} description lines are allowed.`,
        fieldLabel: `Description for line ${index + 1}`,
      });
    }
    for (const descriptionLine of line.descriptionLines) {
      if (characterCount(descriptionLine) > MAX_DESCRIPTION_LINE_LENGTH) {
        blockers.push({
          key: `line:${index + 1}:descriptionLine`,
          label: `${display} description line`,
          message: `Line ${index + 1}: each description line must be ${MAX_DESCRIPTION_LINE_LENGTH} characters or fewer.`,
          fieldLabel: `Description for line ${index + 1}`,
        });
        break;
      }
    }
  });
  const calculation = calculatePurchaseOrder(state, currency);
  if (calculation.error !== null && !blockers.some((entry) => entry.message === calculation.error)) {
    blockers.push({
      key: "calculation:error",
      label: "Totals",
      message: calculation.error,
      fieldLabel: "Totals",
    });
  }
  return blockers;
}

export function purchaseOrderEditorReducer(
  state: PurchaseOrderEditorState,
  action: PurchaseOrderEditorAction
): PurchaseOrderEditorState {
  switch (action.type) {
    case "headerChanged":
      return {
        ...state,
        header: { ...state.header, ...action.patch },
      };
    case "lineChanged":
      return {
        ...state,
        lines: state.lines.map((line) =>
          line.key === action.key ? { ...line, ...action.patch } : line
        ),
      };
    case "lineAdded":
      return {
        ...state,
        lines: [
          ...state.lines,
          {
            key: state.nextKey,
            clientKey: newPurchaseOrderLineKey(),
            persistedId: undefined,
            persistedClientKey: null,
            description: "",
            quantity: "1",
            uom: action.uom,
            unitPrice: "0",
            discountEnabled: false,
            discountPercent: "0",
            quotationItemNo: null,
            quotationSubNo: null,
            lineKind: "extra",
            groupKey: "",
            parentDescription: "",
            descriptionLines: [],
            aggregateKey: null,
          },
        ],
        nextKey: state.nextKey + 1,
      };
    case "lineAddedFromSource":
      return {
        ...state,
        lines: [
          ...state.lines,
          {
            key: state.nextKey,
            clientKey: newPurchaseOrderLineKey(),
            persistedId: undefined,
            persistedClientKey: null,
            description: "",
            quantity: "1",
            uom: action.uom,
            unitPrice: "0",
            discountEnabled: false,
            discountPercent: "0",
            quotationItemNo: action.quotationItemNo,
            quotationSubNo: action.quotationSubNo,
            lineKind: "quotation",
            groupKey: "",
            parentDescription: "",
            descriptionLines: [],
            aggregateKey: null,
          },
        ],
        nextKey: state.nextKey + 1,
      };
    case "lineRemoved": {
      return pruneEmptyAggregates({
        ...state,
        lines: state.lines.filter((line) => line.key !== action.key),
      });
    }
    case "linesReplaced": {
      const highest = action.lines.reduce((max, line) => Math.max(max, line.key + 1), 0);
      return {
        ...state,
        lines: action.lines,
        nextKey: Math.max(state.nextKey, highest),
      };
    }
    case "aggregateAdded": {
      const exists = state.aggregateGroups.some(
        (group) => group.key === action.group.key
      );
      const lineKeys = new Set(action.lineKeys);
      return {
        ...state,
        aggregateGroups: exists
          ? state.aggregateGroups.map((group) =>
              group.key === action.group.key ? action.group : group
            )
          : [...state.aggregateGroups, action.group],
        lines: state.lines.map((line) =>
          lineKeys.has(line.key)
            ? { ...line, aggregateKey: action.group.key }
            : line
        ),
        nextAggregateKey: Math.max(state.nextAggregateKey, action.group.key + 1),
      };
    }
    case "aggregateChanged":
      return {
        ...state,
        aggregateGroups: state.aggregateGroups.map((group) =>
          group.key === action.key ? { ...group, ...action.patch } : group
        ),
      };
    case "aggregateUngrouped":
      return {
        ...state,
        aggregateGroups: state.aggregateGroups.filter(
          (group) => group.key !== action.key
        ),
        lines: ungroupAggregate(state.lines, action.key),
      };
    case "aggregatePruned":
      return pruneEmptyAggregates(state);
    case "sourceBasisChanged": {
      const next = { ...state, ...action.patch };
      if (action.patch.taxType === "Goods") next.serviceCategory = "";
      if (
        action.patch.taxType === "Services" &&
        (next.serviceCategory === "" || next.serviceCategory === undefined)
      ) {
        next.serviceCategory = "NonConstruction";
      }
      next.ppnBps =
        purchaseOrderPpnBps(
          next.taxZone,
          next.taxType,
          next.serviceCategory,
          next.taxCategory
        ) ?? 0;
      return next;
    }
    case "currencyChanged": {
      const lines = state.lines.map((line) => {
        const minor = parseUnitPriceMinor(action.from, line.unitPrice);
        return minor === null
          ? line
          : { ...line, unitPrice: formatMoney(action.to, minor) };
      });
      return { ...state, currency: action.code, lines };
    }
    case "created":
      return { ...state, orderId: action.orderId, version: action.version };
    case "saveStarted":
      return { ...state, saving: true, error: null };
    case "saveConflict":
      return { ...state, saving: false, error: null };
    case "saveStopped":
      return { ...state, saving: false, error: null };
    case "versionAdopted":
      return { ...state, version: action.version };
    case "valuesReplaced":
      return { ...state, header: action.header, lines: action.lines, error: null };
    case "saveFailed":
      return { ...state, saving: false, error: action.error };
    case "saveSucceeded": {
      const saved = initialPurchaseOrderEditorState(action.order, action.currency);
      const byAlias = new Map(
        state.lines.map((line) => [line.clientKey, line] as const)
      );
      const byID = new Map(
        state.lines
          .filter((line) => line.persistedId !== undefined)
          .map((line) => [line.persistedId as number, line] as const)
      );
      const lines = saved.lines.map((line) => {
        const previous =
          byAlias.get(line.clientKey) ??
          (line.persistedId !== undefined ? byID.get(line.persistedId) : undefined);
        if (previous === undefined) return line;
        return {
          ...line,
          clientKey: previous.clientKey,
          persistedClientKey: line.persistedClientKey,
        };
      });
      return { ...saved, lines, nextKey: Math.max(saved.nextKey, state.nextKey), nextAggregateKey: Math.max(saved.nextAggregateKey, state.nextAggregateKey) };
    }
    default:
      return state;
  }
}
