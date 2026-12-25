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
  hub: { x: number; y: number };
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

const HALF_RADIUS = 82;
const QUARTER_RADIUS = 118;
const EDGE = 8;
const LABEL_ROOM = 280;
const LABEL_STACK = 6 + 24;
/** Below this distance from the hub nothing is aimed. */
export const RING_DEAD_ZONE = 18;

const HALF_ANGLES = [90, 54, 18, -18, -54, -90];
const QUARTER_DOWN = [0, -18, -36, -54, -72, -90];
const QUARTER_UP = [90, 72, 54, 36, 18, 0];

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

/**
 * Where the ring draws for a pointer (or a focused row's lead). The half ring
 * is canonical and opens away from the nearer side edge; near the top or the
 * bottom edge it folds to a quarter ring with the same top-to-bottom order.
 * The hub moves off the point only when even the folded ring would not fit.
 */
export function ringLayout(
  point: { x: number; y: number },
  viewport: { width: number; height: number },
  options: { touch?: boolean } = {}
): RingLayout {
  const slotSize = options.touch ? 44 : 36;
  const half = slotSize / 2;
  const roomRight = viewport.width - point.x;
  const roomLeft = point.x;
  const side: 1 | -1 = roomRight >= Math.min(LABEL_ROOM, roomLeft) || roomRight >= roomLeft ? 1 : -1;
  const sideRoom = side === 1 ? roomRight : roomLeft;
  const labels = sideRoom >= LABEL_ROOM;
  const vertical = HALF_RADIUS + half + (labels ? LABEL_STACK : 0) + EDGE;
  const fitsHalf =
    point.y - vertical >= 0 && point.y + vertical <= viewport.height;

  if (fitsHalf || viewport.height < 2 * (QUARTER_RADIUS + half + EDGE)) {
    const reach = labels ? LABEL_ROOM : HALF_RADIUS + half + EDGE;
    const x =
      side === 1
        ? clamp(point.x, EDGE + half, viewport.width - reach)
        : clamp(point.x, reach, viewport.width - EDGE - half);
    const needV = HALF_RADIUS + half + (labels ? LABEL_STACK : 0) + EDGE;
    const y = clamp(point.y, needV, viewport.height - needV);
    return {
      hub: { x, y },
      shape: "half",
      side,
      radius: HALF_RADIUS,
      slotSize,
      labels,
      slots: place(HALF_ANGLES, HALF_RADIUS, side),
    };
  }

  const down = point.y < viewport.height / 2;
  const reach = QUARTER_RADIUS + half + EDGE;
  const x =
    side === 1
      ? clamp(point.x, EDGE + half, viewport.width - reach)
      : clamp(point.x, reach, viewport.width - EDGE - half);
  const y = down
    ? clamp(point.y, EDGE + half, viewport.height - reach)
    : clamp(point.y, reach, viewport.height - EDGE - half);
  return {
    hub: { x, y },
    shape: "quarter",
    side,
    vertical: down ? "down" : "up",
    radius: QUARTER_RADIUS,
    slotSize,
    labels: false,
    slots: place(down ? QUARTER_DOWN : QUARTER_UP, QUARTER_RADIUS, side),
  };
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
export const FLICK_MIN_DISTANCE = 28;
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

/** #746: a ring label's rough width at the caption size (no layout pass). */
export function ringLabelWidth(text: string, shortcut?: string): number {
  return Math.ceil(text.length * 6.6 + (shortcut === undefined ? 0 : shortcut.length * 6.6 + 6) + 18);
}

/**
 * #746: where a slot's label goes, kept inside the viewport. Beside the slot
 * on the ring's open side when the full label fits there; else on the other
 * side if it fits there; else on whichever side has more room, without its
 * shortcut. A label above or below a slot (Move up / Move down on a half
 * ring) is centred and shifted back inside the viewport. 4px margins.
 */
export function ringLabelPlacement({
  side,
  centreX,
  half,
  full,
  short,
  viewportWidth,
  vertical,
}: {
  side: 1 | -1;
  centreX: number;
  half: number;
  full: number;
  short: number;
  viewportWidth: number;
  vertical: boolean;
}): { side: "left" | "right" | "centre"; shortcut: boolean; shift: number } {
  const margin = 4;
  if (vertical) {
    const shortcut = full <= viewportWidth - margin * 2;
    const width = shortcut ? full : short;
    const left = centreX - width / 2;
    const right = centreX + width / 2;
    let shift = 0;
    if (left < margin) shift = margin - left;
    else if (right > viewportWidth - margin) shift = viewportWidth - margin - right;
    return { side: "centre", shortcut, shift: Math.round(shift) };
  }
  const room = {
    right: viewportWidth - (centreX + half + 6) - margin,
    left: centreX - half - 6 - margin,
  };
  const preferred = side === 1 ? "right" : "left";
  const other = side === 1 ? "left" : "right";
  if (room[preferred] >= full) return { side: preferred, shortcut: true, shift: 0 };
  if (room[other] >= full) return { side: other, shortcut: true, shift: 0 };
  const roomier = room[other] > room[preferred] ? other : preferred;
  return { side: roomier, shortcut: false, shift: 0 };
}
