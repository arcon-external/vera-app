import type { NextUpItem } from "../home";
import type { NextUpCandidate, NextUpRowModel, NextUpSource } from "./types";

// Issue #748: the fair Next up ranking, pure.
//
// Order is fix, deadline, ready, resume. Three or more rows of one workspace
// and reason collapse into one group row; the card pages over those rows.

export const GROUP_THRESHOLD = 3;

const TIER_ORDER: Record<NextUpCandidate["tier"], number> = { fix: 0, deadline: 1, ready: 2, resume: 3 };

/** Stable by tier; ties keep the order the sources produced them in. */
export function rankCandidates(candidates: NextUpCandidate[]): NextUpCandidate[] {
  return candidates
    .map((item, index) => ({ item, index }))
    .sort((a, b) => TIER_ORDER[a.item.tier] - TIER_ORDER[b.item.tier] || a.index - b.index)
    .map(({ item }) => item);
}

function groupTitle(reason: string, count: number): string {
  const noun = (word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
  switch (reason) {
    case "po-no-category":
      return `${noun("PO draft")} need${count === 1 ? "s" : ""} a business category`;
    case "po-no-quotation":
      return `${noun("PO draft")} need${count === 1 ? "s" : ""} a quotation`;
    case "po-ready":
      return `${noun("PO draft")} ready for Final Save`;
    case "quotation-draft":
      return `${noun("quotation draft")} in progress`;
    default:
      return noun("item");
  }
}

/** Collapses ranked candidates: units keep the rank of their first member. */
export function collapseGroups(ranked: NextUpCandidate[], sources: NextUpSource[]): NextUpRowModel[] {
  const lists = new Map<string, NextUpSource["groupLists"][string]>();
  for (const source of sources) {
    for (const [reason, list] of Object.entries(source.groupLists)) lists.set(`${source.workspace}:${reason}`, list);
  }
  const buckets = new Map<string, NextUpCandidate[]>();
  for (const item of ranked) {
    const key = `${item.workspace}:${item.reason}`;
    buckets.set(key, [...(buckets.get(key) ?? []), item]);
  }
  const rows: NextUpRowModel[] = [];
  const emitted = new Set<string>();
  for (const item of ranked) {
    const key = `${item.workspace}:${item.reason}`;
    const members = buckets.get(key) ?? [];
    const list = lists.get(key);
    if (list !== undefined && members.length >= GROUP_THRESHOLD) {
      if (emitted.has(key)) continue;
      emitted.add(key);
      rows.push({
        type: "group",
        key: `group-${key}`,
        workspace: item.workspace,
        reason: item.reason,
        tier: item.tier,
        count: members.length,
        title: groupTitle(item.reason, members.length),
        list,
        members,
      });
    } else {
      rows.push({ type: "item", item });
    }
  }
  return rows;
}

/** Every row in display order: rank order over the grouped rows. Pages and the workspace chips reach all of them. */
export function selectNextUp(candidates: NextUpCandidate[], sources: NextUpSource[]): NextUpRowModel[] {
  return collapseGroups(rankCandidates(candidates), sources);
}

export type { NextUpItem };

const workspaceOfRow = (row: NextUpRowModel) => (row.type === "item" ? row.item.workspace : row.workspace);

/**
 * Page 1 must carry each workspace's best-ranked row ("every workspace keeps a
 * place"). One page: plain rank order. Several: a workspace whose best row
 * would fall past page 1 takes the last slot(s) of page 1 that no workspace's
 * best row needs; the displaced rows lead page 2. Within a page, rank order.
 * The row count is unchanged, and it recomputes with `perPage`.
 */
export function arrangeForPages(rows: NextUpRowModel[], perPage: number): NextUpRowModel[] {
  if (perPage < 1 || rows.length <= perPage) return rows;
  const bestIndex = new Map<string, number>();
  rows.forEach((row, index) => {
    const workspace = workspaceOfRow(row);
    if (!bestIndex.has(workspace)) bestIndex.set(workspace, index);
  });
  const best = new Set(bestIndex.values());
  const pending = [...best].filter((index) => index >= perPage).sort((a, b) => a - b);
  const slots: number[] = [];
  for (let index = perPage - 1; index >= 0 && slots.length < pending.length; index--) {
    if (!best.has(index)) slots.push(index);
  }
  const promoted = pending.slice(0, slots.length);
  const displaced = new Set(slots);
  const first = [...Array.from({ length: perPage }, (_, index) => index).filter((index) => !displaced.has(index)), ...promoted].sort((a, b) => a - b);
  const taken = new Set(first);
  const rest = rows.map((_, index) => index).filter((index) => !taken.has(index));
  return [...first, ...rest].map((index) => rows[index]);
}
