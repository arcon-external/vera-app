import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SummaryRail, computePricing, type PricedItem } from "./SummaryRail";

const LINE: PricedItem = {
  qty: "2",
  unitPrice: "1000",
  marginEnabled: false,
  marginPercent: "0",
  discountEnabled: false,
  discountPercent: "0",
};

describe("SummaryRail pricing", () => {
  it("prices the lines itself when no pricing is supplied", () => {
    const html = renderToString(
      <SummaryRail
        items={[LINE]}
        discountPercent={0}
        taxZone="FTZ"
        taxType="Goods"
        serviceCategory=""
      />
    );

    expect(html).toContain("Rp2.000");
  });

  it("renders the caller's pricing instead of computing a second one", () => {
    const supplied = {
      ...computePricing([], 0, "FTZ", "Goods", ""),
      costSubtotal: 777,
      sellSubtotal: 777,
      customerGrand: 777,
      grandAfterTax: 777,
      netProfit: 777,
      profitBeforeTax: 777,
    };
    const html = renderToString(
      <SummaryRail
        items={[{ ...LINE, qty: "1", unitPrice: "1000000" }]}
        discountPercent={0}
        taxZone="FTZ"
        taxType="Goods"
        serviceCategory=""
        pricing={supplied}
      />
    );

    expect(html).toContain("Rp777");
    expect(html).not.toContain("Rp1.000.000");
  });
});
