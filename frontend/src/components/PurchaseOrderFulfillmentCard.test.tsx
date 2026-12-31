import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrencyInfo } from "../format";
import { shortDate } from "../home";
import { addDaysIso } from "../poReportPage";
import type {
  PurchaseOrderFulfillmentItem,
  PurchaseOrderFulfillmentPage,
  PurchaseOrderFulfillmentQuery,
} from "../poFulfillment";
import { todayWIB } from "../workspaceSettings";
import {
  PurchaseOrderFulfillmentCard,
  type PurchaseOrderFulfillmentCardProps,
} from "./PurchaseOrderFulfillmentCard";

const IDR: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

const CATALOGUE = [IDR];

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => undefined;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function item(
  overrides: Partial<PurchaseOrderFulfillmentItem> = {}
): PurchaseOrderFulfillmentItem {
  return {
    quotationItemNo: 1,
    quotationSubNo: null,
    label: "1",
    description: "WIP rack",
    groupTitle: "",
    removed: false,
    quotedQuantityScaled: 50000,
    boughtQuantityScaled: 30000,
    unsoldQuantityScaled: 20000,
    expiredUnboughtQuantityScaled: 0,
    overBoughtQuantityScaled: 0,
    realizedAmountMinor: 60000,
    realizedMarginMinor: 30000,
    unsoldAmountMinor: 40000,
    unsoldMarginMinor: 20000,
    expiredUnboughtAmountMinor: 0,
    expiredUnboughtMarginMinor: 0,
    quantityExtraIncomeAmountMinor: 0,
    quantityExtraIncomeMarginMinor: 0,
    priceExtraIncomeMinor: 0,
    priceLossMinor: 0,
    closedLossAmountMinor: 0,
    closedLossMarginMinor: 0,
    purchaseOrders: [
      {
        id: 11,
        poNumber: "PO-657-1",
        state: "saved",
        receivedDate: "2026-03-10",
        allocatedQuantityScaled: 30000,
      },
    ],
    ...overrides,
  };
}

function page(
  overrides: Partial<PurchaseOrderFulfillmentPage> = {}
): PurchaseOrderFulfillmentPage {
  return {
    asOf: "2026-11-19",
    filter: {
      currency: "IDR",
      status: "all",
      search: "",
      page: 1,
      pageSize: 10,
    },
    quotations: [
      {
        quotationId: 7,
        quoteNumber: "1502260007",
        customerName: "PT. Infineon Technologies Batam",
        subject: "Control panel retrofit",
        currency: "IDR",
        latestRevision: 1,
        issuedAt: "2026-10-10",
        validUntil: "2026-11-09",
        status: "closed",
        items: [item()],
        extraExpenses: [
          {
            purchaseOrderId: 11,
            poNumber: "PO-657-1",
            lineNumber: 2,
            description: "Freight surcharge",
            quantityScaled: 20000,
            uom: "Lot",
            amountMinor: 1000000,
            groupTitle: "",
          },
        ],
      },
    ],
    page: 1,
    pageSize: 10,
    total: 1,
    totalPages: 1,
    ...overrides,
  };
}

function echoedPage(
  query: PurchaseOrderFulfillmentQuery,
  overrides: Partial<PurchaseOrderFulfillmentPage> = {}
): PurchaseOrderFulfillmentPage {
  return page({
    filter: { ...query },
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil((overrides.total ?? 1) / query.pageSize)),
    ...overrides,
  });
}

function props(
  overrides: Partial<PurchaseOrderFulfillmentCardProps> = {}
): PurchaseOrderFulfillmentCardProps {
  return {
    currency: "IDR",
    catalogue: CATALOGUE,
    load: vi.fn(async () => page()),
    ...overrides,
  };
}

async function render(
  overrides: Partial<PurchaseOrderFulfillmentCardProps> = {}
): Promise<PurchaseOrderFulfillmentCardProps> {
  const value = props(overrides);
  await act(async () => {
    root.render(<PurchaseOrderFulfillmentCard {...value} />);
  });
  await flush();
  return value;
}

async function rerender(
  value: PurchaseOrderFulfillmentCardProps
): Promise<void> {
  await act(async () => {
    root.render(<PurchaseOrderFulfillmentCard {...value} />);
  });
  await flush();
}

function card(): HTMLElement {
  const found = container.querySelector<HTMLElement>(
    "[data-purchase-order-fulfillment]"
  );
  if (found === null) throw new Error("no fulfillment card");
  return found;
}

function text(): string {
  return card().textContent ?? "";
}

function button(label: string): HTMLButtonElement {
  const found = buttonOrNull(label);
  if (found === null) throw new Error(`no button labelled ${label}`);
  return found;
}

function buttonOrNull(label: string): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`
  );
}

function toggleFor(quoteNumber = "1502260007"): HTMLButtonElement {
  const found = card().querySelector<HTMLButtonElement>(
    `[data-fulfillment-toggle="${quoteNumber}"]`
  );
  if (found === null) throw new Error(`no toggle for ${quoteNumber}`);
  return found;
}

async function expand(quoteNumber = "1502260007"): Promise<void> {
  await act(async () => {
    toggleFor(quoteNumber).click();
  });
  await flush();
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value"
  )?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

async function pressKey(
  element: HTMLElement,
  key: string
): Promise<void> {
  await act(async () => {
    element.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
    );
  });
}

async function chooseSelect(
  ariaLabel: string,
  optionLabel: string
): Promise<void> {
  const trigger = card().querySelector<HTMLButtonElement>(
    `button[aria-label="${ariaLabel}"]`
  );
  if (trigger === null) throw new Error(`no select labelled ${ariaLabel}`);
  await act(async () => {
    trigger.click();
  });
  const option = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[role="option"]')
  ).find((candidate) => candidate.textContent?.trim() === optionLabel);
  if (option === undefined) {
    throw new Error(`no option labelled ${optionLabel}`);
  }
  await act(async () => {
    option.click();
  });
  await flush();
}

function summary(quoteNumber = "1502260007"): HTMLElement {
  const found = card().querySelector<HTMLElement>(
    `[data-fulfillment-quotation="${quoteNumber}"]`
  );
  if (found === null) throw new Error(`no quotation ${quoteNumber}`);
  return found;
}

describe("PurchaseOrderFulfillmentCard", () => {
  it("renders the status, quantities, figures and contributing saved POs", async () => {
    await render();

    expect(card().querySelector("[data-fulfillment-status]")?.textContent).toBe(
      "Closed"
    );
    expect(text()).toContain("1502260007");
    expect(text()).toContain("PT. Infineon Technologies Batam");
    expect(card().querySelector("p[title^=\"No date filter\"]")).not.toBeNull();

    await expand();
    const row = card().querySelector<HTMLElement>("[data-fulfillment-item]");
    if (row === null) throw new Error("no item row");
    expect(
      row.querySelector('[data-fulfillment-quantity="quoted"]')?.textContent
    ).toBe("5");
    expect(
      row.querySelector('[data-fulfillment-quantity="bought"]')?.textContent
    ).toBe("3");
    expect(
      row.querySelector('[data-fulfillment-quantity="unsold"]')?.textContent
    ).toBe("2");
    expect(
      row.querySelector('[data-fulfillment-quantity="over-bought"]')
        ?.textContent
    ).toBe("0");

    const money = (name: string): string =>
      row.querySelector(`[data-fulfillment-money="${name}"]`)?.textContent ??
      "";
    expect(money("realized-amount")).toBe("Rp60.000");
    expect(money("realized-margin")).toBe("Rp30.000");
    expect(money("unsold-amount")).toBe("Rp40.000");
    expect(money("unsold-margin")).toBe("Rp20.000");
    expect(text()).toContain("PO-657-1");
  });

  it("renders one column header above the list and one shared grid on every summary row", async () => {
    const two = page({
      quotations: [
        page().quotations[0],
        {
          ...page().quotations[0],
          quotationId: 8,
          quoteNumber: "1502260008",
          customerName: "PT. Datalec Global Solution",
          status: "open",
        },
      ],
    });
    await render({ load: vi.fn(async () => two) });

    const header = card().querySelector<HTMLElement>(
      "[data-fulfillment-column-header]"
    );
    expect(header).not.toBeNull();
    expect(header?.getAttribute("aria-hidden")).toBe("true");
    expect(header?.className).not.toContain("sticky");
    expect(header?.className).toContain("@min-[70rem]:grid");
    expect(header?.className).toContain("@min-[70rem]:gap-x-4");
    expect(header?.className).toContain(
      "@min-[70rem]:grid-cols-[minmax(20rem,2fr)_minmax(10rem,1fr)_7rem_7rem_7rem_1.5rem_9rem]"
    );
    for (const label of [
      "Quotation",
      "Target & validity",
      "Realized",
      "Unsold / expired",
      "Closed loss",
    ]) {
      expect(header?.textContent).toContain(label);
    }
    expect(header?.textContent).not.toContain("Subject");
    const headerCells = Array.from(header?.children ?? []) as HTMLElement[];
    expect(headerCells.map((cell) => cell.textContent)).toEqual([
      "Quotation",
      "Target & validity",
      "Realized",
      "Unsold / expired",
      "Closed loss",
      "",
      "",
    ]);
    for (const index of [2, 3, 4]) {
      expect(headerCells[index].className).toContain("text-right");
    }

    const rows = Array.from(
      card().querySelectorAll<HTMLElement>("[data-fulfillment-quotation]")
    );
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const toggle = row.querySelector<HTMLButtonElement>(
        "[data-fulfillment-toggle]"
      );
      expect(toggle?.className).toContain("@min-[70rem]:gap-x-4");
      expect(toggle?.className).toContain(
        "@min-[70rem]:grid-cols-[minmax(20rem,2fr)_minmax(10rem,1fr)_7rem_7rem_7rem_1.5rem]"
      );
      const rowHeader = row.querySelector<HTMLElement>(
        "[data-fulfillment-row-header]"
      );
      expect(rowHeader?.className).toContain(
        "@min-[70rem]:grid-cols-[minmax(20rem,2fr)_minmax(10rem,1fr)_7rem_7rem_7rem_1.5rem_9rem]"
      );
      expect(rowHeader?.className).toContain("@min-[70rem]:gap-x-4");
    }
    expect(
      rows[0].querySelector("[data-fulfillment-closure-action]")
    ).toBeNull();

    const identity = summary()
      .querySelector<HTMLButtonElement>("[data-fulfillment-toggle]")
      ?.querySelector<HTMLElement>("[data-fulfillment-status]")
      ?.closest("span.col-span-5");
    expect(identity?.className).toContain("@min-[70rem]:col-start-1");
    const subject = summary().querySelector<HTMLElement>(
      "[data-fulfillment-subject]"
    );
    expect(subject?.className).toContain("@min-[70rem]:col-start-1");
    expect(subject?.className).toContain("@min-[70rem]:row-start-2");
    expect(subject?.getAttribute("title")).toBe("Control panel retrofit");
    const progress = summary().querySelector<HTMLElement>(
      "[data-fulfillment-target-summary]"
    );
    expect(progress?.className).toContain("@min-[70rem]:col-start-2");
    for (const [name, column] of [
      ["realized", "3"],
      ["unsold", "4"],
      ["closed-loss", "5"],
    ] as const) {
      const value = summary().querySelector<HTMLElement>(
        `[data-fulfillment-summary-money="${name}"]`
      );
      expect(value?.parentElement?.className).toContain(
        `@min-[70rem]:col-start-${column}`
      );
    }
  });

  it("hides per-row money captions visually at the grid breakpoint only", async () => {
    await render();
    for (const name of ["realized", "unsold", "closed-loss"]) {
      const value = summary().querySelector<HTMLElement>(
        `[data-fulfillment-summary-money="${name}"]`
      );
      const caption = value?.previousElementSibling as HTMLElement | null;
      expect(caption?.className).toContain("@min-[70rem]:sr-only");
      expect(caption?.textContent?.trim().length).toBeGreaterThan(0);
    }
  });

  it("keeps every column in place when a quotation has no subject", async () => {
    await render({
      load: vi.fn(async () =>
        page({
          quotations: [{ ...page().quotations[0], subject: "" }],
        })
      ),
    });
    const subject = summary().querySelector<HTMLElement>(
      "[data-fulfillment-subject]"
    );
    expect(subject?.textContent).toBe("");
    expect(
      summary()
        .querySelector<HTMLElement>("[data-fulfillment-target-summary]")
        ?.className
    ).toContain("@min-[70rem]:col-start-2");
  });

  it("lists extras separately (standalone and grouped) and never inside the item quantities", async () => {
    const extraPage = page({
      quotations: [
        {
          ...page().quotations[0],
          extraExpenses: [
            ...page().quotations[0].extraExpenses,
            {
              purchaseOrderId: 12,
              poNumber: "PO-657-2",
              lineNumber: 3,
              description: "Grouped surcharge",
              quantityScaled: 10000,
              uom: "Lot",
              amountMinor: 250000,
              groupTitle: "Delivered package",
            },
          ],
        },
      ],
    });
    await render({ load: vi.fn(async () => extraPage) });
    await expand();

    const extras = card().querySelectorAll<HTMLElement>(
      "[data-fulfillment-extra]"
    );
    expect(extras).toHaveLength(2);
    expect(extras[0].textContent).toContain("Freight surcharge");
    expect(extras[0].textContent).toContain("1.000.000");
    expect(extras[0].textContent).not.toContain("quoted");
    expect(extras[0].textContent).not.toContain("bought");
    expect(extras[1].textContent).toContain("Grouped surcharge");
    expect(extras[1].textContent).toContain("Delivered package");

    const row = card().querySelector<HTMLElement>("[data-fulfillment-item]");
    expect(row?.textContent).not.toContain("Freight surcharge");
    expect(row?.textContent).not.toContain("Grouped surcharge");
  });

  it("puts the aggregate title once above its children and adds no third priced line", async () => {
    const groupPage = page({
      quotations: [
        {
          ...page().quotations[0],
          status: "open",
          items: [
            item({ quotationItemNo: 1, label: "1", groupTitle: "Delivered package" }),
            item({
              quotationItemNo: 2,
              quotationSubNo: 3,
              label: "2.3",
              description: "Child two",
              groupTitle: "Delivered package",
            }),
          ],
        },
      ],
    });
    await render({ load: vi.fn(async () => groupPage) });
    await expand();

    expect(
      card().querySelectorAll("[data-fulfillment-group-title]").length
    ).toBe(1);
    expect(card().querySelectorAll("[data-fulfillment-item]").length).toBe(2);
    expect(
      card().querySelectorAll('[data-fulfillment-item][data-fulfillment-group]')
        .length
    ).toBe(2);
    expect(text()).toContain("Delivered package");

    const narrow = card().querySelector<HTMLElement>(
      "[data-fulfillment-narrow]"
    );
    if (narrow === null) throw new Error("no narrow fulfillment layout");
    expect(narrow.className).toContain("@min-[70rem]:hidden");
    expect(
      card().querySelector("[data-fulfillment-table]")?.parentElement?.className
    ).toContain("hidden @min-[70rem]:block");
    expect(card().querySelector(".overflow-x-auto")).toBeNull();

    const narrowItems = narrow.querySelectorAll<HTMLElement>(
      "[data-fulfillment-narrow-item]"
    );
    expect(narrowItems).toHaveLength(2);
    expect(
      narrow.querySelector("[data-fulfillment-narrow-group-title]")?.textContent
    ).toBe("Delivered package");
    const firstNarrow = narrowItems[0];
    for (const [name, value] of [
      ["quoted", "5"],
      ["bought", "3"],
      ["unsold", "2"],
      ["over-bought", "0"],
    ]) {
      expect(
        firstNarrow.querySelector(
          `[data-fulfillment-narrow-quantity="${name}"]`
        )?.textContent
      ).toBe(value);
    }
    expect(
      firstNarrow.querySelector(
        '[data-fulfillment-narrow-money="realized-amount"]'
      )?.textContent
    ).toBe("Rp60.000");
    expect(firstNarrow.textContent).toContain("10 Mar 2026");
  });

  it("gives every quotation table the same fixed column model and compact PO dates", async () => {
    const base = page();
    const secondQuotation = {
      ...base.quotations[0],
      quotationId: 8,
      quoteNumber: "1502260008",
      status: "open",
      items: [item({ quotationItemNo: 2, label: "2" })],
    };
    const twoQuotations = page({
      quotations: [base.quotations[0], secondQuotation],
    });
    await render({ load: vi.fn(async () => twoQuotations) });
    await expand("1502260007");
    await expand("1502260008");

    const tables = Array.from(
      card().querySelectorAll<HTMLTableElement>("[data-fulfillment-table]")
    );
    expect(tables).toHaveLength(2);
    const widths = [
      "5%",
      "13%",
      "6%",
      "6%",
      "6%",
      "6%",
      "14%",
      "14%",
      "16%",
      "14%",
    ];
    for (const table of tables) {
      expect(table.className).toContain("table-fixed");
      expect(table.className).toContain("w-full");
      const columns = Array.from(
        table.querySelectorAll<HTMLTableColElement>("colgroup col")
      );
      expect(columns.map((column) => column.style.width)).toEqual(widths);
    }

    const tableText = tables[0].textContent ?? "";
    expect(tableText).toContain("10 Mar 2026");
    expect(tableText).not.toContain("2026-03-10");
  });

  it("marks a removed leaf and shows zero quoted on it", async () => {
    const removedPage = page({
      quotations: [
        {
          ...page().quotations[0],
          items: [
            item({
              removed: true,
              quotedQuantityScaled: 0,
              boughtQuantityScaled: 30000,
              unsoldQuantityScaled: 0,
              overBoughtQuantityScaled: 0,
            }),
          ],
        },
      ],
    });
    await render({ load: vi.fn(async () => removedPage) });
    await expand();

    expect(text()).toContain("Removed");
    const row = card().querySelector<HTMLElement>("[data-fulfillment-item]");
    expect(
      row?.querySelector('[data-fulfillment-quantity="quoted"]')?.textContent
    ).toBe("0");
    expect(
      row?.querySelector('[data-fulfillment-quantity="over-bought"]')
        ?.textContent
    ).toBe("0");
  });

  it("shows closed loss and zero unsold on a closed quotation", async () => {
    const closedPage = page({
      quotations: [
        {
          ...page().quotations[0],
          items: [
            item({
              unsoldQuantityScaled: 0,
              unsoldAmountMinor: 0,
              unsoldMarginMinor: 0,
              closedLossAmountMinor: 40000,
              closedLossMarginMinor: 20000,
            }),
          ],
        },
      ],
    });
    await render({ load: vi.fn(async () => closedPage) });
    await expand();

    const row = card().querySelector<HTMLElement>("[data-fulfillment-item]");
    const money = (name: string): string =>
      row?.querySelector(`[data-fulfillment-money="${name}"]`)?.textContent ??
      "";
    expect(
      row?.querySelector('[data-fulfillment-quantity="unsold"]')?.textContent
    ).toBe("0");
    expect(money("unsold-amount")).toBe("Rp0");
    expect(money("closed-loss-amount")).toBe("−Rp40.000");
    expect(money("closed-loss-margin")).toBe("−Rp20.000");
  });

  it("shows expired unbought separately from active unsold and closed loss on an expired quotation (#764)", async () => {
    const expiredPage = page({
      quotations: [
        {
          ...page().quotations[0],
          status: "expired_unclosed",
          items: [
            item({
              unsoldQuantityScaled: 0,
              expiredUnboughtQuantityScaled: 20000,
              unsoldAmountMinor: 0,
              unsoldMarginMinor: 0,
              expiredUnboughtAmountMinor: 40000,
              expiredUnboughtMarginMinor: 20000,
              closedLossAmountMinor: 0,
              closedLossMarginMinor: 0,
            }),
          ],
        },
      ],
    });
    await render({
      load: vi.fn(async () => expiredPage),
      isAdmin: true,
      onCloseQuotation: vi.fn(async () => undefined),
    });

    expect(card().querySelector("[data-fulfillment-status]")?.textContent).toBe(
      "Expired"
    );
    expect(buttonOrNull("Close quotation 1502260007")).not.toBeNull();
    const rowSummary = summary();
    expect(rowSummary.textContent).toContain("Expired unbought");
    expect(
      rowSummary.querySelector('[data-fulfillment-summary-money="expired-unbought"]')
        ?.textContent
    ).toBe("Rp40.000");
    expect(
      rowSummary.querySelector('[data-fulfillment-summary-money="unsold"]')
    ).toBeNull();
    expect(
      rowSummary.querySelector('[data-fulfillment-summary-money="closed-loss"]')
        ?.textContent
    ).toBe("Rp0");

    await expand();
    const table = card().querySelector<HTMLElement>("[data-fulfillment-table]")!;
    expect(table.textContent).toContain("Expired unbought");
    expect(table.textContent).not.toContain("Unsold value");
    const row = card().querySelector<HTMLElement>("[data-fulfillment-item]")!;
    expect(
      row.querySelector('[data-fulfillment-quantity="expired-unbought"]')
        ?.textContent
    ).toBe("2");
    expect(
      row.querySelector('[data-fulfillment-quantity="unsold"]')
    ).toBeNull();
    expect(
      row.querySelector('[data-fulfillment-money="expired-unbought-amount"]')
        ?.textContent
    ).toBe("Rp40.000");
    expect(
      row.querySelector('[data-fulfillment-money="expired-unbought-margin"]')
        ?.textContent
    ).toBe("Rp20.000");
    expect(
      row.querySelector('[data-fulfillment-money="closed-loss-amount"]')
    ).toBeNull();

    const narrow = card().querySelector<HTMLElement>("[data-fulfillment-narrow]")!;
    expect(narrow.textContent).toContain("Expired unbought");
    expect(narrow.textContent).not.toContain("Unsold value");
    expect(
      narrow.querySelector('[data-fulfillment-narrow-quantity="expired-unbought"]')
        ?.textContent
    ).toBe("2");
    expect(
      narrow.querySelector('[data-fulfillment-narrow-money="expired-unbought-amount"]')
        ?.textContent
    ).toBe("Rp40.000");
    expect(
      narrow.querySelector('[data-fulfillment-narrow-money="closed-loss-amount"]')
    ).toBeNull();
  });

  it("never renders a supplier unit cost or the word supplier", async () => {
    await render();
    await expand();
    expect(text().toLowerCase()).not.toContain("supplier");
    expect(text().toLowerCase()).not.toContain("unit cost");
    expect(text().toLowerCase()).not.toContain("cost/unit");
    expect(text().toLowerCase()).not.toContain("cost unit");
  });

  it("sends the status, trimmed search and explicit 10-row page the server expects through shared controls", async () => {
    const load = vi.fn(async (query: PurchaseOrderFulfillmentQuery) =>
      echoedPage(query)
    );
    await render({ load });

    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0][0]).toEqual({
      currency: "IDR",
      status: "all",
      search: "",
      page: 1,
      pageSize: 10,
    });

    expect(card().querySelector("select")).toBeNull();
    const search = card().querySelector<HTMLInputElement>(
      'input[aria-label="Search quotations"]'
    );
    if (search === null) throw new Error("no search input");
    expect(search.placeholder).toBe("Quote, customer, item, PO");

    await chooseSelect("Fulfillment status", "Closed");
    expect(load.mock.calls[1][0]).toMatchObject({
      status: "closed",
      page: 1,
      pageSize: 10,
    });

    await act(async () => {
      setInputValue(search, "  infineon  ");
    });
    await pressKey(search, "Enter");
    await flush();
    expect(load.mock.calls[2][0]).toMatchObject({
      search: "infineon",
      page: 1,
      pageSize: 10,
    });
  });

  it("pages 10 at a time with honest counts and one shared pager below the rows", async () => {
    const load = vi.fn(async (query: PurchaseOrderFulfillmentQuery) =>
      echoedPage(query, { total: 134 })
    );
    await render({ load });

    expect(load.mock.calls[0][0]).toMatchObject({ page: 1, pageSize: 10 });
    const pagers = Array.from(card().querySelectorAll<HTMLElement>("[data-pager]"));
    expect(pagers).toHaveLength(1);
    expect(pagers[0].textContent).toContain("Showing 1–10 of 134 quotations");
    expect(
      card().querySelector("[data-fulfillment-toolbar]")?.textContent ?? ""
    ).not.toContain("Rows per page");
    expect(text()).toContain("…");

    const next = card().querySelector<HTMLButtonElement>(
      '[data-pager] button[aria-label="Next page"]'
    );
    if (next === null) throw new Error("no top next control");
    await act(async () => {
      next.click();
    });
    await flush();
    expect(load.mock.calls[1][0]).toMatchObject({ page: 2, pageSize: 10 });
    expect(text()).toContain("Showing 11–20 of 134");

    const page14 = card().querySelector<HTMLButtonElement>(
      '[data-pager] button[aria-label="Page 14"]'
    );
    if (page14 === null) throw new Error("no page 14 control");
    await act(async () => {
      page14.click();
    });
    await flush();
    expect(load.mock.calls[2][0]).toMatchObject({ page: 14, pageSize: 10 });
    expect(text()).toContain("Showing 131–134 of 134");

    const previous = card().querySelector<HTMLButtonElement>(
      '[data-pager] button[aria-label="Previous page"]'
    );
    if (previous === null) throw new Error("no bottom previous control");
    await act(async () => {
      previous.click();
    });
    await flush();
    expect(load.mock.calls[3][0]).toMatchObject({ page: 13, pageSize: 10 });
  });

  it("clears the old figures when a mutation refreshes and shows the new ones", async () => {
    const first = page();
    let releaseSecond: ((value: PurchaseOrderFulfillmentPage) => void) | null =
      null;
    const load = vi
      .fn<(query: PurchaseOrderFulfillmentQuery) => Promise<PurchaseOrderFulfillmentPage>>()
      .mockResolvedValueOnce(first)
      .mockImplementationOnce(
        () =>
          new Promise<PurchaseOrderFulfillmentPage>((resolve) => {
            releaseSecond = resolve;
          })
      );

    const value = props({ load, mutationEpoch: 0 });
    await act(async () => {
      root.render(<PurchaseOrderFulfillmentCard {...value} />);
    });
    await flush();
    expect(text()).toContain("Rp60.000");

    await act(async () => {
      root.render(<PurchaseOrderFulfillmentCard {...value} mutationEpoch={1} />);
    });
    await flush();
    expect(text()).not.toContain("Rp60.000");
    expect(text()).toContain("Loading fulfillment");

    const refreshed = page({
      quotations: [
        {
          ...page().quotations[0],
          items: [item({ realizedAmountMinor: 80000, realizedMarginMinor: 40000 })],
        },
      ],
    });
    await act(async () => {
      releaseSecond?.(refreshed);
    });
    await flush();
    expect(text()).toContain("Rp80.000");
    expect(text()).not.toContain("Rp60.000");
  });

  it("shows the admin close and reopen actions, and nothing to staff (#648)", async () => {
    const open = page({
      quotations: [{ ...page().quotations[0], status: "open" }],
    });
    const closeQuotation = vi.fn(async () => undefined);
    const reopenQuotation = vi.fn(async () => undefined);

    await render({
      load: vi.fn(async () => open),
      isAdmin: true,
      onCloseQuotation: closeQuotation,
      onReopenQuotation: reopenQuotation,
    });
    expect(buttonOrNull("Close quotation 1502260007")).not.toBeNull();
    expect(buttonOrNull("Reopen quotation 1502260007")).toBeNull();

    const closed = page();
    await render({
      load: vi.fn(async () => closed),
      isAdmin: true,
      onCloseQuotation: closeQuotation,
      onReopenQuotation: reopenQuotation,
    });
    expect(buttonOrNull("Reopen quotation 1502260007")).not.toBeNull();
    expect(buttonOrNull("Close quotation 1502260007")).toBeNull();

    await render({
      load: vi.fn(async () => open),
      isAdmin: false,
      onCloseQuotation: closeQuotation,
      onReopenQuotation: reopenQuotation,
    });
    expect(buttonOrNull("Close quotation 1502260007")).toBeNull();
    expect(buttonOrNull("Reopen quotation 1502260007")).toBeNull();
  });

  it("closes with the typed reason, and keeps the dialog open on a refusal (#648)", async () => {
    const open = page({
      quotations: [{ ...page().quotations[0], status: "open" }],
    });
    const closeQuotation = vi
      .fn<(id: number, reason: string) => Promise<unknown>>()
      .mockRejectedValueOnce(new Error("quotation_close_forbidden"));
    await render({
      load: vi.fn(async () => open),
      isAdmin: true,
      onCloseQuotation: closeQuotation,
      onReopenQuotation: vi.fn(async () => undefined),
    });

    await act(async () => {
      button("Close quotation 1502260007").click();
    });
    const reason = document.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="Close reason"]'
    );
    if (reason === null) throw new Error("no close reason field");
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value"
      )?.set;
      setter?.call(reason, "Customer cancelled the remainder");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      button("Confirm close quotation").click();
    });
    await flush();

    expect(closeQuotation).toHaveBeenCalledTimes(1);
    expect(closeQuotation).toHaveBeenCalledWith(
      7,
      "Customer cancelled the remainder"
    );
    expect(document.body.textContent).toContain("quotation_close_forbidden");
    expect(
      document.querySelector<HTMLTextAreaElement>(
        'textarea[aria-label="Close reason"]'
      )?.value
    ).toBe("Customer cancelled the remainder");

    closeQuotation.mockResolvedValueOnce(undefined);
    await act(async () => {
      button("Confirm close quotation").click();
    });
    await flush();
    expect(closeQuotation).toHaveBeenCalledTimes(2);
    expect(document.querySelector('textarea[aria-label="Close reason"]')).toBeNull();
  });

  it("reopens a closed quotation through the binding (#648)", async () => {
    const reopenQuotation = vi.fn(async () => undefined);
    await render({
      isAdmin: true,
      onCloseQuotation: vi.fn(async () => undefined),
      onReopenQuotation: reopenQuotation,
    });

    await act(async () => {
      button("Reopen quotation 1502260007").click();
    });
    await flush();

    expect(reopenQuotation).toHaveBeenCalledTimes(1);
    expect(reopenQuotation).toHaveBeenCalledWith(7);
  });

  it("surfaces an error with a retry, and never invents figures", async () => {
    const load = vi
      .fn<(query: PurchaseOrderFulfillmentQuery) => Promise<PurchaseOrderFulfillmentPage>>()
      .mockRejectedValueOnce(new Error("the API is unreachable"))
      .mockResolvedValueOnce(page());
    await render({ load });

    expect(text()).toContain("the API is unreachable");
    expect(text()).not.toContain("Rp60.000");

    await act(async () => {
      card()
        .querySelector<HTMLButtonElement>('button[aria-label="Retry fulfillment"]')
        ?.click();
    });
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(text()).toContain("Rp60.000");
  });

  it("does not read while the Reports page is hidden, and reads on activation", async () => {
    const load = vi.fn(async () => page());
    await render({ load, active: false });
    expect(load).not.toHaveBeenCalled();
    expect(text()).toContain("Loading fulfillment");

    await rerender({ ...props({ load, active: true }) });
    expect(load).toHaveBeenCalledTimes(1);
    expect(text()).toContain("1502260007");
  });

  it("states the empty result", async () => {
    await render({
      load: vi.fn(async (query) =>
        echoedPage(query, { quotations: [], total: 0, totalPages: 1 })
      ),
    });
    expect(text()).toContain("No quotations to show");
  });

  it("sends the explicit default page size, offers 10/25/50, and resets to page 1 on size change", async () => {
    const load = vi.fn(async (query: PurchaseOrderFulfillmentQuery) =>
      echoedPage(query, { total: 90, totalPages: 9 })
    );
    await render({ load });
    expect(load.mock.calls[0][0]).toMatchObject({ page: 1, pageSize: 10 });

    const trigger = card().querySelector<HTMLButtonElement>(
      'button[aria-label="Rows per page"]'
    );
    if (trigger === null) throw new Error("no page size control");
    expect(trigger.textContent).toContain("10");
    await act(async () => {
      trigger.click();
    });
    expect(
      Array.from(document.querySelectorAll('[role="option"]')).map((option) =>
        option.textContent?.trim()
      )
    ).toEqual(["10", "25", "50"]);
    await act(async () => {
      trigger.click();
    });

    const next = card().querySelector<HTMLButtonElement>(
      '[data-pager] button[aria-label="Next page"]'
    );
    if (next === null) throw new Error("no next control");
    await act(async () => {
      next.click();
    });
    await flush();
    expect(load.mock.calls[1][0]).toMatchObject({ page: 2, pageSize: 10 });

    await chooseSelect("Rows per page", "25");
    expect(load.mock.calls[2][0]).toMatchObject({ page: 1, pageSize: 25 });
  });

  it("collapses rows by default and toggles them with click, Enter and Space", async () => {
    await render();
    const initialToggle = toggleFor();
    expect(initialToggle.getAttribute("aria-expanded")).toBe("false");
    const panelId = initialToggle.getAttribute("aria-controls");
    expect(panelId).toBeTruthy();
    const panel =
      panelId === null
        ? null
        : card().querySelector<HTMLElement>(`#${panelId}`);
    if (panel === null) throw new Error("aria-controls points nowhere");
    expect(panel.hidden).toBe(true);
    expect(card().querySelector("[data-fulfillment-item]")).toBeNull();
    expect(initialToggle.textContent).toContain("1502260007");
    expect(initialToggle.textContent).toContain("PT. Infineon Technologies Batam");

    await act(async () => {
      toggleFor().click();
    });
    expect(toggleFor().getAttribute("aria-expanded")).toBe("true");
    expect(card().querySelector("[data-fulfillment-item]")).not.toBeNull();
    expect(card().querySelector<HTMLElement>(`#${panelId}`)?.hidden).toBe(false);

    await pressKey(toggleFor(), "Enter");
    expect(toggleFor().getAttribute("aria-expanded")).toBe("false");
    expect(card().querySelector("[data-fulfillment-item]")).toBeNull();

    await pressKey(toggleFor(), " ");
    expect(toggleFor().getAttribute("aria-expanded")).toBe("true");
    expect(card().querySelector("[data-fulfillment-item]")).not.toBeNull();
  });

  it("debounces search for 300ms and submits immediately on Enter without a second read", async () => {
    const load = vi.fn(async (query: PurchaseOrderFulfillmentQuery) =>
      echoedPage(query)
    );
    await render({ load });
    vi.useFakeTimers();
    const search = card().querySelector<HTMLInputElement>(
      'input[aria-label="Search quotations"]'
    );
    if (search === null) throw new Error("no search input");

    await act(async () => {
      setInputValue(search, "  infineon  ");
    });
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(299);
      await Promise.resolve();
    });
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(load).toHaveBeenCalledTimes(2);
    expect(load.mock.calls[1][0]).toMatchObject({
      search: "infineon",
      page: 1,
      pageSize: 10,
    });

    await act(async () => {
      setInputValue(search, "batam");
    });
    await pressKey(search, "Enter");
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(load).toHaveBeenCalledTimes(3);
    expect(load.mock.calls[2][0]).toMatchObject({
      search: "batam",
      page: 1,
    });
    await act(async () => {
      vi.advanceTimersByTime(400);
      await Promise.resolve();
    });
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("clears the search draft and applied search, cancelling any pending debounce", async () => {
    const load = vi.fn(async (query: PurchaseOrderFulfillmentQuery) =>
      echoedPage(query)
    );
    await render({ load });
    const search = card().querySelector<HTMLInputElement>(
      'input[aria-label="Search quotations"]'
    );
    if (search === null) throw new Error("no search input");

    await act(async () => {
      setInputValue(search, "infineon");
    });
    let clear = card().querySelector<HTMLButtonElement>(
      'button[aria-label="Clear search"]'
    );
    if (clear === null) throw new Error("no clear search button");
    await act(async () => {
      clear?.click();
    });
    expect(search.value).toBe("");
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });
    expect(load).toHaveBeenCalledTimes(1);

    await act(async () => {
      setInputValue(search, "infineon");
    });
    await pressKey(search, "Enter");
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(load.mock.calls[1][0]).toMatchObject({ search: "infineon", page: 1 });

    clear = card().querySelector<HTMLButtonElement>(
      'button[aria-label="Clear search"]'
    );
    if (clear === null) throw new Error("no clear search button after search");
    await act(async () => {
      clear?.click();
    });
    await flush();
    expect(search.value).toBe("");
    expect(load.mock.calls[2][0]).toMatchObject({
      search: "",
      page: 1,
      status: "all",
    });
  });

  it("shows a search-specific empty state with a Clear search action", async () => {
    const load = vi.fn(async (query: PurchaseOrderFulfillmentQuery) =>
      query.search === ""
        ? echoedPage(query)
        : echoedPage(query, { quotations: [], total: 0, totalPages: 1 })
    );
    await render({ load });
    const search = card().querySelector<HTMLInputElement>(
      'input[aria-label="Search quotations"]'
    );
    if (search === null) throw new Error("no search input");
    await act(async () => {
      setInputValue(search, "infineon");
    });
    await pressKey(search, "Enter");
    await flush();

    const empty = card().querySelector<HTMLElement>(
      '[data-fulfillment-empty="search"]'
    );
    if (empty === null) throw new Error("no search empty state");
    expect(empty.textContent).toContain("No quotations match “infineon”.");
    expect(text()).not.toContain("match these filters");
    const clear = Array.from(empty.querySelectorAll("button")).find(
      (candidate) => candidate.textContent?.trim() === "Clear search"
    );
    if (clear === undefined) throw new Error("no Clear search action");
    await act(async () => {
      clear.click();
    });
    await flush();
    expect(search.value).toBe("");
    expect(load.mock.calls[load.mock.calls.length - 1][0]).toMatchObject({
      search: "",
      page: 1,
    });
    expect(card().querySelector('[data-fulfillment-empty="search"]')).toBeNull();
    expect(text()).toContain("1502260007");
  });

  it("shows a distinct status empty state that is not a search miss", async () => {
    const load = vi.fn(async (query: PurchaseOrderFulfillmentQuery) =>
      query.status === "closed"
        ? echoedPage(query, { quotations: [], total: 0, totalPages: 1 })
        : echoedPage(query)
    );
    await render({ load });
    await chooseSelect("Fulfillment status", "Closed");

    const empty = card().querySelector<HTMLElement>(
      '[data-fulfillment-empty="status"]'
    );
    if (empty === null) throw new Error("no status empty state");
    expect(empty.textContent).toContain("No quotations match these filters.");
    expect(text()).not.toContain("No quotations match “");
    expect(text()).not.toContain("past the last page");
  });

  it("Clear filters resets the status and keeps the search text (#733)", async () => {
    const load = vi.fn(async (query: PurchaseOrderFulfillmentQuery) =>
      query.status === "closed"
        ? echoedPage(query, { quotations: [], total: 0, totalPages: 1 })
        : echoedPage(query)
    );
    await render({ load });
    const search = card().querySelector<HTMLInputElement>(
      'input[aria-label="Search quotations"]'
    );
    if (search === null) throw new Error("no search input");
    await act(async () => {
      setInputValue(search, "infineon");
    });
    await pressKey(search, "Enter");
    await flush();
    await chooseSelect("Fulfillment status", "Closed");
    const clear = Array.from(
      card().querySelectorAll<HTMLButtonElement>("[data-search-empty] button")
    ).find((button) => button.textContent?.trim() === "Clear filters");
    if (clear === undefined) throw new Error("no Clear filters action");
    await act(async () => {
      clear.click();
    });
    await flush();
    expect(load.mock.calls[load.mock.calls.length - 1][0]).toMatchObject({
      status: "all",
      search: "infineon",
      page: 1,
    });
    expect(search.value).toBe("infineon");
  });

  it("distinguishes a page past the last page and offers the clamped page", async () => {
    const load = vi.fn(async (query: PurchaseOrderFulfillmentQuery) =>
      query.page === 9
        ? echoedPage(query, { quotations: [], total: 25, totalPages: 3 })
        : echoedPage(query, { total: 90, totalPages: 9 })
    );
    await render({ load });
    const page9 = card().querySelector<HTMLButtonElement>(
      'button[aria-label="Page 9"]'
    );
    if (page9 === null) throw new Error("no page 9 control");
    await act(async () => {
      page9.click();
    });
    await flush();
    expect(load.mock.calls[1][0]).toMatchObject({ page: 9, pageSize: 10 });

    const empty = card().querySelector<HTMLElement>(
      '[data-fulfillment-empty="page-out-of-range"]'
    );
    if (empty === null) throw new Error("no out-of-range empty state");
    expect(empty.textContent).toContain(
      "Page 9 is past the last page — Go to page 3"
    );
    expect(text()).not.toContain("No quotations in this status");
    expect(text()).not.toContain("No quotations match");

    const go = Array.from(empty.querySelectorAll("button")).find((candidate) =>
      candidate.textContent?.includes("Go to page 3")
    );
    if (go === undefined) throw new Error("no Go to page 3 action");
    await act(async () => {
      go.click();
    });
    await flush();
    expect(load.mock.calls[2][0]).toMatchObject({ page: 3, pageSize: 10 });
    expect(
      card().querySelector('[data-fulfillment-empty="page-out-of-range"]')
    ).toBeNull();
    expect(text()).toContain("1502260007");
  });

  it("renders the collapsed summary with leaf count, progress, money totals and token highlights", async () => {
    const summaryQuotation = {
      ...page().quotations[0],
      subject: "Rack enclosure retrofit",
      status: "open",
      items: [
        item({
          quotationItemNo: 1,
          label: "1",
          quotedQuantityScaled: 30000,
          boughtQuantityScaled: 30000,
          unsoldQuantityScaled: 0,
          realizedAmountMinor: 100000,
          unsoldAmountMinor: 0,
          closedLossAmountMinor: 0,
        }),
        item({
          quotationItemNo: 2,
          label: "2",
          quotedQuantityScaled: 20000,
          boughtQuantityScaled: 20000,
          unsoldQuantityScaled: 0,
          realizedAmountMinor: 50000,
          unsoldAmountMinor: 0,
          closedLossAmountMinor: 0,
        }),
        item({
          quotationItemNo: 3,
          label: "3",
          quotedQuantityScaled: 10000,
          boughtQuantityScaled: 10000,
          unsoldQuantityScaled: 0,
          realizedAmountMinor: 25000,
          unsoldAmountMinor: 0,
          closedLossAmountMinor: 0,
        }),
        item({
          quotationItemNo: 4,
          label: "4",
          description: "Partial leaf",
          quotedQuantityScaled: 40000,
          boughtQuantityScaled: 10000,
          unsoldQuantityScaled: 30000,
          realizedAmountMinor: 0,
          unsoldAmountMinor: 80000,
          closedLossAmountMinor: 0,
        }),
        item({
          quotationItemNo: 5,
          label: "5",
          description: "Closed remainder leaf",
          quotedQuantityScaled: 10000,
          boughtQuantityScaled: 0,
          unsoldQuantityScaled: 0,
          realizedAmountMinor: 0,
          unsoldAmountMinor: 0,
          closedLossAmountMinor: 70000,
        }),
        item({
          quotationItemNo: 6,
          quotationSubNo: 2,
          label: "2.2",
          removed: true,
          quotedQuantityScaled: 0,
          boughtQuantityScaled: 10000,
          unsoldQuantityScaled: 0,
          realizedAmountMinor: 20000,
          unsoldAmountMinor: 0,
          closedLossAmountMinor: 0,
        }),
      ],
    };
    const load = vi.fn(async (query: PurchaseOrderFulfillmentQuery) =>
      echoedPage(query, { quotations: [summaryQuotation] })
    );
    await render({ load });
    const search = card().querySelector<HTMLInputElement>(
      'input[aria-label="Search quotations"]'
    );
    if (search === null) throw new Error("no search input");
    await act(async () => {
      setInputValue(search, "infineon rack 1502");
    });
    await pressKey(search, "Enter");
    await flush();

    const row = summary();
    expect(row.textContent).toContain("3/5 target");
    expect(row.textContent).toContain("60%");
    expect(row.textContent).not.toContain("fully bought");
    expect(row.textContent).not.toContain("leaves");
    expect(
      row.querySelector<HTMLElement>("[data-fulfillment-progress]")?.style.width
    ).toBe("60%");
    expect(
      row.querySelector('[data-fulfillment-summary-money="realized"]')
        ?.textContent
    ).toBe("Rp195.000");
    expect(
      row.querySelector('[data-fulfillment-summary-money="unsold"]')
        ?.textContent
    ).toBe("Rp80.000");
    expect(
      row.querySelector('[data-fulfillment-summary-money="closed-loss"]')
        ?.textContent
    ).toBe("−Rp70.000");
    for (const name of ["realized", "unsold", "closed-loss"]) {
      const amount = row.querySelector(
        `[data-fulfillment-summary-money="${name}"]`
      );
      expect(amount?.className).toContain("tabular-nums");
      expect(amount?.className).toContain("whitespace-nowrap");
    }
    expect(row.querySelectorAll("[data-fulfillment-quantity]")).toHaveLength(0);
    expect(row.textContent).not.toContain("Partial leaf");

    const marks = Array.from(row.querySelectorAll("mark"));
    expect(marks.map((mark) => mark.textContent)).toEqual(
      expect.arrayContaining(["1502", "Infineon", "Rack"])
    );
    for (const mark of marks) {
      expect(mark.className).toContain("bg-accent-100");
    }
    const subject = row.querySelector<HTMLElement>("[data-fulfillment-subject]");
    expect(subject?.getAttribute("title")).toBe("Rack enclosure retrofit");
    expect(subject?.textContent).toBe("Rack enclosure retrofit");
  });

  it("never sums mixed-UoM quantities in the collapsed summary", async () => {
    const mixed = page({
      quotations: [
        {
          ...page().quotations[0],
          status: "open",
          items: [
            item({
              quotationItemNo: 1,
              label: "1",
              description: "Cable 7 m",
              quotedQuantityScaled: 70000,
              boughtQuantityScaled: 0,
              unsoldQuantityScaled: 70000,
              realizedAmountMinor: 0,
              unsoldAmountMinor: 1000,
              closedLossAmountMinor: 0,
            }),
            item({
              quotationItemNo: 2,
              label: "2",
              description: "Resin 4 kg",
              quotedQuantityScaled: 40000,
              boughtQuantityScaled: 0,
              unsoldQuantityScaled: 40000,
              realizedAmountMinor: 0,
              unsoldAmountMinor: 2000,
              closedLossAmountMinor: 0,
            }),
          ],
        },
      ],
    });
    await render({
      load: vi.fn(async (query: PurchaseOrderFulfillmentQuery) =>
        echoedPage(query, { quotations: mixed.quotations })
      ),
    });
    const row = summary();
    const rowText = row.textContent ?? "";
    expect(rowText).toContain("0/2 target");
    expect(rowText).toContain("Rp3.000");
    expect(rowText).not.toContain("11");
    expect(rowText).not.toContain("Cable 7 m");

    await expand();
    const rows = Array.from(
      card().querySelectorAll<HTMLElement>("[data-fulfillment-item]")
    );
    expect(rows).toHaveLength(2);
    expect(
      rows[0].querySelector('[data-fulfillment-quantity="quoted"]')?.textContent
    ).toBe("7");
    expect(
      rows[1].querySelector('[data-fulfillment-quantity="quoted"]')?.textContent
    ).toBe("4");
  });

  it("keeps the previous page visible with a subtle busy indicator while the next page loads", async () => {
    let releaseSecond: ((value: PurchaseOrderFulfillmentPage) => void) | null =
      null;
    const load = vi
      .fn<(query: PurchaseOrderFulfillmentQuery) => Promise<PurchaseOrderFulfillmentPage>>()
      .mockImplementationOnce(async (query) =>
        echoedPage(query, { total: 25, totalPages: 3 })
      )
      .mockImplementationOnce(
        () =>
          new Promise<PurchaseOrderFulfillmentPage>((resolve) => {
            releaseSecond = resolve;
          })
      );
    await render({ load });
    expect(text()).toContain("1502260007");
    const next = card().querySelector<HTMLButtonElement>(
      '[data-pager] button[aria-label="Next page"]'
    );
    if (next === null) throw new Error("no next control");
    await act(async () => {
      next.click();
    });

    expect(load).toHaveBeenCalledTimes(2);
    expect(text()).toContain("1502260007");
    expect(text()).not.toContain("Loading fulfillment");
    expect(card().querySelector("[data-fulfillment-busy]")).not.toBeNull();
    expect(
      card().querySelector("[data-fulfillment-rows]")?.getAttribute("aria-busy")
    ).toBe("true");

    const secondPage = echoedPage(load.mock.calls[1][0], {
      total: 25,
      totalPages: 3,
      quotations: [
        {
          ...page().quotations[0],
          quotationId: 8,
          quoteNumber: "1502260008",
        },
      ],
    });
    await act(async () => {
      releaseSecond?.(secondPage);
    });
    await flush();
    expect(text()).toContain("1502260008");
    expect(text()).not.toContain("1502260007");
    expect(card().querySelector("[data-fulfillment-busy]")).toBeNull();
  });

  it("gives Open, Target met, Expired and Closed four distinct badge tones", async () => {
    const base = page().quotations[0];
    const cases = [
      { status: "open", quote: "1502260101", bg: "bg-accent-50", text: "text-accent-700" },
      { status: "all_bought", quote: "1502260102", bg: "bg-success-50", text: "text-success-700" },
      { status: "expired_unclosed", quote: "1502260103", bg: "bg-internal-50", text: "text-internal-700" },
      { status: "closed", quote: "1502260104", bg: "bg-danger-50", text: "text-danger-700" },
    ];
    const fixture = page({
      quotations: cases.map((entry, index) => ({
        ...base,
        quotationId: index + 1,
        quoteNumber: entry.quote,
        status: entry.status,
      })),
    });
    await render({ load: vi.fn(async () => fixture) });
    for (const entry of cases) {
      const badge = summary(entry.quote).querySelector<HTMLElement>(
        "[data-fulfillment-status] span"
      );
      expect(badge?.textContent).toBe(
        entry.status === "all_bought" ? "Target met" : entry.status === "expired_unclosed" ? "Expired" : entry.status === "open" ? "Open" : "Closed"
      );
      expect(badge?.className).toContain(entry.bg);
      expect(badge?.className).toContain(entry.text);
    }
  });

  it("shows inline validity dates and countdowns on collapsed rows without expansion", async () => {
    const asOf = todayWIB();
    const openUntil = addDaysIso(asOf, 27);
    const targetUntil = addDaysIso(asOf, 14);
    const expiredUntil = addDaysIso(asOf, -10);
    const closedUntil = addDaysIso(asOf, 9);
    const base = page().quotations[0];
    const fixture = page({
      asOf,
      quotations: [
        {
          ...base,
          quotationId: 1,
          quoteNumber: "1502260111",
          status: "open",
          validUntil: openUntil,
        },
        {
          ...base,
          quotationId: 2,
          quoteNumber: "1502260112",
          status: "all_bought",
          validUntil: targetUntil,
          items: [
            item({
              quotedQuantityScaled: 50000,
              boughtQuantityScaled: 50000,
              unsoldQuantityScaled: 0,
              realizedAmountMinor: 100000,
              unsoldAmountMinor: 0,
            }),
          ],
        },
        {
          ...base,
          quotationId: 3,
          quoteNumber: "1502260113",
          status: "expired_unclosed",
          validUntil: expiredUntil,
          items: [
            item({
              unsoldQuantityScaled: 0,
              expiredUnboughtQuantityScaled: 20000,
              unsoldAmountMinor: 0,
              unsoldMarginMinor: 0,
              expiredUnboughtAmountMinor: 40000,
              expiredUnboughtMarginMinor: 20000,
              closedLossAmountMinor: 0,
              closedLossMarginMinor: 0,
            }),
          ],
        },
        {
          ...base,
          quotationId: 4,
          quoteNumber: "1502260114",
          status: "closed",
          validUntil: closedUntil,
        },
        {
          ...base,
          quotationId: 5,
          quoteNumber: "1502260115",
          status: "open",
          validUntil: asOf,
        },
      ],
    });
    await render({ load: vi.fn(async () => fixture) });

    const validity = (quote: string): HTMLElement | null =>
      summary(quote).querySelector<HTMLElement>("[data-fulfillment-validity]");
    expect(validity("1502260111")?.textContent).toBe(
      `Valid until ${shortDate(openUntil)} · 27d left`
    );
    expect(validity("1502260112")?.textContent).toBe(
      `Valid until ${shortDate(targetUntil)} · 14d left`
    );
    expect(validity("1502260113")?.textContent).toBe(
      `Expired ${shortDate(expiredUntil)}`
    );
    expect(validity("1502260113")?.className).toContain("text-internal-700");
    expect(
      summary("1502260113").querySelector<HTMLElement>(
        "[data-fulfillment-progress]"
      )?.className
    ).toContain("bg-internal-500");
    expect(validity("1502260114")?.textContent).toBe(
      `Closed early · valid until ${shortDate(closedUntil)}`
    );
    expect(validity("1502260115")?.textContent).toBe(
      `Valid until ${shortDate(asOf)} · Last valid day`
    );
  });

  it("shows X/Y target, the +extra repurchase pill, target-met banner and Close quotation on valid Target met", async () => {
    const asOf = todayWIB();
    const validUntil = addDaysIso(asOf, 14);
    const targetMet = page({
      asOf,
      quotations: [
        {
          ...page().quotations[0],
          status: "all_bought",
          validUntil,
          items: [
            item({
              quotationItemNo: 1,
              label: "1",
              quotedQuantityScaled: 40000,
              boughtQuantityScaled: 60000,
              unsoldQuantityScaled: 0,
              overBoughtQuantityScaled: 20000,
              realizedAmountMinor: 144000,
              realizedMarginMinor: 72000,
              unsoldAmountMinor: 0,
              unsoldMarginMinor: 0,
              quantityExtraIncomeAmountMinor: 48000,
              quantityExtraIncomeMarginMinor: 24000,
            }),
            item({
              quotationItemNo: 2,
              label: "2",
              quotedQuantityScaled: 10000,
              boughtQuantityScaled: 10000,
              unsoldQuantityScaled: 0,
              realizedAmountMinor: 48000,
              realizedMarginMinor: 24000,
              unsoldAmountMinor: 0,
              unsoldMarginMinor: 0,
              purchaseOrders: [],
            }),
          ],
        },
      ],
    });
    await render({
      load: vi.fn(async () => targetMet),
      isAdmin: true,
      onCloseQuotation: vi.fn(async () => undefined),
      onReopenQuotation: vi.fn(async () => undefined),
    });

    const row = summary();
    expect(row.textContent).toContain("2/2 target");
    expect(row.textContent).toContain("100%");
    expect(row.textContent).toContain(`Valid until ${shortDate(validUntil)} · 14d left`);
    expect(
      row.querySelector("[data-fulfillment-extra-pill]")?.textContent
    ).toBe("+2 extra");
    expect(
      row.querySelector<HTMLElement>("[data-fulfillment-progress]")?.style.width
    ).toBe("100%");
    expect(buttonOrNull("Close quotation 1502260007")).not.toBeNull();
    expect(buttonOrNull("Reopen quotation 1502260007")).toBeNull();

    await expand();
    expect(text()).toContain(
      "Original target reached · still orderable for repurchases"
    );
    expect(
      card().querySelector("[data-fulfillment-table]")?.textContent
    ).toContain("Extra qty");
    expect(text()).not.toContain("leaves");
    expect(text()).not.toContain("fully bought");
  });

  it("renders collapsed totals as a three-row narrow ledger that never mixes columns", async () => {
    await render();
    const ledger = summary().querySelector<HTMLElement>(
      "[data-fulfillment-summary-totals]"
    );
    if (ledger === null) throw new Error("no summary totals ledger");
    expect(ledger.className).toContain("flex-col");
    expect(ledger.className).toContain("rounded-lg");
    expect(ledger.className).toContain("border");
    expect(ledger.className).toContain("@min-[70rem]:contents");
    const rows = Array.from(ledger.children) as HTMLElement[];
    expect(rows).toHaveLength(3);
    expect(
      rows.map((entry) => (entry.textContent ?? "").replace(/\s+/g, " ").trim())
    ).toEqual(["RealizedRp60.000", "UnsoldRp40.000", "Closed lossRp0"]);
    for (const entry of rows) {
      expect(entry.className).toContain("justify-between");
      expect(entry.className).toContain("@min-[70rem]:flex-col");
      expect(entry.className).toContain("@min-[70rem]:border-t-0");
    }
    for (const name of ["realized", "unsold", "closed-loss"]) {
      const value = ledger.querySelector<HTMLElement>(
        `[data-fulfillment-summary-money="${name}"]`
      );
      expect(value?.className).toContain("tnum");
      expect(value?.className).toContain("tabular-nums");
      expect(value?.className).toContain("whitespace-nowrap");
    }
  });

  it("uses state-accurate close dialog copy for Expired and Target met rows", async () => {
    const asOf = todayWIB();
    const expired = page({
      asOf,
      quotations: [
        {
          ...page().quotations[0],
          quoteNumber: "1502260121",
          status: "expired_unclosed",
          validUntil: addDaysIso(asOf, -3),
          items: [
            item({
              unsoldQuantityScaled: 0,
              expiredUnboughtQuantityScaled: 20000,
              unsoldAmountMinor: 0,
              unsoldMarginMinor: 0,
              expiredUnboughtAmountMinor: 40000,
              expiredUnboughtMarginMinor: 20000,
              closedLossAmountMinor: 0,
              closedLossMarginMinor: 0,
            }),
          ],
        },
      ],
    });
    await render({
      load: vi.fn(async () => expired),
      isAdmin: true,
      onCloseQuotation: vi.fn(async () => undefined),
    });
    expect(buttonOrNull("Close quotation 1502260121")).not.toBeNull();
    await act(async () => {
      button("Close quotation 1502260121").click();
    });
    const expiredDialog = document.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="Close quotation 1502260121"]'
    );
    expect(expiredDialog?.textContent).toContain(
      "expired unbought remainder becomes Closed loss"
    );
    expect(expiredDialog?.textContent).not.toContain("stops being Unsold");
    await act(async () => {
      button("Cancel closing the quotation").click();
    });

    const targetMet = page({
      asOf,
      quotations: [
        {
          ...page().quotations[0],
          quoteNumber: "1502260122",
          status: "all_bought",
          validUntil: addDaysIso(asOf, 5),
          items: [
            item({
              quotedQuantityScaled: 50000,
              boughtQuantityScaled: 50000,
              unsoldQuantityScaled: 0,
              realizedAmountMinor: 100000,
              unsoldAmountMinor: 0,
            }),
          ],
        },
      ],
    });
    await render({
      load: vi.fn(async () => targetMet),
      isAdmin: true,
      onCloseQuotation: vi.fn(async () => undefined),
    });
    expect(buttonOrNull("Close quotation 1502260121")).toBeNull();
    expect(buttonOrNull("Close quotation 1502260122")).not.toBeNull();
    await act(async () => {
      button("Close quotation 1502260122").click();
    });
    expect(
      document.querySelector<HTMLElement>(
        '[role="dialog"][aria-label="Close quotation 1502260122"]'
      )?.textContent
    ).toContain("stops further repurchase orders");
  });

  it("syncs the requested page and size from the server's page echo", async () => {
    const load = vi.fn(async (query: PurchaseOrderFulfillmentQuery) => {
      if (query.page === 1) {
        return page({
          filter: { ...query, page: 2, pageSize: 25 },
          page: 2,
          pageSize: 25,
          total: 60,
          totalPages: 3,
        });
      }
      return echoedPage(query, { total: 60, totalPages: 3 });
    });
    await render({ load });
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(load.mock.calls[1][0]).toMatchObject({ page: 2, pageSize: 25 });
    const sizeTrigger = card().querySelector<HTMLButtonElement>(
      'button[aria-label="Rows per page"]'
    );
    expect(sizeTrigger?.textContent).toContain("25");
    expect(
      card().querySelector(
        '[data-pager] button[aria-current="page"]'
      )?.textContent
    ).toBe("2");
  });
});
