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
  draftReceivedDate?: string;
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
  draftReceivedDate,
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
        draftReceivedDate={draftReceivedDate}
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

async function chooseQuotationAndRevision(): Promise<void> {
  await click(button(`Quotation ${QUOTATION.quoteNumber}, ${QUOTATION.customerName}`));
  await click(button("Revision 0"));
}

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
    const draft = button(
      `Quotation ${DRAFT_ROW.quoteNumber}, ${DRAFT_ROW.customerName}`
    );
    expect(draft.textContent).toContain("Open");
    expect(draft.textContent).not.toContain("Partial");
    expect(draft.textContent).toContain("1 in draft");
  });

  it.each(["entry", "repair", "link"] as const)(
    "lets %s mode select a valid Target met quotation",
    async (mode) => {
      await renderHarness({
        mode,
        loadPage: async () => page([ALL_BOUGHT_ROW]),
        loadRevisions: async () => [TWO_REVISIONS[1]],
        loadAvailability: async () => ({
          ...AVAILABILITY,
          revisionNumber: 0,
          allBought: true,
        }),
      });
      const row = button(
        `Quotation ${ALL_BOUGHT_ROW.quoteNumber}, ${ALL_BOUGHT_ROW.customerName}`
      );
      expect(row.disabled).toBe(false);
      expect(row.textContent).toContain("Target met");
      await click(row);
      await flush();
      expect(document.body.textContent).toContain("Step 2 of 2");
      expect(button("Link revision 0").disabled).toBe(false);
      expect(document.body.textContent).toContain(
        "Original target met — additional PO lines pre-fill with original quoted quantities and count as extra quantity."
      );
    }
  );

  it("links the chosen revision in two steps with no leaf checklist", async () => {
    const onConfirm = vi.fn();
    await renderHarness({ onConfirm });
    await chooseQuotationAndRevision();
    expect(document.body.textContent).toContain("Step 2 of 2");
    expect(document.body.textContent).not.toContain("Step 3");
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

  it("keeps an expired revision selectable at step 2 with a warning when draftReceivedDate is later than validUntil", async () => {
    await renderHarness({
      mode: "link",
      draftReceivedDate: "2026-01-15",
      loadRevisions: async () => [TWO_REVISIONS[1]],
      loadAvailability: async () => ({
        ...AVAILABILITY,
        revisionNumber: 0,
        validUntil: "2026-01-10",
        expiredUnclosed: true,
      }),
    });
    await click(
      button(`Quotation ${QUOTATION.quoteNumber}, ${QUOTATION.customerName}`)
    );
    await flush();
    await flush();
    expect(button("Revision 0").disabled).toBe(false);
    expect(button("Link revision 0").disabled).toBe(false);
    expect(document.body.textContent).toContain(
      "Validity date (2026-01-10) is earlier than this draft's received date (2026-01-15)."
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

    await press("Tab", true);
    expect(document.activeElement).toBe(button("Cancel"));

    await press("Tab", true);
    expect(document.activeElement).toBe(button("Next page"));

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
    expect(document.body.textContent).toContain("1 in draft");
    expect(document.querySelector('button[aria-label^="Open draft"]')).toBeNull();
  });

  it("keeps the ordinary entry wording when no repair mode is asked for", async () => {
    await renderHarness();
    expect(document.body.textContent).toContain("Select a quotation");
    expect(document.body.textContent).not.toContain("Select the new quotation");
  });
});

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

  it("allows an expired-unclosed quotation in entry mode with its date badge and non-blocking warning", async () => {
    await renderHarness({ loadPage: async () => page([EXPIRED_ROW]) });
    const row = button(
      `Quotation ${EXPIRED_ROW.quoteNumber}, ${EXPIRED_ROW.customerName}`
    );
    expect(row.disabled).toBe(false);
    expect(row.textContent).toContain("Expired 2026-01-01");
    expect(document.body.textContent).toContain(
      "Passed validity date (2026-01-01). You can still create a PO; you will accept past validity before linking."
    );
    await click(row);
    expect(document.body.textContent).toContain("Step 2 of 2");
  });

  it("allows linking an expired quotation when draftReceivedDate <= validUntil", async () => {
    const onConfirm = vi.fn();
    await renderHarness({
      mode: "link",
      draftReceivedDate: "2026-01-01",
      loadPage: async () => page([EXPIRED_ROW]),
      loadRevisions: async () => [TWO_REVISIONS[1]],
      loadAvailability: async () => ({
        ...AVAILABILITY,
        quotationId: EXPIRED_ROW.id,
        revisionNumber: 0,
        validUntil: "2026-01-01",
        expiredUnclosed: true,
      }),
      onConfirm,
    });
    const row = button(
      `Quotation ${EXPIRED_ROW.quoteNumber}, ${EXPIRED_ROW.customerName}`
    );
    expect(row.disabled).toBe(false);
    await click(row);
    await flush();
    expect(document.body.textContent).toContain("Step 2 of 2");
    expect(button("Link revision 0").disabled).toBe(false);
    await click(button("Link revision 0"));
    expect(onConfirm).toHaveBeenCalledWith({
      quotationId: EXPIRED_ROW.id,
      revisionNumber: 0,
    });
  });

  it("warns instead of blocking when linking an expired quotation with a later draft received date", async () => {
    await renderHarness({
      mode: "link",
      draftReceivedDate: "2026-01-02",
      loadPage: async () => page([EXPIRED_ROW]),
    });
    const warnedRow = button(
      `Quotation ${EXPIRED_ROW.quoteNumber}, ${EXPIRED_ROW.customerName}`
    );
    expect(warnedRow.disabled).toBe(false);
    expect(document.body.textContent).toContain(
      "Passed validity date (2026-01-01). You can still create a PO; you will accept past validity before linking."
    );
  });
});
