import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EditorItem } from "./components/ItemEditor";
import { useDeleteNotice } from "./components/LineSelectionBar";
import {
  clearSelection,
  type SelectionGesture,
  type SelectionState,
} from "./lineSelection";
import {
  applyTreeSelection,
  buildSelectionTree,
  countRoots,
  describeSelection,
  lineRowKey,
  planTreeDelete,
  pruneTreeSelection,
  rowSelectionStates,
  selectionRoots,
} from "./selectionTree";
import { useSelectionKeys } from "./useSelectionKeys";

/**
 * #740/#747: the quotation editor's selection over lines, sub-items and
 * sub-sub-items, delete (button or key) and undo. Items stay owned by the
 * caller; this only reads them and replaces the list on delete and undo.
 * Pricing is untouched.
 */
export function useQuotationLineSelection(
  items: EditorItem[],
  setItems: (items: EditorItem[]) => void
) {
  const [selection, setSelection] = useState<SelectionState>(() => clearSelection());
  const tree = useMemo(() => buildSelectionTree(items), [items]);
  const treeRef = useRef(tree);
  treeRef.current = tree;

  useEffect(() => {
    setSelection((current) => pruneTreeSelection(current, tree));
  }, [tree]);

  const rowSelection = useMemo(
    () => rowSelectionStates(selection.selected, tree),
    [selection.selected, tree]
  );
  const roots = useMemo(
    () => selectionRoots(selection.selected, tree),
    [selection.selected, tree]
  );
  const counts = countRoots(roots);
  const summary = describeSelection(counts);

  const selectedKeys = useMemo(
    () =>
      new Set(
        items
          .filter((item) => selection.selected.has(lineRowKey(item.key)))
          .map((item) => item.key)
      ),
    [items, selection.selected]
  );

  const onRowSelect = useCallback((rowKey: string, gesture: SelectionGesture) => {
    setSelection((current) =>
      applyTreeSelection(current, rowKey, treeRef.current, gesture)
    );
  }, []);
  const onItemSelect = useCallback(
    (itemKey: number, _index: number, gesture: SelectionGesture) =>
      onRowSelect(lineRowKey(itemKey), gesture),
    [onRowSelect]
  );
  const clear = useCallback(() => setSelection(clearSelection()), []);

  const { notice, show, dismiss, undo } = useDeleteNotice(items);

  const deleteSelected = () => {
    if (roots.length === 0) return;
    const plan = planTreeDelete(items, roots);
    setSelection(clearSelection());
    const { lines, subItems, subSubItems } = plan.removed;
    if (lines + subItems + subSubItems === 0) return;
    const before = items;
    const keptNumbers = plan.keptLineKeys.map(
      (key) => before.findIndex((item) => item.key === key) + 1
    );
    setItems(plan.remaining);
    show({
      message: `${describeSelection(plan.removed)} deleted`,
      detail:
        keptNumbers.length === 0
          ? undefined
          : `line ${keptNumbers.join(", ")} kept: a quotation needs at least one line`,
      restore: () => setItems(before),
    });
  };

  useSelectionKeys({
    active: selection.selected.size > 0,
    onDelete: deleteSelected,
    onClear: clear,
  });

  return {
    selectedKeys,
    rowSelection,
    /** Selection roots: a selected line counts once, its sub-items with it. */
    count: roots.length,
    summary,
    onRowSelect,
    onItemSelect,
    clear,
    deleteSelected,
    notice,
    undo,
    dismissNotice: dismiss,
  };
}
