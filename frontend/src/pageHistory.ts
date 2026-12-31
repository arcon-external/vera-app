import type { AppPage } from "./poLeaveGuard";

export type WorkspaceKey =
  | "home"
  | "quotation"
  | "purchase-order"
  | "reports"
  | "admin"
  | "account-settings"
  | "quotation-settings"
  | "purchase-order-settings";

export function isSettingsPage(page: AppPage): boolean {
  return page === "settings" || page === "quotation-settings" || page === "po-settings";
}

export function isReportsWorkspacePage(page: AppPage): boolean {
  return page === "reports";
}

export function isPurchaseOrderWorkspacePage(page: AppPage): boolean {
  return page === "po" || page === "po-drafts" || page === "po-archive";
}

export function isQuotationWorkspacePage(page: AppPage): boolean {
  return page === "create" || page === "drafts" || page === "archive" || page === "detail";
}

export function workspaceKeyOf(page: AppPage): WorkspaceKey {
  if (page === "home") return "home";
  if (isReportsWorkspacePage(page)) return "reports";
  if (isPurchaseOrderWorkspacePage(page)) return "purchase-order";
  if (isQuotationWorkspacePage(page)) return "quotation";
  if (page.startsWith("admin-")) return "admin";
  if (page === "settings") return "account-settings";
  if (page === "quotation-settings") return "quotation-settings";
  return "purchase-order-settings";
}

export function shouldPushHistory(from: AppPage, to: AppPage): boolean {
  if (from === to) return false;
  return workspaceKeyOf(from) !== workspaceKeyOf(to);
}

export function pushHistory(history: AppPage[], from: AppPage, to: AppPage): AppPage[] {
  if (!shouldPushHistory(from, to)) return history;
  return [...history, from];
}

export function popHistory(history: AppPage[]): { history: AppPage[]; page: AppPage } {
  if (history.length === 0) return { history, page: "home" };
  return { history: history.slice(0, -1), page: history[history.length - 1] };
}

export function backTarget(current: AppPage, history: AppPage[]): AppPage {
  void current;
  if (history.length === 0) return "home";
  return history[history.length - 1];
}

export function lastWorkspacePage(
  history: AppPage[],
  current: AppPage
): AppPage | null {
  if (!isSettingsPage(current)) return null;
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const candidate = history[index];
    if (
      isPurchaseOrderWorkspacePage(candidate) ||
      isQuotationWorkspacePage(candidate) ||
      isReportsWorkspacePage(candidate)
    ) {
      return candidate;
    }
  }
  return null;
}
