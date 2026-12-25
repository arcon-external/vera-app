// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrencyInfo } from "../format";
import type { PurchaseOrderAggregateGroupState } from "../purchaseOrder";
import { PurchaseOrderAggregateHeader } from "./PurchaseOrderAggregateHeader";
import { PO_LINE_GRID } from "./poLineGrid";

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
  Element.prototype.scrollIntoView = () => undefined;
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
  // #747: menu items render in a portal on document.body.
  const found = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (found === null) throw new Error(`no button labelled ${label}`);
  return found;
}

function mainRow(): HTMLElement {
  const found = host.querySelector<HTMLElement>("[data-aggregate-main-row]");
  if (found === null) throw new Error("no aggregate main row");
  return found;
}

function menuTrigger(): HTMLButtonElement {
  const trigger = host.querySelector<HTMLButtonElement>(
    'button[aria-haspopup="menu"]'
  );
  if (trigger === null) throw new Error("no aggregate menu trigger");
  return trigger;
}

function openMenu(): HTMLElement {
  act(() => menuTrigger().click());
  const menu = document.querySelector<HTMLElement>('[role="menu"]');
  if (menu === null) throw new Error("menu did not open");
  return menu;
}

function menuItems(): HTMLButtonElement[] {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
  );
}

function openCustomerDisplayPanel(): void {
  openMenu();
  const item = menuItems().find((candidate) =>
    (candidate.textContent ?? "").includes("Customer display")
  );
  if (item === undefined) throw new Error("no Customer display menu item");
  act(() => item.click());
}

describe("PurchaseOrderAggregateHeader compact grid redesign", () => {
  it("applies the shared PO line grid and lands every part in its column", () => {
    render();
    const row = mainRow();
    expect(row.className).toContain(PO_LINE_GRID);
    expect(row.className).toContain("@3xl:grid");

    const collapse = button("Collapse Combined items");
    // The chevron owns the lead column, where line rows show their number.
    expect(collapse.className).toContain("@3xl:col-start-1");
    expect(collapse.getAttribute("aria-expanded")).toBe("true");

    // Σ now marks the Aggregate chip itself rather than a column of its own.
    const sigma = host.querySelector<HTMLElement>("[data-aggregate-sigma]");
    expect(sigma?.textContent?.trim()).toBe("Σ");
    expect(sigma?.getAttribute("aria-hidden")).toBe("true");
    expect(sigma?.parentElement?.textContent).toContain("Aggregate");

    const title = box("Aggregate line 1 title");
    expect(title.value).toBe("Combined items");
    expect(title.closest("[data-aggregate-title-slot]")?.className).toContain(
      "@3xl:col-start-2"
    );
    expect(host.textContent).toContain("Aggregate");

    const summary = host.querySelector<HTMLElement>(
      '[data-aggregate-display-summary="0"]'
    );
    expect(summary?.textContent?.trim()).toBe("2 Lot × $140.00");
    // UoM → Unit price, right-aligned to the unit price figures, with the
    // item count beside it so the title keeps the description column.
    const summaryCell = summary?.parentElement;
    expect(summaryCell?.className).toContain("@3xl:col-start-3");
    expect(summaryCell?.className).toContain("@3xl:col-end-6");
    expect(summaryCell?.className).toContain("@3xl:justify-end");
    expect(summaryCell?.textContent).toContain("2 items");
    expect(summary?.className).toContain("tabular-nums");

    const total = host.querySelector<HTMLElement>(
      '[data-aggregate-total="0"]'
    );
    expect(total?.textContent).toBe("$280.00");
    expect(total?.className).toContain("@3xl:col-start-6");
    expect(total?.className).toContain("text-right");
    expect(total?.className).toContain("font-semibold");
    expect(total?.className).toContain("tabular-nums");
    expect(total?.className).toContain("whitespace-nowrap");
    expect(total?.className).toContain("tnum");

    expect(menuTrigger().closest('[class*="@3xl:col-start-7"]')).not.toBeNull();
    expect(
      host.querySelector('[data-aggregate-header-card="0"]')
    ).not.toBeNull();
    expect(host.querySelectorAll("select")).toHaveLength(0);
  });

  it("shows the item count caption and reveals the char counter only while focused", () => {
    render();
    expect(host.textContent).toContain("2 items");
    expect(host.textContent).not.toContain("14/500");

    const title = box("Aggregate line 1 title");
    act(() => title.focus());
    expect(host.textContent).toContain("14/500");

    act(() => title.blur());
    expect(host.textContent).not.toContain("14/500");

    render({ childCount: 1 });
    expect(host.textContent).toContain("1 item");
    expect(host.textContent).not.toContain("1 items");
  });

  it("renders the read-only customer-display summary only when quantity and unit exist", () => {
    render();
    const summary = () =>
      host.querySelector<HTMLElement>(
        '[data-aggregate-display-summary="0"]'
      )?.textContent ?? "";
    expect(summary()).toBe("2 Lot × $140.00");

    render({ group: { ...GROUP, orderedQuantity: "" } });
    expect(summary().trim()).toBe("");
    render({ group: { ...GROUP, orderedUoM: "" } });
    expect(summary().trim()).toBe("");
    render({ displayUnitPriceMinor: null });
    expect(summary()).toBe("2 Lot × —");
  });

  it("calls onToggleCollapsed from the header chevron and reflects collapsed state", () => {
    const onToggleCollapsed = vi.fn();
    render({ collapsed: true, onToggleCollapsed });
    const toggle = button("Expand Combined items");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    act(() => toggle.click());
    expect(onToggleCollapsed).toHaveBeenCalledTimes(1);
  });

  it("opens the customer display panel from the overflow menu with display quantity, unit and derived unit price", () => {
    render();
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.querySelectorAll('[role="menuitem"]')).toHaveLength(0);

    const trigger = menuTrigger();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    // The same three-dot glyph as every line row's menu.
    expect(trigger.querySelectorAll("svg circle")).toHaveLength(3);

    const secondRow = host.querySelector<HTMLElement>("[data-customer-display]");
    if (secondRow === null) throw new Error("no customer display row");
    expect(secondRow.hidden).toBe(true);

    openMenu();
    const menu = document.querySelector<HTMLElement>('[role="menu"]');
    if (menu === null) throw new Error("no open menu");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    // #747: every row menu is named "Actions for …"; its ⋯ trigger "More actions for …".
    expect(menu.getAttribute("aria-label")).toBe("Actions for Combined items");
    const labels = menuItems().map((item) => item.textContent?.trim());
    expect(labels).toEqual(["Customer display…", "Ungroup"]);

    act(() => menuItems()[0].click());
    expect(document.querySelector('[role="menu"]')).toBeNull();
    const opened = host.querySelector<HTMLElement>("[data-customer-display]");
    expect(opened?.hidden).toBe(false);
    expect(box("Aggregate line 1 display quantity").value).toBe("2");
    const unitTrigger = button("Aggregate line 1 display unit");
    expect(unitTrigger.getAttribute("aria-haspopup")).toBe("listbox");
    expect(unitTrigger.textContent).toContain("Lot");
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

    openCustomerDisplayPanel();
    expect(host.querySelector<HTMLElement>("[data-customer-display]")?.hidden).toBe(true);
  });

  it("closes the overflow menu on Escape and returns focus to the trigger", () => {
    render();
    const trigger = menuTrigger();
    openMenu();
    expect(document.activeElement).toBe(menuItems()[0]);

    act(() => {
      menuItems()[0].dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("moves between menu items with arrow keys and closes on Tab", () => {
    render();
    const trigger = menuTrigger();
    openMenu();
    const items = menuItems();
    expect(document.activeElement).toBe(items[0]);
    act(() => {
      items[0].dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })
      );
    });
    expect(document.activeElement).toBe(items[1]);
    act(() => {
      items[1].dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })
      );
    });
    expect(document.activeElement).toBe(items[0]);
    act(() => {
      items[0].dispatchEvent(
        new KeyboardEvent("keydown", { key: "Tab", bubbles: true })
      );
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    // #747: the shared row menu returns focus to ⋯ on Tab, as on Esc.
    expect(document.activeElement).toBe(trigger);
  });

  it("closes the overflow menu when clicking outside", () => {
    render();
    openMenu();
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    act(() => {
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it("renders invalid childless aggregates with a red border and Ungroup to clear emphasis", () => {
    render({ invalid: true });
    const card = host.querySelector<HTMLElement>('[data-aggregate-header-card="0"]');
    expect(card?.getAttribute("data-invalid")).toBe("true");
    expect(card?.className).toContain("border-danger-300");
    expect(host.textContent).toContain("Ungroup to clear");
    openMenu();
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

    openCustomerDisplayPanel();
    const qty = box("Aggregate line 1 display quantity");
    act(() => {
      setter?.call(qty, "2abc,5");
      qty.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith({ orderedQuantity: "2.5" });

    act(() => button("Aggregate line 1 display unit").click());
    const options = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="option"]')
    );
    const pc = options.find((option) => (option.textContent ?? "").trim() === "Pc");
    if (pc === undefined) throw new Error("no Pc unit option");
    act(() => pc.click());
    expect(onChange).toHaveBeenLastCalledWith({ orderedUoM: "Pc" });

    act(() => box("Show children to the customer for aggregate line 1").click());
    expect(onChange).toHaveBeenLastCalledWith({ showChildrenToCustomer: true });

    openMenu();
    act(() => button("Ungroup Combined items").click());
    expect(onUngroup).toHaveBeenCalledTimes(1);
  });

  it("shows an off-list stored unit and honest dashes for missing figures", () => {
    render({
      group: { ...GROUP, orderedUoM: "Box", title: "" },
      totalMinor: null,
      displayUnitPriceMinor: null,
    });
    openCustomerDisplayPanel();
    expect(button("Aggregate line 1 display unit").textContent).toContain("Box");
    expect(host.querySelector('[data-aggregate-total="0"]')?.textContent).toBe("—");
    expect(host.querySelector('[data-aggregate-unit-price="0"]')?.textContent).toBe("—");
    openMenu();
    expect(button("Ungroup aggregate line 1")).not.toBeNull();
  });

  it("carries no cost, margin, variance or supplier text and no variance badge", () => {
    render();
    expect(host.textContent ?? "").not.toMatch(/cost|margin|variance|supplier/i);
    expect(host.querySelector("[data-variance-badge]")).toBeNull();
  });
});

// #747: the aggregate header's ⋯ is the shared row menu, so a split line or
// aggregate that sits last in the document opens its menu above the page,
// flipped upward, instead of in-flow where the page edge clips it.
describe("PurchaseOrderAggregateHeader shared row menu (#747)", () => {
  it("renders the menu in a portal on document.body, outside the header", () => {
    render();
    const menu = openMenu();
    expect(host.contains(menu)).toBe(false);
    expect(menu.parentElement).toBe(document.body);
    expect(menu.hasAttribute("data-row-menu")).toBe(true);
  });

  it("flips upward when the header sits at the bottom of the viewport", () => {
    render();
    vi.spyOn(menuTrigger(), "getBoundingClientRect").mockReturnValue({
      top: 740, bottom: 772, left: 900, right: 932, width: 32, height: 32, x: 900, y: 740,
      toJSON: () => ({}),
    } as DOMRect);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(90);
    const menu = openMenu();
    expect(menu.getAttribute("data-placement")).toBe("top");
    expect(parseFloat(menu.style.top)).toBeLessThan(740);
  });

  it("focuses the first item once placed and closes on Esc wherever focus is", () => {
    const realFocus = HTMLElement.prototype.focus;
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (
      this: HTMLElement,
      options?: FocusOptions
    ) {
      const menu = this.closest<HTMLElement>("[data-row-menu]");
      if (menu !== null && menu.style.visibility === "hidden") return;
      realFocus.call(this, options);
    });
    render();
    const trigger = menuTrigger();
    openMenu();
    expect(document.activeElement).toBe(menuItems()[0]);
    act(() => trigger.focus());
    act(() => {
      trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("a scroll closes it, as every row menu does", () => {
    render();
    openMenu();
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });
});
