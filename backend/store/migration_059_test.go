package store

import (
	"context"
	"fmt"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestMigration059UpgradesPopulatedPre059Schema(t *testing.T) {
	dsn := testDSN(t)
	const schema = "vera_migration_059_populated"
	resetTestSchema(t, dsn, schema)
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("connect for migration 059 test: %v", err)
	}
	defer pool.Close()
	quoted := quoteIdentifier(schema)
	if _, err := pool.Exec(ctx, "CREATE SCHEMA "+quoted); err != nil {
		t.Fatalf("create schema: %v", err)
	}

	migrations, err := loadMigrations(schema)
	if err != nil {
		t.Fatalf("load migrations: %v", err)
	}
	var migration059 migration
	for _, item := range migrations {
		switch {
		case item.version < 59:
			if _, err := pool.Exec(ctx, item.sql); err != nil {
				t.Fatalf("apply migration %d (%s): %v", item.version, item.name, err)
			}
		case item.version == 59:
			migration059 = item
		}
	}
	if migration059.version != 59 {
		t.Fatal("migration 059 is missing")
	}

	var orgID string
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT id::text FROM %s.organizations ORDER BY created_at ASC, id ASC LIMIT 1`,
		quoted)).Scan(&orgID); err != nil {
		t.Fatalf("read seeded organization: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`UPDATE %s.company_profile SET legal_name = 'PT Populated Legacy', address = 'Jl. Legacy 1' WHERE id = 1`,
		quoted)); err != nil {
		t.Fatalf("populate company_profile: %v", err)
	}

	var userID int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.users (email, display_name, password_hash, role)
		VALUES ('populated@example.com', 'Populated User', 'hash', 'admin')
		RETURNING id`, quoted)).Scan(&userID); err != nil {
		t.Fatalf("populate users: %v", err)
	}

	var customerID int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.customers (customer_code, legal_name)
		VALUES (42, 'PT Populated Customer')
		RETURNING id`, quoted)).Scan(&customerID); err != nil {
		t.Fatalf("populate customers: %v", err)
	}

	var quotationID int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotations (quote_number, customer_id)
		VALUES ('MIG059-0001', $1)
		RETURNING id`, quoted), customerID).Scan(&quotationID); err != nil {
		t.Fatalf("populate quotations: %v", err)
	}

	var revisionID int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotation_revisions (
			quotation_id, revision_number, recipient_name, recipient_address, subject,
			incoterm, validity_days, payment_term_days, lead_time_days,
			discount_percent, tax_zone, tax_category, tax_rate_bps,
			short_id, currency, issuer_name, recipient_company
		) VALUES ($1, 0, 'Recipient', 'Address', 'Subject', 'EXW', 30, 30, 10,
			0, 'FTZ', '', 0, '0123456789abcdef', 'IDR', '', '')
		RETURNING id`, quoted), quotationID).Scan(&revisionID); err != nil {
		t.Fatalf("populate quotation_revisions: %v", err)
	}

	var orderID int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_orders (
			org_id, quotation_id, source_revision, state, customer_id, customer_name,
			received_date, currency, tax_zone, created_by, updated_by
		) VALUES ($1, $2, 0, 'draft', $3, 'PT Populated Customer',
			DATE '2026-01-15', 'IDR', 'FTZ', $4, $4)
		RETURNING id`, quoted), orgID, quotationID, customerID, userID).Scan(&orderID); err != nil {
		t.Fatalf("populate purchase_orders: %v", err)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_order_items (
			purchase_order_id, line_number, description, quantity_scaled, uom,
			unit_price_minor, gross_minor, discount_minor, net_minor
		) VALUES ($1, 1, 'Populated line', 10000, 'Pc', 1000, 1000, 0, 1000)`,
		quoted), orderID); err != nil {
		t.Fatalf("populate purchase_order_items: %v", err)
	}

	var correctionID int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_order_corrections (
			org_id, purchase_order_id, previous_version, resulting_version, kind, state,
			reason, actor, quotation_id, source_revision, quote_number, customer_id,
			customer_name, currency, tax_zone, tax_category, received_date
		) VALUES ($1, $2, 1, 2, 'source_repair', 'draft', 'Populated correction', $3,
			$4, 0, 'MIG059-0001', $5, 'PT Populated Customer', 'IDR', 'FTZ', '',
			DATE '2026-01-15')
		RETURNING id`, quoted), orgID, orderID, userID, quotationID, customerID).Scan(&correctionID); err != nil {
		t.Fatalf("populate purchase_order_corrections: %v", err)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_order_correction_item_groups (
			correction_id, display_order, title, ordered_quantity_scaled,
			ordered_uom, show_children_to_customer
		) VALUES ($1, 1, 'Package', 10000, 'Lot', FALSE)`, quoted), correctionID); err != nil {
		t.Fatalf("populate purchase_order_correction_item_groups: %v", err)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_order_correction_items (
			correction_id, line_number, description, quantity_scaled, uom,
			unit_price_minor, gross_minor, discount_minor, net_minor
		) VALUES ($1, 1, 'Populated line', 10000, 'Pc', 1000, 1000, 0, 1000)`,
		quoted), correctionID); err != nil {
		t.Fatalf("populate purchase_order_correction_items: %v", err)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_order_correction_allocations (
			correction_id, line_number, quotation_id, source_revision,
			source_revision_id, quotation_item_no, quotation_sub_no,
			quantity_scaled, source_uom, ordered_uom,
			quoted_unit_price_minor, revenue_minor, cost_unit_minor
		) VALUES ($1, 1, $2, 0, $3, 1, NULL, 10000, 'Pc', 'Pc', 1000, 1000, NULL)`,
		quoted), correctionID, quotationID, revisionID); err != nil {
		t.Fatalf("populate purchase_order_correction_allocations: %v", err)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_order_source_repairs (
			correction_id, previous_quotation_id, previous_source_revision,
			previous_quote_number, previous_customer_id, previous_customer_name,
			new_quotation_id, new_source_revision, new_quote_number,
			new_customer_id, new_customer_name
		) VALUES ($1, $2, 0, 'MIG059-0001', $3, 'PT Old', $2, 1, 'MIG059-0002', $3, 'PT New')`,
		quoted), correctionID, quotationID, customerID); err != nil {
		t.Fatalf("populate purchase_order_source_repairs: %v", err)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_order_source_repair_decisions (
			correction_id, key, choice
		) VALUES ($1, 'header:paymentTerms', 'po')`, quoted), correctionID); err != nil {
		t.Fatalf("populate purchase_order_source_repair_decisions: %v", err)
	}

	var sessionID int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_order_reconciliation_sessions (
			org_id, purchase_order_id, source_quotation_id, source_revision,
			source_revision_id, generation, active, readonly, po_version,
			line_identities, created_by
		) VALUES ($1, $2, $3, 0, $4, 1, TRUE, FALSE, 1, '[]'::jsonb, $5)
		RETURNING id`, quoted), orgID, orderID, quotationID, revisionID, userID).Scan(&sessionID); err != nil {
		t.Fatalf("populate purchase_order_reconciliation_sessions: %v", err)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_order_reconciliation_items (
			org_id, session_id, purchase_order_id, key, field, kind, label,
			status, actor_id, history
		) VALUES ($1, $2, $3, 'header:paymentTerms', 'header:paymentTerms', 'difference',
			'Payment terms', 'unresolved', $4, '[]'::jsonb)`,
		quoted), orgID, sessionID, orderID, userID); err != nil {
		t.Fatalf("populate purchase_order_reconciliation_items: %v", err)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotation_closure_events (quotation_id, action, reason, actor_id)
		VALUES ($1, 'close', 'Populated closure', $2)`, quoted), quotationID, userID); err != nil {
		t.Fatalf("populate quotation_closure_events: %v", err)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotation_superseded_verifications (
			short_id, quotation_id, revision_number, quote_number,
			recipient_name, recipient_company, recipient_address, subject, incoterm,
			validity_days, payment_term_days, lead_time_days, discount_percent,
			currency, issuer_name, subtotal, discount_amount, ppn_amount, grand_total,
			items, signature, sig_key_id, canonical_sha256, issued_at,
			replaced_by_short_id
		) VALUES ('fedcba9876543210', $1, 0, 'MIG059-0001',
			'Recipient', '', 'Address', 'Subject', 'EXW', 30, 30, 10, 0,
			'IDR', '', 0, 0, 0, 0, '[]'::jsonb, 'sig', 'key', repeat('a', 64), NOW(),
			'0123456789abcdef')`, quoted), quotationID); err != nil {
		t.Fatalf("populate quotation_superseded_verifications: %v", err)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.auth_audit (actor_id, action, details)
		VALUES ($1, 'populated.audit', 'seed')`, quoted), userID); err != nil {
		t.Fatalf("populate auth_audit: %v", err)
	}

	if _, err := pool.Exec(ctx, migration059.sql); err != nil {
		t.Fatalf("apply migration 059 to populated schema: %v", err)
	}

	tenantTables := []string{
		"customers", "customer_addresses", "quotations", "quotation_revisions",
		"quotation_revision_items", "quotation_revision_totals", "quotation_documents",
		"quotation_revision_sub_items", "quotation_revision_sub_sub_items",
		"quotation_drafts", "company_profile", "company_uom", "company_labels",
		"users", "sessions", "invite_tokens", "deletion_requests",
		"email_change_requests", "sequence_counters", "purchase_order_items",
		"purchase_order_correction_items", "purchase_order_source_repairs",
		"purchase_order_source_repair_decisions",
		"purchase_order_correction_allocations",
		"purchase_order_correction_item_groups", "quotation_closure_events",
		"quotation_superseded_verifications", "auth_audit",
	}
	if len(tenantTables) != 28 {
		t.Fatalf("tenant table list has %d tables; want 28", len(tenantTables))
	}
	assertSchema := func() {
		t.Helper()
		for _, table := range tenantTables {
			var isNullable string
			var columnDefault *string
			if err := pool.QueryRow(ctx, `
				SELECT is_nullable, column_default
				FROM information_schema.columns
				WHERE table_schema = $1 AND table_name = $2 AND column_name = 'org_id'`,
				schema, table).Scan(&isNullable, &columnDefault); err != nil {
				t.Fatalf("read %s.org_id column: %v", table, err)
			}
			if isNullable != "NO" {
				t.Errorf("%s.org_id is_nullable = %q; want NO", table, isNullable)
			}
			if columnDefault != nil {
				t.Errorf("%s.org_id column_default = %q; want NULL", table, *columnDefault)
			}
			var fkCount int
			if err := pool.QueryRow(ctx, `
				SELECT COUNT(*)
				FROM pg_constraint c
				JOIN pg_class t ON t.oid = c.conrelid
				JOIN pg_namespace n ON n.oid = t.relnamespace
				JOIN pg_class rt ON rt.oid = c.confrelid
				JOIN pg_namespace rn ON rn.oid = rt.relnamespace
				WHERE n.nspname = $1 AND t.relname = $2 AND c.contype = 'f'
				  AND rn.nspname = $1 AND rt.relname = 'organizations'
				  AND c.conkey @> ARRAY[(
				      SELECT attnum FROM pg_attribute
				      WHERE attrelid = t.oid AND attname = 'org_id'
				  )]::smallint[]`, schema, table).Scan(&fkCount); err != nil {
				t.Fatalf("read %s org foreign key: %v", table, err)
			}
			if fkCount == 0 {
				t.Errorf("%s has no foreign key on org_id referencing organizations", table)
			}
		}

		rows, err := pool.Query(ctx, `
			SELECT t.relname::text, tg.tgname, tg.tgenabled::text
			FROM pg_trigger tg
			JOIN pg_class t ON t.oid = tg.tgrelid
			JOIN pg_namespace n ON n.oid = t.relnamespace
			WHERE n.nspname = $1 AND NOT tg.tgisinternal`, schema)
		if err != nil {
			t.Fatalf("read user triggers: %v", err)
		}
		correctionTrigger := false
		for rows.Next() {
			var table, name, enabled string
			if err := rows.Scan(&table, &name, &enabled); err != nil {
				rows.Close()
				t.Fatalf("scan trigger: %v", err)
			}
			if enabled != "O" {
				t.Errorf("trigger %s on %s tgenabled = %q; want O", name, table, enabled)
			}
			if table == "purchase_order_correction_items" {
				correctionTrigger = true
			}
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			t.Fatalf("iterate triggers: %v", err)
		}
		rows.Close()
		if !correctionTrigger {
			t.Error("purchase_order_correction_items has no user trigger to verify re-enablement")
		}

		_, err = pool.Exec(ctx, fmt.Sprintf(`
			UPDATE %s.purchase_order_correction_items
			SET line_number = line_number
			WHERE correction_id = $1`, quoted), correctionID)
		if !isSQLState(t, err, "23514") {
			t.Fatalf("update after migration 059 = %v; want SQLSTATE 23514", err)
		}

		var legacy bool
		if err := pool.QueryRow(ctx, fmt.Sprintf(`
			SELECT legacy_unprefixed_objects FROM %s.organizations
			ORDER BY created_at ASC, id ASC LIMIT 1`, quoted)).Scan(&legacy); err != nil {
			t.Fatalf("read legacy organization flag: %v", err)
		}
		if !legacy {
			t.Error("legacy_unprefixed_objects = false on organization 1; want true")
		}
	}
	assertSchema()

	if _, err := pool.Exec(ctx, migration059.sql); err != nil {
		t.Fatalf("re-execute migration 059: %v", err)
	}
	assertSchema()
}
