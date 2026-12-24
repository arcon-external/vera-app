import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { poreport } from "@backend/models";
import type { CurrencyInfo } from "./format";
import { normalizePurchaseOrderReport } from "./poReport";
import type {
  PurchaseOrderReportData,
  PurchaseOrderReportMetrics,
} from "./poReport";
import {
  purchaseOrderReportFixture,
  purchaseOrderReportMonthFixture,
  purchaseOrderReportYearFixture,
} from "./poReportFixtures";
import {
  buildReportChart,
  categoryShortName,
  CHART_LABEL_MIN_GAP,
  CHART_PAD_RIGHT,
  CHART_PANEL_GAP,
  chartPeriodLabel,
  compactChartMoney,
  formatPercentTick,
  layoutReportChart,
  niceScale,
  reportChartDataKey,
  scaleY,
} from "./poReportChart";

// Issue #631: the chart's pure decisions. The scale is the shared contract with
// the Go PDF renderer, pinned by the same fixture both implementations read.
// Everything else here is geometry derived only from server figures: domains,
// column positions, line gaps, label thinning and the projection band. No test
// recomputes a server figure.

interface ScaleFixture {
  algorithm: string;
  tolerance: number;
  cases: Array<{
    name: string;
    input: { min: number; max: number; targetTicks: number };
    expected: { min: number; max: number; step: number; ticks: number[] };
  }>;
}

const SCALE_FIXTURE = JSON.parse(
  readFileSync(
    new URL(
      "../../backend/render/report/testdata/chart_scales.json",
      import.meta.url
    ),
    "utf8"
  )
) as ScaleFixture;

interface SnapshotFixture {
  report: poreport.Report;
}

const SHARED_SNAPSHOT = JSON.parse(
  readFileSync(
    new URL(
      "../../backend/render/report/testdata/report_snapshot.json",
      import.meta.url
    ),
    "utf8"
  )
) as SnapshotFixture;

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

const EUR: CurrencyInfo = {
  code: "EUR",
  exponent: 2,
  symbol: "€",
  position: "after",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: true,
};

function metrics(
  poCount: number,
  amountMinor: number,
  capitalMinor: number,
  marginMinor: number,
  marginBps: number | null
): PurchaseOrderReportMetrics {
  return {
    poCount,
    amountMinor,
    costedMinor: amountMinor,
    uncostedMinor: 0,
    extraExpenseMinor: 0,
    capitalMinor,
    marginMinor,
    marginBps,
    coverageBps: amountMinor === 0 ? null : 10_000,
  };
}

function emptyReport(): PurchaseOrderReportData {
  const report = purchaseOrderReportFixture();
  report.periods = [
    {
      periodStart: "2026-01-01",
      partial: false,
      inProgress: false,
      ...metrics(0, 0, 0, 0, null),
    },
  ];
  report.totals = metrics(0, 0, 0, 0, null);
  report.categories = [];
  report.categorySeries = [];
  return report;
}

function oneBucketReport(): PurchaseOrderReportData {
  const report = purchaseOrderReportFixture();
  report.periods = [report.periods[5]];
  report.categorySeries = [];
  return report;
}

function monthReport(count: number): PurchaseOrderReportData {
  const report = purchaseOrderReportFixture();
  report.periods = Array.from({ length: count }, (_, index) => {
    const year = 2005 + Math.floor(index / 12);
    const month = String((index % 12) + 1).padStart(2, "0");
    return {
      periodStart: `${year}-${month}-01`,
      partial: false,
      inProgress: false,
      ...metrics(1, 1_000_000 + index, 800_000, 200_000, 2500),
    };
  });
  report.categories = [];
  report.categorySeries = [];
  return report;
}

function sharedReport(): PurchaseOrderReportData {
  const report = normalizePurchaseOrderReport(SHARED_SNAPSHOT.report);
  // The shared snapshot is a historical 2025 range, so it carries no
  // current-period ghost; the chart tests use it for actual marks only.
  report.filter.bucket = "year";
  return report;
}

describe("shared nice-scale fixture (issue #631)", () => {
  it("reads the Go fixture and pins all 4, 5 and 6 target-tick cases", () => {
    expect(SCALE_FIXTURE.algorithm).toBe("nice-1-2-5");
    const targets = new Set(SCALE_FIXTURE.cases.map((entry) => entry.input.targetTicks));
    expect(targets.has(4)).toBe(true);
    expect(targets.has(5)).toBe(true);
    expect(targets.has(6)).toBe(true);
    expect(SCALE_FIXTURE.cases.some((entry) => entry.name === "negative")).toBe(true);
    expect(SCALE_FIXTURE.cases.some((entry) => entry.name === "extreme")).toBe(true);
  });

  it("returns the same domain, step and ticks as the Go renderer", () => {
    for (const entry of SCALE_FIXTURE.cases) {
      const got = niceScale(
        entry.input.min,
        entry.input.max,
        entry.input.targetTicks
      );
      const context = `${entry.name} (target ${entry.input.targetTicks})`;
      expect(got.min, `${context} min`).toBeCloseTo(
        entry.expected.min,
        9
      );
      expect(got.max, `${context} max`).toBeCloseTo(
        entry.expected.max,
        9
      );
      expect(got.step, `${context} step`).toBeCloseTo(
        entry.expected.step,
        9
      );
      expect(got.ticks, context).toHaveLength(entry.expected.ticks.length);
      got.ticks.forEach((tick, index) => {
        expect(tick, `${context} tick ${index}`).toBeCloseTo(
          entry.expected.ticks[index],
          9
        );
      });
    }
  });

  it("always includes zero, never returns zero ticks and never divides by zero", () => {
    for (const [min, max] of [
      [1, 10],
      [-10, -1],
      [-3, 7],
      [0, 0],
      [1_000_000, 2_000_000],
      [-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
    ]) {
      const scale = niceScale(min, max, 5);
      expect(scale.min).toBeLessThanOrEqual(0);
      expect(scale.max).toBeGreaterThanOrEqual(0);
      expect(scale.ticks.length).toBeGreaterThan(1);
      for (const tick of scale.ticks) expect(Number.isFinite(tick)).toBe(true);
      expect(scaleY(scale, scale.min, 10, 200)).toBeCloseTo(210, 9);
      expect(scaleY(scale, scale.max, 10, 200)).toBeCloseTo(10, 9);
    }
  });
});

describe("chart axes formatting (issue #631)", () => {
  it("formats compact money with the currency's own exponent and affixes", () => {
    expect(compactChartMoney(IDR, 150_000_000)).toBe("Rp150M");
    expect(compactChartMoney(IDR, -150_000_000)).toBe("Rp-150M");
    expect(compactChartMoney(IDR, 0)).toBe("Rp0");
    expect(compactChartMoney(IDR, 9_000_000_000_000_000)).toBe("Rp9P");
    expect(compactChartMoney(USD, 5)).toBe("$0.05");
    expect(compactChartMoney(USD, 123_456)).toBe("$1.2K");
    expect(compactChartMoney(EUR, 123_456)).toBe("1.2K €");
    expect(compactChartMoney(null, 150_000_000)).toBe("-");
  });

  it("formats percent ticks as a percentage, compacting only extreme values", () => {
    expect(formatPercentTick(0)).toBe("0%");
    expect(formatPercentTick(12.5)).toBe("12.5%");
    expect(formatPercentTick(-8.33)).toBe("-8.33%");
    expect(formatPercentTick(10_000)).toBe("10K%");
    expect(formatPercentTick(-10_000)).toBe("-10K%");
  });

  it("uses the bucket's own short vocabulary", () => {
    expect(chartPeriodLabel("2026-11-01", "month")).toBe("Nov 26");
    expect(chartPeriodLabel("2026-04-01", "quarter")).toBe("Q2 26");
    expect(chartPeriodLabel("2026-01-01", "year")).toBe("2026");
    expect(chartPeriodLabel("2026-11-19", "day")).toBe("19");
    expect(chartPeriodLabel("not-a-date", "month")).toBe("not-a-date");
  });
});

describe("report chart model (issue #631)", () => {
  it("includes actual money and every ghost bound in the money domain", () => {
    const report = purchaseOrderReportMonthFixture();
    report.currentProjection.buckets[0].amountHighMinor = 900_000_000;
    report.currentProjection.buckets[0].capitalMinor = 950_000_000;
    report.currentProjection.buckets[0].marginMinor = -200_000_000;
    const model = buildReportChart(report, []);
    expect(model.moneyScale.min).toBeLessThanOrEqual(-200_000_000);
    expect(model.moneyScale.max).toBeGreaterThanOrEqual(950_000_000);
    expect(model.projectedCount).toBe(11);
    expect(model.actualCount).toBe(19);
    expect(model.dividerIndex).toBe(19);
  });

  it("includes the current month's stacked remainder in the money domain", () => {
    const report = purchaseOrderReportYearFixture();
    report.currentProjection.currentMonth!.remainder.high = 900_000_000;
    const model = buildReportChart(report, []);
    const november = model.buckets.find(
      (bucket) => bucket.periodStart === "2026-11-01"
    )!;
    expect(model.moneyScale.max).toBeGreaterThanOrEqual(
      november.amountMinor + 900_000_000
    );
    expect(model.hasRemainder).toBe(true);
  });

  it("scales and labels only the visible margin lines (#734)", () => {
    const report = purchaseOrderReportFixture();
    report.categorySeries = [
      { businessCategory: "FM", marginBps: report.periods.map(() => 6_000) },
    ];
    const both = buildReportChart(report, ["FM"], true);
    const categoryOnly = buildReportChart(report, ["FM"], false);
    expect(categoryOnly.overallVisible).toBe(false);
    expect(categoryOnly.marginLinesHidden).toBe(false);
    const layout = layoutReportChart(categoryOnly, 960);
    expect(layout.marginPoints).toEqual([]);
    expect(layout.labels.map((label) => label.code)).toEqual(["FM"]);
    expect(categoryOnly.percentScale!.max).toBeGreaterThanOrEqual(60);
    expect(both.percentScale).not.toBeNull();

    const none = buildReportChart(report, [], false);
    expect(none.marginLinesHidden).toBe(true);
    expect(none.percentScale).toBeNull();
    const emptyLayout = layoutReportChart(none, 960);
    expect(emptyLayout.labels).toEqual([]);
    expect(emptyLayout.categoryLines).toEqual([]);
    expect(buildReportChart(report, []).marginLinesHidden).toBe(false);
    // The right gutter is reserved for every possible label, so toggling a
    // line never changes the plot width.
    expect(emptyLayout.plot.width).toBe(layout.plot.width);
    expect(layoutReportChart(both, 960).plot.width).toBe(layout.plot.width);
  });

  it("keeps null percentages as gaps and never turns them into a zero line", () => {
    const report = purchaseOrderReportFixture();
    report.periods[3] = { ...report.periods[3], marginBps: null };
    report.periods[4] = { ...report.periods[4], marginBps: null };
    report.categorySeries = [
      {
        businessCategory: "FM",
        marginBps: report.periods.map((period, index) =>
          index === 2 || index === 3 ? null : 1234
        ),
      },
    ];
    const model = buildReportChart(report, ["FM"]);
    const layout = layoutReportChart(model, 960);
    expect(model.percentScale).not.toBeNull();
    // Two separate runs: Jan-Mar and May-Nov. A gap is not a segment to zero.
    expect(layout.marginPath?.match(/M/g)).toHaveLength(2);
    expect(layout.marginPoints).toHaveLength(report.periods.length - 2);
    for (const point of layout.marginPoints) {
      expect(point.y).toBeGreaterThanOrEqual(layout.marginPlot.y);
      expect(point.y).toBeLessThanOrEqual(
        layout.marginPlot.y + layout.marginPlot.height
      );
    }
    const last = layout.marginPoints[layout.marginPoints.length - 1];
    const lastBps = report.periods[last.index].marginBps;
    expect(lastBps).not.toBeNull();
    const tenPercent = layout.percentTicks.find((tick) => tick.value === 10);
    if (tenPercent === undefined) throw new Error("expected a 10% tick");
    // The fixture's latest margin is 10.77%; it must sit by the 10% line, not
    // 100x higher from reading basis points as percent.
    expect(Math.abs(last.y - tenPercent.y)).toBeLessThan(20);
    expect(layout.categoryLines[0].path?.match(/M/g)).toHaveLength(2);
  });

  it("hides category lines outside All and footnotes the ones with no costed data", () => {
    const filtered = purchaseOrderReportFixture();
    filtered.filter.category = "FM";
    const hidden = buildReportChart(filtered, ["FM"]);
    expect(hidden.categories).toHaveLength(0);
    expect(hidden.categoryFootnote).toContain("All categories");

    const all = purchaseOrderReportFixture();
    const omitted = buildReportChart(all, []);
    expect(omitted.categoryFootnote).toContain("omitted");
  });

  it("omits a present category series whose every value is null and says why", () => {
    const report = purchaseOrderReportFixture();
    report.categorySeries = [
      {
        businessCategory: "FM",
        marginBps: report.periods.map(() => null),
      },
    ];
    const model = buildReportChart(report, ["FM"]);
    expect(model.categories).toHaveLength(0);
    expect(model.categoryFootnote).toContain("Facility Management");
    expect(model.categoryFootnote).toContain("omitted");
  });

  it("draws current-period ghosts for Month and Year, never for quarters or years", () => {
    const month = buildReportChart(purchaseOrderReportMonthFixture(), []);
    expect(month.projectionKind).toBe("day");
    expect(month.projectedCount).toBe(11);
    expect(month.actualCount).toBe(19);

    const year = buildReportChart(purchaseOrderReportYearFixture(), []);
    expect(year.projectionKind).toBe("month");
    expect(year.projectedCount).toBe(1);
    expect(year.actualCount).toBe(11);
    expect(year.hasRemainder).toBe(true);

    for (const bucket of ["quarter", "year"] as const) {
      const report = purchaseOrderReportFixture();
      report.filter.bucket = bucket;
      const model = buildReportChart(report, []);
      expect(model.projectedCount).toBe(0);
      expect(model.projectionKind).toBe("none");
      expect(model.projectionNote).toContain("Month and Year views");
    }
  });

  it("explains an unavailable current-period projection instead of drawing a flat line", () => {
    const report = purchaseOrderReportMonthFixture();
    report.currentProjection.status = "unavailable";
    report.currentProjection.reason = "insufficient_days";
    report.currentProjection.buckets = [];
    const model = buildReportChart(report, []);
    expect(model.projectedCount).toBe(0);
    expect(model.projectionNote).toContain("Not enough elapsed days");
    expect(model.hasRemainder).toBe(false);
  });

  it("draws month ghost days after the last elapsed day with day-number labels", () => {
    const report = purchaseOrderReportMonthFixture();
    const model = buildReportChart(report, []);
    expect(model.actualCount).toBe(19);
    expect(model.projectedCount).toBe(11);
    expect(model.buckets[18].periodStart).toBe("2026-11-19");
    expect(model.buckets[18].label).toBe("19");
    expect(model.buckets[19].periodStart).toBe("2026-11-20");
    expect(model.buckets[19].label).toBe("20");
    expect(model.buckets.at(-1)?.periodStart).toBe("2026-11-30");
    expect(model.buckets.at(-1)?.label).toBe("30");
    expect(model.dividerIndex).toBe(19);

    const layout = layoutReportChart(model, 960);
    expect(layout.bandWhiskers).toHaveLength(11);
    expect(layout.remainderWhisker).toBeNull();
    expect(layout.xLabels[0]?.label).toBe("1");
    expect(layout.xLabels.at(-1)?.label).toBe("30");
    for (const whisker of layout.bandWhiskers) {
      expect(Number.isFinite(whisker.lowY)).toBe(true);
      expect(whisker.highY).toBeLessThan(whisker.lowY);
    }
  });

  it("stacks the current month's remainder and ghosts later months in Year mode", () => {
    const report = purchaseOrderReportYearFixture();
    const model = buildReportChart(report, []);
    expect(model.actualCount).toBe(11);
    expect(model.projectedCount).toBe(1);
    expect(model.buckets[10].periodStart).toBe("2026-11-01");
    expect(model.buckets[10].amountMinor).toBe(
      report.currentProjection.currentMonth!.actual.amountMinor
    );
    expect(model.buckets[10].remainder).toEqual(
      report.currentProjection.currentMonth!.remainder
    );
    expect(model.buckets[11].periodStart).toBe("2026-12-01");
    expect(model.buckets[11].label).toBe("Dec 26");

    const layout = layoutReportChart(model, 960);
    const november = layout.columns[10];
    expect(november.remainder).not.toBeNull();
    for (const segment of [
      november.remainder!.amount,
      november.remainder!.capital,
      november.remainder!.margin,
    ]) {
      expect(segment.height).toBeGreaterThan(0);
      expect(Number.isFinite(segment.y)).toBe(true);
    }
    // The stacked amount segment sits above the actual bar: its bottom is the
    // actual amount's top, so it is a remainder, not a second full bar.
    expect(november.remainder!.amount.y).toBeLessThan(november.amount.y);
    expect(
      november.remainder!.amount.y + november.remainder!.amount.height
    ).toBeCloseTo(november.amount.y, 6);
    expect(layout.remainderWhisker).not.toBeNull();
    expect(layout.bandWhiskers).toHaveLength(1);
    expect(layout.marginPoints).toHaveLength(11);
  });

  it("draws no ghost on a historical range and states why", () => {
    const report = purchaseOrderReportFixture();
    const model = buildReportChart(report, []);
    expect(model.projectedCount).toBe(0);
    expect(model.actualCount).toBe(report.periods.length);
    expect(model.projectionNote).toContain("not the current month or year");
    const layout = layoutReportChart(model, 960);
    expect(layout.bandWhiskers).toEqual([]);
    expect(layout.remainderWhisker).toBeNull();
    expect(layout.dividerX).toBeNull();
  });

  it("orders category toggles by the workbook vocabulary and includes Unassigned when defined", () => {
    const report = purchaseOrderReportFixture();
    report.categorySeries = [
      {
        businessCategory: "UNASSIGNED",
        marginBps: report.periods.map(() => 500),
      },
      {
        businessCategory: "FAB",
        marginBps: report.periods.map((_, index) => (index === 0 ? 500 : null)),
      },
    ];
    const model = buildReportChart(report, ["UNASSIGNED"]);
    expect(model.categories.map((category) => category.code)).toEqual([
      "FAB",
      "UNASSIGNED",
    ]);
    expect(model.categories[1].label).toBe("Unassigned");
    expect(model.categories[1].visible).toBe(true);
  });

  it("keeps a stable data identity key across equal snapshots and changes it with the data", () => {
    const report = purchaseOrderReportFixture();
    const clone = structuredClone(report);
    expect(reportChartDataKey(clone)).toBe(reportChartDataKey(report));

    clone.filter.bucket = "year";
    expect(reportChartDataKey(clone)).not.toBe(reportChartDataKey(report));

    const changed = purchaseOrderReportFixture();
    changed.periods[0] = {
      ...changed.periods[0],
      amountMinor: changed.periods[0].amountMinor + 1,
    };
    expect(reportChartDataKey(changed)).not.toBe(reportChartDataKey(report));
  });

  it("ignores the retired projection series and follows the current-period ghost", () => {
    const report = purchaseOrderReportMonthFixture();
    const base = reportChartDataKey(report);

    const clone = structuredClone(report);
    clone.projection.monthly.buckets = [
      {
        periodStart: "2027-01-01",
        amountLowMinor: 1,
        amountBaseMinor: 2,
        amountHighMinor: 3,
        capitalMinor: 1,
        marginMinor: 1,
        marginBps: 100,
        sampleSize: 1,
        source: "same_calendar_month",
      },
    ];
    expect(reportChartDataKey(clone)).toBe(base);

    clone.currentProjection.buckets[0].amountBaseMinor += 1;
    expect(reportChartDataKey(clone)).not.toBe(base);

    const year = purchaseOrderReportYearFixture();
    const yearBase = reportChartDataKey(year);
    const yearClone = structuredClone(year);
    yearClone.currentProjection.currentMonth!.remainder.base += 1;
    expect(reportChartDataKey(yearClone)).not.toBe(yearBase);
  });

  it("never returns NaN geometry for empty, one-bucket or zero-capital data", () => {
    for (const report of [emptyReport(), oneBucketReport()]) {
      const layout = layoutReportChart(buildReportChart(report, []), 360);
      expect(layout.width).toBeGreaterThan(0);
      expect(layout.plot.width).toBeGreaterThan(0);
      expect(Number.isFinite(layout.zeroY)).toBe(true);
      for (const column of layout.columns) {
        for (const bar of [column.amount, column.capital, column.margin]) {
          expect(Number.isFinite(bar.x)).toBe(true);
          expect(Number.isFinite(bar.y)).toBe(true);
          expect(Number.isFinite(bar.width)).toBe(true);
          expect(Number.isFinite(bar.height)).toBe(true);
          expect(bar.height).toBeGreaterThanOrEqual(0);
        }
      }
    }

    const zero = buildReportChart(emptyReport(), []);
    expect(zero.percentScale).toBeNull();
    expect(zero.moneyScale.max).toBeGreaterThan(0);
  });

  it("puts negative margins below the zero baseline and keeps uncosted inside the amount column", () => {
    const report = sharedReport();
    report.filter.bucket = "month";
    const layout = layoutReportChart(buildReportChart(report, []), 960);
    const negative = layout.columns.find((column) => column.margin.negative);
    expect(negative).toBeDefined();
    expect(negative?.margin.y).toBeGreaterThanOrEqual(layout.zeroY);
    expect(negative?.margin.height).toBeGreaterThan(0);

    const uncosted = layout.columns.find((column) => column.uncosted !== null);
    expect(uncosted).toBeDefined();
    const segment = uncosted!.uncosted!;
    const amountTop = Math.min(uncosted!.amount.y, layout.zeroY);
    const amountBottom = Math.max(
      uncosted!.amount.y,
      uncosted!.amount.y + uncosted!.amount.height
    );
    expect(segment.y).toBeGreaterThanOrEqual(amountTop - 0.01);
    expect(segment.y + segment.height).toBeLessThanOrEqual(amountBottom + 0.01);
  });

  it("gives 120 buckets a scrollable width, finite geometry and thinned readable labels", () => {
    const report = monthReport(120);
    const model = buildReportChart(report, []);
    expect(model.actualCount).toBe(120);
    const layout = layoutReportChart(model, 960);
    expect(layout.width).toBeGreaterThan(960);
    expect(layout.columns).toHaveLength(120);
    expect(layout.xLabels.length).toBeLessThan(120);
    expect(layout.xLabels.at(-1)?.index).toBe(119);
    expect(layout.xLabels.every((label) => Number.isFinite(label.x))).toBe(true);
    for (const label of layout.xLabels) {
      expect(label.x).toBeGreaterThanOrEqual(layout.plot.x);
      expect(label.x).toBeLessThanOrEqual(layout.plot.x + layout.plot.width);
    }
  });

  it("keeps an 11+2 bucket month chart inside a 360px card without shrinking its text", () => {
    const report = purchaseOrderReportFixture();
    const layout = layoutReportChart(buildReportChart(report, []), 280);
    expect(layout.width).toBe(280);
    expect(layout.plot.width).toBeGreaterThan(150);
    expect(layout.groupWidth).toBeGreaterThanOrEqual(12);
  });

  it("rescales the percentage axis when a category line is shown and leaves money untouched", () => {
    const report = sharedReport();
    report.filter.bucket = "month";
    report.categorySeries[0].marginBps[0] = 12_000;
    const off = buildReportChart(report, []);
    const on = buildReportChart(report, ["FM"]);
    const offLayout = layoutReportChart(off, 960);
    const onLayout = layoutReportChart(on, 960);

    expect(off.percentScale?.max).not.toBe(on.percentScale?.max);
    expect(onLayout.categoryLines).toHaveLength(1);
    expect(offLayout.categoryLines).toHaveLength(0);
    expect(onLayout.columns[0].amount.y).toBe(offLayout.columns[0].amount.y);
  });
});

describe("connected projected base line (rc3 A4)", () => {
  it("starts at the last actual day and continues through every projected base at group centres", () => {
    const report = purchaseOrderReportMonthFixture();
    const model = buildReportChart(report, []);
    expect(model.actualCount).toBe(19);
    expect(model.projectedCount).toBe(11);
    const layout = layoutReportChart(model, 960);
    const points = layout.projectionPoints;

    expect(points).toHaveLength(12);
    const lastActual = model.actualCount - 1;
    expect(points[0].index).toBe(lastActual);
    expect(points[0].x).toBeCloseTo(layout.centers[lastActual], 9);
    expect(points[0].y).toBeCloseTo(
      scaleY(
        model.moneyScale,
        model.buckets[lastActual].amountMinor,
        layout.plot.y,
        layout.plot.height
      ),
      6
    );

    // The first projected x is the next day's group centre, never the amount
    // bar centre inside that group.
    expect(points[1].index).toBe(model.actualCount);
    expect(points[1].x).toBeCloseTo(layout.centers[model.actualCount], 9);
    expect(points[1].x).not.toBeCloseTo(
      layout.columns[model.actualCount].amount.x +
        layout.columns[model.actualCount].amount.width / 2,
      2
    );
    expect(points[1].y).toBeCloseTo(
      scaleY(
        model.moneyScale,
        model.buckets[model.actualCount].projectedDetail!.amountBaseMinor,
        layout.plot.y,
        layout.plot.height
      ),
      6
    );

    const path = layout.projectionPath;
    expect(path).not.toBeNull();
    expect(
      path!.startsWith(
        `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`
      )
    ).toBe(true);
    expect(path!.match(/M/g)).toHaveLength(1);
    expect(path!.match(/L/g)).toHaveLength(11);
    for (let index = 0; index < model.projectedCount; index += 1) {
      const point = points[index + 1];
      expect(point.index).toBe(model.actualCount + index);
      expect(point.x).toBeCloseTo(layout.centers[model.actualCount + index], 9);
      expect(path).toContain(`${point.x.toFixed(2)} ${point.y.toFixed(2)}`);
    }
  });

  it("anchors the year view at the current month actual plus remainder base, at the group centre", () => {
    const report = purchaseOrderReportYearFixture();
    const model = buildReportChart(report, []);
    const layout = layoutReportChart(model, 960);
    const novemberIndex = 10;
    const november = model.buckets[novemberIndex];
    expect(november.remainder).not.toBeNull();

    const anchor = layout.projectionPoints[0];
    expect(layout.projectionPoints).toHaveLength(2);
    expect(anchor.index).toBe(novemberIndex);
    expect(anchor.x).toBeCloseTo(layout.centers[novemberIndex], 9);
    expect(anchor.y).toBeCloseTo(
      scaleY(
        model.moneyScale,
        november.amountMinor + november.remainder!.base,
        layout.plot.y,
        layout.plot.height
      ),
      6
    );
    expect(layout.projectionPoints[1].index).toBe(11);
    expect(layout.projectionPoints[1].x).toBeCloseTo(layout.centers[11], 9);
    expect(layout.projectionPoints[1].y).toBeCloseTo(
      scaleY(
        model.moneyScale,
        report.currentProjection.buckets[0].amountBaseMinor,
        layout.plot.y,
        layout.plot.height
      ),
      6
    );
    // The remainder whisker pins to the group centre too, never the amount bar.
    expect(layout.remainderWhisker?.x).toBeCloseTo(layout.centers[novemberIndex], 9);
  });

  it("draws the year projection without a current-month remainder when currentMonth is absent", () => {
    const report = purchaseOrderReportYearFixture();
    report.currentProjection.currentMonth = undefined;
    const model = buildReportChart(report, []);
    expect(model.projectedCount).toBe(1);
    expect(model.hasRemainder).toBe(false);
    const layout = layoutReportChart(model, 960);
    expect(layout.projectionPoints).toHaveLength(2);
    expect(layout.projectionPoints[0].y).toBeCloseTo(
      scaleY(
        model.moneyScale,
        model.buckets[10].amountMinor,
        layout.plot.y,
        layout.plot.height
      ),
      6
    );
    expect(layout.projectionPoints[1].x).toBeCloseTo(layout.centers[11], 9);
  });

  it("handles no actual periods without inventing a divider or an anchor", () => {
    const report = purchaseOrderReportMonthFixture();
    report.periods = [];
    const model = buildReportChart(report, []);
    expect(model.actualCount).toBe(0);
    expect(model.projectedCount).toBe(11);
    expect(model.dividerIndex).toBeNull();
    const layout = layoutReportChart(model, 960);

    expect(layout.dividerX).toBeNull();
    expect(layout.projectionPoints).toHaveLength(11);
    expect(layout.projectionPoints[0].index).toBe(0);
    expect(layout.projectionPoints[0].x).toBeCloseTo(layout.centers[0], 9);
    const path = layout.projectionPath;
    expect(path).not.toBeNull();
    expect(path!.match(/M/g)).toHaveLength(1);
    expect(path!.match(/L/g)).toHaveLength(10);
    expect(svgSafety(layout)).toBe(true);
  });

  it("leaves a lone projected point unconnected and finite", () => {
    const report = purchaseOrderReportMonthFixture();
    report.periods = [];
    report.currentProjection.buckets = report.currentProjection.buckets.slice(0, 1);
    const model = buildReportChart(report, []);
    expect(model.projectedCount).toBe(1);
    const layout = layoutReportChart(model, 960);
    expect(layout.projectionPoints).toHaveLength(1);
    expect(layout.projectionPath).toBeNull();
    expect(svgSafety(layout)).toBe(true);
  });

  it("keeps a December year-end with no projected buckets finite and unconnected", () => {
    const report = purchaseOrderReportYearFixture();
    report.asOf = "2026-12-31";
    const decemberMetrics = metrics(1, 10_000_000, 8_000_000, 2_000_000, 2500);
    report.periods[11] = {
      ...report.periods[11],
      partial: false,
      inProgress: true,
      ...decemberMetrics,
    };
    report.currentProjection.buckets = [];
    report.currentProjection.currentMonth = {
      actual: decemberMetrics,
      remainder: {
        low: 0,
        base: 0,
        high: 0,
        capital: 0,
        margin: 0,
        marginBps: null,
        sampleSize: 0,
        source: "elapsed_days",
      },
    };
    const model = buildReportChart(report, []);
    expect(model.actualCount).toBe(12);
    expect(model.projectedCount).toBe(0);
    expect(model.hasRemainder).toBe(true);
    const layout = layoutReportChart(model, 960);
    expect(layout.dividerX).toBeNull();
    expect(layout.projectionPath).toBeNull();
    expect(layout.projectionPoints).toHaveLength(1);
    expect(layout.projectionPoints[0].index).toBe(11);
    expect(layout.projectionPoints[0].x).toBeCloseTo(layout.centers[11], 9);
    expect(svgSafety(layout)).toBe(true);
  });

  it("draws the connected projection even when every margin percentage is null", () => {
    const report = purchaseOrderReportMonthFixture();
    report.periods = report.periods.map((period) => ({
      ...period,
      marginBps: null,
    }));
    report.currentProjection.buckets = report.currentProjection.buckets.map(
      (bucket) => ({ ...bucket, marginBps: null })
    );
    const model = buildReportChart(report, []);
    expect(model.percentScale).toBeNull();
    const layout = layoutReportChart(model, 960);
    expect(layout.marginPath).toBeNull();
    expect(layout.projectionPath).not.toBeNull();
    expect(svgSafety(layout)).toBe(true);
  });

  it("keeps zero and negative projected bases on the zero-inclusive money axis", () => {
    const report = purchaseOrderReportMonthFixture();
    report.currentProjection.buckets[0] = {
      ...report.currentProjection.buckets[0],
      amountBaseMinor: 0,
    };
    report.currentProjection.buckets[1] = {
      ...report.currentProjection.buckets[1],
      amountBaseMinor: -20_000_000,
    };
    const model = buildReportChart(report, []);
    expect(model.moneyScale.min).toBeLessThanOrEqual(-20_000_000);
    const layout = layoutReportChart(model, 960);
    const zeroPoint = layout.projectionPoints[1];
    const negativePoint = layout.projectionPoints[2];
    expect(zeroPoint.y).toBeCloseTo(layout.zeroY, 6);
    expect(negativePoint.y).toBeGreaterThan(layout.zeroY);
    expect(svgSafety(layout)).toBe(true);
  });

  it("keeps the 120-bucket model and layout inside the 8ms budget", () => {
    const report = monthReport(120);
    const run = () => layoutReportChart(buildReportChart(report, []), 960);
    for (let index = 0; index < 4; index += 1) run();
    const samples: number[] = [];
    for (let index = 0; index < 15; index += 1) {
      const start = performance.now();
      run();
      samples.push(performance.now() - start);
    }
    samples.sort((left, right) => left - right);
    const median = samples[Math.floor(samples.length / 2)];
    expect(median).toBeLessThan(8);
  });
});

describe("two-panel margin chart (issue #724)", () => {
  function withCategorySeries(
    report: PurchaseOrderReportData,
    values: Record<string, number[]>
  ): PurchaseOrderReportData {
    report.categorySeries = Object.entries(values).map(
      ([businessCategory, marginBps]) => ({ businessCategory, marginBps })
    );
    return report;
  }

  it("stacks a margin panel under the money panel sharing the same x geometry", () => {
    const report = purchaseOrderReportYearFixture();
    const model = buildReportChart(report, []);
    const layout = layoutReportChart(model, 960);

    expect(layout.marginPlot.x).toBe(layout.plot.x);
    expect(layout.marginPlot.width).toBe(layout.plot.width);
    // The gap holds the margin panel's own title row (issue #724 review).
    expect(layout.marginPlot.y - (layout.plot.y + layout.plot.height)).toBeCloseTo(
      CHART_PANEL_GAP,
      6
    );
    expect(CHART_PANEL_GAP).toBeGreaterThanOrEqual(40);
    // The chart fills the measured width: no fixed drawing inside a wide card.
    expect(layout.width).toBe(960);
    expect(layoutReportChart(model, 1454).width).toBe(1454);
    expect(layout.plot.height).toBeGreaterThanOrEqual(250);
    expect(layout.marginPlot.height).toBeGreaterThanOrEqual(160);
    expect(layout.height).toBeGreaterThanOrEqual(
      layout.marginPlot.y + layout.marginPlot.height
    );
    expect(layout.percentTicks.length).toBeGreaterThan(1);
    for (const tick of layout.percentTicks) {
      expect(tick.y).toBeGreaterThanOrEqual(layout.marginPlot.y - 1e-6);
      expect(tick.y).toBeLessThanOrEqual(
        layout.marginPlot.y + layout.marginPlot.height + 1e-6
      );
    }
    for (const point of layout.marginPoints) {
      expect(point.x).toBeCloseTo(layout.centers[point.index], 9);
      expect(point.y).toBeGreaterThanOrEqual(layout.marginPlot.y - 1e-6);
      expect(point.y).toBeLessThanOrEqual(
        layout.marginPlot.y + layout.marginPlot.height + 1e-6
      );
    }
    // Money marks stay in the upper panel.
    for (const column of layout.columns) {
      expect(column.amount.y).toBeGreaterThanOrEqual(layout.plot.y - 1e-6);
      expect(column.amount.y + column.amount.height).toBeLessThanOrEqual(
        layout.plot.y + layout.plot.height + 1e-6
      );
    }
  });

  it("scales margin % over complete actual periods only and clamps the in-progress 200% month", () => {
    const report = purchaseOrderReportYearFixture();
    // Year view reads the current month from currentMonth.actual, so the
    // partial November figure must be set there too.
    report.currentProjection.currentMonth!.actual.marginBps = 20_000;
    const model = buildReportChart(report, []);
    expect(model.percentScale).not.toBeNull();
    expect(model.percentScale!.max).toBeLessThan(200);

    const layout = layoutReportChart(model, 960);
    const complete = layout.marginPoints.filter((point) => point.index < 10);
    expect(complete.length).toBeGreaterThan(0);
    for (const point of complete) {
      expect(point.partial).toBe(false);
      expect(point.clamped).toBeNull();
      expect(point.y).toBeGreaterThanOrEqual(layout.marginPlot.y);
      expect(point.y).toBeLessThanOrEqual(
        layout.marginPlot.y + layout.marginPlot.height
      );
    }
    const partial = layout.marginPoints.find((point) => point.index === 10)!;
    expect(partial.partial).toBe(true);
    expect(partial.value).toBe(200);
    expect(partial.clamped).toBe("high");
    expect(partial.y).toBeCloseTo(layout.marginPlot.y, 6);

    // The segment into the partial point is dashed; earlier complete segments
    // are solid.
    expect(layout.marginPath).not.toBeNull();
    expect(layout.marginPath).not.toContain(
      `${partial.x.toFixed(2)} ${partial.y.toFixed(2)}`
    );
    expect(layout.marginDashedPath).not.toBeNull();
    expect(layout.marginDashedPath).toContain(
      `${partial.x.toFixed(2)} ${partial.y.toFixed(2)}`
    );
    const latest = layout.labels.find((label) => label.kind === "overall");
    expect(latest?.text).toContain("200%");
  });

  it("clamps a low outlier to the bottom edge with its true value", () => {
    const report = purchaseOrderReportYearFixture();
    report.currentProjection.currentMonth!.actual.marginBps = -50_000;
    const model = buildReportChart(report, []);
    const layout = layoutReportChart(model, 960);
    const partial = layout.marginPoints.find((point) => point.index === 10)!;
    expect(model.percentScale!.min).toBeGreaterThan(-500);
    expect(partial.clamped).toBe("low");
    expect(partial.y).toBeCloseTo(
      layout.marginPlot.y + layout.marginPlot.height,
      6
    );
    const latest = layout.labels.find((label) => label.kind === "overall");
    expect(latest?.text).toContain("-500%");
  });

  it("falls back to all values when there are no complete actual periods", () => {
    const report = purchaseOrderReportFixture();
    report.periods = [
      { ...report.periods[10], marginBps: 20_000, partial: true, inProgress: true },
    ];
    report.categorySeries = [];
    const model = buildReportChart(report, []);
    expect(model.percentScale).not.toBeNull();
    expect(model.percentScale!.max).toBeGreaterThanOrEqual(200);
    const layout = layoutReportChart(model, 960);
    expect(layout.marginPoints).toHaveLength(1);
    expect(layout.marginPoints[0].clamped).toBeNull();
    expect(layout.marginPoints[0].partial).toBe(true);
  });

  it("keeps visible category lines on the same scale and clamps partial outliers", () => {
    const report = purchaseOrderReportYearFixture();
    report.currentProjection.currentMonth!.actual.marginBps = 20_000;
    withCategorySeries(report, {
      FM: report.periods.map((_, index) => (index === 10 ? 25_000 : 2_500)),
    });
    const model = buildReportChart(report, ["FM"]);
    const layout = layoutReportChart(model, 960);
    const line = layout.categoryLines.find((entry) => entry.code === "FM")!;
    expect(line).toBeDefined();
    expect(line.points).toHaveLength(11);
    const last = line.points.at(-1)!;
    expect(last.value).toBe(250);
    expect(last.clamped).toBe("high");
    expect(last.partial).toBe(true);
    expect(last.y).toBeCloseTo(layout.marginPlot.y, 6);
    expect(line.dashedPath).not.toBeNull();
    expect(line.path).not.toBeNull();
    // The latest point is named once, in the right gutter, with its true
    // value; it is not labelled a second time beside its arrow.
    const end = layout.labels.find((label) => label.code === "FM");
    expect(end?.text).toBe("FM 250%");
    expect(end?.x).toBeGreaterThan(layout.plot.x + layout.plot.width);
    expect(
      layout.clampedLabels.some((label) => label.key === "FM" && label.index === 10)
    ).toBe(false);
  });

  it("labels a clamped earlier point beside its arrow, inside the plot", () => {
    const report = purchaseOrderReportYearFixture();
    // A range that starts mid-month: the first period is partial, so it is
    // outside the complete-period domain and clamps without being the latest
    // point (which the gutter names).
    report.periods[0] = { ...report.periods[0], partial: true, marginBps: 25_000 };
    const model = buildReportChart(report, []);
    const layout = layoutReportChart(model, 960);
    const label = layout.clampedLabels.find(
      (entry) => entry.key === "overall" && entry.index === 0
    );
    expect(label?.text).toBe("250%");
    expect(label?.direction).toBe("high");
    expect(label?.anchor).toBe("start");
    expect(label!.x).toBeGreaterThan(layout.centers[0]);
    expect(label!.x + label!.text.length * 6.4).toBeLessThanOrEqual(
      layout.dividerX!
    );
    expect(label!.y).toBeGreaterThanOrEqual(layout.marginPlot.y);
  });

  it("names every line once in a right gutter, de-overlapped, never over data", () => {
    const report = purchaseOrderReportYearFixture();
    // All four categories end on the same 25% point at the latest month
    // (November), so their labels must separate vertically.
    withCategorySeries(report, {
      FM: report.periods.map(() => 2_500),
      FAB: report.periods.map(() => 2_500),
      SUPPLY_GEN: report.periods.map(() => 2_500),
      OTHERS: report.periods.map(() => 2_500),
    });
    const model = buildReportChart(report, [
      "FM",
      "FAB",
      "SUPPLY_GEN",
      "OTHERS",
    ]);
    const layout = layoutReportChart(model, 960);
    const labels = layout.labels.filter((label) => label.kind === "category");
    expect(labels.map((label) => label.code).sort()).toEqual([
      "FAB",
      "FM",
      "OTHERS",
      "SUPPLY_GEN",
    ]);
    const plotRight = layout.plot.x + layout.plot.width;
    for (const label of labels) {
      expect(label.index).toBe(10);
      expect(label.text).toMatch(
        new RegExp(`^${categoryShortName(label.code!)} 25%$`)
      );
      // In the gutter: right of every bucket, the divider and the projected
      // region, and inside the drawing.
      expect(label.anchor).toBe("start");
      expect(label.x).toBeGreaterThan(plotRight);
      expect(label.x + label.text.length * 6.4).toBeLessThanOrEqual(layout.width);
      expect(label.y).toBeGreaterThanOrEqual(layout.marginPlot.y);
      expect(label.y).toBeLessThanOrEqual(
        layout.marginPlot.y + layout.marginPlot.height + 4
      );
      expect(label.leader).not.toBeNull();
      expect(label.leader!.x2).toBeLessThan(label.x);
    }
    expect(labels.find((label) => label.code === "SUPPLY_GEN")?.text).toBe(
      "Supply 25%"
    );
    const ys = layout.labels.map((label) => label.y).sort((a, b) => a - b);
    for (let index = 1; index < ys.length; index += 1) {
      expect(ys[index] - ys[index - 1]).toBeGreaterThanOrEqual(
        CHART_LABEL_MIN_GAP - 1e-6
      );
    }
  });

  it("drops the label gutter on a narrow card rather than squeezing the plot", () => {
    const report = purchaseOrderReportYearFixture();
    withCategorySeries(report, {
      FM: report.periods.map(() => 2_500),
    });
    const model = buildReportChart(report, ["FM"]);
    const narrow = layoutReportChart(model, 278);
    expect(narrow.width).toBe(278);
    expect(narrow.labels).toHaveLength(0);
    expect(narrow.plot.x + narrow.plot.width).toBe(278 - CHART_PAD_RIGHT);
    const wide = layoutReportChart(model, 1174);
    expect(wide.labels.length).toBeGreaterThan(0);
    expect(wide.plot.width).toBeGreaterThan(1174 * 0.6);
  });

  it("never lets two period labels overlap, at 360 or on the desktop", () => {
    const model = buildReportChart(purchaseOrderReportYearFixture(), []);
    for (const width of [278, 1174, 1454]) {
      const layout = layoutReportChart(model, width);
      const extents = layout.xLabels.map((label) => {
        const textWidth = label.label.length * 6.2;
        const left =
          label.anchor === "start"
            ? label.x
            : label.anchor === "end"
              ? label.x - textWidth
              : label.x - textWidth / 2;
        return { left, right: left + textWidth };
      });
      for (let index = 1; index < extents.length; index += 1) {
        expect(extents[index].left).toBeGreaterThanOrEqual(
          extents[index - 1].right + 4
        );
      }
      expect(extents[0].left).toBeGreaterThanOrEqual(0);
      expect(extents.at(-1)!.right).toBeLessThanOrEqual(layout.width);
    }
  });

  it("shades the projected region across both panels from the divider", () => {
    const model = buildReportChart(purchaseOrderReportYearFixture(), []);
    const layout = layoutReportChart(model, 1174);
    expect(layout.dividerX).not.toBeNull();
    expect(layout.projectedRegion).toEqual({
      x: layout.dividerX,
      width: layout.plot.x + layout.plot.width - layout.dividerX!,
    });
    expect(layout.xLabels.find((label) => label.index === 11)?.projected).toBe(
      true
    );
    expect(layout.xLabels.find((label) => label.index === 10)?.partial).toBe(
      true
    );
    const historical = layoutReportChart(
      buildReportChart(purchaseOrderReportFixture(), []),
      1174
    );
    expect(historical.projectedRegion).toBeNull();
  });

  it("de-overlaps the overall label with category labels when the last period is complete", () => {
    const report = purchaseOrderReportYearFixture();
    report.periods[10] = {
      ...report.periods[10],
      partial: false,
      inProgress: false,
    };
    withCategorySeries(report, {
      FM: report.periods.map(() => 2_500),
      FAB: report.periods.map(() => 2_500),
    });
    const model = buildReportChart(report, ["FM", "FAB"]);
    const layout = layoutReportChart(model, 960);
    const samePoint = layout.labels.filter((label) => label.index === 10);
    expect(samePoint).toHaveLength(3);
    const ys = samePoint.map((label) => label.y).sort((a, b) => a - b);
    for (let index = 1; index < ys.length; index += 1) {
      expect(ys[index] - ys[index - 1]).toBeGreaterThanOrEqual(12 - 1e-6);
    }
  });
});

function svgSafety(layout: ReturnType<typeof layoutReportChart>): boolean {
  const values: number[] = [layout.width, layout.height, layout.zeroY];
  for (const point of layout.projectionPoints) {
    values.push(point.x, point.y);
  }
  for (const tick of [...layout.moneyTicks, ...layout.percentTicks]) {
    values.push(tick.y);
  }
  for (const column of layout.columns) {
    values.push(
      column.amount.x,
      column.amount.y,
      column.capital.y,
      column.margin.y
    );
  }
  return values.every((value) => Number.isFinite(value));
}
