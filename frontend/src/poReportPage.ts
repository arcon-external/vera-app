import type { PurchaseOrderReportData, PurchaseOrderReportQuery } from "./poReport";

export type ReportPreset =
  | "this-year"
  | "last-year"
  | "last-12-months"
  | "last-5-years"
  | "custom";

export type ReportBucket = "day" | "year" | "quarter" | "month";

export type ReportPeriodMode = "month" | "year";

export interface ReportFilterState {
  preset: ReportPreset;
  period: ReportPeriodMode | null;
  from: string;
  to: string;
  bucket: ReportBucket;
  category: string;
  currency: string;
}

export interface ReportOption<T extends string = string> {
  value: T;
  label: string;
}

export interface ReportKpiLayout {
  viewport: number;
  columns: number;
  valueFontPx: number;
}

export const REPORT_KPI_LAYOUT: readonly ReportKpiLayout[] = [
  { viewport: 360, columns: 1, valueFontPx: 19 },
  { viewport: 390, columns: 1, valueFontPx: 19 },
  { viewport: 640, columns: 2, valueFontPx: 17 },
  { viewport: 1024, columns: 3, valueFontPx: 17 },
  { viewport: 1280, columns: 5, valueFontPx: 14 },
];

export const REPORT_KPI_GRID_CLASS =
  "grid grid-cols-1 gap-0 divide-y divide-rule sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-3 xl:grid-cols-5 xl:divide-x";
export const REPORT_KPI_CELL_CLASS = "px-0 py-2 sm:px-3";
export const REPORT_KPI_VALUE_CLASS =
  "tnum mt-1 whitespace-nowrap text-title font-semibold sm:text-[17px] xl:text-[14px]";

export function reportKpiCellWidth(viewport: number, columns: number): number {
  const pagePadding = viewport >= 1024 ? 32 : 20;
  const cardPadding = 20;
  const cellPadding = viewport >= 640 ? 12 : 0;
  return (
    (viewport - pagePadding * 2 - cardPadding * 2) / columns -
    cellPadding * 2
  );
}

export const REPORT_PRESET_OPTIONS: readonly ReportOption<ReportPreset>[] = [
  { value: "this-year", label: "This year" },
  { value: "last-year", label: "Last year" },
  { value: "last-12-months", label: "Last 12 months" },
  { value: "last-5-years", label: "Last 5 years" },
  { value: "custom", label: "Custom" },
];

export const REPORT_BUCKET_OPTIONS: readonly ReportOption<ReportBucket>[] = [
  { value: "year", label: "Year" },
  { value: "quarter", label: "Quarter" },
  { value: "month", label: "Month" },
  { value: "day", label: "Day" },
];

export const REPORT_MAX_DAY_PERIODS = 31;

export const REPORT_CATEGORY_OPTIONS: readonly ReportOption[] = [
  { value: "all", label: "All categories" },
  { value: "FM", label: "Facility Management" },
  { value: "FAB", label: "Fabrication" },
  { value: "SUPPLY_GEN", label: "Goods Supply & General" },
  { value: "OTHERS", label: "Others" },
];

export const REPORT_CATEGORY_UNASSIGNED = "UNASSIGNED";

const REPORT_CATEGORY_CODES = new Set([
  "all",
  "FM",
  "FAB",
  "SUPPLY_GEN",
  "OTHERS",
  REPORT_CATEGORY_UNASSIGNED,
]);

const REPORT_BUCKET_CODES = new Set(["day", "year", "quarter", "month"]);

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

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseIsoDate(value: string): Date | null {
  const match = DATE_PATTERN.exec(value.trim());
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

function isoDate(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDaysIso(value: string, days: number): string {
  const date = parseIsoDate(value);
  if (date === null) return value;
  date.setUTCDate(date.getUTCDate() + days);
  return isoDate(date);
}

export function reportPresetRange(
  preset: ReportPreset,
  today: string
): { from: string; to: string } {
  const date = parseIsoDate(today);
  if (date === null) return { from: today, to: today };
  const year = date.getUTCFullYear();
  switch (preset) {
    case "last-year":
      return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
    case "last-12-months": {
      const start = new Date(Date.UTC(year, date.getUTCMonth() - 11, 1));
      return { from: isoDate(start), to: today };
    }
    case "last-5-years":
      return { from: `${year - 4}-01-01`, to: today };
    case "this-year":
      return { from: `${year}-01-01`, to: today };
    default:
      return { from: today, to: today };
  }
}

export function reportPeriodRange(
  period: ReportPeriodMode,
  today: string
): { from: string; to: string } {
  const date = parseIsoDate(today);
  if (date === null) {
    return { from: today, to: today };
  }
  const year = date.getUTCFullYear();
  if (period === "year") {
    return { from: `${year}-01-01`, to: `${year}-12-31` };
  }
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const next = new Date(Date.UTC(year, date.getUTCMonth() + 1, 1));
  return {
    from: `${year}-${month}-01`,
    to: addDaysIso(isoDate(next), -1),
  };
}

export function reportPeriodBucket(period: ReportPeriodMode): ReportBucket {
  return period === "month" ? "day" : "month";
}

export function reportDaySpan(from: string, to: string): number | null {
  const start = parseIsoDate(from);
  const end = parseIsoDate(to);
  if (start === null || end === null || start > end) return null;
  if (
    start.getUTCFullYear() !== end.getUTCFullYear() ||
    start.getUTCMonth() !== end.getUTCMonth()
  ) {
    return null;
  }
  return Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
}

export function initialReportFilters(
  today: string,
  currency: string
): ReportFilterState {
  return {
    preset: "custom",
    period: "year",
    ...reportPeriodRange("year", today),
    bucket: "month",
    category: "all",
    currency: currency.trim().toUpperCase(),
  };
}

export function reportFilterValidation(filters: ReportFilterState): string {
  if (parseIsoDate(filters.from) === null) {
    return "Choose a valid start date.";
  }
  if (parseIsoDate(filters.to) === null) {
    return "Choose a valid end date.";
  }
  if (filters.from > filters.to) {
    return "The start date must be on or before the end date.";
  }
  if (!REPORT_BUCKET_CODES.has(filters.bucket)) {
    return "Choose a valid bucket.";
  }
  if (filters.bucket === "day") {
    const span = reportDaySpan(filters.from, filters.to);
    if (span === null) {
      return "A day report must stay within one calendar month.";
    }
    if (span > REPORT_MAX_DAY_PERIODS) {
      return `A day report can cover at most ${REPORT_MAX_DAY_PERIODS} days.`;
    }
  }
  if (!REPORT_CATEGORY_CODES.has(filters.category)) {
    return "Choose a valid category.";
  }
  if (filters.currency.trim() === "") {
    return "Choose a currency.";
  }
  return "";
}

export function toReportQuery(filters: ReportFilterState): PurchaseOrderReportQuery {
  return {
    from: filters.from,
    to: addDaysIso(filters.to, 1),
    bucket: filters.bucket,
    category: filters.category === "" ? "all" : filters.category,
    currency: filters.currency.trim().toUpperCase(),
  };
}

export function reportFilterKey(query: PurchaseOrderReportQuery): string {
  return [
    query.from,
    query.to,
    query.bucket,
    query.category === "" ? "all" : query.category,
    query.currency.trim().toUpperCase(),
  ].join("|");
}

export function reportCategoryLabel(value: string): string {
  if (value === REPORT_CATEGORY_UNASSIGNED) return "Unassigned";
  return (
    REPORT_CATEGORY_OPTIONS.find((option) => option.value === value)?.label ??
    value
  );
}

export function reportMarginScopeLabel(category: string): string {
  if (category === "" || category === "all") {
    return "Overall PO margin % (per period)";
  }
  return `PO margin % — ${reportCategoryLabel(category)}`;
}

export function categoryFilterOptions(
  hasUnassigned: boolean,
  selected: string
): ReportOption[] {
  const options = [...REPORT_CATEGORY_OPTIONS];
  if (hasUnassigned || selected === REPORT_CATEGORY_UNASSIGNED) {
    options.push({ value: REPORT_CATEGORY_UNASSIGNED, label: "Unassigned" });
  }
  return options;
}

export function reportCurrencyOptions(
  available: readonly string[],
  selected: string
): string[] {
  const options = [...new Set(available.map((code) => code.trim().toUpperCase()))]
    .filter((code) => code !== "");
  const current = selected.trim().toUpperCase();
  if (current !== "" && !options.includes(current)) {
    options.unshift(current);
  }
  return options;
}

export function formatReportDate(value: string): string {
  const date = parseIsoDate(value);
  if (date === null) return value;
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function reportRangeLabel(query: PurchaseOrderReportQuery): string {
  return `${formatReportDate(query.from)} – ${formatReportDate(
    addDaysIso(query.to, -1)
  )}`;
}

export function reportFilterRangeLabel(filters: ReportFilterState): string {
  return `${formatReportDate(filters.from)} – ${formatReportDate(filters.to)}`;
}

export function displayedReportPeriod(
  report: PurchaseOrderReportData,
  filters: ReportFilterState,
  stale: boolean
): ReportPeriodMode | null {
  if (!stale) return filters.period;
  if (report.currentProjection.mode === "day") return "month";
  if (report.currentProjection.mode === "month") return "year";
  return null;
}

export function reportPeriodLabel(periodStart: string, bucket: string): string {
  const date = parseIsoDate(periodStart);
  if (date === null) return periodStart;
  if (bucket === "year") return String(date.getUTCFullYear());
  if (bucket === "quarter") {
    return `Q${Math.floor(date.getUTCMonth() / 3) + 1} ${date.getUTCFullYear()}`;
  }
  if (bucket === "day") {
    return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
  }
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function formatReportCount(value: number): string {
  if (!Number.isFinite(value)) return "-";
  const magnitude = Math.abs(Math.trunc(value));
  const digits = String(magnitude).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return value < 0 ? `-${digits}` : digits;
}

export function formatReportBps(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  const negative = value < 0;
  const magnitude = Math.abs(Math.trunc(value));
  const whole = Math.trunc(magnitude / 100);
  const fraction = String(magnitude % 100).padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${fraction}%`;
}

export function projectionReasonLabel(reason: string | undefined): string {
  switch (reason) {
    case "not_current_period":
      return "This range is not the current month or year, so no current-period projection is shown.";
    case "no_data":
      return "No purchase orders in the current period to forecast from.";
    case "insufficient_days":
      return "Not enough elapsed days and purchase orders in the current month to forecast from.";
    case "insufficient_months":
      return "Not enough complete months in trailing history to forecast from.";
    case "no_data_in_range":
      return "No purchase orders in this range to forecast from.";
    case "insufficient_history":
      return "Not enough complete-month history to forecast from.";
    case "incomplete_cost_basis":
      return "Some historical lines have no resolved cost, so margin cannot be projected.";
    case "value_out_of_range":
      return "The historical figures are outside the exact range.";
    case "invalid_query":
      return "The filter was not valid for a projection.";
    default:
      return reason === undefined || reason === ""
        ? "Not enough history to forecast from."
        : `Projection unavailable (${reason}).`;
  }
}

export function projectionSourceLabel(source: string): string {
  switch (source) {
    case "elapsed_days":
      return "elapsed days of the current month";
    case "trailing_complete_months":
      return "trailing complete months";
    case "same_calendar_month":
      return "same calendar month";
    case "trailing_three_complete_months":
      return "trailing 3 complete months";
    case "trailing_twelve_complete_months":
      return "trailing 12 complete months";
    default:
      return source;
  }
}

export function reportMatchesFilter(
  report: PurchaseOrderReportData,
  query: PurchaseOrderReportQuery
): boolean {
  return reportFilterKey(report.filter) === reportFilterKey(query);
}
