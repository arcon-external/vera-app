package store

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
)

var organizationDeleteTableOrder = []string{
	"purchase_order_reconciliation_items",
	"purchase_order_reconciliation_sessions",
	"purchase_order_source_repair_decisions",
	"purchase_order_source_repairs",
	"purchase_order_correction_allocations",
	"purchase_order_correction_items",
	"purchase_order_correction_item_groups",
	"purchase_order_corrections",
	"purchase_order_allocations",
	"purchase_order_line_aliases",
	"purchase_order_documents",
	"purchase_order_items",
	"purchase_order_item_groups",
	"purchase_orders",
	"quotation_superseded_verifications",
	"quotation_closure_events",
	"quotation_documents",
	"quotation_revision_totals",
	"quotation_revision_sub_sub_items",
	"quotation_revision_sub_items",
	"quotation_revision_items",
	"quotation_revisions",
	"quotation_drafts",
	"quotations",
	"customer_addresses",
	"customers",
	"company_profile",
	"company_uom",
	"company_labels",
	"sequence_counters",
	"sessions",
	"invite_tokens",
	"deletion_challenges",
	"deletion_audits",
	"deletion_requests",
	"email_change_requests",
	"auth_audit",
	"approval_reviews",
	"approval_requests",
	"team_members",
	"teams",
	"users",
}

func (s *Store) DeleteOrganizationData(ctx context.Context, orgID string) error {
	if s == nil {
		return fmt.Errorf("Postgres store is not initialized")
	}
	if !uuidPattern.MatchString(orgID) {
		return fmt.Errorf("invalid organization id %q", orgID)
	}
	return s.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		tx, err := conn.Begin(ctx)
		if err != nil {
			return fmt.Errorf("begin organization delete transaction: %w", err)
		}
		defer func() { _ = tx.Rollback(ctx) }()

		schema := s.configSchema()
		var found int
		if err := tx.QueryRow(ctx, fmt.Sprintf(
			`SELECT 1 FROM %s.organizations WHERE id = $1`, schema), orgID).Scan(&found); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return fmt.Errorf("organization %s not found: %w", orgID, pgx.ErrNoRows)
			}
			return fmt.Errorf("check organization %s: %w", orgID, err)
		}

		triggerTables, err := organizationTriggerTables(ctx, tx, s.config.Schema)
		if err != nil {
			return err
		}
		for _, table := range triggerTables {
			if _, err := tx.Exec(ctx, fmt.Sprintf(
				"ALTER TABLE %s.%s DISABLE TRIGGER USER",
				schema, quoteIdentifier(table))); err != nil {
				return fmt.Errorf("disable triggers on %s: %w", table, err)
			}
		}
		for _, table := range organizationDeleteTableOrder {
			if _, err := tx.Exec(ctx, fmt.Sprintf(
				"DELETE FROM %s.%s WHERE org_id = $1",
				schema, quoteIdentifier(table)), orgID); err != nil {
				return fmt.Errorf("delete %s rows for organization %s: %w", table, orgID, err)
			}
		}
		tag, err := tx.Exec(ctx, fmt.Sprintf(
			"DELETE FROM %s.organizations WHERE id = $1", schema), orgID)
		if err != nil {
			return fmt.Errorf("delete organization %s: %w", orgID, err)
		}
		if tag.RowsAffected() != 1 {
			return fmt.Errorf(
				"delete organization %s: expected 1 row, deleted %d", orgID, tag.RowsAffected())
		}
		if _, err := tx.Exec(ctx, "SET CONSTRAINTS ALL IMMEDIATE"); err != nil {
			return fmt.Errorf("flush deferred constraints for organization %s: %w", orgID, err)
		}
		for _, table := range triggerTables {
			if _, err := tx.Exec(ctx, fmt.Sprintf(
				"ALTER TABLE %s.%s ENABLE TRIGGER USER",
				schema, quoteIdentifier(table))); err != nil {
				return fmt.Errorf("enable triggers on %s: %w", table, err)
			}
		}
		if err := tx.Commit(ctx); err != nil {
			return fmt.Errorf("commit organization delete: %w", err)
		}
		return nil
	})
}

func organizationTriggerTables(ctx context.Context, tx pgx.Tx, schemaName string) ([]string, error) {
	rows, err := tx.Query(ctx, `
		SELECT DISTINCT c.relname
		FROM pg_trigger tr
		JOIN pg_class c ON c.oid = tr.tgrelid
		JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE n.nspname = $1 AND NOT tr.tgisinternal
		ORDER BY c.relname`, schemaName)
	if err != nil {
		return nil, fmt.Errorf("list organization trigger tables: %w", err)
	}
	defer rows.Close()
	tables := []string{}
	for rows.Next() {
		var table string
		if err := rows.Scan(&table); err != nil {
			return nil, fmt.Errorf("scan organization trigger table: %w", err)
		}
		tables = append(tables, table)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate organization trigger tables: %w", err)
	}
	return tables, nil
}
