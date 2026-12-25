import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// #747: the one row-level menu both editors use. #746: the list now opens from
// the row's grip, from the action ring's More… slot and (with "Show row
// actions as a list") from a hold or a right-click; the aggregate header still
// opens it from its ⋯. It renders in a portal on document.body, anchored to
// whatever opened it, and flips upward when the viewport has no room below.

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

/** The menu's width (w-52, or w-64 with shortcuts) and gaps, in px. */
const ROW_MENU_WIDTH = 208;
const ROW_MENU_WIDE = 256;
const ROW_MENU_GAP = 4;
const ROW_MENU_EDGE = 8;

export interface RowMenuAnchor {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/**
 * Where the open menu sits: under its anchor, right edges aligned (or left
 * edges with `align: "start"`), or above it when the viewport has no room
 * below. Pure, so the flip is testable.
 */
export function rowMenuPlacement(
  trigger: { top: number; bottom: number; right: number; left?: number },
  menuHeight: number,
  viewport: { width: number; height: number },
  options: { align?: "start" | "end"; width?: number } = {}
): { top: number; left: number; placement: "top" | "bottom" } {
  const width = options.width ?? ROW_MENU_WIDTH;
  const wanted =
    options.align === "start" ? (trigger.left ?? trigger.right) : trigger.right - width;
  const left = Math.max(ROW_MENU_EDGE, Math.min(wanted, viewport.width - width - ROW_MENU_EDGE));
  const below = trigger.bottom + ROW_MENU_GAP;
  const fitsBelow = below + menuHeight <= viewport.height - ROW_MENU_EDGE;
  const above = trigger.top - ROW_MENU_GAP - menuHeight;
  if (!fitsBelow && above >= ROW_MENU_EDGE) {
    return { top: above, left, placement: "top" };
  }
  return { top: below, left, placement: "bottom" };
}

/**
 * The open list. Keyboard: the arrows move, Home/End jump, Esc or Tab close
 * and hand focus back (`onClose(true)`); an outside press, a scroll or a
 * resize close it too. A divider sets the danger action (Delete) apart.
 */
export function RowMenuPopup({
  id,
  label,
  items,
  anchor,
  align = "end",
  inside,
  onClose,
}: {
  id?: string;
  label: string;
  items: RowMenuItem[];
  /** Re-read on every placement, so it follows a moving trigger. */
  anchor: () => RowMenuAnchor | null;
  align?: "start" | "end";
  /** Presses on these nodes (the trigger) are not outside presses. */
  inside?: () => Array<Node | null>;
  /** `refocus`: hand focus back to whatever opened the menu. */
  onClose: (refocus: boolean) => void;
}) {
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    placement: "top" | "bottom";
  } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const wide = items.some((item) => item.shortcut !== undefined);
  const width = wide ? ROW_MENU_WIDE : ROW_MENU_WIDTH;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const place = useCallback(() => {
    const rect = anchor();
    const menu = menuRef.current;
    if (rect === null || menu === null) return;
    setPosition(
      rowMenuPlacement(
        rect,
        menu.offsetHeight,
        { width: window.innerWidth, height: window.innerHeight },
        { align, width }
      )
    );
    // The anchor getter is rebuilt by the owner each render; placing once on
    // open is the contract, so it is read through the closure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [align, width]);

  useLayoutEffect(() => {
    place();
  }, [place]);

  // Focus the first item only once the menu is placed: until then it is
  // visibility:hidden, and a browser refuses focus inside a hidden subtree.
  const placed = position !== null;
  useEffect(() => {
    if (!placed) return;
    const first = items.findIndex((item) => !item.disabled);
    if (first >= 0) itemRefs.current[first]?.focus({ preventScroll: true });
    // Focus moves once, when the menu becomes visible.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed]);

  useEffect(() => {
    const isInside = (target: EventTarget | null) =>
      target instanceof Node &&
      ((menuRef.current?.contains(target) ?? false) ||
        (inside?.() ?? []).some((node) => node?.contains(target) ?? false));
    const onPointerDown = (event: MouseEvent) => {
      if (!isInside(event.target)) closeRef.current(false);
    };
    // Anything that moves the anchor would leave the menu floating in the
    // wrong place, so it closes; focus goes back when it was inside the menu.
    const onMove = (event: Event) => {
      if (event.type === "scroll" && isInside(event.target)) return;
      closeRef.current(menuRef.current?.contains(document.activeElement) ?? false);
    };
    // Esc closes the menu wherever focus is.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeRef.current(true);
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
    // The listeners live as long as the popup; `inside` is read live.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    closeRef.current(false);
    item.onSelect();
  };

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // The list is a portal: its keys must not reach the row's own shortcuts.
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      closeRef.current(true);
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

  if (typeof document === "undefined") return null;
  const firstDanger = items.findIndex((item) => item.tone === "danger");
  return createPortal(
    <div
      ref={menuRef}
      id={id}
      role="menu"
      aria-label={`Actions for ${label}`}
      data-row-menu=""
      data-placement={position?.placement ?? "bottom"}
      onKeyDown={onMenuKeyDown}
      style={{
        top: position?.top ?? 0,
        left: position?.left ?? 0,
        width,
        visibility: position === null ? "hidden" : undefined,
      }}
      className="fixed z-50 rounded-lg border border-rule bg-white py-1 shadow-pop"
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
            aria-keyshortcuts={item.shortcut}
            title={item.title}
            disabled={item.disabled}
            data-row-menu-item={item.id}
            onClick={() => choose(item)}
            className={`flex w-full items-center gap-3 px-3 py-2 text-left text-small outline-hidden transition-colors duration-100 focus-visible:outline-hidden ${
              item.disabled
                ? "text-ink-300"
                : item.tone === "danger"
                  ? "text-danger-700 hover:bg-danger-50 focus-visible:bg-danger-50"
                  : "text-ink-700 hover:bg-paper-subtle focus-visible:bg-accent-50 focus-visible:text-accent-800"
            }`}
          >
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {/* The shortcut is drawn from an attribute so the item's text
                (and its name) stays the action alone; aria-keyshortcuts
                carries the keys. */}
            {item.shortcut === undefined ? null : (
              <span
                aria-hidden="true"
                data-shortcut={item.shortcut}
                className={`shrink-0 whitespace-nowrap text-caption tabular-nums before:content-[attr(data-shortcut)] ${
                  item.disabled ? "text-ink-200" : "text-ink-400"
                }`}
              />
            )}
          </button>
        </Fragment>
      ))}
    </div>,
    document.body
  );
}

/**
 * The ⋯ trigger, kept for the PO aggregate header (lines and sub-items open
 * the same list from their grip). Enter/Space or the arrows open it; focus
 * returns to the trigger on Esc and after an in-place action.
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
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  const onTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (
      event.key === "Enter" ||
      event.key === " " ||
      event.key === "ArrowDown" ||
      event.key === "ArrowUp"
    ) {
      event.preventDefault();
      setOpen(true);
    }
  };

  return (
    <div ref={rootRef} data-tutorial={tutorialAnchor} className="relative flex justify-end">
      <button
        ref={triggerRef}
        type="button"
        aria-label={`More actions for ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close(false) : setOpen(true))}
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
      {open ? (
        <RowMenuPopup
          id={menuId}
          label={label}
          items={items.map((item) => ({
            ...item,
            onSelect: () => {
              item.onSelect();
              // Keep focus on the trigger for in-place actions; when the
              // action moved focus elsewhere, leave it there.
              const active = document.activeElement;
              const trigger = triggerRef.current;
              if (
                trigger !== null &&
                trigger.isConnected &&
                (active === null ||
                  active === document.body ||
                  active.closest("[data-row-menu]") !== null)
              ) {
                trigger.focus();
              }
            },
          }))}
          anchor={() => triggerRef.current?.getBoundingClientRect() ?? null}
          inside={() => [rootRef.current]}
          onClose={close}
        />
      ) : null}
    </div>
  );
}
