// @vitest-environment jsdom
// #746: row actions E + F -- the grip and its list, quick add, the line
// moves, every row shortcut, the action ring (keyboard, focus, flick,
// multi-selection, list setting) and the click-and-hold trigger.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorItem, EditorSubItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";
import { ROW_ACTIONS_STORAGE_KEY } from "../rowActions";
import { lineRowKey } from "../selectionTree";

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
  window.localStorage.clear();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

type Props = Partial<Parameters<typeof ItemEditor>[0]>;

function mount(props: Props = {}, mode: "quotation" | "purchase-order" = "quotation") {
  const items = props.items ?? [item(0), item(1, [sub(10, ["scope"]), sub(11)]), item(2)];
  act(() =>
    root.render(
      <ItemEditor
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
        {...props}
        items={items}
      />
    )
  );
}

function byLabel<T extends HTMLElement = HTMLElement>(label: string): T {
  const found = document.querySelector<T>(`[aria-label="${label}"]`);
  if (found === null) throw new Error(`nothing labelled ${label}`);
  return found;
}

function field(line: number): HTMLTextAreaElement {
  return byLabel<HTMLTextAreaElement>(`Description for line ${line}`);
}

function rowOf(node: HTMLElement): HTMLElement {
  const row = node.closest<HTMLElement>("[data-row-actions]");
  if (row === null) throw new Error("not inside a row");
  return row;
}

function numberOf(line: number): HTMLElement {
  const lead = rowOf(field(line)).querySelector<HTMLElement>("[data-po-row-number]");
  if (lead === null) throw new Error("no row number");
  return lead;
}

function key(target: HTMLElement, init: KeyboardEventInit) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  });
}

function pointer(
  type: string,
  target: EventTarget,
  init: { x?: number; y?: number; button?: number; buttons?: number; pointerId?: number } = {}
) {
  const Ctor = (typeof PointerEvent === "function" ? PointerEvent : MouseEvent) as typeof MouseEvent;
  const event = new Ctor(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.x ?? 200,
    clientY: init.y ?? 300,
    button: init.button ?? 0,
    buttons: init.buttons ?? (type === "pointerup" ? 0 : 1),
  });
  Object.defineProperty(event, "pointerId", { value: init.pointerId ?? 1 });
  Object.defineProperty(event, "pointerType", { value: "mouse" });
  Object.defineProperty(event, "isPrimary", { value: true });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function ring(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-row-ring] [role='menu']");
}

function slot(id: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(`[data-ring-slot="${id}"]`);
  if (found === null) throw new Error(`no ring slot ${id}`);
  return found;
}

function listItems(): string[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>("[data-row-menu] [role='menuitem']")
  ).map((node) => node.textContent?.trim() ?? "");
}

describe("E: the grip, quick add and the moves", () => {
  it("the ⋯ is gone; the grip is a menu button named for its row", () => {
    mount();
    expect(document.querySelector('[aria-label^="More actions for"]')).toBeNull();
    const grip = byLabel<HTMLButtonElement>("Actions for line 2");
    expect(grip.tagName).toBe("BUTTON");
    expect(grip.getAttribute("aria-haspopup")).toBe("menu");
    expect(byLabel("Actions for sub-item 1 of line 2").tagName).toBe("BUTTON");
  });

  it("a click on the grip opens the real list, with each shortcut shown and no footer", () => {
    mount({ onMoveItem: noop });
    act(() => byLabel<HTMLButtonElement>("Actions for line 2").click());
    expect(listItems()).toEqual([
      "Move up",
      "Move down",
      "Add sub-item",
      "Convert back to a plain line",
      "Delete",
    ]);
    const shortcuts = Array.from(
      document.querySelectorAll<HTMLElement>("[data-row-menu] [data-shortcut]")
    ).map((node) => node.dataset.shortcut);
    expect(shortcuts).toEqual(["Alt+↑", "Alt+↓", "Ctrl+⇧+Enter", "Ctrl+⇧+⌫"]);
    expect(document.querySelector("[data-row-menu]")?.textContent).not.toMatch(/Hold on a row/);
  });

  it("top-level lines move up and down from the list; the edges are disabled", () => {
    const onMoveItem = vi.fn();
    mount({ onMoveItem });
    act(() => byLabel<HTMLButtonElement>("Actions for line 1").click());
    expect(byLabel<HTMLButtonElement>("Move line 1 up").disabled).toBe(true);
    act(() => byLabel<HTMLButtonElement>("Move line 1 down").click());
    expect(onMoveItem).toHaveBeenCalledWith(0, 1);
    act(() => byLabel<HTMLButtonElement>("Actions for line 3").click());
    expect(byLabel<HTMLButtonElement>("Move line 3 down").disabled).toBe(true);
    act(() => byLabel<HTMLButtonElement>("Move line 3 up").click());
    expect(onMoveItem).toHaveBeenCalledWith(2, -1);
  });

  it("quick add runs the row's add: sub-item, sub-sub-item, or a description line", () => {
    const onAddSubRow = vi.fn();
    const onAddSubBullet = vi.fn();
    const onAddBullet = vi.fn();
    mount({ onAddSubRow, onAddSubBullet, onAddBullet });
    act(() => byLabel<HTMLButtonElement>("Add sub-item to line 2").click());
    expect(onAddSubRow).toHaveBeenCalledWith(1);
    act(() => byLabel<HTMLButtonElement>("Add sub-sub-item to sub-item 1 of line 2").click());
    expect(onAddSubBullet).toHaveBeenCalledWith(1, 10);
    act(() => byLabel<HTMLButtonElement>("Add description line to line 1").click());
    expect(onAddBullet).toHaveBeenCalledWith(0);
  });
});

describe("E: shortcuts from a row's fields", () => {
  it("Alt+↑ / Alt+↓ move the line; sub-items move within their line", () => {
    const onMoveItem = vi.fn();
    const onMoveSubRow = vi.fn();
    mount({ onMoveItem, onMoveSubRow });
    key(field(2), { key: "ArrowUp", altKey: true });
    expect(onMoveItem).toHaveBeenLastCalledWith(1, -1);
    key(field(2), { key: "ArrowDown", altKey: true });
    expect(onMoveItem).toHaveBeenLastCalledWith(1, 1);
    key(byLabel("Description for sub-item 2 of line 2"), { key: "ArrowUp", altKey: true });
    expect(onMoveSubRow).toHaveBeenCalledWith(1, 11, -1);
    // An edge is a no-op, not a wrap.
    key(field(1), { key: "ArrowUp", altKey: true });
    expect(onMoveItem).toHaveBeenCalledTimes(2);
  });

  it("Ctrl+⇧+Enter adds the child, Alt+⇧+Enter a description line, Ctrl+⇧+⌫ deletes", () => {
    const onAddSubRow = vi.fn();
    const onEnableSubItems = vi.fn();
    const onAddBullet = vi.fn();
    const onRemoveItem = vi.fn();
    const onAddSubBullet = vi.fn();
    mount({ onAddSubRow, onEnableSubItems, onAddBullet, onRemoveItem, onAddSubBullet });
    key(field(2), { key: "Enter", ctrlKey: true, shiftKey: true });
    expect(onAddSubRow).toHaveBeenCalledWith(1);
    key(field(1), { key: "Enter", ctrlKey: true, shiftKey: true });
    expect(onEnableSubItems).toHaveBeenCalledWith(0);
    key(byLabel("Description for sub-item 1 of line 2"), {
      key: "Enter",
      ctrlKey: true,
      shiftKey: true,
    });
    expect(onAddSubBullet).toHaveBeenCalledWith(1, 10);
    key(field(3), { key: "Enter", altKey: true, shiftKey: true });
    expect(onAddBullet).toHaveBeenCalledWith(2);
    key(field(3), { key: "Backspace", ctrlKey: true, shiftKey: true });
    expect(onRemoveItem).toHaveBeenCalledWith(2);
    // Ctrl+Backspace alone stays the field's delete-word.
    key(field(1), { key: "Backspace", ctrlKey: true });
    expect(onRemoveItem).toHaveBeenCalledTimes(1);
  });

  it("a rebound shortcut is what fires", () => {
    window.localStorage.setItem(
      "vera-shortcuts",
      JSON.stringify({ rowMoveUp: { mod: true, ctrl: false, shift: false, alt: false, key: "u" } })
    );
    const onMoveItem = vi.fn();
    mount({ onMoveItem });
    key(field(2), { key: "ArrowUp", altKey: true });
    expect(onMoveItem).not.toHaveBeenCalled();
    key(field(2), { key: "u", ctrlKey: true });
    expect(onMoveItem).toHaveBeenCalledWith(1, -1);
  });
});

describe("F: the action ring", () => {
  it("Ctrl+. opens it on the focused row, focus on the first enabled slot; Esc returns focus", () => {
    mount({ onMoveItem: noop });
    const description = field(1);
    description.focus();
    key(description, { key: ".", ctrlKey: true });
    const menu = ring();
    expect(menu).not.toBeNull();
    expect(menu?.getAttribute("aria-label")).toBe("Actions for Line 1");
    // Move up is disabled on line 1 and stays in place, dimmed.
    expect(slot("moveUp").getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(slot("addChild"));
    key(document.activeElement as HTMLElement, { key: "Escape" });
    expect(ring()).toBeNull();
    expect(document.activeElement).toBe(description);
  });

  it("Shift+F10 and the Menu key open it too", () => {
    mount();
    key(field(2), { key: "F10", shiftKey: true });
    expect(ring()).not.toBeNull();
    key(document.activeElement as HTMLElement, { key: "Escape" });
    key(field(2), { key: "ContextMenu" });
    expect(ring()).not.toBeNull();
  });

  it("holds six slots in fixed order; arrows move, number keys run", () => {
    const onMoveItem = vi.fn();
    mount({ onMoveItem });
    key(field(2), { key: ".", ctrlKey: true });
    const ids = Array.from(document.querySelectorAll<HTMLElement>("[data-ring-slot]")).map(
      (node) => node.dataset.ringSlot
    );
    expect(ids).toEqual(["moveUp", "addChild", "addDescription", "more", "remove", "moveDown"]);
    expect(document.activeElement).toBe(slot("moveUp"));
    key(document.activeElement as HTMLElement, { key: "ArrowDown" });
    expect(document.activeElement).toBe(slot("addChild"));
    key(document.activeElement as HTMLElement, { key: "ArrowUp" });
    expect(document.activeElement).toBe(slot("moveUp"));
    key(document.activeElement as HTMLElement, { key: "6" });
    expect(onMoveItem).toHaveBeenCalledWith(1, 1);
    expect(ring()).toBeNull();
  });

  it("More… opens the plain list in the ring's place", () => {
    mount({ onMoveItem: noop });
    key(field(2), { key: ".", ctrlKey: true });
    act(() => slot("more").click());
    expect(ring()).toBeNull();
    expect(listItems()).toContain("Convert back to a plain line");
  });

  it("right-click on the row body opens the ring; a field keeps the browser's menu", () => {
    mount();
    const onField = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    act(() => {
      field(1).dispatchEvent(onField);
    });
    expect(onField.defaultPrevented).toBe(false);
    expect(ring()).toBeNull();
    const onBody = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: 300,
      clientY: 300,
    });
    act(() => {
      numberOf(1).dispatchEvent(onBody);
    });
    expect(onBody.defaultPrevented).toBe(true);
    expect(ring()).not.toBeNull();
  });

  it("the target row is lit above a scrim and joined to the hub", () => {
    mount();
    key(field(2), { key: ".", ctrlKey: true });
    expect(document.querySelector("[data-row-ring-scrim]")).not.toBeNull();
    expect(document.querySelector("[data-row-ring-target]")).not.toBeNull();
    expect(document.querySelector("[data-row-ring-connector]")).not.toBeNull();
    expect(document.querySelector("[data-row-ring-hub]")?.textContent).toBe("Line 2");
    // It renders on body, outside the editor: a popover where the engine has
    // the API (real Chrome, WKWebView), else a portal above every app layer.
    const layer = document.querySelector<HTMLElement>("[data-row-ring-layer]");
    expect(layer?.parentElement).toBe(document.body);
    expect(host.contains(layer)).toBe(false);
    expect(Number(layer?.style.zIndex)).toBeGreaterThan(1_000_000);
  });

  it("a right-button flick runs the slot it points at, without drawing the ring", () => {
    const onMoveItem = vi.fn();
    mount({ onMoveItem });
    const body = numberOf(2);
    pointer("pointerdown", body, { x: 300, y: 300, button: 2, buttons: 2 });
    pointer("pointerup", window, { x: 300, y: 250, button: 2 });
    expect(onMoveItem).toHaveBeenCalledWith(1, -1);
    // The contextmenu that Windows fires after the release is spent.
    act(() => {
      body.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 250 })
      );
    });
    expect(ring()).toBeNull();
  });

  it("with a selection, the ring acts on the selection and the hub shows the count", () => {
    const moveUp = vi.fn();
    const remove = vi.fn();
    mount({
      rowSelection: new Map([
        [lineRowKey(1), "checked"],
        [lineRowKey(2), "checked"],
      ]),
      onRowSelect: noop,
      selectionActions: {
        count: 2,
        summary: "2 lines",
        canMoveUp: true,
        canMoveDown: false,
        moveUp,
        moveDown: noop,
        remove,
      },
    });
    key(field(2), { key: ".", ctrlKey: true });
    expect(document.querySelector("[data-row-ring-hub]")?.textContent).toBe("2 lines");
    expect(slot("addChild").getAttribute("aria-disabled")).toBe("true");
    expect(slot("moveDown").getAttribute("aria-disabled")).toBe("true");
    act(() => slot("moveUp").click());
    expect(moveUp).toHaveBeenCalledTimes(1);
    // The shortcuts follow the same rule.
    key(field(3), { key: "Backspace", ctrlKey: true, shiftKey: true });
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("'Show row actions as a list' makes right-click open the list", () => {
    window.localStorage.setItem(
      ROW_ACTIONS_STORAGE_KEY,
      JSON.stringify({ list: true, hold: "normal" })
    );
    mount();
    act(() => {
      numberOf(1).dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 300, clientY: 300 })
      );
    });
    expect(ring()).toBeNull();
    expect(listItems()).toEqual(["Add description line", "Split into sub-items", "Delete"]);
  });
});

describe("F: click-and-hold", () => {
  it("a click under 150ms behaves as today: no progress, no ring, the row selects", () => {
    vi.useFakeTimers();
    const onRowSelect = vi.fn();
    mount({ onRowSelect, rowSelection: new Map() });
    const body = numberOf(1);
    pointer("pointerdown", body);
    act(() => vi.advanceTimersByTime(100));
    pointer("pointerup", window);
    act(() => {
      body.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    act(() => vi.advanceTimersByTime(600));
    expect(document.querySelector("[data-row-hold]")).toBeNull();
    expect(ring()).toBeNull();
    expect(onRowSelect).toHaveBeenCalledWith(lineRowKey(0), { shift: false, toggle: false });
  });

  it("the progress ring shows at 150ms and the ring opens at 400ms", () => {
    vi.useFakeTimers();
    mount();
    pointer("pointerdown", numberOf(1), { x: 300, y: 300 });
    act(() => vi.advanceTimersByTime(149));
    expect(document.querySelector("[data-row-hold]")).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    const progress = document.querySelector<HTMLElement>("[data-row-hold]");
    expect(progress?.dataset.rowHold).toBe("fill");
    // The fill runs from 150ms to the threshold: 250ms at Normal.
    expect(
      document.querySelector<SVGElement>("[data-row-hold-fill]")?.style.animationDuration
    ).toBe("250ms");
    expect(ring()).toBeNull();
    act(() => vi.advanceTimersByTime(250));
    expect(ring()).not.toBeNull();
    expect(document.querySelector<HTMLElement>("[data-row-hold]")?.dataset.rowHold).toBe("done");
  });

  it("moving more than 5px before the threshold cancels for good", () => {
    vi.useFakeTimers();
    mount();
    pointer("pointerdown", numberOf(1), { x: 300, y: 300 });
    act(() => vi.advanceTimersByTime(200));
    pointer("pointermove", window, { x: 306, y: 300 });
    expect(document.querySelector<HTMLElement>("[data-row-hold]")?.dataset.rowHold).toBe("cancel");
    act(() => vi.advanceTimersByTime(1000));
    expect(ring()).toBeNull();
    expect(document.querySelector("[data-row-hold]")).toBeNull();
  });

  it("a hold in a field opens the ring, and the release does not move the caret", () => {
    vi.useFakeTimers();
    mount();
    const description = field(1);
    description.focus();
    description.setSelectionRange(3, 3);
    pointer("pointerdown", description, { x: 300, y: 300 });
    act(() => vi.advanceTimersByTime(400));
    expect(ring()).not.toBeNull();
    // The press keeps extending a text selection under the pointer...
    description.setSelectionRange(3, 6);
    pointer("pointerup", window, { x: 301, y: 300 });
    // ...and the release puts the caret back where the hold found it.
    expect([description.selectionStart, description.selectionEnd]).toEqual([3, 3]);
    expect(ring()).not.toBeNull();
  });

  it("a hold on a field with a text selection does nothing", () => {
    vi.useFakeTimers();
    mount();
    const description = field(1);
    description.focus();
    description.setSelectionRange(0, 4);
    pointer("pointerdown", description, { x: 300, y: 300 });
    act(() => vi.advanceTimersByTime(1000));
    expect(document.querySelector("[data-row-hold]")).toBeNull();
    expect(ring()).toBeNull();
  });

  it("buttons and switches keep their own press", () => {
    vi.useFakeTimers();
    mount();
    pointer("pointerdown", byLabel("Enable profit margin for line 1"), { x: 300, y: 300 });
    act(() => vi.advanceTimersByTime(1000));
    expect(ring()).toBeNull();
  });

  it("the hold duration follows the setting: Quick opens at 300ms, Relaxed at 550ms", () => {
    vi.useFakeTimers();
    window.localStorage.setItem(ROW_ACTIONS_STORAGE_KEY, JSON.stringify({ list: false, hold: "quick" }));
    mount();
    pointer("pointerdown", numberOf(1));
    act(() => vi.advanceTimersByTime(299));
    expect(ring()).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(ring()).not.toBeNull();
    key(document.activeElement as HTMLElement, { key: "Escape" });
    pointer("pointerup", window);

    window.localStorage.setItem(
      ROW_ACTIONS_STORAGE_KEY,
      JSON.stringify({ list: false, hold: "relaxed" })
    );
    pointer("pointerdown", numberOf(2));
    act(() => vi.advanceTimersByTime(549));
    expect(ring()).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(ring()).not.toBeNull();
  });

  it("hold, drag to a slot and release runs that action", () => {
    vi.useFakeTimers();
    const onMoveItem = vi.fn();
    mount({ onMoveItem });
    pointer("pointerdown", numberOf(2), { x: 300, y: 300 });
    act(() => vi.advanceTimersByTime(400));
    const hub = document.querySelector<HTMLElement>("[data-row-ring-hub]");
    // The hub is a 60px circle: its box's corner plus its radius.
    const hubX = Number.parseFloat(hub?.style.left ?? "0") + 30;
    const hubY = Number.parseFloat(hub?.style.top ?? "0") + 30;
    // Straight down from the hub is Move down.
    pointer("pointermove", window, { x: hubX, y: hubY + 70 });
    expect(slot("moveDown").hasAttribute("data-aimed")).toBe(true);
    pointer("pointerup", window, { x: hubX, y: hubY + 70 });
    expect(onMoveItem).toHaveBeenCalledWith(1, 1);
    expect(ring()).toBeNull();
  });

  it("the hub is the ring's centre, on the press point, with the row inside it (#746 review)", () => {
    vi.useFakeTimers();
    mount();
    const row = numberOf(2).closest<HTMLElement>("[data-row-actions]") as HTMLElement;
    row.getBoundingClientRect = () =>
      ({ left: 0, right: 800, top: 260, bottom: 340, width: 800, height: 80 }) as DOMRect;
    pointer("pointerdown", numberOf(2), { x: 300, y: 300 });
    act(() => vi.advanceTimersByTime(400));
    const hub = document.querySelector<HTMLElement>("[data-row-ring-hub]");
    expect(hub?.style.left).toBe("270px");
    expect(hub?.style.top).toBe("270px");
    expect(hub?.style.width).toBe("60px");
    expect(hub?.className).toContain("rounded-full");
    expect(hub?.textContent).toBe("Line 2");
    // The hub is on its row: no connector is needed.
    expect(document.querySelector("[data-row-ring-connector]")).toBeNull();
    // The band is drawn as an arc centred on the hub.
    const band = document.querySelector("[data-row-ring-band] path")?.getAttribute("d") ?? "";
    expect(band).toMatch(/^M 300 212 A 88 88 0 0 1 300 388$/);
    // Labels at 12px, the shortcut muted.
    const label = slot("moveDown").querySelector<HTMLElement>("[data-ring-label]");
    expect(label?.className).toContain("text-xs");
    expect(label?.querySelector("span")?.className).toContain("text-ink-500");
    pointer("pointerup", window, { x: 300, y: 300 });
  });

  it("the release after the ring opens does not toggle the row's selection", () => {
    vi.useFakeTimers();
    const onRowSelect = vi.fn();
    mount({ onRowSelect, rowSelection: new Map() });
    const body = numberOf(1);
    pointer("pointerdown", body, { x: 300, y: 300 });
    act(() => vi.advanceTimersByTime(400));
    pointer("pointerup", window, { x: 300, y: 300 });
    act(() => {
      body.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    });
    expect(onRowSelect).not.toHaveBeenCalled();
    expect(ring()).not.toBeNull();
  });

  it("a hold on the grip without movement opens the ring, and its click does not open the list", () => {
    vi.useFakeTimers();
    mount();
    const grip = byLabel<HTMLButtonElement>("Actions for line 1");
    pointer("pointerdown", grip, { x: 10, y: 300 });
    act(() => vi.advanceTimersByTime(400));
    pointer("pointerup", window, { x: 10, y: 300 });
    act(() => grip.click());
    expect(ring()).not.toBeNull();
    expect(document.querySelector("[data-row-menu]")).toBeNull();
  });
});

describe("E: drag to reorder (#746)", () => {
  function layoutLines() {
    const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-row-sibling="lines"]'));
    rows.forEach((row, index) => {
      row.getBoundingClientRect = () =>
        ({ top: index * 40, bottom: index * 40 + 40, left: 0, right: 800, width: 800, height: 40, x: 0, y: index * 40 }) as DOMRect;
    });
    return rows;
  }

  it("rows declare their level; a press that moves under 5px is not a drag", () => {
    mount({ onMoveItem: noop });
    expect(layoutLines()).toHaveLength(3);
    const grip = byLabel<HTMLButtonElement>("Actions for line 1");
    pointer("pointerdown", grip, { x: 10, y: 20 });
    pointer("pointermove", window, { x: 10, y: 25 });
    expect(document.querySelector("[data-row-drop-line]")).toBeNull();
    expect(document.body.hasAttribute("data-dragging")).toBe(false);
    pointer("pointerup", window, { x: 10, y: 25 });
  });

  it("dragging the grip past two rows moves the line two places, and the click is spent", () => {
    const onMoveItem = vi.fn();
    mount({ onMoveItem });
    layoutLines();
    const grip = byLabel<HTMLButtonElement>("Actions for line 1");
    pointer("pointerdown", grip, { x: 10, y: 20 });
    pointer("pointermove", window, { x: 10, y: 60 });
    expect(document.body.hasAttribute("data-dragging")).toBe(true);
    expect(rowOf(field(1)).hasAttribute("data-drag-source")).toBe(true);
    pointer("pointermove", window, { x: 10, y: 110 });
    const line = document.querySelector<HTMLElement>("[data-row-drop-line]");
    expect(line?.style.top).toBe("119px");
    pointer("pointerup", window, { x: 10, y: 110 });
    expect(onMoveItem.mock.calls).toEqual([
      [0, 1],
      [0, 1],
    ]);
    act(() => grip.click());
    expect(document.querySelector("[data-row-menu]")).toBeNull();
    expect(document.body.hasAttribute("data-dragging")).toBe(false);
    expect(document.querySelector("[data-row-drop-line]")).toBeNull();
  });

  it("Esc cancels a drag: nothing moves", () => {
    const onMoveItem = vi.fn();
    mount({ onMoveItem });
    layoutLines();
    pointer("pointerdown", byLabel("Actions for line 3"), { x: 10, y: 100 });
    pointer("pointermove", window, { x: 10, y: 10 });
    expect(document.querySelector("[data-row-drop-line]")).not.toBeNull();
    key(document.body, { key: "Escape" });
    expect(document.querySelector("[data-row-drop-line]")).toBeNull();
    pointer("pointerup", window, { x: 10, y: 10 });
    expect(onMoveItem).not.toHaveBeenCalled();
  });

  it("a split line is measured with its sub-items: the drop line sits between whole lines", () => {
    const onMoveItem = vi.fn();
    mount({ onMoveItem });
    const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-row-sibling="lines"]'));
    // Line 2's own row is 40px tall, but its block (with its sub-items) runs to 200.
    const tops = [0, 40, 200];
    rows.forEach((row, index) => {
      row.getBoundingClientRect = () =>
        ({ top: tops[index], bottom: tops[index] + 40, left: 0, right: 800, width: 800, height: 40 }) as DOMRect;
    });
    const block = rows[1].parentElement as HTMLElement;
    const blocks = rows.map((row) => {
      let node = row;
      while (node.parentElement && node.parentElement.querySelectorAll('[data-row-sibling="lines"]').length === 1) {
        node = node.parentElement;
      }
      return node;
    });
    blocks[1].getBoundingClientRect = () =>
      ({ top: 40, bottom: 200, left: 0, right: 800, width: 800, height: 160 }) as DOMRect;
    blocks[0].getBoundingClientRect = () =>
      ({ top: 0, bottom: 40, left: 0, right: 800, width: 800, height: 40 }) as DOMRect;
    blocks[2].getBoundingClientRect = () =>
      ({ top: 200, bottom: 240, left: 0, right: 800, width: 800, height: 40 }) as DOMRect;
    expect(block).not.toBeNull();
    pointer("pointerdown", byLabel("Actions for line 1"), { x: 10, y: 20 });
    pointer("pointermove", window, { x: 10, y: 150 });
    // Past line 2's middle (120): the line goes under line 2's whole block.
    expect(document.querySelector<HTMLElement>("[data-row-drop-line]")?.style.top).toBe("199px");
    expect(blocks[0].hasAttribute("data-drag-source")).toBe(true);
    pointer("pointerup", window, { x: 10, y: 150 });
    expect(onMoveItem).toHaveBeenCalledTimes(1);
  });

  it("sub-items drag among their own line's sub-items only", () => {
    mount();
    expect(document.querySelectorAll('[data-row-sibling="subs:1"]')).toHaveLength(2);
  });
});
