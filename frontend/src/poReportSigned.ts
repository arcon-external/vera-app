import type { CurrencyInfo } from "./format";
import { formatFulfillmentLoss, formatFulfillmentMoney } from "./poFulfillment";
import { formatReportBps } from "./poReportPage";

export function reportMoney(entry: CurrencyInfo | null, minor: number): string {
  return minor < 0
    ? formatFulfillmentLoss(entry, minor)
    : formatFulfillmentMoney(entry, minor);
}

export function reportBps(value: number | null | undefined): string {
  if (typeof value === "number" && Number.isFinite(value) && value < 0) {
    return `−${formatReportBps(-value)}`;
  }
  return formatReportBps(value);
}

export function ratioBps(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) return null;
  if (denominator <= 0) return null;
  const n = BigInt(Math.trunc(numerator)) * 10000n;
  const d = BigInt(Math.trunc(denominator));
  const quotient = n / d;
  const remainder = n % d;
  const twice = (remainder < 0n ? -remainder : remainder) * 2n;
  if (twice < d) return Number(quotient);
  return Number(quotient + (n < 0n ? -1n : 1n));
}
