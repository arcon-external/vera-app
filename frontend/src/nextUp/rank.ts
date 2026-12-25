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
