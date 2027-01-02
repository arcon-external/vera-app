package store

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func seedRecipientCompanyColumnOnLegacySchema(t *testing.T, pool *pgxpool.Pool, schema string) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), fmt.Sprintf(
		`ALTER TABLE %s.quotation_revisions
		 ADD COLUMN IF NOT EXISTS recipient_company TEXT NOT NULL DEFAULT ''`,
		quoteIdentifier(schema))); err != nil {
		t.Fatalf("seed the recipient_company column on the legacy schema: %v", err)
	}
}

func TestRecipientCompanySnapshotMigration(t *testing.T) {
	migrations, err := loadMigrations("vera_test")
	if err != nil {
		t.Fatalf("load migrations: %v", err)
	}
	var snapshot string
	for _, migration := range migrations {
		if migration.version == 45 {
			snapshot = migration.sql
			break
		}
	}
	if snapshot == "" {
		t.Fatal("migration 45 is missing")
	}
	for _, want := range []string{"recipient_company", "ADD COLUMN IF NOT EXISTS", "NOT NULL DEFAULT ''"} {
		if !strings.Contains(snapshot, want) {
			t.Errorf("migration 45 missing %q:\n%s", want, snapshot)
		}
	}

	database := openTestSchema(t, "vera_test_recipient_company_migration")
	ctx := testOrgCtx(t, database)
	orgID := testOrgID(t, database)
	schema := database.configSchema()
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}

	var customerID int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT id FROM %s.customers WHERE customer_code = 2`, schema)).Scan(&customerID); err != nil {
		t.Fatalf("seeded customer: %v", err)
	}
	var quotationID int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotations (org_id, quote_number, customer_id)
		VALUES ($1, '15029997', $2) RETURNING id`, schema), orgID, customerID).Scan(&quotationID); err != nil {
		t.Fatalf("insert quotation: %v", err)
	}
	var revisionID int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotation_revisions
			(org_id, quotation_id, revision_number, recipient_name, recipient_address, subject,
			 incoterm, validity_days, payment_term_days, lead_time_days,
			 discount_percent, tax_zone, tax_category, tax_rate_bps)
		VALUES ($1, $2, 0, 'r', 'a', 's', 'EXW', 30, 30, 30, 0, 'FTZ', '', 0)
		RETURNING id`, schema), orgID, quotationID).Scan(&revisionID); err != nil {
		t.Fatalf("insert revision without the snapshot column: %v", err)
	}

	var stored string
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT recipient_company FROM %s.quotation_revisions WHERE id = $1`, schema),
		revisionID).Scan(&stored); err != nil {
		t.Fatalf("read recipient_company: %v", err)
	}
	if stored != "" {
		t.Errorf("legacy revision snapshot = %q; want the empty default", stored)
	}
}
