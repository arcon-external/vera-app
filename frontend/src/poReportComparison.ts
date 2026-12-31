import type {
  PurchaseOrderReportCategory,
  PurchaseOrderReportCurrentProjectionRemainder,
  PurchaseOrderReportData,
  PurchaseOrderReportMetrics,
  PurchaseOrderReportQuery,
} from "./poReport";
import { reportFilterKey, reportRangeLabel } from "./poReportPage";

export type MonthSourceStatus = "loading" | "error" | "ready";
export type MonthSourceLabel = "Performance snapshot" | "Monthly snapshot" | "";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;

function parseMonth(month: string): { year: number; monthIndex: number } | null {
  const match = MONTH_PATTERN.exec(month);
  if (match === null) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  if (year < 1 || monthIndex < 0 || monthIndex > 11) return null;
  return { year, monthIndex };
}

function isoDate(year: number, monthIndex: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(monthIndex + 1).padStart(
    2,
    "0"
  )}-${String(day).padStart(2, "0")}`;
}

export function monthKeyFromDate(asOf: string): string {
  const trimmed = asOf.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed.slice(0, 7);
  return "";
}

export function monthLabel(month: string): string {
  const parsed = parseMonth(month);
  if (parsed === null) return month;
  return `${MONTH_NAMES[parsed.monthIndex]} ${parsed.year}`;
}

export function monthStart(month: string): string {
  const parsed = parseMonth(month);
  if (parsed === null) return "";
  return isoDate(parsed.year, parsed.monthIndex, 1);
}

export function nextMonthStart(month: string): string {
  const parsed = parseMonth(month);
  if (parsed === null) return "";
  const year = parsed.monthIndex === 11 ? parsed.year + 1 : parsed.year;
  const monthIndex = (parsed.monthIndex + 1) % 12;
  return isoDate(year, monthIndex, 1);
}

export function shiftMonth(month: string, delta: number): string {
  const parsed = parseMonth(month);
  if (parsed === null) return month;
  const absolute = parsed.year * 12 + parsed.monthIndex + delta;
  const year = Math.floor(absolute / 12);
  const monthIndex = ((absolute % 12) + 12) % 12;
  return `${String(year).padStart(4, "0")}-${String(monthIndex + 1).padStart(
    2,
    "0"
  )}`;
}

export const MAX_COMPARISON_MONTHS = 120;
export const MAX_COMPARISON_MONTH_SPAN = 120;

export type ReportComparisonLayout = "aggregate" | "individual";
export type ReportMonthLayout = ReportComparisonLayout;

export function canonicalMonths(months: readonly string[]): string[] {
  return Array.from(new Set(months.filter((month) => parseMonth(month) !== null))).sort(
    (left, right) => (left < right ? -1 : left > right ? 1 : 0)
  );
}

export function monthYear(month: string): string {
  const parsed = parseMonth(month);
  return parsed === null ? "" : String(parsed.year).padStart(4, "0");
}

export function allMonthsOfYear(year: string | number): string[] {
  const text = String(year).trim();
  if (!/^\d{4}$/.test(text) || Number(text) < 1) return [];
  return Array.from({ length: 12 }, (_, index) =>
    `${text}-${String(index + 1).padStart(2, "0")}`
  );
}

export function allYearForMonths(months: readonly string[]): string | null {
  const canonical = canonicalMonths(months);
  if (canonical.length !== 12) return null;
  const year = canonical[0].slice(0, 4);
  return canonical.every(
    (month, index) => month === `${year}-${String(index + 1).padStart(2, "0")}`
  )
    ? year
    : null;
}

export function monthSpanCount(months: readonly string[]): number {
  const canonical = canonicalMonths(months);
  if (canonical.length === 0) return 0;
  const first = parseMonth(canonical[0]);
  const last = parseMonth(canonical[canonical.length - 1]);
  if (first === null || last === null) return 0;
  return last.year * 12 + last.monthIndex - (first.year * 12 + first.monthIndex) + 1;
}

export function selectionLimitViolation(months: readonly string[]): string {
  if (months.length > MAX_COMPARISON_MONTHS) {
    return `A comparison can include at most ${MAX_COMPARISON_MONTHS} months. Deselect a month before adding another.`;
  }
  if (monthSpanCount(months) > MAX_COMPARISON_MONTH_SPAN) {
    return `A comparison can span at most ${MAX_COMPARISON_MONTH_SPAN} months. Deselect a month before adding another.`;
  }
  return "";
}

export interface MonthSelectionChange {
  months: string[];
  rejected: boolean;
  message: string;
}

export function toggleMonthInSelection(
  months: readonly string[],
  month: string
): MonthSelectionChange {
  if (parseMonth(month) === null) {
    return {
      months: [...months],
      rejected: true,
      message: `"${month}" is not a canonical YYYY-MM month.`,
    };
  }
  if (allYearForMonths(months) !== null) {
    return { months: [month], rejected: false, message: "" };
  }
  if (months.includes(month)) {
    return {
      months: canonicalMonths(months.filter((current) => current !== month)),
      rejected: false,
      message: "",
    };
  }
  const candidate = canonicalMonths([...months, month]);
  const violation = selectionLimitViolation(candidate);
  if (violation !== "") {
    return { months: [...months], rejected: true, message: violation };
  }
  return { months: candidate, rejected: false, message: "" };
}

export function allYearSelection(year: string | number): MonthSelectionChange {
  const months = allMonthsOfYear(year);
  if (months.length === 0) {
    return {
      months: [],
      rejected: true,
      message: `"${String(year)}" is not a calendar year.`,
    };
  }
  return { months, rejected: false, message: "" };
}

export function monthSelectionSummary(months: readonly string[]): string {
  const canonical = canonicalMonths(months);
  if (canonical.length === 0) return "No months selected";
  const allYear = allYearForMonths(canonical);
  if (allYear !== null) return `12 months · ${allYear}`;
  if (canonical.length === 1) return monthLabel(canonical[0]);
  const years = canonical.map(monthYear).filter((year) => year !== "");
  const first = years[0];
  const last = years[years.length - 1];
  const yearLabel = first === last ? first : `${first}–${last}`;
  return `${canonical.length} months · ${yearLabel}`;
}

export function initialPickerYear(
  months: readonly string[],
  activeMonth: string | null,
  serverYear: string
): string {
  const activeYear = monthYear(activeMonth ?? "");
  if (activeYear !== "") return activeYear;
  const canonical = canonicalMonths(months);
  const selectedYear = monthYear(canonical[canonical.length - 1] ?? "");
  if (selectedYear !== "") return selectedYear;
  return /^\d{4}$/.test(serverYear) ? serverYear : "";
}

export function nextActiveMonth(
  months: readonly string[],
  activeMonth: string | null,
  delta: number
): string | null {
  if (months.length === 0) return null;
  const current = months.indexOf(activeMonth ?? months[0]);
  const nextIndex = Math.min(
    months.length - 1,
    Math.max(0, (current < 0 ? 0 : current) + delta)
  );
  return months[nextIndex];
}

function normalizedCategory(category: string): string {
  return category.trim() === "" ? "all" : category.trim();
}

export function annualMonthQuery(
  year: number,
  category: string,
  currency: string
): PurchaseOrderReportQuery {
  return {
    from: `${String(year).padStart(4, "0")}-01-01`,
    to: `${String(year + 1).padStart(4, "0")}-01-01`,
    bucket: "month",
    category: normalizedCategory(category),
    currency: currency.trim().toUpperCase(),
  };
}

export function annualSourceKey(
  query: PurchaseOrderReportQuery,
  asOf: string
): string {
  return reportSourceKey(query, asOf);
}

export function annualSourceCoversMonth(
  source: PurchaseOrderReportData,
  month: string
): boolean {
  const year = month.slice(0, 4);
  return (
    source.filter.bucket === "month" &&
    source.filter.from === `${year}-01-01` &&
    source.filter.to === `${Number(year) + 1}-01-01`
  );
}

export function overviewIsAnnualForMonth(
  overview: PurchaseOrderReportData,
  month: string
): boolean {
  return annualSourceCoversMonth(overview, month);
}

export function overviewCanSupplyCurrentMonth(
  overview: PurchaseOrderReportData,
  month: string
): boolean {
  return (
    month === monthKeyFromDate(overview.asOf) &&
    overview.filter.bucket === "day" &&
    overview.filter.from === monthStart(month) &&
    overview.filter.to === nextMonthStart(month) &&
    overview.monthSummary !== undefined &&
    overview.monthSummary.month === month
  );
}

export interface AnnualMonthSourceRequest {
  year: number;
  query: PurchaseOrderReportQuery;
  key: string;
}

export function annualMonthRequest(
  month: string,
  category: string,
  currency: string,
  asOf: string
): AnnualMonthSourceRequest | null {
  const parsed = parseMonth(month);
  if (parsed === null) return null;
  const query = annualMonthQuery(parsed.year, category, currency);
  return { year: parsed.year, query, key: annualSourceKey(query, asOf) };
}

export interface MonthSourceResolution {
  status: MonthSourceStatus;
  source: PurchaseOrderReportData | null;
  error: string;
  sourceLabel: MonthSourceLabel;
  usesOverviewMonthSummary: boolean;
}

export function resolveMonthSource(input: {
  overview: PurchaseOrderReportData;
  month: string;
  annualSource: PurchaseOrderReportData | null;
  annualStatus: MonthSourceStatus;
  annualError: string;
}): MonthSourceResolution {
  const { overview, month, annualSource, annualStatus, annualError } = input;
  if (parseMonth(month) === null) {
    return {
      status: "error",
      source: null,
      error: `"${month}" is not a canonical YYYY-MM month.`,
      sourceLabel: "",
      usesOverviewMonthSummary: false,
    };
  }
  if (overviewCanSupplyCurrentMonth(overview, month)) {
    return {
      status: "ready",
      source: overview,
      error: "",
      sourceLabel: "Performance snapshot",
      usesOverviewMonthSummary: true,
    };
  }
  if (overviewIsAnnualForMonth(overview, month)) {
    return {
      status: "ready",
      source: overview,
      error: "",
      sourceLabel: "Performance snapshot",
      usesOverviewMonthSummary: false,
    };
  }
  if (annualStatus === "error") {
    return {
      status: "error",
      source: null,
      error:
        annualError === ""
          ? "The monthly snapshot could not be loaded."
          : annualError,
      sourceLabel: "Monthly snapshot",
      usesOverviewMonthSummary: false,
    };
  }
  if (annualStatus !== "ready" || annualSource === null) {
    return {
      status: "loading",
      source: null,
      error: "",
      sourceLabel: "Monthly snapshot",
      usesOverviewMonthSummary: false,
    };
  }
  if (!annualSourceCoversMonth(annualSource, month)) {
    return {
      status: "error",
      source: null,
      error: `The loaded monthly snapshot does not cover ${monthLabel(month)}.`,
      sourceLabel: "Monthly snapshot",
      usesOverviewMonthSummary: false,
    };
  }
  return {
    status: "ready",
    source: annualSource,
    error: "",
    sourceLabel: "Monthly snapshot",
    usesOverviewMonthSummary: false,
  };
}

export interface PurchaseOrderMonthEstimate {
  kind: "remainder" | "forecast";
  low: number;
  base: number;
  high: number;
  capital: number;
  margin: number;
  marginBps: number | null;
  sampleSize: number;
  source: string;
  method: string;
}

export type MonthPrimaryLabel = "Actual to date" | "Recorded" | "";

export interface PurchaseOrderMonthReadout {
  month: string;
  status: MonthSourceStatus;
  error: string;
  stale?: boolean;
  refreshing?: boolean;
  asOf: string;
  generatedAt: string;
  category: string;
  currency: string;
  sourceLabel: MonthSourceLabel;
  usesOverviewMonthSummary: boolean;
  hasMonthSummary: boolean;
  primary: PurchaseOrderReportMetrics | null;
  primaryLabel: MonthPrimaryLabel;
  recordedFuture: PurchaseOrderReportMetrics | null;
  estimate: PurchaseOrderMonthEstimate | null;
  unavailableReason: string;
  message: string;
  scopeMatchesOverview: boolean;
}

function estimateFromRemainder(
  kind: "remainder" | "forecast",
  remainder: PurchaseOrderReportCurrentProjectionRemainder,
  method: string
): PurchaseOrderMonthEstimate {
  return {
    kind,
    low: remainder.low,
    base: remainder.base,
    high: remainder.high,
    capital: remainder.capital,
    margin: remainder.margin,
    marginBps: remainder.marginBps,
    sampleSize: remainder.sampleSize,
    source: remainder.source,
    method,
  };
}

function estimateFromBucket(
  bucket: {
    amountLowMinor: number;
    amountBaseMinor: number;
    amountHighMinor: number;
    capitalMinor: number;
    marginMinor: number;
    marginBps: number | null;
    sampleSize: number;
    source: string;
  },
  method: string
): PurchaseOrderMonthEstimate {
  return {
    kind: "forecast",
    low: bucket.amountLowMinor,
    base: bucket.amountBaseMinor,
    high: bucket.amountHighMinor,
    capital: bucket.capitalMinor,
    margin: bucket.marginMinor,
    marginBps: bucket.marginBps,
    sampleSize: bucket.sampleSize,
    source: bucket.source,
    method,
  };
}

export function sourceScopeMatches(
  overview: PurchaseOrderReportData,
  source: PurchaseOrderReportData
): boolean {
  return (
    source.asOf === overview.asOf &&
    normalizedCategory(source.filter.category) ===
      normalizedCategory(overview.filter.category) &&
    source.filter.currency.trim().toUpperCase() ===
      overview.filter.currency.trim().toUpperCase()
  );
}

function periodForMonth(
  source: PurchaseOrderReportData,
  month: string
): PurchaseOrderReportData["periods"][number] | null {
  const start = monthStart(month);
  return source.periods.find((period) => period.periodStart === start) ?? null;
}

export function resolveMonthReadout(input: {
  overview: PurchaseOrderReportData;
  month: string;
  annualSource: PurchaseOrderReportData | null;
  annualStatus: MonthSourceStatus;
  annualError: string;
  stale?: boolean;
  refreshing?: boolean;
}): PurchaseOrderMonthReadout {
  const resolution = resolveMonthSource(input);
  const { overview, month } = input;
  const readout: PurchaseOrderMonthReadout = {
    month,
    status: resolution.status,
    error: resolution.error,
    stale: input.stale ?? false,
    refreshing: input.refreshing ?? false,
    asOf: "",
    generatedAt: "",
    category: overview.filter.category,
    currency: overview.filter.currency,
    sourceLabel: resolution.sourceLabel,
    usesOverviewMonthSummary: resolution.usesOverviewMonthSummary,
    hasMonthSummary: false,
    primary: null,
    primaryLabel: "",
    recordedFuture: null,
    estimate: null,
    unavailableReason: "",
    message: "",
    scopeMatchesOverview: false,
  };
  if (resolution.status !== "ready" || resolution.source === null) {
    return readout;
  }

  const source = resolution.source;
  const currentMonth = monthKeyFromDate(overview.asOf);
  const isCurrent = month === currentMonth;
  const isFuture = month > currentMonth;
  readout.asOf = source.asOf;
  readout.generatedAt = source.generatedAt;
  readout.category = source.filter.category;
  readout.currency = source.filter.currency;
  readout.scopeMatchesOverview = sourceScopeMatches(overview, source);

  if (isCurrent) {
    const summary =
      source.monthSummary !== undefined && source.monthSummary.month === month
        ? source.monthSummary
        : undefined;
    const legacyMonth = source.currentProjection.currentMonth;
    if (summary !== undefined) {
      readout.hasMonthSummary = true;
      readout.primary = summary.actual;
      readout.primaryLabel = "Actual to date";
      readout.recordedFuture = summary.recordedFuture ?? null;
      if (
        summary.projection.status === "available" &&
        summary.projection.remainder !== undefined
      ) {
        readout.estimate = estimateFromRemainder(
          "remainder",
          summary.projection.remainder,
          summary.projection.method
        );
      } else {
        readout.unavailableReason =
          summary.projection.reason ?? "not_current_period";
      }
    } else if (legacyMonth !== null && legacyMonth !== undefined) {
      readout.primary = legacyMonth.actual;
      readout.primaryLabel = "Actual to date";
      if (
        source.currentProjection.status === "available" &&
        legacyMonth.remainder !== undefined
      ) {
        readout.estimate = estimateFromRemainder(
          "remainder",
          legacyMonth.remainder,
          source.currentProjection.method
        );
      } else {
        readout.unavailableReason =
          source.currentProjection.reason ?? "not_current_period";
      }
    } else {
      readout.message =
        "This snapshot does not carry a month-to-date readout for the current month.";
      if (source.currentProjection.status !== "available") {
        readout.unavailableReason =
          source.currentProjection.reason ?? "not_current_period";
      }
    }
    return readout;
  }

  const period = periodForMonth(source, month);
  if (!isFuture) {
    if (period === null) {
      readout.message = "No monthly row is available for the selected month.";
      return readout;
    }
    readout.primary = period;
    readout.primaryLabel = "Recorded";
    return readout;
  }

  if (period !== null && period.poCount > 0) {
    readout.primary = period;
    readout.primaryLabel = "Recorded";
  }
  if (month.slice(0, 4) !== currentMonth.slice(0, 4)) {
    readout.unavailableReason = "outside_current_year";
    return readout;
  }
  const projection = source.currentProjection;
  if (projection.mode !== "month" || projection.status !== "available") {
    readout.unavailableReason =
      projection.mode !== "month"
        ? "not_current_period"
        : projection.reason ?? "not_current_period";
    return readout;
  }
  const bucket = projection.buckets.find(
    (entry) => entry.periodStart === monthStart(month)
  );
  if (bucket === undefined) {
    readout.unavailableReason = "no_bucket";
    return readout;
  }
  readout.estimate = estimateFromBucket(bucket, projection.method);
  return readout;
}

export function monthReadoutExportable(
  readout: PurchaseOrderMonthReadout,
  overview: PurchaseOrderReportData
): boolean {
  if (
    readout.status !== "ready" ||
    readout.stale === true ||
    readout.refreshing === true ||
    !readout.scopeMatchesOverview ||
    readout.month === ""
  ) {
    return false;
  }
  if (readout.month === monthKeyFromDate(overview.asOf)) {
    return readout.hasMonthSummary && readout.primary !== null;
  }
  if (readout.month < monthKeyFromDate(overview.asOf)) {
    return readout.primary !== null;
  }
  return (
    readout.primary !== null ||
    readout.estimate !== null ||
    readout.unavailableReason !== ""
  );
}

export function monthUnavailableLabel(reason: string): string {
  switch (reason) {
    case "outside_current_year":
      return "Future months beyond the current year have no current-year forecast.";
    case "no_bucket":
      return "No current-year forecast bucket is available for this month.";
    case "":
      return "No forecast is available for this month.";
    default:
      return projectionReasonLabelOrFallback(reason);
  }
}

function projectionReasonLabelOrFallback(reason: string): string {
  switch (reason) {
    case "not_current_period":
      return "This month is outside the current-year forecast. No retired projection is used as a fallback.";
    case "no_data":
      return "No purchase orders in the current period to forecast from.";
    case "insufficient_days":
      return "Not enough elapsed days and purchase orders in the current month to forecast from.";
    case "insufficient_months":
      return "Not enough complete months in trailing history to forecast from.";
    case "incomplete_cost_basis":
      return "Some historical lines have no resolved cost, so margin cannot be projected.";
    case "value_out_of_range":
      return "The forecast figures are outside the exact range.";
    case "invalid_query":
      return "The filter was not valid for a projection.";
    default:
      return `Forecast unavailable (${reason}).`;
  }
}

export interface PurchaseOrderMonthAggregateRow {
  month: string;
  metrics: PurchaseOrderReportMetrics | null;
  recorded: boolean;
  current: boolean;
  future: boolean;
  futureDated: boolean;
}

export interface PurchaseOrderMonthAggregateForecast {
  month: string;
  estimate: PurchaseOrderMonthEstimate;
}

export interface PurchaseOrderMonthAggregate {
  year: string;
  status: MonthSourceStatus;
  error: string;
  stale?: boolean;
  refreshing?: boolean;
  asOf: string;
  generatedAt: string;
  category: string;
  currency: string;
  sourceLabel: MonthSourceLabel;
  rows: PurchaseOrderMonthAggregateRow[];
  total: PurchaseOrderReportMetrics | null;
  forecasts: PurchaseOrderMonthAggregateForecast[];
  unavailableReason: string;
  includesFutureDated: boolean;
  scopeMatchesOverview: boolean;
  complete: boolean;
}

function sameMetrics(
  left: PurchaseOrderReportMetrics,
  right: PurchaseOrderReportMetrics
): boolean {
  return (
    left.poCount === right.poCount &&
    left.amountMinor === right.amountMinor &&
    left.costedMinor === right.costedMinor &&
    left.uncostedMinor === right.uncostedMinor &&
    left.capitalMinor === right.capitalMinor &&
    left.marginMinor === right.marginMinor
  );
}

function aggregateRowCarriesFutureDated(
  source: PurchaseOrderReportData,
  row: PurchaseOrderReportMetrics
): boolean {
  let actual: PurchaseOrderReportMetrics | null = null;
  if (
    source.monthSummary !== undefined &&
    source.monthSummary.month === source.asOf.slice(0, 7)
  ) {
    actual = source.monthSummary.actual;
  } else if (
    source.currentProjection.mode === "month" &&
    source.currentProjection.currentMonth !== undefined
  ) {
    actual = source.currentProjection.currentMonth.actual;
  }
  return actual !== null && !sameMetrics(actual, row);
}

export function resolveMonthAggregate(input: {
  overview: PurchaseOrderReportData;
  year: string;
  annualSource: PurchaseOrderReportData | null;
  annualStatus: MonthSourceStatus;
  annualError: string;
  stale?: boolean;
  refreshing?: boolean;
}): PurchaseOrderMonthAggregate {
  const { overview, year, annualSource, annualStatus, annualError } = input;
  const aggregate: PurchaseOrderMonthAggregate = {
    year,
    status: "loading",
    error: "",
    stale: input.stale ?? false,
    refreshing: input.refreshing ?? false,
    asOf: "",
    generatedAt: "",
    category: overview.filter.category,
    currency: overview.filter.currency,
    sourceLabel: "Monthly snapshot",
    rows: [],
    total: null,
    forecasts: [],
    unavailableReason: "",
    includesFutureDated: false,
    scopeMatchesOverview: false,
    complete: false,
  };
  const january = `${year}-01`;
  if (parseMonth(`${year}-01`) === null || monthStart(january) === "") {
    return {
      ...aggregate,
      status: "error",
      error: `"${year}" is not a calendar year.`,
    };
  }

  let source: PurchaseOrderReportData | null = null;
  if (annualSourceCoversMonth(overview, january)) {
    source = overview;
    aggregate.sourceLabel = "Performance snapshot";
  } else if (annualStatus === "error") {
    return {
      ...aggregate,
      status: "error",
      error:
        annualError === ""
          ? "The annual snapshot could not be loaded."
          : annualError,
    };
  } else if (annualStatus !== "ready" || annualSource === null) {
    return aggregate;
  } else if (!annualSourceCoversMonth(annualSource, january)) {
    return {
      ...aggregate,
      status: "error",
      error: `The loaded snapshot does not cover ${year}.`,
    };
  } else {
    source = annualSource;
  }

  const currentKey = monthKeyFromDate(overview.asOf);
  const currentYear = currentKey.slice(0, 4);
  aggregate.status = "ready";
  aggregate.asOf = source.asOf;
  aggregate.generatedAt = source.generatedAt;
  aggregate.category = source.filter.category;
  aggregate.currency = source.filter.currency;
  aggregate.scopeMatchesOverview = sourceScopeMatches(overview, source);
  aggregate.total = source.totals;
  aggregate.complete = true;

  for (let index = 0; index < 12; index += 1) {
    const month = `${year}-${String(index + 1).padStart(2, "0")}`;
    const row =
      source.periods.find(
        (period) => period.periodStart === `${month}-01`
      ) ?? null;
    const isCurrent = month === currentKey;
    const isFuture = month > currentKey;
    const recorded =
      row !== null && (!isFuture || row.poCount > 0);
    const futureDated =
      isCurrent && row !== null && aggregateRowCarriesFutureDated(source, row);
    if (futureDated || (isFuture && row !== null && row.poCount > 0)) {
      aggregate.includesFutureDated = true;
    }
    if (row === null) aggregate.complete = false;
    aggregate.rows.push({
      month,
      metrics: recorded ? row : null,
      recorded,
      current: isCurrent,
      future: isFuture,
      futureDated,
    });
  }

  const futureRows = aggregate.rows.filter((row) => row.future);
  if (futureRows.length > 0) {
    if (year > currentYear) {
      aggregate.unavailableReason = "outside_current_year";
    } else if (year === currentYear) {
      const projection = source.currentProjection;
      if (projection.mode !== "month") {
        aggregate.unavailableReason = "not_current_period";
      } else if (projection.status !== "available") {
        aggregate.unavailableReason = projection.reason ?? "not_current_period";
      } else {
        for (const row of futureRows) {
          const bucket = projection.buckets.find(
            (entry) => entry.periodStart === `${row.month}-01`
          );
          if (bucket === undefined) {
            aggregate.unavailableReason = "no_bucket";
            continue;
          }
          aggregate.forecasts.push({
            month: row.month,
            estimate: estimateFromBucket(bucket, projection.method),
          });
        }
      }
    }
  }
  return aggregate;
}

export type CategorySourceStatus = MonthSourceStatus;
export type CategorySourceLabel =
  | "Performance snapshot"
  | "All-category snapshot"
  | "";

export interface CategorySourceRequest {
  query: PurchaseOrderReportQuery;
  key: string;
}

export interface CategorySelectionChange {
  explicitCodes: string[] | null;
  activeCode: string | null;
}

export interface PurchaseOrderCategoryItem {
  code: string;
  label: string;
  metrics: PurchaseOrderReportMetrics;
}

export interface PurchaseOrderCategoryReadout {
  status: CategorySourceStatus;
  error: string;
  stale?: boolean;
  refreshing?: boolean;
  rangeLabel: string;
  currency: string;
  asOf: string;
  generatedAt: string;
  sourceLabel: CategorySourceLabel;
  supplied: PurchaseOrderCategoryItem[];
  selected: PurchaseOrderCategoryItem[];
  total: PurchaseOrderReportMetrics | null;
  scopeMatchesOverview: boolean;
}

export function reportSourceKey(
  query: PurchaseOrderReportQuery,
  asOf: string
): string {
  return `${reportFilterKey(query)}#${asOf}`;
}

export function categorySourceQuery(
  overviewFilter: PurchaseOrderReportQuery
): PurchaseOrderReportQuery {
  return {
    from: overviewFilter.from,
    to: overviewFilter.to,
    bucket: overviewFilter.bucket,
    category: "all",
    currency: overviewFilter.currency.trim().toUpperCase(),
  };
}

export function categorySourceRequest(
  overview: PurchaseOrderReportData
): CategorySourceRequest {
  const query = categorySourceQuery(overview.filter);
  return { query, key: reportSourceKey(query, overview.asOf) };
}

export function overviewSuppliesAllCategories(
  overview: PurchaseOrderReportData
): boolean {
  return normalizedCategory(overview.filter.category) === "all";
}

export function categorySourceMatchesOverview(
  overview: PurchaseOrderReportData,
  source: PurchaseOrderReportData
): boolean {
  return (
    source.filter.from === overview.filter.from &&
    source.filter.to === overview.filter.to &&
    source.filter.bucket === overview.filter.bucket &&
    normalizedCategory(source.filter.category) === "all" &&
    source.filter.currency.trim().toUpperCase() ===
      overview.filter.currency.trim().toUpperCase()
  );
}

export function categoryDisplayLabels(
  rows: readonly PurchaseOrderReportCategory[]
): Map<string, string> {
  const bases = rows.map((row) => row.label.trim() || row.businessCategory);
  const counts = new Map<string, number>();
  for (const base of bases) {
    counts.set(base, (counts.get(base) ?? 0) + 1);
  }
  const labels = new Map<string, string>();
  rows.forEach((row, index) => {
    const base = bases[index];
    const duplicated = (counts.get(base) ?? 0) > 1;
    labels.set(
      row.businessCategory,
      duplicated && base !== row.businessCategory
        ? `${base} (${row.businessCategory})`
        : base
    );
  });
  return labels;
}

function uniqueCodes(codes: readonly string[]): string[] {
  return Array.from(new Set(codes));
}

export function resolveSelectedCategoryCodes(
  explicitCodes: readonly string[] | null,
  suppliedCodes: readonly string[]
): string[] {
  const supplied = uniqueCodes(suppliedCodes);
  if (explicitCodes === null) return supplied;
  const explicit = new Set(explicitCodes);
  return supplied.filter((code) => explicit.has(code));
}

export function isAllCategoriesSelected(
  selectedCodes: readonly string[],
  suppliedCodes: readonly string[]
): boolean {
  const supplied = uniqueCodes(suppliedCodes);
  if (supplied.length === 0) return false;
  const selected = new Set(selectedCodes);
  return (
    selected.size === supplied.length &&
    supplied.every((code) => selected.has(code))
  );
}

export function toggleCategoryInSelection(
  explicitCodes: readonly string[] | null,
  suppliedCodes: readonly string[],
  code: string
): CategorySelectionChange {
  const supplied = uniqueCodes(suppliedCodes);
  const selected = resolveSelectedCategoryCodes(explicitCodes, supplied);
  const preservedExplicit =
    explicitCodes === null ? null : resolveSelectedCategoryCodes(explicitCodes, supplied);
  if (!supplied.includes(code)) {
    return {
      explicitCodes: preservedExplicit,
      activeCode: selected[0] ?? null,
    };
  }
  if (isAllCategoriesSelected(selected, supplied)) {
    return { explicitCodes: [code], activeCode: code };
  }
  if (selected.includes(code)) {
    const removedIndex = selected.indexOf(code);
    const remaining = selected.filter((current) => current !== code);
    return {
      explicitCodes: remaining,
      activeCode:
        remaining[Math.min(removedIndex, remaining.length - 1)] ?? null,
    };
  }
  const candidate = supplied.filter(
    (current) => current === code || selected.includes(current)
  );
  return { explicitCodes: candidate, activeCode: code };
}

export function selectAllCategories(
  suppliedCodes: readonly string[]
): CategorySelectionChange {
  const supplied = uniqueCodes(suppliedCodes);
  return { explicitCodes: null, activeCode: supplied[0] ?? null };
}

export function nextActiveCategory(
  codes: readonly string[],
  activeCode: string | null,
  delta: number
): string | null {
  if (codes.length === 0) return null;
  const current = codes.indexOf(activeCode ?? codes[0]);
  const nextIndex = Math.min(
    codes.length - 1,
    Math.max(0, (current < 0 ? 0 : current) + delta)
  );
  return codes[nextIndex];
}

export function categorySelectionSummary(
  selected: readonly PurchaseOrderCategoryItem[],
  suppliedCount: number,
  status: CategorySourceStatus
): string {
  if (status === "loading") return "Loading categories";
  if (status === "error") return "Categories unavailable";
  if (selected.length === 0) return "No categories selected";
  if (suppliedCount > 0 && selected.length === suppliedCount) {
    return "All categories";
  }
  if (selected.length === 1) return selected[0].label;
  return `${selected.length} of ${suppliedCount} categories`;
}

function copyCategoryMetrics(
  metrics: PurchaseOrderReportMetrics
): PurchaseOrderReportMetrics {
  return {
    poCount: metrics.poCount,
    amountMinor: metrics.amountMinor,
    costedMinor: metrics.costedMinor,
    uncostedMinor: metrics.uncostedMinor,
    extraExpenseMinor: metrics.extraExpenseMinor,
    capitalMinor: metrics.capitalMinor,
    marginMinor: metrics.marginMinor,
    marginBps: metrics.marginBps,
    coverageBps: metrics.coverageBps,
  };
}

export function resolveCategoryReadout(input: {
  overview: PurchaseOrderReportData;
  source: PurchaseOrderReportData | null;
  status: CategorySourceStatus;
  error: string;
  explicitCodes: readonly string[] | null;
  stale?: boolean;
  refreshing?: boolean;
}): PurchaseOrderCategoryReadout {
  const { overview, source, status, error, explicitCodes } = input;
  const inheritedLabel: CategorySourceLabel = overviewSuppliesAllCategories(
    overview
  )
    ? "Performance snapshot"
    : "All-category snapshot";
  const readout: PurchaseOrderCategoryReadout = {
    status,
    error,
    stale: input.stale ?? false,
    refreshing: input.refreshing ?? false,
    rangeLabel: reportRangeLabel(overview.filter),
    currency: overview.filter.currency,
    asOf: "",
    generatedAt: "",
    sourceLabel: inheritedLabel,
    supplied: [],
    selected: [],
    total: null,
    scopeMatchesOverview: false,
  };
  if (status !== "ready" || source === null) {
    if (status === "ready") {
      return {
        ...readout,
        status: "error",
        error:
          error === ""
            ? "The all-category snapshot could not be loaded."
            : error,
      };
    }
    return readout;
  }
  if (!categorySourceMatchesOverview(overview, source)) {
    return {
      ...readout,
      status: "error",
      error:
        "The loaded snapshot does not match this report's range, bucket, currency or all-category scope.",
    };
  }

  const labels = categoryDisplayLabels(source.categories);
  const supplied = source.categories.map((row) => ({
    code: row.businessCategory,
    label: labels.get(row.businessCategory) ?? row.businessCategory,
    metrics: copyCategoryMetrics(row),
  }));
  const byCode = new Map(supplied.map((item) => [item.code, item]));
  const selectedCodes = resolveSelectedCategoryCodes(
    explicitCodes,
    supplied.map((item) => item.code)
  );
  readout.asOf = source.asOf;
  readout.generatedAt = source.generatedAt;
  readout.sourceLabel =
    reportSourceKey(source.filter, source.asOf) ===
    reportSourceKey(overview.filter, overview.asOf)
      ? "Performance snapshot"
      : "All-category snapshot";
  readout.supplied = supplied;
  readout.selected = selectedCodes
    .map((code) => byCode.get(code))
    .filter((item): item is PurchaseOrderCategoryItem => item !== undefined);
  readout.total = copyCategoryMetrics(source.totals);
  readout.scopeMatchesOverview = source.asOf === overview.asOf;
  return readout;
}
