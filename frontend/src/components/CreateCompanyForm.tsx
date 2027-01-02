import { useState } from "react";
import { CreateCompany } from "@backend/backend/AuthAPI";
import type { backend } from "@backend/models";
import { errorMessage } from "../errors";
import {
  MAX_COMPANY_NAME_CHARS,
  ONBOARDING_CURRENCIES,
  validateCreateCompanyForm,
  validateOnboardingLogo,
} from "../onboarding";
import type { SignedInUser } from "./LoginPage";
import { Button, StatusBanner } from "./ui";

const inputClass =
  "w-full rounded-md border border-rule bg-white px-3 py-2.5 text-body text-ink-900 outline-hidden transition placeholder:text-ink-300 hover:border-ink-300 focus:border-accent-400 focus:ring-2 focus:ring-accent-500/20";

interface PickedLogo {
  preview: string;
  base64: string;
  mime: string;
  size: number;
}

export function CreateCompanyForm({
  onSignedIn,
}: {
  onSignedIn: (user: SignedInUser) => void;
}) {
  const [creationKey, setCreationKey] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [address, setAddress] = useState("");
  const [currency, setCurrency] = useState<string>(ONBOARDING_CURRENCIES[0].code);
  const [logo, setLogo] = useState<PickedLogo | null>(null);
  const [adminDisplayName, setAdminDisplayName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const pickLogo = async (file: File | undefined) => {
    setError("");
    if (!file) return;
    const invalid = validateOnboardingLogo(file.size, file.type);
    if (invalid !== null) {
      setError(invalid);
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("read failed"));
      reader.readAsDataURL(file);
    }).catch(() => null);
    if (dataUrl === null) {
      setError("We couldn't read that file. Choose another logo.");
      return;
    }
    const match = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(dataUrl);
    if (!match) {
      setError("We couldn't read that file. Choose another logo.");
      return;
    }
    const mimeError = validateOnboardingLogo(file.size, match[1]);
    if (mimeError !== null) {
      setError(mimeError);
      return;
    }
    setLogo({
      preview: dataUrl,
      base64: match[2],
      mime: match[1],
      size: file.size,
    });
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const validation = validateCreateCompanyForm({
      creationKey,
      companyName,
      address,
      currency,
      adminDisplayName,
      adminEmail,
      password,
      confirmPassword,
    });
    if (validation !== null) {
      setError(validation);
      return;
    }
    if (logo !== null) {
      const logoError = validateOnboardingLogo(logo.size, logo.mime);
      if (logoError !== null) {
        setError(logoError);
        return;
      }
    }
    setBusy(true);
    setError("");
    try {
      const input = {
        creationKey: creationKey.trim(),
        companyName: companyName.trim(),
        address: address.trim(),
        currency,
        logoBase64: logo?.base64 ?? "",
        logoMime: logo?.mime ?? "",
        adminEmail: adminEmail.trim(),
        adminDisplayName: adminDisplayName.trim(),
        password,
        remember,
      } as unknown as backend.CreateCompanyInput;
      const user = await CreateCompany(input);
      onSignedIn(user);
    } catch (err: unknown) {
      setError(errorMessage(err, "We couldn't create your company. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {error ? <StatusBanner tone="danger">{error}</StatusBanner> : null}
      <label className="flex flex-col gap-1.5">
        <span className="text-caption font-medium text-ink-600">
          Company creation key
        </span>
        <input
          type="text"
          autoComplete="off"
          autoFocus
          required
          value={creationKey}
          onChange={(event) => setCreationKey(event.target.value)}
          placeholder="vck_..."
          className={`${inputClass} font-mono`}
        />
      </label>
      <div className="flex flex-col gap-3">
        <p className="text-micro font-semibold uppercase tracking-[0.08em] text-ink-500">
          Company profile
        </p>
        <label className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-ink-600">
            Legal company name
          </span>
          <input
            type="text"
            autoComplete="organization"
            required
            value={companyName}
            onChange={(event) => setCompanyName(event.target.value)}
            placeholder="PT Nusantara Teknik Mandiri"
            className={inputClass}
            aria-describedby="company-name-limit"
          />
          <span id="company-name-limit" className="sr-only">
            Up to {MAX_COMPANY_NAME_CHARS} characters
          </span>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-600">
              Address (optional)
            </span>
            <input
              type="text"
              autoComplete="street-address"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              placeholder="Batam Centre, Kepulauan Riau"
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-600">
              Currency
            </span>
            <select
              value={currency}
              onChange={(event) => setCurrency(event.target.value)}
              className={inputClass}
            >
              {ONBOARDING_CURRENCIES.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex items-center gap-3 rounded-lg border border-dashed border-rule-strong bg-paper-subtle p-3">
          <span
            className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-accent-200 bg-white text-micro font-semibold text-accent-900"
            aria-hidden="true"
          >
            {logo !== null ? (
              <img src={logo.preview} alt="" className="h-full w-full object-contain" />
            ) : (
              "LOGO"
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-caption font-semibold text-ink-900">
              Company logo (optional)
            </p>
            <p className="text-caption text-ink-500">
              PNG, JPEG, GIF, or WebP up to 512 KB. You can change this later in
              Admin.
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center rounded-md px-1.5 py-0.5 text-caption font-medium text-accent-700 transition hover:bg-paper-muted hover:text-accent-900">
                {logo !== null ? "Replace logo" : "Choose logo"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    void pickLogo(file);
                  }}
                />
              </label>
              {logo !== null ? (
                <button
                  type="button"
                  onClick={() => setLogo(null)}
                  className="rounded-md px-1.5 py-0.5 text-caption text-ink-400 transition hover:text-danger-600 hover:underline"
                >
                  Remove
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <p className="text-micro font-semibold uppercase tracking-[0.08em] text-ink-500">
          First admin account
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-600">
              Full name
            </span>
            <input
              type="text"
              autoComplete="name"
              required
              value={adminDisplayName}
              onChange={(event) => setAdminDisplayName(event.target.value)}
              placeholder="Ayu Pratama"
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-600">
              Work email
            </span>
            <input
              type="email"
              autoComplete="username"
              required
              value={adminEmail}
              onChange={(event) => setAdminEmail(event.target.value)}
              placeholder="ayu@company.co.id"
              className={inputClass}
            />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-600">
              Password (min. 10 chars)
            </span>
            <input
              type="password"
              autoComplete="new-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 10 characters"
              className={inputClass}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-600">
              Confirm password
            </span>
            <input
              type="password"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Repeat the password"
              className={inputClass}
            />
          </label>
        </div>
        <label className="flex items-start gap-2.5">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded-sm border-rule accent-accent-600"
          />
          <span className="flex flex-col gap-0.5">
            <span className="text-caption font-medium text-ink-600">
              Remember me
            </span>
            <span className="text-caption text-ink-500">
              Keep me signed in on this device for 30 days.
            </span>
          </span>
        </label>
      </div>
      <Button type="submit" variant="dark" busy={busy} className="mt-1 w-full">
        {busy ? "Creating company…" : "Create company & sign in"}
      </Button>
      <p className="text-center text-caption text-ink-500">
        Need a creation key? Contact your Vera platform administrator.
      </p>
    </form>
  );
}
