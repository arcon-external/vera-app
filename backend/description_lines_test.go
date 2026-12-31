package backend

import (
	"context"
	"strings"
	"testing"

	"vera-app/backend/auth"
	"vera-app/backend/render/quotation"
)

func prepareDescLines(t *testing.T) *Quotation {
	t.Helper()
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup failed: %v", err)
	}
	err := q.Prepare(QuotationInput{
		CustomerID: 2,
		Items: []QuotationItemInput{
			{
				Description:     "Overhaul of pump P-101:\n- Replace mechanical seal\n- Realign coupling",
				UoM:             "Lot",
				UnitPrice:       10_000_000,
				Qty:             2,
				MarginEnabled:   true,
				MarginPercent:   25,
				DiscountEnabled: true,
				DiscountPercent: 10,
			},
			{
				Description: "Freight to site",
				UoM:         "Lot",
				UnitPrice:   1_500_000,
				Qty:         1,
			},
		},
		Subject:       "Test",
		RecipientName: "Test",
		Validity:      14,
		PaymentTerm:   30,
		LeadTimeDays:  45,
		Incoterm:      "FOB",
	})
	if err != nil {
		t.Fatalf("Prepare: %v", err)
	}
	return q
}

func TestSplitDescriptionLinesContract(t *testing.T) {
	cases := []struct {
		name  string
		raw   string
		main  string
		lines []string
	}{
		{"plain single line", "Install lighting system", "Install lighting system", nil},
		{"plain multi-line", "Line one\nLine two", "Line one Line two", nil},
		{"main plus bullets", "Main scope\n- sensor 1\n- sensor 2", "Main scope", []string{"sensor 1", "sensor 2"}},
		{"bullets only", "- item a\n- item b", "", []string{"item a", "item b"}},
		{"windows line endings", "Scope\r\n- detail 1\r\n- detail 2", "Scope", []string{"detail 1", "detail 2"}},
		{"dangling dash treated as text", "- \n- valid item\n-  \n", "- -", []string{"valid item"}},
		{"blank lines ignored", "\n\nMain text\n\n- bullet\n\n", "Main text", []string{"bullet"}},
		{"leading dash without space is not a bullet", "Regular text - not a bullet", "Regular text - not a bullet", nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			main, lines := splitDescriptionLines(tc.raw)
			if main != tc.main {
				t.Errorf("main = %q, want %q", main, tc.main)
			}
			if len(lines) != len(tc.lines) {
				t.Fatalf("lines = %q, want %q", lines, tc.lines)
			}
			for i := range lines {
				if lines[i] != tc.lines[i] {
					t.Errorf("line %d = %q, want %q", i, lines[i], tc.lines[i])
				}
			}
		})
	}
}

func TestDescriptionLinesNumberedAfterNo(t *testing.T) {
	q := prepareDescLines(t)

	first := q.Data.Items[0]
	if len(first.DescriptionLines) != 2 {
		t.Fatalf("DescriptionLines = %d, want 2", len(first.DescriptionLines))
	}
	if first.DescriptionLines[0] != (quotation.DescriptionLine{No: "1.1", Text: "Replace mechanical seal"}) {
		t.Errorf("line 0 = %+v, want {1.1 Replace mechanical seal}", first.DescriptionLines[0])
	}
	if first.DescriptionLines[1] != (quotation.DescriptionLine{No: "1.2", Text: "Realign coupling"}) {
		t.Errorf("line 1 = %+v, want {1.2 Realign coupling}", first.DescriptionLines[1])
	}

	if len(q.Data.Items[1].DescriptionLines) != 0 {
		t.Errorf("plain item DescriptionLines = %+v, want empty", q.Data.Items[1].DescriptionLines)
	}

	if q.Data.Items[0].Description != "Overhaul of pump P-101:\n- Replace mechanical seal\n- Realign coupling" {
		t.Errorf("raw Description rewritten: %q", q.Data.Items[0].Description)
	}

	if got := string(q.Data.Items[0].DisplayDesc); strings.Contains(got, "<ul") || strings.Contains(got, "<li>") {
		t.Errorf("DisplayDesc carries bullets: %q", got)
	}
	if want := `<div class="desc-main">Overhaul of pump P-101:</div>`; string(q.Data.Items[0].DisplayDesc) != want {
		t.Errorf("DisplayDesc = %q, want %q", q.Data.Items[0].DisplayDesc, want)
	}
}

func TestDescriptionLinesKeepMainValues(t *testing.T) {
	with := prepareDescLines(t)
	first := with.Data.Items[0]

	if first.ListUnitPrice != 12_500_000 {
		t.Errorf("list unit = %d, want 12500000", first.ListUnitPrice)
	}
	if first.UnitPrice != 11_250_000 {
		t.Errorf("net unit = %d, want 11250000", first.UnitPrice)
	}
	if first.Total != 22_500_000 {
		t.Errorf("total = %d, want 22500000", first.Total)
	}
	if first.OriginalTotal != 20_000_000 {
		t.Errorf("cost total = %d, want 20000000", first.OriginalTotal)
	}
	if with.Data.SubTotal != 24_000_000 {
		t.Errorf("SubTotal = %d, want 24000000", with.Data.SubTotal)
	}
	if with.Data.OriginalSubTotal != 21_500_000 {
		t.Errorf("OriginalSubTotal = %d, want 21500000", with.Data.OriginalSubTotal)
	}

	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup failed: %v", err)
	}
	err := q.Prepare(QuotationInput{
		CustomerID: 2,
		Items: []QuotationItemInput{
			{
				Description:     "Overhaul of pump P-101:",
				UoM:             "Lot",
				UnitPrice:       10_000_000,
				Qty:             2,
				MarginEnabled:   true,
				MarginPercent:   25,
				DiscountEnabled: true,
				DiscountPercent: 10,
			},
			{Description: "Freight to site", UoM: "Lot", UnitPrice: 1_500_000, Qty: 1},
		},
		Subject:       "Test",
		RecipientName: "Test",
		Validity:      14,
		PaymentTerm:   30,
		LeadTimeDays:  45,
		Incoterm:      "FOB",
	})
	if err != nil {
		t.Fatalf("Prepare: %v", err)
	}
	if q.Data.SubTotal != with.Data.SubTotal || q.Data.OriginalSubTotal != with.Data.OriginalSubTotal ||
		q.Data.GrandTotal != with.Data.GrandTotal {
		t.Errorf("totals moved with the lines present: with %+v, without %+v",
			with.Data.SubTotal, q.Data.SubTotal)
	}
}

func TestTemplateRendersDescriptionLines(t *testing.T) {
	q := prepareDescLines(t)
	page, err := q.GetQuotationPreviewHTML()
	if err != nil {
		t.Fatalf("render: %v", err)
	}

	for _, want := range []string{">1.1<", ">1.2<"} {
		if !strings.Contains(page, want) {
			t.Errorf("description line numbering %s missing", want)
		}
	}
	if got := strings.Count(page, `class="sub-row"`); got != 2 {
		t.Errorf("sub-row count = %d, want 2 (one per description line)", got)
	}
	for _, want := range []string{"Replace mechanical seal", "Realign coupling"} {
		if got := strings.Count(page, want); got != 1 {
			t.Errorf("line text %q appears %d times, want exactly once", want, got)
		}
	}
	if got := strings.Count(page, "22.500.000"); got != 1 {
		t.Errorf("main total appears %d times, want exactly once (on the main row)", got)
	}
	if strings.Contains(page, `<ul class="desc-subitems">`) {
		t.Errorf("plain item still renders bullets inside its description cell")
	}
}

func TestCustomerPreviewCarriesDescriptionLines(t *testing.T) {
	q := prepareDescLines(t)
	prev, err := q.GetCustomerPreview()
	if err != nil {
		t.Fatalf("preview: %v", err)
	}
	if len(prev.Items) != 2 {
		t.Fatalf("preview items = %d, want 2", len(prev.Items))
	}
	got := prev.Items[0].DescriptionLines
	if len(got) != 2 || got[0] != (quotation.DescriptionLine{No: "1.1", Text: "Replace mechanical seal"}) ||
		got[1] != (quotation.DescriptionLine{No: "1.2", Text: "Realign coupling"}) {
		t.Errorf("preview DescriptionLines = %+v, want the numbered lines", got)
	}
	if len(prev.Items[1].DescriptionLines) != 0 {
		t.Errorf("plain preview item carries lines: %+v", prev.Items[1].DescriptionLines)
	}
}

func TestRenderInputCarriesDescriptionLines(t *testing.T) {
	q := prepareDescLines(t)
	in, err := q.renderInput()
	if err != nil {
		t.Fatalf("renderInput: %v", err)
	}
	if len(in.Items) != 2 {
		t.Fatalf("seam items = %d, want 2", len(in.Items))
	}
	got := in.Items[0].DescriptionLines
	if len(got) != 2 || got[0] != (quotation.DescriptionLine{No: "1.1", Text: "Replace mechanical seal"}) ||
		got[1] != (quotation.DescriptionLine{No: "1.2", Text: "Realign coupling"}) {
		t.Errorf("seam DescriptionLines = %+v, want the numbered lines", got)
	}
}
