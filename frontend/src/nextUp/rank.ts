import type { NextUpItem, WorkspaceId } from "../home";
import type { NextUpCandidate, NextUpRowModel, NextUpSource } from "./types";

// Issue #748: the fair Next up ranking, pure.
//
// Order is fix, deadline, ready, resume. A workspace with candidates always
// gets its best one into the visible slots, so a pile of PO fixes cannot push
// every quotation out; the remaining slots go by rank. Three or more rows of
// one workspace and reason collapse into one group row.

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

const workspaceOf = (row: NextUpRowModel): WorkspaceId => (row.type === "item" ? row.item.workspace : row.workspace);

export interface NextUpSelection {
  /** The visible rows, in rank order. */
  rows: NextUpRowModel[];
  /** True when any visible row is a collapsed group. */
  hasGroups: boolean;
  /** Candidates not visible (every member of a hidden group counts). */
  hidden: number;
}

const weight = (row: NextUpRowModel) => (row.type === "item" ? 1 : row.count);

/**
 * Picks the `limit` visible rows: first each workspace's best row (by rank),
 * then the best of the rest. If there are more workspaces than slots, the
 * best-ranked workspaces win. The result keeps rank order.
 */
export function selectNextUp(
  candidates: NextUpCandidate[],
  sources: NextUpSource[],
  limit: number
): NextUpSelection {
  const rows = collapseGroups(rankCandidates(candidates), sources);
  const chosen = new Set<number>();
  const seen = new Set<WorkspaceId>();
  rows.forEach((row, index) => {
    const workspace = workspaceOf(row);
    if (seen.has(workspace) || chosen.size >= limit) return;
    seen.add(workspace);
    chosen.add(index);
  });
  rows.forEach((_, index) => {
    if (chosen.size < limit) chosen.add(index);
  });
  const visible = rows.filter((_, index) => chosen.has(index));
  const hidden = rows.reduce((sum, row, index) => (chosen.has(index) ? sum : sum + weight(row)), 0);
  return { rows: visible, hidden, hasGroups: visible.some((row) => row.type === "group") };
}

export type { NextUpItem };

/**
 * The control under the list: "View all N" only when rows are hidden past the
 * visible slots; "Show all N individually" when the only difference is
 * collapsed groups; nothing when there is nothing more to show.
 */
export function expandControl(selection: NextUpSelection, total: number): { label: string } | null {
  if (selection.hidden > 0) return { label: `View all ${total}` };
  if (selection.hasGroups) return { label: `Show all ${total} individually` };
  return null;
}
