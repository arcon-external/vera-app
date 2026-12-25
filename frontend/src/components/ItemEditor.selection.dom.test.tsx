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

function clickWith(target: Element, init: MouseEventInit = {}): void {
  act(() => {
    target.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, ...init })
    );
  });
}

/** Dispatches a mousedown and returns whether something cancelled it. */
function mouseDown(target: Element, init: MouseEventInit = {}): boolean {
  const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event.defaultPrevented;
}

function row(key: number): HTMLElement {
  const found = host.querySelector<HTMLElement>(`[data-item-key="${key}"]`);
  if (found === null) throw new Error(`no row for item key ${key}`);
  return found;
}

// #739: the description is a wrapping textarea, the other fields inputs.
function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  const found = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `input[aria-label="${label}"], textarea[aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no field labelled ${label}`);
  return found;
}

describe("ItemEditor PO selection rail", () => {
  it("renders a select checkbox on each PO row, and on quotation rows only when selection is wired", () => {
    mount({ selectedItemKeys: new Set<number>(), onItemSelect: noop });
    expect(
      host.querySelector(
        'input[type="checkbox"][aria-label="Select line 1"]'
      )
    ).not.toBeNull();

    // #740: quotation lines are selectable too, but only when the owner
    // passes the selection props; without them the row carries no checkbox.
    mount({ mode: "quotation", selectedItemKeys: new Set<number>(), onItemSelect: noop });
    expect(
      host.querySelector('input[type="checkbox"][aria-label="Select line 1"]')
    ).not.toBeNull();
    mount({ mode: "quotation" });
    expect(
      host.querySelector('input[type="checkbox"][aria-label="Select line 1"]')
    ).toBeNull();
  });

  it("checkbox click calls onItemSelect with the toggle gesture", () => {
    const onItemSelect = vi.fn();
    mount({ selectedItemKeys: new Set<number>(), onItemSelect });
    const checkbox = host.querySelector<HTMLInputElement>(
      'input[type="checkbox"][aria-label="Select line 1"]'
    );
    if (checkbox === null) throw new Error("no selection checkbox");
    act(() => checkbox.click());
    expect(onItemSelect).toHaveBeenCalledWith(0, 0, {
      shift: false,
      toggle: true,
    });

    onItemSelect.mockClear();
    clickWith(checkbox, { shiftKey: true });
    expect(onItemSelect).toHaveBeenCalledWith(0, 0, {
      shift: true,
      toggle: false,
    });
  });

  it("row rail/background click passes shift and meta/ctrl modifiers", () => {
    const onItemSelect = vi.fn();
    mount({
      items: [editorItem({ key: 0 }), editorItem({ key: 1 })],
      selectedItemKeys: new Set<number>(),
      onItemSelect,
    });
    clickWith(row(1), { shiftKey: true });
    expect(onItemSelect).toHaveBeenLastCalledWith(1, 1, {
      shift: true,
      toggle: false,
    });

    clickWith(row(0), { metaKey: true });
    expect(onItemSelect).toHaveBeenLastCalledWith(0, 0, {
      shift: false,
      toggle: true,
    });

    clickWith(row(1), { ctrlKey: true });
    expect(onItemSelect).toHaveBeenLastCalledWith(1, 1, {
      shift: false,
      toggle: true,
    });
  });

  it("never selects when an input, select or button was clicked", () => {
    const onItemSelect = vi.fn();
    const onRemoveItem = vi.fn();
    mount({
      selectedItemKeys: new Set<number>(),
      onItemSelect,
      onRemoveItem,
      allowEmpty: true,
    });
    clickWith(field("Description for line 1"));
    clickWith(field("Quantity for line 1"));
    const uom = host.querySelector<HTMLSelectElement>(
      'select[aria-label="Unit of measure for line 1"]'
    );
    if (uom === null) throw new Error("no UoM select");
    clickWith(uom);
    const menuTrigger = host.querySelector<HTMLButtonElement>(
      'button[aria-label="More actions for line 1"]'
    );
    if (menuTrigger === null) throw new Error("no row menu trigger");
    clickWith(menuTrigger);
    // #747: the menu renders in a portal; its clicks still bubble through
    // the React tree to the row, which must ignore them.
    const remove = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Delete line 1"]'
    );
    if (remove === null) throw new Error("no remove menu item");
    clickWith(remove);
    expect(onItemSelect).not.toHaveBeenCalled();
    expect(onRemoveItem).toHaveBeenCalledTimes(1);
  });

  it("never selects while text is being selected", () => {
    const onItemSelect = vi.fn();
    vi.spyOn(window, "getSelection").mockReturnValue({
      toString: () => "some selected text",
    } as unknown as Selection);
    mount({ selectedItemKeys: new Set<number>(), onItemSelect });
    clickWith(row(0));
    expect(onItemSelect).not.toHaveBeenCalled();
  });

  it("a modifier click selects even while text is highlighted; a plain click does not", () => {
    const onItemSelect = vi.fn();
    vi.spyOn(window, "getSelection").mockReturnValue({
      toString: () => "some selected text",
    } as unknown as Selection);
    mount({ selectedItemKeys: new Set<number>(), onItemSelect });
    clickWith(row(0), { shiftKey: true });
    expect(onItemSelect).toHaveBeenLastCalledWith(0, 0, { shift: true, toggle: false });
    clickWith(row(0), { metaKey: true });
    expect(onItemSelect).toHaveBeenLastCalledWith(0, 0, { shift: false, toggle: true });
    onItemSelect.mockClear();
    clickWith(row(0));
    expect(onItemSelect).not.toHaveBeenCalled();
  });

  it("a modifier mousedown on the row body is cancelled so the browser does not highlight text", () => {
    mount({ selectedItemKeys: new Set<number>(), onItemSelect: noop });
    for (const init of [{ shiftKey: true }, { metaKey: true }, { ctrlKey: true }]) {
      expect(mouseDown(row(0), init)).toBe(true);
    }
    // Plain press keeps the browser default (drag to copy text).
    expect(mouseDown(row(0), {})).toBe(false);
    // Typing fields keep theirs even with a modifier (select a word, extend).
    expect(mouseDown(field("Description for line 1"), { shiftKey: true })).toBe(false);
    expect(mouseDown(field("Quantity for line 1"), { metaKey: true })).toBe(false);
    const uom = host.querySelector<HTMLSelectElement>('select[aria-label="Unit of measure for line 1"]');
    if (uom === null) throw new Error("no UoM select");
    expect(mouseDown(uom, { shiftKey: true })).toBe(false);
    const menu = host.querySelector<HTMLButtonElement>('button[aria-label="More actions for line 1"]');
    if (menu === null) throw new Error("no menu trigger");
    expect(mouseDown(menu, { shiftKey: true })).toBe(false);
    // The checkbox is not a typing field: shift-click on it must not highlight either.
    const box = host.querySelector<HTMLInputElement>('input[type="checkbox"][aria-label="Select line 1"]');
    if (box === null) throw new Error("no checkbox");
    expect(mouseDown(box, { shiftKey: true })).toBe(true);
  });

  it("without selection wired, a modifier mousedown is left alone", () => {
    mount({ mode: "quotation" });
    expect(mouseDown(host.querySelector<HTMLElement>("[data-quote-line]")!, { shiftKey: true })).toBe(false);
  });

  it("Space toggles and Shift+Space extends from the focused checkbox", () => {
    const onItemSelect = vi.fn();
    mount({ selectedItemKeys: new Set<number>(), onItemSelect });
    const checkbox = host.querySelector<HTMLInputElement>(
      'input[type="checkbox"][aria-label="Select line 1"]'
    );
    if (checkbox === null) throw new Error("no selection checkbox");
    checkbox.focus();
    act(() => {
      checkbox.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: " ",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(onItemSelect).toHaveBeenLastCalledWith(0, 0, {
      shift: false,
      toggle: true,
    });

    act(() => {
      checkbox.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: " ",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(onItemSelect).toHaveBeenLastCalledWith(0, 0, {
      shift: true,
      toggle: false,
    });
  });

  it("styles a selected row with data-selected, accent background and inset bar; the checkbox takes the number's place", () => {
    mount({
      items: [editorItem({ key: 0 }), editorItem({ key: 1 })],
      selectedItemKeys: new Set<number>([0]),
      onItemSelect: noop,
    });
    const selected = row(0);
    expect(selected.getAttribute("data-selected")).toBe("true");
    expect(selected.className).toContain("bg-accent-50");
    const bar = selected.querySelector("[data-selection-bar]");
    expect(bar).not.toBeNull();
    expect(bar?.className).toContain("w-[3px]");
    expect(bar?.className).toContain("bg-accent-600");

    expect(row(1).getAttribute("data-selected")).toBeNull();

    // #722: the checkbox shares the lead cell with the row number. A selected
    // row shows its checked box in place of the number; an unselected row
    // keeps its number while something else is selected and reveals the box
    // on hover or keyboard focus.
    const selectedBox = host.querySelector<HTMLInputElement>(
      'input[type="checkbox"][aria-label="Select line 1"]'
    );
    expect(selectedBox?.checked).toBe(true);
    expect(selectedBox?.className).toContain("opacity-100");
    expect(
      selected.querySelector("[data-po-row-number]")?.className
    ).toContain("invisible");

    const checkbox = host.querySelector<HTMLInputElement>(
      'input[type="checkbox"][aria-label="Select line 2"]'
    );
    if (checkbox === null) throw new Error("no selection checkbox");
    expect(checkbox.checked).toBe(false);
    expect(checkbox.className).toContain("opacity-0");
    expect(checkbox.className).toContain("focus-visible:opacity-100");
    expect(row(1).querySelector("[data-po-row-number]")?.textContent).toBe("2");

    mount({
      items: [editorItem({ key: 0 }), editorItem({ key: 1 })],
      selectedItemKeys: new Set<number>(),
      onItemSelect: noop,
    });
    const idleCheckbox = host.querySelector<HTMLInputElement>(
      'input[type="checkbox"][aria-label="Select line 1"]'
    );
    if (idleCheckbox === null) throw new Error("no selection checkbox");
    expect(idleCheckbox.className).toContain("opacity-0");
    expect(idleCheckbox.className).toContain("group-hover/row:opacity-100");
    expect(idleCheckbox.className).toContain("[@media(pointer:coarse)]:opacity-100");
  });
});

describe("ItemEditor aggregate tree", () => {
  const items = [
    editorItem({ key: 0, no: 1, description: "First" }),
    editorItem({ key: 1, no: 2, description: "Second" }),
    editorItem({ key: 2, no: 3, description: "Loose" }),
  ];

  function mountAggregate(overrides: ItemProps = {}): void {
    mount({
      items,
      aggregateKeyOf: (item) => (item.key === 2 ? "" : "7"),
      renderAggregateHeader: (key, groupItems) => (
        <div id={`po-aggregate-title-${key}`} data-stub-header={key}>
          <span data-stub-count={groupItems.length}>{groupItems.length} items</span>
        </div>
      ),
      ...overrides,
    });
  }

  it("renders one tinted band with role=group, labelled by the header, children on the same columns under a tree guide, and a data-in-aggregate marker", () => {
    mountAggregate();
    const wrapper = host.querySelector<HTMLElement>('[data-aggregate-key="7"]');
    if (wrapper === null) throw new Error("no aggregate container");
    expect(wrapper.getAttribute("role")).toBe("group");
    expect(wrapper.getAttribute("aria-labelledby")).toBe("po-aggregate-title-7");
    // #722: a band in the list, not a card inside it -- a second border and
    // a left margin would shift every child column off the header row's.
    expect(wrapper.className).toContain("bg-accent-50/40");
    expect(wrapper.className).not.toContain("border");

    const header = wrapper.querySelector<HTMLElement>("[data-aggregate-header]");
    if (header === null) throw new Error("no aggregate header wrapper");
    const children = header.nextElementSibling as HTMLElement | null;
    expect(children).not.toBeNull();
    expect(children?.hasAttribute("data-aggregate-children")).toBe(true);
    expect(children?.className).not.toContain("ml-");
    const guide = children?.firstElementChild as HTMLElement | null;
    expect(guide?.getAttribute("aria-hidden")).toBe("true");
    expect(guide?.className).toContain("bg-accent-300");

    const containedDescriptions = Array.from(
      children?.querySelectorAll<HTMLTextAreaElement>(
        '[aria-label^="Description for line"]'
      ) ?? []
    ).map((input) => input.value);
    expect(containedDescriptions).toEqual(["First", "Second"]);

    const markers = Array.from(
      children?.querySelectorAll<HTMLElement>("[data-in-aggregate]") ?? []
    );
    expect(markers).toHaveLength(2);
    expect(markers[0]?.getAttribute("data-in-aggregate")).toBe("");

    const loose = row(2);
    expect(loose.querySelector("[data-in-aggregate]")).toBeNull();
    expect(loose.closest("[data-aggregate-key]")).toBeNull();
  });

  it("collapses children behind a N items hidden summary row and can be toggled", () => {
    const onToggleAggregate = vi.fn();
    mountAggregate({
      collapsedAggregateKeys: new Set<string>(["7"]),
      onToggleAggregate,
    });
    const wrapper = host.querySelector<HTMLElement>('[data-aggregate-key="7"]');
    if (wrapper === null) throw new Error("no aggregate container");
    expect(wrapper.getAttribute("data-collapsed")).toBe("true");
    // Only the loose row's description remains.
    const descriptions = Array.from(
      host.querySelectorAll<HTMLTextAreaElement>(
        '[aria-label^="Description for line"]'
      )
    ).map((input) => input.value);
    expect(descriptions).toEqual(["Loose"]);
    const summary = wrapper.querySelector<HTMLElement>(
      "[data-aggregate-hidden-summary]"
    );
    expect(summary?.textContent).toContain("2 items hidden");
    if (summary === null) throw new Error("no hidden summary");
    clickWith(summary);
    expect(onToggleAggregate).toHaveBeenCalledWith("7");
  });

  it("keeps the header keydown stop and header once per run", () => {
    const bubbled = vi.fn();
    mountAggregate();
    const wrapper = document.createElement("div");
    document.body.appendChild(wrapper);
    wrapper.appendChild(host);
    wrapper.addEventListener("keydown", bubbled);
    const header = host.querySelector<HTMLElement>("[data-aggregate-header]");
    if (header === null) throw new Error("no aggregate header wrapper");
    act(() => {
      header.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      );
    });
    expect(bubbled).not.toHaveBeenCalled();
    expect(host.querySelectorAll("[data-aggregate-header]")).toHaveLength(1);
    wrapper.remove();
  });

  it("shows row tones: error ring and danger bar, warning amber bar, matched success bar", () => {
    mount({
      items: [
        editorItem({ key: 0, description: "Bad" }),
        editorItem({ key: 1, description: "Warn" }),
        editorItem({ key: 2, description: "Match" }),
        editorItem({ key: 3, description: "Plain" }),
      ],
      itemTone: (item) =>
        item.key === 0
          ? "error"
          : item.key === 1
            ? "warning"
            : item.key === 2
              ? "matched"
              : undefined,
    });
    const errorRow = row(0);
    expect(errorRow.getAttribute("data-tone")).toBe("error");
    expect(errorRow.className).toContain("ring-1");
    expect(errorRow.className).toContain("ring-inset");
    expect(errorRow.className).toContain("ring-danger-300");
    const errorBar = errorRow.querySelector("[data-tone-bar]");
    expect(errorBar?.getAttribute("data-tone-bar")).toBe("error");
    expect(errorBar?.className).toContain("bg-danger-500");

    const warningRow = row(1);
    expect(warningRow.getAttribute("data-tone")).toBe("warning");
    expect(
      warningRow.querySelector("[data-tone-bar]")?.className
    ).toContain("bg-internal-400");

    const matchedRow = row(2);
    expect(matchedRow.getAttribute("data-tone")).toBe("matched");
    expect(
      matchedRow.querySelector("[data-tone-bar]")?.className
    ).toContain("bg-success-500");

    expect(row(3).getAttribute("data-tone")).toBeNull();
  });
});

describe("ItemEditor quotation selection", () => {
  const two = [editorItem({ key: 0 }), editorItem({ key: 1, no: 2 })];

  function qrow(key: number): HTMLElement {
    const found = host.querySelector<HTMLElement>(`[data-quote-line="${key}"]`);
    if (found === null) throw new Error(`no quotation row ${key}`);
    return found;
  }

  it("row click, shift click and cmd/ctrl click pass the gesture and index", () => {
    const onItemSelect = vi.fn();
    mount({ mode: "quotation", items: two, selectedItemKeys: new Set<number>(), onItemSelect });
    clickWith(qrow(1));
    expect(onItemSelect).toHaveBeenLastCalledWith(1, 1, { shift: false, toggle: false });
    clickWith(qrow(1), { shiftKey: true });
    expect(onItemSelect).toHaveBeenLastCalledWith(1, 1, { shift: true, toggle: false });
    clickWith(qrow(0), { metaKey: true });
    expect(onItemSelect).toHaveBeenLastCalledWith(0, 0, { shift: false, toggle: true });
    clickWith(qrow(0), { ctrlKey: true });
    expect(onItemSelect).toHaveBeenLastCalledWith(0, 0, { shift: false, toggle: true });
  });

  it("never selects when a field or the row menu was clicked", () => {
    const onItemSelect = vi.fn();
    mount({ mode: "quotation", items: two, selectedItemKeys: new Set<number>(), onItemSelect });
    clickWith(field("Description for line 1"));
    clickWith(field("Quantity for line 1"));
    clickWith(host.querySelector('button[aria-label="More actions for line 1"]')!);
    expect(onItemSelect).not.toHaveBeenCalled();
  });

  it("marks a selected row and shows the checkbox in the number's place", () => {
    mount({ mode: "quotation", items: two, selectedItemKeys: new Set<number>([0]), onItemSelect: noop });
    expect(qrow(0).getAttribute("data-selected")).toBe("true");
    expect(qrow(0).className).toContain("bg-accent-50");
    expect(qrow(0).querySelector("[data-selection-bar]")).not.toBeNull();
    expect(qrow(1).getAttribute("data-selected")).toBeNull();
    const box = host.querySelector<HTMLInputElement>('input[aria-label="Select line 1"]');
    expect(box?.checked).toBe(true);
  });

  it("a split line is selectable from its own row and not from a sub-item row", () => {
    const onItemSelect = vi.fn();
    const split = editorItem({
      key: 0,
      subItems: [
        { id: 1, no: 1, description: "A", qty: "1", uom: "Pc", unitCost: "100", marginEnabled: false, marginPercent: "0", discountEnabled: false, discountPercent: "0", bullets: [] },
      ],
    });
    mount({ mode: "quotation", items: [split, editorItem({ key: 1, no: 2 })], selectedItemKeys: new Set<number>([0]), onItemSelect });
    const line = qrow(0);
    expect(line.getAttribute("data-selected")).toBe("true");
    const head = line.firstElementChild as HTMLElement;
    clickWith(head, { metaKey: true });
    expect(onItemSelect).toHaveBeenLastCalledWith(0, 0, { shift: false, toggle: true });
    onItemSelect.mockClear();
    const sub = line.querySelector<HTMLElement>("[data-quote-sub-row]");
    if (sub !== null) clickWith(sub, { metaKey: true });
    expect(onItemSelect).not.toHaveBeenCalled();
  });
});
