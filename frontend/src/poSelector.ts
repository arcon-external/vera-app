export interface POSourceActivePO {
  id: number;
  state: "draft" | "saved";
}

export interface POSourceQuotation {
  id: number;
  quoteNumber: string;
  subject: string;
  customerName: string;
  latestRevision: number;
  issuedRevisionCount: number;
  activePO: POSourceActivePO | null;
  allBought: boolean;
  leafCount: number;
  remainingLeafCount: number;
  savedPoCount: number;
  draftPoCount: number;
  legacyHeaderDiscount: boolean;
  closed: boolean;
  closedAt: string | null;
  closedReason: string;
  validUntil: string | null;
  expiredUnclosed: boolean;
}

export interface POSourceAvailabilityItem {
  quotationItemNo: number;
  quotationSubNo: number | null;
  label: string;
  description: string;
  parentDescription?: string;
  groupKey?: string;
  descriptionLines?: string[];
  uom: string;
  quotedQuantityScaled: number;
  boughtQuantityScaled: number;
  draftQuantityScaled: number;
  remainingQuantityScaled: number;
  overBoughtQuantityScaled: number;
  quotedUnitPriceMinor: number;
}

export interface POSourceAvailability {
  quotationId: number;
  revisionNumber: number;
  latestRevision: number;
  allBought: boolean;
  legacyHeaderDiscount: boolean;
  savedPoCount: number;
  draftPoCount: number;
  closed: boolean;
  closedAt: string | null;
  closedReason: string;
  validUntil: string | null;
  expiredUnclosed: boolean;
  items: POSourceAvailabilityItem[];
}

export interface POSourceSelectionItem {
  quotationItemNo: number;
  quotationSubNo: number | null;
}

export function availabilityLeafKey(item: {
  quotationItemNo: number;
  quotationSubNo: number | null;
}): string {
  return item.quotationSubNo === null
    ? `${item.quotationItemNo}.`
    : `${item.quotationItemNo}.${item.quotationSubNo}`;
}

export interface POSourcePage {
  quotations: POSourceQuotation[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface POSourceRevision {
  revision: number;
  issuedAt: string;
}

export interface POSourceSelection {
  quotationId: number;
  revisionNumber: number;
}

export interface POSourceValidation {
  valid: boolean;
  reason?: string;
}

export interface POSourceQuery {
  page: number;
  search: string;
  hideUsed: boolean;
  excludePOID?: number;
}

export type POSourceSelectorMode = "entry" | "link" | "repair";

export interface QuotationBlockOptions {
  mode?: POSourceSelectorMode;
  receivedDate?: string;
}

export type POSourceStep = 1 | 2;

export interface POSourceSelectorState {
  step: POSourceStep;
  search: string;
  page: number;
  hideUsed: boolean;
  rows: POSourceQuotation[];
  pageSize: number;
  total: number;
  totalPages: number;
  rowsLoading: boolean;
  rowsError: string | null;
  selected: POSourceQuotation | null;
  revisions: POSourceRevision[];
  revisionsLoading: boolean;
  revisionsError: string | null;
  selectedRevision: number | null;
  availability: POSourceAvailability | null;
  confirming: boolean;
  confirmError: string | null;
}

export const initialPOSourceSelectorState: POSourceSelectorState = {
  step: 1,
  search: "",
  page: 1,
  hideUsed: false,
  rows: [],
  pageSize: 15,
  total: 0,
  totalPages: 1,
  rowsLoading: false,
  rowsError: null,
  selected: null,
  revisions: [],
  revisionsLoading: false,
  revisionsError: null,
  selectedRevision: null,
  availability: null,
  confirming: false,
  confirmError: null,
};

export type POSourceSelectorAction =
  | { type: "rowsLoading" }
  | { type: "rowsLoaded"; page: POSourcePage }
  | { type: "rowsFailed"; error: string }
  | { type: "searchChanged"; search: string }
  | { type: "pageChanged"; page: number }
  | { type: "hideUsedChanged"; hideUsed: boolean }
  | {
      type: "quotationSelected";
      quotation: POSourceQuotation;
      allowUnavailable?: boolean;
      mode?: POSourceSelectorMode;
      receivedDate?: string;
    }
  | { type: "revisionsLoading" }
  | { type: "revisionsLoaded"; quotationId: number; revisions: POSourceRevision[] }
  | { type: "revisionsFailed"; quotationId: number; error: string }
  | { type: "revisionSelected"; revision: number }
  | { type: "back" }
  | { type: "confirmStarted" }
  | { type: "confirmFailed"; error: string }
  | { type: "reset" };

export function canContinue(state: POSourceSelectorState): boolean {
  return (
    state.step === 2 &&
    state.selected !== null &&
    state.selectedRevision !== null &&
    !state.revisionsLoading
  );
}

export function canConfirm(state: POSourceSelectorState): boolean {
  return canContinue(state) && !state.confirming;
}

export function selectionOf(
  state: POSourceSelectorState
): POSourceSelection | null {
  if (state.step !== 2 || state.selected === null || state.selectedRevision === null) {
    return null;
  }
  return {
    quotationId: state.selected.id,
    revisionNumber: state.selectedRevision,
  };
}

export function isExpiredUnclosed(row: POSourceQuotation): boolean {
  return !row.closed && row.expiredUnclosed;
}

export function poSourceRowPriority(row: POSourceQuotation): number {
  if (row.closed) return 2;
  if (isExpiredUnclosed(row)) return 1;
  return 0;
}

export function sortPOSourceRows(
  rows: POSourceQuotation[]
): POSourceQuotation[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort(
      (left, right) =>
        poSourceRowPriority(left.row) - poSourceRowPriority(right.row) ||
        left.index - right.index
    )
    .map((entry) => entry.row);
}

export function visibleRows(
  rows: POSourceQuotation[],
  hideUsed: boolean
): POSourceQuotation[] {
  const filtered = hideUsed
    ? rows.filter((row) => !row.expiredUnclosed)
    : rows;
  return sortPOSourceRows(filtered);
}

export function quotationBlocked(
  row: POSourceQuotation,
  options: QuotationBlockOptions = {}
): boolean {
  const mode = options.mode ?? "entry";
  if (mode === "repair") return false;
  return row.closed;
}

export function draftOf(row: POSourceQuotation): POSourceActivePO | null {
  return row.activePO !== null && row.activePO.state === "draft"
    ? row.activePO
    : null;
}

export const PO_SOURCE_SEARCH_PAUSE_MS = 250;

export function poSourceQueryDelay(
  previousSearch: string,
  search: string
): number {
  if (previousSearch === search) return 0;
  return search.trim() === "" ? 0 : PO_SOURCE_SEARCH_PAUSE_MS;
}

export function tabStopIndex(
  count: number,
  current: number,
  shift: boolean
): number {
  if (count < 1) return -1;
  if (current < 0 || current >= count) return shift ? count - 1 : 0;
  return shift ? (current - 1 + count) % count : (current + 1) % count;
}

export function poSourceSelectorReducer(
  state: POSourceSelectorState,
  action: POSourceSelectorAction
): POSourceSelectorState {
  switch (action.type) {
    case "reset":
      return initialPOSourceSelectorState;
    case "rowsLoading":
      return { ...state, rowsLoading: true, rowsError: null };
    case "rowsLoaded":
      return {
        ...state,
        rows: action.page.quotations,
        page: action.page.page,
        pageSize: action.page.pageSize,
        total: action.page.total,
        totalPages: action.page.totalPages,
        rowsLoading: false,
        rowsError: null,
      };
    case "rowsFailed":
      return {
        ...state,
        rows: [],
        rowsLoading: false,
        rowsError: action.error,
      };
    case "searchChanged":
      return { ...state, search: action.search, page: 1 };
    case "pageChanged":
      return action.page < 1 ? state : { ...state, page: action.page };
    case "hideUsedChanged":
      return { ...state, hideUsed: action.hideUsed, page: 1 };
    case "quotationSelected":
      if (
        state.step !== 1 ||
        (quotationBlocked(action.quotation, {
          mode: action.mode,
          receivedDate: action.receivedDate,
        }) &&
          !action.allowUnavailable)
      ) {
        return state;
      }
      return {
        ...state,
        step: 2,
        selected: action.quotation,
        revisions: [],
        revisionsLoading: true,
        revisionsError: null,
        selectedRevision: null,
        availability: null,
        confirming: false,
        confirmError: null,
      };
    case "revisionsLoading":
      return { ...state, revisionsLoading: true, revisionsError: null };
    case "revisionsLoaded": {
      if (state.selected === null || state.selected.id !== action.quotationId) {
        return state;
      }
      const sole = action.revisions.length === 1 ? action.revisions[0].revision : null;
      const stillListed =
        state.selectedRevision !== null &&
        action.revisions.some((revision) => revision.revision === state.selectedRevision);
      return {
        ...state,
        revisions: action.revisions,
        revisionsLoading: false,
        revisionsError: null,
        selectedRevision: stillListed ? state.selectedRevision : sole,
      };
    }
    case "revisionsFailed":
      if (state.selected === null || state.selected.id !== action.quotationId) {
        return state;
      }
      return {
        ...state,
        revisions: [],
        revisionsLoading: false,
        revisionsError: action.error,
        selectedRevision: null,
      };
    case "revisionSelected":
      if (state.step !== 2) return state;
      return {
        ...state,
        selectedRevision: action.revision,
        availability: null,
        confirming: false,
        confirmError: null,
      };
    case "back":
      if (state.step !== 2) return state;
      return {
        ...state,
        step: 1,
        selected: null,
        revisions: [],
        revisionsLoading: false,
        revisionsError: null,
        selectedRevision: null,
        availability: null,
        confirming: false,
        confirmError: null,
      };
    case "confirmStarted":
      if (!canConfirm(state)) return state;
      return { ...state, confirming: true, confirmError: null };
    case "confirmFailed":
      if (state.step !== 2) return state;
      return { ...state, confirming: false, confirmError: action.error };
    default:
      return state;
  }
}
