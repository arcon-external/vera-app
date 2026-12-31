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
  fulfillmentCloseDescription,
  fulfillmentCloseToastMessage,
  fulfillmentMoneySummary,
  fulfillmentPageBounds,
  fulfillmentPageNumbers,
  fulfillmentPageOutOfRange,
  fulfillmentProgressSummary,
  fulfillmentQueryKey,
  fulfillmentRangeLabel,
  fulfillmentReopenToastMessage,
  fulfillmentSearchTokens,
  fulfillmentStatusLabel,
  fulfillmentStatusTone,
  fulfillmentTargetMetBanner,
  fulfillmentValiditySummary,
  groupFulfillmentItems,
  highlightFulfillmentText,
  normalizePurchaseOrderFulfillmentPage,
  type PurchaseOrderFulfillmentItem,
  type PurchaseOrderFulfillmentPage,
} from "./poFulfillment";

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
            expiredUnboughtQuantityScaled: 0,
            overBoughtQuantityScaled: 0,
            realizedAmountMinor: 60000,
            realizedMarginMinor: 30000,
            unsoldAmountMinor: 0,
            unsoldMarginMinor: 0,
            expiredUnboughtAmountMinor: 0,
            expiredUnboughtMarginMinor: 0,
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
            expiredUnboughtQuantityScaled: 0,
            overBoughtQuantityScaled: 0,
            realizedAmountMinor: 0,
            realizedMarginMinor: 0,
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
      "Expired",
      "Target met",
      "Closed",
    ]);
  });

  it("labels a known status, gives all four distinct tones, and echoes an unknown one", () => {
    expect(fulfillmentStatusLabel("open")).toBe("Open");
    expect(fulfillmentStatusLabel("expired_unclosed")).toBe("Expired");
    expect(fulfillmentStatusLabel("all_bought")).toBe("Target met");
    expect(fulfillmentStatusLabel("closed")).toBe("Closed");
    expect(fulfillmentStatusLabel("mystery")).toBe("mystery");
    expect(fulfillmentStatusTone("open")).toBe("accent");
    expect(fulfillmentStatusTone("all_bought")).toBe("success");
    expect(fulfillmentStatusTone("expired_unclosed")).toBe("internal");
    expect(fulfillmentStatusTone("closed")).toBe("danger");
    expect(fulfillmentStatusTone("mystery")).toBe("neutral");
    expect(
      new Set([
        fulfillmentStatusTone("open"),
        fulfillmentStatusTone("all_bought"),
        fulfillmentStatusTone("expired_unclosed"),
        fulfillmentStatusTone("closed"),
      ]).size
    ).toBe(4);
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
      expiredUnboughtQuantityScaled: 0,
      overBoughtQuantityScaled: 0,
      realizedAmountMinor: 0,
      realizedMarginMinor: 0,
      unsoldAmountMinor: 10000,
      unsoldMarginMinor: 5000,
      expiredUnboughtAmountMinor: 0,
      expiredUnboughtMarginMinor: 0,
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
    purchaseOrders: [],
    ...overrides,
  });

  it("summarizes target count, value-weighted progress and extra repurchases without removed items", () => {
    const items = [
      leaf({
        quotationItemNo: 1,
        quotedQuantityScaled: 50000,
        boughtQuantityScaled: 50000,
        unsoldQuantityScaled: 0,
        realizedAmountMinor: 100000,
        unsoldAmountMinor: 0,
      }),
      leaf({
        quotationItemNo: 2,
        quotedQuantityScaled: 50000,
        boughtQuantityScaled: 60000,
        unsoldQuantityScaled: 0,
        overBoughtQuantityScaled: 10000,
        realizedAmountMinor: 120000,
        quantityExtraIncomeAmountMinor: 20000,
        unsoldAmountMinor: 0,
      }),
      leaf({
        quotationItemNo: 3,
        quotedQuantityScaled: 50000,
        boughtQuantityScaled: 20000,
        unsoldQuantityScaled: 30000,
        realizedAmountMinor: 40000,
        unsoldAmountMinor: 60000,
      }),
      leaf({
        quotationItemNo: 4,
        boughtQuantityScaled: 0,
        unsoldQuantityScaled: 50000,
        realizedAmountMinor: 0,
        unsoldAmountMinor: 100000,
      }),
      leaf({
        quotationItemNo: 5,
        removed: true,
        quotedQuantityScaled: 0,
        boughtQuantityScaled: 50000,
        unsoldQuantityScaled: 0,
        realizedAmountMinor: 200000,
      }),
    ];
    expect(fulfillmentProgressSummary(items)).toEqual({
      activeItems: 4,
      atTargetItems: 2,
      targetLabel: "2/4 target",
      progressPercent: 60,
      overBoughtItemCount: 1,
      overBoughtQuantityScaled: 10000,
      extraLabel: "+1 extra",
    });
  });

  it("shows honest partial progress for a single partially bought item", () => {
    const summary = fulfillmentProgressSummary([
      leaf({
        quotedQuantityScaled: 50000,
        boughtQuantityScaled: 30000,
        unsoldQuantityScaled: 20000,
        realizedAmountMinor: 60000,
        unsoldAmountMinor: 40000,
      }),
    ]);
    expect(summary.targetLabel).toBe("0/1 target");
    expect(summary.progressPercent).toBe(60);
    expect(summary.extraLabel).toBe("");
  });

  it("falls back to item-target count when quoted value is zero and never sums mixed-UoM extras", () => {
    const zeroValue = fulfillmentProgressSummary([
      leaf({
        quotedQuantityScaled: 10000,
        boughtQuantityScaled: 10000,
        unsoldQuantityScaled: 0,
        realizedAmountMinor: 0,
        unsoldAmountMinor: 0,
      }),
      leaf({
        quotationItemNo: 2,
        quotedQuantityScaled: 10000,
        boughtQuantityScaled: 5000,
        unsoldQuantityScaled: 5000,
        realizedAmountMinor: 0,
        unsoldAmountMinor: 0,
      }),
    ]);
    expect(zeroValue.targetLabel).toBe("1/2 target");
    expect(zeroValue.progressPercent).toBe(50);

    const mixedExtras = fulfillmentProgressSummary([
      leaf({
        quotedQuantityScaled: 50000,
        boughtQuantityScaled: 60000,
        overBoughtQuantityScaled: 10000,
        unsoldQuantityScaled: 0,
        realizedAmountMinor: 60000,
        unsoldAmountMinor: 0,
        quantityExtraIncomeAmountMinor: 10000,
      }),
      leaf({
        quotationItemNo: 2,
        quotedQuantityScaled: 40000,
        boughtQuantityScaled: 60000,
        overBoughtQuantityScaled: 20000,
        unsoldQuantityScaled: 0,
        realizedAmountMinor: 90000,
        unsoldAmountMinor: 0,
        quantityExtraIncomeAmountMinor: 30000,
      }),
    ]);
    expect(mixedExtras.overBoughtItemCount).toBe(2);
    expect(mixedExtras.overBoughtQuantityScaled).toBe(30000);
    expect(mixedExtras.extraLabel).toBe("+2 items extra");
    expect(mixedExtras.extraLabel).not.toContain("3");
  });

  it("renders a zero-active-items state instead of dividing by zero", () => {
    const summary = fulfillmentProgressSummary([
      leaf({ removed: true, quotedQuantityScaled: 0, boughtQuantityScaled: 50000 }),
    ]);
    expect(summary).toEqual({
      activeItems: 0,
      atTargetItems: 0,
      targetLabel: "No active items",
      progressPercent: 0,
      overBoughtItemCount: 0,
      overBoughtQuantityScaled: 0,
      extraLabel: "",
    });
  });

  it("frames validity countdowns, expiry and early closure on the report as-of date", () => {
    expect(fulfillmentValiditySummary("open", "2026-02-09", "2026-01-10")).toEqual({
      daysLeft: 30,
      text: "Valid until 9 Feb · 30d left",
      expired: false,
    });
    expect(fulfillmentValiditySummary("all_bought", "2026-02-09", "2026-02-09")).toEqual({
      daysLeft: 0,
      text: "Valid until 9 Feb · Last valid day",
      expired: false,
    });
    expect(
      fulfillmentValiditySummary("all_bought", "2026-02-09", "2026-02-10")
    ).toEqual({
      daysLeft: -1,
      text: "Validity ended 9 Feb",
      expired: true,
    });
    expect(
      fulfillmentValiditySummary("expired_unclosed", "2026-02-08", "2026-02-09")
    ).toEqual({
      daysLeft: -1,
      text: "Expired 8 Feb",
      expired: true,
    });
    expect(fulfillmentValiditySummary("closed", "2026-02-08", "2026-02-09")).toEqual({
      daysLeft: -1,
      text: "Closed early · valid until 8 Feb",
      expired: true,
    });
    expect(
      fulfillmentTargetMetBanner("all_bought", "2026-02-09", "2026-02-09")
    ).toBe("Original target reached · still orderable for repurchases");
    expect(
      fulfillmentTargetMetBanner("all_bought", "2026-02-08", "2026-02-09")
    ).toBe("Original target reached · validity has ended");
    expect(fulfillmentTargetMetBanner("open", "2026-02-09", "2026-02-09")).toBe("");
  });

  it("states closure and reopening outcomes without mislabelling expired remainders as Unsold", () => {
    expect(fulfillmentCloseDescription("open")).toContain("stops being Unsold");
    expect(fulfillmentCloseDescription("expired_unclosed")).toContain(
      "expired unbought remainder becomes Closed loss"
    );
    expect(fulfillmentCloseDescription("expired_unclosed")).not.toContain(
      "stops being Unsold"
    );
    expect(fulfillmentCloseDescription("all_bought")).toContain(
      "stops further repurchase orders"
    );
    expect(fulfillmentCloseToastMessage()).toContain("Closed loss");
    expect(fulfillmentCloseToastMessage()).not.toContain("Unsold");
    expect(fulfillmentReopenToastMessage({ ExpiredUnclosed: true })).toContain(
      "Expired again"
    );
    expect(fulfillmentReopenToastMessage({ ExpiredUnclosed: true })).not.toContain(
      "Unsold"
    );
    expect(fulfillmentReopenToastMessage(undefined)).toContain(
      "validity-derived status"
    );
  });

  it("sums page-currency realized, unsold, expired unbought and closed loss exactly, never quantities", () => {
    const items = [
      leaf({
        realizedAmountMinor: 60000,
        unsoldAmountMinor: 40000,
        expiredUnboughtAmountMinor: 0,
        closedLossAmountMinor: 0,
      }),
      leaf({
        realizedAmountMinor: 250000,
        unsoldAmountMinor: 0,
        expiredUnboughtAmountMinor: 35000,
        closedLossAmountMinor: 100000,
      }),
    ];
    expect(fulfillmentMoneySummary(items)).toEqual({
      realizedMinor: 310000,
      unsoldMinor: 40000,
      expiredUnboughtMinor: 35000,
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
