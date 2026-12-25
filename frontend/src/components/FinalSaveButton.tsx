import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "./ui";

// #749: the one Final Save button. While something blocks the save it carries
// a "N left" badge and, on hover (or keyboard focus, or a tap), a checklist
// popover that names every open item and jumps to its field. With nothing
// blocking it is a plain Final Save and no popover ever shows.

/** A blocker as the editor reports it: a key, its long label and a jump. */
export interface FinalSaveBlockerEntry {
  key: string;
  label: string;
  onFocus: () => void;
}

export interface FinalSaveChecklistItem {
  key: string;
  label: string;
  done: boolean;
  onJump: () => void;
}

/** Pointer intent before the popover opens, and the grace period before it closes. */
export const FINAL_SAVE_OPEN_DELAY_MS = 120;
export const FINAL_SAVE_CLOSE_DELAY_MS = 250;

const POPOVER_WIDTH = 320;
const POPOVER_GAP = 8;
const POPOVER_EDGE = 8;

/**
 * The short, parallel checklist label of a blocker. Every rule in
 * finalSaveBlockersFor maps here; an unknown rule falls back to its own label.
 */
export function finalSaveShortLabel(entry: {
  key: string;
  label: string;
}): string {
  const { key, label } = entry;
  if (key === "quotationLink") return "Link a quotation";
  if (key === "quotationClosed") return "Choose an open quotation";
  if (key === "quotationAllBought") return "Choose a quotation with items left";
  if (key === "header:businessCategory") return "Choose a business category";
  if (key === "header:poNumber") return "Enter the customer PO number";
  if (key === "lines:none") return "Add a line";
  if (key === "aggregate:layout") return "Fix the aggregate lines";
  if (key.startsWith("reconciliation:")) return "Resolve a quotation match";
  const lineRule = /^line:(\d+):(\w+)$/.exec(key);
  if (lineRule !== null) {
    const n = lineRule[1];
    if (lineRule[2] === "description") return `Describe line ${n}`;
    if (lineRule[2] === "quantity") return `Fix quantity on line ${n}`;
    if (lineRule[2] === "unitPrice") return `Fix price on line ${n}`;
    return `Fix ${label.toLowerCase()}`;
  }
  if (key.startsWith("header:")) return `Fix ${label.toLowerCase()}`;
  return `Fix ${label.toLowerCase()}`;
}

const BASE_SLOTS: ReadonlyArray<{
  slot: string;
  done: string;
  matches: (key: string) => boolean;
}> = [
  {
    slot: "link",
    done: "Link a quotation",
    matches: (key) => key.startsWith("quotation"),
  },
  {
    slot: "category",
    done: "Choose a business category",
    matches: (key) => key === "header:businessCategory",
  },
  {
    slot: "poNumber",
    done: "Enter the customer PO number",
    matches: (key) => key === "header:poNumber",
  },
  {
    slot: "lines",
    done: "Add a line",
    matches: (key) => key === "lines:none",
  },
];

/**
 * The checklist: the four standing requirements in a fixed order (done or
 * open), then every other open blocker appended, so the total only grows
 * when something else needs fixing.
 */
export function buildFinalSaveChecklist(
  blockers: ReadonlyArray<FinalSaveBlockerEntry>
): FinalSaveChecklistItem[] {
  const claimed = new Set<string>();
  const items: FinalSaveChecklistItem[] = BASE_SLOTS.map((slot) => {
    const open = blockers.find((entry) => slot.matches(entry.key));
    if (open === undefined) {
      return {
        key: slot.slot,
        label: slot.done,
        done: true,
        onJump: () => {},
      };
    }
    claimed.add(open.key);
    return {
      key: open.key,
      label: finalSaveShortLabel(open),
      done: false,
      onJump: open.onFocus,
    };
  });
  for (const entry of blockers) {
    if (claimed.has(entry.key)) continue;
    items.push({
      key: entry.key,
      label: finalSaveShortLabel(entry),
      done: false,
      onJump: entry.onFocus,
    });
  }
  return items;
}

/** The hidden summary the button's aria-describedby points at. */
export function finalSaveSummary(items: FinalSaveChecklistItem[]): string {
  const open = items.filter((item) => !item.done);
  if (open.length === 0) return "Ready to save.";
  const ready = items.length - open.length;
  return `${ready} of ${items.length} ready: ${open
    .map((item) => item.label.charAt(0).toLowerCase() + item.label.slice(1))
    .join(", ")}`;
}

/** Above the button, right edges aligned, flipped below with no room above. */
export function finalSavePopoverPlacement(
  trigger: { top: number; bottom: number; right: number },
  height: number,
  viewport: { width: number; height: number }
): { top: number; left: number; placement: "top" | "bottom" } {
  const left = Math.max(
    POPOVER_EDGE,
    Math.min(
      trigger.right - POPOVER_WIDTH,
      viewport.width - POPOVER_WIDTH - POPOVER_EDGE
    )
  );
  const above = trigger.top - POPOVER_GAP - height;
  if (above >= POPOVER_EDGE) return { top: above, left, placement: "top" };
  return { top: trigger.bottom + POPOVER_GAP, left, placement: "bottom" };
}

type FinalSaveButtonProps = {
  blockers: ReadonlyArray<FinalSaveBlockerEntry>;
  /** The label shown while the request runs (the shell and footer differ). */
  busyLabel: string;
  busy?: boolean;
  disabled?: boolean;
  onFinalSave: () => void;
  children?: ReactNode;
} & Pick<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & {
    "data-tutorial"?: string;
  };

export function FinalSaveButton({
  blockers,
  busyLabel,
  busy = false,
  disabled,
  onFinalSave,
  children = "Final Save",
  className,
  "data-tutorial": tutorial,
}: FinalSaveButtonProps) {
  const blocked = blockers.length > 0;
  const items = buildFinalSaveChecklist(blockers);
  const readyCount = items.filter((item) => item.done).length;
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const openTimer = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);
  const suppressFocusOpen = useRef(false);
  const summaryId = useId();
  const titleId = useId();

  const clearTimers = useCallback(() => {
    if (openTimer.current !== null) window.clearTimeout(openTimer.current);
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    openTimer.current = null;
    closeTimer.current = null;
  }, []);

  const close = useCallback(() => {
    clearTimers();
    setOpen(false);
    setPosition(null);
  }, [clearTimers]);

  const scheduleOpen = useCallback(() => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
    if (open || openTimer.current !== null) return;
    openTimer.current = window.setTimeout(() => {
      openTimer.current = null;
      setOpen(true);
    }, FINAL_SAVE_OPEN_DELAY_MS);
  }, [open]);

  const scheduleClose = useCallback(() => {
    if (openTimer.current !== null) {
      window.clearTimeout(openTimer.current);
      openTimer.current = null;
    }
    if (!open || closeTimer.current !== null) return;
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      setOpen(false);
      setPosition(null);
    }, FINAL_SAVE_CLOSE_DELAY_MS);
  }, [open]);

  const openNow = useCallback(() => {
    clearTimers();
    setOpen(true);
  }, [clearTimers]);

  useEffect(() => clearTimers, [clearTimers]);

  // Nothing blocks any more: the popover has nothing to say.
  useEffect(() => {
    if (!blocked && open) close();
  }, [blocked, open, close]);

  useLayoutEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    const popover = popoverRef.current;
    if (trigger === null || popover === null) return;
    const placed = finalSavePopoverPlacement(
      trigger.getBoundingClientRect(),
      popover.offsetHeight,
      { width: window.innerWidth, height: window.innerHeight }
    );
    setPosition({ top: placed.top, left: placed.left });
  }, [open, items.length]);

  // Esc closes it wherever focus is and returns focus to the button; a scroll
  // or a resize moves the anchor, so those close it too.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
      suppressFocusOpen.current = true;
      triggerRef.current?.focus();
      suppressFocusOpen.current = false;
    };
    const onMove = (event: Event) => {
      if (
        event.type === "scroll" &&
        event.target instanceof Node &&
        (popoverRef.current?.contains(event.target) ?? false)
      ) {
        return;
      }
      close();
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (
        target instanceof Node &&
        ((popoverRef.current?.contains(target) ?? false) ||
          (triggerRef.current?.contains(target) ?? false))
      ) {
        return;
      }
      close();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open, close]);

  const onFocus = (event: React.FocusEvent<HTMLButtonElement>) => {
    if (!blocked || suppressFocusOpen.current) return;
    let visible = true;
    try {
      visible = event.currentTarget.matches(":focus-visible");
    } catch {
      visible = true;
    }
    if (visible) openNow();
  };

  const jump = (item: FinalSaveChecklistItem) => {
    close();
    item.onJump();
  };

  return (
    <>
      <Button
        ref={triggerRef}
        variant="primary"
        aria-label="Final Save"
        aria-disabled={blocked ? true : undefined}
        aria-describedby={blocked ? summaryId : undefined}
        aria-haspopup={blocked ? "dialog" : undefined}
        aria-expanded={blocked ? open : undefined}
        data-tutorial={tutorial}
        className={className}
        busy={busy}
        disabled={disabled}
        onMouseEnter={blocked ? scheduleOpen : undefined}
        onMouseLeave={blocked ? scheduleClose : undefined}
        onFocus={onFocus}
        onBlur={() => {
          if (blocked) scheduleClose();
        }}
        onClick={() => {
          // A blocked Final Save never saves: the tap that opens the popover
          // on a touch screen is the same click.
          if (blocked) openNow();
          else onFinalSave();
        }}
      >
        {busy ? busyLabel : children}
        {blocked && !busy ? (
          <span
            aria-hidden="true"
            data-final-save-badge
            className="ml-2 inline-flex items-center rounded-full bg-white/20 px-1.5 py-0.5 text-caption font-semibold leading-none tabular-nums whitespace-nowrap"
          >
            {items.length - readyCount}
            <span className="hidden sm:inline">&nbsp;left</span>
          </span>
        ) : null}
      </Button>
      {blocked ? (
        <span id={summaryId} hidden>
          {finalSaveSummary(items)}
        </span>
      ) : null}
      {blocked && open
        ? createPortal(
            <div
              ref={popoverRef}
              data-final-save-popover
              style={{
                position: "fixed",
                top: position?.top ?? 0,
                left: position?.left ?? 0,
                width: POPOVER_WIDTH,
                visibility: position === null ? "hidden" : "visible",
                // A transparent bridge: the gap to the button is padding
                // inside the hover area, so the pointer never leaves it.
                paddingBottom: POPOVER_GAP,
                paddingTop: POPOVER_GAP,
              }}
              className="z-50"
              onMouseEnter={() => {
                if (closeTimer.current !== null) {
                  window.clearTimeout(closeTimer.current);
                  closeTimer.current = null;
                }
              }}
              onMouseLeave={scheduleClose}
            >
              <div
                role="dialog"
                aria-modal="false"
                aria-labelledby={titleId}
                className="rounded-xl border border-rule bg-white p-4 shadow-card"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h2
                    id={titleId}
                    className="text-small font-semibold text-ink-900"
                  >
                    Before Final Save
                  </h2>
                  <span className="text-caption text-ink-500 tabular-nums whitespace-nowrap">
                    {readyCount} of {items.length} ready
                  </span>
                </div>
                <div
                  aria-hidden="true"
                  className="mt-2 flex gap-1"
                  data-final-save-progress
                >
                  {items.map((item, index) => (
                    <span
                      key={item.key}
                      data-filled={index < readyCount ? "true" : "false"}
                      className={`h-1 flex-1 rounded-full ${
                        index < readyCount ? "bg-accent-600" : "bg-rule"
                      }`}
                    />
                  ))}
                </div>
                <ul className="mt-3 grid gap-0.5">
                  {items.map((item) => (
                    <li key={item.key}>
                      {item.done ? (
                        <div
                          data-final-save-item="done"
                          className="flex items-center gap-2 px-2 py-1.5 text-small text-ink-500"
                        >
                          <svg
                            aria-hidden="true"
                            width="14"
                            height="14"
                            viewBox="0 0 16 16"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            className="shrink-0 text-accent-700"
                          >
                            <path d="M3.5 8.5l3 3 6-7" />
                          </svg>
                          <span className="sr-only">Done: </span>
                          {item.label}
                        </div>
                      ) : (
                        <button
                          type="button"
                          data-final-save-item="open"
                          onClick={() => jump(item)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-small font-medium text-ink-900 hover:bg-accent-50 hover:ring-1 hover:ring-accent-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
                        >
                          <span
                            aria-hidden="true"
                            className="h-3.5 w-3.5 shrink-0 rounded-full border border-ink-400"
                          />
                          {item.label}
                          <svg
                            aria-hidden="true"
                            width="14"
                            height="14"
                            viewBox="0 0 16 16"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.5"
                            data-final-save-arrow
                            className="ml-auto shrink-0 text-ink-400"
                          >
                            <path d="M3 8h10M9 4l4 4-4 4" />
                          </svg>
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
