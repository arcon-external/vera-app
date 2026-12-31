package backend

import (
	"testing"

	"vera-app/backend/auth"
)

func TestRowDiscountTotalMatchesTheReportShape(t *testing.T) {
	items := mustBuildItems(t, []QuotationItemInput{
		{Description: "Main switchboard", Qty: 1, UoM: "Lot", UnitPrice: 3000000,
			MarginEnabled: true, MarginPercent: 20},
		{Description: "Cable tray run", Qty: 1, UoM: "LS", UnitPrice: 1000000,
			DiscountEnabled: true, DiscountPercent: 50},
		{Description: "Trauma system", ShowSubPrices: true, Qty: 1, UoM: "Lot",
			SubItems: []QuotationSubItemInput{
				{Description: "Panel beds", Qty: 1, UoM: "Pc", UnitCost: 2000000,
					MarginEnabled: true, MarginPercent: 20},
				{Description: "Monitor arms", Qty: 1, UoM: "LS", UnitCost: 1200000,
					DiscountEnabled: true, DiscountPercent: 10},
			}},
	}, "IDR")

	if len(items) != 3 {
		t.Fatalf("buildItems returned %d items; want 3", len(items))
	}

	rowDiscount := items[1].DiscountAmount
	partDiscount := items[2].SubItems[1].DiscountAmount
	if rowDiscount != 500000 {
		t.Fatalf("item 2 discount = %d; want 500000 (1.000.000 at 50%% off)", rowDiscount)
	}
	if partDiscount != 120000 {
		t.Fatalf("part 3.2 discount = %d; want 120000 (1.200.000 at 10%% off)", partDiscount)
	}

	if parent := items[2].DiscountAmount; parent != partDiscount {
		t.Fatalf("package parent rollup = %d; want %d (the single discounted part)",
			parent, partDiscount)
	}

	pricing := buildPricing(items, 0, 0, 0)

	wantTotal := rowDiscount + partDiscount
	if wantTotal != 620000 {
		t.Fatalf("the report's arithmetic moved: leaves sum to %d; want 620000", wantTotal)
	}
	if pricing.RowDiscountTotal != wantTotal {
		t.Errorf("RowDiscountTotal = %d; want %d (the sum of every row's own discount)",
			pricing.RowDiscountTotal, wantTotal)
	}

	if pricing.MarginalizedDiscount != 0 {
		t.Errorf("MarginalizedDiscount = %d; want 0 (no whole-quotation discount here)",
			pricing.MarginalizedDiscount)
	}
}

func TestRowDiscountTotalIsLeafAwareAcrossShapes(t *testing.T) {
	twoPartPackage := func(showSubPrices bool) QuotationItemInput {
		return QuotationItemInput{
			Description: "Package", ShowSubPrices: showSubPrices, Qty: 1, UoM: "Lot",
			SubItems: []QuotationSubItemInput{
				{Description: "part a", Qty: 1, UoM: "Pc", UnitCost: 100000,
					DiscountEnabled: true, DiscountPercent: 10},
				{Description: "part b", Qty: 1, UoM: "Pc", UnitCost: 200000,
					DiscountEnabled: true, DiscountPercent: 5},
			},
		}
	}

	cases := []struct {
		name  string
		items []QuotationItemInput
		want  uint64
	}{
		{
			name:  "a plain row carries its own discount",
			items: []QuotationItemInput{{Description: "row", Qty: 1, UoM: "LS", UnitPrice: 800000, DiscountEnabled: true, DiscountPercent: 25}},
			want:  200000,
		},
		{
			name:  "a priced package counts its parts once",
			items: []QuotationItemInput{twoPartPackage(true)},
			want:  20000,
		},
		{
			name:  "a scope package counts its parts once",
			items: []QuotationItemInput{twoPartPackage(false)},
			want:  20000,
		},
		{
			name: "a package and a plain row add their separate discounts",
			items: []QuotationItemInput{
				twoPartPackage(true),
				{Description: "row", Qty: 1, UoM: "LS", UnitPrice: 800000, DiscountEnabled: true, DiscountPercent: 25},
			},
			want: 220000,
		},
		{
			name: "undiscounted rows add nothing",
			items: []QuotationItemInput{
				{Description: "plain", Qty: 1, UoM: "Lot", UnitPrice: 1000000, MarginEnabled: true, MarginPercent: 10},
				{Description: "package", ShowSubPrices: true, Qty: 1, UoM: "Lot", SubItems: []QuotationSubItemInput{
					{Description: "part", Qty: 1, UoM: "Pc", UnitCost: 500000, MarginEnabled: true, MarginPercent: 10},
				}},
			},
			want: 0,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			pricing := buildPricing(mustBuildItems(t, tc.items, "IDR"), 0, 0, 0)
			if pricing.RowDiscountTotal != tc.want {
				t.Errorf("RowDiscountTotal = %d; want %d", pricing.RowDiscountTotal, tc.want)
			}
		})
	}
}

func TestRowDiscountTotalDoesNotDoubleCountPackageRollups(t *testing.T) {
	items := mustBuildItems(t, []QuotationItemInput{{
		Description: "Package", ShowSubPrices: true, Qty: 1, UoM: "Lot",
		SubItems: []QuotationSubItemInput{
			{Description: "part a", Qty: 1, UoM: "Pc", UnitCost: 1000000, DiscountEnabled: true, DiscountPercent: 10},
			{Description: "part b", Qty: 1, UoM: "Pc", UnitCost: 500000, DiscountEnabled: true, DiscountPercent: 20},
		},
	}}, "IDR")

	if len(items) != 1 || len(items[0].SubItems) != 2 {
		t.Fatalf("buildItems did not produce the expected package: %+v", items)
	}
	parentRollup := items[0].DiscountAmount
	partsSum := items[0].SubItems[0].DiscountAmount + items[0].SubItems[1].DiscountAmount

	if parentRollup != partsSum {
		t.Fatalf("the package parent carries %d but its parts sum to %d; the "+
			"rollup assumption behind the leaf-aware total no longer holds",
			parentRollup, partsSum)
	}

	pricing := buildPricing(items, 0, 0, 0)

	if pricing.RowDiscountTotal != partsSum {
		t.Errorf("RowDiscountTotal = %d; want %d (the parts, counted once)",
			pricing.RowDiscountTotal, partsSum)
	}
	if pricing.RowDiscountTotal == parentRollup+partsSum {
		t.Errorf("RowDiscountTotal = %d, which is the parent rollup (%d) plus the "+
			"parts (%d): the package was counted twice",
			pricing.RowDiscountTotal, parentRollup, partsSum)
	}
}

func TestInternalBreakdownReportsRowDiscountTotal(t *testing.T) {
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	if err := q.Prepare(QuotationInput{
		CustomerID: 2,
		Items: []QuotationItemInput{
			{Description: "Discounted row", Qty: 1, UoM: "LS", UnitPrice: 1000000, DiscountEnabled: true, DiscountPercent: 50},
			{Description: "Priced package", ShowSubPrices: true, Qty: 1, UoM: "Lot", SubItems: []QuotationSubItemInput{
				{Description: "Discounted part", Qty: 1, UoM: "LS", UnitCost: 1200000, DiscountEnabled: true, DiscountPercent: 10},
			}},
		},
		Subject:       "Test",
		RecipientName: "Test",
		Validity:      30,
		PaymentTerm:   30,
		LeadTimeDays:  30,
		Incoterm:      "EXW",
	}); err != nil {
		t.Fatalf("Prepare: %v", err)
	}

	if q.Data.RowDiscountTotal != 620000 {
		t.Errorf("q.Data.RowDiscountTotal = %d; want 620000", q.Data.RowDiscountTotal)
	}

	bd, err := q.GetInternalBreakdown()
	if err != nil {
		t.Fatalf("GetInternalBreakdown failed: %v", err)
	}
	if bd.RowDiscountTotal != 620000 {
		t.Errorf("InternalBreakdown.RowDiscountTotal = %d; want 620000", bd.RowDiscountTotal)
	}
	if bd.DisplayRowDiscountTotal != "620.000" {
		t.Errorf("InternalBreakdown.DisplayRowDiscountTotal = %q; want \"620.000\"",
			bd.DisplayRowDiscountTotal)
	}
}
