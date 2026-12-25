import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  RING_ORDER,
  SLOT_SHORTCUT,
  type RingLayout,
  type RingSlotId,
  type RowAction,
  type RowActionSet,
  type RingLabelBox,
  type RingLabelText,
  HUB_RADIUS,
  hubFace,
  ringBandWidth,
  ringLabelBoxes,
} from "../rowActions";
import { formatBinding, loadBindings } from "../shortcuts";

// #746 Direction F: the action ring around the pointer, and the hold progress
// ring that grows into its hub. Both render in the browser's top layer (the
// popover API), so no sticky header, selection bar, summary rail, Select
// popover or row menu can paint over a slot or a label. Where the popover API
// is missing they fall back to a portal on body above every app layer.

/** Above every app layer, for engines without the popover API. */
const TOP_LAYER_Z = 2147483000;

/** The popover API (top layer). Engines without it get the z-index portal. */
function supportsPopover(): boolean {
  return typeof HTMLElement !== "undefined" && "showPopover" in HTMLElement.prototype;
}

export function TopLayer({
  children,
  label,
  interactive = true,
  dataAttr,
}: {
  children: ReactNode;
  label?: string;
  interactive?: boolean;
  dataAttr: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const node = ref.current as (HTMLDivElement & { showPopover?: () => void }) | null;
    if (node === null || typeof node.showPopover !== "function") return;
    try {
      node.showPopover();
    } catch {
      // Already shown, or detached mid-render: the portal fallback still draws.
    }
  }, []);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={ref}
      popover={supportsPopover() ? "manual" : undefined}
      aria-label={label}
      {...{ [dataAttr]: "" }}
      style={{
        position: "fixed",
        inset: 0,
        width: "100vw",
        height: "100vh",
        maxWidth: "none",
        maxHeight: "none",
        margin: 0,
        padding: 0,
        border: 0,
        background: "transparent",
        overflow: "visible",
        zIndex: TOP_LAYER_Z,
        pointerEvents: interactive ? "auto" : "none",
      }}
    >
      {children}
    </div>,
    document.body
  );
}

// ------------------------------------------------------------ hold progress

/** The progress ring's box, and its track radius (32px box, 3px stroke). */
const HOLD_BOX = 32;
const HOLD_RADIUS = 12.5;
const HOLD_CIRCUMFERENCE = 2 * Math.PI * HOLD_RADIUS;

export type HoldPhase = "fill" | "cancel" | "done";

/**
 * The fill-up cue shown from 150ms into a hold. A white disc with a soft
 * shadow carries a quiet ink track and an accent fill with round caps, so it
 * reads on a white field, on the paper background and over the teal
 * selection bar alike. The fill is linear (a timer); on completion it grows
 * and fades into the ring's hub; on cancel it fades out.
 */
export function HoldProgress({
  x,
  y,
  duration,
  phase,
}: {
  x: number;
  y: number;
  /** Fill time in ms: the hold threshold minus the 150ms delay. */
  duration: number;
  phase: HoldPhase;
}) {
  const motion =
    phase === "fill"
      ? "motion-safe:animate-[row-hold-in_80ms_ease-out_both]"
      : phase === "done"
        ? "motion-safe:animate-[row-hold-morph_120ms_ease-out_both] motion-reduce:opacity-0"
        : "animate-[row-hold-out_100ms_linear_both]";
  return (
    <TopLayer dataAttr="data-row-hold-layer" interactive={false}>
      <div
        data-row-hold={phase}
        aria-hidden="true"
        style={{ left: x - HOLD_BOX / 2, top: y - HOLD_BOX / 2, width: HOLD_BOX, height: HOLD_BOX }}
        className={`pointer-events-none absolute ${motion}`}
      >
        <svg
          width={HOLD_BOX}
          height={HOLD_BOX}
          viewBox={`0 0 ${HOLD_BOX} ${HOLD_BOX}`}
          className="drop-shadow-[0_1px_3px_rgba(50,44,30,0.28)]"
        >
          <circle cx="16" cy="16" r="15.5" fill="white" />
          <circle
            cx="16"
            cy="16"
            r={HOLD_RADIUS}
            fill="none"
            strokeWidth="3"
            className="stroke-ink-900/15"
          />
          <circle
            data-row-hold-fill=""
            cx="16"
            cy="16"
            r={HOLD_RADIUS}
            fill="none"
            strokeWidth="3"
            strokeLinecap="round"
            transform="rotate(-90 16 16)"
            strokeDasharray={HOLD_CIRCUMFERENCE}
            style={{
              strokeDashoffset: phase === "fill" ? HOLD_CIRCUMFERENCE : 0,
              animationDuration: `${duration}ms`,
              ["--hold-circ" as string]: `${HOLD_CIRCUMFERENCE}`,
            }}
            className={`stroke-accent-600 ${
              phase === "fill"
                ? "animate-[row-hold-fill_linear_forwards] motion-reduce:[animation-timing-function:steps(4,end)]"
                : ""
            }`}
          />
        </svg>
      </div>
    </TopLayer>
  );
}

// --------------------------------------------------------------------- ring

export interface RingTarget {
  /** The row's box when the ring opened (viewport px). */
  rect: { left: number; top: number; right: number; bottom: number };
}

function slotAction(set: RowActionSet, id: RingSlotId): RowAction | undefined {
  if (id === "more") return undefined;
  return set[id];
}

const SLOT_FALLBACK: Record<RingSlotId, string> = {
  moveUp: "Move up",
  addChild: "Add sub-item",
  addDescription: "Add description line",
  more: "More…",
  remove: "Delete",
  moveDown: "Move down",
};

const SLOT_ICONS: Record<RingSlotId, ReactNode> = {
  moveUp: <path d="M8 12.5v-9M4.5 7 8 3.5 11.5 7" />,
  addChild: <path d="M3.5 2.5v6.25a1 1 0 0 0 1 1H7M11.5 7v6M8.5 10h6" />,
  addDescription: <path d="M2.5 4h11M2.5 7.5h6M2.5 11h4M11.5 8.5v5M9 11h5" />,
  more: (
    <>
      <circle cx="3.5" cy="8" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12.5" cy="8" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  remove: (
    <path d="M2.75 4.25h10.5M6.25 4.25V2.75h3.5v1.5M4.25 4.25l.6 8.35a1 1 0 0 0 1 .9h4.3a1 1 0 0 0 1-.9l.6-8.35" />
  ),
  moveDown: <path d="M8 3.5v9M4.5 9 8 12.5 11.5 9" />,
};

export function SlotIcon({ id, size = 16 }: { id: RingSlotId; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {SLOT_ICONS[id]}
    </svg>
  );
}

/** The nearest point on a rectangle's border to a point. */
function nearestOnBorder(
  point: { x: number; y: number },
  rect: RingTarget["rect"]
): { x: number; y: number } {
  const inside =
    point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
  if (!inside) {
    return {
      x: Math.min(Math.max(point.x, rect.left), rect.right),
      y: Math.min(Math.max(point.y, rect.top), rect.bottom),
    };
  }
  const toTop = point.y - rect.top;
  const toBottom = rect.bottom - point.y;
  return toTop <= toBottom ? { x: point.x, y: rect.top } : { x: point.x, y: rect.bottom };
}

/**
 * The surface the slots sit on: an annulus arc centred on the hub, through
 * every slot, with round ends -- a half ring, or a quarter one in a corner.
 * Drawn as one wide round-capped stroke over a hairline one, so the shape is
 * exact at any size.
 */
function bandPath(layout: RingLayout): string {
  const first = layout.slots[0];
  const last = layout.slots[layout.slots.length - 1];
  const { x, y } = layout.hub;
  const sweep = layout.side === 1 ? (first.angle > last.angle ? 1 : 0) : first.angle > last.angle ? 0 : 1;
  const large = Math.abs(first.angle - last.angle) > 180 ? 1 : 0;
  return `M ${x + first.x} ${y + first.y} A ${layout.radius} ${layout.radius} 0 ${large} ${sweep} ${x + last.x} ${y + last.y}`;
}

/** Every slot's label text and shortcut, as the ring will render them. */
export function ringLabelTexts(set: RowActionSet): Record<RingSlotId, RingLabelText> {
  const bindings = loadBindings();
  const out = {} as Record<RingSlotId, RingLabelText>;
  for (const id of RING_ORDER) {
    const action = SLOT_SHORTCUT[id];
    out[id] = {
      text: slotAction(set, id)?.label ?? SLOT_FALLBACK[id],
      ...(action === undefined || id === "more" ? {} : { shortcut: formatBinding(bindings[action]) }),
    };
  }
  return out;
}


export function RowRing({
  layout,
  set,
  hubLabel,
  target,
  aim,
  visible,
  focusFirst,
  onRun,
  onAim,
  onClose,
}: {
  layout: RingLayout;
  set: RowActionSet;
  /** "Line 2", or the selection's count ("2 lines"). */
  hubLabel: string;
  target: RingTarget;
  /** The slot a press is pointing at (marking menu). */
  aim: RingSlotId | null;
  /** False for the first 180ms of a right-button press (a flick never draws). */
  visible: boolean;
  /** A keyboard open lands on the first enabled slot. */
  focusFirst: boolean;
  onRun: (slot: RingSlotId, rect: DOMRect | null) => void;
  onAim: (slot: RingSlotId | null) => void;
  onClose: (refocus: boolean) => void;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const disabledOf = (id: RingSlotId) => {
    if (id === "more") return false;
    const action = slotAction(set, id);
    return action === undefined || action.disabled === true;
  };

  useEffect(() => {
    if (focusFirst) {
      const first = RING_ORDER.findIndex((id) => !disabledOf(id));
      slotRefs.current[first >= 0 ? first : 0]?.focus({ preventScroll: true });
    } else {
      menuRef.current?.focus({ preventScroll: true });
    }
    const onMove = () => onClose(true);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
    // Focus once on open; the close handler is stable for the ring's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const focusSlot = (index: number) => {
    const count = RING_ORDER.length;
    slotRefs.current[(index + count) % count]?.focus();
  };
  const focusedIndex = () =>
    slotRefs.current.findIndex((node) => node === document.activeElement);

  const run = (id: RingSlotId, index: number) => {
    if (disabledOf(id)) return;
    onRun(id, slotRefs.current[index]?.getBoundingClientRect() ?? null);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const key = event.key;
    if (key === "Escape" || key === "Tab") {
      event.preventDefault();
      onClose(true);
      return;
    }
    if (key === "ArrowDown" || key === "ArrowRight") {
      event.preventDefault();
      focusSlot(focusedIndex() + 1);
      return;
    }
    if (key === "ArrowUp" || key === "ArrowLeft") {
      event.preventDefault();
      const at = focusedIndex();
      focusSlot(at < 0 ? RING_ORDER.length - 1 : at - 1);
      return;
    }
    if (key === "Home" || key === "End") {
      event.preventDefault();
      focusSlot(key === "Home" ? 0 : RING_ORDER.length - 1);
      return;
    }
    const digit = Number(key);
    if (Number.isInteger(digit) && digit >= 1 && digit <= RING_ORDER.length) {
      event.preventDefault();
      run(RING_ORDER[digit - 1], digit - 1);
    }
  };

  const hub = layout.hub;
  const anchor = nearestOnBorder(hub, target.rect);
  const half = layout.slotSize / 2;
  const texts = ringLabelTexts(set);
  const label = (id: RingSlotId) => texts[id].text;
  const viewport =
    typeof window === "undefined"
      ? { width: 1280, height: 800 }
      : { width: window.innerWidth, height: window.innerHeight };
  const boxes = ringLabelBoxes(layout, texts, viewport);
  const face = hubFace(hubLabel);
  const band = ringBandWidth(layout);
  // The connector runs from the hub's rim to the row, only when the hub had
  // to shift off the row it acts on.
  const toRow = Math.hypot(anchor.x - hub.x, anchor.y - hub.y);
  const onRow =
    hub.x >= target.rect.left &&
    hub.x <= target.rect.right &&
    hub.y >= target.rect.top &&
    hub.y <= target.rect.bottom;
  const connector =
    !onRow && toRow > HUB_RADIUS + 4
      ? {
          x1: hub.x + ((anchor.x - hub.x) / toRow) * HUB_RADIUS,
          y1: hub.y + ((anchor.y - hub.y) / toRow) * HUB_RADIUS,
        }
      : null;

  return (
    <TopLayer dataAttr="data-row-ring-layer" label={`Actions for ${hubLabel}`}>
      <div
        data-row-ring=""
        data-ring-shape={layout.shape}
        data-ring-side={layout.side === 1 ? "right" : "left"}
        style={{ opacity: visible ? undefined : 0 }}
        className="absolute inset-0"
      >
        {/* Outside the ring: a light scrim with the target row cut out of
            it, so the row stays lit (and outlined) above everything else. A
            press anywhere outside the slots closes the ring. */}
        <div
          data-row-ring-scrim=""
          aria-hidden="true"
          onPointerDown={(event) => {
            event.preventDefault();
            onClose(true);
          }}
          onContextMenu={(event) => event.preventDefault()}
          className="absolute inset-0"
        />
        <div
          data-row-ring-target=""
          aria-hidden="true"
          style={{
            left: target.rect.left - 2,
            top: target.rect.top - 2,
            width: target.rect.right - target.rect.left + 4,
            height: target.rect.bottom - target.rect.top + 4,
            boxShadow:
              "0 0 0 200vmax rgba(28, 27, 25, 0.16), 0 6px 18px rgba(50, 44, 30, 0.14)",
          }}
          className="pointer-events-none absolute rounded-lg ring-2 ring-accent-500 motion-safe:animate-[row-ring-scrim-in_120ms_ease-out_both]"
        />
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        >
          {connector === null ? null : (
            <>
              <line
                data-row-ring-connector=""
                x1={connector.x1}
                y1={connector.y1}
                x2={anchor.x}
                y2={anchor.y}
                strokeWidth="2"
                strokeLinecap="round"
                className="stroke-accent-500"
              />
              <circle cx={anchor.x} cy={anchor.y} r="3.5" className="fill-accent-500" />
            </>
          )}
          <g
            data-row-ring-band=""
            style={{ transformOrigin: `${hub.x}px ${hub.y}px` }}
            className="drop-shadow-[0_10px_24px_rgba(50,44,30,0.18)] motion-safe:animate-[row-ring-disc-in_140ms_ease-out_both]"
          >
            <path
              d={bandPath(layout)}
              fill="none"
              strokeWidth={band + 2}
              strokeLinecap="round"
              className="stroke-ink-900/10"
            />
            <path
              d={bandPath(layout)}
              fill="none"
              strokeWidth={band}
              strokeLinecap="round"
              className="stroke-white"
            />
          </g>
        </svg>

        <div
          ref={menuRef}
          role="menu"
          tabIndex={-1}
          aria-label={`Actions for ${hubLabel}`}
          aria-orientation="vertical"
          onKeyDown={onKeyDown}
          className="outline-hidden"
        >
          {RING_ORDER.map((id, index) => {
            const slot = layout.slots[index];
            const disabled = disabledOf(id);
            const action = slotAction(set, id);
            const aimed = aim === id;
            const cx = hub.x + slot.x;
            const cy = hub.y + slot.y;
            const danger = id === "remove";
            return (
              <button
                key={id}
                ref={(node) => {
                  slotRefs.current[index] = node;
                }}
                type="button"
                role="menuitem"
                data-ring-slot={id}
                data-aimed={aimed ? "" : undefined}
                aria-label={action?.ariaLabel ?? label(id)}
                aria-disabled={disabled ? true : undefined}
                aria-keyshortcuts={String(index + 1)}
                title={action?.title}
                onClick={() => run(id, index)}
                onPointerEnter={() => onAim(id)}
                onPointerLeave={() => onAim(null)}
                style={
                  {
                    left: cx - half,
                    top: cy - half,
                    width: layout.slotSize,
                    height: layout.slotSize,
                    "--ring-from-x": `${-slot.x}px`,
                    "--ring-from-y": `${-slot.y}px`,
                    // The bloom runs outward from the hub, slot by slot.
                    animationDelay: `${40 + index * 14}ms`,
                  } as React.CSSProperties
                }
                className={`group/slot absolute flex items-center justify-center rounded-full border outline-hidden transition-[transform,box-shadow,background-color,color] duration-100 ease-out motion-safe:animate-[row-ring-slot-in_140ms_cubic-bezier(0.2,0.9,0.3,1.15)_both] focus-visible:outline-hidden ${
                  disabled
                    ? "border-rule bg-paper-subtle text-ink-300 shadow-card"
                    : aimed
                      ? danger
                        ? "-translate-y-px border-danger-300 bg-danger-50 text-danger-700 shadow-pop ring-2 ring-danger-400/60"
                        : "-translate-y-px border-accent-300 bg-accent-50 text-accent-800 shadow-pop ring-2 ring-accent-500/50"
                      : danger
                        ? "border-rule bg-white text-danger-600 shadow-[0_1px_2px_rgba(60,52,34,0.08),0_3px_8px_rgba(50,44,30,0.12)] hover:-translate-y-px hover:bg-danger-50 hover:shadow-pop focus-visible:-translate-y-px focus-visible:bg-danger-50 focus-visible:ring-2 focus-visible:ring-danger-400/60"
                        : "border-rule bg-white text-ink-700 shadow-[0_1px_2px_rgba(60,52,34,0.08),0_3px_8px_rgba(50,44,30,0.12)] hover:-translate-y-px hover:bg-accent-50 hover:text-accent-800 hover:shadow-pop focus-visible:-translate-y-px focus-visible:bg-accent-50 focus-visible:text-accent-800 focus-visible:ring-2 focus-visible:ring-accent-500/50"
                }`}
              >
                <SlotIcon id={id} />
                <SlotLabel
                  box={boxes[index]}
                  text={texts[id].text}
                  shortcut={texts[id].shortcut}
                  originX={cx - half}
                  originY={cy - half}
                  centreX={cx}
                  half={half}
                  always={layout.labels}
                  disabled={disabled}
                  danger={danger}
                />
              </button>
            );
          })}
        </div>
        <div
          data-row-ring-hub=""
          aria-hidden="true"
          style={
            {
              left: hub.x - HUB_RADIUS,
              top: hub.y - HUB_RADIUS,
              width: HUB_RADIUS * 2,
              height: HUB_RADIUS * 2,
              "--ring-from-x": `${layout.point.x - hub.x}px`,
              "--ring-from-y": `${layout.point.y - hub.y}px`,
            } as React.CSSProperties
          }
          className="pointer-events-none absolute flex flex-col items-center justify-center rounded-full border-2 border-accent-600 bg-white text-center shadow-[0_2px_4px_rgba(50,44,30,0.10),0_8px_20px_rgba(50,44,30,0.16)] motion-safe:animate-[row-ring-hub-in_140ms_ease-out_both]"
        >
          {face.value === null ? (
            <span className="line-clamp-2 max-w-[52px] text-xs/[14px] font-medium text-ink-800">
              {face.caption}
            </span>
          ) : /^\d/.test(hubLabel) ? (
            <>
              <span className="text-body/5 font-semibold tabular-nums text-ink-900">{face.value}</span>{" "}
              <span className="text-xs/3.5 text-ink-500">{face.caption}</span>
            </>
          ) : (
            <>
              <span className="text-xs/3.5 text-ink-500">{face.caption}</span>{" "}
              <span className="text-body/5 font-semibold tabular-nums text-ink-900">{face.value}</span>
            </>
          )}
        </div>
      </div>
    </TopLayer>
  );
}

/**
 * A slot's label: a solid pill with a shadow, never bare text over the row,
 * at the box `ringLabelBoxes` chose (so it never covers the hub, a slot or
 * another label). Every slot shows one on a labelled half ring; otherwise
 * only the aimed or focused slot does (the pill is the slot's tooltip).
 */
function SlotLabel({
  box,
  text,
  shortcut,
  originX,
  originY,
  centreX,
  half,
  always,
  disabled,
  danger,
}: {
  box: RingLabelBox;
  text: string;
  shortcut?: string;
  /** The slot button's top-left, in viewport px: the label is its child. */
  originX: number;
  originY: number;
  centreX: number;
  half: number;
  always: boolean;
  disabled: boolean;
  danger: boolean;
}) {
  // Anchor the edge nearest the slot, so a slightly wider rendered label
  // grows away from the ring rather than back over it.
  const top = box.top - originY;
  let style: React.CSSProperties;
  if (box.left >= centreX + half) {
    style = { left: box.left - originX, top };
  } else if (box.left + box.width <= centreX - half) {
    style = { right: originX + 2 * half - (box.left + box.width), top };
  } else {
    style = { left: box.left + box.width / 2 - originX, top, transform: "translateX(-50%)" };
  }
  return (
    <span
      data-ring-label=""
      aria-hidden="true"
      style={style}
      className={`pointer-events-none absolute z-10 flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border border-rule bg-white px-2.5 text-xs font-medium shadow-[0_1px_2px_rgba(60,52,34,0.08),0_2px_6px_rgba(50,44,30,0.10)] ${
        disabled ? "text-ink-400" : danger ? "text-danger-700" : "text-ink-800"
      } ${
        always
          ? ""
          : "invisible group-hover/slot:visible group-focus-visible/slot:visible group-data-[aimed]/slot:visible"
      }`}
    >
      {text}
      {box.shortcut && shortcut !== undefined ? (
        <span className="font-normal tabular-nums text-ink-500">{shortcut}</span>
      ) : null}
    </span>
  );
}
