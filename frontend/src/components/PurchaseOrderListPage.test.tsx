import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  activeFilterCount,
  formatReceivedDate,
  initialPOListFilters,
  initialPOListState,
  initialPOListStateFor,
  poListReducer,
  resetPOListFilters,
  type POListPageDTO,
  type POListRowDTO,
  type POListState,
} from "../poList";
import {
  formatReceivedRange,
  PurchaseOrderListView,
  type PurchaseOrderListViewProps,
} from "./PurchaseOrderListPage";

// Issue #469: the archive's visible states. The suite runs on node with no DOM
// (see vitest.config.ts), so the view is rendered to a string and asserted on
// as markup -- the house pattern. It proves which state the page can show and
// which controls are disabled; it does not prove clicks, focus order or that
// the assembled page reads well at 360/1280 (the ui-snapshot harness is that
// evidence), and it never renders the container's fetch effect.

function row(overrides: Partial<POListRowDTO> = {}): POListRowDTO {
  return {
    UUID: "uuid-1",
    State: "draft",
    PONumber: "PO-INF-2026-091",
    QuoteNumber: "1502260012",
    CustomerName: "PT. Infineon Technologies Batam",
    ReceivedDate: "2026-10-02",
    Currency: "USD",
    ID: 7,
    CustomerID: 2,
    SourceRevision: 2,
    SourceMissing: false,
    ...overrides,
  };
}

function state(overrides: Partial<POListState> = {}): POListState {
  return { ...initialPOListState, ...overrides };
}

function render(overrides: Partial<PurchaseOrderListViewProps> = {}): string {
  const props: PurchaseOrderListViewProps = {
    state: state(),
    dispatch: () => undefined,
    onOpen: () => undefined,
    onAdd: () => undefined,
    onRetry: () => undefined,
    ...overrides,
  };
  // React SSR separates adjacent text nodes with comment markers. The
  // assertions read the rendered text, so drop only those markers.
  return renderToString(<PurchaseOrderListView {...props} />).replace(
    /<!-- -->/g,
    ""
  );
}

/** The opening tag of the first button carrying the accessible label. */
function buttonTagFor(html: string, label: string): string {
  const button = html
    .split("<button")
    .slice(1)
    .find((chunk) =>
      chunk.slice(0, chunk.indexOf(">")).includes(`aria-label="${label}"`)
    );
  if (!button) throw new Error(`no <button aria-label="${label}"> in: ${html}`);
  return button.slice(0, button.indexOf(">") + 1);
}

/** The opening tag of the first button whose text is exactly `text`. */
function buttonTagByText(html: string, text: string): string {
  const match = new RegExp(`<button[^>]*>${text}</button>`).exec(html);
  if (match === null) throw new Error(`no <button>${text}</button> in: ${html}`);
  return match[0].slice(0, match[0].indexOf(">") + 1);
}

describe("PurchaseOrderListView states (issue #469)", () => {
  it("renders the initial loading state as a skeleton", () => {
    const html = render({ state: state({ loading: true }) });
    expect(html).toContain('aria-label="Loading purchase orders"');
    expect(html).not.toContain("<table");
  });

  it("keeps the current page visible while a refresh is in flight", () => {
    // Typing or paging must not blank the list for 250ms plus a round trip;
    // the pager is disabled and the old rows stay readable until the answer
    // replaces them (the stale-response rule is what makes that safe).
    const html = render({
      state: state({ loading: true, rows: [row()], total: 1, totalPages: 1 }),
    });
    expect(html).not.toContain('aria-label="Loading purchase orders"');
    expect(html).toContain("PO-INF-2026-091");
    expect(buttonTagFor(html, "Next page")).toContain(" disabled=");
  });

  it("renders an error state with a retry action", () => {
    const html = render({
      state: state({
        loading: false,
        error: "We couldn't load the purchase orders.",
      }),
    });
    expect(html).toContain('role="alert"');
    expect(html).toContain("We couldn&#x27;t load the purchase orders.");
    expect(html).toContain("Try again");
    expect(html).not.toContain("<table");
  });

  it("shows the unfiltered empty state with the blank-first entry point", () => {
    const html = render();
    expect(html).toContain("No purchase orders yet");
    expect(html).toContain(
      "Start a new purchase order and link its quotation when you&#x27;re ready."
    );
    const add = buttonTagFor(html, "New purchase order");
    expect(add).not.toContain(" disabled=");
    expect(html).not.toContain("<table");
  });

  it("shows the drafts empty state copy and New purchase order button", () => {
    const html = render({ mode: "drafts" });
    expect(html).toContain("No drafts yet");
    expect(html).toContain(
      "Start a new purchase order and link its quotation when you&#x27;re ready."
    );
    expect(buttonTagFor(html, "New purchase order")).not.toContain(" disabled=");
  });

  // rc5 (#733): the shared no-match state names the search, and offers the
  // way out that applies: Clear search for a query, Clear filters for filters.
  it("shows the shared no-match state for a search and for filters", () => {
    const searched = render({
      state: state({
        filters: { ...initialPOListFilters, search: "zzz" },
      }),
    });
    expect(searched).toContain("No purchase orders match “zzz”.");
    expect(buttonTagByText(searched, "Clear search")).not.toContain(" disabled=");
    expect(searched).not.toContain("No purchase orders yet");

    const filtered = render({
      state: state({
        filters: { ...initialPOListFilters, state: "saved" },
      }),
    });
    expect(filtered).toContain("No purchase orders match these filters.");
    expect(filtered).not.toContain(">Clear search<");
    expect(filtered).toContain('data-search-empty=""');
  });

  it("renders rows with the three searchable fields and the stored state", () => {
    const html = render({
      state: state({
        rows: [
          row(),
          row({
            ID: 8,
            State: "saved",
            PONumber: "",
            QuoteNumber: "1503260004",
            CustomerName: "PT. H-Tech Oilfield Equipment, NOV XL Systems",
            ReceivedDate: "2026-09-30",
            Currency: "IDR",
            SourceRevision: 0,
          }),
        ],
        customers: [
          { ID: 2, Name: "PT. Infineon Technologies Batam" },
          {
            ID: 3,
            Name: "PT. H-Tech Oilfield Equipment, NOV XL Systems",
          },
        ],
        total: 2,
        totalPages: 1,
      }),
    });
    expect(html).toContain("<table");
    expect(html).toContain("PO-INF-2026-091");
    // An absent customer PO number says so rather than rendering a zero or a
    // blank cell that reads as a rendering bug.
    expect(html).toContain("Not entered");
    expect(html).toContain("1502260012");
    expect(html).toContain("1503260004");
    expect(html).toContain("PT. H-Tech Oilfield Equipment, NOV XL Systems");
    // Ticket 03: the docket reads a formatted calendar date, not the raw
    // YYYY-MM-DD the server sends.
    expect(html).toContain("2 Oct 2026");
    expect(html).not.toContain("2026-10-02");
    expect(html).toContain(">Draft<");
    expect(html).toContain(">Saved<");
    expect(html).toContain("2 purchase orders");
  });

  it("opens drafts into the editor and saved records into the read-only view", () => {
    const html = render({
      state: state({
        rows: [row(), row({ ID: 8, State: "saved", PONumber: "PO-SAVED" })],
        total: 2,
        totalPages: 1,
      }),
    });
    const draft = buttonTagFor(html, "Open purchase order PO-INF-2026-091");
    expect(draft).not.toContain(" disabled=");
    expect(draft).toContain("Open this draft");

    // #471 enabled saved rows: the record opens, and the title says the view is
    // read-only rather than pretending the row is unavailable.
    const saved = buttonTagFor(html, "Open purchase order PO-SAVED");
    expect(saved).not.toContain(" disabled=");
    expect(saved).toContain("Open this saved purchase order (read-only)");
  });

  it("renders a Source missing badge only when the row carries the flag", () => {
    const present = render({
      state: state({ rows: [row()], total: 1, totalPages: 1 }),
    });
    expect(present).not.toContain(">Source missing<");

    const missing = render({
      state: state({
        rows: [row({ SourceMissing: true })],
        total: 1,
        totalPages: 1,
      }),
    });
    expect(missing).toContain(">Source missing<");
  });

  it("distinguishes never-linked, formerly-linked and a real revision 00", () => {
    const never = render({
      state: state({
        rows: [
          row({
            SourceState: "never",
            SourceMissing: true,
            QuoteNumber: "",
            CustomerName: "",
            CustomerID: 0,
            SourceRevision: 0,
          }),
        ],
        total: 1,
        totalPages: 1,
      }),
    });
    expect(never).toContain("No quotation linked");
    expect(never).toContain(">Source missing<");
    expect(never).not.toContain("Former quotation · revision 0");
    expect(never).not.toContain("Revision 0");

    const former = render({
      state: state({
        rows: [
          row({
            SourceState: "former",
            SourceMissing: true,
            SourceRevision: 1,
          }),
        ],
        total: 1,
        totalPages: 1,
      }),
    });
    expect(former).toContain("Former quotation · revision 1");
    expect(former).toContain(">Source missing<");

    const liveZero = render({
      state: state({
        rows: [
          row({
            SourceState: "live",
            SourceMissing: false,
            SourceRevision: 0,
          }),
        ],
        total: 1,
        totalPages: 1,
      }),
    });
    expect(liveZero).toContain("Revision 0");
    expect(liveZero).not.toContain(">Source missing<");
  });

  it("offers the Source missing filter as an independent, enabled predicate", () => {
    const html = render({
      state: state({
        rows: [row()],
        customers: [{ ID: 2, Name: "PT. Infineon Technologies Batam" }],
        total: 1,
        totalPages: 1,
      }),
    });
    const trigger = buttonTagFor(html, "Source");
    expect(trigger).not.toContain(" disabled=");
    expect(html).toContain("Any source");
    expect(html).toContain("Source missing is independent of Draft/Saved.");
    // #481 activates the filter; the #480 arrival note must be gone.
    expect(html).not.toContain("Source-missing filtering arrives");
    expect(html).not.toContain("No purchase order can be missing its source today.");
  });

  it("renders each source-missing filter mode and counts it", () => {
    const only = render({
      state: state({
        filters: { ...initialPOListFilters, sourceMissing: "only" },
        rows: [row({ SourceMissing: true })],
        total: 1,
        totalPages: 1,
      }),
    });
    expect(only).toContain("Source missing only");
    expect(only).toContain("1 filter active");
    expect(only).toContain("Former quotation");
    expect(only).toContain(">Source missing<");

    const excluded = render({
      state: state({
        filters: { ...initialPOListFilters, sourceMissing: "exclude" },
        rows: [row()],
        total: 1,
        totalPages: 1,
      }),
    });
    expect(excluded).toContain("Source present only");
    expect(excluded).toContain("1 filter active");
    expect(excluded).not.toContain("Former quotation");
  });

  it("resets the Source missing filter with the rest of the filters", () => {
    // The reset action is the reducer's; the view must count the dimension so
    // Reset is enabled and the label names it.
    const missing = { ...initialPOListFilters, sourceMissing: "only" as const };
    expect(activeFilterCount(missing)).toBe(1);
    expect(resetPOListFilters().sourceMissing).toBe("any");
  });

  it("offers no delete control to a non-admin view", () => {
    const html = render({
      state: state({
        rows: [row()],
        total: 1,
        totalPages: 1,
      }),
    });
    expect(html).not.toContain("Delete purchase order");
  });

  it("offers the admin delete entry point in its own menu, never beside Open", () => {
    const html = render({
      state: state({
        rows: [row()],
        total: 1,
        totalPages: 1,
      }),
      onDelete: () => undefined,
    });
    // Ticket 03: one Open action per row; Delete lives in the separate ⋯
    // menu, which is closed in the initial markup.
    expect(html).toContain('aria-label="Open purchase order PO-INF-2026-091"');
    expect(html).toContain(
      'aria-label="More actions for purchase order PO-INF-2026-091"'
    );
    expect(html).not.toContain('aria-label="Delete purchase order ');
    expect(html).not.toContain(">Delete</button>");

    const plain = render({
      state: state({
        rows: [row()],
        total: 1,
        totalPages: 1,
      }),
    });
    expect(plain).not.toContain("More actions for purchase order");
    expect(plain).toContain('aria-label="Open purchase order PO-INF-2026-091"');
  });

  it("lists the customer facet and marks the selected customers", () => {
    const html = render({
      state: state({
        filters: { ...initialPOListFilters, customerIds: [2] },
        customers: [
          { ID: 2, Name: "PT. Infineon Technologies Batam" },
          { ID: 3, Name: "PT. H-Tech Oilfield Equipment, NOV XL Systems" },
        ],
      }),
    });
    const alpha = html
      .split("<input")
      .find((chunk) => chunk.includes('aria-label="Customer PT. Infineon'));
    expect(alpha).toBeDefined();
    expect(alpha?.slice(0, alpha.indexOf(">"))).toContain(" checked=");
    const beta = html
      .split("<input")
      .find((chunk) => chunk.includes('aria-label="Customer PT. H-Tech'));
    expect(beta?.slice(0, beta.indexOf(">"))).not.toContain(" checked=");
    expect(html).toContain("1 filter active");
  });

  it("disables Clear filters when no filter is active and enables it when one is", () => {
    const clean = render();
    expect(buttonTagByText(clean, "Clear filters")).toContain(" disabled=");
    expect(clean).toContain("No filters active");
    expect(clean).toContain('aria-label="Filters"');

    const dirty = render({
      state: state({
        filters: { ...initialPOListFilters, state: "saved" },
      }),
    });
    expect(buttonTagByText(dirty, "Clear filters")).not.toContain(" disabled=");
    expect(dirty).toContain("1 filter active");
    expect(dirty).toContain('aria-label="Filters, 1 active"');
  });

  it("pages on the server with a 15-row contract and disabled edges", () => {
    const first = render({
      state: state({ rows: [row()], total: 31, totalPages: 3, page: 1 }),
    });
    // rc4 (#725): the shared Pager replaced "N purchase orders · page X of Y".
    expect(first).toContain("Showing 1–15 of 31 purchase orders");
    expect(first).toContain('aria-current="page"');
    expect(first).toContain('aria-label="Page 3"');
    expect(buttonTagFor(first, "Previous page")).toContain(" disabled=");
    expect(buttonTagFor(first, "Next page")).not.toContain(" disabled=");

    const last = render({
      state: state({ rows: [row()], total: 31, totalPages: 3, page: 3 }),
    });
    expect(last).toContain("Showing 31–31 of 31 purchase orders");
    expect(buttonTagFor(last, "Previous page")).not.toContain(" disabled=");
    expect(buttonTagFor(last, "Next page")).toContain(" disabled=");
  });

  it("shows the selected state in the filter control", () => {
    const html = render({
      state: state({
        filters: { ...initialPOListFilters, state: "saved" },
      }),
    });
    const trigger = buttonTagFor(html, "State");
    expect(trigger).toContain('aria-haspopup="listbox"');
    expect(html).toContain("Saved");
  });
});

describe("PurchaseOrderListView workspace tabs (issue #491)", () => {
  it("Drafts pins the stored state and keeps the other filters", () => {
    const html = render({
      mode: "drafts",
      state: { ...initialPOListStateFor("drafts"), rows: [row()], total: 1, totalPages: 1 },
    });
    expect(html).toContain(">Draft purchase orders<");
    // The tab owns the state; there is no second State control to contradict it.
    expect(html).not.toContain('aria-label="State"');
    for (const label of ["Search purchase orders", "Received from", "Received to", "Source"]) {
      expect(html).toContain(`aria-label="${label}"`);
    }
    // The pinned state is not counted as an active filter.
    expect(html).toContain("No filters");
  });

  it("Archive pins the stored state and names the read-only archive", () => {
    const html = render({
      mode: "archive",
      state: {
        ...initialPOListStateFor("archive"),
        rows: [row({ State: "saved" })],
        total: 1,
        totalPages: 1,
      },
    });
    expect(html).toContain(">Purchase order archive<");
    expect(html).not.toContain('aria-label="State"');
    expect(html).toContain("No filters");
  });

  it("keeps the tab's pinned state when filters reset", () => {
    const drafts = initialPOListStateFor("drafts");
    const withSearch = {
      ...drafts,
      filters: { ...drafts.filters, search: "zzz" },
    };
    expect(activeFilterCount(withSearch.filters)).toBe(2);
    // rc5 (#733): neither the pinned state (the tab) nor the search (the
    // field) is a filter, so the Filters button counts nothing here.
    const html = render({ mode: "drafts", state: withSearch });
    expect(html).toContain("No filters active");
    expect(html).not.toContain("1 filter active");

    const reset = poListReducer(withSearch, {
      type: "resetFilters",
      state: "draft",
    });
    expect(reset.filters.state).toBe("draft");
    expect(reset.filters.search).toBe("");
  });
});

describe("PurchaseOrderListView fixture sanity (issue #469)", () => {
  it("renders the same page shape the API returns", () => {
    // The DTO type is the binding's shape; this assignment fails the build if
    // a field is renamed on either side.
    const page: POListPageDTO = {
      PurchaseOrders: [row()],
      Customers: [{ ID: 2, Name: "PT. Infineon Technologies Batam" }],
      Page: 1,
      PageSize: 15,
      Total: 1,
      TotalPages: 1,
    };
    expect(page.PurchaseOrders[0].SourceMissing).toBe(false);
  });
});

describe("PurchaseOrderListView dockets (ticket 03)", () => {
  it("renders one table without a min-width scroller and no amount anywhere", () => {
    const html = render({
      state: state({ rows: [row()], total: 1, totalPages: 1 }),
    });
    expect(html).toContain("<table");
    // No horizontal-scroll escape hatch at 1024: the table wraps instead.
    expect(html).not.toContain("min-w-[900px]");
    expect(html).not.toContain("overflow-x-auto");
    // No amount, margin or totals column: money stays out of the list.
    expect(html).not.toContain("GrandTotal");
    expect(html).not.toContain("Subtotal");
    expect(html).not.toContain("Rp");
  });

  it("renders one card per row below 1024 with the same actions", () => {
    const html = render({
      state: state({ rows: [row()], total: 1, totalPages: 1 }),
    });
    expect(html).toContain('aria-label="Purchase order PO-INF-2026-091"');
    expect(html).toContain("Received 2 Oct 2026");
    expect(html).toContain("PT. Infineon Technologies Batam");
    // The card's Open is full width; the table's Open is a fixed small button.
    expect(html).toContain("min-h-11 w-full");
  });

  it("puts the filters behind one Filters button with removable chips", () => {
    const html = render({
      mode: "drafts",
      state: state({
        filters: {
          ...initialPOListFilters,
          search: "ACME",
          receivedFrom: "2026-10-01",
          receivedTo: "2026-10-31",
          customerIds: [2],
        },
        customers: [{ ID: 2, Name: "PT. Infineon Technologies Batam" }],
      }),
    });
    // A date range is one dimension; the search is not a filter.
    expect(html).toContain('aria-label="Filters, 2 active"');
    expect(html).toContain('aria-controls="po-list-filters"');
    expect(html).toContain('id="po-list-filters"');
    expect(html).toContain('value="ACME"');
    expect(html).toContain("Received 1–31 Oct 2026");
    expect(html).toContain("Customer: PT. Infineon Technologies Batam");
    expect(html).toContain("Remove Customer: PT. Infineon Technologies Batam filter");
    // The search text is never a chip: the field already shows it.
    expect(html).not.toContain("Remove ACME filter");
  });

  it("shortens a received range to what its ends do not share (#733)", () => {
    expect(formatReceivedRange("2026-09-01", "2026-09-30")).toBe("1–30 Sep 2026");
    expect(formatReceivedRange("2026-09-01", "2026-10-15")).toBe("1 Sep–15 Oct 2026");
    expect(formatReceivedRange("2026-12-01", "2027-01-05")).toBe("1 Dec 2026–5 Jan 2027");
    expect(formatReceivedRange("bad", "2026-01-05")).toBe("bad–5 Jan 2026");
  });

  it("formats the received date and never invents one", () => {
    expect(formatReceivedDate("2026-10-02")).toBe("2 Oct 2026");
    expect(formatReceivedDate("2026-01-31")).toBe("31 Jan 2026");
    expect(formatReceivedDate("")).toBe("");
    expect(formatReceivedDate("not a date")).toBe("not a date");
    expect(formatReceivedDate("2026-02-30")).toBe("2026-02-30");
  });
});
