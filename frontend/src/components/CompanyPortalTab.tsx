import type { JSX } from "react";
import type { CompanyTheme } from "../company";
import { COMPANY_TAB_SAVES } from "../companySaves";
import { CompanyThemePanel } from "./CompanyThemePanel";
import { PortalPreviewPanel } from "./PortalPreviewPanel";
import { SaveRow, type SaveState } from "./ui";

export function CompanyPortalTab(props: {
  theme: CompanyTheme;
  onChange: (key: keyof CompanyTheme, next: string) => void;
  status: SaveState;
  busy: boolean;
  error: string | null;
  onSave: () => void;
}): JSX.Element {
  const { theme, onChange, status, busy, error, onSave } = props;
  return (
    <div className="grid gap-6">
      <PortalPreviewPanel theme={theme} />
      <CompanyThemePanel section="Portal" theme={theme} onChange={onChange} />
      <SaveRow
        label={COMPANY_TAB_SAVES.portal.button}
        busyLabel={COMPANY_TAB_SAVES.portal.busy}
        busy={busy}
        state={status}
        onSave={onSave}
        error={error}
        hint="The preview above shows the four colours before you save them."
      />
      <p className="max-w-2xl text-caption leading-relaxed text-ink-400">
        These four colours paint the page around the verdict. The verdict
        colours stay fixed (green valid, amber superseded, red mismatch, grey
        not-found), so no rebrand can make one verdict look like another.
      </p>
    </div>
  );
}
