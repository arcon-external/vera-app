import { EXPORT_DIR_KEY } from "../exportDir";
export { EXPORT_DIR_KEY };
import { useCallback, useEffect, useRef, useState } from "react";
import { RowActionsSettings } from "./RowActionsSettings";
import { ChangePassword, LogoutEverywhere, MyEmailChangeRequests, RequestDeletion, RequestEmailChange, UpdateProfile } from "@backend/backend/AuthAPI";
import type { backend } from "@backend/models";
import {
  ClearCompanyLogo,
  DeleteCompany,
  ExportCompanyData,
  GetCompanyLabels,
  GetCompanyLogo,
  GetCompanyProfile,
  GetCompanyUnits,
  GetCurrencyCatalogue,
  SetCompanyApprovalRequired,
  SetCompanyLogo,
  SetUserEmail,
  UpdateCompanyGeneral,
  UpdateCompanyLabels,
  UpdateCompanyUnits,
  UpdatePortalTheme,
  UpdateQuotationTheme,
} from "@backend/backend/AdminAPI";
import { PickDirectory, RefreshCompanyIdentity } from "@backend/backend/Quotation";
import { CheckForUpdates, Version } from "@backend/backend/UpdateAPI";
import {
  SHORTCUT_ACTIONS,
  bindingFromEvent,
  formatBinding,
  loadBindings,
  resetBindings,
  saveBindings,
  validateBindings,
  type ActionId,
  type Binding,
  type BindingMap,
} from "../shortcuts";
import { BrowserOpenURL } from "../../wailsjs/runtime";
import { validateCompanyUnits } from "../companyUnits";
import type { CompanyUnitOption } from "../companyUnits";
import {
  companyLabelsRefusal,
  patchCompanyLabel,
} from "../companyLabels";
import type { CompanyLabelEntry } from "../companyLabels";
import {
  COMPANY_TABS,
  COMPANY_TAB_SAVES,
  type CompanyDraft,
  type CompanyFingerprints,
  type CompanySaveDeps,
  type CompanyTabId,
  companyTabDirty,
  errorMessage,
  generalFingerprint,
  labelsDirty,
  labelsFingerprint,
  portalColoursDirty,
  portalThemeFingerprint,
  quotationColoursDirty,
  quotationThemeFingerprint,
  quotationSaveHalves,
  saveGeneralTab,
  savePortalTab,
  saveQuotationTab,
  saveUnitsTab,
  tabSwitchGuard,
  unitsFingerprint,
} from "../companySaves";
import {
  EMPTY_THEME,
  extrasFromProfile,
  formFromProfile,
  themeFromProfile,
} from "../company";
import type { CompanyForm, CompanyTheme, StoredCompanyExtras } from "../company";
import type { CurrencyInfo } from "../format";
import { useToast } from "../toast";
import { CompanyGeneralPanel } from "./CompanyGeneralPanel";
import { CompanyPortalTab } from "./CompanyPortalTab";
import { CompanyQuotationTab } from "./CompanyQuotationTab";
import { templatePreviewFingerprint, templatePreviewRefresh } from "./TemplatePreviewPanel";
import { CompanyUnitsPanel } from "./CompanyUnitsPanel";
import { TabBar, tabId, tabPanelId } from "./TabBar";
import { Badge, Button, Card, SectionHeading, StatusBanner, fieldClass } from "./ui";
import type { SaveState } from "./ui";
import type { SignedInUser } from "./LoginPage";


const REFRESH_FAILED_NOTICE =
  "Saved, but this device's quotations may keep the old copy until you sign in again.";

function claimSaved(
  setSaved: (value: string) => void,
  sent: string,
  current: string
): void {
  if (current === sent) setSaved(sent);
}

export function SettingsPage({
  isAdmin,
  user,
  onProfileChanged,
}: {
  isAdmin: boolean;
  user: SignedInUser;
  onProfileChanged: (user: SignedInUser) => void;
}) {
  const [section, setSection] = useState<"general" | "keyboard">("general");
  return (
    <section aria-labelledby="settings-heading" className="space-y-6">
      <div>
        <h1 id="settings-heading" className="text-display font-semibold text-ink-950">
          Account settings
        </h1>
        <p className="mt-1.5 max-w-3xl text-body text-ink-500">
          {section === "keyboard"
            ? "Your keyboard shortcuts. Stored on this device, editable anytime."
            : "Your own account. Company settings live on the Admin Dashboard."}
        </p>
      </div>

      <TabBar
        items={[
          { id: "general", label: "General" },
          { id: "keyboard", label: "Keyboard" },
        ]}
        active={section}
        onSelect={(id) => setSection(id as "general" | "keyboard")}
        label="Account sections"
      />

      {section === "keyboard" ? (
        <KeyboardCard />
      ) : (
        <div className="grid items-stretch gap-6 lg:grid-cols-2 xl:grid-cols-3">
          <ProfileCard user={user} onProfileChanged={onProfileChanged} />
          <EmailCard user={user} isAdmin={isAdmin} />
          <PasswordCard />
          <SessionsCard />
          <UpdateCard />
          <ExportCard />
          <div className="lg:col-span-2 xl:col-span-3">
            <DeletionCard />
          </div>
        </div>
      )}
    </section>
  );
}

function ProfileCard({
  user,
  onProfileChanged,
}: {
  user: SignedInUser;
  onProfileChanged: (user: SignedInUser) => void;
}) {
  const [displayName, setDisplayName] = useState(user.DisplayName);
  const [preview, setPreview] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<{ base64: string; mime: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { pushToast } = useToast();

  const pickFile = async (file: File | undefined) => {
    setError("");
    setPendingFile(null);
    setPreview(null);
    if (!file) return;
    if (file.size > 512 * 1024) {
      setError("That picture is over 512KB. Choose a smaller file.");
      return;
    }
    if (!["image/png", "image/jpeg", "image/gif", "image/webp"].includes(file.type)) {
      setError("Pictures must be PNG, JPEG, GIF, or WebP.");
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("read failed"));
      reader.readAsDataURL(file);
    }).catch(() => {
      setError("We couldn't read that file.");
      return null;
    });
    if (!dataUrl) return;
    const match = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(dataUrl);
    if (!match) {
      setError("We couldn't read that file.");
      return;
    }
    setPreview(dataUrl);
    setPendingFile({ base64: match[2], mime: match[1] });
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const updated = (await UpdateProfile(
        displayName.trim() === user.DisplayName ? "" : displayName.trim(),
        pendingFile?.base64 ?? "",
        pendingFile?.mime ?? "",
        false
      )) as SignedInUser;
      onProfileChanged(updated);
      setDisplayName(updated.DisplayName);
      setPendingFile(null);
      setPreview(null);
      pushToast("success", "Profile updated.");
    } catch (err: unknown) {
      const message = errorMessage(err, "We couldn't update your profile.");
      setError(message);
      pushToast("error", message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await UpdateProfile("", "", "", true);
      onProfileChanged({ ...user, AvatarURL: undefined });
      setPendingFile(null);
      setPreview(null);
      pushToast("success", "Profile picture removed.");
    } catch (err: unknown) {
      const message = errorMessage(err, "We couldn't remove your picture.");
      setError(message);
      pushToast("error", message);
    } finally {
      setBusy(false);
    }
  };

  const shown = preview ?? user.AvatarURL ?? null;

  return (
    <Card className="p-5">
      <SectionHeading title="Profile" />
      <form onSubmit={save} className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="flex flex-col items-center gap-2">
          <span className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-accent-100 text-lead font-semibold text-accent-800" aria-hidden="true">
            {shown ? (
              <img src={shown} alt="" className="h-full w-full object-cover" />
            ) : (
              user.DisplayName.slice(0, 2).toUpperCase()
            )}
          </span>
          <label className="text-caption font-medium text-accent-700 hover:underline">
            Choose picture
            <input
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              className="sr-only"
              onChange={(event) => void pickFile(event.target.files?.[0])}
            />
          </label>
          {shown ? (
            <button
              type="button"
              onClick={() => void remove()}
              className="text-caption text-ink-400 hover:text-danger-600 hover:underline"
            >
              Remove
            </button>
          ) : null}
        </div>
        <div className="grid flex-1 gap-4">
          {error ? <StatusBanner tone="danger">{error}</StatusBanner> : null}
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-600">Display name</span>
            <input
              type="text"
              value={displayName}
              maxLength={80}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="How your name appears"
              className={fieldClass}
            />
          </label>
          <div>
            <Button type="submit" variant="primary" busy={busy}>
              {busy ? "Saving…" : "Save profile"}
            </Button>
          </div>
        </div>
      </form>
      <p className="mt-3 text-caption leading-relaxed text-ink-400">
        Pictures must be PNG, JPEG, GIF, or WebP, under 512KB and 1024px per side.
      </p>
    </Card>
  );
}

function EmailCard({ user, isAdmin }: { user: SignedInUser; isAdmin: boolean }) {
  if (isAdmin) return <AdminEmailChanger user={user} />;
  return <StaffEmailRequest user={user} />;
}

function AdminEmailChanger({ user }: { user: SignedInUser }) {
  const [next, setNext] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { pushToast } = useToast();

  const change = async () => {
    const email = next.trim();
    if (!email || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = (await SetUserEmail(user.ID, email)) as backend.EmailChangeResult;
      setNext("");
      setConfirming(false);
      pushToast(
        "success",
        `Sign-in email is now ${result.Email}. All sessions ended. Sign in again with the new address.`
      );
    } catch (err: unknown) {
      const message = errorMessage(err, "We couldn't change this email.");
      setError(message);
      pushToast("error", message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5">
      <SectionHeading title="Email address" />
      <p className="max-w-2xl text-body text-ink-600">
        Signed in as <span className="font-medium text-ink-900">{user.Email}</span>.
        As an admin you can change it immediately. Every session, including
        this one, ends at once.
      </p>
      {!confirming ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (next.trim()) {
              setError("");
              setConfirming(true);
            }
          }}
          className="mt-4 grid max-w-xl gap-3"
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-600">New email</span>
            <input
              type="email"
              required
              value={next}
              onChange={(event) => setNext(event.target.value)}
              placeholder="you@company.com"
              className={fieldClass}
            />
          </label>
          <div>
            <Button type="submit" variant="primary" disabled={!next.trim()}>
              Change email
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-4 grid max-w-xl gap-3">
          {error ? <StatusBanner tone="danger">{error}</StatusBanner> : null}
          <StatusBanner tone="danger">
            Change the sign-in email from{" "}
            <span className="font-medium">{user.Email}</span> to{" "}
            <span className="font-medium">{next.trim()}</span>? All sessions end
            immediately, including this one.
          </StatusBanner>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="danger" busy={busy} onClick={() => void change()}>
              {busy ? "Changing…" : "Change email now"}
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Back
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

function StaffEmailRequest({ user }: { user: SignedInUser }) {
  const [proposed, setProposed] = useState("");
  const [rows, setRows] = useState<backend.EmailChangeRequest[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { pushToast } = useToast();

  const load = useCallback(async () => {
    try {
      const result = (await MyEmailChangeRequests()) as backend.EmailChangeRequest[];
      setRows(result);
    } catch {
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const next = proposed.trim();
    if (!next || busy) return;
    setBusy(true);
    setError("");
    try {
      await RequestEmailChange(next);
      setProposed("");
      pushToast("success", "Request sent. An admin must approve it before anything changes.");
      await load();
    } catch (err: unknown) {
      const message = errorMessage(err, "We couldn't send your request.");
      setError(message);
      pushToast("error", message);
    } finally {
      setBusy(false);
    }
  };

  const pending = rows.some((row) => row.Status === "pending");

  return (
    <Card className="p-5">
      <SectionHeading title="Email address" />
      <p className="max-w-2xl text-body text-ink-600">
        Signed in as <span className="font-medium text-ink-900">{user.Email}</span>.
        Changing it needs an admin's approval. You stay signed in until then.
      </p>
      <form onSubmit={submit} className="mt-4 grid max-w-xl gap-3">
        {error ? <StatusBanner tone="danger">{error}</StatusBanner> : null}
        <label className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-ink-600">Proposed email</span>
          <input
            type="email"
            required
            value={proposed}
            onChange={(event) => setProposed(event.target.value)}
            placeholder="you@company.com"
            disabled={pending}
            className={fieldClass}
          />
        </label>
        <div>
          <Button type="submit" variant="secondary" busy={busy} disabled={!proposed.trim() || pending}>
            {busy ? "Sending…" : pending ? "Request pending" : "Request email change"}
          </Button>
        </div>
      </form>
      {rows.length > 0 ? (
        <ul className="mt-4 divide-y divide-rule rounded-lg border border-rule">
          {rows.map((row) => (
            <li key={row.ID} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
              <span className="min-w-0 flex-1 truncate text-body text-ink-800">
                {row.ProposedEmail}
              </span>
              <Badge tone={row.Status === "approved" ? "success" : row.Status === "rejected" ? "neutral" : "internal"}>
                {row.Status === "pending" ? "Pending" : row.Status === "approved" ? "Approved" : "Rejected"}
              </Badge>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}









export function companySaveDeps(): CompanySaveDeps {
  return {
    updateGeneral: (values) =>
      UpdateCompanyGeneral(
        values.legalName,
        values.address,
        values.phone,
        values.email,
        values.taxID,
        values.currency
      ),
    updateUnits: (units, canonicalUoM) =>
      UpdateCompanyUnits(
        units.map((unit) => ({ Value: unit.value, Label: unit.label })),
        canonicalUoM
      ),
    updateLabels: (rows) =>
      UpdateCompanyLabels(
        rows.map(
          (row) =>
            ({ Key: row.Key, Value: row.Value }) as unknown as backend.CompanyLabelEntry
        )
      ),
    updateQuotationTheme: (deep, accent, soft, ink) =>
      UpdateQuotationTheme(deep, accent, soft, ink),
    updatePortalTheme: (deep, accent, soft, ink) => UpdatePortalTheme(deep, accent, soft, ink),
    refreshIdentity: () => RefreshCompanyIdentity(),
  };
}

export function CompanyProfileCard({
  onSaved,
  onDirtyChange,
}: {
  onSaved?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [companyTab, setCompanyTab] = useState<CompanyTabId>("general");
  const [form, setForm] = useState<CompanyForm>({
    legalName: "",
    address: "",
  });
  const [extras, setExtras] = useState<StoredCompanyExtras>({ phone: "", email: "", taxId: "", currency: "", canonicalUoM: "" });
  const [catalogue, setCatalogue] = useState<CurrencyInfo[] | null>(null);
  const [units, setUnits] = useState<CompanyUnitOption[] | null>(null);
  const [labels, setLabels] = useState<CompanyLabelEntry[] | null>(null);
  const [theme, setTheme] = useState<CompanyTheme>(EMPTY_THEME);
  const [savedGeneral, setSavedGeneral] = useState<string | null>(null);
  const [savedUnits, setSavedUnits] = useState<string | null>(null);
  const [savedLabels, setSavedLabels] = useState<string | null>(null);
  const [savedQuotationTheme, setSavedQuotationTheme] = useState<string | null>(null);
  const [savedPortalTheme, setSavedPortalTheme] = useState<string | null>(null);
  const [generalBusy, setGeneralBusy] = useState(false);
  const [generalError, setGeneralError] = useState("");
  const [approvalRequired, setApprovalRequired] = useState(false);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [approvalError, setApprovalError] = useState("");
  const [unitsBusy, setUnitsBusy] = useState(false);
  const [unitsError, setUnitsError] = useState("");
  const [wordingBusy, setWordingBusy] = useState(false);
  const [wordingError, setWordingError] = useState("");
  const [wordingNotice, setWordingNotice] = useState("");
  const [quotationColoursBusy, setQuotationColoursBusy] = useState(false);
  const [quotationColoursError, setQuotationColoursError] = useState("");
  const [portalBusy, setPortalBusy] = useState(false);
  const [portalError, setPortalError] = useState("");
  const [switchGuard, setSwitchGuard] = useState("");
  const [templatePreviewKey, setTemplatePreviewKey] = useState(0);
  const lastTemplatePreview = useRef("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [hasLogo, setHasLogo] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoMeta, setLogoMeta] = useState<string | null>(null);
  const { pushToast } = useToast();
  const saveDeps = companySaveDeps();

  const latest = useRef<CompanyDraft>({ form, extras, units, labels, theme });
  latest.current = { form, extras, units, labels, theme };
  const fingerprints: CompanyFingerprints = {
    general: savedGeneral,
    units: savedUnits,
    labels: savedLabels,
    quotationTheme: savedQuotationTheme,
    portalTheme: savedPortalTheme,
  };
  const wordingDirty = labelsDirty(latest.current, fingerprints);
  const quotationColoursDirtyNow = quotationColoursDirty(latest.current, fingerprints);
  const portalDirty = portalColoursDirty(latest.current, fingerprints);
  const dirty: Record<CompanyTabId, boolean> = {
    general: companyTabDirty("general", latest.current, fingerprints),
    units: companyTabDirty("units", latest.current, fingerprints),
    quotation: companyTabDirty("quotation", latest.current, fingerprints),
    portal: portalDirty,
  };
  const companyDirty =
    dirty.general || dirty.units || dirty.quotation || dirty.portal;
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  useEffect(() => {
    onDirtyChangeRef.current?.(companyDirty);
  }, [companyDirty]);
  useEffect(
    () => () => {
      onDirtyChangeRef.current?.(false);
    },
    []
  );

  const wordingRefusal = labels === null ? null : companyLabelsRefusal(labels);

  const loadLogo = useCallback(async () => {
    try {
      const logo = (await GetCompanyLogo()) as backend.CompanyLogo;
      if (!logo.LogoBase64) throw new Error("empty logo");
      const preview = `data:${logo.LogoMime};base64,${logo.LogoBase64}`;
      setLogoPreview(preview);
      setHasLogo(!logo.BuiltIn);
      const bytes = Math.floor((logo.LogoBase64.length * 3) / 4);
      const kind = (logo.LogoMime.split("/")[1] ?? "").toUpperCase() || "Image";
      const size =
        bytes >= 1024
          ? `${(bytes / 1024).toFixed(bytes >= 102400 ? 0 : 1)} KB`
          : `${bytes} B`;
      const dims = await new Promise<string>((resolve) => {
        const img = new Image();
        img.onload = () =>
          resolve(` · ${img.naturalWidth} × ${img.naturalHeight} px`);
        img.onerror = () => resolve("");
        img.src = preview;
      });
      setLogoMeta(
        logo.BuiltIn ? `${kind} · built in` : `${kind} · ${size}${dims}`
      );
    } catch {
      setLogoPreview(null);
      setHasLogo(false);
      setLogoMeta(null);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    let loadedExtras: StoredCompanyExtras | null = null;
    try {
      const profile = (await GetCompanyProfile()) as backend.CompanyProfile;
      const nextForm = formFromProfile(profile);
      loadedExtras = extrasFromProfile(profile);
      const nextTheme = themeFromProfile(profile);
      setForm(nextForm);
      setExtras(loadedExtras);
      setTheme(nextTheme);
      setApprovalRequired(Boolean(loadedExtras.approvalRequired));
      setApprovalError("");
      setSavedGeneral(generalFingerprint(nextForm, loadedExtras));
      setSavedQuotationTheme(quotationThemeFingerprint(nextTheme));
      setSavedPortalTheme(portalThemeFingerprint(nextTheme));
    } catch (err: unknown) {
      const message = errorMessage(err, "We couldn't load the company profile.");
      setError(message);
    } finally {
      setLoading(false);
    }
    try {
      setCatalogue((await GetCurrencyCatalogue()) as CurrencyInfo[]);
    } catch {
      setCatalogue(null);
    }
    try {
      const served = (await GetCompanyUnits()) as { Value: string; Label: string }[];
      const next = (served ?? []).map((unit) => ({ value: unit.Value, label: unit.Label }));
      setUnits(next);
      setSavedUnits(unitsFingerprint(next, loadedExtras?.canonicalUoM ?? ""));
    } catch {
      setUnits(null);
    }
    try {
      const served = (await GetCompanyLabels()) as CompanyLabelEntry[];
      const entries = served ?? [];
      setLabels(entries);
      setSavedLabels(labelsFingerprint(entries));
      setWordingError("");
    } catch {
      setLabels(null);
      setWordingError("We couldn't load the document wording.");
    }
  }, []);

  useEffect(() => {
    void load();
    void loadLogo();
  }, [load, loadLogo]);

  const pickLogo = async (file: File | undefined) => {
    setError("");
    if (!file) return;
    if (file.size > 512 * 1024) {
      const message = "That logo is over 512KB. Choose a smaller file.";
      setError(message);
      pushToast("error", message);
      return;
    }
    if (!["image/png", "image/jpeg", "image/gif", "image/webp"].includes(file.type)) {
      const message = "Logo must be PNG, JPEG, GIF, or WebP.";
      setError(message);
      pushToast("error", message);
      return;
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("read failed"));
      reader.readAsDataURL(file);
    }).catch(() => {
      setError("We couldn't read that file.");
      return null;
    });
    if (!dataUrl) return;
    const match = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(dataUrl);
    if (!match) {
      setError("We couldn't read that file.");
      return;
    }
    if (logoBusy) return;
    setLogoBusy(true);
    try {
      await SetCompanyLogo(match[2], match[1]);
      await loadLogo();
      await RefreshCompanyIdentity();
      onSaved?.();
      pushToast("success", "Logo updated on future quotations.");
    } catch (err: unknown) {
      const message = errorMessage(err, "We couldn't save this logo.");
      setError(message);
      pushToast("error", message);
    } finally {
      setLogoBusy(false);
    }
  };

  const removeLogo = async () => {
    if (logoBusy) return;
    setLogoBusy(true);
    setError("");
    try {
      await ClearCompanyLogo();
      await loadLogo();
      await RefreshCompanyIdentity();
      onSaved?.();
      pushToast("success", "Logo removed. Quotations use the built-in logo.");
    } catch (err: unknown) {
      const message = errorMessage(err, "We couldn't remove this logo.");
      setError(message);
      pushToast("error", message);
    } finally {
      setLogoBusy(false);
    }
  };

  const changeApprovalRequired = async (next: boolean) => {
    if (approvalBusy || loading) return;
    setApprovalBusy(true);
    setApprovalError("");
    try {
      const updated = (await SetCompanyApprovalRequired(next)) as backend.CompanyProfile;
      const resolved = Boolean(updated?.approvalRequired ?? next);
      setApprovalRequired(resolved);
      onSaved?.();
      pushToast(
        "success",
        resolved
          ? "Supervisor approval is now required."
          : "Supervisor approval is no longer required."
      );
    } catch (err: unknown) {
      const message = errorMessage(err, "We couldn't change the approval setting.");
      setApprovalError(message);
      pushToast("error", message);
    } finally {
      setApprovalBusy(false);
    }
  };

  const saveGeneral = async () => {
    if (loading || generalBusy) return;
    setGeneralBusy(true);
    setGeneralError("");
    try {
      const result = await saveGeneralTab(form, extras, saveDeps);
      if (result.error !== null) {
        setGeneralError(result.error);
        pushToast("error", result.error);
        return;
      }
      claimSaved(
        setSavedGeneral,
        generalFingerprint(form, extras),
        generalFingerprint(latest.current.form, latest.current.extras)
      );
      onSaved?.();
      pushToast(
        "success",
        result.refreshFailed ? `Company details saved. ${REFRESH_FAILED_NOTICE}` : "Company details saved."
      );
    } finally {
      setGeneralBusy(false);
    }
  };

  const saveUnits = async () => {
    if (units === null || unitsBusy) return;
    const invalid = validateCompanyUnits(units, extras.canonicalUoM);
    if (invalid) {
      setUnitsError(invalid);
      return;
    }
    setUnitsBusy(true);
    setUnitsError("");
    try {
      const result = await saveUnitsTab(units, extras.canonicalUoM, saveDeps);
      if (result.error !== null) {
        setUnitsError(result.error);
        pushToast("error", result.error);
        return;
      }
      claimSaved(
        setSavedUnits,
        unitsFingerprint(units, extras.canonicalUoM),
        unitsFingerprint(latest.current.units, latest.current.extras.canonicalUoM)
      );
      onSaved?.();
      pushToast("success", result.refreshFailed ? `Units saved. ${REFRESH_FAILED_NOTICE}` : "Units saved.");
    } finally {
      setUnitsBusy(false);
    }
  };

  const saveQuotation = async () => {
    if (labels === null || wordingBusy || quotationColoursBusy) return;
    const halves = quotationSaveHalves(wordingDirty, quotationColoursDirtyNow);
    setWordingBusy(true);
    setQuotationColoursBusy(true);
    setWordingError("");
    setQuotationColoursError("");
    setWordingNotice("");
    try {
      const result = await saveQuotationTab(
        { labels, labelsDirty: wordingDirty, theme, themeDirty: quotationColoursDirtyNow },
        saveDeps
      );
      if (result.labelsError === null) {
        claimSaved(
          setSavedLabels,
          labelsFingerprint(labels),
          labelsFingerprint(latest.current.labels)
        );
      } else {
        setWordingError(result.labelsError);
        pushToast("error", result.labelsError);
      }
      if (result.themeError === null) {
        claimSaved(
          setSavedQuotationTheme,
          quotationThemeFingerprint(theme),
          quotationThemeFingerprint(latest.current.theme)
        );
      } else {
        setQuotationColoursError(result.themeError);
        pushToast("error", result.themeError);
      }
      if (!result.saved) return;
      onSaved?.();
      if (result.refreshFailed) {
        setWordingNotice(REFRESH_FAILED_NOTICE);
        return;
      }
      const savedWhat =
        halves.length === 2
          ? "Wording and colours"
          : halves[0] === "labels"
            ? "Wording"
            : "Colours";
      pushToast("success", `${savedWhat} saved.`);
    } finally {
      setWordingBusy(false);
      setQuotationColoursBusy(false);
    }
  };

  const savePortal = async () => {
    if (portalBusy) return;
    setPortalBusy(true);
    setPortalError("");
    try {
      const result = await savePortalTab(theme, saveDeps);
      if (result.error !== null) {
        setPortalError(result.error);
        pushToast("error", result.error);
        return;
      }
      claimSaved(
        setSavedPortalTheme,
        portalThemeFingerprint(theme),
        portalThemeFingerprint(latest.current.theme)
      );
      onSaved?.();
      pushToast("success", result.refreshFailed ? `Colours saved. ${REFRESH_FAILED_NOTICE}` : "Colours saved.");
    } finally {
      setPortalBusy(false);
    }
  };

  const requestCompanyTab = (next: string) => {
    const message = tabSwitchGuard(companyTab, dirty, next as CompanyTabId);
    if (message !== null) {
      setSwitchGuard(message);
      return;
    }
    setSwitchGuard("");
    setCompanyTab(next as CompanyTabId);
  };

  const maybeRefreshTemplatePreview = useCallback(() => {
    if (labels === null) return;
    const next = templatePreviewRefresh(lastTemplatePreview.current, labels, theme);
    if (next !== null) {
      lastTemplatePreview.current = next;
      setTemplatePreviewKey((key) => key + 1);
    }
  }, [labels, theme]);
  const refreshTemplatePreviewOnEnter = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === "Enter") maybeRefreshTemplatePreview();
    },
    [maybeRefreshTemplatePreview]
  );
  useEffect(() => {
    if (labels !== null && lastTemplatePreview.current === "") {
      lastTemplatePreview.current = templatePreviewFingerprint(labels, theme);
    }
  }, [labels, theme]);

  const wordingStatus: SaveState = wordingBusy
    ? "saving"
    : wordingDirty
      ? "dirty"
      : "saved";
  const quotationTabStatus: SaveState =
    wordingBusy || quotationColoursBusy
      ? "saving"
      : dirty.quotation
        ? "dirty"
        : "saved";

  const companyTabs = (
    <TabBar
      items={COMPANY_TABS.map((id) => ({ id, label: COMPANY_TAB_SAVES[id].label }))}
      active={companyTab}
      onSelect={requestCompanyTab}
      label="Company sections"
      idPrefix="company"
    />
  );

  return (
    <div>
      {error ? (
        <div className="mb-6">
          <StatusBanner tone="danger">{error}</StatusBanner>
        </div>
      ) : null}
      {companyTabs}
      {switchGuard !== "" && dirty[companyTab] ? (
        <div className="mt-4">
          <StatusBanner tone="danger">{switchGuard}</StatusBanner>
        </div>
      ) : null}
      <div
        role="tabpanel"
        id={tabPanelId("company", companyTab)}
        aria-labelledby={tabId("company", companyTab)}
        className="mt-6"
      >
        {loading ? (
          <Card className="p-5">
            <SectionHeading title="Company profile" />
            <div className="h-48 animate-pulse rounded-xl bg-paper-muted" aria-label="Loading company profile" />
          </Card>
        ) : companyTab === "general" ? (
          <CompanyGeneralPanel
            form={form}
            onFieldChange={(field, value) => setForm((current) => ({ ...current, [field]: value }))}
            logoPreview={logoPreview}
            hasLogo={hasLogo}
            logoBusy={logoBusy}
            logoMeta={logoMeta}
            onPickLogo={pickLogo}
            onRemoveLogo={removeLogo}
            currency={extras.currency}
            catalogue={catalogue}
            onCurrencyChange={(code) => setExtras((current) => ({ ...current, currency: code }))}
            status={generalBusy ? "saving" : dirty.general ? "dirty" : "saved"}
            busy={generalBusy}
            error={generalError === "" ? null : generalError}
            disabled={loading}
            onSave={() => void saveGeneral()}
            approvalRequired={approvalRequired}
            approvalBusy={approvalBusy}
            approvalError={approvalError === "" ? null : approvalError}
            onApprovalRequiredChange={(next) => void changeApprovalRequired(next)}
          />
        ) : companyTab === "units" ? (
          <CompanyUnitsPanel
            units={units}
            canonical={extras.canonicalUoM}
            onUnitsChange={(next) => setUnits(next)}
            onCanonicalChange={(value) =>
              setExtras((current) => ({ ...current, canonicalUoM: value }))
            }
            status={unitsBusy ? "saving" : dirty.units ? "dirty" : "saved"}
            busy={unitsBusy}
            error={unitsError === "" ? null : unitsError}
            onSaveUnits={() => void saveUnits()}
          />
        ) : companyTab === "quotation" ? (
          <CompanyQuotationTab
            labels={labels}
            theme={theme}
            refreshKey={templatePreviewKey}
            wordingStatus={wordingStatus}
            tabStatus={quotationTabStatus}
            labelsError={wordingError === "" ? null : wordingError}
            labelsNotice={wordingNotice === "" ? null : wordingNotice}
            themeError={quotationColoursError === "" ? null : quotationColoursError}
            invalid={wordingRefusal}
            busy={wordingBusy || quotationColoursBusy}
            onLabelChange={(key, value) =>
              setLabels((current) => (current === null ? current : patchCompanyLabel(current, key, value)))
            }
            onThemeChange={(key, next) => setTheme((current) => ({ ...current, [key]: next }))}
            onSave={() => void saveQuotation()}
            onFieldBlur={maybeRefreshTemplatePreview}
            onFieldEnter={refreshTemplatePreviewOnEnter}
          />
        ) : (
          <CompanyPortalTab
            theme={theme}
            onChange={(key, next) => setTheme((current) => ({ ...current, [key]: next }))}
            status={portalBusy ? "saving" : portalDirty ? "dirty" : "saved"}
            busy={portalBusy}
            error={portalError === "" ? null : portalError}
            onSave={() => void savePortal()}
          />
        )}
      </div>
    </div>
  );
}
function PasswordCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { pushToast } = useToast();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (next !== confirm) {
      setError("The new passwords do not match.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await ChangePassword(current, next);
      setCurrent("");
      setNext("");
      setConfirm("");
      pushToast("success", "Password changed. Other devices were signed out.");
    } catch (err: unknown) {
      const message = errorMessage(err, "We couldn't change your password.");
      setError(message);
      pushToast("error", message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5">
      <SectionHeading title="Password" />
      <form onSubmit={submit} className="grid max-w-xl gap-4">
        {error ? <StatusBanner tone="danger">{error}</StatusBanner> : null}
        <label className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-ink-600">Current password</span>
          <input
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            placeholder="Required unless this is your first setup"
            className={fieldClass}
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-600">New password</span>
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={10}
              value={next}
              onChange={(event) => setNext(event.target.value)}
              placeholder="At least 10 characters"
              className={fieldClass}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-caption font-medium text-ink-600">Confirm new password</span>
            <input
              type="password"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              placeholder="Repeat it"
              className={fieldClass}
            />
          </label>
        </div>
        <div>
          <Button type="submit" variant="primary" busy={busy}>
            {busy ? "Changing…" : "Change password"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

export function CompanyExportCard() {
  const [busy, setBusy] = useState(false);
  const { pushToast } = useToast();

  const download = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const path = (await ExportCompanyData()) as string;
      pushToast("success", `Company data exported to ${path}.`);
    } catch (err: unknown) {
      pushToast("error", errorMessage(err, "We couldn't export the company data."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5">
      <SectionHeading title="Company data export" />
      <p className="max-w-2xl text-body text-ink-600">
        Download a ZIP archive containing this company's records and files.
        Passwords, sessions, and server signing keys are not included.
      </p>
      <div className="mt-4">
        <Button variant="secondary" onClick={() => void download()} busy={busy}>
          {busy ? "Preparing…" : "Export company data"}
        </Button>
      </div>
    </Card>
  );
}

export function DeleteCompanyCard({
  companyName,
  onDeleted,
}: {
  companyName?: string;
  onDeleted?: () => void;
}) {
  const [confirmName, setConfirmName] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { pushToast } = useToast();
  const expectedName = companyName ?? "";
  const armed =
    Boolean(companyName) &&
    confirmName === companyName &&
    password.length > 0;

  const remove = async () => {
    if (busy || !armed) return;
    setBusy(true);
    setError("");
    try {
      const result = (await DeleteCompany(
        confirmName,
        password
      )) as backend.CompanyDeleteResult;
      setConfirmName("");
      setPassword("");
      const warning = result?.StorageWarning?.trim();
      pushToast(
        "success",
        warning ? `Company data deleted. ${warning}` : "Company data deleted."
      );
      onDeleted?.();
    } catch (err: unknown) {
      const message = errorMessage(err, "We couldn't delete the company data.");
      setError(message);
      pushToast("error", message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-danger-200 p-5">
      <SectionHeading title="Delete company data" />
      <StatusBanner tone="danger">
        Permanently deletes this company's records, accounts, and stored files.
        No other company on Vera is affected. Export your company data first if
        you may need a copy.
      </StatusBanner>
      <div className="mt-4 grid max-w-xl gap-3">
        {error ? <StatusBanner tone="danger">{error}</StatusBanner> : null}
        <label className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-ink-600">
            {expectedName
              ? `Type ${expectedName} to confirm`
              : "Type the company name to confirm"}
          </span>
          <input
            type="text"
            value={confirmName}
            onChange={(event) => setConfirmName(event.target.value)}
            placeholder={expectedName || "Company name"}
            autoComplete="off"
            className={fieldClass}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-caption font-medium text-ink-600">
            Current admin password
          </span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Your current password"
            className={fieldClass}
          />
        </label>
        <div>
          <Button variant="danger" onClick={() => void remove()} busy={busy} disabled={!armed}>
            {busy ? "Deleting…" : "Delete company data"}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function SessionsCard() {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const { pushToast } = useToast();

  const confirm = async () => {
    setBusy(true);
    try {
      await LogoutEverywhere();
      pushToast("success", "Signed out everywhere. Sign in again to continue.");
    } catch (err: unknown) {
      pushToast("error", errorMessage(err, "We couldn't sign out everywhere."));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <Card className="p-5">
      <SectionHeading title="Sessions" />
      <p className="max-w-2xl text-body text-ink-600">
        Ends every session for this account on all devices, including this one.
        You will be asked to sign in again.
      </p>
      <div className="mt-4">
        {confirming ? (
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-caption text-ink-600">Sign out everywhere, including here?</span>
            <Button variant="danger" size="sm" busy={busy} onClick={() => void confirm()}>
              Sign out everywhere
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
              Keep me signed in
            </Button>
          </span>
        ) : (
          <Button variant="secondary" onClick={() => setConfirming(true)}>
            Sign out everywhere
          </Button>
        )}
      </div>
    </Card>
  );
}

function UpdateCard() {
  const [current, setCurrent] = useState("");
  const [info, setInfo] = useState<backend.UpdateInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const { pushToast } = useToast();

  useEffect(() => {
    let cancelled = false;
    Version()
      .then((version) => {
        if (!cancelled) setCurrent(String(version));
      })
      .catch(() => {
        if (!cancelled) setCurrent("");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const check = async () => {
    if (checking) return;
    setChecking(true);
    setError("");
    try {
      const result = (await CheckForUpdates()) as backend.UpdateInfo;
      setInfo(result);
      if (result.Current) setCurrent(result.Current);
      if (!result.UpdateAvailable) {
        pushToast("success", "You're on the latest version.");
      }
    } catch (err: unknown) {
      const message = errorMessage(err, "We couldn't check for updates.");
      setError(/reach|network|fetch|failed|econn|timeout/i.test(message)
        ? "You're offline. Connect and try again."
        : message);
    } finally {
      setChecking(false);
    }
  };

  const openTarget = (url: string) => {
    try {
      if (url) BrowserOpenURL(url);
    } catch {
    }
  };

  return (
    <Card className="p-5">
      <SectionHeading title="App updates" />
      {error ? <StatusBanner tone="danger">{error}</StatusBanner> : null}
      <dl className="grid gap-2 text-body">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-ink-500">Current version</dt>
          <dd className="tnum font-medium text-ink-900">{current || "dev"}</dd>
        </div>
        {info ? (
          <>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-ink-500">Latest version</dt>
              <dd className="tnum font-medium text-ink-900">{info.Latest || "unknown"}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-ink-500">Status</dt>
              <dd className="text-right font-medium text-ink-900">
                {info.UpdateAvailable
                  ? info.Required
                    ? `Update required: ${info.Latest} is the minimum supported.`
                    : `${info.Latest} is available.`
                  : "You're up to date."}
              </dd>
            </div>
          </>
        ) : null}
      </dl>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={() => void check()} busy={checking}>
          {checking ? "Checking…" : info ? "Check again" : "Check for updates"}
        </Button>
        {info?.UpdateAvailable && info.DownloadURL ? (
          <Button variant="primary" onClick={() => openTarget(info.DownloadURL)}>
            Download update
          </Button>
        ) : null}
        {info?.UpdateAvailable && !info.DownloadURL && info.NotesURL ? (
          <Button variant="primary" onClick={() => openTarget(info.NotesURL)}>
            See what's new
          </Button>
        ) : null}
      </div>
      <p className="mt-3 max-w-2xl text-caption leading-relaxed text-ink-400">
        Vera checks once per launch. Download the installer for your system.
        It handles the rest.
      </p>
    </Card>
  );
}

function ExportCard() {
  const [dir, setDir] = useState(() => {
    try {
      return window.localStorage.getItem(EXPORT_DIR_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [busy, setBusy] = useState(false);
  const { pushToast } = useToast();

  const browse = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const picked = (await PickDirectory()) as string;
      if (picked) setDir(picked);
    } catch {
      
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const value = dir.trim();
    try {
      if (value) window.localStorage.setItem(EXPORT_DIR_KEY, value);
      else window.localStorage.removeItem(EXPORT_DIR_KEY);
    } catch {
      pushToast("error", "We couldn't save this setting on this device.");
      return;
    }
    pushToast("success", value ? "Export folder saved." : "Export folder cleared.");
  };

  return (
    <Card className="p-5">
      <SectionHeading title="Export folder" />
      <p className="max-w-2xl text-body text-ink-600">
        The starting folder of the export save dialog. Leave empty to use the
        system default.
      </p>
      <div className="mt-3 grid gap-2">
        <input
          type="text"
          value={dir}
          onChange={(event) => setDir(event.target.value)}
          placeholder="/Users/you/Documents/Quotations"
          spellCheck={false}
          autoComplete="off"
          aria-label="Default export folder"
          className={`${fieldClass} font-mono`}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void browse()} busy={busy}>
            {busy ? "Browsing…" : "Browse…"}
          </Button>
          <Button variant="primary" size="sm" onClick={save}>
            Save folder
          </Button>
          {dir ? (
            <button
              type="button"
              onClick={() => setDir("")}
              className="text-caption text-ink-400 hover:text-danger-600 hover:underline"
            >
              Clear
            </button>
          ) : null}
        </div>
      </div>
      <p className="mt-3 max-w-2xl text-caption leading-relaxed text-ink-400">
        Stored on this device only. Exports still ask where to save every time;
        a missing folder falls back to the system default.
      </p>
    </Card>
  );
}

export function KeyboardCard() {
  const [bindings, setBindings] = useState<Record<ActionId, Binding>>(() => loadBindings());
  const [recording, setRecording] = useState<ActionId | null>(null);
  const [error, setError] = useState("");
  const { pushToast } = useToast();

  const persist = (next: Record<ActionId, Binding>) => {
    const overrides: BindingMap = {};
    for (const action of SHORTCUT_ACTIONS) {
      const current = next[action.id];
      const def = action.default;
      if (
        current.mod !== def.mod ||
        current.ctrl !== def.ctrl ||
        current.shift !== def.shift ||
        current.alt !== def.alt ||
        current.key !== def.key
      ) {
        overrides[action.id] = { ...current };
      }
    }
    try {
      saveBindings(overrides);
    } catch {
      pushToast("error", "We couldn't save this setting on this device.");
      return;
    }
    setBindings(next);
  };

  const capture = (id: ActionId, event: React.KeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      setRecording(null);
      return;
    }
    const binding = bindingFromEvent(event.nativeEvent);
    if (!binding) return;
    const next = { ...bindings, [id]: binding };
    const conflict = validateBindings(next);
    if (conflict) {
      setError(conflict);
      return;
    }
    setError("");
    setRecording(null);
    persist(next);
    pushToast("success", "Shortcut updated. It works immediately.");
  };

  const resetOne = (id: ActionId) => {
    const def = SHORTCUT_ACTIONS.find((action) => action.id === id);
    if (!def) return;
    setError("");
    persist({ ...bindings, [id]: { ...def.default } });
  };

  const resetAll = () => {
    resetBindings();
    setError("");
    setRecording(null);
    setBindings(loadBindings());
    pushToast("success", "Shortcuts reset to defaults.");
  };

  const groups: { title: string; ids: ActionId[] }[] = [
    { title: "Editor", ids: ["exportPdf", "prepare", "newQuotation", "gridUp", "gridDown", "gridLeft", "gridRight", "gridEnter", "gridEnterBack", "selectionDelete"] },
    { title: "Pages", ids: ["gotoHome", "gotoEditor", "gotoDrafts", "gotoArchive", "gotoPurchaseOrder", "gotoAdmin", "gotoSettings", "focusSearch", "toggleHelp"] },
    { title: "Archive", ids: ["archiveUp", "archiveDown", "archiveOpen"] },
    
    { title: "Rows", ids: ["rowMoveUp", "rowMoveDown", "rowAddChild", "rowAddDescription", "rowDelete", "rowActions"] },
  ];

  return (
    <Card className="p-5">
      <SectionHeading title="Keyboard" />
      {error ? <StatusBanner tone="danger">{error}</StatusBanner> : null}
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((group) => (
          <div key={group.title}>
            <h3 className="mb-2 text-caption font-medium uppercase tracking-[0.14em] text-ink-500">
              {group.title}
            </h3>
            <dl className="grid gap-3">
              {group.ids.map((id) => {
                const action = SHORTCUT_ACTIONS.find((a) => a.id === id);
                if (!action) return null;
                const customized =
                  JSON.stringify(bindings[id]) !== JSON.stringify(action.default);
                return (
                  <div key={id} className="flex items-center justify-between gap-2 text-small">
                    <dt className="min-w-0 text-ink-700">
                      {action.label}
                      {action.hint ? (
                        <span className="mt-0.5 block text-caption leading-snug text-ink-400">{action.hint}</span>
                      ) : null}
                    </dt>
                    <dd className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setError("");
                          setRecording(id);
                        }}
                        onKeyDown={(event) => {
                          if (recording === id) capture(id, event);
                        }}
                        aria-label={`Rebind ${action.label}. Currently ${formatBinding(bindings[id])}`}
                        className={`tnum rounded-md border px-2 py-1 font-mono text-caption transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40 ${
                          recording === id
                            ? "border-accent-500 bg-accent-50 text-accent-700"
                            : "border-rule bg-paper-subtle text-ink-800 hover:border-ink-300"
                        }`}
                      >
                        {recording === id ? "Press keys…" : formatBinding(bindings[id])}
                      </button>
                      {customized ? (
                        <button
                          type="button"
                          onClick={() => resetOne(id)}
                          aria-label={`Reset ${action.label} to default`}
                          className="rounded px-1 text-caption text-ink-400 hover:text-ink-700 hover:underline"
                        >
                          Reset
                        </button>
                      ) : null}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
        ))}
      </div>
      <RowActionsSettings />
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={resetAll}>
          Reset all to defaults
        </Button>
        <span className="text-caption text-ink-400">
          Stored on this device only. Enter always moves down in the grid;
          everything else rebinds above.
        </span>
      </div>
    </Card>
  );
}

function DeletionCard() {  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [requested, setRequested] = useState(false);
  const { pushToast } = useToast();

  const confirm = async () => {
    setBusy(true);
    try {
      await RequestDeletion(true);
      setRequested(true);
      pushToast("success", "Deletion requested. An admin must approve it.");
    } catch (err: unknown) {
      pushToast("error", errorMessage(err, "We couldn't record your request."));
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return (
    <Card className="border-danger-200 p-5">
      <SectionHeading title="Delete account" />
      {requested ? (
        <StatusBanner tone="info">
          Your request is pending. An admin must approve it; your quotations and
          history stay intact either way.
        </StatusBanner>
      ) : (
        <>
          <p className="max-w-2xl text-body text-ink-600">
            Request deletion of your account. An admin reviews and approves it.
            Nothing is deleted automatically, and your past quotations are kept
            for the archive.
          </p>
          <div className="mt-4">
            {confirming ? (
              <span className="flex flex-wrap items-center gap-2">
                <span className="text-caption text-ink-600">
                  Ask an admin to delete your account?
                </span>
                <Button variant="danger" size="sm" busy={busy} onClick={() => void confirm()}>
                  Request deletion
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                  Keep account
                </Button>
              </span>
            ) : (
              <Button variant="danger" onClick={() => setConfirming(true)}>
                Request account deletion
              </Button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}
