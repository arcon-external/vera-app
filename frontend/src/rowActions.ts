// #746: row actions -- the one action list a row offers (grip menu, ring,
// shortcuts, quick add), the action ring's geometry and aim, and the
// device-local preferences (list instead of ring, hold duration). Pure: no
// React, no DOM, so the geometry and the settings are tested on node.
import type { RowMenuItem } from "./components/RowMenu";
import { formatBinding, loadBindings, type ActionId } from "./shortcuts";

/** One action a row can run. */
export interface RowAction {
  label: string;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  run: () => void;
}

/**
 * Everything one row offers. The grip menu, the ring and the keyboard all
 * read this, so the two menus hold the same items in the same order.
 */
export interface RowActionSet {
  /** "line 2", "sub-item 1 of line 3". */
  label: string;
  moveUp?: RowAction;
  moveDown?: RowAction;
  /** Add sub-item / Add sub-sub-item / Add description line on a plain line. */
  addChild?: RowAction;
  addDescription?: RowAction;
  /** Actions only the list holds (Split, Convert back to a plain line). */
  extras?: RowMenuItem[];
  remove?: RowAction;
}

/** The ring's six fixed slots, top to bottom. */
export type RingSlotId =
  | "moveUp"
  | "addChild"
  | "addDescription"
  | "more"
  | "remove"
  | "moveDown";

export const RING_ORDER: readonly RingSlotId[] = [
  "moveUp",
  "addChild",
  "addDescription",
  "more",
  "remove",
  "moveDown",
];

/** The shortcut each slot runs, from the rebindable registry. */
export const SLOT_SHORTCUT: Partial<Record<RingSlotId, ActionId>> = {
  moveUp: "rowMoveUp",
  moveDown: "rowMoveDown",
  addChild: "rowAddChild",
  addDescription: "rowAddDescription",
  remove: "rowDelete",
};

function shortcutLabel(id: ActionId | undefined): string | undefined {
  if (id === undefined) return undefined;
  try {
    return formatBinding(loadBindings()[id]);
  } catch {
    return undefined;
  }
}

function toItem(id: RingSlotId, action: RowAction): RowMenuItem {
  return {
    id,
    label: action.label,
    ariaLabel: action.ariaLabel,
    title: action.title,
    disabled: action.disabled,
    shortcut: shortcutLabel(SLOT_SHORTCUT[id]),
    tone: id === "remove" ? "danger" : undefined,
    onSelect: action.run,
  };
}

/** The canonical list: moves, the adds, the list-only extras, then Delete. */
export function rowMenuItems(set: RowActionSet): RowMenuItem[] {
  const out: RowMenuItem[] = [];
  if (set.moveUp !== undefined) out.push(toItem("moveUp", set.moveUp));
  if (set.moveDown !== undefined) out.push(toItem("moveDown", set.moveDown));
  // #747's order: a plain line lists Add description line before Split.
  if (set.addDescription !== undefined) {
    out.push(toItem("addDescription", set.addDescription));
  }
  if (set.addChild !== undefined) out.push(toItem("addChild", set.addChild));
  out.push(...(set.extras ?? []));
  if (set.remove !== undefined) out.push(toItem("remove", set.remove));
  return out;
}

// ------------------------------------------------------------------ geometry

export interface RingSlotPlacement {
  id: RingSlotId;
  /** Drawn angle in degrees: 0 points to the open side, +90 straight up. */
  angle: number;
  /** Centre offset from the hub, in CSS px (y grows downward). */
  x: number;
  y: number;
}

export interface RingLayout {
  /** The ring's centre: where the hold happened, unless it had to shift. */
  hub: { x: number; y: number };
  /** Where the hold happened (the progress cue grows into the hub from here). */
  point: { x: number; y: number };
  shape: "half" | "quarter";
  /** 1 opens to the right, -1 (mirrored) to the left. */
  side: 1 | -1;
  /** A quarter ring opens down (near the top) or up (near the bottom). */
  vertical?: "down" | "up";
  radius: number;
  slotSize: number;
  /** Labels on pills beside every slot; otherwise only the aimed slot's. */
  labels: boolean;
  slots: RingSlotPlacement[];
}

/** The hub: a circle centred where the hold happened. */
export const HUB_RADIUS = 30;
/** Below this distance from the hub nothing is aimed: the hub itself. */
export const RING_DEAD_ZONE = HUB_RADIUS;
/** The band's margin around its slots. */
const BAND_PAD = 10;
const EDGE = 8;
const LABEL_GAP = 6;
export const RING_LABEL_HEIGHT = 24;
const LABEL_MARGIN = 4;

const HALF_ANGLES = [90, 54, 18, -18, -54, -90];
const QUARTER_DOWN = [0, -18, -36, -54, -72, -90];
const QUARTER_UP = [90, 72, 54, 36, 18, 0];

/**
 * Slot radii. Six slots 36 degrees apart on a half ring, 18 apart on a
 * quarter: the chord between neighbours (2r sin(step/2)) must leave 8px
 * between targets, so a quarter ring needs a much larger radius.
 */
function radiusFor(shape: "half" | "quarter", slotSize: number): number {
  if (shape === "half") return slotSize > 36 ? 100 : 88;
  return slotSize > 36 ? 172 : 150;
}

/** The band's width: the slots plus their margin. */
export function ringBandWidth(layout: Pick<RingLayout, "slotSize">): number {
  return layout.slotSize + 2 * BAND_PAD;
}

function clamp(value: number, low: number, high: number): number {
  if (high < low) return (low + high) / 2;
  return Math.min(Math.max(value, low), high);
}

function place(angles: number[], radius: number, side: 1 | -1): RingSlotPlacement[] {
  return RING_ORDER.map((id, index) => {
    const angle = angles[index];
    const rad = (angle * Math.PI) / 180;
    return { id, angle, x: side * Math.cos(rad) * radius, y: -Math.sin(rad) * radius };
  });
}

/** A box relative to the hub (or absolute, once the hub is added). */
interface Extent {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * The band (an annulus arc with round ends, centred on the hub) plus the
 * hub, as a box relative to the hub.
 */
function surfaceExtent(slots: RingSlotPlacement[], radius: number, slotSize: number): Extent {
  const band = slotSize + 2 * BAND_PAD;
  const outer = radius + band / 2;
  const ext: Extent = { left: -HUB_RADIUS, top: -HUB_RADIUS, right: HUB_RADIUS, bottom: HUB_RADIUS };
  const grow = (x: number, y: number) => {
    ext.left = Math.min(ext.left, x);
    ext.right = Math.max(ext.right, x);
    ext.top = Math.min(ext.top, y);
    ext.bottom = Math.max(ext.bottom, y);
  };
  const first = slots[0];
  const last = slots[slots.length - 1];
  // The outer arc between the end slots, sampled by the degree.
  const side = Math.sign(first.x + last.x + slots[2].x) || 1;
  const lo = Math.min(first.angle, last.angle);
  const hi = Math.max(first.angle, last.angle);
  for (let deg = lo; deg <= hi; deg += 1) {
    const rad = (deg * Math.PI) / 180;
    grow(side * Math.cos(rad) * outer, -Math.sin(rad) * outer);
  }
  // The round end caps.
  for (const end of [first, last]) {
    grow(end.x - band / 2, end.y - band / 2);
    grow(end.x + band / 2, end.y + band / 2);
  }
  return ext;
}

/** #746: a slot label's text and shortcut, for sizing before it renders. */
export interface RingLabelText {
  text: string;
  shortcut?: string;
}

const WORST_LABELS: Record<RingSlotId, RingLabelText> = {
  moveUp: { text: "Move up", shortcut: "Alt+↑" },
  addChild: { text: "Split into sub-items", shortcut: "Ctrl+⇧+Enter" },
  addDescription: { text: "Add description line", shortcut: "Alt+⇧+Enter" },
  more: { text: "More…" },
  remove: { text: "Delete", shortcut: "Ctrl+⇧+⌫" },
  moveDown: { text: "Move down", shortcut: "Alt+↓" },
};

/** Labels beside a labelled half ring, relative to the hub. */
function sideLabelExtent(
  slots: RingSlotPlacement[],
  slotSize: number,
  side: 1 | -1,
  labels: Record<RingSlotId, RingLabelText>
): Extent {
  const half = slotSize / 2;
  const ext: Extent = { left: 0, top: 0, right: 0, bottom: 0 };
  for (const slot of slots) {
    const width = ringLabelWidth(labels[slot.id].text, labels[slot.id].shortcut);
    if (slot.angle === 90 || slot.angle === -90) {
      const top = slot.angle === 90 ? slot.y - half - LABEL_GAP - RING_LABEL_HEIGHT : slot.y + half + LABEL_GAP;
      ext.top = Math.min(ext.top, top);
      ext.bottom = Math.max(ext.bottom, top + RING_LABEL_HEIGHT);
      continue;
    }
    const near = slot.x + side * (half + LABEL_GAP);
    const far = near + side * width;
    ext.left = Math.min(ext.left, near, far);
    ext.right = Math.max(ext.right, near, far);
  }
  return ext;
}

const unite = (a: Extent, b: Extent): Extent => ({
  left: Math.min(a.left, b.left),
  top: Math.min(a.top, b.top),
  right: Math.max(a.right, b.right),
  bottom: Math.max(a.bottom, b.bottom),
});

/** Whether a box relative to `at` fits the viewport, EDGE in from each side. */
function fitsX(ext: Extent, x: number, width: number): boolean {
  return x + ext.left >= EDGE && x + ext.right <= width - EDGE;
}
function fitsY(ext: Extent, y: number, height: number): boolean {
  return y + ext.top >= EDGE && y + ext.bottom <= height - EDGE;
}

/**
 * Where the ring draws for a pointer (or a focused row's lead). The hub is
 * the ring's centre and sits where the hold happened. The canonical shape is
 * a half annulus opening right, with every label beside its slot; it opens
 * left when the right has no room, and loses its labels (each shows on aim)
 * when neither side has room for them. Near the top or the bottom edge it
 * folds to a quarter annulus with the same top-to-bottom order. If even that
 * would be cut by the viewport, the whole ring shifts inward -- the shape is
 * never cropped -- and the connector still points back at the row.
 */
export function ringLayout(
  point: { x: number; y: number },
  viewport: { width: number; height: number },
  options: { touch?: boolean; labels?: Record<RingSlotId, RingLabelText> } = {}
): RingLayout {
  const slotSize = options.touch ? 44 : 36;
  const labels = options.labels ?? WORST_LABELS;
  const halfRadius = radiusFor("half", slotSize);
  const halfOf = (side: 1 | -1) => {
    const slots = place(HALF_ANGLES, halfRadius, side);
    const surface = surfaceExtent(slots, halfRadius, slotSize);
    return { slots, surface, labelled: unite(surface, sideLabelExtent(slots, slotSize, side, labels)) };
  };
  const right = halfOf(1);
  const left = halfOf(-1);

  const finish = (
    shape: "half" | "quarter",
    side: 1 | -1,
    slots: RingSlotPlacement[],
    ext: Extent,
    radius: number,
    withLabels: boolean,
    vertical?: "down" | "up"
  ): RingLayout => ({
    hub: {
      x: clamp(point.x, EDGE - ext.left, viewport.width - EDGE - ext.right),
      y: clamp(point.y, EDGE - ext.top, viewport.height - EDGE - ext.bottom),
    },
    point: { x: point.x, y: point.y },
    shape,
    side,
    ...(vertical === undefined ? {} : { vertical }),
    radius,
    slotSize,
    labels: withLabels,
    slots,
  });

  // A labelled half ring, opening right if it fits there, else left.
  for (const [side, half] of [
    [1, right],
    [-1, left],
  ] as const) {
    if (fitsX(half.labelled, point.x, viewport.width) && fitsY(half.labelled, point.y, viewport.height)) {
      return finish("half", side, half.slots, half.labelled, halfRadius, true);
    }
  }
  // Labels only on aim from here. The side with room for the band, else the
  // roomier one (the ring then shifts inward).
  const roomRight = viewport.width - point.x;
  const side: 1 | -1 = fitsX(right.surface, point.x, viewport.width)
    ? 1
    : fitsX(left.surface, point.x, viewport.width)
      ? -1
      : roomRight >= point.x
        ? 1
        : -1;
  const half = side === 1 ? right : left;
  if (fitsY(half.surface, point.y, viewport.height)) {
    return finish("half", side, half.slots, half.surface, halfRadius, false);
  }

  const down = point.y < viewport.height / 2;
  const radius = radiusFor("quarter", slotSize);
  const quarterOf = (s: 1 | -1) => {
    const slots = place(down ? QUARTER_DOWN : QUARTER_UP, radius, s);
    return { slots, surface: surfaceExtent(slots, radius, slotSize) };
  };
  const qRight = quarterOf(1);
  const qLeft = quarterOf(-1);
  const qSide: 1 | -1 = fitsX(qRight.surface, point.x, viewport.width)
    ? 1
    : fitsX(qLeft.surface, point.x, viewport.width)
      ? -1
      : roomRight >= point.x
        ? 1
        : -1;
  const quarter = qSide === 1 ? qRight : qLeft;
  return finish("quarter", qSide, quarter.slots, quarter.surface, radius, false, down ? "down" : "up");
}

/** #746: the ring's drawn surface (band and hub) in viewport px. */
export function ringBounds(layout: RingLayout): Extent {
  const ext = surfaceExtent(layout.slots, layout.radius, layout.slotSize);
  return {
    left: layout.hub.x + ext.left,
    top: layout.hub.y + ext.top,
    right: layout.hub.x + ext.right,
    bottom: layout.hub.y + ext.bottom,
  };
}

/** #746: what the hub says. The number large, the kind of row small. */
export function hubFace(label: string): { caption: string; value: string | null } {
  const count = /^(\d+)\s+(.+)$/.exec(label);
  if (count !== null) return { caption: count[2], value: count[1] };
  const parts = label.split(/\s+of\s+/i).map((part) => /^(.*?)\s+(\d+)$/.exec(part.trim()));
  if (parts.length > 0 && parts.every((part) => part !== null)) {
    const kinds = parts.map((part) => (part as RegExpExecArray)[1].toLowerCase());
    const numbers = parts.map((part) => (part as RegExpExecArray)[2]).reverse();
    const caption = kinds[0] === "line" ? "Line" : kinds[0].includes("sub") ? "Sub-item" : capitaliseWord(kinds[0]);
    return { caption, value: numbers.join(".") };
  }
  return { caption: label, value: null };
}

function capitaliseWord(text: string): string {
  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);
}

/**
 * The slot an aim (offset from the hub) points at. A half ring reads the
 * elevation through fixed wedges -- Delete gets the narrowest one, between
 * More and Move down -- so a mirrored ring and a blind flick agree. A
 * quarter ring reads the nearest *drawn* angle: what you aim at is what runs.
 */
export function slotAt(layout: RingLayout, dx: number, dy: number): RingSlotId | null {
  if (Math.hypot(dx, dy) < RING_DEAD_ZONE) return null;
  let elevation = (Math.atan2(-dy, dx * layout.side) * 180) / Math.PI;
  if (layout.shape === "half") {
    elevation = clamp(elevation, -90, 90);
    if (elevation >= 70) return "moveUp";
    if (elevation >= 36) return "addChild";
    if (elevation >= 0) return "addDescription";
    if (elevation >= -44) return "more";
    if (elevation >= -64) return "remove";
    return "moveDown";
  }
  const angles = layout.slots.map((slot) => slot.angle);
  const low = Math.min(...angles);
  const high = Math.max(...angles);
  if (elevation > high) elevation = elevation - high > 180 - (high - low) / 2 ? low : high;
  else if (elevation < low) elevation = low - elevation > 180 - (high - low) / 2 ? high : low;
  let best = layout.slots[0];
  for (const slot of layout.slots) {
    if (Math.abs(slot.angle - elevation) < Math.abs(best.angle - elevation)) best = slot;
  }
  return best.id;
}

// ------------------------------------------------------------------- timing

export type HoldStep = "quick" | "normal" | "relaxed";

/** How long a press must hold before the ring opens. */
export const HOLD_DURATIONS: Record<HoldStep, number> = {
  quick: 300,
  normal: 400,
  relaxed: 550,
};
/** Nothing shows before this: an ordinary click stays an ordinary click. */
export const HOLD_PROGRESS_DELAY = 150;
/** Movement beyond this before the threshold cancels the hold for good. */
export const HOLD_SLOP = 5;
/** A right-button flick: at least this far, released within FLICK_MAX_MS. */
export const FLICK_MIN_DISTANCE = 36;
export const FLICK_MAX_MS = 400;

// ----------------------------------------------------------------- settings

export interface RowActionSettings {
  /** Right-click and hold open the plain list instead of the ring. */
  list: boolean;
  hold: HoldStep;
}

export const ROW_ACTIONS_STORAGE_KEY = "vera-row-actions";
const DEFAULT_SETTINGS: RowActionSettings = { list: false, hold: "normal" };

function defaultStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Device-local, like the shortcuts: a corrupt record means the defaults. */
export function loadRowActionSettings(
  storage: Storage | null = defaultStorage()
): RowActionSettings {
  try {
    const raw = storage?.getItem(ROW_ACTIONS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<RowActionSettings>;
    return {
      list: typeof parsed.list === "boolean" ? parsed.list : DEFAULT_SETTINGS.list,
      hold:
        parsed.hold === "quick" || parsed.hold === "normal" || parsed.hold === "relaxed"
          ? parsed.hold
          : DEFAULT_SETTINGS.hold,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveRowActionSettings(
  settings: RowActionSettings,
  storage: Storage | null = defaultStorage()
): void {
  storage?.setItem(ROW_ACTIONS_STORAGE_KEY, JSON.stringify(settings));
}

/** #746: a press on the grip that moves this far becomes a drag. */
export const DRAG_THRESHOLD = 5;

/**
 * #746: where a dragged row would land. `rects` are the siblings at the
 * row's level, top to bottom, the dragged one included at `from`. The answer
 * is the index the row ends at and the y of the drop line between rows;
 * `steps` is the signed number of one-place moves that gets it there.
 */
export function dragTarget(
  rects: ReadonlyArray<{ top: number; bottom: number }>,
  from: number,
  y: number
): { index: number; steps: number; lineY: number } {
  const others = rects.filter((_, index) => index !== from);
  let index = 0;
  for (const rect of others) {
    if (y > (rect.top + rect.bottom) / 2) index += 1;
  }
  let lineY: number;
  if (others.length === 0) lineY = rects[from]?.top ?? y;
  else if (index === 0) lineY = others[0].top;
  else if (index >= others.length) lineY = others[others.length - 1].bottom;
  else lineY = (others[index - 1].bottom + others[index].top) / 2;
  return { index, steps: index - from, lineY };
}

/** #746: a ring label's rough width at 12px (no layout pass), padding included. */
export function ringLabelWidth(text: string, shortcut?: string): number {
  return Math.ceil(text.length * 7 + (shortcut === undefined ? 0 : shortcut.length * 7 + 6) + 22);
}

export interface RingLabelBox {
  id: RingSlotId;
  /** Viewport px. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** False when the shortcut was dropped for room. */
  shortcut: boolean;
}

/**
 * #746: where each slot's label goes, in viewport px. On a labelled half ring
 * every label sits beside its slot on the open side (Move up above, Move down
 * below, shifted inside the screen). Otherwise a label shows only for the
 * aimed slot and sits just past the band's outer edge in that slot's
 * direction, sliding along the band (never back over it) to stay on screen.
 * Either way no label covers the hub, a slot or another shown label.
 */
export function ringLabelBoxes(
  layout: RingLayout,
  labels: Record<RingSlotId, RingLabelText>,
  viewport: { width: number; height: number }
): RingLabelBox[] {
  const half = layout.slotSize / 2;
  const h = RING_LABEL_HEIGHT;
  // The hub and every slot: what a label may never cover.
  const blocked = [
    {
      left: layout.hub.x - HUB_RADIUS,
      top: layout.hub.y - HUB_RADIUS,
      right: layout.hub.x + HUB_RADIUS,
      bottom: layout.hub.y + HUB_RADIUS,
    },
    ...layout.slots.map((slot) => ({
      left: layout.hub.x + slot.x - half,
      top: layout.hub.y + slot.y - half,
      right: layout.hub.x + slot.x + half,
      bottom: layout.hub.y + slot.y + half,
    })),
  ];
  const inside = (left: number, top: number, width: number) =>
    left >= LABEL_MARGIN &&
    top >= LABEL_MARGIN &&
    left + width <= viewport.width - LABEL_MARGIN &&
    top + h <= viewport.height - LABEL_MARGIN;
  return layout.slots.map((slot) => {
    const { text, shortcut } = labels[slot.id];
    const full = ringLabelWidth(text, shortcut);
    const short = ringLabelWidth(text);
    const cx = layout.hub.x + slot.x;
    const cy = layout.hub.y + slot.y;
    if (layout.labels) {
      if (slot.angle === 90 || slot.angle === -90) {
        const width = full <= viewport.width - 2 * LABEL_MARGIN ? full : short;
        const left = clamp(cx - width / 2, LABEL_MARGIN, viewport.width - LABEL_MARGIN - width);
        const top = slot.angle === 90 ? cy - half - LABEL_GAP - h : cy + half + LABEL_GAP;
        return { id: slot.id, left, top, width, height: h, shortcut: width === full && shortcut !== undefined };
      }
      const room =
        layout.side === 1
          ? viewport.width - LABEL_MARGIN - (cx + half + LABEL_GAP)
          : cx - half - LABEL_GAP - LABEL_MARGIN;
      const width = full <= room ? full : short;
      const left = layout.side === 1 ? cx + half + LABEL_GAP : cx - half - LABEL_GAP - width;
      return { id: slot.id, left, top: cy - h / 2, width, height: h, shortcut: width === full && shortcut !== undefined };
    }
    // On aim: past the band's outer edge, in the slot's direction. The box
    // stays beyond the band's tangent there, so sliding it along that tangent
    // can never bring it back over the band, the slots or the hub.
    const rad = (slot.angle * Math.PI) / 180;
    const dx = layout.side * Math.cos(rad);
    const dy = -Math.sin(rad);
    const reach = layout.radius + ringBandWidth(layout) / 2 + LABEL_GAP;
    const clear = (x: number, y: number, width: number) =>
      inside(x, y, width) &&
      !blocked.some((b) => x < b.right && b.left < x + width && y < b.bottom && b.top < y + h);
    const box = (x: number, y: number, width: number): RingLabelBox => ({
      id: slot.id,
      left: x,
      top: y,
      width,
      height: h,
      shortcut: width === full && shortcut !== undefined,
    });
    const widths = shortcut === undefined ? [full] : [full, short];
    for (const width of widths) {
      const support = (Math.abs(dx) * width) / 2 + (Math.abs(dy) * h) / 2;
      for (let push = 0; push <= 160; push += 8) {
        const ox = layout.hub.x + dx * (reach + support + push);
        const oy = layout.hub.y + dy * (reach + support + push);
        for (let step = 0; step <= 400; step += 2) {
          for (const sign of step === 0 ? [1] : [1, -1]) {
            const x = ox - dy * step * sign - width / 2;
            const y = oy + dx * step * sign - h / 2;
            if (inside(x, y, width)) return box(x, y, width);
          }
        }
      }
    }
    // No room past the band (a ring pressed against a narrow screen): beside
    // the slot itself, anywhere clear of the hub and every slot.
    for (const width of widths) {
      const spots: Array<[number, number]> = [
        [cx + half + LABEL_GAP, cy - h / 2],
        [cx - half - LABEL_GAP - width, cy - h / 2],
        [cx - width / 2, cy - half - LABEL_GAP - h],
        [cx - width / 2, cy + half + LABEL_GAP],
      ];
      for (const [x0, y0] of spots) {
        for (let step = 0; step <= 200; step += 2) {
          for (const sign of step === 0 ? [1] : [1, -1]) {
            const horizontal = y0 !== cy - h / 2;
            const x = horizontal ? x0 + step * sign : x0;
            const y = horizontal ? y0 : y0 + step * sign;
            if (clear(x, y, width)) return box(x, y, width);
          }
        }
      }
    }
    const width = short;
    return box(
      clamp(cx - width / 2, LABEL_MARGIN, viewport.width - LABEL_MARGIN - width),
      clamp(cy + half + LABEL_GAP, LABEL_MARGIN, viewport.height - LABEL_MARGIN - h),
      width
    );
  });
}
