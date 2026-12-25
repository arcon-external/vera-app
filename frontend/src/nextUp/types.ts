import type { HomeData, HomeSectionKey } from "../useHomeData";
import type { NextUpItem, WorkspaceId } from "../home";

// Issue #748: Next up covers every workspace. Each workspace that has work
// registers one `NextUpSource`; the page, the header links and the View all
// chips are all derived from the registry, so a workspace added later appears
// without touching the page.

/** A row candidate: `NextUpItem` carries { key (id), workspace, tier, reason, detail, chip, action, ... }. */
export type NextUpCandidate = NextUpItem;

/** Which list a header link or a group row's Review opens. */
export type NextUpListId = "quotation-drafts" | "po-drafts";

export interface NextUpLink {
  id: NextUpListId;
  label: string;
  ariaLabel: string;
}

export interface NextUpContext {
  /** Today in Jakarta (a YYYY-MM-DD date or an as-of instant). */
  today: string;
  data: HomeData;
}

/**
 * Adding a workspace: register one source here (see sources.ts) AND add that
 * workspace's section load to `useHomeData` (its key in `HomeSectionKey`, its
 * read and its error message), because `sections` names sections of the
 * page's `HomeData` that `candidates` reads synchronously.
 */
export interface NextUpSource {
  /** The dock's workspace id. */
  workspace: WorkspaceId;
  /** The chip label in View all. */
  label: string;
  /** The page sections this source reads; a failed one makes the list "may be incomplete". */
  sections: HomeSectionKey[];
  /** The candidates the loaded sections earn (a section still loading or failed contributes none). */
  candidates(ctx: NextUpContext): NextUpCandidate[];
  /** Feeds the header. */
  links: NextUpLink[];
  /** Reasons that collapse into a group row, and the list their Review opens. */
  groupLists: Record<string, NextUpListId>;
}

/** One visible row: a single candidate, or three or more collapsed into one. */
export type NextUpRowModel =
  | { type: "item"; item: NextUpCandidate }
  | {
      type: "group";
      key: string;
      workspace: WorkspaceId;
      reason: string;
      tier: NextUpCandidate["tier"];
      count: number;
      title: string;
      list: NextUpListId;
      members: NextUpCandidate[];
    };
