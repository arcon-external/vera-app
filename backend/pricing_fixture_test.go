package backend

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

type fixtureLine struct {
	Cost            uint64        `json:"cost"`
	Qty             uint32        `json:"qty"`
	MarginEnabled   bool          `json:"marginEnabled"`
	MarginPercent   uint16        `json:"marginPercent"`
	DiscountEnabled bool          `json:"discountEnabled"`
	DiscountPercent uint16        `json:"discountPercent"`
	SubItems        []fixtureLine `json:"subItems"`
}

type fixtureCase struct {
	Name                   string           `json:"name"`
	Why                    string           `json:"why"`
	Lines                  []fixtureLine    `json:"lines"`
	OverallDiscountPercent uint8            `json:"overallDiscountPercent"`
	TaxZone                string           `json:"taxZone"`
	TaxType                string           `json:"taxType"`
	ServiceCategory        string           `json:"serviceCategory"`
	Want                   map[string]int64 `json:"want"`
}

func pricingFixture(t *testing.T) []fixtureCase {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join("testdata", "pricing_cases.json"))
	if err != nil {
		t.Fatalf("read the shared pricing fixture: %v", err)
	}
	var doc struct {
		Cases []fixtureCase `json:"cases"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatalf("parse the shared pricing fixture: %v", err)
	}
	if len(doc.Cases) == 0 {
		t.Fatal("the shared pricing fixture has no cases, so it proves nothing")
	}
	return doc.Cases
}

func (l fixtureLine) toInput() QuotationItemInput {
	in := QuotationItemInput{
		Description:     "line",
		UoM:             "Lot",
		Qty:             l.Qty,
		UnitPrice:       l.Cost,
		MarginEnabled:   l.MarginEnabled,
		MarginPercent:   l.MarginPercent,
		DiscountEnabled: l.DiscountEnabled,
		DiscountPercent: l.DiscountPercent,
	}
	for _, sub := range l.SubItems {
		in.SubItems = append(in.SubItems, QuotationSubItemInput{
			Description:     "part",
			UoM:             "Pc",
			Qty:             sub.Qty,
			UnitCost:        sub.Cost,
			MarginEnabled:   sub.MarginEnabled,
			MarginPercent:   sub.MarginPercent,
			DiscountEnabled: sub.DiscountEnabled,
			DiscountPercent: sub.DiscountPercent,
		})
	}
	return in
}

func actual(s PricingSummary) map[string]int64 {
	return map[string]int64{
		"costSubtotal":    int64(s.OriginalSubtotal),
		"sellSubtotal":    int64(s.MarginalizedSubtotal),
		"sellDiscount":    int64(s.MarginalizedDiscount),
		"sellGrand":       int64(s.MarginalizedGrand),
		"ppnAmount":       int64(s.PpnAmount),
		"customerGrand":   int64(s.CustomerGrandTotal),
		"taxAmount":       int64(s.TaxAmount),
		"grandAfterTax":   int64(s.MarginalizedGrandAfterTax),
		"profitBeforeTax": s.ProfitAmount,
		"netProfit":       s.NettProfit,
	}
}

func TestPricingMatchesTheSharedFixture(t *testing.T) {
	for _, tc := range pricingFixture(t) {
		t.Run(tc.Name, func(t *testing.T) {
			inputs := make([]QuotationItemInput, 0, len(tc.Lines))
			for _, line := range tc.Lines {
				inputs = append(inputs, line.toInput())
			}
			ppnBps, servicesBps, _, err := resolveTax(tc.TaxZone, tc.TaxType, tc.ServiceCategory)
			if err != nil {
				t.Fatalf("%s: resolveTax(%q, %q, %q): %v",
					tc.Why, tc.TaxZone, tc.TaxType, tc.ServiceCategory, err)
			}
			got := actual(buildPricing(mustBuildItems(t, inputs, "IDR"), tc.OverallDiscountPercent, ppnBps, servicesBps))

			for field, want := range tc.Want {
				gotValue, ok := got[field]
				if !ok {
					t.Fatalf("the fixture asserts %q, which this test does not read; "+
						"add it to actual() so the assertion is real", field)
				}
				if gotValue != want {
					t.Errorf("%s: %s = %d; want %d", tc.Why, field, gotValue, want)
				}
			}
		})
	}
}

func TestPricingFixtureCoversTheRulesThatWereWrong(t *testing.T) {
	cases := pricingFixture(t)

	wanted := map[string]string{
		"a row discounted below cost earns a negative margin":                                  "the signed-margin rule",
		"PPN is charged on top of the price for non-FTZ goods":                                 "PPN on top, never profit",
		"PPH23 is withheld on services, and is internal":                                       "PPH23 withheld, never printed",
		"FTZ goods carry no PPN and no PPH23, so nett equals the profit":                       "the no-tax baseline",
		"the whole-quotation discount applies to the summed subtotal, on top of row discounts": "discount ordering",
		"a split line prices through its parts, not itself":                                    "the sub-item rollup",
		"truncation lands in the same place on both sides":                                     "truncation, not rounding",
	}

	names := map[string]bool{}
	for _, c := range cases {
		names[c.Name] = true
	}
	for name, rule := range wanted {
		if !names[name] {
			t.Errorf("the fixture no longer covers %q, which pins %s", name, rule)
		}
	}
}

func TestNegativeMarginIsSigned(t *testing.T) {
	for _, tc := range pricingFixture(t) {
		summary := func() PricingSummary {
			inputs := make([]QuotationItemInput, 0, len(tc.Lines))
			for _, line := range tc.Lines {
				inputs = append(inputs, line.toInput())
			}
			ppnBps, servicesBps, _, err := resolveTax(tc.TaxZone, tc.TaxType, tc.ServiceCategory)
			if err != nil {
				t.Fatal(err)
			}
			return buildPricing(mustBuildItems(t, inputs, "IDR"), tc.OverallDiscountPercent, ppnBps, servicesBps)
		}()

		if summary.MarginalizedGrand < summary.OriginalGrand {
			if summary.ProfitAmount >= 0 {
				t.Errorf("%s: the customer pays less than the cost side, but profit is %d; "+
					"a loss must be negative", tc.Name, summary.ProfitAmount)
			}
		}
	}
}
