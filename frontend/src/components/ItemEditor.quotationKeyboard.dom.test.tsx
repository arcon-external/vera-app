// @vitest-environment jsdom
//
// #735: the quotation line grid moved to a two-tier layout. Staff type a
// quotation from the keyboard, so the Excel-style walk through the six main
// cells (description, UoM, qty, unit cost, margin %, discount %) must stay
// exactly what it was before the layout change. This file was written and
// run green against the pre-#735 layout first; it must pass unchanged after.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { EditorItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => {};

function line(key: number, overrides: Partial<EditorItem> = {}): EditorItem {
  return {
    key,
    no: key + 1,
    description: `Line ${key + 1}`,
    bullets: [],
    qty: "2",
    uom: "Lot",
    unitPrice: "100000",
    marginEnabled: true,
    marginPercent: "15",
    discountEnabled: true,
    discountPercent: "5",
    subItems: [],
    showSubPrices: false,
    ...overrides,
  };
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  window.localStorage.clear();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

function mount(items: EditorItem[]): void {
  act(() =>
    root.render(
      <ItemEditor
        items={items}
        uomOptions={[
          { value: "Lot", label: "Lot" },
          { value: "Pc", label: "Pc" },
        ]}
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
        onPasteSubRows={noop}
        onAddSubBullet={noop}
        onRemoveSubBullet={noop}
        onSubBulletChange={noop}
        onPasteItems={noop}
      />
    )
  );
}

function field(label: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
  if (found === null) throw new Error(`no control labelled ${label}`);
  return found;
}

function press(key: string, shiftKey = false): void {
  const target = document.activeElement;
  if (!(target instanceof HTMLElement)) throw new Error("nothing focused");
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, shiftKey, bubbles: true, cancelable: true })
    );
  });
}

function focused(): string | null {
  return document.activeElement?.getAttribute("aria-label") ?? null;
}

const LINE_1 = [
  "Description for line 1",
  "Unit of measure for line 1",
  "Quantity for line 1",
  "Unit price for line 1",
  "Profit margin percentage for line 1",
  "Discount percentage for line 1",
];

describe("quotation line grid keyboard walk (#735)", () => {
  it("Tab walks the six cells of a line, then wraps to the next line's description", () => {
    mount([line(0), line(1)]);
    act(() => field("Description for line 1").focus());
    const walked = [focused()];
    for (let step = 0; step < 6; step += 1) {
      press("Tab");
      walked.push(focused());
    }
    expect(walked).toEqual([...LINE_1, "Description for line 2"]);
  });

  it("Shift+Tab walks back, wrapping from a description to the previous line's discount", () => {
    mount([line(0), line(1)]);
    act(() => field("Description for line 2").focus());
    const walked = [focused()];
    for (let step = 0; step < 6; step += 1) {
      press("Tab", true);
      walked.push(focused());
    }
    expect(walked).toEqual(["Description for line 2", ...[...LINE_1].reverse()]);
  });

  it("Enter moves down a column, Shift+Enter moves up; arrows move by cell", () => {
    mount([line(0), line(1), line(2)]);
    act(() => field("Quantity for line 1").focus());
    press("Enter");
    expect(focused()).toBe("Quantity for line 2");
    press("Enter");
    expect(focused()).toBe("Quantity for line 3");
    press("Enter");
    // The last row clamps.
    expect(focused()).toBe("Quantity for line 3");
    press("Enter", true);
    expect(focused()).toBe("Quantity for line 2");
    press("ArrowUp");
    expect(focused()).toBe("Quantity for line 1");
    press("ArrowRight");
    expect(focused()).toBe("Unit price for line 1");
    press("ArrowLeft");
    press("ArrowLeft");
    expect(focused()).toBe("Unit of measure for line 1");
    press("ArrowDown");
    expect(focused()).toBe("Unit of measure for line 2");
  });

  it("Escape returns to the row's description", () => {
    mount([line(0), line(1)]);
    act(() => field("Discount percentage for line 2").focus());
    press("Escape");
    expect(focused()).toBe("Description for line 2");
  });

  it("a disabled margin cell is skipped to its nearest enabled neighbour", () => {
    mount([line(0, { marginEnabled: false }), line(1)]);
    act(() => field("Profit margin percentage for line 2").focus());
    press("ArrowUp");
    // Column 4 is disabled on line 1, so the walk lands on column 3 first.
    expect(focused()).toBe("Unit price for line 1");
  });

  it("a split line's description takes part in the column walk", () => {
    const split = line(1, {
      unitPrice: "",
      subItems: [
        {
          id: 1,
          no: 1,
          description: "Part",
          qty: "1",
          uom: "Pc",
          unitCost: "1000",
          marginEnabled: false,
          marginPercent: "0",
          discountEnabled: false,
          discountPercent: "0",
          bullets: [],
        },
      ],
    });
    mount([line(0), split, line(2)]);
    act(() => field("Description for line 1").focus());
    press("Enter");
    expect(focused()).toBe("Description for line 2");
    press("Enter");
    expect(focused()).toBe("Description for line 3");
  });
});
