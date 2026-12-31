package backend

import (
	"context"
	"strings"
	"testing"

	"vera-app/backend/auth"
	"vera-app/backend/store"
)

func TestPackageDiscountPercent(t *testing.T) {
	cases := []struct {
		name        string
		listSum     uint64
		discountSum uint64
		want        uint16
	}{
		{"exact rate", 2_000_000, 100_000, 5},
		{"reporter figures truncate to ten", 52_100_000, 5_720_000, 10},
		{"fraction truncates", 370_000, 11_000, 2},
		{"no discount is zero", 1_000_000, 0, 0},
		{"zero list sum cannot divide by zero", 0, 0, 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := packageDiscountPercent(tc.listSum, tc.discountSum); got != tc.want {
				t.Errorf("packageDiscountPercent(%d, %d) = %d; want %d",
					tc.listSum, tc.discountSum, got, tc.want)
			}
		})
	}
}

func TestPackageRollupDerivesDiscountFields(t *testing.T) {
	items := mustBuildItems(t, []QuotationItemInput{{
		Description:     "discounted package",
		UoM:             "Lot",
		Qty:             1,
		DiscountEnabled: true,
		DiscountPercent: 25,
		SubItems: []QuotationSubItemInput{
			{Description: "part a", UoM: "Pc", Qty: 1, UnitCost: 1_000_000,
				DiscountEnabled: true, DiscountPercent: 10},
			{Description: "part b", UoM: "Pc", Qty: 2, UnitCost: 500_000},
		},
	}, {
		Description: "plain package",
		UoM:         "Lot",
		Qty:         1,
		SubItems: []QuotationSubItemInput{
			{Description: "scope", UoM: "Pc", Qty: 1, UnitCost: 300_000},
		},
	}}, "IDR")

	discounted := items[0]
	if discounted.ListTotal != 2_000_000 || discounted.Total != 1_900_000 {
		t.Errorf("package money = %d/%d; want 2000000/1900000",
			discounted.ListTotal, discounted.Total)
	}
	if discounted.DiscountAmount != 100_000 {
		t.Errorf("package discount amount = %d; want 100000", discounted.DiscountAmount)
	}
	if !discounted.DiscountEnabled || discounted.DiscountPercent != 5 {
		t.Errorf("package discount = enabled %v at %d%%; want enabled at 5%%",
			discounted.DiscountEnabled, discounted.DiscountPercent)
	}
	if discounted.DiscountPercent == 25 {
		t.Error("package kept the parent input's 25%; the rate must be derived from the parts")
	}

	plain := items[1]
	if plain.DiscountEnabled || plain.DiscountPercent != 0 || plain.DiscountAmount != 0 {
		t.Errorf("undiscounted package discount = enabled %v at %d%% amount %d; want disabled at 0%% amount 0",
			plain.DiscountEnabled, plain.DiscountPercent, plain.DiscountAmount)
	}

	for i, item := range items {
		if item.MarginPercent != 0 || item.MarginEnabled {
			t.Errorf("item %d package margin = enabled %v at %d%%; want disabled at 0%%",
				i+1, item.MarginEnabled, item.MarginPercent)
		}
	}
}

func preparePackageDiscountFixture(t *testing.T) *Quotation {
	t.Helper()
	t.Setenv("VERA_NO_KEYRING", "1")
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup failed: %v", err)
	}
	if err := q.Prepare(QuotationInput{
		Subject: "package discount", RecipientName: "x", CustomerID: 2, Incoterm: "DAP",
		Validity: 30, PaymentTerm: 30, LeadTimeDays: 30,
		TaxZone: TaxZoneFTZ, TaxType: TaxTypeGoods,
		Items: []QuotationItemInput{
			{Description: "discounted package", UoM: "Lot", Qty: 1, ShowSubPrices: false,
				SubItems: []QuotationSubItemInput{
					{Description: "part a", UoM: "Pc", Qty: 1, UnitCost: 1_000_000,
						DiscountEnabled: true, DiscountPercent: 10},
					{Description: "part b", UoM: "Pc", Qty: 2, UnitCost: 500_000},
				}},
			{Description: "plain package", UoM: "Lot", Qty: 1, ShowSubPrices: false,
				SubItems: []QuotationSubItemInput{
					{Description: "scope", UoM: "Pc", Qty: 1, UnitCost: 300_000},
				}},
			{Description: "plain line", UoM: "Pc", Qty: 3, UnitPrice: 50_000},
		},
	}); err != nil {
		t.Fatalf("Prepare: %v", err)
	}
	return q
}

func TestPackageDiscountPrintsDerivedRate(t *testing.T) {
	q := preparePackageDiscountFixture(t)

	page, err := q.GetQuotationPreviewHTML()
	if err != nil {
		t.Fatalf("preview: %v", err)
	}
	assertPriceRow(t, page, "2.000.000", "1.900.000", "1.900.000")
	assertPriceRow(t, page, "300.000", "300.000", "300.000")
	assertPriceRow(t, page, "50.000", "50.000", "150.000")
	if strings.Contains(page, "<div class=\"after-pct\">") {
		t.Error("em-dash second line still printed on the customer document; every row must state a percentage")
	}

	in, err := q.renderInput()
	if err != nil {
		t.Fatalf("renderInput: %v", err)
	}
	if got := in.Items[0]; got.UnitPrice != "2.000.000" || got.Disc != "1.900.000" || got.Total != "1.900.000" {
		t.Errorf("package renderer input = %q/%q/%q; want 2.000.000/1.900.000/1.900.000",
			got.UnitPrice, got.Disc, got.Total)
	}
	if got := in.Items[1].Disc; got != "300.000" {
		t.Errorf("undiscounted package renderer input = %q; want 300.000", got)
	}
	if got := in.Items[2].Disc; got != "50.000" {
		t.Errorf("plain renderer input = %q; want 50.000", got)
	}
}

func TestZeroListPackageCannotDivideByZero(t *testing.T) {
	t.Setenv("VERA_NO_KEYRING", "1")
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup failed: %v", err)
	}
	if err := q.Prepare(QuotationInput{
		Subject: "zero list", RecipientName: "x", CustomerID: 2, Incoterm: "DAP",
		Validity: 30, PaymentTerm: 30, LeadTimeDays: 30,
		TaxZone: TaxZoneFTZ, TaxType: TaxTypeGoods,
		Items: []QuotationItemInput{
			{Description: "free package", UoM: "Lot", Qty: 1, ShowSubPrices: false,
				SubItems: []QuotationSubItemInput{
					{Description: "pro-bono part", UoM: "Pc", Qty: 1, UnitCost: 0},
				}},
		},
	}); err != nil {
		t.Fatalf("Prepare: %v", err)
	}
	item := q.Data.Items[0]
	if item.ListTotal != 0 || item.Total != 0 {
		t.Errorf("zero-list package money = %d/%d; want 0/0", item.ListTotal, item.Total)
	}
	if item.DiscountEnabled || item.DiscountPercent != 0 {
		t.Errorf("zero-list package discount = enabled %v at %d%%; want disabled at 0%%",
			item.DiscountEnabled, item.DiscountPercent)
	}
}

func oldPackageEvidence() store.RevisionEvidence {
	return store.RevisionEvidence{
		QuoteNumber:   "1502260001",
		RecipientName: "x", RecipientCompany: "y", RecipientAddress: "z",
		Subject: "s", Incoterm: "DAP",
		IssuerName: "PT Arcon Penta Persada",
		Items: []store.EvidenceItem{{
			Description: "package priced", Qty: 1, UoM: "Lot",
			UnitPrice: 359000, Total: 359000,
			DiscountPercent: 0,
			Subs: []store.EvidenceSub{
				{Description: "part a", Qty: 1, UoM: "Pc", UnitPrice: 209000, Total: 209000, DiscountPercent: 5},
				{Description: "part b", Qty: 2, UoM: "Pc", UnitPrice: 75000, Total: 150000},
			},
		}},
	}
}

func TestOldPackageRevisionStillVerifies(t *testing.T) {
	key := testPrivateKey()
	signer := NewSigner(key)

	old := oldPackageEvidence()
	mapped := SignableFromEvidence(old)
	if strings.Contains(string(CanonicalRevision(mapped)), "item_1_discount_percent") {
		t.Fatalf("an old stored 0 emitted a per-row discount field:\n%s", CanonicalRevision(mapped))
	}
	signature, _ := signer.SignRevision(mapped)

	if !VerifyRevision(signer.publicKey, SignableFromEvidence(old), signature) {
		t.Error("a revision stored before #383 no longer verifies; old printed codes must keep verifying")
	}

	q := prepareRowPriceFixture(t)
	current := SignableFromData(q.Data)
	if !strings.Contains(string(CanonicalRevision(current)), "item_3_discount_percent: 2") {
		t.Errorf("the derived package rate is not signed:\n%s", CanonicalRevision(current))
	}
}
