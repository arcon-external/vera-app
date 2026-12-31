import type { HomeData, HomeSectionKey } from "../useHomeData";
import type { NextUpItem, WorkspaceId } from "../home";

export type NextUpCandidate = NextUpItem;

export type NextUpListId = "quotation-drafts" | "po-drafts";

export interface NextUpLink {
  id: NextUpListId;
  label: string;
  ariaLabel: string;
}

export interface NextUpContext {
  today: string;
  data: HomeData;
}

export interface NextUpSource {
  workspace: WorkspaceId;
  label: string;
  sections: HomeSectionKey[];
  candidates(ctx: NextUpContext): NextUpCandidate[];
  links: NextUpLink[];
  groupLists: Record<string, NextUpListId>;
}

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
