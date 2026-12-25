import { useCallback, useEffect, useRef, useState } from "react";
import { deleteKeyLabel } from "../selectionKeys";
import { Button } from "./ui";

/**
 * #740: the selection bar the quotation editor shows (count, Delete, Clear
 * Esc). It carries the purchase order bar's look, without Aggregate.
 * #747: `summary` names what is selected ("1 line · 2 sub-items").
 */
const barControlClass =
  "inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1 text-small font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-45";

export function LineSelectionBar({
  count,
  summary,
  onDelete,
  onClear,
  onMoveUp,
  onMoveDown,
  canMoveUp = false,
  canMoveDown = false,
}: {
  count: number;
  summary?: string;
  onDelete: () => void;
  onClear: () => void;
  /** #746: move a contiguous same-parent block one place. */
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
}) {
  if (count === 0) return null;
  return (
    <div
      data-line-selection-bar=""
      role="toolbar"
      aria-label="Selection actions"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onClear();
      }}
      className="sticky top-[calc(var(--shell-header-h,64px)+0.5rem)] z-20 mb-2 flex flex-wrap items-center gap-2 rounded-xl bg-accent-700 px-3 py-2 text-white shadow-pop motion-safe:animate-status-in"
    >
      <span className="tnum text-small font-semibold tabular-nums">{`${
        summary === undefined || summary === "" ? count : summary
      } selected`}</span>
      <span aria-hidden="true" className="h-4 w-px bg-white/15" />
      {onMoveUp === undefined || onMoveDown === undefined ? null : (
        <BarMoveButtons
          onMoveUp={onMoveUp}
          onMoveDown={onMoveDown}
          canMoveUp={canMoveUp}
          canMoveDown={canMoveDown}
        />
      )}
      <button
        type="button"
        onClick={onDelete}
        className={`${barControlClass} text-danger-100 hover:bg-white/10`}
      >
        Delete
        <kbd
          aria-hidden="true"
          className="ml-1 rounded border border-white/30 px-1 text-micro text-danger-100/85"
        >
          {deleteKeyLabel()}
        </kbd>
      </button>
      <button
        type="button"
        aria-label="Clear selection"
        onClick={onClear}
        className={`${barControlClass} text-white/90 hover:bg-white/10`}
      >
        Clear
        <kbd
          aria-hidden="true"
          className="ml-1 rounded border border-white/30 px-1 text-micro text-white/80"
        >
          Esc
        </kbd>
      </button>
    </div>
  );
}

const NOT_CONTIGUOUS =
  "Select rows next to each other, at one level, to move them together";

/**
 * #746: Move up / Move down for the selection, shared by the quotation bar
 * and the purchase order's. Icon buttons with names; a disabled one says why.
 */
export function BarMoveButtons({
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
}: {
  onMoveUp: () => void;
  onMoveDown: () => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
}) {
  const arrow = (d: string) => (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
  return (
    <span role="group" aria-label="Move" className="inline-flex items-center">
      <button
        type="button"
        aria-label="Move selection up"
        title={canMoveUp ? "Move up" : NOT_CONTIGUOUS}
        disabled={!canMoveUp}
        onClick={onMoveUp}
        className={`${barControlClass} size-7 px-0 text-white/90 hover:bg-white/10`}
      >
        {arrow("M8 12.5v-9M4.5 7 8 3.5 11.5 7")}
      </button>
      <button
        type="button"
        aria-label="Move selection down"
        title={canMoveDown ? "Move down" : NOT_CONTIGUOUS}
        disabled={!canMoveDown}
        onClick={onMoveDown}
        className={`${barControlClass} size-7 px-0 text-white/90 hover:bg-white/10`}
      >
        {arrow("M8 3.5v9M4.5 9 8 12.5 11.5 9")}
      </button>
    </span>
  );
}

export interface DeleteNotice {
  /** "3 lines deleted". */
  message: string;
  /** Optional second sentence, e.g. which line was kept and why. */
  detail?: string;
  restore: () => void;
}

const NOTICE_MS = 10_000;
const UNSET = Symbol("unset");

/**
 * One "N lines deleted · Undo" notice for both editors. The owner passes what
 * its lines are (`watched`); any later change to them is the next edit and
 * dismisses the notice, so Undo can only ever restore the exact state it
 * snapshotted. It also lapses after ten seconds.
 */
export function useDeleteNotice(watched: unknown) {
  const [notice, setNotice] = useState<DeleteNotice | null>(null);
  const baseline = useRef<unknown>(UNSET);
  const current = useRef<DeleteNotice | null>(null);

  const show = useCallback((next: DeleteNotice) => {
    baseline.current = UNSET;
    current.current = next;
    setNotice(next);
  }, []);
  const dismiss = useCallback(() => {
    current.current = null;
    setNotice(null);
  }, []);
  const undo = useCallback(() => {
    const active = current.current;
    current.current = null;
    setNotice(null);
    active?.restore();
  }, []);

  useEffect(() => {
    if (notice === null) return;
    if (baseline.current === UNSET) {
      // The first render after the delete: that is the state to guard.
      baseline.current = watched;
      return;
    }
    if (baseline.current !== watched) dismiss();
  }, [notice, watched, dismiss]);

  useEffect(() => {
    if (notice === null) return;
    const timer = setTimeout(dismiss, NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice, dismiss]);

  return { notice, show, dismiss, undo };
}

export function LineDeleteNotice({
  notice,
  onUndo,
  onDismiss,
}: {
  notice: DeleteNotice | null;
  onUndo: () => void;
  onDismiss: () => void;
}) {
  if (notice === null) return null;
  return (
    <div
      role="status"
      data-line-delete-notice=""
      className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-accent-200 bg-accent-50 px-3 py-2 text-small text-ink-800"
    >
      <span>
        {notice.message}
        {notice.detail === undefined ? "" : ` · ${notice.detail}`}
      </span>
      <Button size="xs" variant="secondary" aria-label="Undo delete" onClick={onUndo}>
        Undo
      </Button>
      <Button size="xs" variant="ghost" aria-label="Dismiss delete notice" onClick={onDismiss}>
        Dismiss
      </Button>
    </div>
  );
}
