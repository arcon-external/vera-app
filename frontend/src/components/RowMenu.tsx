import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// #747: the one row-level overflow menu (⋯) both editors use -- line rows,
// sub-item rows and the PO aggregate header. It renders in a portal on
// document.body, anchored to its trigger, and flips upward when the viewport
// has no room below.

export interface RowMenuItem {
  id: string;
  label: string;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  tone?: "danger";
  /** #746: the item's shortcut, shown right-aligned ("Alt+↑"). */
  shortcut?: string;
  /** An item that opens a disclosure elsewhere reports it (aria-expanded). */
  expanded?: boolean;
  /** The id of the region the item controls (aria-controls). */
  controls?: string;
  onSelect: () => void;
}

/** The menu's width (w-52) and the gap to its trigger, in px. */
const ROW_MENU_WIDTH = 208;
const ROW_MENU_GAP = 4;
const ROW_MENU_EDGE = 8;

/**
 * Where the open menu sits: under its trigger, right edges aligned, or above
 * it when the viewport has no room below. Pure, so the flip is testable.
 */
export function rowMenuPlacement(
  trigger: { top: number; bottom: number; right: number },
  menuHeight: number,
  viewport: { width: number; height: number }
): { top: number; left: number; placement: "top" | "bottom" } {
  const left = Math.max(
    ROW_MENU_EDGE,
    Math.min(trigger.right - ROW_MENU_WIDTH, viewport.width - ROW_MENU_WIDTH - ROW_MENU_EDGE)
  );
  const below = trigger.bottom + ROW_MENU_GAP;
  const fitsBelow = below + menuHeight <= viewport.height - ROW_MENU_EDGE;
  const above = trigger.top - ROW_MENU_GAP - menuHeight;
  if (!fitsBelow && above >= ROW_MENU_EDGE) {
    return { top: above, left, placement: "top" };
  }
  return { top: below, left, placement: "bottom" };
}

/**
 * The line / sub-item row menu (⋯), shared by the PO and quotation grids.
 * #747: it renders in a portal on document.body, so no later row can paint
 * over it, anchored to its trigger and flipped upward when there is no room
 * below. Keyboard: Enter/Space or the arrows open it, the arrows move, Esc
 * closes and returns focus to the trigger; an outside click, a scroll or a
 * resize closes it too. A divider sets the danger action (Delete) apart.
 */
export function RowMenu({
  label,
  items,
  tutorialAnchor,
}: {
  label: string;
  items: RowMenuItem[];
  /** #735: the quotation tour points at the menu that now holds Split. */
  tutorialAnchor?: string;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    placement: "top" | "bottom";
  } | null>(null);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const closeMenu = useCallback((refocusTrigger: boolean) => {
    setOpen(false);
    setPosition(null);
    if (refocusTrigger) triggerRef.current?.focus();
  }, []);

  const place = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (trigger === null || menu === null) return;
    setPosition(
      rowMenuPlacement(trigger.getBoundingClientRect(), menu.offsetHeight, {
        width: window.innerWidth,
        height: window.innerHeight,
      })
    );
  }, []);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  // Focus the first item only once the menu is placed: until then it is
  // visibility:hidden, and a browser refuses focus inside a hidden subtree.
  const placed = position !== null;
  useEffect(() => {
    if (!open || !placed) return;
    const first = items.findIndex((item) => !item.disabled);
    if (first >= 0) itemRefs.current[first]?.focus({ preventScroll: true });
    // Focus moves once, when the menu becomes visible.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, placed]);

  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      ((rootRef.current?.contains(target) ?? false) ||
        (menuRef.current?.contains(target) ?? false));
    const onPointerDown = (event: MouseEvent) => {
      if (!inside(event.target)) closeMenu(false);
    };
    // Anything that moves the trigger would leave the menu floating in the
    // wrong place, so it closes; focus goes back to the ⋯ button when it was
    // inside the menu.
    const onMove = (event: Event) => {
      if (event.type === "scroll" && inside(event.target)) return;
      const focusInside = inside(document.activeElement);
      closeMenu(focusInside);
    };
    // Esc closes the menu wherever focus is (it can still be on ⋯ after a
    // touch or a click that the browser did not let move focus).
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeMenu(true);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
    // Item identity is rebuilt every render; the listeners only need `open`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const enabledIndexes = (): number[] => {
    const out: number[] = [];
    items.forEach((item, index) => {
      if (!item.disabled) out.push(index);
    });
    return out;
  };

  const focusEdge = (edge: "first" | "last") => {
    const enabled = enabledIndexes();
    if (enabled.length === 0) return;
    const target = edge === "first" ? enabled[0] : enabled[enabled.length - 1];
    itemRefs.current[target]?.focus();
  };

  const moveFocus = (direction: 1 | -1) => {
    const enabled = enabledIndexes();
    if (enabled.length === 0) return;
    const active = enabled.findIndex(
      (index) => itemRefs.current[index] === document.activeElement
    );
    const next =
      active < 0
        ? direction > 0
          ? 0
          : enabled.length - 1
        : (active + direction + enabled.length) % enabled.length;
    itemRefs.current[enabled[next]]?.focus();
  };

  const choose = (item: RowMenuItem) => {
    if (item.disabled) return;
    const trigger = triggerRef.current;
    setOpen(false);
    setPosition(null);
    item.onSelect();
    const active = document.activeElement;
    const focusLeftMenu =
      active !== null &&
      active !== document.body &&
      !(rootRef.current?.contains(active) ?? false) &&
      !(menuRef.current?.contains(active) ?? false);
    // Keep focus on the trigger for in-place actions; when the action moved
    // focus somewhere else (the next line, a new detail input), leave it there.
    if (trigger !== null && trigger.isConnected && !focusLeftMenu) {
      trigger.focus();
    }
  };

  const onTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setOpen(true);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
    }
  };

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveFocus(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      moveFocus(-1);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      focusEdge("first");
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      focusEdge("last");
    }
  };

  const firstDanger = items.findIndex((item) => item.tone === "danger");
  const menu =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={`Actions for ${label}`}
            data-row-menu=""
            data-placement={position?.placement ?? "bottom"}
            onKeyDown={onMenuKeyDown}
            style={{
              top: position?.top ?? 0,
              left: position?.left ?? 0,
              visibility: position === null ? "hidden" : undefined,
            }}
            className="fixed z-50 w-52 rounded-lg border border-rule bg-white py-1 shadow-pop"
          >
            {items.map((item, index) => (
              <Fragment key={item.id}>
                {index === firstDanger && index > 0 ? (
                  <div role="separator" className="my-1 h-px bg-rule" />
                ) : null}
                <button
                  ref={(node) => {
                    itemRefs.current[index] = node;
                  }}
                  type="button"
                  role="menuitem"
                  aria-label={item.ariaLabel}
                  aria-expanded={item.expanded}
                  aria-controls={item.controls}
                  title={item.title}
                  disabled={item.disabled}
                  onClick={() => choose(item)}
                  className={`flex w-full items-center gap-2 px-3 py-2 text-left text-small outline-hidden transition-colors duration-100 focus-visible:outline-hidden ${
                    item.disabled
                      ? "text-ink-300"
                      : item.tone === "danger"
                        ? "text-danger-700 hover:bg-danger-50 focus-visible:bg-danger-50"
                        : "text-ink-700 hover:bg-paper-subtle focus-visible:bg-accent-50 focus-visible:text-accent-800"
                  }`}
                >
                  {item.label}
                </button>
              </Fragment>
            ))}
          </div>,
          document.body
        )
      : null;

  return (
    <div
      ref={rootRef}
      data-tutorial={tutorialAnchor}
      className="relative flex justify-end"
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label={`More actions for ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? closeMenu(false) : setOpen(true))}
        onKeyDown={onTriggerKeyDown}
        className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors duration-150 hover:bg-paper-muted hover:text-ink-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 ${
          open ? "bg-paper-muted text-ink-700" : "text-ink-400"
        }`}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <circle cx="3" cy="8" r="1.4" />
          <circle cx="8" cy="8" r="1.4" />
          <circle cx="13" cy="8" r="1.4" />
        </svg>
      </button>
      {menu}
    </div>
  );
}
