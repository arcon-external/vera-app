// #746: the row actions' pure rules -- the ring's geometry and aim, the hold
// timing setting and the canonical menu order.
import { afterEach, describe, expect, it } from "vitest";
import {
  dragTarget,
  ringLabelPlacement,
  HOLD_DURATIONS,
  ROW_ACTIONS_STORAGE_KEY,
  RING_ORDER,
  loadRowActionSettings,
  ringLayout,
  rowMenuItems,
  saveRowActionSettings,
  slotAt,
  type RowActionSet,
} from "./rowActions";

const VIEW = { width: 1280, height: 900 };

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => Array.from(data.keys())[index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

describe("ringLayout", () => {
  it("draws a labelled half ring opening right, centred on the pointer", () => {
    const layout = ringLayout({ x: 400, y: 450 }, VIEW);
    expect(layout.shape).toBe("half");
    expect(layout.side).toBe(1);
    expect(layout.labels).toBe(true);
    expect(layout.hub).toEqual({ x: 400, y: 450 });
    expect(layout.slots.map((slot) => slot.id)).toEqual(RING_ORDER);
    // Move up straight above the hub, Move down straight below it.
    const up = layout.slots[0];
    const down = layout.slots[5];
    expect(Math.round(up.x)).toBe(0);
    expect(up.y).toBeLessThan(0);
    expect(Math.round(down.x)).toBe(0);
    expect(down.y).toBeGreaterThan(0);
    // Every other slot sits on the open (right) side.
    for (const slot of layout.slots.slice(1, 5)) expect(slot.x).toBeGreaterThan(0);
  });

  it("mirrors at the right edge: the slots open to the left", () => {
    const layout = ringLayout({ x: 1240, y: 450 }, VIEW);
    expect(layout.shape).toBe("half");
    expect(layout.side).toBe(-1);
    for (const slot of layout.slots.slice(1, 5)) expect(slot.x).toBeLessThan(0);
  });

  it("folds to an icon-only quarter ring in a corner, in the same top-to-bottom order", () => {
    const layout = ringLayout({ x: 20, y: 20 }, VIEW);
    expect(layout.shape).toBe("quarter");
    expect(layout.vertical).toBe("down");
    expect(layout.labels).toBe(false);
    const ys = layout.slots.map((slot) => slot.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    for (const slot of layout.slots) {
      expect(slot.x).toBeGreaterThanOrEqual(-0.001);
      expect(slot.y).toBeGreaterThanOrEqual(-0.001);
    }
  });

  it("keeps every slot and label inside the viewport, even at 360 wide", () => {
    const small = { width: 360, height: 740 };
    for (const point of [
      { x: 10, y: 10 },
      { x: 350, y: 10 },
      { x: 10, y: 730 },
      { x: 350, y: 730 },
      { x: 180, y: 370 },
    ]) {
      const layout = ringLayout(point, small);
      for (const slot of layout.slots) {
        const x = layout.hub.x + slot.x;
        const y = layout.hub.y + slot.y;
        expect(x - layout.slotSize / 2).toBeGreaterThanOrEqual(0);
        expect(x + layout.slotSize / 2).toBeLessThanOrEqual(small.width);
        expect(y - layout.slotSize / 2).toBeGreaterThanOrEqual(0);
        expect(y + layout.slotSize / 2).toBeLessThanOrEqual(small.height);
      }
    }
  });
});

describe("slotAt", () => {
  const half = ringLayout({ x: 400, y: 450 }, VIEW);

  it("is null inside the hub's dead zone", () => {
    expect(slotAt(half, 4, -6)).toBeNull();
  });

  it("aims by elevation in a half ring, Delete in its own narrow wedge", () => {
    const at = (deg: number) =>
      slotAt(half, Math.cos((deg * Math.PI) / 180) * 60, -Math.sin((deg * Math.PI) / 180) * 60);
    expect(at(85)).toBe("moveUp");
    expect(at(54)).toBe("addChild");
    expect(at(18)).toBe("addDescription");
    expect(at(-18)).toBe("more");
    expect(at(-54)).toBe("remove");
    expect(at(-80)).toBe("moveDown");
    // Each drawn slot is reachable by aiming straight at it.
    for (const slot of half.slots) expect(slotAt(half, slot.x, slot.y)).toBe(slot.id);
  });

  it("reads the mirrored ring by elevation too", () => {
    const mirrored = ringLayout({ x: 1240, y: 450 }, VIEW);
    for (const slot of mirrored.slots) expect(slotAt(mirrored, slot.x, slot.y)).toBe(slot.id);
  });

  it("follows the drawn angles in a quarter ring (the corner mismatch is fixed)", () => {
    for (const point of [
      { x: 20, y: 20 },
      { x: 1260, y: 20 },
      { x: 20, y: 880 },
      { x: 1260, y: 880 },
    ]) {
      const quarter = ringLayout(point, VIEW);
      expect(quarter.shape).toBe("quarter");
      for (const slot of quarter.slots) {
        expect(slotAt(quarter, slot.x, slot.y)).toBe(slot.id);
      }
    }
  });
});

describe("row action settings", () => {
  let storage: Storage;
  afterEach(() => storage?.clear());

  it("defaults to the ring and the Normal 400ms hold", () => {
    storage = memoryStorage();
    expect(loadRowActionSettings(storage)).toEqual({ list: false, hold: "normal" });
    expect(HOLD_DURATIONS).toEqual({ quick: 300, normal: 400, relaxed: 550 });
  });

  it("round-trips the list preference and the hold step", () => {
    storage = memoryStorage();
    saveRowActionSettings({ list: true, hold: "relaxed" }, storage);
    expect(loadRowActionSettings(storage)).toEqual({ list: true, hold: "relaxed" });
  });

  it("falls back to defaults on a corrupt record", () => {
    storage = memoryStorage();
    storage.setItem(ROW_ACTIONS_STORAGE_KEY, "{not json");
    expect(loadRowActionSettings(storage)).toEqual({ list: false, hold: "normal" });
    storage.setItem(ROW_ACTIONS_STORAGE_KEY, JSON.stringify({ list: "yes", hold: "slow" }));
    expect(loadRowActionSettings(storage)).toEqual({ list: false, hold: "normal" });
  });
});

describe("rowMenuItems", () => {
  const run = () => undefined;
  it("lists the actions in one canonical order, Delete last", () => {
    const set: RowActionSet = {
      label: "line 2",
      moveUp: { label: "Move up", run },
      moveDown: { label: "Move down", run, disabled: true },
      addChild: { label: "Add sub-item", run },
      addDescription: { label: "Add description line", run },
      extras: [{ id: "split", label: "Split into sub-items", onSelect: run }],
      remove: { label: "Delete", ariaLabel: "Delete line 2", run },
    };
    const items = rowMenuItems(set);
    expect(items.map((item) => item.label)).toEqual([
      "Move up",
      "Move down",
      "Add description line",
      "Add sub-item",
      "Split into sub-items",
      "Delete",
    ]);
    expect(items[1].disabled).toBe(true);
    expect(items[5].tone).toBe("danger");
    expect(items[5].ariaLabel).toBe("Delete line 2");
    // Shortcuts are shown beside the actions that have one.
    expect(items[0].shortcut).toBeTruthy();
    expect(items[4].shortcut).toBeUndefined();
  });
});

describe("dragTarget (#746)", () => {
  const rows = [
    { top: 0, bottom: 40 },
    { top: 40, bottom: 80 },
    { top: 80, bottom: 120 },
    { top: 120, bottom: 160 },
  ];
  it("stays put until the pointer passes a neighbour's middle", () => {
    // Zero steps: the line would sit on the row itself, and the UI hides it.
    expect(dragTarget(rows, 1, 50)).toEqual({ index: 1, steps: 0, lineY: 60 });
    expect(dragTarget(rows, 1, 99)).toEqual({ index: 1, steps: 0, lineY: 60 });
  });
  it("passing two rows down is two steps, the line below the second", () => {
    expect(dragTarget(rows, 0, 150)).toEqual({ index: 3, steps: 3, lineY: 160 });
    expect(dragTarget(rows, 0, 105)).toEqual({ index: 2, steps: 2, lineY: 120 });
  });
  it("above the first row is the top, the line on its top edge", () => {
    expect(dragTarget(rows, 3, -20)).toEqual({ index: 0, steps: -3, lineY: 0 });
  });
});

describe("ringLabelPlacement (#746)", () => {
  // A slot 36px wide; labels of 120px with the shortcut, 70px without.
  const base = { half: 18, full: 120, short: 70, viewportWidth: 360 };
  it("keeps the open side when the full label fits", () => {
    expect(ringLabelPlacement({ ...base, side: 1, centreX: 100, vertical: false })).toEqual({ side: "right", shortcut: true, shift: 0 });
    expect(ringLabelPlacement({ ...base, side: -1, centreX: 300, vertical: false })).toEqual({ side: "left", shortcut: true, shift: 0 });
  });
  it("flips only to a side with more room, never into less", () => {
    // Opening left at x=150: 122px on the left, 186px on the right.
    expect(ringLabelPlacement({ ...base, side: -1, centreX: 150, vertical: false }).side).toBe("left");
    // Opening left at x=120: 92px left, 216px right: the full label fits right.
    expect(ringLabelPlacement({ ...base, side: -1, centreX: 120, vertical: false })).toEqual({ side: "right", shortcut: true, shift: 0 });
  });
  it("drops the shortcut when neither side fits the full label", () => {
    // 300px on a 360 screen at x=180: 152px each side; a 170px label does not fit.
    expect(ringLabelPlacement({ ...base, full: 170, side: 1, centreX: 180, vertical: false })).toEqual({ side: "right", shortcut: false, shift: 0 });
  });
  it("clamps a label above or below its slot inside the viewport", () => {
    // Centred on x=330, a 120px label would end at 390: shifted 34px left.
    expect(ringLabelPlacement({ ...base, side: -1, centreX: 330, vertical: true })).toEqual({ side: "centre", shortcut: true, shift: -34 });
    expect(ringLabelPlacement({ ...base, side: 1, centreX: 20, vertical: true })).toEqual({ side: "centre", shortcut: true, shift: 44 });
  });
});
