import { describe, expect, it } from "vitest";
import type { poreport } from "@backend/models";
import { monthRange } from "./home";
import { monthPulseFromReport } from "./homeSource";
import { purchaseOrderReportFixture, purchaseOrderReportMonthFixture } from "./poReportFixtures";

// Issue #741: the admin month card reads one report call. These pin which
// report field feeds which figure, against the shared report fixtures.

describe("monthPulseFromReport (issue #741)", () => {
  it("takes the month-to-date actual, the elapsed days and the server's remainder", () => {
    const report = purchaseOrderReportMonthFixture();
    const pulse = monthPulseFromReport(report as unknown as poreport.Report, monthRange("2026-11-19T10:00:00+07:00"));
    expect(pulse.amount).toBe(190_000_000);
    expect(pulse.poCount).toBe(12);
    expect(pulse.marginBps).toBe(2500);
    // 19 elapsed days of 30; the future days are not plotted as zeros.
    expect(pulse.daily).toHaveLength(19);
    expect(pulse.daily.reduce((sum, value) => sum + value, 0)).toBe(190_000_000);
    expect(pulse.daysInMonth).toBe(30);
    expect(pulse.remainder).toEqual({
      low: report.monthSummary!.projection.remainder!.low,
      base: report.monthSummary!.projection.remainder!.base,
      high: report.monthSummary!.projection.remainder!.high,
    });
    expect(pulse.unsold).toBe(report.pipeline.unsoldAmountMinor);
  });

  it("falls back to the report totals and no forecast when there is no month summary", () => {
    const report = purchaseOrderReportFixture();
    delete report.monthSummary;
    const pulse = monthPulseFromReport(report as unknown as poreport.Report, monthRange("2026-12-24T10:00:00+07:00"));
    expect(pulse.amount).toBe(report.totals.amountMinor);
    expect(pulse.remainder).toBeNull();
  });
});
