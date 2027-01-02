export type CompanyForm = {
  legalName: string;
  address: string;
};

export type StoredCompanyExtras = {
  phone: string;
  email: string;
  taxId: string;
  currency: string;
  canonicalUoM: string;
  approvalRequired?: boolean;
};

export type CompanyTheme = {
  qDeep: string;
  qAccent: string;
  qSoft: string;
  qInk: string;
  pDeep: string;
  pAccent: string;
  pSoft: string;
  pInk: string;
};

export const EMPTY_THEME: CompanyTheme = {
  qDeep: "",
  qAccent: "",
  qSoft: "",
  qInk: "",
  pDeep: "",
  pAccent: "",
  pSoft: "",
  pInk: "",
};

export const DEFAULT_THEME: CompanyTheme = {
  qDeep: "#1A237E",
  qAccent: "#284AF3",
  qSoft: "#D6E4FF",
  qInk: "#1a1a1a",
  pDeep: "#1A237E",
  pAccent: "#284AF3",
  pSoft: "#D6E4FF",
  pInk: "#1a1a1a",
};

export const THEME_FIELDS: {
  key: keyof CompanyTheme;
  section: "Quotation" | "Portal";
  label: string;
  hint: string;
}[] = [
  { key: "qDeep", section: "Quotation", label: "Deep", hint: "Headings, table headers, subject label, buttons, top ribbon on quotations" },
  { key: "qAccent", section: "Quotation", label: "Accent", hint: "Company name, links and highlights on quotations" },
  { key: "qSoft", section: "Quotation", label: "Soft", hint: "Card and section backgrounds on quotations" },
  { key: "qInk", section: "Quotation", label: "Ink", hint: "Body text on quotations" },
  { key: "pDeep", section: "Portal", label: "Deep", hint: "Ribbon, headings, buttons and eyebrow on the verification page" },
  { key: "pAccent", section: "Portal", label: "Accent", hint: "Issuer name, links and button hover on the verification page" },
  { key: "pSoft", section: "Portal", label: "Soft", hint: "Lookup panel, page gradient, field dividers and sheet outline on the verification page" },
  { key: "pInk", section: "Portal", label: "Ink", hint: "Body text on the verification page" },
];

export type CompanyProfileLike = {
  LegalName?: string | null; Address?: string | null;
  Phone?: string | null; Email?: string | null; TaxID?: string | null;
  Currency?: string | null; CanonicalUoM?: string | null;
  ThemeQDeep?: string | null; ThemeQAccent?: string | null;
  ThemeQSoft?: string | null; ThemeQInk?: string | null;
  ThemePDeep?: string | null; ThemePAccent?: string | null;
  ThemePSoft?: string | null; ThemePInk?: string | null;
  approvalRequired?: boolean | null;
};

export function formFromProfile(profile: CompanyProfileLike): CompanyForm {
  return {
    legalName: profile.LegalName ?? "",
    address: profile.Address ?? "",
  };
}

export function extrasFromProfile(profile: CompanyProfileLike): StoredCompanyExtras {
  const approvalRequired = profile.approvalRequired;
  return {
    phone: profile.Phone ?? "",
    email: profile.Email ?? "",
    taxId: profile.TaxID ?? "",
    currency: profile.Currency ?? "",
    canonicalUoM: profile.CanonicalUoM ?? "",
    ...(approvalRequired !== undefined && approvalRequired !== null
      ? { approvalRequired }
      : {}),
  };
}

export function themeFromProfile(profile: CompanyProfileLike): CompanyTheme {
  return {
    qDeep: profile.ThemeQDeep ?? "",
    qAccent: profile.ThemeQAccent ?? "",
    qSoft: profile.ThemeQSoft ?? "",
    qInk: profile.ThemeQInk ?? "",
    pDeep: profile.ThemePDeep ?? "",
    pAccent: profile.ThemePAccent ?? "",
    pSoft: profile.ThemePSoft ?? "",
    pInk: profile.ThemePInk ?? "",
  };
}

export function isCompleteHex(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}
