// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { markFeaturesTutorialComplete } from "./featuresTutorial";
import { ToastProvider } from "./toast";
import type { PurchaseOrderDraftLinkInput } from "./poDraftLink";
import type { PurchaseOrderDTO, PurchaseOrderUpdateInput } from "./purchaseOrder";

// Issue #497: the real top-level App wiring, not a re-implementation of it.
// App is rendered with only the desktop bindings replaced. Home -> Purchase
// Orders -> Link a Quotation opens the shared entry selector; confirming the
// exact pair hands it to the real editor, which saves the working copy, loads
// the review, and commits the link. This is the selector -> review -> link path
// in the production composition.

const mocks = vi.hoisted(() => ({
  restoreSession: vi.fn(),
  currentUser: vi.fn(),
  getCompany: vi.fn(),
  logout: vi.fn(),
  listDrafts: vi.fn(),
  listCustomers: vi.fn(),
  listPOSources: vi.fn(),
  listPORevisions: vi.fn(),
  validatePOSource: vi.fn(),
  getAvailability: vi.fn(),
  createBlank: vi.fn(),
  createDraft: vi.fn(),
  updateDraft: vi.fn(),
  previewLink: vi.fn(),
  linkSource: vi.fn(),
  documentState: vi.fn(),
  getUnits: vi.fn(),
  getCatalogue: vi.fn(),
  getProfile: vi.fn(),
  getLogo: vi.fn(),
  getLabels: vi.fn(),
  listClients: vi.fn(),
  listUsers: vi.fn(),
  listDeletionRequests: vi.fn(),
  listEmailChangeRequests: vi.fn(),
  myDeletionRequests: vi.fn(),
  myEmailChangeRequests: vi.fn(),
  version: vi.fn(),
  changelog: vi.fn(),
  updates: vi.fn(),
  review: vi.fn(),
  loadReconciliation: vi.fn(),
  saveReconciliation: vi.fn(),
}));

vi.mock("@backend/backend/AuthAPI", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/AuthAPI")>();
  return {
    ...actual,
    RestoreSession: (...args: unknown[]) => mocks.restoreSession(...args),
    CurrentUser: (...args: unknown[]) => mocks.currentUser(...args),
    GetCompany: (...args: unknown[]) => mocks.getCompany(...args),
    Logout: (...args: unknown[]) => mocks.logout(...args),
    MyDeletionRequests: (...args: unknown[]) => mocks.myDeletionRequests(...args),
    MyEmailChangeRequests: (...args: unknown[]) => mocks.myEmailChangeRequests(...args),
  };
});

vi.mock("@backend/backend/AdminAPI", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/AdminAPI")>();
  return {
    ...actual,
    GetCompanyUnits: (...args: unknown[]) => mocks.getUnits(...args),
    GetCurrencyCatalogue: (...args: unknown[]) => mocks.getCatalogue(...args),
    GetCompanyProfile: (...args: unknown[]) => mocks.getProfile(...args),
    GetCompanyLogo: (...args: unknown[]) => mocks.getLogo(...args),
    GetCompanyLabels: (...args: unknown[]) => mocks.getLabels(...args),
    ListClients: (...args: unknown[]) => mocks.listClients(...args),
    ListUsers: (...args: unknown[]) => mocks.listUsers(...args),
    ListDeletionRequests: (...args: unknown[]) => mocks.listDeletionRequests(...args),
    ListEmailChangeRequests: (...args: unknown[]) => mocks.listEmailChangeRequests(...args),
  };
});

vi.mock("@backend/backend/Quotation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/Quotation")>();
  return {
    ...actual,
    ClearDraftContext: vi.fn(async () => {}),
    ClearRevisionContext: vi.fn(async () => {}),
    SetDraftContext: vi.fn(async () => {}),
    SetRevisionContext: vi.fn(async () => {}),
    ListDrafts: (...args: unknown[]) => mocks.listDrafts(...args),
    ListCustomers: (...args: unknown[]) => mocks.listCustomers(...args),
    ListPOSourceQuotations: (...args: unknown[]) => mocks.listPOSources(...args),
    ListPOSourceRevisions: (...args: unknown[]) => mocks.listPORevisions(...args),
    ValidatePOSource: (...args: unknown[]) => mocks.validatePOSource(...args),
    GetQuotationAvailability: (...args: unknown[]) => mocks.getAvailability(...args),
    CreatePurchaseOrderBlankDraft: (...args: unknown[]) => mocks.createBlank(...args),
    CreatePurchaseOrderDraft: (...args: unknown[]) => mocks.createDraft(...args),
    UpdatePurchaseOrderDraft: (...args: unknown[]) => mocks.updateDraft(...args),
    PreviewPurchaseOrderDraftLink: (...args: unknown[]) => mocks.previewLink(...args),
    LinkPurchaseOrderDraftSource: (...args: unknown[]) => mocks.linkSource(...args),
    GetPurchaseOrderDocumentState: (...args: unknown[]) => mocks.documentState(...args),
    GetPurchaseOrderHistory: vi.fn(async () => []),
    AttachPurchaseOrderDocument: vi.fn(),
    RemovePurchaseOrderDocument: vi.fn(),
    FinalizePurchaseOrder: vi.fn(),
    CorrectPurchaseOrder: vi.fn(),
    GetPurchaseOrderReview: (...args: unknown[]) => mocks.review(...args),
    LoadPOReconciliation: (...args: unknown[]) =>
      mocks.loadReconciliation(...args),
    SavePOReconciliation: (...args: unknown[]) =>
      mocks.saveReconciliation(...args),
  };
});

vi.mock("@backend/backend/UpdateAPI", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/UpdateAPI")>();
  return {
    ...actual,
    Version: (...args: unknown[]) => mocks.version(...args),
    GetChangelog: (...args: unknown[]) => mocks.changelog(...args),
    CheckForUpdates: (...args: unknown[]) => mocks.updates(...args),
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const USER = {
  ID: 1,
  Email: "admin@example.com",
  DisplayName: "Ada Admin",
  Role: "admin",
};

const PROFILE = {
  LegalName: "PT Arcon Penta Persada",
  Address: "Jl. Test",
  Phone: "",
  Email: "",
  TaxID: "",
  Currency: "IDR",
  CanonicalUoM: "Lot",
};

const IDR = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before" as const,
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

const USD = {
  code: "USD",
  exponent: 2,
  symbol: "$",
  position: "before" as const,
  groupSep: ",",
  decimalSep: ".",
  symbolSpaced: false,
};

function blank(): PurchaseOrderDTO {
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
    ReceivedDate: "2026-10-22",
    Incoterms: "EXW",
    Currency: "IDR",
    TaxZone: "FTZ",
    TaxType: "Goods",
    ServiceCategory: "",
    TaxCategory: "",
    AdjustmentReason: "",
    CreatedAt: "",
    UpdatedAt: "",
    Items: [],
    ID: 0,
    QuotationID: 0,
    SourceRevision: 0,
    CustomerID: 0,
    PaymentTerms: "",
    DiscountPercent: 0,
    PpnBps: 0,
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

/** The row the shared selector creates: linked to the chosen revision. */
function linkedOrder(): PurchaseOrderDTO {
  return {
    ...blank(),
    ID: 41,
    UUID: "uuid-497-app",
    Version: 1,
    QuotationID: 12,
    SourceRevision: 0,
    SourceState: "live",
    SourceMissing: false,
    PrintedTotalsKnown: true,
    QuoteNumber: "1502260001",
    CustomerID: 2,
    CustomerName: "PT. Source",
    PaymentTerms: "30 days",
    Items: [
      {
        QuotationItemNo: 1,
        QuotationSubNo: null,
        LineNumber: 1,
        Description: "Source line 1",
        QuantityScaled: 10000,
        UoM: "Pc",
        UnitPriceMinor: 100,
        DiscountEnabled: false,
        DiscountPercent: 0,
        GrossMinor: 100,
        DiscountMinor: 0,
        NetMinor: 100,
      },
    ],
  };
}

let latestOrder: PurchaseOrderDTO;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
  // These flows do not test the Features Tutorial. It auto-opens 450ms after
  // a workspace is shown to an account that has not seen it; on a loaded
  // machine that real timer can fire mid-flow and cover the controls, so the
  // account starts with both tours seen.
  markFeaturesTutorialComplete(window.localStorage, 1, "quotation");
  markFeaturesTutorialComplete(window.localStorage, 1, "purchase-order");
  for (const mock of Object.values(mocks)) mock.mockReset();
  latestOrder = { ...blank(), ID: 41, UUID: "uuid-497-app", Version: 1 };

  mocks.restoreSession.mockResolvedValue(USER);
  mocks.currentUser.mockResolvedValue(USER);
  mocks.getCompany.mockResolvedValue(PROFILE);
  mocks.getProfile.mockResolvedValue(PROFILE);
  mocks.listDrafts.mockResolvedValue([]);
  mocks.listCustomers.mockResolvedValue([]);
  mocks.getUnits.mockResolvedValue([{ Value: "Lot", Label: "Lot" }]);
  mocks.getCatalogue.mockResolvedValue([IDR, USD]);
  mocks.getLogo.mockResolvedValue({ LogoBase64: "", LogoMime: "", BuiltIn: true });
  mocks.getLabels.mockResolvedValue([]);
  mocks.listClients.mockResolvedValue([]);
  mocks.listUsers.mockResolvedValue([]);
  mocks.listDeletionRequests.mockResolvedValue([]);
  mocks.listEmailChangeRequests.mockResolvedValue([]);
  mocks.myDeletionRequests.mockResolvedValue([]);
  mocks.myEmailChangeRequests.mockResolvedValue([]);
  mocks.version.mockResolvedValue("v0.0.0");
  mocks.changelog.mockResolvedValue("");
  mocks.updates.mockResolvedValue({ UpdateAvailable: false });
  mocks.listPOSources.mockResolvedValue({
    Quotations: [
      {
        ID: 12,
        QuoteNumber: "1502260001",
        Subject: "Link source",
        CustomerName: "PT. Source",
        LatestRevision: 0,
        IssuedRevisionCount: 1,
        ActivePO: null,
        AllBought: false,
        LeafCount: 1,
        RemainingLeafCount: 1,
        SavedPOCount: 0,
        DraftPOCount: 0,
        LegacyHeaderDiscount: false,
      },
    ],
    Page: 1,
    PageSize: 15,
    Total: 1,
    TotalPages: 1,
  });
  mocks.listPORevisions.mockResolvedValue({
    Revisions: [{ Revision: 0, IssuedAt: "2026-10-20T10:00:00Z" }],
  });
  mocks.validatePOSource.mockResolvedValue({ Valid: true, Reason: "" });
  mocks.getAvailability.mockResolvedValue({
    QuotationID: 12,
    RevisionNumber: 0,
    LatestRevision: 0,
    AllBought: false,
    LegacyHeaderDiscount: false,
    SavedPOCount: 0,
    DraftPOCount: 0,
    Items: [
      {
        QuotationItemNo: 1,
        QuotationSubNo: null,
        Label: "1",
        Description: "Source line 1",
        UoM: "Pc",
        QuotedQuantityScaled: 10_000,
        BoughtQuantityScaled: 0,
        DraftQuantityScaled: 0,
        RemainingQuantityScaled: 10_000,
        OverBoughtQuantityScaled: 0,
        QuotedUnitPriceMinor: 100,
      },
    ],
  });
  mocks.createBlank.mockImplementation(async () => latestOrder);
  mocks.createDraft.mockImplementation(async () => linkedOrder());
  mocks.updateDraft.mockImplementation(async (input: PurchaseOrderUpdateInput) => {
    latestOrder = {
      ...latestOrder,
      ID: input.ID,
      Version: input.ExpectedVersion + 1,
      PONumber: input.PONumber,
      BillingAddress: input.BillingAddress,
      DeliveryAddress: input.DeliveryAddress,
      ShipToCode: input.ShipToCode,
      ContactEmail: input.ContactEmail,
      ContactPhone: input.ContactPhone,
      ReceivedDate: input.ReceivedDate,
      PaymentTerms: input.PaymentTerms,
      Incoterms: input.Incoterms,
      DiscountPercent: input.DiscountPercent,
      AdjustmentMinor: input.AdjustmentMinor,
      AdjustmentReason: input.AdjustmentReason,
      Items: input.Items.map((item, index) => ({
        QuotationItemNo: item.QuotationItemNo ?? null,
        QuotationSubNo: item.QuotationSubNo ?? null,
        LineNumber: index + 1,
        Description: item.Description,
        QuantityScaled: item.QuantityScaled,
        UoM: item.UoM,
        UnitPriceMinor: item.UnitPriceMinor,
        DiscountEnabled: item.DiscountEnabled,
        DiscountPercent: item.DiscountPercent,
        GrossMinor: 0,
        DiscountMinor: 0,
        NetMinor: 0,
      })),
    };
    return { Order: latestOrder };
  });
  mocks.previewLink.mockResolvedValue({
    Order: latestOrder,
    Source: {
      QuotationID: 12,
      RevisionNumber: 0,
      QuoteNumber: "1502260001",
      CustomerID: 2,
      CustomerName: "PT. Source",
      Currency: "IDR",
      PaymentTerms: "",
      Incoterms: "EXW",
      DiscountPercent: 0,
      Lines: [
        {
          QuotationItemNo: 1,
          QuotationSubNo: null,
          LineLabel: "1",
          Description: "Source line 1",
          UoM: "Pc",
          QuantityScaled: 10000,
          UnitPriceMinor: 100,
          DiscountEnabled: false,
          DiscountPercent: 0,
        },
      ],
      PrintedSubtotalMinor: 100,
      PrintedDiscountMinor: 0,
      PrintedPpnMinor: 0,
      PrintedGrandTotalMinor: 100,
    },
    DocumentState: "none",
    DraftTax: {
      TaxZone: "FTZ",
      TaxType: "Goods",
      ServiceCategory: "",
      TaxCategory: "",
      PpnBps: 0,
    },
    SourceTax: {
      TaxZone: "FTZ",
      TaxType: "Goods",
      ServiceCategory: "",
      TaxCategory: "",
      PpnBps: 0,
    },
    TaxChoiceRequired: false,
  });
  mocks.linkSource.mockImplementation(async (input: PurchaseOrderDraftLinkInput) => {
    latestOrder = {
      ...latestOrder,
      ID: input.ID,
      Version: input.ExpectedVersion + 1,
      State: "draft",
      SourceState: "live",
      SourceMissing: false,
      PrintedTotalsKnown: true,
      QuotationID: 12,
      SourceRevision: 0,
      QuoteNumber: "1502260001",
      CustomerID: 2,
      CustomerName: "PT. Source",
      PrintedSubtotalMinor: 100,
      PrintedDiscountMinor: 0,
      PrintedPpnMinor: 0,
      PrintedGrandTotalMinor: 100,
    };
    return { Order: latestOrder };
  });
  mocks.documentState.mockResolvedValue({ Document: null, Versions: [] });
  mocks.loadReconciliation.mockRejectedValue(
    new Error("no reconciliation recorded")
  );
  mocks.saveReconciliation.mockImplementation(async (_id: unknown, session: unknown) => session);
  mocks.review.mockImplementation(async () => ({
    Order: latestOrder,
    Source: {
      QuotationID: 12,
      RevisionNumber: 0,
      QuoteNumber: "1502260001",
      CustomerID: 2,
      CustomerName: "PT. Source",
      Currency: "IDR",
      PaymentTerms: "",
      Incoterms: "EXW",
      DiscountPercent: 0,
      Lines: [
        {
          QuotationItemNo: 1,
          QuotationSubNo: null,
          LineLabel: "1",
          Description: "Source line 1",
          UoM: "Pc",
          QuantityScaled: 10000,
          UnitPriceMinor: 100,
          DiscountEnabled: false,
          DiscountPercent: 0,
        },
      ],
      PrintedSubtotalMinor: 100,
      PrintedDiscountMinor: 0,
      PrintedPpnMinor: 0,
      PrintedGrandTotalMinor: 100,
    },
    DocumentState: "none",
  }));

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function button(label: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no button labelled ${label}`);
  return found;
}

async function renderApp(): Promise<void> {
  await act(async () => {
    root.render(
      <ToastProvider>
        <App />
      </ToastProvider>
    );
  });
  await flush();
}

function input(label: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(
    `input[aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no input labelled ${label}`);
  return found;
}

function type(label: string, value: string): void {
  const field = input(label);
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  act(() => {
    setter?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("blank-first PO editor and two-step link through the real App (rc3 C1/C2)", () => {
  it("opens the blank editor, links the chosen revision in two steps and keeps typed values", async () => {
    await renderApp();

    act(() => button("Open Purchase Orders").click());
    await flush();
    await flush();

    // The Editor tab opens the blank editor immediately and creates nothing.
    expect(input("Customer PO number")).not.toBeNull();
    expect(document.body.textContent).toContain("Quotation");
    expect(document.body.textContent).toContain("Not linked");
    expect(button("Link quotation")).not.toBeNull();
    expect(mocks.createBlank).not.toHaveBeenCalled();
    expect(mocks.createDraft).not.toHaveBeenCalled();

    type("Customer PO number", "APP-LINK");
    await flush();

    act(() => button("Link quotation").click());
    await flush();
    await flush();

    // Step 1: choose the quotation. Step 2: choose its revision and link.
    expect(document.body.textContent).toContain("Step 1 of 2");
    act(() => button("Quotation 1502260001, PT. Source").click());
    await flush();
    await flush();
    expect(document.body.textContent).toContain("Step 2 of 2");
    expect(document.body.textContent).not.toContain("Step 3");
    act(() => button("Revision 0").click());
    await flush();
    act(() => button("Link revision 0").click());
    await flush();
    await flush();
    await flush();
    await flush();

    expect(mocks.createBlank).toHaveBeenCalledTimes(1);
    expect(mocks.createDraft).not.toHaveBeenCalled();
    expect(mocks.updateDraft).toHaveBeenCalledTimes(1);
    const saved = mocks.updateDraft.mock.calls[0][0] as PurchaseOrderUpdateInput;
    expect(saved.PONumber).toBe("APP-LINK");
    expect(mocks.previewLink).toHaveBeenCalledWith(41, 12, 0);
    expect(mocks.linkSource).toHaveBeenCalledTimes(1);

    // The selector closed on success; the editor shows the linked header and
    // keeps the value typed before the link.
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(input("Customer PO number").value).toBe("APP-LINK");
    expect(document.body.textContent).toContain("1502260001");
    expect(document.body.textContent).toContain("PT. Source");
    expect(
      document.querySelector('button[aria-label="Link quotation"]')
    ).toBeNull();
    expect(button("Change")).not.toBeNull();
  });
});
