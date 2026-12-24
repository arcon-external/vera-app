// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  focusFirstInvalidField,
  marginPercentError,
  quantityError,
  unitPriceError,
} from "./invalidField";

describe("quantityError", () => {
  it("rejects a blank or zero quantity", () => {
    expect(quantityError("")).toBe("Enter a quantity greater than 0.");
    expect(quantityError("   ")).toBe("Enter a quantity greater than 0.");
    expect(quantityError("0")).toBe("Enter a quantity greater than 0.");
    expect(quantityError("0.0000")).toBe("Enter a quantity greater than 0.");
  });

  it("refuses more than four decimal places", () => {
    expect(quantityError("1.23456")).toBe("Use at most 4 decimal places.");
    expect(quantityError("2,12345")).toBe("Use at most 4 decimal places.");
  });

  it("accepts valid positive quantities up to 999,999,999.9999", () => {
    expect(quantityError("1")).toBeNull();
    expect(quantityError("2,5")).toBeNull();
    expect(quantityError("1.2345")).toBeNull();
    expect(quantityError("999999999.9999")).toBeNull();
  });

  it("refuses quantities above 999,999,999.9999", () => {
    expect(quantityError("1000000000")).toBe("Quantity is too large.");
    expect(quantityError("9999999999")).toBe("Quantity is too large.");
  });

  it("treats unparseable text as not a quantity", () => {
    expect(quantityError("abc")).toBe("Enter a quantity greater than 0.");
    expect(quantityError("-1")).toBe("Enter a quantity greater than 0.");
    expect(quantityError("1.2.3")).toBe("Enter a quantity greater than 0.");
  });
});

describe("unitPriceError", () => {
  it("rejects blank and unparseable prices", () => {
    expect(unitPriceError(null, "")).toBe("Enter a unit price.");
    expect(unitPriceError(null, "   ")).toBe("Enter a unit price.");
    expect(unitPriceError(null, "abc")).toBe("Enter a unit price.");
    expect(unitPriceError(null, "-5")).toBe("Enter a unit price.");
  });

  it("accepts zero and parsed safe integers", () => {
    expect(unitPriceError(0, "0")).toBeNull();
    expect(unitPriceError(12345, "123.45")).toBeNull();
    expect(unitPriceError(Number.MAX_SAFE_INTEGER, "9007199254740991")).toBeNull();
  });

  it("flags a price above Number.MAX_SAFE_INTEGER", () => {
    expect(unitPriceError(null, "99999999999999999")).toBe("Unit price is too large.");
    expect(unitPriceError(null, "9007199254740992")).toBe("Unit price is too large.");
    expect(
      unitPriceError(Number.MAX_SAFE_INTEGER + 1, "9007199254740992")
    ).toBe("Unit price is too large.");
  });
});

describe("marginPercentError", () => {
  it("treats blank as zero", () => {
    expect(marginPercentError("")).toBeNull();
    expect(marginPercentError("   ")).toBeNull();
  });

  it("accepts whole percentages up to 1000", () => {
    expect(marginPercentError("0")).toBeNull();
    expect(marginPercentError("10")).toBeNull();
    expect(marginPercentError("1000")).toBeNull();
  });

  it("refuses values above 1000", () => {
    expect(marginPercentError("1001")).toBe("Margin can be at most 1000%.");
  });

  it("refuses non-integer text", () => {
    expect(marginPercentError("10.5")).toBe("Margin must be a whole number.");
    expect(marginPercentError("-1")).toBe("Margin must be a whole number.");
    expect(marginPercentError("abc")).toBe("Margin must be a whole number.");
  });
});

describe("focusFirstInvalidField", () => {
  let originalMatchMedia: typeof window.matchMedia | undefined;
  let originalScrollIntoView: typeof Element.prototype.scrollIntoView;

  beforeEach(() => {
    originalMatchMedia = window.matchMedia;
    originalScrollIntoView = Element.prototype.scrollIntoView;
  });

  afterEach(() => {
    document.body.innerHTML = "";
    if (originalMatchMedia === undefined) {
      delete (window as unknown as { matchMedia?: unknown }).matchMedia;
    } else {
      window.matchMedia = originalMatchMedia;
    }
    Element.prototype.scrollIntoView = originalScrollIntoView;
  });

  function stubReducedMotion(reduce: boolean) {
    window.matchMedia = ((query: string) => ({
      matches: reduce && query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
  }

  it("scrolls and focuses the first invalid field in document order", () => {
    stubReducedMotion(false);
    document.body.innerHTML = `
      <div>
        <label data-invalid-field="Customer PO number">
          <input id="first" aria-label="Customer PO number" />
        </label>
        <label data-invalid-field="Business category">
          <input id="second" aria-label="Business category" />
        </label>
      </div>
    `;
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const first = document.getElementById("first") as HTMLInputElement;
    const second = document.getElementById("second") as HTMLInputElement;

    expect(focusFirstInvalidField()).toBe("Customer PO number");
    expect(scroll).toHaveBeenCalledWith({ block: "center", behavior: "smooth" });
    const scrolled = scroll.mock.instances[0] as HTMLElement;
    expect(scrolled.tagName).toBe("LABEL");
    expect(scrolled.getAttribute("data-invalid-field")).toBe("Customer PO number");
    expect(document.activeElement).toBe(first);
    expect(document.activeElement).not.toBe(second);
  });

  it("uses auto scrolling when reduced motion is preferred", () => {
    stubReducedMotion(true);
    document.body.innerHTML = `<button data-invalid-field="Category">Pick</button>`;
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;

    expect(focusFirstInvalidField()).toBe("Category");
    expect(scroll).toHaveBeenCalledWith({ block: "center", behavior: "auto" });
    expect(document.activeElement).toBe(document.querySelector("button"));
  });

  it("scopes the search to the given root and returns null when none exist", () => {
    stubReducedMotion(false);
    document.body.innerHTML = `
      <div id="outside"><input data-invalid-field="Outside" /></div>
      <div id="inside"><textarea data-invalid-field="Notes"></textarea></div>
    `;
    Element.prototype.scrollIntoView = vi.fn();
    const inside = document.getElementById("inside") as HTMLElement;

    expect(focusFirstInvalidField(inside)).toBe("Notes");
    expect(document.activeElement).toBe(document.querySelector("textarea"));

    inside.innerHTML = "";
    expect(focusFirstInvalidField(inside)).toBeNull();
  });
});
