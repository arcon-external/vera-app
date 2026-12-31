import {
  companyLabelPayload,
  serializeCompanyLabels,
  type CompanyLabelEntry,
} from "./companyLabels";
import type { CompanyForm, CompanyTheme, StoredCompanyExtras } from "./company";
import type { CompanyUnitOption } from "./companyUnits";
import { errorMessage } from "./errors";

export { errorMessage };

export type CompanyTabId = "general" | "units" | "quotation" | "portal";

export const COMPANY_TABS: CompanyTabId[] = ["general", "units", "quotation", "portal"];

export const COMPANY_TAB_SAVES: Record<CompanyTabId, { label: string; button: string; busy: string }> = {
  general: { label: "General", button: "Save company details", busy: "Saving…" },
  units: { label: "Units", button: "Save units", busy: "Saving…" },
  quotation: { label: "Quotation", button: "Save wording and colours", busy: "Saving…" },
  portal: { label: "Portal", button: "Save colours", busy: "Saving…" },
};

export function generalSaveValues(
  form: CompanyForm,
  extras: StoredCompanyExtras
): {
  legalName: string;
  address: string;
  phone: string;
  email: string;
  taxID: string;
  currency: string;
} {
  return {
    legalName: form.legalName.trim(),
    address: form.address.trim(),
    phone: extras.phone,
    email: extras.email,
    taxID: extras.taxId,
    currency: extras.currency,
  };
}

export function quotationThemeValues(theme: CompanyTheme): [string, string, string, string] {
  return [theme.qDeep.trim(), theme.qAccent.trim(), theme.qSoft.trim(), theme.qInk.trim()];
}

export function portalThemeValues(theme: CompanyTheme): [string, string, string, string] {
  return [theme.pDeep.trim(), theme.pAccent.trim(), theme.pSoft.trim(), theme.pInk.trim()];
}

export type CompanyDraft = {
  form: CompanyForm;
  extras: StoredCompanyExtras;
  units: CompanyUnitOption[] | null;
  labels: CompanyLabelEntry[] | null;
  theme: CompanyTheme;
};

export type CompanyFingerprints = {
  general: string | null;
  units: string | null;
  labels: string | null;
  quotationTheme: string | null;
  portalTheme: string | null;
};

export function generalFingerprint(form: CompanyForm, extras: StoredCompanyExtras): string {
  return JSON.stringify(generalSaveValues(form, extras));
}

export function unitsFingerprint(units: CompanyUnitOption[] | null, canonicalUoM: string): string {
  if (units === null) return "";
  return JSON.stringify({
    units: units.map((unit) => ({ value: unit.value, label: unit.label })),
    canonical: canonicalUoM.trim(),
  });
}

export function labelsFingerprint(labels: CompanyLabelEntry[] | null): string {
  return labels === null ? "" : serializeCompanyLabels(labels);
}

export function quotationThemeFingerprint(theme: CompanyTheme): string {
  return quotationThemeValues(theme).join("\n");
}

export function portalThemeFingerprint(theme: CompanyTheme): string {
  return portalThemeValues(theme).join("\n");
}

export function generalDirty(draft: CompanyDraft, saved: CompanyFingerprints): boolean {
  return saved.general !== null && saved.general !== generalFingerprint(draft.form, draft.extras);
}

export function unitsDirty(draft: CompanyDraft, saved: CompanyFingerprints): boolean {
  if (draft.units === null) return false;
  return (
    saved.units !== null && saved.units !== unitsFingerprint(draft.units, draft.extras.canonicalUoM)
  );
}

export function labelsDirty(draft: CompanyDraft, saved: CompanyFingerprints): boolean {
  if (draft.labels === null) return false;
  return saved.labels !== null && saved.labels !== labelsFingerprint(draft.labels);
}

export function quotationColoursDirty(draft: CompanyDraft, saved: CompanyFingerprints): boolean {
  return (
    saved.quotationTheme !== null &&
    saved.quotationTheme !== quotationThemeFingerprint(draft.theme)
  );
}

export function portalColoursDirty(draft: CompanyDraft, saved: CompanyFingerprints): boolean {
  return (
    saved.portalTheme !== null && saved.portalTheme !== portalThemeFingerprint(draft.theme)
  );
}

export function companyTabDirty(
  tab: CompanyTabId,
  draft: CompanyDraft,
  saved: CompanyFingerprints
): boolean {
  switch (tab) {
    case "general":
      return generalDirty(draft, saved);
    case "units":
      return unitsDirty(draft, saved);
    case "quotation":
      return labelsDirty(draft, saved) || quotationColoursDirty(draft, saved);
    case "portal":
      return portalColoursDirty(draft, saved);
  }
}

export function tabSwitchGuard(
  current: CompanyTabId,
  dirty: Record<CompanyTabId, boolean>,
  requested: CompanyTabId
): string | null {
  if (requested === current || !dirty[current]) return null;
  const { label, button } = COMPANY_TAB_SAVES[current];
  return `The ${label} tab has unsaved changes. Save them with “${button}” before switching tabs.`;
}

export function quotationSaveHalves(
  labelsDirty: boolean,
  themeDirty: boolean
): ("labels" | "theme")[] {
  const halves: ("labels" | "theme")[] = [];
  if (labelsDirty) halves.push("labels");
  if (themeDirty) halves.push("theme");
  return halves;
}

export interface CompanySaveDeps {
  updateGeneral: (values: ReturnType<typeof generalSaveValues>) => Promise<unknown>;
  updateUnits: (units: CompanyUnitOption[], canonicalUoM: string) => Promise<unknown>;
  updateLabels: (rows: { Key: string; Value: string }[]) => Promise<unknown>;
  updateQuotationTheme: (deep: string, accent: string, soft: string, ink: string) => Promise<unknown>;
  updatePortalTheme: (deep: string, accent: string, soft: string, ink: string) => Promise<unknown>;
  refreshIdentity: () => Promise<unknown>;
}

export type TabSaveResult = { error: string | null; saved: boolean; refreshFailed: boolean };

async function runSave(
  write: () => Promise<unknown>,
  fallback: string,
  deps: CompanySaveDeps
): Promise<TabSaveResult> {
  try {
    await write();
  } catch (err: unknown) {
    return { error: errorMessage(err, fallback), saved: false, refreshFailed: false };
  }
  try {
    await deps.refreshIdentity();
    return { error: null, saved: true, refreshFailed: false };
  } catch {
    return { error: null, saved: true, refreshFailed: true };
  }
}

export function saveGeneralTab(
  form: CompanyForm,
  extras: StoredCompanyExtras,
  deps: CompanySaveDeps
): Promise<TabSaveResult> {
  return runSave(
    () => deps.updateGeneral(generalSaveValues(form, extras)),
    "We couldn't save the company details.",
    deps
  );
}

export function saveUnitsTab(
  units: CompanyUnitOption[],
  canonicalUoM: string,
  deps: CompanySaveDeps
): Promise<TabSaveResult> {
  return runSave(
    () => deps.updateUnits(units, canonicalUoM.trim()),
    "We couldn't save the units.",
    deps
  );
}

export function savePortalTab(theme: CompanyTheme, deps: CompanySaveDeps): Promise<TabSaveResult> {
  const [deep, accent, soft, ink] = portalThemeValues(theme);
  return runSave(
    () => deps.updatePortalTheme(deep, accent, soft, ink),
    "We couldn't save the portal colours.",
    deps
  );
}

export type QuotationSaveResult = {
  labelsError: string | null;
  themeError: string | null;
  saved: boolean;
  refreshFailed: boolean;
};

export async function saveQuotationTab(
  input: {
    labels: CompanyLabelEntry[];
    labelsDirty: boolean;
    theme: CompanyTheme;
    themeDirty: boolean;
  },
  deps: CompanySaveDeps
): Promise<QuotationSaveResult> {
  const result: QuotationSaveResult = {
    labelsError: null,
    themeError: null,
    saved: false,
    refreshFailed: false,
  };
  for (const half of quotationSaveHalves(input.labelsDirty, input.themeDirty)) {
    try {
      if (half === "labels") {
        await deps.updateLabels(companyLabelPayload(input.labels));
      } else {
        const [deep, accent, soft, ink] = quotationThemeValues(input.theme);
        await deps.updateQuotationTheme(deep, accent, soft, ink);
      }
      result.saved = true;
    } catch (err: unknown) {
      const fallback =
        half === "labels"
          ? "We couldn't save the document wording."
          : "We couldn't save the quotation colours.";
      if (half === "labels") result.labelsError = errorMessage(err, fallback);
      else result.themeError = errorMessage(err, fallback);
    }
  }
  if (!result.saved) return result;
  try {
    await deps.refreshIdentity();
  } catch {
    result.refreshFailed = true;
  }
  return result;
}
