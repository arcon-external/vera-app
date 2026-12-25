import { useEffect, useReducer, useRef, useState } from "react";
import { ListPurchaseOrders } from "@backend/backend/Quotation";
import { errorMessage } from "../errors";
import {
  buildPOListQuery,
  canOpenRow,
  customerCellLabel,
  formatReceivedDate,
  initialPOListState,
  initialPOListStateFor,
  modeState,
  poListQueryDelay,
  poListReducer,
  poNumberLabel,
  quotationCellLabel,
  sourceRevisionLabel,
  toggleCustomerFilter,
  type POListAction,
  type POListFilters,
  type POListMode,
  type POListPageDTO,
  type POListRowDTO,
  type POListSourceMissingFilter,
  type POListState,
  type POListStateFilter,
} from "../poList";
import { DeletionDialog } from "./DeletionDialog";
import { Pager } from "./Pager";
import { Select } from "./Select";
import { Badge, Button, Card } from "./ui";
import { DateRangeField } from "./search/DateRangeField";
import { FacetChecklist } from "./search/FacetChecklist";
import { FilterChips, type FilterChip } from "./search/FilterChips";
import { FilterField, FiltersPopover } from "./search/FiltersPopover";
import { ListToolbar } from "./search/ListToolbar";
import { HighlightMatches } from "./search/match";
import { SearchEmptyState } from "./search/SearchEmptyState";
import { SearchField } from "./search/SearchField";
import { useSearchShortcut } from "./search/useSearchShortcut";
import {
  PURCHASE_ORDER_BUSINESS_CATEGORY_OPTIONS,
  purchaseOrderBusinessCategoryLabel,
} from "../purchaseOrder";

// Issue #469: the Purchase Order archive. Staff find a PO by its customer
// number, its source Quotation number, or its customer, then open the exact
// draft by id through the #468 editor. The server owns filtering, ordering and
// paging; this page only says which filters, page and page size are current.
// Issue #492: the page size is the account's saved preference (default 15),
// and the server's effective PageSize is authoritative after each load.
//
// #480 adds the admin-only permanent-deletion entry point. A row whose source
// Quotation was deleted renders the Source missing badge from #469's contract;
// the archive's source-missing filter is still #481's surface, so the control
// stays disabled here.

export interface PurchaseOrderListPageProps {
  /** Opens the #468 draft editor for one row id. */
  onOpen: (id: number) => void;
  /** Starts a new PO through the shared source selector. */
  onAdd: () => void;
  /** Whether the signed-in user may permanently delete a record. */
  isAdmin?: boolean;
  /**
   * Issue #491: Drafts and Archive are separate tabs now. The mode pins the
   * stored state the tab is about; the other filters are unchanged.
   */
  mode?: POListMode;
  /**
   * Issue #492: the account's remembered page size, used for the initial list
   * state. The server's own page size is authoritative once a page loads.
   */
  pageSize?: number;
  /**
   * Issue #645: a permanent deletion was confirmed. Reports listens for this to
   * mark its cached evidence stale. Only a saved record changes report
   * evidence, so a deleted draft stays silent.
   */
  onDeleted?: () => void;
  /**
   * rc4 (#725): the account chose a new rows-per-page. The list returns to
   * page 1 itself; the caller persists the choice as the workspace preference.
   */
  onPageSizeChange?: (pageSize: number) => void;
}

export interface PurchaseOrderListViewProps {
  state: POListState;
  dispatch: (action: POListAction) => void;
  /**
   * Opens one row by id. May return a promise the row awaits: while it is
   * pending the row's Open button reads "Opening…" and is disabled; a
   * rejection re-enables it and the caller shows the failure.
   */
  onOpen: (id: number) => void | Promise<unknown>;
  onAdd: () => void;
  onRetry: () => void;
  /** Pins the stored state to one tab; absent keeps the State control. */
  mode?: POListMode;
  /** Present only for an admin; absent renders no ⋯ menu column at all. */
  onDelete?: (row: POListRowDTO) => void;
  /** Called after a rows-per-page change, to remember the choice. */
  onPageSizeChange?: (pageSize: number) => void;
  /** Static snapshots only: render the Filters panel open. */
  filtersDefaultOpen?: boolean;
}

const PO_NOUN = { one: "purchase order", other: "purchase orders" };

const STATE_OPTIONS = [
  { value: "", label: "All states" },
  { value: "draft", label: "Draft" },
  { value: "saved", label: "Saved" },
];

// #481: the source state is an independent predicate, not a third entry
// state. The server names the modes "only" and "exclude"; the labels say what
// the reader sees so neither a Draft nor a Saved record is implied to move.
const SOURCE_OPTIONS = [
  { value: "any", label: "Any source" },
  { value: "only", label: "Source missing only" },
  { value: "exclude", label: "Source present only" },
];

// #628: the archive filter. All is first and is the default; the four codes
// are the client's reporting vocabulary. Unassigned rows still appear under
// All, so a pre-category record never disappears from the archive.
const CATEGORY_OPTIONS = [
  { value: "", label: "All categories" },
  ...PURCHASE_ORDER_BUSINESS_CATEGORY_OPTIONS.filter(
    (option) => option.value !== ""
  ),
];

/**
 * rc5 (#733): a received-date range for its chip, without repeating what both
 * ends share: "1–30 Sep 2026", "1 Sep–15 Oct 2026", "1 Dec 2026–5 Jan 2027".
 */
export function formatReceivedRange(from: string, to: string): string {
  const start = formatReceivedDate(from).split(" ");
  const end = formatReceivedDate(to).split(" ");
  if (start.length !== 3 || end.length !== 3) {
    return `${formatReceivedDate(from)}–${formatReceivedDate(to)}`;
  }
  if (start[2] !== end[2]) return `${start.join(" ")}–${end.join(" ")}`;
  if (start[1] !== end[1]) return `${start[0]} ${start[1]}–${end.join(" ")}`;
  return `${start[0]}–${end.join(" ")}`;
}

function SourceMissingBadge() {
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-md border border-danger-200 bg-danger-50 px-2 py-0.5 text-micro font-medium uppercase text-danger-700">
      Source missing
    </span>
  );
}

/**
 * Ticket 03: one row's admin menu. The destructive action lives here, never
 * beside Open: one "⋯" trigger, one danger menu item, Escape and outside
 * pointer close it and return focus. Non-admins never render this component
 * (or its table column), not a disabled copy of it.
 */
function RowMenu({ label, onDelete }: { label: string; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const groupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (groupRef.current?.contains(event.target as Node) !== true) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open ]);

  const close = () => {
    setOpen(false);
    groupRef.current?.querySelector("button")?.focus();
  };

  return (
    <div
      ref={groupRef}
      className="relative inline-flex"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          close();
        }
      }}
    >
      <Button
        variant="ghost"
        size="sm"
        className="h-11 w-11 px-0 lg:h-auto lg:w-8"
        aria-label={`More actions for purchase order ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span aria-hidden="true" className="text-lead leading-none">
          ⋯
        </span>
      </Button>
      {open ? (
        <div
          role="menu"
          aria-label={`More actions for purchase order ${label}`}
          className="absolute right-0 top-full z-30 mt-1 w-56 overflow-hidden rounded-lg border border-rule bg-white py-1 shadow-pop"
        >
          <button
            type="button"
            role="menuitem"
            aria-label={`Delete purchase order ${label}`}
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
            className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-small text-danger-600 transition-colors hover:bg-danger-50 focus-visible:outline-hidden focus-visible:bg-danger-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-danger-500/40"
          >
            Delete purchase order…
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function PurchaseOrderListView({
  state,
  dispatch,
  onOpen,
  onAdd,
  onRetry,
  mode,
  onDelete,
  onPageSizeChange,
  filtersDefaultOpen = false,
}: PurchaseOrderListViewProps) {
  const pinnedState = mode === undefined ? null : modeState(mode);
  const { filters } = state;
  const searchText = filters.search.trim();
  const receivedFrom = filters.receivedFrom.trim();
  const receivedTo = filters.receivedTo.trim();
  const patch = (next: Partial<POListFilters>) =>
    dispatch({ type: "filtersChanged", patch: next });
  // rc5 (#733): the filter dimensions behind the Filters button. The search
  // text is never one of them (the field shows it), a date range is one
  // dimension, and the tab's pinned state is the tab, never a filter.
  const chips: FilterChip[] = [];
  if (pinnedState === null && filters.state !== "") {
    chips.push({
      key: "state",
      label: filters.state === "draft" ? "Draft" : "Saved",
      onRemove: () => patch({ state: "" }),
    });
  }
  if (receivedFrom !== "" || receivedTo !== "") {
    chips.push({
      key: "received",
      label:
        receivedFrom !== "" && receivedTo !== ""
          ? `Received ${formatReceivedRange(receivedFrom, receivedTo)}`
          : receivedFrom !== ""
            ? `Received from ${formatReceivedDate(receivedFrom)}`
            : `Received to ${formatReceivedDate(receivedTo)}`,
      onRemove: () => patch({ receivedFrom: "", receivedTo: "" }),
    });
  }
  if (filters.category !== "") {
    chips.push({
      key: "category",
      label: `Category: ${purchaseOrderBusinessCategoryLabel(filters.category)}`,
      onRemove: () => patch({ category: "" }),
    });
  }
  if (filters.sourceMissing !== "any") {
    chips.push({
      key: "source",
      label:
        filters.sourceMissing === "only"
          ? "Source missing only"
          : "Source present only",
      onRemove: () => patch({ sourceMissing: "any" }),
    });
  }
  for (const customerId of filters.customerIds) {
    const customer = state.customers.find((entry) => entry.ID === customerId);
    chips.push({
      key: `customer-${customerId}`,
      label: `Customer: ${customer?.Name ?? `#${customerId}`}`,
      onRemove: () =>
        patch({
          customerIds: filters.customerIds.filter((id) => id !== customerId),
        }),
    });
  }
  const dimensionCount =
    (pinnedState === null && filters.state !== "" ? 1 : 0) +
    (receivedFrom !== "" || receivedTo !== "" ? 1 : 0) +
    (filters.category !== "" ? 1 : 0) +
    (filters.sourceMissing !== "any" ? 1 : 0) +
    (filters.customerIds.length > 0 ? 1 : 0);
  const filtersActive = dimensionCount > 0;
  // Clear filters keeps the search text and the tab's pinned state.
  const clearFilters = () =>
    patch({
      customerIds: [],
      receivedFrom: "",
      receivedTo: "",
      state: pinnedState ?? "",
      sourceMissing: "any",
      category: "",
    });
  const clearSearch = () => patch({ search: "" });
  const searchRef = useRef<HTMLInputElement>(null);
  const shortcutHint = useSearchShortcut(searchRef);
  // Highlight only what the rows on screen were searched for.
  const highlight = state.loading ? "" : searchText;
  const status =
    state.loading || state.error !== null
      ? ""
      : `${state.total} ${state.total === 1 ? PO_NOUN.one : PO_NOUN.other}${
          searchText !== "" ? ` match “${searchText}”` : ""
        }`;
  // One row opening at a time. Set on activation, cleared when the open
  // settles; a rejection re-enables the button and the caller toasts.
  const [openingId, setOpeningId] = useState<number | null>(null);
  const showAdmin = onDelete !== undefined;

  const openRow = (id: number) => {
    if (openingId !== null) return;
    setOpeningId(id);
    const done = () => setOpeningId(null);
    try {
      const result = onOpen(id);
      if (
        result !== null &&
        typeof (result as Promise<unknown>).then === "function"
      ) {
        void (result as Promise<unknown>).then(done, done);
      } else {
        done();
      }
    } catch {
      done();
    }
  };
  const heading =
    mode === "drafts"
      ? "Draft purchase orders"
      : mode === "archive"
        ? "Purchase order archive"
        : "Purchase orders";
  const description =
    mode === "drafts"
      ? "Purchase orders still being entered."
      : mode === "archive"
        ? "Saved purchase orders, read-only in this release."
        : "Open a draft to continue entry, or a saved record to read it.";
  const emptyTitle =
    mode === "drafts"
      ? "No drafts yet"
      : mode === "archive"
        ? "No saved purchase orders yet"
        : "No purchase orders yet";
  const emptyBody =
    mode === "drafts"
      ? "Start a new purchase order and link its quotation when you're ready."
      : mode === "archive"
        ? "Saved records appear here after a draft is finalized."
        : "Start a new purchase order and link its quotation when you're ready.";

  return (
    <section aria-labelledby="po-list-heading" className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1
            id="po-list-heading"
            className="text-title font-semibold text-ink-950"
          >
            {heading}
          </h1>
          <p className="mt-1 max-w-2xl text-body text-ink-500">{description}</p>
        </div>
        <Button
          variant="primary"
          aria-label="New purchase order"
          onClick={onAdd}
        >
          New purchase order
        </Button>
      </header>

      <Card
        data-tutorial={
          mode === "drafts"
            ? "po-drafts-list"
            : mode === "archive"
              ? "po-archive-list"
              : undefined
        }
      >
        <ListToolbar
          search={
            <SearchField
              label="Search purchase orders"
              placeholder="PO, quotation, customer"
              value={filters.search}
              onChange={(value) => patch({ search: value })}
              busy={state.loading && searchText !== ""}
              shortcutHint={shortcutHint}
              inputRef={searchRef}
            />
          }
          filters={
            <FiltersPopover
              id="po-list-filters"
              activeCount={dimensionCount}
              onClear={clearFilters}
              defaultOpen={filtersDefaultOpen}
            >
              {pinnedState === null ? (
                <FilterField label="State" hint="Source missing is independent of Draft/Saved.">
                  <Select
                    ariaLabel="State"
                    value={filters.state}
                    options={STATE_OPTIONS}
                    onChange={(value) =>
                      patch({ state: value as POListStateFilter })
                    }
                  />
                </FilterField>
              ) : null}
              <DateRangeField
                label="Received"
                fromLabel="Received from"
                toLabel="Received to"
                from={filters.receivedFrom}
                to={filters.receivedTo}
                onChange={({ from, to }) =>
                  patch({ receivedFrom: from, receivedTo: to })
                }
              />
              <FacetChecklist
                label="Customers"
                noun="customers"
                options={state.customers.map((customer) => ({
                  value: customer.ID,
                  label: customer.Name,
                }))}
                selected={filters.customerIds}
                optionAriaLabel={(option) => `Customer ${option.label}`}
                emptyText="No customer has a purchase order yet."
                searchPlaceholder="Customer name"
                onToggle={(value) =>
                  patch({
                    customerIds: toggleCustomerFilter(filters, Number(value))
                      .customerIds,
                  })
                }
                onClear={() => patch({ customerIds: [] })}
              />
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:gap-3">
                <FilterField label="Business category">
                  <Select
                    ariaLabel="Business category"
                    value={filters.category}
                    options={CATEGORY_OPTIONS}
                    onChange={(value) =>
                      patch({ category: value as POListFilters["category"] })
                    }
                  />
                </FilterField>
                <FilterField label="Source">
                  <Select
                    ariaLabel="Source"
                    value={filters.sourceMissing}
                    options={SOURCE_OPTIONS}
                    onChange={(value) =>
                      patch({
                        sourceMissing: value as POListSourceMissingFilter,
                      })
                    }
                  />
                </FilterField>
              </div>
            </FiltersPopover>
          }
          chips={<FilterChips chips={chips} onClearAll={clearFilters} />}
          status={status}
        />
        {state.loading && state.rows.length === 0 ? (
          <>
            <div
              className="hidden space-y-3 p-6 lg:block"
              aria-label="Loading purchase orders"
            >
              {[0, 1, 2, 3].map((item) => (
                <div
                  key={item}
                  className="h-12 animate-pulse rounded-lg bg-paper-muted"
                />
              ))}
            </div>
            <div
              className="flex flex-col gap-3 p-4 lg:hidden"
              aria-label="Loading purchase orders"
            >
              {[0, 1, 2, 3].map((item) => (
                <div
                  key={item}
                  className="h-12 animate-pulse rounded-lg bg-paper-muted"
                />
              ))}
            </div>
          </>
        ) : state.error !== null ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <p role="alert" className="max-w-md text-body text-danger-700">
              {state.error}
            </p>
            <Button onClick={onRetry}>Try again</Button>
          </div>
        ) : state.rows.length === 0 &&
          (searchText !== "" || filtersActive) ? (
          <SearchEmptyState
            noun="purchase orders"
            query={searchText}
            onClearSearch={clearSearch}
            filtersActive={filtersActive}
            onClearFilters={clearFilters}
          />
        ) : state.rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <p className="text-lead font-medium text-ink-900">{emptyTitle}</p>
            <p className="max-w-md text-body text-ink-500">{emptyBody}</p>
            <Button
              variant="primary"
              aria-label="New purchase order"
              onClick={onAdd}
            >
              New purchase order
            </Button>
          </div>
        ) : (
          <>
            <div
              className={`hidden lg:block ${state.loading ? "opacity-60" : ""}`}
              aria-busy={state.loading || undefined}
            >
              <table className="w-full table-fixed text-left text-body">
                <caption className="sr-only">Purchase orders</caption>
                <colgroup>
                  <col className="w-[19%] xl:w-[16%]" />
                  <col className="w-[18%] xl:w-[16%]" />
                  <col />
                  <col className="w-[18%] max-xl:hidden" />
                  <col className="w-28" />
                  <col className="w-24" />
                  <col className="w-24" />
                  {showAdmin ? <col className="w-14" /> : null}
                </colgroup>
                <thead>
                  <tr className="h-10 border-b border-rule bg-paper-subtle text-micro uppercase tracking-[0.1em] text-ink-500">
                    <th className="px-5 py-3 font-medium">Customer PO</th>
                    <th className="px-4 py-3 font-medium">Quotation</th>
                    <th className="px-4 py-3 font-medium">Customer</th>
                    <th className="px-4 py-3 font-medium max-xl:hidden">Category</th>
                    <th className="px-4 py-3 text-right font-medium">
                      Received
                    </th>
                    <th className="px-4 py-3 font-medium">State</th>
                    <th className="px-4 py-3">
                      <span className="sr-only">Open</span>
                    </th>
                    {showAdmin ? (
                      <th className="py-3 pl-0 pr-4">
                        <span className="sr-only">More actions</span>
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {state.rows.map((row) => {
                    const openable = canOpenRow(row);
                    const opening = openingId === row.ID;
                    return (
                      <tr
                        key={row.ID}
                        className="h-14 transition-colors duration-150 hover:bg-paper-subtle/60 active:bg-paper-muted/70"
                      >
                        <td className="px-5 py-3 align-middle">
                          <span
                            className={`tnum text-body font-medium ${
                              row.PONumber.trim() === ""
                                ? "text-ink-400"
                                : "text-ink-900"
                            }`}
                          >
                            {row.PONumber.trim() === "" ? (
                              poNumberLabel(row)
                            ) : (
                              <HighlightMatches text={row.PONumber} query={highlight} />
                            )}
                          </span>
                          <p className="mt-0.5 text-micro uppercase text-ink-400">
                            {row.Currency}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-middle">
                          <span className="tnum block truncate text-body text-ink-700">
                            <HighlightMatches text={quotationCellLabel(row)} query={highlight} />
                          </span>
                          <p className="text-caption text-ink-400">
                            {sourceRevisionLabel(row)}
                          </p>
                          {row.SourceMissing ? <SourceMissingBadge /> : null}
                        </td>
                        <td className="px-4 py-3 align-middle text-body text-ink-700">
                          <span
                            className="block max-w-full truncate"
                            title={customerCellLabel(row)}
                          >
                            <HighlightMatches text={customerCellLabel(row)} query={highlight} />
                          </span>
                          <span className="block truncate text-caption text-ink-400 xl:hidden">
                            {purchaseOrderBusinessCategoryLabel(
                              row.BusinessCategory
                            )}
                          </span>
                        </td>
                        <td className="px-4 py-3 align-middle max-xl:hidden">
                          <span
                            title={purchaseOrderBusinessCategoryLabel(
                              row.BusinessCategory
                            )}
                            className={`block truncate text-body ${
                              row.BusinessCategory === undefined ||
                              row.BusinessCategory === ""
                                ? "text-ink-400"
                                : "text-ink-700"
                            }`}
                          >
                            {purchaseOrderBusinessCategoryLabel(
                              row.BusinessCategory
                            )}
                          </span>
                        </td>
                        <td className="tnum whitespace-nowrap px-4 py-3 text-right align-middle text-body text-ink-700">
                          {formatReceivedDate(row.ReceivedDate)}
                        </td>
                        <td className="px-4 py-3 align-middle">
                          <Badge
                            tone={row.State === "draft" ? "accent" : "success"}
                          >
                            {row.State === "draft" ? "Draft" : "Saved"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right align-middle">
                          <Button
                            size="xs"
                            className="h-8 w-16 px-0"
                            aria-label={`Open purchase order ${poNumberLabel(row)}`}
                            busy={opening}
                            disabled={!openable}
                            title={
                              row.State === "draft"
                                ? "Open this draft"
                                : "Open this saved purchase order (read-only)"
                            }
                            onClick={() => openRow(row.ID)}
                          >
                            {opening ? "Opening…" : "Open"}
                          </Button>
                        </td>
                        {showAdmin ? (
                          <td className="py-3 pl-0 pr-4 align-middle">
                            <div className="border-l border-rule pl-4">
                              <RowMenu
                                label={poNumberLabel(row)}
                                onDelete={() => onDelete?.(row)}
                              />
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <ul
              className={`flex flex-col gap-3 p-4 lg:hidden ${state.loading ? "opacity-60" : ""}`}
              aria-busy={state.loading || undefined}
              aria-label="Purchase orders"
            >
              {state.rows.map((row) => {
                const openable = canOpenRow(row);
                const opening = openingId === row.ID;
                return (
                  <li key={row.ID}>
                    <article
                      aria-label={`Purchase order ${poNumberLabel(row)}`}
                      className="rounded-lg border border-rule bg-white p-3 transition-colors duration-150 active:bg-paper-subtle/60"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                          <span
                            className={`tnum text-body font-medium ${
                              row.PONumber.trim() === ""
                                ? "text-ink-400"
                                : "text-ink-900"
                            }`}
                          >
                            {poNumberLabel(row)}
                          </span>
                          <span className="text-micro uppercase text-ink-400">
                            {row.Currency}
                          </span>
                          <Badge
                            tone={row.State === "draft" ? "accent" : "success"}
                          >
                            {row.State === "draft" ? "Draft" : "Saved"}
                          </Badge>
                        </div>
                        {showAdmin ? (
                          <span className="shrink-0">
                            <RowMenu
                              label={poNumberLabel(row)}
                              onDelete={() => onDelete?.(row)}
                            />
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1.5 text-body text-ink-700">
                        {customerCellLabel(row)}
                      </p>
                      <p className="mt-0.5 text-small text-ink-500">
                        {purchaseOrderBusinessCategoryLabel(
                          row.BusinessCategory
                        )}
                      </p>
                      <p className="mt-0.5 text-small text-ink-700">
                        <span className="tnum">{quotationCellLabel(row)}</span>
                        <span className="text-ink-400">
                          {" "}
                          · {sourceRevisionLabel(row)}
                        </span>
                      </p>
                      {row.SourceMissing ? (
                        <p className="mt-1">
                          <SourceMissingBadge />
                        </p>
                      ) : null}
                      <p className="mt-1 text-caption text-ink-500">
                        Received {formatReceivedDate(row.ReceivedDate)}
                      </p>
                      <Button
                        variant="secondary"
                        aria-label={`Open purchase order ${poNumberLabel(row)}`}
                        busy={opening}
                            disabled={!openable}
                        title={
                          row.State === "draft"
                            ? "Open this draft"
                            : "Open this saved purchase order (read-only)"
                        }
                        onClick={() => openRow(row.ID)}
                        className="mt-3 min-h-11 w-full"
                      >
                        {opening ? "Opening…" : "Open"}
                      </Button>
                    </article>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>

      {state.total > 0 || state.rows.length > 0 ? (
        <Pager
          ariaLabel="Purchase order pages"
          noun={PO_NOUN}
          page={state.page}
          pageSize={state.pageSize}
          total={state.total}
          busy={state.loading}
          onPageChange={(page) => dispatch({ type: "pageChanged", page })}
          onPageSizeChange={(size) => {
            dispatch({ type: "pageSizeChanged", pageSize: size });
            onPageSizeChange?.(size);
          }}
        />
      ) : null}
    </section>
  );
}

export function PurchaseOrderListPage({
  onOpen,
  onAdd,
  isAdmin = false,
  mode,
  pageSize,
  onDeleted,
  onPageSizeChange,
}: PurchaseOrderListPageProps) {
  const [state, dispatch] = useReducer(poListReducer, undefined, () =>
    mode === undefined
      ? initialPOListState
      : initialPOListStateFor(mode, pageSize)
  );
  // Every effect run is a new request; the reducer drops an older answer that
  // lands after a newer one started. `reload` is the explicit retry token.
  const requestSeq = useRef(0);
  const lastSearch = useRef(state.filters.search);
  const [reload, setReload] = useState(0);
  // #645: the row's stored state is kept with the target because the deletion
  // callback is a report-freshness signal: a draft is not report evidence.
  const [deletionTarget, setDeletionTarget] = useState<{
    id: number;
    label: string;
    state: string;
  } | null>(null);

  useEffect(() => {
    const seq = ++requestSeq.current;
    const previous = lastSearch.current;
    lastSearch.current = state.filters.search;
    const delay = poListQueryDelay(previous, state.filters.search);
    const { query, error } = buildPOListQuery(
      state.filters,
      state.page,
      state.pageSize
    );
    if (query === null) {
      dispatch({ type: "queryStarted", seq });
      dispatch({
        type: "queryFailed",
        seq,
        error: error ?? "These filters cannot be queried.",
      });
      return;
    }
    dispatch({ type: "queryStarted", seq });
    let cancelled = false;
    const timer = setTimeout(() => {
      void ListPurchaseOrders(query)
        .then((page) => {
          if (cancelled) return;
          dispatch({
            type: "queryLoaded",
            seq,
            page: page as POListPageDTO,
          });
        })
        .catch((cause: unknown) => {
          if (cancelled) return;
          dispatch({
            type: "queryFailed",
            seq,
            error: errorMessage(cause, "The purchase orders could not be loaded. Try again."),
          });
        });
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [state.filters, state.page, state.pageSize, reload]);

  return (
    <>
      <PurchaseOrderListView
        state={state}
        dispatch={dispatch}
        onOpen={onOpen}
        onAdd={onAdd}
        mode={mode}
        onPageSizeChange={onPageSizeChange}
        onRetry={() => setReload((current) => current + 1)}
        onDelete={
          isAdmin
            ? (row) =>
                setDeletionTarget({
                  id: row.ID,
                  label: row.PONumber.trim() === ""
                    ? `purchase order #${row.ID}`
                    : `purchase order ${row.PONumber}`,
                  state: row.State,
                })
            : undefined
        }
      />
      {deletionTarget !== null ? (
        <DeletionDialog
          targetType="purchase_order"
          targetId={deletionTarget.id}
          targetLabel={deletionTarget.label}
          onClose={() => setDeletionTarget(null)}
          onDeleted={(preview) => {
            // Only a saved record is report evidence: deleting a draft never
            // changes the reports. The list row's state is captured when
            // Delete is clicked; the server's confirmed preview is the
            // authority, because another user may have finalized the draft
            // before this confirmation (issue #645 NB2).
            const invalidatesReports =
              deletionTarget.state !== "draft" || preview.State !== "draft";
            setDeletionTarget(null);
            setReload((current) => current + 1);
            if (invalidatesReports) onDeleted?.();
          }}
        />
      ) : null}
    </>
  );
}
