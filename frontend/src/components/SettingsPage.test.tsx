import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_THEME } from "../company";
import {
  COMPANY_TABS,
  COMPANY_TAB_SAVES,
  companyTabDirty,
  errorMessage,
  generalFingerprint,
  labelsFingerprint,
  portalThemeFingerprint,
  quotationThemeFingerprint,
  saveGeneralTab,
  savePortalTab,
  saveQuotationTab,
  saveUnitsTab,
  tabSwitchGuard,
  unitsFingerprint,
} from "../companySaves";
import { ToastProvider } from "../toast";
import {
  companySaveDeps,
  CompanyExportCard,
  CompanyProfileCard,
  DeleteCompanyCard,
} from "./SettingsPage";
import { CompanyPortalTab } from "./CompanyPortalTab";
import { CompanyQuotationTab } from "./CompanyQuotationTab";
import { tabId, tabPanelId } from "./TabBar";

const SERVED = [
  { Key: "docTitle", Value: "PROPOSAL", Default: "QUOTATION", MaxLength: 24, Terms: false },
  {
    Key: "termsPayment",
    Value: "1. Payment terms agreed for this quotation is {payment} days.",
    Default: "1. Payment terms agreed for this quotation is {payment} days.",
    MaxLength: 300,
    Terms: true,
  },
];

function render(): string {
  return renderToString(
    <ToastProvider>
      <CompanyProfileCard />
    </ToastProvider>
  );
}

function buttons(html: string): string[] {
  return html.split("<button").slice(1);
}

function tabs(html: string): string[] {
  return buttons(html).filter((segment) => segment.includes('role="tab"'));
}

describe("CompanyProfileCard sub-tabs", () => {
  it("renders four sub-tabs labelled General, Units, Quotation and Portal, each role=tab", () => {
    const html = render();
    const found = tabs(html);
    expect(found).toHaveLength(4);
    for (const label of ["General", "Units", "Quotation", "Portal"]) {
      expect(
        found.find((segment) => segment.includes(`>${label}</button>`)),
        `expected a tab labelled ${label} in: ${html}`
      ).toBeDefined();
    }
    expect(
      found.find((segment) => segment.includes(">Template</button>")),
      "the Template sub-tab was merged into Quotation and must be gone"
    ).toBeUndefined();
  });

  it("marks exactly one tab selected, and it is General on first render", () => {
    const html = render();
    expect(html.split('aria-selected="true"').length - 1).toBe(1);
    const general = tabs(html).find((segment) => segment.includes(">General</button>"));
    expect(general).toBeDefined();
    expect(general).toContain('aria-selected="true"');
    for (const label of ["Quotation", "Portal"]) {
      const button = tabs(html).find((segment) => segment.includes(`>${label}</button>`));
      expect(button).toBeDefined();
      expect(button).toContain('aria-selected="false"');
    }
  });

  it("labels the tablist Company sections and wires tab ids through tabId/tabPanelId", () => {
    const html = render();
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Company sections"');
    for (const id of COMPANY_TABS) {
      const button = tabs(html).find((segment) =>
        segment.includes(`>${COMPANY_TAB_SAVES[id].label}</button>`)
      );
      expect(button).toBeDefined();
      expect(button).toContain(`id="${tabId("company", id)}"`);
      expect(button).toContain(`aria-controls="${tabPanelId("company", id)}"`);
    }
  });

  it("renders a real tabpanel for the active tab, not a decorative one", () => {
    const html = render();
    const general = tabs(html).find((segment) => segment.includes(">General</button>"));
    expect(general).toContain(`aria-controls="${tabPanelId("company", "general")}"`);
    expect(html).toContain('role="tabpanel"');
    expect(html).toContain(`id="${tabPanelId("company", "general")}"`);
    expect(html).toContain(`aria-labelledby="${tabId("company", "general")}"`);
  });
});

describe("the retired shared form and footer save", () => {
  it("renders no form root, no submit button and no footer save", () => {
    const html = render();
    expect(html).not.toContain("<form");
    expect(html).not.toContain("</form>");
    expect(html).not.toContain('type="submit"');
    expect(html).not.toContain(">Save company profile</button>");
    expect(buttons(html).filter((segment) => segment.includes(">Save"))).toHaveLength(0);
  });

  it("shows the loading skeleton inside the tabpanel, with no save button to press early", () => {
    const html = render();
    expect(html).toContain('aria-label="Loading company profile"');
    expect(html).not.toContain(COMPANY_TAB_SAVES.general.button);
    expect(html).not.toContain(COMPANY_TAB_SAVES.units.button);
    expect(html).not.toContain(COMPANY_TAB_SAVES.quotation.button);
    expect(html).not.toContain(COMPANY_TAB_SAVES.portal.button);
  });
});

describe("the merged Quotation tab", () => {
  function renderTab(): string {
    return renderToString(
      <CompanyQuotationTab
        labels={SERVED}
        theme={DEFAULT_THEME}
        refreshKey={0}
        wordingStatus="saved"
        tabStatus="saved"
        labelsError={null}
        labelsNotice={null}
        themeError={null}
        invalid={null}
        busy={false}
        onLabelChange={() => undefined}
        onThemeChange={() => undefined}
        onSave={() => undefined}
        onFieldBlur={() => undefined}
        onFieldEnter={() => undefined}
      />
    );
  }

  it("stacks the document, the colours, the wording, the save row and the two notes", () => {
    const html = renderTab();
    const preview = html.indexOf('aria-label="Loading template preview"');
    const colours = html.indexOf("Quotation colors");
    const wording = html.indexOf("Document wording");
    const saveRow = html.indexOf(`>${COMPANY_TAB_SAVES.quotation.button}</button>`);
    const fixedColours = html.indexOf("These four colours paint the whole document.");
    const draftNote = html.indexOf("The preview above shows the draft");
    expect(preview).toBeGreaterThan(-1);
    expect(colours).toBeGreaterThan(preview);
    expect(wording).toBeGreaterThan(colours);
    expect(saveRow).toBeGreaterThan(wording);
    expect(fixedColours).toBeGreaterThan(saveRow);
    expect(draftNote).toBeGreaterThan(fixedColours);
    expect(html).not.toContain("<iframe");
  });

  it("names its own save button, and only that one", () => {
    const html = renderTab();
    expect(html).toContain(`>${COMPANY_TAB_SAVES.quotation.button}</button>`);
    expect(html.split(`>${COMPANY_TAB_SAVES.quotation.button}</button>`).length - 1).toBe(1);
    expect(html).not.toContain(`>${COMPANY_TAB_SAVES.general.button}</button>`);
    expect(html).not.toContain(`>${COMPANY_TAB_SAVES.portal.button}</button>`);
  });

  it("describes the save model truthfully: no autosave, one button, the draft in the preview", () => {
    const html = renderTab();
    expect(html).toContain(
      "The wording and the four colours save together with this button."
    );
    expect(html).not.toContain("saves automatically");
    expect(html).not.toContain("Wording above saves automatically");
    expect(html).not.toContain("Save company profile");
    expect(html).toContain("The white page and the green discount row stay fixed");
    expect(html).toContain("before either is saved");
    expect(html).toContain("never while you type");
  });

  it("still carries the wording inputs and the four quotation colours", () => {
    const html = renderTab();
    expect(html).toContain('aria-label="Document wording: QUOTATION"');
    expect(html).toContain(`aria-label="Reset QUOTATION to the built-in wording"`);
    expect(html).toContain('aria-label="Quotation Deep hex value"');
    expect(html).toContain('aria-label="Quotation Ink hex value"');
  });

  it("disables the save row and says why when a wording value would be refused", () => {
    const html = renderToString(
      <CompanyQuotationTab
        labels={[{ ...SERVED[0], Value: "{{.DocTitle}}" }]}
        theme={DEFAULT_THEME}
        refreshKey={0}
        wordingStatus="dirty"
        tabStatus="dirty"
        labelsError={null}
        labelsNotice={null}
        themeError={null}
        invalid="One field is highlighted below and must be fixed before anything saves."
        busy={false}
        onLabelChange={() => undefined}
        onThemeChange={() => undefined}
        onSave={() => undefined}
        onFieldBlur={() => undefined}
        onFieldEnter={() => undefined}
      />
    );
    const save = buttons(html).find((segment) =>
      segment.includes(`>${COMPANY_TAB_SAVES.quotation.button}</button>`)
    );
    expect(save).toBeDefined();
    expect(save).toContain('disabled=""');
    expect(html).toContain("must be fixed before anything saves");
  });

  it("refuses an incomplete colour hex before the store has to", () => {
    const html = renderToString(
      <CompanyQuotationTab
        labels={SERVED}
        theme={{ ...DEFAULT_THEME, qAccent: "#284AF" }}
        refreshKey={0}
        wordingStatus="saved"
        tabStatus="dirty"
        labelsError={null}
        labelsNotice={null}
        themeError={null}
        invalid={null}
        busy={false}
        onLabelChange={() => undefined}
        onThemeChange={() => undefined}
        onSave={() => undefined}
        onFieldBlur={() => undefined}
        onFieldEnter={() => undefined}
      />
    );
    expect(html).toContain("The Quotation Accent colour is not a complete hex. Fix it before saving.");
    expect(
      buttons(html).find((segment) =>
        segment.includes(`>${COMPANY_TAB_SAVES.quotation.button}</button>`)
      )
    ).toContain('disabled=""');
  });
});

describe("the Portal tab", () => {
  function renderTab(): string {
    return renderToString(
      <CompanyPortalTab
        theme={DEFAULT_THEME}
        onChange={() => undefined}
        status="saved"
        busy={false}
        error={null}
        onSave={() => undefined}
      />
    );
  }

  it("stacks the page, the colours, the save row and the fixed-colour sentence", () => {
    const html = renderTab();
    const preview = html.indexOf('aria-label="Loading portal preview"');
    const colours = html.indexOf("Portal colors");
    const saveRow = html.indexOf(`>${COMPANY_TAB_SAVES.portal.button}</button>`);
    const fixed = html.indexOf("These four colours paint the page around the verdict.");
    expect(preview).toBeGreaterThan(-1);
    expect(colours).toBeGreaterThan(preview);
    expect(saveRow).toBeGreaterThan(colours);
    expect(fixed).toBeGreaterThan(saveRow);
    expect(html).toContain("green valid, amber superseded, red mismatch, grey not-found");
  });

  it("names the Portal save and not the profile save it used to ride", () => {
    const html = renderTab();
    expect(html).toContain(`>${COMPANY_TAB_SAVES.portal.button}</button>`);
    expect(html).not.toContain("Save company profile");
    expect(html).not.toContain("saves automatically");
  });
});

describe("the tab-switch guard", () => {
  const clean = {
    general: false,
    units: false,
    quotation: false,
    portal: false,
  };

  it("blocks a switch out of a dirty tab and names the tab and its button", () => {
    const message = tabSwitchGuard("quotation", { ...clean, quotation: true }, "portal");
    expect(message).toBe(
      "The Quotation tab has unsaved changes. Save them with “Save wording and colours” before switching tabs."
    );
    expect(companyTabDirty("quotation", dirtyDraft(), savedAll())).toBe(true);
  });

  it("lets a clean tab switch, and never blocks re-selecting the current tab", () => {
    expect(tabSwitchGuard("general", { ...clean }, "quotation")).toBeNull();
    expect(tabSwitchGuard("quotation", { ...clean, quotation: true }, "quotation")).toBeNull();
  });
});

function dirtyDraft() {
  return {
    form: { legalName: "PT Arcon Penta Persada", address: "Jl. Merdeka 1" },
    extras: {
      phone: "+62-21-5550192",
      email: "admin@arconpentapersada.co.id",
      taxId: "01.234.567.8-901.234",
      currency: "IDR",
      canonicalUoM: "Lot",
    },
    units: [
      { value: "Lot", label: "Lot" },
      { value: "m2", label: "m²" },
    ],
    labels: SERVED.map((entry) => ({ ...entry, Value: `${entry.Value} edited` })),
    theme: DEFAULT_THEME,
  };
}

function savedAll() {
  const base = dirtyDraft();
  return {
    general: generalFingerprint(base.form, base.extras),
    units: unitsFingerprint(base.units, base.extras.canonicalUoM),
    labels: labelsFingerprint(SERVED),
    quotationTheme: quotationThemeFingerprint(base.theme),
    portalTheme: portalThemeFingerprint(base.theme),
  };
}

describe("the page's save wiring answers one endpoint per tab", () => {
  it("sends the General tab's six columns through UpdateCompanyGeneral", async () => {
    const deps = companySaveDeps();
    const result = await saveGeneralTab(
      { legalName: "PT Arcon Penta Persada", address: "Jl. Merdeka 1" },
      {
        phone: "+62-21-5550192",
        email: "admin@arconpentapersada.co.id",
        taxId: "01.234.567.8-901.234",
        currency: "USD",
        canonicalUoM: "Lot",
      },
      deps
    );
    expect(mocked.updateGeneral).toHaveBeenCalledWith(
      "PT Arcon Penta Persada",
      "Jl. Merdeka 1",
      "+62-21-5550192",
      "admin@arconpentapersada.co.id",
      "01.234.567.8-901.234",
      "USD"
    );
    expect(mocked.updateQuotationTheme).not.toHaveBeenCalled();
    expect(mocked.updatePortalTheme).not.toHaveBeenCalled();
    expect(mocked.updateUnits).not.toHaveBeenCalled();
    expect(mocked.updateLabels).not.toHaveBeenCalled();
    expect(result.saved).toBe(true);
    expect(mocked.refreshIdentity).toHaveBeenCalledTimes(1);
  });

  it("sends the list and the canonical through UpdateCompanyUnits", async () => {
    const deps = companySaveDeps();
    await saveUnitsTab([{ value: "Lot", label: "Lot" }], "Lot", deps);
    expect(mocked.updateUnits).toHaveBeenCalledWith(
      [expect.objectContaining({ Value: "Lot", Label: "Lot" })],
      "Lot"
    );
    expect(mocked.updateGeneral).not.toHaveBeenCalled();
  });

  it("sends the wording through UpdateCompanyLabels and the colours through UpdateQuotationTheme", async () => {
    const deps = companySaveDeps();
    await saveQuotationTab(
      {
        labels: SERVED,
        labelsDirty: true,
        theme: DEFAULT_THEME,
        themeDirty: true,
      },
      deps
    );
    expect(mocked.updateLabels).toHaveBeenCalledWith([
      expect.objectContaining({ Key: "docTitle", Value: "PROPOSAL" }),
      expect.objectContaining({ Key: "termsPayment" }),
    ]);
    expect(mocked.updateQuotationTheme).toHaveBeenCalledWith(
      "#1A237E",
      "#284AF3",
      "#D6E4FF",
      "#1a1a1a"
    );
    expect(mocked.updatePortalTheme).not.toHaveBeenCalled();
    expect(mocked.updateGeneral).not.toHaveBeenCalled();
  });

  it("sends the portal's four colours through UpdatePortalTheme", async () => {
    const deps = companySaveDeps();
    await savePortalTab(DEFAULT_THEME, deps);
    expect(mocked.updatePortalTheme).toHaveBeenCalledWith(
      "#1A237E",
      "#284AF3",
      "#D6E4FF",
      "#1a1a1a"
    );
    expect(mocked.updateQuotationTheme).not.toHaveBeenCalled();
    expect(mocked.updateLabels).not.toHaveBeenCalled();
  });
});

const mocked = vi.hoisted(() => ({
  updateGeneral: vi.fn(async () => ({})),
  updateUnits: vi.fn(async () => []),
  updateLabels: vi.fn(async () => []),
  updateQuotationTheme: vi.fn(async () => ({})),
  updatePortalTheme: vi.fn(async () => ({})),
  refreshIdentity: vi.fn(async () => {}),
  updateProfile: vi.fn(async () => ({})),
}));

vi.mock("@backend/backend/AdminAPI", () => ({
  ClearCompanyLogo: vi.fn(async () => {}),
  DeleteCompany: vi.fn(async () => ({
    Deleted: true,
    OrganizationID: "",
    OrganizationName: "",
    StorageWarning: "",
  })),
  ExportCompanyData: vi.fn(async () => ""),
  GetCompanyLabels: vi.fn(async () => []),
  GetCompanyLogo: vi.fn(async () => ({})),
  GetCompanyProfile: vi.fn(async () => ({})),
  GetCompanyUnits: vi.fn(async () => []),
  GetCurrencyCatalogue: vi.fn(async () => []),
  SetCompanyLogo: vi.fn(async () => {}),
  SetUserEmail: vi.fn(async () => ({})),
  UpdateCompanyGeneral: mocked.updateGeneral,
  UpdateCompanyUnits: mocked.updateUnits,
  UpdateCompanyLabels: mocked.updateLabels,
  UpdateCompanyProfile: mocked.updateProfile,
  UpdatePortalTheme: mocked.updatePortalTheme,
  UpdateQuotationTheme: mocked.updateQuotationTheme,
}));

vi.mock("@backend/backend/Quotation", () => ({
  PickDirectory: vi.fn(async () => ""),
  RefreshCompanyIdentity: mocked.refreshIdentity,
}));

describe("the page hands every save the identity refresh", () => {
  it("refreshes once per landed save, and never after a refusal", async () => {
    const deps = companySaveDeps();
    await saveGeneralTab(
      { legalName: "PT Arcon", address: "" },
      {
        phone: "",
        email: "",
        taxId: "",
        currency: "IDR",
        canonicalUoM: "Lot",
      },
      deps
    );
    expect(mocked.refreshIdentity).toHaveBeenCalledTimes(1);

    mocked.refreshIdentity.mockClear();
    mocked.updateGeneral.mockImplementationOnce(async () => {
      throw new Error("company legal name is required");
    });
    const refused = await saveGeneralTab(
      { legalName: "", address: "" },
      { phone: "", email: "", taxId: "", currency: "IDR", canonicalUoM: "" },
      deps
    );
    expect(refused.saved).toBe(false);
    expect(mocked.refreshIdentity).not.toHaveBeenCalled();
    expect(errorMessage(refused.error, "fallback")).toBe("company legal name is required");
  });
});

describe("company data export and deletion cards", () => {
  it("renders the export card and the protected delete card", () => {
    const html = renderToString(
      <ToastProvider>
        <CompanyExportCard />
        <DeleteCompanyCard companyName="PT Arcon" />
      </ToastProvider>
    );
    expect(html).toContain("Company data export");
    expect(html).toContain("Export company data");
    expect(html).toContain("Delete company data");
    expect(html).toContain("Type PT Arcon to confirm");
    expect(html).toContain('type="password"');
    expect(html).toContain('autoComplete="current-password"');
  });

  it("keeps the delete button disabled when the company name is omitted or empty", () => {
    for (const card of [
      <DeleteCompanyCard />,
      <DeleteCompanyCard companyName="" />,
    ]) {
      const html = renderToString(<ToastProvider>{card}</ToastProvider>);
      const deleteButton = buttons(html).find((segment) =>
        segment.includes(">Delete company data</button>")
      );
      expect(deleteButton).toBeDefined();
      expect(deleteButton).toContain(" disabled=");
    }
  });
});
