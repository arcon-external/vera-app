import type { RowMenuItem } from "./components/RowMenu";
import { formatBinding, loadBindings, type ActionId } from "./shortcuts";

export interface RowAction {
  label: string;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  run: () => void;
}

export interface RowActionSet {
  label: string;
  moveUp?: RowAction;
  moveDown?: RowAction;
  addChild?: RowAction;
  addDescription?: RowAction;
  extras?: RowMenuItem[];
  remove?: RowAction;
}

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

export function rowMenuItems(set: RowActionSet): RowMenuItem[] {
  const out: RowMenuItem[] = [];
  if (set.moveUp !== undefined) out.push(toItem("moveUp", set.moveUp));
  if (set.moveDown !== undefined) out.push(toItem("moveDown", set.moveDown));
  if (set.addDescription !== undefined) {
    out.push(toItem("addDescription", set.addDescription));
  }
  if (set.addChild !== undefined) out.push(toItem("addChild", set.addChild));
  out.push(...(set.extras ?? []));
  if (set.remove !== undefined) out.push(toItem("remove", set.remove));
  return out;
}

export interface RingSlotPlacement {
  id: RingSlotId;
  angle: number;
  x: number;
  y: number;
}

export interface RingLayout {
  hub: { x: number; y: number };
  point: { x: number; y: number };
  shape: "half" | "quarter";
  side: 1 | -1;
  vertical?: "down" | "up";
  radius: number;
  slotSize: number;
  labels: boolean;
  slots: RingSlotPlacement[];
}

export const HUB_RADIUS = 30;
export const RING_DEAD_ZONE = HUB_RADIUS;
const BAND_PAD = 10;
const EDGE = 8;
const LABEL_GAP = 6;
export const RING_LABEL_HEIGHT = 24;
const LABEL_MARGIN = 4;

const HALF_ANGLES = [90, 54, 18, -18, -54, -90];
const QUARTER_DOWN = [0, -18, -36, -54, -72, -90];
const QUARTER_UP = [90, 72, 54, 36, 18, 0];

function radiusFor(shape: "half" | "quarter", slotSize: number): number {
  if (shape === "half") return slotSize > 36 ? 100 : 88;
  return slotSize > 36 ? 172 : 150;
}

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

interface Extent {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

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
  const side = Math.sign(first.x + last.x + slots[2].x) || 1;
  const lo = Math.min(first.angle, last.angle);
  const hi = Math.max(first.angle, last.angle);
  for (let deg = lo; deg <= hi; deg += 1) {
    const rad = (deg * Math.PI) / 180;
    grow(side * Math.cos(rad) * outer, -Math.sin(rad) * outer);
  }
  for (const end of [first, last]) {
    grow(end.x - band / 2, end.y - band / 2);
    grow(end.x + band / 2, end.y + band / 2);
  }
  return ext;
}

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

function fitsX(ext: Extent, x: number, width: number): boolean {
  return x + ext.left >= EDGE && x + ext.right <= width - EDGE;
}
function fitsY(ext: Extent, y: number, height: number): boolean {
  return y + ext.top >= EDGE && y + ext.bottom <= height - EDGE;
}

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

  for (const [side, half] of [
    [1, right],
    [-1, left],
  ] as const) {
    if (fitsX(half.labelled, point.x, viewport.width) && fitsY(half.labelled, point.y, viewport.height)) {
      return finish("half", side, half.slots, half.labelled, halfRadius, true);
    }
  }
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

export function ringBounds(layout: RingLayout): Extent {
  const ext = surfaceExtent(layout.slots, layout.radius, layout.slotSize);
  return {
    left: layout.hub.x + ext.left,
    top: layout.hub.y + ext.top,
    right: layout.hub.x + ext.right,
    bottom: layout.hub.y + ext.bottom,
  };
}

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

export type HoldStep = "quick" | "normal" | "relaxed";

export const HOLD_DURATIONS: Record<HoldStep, number> = {
  quick: 300,
  normal: 400,
  relaxed: 550,
};
export const HOLD_PROGRESS_DELAY = 150;
export const HOLD_SLOP = 5;
export const FLICK_MIN_DISTANCE = 36;
export const FLICK_MAX_MS = 400;

export interface RowActionSettings {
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

export const DRAG_THRESHOLD = 5;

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

export function ringLabelWidth(text: string, shortcut?: string): number {
  return Math.ceil(text.length * 7 + (shortcut === undefined ? 0 : shortcut.length * 7 + 6) + 22);
}

export interface RingLabelBox {
  id: RingSlotId;
  left: number;
  top: number;
  width: number;
  height: number;
  shortcut: boolean;
}

export function ringLabelBoxes(
  layout: RingLayout,
  labels: Record<RingSlotId, RingLabelText>,
  viewport: { width: number; height: number }
): RingLabelBox[] {
  const half = layout.slotSize / 2;
  const h = RING_LABEL_HEIGHT;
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
