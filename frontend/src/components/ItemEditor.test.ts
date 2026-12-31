import type { CurrencyInfo } from "../format";
import { newSubItem, parseMoneyKeystroke } from "./ItemEditor";

const USD: CurrencyInfo = {
  code: "USD",
  exponent: 2,
  symbol: "$",
  position: "before",
  groupSep: ",",
  decimalSep: ".",
  symbolSpaced: false,
};

const IDR: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

const EUR: CurrencyInfo = {
  code: "EUR",
  exponent: 2,
  symbol: "€",
  position: "after",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: true,
};

describe("parseMoneyKeystroke", () => {
  it("keeps digit-by-digit entry in minor units (no 100x)", () => {
    expect(parseMoneyKeystroke(USD, "5")).toBe("5");
    expect(parseMoneyKeystroke(USD, "150000")).toBe("150000");
    expect(parseMoneyKeystroke(IDR, "15000000")).toBe("15000000");
  });

  it("leaves empty empty so untouched fields never read as zero", () => {
    expect(parseMoneyKeystroke(USD, "")).toBe("");
  });

  it("reads half-typed decimals with major-unit semantics", () => {
    expect(parseMoneyKeystroke(USD, "15.5")).toBe("1550");
    expect(parseMoneyKeystroke(USD, "15.")).toBe("1500");
    expect(parseMoneyKeystroke(EUR, "1,5")).toBe("150");
  });

  it("round-trips fed-back formatted output instead of zeroing it", () => {
    expect(parseMoneyKeystroke(USD, "$1,500.00")).toBe("150000");
    expect(parseMoneyKeystroke(IDR, "Rp15.000.000")).toBe("15000000");
    expect(parseMoneyKeystroke(EUR, "1.234,56 €")).toBe("123456");
  });

  it("reads pasted grouped figures with major-unit semantics", () => {
    expect(parseMoneyKeystroke(USD, "15,000")).toBe("1500000");
    expect(parseMoneyKeystroke(IDR, "15.000")).toBe("15000");
  });

  it("never silently zeroes: garbage falls back to its digits", () => {
    expect(parseMoneyKeystroke(USD, "15,00.00")).not.toBe("0");
    expect(parseMoneyKeystroke(USD, "abc")).toBe("");
  });

  it("stores a genuine zero as zero", () => {
    expect(parseMoneyKeystroke(USD, "0")).toBe("0");
    expect(parseMoneyKeystroke(USD, "0.00")).toBe("0");
    expect(parseMoneyKeystroke(IDR, "0")).toBe("0");
  });
});

describe("newSubItem default unit (#337)", () => {
  it("carries the canonical unit it is given", () => {
    expect(newSubItem(1, "scope line", "Pc").uom).toBe("Pc");
    expect(newSubItem(2, "", "m2").uom).toBe("m2");
  });

  it("defaults the unit to empty, ready to be filled from the served list", () => {
    const sub = newSubItem(3);
    expect(sub.uom).toBe("");
    expect(sub.qty).toBe("1");
    expect(sub.unitCost).toBe("");
  });
});
