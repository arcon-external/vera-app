import type {
  PurchaseOrderPrintedTotals,
  PurchaseOrderTotals as PurchaseOrderTotalsValue,
} from "../purchaseOrder";
import type { CurrencyInfo } from "../format";
import { formatMoney } from "../format";
import { formatFulfillmentLoss } from "../poFulfillment";
import { Card, SectionHeading } from "./ui";

// Issue #470: the explained calculation, shown as stages rather than a single
// number. Every figure is customer-facing: line gross, row discounts, the PPN
// that will be printed on top, and the grand total. The source quotation's
// printed figures sit in their own group, because Vera's arithmetic must never
// replace the evidence it is checked against (parent story 45).
//
// The whole-PO discount and the signed adjustment were retired in #573; they
// appear nowhere in this panel.
//
// Internal cost, margin, PPH23 and profit are absent by construction: the
// calculation that feeds this component carries no such field.

export interface PurchaseOrderTotalsProps {
  /** `null` while any input cannot be parsed; the panel then says pending. */
  totals: PurchaseOrderTotalsValue | null;
  currency: CurrencyInfo;
  ppnBps: number;
  printedTotals: PurchaseOrderPrintedTotals;
  sourceRevision: number;
  /** False for a never-linked draft: there is no printed source document yet. */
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

/**
 * A display-only aggregate, or an explicit statement that it cannot be named
 * exactly. The sum of two valid line grosses can exceed 2^53-1 even when every
 * line, the subtotal and the grand total are exact; that aggregate is never
 * stored or sent, so it must not refuse the order, and it must not print a
 * rounded number either.
 */
function aggregateMoney(
  currency: CurrencyInfo,
  minor: number | null,
  negative = false
): string {
  if (minor === null) return "Above the exact display range";
  if (negative) return lossMoney(currency, minor);
  return signedMoney(currency, minor);
}

/**
 * A deduction shown with Reports' true-minus precedence (`−Rp3.500.000`),
 * reusing the Fulfillment report's `formatFulfillmentLoss`. No new minus
 * formatter is introduced; only the sign placement differs from formatMoney.
 */
function lossMoney(currency: CurrencyInfo, minor: number): string {
  if (minor === 0 || !Number.isFinite(minor)) {
    return formatMoney(currency, 0);
  }
  return formatFulfillmentLoss(currency, minor);
}

/** Every signed line: a negative value uses the same `−` sign. */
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
