// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { PurchaseOrderDTO } from "./purchaseOrder";
import type { PurchaseOrderReviewDTO } from "./poFinalize";
import { purchaseOrderReportFixture } from "./poReportFixtures";
import { initialReportFilters, toReportQuery } from "./poReportPage";
import { ToastProvider } from "./toast";
import { markFeaturesTutorialComplete } from "./featuresTutorial";
import { todayWIB } from "./workspaceSettings";

// Ticket 02: the page-history stack for Home → workspace → settings.
//
// The real App with only the desktop bindings replaced, so every assertion is
// the production wiring: Back from a settings page returns to the preserved
// workspace (never straight Home), a dirty editor survives the round-trip
// without a discard prompt, list filters/page/tab and the finalize review
// step survive, Save draft and Final Save live in the shell action bar, and
// sign-out clears the unsaved state.
//
// What this cannot show: pixel placement of the action bar (Jessy's visual
// follow-up owns that; this suite pins the structure -- the buttons render
// once, in the sticky shell slot), and real window scrolling (jsdom has no
// layout, so the suite pins the save/restore calls instead).

const mocks = vi.hoisted(() => ({
  restoreSession: vi.fn((..._args: unknown[]): unknown => undefined),
  currentUser: vi.fn((..._args: unknown[]): unknown => undefined),
  logout: vi.fn(async (..._args: unknown[]) => {}),
  getCompany: vi.fn((..._args: unknown[]): unknown => undefined),
  getCompanyUnits: vi.fn(async (..._args: unknown[]) => [{ Value: "Lot", Label: "Lot" }]),
  getCurrencyCatalogue: vi.fn(async (..._args: unknown[]) => [
    {
      code: "IDR",
      exponent: 0,
      symbol: "Rp",
      position: "before",
      groupSep: ".",
      decimalSep: ",",
      symbolSpaced: false,
    },
  ]),
  listDrafts: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  listCustomers: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  getDraft: vi.fn((..._args: unknown[]): unknown => undefined),
  getCompanyProfile: vi.fn(async (..._args: unknown[]) => ({})),
  getCompanyLogo: vi.fn(async (..._args: unknown[]) => ({ LogoBase64: "", LogoMime: "", BuiltIn: true })),
  getCompanyLabels: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  listClients: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  listUsers: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  listDeletionRequests: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  listEmailChangeRequests: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  myDeletionRequests: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  myEmailChangeRequests: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  version: vi.fn(async (..._args: unknown[]) => ""),
  getChangelog: vi.fn(async (..._args: unknown[]) => ""),
  checkForUpdates: vi.fn(async (..._args: unknown[]) => ({ UpdateAvailable: false })),
  listPOSourceQuotations: vi.fn((..._args: unknown[]): unknown => undefined),
  listPOSourceRevisions: vi.fn((..._args: unknown[]): unknown => undefined),
  validatePOSource: vi.fn(async (..._args: unknown[]) => ({ Valid: true, Reason: "" })),
  createPurchaseOrderDraft: vi.fn((..._args: unknown[]): unknown => undefined),
  createBlankPurchaseOrderDraft: vi.fn((..._args: unknown[]): unknown => undefined),
  updatePurchaseOrderDraft: vi.fn((..._args: unknown[]): unknown => undefined),
  getPurchaseOrder: vi.fn((..._args: unknown[]): unknown => undefined),
  getPurchaseOrderReview: vi.fn((..._args: unknown[]): unknown => undefined),
  listPurchaseOrders: vi.fn(async (..._args: unknown[]): Promise<Record<string, unknown>> => ({
    PurchaseOrders: [],
    Customers: [],
    Page: 1,
    PageSize: 15,
    Total: 0,
    TotalPages: 1,
  })),
  getPurchaseOrderDocumentState: vi.fn(async (..._args: unknown[]) => ({
    Document: null,
    Versions: [],
  })),
  loadReconciliation: vi.fn(async (..._args: unknown[]) => {
    throw new Error("no reconciliation recorded");
  }),
  saveReconciliation: vi.fn(async (...args: unknown[]) => args[1]),
  getPurchaseOrderReport: vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined),
}));

// Issue #741: Home now reads its own data. This file is about another
// workspace, so the home's reads are quiet here and every binding count below
// stays about that workspace (HomePage.dom.test.tsx covers the home's reads).
vi.mock("./homeSource", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./homeSource")>();
  const { quietHomeSource } = await import("./components/home/homeFixtures");
  return { ...actual, createHomeSource: quietHomeSource };
});
vi.mock("@backend/backend/AuthAPI", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/AuthAPI")>();
  return {
    ...actual,
    RestoreSession: (...args: unknown[]) => mocks.restoreSession(...args),
    CurrentUser: (...args: unknown[]) => mocks.currentUser(...args),
    Logout: (...args: unknown[]) => mocks.logout(...args),
    GetCompany: (...args: unknown[]) => mocks.getCompany(...args),
    MyDeletionRequests: (...args: unknown[]) => mocks.myDeletionRequests(...args),
    MyEmailChangeRequests: (...args: unknown[]) => mocks.myEmailChangeRequests(...args),
  };
});

vi.mock("@backend/backend/AdminAPI", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/AdminAPI")>();
  return {
    ...actual,
    GetCompanyUnits: (...args: unknown[]) => mocks.getCompanyUnits(...args),
    GetCurrencyCatalogue: (...args: unknown[]) => mocks.getCurrencyCatalogue(...args),
    GetCompanyProfile: (...args: unknown[]) => mocks.getCompanyProfile(...args),
    GetCompanyLogo: (...args: unknown[]) => mocks.getCompanyLogo(...args),
    GetCompanyLabels: (...args: unknown[]) => mocks.getCompanyLabels(...args),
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
    ListDrafts: (...args: unknown[]) => mocks.listDrafts(...args),
    ListCustomers: (...args: unknown[]) => mocks.listCustomers(...args),
    GetDraft: (...args: unknown[]) => mocks.getDraft(...args),
    ClearDraftContext: vi.fn(async () => {}),
    ClearRevisionContext: vi.fn(async () => {}),
    SetDraftContext: vi.fn(async () => {}),
    SetRevisionContext: vi.fn(async () => {}),
    ListPOSourceQuotations: (...args: unknown[]) => mocks.listPOSourceQuotations(...args),
    ListPOSourceRevisions: (...args: unknown[]) => mocks.listPOSourceRevisions(...args),
    ValidatePOSource: (...args: unknown[]) => mocks.validatePOSource(...args),
    CreatePurchaseOrderDraft: (...args: unknown[]) =>
      mocks.createPurchaseOrderDraft(...args),
    CreatePurchaseOrderBlankDraft: (...args: unknown[]) =>
      mocks.createBlankPurchaseOrderDraft(...args),
    UpdatePurchaseOrderDraft: (...args: unknown[]) =>
      mocks.updatePurchaseOrderDraft(...args),
    GetPurchaseOrder: (...args: unknown[]) =>
      mocks.getPurchaseOrder(...args),
    GetPurchaseOrderReview: (...args: unknown[]) =>
      mocks.getPurchaseOrderReview(...args),
    GetPurchaseOrderDocumentState: (...args: unknown[]) =>
      mocks.getPurchaseOrderDocumentState(...args),
    LoadPOReconciliation: (...args: unknown[]) =>
      mocks.loadReconciliation(...args),
    SavePOReconciliation: (...args: unknown[]) =>
      mocks.saveReconciliation(...args),
    ListPurchaseOrders: (...args: unknown[]) =>
      mocks.listPurchaseOrders(...args),
    GetPurchaseOrderReport: (...args: unknown[]) =>
      mocks.getPurchaseOrderReport(...args),
  };
});

vi.mock("@backend/backend/UpdateAPI", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/UpdateAPI")>();
  return {
    ...actual,
    Version: (...args: unknown[]) => mocks.version(...args),
    GetChangelog: (...args: unknown[]) => mocks.getChangelog(...args),
    CheckForUpdates: (...args: unknown[]) => mocks.checkForUpdates(...args),
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const USER = {
  ID: 7,
  Email: "staff@example.com",
  DisplayName: "Sam Staff",
  Role: "staff",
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

function purchaseOrder(overrides: Partial<PurchaseOrderDTO> = {}): PurchaseOrderDTO {
  return {
    PODate: null,
    RequestedDeliveryDate: null,
    UUID: "po-uuid-502",
    State: "draft",
    QuoteNumber: "1502260052",
    CustomerName: "PT. Buyer",
    BillingAddress: "Jl. Billing",
    DeliveryAddress: "",
    ShipToCode: "",
    ContactEmail: "",
    ContactPhone: "",
    PONumber: "PO-502",
    ReceivedDate: "2026-10-22",
    Incoterms: "CIF",
    Currency: "IDR",
    TaxZone: "FTZ",
    TaxCategory: "SupplyOnly",
    BusinessCategory: "OTHERS",
    AdjustmentReason: "",
    CreatedAt: "2026-10-22T03:00:00Z",
    UpdatedAt: "2026-10-22T03:00:00Z",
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
    ID: 7,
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
  };
}

const REVIEW: PurchaseOrderReviewDTO = {
  Order: purchaseOrder(),
  DocumentState: "none",
  Source: {
    QuotationID: 12,
    RevisionNumber: 1,
    QuoteNumber: "1502260052",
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
};

let container: HTMLDivElement;
let root: Root;
let scrollToSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  window.localStorage.clear();
  for (const mock of Object.values(mocks)) mock.mockClear();
  mocks.restoreSession.mockResolvedValue(USER);
  mocks.currentUser.mockResolvedValue(USER);
  mocks.getCompany.mockResolvedValue(PROFILE);
  mocks.getCompanyProfile.mockResolvedValue(PROFILE);
  mocks.getPurchaseOrderReview.mockResolvedValue(REVIEW);
  mocks.listPurchaseOrders.mockResolvedValue({
    PurchaseOrders: [],
    Customers: [],
    Page: 1,
    PageSize: 15,
    Total: 0,
    TotalPages: 1,
  });
  mocks.getPurchaseOrderReport.mockImplementation(async (query: unknown) => {
    const report = purchaseOrderReportFixture();
    report.filter = { ...(query as typeof report.filter) };
    return report;
  });
  // jsdom has no scrollIntoView; the custom Select uses it to keep the
  // highlighted option visible.
  Element.prototype.scrollIntoView = () => undefined;
  // jsdom has no layout: scrolling is a stub that only logs. Replace it so
  // the save/restore calls the stack test pins stay assertion-clean.
  scrollToSpy = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  scrollToSpy.mockRestore();
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  window.localStorage.clear();
});

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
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

/**
 * Opens a stored draft through the Drafts list. #655 retired the Editor tab's
 * source-less draft, so an editor in this suite is always a record that exists.
 */
async function openStoredDraft(): Promise<void> {
  mocks.listPurchaseOrders.mockResolvedValue({
    PurchaseOrders: [
      {
        UUID: "po-uuid-502",
        State: "draft",
        PONumber: "PO-502",
        QuoteNumber: "1502260052",
        CustomerName: "PT. Buyer",
        ReceivedDate: "2026-10-22",
        Currency: "IDR",
        ID: 7,
        CustomerID: 2,
        SourceRevision: 1,
        SourceMissing: false,
      },
    ],
    Customers: [{ Name: "PT. Buyer", ID: 2 }],
    Page: 1,
    PageSize: 15,
    Total: 1,
    TotalPages: 1,
  });
  mocks.getPurchaseOrder.mockResolvedValue(purchaseOrder());
  await renderApp();
  await act(async () => {
    button("Open Purchase Orders").click();
  });
  await flush();
  await act(async () => {
    navTab("Drafts").click();
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 300));
  });
  await act(async () => {
    button("Open purchase order PO-502").click();
  });
  await flush();
}

function button(label: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no button labelled ${label}`);
  return found;
}

function buttonWithText(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
    (node) => node.textContent?.trim() === label
  );
  if (found === undefined) throw new Error(`no button reading ${label}`);
  return found;
}

/** A workspace tab in the primary nav, tolerating a drafts badge. */
function navTab(label: string): HTMLButtonElement {
  const nav = document.querySelector<HTMLElement>('nav[aria-label="Primary"]');
  const found = Array.from(nav?.querySelectorAll<HTMLButtonElement>("button") ?? []).find(
    (node) => node.textContent?.trim().startsWith(label)
  );
  if (found === undefined) throw new Error(`no tab labelled ${label}`);
  return found;
}

function input(ariaLabel: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(
    `input[aria-label="${ariaLabel}"], textarea[aria-label="${ariaLabel}"]`
  );
  if (found === null) throw new Error(`no input labelled ${ariaLabel}`);
  return found;
}

function discardPrompt(): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    '[role="alertdialog"][aria-label="Discard unsaved changes?"]'
  );
}

function workspace(): string | null {
  return (
    document
      .querySelector<HTMLElement>("[data-app-shell]")
      ?.getAttribute("data-workspace") ?? null
  );
}

function typeInto(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string
): void {
  act(() => {
    const prototype =
      element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    setter?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function chooseFromSelect(control: string, option: string): Promise<void> {
  await act(async () => {
    button(control).click();
  });
  const found = Array.from(
    document.querySelectorAll<HTMLElement>('[role="option"]')
  ).find((node) => node.textContent?.trim() === option);
  if (found === undefined) throw new Error(`no option ${option} in ${control}`);
  await act(async () => {
    found.click();
  });
  await flush();
}

async function openMenuItem(label: string): Promise<void> {
  await act(async () => {
    button("Account menu for Sam Staff").click();
  });
  await act(async () => {
    const found = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    ).find((node) => node.textContent?.trim() === label);
    if (found === undefined) throw new Error(`no menu item ${label}`);
    found.click();
  });
  await flush();
}

/** The sticky shell action-bar slot below the page. */
function actionBar(): HTMLElement {
  const bars = Array.from(document.querySelectorAll<HTMLElement>("[data-app-shell] div.sticky"));
  const found = bars.find((node) => node.className.includes("bottom-0"));
  if (found === undefined) throw new Error("no shell action bar rendered");
  return found;
}

function withinActionBar(label: string): HTMLButtonElement | null {
  try {
    const bar = actionBar();
    return bar.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  } catch {
    return null;
  }
}

describe("PO back stack (ticket 02)", () => {
  beforeEach(() => {
    markFeaturesTutorialComplete(window.localStorage, USER.ID, "purchase-order");
  });

  it("Home → workspace → settings → workspace → Home keeps a dirty editor with no prompt", async () => {
    await openStoredDraft();

    typeInto(input("Customer PO number"), "DIRTY-PO-502");
    await flush();

    await openMenuItem("Purchase Order settings");

    // The round-trip never asks: the editor is kept alive behind the page.
    expect(discardPrompt()).toBeNull();
    expect(workspace()).toBe("purchase-order-settings");
    expect(document.getElementById("po-settings-heading")).not.toBeNull();
    // Back never jumps straight Home from a settings page.
    expect(workspace()).not.toBe("home");

    await act(async () => {
      button("Back").click();
    });
    await flush();

    expect(discardPrompt()).toBeNull();
    expect(workspace()).toBe("purchase-order");
    expect(input("Customer PO number").value).toBe("DIRTY-PO-502");

    await act(async () => {
      button("Back to Home").click();
    });
    await flush();
    // Leaving the workspace with a dirty editor still asks -- only the
    // settings round-trip is exempt.
    expect(discardPrompt()).not.toBeNull();
    await act(async () => {
      button("Discard changes").click();
    });
    await flush();
    expect(workspace()).toBe("home");
  });

  it("Save draft and Final Save render once, in the shell action bar", async () => {
    mocks.updatePurchaseOrderDraft.mockImplementation(async (fields: unknown) => {
      const input = fields as Record<string, unknown>;
      return {
        Order: {
          ...purchaseOrder(),
          Version: 2,
          PONumber: String(input.PONumber ?? ""),
        },
      };
    });
    await openStoredDraft();

    // The open record reports its actions up; the footer keeps only Cancel.
    const shellSave = withinActionBar("Save draft");
    const shellFinal = withinActionBar("Final Save");
    expect(shellSave).not.toBeNull();
    expect(shellFinal).not.toBeNull();
    expect(
      document.querySelectorAll('button[aria-label="Save draft"]')
    ).toHaveLength(1);
    expect(
      document.querySelectorAll('button[aria-label="Final Save"]')
    ).toHaveLength(1);

    // The shell Save draft drives the same persistence as the footer did.
    typeInto(input("Customer PO number"), "SHELL-PO-502");
    await flush();
    await act(async () => {
      withinActionBar("Save draft")?.click();
    });
    await flush();
    expect(mocks.updatePurchaseOrderDraft).toHaveBeenCalledTimes(1);
    expect(mocks.createBlankPurchaseOrderDraft).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Purchase order draft saved.");

    // A settings page has no PO actions: the bar stands down while hidden.
    await openMenuItem("Purchase Order settings");
    expect(document.getElementById("po-settings-heading")).not.toBeNull();
    expect(withinActionBar("Save draft")).toBeNull();
  });

  it("Drafts filters, page and tab survive a settings round-trip", async () => {
    mocks.listPurchaseOrders.mockImplementation(async (query: unknown) => {
      const page = (query as { Page: number }).Page;
      return {
        PurchaseOrders: [
          {
            UUID: "po-uuid-row",
            State: "draft",
            PONumber: "ACME-1",
            QuoteNumber: "1502260052",
            CustomerName: "Acme Corp",
            ReceivedDate: "2026-10-22",
            Currency: "IDR",
            ID: 61,
            CustomerID: 2,
            SourceRevision: 1,
            SourceMissing: false,
          },
        ],
        Customers: [{ Name: "Acme Corp", ID: 2 }],
        Page: page,
        PageSize: 15,
        Total: 30,
        TotalPages: 2,
      };
    });
    await renderApp();
    await act(async () => {
      button("Open Purchase Orders").click();
    });
    await flush();
    await act(async () => {
      navTab("Drafts").click();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });

    typeInto(input("Search purchase orders"), "ACME");
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    await act(async () => {
      button("Next page").click();
    });
    await flush();
    expect(input("Search purchase orders").value).toBe("ACME");
    expect(document.body.textContent).toContain("Showing 16–30 of 30 purchase orders");

    await openMenuItem("Purchase Order settings");
    expect(document.getElementById("po-settings-heading")).not.toBeNull();

    await act(async () => {
      button("Back").click();
    });
    await flush();

    // Same tab, same filters, same page: the list was kept alive, not rebuilt.
    expect(navTab("Drafts").getAttribute("aria-current")).toBe("page");
    expect(input("Search purchase orders").value).toBe("ACME");
    expect(document.body.textContent).toContain("Showing 16–30 of 30 purchase orders");
  });

  it("the finalize review step survives a settings round-trip", async () => {
    mocks.listPurchaseOrders.mockResolvedValue({
      PurchaseOrders: [
        {
          UUID: "po-uuid-502",
          State: "draft",
          PONumber: "PO-502",
          QuoteNumber: "1502260052",
          CustomerName: "PT. Buyer",
          ReceivedDate: "2026-10-22",
          Currency: "IDR",
          ID: 7,
          CustomerID: 2,
          SourceRevision: 1,
          SourceMissing: false,
        },
      ],
      Customers: [{ Name: "PT. Buyer", ID: 2 }],
      Page: 1,
      PageSize: 15,
      Total: 1,
      TotalPages: 1,
    });
    mocks.getPurchaseOrder.mockResolvedValue(purchaseOrder());
    mocks.updatePurchaseOrderDraft.mockImplementation(async (fields: unknown) => {
      const input = fields as Record<string, unknown>;
      return {
        Order: {
          ...purchaseOrder(),
          PONumber: String(input.PONumber ?? "PO-502"),
          Version: 2,
        },
      };
    });
    await renderApp();
    await act(async () => {
      button("Open Purchase Orders").click();
    });
    await flush();
    await act(async () => {
      navTab("Drafts").click();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 300));
    });
    await act(async () => {
      button("Open purchase order PO-502").click();
    });
    await flush();

    await act(async () => {
      withinActionBar("Final Save")?.click();
    });
    await flush();
    expect(document.body.textContent).toContain(
      "One-way: a saved record is read-only"
    );

    await openMenuItem("Purchase Order settings");
    expect(discardPrompt()).toBeNull();
    expect(document.getElementById("po-settings-heading")).not.toBeNull();

    await act(async () => {
      button("Back").click();
    });
    await flush();
    expect(document.body.textContent).toContain(
      "One-way: a saved record is read-only"
    );
    expect(button("Back to editor")).not.toBeNull();
  });

  it("restores the saved scroll position on the way back", async () => {
    let scrollYValue = 0;
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => scrollYValue,
    });
    try {
      await renderApp();
      await act(async () => {
        button("Open Purchase Orders").click();
      });
      await flush();

      scrollYValue = 400;
      await openMenuItem("Purchase Order settings");
      scrollToSpy.mockClear();

      await act(async () => {
        button("Back").click();
      });
      await flush();
      expect(scrollToSpy).toHaveBeenCalledWith(0, 400);
    } finally {
      // jsdom owns scrollY; leave no test-only property behind.
      delete (window as unknown as Record<string, unknown>).scrollY;
    }
  });
});

describe("Quotation back stack (ticket 02)", () => {
  beforeEach(() => {
    markFeaturesTutorialComplete(window.localStorage, USER.ID, "quotation");
    markFeaturesTutorialComplete(window.localStorage, USER.ID, "purchase-order");
  });

  it("Home → editor → settings → editor → Home keeps a dirty editor with no prompt", async () => {
    await renderApp();
    await act(async () => {
      button("Open Quotation").click();
    });
    const subject = document.querySelector<HTMLInputElement>(
      'input[placeholder="Supply and installation of electrical and mechanical systems"]'
    );
    if (subject === null) throw new Error("subject field not found");
    typeInto(subject, "Unsaved quotation work");

    await openMenuItem("Quotation settings");
    expect(discardPrompt()).toBeNull();
    expect(workspace()).toBe("quotation-settings");
    expect(workspace()).not.toBe("home");

    await act(async () => {
      button("Back").click();
    });
    await flush();
    expect(workspace()).toBe("quotation");
    expect(
      document.querySelector<HTMLInputElement>(
        'input[placeholder="Supply and installation of electrical and mechanical systems"]'
      )?.value
    ).toBe("Unsaved quotation work");
  });
});

describe("Quotation note counts as entered work (#535)", () => {
  beforeEach(() => {
    markFeaturesTutorialComplete(window.localStorage, USER.ID, "quotation");
    markFeaturesTutorialComplete(window.localStorage, USER.ID, "purchase-order");
  });

  it("a note-only edit marks the editor dirty and enables Save draft", async () => {
    await renderApp();
    await act(async () => {
      button("Open Quotation").click();
    });
    await flush();

    // A pristine editor has nothing to save.
    expect(buttonWithText("Save draft").disabled).toBe(true);

    const note = document.querySelector<HTMLElement>(
      '[role="textbox"][aria-label="Note"]'
    );
    if (note === null) throw new Error("note editor not found");
    await act(async () => {
      note.innerHTML = "<p>Call before delivery</p>";
      note.dispatchEvent(new Event("input", { bubbles: true }));
    });

    // The note is quotation content: it must enable Save draft, drive the
    // leave guard and reach the #537 snapshot like any other entered field.
    expect(buttonWithText("Save draft").disabled).toBe(false);
  });
});

describe("sign-out clears the stack (ticket 02)", () => {
  beforeEach(() => {
    markFeaturesTutorialComplete(window.localStorage, USER.ID, "purchase-order");
  });

  it("no unsaved workspace, history or scroll survives sign-out", async () => {
    await openStoredDraft();
    typeInto(input("Customer PO number"), "SIGNOUT-PO-502");
    await flush();
    expect(input("Customer PO number").value).toBe("SIGNOUT-PO-502");

    await openMenuItem("Purchase Order settings");
    expect(workspace()).toBe("purchase-order-settings");

    // Open the menu fresh on the settings page and sign out.
    await act(async () => {
      button("Account menu for Sam Staff").click();
    });
    await act(async () => {
      const found = Array.from(
        document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
      ).find((node) => node.textContent?.trim() === "Sign out");
      if (found === undefined) throw new Error("no menu item Sign out");
      found.click();
    });
    await flush();

    // Signed out: the login surface, no workspace, no settings context.
    expect(document.body.textContent).toContain("Sign in");
    expect(workspace()).toBeNull();
  });
});

// Issue #595: the Features Tutorial is a real App-level journey. These tests
// drive the same shell the staff see, including the first-open gate, the
// settings replay card and the practice quotation selector.
async function waitFor(ms: number): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

/** The app settles the session check asynchronously; poll for the control
 * rather than assuming one flush is enough under a loaded suite. */
async function waitForButton(label: string): Promise<HTMLButtonElement> {
  const started = Date.now();
  while (Date.now() - started < 8000) {
    const found = document.querySelector<HTMLButtonElement>(
      `button[aria-label="${label}"]`
    );
    if (found !== null) return found;
    await waitFor(100);
  }
  throw new Error(`no button labelled ${label}`);
}

describe("Features Tutorial (issue #595)", () => {
  it("walks the Quotation workspace, finishes, and replays from settings", { timeout: 30000 }, async () => {
    await renderApp();
    const open = await waitForButton("Open Quotation");
    await act(async () => {
      open.click();
    });
    await flush();
    await waitFor(650);
    expect(document.body.textContent).toContain("Features Tutorial");
    expect(document.body.textContent).toContain("One workspace, three views");

    // The tour owns the page transitions: Editor -> Drafts -> Archive ->
    // Settings. Walk it step by step (the guide's own step id, polled) rather
    // than by a fixed delay, so a longer script (#607) or a loaded runner
    // cannot make the walk race its own motion phases.
    while (tutorialStepID() !== "quotation-settings-tutorial") {
      const from = tutorialStepID();
      const next = document.querySelector<HTMLButtonElement>(
        'button[aria-label="Next step"]'
      );
      if (next === null) {
        throw new Error(
          `the tour never reached its final step (on ${from ?? "none"})`
        );
      }
      act(() => next.click());
      await waitForTutorialStepChange(from);
    }
    expect(document.body.textContent).toContain("Replay this tutorial anytime");
    expect(document.body.textContent).toContain("Replay tutorial");
    act(() => button("Finish Features Tutorial").click());
    await flush();
    expect(document.body.textContent).not.toContain("One workspace, three views");
    expect(document.body.textContent).toContain("Replay tutorial");

    // The settings card re-triggers from step 1.
    act(() => button("Replay Features Tutorial").click());
    await flush();
    await waitFor(650);
    expect(document.body.textContent).toContain("One workspace, three views");

    // Skip marks it seen, so a reload + workspace entry stays quiet.
    act(() => button("Skip Features Tutorial").click());
    await flush();
    act(() => root.unmount());
    root = createRoot(container);
    await renderApp();
    await act(async () => {
      button("Open Quotation").click();
    });
    await flush();
    await waitFor(650);
    expect(document.body.textContent).not.toContain("One workspace, three views");
  });

  it("does not mark the tour seen when the user leaves mid-tour", { timeout: 20000 }, async () => {
    await renderApp();
    const open = await waitForButton("Open Quotation");
    await act(async () => {
      open.click();
    });
    await flush();
    await waitFor(650);
    expect(document.body.textContent).toContain("One workspace, three views");

    act(() => button("Back to Home").click());
    await flush();
    expect(document.body.textContent).not.toContain("One workspace, three views");

    act(() => button("Open Quotation").click());
    await flush();
    await waitFor(650);
    expect(document.body.textContent).toContain("One workspace, three views");
    act(() => button("Skip Features Tutorial").click());
    await flush();
  });

  // Issue #603: the link flow is guided one real click at a time. The tour's
  // active step, its beacon label and the real selector control are asserted
  // together, because a guide that advances on its own would still pass a
  // text-only test.
  function tutorialStepID(): string | null {
    return (
      document.querySelector<HTMLElement>("[data-features-tutorial]")?.dataset
        .featuresTutorialStep ?? null
    );
  }

  function beaconText(): string {
    return (
      document.querySelector<HTMLElement>("[data-tutorial-beacon]")?.textContent ??
      ""
    );
  }

  function selectorDialog(): Element | null {
    return document.querySelector('[data-tutorial="tutorial-selector"]');
  }

  /** The motion phases hold a step off-screen while it fades, so poll for the
   *  settled state rather than assuming a duration. */
  async function waitForTutorialStep(id: string): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < 8000) {
      if (tutorialStepID() === id) return;
      await waitFor(50);
    }
    throw new Error(
      `tutorial stayed on ${tutorialStepID() ?? "none"} instead of ${id}`
    );
  }

  /** Polls the guide's own step id until the Next click has swapped it. */
  async function waitForTutorialStepChange(from: string | null): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < 8000) {
      if (tutorialStepID() !== from) return;
      await waitFor(100);
    }
    throw new Error(`tutorial stayed on ${from ?? "none"}`);
  }

  async function waitForBeacon(label: string): Promise<void> {
    const started = Date.now();
    while (Date.now() - started < 8000) {
      if (beaconText().includes(label)) return;
      await waitFor(50);
    }
    throw new Error(`no ${label} beacon appeared`);
  }

  it("guides the PO link one click at a time and reaches the editor only after confirmation", { timeout: 25000 }, async () => {
    await renderApp();
    const open = await waitForButton("Open Purchase Orders");
    await act(async () => {
      open.click();
    });
    await flush();
    await waitFor(650);
    expect(document.body.textContent).toContain("One workspace, three views");

    act(() => button("Next step").click());
    await waitForTutorialStep("po-link");
    await waitForBeacon("Click");
    // The rail's link card is the target and carries a Click cue. Nothing is
    // open yet.
    expect(
      document.querySelector('[data-tutorial="po-link-button"]')
    ).not.toBeNull();
    expect(selectorDialog()).toBeNull();

    act(() => button("Link quotation").click());
    await waitForTutorialStep("po-selector-quotation");
    await waitForBeacon("Select");
    // Step 1: the practice row, with the guide docked and the modal usable.
    expect(document.body.textContent).toContain("Select the practice quotation");
    expect(selectorDialog()).not.toBeNull();
    expect(document.body.textContent).toContain("Step 1 of 2");
    expect(document.body.textContent).toContain("TUT-2026-001");
    expect(document.body.textContent).toContain("Vera Features Tutorial (MOCK)");
    expect(mocks.listPOSourceQuotations).not.toHaveBeenCalled();

    act(() =>
      button("Quotation TUT-2026-001, Vera Features Tutorial (MOCK)").click()
    );
    await waitForTutorialStep("po-selector-revision");
    await waitForBeacon("Click");
    // Step 2 of 2: Link revision 0 is the one primary action; no third step.
    expect(
      document.querySelector('[data-tutorial="tutorial-selector-confirm"]')
    ).not.toBeNull();
    expect(document.body.textContent).toContain("Step 2 of 2");
    expect(document.body.textContent).not.toContain("Step 3");
    expect(document.body.textContent).not.toContain(
      "Quotation values appear inline"
    );

    act(() => button("Link revision 0").click());
    await waitForTutorialStep("po-payment-terms");
    // Only now does the tour move to the inline editor.
    expect(selectorDialog()).toBeNull();
    expect(document.body.textContent).toContain("MOCK-TUTORIAL-PO");
    expect(document.body.textContent).toContain("Quotation values appear inline");
    expect(document.body.textContent).toContain("Quotation item 2");

    // The whole journey is client-only: every real call stayed untouched.
    expect(mocks.listPOSourceQuotations).not.toHaveBeenCalled();
    expect(mocks.listPOSourceRevisions).not.toHaveBeenCalled();
    expect(mocks.validatePOSource).not.toHaveBeenCalled();
    expect(mocks.createPurchaseOrderDraft).not.toHaveBeenCalled();
    expect(mocks.updatePurchaseOrderDraft).not.toHaveBeenCalled();
    expect(mocks.getPurchaseOrderReview).not.toHaveBeenCalled();
  });

  it("closes the selector when the tour goes back, and re-entering starts cleanly", { timeout: 20000 }, async () => {
    await renderApp();
    const open = await waitForButton("Open Purchase Orders");
    await act(async () => {
      open.click();
    });
    await flush();
    await waitFor(650);
    act(() => button("Next step").click());
    await waitForTutorialStep("po-link");
    act(() => button("Link quotation").click());
    await waitForTutorialStep("po-selector-quotation");
    expect(selectorDialog()).not.toBeNull();

    // A deeper micro-step: picking the row leaves the guide waiting on the
    // step 2 Link revision 0 control.
    act(() =>
      button("Quotation TUT-2026-001, Vera Features Tutorial (MOCK)").click()
    );
    await waitForTutorialStep("po-selector-revision");
    expect(selectorDialog()).not.toBeNull();

    // Back is an unfulfilled exit: it closes the selector and returns to the
    // link that opened it, never to a step pointing inside the closed dialog.
    act(() => button("Previous step").click());
    await waitForTutorialStep("po-link");
    expect(selectorDialog()).toBeNull();
    await waitForBeacon("Click");

    // Re-entering starts a fresh selector at step 1, not the abandoned step.
    act(() => button("Link quotation").click());
    await waitForTutorialStep("po-selector-quotation");
    expect(selectorDialog()).not.toBeNull();
    expect(document.body.textContent).toContain("Step 1 of 2");

    // Skip closes it too; no tour step is left pointing at a closed dialog.
    act(() => button("Skip Features Tutorial").click());
    await flush();
    expect(selectorDialog()).toBeNull();
    expect(document.querySelector("[data-features-tutorial]")).toBeNull();
  });

  async function waitForQuoteBar(): Promise<HTMLElement> {
    const started = Date.now();
    while (Date.now() - started < 8000) {
      const found = document.querySelector<HTMLElement>(
        '[data-tutorial="po-quote-bar"]'
      );
      if (found !== null) return found;
      await waitFor(50);
    }
    throw new Error("the tutorial never opened the quotation bar");
  }

  /** The link flow is a prerequisite for the quote-bar lesson; this walks it
   *  exactly as staff do, so each test pays only for what it asserts. */
  async function walkToPaymentTerms(): Promise<void> {
    await renderApp();
    const open = await waitForButton("Open Purchase Orders");
    await act(async () => {
      open.click();
    });
    await flush();
    await waitFor(650);
    act(() => button("Next step").click());
    await waitForTutorialStep("po-link");
    act(() => button("Link quotation").click());
    await waitForTutorialStep("po-selector-quotation");
    act(() =>
      button("Quotation TUT-2026-001, Vera Features Tutorial (MOCK)").click()
    );
    await waitForTutorialStep("po-selector-revision");
    act(() => button("Link revision 0").click());
    await waitForTutorialStep("po-payment-terms");
  }

  /** Issue #606: the ghost lesson follows the quote-bar lesson, so a ghost test
   *  walks both real lessons rather than jumping the guide. */
  async function walkToGhostIntro(): Promise<void> {
    await walkToPaymentTerms();
    act(() => input("Payment terms").focus());
    await waitForQuoteBar();
    await waitForTutorialStep("po-quote-bar");
    act(() => button("Next step").click());
    await waitForTutorialStep("po-quote-choice");
    act(() => button("Use quotation value").click());
    await waitForTutorialStep("po-quote-result");
    act(() => button("Next step").click());
    await waitForTutorialStep("po-ghost");
  }

  function ghostCards(): Element[] {
    return Array.from(document.querySelectorAll("[data-quotation-ghost]"));
  }

  it("opens the quotation bar on Press and keeps it open while the guide explains it", { timeout: 30000 }, async () => {
    await walkToPaymentTerms();
    await waitForBeacon("Press");

    expect(input("Payment terms").value).toBe("45 days");
    // The bar is a hands-on lesson: it is closed until the field is pressed.
    expect(document.body.textContent).not.toContain("Value from quotation");

    act(() => input("Payment terms").focus());
    await waitForQuoteBar();
    await waitForTutorialStep("po-quote-bar");
    expect(document.body.textContent).toContain("Value from quotation");
    expect(document.body.textContent).toContain("30 days");

    // Next moves the guide's focus into the tooltip. The bar must survive that
    // because a reveal, not focus luck, holds it open.
    act(() => button("Next step").click());
    await waitForTutorialStep("po-quote-choice");
    await waitForQuoteBar();
    expect(
      document.querySelector('[data-tutorial="po-quote-bar-actions"]')
    ).not.toBeNull();
    expect(document.activeElement).not.toBe(input("Payment terms"));

    act(() => button("Use quotation value").click());
    await waitForTutorialStep("po-quote-result");
    expect(input("Payment terms").value).toBe("30 days");
    expect(input("Payment terms").style.borderColor).toBe("rgb(82, 152, 115)");
    // The result step explains both outcomes and that editing reopens the
    // choice, not only the path this run took.
    expect(document.body.textContent).toContain("Green");
    expect(document.body.textContent).toContain("White");
    expect(document.body.textContent).toContain(
      "Editing the field brings the choice back"
    );
    // The result step is no longer a forced-open surface.
    expect(document.body.textContent).not.toContain("Value from quotation");

    // The whole lesson stayed client-only.
    expect(mocks.getPurchaseOrderReview).not.toHaveBeenCalled();
    expect(mocks.updatePurchaseOrderDraft).not.toHaveBeenCalled();
    expect(mocks.createPurchaseOrderDraft).not.toHaveBeenCalled();
    expect(mocks.validatePOSource).not.toHaveBeenCalled();
  });

  it("resolves the choice from either bar action and leaves the field white when the entered value is kept", { timeout: 30000 }, async () => {
    await walkToPaymentTerms();
    act(() => input("Payment terms").focus());
    await waitForQuoteBar();
    await waitForTutorialStep("po-quote-bar");
    act(() => button("Next step").click());
    await waitForTutorialStep("po-quote-choice");
    await waitForQuoteBar();

    // Keeping the entered value is a real answer, not a round-trip through the
    // quotation value first: the step offers both sides while the guide is up.
    expect(
      document.querySelector('button[aria-label="Use quotation value"]')
    ).not.toBeNull();
    act(() => button("Use my value").click());
    await waitForTutorialStep("po-quote-result");

    expect(input("Payment terms").value).toBe("45 days");
    expect(input("Payment terms").style.borderColor).toBe("");
    expect(document.body.textContent).toContain("White");

    expect(mocks.getPurchaseOrderReview).not.toHaveBeenCalled();
    expect(mocks.updatePurchaseOrderDraft).not.toHaveBeenCalled();
  });

  it("accepts the first quotation ghost and explains the updated line", { timeout: 40000 }, async () => {
    await walkToGhostIntro();

    // The intro points at the first unclaimed leaf card and explains what it
    // shows: the practice order claims items 1-3 by reference, leaving item 4.
    expect(ghostCards()).toHaveLength(1);
    const firstGhost = ghostCards()[0];
    expect(firstGhost.textContent).toContain("Quotation 4");
    expect(firstGhost.textContent).toContain("Tutorial unmatched item (MOCK)");
    expect(document.body.textContent).toContain("reference");

    act(() => button("Next step").click());
    await waitForTutorialStep("po-ghost-choice");
    await waitForBeacon("Click");
    expect(
      document.querySelector('[data-tutorial="po-ghost-accept"]')
    ).not.toBeNull();
    expect(
      document.querySelector('[data-tutorial="po-ghost-reject"]')
    ).not.toBeNull();
    expect(input("Quantity for sub-item 1 of line 2").value).toBe("3");

    act(() => button("Add quotation item 4").click());
    await waitForTutorialStep("po-ghost-result");

    // Adding removes that ghost and puts the quotation item on the order.
    expect(ghostCards()).toHaveLength(0);
    expect(input("Description for line 5").value).toBe(
      "Tutorial unmatched item (MOCK)"
    );
    expect(document.body.textContent).toContain("brings its quotation item back");

    act(() => button("Next step").click());
    await waitForTutorialStep("po-extra");

    expect(mocks.updatePurchaseOrderDraft).not.toHaveBeenCalled();
    expect(mocks.createPurchaseOrderDraft).not.toHaveBeenCalled();
    expect(mocks.getPurchaseOrderReview).not.toHaveBeenCalled();
    expect(mocks.saveReconciliation).not.toHaveBeenCalled();
  });

  it("hides the first quotation ghost for the session and keeps the PO values", { timeout: 40000 }, async () => {
    await walkToGhostIntro();
    act(() => button("Next step").click());
    await waitForTutorialStep("po-ghost-choice");
    await waitForBeacon("Click");
    expect(input("Quantity for sub-item 1 of line 2").value).toBe("3");

    act(() => button("Hide quotation item 4").click());
    await waitForTutorialStep("po-ghost-result");

    // Hiding removes the ghost for this session only and leaves the entered
    // PO values untouched; nothing is recorded.
    expect(ghostCards()).toHaveLength(0);
    expect(input("Quantity for sub-item 1 of line 2").value).toBe("3");
    expect(document.body.textContent).toContain("stays unbought");

    act(() => button("Next step").click());
    await waitForTutorialStep("po-extra");

    expect(mocks.updatePurchaseOrderDraft).not.toHaveBeenCalled();
    expect(mocks.createPurchaseOrderDraft).not.toHaveBeenCalled();
    expect(mocks.getPurchaseOrderReview).not.toHaveBeenCalled();
    expect(mocks.saveReconciliation).not.toHaveBeenCalled();
  });

  it("closes the selector when staff leave the workspace mid-link", { timeout: 20000 }, async () => {
    await renderApp();
    const open = await waitForButton("Open Purchase Orders");
    await act(async () => {
      open.click();
    });
    await flush();
    await waitFor(650);
    act(() => button("Next step").click());
    await waitForTutorialStep("po-link");
    act(() => button("Link quotation").click());
    await waitForTutorialStep("po-selector-quotation");
    expect(selectorDialog()).not.toBeNull();

    act(() => button("Back to Home").click());
    await flush();
    await waitFor(300);
    expect(selectorDialog()).toBeNull();
    expect(document.querySelector("[data-features-tutorial]")).toBeNull();
    expect(document.body.textContent).not.toContain(
      "Select the practice quotation"
    );
  });
});

describe("Reports workspace (#630, admin-only since #683)", () => {
  /** #683: Reports is admin-only, so its workspace tests sign in as admins. */
  function useAdminSession(): void {
    const admin = { ...USER, Role: "admin" };
    mocks.restoreSession.mockResolvedValue(admin);
    mocks.currentUser.mockResolvedValue(admin);
  }

  // #741: the home's workspace dock lists what can be opened first, then the
  // two coming-later workspaces, so Reports now follows Purchase Orders.
  it("offers Reports to an admin after Purchase Orders, before Admin and the coming-later workspaces", async () => {
    useAdminSession();
    await renderApp();

    const labels = [
      "Open Quotation",
      "Open Purchase Orders",
      "Open Reports",
      "Open Admin Dashboard",
      "Delivery Order (coming later)",
      "Invoice (coming later)",
    ];
    const positions = labels.map((label) =>
      Array.from(document.querySelectorAll<HTMLButtonElement>("button")).findIndex(
        (node) => node.getAttribute("aria-label") === label
      )
    );
    for (let index = 1; index < positions.length; index += 1) {
      expect(positions[index]).toBeGreaterThan(positions[index - 1]);
    }
    expect(button("Open Reports").disabled).toBe(false);
  });

  it("shows Reports to an admin as well, with Admin Dashboard after it", async () => {
    const admin = { ...USER, ID: 8, DisplayName: "Ada Admin", Role: "admin" };
    mocks.restoreSession.mockResolvedValue(admin);
    mocks.currentUser.mockResolvedValue(admin);
    await renderApp();

    const reports = button("Open Reports");
    const adminCard = button("Open Admin Dashboard");
    expect(reports.disabled).toBe(false);
    expect(adminCard.disabled).toBe(false);
    expect(
      reports.compareDocumentPosition(adminCard) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("opens Reports as a standalone shell workspace and Back returns Home", async () => {
    useAdminSession();
    await renderApp();
    await act(async () => {
      button("Open Reports").click();
    });
    await flush();

    expect(workspace()).toBe("reports");
    expect(document.getElementById("reports-heading")?.textContent).toBe(
      "Reports"
    );
    expect(document.querySelector('nav[aria-label="Primary"]')).toBeNull();
    expect(document.body.textContent).not.toContain("Purchase Order settings");
    expect(discardPrompt()).toBeNull();
    expect(mocks.getPurchaseOrderReport).toHaveBeenCalledTimes(1);

    await act(async () => {
      button("Back to Home").click();
    });
    await flush();

    expect(workspace()).toBe("home");
    expect(document.getElementById("reports-heading")).not.toBeNull();
    // The workspace stays mounted but hidden, so going back keeps its state.
    expect(document.getElementById("reports-heading")?.closest("[hidden]")).not.toBeNull();
  });

  it("keeps the selected filters across Account settings and back", async () => {
    useAdminSession();
    await renderApp();
    await act(async () => {
      button("Open Reports").click();
    });
    await flush();
    expect(mocks.getPurchaseOrderReport).toHaveBeenCalledTimes(1);

    await act(async () => {
      button("Custom date range").click();
    });
    await flush();
    const initialQuery = toReportQuery(initialReportFilters(todayWIB(), "IDR"));
    const yearlyQuery = { ...initialQuery, bucket: "year" };
    await chooseFromSelect("Bucket", "Year");

    // Two reads only: the new year-bucketed Performance overview and the exact
    // monthly snapshot the browser already holds from the initial Year view.
    // The year-bucketed overview never substitutes for that monthly source; it
    // is reused by exact query identity rather than fetched a second time.
    expect(
      mocks.getPurchaseOrderReport.mock.calls.map((call) => call[0])
    ).toEqual([initialQuery, yearlyQuery]);
    expect(
      (mocks.getPurchaseOrderReport.mock.calls as unknown[][]).filter(
        (call) => (call[0] as { bucket: string }).bucket === "month"
      )
    ).toHaveLength(1);
    expect(button("Bucket").textContent).toContain("Year");

    await openMenuItem("Account settings");
    expect(workspace()).toBe("account");

    await act(async () => {
      button("Back").click();
    });
    await flush();

    expect(workspace()).toBe("reports");
    expect(button("Bucket").textContent).toContain("Year");
    // Issue #645 Q645-4: returning revalidates the currently required visible
    // scopes exactly once — the year-bucketed Performance overview and the
    // exact monthly snapshot By period still shows — while the filters and
    // local selections survive. It is never a silent stale-cache return, and
    // never a background sweep of scopes the screen does not require.
    expect(
      mocks.getPurchaseOrderReport.mock.calls.map((call) => call[0])
    ).toEqual([initialQuery, yearlyQuery, yearlyQuery, initialQuery]);
    expect(
      (mocks.getPurchaseOrderReport.mock.calls as unknown[][]).filter(
        (call) => (call[0] as { bucket: string }).bucket === "month"
      )
    ).toHaveLength(2);
  });

  it("keeps the existing unsaved-document guard after a Reports visit", async () => {
    useAdminSession();
    await renderApp();
    await act(async () => {
      button("Open Reports").click();
    });
    await flush();
    await act(async () => {
      button("Back to Home").click();
    });
    await flush();

    await act(async () => {
      button("Open Quotation").click();
    });
    await flush();

    const subjectField = document.querySelector<HTMLInputElement>(
      'input[placeholder="Supply and installation of electrical and mechanical systems"]'
    );
    if (subjectField === null) throw new Error("no quotation subject field");
    typeInto(subjectField, "Unsaved after Reports");
    await flush();

    await act(async () => {
      button("Back to Home").click();
    });
    await flush();

    expect(discardPrompt()).not.toBeNull();
    await act(async () => {
      button("Keep editing").click();
    });
    await flush();
    expect(workspace()).toBe("quotation");
    expect(subjectField.value).toBe("Unsaved after Reports");
  });
});
