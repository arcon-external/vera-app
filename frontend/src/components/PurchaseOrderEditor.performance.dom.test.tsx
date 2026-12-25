// @vitest-environment jsdom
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

// #728: count how many memoized line rows actually rendered in a commit,
// instead of timing a render. A React DevTools commit hook lets the test observe
// React's own PerformedWork flag on row fibers without a hook in shipped code.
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
  // React's PerformedWork flag is bit 0: a component that rendered this commit
  // carries it; a memoized row that bailed out does not.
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
    // One selection toggle changes one row's `selected` prop. Every other row
    // must stay memoized: a broken memo re-renders all 200 rows per toggle.
    // The lower bound keeps a broken counter from passing silently.
    expect(
      rowRendersPerToggle,
      "the counter found no row renders — the fiber detection needs updating"
    ).toBeGreaterThanOrEqual(1);
    expect(rowRendersPerToggle).toBeLessThanOrEqual(2);
    // Wall time is only a generous hang sanity check, never a CPU budget: the
    // shared CI runner is 2-3x slower and previously failed the 16ms CPU gate.
    expect(wallAverage).toBeLessThan(500);
  });
});
