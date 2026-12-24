import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DraftSummaryDTO } from "../drafts";
import { ToastProvider } from "../toast";
import type { PagedListState } from "../usePagedList";
import { DraftsView } from "./DraftsPage";

// rc5 (#733): Quotation Drafts adopts the shared search pattern.

const ROW = {
  ID: 1,
  DisplayName: "Cooling tower repair",
  Label: "",
  Subject: "Cooling tower repair",
  CustomerName: "PT. Infineon Technologies Batam",
  ItemCount: 3,
  UpdatedAt: "2026-10-20T09:00:00Z",
} as unknown as DraftSummaryDTO;

function state(over: Partial<PagedListState<DraftSummaryDTO>> = {}): PagedListState<DraftSummaryDTO> {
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

function render(list: PagedListState<DraftSummaryDTO>): string {
  return renderToStaticMarkup(
    <ToastProvider>
      <DraftsView onNewQuotation={() => undefined} onOpenDraft={() => undefined} list={list} />
    </ToastProvider>
  );
}

describe("Quotation Drafts search (#733)", () => {
  it("renders one toolbar with the shared field and Refresh as a list action", () => {
    const html = render(state());
    const toolbar = html.slice(html.indexOf("data-list-toolbar"));
    expect(toolbar).toContain('aria-label="Search drafts"');
    expect(toolbar).toContain('placeholder="Name, customer, subject"');
    expect(toolbar.indexOf("Search drafts")).toBeLessThan(toolbar.indexOf(">Refresh<"));
    const header = html.slice(0, html.indexOf("data-list-toolbar"));
    expect(header).not.toContain(">Refresh<");
    expect(header).toContain(">New quotation<");
    expect(html).toContain(">/</kbd>");
  });

  it("renders the toolbar before the first load finishes", () => {
    expect(render(state({ rows: [], loaded: false, loading: true }))).toContain("data-list-toolbar");
  });

  it("highlights the committed search in the rows", () => {
    const html = render(state({ searchText: "tower infineon", committed: "tower infineon" }));
    expect(html).toContain('<mark data-search-match="" class="rounded-sm bg-accent-100 text-inherit">tower</mark>');
    expect(html).toContain('<mark data-search-match="" class="rounded-sm bg-accent-100 text-inherit">Infineon</mark>');
  });

  it("uses the shared no-match state", () => {
    const html = render(state({ rows: [], total: 0, searchText: "zzz", committed: "zzz" }));
    expect(html).toContain("data-search-empty");
    expect(html).toContain("No drafts match “zzz”.");
  });
});
