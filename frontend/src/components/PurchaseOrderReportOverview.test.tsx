// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrencyInfo } from "../format";
import type { PurchaseOrderReportData } from "../poReport";
import {
  purchaseOrderReportExtraExpenseFixture,
  purchaseOrderReportFixture,
  purchaseOrderReportMaxFixture,
  purchaseOrderReportMonthFixture,
  purchaseOrderReportYearFixture,
} from "../poReportFixtures";
import {
  initialReportFilters,
  reportPeriodRange,
  reportRangeLabel,
  type ReportFilterState,
} from "../poReportPage";
import {
  PurchaseOrderReportOverview,
  type PurchaseOrderReportOverviewProps,
} from "./PurchaseOrderReportOverview";
import {
  PurchaseOrderReportsView,
  type PurchaseOrderReportsViewProps,
} from "./PurchaseOrderReportsPage";

// Issue #644: the pure Overview is the upper Reports workspace — controls,
// actual KPIs, coverage and the embedded Performance chart. These tests drive
// it directly, so they pin the composition without the live page (#641 owns
// that wiring) and cannot move the report-wide query.

const { reportMock } = vi.hoisted(() => ({
  reportMock: vi.fn(),
}));

vi.mock("@backend/backend/Quotation", () => ({
  GetPurchaseOrderReport: (...args: unknown[]) => reportMock(...args),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

const IDR: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

const USD: CurrencyInfo = {
  code: "USD",
  exponent: 2,
  symbol: "$",
  position: "before",
  groupSep: ",",
  decimalSep: ".",
  symbolSpaced: false,
};

const CATALOGUE = [IDR, USD];
const TODAY = "2026-11-19";
const YEAR_FILTERS = initialReportFilters(TODAY, "IDR");
const MONTH_FILTERS: ReportFilterState = {
  ...initialReportFilters(TODAY, "IDR"),
  preset: "custom",
  period: "month",
  ...reportPeriodRange("month", TODAY),
  bucket: "day",
};
const HISTORICAL_FILTERS: ReportFilterState = {
  preset: "last-year",
  period: null,
  from: "2025-01-01",
  to: "2025-12-31",
  bucket: "month",
  category: "all",
  currency: "IDR",
};
const BASE_FILTERS: ReportFilterState = {
  preset: "custom",
  period: null,
  from: "2026-01-01",
  to: "2026-11-19",
  bucket: "month",
  category: "all",
  currency: "IDR",
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  reportMock.mockReset();
  Element.prototype.scrollIntoView = () => undefined;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 960,
    bottom: 300,
    width: 960,
    height: 300,
    toJSON: () => ({}),
  });
  window.matchMedia = ((query: string) => ({
    matches: query.includes("prefers-reduced-motion"),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function props(
  overrides: Partial<PurchaseOrderReportOverviewProps> = {}
): PurchaseOrderReportOverviewProps {
  return {
    filters: YEAR_FILTERS,
    report: purchaseOrderReportYearFixture(),
    catalogue: CATALOGUE,
    loading: false,
    stale: false,
    validation: "",
    onPresetChange: vi.fn(),
    onPeriodChange: vi.fn(),
    onFromChange: vi.fn(),
    onToChange: vi.fn(),
    onBucketChange: vi.fn(),
    onCategoryChange: vi.fn(),
    onCurrencyChange: vi.fn(),
    ...overrides,
  };
}

async function render(
  overrides: Partial<PurchaseOrderReportOverviewProps> = {}
): Promise<PurchaseOrderReportOverviewProps> {
  const value = props(overrides);
  await act(async () => {
    root.render(<PurchaseOrderReportOverview {...value} />);
  });
  await flush();
  return value;
}

function viewProps(
  overrides: Partial<PurchaseOrderReportsViewProps> = {}
): PurchaseOrderReportsViewProps {
  return {
    filters: YEAR_FILTERS,
    report: purchaseOrderReportYearFixture(),
    loading: false,
    stale: false,
    error: "",
    validation: "",
    catalogue: CATALOGUE,
    exporting: false,
    canExport: false,
    onPresetChange: vi.fn(),
    onPeriodChange: vi.fn(),
    onFromChange: vi.fn(),
    onToChange: vi.fn(),
    onBucketChange: vi.fn(),
    onCategoryChange: vi.fn(),
    onCurrencyChange: vi.fn(),
    onRetry: vi.fn(),
    onExport: vi.fn(),
    ...overrides,
  };
}

async function renderView(
  overrides: Partial<PurchaseOrderReportsViewProps> = {}
): Promise<PurchaseOrderReportsViewProps> {
  const value = viewProps(overrides);
  await act(async () => {
    root.render(<PurchaseOrderReportsView {...value} />);
  });
  await flush();
  return value;
}

function overview(): HTMLElement {
  const found = container.querySelector<HTMLElement>("[data-report-overview]");
  if (found === null) throw new Error("no report overview");
  return found;
}

function button(label: string): HTMLButtonElement {
  const found = overview().querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`
  );
  if (found === null) throw new Error(`no button labelled ${label}`);
  return found;
}

async function choose(control: string, option: string): Promise<void> {
  await act(async () => {
    button(control).click();
  });
  const found = Array.from(
    document.querySelectorAll<HTMLElement>('[role="option"]')
  ).find((node) => node.textContent?.trim() === option);
  if (found === undefined) throw new Error(`no option ${option} in ${control}`);
  await act(async () => {
    found.click();
  });
  await flush();
}

async function typeDate(label: string, value: string): Promise<void> {
  const input = overview().querySelector<HTMLInputElement>(
    `input[aria-label="${label}"]`
  );
  if (input === null) throw new Error(`no date input ${label}`);
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set;
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
}

/**
 * Text a sighted user can read in the default state: collapsed Details and
 * screen-reader-only prose are excluded, so a hidden method paragraph cannot
 * satisfy an "always visible" assertion by accident.
 */
function visibleText(element: HTMLElement): string {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (parent === null) return NodeFilter.FILTER_REJECT;
      if (parent.closest("details:not([open])") !== null) {
        return NodeFilter.FILTER_REJECT;
      }
      if (
        parent.closest("script, style, [aria-hidden='true'], .sr-only, svg") !==
        null
      ) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const parts: string[] = [];
  while (walker.nextNode()) parts.push(walker.currentNode.textContent ?? "");
  return parts.join(" ");
}

function emptyReport(): PurchaseOrderReportData {
  const report = purchaseOrderReportYearFixture();
  report.totals = {
    poCount: 0,
    amountMinor: 0,
    costedMinor: 0,
    uncostedMinor: 0,
    extraExpenseMinor: 0,
    capitalMinor: 0,
    marginMinor: 0,
    marginBps: null,
    coverageBps: null,
  };
  report.periods = [];
  report.categories = [];
  report.categorySeries = [];
  report.notes = [];
  return report;
}

function historicalReport(): PurchaseOrderReportData {
  const report = purchaseOrderReportFixture();
  report.filter = {
    from: "2025-01-01",
    to: "2026-01-01",
    bucket: "month",
    category: "all",
    currency: "IDR",
  };
  return report;
}

/** April is a saved purchase order whose only line is a passed-through extra. */
function extraOnlyReport(): PurchaseOrderReportData {
  const report = purchaseOrderReportExtraExpenseFixture();
  const april = report.periods[1];
  report.periods = [april];
  report.totals = {
    poCount: april.poCount,
    amountMinor: april.amountMinor,
    costedMinor: april.costedMinor,
    uncostedMinor: april.uncostedMinor,
    extraExpenseMinor: april.extraExpenseMinor,
    capitalMinor: april.capitalMinor,
    marginMinor: april.marginMinor,
    marginBps: april.marginBps,
    coverageBps: april.coverageBps,
  };
  report.categories = [
    {
      businessCategory: "FM",
      label: "Facility Management",
      ...report.totals,
    },
  ];
  return report;
}

function kpiValue(label: string): string {
  const grid = overview().querySelector('[aria-label="Report KPIs"]');
  const cell = Array.from(grid?.querySelectorAll("div") ?? []).find(
    (node) => node.querySelector("dt")?.textContent === label
  );
  return cell?.querySelector("dd")?.textContent ?? "";
}

describe("PurchaseOrderReportOverview (issue #644)", () => {
  it("groups one period toggle, actual KPIs, coverage and the chart with one visible forecast status", async () => {
    const value = await renderView();
    const view = overview();
    const page = container;

    expect(view.querySelectorAll("[data-report-period-toggle]")).toHaveLength(1);
    expect(button("Month view").getAttribute("aria-pressed")).toBe("false");
    expect(button("Year view").getAttribute("aria-pressed")).toBe("true");
    expect(button("Custom date range").getAttribute("aria-pressed")).toBe(
      "false"
    );

    const kpi = view.querySelector('[aria-label="Report KPIs"]');
    expect(kpi).not.toBeNull();
    for (const label of [
      "PO count",
      "PO amount",
      "Capital",
      "PO margin",
      "PO margin %",
    ]) {
      expect(kpi?.textContent).toContain(label);
    }
    expect(kpi?.textContent).toContain("Rp641.200.000");
    expect(kpi?.textContent).toContain("Rp518.600.000");
    expect(kpi?.textContent).toContain("Rp122.600.000");
    expect(kpi?.textContent).toContain("23.64%");
    expect(
      view.querySelector("[data-report-period-context]")?.textContent
    ).toBe("Current year to date");

    const scope = view.querySelector("[data-report-overview-scope]");
    expect(scope?.textContent).toContain(reportRangeLabel(value.report!.filter));
    expect(scope?.textContent).toContain("All categories");
    expect(scope?.textContent).toContain("IDR");
    expect(scope?.textContent).toContain("As of 19 Nov 2026");

    expect(page.querySelectorAll("[data-report-chart]")).toHaveLength(1);
    expect(page.querySelector("[data-report-chart-embedded]")).not.toBeNull();
    expect(page.querySelectorAll("[data-report-forecast-status]")).toHaveLength(
      1
    );
    const status = page.querySelector("[data-report-forecast-status]");
    expect(status?.textContent).toContain("Projected");
    expect(status?.textContent).toContain("Year view, monthly buckets");
    expect(status?.closest("details")).toBeNull();
    expect(page.querySelectorAll('[aria-label="Chart legend"]')).toHaveLength(1);
    expect(page.querySelector("[data-chart-svg]")).not.toBeNull();

    // This coherent year fixture is fully costed: no denominator-less or
    // invented 0% coverage sentence is allowed here. The visible-coverage case
    // is exercised against the month fixture below.
    expect(view.querySelector("[data-report-coverage]")).toBeNull();

    const details = page.querySelector<HTMLDetailsElement>("details");
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(details?.querySelector("summary")?.textContent).toContain(
      "How to read this chart"
    );

    const shown = visibleText(page);
    for (const phrase of [
      "Basis:",
      "Method:",
      "Projected periods follow",
      "never included in actual totals",
      "The hatched part",
      "hatch",
      "No margin percentage",
      "Updates as data arrives",
      "never enter the KPIs",
      "Sample",
    ]) {
      expect(shown, `unexpected always-visible prose: ${phrase}`).not.toContain(
        phrase
      );
    }

    const detailText = details?.textContent ?? "";
    expect(detailText).toContain("Basis:");
    expect(detailText).toContain("Method:");
    expect(detailText).toContain("Updates as data arrives");
    expect(detailText).toContain("Rest of this month");
    expect(page.querySelectorAll("details")).toHaveLength(1);
    expect(reportMock).not.toHaveBeenCalled();
  });

  it("keeps the exact report and chart marks through Details and unrelated parent re-renders", async () => {
    const value = await renderView();
    const page = container;
    const marks = page.querySelector("[data-chart-marks]");
    const motion = marks?.getAttribute("data-chart-motion");
    expect(marks).not.toBeNull();

    const details = page.querySelector<HTMLDetailsElement>("details");
    await act(async () => {
      details?.querySelector("summary")?.click();
    });
    await flush();

    expect(details?.open).toBe(true);
    expect(page.querySelector("[data-chart-marks]")).toBe(marks);
    expect(marks?.getAttribute("data-chart-motion")).toBe(motion);

    // A live filter change re-renders the view with the previous snapshot
    // still on screen. The chart must keep that exact object and its marks.
    await act(async () => {
      root.render(
        <PurchaseOrderReportsView
          {...value}
          filters={MONTH_FILTERS}
          loading
          stale
        />
      );
    });
    await flush();

    expect(page.querySelector("[data-chart-marks]")).toBe(marks);
    expect(marks?.getAttribute("data-chart-motion")).toBe(motion);
    expect(
      overview().querySelector('[aria-label="Report KPIs"]')?.textContent
    ).toContain("Rp641.200.000");
    expect(
      overview().querySelector("[data-report-overview-stale]")
    ).not.toBeNull();
    expect(reportMock).not.toHaveBeenCalled();
  });

  it("keeps the controls and an honest empty message without a zero KPI or chart strip", async () => {
    const report = emptyReport();
    await renderView({ report });
    const view = overview();
    const page = container;

    expect(view.querySelectorAll("[data-report-period-toggle]")).toHaveLength(1);
    expect(button("Month view")).not.toBeNull();
    expect(button("Year view")).not.toBeNull();
    expect(button("Custom date range")).not.toBeNull();
    expect(view.querySelector('[aria-label="Category"]')).not.toBeNull();
    expect(view.querySelector("[data-report-range-summary]")).not.toBeNull();

    expect(view.querySelector("[data-report-overview-empty]")).not.toBeNull();
    expect(visibleText(view)).toContain("No purchase orders in this range");
    expect(visibleText(view)).toContain(reportRangeLabel(report.filter));
    expect(view.querySelector('[aria-label="Report KPIs"]')).toBeNull();
    expect(page.querySelector("[data-report-chart]")).toBeNull();
    expect(page.querySelector("[data-report-forecast-status]")).toBeNull();
    expect(view.querySelector("[data-report-coverage]")).toBeNull();
    expect(view.querySelector("[data-report-extra-expense]")).toBeNull();
    expect(page.querySelector("details")).toBeNull();
    expect(visibleText(view)).not.toContain("PO amount");
    expect(view.querySelector("[data-report-overview-updating]")).toBeNull();
    // #653 NB1: Pipeline is period/category independent, so the two cards
    // stay visible even when the selected Actual period has no saved POs.
    expect(page.querySelector("[data-report-pipeline-card]")).not.toBeNull();
    expect(page.querySelector("[data-report-variance-card]")).not.toBeNull();
    expect(reportMock).not.toHaveBeenCalled();
  });

  it("keeps operational controls through first load, validation and the error-related empty shell", async () => {
    await render({ report: null, loading: true });
    let view = overview();
    expect(view.querySelectorAll("[data-report-period-toggle]")).toHaveLength(1);
    expect(view.querySelector('[aria-label="Loading report"]')).not.toBeNull();
    expect(button("Category")).not.toBeNull();
    expect(view.querySelector('[aria-label="Report KPIs"]')).toBeNull();
    expect(view.querySelector("[data-report-chart]")).toBeNull();

    await render({ report: null, loading: false });
    view = overview();
    expect(view.querySelectorAll("[data-report-period-toggle]")).toHaveLength(1);
    expect(view.querySelector('[aria-label="Loading report"]')).toBeNull();
    expect(view.querySelector('[aria-label="Report KPIs"]')).toBeNull();
    expect(view.querySelector("[data-report-chart]")).toBeNull();
    expect(visibleText(view)).not.toContain("PO amount");
    expect(visibleText(view)).not.toContain("Rp0");

    await render({
      report: null,
      loading: false,
      validation: "Choose a valid start date.",
    });
    view = overview();
    expect(view.querySelectorAll("[data-report-period-toggle]")).toHaveLength(1);
    expect(visibleText(view)).toContain("Choose a valid start date.");
    expect(view.querySelector('[aria-label="Report KPIs"]')).toBeNull();
    expect(view.querySelector("[data-report-chart]")).toBeNull();
    expect(reportMock).not.toHaveBeenCalled();
  });

  it("keeps cost coverage visible outside Details only when the amount is uncosted", async () => {
    await render({
      filters: BASE_FILTERS,
      report: purchaseOrderReportFixture(),
    });
    let view = overview();
    const coverage = view.querySelector("[data-report-coverage]");
    expect(coverage).not.toBeNull();
    expect(coverage?.closest("details")).toBeNull();
    expect(coverage?.textContent).toContain("90.00%");
    expect(coverage?.textContent).toContain("Rp48.000.000");
    expect(coverage?.textContent).toContain("Rp480.000.000");

    const fullyCosted = purchaseOrderReportYearFixture();
    await render({ report: fullyCosted });
    view = overview();
    expect(view.querySelector("[data-report-coverage]")).toBeNull();
    expect(visibleText(view)).not.toContain("Coverage:");
    expect(visibleText(view)).not.toContain("0.00% coverage");
    expect(reportMock).not.toHaveBeenCalled();
  });

  it("keeps the exact coverage, denominator and extra-expense sentences visible, unabbreviated and outside Details", async () => {
    await render({ filters: BASE_FILTERS, report: purchaseOrderReportFixture() });
    const view = overview();
    const coverage = view.querySelector<HTMLElement>("[data-report-coverage]");
    expect(coverage?.closest("details")).toBeNull();
    expect(coverage?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Coverage: 90.00% of the amount is costed; Rp48.000.000 of Rp480.000.000 is uncosted."
    );

    await render({
      filters: BASE_FILTERS,
      report: purchaseOrderReportExtraExpenseFixture(),
    });
    const extraView = overview();
    const extraCoverage = extraView.querySelector<HTMLElement>(
      "[data-report-coverage]"
    );
    expect(extraCoverage?.closest("details")).toBeNull();
    const extraCoverageText =
      extraCoverage?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    expect(extraCoverageText).toContain(
      "Coverage: 100.00% of the non-extra amount; Rp50.000 of Rp50.000 is costed and nothing is uncosted."
    );
    expect(extraCoverageText).toContain(
      "Extra expense: Rp2.000.000 — pass-through, excluded from cost, coverage and margin."
    );
    expect(
      extraView
        .querySelector<HTMLElement>("[data-report-extra-expense]")
        ?.textContent?.replace(/\s+/g, " ")
        .trim()
    ).toBe(
      "Extra expense: Rp2.000.000 — pass-through, excluded from cost, coverage and margin."
    );
  });

  it("renders the compact requested-range summary in the filter toolbar", async () => {
    await render();
    const toolbar = overview().querySelector<HTMLElement>(
      "[data-report-toolbar]"
    );
    const summary = toolbar?.querySelector<HTMLElement>(
      "[data-report-range-summary]"
    );
    expect(summary).not.toBeNull();
    expect(summary?.textContent).toContain("Range");
    expect(summary?.textContent).toContain("Current year");
    expect(summary?.textContent).toContain("1 Jan 2026");
    expect(summary?.textContent).toContain("31 Dec 2026");
    expect(summary?.textContent).toContain("monthly");
    // The old oversized current-period box and its xl:col-span-3 grid cell
    // are gone.
    expect(overview().querySelector("[data-report-current-period]")).toBeNull();
  });

  it("keeps the displayed snapshot's scope and period while a different filter loads", async () => {
    const report = purchaseOrderReportYearFixture();
    await renderView({
      report,
      filters: MONTH_FILTERS,
      loading: true,
      stale: true,
    });
    const view = overview();
    const page = container;

    const scope = view.querySelector("[data-report-overview-scope]");
    expect(scope?.textContent).toContain(reportRangeLabel(report.filter));
    expect(scope?.textContent).not.toContain("1 Nov 2026");
    expect(
      view.querySelector("[data-report-period-context]")?.textContent
    ).toBe("Current year to date");
    expect(
      view.querySelector("[data-report-overview-stale]")?.textContent
    ).toContain("Previous figures");
    expect(
      view.querySelector("[data-report-overview-updating]")?.textContent
    ).toContain("Updating the report");
    expect(
      view.querySelector('[aria-label="Report KPIs"]')?.textContent
    ).toContain("Rp641.200.000");
    expect(
      view.querySelector('[aria-label="Report KPIs"]')?.textContent
    ).not.toContain("Rp190.000.000");
    expect(
      page.querySelector("[data-report-forecast-status]")?.textContent
    ).toContain("Year view, monthly buckets");

    expect(button("Month view").getAttribute("aria-pressed")).toBe("true");
    expect(button("Year view").getAttribute("aria-pressed")).toBe("false");
    const summary = view.querySelector<HTMLElement>(
      "[data-report-range-summary]"
    );
    expect(summary?.textContent).toContain("Current month");
    expect(summary?.textContent).toContain("1 Nov 2026");
    expect(summary?.textContent).toContain("30 Nov 2026");
    expect(summary?.textContent).not.toContain(reportRangeLabel(report.filter));
    expect(reportMock).not.toHaveBeenCalled();
  });

  it("delegates every report-wide control and the one period toggle exactly", async () => {
    const value = await render({
      filters: HISTORICAL_FILTERS,
      report: historicalReport(),
    });

    await act(async () => button("Month view").click());
    expect(value.onPeriodChange).toHaveBeenCalledWith("month");
    await act(async () => button("Custom date range").click());
    expect(value.onPeriodChange).toHaveBeenLastCalledWith(null);

    await choose("Date range preset", "This year");
    expect(value.onPresetChange).toHaveBeenCalledWith("this-year");

    await typeDate("From date", "2025-12-01");
    expect(value.onFromChange).toHaveBeenCalledWith("2025-12-01");
    await typeDate("To date", "2026-12-31");
    expect(value.onToChange).toHaveBeenCalledWith("2026-12-31");

    await choose("Bucket", "Year");
    expect(value.onBucketChange).toHaveBeenCalledWith("year");
    await choose("Category", "Unassigned");
    expect(value.onCategoryChange).toHaveBeenCalledWith("UNASSIGNED");
    await choose("Currency", "USD");
    expect(value.onCurrencyChange).toHaveBeenCalledWith("USD");
    expect(reportMock).not.toHaveBeenCalled();
  });

  it("keeps unresolved currency honest: no substituted amount, coverage still readable", async () => {
    await renderView({
      filters: BASE_FILTERS,
      report: purchaseOrderReportFixture(),
      catalogue: [USD],
    });
    const view = overview();
    const page = container;

    const kpi = view.querySelector('[aria-label="Report KPIs"]');
    expect(kpi?.textContent).not.toContain("Rp480.000.000");
    expect(kpiValue("PO amount")).toBe("-");
    expect(kpiValue("PO margin %")).toBe("10.77%");
    expect(
      view.querySelector("[data-report-overview-currency]")?.textContent
    ).toContain("IDR is not in this app's currency catalogue");
    const coverage = view.querySelector("[data-report-coverage]");
    expect(coverage?.textContent).toContain("90.00%");
    expect(coverage?.textContent).toContain("-");
    const chart = page.querySelector("[data-report-chart]");
    expect(chart?.textContent).toContain("not in this app's currency catalogue");
    expect(chart?.querySelector("[data-chart-axis]")).toBeNull();
    expect(view.querySelectorAll("[data-report-period-toggle]")).toHaveLength(1);
    expect(reportMock).not.toHaveBeenCalled();
  });

  it("renders the complete maximum exact amounts without rounding", async () => {
    const report = purchaseOrderReportMaxFixture();
    report.filter = {
      from: "2026-01-01",
      to: "2027-01-01",
      bucket: "month",
      category: "all",
      currency: "IDR",
    };
    await render({ report });

    expect(kpiValue("PO count")).toBe("9,007,199,254,740,991");
    expect(kpiValue("PO amount")).toBe("Rp9.007.199.254.740.991");
    expect(kpiValue("PO margin %")).toBe("0.00%");
    expect(reportMock).not.toHaveBeenCalled();
  });

  it("keeps Pipeline and Realized Variance in separate cards, never inside Actual (#653)", async () => {
    await renderView();
    const view = overview();
    const page = container;
    const actual = view.querySelector<HTMLElement>(
      "[data-report-overview-actual]"
    );
    expect(actual?.textContent).not.toContain("Pipeline");
    expect(actual?.textContent).not.toContain("Realized Variance");
    expect(view.querySelector("[data-report-pipeline-card]")).toBeNull();
    expect(view.querySelector("[data-report-variance-card]")).toBeNull();

    const pipeline = page.querySelector<HTMLElement>(
      "[data-report-pipeline-card]"
    );
    expect(pipeline).not.toBeNull();
    expect(pipeline?.textContent).toContain("Pipeline — Unsold");
    expect(pipeline?.textContent).toContain(
      "Unsold is not a loss and is not added to Actual."
    );
    expect(pipeline?.textContent).toContain("Rp42.000.000");

    const variance = page.querySelector<HTMLElement>(
      "[data-report-variance-card]"
    );
    expect(variance).not.toBeNull();
    expect(variance?.textContent).toContain("Realized Variance");
    expect(variance?.textContent).toContain("Quantity extra income");
    expect(variance?.textContent).toContain("Price extra income");
    expect(variance?.textContent).toContain("Price loss");
    expect(variance?.textContent).toContain("−Rp3.500.000");
    expect(variance?.textContent).toContain("Closed loss");
    expect(variance?.textContent).toContain("Net realized variance");
    expect(variance?.textContent).toContain("Rp4.000.000");
  });

  it("shows fulfillment coverage as its own ratio in the Pipeline card, never folded into cost coverage (#648)", async () => {
    await renderView({
      filters: BASE_FILTERS,
      report: purchaseOrderReportFixture(),
    });
    const pipeline = container.querySelector<HTMLElement>(
      "[data-report-pipeline-card]"
    );
    expect(pipeline?.textContent).toContain("Fulfillment");
    expect(pipeline?.textContent).toContain("60.00%");
    // It is not a cost-coverage restatement: the coverage disclosure keeps its
    // own ratio and its own sentence.
    const coverage = overview().querySelector<HTMLElement>(
      "[data-report-coverage]"
    );
    expect(coverage?.textContent).toContain("Coverage: 90.00%");
    expect(coverage?.textContent).not.toContain("Fulfillment");
  });

  it("shows the fulfillment quantity ratio even when it is a measured zero (#648)", async () => {
    const report = purchaseOrderReportFixture();
    report.pipeline = { ...report.pipeline, fulfillmentBps: 0 };
    await renderView({ report });
    const pipeline = container.querySelector<HTMLElement>(
      "[data-report-pipeline-card]"
    );
    expect(pipeline?.textContent).toContain("Fulfillment");
    // 0 is the server's own value when nothing is quoted, not an unavailable
    // figure, so it reads as a measured percentage.
    expect(pipeline?.textContent).toContain("0.00%");
  });

  it("keeps a signed KPI loss and a null percentage instead of inventing zero", async () => {
    const loss = purchaseOrderReportYearFixture();
    loss.totals = {
      ...loss.totals,
      marginMinor: -30_000_000,
      marginBps: -7_692,
    };
    await render({ report: loss });

    expect(kpiValue("PO margin")).toBe("−Rp30.000.000");
    expect(kpiValue("PO margin %")).toBe("−76.92%");
    const marginCell = Array.from(
      overview().querySelectorAll('[aria-label="Report KPIs"] div')
    ).find((node) => node.querySelector("dt")?.textContent === "PO margin");
    expect(marginCell?.querySelector("dd")?.className).toContain(
      "text-danger-700"
    );

    const unknown = purchaseOrderReportYearFixture();
    unknown.totals = { ...unknown.totals, marginBps: null };
    await render({ report: unknown });
    expect(kpiValue("PO margin %")).toBe("-");
    expect(kpiValue("PO margin %")).not.toBe("0.00%");
    expect(reportMock).not.toHaveBeenCalled();
  });
});

// Issue #656: Closed Loss is no longer a placeholder. A closed quotation's
// unbought remainder is a realized deduction: it appears in the variance card
// as a red figure and in the net, and it never enters Actual.
describe("PurchaseOrderReportOverview cards (issue #732)", () => {
  it("prints every card figure with a true minus and pins both summaries to the bottom", async () => {
    const report = purchaseOrderReportYearFixture();
    report.variance = {
      ...report.variance!,
      priceLossMinor: 10_915_000,
      closedLossAmountMinor: 62_100_000,
      netRealizedVarianceAmountMinor: -48_228_125,
    };
    await renderView({ report });
    const variance = container.querySelector<HTMLElement>(
      "[data-report-variance-card]"
    )!;
    const text = variance.textContent ?? "";
    expect(text).toContain("−Rp48.228.125");
    expect(text).toContain("−Rp62.100.000");
    expect(text).toContain("−Rp10.915.000");
    expect(text).not.toContain("Rp-");
    const pipeline = container.querySelector<HTMLElement>(
      "[data-report-pipeline-card]"
    )!;
    expect(pipeline.querySelector("[data-card-summary]")).not.toBeNull();
    expect(variance.querySelector("[data-card-summary]")).not.toBeNull();
    expect(
      pipeline.querySelector("[data-card-summary]")?.className
    ).toContain("mt-auto");
    expect(
      variance.querySelector("[data-card-summary]")?.className
    ).toContain("mt-auto");
    const bar = pipeline.querySelector('[role="progressbar"]');
    expect(bar?.getAttribute("aria-valuenow")).toBe("60");
    expect(pipeline.querySelector('button[aria-label="About fulfillment"]')).toBeNull();
    expect(pipeline.textContent).toContain("of quoted quantity bought");
    const kpi = pipeline.querySelector("[data-unsold-kpi]");
    expect(kpi?.textContent).toContain("Unsold amount");
    // margin % = unsoldMargin / unsoldAmount in basis points, from the fixture.
    expect(kpi?.querySelector("[data-unsold-margin]")?.textContent).toMatch(
      /^margin .+ · \d+\.\d{2}%$/
    );
  });
});

describe("PurchaseOrderReportOverview closed loss (issue #656)", () => {
  it("renders a live closed loss as a deduction outside Actual", async () => {
    const report = purchaseOrderReportYearFixture();
    report.variance = {
      ...report.variance!,
      closedLossAmountMinor: 20_000_000,
      closedLossMarginMinor: 8_000_000,
      netRealizedVarianceAmountMinor: -16_000_000,
      netRealizedVarianceMarginMinor: -7_600_000,
    };
    await renderView({ report });

    const variance = container.querySelector<HTMLElement>(
      "[data-report-variance-card]"
    );
    expect(variance).not.toBeNull();
    const closedLossRow = Array.from(
      variance?.querySelectorAll<HTMLElement>("dl > div") ?? []
    ).find((node) => node.querySelector("dt")?.textContent === "Closed loss");
    // A closed loss is a negative contribution: a true minus, like Price loss.
    expect(closedLossRow?.querySelector("dd")?.textContent).toBe(
      "−Rp20.000.000"
    );
    expect(closedLossRow?.querySelector("dd")?.className).toContain(
      "text-danger-700"
    );
    expect(variance?.textContent).toContain("−Rp16.000.000");

    const actual = overview().querySelector<HTMLElement>(
      "[data-report-overview-actual]"
    );
    expect(actual?.textContent).not.toContain("Rp20.000.000");
  });
});

// Issue #655: an extra line is a pass-through expense. It keeps its own bucket
// under the coverage disclosure, is never a sixth KPI, and never enters cost,
// margin or the coverage denominator.
describe("PurchaseOrderReportOverview extra expense (issue #655)", () => {
  it("shows Extra Expense as its own line and never as a sixth KPI", async () => {
    await render({
      filters: BASE_FILTERS,
      report: purchaseOrderReportExtraExpenseFixture(),
    });
    const view = overview();

    const kpi = view.querySelector('[aria-label="Report KPIs"]');
    expect(kpi?.querySelectorAll("div")).toHaveLength(5);
    expect(kpi?.textContent).not.toContain("Extra expense");
    expect(kpiValue("PO amount")).toBe("Rp2.050.000");
    // The extra adds no margin: 50.000 costed - 30.000 capital.
    expect(kpiValue("PO margin")).toBe("Rp20.000");
    expect(kpiValue("PO margin %")).toBe("66.67%");

    const extra = view.querySelector<HTMLElement>(
      "[data-report-extra-expense]"
    );
    expect(extra).not.toBeNull();
    expect(extra?.textContent).toContain("Extra expense");
    expect(extra?.textContent).toContain("Rp2.000.000");
    expect(extra?.textContent).toContain("pass-through");

    const coverage = view.querySelector<HTMLElement>("[data-report-coverage]");
    expect(coverage).not.toBeNull();
    expect(coverage?.textContent).toContain("of the non-extra amount");
    // 50.000 costed / (2.050.000 - 2.000.000), not 50.000 / 2.050.000.
    expect(coverage?.textContent).toContain("100.00%");
    expect(coverage?.textContent).toContain("Rp50.000");
    expect(coverage?.closest("details")).toBeNull();
  });

  it("reads an extra-only range as unknown coverage, not 0% or 100% profit", async () => {
    await render({ filters: BASE_FILTERS, report: extraOnlyReport() });
    const view = overview();

    const coverage = view.querySelector<HTMLElement>("[data-report-coverage]");
    expect(coverage).not.toBeNull();
    expect(coverage?.textContent).toContain("Coverage: -");
    expect(coverage?.textContent).toContain("only extra expense");
    expect(coverage?.textContent).not.toContain("0.00%");
    expect(coverage?.textContent).not.toContain("100.00%");

    // Zero capital and zero costed amount: no margin and no margin percentage.
    expect(kpiValue("PO margin")).toBe("Rp0");
    expect(kpiValue("PO margin %")).toBe("-");
    expect(
      view.querySelector<HTMLElement>("[data-report-extra-expense]")?.textContent
    ).toContain("Rp1.000.000");
  });

  it("leaves an all-quotation range reading exactly as before", async () => {
    await render({ filters: BASE_FILTERS, report: purchaseOrderReportFixture() });
    const view = overview();

    expect(view.querySelector("[data-report-extra-expense]")).toBeNull();
    const coverage = view.querySelector<HTMLElement>("[data-report-coverage]");
    expect(coverage?.textContent).toContain(
      "Coverage: 90.00% of the amount is costed"
    );
    expect(coverage?.textContent).not.toContain("non-extra");
    expect(coverage?.textContent).not.toContain("Extra expense");
  });
});
