import type { ReactNode } from "react";
import type { CurrencyInfo } from "../format";
import type { PurchaseOrderReportData } from "../poReport";
import { formatReportBps } from "../poReportPage";
import { ratioBps, reportBps, reportMoney } from "../poReportSigned";
import { Card, SectionHeading } from "./ui";

export interface PurchaseOrderReportPipelineVarianceCardsProps {
  report: PurchaseOrderReportData;
  currency: CurrencyInfo | null;
}

function money(entry: CurrencyInfo | null, minor: number): string {
  return reportMoney(entry, minor);
}

function loss(entry: CurrencyInfo | null, magnitudeMinor: number): string {
  return reportMoney(entry, -Math.abs(magnitudeMinor));
}

function AmountRow({
  label,
  value,
  negative = false,
  strong = false,
}: {
  label: string;
  value: string;
  negative?: boolean;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-small text-ink-600">{label}</dt>
      <dd
        className={`tnum whitespace-nowrap text-right ${
          strong ? "text-body font-semibold" : "text-small font-medium"
        } ${negative ? "text-danger-700" : "text-ink-950"}`}
      >
        {value}
      </dd>
    </div>
  );
}

function CardSummary({ children }: { children: ReactNode }) {
  return (
    <div
      className="mt-auto min-h-24 border-t border-rule pt-3"
      data-card-summary=""
    >
      <dl className="space-y-1.5">{children}</dl>
    </div>
  );
}

export function PurchaseOrderReportPipelineVarianceCards({
  report,
  currency,
}: PurchaseOrderReportPipelineVarianceCardsProps) {
  const { pipeline, variance } = report;
  const fulfillmentPct = Math.max(
    0,
    Math.min(100, Math.round(pipeline.fulfillmentBps / 100))
  );
  return (
    <div
      className="grid min-w-0 gap-4 lg:grid-cols-2"
      data-report-pipeline-variance=""
      data-report-section="pipeline"
    >
      <Card className="flex min-w-0 flex-col p-5" data-report-pipeline-card="">
        <SectionHeading title="Pipeline — Unsold" hint="Still orderable" />
        <p className="text-small text-ink-500">
          Unsold is not a loss and is not added to Actual.
        </p>
        <div
          className="flex flex-1 flex-col justify-center py-6"
          data-unsold-kpi=""
        >
          <p className="text-caption font-medium uppercase tracking-[0.12em] text-ink-500">
            Unsold amount
          </p>
          <p className="tnum mt-1 whitespace-nowrap text-display font-semibold text-ink-950">
            {money(currency, pipeline.unsoldAmountMinor)}
          </p>
          <p
            className={`tnum mt-1 whitespace-nowrap text-small ${
              pipeline.unsoldMarginMinor < 0 ? "text-danger-700" : "text-ink-500"
            }`}
            data-unsold-margin=""
          >
            margin {money(currency, pipeline.unsoldMarginMinor)} ·{" "}
            {reportBps(
              ratioBps(pipeline.unsoldMarginMinor, pipeline.unsoldAmountMinor)
            )}
          </p>
        </div>
        <div
          className="border-t border-rule py-3"
          data-expired-unbought=""
        >
          <dl className="space-y-1">
            <AmountRow
              label="Expired unbought"
              value={money(currency, pipeline.expiredUnboughtAmountMinor)}
            />
          </dl>
          <p
            className={`tnum mt-1 whitespace-nowrap text-caption ${
              pipeline.expiredUnboughtMarginMinor < 0
                ? "text-danger-700"
                : "text-ink-500"
            }`}
            data-expired-unbought-margin=""
          >
            margin {money(currency, pipeline.expiredUnboughtMarginMinor)} ·{" "}
            {reportBps(
              ratioBps(
                pipeline.expiredUnboughtMarginMinor,
                pipeline.expiredUnboughtAmountMinor
              )
            )}{" "}
            · past validity, not closed
          </p>
        </div>
        <CardSummary>
          <AmountRow
            label="Fulfillment"
            value={formatReportBps(pipeline.fulfillmentBps)}
            strong
          />
          <div className="flex h-3 items-center">
            <div
              role="progressbar"
              aria-label="Fulfillment"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={fulfillmentPct}
              className="h-1.5 w-full overflow-hidden rounded-full bg-rule"
            >
              <div
                className="h-full rounded-full bg-accent-600"
                style={{ width: `${fulfillmentPct}%` }}
              />
            </div>
          </div>
          <p className="text-caption text-ink-500">
            of quoted quantity bought
          </p>
        </CardSummary>
      </Card>

      <Card className="flex min-w-0 flex-col p-5" data-report-variance-card="">
        <SectionHeading title="Realized Variance" hint="vs quotation" />
        <p className="text-small text-ink-500">
          A comparison, not revenue. Unsold and expired unbought are excluded.
        </p>
        <dl className="mt-4 space-y-1.5 pb-4">
          <AmountRow
            label="Quantity extra income"
            value={money(currency, variance.quantityExtraIncomeAmountMinor)}
            negative={variance.quantityExtraIncomeAmountMinor < 0}
          />
          <AmountRow
            label="Quantity extra margin"
            value={money(currency, variance.quantityExtraIncomeMarginMinor)}
            negative={variance.quantityExtraIncomeMarginMinor < 0}
          />
          <AmountRow
            label="Price extra income"
            value={money(currency, variance.priceExtraIncomeMinor)}
          />
          <AmountRow
            label="Price loss"
            value={loss(currency, variance.priceLossMinor)}
            negative={variance.priceLossMinor > 0}
          />
          <AmountRow
            label="Closed loss"
            value={loss(currency, variance.closedLossAmountMinor)}
            negative={variance.closedLossAmountMinor > 0}
          />
        </dl>
        <CardSummary>
          <AmountRow
            label="Net realized variance"
            value={money(currency, variance.netRealizedVarianceAmountMinor)}
            negative={variance.netRealizedVarianceAmountMinor < 0}
            strong
          />
          <AmountRow
            label="Net realized margin"
            value={money(currency, variance.netRealizedVarianceMarginMinor)}
            negative={variance.netRealizedVarianceMarginMinor < 0}
          />
        </CardSummary>
      </Card>
    </div>
  );
}
