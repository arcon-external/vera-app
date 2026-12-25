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

/**
 * numerator/denominator in basis points, rounded half away from zero, matching
 * the Go report's `RatioBps`. A denominator that is not positive has no ratio:
 * null (shown "–"), never zero. BigInt keeps the x10000 exact.
 */
export function ratioBps(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) return null;
  if (denominator <= 0) return null;
  const n = BigInt(Math.trunc(numerator)) * 10000n;
  const d = BigInt(Math.trunc(denominator));
  const quotient = n / d; // truncates toward zero
  const remainder = n % d;
  const twice = (remainder < 0n ? -remainder : remainder) * 2n;
  if (twice < d) return Number(quotient);
  return Number(quotient + (n < 0n ? -1n : 1n));
}
