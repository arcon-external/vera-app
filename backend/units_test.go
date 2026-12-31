package backend

import (
	"context"
	"strings"
	"testing"

	"vera-app/backend/auth"
)

func unitsInput() QuotationInput {
	return QuotationInput{
		CustomerID: 2,
		Items: []QuotationItemInput{
			{
				Description: "Package:",
				UoM:         "Lot",
				UnitPrice:   1_000_000,
				Qty:         1,
				SubItems: []QuotationSubItemInput{
					{Description: "Part one", UoM: "m2", UnitCost: 500_000, Qty: 2},
					{Description: "Part two", UoM: "EA", UnitCost: 100_000, Qty: 1},
				},
			},
			{Description: "Plain line", UoM: "m2", UnitPrice: 400_000, Qty: 2},
		},
		Subject:       "Test",
		RecipientName: "Test",
		Validity:      30,
		PaymentTerm:   30,
		LeadTimeDays:  30,
		Incoterm:      "FOB",
	}
}

func TestPrepareRefusesUnitNotOnCompanyList(t *testing.T) {
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	err := q.Prepare(QuotationInput{
		CustomerID: 2,
		Items:      []QuotationItemInput{{Description: "Item", Qty: 1, UoM: "Box", UnitPrice: 1000}},
		Subject:    "Test", RecipientName: "Test",
		Validity: 30, PaymentTerm: 30, LeadTimeDays: 30, Incoterm: "FOB",
	})
	if err == nil {
		t.Fatal("Prepare accepted the unit Box, which is on neither the company list nor the legacy set")
	}
	for _, want := range []string{"item 1", `unit of measure "Box" is not on the company's unit list`} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error %q does not mention %q", err.Error(), want)
		}
	}

	q = newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	err = q.Prepare(QuotationInput{
		CustomerID: 2,
		Items: []QuotationItemInput{{
			Description: "Package:", UoM: "Lot", UnitPrice: 1_000_000, Qty: 1,
			SubItems: []QuotationSubItemInput{
				{Description: "Part", UoM: "Box", UnitCost: 500_000, Qty: 1},
			},
		}},
		Subject: "Test", RecipientName: "Test",
		Validity: 30, PaymentTerm: 30, LeadTimeDays: 30, Incoterm: "FOB",
	})
	if err == nil {
		t.Fatal("Prepare accepted a sub-item unit Box, which is on neither list")
	}
	for _, want := range []string{"item 1 sub-item 1", `unit of measure "Box" is not on the company's unit list`} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error %q does not mention %q", err.Error(), want)
		}
	}
}

func TestPrepareAcceptsUnitOnCompanyList(t *testing.T) {
	for _, uom := range []string{"set", "m2", "Year", "Pc", "meter", "LOT"} {
		t.Run(uom, func(t *testing.T) {
			q := newTestQuotation()
			q.SetAuthService(auth.StaffTestService())
			err := q.Prepare(QuotationInput{
				CustomerID: 2,
				Items:      []QuotationItemInput{{Description: "Item", Qty: 1, UoM: uom, UnitPrice: 1000}},
				Subject:    "Test", RecipientName: "Test",
				Validity: 30, PaymentTerm: 30, LeadTimeDays: 30, Incoterm: "FOB",
			})
			if err != nil {
				t.Errorf("Prepare rejected the valid UoM %q: %v", uom, err)
			}
		})
	}
}

func quotationWithCanonical(canonical string) *Quotation {
	q := newTestQuotation()
	identity := DefaultCompanyIdentity()
	identity.CanonicalUoM = canonical
	q.companyIdentity = &identity
	return q
}

func TestCanonicalUoMReplacesLot(t *testing.T) {
	input := unitsInput()
	input.Items[1] = QuotationItemInput{Description: "Plain line", UoM: "EA", UnitPrice: 400_000, Qty: 2}
	input.Items[0].UoM = "pc"

	q := quotationWithCanonical("Pc")
	q.SetAuthService(auth.StaffTestService())
	if err := q.Prepare(input); err != nil {
		t.Fatalf("Prepare with canonical Pc: %v", err)
	}
	if got := q.Data.Items[0].UoM; got != "Pc" {
		t.Errorf("package parent UoM = %q; want it canonicalized to the stored \"Pc\"", got)
	}

	q = quotationWithCanonical("Pc")
	q.SetAuthService(auth.StaffTestService())
	wrong := unitsInput()
	wrong.Items[0].UoM = "Lot"
	err := q.Prepare(wrong)
	if err == nil {
		t.Fatal("a package parent in Lot was accepted with the canonical set to Pc")
	}
	if !strings.Contains(err.Error(), "must use the unit Pc") {
		t.Errorf("error %q does not name the canonical unit", err.Error())
	}
}

func TestUnitLabelResolutionPrintsCompanyLabels(t *testing.T) {
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup failed: %v", err)
	}
	if err := q.Prepare(unitsInput()); err != nil {
		t.Fatalf("Prepare: %v", err)
	}
	q.units["m2"] = "m²"

	display := q.displayData()
	if got := display.Items[0].SubItems[0].UoM; got != "m²" {
		t.Errorf("display sub UoM = %q; want the company label \"m²\"", got)
	}
	if got := display.Items[1].UoM; got != "m²" {
		t.Errorf("display line UoM = %q; want the company label \"m²\"", got)
	}

	if got := q.Data.Items[0].SubItems[0].UoM; got != "m2" {
		t.Errorf("q.Data sub UoM mutated to %q; want the raw \"m2\"", got)
	}
	if got := q.Data.Items[1].UoM; got != "m2" {
		t.Errorf("q.Data line UoM mutated to %q; want the raw \"m2\"", got)
	}

	in, err := q.renderInput()
	if err != nil {
		t.Fatalf("renderInput: %v", err)
	}
	if got := in.Items[0].SubItems[0].UoM; got != "m²" {
		t.Errorf("renderer sub UoM = %q; want \"m²\"", got)
	}
	if !strings.Contains(in.HTML, "m²") {
		t.Error("the executed template body does not contain the resolved label m²")
	}

	preview, err := q.GetQuotationPreviewHTML()
	if err != nil {
		t.Fatalf("GetQuotationPreviewHTML: %v", err)
	}
	if !strings.Contains(preview, "m²") {
		t.Error("the preview HTML does not contain the resolved label m²")
	}

	if got := q.uomLabel("Unit"); got != "Unit" {
		t.Errorf("uomLabel(Unit) = %q; want the raw fallback \"Unit\"", got)
	}
}

func TestUnitLabelsNeverEnterCanonicalBytes(t *testing.T) {
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup failed: %v", err)
	}
	if err := q.Prepare(unitsInput()); err != nil {
		t.Fatalf("Prepare: %v", err)
	}

	raw := string(CanonicalRevision(SignableFromData(q.Data)))
	q.units["m2"] = "m²"
	relabelled := string(CanonicalRevision(SignableFromData(q.Data)))
	if raw != relabelled {
		t.Errorf("a label-only change altered the canonical bytes:\n--- before ---\n%s\n--- after ---\n%s",
			raw, relabelled)
	}

	signable := SignableFromData(q.Data)
	if len(signable.Items) < 2 {
		t.Fatalf("signable has %d items; want 2", len(signable.Items))
	}
	if signable.Items[1].UoM != "m2" {
		t.Errorf("signed line UoM = %q; want the raw stored value \"m2\"", signable.Items[1].UoM)
	}
	if len(signable.Items[0].Subs) < 1 || signable.Items[0].Subs[0].UoM != "m2" {
		t.Errorf("signed sub UoM = %+v; want the raw stored value \"m2\"", signable.Items[0].Subs)
	}
}

func TestRevisionDraftKeepsRawUnits(t *testing.T) {
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup failed: %v", err)
	}
	if err := q.Prepare(unitsInput()); err != nil {
		t.Fatalf("Prepare: %v", err)
	}
	q.units["m2"] = "m²"
	q.Data.QuoteNumber = "15020001"

	draft := q.revisionDraft("<html>snapshot</html>", nil, "")
	if len(draft.Items) < 2 {
		t.Fatalf("draft has %d items; want 2", len(draft.Items))
	}
	if draft.Items[1].UoM != "m2" {
		t.Errorf("draft line UoM = %q; want the raw stored value \"m2\"", draft.Items[1].UoM)
	}
	if len(draft.Items[0].SubItems) < 1 || draft.Items[0].SubItems[0].UoM != "m2" {
		t.Errorf("draft sub UoM = %+v; want the raw stored value \"m2\"", draft.Items[0].SubItems)
	}
}

func TestDisplayDataNeverMutatesRawData(t *testing.T) {
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup failed: %v", err)
	}
	if err := q.Prepare(unitsInput()); err != nil {
		t.Fatalf("Prepare: %v", err)
	}
	q.units["m2"] = "m²"

	for i := 0; i < 2; i++ {
		_ = q.displayData()
		if got := q.Data.Items[0].SubItems[0].UoM; got != "m2" {
			t.Fatalf("call %d: q.Data sub UoM mutated to %q; want \"m2\"", i+1, got)
		}
		if got := q.Data.Items[1].UoM; got != "m2" {
			t.Fatalf("call %d: q.Data line UoM mutated to %q; want \"m2\"", i+1, got)
		}
	}
}
