import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  ArchivedQuotation,
  ArchivedQuotationItem,
  ArchivedQuotationSubItem,
} from "../archive";
import { ToastProvider } from "../toast";
import { NoteCard } from "./NoteCard";
import {
  QuotationDetailHeader,
  QuotationDetailPage,
  type QuotationDetailHeaderProps,
} from "./QuotationDetailPage";

const mocks = vi.hoisted(() => ({
  getRevision: vi.fn(),
  getOccupancy: vi.fn(),
  getCatalogue: vi.fn(),
}));

vi.mock("@backend/backend/Quotation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/Quotation")>();
  return {
    ...actual,
    GetQuotationRevision: (...args: unknown[]) => mocks.getRevision(...args),
    GetPOSourceOccupancy: (...args: unknown[]) => mocks.getOccupancy(...args),
  };
});

vi.mock("@backend/backend/AdminAPI", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@backend/backend/AdminAPI")>();
  return {
    ...actual,
    GetCurrencyCatalogue: (...args: unknown[]) => mocks.getCatalogue(...args),
  };
});

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  document.body.innerHTML = "";
});

const QUOTATION = {
  QuoteNumber: "1502260001",
  RevisionNumber: 1,
  AvailableRevisions: [1, 0],
  Closed: false,
  ClosedAt: null,
  ClosedByName: "",
  ClosedReason: "",
  ValidUntil: null,
  ExpiredUnclosed: false,
  CustomerName: "PT. Infineon Technologies Batam",
  Subject: "Electrical installation",
} as ArchivedQuotation;

const noop = () => {};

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

function renderHeader(
  overrides: Partial<QuotationDetailHeaderProps> = {}
): string {
  return renderToString(
    <QuotationDetailHeader
      quotation={QUOTATION}
      activeRevision={1}
      revisionOptions={[{ value: 1, label: "Revision 01 (latest)" }]}
      onRevisionChange={noop}
      onBack={noop}
      onEdit={noop}
      purchaseOrder={null}
      purchaseOrderPending={false}
      purchaseOrderAllBought={false}
      onCreatePurchaseOrder={noop}
      onOpenPurchaseOrder={noop}
      {...overrides}
    />
  ).replace(/<!-- -->/g, "");
}

describe("QuotationDetailHeader from-this-Quotation action (issue #499)", () => {
  it("offers exactly Create PO from this Quotation when the Quotation is free", () => {
    const html = renderHeader();
    const action = buttonTagFor(html, "Create PO from this Quotation");
    expect(action).not.toContain(" disabled=");
    expect(html).toContain("Create PO from this Quotation");
    expect(html).not.toContain("Open PO draft");
    expect(html).not.toContain("View PO");
  });

  it("offers Create PO and Open PO draft while a draft exists and quantity remains", () => {
    const html = renderHeader({
      purchaseOrder: { id: 41, state: "draft" },
    });
    expect(buttonTagFor(html, "Open PO draft")).not.toContain(" disabled=");
    expect(buttonTagFor(html, "Create PO from this Quotation")).not.toContain(
      " disabled="
    );
    expect(html).not.toContain("View PO");
  });

  it("offers Create PO and View PO while a saved record leaves remaining quantity", () => {
    const html = renderHeader({
      purchaseOrder: { id: 41, state: "saved" },
    });
    expect(buttonTagFor(html, "View PO")).not.toContain(" disabled=");
    expect(buttonTagFor(html, "Create PO from this Quotation")).not.toContain(
      " disabled="
    );
    expect(html).not.toContain("Open PO draft");
  });

  it("keeps Create PO enabled with a calm Target met badge when every item is bought and valid", () => {
    const html = renderHeader({
      purchaseOrder: { id: 41, state: "saved" },
      purchaseOrderAllBought: true,
    });
    expect(html).toContain("Target met");
    expect(buttonTagFor(html, "Create PO from this Quotation")).not.toContain(
      " disabled="
    );
    expect(html).not.toContain("All bought — revise the quotation");
    expect(buttonTagFor(html, "View PO")).not.toContain(" disabled=");
  });

  it("disables creation until the occupancy answer arrives", () => {
    const html = renderHeader({ purchaseOrderPending: true });
    expect(buttonTagFor(html, "Create PO from this Quotation")).toContain(
      " disabled="
    );
  });

  it("disables creation while the displayed revision is being replaced", () => {
    const html = renderHeader({ revisionSwitching: true });
    expect(buttonTagFor(html, "Create PO from this Quotation")).toContain(
      " disabled="
    );
  });

  it("keeps the existing Edit action and quotation identity", () => {
    const html = renderHeader();
    expect(html).toContain("Edit revision 01");
    expect(html).toContain("1502260001");
    expect(html).toContain("PT. Infineon Technologies Batam");
    expect(html).toContain("Electrical installation");
  });

  it("enables Correct Rev for the latest open revision without purchase orders", () => {
    const html = renderHeader({
      quotation: {
        ...QUOTATION,
        CanCorrectSameRevision: true,
        SameRevisionCorrectionBlockedReason: "",
      },
      onCorrectQuotation: noop,
    });
    const action = buttonTagFor(html, "Correct Rev 01");
    expect(action).not.toContain(" disabled=");
    expect(html).toContain("Correct Rev 01");
    expect(html).toContain("Edit revision 01");
  });

  it("disables Correct Rev with the reason for closed, older, and referenced revisions", () => {
    const cases = [
      ["quotation_closed", "Reopen the quotation before correcting"],
      ["revision_not_latest", "Only the latest revision can be corrected"],
      [
        "revision_has_purchase_orders",
        "This revision is referenced by purchase orders; issue a new revision instead",
      ],
    ] as const;
    for (const [reason, copy] of cases) {
      const html = renderHeader({
        quotation: {
          ...QUOTATION,
          CanCorrectSameRevision: false,
          SameRevisionCorrectionBlockedReason: reason,
        },
      });
      const action = buttonTagFor(html, "Correct Rev 01");
      expect(action).toContain(" disabled=");
      expect(action).toContain(`title="${copy}"`);
    }
  });
});

const IDR_ENTRY = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before" as const,
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

function makeQuotation(
  overrides: Partial<ArchivedQuotation> = {}
): ArchivedQuotation {
  return {
    ID: 1,
    QuoteNumber: "1502260001",
    RevisionNumber: 0,
    CustomerName: "PT. Infineon Technologies Batam",
    CustomerCode: 4,
    CustomerAddress: "",
    RecipientName: "",
    RecipientAddress: "",
    Note: "",
    Subject: "Electrical installation",
    Currency: "IDR",
    CreatedAt: "",
    GrandTotal: 0,
    DisplayGrand: "",
    Incoterm: "EXW",
    ValidityDays: 30,
    PaymentTermDays: 90,
    DisplayLeadTime: "",
    LeadTimeYears: 0,
    LeadTimeMonths: 0,
    LeadTimeWeeks: 0,
    LeadTimeDays: 0,
    DiscountPercent: 0,
    TaxZone: "FTZ",
    TaxCategory: "",
    TaxType: "Goods",
    ServiceCategory: "",
    TaxRateBps: 0,
    OriginalSubtotal: 0,
    OriginalDiscount: 0,
    OriginalGrand: 0,
    MarginalizedSubtotal: 0,
    MarginalizedDiscount: 0,
    MarginalizedGrand: 0,
    PpnAmount: 0,
    DisplayPpn: "",
    TaxAmount: 0,
    MarginalizedAfterTax: 0,
    ProfitAmount: 0,
    NettProfit: 0,
    DisplayOriginalSubtotal: "",
    DisplayOriginalDiscount: "",
    DisplayOriginalGrand: "",
    DisplayMarginalizedSubtotal: "",
    DisplayMarginalizedDiscount: "",
    DisplayMarginalizedGrand: "",
    DisplayTax: "",
    DisplayMarginalizedAfterTax: "",
    DisplayProfit: "",
    DisplayNett: "",
    Items: [],
    HTMLSnapshot: "",
    AvailableRevisions: [1, 0],
    Closed: false,
    ClosedAt: null,
    ClosedByName: "",
    ClosedReason: "",
    ValidUntil: null,
    ExpiredUnclosed: false,
    ...overrides,
  };
}

function makeItem(
  overrides: Partial<ArchivedQuotationItem> = {}
): ArchivedQuotationItem {
  return {
    ItemNo: 1,
    Description: "Item",
    Qty: 1,
    UoM: "Unit",
    UnitPrice: 0,
    DisplayUnitPrice: "",
    MarginEnabled: false,
    MarginPercent: 0,
    MarginAmount: 0,
    DiscountEnabled: false,
    DiscountPercent: 0,
    ListUnitPrice: 0,
    DiscountAmount: 0,
    DisplayMarginAmount: "",
    OriginalTotal: 0,
    DisplayOriginalTotal: "",
    MarginalizedUnitPrice: 0,
    DisplayMarginalizedUnit: "",
    MarginalizedTotal: 0,
    DisplayMarginalizedTotal: "",
    Subs: [],
    ShowSubPrices: false,
    ...overrides,
  };
}

function makeSub(
  overrides: Partial<ArchivedQuotationSubItem> = {}
): ArchivedQuotationSubItem {
  return {
    SubNo: 1,
    Description: "Sub item",
    Details: [],
    Qty: 1,
    UoM: "Lot",
    OriginalUnitPrice: 0,
    DisplayOriginalUnit: "",
    DisplayOriginalTotal: "",
    MarginEnabled: false,
    MarginPercent: 0,
    MarginAmount: 0,
    DisplayMarginAmount: "",
    MarginalizedUnitPrice: 0,
    DisplayMarginalizedUnit: "",
    MarginalizedTotal: 0,
    DisplayMarginalizedTotal: "",
    DiscountEnabled: false,
    DiscountPercent: 0,
    ListUnitPrice: 0,
    DiscountAmount: 0,
    ...overrides,
  };
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function renderDetail(
  quotation: ArchivedQuotation
): Promise<{ container: HTMLElement; root: ReturnType<typeof createRoot> }> {
  mocks.getCatalogue.mockResolvedValue([IDR_ENTRY]);
  mocks.getOccupancy.mockResolvedValue({
    ActivePO: null,
    AllBought: false,
    Closed: false,
  });
  mocks.getRevision.mockResolvedValue(quotation);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <ToastProvider>
        <QuotationDetailPage
          quotationID={quotation.ID}
          revision={quotation.RevisionNumber}
          onBack={noop}
          onEdit={noop}
          onCreatePurchaseOrder={async () => {}}
          onOpenPurchaseOrder={noop}
          currency={IDR_ENTRY}
        />
      </ToastProvider>
    );
  });
  await flush();
  await flush();
  return { container, root };
}

describe("Quotation detail legacy discount (issue #652)", () => {
  it("shows a stored whole-order discount read-only on the revision", async () => {
    mocks.getCatalogue.mockResolvedValue([IDR_ENTRY]);
    mocks.getOccupancy.mockResolvedValue({ ActivePO: null });
    mocks.getRevision.mockResolvedValue(
      makeQuotation({
        DiscountPercent: 10,
        MarginalizedDiscount: 4100000,
        RevisionNumber: 0,
        AvailableRevisions: [0],
        Closed: false,
        ClosedAt: null,
        ClosedByName: "",
        ClosedReason: "",
        ValidUntil: null,
        ExpiredUnclosed: false,
      })
    );

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        <ToastProvider>
          <QuotationDetailPage
            quotationID={1}
            revision={0}
            onBack={noop}
            onEdit={noop}
            onCreatePurchaseOrder={async () => {}}
            onOpenPurchaseOrder={noop}
            currency={IDR_ENTRY}
          />
        </ToastProvider>
      );
    });
    await flush();
    await flush();

    expect(container.textContent).toContain("Discount 10% (on the price)");
    expect(
      container.querySelector(
        'input[aria-label*="quotation discount" i], input[aria-label*="whole-order" i]'
      )
    ).toBeNull();

    act(() => root.unmount());
  });
});

describe("Quotation detail note card (#535)", () => {
  it("renders the formatted note as customer-facing elements", () => {
    const html = renderToString(
      <NoteCard
        source={
          "Delivery is **ex-works**.\n- Two copies\n- One original\n\n1. Notify security\n2. Log the visit"
        }
      />
    ).replace(/<!-- -->/g, "");
    expect(html).toContain("Note");
    expect(html).toContain("<strong>ex-works</strong>");
    expect(html).toContain("<ul");
    expect(html).toContain("<li");
    expect(html).toContain("<ol");
    expect(html).toContain("Notify security");
    expect(html).not.toContain("**");
  });

  it("renders nothing for an empty or whitespace-only note", () => {
    expect(renderToString(<NoteCard source="" />)).toBe("");
    expect(renderToString(<NoteCard source={"  \n\t\n"} />)).toBe("");
  });

  it("switches the note with the displayed revision", async () => {
    mocks.getCatalogue.mockResolvedValue([IDR_ENTRY]);
    mocks.getOccupancy.mockResolvedValue({ ActivePO: null });
    mocks.getRevision.mockImplementation(
      async (_id: number, revision: number) =>
        revision === 1
          ? makeQuotation({
              RevisionNumber: 1,
              Note: "Revision two note",
              AvailableRevisions: [1, 0],
              Closed: false,
              ClosedAt: null,
              ClosedByName: "",
              ClosedReason: "",
              ValidUntil: null,
              ExpiredUnclosed: false,
            })
          : makeQuotation({
              RevisionNumber: 0,
              Note: "Revision one note",
              AvailableRevisions: [1, 0],
              Closed: false,
              ClosedAt: null,
              ClosedByName: "",
              ClosedReason: "",
              ValidUntil: null,
              ExpiredUnclosed: false,
            })
    );

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const render = (revision: number) => {
      act(() => {
        root.render(
          <ToastProvider>
            <QuotationDetailPage
              quotationID={1}
              revision={revision}
              onBack={noop}
              onEdit={noop}
              onCreatePurchaseOrder={async () => {}}
              onOpenPurchaseOrder={noop}
              currency={IDR_ENTRY}
            />
          </ToastProvider>
        );
      });
    };

    render(0);
    await flush();
    await flush();
    expect(container.textContent).toContain("Revision one note");
    expect(container.textContent).not.toContain("Revision two note");

    render(1);
    await flush();
    await flush();
    expect(container.textContent).toContain("Revision two note");
    expect(container.textContent).not.toContain("Revision one note");

    act(() => root.unmount());
  });
});

describe("QuotationDetailHeader closure and expiry (issue #656)", () => {
  const closed = {
    closed: true,
    closedAt: "2026-11-20T03:04:05Z",
    closedByName: "Closure Admin",
    closedReason: "customer cancelled the remainder",
    expiredUnclosed: false,
  };

  it("marks a closed quotation and disables Create PO with the reopen reason", () => {
    const html = renderHeader({ closure: closed });
    expect(html).toContain("Closed");
    expect(html).toContain("customer cancelled the remainder");
    expect(html).toContain("Closure Admin");
    expect(html).not.toContain("Create PO from this Quotation");
    const guidance = buttonTagFor(html, "Closed — reopen to order");
    expect(guidance).toContain(" disabled=");
    expect(html).not.toContain("All bought — revise the quotation");
  });

  it("marks an expired-unclosed quotation with its date, keeps Create PO enabled, and explains late acceptance", () => {
    const html = renderHeader({
      closure: {
        ...closed,
        closed: false,
        closedAt: null,
        closedByName: "",
        closedReason: "",
        expiredUnclosed: true,
        validUntil: "2026-01-01",
      },
    });
    expect(html).toContain("Expired 2026-01-01");
    expect(html).toContain(
      "Passed validity date (2026-01-01). Creating a PO will ask you to accept the late order."
    );
    const action = buttonTagFor(html, "Create PO from this Quotation");
    expect(action).not.toContain(" disabled=");
    expect(html).not.toContain("Expired — revise to order");
  });

  it("offers Close quotation to an admin on an open quotation", () => {
    const html = renderHeader({ isAdmin: true, onCloseQuotation: noop });
    expect(buttonTagFor(html, "Close quotation")).not.toContain(" disabled=");
    expect(html).not.toContain("Reopen quotation");
  });

  it("offers Reopen quotation to an admin on a closed quotation", () => {
    const html = renderHeader({
      isAdmin: true,
      closure: closed,
      onReopenQuotation: noop,
    });
    expect(buttonTagFor(html, "Reopen quotation")).not.toContain(" disabled=");
    expect(html).not.toContain("Close quotation<");
  });

  it("hides both closure actions from staff", () => {
    for (const closure of [closed, { ...closed, closed: false }]) {
      const html = renderHeader({ isAdmin: false, closure });
      expect(html).not.toContain("Close quotation<");
      expect(html).not.toContain("Reopen quotation");
    }
  });
});

describe("Quotation detail closure actions (issue #656)", () => {
  function typeReason(value: string) {
    const field = document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Close reason"]'
    );
    if (field === null) throw new Error("the close reason textarea is not rendered");
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value"
    )?.set;
    setter?.call(field, value);
    act(() => {
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  function clickButton(label: string) {
    const element = Array.from(document.querySelectorAll("button")).find(
      (candidate) =>
        candidate.getAttribute("aria-label") === label ||
        candidate.textContent?.trim() === label
    );
    if (element === undefined) throw new Error(`no button labelled "${label}"`);
    act(() => element.click());
  }

  it("closes through the dialog and keeps the displayed revision", async () => {
    mocks.getCatalogue.mockResolvedValue([IDR_ENTRY]);
    mocks.getOccupancy.mockResolvedValue({
      ActivePO: null,
      AllBought: false,
      Closed: false,
    });
    mocks.getRevision.mockResolvedValue(
      makeQuotation({ RevisionNumber: 0, AvailableRevisions: [1, 0] })
    );
    const onClose = vi.fn(async () =>
      makeQuotation({
        RevisionNumber: 1,
        AvailableRevisions: [1, 0],
        Closed: true,
        ClosedAt: "2026-11-20T03:04:05Z",
        ClosedByName: "Ada Admin",
        ClosedReason: "customer cancelled the remainder",
      })
    );

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        <ToastProvider>
          <QuotationDetailPage
            quotationID={1}
            revision={0}
            onBack={noop}
            onEdit={noop}
            onCreatePurchaseOrder={async () => {}}
            onOpenPurchaseOrder={noop}
            currency={IDR_ENTRY}
            isAdmin
            onCloseQuotation={onClose}
            onReopenQuotation={async () => makeQuotation()}
          />
        </ToastProvider>
      );
    });
    await flush();
    await flush();

    clickButton("Close quotation");
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    typeReason("customer cancelled the remainder");
    clickButton("Confirm close quotation");
    await flush();
    await flush();

    expect(onClose).toHaveBeenCalledWith(1, "customer cancelled the remainder");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).toContain("Closed");
    expect(container.textContent).toContain("customer cancelled the remainder");
    expect(container.textContent).toContain("Edit revision 00");
    expect(container.textContent).not.toContain("Edit revision 01");

    act(() => root.unmount());
  });

  it("keeps the dialog and the reason when the server refuses", async () => {
    mocks.getCatalogue.mockResolvedValue([IDR_ENTRY]);
    mocks.getOccupancy.mockResolvedValue({
      ActivePO: null,
      AllBought: false,
      Closed: false,
    });
    mocks.getRevision.mockResolvedValue(makeQuotation());
    const onClose = vi.fn(async () => {
      throw new Error("This quotation is already closed.");
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        <ToastProvider>
          <QuotationDetailPage
            quotationID={1}
            revision={0}
            onBack={noop}
            onEdit={noop}
            onCreatePurchaseOrder={async () => {}}
            onOpenPurchaseOrder={noop}
            currency={IDR_ENTRY}
            isAdmin
            onCloseQuotation={onClose}
            onReopenQuotation={async () => makeQuotation()}
          />
        </ToastProvider>
      );
    });
    await flush();
    await flush();

    clickButton("Close quotation");
    typeReason("customer cancelled");
    clickButton("Confirm close quotation");
    await flush();
    await flush();

    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(
      document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Close reason"]'
      )?.value
    ).toBe("customer cancelled");
    expect(document.body.textContent).toContain("This quotation is already closed.");

    act(() => root.unmount());
  });
});

describe("Quotation detail internal line economics and unified summary (#770)", () => {
  it("shows base unit cost, quantity cost, row discount, and signed net margin on a plain line", async () => {
    const { container, root } = await renderDetail(
      makeQuotation({
        Items: [
          makeItem({
            ItemNo: 1,
            Description: "Panel MCC 400A",
            Qty: 2,
            UoM: "Unit",
            UnitPrice: 25000000,
            DisplayUnitPrice: "25.000.000",
            MarginEnabled: true,
            MarginPercent: 20,
            ListUnitPrice: 30000000,
            DiscountEnabled: true,
            DiscountPercent: 5,
            MarginalizedUnitPrice: 28500000,
            DisplayMarginalizedUnit: "28.500.000",
            MarginalizedTotal: 57000000,
            DisplayMarginalizedTotal: "57.000.000",
            MarginAmount: 3500000,
          }),
        ],
      })
    );

    const headers = Array.from(
      container.querySelectorAll("table thead th")
    ).map((cell) => cell.textContent?.trim());
    expect(headers).toEqual([
      "No",
      "Description",
      "Qty",
      "Unit cost",
      "Unit after margin",
      "Total after margin",
    ]);

    const rows = container.querySelectorAll("table tbody tr");
    expect(rows).toHaveLength(1);
    const rowText = rows[0].textContent ?? "";
    expect(rowText).toContain("Rp25.000.000");
    expect(rowText).toContain("cost Rp50.000.000");
    expect(rowText).toContain("−5% off · was Rp30.000.000");
    expect(rowText).toContain("+20% · +Rp3.500.000");
    expect(rowText).toContain("Rp28.500.000");
    expect(rowText).toContain("Rp57.000.000");

    act(() => root.unmount());
  });

  it("shows a below-cost loss with a signed danger margin instead of No margin", async () => {
    const { container, root } = await renderDetail(
      makeQuotation({
        Items: [
          makeItem({
            ItemNo: 1,
            Description: "Discounted line",
            Qty: 1,
            UoM: "Unit",
            UnitPrice: 100000,
            DisplayUnitPrice: "100.000",
            DiscountEnabled: true,
            DiscountPercent: 10,
            ListUnitPrice: 100000,
            MarginalizedUnitPrice: 90000,
            DisplayMarginalizedUnit: "90.000",
            MarginalizedTotal: 90000,
            DisplayMarginalizedTotal: "90.000",
            MarginAmount: -10000,
          }),
        ],
      })
    );

    const row = container.querySelector("table tbody tr");
    expect(row?.textContent).toContain("−10% off · was Rp100.000");
    expect(row?.textContent).toContain("−Rp10.000");
    expect(row?.textContent).not.toContain("No margin");
    expect(row?.querySelector(".text-danger-700")).not.toBeNull();

    act(() => root.unmount());
  });

  it("shows package and nested sub-item base unit costs without a false No margin parent cue", async () => {
    const { container, root } = await renderDetail(
      makeQuotation({
        Items: [
          makeItem({
            ItemNo: 2,
            Description: "Instalasi kabel tray",
            Qty: 1,
            UoM: "Lot",
            UnitPrice: 40000000,
            DisplayUnitPrice: "40.000.000",
            ShowSubPrices: false,
            MarginalizedUnitPrice: 44200000,
            DisplayMarginalizedUnit: "44.200.000",
            MarginalizedTotal: 44200000,
            DisplayMarginalizedTotal: "44.200.000",
            Subs: [
              makeSub({
                SubNo: 1,
                Description: "Kabel power NYY",
                Details: ["Pulling jalur cable tray elevasi +4.2 m"],
                Qty: 120,
                UoM: "m",
                OriginalUnitPrice: 280000,
                DisplayOriginalUnit: "280.000",
                MarginEnabled: true,
                MarginPercent: 25,
                ListUnitPrice: 350000,
                DiscountEnabled: true,
                DiscountPercent: 10,
                MarginalizedUnitPrice: 315000,
                DisplayMarginalizedUnit: "315.000",
                MarginalizedTotal: 37800000,
                DisplayMarginalizedTotal: "37.800.000",
                MarginAmount: 35000,
                DiscountAmount: 4200000,
              }),
              makeSub({
                SubNo: 2,
                Description: "Testing megger",
                Qty: 1,
                UoM: "Lot",
                OriginalUnitPrice: 6400000,
                DisplayOriginalUnit: "6.400.000",
                ListUnitPrice: 6400000,
                MarginalizedUnitPrice: 6400000,
                DisplayMarginalizedUnit: "6.400.000",
                MarginalizedTotal: 6400000,
                DisplayMarginalizedTotal: "6.400.000",
              }),
            ],
          }),
        ],
      })
    );

    const rows = container.querySelectorAll("table tbody tr");
    expect(rows).toHaveLength(3);
    const parentText = rows[0].textContent ?? "";
    expect(parentText).toContain("PACKAGE · 2 SUB-ITEMS");
    expect(parentText).toContain("Prices rolled up on customer copy");
    expect(parentText).toContain("Rp40.000.000");
    expect(parentText).toContain("sum of 2 sub-items");
    expect(parentText).toContain("Rp44.200.000");
    expect(parentText).toContain("blended");
    expect(parentText).not.toContain("No margin");
    expect(parentText).toContain("−8% off · was Rp48.400.000");

    const firstSub = rows[1].textContent ?? "";
    expect(firstSub).toContain("2.1");
    expect(firstSub).toContain("Rp280.000");
    expect(firstSub).toContain("cost Rp33.600.000");
    expect(firstSub).toContain("Pulling jalur cable tray elevasi +4.2 m");
    expect(firstSub).toContain("−10% off · was Rp350.000");
    expect(firstSub).toContain("+25% · +Rp35.000");
    expect(firstSub).toContain("Rp37.800.000");

    const secondSub = rows[2].textContent ?? "";
    expect(secondSub).toContain("2.2");
    expect(secondSub).toContain("No margin");
    expect(secondSub).toContain("Rp6.400.000");

    const mobile = container.querySelector(".md\\:hidden");
    expect(mobile?.textContent).toContain("Sub-items");
    expect(mobile?.textContent).toContain("Unit cost");
    expect(mobile?.textContent).toContain("Unit after margin");
    expect(mobile?.textContent).toContain("Sub-item total");
    expect(mobile?.textContent).toContain("Rp280.000");

    act(() => root.unmount());
  });

  it("renders the unified economics summary with PPN as a positive customer tax", async () => {
    const { container, root } = await renderDetail(
      makeQuotation({
        OriginalGrand: 118000000,
        MarginalizedSubtotal: 134900000,
        MarginalizedDiscount: 0,
        MarginalizedGrand: 134900000,
        PpnAmount: 14839000,
        DisplayPpn: "14.839.000",
        TaxAmount: 0,
        MarginalizedAfterTax: 134900000,
        ProfitAmount: 16900000,
        NettProfit: 16900000,
      })
    );

    const text = container.textContent ?? "";
    expect(text).toContain("Original baseline");
    expect(text).toContain("Undiscounted supplier cost");
    expect(text).toContain("Customer total");
    expect(text).toContain("Incl. 11% PPN · before tax Rp134.900.000");
    expect(text).toContain("Nett profit");
    expect(text).toContain("12,5% of sell · excludes PPN");
    expect(text).toContain("Customer subtotal");
    expect(text).toContain("Grand total before tax");
    expect(text).toContain("PPN 11% (on the quotation)");
    expect(text).toContain("+Rp14.839.000");
    expect(text).toContain("Customer grand total (incl. PPN)");
    expect(text).toContain("Grand total after tax");
    expect(text).toContain("Rp149.739.000");
    expect(text).toContain("PPN is collected for the state");
    expect(text).not.toContain("Marginalized result");
    expect(text).not.toContain("Services tax, internal");
    expect(container.innerHTML).toContain("md:grid-cols-3");

    act(() => root.unmount());
  });

  it("renders PPH23 as an internal negative deduction with its own grand total label", async () => {
    const { container, root } = await renderDetail(
      makeQuotation({
        ServiceCategory: "NonConstruction",
        OriginalGrand: 68000000,
        MarginalizedSubtotal: 100000000,
        MarginalizedGrand: 100000000,
        PpnAmount: 0,
        TaxAmount: 2000000,
        DisplayTax: "2.000.000",
        MarginalizedAfterTax: 98000000,
        ProfitAmount: 32000000,
        NettProfit: 30000000,
      })
    );

    const text = container.textContent ?? "";
    expect(text).toContain("Services tax, internal: Non-construction 2% PPh23");
    expect(text).toContain("−Rp2.000.000");
    expect(text).toContain("Grand total after tax (internal)");
    expect(text).toContain("Rp98.000.000");
    expect(text).toContain("Profit before PPH23");
    expect(text).toContain("Rp32.000.000");
    expect(text).toContain("after PPH23");
    expect(text).not.toContain("PPN 11% (on the quotation)");
    expect(text).not.toContain("+Rp2.000.000");
    expect(text).toContain("PPH23 is deducted internally");
    expect(text).not.toContain("Customer grand total (incl. PPN)");

    act(() => root.unmount());
  });

  it("styles a negative nett profit as a signed loss", async () => {
    const { container, root } = await renderDetail(
      makeQuotation({
        OriginalGrand: 100000000,
        MarginalizedSubtotal: 90000000,
        MarginalizedGrand: 90000000,
        NettProfit: -10000000,
      })
    );

    const text = container.textContent ?? "";
    expect(text).toContain("Nett loss");
    expect(text).toContain("−Rp10.000.000");
    expect(text).toContain("−11,1% of sell");
    expect(container.querySelector(".text-danger-700")).not.toBeNull();
    expect(container.innerHTML).not.toContain("text-success-700");

    act(() => root.unmount());
  });
});

describe("Quotation detail same-revision correction", () => {
  function click(label: string, scope: ParentNode = document) {
    const element = Array.from(scope.querySelectorAll("button")).find(
      (candidate) =>
        candidate.getAttribute("aria-label") === label ||
        candidate.textContent?.trim() === label
    );
    if (element === undefined) throw new Error(`no button labelled "${label}"`);
    act(() => element.click());
  }

  function typeCorrectionReason(value: string) {
    const field = document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Correction reason"]'
    );
    if (field === null) throw new Error("the correction reason textarea is not rendered");
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value"
    )?.set;
    setter?.call(field, value);
    act(() => {
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  async function renderCorrectionPage(
    onCorrect: (quotation: ArchivedQuotation, reason: string) => Promise<void> | void
  ) {
    mocks.getCatalogue.mockResolvedValue([IDR_ENTRY]);
    mocks.getOccupancy.mockResolvedValue({ ActivePO: null, AllBought: false, Closed: false });
    mocks.getRevision.mockResolvedValue(
      makeQuotation({
        RevisionNumber: 0,
        AvailableRevisions: [0],
        IssuedAt: "2026-03-01",
        CanCorrectSameRevision: true,
        SameRevisionCorrectionBlockedReason: "",
      })
    );
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        <ToastProvider>
          <QuotationDetailPage
            quotationID={1}
            revision={0}
            onBack={noop}
            onEdit={noop}
            onCreatePurchaseOrder={async () => {}}
            onOpenPurchaseOrder={noop}
            currency={IDR_ENTRY}
            onCorrectQuotation={onCorrect}
          />
        </ToastProvider>
      );
    });
    await flush();
    await flush();
    return { container, root };
  }

  it("opens the confirmation dialog and calls back with the trimmed reason", async () => {
    const onCorrect = vi.fn(async () => {});
    const { root } = await renderCorrectionPage(onCorrect);

    click("Correct Rev 00");
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.body.textContent).toContain("Correct Revision 00 in place?");
    typeCorrectionReason("  Fix transposed unit price  ");
    click("Correct Rev 00", document.querySelector('[role="dialog"]')!);
    await flush();
    await flush();

    expect(onCorrect).toHaveBeenCalledTimes(1);
    expect(onCorrect).toHaveBeenCalledWith(
      expect.objectContaining({ ID: 1, RevisionNumber: 0 }),
      "Fix transposed unit price"
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    act(() => root.unmount());
  });

  it("keeps the dialog and reason when correction startup fails", async () => {
    const onCorrect = vi.fn(async () => {
      throw new Error("Only the latest revision can be corrected");
    });
    const { root } = await renderCorrectionPage(onCorrect);

    click("Correct Rev 00");
    typeCorrectionReason("fix it");
    click("Correct Rev 00", document.querySelector('[role="dialog"]')!);
    await flush();
    await flush();

    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.body.textContent).toContain("Only the latest revision can be corrected");
    expect(
      document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Correction reason"]'
      )?.value
    ).toBe("fix it");
    act(() => root.unmount());
  });
});
