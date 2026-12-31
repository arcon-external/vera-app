import { useRef } from "react";
import type { JSX } from "react";
import type { CompanyForm } from "../company";
import { normalizeCurrencyCode } from "../drafts";
import type { CurrencyInfo } from "../format";
import { COMPANY_TAB_SAVES } from "../companySaves";
import { Button, Card, SaveRow, SectionHeading, fieldClass } from "./ui";
import type { SaveState } from "./ui";

const currencyChevronStyle = {
  backgroundImage:
    "url(\"data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23767469' stroke-width='2' stroke-linecap='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
} as const;

export function CompanyGeneralPanel(props: {
  form: CompanyForm;
  onFieldChange: (field: keyof CompanyForm, value: string) => void;
  logoPreview: string | null;
  hasLogo: boolean;
  logoBusy: boolean;
  logoMeta: string | null;
  onPickLogo: (file: File | undefined) => void;
  onRemoveLogo: () => void;
  currency: string;
  catalogue: CurrencyInfo[] | null;
  onCurrencyChange: (code: string) => void;
  status: SaveState;
  busy: boolean;
  error: string | null;
  disabled?: boolean;
  onSave: () => void;
}): JSX.Element {
  const { form, onFieldChange, logoPreview, hasLogo, logoBusy, logoMeta, onPickLogo, onRemoveLogo, currency, catalogue, onCurrencyChange, status, busy, error, disabled, onSave } = props;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const displayCode = normalizeCurrencyCode(currency);
  const nameRefusal = form.legalName.trim() === "" ? "The legal name is required." : null;
  return (
    <div className="grid items-stretch gap-6 lg:grid-cols-2">
      <Card className="p-5">
        <SectionHeading title="Company profile" />
        <div className="grid gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-600">Legal name</span>
            <input
              type="text"
              required
              maxLength={160}
              value={form.legalName}
              onChange={(event) => onFieldChange("legalName", event.target.value)}
              placeholder="PT Arcon Penta Persada"
              className={fieldClass}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-600">Address</span>
            <input
              type="text"
              value={form.address}
              onChange={(event) => onFieldChange("address", event.target.value)}
              placeholder="Street, city, province"
              className={fieldClass}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-600">Company currency</span>
            <select
              value={displayCode}
              disabled={catalogue === null}
              onChange={(event) => onCurrencyChange(event.target.value)}
              className={`${fieldClass} appearance-none bg-[length:10px] bg-[right_0.6rem_center] bg-no-repeat pr-7`}
              style={currencyChevronStyle}
              aria-label="Company currency"
            >
              {catalogue === null ? (
                <option value={displayCode}>{displayCode}</option>
              ) : (
                catalogue.map((entry) => (
                  <option key={entry.code} value={entry.code}>
                    {entry.code} ({entry.symbol})
                  </option>
                ))
              )}
            </select>
          </label>
          <SaveRow
            label={COMPANY_TAB_SAVES.general.button}
            busyLabel={COMPANY_TAB_SAVES.general.busy}
            busy={busy}
            state={status}
            onSave={onSave}
            invalid={nameRefusal}
            error={error}
            disabled={disabled}
          />
        </div>
        <p className="mt-3 text-caption leading-relaxed text-ink-400">
          Only admins see this section. The quotation header prints this name
          and address on every new quotation. Amounts on new quotations print
          in the company currency; past revisions keep whatever printed.
        </p>
      </Card>
      <Card className="flex h-full flex-col p-5">
        <SectionHeading title="Logo" />
        <div className="flex flex-1 flex-col justify-center gap-4 sm:flex-row sm:items-start">
          <span className="flex h-28 w-44 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-rule bg-white p-2" aria-hidden="true">
            {logoPreview ? (
              <img src={logoPreview} alt="" className="h-full w-full object-contain" />
            ) : (
              <span className="px-2 text-center text-caption text-ink-400">Built-in logo</span>
            )}
          </span>
          <div className="grid flex-1 content-start gap-2">
            <p className="max-w-xl text-body text-ink-600">
              {hasLogo
                ? "Custom logo prints on new quotations and previews."
                : "Built-in logo prints on new quotations and previews."}
            </p>
            <p className="text-caption text-ink-500">
              Shows in the quotation header.
              {logoMeta ? <span className="tnum"> {logoMeta}</span> : null}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                busy={logoBusy}
              >
                {logoBusy ? "Uploading…" : hasLogo ? "Replace logo" : "Upload logo"}
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/gif,image/webp"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                disabled={logoBusy}
                onChange={(event) => {
                  onPickLogo(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
              {hasLogo ? (
                <button
                  type="button"
                  onClick={() => onRemoveLogo()}
                  disabled={logoBusy}
                  className="text-caption text-ink-400 hover:text-danger-600 hover:underline disabled:opacity-50"
                >
                  Remove
                </button>
              ) : null}
            </div>
          </div>
        </div>
        <p className="mt-3 text-caption leading-relaxed text-ink-400">
          PNG, JPEG, GIF, or WebP under 512KB. Past revisions keep whatever printed.
        </p>
      </Card>
    </div>
  );
}
