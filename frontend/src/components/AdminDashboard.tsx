import { ADMIN_TABS, adminTabForPage, type AdminTabId } from "../adminTabs";
import { ClientsPage } from "./ClientsPage";
import { BackupCard, CompanyProfileCard, RestoreCard } from "./SettingsPage";
import { UsersPage } from "./UsersPage";

export { ADMIN_TABS, adminTabForPage, type AdminTabId };

const DESCRIPTIONS: Record<AdminTabId, string> = {
  clients: "The client directory every quotation and purchase order draws from.",
  team: "People who can sign in, their roles, and pending account requests.",
  company:
    "How the company appears, its currency and units, the quotation wording and the portal theme.",
  backups: "Download or restore the nightly database backup.",
};

export function AdminDashboard({
  tab,
  onCompanyChanged,
  onCompanyDirtyChange,
}: {
  tab: AdminTabId;
  onCompanyChanged?: () => void;
  onCompanyDirtyChange?: (dirty: boolean) => void;
}) {
  const label = ADMIN_TABS.find((item) => item.id === tab)?.label ?? "Admin";
  return (
    <section aria-label={`${label} section`} className="space-y-6">
      <p className="max-w-3xl text-body text-ink-500">{DESCRIPTIONS[tab]}</p>

      {tab === "clients" ? <ClientsPage /> : null}
      {tab === "team" ? <UsersPage /> : null}
      {tab === "company" ? (
        <CompanyProfileCard
          onSaved={onCompanyChanged}
          onDirtyChange={onCompanyDirtyChange}
        />
      ) : null}
      {tab === "backups" ? (
        <div className="grid gap-6">
          <BackupCard />
          <RestoreCard />
        </div>
      ) : null}
    </section>
  );
}
