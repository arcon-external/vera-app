import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EditorItem } from "./components/ItemEditor";
import { useDeleteNotice } from "./components/LineSelectionBar";
import { planLineDelete } from "./lineDeletion";
import {
  applySelection,
  clearSelection,
  pruneSelection,
  type SelectionGesture,
  type SelectionState,
} from "./lineSelection";
import { useSelectionKeys } from "./useSelectionKeys";

/**
 * #740: the quotation editor's line selection, delete (button or key) and
 * undo. Items stay owned by the caller; this only reads them and replaces the
 * list on delete and undo. Pricing is untouched.
 */
export function useQuotationLineSelection(
  items: EditorItem[],
  setItems: (items: EditorItem[]) => void
) {
  const [selection, setSelection] = useState<SelectionState>(() => clearSelection());
  const order = useMemo(() => items.map((item) => `item:${item.key}`), [items]);
  const orderRef = useRef(order);
  orderRef.current = order;

  useEffect(() => {
    setSelection((current) => pruneSelection(current, order));
  }, [order]);

  const selectedKeys = useMemo(
    () =>
      new Set(
        items
          .filter((item) => selection.selected.has(`item:${item.key}`))
          .map((item) => item.key)
      ),
    [items, selection.selected]
  );

  const onItemSelect = useCallback(
    (itemKey: number, _index: number, gesture: SelectionGesture) => {
      setSelection((current) =>
        applySelection(current, `item:${itemKey}`, orderRef.current, gesture)
      );
    },
    []
  );
  const clear = useCallback(() => setSelection(clearSelection()), []);

  const { notice, show, dismiss, undo } = useDeleteNotice(items);

  const deleteSelected = () => {
    if (selectedKeys.size === 0) return;
    const plan = planLineDelete(items, selectedKeys);
    setSelection(clearSelection());
    if (plan.removedKeys.length === 0) return;
    const before = items;
    const keptNumbers = plan.keptKeys.map(
      (key) => before.findIndex((item) => item.key === key) + 1
    );
    setItems(plan.remaining);
    show({
      message: `${plan.removedKeys.length} ${
        plan.removedKeys.length === 1 ? "line" : "lines"
      } deleted`,
      detail:
        keptNumbers.length === 0
          ? undefined
          : `line ${keptNumbers.join(", ")} kept: a quotation needs at least one line`,
      restore: () => setItems(before),
    });
  };

  useSelectionKeys({
    active: selectedKeys.size > 0,
    onDelete: deleteSelected,
    onClear: clear,
  });

  return {
    selectedKeys,
    count: selectedKeys.size,
    onItemSelect,
    clear,
    deleteSelected,
    notice,
    undo,
    dismissNotice: dismiss,
  };
}
