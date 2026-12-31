import type { currency } from "@backend/models";

export const MAX_MARGIN_PERCENT = 1000;

export const MAX_DISCOUNT_PERCENT = 100;

export function parseIntOrZero(value: string): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

export type CurrencyInfo = currency.CurrencyInfo;

function displayFields(entry: CurrencyInfo): {
  exponent: number;
  groupSep: string;
  decimalSep: string;
} {
  const exponent =
    Number.isFinite(entry.exponent) && entry.exponent > 0
      ? Math.trunc(entry.exponent)
      : 0;
  if (!entry.groupSep || !entry.decimalSep || entry.groupSep === entry.decimalSep) {
    return { exponent, groupSep: ".", decimalSep: "," };
  }
  return { exponent, groupSep: entry.groupSep, decimalSep: entry.decimalSep };
}

function pow10(exp: number): number {
  let multiplier = 1;
  for (let i = 0; i < exp; i++) multiplier *= 10;
  return multiplier;
}

function groupThousands(digits: string, sep: string): string {
  if (digits.length <= 3) return digits;
  const parts: string[] = [];
  let rest = digits;
  while (rest.length > 3) {
    parts.unshift(rest.slice(-3));
    rest = rest.slice(0, -3);
  }
  parts.unshift(rest);
  return parts.join(sep);
}

export function formatMoney(entry: CurrencyInfo, minor: number): string {
  const { exponent, groupSep, decimalSep } = displayFields(entry);
  let amount = Number.isFinite(minor) ? Math.trunc(minor) : 0;
  const negative = amount < 0;
  if (negative) amount = -amount;
  let bare: string;
  if (exponent === 0) {
    bare = groupThousands(String(amount), groupSep);
  } else {
    const divisor = pow10(exponent);
    const major = Math.trunc(amount / divisor);
    let fraction = String(amount % divisor);
    while (fraction.length < exponent) fraction = "0" + fraction;
    bare = groupThousands(String(major), groupSep) + decimalSep + fraction;
  }
  if (negative) bare = "-" + bare;
  if (entry.position === "after") {
    return bare + (entry.symbolSpaced ? " " : "") + entry.symbol;
  }
  return entry.symbol + (entry.symbolSpaced ? " " : "") + bare;
}

export function decorateMoney(entry: CurrencyInfo, bare: string): string {
  if (entry.position === "after") {
    return bare + (entry.symbolSpaced ? " " : "") + entry.symbol;
  }
  return entry.symbol + (entry.symbolSpaced ? " " : "") + bare;
}

export function parseMoneyInput(entry: CurrencyInfo, raw: string): number {
  const parsed = tryParseMinor(entry, raw);
  return parsed === null ? 0 : parsed;
}

export function tryParseMoneyInput(entry: CurrencyInfo, raw: string): number | null {
  return tryParseMinor(entry, raw);
}

function tryParseMinor(entry: CurrencyInfo, raw: string): number | null {
  const { exponent, groupSep, decimalSep } = displayFields(entry);
  let text = raw.replace(/\u00a0/g, " ").trim();
  if (text === "") return null;
  if (entry.symbol !== "") {
    text = text.split(entry.symbol).join("").replace(/\u00a0/g, " ").trim();
  }
  let negative = false;
  if (text.startsWith("-")) {
    negative = true;
    text = text.slice(1).trim();
  }
  if (text === "") return null;

  let intPart = text;
  let fracPart = "";
  if (exponent > 0) {
    const i = text.lastIndexOf(decimalSep);
    if (i >= 0) {
      intPart = text.slice(0, i);
      fracPart = text.slice(i + decimalSep.length);
    }
  } else if (decimalSep !== groupSep && text.includes(decimalSep)) {
    return null;
  }
  if (fracPart.includes(groupSep) || intPart.includes(decimalSep)) return null;
  if (fracPart.length > exponent) return null;
  while (fracPart.length < exponent) fracPart += "0";

  let digits = intPart;
  if (groupSep !== "" && intPart.includes(groupSep)) {
    const groups = intPart.split(groupSep);
    if (groups[0].length < 1 || groups[0].length > 3) return null;
    for (const group of groups.slice(1)) {
      if (group.length !== 3) return null;
    }
    digits = groups.join("");
  }
  if (digits === "") return null;
  if (!/^[0-9]+$/.test(digits + fracPart)) return null;
  const major = Number(digits);
  const fraction = fracPart === "" ? 0 : Number(fracPart);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(fraction)) return null;
  const minor = major * pow10(exponent) + fraction;
  if (!Number.isSafeInteger(minor)) return null;
  if (negative && minor !== 0) return -minor;
  return minor;
}

export function formatMoneyInput(entry: CurrencyInfo, raw: string): string {
  if (raw === "") return "";
  const { groupSep, decimalSep } = displayFields(entry);
  const body = raw.replace(/\u00a0/g, " ").trim();
  const stripped =
    entry.symbol !== ""
      ? body.split(entry.symbol).join("").replace(/\u00a0/g, " ").trim()
      : body;
  if (stripped.includes(decimalSep) || stripped.includes(groupSep)) {
    const parsed = tryParseMinor(entry, raw);
    if (parsed !== null) return formatMoney(entry, parsed);
    return formatMoney(entry, parseIntOrZero(stripped));
  }
  const negative = stripped.startsWith("-");
  const digits = stripped.replace(/[^0-9]/g, "");
  if (digits === "") return formatMoney(entry, 0);
  return formatMoney(entry, (negative ? -1 : 1) * parseIntOrZero(digits));
}

export function applyMargin(cost: number, percent: number, enabled: boolean): number {
  if (!enabled) return cost;
  return cost + Math.trunc((cost * percent) / 100);
}

export function applyDiscount(price: number, percent: number, enabled: boolean): number {
  if (!enabled) return price;
  return price - Math.trunc((price * percent) / 100);
}

export function blendedMargin(
  totalCost: number,
  totalSell: number
): { percent: number; approx: boolean } {
  if (totalCost <= 0) return { percent: 0, approx: false };
  const numerator = (totalSell - totalCost) * 100;
  const approx = numerator % totalCost !== 0;
  const percent = Math.floor((2 * numerator + totalCost) / (2 * totalCost));
  return { percent, approx };
}
