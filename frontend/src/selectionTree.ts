/**
 * #747: selection over the line tree both editors share — lines, their
 * sub-items and each sub-item's sub-sub-items (its bullets) — plus any extra
 * top-level rows (the purchase order's quotation ghosts). Pure: no React, no
 * DOM. The state shape is lineSelection's, so the bar, the keys and the undo
 * notice keep working on it unchanged.
 *
 * Rules:
 * - selecting a row selects it and all of its descendants;
 * - selecting children never selects their parent: a parent that is not
 *   selected itself but has selected descendants reads as "mixed";
 * - unchecking a row unchecks its descendants and every ancestor (a selected
 *   parent whose child is unchecked becomes mixed; the siblings stay);
 * - Shift takes a range among siblings (same parent, same level); with the
 *   anchor at another level it acts as Cmd/Ctrl-click.
 */
import type { SelectionGesture, SelectionState } from "./lineSelection";

export type RowSelectionState = "checked" | "mixed";

export function lineRowKey(itemKey: number): string {
  return `item:${itemKey}`;
}
export function subRowKey(itemKey: number, subId: number): string {
  return `sub:${itemKey}:${subId}`;
}
export function subSubRowKey(itemKey: number, subId: number, index: number): string {
  return `subsub:${itemKey}:${subId}:${index}`;
}

export type RowKind = "line" | "subItem" | "subSubItem" | "other";

export function rowKind(key: string): RowKind {
  if (key.startsWith("item:")) return "line";
  if (key.startsWith("sub:")) return "subItem";
  if (key.startsWith("subsub:")) return "subSubItem";
  return "other";
}

export interface SelectionTree {
  parent: ReadonlyMap<string, string | null>;
  children: ReadonlyMap<string, readonly string[]>;
  /** Every row in display order (depth first). */
  order: readonly string[];
  /** Top-level rows in display order. */
  roots: readonly string[];
}

export interface SelectionTreeItem {
  key: number;
  subItems: ReadonlyArray<{ id: number; bullets: readonly string[] }>;
}

export function buildSelectionTree(
  items: readonly SelectionTreeItem[],
  extraTopLevel: readonly string[] = []
): SelectionTree {
  const parent = new Map<string, string | null>();
  const children = new Map<string, string[]>();
  const order: string[] = [];
  const roots: string[] = [];
  const add = (key: string, up: string | null) => {
    parent.set(key, up);
    order.push(key);
    if (up === null) roots.push(key);
    else children.get(up)?.push(key);
    children.set(key, []);
  };
  for (const item of items) {
    const line = lineRowKey(item.key);
    add(line, null);
    for (const sub of item.subItems) {
      const subKey = subRowKey(item.key, sub.id);
      add(subKey, line);
      sub.bullets.forEach((_, index) => {
        add(subSubRowKey(item.key, sub.id, index), subKey);
      });
    }
  }
  for (const key of extraTopLevel) add(key, null);
  return { parent, children, order, roots };
}

function descendantsOf(tree: SelectionTree, key: string): string[] {
  const out: string[] = [];
  const stack = [...(tree.children.get(key) ?? [])];
  while (stack.length > 0) {
    const next = stack.shift() as string;
    out.push(next);
    stack.unshift(...(tree.children.get(next) ?? []));
  }
  return out;
}

function ancestorsOf(tree: SelectionTree, key: string): string[] {
  const out: string[] = [];
  let up = tree.parent.get(key) ?? null;
  while (up !== null) {
    out.push(up);
    up = tree.parent.get(up) ?? null;
  }
  return out;
}

function addSubtree(selected: Set<string>, tree: SelectionTree, key: string) {
  selected.add(key);
  for (const entry of descendantsOf(tree, key)) selected.add(entry);
}

function siblingsOf(tree: SelectionTree, key: string): readonly string[] {
  const up = tree.parent.get(key);
  if (up === undefined) return [];
  return up === null ? tree.roots : tree.children.get(up) ?? [];
}

function toggleRow(
  state: SelectionState,
  key: string,
  tree: SelectionTree
): SelectionState {
  const selected = new Set(state.selected);
  if (selected.has(key)) {
    selected.delete(key);
    for (const entry of descendantsOf(tree, key)) selected.delete(entry);
    for (const entry of ancestorsOf(tree, key)) selected.delete(entry);
  } else {
    addSubtree(selected, tree, key);
  }
  return { selected, anchor: key };
}

export function applyTreeSelection(
  state: SelectionState,
  key: string,
  tree: SelectionTree,
  gesture: SelectionGesture
): SelectionState {
  if (!tree.parent.has(key)) return state;
  if (gesture.shift) {
    const anchor = state.anchor;
    const sameLevel =
      anchor !== null &&
      tree.parent.has(anchor) &&
      tree.parent.get(anchor) === tree.parent.get(key);
    if (!sameLevel) return toggleRow(state, key, tree);
    const siblings = siblingsOf(tree, key);
    const from = siblings.indexOf(anchor as string);
    const to = siblings.indexOf(key);
    const selected = new Set(gesture.toggle ? state.selected : []);
    for (const entry of siblings.slice(Math.min(from, to), Math.max(from, to) + 1)) {
      addSubtree(selected, tree, entry);
    }
    return { selected, anchor };
  }
  if (gesture.toggle) return toggleRow(state, key, tree);
  const selected = new Set<string>();
  addSubtree(selected, tree, key);
  return { selected, anchor: key };
}

/** Checked for a selected row; mixed for an unselected row with a selected descendant. */
export function rowSelectionStates(
  selected: ReadonlySet<string>,
  tree: SelectionTree
): Map<string, RowSelectionState> {
  const states = new Map<string, RowSelectionState>();
  for (const key of selected) {
    if (!tree.parent.has(key)) continue;
    states.set(key, "checked");
    for (const up of ancestorsOf(tree, key)) {
      if (!selected.has(up)) states.set(up, "mixed");
    }
  }
  return states;
}

/** The selected rows no selected ancestor already covers, in display order. */
export function selectionRoots(
  selected: ReadonlySet<string>,
  tree: SelectionTree
): string[] {
  return tree.order.filter(
    (key) =>
      selected.has(key) && !ancestorsOf(tree, key).some((up) => selected.has(up))
  );
}

/** Drops rows no longer in the tree; returns the same state when nothing changed. */
export function pruneTreeSelection(
  state: SelectionState,
  tree: SelectionTree
): SelectionState {
  let changed = false;
  const selected = new Set<string>();
  for (const key of state.selected) {
    if (tree.parent.has(key)) selected.add(key);
    else changed = true;
  }
  let anchor = state.anchor;
  if (anchor !== null && !tree.parent.has(anchor)) {
    anchor = null;
    changed = true;
  }
  return changed ? { selected, anchor } : state;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** "2 lines · 3 sub-items": only the kinds present, in tree order. */
export function describeSelection(counts: {
  lines?: number;
  subItems?: number;
  subSubItems?: number;
  quotationItems?: number;
}): string {
  const parts: string[] = [];
  if ((counts.lines ?? 0) > 0) parts.push(plural(counts.lines ?? 0, "line", "lines"));
  if ((counts.subItems ?? 0) > 0) {
    parts.push(plural(counts.subItems ?? 0, "sub-item", "sub-items"));
  }
  if ((counts.subSubItems ?? 0) > 0) {
    parts.push(plural(counts.subSubItems ?? 0, "sub-sub-item", "sub-sub-items"));
  }
  if ((counts.quotationItems ?? 0) > 0) {
    parts.push(plural(counts.quotationItems ?? 0, "quotation item", "quotation items"));
  }
  return parts.join(" · ");
}

/** Counts selection roots by kind, for the bar and the undo notice. */
export function countRoots(roots: readonly string[]): {
  lines: number;
  subItems: number;
  subSubItems: number;
  quotationItems: number;
} {
  const counts = { lines: 0, subItems: 0, subSubItems: 0, quotationItems: 0 };
  for (const key of roots) {
    const kind = rowKind(key);
    if (kind === "line") counts.lines += 1;
    else if (kind === "subItem") counts.subItems += 1;
    else if (kind === "subSubItem") counts.subSubItems += 1;
    else counts.quotationItems += 1;
  }
  return counts;
}

/** Parses a sub-item or sub-sub-item key back into its numbers. */
export function parseRowKey(key: string): {
  kind: RowKind;
  itemKey: number;
  subId?: number;
  index?: number;
} | null {
  const parts = key.split(":");
  const kind = rowKind(key);
  if (kind === "line") return { kind, itemKey: Number(parts[1]) };
  if (kind === "subItem") return { kind, itemKey: Number(parts[1]), subId: Number(parts[2]) };
  if (kind === "subSubItem") {
    return {
      kind,
      itemKey: Number(parts[1]),
      subId: Number(parts[2]),
      index: Number(parts[3]),
    };
  }
  return null;
}

export interface TreeDeletePlan<T> {
  remaining: T[];
  removed: { lines: number; subItems: number; subSubItems: number };
  /** Lines a full selection could not remove (a quotation keeps one). */
  keptLineKeys: number[];
}

/**
 * Removes the selection roots from the items. A removed line takes its
 * sub-items with it; a removed sub-item its sub-sub-items. Removing every
 * sub-item of a line leaves the line with none, exactly as removing each one
 * through its own row would. Without `allowEmpty` a selection of every line
 * keeps the first selected one, whole, as the single-row Delete does.
 */
export function planTreeDelete<
  S extends { id: number; bullets: string[] },
  T extends { key: number; subItems: S[] },
>(
  items: readonly T[],
  roots: readonly string[],
  options: { allowEmpty?: boolean } = {}
): TreeDeletePlan<T> {
  const lines = new Set<number>();
  const subs = new Set<string>();
  const bullets = new Map<string, Set<number>>();
  for (const key of roots) {
    const parsed = parseRowKey(key);
    if (parsed === null) continue;
    if (parsed.kind === "line") lines.add(parsed.itemKey);
    else if (parsed.kind === "subItem") subs.add(`${parsed.itemKey}:${parsed.subId}`);
    else if (parsed.kind === "subSubItem") {
      const owner = `${parsed.itemKey}:${parsed.subId}`;
      const set = bullets.get(owner) ?? new Set<number>();
      set.add(parsed.index as number);
      bullets.set(owner, set);
    }
  }
  const keptLineKeys: number[] = [];
  const chosenLines = items.filter((item) => lines.has(item.key));
  if (!options.allowEmpty && chosenLines.length > 0 && chosenLines.length === items.length) {
    keptLineKeys.push(chosenLines[0].key);
    lines.delete(chosenLines[0].key);
  }
  const removed = { lines: 0, subItems: 0, subSubItems: 0 };
  const remaining: T[] = [];
  for (const item of items) {
    if (lines.has(item.key)) {
      removed.lines += 1;
      continue;
    }
    if (keptLineKeys.includes(item.key)) {
      remaining.push(item);
      continue;
    }
    let changed = false;
    const subItems: S[] = [];
    for (const sub of item.subItems) {
      const owner = `${item.key}:${sub.id}`;
      if (subs.has(owner)) {
        removed.subItems += 1;
        changed = true;
        continue;
      }
      const drop = bullets.get(owner);
      const kept = drop === undefined ? sub.bullets : sub.bullets.filter((_, index) => !drop.has(index));
      if (kept.length !== sub.bullets.length) {
        removed.subSubItems += sub.bullets.length - kept.length;
        changed = true;
        subItems.push({ ...sub, bullets: kept });
      } else {
        subItems.push(sub);
      }
    }
    remaining.push(changed ? { ...item, subItems } : item);
  }
  return { remaining, removed, keptLineKeys };
}
