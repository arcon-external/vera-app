// Reports tables print a loss with a true minus before the symbol
// (`−Rp30.000.000`, `−20.00%`), the same sign the Totals and Fulfillment
// surfaces use. `formatMoney` and `formatReportBps` stay as they are (they feed
// Go parity and the KPI strip); the Reports tables call these instead.

import type { CurrencyInfo } from "./format";
import { formatFulfillmentLoss, formatFulfillmentMoney } from "./poFulfillment";
import { formatReportBps } from "./poReportPage";

/** Money for a Reports table cell: "-" without a currency, true minus when negative. */
export function reportMoney(entry: CurrencyInfo | null, minor: number): string {
  return minor < 0
    ? formatFulfillmentLoss(entry, minor)
    : formatFulfillmentMoney(entry, minor);
}

/** A basis-point ratio with a true minus; null/non-finite stays "-". */
export function reportBps(value: number | null | undefined): string {
  if (typeof value === "number" && Number.isFinite(value) && value < 0) {
    return `−${formatReportBps(-value)}`;
  }
  return formatReportBps(value);
}
