// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrencyInfo } from "../format";
import {
  purchaseOrderReportYearFixture,
} from "../poReportFixtures";
import type { PurchaseOrderReportData } from "../poReport";
import type { ReportFilterState } from "../poReportPage";
import {
  PurchaseOrderReportsView,
  type PurchaseOrderReportsViewProps,
} from "./PurchaseOrderReportsPage";

// v0.24.0-rc3 shell: the Reports page is a Performance | Fulfillment tab
// workspace. Performance is a vertical stack of separate cards in one order;
// Fulfillment is its own panel. The chart is mocked only to observe the prop it
// receives; every other piece is the real presentational view.

const { chartProps } = vi.hoisted(() => ({
  chartProps: vi.fn(),
}));

vi.mock("./PurchaseOrderReportChart", async () => {
  const React = await import("react");
  return {
    PurchaseOrderReportChart: (props: Record<string, unknown>) => {
      chartProps(props);
      return React.createElement("div", {
        "data-report-chart": "",
        "data-report-chart-embedded": "",
        "data-margin-scope-label": props.marginScopeLabel as string,
      });
    },
  };
});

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

const FILTERS: ReportFilterState = {
  preset: "this-year",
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
  chartProps.mockReset();
  Element.prototype.scrollIntoView = () => undefined;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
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

function makeReport(
  overrides: Partial<PurchaseOrderReportData> = {}
): PurchaseOrderReportData {
  const report = purchaseOrderReportYearFixture();
  report.notes = [{ code: "scope", text: "A report note." }];
  return { ...report, ...overrides };
}

function viewProps(
  overrides: Partial<PurchaseOrderReportsViewProps> = {}
): PurchaseOrderReportsViewProps {
  return {
    filters: FILTERS,
    report: makeReport(),
    loading: false,
    stale: false,
    error: "",
    validation: "",
    catalogue: [IDR],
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
    fulfillment: <div data-testid="fulfillment-body">Fulfillment body</div>,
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

function tab(name: "Performance" | "Fulfillment"): HTMLButtonElement {
  const found = Array.from(
    container.querySelectorAll<HTMLButtonElement>('[role="tab"]')
  ).find((node) => node.textContent?.trim() === name);
  if (found === undefined) throw new Error(`no tab ${name}`);
  return found;
}

function panel(name: "performance" | "fulfillment"): HTMLElement {
  const found = container.querySelector<HTMLElement>(
    `[data-report-tabpanel="${name}"]`
  );
  if (found === null) throw new Error(`no ${name} panel`);
  return found;
}

describe("Reports shell (v0.24.0-rc3)", () => {
  it("stacks Overview, Pipeline/Variance, Chart, Periods, Categories and Notes as separate sections", async () => {
    await renderView();
    const sections = Array.from(
      container.querySelectorAll<HTMLElement>("[data-report-section]")
    ).map((node) => node.getAttribute("data-report-section"));
    expect(sections).toEqual([
      "overview",
      "pipeline",
      "chart",
      "periods",
      "categories",
      "notes",
    ]);

    const overview = container.querySelector<HTMLElement>(
      "[data-report-overview]"
    );
    expect(overview?.querySelector("[data-report-chart]")).toBeNull();
    expect(overview?.querySelector("[data-report-pipeline-card]")).toBeNull();
    expect(overview?.querySelector("[data-report-variance-card]")).toBeNull();
  });

  it("switches between Performance and Fulfillment by click and arrow keys, keeping the choice through re-renders", async () => {
    const value = await renderView();
    const tablist = container.querySelector('[role="tablist"]');
    expect(tablist).not.toBeNull();
    expect(tab("Performance").getAttribute("aria-selected")).toBe("true");
    expect(tab("Fulfillment").getAttribute("aria-selected")).toBe("false");
    expect(panel("performance").hidden).toBe(false);
    expect(panel("fulfillment").hidden).toBe(true);
    expect(panel("performance").contains(tablist!)).toBe(false);

    await act(async () => {
      tab("Fulfillment").click();
    });
    await flush();
    expect(tab("Fulfillment").getAttribute("aria-selected")).toBe("true");
    expect(panel("performance").hidden).toBe(true);
    expect(panel("fulfillment").hidden).toBe(false);
    expect(panel("fulfillment").textContent).toContain("Fulfillment body");

    // Arrow keys move and activate the adjacent tab.
    await act(async () => {
      tab("Fulfillment").dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })
      );
    });
    await flush();
    expect(tab("Performance").getAttribute("aria-selected")).toBe("true");
    expect(panel("performance").hidden).toBe(false);
    expect(panel("fulfillment").hidden).toBe(true);

    await act(async () => {
      tab("Performance").dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })
      );
    });
    await flush();
    expect(tab("Fulfillment").getAttribute("aria-selected")).toBe("true");
    expect(panel("fulfillment").hidden).toBe(false);

    // A re-render with new filter/report props keeps the selected tab.
    await act(async () => {
      root.render(
        <PurchaseOrderReportsView
          {...value}
          filters={{ ...FILTERS, from: "2026-02-01" }}
          loading
          stale
        />
      );
    });
    await flush();
    expect(tab("Fulfillment").getAttribute("aria-selected")).toBe("true");
    expect(panel("fulfillment").hidden).toBe(false);
    expect(panel("performance").hidden).toBe(true);
  });

  it("passes the per-period margin scope label for all categories vs one category", async () => {
    await renderView();
    expect(chartProps.mock.calls.at(-1)?.[0]).toMatchObject({
      marginScopeLabel: "Overall PO margin % (per period)",
    });

    const restricted = makeReport();
    restricted.filter = { ...restricted.filter, category: "FM" };
    await renderView({
      filters: { ...FILTERS, category: "FM" },
      report: restricted,
    });
    expect(chartProps.mock.calls.at(-1)?.[0]).toMatchObject({
      marginScopeLabel: "PO margin % — Facility Management",
    });
  });
});
