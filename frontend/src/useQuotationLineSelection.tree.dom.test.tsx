// @vitest-environment jsdom
// #747: the quotation editor's selection covers sub-items and sub-sub-items:
// the bar counts both kinds, Delete (bar or key) removes exactly the selected
// rows, and the shared Undo restores everything.
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ItemEditor, type EditorItem, type EditorSubItem } from "./components/ItemEditor";
import { LineDeleteNotice, LineSelectionBar } from "./components/LineSelectionBar";
import { useQuotationLineSelection } from "./useQuotationLineSelection";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const noop = () => {};
const UOMS = [{ value: "Lot", label: "Lot" }];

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

const INITIAL = [item(0), item(1, [sub(10, ["a", "b"]), sub(11), sub(12)])];
let current: EditorItem[] = [];

function Harness({ initial = INITIAL }: { initial?: EditorItem[] }) {
  const [items, setItems] = useState(initial);
  current = items;
  const selection = useQuotationLineSelection(items, setItems);
  return (
    <div>
      <LineSelectionBar
        count={selection.count}
        summary={selection.summary}
        onDelete={selection.deleteSelected}
        onClear={selection.clear}
        canMoveUp={selection.selectionActions.canMoveUp}
        canMoveDown={selection.selectionActions.canMoveDown}
        onMoveUp={selection.selectionActions.moveUp}
        onMoveDown={selection.selectionActions.moveDown}
      />
      <LineDeleteNotice
        notice={selection.notice}
        onUndo={selection.undo}
        onDismiss={selection.dismissNotice}
      />
      <ItemEditor
        items={items}
        uomOptions={UOMS}
        rowSelection={selection.rowSelection}
        onRowSelect={selection.onRowSelect}
        selectionActions={selection.selectionActions}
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
    </div>
  );
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  window.localStorage.clear();
  vi.spyOn(window.navigator, "platform", "get").mockReturnValue("Win32");
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function mount(initial?: EditorItem[]) {
  act(() => root.render(<Harness initial={initial} />));
}
function box(label: string): HTMLInputElement {
  const found = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (found === null) throw new Error(`no checkbox ${label}`);
  return found;
}
function click(target: Element) {
  act(() => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}
function press(key: string) {
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}
const barText = () => host.querySelector("[data-line-selection-bar]")?.textContent ?? "";
const noticeText = () => host.querySelector("[data-line-delete-notice]")?.textContent ?? "";
const undo = () => host.querySelector<HTMLButtonElement>('button[aria-label="Undo delete"]');
const subIds = () => current[1]?.subItems.map((entry) => entry.id);

describe("quotation sub-item selection, delete and undo (#747)", () => {
  it("the bar counts lines and sub-items; just sub-items when no line is selected", () => {
    mount();
    click(box("Select sub-item 1 of line 2"));
    click(box("Select sub-item 3 of line 2"));
    expect(barText()).toContain("2 sub-items selected");
    expect(barText()).not.toContain("line");
    click(box("Select line 1"));
    expect(barText()).toContain("1 line · 2 sub-items selected");
  });

  it("a selected split line counts as one line: its sub-items come with it", () => {
    mount();
    click(box("Select line 2"));
    expect(barText()).toContain("1 line selected");
  });

  it("Delete removes exactly the selected sub-items and sub-sub-items; Undo restores all", () => {
    mount();
    click(box("Select sub-item 2 of line 2"));
    click(box("Select sub-sub-item 2 for sub-item 1 of line 2"));
    press("Delete");
    expect(subIds()).toEqual([10, 12]);
    expect(current[1].subItems[0].bullets).toEqual(["a"]);
    expect(current.map((entry) => entry.key)).toEqual([0, 1]);
    expect(noticeText()).toContain("1 sub-item · 1 sub-sub-item deleted");
    act(() => undo()?.click());
    expect(current).toEqual(INITIAL);
  });

  it("Undo of a mixed delete (parent unchecked, children checked) restores everything", () => {
    mount();
    click(box("Select line 2"));
    click(box("Select sub-item 1 of line 2"));
    expect(box("Select line 2").indeterminate).toBe(true);
    // #746: Move comes first in the bar now; this is its Delete.
    act(() =>
      Array.from(host.querySelectorAll<HTMLButtonElement>("[data-line-selection-bar] button"))
        .find((button) => button.textContent?.startsWith("Delete"))
        ?.click()
    );
    expect(subIds()).toEqual([10]);
    expect(current[1].subItems[0].bullets).toEqual(["a", "b"]);
    act(() => undo()?.click());
    expect(current).toEqual(INITIAL);
  });

  it("deleting every child leaves the line with none, exactly as deleting each one would", () => {
    mount();
    click(box("Select sub-item 1 of line 2"));
    click(box("Select sub-item 2 of line 2"));
    click(box("Select sub-item 3 of line 2"));
    press("Delete");
    expect(current.map((entry) => entry.key)).toEqual([0, 1]);
    expect(current[1].subItems).toEqual([]);
    expect(current[1].qty).toBe("1");
    expect(host.querySelector('[aria-label="Unit price for line 2"]')).not.toBeNull();
  });

  it("a quotation still keeps at least one line", () => {
    mount();
    click(box("Select line 1"));
    click(box("Select line 2"));
    press("Delete");
    expect(current.map((entry) => entry.key)).toEqual([0]);
    expect(noticeText()).toContain("line 1 kept: a quotation needs at least one line");
  });

  it("Esc clears a sub-item selection", () => {
    mount();
    click(box("Select sub-item 1 of line 2"));
    press("Escape");
    expect(host.querySelector("[data-line-selection-bar]")).toBeNull();
    expect(box("Select sub-item 1 of line 2").checked).toBe(false);
  });
});

// #746: the bar moves a contiguous same-parent block one place; so does
// Alt+↑/↓ from a field in a selected row.
describe("quotation selection: Move up / Move down (#746)", () => {
  const bar = (name: string) =>
    host.querySelector<HTMLButtonElement>(
      `[data-line-selection-bar] button[aria-label="${name}"]`
    );

  it("moves a selected block of sub-items, and the selection stays on them", () => {
    mount();
    click(box("Select sub-item 2 of line 2"));
    click(box("Select sub-item 3 of line 2"));
    expect(bar("Move selection down")?.disabled).toBe(true);
    act(() => bar("Move selection up")?.click());
    expect(subIds()).toEqual([11, 12, 10]);
    expect(barText()).toContain("2 sub-items selected");
    expect(box("Select sub-item 1 of line 2").checked).toBe(true);
    expect(box("Select sub-item 3 of line 2").checked).toBe(false);
  });

  it("a block that is not contiguous cannot move", () => {
    mount();
    click(box("Select sub-item 1 of line 2"));
    click(box("Select sub-item 3 of line 2"));
    expect(bar("Move selection up")?.disabled).toBe(true);
    expect(bar("Move selection down")?.disabled).toBe(true);
  });

  it("moves sub-sub-items and the selection follows them", () => {
    mount();
    click(box("Select sub-sub-item 2 for sub-item 1 of line 2"));
    act(() => bar("Move selection up")?.click());
    expect(current[1].subItems[0].bullets).toEqual(["b", "a"]);
    expect(box("Select sub-sub-item 1 for sub-item 1 of line 2").checked).toBe(true);
    expect(box("Select sub-sub-item 2 for sub-item 1 of line 2").checked).toBe(false);
  });

  it("Alt+↑ in a field of a selected row moves the whole block", () => {
    mount();
    click(box("Select sub-item 2 of line 2"));
    click(box("Select sub-item 3 of line 2"));
    const description = host.querySelector<HTMLElement>(
      '[aria-label="Description for sub-item 3 of line 2"]'
    );
    act(() => {
      description?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true, cancelable: true })
      );
    });
    expect(subIds()).toEqual([11, 12, 10]);
  });
});
