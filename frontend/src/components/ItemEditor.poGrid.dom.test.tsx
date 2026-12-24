// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorItem, EditorSubItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";
import { PO_LINE_GRID } from "./poLineGrid";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const UOMS = [
  { value: "Lot", label: "Lot" },
  { value: "Set", label: "Set" },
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

function editorSub(overrides: Partial<EditorSubItem> = {}): EditorSubItem {
  return {
    id: 11,
    no: 1,
    description: "Pump",
    qty: "2",
    uom: "Set",
    unitCost: "4600000",
    marginEnabled: false,
    marginPercent: "0",
    discountEnabled: false,
    discountPercent: "0",
    bullets: [],
    ...overrides,
  };
}

function splitItem(): EditorItem {
  return editorItem({
    key: 1,
    no: 2,
    description: "Split supply package",
    qty: "1",
    uom: "Lot",
    unitPrice: "",
    subItems: [
      editorSub({ id: 11, no: 1, description: "Pumps" }),
      editorSub({
        id: 12,
        no: 2,
        description: "Controls",
        bullets: ["Panel", "Wiring"],
      }),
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
        onAddSubBullet={noop}
        onRemoveSubBullet={noop}
        onSubBulletChange={noop}
        mode="purchase-order"
        {...props}
      />
    )
  );
}

function button(label: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no button labelled ${label}`);
  return found;
}

function menuItemText(text: string): HTMLButtonElement {
  const menu = document.querySelector<HTMLElement>('[role="menu"]');
  if (menu === null) throw new Error("no open row menu");
  const found = Array.from(
    menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
  ).find((candidate) => candidate.textContent?.trim() === text);
  if (found === undefined) throw new Error(`no menu item saying ${text}`);
  return found;
}

function openRowMenu(rowLabel: string): HTMLElement {
  const trigger = button(`More actions for ${rowLabel}`);
  act(() => trigger.click());
  const menu = document.querySelector<HTMLElement>('[role="menu"]');
  if (menu === null) throw new Error(`no menu for ${rowLabel}`);
  return menu;
}

function keyDown(target: Element, key: string): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
    );
  });
}

describe("PO descriptions wrap (#739)", () => {
  const long = "Centrifugal pump with stainless impeller ".repeat(5).trim();

  it("renders the line and sub-item descriptions as wrapping fields with no tooltip", () => {
    const split = splitItem();
    split.description = long;
    split.subItems[0].description = long;
    mount({ items: [editorItem({ description: long }), split] });
    for (const label of [
      "Description for line 1",
      "Description for line 2",
      "Description for sub-item 1 of line 2",
    ]) {
      const el = document.querySelector<HTMLElement>(`[aria-label="${label}"]`);
      expect(el?.tagName).toBe("TEXTAREA");
      expect(el?.getAttribute("rows")).toBe("1");
      expect((el as HTMLTextAreaElement).value).toBe(long);
      expect(el?.hasAttribute("title")).toBe(false);
    }
  });

  it("gives the description the full card width when the row stacks", () => {
    // Below 48rem a wrapped description beside the number and ⋯ would be a
    // narrow column many lines tall; like the quotation rows it takes the
    // full width under them. DOM (and Tab) order stays number, field, menu.
    mount({ items: [editorItem(), splitItem()] });
    for (const label of ["Description for line 1", "Description for sub-item 1 of line 2"]) {
      const cell = document.querySelector<HTMLElement>(`[aria-label="${label}"]`)
        ?.parentElement as HTMLElement;
      expect(cell.className).toContain("order-last");
      expect(cell.className).toContain("basis-full");
      expect(cell.className).toContain("@3xl:order-none");
      expect(cell.parentElement?.className).toContain("flex-wrap");
      const kids = Array.from(cell.parentElement?.children ?? []);
      expect(kids.indexOf(cell)).toBe(1);
      expect(kids[2]?.className).toContain("ml-auto");
    }
  });

  it("cancels a line break typed into a sub-item description", () => {
    mount({ items: [editorItem(), splitItem()] });
    const el = document.querySelector<HTMLElement>(
      '[aria-label="Description for sub-item 1 of line 2"]'
    );
    expect(el).not.toBeNull();
    const event = new InputEvent("beforeinput", {
      inputType: "insertLineBreak",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      el?.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
  });
});

describe("PO line grid header", () => {
  it("renders one plain aria-hidden header row in PO mode with the column names", () => {
    mount();
    const headers = host.querySelectorAll<HTMLElement>("[data-po-line-header]");
    expect(headers).toHaveLength(1);
    const header = headers[0];
    expect(header.getAttribute("aria-hidden")).toBe("true");
    expect(header.getAttribute("role")).toBeNull();
    expect(header.className).toContain("@3xl:grid");
    expect(header.textContent).toContain("#");
    expect(header.textContent).toContain("Description");
    expect(header.textContent).toContain("UoM");
    expect(header.textContent).toContain("Qty");
    expect(header.textContent).toContain("Unit price");
    expect(header.textContent).toContain("Total");
  });

  it("is absent in quotation mode, and the row grid template is applied to PO rows", () => {
    mount({ mode: "quotation" });
    expect(host.querySelector("[data-po-line-header]")).toBeNull();
    // #735: the quotation has its own two-tier grid and header (with a row
    // menu of its own), never the PO's.
    expect(host.querySelector("[data-quote-line-header]")).not.toBeNull();
    expect(host.querySelector("[data-po-line-editor]")).toBeNull();

    mount({
      items: [editorItem({ key: 0 })],
      aggregateKeyOf: (item) => (item.key === 0 ? "" : "x"),
      renderAggregateHeader: () => null,
    });
    const row = host.querySelector<HTMLElement>('[data-item-key="0"]');
    expect(row?.className).toContain("@3xl:grid");
    expect(row?.className).toContain(PO_LINE_GRID);
  });
});

describe("PO line row menu", () => {
  it("opens from a click and exposes Description lines, Split and Remove with the old callback names", () => {
    const onEnableSubItems = vi.fn();
    const onRemoveItem = vi.fn();
    mount({ onEnableSubItems, onRemoveItem, allowEmpty: true });
    const trigger = button("More actions for line 1");
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    const menu = openRowMenu("line 1");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.getAttribute("aria-controls")).toBe(menu.id);
    expect(menuItemText("Description lines")).toBeTruthy();
    expect(button("Remove line 1")).toBeTruthy();

    act(() => menuItemText("Split into sub-items").click());
    expect(onEnableSubItems).toHaveBeenCalledWith(0);
    expect(document.querySelector('[role="menu"]')).toBeNull();

    openRowMenu("line 1");
    act(() => button("Remove line 1").click());
    expect(onRemoveItem).toHaveBeenCalledWith(0);
  });

  it("keeps the split line's Remove split line accessible name in the row menu", () => {
    mount({ items: [splitItem()] });
    openRowMenu("line 1");
    expect(button("Remove split line 1")).toBeTruthy();
    expect(
      document.querySelector('button[aria-label="Remove line 1"]')
    ).toBeNull();
  });

  it("toggles the description lines panel from the Description lines menu item", () => {
    const onAddBullet = vi.fn();
    mount({
      items: [editorItem({ bullets: ["Existing detail"] })],
      onAddBullet,
    });
    expect(host.querySelector('textarea[aria-label^="Description line"]')).not.toBeNull();
    openRowMenu("line 1");
    act(() => menuItemText("Description lines").click());
    expect(host.querySelector('textarea[aria-label^="Description line"]')).toBeNull();
    openRowMenu("line 1");
    act(() => menuItemText("Description lines").click());
    expect(host.querySelector('textarea[aria-label^="Description line"]')).not.toBeNull();
  });

  it("opens on Enter, moves with arrow keys, and Escape closes and refocuses the trigger", () => {
    mount();
    const trigger = button("More actions for line 1");
    trigger.focus();
    keyDown(trigger, "Enter");
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    const first = document.activeElement as HTMLElement;
    expect(first.getAttribute("role")).toBe("menuitem");
    expect(first.textContent?.trim()).toBe("Description lines");

    keyDown(first, "ArrowDown");
    expect((document.activeElement as HTMLElement).textContent?.trim()).toBe(
      "Split into sub-items"
    );
    keyDown(document.activeElement as Element, "ArrowUp");
    expect((document.activeElement as HTMLElement).textContent?.trim()).toBe(
      "Description lines"
    );
    keyDown(document.activeElement as Element, "Escape");
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    keyDown(trigger, " ");
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
  });

  it("closes on an outside pointer press", () => {
    mount();
    openRowMenu("line 1");
    act(() => {
      document.body.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true })
      );
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it("keeps the bought warning on the Remove menu item in PO mode", () => {
    mount({
      items: [editorItem()],
      boughtQuantities: new Map([["1:0", 20000]]),
      allowEmpty: true,
    });
    openRowMenu("line 1");
    const remove = button("Remove line 1");
    expect(remove.title).toContain("Remove line 1 — Bought 2");
    expect(remove.title).toContain("keeps its number");
  });
});

describe("PO split line and sub-item grid rows", () => {
  it("renders sub-item rows with their own menu, shared inputs and detail lines", () => {
    const onMoveSubRow = vi.fn();
    const onRemoveSubRow = vi.fn();
    mount({
      items: [splitItem()],
      onMoveSubRow,
      onRemoveSubRow,
    });
    expect(button("More actions for line 1")).toBeTruthy();
    expect(button("More actions for sub-item 1 of line 1")).toBeTruthy();
    expect(button("More actions for sub-item 2 of line 1")).toBeTruthy();
    expect(
      host.querySelector('[aria-label="Description for sub-item 1 of line 1"]')
    ).not.toBeNull();
    expect(
      host.querySelector('[aria-label="Description for sub-item 2 of line 1"]')
    ).not.toBeNull();
    expect(
      host.querySelector('textarea[aria-label="Sub-sub-item 1 for sub-item 2 of line 1"]')
    ).not.toBeNull();
    const subRows = Array.from(
      host.querySelectorAll<HTMLElement>("[data-po-sub-row]")
    );
    expect(subRows).toHaveLength(2);
    for (const subRow of subRows) {
      expect(subRow.className).toContain("@3xl:grid");
      expect(subRow.className).toContain(PO_LINE_GRID);
    }
    // The old sub-item panel banner is replaced by the tree itself.
    expect(host.textContent).not.toContain("Sub-items: priced individually");

    openRowMenu("sub-item 2 of line 1");
    expect(button("Move sub-item 2 of line 1 up").disabled).toBe(false);
    expect(button("Move sub-item 2 of line 1 down").disabled).toBe(true);
    act(() => button("Move sub-item 2 of line 1 up").click());
    expect(onMoveSubRow).toHaveBeenCalledWith(1, 12, -1);

    openRowMenu("sub-item 1 of line 1");
    act(() => button("Remove sub-item 1 of line 1").click());
    expect(onRemoveSubRow).toHaveBeenCalledWith(1, 11);
  });

  it("Add detail line adds a bullet and focuses the new detail input", () => {
    function Harness() {
      const [items, setItems] = useState<EditorItem[]>([splitItem()]);
      const addBullet = (key: number, subId: number) =>
        setItems((current) =>
          current.map((item) =>
            item.key === key
              ? {
                  ...item,
                  subItems: item.subItems.map((sub) =>
                    sub.id === subId
                      ? { ...sub, bullets: [...sub.bullets, ""] }
                      : sub
                  ),
                }
              : item
          )
        );
      return (
        <ItemEditor
          items={items}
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
          onAddSubBullet={addBullet}
          onRemoveSubBullet={noop}
          onSubBulletChange={noop}
            mode="purchase-order"
        />
      );
    }
    act(() => root.render(<Harness />));
    openRowMenu("sub-item 2 of line 1");
    act(() => menuItemText("Add detail line").click());
    expect(
      document.activeElement?.getAttribute("aria-label")
    ).toBe("Sub-sub-item 3 for sub-item 2 of line 1");
  });

  it("shows the PO paste row only while the sub-item list is focused within", () => {
    mount({ items: [splitItem()], onPasteSubRows: noop });
    expect(
      host.querySelector('textarea[aria-label="Paste sub-item rows for line 1"]')
    ).toBeNull();
    const subInput = host.querySelector<HTMLTextAreaElement>(
      '[aria-label="Description for sub-item 1 of line 1"]'
    );
    if (subInput === null) throw new Error("no sub-item description");
    act(() => subInput.focus());
    const paste = host.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Paste sub-item rows for line 1"]'
    );
    expect(paste).not.toBeNull();
    expect(paste?.placeholder).toBe(
      "Or paste rows from Excel: description, qty, UoM, unit price"
    );
    act(() => subInput.blur());
    expect(
      host.querySelector('textarea[aria-label="Paste sub-item rows for line 1"]')
    ).toBeNull();
  });

  it("renders the visible narrow captions in the row markup and hides them at the grid breakpoint", () => {
    mount({ items: [editorItem()] });
    const row = host.querySelector<HTMLElement>('[data-item-key="0"]');
    expect(row?.textContent).toContain("UoM");
    expect(row?.textContent).toContain("Qty");
    expect(row?.textContent).toContain("Unit price");
    expect(row?.textContent).toContain("Total");
    const caption = Array.from(row?.querySelectorAll("span") ?? []).find(
      (node) => node.textContent === "Unit price"
    );
    expect(caption?.className).toContain("@3xl:sr-only");
  });
});

describe("PO line grid composition (#722 rc4)", () => {
  it("shares one lead cell between the row number and the selection checkbox", () => {
    mount({
      items: [editorItem({ key: 0 }), editorItem({ key: 1, no: 2 })],
      selectedItemKeys: new Set<number>(),
      onItemSelect: noop,
    });
    const rail = host
      .querySelector('[data-item-key="1"]')
      ?.querySelector<HTMLElement>("[data-selection-rail]");
    if (rail === null || rail === undefined) throw new Error("no lead cell");
    expect(rail.className).toContain("@3xl:col-start-1");
    expect(rail.querySelector('input[aria-label="Select line 2"]')).not.toBeNull();
    // Unpadded, so line 2 and sub-item 2.1 read in one numbering system.
    expect(rail.querySelector("[data-po-row-number]")?.textContent).toBe("2");
    expect(
      rail.querySelector("[data-po-row-number]")?.className
    ).toContain("group-hover/row:invisible");
  });

  it("numbers sub-items N.M in the lead column and keeps the split parent's money columns empty", () => {
    mount({ items: [splitItem()] });
    const numbers = Array.from(
      host.querySelectorAll("[data-po-row-number]")
    ).map((node) => node.textContent);
    expect(numbers).toEqual(["1", "1.1", "1.2"]);

    const parent = host.querySelector<HTMLElement>('[data-item-key="1"]');
    if (parent === null) throw new Error("no split parent");
    // Only the sub-items carry UoM / Qty / Unit price; the parent shows its
    // summed total and no "—" placeholders in three different alignments.
    expect(
      parent.querySelector('select[aria-label="Unit of measure for line 1"]')
    ).toBeNull();
    expect(
      parent.querySelector('input[aria-label="Quantity for line 1"]')
    ).toBeNull();
    expect(parent.textContent).not.toContain("—");
  });

  it("lists a row's validation messages in one strip under the inputs", () => {
    mount({
      items: [editorItem({ key: 0, qty: "0", unitPrice: "" })],
      fieldError: (_item, _sub, field) =>
        field === "quantity"
          ? "Enter a quantity greater than 0."
          : field === "unitPrice"
            ? "Enter a unit price."
            : null,
    });
    const strip = host.querySelector<HTMLElement>("[data-po-row-errors]");
    if (strip === null) throw new Error("no error strip");
    expect(strip.className).toContain("@3xl:col-start-2");
    expect(strip.className).toContain("@3xl:col-end-7");
    expect(
      Array.from(strip.querySelectorAll("p")).map((node) => node.textContent)
    ).toEqual(["Enter a quantity greater than 0.", "Enter a unit price."]);
    const qty = host.querySelector<HTMLInputElement>(
      'input[aria-label="Quantity for line 1"]'
    );
    const describedBy = qty?.getAttribute("aria-describedby") ?? "";
    expect(strip.querySelector(`[id="${describedBy}"]`)).not.toBeNull();
    // The quantity cell itself holds only its input: no message inside it.
    expect(qty?.parentElement?.querySelector("p")).toBeNull();
  });

  it("renders no paste field in PO mode when paste is not wired, even with a sub-item focused", () => {
    mount({ items: [splitItem()] });
    const subInput = host.querySelector<HTMLTextAreaElement>(
      '[aria-label="Description for sub-item 1 of line 1"]'
    );
    if (subInput === null) throw new Error("no sub-item description");
    act(() => subInput.focus());
    expect(host.querySelector('textarea[aria-label^="Paste sub-item rows"]')).toBeNull();
  });

  it("renders no paste field in PO mode, with or without sub-items", () => {
    mount({ items: [], allowEmpty: true });
    expect(host.querySelector('textarea[aria-label^="Paste sub-item rows"]')).toBeNull();
    expect(host.textContent).not.toContain("paste rows from Excel");
    mount({});
    expect(host.querySelector('textarea[aria-label^="Paste sub-item rows"]')).toBeNull();
    expect(host.textContent).not.toContain("paste rows from Excel");
  });

  it("shows the empty state inside the same card, with Add extra line and no column header", () => {
    const onAddItem = vi.fn();
    mount({ items: [], allowEmpty: true, onAddItem });
    expect(host.querySelector("[data-po-line-header]")).toBeNull();
    expect(host.querySelector("[data-po-lines-empty]")?.textContent).toBe(
      "No lines yet. Add the customer's first line."
    );
    const add = Array.from(host.querySelectorAll("button")).find(
      (candidate) => candidate.textContent?.trim() === "Add extra line"
    );
    if (add === undefined) throw new Error("no Add extra line");
    act(() => add.click());
    expect(onAddItem).toHaveBeenCalledTimes(1);
  });

  it("renders detail lines as a quiet list whose remove buttons appear on hover or focus", () => {
    mount({ items: [splitItem()] });
    const list = host.querySelector<HTMLElement>("[data-po-detail-lines]");
    if (list === null) throw new Error("no detail list");
    const remove = list.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove Sub-sub-item 1 for sub-item 2 of line 1"]'
    );
    expect(remove?.className).toContain("opacity-0");
    expect(remove?.className).toContain("group-hover/detail:opacity-100");
    expect(remove?.className).toContain("focus-visible:opacity-100");
  });
});
