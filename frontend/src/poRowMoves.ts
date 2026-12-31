import type { PurchaseOrderLine } from "./purchaseOrder";
import { aggregateKeyOf, displayGroupKeyOf } from "./poAggregate";
import { parseRowKey, planBlockMove } from "./selectionTree";

export type PoMoveUnit =
  | { kind: "line"; key: number }
  | { kind: "aggregate"; key: number };

function groupId(line: PurchaseOrderLine): string {
  const key = displayGroupKeyOf(line);
  return key === "" ? `line:${line.key}` : `group:${key}`;
}

function topId(line: PurchaseOrderLine): string {
  const aggregate = aggregateKeyOf(line);
  return aggregate === null ? groupId(line) : `aggregate:${aggregate}`;
}

function bucket(
  lines: PurchaseOrderLine[],
  idOf: (line: PurchaseOrderLine) => string
): Array<{ id: string; lines: PurchaseOrderLine[] }> {
  const out: Array<{ id: string; lines: PurchaseOrderLine[] }> = [];
  const byId = new Map<string, PurchaseOrderLine[]>();
  for (const line of lines) {
    const id = idOf(line);
    const existing = byId.get(id);
    if (existing !== undefined) {
      existing.push(line);
      continue;
    }
    const fresh = [line];
    byId.set(id, fresh);
    out.push({ id, lines: fresh });
  }
  return out;
}

function swap<T>(list: T[], at: number, direction: -1 | 1): T[] | null {
  const target = at + direction;
  if (at < 0 || target < 0 || target >= list.length) return null;
  const out = [...list];
  [out[at], out[target]] = [out[target], out[at]];
  return out;
}

export function movePoUnit(
  lines: PurchaseOrderLine[],
  unit: PoMoveUnit,
  direction: -1 | 1
): PurchaseOrderLine[] | null {
  const top = bucket(lines, topId);
  if (unit.kind === "aggregate") {
    const at = top.findIndex((entry) => entry.id === `aggregate:${unit.key}`);
    return swap(top, at, direction)?.flatMap((entry) => entry.lines) ?? null;
  }
  const row = lines.find((entry) => entry.key === unit.key);
  if (row === undefined) return null;
  const aggregate = aggregateKeyOf(row);
  if (aggregate === null) {
    const at = top.findIndex((entry) => entry.id === groupId(row));
    return swap(top, at, direction)?.flatMap((entry) => entry.lines) ?? null;
  }
  const blockId = `aggregate:${aggregate}`;
  const block = top.find((entry) => entry.id === blockId);
  if (block === undefined) return null;
  const inner = bucket(block.lines, groupId);
  const moved = swap(
    inner,
    inner.findIndex((entry) => entry.id === groupId(row)),
    direction
  );
  if (moved === null) return null;
  const blockLines = moved.flatMap((entry) => entry.lines);
  return top.flatMap((entry) => (entry.id === blockId ? blockLines : entry.lines));
}

export function canMovePoUnit(
  lines: PurchaseOrderLine[],
  unit: PoMoveUnit,
  direction: -1 | 1
): boolean {
  return movePoUnit(lines, unit, direction) !== null;
}

function siblingsOf(
  lines: PurchaseOrderLine[],
  row: PurchaseOrderLine
): { level: string; ids: string[]; id: string } {
  const aggregate = aggregateKeyOf(row);
  if (aggregate === null) {
    return { level: "top", ids: bucket(lines, topId).map((entry) => entry.id), id: groupId(row) };
  }
  const inside = lines.filter((line) => aggregateKeyOf(line) === aggregate);
  return {
    level: `aggregate:${aggregate}`,
    ids: bucket(inside, groupId).map((entry) => entry.id),
    id: groupId(row),
  };
}

export function planPoBlockMove<
  S extends { id: number; bullets: string[] },
  T extends { key: number; subItems: S[] },
>(
  lines: PurchaseOrderLine[],
  items: readonly T[],
  roots: readonly string[],
  direction: -1 | 1
): { lines: PurchaseOrderLine[]; roots: string[] } | null {
  const parsed = roots.map(parseRowKey);
  if (parsed.length === 0 || parsed.some((row) => row === null)) return null;
  const rows = parsed as NonNullable<ReturnType<typeof parseRowKey>>[];

  if (rows.every((row) => row.kind === "line")) {
    const members = rows.map((row) => lines.find((line) => line.key === row.itemKey));
    if (members.some((member) => member === undefined)) return null;
    const placed = (members as PurchaseOrderLine[]).map((member) => siblingsOf(lines, member));
    if (placed.some((entry) => entry.level !== placed[0].level)) return null;
    const positions = placed
      .map((entry) => entry.ids.indexOf(entry.id))
      .sort((a, b) => a - b);
    if (positions.some((at, index) => index > 0 && at !== positions[index - 1] + 1)) {
      return null;
    }
    const ordered = (members as PurchaseOrderLine[])
      .map((member, index) => ({ member, at: placed[index].ids.indexOf(placed[index].id) }))
      .sort((a, b) => (direction === -1 ? a.at - b.at : b.at - a.at));
    let next = lines;
    for (const { member } of ordered) {
      const moved = movePoUnit(next, { kind: "line", key: member.key }, direction);
      if (moved === null) return null;
      next = moved;
    }
    return { lines: next, roots: [...roots] };
  }

  if (rows.some((row) => row.kind === "line")) return null;
  const plan = planBlockMove(items, roots, direction);
  if (plan === null) return null;
  const order = new Map<number, number[]>();
  const bullets = new Map<number, string[]>();
  const itemOfLine = new Map<number, number>();
  for (const item of plan.items) {
    if (item.subItems.length === 0) continue;
    order.set(item.key, item.subItems.map((sub) => sub.id));
    for (const sub of item.subItems) {
      bullets.set(sub.id, sub.bullets);
      itemOfLine.set(sub.id, item.key);
    }
  }
  const byKey = new Map(lines.map((line) => [line.key, line] as const));
  const cursor = new Map<number, number>();
  const out = lines.map((line) => {
    const itemKey = itemOfLine.get(line.key);
    let next = line;
    if (itemKey !== undefined) {
      const at = cursor.get(itemKey) ?? 0;
      cursor.set(itemKey, at + 1);
      next = byKey.get((order.get(itemKey) as number[])[at]) ?? line;
    }
    const want = bullets.get(next.key);
    if (
      want !== undefined &&
      (want.length !== next.descriptionLines.length ||
        want.some((value, index) => value !== next.descriptionLines[index]))
    ) {
      next = { ...next, descriptionLines: want };
    }
    return next;
  });
  const renamed = new Map<number, number>();
  for (const [itemKey, ids] of order) renamed.set(itemKey, ids[0]);
  const nextRoots = plan.roots.map((key) => {
    const row = parseRowKey(key);
    if (row === null) return key;
    const itemKey = renamed.get(row.itemKey) ?? row.itemKey;
    const parts = key.split(":");
    parts[1] = String(itemKey);
    return parts.join(":");
  });
  return { lines: out, roots: nextRoots };
}
