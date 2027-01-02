import {
  isPurchaseOrderBusinessCategory,
  type PurchaseOrderBusinessCategory,
} from "./purchaseOrder";

import {
  PO_LIST_MAX_PAGE_SIZE,
  PO_LIST_MIN_PAGE_SIZE,
} from "./purchaseOrderLimits";
export { PO_LIST_MAX_PAGE_SIZE, PO_LIST_MIN_PAGE_SIZE };

export const PO_LIST_PAGE_SIZE = 15;

const RECEIVED_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function formatReceivedDate(raw: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (match === null) return raw;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return raw;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return raw;
  }
  return `${day} ${RECEIVED_MONTHS[month - 1]} ${year}`;
}

export const PO_LIST_SEARCH_PAUSE_MS = 250;

export interface POListRowDTO {
  UUID: string;
  State: string;
  PONumber: string;
  QuoteNumber: string;
  CustomerName: string;
  ReceivedDate: string;
  Currency: string;
  BusinessCategory?: string;
  ID: number;
  CustomerID: number;
  SourceRevision: number;
  SourceMissing: boolean;
  SourceState?: string;
}

export interface POListCustomerDTO {
  Name: string;
  ID: number;
}

export function sourceStateOfRow(
  row: Pick<POListRowDTO, "SourceState" | "SourceMissing" | "CustomerID" | "QuoteNumber">
): "live" | "never" | "former" {
  if (row.SourceState === "live" || row.SourceState === "never" || row.SourceState === "former") {
    return row.SourceState;
  }
  if (row.SourceMissing === true) return "former";
  return "live";
}

export function sourceRevisionLabel(row: POListRowDTO): string {
  const state = sourceStateOfRow(row);
  if (state === "never") return "No quotation linked";
  if (state === "former") return `Former quotation · revision ${row.SourceRevision}`;
  return `Revision ${row.SourceRevision}`;
}

export function quotationCellLabel(row: POListRowDTO): string {
  if (sourceStateOfRow(row) === "never") return "-";
  return row.QuoteNumber;
}

export function customerCellLabel(row: POListRowDTO): string {
  if (row.CustomerName.trim() !== "") return row.CustomerName;
  return sourceStateOfRow(row) === "never" ? "-" : "";
}

export interface POListPageDTO {
  PurchaseOrders: POListRowDTO[];
  Customers: POListCustomerDTO[];
  Page: number;
  PageSize: number;
  Total: number;
  TotalPages: number;
}

export interface POListQuery {
  Search: string;
  State: string;
  CustomerIDs: number[];
  ReceivedFrom: string;
  ReceivedTo: string;
  SourceMissing: string;
  Category: string;
  Page: number;
  PageSize: number;
}

export type POListStateFilter = "" | "draft" | "saved";

export type POListCategoryFilter = PurchaseOrderBusinessCategory;

export type POListSourceMissingFilter = "any" | "only" | "exclude";

export interface POListFilters {
  search: string;
  customerIds: number[];
  receivedFrom: string;
  receivedTo: string;
  state: POListStateFilter;
  sourceMissing: POListSourceMissingFilter;
  category: POListCategoryFilter;
}

export interface POListState {
  filters: POListFilters;
  page: number;
  rows: POListRowDTO[];
  customers: POListCustomerDTO[];
  pageSize: number;
  total: number;
  totalPages: number;
  loading: boolean;
  error: string | null;
  seq: number;
}

export type POListAction =
  | { type: "filtersChanged"; patch: Partial<POListFilters> }
  | { type: "pageChanged"; page: number }
  | { type: "pageSizeChanged"; pageSize: number }
  | { type: "resetFilters"; state?: POListStateFilter }
  | { type: "queryStarted"; seq: number }
  | { type: "queryLoaded"; seq: number; page: POListPageDTO }
  | { type: "queryFailed"; seq: number; error: string };

export function resetPOListFilters(state: POListStateFilter = ""): POListFilters {
  return {
    search: "",
    customerIds: [],
    receivedFrom: "",
    receivedTo: "",
    state,
    sourceMissing: "any",
    category: "",
  };
}

export const initialPOListFilters: POListFilters = resetPOListFilters();

export const initialPOListState: POListState = {
  filters: initialPOListFilters,
  page: 1,
  rows: [],
  customers: [],
  pageSize: PO_LIST_PAGE_SIZE,
  total: 0,
  totalPages: 1,
  loading: false,
  error: null,
  seq: 0,
};

export type POListMode = "drafts" | "archive";

export function modeState(mode: POListMode): POListStateFilter {
  return mode === "drafts" ? "draft" : "saved";
}

export function initialPOListStateFor(
  mode: POListMode,
  pageSize: number = PO_LIST_PAGE_SIZE
): POListState {
  return {
    ...initialPOListState,
    pageSize:
      Number.isInteger(pageSize) && pageSize >= 1
        ? pageSize
        : PO_LIST_PAGE_SIZE,
    filters: resetPOListFilters(modeState(mode)),
  };
}

function validFilterDate(raw: string): boolean {
  const text = raw.trim();
  if (text === "") return true;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function buildPOListQuery(
  filters: POListFilters,
  page: number,
  pageSize: number
): { query: POListQuery | null; error: string | null } {
  if (!Number.isInteger(page) || page < 1) {
    return { query: null, error: "Page must be a positive whole number." };
  }
  if (
    !Number.isInteger(pageSize) ||
    pageSize < PO_LIST_MIN_PAGE_SIZE ||
    pageSize > PO_LIST_MAX_PAGE_SIZE
  ) {
    return {
      query: null,
      error: `Page size must be between ${PO_LIST_MIN_PAGE_SIZE} and ${PO_LIST_MAX_PAGE_SIZE}.`,
    };
  }
  if (filters.state !== "" && filters.state !== "draft" && filters.state !== "saved") {
    return { query: null, error: "State must be draft or saved." };
  }
  if (
    filters.sourceMissing !== "any" &&
    filters.sourceMissing !== "only" &&
    filters.sourceMissing !== "exclude"
  ) {
    return { query: null, error: "Source missing must be any, only or exclude." };
  }
  if (
    filters.category !== "" &&
    !isPurchaseOrderBusinessCategory(filters.category)
  ) {
    return { query: null, error: "Business category must be All, FM, FAB, SUPPLY_GEN or OTHERS." };
  }
  if (!validFilterDate(filters.receivedFrom)) {
    return { query: null, error: "Received from must be a YYYY-MM-DD date." };
  }
  if (!validFilterDate(filters.receivedTo)) {
    return { query: null, error: "Received to must be a YYYY-MM-DD date." };
  }
  const from = filters.receivedFrom.trim();
  const to = filters.receivedTo.trim();
  if (from !== "" && to !== "" && from > to) {
    return {
      query: null,
      error: "Received from must be on or before received to.",
    };
  }
  if (!filters.customerIds.every((id) => Number.isInteger(id) && id > 0)) {
    return { query: null, error: "Customer selection must be a list of customer ids." };
  }
  return {
    query: {
      Search: filters.search.trim(),
      State: filters.state,
      CustomerIDs: [...filters.customerIds],
      ReceivedFrom: from,
      ReceivedTo: to,
      SourceMissing: filters.sourceMissing,
      Category: filters.category,
      Page: page,
      PageSize: pageSize,
    },
    error: null,
  };
}

export function activeFilterCount(filters: POListFilters): number {
  let count = 0;
  if (filters.search.trim() !== "") count += 1;
  if (filters.customerIds.length > 0) count += 1;
  if (filters.receivedFrom.trim() !== "") count += 1;
  if (filters.receivedTo.trim() !== "") count += 1;
  if (filters.state !== "") count += 1;
  if (filters.sourceMissing !== "any") count += 1;
  if (filters.category !== "") count += 1;
  return count;
}

export function hasActiveFilters(filters: POListFilters): boolean {
  return activeFilterCount(filters) > 0;
}

export function toggleCustomerFilter(
  filters: POListFilters,
  customerId: number
): POListFilters {
  const selected = filters.customerIds.includes(customerId);
  return {
    ...filters,
    customerIds: selected
      ? filters.customerIds.filter((id) => id !== customerId)
      : [...filters.customerIds, customerId],
  };
}

export function poListQueryDelay(previousSearch: string, search: string): number {
  if (previousSearch === search) return 0;
  return search.trim() === "" ? 0 : PO_LIST_SEARCH_PAUSE_MS;
}

export function poNumberLabel(row: POListRowDTO): string {
  return row.PONumber.trim() === "" ? "Not entered" : row.PONumber;
}

export function canOpenRow(row: POListRowDTO): boolean {
  return row.State === "draft" || row.State === "saved";
}

export function poListReducer(state: POListState, action: POListAction): POListState {
  switch (action.type) {
    case "filtersChanged":
      return {
        ...state,
        filters: {
          ...state.filters,
          ...action.patch,
          customerIds: action.patch.customerIds
            ? [...action.patch.customerIds]
            : state.filters.customerIds,
        },
        page: 1,
      };
    case "pageChanged": {
      const page = Math.min(Math.max(action.page, 1), Math.max(state.totalPages, 1));
      if (page === state.page) return state;
      return { ...state, page };
    }
    case "pageSizeChanged": {
      const size = action.pageSize;
      if (
        !Number.isInteger(size) ||
        size < PO_LIST_MIN_PAGE_SIZE ||
        size > PO_LIST_MAX_PAGE_SIZE ||
        size === state.pageSize
      ) {
        return state;
      }
      return { ...state, pageSize: size, page: 1 };
    }
    case "resetFilters":
      return {
        ...state,
        filters: resetPOListFilters(action.state ?? ""),
        page: 1,
        error: null,
      };
    case "queryStarted":
      return { ...state, seq: action.seq, loading: true, error: null };
    case "queryLoaded": {
      if (action.seq !== state.seq) return state;
      const rows = Array.isArray(action.page.PurchaseOrders)
        ? action.page.PurchaseOrders
        : [];
      const customers = Array.isArray(action.page.Customers)
        ? action.page.Customers
        : [];
      return {
        ...state,
        rows,
        customers,
        page: action.page.Page >= 1 ? action.page.Page : state.page,
        pageSize:
          action.page.PageSize >= 1 ? action.page.PageSize : PO_LIST_PAGE_SIZE,
        total: Math.max(action.page.Total, 0),
        totalPages: Math.max(action.page.TotalPages, 1),
        loading: false,
        error: null,
      };
    }
    case "queryFailed":
      if (action.seq !== state.seq) return state;
      return { ...state, rows: [], loading: false, error: action.error };
    default:
      return state;
  }
}
