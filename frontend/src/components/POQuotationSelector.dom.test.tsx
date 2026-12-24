// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  POSourceAvailability,
  POSourcePage,
  POSourceQuotation,
  POSourceQuery,
  POSourceRevision,
  POSourceSelection,
  POSourceSelectionItem,
  POSourceValidation,
} from "../poSelector";
import { POQuotationSelector } from "./POQuotationSelector";

// Issue #467, wave 3: the runtime interaction regression the SSR suite cannot
// reach. jsdom drives the real container -- effects, focus and keyboard -- so
// the two defects the Judge reproduced in Chrome have a committed test.
//
// jsdom does not move focus on programmatic pointer input the way a browser
// does. These tests focus a control before clicking it, which is the browser's
// order (mousedown focuses, click activates) and is what makes "the focused
// control was removed" reproducible.

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const QUOTATION = {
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

const OTHER = {
  id: 13,
  quoteNumber: "1502260002",
  subject: "Mechanical works",
  customerName: "PT. H-Tech Oilfield Equipment",
  latestRevision: 0,
  issuedRevisionCount: 1,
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

const DRAFT_ROW = {
  ...OTHER,
  id: 14,
  quoteNumber: "1502260003",
  activePO: { id: 20, state: "draft" as const },
  leafCount: 1,
  remainingLeafCount: 1,
  draftPoCount: 1,
};

const ALL_BOUGHT_ROW = {
  ...OTHER,
  id: 15,
  quoteNumber: "1502260004",
  activePO: { id: 22, state: "saved" as const },
  allBought: true,
  leafCount: 2,
  remainingLeafCount: 0,
  savedPoCount: 2,
};

const CLOSED_ROW = {
  ...OTHER,
  id: 17,
  quoteNumber: "1502260006",
  closed: true,
  closedAt: "2026-11-20T03:04:05Z",
  closedReason: "customer cancelled the remainder",
  validUntil: "2026-12-01",
};

const EXPIRED_ROW = {
  ...OTHER,
  id: 18,
  quoteNumber: "1502260007",
  validUntil: "2026-01-01",
  expiredUnclosed: true,
};

const PARTIAL_ROW = {
  ...OTHER,
  id: 16,
  quoteNumber: "1502260005",
  activePO: { id: 23, state: "saved" as const },
  leafCount: 2,
  remainingLeafCount: 1,
  savedPoCount: 1,
};

const TWO_REVISIONS: POSourceRevision[] = [
  { revision: 1, issuedAt: "2026-10-20T10:00:00+07:00" },
  { revision: 0, issuedAt: "2026-10-18T10:00:00+07:00" },
];

const AVAILABILITY: POSourceAvailability = {
  quotationId: 12,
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
      quotedQuantityScaled: 100000,
      boughtQuantityScaled: 40000,
      draftQuantityScaled: 0,
      remainingQuantityScaled: 60000,
      overBoughtQuantityScaled: 0,
      quotedUnitPriceMinor: 5000000,
    },
    {
      quotationItemNo: 2,
      quotationSubNo: null,
      label: "2",
      description: "Cabling",
      uom: "Lot",
      quotedQuantityScaled: 10000,
      boughtQuantityScaled: 10000,
      draftQuantityScaled: 0,
      remainingQuantityScaled: 0,
      overBoughtQuantityScaled: 0,
      quotedUnitPriceMinor: 2500000,
    },
  ],
};

function page(
  quotations: POSourceQuotation[] = [QUOTATION, OTHER],
  pageNumber = 1,
  totalPages = 1
): POSourcePage {
  return {
    quotations,
    page: pageNumber,
    pageSize: 15,
    total: quotations.length,
    totalPages,
  };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((fulfil) => {
    resolve = fulfil;
  });
  return { promise, resolve };
}

interface HarnessProps {
  initialOpen?: boolean;
  loadPage?: (query: POSourceQuery) => Promise<POSourcePage>;
  loadRevisions?: (quotationId: number) => Promise<POSourceRevision[]>;
  validate?: (selection: POSourceSelection) => Promise<POSourceValidation>;
  loadAvailability?: (
    quotationId: number,
    revision: number
  ) => Promise<POSourceAvailability>;
  onConfirm?: (
    selection: POSourceSelection,
    items?: POSourceSelectionItem[]
  ) => void;
  mode?: "entry" | "repair" | "link";
  excludePOID?: number;
  tutorial?: boolean;
}

function Harness({
  initialOpen = true,
  loadPage = async () => page(),
  loadRevisions = async () => TWO_REVISIONS,
  validate = async () => ({ valid: true }),
  loadAvailability = async () => AVAILABILITY,
  onConfirm = () => {},
  mode = "entry",
  excludePOID,
  tutorial = false,
}: HarnessProps) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <>
      <button type="button" data-testid="opener" onClick={() => setOpen(true)}>
        Open selector
      </button>
      <button type="button" data-testid="external-close" onClick={() => setOpen(false)}>
        Close selector externally
      </button>
      <POQuotationSelector
        open={open}
        mode={mode}
        excludePOID={excludePOID}
        onClose={() => setOpen(false)}
        onConfirm={onConfirm}
        loadPage={loadPage}
        loadRevisions={loadRevisions}
        validate={validate}
        loadAvailability={loadAvailability}
        tutorial={tutorial}
      />
    </>
  );
}

let container: HTMLDivElement;
let root: Root;
let mounted: boolean;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  mounted = true;
});

afterEach(() => {
  if (mounted) {
    act(() => root.unmount());
  }
  container.remove();
  document.body.innerHTML = "";
});

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function renderHarness(props: HarnessProps = {}): Promise<void> {
  await act(async () => {
    root.render(<Harness {...props} />);
  });
  await flush();
}

function dialog(): HTMLElement {
  const element = document.querySelector<HTMLElement>('[role="dialog"]');
  if (element === null) throw new Error("the selector dialog is not rendered");
  return element;
}

function searchInput(): HTMLInputElement {
  const element = document.querySelector<HTMLInputElement>(
    'input[aria-label="Search quotations"]'
  );
  if (element === null) throw new Error("no search field");
  return element;
}

function button(label: string): HTMLButtonElement {
  const element = Array.from(document.querySelectorAll("button")).find(
    (candidate) =>
      candidate.getAttribute("aria-label") === label ||
      candidate.textContent?.trim() === label
  );
  if (element === undefined) throw new Error(`no button labelled "${label}"`);
  return element;
}

async function click(element: HTMLElement): Promise<void> {
  await act(async () => {
    element.focus();
    element.click();
  });
  await flush();
}

async function press(key: string, shiftKey = false): Promise<void> {
  const target = document.activeElement;
  if (!(target instanceof HTMLElement)) {
    throw new Error("no active element to dispatch the key from");
  }
  await act(async () => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        shiftKey,
        bubbles: true,
        cancelable: true,
      })
    );
  });
}

/** Step 1 -> step 2 with the first revision chosen, leaving Continue enabled. */
async function chooseQuotationAndRevision(): Promise<void> {
  await click(button(`Quotation ${QUOTATION.quoteNumber}, ${QUOTATION.customerName}`));
  await click(button("Revision 0"));
}

/** The two-step path every confirmation test starts from. */
async function reachConfirmation(): Promise<void> {
  await chooseQuotationAndRevision();
  expect(document.body.textContent).toContain("Step 2 of 2");
  expect(document.body.textContent).not.toContain("Step 3");
}

describe("POQuotationSelector interaction (issue #467 wave 3)", () => {
  it("shows Open, Partial and draft-advisory badges in the source list", async () => {
    await renderHarness({
      loadPage: async () => page([QUOTATION, PARTIAL_ROW, DRAFT_ROW]),
    });
    const open = button(
      `Quotation ${QUOTATION.quoteNumber}, ${QUOTATION.customerName}`
    );
    expect(open.textContent).toContain("Open");
    expect(open.textContent).not.toContain("Partial");
    const partial = button(
      `Quotation ${PARTIAL_ROW.quoteNumber}, ${PARTIAL_ROW.customerName}`
    );
    expect(partial.textContent).toContain("Partial");
    expect(partial.textContent).toContain("1 of 2 left");
    // A quotation with only advisory drafts still reads Open.
    const draft = button(
      `Quotation ${DRAFT_ROW.quoteNumber}, ${DRAFT_ROW.customerName}`
    );
    expect(draft.textContent).toContain("Open");
    expect(draft.textContent).not.toContain("Partial");
    expect(draft.textContent).toContain("1 in draft");
  });

  it.each(["repair", "link"] as const)(
    "lets %s mode select an All bought quotation",
    async (mode) => {
      await renderHarness({
        mode,
        loadPage: async () => page([ALL_BOUGHT_ROW]),
      });
      const row = button(
        `Quotation ${ALL_BOUGHT_ROW.quoteNumber}, ${ALL_BOUGHT_ROW.customerName}`
      );
      expect(row.disabled).toBe(false);
      await click(row);
      expect(document.body.textContent).toContain("Step 2 of 2");
    }
  );

  it("disables Create PO for an All bought quotation with revision guidance", async () => {
    await renderHarness({ loadPage: async () => page([ALL_BOUGHT_ROW]) });
    const row = button(
      `Quotation ${ALL_BOUGHT_ROW.quoteNumber}, ${ALL_BOUGHT_ROW.customerName}`
    ) as HTMLButtonElement;
    expect(row.disabled).toBe(true);
    expect(document.body.textContent).toContain("All bought");
    expect(document.body.textContent).toContain(
      "Revise the quotation to order more."
    );
  });

  it("links the chosen revision in two steps with no leaf checklist", async () => {
    const onConfirm = vi.fn();
    await renderHarness({ onConfirm });
    await chooseQuotationAndRevision();
    expect(document.body.textContent).toContain("Step 2 of 2");
    expect(document.body.textContent).not.toContain("Step 3");
    // No third step and no leaf checklist: availability is only used to
    // disable a closed or fully bought revision.
    expect(document.body.textContent).not.toContain("Quotation item 1");
    expect(document.body.textContent).not.toContain("Confirm source");
    await click(button("Link revision 0"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm.mock.calls[0][0]).toEqual({
      quotationId: QUOTATION.id,
      revisionNumber: 0,
    });
    expect(onConfirm.mock.calls[0][1]).toBeUndefined();
  });

  it("shows a server link refusal inline at step 2", async () => {
    const onConfirm = vi.fn(async () => {
      throw { message: "this quotation is closed; reopen it before ordering" };
    });
    await renderHarness({ mode: "link", onConfirm });
    await chooseQuotationAndRevision();
    await click(button("Link revision 0"));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.body.textContent).toContain("Step 2 of 2");
    expect(document.body.textContent).toContain("This quotation is closed");
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("disables a closed or fully bought revision at step 2", async () => {
    await renderHarness({
      mode: "link",
      loadRevisions: async () => [TWO_REVISIONS[1]],
      loadAvailability: async () => ({
        ...AVAILABILITY,
        revisionNumber: 0,
        allBought: true,
      }),
    });
    await click(
      button(`Quotation ${QUOTATION.quoteNumber}, ${QUOTATION.customerName}`)
    );
    await flush();
    await flush();
    expect(button("Revision 0").disabled).toBe(true);
    expect(button("Link revision 0").disabled).toBe(true);
    expect(document.body.textContent).toContain(
      "Every item on this revision is already bought"
    );
  });

  it("moves focus to the search field when it opens (#733)", async () => {
    await renderHarness();
    expect(document.activeElement).toBe(searchInput());
    expect(dialog().contains(document.activeElement)).toBe(true);
  });

  it("clears a typed search on the first Esc and closes on the second (#733)", async () => {
    await renderHarness();
    const input = searchInput();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      setter?.call(input, "pump");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(input.value).toBe("pump");

    await press("Escape");
    expect(input.value).toBe("");
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.activeElement).toBe(input);

    await press("Escape");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("restores focus to the opener when the dialog closes", async () => {
    await renderHarness({ initialOpen: false });
    const opener = button("Open selector");
    await click(opener);
    expect(document.activeElement).toBe(searchInput());

    await click(button("Cancel"));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("keeps focus inside the dialog after selecting a quotation", async () => {
    await renderHarness();
    await click(button(`Quotation ${QUOTATION.quoteNumber}, ${QUOTATION.customerName}`));

    expect(document.body.textContent).toContain("Step 2 of 2");
    // The clicked row is gone; the container must have taken focus rather
    // than leaving it on <body>, where Escape cannot reach the dialog.
    expect(document.activeElement).not.toBe(document.body);
    expect(dialog().contains(document.activeElement)).toBe(true);
  });

  it("closes on Escape after a quotation selection", async () => {
    await renderHarness();
    await click(button(`Quotation ${QUOTATION.quoteNumber}, ${QUOTATION.customerName}`));

    await press("Escape");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("keeps focus inside the dialog after choosing a revision", async () => {
    await renderHarness();
    await chooseQuotationAndRevision();

    expect(document.body.textContent).toContain("Step 2 of 2");
    expect(document.activeElement).not.toBe(document.body);
    expect(dialog().contains(document.activeElement)).toBe(true);

    await press("Escape");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("wraps Tab and Shift+Tab inside the dialog", async () => {
    await renderHarness({ loadPage: async () => page([QUOTATION, OTHER], 1, 2) });
    expect(document.activeElement).toBe(searchInput());

    // Back from the search field lands on the first stop (header Cancel).
    await press("Tab", true);
    expect(document.activeElement).toBe(button("Cancel"));

    // Shift+Tab from the first stop wraps to the last (Next page).
    await press("Tab", true);
    expect(document.activeElement).toBe(button("Next page"));

    // Forward from the last stop wraps back to the first.
    await press("Tab");
    expect(document.activeElement).toBe(button("Cancel"));
  });

  it("does not deliver a selection confirmed after Cancel", async () => {
    const validation = deferred<POSourceValidation>();
    const onConfirm = vi.fn();
    await renderHarness({
      validate: () => validation.promise,
      onConfirm,
    });
    await reachConfirmation();

    await click(button("Link revision 0"));
    expect(onConfirm).not.toHaveBeenCalled();
    // The busy Confirm button becomes disabled while it holds focus. Focus
    // must move back to the dialog rather than sit on a dead control.
    expect(document.activeElement).toBe(dialog());

    await click(button("Cancel"));
    expect(document.querySelector('[role="dialog"]')).toBeNull();

    await act(async () => {
      validation.resolve({ valid: true });
      await validation.promise;
    });
    await flush();

    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("does not deliver a stale selection after Cancel and reopen", async () => {
    const validation = deferred<POSourceValidation>();
    const onConfirm = vi.fn();
    await renderHarness({
      validate: () => validation.promise,
      onConfirm,
    });
    await reachConfirmation();

    await click(button("Link revision 0"));
    await click(button("Cancel"));
    await click(button("Open selector"));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();

    await act(async () => {
      validation.resolve({ valid: true });
      await validation.promise;
    });
    await flush();

    // The modal is open again, so "still open" alone would accept this
    // answer; only the request token can tell it belongs to the closed pass.
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("does not deliver a selection when the dialog closes externally while confirming", async () => {
    const validation = deferred<POSourceValidation>();
    const onConfirm = vi.fn();
    await renderHarness({
      validate: () => validation.promise,
      onConfirm,
    });
    await reachConfirmation();

    await click(button("Link revision 0"));
    await click(button("Close selector externally"));

    await act(async () => {
      validation.resolve({ valid: true });
      await validation.promise;
    });
    await flush();

    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("does not deliver a selection confirmed after unmount", async () => {
    const validation = deferred<POSourceValidation>();
    const onConfirm = vi.fn();
    await renderHarness({
      validate: () => validation.promise,
      onConfirm,
    });
    await reachConfirmation();

    await click(button("Link revision 0"));
    act(() => root.unmount());
    mounted = false;

    await act(async () => {
      validation.resolve({ valid: true });
      await validation.promise;
    });

    expect(onConfirm).not.toHaveBeenCalled();
  });

describe("POQuotationSelector repair mode (issue #475)", () => {
  it("asks the server to exempt the repaired record and never offers to open its draft", async () => {
    const queries: POSourceQuery[] = [];
    await renderHarness({
      mode: "repair",
      excludePOID: 21,
      loadPage: async (query) => {
        queries.push(query);
        return page([QUOTATION, DRAFT_ROW]);
      },
    });
    expect(queries[0]).toMatchObject({ page: 1, excludePOID: 21 });
    expect(document.body.textContent).toContain("Select the new quotation");
    expect(document.body.textContent).toContain("Step 1 of 2");
    // The draft row is a normal partial quotation now, and repair mode offers
    // no "Open draft" shortcut that would leave the saved record behind.
    expect(document.body.textContent).toContain("1 in draft");
    expect(document.querySelector('button[aria-label^="Open draft"]')).toBeNull();
  });

  it("keeps the ordinary entry wording when no repair mode is asked for", async () => {
    await renderHarness();
    expect(document.body.textContent).toContain("Select a quotation");
    expect(document.body.textContent).not.toContain("Select the new quotation");
  });
});

// Issue #603: the PO tutorial guides the practice row, the continue control and
// the confirm control as separate micro-steps, so each needs a stable anchor.
describe("POQuotationSelector tutorial anchors (issue #603)", () => {
  it("labels the practice row and the Link revision control for the guide", async () => {
    await renderHarness({ tutorial: true });
    expect(
      document.querySelector('[data-tutorial="tutorial-quotation-row"]')
    ).not.toBeNull();

    await chooseQuotationAndRevision();
    expect(
      document.querySelector('[data-tutorial="tutorial-selector-confirm"]')
    ).not.toBeNull();
    expect(
      document.querySelector('[data-tutorial="tutorial-selector-continue"]')
    ).toBeNull();
  });

  it("leaves ordinary selectors free of tutorial anchors", async () => {
    await renderHarness();
    await chooseQuotationAndRevision();
    expect(document.querySelector("[data-tutorial]")).toBeNull();
  });
});

});

// Issue #656: a closed quotation is visible but cannot be entered for a new
// order; an expired-unclosed one is a warning badge only, because its
// remainder is still Unsold and may be bought until an admin closes it.
describe("POQuotationSelector closure interaction (issue #656)", () => {
  it("does not enter a closed quotation from the entry path", async () => {
    await renderHarness({ loadPage: async () => page([CLOSED_ROW]) });
    await click(
      button(`Quotation ${CLOSED_ROW.quoteNumber}, ${CLOSED_ROW.customerName}`)
    );
    expect(document.body.textContent).toContain("Step 1 of 2");
    expect(document.body.textContent).toContain(
      "This quotation is closed. Reopen it before ordering."
    );
  });

  it("enters an expired-unclosed quotation and shows its badge", async () => {
    await renderHarness({ loadPage: async () => page([EXPIRED_ROW]) });
    const row = button(
      `Quotation ${EXPIRED_ROW.quoteNumber}, ${EXPIRED_ROW.customerName}`
    );
    expect(row.textContent).toContain("Expired (unclosed)");
    await click(row);
    expect(document.body.textContent).toContain("Step 2 of 2");
  });
});
