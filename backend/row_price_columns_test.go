package backend

import (
	"context"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"vera-app/backend/auth"
	"vera-app/backend/render/quotation"
)

func prepareRowPriceFixture(t *testing.T) *Quotation {
	t.Helper()
	t.Setenv("VERA_NO_KEYRING", "1")
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup failed: %v", err)
	}
	if err := q.Prepare(QuotationInput{
		Subject: "row prices", RecipientName: "x", CustomerID: 2, Incoterm: "DAP",
		Validity: 30, PaymentTerm: 30, LeadTimeDays: 30,
		TaxZone: TaxZoneFTZ, TaxType: TaxTypeGoods,
		Items: []QuotationItemInput{
			{Description: "Widget", UoM: "Lot", Qty: 2, UnitPrice: 100000,
				MarginEnabled: true, MarginPercent: 20,
				DiscountEnabled: true, DiscountPercent: 10},
			{Description: "plain line", UoM: "Pc", Qty: 3, UnitPrice: 50000},
			{Description: "package priced", UoM: "Lot", Qty: 1, ShowSubPrices: true,
				SubItems: []QuotationSubItemInput{
					{Description: "part a", UoM: "Pc", Qty: 1, UnitCost: 200000,
						MarginEnabled: true, MarginPercent: 10,
						DiscountEnabled: true, DiscountPercent: 5},
					{Description: "part b", UoM: "Pc", Qty: 2, UnitCost: 75000},
				}},
			{Description: "package scope", UoM: "Lot", Qty: 1, ShowSubPrices: false,
				SubItems: []QuotationSubItemInput{
					{Description: "scope a", UoM: "Pc", Qty: 1, UnitCost: 300000},
				}},
		},
	}); err != nil {
		t.Fatalf("Prepare: %v", err)
	}
	return q
}

func assertPriceRow(t *testing.T, page, list, net, total string) {
	t.Helper()
	block := regexp.MustCompile(
		`<td style="font-size: [0-9.]+px">` + regexp.QuoteMeta(list) + `</td>\s*` +
			`<td class="after" style="font-size: [0-9.]+px">` + regexp.QuoteMeta(net) + `</td>\s*` +
			`<td style="font-size: [0-9.]+px">` + regexp.QuoteMeta(total) + `</td>`)
	if !block.MatchString(page) {
		t.Errorf("no row prints %s / %s / %s as list / net / total", list, net, total)
	}
}

func TestItemTablePrintsListAndNetPrices(t *testing.T) {
	q := prepareRowPriceFixture(t)

	page, err := q.GetQuotationPreviewHTML()
	if err != nil {
		t.Fatalf("preview: %v", err)
	}

	assertPriceRow(t, page, "120.000", "108.000", "216.000")
	assertPriceRow(t, page, "50.000", "50.000", "150.000")
	assertPriceRow(t, page, "220.000", "209.000", "209.000")
	assertPriceRow(t, page, "75.000", "75.000", "150.000")
	assertPriceRow(t, page, "300.000", "300.000", "300.000")

	if !strings.Contains(page, "<th>After Disc. IDR</th>") {
		t.Error("After Disc. IDR header missing from the document")
	}
	if strings.Contains(page, ">Disc.<") {
		t.Error("old Disc. header still printed on the customer document")
	}
	if strings.Contains(page, "after-pct") {
		t.Error("the removed discount-percentage line still renders (after-pct present)")
	}
	for _, pct := range []string{">10%<", ">5%<", ">0%<"} {
		if strings.Contains(page, pct) {
			t.Errorf("discount percentage %q still printed in the item table", pct)
		}
	}

	in, err := q.renderInput()
	if err != nil {
		t.Fatalf("renderInput: %v", err)
	}
	if got := in.Items[0]; got.UnitPrice != "120.000" || got.Disc != "108.000" || got.Total != "216.000" {
		t.Errorf("line renderer input = %q/%q/%q; want 120.000/108.000/216.000",
			got.UnitPrice, got.Disc, got.Total)
	}
	if got := in.Items[1]; got.UnitPrice != "50.000" || got.Disc != "50.000" || got.Total != "150.000" {
		t.Errorf("plain renderer input = %q/%q/%q; want 50.000/50.000/150.000",
			got.UnitPrice, got.Disc, got.Total)
	}
	if got := in.Items[2].SubItems[0]; got.UnitPrice != "220.000" || got.Disc != "209.000" || got.Total != "209.000" {
		t.Errorf("sub renderer input = %q/%q/%q; want 220.000/209.000/209.000",
			got.UnitPrice, got.Disc, got.Total)
	}
	if got := in.Items[2]; got.UnitPrice != "370.000" || got.Disc != "359.000" || got.Total != "359.000" {
		t.Errorf("package renderer input = %q/%q/%q; want 370.000/359.000/359.000",
			got.UnitPrice, got.Disc, got.Total)
	}
	if got := in.Items[3]; got.UnitPrice != "300.000" || got.Disc != "300.000" || got.Total != "300.000" {
		t.Errorf("package renderer input = %q/%q/%q; want 300.000/300.000/300.000",
			got.UnitPrice, got.Disc, got.Total)
	}
}

func TestPriceCellsCarryTheirSharedSize(t *testing.T) {
	q := prepareRowPriceFixture(t)
	page, err := q.GetQuotationPreviewHTML()
	if err != nil {
		t.Fatalf("preview: %v", err)
	}
	in, err := q.renderInput()
	if err != nil {
		t.Fatalf("renderInput: %v", err)
	}
	sizes := []string{"11", "10", "9", "8"}
	for _, text := range []string{"120.000", "108.000", "216.000", "50.000",
		"220.000", "209.000", "75.000", "300.000"} {
		size := strconv.FormatFloat(quotation.PriceSizePx(text), 'f', -1, 64)
		if !containsAny(sizes, size) {
			t.Fatalf("test table does not cover size %s", size)
		}
		want := `style="font-size: ` + size + `px">` + text + `</td>`
		if !strings.Contains(page, want) {
			t.Errorf("no price cell prints %q at its shared size %s", text, size)
		}
	}
	_ = in
}

func containsAny(all []string, v string) bool {
	for _, s := range all {
		if s == v {
			return true
		}
	}
	return false
}

func TestItemTableAlwaysHasAfterDiscColumn(t *testing.T) {
	t.Setenv("VERA_NO_KEYRING", "1")
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup failed: %v", err)
	}
	if err := q.Prepare(QuotationInput{
		Subject: "no discounts", RecipientName: "x", CustomerID: 2, Incoterm: "DAP",
		Validity: 30, PaymentTerm: 30, LeadTimeDays: 30,
		TaxZone: TaxZoneFTZ, TaxType: TaxTypeGoods,
		Items: []QuotationItemInput{
			{Description: "plain line", UoM: "Lot", Qty: 1, UnitPrice: 1000000},
		},
	}); err != nil {
		t.Fatalf("Prepare: %v", err)
	}

	page, err := q.GetQuotationPreviewHTML()
	if err != nil {
		t.Fatalf("preview: %v", err)
	}
	if !strings.Contains(page, "<th>After Disc. IDR</th>") {
		t.Error("a quotation with no discounts prints no After Disc. IDR column")
	}
	assertPriceRow(t, page, "1.000.000", "1.000.000", "1.000.000")

	if _, err := q.build(); err != nil {
		t.Fatalf("the engine could not render a discount-free quotation: %v", err)
	}
}

func TestRowPriceColumnsChangeCanonicalOnlyByTheDerivedPackageRate(t *testing.T) {
	q := prepareRowPriceFixture(t)

	const golden = "VERA1:QUOTE\n" +
		"number: \n" +
		"revision: 00\n" +
		"recipient_name: x\n" +
		"recipient_company: PT. Infineon Technologies Batam\n" +
		"recipient_address: Batamindo Industrial Park, Lot 317, Mukakuning, Kota Batam, Kepulauan Riau, Indonesia\n" +
		"subject: row prices\n" +
		"incoterm: DAP\n" +
		"validity_days: 30\n" +
		"payment_term_days: 30\n" +
		"lead_time_days: 30\n" +
		"discount_percent: 0\n" +
		"issuer: PT Arcon Penta Persada\n" +
		"currency: IDR\n" +
		"item_count: 4\n" +
		"item_1: Widget|2|Lot|108000|216000\n" +
		"item_1_discount_percent: 10\n" +
		"item_2: plain line|3|Pc|50000|150000\n" +
		"item_3: package priced|1|Lot|359000|359000\n" +
		"item_3_discount_percent: 2\n" +
		"item_3_subs: 2\n" +
		"item_3_sub_1: part a|1|Pc|209000|209000\n" +
		"item_3_sub_1_discount_percent: 5\n" +
		"item_3_sub_2: part b|2|Pc|75000|150000\n" +
		"item_4: package scope|1|Lot|300000|300000\n" +
		"item_4_subs: 1\n" +
		"item_4_sub_1: scope a|1|Pc|300000|300000\n" +
		"subtotal: 1025000\n" +
		"discount_amount: 0\n" +
		"ppn_amount: 0\n" +
		"grand_total: 1025000"

	if got := string(CanonicalRevision(SignableFromData(q.Data))); got != golden {
		t.Errorf("canonical bytes changed beyond the derived package rate:\n got %q\nwant %q", got, golden)
	}
}
