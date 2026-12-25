// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const UOMS = [
  { value: "Lot", label: "Lot" },
  { value: "Pc", label: "Pc" },
];

const noop = () => {};

function editorItem(overrides: Partial<EditorItem> = {}): EditorItem {
  return {
    key: 0,
    no: 1,
    description: "Widget",
    bullets: [],
    qty: "1",
    uom: "Pc",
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

function splitItem(): EditorItem {
  return editorItem({
    key: 1,
    no: 2,
    description: "Split line",
    subItems: [
      {
        id: 21,
        no: 2,
        description: "Sub part",
        qty: "1",
        uom: "Lot",
        unitCost: "100",
        marginEnabled: false,
        marginPercent: "0",
        discountEnabled: false,
        discountPercent: "0",
        bullets: [],
      },
    ],
  });
}

type ItemProps = Partial<Parameters<typeof ItemEditor>[0]>;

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
  vi.restoreAllMocks();
});

function mount(props: ItemProps = {}): void {
  act(() =>
    root.render(
      <ItemEditor
        items={[editorItem()]}
        uomOptions={UOMS}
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
        mode="purchase-order"
        {...props}
      />
    )
  );
}

function byLabel<T extends Element = HTMLInputElement>(label: string): T {
  const found = host.querySelector<T>(`[aria-label="${label}"]`);
  if (found === null) throw new Error(`no control labelled ${label}`);
  return found;
}

function expectFieldError(
  element: HTMLElement,
  dataField: string,
  message: string
): void {
  expect(element.getAttribute("aria-invalid")).toBe("true");
  expect(element.getAttribute("data-invalid-field")).toBe(dataField);
  const describedBy = element.getAttribute("aria-describedby");
  expect(describedBy).toBeTruthy();
  const messageEl = host.querySelector<HTMLElement>(`[id="${describedBy}"]`);
  expect(messageEl).not.toBeNull();
  expect(messageEl?.textContent).toBe(message);
  expect(messageEl?.className).toContain("text-caption");
  expect(messageEl?.className).toContain("text-danger-600");
  expect(element.className).toContain("border-danger-400");
  expect(element.className).toContain("focus:ring-danger-400/30");
}

function expectValidField(element: HTMLElement): void {
  expect(element.getAttribute("aria-invalid")).toBeNull();
  expect(element.getAttribute("data-invalid-field")).toBeNull();
  expect(element.getAttribute("aria-describedby")).toBeNull();
  expect(element.className).not.toContain("border-danger-400");
}

describe("ItemEditor field errors", () => {
  const errors: Record<string, string> = {
    "0:null:description": "Enter a description.",
    "0:null:quantity": "Enter a quantity greater than 0.",
    "0:null:unitPrice": "Enter a unit price.",
    "0:null:uom": "Choose a unit.",
    "1:2:quantity": "Enter a quantity greater than 0.",
    "1:2:unitPrice": "Enter a valid price.",
  };

  function errorFor(
    item: EditorItem,
    sub: { no: number } | null,
    field: string
  ): string | null {
    return errors[`${item.key}:${sub === null ? "null" : sub.no}:${field}`] ?? null;
  }

  it("marks line inputs and the UoM select with aria-invalid, aria-describedby, data-invalid-field and a danger message", () => {
    mount({
      fieldError: (item, sub, field) => errorFor(item, sub, field),
    });
    expectFieldError(
      byLabel("Description for line 1"),
      "line-0-description",
      "Enter a description."
    );
    expectFieldError(
      byLabel("Quantity for line 1"),
      "line-0-quantity",
      "Enter a quantity greater than 0."
    );
    expectFieldError(
      byLabel("Unit price for line 1"),
      "line-0-unitPrice",
      "Enter a unit price."
    );
    const uom = byLabel<HTMLSelectElement>("Unit of measure for line 1");
    expectFieldError(uom, "line-0-uom", "Choose a unit.");
  });

  it("marks a sub-item row's fields with the sub number in data-invalid-field", () => {
    mount({
      items: [splitItem()],
      fieldError: (item, sub, field) => errorFor(item, sub, field),
    });
    expectFieldError(
      byLabel("Quantity for sub-item 1 of line 1"),
      "line-1-2-quantity",
      "Enter a quantity greater than 0."
    );
    expectFieldError(
      byLabel("Unit price for sub-item 1 of line 1"),
      "line-1-2-unitPrice",
      "Enter a valid price."
    );
    // Fields with no error stay untouched.
    expectValidField(byLabel("Description for sub-item 1 of line 1"));
    expectValidField(byLabel("Unit of measure for sub-item 1 of line 1"));
  });

  it("leaves valid fields unmarked when fieldError returns null", () => {
    mount({ fieldError: () => null });
    expectValidField(byLabel("Description for line 1"));
    expectValidField(byLabel("Quantity for line 1"));
    expectValidField(byLabel("Unit price for line 1"));
    expectValidField(byLabel("Unit of measure for line 1"));
  });

  it("still sanitizes quantity and price on change", () => {
    const onChange = vi.fn();
    mount({ onChange });
    const qty = byLabel("Quantity for line 1");
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    act(() => {
      setter?.call(qty, "9x.87654");
      qty.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith(0, "qty", "9.8765");

    const price = byLabel("Unit price for line 1");
    act(() => {
      setter?.call(price, "-12abc");
      price.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith(0, "unitPrice", "12");
  });

  it("sanitizes paste through the same sanitizer for line and sub-item quantity and price", () => {
    const onChange = vi.fn();
    const onPatchSubRow = vi.fn();
    mount({
      items: [editorItem({ key: 0 }), splitItem()],
      onChange,
      onPatchSubRow,
    });

    function paste(target: Element, text: string): Event {
      const event = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", {
        value: { getData: () => text },
      });
      act(() => {
        target.dispatchEvent(event);
      });
      return event;
    }

    const qty = byLabel("Quantity for line 1");
    const qtyPaste = paste(qty, "12abc,34567");
    expect(qtyPaste.defaultPrevented).toBe(true);
    expect(onChange).toHaveBeenLastCalledWith(0, "qty", "12.3456");

    const price = byLabel("Unit price for line 1");
    paste(price, "-abc123");
    expect(onChange).toHaveBeenLastCalledWith(0, "unitPrice", "123");

    paste(price, "Rp 15.000");
    expect(onChange).toHaveBeenLastCalledWith(0, "unitPrice", "15000");

    const subQty = byLabel("Quantity for sub-item 1 of line 2");
    paste(subQty, "7abc.5");
    expect(onPatchSubRow).toHaveBeenLastCalledWith(1, 21, { qty: "7.5" });

    const subPrice = byLabel("Unit price for sub-item 1 of line 2");
    paste(subPrice, "-9x8");
    expect(onPatchSubRow).toHaveBeenLastCalledWith(1, 21, { unitCost: "98" });
  });
});
