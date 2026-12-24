import { useEffect, useRef, useState } from "react";
import { ListQuotationsPage } from "@backend/backend/Quotation";
import { GetCurrencyCatalogue } from "@backend/backend/AdminAPI";
import type { ArchivedQuotationSummary } from "../archive";
import { resolveCurrencyEntry } from "../archive";
import type { CurrencyInfo } from "../format";
import { decorateMoney } from "../format";
import {
  browserListStorage,
  readListPageSize,
  writeListPageSize,
} from "../listPageSize";
import { loadBindings, matchShortcut } from "../shortcuts";
import { useToast } from "../toast";
import { Badge, Button, Card } from "./ui";
import { usePagedList, type PagedListState } from "../usePagedList";
import { DeletionDialog } from "./DeletionDialog";
import { Pager } from "./Pager";
import { HighlightMatches } from "./search/match";
import { ListToolbar } from "./search/ListToolbar";
import { SearchEmptyState } from "./search/SearchEmptyState";
import { SearchField } from "./search/SearchField";
import { useSearchShortcut } from "./search/useSearchShortcut";

// The IDR entry, transcribed field-for-field from
// backend/currency/currency.go. This is the prop default only -- the live
// entry always arrives from the caller -- not a catalogue mirror.
const IDR_ENTRY: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

interface ArchivePageProps {
  onNewQuotation: () => void;
  onOpenQuotation: (id: number, revision: number) => void;
  /** The live profile entry: fallback while the catalogue loads and for
   * rows whose code it cannot resolve. Each row renders in its own
   * REVISION currency (row.Currency), never this one, once resolved. */
  currency?: CurrencyInfo;
  /** Whether the signed-in user may permanently delete a quotation. */
  isAdmin?: boolean;
  /**
   * Issue #645: a confirmed quotation deletion changed report evidence. A
   * record deletion leaves a linked purchase order as Source missing; a chain
   * deletion removes it entirely -- both change cost and margin.
   */
  onDeleted?: () => void;
  /** The signed-in account, so rows per page is remembered per user. */
  userId?: number | null;
}

const QUOTATION_NOUN = { one: "quotation", other: "quotations" };

export function ArchivePage({
  onNewQuotation,
  onOpenQuotation,
  currency = IDR_ENTRY,
  isAdmin = false,
  onDeleted,
  userId = null,
}: ArchivePageProps) {
  const { pushToast } = useToast();
  const list = usePagedList<ArchivedQuotationSummary>({
    initialPageSize: readListPageSize(
      browserListStorage(),
      userId,
      "quotation-archive"
    ),
    onPageSizeChange: (size) =>
      writeListPageSize(browserListStorage(), userId, "quotation-archive", size),
    onError: () =>
      pushToast(
        "error",
        "We couldn't load the quotation archive. Check the database connection and try again."
      ),
    fetchPage: async (query) => {
      const result = await ListQuotationsPage(query);
      return {
        rows: (result.Quotations ?? []) as ArchivedQuotationSummary[],
        page: result.Page,
        pageSize: result.PageSize,
        total: result.Total,
        totalPages: result.TotalPages,
      };
    },
  });
  // The catalogue, fetched like App.tsx fetches it: row codes resolve to
  // entries here, so each row renders in its revision currency. Null until
  // loaded (or when the binding fails) -- rows then fall back to the live
  // entry rather than rendering nothing.
  const [catalogue, setCatalogue] = useState<CurrencyInfo[] | null>(null);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const entries = (await GetCurrencyCatalogue()) as CurrencyInfo[];
        if (active) setCatalogue(entries);
      } catch {
        if (active) setCatalogue(null);
      }
    })();
    return () => {
      active = false;
    };
  }, []);
  return (
    <ArchiveView
      {...{ onNewQuotation, onOpenQuotation, currency, isAdmin, onDeleted }}
      list={list}
      catalogue={catalogue}
    />
  );
}

interface ArchiveViewProps extends Omit<ArchivePageProps, "userId"> {
  list: PagedListState<ArchivedQuotationSummary>;
  catalogue: CurrencyInfo[] | null;
}

/** The rendered archive, a pure function of its list state. */
export function ArchiveView({
  onNewQuotation,
  onOpenQuotation,
  currency = IDR_ENTRY,
  isAdmin = false,
  onDeleted,
  list,
  catalogue,
}: ArchiveViewProps) {
  const { pushToast } = useToast();
  const { rows, loading, loaded, error } = list;
  const searching = list.committed !== "";
  // #480: the delete action opens the shared permanent-deletion dialog, which
  // asks for the scope, the typed number and (for a chain) the ten-letter
  // challenge. The old two-click inline delete is gone: it could remove a
  // quotation without a reason, a typed confirmation or a surviving-PO plan.
  const [deletionTarget, setDeletionTarget] = useState<{ id: number; label: string } | null>(null);
  const deleteButton = (row: ArchivedQuotationSummary) =>
    isAdmin ? (
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Delete quotation ${row.QuoteNumber}`}
        onClick={(event) => {
          event.stopPropagation();
          setDeletionTarget({
            id: row.ID,
            label: `quotation ${row.QuoteNumber}`,
          });
        }}
        className="hover:!bg-danger-50 hover:!text-danger-600"
      >
        Delete
      </Button>
    ) : null;
  const rowMoney = (row: ArchivedQuotationSummary) =>
    decorateMoney(
      resolveCurrencyEntry(catalogue, row.Currency, currency),
      row.DisplayGrand
    );
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const shortcutHint = useSearchShortcut(searchRef);
  const typed = list.searchText.trim();
  // A server search is in flight: typed text not yet answered, or answered
  // text whose page is still loading.
  const searchBusy = loading && (searching || typed !== "");
  const status = loaded
    ? searching
      ? `${list.total} ${list.total === 1 ? "quotation matches" : "quotations match"} “${list.committed}”`
      : `${list.total} ${list.total === 1 ? "quotation" : "quotations"}`
    : "";
  const [activeIndex, setActiveIndex] = useState(-1);
  // The highlight belongs to one page of rows; a new page starts unhighlighted.
  useEffect(() => setActiveIndex(-1), [list.page, list.pageSize, list.committed]);

  // List navigation: arrows move a highlight, Enter opens. Focused buttons
  // keep native behavior (Enter clicks), so the handler yields whenever
  // the event starts inside a control.
  const focusRowButton = (index: number) => {
    const button = listRef.current?.querySelector(
      `[data-archive-row="${index}"] button`
    );
    if (button instanceof HTMLElement) button.focus();
  };
  const listKeyDown = (event: React.KeyboardEvent) => {
    if (rows.length === 0) return;
    const inControl = !!(event.target as HTMLElement).closest?.(
      "button,input,select,a"
    );
    const action = matchShortcut(event.nativeEvent, loadBindings(), "archive");
    if (!action) return;
    if (action === "archiveUp" || action === "archiveDown") {
      event.preventDefault();
      const next =
        action === "archiveUp"
          ? Math.max(0, (activeIndex < 0 ? rows.length : activeIndex) - 1)
          : Math.min(rows.length - 1, activeIndex + 1);
      setActiveIndex(next);
      focusRowButton(next);
      return;
    }
    // Enter on a focused control keeps its native click; elsewhere it
    // opens the highlighted row.
    if (action === "archiveOpen" && !inControl && activeIndex >= 0 && activeIndex < rows.length) {
      const row = rows[activeIndex];
      onOpenQuotation(row.ID, row.RevisionNumber);
    }
  };

  return (
    <section
      aria-labelledby="archive-heading"
      className="flex flex-col gap-5"
      data-tutorial="quotation-archive"
    >
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1
            id="archive-heading"
            className="text-title font-semibold text-ink-950"
          >
            Archive
          </h1>
          <p className="mt-1 max-w-2xl text-body text-ink-500">
            Every quotation at its latest revision, newest first.
          </p>
        </div>
        <Button variant="primary" onClick={onNewQuotation}>
          New quotation
        </Button>
      </header>

      <Card className="overflow-hidden" data-tutorial="quotation-archive-list">
        <ListToolbar
          search={
            <SearchField
              label="Search quotations"
              placeholder="Number, customer, subject"
              value={list.searchText}
              onChange={list.setSearchText}
              onSubmit={list.commitNow}
              onClear={list.clearSearch}
              busy={searchBusy}
              shortcutHint={shortcutHint}
              inputRef={searchRef}
            />
          }
          actions={
            <Button onClick={() => list.reload()} disabled={loading} className="h-10 min-h-10 py-0">
              Refresh
            </Button>
          }
          status={status}
        />
        {!loaded && loading ? (
          <div className="space-y-3 p-6" aria-label="Loading quotations">
            {[0, 1, 2, 3].map((item) => (
              <div
                key={item}
                className="h-12 animate-pulse rounded-lg bg-paper-muted"
              />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <p className="max-w-md text-body text-danger-700">
              We couldn&apos;t load the quotation archive. Check the database
              connection and try again.
            </p>
            <Button onClick={() => list.reload()}>Try again</Button>
          </div>
        ) : rows.length === 0 && searching ? (
          <SearchEmptyState
            noun="quotations"
            query={list.committed}
            onClearSearch={list.clearSearch}
          />
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-lg border border-rule bg-paper-subtle text-ink-400">
              <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
                <path d="M2 3.333h12v9.334H2zM2 6.667h12M5.333 9.333h2" />
              </svg>
            </span>
            <p className="text-lead font-medium text-ink-900">
              No quotations saved yet
            </p>
            <p className="max-w-md text-body text-ink-500">
              Prepare and export a quotation to start its revision history.
            </p>
            <Button variant="primary" onClick={onNewQuotation} className="mt-1">
              Create quotation
            </Button>
          </div>
        ) : (
          <div
            ref={listRef}
            onKeyDown={listKeyDown}
            aria-busy={loading || undefined}
            className={`hidden overflow-x-auto scroll-thin transition-opacity duration-150 lg:block ${
              loading ? "opacity-60" : ""
            }`}
          >
            <table className="w-full min-w-[860px] text-left text-body">
              <thead>
                <tr className="border-b border-rule bg-paper-subtle text-micro uppercase tracking-[0.1em] text-ink-500">
                  <th className="px-5 py-3 font-medium">Quotation</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Subject</th>
                  <th className="px-4 py-3 text-center font-medium">
                    Latest rev
                  </th>
                  <th className="px-4 py-3 text-right font-medium">
                    Grand total
                  </th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {rows.map((row, index) => (
                  <tr
                    key={row.ID}
                    data-archive-row={index}
                    data-row-open=""
                    onClick={() => onOpenQuotation(row.ID, row.RevisionNumber)}
                    className={`group transition-colors duration-150 hover:bg-paper-subtle/60 ${
                      activeIndex === index ? "bg-paper-subtle" : ""
                    }`}
                  >
                    <td className="px-5 py-3 align-middle">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpenQuotation(row.ID, row.RevisionNumber);
                        }}
                        className="rounded text-body font-medium text-ink-900 underline-offset-4 transition-colors duration-150 hover:text-accent-700 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
                      >
                        <span className="tnum">
                          <HighlightMatches text={row.QuoteNumber} query={list.committed} />
                        </span>
                      </button>
                      <p className="tnum mt-0.5 text-caption text-ink-400">
                        {row.CreatedAt.slice(0, 10)}
                      </p>
                    </td>
                    <td className="px-4 py-3 align-middle text-body text-ink-700">
                      <HighlightMatches text={row.CustomerName} query={list.committed} />
                    </td>
                    <td className="max-w-[320px] px-4 py-3 align-middle text-body text-ink-600">
                      <span className="[display:-webkit-box] overflow-hidden [-webkit-box-orient:vertical] [-webkit-line-clamp:2]">
                        <HighlightMatches text={row.Subject} query={list.committed} />
                      </span>
                    </td>
                    <td className="px-4 py-3 align-middle text-center">
                      <Badge tone="neutral">
                        <span className="tnum">
                          {String(row.RevisionNumber).padStart(2, "0")}
                        </span>
                      </Badge>
                      {row.Closed ? <Badge tone="danger">Closed</Badge> : null}
                    </td>
                    <td className="px-4 py-3 text-right align-middle text-body font-medium tnum text-ink-950">
                      {rowMoney(row)}
                    </td>
                    <td className="px-5 py-3 text-right align-middle">
                      {deleteButton(row)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 0 && !error ? (
          <ul
            aria-label="Quotations"
            aria-busy={loading || undefined}
            className={`flex flex-col gap-3 p-4 transition-opacity duration-150 lg:hidden ${
              loading ? "opacity-60" : ""
            }`}
          >
            {rows.map((row) => (
              <li key={row.ID}>
                <article
                  aria-label={`Quotation ${row.QuoteNumber}`}
                  data-row-open=""
                  onClick={() => onOpenQuotation(row.ID, row.RevisionNumber)}
                  className="rounded-lg border border-rule bg-white p-3 transition-colors duration-150 active:bg-paper-subtle/60"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="tnum text-body font-medium text-ink-900">
                        <HighlightMatches text={row.QuoteNumber} query={list.committed} />
                      </span>
                      <Badge tone="neutral">
                        <span className="tnum">
                          {String(row.RevisionNumber).padStart(2, "0")}
                        </span>
                      </Badge>
                      {row.Closed ? <Badge tone="danger">Closed</Badge> : null}
                    </div>
                    <span className="tnum whitespace-nowrap text-body font-medium text-ink-950">
                      {rowMoney(row)}
                    </span>
                  </div>
                  <p className="mt-1.5 text-body text-ink-700">
                    <HighlightMatches text={row.CustomerName} query={list.committed} />
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-small text-ink-500">
                    <HighlightMatches text={row.Subject} query={list.committed} />
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <span className="tnum shrink-0 whitespace-nowrap text-caption text-ink-400">
                      {row.CreatedAt.slice(0, 10)}
                    </span>
                    <span className="flex items-center gap-2">
                      {deleteButton(row)}
                      <Button
                        size="sm"
                        aria-label={`Open quotation ${row.QuoteNumber}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          onOpenQuotation(row.ID, row.RevisionNumber);
                        }}
                        className="max-lg:min-h-11"
                      >
                        Open
                      </Button>
                    </span>
                  </div>
                </article>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>

      {list.total > 0 || rows.length > 0 ? (
        <Pager
          ariaLabel="Archive pages"
          noun={QUOTATION_NOUN}
          page={list.page}
          pageSize={list.pageSize}
          total={list.total}
          busy={loading}
          onPageChange={list.setPage}
          onPageSizeChange={list.setPageSize}
        />
      ) : null}

      {rows.length > 0 ? (
        <p className="text-caption text-ink-500">
          Deleting a record is permanent. A single quotation deletion removes
          every revision it contains and leaves a connected purchase order as
          Source missing; whole-chain deletion removes both.
        </p>
      ) : null}

      {deletionTarget !== null ? (
        <DeletionDialog
          targetType="quotation"
          targetId={deletionTarget.id}
          targetLabel={deletionTarget.label}
          onClose={() => setDeletionTarget(null)}
          onDeleted={() => {
            const deletedId = deletionTarget.id;
            setDeletionTarget(null);
            list.removed((row) => row.ID === deletedId);
            pushToast("success", "Quotation deleted.");
            // The dialog calls this only after the server confirmed the
            // deletion; a cancel or a failure never reaches here.
            onDeleted?.();
          }}
        />
      ) : null}
    </section>
  );
}
