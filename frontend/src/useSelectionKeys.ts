import { useEffect, useRef } from "react";
import { isEditableTarget, matchesDeleteSelection } from "./selectionKeys";

/**
 * #740: Esc clears and Delete removes the selected lines, in both editors.
 * Listens on the document only while something is selected, and stays out of
 * the way of typing fields, open menus and dialogs.
 */
export function useSelectionKeys({
  active,
  onDelete,
  onClear,
}: {
  active: boolean;
  onDelete: () => void;
  onClear: () => void;
}): void {
  const handlers = useRef({ onDelete, onClear });
  handlers.current = { onDelete, onClear };

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target;
      if (isEditableTarget(target)) return;
      if (
        target instanceof HTMLElement &&
        target.closest('[role="dialog"], [role="menu"]') !== null
      ) {
        return;
      }
      if (event.key === "Escape") {
        handlers.current.onClear();
        return;
      }
      if (matchesDeleteSelection(event)) {
        event.preventDefault();
        handlers.current.onDelete();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active]);
}
