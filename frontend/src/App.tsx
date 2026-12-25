import { useState, useCallback, useRef, useEffect, useMemo } from "react";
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
import { backend } from "@backend/models";
import {
  AppShell,
  profileMenuContext,
  type SettingsOrigin,
} from "./components/AppShell";
import { ArchivePage } from "./components/ArchivePage";
import { DraftsPage } from "./components/DraftsPage";
import {
  countDraftItems,
  parseDraftPayload,
  relativeSavedAt,
  DEFAULT_CURRENCY_CODE,
  currencyEditBlockMessage,
  normalizeCurrencyCode,
} from "./drafts";
import type { DraftPayload, DraftSummaryDTO } from "./drafts";
import { QuotationDetailPage } from "./components/QuotationDetailPage";
import { DetailsPanel } from "./components/DetailsPanel";
import type { DetailsState } from "./components/DetailsPanel";
import { parseLeadTimeSegment } from "./components/DetailsPanel";
import { ItemEditor, newSubItem } from "./components/ItemEditor";
import type { EditorItem, EditorSubItem } from "./components/ItemEditor";
import type { CompanyUnitOption } from "./companyUnits";
import { ReviewPanel } from "./components/ReviewPanel";
import { QuotationHero } from "./components/QuotationHero";
import { SummaryRail, computePricing } from "./components/SummaryRail";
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
import { LoginPage } from "./components/LoginPage";
import type { SignedInUser } from "./components/LoginPage";
import { HomeDashboard } from "./components/home/HomePage";
import { createHomeSource } from "./homeSource";
import type { NextUpAction } from "./home";
import { PurchaseOrderReportsPage } from "./components/PurchaseOrderReportsPage";
import { AdminDashboard, adminTabForPage } from "./components/AdminDashboard";
import { POQuotationSelector } from "./components/POQuotationSelector";
import type {
  POSourceAvailability,
  POSourcePage,
  POSourceQuery,
  POSourceRevision,
  POSourceSelection,
  POSourceSelectionItem,
  POSourceValidation,
} from "./poSelector";
import { PurchaseOrderDiscardPrompt } from "./components/PurchaseOrderEditor";
import type { POEditorShellActions } from "./components/PurchaseOrderEditor";
import { PurchaseOrderWorkspacePage } from "./components/PurchaseOrderWorkspace";
import {
  FeaturesTutorial,
  emitFeaturesTutorialAdvance,
} from "./components/FeaturesTutorial";
import {
  EMPTY_FEATURES_TUTORIAL,
  markFeaturesTutorialComplete,
  readFeaturesTutorial,
  type FeaturesTutorialCompletion,
  type FeaturesTutorialWorkspace,
} from "./featuresTutorial";
import { PURCHASE_ORDER_TUTORIAL_STEPS } from "./featuresTutorial/purchaseOrderSteps";
import { QUOTATION_TUTORIAL_STEPS } from "./featuresTutorial/quotationSteps";
import { QuotationTutorialWorkspace } from "./featuresTutorial/QuotationTutorialWorkspace";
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
import { blankPurchaseOrderDraft } from "./purchaseOrder";
import type { PurchaseOrderLinkTaxPrompt } from "./poDraftLink";
import { UpdateBanner, useUpdateState } from "./components/UpdateBanner";
import { EXPORT_DIR_KEY, SettingsPage } from "./components/SettingsPage";
import { QuotationSettingsPage } from "./components/QuotationSettingsPage";
import { PurchaseOrderSettingsPage } from "./components/PurchaseOrderSettingsPage";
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
import { CheckSession, GetCompany, Logout, RenewSession, RestoreSession } from "@backend/backend/AuthAPI";
import { ClearRecovery, LoadRecovery, SaveRecovery } from "@backend/backend/RecoveryAPI";
import { GetCompanyUnits, GetCurrencyCatalogue } from "@backend/backend/AdminAPI";
import { loadBindings, matchShortcut } from "./shortcuts";
import { useQuotationLineSelection } from "./useQuotationLineSelection";
import { lineRowKey, planBlockMove } from "./selectionTree";
import { LineDeleteNotice, LineSelectionBar } from "./components/LineSelectionBar";
import { ShortcutsHelp } from "./components/ShortcutsHelp";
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

interface StatusState {
  type: "idle" | "loading" | "error";
  message: string;
}

const DEFAULT_COMPANY_NAME = "PT Arcon Penta Persada";

/**
 * The device store for per-user settings. Access itself can throw under a
 * locked-down browser profile, so a missing store is `null` -- the settings
 * module then answers the built-in defaults instead of breaking the page.
 */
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

// The staff unit catalog is served, no longer hardcoded here: App fetches it
// once with GetCompanyUnits() (see loadUnits below) and passes it to the
// editor as options, the same pattern the currency catalogue already uses
// (issue #336). Two copies of a list drift, and a hardcoded copy here would
// keep offering a unit a company has removed. Legacy values stored before the
// catalog (e.g. "Unit", "PC", "Meter") still display through the
// "(not recognised)" rule in UoMSelect. The canonical unit the defaults fall
// back to is served too, on the company profile. See issue #337.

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
  // #648: unnumbered. The editor hands out a stable number when it adds the
  // line; a component default never guesses one.
  no: 0,
  nextSubNo: 1,
  description: "",
  bullets: [],
  qty: "1",
  // Empty here on purpose: the served canonical unit is applied per-company
  // by newItem below. A hardcoded "Lot" would force a unit a company may have
  // removed or replaced as canonical (issue #337).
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
  // No quotation-wide discount is offered any more: discounts are entered per
  // line. The field stays in the payload so older drafts and revisions keep
  // whatever value they were saved with.
  discountPercent: 0,
  incoterm: "EXW",
  taxZone: "FTZ",
  taxType: "Goods",
  serviceCategory: "",
  note: "",
};

/**
 * Builds one empty line whose unit of measure is the company's canonical
 * unit. Exported for its test: the new-line default must be the served
 * canonical, not a hardcoded "Lot" (#337) — a company may have removed that
 * unit or set a different canonical one, and a line defaulting to a unit the
 * server will refuse fails Prepare. Empty only in the pre-load window; the
 * fill-empty effect below sets it once the served list arrives.
 *
 * #648: `no` is the line's stable allocation identity; the editor passes the
 * next number it has never handed out. The default 0 means "unnumbered", the
 * shape a bare component fixture uses.
 */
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

// The IDR catalogue entry, transcribed field-for-field from
// backend/currency/currency.go. This is the offline fallback only: the live
// entry always comes from GetCurrencyCatalogue() when the binding answers,
// so a catalogue change on the Go side reaches every path except a browser
// with no Wails runtime. A single-entry fallback is not a catalogue mirror
// (the forbidden second list of exponents); it is loadCompany's keep-default
// rule for the one code every stored integer was written in.
const IDR_FALLBACK_ENTRY: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

// The one message the shortcut guards show when the live entry is unknown
// (#390). Shortcuts bypass rendering, so the same refusal has to exist where
// the keyboard can reach.
const CURRENCY_UNKNOWN_TOAST =
  "The currency list could not be loaded, so amounts cannot be shown or used. " +
  "Choose Try again to reload it.";

/**
 * Stands in for every money surface while the live profile currency cannot be
 * resolved (#390): a card naming the profile code, with a manual retry.
 *
 * A figure carrying the wrong denomination is worse than no figure. The
 * resolution used to fall back to the IDR entry, so a USD profile with a
 * failed catalogue read printed Rp over integers stored as USD minor units --
 * off by a factor of 100 in the editor and in every pasted cell. There is no
 * rate to convert with, so the honest answer is to withhold the figures and
 * name the reason.
 */
function CurrencyUnknownCard({
  code,
  onRetry,
}: {
  code: string;
  onRetry: () => void;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-lg border border-rule bg-paper-subtle text-ink-400">
          <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
            <path d="M8 1.333l5.333 10H2.667z" />
            <path d="M8 6v2.667M8 10.667h.007" />
          </svg>
        </span>
        <p className="text-lead font-medium text-ink-900">Amounts are hidden</p>
        <p className="max-w-md text-body text-ink-500">
          The company currency is {code}, but the currency list could not be
          loaded, so Vera cannot tell which denomination these figures are in.
          Nothing is shown rather than the wrong symbol. Saved work is not
          affected.
        </p>
        <Button variant="primary" onClick={onRetry} className="mt-1">
          Try again
        </Button>
      </div>
    </Card>
  );
}

/**
 * Parses the pasted lead-time cell (column 4 of a details paste) into the
 * days segment. Pasted rows predate per-unit lead times and carry one
 * days-only figure; it restores into days exactly as old drafts do, and an
 * empty or unreadable cell reads as unstated (0), not as the old 60-day
 * default. Digits-only through the same segment parser the inputs use.
 */
export function parsePastedLeadTimeDays(cell: string | undefined): number {
  return parseLeadTimeSegment(cell ?? "");
}

/**
 * Parses one pasted money cell into the stored minor-unit digit string,
 * using the live profile currency's own separators and exponent.
 *
 * Empty stays empty so untouched cells never read as zero. A successful
 * parse stores minor units, so a USD "$1,500" stores 150000 rather than the
 * 1500 ($15.00, 100x off) the old strip-non-digits path stored. Anything
 * else stores "": the field renders empty instead of a silently wrong
 * number. In particular a genuine zero still stores "0", while garbage
 * ("abc") and a figure from another convention (IDR grouping under a USD
 * profile) are refused rather than converted, because there is no rate to
 * convert with. Never stores a wrong number for a non-empty paste.
 */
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

// normalizeUoM turns a pasted cell into a unit of measure, or into the
// canonical unit when it is not one.
//
// A pasted row is positional, and parseRow splits on tabs while honouring quotes,
// so a description cell containing an unquoted tab arrives as two columns and the
// tail of the description is read as the UoM. Quantity, price and margin come
// from later columns and land correctly, which is what made the row look nearly
// right while the UoM carried a sentence.
//
// Anything that is not a UoM becomes the canonical unit rather than being
// stored: the UoM control is a <select> bound to this value, so it cannot
// display a value the served list does not carry and would show a unit while
// the state held the text. That mismatch is what let the value reach a
// customer quotation unnoticed, so a value that cannot be displayed must not
// be stored either. The fallback is the company's canonical unit, not a
// hardcoded "Lot" (#337), so a paste under a company that never used "Lot"
// still lands on a unit the served list accepts.
//
// The match is case-insensitive and returns the served spelling, so "lot"
// and "LOT" both become the list's spelling of that unit.
//
// Pasted rows rarely carry the canonical spelling: plurals ("hours"), short
// forms ("hr", "mtr") and area/volume symbols ("m²", "sqm") all appear in real
// spreadsheets. The alias table folds them onto the served list rather than
// letting a real unit fall back to the canonical -- which would silently change
// what the line means.
//
// The alias spellings (the keys) are fixed; the targets are resolved against
// the served list, so a fold naming a value the company removed falls through
// to the exact match / canonical fallback instead of storing a unit off the
// list.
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

/**
 * Folds one pasted UoM cell onto the served unit list, or onto the canonical
 * unit when it is not a unit the company uses. Exported for its test: the
 * fallback must be the served canonical, never a hardcoded "Lot" (#337), and
 * an alias target must resolve against the served list so a removed value
 * never gets stored.
 */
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
    // Resolve the alias target against the served list, so a fold naming a
    // value the company removed falls through rather than storing it.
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

/** Issue #491: the three PO tabs share one workspace. */
export function isPurchaseOrderPage(page: AppPage): boolean {
  return page === "po" || page === "po-drafts" || page === "po-archive";
}

export function purchaseOrderTab(page: AppPage): "editor" | "drafts" | "archive" {
  if (page === "po-drafts") return "drafts";
  if (page === "po-archive") return "archive";
  return "editor";
}

// #683: Reports is admin-only. It is not an "admin-*" tab, so the page guard
// names it explicitly; the shell's resolved page and the Admin Dashboard's
// render condition both read it, and the dashboard excludes Reports itself.
export function isAdminPage(page: AppPage): boolean {
  return page === "reports" || page.startsWith("admin-");
}

function App() {
  // Issue #491: the workspace page model. "home" is the global dashboard; the
  // Quotation pages keep their meanings; "po"/"po-drafts"/"po-archive" are the
  // three Purchase Order tabs; "admin-*" are the Admin Dashboard tabs; and
  // "settings" is the signed-in person's account settings. There is no router:
  // one page state still drives the whole app.
  const [page, setPage] = useState<AppPage>("home");
  // Issue #494: the profile menu offers a workspace's settings only while that
  // workspace is the context. A settings page is a profile surface with no
  // tabs, so this is the one thing a settings page must remember about where
  // it was opened from; it widens the menu and changes nothing else. It is
  // recorded only when the leave guard actually allows the navigation, and
  // cleared on Home and on sign-out.
  const [settingsOrigin, setSettingsOrigin] = useState<SettingsOrigin>(null);
  // #468 wave 2: the PO editor owns its reducer state, so a tab that unmounts
  // it loses unsaved work. The editor lifts only its dirty flag; this gate
  // asks through the same discard panel before any navigation leaves it.
  const [selectedQuotation, setSelectedQuotation] = useState<{
    id: number;
    revision: number;
  } | null>(null);
  // The PO source selector (#467) is shared by both PO entry paths and, in
  // repair mode (#475), by the admin source-link repair.
  const [poSelectorOpen, setPOSelectorOpen] = useState(false);
  const [poSelectorMode, setPOSelectorMode] = useState<"entry" | "repair" | "link">("entry");
  const [poSelectorRepairID, setPOSelectorRepairID] = useState<number | null>(null);
  // #497: the exact pair the selector confirmed for the open source-less draft.
  // The editor owns persistence and the review, so App only carries the choice
  // until the editor consumes it.
  const [pendingLinkTarget, setPendingLinkTarget] = useState<{
    quotationId: number;
    revisionNumber: number;
  } | null>(null);
  // A link request opened from the shared selector returns its outcome here so
  // a server refusal (closed quotation, fully bought revision) stays inline in
  // selector step 2 while a success closes the selector.
  const linkAttemptRef = useRef<{
    resolve: () => void;
    reject: (error: unknown) => void;
  } | null>(null);
  const [linkTaxPrompt, setLinkTaxPrompt] =
    useState<PurchaseOrderLinkTaxPrompt | null>(null);

  // Issue #595: the Features Tutorial runs once per account/workspace on this
  // device. The practice PO is client-only; these flags never travel to the
  // server and reset when the account changes.
  const [featuresTutorial, setFeaturesTutorial] =
    useState<FeaturesTutorialCompletion>({ ...EMPTY_FEATURES_TUTORIAL });
  const [activeTutorial, setActiveTutorial] =
    useState<FeaturesTutorialWorkspace | null>(null);
  const [tutorialForceStart, setTutorialForceStart] =
    useState<FeaturesTutorialWorkspace | null>(null);
  const [tutorialLinked, setTutorialLinked] = useState(false);
  const [tutorialSelectorOpen, setTutorialSelectorOpen] = useState(false);
  // Issue #604: the active step's reveal key. The tour owns it; the PO editor
  // maps it onto the quote bar it must keep open, and it is cleared with the
  // tour so no forced-open surface outlives the guide.
  const [tutorialReveal, setTutorialReveal] = useState<string | null>(null);
  // The PO workspace (#468/#473) owns the open record and its phase in one
  // controller, so Cancel from a correction can re-read the saved record
  // instead of leaving a stale editor behind. The page renders the archive when
  // no record is open.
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
  // The signed-in account. Declared before navigatePage because #683's Reports
  // guard reads its role inside the navigation callback; the rest of the
  // session state stays with the session block below.
  const [user, setUser] = useState<SignedInUser | null>(null);
  // Ticket 02: the page-history stack. Home → workspace → settings pushes the
  // page being left; tab switches inside one workspace replace it, so Back
  // from anywhere in a workspace returns Home rather than the previous tab.
  // No new global store: the existing shell state holds the stack.
  const [pageHistoryStack, setPageHistoryStack] = useState<AppPage[]>([]);
  // #630: Reports is a standalone global workspace. Once visited it stays
  // mounted (hidden on other pages), so its filters and last snapshot survive
  // navigation while the workspace remains mounted. Opening it only changes
  // this page state; it never touches the PO workspace or a document draft.
  const [reportsOpened, setReportsOpened] = useState(false);
  // #645: a monotonic freshness epoch. Every successful mutation that can
  // change report evidence bumps it; the Reports page marks its cached sources
  // stale without fetching while hidden, and revalidates only the visible
  // required scopes when it is active again.
  const [reportMutationEpoch, setReportMutationEpoch] = useState(0);
  const invalidateReports = useCallback(() => {
    setReportMutationEpoch((current) => current + 1);
  }, []);
  // Ticket 02: the PO editor's primary actions as the shell action bar
  // renders them. Reported by the editor's entry view; null everywhere else.
  const [poShellActions, setPoShellActions] = useState<POEditorShellActions | null>(null);
  // Ticket 02: window scroll per page, so a settings round-trip returns to
  // the same scroll position. Memory only: sign-out clears it with the page.
  const scrollPositions = useRef(new Map<AppPage, number>());
  const saveScroll = useCallback((current: AppPage) => {
    try {
      scrollPositions.current.set(current, window.scrollY);
    } catch {
      // A missing or throwing window (plain-node harness) keeps no scroll.
    }
  }, []);
  // Leaving the PO editor for anything but its own settings round-trip
  // clears the edited draft, so returning to the PO surface shows the
  // archive rather than a stale editor. The leave guard owns the
  // dirty-check before this runs. Settings pages keep the record alive
  // (hidden) for the return trip instead.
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
      // #630: the Reports workspace is mounted from its first visit onward.
      // Marking it here means a navigation refused by the leave guard never
      // creates a hidden report page. #683: Reports is admin-only, so a staff
      // navigation request never opens (or mounts) it.
      if (next === "reports" && user?.Role === "admin") setReportsOpened(true);
      // Issue #494: a successful return to Home ends the remembered workspace
      // context. Only the allowed navigation reaches here; a refused one has
      // no way to clear it.
      if (next === "home") setSettingsOrigin(null);
      setPage(next);
    },
    [closePurchaseOrder, page, saveScroll, user?.Role]
  );
  const [editingQuote, setEditingQuote] = useState<{
    number: string;
    revision: number;
  } | null>(null);

  const nextKey = useRef(1);
  const nextSubId = useRef(1);
  // #648: the line-number high-water mark. It starts one past the first blank
  // line and is never lowered by a removal, so a bought line's number can
  // never be handed to a different product.
  const nextItemNoRef = useRef({ next: 2 });
  // The revision being edited, if any: its availability answer supplies the
  // bought counts the editor shows beside each line.
  const [editingSource, setEditingSource] = useState<{
    quotationId: number;
    revision: number;
  } | null>(null);
  const [boughtQuantities, setBoughtQuantities] = useState<
    ReadonlyMap<string, number>
  >(() => new Map());
  // "" until the served list arrives; the fill-empty effect below sets the
  // canonical unit on this first line once GetCompanyUnits() answers.
  const [items, setItems] = useState<EditorItem[]>([newItem(0, "", 1)]);
  const lineSelection = useQuotationLineSelection(items, setItems);
  const [details, setDetails] = useState<DetailsState>(DEFAULT_DETAILS);
  // The subject a fresh draft was initialized with -- the saved default, or "".
  // Applying a default subject is not an edit, so the editor must not read as
  // dirty until the subject differs from this. Null means "no pristine
  // subject": a loaded draft, revision or pasted copy, whose own header counts
  // as work exactly as it did before (issue #492).
  const [pristineSubject, setPristineSubject] = useState<string | null>("");

  // Whether the editor holds anything worth confirming before it is replaced:
  // a revision/draft context, a header field, or any line content. Issue #491
  // also uses this as the Quotation tab's unsaved-work flag, so leaving the
  // editor through the shell asks before the page (and its draft context) goes.
  // Declared up here because the leave guard is built around it and because the
  // paste capture below reads it in its dependency array.
  const subject = details.subject.trim();
  const dirty =
    editingQuote !== null ||
    (subject !== "" && subject !== (pristineSubject ?? "")) ||
    details.recipientName.trim() !== "" ||
    // The note is quotation content: a note-only edit is unsaved work, so it
    // must enable Save draft and trip the leave guard like any other field.
    details.note.trim() !== "" ||
    items.some(
      (item) =>
        item.description.trim() !== "" ||
        item.unitPrice.trim() !== "" ||
        item.bullets.some((line) => line.trim() !== "") ||
        item.subItems.some((sub) => sub.description.trim() !== "")
    );

  // The Company tab reports its own unsaved-work flag; the leave guard asks
  // before another workspace or Admin tab unmounts it.
  const [companyDirty, setCompanyDirty] = useState(false);
  const poLeave = usePurchaseOrderLeaveGuard(page, navigatePage, {
    dirtyPages: { create: dirty, "admin-company": companyDirty },
    onDiscard: (source) => {
      if (source === "create") resetForm();
      if (source === "admin-company") setCompanyDirty(false);
    },
  });

  // Issue #494: the account entry keeps the guard so a dirty Quotation still
  // asks; the workspace settings entries never ask (ticket 02). A dirty PO
  // or Quotation editor survives its settings round-trip without a discard
  // prompt, and the origin is recorded on the direct navigation -- the same
  // place the guard's allowed-navigation callback recorded it.
  const openAccountSettings = useCallback(() => {
    // Ticket 02: a settings round-trip from the PO workspace never asks and
    // never discards -- the editor stays mounted hidden behind the settings.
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

  // The shell's own navigation (workspace tabs, Account settings) still runs
  // through the guard; only Account settings needs the origin captured on
  // the way.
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

  // Ticket 02: the shell Back arrow. From a settings page it pops the stack
  // without asking -- the workspace behind it was kept alive, so there is
  // nothing to discard. From a workspace it asks first when dirty, then pops
  // on Discard instead of pushing, so Back never grows the stack.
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
  // A copied archived quotation waiting for the user to confirm replacing the
  // current editor content (#485). Set by a marked paste onto a dirty editor;
  // cleared by Replace, Keep editing, or Esc.
  const [pendingPaste, setPendingPaste] = useState<QuotationCopyPayload | null>(null);
  const [customerPreview, setCustomerPreview] = useState<CustomerPreview | null>(null);
  const [breakdown, setBreakdown] = useState<InternalBreakdown | null>(null);
  const [quotationHTML, setQuotationHTML] = useState<string | null>(null);
  // The draft the editor is currently working from, 0 when this is not a
  // resumed draft. Saved drafts are overwritten rather than duplicated, and
  // the id travels with the export so the server can consume it.
  const [activeDraftId, setActiveDraftId] = useState(0);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftCount, setDraftCount] = useState(0);
  // #469: a row opens the exact stored draft by id through the #468 route.
  // The list already knows the id; the server is the authority on the record,
  // so it is fetched rather than passed in from the row.
  // #475: the saved view's admin action opens the same selector with the
  // record's own quotation exempt. The candidate review is read before the
  // repair panel opens, so an ineligible target fails in the modal with the
  // server's reason instead of leaving an unexplained empty panel.
  const openSourceRepair = useCallback(() => {
    const record = poWorkspace.draft;
    if (record === null || record.State !== "saved") return;
    setPendingLinkTarget(null);
    setPOSelectorMode("repair");
    setPOSelectorRepairID(record.ID);
    setPOSelectorOpen(true);
  }, [poWorkspace.draft]);
  const closePOSourceSelector = useCallback(() => {
    linkAttemptRef.current = null;
    setLinkTaxPrompt(null);
    setPOSelectorOpen(false);
    setPOSelectorMode("entry");
    setPOSelectorRepairID(null);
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
  // Issue #531: an involuntary session end preserves the workspace and shows
  // a re-login surface. endedUser is the account whose work is preserved, so
  // the same account can restore it and a different one starts clean.
  const [sessionEnded, setSessionEnded] = useState(false);
  const endedUser = useRef<SignedInUser | null>(null);
  const userRef = useRef<SignedInUser | null>(null);
  // Ticket #536: the session's idle deadline as the server last reported it.
  // The "Stay signed in" banner counts down to it and a successful renewal
  // replaces it; nothing here is authoritative — the server owns the clock.
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);
  const [sessionCanRenew, setSessionCanRenew] = useState(false);
  const [sessionNow, setSessionNow] = useState(() => Date.now());
  const [renewingSession, setRenewingSession] = useState(false);
  const [renewError, setRenewError] = useState<string | null>(null);
  useEffect(() => {
    userRef.current = user;
  }, [user]);
  // Issue #537: the local recovery snapshot offered after a crash or a power
  // loss. It is device-local, scoped to the signed-in account and the API
  // endpoint by the Go side, and never replaces work the editor already holds.
  const [recoveryPending, setRecoveryPending] = useState<{
    snapshot: RecoverySnapshot;
    label: string;
  } | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  // One log line per signed-in session: a debounced save that fails must not
  // toast on every keystroke, and a plain-browser dev build has no Wails
  // runtime to save through at all.
  const recoveryLoggedError = useRef(false);
  // The pending debounce timer is cancelled by every deliberate clear, so an
  // export or a saved draft cannot be re-snapshotted by a timer that was
  // already running when it succeeded.
  const recoveryTimer = useRef<number | null>(null);
  // The load runs once per account; this is how it knows whether the editor
  // already holds newer work than the file on disk.
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  const recoveryUserId = user?.ID ?? null;

  // Clears the crash snapshot for one account. Best-effort by design: a clear
  // that fails leaves the file, and the next launch may offer it again, which
  // is safer than losing the work. A missing file is success on the Go side.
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
  // Issue #492: the account's device-local Quotation and PO defaults. They are
  // read when the signed-in account changes and written by the settings pages;
  // signing out resets this copy but never removes the saved records.
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings>(
    DEFAULT_WORKSPACE_SETTINGS
  );
  const settingsUserId = user?.ID ?? null;
  // Which account's defaults have already been applied to the mounted blank
  // editor. The form exists before sign-in resolves, so this is what stops a
  // later render (or a settings save) from overwriting work the user has
  // started.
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
    // The first blank editor of a signed-in session is a new draft too. Apply
    // the account's defaults only while nothing else has claimed the editor: a
    // reset, a draft, a revision or a paste writes details afterwards (and the
    // reset path applies the defaults itself).
    if (dirty || activeDraftId !== 0 || editingQuote !== null) return;
    setDetails({
      ...DEFAULT_DETAILS,
      ...quotationDefaultsFromSettings(next.quotation),
    });
    // The applied subject is the baseline, not an edit.
    setPristineSubject(next.quotation.subject.trim());
    // Keyed to the account on purpose: the values are read at the moment the
    // account changes, and a later settings save reaches the next draft through
    // resetForm rather than by rewriting an editor already in use.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // #499 + rc3 C2: the archived Quotation's Create PO opens the blank editor
  // with that quotation revision as the pending link target, so the draft
  // links immediately after creation and still keeps every entered value.
  // The detail page is a read surface: no Quotation, PO or Company edit can be
  // live while it is mounted, so this transition has nothing to discard today;
  // it still moves through the guard rather than assuming that.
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

  // #656: closure is an admin decision and changes what the reports count, so
  // the answer replaces the detail's closure state and every cached report is
  // invalidated. The page merges only the closure fields; the displayed
  // revision's content does not move to the latest one.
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
  // The live company currency: the denomination fresh input is written in,
  // and what a stored draft or revision is compared against before it may be
  // opened for editing.
  const [companyCurrency, setCompanyCurrency] = useState(DEFAULT_CURRENCY_CODE);
  // The shipped catalogue for resolving the code above to a full entry. Null
  // until the binding answers (or when it throws in plain-browser dev); every
  // consumer below reads liveEntry, never this, so the fallback stays in one
  // place.
  const [currencyCatalogue, setCurrencyCatalogue] = useState<CurrencyInfo[] | null>(null);
  // The company's served unit list, in display order, as the editor dropdown
  // sees it (issue #337). Null until GetCompanyUnits() answers (or when it
  // throws / the device is offline): the UoM selects render a disabled pending
  // state rather than a stale or invented list, and an empty array is never
  // treated as "no units" — a company always has at least one.
  const [storedUoMs, setStoredUoMs] = useState<CompanyUnitOption[] | null>(null);
  // True when that read failed, so the pending state can say so honestly (and
  // offer a retry) instead of loading forever.
  const [unitsError, setUnitsError] = useState(false);
  // The canonical unit from the company profile: the value a new line,
  // sub-item, split-line parent and unrecognized paste fall back to. The
  // server seeds it to "Lot" and a company may change it to any unit on the
  // served list, so nothing here hardcodes a unit.
  const [canonicalUoM, setCanonicalUoM] = useState("");

  const signedIn = user !== null;

  // Release check runs once per launch after sign-in; the banner covers
  // every page while Settings owns the manual re-check.
  const { state: updateState, dismiss: dismissUpdate } = useUpdateState(signedIn);
  const { notes: whatsNew, dismiss: dismissWhatsNew } = useWhatsNew(signedIn);

  // Company identity tracks the stored profile; the baked-in default shows
  // while loading or when the server is unreachable — never blank.
  const loadCompany = useCallback(async () => {
    try {
      const profile = (await GetCompany()) as backend.CompanyProfile;
      if (profile?.LegalName?.trim()) setCompanyName(profile.LegalName.trim());
      setCompanyCurrency(normalizeCurrencyCode(profile?.Currency));
      // The served canonical unit. Trimmed: the server stores it byte for byte
      // against a unit value (issue #337). Empty only in the pre-load window.
      setCanonicalUoM((profile?.CanonicalUoM ?? "").trim());
    } catch {
      // Offline or plain-browser dev: keep the default.
    }
  }, []);

  useEffect(() => {
    if (signedIn) void loadCompany();
    else {
      setCompanyName(DEFAULT_COMPANY_NAME);
      setCompanyCurrency(DEFAULT_CURRENCY_CODE);
      setCanonicalUoM("");
    }
  }, [signedIn, loadCompany]);

  // The catalogue is static, so one fetch per launch is enough. It rides its
  // own try/catch rather than loadCompany's: a catalogue failure must not
  // clear the company name, and the gates below keep every consumer from
  // rendering a figure while the entry is unknown. The failure path keeps the
  // previous value -- a loaded catalogue is never nulled by a later failure
  // (#390) -- and there is no automatic retry: the binding reads compiled-in
  // memory with no error channel, so there is no transient to retry away. The
  // card's Try again calls this by hand.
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
      // A sign-out mid-flight must not leave a catalogue behind on the login
      // page, the same race the inline fetch always covered.
      if (!active) setCurrencyCatalogue(null);
    });
    return () => {
      active = false;
    };
  }, [signedIn, loadCatalogue]);

  // The served unit list (#337). Read once per sign-in, like the catalogue:
  // the list is company data the editor dropdown, the canonical default and
  // the paste fallback all draw from. It rides its own try/catch so a units
  // failure never clears the currency, and it keeps a loaded list on a later
  // failure rather than nulling it (the same keep-previous rule the catalogue
  // uses). Unlike the catalogue it does not gate money: a failed read leaves
  // the selects disabled pending with a retry (see unitsError), because a
  // stale unit is a label, not a denomination.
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

  // The live profile currency, resolved once from the catalogue by the
  // normalized profile code. Null means the entry cannot be known -- the
  // catalogue is absent and the profile is not IDR -- and every money surface
  // below gates on it (#390). The IDR fallback is the one honest default:
  // every pre-currency integer was written in IDR. Never `?? IDR_FALLBACK_ENTRY`
  // on a non-IDR code: that printed Rp over USD minor units.
  const liveEntry: CurrencyInfo | null = useMemo(
    () => resolveLiveEntry(currencyCatalogue, companyCurrency, IDR_FALLBACK_ENTRY),
    [currencyCatalogue, companyCurrency]
  );

  // #496: the transient Editor draft. It is built from the company currency
  // and the user's Quotation tax defaults; no row exists until Save draft or an
  // upload asks for one. It is deliberately a DTO, so the existing editor and
  // reducer are reused rather than a second blank-form implementation.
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

  // The PO's own currency, resolved from its snapshot rather than the live
  // profile (#390's rule applied to the new surface): an IDR default over a
  // USD PO would be wrong by a factor of 100. Null gates the editor's money
  // fields until the catalogue can name the denomination.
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

  // Issue #595: the practice quotation is a client-only fixture. It is stable
  // per currency so the editor's source effect does not restart on every
  // render, and it is never sent to a binding.
  const tutorialReviewDto = useMemo(
    () => (liveEntry === null ? null : buildTutorialReview(liveEntry)),
    [liveEntry]
  );
  const tutorialLinkedOrder = useMemo(
    () => (liveEntry === null ? null : buildTutorialOrder(liveEntry)),
    [liveEntry]
  );

  // The resolved canonical unit every default falls back to: the profile's
  // canonical when it is on the served list, otherwise the first served unit —
  // never a value off the list, and never a hardcoded default (#337). Empty
  // only before either read lands; the profile value rides the loading window
  // so a line added right after sign-in still names the company's unit.
  const canonicalUnit = useMemo(() => {
    if (storedUoMs === null) return canonicalUoM;
    if (canonicalUoM !== "" && storedUoMs.some((unit) => unit.value === canonicalUoM)) {
      return canonicalUoM;
    }
    return storedUoMs[0]?.value ?? "";
  }, [canonicalUoM, storedUoMs]);

  // A line created before the served list arrived carries an empty unit (the
  // pre-load default). When the list lands, fill every empty unit with the
  // canonical so the dropdown reads a real unit rather than "(not recognised)".
  // Only empty units are touched: a staff-entered or restored value is never
  // overwritten.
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

  // Restore the keychain session on startup; otherwise show the login page.
  // The try/catch also covers plain-browser dev, where the Wails runtime
  // (window.go) does not exist and the binding throws synchronously.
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
    // #648: a fresh sheet still numbers its lines from 1, and the high-water
    // mark restarts with it -- nothing from the previous sheet survives.
    nextItemNoRef.current = { next: 2 };
    setItems([newItem(0, canonicalUnit, 1)]);
    setEditingSource(null);
    setBoughtQuantities(new Map());
    // Issue #492: a brand-new quotation starts from this account's saved
    // defaults. A pasted copy or a reopened draft writes its own details
    // afterwards, so those values always win.
    setDetails({
      ...DEFAULT_DETAILS,
      ...quotationDefaultsFromSettings(workspaceSettings.quotation),
    });
    // A fresh draft's default subject is the baseline, not an edit.
    setPristineSubject(workspaceSettings.quotation.subject.trim());
    setCustomerId((current) => pickCustomerId(customerOptions, current));
    setEditingQuote(null);
    // The editor is no longer a resumed draft, so the next export must not try
    // to consume a draft that has nothing to do with this quotation.
    setActiveDraftId(0);
    setDraftSavedAt(null);
    void ClearDraftContext().catch(() => undefined);
    // Issue #537: a deliberate reset discards the editor's work, so the crash
    // copy of it goes too. On a manual sign-out userRef still names the
    // account being signed out; after an involuntary end it is already null,
    // which is exactly why the snapshot survives that path.
    clearRecoverySnapshot(userRef.current?.ID ?? null);
    setRecoveryPending(null);
    clearPreview();
    setStatus({ type: "idle", message: "" });
  }, [clearPreview, clearRecoverySnapshot, customerOptions, canonicalUnit, workspaceSettings.quotation]);

  // Issue #537: offer the crash snapshot when an account becomes signed in,
  // whether by a fresh sign-in or a restored remembered session. A snapshot
  // never replaces work already in the editor: after an involuntary session
  // end the workspace is still here and is newer than anything on disk.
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

  // The debounced save. It runs only for signed-in work that is actually
  // dirty, and it stands still while the banner is waiting for an answer:
  // snapshotting the blank editor under a pending restore would overwrite the
  // very file the user is deciding about.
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

  // Applies a restored snapshot exactly like opening a draft: fresh row keys,
  // the stored details (including the note), and no server draft or revision
  // context, because the work never reached the server.
  const applyRecoveryDraft = useCallback(
    (restored: DraftPayload) => {
      // #648: a crash copy of a revision edit carries the numbers it already
      // had; one written before identity existed is numbered by position on
      // the way in, and the counter starts past everything loaded.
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
      // The revision context did not survive the crash, so this snapshot is
      // new work: it has no bought history to show.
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
    // Clearing after applying is what stops a second restore from offering the
    // same work again. If the clear fails the editor already holds it; the next
    // launch may offer it once more, which is the safer failure.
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
      // The file may still exist, so the banner stays up with the reason
      // rather than claiming the work was discarded.
      setRecoveryError(
        errorMessage(error, "The unsaved work could not be discarded.")
      );
    } finally {
      setRecoveryBusy(false);
    }
  }, [recoveryPending]);

  // Server-owned client directory: the editor dropdown reads here, and new
  // clients appear without a rebuild. Prepare validates server-side.
  const loadCustomers = useCallback(async () => {
    try {
      const rows = (await ListCustomers()) as backend.ManagedClient[];
      const options = rows.map((row) => ({ value: row.Code, label: row.Name }));
      setCustomerOptions(options);
      setCustomerId((current) => pickCustomerId(options, current));
    } catch {
      // Keep previous options; the server rejects unknown codes on Prepare.
    }
  }, []);

  useEffect(() => {
    if (signedIn) void loadCustomers();
  }, [signedIn, loadCustomers]);


  // The destructive reset shared by a manual sign-out and a different user
  // signing in. An involuntary session end deliberately does NOT call this:
  // it preserves the editor, page, history, scroll and PO workspace for the
  // same user's re-login (issue #531).
  const clearWorkspace = useCallback(() => {
    resetForm();
    setCompanyDirty(false);
    // Issue #494: the remembered workspace context belongs to the session
    // that opened it; the next sign-in starts from Home with none.
    setSettingsOrigin(null);
    // Ticket 02: unsaved state never survives a destructive reset. The
    // editor's local working copy, the history stack, the scroll positions and
    // the shell actions all reset with the session; app close needs nothing
    // because none of it is persisted.
    closePurchaseOrder();
    setPageHistoryStack([]);
    setPoShellActions(null);
    scrollPositions.current.clear();
    setReportsOpened(false);
    setReportMutationEpoch(0);
    setPage("home");
  }, [closePurchaseOrder, resetForm]);

  // #645 Q645-1: a poll or renewal that reports a *different* account is a
  // workspace transition, not a same-user token refresh. Clear every cached
  // business surface (including the mounted Reports registry) before adopting
  // it; a same-user answer keeps the workspace, its filters and its local
  // selections exactly where they are.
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
      // Session may already be invalid; sign out locally regardless.
    } finally {
      endedUser.current = null;
      setSessionEnded(false);
      // A manual sign-out is deliberate: the device is left clean, so the
      // crash copy goes with the workspace (issue #537).
      clearRecoverySnapshot(userRef.current?.ID ?? null);
      setUser(null);
      setSessionExpiresAt(null);
      setSessionCanRenew(false);
      setRenewError(null);
      clearWorkspace();
    }
  }, [clearWorkspace, clearRecoverySnapshot]);

  // Re-login after an involuntary session end. The same account gets its
  // preserved workspace back; a different account starts clean.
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

  // Revalidate the session while signed in. Only a real session-end status
  // signs the user out; transport, 5xx, 429 and malformed responses are
  // connection states and leave the editor exactly where it was (issue #531).
  // The same answer carries the idle deadline the "Stay signed in" banner
  // counts down to (ticket #536), so the poll also records it.
  useEffect(() => {
    if (!signedIn) {
      setSessionExpiresAt(null);
      setSessionCanRenew(false);
      setRenewError(null);
      return;
    }
    const timer = window.setInterval(() => {
      void (async () => {
        // Advance the countdown even when the check itself fails: a flaky
        // connection must not freeze the banner's clock.
        setSessionNow(Date.now());
        try {
          // The generated binding carries backend.SessionStatus; the local
          // shape is the subset this poll acts on.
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
          // A binding rejection is not a session end. Keep the session.
        }
      })();
    }, 60000);
    return () => window.clearInterval(timer);
  }, [adoptActiveUser, signedIn, pushToast]);

  // "Stay signed in" (ticket #536). A successful renewal moves the idle
  // deadline; a real session end takes #531's preservation path; anything
  // operational keeps the session and leaves the banner up with its reason.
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
      // A binding rejection is not a session end. Keep the session.
      setRenewError(
        "The session could not be renewed. Keep working; we will try again."
      );
    } finally {
      setRenewingSession(false);
    }
  }, [adoptActiveUser, pushToast]);

  const handleNewQuotation = useCallback(() => {
    void ClearRevisionContext().catch(() => undefined);
    if (newConfirmTimer.current) clearTimeout(newConfirmTimer.current);
    setConfirmingNew(false);
    resetForm();
    setPage("create");
  }, [resetForm]);

  // A draft count for the nav badge. Best-effort: a failure here must never
  // block the page the user asked for.
  const refreshDraftCount = useCallback(async () => {
    try {
      const rows = (await ListDrafts()) as DraftSummaryDTO[];
      setDraftCount(rows?.length ?? 0);
    } catch {
      /* the badge is decoration; leave the last known count alone */
    }
  }, []);

  // Once on sign-in, to give the badge a number. Re-run only when the Drafts
  // tab is opened or the editor hands a draft over: refreshing on every page
  // change would be a round trip the user cannot see the point of.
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

  // Ticket 02: restores the scroll position saved when the page was left, so
  // a settings round-trip returns to the same place. Forward navigation has
  // no saved position and lands at the top.
  useEffect(() => {
    const y = scrollPositions.current.get(page) ?? 0;
    try {
      window.scrollTo(0, y);
    } catch {
      // Plain-node harness: no window to scroll.
    }
  }, [page]);

  // Issue #622: one lookup of the selected customer's name, shared by Save
  // draft and the hero, so the two can never label the same selection
  // differently.
  const selectedCustomerName = useMemo(
    () => customerOptions.find((option) => option.value === customerId)?.label ?? "",
    [customerOptions, customerId]
  );

  const handleSaveDraft = useCallback(async () => {
    // Issue #605: the tour's editor is practice. Saving would persist made-up
    // lines into the real workspace, so the guard refuses before the binding
    // is reached and says why.
    if (activeTutorial === "quotation") {
      pushToast("info", TUTORIAL_PRACTICE_COPY);
      return;
    }
    setSavingDraft(true);
    try {
      const id = await SaveDraft(
        new backend.SavedDraft({
          Label: details.subject.trim(),
          Subject: details.subject.trim(),
          CustomerName: selectedCustomerName,
          Payload: JSON.stringify({ items, details, customerId }),
          ID: activeDraftId,
          ItemCount: countDraftItems(items),
          CustomerID: customerId,
        })
      );
      setActiveDraftId(id);
      setDraftSavedAt(new Date().toISOString());
      void SetDraftContext(id).catch(() => undefined);
      setDraftCount((count) => (activeDraftId === 0 ? count + 1 : count));
      // The work is on the server now; the crash copy has nothing left to save.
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
        // A draft is integers in the currency it was saved in. Opening it
        // under a different company currency would silently reinterpret
        // every amount, so the edit is blocked before the editor is touched.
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
        // Reissue the row keys from the restored list so the editor's React
        // identity never collides with keys left over from another quotation.
        // Sub-item ids only have to be unique within their own line, but the
        // counter that hands out new ones is global -- so it has to start past
        // every id already in use, not past the number of lines.
        // #648: stable line numbers are kept, and a draft written before them
        // is numbered by position so a new line can never reuse a bought one.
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
        // A draft has no issued revision, so no bought history to show.
        setEditingSource(null);
        setBoughtQuantities(new Map());
        // #652: retired whole-order discounts on old local drafts are dropped;
        // the issued revision keeps its stored value in the archive.
        setDetails({ ...restored.details, discountPercent: 0 });
        // A loaded draft keeps its own semantics: its header is work, not a
        // freshly applied default.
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
        // Logged as well as shown: a swallowed reason here once hid a shape
        // mismatch between the binding and the parser for a whole debugging
        // session. The editor is untouched either way -- failing before
        // setItems is the point.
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

  // A pasted copy always starts a new, unsaved quotation: no archived
  // number, revision, draft or preview travels with it, and the recalculation
  // and dirty tracking pick it up like typed input.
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
      // #648: a pasted copy numbers from 1 (it is a new quotation with no
      // bought history); the high-water mark starts past those lines.
      nextItemNoRef.current = { next: nextItemNo(applied.items) };
      setItems(applied.items);
      setEditingSource(null);
      setBoughtQuantities(new Map());
      setDetails({ ...applied.details, discountPercent: 0 });
      // A pasted copy is entered work, never a pristine default.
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

  // A marked archived-quotation payload pasted anywhere on the editor page
  // refills the whole form (#485). Capture runs before the cell and
  // description handlers below: only the marked payload is intercepted, and
  // ordinary text falls through to them untouched.
  const handleCopyPasteCapture = useCallback(
    (event: React.ClipboardEvent<HTMLDivElement>) => {
      // Issue #605: a marked quotation copy must never replace real editor
      // state while the Quotation tour is showing its own practice quotation.
      // Returning before preventDefault leaves an ordinary paste to the
      // browser, which is what a practice field should do with it.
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
      // A revision is integers in the currency it was issued in. Editing it
      // under a different company currency would silently reinterpret every
      // amount onto the next revision, so the edit is blocked before the
      // editor is touched.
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
        // One archive -> editor rule for Edit and copy/paste alike (#485):
        // the shared draft maps raw stored values, split descriptions and
        // legacy tax; the keys below give the lines their React identity.
        const draft = archivedToEditorDraft(quotation);
        nextKey.current = draft.items.length;
        nextSubId.current = 1;
        // #648: the revision's stored numbers are the identity the next
        // revision keeps; the counter starts one past the highest one, so a
        // line added now cannot land on an already-bought number. The
        // availability read below supplies the bought counts.
        nextItemNoRef.current = { next: nextItemNo(draft.items) };
        setItems(
          draft.items.map((item, index) => ({
            ...item,
            key: index,
            subItems: item.subItems.map((sub) => ({ ...sub, id: nextSubId.current++ })),
          }))
        );
        // Clear the previous quotation's badges before the new answer lands:
        // an old count beside a new line would name the wrong product.
        setBoughtQuantities(new Map());
        setEditingSource({
          quotationId: quotation.ID,
          revision: quotation.RevisionNumber,
        });
        setDetails(draft.details);
        // A revision being edited is work regardless of its subject.
        setPristineSubject(null);
        setCustomerId(draft.customerCode);
        setEditingQuote({
          number: quotation.QuoteNumber,
          revision: quotation.RevisionNumber + 1,
        });
        // A revision is never a draft: the saved draft that may exist for this
        // editor is unrelated work and must not be consumed by the export.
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

  // Issue #741: the home dashboard. One source for the page's reads (staff
  // never reach the admin report; see useHomeData), and one place where each
  // Next up verb goes to the real screen.
  const homeSource = useMemo(() => createHomeSource(), []);
  // Final Save opens the PO's review once the editor has mounted that draft
  // and published its shell actions. The request expires so a failed open
  // can never trigger a review later, on an unrelated visit to the same PO.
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
    // A draft with something left to fix stays in the editor, where the
    // blockers are listed; the review opens only for a saveable draft.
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
  // The header's New purchase order: the blank PO editor, with no draft and
  // no pending link carried over from earlier work.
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

  // Any input edit invalidates the review: the user must re-Prepare.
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

  // Entering sub-item mode converts the line: existing description bullets
  // become sub-items with their text pre-filled, and the main item takes
  // the rollup shape (Qty 1, the canonical unit) before the user prices
  // anything. The parent and each new sub-item carry the served canonical
  // unit (#337), not a hardcoded "Lot", so the backend's package gate — which
  // requires the parent to be the company's canonical unit — accepts it and a
  // company that renamed the unit sees their own.
  const handleEnableSubItems = useCallback((key: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.key !== key) return item;
        const lines = item.bullets.filter((line) => line.trim() !== "");
        // #648: sub-item numbers come from the line's high-water mark, so a
        // number a bought sub-item used is never handed to a new one.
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

  // Leaving sub-item mode keeps the composition readable as description
  // lines; the per-sub values go away with the pricing they described.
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
        // #648: the new sub-item takes the line's next stable number, never a
        // removed sub-item's number.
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

  // #746: a top-level line moves one place (Move up / Move down, Alt+↑/↓,
  // the ring). Its number follows its position; its identity (`no`) stays.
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

  // Bulk entry: a block pasted from Excel becomes one sub-item per row.
  // Columns are positional, matching the header the panel shows.
  const handleSubRowPaste = useCallback(
    (key: number, event: React.ClipboardEvent<HTMLTextAreaElement>) => {
      // #390: no money is parsed under an entry that cannot be known. The
      // editor is unmounted while liveEntry is null, so this is unreachable
      // through the UI and exists to keep the type honest.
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
          // #648: pasted rows are new sub-items on this line, so they take its
          // next stable numbers; a removed number is never reused.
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
      // #390: the same guard as the sub-row paste -- an unknown entry is
      // never the entry a pasted figure is parsed against.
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
          // #648: pasting over a line replaces its content, not its identity:
          // a bought line keeps the number its purchase order names.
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
    // Issue #605: practice lines must never reach the server as a real
    // quotation, even though the practice panel looks like the editor.
    if (activeTutorial === "quotation") {
      pushToast("info", TUTORIAL_PRACTICE_COPY);
      return;
    }
    // #390: a keyboard shortcut bypasses the rendered gate, so the refusal is
    // repeated here. Preparing under an unknown entry would store figures the
    // editor cannot even display.
    if (liveEntry === null) {
      pushToast("error", CURRENCY_UNKNOWN_TOAST);
      return;
    }
    setStatus({ type: "loading", message: "Validating quotation…" });

    // #648: every line carries its stable number. The number is attached after
    // the generated `QuotationInput` constructs, because its own `Items`
    // conversion copies only the fields the generated class knows and would
    // drop `No` until the bindings are regenerated.
    const lineItems = buildQuotationItemInputs(items, canonicalUnit);

    const input = new backend.QuotationInput({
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
    });
    input.Items = lineItems;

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

      // A pasted row is an edit, even when a cell happens to equal a default.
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

        // Only touch the tax fields when the pasted row actually carries them,
        // so a plain details paste leaves the current selection alone.
        // Columns: 8 = zone, 9 = type (Goods/Services), 10 = service category.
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
      setCustomerId(Number.parseInt(cols[6], 10) || 2);
    },
    []
  );

  // Issue #632: Reports owns busy/cancel/error and the visible snapshot; App
  // only passes that exact snapshot to the native renderer. The binding never
  // refetches, so the PDF cannot disagree with the screen. #683's workbook
  // export is the same contract over the same frozen view.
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
    // Issue #605: a signed revision cannot be unsent, and a practice one must
    // never be created. Refuse before the binding, exactly as Save and
    // Prepare do.
    if (activeTutorial === "quotation") {
      pushToast("info", TUTORIAL_PRACTICE_COPY);
      return;
    }
    // #390: the export shortcut bypasses the rendered gate exactly as prepare
    // does, and a signed revision cannot be unsent.
    if (liveEntry === null) {
      pushToast("error", CURRENCY_UNKNOWN_TOAST);
      return;
    }
    setStatus({ type: "loading", message: "Rendering PDF…" });
    try {
      // Device-local export default from Settings; blank means OS default.
      const fromDraft = activeDraftId > 0;
      await Export(window.localStorage.getItem(EXPORT_DIR_KEY) ?? "");
      clearPreview();
      void ClearRevisionContext().catch(() => undefined);
      void ClearDraftContext().catch(() => undefined);
      setEditingQuote(null);
      // The revision is issued; its bought badges belong to no editor now.
      setEditingSource(null);
      setBoughtQuantities(new Map());
      // The server consumed the draft with the export. Locally it is gone too,
      // and the badge comes down with it.
      setActiveDraftId(0);
      setDraftSavedAt(null);
      if (fromDraft) setDraftCount((count) => Math.max(0, count - 1));
      // The signed revision is stored; the crash copy is no longer the only
      // place this work exists.
      clearRecoverySnapshot(userRef.current?.ID ?? null);
      setStatus({ type: "idle", message: "" });
      pushToast("success", "Quotation exported.");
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
  }, [activeDraftId, clearPreview, pushToast, liveEntry, clearRecoverySnapshot, activeTutorial]);

  const ready = customerPreview !== null && breakdown !== null && quotationHTML !== null;
  // Issue #622: one pricing computation for the whole screen. The Quotation
  // hero and the Summary rail are both handed this object, so the two figures
  // cannot disagree and neither prices a second time.
  const quotationPricing = useMemo(
    () =>
      computePricing(
        items,
        details.discountPercent,
        details.taxZone,
        details.taxType,
        details.serviceCategory
      ),
    [
      items,
      details.discountPercent,
      details.taxZone,
      details.taxType,
      details.serviceCategory,
    ]
  );
  const hasRenderableItems = items.some(
    (item) =>
      item.description.trim() !== "" ||
      item.bullets.some((line) => line.trim() !== "") ||
      item.subItems.some((sub) => sub.description.trim() !== "")
  );
  const loading = status.type === "loading";

  const requestNewQuotation = () => {
    if (!dirty) {
      handleNewQuotation();
      return;
    }
    setConfirmingNew(true);
    if (newConfirmTimer.current) clearTimeout(newConfirmTimer.current);
    newConfirmTimer.current = setTimeout(() => setConfirmingNew(false), 6000);
  };

  // Global shortcuts: mod+S export, mod+Enter prepare, mod+N new, Alt+1-5
  // pages, ? overlay. Bare keys never fire while typing (the registry
  // enforces that); grid/archive scopes own their containers. Esc layers:
  // overlay, discard confirm, then detail back to archive.
  const [showHelp, setShowHelp] = useState(false);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // The PO source selector owns the keyboard while it is open: its dialog
      // handles Escape and contains Tab, and no global shortcut may act on
      // the page behind the modal.
      if (poSelectorOpen) return;
      // The tab-navigation discard prompt is modal too: Escape is Keep
      // editing, and no shortcut may navigate behind it.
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
          // Already in the Quotation editor: the editor's own confirm owns the
          // discard. Anywhere else, the leave guard runs first; once allowed,
          // the Editor page is shown before the existing confirmation can
          // render in its action bar.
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

  // PO source selector loaders (#467). The modal owns both steps (quotation,
  // then revision); these callbacks are its only transport, so the component
  // stays free of hidden API assumptions and both entry paths reuse the same
  // server data.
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

  // #648: what a purchase order already bought against the revision being
  // edited. The fetch is deliberately non-blocking for the editor and
  // fail-soft: a missing or failed answer leaves the badges hidden, never
  // claiming a zero that was never read.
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

  // Issue #491: admin pages are never shown to staff, even if a stale page
  // state or a shortcut somehow names one. The shell and the render below both
  // use this resolved page, so the Admin workspace cannot leak.
  const isAdmin = user?.Role === "admin";
  const visiblePage: AppPage = isAdminPage(page) && !isAdmin ? "home" : page;
  // Ticket 02: the workspace page kept alive behind a settings page. The
  // nearest workspace entry in the stack stays mounted hidden, so list
  // filters, page, scroll, the active tab and the review/confirm step are
  // the same components on return -- restored exactly, not re-derived.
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

  // Issue #595: the Features Tutorial lifecycle. Completion is per account on
  // this device; the practice PO is only an in-memory fixture.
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

  // Leaving every page that belongs to the tutorial's workspace closes the
  // tour without marking it seen. The next entry starts it again.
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

  // The practice order is only ever the workspace's Editor tab; the tour's
  // Drafts/Archive steps must show the real lists.
  const tutorialDraft =
    activeTutorial === "purchase-order"
      ? tutorialLinked && tutorialLinkedOrder !== null && tutorialReviewDto !== null
        ? tutorialLinkedOrder
        : blankPODraft
      : null;

  return (
    <>
      {showHelp && user !== null ? (
        <ShortcutsHelp onClose={() => setShowHelp(false)} />
      ) : null}
      {user !== null ? (
        <WhatsNewModal notes={whatsNew} onDismiss={dismissWhatsNew} />
      ) : null}
      <POQuotationSelector
        open={poSelectorOpen}
        mode={
          poSelectorMode === "repair"
            ? "repair"
            : poSelectorMode === "link"
              ? "link"
              : "entry"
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
            // rc3 C2: the selector's Link revision button returns a promise
            // the editor settles after persisting the draft, previewing and
            // linking it. A rejection keeps this dialog at step 2 with its
            // plain refusal; a success lets the editor's onLinkResult close it.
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
      {checkingSession ? (
        <div className="flex min-h-full items-center justify-center px-5">
          <div className="h-8 w-48 animate-pulse rounded-md bg-paper-muted" aria-label="Checking session" />
        </div>
      ) : user === null ? (
        <LoginPage onSignedIn={handleSignedIn} sessionEnded={sessionEnded} />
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
      {updateState?.UpdateAvailable ? (
        <UpdateBanner state={updateState} onDismiss={dismissUpdate} />
      ) : null}
      <AppShell
      page={visiblePage}
      settingsOrigin={settingsOrigin}
      inert={poLeave.pendingPage !== null}
      onNavigate={navigateFromShell}
      onBack={goBack}
      draftCount={draftCount}
      companyName={companyName}
      user={user}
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
                    : loading || savingDraft || !dirty
                }
                title={
                  activeTutorial === "quotation"
                    ? TUTORIAL_PRACTICE_COPY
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
                disabled={
                  activeTutorial === "quotation" ? loading : !ready || loading
                }
                leading={
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
                    <path d="M2.667 11.333v1.334A1.333 1.333 0 004 14h8a1.333 1.333 0 001.333-1.333v-1.334M11.333 8L8 11.333 4.667 8M8 11.333V2" />
                  </svg>
                }
              >
                Export PDF
              </Button>
            </div>
          </>
        ) : poShellActions !== null &&
          isPurchaseOrderWorkspacePage(visiblePage) ? (
          <>
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-caption text-ink-500">
                {poShellActions.dirty ? "Unsaved changes" : "All changes saved"}
                {poShellActions.sourceLess
                  ? " · Link a quotation before Final Save."
                  : ""}
              </span>
              {poShellActions.finalSaveBlockers !== undefined &&
              poShellActions.finalSaveBlockers.length > 0 ? (
                <div
                  role="group"
                  aria-label="Final Save blockers"
                  className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1"
                >
                  <span className="text-caption font-medium text-ink-700">
                    {poShellActions.finalSaveBlockers.length}{" "}
                    {poShellActions.finalSaveBlockers.length === 1
                      ? "thing"
                      : "things"}{" "}
                    to fix before Final Save
                  </span>
                  <ul className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
                    {poShellActions.finalSaveBlockers.map((entry) => (
                      <li key={entry.key} className="min-w-0">
                        <button
                          type="button"
                          onClick={entry.onFocus}
                          className="text-left text-caption text-accent-700 underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
                        >
                          {entry.message}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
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
                <Button
                  variant="primary"
                  aria-label="Final Save"
                  data-tutorial="po-final-save"
                  aria-disabled={
                    poShellActions.unresolvedCount > 0 ? true : undefined
                  }
                  busy={poShellActions.reviewLoading}
                  disabled={poShellActions.saving}
                  title={
                    poShellActions.unresolvedCount > 0
                      ? poShellActions.blockedMessage ?? undefined
                      : poShellActions.sourceLess
                        ? "Link a quotation before Final Save."
                        : undefined
                  }
                  onClick={() => {
                    poShellActions?.onFinalSave();
                  }}
                >
                  {poShellActions.reviewLoading ? "Loading review…" : "Final Save"}
                </Button>
              )}
            </div>
          </>
        ) : null
      }
    >
      {visiblePage === "home" ? (
        <HomeDashboard
          key={user?.ID ?? 0}
          source={homeSource}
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
          onLinkQuotation={() => {
            if (activeTutorial === "purchase-order") {
              setTutorialSelectorOpen(true);
              return;
            }
            setPOSelectorMode("link");
            setPOSelectorRepairID(null);
            setPOSelectorOpen(true);
          }}
          loadAvailability={loadPOSourceAvailability}
          pendingLinkTarget={pendingLinkTarget}
          onLinkTargetHandled={() => setPendingLinkTarget(null)}
          onLinked={(updated) => {
            // The workspace adopts the server's linked record so the editor
            // remounts on its stored source instead of the transient draft.
            poWorkspace.saved(updated);
            // #645: a saved record's linked source changes its cost evidence;
            // a draft link is invisible to the report's saved-only scope.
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
            // #645 Q645-2: a saved/finalized or corrected purchase order can
            // move money, dates, category or currency. Invalidate the whole
            // report cache conservatively; a draft save is outside the
            // server's saved-only evidence.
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
            // #645: repairing a source link rewrites the costed/capital/margin
            // evidence of a saved record.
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
        />
        </div>
      ) : null}

      {activeTutorial === "quotation" && visiblePage === "create" ? (
        // Issue #605: while the Quotation tour is live on the editor page, the
        // practice workspace replaces the real one entirely. The real draft,
        // its clipboard capture and its anchors are not mounted, so no tour
        // target can resolve to a real control and no practice edit can reach
        // real state. The guide must not wait for the currency catalogue
        // either: the practice lines are sandbox data, and the IDR fallback is
        // the one honest denomination for it.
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
        <div
          className="mx-auto flex w-full max-w-[1280px] flex-col gap-6"
          hidden={visiblePage !== "create"}
          onPasteCapture={handleCopyPasteCapture}
        >
          {/* Issue #627: the PO editor's banners sit above its grid, full
              width, and its header card is the left column's first child.
              The Quotation editor mirrors that so both workspaces read as one
              product. */}
          {status.type !== "idle" ? (
            <StatusBanner tone={status.type === "error" ? "danger" : "info"}>
              {loading ? (
                <span className="inline-flex items-center gap-2">
                  <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-accent-500" />
                  {status.message}
                </span>
              ) : (
                status.message
              )}
            </StatusBanner>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex min-w-0 flex-col gap-6">
              {/* Issue #623: the same dark hero the PO editor opens with,
                  mirroring the editor state. Issue #627: it is the left
                  column's first child, level with the Summary rail, exactly
                  as the PO editor's header card is. */}
              <QuotationHero
                customerName={selectedCustomerName}
                details={details}
                currencyCode={liveEntry?.code ?? companyCurrency}
                currency={liveEntry}
                customerGrand={quotationPricing.customerGrand}
                ppnAmount={quotationPricing.ppnAmount}
                quoteNumber={editingQuote?.number ?? null}
                nextRevision={editingQuote?.revision ?? null}
                draftSavedLabel={
                  draftSavedAt === null ? null : relativeSavedAt(draftSavedAt)
                }
                ready={ready}
              />

              <DetailsPanel
                value={details}
                customerId={customerId}
                customerOptions={customerOptions}
                incotermOptions={INCOTERM_OPTIONS}
                taxZoneOptions={TAX_ZONE_OPTIONS}
                taxTypeOptions={TAX_TYPE_OPTIONS}
                onChange={(patch) => setDetails((current) => ({ ...current, ...patch }))}
                onCustomerChange={setCustomerId}
                onPaste={handlePasteDetails}
              />

              {/* #390: no line-item pricing while the live entry is unknown.
                  Removing this gate reintroduces Rp over USD minor units. */}
              {liveEntry === null ? (
                <CurrencyUnknownCard
                  code={companyCurrency}
                  onRetry={() => void loadCatalogue()}
                />
              ) : (
                <div>
                  {/* #337: the served unit list failed to load. Say so and
                      offer a retry rather than leaving the selects disabled
                      on a pending label that would never resolve. */}
                  {unitsError && storedUoMs === null ? (
                    <div className="mb-4">
                      <StatusBanner tone="danger">
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
                          <span>
                            The unit list couldn't be loaded, so units can't be
                            chosen yet. New lines use the company's canonical unit.
                          </span>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => void loadUnits()}
                          >
                            Try again
                          </Button>
                        </span>
                      </StatusBanner>
                    </div>
                  ) : null}
                  <div data-tutorial="quotation-lines-header">
                    <SectionHeading
                      title="Line items"
                      action={
                        <span className="text-caption text-ink-500">
                          Toggle margin per line
                        </span>
                      }
                    />
                  </div>
                  <LineSelectionBar
                    count={lineSelection.count}
                    summary={lineSelection.summary}
                    onDelete={lineSelection.deleteSelected}
                    onClear={lineSelection.clear}
                    canMoveUp={lineSelection.selectionActions.canMoveUp}
                    canMoveDown={lineSelection.selectionActions.canMoveDown}
                    onMoveUp={lineSelection.selectionActions.moveUp}
                    onMoveDown={lineSelection.selectionActions.moveDown}
                  />
                  <LineDeleteNotice
                    notice={lineSelection.notice}
                    onUndo={lineSelection.undo}
                    onDismiss={lineSelection.dismissNotice}
                  />
                  <ItemEditor
                    items={items}
                    currency={liveEntry}
                    rowSelection={lineSelection.rowSelection}
                    onRowSelect={lineSelection.onRowSelect}
                    selectionActions={lineSelection.selectionActions}
                    onMoveItem={handleMoveItem}
                    boughtQuantities={boughtQuantities}
                    uomOptions={storedUoMs ?? []}
                    uomPendingLabel={
                      storedUoMs === null
                        ? unitsError
                          ? "Units unavailable"
                          : "Loading units…"
                        : undefined
                    }
                    onAddItem={handleAddItem}
                    onRemoveItem={handleRemoveItem}
                    onChange={handleItemChange}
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
                    onPasteItems={handlePaste}
                  />
                </div>
              )}
            </div>

            {/* #390: the rail prices what is typed above it; with no entry it
                would price in the wrong denomination. */}
            {liveEntry === null ? null : (
              <div className="xl:sticky xl:top-[80px] xl:self-start">
                <SummaryRail
                  items={items}
                  currency={liveEntry}
                  pricing={quotationPricing}
                  discountPercent={details.discountPercent}
                  taxZone={details.taxZone}
                  taxType={details.taxType}
                  serviceCategory={details.serviceCategory}
                />
              </div>
            )}
          </div>

          {/* #390: the review carries the customer preview in the live
              currency, margin and nett included. */}
          {ready && liveEntry !== null ? (
            <ReviewPanel
              customer={customerPreview}
              currency={liveEntry}
              internal={breakdown}
              quotationHTML={quotationHTML}
            />
          ) : null}
        </div>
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
            // #390: every row's grand total is live-currency chrome until the
            // catalogue loads, so nothing renders while the entry is unknown.
            liveEntry === null ? (
              <CurrencyUnknownCard
                code={companyCurrency}
                onRetry={() => void loadCatalogue()}
              />
            ) : (
              // The currency prop is the initial-render fallback only: ArchivePage
              // fetches the catalogue itself and resolves each row's REVISION
              // currency in-page (row.Currency, filled by the server and plumbed
              // through archive.go). The live entry covers the window before the
              // catalogue loads, never a row's steady state.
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
            // #390: the detail page shows margin, tax and nett in the live
            // currency until the revision's own is resolved.
            liveEntry === null ? (
              <CurrencyUnknownCard
                code={companyCurrency}
                onRetry={() => void loadCatalogue()}
              />
            ) : (
              // Same fallback shape as ArchivePage: QuotationDetailPage fetches the
              // catalogue itself and resolves the revision's own currency
              // (quotation.Currency) in-page once GetQuotationRevision returns. The
              // live entry is only the initial render's currency until then.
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
          onCompanyDirtyChange={setCompanyDirty}
          onCompanyChanged={() => {
            // A company save (name, currency, canonical unit, or the unit list
            // itself) reaches the editor through here: re-read the profile and
            // the served list so the dropdown and the canonical default track
            // what was just saved.
            void loadCompany();
            void loadUnits();
          }}
        />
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
      <FeaturesTutorial
        workspace={activeTutorial}
        steps={
          activeTutorial === "quotation"
            ? QUOTATION_TUTORIAL_STEPS
            : PURCHASE_ORDER_TUTORIAL_STEPS
        }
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
    ) : null}
    </>
      )}
    </>
  );
}

export default App;
