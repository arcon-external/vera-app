import { describe, expect, it } from "vitest";
import {
  ALLOWED_LOGO_MIMES,
  MAX_COMPANY_NAME_CHARS,
  MAX_LOGO_BYTES,
  MIN_PASSWORD_CHARS,
  ONBOARDING_CURRENCIES,
  validateCreateCompanyForm,
  validateOnboardingLogo,
} from "./onboarding";
import type { CreateCompanyFormValues } from "./onboarding";

const VALID_FORM: CreateCompanyFormValues = {
  creationKey: "vck_test_key",
  companyName: "PT Nusantara Teknik Mandiri",
  address: "Batam Centre, Kepulauan Riau",
  currency: "IDR",
  adminDisplayName: "Ayu Pratama",
  adminEmail: "ayu@company.co.id",
  password: "correct-horse-battery",
  confirmPassword: "correct-horse-battery",
};

function form(overrides: Partial<CreateCompanyFormValues>): CreateCompanyFormValues {
  return { ...VALID_FORM, ...overrides };
}

describe("onboarding constants", () => {
  it("caps logos at 512 KB and accepts the four image formats", () => {
    expect(MAX_LOGO_BYTES).toBe(512 * 1024);
    expect([...ALLOWED_LOGO_MIMES]).toEqual([
      "image/png",
      "image/jpeg",
      "image/gif",
      "image/webp",
    ]);
  });

  it("curates currencies starting with IDR", () => {
    expect(ONBOARDING_CURRENCIES.map((option) => option.code)).toEqual([
      "IDR",
      "USD",
      "SGD",
      "EUR",
      "GBP",
      "JPY",
    ]);
    expect(ONBOARDING_CURRENCIES.map((option) => option.label)).toEqual([
      "IDR (Rp)",
      "USD ($)",
      "SGD (S$)",
      "EUR (€)",
      "GBP (£)",
      "JPY (¥)",
    ]);
  });
});

describe("validateOnboardingLogo", () => {
  it("accepts each allowed mime at the size limit", () => {
    for (const mime of ALLOWED_LOGO_MIMES) {
      expect(validateOnboardingLogo(MAX_LOGO_BYTES, mime)).toBeNull();
      expect(validateOnboardingLogo(1, mime)).toBeNull();
    }
  });

  it("rejects logos over 512 KB", () => {
    expect(validateOnboardingLogo(MAX_LOGO_BYTES + 1, "image/png")).not.toBeNull();
  });

  it("rejects unsupported mimes", () => {
    expect(validateOnboardingLogo(1024, "image/svg+xml")).not.toBeNull();
    expect(validateOnboardingLogo(1024, "application/pdf")).not.toBeNull();
    expect(validateOnboardingLogo(1024, "")).not.toBeNull();
  });
});

describe("validateCreateCompanyForm", () => {
  it("accepts a complete form", () => {
    expect(validateCreateCompanyForm(VALID_FORM)).toBeNull();
  });

  it("requires a creation key", () => {
    expect(validateCreateCompanyForm(form({ creationKey: "" }))).not.toBeNull();
    expect(validateCreateCompanyForm(form({ creationKey: "   " }))).not.toBeNull();
  });

  it("requires a company name up to 160 characters", () => {
    expect(validateCreateCompanyForm(form({ companyName: "  " }))).not.toBeNull();
    expect(
      validateCreateCompanyForm(
        form({ companyName: "a".repeat(MAX_COMPANY_NAME_CHARS) })
      )
    ).toBeNull();
    expect(
      validateCreateCompanyForm(
        form({ companyName: "a".repeat(MAX_COMPANY_NAME_CHARS + 1) })
      )
    ).not.toBeNull();
    expect(
      validateCreateCompanyForm(
        form({ companyName: "é".repeat(MAX_COMPANY_NAME_CHARS) })
      )
    ).toBeNull();
    expect(
      validateCreateCompanyForm(
        form({ companyName: "é".repeat(MAX_COMPANY_NAME_CHARS + 1) })
      )
    ).not.toBeNull();
  });

  it("requires a display name", () => {
    expect(validateCreateCompanyForm(form({ adminDisplayName: "" }))).not.toBeNull();
    expect(validateCreateCompanyForm(form({ adminDisplayName: "   " }))).not.toBeNull();
  });

  it("requires a plausible email address", () => {
    expect(validateCreateCompanyForm(form({ adminEmail: "" }))).not.toBeNull();
    expect(validateCreateCompanyForm(form({ adminEmail: "not-an-email" }))).not.toBeNull();
    expect(validateCreateCompanyForm(form({ adminEmail: "a@b" }))).not.toBeNull();
    expect(validateCreateCompanyForm(form({ adminEmail: "a b@c.co" }))).not.toBeNull();
    expect(validateCreateCompanyForm(form({ adminEmail: "ayu@company.co.id" }))).toBeNull();
  });

  it("requires a password of at least 10 characters", () => {
    const short = "a".repeat(MIN_PASSWORD_CHARS - 1);
    expect(validateCreateCompanyForm(form({ password: short, confirmPassword: short }))).not.toBeNull();
    const exact = "a".repeat(MIN_PASSWORD_CHARS);
    expect(validateCreateCompanyForm(form({ password: exact, confirmPassword: exact }))).toBeNull();
  });

  it("requires the password confirmation to match", () => {
    expect(
      validateCreateCompanyForm(form({ confirmPassword: "different-password" }))
    ).not.toBeNull();
  });
});
