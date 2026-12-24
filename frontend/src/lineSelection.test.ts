import { describe, expect, it } from "vitest";
import {
  applySelection,
  clearSelection,
  pruneSelection,
  type SelectionState,
} from "./lineSelection";

const ORDER = ["group:1", "group:2", "ghost:3.1", "group:4", "ghost:5.1"];

function state(
  selected: string[] = [],
  anchor: string | null = null
): SelectionState {
  return { selected: new Set(selected), anchor };
}

function keys(selection: SelectionState): string[] {
  return [...selection.selected].sort();
}

describe("applySelection", () => {
  it("plain click selects only that key and anchors it", () => {
    const next = applySelection(state(["group:2"], "group:2"), "group:4", ORDER, {
      shift: false,
      toggle: false,
    });
    expect(keys(next)).toEqual(["group:4"]);
    expect(next.anchor).toBe("group:4");
  });

  it("toggle adds a key and anchors it", () => {
    const next = applySelection(state(["group:1"], "group:1"), "group:4", ORDER, {
      shift: false,
      toggle: true,
    });
    expect(keys(next)).toEqual(["group:1", "group:4"]);
    expect(next.anchor).toBe("group:4");
  });

  it("toggle removes an already-selected key and anchors it", () => {
    const next = applySelection(
      state(["group:1", "group:4"], "group:1"),
      "group:4",
      ORDER,
      { shift: false, toggle: true }
    );
    expect(keys(next)).toEqual(["group:1"]);
    expect(next.anchor).toBe("group:4");
  });

  it("shift selects the contiguous range forward and replaces the selection, keeping the anchor", () => {
    const next = applySelection(state(["group:1"], "group:1"), "ghost:3.1", ORDER, {
      shift: true,
      toggle: false,
    });
    expect(keys(next)).toEqual(["ghost:3.1", "group:1", "group:2"]);
    expect(next.anchor).toBe("group:1");
  });

  it("shift selects the contiguous range backward", () => {
    const next = applySelection(state(["group:4"], "group:4"), "group:2", ORDER, {
      shift: true,
      toggle: false,
    });
    expect(keys(next)).toEqual(["ghost:3.1", "group:2", "group:4"]);
    expect(next.anchor).toBe("group:4");
  });

  it("shift replaces prior selection, not just the anchor", () => {
    const next = applySelection(
      state(["ghost:5.1", "group:1"], "group:1"),
      "group:2",
      ORDER,
      { shift: true, toggle: false }
    );
    expect(keys(next)).toEqual(["group:1", "group:2"]);
    expect(next.anchor).toBe("group:1");
  });

  it("shift+toggle unions the range with the previous selection and keeps the anchor", () => {
    const next = applySelection(
      state(["ghost:5.1", "group:1"], "ghost:3.1"),
      "group:4",
      ORDER,
      { shift: true, toggle: true }
    );
    expect(keys(next)).toEqual([
      "ghost:3.1",
      "ghost:5.1",
      "group:1",
      "group:4",
    ]);
    expect(next.anchor).toBe("ghost:3.1");
  });

  it("shift with no anchor behaves like a plain click", () => {
    const next = applySelection(state(["group:1"]), "group:4", ORDER, {
      shift: true,
      toggle: false,
    });
    expect(keys(next)).toEqual(["group:4"]);
    expect(next.anchor).toBe("group:4");
  });

  it("shift with an anchor no longer in the order behaves like a plain click", () => {
    const next = applySelection(state(["group:1", "group:2"], "ghost:gone"), "group:4", ORDER, {
      shift: true,
      toggle: false,
    });
    expect(keys(next)).toEqual(["group:4"]);
    expect(next.anchor).toBe("group:4");
  });
});

describe("clearSelection", () => {
  it("returns an empty selection with no anchor", () => {
    const cleared = clearSelection();
    expect([...cleared.selected]).toEqual([]);
    expect(cleared.anchor).toBeNull();
  });
});

describe("pruneSelection", () => {
  it("drops keys no longer in the order and keeps the anchor when it remains", () => {
    const next = pruneSelection(
      state(["group:1", "ghost:gone", "ghost:5.1"], "group:1"),
      ORDER
    );
    expect(keys(next)).toEqual(["ghost:5.1", "group:1"]);
    expect(next.anchor).toBe("group:1");
  });

  it("clears the anchor when the anchored key disappeared", () => {
    const next = pruneSelection(
      state(["ghost:gone", "group:2"], "ghost:gone"),
      ORDER
    );
    expect(keys(next)).toEqual(["group:2"]);
    expect(next.anchor).toBeNull();
  });

  it("returns the same state reference when nothing changed", () => {
    const original = state(["group:1"], "group:1");
    expect(pruneSelection(original, ORDER)).toBe(original);
  });
});
