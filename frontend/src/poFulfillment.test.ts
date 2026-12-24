import { describe, expect, it } from "vitest";
import type { poreport } from "@backend/models";
import type { CurrencyInfo } from "./format";
import {
  FULFILLMENT_DEFAULT_PAGE_SIZE,
  FULFILLMENT_PAGE_SIZE_OPTIONS,
  FULFILLMENT_STATUS_OPTIONS,
  FULFILLMENT_STATUS_ORDER,
  formatFulfillmentLoss,
  formatFulfillmentMoney,
  fulfillmentLeafSummary,
  fulfillmentMoneySummary,
  fulfillmentPageBounds,
  fulfillmentPageNumbers,
  fulfillmentPageOutOfRange,
  fulfillmentQueryKey,
  fulfillmentRangeLabel,
  fulfillmentSearchTokens,
  fulfillmentStatusLabel,
  fulfillmentStatusTone,
  groupFulfillmentItems,
  highlightFulfillmentText,
  normalizePurchaseOrderFulfillmentPage,
  type PurchaseOrderFulfillmentItem,
  type PurchaseOrderFulfillmentPage,
} from "./poFulfillment";

// Issue #657 phase B: the pure contract behind the Fulfillment card. The server
// owns status derivation and every figure; this module only normalizes the wire
// page, names the four statuses in one order, groups aggregate children, and
// formats money/quantity for the screen. It deliberately has no supplier unit
// cost field, so a wire field the server must not send is dropped rather than
// rendered.

const IDR: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

function wirePage(): poreport.FulfillmentPage {
  return {
    asOf: "2026-11-19",
    filter: {
      currency: "IDR",
      status: "all",
      search: "",
      page: 1,
      pageSize: 25,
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
        items: [
          {
            quotationItemNo: 1,
            label: "1",
            description: "Plain line",
            quotedQuantityScaled: 50000,
            boughtQuantityScaled: 30000,
            unsoldQuantityScaled: 0,
            overBoughtQuantityScaled: 0,
            realizedAmountMinor: 60000,
            realizedMarginMinor: 30000,
            unsoldAmountMinor: 0,
            unsoldMarginMinor: 0,
            quantityExtraIncomeAmountMinor: 0,
            quantityExtraIncomeMarginMinor: 0,
            priceExtraIncomeMinor: 0,
            priceLossMinor: 0,
            closedLossAmountMinor: 40000,
            closedLossMarginMinor: 20000,
            purchaseOrders: [
              {
                id: 11,
                poNumber: "PO-657-1",
                state: "saved",
                receivedDate: "2026-03-10",
                allocatedQuantityScaled: 30000,
              },
            ],
            // A field the server must never send. The normalizer is a
            // whitelist, so this must not survive into the screen's shape.
            costUnitMinor: 10000,
          },
          {
            quotationItemNo: 2,
            quotationSubNo: 2,
            label: "2.2",
            description: "Grouped child",
            groupTitle: "Delivered package",
            removed: false,
            quotedQuantityScaled: 20000,
            boughtQuantityScaled: 0,
            unsoldQuantityScaled: 20000,
            overBoughtQuantityScaled: 0,
            realizedAmountMinor: 0,
            realizedMarginMinor: 0,
            unsoldAmountMinor: 40000,
            unsoldMarginMinor: 20000,
            quantityExtraIncomeAmountMinor: 0,
            quantityExtraIncomeMarginMinor: 0,
            priceExtraIncomeMinor: 0,
            priceLossMinor: 0,
            closedLossAmountMinor: 0,
            closedLossMarginMinor: 0,
            purchaseOrders: [],
          },
        ],
        extraExpenses: [
          {
            purchaseOrderId: 11,
            poNumber: "PO-657-1",
            lineNumber: 2,
            description: "Freight surcharge",
            quantityScaled: 20000,
            uom: "Lot",
            amountMinor: 1000000,
            groupTitle: "Delivered package",
          },
        ],
      },
    ],
    page: 1,
    pageSize: 25,
    total: 1,
    totalPages: 1,
  } as unknown as poreport.FulfillmentPage;
}

describe("normalizePurchaseOrderFulfillmentPage", () => {
  it("copies every server figure and drops any supplier cost the wire carries", () => {
    const page = normalizePurchaseOrderFulfillmentPage(wirePage());
    expect(page.asOf).toBe("2026-11-19");
    expect(page.filter).toEqual({
      currency: "IDR",
      status: "all",
      search: "",
      page: 1,
      pageSize: 25,
    });
    expect(page.total).toBe(1);
    expect(page.totalPages).toBe(1);

    const quotation = page.quotations[0];
    expect(quotation.quoteNumber).toBe("1502260007");
    expect(quotation.subject).toBe("Control panel retrofit");
    expect(quotation.status).toBe("closed");

    const [plain, grouped] = quotation.items;
    expect(plain.quotationSubNo).toBeNull();
    expect(grouped.quotationSubNo).toBe(2);
    expect(grouped.groupTitle).toBe("Delivered package");
    expect(grouped.removed).toBe(false);
    expect(plain.quotedQuantityScaled).toBe(50000);
    expect(plain.boughtQuantityScaled).toBe(30000);
    expect(plain.realizedAmountMinor).toBe(60000);
    expect(plain.realizedMarginMinor).toBe(30000);
    expect(plain.closedLossAmountMinor).toBe(40000);
    expect(plain.purchaseOrders[0].poNumber).toBe("PO-657-1");
    expect(quotation.extraExpenses[0].amountMinor).toBe(1000000);
    expect(quotation.extraExpenses[0].groupTitle).toBe("Delivered package");

    // Story 42, at the pure seam: the normalized item is a whitelist. It has
    // no key that names a cost or a supplier.
    for (const key of Object.keys(plain)) {
      expect(key.toLowerCase()).not.toContain("cost");
      expect(key.toLowerCase()).not.toContain("supplier");
    }
    expect("costUnitMinor" in plain).toBe(false);
    expect(JSON.stringify(page).toLowerCase()).not.toContain("costunit");
  });

  it("defaults absent optional child fields instead of inventing a group or a removal", () => {
    const page = normalizePurchaseOrderFulfillmentPage(wirePage());
    const grouped = page.quotations[0].items[1];
    expect(grouped.groupTitle).toBe("Delivered package");
    const plain = page.quotations[0].items[0];
    expect(plain.groupTitle).toBe("");
    expect(plain.removed).toBe(false);

    // A wire row from before the subject field existed renders with no
    // subject, never a fabricated title.
    const legacy = wirePage();
    delete (legacy.quotations[0] as { subject?: string }).subject;
    expect(
      normalizePurchaseOrderFulfillmentPage(legacy).quotations[0].subject
    ).toBe("");
  });
});

describe("status vocabulary", () => {
  it("names the four derived statuses in one stable order, with All first", () => {
    expect(FULFILLMENT_STATUS_ORDER).toEqual([
      "open",
      "expired_unclosed",
      "all_bought",
      "closed",
    ]);
    expect(FULFILLMENT_STATUS_OPTIONS.map((option) => option.value)).toEqual([
      "all",
      ...FULFILLMENT_STATUS_ORDER,
    ]);
    expect(FULFILLMENT_STATUS_OPTIONS.map((option) => option.label)).toEqual([
      "All statuses",
      "Open",
      "Expired (unclosed)",
      "All bought",
      "Closed",
    ]);
  });

  it("labels a known status and echoes an unknown one rather than inventing a name", () => {
    expect(fulfillmentStatusLabel("expired_unclosed")).toBe("Expired (unclosed)");
    expect(fulfillmentStatusLabel("mystery")).toBe("mystery");
    expect(fulfillmentStatusTone("open")).toBe("success");
    expect(fulfillmentStatusTone("expired_unclosed")).toBe("accent");
    expect(fulfillmentStatusTone("closed")).toBe("danger");
  });
});

describe("groupFulfillmentItems", () => {
  const item = (label: string, groupTitle: string): PurchaseOrderFulfillmentItem =>
    ({
      quotationItemNo: Number(label),
      quotationSubNo: null,
      label,
      description: `Line ${label}`,
      groupTitle,
      removed: false,
      quotedQuantityScaled: 10000,
      boughtQuantityScaled: 0,
      unsoldQuantityScaled: 10000,
      overBoughtQuantityScaled: 0,
      realizedAmountMinor: 0,
      realizedMarginMinor: 0,
      unsoldAmountMinor: 10000,
      unsoldMarginMinor: 5000,
      quantityExtraIncomeAmountMinor: 0,
      quantityExtraIncomeMarginMinor: 0,
      priceExtraIncomeMinor: 0,
      priceLossMinor: 0,
      closedLossAmountMinor: 0,
      closedLossMarginMinor: 0,
      purchaseOrders: [],
    }) as PurchaseOrderFulfillmentItem;

  it("keeps contiguous children under one title and never merges a later repeat", () => {
    const groups = groupFulfillmentItems([
      item("1", ""),
      item("2", "Package A"),
      item("3", "Package A"),
      item("4", ""),
      item("5", "Package A"),
    ]);
    expect(groups.map((group) => group.title)).toEqual([
      "",
      "Package A",
      "",
      "Package A",
    ]);
    expect(groups.map((group) => group.items.map((entry) => entry.label))).toEqual([
      ["1"],
      ["2", "3"],
      ["4"],
      ["5"],
    ]);
  });
});

describe("pagination and filters", () => {
  it("cuts 26 quotations into pages of 10 with honest bounds", () => {
    const first = fulfillmentPageBounds(26, FULFILLMENT_DEFAULT_PAGE_SIZE, 1);
    expect(first).toEqual({
      page: 1,
      totalPages: 3,
      hasPrevious: false,
      hasNext: true,
    });
    const second = fulfillmentPageBounds(26, 10, 3);
    expect(second).toEqual({
      page: 3,
      totalPages: 3,
      hasPrevious: true,
      hasNext: false,
    });
  });

  it("reports one empty page, not page 1 of 0", () => {
    expect(fulfillmentPageBounds(0, 25, 1)).toEqual({
      page: 1,
      totalPages: 1,
      hasPrevious: false,
      hasNext: false,
    });
  });

  it("clamps a page past the end for display while keeping Previous available", () => {
    expect(fulfillmentPageBounds(26, 25, 9)).toEqual({
      page: 2,
      totalPages: 2,
      hasPrevious: true,
      hasNext: false,
    });
  });

  it("changes the query key for every field that changes the server read", () => {
    const base = {
      currency: "IDR",
      status: "all",
      search: "",
      page: 1,
      pageSize: 25,
    };
    const keys = new Set([
      fulfillmentQueryKey(base),
      fulfillmentQueryKey({ ...base, currency: "USD" }),
      fulfillmentQueryKey({ ...base, status: "closed" }),
      fulfillmentQueryKey({ ...base, search: "infineon" }),
      fulfillmentQueryKey({ ...base, page: 2 }),
      fulfillmentQueryKey({ ...base, pageSize: 50 }),
    ]);
    expect(keys.size).toBe(6);
    expect(fulfillmentQueryKey({ ...base })).toBe(fulfillmentQueryKey(base));
  });
});

describe("formatting", () => {
  it("formats minor units in the page's currency and never substitutes one", () => {
    expect(formatFulfillmentMoney(IDR, 40000)).toBe("Rp40.000");
    expect(formatFulfillmentMoney(null, 40000)).toBe("-");
    expect(formatFulfillmentLoss(IDR, 0)).toBe("Rp0");
    expect(formatFulfillmentLoss(IDR, 40000)).toBe("−Rp40.000");
    expect(formatFulfillmentLoss(null, 40000)).toBe("-");
  });

  it("renders a scaled quantity as the shortest decimal", () => {
    const page: PurchaseOrderFulfillmentPage = normalizePurchaseOrderFulfillmentPage(wirePage());
    expect(page.quotations[0].items[0].boughtQuantityScaled).toBe(30000);
  });
});

describe("page size, counts and page numbers", () => {
  it("defaults the UI to 10 rows and offers 10, 25 and 50 explicitly", () => {
    expect(FULFILLMENT_DEFAULT_PAGE_SIZE).toBe(10);
    expect(FULFILLMENT_PAGE_SIZE_OPTIONS.map((option) => option.value)).toEqual([
      10, 25, 50,
    ]);
    expect(FULFILLMENT_PAGE_SIZE_OPTIONS.map((option) => option.label)).toEqual([
      "10 per page",
      "25 per page",
      "50 per page",
    ]);
  });

  it("labels the visible range honestly, including the last partial page and empty/past-end", () => {
    expect(fulfillmentRangeLabel(134, 10, 2)).toBe("Showing 11–20 of 134");
    expect(fulfillmentRangeLabel(134, 10, 1)).toBe("Showing 1–10 of 134");
    expect(fulfillmentRangeLabel(134, 10, 14)).toBe("Showing 131–134 of 134");
    expect(fulfillmentRangeLabel(0, 10, 1)).toBe("Showing 0 of 0");
    expect(fulfillmentRangeLabel(134, 10, 15)).toBe("Showing 0 of 134");
  });

  it("renders every page while short and ellipses long runs around the current page", () => {
    expect(fulfillmentPageNumbers(1, 1)).toEqual([1]);
    expect(fulfillmentPageNumbers(3, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(fulfillmentPageNumbers(5, 10)).toEqual([
      1,
      "ellipsis",
      4,
      5,
      6,
      "ellipsis",
      10,
    ]);
    expect(fulfillmentPageNumbers(1, 10)).toEqual([
      1,
      2,
      3,
      4,
      "ellipsis",
      10,
    ]);
    expect(fulfillmentPageNumbers(10, 10)).toEqual([
      1,
      "ellipsis",
      7,
      8,
      9,
      10,
    ]);
  });

  it("distinguishes a page past the end from an empty result", () => {
    expect(fulfillmentPageOutOfRange(134, 14, 15)).toBe(true);
    expect(fulfillmentPageOutOfRange(134, 14, 14)).toBe(false);
    expect(fulfillmentPageOutOfRange(0, 1, 9)).toBe(false);
  });
});

describe("summary totals and token highlighting", () => {
  const leaf = (
    overrides: Partial<PurchaseOrderFulfillmentItem>
  ): PurchaseOrderFulfillmentItem => ({
    quotationItemNo: 1,
    quotationSubNo: null,
    label: "1",
    description: "Line",
    groupTitle: "",
    removed: false,
    quotedQuantityScaled: 50000,
    boughtQuantityScaled: 30000,
    unsoldQuantityScaled: 20000,
    overBoughtQuantityScaled: 0,
    realizedAmountMinor: 60000,
    realizedMarginMinor: 30000,
    unsoldAmountMinor: 40000,
    unsoldMarginMinor: 20000,
    quantityExtraIncomeAmountMinor: 0,
    quantityExtraIncomeMarginMinor: 0,
    priceExtraIncomeMinor: 0,
    priceLossMinor: 0,
    closedLossAmountMinor: 0,
    closedLossMarginMinor: 0,
    purchaseOrders: [],
    ...overrides,
  });

  it("counts latest-revision leaves fully bought, excluding removed leaves and closed remainders", () => {
    const items = [
      leaf({ quotationItemNo: 1, boughtQuantityScaled: 50000 }), // fully bought
      leaf({ quotationItemNo: 2, boughtQuantityScaled: 60000 }), // over-bought is fully bought
      leaf({ quotationItemNo: 3, boughtQuantityScaled: 20000 }), // partial
      leaf({
        quotationItemNo: 4,
        quotedQuantityScaled: 0,
        boughtQuantityScaled: 0,
      }),
      leaf({ quotationItemNo: 5, boughtQuantityScaled: 0 }),
      leaf({
        quotationItemNo: 6,
        removed: true,
        quotedQuantityScaled: 0,
        boughtQuantityScaled: 50000,
        unsoldQuantityScaled: 0,
      }),
    ];
    // 5 latest-revision leaves, 2 fully bought (the removed leaf is history).
    expect(fulfillmentLeafSummary(items)).toEqual({
      leaves: 5,
      fullyBought: 2,
    });
  });

  it("sums page-currency realized, unsold and closed loss exactly, never quantities", () => {
    const items = [
      leaf({
        realizedAmountMinor: 60000,
        unsoldAmountMinor: 40000,
        closedLossAmountMinor: 0,
      }),
      leaf({
        realizedAmountMinor: 250000,
        unsoldAmountMinor: 0,
        closedLossAmountMinor: 100000,
      }),
    ];
    expect(fulfillmentMoneySummary(items)).toEqual({
      realizedMinor: 310000,
      unsoldMinor: 40000,
      closedLossMinor: 100000,
    });
  });

  it("tokenizes search and highlights every matched token case-insensitively", () => {
    expect(fulfillmentSearchTokens("  Infineon   PO-657 ")).toEqual([
      "infineon",
      "po-657",
    ]);
    expect(fulfillmentSearchTokens("   ")).toEqual([]);

    const segments = highlightFulfillmentText(
      "PT. Infineon Technologies · 1502260007",
      "1502 infineon"
    );
    expect(
      segments.filter((segment) => segment.highlighted).map((segment) => segment.text)
    ).toEqual(["Infineon", "1502"]);
    expect(segments.map((segment) => segment.text).join("")).toBe(
      "PT. Infineon Technologies · 1502260007"
    );

    expect(highlightFulfillmentText("C++ kit (v2)", "c++ (v2)")).toEqual([
      { text: "C++", highlighted: true },
      { text: " kit ", highlighted: false },
      { text: "(v2)", highlighted: true },
    ]);
    expect(highlightFulfillmentText("No match here", "zzz")).toEqual([
      { text: "No match here", highlighted: false },
    ]);
  });
});
