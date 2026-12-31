import type { JSX } from "react";
import type { CompanyTheme } from "../company";
import type { CompanyLabelEntry } from "../companyLabels";
import { COMPANY_TAB_SAVES } from "../companySaves";
import { CompanyTemplatePanel } from "./CompanyTemplatePanel";
import { CompanyThemePanel } from "./CompanyThemePanel";
import { TemplatePreviewPanel, templatePreviewColorError } from "./TemplatePreviewPanel";
import { SaveRow, type SaveState } from "./ui";

export function CompanyQuotationTab(props: {
  labels: CompanyLabelEntry[] | null;
  theme: CompanyTheme;
  refreshKey: number;
  wordingStatus: SaveState;
  tabStatus: SaveState;
  labelsError: string | null;
  labelsNotice: string | null;
  themeError: string | null;
  invalid: string | null;
  busy: boolean;
  onLabelChange: (key: string, value: string) => void;
  onThemeChange: (key: keyof CompanyTheme, next: string) => void;
  onSave: () => void;
  onFieldBlur: () => void;
  onFieldEnter: (event: React.KeyboardEvent) => void;
}): JSX.Element {
  const {
    labels,
    theme,
    refreshKey,
    wordingStatus,
    tabStatus,
    labelsError,
    labelsNotice,
    themeError,
    invalid,
    busy,
    onLabelChange,
    onThemeChange,
    onSave,
    onFieldBlur,
    onFieldEnter,
  } = props;
  const badHex = templatePreviewColorError(theme);
  const colourRefusal =
    badHex === null ? null : `The Quotation ${badHex} colour is not a complete hex. Fix it before saving.`;
  const refusal = invalid ?? colourRefusal;
  return (
    <div className="grid gap-6">
      <TemplatePreviewPanel labels={labels} theme={theme} refreshKey={refreshKey} />
      <div className="grid gap-6" onBlurCapture={onFieldBlur} onKeyDownCapture={onFieldEnter}>
        <CompanyThemePanel section="Quotation" theme={theme} onChange={onThemeChange} />
        <CompanyTemplatePanel
          labels={labels}
          saveState={wordingStatus}
          error={labelsError}
          notice={labelsNotice}
          onChange={onLabelChange}
        />
      </div>
      <SaveRow
        label={COMPANY_TAB_SAVES.quotation.button}
        busyLabel={COMPANY_TAB_SAVES.quotation.busy}
        busy={busy}
        state={tabStatus}
        onSave={onSave}
        invalid={refusal}
        error={themeError}
        hint="The wording and the four colours save together with this button. The preview above shows both before you save."
      />
      <p className="max-w-2xl text-caption leading-relaxed text-ink-400">
        These four colours paint the whole document. The white page and the
        green discount row stay fixed, so no rebrand can wash out the paper or
        turn a discount into a warning.
      </p>
      <p className="max-w-2xl text-caption leading-relaxed text-ink-400">
        The preview above shows the draft, wording and colours together,
        before either is saved.
      </p>
    </div>
  );
}
