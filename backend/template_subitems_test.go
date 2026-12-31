package backend

import (
	"context"
	"html"
	"strings"
	"testing"

	"vera-app/backend/auth"
)

func TestTemplateRendersAllThreeStates(t *testing.T) {
	q := prepareMixedStates(t)

	page, err := q.GetQuotationPreviewHTML()
	if err != nil {
		t.Fatalf("render: %v", err)
	}

	if !strings.Contains(page, `<td colspan="6">`) {
		t.Errorf("state C parent not merged: no colspan=\"6\" cell in the document")
	}
	for _, want := range []string{">3.1<", ">3.2<", ">3.3<"} {
		if !strings.Contains(page, want) {
			t.Errorf("state C sub numbering %s missing", want)
		}
	}
	if !strings.Contains(page, ">16.186.000<") {
		t.Errorf("state C sub row prices missing")
	}

	if strings.Contains(page, "subsub-row") {
		t.Errorf("detail rows rendered as table rows; details belong inside the sub's description")
	}
	if strings.Contains(page, "1.1.1") || strings.Contains(page, "3.2.1") {
		t.Errorf("detail numbering still printed; bullets are positional only")
	}
	if got := strings.Count(page, `<ul class="desc-subitems">`); got != 2 {
		t.Errorf("detail bullet lists = %d, want 2", got)
	}
	if got := strings.Count(page, "<li>"); got != 3 {
		t.Errorf("detail bullets = %d, want 3 (two on the B side, one on the C side)", got)
	}
	for _, want := range []string{"Concrete pad and anti-vibration mounting rails", "24V control wiring from the AHU panel"} {
		if !strings.Contains(page, want) {
			t.Errorf("detail text %q missing", want)
		}
	}

	bDescribed := false
	for _, want := range []string{"1.1", "1.2", "1.3"} {
		if !strings.Contains(page, ">"+want+"<") {
			t.Errorf("state B sub numbering %s missing", want)
		}
		bDescribed = true
	}
	if !bDescribed {
		t.Fatal("sanity: B numbering assertions never ran")
	}

	if !strings.Contains(page, `class="sub-row"`) {
		t.Errorf("no sub-row markup in the document")
	}

	for _, forbidden := range []string{"Tax", "Nett", "Margin", "Profit", "Internal", "+Rp", "display:none",
		"31.625.000", "11.062.500", "12.500.000"} {
		if strings.Contains(page, forbidden) {
			t.Errorf("internal value %q reached the customer document", forbidden)
		}
	}

	q2 := newTestQuotation()
	q2.SetAuthService(auth.StaffTestService())
	if err := Startup(q2, context.Background()); err != nil {
		t.Fatalf("startup failed: %v", err)
	}
	err = q2.Prepare(QuotationInput{
		CustomerID: 2,
		Items: []QuotationItemInput{{
			Description: "Package:",
			UoM:         "Lot",
			Qty:         1,
			SubItems: []QuotationSubItemInput{
				{Description: "Panel <with> brackets & ampersands", UoM: "LS", UnitCost: 1, Qty: 1},
			},
		}},
		Subject:       "Test",
		RecipientName: "Test",
		Validity:      14,
		PaymentTerm:   30,
		LeadTimeDays:  45,
		Incoterm:      "FOB",
	})
	if err != nil {
		t.Fatalf("Prepare escaped case: %v", err)
	}
	page2, err := q2.GetQuotationPreviewHTML()
	if err != nil {
		t.Fatalf("render escaped case: %v", err)
	}
	if !strings.Contains(page2, html.EscapeString("Panel <with> brackets & ampersands")) {
		t.Errorf("sub description not escaped into the document")
	}
}

func TestTemplateSubFreeDocumentIsUnchanged(t *testing.T) {
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup failed: %v", err)
	}
	err := q.Prepare(QuotationInput{
		CustomerID: 2,
		Items: []QuotationItemInput{{
			Description: "Plain item with scope below:\n- first scope bullet\n- second scope bullet",
			UoM:         "Lot",
			UnitPrice:   10_000,
			Qty:         2,
		}},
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

	page, err := q.GetQuotationPreviewHTML()
	if err != nil {
		t.Fatalf("render: %v", err)
	}
	if got := strings.Count(page, `class="sub-row"`); got != 2 {
		t.Errorf("sub-row count = %d, want 2 (one per description line)", got)
	}
	for _, want := range []string{">1.1<", ">1.2<"} {
		if !strings.Contains(page, want) {
			t.Errorf("description line numbering %s missing", want)
		}
	}
	if strings.Contains(page, `<ul class="desc-subitems">`) {
		t.Errorf("plain item still renders bullets inside its description cell; lines are rows of their own now")
	}
	if strings.Contains(page, "class=\"sub-parent\"") {
		t.Errorf("sub-parent row rendered without sub-items")
	}
	for _, seg := range strings.Split(page, `<tr class="sub-row">`)[1:] {
		body := seg
		if i := strings.Index(body, "</tr>"); i >= 0 {
			body = body[:i]
		}
		for _, price := range []string{"10.000", "20.000"} {
			if strings.Contains(body, price) {
				t.Errorf("price figure %s inside a description line row; line rows carry no prices", price)
			}
		}
	}
	if strings.Contains(page, `<tbody class="item" style=`) {
		t.Errorf("tbody picked up inline styling")
	}
}
