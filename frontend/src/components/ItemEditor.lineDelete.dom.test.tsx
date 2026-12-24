// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ItemEditor, type EditorItem } from "./ItemEditor";
import { LineDeleteNotice, LineSelectionBar } from "./LineSelectionBar";
import { useQuotationLineSelection } from "../useQuotationLineSelection";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => {};
const UOMS = [{ value: "Pc", label: "Pc" }];

function item(key: number): EditorItem {
  return {
    key,
    no: key + 1,
    description: `Line ${key + 1}`,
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
  };
}

let current: EditorItem[] = [];

function Harness({ initial }: { initial: EditorItem[] }) {
  const [items, setItems] = useState(initial);
  current = items;
  const selection = useQuotationLineSelection(items, setItems);
  return (
    <div>
      <LineSelectionBar
        count={selection.count}
        onDelete={selection.deleteSelected}
        onClear={selection.clear}
      />
      <LineDeleteNotice
        notice={selection.notice}
        onUndo={selection.undo}
        onDismiss={selection.dismissNotice}
      />
      <ItemEditor
        items={items}
        uomOptions={UOMS}
        selectedItemKeys={selection.selectedKeys}
        onItemSelect={selection.onItemSelect}
        onAddItem={noop}
        onRemoveItem={noop}
        onChange={(key, field, value) =>
          setItems((prev) =>
            prev.map((entry) => (entry.key === key ? { ...entry, [field]: value } : entry))
          )
        }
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
    </div>
  );
}

let host: HTMLDivElement;
let root: Root;

function mount(count = 4) {
  act(() =>
    root.render(<Harness initial={Array.from({ length: count }, (_, i) => item(i))} />)
  );
}

function setPlatform(platform: string) {
  vi.spyOn(window.navigator, "platform", "get").mockReturnValue(platform);
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  window.localStorage.clear();
  setPlatform("Win32");
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function row(key: number): HTMLElement {
  const found = host.querySelector<HTMLElement>(`[data-quote-line="${key}"]`);
  if (found === null) throw new Error(`no row ${key}`);
  return found;
}
function click(target: Element, init: MouseEventInit = {}) {
  act(() => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
  });
}
function press(key: string, target: EventTarget = document.body, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}
const keys = () => current.map((entry) => entry.key);
const bar = () => host.querySelector("[data-line-selection-bar]");
const notice = () => host.querySelector("[data-line-delete-notice]");

describe("quotation line selection, delete and undo", () => {
  it("click selects one, cmd-click toggles, shift-click takes the range, and the bar counts them", () => {
    mount();
    click(row(1));
    expect(bar()?.textContent).toContain("1 selected");
    click(row(3), { metaKey: true });
    expect(bar()?.textContent).toContain("2 selected");
    click(row(0), { shiftKey: true });
    // anchor is row 3 (last toggle): range 0..3 replaces the selection
    expect(bar()?.textContent).toContain("4 selected");
  });

  it("the bar shows the delete key as a keycap: Del on Windows, Delete ⌫ on a Mac, a rebind's own label", () => {
    mount();
    click(row(1));
    const cap = () => bar()!.querySelectorAll("kbd")[0].textContent;
    expect(cap()).toBe("Del");
    act(() => root.unmount());
    root = createRoot(host);
    setPlatform("MacIntel");
    mount();
    click(row(1));
    expect(cap()).toBe("Delete ⌫");
    act(() => root.unmount());
    root = createRoot(host);
    window.localStorage.setItem(
      "vera-shortcuts",
      JSON.stringify({ selectionDelete: { mod: false, ctrl: false, shift: false, alt: false, key: "x" } })
    );
    mount();
    click(row(1));
    expect(cap()).toBe("X");
  });

  it("Esc clears the selection", () => {
    mount();
    click(row(1));
    press("Escape");
    expect(bar()).toBeNull();
    expect(row(1).getAttribute("data-selected")).toBeNull();
  });

  it("Delete removes the selected lines on Windows; Backspace does nothing", () => {
    mount();
    click(row(1));
    click(row(2), { metaKey: true });
    expect(press("Backspace").defaultPrevented).toBe(false);
    expect(keys()).toEqual([0, 1, 2, 3]);
    expect(press("Delete").defaultPrevented).toBe(true);
    expect(keys()).toEqual([0, 3]);
    expect(bar()).toBeNull();
    expect(notice()?.textContent).toContain("2 lines deleted");
  });

  it("on a Mac both Backspace and Delete remove the selection", () => {
    setPlatform("MacIntel");
    mount();
    click(row(0));
    press("Backspace");
    expect(keys()).toEqual([1, 2, 3]);
    click(row(1));
    press("Delete");
    expect(keys()).toEqual([2, 3]);
  });

  it("Delete inside a text field edits text and leaves the selection", () => {
    mount();
    click(row(1));
    const field = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Description for line 1"]')!;
    press("Delete", field);
    expect(keys()).toEqual([0, 1, 2, 3]);
    expect(bar()).not.toBeNull();
  });

  it("the bar's Delete button removes the selection too", () => {
    mount();
    click(row(2));
    click(bar()!.querySelector("button")!);
    expect(keys()).toEqual([0, 1, 3]);
  });

  it("selecting every line keeps the first and says so", () => {
    mount(3);
    click(row(0));
    click(row(2), { shiftKey: true });
    press("Delete");
    expect(keys()).toEqual([0]);
    expect(notice()?.textContent).toContain("2 lines deleted");
    expect(notice()?.textContent).toContain("line 1 kept");
  });

  it("Undo restores the removed lines at their exact positions", () => {
    mount();
    click(row(1));
    click(row(2), { metaKey: true });
    press("Delete");
    click(notice()!.querySelector('button[aria-label="Undo delete"]')!);
    expect(keys()).toEqual([0, 1, 2, 3]);
    expect(notice()).toBeNull();
  });

  it("the next edit dismisses the notice", () => {
    mount();
    click(row(1));
    press("Delete");
    expect(notice()).not.toBeNull();
    const field = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Description for line 1"]')!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
      setter.call(field, "edited");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(notice()).toBeNull();
    expect(keys()).toEqual([0, 2, 3]);
  });

  it("the notice lapses after ten seconds", () => {
    vi.useFakeTimers();
    mount();
    click(row(1));
    press("Delete");
    expect(notice()).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(10_001);
    });
    expect(notice()).toBeNull();
  });
});
