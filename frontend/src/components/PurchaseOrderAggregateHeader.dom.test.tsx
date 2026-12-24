// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrencyInfo } from "../format";
import type { PurchaseOrderAggregateGroupState } from "../purchaseOrder";
import { PurchaseOrderAggregateHeader } from "./PurchaseOrderAggregateHeader";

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

const GROUP: PurchaseOrderAggregateGroupState = {
  key: 0,
  title: "Combined items",
  orderedQuantity: "2",
  orderedUoM: "Lot",
  showChildrenToCustomer: false,
};

const UOMS = [
  { value: "Lot", label: "Lot" },
  { value: "Pc", label: "Pc" },
];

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

function render(
  overrides: Partial<Parameters<typeof PurchaseOrderAggregateHeader>[0]> = {},
  onChange = vi.fn(),
  onUngroup = vi.fn()
): { onChange: ReturnType<typeof vi.fn>; onUngroup: ReturnType<typeof vi.fn> } {
  act(() =>
    root.render(
      <PurchaseOrderAggregateHeader
        group={GROUP}
        index={0}
        childCount={2}
        totalMinor={28000}
        displayUnitPriceMinor={14000}
        currency={USD}
        uomOptions={UOMS}
        onChange={onChange}
        onUngroup={onUngroup}
        {...overrides}
      />
    )
  );
  return { onChange, onUngroup };
}

function box(label: string): HTMLInputElement {
  const found = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (found === null) throw new Error(`no input labelled ${label}`);
  return found;
}

function button(label: string): HTMLButtonElement {
  const found = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (found === null) throw new Error(`no button labelled ${label}`);
  return found;
}

describe("PurchaseOrderAggregateHeader compact redesign", () => {
  it("shows one compact row with collapse chevron, Aggregate chip, title, count, total and Ungroup", () => {
    render();
    expect(box("Aggregate line 1 title").value).toBe("Combined items");
    expect(host.querySelector("[data-aggregate-header-card=\"0\"]")).not.toBeNull();
    expect(host.textContent).toContain("Aggregate");
    expect(host.textContent).toContain("2 items in this aggregate");
    expect(host.textContent).toContain("14/500");
    const total = host.querySelector('[data-aggregate-total="0"]');
    expect(total?.textContent).toBe("$280.00");
    expect(total?.className).toContain("tabular-nums");
    expect(total?.className).toContain("whitespace-nowrap");
    expect(button("Ungroup Combined items")).not.toBeNull();
    expect(button("Collapse Combined items").getAttribute("aria-expanded")).toBe("true");
  });

  it("calls onToggleCollapsed from the header chevron and reflects collapsed state", () => {
    const onToggleCollapsed = vi.fn();
    render({ collapsed: true, onToggleCollapsed });
    const toggle = button("Expand Combined items");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    act(() => toggle.click());
    expect(onToggleCollapsed).toHaveBeenCalledTimes(1);
  });

  it("reveals display quantity, unit, unit price and the customer switch only from Customer display", () => {
    render();
    const toggle = Array.from(host.querySelectorAll("button")).find(
      (candidate) => (candidate.textContent ?? "").includes("Customer display")
    );
    if (toggle === undefined) throw new Error("no Customer display toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const secondRow = host.querySelector<HTMLElement>("[data-customer-display]");
    if (secondRow === null) throw new Error("no customer display row");
    expect(secondRow.hidden).toBe(true);

    act(() => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const opened = host.querySelector<HTMLElement>("[data-customer-display]");
    expect(opened?.hidden).toBe(false);
    expect(box("Aggregate line 1 display quantity").value).toBe("2");
    const unit = host.querySelector<HTMLSelectElement>(
      'select[aria-label="Aggregate line 1 display unit"]'
    );
    expect(unit?.value).toBe("Lot");
    expect(host.querySelector('[data-aggregate-unit-price="0"]')?.textContent).toBe("$140.00");
    const sw = host.querySelector<HTMLInputElement>(
      'input[type="checkbox"][aria-label="Show children to the customer for aggregate line 1"]'
    );
    expect(sw).not.toBeNull();
    expect(sw?.checked).toBe(false);
    expect(host.textContent).toContain("Show items to customer");
    expect(host.textContent).toContain(
      "Display only — it does not change what was ordered."
    );

    act(() => toggle.click());
    expect(host.querySelector<HTMLElement>("[data-customer-display]")?.hidden).toBe(true);
  });

  it("renders invalid childless aggregates with a red border and Ungroup to clear emphasis", () => {
    render({ invalid: true });
    const card = host.querySelector<HTMLElement>('[data-aggregate-header-card="0"]');
    expect(card?.getAttribute("data-invalid")).toBe("true");
    expect(card?.className).toContain("border-danger-300");
    expect(host.textContent).toContain("Ungroup to clear");
    expect(button("Ungroup Combined items")).not.toBeNull();

    render();
    expect(
      host.querySelector('[data-aggregate-header-card="0"]')?.getAttribute("data-invalid")
    ).toBeNull();
    expect(host.textContent).not.toContain("Ungroup to clear");
  });

  it("keeps existing onChange and onUngroup wiring working", () => {
    const { onChange, onUngroup } = render();
    const title = box("Aggregate line 1 title");
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    act(() => {
      setter?.call(title, "Site works");
      title.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith({ title: "Site works" });

    const qty = box("Aggregate line 1 display quantity");
    act(() => {
      setter?.call(qty, "2abc,5");
      qty.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith({ orderedQuantity: "2.5" });

    const unit = host.querySelector<HTMLSelectElement>(
      'select[aria-label="Aggregate line 1 display unit"]'
    );
    if (unit === null) throw new Error("no unit select");
    act(() => {
      unit.value = "Pc";
      unit.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith({ orderedUoM: "Pc" });

    act(() => box("Show children to the customer for aggregate line 1").click());
    expect(onChange).toHaveBeenLastCalledWith({ showChildrenToCustomer: true });

    act(() => button("Ungroup Combined items").click());
    expect(onUngroup).toHaveBeenCalledTimes(1);
  });

  it("shows an off-list stored unit and honest dashes for missing figures", () => {
    render({
      group: { ...GROUP, orderedUoM: "Box", title: "" },
      totalMinor: null,
      displayUnitPriceMinor: null,
    });
    const unit = host.querySelector<HTMLSelectElement>(
      'select[aria-label="Aggregate line 1 display unit"]'
    );
    expect(unit?.value).toBe("Box");
    expect(host.querySelector('[data-aggregate-total="0"]')?.textContent).toBe("—");
    expect(host.querySelector('[data-aggregate-unit-price="0"]')?.textContent).toBe("—");
    expect(button("Ungroup aggregate line 1")).not.toBeNull();
  });

  it("carries no cost, margin, variance or supplier text and no variance badge", () => {
    render();
    expect(host.textContent ?? "").not.toMatch(/cost|margin|variance|supplier/i);
    expect(host.querySelector("[data-variance-badge]")).toBeNull();
  });
});
