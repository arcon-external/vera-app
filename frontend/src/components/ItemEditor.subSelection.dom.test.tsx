// @vitest-environment jsdom
// #747: sub-items and sub-sub-items are selectable in both editors, with the
// same checkbox, alignment and click-anywhere row behaviour as the lines.
// The harness wires ItemEditor to the real selection tree, so these tests
// pin the editor's wiring and the tree rules together.
import { act, useMemo, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { EditorItem, EditorSubItem } from "./ItemEditor";
import { ItemEditor } from "./ItemEditor";
import { clearSelection, type SelectionState } from "../lineSelection";
import {
  applyTreeSelection,
  buildSelectionTree,
  rowSelectionStates,
} from "../selectionTree";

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
    unitPrice: subItems.length > 0 ? "" : "1000",
    marginEnabled: false,
    marginPercent: "0",
    discountEnabled: false,
    discountPercent: "0",
    subItems,
    showSubPrices: false,
  };
}

const ITEMS = [item(0), item(1, [sub(10, ["Scope a", "Scope b"]), sub(11), sub(12)])];

type Mode = "quotation" | "purchase-order";

let latest: SelectionState = clearSelection();

function Harness({ mode }: { mode: Mode }) {
  const [selection, setSelection] = useState<SelectionState>(clearSelection);
  latest = selection;
  const tree = useMemo(() => buildSelectionTree(ITEMS), []);
  const rowSelection = useMemo(
    () => rowSelectionStates(selection.selected, tree),
    [selection.selected, tree]
  );
  return (
    <ItemEditor
      items={ITEMS}
      uomOptions={UOMS}
      mode={mode}
      rowSelection={rowSelection}
      onRowSelect={(key, gesture) =>
        setSelection((current) => applyTreeSelection(current, key, tree, gesture))
      }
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
    />
  );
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
});

function checkbox(label: string): HTMLInputElement {
  const found = host.querySelector<HTMLInputElement>(
    `input[type="checkbox"][aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no checkbox ${label}`);
  return found;
}

function click(target: Element, init: MouseEventInit = {}) {
  act(() => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
  });
}

function mousedown(target: Element, init: MouseEventInit = {}): boolean {
  const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event.defaultPrevented;
}

function rowOf(label: string): HTMLElement {
  const row = checkbox(label).closest<HTMLElement>("[data-row-select]");
  if (row === null) throw new Error(`no selectable row around ${label}`);
  return row;
}

const LINE2 = "Select line 2";
const SUB1 = "Select sub-item 1 of line 2";
const SUB2 = "Select sub-item 2 of line 2";
const SUB3 = "Select sub-item 3 of line 2";
const SUBSUB1 = "Select sub-sub-item 1 for sub-item 1 of line 2";

describe.each<Mode>(["quotation", "purchase-order"])("%s sub-item selection", (mode) => {
  it("every sub-item and sub-sub-item has its own checkbox in the lead column", () => {
    act(() => root.render(<Harness mode={mode} />));
    for (const label of [LINE2, SUB1, SUB2, SUB3, SUBSUB1]) {
      const box = checkbox(label);
      expect(box.closest("[data-selection-rail]")).not.toBeNull();
    }
    expect(checkbox(SUB1).closest("[data-selection-rail]")?.className).toContain(
      "@3xl:col-start-1"
    );
  });

  it("selecting a parent checks it and every descendant", () => {
    act(() => root.render(<Harness mode={mode} />));
    click(checkbox(LINE2));
    for (const label of [LINE2, SUB1, SUB2, SUB3, SUBSUB1]) {
      expect(checkbox(label).checked).toBe(true);
    }
    expect(rowOf(SUB2).getAttribute("data-selected")).toBe("true");
  });

  it("children-only selection leaves the parent unchecked and mixed", () => {
    act(() => root.render(<Harness mode={mode} />));
    click(checkbox(SUB1));
    click(checkbox(SUB2));
    click(checkbox(SUB3));
    const parent = checkbox(LINE2);
    expect(parent.checked).toBe(false);
    expect(parent.indeterminate).toBe(true);
    expect(parent.getAttribute("data-selection-state")).toBe("mixed");
    expect(rowOf(LINE2).getAttribute("data-selected")).toBeNull();
  });

  it("clicking a mixed parent selects it and all of its descendants", () => {
    act(() => root.render(<Harness mode={mode} />));
    click(checkbox(SUBSUB1));
    expect(checkbox(SUB1).indeterminate).toBe(true);
    click(checkbox(LINE2));
    expect(checkbox(LINE2).checked).toBe(true);
    expect(checkbox(LINE2).indeterminate).toBe(false);
    expect(checkbox(SUB3).checked).toBe(true);
  });

  it("unchecking a child of a selected parent makes the parent mixed, the rest stay", () => {
    act(() => root.render(<Harness mode={mode} />));
    click(checkbox(LINE2));
    click(checkbox(SUB2));
    expect(checkbox(LINE2).indeterminate).toBe(true);
    expect(checkbox(SUB1).checked).toBe(true);
    expect(checkbox(SUB3).checked).toBe(true);
    expect(checkbox(SUB2).checked).toBe(false);
  });

  it("a click on a sub-item row selects the sub-item, never its parent", () => {
    act(() => root.render(<Harness mode={mode} />));
    const subRow = rowOf(SUB2);
    click(subRow);
    expect([...latest.selected]).toEqual(["sub:1:11"]);
  });

  it("Cmd/Ctrl-click toggles one row; Shift-click takes the sibling range", () => {
    act(() => root.render(<Harness mode={mode} />));
    click(rowOf(SUB1));
    click(rowOf(SUB3), { shiftKey: true });
    expect([...latest.selected].sort()).toEqual(
      ["sub:1:10", "sub:1:11", "sub:1:12", "subsub:1:10:0", "subsub:1:10:1"].sort()
    );
    click(rowOf(SUB2), { metaKey: true });
    expect(latest.selected.has("sub:1:11")).toBe(false);
    click(rowOf(SUB2), { ctrlKey: true });
    expect(latest.selected.has("sub:1:11")).toBe(true);
  });

  it("Shift-click from another level acts as Cmd-click", () => {
    act(() => root.render(<Harness mode={mode} />));
    click(checkbox("Select line 1"));
    click(rowOf(SUB2), { shiftKey: true });
    expect([...latest.selected].sort()).toEqual(["item:0", "sub:1:11"].sort());
  });

  it("a modifier press on a sub-item row never starts a text highlight", () => {
    act(() => root.render(<Harness mode={mode} />));
    expect(mousedown(rowOf(SUB2), { shiftKey: true })).toBe(true);
    expect(mousedown(rowOf(SUBSUB1), { shiftKey: true })).toBe(true);
  });
});
