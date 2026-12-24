// @vitest-environment jsdom
import { act, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CurrencyInfo } from "../format";
import type { PurchaseOrderSourceLineDTO } from "../poFinalize";
import {
  initialPurchaseOrderEditorState,
  purchaseOrderEditorReducer,
  type PurchaseOrderDTO,
  type PurchaseOrderDTOItem,
} from "../purchaseOrder";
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

const UOMS = [{ value: "Pc", label: "Pc" }];
const INCOTERMS = [{ value: "EXW", label: "EXW" }];

const ROWS = 200;

const ORDER: PurchaseOrderDTO = {
  PODate: "2026-10-01",
  RequestedDeliveryDate: null,
  UUID: "uuid-perf",
  State: "draft",
  QuoteNumber: "1502260718",
  CustomerName: "PT. Buyer",
  BillingAddress: "",
  DeliveryAddress: "",
  ShipToCode: "",
  ContactEmail: "",
  ContactPhone: "",
  PONumber: "PO-718-PERF",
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
  Items: Array.from({ length: ROWS }, (_, index): PurchaseOrderDTOItem => ({
    ID: index + 1,
    LineNumber: index + 1,
    Description: index === 0 ? "Target item" : `Line item ${index + 1}`,
    QuantityScaled: 10000,
    UoM: "Pc",
    UnitPriceMinor: 10000,
    DiscountEnabled: false,
    DiscountPercent: 0,
    GrossMinor: 10000,
    DiscountMinor: 0,
    NetMinor: 10000,
    QuotationItemNo: index + 1,
    QuotationSubNo: null,
    LineKind: "quotation",
  })),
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
  PrintedSubtotalMinor: 0,
  PrintedDiscountMinor: 0,
  PrintedPpnMinor: 0,
  PrintedGrandTotalMinor: 0,
  PrintedTotalsKnown: true,
  Version: 4,
};

const SOURCE_LINES: PurchaseOrderSourceLineDTO[] = Array.from(
  { length: ROWS },
  (_, index) => ({
    QuotationItemNo: index + 1,
    QuotationSubNo: null,
    LineLabel: String(index + 1),
    Description: index === ROWS - 1 ? "Target item" : `Quotation item ${index + 1}`,
    UoM: "Pc",
    QuantityScaled: 10000,
    UnitPriceMinor: 10000,
    DiscountEnabled: false,
    DiscountPercent: 0,
  })
);

const BLUR_ORDER: PurchaseOrderDTO = {
  ...ORDER,
  Items: ORDER.Items.map((item, index) =>
    index === 0
      ? {
          ...item,
          Description: "Target item",
          QuotationItemNo: null,
          LineKind: "extra",
        }
      : item
  ),
};

function Harness({ order = ORDER }: { order?: PurchaseOrderDTO }) {
  const [state, dispatch] = useReducer(purchaseOrderEditorReducer, undefined, () =>
    initialPurchaseOrderEditorState(order, IDR)
  );
  return (
    <PurchaseOrderEditorView
      state={state}
      dispatch={dispatch}
      currency={IDR}
      uomOptions={UOMS}
      incotermOptions={INCOTERMS}
      quoteLines={SOURCE_LINES}
      onSave={() => undefined}
      onCancel={() => undefined}
      onFinalSave={() => undefined}
      finalSaving={false}
    />
  );
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

function checkbox(rowNumber: number): HTMLInputElement {
  const found = host.querySelector<HTMLInputElement>(
    `input[type="checkbox"][aria-label="Select line ${rowNumber}"]`
  );
  if (found === null) throw new Error(`no checkbox for row ${rowNumber}`);
  return found;
}

describe("PO editor performance", () => {
  it("toggling one selection among 200 lines re-renders in under 16ms CPU", () => {
    act(() => root.render(<Harness />));
    const first = checkbox(1);
    const target = checkbox(100);
    act(() => first.click());
    act(() => target.click());
    act(() => target.click());

    const toggles = 6;
    const cpuBefore = process.cpuUsage();
    const start = performance.now();
    for (let index = 0; index < toggles; index++) {
      act(() => target.click());
    }
    const elapsed = performance.now() - start;
    const cpu = process.cpuUsage(cpuBefore);
    const cpuAverage = (cpu.user + cpu.system) / 1000 / toggles;
    const wallAverage = elapsed / toggles;
    expect(cpuAverage).toBeLessThan(16);
    expect(wallAverage).toBeLessThan(120);
  });

  it("a blur auto-match on a 200-line order completes in under 50ms CPU", () => {
    act(() => root.render(<Harness order={BLUR_ORDER} />));
    // Warm up the matcher and render path with a non-matching blur first.
    for (let warm = 0; warm < 2; warm++) {
      const warmLine = host.querySelector<HTMLInputElement>(
        `input[aria-label="Description for line ${warm + 2}"]`
      );
      if (warmLine === null) throw new Error("warm line missing");
      act(() => {
        warmLine.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      });
    }

    const description = host.querySelector<HTMLInputElement>(
      'input[aria-label="Description for line 1"]'
    );
    if (description === null) throw new Error("target line missing");
    const cpuBefore = process.cpuUsage();
    const start = performance.now();
    act(() => {
      description.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
    const elapsed = performance.now() - start;
    const cpu = process.cpuUsage(cpuBefore);
    const cpuMs = (cpu.user + cpu.system) / 1000;
    expect(
      host.querySelector('[data-line-match="matched"]')
    ).not.toBeNull();
    expect(cpuMs).toBeLessThan(50);
    expect(elapsed).toBeLessThan(250);
  });
});
