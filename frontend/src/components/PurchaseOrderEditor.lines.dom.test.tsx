import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrencyInfo } from "../format";
import type { PurchaseOrderSourceLineDTO } from "../poFinalize";
import type { PurchaseOrderDTO, PurchaseOrderDTOItem } from "../purchaseOrder";
import { PurchaseOrderEditorPage, type POEditorShellActions } from "./PurchaseOrderEditor";
import type { ReconciliationSession } from "../poReconciliation";
import type { ReconciliationTransport } from "../poReconciliationAdapter";

const {
  reviewMock,
  updateMock,
  documentStateMock,
} = vi.hoisted(() => ({
  reviewMock: vi.fn(),
  updateMock: vi.fn(),
  documentStateMock: vi.fn(),
}));

vi.mock("@backend/backend/Quotation", () => ({
  CorrectPurchaseOrder: vi.fn(),
  CreatePurchaseOrderBlankDraft: vi.fn(),
  FinalizePurchaseOrder: vi.fn(),
  GetActivePurchaseOrderDocumentContent: vi.fn(),
  GetPurchaseOrder: vi.fn(),
  GetPurchaseOrderDocumentState: (...args: unknown[]) => documentStateMock(...args),
  GetPurchaseOrderDocumentVersionContent: vi.fn(),
  GetPurchaseOrderDocumentVersion: vi.fn(),
  GetPurchaseOrderHistory: vi.fn(async () => []),
  GetPurchaseOrderReview: (...args: unknown[]) => reviewMock(...args),
  LinkPurchaseOrderDraftSource: vi.fn(),
  PreviewPurchaseOrderDraftLink: vi.fn(),
  RemovePurchaseOrderDocument: vi.fn(),
  UpdatePurchaseOrderDraft: (...args: unknown[]) => updateMock(...args),
  AssignPurchaseOrderConfirmationNumber: vi.fn(),
  AttachPurchaseOrderDocument: vi.fn(),
}));

vi.mock("@backend/models", () => {
  class Input {
    constructor(source: Record<string, unknown>) {
      Object.assign(this, source);
    }
  }
  return {
    backend: {
      PurchaseOrderCorrectionInput: Input,
      PurchaseOrderFinalizeInput: Input,
      PurchaseOrderItemInput: Input,
      PurchaseOrderUpdateInput: Input,
      PurchaseOrderBlankCreateInput: Input,
    },
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const IDR: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

const UOMS = [
  { value: "Pc", label: "Pc" },
  { value: "Box", label: "Box" },
];
const INCOTERMS = [
  { value: "EXW", label: "EXW" },
  { value: "CIF", label: "CIF" },
];

function sourceLine(overrides: Partial<PurchaseOrderSourceLineDTO> = {}): PurchaseOrderSourceLineDTO {
  return {
    QuotationItemNo: 1,
    QuotationSubNo: null,
    LineLabel: "1",
    Description: "Widget",
    UoM: "Pc",
    QuantityScaled: 20000,
    UnitPriceMinor: 10000,
    DiscountEnabled: false,
    DiscountPercent: 0,
    ...overrides,
  };
}

function dtoItem(overrides: Partial<PurchaseOrderDTOItem> = {}): PurchaseOrderDTOItem {
  return {
    LineNumber: 1,
    Description: "Widget",
    QuantityScaled: 20000,
    UoM: "Pc",
    UnitPriceMinor: 10000,
    DiscountEnabled: false,
    DiscountPercent: 0,
    GrossMinor: 200000000,
    DiscountMinor: 0,
    NetMinor: 200000000,
    QuotationItemNo: 1,
    QuotationSubNo: null,
    ...overrides,
  };
}

function linkedOrder(overrides: Partial<PurchaseOrderDTO> = {}): PurchaseOrderDTO {
  return {
    PODate: "2026-10-01",
    RequestedDeliveryDate: null,
    UUID: "uuid-517",
    State: "draft",
    QuoteNumber: "1502260052",
    CustomerName: "PT. Buyer",
    BillingAddress: "",
    DeliveryAddress: "",
    ShipToCode: "",
    ContactEmail: "",
    ContactPhone: "",
    PONumber: "PO-517",
    ReceivedDate: "2026-10-02",
    Incoterms: "EXW",
    Currency: "IDR",
    TaxZone: "FTZ",
    TaxCategory: "SupplyOnly",
    BusinessCategory: "OTHERS",
    TaxType: "Goods",
    ServiceCategory: "",
    AdjustmentReason: "",
    CreatedAt: "2026-10-02T10:00:00Z",
    UpdatedAt: "2026-10-02T10:00:00Z",
    Items: [dtoItem()],
    ID: 7,
    QuotationID: 12,
    SourceRevision: 1,
    SourceMissing: false,
    CustomerID: 2,
    PaymentTerms: "45 days",
    DiscountPercent: 0,
    PpnBps: 0,
    SubtotalMinor: 0,
    DiscountMinor: 0,
    PpnMinor: 0,
    AdjustmentMinor: 0,
    GrandTotalMinor: 0,
    PrintedSubtotalMinor: 20000,
    PrintedDiscountMinor: 0,
    PrintedPpnMinor: 0,
    PrintedGrandTotalMinor: 20000,
    Version: 4,
    ...overrides,
  };
}

function reviewSource(lines: PurchaseOrderSourceLineDTO[]) {
  return {
    QuotationID: 12,
    RevisionNumber: 1,
    QuoteNumber: "1502260052",
    CustomerID: 2,
    CustomerName: "PT. Buyer",
    Currency: "IDR",
    PaymentTerms: "45 days",
    Incoterms: "EXW",
    DiscountPercent: 0,
    PrintedSubtotalMinor: 20000,
    PrintedDiscountMinor: 0,
    PrintedPpnMinor: 0,
    PrintedGrandTotalMinor: 20000,
    Lines: lines,
  };
}

function fakeTransport(initial: ReconciliationSession | null): ReconciliationTransport & {
  stored: ReconciliationSession | null;
  saves: ReconciliationSession[];
} {
  const backend: ReconciliationTransport & {
    stored: ReconciliationSession | null;
    saves: ReconciliationSession[];
  } = {
    stored: initial,
    saves: [],
    load: vi.fn(async () => {
      if (backend.stored === null) throw new Error("no reconciliation recorded");
      return backend.stored;
    }),
    save: vi.fn(async (_poID: string, session: ReconciliationSession) => {
      backend.saves.push(session);
      backend.stored = {
        ...session,
        ID: 3,
        POVersion: session.POVersion + 1,
        UpdatedAt: "2026-10-28T00:00:02Z",
      };
      return backend.stored;
    }),
  };
  return backend;
}

let container: HTMLDivElement;
let root: Root;
let shellActions: POEditorShellActions | null;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  (Element.prototype as unknown as { scrollTo?: () => void }).scrollTo = () => undefined;
  reviewMock.mockReset();
  updateMock.mockReset();
  documentStateMock.mockReset();
  documentStateMock.mockResolvedValue({ Document: null, Versions: [] });
  updateMock.mockImplementation(async (input: unknown) => {
    const fields = input as Record<string, unknown>;
    return {
      Order: linkedOrder({
        PaymentTerms: String(fields.PaymentTerms ?? "45 days"),
        ConfirmationRequested: Boolean(fields.ConfirmationRequested),
        Version: Number(fields.ExpectedVersion ?? 4),
      }),
    };
  });
  shellActions = null;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function input(label: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"], textarea[aria-label="${label}"]`);
  if (found === null) throw new Error(`no input labelled ${label}`);
  return found;
}

function lineInput(label: string): HTMLInputElement | null {
  return (
    Array.from(
      document.querySelectorAll<HTMLInputElement>(`input[aria-label="${label}"], textarea[aria-label="${label}"]`)
    ).find((entry) => entry.closest("[data-quotation-ghost]") === null) ?? null
  );
}

function checkbox(label: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(
    `input[type="checkbox"][aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no checkbox labelled ${label}`);
  return found;
}

function button(label: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no button labelled ${label}`);
  return found;
}

function openRowMenu(label: string): HTMLElement {
  const trigger = document.querySelector<HTMLButtonElement>(
    `button[aria-label="Actions for ${label}"]`
  );
  if (trigger === null) throw new Error(`no row menu for ${label}`);
  act(() => trigger.click());
  const menu = document.querySelector<HTMLElement>('[role="menu"]');
  if (menu === null) throw new Error(`no open row menu for ${label}`);
  return menu;
}

function menuItemText(text: string): HTMLButtonElement {
  const menu = document.querySelector<HTMLElement>('[role="menu"]');
  if (menu === null) throw new Error("no open row menu");
  const found = Array.from(
    menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
  ).find((candidate) => candidate.textContent?.trim() === text);
  if (found === undefined) throw new Error(`no menu item saying ${text}`);
  return found;
}

function splitLine(rowLabel: string): void {
  openRowMenu(rowLabel);
  act(() => menuItemText("Split into sub-items").click());
}

function typeInto(element: HTMLInputElement, value: string): void {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")?.set;
    setter?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function blur(element: HTMLElement): Promise<void> {
  return act(async () => {
    element.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
}

async function renderEditor(
  transport: ReconciliationTransport,
  order: PurchaseOrderDTO = linkedOrder()
) {
  await act(async () => {
    root.render(
      <PurchaseOrderEditorPage
        order={order}
        currency={IDR}
        uomOptions={UOMS}
        incotermOptions={INCOTERMS}
        onSaved={() => undefined}
        onCancel={() => undefined}
        actionsInShell
        onShellActions={(actions) => {
          shellActions = actions;
        }}
        reconciliationTransport={transport}
        actorId={7}
        actorName="Rina"
      />
    );
  });
  await flush();
  await flush();
}

describe("line reconciliation in the editor (ticket 05)", () => {
  it("a differing line blur commit records the entered value as a keep", async () => {
    reviewMock.mockResolvedValue({ Source: reviewSource([sourceLine()]), DocumentState: "none" });
    const transport = fakeTransport(null);
    await renderEditor(transport);

    expect(document.body.textContent).toContain("Quotation 1");

    const quantity = input("Quantity for line 1");
    typeInto(quantity, "3");
    await blur(quantity);
    await flush();

    expect(input("Quantity for line 1").value).toBe("3");
    expect(
      document.querySelector('button[aria-label="Keep PO entry for Line 1 quantity"]')
    ).toBeNull();
    if (shellActions === null) throw new Error("no shell actions reported");
    expect(shellActions.unresolvedCount).toBe(0);
  });

  it("a matching line blur commit shows the match notice and creates no item", async () => {
    reviewMock.mockResolvedValue({ Source: reviewSource([sourceLine()]), DocumentState: "none" });
    const transport = fakeTransport(null);
    await renderEditor(transport);

    const quantity = input("Quantity for line 1");
    typeInto(quantity, "2.0000");
    await blur(quantity);
    await flush();

    expect(document.body.textContent).toContain("Line 1 quantity: matches the Quotation");
    expect(
      document.querySelector('button[aria-label="Keep PO entry for Line 1 quantity"]')
    ).toBeNull();
    if (shellActions === null) throw new Error("no shell actions reported");
    expect(shellActions.unresolvedCount).toBe(0);
  });

  it("duplicate matches block Final Save until one match is corrected", async () => {
    reviewMock.mockResolvedValue({ Source: reviewSource([sourceLine()]), DocumentState: "none" });
    const transport = fakeTransport(null);
    await renderEditor(
      transport,
      linkedOrder({
        Items: [
          dtoItem({ LineNumber: 1 }),
          dtoItem({ LineNumber: 2, Description: "Widget again", QuotationItemNo: 1 }),
        ],
      })
    );

    await flush();
    if (shellActions === null) throw new Error("no shell actions reported");
    expect(shellActions.blockedMessage).toContain("Duplicate match · Quotation 1");
    act(() => shellActions?.onBlockedActivate());
    await flush();
    expect(document.body.textContent).toContain("Duplicate match · Quotation 1");

    button("Quotation match for Line 2").click();
    await flush();
    const extra = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[role="option"]')
    ).find((option) =>
      (option.textContent ?? "").includes("Extra line (no quotation match)")
    );
    if (extra === undefined) throw new Error("no match options opened");
    act(() => extra.click());
    await flush();
    await flush();

    if (shellActions === null) throw new Error("no shell actions reported");
    expect(shellActions.blockedMessage).toBeNull();
    expect(shellActions.unresolvedCount).toBe(0);
  });

  it("an unknown reference blocks until corrected to a valid match", async () => {
    reviewMock.mockResolvedValue({ Source: reviewSource([sourceLine()]), DocumentState: "none" });
    const transport = fakeTransport(null);
    await renderEditor(
      transport,
      linkedOrder({
        Items: [dtoItem({ QuotationItemNo: 99, QuotationSubNo: null, Description: "Mystery" })],
      })
    );

    await flush();
    if (shellActions === null) throw new Error("no shell actions reported");
    expect(shellActions.blockedMessage).toContain("Unknown reference · 99");
    act(() => shellActions?.onBlockedActivate());
    await flush();
    expect(document.body.textContent).toContain("Unknown reference · 99");

    act(() => button("Quotation match for Line 1").click());
    await flush();
    const allOptions = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[role="option"]')
    );
    const valid = allOptions.find((el) => (el.textContent ?? "").includes("1 — Widget"));
    if (valid === undefined) throw new Error("no quotation 1 option");
    act(() => valid.click());
    await flush();
    await flush();

    expect(shellActions.blockedMessage).toBeNull();
  });

  it("removing a matched line surfaces its quotation item as a remaining choice", async () => {
    reviewMock.mockResolvedValue({ Source: reviewSource([sourceLine()]), DocumentState: "none" });
    const transport = fakeTransport(null);
    await renderEditor(transport);

    const quantity = input("Quantity for line 1");
    typeInto(quantity, "3");
    await blur(quantity);
    await flush();

    button("Add extra line").click();
    await flush();
    typeInto(input("Description for line 2"), "Extra line");
    openRowMenu("line 1");
    act(() => button("Delete line 1").click());
    await flush();

    const remainingDescriptions = Array.from(
      document.querySelectorAll<HTMLInputElement>('[aria-label^="Description for line"]')
    ).filter((entry) => entry.closest("[data-quotation-ghost]") === null);
    expect(remainingDescriptions).toHaveLength(1);
    expect(remainingDescriptions[0]?.value).toBe("Extra line");

    if (shellActions === null) throw new Error("no shell actions reported");
    expect(shellActions.unresolvedCount).toBe(0);
    expect(document.body.textContent).toContain("Quotation 1");
    expect(
      document.querySelector('button[aria-label="Add quotation item 1"]')
    ).not.toBeNull();
    act(() => button("Hide quotation item 1").click());
    await flush();
    if (shellActions === null) throw new Error("no shell actions after hide");
    expect(shellActions.unresolvedCount).toBe(0);
    expect(
      document.querySelector(
        'button[aria-label="Show 1 hidden quotation items"]'
      )
    ).not.toBeNull();
    expect(
      document.querySelector('button[aria-label="Add quotation item 1"]')
    ).toBeNull();
  });

  it("a draft save submits the persisted id and the editor alias per line", async () => {
    reviewMock.mockResolvedValue({ Source: reviewSource([sourceLine()]), DocumentState: "none" });
    const transport = fakeTransport(null);
    await renderEditor(
      transport,
      linkedOrder({
        ID: 7,
        Version: 4,
        Items: [
          {
            ID: 101,
            ClientKey: "client:aaa",
            LineNumber: 1,
            Description: "Widget",
            QuantityScaled: 20000,
            UoM: "Pc",
            UnitPriceMinor: 10000,
            DiscountEnabled: false,
            DiscountPercent: 0,
            GrossMinor: 200000000,
            DiscountMinor: 0,
            NetMinor: 200000000,
            QuotationItemNo: 1,
            QuotationSubNo: null,
          },
        ],
      })
    );

    if (shellActions === null) throw new Error("no shell actions reported");
    await act(async () => {
      shellActions?.onSave();
    });
    await flush();
    await flush();
    const sent = updateMock.mock.calls[0]?.[0] as { Items?: { ID?: unknown; ClientKey?: unknown }[] };
    expect(sent.Items).toHaveLength(1);
    expect(sent.Items?.[0]?.ID).toBe(101);
    expect(sent.Items?.[0]?.ClientKey).toBe("client:aaa");

    const save = transport.save as ReturnType<typeof vi.fn>;
    expect(save).toHaveBeenCalledTimes(1);
    const session = save.mock.calls[0][1] as ReconciliationSession;
    expect(session.LineIdentities).toEqual([
      { Key: "client:aaa", ID: 101, Removed: false },
    ]);
  });
});

describe("committed select and checkbox values (F3)", () => {
  it("selecting a different UoM commits the new value, not the stale one", async () => {
    reviewMock.mockResolvedValue({ Source: reviewSource([sourceLine()]), DocumentState: "none" });
    const transport = fakeTransport(null);
    await renderEditor(transport);

    const select = document.querySelector<HTMLSelectElement>(
      'select[aria-label="Unit of measure for line 1"]'
    );
    if (select === null) throw new Error("no UoM select");
    await act(async () => {
      select.value = "Box";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await blur(select);
    await flush();
    await flush();

    expect(select.value).toBe("Box");
    expect(
      document.querySelector('button[aria-label="Keep PO entry for Line 1 unit of measure"]')
    ).toBeNull();
    if (shellActions === null) throw new Error("no shell actions reported");
    expect(shellActions.unresolvedCount).toBe(0);
  });

  it("offers no row discount control (#653)", async () => {
    reviewMock.mockResolvedValue({ Source: reviewSource([sourceLine()]), DocumentState: "none" });
    const transport = fakeTransport(null);
    await renderEditor(transport);

    expect(
      document.querySelector('button[aria-label="Enable a discount for line 1"]')
    ).toBeNull();
    expect(
      document.querySelector('input[aria-label="Discount percentage for line 1"]')
    ).toBeNull();
    if (shellActions === null) throw new Error("no shell actions reported");
    expect(shellActions.unresolvedCount).toBe(0);
  });

  it("labels a loaded legacy row and round-trips its retired discount unchanged (C3/C9)", async () => {
    reviewMock.mockResolvedValue({
      Source: reviewSource([sourceLine()]),
      DocumentState: "none",
    });
    const transport = fakeTransport(null);
    await renderEditor(
      transport,
      linkedOrder({
        Items: [
          dtoItem({
            ID: 101,
            QuotationItemNo: null,
            QuotationSubNo: null,
            LineKind: "quotation",
            Description: "Legacy widget",
            DiscountEnabled: true,
            DiscountPercent: 10,
          }),
        ],
      })
    );
    await flush();

    expect(document.body.textContent).toContain(
      "Legacy line — no quotation match"
    );
    expect(
      document.querySelector('button[aria-label="Enable a discount for line 1"]')
    ).toBeNull();
    expect(
      document.querySelector('input[aria-label="Discount percentage for line 1"]')
    ).toBeNull();
    if (shellActions === null) throw new Error("no shell actions reported");
    await act(async () => {
      shellActions?.onSave();
    });
    await flush();
    await flush();
    const sent = updateMock.mock.calls[0]?.[0] as {
      Items?: {
        LineKind?: string;
        QuotationItemNo?: unknown;
        QuotationSubNo?: unknown;
        DiscountEnabled?: boolean;
        DiscountPercent?: number;
      }[];
    };
    expect(sent.Items?.[0]).toMatchObject({
      LineKind: "quotation",
      QuotationItemNo: null,
      QuotationSubNo: null,
      DiscountEnabled: true,
      DiscountPercent: 10,
    });
    expect(sent.Items?.[0]?.LineKind).not.toBe("legacy");
  });

  it("renders the inline Unsold and price-loss badges from the workspace baseline (#653)", async () => {
    reviewMock.mockResolvedValue({ Source: reviewSource([sourceLine()]), DocumentState: "none" });
    const transport = fakeTransport(null);
    await renderEditor(
      transport,
      linkedOrder({
        Items: [
          dtoItem({
            QuantityScaled: 30000,
            UnitPriceMinor: 9000,
            QuotedUnitPriceMinor: 10000,
            RemainingQuantityScaled: 50000,
          }),
        ],
      })
    );

    const unsold = document.querySelector('[data-variance-badge="unsold"]');
    expect(unsold?.textContent).toContain("2 remaining (Unsold)");
    const loss = document.querySelector('[data-variance-badge="priceLoss"]');
    expect(loss?.textContent).toContain("1.000/unit vs quoted (Price loss)");
  });

  it("changing Incoterms commits the selected value, not the stale one", async () => {
    reviewMock.mockResolvedValue({ Source: reviewSource([sourceLine()]), DocumentState: "none" });
    const transport = fakeTransport(null);
    await renderEditor(transport);

    button("Incoterms").click();
    await flush();
    const cif = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[role="option"]')
    ).find((el) => el.textContent === "CIF");
    if (cif === undefined) throw new Error("no CIF option");
    cif.click();
    await flush();
    await flush();

    expect(document.body.textContent).toContain("Incoterms");
    expect(
      document.querySelector('button[aria-label="Keep PO entry for Incoterms"]')
    ).toBeNull();
    if (shellActions === null) throw new Error("no shell actions reported");
    expect(shellActions.unresolvedCount).toBe(0);
  });
});

describe("line identity and match control (U1)", () => {
  it("shows the matched quotation reference and opens the quotation picker on demand", async () => {
    reviewMock.mockResolvedValue({ Source: reviewSource([sourceLine()]), DocumentState: "none" });
    const transport = fakeTransport(null);
    await renderEditor(transport);

    expect(document.querySelector('[aria-label="Description for line 1"]')).not.toBeNull();
    const match = document.querySelector<HTMLElement>('[data-line-match="matched"]');
    expect(match?.textContent).toContain("Quotation 1");
    expect(document.querySelector('button[aria-label="Quotation match for Line 1"]')).not.toBeNull();
    expect(document.querySelector('[role="listbox"]')).toBeNull();

    button("Quotation match for Line 1").click();
    await flush();
    expect(document.querySelector('[role="listbox"]')).not.toBeNull();
  });

  it("adding a line focuses the new description and removing focuses the next line", async () => {
    reviewMock.mockResolvedValue({ Source: reviewSource([sourceLine()]), DocumentState: "none" });
    const transport = fakeTransport(null);
    await renderEditor(transport);

    button("Add extra line").click();
    await flush();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Description for line 2");
    expect(document.body.textContent).toContain("Extra line 2 added.");
    expect(document.body.textContent).toContain("Extra line");

    openRowMenu("line 1");
    act(() => button("Delete line 1").click());
    await flush();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Description for line 1");
    expect(document.body.textContent).toContain("Line 1 removed.");
  });
});

describe("split lines in the PO editor (#573)", () => {
  it("splits a plain line into a parent and two sub-items", async () => {
    reviewMock.mockResolvedValue({
      Source: reviewSource([sourceLine()]),
      DocumentState: "none",
    });
    await renderEditor(fakeTransport(null));

    splitLine("line 1");
    await flush();

    expect(document.body.textContent).toContain("2 sub-items");
    expect(document.body.textContent).not.toContain("Sub-items: priced individually");
    expect(input("Description for line 1").value).toBe("Widget");
    expect(input("Description for sub-item 1 of line 1").value).toBe("Widget");
    expect(input("Description for sub-item 2 of line 1").value).toBe("");

    expect(
      document.querySelector('button[aria-label="Actions for sub-item 1 of line 1"]')
    ).not.toBeNull();
    expect(
      document.querySelector('button[aria-label="Actions for sub-item 2 of line 1"]')
    ).not.toBeNull();
    openRowMenu("sub-item 1 of line 1");
    expect(menuItemText("Add sub-sub-item")).toBeTruthy();
    expect(document.body.textContent).toContain("1 line · 2 sub-items");
  });
});

describe("PO workspace header and line controls (#580)", () => {
  function heroText(): string {
    return document.querySelector("section")?.textContent ?? "";
  }

  function detailsCard(): HTMLElement {
    const heading = Array.from(document.querySelectorAll("h2")).find(
      (node) => node.textContent === "Purchase order details"
    );
    if (heading === undefined) throw new Error("no Purchase order details card");
    const card = heading.parentElement?.parentElement;
    if (!card) throw new Error("no card around the details heading");
    return card as HTMLElement;
  }

  it("shows the customer PO number in the hero and the quotation in the source block", async () => {
    reviewMock.mockResolvedValue({
      Source: reviewSource([sourceLine()]),
      DocumentState: "none",
    });
    await renderEditor(fakeTransport(null), linkedOrder({ PONumber: "PO-580-HERO" }));

    expect(document.querySelector("h1")?.textContent).toBe("PO-580-HERO");
    expect(document.querySelector("h1")?.textContent).not.toContain("1502260052");
    expect(heroText()).toContain("Source quotation");
    expect(heroText()).toContain("1502260052");
    expect(heroText()).toContain("rev 01");
  });

  it("falls back to New purchase order when the customer PO number is empty", async () => {
    reviewMock.mockResolvedValue({
      Source: reviewSource([sourceLine()]),
      DocumentState: "none",
    });
    await renderEditor(fakeTransport(null), linkedOrder({ PONumber: "" }));

    expect(document.querySelector("h1")?.textContent).toBe("New purchase order");
    expect(heroText()).toContain("1502260052");
    expect(heroText()).toContain("rev 01");
  });

  it("owns every editable PO detail in the card under the hero and updates the hero live", async () => {
    reviewMock.mockResolvedValue({
      Source: reviewSource([sourceLine()]),
      DocumentState: "none",
    });
    await renderEditor(fakeTransport(null));

    const hero = document.querySelector("section");
    const linkCard = document.querySelector('[data-tutorial="po-link"]');
    const card = detailsCard();
    const rail = document.querySelector<HTMLElement>(
      'aside[aria-label="Source, totals and customer PO document"]'
    );
    expect(rail).not.toBeNull();
    expect(rail?.firstElementChild).toBe(linkCard);
    expect(document.querySelectorAll('[data-tutorial="po-link"]')).toHaveLength(1);
    expect(
      linkCard?.querySelector('section[aria-label="Comparison with the quotation"]')
    ).not.toBeNull();
    expect(hero?.closest("aside")).toBeNull();
    expect(card).not.toBeNull();

    for (const label of [
      "Customer PO number",
      "PO date",
      "Received date",
      "Requested delivery date",
      "Payment terms",
      "Incoterms",
    ]) {
      expect(card.querySelector(`[aria-label="${label}"]`)).not.toBeNull();
      expect(document.querySelectorAll(`[aria-label="${label}"]`)).toHaveLength(1);
    }

    expect(document.querySelector('[aria-label="Customer name"]')).toBeNull();
    expect(document.querySelector('[aria-label="Quote number"]')).toBeNull();
    expect(document.querySelector('[aria-label="Revision"]')).toBeNull();

    typeInto(input("Customer PO number"), "PO-580-LIVE");
    expect(document.querySelector("h1")?.textContent).toBe("PO-580-LIVE");

    typeInto(input("PO date"), "2026-11-01");
    typeInto(input("Requested delivery date"), "2026-12-15");
    expect(heroText()).toContain("1 Nov 2026");
    expect(heroText()).toContain("15 Dec 2026");

    button("Incoterms").click();
    await flush();
    const cif = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[role="option"]')
    ).find((el) => el.textContent === "CIF");
    if (cif === undefined) throw new Error("no CIF option");
    cif.click();
    await flush();
    expect(heroText()).toContain("CIF");
  });

  it("removes the last line, shows the empty state and saves a zero-line draft", async () => {
    reviewMock.mockResolvedValue({
      Source: reviewSource([sourceLine()]),
      DocumentState: "none",
    });
    await renderEditor(fakeTransport(null));

    openRowMenu("line 1");
    const remove = button("Delete line 1");
    expect(remove.disabled).toBe(false);
    act(() => remove.click());
    await flush();

    expect(document.body.textContent).toContain(
      "No lines yet. Add the customer's first line."
    );
    expect(lineInput("Description for line 1")).toBeNull();

    if (shellActions === null) throw new Error("no shell actions reported");
    await act(async () => {
      shellActions?.onSave();
    });
    await flush();
    await flush();
    const sent = updateMock.mock.calls[0]?.[0] as { Items?: unknown[] };
    expect(sent.Items).toEqual([]);

    act(() => root.unmount());
    root = createRoot(container);
    await renderEditor(fakeTransport(null), linkedOrder({ Items: [] }));
    expect(document.body.textContent).toContain(
      "No lines yet. Add the customer's first line."
    );
  });

  it("refuses a zero-line final save before any review opens", async () => {
    reviewMock.mockResolvedValue({
      Source: reviewSource([sourceLine()]),
      DocumentState: "none",
    });
    await renderEditor(fakeTransport(null), linkedOrder({ Items: [] }));

    reviewMock.mockClear();
    if (shellActions === null) throw new Error("no shell actions reported");
    await act(async () => {
      shellActions?.onFinalSave();
    });
    await flush();

    expect(reviewMock).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain(
      "Add at least one line before Final Save."
    );
  });

  it("removes the last split group with a labelled control for the whole line", async () => {
    reviewMock.mockResolvedValue({
      Source: reviewSource([sourceLine()]),
      DocumentState: "none",
    });
    await renderEditor(fakeTransport(null));

    splitLine("line 1");
    await flush();

    openRowMenu("line 1");
    const remove = button("Delete split line 1");
    expect(remove.disabled).toBe(false);

    act(() => remove.click());
    await flush();

    expect(lineInput("Description for line 1")).toBeNull();
    expect(lineInput("Description for sub-item 1 of line 1")).toBeNull();
    expect(document.body.textContent).toContain(
      "No lines yet. Add the customer's first line."
    );
  });

  it("removing the last sub-item returns the editor to the empty state", async () => {
    reviewMock.mockResolvedValue({
      Source: reviewSource([sourceLine()]),
      DocumentState: "none",
    });
    await renderEditor(fakeTransport(null));

    splitLine("line 1");
    await flush();

    openRowMenu("sub-item 1 of line 1");
    expect(button("Delete sub-item 1 of line 1")).toBeTruthy();
    act(() => button("Delete sub-item 1 of line 1").click());
    openRowMenu("sub-item 1 of line 1");
    expect(button("Delete sub-item 1 of line 1")).toBeTruthy();
    act(() => button("Delete sub-item 1 of line 1").click());
    await flush();
    expect(document.body.textContent).toContain(
      "No lines yet. Add the customer's first line."
    );
  });
});

describe("confirmation-number request (#581)", () => {
  it("starts off, saves with the draft and survives reopen", async () => {
    reviewMock.mockResolvedValue({
      Source: reviewSource([sourceLine()]),
      DocumentState: "none",
    });
    await renderEditor(fakeTransport(null));

    const label = "Generate a confirmation number when this purchase order is saved";
    const toggle = checkbox(label);
    expect(toggle.checked).toBe(false);
    expect(document.body.textContent).toContain("Issued at Final Save");
    expect(document.body.textContent).toContain("cannot be edited afterwards");

    act(() => toggle.click());
    await flush();
    expect(checkbox(label).checked).toBe(true);

    if (shellActions === null) throw new Error("no shell actions reported");
    await act(async () => {
      shellActions?.onSave();
    });
    await flush();
    await flush();

    const sent = updateMock.mock.calls[0]?.[0] as { ConfirmationRequested?: boolean };
    expect(sent.ConfirmationRequested).toBe(true);
    expect(checkbox(label).checked).toBe(true);

    act(() => root.unmount());
    root = createRoot(container);
    await renderEditor(fakeTransport(null), linkedOrder({ ConfirmationRequested: true }));
    expect(checkbox(label).checked).toBe(true);
  });
});

describe("line kind in the editor (#655)", () => {
  it("adds an extra line with editable values and saves it as extra", async () => {
    reviewMock.mockResolvedValue({
      Source: reviewSource([sourceLine()]),
      DocumentState: "none",
    });
    const transport = fakeTransport(null);
    await renderEditor(transport);

    button("Add extra line").click();
    await flush();

    const rows = Array.from(document.querySelectorAll("[data-item-key]"));
    expect(rows[1]?.textContent).toContain("Extra expense");
    expect(rows[1]?.textContent).not.toContain("Quotation 1");

    typeInto(input("Description for line 2"), "Freight surcharge");
    typeInto(input("Quantity for line 2"), "2");
    typeInto(input("Unit price for line 2"), "500000");
    const uom = document.querySelector<HTMLSelectElement>(
      'select[aria-label="Unit of measure for line 2"]'
    );
    if (uom === null) throw new Error("no UoM control on the extra line");
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value"
      )?.set;
      setter?.call(uom, "Box");
      uom.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush();

    if (shellActions === null) throw new Error("no shell actions reported");
    await act(async () => {
      shellActions?.onSave();
    });
    await flush();
    await flush();
    const sent = updateMock.mock.calls[0]?.[0] as {
      Items?: {
        LineKind?: string;
        Description?: string;
        QuantityScaled?: number;
        UoM?: string;
        UnitPriceMinor?: number;
        QuotationItemNo?: unknown;
        QuotationSubNo?: unknown;
      }[];
    };
    expect(sent.Items?.[1]).toMatchObject({
      LineKind: "extra",
      Description: "Freight surcharge",
      QuantityScaled: 20000,
      UoM: "Box",
      UnitPriceMinor: 500000,
      QuotationItemNo: null,
      QuotationSubNo: null,
    });

    expect(rows[1]?.textContent).toContain("Extra expense");
    expect(document.body.textContent).not.toMatch(/margin/i);
    expect(document.body.textContent).not.toMatch(/variance/i);
  });

  it("flips an extra to quotation when matched and back to extra when cleared", async () => {
    const second = sourceLine({
      QuotationItemNo: 2,
      LineLabel: "2",
      Description: "Freight",
      QuantityScaled: 10000,
      UnitPriceMinor: 500000,
    });
    reviewMock.mockResolvedValue({
      Source: reviewSource([sourceLine(), second]),
      DocumentState: "none",
    });
    updateMock.mockImplementation(async (input: unknown) => {
      const fields = input as {
        Items: {
          Description?: string;
          QuantityScaled?: number;
          UoM?: string;
          UnitPriceMinor?: number;
          DiscountEnabled?: boolean;
          DiscountPercent?: number;
          QuotationItemNo?: number | null;
          QuotationSubNo?: number | null;
          LineKind?: string;
        }[];
      };
      return {
        Order: linkedOrder({
          Version: 5,
          Items: fields.Items.map((item, index) => ({
            LineNumber: index + 1,
            Description: item.Description ?? "",
            QuantityScaled: item.QuantityScaled ?? 0,
            UoM: item.UoM ?? "",
            UnitPriceMinor: item.UnitPriceMinor ?? 0,
            DiscountEnabled: item.DiscountEnabled ?? false,
            DiscountPercent: item.DiscountPercent ?? 0,
            GrossMinor: 0,
            DiscountMinor: 0,
            NetMinor: 0,
            QuotationItemNo: item.QuotationItemNo ?? null,
            QuotationSubNo: item.QuotationSubNo ?? null,
            LineKind: item.LineKind,
          })),
        }),
      };
    });
    const transport = fakeTransport(null);
    await renderEditor(transport);

    button("Add extra line").click();
    await flush();
    expect(document.body.textContent).toContain("Extra expense");

    button("Quotation match for Line 2").click();
    await flush();
    const options = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[role="option"]')
    );
    const match = options.find((option) =>
      (option.textContent ?? "").includes("2 — Freight")
    );
    if (match === undefined) throw new Error("no quotation 2 option");
    act(() => match.click());
    await flush();
    await flush();

    if (shellActions === null) throw new Error("no shell actions reported");
    await act(async () => {
      shellActions?.onSave();
    });
    await flush();
    await flush();
    let sent = updateMock.mock.calls[0]?.[0] as {
      Items?: { LineKind?: string; QuotationItemNo?: unknown; QuotationSubNo?: unknown }[];
    };
    expect(sent.Items?.[1]).toMatchObject({
      LineKind: "quotation",
      QuotationItemNo: 2,
      QuotationSubNo: null,
    });

    button("Quotation match for Line 2").click();
    await flush();
    const clearOptions = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[role="option"]')
    );
    const extra = clearOptions.find((option) =>
      (option.textContent ?? "").includes("Extra line (no quotation match)")
    );
    if (extra === undefined) throw new Error("no Extra line option");
    act(() => extra.click());
    await flush();
    await flush();

    await act(async () => {
      shellActions?.onSave();
    });
    await flush();
    await flush();
    sent = updateMock.mock.calls[1]?.[0] as typeof sent;
    expect(sent.Items?.[1]).toMatchObject({
      LineKind: "extra",
      QuotationItemNo: null,
      QuotationSubNo: null,
    });
  });
});
