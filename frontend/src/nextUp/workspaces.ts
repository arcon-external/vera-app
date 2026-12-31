import type { WorkspaceId } from "../home";

export const WORKSPACES: { id: WorkspaceId; title: string; enabled: boolean }[] = [
  { id: "quotation", title: "Quotation", enabled: true },
  { id: "po", title: "Purchase Order", enabled: true },
  { id: "do", title: "Delivery Order", enabled: false },
  { id: "invoice", title: "Invoice", enabled: false },
];
