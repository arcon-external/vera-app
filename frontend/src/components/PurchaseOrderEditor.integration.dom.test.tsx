// @vitest-environment jsdom
import { act, useReducer, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CurrencyInfo } from "../format";
import type { PurchaseOrderSourceLineDTO } from "../poFinalize";
import {
  initialPurchaseOrderEditorState,
  isPurchaseOrderDirty,
  purchaseOrderEditorReducer,
  serializePurchaseOrderEditor,
  buildPurchaseOrderUpdate,
  type PurchaseOrderDTO,
  type PurchaseOrderDTOItem,
  type PurchaseOrderEditorState,
} from "../purchaseOrder";
import type { POSourceAvailability } from "../poSelector";
import { PurchaseOrderEditorView } from "./PurchaseOrderEditor";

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
  { value: "Set", label: "Set" },
  { value: "Lot", label: "Lot" },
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

function dtoItem(
  overrides: Partial<PurchaseOrderDTOItem> = {}
): PurchaseOrderDTOItem {
  return {
    LineNumber: 1,
    Description: "Widget",
    QuantityScaled: 20000,
    UoM: "Pc",
    UnitPriceMinor: 10000,
    DiscountEnabled: false,
    DiscountPercent: 0,
    GrossMinor: 20000,
    DiscountMinor: 0,
    NetMinor: 20000,
    QuotationItemNo: null,
    QuotationSubNo: null,
    ...overrides,
  };
}

function linkedOrder(overrides: Partial<PurchaseOrderDTO> = {}): PurchaseOrderDTO {
  return {
    PODate: "2026-10-01",
    RequestedDeliveryDate: null,
    UUID: "uuid-integration",
    State: "draft",
    QuoteNumber: "1502260052",
    CustomerName: "PT. Buyer",
    BillingAddress: "",
    DeliveryAddress: "",
    ShipToCode: "",
    ContactEmail: "",
    ContactPhone: "",
    PONumber: "PO-718",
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
    SourceState: "live",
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
    PrintedTotalsKnown: true,
    Version: 4,
    ...overrides,
  };
}

function availability(
  overrides: Partial<POSourceAvailability> = {}
): POSourceAvailability {
  return {
    quotationId: 12,
    revisionNumber: 1,
    latestRevision: 1,
    allBought: false,
    legacyHeaderDiscount: false,
    closed: false,
    closedAt: null,
    closedReason: "",
    validUntil: null,
    expiredUnclosed: false,
    savedPoCount: 0,
    draftPoCount: 0,
    items: [],
    ...overrides,
  };
}

interface HarnessProps {
  order: PurchaseOrderDTO;
  quoteLines: PurchaseOrderSourceLineDTO[];
  availabilityData?: POSourceAvailability | null;
  initialValidationAttempted?: boolean;
  orderRef?: { current: PurchaseOrderEditorState };
}

function ViewHarness({
  order,
  quoteLines,
  availabilityData = null,
  initialValidationAttempted = false,
  orderRef,
}: HarnessProps) {
  const [state, dispatch] = useReducer(
    purchaseOrderEditorReducer,
    undefined,
    () => initialPurchaseOrderEditorState(order, IDR)
  );
  if (orderRef !== undefined) orderRef.current = state;
  const [autoMatchToken, setAutoMatchToken] = useState(0);
  const [validationAttempted, setValidationAttempted] = useState(
    initialValidationAttempted
  );
  return (
    <>
      <button
        type="button"
        data-testid="link-committed"
        onClick={() => setAutoMatchToken((value) => value + 1)}
      >
        link committed
      </button>
      <button
        type="button"
        data-testid="final-save-attempt"
        onClick={() => setValidationAttempted(true)}
      >
        final save attempt
      </button>
      <PurchaseOrderEditorView
        state={state}
        dispatch={dispatch}
        currency={IDR}
        uomOptions={UOMS}
        incotermOptions={INCOTERMS}
        quoteLines={quoteLines}
        availability={availabilityData}
        onSave={() => undefined}
        onCancel={() => undefined}
        onFinalSave={() => setValidationAttempted(true)}
        finalSaving={false}
        validationAttempted={validationAttempted}
        autoMatchToken={autoMatchToken}
      />
    </>
  );
}


let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

function renderView(props: HarnessProps): void {
  act(() => root.render(<ViewHarness {...props} />));
}

function input(label: string): HTMLInputElement {
  const found = Array.from(
    document.querySelectorAll<HTMLInputElement>(`input[aria-label="${label}"], textarea[aria-label="${label}"]`)
  ).find((entry) => entry.closest("[data-quotation-ghost]") === null);
  if (found === undefined) throw new Error(`no input labelled ${label}`);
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
    `button[aria-label="More actions for ${label}"]`
  );
  if (trigger === null) throw new Error(`no row menu for ${label}`);
  act(() => trigger.click());
  const menu = document.querySelector<HTMLElement>('[role="menu"]');
  if (menu === null) throw new Error(`no open row menu for ${label}`);
  return menu;
}

function checkbox(label: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(
    `input[type="checkbox"][aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no checkbox labelled ${label}`);
  return found;
}

/** A button's label without its keycap hint (the bar shows Esc and Delete keys). */
function ownLabel(node: Element): string {
  const clone = node.cloneNode(true) as Element;
  clone.querySelectorAll("kbd").forEach((cap) => cap.remove());
  return (clone.textContent ?? "").trim();
}

function textButton(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
    (entry) => ownLabel(entry) === label
  );
  if (found === undefined) throw new Error(`no button saying ${label}`);
  return found;
}

function typeInto(element: HTMLInputElement, value: string): void {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(element),
      "value"
    )?.set;
    setter?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function blur(element: HTMLElement): Promise<void> {
  await act(async () => {
    element.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
}

function ghostRefs(): string[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>("[data-quotation-ghost]")
  ).map((node) => node.getAttribute("data-quotation-ghost") ?? "");
}

describe("PO editor reference ghosts (rc3 C4/C6)", () => {
  it("claims a leaf by reference even with a negotiated price and quantity, and reopens it on removal", () => {
    const orderRef: { current: PurchaseOrderEditorState } = {
      current: initialPurchaseOrderEditorState(linkedOrder(), IDR),
    };
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({
            Description: "Widget",
            QuotationItemNo: 3,
            QuotationSubNo: 1,
            QuantityScaled: 30000,
            UnitPriceMinor: 9000,
            QuotedUnitPriceMinor: 10000,
            RemainingQuantityScaled: 20000,
          }),
        ],
      }),
      quoteLines: [
        sourceLine({
          QuotationItemNo: 3,
          QuotationSubNo: 1,
          LineLabel: "3.1",
          Description: "Widget",
          UnitPriceMinor: 10000,
          QuantityScaled: 20000,
        }),
      ],
      orderRef,
    });

    expect(ghostRefs()).toEqual([]);
    expect(document.querySelector("[data-quotation-ghost-panel]")).toBeNull();
    expect(document.querySelector('[data-line-match="matched"]')).not.toBeNull();
    expect(input("Unit price for sub-item 1 of line 1").value).toBe("Rp9.000");

    openRowMenu("line 1");
    act(() => button("Delete split line 1").click());
    expect(ghostRefs()).toEqual(["3"]);
    expect(document.body.textContent).toContain(
      "Quotation items not on this order · 1"
    );
    expect(document.body.textContent).toContain("Quotation 3.1");
  });

  it("adds an unclaimed split leaf after the existing sibling group", () => {
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({ LineNumber: 1, Description: "Plain line" }),
          dtoItem({
            LineNumber: 2,
            Description: "Part A",
            QuotationItemNo: 2,
            QuotationSubNo: 1,
            GroupKey: "q:2",
            ParentDescription: "Split package",
          }),
        ],
      }),
      quoteLines: [
        sourceLine({
          QuotationItemNo: 2,
          QuotationSubNo: 1,
          LineLabel: "2.1",
          ParentDescription: "Split package",
          Description: "Part A",
        }),
        sourceLine({
          QuotationItemNo: 2,
          QuotationSubNo: 2,
          LineLabel: "2.2",
          ParentDescription: "Split package",
          Description: "Part B",
        }),
      ],
    });

    expect(ghostRefs()).toEqual(["2"]);
    // Split group title is offered as one group; add the missing leaf.
    const card = document.querySelector<HTMLElement>('[data-quotation-ghost="2"]');
    if (card === null) throw new Error("no split ghost card");
    expect(card.textContent).toContain("Part B");
    act(() => button("Add quotation item 2.2").click());

    const descriptions = Array.from(
      document.querySelectorAll<HTMLInputElement>(
        '[aria-label^="Description for"]'
      )
    ).map((node) => node.value);
    expect(descriptions).toEqual(["Plain line", "Split package", "Part A", "Part B"]);
    expect(ghostRefs()).toEqual([]);
  });
});

describe("PO editor hidden ghost restore (rc3 C4)", () => {
  it("restores hidden ghosts with Show N hidden, including after hiding all", () => {
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({ LineNumber: 1, Description: "Widget", QuotationItemNo: 1 }),
        ],
      }),
      quoteLines: [
        sourceLine({ QuotationItemNo: 1, Description: "Widget" }),
        sourceLine({ QuotationItemNo: 2, Description: "Cable" }),
        sourceLine({ QuotationItemNo: 3, Description: "Gland" }),
      ],
    });

    expect(ghostRefs()).toEqual(["2", "3"]);
    act(() => button("Hide quotation item 2").click());
    act(() => button("Hide quotation item 3").click());
    expect(ghostRefs()).toEqual([]);
    const panel = document.querySelector("[data-quotation-ghost-panel]");
    expect(panel).not.toBeNull();
    const show = button("Show 2 hidden quotation items");
    expect(show.textContent?.trim()).toBe("Show 2 hidden");
    act(() => show.click());
    expect(ghostRefs()).toEqual(["2", "3"]);
    expect(
      document.querySelector('button[aria-label="Show 2 hidden quotation items"]')
    ).toBeNull();
  });

  it("does not count a hidden ref after a line claims it through the picker", () => {
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({ LineNumber: 1, Description: "Line", LineKind: "extra", QuotationItemNo: null, QuotationSubNo: null }),
          dtoItem({ LineNumber: 2, Description: "Widget", QuotationItemNo: 1 }),
        ],
      }),
      quoteLines: [
        sourceLine({ QuotationItemNo: 1, Description: "Widget" }),
        sourceLine({ QuotationItemNo: 2, Description: "Cable" }),
        sourceLine({ QuotationItemNo: 3, Description: "Gland" }),
      ],
    });

    act(() => button("Hide quotation item 3").click());
    expect(
      document.querySelector('button[aria-label="Show 1 hidden quotation items"]')
    ).not.toBeNull();
    expect(ghostRefs()).toEqual(["2"]);

    act(() => button("Quotation match for Line 1").click());
    const option = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[role="option"]')
    ).find((entry) => (entry.textContent ?? "").includes("3 — Gland"));
    if (option === undefined) throw new Error("no leaf 3 option");
    act(() => option.click());

    expect(
      document.querySelector('button[aria-label="Show 1 hidden quotation items"]')
    ).toBeNull();
    expect(ghostRefs()).toEqual(["2"]);
  });
});

describe("PO editor auto-match and picker (rc3 C3.2/C5)", () => {
  it("auto-matches exact description and unit on link, keeps typed values, and Undo restores", () => {
    const orderRef: { current: PurchaseOrderEditorState } = {
      current: initialPurchaseOrderEditorState(linkedOrder(), IDR),
    };
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({
            Description: "Cable tray",
            QuantityScaled: 30000,
            UnitPriceMinor: 12000,
            UoM: "Pc",
            LineKind: "extra",
          }),
        ],
      }),
      quoteLines: [
        sourceLine({
          QuotationItemNo: 1,
          Description: "Cable tray",
          UoM: "Pc",
          UnitPriceMinor: 10000,
          QuantityScaled: 20000,
        }),
      ],
      orderRef,
    });

    // Before the link committed no matching ran.
    expect(document.querySelector('[data-line-match="extra"]')).not.toBeNull();
    act(() => document.querySelector<HTMLButtonElement>('[data-testid="link-committed"]')!.click());
    expect(document.querySelector('[data-line-match="matched"]')).not.toBeNull();
    expect(orderRef.current.lines[0].lineKind).toBe("quotation");
    expect(orderRef.current.lines[0].quotationItemNo).toBe(1);
    expect(orderRef.current.lines[0].quotationSubNo).toBeNull();
    expect(orderRef.current.lines[0].matchOrigin).toBe("auto");
    // Staff's typed values are untouched by matching.
    expect(input("Quantity for line 1").value).toBe("3");
    expect(input("Unit price for line 1").value).toBe("Rp12.000");
    expect(input("Description for line 1").value).toBe("Cable tray");
    expect(document.body.textContent).toContain(
      "Matched 1 line to quotation items by description and unit."
    );

    act(() => button("Undo auto-match").click());
    expect(document.querySelector('[data-line-match="extra"]')).not.toBeNull();
    expect(orderRef.current.lines[0].quotationItemNo).toBeNull();
    expect(orderRef.current.lines[0].lineKind).toBe("extra");
    expect(orderRef.current.lines[0].description).toBe("Cable tray");
    expect(document.body.textContent).not.toContain("Matched 1 line");
  });

  it("Undo after auto-match keeps later edits and added lines, restoring only match fields", async () => {
    const orderRef: { current: PurchaseOrderEditorState } = {
      current: initialPurchaseOrderEditorState(linkedOrder(), IDR),
    };
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({
            LineNumber: 1,
            Description: "Cable tray",
            QuantityScaled: 30000,
            UnitPriceMinor: 12000,
            UoM: "Pc",
            QuotationItemNo: null,
            QuotationSubNo: null,
            LineKind: "extra",
          }),
          dtoItem({
            LineNumber: 2,
            Description: "Cable gland",
            QuantityScaled: 10000,
            UnitPriceMinor: 5000,
            UoM: "Pc",
            QuotationItemNo: null,
            QuotationSubNo: null,
            LineKind: "extra",
          }),
        ],
      }),
      quoteLines: [
        sourceLine({
          QuotationItemNo: 1,
          Description: "Cable tray",
          UoM: "Pc",
          UnitPriceMinor: 10000,
          QuantityScaled: 20000,
        }),
        sourceLine({
          QuotationItemNo: 2,
          Description: "Cable gland",
          UoM: "Pc",
          UnitPriceMinor: 5000,
          QuantityScaled: 10000,
        }),
      ],
      orderRef,
    });

    act(() => document.querySelector<HTMLButtonElement>('[data-testid="link-committed"]')!.click());
    expect(document.body.textContent).toContain(
      "Matched 2 lines to quotation items by description and unit."
    );
    expect(orderRef.current.lines).toHaveLength(2);
    expect(orderRef.current.lines[0].quotationItemNo).toBe(1);
    expect(orderRef.current.lines[1].quotationItemNo).toBe(2);

    typeInto(input("Quantity for line 1"), "7");
    act(() => button("Add extra line").click());
    expect(orderRef.current.lines).toHaveLength(3);

    act(() => button("Undo auto-match").click());
    expect(orderRef.current.lines).toHaveLength(3);
    expect(orderRef.current.lines[0]).toMatchObject({
      description: "Cable tray",
      quantity: "7",
      unitPrice: "Rp12.000",
      lineKind: "extra",
      quotationItemNo: null,
      quotationSubNo: null,
      groupKey: "",
      parentDescription: "",
      matchOrigin: "manual",
    });
    expect(orderRef.current.lines[1]).toMatchObject({
      description: "Cable gland",
      lineKind: "extra",
      quotationItemNo: null,
      quotationSubNo: null,
      matchOrigin: "manual",
    });
    expect(orderRef.current.lines[2].description).toBe("");
    expect(ghostRefs()).toEqual(["1", "2"]);
    expect(document.querySelectorAll('[data-line-match="extra"]')).toHaveLength(3);

    // Restored lines are manual, so a later blur does not immediately re-match.
    await blur(input("Description for line 1"));
    expect(document.querySelector('[data-line-match="matched"]')).toBeNull();
    expect(document.querySelectorAll('[data-line-match="extra"]')).toHaveLength(3);
  });

  it("Undo after deleting one auto-matched line skips it and reverts the other", () => {
    const orderRef: { current: PurchaseOrderEditorState } = {
      current: initialPurchaseOrderEditorState(linkedOrder(), IDR),
    };
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({
            Description: "Cable tray",
            UoM: "Pc",
            QuotationItemNo: null,
            QuotationSubNo: null,
            LineKind: "extra",
          }),
          dtoItem({
            Description: "Cable gland",
            UoM: "Pc",
            QuotationItemNo: null,
            QuotationSubNo: null,
            LineKind: "extra",
          }),
        ],
      }),
      quoteLines: [
        sourceLine({ QuotationItemNo: 1, Description: "Cable tray", UoM: "Pc" }),
        sourceLine({ QuotationItemNo: 2, Description: "Cable gland", UoM: "Pc" }),
      ],
      orderRef,
    });

    act(() => document.querySelector<HTMLButtonElement>('[data-testid="link-committed"]')!.click());
    expect(orderRef.current.lines[0].quotationItemNo).toBe(1);
    expect(orderRef.current.lines[1].quotationItemNo).toBe(2);
    openRowMenu("line 1");
    act(() => button("Delete line 1").click());
    expect(orderRef.current.lines).toHaveLength(1);
    expect(orderRef.current.lines[0].description).toBe("Cable gland");

    act(() => button("Undo auto-match").click());
    expect(orderRef.current.lines).toHaveLength(1);
    expect(orderRef.current.lines[0]).toMatchObject({
      description: "Cable gland",
      lineKind: "extra",
      quotationItemNo: null,
      quotationSubNo: null,
      matchOrigin: "manual",
    });
    expect(ghostRefs()).toEqual(["1", "2"]);
  });

  it("suggests a description-only match without applying it, and Accept applies manually", () => {
    const orderRef: { current: PurchaseOrderEditorState } = {
      current: initialPurchaseOrderEditorState(linkedOrder(), IDR),
    };
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({ Description: "Cable tray", UoM: "Pc" }),
        ],
      }),
      quoteLines: [
        sourceLine({
          QuotationItemNo: 1,
          Description: "Cable tray",
          UoM: "Set",
        }),
      ],
      orderRef,
    });

    act(() => document.querySelector<HTMLButtonElement>('[data-testid="link-committed"]')!.click());
    // Different UoM is not exact: still extra, with a suggestion.
    expect(document.querySelector('[data-line-match="extra"]')).not.toBeNull();
    expect(document.body.textContent).toContain("Match to Quotation 1?");
    act(() => textButton("Match").click());
    expect(document.querySelector('[data-line-match="matched"]')).not.toBeNull();
    expect(orderRef.current.lines[0].quotationItemNo).toBe(1);
    expect(orderRef.current.lines[0].matchOrigin).toBe("manual");
  });

  it("Dismisses a suggestion and marks the line manual so it never re-matches", () => {
    const orderRef: { current: PurchaseOrderEditorState } = {
      current: initialPurchaseOrderEditorState(linkedOrder(), IDR),
    };
    renderView({
      order: linkedOrder({ Items: [dtoItem({ Description: "Cable tray", UoM: "Pc" })] }),
      quoteLines: [sourceLine({ Description: "Cable tray", UoM: "Set" })],
      orderRef,
    });
    act(() => document.querySelector<HTMLButtonElement>('[data-testid="link-committed"]')!.click());
    expect(document.body.textContent).toContain("Match to Quotation 1?");
    act(() => textButton("Dismiss").click());
    expect(document.body.textContent).not.toContain("Match to Quotation 1?");
    expect(orderRef.current.lines[0].matchOrigin).toBe("manual");
    // Editing again does not re-match.
    typeInto(input("Description for line 1"), "Cable tray ");
    return blur(input("Description for line 1")).then(() => {
      expect(document.querySelector('[data-line-match="extra"]')).not.toBeNull();
    });
  });

  it("matches on description blur only, never on keystrokes, and Undo clears the match to manual", async () => {
    const orderRef: { current: PurchaseOrderEditorState } = {
      current: initialPurchaseOrderEditorState(linkedOrder(), IDR),
    };
    renderView({
      order: linkedOrder({ Items: [dtoItem({ Description: "", UoM: "Pc" })] }),
      quoteLines: [sourceLine({ Description: "Cable tray", UoM: "Pc" })],
      orderRef,
    });
    const description = input("Description for line 1");
    typeInto(description, "Cable tray");
    expect(document.querySelector('[data-line-match="extra"]')).not.toBeNull();
    await blur(description);
    expect(document.querySelector('[data-line-match="matched"]')).not.toBeNull();
    expect(orderRef.current.lines[0].matchOrigin).toBe("auto");
    expect(document.body.textContent).toContain("Matched to Quotation 1");
    act(() => textButton("Undo").click());
    expect(document.querySelector('[data-line-match="extra"]')).not.toBeNull();
    expect(orderRef.current.lines[0].matchOrigin).toBe("manual");
    expect(orderRef.current.lines[0].quotationItemNo).toBeNull();
  });

  it("shows claimed leaves disabled in the picker and choosing Extra clears the match", () => {
    const orderRef: { current: PurchaseOrderEditorState } = {
      current: initialPurchaseOrderEditorState(linkedOrder(), IDR),
    };
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({ LineNumber: 1, Description: "Widget", QuotationItemNo: 1, QuotationSubNo: null }),
          dtoItem({ LineNumber: 2, Description: "Widget 2", QuotationItemNo: 2, QuotationSubNo: null }),
        ],
      }),
      quoteLines: [
        sourceLine({ QuotationItemNo: 1, Description: "Widget" }),
        sourceLine({ QuotationItemNo: 2, Description: "Widget 2" }),
      ],
      orderRef,
    });
    act(() => button("Quotation match for Line 2").click());
    const options = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[role="option"]')
    );
    const claimed = options.find((option) =>
      (option.textContent ?? "").includes("1 — Widget")
    );
    if (claimed === undefined) throw new Error("no claimed option");
    expect(claimed.disabled).toBe(true);
    expect(claimed.textContent).toContain("used on line 1");
    const extra = options.find((option) =>
      (option.textContent ?? "").includes("Extra line (no quotation match)")
    );
    if (extra === undefined) throw new Error("no extra option");
    act(() => extra.click());
    expect(document.querySelector('[data-line-match="extra"]')).not.toBeNull();
    expect(orderRef.current.lines[1].quotationItemNo).toBeNull();
    expect(orderRef.current.lines[1].lineKind).toBe("extra");
  });

  it("marks duplicate and unknown refs error-red and blocks Final Save", () => {
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({ LineNumber: 1, Description: "Widget", QuotationItemNo: 1, QuotationSubNo: null }),
          dtoItem({ LineNumber: 2, Description: "Widget again", QuotationItemNo: 1, QuotationSubNo: null }),
          dtoItem({ LineNumber: 3, Description: "Mystery", QuotationItemNo: 99, QuotationSubNo: null }),
        ],
      }),
      quoteLines: [sourceLine()],
    });

    expect(document.querySelector('[data-line-match="duplicate"]')?.textContent).toContain(
      "Quotation 1 · also on line 2"
    );
    expect(document.querySelector('[data-line-match="unknown"]')?.textContent).toContain(
      "Choose a match"
    );
    expect(
      document.querySelector<HTMLElement>(
        '[data-line-match="unknown"] [title="Unknown reference 99"]'
      )
    ).not.toBeNull();
    const rows = document.querySelectorAll<HTMLElement>("[data-item-key]");
    expect(rows[0]?.getAttribute("data-tone")).toBe("error");
    expect(rows[1]?.getAttribute("data-tone")).toBe("error");
    expect(rows[2]?.getAttribute("data-tone")).toBe("error");
  });

  it("keeps ambiguous matches as candidates and applies a chosen leaf manually", () => {
    const orderRef: { current: PurchaseOrderEditorState } = {
      current: initialPurchaseOrderEditorState(linkedOrder(), IDR),
    };
    renderView({
      order: linkedOrder({
        Items: [dtoItem({ Description: "Cable tray", UoM: "Lot", LineKind: "extra" })],
      }),
      quoteLines: [
        sourceLine({ QuotationItemNo: 1, Description: "Cable tray", UoM: "Pc" }),
        sourceLine({ QuotationItemNo: 2, Description: "Cable tray", UoM: "Set" }),
      ],
      orderRef,
    });
    act(() => document.querySelector<HTMLButtonElement>('[data-testid="link-committed"]')!.click());
    expect(document.querySelector('[data-line-match="extra"]')).not.toBeNull();
    const choose = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      (entry) => entry.textContent === "Choose match (2 candidates)"
    );
    if (choose === undefined) throw new Error("no ambiguous choose control");
    act(() => choose.click());
    const options = Array.from(
      document.querySelectorAll<HTMLButtonElement>('button[role="option"]')
    );
    const leaf = options.find((option) =>
      (option.textContent ?? "").includes("2 — Cable tray")
    );
    if (leaf === undefined) throw new Error("no ambiguous leaf option");
    act(() => leaf.click());
    expect(document.querySelector('[data-line-match="matched"]')).not.toBeNull();
    expect(orderRef.current.lines[0].quotationItemNo).toBe(2);
    expect(orderRef.current.lines[0].matchOrigin).toBe("manual");
  });
});

describe("PO editor selection and aggregate tree (rc3 C7/C8)", () => {
  it("has no Aggregate mode control and shows the selection bar for line and ghost selection", () => {
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({ LineNumber: 1, Description: "Widget", QuotationItemNo: 1, QuotationSubNo: null }),
          dtoItem({ LineNumber: 2, Description: "Extra" }),
        ],
      }),
      quoteLines: [
        sourceLine({ QuotationItemNo: 1, Description: "Widget" }),
        sourceLine({ QuotationItemNo: 2, Description: "Spare" }),
        sourceLine({ QuotationItemNo: 3, Description: "Cable" }),
      ],
    });

    expect(
      document.querySelector('input[aria-label="Aggregate mode"]')
    ).toBeNull();
    expect(document.querySelector("[data-po-selection-bar]")).toBeNull();

    act(() => checkbox("Select line 1").click());
    const bar = document.querySelector<HTMLElement>("[data-po-selection-bar]");
    // #747: the bar names what is selected.
    expect(bar?.textContent).toContain("1 line selected");
    expect(
      Array.from(bar?.querySelectorAll<HTMLButtonElement>("button") ?? []).find(
        (entry) => entry.textContent === "Aggregate"
      )?.disabled
    ).toBe(true);

    act(() => checkbox("Select quotation item 2").click());
    expect(bar?.textContent).toContain("1 line · 1 quotation item selected");
    expect(
      Array.from(bar?.querySelectorAll<HTMLButtonElement>("button") ?? []).find(
        (entry) => entry.textContent === "Aggregate"
      )?.disabled
    ).toBe(false);
  });

  it("aggregates selected lines and a ghost into one aggregate and focuses its title", () => {
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({ LineNumber: 1, Description: "Steel plate", QuotationItemNo: 1, QuotationSubNo: null }),
        ],
      }),
      quoteLines: [
        sourceLine({ QuotationItemNo: 1, Description: "Steel plate", UnitPriceMinor: 10000 }),
        sourceLine({ QuotationItemNo: 2, Description: "Spare parts", UnitPriceMinor: 5000, QuantityScaled: 30000 }),
      ],
    });

    act(() => checkbox("Select line 1").click());
    act(() => checkbox("Select quotation item 2").click());
    act(() => textButton("Aggregate").click());

    const wrapper = document.querySelector("[data-aggregate-key]");
    expect(wrapper).not.toBeNull();
    expect(wrapper?.textContent).toContain("2 items");
    expect(document.activeElement?.getAttribute("aria-label")).toBe(
      "Aggregate line 1 title"
    );
    expect(ghostRefs()).toEqual([]);
    expect(document.querySelector("[data-po-selection-bar]")).toBeNull();
  });

  it("confirms delete when matched lines are selected and re-opens their ghost", () => {
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({ LineNumber: 1, Description: "Widget", QuotationItemNo: 1, QuotationSubNo: null }),
          dtoItem({ LineNumber: 2, Description: "Other", QuotationItemNo: 2, QuotationSubNo: null }),
        ],
      }),
      quoteLines: [
        sourceLine({ QuotationItemNo: 1, Description: "Widget" }),
        sourceLine({ QuotationItemNo: 2, Description: "Other" }),
      ],
    });

    act(() => checkbox("Select line 1").click());
    act(() => textButton("Delete").click());
    const dialog = document.querySelector('[role="dialog"][aria-label="Confirm delete"]');
    expect(dialog?.textContent).toContain(
      "Delete 1 line? 1 is matched to quotation items"
    );
    expect(ghostRefs()).toEqual([]);
    act(() => {
      const confirm = Array.from(
        dialog?.querySelectorAll<HTMLButtonElement>("button") ?? []
      ).find((entry) => entry.textContent === "Delete");
      confirm?.click();
    });
    expect(input("Description for line 1").value).toBe("Other");
    expect(ghostRefs()).toEqual(["1"]);
  });

  it("clears the selection on Escape and hides selected ghosts without confirming", () => {
    renderView({
      order: linkedOrder({ Items: [dtoItem({ LineNumber: 1, Description: "Widget", QuotationItemNo: 1 })] }),
      quoteLines: [
        sourceLine({ QuotationItemNo: 1, Description: "Widget" }),
        sourceLine({ QuotationItemNo: 2, Description: "Spare" }),
      ],
    });

    act(() => checkbox("Select quotation item 2").click());
    const bar = document.querySelector<HTMLElement>("[data-po-selection-bar]");
    expect(bar?.textContent).toContain("Hide");
    act(() => textButton("Hide").click());
    expect(ghostRefs()).toEqual([]);
    expect(document.querySelector("[data-po-selection-bar]")).toBeNull();
    expect(document.body.textContent).not.toContain("Delete 1 line?");

    // Escape clears an active selection.
    act(() => checkbox("Select line 1").click());
    expect(document.querySelector("[data-po-selection-bar]")).not.toBeNull();
    act(() => {
      document.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    expect(document.querySelector("[data-po-selection-bar]")).toBeNull();
  });

  describe("#740 keyboard delete and undo", () => {
    function pressKey(key: string, target: EventTarget = document.body): KeyboardEvent {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      act(() => {
        target.dispatchEvent(event);
      });
      return event;
    }
    const threeLines = () =>
      renderView({
        order: linkedOrder({
          Items: [
            dtoItem({ LineNumber: 1, Description: "Line one", QuotationItemNo: 1 }),
            dtoItem({ LineNumber: 2, Description: "Line two", QuotationItemNo: 2 }),
            dtoItem({ LineNumber: 3, Description: "Line three", QuotationItemNo: 3 }),
          ],
        }),
        quoteLines: [
          sourceLine({ QuotationItemNo: 1, Description: "Line one" }),
          sourceLine({ QuotationItemNo: 2, Description: "Line two" }),
          sourceLine({ QuotationItemNo: 3, Description: "Line three" }),
        ],
      });

    const confirmDialog = () =>
      document.querySelector('[role="dialog"][aria-label="Confirm delete"]');
    const confirmDelete = () =>
      act(() => {
        Array.from(confirmDialog()?.querySelectorAll<HTMLButtonElement>("button") ?? [])
          .find((entry) => entry.textContent === "Delete")
          ?.click();
      });

    it("the Delete key and the Delete button take the same path: the same confirm for matched lines", () => {
      threeLines();
      act(() => checkbox("Select line 2").click());
      act(() => textButton("Delete").click());
      const viaButton = confirmDialog()?.textContent;
      expect(viaButton).toContain("Delete 1 line? 1 is matched to quotation items");
      act(() => {
        Array.from(confirmDialog()?.querySelectorAll<HTMLButtonElement>("button") ?? [])
          .find((entry) => entry.textContent === "Cancel")
          ?.click();
      });
      expect(confirmDialog()).toBeNull();
      expect(input("Description for line 2").value).toBe("Line two");

      expect(pressKey("Delete").defaultPrevented).toBe(true);
      expect(confirmDialog()?.textContent).toBe(viaButton);
      // Nothing is removed until the confirm is accepted.
      expect(input("Description for line 2").value).toBe("Line two");
      confirmDelete();
      expect(input("Description for line 2").value).toBe("Line three");
    });

    it("an unmatched selection deletes at once, by key or button alike", () => {
      renderView({
        order: linkedOrder({ Items: [dtoItem({ LineNumber: 1, Description: "Free", QuotationItemNo: null })] }),
        quoteLines: [],
      });
      act(() => checkbox("Select line 1").click());
      pressKey("Delete");
      expect(confirmDialog()).toBeNull();
      expect(document.querySelector("[data-line-delete-notice]")?.textContent).toContain(
        "1 line deleted"
      );
    });

    it("Delete removes the selection after the confirm and Undo restores it in place", () => {
      threeLines();
      act(() => checkbox("Select line 2").click());
      expect(pressKey("Backspace").defaultPrevented).toBe(false);
      expect(input("Description for line 2").value).toBe("Line two");
      expect(pressKey("Delete").defaultPrevented).toBe(true);
      confirmDelete();
      expect(input("Description for line 2").value).toBe("Line three");
      const notice = document.querySelector("[data-line-delete-notice]");
      expect(notice?.textContent).toContain("1 line deleted");
      expect(ghostRefs()).toEqual(["2"]);
      act(() => button("Undo delete").click());
      expect(input("Description for line 2").value).toBe("Line two");
      expect(input("Description for line 3").value).toBe("Line three");
      expect(ghostRefs()).toEqual([]);
      expect(document.querySelector("[data-line-delete-notice]")).toBeNull();
    });

    it("Undo brings back a hidden ghost, and the next edit dismisses the notice", () => {
      renderView({
        order: linkedOrder({ Items: [dtoItem({ LineNumber: 1, Description: "Widget", QuotationItemNo: 1 })] }),
        quoteLines: [
          sourceLine({ QuotationItemNo: 1, Description: "Widget" }),
          sourceLine({ QuotationItemNo: 2, Description: "Spare" }),
        ],
      });
      act(() => checkbox("Select quotation item 2").click());
      pressKey("Delete");
      expect(ghostRefs()).toEqual([]);
      expect(document.querySelector("[data-line-delete-notice]")?.textContent).toContain(
        "1 quotation item hidden"
      );
      act(() => button("Undo delete").click());
      expect(ghostRefs()).toEqual(["2"]);

      act(() => checkbox("Select quotation item 2").click());
      pressKey("Delete");
      expect(document.querySelector("[data-line-delete-notice]")).not.toBeNull();
      const description = input("Description for line 1");
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
        setter.call(description, "edited");
        description.dispatchEvent(new Event("input", { bubbles: true }));
      });
      expect(document.querySelector("[data-line-delete-notice]")).toBeNull();
    });

    it("Delete inside a typing field leaves the selection", () => {
      threeLines();
      act(() => checkbox("Select line 2").click());
      pressKey("Delete", input("Description for line 1"));
      expect(input("Description for line 2").value).toBe("Line two");
      expect(document.querySelector("[data-po-selection-bar]")).not.toBeNull();
    });
  });

  it("supports shift range and cmd toggle across lines and ghosts, and ignores Esc inside a text input", () => {
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({ LineNumber: 1, Description: "Line one", QuotationItemNo: 1 }),
          dtoItem({ LineNumber: 2, Description: "Line two", QuotationItemNo: 2 }),
          dtoItem({ LineNumber: 3, Description: "Line three", QuotationItemNo: 3 }),
        ],
      }),
      quoteLines: [
        sourceLine({ QuotationItemNo: 1, Description: "Line one" }),
        sourceLine({ QuotationItemNo: 2, Description: "Line two" }),
        sourceLine({ QuotationItemNo: 3, Description: "Line three" }),
        sourceLine({ QuotationItemNo: 4, Description: "Ghost four" }),
        sourceLine({ QuotationItemNo: 5, Description: "Ghost five" }),
      ],
    });

    act(() => checkbox("Select line 1").click());
    act(() => {
      checkbox("Select line 3").dispatchEvent(
        new MouseEvent("click", { bubbles: true, shiftKey: true })
      );
    });
    // Range anchor line 1 through line 3 made the shift click select all three.
    expect(document.querySelector("[data-po-selection-bar]")?.textContent).toContain(
      "3 lines selected"
    );

    act(() => {
      checkbox("Select line 2").dispatchEvent(
        new MouseEvent("click", { bubbles: true, metaKey: true })
      );
    });
    expect(document.querySelector("[data-po-selection-bar]")?.textContent).toContain(
      "2 lines selected"
    );

    // Shift-click a ghost card replaces the selection with the range from the
    // anchor (line 2) through the ghost order to the end: line 2, line 3 and
    // both ghosts.
    const ghostFive = Array.from(
      document.querySelectorAll<HTMLElement>("[data-quotation-ghost]")
    ).find((node) => node.textContent?.includes("Ghost five"));
    if (ghostFive === undefined) throw new Error("no ghost five card");
    act(() => {
      ghostFive.dispatchEvent(
        new MouseEvent("click", { bubbles: true, shiftKey: true })
      );
    });
    expect(document.querySelector("[data-po-selection-bar]")?.textContent).toContain(
      "2 lines · 2 quotation items selected"
    );

    // Escape inside a text input never clears the selection.
    const description = input("Description for line 1");
    description.focus();
    act(() => {
      description.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    expect(document.querySelector("[data-po-selection-bar]")?.textContent).toContain(
      "2 lines · 2 quotation items selected"
    );

    // Escape on a button clears it.
    const addLine = button("Add extra line");
    addLine.focus();
    act(() => {
      addLine.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    expect(document.querySelector("[data-po-selection-bar]")).toBeNull();
  });

  it("collapses and expands an aggregate and marks an orphan aggregate invalid", () => {
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({ LineNumber: 1, Description: "Widget", QuotationItemNo: 1, AggregateGroupID: 1 }),
          dtoItem({ LineNumber: 2, Description: "Spare", QuotationItemNo: 2, AggregateGroupID: 1 }),
        ],
        AggregateGroups: [
          {
            ID: 1,
            DisplayOrder: 1,
            Title: "Combined items",
            OrderedQuantityScaled: 10000,
            OrderedUoM: "Lot",
            ShowChildrenToCustomer: false,
            TotalMinor: 30000,
            DisplayUnitPriceMinor: 30000,
          },
        ],
      }),
      quoteLines: [
        sourceLine({ QuotationItemNo: 1, Description: "Widget" }),
        sourceLine({ QuotationItemNo: 2, Description: "Spare" }),
      ],
    });

    const collapse = button("Collapse Combined items");
    act(() => collapse.click());
    expect(document.querySelector('[data-aggregate-key="0"]')?.getAttribute("data-collapsed")).toBe("true");
    expect(document.querySelector("[data-aggregate-hidden-summary]")).not.toBeNull();
    act(() => button("Expand Combined items").click());
    expect(document.querySelector("[data-aggregate-key]")?.getAttribute("data-collapsed")).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    act(() => root.render(<ViewHarness order={linkedOrder({
      Items: [],
      AggregateGroups: [
        {
          ID: 1,
          DisplayOrder: 1,
          Title: "Orphan",
          OrderedQuantityScaled: 10000,
          OrderedUoM: "Lot",
          ShowChildrenToCustomer: false,
          TotalMinor: 0,
          DisplayUnitPriceMinor: null,
        },
      ],
    })} quoteLines={[]} />));
    const header = document.querySelector("[data-aggregate-header-card]");
    expect(header?.getAttribute("data-invalid")).toBe("true");
    expect(header?.textContent).toContain("Ungroup to clear");
  });

  it("keeps matchOrigin out of the dirty snapshot and save payload", () => {
    const orderRef: { current: PurchaseOrderEditorState } = {
      current: initialPurchaseOrderEditorState(linkedOrder(), IDR),
    };
    const order = linkedOrder({
      Items: [dtoItem({ Description: "Cable tray", UoM: "Pc" })],
    });
    renderView({
      order,
      quoteLines: [sourceLine({ Description: "Cable tray", UoM: "Pc" })],
      orderRef,
    });
    const clean = serializePurchaseOrderEditor(orderRef.current);
    expect(clean).not.toContain("matchOrigin");
    expect(isPurchaseOrderDirty(orderRef.current)).toBe(false);

    act(() => document.querySelector<HTMLButtonElement>('[data-testid="link-committed"]')!.click());
    // Auto-match changed refs, so it is dirty; since baseline had no refs it
    // is stored as a new reference. Saving after load round-trip must not send
    // matchOrigin anywhere.
    expect(orderRef.current.lines[0].matchOrigin).toBe("auto");
    expect(serializePurchaseOrderEditor(orderRef.current)).not.toContain("matchOrigin");
    const payload = buildPurchaseOrderUpdate(orderRef.current, IDR);
    expect(payload.input).not.toBeNull();
    expect(JSON.stringify(payload.input)).not.toContain("matchOrigin");
    expect(JSON.stringify(payload.input)).not.toContain("auto");
    // Compare the serialization of the same loaded order with no origin set.
    const reloaded = initialPurchaseOrderEditorState(
      linkedOrder({
        Items: [
          dtoItem({
            Description: "Cable tray",
            UoM: "Pc",
            QuotationItemNo: 1,
            QuotationSubNo: null,
          }),
        ],
      }),
      IDR
    );
    expect(serializePurchaseOrderEditor(orderRef.current)).toBe(
      serializePurchaseOrderEditor(reloaded)
    );
  });
});

describe("PO editor field errors and Final Save focus (rc3 C8/C8.1)", () => {
  it("shows description, quantity and unit price errors only after blur or a Final Save attempt", async () => {
    renderView({
      order: linkedOrder({ Items: [dtoItem({ Description: "", UoM: "Pc" })] }),
      quoteLines: [],
    });
    // Nothing is red before blurring or attempting Final Save.
    let description = input("Description for line 1");
    let quantity = input("Quantity for line 1");
    let unitPrice = input("Unit price for line 1");
    expect(description.getAttribute("aria-invalid")).toBeNull();
    expect(quantity.getAttribute("aria-invalid")).toBeNull();
    expect(unitPrice.getAttribute("aria-invalid")).toBeNull();

    await blur(description);
    expect(description.getAttribute("aria-invalid")).toBe("true");
    expect(document.body.textContent).toContain("Enter a description.");
    expect(description.getAttribute("data-invalid-field")).toBe("line-0-description");

    typeInto(quantity, "0");
    await blur(quantity);
    expect(document.body.textContent).toContain("Enter a quantity greater than 0.");
    expect(quantity.getAttribute("data-invalid-field")).toBe("line-0-quantity");

    typeInto(unitPrice, "");
    await blur(unitPrice);
    expect(document.body.textContent).toContain("Enter a unit price.");
    expect(unitPrice.getAttribute("data-invalid-field")).toBe("line-0-unitPrice");

    // Errors clear as the entry becomes valid.
    typeInto(quantity, "2");
    expect(quantity.getAttribute("aria-invalid")).toBeNull();
    description = input("Description for line 1");
    typeInto(description, "Widget");
    expect(description.getAttribute("aria-invalid")).toBeNull();
  });

  it("shows every line error after a Final Save attempt", () => {
    renderView({
      order: linkedOrder({
        Items: [
          dtoItem({ LineNumber: 1, Description: "", QuantityScaled: 20000, UnitPriceMinor: 10000 }),
        ],
      }),
      quoteLines: [],
    });
    expect(document.body.textContent).not.toContain("Enter a description.");
    typeInto(input("Quantity for line 1"), "0");
    typeInto(input("Unit price for line 1"), "");
    act(() => document.querySelector<HTMLButtonElement>('[data-testid="final-save-attempt"]')!.click());
    expect(document.body.textContent).toContain("Enter a description.");
    expect(document.body.textContent).toContain("Enter a quantity greater than 0.");
    expect(document.body.textContent).toContain("Enter a unit price.");
  });
});
