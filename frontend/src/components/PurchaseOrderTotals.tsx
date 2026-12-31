import type {
  PurchaseOrderPrintedTotals,
  PurchaseOrderTotals as PurchaseOrderTotalsValue,
} from "../purchaseOrder";
import type { CurrencyInfo } from "../format";
import { formatMoney } from "../format";
import { formatFulfillmentLoss } from "../poFulfillment";
import { Card, SectionHeading } from "./ui";

export interface PurchaseOrderTotalsProps {
  totals: PurchaseOrderTotalsValue | null;
  currency: CurrencyInfo;
  ppnBps: number;
  printedTotals: PurchaseOrderPrintedTotals;
  sourceRevision: number;
  printedTotalsKnown?: boolean;
}

function printedTotalsAvailable(printed: PurchaseOrderPrintedTotals): boolean {
  return [
    printed.subtotalMinor,
    printed.discountMinor,
    printed.ppnMinor,
    printed.grandTotalMinor,
  ].every((value) => Number.isSafeInteger(value) && value >= 0);
}

function formatBps(bps: number): string {
  return `${(bps / 100).toLocaleString("id-ID", { maximumFractionDigits: 2 })}%`;
}

function aggregateMoney(
  currency: CurrencyInfo,
  minor: number | null,
  negative = false
): string {
  if (minor === null) return "Above the exact display range";
  if (negative) return lossMoney(currency, minor);
  return signedMoney(currency, minor);
}

function lossMoney(currency: CurrencyInfo, minor: number): string {
  if (minor === 0 || !Number.isFinite(minor)) {
    return formatMoney(currency, 0);
  }
  return formatFulfillmentLoss(currency, minor);
}

function signedMoney(currency: CurrencyInfo, minor: number): string {
  return minor < 0 ? lossMoney(currency, minor) : formatMoney(currency, minor);
}

function Row({
  label,
  value,
  emphasis = false,
  muted = false,
  note,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
  muted?: boolean;
  note?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1">
      <dt className={`text-small ${muted ? "text-ink-700" : "text-ink-900"}`}>
        {label}
        {note !== undefined ? (
          <span className="ml-2 text-caption text-ink-400">{note}</span>
        ) : null}
      </dt>
      <dd
        className={`tnum whitespace-nowrap text-right ${
          emphasis ? "text-lead font-semibold text-ink-950" : "text-small text-ink-900"
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

export function PurchaseOrderTotals({
  totals,
  currency,
  ppnBps,
  printedTotals,
  sourceRevision,
  printedTotalsKnown = true,
}: PurchaseOrderTotalsProps) {
  const showRowDiscounts =
    totals !== null &&
    (totals.rowDiscountMinor === null || totals.rowDiscountMinor > 0);
  const showPpn = ppnBps > 0;
  const printedAvailable = printedTotalsAvailable(printedTotals);
  return (
    <Card className="p-4" data-tutorial="po-totals">
      <SectionHeading title="Totals" hint="Calculated from the entered lines" />
      {totals === null ? (
        <p
          role="status"
          className="mt-2 rounded-lg border border-dashed border-rule px-3 py-4 text-small text-ink-500"
        >
          Calculation pending. Fix the highlighted field to see the totals.
        </p>
      ) : (
        <dl className="mt-2 divide-y divide-rule">
          <Row label="Line totals" value={aggregateMoney(currency, totals.grossMinor)} />
          {showRowDiscounts ? (
            <Row
              label="Row discounts"
              muted
              value={aggregateMoney(currency, totals.rowDiscountMinor, true)}
            />
          ) : null}
          <Row label="Subtotal" value={signedMoney(currency, totals.subtotalMinor)} />
          {showPpn ? (
            <Row
              label={`PPN (${formatBps(ppnBps)})`}
              muted
              note="Charged on top"
              value={signedMoney(currency, totals.ppnMinor)}
            />
          ) : null}
          <Row
            label="Grand total"
            emphasis
            value={signedMoney(currency, totals.grandTotalMinor)}
          />
        </dl>
      )}

      <div className="mt-4 border-t border-rule pt-3">
        {!printedTotalsKnown ? (
          <>
            <p className="text-caption font-medium uppercase tracking-wide text-ink-500">
              Printed totals
            </p>
            <p className="mt-1 text-small text-ink-500">
              Available after a quotation revision is linked. This draft has no
              source document to compare against yet.
            </p>
          </>
        ) : (
          <>
            <p className="text-caption font-medium uppercase tracking-wide text-ink-500">
              Printed on quotation revision {sourceRevision}
            </p>
            {printedAvailable ? (
              <dl className="mt-1">
                <Row
                  label="Printed subtotal"
                  value={signedMoney(currency, printedTotals.subtotalMinor)}
                />
                {printedTotals.discountMinor > 0 ? (
                  <Row
                    label="Printed discount"
                    value={signedMoney(currency, -printedTotals.discountMinor)}
                  />
                ) : null}
                {printedTotals.ppnMinor > 0 ? (
                  <Row
                    label="Printed PPN"
                    value={signedMoney(currency, printedTotals.ppnMinor)}
                  />
                ) : null}
                <Row
                  label="Printed grand total"
                  value={signedMoney(currency, printedTotals.grandTotalMinor)}
                />
              </dl>
            ) : (
              <p className="mt-1 text-small text-ink-500">Printed totals unavailable.</p>
            )}
            <p className="mt-2 text-caption text-ink-400">
              Source-document evidence, kept as printed. Quotation values appear
              inline in the editor; Final Save confirms the entered values.
            </p>
          </>
        )}
      </div>
    </Card>
  );
}
