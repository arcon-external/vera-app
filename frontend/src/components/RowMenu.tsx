import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface RowMenuItem {
  id: string;
  label: string;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  tone?: "danger";
  shortcut?: string;
  expanded?: boolean;
  controls?: string;
  onSelect: () => void;
}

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
  anchor: () => RowMenuAnchor | null;
  align?: "start" | "end";
  inside?: () => Array<Node | null>;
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
  }, [align, width]);

  useLayoutEffect(() => {
    place();
  }, [place]);

  const placed = position !== null;
  useEffect(() => {
    if (!placed) return;
    const first = items.findIndex((item) => !item.disabled);
    if (first >= 0) itemRefs.current[first]?.focus({ preventScroll: true });
  }, [placed]);

  useEffect(() => {
    const isInside = (target: EventTarget | null) =>
      target instanceof Node &&
      ((menuRef.current?.contains(target) ?? false) ||
        (inside?.() ?? []).some((node) => node?.contains(target) ?? false));
    const onPointerDown = (event: MouseEvent) => {
      if (!isInside(event.target)) closeRef.current(false);
    };
    const onMove = (event: Event) => {
      if (event.type === "scroll" && isInside(event.target)) return;
      closeRef.current(menuRef.current?.contains(document.activeElement) ?? false);
    };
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

export function RowMenu({
  label,
  items,
  tutorialAnchor,
}: {
  label: string;
  items: RowMenuItem[];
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
