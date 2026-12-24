import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ArchivedQuotationSummary } from "../archive";
import { ToastProvider } from "../toast";
import type { PagedListState } from "../usePagedList";
import { ArchiveView } from "./ArchivePage";

// rc5 (#733): the quotation Archive is the reference migration of the shared
// search pattern. Fetching, debounce and paging are ListPaging.dom.test.tsx's;
// this file pins the composition: one toolbar, the shared field, Refresh as a
// secondary list action, highlights and the shared no-match state.

const ROW: ArchivedQuotationSummary = {
  ID: 1,
  QuoteNumber: "1502260042",
  RevisionNumber: 1,
  CustomerName: "PT. Infineon Technologies Batam",
  Subject: "Cooling tower repair",
  Currency: "IDR",
  CreatedAt: "2026-10-20T09:00:00Z",
  GrandTotal: 0,
  DisplayGrand: "12.450.000",
  Closed: false,
} as ArchivedQuotationSummary;

function state(over: Partial<PagedListState<ArchivedQuotationSummary>> = {}): PagedListState<ArchivedQuotationSummary> {
  return {
    rows: [ROW],
    page: 1,
    pageSize: 10,
    total: 1,
    totalPages: 1,
    searchText: "",
    setSearchText: () => undefined,
    committed: "",
    commitNow: () => undefined,
    clearSearch: () => undefined,
    setPage: () => undefined,
    setPageSize: () => undefined,
    reload: () => undefined,
    removed: () => undefined,
    loading: false,
    loaded: true,
    error: "",
    ...over,
  };
}

function render(list: PagedListState<ArchivedQuotationSummary>): string {
  return renderToStaticMarkup(
    <ToastProvider>
      <ArchiveView onNewQuotation={() => undefined} onOpenQuotation={() => undefined} list={list} catalogue={null} />
    </ToastProvider>
  );
}

describe("Quotation Archive search (#733)", () => {
  it("renders one toolbar: the shared field, then Refresh as a list action", () => {
    const html = render(state());
    const toolbar = html.slice(html.indexOf("data-list-toolbar"));
    expect(toolbar).toContain('aria-label="Search quotations"');
    expect(toolbar).toContain('placeholder="Number, customer, subject"');
    expect(toolbar.indexOf("Search quotations")).toBeLessThan(toolbar.indexOf(">Refresh<"));
    // Refresh left the page header; New quotation is the header's one action.
    const header = html.slice(0, html.indexOf("data-list-toolbar"));
    expect(header).not.toContain(">Refresh<");
    expect(header).toContain(">New quotation<");
    expect(html).toContain(">/</kbd>");
  });

  it("highlights the committed search in the rows", () => {
    const html = render(state({ searchText: "tower 1502", committed: "tower 1502" }));
    expect(html).toContain('<mark data-search-match="" class="rounded-sm bg-accent-100 text-inherit">tower</mark>');
    expect(html).toContain('<mark data-search-match="" class="rounded-sm bg-accent-100 text-inherit">1502</mark>');
  });

  it("shows the spinner only while a search is in flight", () => {
    expect(render(state({ searchText: "tow", loading: true }))).toContain("data-search-spinner");
    expect(render(state({ loading: true }))).not.toContain("data-search-spinner");
  });

  it("uses the shared no-match state", () => {
    const html = render(state({ rows: [], total: 0, searchText: "zzz", committed: "zzz" }));
    expect(html).toContain("data-search-empty");
    expect(html).toContain("No quotations match “zzz”.");
    expect(html).toContain(">Clear search<");
  });
});
