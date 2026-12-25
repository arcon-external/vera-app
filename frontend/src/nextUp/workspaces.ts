import type { WorkspaceId } from "../home";

/**
 * The dock's workspaces. `enabled` is true once a workspace exists; the guard
 * test (`registry.test.ts`) fails when an enabled workspace has no Next up
 * source, so shipping Delivery Order or Invoice without one fails CI.
 */
export const WORKSPACES: { id: WorkspaceId; title: string; enabled: boolean }[] = [
  { id: "quotation", title: "Quotation", enabled: true },
  { id: "po", title: "Purchase Order", enabled: true },
  { id: "do", title: "Delivery Order", enabled: false },
  { id: "invoice", title: "Invoice", enabled: false },
];
