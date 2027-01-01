import type { CurrencyInfo } from "./format";

export interface ArchivedQuotationSummary {
  ID: number;
  QuoteNumber: string;
  RevisionNumber: number;
  CustomerName: string;
  Subject: string;
  Currency: string;
  CreatedAt: string;
  GrandTotal: number;
  DisplayGrand: string;
  Closed: boolean;
}

export function resolveCurrencyEntry(
  catalogue: readonly CurrencyInfo[] | null | undefined,
  code: string | null | undefined,
  fallback: CurrencyInfo
): CurrencyInfo {
  const want = (code ?? "").trim().toUpperCase();
  if (want !== "") {
    const found = catalogue?.find((entry) => entry.code === want);
    if (found) return found;
  }
  return fallback;
}

export function resolveLiveEntry(
  catalogue: readonly CurrencyInfo[] | null | undefined,
  companyCurrency: string | null | undefined,
  idrFallback: CurrencyInfo
): CurrencyInfo | null {
  const want = (companyCurrency ?? "").trim().toUpperCase();
  if (want === "" || want === "IDR") return idrFallback;
  return catalogue?.find((entry) => entry.code === want) ?? null;
}

export interface ArchivedQuotationSubItem {
  SubNo: number;
  Description: string;
  Details: string[];
  Qty: number;
  UoM: string;
  OriginalUnitPrice: number;
  DisplayOriginalUnit: string;
  DisplayOriginalTotal: string;
  MarginEnabled: boolean;
  MarginPercent: number;
  MarginAmount: number;
  DisplayMarginAmount: string;
  MarginalizedUnitPrice: number;
  DisplayMarginalizedUnit: string;
  MarginalizedTotal: number;
  DisplayMarginalizedTotal: string;
  DiscountEnabled: boolean;
  DiscountPercent: number;
  ListUnitPrice: number;
  DiscountAmount: number;
}

export interface ArchivedQuotationItem {
  ItemNo: number;
  Description: string;
  Qty: number;
  UoM: string;
  UnitPrice: number;
  DisplayUnitPrice: string;
  MarginEnabled: boolean;
  MarginPercent: number;
  MarginAmount: number;
  DiscountEnabled: boolean;
  DiscountPercent: number;
  ListUnitPrice: number;
  DiscountAmount: number;
  DisplayMarginAmount: string;
  OriginalTotal: number;
  DisplayOriginalTotal: string;
  MarginalizedUnitPrice: number;
  DisplayMarginalizedUnit: string;
  MarginalizedTotal: number;
  DisplayMarginalizedTotal: string;
  Subs: ArchivedQuotationSubItem[];
  ShowSubPrices: boolean;
}

export interface ArchivedQuotation extends ArchivedQuotationSummary {
  CustomerCode: number;
  CustomerAddress: string;
  RecipientName: string;
  RecipientAddress: string;
  Note: string;
  Incoterm: string;
  Currency: string;
  ValidityDays: number;
  PaymentTermDays: number;
  DisplayLeadTime: string;
  LeadTimeYears: number;
  LeadTimeMonths: number;
  LeadTimeWeeks: number;
  LeadTimeDays: number;
  DiscountPercent: number;
  TaxZone: string;
  TaxCategory: string;
  TaxType: string;
  ServiceCategory: string;
  TaxRateBps: number;
  OriginalSubtotal: number;
  OriginalDiscount: number;
  OriginalGrand: number;
  MarginalizedSubtotal: number;
  MarginalizedDiscount: number;
  MarginalizedGrand: number;
  PpnAmount: number;
  DisplayPpn: string;
  TaxAmount: number;
  MarginalizedAfterTax: number;
  ProfitAmount: number;
  NettProfit: number;
  DisplayOriginalSubtotal: string;
  DisplayOriginalDiscount: string;
  DisplayOriginalGrand: string;
  DisplayMarginalizedSubtotal: string;
  DisplayMarginalizedDiscount: string;
  DisplayMarginalizedGrand: string;
  DisplayTax: string;
  DisplayMarginalizedAfterTax: string;
  DisplayProfit: string;
  DisplayNett: string;
  Items: ArchivedQuotationItem[];
  HTMLSnapshot: string;
  AvailableRevisions: number[];
  ClosedAt?: string | null;
  ClosedByName: string;
  ClosedReason: string;
  ValidUntil?: string | null;
  ExpiredUnclosed: boolean;
  IssuedAt?: string;
  CanCorrectSameRevision?: boolean;
  SameRevisionCorrectionBlockedReason?: string;
}
