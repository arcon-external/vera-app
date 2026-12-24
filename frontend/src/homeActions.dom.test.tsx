// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { markFeaturesTutorialComplete } from "./featuresTutorial";
import type { PurchaseOrderDTO } from "./purchaseOrder";
import type { PurchaseOrderReviewDTO } from "./poFinalize";
import { ToastProvider } from "./toast";
import type { HomeAwaiting, HomeDraft, HomePODraft } from "./home";
import { quietHomeSource } from "./components/home/homeFixtures";

// Issue #741 (verbs): the home emits one action per Next up row, a dock tile
// per workspace and three "view all" links. HomePage.dom.test.tsx proves the
// page emits the right action; this suite proves what the real App does with
// each one. The App is rendered whole, with only the desktop bindings and the
// home's data source replaced, and every assertion is a destination: which
// workspace and tab is on screen and which binding was called with which id.

const mocks = vi.hoisted(() => ({
  restoreSession: vi.fn((..._args: unknown[]): unknown => undefined),
  currentUser: vi.fn((..._args: unknown[]): unknown => undefined),
  getCompany: vi.fn((..._args: unknown[]): unknown => undefined),
  getCompanyProfile: vi.fn(async (..._args: unknown[]) => ({})),
  listDrafts: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  getDraft: vi.fn((..._args: unknown[]): unknown => undefined),
  getQuotation: vi.fn((..._args: unknown[]): unknown => undefined),
  setRevisionContext: vi.fn(async (..._args: unknown[]) => {}),
  setDraftContext: vi.fn(async (..._args: unknown[]) => {}),
  getPurchaseOrder: vi.fn((..._args: unknown[]): unknown => undefined),
  getPurchaseOrderReview: vi.fn((..._args: unknown[]): unknown => undefined),
  createBlank: vi.fn((..._args: unknown[]): unknown => undefined),
  updateDraft: vi.fn((..._args: unknown[]): unknown => undefined),
  previewLink: vi.fn((..._args: unknown[]): unknown => undefined),
  listPurchaseOrders: vi.fn(async (..._args: unknown[]): Promise<Record<string, unknown>> => ({
    PurchaseOrders: [],
    Customers: [],
    Page: 1,
    PageSize: 15,
    Total: 0,
    TotalPages: 1,
  })),
  homeSource: vi.fn((): unknown => undefined),
}));

vi.mock("./homeSource", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./homeSource")>();
  return { ...actual, createHomeSource: () => mocks.homeSource() };
});

vi.mock("@backend/backend/AuthAPI", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/AuthAPI")>();
  return {
    ...actual,
    RestoreSession: (...args: unknown[]) => mocks.restoreSession(...args),
    CurrentUser: (...args: unknown[]) => mocks.currentUser(...args),
    GetCompany: (...args: unknown[]) => mocks.getCompany(...args),
    Logout: vi.fn(async () => {}),
    MyDeletionRequests: vi.fn(async () => []),
    MyEmailChangeRequests: vi.fn(async () => []),
  };
});

vi.mock("@backend/backend/AdminAPI", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/AdminAPI")>();
  return {
    ...actual,
    GetCompanyUnits: vi.fn(async () => [{ Value: "Lot", Label: "Lot" }]),
    GetCurrencyCatalogue: vi.fn(async () => [
      { code: "IDR", exponent: 0, symbol: "Rp", position: "before", groupSep: ".", decimalSep: ",", symbolSpaced: false },
    ]),
    GetCompanyProfile: (...args: unknown[]) => mocks.getCompanyProfile(...args),
    GetCompanyLogo: vi.fn(async () => ({ LogoBase64: "", LogoMime: "", BuiltIn: true })),
    GetCompanyLabels: vi.fn(async () => []),
    ListClients: vi.fn(async () => []),
    ListUsers: vi.fn(async () => []),
    ListDeletionRequests: vi.fn(async () => []),
    ListEmailChangeRequests: vi.fn(async () => []),
  };
});

vi.mock("@backend/backend/Quotation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/Quotation")>();
  return {
    ...actual,
    ListDrafts: (...args: unknown[]) => mocks.listDrafts(...args),
    ListCustomers: vi.fn(async () => []),
    GetDraft: (...args: unknown[]) => mocks.getDraft(...args),
    GetQuotation: (...args: unknown[]) => mocks.getQuotation(...args),
    ClearDraftContext: vi.fn(async () => {}),
    ClearRevisionContext: vi.fn(async () => {}),
    SetDraftContext: (...args: unknown[]) => mocks.setDraftContext(...args),
    SetRevisionContext: (...args: unknown[]) => mocks.setRevisionContext(...args),
    GetPurchaseOrder: (...args: unknown[]) => mocks.getPurchaseOrder(...args),
    GetPurchaseOrderReview: (...args: unknown[]) => mocks.getPurchaseOrderReview(...args),
    GetPurchaseOrderDocumentState: vi.fn(async () => ({ Document: null, Versions: [] })),
    GetPurchaseOrderHistory: vi.fn(async () => []),
    LoadPOReconciliation: vi.fn(async () => {
      throw new Error("no reconciliation recorded");
    }),
    SavePOReconciliation: vi.fn(async (...args: unknown[]) => args[1]),
    ListPurchaseOrders: (...args: unknown[]) => mocks.listPurchaseOrders(...args),
    CreatePurchaseOrderBlankDraft: (...args: unknown[]) => mocks.createBlank(...args),
    PreviewPurchaseOrderDraftLink: (...args: unknown[]) => mocks.previewLink(...args),
    UpdatePurchaseOrderDraft: (...args: unknown[]) => mocks.updateDraft(...args),
    LinkPurchaseOrderDraftSource: vi.fn(),
    GetQuotationAvailability: vi.fn(async () => ({})),
  };
});

vi.mock("@backend/backend/UpdateAPI", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/UpdateAPI")>();
  return {
    ...actual,
    Version: vi.fn(async () => ""),
    GetChangelog: vi.fn(async () => ""),
    CheckForUpdates: vi.fn(async () => ({ UpdateAvailable: false })),
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const USER = { ID: 7, Email: "staff@example.com", DisplayName: "Sam Staff", Role: "staff" };
const PROFILE = {
  LegalName: "PT Arcon Penta Persada",
  Address: "Jl. Test",
  Phone: "",
  Email: "",
  TaxID: "",
  Currency: "IDR",
  CanonicalUoM: "Lot",
};

// ── The home's data: one row of every verb ──────────────────────────────────

const DRAFT: HomeDraft = {
  id: 412,
  label: "Draft 1",
  subject: "Panel MCC 400A",
  customerName: "PT Infineon Technologies Batam",
  updatedAt: "2026-12-24T13:58:00+07:00",
  itemCount: 14,
};

// Blocked: no category. Fix.
const FIX_PO: HomePODraft = {
  id: 88,
  poNumber: "PO-FIX-88",
  quoteNumber: "1504260061",
  customerName: "PT Panasonic Industrial Devices Batam",
  receivedDate: "2026-12-22",
  businessCategory: "",
  sourceState: "live",
};

// Nothing left to fix. Final Save.
const READY_PO: HomePODraft = {
  id: 91,
  poNumber: "PO-READY-91",
  quoteNumber: "1502260148",
  customerName: "PT Infineon Technologies Batam",
  receivedDate: "2026-12-23",
  businessCategory: "FM",
  sourceState: "live",
};

const awaiting = (row: Partial<HomeAwaiting> & Pick<HomeAwaiting, "id" | "quoteNumber">): HomeAwaiting => ({
  subject: "Supply",
  customerName: "PT McDermott Indonesia",
  latestRevision: 0,
  savedPoCount: 0,
  draftPoCount: 0,
  leafCount: 3,
  remainingLeafCount: 3,
  validUntil: "2026-12-28",
  expiredUnclosed: false,
  closed: false,
  ...row,
});

// Lapsed: Re-issue. Four days left: Create PO at its latest revision (3).
const LAPSED = awaiting({ id: 301, quoteNumber: "1506260019", validUntil: "2026-12-18", expiredUnclosed: true });
const OPEN = awaiting({ id: 318, quoteNumber: "1503260097", latestRevision: 3 });

function homeSource(): unknown {
  return {
    ...quietHomeSource(),
    drafts: async () => ({ rows: [DRAFT], total: 1 }),
    poDrafts: async () => ({ rows: [FIX_PO, READY_PO], total: 2 }),
    awaiting: async () => ({ rows: [LAPSED, OPEN], total: 2 }),
  };
}

// ── Stored records the App opens ────────────────────────────────────────────

function purchaseOrder(overrides: Partial<PurchaseOrderDTO> = {}): PurchaseOrderDTO {
  return {
    PODate: null,
    RequestedDeliveryDate: null,
    UUID: "po-uuid",
    State: "draft",
    QuoteNumber: "1502260148",
    CustomerName: "PT. Buyer",
    BillingAddress: "Jl. Billing",
    DeliveryAddress: "",
    ShipToCode: "",
    ContactEmail: "",
    ContactPhone: "",
    PONumber: "PO-READY-91",
    ReceivedDate: "2026-12-23",
    Incoterms: "CIF",
    Currency: "IDR",
    TaxZone: "FTZ",
    TaxCategory: "SupplyOnly",
    BusinessCategory: "OTHERS",
    AdjustmentReason: "",
    CreatedAt: "2026-12-23T03:00:00Z",
    UpdatedAt: "2026-12-23T03:00:00Z",
    Items: [
      {
        QuotationItemNo: 1,
        QuotationSubNo: null,
        LineNumber: 1,
        Description: "Widget",
        QuantityScaled: 10000,
        UoM: "Lot",
        UnitPriceMinor: 100000,
        DiscountEnabled: false,
        DiscountPercent: 0,
        GrossMinor: 100000,
        DiscountMinor: 0,
        NetMinor: 100000,
      },
    ],
    ID: 91,
    QuotationID: 12,
    SourceRevision: 1,
    CustomerID: 2,
    PaymentTerms: "30 days",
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
    Version: 1,
    ...overrides,
  } as PurchaseOrderDTO;
}

function reviewFor(order: PurchaseOrderDTO): PurchaseOrderReviewDTO {
  return {
    Order: order,
    DocumentState: "none",
    Source: {
      QuotationID: 12,
      RevisionNumber: 1,
      QuoteNumber: order.QuoteNumber,
      CustomerID: 2,
      CustomerName: "PT. Buyer",
      Currency: "IDR",
      PaymentTerms: "45 days",
      Incoterms: "CIF",
      DiscountPercent: 0,
      PrintedSubtotalMinor: 0,
      PrintedDiscountMinor: 0,
      PrintedPpnMinor: 0,
      PrintedGrandTotalMinor: 0,
      Lines: [
        {
          QuotationItemNo: 1,
          QuotationSubNo: null,
          LineLabel: "1",
          Description: "Widget",
          UoM: "Lot",
          QuantityScaled: 10000,
          UnitPriceMinor: 100000,
          DiscountEnabled: false,
          DiscountPercent: 0,
        },
      ],
    },
  } as PurchaseOrderReviewDTO;
}

const DRAFT_ROW = {
  ID: 412,
  Label: "Draft 1",
  Subject: "Panel MCC 400A",
  CustomerName: "PT Infineon Technologies Batam",
  Currency: "IDR",
  CustomerID: 2,
  UpdatedAt: "2026-12-24T13:58:00+07:00",
  Payload: JSON.stringify({
    items: [],
    customerId: 2,
    details: {
      subject: "Panel MCC 400A",
      recipientName: "",
      validity: 30,
      paymentTerm: 90,
      leadTimeYears: 0,
      leadTimeMonths: 0,
      leadTimeWeeks: 0,
      leadTimeDays: 0,
      discountPercent: 0,
      incoterm: "EXW",
      taxZone: "FTZ",
      taxType: "Goods",
      serviceCategory: "",
    },
  }),
};

function archivedQuotation() {
  return {
    ID: 301,
    QuoteNumber: "1506260019",
    RevisionNumber: 2,
    CustomerCode: 2,
    CustomerName: "PT McDermott Indonesia",
    CustomerAddress: "Jl. Klien 12",
    Subject: "Supply",
    Currency: "IDR",
    CreatedAt: "2026-10-20T10:00:00Z",
    RecipientName: "",
    RecipientAddress: "",
    Incoterm: "DAP",
    ValidityDays: 45,
    PaymentTermDays: 60,
    LeadTimeYears: 0,
    LeadTimeMonths: 1,
    LeadTimeWeeks: 0,
    LeadTimeDays: 0,
    DiscountPercent: 0,
    TaxZone: "FTZ",
    TaxCategory: "",
    TaxType: "Goods",
    ServiceCategory: "",
    AvailableRevisions: [2, 1, 0],
    Items: [],
  };
}

// ── Harness ─────────────────────────────────────────────────────────────────

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
  for (const mock of Object.values(mocks)) mock.mockClear();
  markFeaturesTutorialComplete(window.localStorage, USER.ID, "purchase-order");
  markFeaturesTutorialComplete(window.localStorage, USER.ID, "quotation");
  mocks.restoreSession.mockResolvedValue(USER);
  mocks.currentUser.mockResolvedValue(USER);
  mocks.getCompany.mockResolvedValue(PROFILE);
  mocks.getCompanyProfile.mockResolvedValue(PROFILE);
  mocks.homeSource.mockImplementation(homeSource);
  mocks.getDraft.mockResolvedValue(DRAFT_ROW);
  mocks.getQuotation.mockResolvedValue(archivedQuotation());
  mocks.getPurchaseOrder.mockImplementation(async (...args: unknown[]) =>
    args[0] === 88
      ? purchaseOrder({ ID: 88, PONumber: "PO-FIX-88", BusinessCategory: "" })
      : purchaseOrder({ ID: 91 })
  );
  mocks.getPurchaseOrderReview.mockImplementation(async () => reviewFor(purchaseOrder({ ID: 91 })));
  mocks.createBlank.mockResolvedValue(
    purchaseOrder({ ID: 41, QuoteNumber: "", PONumber: "", QuotationID: 0, SourceRevision: 0, CustomerID: 0 })
  );
  mocks.updateDraft.mockImplementation(async (...args: unknown[]) => {
    const input = args[0] as { ID: number; ExpectedVersion: number };
    // The saved row is the one that was opened: the blank row for 41, the
    // linked PO for every other id.
    const base =
      input.ID === 41
        ? { ID: 41, QuoteNumber: "", PONumber: "", QuotationID: 0, SourceRevision: 0, CustomerID: 0 }
        : { ID: input.ID };
    return { Order: purchaseOrder({ ...base, Version: input.ExpectedVersion + 1 }) };
  });
  mocks.previewLink.mockRejectedValue(new Error("stop after the link preview"));
  Element.prototype.scrollIntoView = () => undefined;
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  vi.restoreAllMocks();
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  window.localStorage.clear();
});

async function flush(times = 3): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

async function renderHome(): Promise<void> {
  await act(async () => {
    root.render(
      <ToastProvider>
        <App />
      </ToastProvider>
    );
  });
  await flush();
}

function button(label: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (found === null) throw new Error(`no button labelled ${label}`);
  return found;
}

async function click(label: string): Promise<void> {
  await act(async () => {
    button(label).click();
  });
  await flush();
}

function workspace(): string | null {
  return document.querySelector<HTMLElement>("[data-app-shell]")?.getAttribute("data-workspace") ?? null;
}

/** The primary nav tab that is the current page, or null off a workspace. */
function activeTab(): string | null {
  const current = document.querySelector<HTMLElement>('nav[aria-label="Primary"] [aria-current="page"]');
  return current === null ? null : (current.textContent ?? "").trim().replace(/\d+$/, "").trim();
}

function poNumberField(): string | null {
  return document.querySelector<HTMLInputElement>('input[aria-label="Customer PO number"]')?.value ?? null;
}

/**
 * The Final Save step is on screen: the review's "Continue final save", or the
 * confirmation's own "Final save" when the review has nothing to decide and the
 * editor goes straight to it. The editor's shell button is capital-S "Final
 * Save" and is not this.
 */
function reviewStepOpen(): boolean {
  return (
    document.querySelector('button[aria-label="Continue final save"], button[aria-label="Final save"]') !== null
  );
}

function finalSaveBar(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>('[data-app-shell] div.sticky button[aria-label="Final Save"]');
}

describe("home actions land on the right screen (#741)", () => {
  it("Fix opens that PO draft in the PO editor, and not its review", async () => {
    await renderHome();
    expect(workspace()).toBe("home");

    await click("Fix purchase order draft PO-FIX-88, PT Panasonic Industrial Devices Batam");

    expect(mocks.getPurchaseOrder).toHaveBeenCalledWith(88);
    expect(workspace()).toBe("purchase-order");
    expect(activeTab()).toBe("Editor");
    expect(poNumberField()).toBe("PO-FIX-88");
    expect(reviewStepOpen()).toBe(false);
  });

  it("Resume opens that quotation draft in the quotation editor", async () => {
    await renderHome();

    await click("Resume draft Panel MCC 400A, PT Infineon Technologies Batam");

    expect(mocks.getDraft).toHaveBeenCalledWith(412);
    expect(workspace()).toBe("quotation");
    expect(activeTab()).toBe("Editor");
    expect(mocks.setDraftContext).toHaveBeenCalledWith(412);
  });

  it("Re-issue opens that quotation for its next revision", async () => {
    await renderHome();

    await click("Re-issue quotation 1506260019, PT McDermott Indonesia");

    expect(mocks.getQuotation).toHaveBeenCalledWith(301);
    // The quotation arrives at revision 02, so the editor is for revision 03.
    expect(mocks.setRevisionContext).toHaveBeenCalledWith("1506260019", 3);
    expect(workspace()).toBe("quotation");
    expect(activeTab()).toBe("Editor");
  });

  it("Create PO opens the PO editor with the quotation's latest revision as the source", async () => {
    await renderHome();

    await click("Create a purchase order from quotation 1503260097, PT McDermott Indonesia");

    expect(workspace()).toBe("purchase-order");
    expect(activeTab()).toBe("Editor");
    // The editor creates its blank row once and previews the link to exactly
    // the (quotation, latest revision) pair the row carried.
    expect(mocks.createBlank).toHaveBeenCalledTimes(1);
    expect(mocks.previewLink).toHaveBeenCalledWith(41, 318, 3);
  });

  it("Final Save opens the PO and then its review when nothing is left to fix", async () => {
    await renderHome();

    await click("Final Save purchase order draft PO-READY-91, PT Infineon Technologies Batam");

    expect(mocks.getPurchaseOrder).toHaveBeenCalledWith(91);
    expect(workspace()).toBe("purchase-order");
    // The review step is on screen once the editor had mounted the draft, and
    // it is that PO's review.
    expect(reviewStepOpen()).toBe(true);
    expect(document.body.textContent).toContain("PO-READY-91");
  });

  it("Final Save stays in the editor, without a review, when something is left to fix", async () => {
    mocks.getPurchaseOrder.mockImplementation(async () =>
      purchaseOrder({ ID: 91, BusinessCategory: "" })
    );
    await renderHome();

    await click("Final Save purchase order draft PO-READY-91, PT Infineon Technologies Batam");

    expect(workspace()).toBe("purchase-order");
    expect(poNumberField()).toBe("PO-READY-91");
    expect(reviewStepOpen()).toBe(false);
    expect(finalSaveBar()?.getAttribute("aria-disabled")).toBe("true");
  });

  it("New quotation and New purchase order open the editors", async () => {
    await renderHome();
    await click("New quotation");
    expect(workspace()).toBe("quotation");
    expect(activeTab()).toBe("Editor");
  });

  it("New purchase order opens the blank PO editor", async () => {
    await renderHome();
    await click("New purchase order");
    expect(workspace()).toBe("purchase-order");
    expect(activeTab()).toBe("Editor");
  });

  it.each([
    ["Open Quotation", "quotation", "Editor"],
    ["Open Purchase Orders", "purchase-order", "Editor"],
  ])("the %s dock tile opens that workspace", async (label, expectedWorkspace, expectedTab) => {
    await renderHome();
    await click(label);
    expect(workspace()).toBe(expectedWorkspace);
    expect(activeTab()).toBe(expectedTab);
  });

  it.each([
    ["Delivery Order (coming later)"],
    ["Invoice (coming later)"],
  ])("the %s tile is inert", async (label) => {
    await renderHome();
    expect(button(label).disabled).toBe(true);
    await click(label);
    expect(workspace()).toBe("home");
  });

  it("the three view-all links open Drafts, PO Drafts and Archive", async () => {
    await renderHome();
    await click("View all quotation drafts");
    expect(workspace()).toBe("quotation");
    expect(activeTab()).toBe("Drafts");
  });

  it("View all purchase order drafts opens the PO Drafts tab", async () => {
    await renderHome();
    await click("View all purchase order drafts");
    expect(workspace()).toBe("purchase-order");
    expect(activeTab()).toBe("Drafts");
  });

  it("the archive link opens the quotation archive", async () => {
    await renderHome();
    await click("Open the quotation archive");
    expect(workspace()).toBe("quotation");
    expect(activeTab()).toBe("Archive");
  });
});
