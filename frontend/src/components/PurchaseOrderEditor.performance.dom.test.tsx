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

function Harness() {
  const [state, dispatch] = useReducer(purchaseOrderEditorReducer, undefined, () =>
    initialPurchaseOrderEditorState(ORDER, IDR)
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
    for (let warm = 0; warm < 4; warm++) {
      act(() => target.click());
    }

    const toggles = 10;
    const cpuSamples: number[] = [];
    const start = performance.now();
    for (let index = 0; index < toggles; index++) {
      const before = process.cpuUsage();
      act(() => target.click());
      const usage = process.cpuUsage(before);
      cpuSamples.push((usage.user + usage.system) / 1000);
    }
    const elapsed = performance.now() - start;
    const sorted = [...cpuSamples].sort((left, right) => left - right);
    const middle = Math.floor(sorted.length / 2);
    const cpuMedian =
      sorted.length % 2 === 1
        ? sorted[middle]
        : (sorted[middle - 1] + sorted[middle]) / 2;
    const wallAverage = elapsed / toggles;
    // The median filters one-off GC/scheduler spikes while still measuring
    // one selection gesture's CPU re-render cost.
    expect(cpuMedian).toBeLessThan(16);
    expect(wallAverage).toBeLessThan(120);
  });


});
