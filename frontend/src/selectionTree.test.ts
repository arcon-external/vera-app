import { describe, expect, it } from "vitest";
import {
  applyTreeSelection,
  buildSelectionTree,
  describeSelection,
  lineRowKey,
  planBlockMove,
  planTreeDelete,
  pruneTreeSelection,
  rowSelectionStates,
  selectionRoots,
  subRowKey,
  subSubRowKey,
} from "./selectionTree";
import { clearSelection } from "./lineSelection";

// Line 1 plain; line 2 split into subs 10 (two sub-sub-items) and 11; line 3 plain.
const items = [
  { key: 1, subItems: [] },
  {
    key: 2,
    subItems: [
      { id: 10, bullets: ["a", "b"] },
      { id: 11, bullets: [] },
      { id: 12, bullets: [] },
    ],
  },
  { key: 3, subItems: [] },
];
const tree = buildSelectionTree(items, ["ghost:9.0"]);
const plain = { shift: false, toggle: false };
const toggle = { shift: false, toggle: true };
const shift = { shift: true, toggle: false };

const L2 = lineRowKey(2);
const S10 = subRowKey(2, 10);
const S11 = subRowKey(2, 11);
const S12 = subRowKey(2, 12);
const B0 = subSubRowKey(2, 10, 0);
const B1 = subSubRowKey(2, 10, 1);

function selectedOf(state: { selected: ReadonlySet<string> }) {
  return [...state.selected].sort();
}

describe("applyTreeSelection", () => {
  it("selecting a parent selects it and every descendant", () => {
    const next = applyTreeSelection(clearSelection(), L2, tree, toggle);
    expect(selectedOf(next)).toEqual([B0, B1, L2, S10, S11, S12].sort());
    expect(rowSelectionStates(next.selected, tree).get(L2)).toBe("checked");
  });

  it("selecting children never selects the parent; the parent shows mixed", () => {
    let state = applyTreeSelection(clearSelection(), S10, tree, toggle);
    state = applyTreeSelection(state, S11, tree, toggle);
    state = applyTreeSelection(state, S12, tree, toggle);
    expect(state.selected.has(L2)).toBe(false);
    const states = rowSelectionStates(state.selected, tree);
    expect(states.get(L2)).toBe("mixed");
    expect(states.get(S10)).toBe("checked");
    expect(states.get(B0)).toBe("checked");
  });

  it("clicking a mixed parent selects the parent and all of its descendants", () => {
    let state = applyTreeSelection(clearSelection(), B0, tree, toggle);
    expect(rowSelectionStates(state.selected, tree).get(S10)).toBe("mixed");
    expect(rowSelectionStates(state.selected, tree).get(L2)).toBe("mixed");
    state = applyTreeSelection(state, L2, tree, toggle);
    expect(selectedOf(state)).toEqual([B0, B1, L2, S10, S11, S12].sort());
  });

  it("unchecking a child of a selected parent unselects the parent; the other descendants stay", () => {
    let state = applyTreeSelection(clearSelection(), L2, tree, toggle);
    state = applyTreeSelection(state, S11, tree, toggle);
    expect(selectedOf(state)).toEqual([B0, B1, S10, S12].sort());
    expect(rowSelectionStates(state.selected, tree).get(L2)).toBe("mixed");
  });

  it("unchecking a sub-sub-item unselects its sub-item and line too", () => {
    let state = applyTreeSelection(clearSelection(), L2, tree, toggle);
    state = applyTreeSelection(state, B1, tree, toggle);
    expect(selectedOf(state)).toEqual([B0, S11, S12].sort());
  });

  it("a plain click selects only that row and its descendants", () => {
    let state = applyTreeSelection(clearSelection(), lineRowKey(1), tree, toggle);
    state = applyTreeSelection(state, S10, tree, plain);
    expect(selectedOf(state)).toEqual([B0, B1, S10].sort());
  });

  it("shift selects a range among siblings, each with its descendants", () => {
    let state = applyTreeSelection(clearSelection(), S10, tree, plain);
    state = applyTreeSelection(state, S12, tree, shift);
    expect(selectedOf(state)).toEqual([B0, B1, S10, S11, S12].sort());
    expect(state.selected.has(L2)).toBe(false);
  });

  it("shift across levels acts as a cmd-click", () => {
    let state = applyTreeSelection(clearSelection(), lineRowKey(1), tree, plain);
    state = applyTreeSelection(state, S11, tree, shift);
    expect(selectedOf(state)).toEqual([lineRowKey(1), S11].sort());
    expect(state.anchor).toBe(S11);
  });

  it("shift over top-level lines takes the whole lines between, ghosts included", () => {
    let state = applyTreeSelection(clearSelection(), lineRowKey(1), tree, plain);
    state = applyTreeSelection(state, "ghost:9.0", tree, shift);
    expect(selectedOf(state)).toEqual(
      [lineRowKey(1), L2, S10, S11, S12, B0, B1, lineRowKey(3), "ghost:9.0"].sort()
    );
  });
});

describe("selectionRoots and describeSelection", () => {
  it("a selected line covers its descendants: one root", () => {
    const state = applyTreeSelection(clearSelection(), L2, tree, toggle);
    expect(selectionRoots(state.selected, tree)).toEqual([L2]);
  });

  it("children selected alone are their own roots, in display order", () => {
    let state = applyTreeSelection(clearSelection(), S12, tree, toggle);
    state = applyTreeSelection(state, B1, tree, toggle);
    state = applyTreeSelection(state, lineRowKey(3), tree, toggle);
    expect(selectionRoots(state.selected, tree)).toEqual([B1, S12, lineRowKey(3)]);
  });

  it("counts both kinds, and only the non-zero ones", () => {
    expect(describeSelection({ lines: 2, subItems: 3 })).toBe("2 lines · 3 sub-items");
    expect(describeSelection({ lines: 0, subItems: 3 })).toBe("3 sub-items");
    expect(describeSelection({ lines: 1, subItems: 0 })).toBe("1 line");
    expect(describeSelection({ lines: 0, subItems: 1, subSubItems: 2 })).toBe(
      "1 sub-item · 2 sub-sub-items"
    );
    expect(describeSelection({ lines: 1, quotationItems: 2 })).toBe(
      "1 line · 2 quotation items"
    );
  });
});

describe("pruneTreeSelection", () => {
  it("drops rows that no longer exist and keeps the same state when nothing changed", () => {
    const state = applyTreeSelection(clearSelection(), L2, tree, toggle);
    expect(pruneTreeSelection(state, tree)).toBe(state);
    const smaller = buildSelectionTree([{ key: 1, subItems: [] }]);
    const pruned = pruneTreeSelection(state, smaller);
    expect(pruned.selected.size).toBe(0);
    expect(pruned.anchor).toBeNull();
  });
});

describe("planTreeDelete", () => {
  type Sub = { id: number; bullets: string[]; description: string };
  type Item = { key: number; subItems: Sub[]; qty: string };
  const base: Item[] = [
    { key: 1, qty: "1", subItems: [] },
    {
      key: 2,
      qty: "1",
      subItems: [
        { id: 10, description: "x", bullets: ["a", "b", "c"] },
        { id: 11, description: "y", bullets: [] },
      ],
    },
    { key: 3, qty: "4", subItems: [] },
  ];

  it("removes exactly the selected rows: a sub-item, a sub-sub-item and a line", () => {
    const plan = planTreeDelete(base, [
      subSubRowKey(2, 10, 0),
      subSubRowKey(2, 10, 2),
      subRowKey(2, 11),
      lineRowKey(3),
    ]);
    expect(plan.remaining.map((item) => item.key)).toEqual([1, 2]);
    expect(plan.remaining[1].subItems.map((sub) => sub.id)).toEqual([10]);
    expect(plan.remaining[1].subItems[0].bullets).toEqual(["b"]);
    expect(plan.removed).toEqual({ lines: 1, subItems: 1, subSubItems: 2 });
    expect(plan.keptLineKeys).toEqual([]);
  });

  it("deleting every child equals deleting each child on its own, in turn", () => {
    const together = planTreeDelete(base, [subRowKey(2, 10), subRowKey(2, 11)]).remaining;
    const oneByOne = base.map((item) =>
      item.key === 2
        ? {
            ...item,
            subItems: item.subItems
              .filter((sub) => sub.id !== 10)
              .filter((sub) => sub.id !== 11),
          }
        : item
    );
    expect(together).toEqual(oneByOne);
    expect(together[1].subItems).toEqual([]);
    expect(together[1].qty).toBe("1");
  });

  it("a quotation keeps at least one line: the first selected line stays, whole", () => {
    const plan = planTreeDelete(base, [lineRowKey(1), lineRowKey(2), lineRowKey(3)]);
    expect(plan.remaining.map((item) => item.key)).toEqual([1]);
    expect(plan.keptLineKeys).toEqual([1]);
    expect(plan.removed.lines).toBe(2);
  });

  it("with allowEmpty every selected line goes", () => {
    const plan = planTreeDelete(
      base,
      [lineRowKey(1), lineRowKey(2), lineRowKey(3)],
      { allowEmpty: true }
    );
    expect(plan.remaining).toEqual([]);
  });
});

// #746: the selection bar's Move up / Move down for a contiguous block.
describe("planBlockMove", () => {
  const rows = [
    { key: 1, subItems: [] as Array<{ id: number; bullets: string[] }> },
    {
      key: 2,
      subItems: [
        { id: 10, bullets: ["a", "b", "c"] },
        { id: 11, bullets: [] },
        { id: 12, bullets: [] },
      ],
    },
    { key: 3, subItems: [] },
    { key: 4, subItems: [] },
  ];

  it("moves a contiguous block of lines up by one, keeping their order", () => {
    const plan = planBlockMove(rows, [lineRowKey(3), lineRowKey(4)], -1);
    expect(plan?.items.map((row) => row.key)).toEqual([1, 3, 4, 2]);
    expect(plan?.roots).toEqual([lineRowKey(3), lineRowKey(4)]);
  });

  it("moves sub-items within their own line only", () => {
    const plan = planBlockMove(rows, [subRowKey(2, 10), subRowKey(2, 11)], 1);
    expect(plan?.items[1].subItems.map((sub) => sub.id)).toEqual([12, 10, 11]);
    expect(planBlockMove(rows, [subRowKey(2, 11), subRowKey(2, 12)], 1)).toBeNull();
  });

  it("moves sub-sub-items and re-keys the selection to follow them", () => {
    const plan = planBlockMove(
      rows,
      [subSubRowKey(2, 10, 1), subSubRowKey(2, 10, 2)],
      -1
    );
    expect(plan?.items[1].subItems[0].bullets).toEqual(["b", "c", "a"]);
    expect(plan?.roots).toEqual([subSubRowKey(2, 10, 0), subSubRowKey(2, 10, 1)]);
  });

  it("refuses a block that is not contiguous, mixes levels or parents, or hits the edge", () => {
    expect(planBlockMove(rows, [lineRowKey(1), lineRowKey(3)], 1)).toBeNull();
    expect(planBlockMove(rows, [lineRowKey(1), subRowKey(2, 10)], 1)).toBeNull();
    expect(planBlockMove(rows, [lineRowKey(1)], -1)).toBeNull();
    expect(planBlockMove(rows, [lineRowKey(4)], 1)).toBeNull();
    expect(planBlockMove(rows, [], 1)).toBeNull();
  });
});
