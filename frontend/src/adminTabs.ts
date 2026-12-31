import type { AppPage } from "./poLeaveGuard";

export type AdminTabId = "clients" | "team" | "company" | "backups";

export const ADMIN_TABS: { id: AdminTabId; label: string }[] = [
  { id: "clients", label: "Clients" },
  { id: "team", label: "Team" },
  { id: "company", label: "Company" },
  { id: "backups", label: "Backups" },
];

export function adminTabForPage(page: AppPage): AdminTabId {
  switch (page) {
    case "admin-team":
      return "team";
    case "admin-company":
      return "company";
    case "admin-backups":
      return "backups";
    default:
      return "clients";
  }
}
