import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EditorItem } from "./components/ItemEditor";
import { useDeleteNotice } from "./components/LineSelectionBar";
import type { SelectionRowActions } from "./components/RowActions";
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
  planBlockMove,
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

  // #746: a contiguous same-parent block moves one place; the selection
  // follows the moved rows (sub-sub-item keys carry their position).
  const canMoveUp = roots.length > 0 && planBlockMove(items, roots, -1) !== null;
  const canMoveDown = roots.length > 0 && planBlockMove(items, roots, 1) !== null;
  const moveSelected = (direction: -1 | 1) => {
    const plan = planBlockMove(items, roots, direction);
    if (plan === null) return;
    setItems(plan.items);
    if (plan.roots.some((key, index) => key !== roots[index])) {
      const tree = buildSelectionTree(plan.items);
      setSelection((current) => {
        const selected = new Set<string>();
        for (const key of plan.roots) {
          selected.add(key);
          const stack = [...(tree.children.get(key) ?? [])];
          while (stack.length > 0) {
            const next = stack.pop() as string;
            selected.add(next);
            stack.push(...(tree.children.get(next) ?? []));
          }
        }
        return { selected, anchor: current.anchor === null ? null : plan.roots[0] };
      });
    }
  };
  const selectionActions: SelectionRowActions = {
    count: roots.length,
    summary,
    canMoveUp,
    canMoveDown,
    moveUp: () => moveSelected(-1),
    moveDown: () => moveSelected(1),
    remove: deleteSelected,
  };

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
    /** #746: the bar's and the ring's batch actions. */
    selectionActions,
    notice,
    undo,
    dismissNotice: dismiss,
  };
}
