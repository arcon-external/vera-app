import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { ToastProvider } from "./toast";
import type { PurchaseOrderDTO } from "./purchaseOrder";

const mocks = vi.hoisted(() => ({
  restoreSession: vi.fn(),
  currentUser: vi.fn(),
  getCompany: vi.fn(),
  logout: vi.fn(),
  listDrafts: vi.fn(),
  listCustomers: vi.fn(),
  listQuotations: vi.fn(),
  getRevision: vi.fn(),
  getOccupancy: vi.fn(),
  createDraft: vi.fn(),
  createBlank: vi.fn(),
  updateDraft: vi.fn(),
  previewLink: vi.fn(),
  linkSource: vi.fn(),
  getAvailability: vi.fn(),
  getPurchaseOrder: vi.fn(),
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
  setCorrectionContext: vi.fn(),
  clearRevisionContext: vi.fn(),
  prepareQuotation: vi.fn(),
  exportQuotation: vi.fn(),
  getCustomerPreview: vi.fn(),
  getInternalBreakdown: vi.fn(),
  getQuotationPreviewHTML: vi.fn(),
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
    ClearRevisionContext: (...args: unknown[]) => mocks.clearRevisionContext(...args),
    SetDraftContext: vi.fn(async () => {}),
    SetRevisionContext: vi.fn(async () => {}),
    SetCorrectionContext: (...args: unknown[]) => mocks.setCorrectionContext(...args),
    Prepare: (...args: unknown[]) => mocks.prepareQuotation(...args),
    Export: (...args: unknown[]) => mocks.exportQuotation(...args),
    GetCustomerPreview: (...args: unknown[]) => mocks.getCustomerPreview(...args),
    GetInternalBreakdown: (...args: unknown[]) => mocks.getInternalBreakdown(...args),
    GetQuotationPreviewHTML: (...args: unknown[]) => mocks.getQuotationPreviewHTML(...args),
    ListDrafts: (...args: unknown[]) => mocks.listDrafts(...args),
    ListDraftsPage: async (...args: unknown[]) => {
      const rows = (await mocks.listDrafts(...args)) as unknown[];
      return { Drafts: rows, Page: 1, PageSize: 25, Total: rows.length, TotalPages: 1 };
    },
    ListCustomers: (...args: unknown[]) => mocks.listCustomers(...args),
    ListQuotations: (...args: unknown[]) => mocks.listQuotations(...args),
    ListQuotationsPage: async (...args: unknown[]) => {
      const rows = (await mocks.listQuotations(...args)) as unknown[];
      return { Quotations: rows, Page: 1, PageSize: 25, Total: rows.length, TotalPages: 1 };
    },
    GetQuotationRevision: (...args: unknown[]) => mocks.getRevision(...args),
    GetPOSourceOccupancy: (...args: unknown[]) => mocks.getOccupancy(...args),
    CreatePurchaseOrderDraft: (...args: unknown[]) => mocks.createDraft(...args),
    CreatePurchaseOrderBlankDraft: (...args: unknown[]) => mocks.createBlank(...args),
    UpdatePurchaseOrderDraft: (...args: unknown[]) => mocks.updateDraft(...args),
    PreviewPurchaseOrderDraftLink: (...args: unknown[]) => mocks.previewLink(...args),
    LinkPurchaseOrderDraftSource: (...args: unknown[]) => mocks.linkSource(...args),
    GetQuotationAvailability: (...args: unknown[]) => mocks.getAvailability(...args),
    GetPurchaseOrder: (...args: unknown[]) => mocks.getPurchaseOrder(...args),
    GetPurchaseOrderHistory: vi.fn(async () => []),
    ListPOReconciliationSessions: vi.fn(async () => ({
      PurchaseOrderID: 0,
      POVersion: 0,
      Sessions: [],
    })),
    GetPurchaseOrderDocumentState: vi.fn(async () => ({ Document: null, Versions: [] })),
    AttachPurchaseOrderDocument: vi.fn(),
    RemovePurchaseOrderDocument: vi.fn(),
    FinalizePurchaseOrder: vi.fn(),
    CorrectPurchaseOrder: vi.fn(),
    GetPurchaseOrderReview: vi.fn(),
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

const QUOTATION_ID = 12;
const QUOTE_NUMBER = "1502260012";

function summary() {
  return {
    ID: QUOTATION_ID,
    QuoteNumber: QUOTE_NUMBER,
    RevisionNumber: 2,
    CustomerName: "PT. Infineon Technologies Batam",
    Subject: "Electrical installation",
    Currency: "IDR",
    CreatedAt: "2026-10-20T10:00:00Z",
    GrandTotal: 100,
    DisplayGrand: "Rp100",
  };
}

function archived(revision: number) {
  return {
    ...summary(),
    ID: QUOTATION_ID,
    RevisionNumber: revision,
    CustomerCode: 2,
    CustomerAddress: "Jl. Klien 12",
    CreatedAt: "2026-10-20T10:00:00Z",
    DisplayGrand: "Rp100",
    RecipientName: "Jane",
    RecipientAddress: "Gedung Penerima 3",
    Incoterm: "DAP",
    ValidityDays: 45,
    PaymentTermDays: 60,
    DisplayLeadTime: "-",
    LeadTimeYears: 0,
    LeadTimeMonths: 1,
    LeadTimeWeeks: 0,
    LeadTimeDays: 0,
    DiscountPercent: 0,
    TaxZone: "FTZ",
    TaxCategory: "",
    TaxType: "Goods",
    ServiceCategory: "",
    TaxRateBps: 0,
    OriginalSubtotal: 0,
    OriginalDiscount: 0,
    OriginalGrand: 0,
    MarginalizedSubtotal: 0,
    MarginalizedDiscount: 0,
    MarginalizedGrand: 0,
    PpnAmount: 0,
    DisplayPpn: "",
    TaxAmount: 0,
    MarginalizedAfterTax: 0,
    ProfitAmount: 0,
    NettProfit: 0,
    DisplayOriginalSubtotal: "",
    DisplayOriginalDiscount: "",
    DisplayOriginalGrand: "",
    DisplayMarginalizedSubtotal: "",
    DisplayMarginalizedDiscount: "",
    DisplayMarginalizedGrand: "",
    DisplayTax: "",
    DisplayMarginalizedAfterTax: "",
    DisplayProfit: "",
    DisplayNett: "",
    HTMLSnapshot: "",
    AvailableRevisions: [2, 1, 0],
    Items: [],
    IssuedAt: "2026-03-01",
    CanCorrectSameRevision: true,
    SameRevisionCorrectionBlockedReason: "",
  };
}

function draftFor(revision: number): PurchaseOrderDTO {
  return {
    PODate: null,
    RequestedDeliveryDate: null,
    UUID: "uuid-po-499",
    State: "draft",
    QuoteNumber: QUOTE_NUMBER,
    CustomerName: "PT. Infineon Technologies Batam",
    BillingAddress: "Jl. Klien 12",
    DeliveryAddress: "Jl. Klien 12",
    ShipToCode: "",
    ContactEmail: "",
    ContactPhone: "",
    PONumber: "",
    ReceivedDate: "2026-10-22",
    Incoterms: "DAP",
    Currency: "IDR",
    TaxZone: "FTZ",
    TaxType: "Goods",
    ServiceCategory: "",
    TaxCategory: "",
    AdjustmentReason: "",
    CreatedAt: "2026-10-22T10:00:00Z",
    UpdatedAt: "2026-10-22T10:00:00Z",
    Items: [],
    ID: 41,
    QuotationID: QUOTATION_ID,
    SourceRevision: revision,
    CustomerID: 2,
    PaymentTerms: "60 days",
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
    SourceMissing: false,
    SourceState: "live",
    PrintedTotalsKnown: true,
    ConfirmationNumber: null,
    ConfirmationAssignedAt: null,
    ConfirmationWarn: false,
    Version: 1,
  };
}

function blankRow(): PurchaseOrderDTO {
  return {
    ...draftFor(0),
    ID: 41,
    UUID: "uuid-po-499-blank",
    Version: 1,
    QuoteNumber: "",
    CustomerName: "",
    BillingAddress: "",
    DeliveryAddress: "",
    PONumber: "",
    Incoterms: "EXW",
    QuotationID: 0,
    SourceRevision: 0,
    CustomerID: 0,
    PaymentTerms: "",
    SourceMissing: true,
    SourceState: "never",
    PrintedTotalsKnown: false,
  };
}

function sourceFor(revision: number) {
  return {
    QuotationID: QUOTATION_ID,
    RevisionNumber: revision,
    QuoteNumber: QUOTE_NUMBER,
    CustomerID: 2,
    CustomerName: "PT. Infineon Technologies Batam",
    Currency: "IDR",
    PaymentTerms: "60 days",
    Incoterms: "DAP",
    DiscountPercent: 0,
    Lines: [],
    PrintedSubtotalMinor: 0,
    PrintedDiscountMinor: 0,
    PrintedPpnMinor: 0,
    PrintedGrandTotalMinor: 0,
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
  for (const mock of Object.values(mocks)) mock.mockReset();

  mocks.restoreSession.mockResolvedValue(USER);
  mocks.currentUser.mockResolvedValue(USER);
  mocks.getCompany.mockResolvedValue(PROFILE);
  mocks.getProfile.mockResolvedValue(PROFILE);
  mocks.listDrafts.mockResolvedValue([]);
  mocks.listCustomers.mockResolvedValue([]);
  mocks.listQuotations.mockResolvedValue([summary()]);
  mocks.getRevision.mockImplementation(async (_id: number, revision: number) =>
    archived(revision)
  );
  mocks.getOccupancy.mockImplementation(async () => ({
    QuotationID: QUOTATION_ID,
    ActivePO: null,
  }));
  mocks.createDraft.mockImplementation(
    async (input: { QuotationID: number; RevisionNumber: number }) =>
      draftFor(input.RevisionNumber)
  );
  mocks.createBlank.mockImplementation(async () => blankRow());
  mocks.updateDraft.mockImplementation(
    async (input: { ExpectedVersion: number; PONumber?: string }) => ({
      Order: {
        ...blankRow(),
        Version: input.ExpectedVersion + 1,
        PONumber: input.PONumber ?? "",
      },
    })
  );
  mocks.previewLink.mockImplementation(
    async (_id: number, _quotationID: number, revision: number) => ({
      Order: { ...blankRow(), Version: 2 },
      Source: sourceFor(revision),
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
    })
  );
  mocks.linkSource.mockImplementation(
    async (input: { ExpectedVersion: number; TargetRevisionNumber: number }) => ({
      Order: {
        ...draftFor(input.TargetRevisionNumber),
        Version: input.ExpectedVersion + 1,
      },
    })
  );
  mocks.getAvailability.mockResolvedValue({
    QuotationID: QUOTATION_ID,
    RevisionNumber: 2,
    LatestRevision: 2,
    AllBought: false,
    LegacyHeaderDiscount: false,
    SavedPOCount: 0,
    DraftPOCount: 0,
    Closed: false,
    ClosedAt: null,
    ClosedReason: "",
    ValidUntil: null,
    ExpiredUnclosed: false,
    Items: [],
  });
  mocks.getPurchaseOrder.mockImplementation(async () => draftFor(0));
  mocks.getUnits.mockResolvedValue([{ Value: "Lot", Label: "Lot" }]);
  mocks.getCatalogue.mockResolvedValue([IDR]);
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
  mocks.setCorrectionContext.mockResolvedValue(undefined);
  mocks.clearRevisionContext.mockResolvedValue(undefined);
  mocks.prepareQuotation.mockResolvedValue(undefined);
  mocks.exportQuotation.mockResolvedValue(undefined);
  mocks.getCustomerPreview.mockResolvedValue({
    Items: [],
    Subject: "Electrical installation",
    RecipientName: "Jane",
    RecipientCompany: "PT. Infineon Technologies Batam",
    RecipientAddress: "Gedung Penerima 3",
    QuoteNumber: QUOTE_NUMBER,
    RevisionID: 2,
    Incoterm: "DAP",
    DisplaySubTotal: "Rp0",
    DisplayDiscountAmount: "Rp0",
    DisplayGrandTotal: "Rp0",
    DisplayPpnAmount: "Rp0",
    SubTotal: 0,
    DiscountAmount: 0,
    GrandTotal: 0,
    PpnAmount: 0,
    OriginalSubTotal: 0,
    OriginalDiscountAmount: 0,
    OriginalGrandTotal: 0,
    DiscountPercent: 0,
    DisplayLeadTime: "-",
    LeadTimeYears: 0,
    LeadTimeMonths: 1,
    LeadTimeWeeks: 0,
    LeadTimeDays: 0,
  });
  mocks.getInternalBreakdown.mockResolvedValue({
    Items: [],
    TaxLabel: "",
    TaxType: "Goods",
    ServiceCategory: "",
    PpnAmount: 0,
    DisplayPpn: "Rp0",
    DisplayCost: "Rp0",
    DisplaySell: "Rp0",
    DisplayCostDisc: "Rp0",
    DisplaySellDisc: "Rp0",
    DisplayCostGrd: "Rp0",
    DisplayGrand: "Rp0",
    DisplayProfit: "Rp0",
    DisplayTax: "Rp0",
    DisplayNett: "Rp0",
    DisplayOriginalSubtotal: "Rp0",
    DisplayOriginalDiscount: "Rp0",
    DisplayOriginalGrand: "Rp0",
    DisplayMarginalizedSubtotal: "Rp0",
    DisplayMarginalizedDiscount: "Rp0",
    DisplayMarginalizedGrand: "Rp0",
    DisplayMarginalizedAfterTax: "Rp0",
    CostSubtotal: 0,
    SellSubtotal: 0,
    DiscountCost: 0,
    DiscountSell: 0,
    CostGrand: 0,
    GrandTotal: 0,
    ProfitAmount: 0,
    TaxAmount: 0,
    NettProfit: 0,
    TaxRateBps: 0,
    DiscountPercent: 0,
    OriginalSubtotal: 0,
    OriginalDiscount: 0,
    OriginalGrand: 0,
    MarginalizedSubtotal: 0,
    MarginalizedDiscount: 0,
    MarginalizedGrand: 0,
    MarginalizedGrandAfterTax: 0,
  });
  mocks.getQuotationPreviewHTML.mockResolvedValue("<html>preview</html>");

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

async function waitForEditor(): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < 2000) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    if (
      document.querySelector('input[aria-label="Customer PO number"]') !== null
    ) {
      return;
    }
  }
  throw new Error("purchase order editor did not open");
}

function button(label: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no button labelled ${label}`);
  return found;
}

function textButton(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === label
  );
  if (found === undefined) {
    throw new Error(
      `no button reading ${label}; saw ${Array.from(
        document.querySelectorAll("button")
      )
        .map((candidate) => candidate.textContent?.trim())
        .filter(Boolean)
        .join(" | ")}`
    );
  }
  return found;
}

async function waitForRoute(): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < 8000) {
    await flush();
    if (document.querySelector("[data-route-loading]") === null) return;
  }
  throw new Error("route did not finish loading");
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

async function openArchivedQuotation(): Promise<void> {
  await renderApp();
  act(() => button("Open Quotation").click());
  await waitForRoute();
  act(() => textButton("Archive").click());
  await waitForRoute();
  act(() => textButton(QUOTE_NUMBER).click());
  await waitForRoute();
  await flush();
}

describe("create PO from the displayed Quotation revision (issue #499)", () => {
  it("creates from the displayed latest revision and opens the PO editor", async () => {
    await openArchivedQuotation();

    expect(mocks.getOccupancy).toHaveBeenCalledWith(QUOTATION_ID);
    expect(document.body.textContent).toContain("Create PO from this Quotation");
    expect(document.body.textContent).not.toContain("Open PO draft");
    expect(document.body.textContent).not.toContain("View PO");

    act(() => button("Create PO from this Quotation").click());
    await waitForEditor();
    for (let index = 0; index < 10; index += 1) await flush();
    expect(mocks.createBlank).toHaveBeenCalledTimes(1);
    expect(mocks.createDraft).not.toHaveBeenCalled();
    expect(mocks.updateDraft).toHaveBeenCalledTimes(1);
    expect(mocks.previewLink).toHaveBeenCalledWith(41, QUOTATION_ID, 2);
    expect(mocks.linkSource).toHaveBeenCalledTimes(1);
    expect(mocks.linkSource.mock.calls[0][0]).toEqual(
      expect.objectContaining({ TargetQuotationID: QUOTATION_ID, TargetRevisionNumber: 2 })
    );
    expect(document.body.textContent).toContain(
      `Linked to quotation ${QUOTE_NUMBER}, revision 2. Your entered values were kept.`
    );
    expect(
      document.querySelector('input[aria-label="Customer PO number"]')
    ).not.toBeNull();
    expect(document.body.textContent).toContain("Save draft");
    expect(document.body.textContent).not.toContain("Create PO from this Quotation");
  });

  it("uses the older revision on screen, not the latest one", async () => {
    await openArchivedQuotation();

    act(() => button("Quotation revision").click());
    await flush();
    act(() =>
      Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'))
        .find((option) => option.textContent?.trim() === "Revision 00")!
        .click()
    );
    await flush();
    await flush();

    expect(mocks.getRevision).toHaveBeenCalledWith(QUOTATION_ID, 0);
    act(() => button("Create PO from this Quotation").click());
    await waitForEditor();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();

    expect(mocks.createBlank).toHaveBeenCalledTimes(1);
    expect(mocks.createDraft).not.toHaveBeenCalled();
    expect(mocks.previewLink).toHaveBeenCalledWith(41, QUOTATION_ID, 0);
    expect(mocks.linkSource).toHaveBeenCalledTimes(1);
    expect(mocks.linkSource.mock.calls[0][0]).toEqual(
      expect.objectContaining({ TargetQuotationID: QUOTATION_ID, TargetRevisionNumber: 0 })
    );
  });

  it("offers another PO and opens the existing draft", async () => {
    mocks.getOccupancy.mockResolvedValue({
      QuotationID: QUOTATION_ID,
      ActivePO: { ID: 41, State: "draft" },
      AllBought: false,
    });
    await openArchivedQuotation();

    expect(document.body.textContent).toContain("Open PO draft");
    expect(document.body.textContent).toContain("Create PO from this Quotation");

    act(() => button("Open PO draft").click());
    await flush();
    await flush();

    expect(mocks.getPurchaseOrder).toHaveBeenCalledWith(41);
    expect(mocks.createDraft).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Save draft");
  });

  it("offers another PO and views the finalized one", async () => {
    mocks.getOccupancy.mockResolvedValue({
      QuotationID: QUOTATION_ID,
      ActivePO: { ID: 41, State: "saved" },
      AllBought: false,
    });
    mocks.getPurchaseOrder.mockImplementation(async () => {
      const saved = draftFor(0);
      return {
        ...saved,
        State: "saved",
        PONumber: "PO-499",
        Version: 3,
        SavedAt: "2026-10-22T10:00:00Z",
        ConfirmationNumber: "2302260001",
        ConfirmationAssignedAt: "2026-10-22T10:00:00Z",
        PdfAbsentConfirmed: true,
      };
    });
    await openArchivedQuotation();

    expect(document.body.textContent).toContain("View PO");
    expect(document.body.textContent).toContain("Create PO from this Quotation");
    expect(document.body.textContent).not.toContain("Open PO draft");

    act(() => button("View PO").click());
    await flush();
    await flush();

    expect(mocks.getPurchaseOrder).toHaveBeenCalledWith(41);
    expect(mocks.createDraft).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Saved record 41");
  });

  it("shows a link refusal in the editor without retrying or creating a second row", async () => {
    mocks.linkSource.mockRejectedValue(
      new Error("this quotation is closed; reopen it before ordering")
    );
    await openArchivedQuotation();

    act(() => button("Create PO from this Quotation").click());
    await waitForEditor();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();

    expect(mocks.createBlank).toHaveBeenCalledTimes(1);
    expect(mocks.createDraft).not.toHaveBeenCalled();
    expect(mocks.updateDraft).toHaveBeenCalledTimes(1);
    expect(mocks.previewLink).toHaveBeenCalledTimes(1);
    expect(mocks.linkSource).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("This quotation is closed");
    expect(
      document.querySelector('input[aria-label="Customer PO number"]')
    ).not.toBeNull();
  });

  it("shows the plain expired quotation refusal inline after a link attempt", async () => {
    mocks.linkSource.mockRejectedValue(
      new Error("this quotation has passed its validity date")
    );
    await openArchivedQuotation();

    act(() => button("Create PO from this Quotation").click());
    await waitForEditor();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();

    expect(mocks.createBlank).toHaveBeenCalledTimes(1);
    expect(mocks.linkSource).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain(
      "This quotation has passed its validity date"
    );
    expect(
      document.querySelector('input[aria-label="Customer PO number"]')
    ).not.toBeNull();
  });

  it("lets an expired-unclosed quotation create a PO through the warning and one-click accept", async () => {
    mocks.getRevision.mockImplementation(async (_id: number, revision: number) => ({
      ...archived(revision),
      Closed: false,
      ClosedAt: null,
      ClosedByName: "",
      ClosedReason: "",
      ValidUntil: "2026-03-31",
      ExpiredUnclosed: true,
    }));
    mocks.getAvailability.mockResolvedValue({
      QuotationID: QUOTATION_ID,
      RevisionNumber: 2,
      LatestRevision: 2,
      AllBought: false,
      LegacyHeaderDiscount: false,
      SavedPOCount: 0,
      DraftPOCount: 0,
      Closed: false,
      ClosedAt: null,
      ClosedReason: "",
      ValidUntil: "2026-03-31",
      ExpiredUnclosed: true,
      Items: [],
    });
    mocks.createBlank.mockImplementation(async () => ({
      ...blankRow(),
      ReceivedDate: "2026-04-01",
    }));
    mocks.updateDraft.mockImplementation(
      async (input: { ExpectedVersion: number; PONumber?: string }) => ({
        Order: {
          ...blankRow(),
          ReceivedDate: "2026-04-01",
          Version: input.ExpectedVersion + 1,
          PONumber: input.PONumber ?? "",
        },
      })
    );
    mocks.previewLink.mockImplementation(
      async (_id: number, _quotationID: number, revision: number) => ({
        Order: { ...blankRow(), ReceivedDate: "2026-04-01", Version: 2 },
        Source: sourceFor(revision),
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
        PastValidity: true,
        ValidUntil: "2026-03-31",
        DaysPastValidity: 1,
      })
    );
    mocks.linkSource.mockImplementation(
      async (input: {
        ExpectedVersion: number;
        TargetRevisionNumber: number;
        AcceptPastValidity?: boolean;
        LateValidityNote?: string;
      }) => ({
        Order: {
          ...draftFor(input.TargetRevisionNumber),
          ReceivedDate: "2026-04-01",
          Version: input.ExpectedVersion + 1,
          LateValidityAcceptedAt: input.AcceptPastValidity
            ? "2026-04-02T03:00:00Z"
            : undefined,
          LateValidityAcceptedBy: input.AcceptPastValidity ? 1 : undefined,
          LateValidityDaysPast: input.AcceptPastValidity ? 1 : undefined,
          LateValidityNote: input.AcceptPastValidity ? input.LateValidityNote : "",
          LateValidityReceivedDate: input.AcceptPastValidity
            ? "2026-04-01"
            : undefined,
          LateValidityValidUntil: input.AcceptPastValidity
            ? "2026-03-31"
            : undefined,
        },
      })
    );
    await openArchivedQuotation();
    expect(document.body.textContent).toContain("Expired 2026-03-31");
    expect(document.body.textContent).toContain(
      "Creating a PO will ask you to accept the late order."
    );
    const action = button("Create PO from this Quotation");
    expect(action.disabled).toBe(false);
    act(() => action.click());
    await waitForEditor();
    for (let index = 0; index < 8; index += 1) await flush();
    expect(mocks.linkSource).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(
      "Validity date (2026-03-31) is earlier than received date (2026-04-01) by 1 day."
    );
    const note = document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Late validity note"]'
    );
    expect(note).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value"
      )?.set;
      setter?.call(note, "Customer sent PO late");
      note?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => button("Accept past validity & link").click());
    for (let index = 0; index < 8; index += 1) await flush();
    expect(mocks.linkSource).toHaveBeenCalledTimes(1);
    expect(mocks.linkSource.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        AcceptPastValidity: true,
        LateValidityNote: "Customer sent PO late",
        TargetQuotationID: QUOTATION_ID,
        TargetRevisionNumber: 2,
      })
    );
    expect(document.body.textContent).toContain("Accepted past validity (+1d)");
  });

  it("keeps a closed quotation from creating a PO", async () => {
    mocks.getRevision.mockImplementation(async (_id: number, revision: number) => ({
      ...archived(revision),
      Closed: true,
      ClosedAt: "2026-11-20T03:04:05Z",
      ClosedByName: "Closure Admin",
      ClosedReason: "customer cancelled the remainder",
      ValidUntil: "2026-12-01",
      ExpiredUnclosed: false,
    }));
    await openArchivedQuotation();
    expect(document.body.textContent).toContain("Closed");
    const reopen = button("Closed — reopen to order");
    expect(reopen.disabled).toBe(true);
    expect(
      document.querySelector('button[aria-label="Create PO from this Quotation"]')
    ).toBeNull();
  });

  it("returns to the loaded revision after a failed older-revision switch, and creates only what is shown", async () => {
    let rejectOlder!: (error: unknown) => void;
    mocks.getRevision.mockImplementation((_id: number, revision: number) => {
      if (revision === 0) {
        return new Promise((_resolve, reject) => {
          rejectOlder = reject;
        });
      }
      return Promise.resolve(archived(revision));
    });
    await openArchivedQuotation();
    expect(button("Create PO from this Quotation").disabled).toBe(false);

    act(() => button("Quotation revision").click());
    await flush();
    act(() =>
      Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'))
        .find((option) => option.textContent?.trim() === "Revision 00")!
        .click()
    );
    await flush();

    expect(button("Quotation revision").textContent).toContain("Revision 00");
    expect(button("Create PO from this Quotation").disabled).toBe(true);

    act(() => rejectOlder(new Error("revision unavailable")));
    await flush();
    await flush();

    expect(button("Quotation revision").textContent).toContain(
      "Revision 02 (latest)"
    );
    expect(button("Quotation revision").textContent).not.toContain("Revision 00");
    expect(document.body.textContent).toContain("Edit revision 02");
    expect(mocks.getRevision).toHaveBeenCalledTimes(3);
    expect(mocks.getRevision).toHaveBeenLastCalledWith(QUOTATION_ID, 2);
    expect(button("Create PO from this Quotation").disabled).toBe(false);

    act(() => button("Create PO from this Quotation").click());
    await waitForEditor();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();
    await flush();

    expect(mocks.createBlank).toHaveBeenCalledTimes(1);
    expect(mocks.createDraft).not.toHaveBeenCalled();
    expect(mocks.previewLink).toHaveBeenCalledWith(41, QUOTATION_ID, 2);
    expect(mocks.linkSource).toHaveBeenCalledTimes(1);
    expect(mocks.linkSource.mock.calls[0][0]).toEqual(
      expect.objectContaining({ TargetQuotationID: QUOTATION_ID, TargetRevisionNumber: 2 })
    );
  });
});

describe("same-revision correction from the detail page", () => {
  async function waitForText(text: string): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < 4000) {
      await flush();
      if ((document.body.textContent ?? "").includes(text)) return;
    }
    throw new Error(`page never showed ${text}`);
  }

  function correctionReasonField(): HTMLTextAreaElement {
    const field = document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Correction reason"]'
    );
    if (field === null) throw new Error("the correction reason textarea is not rendered");
    return field;
  }

  function typeCorrectionReason(value: string): void {
    const field = correctionReasonField();
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value"
    )?.set;
    setter?.call(field, value);
    act(() => {
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  function confirmCorrection(label: string): void {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) throw new Error("correction dialog is not open");
    const confirm = Array.from(dialog.querySelectorAll("button")).find(
      (candidate) => candidate.getAttribute("aria-label") === label
    );
    if (confirm === undefined) throw new Error(`no dialog button labelled ${label}`);
    act(() => confirm.click());
  }

  function correctionLine() {
    return {
      ItemNo: 1,
      Description: "Line",
      Qty: 1,
      UoM: "Lot",
      UnitPrice: 1000,
      DisplayUnitPrice: "Rp1.000",
      MarginEnabled: false,
      MarginPercent: 0,
      MarginAmount: 0,
      DiscountEnabled: false,
      DiscountPercent: 0,
      ListUnitPrice: 1000,
      DiscountAmount: 0,
      DisplayMarginAmount: "Rp0",
      OriginalTotal: 1000,
      DisplayOriginalTotal: "Rp1.000",
      MarginalizedUnitPrice: 1000,
      DisplayMarginalizedUnit: "Rp1.000",
      MarginalizedTotal: 1000,
      DisplayMarginalizedTotal: "Rp1.000",
      Subs: [],
      ShowSubPrices: false,
    };
  }

  async function enterCorrection(): Promise<void> {
    mocks.getRevision.mockImplementation(async (_id: number, revision: number) => ({
      ...archived(revision),
      Items: [correctionLine()],
    }));
    await openArchivedQuotation();
    act(() => button("Correct Rev 02").click());
    await flush();
    typeCorrectionReason("fix price");
    confirmCorrection("Correct Rev 02");
    await waitForText("Save & export corrected Rev 02");
  }

  it("keeps the customer locked when details are pasted in correction mode", async () => {
    mocks.listCustomers.mockResolvedValue([
      { Code: 2, Name: "Alpha Customer" },
      { Code: 3, Name: "Beta Customer" },
    ]);
    await enterCorrection();
    expect(button("Customer").textContent).toContain("Alpha Customer");
    const subject = document.querySelector<HTMLInputElement>(
      'input[placeholder="Supply and installation of electrical and mechanical systems"]'
    );
    if (subject === null) throw new Error("subject input not found");
    const pasted =
      "Pasted correction subject\tPasted recipient\t45\t60\t7\t\t3\tFOB\tFTZ\tGoods\t";
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: { getData: () => pasted },
    });
    act(() => {
      subject.dispatchEvent(event);
    });
    await flush();
    expect(subject.value).toBe("Pasted correction subject");
    expect(button("Customer").textContent).toContain("Alpha Customer");
    expect(button("Customer").textContent).not.toContain("Beta Customer");
    act(() => textButton("Prepare").click());
    await flush();
    await flush();
    expect(mocks.prepareQuotation).toHaveBeenCalledTimes(1);
    const input = mocks.prepareQuotation.mock.calls[0][0] as { CustomerID?: number };
    expect(input.CustomerID).toBe(2);
  });

  it("clears the revision context when a correction is discarded and when the editor is re-entered", async () => {
    await enterCorrection();
    mocks.clearRevisionContext.mockClear();

    act(() => textButton("Archive").click());
    await flush();
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    act(() => button("Discard changes").click());
    await waitForRoute();
    await flush();
    expect(mocks.clearRevisionContext).toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "0",
          altKey: true,
          bubbles: true,
          cancelable: true,
        })
      );
    });
    await waitForRoute();
    await flush();
    expect(document.querySelector('button[aria-label="Open Quotation"]')).not.toBeNull();

    mocks.clearRevisionContext.mockClear();
    act(() => button("Open Quotation").click());
    await waitForRoute();
    await flush();
    expect(mocks.clearRevisionContext).toHaveBeenCalled();

    act(() => textButton("Archive").click());
    await waitForRoute();
    await flush();
    mocks.clearRevisionContext.mockClear();
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "1",
          altKey: true,
          bubbles: true,
          cancelable: true,
        })
      );
    });
    await waitForRoute();
    await flush();
    expect(mocks.clearRevisionContext).toHaveBeenCalled();
  });

  it("opens correction mode with banner, locked customer, corrected CTA, and corrected export toast", async () => {
    const line = {
      ItemNo: 1,
      Description: "Line",
      Qty: 1,
      UoM: "Lot",
      UnitPrice: 1000,
      DisplayUnitPrice: "Rp1.000",
      MarginEnabled: false,
      MarginPercent: 0,
      MarginAmount: 0,
      DiscountEnabled: false,
      DiscountPercent: 0,
      ListUnitPrice: 1000,
      DiscountAmount: 0,
      DisplayMarginAmount: "Rp0",
      OriginalTotal: 1000,
      DisplayOriginalTotal: "Rp1.000",
      MarginalizedUnitPrice: 1000,
      DisplayMarginalizedUnit: "Rp1.000",
      MarginalizedTotal: 1000,
      DisplayMarginalizedTotal: "Rp1.000",
      Subs: [],
      ShowSubPrices: false,
    };
    mocks.getRevision.mockImplementation(async (_id: number, revision: number) => ({
      ...archived(revision),
      Items: [line],
    }));
    await openArchivedQuotation();
    expect(document.body.textContent).toContain("Correct Rev 02");

    act(() => button("Correct Rev 02").click());
    await flush();
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.body.textContent).toContain("Correct Revision 02 in place?");
    typeCorrectionReason("  Fix price  ");
    confirmCorrection("Correct Rev 02");
    await waitForText("Save & export corrected Rev 02");

    expect(mocks.setCorrectionContext).toHaveBeenCalledWith(
      QUOTATION_ID,
      QUOTE_NUMBER,
      2,
      "Fix price"
    );
    expect(document.body.textContent).toContain("Correction mode");
    expect(document.body.textContent).toContain(
      "Correcting revision 02 in place. The revision number stays 02; the old QR code and printed copies will verify as superseded."
    );
    expect(document.body.textContent).toContain("CORRECTING REV 02");
    expect(document.body.textContent).toContain(
      "Correcting 1502260012 · revision 02 in place"
    );
    expect(button("Customer").disabled).toBe(true);
    expect(textButton("Save draft").disabled).toBe(true);

    act(() => textButton("Prepare").click());
    await flush();
    await flush();
    await flush();
    expect(mocks.prepareQuotation).toHaveBeenCalledTimes(1);
    const exportButton = button("Save & export corrected Rev 02");
    expect(exportButton.disabled).toBe(false);
    act(() => exportButton.click());
    await waitForText(
      "Quotation corrected. Revision 02 replaced; the old QR now verifies as superseded."
    );
    expect(mocks.exportQuotation).toHaveBeenCalledTimes(1);
  });

  it("blocks correction when the quotation currency differs from the company currency", async () => {
    mocks.getCompany.mockResolvedValue({ ...PROFILE, Currency: "USD" });
    mocks.getProfile.mockResolvedValue({ ...PROFILE, Currency: "USD" });
    mocks.getCatalogue.mockResolvedValue([
      IDR,
      {
        code: "USD",
        exponent: 2,
        symbol: "$",
        position: "before",
        groupSep: ",",
        decimalSep: ".",
        symbolSpaced: false,
      },
    ]);
    await openArchivedQuotation();

    act(() => button("Correct Rev 02").click());
    await flush();
    typeCorrectionReason("fix price");
    confirmCorrection("Correct Rev 02");
    await waitForText("was issued in IDR");

    expect(mocks.setCorrectionContext).not.toHaveBeenCalled();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
