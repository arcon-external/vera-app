import type { PurchaseOrderDTO } from "./purchaseOrder";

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
