// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, Profiler } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrencyInfo } from "../format";
import { normalizePurchaseOrderReport } from "../poReport";
import type { PurchaseOrderReportData } from "../poReport";
import { purchaseOrderReportFixture, purchaseOrderReportMonthFixture, purchaseOrderReportYearFixture } from "../poReportFixtures";
import type { ReportPeriodMode } from "../poReportPage";
import {
  buildReportChart,
  CHART_HEIGHT,
  layoutReportChart,
} from "../poReportChart";
import { PurchaseOrderReportChart } from "./PurchaseOrderReportChart";

// Issue #631: the chart is a single SVG with one hover overlay, one tooltip and
// one keyboard cursor. These tests drive the real component in jsdom: pointer,
// touch and keyboard share the same nearest-bucket selection, null is a gap,
// projected marks are unmistakably not actual, and motion is only on a fresh
// data identity.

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

// jsdom gives import.meta.url an http scheme, so resolve from the frontend
// working directory (the Vitest root) as the snapshot parity test does.
const SHARED = JSON.parse(
  readFileSync(
    path.resolve(
      process.cwd(),
      "../backend/render/report/testdata/report_snapshot.json"
    ),
    "utf8"
  )
) as { report: Parameters<typeof normalizePurchaseOrderReport>[0] };

const originalMatchMedia = window.matchMedia;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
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
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  window.matchMedia = originalMatchMedia;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function useReducedMotion(matches: boolean): void {
  window.matchMedia = ((query: string) => ({
    matches: matches && query.includes("prefers-reduced-motion"),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

async function render(
  report: PurchaseOrderReportData,
  currency: CurrencyInfo | null = IDR,
  period: ReportPeriodMode | null = null,
  onPeriodChange: (period: ReportPeriodMode | null) => void = () => undefined,
  marginScopeLabel?: string,
  // Issue #724: the chart draws every category line by default. These tests
  // start from no category line unless they name one, so the geometry they
  // compare against is buildReportChart(report, []).
  initialVisibleCategories: readonly string[] | undefined = []
): Promise<void> {
  await act(async () => {
    root.render(
      <PurchaseOrderReportChart
        report={report}
        currency={currency}
        period={period}
        onPeriodChange={onPeriodChange}
        marginScopeLabel={marginScopeLabel}
        initialVisibleCategories={initialVisibleCategories}
      />
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function figure(): HTMLElement {
  const found = container.querySelector<HTMLElement>("[data-report-chart]");
  if (found === null) throw new Error("no chart card");
  return found;
}

function svg(): SVGSVGElement {
  const found = container.querySelector<SVGSVGElement>("svg[data-chart-svg]");
  if (found === null) throw new Error("no chart svg");
  return found;
}

function surface(): HTMLElement {
  const found = container.querySelector<HTMLElement>("[data-chart-surface]");
  if (found === null) throw new Error("no chart surface");
  return found;
}

function pointer(
  type: string,
  options: {
    clientX: number;
    clientY?: number;
    pointerType?: string;
    relatedTarget?: EventTarget | null;
  }
): Event {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: options.clientX,
    clientY: options.clientY ?? 0,
    relatedTarget: options.relatedTarget ?? null,
  });
  Object.defineProperty(event, "pointerType", {
    value: options.pointerType ?? "mouse",
  });
  return event;
}

function moveTo(
  index: number,
  report: PurchaseOrderReportData,
  clientY = 120
): void {
  const model = buildReportChart(report, []);
  const layout = layoutReportChart(model, 960);
  act(() => {
    surface().dispatchEvent(
      pointer("pointermove", { clientX: layout.centers[index], clientY })
    );
  });
}

function tooltip(): HTMLElement | null {
  return container.querySelector<HTMLElement>("[data-chart-tooltip]");
}

function key(target: Element, value: string): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: value, bubbles: true })
    );
  });
}

function sharedMonthly(): PurchaseOrderReportData {
  return normalizePurchaseOrderReport(SHARED.report);
}

describe("Purchase order performance chart (issue #631)", () => {
  it("renders both labelled axes, grouped money columns and a percentage line", async () => {
    const report = purchaseOrderReportFixture();
    await render(report);

    expect(figure().textContent).toContain("Money");
    expect(figure().textContent).toContain("Overall PO margin %");
    const moneyAxis = svg().querySelector('[data-chart-axis="money"]');
    const percentAxis = svg().querySelector('[data-chart-axis="percent"]');
    expect(moneyAxis).not.toBeNull();
    expect(percentAxis).not.toBeNull();
    expect(moneyAxis?.textContent).toContain("Rp");
    expect(percentAxis?.textContent).toContain("%");

    const actual = svg().querySelectorAll('[data-chart-bucket][data-projected="false"]');
    expect(actual).toHaveLength(report.periods.length);
    for (const bucket of Array.from(actual)) {
      expect(bucket.querySelector('[data-series="amount"]')).not.toBeNull();
      expect(bucket.querySelector('[data-series="capital"]')).not.toBeNull();
      expect(bucket.querySelector('[data-series="margin"]')).not.toBeNull();
    }
    const line = svg().querySelector<SVGPathElement>("[data-chart-margin-line]");
    expect(line).not.toBeNull();
    expect(line?.getAttribute("d")).not.toContain("C");
    expect(line?.getAttribute("d")).not.toContain("Q");
  });

  it("draws the uncosted part as a hatch inside the amount column, not above it", async () => {
    const report = purchaseOrderReportFixture();
    await render(report);
    const hatched = svg().querySelector<SVGRectElement>("[data-chart-uncosted]");
    expect(hatched).not.toBeNull();
    const amount = hatched?.parentElement?.querySelector<SVGRectElement>(
      '[data-series="amount"]'
    );
    expect(amount).not.toBeNull();
    const y = Number(hatched?.getAttribute("y"));
    const height = Number(hatched?.getAttribute("height"));
    const amountY = Number(amount?.getAttribute("y"));
    const amountHeight = Number(amount?.getAttribute("height"));
    expect(y).toBeGreaterThanOrEqual(amountY - 0.01);
    expect(y + height).toBeLessThanOrEqual(amountY + amountHeight + 0.01);
    expect(hatched?.getAttribute("fill")).toContain("url(#");
  });

  it("leaves a real gap where a period's margin percentage is null", async () => {
    const report = purchaseOrderReportFixture();
    report.periods[3] = { ...report.periods[3], marginBps: null };
    await render(report);
    const line = svg().querySelector<SVGPathElement>(
      "[data-chart-margin-line]"
    );
    expect(line).not.toBeNull();
    const path = line?.getAttribute("d") ?? "";
    expect(path.match(/M/g)).toHaveLength(2);
    expect(path).not.toContain("C");
    expect(path).not.toContain("Q");
    expect(svg().querySelector("[data-chart-latest-margin]")).not.toBeNull();
  });

  it("places the latest margin label at its real point, not at the clipped top", async () => {
    const report = purchaseOrderReportFixture();
    await render(report);
    const points = svg().querySelectorAll("[data-chart-margin-point]");
    const lastPoint = points[points.length - 1];
    const label = svg().querySelector("[data-chart-latest-margin]");
    if (lastPoint === undefined || label === null) {
      throw new Error("expected the margin line and its latest label");
    }
    const cy = Number(lastPoint.getAttribute("cy"));
    const y = Number(label.getAttribute("y"));
    expect(Number.isFinite(cy)).toBe(true);
    // 10.77% sits inside a 0-30% lower panel; a basis-point/percent mix put
    // it at cy=-8148 and clamped the label to the top edge.
    expect(cy).toBeGreaterThan(0);
    expect(Math.abs(y - (cy + 3.5))).toBeLessThan(1);
  });

  it("shows one overlay and one tooltip with every actual metric on hover", async () => {
    const report = purchaseOrderReportFixture();
    await render(report);
    moveTo(0, report);

    expect(svg().querySelectorAll("[data-chart-hover-band]")).toHaveLength(1);
    const tip = tooltip();
    expect(tip).not.toBeNull();
    const text = tip?.textContent ?? "";
    for (const label of [
      "PO count",
      "Amount",
      "Costed",
      "Uncosted",
      "Capital",
      "Margin",
      "PO margin %",
      "Coverage",
    ]) {
      expect(text).toContain(label);
    }
    expect(text).toContain("Rp");
    expect(text).toContain("Jan 2026");
  });

  it("taps a point on touch, keeps the tooltip and leaves vertical panning alone", async () => {
    const report = purchaseOrderReportFixture();
    await render(report);
    expect(surface().style.touchAction).toBe("pan-x pan-y");
    const model = buildReportChart(report, []);
    const layout = layoutReportChart(model, 960);

    act(() => {
      surface().dispatchEvent(
        pointer("pointerdown", {
          clientX: layout.centers[2],
          pointerType: "touch",
        })
      );
    });
    expect(tooltip()?.textContent).toContain("Mar 2026");

    act(() => {
      surface().dispatchEvent(
        pointer("pointerleave", { clientX: layout.centers[2], pointerType: "touch" })
      );
    });
    expect(tooltip()?.textContent).toContain("Mar 2026");
  });

  it("toggles category lines from the legend and rescales only the percentage axis", async () => {
    const report = sharedMonthly();
    report.categorySeries[0].marginBps[0] = 12_000;
    await render(report);

    const moneyBefore = svg().querySelector('[data-chart-axis="money"]')?.textContent;
    const percentBefore = svg().querySelector('[data-chart-axis="percent"]')?.textContent;
    expect(svg().querySelector('[data-category-line="FM"]')).toBeNull();

    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-category-toggle="FM"]'
    );
    expect(toggle).not.toBeNull();
    expect(toggle?.getAttribute("aria-pressed")).toBe("false");
    await act(async () => {
      toggle?.click();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(toggle?.getAttribute("aria-pressed")).toBe("true");
    expect(svg().querySelector('[data-category-line="FM"]')).not.toBeNull();
    expect(svg().querySelector('[data-chart-axis="money"]')?.textContent).toBe(
      moneyBefore
    );
    expect(svg().querySelector('[data-chart-axis="percent"]')?.textContent).not.toBe(
      percentBefore
    );
    // FM is the solid category line; the others carry dash patterns.
    expect(
      svg()
        .querySelector('[data-category-line="FM"]')
        ?.getAttribute("stroke-dasharray")
    ).toBeNull();

    await act(async () => {
      toggle?.click();
    });
    expect(toggle?.getAttribute("aria-pressed")).toBe("false");
    expect(svg().querySelector('[data-category-line="FM"]')).toBeNull();
  });

  it("draws month ghost days distinctly after the last actual day, with a range whisker and divider", async () => {
    const report = purchaseOrderReportMonthFixture();
    await render(report, IDR, "month");

    const actual = svg().querySelectorAll(
      '[data-chart-bucket][data-projected="false"]'
    );
    expect(actual).toHaveLength(19);
    const projected = svg().querySelectorAll(
      '[data-chart-bucket][data-projected="true"]'
    );
    expect(projected).toHaveLength(11);
    for (const bucket of Array.from(projected)) {
      expect(bucket.querySelector('[data-series="amount"]')).not.toBeNull();
      for (const bar of Array.from(
        bucket.querySelectorAll<SVGRectElement>("[data-series]")
      )) {
        expect(bar.getAttribute("fill")).toContain("url(#");
        expect(bar.getAttribute("stroke-dasharray")).toBe("3 2");
      }
    }
    const ranges = svg().querySelectorAll("[data-chart-band]");
    expect(ranges).toHaveLength(11);
    for (const range of Array.from(ranges)) {
      expect(range.querySelectorAll("line")).toHaveLength(3);
      expect(range.getAttribute("data-bucket-index")).not.toBeNull();
    }
    expect(svg().querySelector("[data-chart-divider]")).not.toBeNull();
    expect(svg().querySelector("[data-chart-divider-label]")).not.toBeNull();
    expect(figure().textContent).toContain("never included in actual totals");
    const labels = Array.from(
      svg().querySelectorAll('[data-chart-axis="x"] text')
    ).map((node) => node.textContent);
    expect(labels[0]).toBe("1");
    expect(labels.at(-1)).toBe("30");
  });

  it("keeps the ghost tooltip to low, base, high, sample and basis, never a PO count", async () => {
    const report = purchaseOrderReportMonthFixture();
    await render(report, IDR, "month");
    const chart = svg();
    act(() => {
      chart.focus();
    });
    key(chart, "End");
    const text = tooltip()?.textContent ?? "";
    for (const label of [
      "Amount low",
      "Amount base",
      "Amount high",
      "Sample",
      "Basis",
      "Projected",
    ]) {
      expect(text).toContain(label);
    }
    expect(text).not.toContain("PO count");
    expect(text).not.toContain("Coverage");
  });

  it("shows an unavailable current-period reason and its real sample, with no flat line", async () => {
    const report = purchaseOrderReportMonthFixture();
    report.currentProjection.status = "unavailable";
    report.currentProjection.reason = "insufficient_days";
    report.currentProjection.buckets = [];
    await render(report, IDR, "month");

    expect(figure().textContent).toContain("Not enough elapsed days");
    expect(figure().textContent).toContain("19 elapsed days");
    expect(figure().textContent).toContain("12 POs observed");
    expect(svg().querySelectorAll('[data-projected="true"]')).toHaveLength(0);
    expect(svg().querySelector("[data-chart-band]")).toBeNull();
    expect(
      container.querySelector("[data-report-projection-summary]")
        ?.getAttribute("data-projection-status")
    ).toBe("unavailable");
  });

  it("names the current-period boundary instead of inventing a quarterly series", async () => {
    const report = purchaseOrderReportFixture();
    report.filter.bucket = "quarter";
    await render(report);

    expect(figure().textContent).toContain(
      "Current-period projections appear in the Month and Year views"
    );
    expect(svg().querySelectorAll('[data-projected="true"]')).toHaveLength(0);
    expect(svg().querySelector("[data-chart-divider]")).toBeNull();
  });

  it("stacks the current month's remainder as a translucent ghost segment and ghosts the later month", async () => {
    const report = purchaseOrderReportYearFixture();
    await render(report, IDR, "year");

    const november = svg().querySelector(
      '[data-chart-bucket][data-bucket-index="10"]'
    );
    expect(november).not.toBeNull();
    const remainder = november?.querySelector("[data-chart-remainder]");
    expect(remainder).not.toBeNull();
    expect(remainder?.querySelector('[data-series-remainder="amount"]')).not.toBeNull();
    expect(remainder?.querySelector('[data-series-remainder="capital"]')).not.toBeNull();
    expect(remainder?.querySelector('[data-series-remainder="margin"]')).not.toBeNull();
    expect(remainder?.getAttribute("opacity")).toBe("0.8");
    expect(
      remainder
        ?.querySelector('[data-series-remainder="amount"]')
        ?.getAttribute("fill")
    ).toContain("url(#");
    expect(svg().querySelector("[data-chart-remainder-band]")).not.toBeNull();
    expect(
      svg().querySelector('[data-chart-bucket][data-projected="true"]')
        ?.getAttribute("data-bucket-index")
    ).toBe("11");

    const summary = container.querySelector(
      "[data-report-projection-summary]"
    );
    expect(summary?.textContent).toContain("Rest of this month");
    expect(summary?.textContent).toContain("Low");
    expect(summary?.textContent).toContain("Base");
    expect(summary?.textContent).toContain("High");
    expect(summary?.textContent).toContain("Per remaining month");
    expect(summary?.textContent).toContain("Updates as data arrives");
  });

  it("renders a Month/Year toggle that reports the chosen period", async () => {
    const onPeriodChange = vi.fn();
    const report = purchaseOrderReportMonthFixture();
    await render(report, IDR, "month", onPeriodChange);

    const monthButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Month view"]'
    );
    const yearButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Year view"]'
    );
    expect(monthButton?.getAttribute("aria-pressed")).toBe("true");
    expect(yearButton?.getAttribute("aria-pressed")).toBe("false");

    await act(async () => {
      yearButton?.click();
    });
    expect(onPeriodChange).toHaveBeenCalledWith("year");
  });

  it("shows the projection summary's low, base, high and basis for Month mode", async () => {
    const report = purchaseOrderReportMonthFixture();
    await render(report, IDR, "month");

    const summary = container.querySelector(
      "[data-report-projection-summary]"
    );
    const text = summary?.textContent ?? "";
    expect(text).toContain("Month view, daily buckets");
    expect(text).toContain("Per remaining day");
    expect(text).toContain("Low");
    expect(text).toContain("Base");
    expect(text).toContain("High");
    expect(text).toContain("19 elapsed days");
    expect(text).toContain("12 POs observed");
    expect(text).toContain("as of 19 Nov 2026");
    expect(text).toContain("Updates as data arrives");
    expect(text).toContain("never enter the KPIs");
  });

  it("states the reason instead of low, base or high when the projection is unavailable", async () => {
    const report = purchaseOrderReportMonthFixture();
    report.currentProjection.status = "unavailable";
    report.currentProjection.reason = "insufficient_days";
    report.currentProjection.buckets = [];
    await render(report, IDR, "month");

    const summary = container.querySelector(
      "[data-report-projection-summary]"
    );
    expect(summary?.getAttribute("data-projection-reason")).toBe(
      "insufficient_days"
    );
    expect(summary?.textContent).toContain("Not enough elapsed days");
    expect(summary?.textContent).not.toContain("Per remaining day");
  });

  it("moves one keyboard cursor with the arrow keys and exposes the table link", async () => {
    const report = purchaseOrderReportFixture();
    await render(report);
    const chart = svg();
    expect(chart.getAttribute("tabindex")).toBe("0");
    expect(chart.querySelectorAll("[tabindex]")).toHaveLength(0);

    act(() => {
      chart.focus();
    });
    // Focusing the chart places the one cursor on the first period.
    expect(tooltip()?.textContent).toContain("Jan 2026");
    key(chart, "ArrowRight");
    expect(tooltip()?.textContent).toContain("Feb 2026");
    key(chart, "End");
    expect(tooltip()?.textContent).toContain("Nov 2026");
    key(chart, "Escape");
    expect(tooltip()).toBeNull();

    const link = container.querySelector<HTMLAnchorElement>(
      'a[href="#report-period-table"]'
    );
    expect(link).not.toBeNull();
    expect(link?.textContent).toContain("Period table");
  });

  it("renders the final state immediately under reduced motion", async () => {
    useReducedMotion(true);
    const report = purchaseOrderReportFixture();
    await render(report);

    const marks = svg().querySelector("[data-chart-marks]");
    expect(marks?.getAttribute("data-chart-motion")).toBe("static");
    expect(svg().querySelector(".report-chart-column-in")).toBeNull();
    expect(svg().querySelector(".report-chart-line-in")).toBeNull();
  });

  it("animates a fresh data identity once, not on hover, resize or a parent re-render", async () => {
    const report = purchaseOrderReportFixture();
    await render(report);
    const marks = svg().querySelector("[data-chart-marks]");
    expect(marks?.getAttribute("data-chart-motion")).toBe("run");
    expect(svg().querySelector(".report-chart-column-in")).not.toBeNull();

    moveTo(1, report);
    await act(async () => {
      root.render(<PurchaseOrderReportChart report={report} currency={IDR} />);
    });
    expect(svg().querySelector("[data-chart-marks]")).toBe(marks);

    const changed = purchaseOrderReportFixture();
    changed.filter.bucket = "year";
    await act(async () => {
      root.render(<PurchaseOrderReportChart report={changed} currency={IDR} />);
    });
    expect(svg().querySelector("[data-chart-marks]")).not.toBe(marks);
    expect(svg().querySelector(".report-chart-column-in")).not.toBeNull();
  });

  it("keeps SVG hatch and clip ids unique when two charts are mounted", async () => {
    await act(async () => {
      root.render(
        <div>
          <PurchaseOrderReportChart report={purchaseOrderReportFixture()} currency={IDR} />
          <PurchaseOrderReportChart report={purchaseOrderReportFixture()} currency={IDR} />
        </div>
      );
    });
    const ids = Array.from(
      container.querySelectorAll<SVGElement>("pattern[id], clipPath[id]")
    ).map((node) => node.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("contains a 120-bucket chart in a horizontal scroll container with thinned labels", async () => {
    const report = purchaseOrderReportFixture();
    report.periods = Array.from({ length: 120 }, (_, index) => {
      const year = 2005 + Math.floor(index / 12);
      const month = String((index % 12) + 1).padStart(2, "0");
      return {
        periodStart: `${year}-${month}-01`,
        partial: false,
        inProgress: false,
        poCount: 1,
        amountMinor: 1_000_000 + index,
        costedMinor: 1_000_000 + index,
        uncostedMinor: 0,
        extraExpenseMinor: 0,
        capitalMinor: 800_000,
        marginMinor: 200_000 + index,
        marginBps: 2500,
        coverageBps: 10_000,
      };
    });
    report.categorySeries = [];
    report.projection.monthly.buckets = [];
    report.projection.yearly.buckets = [];
    await render(report);

    expect(surface().className).toContain("overflow-x-auto");
    expect(Number(svg().getAttribute("width"))).toBeGreaterThan(960);
    const labels = svg().querySelectorAll('[data-chart-axis="x"] text');
    expect(labels.length).toBeLessThan(120);
    expect(labels.length).toBeGreaterThan(4);
    expect(labels[labels.length - 1]?.textContent).toBe("Dec 14");
    expect(surface().style.touchAction).toBe("pan-x pan-y");
  });

  it("states plainly when the report currency is not in the catalogue", async () => {
    await render(purchaseOrderReportFixture(), null);
    expect(figure().textContent).toContain(
      "not in this app's currency catalogue"
    );
    expect(container.querySelector("[data-chart-axis]")).toBeNull();
    expect(container.querySelector("[data-chart-tooltip]")).toBeNull();
  });

  it("never emits NaN geometry for an empty or all-zero snapshot", async () => {
    const report = purchaseOrderReportFixture();
    report.periods = report.periods.map((period) => ({
      ...period,
      amountMinor: 0,
      costedMinor: 0,
      uncostedMinor: 0,
      capitalMinor: 0,
      marginMinor: 0,
      marginBps: null,
      coverageBps: null,
    }));
    report.projection.monthly.buckets = [];
    report.projection.yearly.buckets = [];
    report.categorySeries = [];
    await render(report);

    expect(svg().innerHTML).not.toContain("NaN");
    expect(svg().innerHTML).not.toContain("Infinity");
    // A real zero is a measured value, not a missing one: no column rect is
    // drawn for a zero bar, and the money axis still prints its zero tick.
    expect(svg().querySelectorAll("rect[data-series]")).toHaveLength(0);
    const moneyLabels = [...svg().querySelectorAll('[data-chart-axis="money"] text')].map(
      (node) => node.textContent
    );
    expect(moneyLabels).toContain("Rp0");
    // No capital means no defined margin percentage: the line is absent rather
    // than drawn on the zero baseline.
    expect(svg().querySelector("[data-chart-margin-line]")).toBeNull();
  });
});

function domRect(width: number, height: number): DOMRect {
  return {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect;
}

function mockRects(
  surfaceSize: { width: number; height: number },
  tooltipSize: { width: number; height: number }
): void {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.hasAttribute("data-chart-tooltip")) {
        return domRect(tooltipSize.width, tooltipSize.height);
      }
      return domRect(surfaceSize.width, surfaceSize.height);
    }
  );
}

function transformOf(element: HTMLElement): { x: number; y: number } {
  const match = /translate3d\((-?[\d.]+)px,\s*(-?[\d.]+)px/.exec(
    element.style.transform
  );
  if (match === null) {
    throw new Error(`no translate3d transform: ${element.style.transform}`);
  }
  return { x: Number(match[1]), y: Number(match[2]) };
}

function installFrames(): {
  request: ReturnType<typeof vi.fn>;
  cancel: ReturnType<typeof vi.fn>;
  flush: () => void;
  pending: Map<number, FrameRequestCallback>;
} {
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  const request = vi.fn((callback: FrameRequestCallback) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, callback);
    return id;
  });
  const cancel = vi.fn((id: number) => {
    pending.delete(id);
  });
  vi.stubGlobal("requestAnimationFrame", request);
  vi.stubGlobal("cancelAnimationFrame", cancel);
  const flush = () => {
    const callbacks = [...pending.values()];
    pending.clear();
    act(() => {
      for (const callback of callbacks) callback(0);
    });
  };
  return { request, cancel, flush, pending };
}

describe("margin vocabulary in the chart (rc3 A2)", () => {
  it("names the all-categories legend, margin panel axis, latest annotation and tooltip row", async () => {
    const report = purchaseOrderReportFixture();
    await render(report);
    const legend = container.querySelector('[aria-label="Chart legend"]')?.textContent ?? "";
    expect(legend).toContain("Overall PO margin % (per period)");
    expect(legend).toContain("Money");
    expect(legend).toContain("Margin %");
    expect(
      svg().querySelector('[data-chart-panel-label="margin"]')?.textContent
    ).toBe("Overall PO margin % (per period)");
    expect(figure().textContent).not.toContain("right axis");
    expect(legend).not.toContain("PO margin % —");
    const latest = svg().querySelector("[data-chart-latest-margin]")?.textContent ?? "";
    expect(latest).toMatch(/^PO margin % \d/);
    moveTo(0, report);
    const text = tooltip()?.textContent ?? "";
    expect(text).toContain("PO margin %");
    expect(text).not.toContain("Overall PO margin %");
    expect(text).not.toContain("Margin %");
  });

  it("uses the filtered category legend label from marginScopeLabel and derives it when absent", async () => {
    const report = purchaseOrderReportFixture();
    report.filter.category = "FM";
    await render(
      report,
      IDR,
      null,
      () => undefined,
      "PO margin % — Facility Management"
    );
    const legend = container.querySelector('[aria-label="Chart legend"]')?.textContent ?? "";
    expect(legend).toContain("PO margin % — Facility Management");
    expect(legend).not.toContain("Overall PO margin % (per period)");
    expect(
      svg().querySelector('[data-chart-panel-label="margin"]')?.textContent
    ).toBe("PO margin % — Facility Management");
    expect(figure().textContent).not.toContain("right axis");
    moveTo(0, report);
    expect(tooltip()?.textContent).toContain("PO margin %");

    await act(async () => {
      root.render(<PurchaseOrderReportChart report={report} currency={IDR} />);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const derived = container.querySelector('[aria-label="Chart legend"]')?.textContent ?? "";
    expect(derived).toContain("PO margin % — Facility Management");
    expect(derived).not.toContain("Overall PO margin % (per period)");
  });
});

describe("tooltip card placement and interaction (rc3 A3)", () => {
  it("follows pointer moves through a ref without re-rendering the component", async () => {
    const report = purchaseOrderReportFixture();
    let renders = 0;
    await act(async () => {
      root.render(
        <Profiler
          id="chart-profiler"
          onRender={() => {
            renders += 1;
          }}
        >
          <PurchaseOrderReportChart report={report} currency={IDR} />
        </Profiler>
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    mockRects({ width: 960, height: 300 }, { width: 200, height: 150 });
    const frames = installFrames();
    const model = buildReportChart(report, []);
    const layout = layoutReportChart(model, 960);
    const center = layout.centers[1];
    act(() => {
      surface().dispatchEvent(
        pointer("pointermove", { clientX: center, clientY: 100 })
      );
    });
    frames.flush();
    expect(tooltip()).not.toBeNull();
    renders = 0;
    const transforms = new Set<string>();
    for (let step = 0; step < 200; step += 1) {
      const dx = ((step % 23) - 11) * 0.4;
      const dy = (step % 17) * 0.5;
      act(() => {
        surface().dispatchEvent(
          pointer("pointermove", {
            clientX: center + dx,
            clientY: 100 + dy,
          })
        );
      });
      frames.flush();
      transforms.add(tooltip()!.style.transform);
    }
    expect(renders).toBe(0);
    expect(tooltip()?.textContent).toContain("Feb 2026");
    expect(transforms.size).toBeGreaterThan(1);
  });

  it("flips left and above near edges and clamps inside the chart", async () => {
    mockRects({ width: 320, height: CHART_HEIGHT }, { width: 200, height: 150 });
    const frames = installFrames();
    const report = purchaseOrderReportFixture();
    await render(report);

    act(() => {
      surface().dispatchEvent(
        pointer("pointermove", { clientX: 310, clientY: 500 })
      );
    });
    frames.flush();
    let pos = transformOf(tooltip()!);
    expect(pos.x).toBe(96); // 310 - 14 - 200, flipped left
    expect(pos.y).toBe(336); // 500 - 14 - 150, flipped above
    expect(pos.x + 200).toBeLessThanOrEqual(320 - 8);
    expect(pos.y + 150).toBeLessThanOrEqual(CHART_HEIGHT - 8);

    act(() => {
      surface().dispatchEvent(
        pointer("pointermove", { clientX: 120, clientY: CHART_HEIGHT + 30 })
      );
    });
    frames.flush();
    pos = transformOf(tooltip()!);
    expect(pos.x).toBe(8); // flipped left would be -94, clamped
    // Flipped above would be CHART_HEIGHT + 30 - 14 - 150; the card is
    // clamped to end 8px inside the chart.
    expect(pos.y).toBe(CHART_HEIGHT - 150 - 8);
    expect(pos.y + 150).toBeLessThanOrEqual(CHART_HEIGHT - 8);
  });

  it("clamps the tooltip width to the measured chart width minus 16", async () => {
    mockRects({ width: 240, height: 300 }, { width: 200, height: 150 });
    const report = purchaseOrderReportFixture();
    await render(report);
    moveTo(0, report, 50);
    const tip = tooltip()!;
    expect(parseFloat(tip.style.maxWidth)).toBe(224);
    expect(parseFloat(tip.style.maxWidth)).toBeLessThanOrEqual(280);
  });

  it("hides on leave and cancels a queued frame", async () => {
    const report = purchaseOrderReportFixture();
    const frames = installFrames();
    await render(report);
    const model = buildReportChart(report, []);
    const layout = layoutReportChart(model, 960);
    act(() => {
      surface().dispatchEvent(
        pointer("pointermove", { clientX: layout.centers[0], clientY: 80 })
      );
    });
    expect(frames.request).toHaveBeenCalledTimes(1);
    expect(tooltip()).not.toBeNull();
    act(() => {
      surface().dispatchEvent(
        pointer("pointerout", {
          clientX: layout.centers[0],
          relatedTarget: document.body,
        })
      );
    });
    expect(frames.cancel).toHaveBeenCalled();
    expect(frames.pending.size).toBe(0);
    expect(tooltip()).toBeNull();
  });

  it("cancels a queued frame when unmounted before it runs", async () => {
    const report = purchaseOrderReportFixture();
    const callbacks: FrameRequestCallback[] = [];
    const cancel = vi.fn();
    vi.stubGlobal(
      "requestAnimationFrame",
      vi.fn((callback: FrameRequestCallback) => {
        callbacks.push(callback);
        return 42;
      })
    );
    vi.stubGlobal("cancelAnimationFrame", cancel);
    await render(report);
    moveTo(0, report);
    expect(callbacks).toHaveLength(1);
    await act(async () => {
      root.render(null);
    });
    expect(cancel).toHaveBeenCalledWith(42);
    expect(() => callbacks[0](0)).not.toThrow();
  });

  it("anchors the same card at the focused bucket for keyboard inspection", async () => {
    mockRects({ width: 960, height: 516 }, { width: 200, height: 150 });
    const report = purchaseOrderReportFixture();
    await render(report);
    const model = buildReportChart(report, []);
    const layout = layoutReportChart(model, 960);
    act(() => {
      svg().focus();
    });
    const tip = tooltip();
    expect(tip).not.toBeNull();
    const first = transformOf(tip!);
    expect(first.x).toBe(Math.round(layout.centers[0] + 14));
    expect(first.y).toBeGreaterThanOrEqual(8);
    expect(first.y + 150).toBeLessThanOrEqual(516 - 8);
    key(svg(), "ArrowRight");
    const second = transformOf(tooltip()!);
    expect(second.x).toBe(Math.round(layout.centers[1] + 14));
    expect(tooltip()?.textContent).toContain("Feb 2026");
    key(svg(), "Escape");
    expect(tooltip()).toBeNull();
  });

  it("shows on touch at the bucket centre and hides on a tap elsewhere", async () => {
    mockRects({ width: 960, height: 300 }, { width: 200, height: 150 });
    const report = purchaseOrderReportFixture();
    await render(report);
    const model = buildReportChart(report, []);
    const layout = layoutReportChart(model, 960);
    act(() => {
      surface().dispatchEvent(
        pointer("pointerdown", {
          clientX: layout.centers[2],
          clientY: 140,
          pointerType: "touch",
        })
      );
    });
    expect(tooltip()?.textContent).toContain("Mar 2026");
    const anchored = transformOf(tooltip()!);
    expect(anchored.x).toBe(Math.round(layout.centers[2] + 14));
    act(() => {
      surface().dispatchEvent(
        pointer("pointermove", {
          clientX: layout.centers[2] + 5,
          clientY: 140,
          pointerType: "touch",
        })
      );
    });
    expect(tooltip()?.textContent).toContain("Mar 2026");
    act(() => {
      document.body.dispatchEvent(
        pointer("pointerdown", {
          clientX: 10,
          clientY: 10,
          pointerType: "touch",
        })
      );
    });
    expect(tooltip()).toBeNull();
  });

  it("draws an opaque dark card with ink labels and danger-negative values", async () => {
    mockRects({ width: 960, height: 300 }, { width: 200, height: 150 });
    const frames = installFrames();
    const report = purchaseOrderReportFixture();
    report.periods[0] = {
      ...report.periods[0],
      marginMinor: -5_000_000,
      marginBps: -1000,
    };
    await render(report);
    moveTo(0, report, 100);
    frames.flush();
    const tip = tooltip()!;
    expect(tip.className).toContain("bg-ink-950");
    expect(tip.className).toContain("text-ink-50");
    expect(tip.className).toContain("rounded-lg");
    expect(tip.className).toContain("shadow-pop");
    expect(tip.className).not.toContain("bg-white/95");
    expect(tip.className).not.toContain("backdrop-blur");
    expect(tip.textContent).toContain("Actual");
    const labels = Array.from(tip.querySelectorAll("dt"));
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      expect(label.className).toContain("text-ink-300");
    }
    const marginLabel = labels.find((label) => label.textContent === "Margin");
    if (marginLabel === undefined) throw new Error("no Margin row");
    const marginValue = marginLabel.nextElementSibling;
    expect(marginValue?.textContent).toContain("Rp-");
    expect(marginValue?.className).toContain("text-danger-300");
    expect(marginValue?.className).not.toContain("text-danger-700");
  });

  it("labels projected rows as estimates and the remainder rows as projected", async () => {
    const monthReport = purchaseOrderReportMonthFixture();
    await render(monthReport, IDR, "month");
    act(() => {
      svg().focus();
    });
    key(svg(), "End");
    const projectedText = tooltip()?.textContent ?? "";
    for (const label of [
      "Projected",
      "Estimate",
      "Amount low",
      "Amount base",
      "Amount high",
      "Capital",
      "Projected margin",
      "Projected margin %",
      "Sample",
      "Basis",
    ]) {
      expect(projectedText).toContain(label);
    }
    expect(projectedText).not.toContain("PO count");
    expect(projectedText).not.toContain("Coverage");

    const yearReport = purchaseOrderReportYearFixture();
    await act(async () => {
      root.render(
        <PurchaseOrderReportChart
          report={yearReport}
          currency={IDR}
          period="year"
        />
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    act(() => {
      svg().focus();
    });
    key(svg(), "End");
    key(svg(), "ArrowLeft");
    const actualText = tooltip()?.textContent ?? "";
    for (const label of [
      "In progress",
      "PO count",
      "Amount",
      "Costed",
      "Uncosted",
      "Capital",
      "Margin",
      "PO margin %",
      "Coverage",
      "Remainder low (projected)",
      "Remainder base (projected)",
      "Remainder high (projected)",
    ]) {
      expect(actualText).toContain(label);
    }
    expect(actualText).toContain("Nov 2026");
  });
});

describe("connected projection marks (rc3 A4)", () => {
  it("draws a distinct dashed path below margin and category lines inside the clip with no filled band", async () => {
    const report = purchaseOrderReportMonthFixture();
    report.categorySeries = [
      {
        businessCategory: "FM",
        marginBps: report.periods.map(() => 500),
      },
    ];
    await render(report, IDR, "month");
    const model = buildReportChart(report, []);
    const layout = layoutReportChart(model, 960);
    const line = svg().querySelector<SVGPathElement>(
      "[data-chart-projection-line]"
    );
    expect(line).not.toBeNull();
    expect(line?.getAttribute("d")).toBe(layout.projectionPath);
    expect(line?.getAttribute("fill")).toBe("none");
    expect(line?.getAttribute("stroke-dasharray")).toBeTruthy();
    expect(line?.getAttribute("stroke")).not.toBeNull();

    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-category-toggle="FM"]'
    );
    expect(toggle).not.toBeNull();
    await act(async () => {
      toggle?.click();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const projectionLine = svg().querySelector("[data-chart-projection-line]");
    const marginLine = svg().querySelector("[data-chart-margin-line]");
    const categoryLine = svg().querySelector('[data-category-line="FM"]');
    expect(projectionLine).not.toBeNull();
    expect(marginLine).not.toBeNull();
    expect(categoryLine).not.toBeNull();
    expect(projectionLine?.getAttribute("stroke")).not.toBe(
      marginLine?.getAttribute("stroke")
    );
    expect(projectionLine?.closest("[clip-path]")).not.toBeNull();
    expect(
      projectionLine!.compareDocumentPosition(marginLine!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      projectionLine!.compareDocumentPosition(categoryLine!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    for (const path of Array.from(svg().querySelectorAll("path"))) {
      expect(path.getAttribute("fill")).toBe("none");
    }
    expect(svg().querySelector("polygon")).toBeNull();
    expect(svg().querySelector("[data-chart-band] path")).toBeNull();
    expect(
      container.querySelector('[aria-label="Chart legend"]')?.textContent
    ).toContain("Projected (base)");
    expect(figure().textContent).toContain(
      "Projected figures are estimates; the margin line shows actual periods only."
    );
    const desc = svg().querySelector("desc")?.textContent ?? "";
    expect(desc).toContain("dashed base line");
    expect(desc).toContain("actual periods only");
  });

  it("connects the year view from November actual plus remainder base to December base", async () => {
    const report = purchaseOrderReportYearFixture();
    await render(report, IDR, "year");
    const model = buildReportChart(report, []);
    const layout = layoutReportChart(model, 960);
    const line = svg().querySelector("[data-chart-projection-line]");
    expect(line?.getAttribute("d")).toBe(layout.projectionPath);
    expect(layout.projectionPoints).toHaveLength(2);
    expect(layout.projectionPoints[0].x).toBeCloseTo(layout.centers[10], 9);
    expect(layout.projectionPoints[1].x).toBeCloseTo(layout.centers[11], 9);
    expect(line?.getAttribute("d")).toContain(
      `M ${layout.projectionPoints[0].x.toFixed(2)} ${layout.projectionPoints[0].y.toFixed(2)}`
    );
  });

  it("omits the projection mark and legend on a historical range", async () => {
    const report = purchaseOrderReportFixture();
    await render(report);
    expect(svg().querySelector("[data-chart-projection-line]")).toBeNull();
    expect(
      container.querySelector('[aria-label="Chart legend"]')?.textContent
    ).not.toContain("Projected (base)");
  });

  it("does not animate the projection line under reduced motion", async () => {
    useReducedMotion(true);
    await render(purchaseOrderReportMonthFixture(), IDR, "month");
    const line = svg().querySelector("[data-chart-projection-line]");
    expect(line).not.toBeNull();
    expect(line?.getAttribute("class") ?? "").not.toContain(
      "report-chart-line-in"
    );
    expect(
      svg().querySelector("[data-chart-marks]")?.getAttribute("data-chart-motion")
    ).toBe("static");
  });
});

describe("dedicated margin panel (issue #724)", () => {
  it("draws the margin panel with its own left percentage axis and a zero baseline", async () => {
    const report = sharedMonthly();
    const model = buildReportChart(report, []);
    const layout = layoutReportChart(model, 960);
    await render(report);

    const percentAxis = svg().querySelector('[data-chart-axis="percent"]');
    expect(percentAxis).not.toBeNull();
    const labels = Array.from(percentAxis!.querySelectorAll("text"));
    expect(labels.length).toBeGreaterThan(1);
    for (const label of labels) {
      expect(Number(label.getAttribute("x"))).toBeLessThan(layout.plot.x);
      expect(label.getAttribute("text-anchor")).toBe("end");
    }
    const lines = Array.from(percentAxis!.querySelectorAll("line"));
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      expect(Number(line.getAttribute("x1"))).toBe(layout.marginPlot.x);
      expect(Number(line.getAttribute("x2"))).toBe(
        layout.marginPlot.x + layout.marginPlot.width
      );
      expect(Number(line.getAttribute("y1"))).toBeGreaterThanOrEqual(
        layout.marginPlot.y - 0.01
      );
    }
    expect(
      percentAxis!.querySelector("[data-chart-zero-baseline]")
    ).not.toBeNull();
    expect(
      svg().querySelector('[data-chart-panel-label="money"]')?.textContent
    ).toContain("Money");
    expect(
      svg().querySelector('[data-chart-panel-label="margin"]')?.textContent
    ).toContain("Overall PO margin %");

    const xAxisLabel = svg().querySelector('[data-chart-axis="x"] text');
    expect(Number(xAxisLabel?.getAttribute("y"))).toBeGreaterThan(
      layout.marginPlot.y + layout.marginPlot.height
    );
  });

  it("highlights one visible category line from its chip and dims the others and the overall line", async () => {
    const report = sharedMonthly();
    report.categorySeries = [
      {
        businessCategory: "FM",
        marginBps: report.periods.map(() => 2_500),
      },
      {
        businessCategory: "FAB",
        marginBps: report.periods.map(() => 1_500),
      },
    ];
    await render(report, IDR, null, () => undefined, undefined, [
      "FM",
      "FAB",
    ]);
    const overall = () =>
      svg().querySelector('[data-chart-margin-series="overall"]');
    const fm = () => svg().querySelector('[data-category-series="FM"]');
    const fab = () => svg().querySelector('[data-category-series="FAB"]');
    expect(fm()?.getAttribute("opacity")).toBe("1");
    expect(fab()?.getAttribute("opacity")).toBe("1");
    expect(overall()?.getAttribute("opacity")).toBe("1");

    const chip = container.querySelector<HTMLButtonElement>(
      '[data-category-toggle="FM"]'
    );
    expect(chip).not.toBeNull();
    act(() => chip?.focus());
    expect(fm()?.getAttribute("opacity")).toBe("1");
    expect(fab()?.getAttribute("opacity")).toBe("0.25");
    expect(overall()?.getAttribute("opacity")).toBe("0.6");
    act(() => chip?.blur());
    expect(fab()?.getAttribute("opacity")).toBe("1");
    expect(overall()?.getAttribute("opacity")).toBe("1");

    act(() => {
      chip?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });
    expect(fab()?.getAttribute("opacity")).toBe("0.25");
    act(() => {
      chip?.dispatchEvent(
        new MouseEvent("mouseout", {
          bubbles: true,
          relatedTarget: document.body,
        })
      );
    });
    expect(fab()?.getAttribute("opacity")).toBe("1");
    expect(overall()?.getAttribute("opacity")).toBe("1");
  });

  it("lists the overall and visible category margin percentages sorted high to low with true clamped values", async () => {
    const report = purchaseOrderReportYearFixture();
    report.currentProjection.currentMonth!.actual.marginBps = 20_000;
    report.categorySeries = [
      {
        businessCategory: "FM",
        marginBps: report.periods.map(() => 3_000),
      },
      {
        businessCategory: "FAB",
        marginBps: report.periods.map(() => 4_000),
      },
    ];
    await render(report, IDR, "year", () => undefined, undefined, [
      "FM",
      "FAB",
    ]);
    moveTo(10, report, 120);
    const tip = tooltip();
    expect(tip).not.toBeNull();
    const rows = Array.from(
      tip!.querySelectorAll("[data-tooltip-margin-row]")
    );
    expect(rows.map((row) => row.getAttribute("data-tooltip-margin-row"))).toEqual(
      ["overall", "FAB", "FM"]
    );
    for (const row of rows) {
      expect(row.querySelector("[data-tooltip-swatch]")).not.toBeNull();
    }
    expect(tip!.textContent).toContain("PO margin %");
    expect(tip!.textContent).toContain("200.00%");
    expect(tip!.textContent).toContain("40.00%");
    expect(tip!.textContent).toContain("30.00%");

    // The 200% partial month clamps at the top edge with an arrow; its label
    // shows the true value rather than the domain maximum.
    expect(
      svg().querySelector('[data-chart-clamp-arrow="overall"]')
    ).not.toBeNull();
    const latest = svg().querySelector("[data-chart-latest-margin]");
    expect(latest?.textContent).toContain("200%");
    const hollow = svg().querySelector<SVGCircleElement>(
      '[data-chart-margin-point][data-bucket-index="10"]'
    );
    expect(hollow?.getAttribute("fill")).toBe("#ffffff");
    expect(svg().querySelector("[data-chart-margin-dash]")).not.toBeNull();
  });
});

describe("readable line view (issue #724 review)", () => {
  function withCategories(): PurchaseOrderReportData {
    const report = purchaseOrderReportYearFixture();
    report.categorySeries = [
      { businessCategory: "FM", marginBps: report.periods.map(() => 2_400) },
      { businessCategory: "FAB", marginBps: report.periods.map(() => 2_200) },
      {
        businessCategory: "SUPPLY_GEN",
        marginBps: report.periods.map(() => 1_800),
      },
    ];
    return report;
  }

  async function renderDefault(): Promise<void> {
    await act(async () => {
      root.render(
        <PurchaseOrderReportChart
          report={withCategories()}
          currency={IDR}
          period="year"
        />
      );
    });
  }

  it("starts with category lines hidden and the overall line shown (#734)", async () => {
    await renderDefault();
    for (const code of ["FM", "FAB", "SUPPLY_GEN"]) {
      expect(
        container
          .querySelector(`[data-category-toggle="${code}"]`)
          ?.getAttribute("aria-pressed")
      ).toBe("false");
      expect(svg().querySelector(`[data-category-line="${code}"]`)).toBeNull();
    }
    expect(
      container.querySelector("[data-overall-toggle]")?.getAttribute("aria-pressed")
    ).toBe("true");
    expect(svg().querySelector("[data-chart-margin-line]")).not.toBeNull();

    const toggle = container.querySelector<HTMLButtonElement>(
      '[data-category-toggle="FAB"]'
    );
    await act(async () => {
      toggle?.click();
    });
    expect(toggle?.getAttribute("aria-pressed")).toBe("true");
    expect(svg().querySelector('[data-category-line="FAB"]')).not.toBeNull();
    const labels = Array.from(
      svg().querySelectorAll("[data-category-label]")
    ).map((node) => node.textContent);
    expect(labels).toEqual(["FAB 22%"]);
  });

  it("hides the overall line and shows a quiet empty state when nothing is chosen (#734)", async () => {
    await renderDefault();
    const overall = container.querySelector<HTMLButtonElement>(
      "[data-overall-toggle]"
    );
    await act(async () => {
      overall?.click();
    });
    expect(overall?.getAttribute("aria-pressed")).toBe("false");
    expect(svg().querySelector("[data-chart-margin-line]")).toBeNull();
    expect(svg().querySelector("[data-chart-margin-empty]")?.textContent).toBe(
      "Choose a line to show margin %"
    );
    expect(svg().querySelectorAll("[data-chart-axis=percent] line").length).toBe(0);

    // Showing a category line removes the empty state and scales to it only.
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[data-category-toggle="FM"]')
        ?.click();
    });
    expect(svg().querySelector("[data-chart-margin-empty]")).toBeNull();
    expect(svg().querySelector('[data-category-line="FM"]')).not.toBeNull();
    expect(svg().querySelector("[data-chart-margin-line]")).toBeNull();
  });

  it("fills the measured card width instead of a fixed drawing", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 1454,
      bottom: 300,
      width: 1454,
      height: 300,
      toJSON: () => ({}),
    });
    await render(withCategories(), IDR, "year");
    expect(Number(svg().getAttribute("width"))).toBe(1454);
  });

  it("measures a surface that appears after the first render", async () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 1200,
      bottom: 300,
      width: 1200,
      height: 300,
      toJSON: () => ({}),
    });
    // An unknown currency renders no surface; resolving it must still measure.
    await render(withCategories(), null, "year");
    expect(container.querySelector("[data-chart-surface]")).toBeNull();
    await render(withCategories(), IDR, "year");
    expect(Number(svg().getAttribute("width"))).toBe(1200);
  });

  it("keeps one summary line on the surface and every explanation in the disclosure", async () => {
    await render(purchaseOrderReportFixture());
    const details = container.querySelector<HTMLDetailsElement>(
      "[data-report-chart-details]"
    );
    expect(details?.open).toBe(false);
    expect(details?.querySelector("summary")?.textContent).toBe(
      "How to read this chart"
    );
    const notes = details?.textContent ?? "";
    expect(notes).toContain("The hatch inside an amount column is uncosted");
    expect(notes).toContain("A period marked “to date” is partial or in progress");
    expect(notes).toContain("The margin scale covers complete actual periods only");
    // Outside the disclosure the figure carries no explanatory paragraphs.
    const outside = Array.from(
      container.querySelectorAll("figure p, figure li")
    ).filter((node) => details?.contains(node) !== true);
    expect(outside.every((node) => !(node.textContent ?? "").includes("."))).toBe(
      true
    );
  });

  it("marks the in-progress period under the axis with words, not a bare dot", async () => {
    await render(purchaseOrderReportYearFixture(), IDR, "year");
    const marker = svg().querySelector("[data-chart-partial]");
    expect(marker?.tagName.toLowerCase()).toBe("text");
    expect(marker?.textContent).toBe("to date");
    expect(svg().querySelector("circle[data-chart-partial]")).toBeNull();
  });

  it("shades the projected region in both panels and names it once per panel", async () => {
    await render(purchaseOrderReportYearFixture(), IDR, "year");
    const region = svg().querySelector("[data-chart-projected-region]");
    expect(region?.querySelectorAll("rect")).toHaveLength(2);
    expect(svg().querySelector("[data-chart-divider-label]")?.textContent).toBe(
      "Projected"
    );
    expect(
      svg().querySelector("[data-chart-projected-margin-note]")?.textContent
    ).toBe("Actual only");
  });
});
