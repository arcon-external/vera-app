// rc3 C8: field-level invalid helpers shared by the PO editor and quotation
// form.
//
// The inputs themselves strip disallowed characters on every keystroke; these
// functions are the blur / Final Save validation layer. They return a short
// human message or null, and never rewrite the text the user typed: a price or
// quantity is refused, never silently clamped.

import { MAX_MARGIN_PERCENT } from "./format";
import { QUANTITY_SCALE, parseQuantityScaled } from "./poAggregate";

/** 999,999,999.9999 in 10^4-scaled minor units. */
const MAX_QUANTITY_SCALED = 9_999_999_999_999n;

const CONTROL_SELECTOR =
  "input, textarea, select, button, [tabindex], a[href]";

/** Scrolls the first element matching [data-invalid-field] (document order) into view
 *  (block: "center", smooth unless prefers-reduced-motion) and focuses its control. Returns its name or null. */
export function focusFirstInvalidField(root?: ParentNode): string | null {
  const scope = root ?? (typeof document !== "undefined" ? document : null);
  if (!scope) return null;
  const field = scope.querySelector<HTMLElement>("[data-invalid-field]");
  if (!field) return null;
  const control = field.matches(CONTROL_SELECTOR)
    ? field
    : field.querySelector<HTMLElement>(CONTROL_SELECTOR);
  const reduceMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (typeof field.scrollIntoView === "function") {
    field.scrollIntoView({
      block: "center",
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }
  const target = control ?? field;
  if (typeof target.focus === "function") target.focus();
  return field.getAttribute("data-invalid-field");
}

/** Field-level validation for PO numeric inputs; null = valid. */
export function quantityError(raw: string): string | null {
  const text = raw.trim();
  if (text === "") return "Enter a quantity greater than 0.";
  const match = /^(\d+)(?:[.,](\d+))?$/.exec(text);
  if (!match) return "Enter a quantity greater than 0.";
  const fraction = match[2] ?? "";
  if (fraction.length > 4) return "Use at most 4 decimal places.";
  const scaled =
    BigInt(match[1]) * BigInt(QUANTITY_SCALE) +
    BigInt(fraction.padEnd(4, "0"));
  if (scaled > MAX_QUANTITY_SCALED) return "Quantity is too large.";
  if (scaled <= 0n) return "Enter a quantity greater than 0.";
  if (parseQuantityScaled(text) === null) {
    return "Enter a quantity greater than 0.";
  }
  return null;
}

/** Field-level validation for PO numeric inputs; null = valid. */
export function unitPriceError(
  minor: number | null,
  raw: string
): string | null {
  const text = raw.trim();
  if (text === "") return "Enter a unit price.";
  if (minor !== null) {
    if (!Number.isFinite(minor) || minor < 0) return "Enter a unit price.";
    if (!Number.isSafeInteger(minor) || minor > Number.MAX_SAFE_INTEGER) {
      return "Unit price is too large.";
    }
    return null;
  }
  // A null parse can be either unparseable text or an overflowing number.
  // Both arrive here as null; the digits tell them apart without guessing the
  // currency's separators.
  if (text !== "" && /^[^\p{L}]+$/u.test(text)) {
    const digits = text.replace(/\D/g, "").replace(/^0+/, "");
    if (
      digits.length > 16 ||
      (digits.length === 16 && digits > String(Number.MAX_SAFE_INTEGER))
    ) {
      return "Unit price is too large.";
    }
  }
  return "Enter a unit price.";
}

/** Field-level validation for the quotation margin input; null = valid. */
export function marginPercentError(raw: string): string | null {
  const text = raw.trim();
  if (text === "") return null;
  if (!/^\d+$/.test(text)) return "Margin must be a whole number.";
  if (Number(text) > MAX_MARGIN_PERCENT) {
    return "Margin can be at most 1000%.";
  }
  return null;
}
