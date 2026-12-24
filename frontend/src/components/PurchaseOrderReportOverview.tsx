// Issue #644: the cohesive upper Reports workspace.
//
// This is a pure view. It owns the report-wide controls, the actual KPI strip,
// the exact report's cost-coverage disclosure and the embedded Performance
// chart. The page keeps its heading, export, retry/error banners, notes and the
// independent detail tables. No figure is computed here: every value comes from
// the normalized report, and the chart receives that exact object reference so
// disclosure or unrelated parent state cannot remount or rebuild it.

import type { CurrencyInfo } from "../format";
import { formatMoney } from "../format";
import type { PurchaseOrderReportData } from "../poReport";
import {
  REPORT_BUCKET_OPTIONS,
  REPORT_KPI_CELL_CLASS,
  REPORT_KPI_GRID_CLASS,
  REPORT_KPI_VALUE_CLASS,
  REPORT_PRESET_OPTIONS,
  categoryFilterOptions,
  displayedReportPeriod,
  formatReportBps,
  formatReportCount,
  formatReportDate,
  reportCategoryLabel,
  reportCurrencyOptions,
  reportFilterRangeLabel,
  reportRangeLabel,
  type ReportBucket,
  type ReportFilterState,
  type ReportPeriodMode,
  type ReportPreset,
} from "../poReportPage";
import { PurchaseOrderReportPeriodToggle } from "./PurchaseOrderReportPeriod";
import { Select } from "./Select";
import {
  Badge,
  Button,
  Card,
  SectionHeading,
  StatusBanner,
  fieldClass,
} from "./ui";

export interface PurchaseOrderReportOverviewProps {
  filters: ReportFilterState;
  report: PurchaseOrderReportData | null;
  catalogue: readonly CurrencyInfo[] | null;
  loading: boolean;
  stale: boolean;
  validation: string;
  onPresetChange: (preset: ReportPreset) => void;
  onPeriodChange: (period: ReportPeriodMode | null) => void;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  onBucketChange: (value: ReportBucket) => void;
  onCategoryChange: (value: string) => void;
  onCurrencyChange: (value: string) => void;
  /** Export actions live at the right of the one filter toolbar. */
  exporting?: boolean;
  canExport?: boolean;
  exportingXLSX?: boolean;
  onExport?: () => void;
  onExportXLSX?: () => void;
}

function money(entry: CurrencyInfo | null, minor: number): string {
  return entry === null ? "-" : formatMoney(entry, minor);
}

export function PurchaseOrderReportOverview({
  filters,
  report,
  catalogue,
  loading,
  stale,
  validation,
  onPresetChange,
  onPeriodChange,
  onFromChange,
  onToChange,
  onBucketChange,
  onCategoryChange,
  onCurrencyChange,
  exporting = false,
  canExport = false,
  exportingXLSX = false,
  onExport,
  onExportXLSX,
}: PurchaseOrderReportOverviewProps) {
  const reportCurrency = report?.filter.currency ?? filters.currency;
  const entry =
    catalogue?.find((item) => item.code === reportCurrency) ?? null;
  const categoryOptions = categoryFilterOptions(
    report?.population.hasUnassigned ?? false,
    filters.category
  );
  const currencyOptions = reportCurrencyOptions(
    report?.population.availableCurrencies ?? [],
    filters.currency
  );
  const showFigures = report !== null && report.totals.poCount > 0;
  const showEmpty = report !== null && report.totals.poCount === 0;
  const showSkeleton = report === null && loading;
  const unresolvedCurrency = report !== null && entry === null;
  const reportPeriod =
    report === null
      ? filters.period
      : displayedReportPeriod(report, filters, stale);
  const periodContext =
    reportPeriod === "month"
      ? "Current month to date"
      : reportPeriod === "year"
        ? "Current year to date"
        : "Selected range";
  const totals = report?.totals;
  const nonExtraMinor =
    totals === undefined ? 0 : totals.amountMinor - totals.extraExpenseMinor;
  const hasExtraExpense = totals !== undefined && totals.extraExpenseMinor > 0;
  const showCoverage =
    totals !== undefined && (totals.uncostedMinor > 0 || hasExtraExpense);

  const kpis =
    totals === undefined
      ? []
      : [
          { label: "PO count", value: formatReportCount(totals.poCount) },
          { label: "PO amount", value: money(entry, totals.amountMinor) },
          { label: "Capital", value: money(entry, totals.capitalMinor) },
          {
            label: "PO margin",
            value: money(entry, totals.marginMinor),
            negative: totals.marginMinor < 0,
          },
          { label: "PO margin %", value: formatReportBps(totals.marginBps) },
        ];

  return (
    <Card
      className="min-w-0 p-5"
      data-report-overview=""
      data-report-section="overview"
    >
      <SectionHeading
        title="Performance"
        action={
          stale && report !== null ? (
            <span
              data-report-overview-stale=""
              className="inline-flex items-center"
            >
              <Badge tone="neutral">Previous figures</Badge>
            </span>
          ) : undefined
        }
      />

      <div
        className="flex flex-wrap items-end gap-x-2 gap-y-3"
        data-report-overview-controls=""
        data-report-toolbar=""
      >
        <PurchaseOrderReportPeriodToggle
          period={filters.period}
          onPeriodChange={onPeriodChange}
        />

        {filters.period === null ? (
          <>
            <label className="grid w-32 gap-1.5">
              <span className="text-small font-medium text-ink-700">
                Date range
              </span>
              <Select
                ariaLabel="Date range preset"
                value={filters.preset}
                options={REPORT_PRESET_OPTIONS}
                onChange={(value) => onPresetChange(value as ReportPreset)}
              />
            </label>
            <label className="grid w-40 gap-1.5">
              <span className="text-small font-medium text-ink-700">
                From date
              </span>
              <input
                type="date"
                aria-label="From date"
                className={fieldClass}
                value={filters.from}
                onChange={(event) => onFromChange(event.target.value)}
              />
            </label>
            <label className="grid w-40 gap-1.5">
              <span className="text-small font-medium text-ink-700">
                To date
              </span>
              <input
                type="date"
                aria-label="To date"
                className={fieldClass}
                value={filters.to}
                onChange={(event) => onToChange(event.target.value)}
              />
            </label>
            <label className="grid w-24 gap-1.5">
              <span className="text-small font-medium text-ink-700">
                Bucket
              </span>
              <Select
                ariaLabel="Bucket"
                value={filters.bucket}
                options={REPORT_BUCKET_OPTIONS}
                onChange={(value) => onBucketChange(value as ReportBucket)}
              />
            </label>
          </>
        ) : (
          <div data-report-range-summary="" className="grid gap-1.5">
            <span className="text-small font-medium text-ink-700">Range</span>
            <div className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md border border-rule bg-paper-subtle px-3 py-2 text-small">
              <span className="font-medium text-ink-900">
                {filters.period === "month" ? "Current month" : "Current year"}
              </span>
              <span className="tnum text-ink-700">
                {reportFilterRangeLabel(filters)}
              </span>
              <span className="text-ink-500">
                · {filters.period === "month" ? "daily" : "monthly"}
              </span>
            </div>
          </div>
        )}

        <label className="grid w-40 gap-1.5">
          <span className="text-small font-medium text-ink-700">Category</span>
          <Select
            ariaLabel="Category"
            value={filters.category}
            options={categoryOptions}
            onChange={(value) => onCategoryChange(String(value))}
          />
        </label>

        {currencyOptions.length > 1 ? (
          <label className="grid w-20 gap-1.5">
            <span className="text-small font-medium text-ink-700">
              Currency
            </span>
            <Select
              ariaLabel="Currency"
              value={filters.currency}
              options={currencyOptions.map((code) => ({
                value: code,
                label: code,
              }))}
              onChange={(value) => onCurrencyChange(String(value))}
            />
          </label>
        ) : (
          <div className="grid gap-1.5">
            <span className="text-small font-medium text-ink-700">
              Currency
            </span>
            <span className="tnum flex min-h-10 items-center rounded-md border border-rule bg-paper-subtle px-3 text-body text-ink-700">
              {filters.currency || "-"}
            </span>
          </div>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            aria-label="Export PDF"
            disabled={!canExport || exporting || exportingXLSX}
            title={
              canExport
                ? "Save this visible report as a PDF"
                : "A valid, current report is required before export."
            }
            onClick={onExport}
          >
            {exporting ? "Exporting…" : "Export PDF"}
          </Button>
          <Button
            aria-label="Export Excel"
            disabled={
              !canExport ||
              exporting ||
              exportingXLSX ||
              onExportXLSX === undefined
            }
            title={
              onExportXLSX === undefined
                ? "Excel export is not available."
                : exportingXLSX
                  ? "The workbook is being saved."
                  : exporting
                    ? "Wait for the PDF export to finish."
                    : canExport
                      ? "Save this visible report as an Excel workbook"
                      : "A valid, current report is required before export."
            }
            onClick={onExportXLSX}
          >
            {exportingXLSX ? "Exporting…" : "Export Excel"}
          </Button>
        </div>
      </div>

      {validation !== "" ? (
        <div className="mt-3">
          <StatusBanner tone="danger">{validation}</StatusBanner>
        </div>
      ) : null}
      {loading && report !== null ? (
        <p
          role="status"
          data-report-overview-updating=""
          className="mt-3 text-small text-ink-500"
        >
          Updating the report…
        </p>
      ) : null}

      {showFigures && report !== null && totals !== undefined ? (
        <div className="mt-5 border-t border-rule pt-4" data-report-overview-actual="">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="min-w-0">
              <p
                data-report-period-context={reportPeriod ?? "custom"}
                className="text-caption font-medium uppercase tracking-[0.12em] text-ink-500"
              >
                {periodContext}
              </p>
              <p
                data-report-overview-scope=""
                className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-500"
              >
                <span className="tnum">{reportRangeLabel(report.filter)}</span>
                <span aria-hidden="true">·</span>
                <span>{reportCategoryLabel(report.filter.category)}</span>
                <span aria-hidden="true">·</span>
                <span className="tnum">{report.filter.currency}</span>
                <span aria-hidden="true">·</span>
                <span className="tnum">
                  As of {formatReportDate(report.asOf)}
                </span>
              </p>
            </div>
            <span className="text-caption text-ink-500">Actual totals</span>
          </div>
          <dl aria-label="Report KPIs" className={`${REPORT_KPI_GRID_CLASS} mt-3`}>
            {kpis.map((kpi) => (
              <div key={kpi.label} className={REPORT_KPI_CELL_CLASS}>
                <dt className="text-caption font-medium uppercase tracking-[0.12em] text-ink-500">
                  {kpi.label}
                </dt>
                <dd
                  className={`${REPORT_KPI_VALUE_CLASS} ${
                    kpi.negative ? "text-danger-700" : "text-ink-950"
                  }`}
                >
                  {kpi.value}
                </dd>
              </div>
            ))}
          </dl>
          {showCoverage ? (
            <div
              data-report-coverage=""
              className="mt-4 border-t border-rule pt-3 text-small leading-relaxed text-ink-600"
            >
              {hasExtraExpense ? (
                <>
                  <p>
                    {nonExtraMinor > 0 ? (
                      <>
                        Coverage: {formatReportBps(totals.coverageBps)} of the
                        non-extra amount; {money(entry, totals.costedMinor)} of{" "}
                        {money(entry, nonExtraMinor)} is costed and{" "}
                        {totals.uncostedMinor > 0
                          ? `${money(entry, totals.uncostedMinor)} is uncosted.`
                          : "nothing is uncosted."}
                      </>
                    ) : (
                      <>
                        Coverage: - · this range carries only extra expense, so
                        there is no non-extra amount to measure.
                      </>
                    )}
                  </p>
                  <p data-report-extra-expense="" className="mt-1">
                    Extra expense: {money(entry, totals.extraExpenseMinor)} —
                    pass-through, excluded from cost, coverage and margin.
                  </p>
                </>
              ) : (
                <p>
                  Coverage: {formatReportBps(totals.coverageBps)} of the amount
                  is costed; {money(entry, totals.uncostedMinor)} of{" "}
                  {money(entry, totals.amountMinor)} is uncosted.
                </p>
              )}
            </div>
          ) : null}
          {unresolvedCurrency ? (
            <p
              data-report-overview-currency=""
              className="mt-2 text-small leading-relaxed text-ink-600"
            >
              {reportCurrency} is not in this app's currency catalogue, so
              monetary figures are shown as “-” and no other currency is
              substituted.
            </p>
          ) : null}
        </div>
      ) : null}

      {showEmpty && report !== null ? (
        <div
          className="mt-5 border-t border-rule pt-4"
          data-report-overview-empty=""
        >
          <h3 className="text-title font-semibold text-ink-950">
            No purchase orders in this range
          </h3>
          <p className="mt-1.5 max-w-2xl text-body leading-relaxed text-ink-500">
            {reportRangeLabel(report.filter)} ·{" "}
            {reportCategoryLabel(report.filter.category)} ·{" "}
            {report.filter.currency}. Choose a wider date range or a different
            category.
          </p>
        </div>
      ) : null}

      {showSkeleton ? (
        <div
          className="mt-5 border-t border-rule pt-4"
          role="status"
          aria-label="Loading report"
          data-report-overview-loading=""
        >
          <div className="h-24 animate-pulse rounded-xl border border-rule bg-paper-muted motion-reduce:animate-none" />
        </div>
      ) : null}
    </Card>
  );
}
