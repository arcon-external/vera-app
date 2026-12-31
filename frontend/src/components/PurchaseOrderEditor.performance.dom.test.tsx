import { act, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrencyInfo } from "../format";
import type { PurchaseOrderSourceLineDTO } from "../poFinalize";
import {
  initialPurchaseOrderEditorState,
  purchaseOrderEditorReducer,
  type PurchaseOrderDTO,
  type PurchaseOrderDTOItem,
} from "../purchaseOrder";
import { PurchaseOrderEditorView } from "./PurchaseOrderEditor";

interface FiberLike {
  elementType: unknown;
  flags: number;
  child: FiberLike | null;
  sibling: FiberLike | null;
}

const rowRenders = vi.hoisted(() => {
  const state = { count: 0, active: false };
  const isRowMemo = (fiber: FiberLike): boolean => {
    const memo = fiber.elementType as {
      $$typeof?: unknown;
      type?: unknown;
    } | null;
    if (typeof memo !== "object" || memo === null) return false;
    if (memo.$$typeof !== Symbol.for("react.memo")) return false;
    const inner = memo.type as { name?: unknown } | null | undefined;
    return typeof inner?.name === "string" && inner.name.endsWith("Row");
  };
  const walk = (fiber: FiberLike | null): void => {
    if (fiber === null) return;
    if (isRowMemo(fiber) && (fiber.flags & 1) !== 0) state.count += 1;
    walk(fiber.child);
    walk(fiber.sibling);
  };
  const hook = {
    supportsFiber: true,
    renderers: new Map<number, unknown>(),
    inject: () => 1,
    onCommitFiberRoot: (
      _rendererID: number,
      root: { current: unknown }
    ): void => {
      if (!state.active) return;
      walk(root.current as FiberLike);
    },
    onPostCommitFiberRoot: () => undefined,
    onCommitFiberUnmount: () => undefined,
  };
  (
    globalThis as unknown as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: unknown }
  ).__REACT_DEVTOOLS_GLOBAL_HOOK__ = hook;
  return state;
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

function Harness({
  order = ORDER,
  sourceLines = SOURCE_LINES,
}: {
  order?: PurchaseOrderDTO;
  sourceLines?: PurchaseOrderSourceLineDTO[];
} = {}) {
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
      quoteLines={sourceLines}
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
  it("toggling one selection among 200 lines re-renders only the toggled row", () => {
    act(() => root.render(<Harness />));
    const first = checkbox(1);
    const target = checkbox(100);
    act(() => first.click());
    for (let warm = 0; warm < 4; warm++) {
      act(() => target.click());
    }

    const toggles = 10;
    rowRenders.count = 0;
    rowRenders.active = true;
    const start = performance.now();
    try {
      for (let index = 0; index < toggles; index++) {
        act(() => target.click());
      }
    } finally {
      rowRenders.active = false;
    }
    const elapsed = performance.now() - start;
    const wallAverage = elapsed / toggles;
    const rowRendersPerToggle = rowRenders.count / toggles;
    expect(
      rowRendersPerToggle,
      "the counter found no row renders — the fiber detection needs updating"
    ).toBeGreaterThanOrEqual(1);
    expect(rowRendersPerToggle).toBeLessThanOrEqual(2);
    expect(wallAverage).toBeLessThan(500);
  });

  it("a blur auto-match among 200 lines re-renders only the changed row", () => {
    const blurOrder: PurchaseOrderDTO = {
      ...ORDER,
      Items: ORDER.Items.map((item, index) => {
        if (index === 0) {
          return {
            ...item,
            Description: "Target item",
            QuotationItemNo: null,
            LineKind: "extra",
          };
        }
        if (index === ORDER.Items.length - 1) {
          return {
            ...item,
            QuotationItemNo: null,
            LineKind: "extra",
          };
        }
        return item;
      }),
    };
    const blurSource: PurchaseOrderSourceLineDTO[] = SOURCE_LINES.map(
      (line, index) =>
        index === SOURCE_LINES.length - 1
          ? { ...line, Description: "Target item" }
          : line
    );
    act(() => root.render(<Harness order={blurOrder} sourceLines={blurSource} />));
    for (let warm = 0; warm < 2; warm++) {
      const warmLine = host.querySelector<HTMLInputElement>(
        `[aria-label="Description for line ${warm + 2}"]`
      );
      if (warmLine === null) throw new Error("warm line missing");
      act(() => {
        warmLine.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      });
    }
    const target = host.querySelector<HTMLInputElement>(
      '[aria-label="Description for line 1"]'
    );
    if (target === null) throw new Error("target line missing");
    rowRenders.count = 0;
    rowRenders.active = true;
    try {
      act(() => {
        target.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
      });
    } finally {
      rowRenders.active = false;
    }
    expect(
      host.querySelector(
        '[data-item-key="0"] [data-line-match="matched"]'
      )
    ).not.toBeNull();
    expect(rowRenders.count).toBeGreaterThanOrEqual(1);
    expect(rowRenders.count).toBeLessThanOrEqual(2);
  });
});
