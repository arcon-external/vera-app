// Issue #631: the pure decisions behind the Reports performance chart.
//
// Nothing here fetches, formats a table, or recomputes a report figure. The
// module maps the normalized server snapshot into chart buckets, rounds one
// zero-inclusive domain per axis with the SAME nice-scale algorithm the Go PDF
// renderer uses (backend/render/report/scale.go, pinned by the shared
// testdata/chart_scales.json fixture), and lays out marks for a measured
// container width.
//
// Issue #638 replaces the old monthly/yearly forecast tables with one
// current-period ghost: remaining days in Month mode, or the current month's
// remainder plus the remaining months in Year mode. Projected buckets never
// enter an actual period, total or margin line.

import type { CurrencyInfo } from "./format";
import { formatReportCount, projectionReasonLabel } from "./poReportPage";
import type {
  PurchaseOrderReportCurrentProjectionRemainder,
  PurchaseOrderReportData,
  PurchaseOrderReportMetrics,
  PurchaseOrderReportProjectedBucket,
} from "./poReport";

/** One axis: zero-inclusive domain rounded to a 1/2/5 step. */
export interface ChartScale {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

export const CHART_TARGET_MONEY_TICKS = 5;
export const CHART_TARGET_PERCENT_TICKS = 4;

// Two stacked panels share one period axis: the money columns above and a
// dedicated margin percentage panel below, in the same SVG. Each panel has its
// own title row above its plot (CHART_PLOT_TOP for money, inside
// CHART_PANEL_GAP for margin), so a title never sits on an axis line or tick.
export const CHART_PLOT_TOP = 32;
export const CHART_PLOT_BOTTOM = 40;
export const CHART_MONEY_HEIGHT = 250;
export const CHART_PANEL_GAP = 48;
export const CHART_MARGIN_HEIGHT = 180;
export const CHART_HEIGHT =
  CHART_PLOT_TOP +
  CHART_MONEY_HEIGHT +
  CHART_PANEL_GAP +
  CHART_MARGIN_HEIGHT +
  CHART_PLOT_BOTTOM;
export const CHART_GUTTER_LEFT = 62;
/** The right pad when no end-of-line label gutter is drawn. */
export const CHART_PAD_RIGHT = 16;
export const CHART_MIN_GROUP_WIDTH = 12;
/** Minimum vertical distance between two end-of-line labels. */
export const CHART_LABEL_MIN_GAP = 14;
/** Space between the plot's right edge and the end-of-line labels. */
export const CHART_LABEL_GUTTER_GAP = 12;
/** Approximate advance of one 11px semibold label character. */
const LABEL_CHAR_WIDTH = 6.4;
/**
 * The label gutter is drawn only while the plot keeps at least this share of
 * the chart width; a narrower card keeps the plot and drops the end labels
 * (the chips, tooltip and table still name every value).
 */
const LABEL_GUTTER_MIN_PLOT_SHARE = 0.6;

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const CHART_CATEGORY_ORDER = [
  "FM",
  "FAB",
  "SUPPLY_GEN",
  "OTHERS",
  "UNASSIGNED",
] as const;

// Issue #724: the margin palette is distinct from the money bar colours
// (amount #2e6866, capital #9c7337, margin #387d59 / #ad453d). Colour is never
// the only distinction: every line also carries its own dash pattern and its
// legend label/code.
const CATEGORY_STYLE: Record<
  string,
  { color: string; dash: string }
> = {
  FM: { color: "#D9480F", dash: "0" },
  FAB: { color: "#1C7ED6", dash: "6 3" },
  SUPPLY_GEN: { color: "#7048E8", dash: "2 3" },
  OTHERS: { color: "#C2255C", dash: "9 3 2 3" },
  UNASSIGNED: { color: "#868E96", dash: "1 4" },
};

// The short name an end-of-line label and a chip lead with. Codes that are
// already short stay codes; SUPPLY_GEN and the words read as words.
const CATEGORY_SHORT: Record<string, string> = {
  FM: "FM",
  FAB: "FAB",
  SUPPLY_GEN: "Supply",
  OTHERS: "Others",
  UNASSIGNED: "Unassigned",
};

/** A category's short chart name: "FM", "Supply", "Others". */
export function categoryShortName(code: string): string {
  return CATEGORY_SHORT[code] ?? code;
}

const CURRENCY_UNITS = [
  { divisor: 1e18, suffix: "E" },
  { divisor: 1e15, suffix: "P" },
  { divisor: 1e12, suffix: "T" },
  { divisor: 1e9, suffix: "B" },
  { divisor: 1e6, suffix: "M" },
  { divisor: 1e3, suffix: "K" },
] as const;

export interface ReportChartBucket {
  key: string;
  periodStart: string;
  label: string;
  projected: boolean;
  partial: boolean;
  inProgress: boolean;
  /** Present for an actual bucket; null for a projected bucket. */
  poCount: number | null;
  amountMinor: number;
  /** Present for an actual bucket; null for a projected bucket. */
  costedMinor: number | null;
  /** Present for an actual bucket; null for a projected bucket. */
  uncostedMinor: number | null;
  capitalMinor: number;
  marginMinor: number;
  marginBps: number | null;
  /** Present for an actual bucket; null for a projected bucket. */
  coverageBps: number | null;
  projectedDetail: PurchaseOrderReportProjectedBucket | null;
  /**
   * Year view only: the current month's projected remainder, stacked on the
   * actual bar. Null for every other bucket.
   */
  remainder: PurchaseOrderReportCurrentProjectionRemainder | null;
}

export interface ReportChartCategory {
  code: string;
  /** The short name end labels and chips lead with. */
  shortLabel: string;
  label: string;
  color: string;
  dash: string;
  /** Aligned to the actual periods; null is a gap, never 0%. */
  values: Array<number | null>;
  visible: boolean;
}

export interface ReportChartModel {
  dataKey: string;
  bucket: string;
  buckets: ReportChartBucket[];
  actualCount: number;
  projectedCount: number;
  /** Index of the first projected bucket, or null when no divider is needed. */
  dividerIndex: number | null;
  moneyScale: ChartScale;
  percentScale: ChartScale | null;
  /** False when staff hid the overall PO margin % line. */
  overallVisible: boolean;
  /** True when the overall line and every category line are hidden. */
  marginLinesHidden: boolean;
  categories: ReportChartCategory[];
  categoryFootnote: string | null;
  /** The current-period explanation; null when a ghost is drawn. */
  projectionNote: string | null;
  /** "day" for the current month, "month" for the current year. */
  projectionKind: "day" | "month" | "none";
  /** True when the current month carries a projected remainder stack. */
  hasRemainder: boolean;
  hasNegativeMargin: boolean;
  hasUncosted: boolean;
  hasPartial: boolean;
  summary: string;
}

export interface ChartColumn {
  x: number;
  y: number;
  width: number;
  height: number;
  negative: boolean;
  value: number;
}

export interface ReportChartBucketGeometry {
  index: number;
  center: number;
  projected: boolean;
  amount: ChartColumn;
  capital: ChartColumn;
  margin: ChartColumn;
  /** The translucent projected remainder stacked on an actual month. */
  remainder: {
    amount: ChartColumn;
    capital: ChartColumn;
    margin: ChartColumn;
  } | null;
  uncosted: { x: number; y: number; width: number; height: number } | null;
}

export interface ReportChartXLabel {
  index: number;
  label: string;
  x: number;
  anchor: "start" | "middle" | "end";
  partial: boolean;
  projected: boolean;
}

/** One point on a margin percentage line, in the lower panel. */
export interface ReportChartMarginPoint {
  index: number;
  x: number;
  y: number;
  /** The true percentage (basis points / 100), never the clamped edge value. */
  value: number;
  /** Which edge the point was clamped to, or null when it sits in the domain. */
  clamped: "high" | "low" | null;
  /** True for a partial or in-progress actual period. */
  partial: boolean;
}

/** The overall or one category margin line, with solid and dashed segments. */
export interface ReportChartMarginSeries {
  code: string;
  color: string;
  dash: string;
  points: ReportChartMarginPoint[];
  /** Segments between complete actual periods. */
  path: string | null;
  /** Segments touching a partial or in-progress period. */
  dashedPath: string | null;
}

export interface ReportChartLeader {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** An end-of-line label: the overall latest value or a category's end value. */
export interface ReportChartEndLabel {
  kind: "overall" | "category";
  code: string | null;
  index: number;
  text: string;
  x: number;
  y: number;
  anchor: "start" | "end";
  leader: ReportChartLeader | null;
}

/** The small true-value label beside a clamped point at the panel edge. */
export interface ReportChartClampedLabel {
  key: string;
  kind: "overall" | "category";
  code: string | null;
  index: number;
  text: string;
  x: number;
  y: number;
  anchor: "start" | "end";
  direction: "high" | "low";
}

export interface ReportChartLayout {
  width: number;
  height: number;
  /** The upper money panel. */
  plot: { x: number; y: number; width: number; height: number };
  /** The lower margin-% panel, aligned to the same x range. */
  marginPlot: { x: number; y: number; width: number; height: number };
  groupWidth: number;
  barWidth: number;
  barGap: number;
  zeroY: number;
  centers: number[];
  moneyTicks: Array<{ value: number; y: number }>;
  percentTicks: Array<{ value: number; y: number }>;
  xLabels: ReportChartXLabel[];
  dividerX: number | null;
  /** The projected periods' span, shaded in both panels; null without one. */
  projectedRegion: { x: number; width: number } | null;
  /** One low-high amount window per projected bucket, at the amount column. */
  bandWhiskers: Array<{ x: number; lowY: number; highY: number }>;
  /**
   * Year view: the low-high range of the current month's remainder, drawn on
   * top of its actual amount column.
   */
  remainderWhisker: { x: number; lowY: number; highY: number } | null;
  columns: ReportChartBucketGeometry[];
  marginPath: string | null;
  marginDashedPath: string | null;
  marginPoints: ReportChartMarginPoint[];
  categoryLines: ReportChartMarginSeries[];
  /** End-of-line labels in the right gutter, one per visible line. */
  labels: ReportChartEndLabel[];
  /** Compact true-value labels for clamped points. */
  clampedLabels: ReportChartClampedLabel[];
  /**
   * The connected projected base line: the last actual period (with the
   * current month's remainder base stacked in Year view) followed by every
   * projected bucket's base amount, all at group-centre x.
   */
  projectionPoints: Array<{ index: number; x: number; y: number }>;
  projectionPath: string | null;
}

/**
 * The Go scale algorithm, line for line: zero-inclusive, 1/2/5 steps,
 * outward-rounded bounds, both bounds ticks, exact zero never -0.
 */
export function niceScale(
  min: number,
  max: number,
  targetTicks: number
): ChartScale {
  if (targetTicks < 2) targetTicks = 2;
  if (
    Number.isNaN(min) ||
    Number.isNaN(max) ||
    !Number.isFinite(min) ||
    !Number.isFinite(max)
  ) {
    return { min: 0, max: 1, step: 0.2, ticks: [0, 0.2, 0.4, 0.6, 0.8, 1] };
  }
  if (min > max) {
    const swap = min;
    min = max;
    max = swap;
  }
  if (min > 0) min = 0;
  if (max < 0) max = 0;
  if (min === 0 && max === 0) max = 1;

  const intervals = targetTicks - 1;
  let step = niceStep((max - min) / intervals);
  if (!Number.isFinite(step) || step <= 0) step = 1;

  let niceMin = Math.floor(min / step + 1e-9) * step;
  let niceMax = Math.ceil(max / step - 1e-9) * step;
  if (niceMin === 0) niceMin = 0;
  if (niceMax === 0) niceMax = 0;

  let count = Math.round((niceMax - niceMin) / step);
  if (count < 1) count = 1;

  const ticks: number[] = [];
  for (let index = 0; index <= count; index += 1) {
    const value = roundTick(niceMin + index * step, step);
    ticks.push(value === 0 ? 0 : value);
  }

  return { min: niceMin, max: niceMax, step, ticks };
}

function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const exponent = Math.floor(Math.log10(raw));
  const base = Math.pow(10, exponent);
  const fraction = raw / base;
  if (fraction < 1.5) return base;
  if (fraction < 3) return 2 * base;
  if (fraction < 7) return 5 * base;
  return 10 * base;
}

function roundTick(value: number, step: number): number {
  if (!Number.isFinite(step) || step <= 0) return value;
  let decimals = -Math.floor(Math.log10(step));
  if (decimals < 0) decimals = 0;
  if (decimals > 15) decimals = 15;
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/** Maps a value in a nice scale to the plot's y coordinate. */
export function scaleY(
  scale: ChartScale,
  value: number,
  top: number,
  height: number
): number {
  if (!Number.isFinite(value)) return top + height;
  if (scale.max === scale.min) return top + height;
  return top + height - ((value - scale.min) / (scale.max - scale.min)) * height;
}

// Two significant digits keep 1.234K at "1.2K" while still naming a small
// major-unit tick as "0.01" instead of collapsing it to "0". The exact figure
// stays in the tooltip and the table.
function trimDecimal(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Number(value.toPrecision(2)));
}

function compactMagnitude(value: number): string {
  const magnitude = Math.abs(value);
  for (const unit of CURRENCY_UNITS) {
    if (magnitude >= unit.divisor) {
      return trimDecimal(magnitude / unit.divisor) + unit.suffix;
    }
  }
  return trimDecimal(magnitude);
}

/** One compact axis number: K/M/B/T with one decimal, trimmed. */
export function compactChartNumber(value: number): string {
  if (!Number.isFinite(value)) return "-";
  return (value < 0 ? "-" : "") + compactMagnitude(value);
}

function currencyExponent(entry: CurrencyInfo): number {
  return Number.isFinite(entry.exponent) && entry.exponent > 0
    ? Math.trunc(entry.exponent)
    : 0;
}

/**
 * A compact money tick in the currency's own convention. The minor-unit value
 * is converted to major units first, so USD 123456 reads "$1.2K", not "$123.5K".
 * A null catalogue entry renders "-": no symbol is invented.
 */
export function compactChartMoney(
  entry: CurrencyInfo | null,
  value: number
): string {
  if (entry === null || !Number.isFinite(value)) return "-";
  const divisor = Math.pow(10, currencyExponent(entry));
  const bare = compactMagnitude(value / divisor);
  const negative = value < 0;
  const prefix =
    entry.position === "after" ? "" : entry.symbol + (entry.symbolSpaced ? " " : "");
  const suffix =
    entry.position === "after"
      ? (entry.symbolSpaced ? " " : "") + entry.symbol
      : "";
  return (negative ? "−" : "") + prefix + bare + suffix;
}

/** A percentage-axis tick, matching the PDF's compact extreme-value rule. */
export function formatPercentTick(value: number): string {
  if (!Number.isFinite(value)) return "-";
  const negative = value < 0;
  const magnitude = Math.abs(value);
  const body =
    magnitude >= 10_000
      ? compactMagnitude(magnitude)
      : Number.isInteger(magnitude)
        ? String(magnitude)
        : String(Number(magnitude.toFixed(6)));
  return (negative ? "−" : "") + body + "%";
}

/** A compact margin label such as "24%" or "200%" for end/clamped labels. */
export function formatMarginPct(value: number): string {
  if (!Number.isFinite(value)) return "-";
  const rounded = Math.round(value * 10) / 10;
  if (rounded < 0) return `−${-rounded}%`;
  return `${rounded === 0 ? 0 : rounded}%`;
}

/** A period's short chart label: "19", "Nov 26", "Q2 26" or "2026". */
export function chartPeriodLabel(periodStart: string, bucket: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(periodStart.trim());
  if (match === null) return periodStart;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return periodStart;
  }
  if (bucket === "year") return String(year);
  if (bucket === "day") return String(day);
  const shortYear = String(year % 100).padStart(2, "0");
  if (bucket === "quarter") {
    return `Q${Math.floor((month - 1) / 3) + 1} ${shortYear}`;
  }
  return `${MONTHS[month - 1]} ${shortYear}`;
}

/**
 * A stable identity for the chart's data. A parent re-render with the same
 * snapshot keeps it; a filter change, a retry that produced different figures,
 * or a changed projection starts a new one. Legend visibility is deliberately
 * not part of it: toggling a line rescales the percentage axis but is not a
 * data change.
 */
export function reportChartDataKey(report: PurchaseOrderReportData): string {
  const periods = report.periods.map((period) => [
    period.periodStart,
    period.partial ? 1 : 0,
    period.inProgress ? 1 : 0,
    period.poCount,
    period.amountMinor,
    period.costedMinor,
    period.uncostedMinor,
    period.capitalMinor,
    period.marginMinor,
    period.marginBps,
    period.coverageBps,
  ]);
  const series =
    report.filter.category === "all"
      ? report.categorySeries.map((entry) => [
          entry.businessCategory,
          ...entry.marginBps,
        ])
      : [];
  // The current-period projection is the only forecast this view draws. Its
  // mode, status, buckets and remainder are part of the motion identity so a
  // recomputed ghost replays once, while the old monthly/yearly series (never
  // drawn now) cannot replay the marks.
  const current = report.currentProjection;
  const currentSeries = [
    current.mode,
    current.status,
    current.reason ?? "",
    current.method,
    current.basis.from,
    current.basis.to,
    current.basis.units,
    current.basis.poCount,
    current.basis.asOf,
    current.buckets.map((bucket) => [
      bucket.periodStart,
      bucket.amountLowMinor,
      bucket.amountBaseMinor,
      bucket.amountHighMinor,
      bucket.capitalMinor,
      bucket.marginMinor,
      bucket.marginBps,
      bucket.sampleSize,
      bucket.source,
    ]),
    current.currentMonth === undefined
      ? null
      : [
          current.currentMonth.actual.poCount,
          current.currentMonth.actual.amountMinor,
          current.currentMonth.actual.costedMinor,
          current.currentMonth.actual.uncostedMinor,
          current.currentMonth.actual.capitalMinor,
          current.currentMonth.actual.marginMinor,
          current.currentMonth.actual.marginBps,
          current.currentMonth.actual.coverageBps,
          current.currentMonth.remainder.low,
          current.currentMonth.remainder.base,
          current.currentMonth.remainder.high,
          current.currentMonth.remainder.capital,
          current.currentMonth.remainder.margin,
          current.currentMonth.remainder.marginBps,
          current.currentMonth.remainder.sampleSize,
          current.currentMonth.remainder.source,
        ],
  ];
  return JSON.stringify([
    report.asOf,
    report.filter.from,
    report.filter.to,
    report.filter.bucket,
    report.filter.category,
    report.filter.currency,
    report.totals.poCount,
    report.totals.amountMinor,
    report.totals.costedMinor,
    report.totals.uncostedMinor,
    report.totals.capitalMinor,
    report.totals.marginMinor,
    report.totals.marginBps,
    report.totals.coverageBps,
    periods,
    series,
    currentSeries,
  ]);
}

function bucketWord(count: number, bucket: string): string {
  switch (bucket) {
    case "year":
      return count === 1 ? "year" : "years";
    case "quarter":
      return count === 1 ? "quarter" : "quarters";
    case "day":
      return count === 1 ? "day" : "days";
    default:
      return count === 1 ? "monthly period" : "monthly periods";
  }
}

function categoryRowLabel(report: PurchaseOrderReportData, code: string): string {
  const row = report.categories.find((entry) => entry.businessCategory === code);
  if (row !== undefined && row.label.trim() !== "") return row.label;
  if (code === "UNASSIGNED") return "Unassigned";
  return code;
}

function actualBucket(
  period: PurchaseOrderReportData["periods"][number],
  bucket: string
): ReportChartBucket {
  return {
    key: `actual:${period.periodStart}`,
    periodStart: period.periodStart,
    label: chartPeriodLabel(period.periodStart, bucket),
    projected: false,
    partial: period.partial,
    inProgress: period.inProgress,
    poCount: period.poCount,
    amountMinor: period.amountMinor,
    costedMinor: period.costedMinor,
    uncostedMinor: period.uncostedMinor,
    capitalMinor: period.capitalMinor,
    marginMinor: period.marginMinor,
    marginBps: period.marginBps,
    coverageBps: period.coverageBps,
    projectedDetail: null,
    remainder: null,
  };
}

function projectedBucket(
  bucket: PurchaseOrderReportProjectedBucket,
  viewBucket: string
): ReportChartBucket {
  return {
    key: `projected:${bucket.periodStart}`,
    periodStart: bucket.periodStart,
    label: chartPeriodLabel(bucket.periodStart, viewBucket),
    projected: true,
    partial: false,
    inProgress: false,
    poCount: null,
    amountMinor: bucket.amountBaseMinor,
    costedMinor: null,
    uncostedMinor: null,
    capitalMinor: bucket.capitalMinor,
    marginMinor: bucket.marginMinor,
    marginBps: bucket.marginBps,
    coverageBps: null,
    projectedDetail: bucket,
    remainder: null,
  };
}

function categoryModel(
  report: PurchaseOrderReportData,
  visible: ReadonlySet<string>,
  actualCount: number
): Pick<ReportChartModel, "categories" | "categoryFootnote"> {
  if (report.filter.category !== "all") {
    return {
      categories: [],
      categoryFootnote: "Category margin lines appear only with All categories.",
    };
  }

  const present = new Map(
    report.categorySeries.map((entry) => [entry.businessCategory, entry])
  );
  const rows = new Set(
    report.categories.map((entry) => entry.businessCategory)
  );
  const codes = CHART_CATEGORY_ORDER.filter(
    (code) => present.has(code) || rows.has(code)
  );
  const available = codes.filter((code) => {
    const series = present.get(code);
    return (
      series !== undefined &&
      series.marginBps
        .slice(0, actualCount)
        .some((value) => value !== null)
    );
  });
  const categories: ReportChartCategory[] = available.map((code) => {
    const series = present.get(code)!;
    const style = CATEGORY_STYLE[code] ?? { color: "#64748B", dash: "2 2" };
    return {
      code,
      shortLabel: categoryShortName(code),
      label: categoryRowLabel(report, code),
      color: style.color,
      dash: style.dash,
      values: series.marginBps
        .slice(0, actualCount)
        .map((value) => (value === null ? null : value / 100)),
      visible: visible.has(code),
    };
  });

  const omitted = codes.filter((code) => !available.includes(code));
  const omittedLabels = omitted
    .map((code) => categoryRowLabel(report, code))
    .join(", ");
  let footnote: string | null = null;
  if (categories.length === 0) {
    footnote =
      omittedLabels === ""
        ? "Category margin lines are omitted: the report carries no per-period category margin series."
        : `No per-period category margin series for ${omittedLabels}; category margin lines are omitted.`;
  } else if (omitted.length > 0) {
    footnote = `No per-period category margin series for ${omittedLabels}; those category margin lines are omitted.`;
  }

  return { categories, categoryFootnote: footnote };
}

/** The first day of the calendar month an ISO date belongs to. */
function monthStartOf(value: string): string {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(value.trim());
  return match === null ? "" : `${match[1]}-${match[2]}-01`;
}

/** Maps the normalized report to chart buckets and both axis domains. */
export function buildReportChart(
  report: PurchaseOrderReportData,
  visibleCategories: readonly string[] = [],
  overallVisible = true
): ReportChartModel {
  const bucket = report.filter.bucket;
  const visible = new Set(visibleCategories);
  const current = report.currentProjection;
  const currentDayView = current.mode === "day" && bucket === "day";
  const currentMonthView = current.mode === "month" && bucket === "month";
  const asOfMonth = monthStartOf(report.asOf);

  // A day or month report materializes the whole calendar period, including
  // days and months that have not happened yet. Those are not actual evidence:
  // the current-period view stops at the as-of day and the server's ghost
  // buckets continue the axis.
  let periods = report.periods;
  if (currentDayView) {
    periods = periods.filter((period) => period.periodStart <= report.asOf);
  } else if (currentMonthView) {
    periods = periods.filter((period) => period.periodStart <= asOfMonth);
  }
  const actual = periods.map((period) => actualBucket(period, bucket));

  if (
    currentMonthView &&
    current.status === "available" &&
    current.currentMonth !== undefined
  ) {
    const index = actual.findIndex(
      (entry) => entry.periodStart === asOfMonth
    );
    if (index >= 0) {
      // The server returns the current month twice: as a period row and as
      // currentMonth.actual. The latter is the one the current-period
      // contract names for this bar, so the stacked remainder sits on exactly
      // the month-to-date figures the forecast was derived from.
      const monthToDate = current.currentMonth.actual;
      actual[index] = {
        ...actual[index],
        poCount: monthToDate.poCount,
        amountMinor: monthToDate.amountMinor,
        costedMinor: monthToDate.costedMinor,
        uncostedMinor: monthToDate.uncostedMinor,
        capitalMinor: monthToDate.capitalMinor,
        marginMinor: monthToDate.marginMinor,
        marginBps: monthToDate.marginBps,
        coverageBps: monthToDate.coverageBps,
        remainder: current.currentMonth.remainder,
      };
    }
  }

  const projectionKind: ReportChartModel["projectionKind"] =
    bucket === "day" ? "day" : bucket === "month" ? "month" : "none";
  let projectionNote: string | null = null;
  let projected: ReportChartBucket[] = [];

  if (currentDayView || currentMonthView) {
    if (current.status !== "available") {
      projectionNote = `No current-period projection is drawn: ${projectionReasonLabel(
        current.reason
      )}`;
    } else if (
      bucket === "day" &&
      current.buckets.length === 0
    ) {
      projectionNote = "No remaining days to project in this month.";
    } else if (
      bucket === "month" &&
      current.buckets.length === 0 &&
      current.currentMonth === undefined
    ) {
      projectionNote = "No remaining months to project in this year.";
    } else {
      projected = current.buckets.map((entry) =>
        projectedBucket(entry, bucket)
      );
    }
  } else if (bucket === "quarter" || bucket === "year") {
    projectionNote =
      "Current-period projections appear in the Month and Year views.";
  } else {
    projectionNote =
      current.mode === "none"
        ? `No current-period projection is drawn: ${projectionReasonLabel(
            current.reason
          )}`
        : "No current-period projection is drawn for this view.";
  }

  const buckets = [...actual, ...projected];
  const moneyValues: number[] = [0];
  for (const entry of actual) {
    moneyValues.push(entry.amountMinor, entry.capitalMinor, entry.marginMinor);
    if (entry.remainder !== null) {
      moneyValues.push(
        entry.amountMinor + entry.remainder.low,
        entry.amountMinor + entry.remainder.base,
        entry.amountMinor + entry.remainder.high,
        entry.capitalMinor + entry.remainder.capital,
        entry.marginMinor + entry.remainder.margin
      );
    }
  }
  for (const entry of projected) {
    if (entry.projectedDetail !== null) {
      moneyValues.push(
        entry.projectedDetail.amountLowMinor,
        entry.projectedDetail.amountBaseMinor,
        entry.projectedDetail.amountHighMinor
      );
    }
    moneyValues.push(entry.capitalMinor, entry.marginMinor);
  }
  const moneyScale = niceScale(
    moneyValues.reduce((min, value) => Math.min(min, value), 0),
    moneyValues.reduce((max, value) => Math.max(max, value), 0),
    CHART_TARGET_MONEY_TICKS
  );

  const { categories, categoryFootnote } = categoryModel(
    report,
    visible,
    actual.length
  );
  // Issue #724: the percentage domain is built from complete actual periods
  // only (neither partial nor in-progress) for the overall line and every
  // visible category line. A partial period is still drawn, clamped to the
  // edge when it falls outside the domain. When no complete period exists at
  // all, fall back to every available actual value.
  const completeActual = actual.map(
    (entry) => !entry.partial && !entry.inProgress
  );
  const completeValues: number[] = [];
  const allValues: number[] = [];
  const collectPercent = (value: number | null, index: number) => {
    if (value === null || !Number.isFinite(value)) return;
    allValues.push(value);
    if (completeActual[index]) completeValues.push(value);
  };
  const hasOverallSeries = actual.some((entry) => entry.marginBps !== null);
  if (overallVisible) {
    actual.forEach((entry, index) =>
      collectPercent(
        entry.marginBps === null ? null : entry.marginBps / 100,
        index
      )
    );
  }
  for (const category of categories) {
    if (!category.visible) continue;
    category.values.forEach((value, index) => collectPercent(value, index));
  }
  const percentValues =
    completeValues.length > 0 ? completeValues : allValues;
  const percentScale =
    percentValues.length === 0
      ? null
      : niceScale(
          percentValues.reduce((min, value) => Math.min(min, value), 0),
          percentValues.reduce((max, value) => Math.max(max, value), 0),
          CHART_TARGET_PERCENT_TICKS
        );

  const hasRemainder = actual.some((entry) => entry.remainder !== null);
  const hasNegativeMargin =
    buckets.some((entry) => entry.marginMinor < 0) ||
    actual.some((entry) => (entry.remainder?.margin ?? 0) < 0);
  const hasUncosted = actual.some((entry) => (entry.uncostedMinor ?? 0) > 0);
  const hasPartial = actual.some((entry) => entry.partial || entry.inProgress);
  const summaryParts = [
    `${formatReportCount(report.totals.poCount)} POs across ${
      actual.length
    } actual ${bucketWord(actual.length, bucket)}.`,
  ];
  if (projected.length > 0) {
    summaryParts.push(
      `${projected.length} projected ${bucketWord(
        projected.length,
        bucket
      )} after the divider.`
    );
  }
  if (hasRemainder) {
    summaryParts.push("This month's remainder is projected.");
  }

  return {
    dataKey: reportChartDataKey(report),
    bucket,
    buckets,
    actualCount: actual.length,
    projectedCount: projected.length,
    dividerIndex:
      projected.length > 0 && actual.length > 0 ? actual.length : null,
    moneyScale,
    percentScale,
    overallVisible,
    // Every margin line is switched off while there is something to show: the
    // panel keeps its frame and says so instead of drawing an empty grid.
    marginLinesHidden:
      !overallVisible &&
      !categories.some((category) => category.visible) &&
      (hasOverallSeries || categories.length > 0),
    categories,
    categoryFootnote,
    projectionNote,
    projectionKind,
    hasRemainder,
    hasNegativeMargin,
    hasUncosted,
    hasPartial,
    summary: summaryParts.join(" "),
  };
}

function moneyColumn(
  value: number,
  x: number,
  width: number,
  zeroY: number,
  scale: ChartScale,
  plotY: number,
  plotHeight: number
): ChartColumn {
  const y = scaleY(scale, value, plotY, plotHeight);
  return {
    x,
    y: Math.min(y, zeroY),
    width,
    height: Math.abs(y - zeroY),
    negative: value < 0,
    value,
  };
}

/**
 * A segment stacked on an actual value: it starts at the actual bar's top and
 * ends at actual + projected. The segment's own value is the projected part,
 * so its tooltip and data attributes can never be mistaken for the actual.
 */
function stackedColumn(
  baseValue: number,
  delta: number,
  x: number,
  width: number,
  scale: ChartScale,
  plotY: number,
  plotHeight: number
): ChartColumn {
  const startY = scaleY(scale, baseValue, plotY, plotHeight);
  const endY = scaleY(scale, baseValue + delta, plotY, plotHeight);
  return {
    x,
    y: Math.min(startY, endY),
    width,
    height: Math.abs(endY - startY),
    negative: delta < 0,
    value: delta,
  };
}

function linePath(
  points: Array<{ index: number; x: number; y: number }>
): string {
  let path = "";
  let previous = -2;
  for (const point of points) {
    const pair = `${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
    path += point.index === previous + 1 ? ` L ${pair}` : ` M ${pair}`;
    previous = point.index;
  }
  return path.trim();
}

function xLabelAnchor(
  center: number,
  textWidth: number,
  chartWidth: number
): "start" | "middle" | "end" {
  if (center - textWidth / 2 < 0) return "start";
  if (center + textWidth / 2 > chartWidth) return "end";
  return "middle";
}

function lastValueIndex(values: Array<number | null>): number | null {
  for (let index = values.length - 1; index >= 0; index -= 1) {
    const value = values[index];
    if (value !== null && value !== undefined && Number.isFinite(value)) {
      return index;
    }
  }
  return null;
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function marginPoints(
  values: Array<number | null>,
  model: ReportChartModel,
  centers: number[],
  scale: ChartScale,
  marginPlot: ReportChartLayout["marginPlot"]
): ReportChartMarginPoint[] {
  const points: ReportChartMarginPoint[] = [];
  const count = Math.min(model.actualCount, values.length);
  for (let index = 0; index < count; index += 1) {
    const value = values[index];
    if (value === null || value === undefined || !Number.isFinite(value)) {
      continue;
    }
    const bucket = model.buckets[index];
    let clamped: ReportChartMarginPoint["clamped"] = null;
    let y: number;
    if (value > scale.max) {
      clamped = "high";
      y = marginPlot.y;
    } else if (value < scale.min) {
      clamped = "low";
      y = marginPlot.y + marginPlot.height;
    } else {
      y = clampNumber(
        scaleY(scale, value, marginPlot.y, marginPlot.height),
        marginPlot.y,
        marginPlot.y + marginPlot.height
      );
    }
    points.push({
      index,
      x: centers[index],
      y,
      value,
      clamped,
      partial: bucket.partial || bucket.inProgress,
    });
  }
  return points;
}

function seriesPaths(points: ReportChartMarginPoint[]): {
  path: string | null;
  dashedPath: string | null;
} {
  const runs: Array<{
    dashed: boolean;
    points: ReportChartMarginPoint[];
  }> = [];
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1];
    const to = points[index];
    if (to.index !== from.index + 1) continue;
    const dashed = from.partial || to.partial;
    const previous = runs[runs.length - 1];
    if (
      previous !== undefined &&
      previous.dashed === dashed &&
      previous.points[previous.points.length - 1] === from
    ) {
      previous.points.push(to);
    } else {
      runs.push({ dashed, points: [from, to] });
    }
  }
  const build = (dashed: boolean): string | null => {
    const selected = runs.filter((run) => run.dashed === dashed);
    if (selected.length === 0) return null;
    return selected
      .map((run) =>
        run.points
          .map(
            (point, index) =>
              `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`
          )
          .join(" ")
      )
      .join(" ");
  };
  return { path: build(false), dashedPath: build(true) };
}

interface LabelDraft {
  kind: "overall" | "category";
  code: string | null;
  index: number;
  text: string;
  pointX: number;
  pointY: number;
}

function labelTextWidth(text: string): number {
  return text.length * LABEL_CHAR_WIDTH;
}

/**
 * End-of-line labels live in a dedicated gutter right of the plot, never over
 * data. Each label starts at its line's last point height; labels are then
 * pushed apart to CHART_LABEL_MIN_GAP and kept inside the margin panel's
 * vertical range. Every label carries a leader from its point to the gutter so
 * a moved label still reads as belonging to its line.
 */
function layoutGutterLabels(
  drafts: LabelDraft[],
  marginPlot: ReportChartLayout["marginPlot"],
  labelX: number
): ReportChartEndLabel[] {
  if (drafts.length === 0) return [];
  const minY = marginPlot.y;
  const maxY = marginPlot.y + marginPlot.height;
  const order = drafts
    .map((_, position) => position)
    .sort((left, right) => {
      const delta = drafts[left].pointY - drafts[right].pointY;
      if (delta !== 0) return delta;
      // The overall line leads a tie so it keeps its real height.
      if (drafts[left].kind !== drafts[right].kind) {
        return drafts[left].kind === "overall" ? -1 : 1;
      }
      return left - right;
    });
  const ys = order.map((position) =>
    clampNumber(drafts[position].pointY, minY, maxY)
  );
  for (let position = 1; position < ys.length; position += 1) {
    ys[position] = Math.max(ys[position], ys[position - 1] + CHART_LABEL_MIN_GAP);
  }
  if (ys[ys.length - 1] > maxY) {
    ys[ys.length - 1] = maxY;
    for (let position = ys.length - 2; position >= 0; position -= 1) {
      ys[position] = Math.min(ys[position], ys[position + 1] - CHART_LABEL_MIN_GAP);
    }
  }
  return order.map((position, sortedIndex) => {
    const draft = drafts[position];
    const y = ys[sortedIndex];
    const startX = draft.pointX + 5;
    const endX = labelX - 4;
    return {
      kind: draft.kind,
      code: draft.code,
      index: draft.index,
      text: draft.text,
      x: labelX,
      // The text baseline sits 3.5px under the label's centre line.
      y: y + 3.5,
      anchor: "start" as const,
      leader:
        endX - startX > 2
          ? { x1: startX, y1: draft.pointY, x2: endX, y2: y }
          : null,
    };
  });
}

interface ClampedLabelDraft {
  key: string;
  kind: "overall" | "category";
  code: string | null;
  index: number;
  text: string;
  pointX: number;
  pointY: number;
  direction: "high" | "low";
}

function layoutClampedLabels(
  drafts: ClampedLabelDraft[],
  marginPlot: ReportChartLayout["marginPlot"],
  limitRight: number
): ReportChartClampedLabel[] {
  const stack = new Map<string, number>();
  return drafts.map((draft) => {
    const slotKey = `${draft.index}:${draft.direction}`;
    const slot = stack.get(slotKey) ?? 0;
    stack.set(slotKey, slot + 1);
    // Beside the arrow, on whichever side keeps the label off the projected
    // divider and inside the plot.
    const right = draft.pointX + 8 + labelTextWidth(draft.text) <= limitRight - 4;
    const x = draft.pointX + (right ? 8 : -8);
    const baseY =
      draft.direction === "high"
        ? marginPlot.y + 4
        : marginPlot.y + marginPlot.height + 2;
    const y =
      draft.direction === "high"
        ? Math.min(marginPlot.y + marginPlot.height - 2, baseY + slot * 12)
        : Math.max(marginPlot.y + 8, baseY - slot * 12);
    return {
      key: draft.key,
      kind: draft.kind,
      code: draft.code,
      index: draft.index,
      text: draft.text,
      x,
      y,
      anchor: right ? "start" : "end",
      direction: draft.direction,
    };
  });
}

/** Lays the model out for a measured container width. Pure and finite. */
export function layoutReportChart(
  model: ReportChartModel,
  width: number
): ReportChartLayout {
  const safeWidth =
    Number.isFinite(width) && width > 0 ? Math.round(width) : 960;
  const count = model.buckets.length;
  const minPlotWidth = count > 0 ? count * CHART_MIN_GROUP_WIDTH : 0;
  const chartWidth = Math.max(
    safeWidth,
    CHART_GUTTER_LEFT + CHART_PAD_RIGHT + minPlotWidth
  );

  // The end-of-line texts depend on values only, so the gutter is sized before
  // any geometry: each visible line is named once at its latest point.
  const overallValues = model.buckets
    .slice(0, model.actualCount)
    .map((entry) =>
      entry.marginBps === null ? null : entry.marginBps / 100
    );
  const endTexts: Array<Omit<LabelDraft, "pointX" | "pointY">> = [];
  if (model.percentScale !== null) {
    const overallIndex = model.overallVisible
      ? lastValueIndex(overallValues)
      : null;
    if (overallIndex !== null) {
      endTexts.push({
        kind: "overall",
        code: null,
        index: overallIndex,
        text: `PO margin % ${formatMarginPct(overallValues[overallIndex]!)}`,
      });
    }
    for (const category of model.categories) {
      if (!category.visible) continue;
      const index = lastValueIndex(
        category.values.slice(0, model.actualCount)
      );
      if (index === null) continue;
      endTexts.push({
        kind: "category",
        code: category.code,
        index,
        text: `${category.shortLabel} ${formatMarginPct(category.values[index]!)}`,
      });
    }
  }
  // The gutter is sized for every line that could be labelled, shown or not,
  // so toggling a line never changes the plot width.
  const gutterTexts: string[] = [];
  {
    const overallIndex = lastValueIndex(overallValues);
    if (overallIndex !== null) {
      gutterTexts.push(
        `PO margin % ${formatMarginPct(overallValues[overallIndex]!)}`
      );
    }
    for (const category of model.categories) {
      const index = lastValueIndex(
        category.values.slice(0, model.actualCount)
      );
      if (index === null) continue;
      gutterTexts.push(
        `${category.shortLabel} ${formatMarginPct(category.values[index]!)}`
      );
    }
  }
  const gutterWidth =
    gutterTexts.length === 0
      ? 0
      : Math.ceil(
          CHART_LABEL_GUTTER_GAP +
            gutterTexts.reduce(
              (widest, text) => Math.max(widest, labelTextWidth(text)),
              0
            ) +
            8
        );
  const useGutter =
    gutterWidth > 0 &&
    chartWidth - CHART_GUTTER_LEFT - gutterWidth >=
      Math.max(minPlotWidth, chartWidth * LABEL_GUTTER_MIN_PLOT_SHARE);
  const rightPad = useGutter ? gutterWidth : CHART_PAD_RIGHT;
  const plot = {
    x: CHART_GUTTER_LEFT,
    y: CHART_PLOT_TOP,
    width: Math.max(1, chartWidth - CHART_GUTTER_LEFT - rightPad),
    height: CHART_MONEY_HEIGHT,
  };
  const marginPlot = {
    x: plot.x,
    y: plot.y + plot.height + CHART_PANEL_GAP,
    width: plot.width,
    height: CHART_MARGIN_HEIGHT,
  };
  const groupWidth = count > 0 ? plot.width / count : 0;
  const barGap = Math.max(1, Math.min(4, groupWidth * 0.035));
  const barWidth =
    count > 0
      ? Math.min(
          26,
          Math.max(3, (groupWidth * 0.72 - 2 * barGap) / 3)
        )
      : 0;
  const zeroY = scaleY(model.moneyScale, 0, plot.y, plot.height);
  const centers = model.buckets.map(
    (_, index) => plot.x + (index + 0.5) * groupWidth
  );

  const moneyTicks = model.moneyScale.ticks.map((value) => ({
    value,
    y: scaleY(model.moneyScale, value, plot.y, plot.height),
  }));
  const percentTicks =
    model.percentScale === null
      ? []
      : model.percentScale.ticks.map((value) => ({
          value,
          y: scaleY(
            model.percentScale!,
            value,
            marginPlot.y,
            marginPlot.height
          ),
        }));

  const maxLabelLength = model.buckets.reduce(
    (longest, entry) => Math.max(longest, entry.label.length),
    0
  );
  const labelInterval =
    groupWidth > 0
      ? Math.max(1, Math.ceil((maxLabelLength * 6.2 + 10) / groupWidth))
      : 1;
  const labelIndices: number[] = [];
  for (let index = 0; index < count; index += labelInterval) {
    labelIndices.push(index);
  }
  const lastIndex = count - 1;
  if (
    count > 0 &&
    labelIndices[labelIndices.length - 1] !== lastIndex
  ) {
    while (
      labelIndices.length > 1 &&
      lastIndex - labelIndices[labelIndices.length - 1] < labelInterval
    ) {
      labelIndices.pop();
    }
    labelIndices.push(lastIndex);
  }
  const xLabels = labelIndices.map((index) => ({
    index,
    label: model.buckets[index].label,
    x: centers[index],
    // Centred under its bucket like every other label; only a label that
    // would run off the drawing is pinned to its edge instead. A start-anchored
    // first label ran into the second one on a narrow card.
    anchor: xLabelAnchor(
      centers[index],
      model.buckets[index].label.length * 6.2,
      chartWidth
    ),
    partial:
      model.buckets[index].partial || model.buckets[index].inProgress,
    projected: model.buckets[index].projected,
  }));

  const columns: ReportChartBucketGeometry[] = model.buckets.map(
    (entry, index) => {
      const center = centers[index];
      const totalWidth = 3 * barWidth + 2 * barGap;
      const start = center - totalWidth / 2;
      const amountX = start;
      const capitalX = start + barWidth + barGap;
      const marginX = start + 2 * (barWidth + barGap);
      const amount = moneyColumn(
        entry.amountMinor,
        amountX,
        barWidth,
        zeroY,
        model.moneyScale,
        plot.y,
        plot.height
      );
      const capital = moneyColumn(
        entry.capitalMinor,
        capitalX,
        barWidth,
        zeroY,
        model.moneyScale,
        plot.y,
        plot.height
      );
      const margin = moneyColumn(
        entry.marginMinor,
        marginX,
        barWidth,
        zeroY,
        model.moneyScale,
        plot.y,
        plot.height
      );

      const remainder =
        entry.remainder === null
          ? null
          : {
              amount: stackedColumn(
                entry.amountMinor,
                entry.remainder.base,
                amountX,
                barWidth,
                model.moneyScale,
                plot.y,
                plot.height
              ),
              capital: stackedColumn(
                entry.capitalMinor,
                entry.remainder.capital,
                capitalX,
                barWidth,
                model.moneyScale,
                plot.y,
                plot.height
              ),
              margin: stackedColumn(
                entry.marginMinor,
                entry.remainder.margin,
                marginX,
                barWidth,
                model.moneyScale,
                plot.y,
                plot.height
              ),
            };

      let uncosted: ReportChartBucketGeometry["uncosted"] = null;
      if (
        !entry.projected &&
        entry.costedMinor !== null &&
        (entry.uncostedMinor ?? 0) > 0
      ) {
        const costedY = scaleY(
          model.moneyScale,
          entry.costedMinor,
          plot.y,
          plot.height
        );
        const amountY = scaleY(
          model.moneyScale,
          entry.amountMinor,
          plot.y,
          plot.height
        );
        const top = Math.min(costedY, amountY);
        const height = Math.abs(costedY - amountY);
        if (height > 0.2) {
          uncosted = { x: amountX, y: top, width: barWidth, height };
        }
      }

      return {
        index,
        center,
        projected: entry.projected,
        amount,
        capital,
        margin,
        remainder,
        uncosted,
      };
    }
  );

  // A projected amount is a range, not a single number. One vertical whisker
  // per projected bucket states that range at the period it belongs to; a
  // filled polygon across buckets read as a floating object and hid which
  // month a low/high belonged to.
  const bandWhiskers =
    model.projectedCount === 0
      ? []
      : model.buckets.slice(model.actualCount).map((entry, index) => {
          const x = centers[model.actualCount + index];
          const lowY = scaleY(
            model.moneyScale,
            entry.projectedDetail?.amountLowMinor ?? 0,
            plot.y,
            plot.height
          );
          const highY = scaleY(
            model.moneyScale,
            entry.projectedDetail?.amountHighMinor ?? 0,
            plot.y,
            plot.height
          );
          return { x, lowY, highY };
        });

  const remainderIndex = model.buckets.findIndex(
    (entry) => entry.remainder !== null
  );
  const remainderWhisker =
    remainderIndex < 0
      ? null
      : (() => {
          const entry = model.buckets[remainderIndex];
          const remainder = entry.remainder!;
          return {
            x: centers[remainderIndex],
            lowY: scaleY(
              model.moneyScale,
              entry.amountMinor + remainder.low,
              plot.y,
              plot.height
            ),
            highY: scaleY(
              model.moneyScale,
              entry.amountMinor + remainder.high,
              plot.y,
              plot.height
            ),
          };
        })();

  const overallPoints =
    model.percentScale === null || !model.overallVisible
      ? []
      : marginPoints(
          overallValues,
          model,
          centers,
          model.percentScale,
          marginPlot
        );
  const overallPaths = seriesPaths(overallPoints);

  const categoryLines: ReportChartMarginSeries[] =
    model.percentScale === null
      ? []
      : model.categories
          .filter((category) => category.visible)
          .map((category) => {
            const points = marginPoints(
              category.values,
              model,
              centers,
              model.percentScale!,
              marginPlot
            );
            const paths = seriesPaths(points);
            return {
              code: category.code,
              color: category.color,
              dash: category.dash,
              points,
              path: paths.path,
              dashedPath: paths.dashedPath,
            };
          })
          .filter((line) => line.points.length > 0);

  const dividerX =
    model.dividerIndex === null
      ? null
      : plot.x + model.dividerIndex * groupWidth;
  const labelX = plot.x + plot.width + CHART_LABEL_GUTTER_GAP;
  const labelDrafts: LabelDraft[] = [];
  if (useGutter) {
    for (const entry of endTexts) {
      const points =
        entry.kind === "overall"
          ? overallPoints
          : categoryLines.find((line) => line.code === entry.code)?.points ??
            [];
      const point = points.find((candidate) => candidate.index === entry.index);
      if (point === undefined) continue;
      labelDrafts.push({ ...entry, pointX: point.x, pointY: point.y });
    }
  }
  const labelled = new Set(
    labelDrafts.map((draft) => `${draft.code ?? "overall"}:${draft.index}`)
  );
  const clampedDrafts: ClampedLabelDraft[] = [];
  const pushClamped = (
    key: string,
    code: string | null,
    point: ReportChartMarginPoint
  ) => {
    if (point.clamped === null) return;
    if (labelled.has(`${code ?? "overall"}:${point.index}`)) return;
    clampedDrafts.push({
      key,
      kind: code === null ? "overall" : "category",
      code,
      index: point.index,
      text: formatMarginPct(point.value),
      pointX: point.x,
      pointY: point.y,
      direction: point.clamped,
    });
  };
  for (const point of overallPoints) pushClamped("overall", null, point);
  for (const line of categoryLines) {
    for (const point of line.points) pushClamped(line.code, line.code, point);
  }
  const labels = layoutGutterLabels(labelDrafts, marginPlot, labelX);
  const clampedLabels = layoutClampedLabels(
    clampedDrafts,
    marginPlot,
    dividerX ?? plot.x + plot.width
  );

  // A4: the projected base is connected to the last actual period. Day view
  // anchors on the last elapsed day; Year view anchors on the current month's
  // actual plus its projected remainder, which is where its stacked bar ends.
  // Every point sits at its group centre and the line runs through each
  // projected bucket's base amount, starting at the next bucket.
  const projectionPoints: Array<{ index: number; x: number; y: number }> = [];
  if (model.actualCount > 0) {
    const anchorIndex = model.actualCount - 1;
    const anchorBucket = model.buckets[anchorIndex];
    const anchorValue =
      anchorBucket.remainder !== null
        ? anchorBucket.amountMinor + anchorBucket.remainder.base
        : anchorBucket.amountMinor;
    projectionPoints.push({
      index: anchorIndex,
      x: centers[anchorIndex],
      y: scaleY(model.moneyScale, anchorValue, plot.y, plot.height),
    });
  }
  for (let offset = 0; offset < model.projectedCount; offset += 1) {
    const index = model.actualCount + offset;
    const bucket = model.buckets[index];
    const baseValue =
      bucket.projectedDetail !== null
        ? bucket.projectedDetail.amountBaseMinor
        : bucket.amountMinor;
    projectionPoints.push({
      index,
      x: centers[index],
      y: scaleY(model.moneyScale, baseValue, plot.y, plot.height),
    });
  }
  const projectionPath =
    projectionPoints.length >= 2 ? linePath(projectionPoints) : null;

  return {
    width: chartWidth,
    height: CHART_HEIGHT,
    plot,
    marginPlot,
    groupWidth,
    barWidth,
    barGap,
    zeroY,
    centers,
    moneyTicks,
    percentTicks,
    xLabels,
    dividerX,
    projectedRegion:
      dividerX === null
        ? null
        : { x: dividerX, width: plot.x + plot.width - dividerX },
    bandWhiskers,
    remainderWhisker,
    columns,
    marginPath: overallPaths.path,
    marginDashedPath: overallPaths.dashedPath,
    marginPoints: overallPoints,
    categoryLines,
    labels,
    clampedLabels,
    projectionPoints,
    projectionPath,
  };
}
