package backend

import (
	"context"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"vera-app/backend/render"

	"vera-app/backend/auth"
	gpdfrender "vera-app/backend/render/gpdf"
)

var (
	itemHeadTableRe = regexp.MustCompile(`(?s)<table class="items-head-table">(.*?)</table>`)
	headCellRe      = regexp.MustCompile(`<th>(.*?)</th>`)
	colWidthRe      = regexp.MustCompile(`<col style="width: ([\d.]+)%;">`)
)

func templateHeadLabels(t *testing.T, html string) []string {
	t.Helper()
	table := itemHeadTableRe.FindStringSubmatch(html)
	if table == nil {
		t.Fatal("the preview HTML has no items-head-table")
	}
	var out []string
	for _, m := range headCellRe.FindAllStringSubmatch(table[1], -1) {
		out = append(out, strings.TrimSpace(m[1]))
	}
	return out
}

func templateColumnPercents(t *testing.T, html string) []float64 {
	t.Helper()
	table := itemHeadTableRe.FindStringSubmatch(html)
	if table == nil {
		t.Fatal("the preview HTML has no items-head-table")
	}
	var out []float64
	for _, m := range colWidthRe.FindAllStringSubmatch(table[1], -1) {
		pct, err := strconv.ParseFloat(m[1], 64)
		if err != nil {
			t.Fatalf("bad colgroup width %q: %v", m[1], err)
		}
		out = append(out, pct)
	}
	return out
}

var wantItemColumns = []string{"No.", "Description", "Qty.", "UoM", "Unit Price IDR", "After Disc. IDR", "Total IDR"}

func TestRenderersAgreeOnItemTableColumns(t *testing.T) {
	render.RequireUsable(t)
	templates := &Quotation{}
	if err := Startup(templates, context.Background()); err != nil {
		t.Fatalf("load templates: %v", err)
	}

	cases := []struct {
		name  string
		items []QuotationItemInput
	}{
		{
			name: "no row carries a discount",
			items: []QuotationItemInput{
				{Description: "plain line", UoM: "Lot", Qty: 1, UnitPrice: 1000000},
			},
		},
		{
			name: "a line carries a discount",
			items: []QuotationItemInput{
				{Description: "discounted line", UoM: "Lot", Qty: 1, UnitPrice: 1000000,
					DiscountEnabled: true, DiscountPercent: 10},
			},
		},
		{
			name: "only a sub-item carries a discount",
			items: []QuotationItemInput{
				{Description: "split line", UoM: "Lot", Qty: 1, ShowSubPrices: true,
					SubItems: []QuotationSubItemInput{
						{Description: "part", UoM: "Pc", Qty: 1, UnitCost: 500000,
							DiscountEnabled: true, DiscountPercent: 15},
					}},
			},
		},
		{
			name: "a package with unpriced scope rows",
			items: []QuotationItemInput{
				{Description: "scope line", UoM: "Lot", Qty: 1, ShowSubPrices: false,
					SubItems: []QuotationSubItemInput{
						{Description: "scope", UoM: "Pc", Qty: 1, UnitCost: 500000},
					}},
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			q := newTestQuotation()
			q.SetAuthService(auth.StaffTestService())
			q.Data.HtmlTemplate = templates.Data.HtmlTemplate
			q.Data.CustomCSS = templates.Data.CustomCSS
			q.Data.LogoBase64 = templates.Data.LogoBase64

			if err := q.Prepare(QuotationInput{
				Subject: "probe", RecipientName: "x", CustomerID: 2, Incoterm: "DAP",
				Validity: 30, PaymentTerm: 30, LeadTimeDays: 30,
				TaxZone: TaxZoneFTZ, TaxType: TaxTypeGoods,
				Items: tc.items,
			}); err != nil {
				t.Fatalf("Prepare: %v", err)
			}

			html, err := q.GetQuotationPreviewHTML()
			if err != nil {
				t.Fatalf("preview: %v", err)
			}
			fromTemplate := templateHeadLabels(t, html)
			fromEngine := gpdfrender.HeadLabels(q.Data.Labels, "IDR")

			if len(fromTemplate) != len(wantItemColumns) {
				t.Fatalf("template printed %d columns %v; want %d %v",
					len(fromTemplate), fromTemplate, len(wantItemColumns), wantItemColumns)
			}
			for i, want := range wantItemColumns {
				if fromTemplate[i] != want {
					t.Errorf("template column %d: got %q, want %q", i+1, fromTemplate[i], want)
				}
				if fromEngine[i] != want {
					t.Errorf("engine column %d: got %q, want %q", i+1, fromEngine[i], want)
				}
			}

			const tablePx = 646.0
			pcts := templateColumnPercents(t, html)
			edges := gpdfrender.ColumnEdgesPx()
			if len(pcts) != len(wantItemColumns) {
				t.Fatalf("template colgroup has %d widths %v; want %d",
					len(pcts), pcts, len(wantItemColumns))
			}
			cum := 0.0
			for i, pct := range pcts {
				cum += pct
				var wantEdge float64
				if i == len(pcts)-1 {
					wantEdge = tablePx
				} else {
					wantEdge = tablePx * cum / 100
				}
				if d := float64(edges[i+1]) - wantEdge; d < -1.5 || d > 1.5 {
					t.Errorf("column %d right edge: engine %dpx, template %.2fpx (off by %+.2f, tolerance 1.5)",
						i+1, edges[i+1], wantEdge, d)
				}
			}

			if _, err := q.build(); err != nil {
				t.Fatalf("the engine could not render this quotation: %v", err)
			}
		})
	}
}

func TestRenderersAgreeOnItemTableColumnsForCurrency(t *testing.T) {
	render.RequireUsable(t)
	templates := &Quotation{}
	if err := Startup(templates, context.Background()); err != nil {
		t.Fatalf("load templates: %v", err)
	}

	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	q.companyIdentity.Currency = "USD"
	q.Data.HtmlTemplate = templates.Data.HtmlTemplate
	q.Data.CustomCSS = templates.Data.CustomCSS
	q.Data.LogoBase64 = templates.Data.LogoBase64

	if err := q.Prepare(QuotationInput{
		Subject: "currency probe", RecipientName: "x", CustomerID: 2, Incoterm: "DAP",
		Validity: 30, PaymentTerm: 30, LeadTimeDays: 30,
		TaxZone: TaxZoneFTZ, TaxType: TaxTypeGoods,
		Items: []QuotationItemInput{
			{Description: "plain line", UoM: "Lot", Qty: 1, UnitPrice: 1000000},
		},
	}); err != nil {
		t.Fatalf("Prepare: %v", err)
	}

	want := []string{"No.", "Description", "Qty.", "UoM", "Unit Price USD", "After Disc. USD", "Total USD"}
	html, err := q.GetQuotationPreviewHTML()
	if err != nil {
		t.Fatalf("preview: %v", err)
	}
	fromTemplate := templateHeadLabels(t, html)
	fromEngine := gpdfrender.HeadLabels(q.Data.Labels, q.Data.Currency)
	if len(fromTemplate) != len(want) {
		t.Fatalf("template printed %d columns %v; want %d %v",
			len(fromTemplate), fromTemplate, len(want), want)
	}
	for i := range want {
		if fromTemplate[i] != want[i] {
			t.Errorf("template column %d: got %q, want %q", i+1, fromTemplate[i], want[i])
		}
		if fromEngine[i] != want[i] {
			t.Errorf("engine column %d: got %q, want %q", i+1, fromEngine[i], want[i])
		}
	}

	if !strings.Contains(html, "<span>$10,000.00</span>") {
		t.Error("the USD grand total carries no $ prefix in the template")
	}
	if strings.Contains(html, "<span>Rp") || strings.Contains(html, "<td>Rp") {
		t.Error("an Rp survived into a USD document")
	}
	in, err := q.renderInput()
	if err != nil {
		t.Fatalf("renderInput: %v", err)
	}
	if in.Currency != "USD" {
		t.Errorf("seam currency = %q; want USD", in.Currency)
	}
	if got := in.Items[0]; got.UnitPrice != "10,000.00" || got.Total != "10,000.00" {
		t.Errorf("line renderer input = %q/%q; want bare 10,000.00 in both",
			got.UnitPrice, got.Total)
	}
	if _, err := q.build(); err != nil {
		t.Fatalf("the engine could not render a USD quotation: %v", err)
	}
}
