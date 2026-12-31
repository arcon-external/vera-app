import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AdminDashboard, ADMIN_TABS, type AdminTabId } from "./AdminDashboard";
import { ToastProvider } from "../toast";

function render(tab: AdminTabId): string {
  return renderToString(
    <ToastProvider>
      <AdminDashboard tab={tab} />
    </ToastProvider>
  );
}

describe("AdminDashboard body navigation (issue #494)", () => {
  it("renders no second main tablist", () => {
    for (const tab of ADMIN_TABS) {
      const html = render(tab.id);
      expect(html).not.toContain('aria-label="Admin sections"');
      expect(html).not.toContain("admin-tab-");
      expect(html).not.toContain("admin-panel-");
      expect(html).not.toContain(">Admin Dashboard<");
    }
  });

  it("names the active section instead of a tabpanel", () => {
    expect(render("clients")).toContain('aria-label="Clients section"');
    expect(render("team")).toContain('aria-label="Team section"');
    expect(render("company")).toContain('aria-label="Company section"');
    expect(render("backups")).toContain('aria-label="Backups section"');
  });

  it("keeps the active section's contextual description", () => {
    expect(render("clients")).toContain(
      "The client directory every quotation and purchase order draws from."
    );
    expect(render("company")).toContain(
      "How the company appears, its currency and units, the quotation wording and the portal theme."
    );
    expect(render("backups")).toContain(
      "Download or restore the nightly database backup."
    );
  });

  it("keeps the Company sub-tabs in the body at the former navigation position", () => {
    const html = render("company");
    expect(html).toContain('aria-label="Company sections"');
    for (const label of ["General", "Units", "Quotation", "Portal"]) {
      expect(html).toContain(`>${label}</button>`);
    }
    const description = html.indexOf("How the company appears");
    const companyBar = html.indexOf('aria-label="Company sections"');
    expect(description).toBeGreaterThan(-1);
    expect(companyBar).toBeGreaterThan(description);
    expect(html).toContain('id="company-panel-general"');
    expect(html).toContain('aria-labelledby="company-tab-general"');
  });

  it("does not leave the Admin tab ids orphaned on any section", () => {
    for (const tab of ADMIN_TABS) {
      const html = render(tab.id);
      expect(html).not.toMatch(/aria-labelledby="admin-tab-/);
      expect(html).not.toMatch(/id="admin-panel-/);
    }
  });
});
