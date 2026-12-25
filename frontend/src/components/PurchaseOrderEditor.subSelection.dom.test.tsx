// @vitest-environment jsdom
// #747: PO split-line children and their sub-sub-items are selectable, the
// bar counts both kinds, Aggregate takes top-level lines only, and Delete
// removes exactly the selected rows through the matched-line confirmation
// and the shared Undo.
import { act, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PurchaseOrderEditorView } from "./PurchaseOrderEditor";
import {
  initialPurchaseOrderEditorState,
  purchaseOrderEditorReducer,
  type PurchaseOrderDTO,
  type PurchaseOrderDTOItem,
} from "../purchaseOrder";
import type { CurrencyInfo } from "../format";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const USD: CurrencyInfo = {
  code: "USD",
  exponent: 2,
  symbol: "$",
  position: "before",
  groupSep: ",",
  decimalSep: ".",
  symbolSpaced: false,
};
const noop = () => {};
const UOMS = [
  { value: "Lot", label: "Lot" },
  { value: "Pc", label: "Pc" },
];
const INCOTERMS = [{ value: "EXW", label: "EXW" }];

function dtoItem(overrides: Partial<PurchaseOrderDTOItem>): PurchaseOrderDTOItem {
  return {
    LineNumber: 1,
    Description: "Steel plate",
    QuantityScaled: 10000,
    UoM: "Pc",
    UnitPriceMinor: 10000,
    DiscountEnabled: false,
    DiscountPercent: 0,
    GrossMinor: 10000,
    DiscountMinor: 0,
    NetMinor: 10000,
    QuotationItemNo: null,
    QuotationSubNo: null,
    ...overrides,
  };
}

// Line 1 plain (extra); line 2 split into three matched sub-items, the first
// carrying two sub-sub-items; line 3 plain (extra).
const ORDER: PurchaseOrderDTO = {
  PODate: "2026-10-01",
  RequestedDeliveryDate: null,
  UUID: "uuid-747",
  State: "draft",
  QuoteNumber: "1502260747",
  CustomerName: "PT. Buyer",
  BillingAddress: "",
  DeliveryAddress: "",
  ShipToCode: "",
  ContactEmail: "",
  ContactPhone: "",
  PONumber: "PO-747",
  ReceivedDate: "2026-10-02",
  Incoterms: "EXW",
  Currency: "USD",
  TaxZone: "FTZ",
  TaxCategory: "Goods",
  BusinessCategory: "OTHERS",
  TaxType: "Goods",
  ServiceCategory: "",
  AdjustmentReason: "",
  CreatedAt: "2026-10-02T10:00:00Z",
  UpdatedAt: "2026-10-02T10:00:00Z",
  Items: [
    dtoItem({ ID: 1, LineNumber: 1, Description: "Freight" }),
    dtoItem({
      ID: 2,
      LineNumber: 2,
      Description: "Breaker",
      QuotationItemNo: 2,
      QuotationSubNo: 1,
      GroupKey: "q:2",
      ParentDescription: "Panel",
      DescriptionLines: ["Cable", "Lugs"],
    }),
    dtoItem({
      ID: 3,
      LineNumber: 3,
      Description: "Busbar",
      QuotationItemNo: 2,
      QuotationSubNo: 2,
      GroupKey: "q:2",
      ParentDescription: "Panel",
    }),
    dtoItem({
      ID: 4,
      LineNumber: 4,
      Description: "Enclosure",
      QuotationItemNo: 2,
      QuotationSubNo: 3,
      GroupKey: "q:2",
      ParentDescription: "Panel",
    }),
    dtoItem({ ID: 5, LineNumber: 5, Description: "Commissioning" }),
  ],
  ID: 7,
  QuotationID: 12,
  SourceRevision: 1,
  SourceMissing: false,
  SourceState: "live",
  CustomerID: 2,
  PaymentTerms: "45 days",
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
  Version: 4,
};

function Harness() {
  const [state, dispatch] = useReducer(purchaseOrderEditorReducer, undefined, () =>
    initialPurchaseOrderEditorState(ORDER, USD)
  );
  return (
    <PurchaseOrderEditorView
      state={state}
      dispatch={dispatch}
      currency={USD}
      uomOptions={UOMS}
      incotermOptions={INCOTERMS}
      quoteLines={null}
      onSave={noop}
      onCancel={noop}
      onFinalSave={noop}
      finalSaving={false}
    />
  );
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  window.localStorage.clear();
  vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<Harness />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function box(label: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(
    `input[type="checkbox"][aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no checkbox ${label}`);
  return found;
}
function click(target: Element, init: MouseEventInit = {}) {
  act(() => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
  });
}
function textButton(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
    (entry) => entry.textContent?.trim().startsWith(label)
  );
  if (found === undefined) throw new Error(`no button saying ${label}`);
  return found;
}
const bar = () => document.querySelector<HTMLElement>("[data-po-selection-bar]");
const subDescriptions = () =>
  Array.from(
    document.querySelectorAll<HTMLTextAreaElement>('[aria-label^="Description for sub-item"]')
  ).map((entry) => entry.value);
const lineDescriptions = () =>
  Array.from(
    document.querySelectorAll<HTMLTextAreaElement>('[aria-label^="Description for line"]')
  ).map((entry) => entry.value);

const SUB1 = "Select sub-item 1 of line 2";
const SUB2 = "Select sub-item 2 of line 2";
const SUB3 = "Select sub-item 3 of line 2";

describe("PO sub-item selection (#747)", () => {
  it("every split-line child and sub-sub-item has a checkbox; a parent selects them all", () => {
    click(box("Select line 2"));
    for (const label of [SUB1, SUB2, SUB3, "Select sub-sub-item 2 for sub-item 1 of line 2"]) {
      expect(box(label).checked).toBe(true);
    }
    expect(bar()?.textContent).toContain("1 line selected");
  });

  it("children alone leave the parent mixed and the bar counts sub-items", () => {
    click(box(SUB1));
    click(box(SUB3));
    expect(box("Select line 2").indeterminate).toBe(true);
    expect(bar()?.textContent).toContain("2 sub-items selected");
    click(box("Select line 1"));
    expect(bar()?.textContent).toContain("1 line · 2 sub-items selected");
  });

  it("Shift-click takes the sibling range of sub-items", () => {
    const row = (label: string) => box(label).closest("[data-row-select]") as HTMLElement;
    click(row(SUB1));
    click(row(SUB3), { shiftKey: true });
    expect(box(SUB2).checked).toBe(true);
    expect(box("Select line 2").checked).toBe(false);
  });

  it("Aggregate takes top-level lines only: disabled, with the reason, while a sub-item is selected", () => {
    click(box("Select line 1"));
    click(box("Select line 3"));
    expect(textButton("Aggregate").disabled).toBe(false);
    click(box(SUB2));
    const aggregate = textButton("Aggregate");
    expect(aggregate.disabled).toBe(true);
    expect(aggregate.title).toBe("Aggregate combines whole lines; clear the sub-item selection");
  });

  it("Delete confirms a matched sub-item, removes exactly it, and Undo restores it", () => {
    click(box(SUB2));
    act(() => textButton("Delete").click());
    const dialog = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Confirm delete"]');
    expect(dialog?.textContent).toContain("Delete 1 sub-item? 1 is matched");
    const confirm = Array.from(dialog?.querySelectorAll("button") ?? []).find(
      (entry) => entry.textContent?.trim() === "Delete"
    );
    act(() => confirm?.click());
    expect(subDescriptions()).toEqual(["Breaker", "Enclosure"]);
    expect(lineDescriptions()).toEqual(["Freight", "Panel", "Commissioning"]);
    expect(document.body.textContent).toContain("1 sub-item deleted");
    act(() =>
      document.querySelector<HTMLButtonElement>('button[aria-label="Undo delete"]')?.click()
    );
    expect(subDescriptions()).toEqual(["Breaker", "Busbar", "Enclosure"]);
  });

  it("deletes a selected sub-sub-item without touching its sub-item", () => {
    click(box("Select sub-sub-item 1 for sub-item 1 of line 2"));
    act(() => textButton("Delete").click());
    expect(
      document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Sub-sub-item 1 for sub-item 1 of line 2"]'
      )?.value
    ).toBe("Lugs");
    expect(subDescriptions()).toEqual(["Breaker", "Busbar", "Enclosure"]);
  });

  it("deleting every child removes the split line, exactly as deleting each child in turn does", () => {
    click(box(SUB1));
    click(box(SUB2));
    click(box(SUB3));
    act(() => textButton("Delete").click());
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const confirm = Array.from(dialog?.querySelectorAll("button") ?? []).find(
      (entry) => entry.textContent?.trim() === "Delete"
    );
    act(() => confirm?.click());
    expect(lineDescriptions()).toEqual(["Freight", "Commissioning"]);
    expect(subDescriptions()).toEqual([]);
  });
});
