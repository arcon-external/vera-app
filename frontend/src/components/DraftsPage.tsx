import { useEffect, useRef, useState } from "react";
import { DeleteDraft, ListDraftsPage } from "@backend/backend/Quotation";
import type { DraftSummaryDTO } from "../drafts";
import { relativeSavedAt } from "../drafts";
import {
  browserListStorage,
  readListPageSize,
  writeListPageSize,
} from "../listPageSize";
import { useToast } from "../toast";
import { usePagedList, type PagedListState } from "../usePagedList";
import { Pager } from "./Pager";
import { HighlightMatches } from "./search/match";
import { ListToolbar } from "./search/ListToolbar";
import { SearchEmptyState } from "./search/SearchEmptyState";
import { SearchField } from "./search/SearchField";
import { useSearchShortcut } from "./search/useSearchShortcut";
import { Button, Card } from "./ui";

interface DraftsPageProps {
  onOpenDraft: (id: number) => void;
  onNewQuotation: () => void;
  /** The signed-in account, so rows per page is remembered per user. */
  userId?: number | null;
}

const DRAFT_NOUN = { one: "draft", other: "drafts" };

export function DraftsPage({
  onOpenDraft,
  onNewQuotation,
  userId = null,
}: DraftsPageProps) {
  const { pushToast } = useToast();
  const list = usePagedList<DraftSummaryDTO>({
    initialPageSize: readListPageSize(
      browserListStorage(),
      userId,
      "quotation-drafts"
    ),
    onPageSizeChange: (size) =>
      writeListPageSize(browserListStorage(), userId, "quotation-drafts", size),
    onError: () =>
      pushToast(
        "error",
        "We couldn't load your drafts. Check the connection and try again."
      ),
    fetchPage: async (query) => {
      const result = await ListDraftsPage(query);
      return {
        rows: (result.Drafts ?? []) as DraftSummaryDTO[],
        page: result.Page,
        pageSize: result.PageSize,
        total: result.Total,
        totalPages: result.TotalPages,
      };
    },
  });
  return (
    <DraftsView
      list={list}
      onOpenDraft={onOpenDraft}
      onNewQuotation={onNewQuotation}
    />
  );
}

interface DraftsViewProps extends Omit<DraftsPageProps, "userId"> {
  list: PagedListState<DraftSummaryDTO>;
}

/** The rendered drafts list, a pure function of its list state. */
export function DraftsView({ list, onOpenDraft, onNewQuotation }: DraftsViewProps) {
  const [confirmingId, setConfirmingId] = useState<number | null>(null);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { pushToast } = useToast();
  const { rows, loading, loaded, error } = list;
  const searching = list.committed !== "";
  const searchRef = useRef<HTMLInputElement>(null);
  const shortcutHint = useSearchShortcut(searchRef);
  const typed = list.searchText.trim();
  const searchBusy = loading && (searching || typed !== "");
  const status = loaded
    ? searching
      ? `${list.total} ${list.total === 1 ? "draft matches" : "drafts match"} “${list.committed}”`
      : `${list.total} ${list.total === 1 ? "draft" : "drafts"}`
    : "";

  useEffect(
    () => () => {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
    },
    []
  );

  const requestDelete = (id: number) => {
    setConfirmingId(id);
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
    confirmTimer.current = setTimeout(() => setConfirmingId(null), 6000);
  };

  const handleDelete = async (id: number) => {
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
    try {
      await DeleteDraft(id);
      setConfirmingId(null);
      list.removed((row) => row.ID === id);
      pushToast("success", "Draft deleted.");
    } catch {
      pushToast("error", "We couldn't delete this draft. Try again.");
    }
  };

  // A draft is disposable and this is the only copy, so opening is worth a
  // beat of feedback -- the payload can be a sizeable item list.
  const handleOpen = async (id: number) => {
    setOpeningId(id);
    onOpenDraft(id);
    setOpeningId(null);
  };

  const rowActions = (row: DraftSummaryDTO) =>
    confirmingId === row.ID ? (
      <span className="inline-flex items-center gap-1.5">
        <Button
          variant="danger"
          size="sm"
          onClick={(event) => {
            event.stopPropagation();
            void handleDelete(row.ID);
          }}
        >
          Confirm
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={(event) => {
            event.stopPropagation();
            setConfirmingId(null);
          }}
        >
          Cancel
        </Button>
      </span>
    ) : openingId === row.ID ? (
      <span className="text-caption text-ink-400">Opening…</span>
    ) : (
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Delete draft ${row.DisplayName}`}
        onClick={(event) => {
          event.stopPropagation();
          requestDelete(row.ID);
        }}
        className="hover:!bg-danger-50 hover:!text-danger-600"
      >
        Delete
      </Button>
    );

  return (
    <section
      aria-labelledby="drafts-heading"
      className="flex flex-col gap-5"
      data-tutorial="quotation-drafts"
    >
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 id="drafts-heading" className="text-title font-semibold text-ink-950">
            Drafts
          </h1>
          <p className="mt-1 max-w-2xl text-body text-ink-500">
            Quotations you saved but never exported. Only you can see these.
          </p>
        </div>
        <Button variant="primary" onClick={onNewQuotation}>
          New quotation
        </Button>
      </header>

      <Card className="overflow-hidden" data-tutorial="quotation-drafts-list">
        <ListToolbar
          search={
            <SearchField
              label="Search drafts"
              placeholder="Name, customer, subject"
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
          <div className="space-y-3 p-6" aria-label="Loading drafts">
            {[0, 1, 2].map((row) => (
              <div key={row} className="h-12 animate-pulse rounded-lg bg-paper-muted" />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <p className="max-w-md text-body text-danger-700">
              We couldn&apos;t load your drafts. Check the connection and try
              again.
            </p>
            <Button onClick={() => list.reload()}>Try again</Button>
          </div>
        ) : rows.length === 0 && searching ? (
          <SearchEmptyState noun="drafts" query={list.committed} onClearSearch={list.clearSearch} />
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <span className="flex h-11 w-11 items-center justify-center rounded-lg border border-rule bg-paper-subtle text-ink-400">
              <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
                <path d="M2 3.333h12v9.334H2zM2 6.667h12M5.333 9.333h2" />
              </svg>
            </span>
            <p className="text-lead font-medium text-ink-900">No saved drafts</p>
            <p className="max-w-md text-body text-ink-500">
              Half-finished work is lost when the editor closes. Save a draft in
              the editor to pick up where you left off next time.
            </p>
            <Button variant="primary" onClick={onNewQuotation} className="mt-1">
              Start a quotation
            </Button>
          </div>
        ) : (
          <div
            aria-busy={loading || undefined}
            className={`hidden overflow-x-auto scroll-thin transition-opacity duration-150 lg:block ${
              loading ? "opacity-60" : ""
            }`}
          >
            <table className="w-full min-w-[720px] text-left text-body">
              <thead>
                <tr className="border-b border-rule bg-paper-subtle text-micro uppercase tracking-[0.1em] text-ink-500">
                  <th className="px-5 py-3 font-medium">Draft</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 text-right font-medium">Lines</th>
                  <th className="px-4 py-3 font-medium">Saved</th>
                  <th className="px-5 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {rows.map((row) => (
                  <tr
                    key={row.ID}
                    data-row-open=""
                    onClick={() => void handleOpen(row.ID)}
                    className="group transition-colors duration-150 hover:bg-paper-subtle/60"
                  >
                    <td className="max-w-[380px] px-5 py-3 align-middle">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleOpen(row.ID);
                        }}
                        className="block w-full rounded text-left text-body font-medium text-ink-900 underline-offset-4 transition-colors duration-150 hover:text-accent-700 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent-500/40"
                      >
                        <span className="[display:-webkit-box] overflow-hidden [-webkit-box-orient:vertical] [-webkit-line-clamp:1]">
                          <HighlightMatches text={row.DisplayName} query={list.committed} />
                        </span>
                      </button>
                      {row.Subject && row.Label ? (
                        <p className="mt-0.5 max-w-[360px] text-caption text-ink-400">
                          <span className="[display:-webkit-box] overflow-hidden [-webkit-box-orient:vertical] [-webkit-line-clamp:1]">
                            <HighlightMatches text={row.Subject} query={list.committed} />
                          </span>
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 align-middle text-body text-ink-700">
                      {row.CustomerName ? (
                        <HighlightMatches text={row.CustomerName} query={list.committed} />
                      ) : (
                        <span className="text-ink-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right align-middle text-body tnum text-ink-600">
                      {row.ItemCount}
                    </td>
                    <td className="px-4 py-3 align-middle text-body text-ink-500">
                      {relativeSavedAt(row.UpdatedAt)}
                    </td>
                    <td className="px-5 py-3 text-right align-middle">
                      {rowActions(row)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 0 && !error ? (
          <ul
            aria-label="Drafts"
            aria-busy={loading || undefined}
            className={`flex flex-col gap-3 p-4 transition-opacity duration-150 lg:hidden ${
              loading ? "opacity-60" : ""
            }`}
          >
            {rows.map((row) => (
              <li key={row.ID}>
                <article
                  aria-label={`Draft ${row.DisplayName}`}
                  data-row-open=""
                  onClick={() => void handleOpen(row.ID)}
                  className="rounded-lg border border-rule bg-white p-3 transition-colors duration-150 active:bg-paper-subtle/60"
                >
                  <p className="line-clamp-2 text-body font-medium text-ink-900">
                    <HighlightMatches text={row.DisplayName} query={list.committed} />
                  </p>
                  {row.Subject && row.Label ? (
                    <p className="mt-0.5 line-clamp-1 text-small text-ink-500">
                      <HighlightMatches text={row.Subject} query={list.committed} />
                    </p>
                  ) : null}
                  <p className="mt-1.5 text-body text-ink-700">
                    {row.CustomerName ? (
                      <HighlightMatches text={row.CustomerName} query={list.committed} />
                    ) : (
                      <span className="text-ink-400">-</span>
                    )}
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <span className="text-caption text-ink-500">
                      <span className="tnum">{row.ItemCount}</span>{" "}
                      {row.ItemCount === 1 ? "line" : "lines"} ·{" "}
                      {relativeSavedAt(row.UpdatedAt)}
                    </span>
                    <span className="flex items-center gap-2">
                      {rowActions(row)}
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
          ariaLabel="Draft pages"
          noun={DRAFT_NOUN}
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
          A draft is not a quotation: it has no quote number, it is not signed,
          and it cannot be verified online. Deleting one cannot be undone.
        </p>
      ) : null}
    </section>
  );
}