import { describe, expect, it } from "vitest";
import type { CurrencyInfo } from "./format";
import { reportBps, reportMoney } from "./poReportSigned";

const idr: CurrencyInfo = {
  code: "IDR",
  exponent: 0,
  symbol: "Rp",
  position: "before",
  groupSep: ".",
  decimalSep: ",",
  symbolSpaced: false,
};

describe("true minus in Reports tables", () => {
  it("prints a negative money figure with a leading true minus", () => {
    expect(reportMoney(idr, -30000000)).toBe("−Rp30.000.000");
  });
  it("leaves positive, zero and unknown money alone", () => {
    expect(reportMoney(idr, 5000)).toBe("Rp5.000");
    expect(reportMoney(idr, 0)).toBe("Rp0");
    expect(reportMoney(null, 5)).toBe("-");
  });
  it("prints a negative percentage with a true minus", () => {
    expect(reportBps(-2000)).toBe("−20.00%");
    expect(reportBps(1234)).toBe("12.34%");
    expect(reportBps(null)).toBe("-");
  });
});
