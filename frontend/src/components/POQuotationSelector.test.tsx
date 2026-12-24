import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  initialPOSourceSelectorState,
  poSourceSelectorReducer,
  type POSourceQuotation,
  type POSourceSelectorAction,
  type POSourceSelectorState,
} from "../poSelector";
import { POQuotationSelectorView } from "./POQuotationSelector";

// Issue #467: the modal's markup, rendered without a DOM. renderToString
// prints the attributes React will actually set, so `disabled` below is the
// button's real state, not a source scan.
//
// What this suite cannot prove: clicks, focus trapping, escape handling, or how
// the dialog reads at 360/1280. Those are hand-driven and the snapshot case.

const QUOTATION: POSourceQuotation = {
  id: 12,
  quoteNumber: "1502260001",
  subject: "Electrical installation",
  customerName: "PT. Infineon Technologies Batam",
  latestRevision: 1,
  issuedRevisionCount: 2,
  activePO: null,
  allBought: false,
  leafCount: 2,
  remainingLeafCount: 2,
  savedPoCount: 0,
  draftPoCount: 0,
  legacyHeaderDiscount: false,
  closed: false,
  closedAt: null,
  closedReason: "",
  validUntil: null,
  expiredUnclosed: false,
};

const USED: POSourceQuotation = {
  id: 13,
  quoteNumber: "1502260002",
  subject: "Mechanical works",
  customerName: "PT. H-Tech Oilfield Equipment",
  latestRevision: 0,
  issuedRevisionCount: 1,
  activePO: { id: 21, state: "saved" },
  allBought: false,
  leafCount: 2,
  remainingLeafCount: 1,
  savedPoCount: 1,
  draftPoCount: 0,
  legacyHeaderDiscount: false,
  closed: false,
  closedAt: null,
  closedReason: "",
  validUntil: null,
  expiredUnclosed: false,
};

const DRAFT: POSourceQuotation = {
  id: 14,
  quoteNumber: "1502260003",
  subject: "Commissioning",
  customerName: "PT. Datalec Global Solution",
  latestRevision: 0,
  issuedRevisionCount: 1,
  activePO: { id: 20, state: "draft" },
  allBought: false,
  leafCount: 1,
  remainingLeafCount: 1,
  savedPoCount: 0,
  draftPoCount: 1,
  legacyHeaderDiscount: false,
  closed: false,
  closedAt: null,
  closedReason: "",
  validUntil: null,
  expiredUnclosed: false,
};

const ALL_BOUGHT: POSourceQuotation = {
  id: 15,
  quoteNumber: "1502260004",
  subject: "Completed supply",
  customerName: "PT. Fully Bought",
  latestRevision: 0,
  issuedRevisionCount: 1,
  activePO: { id: 22, state: "saved" },
  allBought: true,
  leafCount: 2,
  remainingLeafCount: 0,
  savedPoCount: 2,
  draftPoCount: 0,
  legacyHeaderDiscount: false,
  closed: false,
  closedAt: null,
  closedReason: "",
  validUntil: null,
  expiredUnclosed: false,
};

const TWO_REVISIONS = [
  { revision: 1, issuedAt: "2026-10-20T10:00:00+07:00" },
  { revision: 0, issuedAt: "2026-10-18T10:00:00+07:00" },
];

const AVAILABILITY = {
  quotationId: QUOTATION.id,
  revisionNumber: 1,
  latestRevision: 1,
  allBought: false,
  legacyHeaderDiscount: false,
  closed: false,
  closedAt: null,
  closedReason: "",
  validUntil: null,
  expiredUnclosed: false,
  savedPoCount: 1,
  draftPoCount: 0,
  items: [
    {
      quotationItemNo: 1,
      quotationSubNo: null,
      label: "1",
      description: "Electrical installation",
      uom: "Pc",
      quotedQuantityScaled: 100_000,
      boughtQuantityScaled: 40_000,
      draftQuantityScaled: 0,
      remainingQuantityScaled: 60_000,
      overBoughtQuantityScaled: 0,
      quotedUnitPriceMinor: 5_000_000,
    },
    {
      quotationItemNo: 2,
      quotationSubNo: null,
      label: "2",
      description: "Cabling",
      uom: "Lot",
      quotedQuantityScaled: 10_000,
      boughtQuantityScaled: 10_000,
      draftQuantityScaled: 0,
      remainingQuantityScaled: 0,
      overBoughtQuantityScaled: 0,
      quotedUnitPriceMinor: 2_500_000,
    },
  ],
};

const SOLE_REVISION = [{ revision: 0, issuedAt: "2026-10-18T10:00:00+07:00" }];

function reducerState(
  actions: POSourceSelectorAction[],
  start: POSourceSelectorState = initialPOSourceSelectorState
): POSourceSelectorState {
  return actions.reduce(poSourceSelectorReducer, start);
}

function stepOneState(overrides: Partial<POSourceSelectorState> = {}) {
  return {
    ...reducerState([
      {
        type: "rowsLoaded",
        page: {
          quotations: [QUOTATION, USED, DRAFT],
          page: 1,
          pageSize: 15,
          total: 17,
          totalPages: 2,
        },
      },
    ]),
    ...overrides,
  };
}

function atStepTwo(revisionList = TWO_REVISIONS) {
  return reducerState([
    {
      type: "rowsLoaded",
      page: {
        quotations: [QUOTATION],
        page: 1,
        pageSize: 15,
        total: 1,
        totalPages: 1,
      },
    },
    { type: "quotationSelected", quotation: QUOTATION },
    {
      type: "revisionsLoaded",
      quotationId: QUOTATION.id,
      revisions: revisionList,
    },
  ]);
}

function render(
  state: POSourceSelectorState,
  mode: "entry" | "repair" | "link" = "entry",
  extra: {
    revisionAvailability?: Record<number, typeof AVAILABILITY>;
    availabilityLoading?: boolean;
  } = {}
): string {
  // renderToString inserts comment nodes between dynamic text and its
  // neighbours ("Step <!-- -->2<!-- --> of 2"). They are not content, so the
  // assertions read the text as a user would.
  return renderToString(
    <POQuotationSelectorView
      state={state}
      dispatch={() => {}}
      onClose={() => {}}
      onConfirm={() => {}}
      onOpenDraft={() => {}}
      mode={mode}
      {...extra}
    />
  ).replace(/<!-- -->/g, "");
}

function buttonElementFor(html: string, label: string): string {
  const button = html
    .split("<button")
    .slice(1)
    .find((chunk) => chunk.slice(0, chunk.indexOf(">")).includes(`aria-label="${label}"`));
  if (!button) throw new Error(`no <button aria-label="${label}"> in: ${html}`);
  return button.slice(0, button.indexOf("</button>") + "</button>".length);
}

function buttonTagFor(html: string, label: string): string {
  const button = buttonElementFor(html, label);
  return button.slice(0, button.indexOf(">") + 1);
}

// Issue #730: a grid with a max height and overflow, holding items with
// overflow-hidden, shrinks every row track to fit (a grid item with non-visible
// overflow has min size 0), so 15 rows collapsed to ~45px slivers. Rows keep
// their natural height; the modal body is the only scroll region and the pager
// sits in the modal footer.
describe("POQuotationSelectorView layout (issue #730)", () => {
  const many = Array.from({ length: 15 }, (_, i) => ({
    ...QUOTATION,
    id: 100 + i,
    quoteNumber: `15952600${String(i).padStart(2, "0")}`,
  }));

  it("lists rows in a plain list, with no nested scroll region or height cap", () => {
    const html = render(stepOneState({ rows: many, total: 40, totalPages: 3 }));
    const lists = html.split("<ul").slice(1).map((c) => c.slice(0, c.indexOf(">")));
    expect(lists.length).toBeGreaterThan(0);
    for (const tag of lists) {
      expect(tag).not.toMatch(/max-h-|overflow-/);
      expect(tag).not.toContain("grid");
    }
    expect(html.split("overflow-y-auto").length - 1).toBe(1);
  });

  it("renders the pager in the modal footer, after the scroll region", () => {
    const html = render(stepOneState({ rows: many, total: 40, totalPages: 3 }));
    const scrollEnd = html.indexOf("overflow-y-auto");
    expect(html.indexOf('aria-label="Previous page"')).toBeGreaterThan(
      html.lastIndexOf("</ul>")
    );
    expect(scrollEnd).toBeGreaterThan(-1);
    expect(html).toContain('data-testid="po-selector-footer"');
    expect(html.indexOf('data-testid="po-selector-footer"')).toBeLessThan(
      html.indexOf('aria-label="Previous page"')
    );
  });

  it("leaves no empty footer band on step 1 without paging controls", () => {
    const html = render(stepOneState({ rows: many, total: 15, totalPages: 1 }));
    expect(html).not.toContain("<div></div><div></div>");
  });

  it("does not cap the revision list either", () => {
    const html = render(atStepTwo());
    const lists = html.split("<ul").slice(1).map((c) => c.slice(0, c.indexOf(">")));
    for (const tag of lists) expect(tag).not.toMatch(/max-h-|overflow-/);
  });
});

describe("POQuotationSelectorView step 1 (issue #467)", () => {
  it("uses the shared picker search, and the shared no-match state on a miss (#733)", () => {
    const html = render(stepOneState());
    expect(html).toContain('data-search-size="picker"');
    expect(html).toContain('placeholder="Number, subject, customer, item"');
    expect(html).toContain("Hide quotations already used");
    const miss = render(stepOneState({ rows: [], search: "zzz" }));
    expect(miss).toContain("data-search-empty");
    expect(miss).toContain("No issued quotations match “zzz”.");
    expect(miss).toContain(">Clear search<");
    const none = render(stepOneState({ rows: [], search: "" }));
    expect(none).toContain("No issued quotations yet.");
    expect(none).not.toContain("data-search-empty");
  });

  it("renders a dialog with search, page position and both rows", () => {
    const html = render(stepOneState());
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-label="Select a quotation for the purchase order"');
    expect(html).toContain("Step 1 of 2");
    expect(html).toContain('aria-label="Search quotations"');
    expect(html).toContain("1502260001");
    expect(html).toContain("PT. Infineon Technologies Batam");
    expect(html).toContain("Electrical installation");
    expect(html).toContain("Page 1 of 2");
    expect(buttonTagFor(html, "Previous page")).toContain(" disabled=");
    expect(buttonTagFor(html, "Next page")).not.toContain(" disabled=");
  });

  it("keeps a partly bought Quotation selectable and shows its Partial badge", () => {
    const html = render(stepOneState());
    const partialTag = buttonTagFor(html, "Quotation 1502260002, PT. H-Tech Oilfield Equipment");
    expect(partialTag).not.toContain(" disabled=");
    expect(partialTag).not.toContain("cursor-not-allowed");
    expect(html).toContain("Partial");
    expect(html).toContain("1 of 2 left");
    expect(html).toContain("1 saved");
  });

  it("disables an All bought Quotation with a revision reason", () => {
    const state = stepOneState({
      rows: [ALL_BOUGHT],
      total: 1,
      totalPages: 1,
    });
    const html = render(state);
    const rowTag = buttonTagFor(html, "Quotation 1502260004, PT. Fully Bought");
    expect(rowTag).toContain(" disabled=");
    expect(rowTag).toContain('aria-disabled="true"');
    expect(rowTag).toContain("cursor-not-allowed");
    const describedBy = /aria-describedby="([^"]+)"/.exec(rowTag)?.[1];
    expect(describedBy).toBeTruthy();
    expect(html).toContain(`id="${describedBy}"`);
    expect(html).toContain("All bought");
    expect(html).toContain("Revise the quotation to order more.");
  });

  it("lets repair and link select an All bought quotation", () => {
    const state = stepOneState({
      rows: [ALL_BOUGHT],
      total: 1,
      totalPages: 1,
    });
    for (const mode of ["repair", "link"] as const) {
      const html = render(state, mode);
      const row = buttonTagFor(html, "Quotation 1502260004, PT. Fully Bought");
      expect(row).not.toContain(" disabled=");
      expect(html).not.toContain("Revise the quotation to order more.");
      expect(html).toContain("All bought");
    }
  });

  it("shows Open, not Partial, for an advisory draft", () => {
    const html = render(stepOneState());
    const draft = buttonElementFor(
      html,
      "Quotation 1502260003, PT. Datalec Global Solution"
    );
    expect(draft).toContain("Open");
    expect(draft).not.toContain("Partial");
    expect(draft).toContain("1 in draft");
  });

  it("keeps the draft action and refusal message inside the row card as a footer", () => {
    const html = render(stepOneState());
    const draftCard = html
      .split("<li")
      .slice(1)
      .find((chunk) =>
        chunk.includes('aria-label="Quotation 1502260003, PT. Datalec Global Solution"')
      );
    expect(draftCard).toBeTruthy();
    // The bordered card is the list item itself, so its footer — action or
    // refusal — is inside the same self-contained unit, never between cards.
    const cardTag = "<li" + draftCard!.slice(0, draftCard!.indexOf(">") + 1);
    expect(cardTag).toContain("rounded-lg border");
    const rowTag = buttonTagFor(
      html,
      "Quotation 1502260003, PT. Datalec Global Solution"
    );
    expect(rowTag).not.toContain("rounded-lg border");
    expect(draftCard).toContain(
      'aria-label="Open draft for Quotation 1502260003"'
    );
    expect(draftCard).toContain("border-t border-rule");

    const blockedWithDraft = ALL_BOUGHT;
    const withBoth = render(
      stepOneState({
        hideUsed: false,
        rows: [
          {
            ...blockedWithDraft,
            id: 16,
            quoteNumber: "1502260005",
            activePO: { id: 23, state: "draft" },
            draftPoCount: 1,
          },
        ],
      })
    );
    const bothCard = withBoth
      .split("<li")
      .slice(1)
      .find((chunk) => chunk.includes('aria-label="Quotation 1502260005'));
    expect(bothCard).toBeTruthy();
    expect(bothCard).toContain("Every quoted item is bought.");
    expect(bothCard).toContain(
      'aria-label="Open draft for Quotation 1502260005"'
    );
    expect(bothCard).toContain("justify-between");
    expect(bothCard!.indexOf("Every quoted item is bought.")).toBeLessThan(
      bothCard!.indexOf('aria-label="Open draft for Quotation 1502260005"')
    );
  });

  it("offers Open draft for a draft while the row stays selectable for another PO", () => {
    const html = render(stepOneState());
    const draftRow = buttonTagFor(html, "Quotation 1502260003, PT. Datalec Global Solution");
    expect(draftRow).not.toContain(" disabled=");
    expect(html).toContain("1 in draft");
    const action = buttonTagFor(
      html,
      "Open draft for Quotation 1502260003"
    );
    expect(action).not.toContain(" disabled=");
    // A saved record never offers the draft action.
    expect(html).not.toContain("Open draft for Quotation 1502260002");
  });

  it("puts keyboard focus on a dialog the trap can own", () => {
    const html = render(stepOneState());
    // The container is a programmatic focus target (negative tabindex), so
    // opening the modal moves focus into it; the Tab handler keeps it there.
    const dialogTag = /<div[^>]*role="dialog"[^>]*>/.exec(html)?.[0];
    expect(dialogTag).toBeTruthy();
    expect(dialogTag).toContain('tabindex="-1"');
  });

  it("hides All bought rows when the filter is on, and shows the checked filter", () => {
    const html = render(
      stepOneState({
        hideUsed: true,
        rows: [QUOTATION, USED, DRAFT, ALL_BOUGHT],
      })
    );
    expect(html).not.toContain("1502260004");
    expect(html).toContain("1502260002");
    expect(html).toContain("Hide quotations already used");
    expect(html).toMatch(/type="checkbox"[^>]*checked/);
  });

  it("shows a loading state and an error state without inventing rows", () => {
    const loading = render(stepOneState({ rowsLoading: true, rows: [] }));
    expect(loading).toContain("Loading quotations");
    const failed = render(
      stepOneState({ rowsLoading: false, rows: [], rowsError: "Network is unreachable" })
    );
    expect(failed).toContain("Network is unreachable");
    expect(failed).not.toContain("<table");
  });
});

describe("POQuotationSelectorView step 2 (issue #467, rc3 C2)", () => {
  it("disables Link revision until a revision is chosen", () => {
    const html = render(atStepTwo());
    expect(html).toContain("Step 2 of 2");
    expect(buttonTagFor(html, "Link revision")).toContain(" disabled=");

    const chosen = render(reducerState([{ type: "revisionSelected", revision: 0 }], atStepTwo()));
    expect(buttonTagFor(chosen, "Link revision 0")).not.toContain(" disabled=");
  });

  it("shows and auto-selects a sole revision", () => {
    const html = render(atStepTwo(SOLE_REVISION));
    expect(html).toContain("Only issued revision");
    expect(html).toContain("selected automatically");
    expect(html).toContain("Link revision 0");
    expect(buttonTagFor(html, "Link revision 0")).not.toContain(" disabled=");
  });

  it("offers Back to step 1", () => {
    const html = render(atStepTwo());
    expect(buttonTagFor(html, "Back")).not.toContain(" disabled=");
  });

  it("has no third step and no leaf checklist", () => {
    const html = render(atStepTwo());
    expect(html).not.toContain("Step 3");
    expect(html).not.toContain("Confirm source");
    expect(html).not.toContain("Continue to confirmation");
    expect(html).not.toContain("Quotation item 1");
  });

  it("shows an inline confirm error at step 2", () => {
    const state: POSourceSelectorState = {
      ...reducerState([{ type: "revisionSelected", revision: 0 }], atStepTwo()),
      confirmError: "This quotation is closed",
    };
    const html = render(state);
    expect(html).toContain("This quotation is closed");
    expect(html).toContain('role="alert"');
  });

  it("disables a closed or fully bought revision from its availability", () => {
    const state = reducerState([{ type: "revisionSelected", revision: 0 }], atStepTwo(SOLE_REVISION));
    const closed = render(state, "link", {
      revisionAvailability: {
        0: { ...AVAILABILITY, revisionNumber: 0, closed: true },
      },
    });
    expect(buttonTagFor(closed, "Revision 0")).toContain(" disabled=");
    expect(closed).toContain("This quotation is closed");
    expect(buttonTagFor(closed, "Link revision 0")).toContain(" disabled=");

    const bought = render(state, "link", {
      revisionAvailability: {
        0: { ...AVAILABILITY, revisionNumber: 0, allBought: true },
      },
    });
    expect(buttonTagFor(bought, "Revision 0")).toContain(" disabled=");
    expect(bought).toContain("Every item on this revision is already bought");
    expect(buttonTagFor(bought, "Link revision 0")).toContain(" disabled=");
  });
});

// Issue #656: closure and expiry share the row's badge area but mean different
// things. A closed quotation is disabled with its own reason; an expired but
// unclosed one stays selectable because its remainder is still Unsold.
const CLOSED_ROW: POSourceQuotation = {
  ...QUOTATION,
  id: 21,
  quoteNumber: "1502260021",
  customerName: "PT. Closed Customer",
  closed: true,
  closedAt: "2026-11-20T03:04:05Z",
  closedReason: "customer cancelled the remainder",
  validUntil: "2026-12-01",
};

const EXPIRED_ROW: POSourceQuotation = {
  ...QUOTATION,
  id: 22,
  quoteNumber: "1502260022",
  customerName: "PT. Expired Customer",
  validUntil: "2026-01-01",
  expiredUnclosed: true,
};

describe("POQuotationSelectorView closure and expiry (issue #656)", () => {
  function oneRowState(row: POSourceQuotation): POSourceSelectorState {
    return stepOneState({ rows: [row], total: 1, totalPages: 1 });
  }

  it("disables a closed Quotation with its own reopen reason", () => {
    const html = render(oneRowState(CLOSED_ROW));
    const rowTag = buttonTagFor(html, "Quotation 1502260021, PT. Closed Customer");
    expect(rowTag).toContain(" disabled=");
    expect(rowTag).toContain('aria-disabled="true"');
    const describedBy = /aria-describedby="([^"]+)"/.exec(rowTag)?.[1];
    expect(describedBy).toBeTruthy();
    expect(html).toContain(`id="${describedBy}"`);
    expect(html).toContain("Closed");
    expect(html).toContain("Reopen it before ordering.");
    // The all-bought reason stays distinct: a closed quotation is not
    // "fully bought", and its remedy is a reopen, not a revision.
    expect(html).not.toContain("Revise the quotation to order more.");
  });

  it("keeps an expired-unclosed Quotation selectable with its badge", () => {
    const html = render(oneRowState(EXPIRED_ROW));
    const rowTag = buttonTagFor(html, "Quotation 1502260022, PT. Expired Customer");
    expect(rowTag).not.toContain(" disabled=");
    expect(html).toContain("Expired (unclosed)");
    expect(html).not.toContain("Reopen it before ordering.");
  });

  it("lets repair and link select a closed quotation", () => {
    for (const mode of ["repair", "link"] as const) {
      const html = render(oneRowState(CLOSED_ROW), mode);
      const row = buttonTagFor(html, "Quotation 1502260021, PT. Closed Customer");
      expect(row).not.toContain(" disabled=");
      expect(html).toContain("Closed");
      expect(html).not.toContain("Reopen it before ordering.");
    }
  });

  it("disables Link revision when the availability read says the source is closed", () => {
    const state = reducerState(
      [{ type: "revisionSelected", revision: 0 }],
      atStepTwo(SOLE_REVISION)
    );
    const html = render(state, "link", {
      revisionAvailability: {
        0: {
          ...AVAILABILITY,
          revisionNumber: 0,
          closed: true,
          closedReason: "customer cancelled",
        },
      },
    });
    expect(html).toContain("This quotation is closed");
    expect(buttonTagFor(html, "Link revision 0")).toContain(" disabled=");
  });
});
