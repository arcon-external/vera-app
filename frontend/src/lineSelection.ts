export interface SelectionState {
  selected: ReadonlySet<string>;
  anchor: string | null;
}

export type SelectionGesture = { shift: boolean; toggle: boolean };

function selectOnly(key: string): SelectionState {
  return { selected: new Set([key]), anchor: key };
}

export function applySelection(
  state: SelectionState,
  key: string,
  order: readonly string[],
  gesture: SelectionGesture
): SelectionState {
  if (gesture.shift) {
    const anchorIndex =
      state.anchor === null ? -1 : order.indexOf(state.anchor);
    const keyIndex = order.indexOf(key);
    if (anchorIndex === -1 || keyIndex === -1) return selectOnly(key);
    const start = Math.min(anchorIndex, keyIndex);
    const end = Math.max(anchorIndex, keyIndex);
    const range = order.slice(start, end + 1);
    const selected = new Set(gesture.toggle ? state.selected : []);
    for (const entry of range) selected.add(entry);
    return { selected, anchor: state.anchor };
  }
  if (gesture.toggle) {
    const selected = new Set(state.selected);
    if (selected.has(key)) selected.delete(key);
    else selected.add(key);
    return { selected, anchor: key };
  }
  return selectOnly(key);
}

export function clearSelection(): SelectionState {
  return { selected: new Set(), anchor: null };
}

export function pruneSelection(
  state: SelectionState,
  order: readonly string[]
): SelectionState {
  const allowed = new Set(order);
  let changed = false;
  const selected = new Set<string>();
  for (const key of state.selected) {
    if (allowed.has(key)) selected.add(key);
    else changed = true;
  }
  let anchor = state.anchor;
  if (anchor !== null && !allowed.has(anchor)) {
    anchor = null;
    changed = true;
  }
  if (!changed) return state;
  return { selected, anchor };
}
