import { describe, expect, it } from "vitest";
import type { CurrencyInfo } from "./format";
import { ratioBps, reportBps, reportMoney } from "./poReportSigned";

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

describe("ratioBps (#732 unsold margin %)", () => {
  it("matches the report's own arithmetic on the reviewer's figures", () => {
    expect(ratioBps(71_746_800, 634_246_800)).toBe(1131);
    expect(reportBps(ratioBps(71_746_800, 634_246_800))).toBe("11.31%");
  });
  it("has no ratio without a positive amount", () => {
    expect(ratioBps(0, 0)).toBeNull();
    expect(ratioBps(5, 0)).toBeNull();
    expect(ratioBps(5, -10)).toBeNull();
    expect(ratioBps(Number.NaN, 10)).toBeNull();
  });
  it("is zero for a zero margin and signed for a loss", () => {
    expect(ratioBps(0, 1000)).toBe(0);
    expect(ratioBps(-250, 1000)).toBe(-2500);
    expect(reportBps(ratioBps(-250, 1000))).toBe("−25.00%");
  });
  it("rounds half away from zero, both signs", () => {
    expect(ratioBps(1, 20000)).toBe(1); // 0.5 bp
    expect(ratioBps(-1, 20000)).toBe(-1);
    expect(ratioBps(1, 30000)).toBe(0); // 0.33 bp
    expect(ratioBps(2, 3)).toBe(6667);
  });
  it("stays exact where a plain float product would not", () => {
    expect(ratioBps(9_007_199_254_740_990, 9_007_199_254_740_991)).toBe(10000);
  });
});
