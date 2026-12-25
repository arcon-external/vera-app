/**
 * #740: which selected lines a delete may remove. A quotation always keeps at
 * least one line (the same rule as the ⋯ Remove), so a selection covering
 * every line keeps the first selected one; the caller says so in its notice.
 */
export interface LineDeletePlan<T extends { key: number }> {
  remaining: T[];
  removedKeys: number[];
  keptKeys: number[];
}

export function planLineDelete<T extends { key: number }>(
  items: T[],
  selected: ReadonlySet<number>,
  options: { allowEmpty?: boolean } = {}
): LineDeletePlan<T> {
  const chosen = items.filter((item) => selected.has(item.key));
  if (chosen.length === 0) {
    return { remaining: items, removedKeys: [], keptKeys: [] };
  }
  const keptKeys: number[] = [];
  let removing = chosen;
  if (!options.allowEmpty && chosen.length === items.length) {
    keptKeys.push(chosen[0].key);
    removing = chosen.slice(1);
  }
  const removed = new Set(removing.map((item) => item.key));
  return {
    remaining: items.filter((item) => !removed.has(item.key)),
    removedKeys: removing.map((item) => item.key),
    keptKeys,
  };
}
