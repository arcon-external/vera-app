// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrencyInfo } from "../format";
import type { GhostGroup, SourceLeaf } from "../poSourceMatch";
import {
  PurchaseOrderGhostPanel,
  PurchaseOrderSelectionBar,
  type PurchaseOrderGhostPanelProps,
  type PurchaseOrderSelectionBarProps,
} from "./PurchaseOrderGhostPanel";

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

function makeLeaf(overrides: Partial<SourceLeaf> = {}): SourceLeaf {
  const itemNo = overrides.itemNo ?? 1;
  const subNo = overrides.subNo === undefined ? null : overrides.subNo;
  const ref = subNo === null ? String(itemNo) : `${itemNo}.${subNo}`;
  return {
    ref,
    itemNo,
    subNo,
    label: ref,
    description: "Widget",
    parentDescription: subNo === null ? "" : "Package",
    groupKey: subNo === null ? "" : `q:${itemNo}`,
    uom: "Pc",
    quotedQuantityScaled: 100_000,
    quotedUnitPriceMinor: 10_000,
    remainingQuantityScaled: null,
    descriptionLines: [],
    ...overrides,
  };
}

function plainGroup(
  itemNo: number,
  overrides: Partial<SourceLeaf> = {}
): GhostGroup {
  const leaf = makeLeaf({ itemNo, ...overrides });
  return {
    key: `ghost-group:${itemNo}`,
    itemNo,
    title: leaf.description,
    leaves: [leaf],
    split: false,
  };
}

function splitGroup(
  itemNo = 2,
  overrides: Partial<SourceLeaf>[] = [{}, {}]
): GhostGroup {
  const leaves = overrides.map((override, index) =>
    makeLeaf({
      itemNo,
      subNo: index + 1,
      parentDescription: "Mounting package",
      description: `Part ${String.fromCharCode(65 + index)}`,
      quotedQuantityScaled: 20_000,
      quotedUnitPriceMinor: 5_000,
      ...override,
    })
  );
  return {
    key: `ghost-group:${itemNo}`,
    itemNo,
    title: "Mounting package",
    leaves,
    split: true,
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

function renderPanel(
  overrides: Partial<PurchaseOrderGhostPanelProps> = {}
): PurchaseOrderGhostPanelProps {
  const props: PurchaseOrderGhostPanelProps = {
    groups: [plainGroup(1, { description: "Widget" })],
    currency: USD,
    selectedRefs: new Set<string>(),
    onSelect: vi.fn(),
    onAdd: vi.fn(),
    onHide: vi.fn(),
    ...overrides,
  };
  act(() => root.render(<PurchaseOrderGhostPanel {...props} />));
  return props;
}

function byLabel<T extends Element = HTMLElement>(label: string): T {
  const found = host.querySelector<T>(`[aria-label="${label}"]`);
  if (found === null) throw new Error(`no element labelled ${label}`);
  return found;
}

/** A button's label without its keycap hint (the bar shows Esc and Delete keys). */
function ownLabel(node: Element): string {
  const clone = node.cloneNode(true) as Element;
  clone.querySelectorAll("kbd").forEach((cap) => cap.remove());
  return (clone.textContent ?? "").trim();
}

function buttonByText(text: string, scope: ParentNode = host): HTMLButtonElement {
  const found = Array.from(scope.querySelectorAll("button")).find(
    (button) => ownLabel(button) === text
  );
  if (found === undefined) throw new Error(`no button with text ${text}`);
  return found;
}

function click(target: Element, init: MouseEventInit = {}): void {
  act(() => {
    target.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        ...init,
      })
    );
  });
}

function keyDown(target: EventTarget, init: KeyboardEventInit): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        ...init,
      })
    );
  });
}

describe("PurchaseOrderGhostPanel rendering", () => {
  it("renders nothing when there are no groups", () => {
    renderPanel({ groups: [] });
    expect(host.querySelector("[data-quotation-ghost-panel]")).toBeNull();
    expect(host.textContent).toBe("");
  });

  it("shows Show N hidden at the end of the header and keeps a one-line header when all groups are hidden", () => {
    const props = renderPanel({
      groups: [],
      hiddenCount: 2,
      onShowHidden: vi.fn(),
    });
    expect(host.querySelector("[data-quotation-ghost-panel]")).not.toBeNull();
    const show = byLabel<HTMLButtonElement>(
      "Show 2 hidden quotation items"
    );
    expect(show.textContent?.trim()).toBe("Show 2 hidden");
    click(show);
    expect(props.onShowHidden).toHaveBeenCalledTimes(1);
    expect(host.querySelectorAll("button")).toHaveLength(1);

    renderPanel({
      groups: [plainGroup(1)],
      hiddenCount: 1,
      onShowHidden: vi.fn(),
    });
    const header = host.querySelector<HTMLElement>(
      "[data-quotation-ghost-panel] > div"
    );
    if (header === null) throw new Error("no ghost panel header");
    const buttons = Array.from(header.querySelectorAll("button"));
    expect(buttons.at(-1)?.getAttribute("aria-label")).toBe(
      "Show 1 hidden quotation items"
    );
    expect(buttons.at(-1)?.textContent?.trim()).toBe("Show 1 hidden");
  });

  it("shows the section header, leaf count, caption and bulk actions", () => {
    const props = renderPanel({
      groups: [
        plainGroup(1, { description: "Widget" }),
        splitGroup(2),
      ],
    });

    expect(host.textContent).toContain("Quotation items not on this order · 3");
    expect(host.textContent).toContain(
      "Unbought items stay in Reports as pipeline. Add what the customer ordered."
    );
    click(buttonByText("Add all"));
    expect(props.onAdd).toHaveBeenCalledWith(["1", "2.1", "2.2"]);
    click(buttonByText("Hide all"));
    expect(props.onHide).toHaveBeenCalledWith(["1", "2.1", "2.2"]);
  });

  it("renders a plain item card with remaining quantity, total, bullets and actions", () => {
    const props = renderPanel({
      groups: [
        plainGroup(3, {
          description: "Cable tray",
          uom: "M",
          quotedQuantityScaled: 100_000,
          remainingQuantityScaled: 40_000,
          quotedUnitPriceMinor: 10_000,
          descriptionLines: [
            "Supply only",
            "Install brackets",
            "Test and tag",
            "Clean up",
          ],
        }),
      ],
    });

    const card = host.querySelector<HTMLElement>('[data-quotation-ghost="3"]');
    if (card === null) throw new Error("no plain ghost card");
    expect(card.className).toContain("border-dashed");
    expect(card.className).toContain("border-accent-300");
    expect(card.className).toContain("bg-accent-50/30");
    expect(card.textContent).toContain("Quotation 3");
    expect(card.textContent).toContain("Cable tray");
    expect(card.textContent).toContain("4 M × $100.00 = $400.00");
    expect(card.textContent).toContain("4 of 10 left");
    expect(card.textContent).toContain("Supply only");
    expect(card.textContent).toContain("Install brackets");
    expect(card.textContent).toContain("Test and tag");
    expect(card.textContent).not.toContain("Clean up");
    expect(card.textContent).toContain("+1 more");
    expect(byLabel<HTMLButtonElement>("Add quotation item 3").textContent).toBe(
      "Add"
    );
    expect(byLabel<HTMLButtonElement>("Hide quotation item 3").textContent).toBe(
      "Hide"
    );

    click(byLabel("Add quotation item 3"));
    expect(props.onAdd).toHaveBeenCalledWith(["3"]);
    click(byLabel("Hide quotation item 3"));
    expect(props.onHide).toHaveBeenCalledWith(["3"]);
  });

  it("uses the quoted quantity when remaining is unknown and omits the left caption", () => {
    renderPanel({
      groups: [
        plainGroup(4, {
          uom: "Pc",
          quotedQuantityScaled: 100_000,
          remainingQuantityScaled: null,
          quotedUnitPriceMinor: 5_000,
        }),
      ],
    });
    const card = host.querySelector('[data-quotation-ghost="4"]');
    if (card === null) throw new Error("no ghost card");
    expect(card.textContent).toContain("10 Pc × $50.00 = $500.00");
    expect(card.textContent).not.toContain("left");
  });

  it("shows no left caption when remaining equals the quoted quantity", () => {
    renderPanel({
      groups: [
        plainGroup(5, {
          quotedQuantityScaled: 100_000,
          remainingQuantityScaled: 100_000,
        }),
      ],
    });
    const card = host.querySelector('[data-quotation-ghost="5"]');
    if (card === null) throw new Error("no ghost card");
    expect(card.textContent).not.toContain("left");
  });

  it("renders a split item card with its title, parts caption, leaf list and actions", () => {
    const props = renderPanel({
      groups: [
        splitGroup(2, [
          {
            description: "Part A",
            quotedQuantityScaled: 20_000,
            remainingQuantityScaled: 10_000,
            quotedUnitPriceMinor: 5_000,
          },
          {
            description: "Part B",
            quotedQuantityScaled: 30_000,
            remainingQuantityScaled: null,
            quotedUnitPriceMinor: 2_000,
          },
        ]),
      ],
    });

    const card = host.querySelector<HTMLElement>('[data-quotation-ghost="2"]');
    if (card === null) throw new Error("no split ghost card");
    expect(card.textContent).toContain("Mounting package");
    expect(card.textContent).toContain("2 of 2 parts");
    expect(card.textContent).toContain("Quotation 2.1");
    expect(card.textContent).toContain("Part A");
    expect(card.textContent).toContain("1 Pc × $50.00 = $50.00");
    expect(card.textContent).toContain("1 of 2 left");
    expect(card.textContent).toContain("Quotation 2.2");
    expect(card.textContent).toContain("3 Pc × $20.00 = $60.00");

    click(byLabel("Add quotation item 2.1"));
    expect(props.onAdd).toHaveBeenLastCalledWith(["2.1"]);
    click(byLabel("Hide quotation item 2.2"));
    expect(props.onHide).toHaveBeenLastCalledWith(["2.2"]);
    click(byLabel("Add all parts of quotation item 2"));
    expect(props.onAdd).toHaveBeenLastCalledWith(["2.1", "2.2"]);
    click(byLabel("Hide all parts of quotation item 2"));
    expect(props.onHide).toHaveBeenLastCalledWith(["2.1", "2.2"]);
  });

  it("counts the shown leaves against the part numbers for a partially bought split item", () => {
    renderPanel({
      groups: [
        splitGroup(2, [
          {
            subNo: 2,
            description: "Part B",
          },
        ]),
      ],
    });
    const card = host.querySelector('[data-quotation-ghost="2"]');
    if (card === null) throw new Error("no split ghost card");
    expect(card.textContent).toContain("1 of 2 parts");
  });
});

describe("PurchaseOrderGhostPanel selection", () => {
  it("selects a plain card from its background with shift and toggle modifiers", () => {
    const props = renderPanel({
      groups: [plainGroup(3, { description: "Cable tray" })],
    });

    const card = host.querySelector<HTMLElement>('[data-quotation-ghost="3"]');
    if (card === null) throw new Error("no ghost card");
    click(card);
    expect(props.onSelect).toHaveBeenLastCalledWith("3", {
      shift: false,
      toggle: false,
    });
    click(card, { shiftKey: true });
    expect(props.onSelect).toHaveBeenLastCalledWith("3", {
      shift: true,
      toggle: false,
    });
    click(card, { metaKey: true });
    expect(props.onSelect).toHaveBeenLastCalledWith("3", {
      shift: false,
      toggle: true,
    });
    click(card, { ctrlKey: true });
    expect(props.onSelect).toHaveBeenLastCalledWith("3", {
      shift: false,
      toggle: true,
    });
    expect(props.onAdd).not.toHaveBeenCalled();
    expect(props.onHide).not.toHaveBeenCalled();
  });

  it("uses checkbox click and Shift-click gestures and toggles from Space", () => {
    const props = renderPanel({
      groups: [plainGroup(3)],
    });
    const box = byLabel<HTMLInputElement>("Select quotation item 3");
    expect(box.type).toBe("checkbox");
    expect(box.checked).toBe(false);

    click(box, { shiftKey: false });
    expect(props.onSelect).toHaveBeenLastCalledWith("3", {
      shift: false,
      toggle: true,
    });
    click(box, { shiftKey: true });
    expect(props.onSelect).toHaveBeenLastCalledWith("3", {
      shift: true,
      toggle: false,
    });
    keyDown(box, { key: " " });
    expect(props.onSelect).toHaveBeenLastCalledWith("3", {
      shift: false,
      toggle: true,
    });
  });

  it("never selects when a button inside the card is clicked", () => {
    const props = renderPanel({
      groups: [plainGroup(3)],
    });
    click(byLabel("Add quotation item 3"));
    click(byLabel("Hide quotation item 3"));
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(props.onAdd).toHaveBeenCalledWith(["3"]);
    expect(props.onHide).toHaveBeenCalledWith(["3"]);
  });

  it("selects split leaf rows from their background and checkboxes without selecting the group header", () => {
    const props = renderPanel({
      groups: [splitGroup(2)],
    });
    const checkbox = byLabel<HTMLInputElement>("Select quotation item 2.1");
    const row = checkbox.closest("li");
    if (row === null) throw new Error("no leaf row");
    click(row);
    expect(props.onSelect).toHaveBeenLastCalledWith("2.1", {
      shift: false,
      toggle: false,
    });
    click(row, { metaKey: true });
    expect(props.onSelect).toHaveBeenLastCalledWith("2.1", {
      shift: false,
      toggle: true,
    });
    click(checkbox, { shiftKey: true });
    expect(props.onSelect).toHaveBeenLastCalledWith("2.1", {
      shift: true,
      toggle: false,
    });

    const title = Array.from(host.querySelectorAll("p")).find(
      (node) => node.textContent === "Mounting package"
    );
    if (title === undefined) throw new Error("no split title");
    const before = (props.onSelect as ReturnType<typeof vi.fn>).mock.calls
      .length;
    click(title);
    expect(
      (props.onSelect as ReturnType<typeof vi.fn>).mock.calls.length
    ).toBe(before);
  });

  it("marks the selected card and leaf with data-selected, tint and ring", () => {
    renderPanel({
      groups: [plainGroup(3)],
      selectedRefs: new Set(["3"]),
    });
    const card = host.querySelector<HTMLElement>('[data-quotation-ghost="3"]');
    if (card === null) throw new Error("no ghost card");
    expect(card.getAttribute("data-selected")).toBe("true");
    expect(card.className).toContain("bg-accent-50");
    expect(card.className).toMatch(/\bring-/);
    expect(byLabel<HTMLInputElement>("Select quotation item 3").checked).toBe(
      true
    );

    act(() => root.unmount());
    root = createRoot(host);
    renderPanel({
      groups: [splitGroup(2)],
      selectedRefs: new Set(["2.2"]),
    });
    const selected = host.querySelectorAll<HTMLElement>('[data-selected="true"]');
    expect(selected).toHaveLength(1);
    expect(selected[0].textContent).toContain("Part B");
    expect(selected[0].className).toContain("bg-accent-50");
    expect(selected[0].className).toMatch(/\bring-/);
  });
});

describe("PurchaseOrderGhostPanel tutorial anchors", () => {
  it("places the accept and reject anchors on the first card only in tutorial mode", () => {
    renderPanel({
      groups: [plainGroup(1), plainGroup(2)],
      tutorial: true,
    });
    const first = host.querySelector<HTMLElement>('[data-quotation-ghost="1"]');
    const second = host.querySelector<HTMLElement>('[data-quotation-ghost="2"]');
    if (first === null || second === null) throw new Error("missing cards");
    expect(
      first.querySelector('[data-tutorial="po-ghost-accept"]')?.getAttribute(
        "aria-label"
      )
    ).toBe("Add quotation item 1");
    expect(
      first.querySelector('[data-tutorial="po-ghost-reject"]')?.getAttribute(
        "aria-label"
      )
    ).toBe("Hide quotation item 1");
    expect(second.querySelector("[data-tutorial]")).toBeNull();
    expect(first.getAttribute("data-quotation-ghost")).toBe("1");
    expect(second.getAttribute("data-quotation-ghost")).toBe("2");
  });

  it("puts the anchors on the first split card's group actions", () => {
    renderPanel({
      groups: [splitGroup(2), plainGroup(3)],
      tutorial: true,
    });
    const first = host.querySelector<HTMLElement>('[data-quotation-ghost="2"]');
    if (first === null) throw new Error("missing split card");
    expect(
      first.querySelector('[data-tutorial="po-ghost-accept"]')?.getAttribute(
        "aria-label"
      )
    ).toBe("Add all parts of quotation item 2");
    expect(
      first.querySelector('[data-tutorial="po-ghost-reject"]')?.getAttribute(
        "aria-label"
      )
    ).toBe("Hide all parts of quotation item 2");
    const plain = host.querySelector<HTMLElement>('[data-quotation-ghost="3"]');
    expect(plain?.querySelector("[data-tutorial]")).toBeNull();
  });

  it("adds no tutorial anchors outside tutorial mode", () => {
    renderPanel({
      groups: [plainGroup(1), splitGroup(2)],
    });
    expect(host.querySelector("[data-tutorial]")).toBeNull();
  });
});

describe("PurchaseOrderSelectionBar", () => {
  function renderBar(
    overrides: Partial<PurchaseOrderSelectionBarProps> = {}
  ): PurchaseOrderSelectionBarProps {
    const props: PurchaseOrderSelectionBarProps = {
      count: 1,
      canAggregate: false,
      matchedCount: 0,
      ghostCount: 0,
      onAggregate: vi.fn(),
      onDelete: vi.fn(),
      onClear: vi.fn(),
      ...overrides,
    };
    act(() => root.render(<PurchaseOrderSelectionBar {...props} />));
    return props;
  }

  function dialog(): HTMLElement | null {
    return host.querySelector<HTMLElement>('[role="dialog"]');
  }

  function dialogButton(name: string): HTMLButtonElement {
    const open = dialog();
    if (open === null) throw new Error("no dialog");
    return buttonByText(name, open);
  }

  it("renders nothing when the selection is empty", () => {
    renderBar({ count: 0 });
    expect(host.querySelector("[data-po-selection-bar]")).toBeNull();
    expect(host.textContent).toBe("");
  });

  it("renders the sticky toolbar with count, aggregate, clear with Esc hint and delete", () => {
    const props = renderBar({ count: 2, canAggregate: true });
    const bar = host.querySelector<HTMLElement>("[data-po-selection-bar]");
    if (bar === null) throw new Error("no selection bar");
    expect(bar.getAttribute("role")).toBe("toolbar");
    expect(bar.getAttribute("aria-label")).toBe("Selection actions");
    expect(bar.className).toContain("sticky");
    // #746: below the measured shell header, never under it (was top-2).
    expect(bar.className).toContain("top-[calc(var(--shell-header-h,64px)+0.5rem)]");
    expect(bar.className).toContain("z-20");
    expect(bar.className).toContain("rounded-xl");
    expect(bar.className).toContain("bg-accent-700");
    expect(bar.className).toContain("text-white");
    expect(bar.className).toContain("shadow-pop");
    expect(bar.className).toContain("motion-safe:animate-status-in");
    expect(bar.textContent).toContain("2 selected");

    const clear = Array.from(bar.querySelectorAll("button")).find((button) =>
      (button.textContent ?? "").includes("Clear")
    );
    if (clear === undefined) throw new Error("no Clear button");
    expect(clear.textContent).toContain("Esc");
    click(clear);
    expect(props.onClear).toHaveBeenCalledTimes(1);

    click(buttonByText("Aggregate"));
    expect(props.onAggregate).toHaveBeenCalledTimes(1);
  });

  it("disables Aggregate below two selected items with the tooltip", () => {
    const props = renderBar({ count: 1, canAggregate: false });
    const aggregate = buttonByText("Aggregate");
    expect(aggregate.disabled).toBe(true);
    expect(aggregate.getAttribute("title")).toBe("Select two or more items");
    click(aggregate);
    expect(props.onAggregate).not.toHaveBeenCalled();

    act(() => root.unmount());
    root = createRoot(host);
    const two = renderBar({ count: 2, canAggregate: true });
    const enabled = buttonByText("Aggregate");
    expect(enabled.disabled).toBe(false);
    expect(enabled.getAttribute("title")).not.toBe("Select two or more items");
    click(enabled);
    expect(two.onAggregate).toHaveBeenCalledTimes(1);
  });

  it("deletes directly when no selected line is matched to a quotation", () => {
    const props = renderBar({
      count: 2,
      matchedCount: 0,
      ghostCount: 0,
      canAggregate: true,
    });
    const del = buttonByText("Delete");
    expect(del).toBeDefined();
    click(del);
    expect(props.onDelete).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });

  it("labels a ghosts-only selection Hide and hides it without confirming", () => {
    const props = renderBar({
      count: 2,
      matchedCount: 0,
      ghostCount: 2,
      canAggregate: true,
    });
    const hide = buttonByText("Hide");
    expect(hide).toBeDefined();
    expect(
      Array.from(host.querySelectorAll("button")).some(
        (button) => ownLabel(button) === "Delete"
      )
    ).toBe(false);
    click(hide);
    expect(props.onDelete).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });

  it("still uses Delete for a mixed ghost and extra-line selection", () => {
    const props = renderBar({
      count: 2,
      matchedCount: 0,
      ghostCount: 1,
      canAggregate: true,
    });
    click(buttonByText("Delete"));
    expect(props.onDelete).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });

  it("confirms before deleting matched lines and cancels without deleting", () => {
    const props = renderBar({
      count: 3,
      matchedCount: 2,
      ghostCount: 0,
      canAggregate: true,
    });
    click(buttonByText("Delete"));
    const open = dialog();
    if (open === null) throw new Error("no confirm dialog");
    expect(open.textContent).toContain(
      "Delete 3 lines? 2 are matched to quotation items — they return to the pipeline."
    );
    expect(props.onDelete).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(dialogButton("Cancel"));

    click(dialogButton("Cancel"));
    expect(dialog()).toBeNull();
    expect(props.onDelete).not.toHaveBeenCalled();
    expect(props.onClear).not.toHaveBeenCalled();

    click(buttonByText("Delete"));
    const again = dialog();
    if (again === null) throw new Error("no confirm dialog on second open");
    click(dialogButton("Delete"));
    expect(props.onDelete).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });

  it("uses singular wording for one matched line", () => {
    renderBar({ count: 1, matchedCount: 1, ghostCount: 0 });
    click(buttonByText("Delete"));
    const open = dialog();
    if (open === null) throw new Error("no confirm dialog");
    expect(open.textContent).toContain(
      "Delete 1 line? 1 is matched to quotation items — they return to the pipeline."
    );
  });

  it("cancels the confirm with Escape and clears the selection on Escape inside the bar", () => {
    const props = renderBar({ count: 3, matchedCount: 2, ghostCount: 0 });
    click(buttonByText("Delete"));
    expect(dialog()).not.toBeNull();
    keyDown(document, { key: "Escape" });
    expect(dialog()).toBeNull();
    expect(props.onDelete).not.toHaveBeenCalled();
    expect(props.onClear).not.toHaveBeenCalled();

    keyDown(buttonByText("Aggregate"), { key: "Escape" });
    expect(props.onClear).toHaveBeenCalledTimes(1);
  });

  it("traps Tab focus inside the confirm dialog", () => {
    renderBar({ count: 2, matchedCount: 1, ghostCount: 0, canAggregate: true });
    click(buttonByText("Delete"));
    const cancel = dialogButton("Cancel");
    const confirm = dialogButton("Delete");
    expect(document.activeElement).toBe(cancel);

    confirm.focus();
    keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(cancel);

    cancel.focus();
    keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(confirm);

    buttonByText("Aggregate").focus();
    keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(cancel);
  });
});
