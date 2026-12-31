import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorItem, EditorSubItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";
import { QUOTE_LINE_GRID } from "./quoteLineGrid";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => {};

function line(overrides: Partial<EditorItem> = {}): EditorItem {
  return {
    key: 0,
    no: 1,
    description: "Cable tray",
    bullets: [],
    qty: "24",
    uom: "Lot",
    unitPrice: "185000",
    marginEnabled: true,
    marginPercent: "20",
    discountEnabled: false,
    discountPercent: "0",
    subItems: [],
    showSubPrices: false,
    ...overrides,
  };
}

function sub(overrides: Partial<EditorSubItem> = {}): EditorSubItem {
  return {
    id: 1,
    no: 1,
    description: "Enclosure",
    qty: "1",
    uom: "Pc",
    unitCost: "18750000",
    marginEnabled: true,
    marginPercent: "18",
    discountEnabled: false,
    discountPercent: "0",
    bullets: [],
    ...overrides,
  };
}

type Props = Partial<Parameters<typeof ItemEditor>[0]>;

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

function mount(props: Props = {}): void {
  act(() =>
    root.render(
      <ItemEditor
        items={[line()]}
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
        {...props}
      />
    )
  );
}

function labelled<T extends HTMLElement = HTMLElement>(label: string): T {
  const found = document.querySelector<T>(`[aria-label="${label}"]`);
  if (found === null) throw new Error(`no control labelled ${label}`);
  return found;
}

function openMenu(rowLabel: string): HTMLElement {
  act(() => labelled<HTMLButtonElement>(`Actions for ${rowLabel}`).click());
  const menu = document.querySelector<HTMLElement>('[role="menu"]');
  if (menu === null) throw new Error("menu did not open");
  return menu;
}

function menuItem(menu: HTMLElement, text: string): HTMLButtonElement {
  const found = Array.from(
    menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
  ).find((item) => item.textContent?.trim() === text);
  if (found === undefined) throw new Error(`no menu item ${text}`);
  return found;
}

function rowOf(label: string): HTMLElement {
  const row = labelled(label).closest<HTMLElement>("[data-quote-line]");
  if (row === null) throw new Error(`no row around ${label}`);
  return row;
}

describe("quotation line grid (#735)", () => {
  it("lays the header, every line and every sub-item on the one template", () => {
    mount({
      items: [line(), line({ key: 1, no: 2, unitPrice: "", subItems: [sub()] })],
    });
    const header = host.querySelector<HTMLElement>("[data-quote-line-header]");
    expect(header?.className).toContain(QUOTE_LINE_GRID);
    expect(header?.textContent).toBe(
      "#UoMQtyUnit costMarginDiscountSells for"
    );
    expect(rowOf("Description for line 1").className).toContain(QUOTE_LINE_GRID);
    const subRow = labelled("Description for sub-item 1 of line 2").closest(
      "[data-quote-sub-row]"
    );
    expect(subRow?.className).toContain(QUOTE_LINE_GRID);
    const column = (label: string) =>
      labelled(label).closest<HTMLElement>(".min-w-0")?.className ?? "";
    expect(column("Unit price for line 1")).toContain("@3xl:col-start-4");
    expect(column("Unit cost for sub-item 1 of line 2")).toContain("@3xl:col-start-4");
  });

  it("shows the sell total in a neutral readout box and reveals profit and sell unit on focus", () => {
    mount();
    const row = rowOf("Description for line 1");
    expect(row.textContent).not.toContain("+Rp888.000");
    const sells = row.querySelector<HTMLElement>("[data-quote-sells-for]");
    expect(sells?.textContent).toBe("Rp5.328.000");
    expect(row.hasAttribute("data-below-cost")).toBe(false);
    expect(row.querySelector("[data-quote-was]")).toBeNull();
    act(() => sells?.focus());
    const card = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]');
    expect(card?.textContent).toContain("Sell unit");
    expect(card?.textContent).toContain("Rp222.000");
    expect(card?.textContent).toContain("+Rp888.000");
  });

  it("marks a row discounted below cost and moves discount breakdown and loss profit into popovers", () => {
    mount({
      items: [
        line({
          qty: "16",
          unitPrice: "275000",
          marginPercent: "15",
          discountEnabled: true,
          discountPercent: "20",
        }),
      ],
    });
    const row = rowOf("Description for line 1");
    expect(row.hasAttribute("data-below-cost")).toBe(true);
    expect(row.className).toContain("bg-danger-50/50");
    expect(row.querySelector("[data-quote-was]")).toBeNull();
    const sells = row.querySelector<HTMLElement>("[data-quote-sells-for]");
    expect(sells?.textContent).toBe("Rp4.048.000");
    expect(sells?.className).not.toContain("danger");
    expect(sells?.className).not.toContain("success");
    act(() => sells?.focus());
    const sellsCard = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]');
    expect(sellsCard?.textContent).toContain("−Rp352.000");
    const discountInput = labelled<HTMLInputElement>("Discount percentage for line 1");
    act(() => discountInput.focus());
    const discountCard = row.querySelector<HTMLElement>('[data-line-detail-card="discount"]');
    expect(discountCard?.textContent).toContain("List total (16 Lot)");
    expect(discountCard?.textContent).toContain("Rp5.060.000");
    expect(discountCard?.textContent).toContain("After discount");
    expect(discountCard?.textContent).toContain("Rp4.048.000");
  });

  it("shows break-even in the sells-for popover instead of +Rp0 when a line makes no profit", () => {
    mount({ items: [line({ marginEnabled: false })] });
    const row = rowOf("Description for line 1");
    expect(row.textContent).not.toContain("Rp0");
    const sells = row.querySelector<HTMLElement>("[data-quote-sells-for]");
    act(() => sells?.focus());
    const card = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]');
    expect(card?.textContent).toContain("Rp0 · Break-even");
  });

  it("splits a line from the row menu by the old action name", () => {
    const onEnableSubItems = vi.fn();
    mount({ onEnableSubItems });
    const menu = openMenu("line 1");
    const split = menuItem(menu, "Split into sub-items");
    expect(split.getAttribute("title")).toContain("quantity 1");
    act(() => split.click());
    expect(onEnableSubItems).toHaveBeenCalledWith(0);
  });

  it("opens the menu from the keyboard and Escape returns to the trigger", () => {
    mount();
    const trigger = labelled<HTMLButtonElement>("Actions for line 1");
    act(() => trigger.focus());
    act(() => {
      trigger.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
      );
    });
    const menu = document.querySelector<HTMLElement>('[role="menu"]');
    expect(menu).not.toBeNull();
    expect(document.activeElement?.textContent).toBe("Add description line");
    act(() => {
      (document.activeElement as HTMLElement).dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
      );
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("warns on the Delete item before a bought line is deleted", () => {
    const onRemoveItem = vi.fn();
    mount({
      items: [line(), line({ key: 1, no: 2 })],
      boughtQuantities: new Map([["1:0", 20000]]),
      onRemoveItem,
    });
    const menu = openMenu("line 1");
    const remove = labelled<HTMLButtonElement>("Delete line 1");
    expect(menu.contains(remove)).toBe(true);
    expect(remove.getAttribute("title")).toContain("Delete line 1 — Bought 2");
    expect(remove.getAttribute("title")).toContain("keeps its number");
    act(() => remove.click());
    expect(onRemoveItem).toHaveBeenCalledWith(0);
  });

  it("gives the description the full card width when the row stacks", () => {
    mount({ items: [line({ subItems: [sub()], unitPrice: "" })] });
    for (const label of ["Description for line 1", "Description for sub-item 1 of line 1"]) {
      const cell = labelled(label).parentElement as HTMLElement;
      expect(cell.className).toContain("order-last");
      expect(cell.className).toContain("basis-full");
      expect(cell.className).toContain("@3xl:order-none");
      expect(cell.parentElement?.className).toContain("flex-wrap");
      const kids = Array.from(cell.parentElement?.children ?? []);
      expect(kids.indexOf(cell)).toBe(1);
      expect(kids[2]?.className).toContain("ml-auto");
    }
  });

  it("#747: renders the open menu on document.body, so no later row can paint over it", () => {
    mount({ items: [line(), line({ key: 1, no: 2 })] });
    const row = rowOf("Description for line 1");
    const menu = openMenu("line 1");
    expect(row.contains(menu)).toBe(false);
    expect(menu.parentElement).toBe(document.body);
    expect(menu.className).toContain("fixed");
    expect(menu.className).toContain("z-50");
  });

  it("cannot remove the only line", () => {
    mount();
    openMenu("line 1");
    expect(labelled<HTMLButtonElement>("Delete line 1").disabled).toBe(true);
  });

  it("adds a description line from the menu, opening the panel, and from the panel", () => {
    const onAddBullet = vi.fn();
    mount({ onAddBullet });
    expect(host.textContent).not.toContain("Add description line");
    const menu = openMenu("line 1");
    act(() => menuItem(menu, "Add description line").click());
    expect(onAddBullet).toHaveBeenCalledWith(0);
    onAddBullet.mockClear();
    const add = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Add description line"
    );
    if (add === undefined) throw new Error("no add description line button");
    act(() => add.click());
    expect(onAddBullet).toHaveBeenCalledWith(0);
  });

  it("keeps existing description lines editable under the line", () => {
    mount({ items: [line({ bullets: ["Site survey"] })] });
    expect(
      labelled<HTMLTextAreaElement>("Description line 1 for line 1").value
    ).toBe("Site survey");
    expect(labelled("Delete description line 1 for line 1")).toBeTruthy();
  });

  it("still pastes multiple Excel lines through the description", () => {
    const onPasteItems = vi.fn();
    mount({ onPasteItems });
    const description = labelled<HTMLInputElement>("Description for line 1");
    act(() => {
      description.dispatchEvent(new Event("paste", { bubbles: true, cancelable: true }));
    });
    expect(onPasteItems).toHaveBeenCalledTimes(1);
    expect(onPasteItems.mock.calls[0][0]).toBe(0);
  });
});

describe("quotation descriptions wrap (#739)", () => {
  const long = "Supply and install ".repeat(11).trim();

  it("renders the line, split-parent and sub-item descriptions as wrapping fields with no tooltip", () => {
    mount({
      items: [
        line({ description: long }),
        line({ key: 1, no: 2, unitPrice: "", description: long, subItems: [sub({ description: long })] }),
      ],
    });
    for (const label of [
      "Description for line 1",
      "Description for line 2",
      "Description for sub-item 1 of line 2",
    ]) {
      const el = labelled(label);
      expect(el.tagName).toBe("TEXTAREA");
      expect(el.getAttribute("rows")).toBe("1");
      expect((el as HTMLTextAreaElement).value).toBe(long);
      expect(el.hasAttribute("title")).toBe(false);
    }
  });

  it("never lets Enter or Shift+Enter insert a line break, even on the last row", () => {
    mount({ items: [line(), line({ key: 1, no: 2 })] });
    const last = labelled("Description for line 2");
    for (const inputType of ["insertLineBreak", "insertParagraph"]) {
      const event = new InputEvent("beforeinput", { inputType, bubbles: true, cancelable: true });
      act(() => {
        last.dispatchEvent(event);
      });
      expect(event.defaultPrevented).toBe(true);
    }
  });

  it("hands the editor a value with any typed or pasted line break removed", () => {
    const onChange = vi.fn();
    mount({ onChange });
    const el = labelled<HTMLTextAreaElement>("Description for line 1");
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    act(() => {
      setter?.call(el, "Cable\ntray");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith(0, "description", "Cabletray");
  });

  it("selects the description text when the grid walks onto it", () => {
    mount({ items: [line(), line({ key: 1, no: 2 })] });
    const qty = labelled("Quantity for line 1");
    act(() => labelled<HTMLTextAreaElement>("Description for line 1").focus());
    act(() => {
      labelled("Description for line 1").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
      );
    });
    const next = labelled<HTMLTextAreaElement>("Description for line 2");
    expect(document.activeElement).toBe(next);
    expect(next.selectionStart).toBe(0);
    expect(next.selectionEnd).toBe(next.value.length);
    expect(qty).toBeTruthy();
  });
});

describe("quotation split line on the grid (#735)", () => {
  const split = () =>
    line({
      key: 3,
      no: 4,
      description: "Main distribution panel",
      unitPrice: "",
      showSubPrices: true,
      subItems: [
        sub(),
        sub({
          id: 2,
          no: 2,
          description: "Breaker",
          unitCost: "42300000",
          marginPercent: "12",
          discountEnabled: true,
          discountPercent: "5",
          bullets: ["Motorised operator"],
        }),
      ],
    });

  it("summarises the sub-items: count, customer-copy switch, overall margin chip, total and popover profit", () => {
    const onChange = vi.fn();
    mount({ items: [split()], onChange });
    const row = rowOf("Description for line 1");
    expect(row.textContent).toContain("2 sub-items");
    expect(row.textContent).toContain("≈10% overall");
    expect(row.textContent).toContain("Rp67.132.200");
    const sells = row.querySelector<HTMLElement>("[data-quote-sells-for]");
    act(() => sells?.focus());
    const card = row.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]');
    expect(card?.textContent).toContain("+Rp6.082.200");
    const show = labelled<HTMLButtonElement>(
      "Show sub-item prices to the customer on line 1"
    );
    expect(show.getAttribute("aria-checked")).toBe("true");
    act(() => show.click());
    expect(onChange).toHaveBeenCalledWith(3, "showSubPrices", false);
  });

  it("numbers sub-items N.M and prices each one in the line's columns", () => {
    mount({ items: [line(), split()] });
    const subRow = labelled("Description for sub-item 2 of line 2").closest<HTMLElement>(
      "[data-quote-sub-row]"
    );
    expect(subRow?.textContent).toContain("2.2");
    expect(subRow?.textContent).toContain("Rp45.007.200");
    expect(subRow?.querySelector("[data-quote-was]")).toBeNull();
    const sells = subRow?.querySelector<HTMLElement>("[data-quote-sells-for]");
    act(() => sells?.focus());
    const sellsCard = subRow?.querySelector<HTMLElement>('[data-line-detail-card="sellsFor"]');
    expect(sellsCard?.textContent).toContain("+Rp2.707.200");
    const discountInput = labelled<HTMLInputElement>("Discount percentage for sub-item 2 of line 2");
    act(() => discountInput.focus());
    const discountCard = subRow?.querySelector<HTMLElement>('[data-line-detail-card="discount"]');
    expect(discountCard?.textContent).toContain("Rp47.376.000");
    expect(
      labelled<HTMLTextAreaElement>("Sub-sub-item 1 for sub-item 2 of line 2").value
    ).toBe("Motorised operator");
  });

  it("collapses the sub-items from the count chip", () => {
    mount({ items: [split()] });
    const chip = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) => button.textContent === "2 sub-items"
    );
    if (chip === undefined) throw new Error("no sub-item count chip");
    expect(chip.getAttribute("aria-expanded")).toBe("true");
    act(() => chip.click());
    expect(host.querySelector('[aria-label="Description for sub-item 1 of line 1"]')).toBeNull();
  });

  it("moves, adds sub-sub-items to and deletes a sub-item from its menu", () => {
    const onMoveSubRow = vi.fn();
    const onAddSubBullet = vi.fn();
    const onRemoveSubRow = vi.fn();
    mount({ items: [split()], onMoveSubRow, onAddSubBullet, onRemoveSubRow });
    openMenu("sub-item 1 of line 1");
    expect(labelled<HTMLButtonElement>("Move sub-item 1 of line 1 up").disabled).toBe(true);
    act(() => labelled<HTMLButtonElement>("Move sub-item 1 of line 1 down").click());
    expect(onMoveSubRow).toHaveBeenCalledWith(3, 1, 1);
    const subMenu = openMenu("sub-item 1 of line 1");
    act(() => menuItem(subMenu, "Add sub-sub-item").click());
    expect(onAddSubBullet).toHaveBeenCalledWith(3, 1);
    openMenu("sub-item 1 of line 1");
    act(() => labelled<HTMLButtonElement>("Delete sub-item 1 of line 1").click());
    expect(onRemoveSubRow).toHaveBeenCalledWith(3, 1);
  });

  it("converts back and deletes the split line from its menu", () => {
    const onDisableSubItems = vi.fn();
    mount({ items: [split(), line({ key: 5, no: 6 })], onDisableSubItems });
    const menu = openMenu("line 1");
    expect(labelled("Delete split line 1").getAttribute("title")).toBe(
      "Delete split line 1 and all its sub-items"
    );
    act(() => menuItem(menu, "Convert back to a plain line").click());
    expect(onDisableSubItems).toHaveBeenCalledWith(3);
  });

  it("adds a sub-item and still pastes sub-item rows from Excel", () => {
    const onAddSubRow = vi.fn();
    const onPasteSubRows = vi.fn();
    mount({ items: [split()], onAddSubRow, onPasteSubRows });
    const add = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Add sub-item"
    );
    if (add === undefined) throw new Error("no Add sub-item");
    act(() => add.click());
    expect(onAddSubRow).toHaveBeenCalledWith(3);
    const paste = labelled<HTMLTextAreaElement>("Paste sub-item rows for line 1");
    act(() => {
      paste.dispatchEvent(new Event("paste", { bubbles: true, cancelable: true }));
    });
    expect(onPasteSubRows).toHaveBeenCalledTimes(1);
  });
});
