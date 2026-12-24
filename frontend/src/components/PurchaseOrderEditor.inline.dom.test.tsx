// @vitest-environment jsdom
import { StrictMode, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrencyInfo } from "../format";
import type { PurchaseOrderSourceLineDTO } from "../poFinalize";
import type { PurchaseOrderDTO, PurchaseOrderDTOItem } from "../purchaseOrder";
import {
  PurchaseOrderEditorPage,
  type POEditorShellActions,
  type PurchaseOrderEditorPageProps,
} from "./PurchaseOrderEditor";
import type { ReconciliationSession } from "../poReconciliation";
import type { ReconciliationTransport } from "../poReconciliationAdapter";
import { FEATURES_TUTORIAL_ADVANCE_EVENT } from "./FeaturesTutorial";
import {
  tutorialOrder,
  tutorialReview,
} from "../featuresTutorial/tutorialData";

// The inline quotation model: blue/green header fields, quotation ghosts built
// from the real item row, and a final save that never opens a difference
// review. Only the desktop bindings and the reconciliation transport are fake.

const { reviewMock, updateMock, finalizeMock, documentStateMock } = vi.hoisted(() => ({
  reviewMock: vi.fn(),
  updateMock: vi.fn(),
  finalizeMock: vi.fn(),
  documentStateMock: vi.fn(),
}));

vi.mock("@backend/backend/Quotation", () => ({
  CorrectPurchaseOrder: vi.fn(),
  CreatePurchaseOrderBlankDraft: vi.fn(),
  FinalizePurchaseOrder: (...args: unknown[]) => finalizeMock(...args),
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

function sourceLine(
  overrides: Partial<PurchaseOrderSourceLineDTO> = {}
): PurchaseOrderSourceLineDTO {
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
    UUID: "uuid-inline",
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

function reviewSource(lines: PurchaseOrderSourceLineDTO[], paymentTerms = "45 days") {
  return {
    QuotationID: 12,
    RevisionNumber: 1,
    QuoteNumber: "1502260052",
    CustomerID: 2,
    CustomerName: "PT. Buyer",
    Currency: "IDR",
    PaymentTerms: paymentTerms,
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
  const transport: ReconciliationTransport & {
    stored: ReconciliationSession | null;
    saves: ReconciliationSession[];
  } = {
    stored: initial,
    saves: [],
    load: vi.fn(async () => {
      if (transport.stored === null) throw new Error("no reconciliation recorded");
      return transport.stored;
    }),
    save: vi.fn(async (_poID: string, session: ReconciliationSession) => {
      transport.saves.push(session);
      transport.stored = {
        ...session,
        ID: 3,
        POVersion: session.POVersion + 1,
        UpdatedAt: "2026-10-28T00:00:02Z",
      };
      return transport.stored;
    }),
  };
  return transport;
}

let container: HTMLDivElement;
let root: Root;
let shellActions: POEditorShellActions | null;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  (Element.prototype as unknown as { scrollTo?: () => void }).scrollTo = () => undefined;
  reviewMock.mockReset();
  updateMock.mockReset();
  finalizeMock.mockReset();
  documentStateMock.mockReset();
  documentStateMock.mockResolvedValue({ Document: null, Versions: [] });
  updateMock.mockImplementation(async (input: unknown) => {
    const fields = input as Record<string, unknown>;
    const submitted = Array.isArray(fields.Items)
      ? (fields.Items as Record<string, unknown>[]).map((item, index) =>
          dtoItem({
            ID: 101 + index,
            LineNumber: index + 1,
            Description: String(item.Description ?? ""),
            QuantityScaled: Number(item.QuantityScaled ?? 0),
            UoM: String(item.UoM ?? ""),
            UnitPriceMinor: Number(item.UnitPriceMinor ?? 0),
            DiscountEnabled: Boolean(item.DiscountEnabled),
            DiscountPercent: Number(item.DiscountPercent ?? 0),
            QuotationItemNo:
              (item.QuotationItemNo as number | null | undefined) ?? null,
            QuotationSubNo:
              (item.QuotationSubNo as number | null | undefined) ?? null,
          })
        )
      : [dtoItem()];
    return {
      Order: linkedOrder({
        PaymentTerms: String(fields.PaymentTerms ?? "45 days"),
        ConfirmationRequested: Boolean(fields.ConfirmationRequested),
        Version: Number(fields.ExpectedVersion ?? 4),
        Items: submitted,
      }),
    };
  });
  finalizeMock.mockImplementation(async (input: unknown) => {
    const fields = input as Record<string, unknown>;
    return {
      Order: linkedOrder({
        State: "saved",
        PaymentTerms: String(fields.PaymentTerms ?? "45 days"),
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
  const found = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (found === null) throw new Error(`no input labelled ${label}`);
  return found;
}

function button(label: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no button labelled ${label}`);
  return found;
}

function textButton(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
    (entry) => entry.textContent?.trim() === label
  );
  if (found === undefined) throw new Error(`no button saying ${label}`);
  return found;
}

function review(overrides: Record<string, unknown> = {}) {
  return {
    Order: linkedOrder(),
    Source: reviewSource([sourceLine()]),
    DocumentState: "none",
    ...overrides,
  };
}

async function pageCount(selector: string): Promise<number> {
  return document.querySelectorAll(selector).length;
}

async function renderEditor(
  transport: ReconciliationTransport,
  order: PurchaseOrderDTO = linkedOrder(),
  extra: Partial<PurchaseOrderEditorPageProps> = {}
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
        {...extra}
      />
    );
  });
  await flush();
  await flush();
}

describe("inline quotation values", () => {
  it("shows a blue field, then turns green when the quotation value is used", async () => {
    reviewMock.mockResolvedValue(
      review({ Source: reviewSource([sourceLine()], "30 days") })
    );
    await renderEditor(fakeTransport(null));

    const terms = input("Payment terms");
    expect(terms.value).toBe("45 days");
    expect(terms.style.borderColor).toBe("rgb(59, 130, 246)");

    act(() => terms.focus());
    expect(document.body.textContent).toContain("Value from quotation");
    expect(document.body.textContent).toContain("30 days");
    // Real use offers the one next action, not the tutorial's second side.
    expect(
      document.querySelector('button[aria-label="Use my value"]')
    ).toBeNull();
    act(() => button("Use quotation value").click());
    await flush();

    expect(input("Payment terms").value).toBe("30 days");
    expect(input("Payment terms").style.borderColor).toBe("rgb(82, 152, 115)");
    expect(document.body.textContent).toContain("Using quotation value");
  });

  it("loads the inline source under StrictMode's double effect run", async () => {
    reviewMock.mockResolvedValue(
      review({
        Source: reviewSource([sourceLine({ UnitPriceMinor: 12000 })]),
      })
    );
    await act(async () => {
      root.render(
        <StrictMode>
          <PurchaseOrderEditorPage
            order={linkedOrder()}
            currency={IDR}
            uomOptions={UOMS}
            incotermOptions={INCOTERMS}
            onSaved={() => undefined}
            onCancel={() => undefined}
            actionsInShell
            onShellActions={(actions) => {
              shellActions = actions;
            }}
            reconciliationTransport={fakeTransport(null)}
            actorId={7}
            actorName="Rina"
          />
        </StrictMode>
      );
    });
    await flush();
    await flush();

    expect(document.body.textContent).toContain("Quotation line 1");
  });

  it("renders a quotation ghost under its matching line and accepts the whole item", async () => {
    reviewMock.mockResolvedValue(
      review({
        Source: reviewSource([
          sourceLine({ UnitPriceMinor: 12000, Description: "Widget" }),
        ]),
      })
    );
    await renderEditor(fakeTransport(null));

    expect(document.body.textContent).toContain("Quotation line 1");
    expect(document.body.textContent).toContain("Using this replaces them");

    button("Use quotation 1").click();
    await flush();

    expect(document.body.textContent).not.toContain("Quotation line 1");
    expect(input("Unit price for line 1").value).toBe("Rp12.000");
  });

  it("reopens the ghost after an accepted line is edited away from the source", async () => {
    reviewMock.mockResolvedValue(
      review({
        Source: reviewSource([sourceLine({ UnitPriceMinor: 12000 })]),
      })
    );
    await renderEditor(fakeTransport(null));
    expect(await pageCount("[data-quotation-ghost]")).toBe(1);

    act(() => button("Use quotation 1").click());
    await flush();
    expect(await pageCount("[data-quotation-ghost]")).toBe(0);
    expect(input("Unit price for line 1").value).toBe("Rp12.000");

    const quantity = input("Quantity for line 1");
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(quantity, "3");
      quantity.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      quantity.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    await flush();

    expect(await pageCount("[data-quotation-ghost]")).toBe(1);
  });

  it("returns an added quotation line to the ghost list when it is removed", async () => {
    reviewMock.mockResolvedValue(review());
    await renderEditor(fakeTransport(null), linkedOrder({ Items: [] }));
    expect(await pageCount("[data-quotation-ghost]")).toBe(1);

    act(() => textButton("Use all").click());
    await flush();
    expect(await pageCount("[data-quotation-ghost]")).toBe(0);
    expect(input("Description for line 1").value).toBe("Widget");

    act(() => button("Remove line 1").click());
    await flush();
    expect(await pageCount("[data-quotation-ghost]")).toBe(1);
    expect(document.body.textContent).toContain("Quotation line 1");
  });

  it("renders a split quotation item through the real item row", async () => {
    reviewMock.mockResolvedValue(
      review({
        Source: reviewSource([
          sourceLine({
            QuotationItemNo: 2,
            QuotationSubNo: 1,
            LineLabel: "2.1",
            ParentDescription: "Mounting package",
            Description: "Wall panels",
            DescriptionLines: ["Cable tray"],
            UnitPriceMinor: 100,
          }),
          sourceLine({
            QuotationItemNo: 2,
            QuotationSubNo: 2,
            LineLabel: "2.2",
            ParentDescription: "Mounting package",
            Description: "Ceiling grid",
            DescriptionLines: ["Two technicians"],
            UnitPriceMinor: 200,
          }),
        ]),
      })
    );
    await renderEditor(fakeTransport(null), linkedOrder({ Items: [] }));

    expect(document.body.textContent).toContain("Quotation item 2");
    expect(document.body.textContent).toContain("Mounting package");
    expect(document.body.textContent).toContain("Cable tray");
    expect(document.body.textContent).toContain("2 sub-items");

    act(() => button("Use quotation 2").click());
    await flush();

    expect(document.body.textContent).toContain("2 sub-items");
    expect(input("Description for sub-item 1 of line 1").value).toBe("Wall panels");
    expect(input("Description for sub-item 2 of line 1").value).toBe("Ceiling grid");
  });

  it("lists every quotation item for an empty order and adds them all", async () => {
    reviewMock.mockResolvedValue(
      review({
        Source: reviewSource([
          sourceLine({ QuotationItemNo: 1, LineLabel: "1", Description: "Widget" }),
          sourceLine({
            QuotationItemNo: 2,
            LineLabel: "2",
            Description: "Cable",
            UnitPriceMinor: 5000,
          }),
        ]),
      })
    );
    await renderEditor(fakeTransport(null), linkedOrder({ Items: [] }));

    expect(document.body.textContent).toContain("Quotation items · 2");
    expect(document.body.textContent).toContain("Not on this order yet");

    textButton("Use all").click();
    await flush();

    expect(document.body.textContent).toContain("2 lines");
    expect(document.body.textContent).not.toContain("Not on this order yet");
  });

  it("records an ignored ghost as an omission instead of blocking the shell", async () => {
    reviewMock.mockResolvedValue(
      review({
        Source: reviewSource([
          sourceLine(),
          sourceLine({
            QuotationItemNo: 2,
            LineLabel: "2",
            Description: "Cable",
            UnitPriceMinor: 5000,
          }),
        ]),
      })
    );
    await renderEditor(fakeTransport(null));

    if (shellActions === null) throw new Error("no shell actions reported");
    // D4: a missing quotation line is advisory evidence; it never blocks.
    expect(shellActions.unresolvedCount).toBe(0);
    expect(document.body.textContent).toContain("Quotation line 2");
    expect(document.body.textContent).toContain(
      "Differences from the quotation (for reports — nothing to resolve)"
    );

    button("Ignore quotation 2").click();
    await flush();

    // Ignoring still removes the ghost choice; the advisory comparison keeps
    // listing the omitted quotation line for reports without blocking.
    expect(
      document.querySelector('button[aria-label="Use quotation 2"]')
    ).toBeNull();
    if (shellActions === null) throw new Error("no shell actions after ignore");
    expect(shellActions.unresolvedCount).toBe(0);
  });
});

describe("tutorial quotation bar (issue #604)", () => {
  function tutorialEditor(reveal: string) {
    return renderEditor(fakeTransport(null), tutorialOrder(IDR), {
      tutorial: true,
      tutorialReview: tutorialReview(IDR),
      tutorialReveal: reveal,
    });
  }

  it("forces the bar open without focusing the field or faking its focus ring", async () => {
    await tutorialEditor("quote-bar");

    // The practice order keeps 45 days; the quotation offers 30 days, so the
    // explanation can show both sides with nothing clicked.
    expect(input("Payment terms").value).toBe("45 days");
    expect(document.body.textContent).toContain("Value from quotation");
    expect(document.body.textContent).toContain("30 days");
    // Both sides of the choice are offered while the tour holds the bar open.
    expect(
      document.querySelector('button[aria-label="Use quotation value"]')
    ).not.toBeNull();
    expect(
      document.querySelector('button[aria-label="Use my value"]')
    ).not.toBeNull();
    // The reveal is not a focus: the input stays unfocused, so the field never
    // shows the focus ring it would show if staff had pressed it.
    expect(document.activeElement).not.toBe(input("Payment terms"));
    // The practice review is in memory: no server read backs this screen.
    expect(reviewMock).not.toHaveBeenCalled();
  });

  it("closes the bar when the tutorial leaves the forced-open step", async () => {
    await tutorialEditor("quote-bar");
    expect(document.body.textContent).toContain("Value from quotation");

    await renderEditor(fakeTransport(null), tutorialOrder(IDR), {
      tutorial: true,
      tutorialReview: tutorialReview(IDR),
      tutorialReveal: null,
    });
    expect(document.body.textContent).not.toContain("Value from quotation");
  });

  it("does not resolve a tutorial choice while the bar is only being explained", async () => {
    const keys: string[] = [];
    const onAdvance = (event: Event) => {
      keys.push((event as CustomEvent<{ key: string }>).detail.key);
    };
    window.addEventListener(FEATURES_TUTORIAL_ADVANCE_EVENT, onAdvance);
    try {
      await tutorialEditor("quote-bar");
      act(() => button("Use quotation value").click());
      await flush();

      // The action still does its real job; it just is not a tutorial answer.
      expect(input("Payment terms").value).toBe("30 days");
      expect(keys).toEqual([]);
    } finally {
      window.removeEventListener(FEATURES_TUTORIAL_ADVANCE_EVENT, onAdvance);
    }
  });

  it("turns the field green when the tutorial choice uses the quotation value", async () => {
    const keys: string[] = [];
    const onAdvance = (event: Event) => {
      keys.push((event as CustomEvent<{ key: string }>).detail.key);
    };
    window.addEventListener(FEATURES_TUTORIAL_ADVANCE_EVENT, onAdvance);
    try {
      await tutorialEditor("quote-bar-choice");
      expect(document.body.textContent).toContain("Value from quotation");
      expect(
        document.querySelector('[data-tutorial="po-quote-bar"]')
      ).not.toBeNull();
      expect(
        document.querySelector('[data-tutorial="po-quote-bar-actions"]')
      ).not.toBeNull();

      act(() => button("Use quotation value").click());
      await flush();

      expect(input("Payment terms").value).toBe("30 days");
      expect(input("Payment terms").style.borderColor).toBe("rgb(82, 152, 115)");
      expect(document.body.textContent).toContain("Using quotation value");
      expect(keys).toEqual(["po-tutorial-quote-resolved"]);
      expect(reviewMock).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(FEATURES_TUTORIAL_ADVANCE_EVENT, onAdvance);
    }
  });

  it("leaves the field white when the tutorial choice keeps the entered value", async () => {
    const keys: string[] = [];
    const onAdvance = (event: Event) => {
      keys.push((event as CustomEvent<{ key: string }>).detail.key);
    };
    window.addEventListener(FEATURES_TUTORIAL_ADVANCE_EVENT, onAdvance);
    try {
      await tutorialEditor("quote-bar-choice");
      // Both sides of the choice are offered while the guide holds the bar
      // open, so keeping the entered value needs no quotation round-trip.
      expect(
        document.querySelector('button[aria-label="Use quotation value"]')
      ).not.toBeNull();
      expect(
        document.querySelector('button[aria-label="Use my value"]')
      ).not.toBeNull();

      act(() => button("Use my value").click());
      await flush();

      expect(input("Payment terms").value).toBe("45 days");
      expect(input("Payment terms").style.borderColor).toBe("");
      expect(document.body.textContent).toContain("Using your value");
      expect(keys).toEqual(["po-tutorial-quote-resolved"]);
    } finally {
      window.removeEventListener(FEATURES_TUTORIAL_ADVANCE_EVENT, onAdvance);
    }
  });
});

describe("inline final save", () => {
  it("opens the confirmation directly and submits without any review step", async () => {
    reviewMock.mockResolvedValue(review());
    await renderEditor(fakeTransport(null));

    if (shellActions === null) throw new Error("no shell actions reported");
    act(() => shellActions?.onFinalSave());
    await flush();
    await flush();

    expect(document.body.textContent).toContain("Final save");
    expect(document.body.textContent).not.toContain("Difference review");
    expect(document.body.textContent).toContain(
      "I confirm this purchase order is saved without its customer PO PDF"
    );
  });

  it("blocks the confirmation when the customer PO number is empty", async () => {
    reviewMock.mockResolvedValue(review());
    const transport = fakeTransport(null);
    await renderEditor(transport, linkedOrder({ PONumber: "" }));

    if (shellActions === null) throw new Error("no shell actions reported");
    await act(async () => {
      shellActions?.onFinalSave();
    });
    await flush();
    await flush();

    expect(document.body.textContent).toContain(
      "A customer PO number is required before the PO can be saved."
    );
    expect(document.body.textContent).not.toContain(
      "One-way: a saved record is read-only"
    );
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Customer PO number"
    );
    expect(updateMock).not.toHaveBeenCalled();
  });

  it("persists the kept session, then finalizes with the session-bumped version", async () => {
    reviewMock.mockResolvedValue(review());
    const transport = fakeTransport(null);
    await renderEditor(transport);

    const quantity = input("Quantity for line 1");
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(quantity, "3");
      quantity.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      quantity.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    await flush();

    if (shellActions === null) throw new Error("no shell actions reported");
    await act(async () => {
      shellActions?.onFinalSave();
    });
    await flush();
    await flush();

    expect(document.body.textContent).toContain("Final save");
    expect(transport.saves).toHaveLength(1);
    const session = transport.saves[0];
    const kept = session.Items.find(
      (item) =>
        item.Status === "resolved" &&
        item.Resolution === "kept_po" &&
        item.Key.includes("quantity")
    );
    expect(kept).toBeDefined();

    const confirm = document.querySelector<HTMLInputElement>(
      'input[aria-label="Confirm saving without the customer PDF"]'
    );
    if (confirm === null) throw new Error("no PDF confirmation");
    act(() => confirm.click());
    await flush();
    act(() => textButton("Final save").click());
    await flush();
    await flush();

    expect(finalizeMock).toHaveBeenCalledTimes(1);
    const sent = finalizeMock.mock.calls[0]?.[0] as {
      ExpectedVersion?: number;
      Decisions?: { Key: string; Choice: string }[];
      Items?: { ID?: number }[];
    };
    expect(sent.ExpectedVersion).toBe(5);
    expect(sent.Decisions).toEqual([
      { Key: "line:1:quantity", Choice: "po" },
    ]);
    // The confirmation is built from the saved state, so the finalize payload
    // names the persisted row rather than a pre-save copy with no identity.
    expect(sent.Items?.[0]?.ID).toBe(101);
    // The saved record is read-only: the session is never written after it.
    expect(transport.saves).toHaveLength(1);
  });

  it("blocks a duplicate quotation match with a named line", async () => {
    reviewMock.mockResolvedValue(review());
    await renderEditor(
      fakeTransport(null),
      linkedOrder({
        Items: [dtoItem({ LineNumber: 1 }), dtoItem({ LineNumber: 2 })],
      })
    );

    if (shellActions === null) throw new Error("no shell actions reported");
    act(() => shellActions?.onFinalSave());
    await flush();

    expect(document.body.textContent).toContain("Duplicate match · Quotation 1");
  });
});
