// @vitest-environment jsdom
// #747: one line-item row grammar in both editors. The description takes the
// full content width on its own line (tier 1), the fields sit on the line
// below (tier 2), the total and the ⋯ menu at the right edge. Both grids share
// the frame — lead column, menu column, column gap — so the description is the
// same width in the PO and the quotation at any container width.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { EditorItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";
import {
  LINE_ROW_FRAME,
  PO_LINE_GRID,
  PO_LINE_WIDE_SPAN,
} from "./poLineGrid";
import { QUOTE_LINE_GRID, QUOTE_LINE_WIDE_SPAN } from "./quoteLineGrid";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

/** Parses "@3xl:grid-cols-[a_b_c]" and "@3xl:gap-x-N" out of a grid class. */
function frameOf(grid: string) {
  const cols = /grid-cols-\[([^\]]+)\]/.exec(grid)?.[1].split("_") ?? [];
  const gap = /@3xl:gap-x-(\d+)/.exec(grid)?.[1];
  return { cols, gap: gap === undefined ? NaN : Number(gap) * 4 };
}

describe("the shared line-row frame", () => {
  it("both grids carry the same lead column, menu column and gap", () => {
    const po = frameOf(PO_LINE_GRID);
    const quote = frameOf(QUOTE_LINE_GRID);
    expect(po.cols[0]).toBe(`${LINE_ROW_FRAME.lead}px`);
    expect(quote.cols[0]).toBe(`${LINE_ROW_FRAME.lead}px`);
    expect(po.cols[po.cols.length - 1]).toBe(`${LINE_ROW_FRAME.menu}px`);
    expect(quote.cols[quote.cols.length - 1]).toBe(`${LINE_ROW_FRAME.menu}px`);
    expect(po.gap).toBe(LINE_ROW_FRAME.gap);
    expect(quote.gap).toBe(LINE_ROW_FRAME.gap);
  });

  it("both wide spans run from the column after the lead to the column before the menu", () => {
    const po = frameOf(PO_LINE_GRID);
    const quote = frameOf(QUOTE_LINE_GRID);
    expect(PO_LINE_WIDE_SPAN).toBe(`@3xl:col-start-2 @3xl:col-end-${po.cols.length}`);
    expect(QUOTE_LINE_WIDE_SPAN).toBe(`@3xl:col-start-2 @3xl:col-end-${quote.cols.length}`);
  });
});

const UOMS = [{ value: "Lot", label: "Lot" }];
const noop = () => {};

function item(overrides: Partial<EditorItem> = {}): EditorItem {
  return {
    key: 0,
    no: 1,
    description: "Panel",
    bullets: [],
    qty: "1",
    uom: "Lot",
    unitPrice: "1000",
    marginEnabled: false,
    marginPercent: "0",
    discountEnabled: false,
    discountPercent: "0",
    subItems: [],
    showSubPrices: false,
    ...overrides,
  };
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

function mount(mode: "quotation" | "purchase-order", items: EditorItem[]) {
  act(() =>
    root.render(
      <ItemEditor
        items={items}
        uomOptions={UOMS}
        mode={mode}
        onAddItem={noop}
        onRemoveItem={noop}
        onChange={noop}
        onAddBullet={noop}
        onRemoveBullet={noop}
        onBulletChange={noop}
        onEnableSubItems={noop}
        onDisableSubItems={noop}
        onAddSubRow={noop}
        onRemoveSubRow={noop}
        onPatchSubRow={noop}
        onMoveSubRow={noop}
        onAddSubBullet={noop}
        onRemoveSubBullet={noop}
        onSubBulletChange={noop}
      />
    )
  );
}

function cellOf(label: string): HTMLElement {
  const el = host.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (el === null) throw new Error(`no ${label}`);
  return el.closest<HTMLElement>("[class*='@3xl:col-start']") as HTMLElement;
}

describe("the PO row adopts the two-tier grammar", () => {
  it("tier 1: the description spans the wide span; tier 2: UoM, Qty, Unit price, Total", () => {
    mount("purchase-order", [item()]);
    const description = cellOf("Description for line 1");
    expect(description.className).toContain(PO_LINE_WIDE_SPAN);
    expect(description.className).toContain("@3xl:row-start-1");
    for (const label of [
      "Unit of measure for line 1",
      "Quantity for line 1",
      "Unit price for line 1",
    ]) {
      expect(cellOf(label).className).toContain("@3xl:row-start-2");
    }
  });

  it("a PO sub-item has the same description span as its quotation twin", () => {
    const sub = {
      id: 5,
      no: 1,
      description: "Part",
      qty: "1",
      uom: "Lot",
      unitCost: "100",
      marginEnabled: false,
      marginPercent: "0",
      discountEnabled: false,
      discountPercent: "0",
      bullets: [],
    };
    mount("purchase-order", [item({ unitPrice: "", subItems: [sub] })]);
    const po = cellOf("Description for sub-item 1 of line 1");
    expect(po.className).toContain(PO_LINE_WIDE_SPAN);
    expect(po.className).not.toContain("@3xl:pl-4");
    act(() => root.unmount());
    root = createRoot(host);
    mount("quotation", [item({ unitPrice: "", subItems: [sub] })]);
    expect(cellOf("Description for sub-item 1 of line 1").className).toContain(
      QUOTE_LINE_WIDE_SPAN
    );
  });

  it("the PO column header labels the tier-2 columns only, as the quotation's does", () => {
    mount("purchase-order", [item()]);
    const header = host.querySelector<HTMLElement>("[data-po-line-header]");
    expect(header?.textContent).not.toContain("Description");
    expect(header?.textContent).toContain("Unit price");
    expect(header?.className).toContain(PO_LINE_GRID);
  });
});
