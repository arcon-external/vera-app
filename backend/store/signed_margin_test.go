package store

import (
	"strings"
	"testing"
)

func TestMarginAmountAcceptsALoss(t *testing.T) {
	database := openTestSchema(t, "vera_test_signed_margin")
	ctx := testOrgCtx(t, database)
	orgID := testOrgID(t, database)
	schema := database.configSchema()

	var customerID int64
	if err := database.pool.QueryRow(ctx,
		`SELECT id FROM `+schema+`.customers ORDER BY id LIMIT 1`).Scan(&customerID); err != nil {
		t.Fatalf("no seeded customer to attach a quotation to: %v", err)
	}
	var quotationID int64
	if err := database.pool.QueryRow(ctx, `
		INSERT INTO `+schema+`.quotations (org_id, quote_number, customer_id)
		VALUES ($1, '9999000001', $2) RETURNING id`, orgID, customerID).Scan(&quotationID); err != nil {
		t.Fatalf("insert quotation: %v", err)
	}
	var revisionID int64
	if err := database.pool.QueryRow(ctx, `
		INSERT INTO `+schema+`.quotation_revisions
			(org_id, quotation_id, revision_number, recipient_name, recipient_address, subject,
			 incoterm, validity_days, payment_term_days, lead_time_days,
			 discount_percent, tax_zone, tax_category, tax_rate_bps)
		VALUES ($1, $2, 0, 'r', 'a', 's', 'EXW', 30, 30, 30, 0, 'FTZ', '', 0)
		RETURNING id`, orgID, quotationID).Scan(&revisionID); err != nil {
		t.Fatalf("insert revision: %v", err)
	}

	nextItemNo := 1
	insertItem := func(margin int64) error {
		itemNo := nextItemNo
		nextItemNo++
		_, err := database.pool.Exec(ctx, `
			INSERT INTO `+schema+`.quotation_revision_items
				(org_id, revision_id, item_no, description, qty, uom, unit_price, margin_enabled,
				 margin_percent, margin_amount, original_total, marginalized_unit_price,
				 marginalized_total, show_sub_prices)
			VALUES ($1, $2, $3, 'probe', 1, 'Lot', 10000, TRUE, 0, $4, 10000, 7500, 7500, FALSE)`,
			orgID, revisionID, itemNo, margin)
		return err
	}

	if err := insertItem(-2500); err != nil {
		t.Fatalf("a line discounted below cost must store its negative margin, got: %v", err)
	}
	if err := insertItem(-10000); err != nil {
		t.Fatalf("a free line (margin -cost) must store, got: %v", err)
	}
	if err := insertItem(-10001); err == nil {
		t.Fatal("a margin below -cost was accepted; the constraint no longer guards anything")
	} else if !strings.Contains(err.Error(), "margin_amount_check") {
		t.Fatalf("rejected for the wrong reason: %v", err)
	}

	var itemID int64
	if err := database.pool.QueryRow(ctx,
		`SELECT id FROM `+schema+`.quotation_revision_items WHERE revision_id = $1 ORDER BY id LIMIT 1`,
		revisionID).Scan(&itemID); err != nil {
		t.Fatalf("read back item: %v", err)
	}
	insertSub := func(margin int64) error {
		_, err := database.pool.Exec(ctx, `
			INSERT INTO `+schema+`.quotation_revision_sub_items
				(org_id, revision_item_id, sub_no, description, qty, uom, unit_cost, margin_enabled,
				 margin_percent, unit_price, margin_amount, total)
			VALUES ($1, $2, 1, 'probe part', 1, 'Pc', 10000, TRUE, 0, 7500, $3, 7500)`,
			orgID, itemID, margin)
		return err
	}
	if err := insertSub(-2500); err != nil {
		t.Fatalf("a sub-item discounted below cost must store its negative margin, got: %v", err)
	}
	if err := insertSub(-10001); err == nil {
		t.Fatal("a sub-item margin below -cost was accepted")
	} else if !strings.Contains(err.Error(), "margin_amount_check") {
		t.Fatalf("sub-item rejected for the wrong reason: %v", err)
	}
}
