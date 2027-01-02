import { Suspense, lazy, useState, useCallback, useRef, useEffect, useMemo } from "react";
import {
  Prepare,
  Export,
  ExportPurchaseOrderReport,
  ExportPurchaseOrderReportXLSX,
  GetCustomerPreview,
  GetInternalBreakdown,
  GetQuotationPreviewHTML,
  ListCustomers,
  ListDrafts,
  GetDraft,
  SaveDraft,
  SetDraftContext,
  ClearDraftContext,
  SetRevisionContext,
  SetCorrectionContext,
  ClearRevisionContext,
  ListPOSourceQuotations,
  ListPOSourceRevisions,
  ValidatePOSource,
  GetQuotationAvailability,
  GetPurchaseOrder,
  ReviewPurchaseOrderSource,
  CloseQuotation,
  ReopenQuotation,
  GetQuotation,
} from "@backend/backend/Quotation";
import type { backend } from "@backend/models";
import {
  AppShell,
  profileMenuContext,
  type SettingsOrigin,
} from "./components/AppShell";
import {
  countDraftItems,
  parseDraftPayload,
  relativeSavedAt,
  DEFAULT_CURRENCY_CODE,
  currencyEditBlockMessage,
  normalizeCurrencyCode,
} from "./drafts";
import type { DraftPayload, DraftSummaryDTO } from "./drafts";
import type { DetailsState } from "./components/DetailsPanel";
import type { EditorItem, EditorSubItem } from "./components/ItemEditor";
import type { CompanyUnitOption } from "./companyUnits";
import { Button, Card, SectionHeading, StatusBanner } from "./components/ui";
import { MAX_MARGIN_PERCENT, parseMoneyInput } from "./format";
import type { CurrencyInfo } from "./format";
import type { CustomerPreview, InternalBreakdown } from "./preview";
import type { PurchaseOrderReportView } from "./poReportExport";
import { ArchivedQuotation, resolveLiveEntry } from "./archive";
import {
  applyQuotationCopy,
  archivedToEditorDraft,
  formatCopyRevision,
  currencyMismatchMessage,
  missingCurrencyMessage,
  pasteSuccessMessage,
  resolveCopyPasteText,
  unknownCustomerMessage,
  type QuotationCopyPayload,
} from "./quotationClipboard";
import {
  boughtQuantitiesByLeaf,
  buildQuotationItemInputs,
  nextItemNo,
  numberMissingItems,
  takeItemNo,
  takeSubNos,
} from "./quotationItemIdentity";
import {
  TAX_TYPE_OPTIONS,
  TAX_ZONE_OPTIONS,
  normalizeServiceCategory,
  normalizeTaxType,
  normalizeTaxZone,
} from "./tax";
import type { SignedInUser } from "./components/LoginPage";
import type { NextUpAction } from "./home";
import type {
  POSourceAvailability,
  POSourcePage,
  POSourceQuery,
  POSourceRevision,
  POSourceSelection,
  POSourceSelectionItem,
  POSourceValidation,
} from "./poSelector";
import { PurchaseOrderDiscardPrompt } from "./components/PurchaseOrderDiscardPrompt";
import type { POEditorShellActions } from "./components/PurchaseOrderEditor";
import {
  EMPTY_FEATURES_TUTORIAL,
  markFeaturesTutorialComplete,
  readFeaturesTutorial,
  type FeaturesTutorialCompletion,
  type FeaturesTutorialWorkspace,
} from "./featuresTutorial";
import {
  TUTORIAL_PRACTICE_COPY,
  TUTORIAL_RECONCILIATION_TRANSPORT,
  TUTORIAL_SELECTOR_PAGE,
  TUTORIAL_SELECTOR_AVAILABILITY,
  TUTORIAL_SELECTOR_REVISIONS,
  TUTORIAL_SELECTOR_VALIDATION,
  tutorialOrder as buildTutorialOrder,
  tutorialReview as buildTutorialReview,
} from "./featuresTutorial/tutorialData";
import { usePurchaseOrderLeaveGuard, type AppPage } from "./poLeaveGuard";
import {
  isPurchaseOrderWorkspacePage,
  isQuotationWorkspacePage,
  isReportsWorkspacePage,
  isSettingsPage,
  lastWorkspacePage,
  popHistory,
  pushHistory,
} from "./pageHistory";
import { usePurchaseOrderWorkspace } from "./poWorkspace";
import { blankPurchaseOrderDraft } from "./purchaseOrderBlank";
import type { PurchaseOrderLinkTaxPrompt } from "./poDraftLink";
import { UpdateBanner, useUpdateState } from "./components/UpdateBanner";
import {
  DEFAULT_WORKSPACE_SETTINGS,
  clearPurchaseOrderSettings,
  clearQuotationSettings,
  quotationDefaultsFromSettings,
  readWorkspaceSettings,
  todayWIB,
  writePurchaseOrderSettings,
  writeQuotationSettings,
  type QuotationSettings,
  type PurchaseOrderSettings,
  type WorkspaceSettings,
} from "./workspaceSettings";
import { CheckSession, Environment, GetCompany, Logout, RenewSession, RestoreSession } from "@backend/backend/AuthAPI";
import { ClearRecovery, LoadRecovery, SaveRecovery } from "@backend/backend/RecoveryAPI";
import { GetCompanyUnits, GetCurrencyCatalogue } from "@backend/backend/AdminAPI";
import { loadBindings, matchShortcut } from "./shortcuts";
import { useQuotationLineSelection } from "./useQuotationLineSelection";
import { lineRowKey, planBlockMove } from "./selectionTree";
import { WhatsNewModal, useWhatsNew } from "./components/WhatsNew";
import { errorMessage } from "./errors";
import {
  isSessionEnd,
  minutesUntil,
  renewalDue,
  sameUser,
  type SessionStatus,
} from "./session";
import { SessionRenewBanner } from "./components/SessionRenewBanner";
import { RecoveryBanner } from "./components/RecoveryBanner";
import {
  RECOVERY_DEBOUNCE_MS,
  buildRecoverySnapshot,
  parseRecoverySnapshot,
  recoveryLabel,
  type RecoverySnapshot,
} from "./recovery";
import { useToast } from "./toast";
import { emitFeaturesTutorialAdvance } from "./tutorialAnchors";
import { EXPORT_DIR_KEY } from "./exportDir";
import { adminTabForPage } from "./adminTabs";
import { CurrencyUnknownCard } from "./components/CurrencyUnknownCard";
import { normalizeAppEnvironment, type AppEnvironment } from "./environment";
import { canReviewApprovals } from "./approvals";

const LoginPage = lazy(() =>
  import("./components/LoginPage").then((module) => ({
    default: module.LoginPage,
  }))
);
const FinalSaveButton = lazy(() =>
  import("./components/FinalSaveButton").then((module) => ({
    default: module.FinalSaveButton,
  }))
);
const ShortcutsHelp = lazy(() =>
  import("./components/ShortcutsHelp").then((module) => ({
    default: module.ShortcutsHelp,
  }))
);
const HomeDashboard = lazy(() =>
  import("./components/home/HomePage").then((module) => ({
    default: module.HomeDashboard,
  }))
);
const QuotationCreateWorkspace = lazy(() =>
  import("./components/QuotationCreateWorkspace").then((module) => ({
    default: module.QuotationCreateWorkspace,
  }))
);
const ArchivePage = lazy(() =>
  import("./components/ArchivePage").then((module) => ({
    default: module.ArchivePage,
  }))
);
const DraftsPage = lazy(() =>
  import("./components/DraftsPage").then((module) => ({
    default: module.DraftsPage,
  }))
);
const QuotationDetailPage = lazy(() =>
  import("./components/QuotationDetailPage").then((module) => ({
    default: module.QuotationDetailPage,
  }))
);
const PurchaseOrderReportsPage = lazy(() =>
  import("./components/PurchaseOrderReportsPage").then((module) => ({
    default: module.PurchaseOrderReportsPage,
  }))
);
const AdminDashboard = lazy(() =>
  import("./components/AdminDashboard").then((module) => ({
    default: module.AdminDashboard,
  }))
);
const POQuotationSelector = lazy(() =>
  import("./components/POQuotationSelector").then((module) => ({
    default: module.POQuotationSelector,
  }))
);
const PurchaseOrderWorkspacePage = lazy(() =>
  import("./components/PurchaseOrderWorkspace").then((module) => ({
    default: module.PurchaseOrderWorkspacePage,
  }))
);
const QuotationTutorialWorkspace = lazy(() =>
  import("./featuresTutorial/QuotationTutorialWorkspace").then((module) => ({
    default: module.QuotationTutorialWorkspace,
  }))
);
const TutorialOverlay = lazy(() =>
  import("./components/TutorialOverlay").then((module) => ({
    default: module.TutorialOverlay,
  }))
);
const SettingsPage = lazy(() =>
  import("./components/SettingsPage").then((module) => ({
    default: module.SettingsPage,
  }))
);
const ApprovalsPage = lazy(() =>
  import("./components/ApprovalsPage").then((module) => ({
    default: module.ApprovalsPage,
  }))
);
const QuotationSettingsPage = lazy(() =>
  import("./components/QuotationSettingsPage").then((module) => ({
    default: module.QuotationSettingsPage,
  }))
);
const PurchaseOrderSettingsPage = lazy(() =>
  import("./components/PurchaseOrderSettingsPage").then((module) => ({
    default: module.PurchaseOrderSettingsPage,
  }))
);

function parseLeadTimeSegment(raw: string): number {
  return Math.min(Number.parseInt(raw.replace(/\D/g, "").slice(0, 3), 10) || 0, 255);
}

function newSubItem(
  id: number,
  description = "",
  uom = "",
  no = 0
): EditorSubItem {
  return {
    id,
    no,
    description,
    qty: "1",
    uom,
    unitCost: "",
    marginEnabled: false,
    marginPercent: "0",
    discountEnabled: false,
    discountPercent: "0",
    bullets: [],
  };
}

interface StatusState {
  type: "idle" | "loading" | "error";
  message: string;
}

const DEFAULT_COMPANY_NAME = "PT Arcon Penta Persada";

function localSettingsStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function pickCustomerId(options: { value: number }[], current: number): number {
  if (options.some((option) => option.value === current)) return current;
  if (options.some((option) => option.value === 2)) return 2;
  return options[0]?.value ?? 0;
}

const INCOTERM_OPTIONS = [
  "EXW",
  "FCA",
  "FAS",
  "FOB",
  "CFR",
  "CIF",
  "CPT",
  "CIP",
  "DPU",
  "DAP",
  "DDP",
].map((value) => ({ value, label: value }));

const DEFAULT_ITEM: EditorItem = {
  key: 0,
  no: 0,
  nextSubNo: 1,
  description: "",
  bullets: [],
  qty: "1",
  uom: "",
  unitPrice: "",
  marginEnabled: false,
  marginPercent: "0",
  discountEnabled: false,
  discountPercent: "0",
  subItems: [],
  showSubPrices: false,
};

const DEFAULT_DETAILS: DetailsState = {
  subject: "",
  recipientName: "",
  validity: 30,
  paymentTerm: 90,
  leadTimeYears: 0,
  leadTimeMonths: 0,
  leadTimeWeeks: 0,
  leadTimeDays: 0,
  discountPercent: 0,
  incoterm: "EXW",
  taxZone: "FTZ",
  taxType: "Goods",
  serviceCategory: "",
  note: "",
};

export function newItem(key: number, uom: string, no = 0): EditorItem {
  return { ...DEFAULT_ITEM, key, uom, no, nextSubNo: 1 };
}

function splitRows(text: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "\n" && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current) result.push(current);
  return result;
}

function parseRow(row: string): string[] {
  const cols: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "\t" && !inQuotes) {
      cols.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  cols.push(current);
  return cols;
}

const IDR_FALLBACK_ENTRY: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

const CURRENCY_UNKNOWN_TOAST =
  "The currency list could not be loaded, so amounts cannot be shown or used. " +
  "Choose Try again to reload it.";

export function parsePastedLeadTimeDays(cell: string | undefined): number {
  return parseLeadTimeSegment(cell ?? "");
}

export function parsePasteMoneyCell(entry: CurrencyInfo, cell: string | undefined): string {
  const text = (cell ?? "").trim();
  if (text === "") return "";
  const minor = parseMoneyInput(entry, text);
  if (minor !== 0) return String(minor);
  let rest = text;
  if (entry.symbol !== "") rest = rest.split(entry.symbol).join("");
  rest = rest.replace(/\s/g, "");
  if (entry.groupSep !== "") rest = rest.split(entry.groupSep).join("");
  if (entry.decimalSep !== "") rest = rest.split(entry.decimalSep).join("");
  if (rest.startsWith("-") || rest.startsWith("+")) rest = rest.slice(1);
  if (/^0+$/.test(rest)) return "0";
  return "";
}

const UOM_ALIASES: Record<string, string> = {
  lots: "Lot",
  pc: "Pc",
  pcs: "Pc",
  piece: "Pc",
  pieces: "Pc",
  unit: "Pc",
  units: "Pc",
  ls: "LS",
  lump: "LS",
  set: "set",
  sets: "set",
  m: "meter",
  mtr: "meter",
  mtrs: "meter",
  meters: "meter",
  metre: "meter",
  metres: "meter",
  m2: "m2",
  "m²": "m2",
  sqm: "m2",
  sqmeters: "m2",
  sqmeter: "m2",
  m3: "m3",
  "m³": "m3",
  cbm: "m3",
  cum: "m3",
  hr: "Hour",
  hrs: "Hour",
  hours: "Hour",
  days: "Day",
  weeks: "Week",
  months: "Month",
  years: "Year",
  quarters: "Quarter",
};

export function normalizeUoM(
  raw: string,
  options: readonly { value: string; label: string }[],
  canonical: string
): string {
  const candidate = raw.trim();
  if (candidate === "") return canonical;

  const key = candidate.toLowerCase();

  const aliased = UOM_ALIASES[key];
  if (aliased) {
    const resolved = options.find(
      (option) => option.value.toLowerCase() === aliased.toLowerCase()
    );
    if (resolved) return resolved.value;
  }

  const match = options.find((option) => key === option.value.toLowerCase());
  return match ? match.value : canonical;
}

function parseSubItems(text: string): { description: string; subItems: string[] } {
  const lines = text.split("\n").filter((line) => line.trim());
  const mainParts: string[] = [];
  const bullets: string[] = [];

  for (const line of lines) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      bullets.push(trimmed.slice(2).trim());
    } else {
      mainParts.push(trimmed);
    }
  }

  return { description: mainParts.join(" "), subItems: bullets };
}

export function isPurchaseOrderPage(page: AppPage): boolean {
  return page === "po" || page === "po-drafts" || page === "po-archive";
}

export function purchaseOrderTab(page: AppPage): "editor" | "drafts" | "archive" {
  if (page === "po-drafts") return "drafts";
  if (page === "po-archive") return "archive";
  return "editor";
}

export function isAdminPage(page: AppPage): boolean {
  return page === "reports" || page.startsWith("admin-");
}


function RouteLoading() {
  return (
    <div
      className="flex min-h-[240px] items-center justify-center px-5"
      aria-label="Loading"
      data-route-loading=""
    >
      <div className="h-8 w-48 animate-pulse rounded-md bg-paper-muted" />
    </div>
  );
}

function App() {
  const [page, setPage] = useState<AppPage>("home");
  const [environment, setEnvironment] = useState<AppEnvironment>("production");
  const environmentRequested = useRef(false);
  useEffect(() => {
    if (environmentRequested.current) return;
    environmentRequested.current = true;
    if (typeof Environment !== "function") return;
    try {
      void Promise.resolve(Environment())
        .then((value: unknown) => {
          setEnvironment(normalizeAppEnvironment(value));
        })
        .catch(() => {});
    } catch {
    }
  }, []);
  const [settingsOrigin, setSettingsOrigin] = useState<SettingsOrigin>(null);
  const [selectedQuotation, setSelectedQuotation] = useState<{
    id: number;
    revision: number;
  } | null>(null);
  const [poSelectorOpen, setPOSelectorOpen] = useState(false);
  const [poSelectorMode, setPOSelectorMode] = useState<"entry" | "repair" | "link">("entry");
  const [poSelectorRepairID, setPOSelectorRepairID] = useState<number | null>(null);
  const [poSelectorReceivedDate, setPOSelectorReceivedDate] = useState<string | undefined>(undefined);
  const [pendingLinkTarget, setPendingLinkTarget] = useState<{
    quotationId: number;
    revisionNumber: number;
  } | null>(null);
  const linkAttemptRef = useRef<{
    resolve: () => void;
    reject: (error: unknown) => void;
  } | null>(null);
  const [linkTaxPrompt, setLinkTaxPrompt] =
    useState<PurchaseOrderLinkTaxPrompt | null>(null);

  const [featuresTutorial, setFeaturesTutorial] =
    useState<FeaturesTutorialCompletion>({ ...EMPTY_FEATURES_TUTORIAL });
  const [activeTutorial, setActiveTutorial] =
    useState<FeaturesTutorialWorkspace | null>(null);
  const [tutorialForceStart, setTutorialForceStart] =
    useState<FeaturesTutorialWorkspace | null>(null);
  const [tutorialLinked, setTutorialLinked] = useState(false);
  const [tutorialSelectorOpen, setTutorialSelectorOpen] = useState(false);
  const [tutorialReveal, setTutorialReveal] = useState<string | null>(null);
  const { pushToast } = useToast();
  const poWorkspace = usePurchaseOrderWorkspace({
    onRefreshError: (error) =>
      pushToast(
        "error",
        errorMessage(
          error,
          "The saved purchase order could not be reloaded, so the archive is shown."
        )
      ),
  });
  const closePurchaseOrder = poWorkspace.close;
  const [user, setUser] = useState<SignedInUser | null>(null);
  const [pageHistoryStack, setPageHistoryStack] = useState<AppPage[]>([]);
  const [reportsOpened, setReportsOpened] = useState(false);
  const [reportMutationEpoch, setReportMutationEpoch] = useState(0);
  const invalidateReports = useCallback(() => {
    setReportMutationEpoch((current) => current + 1);
  }, []);
  const [poShellActions, setPoShellActions] = useState<POEditorShellActions | null>(null);
  const scrollPositions = useRef(new Map<AppPage, number>());
  const saveScroll = useCallback((current: AppPage) => {
    try {
      scrollPositions.current.set(current, window.scrollY);
    } catch {
    }
  }, []);
  const navigatePage = useCallback(
    (next: AppPage) => {
      saveScroll(page);
      setPageHistoryStack((history) => pushHistory(history, page, next));
      if (
        page === "po" &&
        next !== "po" &&
        next !== "po-settings" &&
        next !== "settings"
      ) {
        closePurchaseOrder();
      }
      if (next === "reports" && user?.Role === "admin") setReportsOpened(true);
      if (next === "home") setSettingsOrigin(null);
      setPage(next);
      if (next === "create" && page !== "create") {
        void ClearRevisionContext().catch(() => undefined);
      }
    },
    [closePurchaseOrder, page, saveScroll, user?.Role]
  );
  const [editingQuote, setEditingQuote] = useState<{
    number: string;
    revision: number;
    correction: boolean;
    reason: string;
  } | null>(null);

  const nextKey = useRef(1);
  const nextSubId = useRef(1);
  const nextItemNoRef = useRef({ next: 2 });
  const [editingSource, setEditingSource] = useState<{
    quotationId: number;
    revision: number;
  } | null>(null);
  const [boughtQuantities, setBoughtQuantities] = useState<
    ReadonlyMap<string, number>
  >(() => new Map());
  const [items, setItems] = useState<EditorItem[]>([newItem(0, "", 1)]);
  const lineSelection = useQuotationLineSelection(items, setItems);
  const [details, setDetails] = useState<DetailsState>(DEFAULT_DETAILS);
  const [pristineSubject, setPristineSubject] = useState<string | null>("");

  const subject = details.subject.trim();
  const dirty =
    editingQuote !== null ||
    (subject !== "" && subject !== (pristineSubject ?? "")) ||
    details.recipientName.trim() !== "" ||
    details.note.trim() !== "" ||
    items.some(
      (item) =>
        item.description.trim() !== "" ||
        item.unitPrice.trim() !== "" ||
        item.bullets.some((line) => line.trim() !== "") ||
        item.subItems.some((sub) => sub.description.trim() !== "")
    );

  const [companyDirty, setCompanyDirty] = useState(false);
  const poLeave = usePurchaseOrderLeaveGuard(page, navigatePage, {
    dirtyPages: { create: dirty, "admin-company": companyDirty },
    onDiscard: (source) => {
      if (source === "create") resetForm();
      if (source === "admin-company") setCompanyDirty(false);
    },
  });

  const openAccountSettings = useCallback(() => {
    if (isPurchaseOrderWorkspacePage(page)) {
      saveScroll(page);
      setPageHistoryStack((history) => pushHistory(history, page, "settings"));
      setSettingsOrigin(profileMenuContext(page, settingsOrigin));
      setPage("settings");
      return;
    }
    poLeave.request("settings", () => {
      saveScroll(page);
      setPageHistoryStack((history) => pushHistory(history, page, "settings"));
      setSettingsOrigin(profileMenuContext(page, settingsOrigin));
      setPage("settings");
    });
  }, [poLeave.request, page, saveScroll, settingsOrigin]);

  const openQuotationSettings = useCallback(() => {
    saveScroll(page);
    setPageHistoryStack((history) => pushHistory(history, page, "quotation-settings"));
    setSettingsOrigin("quotation");
    setPage("quotation-settings");
  }, [page, saveScroll]);

  const openPurchaseOrderSettings = useCallback(() => {
    saveScroll(page);
    setPageHistoryStack((history) => pushHistory(history, page, "po-settings"));
    setSettingsOrigin("purchase-order");
    setPage("po-settings");
  }, [page, saveScroll]);

  const navigateFromShell = useCallback(
    (next: AppPage) => {
      if (next === "settings") {
        openAccountSettings();
        return;
      }
      poLeave.request(next);
    },
    [openAccountSettings, poLeave.request]
  );

  const goBack = useCallback(() => {
    if (isSettingsPage(page)) {
      const { history, page: previous } = popHistory(pageHistoryStack);
      saveScroll(page);
      setPageHistoryStack(history);
      if (previous === "home") setSettingsOrigin(null);
      setPage(previous);
      return;
    }
    const { history, page: previous } = popHistory(pageHistoryStack);
    poLeave.request(previous, () => {
      saveScroll(page);
      setPageHistoryStack(history);
      if (page === "po" && previous !== "po") closePurchaseOrder();
      if (previous === "home") setSettingsOrigin(null);
      setPage(previous);
    });
  }, [closePurchaseOrder, page, pageHistoryStack, poLeave.request, saveScroll]);

  const [customerId, setCustomerId] = useState(2);
  const [customerOptions, setCustomerOptions] = useState<{ value: number; label: string }[]>([]);
  const [status, setStatus] = useState<StatusState>({ type: "idle", message: "" });
  const [confirmingNew, setConfirmingNew] = useState(false);
  const newConfirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pendingPaste, setPendingPaste] = useState<QuotationCopyPayload | null>(null);
  const [customerPreview, setCustomerPreview] = useState<CustomerPreview | null>(null);
  const [breakdown, setBreakdown] = useState<InternalBreakdown | null>(null);
  const [quotationHTML, setQuotationHTML] = useState<string | null>(null);
  const [activeDraftId, setActiveDraftId] = useState(0);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftCount, setDraftCount] = useState(0);
  const openSourceRepair = useCallback(() => {
    const record = poWorkspace.draft;
    if (record === null || record.State !== "saved") return;
    setPendingLinkTarget(null);
    setPOSelectorMode("repair");
    setPOSelectorRepairID(record.ID);
    setPOSelectorReceivedDate(undefined);
    setPOSelectorOpen(true);
  }, [poWorkspace.draft]);
  const closePOSourceSelector = useCallback(() => {
    linkAttemptRef.current = null;
    setLinkTaxPrompt(null);
    setPOSelectorOpen(false);
    setPOSelectorMode("entry");
    setPOSelectorRepairID(null);
    setPOSelectorReceivedDate(undefined);
  }, []);
  const openPurchaseOrder = useCallback(
    async (id: number) => {
      try {
        setPendingLinkTarget(null);
        const draft = await GetPurchaseOrder(id);
        poLeave.setDirty(false);
        poWorkspace.open(draft);
        setPage("po");
      } catch (error) {
        pushToast(
          "error",
          errorMessage(error, "The purchase order could not be opened.")
        );
      }
    },
    [poLeave, poWorkspace.open, pushToast]
  );
  const [sessionEnded, setSessionEnded] = useState(false);
  const endedUser = useRef<SignedInUser | null>(null);
  const userRef = useRef<SignedInUser | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);
  const [sessionCanRenew, setSessionCanRenew] = useState(false);
  const [sessionNow, setSessionNow] = useState(() => Date.now());
  const [renewingSession, setRenewingSession] = useState(false);
  const [renewError, setRenewError] = useState<string | null>(null);
  useEffect(() => {
    userRef.current = user;
  }, [user]);
  const [recoveryPending, setRecoveryPending] = useState<{
    snapshot: RecoverySnapshot;
    label: string;
  } | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const recoveryLoggedError = useRef(false);
  const recoveryTimer = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  const recoveryUserId = user?.ID ?? null;

  const clearRecoverySnapshot = useCallback((userID: number | null) => {
    if (recoveryTimer.current !== null) {
      clearTimeout(recoveryTimer.current);
      recoveryTimer.current = null;
    }
    if (userID === null || userID <= 0) return;
    try {
      void ClearRecovery(userID).catch((error: unknown) => {
        if (recoveryLoggedError.current) return;
        recoveryLoggedError.current = true;
        console.error("clear recovery snapshot failed", error);
      });
    } catch (error: unknown) {
      if (recoveryLoggedError.current) return;
      recoveryLoggedError.current = true;
      console.error("clear recovery snapshot failed", error);
    }
  }, []);
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings>(
    DEFAULT_WORKSPACE_SETTINGS
  );
  const settingsUserId = user?.ID ?? null;
  const defaultsAppliedFor = useRef<number | null>(null);
  useEffect(() => {
    if (settingsUserId === null) {
      setWorkspaceSettings(DEFAULT_WORKSPACE_SETTINGS);
      defaultsAppliedFor.current = null;
      return;
    }
    const next = readWorkspaceSettings(localSettingsStorage(), settingsUserId);
    setWorkspaceSettings(next);
    if (defaultsAppliedFor.current === settingsUserId) return;
    defaultsAppliedFor.current = settingsUserId;
    if (dirty || activeDraftId !== 0 || editingQuote !== null) return;
    setDetails({
      ...DEFAULT_DETAILS,
      ...quotationDefaultsFromSettings(next.quotation),
    });
    setPristineSubject(next.quotation.subject.trim());
  }, [settingsUserId]);
  const saveQuotationSettings = useCallback(
    (next: QuotationSettings) => {
      const storage = localSettingsStorage();
      writeQuotationSettings(storage, settingsUserId, next);
      setWorkspaceSettings(readWorkspaceSettings(storage, settingsUserId));
    },
    [settingsUserId]
  );
  const clearSavedQuotationSettings = useCallback(() => {
    const storage = localSettingsStorage();
    clearQuotationSettings(storage, settingsUserId);
    setWorkspaceSettings(readWorkspaceSettings(storage, settingsUserId));
  }, [settingsUserId]);
  const savePurchaseOrderSettings = useCallback(
    (next: PurchaseOrderSettings) => {
      const storage = localSettingsStorage();
      writePurchaseOrderSettings(storage, settingsUserId, next);
      setWorkspaceSettings(readWorkspaceSettings(storage, settingsUserId));
    },
    [settingsUserId]
  );
  const clearSavedPurchaseOrderSettings = useCallback(() => {
    const storage = localSettingsStorage();
    clearPurchaseOrderSettings(storage, settingsUserId);
    setWorkspaceSettings(readWorkspaceSettings(storage, settingsUserId));
  }, [settingsUserId]);

  const [checkingSession, setCheckingSession] = useState(true);

  const createPurchaseOrderFromQuotation = useCallback(
    async (quotationID: number, revision: number) => {
      poLeave.request("po", () => {
        poLeave.setDirty(false);
        poWorkspace.close();
        setPOSelectorMode("link");
        setPOSelectorRepairID(null);
        setPendingLinkTarget({
          quotationId: quotationID,
          revisionNumber: revision,
        });
        setPage("po");
      });
    },
    [poLeave.request, poLeave.setDirty, poWorkspace]
  );

  const closeQuotationFromDetail = useCallback(
    async (quotationID: number, reason: string) => {
      const updated = (await CloseQuotation(
        quotationID,
        reason
      )) as ArchivedQuotation;
      invalidateReports();
      return updated;
    },
    [invalidateReports]
  );

  const reopenQuotationFromDetail = useCallback(
    async (quotationID: number) => {
      const updated = (await ReopenQuotation(quotationID)) as ArchivedQuotation;
      invalidateReports();
      return updated;
    },
    [invalidateReports]
  );
  const [companyName, setCompanyName] = useState(DEFAULT_COMPANY_NAME);
  const [approvalRequired, setApprovalRequired] = useState(false);
  const [companyCurrency, setCompanyCurrency] = useState(DEFAULT_CURRENCY_CODE);
  const [currencyCatalogue, setCurrencyCatalogue] = useState<CurrencyInfo[] | null>(null);
  const [storedUoMs, setStoredUoMs] = useState<CompanyUnitOption[] | null>(null);
  const [unitsError, setUnitsError] = useState(false);
  const [canonicalUoM, setCanonicalUoM] = useState("");

  const signedIn = user !== null;

  const { state: updateState, dismiss: dismissUpdate } = useUpdateState(
    signedIn && environment !== "staging"
  );
  const { notes: whatsNew, dismiss: dismissWhatsNew } = useWhatsNew(signedIn);

  const loadCompany = useCallback(async () => {
    try {
      const profile = (await GetCompany()) as backend.CompanyProfile;
      if (profile?.LegalName?.trim()) setCompanyName(profile.LegalName.trim());
      setCompanyCurrency(normalizeCurrencyCode(profile?.Currency));
      setCanonicalUoM((profile?.CanonicalUoM ?? "").trim());
      setApprovalRequired(Boolean(profile?.approvalRequired));
    } catch {
    }
  }, []);

  useEffect(() => {
    if (signedIn) void loadCompany();
    else {
      setCompanyName(DEFAULT_COMPANY_NAME);
      setCompanyCurrency(DEFAULT_CURRENCY_CODE);
      setCanonicalUoM("");
      setApprovalRequired(false);
    }
  }, [signedIn, loadCompany]);

  const loadCatalogue = useCallback(async () => {
    try {
      const catalogue = (await GetCurrencyCatalogue()) as CurrencyInfo[];
      setCurrencyCatalogue(catalogue);
    } catch {
      setCurrencyCatalogue((prev) => prev);
    }
  }, []);

  useEffect(() => {
    if (!signedIn) {
      setCurrencyCatalogue(null);
      return;
    }
    let active = true;
    void loadCatalogue().then(() => {
      if (!active) setCurrencyCatalogue(null);
    });
    return () => {
      active = false;
    };
  }, [signedIn, loadCatalogue]);

  const loadUnits = useCallback(async () => {
    try {
      const units = (await GetCompanyUnits()) as { Value: string; Label: string }[];
      setStoredUoMs((units ?? []).map((unit) => ({ value: unit.Value, label: unit.Label })));
      setUnitsError(false);
    } catch {
      setUnitsError(true);
    }
  }, []);

  useEffect(() => {
    if (!signedIn) {
      setStoredUoMs(null);
      setUnitsError(false);
      return;
    }
    void loadUnits();
  }, [signedIn, loadUnits]);

  const liveEntry: CurrencyInfo | null = useMemo(
    () => resolveLiveEntry(currencyCatalogue, companyCurrency, IDR_FALLBACK_ENTRY),
    [currencyCatalogue, companyCurrency]
  );

  const blankPODraft = useMemo(
    () =>
      blankPurchaseOrderDraft({
        currency: liveEntry?.code ?? companyCurrency,
        taxZone: workspaceSettings.quotation.taxZone,
        taxType: workspaceSettings.quotation.taxType,
        serviceCategory:
          workspaceSettings.quotation.taxType === "Services"
            ? workspaceSettings.quotation.serviceCategory
            : "",
        receivedDate:
          workspaceSettings.purchaseOrder.receivedDate !== ""
            ? workspaceSettings.purchaseOrder.receivedDate
            : todayWIB(),
        paymentTerms: workspaceSettings.purchaseOrder.paymentTerms,
        incoterms: workspaceSettings.purchaseOrder.incoterms,
      }),
    [liveEntry?.code, companyCurrency, workspaceSettings]
  );
  const poDraft = poWorkspace.draft ?? blankPODraft;

  const poEntry = useMemo(
    () =>
      poDraft === null
        ? null
        : resolveLiveEntry(
            currencyCatalogue,
            poDraft.Currency,
            IDR_FALLBACK_ENTRY
          ),
    [currencyCatalogue, poDraft]
  );

  const tutorialReviewDto = useMemo(
    () => (liveEntry === null ? null : buildTutorialReview(liveEntry)),
    [liveEntry]
  );
  const tutorialLinkedOrder = useMemo(
    () => (liveEntry === null ? null : buildTutorialOrder(liveEntry)),
    [liveEntry]
  );

  const canonicalUnit = useMemo(() => {
    if (storedUoMs === null) return canonicalUoM;
    if (canonicalUoM !== "" && storedUoMs.some((unit) => unit.value === canonicalUoM)) {
      return canonicalUoM;
    }
    return storedUoMs[0]?.value ?? "";
  }, [canonicalUoM, storedUoMs]);

  useEffect(() => {
    if (storedUoMs === null) return;
    const fallback = canonicalUnit;
    if (fallback === "") return;
    setItems((prev) => {
      const empty = prev.some(
        (item) => item.uom === "" || item.subItems.some((sub) => sub.uom === "")
      );
      if (!empty) return prev;
      return prev.map((item) => ({
        ...item,
        uom: item.uom === "" ? fallback : item.uom,
        subItems: item.subItems.map((sub) =>
          sub.uom === "" ? { ...sub, uom: fallback } : sub
        ),
      }));
    });
  }, [storedUoMs, canonicalUnit]);

  useEffect(() => {
    try {
      RestoreSession()
        .then((restored) => setUser(restored as SignedInUser))
        .catch(() => setUser(null))
        .finally(() => setCheckingSession(false));
    } catch {
      setUser(null);
      setCheckingSession(false);
    }
  }, []);

  const clearPreview = useCallback(() => {
    setCustomerPreview(null);
    setBreakdown(null);
    setQuotationHTML(null);
  }, []);

  const resetForm = useCallback(() => {
    nextKey.current = 1;
    nextSubId.current = 1;
    nextItemNoRef.current = { next: 2 };
    setItems([newItem(0, canonicalUnit, 1)]);
    setEditingSource(null);
    setBoughtQuantities(new Map());
    setDetails({
      ...DEFAULT_DETAILS,
      ...quotationDefaultsFromSettings(workspaceSettings.quotation),
    });
    setPristineSubject(workspaceSettings.quotation.subject.trim());
    setCustomerId((current) => pickCustomerId(customerOptions, current));
    setEditingQuote(null);
    setActiveDraftId(0);
    setDraftSavedAt(null);
    void ClearRevisionContext().catch(() => undefined);
    void ClearDraftContext().catch(() => undefined);
    clearRecoverySnapshot(userRef.current?.ID ?? null);
    setRecoveryPending(null);
    clearPreview();
    setStatus({ type: "idle", message: "" });
  }, [clearPreview, clearRecoverySnapshot, customerOptions, canonicalUnit, workspaceSettings.quotation]);

  useEffect(() => {
    setRecoveryPending(null);
    setRecoveryError(null);
    setRecoveryBusy(false);
    recoveryLoggedError.current = false;
    if (recoveryUserId === null) return;
    let cancelled = false;
    const load = async () => {
      try {
        const raw = await LoadRecovery(recoveryUserId);
        if (cancelled || userRef.current?.ID !== recoveryUserId) return;
        const snapshot = parseRecoverySnapshot(raw);
        if (snapshot === null || dirtyRef.current) return;
        setRecoveryPending({ snapshot, label: recoveryLabel(snapshot) });
      } catch (error: unknown) {
        if (recoveryLoggedError.current) return;
        recoveryLoggedError.current = true;
        console.error("load recovery snapshot failed", error);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [recoveryUserId]);

  useEffect(() => {
    if (!signedIn || recoveryUserId === null) return;
    if (!dirty || recoveryPending !== null) return;
    const timer = window.setTimeout(() => {
      recoveryTimer.current = null;
      const payload = JSON.stringify(
        buildRecoverySnapshot(
          { items, details, customerId },
          new Date().toISOString()
        )
      );
      const logFailure = (error: unknown) => {
        if (recoveryLoggedError.current) return;
        recoveryLoggedError.current = true;
        console.error("save recovery snapshot failed", error);
      };
      try {
        void SaveRecovery(recoveryUserId, payload).catch(logFailure);
      } catch (error: unknown) {
        logFailure(error);
      }
    }, RECOVERY_DEBOUNCE_MS);
    recoveryTimer.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (recoveryTimer.current === timer) recoveryTimer.current = null;
    };
  }, [items, details, customerId, signedIn, recoveryUserId, dirty, recoveryPending]);

  const applyRecoveryDraft = useCallback(
    (restored: DraftPayload) => {
      const numbered = numberMissingItems(restored.items);
      nextItemNoRef.current = { next: numbered.nextItemNo };
      nextKey.current = numbered.items.length;
      nextSubId.current =
        numbered.items.reduce(
          (highest, item) =>
            Math.max(highest, ...item.subItems.map((sub) => sub.id)),
          0
        ) + 1;
      setItems(numbered.items);
      setEditingSource(null);
      setBoughtQuantities(new Map());
      setDetails({ ...restored.details, discountPercent: 0 });
      setPristineSubject(null);
      setCustomerId(
        restored.customerId || pickCustomerId(customerOptions, customerId)
      );
      setEditingQuote(null);
      setActiveDraftId(0);
      setDraftSavedAt(null);
      void ClearRevisionContext().catch(() => undefined);
      void ClearDraftContext().catch(() => undefined);
      clearPreview();
      setStatus({ type: "idle", message: "" });
      setPage("create");
    },
    [clearPreview, customerOptions, customerId]
  );

  const handleRestoreRecovery = useCallback(() => {
    const pending = recoveryPending;
    if (pending === null) return;
    applyRecoveryDraft(pending.snapshot.draft);
    setRecoveryPending(null);
    setRecoveryError(null);
    clearRecoverySnapshot(userRef.current?.ID ?? null);
  }, [applyRecoveryDraft, clearRecoverySnapshot, recoveryPending]);

  const handleDiscardRecovery = useCallback(async () => {
    if (recoveryPending === null) return;
    const userID = userRef.current?.ID ?? null;
    setRecoveryBusy(true);
    setRecoveryError(null);
    try {
      if (userID !== null) await ClearRecovery(userID);
      setRecoveryPending(null);
    } catch (error: unknown) {
      setRecoveryError(
        errorMessage(error, "The unsaved work could not be discarded.")
      );
    } finally {
      setRecoveryBusy(false);
    }
  }, [recoveryPending]);

  const loadCustomers = useCallback(async () => {
    try {
      const rows = (await ListCustomers()) as backend.ManagedClient[];
      const options = rows.map((row) => ({ value: row.Code, label: row.Name }));
      setCustomerOptions(options);
      setCustomerId((current) => pickCustomerId(options, current));
    } catch {
    }
  }, []);

  useEffect(() => {
    if (signedIn) void loadCustomers();
  }, [signedIn, loadCustomers]);

  const clearWorkspace = useCallback(() => {
    resetForm();
    setCompanyDirty(false);
    setSettingsOrigin(null);
    closePurchaseOrder();
    setPageHistoryStack([]);
    setPoShellActions(null);
    scrollPositions.current.clear();
    setReportsOpened(false);
    setReportMutationEpoch(0);
    setPage("home");
  }, [closePurchaseOrder, resetForm]);

  const adoptActiveUser = useCallback(
    (next: SignedInUser) => {
      if (userRef.current !== null && !sameUser(userRef.current, next)) {
        clearWorkspace();
      }
      setUser(next);
    },
    [clearWorkspace]
  );

  const handleSignOut = useCallback(async () => {
    try {
      await Logout();
    } catch {
    } finally {
      endedUser.current = null;
      setSessionEnded(false);
      clearRecoverySnapshot(userRef.current?.ID ?? null);
      setUser(null);
      setSessionExpiresAt(null);
      setSessionCanRenew(false);
      setRenewError(null);
      clearWorkspace();
    }
  }, [clearWorkspace, clearRecoverySnapshot]);

  const handleSignedIn = useCallback(
    (next: SignedInUser) => {
      if (endedUser.current !== null && !sameUser(endedUser.current, next)) {
        clearWorkspace();
      }
      endedUser.current = null;
      setSessionEnded(false);
      setRenewError(null);
      setUser(next);
    },
    [clearWorkspace]
  );

  useEffect(() => {
    if (!signedIn) {
      setSessionExpiresAt(null);
      setSessionCanRenew(false);
      setRenewError(null);
      return;
    }
    const timer = window.setInterval(() => {
      void (async () => {
        setSessionNow(Date.now());
        try {
          const status = (await CheckSession()) as SessionStatus;
          if (status.State === "active") {
            if (status.User) adoptActiveUser(status.User as SignedInUser);
            setSessionExpiresAt(status.ExpiresAt || null);
            setSessionCanRenew(Boolean(status.CanRenew));
            return;
          }
          if (!isSessionEnd(status.State)) return;
          endedUser.current = userRef.current;
          setSessionEnded(true);
          setUser(null);
          setSessionExpiresAt(null);
          setSessionCanRenew(false);
          pushToast(
            "error",
            "Your session ended. Sign in to continue where you left off."
          );
        } catch {
        }
      })();
    }, 60000);
    return () => window.clearInterval(timer);
  }, [adoptActiveUser, signedIn, pushToast]);

  const handleRenewSession = useCallback(async () => {
    setRenewingSession(true);
    setRenewError(null);
    try {
      const status = (await RenewSession()) as SessionStatus;
      setSessionNow(Date.now());
      if (status.State === "active") {
        if (status.User) adoptActiveUser(status.User as SignedInUser);
        setSessionExpiresAt(status.ExpiresAt || null);
        setSessionCanRenew(Boolean(status.CanRenew));
        pushToast("success", "Your session was extended.");
        return;
      }
      if (!isSessionEnd(status.State)) {
        setRenewError(
          status.Message ||
            "The session could not be renewed. Keep working; we will try again."
        );
        return;
      }
      endedUser.current = userRef.current;
      setSessionEnded(true);
      setUser(null);
      setSessionExpiresAt(null);
      setSessionCanRenew(false);
      pushToast(
        "error",
        "Your session ended. Sign in to continue where you left off."
      );
    } catch {
      setRenewError(
        "The session could not be renewed. Keep working; we will try again."
      );
    } finally {
      setRenewingSession(false);
    }
  }, [adoptActiveUser, pushToast]);

  const handleNewQuotation = useCallback(() => {
    if (newConfirmTimer.current) clearTimeout(newConfirmTimer.current);
    setConfirmingNew(false);
    resetForm();
    setPage("create");
  }, [resetForm]);

  const refreshDraftCount = useCallback(async () => {
    try {
      const rows = (await ListDrafts()) as DraftSummaryDTO[];
      setDraftCount(rows?.length ?? 0);
    } catch {}
  }, []);

  useEffect(() => {
    if (!signedIn) {
      setDraftCount(0);
      return;
    }
    void refreshDraftCount();
  }, [signedIn, refreshDraftCount]);

  useEffect(() => {
    if (signedIn && page === "drafts") void refreshDraftCount();
  }, [signedIn, page, refreshDraftCount]);

  useEffect(() => {
    const y = scrollPositions.current.get(page) ?? 0;
    try {
      window.scrollTo(0, y);
    } catch {
    }
  }, [page]);

  const selectedCustomerName = useMemo(
    () => customerOptions.find((option) => option.value === customerId)?.label ?? "",
    [customerOptions, customerId]
  );

  const handleSaveDraft = useCallback(async () => {
    if (activeTutorial === "quotation") {
      pushToast("info", TUTORIAL_PRACTICE_COPY);
      return;
    }
    setSavingDraft(true);
    try {
      const id = await SaveDraft({
        Label: details.subject.trim(),
        Subject: details.subject.trim(),
        CustomerName: selectedCustomerName,
        Payload: JSON.stringify({ items, details, customerId }),
        ID: activeDraftId,
        ItemCount: countDraftItems(items),
        CustomerID: customerId,
      });
      setActiveDraftId(id);
      setDraftSavedAt(new Date().toISOString());
      void SetDraftContext(id).catch(() => undefined);
      setDraftCount((count) => (activeDraftId === 0 ? count + 1 : count));
      clearRecoverySnapshot(userRef.current?.ID ?? null);
      pushToast(
        "success",
        activeDraftId === 0
          ? "Draft saved. Find it under Drafts whenever you need it."
          : "Draft updated."
      );
    } catch (error: unknown) {
      pushToast(
        "error",
        errorMessage(error, "We couldn't save this draft. Try again.")
      );
    } finally {
      setSavingDraft(false);
    }
  }, [items, details, customerId, selectedCustomerName, activeDraftId, pushToast, clearRecoverySnapshot, activeTutorial]);

  const handleOpenDraft = useCallback(
    async (id: number) => {
      try {
        const draft = (await GetDraft(id)) as backend.DraftDTO;
        const blocked = currencyEditBlockMessage(draft.Currency, companyCurrency, {
          kind: "draft",
          name: draft.Label || draft.Subject,
        });
        if (blocked) {
          pushToast("error", blocked);
          return;
        }
        const restored = parseDraftPayload(draft.Payload);
        if (!restored) {
          pushToast(
            "error",
            "This draft couldn't be read, so nothing was overwritten. Delete it and start again."
          );
          return;
        }
        void ClearRevisionContext().catch(() => undefined);
        const numbered = numberMissingItems(restored.items);
        nextItemNoRef.current = { next: numbered.nextItemNo };
        nextKey.current = numbered.items.length;
        nextSubId.current =
          numbered.items.reduce(
            (highest, item) =>
              Math.max(
                highest,
                ...item.subItems.map((sub) => sub.id)
              ),
            0
          ) + 1;
        setItems(numbered.items);
        setEditingSource(null);
        setBoughtQuantities(new Map());
        setDetails({ ...restored.details, discountPercent: 0 });
        setPristineSubject(null);
        setCustomerId(
          restored.customerId ||
            draft.CustomerID ||
            pickCustomerId(customerOptions, customerId)
        );
        setEditingQuote(null);
        setActiveDraftId(draft.ID ?? id);
        await SetDraftContext(id).catch(() => undefined);
        setDraftSavedAt(draft.UpdatedAt ?? null);
        clearPreview();
        setStatus({ type: "idle", message: "" });
        setPage("create");
        pushToast("info", "Draft opened. Save again to update it.");
      } catch (error: unknown) {
        console.error("open draft failed", error);
        pushToast("error", "We couldn't open that draft. Try again.");
      }
    },
    [clearPreview, companyCurrency, customerId, customerOptions, pushToast]
  );

  useEffect(
    () => () => {
      if (newConfirmTimer.current) clearTimeout(newConfirmTimer.current);
    },
    []
  );

  const applyCopyPayload = useCallback(
    (payload: QuotationCopyPayload) => {
      const applied = applyQuotationCopy(payload, customerOptions);
      if (!applied.ok) {
        pushToast("error", unknownCustomerMessage(applied.customerCode));
        return;
      }
      void ClearRevisionContext().catch(() => undefined);
      void ClearDraftContext().catch(() => undefined);
      nextKey.current = applied.items.length;
      nextSubId.current = applied.nextSubId;
      nextItemNoRef.current = { next: nextItemNo(applied.items) };
      setItems(applied.items);
      setEditingSource(null);
      setBoughtQuantities(new Map());
      setDetails({ ...applied.details, discountPercent: 0 });
      setPristineSubject(null);
      setCustomerId(applied.customerCode);
      setEditingQuote(null);
      setActiveDraftId(0);
      setDraftSavedAt(null);
      setPendingPaste(null);
      clearPreview();
      setStatus({ type: "idle", message: "" });
      pushToast("success", pasteSuccessMessage(payload));
    },
    [customerOptions, clearPreview, pushToast]
  );

  const handleCopyPasteCapture = useCallback(
    (event: React.ClipboardEvent<HTMLDivElement>) => {
      if (activeTutorial === "quotation") return;
      const raw = event.clipboardData?.getData("text");
      const decision = resolveCopyPasteText(raw, {
        dirty,
        customerOptions,
        liveCurrency: companyCurrency,
      });
      if (decision.action === "ignore") return;
      event.preventDefault();
      event.stopPropagation();
      if (decision.action === "refuse-currency-mismatch") {
        pushToast(
          "error",
          currencyMismatchMessage(decision.payloadCurrency, decision.liveCurrency)
        );
        return;
      }
      if (decision.action === "refuse-missing-currency") {
        pushToast("error", missingCurrencyMessage());
        return;
      }
      if (decision.action === "refuse-unknown-customer") {
        pushToast("error", unknownCustomerMessage(decision.customerCode));
        return;
      }
      if (decision.action === "confirm") {
        setPendingPaste(decision.payload);
        return;
      }
      applyCopyPayload(decision.payload);
    },
    [dirty, customerOptions, companyCurrency, pushToast, applyCopyPayload, activeTutorial]
  );

  const handleOpenQuotation = useCallback((id: number, revision: number) => {
    setSelectedQuotation({ id, revision });
    setPage("detail");
  }, []);

  const handleEditQuotation = useCallback(
    async (quotation: ArchivedQuotation) => {
      const blocked = currencyEditBlockMessage(quotation.Currency, companyCurrency, {
        kind: "revision",
        quoteNumber: quotation.QuoteNumber,
        revision: quotation.RevisionNumber,
      });
      if (blocked) {
        pushToast("error", blocked);
        return;
      }
      try {
        await SetRevisionContext(
          quotation.QuoteNumber,
          quotation.RevisionNumber + 1
        );
        const draft = archivedToEditorDraft(quotation);
        nextKey.current = draft.items.length;
        nextSubId.current = 1;
        nextItemNoRef.current = { next: nextItemNo(draft.items) };
        setItems(
          draft.items.map((item, index) => ({
            ...item,
            key: index,
            subItems: item.subItems.map((sub) => ({ ...sub, id: nextSubId.current++ })),
          }))
        );
        setBoughtQuantities(new Map());
        setEditingSource({
          quotationId: quotation.ID,
          revision: quotation.RevisionNumber,
        });
        setDetails(draft.details);
        setPristineSubject(null);
        setCustomerId(draft.customerCode);
        setEditingQuote({
          number: quotation.QuoteNumber,
          revision: quotation.RevisionNumber + 1,
          correction: false,
          reason: "",
        });
        setActiveDraftId(0);
        setDraftSavedAt(null);
        void ClearDraftContext().catch(() => undefined);
        clearPreview();
        setStatus({ type: "idle", message: "" });
        setPage("create");
        pushToast(
          "info",
          `Editing ${quotation.QuoteNumber}. Exporting will create revision ${String(
            quotation.RevisionNumber + 1
          ).padStart(2, "0")}.`
        );
      } catch {
        pushToast("error", "We couldn't start editing this quotation. Try again.");
      }
    },
    [clearPreview, companyCurrency, pushToast]
  );

  const handleCorrectQuotation = useCallback(
    async (quotation: ArchivedQuotation, reason: string) => {
      const blocked = currencyEditBlockMessage(quotation.Currency, companyCurrency, {
        kind: "revision",
        quoteNumber: quotation.QuoteNumber,
        revision: quotation.RevisionNumber,
      });
      if (blocked) {
        pushToast("error", blocked);
        return;
      }
      try {
        await SetCorrectionContext(
          quotation.ID,
          quotation.QuoteNumber,
          quotation.RevisionNumber,
          reason
        );
        const draft = archivedToEditorDraft(quotation);
        nextKey.current = draft.items.length;
        nextSubId.current = 1;
        nextItemNoRef.current = { next: nextItemNo(draft.items) };
        setItems(
          draft.items.map((item, index) => ({
            ...item,
            key: index,
            subItems: item.subItems.map((sub) => ({ ...sub, id: nextSubId.current++ })),
          }))
        );
        setBoughtQuantities(new Map());
        setEditingSource({
          quotationId: quotation.ID,
          revision: quotation.RevisionNumber,
        });
        setDetails(draft.details);
        setPristineSubject(null);
        setCustomerId(draft.customerCode);
        setEditingQuote({
          number: quotation.QuoteNumber,
          revision: quotation.RevisionNumber,
          correction: true,
          reason,
        });
        setActiveDraftId(0);
        setDraftSavedAt(null);
        void ClearDraftContext().catch(() => undefined);
        clearPreview();
        setStatus({ type: "idle", message: "" });
        setPage("create");
        pushToast(
          "info",
          `Correcting Rev ${String(quotation.RevisionNumber).padStart(
            2,
            "0"
          )} in place. Exporting replaces this revision; the old QR becomes superseded.`
        );
      } catch (error: unknown) {
        pushToast(
          "error",
          errorMessage(
            error,
            "We couldn't start correcting this quotation. Try again."
          )
        );
        throw error;
      }
    },
    [clearPreview, companyCurrency, pushToast]
  );

  const pendingHomeFinalSave = useRef<{ poId: number; at: number } | null>(null);
  useEffect(() => {
    const pending = pendingHomeFinalSave.current;
    if (pending === null || poShellActions === null) return;
    if (Date.now() - pending.at > 15_000) {
      pendingHomeFinalSave.current = null;
      return;
    }
    if (poWorkspace.draft?.ID !== pending.poId) return;
    pendingHomeFinalSave.current = null;
    if (poShellActions.mode === "draft" && poShellActions.unresolvedCount === 0) {
      poShellActions.onFinalSave();
    }
  }, [poShellActions, poWorkspace.draft]);
  const reissueQuotation = useCallback(
    async (quotationID: number) => {
      try {
        const quotation = (await GetQuotation(quotationID)) as ArchivedQuotation;
        await handleEditQuotation(quotation);
      } catch (error: unknown) {
        pushToast("error", errorMessage(error, "The quotation could not be opened."));
      }
    },
    [handleEditQuotation, pushToast]
  );
  const runHomeAction = useCallback(
    (action: NextUpAction) => {
      switch (action.kind) {
        case "fix-po":
          poLeave.request("po", () => void openPurchaseOrder(action.poId));
          return;
        case "final-save":
          poLeave.request("po", () => {
            pendingHomeFinalSave.current = { poId: action.poId, at: Date.now() };
            void openPurchaseOrder(action.poId);
          });
          return;
        case "create-po":
          void createPurchaseOrderFromQuotation(action.quotationId, action.revision);
          return;
        case "reissue":
          poLeave.request("create", () => void reissueQuotation(action.quotationId));
          return;
        case "resume":
          poLeave.request("create", () => void handleOpenDraft(action.draftId));
          return;
      }
    },
    [poLeave, openPurchaseOrder, createPurchaseOrderFromQuotation, reissueQuotation, handleOpenDraft]
  );
  const startBlankPurchaseOrder = useCallback(() => {
    poLeave.request("po", () => {
      poLeave.setDirty(false);
      poWorkspace.close();
      setPendingLinkTarget(null);
      setPOSelectorMode("entry");
      setPOSelectorRepairID(null);
      setPage("po");
    });
  }, [poLeave, poWorkspace]);

  useEffect(() => {
    clearPreview();
    setStatus((current) => (current.type === "idle" ? current : { type: "idle", message: "" }));
  }, [items, details, customerId, clearPreview]);

  const handleAddItem = useCallback(() => {
    setItems((prev) => [
      ...prev,
      newItem(nextKey.current++, canonicalUnit, takeItemNo(nextItemNoRef.current)),
    ]);
  }, [canonicalUnit]);

  const handleRemoveItem = useCallback((key: number) => {
    setItems((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((item) => item.key !== key);
    });
  }, []);

  const handleItemChange = useCallback(
    (key: number, field: keyof EditorItem, value: string | string[] | boolean) => {
      setItems((prev) =>
        prev.map((item) => (item.key === key ? { ...item, [field]: value } : item))
      );
    },
    []
  );

  const handleAddBullet = useCallback((key: number) => {
    setItems((prev) =>
      prev.map((item) =>
        item.key === key ? { ...item, bullets: [...item.bullets, ""] } : item
      )
    );
  }, []);

  const handleRemoveBullet = useCallback(
    (key: number, bulletIndex: number) => {
      setItems((prev) =>
        prev.map((item) =>
          item.key === key
            ? {
                ...item,
                bullets: item.bullets.filter((_, i) => i !== bulletIndex),
              }
            : item
        )
      );
    },
    []
  );

  const handleBulletChange = useCallback(
    (key: number, bulletIndex: number, value: string) => {
      setItems((prev) =>
        prev.map((item) =>
          item.key === key
            ? {
                ...item,
                bullets: item.bullets.map((line, i) =>
                  i === bulletIndex ? value : line
                ),
              }
            : item
        )
      );
    },
    []
  );

  const handleEnableSubItems = useCallback((key: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.key !== key) return item;
        const lines = item.bullets.filter((line) => line.trim() !== "");
        const taken = takeSubNos(item, Math.max(1, lines.length));
        const converted = lines.map((line, index) =>
          newSubItem(nextSubId.current++, line.trim(), canonicalUnit, taken.nos[index])
        );
        return {
          ...item,
          bullets: [],
          qty: "1",
          uom: canonicalUnit,
          showSubPrices: false,
          nextSubNo: taken.nextSubNo,
          subItems:
            converted.length > 0
              ? converted
              : [
                  newSubItem(
                    nextSubId.current++,
                    "",
                    canonicalUnit,
                    taken.nos[0]
                  ),
                ],
        };
      })
    );
  }, [canonicalUnit]);

  const handleDisableSubItems = useCallback((key: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.key !== key) return item;
        const lines = item.subItems
          .map((sub) => sub.description.trim())
          .filter((line) => line !== "");
        return { ...item, bullets: lines, subItems: [], showSubPrices: false };
      })
    );
  }, []);

  const handleAddSubRow = useCallback((key: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.key !== key) return item;
        const taken = takeSubNos(item, 1);
        return {
          ...item,
          nextSubNo: taken.nextSubNo,
          subItems: [
            ...item.subItems,
            newSubItem(nextSubId.current++, "", canonicalUnit, taken.nos[0]),
          ],
        };
      })
    );
  }, [canonicalUnit]);

  const handleRemoveSubRow = useCallback((key: number, subId: number) => {
    setItems((prev) =>
      prev.map((item) =>
        item.key === key
          ? {
              ...item,
              subItems: item.subItems.filter((sub) => sub.id !== subId),
            }
          : item
      )
    );
  }, []);

  const handlePatchSubRow = useCallback(
    (key: number, subId: number, patch: Partial<EditorSubItem>) => {
      setItems((prev) =>
        prev.map((item) =>
          item.key === key
            ? {
                ...item,
                subItems: item.subItems.map((sub) =>
                  sub.id === subId ? { ...sub, ...patch } : sub
                ),
              }
            : item
        )
      );
    },
    []
  );

  const handleMoveSubRow = useCallback(
    (key: number, subId: number, direction: -1 | 1) => {
      setItems((prev) =>
        prev.map((item) => {
          if (item.key !== key) return item;
          const at = item.subItems.findIndex((sub) => sub.id === subId);
          const target = at + direction;
          if (at === -1 || target < 0 || target >= item.subItems.length) {
            return item;
          }
          const next = [...item.subItems];
          [next[at], next[target]] = [next[target], next[at]];
          return { ...item, subItems: next };
        })
      );
    },
    []
  );

  const handleMoveItem = useCallback((key: number, direction: -1 | 1) => {
    setItems((prev) => planBlockMove(prev, [lineRowKey(key)], direction)?.items ?? prev);
  }, []);

  const handleAddSubBullet = useCallback((key: number, subId: number) => {
    setItems((prev) =>
      prev.map((item) =>
        item.key === key
          ? {
              ...item,
              subItems: item.subItems.map((sub) =>
                sub.id === subId ? { ...sub, bullets: [...sub.bullets, ""] } : sub
              ),
            }
          : item
      )
    );
  }, []);

  const handleRemoveSubBullet = useCallback(
    (key: number, subId: number, bulletIndex: number) => {
      setItems((prev) =>
        prev.map((item) =>
          item.key === key
            ? {
                ...item,
                subItems: item.subItems.map((sub) =>
                  sub.id === subId
                    ? {
                        ...sub,
                        bullets: sub.bullets.filter((_, i) => i !== bulletIndex),
                      }
                    : sub
                ),
              }
            : item
        )
      );
    },
    []
  );

  const handleSubBulletChange = useCallback(
    (key: number, subId: number, bulletIndex: number, value: string) => {
      setItems((prev) =>
        prev.map((item) =>
          item.key === key
            ? {
                ...item,
                subItems: item.subItems.map((sub) =>
                  sub.id === subId
                    ? {
                        ...sub,
                        bullets: sub.bullets.map((line, i) =>
                          i === bulletIndex ? value : line
                        ),
                      }
                    : sub
                ),
              }
            : item
        )
      );
    },
    []
  );

  const handleSubRowPaste = useCallback(
    (key: number, event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      if (liveEntry === null) return;
      const raw = event.clipboardData.getData("text");
      if (!raw.includes("\t") && !raw.includes("\n")) return;
      event.preventDefault();
      const rows = splitRows(raw)
        .filter((row) => row.trim())
        .map(parseRow);
      const parsed = rows
        .map((cols) => {
          const margin = Math.min(
            Number.parseInt((cols[4] || "").replace(/\D/g, ""), 10) || 0,
            MAX_MARGIN_PERCENT
          );
          return {
            ...newSubItem(nextSubId.current++, "", canonicalUnit),
            description: (cols[0] || "").trim(),
            qty: (cols[1] || "").trim() || "1",
            uom: normalizeUoM(cols[2] || "", storedUoMs ?? [], canonicalUnit),
            unitCost: parsePasteMoneyCell(liveEntry, cols[3]),
            marginPercent: margin.toString(),
            marginEnabled: margin > 0,
          };
        })
        .filter((sub) => sub.description !== "");
      if (parsed.length === 0) return;
      setItems((prev) =>
        prev.map((item) => {
          if (item.key !== key) return item;
          const taken = takeSubNos(item, parsed.length);
          return {
            ...item,
            nextSubNo: taken.nextSubNo,
            subItems: [
              ...item.subItems,
              ...parsed.map((sub, index) => ({ ...sub, no: taken.nos[index] })),
            ],
          };
        })
      );
    },
    [liveEntry, storedUoMs, canonicalUnit]
  );

  const handlePaste = useCallback(
    (targetKey: number, event: React.ClipboardEvent<HTMLElement>) => {
      if (liveEntry === null) return;
      const raw = event.clipboardData.getData("text");
      if (!raw.includes("\t")) return;

      event.preventDefault();
      const rows = splitRows(raw)
        .filter((row) => row.trim())
        .map(parseRow);

      setItems((prev) => {
        const targetIndex = prev.findIndex((item) => item.key === targetKey);
        if (targetIndex === -1) return prev;

        const parsed = rows.map((cols) => {
          const { description, subItems: bullets } = parseSubItems(cols[0] || "");
          const margin = Math.min(
            Number.parseInt((cols[4] || "").replace(/\D/g, ""), 10) || 0,
            MAX_MARGIN_PERCENT
          );
          return {
            ...DEFAULT_ITEM,
            key: 0,
            description,
            bullets,
            uom: normalizeUoM(cols[1] || "", storedUoMs ?? [], canonicalUnit),
            qty: (cols[2] || "").trim() || "1",
            unitPrice: parsePasteMoneyCell(liveEntry, cols[3]),
            marginPercent: margin.toString(),
            marginEnabled: margin > 0,
          };
        });

        const first = {
          ...parsed[0],
          key: prev[targetIndex].key,
          no: prev[targetIndex].no,
        };
        const rest = parsed.slice(1).map((parsedItem, i) => ({
          ...parsedItem,
          key: nextKey.current + i,
          no: takeItemNo(nextItemNoRef.current),
        }));
        nextKey.current += rest.length;

        return [
          ...prev.slice(0, targetIndex),
          first,
          ...rest,
          ...prev.slice(targetIndex + 1),
        ];
      });
    },
    [liveEntry, storedUoMs, canonicalUnit]
  );

  const handlePrepare = useCallback(async () => {
    if (activeTutorial === "quotation") {
      pushToast("info", TUTORIAL_PRACTICE_COPY);
      return;
    }
    if (liveEntry === null) {
      pushToast("error", CURRENCY_UNKNOWN_TOAST);
      return;
    }
    setStatus({ type: "loading", message: "Validating quotation…" });

    const lineItems = buildQuotationItemInputs(items, canonicalUnit);

    const input = {
      Subject: details.subject,
      RecipientName: details.recipientName,
      DiscountPercent: details.discountPercent,
      TaxZone: details.taxZone,
      TaxType: details.taxType,
      ServiceCategory:
        details.taxType === "Services" ? details.serviceCategory : "",
      TaxCategory: "",
      Validity: details.validity,
      PaymentTerm: details.paymentTerm,
      LeadTimeYears: details.leadTimeYears,
      LeadTimeMonths: details.leadTimeMonths,
      LeadTimeWeeks: details.leadTimeWeeks,
      LeadTimeDays: details.leadTimeDays,
      CustomerID: customerId,
      Incoterm: details.incoterm,
      Note: details.note,
      Items: lineItems,
    } as unknown as backend.QuotationInput;

    try {
      await Prepare(input);
      const [customer, internal, previewHTML] = await Promise.all([
        GetCustomerPreview(),
        GetInternalBreakdown(),
        GetQuotationPreviewHTML(),
      ]);
      setCustomerPreview(customer as CustomerPreview);
      setBreakdown(internal as InternalBreakdown);
      setQuotationHTML(String(previewHTML));
      setStatus({ type: "idle", message: "" });
      pushToast("success", "Quotation prepared. Review the totals before exporting.");
    } catch (error: unknown) {
      clearPreview();
      const message = errorMessage(
        error,
        "We couldn't prepare the quotation. Check the form and try again."
      );
      setStatus({ type: "error", message });
      pushToast("error", message);
    }
  }, [items, details, customerId, clearPreview, pushToast, liveEntry, canonicalUnit, activeTutorial]);

  const handlePasteDetails = useCallback(
    (event: React.ClipboardEvent<HTMLInputElement>) => {
      const raw = event.clipboardData.getData("text");
      if (!raw.includes("\t")) return;
      event.preventDefault();
      const rows = splitRows(raw)
        .filter((row) => row.trim())
        .map(parseRow);
      if (rows.length === 0) return;
      const cols = rows[0];
      const pastedZone = (cols[8] || "").trim();
      const pastedType = (cols[9] || "").trim();
      const pastedServiceCategory = (cols[10] || "").trim();

      setPristineSubject(null);
      setDetails((current) => {
        const next: DetailsState = {
          ...current,
          subject: (cols[0] || "").trim(),
          recipientName: (cols[1] || "").trim(),
          validity: Number.parseInt(cols[2], 10) || 30,
          paymentTerm: Number.parseInt(cols[3], 10) || 90,
          leadTimeYears: 0,
          leadTimeMonths: 0,
          leadTimeWeeks: 0,
          leadTimeDays: parsePastedLeadTimeDays(cols[4]),
          incoterm: (cols[7] || "").trim() || "EXW",
        };

        if (pastedZone !== "") {
          next.taxZone = normalizeTaxZone(pastedZone);
        }
        if (pastedType !== "") {
          next.taxType = normalizeTaxType(pastedType);
          next.serviceCategory = "";
        }
        if (next.taxType === "Services" && pastedServiceCategory !== "") {
          next.serviceCategory = normalizeServiceCategory(pastedServiceCategory);
        }

        return next;
      });
      if (editingQuote?.correction !== true) {
        setCustomerId(Number.parseInt(cols[6], 10) || 2);
      }
    },
    [editingQuote]
  );

  const handleExportPurchaseOrderReport = useCallback(
    (view: PurchaseOrderReportView) =>
      ExportPurchaseOrderReport(JSON.stringify(view)),
    []
  );

  const handleExportPurchaseOrderReportXLSX = useCallback(
    (view: PurchaseOrderReportView) =>
      ExportPurchaseOrderReportXLSX(JSON.stringify(view)),
    []
  );

  const handleExport = useCallback(async () => {
    if (activeTutorial === "quotation") {
      pushToast("info", TUTORIAL_PRACTICE_COPY);
      return;
    }
    if (liveEntry === null) {
      pushToast("error", CURRENCY_UNKNOWN_TOAST);
      return;
    }
    setStatus({ type: "loading", message: "Rendering PDF…" });
    try {
      const fromDraft = activeDraftId > 0;
      const wasCorrection = editingQuote?.correction === true;
      const correctedRevisionLabel = editingQuote
        ? String(editingQuote.revision).padStart(2, "0")
        : "";
      await Export(window.localStorage.getItem(EXPORT_DIR_KEY) ?? "");
      clearPreview();
      void ClearRevisionContext().catch(() => undefined);
      void ClearDraftContext().catch(() => undefined);
      setEditingQuote(null);
      setEditingSource(null);
      setBoughtQuantities(new Map());
      setActiveDraftId(0);
      setDraftSavedAt(null);
      if (fromDraft) setDraftCount((count) => Math.max(0, count - 1));
      clearRecoverySnapshot(userRef.current?.ID ?? null);
      setStatus({ type: "idle", message: "" });
      pushToast(
        "success",
        wasCorrection
          ? `Quotation corrected. Revision ${correctedRevisionLabel} replaced; the old QR now verifies as superseded.`
          : "Quotation exported."
      );
    } catch (error: unknown) {
      const message = errorMessage(
        error,
        "We couldn't export the quotation. Check the save location and try again."
      );
      if (message.includes("user cancelled") || message.includes("cancelled")) {
        setStatus({ type: "idle", message: "" });
        pushToast("info", "Export cancelled. Your quotation is still ready.");
        return;
      }
      clearPreview();
      setStatus({ type: "error", message });
      pushToast("error", message);
    }
  }, [activeDraftId, clearPreview, pushToast, liveEntry, clearRecoverySnapshot, activeTutorial, editingQuote]);

  const ready = customerPreview !== null && breakdown !== null && quotationHTML !== null;
  const hasRenderableItems = items.some(
    (item) =>
      item.description.trim() !== "" ||
      item.bullets.some((line) => line.trim() !== "") ||
      item.subItems.some((sub) => sub.description.trim() !== "")
  );
  const loading = status.type === "loading";
  const correctionMode = editingQuote?.correction === true;
  const correctingRevisionLabel = correctionMode && editingQuote
    ? String(editingQuote.revision).padStart(2, "0")
    : null;

  const requestNewQuotation = () => {
    if (!dirty) {
      handleNewQuotation();
      return;
    }
    setConfirmingNew(true);
    if (newConfirmTimer.current) clearTimeout(newConfirmTimer.current);
    newConfirmTimer.current = setTimeout(() => setConfirmingNew(false), 6000);
  };

  const [showHelp, setShowHelp] = useState(false);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (poSelectorOpen) return;
      if (poLeave.pendingPage !== null) {
        if (event.key === "Escape") poLeave.keepEditing();
        return;
      }
      if (event.key === "Escape" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const inGrid = (event.target as HTMLElement).closest?.("[data-grid-cell]");
        if (inGrid) return;
        if (whatsNew.length > 0) {
          dismissWhatsNew();
          return;
        }
        if (showHelp) {
          setShowHelp(false);
          return;
        }
        if (confirmingNew) {
          if (newConfirmTimer.current) clearTimeout(newConfirmTimer.current);
          setConfirmingNew(false);
          return;
        }
        if (pendingPaste) {
          setPendingPaste(null);
          return;
        }
        if (page === "detail") {
          setPage("archive");
          return;
        }
        return;
      }
      const action = matchShortcut(event, loadBindings(), "global");
      if (!action) return;
      switch (action) {
        case "exportPdf":
          if (page !== "create") return;
          event.preventDefault();
          void handleExport();
          return;
        case "prepare":
          if (page !== "create") return;
          event.preventDefault();
          void handlePrepare();
          return;
        case "newQuotation":
          event.preventDefault();
          if (page === "create") {
            requestNewQuotation();
            return;
          }
          poLeave.request("create", () => {
            setPage("create");
            requestNewQuotation();
          });
          return;
        case "gotoHome":
          poLeave.request("home");
          return;
        case "gotoEditor":
          poLeave.request("create");
          return;
        case "gotoDrafts":
          poLeave.request("drafts");
          return;
        case "gotoArchive":
          poLeave.request("archive");
          return;
        case "gotoPurchaseOrder":
          poLeave.request("po");
          return;
        case "gotoAdmin":
          if (user?.Role === "admin") poLeave.request("admin-clients");
          return;
        case "gotoSettings":
          openAccountSettings();
          return;
        case "toggleHelp":
          setShowHelp((visible) => !visible);
          return;
        default:
          return;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [page, user, showHelp, confirmingNew, pendingPaste, handleExport, handlePrepare, requestNewQuotation, whatsNew, dismissWhatsNew, poSelectorOpen, poLeave.request, poLeave.pendingPage, poLeave.keepEditing, openAccountSettings]);

  const loadPOSourcePage = useCallback(
    async (query: POSourceQuery): Promise<POSourcePage> => {
      const page = await ListPOSourceQuotations({
        Search: query.search,
        Page: query.page,
        HideUsed: query.hideUsed,
        Queue: "",
        ExcludePOID: query.excludePOID ?? 0,
      });
      return {
        quotations: page.Quotations.map((row) => ({
          id: row.ID,
          quoteNumber: row.QuoteNumber,
          subject: row.Subject,
          customerName: row.CustomerName,
          latestRevision: row.LatestRevision,
          issuedRevisionCount: row.IssuedRevisionCount,
          activePO:
            row.ActivePO === null || row.ActivePO === undefined
              ? null
              : {
                  id: row.ActivePO.ID,
                  state: row.ActivePO.State === "saved" ? "saved" : "draft",
                },
          allBought: row.AllBought,
          leafCount: row.LeafCount,
          remainingLeafCount: row.RemainingLeafCount,
          savedPoCount: row.SavedPOCount,
          draftPoCount: row.DraftPOCount,
          legacyHeaderDiscount: row.LegacyHeaderDiscount,
          closed: row.Closed,
          closedAt: row.ClosedAt ?? null,
          closedReason: row.ClosedReason,
          validUntil: row.ValidUntil ?? null,
          expiredUnclosed: row.ExpiredUnclosed,
        })),
        page: page.Page,
        pageSize: page.PageSize,
        total: page.Total,
        totalPages: page.TotalPages,
      };
    },
    []
  );

  const loadPOSourceRevisions = useCallback(
    async (quotationId: number): Promise<POSourceRevision[]> => {
      const response = await ListPOSourceRevisions(quotationId);
      return response.Revisions.map((revision) => ({
        revision: revision.Revision,
        issuedAt: revision.IssuedAt,
      }));
    },
    []
  );

  const loadPOSourceAvailability = useCallback(
    async (quotationId: number, revision: number): Promise<POSourceAvailability> => {
      const availability = await GetQuotationAvailability(quotationId, revision);
      return {
        quotationId: availability.QuotationID,
        revisionNumber: availability.RevisionNumber,
        latestRevision: availability.LatestRevision,
        allBought: availability.AllBought,
        legacyHeaderDiscount: availability.LegacyHeaderDiscount,
        savedPoCount: availability.SavedPOCount,
        draftPoCount: availability.DraftPOCount,
        closed: availability.Closed,
        closedAt: availability.ClosedAt ?? null,
        closedReason: availability.ClosedReason,
        validUntil: availability.ValidUntil ?? null,
        expiredUnclosed: availability.ExpiredUnclosed,
        items: (availability.Items ?? []).map((item) => ({
          quotationItemNo: item.QuotationItemNo,
          quotationSubNo: item.QuotationSubNo ?? null,
          label: item.Label,
          description: item.Description,
          parentDescription: item.ParentDescription,
          groupKey: item.GroupKey,
          descriptionLines: item.DescriptionLines ?? [],
          uom: item.UoM,
          quotedQuantityScaled: item.QuotedQuantityScaled,
          boughtQuantityScaled: item.BoughtQuantityScaled,
          draftQuantityScaled: item.DraftQuantityScaled,
          remainingQuantityScaled: item.RemainingQuantityScaled,
          overBoughtQuantityScaled: item.OverBoughtQuantityScaled,
          quotedUnitPriceMinor: item.QuotedUnitPriceMinor,
        })),
      };
    },
    []
  );

  useEffect(() => {
    if (editingSource === null) {
      setBoughtQuantities(new Map());
      return;
    }
    let cancelled = false;
    loadPOSourceAvailability(editingSource.quotationId, editingSource.revision)
      .then((availability) => {
        if (cancelled) return;
        setBoughtQuantities(boughtQuantitiesByLeaf(availability.items));
      })
      .catch(() => {
        if (cancelled) return;
        setBoughtQuantities(new Map());
      });
    return () => {
      cancelled = true;
    };
  }, [editingSource, loadPOSourceAvailability]);

  const validatePOSourceSelection = useCallback(
    async (selection: POSourceSelection): Promise<POSourceValidation> => {
      const result = await ValidatePOSource({
        QuotationID: selection.quotationId,
        RevisionNumber: selection.revisionNumber,
      });
      return { valid: result.Valid, reason: result.Reason };
    },
    []
  );

  const isAdmin = user?.Role === "admin";
  const visiblePage: AppPage = isAdminPage(page) && !isAdmin ? "home" : page;
  const preservedWorkspacePage = lastWorkspacePage(pageHistoryStack, visiblePage);
  const preservedPOPage =
    preservedWorkspacePage !== null &&
    isPurchaseOrderWorkspacePage(preservedWorkspacePage)
      ? preservedWorkspacePage
      : null;
  const preservedQuotationPage =
    preservedWorkspacePage !== null &&
    isQuotationWorkspacePage(preservedWorkspacePage)
      ? preservedWorkspacePage
      : null;

  useEffect(() => {
    setFeaturesTutorial(
      readFeaturesTutorial(localSettingsStorage(), user?.ID ?? null)
    );
    setActiveTutorial(null);
    setTutorialForceStart(null);
    setTutorialLinked(false);
    setTutorialSelectorOpen(false);
    setTutorialReveal(null);
  }, [user?.ID]);

  const tutorialPageAllowed = useCallback(
    (workspace: FeaturesTutorialWorkspace, page: AppPage): boolean =>
      workspace === "quotation"
        ? isQuotationWorkspacePage(page) || page === "quotation-settings"
        : isPurchaseOrderWorkspacePage(page) || page === "po-settings",
    []
  );

  useEffect(() => {
    if (user === null || checkingSession || activeTutorial !== null) return;
    if (showHelp || whatsNew.length > 0 || poSelectorOpen || tutorialSelectorOpen) {
      return;
    }
    const target =
      tutorialForceStart ??
      (isQuotationWorkspacePage(visiblePage)
        ? "quotation"
        : isPurchaseOrderWorkspacePage(visiblePage)
          ? "purchase-order"
          : null);
    if (target === null) return;
    if (tutorialForceStart === null && featuresTutorial[target]) return;
    const timer = window.setTimeout(() => {
      setActiveTutorial(target);
      setTutorialForceStart(null);
      if (target === "purchase-order") {
        setTutorialLinked(false);
        setTutorialSelectorOpen(false);
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [
    user,
    checkingSession,
    activeTutorial,
    showHelp,
    whatsNew.length,
    poSelectorOpen,
    tutorialSelectorOpen,
    visiblePage,
    featuresTutorial,
    tutorialForceStart,
  ]);

  useEffect(() => {
    if (activeTutorial === null) return;
    if (!tutorialPageAllowed(activeTutorial, visiblePage)) {
      setActiveTutorial(null);
      setTutorialLinked(false);
      setTutorialSelectorOpen(false);
      setTutorialForceStart(null);
      setTutorialReveal(null);
    }
  }, [activeTutorial, tutorialPageAllowed, visiblePage]);

  const finishFeaturesTutorial = useCallback(
    (reason: "finished" | "skipped") => {
      if (activeTutorial === null) return;
      if (user !== null) {
        setFeaturesTutorial(
          markFeaturesTutorialComplete(
            localSettingsStorage(),
            user.ID,
            activeTutorial
          )
        );
      }
      setActiveTutorial(null);
      setTutorialLinked(false);
      setTutorialSelectorOpen(false);
      setTutorialForceStart(null);
      setTutorialReveal(null);
    },
    [activeTutorial, user]
  );

  const replayFeaturesTutorial = useCallback(
    (workspace: FeaturesTutorialWorkspace) => {
      setTutorialLinked(false);
      setTutorialSelectorOpen(false);
      setTutorialForceStart(workspace);
      setTutorialReveal(null);
      setPage(workspace === "quotation" ? "create" : "po");
    },
    []
  );

  const tutorialDraft =
    activeTutorial === "purchase-order"
      ? tutorialLinked && tutorialLinkedOrder !== null && tutorialReviewDto !== null
        ? tutorialLinkedOrder
        : blankPODraft
      : null;

  return (
    <>
      {showHelp && user !== null ? (
        <Suspense fallback={null}>
          <ShortcutsHelp onClose={() => setShowHelp(false)} />
        </Suspense>
      ) : null}
      {user !== null ? (
        <WhatsNewModal notes={whatsNew} onDismiss={dismissWhatsNew} />
      ) : null}
      {poSelectorOpen ? (
        <Suspense fallback={null}>
      <POQuotationSelector
        open={poSelectorOpen}
        mode={
          poSelectorMode === "repair"
            ? "repair"
            : poSelectorMode === "link"
              ? "link"
              : "entry"
        }
        draftReceivedDate={
          poSelectorMode === "link" ? poSelectorReceivedDate : undefined
        }
        excludePOID={poSelectorRepairID ?? undefined}
        onClose={closePOSourceSelector}
        taxPrompt={poSelectorOpen ? linkTaxPrompt : null}
        onConfirm={async (selection) => {
          if (poSelectorMode === "repair") {
            if (poSelectorRepairID === null) {
              throw new Error("The saved purchase order is no longer open.");
            }
            const review = await ReviewPurchaseOrderSource({
              ID: poSelectorRepairID,
              QuotationID: selection.quotationId,
              RevisionNumber: selection.revisionNumber,
            });
            poLeave.setDirty(false);
            poWorkspace.repair(review);
            closePOSourceSelector();
            setPage("po");
            return;
          }
          if (poSelectorMode === "link") {
            setPage("po");
            setPendingLinkTarget({
              quotationId: selection.quotationId,
              revisionNumber: selection.revisionNumber,
            });
            return new Promise<void>((resolve, reject) => {
              linkAttemptRef.current = { resolve, reject };
            });
          }
        }}
        onOpenDraft={async (activePO) => {
          try {
            const draft = await GetPurchaseOrder(activePO.id);
            poLeave.setDirty(false);
            poWorkspace.open(draft);
            closePOSourceSelector();
            setPage("po");
          } catch (error) {
            pushToast(
              "error",
              errorMessage(error, "The purchase order draft could not be opened.")
            );
          }
        }}
        loadPage={loadPOSourcePage}
        loadRevisions={loadPOSourceRevisions}
        validate={validatePOSourceSelection}
        loadAvailability={loadPOSourceAvailability}
        currency={liveEntry ?? IDR_FALLBACK_ENTRY}
      />
        </Suspense>
      ) : null}
      {tutorialSelectorOpen ? (
        <Suspense fallback={null}>
      <POQuotationSelector
        open={tutorialSelectorOpen}
        tutorial
        onClose={() => setTutorialSelectorOpen(false)}
        onConfirm={() => {
          setTutorialSelectorOpen(false);
          setTutorialLinked(true);
          emitFeaturesTutorialAdvance("po-tutorial-linked");
        }}
        loadPage={async () => TUTORIAL_SELECTOR_PAGE}
        loadRevisions={async () => TUTORIAL_SELECTOR_REVISIONS}
        validate={async () => TUTORIAL_SELECTOR_VALIDATION}
        loadAvailability={async () => TUTORIAL_SELECTOR_AVAILABILITY}
      />
        </Suspense>
      ) : null}
      {checkingSession ? (
        <div className="flex min-h-full items-center justify-center px-5">
          <div className="h-8 w-48 animate-pulse rounded-md bg-paper-muted" aria-label="Checking session" />
        </div>
      ) : user === null ? (
        <Suspense fallback={<RouteLoading />}>
          <LoginPage
            onSignedIn={handleSignedIn}
            sessionEnded={sessionEnded}
            environment={environment}
          />
        </Suspense>
      ) : (
    <>
      {recoveryPending !== null ? (
        <RecoveryBanner
          label={recoveryPending.label}
          busy={recoveryBusy}
          error={recoveryError}
          onRestore={handleRestoreRecovery}
          onDiscard={() => void handleDiscardRecovery()}
        />
      ) : null}
      {renewalDue(sessionExpiresAt, sessionNow, sessionCanRenew) ? (
        <SessionRenewBanner
          minutesLeft={minutesUntil(sessionExpiresAt, sessionNow)}
          busy={renewingSession}
          error={renewError}
          onRenew={() => void handleRenewSession()}
        />
      ) : null}
      {environment !== "staging" && updateState?.UpdateAvailable ? (
        <UpdateBanner
          state={updateState}
          onDismiss={dismissUpdate}
          environment={environment}
        />
      ) : null}
      <AppShell
      environment={environment}
      page={visiblePage}
      settingsOrigin={settingsOrigin}
      inert={poLeave.pendingPage !== null}
      onNavigate={navigateFromShell}
      onBack={goBack}
      draftCount={draftCount}
      companyName={companyName}
      user={user}
      approvalRequired={approvalRequired}
      onSignOut={() =>
        poLeave.request(visiblePage, () => void handleSignOut())
      }
      onOpenQuotationSettings={openQuotationSettings}
      onOpenPurchaseOrderSettings={openPurchaseOrderSettings}
      actionBar={
        visiblePage === "create" ? (
          <>
            <div className="flex min-w-0 items-center gap-2">
              {activeTutorial === "quotation" ? (
                <span className="text-caption text-ink-500">
                  {TUTORIAL_PRACTICE_COPY}
                </span>
              ) : pendingPaste ? (
                <span className="flex items-center gap-2">
                  <span className="text-caption text-ink-600">
                    Replace this quotation with {pendingPaste.source.quoteNumber}{" "}
                    revision {formatCopyRevision(pendingPaste.source.revision)}?
                  </span>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => applyCopyPayload(pendingPaste)}
                  >
                    Replace
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setPendingPaste(null)}>
                    Keep editing
                  </Button>
                </span>
              ) : confirmingNew ? (
                <span className="flex items-center gap-2">
                  <span className="text-caption text-ink-600">
                    Discard this quotation and start a new one?
                  </span>
                  <Button variant="danger" size="sm" onClick={handleNewQuotation}>
                    Discard
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      if (newConfirmTimer.current) clearTimeout(newConfirmTimer.current);
                      setConfirmingNew(false);
                    }}
                  >
                    Keep editing
                  </Button>
                </span>
              ) : editingQuote ? (
                editingQuote.correction ? (
                  <span className="truncate text-caption text-ink-500">
                    Correcting{" "}
                    <span className="tnum font-medium text-ink-800">
                      {editingQuote.number}
                    </span>{" "}
                    · revision{" "}
                    <span className="tnum font-medium text-ink-800">
                      {String(editingQuote.revision).padStart(2, "0")}
                    </span>{" "}
                    in place
                  </span>
                ) : (
                  <span className="truncate text-caption text-ink-500">
                    Editing{" "}
                    <span className="tnum font-medium text-ink-800">
                      {editingQuote.number}
                    </span>{" "}
                    · next revision{" "}
                    <span className="tnum font-medium text-ink-800">
                      {String(editingQuote.revision).padStart(2, "0")}
                    </span>
                  </span>
                )
              ) : draftSavedAt ? (
                <span className="truncate text-caption text-ink-500">
                  Draft saved{" "}
                  <span className="text-ink-400">
                    {relativeSavedAt(draftSavedAt)}. Save again to update it
                  </span>
                </span>
              ) : (
                <span className="text-caption text-ink-500">
                  {ready
                    ? "Review the three stages, then export."
                    : "Enter line items and quotation details."}
                </span>
              )}
            </div>
            <div
              className="ml-auto flex items-center gap-2.5"
              data-tutorial="quotation-actions"
            >
              <Button
                variant="ghost"
                onClick={requestNewQuotation}
                disabled={loading}
              >
                New
              </Button>
              <Button
                variant="secondary"
                onClick={handleSaveDraft}
                disabled={
                  activeTutorial === "quotation"
                    ? loading
                    : loading || savingDraft || !dirty || correctionMode
                }
                title={
                  activeTutorial === "quotation"
                    ? TUTORIAL_PRACTICE_COPY
                    : correctionMode
                      ? "Corrections must be exported; drafts are for new quotations"
                      : dirty
                        ? "Save this quotation to come back to it later"
                        : "Nothing to save yet"
                }
                leading={
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="M2.667 2.667h8.666L13.333 4.667V12a1.333 1.333 0 01-1.333 1.333H4A1.333 1.333 0 012.667 12V2.667z" />
                    <path d="M5.333 2.667v3.333h5.333V2.667M5.333 13.333V9.333h5.333v4" />
                  </svg>
                }
              >
                {activeDraftId > 0 ? "Update draft" : "Save draft"}
              </Button>
              <Button
                variant="secondary"
                onClick={handlePrepare}
                disabled={
                  activeTutorial === "quotation"
                    ? loading
                    : loading || !hasRenderableItems
                }
                leading={
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="M1.333 12.167V2.833a1 1 0 011-1h11.334a1 1 0 011 1v9.334a1 1 0 01-1 1H2.333a1 1 0 01-1-1z" />
                    <path d="M4.667 6.667L7.333 4l2.667 2.667M7.333 4v8" />
                  </svg>
                }
              >
                {ready ? "Prepare again" : "Prepare"}
              </Button>
              <Button
                variant="primary"
                onClick={handleExport}
                aria-label={
                  correctingRevisionLabel
                    ? `Save & export corrected Rev ${correctingRevisionLabel}`
                    : undefined
                }
                disabled={
                  activeTutorial === "quotation" ? loading : !ready || loading
                }
                leading={
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="M2.667 11.333v1.334A1.333 1.333 0 004 14h8a1.333 1.333 0 001.333-1.333v-1.334M11.333 8L8 11.333 4.667 8M8 11.333V2" />
                  </svg>
                }
              >
                {correctingRevisionLabel
                  ? `Save & export corrected Rev ${correctingRevisionLabel}`
                  : "Export PDF"}
              </Button>
            </div>
          </>
        ) : poShellActions !== null &&
          isPurchaseOrderWorkspacePage(visiblePage) ? (
          <>
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-caption text-ink-500">
                {poShellActions.dirty ? "Unsaved changes" : "All changes saved"}
              </span>
            </div>
            <div
              className="ml-auto flex items-center gap-2.5"
              data-tutorial="po-actions"
            >
              <Button
                variant="ghost"
                aria-label={
                  poShellActions.mode === "correction"
                    ? "Cancel correction"
                    : "Cancel draft"
                }
                onClick={() => poShellActions?.onCancel()}
              >
                Cancel
              </Button>
              <Button
                variant="secondary"
                aria-label={
                  poShellActions.mode === "correction"
                    ? "Save correction"
                    : "Save draft"
                }
                busy={poShellActions.saving}
                disabled={poShellActions.reviewLoading}
                onClick={() => poShellActions?.onSave()}
              >
                {poShellActions.saving
                  ? "Saving…"
                  : poShellActions.mode === "correction"
                    ? "Save correction"
                    : "Save draft"}
              </Button>
              {poShellActions.mode === "correction" ? null : (
                <Suspense fallback={null}>
                  <FinalSaveButton
                    data-tutorial="po-final-save"
                    blockers={poShellActions.finalSaveBlockers ?? []}
                    busy={poShellActions.reviewLoading}
                    busyLabel="Loading review…"
                    disabled={poShellActions.saving}
                    onFinalSave={() => poShellActions?.onFinalSave()}
                  />
                </Suspense>
              )}
            </div>
          </>
        ) : null
      }
    >
      <Suspense fallback={<RouteLoading />}>
      {visiblePage === "home" ? (
        <HomeDashboard
          key={user?.ID ?? 0}
          displayName={user?.DisplayName ?? ""}
          isAdmin={isAdmin}
          currency={liveEntry}
          onAction={runHomeAction}
          onNewQuotation={() =>
            poLeave.request("create", () => {
              setPage("create");
              requestNewQuotation();
            })
          }
          onNewPurchaseOrder={startBlankPurchaseOrder}
          onOpenQuotation={() => poLeave.request("create")}
          onOpenPurchaseOrders={() => poLeave.request("po")}
          onOpenReports={() => poLeave.request("reports")}
          onOpenAdmin={() => poLeave.request("admin-clients")}
          onOpenApprovals={
            user !== null &&
            (approvalRequired || canReviewApprovals(user.Role))
              ? () => poLeave.request("approvals")
              : undefined
          }
          onViewDrafts={() => poLeave.request("drafts")}
          onViewPODrafts={() => poLeave.request("po-drafts")}
          onOpenArchive={() => poLeave.request("archive")}
          onOpenRecent={(id, revision) =>
            poLeave.request("detail", () => handleOpenQuotation(id, revision))
          }
        />
      ) : null}

      {reportsOpened && isAdmin ? (
        <div hidden={visiblePage !== "reports"}>
          <PurchaseOrderReportsPage
            key={user?.ID ?? 0}
            active={visiblePage === "reports"}
            mutationEpoch={reportMutationEpoch}
            defaultCurrency={companyCurrency}
            currencyCatalogue={currencyCatalogue}
            onExport={handleExportPurchaseOrderReport}
            onExportXLSX={handleExportPurchaseOrderReportXLSX}
            isAdmin={isAdmin}
            onCloseQuotation={closeQuotationFromDetail}
            onReopenQuotation={reopenQuotationFromDetail}
          />
        </div>
      ) : null}

      {(isPurchaseOrderPage(visiblePage) || preservedPOPage !== null) ? (
        <div hidden={preservedPOPage !== null && !isPurchaseOrderPage(visiblePage)}>
          <PurchaseOrderWorkspacePage
            workspace={poWorkspace}
            currency={poEntry}
            uomOptions={storedUoMs ?? []}
            incotermOptions={INCOTERM_OPTIONS}
            tab={
              isPurchaseOrderPage(visiblePage)
                ? purchaseOrderTab(visiblePage)
                : purchaseOrderTab(preservedPOPage ?? "po")
            }
          pageSize={workspaceSettings.purchaseOrder.listPageSize}
          onPageSizeChange={(listPageSize) =>
            savePurchaseOrderSettings({
              ...workspaceSettings.purchaseOrder,
              listPageSize,
            })
          }
          blankDraft={blankPODraft}
          currencyOptions={currencyCatalogue ?? []}
          onLinkQuotation={(receivedDate) => {
            if (activeTutorial === "purchase-order") {
              setTutorialSelectorOpen(true);
              return;
            }
            setPOSelectorMode("link");
            setPOSelectorRepairID(null);
            setPOSelectorReceivedDate(
              receivedDate ??
                poWorkspace.draft?.ReceivedDate ??
                blankPODraft.ReceivedDate
            );
            setPOSelectorOpen(true);
          }}
          loadAvailability={loadPOSourceAvailability}
          pendingLinkTarget={pendingLinkTarget}
          onLinkTargetHandled={() => setPendingLinkTarget(null)}
          onLinked={(updated) => {
            poWorkspace.saved(updated);
            if (updated.State === "saved") invalidateReports();
            pushToast(
              "success",
              `Linked to quotation ${updated.QuoteNumber}, revision ${updated.SourceRevision}. Your entered values were kept.`
            );
          }}
          onAdd={() => {
            poLeave.setDirty(false);
            poWorkspace.close();
            setPOSelectorOpen(false);
            setPOSelectorMode("link");
            setPOSelectorRepairID(null);
            setPendingLinkTarget(null);
            setPage("po");
          }}
          onLinkResult={(result) => {
            const attempt = linkAttemptRef.current;
            linkAttemptRef.current = null;
            setLinkTaxPrompt(null);
            if (result.ok) {
              closePOSourceSelector();
              setPage("po");
              attempt?.resolve();
            } else {
              attempt?.reject(new Error(result.error));
            }
          }}
          onLinkTaxChoice={setLinkTaxPrompt}
          isAdmin={isAdmin}
          onRepairSource={openSourceRepair}
          onOpen={(id) => void openPurchaseOrder(id)}
          onSaved={(updated, corrected) => {
            if (corrected || updated.State === "saved") invalidateReports();
            pushToast(
              "success",
              corrected
                ? "Purchase order corrected. The previous values are in the history."
                : updated.State === "saved"
                  ? updated.ConfirmationNumber
                    ? `Purchase order saved. Confirmation number ${updated.ConfirmationNumber}.`
                    : "Purchase order saved and finalized."
                  : "Purchase order draft saved."
            );
          }}
          onRepaired={(updated) => {
            invalidateReports();
            pushToast(
              "success",
              `Source link repaired. The purchase order now follows quotation ${updated.QuoteNumber}, revision ${updated.SourceRevision}.`
            );
          }}
          onDeleted={invalidateReports}
          onBack={() => {
            poLeave.setDirty(false);
            poWorkspace.close();
            setPage("po-archive");
          }}
          onCancel={() => poWorkspace.cancel(poLeave.request, poLeave.setDirty)}
          onDirtyChange={poLeave.setDirty}
          actionsInShell
          onShellActions={setPoShellActions}
          actorId={user?.ID ?? 0}
          actorName={user?.DisplayName ?? "You"}
          tutorialDraft={tutorialDraft}
          tutorialReveal={
            activeTutorial === "purchase-order" ? tutorialReveal : null
          }
          tutorialReview={tutorialLinked ? tutorialReviewDto : null}
          tutorialReconciliationTransport={TUTORIAL_RECONCILIATION_TRANSPORT}
          onTutorialAction={() =>
            pushToast("info", TUTORIAL_PRACTICE_COPY)
          }
          approvalRequired={approvalRequired}
          userRole={user.Role}
          onOpenApprovals={() => navigateFromShell("approvals")}
        />
        </div>
      ) : null}

      {activeTutorial === "quotation" && visiblePage === "create" ? (
        <QuotationTutorialWorkspace
          currency={liveEntry ?? IDR_FALLBACK_ENTRY}
          canonicalUnit={canonicalUnit}
          uomOptions={storedUoMs ?? []}
          uomPendingLabel={
            storedUoMs === null
              ? unitsError
                ? "Units unavailable"
                : "Loading units…"
              : undefined
          }
          incotermOptions={INCOTERM_OPTIONS}
          taxZoneOptions={TAX_ZONE_OPTIONS}
          taxTypeOptions={TAX_TYPE_OPTIONS}
        />
      ) : (visiblePage === "create" || preservedQuotationPage === "create") ? (
        <QuotationCreateWorkspace
          hidden={visiblePage !== "create"}
          liveEntry={liveEntry}
          companyCurrency={companyCurrency}
          loading={loading}
          status={status}
          details={details}
          onDetailsChange={(patch) =>
            setDetails((current) => ({ ...current, ...patch }))
          }
          selectedCustomerName={selectedCustomerName}
          editingQuote={editingQuote}
          draftSavedAt={draftSavedAt}
          ready={ready}
          customerId={customerId}
          customerOptions={customerOptions}
          incotermOptions={INCOTERM_OPTIONS}
          taxZoneOptions={TAX_ZONE_OPTIONS}
          taxTypeOptions={TAX_TYPE_OPTIONS}
          onCustomerChange={setCustomerId}
          onPasteDetails={handlePasteDetails}
          loadCatalogue={loadCatalogue}
          loadUnits={loadUnits}
          unitsError={unitsError}
          storedUoMs={storedUoMs}
          items={items}
          boughtQuantities={boughtQuantities}
          lineSelection={lineSelection}
          onAddItem={handleAddItem}
          onRemoveItem={handleRemoveItem}
          onChangeItem={handleItemChange}
          onAddBullet={handleAddBullet}
          onRemoveBullet={handleRemoveBullet}
          onBulletChange={handleBulletChange}
          onEnableSubItems={handleEnableSubItems}
          onDisableSubItems={handleDisableSubItems}
          onAddSubRow={handleAddSubRow}
          onRemoveSubRow={handleRemoveSubRow}
          onPatchSubRow={handlePatchSubRow}
          onMoveSubRow={handleMoveSubRow}
          onPasteSubRows={handleSubRowPaste}
          onAddSubBullet={handleAddSubBullet}
          onRemoveSubBullet={handleRemoveSubBullet}
          onSubBulletChange={handleSubBulletChange}
          onMoveItem={handleMoveItem}
          onPasteItems={handlePaste}
          onPasteCapture={handleCopyPasteCapture}
          customerPreview={customerPreview}
          breakdown={breakdown}
          quotationHTML={quotationHTML}
          approvalRequired={approvalRequired}
          userRole={user.Role}
          sourceDraftId={activeDraftId > 0 ? activeDraftId : null}
          draftRevisionKey={`${activeDraftId}:${draftSavedAt ?? ""}`}
          onOpenApprovals={() => navigateFromShell("approvals")}
        />
      ) : null}

      {(visiblePage === "drafts" || preservedQuotationPage === "drafts") ? (
        <div hidden={visiblePage !== "drafts"}>
          <DraftsPage
            userId={user?.ID ?? null}
            onOpenDraft={handleOpenDraft}
            onNewQuotation={handleNewQuotation}
          />
        </div>
      ) : null}

      {(visiblePage === "archive" || preservedQuotationPage === "archive") ? (
        <div hidden={visiblePage !== "archive"}>
          {
            
            liveEntry === null ? (
              <CurrencyUnknownCard
                code={companyCurrency}
                onRetry={() => void loadCatalogue()}
              />
            ) : (
              <ArchivePage
                userId={user?.ID ?? null}
                currency={liveEntry}
                isAdmin={user?.Role === "admin"}
                onNewQuotation={handleNewQuotation}
                onOpenQuotation={handleOpenQuotation}
                onDeleted={invalidateReports}
              />
            )
          }
        </div>
      ) : null}

      {(visiblePage === "detail" || preservedQuotationPage === "detail") &&
      selectedQuotation !== null ? (
        <div hidden={visiblePage !== "detail"}>
          {
            liveEntry === null ? (
              <CurrencyUnknownCard
                code={companyCurrency}
                onRetry={() => void loadCatalogue()}
              />
            ) : (
              <QuotationDetailPage
                quotationID={selectedQuotation.id}
                currency={liveEntry}
                revision={selectedQuotation.revision}
                onBack={() => setPage("archive")}
                onEdit={handleEditQuotation}
                onCreatePurchaseOrder={createPurchaseOrderFromQuotation}
                onOpenPurchaseOrder={(id) => void openPurchaseOrder(id)}
                isAdmin={isAdmin}
                onCloseQuotation={closeQuotationFromDetail}
                onReopenQuotation={reopenQuotationFromDetail}
                onCorrectQuotation={handleCorrectQuotation}
              />
            )
          }
        </div>
      ) : null}

      {isAdminPage(visiblePage) &&
      !isReportsWorkspacePage(visiblePage) &&
      isAdmin ? (
        <AdminDashboard
          tab={adminTabForPage(visiblePage)}
          companyName={companyName}
          onCompanyDirtyChange={setCompanyDirty}
          onCompanyChanged={() => {
            void loadCompany();
            void loadUnits();
          }}
          onDeleted={() => void handleSignOut()}
        />
      ) : null}

      {visiblePage === "approvals" && user !== null ? (
        <ApprovalsPage user={user} />
      ) : null}

      {visiblePage === "settings" && user !== null ? (
        <SettingsPage
          isAdmin={isAdmin}
          user={user}
          onProfileChanged={setUser}
        />
      ) : null}

      {visiblePage === "quotation-settings" && user !== null ? (
        <QuotationSettingsPage
          onReplayTutorial={() => replayFeaturesTutorial("quotation")}
          settings={workspaceSettings.quotation}
          onChange={saveQuotationSettings}
          onClear={clearSavedQuotationSettings}
        />
      ) : null}

      {visiblePage === "po-settings" && user !== null ? (
        <PurchaseOrderSettingsPage
          onReplayTutorial={() => replayFeaturesTutorial("purchase-order")}
          settings={workspaceSettings.purchaseOrder}
          onChange={savePurchaseOrderSettings}
          onClear={clearSavedPurchaseOrderSettings}
        />
      ) : null}
      </Suspense>
    </AppShell>
    {poLeave.pendingPage !== null ? (
      <PurchaseOrderDiscardPrompt
        onKeepEditing={poLeave.keepEditing}
        onDiscard={poLeave.discard}
        returnFocus={poLeave.pendingReturnFocus}
        description={poLeave.pendingDescription}
      />
    ) : null}
    {activeTutorial !== null ? (
      <Suspense fallback={null}>
        <TutorialOverlay
          workspace={activeTutorial}
          onNavigate={(page) => setPage(page)}
          onClose={finishFeaturesTutorial}
          onReveal={setTutorialReveal}
          onAction={(action) => {
            if (action === "open-tutorial-selector") {
              setTutorialSelectorOpen(true);
            } else if (action === "close-tutorial-selector") {
              setTutorialSelectorOpen(false);
            }
          }}
        />
      </Suspense>
    ) : null}
    </>
      )}
    </>
  );
}

export default App;
