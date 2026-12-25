import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  FLICK_MAX_MS,
  FLICK_MIN_DISTANCE,
  HOLD_DURATIONS,
  HOLD_PROGRESS_DELAY,
  HOLD_SLOP,
  DRAG_THRESHOLD,
  dragTarget,
  RING_DEAD_ZONE,
  loadRowActionSettings,
  ringLayout,
  rowMenuItems,
  slotAt,
  type RingLayout,
  type RingSlotId,
  type RowAction,
  type RowActionSet,
} from "../rowActions";
import { formatBinding, isTypingTarget, loadBindings, matchShortcut } from "../shortcuts";
import type { RowSelectionState } from "../selectionTree";
import { RowMenuPopup, type RowMenuAnchor } from "./RowMenu";
import { HoldProgress, RowRing, SlotIcon, TopLayer, ringLabelTexts, type HoldPhase } from "./RowRing";

// #746: row actions (Directions E + F). Every line and sub-item row offers
// one action set (rowActions.ts) through four doors:
// - the grip in the left gutter: a click opens the list, a hold opens the ring;
// - a hold anywhere on the row (fields included), right-click on the row body,
//   Mod+. / Shift+F10 / the Menu key: the action ring (or the list, by setting);
// - shortcuts (Alt+↑/↓, add sub-item, add description line, delete);
// - quick add in the old ⋯ column.
// One provider per editor owns the ring, the hold progress and the list, so
// rows stay memoized and only one gesture is ever live.

/** What a multi-row selection offers (the selection bar's batch actions). */
export interface SelectionRowActions {
  count: number;
  /** "2 lines", "1 line · 2 sub-items". */
  summary: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  moveUp: () => void;
  moveDown: () => void;
  remove: () => void;
}

interface RowHandle {
  rowKey: string;
  el: () => HTMLElement | null;
  set: () => RowActionSet;
}

interface Host {
  pointerDown: (event: React.PointerEvent<HTMLElement>, row: RowHandle, fromGrip?: boolean) => void;
  contextMenu: (event: React.MouseEvent<HTMLElement>, row: RowHandle) => void;
  keyDown: (event: React.KeyboardEvent<HTMLElement>, row: RowHandle) => void;
  /** A hold on the grip opened the ring: its click must not open the list. */
  consumeClick: () => boolean;
}

const RowActionsContext = createContext<Host | null>(null);

/** Presses on these keep their own behaviour: no hold starts there. */
const HOLD_SKIP =
  'button, a, select, label, [role="switch"], [role="menu"], [role="menuitem"], input[type="checkbox"], input[type="radio"], [data-row-grip]';

function fieldOf(target: EventTarget | null): HTMLInputElement | HTMLTextAreaElement | null {
  if (target instanceof HTMLTextAreaElement) return target;
  if (target instanceof HTMLInputElement && !["checkbox", "radio", "button"].includes(target.type)) {
    return target;
  }
  return null;
}

function hasTextSelection(field: HTMLInputElement | HTMLTextAreaElement | null): boolean {
  if (field === null) return false;
  try {
    return (field.selectionStart ?? 0) !== (field.selectionEnd ?? 0);
  } catch {
    return false;
  }
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function cssQuote(value: string): string {
  return value.replace(/["\\]/g, "\\$&");
}

interface RingState {
  layout: RingLayout;
  set: RowActionSet;
  hubLabel: string;
  rect: { left: number; top: number; right: number; bottom: number };
  rowEl: HTMLElement;
  returnFocus: HTMLElement | null;
  returnLabel: string | null;
  /** The opening press is still down: releasing over a slot runs it. */
  pressing: boolean;
  visible: boolean;
  keyboard: boolean;
}

interface ListState {
  set: RowActionSet;
  anchor: RowMenuAnchor;
  align: "start" | "end";
  returnFocus: HTMLElement | null;
}

interface ProgressState {
  x: number;
  y: number;
  duration: number;
  phase: HoldPhase;
  key: number;
}

/**
 * The editor-level host. `rowSelection` and `selection` let a ring opened on
 * a selected row act on the whole selection (hub shows the count).
 */
export function RowActionsProvider({
  children,
  rowSelection,
  selection,
}: {
  children: ReactNode;
  rowSelection?: ReadonlyMap<string, RowSelectionState>;
  selection?: SelectionRowActions;
}) {
  const [ring, setRing] = useState<RingState | null>(null);
  const [aim, setAim] = useState<RingSlotId | null>(null);
  const [list, setList] = useState<ListState | null>(null);
  const [progress, setProgress] = useState<ProgressState | null>(null);
  const [drop, setDrop] = useState<{ y: number; left: number; width: number } | null>(null);
  const ringRef = useRef<RingState | null>(null);
  ringRef.current = ring;
  const aimRef = useRef<RingSlotId | null>(null);
  aimRef.current = aim;
  const selectionRef = useRef({ rowSelection, selection });
  selectionRef.current = { rowSelection, selection };
  const swallowGripClick = useRef(false);
  const suppressContextMenu = useRef(false);
  const cleanup = useRef<(() => void) | null>(null);
  const progressKey = useRef(0);

  useEffect(() => () => cleanup.current?.(), []);

  /** The set a gesture on this row acts on: the selection, when it is in it. */
  const effective = useCallback((row: RowHandle): { set: RowActionSet; hub: string } => {
    const own = row.set();
    const { rowSelection: states, selection: sel } = selectionRef.current;
    if (sel !== undefined && sel.count > 1 && states?.get(row.rowKey) === "checked") {
      const disabledAdd = (action: RowAction | undefined): RowAction | undefined =>
        action === undefined
          ? undefined
          : { ...action, disabled: true, title: "Select one row to add to it" };
      return {
        hub: sel.summary,
        set: {
          label: sel.summary,
          moveUp: {
            label: "Move up",
            ariaLabel: `Move ${sel.summary} up`,
            disabled: !sel.canMoveUp,
            run: sel.moveUp,
          },
          moveDown: {
            label: "Move down",
            ariaLabel: `Move ${sel.summary} down`,
            disabled: !sel.canMoveDown,
            run: sel.moveDown,
          },
          addChild: disabledAdd(own.addChild),
          addDescription: disabledAdd(own.addDescription),
          remove: { label: "Delete", ariaLabel: `Delete ${sel.summary}`, run: sel.remove },
        },
      };
    }
    return { set: own, hub: capitalise(own.label) };
  }, []);

  const refocus = useCallback((element: HTMLElement | null, label: string | null) => {
    if (element !== null && element.isConnected) {
      element.focus({ preventScroll: true });
      return;
    }
    if (label === null || typeof document === "undefined") return;
    document
      .querySelector<HTMLElement>(`[aria-label="${cssQuote(label)}"]`)
      ?.focus({ preventScroll: true });
  }, []);

  /** Runs an action; focus goes back to where it was unless the action moved it. */
  const runAction = useCallback(
    (action: RowAction | undefined, returnFocus: HTMLElement | null, label: string | null) => {
      if (action === undefined || action.disabled) return;
      action.run();
      const active = typeof document === "undefined" ? null : document.activeElement;
      const moved =
        active !== null && active !== document.body && active !== returnFocus;
      if (moved) return;
      // A move re-orders the rows; the field can lose focus as React moves it.
      setTimeout(() => {
        if (document.activeElement === returnFocus) return;
        const now = document.activeElement;
        if (now !== null && now !== document.body && now.closest("[data-row-actions]") !== null) {
          return;
        }
        refocus(returnFocus, label);
      }, 0);
    },
    [refocus]
  );

  const closeRing = useCallback(
    (restore: boolean) => {
      const current = ringRef.current;
      setRing(null);
      setAim(null);
      if (restore && current !== null) refocus(current.returnFocus, current.returnLabel);
    },
    [refocus]
  );

  const openList = useCallback(
    (set: RowActionSet, anchor: RowMenuAnchor, align: "start" | "end", returnFocus: HTMLElement | null) => {
      setList({ set, anchor, align, returnFocus });
    },
    []
  );

  const openAt = useCallback(
    (
      row: RowHandle,
      point: { x: number; y: number },
      options: { pressing: boolean; keyboard: boolean; visible: boolean; touch?: boolean }
    ) => {
      const rowEl = row.el();
      if (rowEl === null) return;
      const { set, hub } = effective(row);
      const returnFocus =
        document.activeElement instanceof HTMLElement && document.activeElement !== document.body
          ? document.activeElement
          : null;
      if (loadRowActionSettings().list) {
        openList(
          set,
          { left: point.x, right: point.x, top: point.y, bottom: point.y },
          "start",
          returnFocus
        );
        return;
      }
      const rect = rowEl.getBoundingClientRect();
      setAim(null);
      setRing({
        layout: ringLayout(point, { width: window.innerWidth, height: window.innerHeight }, {
          touch: options.touch,
          labels: ringLabelTexts(set),
        }),
        set,
        hubLabel: hub,
        rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
        rowEl,
        returnFocus,
        returnLabel: returnFocus?.getAttribute("aria-label") ?? null,
        pressing: options.pressing,
        visible: options.visible,
        keyboard: options.keyboard,
      });
    },
    [effective, openList]
  );

  const runSlot = useCallback(
    (slot: RingSlotId, slotRect: DOMRect | null) => {
      const current = ringRef.current;
      if (current === null) return;
      if (slot === "more") {
        const hub = current.layout.hub;
        const anchor: RowMenuAnchor =
          slotRect === null
            ? { left: hub.x, right: hub.x, top: hub.y, bottom: hub.y }
            : {
                left: slotRect.left,
                right: slotRect.right,
                top: slotRect.top,
                bottom: slotRect.bottom,
              };
        setRing(null);
        setAim(null);
        openList(current.set, anchor, current.layout.side === 1 ? "start" : "end", current.returnFocus);
        return;
      }
      const action = current.set[slot];
      if (action === undefined || action.disabled) return;
      setRing(null);
      setAim(null);
      runAction(action, current.returnFocus, current.returnLabel);
    },
    [openList, runAction]
  );

  // A swallowed click: after a hold opened the ring, the release must not
  // also select the row or move the caret.
  const swallowNextClick = useCallback(() => {
    const swallow = (event: MouseEvent) => {
      event.stopPropagation();
      event.preventDefault();
      window.removeEventListener("click", swallow, true);
    };
    window.addEventListener("click", swallow, true);
    setTimeout(() => window.removeEventListener("click", swallow, true), 0);
  }, []);

  const fadeProgress = useCallback((phase: HoldPhase) => {
    setProgress((current) => (current === null ? null : { ...current, phase }));
    const key = progressKey.current;
    setTimeout(
      () => setProgress((current) => (current !== null && current.key === key ? null : current)),
      phase === "done" ? 120 : 100
    );
  }, []);

  /**
   * #746: a grip press that moved past the threshold drags its row among the
   * rows at its level (same `data-row-sibling`). The drop runs the row's own
   * one-place moves, so a drag obeys exactly the rules Move up/down do. Esc
   * cancels; the click that follows the release is spent.
   */
  const startDrag = useCallback(
    (row: RowHandle, pointerId: number): ((y: number) => void) | null => {
      // An aggregate header drags its whole block (the wrapper joins the
      // top-level lines); every other row drags itself.
      const own = row.el();
      const el = row.rowKey.startsWith("aggregate:")
        ? (own?.closest<HTMLElement>("[data-row-block]") ?? null)
        : own;
      const group = el?.dataset.rowSibling;
      if (el === null || el === undefined || group === undefined) return null;
      const siblings = Array.from(
        document.querySelectorAll<HTMLElement>(`[data-row-sibling="${group}"]`)
      );
      const from = siblings.indexOf(el);
      if (from === -1 || siblings.length < 2) return null;
      // A row's block is its highest ancestor holding no other sibling: a
      // split line's row is only its top part, its sub-items sit beside it.
      const selector = `[data-row-sibling="${group}"]`;
      const blockOf = (node: HTMLElement) => {
        let block = node;
        while (
          block.parentElement !== null &&
          block.parentElement !== document.body &&
          block.parentElement.querySelectorAll(selector).length === 1
        ) {
          block = block.parentElement;
        }
        return block;
      };
      const blocks = siblings.map(blockOf);
      const rects = blocks.map((node) => node.getBoundingClientRect());
      const box = rects[from];
      const source = blocks[from];
      let steps = 0;
      document.body.setAttribute("data-dragging", "");
      source.setAttribute("data-drag-source", "");
      const update = (y: number) => {
        const target = dragTarget(rects, from, y);
        steps = target.steps;
        setDrop(target.steps === 0 ? null : { y: target.lineY, left: box.left, width: box.width });
      };
      const finish = (commit: boolean) => {
        window.removeEventListener("pointermove", onMove, true);
        window.removeEventListener("pointerup", onUp, true);
        window.removeEventListener("pointercancel", onCancel, true);
        window.removeEventListener("keydown", onKey, true);
        document.body.removeAttribute("data-dragging");
        source.removeAttribute("data-drag-source");
        setDrop(null);
        swallowGripClick.current = true;
        if (!commit || steps === 0) return;
        const set = row.set();
        const action = steps < 0 ? set.moveUp : set.moveDown;
        if (action === undefined) return;
        for (let index = 0; index < Math.abs(steps); index += 1) action.run();
      };
      const onMove = (move: PointerEvent) => {
        if (move.pointerId !== pointerId) return;
        move.preventDefault();
        update(move.clientY);
      };
      const onUp = (up: PointerEvent) => {
        if (up.pointerId !== pointerId) return;
        update(up.clientY);
        finish(true);
      };
      const onCancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId === pointerId) finish(false);
      };
      const onKey = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key !== "Escape") return;
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        finish(false);
      };
      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", onUp, true);
      window.addEventListener("pointercancel", onCancel, true);
      window.addEventListener("keydown", onKey, true);
      return update;
    },
    []
  );

  const pointerDown = useCallback(
    (event: React.PointerEvent<HTMLElement>, row: RowHandle, fromGrip = false) => {
      const target = event.target as HTMLElement | null;
      if (ringRef.current !== null) return;
      const startX = event.clientX;
      const startY = event.clientY;
      const startedAt = Date.now();

      // Right button: a flick (≥36px, released within 400ms) runs the slot it
      // points at without the ring ever drawing.
      if (event.button === 2 && event.pointerType === "mouse") {
        const layout = ringLayout(
          { x: startX, y: startY },
          { width: window.innerWidth, height: window.innerHeight },
          { labels: ringLabelTexts(effective(row).set) }
        );
        const onUp = (up: PointerEvent) => {
          if (up.button !== 2) return;
          window.removeEventListener("pointerup", onUp, true);
          const dx = up.clientX - startX;
          const dy = up.clientY - startY;
          const open = ringRef.current;
          if (open !== null && open.pressing) {
            // The ring opened on press (macOS, Linux): release = marking.
            const slot = slotAt(open.layout, up.clientX - open.layout.hub.x, up.clientY - open.layout.hub.y);
            if (slot !== null && Math.hypot(dx, dy) >= RING_DEAD_ZONE) {
              runSlot(slot, null);
            } else {
              setRing({ ...open, pressing: false, visible: true });
            }
            return;
          }
          if (Date.now() - startedAt <= FLICK_MAX_MS && Math.hypot(dx, dy) >= FLICK_MIN_DISTANCE) {
            const slot = slotAt(layout, dx, dy);
            if (slot === null || slot === "more") return;
            // Windows fires contextmenu after the release: that one is spent.
            suppressContextMenu.current = true;
            setTimeout(() => {
              suppressContextMenu.current = false;
            }, 250);
            const { set } = effective(row);
            runAction(
              set[slot],
              document.activeElement instanceof HTMLElement ? document.activeElement : null,
              null
            );
          }
        };
        window.addEventListener("pointerup", onUp, true);
        return;
      }

      if (event.button !== 0 || !event.isPrimary) return;
      if (event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return;
      const field = fieldOf(target);
      if (!fromGrip) {
        if (target?.closest(HOLD_SKIP)) return;
        if (hasTextSelection(field)) return;
      }

      cleanup.current?.();
      const touch = event.pointerType === "touch";
      const threshold = HOLD_DURATIONS[loadRowActionSettings().hold];
      let last = { x: startX, y: startY };
      let opened = false;
      let saved: { start: number | null; end: number | null } | null = null;

      const restoreSelection = () => {
        if (field !== null && saved !== null) {
          try {
            field.setSelectionRange(saved.start, saved.end);
          } catch {
            // Some input types refuse a selection range.
          }
        } else if (typeof window.getSelection === "function") {
          window.getSelection()?.removeAllRanges();
        }
      };

      const progressTimer = setTimeout(() => {
        progressKey.current += 1;
        setProgress({
          x: startX,
          y: startY,
          duration: threshold - HOLD_PROGRESS_DELAY,
          phase: "fill",
          key: progressKey.current,
        });
      }, HOLD_PROGRESS_DELAY);
      const openTimer = setTimeout(() => {
        opened = true;
        if (field !== null) {
          saved = { start: field.selectionStart, end: field.selectionEnd };
        }
        fadeProgress("done");
        if (fromGrip) swallowGripClick.current = true;
        openAt(row, last, { pressing: true, keyboard: false, visible: true, touch });
      }, threshold);

      const stop = () => {
        clearTimeout(progressTimer);
        clearTimeout(openTimer);
        window.removeEventListener("pointermove", onMove, true);
        window.removeEventListener("pointerup", onUp, true);
        window.removeEventListener("pointercancel", onCancel, true);
        cleanup.current = null;
      };
      const cancel = () => {
        stop();
        if (!opened) fadeProgress("cancel");
      };
      const onMove = (move: PointerEvent) => {
        if (move.pointerId !== event.pointerId) return;
        last = { x: move.clientX, y: move.clientY };
        if (!opened) {
          const moved = Math.hypot(move.clientX - startX, move.clientY - startY);
          if (fromGrip && moved > DRAG_THRESHOLD) {
            // A grip press that moves is a drag, never a hold.
            cancel();
            const update = startDrag(row, event.pointerId);
            if (update !== null) {
              move.preventDefault();
              update(move.clientY);
            }
            return;
          }
          if (moved > HOLD_SLOP) cancel();
          return;
        }
        const open = ringRef.current;
        if (open === null || !open.pressing) return;
        move.preventDefault();
        restoreSelection();
        setAim(slotAt(open.layout, move.clientX - open.layout.hub.x, move.clientY - open.layout.hub.y));
      };
      const onUp = (up: PointerEvent) => {
        if (up.pointerId !== event.pointerId) return;
        stop();
        if (!opened) {
          fadeProgress("cancel");
          return;
        }
        restoreSelection();
        swallowNextClick();
        const open = ringRef.current;
        if (open === null) return;
        const slot = slotAt(open.layout, up.clientX - open.layout.hub.x, up.clientY - open.layout.hub.y);
        if (slot !== null) {
          runSlot(slot, null);
          return;
        }
        // Released on the hub, or without moving: the ring stays for a click.
        setRing({ ...open, pressing: false });
      };
      const onCancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId !== event.pointerId) return;
        cancel();
      };
      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", onUp, true);
      window.addEventListener("pointercancel", onCancel, true);
      cleanup.current = stop;
    },
    [effective, fadeProgress, openAt, runAction, runSlot, startDrag, swallowNextClick]
  );

  const contextMenu = useCallback(
    (event: React.MouseEvent<HTMLElement>, row: RowHandle) => {
      // Fields keep the browser's own menu (copy, paste, spelling).
      if (isTypingTarget(event.target)) {
        if (ringRef.current !== null) event.preventDefault();
        return;
      }
      event.preventDefault();
      if (suppressContextMenu.current) {
        suppressContextMenu.current = false;
        return;
      }
      if (ringRef.current !== null) return;
      // On macOS and Linux the menu event arrives on press: hold the drawing
      // for 180ms so a flick runs without the ring ever showing.
      const pressing = (event.buttons & 2) === 2;
      openAt(row, { x: event.clientX, y: event.clientY }, {
        pressing,
        keyboard: false,
        visible: !pressing,
      });
      if (pressing) {
        setTimeout(() => {
          const open = ringRef.current;
          if (open !== null && !open.visible) setRing({ ...open, visible: true });
        }, 180);
      }
    },
    [openAt]
  );

  const keyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>, row: RowHandle) => {
      const native = event.nativeEvent;
      let action = matchShortcut(native, loadBindings(), "row");
      if (
        action === null &&
        ((native.key === "F10" && native.shiftKey && !native.altKey && !native.ctrlKey && !native.metaKey) ||
          native.key === "ContextMenu")
      ) {
        action = "rowActions";
      }
      if (action === null) return;
      event.preventDefault();
      event.stopPropagation();
      const rowEl = row.el();
      const focused =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const label = focused?.getAttribute("aria-label") ?? null;
      const { set } = effective(row);
      switch (action) {
        case "rowActions": {
          if (rowEl === null) return;
          const rect = rowEl.getBoundingClientRect();
          openAt(row, { x: rect.left + 28, y: rect.top + 18 }, {
            pressing: false,
            keyboard: true,
            visible: true,
          });
          return;
        }
        case "rowMoveUp":
          runAction(set.moveUp, focused, label);
          return;
        case "rowMoveDown":
          runAction(set.moveDown, focused, label);
          return;
        case "rowAddChild":
          runAction(set.addChild, focused, label);
          return;
        case "rowAddDescription":
          runAction(set.addDescription, focused, label);
          return;
        case "rowDelete":
          runAction(set.remove, focused, label);
          return;
        default:
          return;
      }
    },
    [effective, openAt, runAction]
  );

  const host = useMemo<Host>(
    () => ({
      pointerDown,
      contextMenu,
      keyDown,
      consumeClick: () => {
        const was = swallowGripClick.current;
        swallowGripClick.current = false;
        return was;
      },
    }),
    [pointerDown, contextMenu, keyDown]
  );

  return (
    <RowActionsContext.Provider value={host}>
      {children}
      {progress === null ? null : (
        <HoldProgress
          key={progress.key}
          x={progress.x}
          y={progress.y}
          duration={progress.duration}
          phase={progress.phase}
        />
      )}
      {drop === null ? null : (
        <TopLayer dataAttr="data-row-drop-layer" interactive={false}>
          <div
            data-row-drop-line=""
            aria-hidden="true"
            className="pointer-events-none absolute h-0.5 rounded-full bg-accent-600 shadow-[0_0_0_2px_rgba(255,255,255,0.9)] before:absolute before:-left-1 before:-top-[3px] before:size-2 before:rounded-full before:border-2 before:border-accent-600 before:bg-white"
            style={{ top: `${drop.y - 1}px`, left: `${drop.left}px`, width: `${drop.width}px` }}
          />
        </TopLayer>
      )}
      {ring === null ? null : (
        <RowRing
          layout={ring.layout}
          set={ring.set}
          hubLabel={ring.hubLabel}
          target={{ rect: ring.rect }}
          aim={aim}
          visible={ring.visible}
          focusFirst={ring.keyboard}
          onRun={runSlot}
          onAim={(slot) => {
            if (ringRef.current?.pressing) return;
            setAim(slot);
          }}
          onClose={closeRing}
        />
      )}
      {list === null ? null : (
        <RowMenuPopup
          label={list.set.label}
          items={rowMenuItems(list.set)}
          anchor={() => list.anchor}
          align={list.align}
          onClose={(restore) => {
            const current = list;
            setList(null);
            if (restore) refocus(current.returnFocus, current.returnFocus?.getAttribute("aria-label") ?? null);
          }}
        />
      )}
    </RowActionsContext.Provider>
  );
}

/**
 * One row's wiring: spread `rowProps` on the row container, put `grip` in
 * the lead cell and `quickAdd` in the old ⋯ column. Outside a provider (a
 * read-only preview) every door is absent and the row renders as before.
 */
export function useRowActions(
  rowKey: string,
  set: RowActionSet,
  externalRef?: React.MutableRefObject<HTMLDivElement | null>,
  /** #746: the rows a drag of this row moves among ("lines", "subs:3"…). */
  sibling?: string
) {
  const host = useContext(RowActionsContext);
  const rowRef = useRef<HTMLElement | null>(null);
  const setRef = useRef(set);
  setRef.current = set;
  const handle = useMemo<RowHandle>(
    () => ({ rowKey, el: () => rowRef.current, set: () => setRef.current }),
    [rowKey]
  );
  // Rows nest (a PO sub-item sits inside its line's row): a row answers only
  // the gestures that landed on itself, never ones a nested row owns.
  const owns = (event: React.SyntheticEvent<HTMLElement>) =>
    (event.target as HTMLElement | null)?.closest?.("[data-row-actions]") === event.currentTarget;
  const rowProps =
    host === null
      ? {}
      : {
          "data-row-actions": "",
          "data-row-sibling": sibling,
          ref: (node: HTMLDivElement | null) => {
            rowRef.current = node;
            if (externalRef !== undefined) externalRef.current = node;
          },
          onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
            if (owns(event)) host.pointerDown(event, handle);
          },
          onContextMenu: (event: React.MouseEvent<HTMLElement>) => {
            if (owns(event)) host.contextMenu(event, handle);
          },
          onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
            if (owns(event)) host.keyDown(event, handle);
          },
        };
  return { host, handle, rowProps, rowRef };
}

function GripIcon() {
  return (
    <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true">
      {[4, 8, 12].map((y) => (
        <g key={y}>
          <circle cx="3" cy={y} r="1.15" />
          <circle cx="7" cy={y} r="1.15" />
        </g>
      ))}
    </svg>
  );
}

/**
 * The grip in the row's left gutter. A click opens the row's list (every
 * action with its shortcut); a hold without movement opens the ring.
 */
export function RowGrip({
  label,
  set,
  handle,
  tutorialAnchor,
}: {
  label: string;
  set: RowActionSet;
  handle: RowHandle;
  /** The Quotation tour points here; the grip then stays visible. */
  tutorialAnchor?: string;
}) {
  const host = useContext(RowActionsContext);
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const ref = useRef<HTMLButtonElement | null>(null);
  if (host === null) return null;
  return (
    <>
      <button
        ref={ref}
        type="button"
        data-row-grip=""
        data-drag-handle=""
        aria-label={`Actions for ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        data-tutorial={tutorialAnchor}
        onPointerDown={(event) => host.pointerDown(event, handle, true)}
        onClick={() => {
          if (host.consumeClick()) return;
          setOpen((was) => !was);
        }}
        onKeyDown={(event) => {
          if (
            event.key === "Enter" ||
            event.key === " " ||
            event.key === "ArrowDown" ||
            event.key === "ArrowUp"
          ) {
            event.preventDefault();
            setOpen(true);
          }
        }}
        className={`flex h-9 w-4 items-center justify-center rounded text-ink-300 transition-[opacity,color,background-color] duration-150 hover:bg-paper-muted hover:text-ink-700 focus-visible:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 ${
          open
            ? "bg-paper-muted text-ink-700 opacity-100"
            : tutorialAnchor !== undefined
              ? "text-ink-500 opacity-100"
              : "opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 @max-3xl:opacity-100 [@media(pointer:coarse)]:opacity-100"
        }`}
      >
        <GripIcon />
      </button>
      {open ? (
        <RowMenuPopup
          id={menuId}
          label={label}
          items={rowMenuItems(set)}
          anchor={() => ref.current?.getBoundingClientRect() ?? null}
          align="start"
          inside={() => [ref.current]}
          onClose={(restore) => {
            setOpen(false);
            if (restore) ref.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Quick add in the old ⋯ column: the row's one add-a-child action (Add
 * sub-item, Add sub-sub-item, or Add description line on a plain line). It
 * shows on row hover or focus, and always on touch.
 */
export function QuickAdd({
  action,
  label,
  kind,
}: {
  action: RowAction | undefined;
  label: string;
  /** Which shortcut the title names: the child add or the description add. */
  kind: "addChild" | "addDescription";
}) {
  const host = useContext(RowActionsContext);
  if (host === null || action === undefined || action.disabled) {
    return <span aria-hidden="true" className="block size-8" />;
  }
  const binding = loadBindings()[kind === "addChild" ? "rowAddChild" : "rowAddDescription"];
  return (
    <button
      type="button"
      data-quick-add=""
      aria-label={action.ariaLabel ?? `${action.label} to ${label}`}
      title={`${action.label} (${formatBinding(binding)})`}
      onClick={action.run}
      className="flex size-8 items-center justify-center rounded-md text-ink-500 opacity-0 transition-[opacity,color,background-color] duration-150 hover:bg-paper-muted hover:text-ink-900 focus-visible:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(pointer:coarse)]:opacity-100"
    >
      <SlotIcon id={kind} />
    </button>
  );
}
