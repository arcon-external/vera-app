package store

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
)

func TestOldRevisionItemsReadBackAsNoRowDiscount(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	ctx := context.Background()
	database := openTestSchema(t, "vera_test_legacy_discount")
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}

	const quoteNumber = "15029998"
	schema := database.configSchema()
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`DELETE FROM %s.quotations WHERE quote_number = $1`, schema), quoteNumber); err != nil {
		t.Fatalf("clean legacy quotation: %v", err)
	}

	record, err := database.SaveRevision(ctx, RevisionDraft{
		HTMLSnapshot:     "<html><body>legacy quotation</body></html>",
		QuoteNumber:      quoteNumber,
		CustomerCode:     2,
		CustomerName:     "Test Customer",
		CustomerAddress:  "Test Address",
		RecipientName:    "Test Recipient",
		RecipientAddress: "Test Address",
		Subject:          "Legacy quotation",
		Incoterm:         "EXW",
		ValidityDays:     30,
		PaymentTermDays:  30,
		LeadTimeDays:     10,
		TaxZone:          "FTZ",
		Items: []RevisionItem{{
			ItemNo:                1,
			Description:           "Control panel",
			Qty:                   2,
			UoM:                   "Lot",
			UnitPrice:             15000000,
			MarginEnabled:         true,
			MarginPercent:         20,
			MarginAmount:          3000000,
			OriginalTotal:         30000000,
			MarginalizedUnitPrice: 18000000,
			MarginalizedTotal:     36000000,
		}},
		Totals: RevisionTotals{
			OriginalSubtotal:          30000000,
			OriginalGrand:             30000000,
			MarginalizedSubtotal:      36000000,
			MarginalizedGrand:         36000000,
			CustomerGrandTotal:        36000000,
			MarginalizedGrandAfterTax: 36000000,
		},
	})
	if err != nil {
		t.Fatalf("save legacy-shaped revision: %v", err)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_revision_items
		SET discount_enabled = FALSE, discount_percent = 0, list_unit_price = 0
		WHERE revision_id = (
			SELECT id FROM %s.quotation_revisions
			WHERE quotation_id = $1 AND revision_number = 0
		)`, schema, schema), record.ID); err != nil {
		t.Fatalf("reset discount columns to their migration defaults: %v", err)
	}

	got, err := database.GetQuotation(ctx, record.ID, nil)
	if err != nil {
		t.Fatalf("read quotation: %v", err)
	}
	if len(got.Items) != 1 {
		t.Fatalf("quotation has %d items; want 1", len(got.Items))
	}
	item := got.Items[0]

	if item.DiscountEnabled {
		t.Error("a revision written before #274 reads discount_enabled = true")
	}
	if item.DiscountPercent != 0 {
		t.Errorf("discount_percent = %d; want 0", item.DiscountPercent)
	}
	if item.ListUnitPrice != 0 {
		t.Errorf("list_unit_price = %d; want the migration default of 0", item.ListUnitPrice)
	}
	if item.DiscountAmount != 0 {
		t.Errorf("derived discount amount = %d on a row with no discount; want 0 "+
			"(list_unit_price defaults to 0 on old rows)", item.DiscountAmount)
	}
	if item.MarginalizedUnitPrice != 18000000 || item.MarginalizedTotal != 36000000 {
		t.Errorf("item = %d/%d; want 18000000/36000000, unchanged by the migration",
			item.MarginalizedUnitPrice, item.MarginalizedTotal)
	}

	evidence, err := database.GetRevisionEvidenceByShortID(ctx, record.ShortID)
	if err != nil {
		t.Fatalf("read evidence: %v", err)
	}
	if len(evidence.Items) != 1 {
		t.Fatalf("evidence has %d items; want 1", len(evidence.Items))
	}
	if evidence.Items[0].DiscountPercent != 0 {
		t.Errorf("evidence discount_percent = %d; want 0, or the canonical bytes change",
			evidence.Items[0].DiscountPercent)
	}
	if evidence.Items[0].UnitPrice != 18000000 || evidence.Items[0].Total != 36000000 {
		t.Errorf("evidence item = %d/%d; want 18000000/36000000",
			evidence.Items[0].UnitPrice, evidence.Items[0].Total)
	}
}
