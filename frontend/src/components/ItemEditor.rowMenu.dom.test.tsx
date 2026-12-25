// @vitest-environment jsdom
// #747: one row-menu vocabulary in both editors, and a menu that renders
// above everything (a portal), flips upward and closes on Esc/outside/scroll.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorItem, EditorSubItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const UOMS = [{ value: "Lot", label: "Lot" }];
const noop = () => {};

function sub(id: number, bullets: string[] = []): EditorSubItem {
  return {
    id,
    no: id,
    description: `Part ${id}`,
    qty: "1",
    uom: "Lot",
    unitCost: "100",
    marginEnabled: false,
    marginPercent: "0",
    discountEnabled: false,
    discountPercent: "0",
    bullets,
  };
}

function item(key: number, subItems: EditorSubItem[] = []): EditorItem {
  return {
    key,
    no: key + 1,
    description: `Line ${key + 1}`,
    bullets: [],
    qty: "1",
    uom: "Lot",
    unitPrice: "1000",
    marginEnabled: false,
    marginPercent: "0",
    discountEnabled: false,
    discountPercent: "0",
    subItems,
    showSubPrices: false,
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
  vi.restoreAllMocks();
});

type Mode = "quotation" | "purchase-order";

function mount(
  mode: Mode,
  items: EditorItem[] = [item(0), item(1, [sub(10, ["scope"]), sub(11)])],
  props: Partial<Parameters<typeof ItemEditor>[0]> = {}
) {
  act(() =>
    root.render(
      <ItemEditor
        items={items}
        uomOptions={UOMS}
        mode={mode}
        allowMergeSubItems={mode === "quotation"}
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
        {...props}
      />
    )
  );
}

function trigger(label: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(
    `button[aria-label="More actions for ${label}"]`
  );
  if (found === null) throw new Error(`no menu trigger for ${label}`);
  return found;
}

function openMenu(label: string): HTMLElement {
  act(() => trigger(label).click());
  const menu = document.querySelector<HTMLElement>('[role="menu"]');
  if (menu === null) throw new Error("menu did not open");
  return menu;
}

function labels(menu: HTMLElement): string[] {
  return Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]')).map(
    (node) => node.textContent?.trim() ?? ""
  );
}

function closeMenu() {
  act(() => {
    document.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  });
}

describe.each<Mode>(["quotation", "purchase-order"])("%s row menus", (mode) => {
  it("a plain line: Add description line, Split into sub-items, then Delete", () => {
    mount(mode);
    expect(labels(openMenu("line 1"))).toEqual([
      "Add description line",
      "Split into sub-items",
      "Delete",
    ]);
  });

  it("a split line: Add sub-item first, Delete last", () => {
    mount(mode);
    const got = labels(openMenu("line 2"));
    expect(got[0]).toBe("Add sub-item");
    expect(got[got.length - 1]).toBe("Delete");
    expect(got).not.toContain("Description lines");
  });

  it("a sub-item: Move up, Move down, Add sub-sub-item, Delete — the same in both editors", () => {
    mount(mode);
    expect(labels(openMenu("sub-item 1 of line 2"))).toEqual([
      "Move up",
      "Move down",
      "Add sub-sub-item",
      "Delete",
    ]);
  });

  it("Delete is last, in the danger tone, below a divider, and named with the same verb", () => {
    mount(mode);
    const menu = openMenu("sub-item 2 of line 2");
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const del = items[items.length - 1];
    expect(del.getAttribute("aria-label")).toBe("Delete sub-item 2 of line 2");
    expect(del.className).toContain("danger");
    const separator = menu.querySelector('[role="separator"]');
    expect(separator).not.toBeNull();
    expect(separator?.nextElementSibling).toBe(del);
    closeMenu();
    const lineMenu = openMenu("line 2");
    const lineItems = lineMenu.querySelectorAll<HTMLElement>('[role="menuitem"]');
    expect(lineItems[lineItems.length - 1].getAttribute("aria-label")).toBe(
      "Delete split line 2"
    );
    expect(document.body.textContent).not.toMatch(/\bRemove\b/);
  });

  it("the sub-sub-item delete control says Delete too", () => {
    mount(mode);
    expect(
      document.querySelector('button[aria-label="Delete sub-sub-item 1 for sub-item 1 of line 2"]')
    ).not.toBeNull();
  });

  it("the menu renders in a portal on document.body, outside the editor", () => {
    mount(mode);
    const menu = openMenu("line 1");
    expect(host.contains(menu)).toBe(false);
    expect(menu.parentElement).toBe(document.body);
  });

  it("opens below its trigger, and flips upward when there is no room below", () => {
    mount(mode);
    const below = openMenu("line 1");
    expect(below.getAttribute("data-placement")).toBe("bottom");
    closeMenu();

    const button = trigger("sub-item 2 of line 2");
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      top: 740, bottom: 772, left: 900, right: 932, width: 32, height: 32, x: 900, y: 740,
      toJSON: () => ({}),
    } as DOMRect);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(160);
    const up = openMenu("sub-item 2 of line 2");
    expect(up.getAttribute("data-placement")).toBe("top");
    expect(parseFloat(up.style.top)).toBeLessThan(740);
  });

  it("Esc closes it and returns focus to the ⋯ button", () => {
    mount(mode);
    const menu = openMenu("line 1");
    act(() => {
      menu.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger("line 1"));
  });

  it("focus lands in the menu once it is placed (a browser cannot focus a hidden menu)", () => {
    // Real Chrome refuses focus inside a visibility:hidden subtree; jsdom
    // does not, so model the browser: found in Chrome, where a mouse-opened
    // menu kept focus on ⋯ and Esc did nothing.
    const realFocus = HTMLElement.prototype.focus;
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (
      this: HTMLElement,
      options?: FocusOptions
    ) {
      const menu = this.closest<HTMLElement>("[data-row-menu]");
      if (menu !== null && menu.style.visibility === "hidden") return;
      realFocus.call(this, options);
    });
    mount(mode);
    const menu = openMenu("line 1");
    expect(menu.contains(document.activeElement)).toBe(true);
  });

  it("Esc closes it even while focus is still on the ⋯ button", () => {
    mount(mode);
    openMenu("line 1");
    act(() => trigger("line 1").focus());
    act(() => {
      trigger("line 1").dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger("line 1"));
  });

  it("an outside click, a scroll or a resize closes it", () => {
    mount(mode);
    openMenu("line 1");
    closeMenu();
    expect(document.querySelector('[role="menu"]')).toBeNull();

    openMenu("line 1");
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger("line 1"));

    openMenu("line 1");
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it("a click on a menu item still runs its action (the portal is not 'outside')", () => {
    const onAddSubRow = vi.fn();
    mount(mode, undefined, { onAddSubRow });
    const menu = openMenu("line 2");
    const add = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(
      (node) => node.textContent?.trim() === "Add sub-item"
    );
    act(() => {
      add?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      add?.click();
    });
    expect(onAddSubRow).toHaveBeenCalledWith(1);
  });
});
