import { draftCandidates, lapsingCandidates, poDraftCandidates } from "../home";
import type { NextUpContext, NextUpSource } from "./types";

// The registered sources. Delivery Order and Invoice register nothing until
// those workspaces exist; `workspaces.ts` says they are disabled and the guard
// test names them.

const ready = <T,>(section: { status: string; data?: T }): T | null =>
  section.status === "ready" ? (section.data as T) : null;

export const quotationSource: NextUpSource = {
  workspace: "quotation",
  label: "Quotation",
  sections: ["drafts", "awaiting"],
  candidates({ today, data }: NextUpContext) {
    const awaiting = ready(data.awaiting);
    const drafts = ready(data.drafts);
    return [
      ...lapsingCandidates(awaiting?.rows ?? [], today).filter((item) => item.workspace === "quotation"),
      ...draftCandidates(drafts?.rows ?? [], today),
    ];
  },
  links: [{ id: "quotation-drafts", label: "Quotation drafts", ariaLabel: "Open quotation drafts" }],
  groupLists: { "quotation-draft": "quotation-drafts" },
};

export const purchaseOrderSource: NextUpSource = {
  workspace: "po",
  label: "Purchase Order",
  sections: ["poDrafts", "awaiting"],
  candidates({ today, data }: NextUpContext) {
    const awaiting = ready(data.awaiting);
    const poDrafts = ready(data.poDrafts);
    return [
      ...poDraftCandidates(poDrafts?.rows ?? []),
      ...lapsingCandidates(awaiting?.rows ?? [], today).filter((item) => item.workspace === "po"),
    ];
  },
  links: [{ id: "po-drafts", label: "PO drafts", ariaLabel: "Open purchase order drafts" }],
  groupLists: { "po-no-category": "po-drafts", "po-no-quotation": "po-drafts", "po-ready": "po-drafts" },
};

export const NEXT_UP_SOURCES: NextUpSource[] = [quotationSource, purchaseOrderSource];
