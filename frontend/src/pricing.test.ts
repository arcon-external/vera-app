import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { computePricing } from "./components/SummaryRail";
import type { PricedItem } from "./components/SummaryRail";
import type { EditorSubItem } from "./components/ItemEditor";
import { applyDiscount, applyMargin, MAX_DISCOUNT_PERCENT } from "./format";

interface FixtureLine {
  cost: number;
  qty: number;
  marginEnabled: boolean;
  marginPercent: number;
  discountEnabled: boolean;
  discountPercent: number;
  subItems?: FixtureLine[];
}

interface FixtureCase {
  name: string;
  why: string;
  lines: FixtureLine[];
  overallDiscountPercent: number;
  taxZone: string;
  taxType: string;
  serviceCategory: string;
  want: Record<string, number>;
}

const fixturePath = fileURLToPath(
  new URL("../../backend/testdata/pricing_cases.json", import.meta.url)
);
const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as { cases: FixtureCase[] };

function toSubItem(line: FixtureLine, index: number): EditorSubItem {
  return {
    id: index,
    no: index + 1,
    description: `part ${index}`,
    qty: String(line.qty),
    uom: "Pc",
    unitCost: String(line.cost),
    marginEnabled: line.marginEnabled,
    marginPercent: String(line.marginPercent),
    discountEnabled: line.discountEnabled,
    discountPercent: String(line.discountPercent),
    bullets: [],
  };
}

function toPricedItem(line: FixtureLine): PricedItem {
  return {
    qty: String(line.qty),
    unitPrice: String(line.cost),
    marginEnabled: line.marginEnabled,
    marginPercent: String(line.marginPercent),
    discountEnabled: line.discountEnabled,
    discountPercent: String(line.discountPercent),
    subItems: line.subItems?.map(toSubItem),
  };
}

describe("applyDiscount", () => {
  it("is off until it is switched on", () => {
    expect(applyDiscount(100000, 50, false)).toBe(100000);
  });

  it("truncates, exactly as the backend does", () => {
    expect(applyDiscount(100000, 33, true)).toBe(67000);
    expect(applyMargin(333, 50, true)).toBe(499);
  });
});

describe("computePricing matches the shared fixture", () => {
  it("the fixture is not empty", () => {
    expect(fixture.cases.length).toBeGreaterThan(0);
  });

  for (const testCase of fixture.cases) {
    it(testCase.name, () => {
      const priced = computePricing(
        testCase.lines.map(toPricedItem),
        testCase.overallDiscountPercent,
        testCase.taxZone,
        testCase.taxType,
        testCase.serviceCategory
      );

      for (const [field, want] of Object.entries(testCase.want)) {
        const got = (priced as unknown as Record<string, number>)[field];
        if (got === undefined) {
          throw new Error(
            `the fixture asserts ${field}, which computePricing does not return; ` +
              `the assertion is not real until it does`
          );
        }
        expect(got, `${testCase.why} (${field})`).toBe(want);
      }
    });
  }
});

describe("MAX_DISCOUNT_PERCENT", () => {
  it("allows a free line and nothing past it", () => {
    expect(MAX_DISCOUNT_PERCENT).toBe(100);
  });
});
