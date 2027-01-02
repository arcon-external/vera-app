package store

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func testHasColumn(t testing.TB, database *Store, table, column string) bool {
	t.Helper()
	var exists bool
	if err := database.pool.QueryRow(context.Background(), `
		SELECT EXISTS (
			SELECT 1 FROM information_schema.columns
			WHERE table_schema = $1 AND table_name = $2 AND column_name = $3)`,
		database.config.Schema, table, column).Scan(&exists); err != nil {
		t.Fatalf("check column %s.%s: %v", table, column, err)
	}
	return exists
}

func legacyOrgID(t testing.TB, database *Store) string {
	t.Helper()
	var orgID string
	if err := database.pool.QueryRow(context.Background(), fmt.Sprintf(
		`SELECT id::text FROM %s.organizations ORDER BY created_at ASC, id ASC LIMIT 1`,
		database.configSchema())).Scan(&orgID); err != nil {
		t.Fatalf("read the legacy organization: %v", err)
	}
	return orgID
}

func seedLegacyUser(t *testing.T, database *Store) AuthUser {
	t.Helper()
	schema := database.configSchema()
	email := fmt.Sprintf("legacy-%d@example.com", len(t.Name())+int(time.Now().UnixNano()%1_000_000))
	var id int64
	var err error
	ctx := context.Background()
	if testHasColumn(t, database, "users", "org_id") {
		orgID := legacyOrgID(t, database)
		ctx = ContextWithOrg(ctx, orgID)
		err = database.pool.QueryRow(ctx, fmt.Sprintf(
			`INSERT INTO %s.users (org_id, email, display_name, password_hash, role)
			 VALUES ($1, $2, 'Legacy User', 'hash', 'admin') RETURNING id`, schema),
			orgID, email).Scan(&id)
	} else {
		err = database.pool.QueryRow(ctx, fmt.Sprintf(
			`INSERT INTO %s.users (email, display_name, password_hash, role)
			 VALUES ($1, 'Legacy User', 'hash', 'admin') RETURNING id`, schema),
			email).Scan(&id)
	}
	if err != nil {
		t.Fatalf("create legacy user: %v", err)
	}
	return AuthUser{ID: id, Email: email, DisplayName: "Legacy User", Role: "admin", IsActive: true}
}

func seedLegacyQuotation(
	t *testing.T,
	database *Store,
	customerCode int16,
	customerName, subject string,
	items []RevisionItem,
	totals RevisionTotals,
) QuotationRecord {
	t.Helper()
	ctx := context.Background()
	schema := database.configSchema()
	hasOrg := testHasColumn(t, database, "customers", "org_id")
	orgID := ""
	if hasOrg {
		orgID = legacyOrgID(t, database)
		ctx = ContextWithOrg(ctx, orgID)
	}
	uuid, err := NewQuotationUUID()
	if err != nil {
		t.Fatalf("generate legacy quotation uuid: %v", err)
	}
	quoteNumber := "LGC" + strings.ToUpper(strings.ReplaceAll(uuid, "-", ""))[:12]

	var customerID int64
	if hasOrg {
		if err := database.pool.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.customers (org_id, customer_code, legal_name)
			VALUES ($1, $2, $3)
			ON CONFLICT (org_id, customer_code) DO UPDATE SET legal_name = EXCLUDED.legal_name
			RETURNING id`, schema), orgID, customerCode, customerName).Scan(&customerID); err != nil {
			t.Fatalf("upsert legacy customer: %v", err)
		}
		if _, err := database.pool.Exec(ctx, fmt.Sprintf(`
			INSERT INTO %s.customer_addresses (org_id, customer_id, address, is_primary)
			SELECT $1, $2, 'Jl. Legacy', TRUE
			WHERE NOT EXISTS (
				SELECT 1 FROM %s.customer_addresses WHERE customer_id = $2 AND org_id = $1 AND is_primary = TRUE
			)`, schema, schema), orgID, customerID); err != nil {
			t.Fatalf("seed legacy address: %v", err)
		}
	} else {
		if err := database.pool.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.customers (customer_code, legal_name)
			VALUES ($1, $2)
			ON CONFLICT (customer_code) DO UPDATE SET legal_name = EXCLUDED.legal_name
			RETURNING id`, schema), customerCode, customerName).Scan(&customerID); err != nil {
			t.Fatalf("upsert legacy customer: %v", err)
		}
		if _, err := database.pool.Exec(ctx, fmt.Sprintf(`
			INSERT INTO %s.customer_addresses (customer_id, address, is_primary)
			SELECT $1, 'Jl. Legacy', TRUE
			WHERE NOT EXISTS (
				SELECT 1 FROM %s.customer_addresses WHERE customer_id = $1 AND is_primary = TRUE
			)`, schema, schema), customerID); err != nil {
			t.Fatalf("seed legacy address: %v", err)
		}
	}

	var quotationID int64
	if hasOrg {
		if err := database.pool.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotations (org_id, quote_number, customer_id, uuid)
			VALUES ($1, $2, $3, $4::uuid) RETURNING id`, schema),
			orgID, quoteNumber, customerID, uuid).Scan(&quotationID); err != nil {
			t.Fatalf("insert legacy quotation: %v", err)
		}
	} else {
		if err := database.pool.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotations (quote_number, customer_id, uuid)
			VALUES ($1, $2, $3::uuid) RETURNING id`, schema),
			quoteNumber, customerID, uuid).Scan(&quotationID); err != nil {
			t.Fatalf("insert legacy quotation: %v", err)
		}
	}

	shortID := ShortIDForRevision(uuid, 0)
	var revisionID int64
	if hasOrg {
		if err := database.pool.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotation_revisions (
				org_id, quotation_id, revision_number, recipient_name, recipient_address,
				subject, incoterm, validity_days, payment_term_days, lead_time_days,
				discount_percent, tax_zone, tax_category, tax_rate_bps,
				tax_type, service_category, short_id, currency, issuer_name
			) VALUES ($1,$2,0,'Recipient','Jl. Recipient',$3,'CIF',30,45,10,0,'FTZ','',0,
				'Goods','',$4,'IDR','Legacy') RETURNING id`, schema),
			orgID, quotationID, subject, shortID).Scan(&revisionID); err != nil {
			t.Fatalf("insert legacy revision: %v", err)
		}
	} else {
		if err := database.pool.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotation_revisions (
				quotation_id, revision_number, recipient_name, recipient_address,
				subject, incoterm, validity_days, payment_term_days, lead_time_days,
				discount_percent, tax_zone, tax_category, tax_rate_bps,
				tax_type, service_category, short_id, currency, issuer_name
			) VALUES ($1,0,'Recipient','Jl. Recipient',$2,'CIF',30,45,10,0,'FTZ','',0,
				'Goods','',$3,'IDR','Legacy') RETURNING id`, schema),
			quotationID, subject, shortID).Scan(&revisionID); err != nil {
			t.Fatalf("insert legacy revision: %v", err)
		}
	}

	for _, item := range items {
		if hasOrg {
			if _, err := database.pool.Exec(ctx, fmt.Sprintf(`
				INSERT INTO %s.quotation_revision_items (
					org_id, revision_id, item_no, description, qty, uom, unit_price,
					margin_enabled, margin_percent, margin_amount, original_total,
					marginalized_unit_price, marginalized_total, show_sub_prices,
					discount_enabled, discount_percent, list_unit_price
				) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`, schema),
				orgID, revisionID, item.ItemNo, item.Description, item.Qty, item.UoM,
				item.UnitPrice, item.MarginEnabled, item.MarginPercent, item.MarginAmount,
				item.OriginalTotal, item.MarginalizedUnitPrice, item.MarginalizedTotal,
				item.ShowSubPrices, item.DiscountEnabled, item.DiscountPercent,
				item.ListUnitPrice); err != nil {
				t.Fatalf("insert legacy item %d: %v", item.ItemNo, err)
			}
		} else {
			if _, err := database.pool.Exec(ctx, fmt.Sprintf(`
				INSERT INTO %s.quotation_revision_items (
					revision_id, item_no, description, qty, uom, unit_price,
					margin_enabled, margin_percent, margin_amount, original_total,
					marginalized_unit_price, marginalized_total, show_sub_prices,
					discount_enabled, discount_percent, list_unit_price
				) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`, schema),
				revisionID, item.ItemNo, item.Description, item.Qty, item.UoM,
				item.UnitPrice, item.MarginEnabled, item.MarginPercent, item.MarginAmount,
				item.OriginalTotal, item.MarginalizedUnitPrice, item.MarginalizedTotal,
				item.ShowSubPrices, item.DiscountEnabled, item.DiscountPercent,
				item.ListUnitPrice); err != nil {
				t.Fatalf("insert legacy item %d: %v", item.ItemNo, err)
			}
		}
	}

	if hasOrg {
		if _, err := database.pool.Exec(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotation_revision_totals (
				org_id, revision_id, original_subtotal, original_discount, original_grand_total,
				marginalized_subtotal, marginalized_discount, marginalized_grand_total,
				tax_amount, marginalized_grand_after_tax, profit_amount, nett_profit,
				ppn_amount, customer_grand_total
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, schema),
			orgID, revisionID, totals.OriginalSubtotal, totals.OriginalDiscount,
			totals.OriginalGrand, totals.MarginalizedSubtotal, totals.MarginalizedDiscount,
			totals.MarginalizedGrand, totals.TaxAmount, totals.MarginalizedGrandAfterTax,
			totals.ProfitAmount, totals.NettProfit, totals.PpnAmount,
			totals.CustomerGrandTotal); err != nil {
			t.Fatalf("insert legacy totals: %v", err)
		}
	} else {
		if _, err := database.pool.Exec(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotation_revision_totals (
				revision_id, original_subtotal, original_discount, original_grand_total,
				marginalized_subtotal, marginalized_discount, marginalized_grand_total,
				tax_amount, marginalized_grand_after_tax, profit_amount, nett_profit,
				ppn_amount, customer_grand_total
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, schema),
			revisionID, totals.OriginalSubtotal, totals.OriginalDiscount,
			totals.OriginalGrand, totals.MarginalizedSubtotal, totals.MarginalizedDiscount,
			totals.MarginalizedGrand, totals.TaxAmount, totals.MarginalizedGrandAfterTax,
			totals.ProfitAmount, totals.NettProfit, totals.PpnAmount,
			totals.CustomerGrandTotal); err != nil {
			t.Fatalf("insert legacy totals: %v", err)
		}
	}

	return QuotationRecord{
		UUID:             uuid,
		ShortID:          shortID,
		CustomerAddress:  "Jl. Legacy",
		RecipientName:    "Recipient",
		RecipientAddress: "Jl. Recipient",
		Incoterm:         "CIF",
		ValidityDays:     30,
		PaymentTermDays:  45,
		LeadTimeDays:     10,
		TaxZone:          "FTZ",
		Currency:         "IDR",
		Items:            items,
		Totals:           totals,
		QuotationSummary: QuotationSummary{
			ID:             quotationID,
			QuoteNumber:    quoteNumber,
			RevisionNumber: 0,
			CustomerName:   customerName,
			Subject:        subject,
			GrandTotal:     totals.CustomerGrandTotal,
		},
		CustomerCode: customerCode,
	}
}

func seedOrgProfile(t *testing.T, database *Store, orgID, legalName string) {
	t.Helper()
	ctx := ContextWithOrg(context.Background(), orgID)
	schema := database.configSchema()
	if _, err := database.pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.company_uom (org_id, value, label, sort_order)
		VALUES ($1, 'Lot', 'Lot', 1)
		ON CONFLICT (org_id, value) DO NOTHING`, schema), orgID); err != nil {
		t.Fatalf("seed organization units: %v", err)
	}
	if _, err := database.pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.company_profile (org_id, legal_name, canonical_uom)
		VALUES ($1, $2, 'Lot')
		ON CONFLICT (org_id) DO NOTHING`, schema), orgID, legalName); err != nil {
		t.Fatalf("seed organization profile: %v", err)
	}
}

func seedQuotationInOrg(
	t *testing.T,
	database *Store,
	ctx context.Context,
	customerCode int16,
	customerName, subject string,
	cost, sell int64,
) QuotationRecord {
	t.Helper()
	record, err := database.SaveRevision(ctx, RevisionDraft{
		CustomerCode:     customerCode,
		CustomerName:     customerName,
		CustomerAddress:  "Jl. Organization",
		RecipientName:    "Recipient",
		RecipientAddress: "Jl. Recipient",
		Subject:          subject,
		Incoterm:         "CIF",
		ValidityDays:     30,
		PaymentTermDays:  45,
		LeadTimeDays:     10,
		TaxZone:          "FTZ",
		TaxType:          "Goods",
		Currency:         "IDR",
		HTMLSnapshot:     "<html>organization fixture</html>",
		Items: []RevisionItem{{
			ItemNo:                1,
			Description:           subject,
			Qty:                   1,
			UoM:                   "Pc",
			UnitPrice:             cost,
			OriginalTotal:         cost,
			MarginalizedUnitPrice: sell,
			MarginalizedTotal:     sell,
			ListUnitPrice:         sell,
		}},
		Totals: RevisionTotals{
			OriginalSubtotal:          cost,
			OriginalGrand:             cost,
			MarginalizedSubtotal:      sell,
			MarginalizedGrand:         sell,
			MarginalizedGrandAfterTax: sell,
			CustomerGrandTotal:        sell,
		},
	})
	if err != nil {
		t.Fatalf("seed quotation in organization: %v", err)
	}
	return record
}
