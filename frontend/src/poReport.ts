import type { poreport } from "@backend/models";

export interface PurchaseOrderReportQuery {
  from: string;
  to: string;
  bucket: string;
  category: string;
  currency: string;
}

export interface PurchaseOrderReportCompany {
  name: string;
  address: string;
}

export interface PurchaseOrderReportPopulation {
  availableCurrencies: string[];
  hasUnassigned: boolean;
  sourceMissingPoCount: number;
  unallocatedPoCount: number;
  legacyFallbackPoCount: number;
  expiredUnclosedQuotationCount: number;
}

export interface PurchaseOrderReportMetrics {
  poCount: number;
  amountMinor: number;
  costedMinor: number;
  uncostedMinor: number;
  extraExpenseMinor: number;
  capitalMinor: number;
  marginMinor: number;
  marginBps: number | null;
  coverageBps: number | null;
}

export interface PurchaseOrderReportPipeline {
  unsoldAmountMinor: number;
  unsoldMarginMinor: number;
  expiredUnboughtAmountMinor: number;
  expiredUnboughtMarginMinor: number;
  fulfillmentBps: number;
}

export interface PurchaseOrderReportVariance {
  quantityExtraIncomeAmountMinor: number;
  quantityExtraIncomeMarginMinor: number;
  unsoldAmountMinor: number;
  unsoldMarginMinor: number;
  closedLossAmountMinor: number;
  closedLossMarginMinor: number;
  priceExtraIncomeMinor: number;
  priceLossMinor: number;
  netRealizedVarianceAmountMinor: number;
  netRealizedVarianceMarginMinor: number;
}

export interface PurchaseOrderReportPeriod extends PurchaseOrderReportMetrics {
  periodStart: string;
  partial: boolean;
  inProgress: boolean;
}

export interface PurchaseOrderReportCategory extends PurchaseOrderReportMetrics {
  businessCategory: string;
  label: string;
}

export interface PurchaseOrderReportCategorySeries {
  businessCategory: string;
  marginBps: Array<number | null>;
}

export interface PurchaseOrderReportProjectionBasis {
  historyFrom: string;
  historyTo: string;
  completeMonths: number;
  poCount: number;
  asOf: string;
}

export interface PurchaseOrderReportProjectedBucket {
  periodStart: string;
  amountLowMinor: number;
  amountBaseMinor: number;
  amountHighMinor: number;
  capitalMinor: number;
  marginMinor: number;
  marginBps: number | null;
  sampleSize: number;
  source: string;
}

export interface PurchaseOrderReportProjectionSeries {
  status: string;
  reason?: string;
  method: string;
  basis: PurchaseOrderReportProjectionBasis;
  buckets: PurchaseOrderReportProjectedBucket[];
}

export interface PurchaseOrderReportProjection {
  monthly: PurchaseOrderReportProjectionSeries;
  yearly: PurchaseOrderReportProjectionSeries;
}

export interface PurchaseOrderReportCurrentProjectionBasis {
  from: string;
  to: string;
  units: number;
  poCount: number;
  asOf: string;
}

export interface PurchaseOrderReportCurrentProjectionRemainder {
  low: number;
  base: number;
  high: number;
  capital: number;
  margin: number;
  marginBps: number | null;
  sampleSize: number;
  source: string;
}

export interface PurchaseOrderReportCurrentMonthProjection {
  actual: PurchaseOrderReportMetrics;
  remainder: PurchaseOrderReportCurrentProjectionRemainder;
}

export interface PurchaseOrderReportMonthSummaryProjection {
  status: string;
  reason?: string;
  method: string;
  remainder?: PurchaseOrderReportCurrentProjectionRemainder;
}

export interface PurchaseOrderReportMonthSummary {
  month: string;
  from: string;
  to: string;
  asOf: string;
  mode: string;
  actual: PurchaseOrderReportMetrics;
  recordedFuture?: PurchaseOrderReportMetrics;
  projection: PurchaseOrderReportMonthSummaryProjection;
}

export interface PurchaseOrderReportCurrentProjection {
  mode: string;
  status: string;
  reason?: string;
  method: string;
  basis: PurchaseOrderReportCurrentProjectionBasis;
  buckets: PurchaseOrderReportProjectedBucket[];
  currentMonth?: PurchaseOrderReportCurrentMonthProjection;
}

export interface PurchaseOrderReportNote {
  code: string;
  text: string;
}

export interface PurchaseOrderReportData {
  generatedAt: string;
  asOf: string;
  filter: PurchaseOrderReportQuery;
  company: PurchaseOrderReportCompany;
  population: PurchaseOrderReportPopulation;
  totals: PurchaseOrderReportMetrics;
  pipeline: PurchaseOrderReportPipeline;
  variance: PurchaseOrderReportVariance;
  periods: PurchaseOrderReportPeriod[];
  categories: PurchaseOrderReportCategory[];
  categorySeries: PurchaseOrderReportCategorySeries[];
  projection: PurchaseOrderReportProjection;
  currentProjection: PurchaseOrderReportCurrentProjection;
  monthSummary?: PurchaseOrderReportMonthSummary;
  notes: PurchaseOrderReportNote[];
}

function nullableRatio(value: number | null | undefined): number | null {
  return typeof value === "number" ? value : null;
}

function readExtraExpenseMinor(metrics: poreport.Metrics): number {
  const value = metrics.extraExpenseMinor;
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function readPopulationCount(
  population: poreport.Population,
  field:
    | "unallocatedPoCount"
    | "legacyFallbackPoCount"
    | "expiredUnclosedQuotationCount"
): number {
  const value = (population as unknown as Record<string, unknown>)[field];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function readPipelineNumber(
  pipeline: poreport.PipelineSummary | null | undefined,
  field:
    | "expiredUnboughtAmountMinor"
    | "expiredUnboughtMarginMinor"
    | "fulfillmentBps"
): number {
  const value = (
    pipeline as unknown as Record<string, unknown> | null | undefined
  )?.[field];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function normalizeMetrics(metrics: poreport.Metrics): PurchaseOrderReportMetrics {
  return {
    poCount: metrics.poCount,
    amountMinor: metrics.amountMinor,
    costedMinor: metrics.costedMinor,
    uncostedMinor: metrics.uncostedMinor,
    extraExpenseMinor: readExtraExpenseMinor(metrics),
    capitalMinor: metrics.capitalMinor,
    marginMinor: metrics.marginMinor,
    marginBps: nullableRatio(metrics.marginBps),
    coverageBps: nullableRatio(metrics.coverageBps),
  };
}

function normalizePeriod(period: poreport.Period): PurchaseOrderReportPeriod {
  return {
    periodStart: period.periodStart,
    partial: period.partial,
    inProgress: period.inProgress,
    ...normalizeMetrics(period),
  };
}

function normalizeCategory(category: poreport.Category): PurchaseOrderReportCategory {
  return {
    businessCategory: category.businessCategory,
    label: category.label,
    ...normalizeMetrics(category),
  };
}

function normalizeCategorySeries(series: poreport.CategorySeries): PurchaseOrderReportCategorySeries {
  return {
    businessCategory: series.businessCategory,
    marginBps: series.marginBps.map(nullableRatio),
  };
}

function normalizeBasis(basis: poreport.ProjectionBasis): PurchaseOrderReportProjectionBasis {
  return {
    historyFrom: basis.historyFrom,
    historyTo: basis.historyTo,
    completeMonths: basis.completeMonths,
    poCount: basis.poCount,
    asOf: basis.asOf,
  };
}

function normalizeBucket(bucket: poreport.ProjectedBucket): PurchaseOrderReportProjectedBucket {
  return {
    periodStart: bucket.periodStart,
    amountLowMinor: bucket.amountLowMinor,
    amountBaseMinor: bucket.amountBaseMinor,
    amountHighMinor: bucket.amountHighMinor,
    capitalMinor: bucket.capitalMinor,
    marginMinor: bucket.marginMinor,
    marginBps: nullableRatio(bucket.marginBps),
    sampleSize: bucket.sampleSize,
    source: bucket.source,
  };
}

function normalizeProjectionSeries(series: poreport.ProjectionSeries): PurchaseOrderReportProjectionSeries {
  const normalized: PurchaseOrderReportProjectionSeries = {
    status: series.status,
    method: series.method,
    basis: normalizeBasis(series.basis),
    buckets: series.buckets.map(normalizeBucket),
  };
  if (typeof series.reason === "string") {
    normalized.reason = series.reason;
  }
  return normalized;
}

function normalizeCurrentBasis(
  basis: poreport.CurrentProjectionBasis | null | undefined,
  asOf: string
): PurchaseOrderReportCurrentProjectionBasis {
  if (basis === null || basis === undefined) {
    return { from: "", to: "", units: 0, poCount: 0, asOf };
  }
  return {
    from: typeof basis.from === "string" ? basis.from : "",
    to: typeof basis.to === "string" ? basis.to : "",
    units:
      typeof basis.units === "number" && Number.isFinite(basis.units)
        ? basis.units
        : 0,
    poCount:
      typeof basis.poCount === "number" && Number.isFinite(basis.poCount)
        ? basis.poCount
        : 0,
    asOf: typeof basis.asOf === "string" ? basis.asOf : asOf,
  };
}

function normalizeCurrentRemainder(
  input: poreport.CurrentProjectionRemainder | null | undefined
): PurchaseOrderReportCurrentProjectionRemainder | null {
  if (input === null || input === undefined || typeof input !== "object") {
    return null;
  }
  const numbers = [input.low, input.base, input.high, input.capital, input.margin];
  if (!numbers.every((value) => typeof value === "number" && Number.isFinite(value))) {
    return null;
  }
  return {
    low: input.low,
    base: input.base,
    high: input.high,
    capital: input.capital,
    margin: input.margin,
    marginBps: nullableRatio(input.marginBps),
    sampleSize:
      typeof input.sampleSize === "number" && Number.isFinite(input.sampleSize)
        ? input.sampleSize
        : 0,
    source: typeof input.source === "string" ? input.source : "",
  };
}

function normalizeCurrentMonth(
  input: poreport.CurrentMonthProjection | null | undefined
): PurchaseOrderReportCurrentMonthProjection | null {
  if (input === null || input === undefined || typeof input !== "object") {
    return null;
  }
  const remainder = normalizeCurrentRemainder(input.remainder);
  if (remainder === null || input.actual === null || input.actual === undefined) {
    return null;
  }
  return {
    actual: normalizeMetrics(input.actual),
    remainder,
  };
}

function normalizeMonthSummary(
  input: poreport.MonthSummary | null | undefined
): PurchaseOrderReportMonthSummary | null {
  if (input === null || input === undefined || typeof input !== "object") {
    return null;
  }
  if (
    typeof input.month !== "string" ||
    typeof input.from !== "string" ||
    typeof input.to !== "string" ||
    typeof input.asOf !== "string" ||
    typeof input.mode !== "string" ||
    input.actual === null ||
    input.actual === undefined ||
    input.projection === null ||
    input.projection === undefined
  ) {
    return null;
  }
  const projection: PurchaseOrderReportMonthSummaryProjection = {
    status:
      typeof input.projection.status === "string"
        ? input.projection.status
        : "unavailable",
    method:
      typeof input.projection.method === "string"
        ? input.projection.method
        : "",
  };
  if (typeof input.projection.reason === "string") {
    projection.reason = input.projection.reason;
  }
  const remainder = normalizeCurrentRemainder(input.projection.remainder);
  if (remainder !== null) {
    projection.remainder = remainder;
  }
  const summary: PurchaseOrderReportMonthSummary = {
    month: input.month,
    from: input.from,
    to: input.to,
    asOf: input.asOf,
    mode: input.mode,
    actual: normalizeMetrics(input.actual),
    projection,
  };
  if (input.recordedFuture !== null && input.recordedFuture !== undefined) {
    summary.recordedFuture = normalizeMetrics(input.recordedFuture);
  }
  return summary;
}

function normalizeCurrentProjection(
  input: poreport.CurrentProjection | null | undefined,
  asOf: string
): PurchaseOrderReportCurrentProjection {
  if (input === null || input === undefined || typeof input !== "object") {
    return {
      mode: "none",
      status: "unavailable",
      reason: "not_current_period",
      method: "",
      basis: normalizeCurrentBasis(null, asOf),
      buckets: [],
    };
  }
  const normalized: PurchaseOrderReportCurrentProjection = {
    mode: typeof input.mode === "string" ? input.mode : "none",
    status: typeof input.status === "string" ? input.status : "unavailable",
    method: typeof input.method === "string" ? input.method : "",
    basis: normalizeCurrentBasis(input.basis, asOf),
    buckets: Array.isArray(input.buckets)
      ? input.buckets.map(normalizeBucket)
      : [],
  };
  if (typeof input.reason === "string") {
    normalized.reason = input.reason;
  }
  const currentMonth = normalizeCurrentMonth(input.currentMonth);
  if (currentMonth !== null) {
    normalized.currentMonth = currentMonth;
  }
  return normalized;
}

export function normalizePurchaseOrderReport(input: poreport.Report): PurchaseOrderReportData {
  const report: PurchaseOrderReportData = {
    generatedAt: input.generatedAt,
    asOf: input.asOf,
    filter: { ...input.filter },
    company: { ...input.company },
    population: {
      availableCurrencies: [...input.population.availableCurrencies],
      hasUnassigned: input.population.hasUnassigned,
      sourceMissingPoCount: input.population.sourceMissingPoCount,
      unallocatedPoCount: readPopulationCount(
        input.population,
        "unallocatedPoCount"
      ),
      legacyFallbackPoCount: readPopulationCount(
        input.population,
        "legacyFallbackPoCount"
      ),
      expiredUnclosedQuotationCount: readPopulationCount(
        input.population,
        "expiredUnclosedQuotationCount"
      ),
    },
    totals: normalizeMetrics(input.totals),
    pipeline: {
      unsoldAmountMinor: input.pipeline?.unsoldAmountMinor ?? 0,
      unsoldMarginMinor: input.pipeline?.unsoldMarginMinor ?? 0,
      expiredUnboughtAmountMinor: readPipelineNumber(
        input.pipeline,
        "expiredUnboughtAmountMinor"
      ),
      expiredUnboughtMarginMinor: readPipelineNumber(
        input.pipeline,
        "expiredUnboughtMarginMinor"
      ),
      fulfillmentBps: readPipelineNumber(input.pipeline, "fulfillmentBps"),
    },
    variance: {
      quantityExtraIncomeAmountMinor:
        input.variance?.quantityExtraIncomeAmountMinor ?? 0,
      quantityExtraIncomeMarginMinor:
        input.variance?.quantityExtraIncomeMarginMinor ?? 0,
      unsoldAmountMinor: input.variance?.unsoldAmountMinor ?? 0,
      unsoldMarginMinor: input.variance?.unsoldMarginMinor ?? 0,
      closedLossAmountMinor: input.variance?.closedLossAmountMinor ?? 0,
      closedLossMarginMinor: input.variance?.closedLossMarginMinor ?? 0,
      priceExtraIncomeMinor: input.variance?.priceExtraIncomeMinor ?? 0,
      priceLossMinor: input.variance?.priceLossMinor ?? 0,
      netRealizedVarianceAmountMinor:
        input.variance?.netRealizedVarianceAmountMinor ?? 0,
      netRealizedVarianceMarginMinor:
        input.variance?.netRealizedVarianceMarginMinor ?? 0,
    },
    periods: input.periods.map(normalizePeriod),
    categories: input.categories.map(normalizeCategory),
    categorySeries: input.categorySeries.map(normalizeCategorySeries),
    projection: {
      monthly: normalizeProjectionSeries(input.projection.monthly),
      yearly: normalizeProjectionSeries(input.projection.yearly),
    },
    currentProjection: normalizeCurrentProjection(
      input.currentProjection as
        | poreport.CurrentProjection
        | null
        | undefined,
      input.asOf
    ),
    notes: input.notes.map((note) => ({ code: note.code, text: note.text })),
  };
  const monthSummary = normalizeMonthSummary(
    input.monthSummary as poreport.MonthSummary | null | undefined
  );
  if (monthSummary !== null) {
    report.monthSummary = monthSummary;
  }
  return report;
}
