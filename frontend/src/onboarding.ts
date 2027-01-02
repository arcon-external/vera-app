export const MAX_LOGO_BYTES = 512 * 1024;

export const ALLOWED_LOGO_MIMES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;

export const ONBOARDING_CURRENCIES = [
  { code: "IDR", label: "IDR (Rp)" },
  { code: "USD", label: "USD ($)" },
  { code: "SGD", label: "SGD (S$)" },
  { code: "EUR", label: "EUR (€)" },
  { code: "GBP", label: "GBP (£)" },
  { code: "JPY", label: "JPY (¥)" },
] as const;

export const MAX_COMPANY_NAME_CHARS = 160;
export const MIN_PASSWORD_CHARS = 10;

export interface CreateCompanyFormValues {
  creationKey: string;
  companyName: string;
  address?: string;
  currency?: string;
  adminDisplayName: string;
  adminEmail: string;
  password: string;
  confirmPassword: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateOnboardingLogo(
  size: number,
  mime: string
): string | null {
  if (size > MAX_LOGO_BYTES) {
    return "Logo must be 512 KB or smaller.";
  }
  if (!ALLOWED_LOGO_MIMES.some((allowed) => allowed === mime)) {
    return "Logo must be PNG, JPEG, GIF, or WebP.";
  }
  return null;
}

export function validateCreateCompanyForm(
  form: CreateCompanyFormValues
): string | null {
  if (form.creationKey.trim() === "") {
    return "Enter your company creation key.";
  }
  const companyName = form.companyName.trim();
  if (companyName === "") {
    return "Enter your company's legal name.";
  }
  if (Array.from(companyName).length > MAX_COMPANY_NAME_CHARS) {
    return `Company name must be ${MAX_COMPANY_NAME_CHARS} characters or fewer.`;
  }
  if (form.adminDisplayName.trim() === "") {
    return "Enter the first admin's full name.";
  }
  const email = form.adminEmail.trim();
  if (email === "" || !EMAIL_PATTERN.test(email)) {
    return "Enter a valid work email address.";
  }
  if (form.password.length < MIN_PASSWORD_CHARS) {
    return `Choose a password of at least ${MIN_PASSWORD_CHARS} characters.`;
  }
  if (form.password !== form.confirmPassword) {
    return "The two passwords don't match.";
  }
  return null;
}
