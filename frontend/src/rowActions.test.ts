// #746: the row actions' pure rules -- the ring's geometry and aim, the hold
// timing setting and the canonical menu order.
import { afterEach, describe, expect, it } from "vitest";
import {
  dragTarget,
  HUB_RADIUS,
  hubFace,
  ringBounds,
  ringLabelBoxes,
  type RingLabelText,
  type RingLayout,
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

// ------------------------------------------------- #746 ring design review

// The longest real labels and shortcuts, so every case is the worst case.
const LABELS: Record<(typeof RING_ORDER)[number], RingLabelText> = {
  moveUp: { text: "Move up", shortcut: "Alt+↑" },
  addChild: { text: "Split into sub-items", shortcut: "Ctrl+⇧+Enter" },
  addDescription: { text: "Add description line", shortcut: "Alt+⇧+Enter" },
  more: { text: "More…" },
  remove: { text: "Delete", shortcut: "Ctrl+⇧+⌫" },
  moveDown: { text: "Move down", shortcut: "Alt+↓" },
};

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 1600, height: 900 },
  { width: 360, height: 740 },
];

/** Presses across each viewport: typical spots, every edge, every corner. */
function presses(view: { width: number; height: number }) {
  const out: { x: number; y: number }[] = [];
  for (const fx of [0, 0.02, 0.05, 0.4, 0.6, 0.95, 0.98, 1]) {
    for (const fy of [0, 0.03, 0.1, 0.5, 0.9, 0.97, 1]) {
      out.push({ x: Math.round(view.width * fx), y: Math.round(view.height * fy) });
    }
  }
  return out;
}

function everyLayout(): { layout: RingLayout; view: { width: number; height: number }; touch: boolean }[] {
  const out: { layout: RingLayout; view: { width: number; height: number }; touch: boolean }[] = [];
  for (const view of VIEWPORTS) {
    for (const touch of [false, true]) {
      for (const point of presses(view)) {
        out.push({ layout: ringLayout(point, view, { touch, labels: LABELS }), view, touch });
      }
    }
  }
  return out;
}

type Box = { left: number; top: number; right: number; bottom: number };
const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const slotBox = (layout: RingLayout, index: number): Box => {
  const slot = layout.slots[index];
  const half = layout.slotSize / 2;
  const x = layout.hub.x + slot.x;
  const y = layout.hub.y + slot.y;
  return { left: x - half, top: y - half, right: x + half, bottom: y + half };
};
const hubBox = (layout: RingLayout): Box => ({
  left: layout.hub.x - HUB_RADIUS,
  top: layout.hub.y - HUB_RADIUS,
  right: layout.hub.x + HUB_RADIUS,
  bottom: layout.hub.y + HUB_RADIUS,
});

describe("ring design (#746 review)", () => {
  it("every shape covered by the sweep", () => {
    const shapes = new Set(
      everyLayout().map(({ layout }) => `${layout.shape}:${layout.side}:${layout.vertical ?? ""}`)
    );
    expect([...shapes].sort()).toEqual(
      ["half:-1:", "half:1:", "quarter:-1:down", "quarter:-1:up", "quarter:1:down", "quarter:1:up"].sort()
    );
  });

  it("slot centres are at least 44px apart, 8px between targets, in every shape", () => {
    for (const { layout } of everyLayout()) {
      const need = Math.max(44, layout.slotSize + 8);
      for (let i = 0; i < layout.slots.length; i++) {
        for (let j = i + 1; j < layout.slots.length; j++) {
          const a = layout.slots[i];
          const b = layout.slots[j];
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(need);
        }
        // And 8px clear of the hub.
        expect(Math.hypot(layout.slots[i].x, layout.slots[i].y)).toBeGreaterThanOrEqual(
          HUB_RADIUS + layout.slotSize / 2 + 8
        );
      }
    }
  });

  it("the hub sits on the pointer at typical positions", () => {
    for (const view of VIEWPORTS) {
      for (const fx of [0.4, 0.6]) {
        const point = { x: Math.round(view.width * fx), y: Math.round(view.height * 0.5) };
        const layout = ringLayout(point, view, { labels: LABELS });
        expect(layout.shape).toBe("half");
        expect(layout.hub).toEqual(point);
      }
    }
  });

  it("the whole surface stays on screen: the ring shifts inward instead of being cut", () => {
    for (const { layout, view } of everyLayout()) {
      const box = ringBounds(layout);
      expect(box.left).toBeGreaterThanOrEqual(8 - 0.5);
      expect(box.top).toBeGreaterThanOrEqual(8 - 0.5);
      expect(box.right).toBeLessThanOrEqual(view.width - 8 + 0.5);
      expect(box.bottom).toBeLessThanOrEqual(view.height - 8 + 0.5);
    }
  });

  it("labels never overlap each other, the hub or any slot, and stay on screen", () => {
    for (const { layout, view } of everyLayout()) {
      const boxes = ringLabelBoxes(layout, LABELS, view);
      expect(boxes.map((box) => box.id)).toEqual(RING_ORDER);
      for (const box of boxes) {
        const b = { left: box.left, top: box.top, right: box.left + box.width, bottom: box.top + box.height };
        expect(b.left).toBeGreaterThanOrEqual(4 - 0.5);
        expect(b.right).toBeLessThanOrEqual(view.width - 4 + 0.5);
        expect(b.top).toBeGreaterThanOrEqual(4 - 0.5);
        expect(b.bottom).toBeLessThanOrEqual(view.height - 4 + 0.5);
        expect(overlaps(b, hubBox(layout))).toBe(false);
        layout.slots.forEach((_, index) => expect(overlaps(b, slotBox(layout, index))).toBe(false));
      }
      // Labels shown together (the labelled half ring) never touch each other.
      if (layout.labels) {
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i];
            const c = boxes[j];
            expect(
              overlaps(
                { left: a.left, top: a.top, right: a.left + a.width, bottom: a.top + a.height },
                { left: c.left, top: c.top, right: c.left + c.width, bottom: c.top + c.height }
              )
            ).toBe(false);
          }
        }
      }
    }
  });

  it("a quarter ring shows labels one at a time (icon-only otherwise)", () => {
    for (const { layout } of everyLayout()) {
      if (layout.shape === "quarter") expect(layout.labels).toBe(false);
    }
  });

  it("labels at 1280 and 1600 show their shortcuts on a typical half ring", () => {
    for (const view of VIEWPORTS.slice(0, 2)) {
      const layout = ringLayout({ x: view.width * 0.4, y: view.height / 2 }, view, { labels: LABELS });
      expect(layout.labels).toBe(true);
      for (const box of ringLabelBoxes(layout, LABELS, view)) {
        expect(box.shortcut).toBe(LABELS[box.id].shortcut !== undefined);
      }
    }
  });
});

describe("hubFace", () => {
  it("puts the number large and the kind small", () => {
    expect(hubFace("Line 12")).toEqual({ caption: "Line", value: "12" });
    expect(hubFace("line 3")).toEqual({ caption: "Line", value: "3" });
    expect(hubFace("Sub-item 2 of line 4")).toEqual({ caption: "Sub-item", value: "4.2" });
    expect(hubFace("sub-sub-item 1 of sub-item 2 of line 3")).toEqual({ caption: "Sub-item", value: "3.2.1" });
    expect(hubFace("2 lines")).toEqual({ caption: "lines", value: "2" });
    expect(hubFace("3 sub-items")).toEqual({ caption: "sub-items", value: "3" });
  });
  it("keeps any other title as the caption", () => {
    expect(hubFace("Combined items")).toEqual({ caption: "Combined items", value: null });
  });
});
