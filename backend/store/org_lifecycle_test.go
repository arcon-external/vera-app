package store

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var orgLifecycleTenantTables = []string{
	"team_members",
	"teams",
	"approval_requests",
	"approval_reviews",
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
	"users",
}

var orgLifecycleExcludedExportTables = map[string]bool{
	"sessions":            true,
	"invite_tokens":       true,
	"deletion_challenges": true,
}

type orgLifecycleFixture struct {
	orgID                string
	tag                  string
	marker               string
	userID               int64
	customerID           int64
	quotationID          int64
	revisionID           int64
	purchaseOrderID      int64
	correctionID         int64
	quotationDocumentID  int64
	purchaseOrderDocID   int64
	logoBytes            []byte
	avatarBytes          []byte
	quotationPDF         []byte
	purchaseOrderPDF     []byte
	passwordHash         string
	email                string
	sessionTokenHash     string
	inviteTokenHash      string
	challengeFingerprint string
}

func orgLifecycleSHA256(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func orgLifecycleShortIDs(marker string) (string, string) {
	sum := sha256.Sum256([]byte(marker))
	return hex.EncodeToString(sum[:8]), hex.EncodeToString(sum[8:16])
}

func seedOrgLifecycleFixture(
	t *testing.T,
	database *Store,
	orgID, tag, marker string,
	customerCode int16,
) orgLifecycleFixture {
	t.Helper()
	fixture := orgLifecycleFixture{
		orgID:                orgID,
		tag:                  tag,
		marker:               marker,
		logoBytes:            []byte("\x89PNG\r\n\x1a\n" + marker + "-logo"),
		avatarBytes:          []byte("\x89PNG\r\n\x1a\n" + marker + "-avatar"),
		quotationPDF:         []byte("%PDF-1.4 " + marker + " quotation"),
		purchaseOrderPDF:     []byte("%PDF-1.4 " + marker + " purchase-order"),
		passwordHash:         "raw-password-hash-" + marker,
		email:                marker + "-user@example.com",
		sessionTokenHash:     "session-token-hash-" + marker,
		inviteTokenHash:      "invite-token-hash-" + marker,
		challengeFingerprint: "challenge-fingerprint-" + marker,
	}
	shortID, replacedShortID := orgLifecycleShortIDs(marker)
	ctx := context.Background()
	schema := database.configSchema()
	if err := database.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		tx, err := conn.Begin(ctx)
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback(ctx) }()

		exec := func(label, query string, args ...any) error {
			if _, err := tx.Exec(ctx, query, args...); err != nil {
				return fmt.Errorf("%s: %w", label, err)
			}
			return nil
		}

		tagResult, err := tx.Exec(ctx, fmt.Sprintf(`
			UPDATE %s.company_profile
			SET legal_name = $1, address = $2, logo_bytes = $3, logo_mime = 'image/png',
			    updated_at = NOW()
			WHERE org_id = $4`, schema),
			"PT "+marker+" Legal", "Address "+marker, fixture.logoBytes, orgID)
		if err != nil {
			return fmt.Errorf("update company_profile: %w", err)
		}
		if tagResult.RowsAffected() != 1 {
			return fmt.Errorf("update company_profile affected %d rows; want 1", tagResult.RowsAffected())
		}

		if err := exec("insert company_uom", fmt.Sprintf(`
			INSERT INTO %s.company_uom (org_id, value, label, sort_order)
			VALUES ($1, $2, $2, 99)
			ON CONFLICT (org_id, value) DO NOTHING`, schema),
			orgID, "UOM-"+tag); err != nil {
			return err
		}
		if err := exec("insert company_labels", fmt.Sprintf(`
			INSERT INTO %s.company_labels (org_id, key, value)
			VALUES ($1, 'lifecycleLabel', $2)
			ON CONFLICT (org_id, key) DO UPDATE SET value = EXCLUDED.value`, schema),
			orgID, marker); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.users (org_id, email, display_name, password_hash, role, avatar, avatar_mime)
			VALUES ($1, $2, $3, $4, 'admin', $5, 'image/png')
			RETURNING id`, schema),
			orgID, fixture.email, "User "+marker, fixture.passwordHash, fixture.avatarBytes).Scan(&fixture.userID); err != nil {
			return fmt.Errorf("insert users: %w", err)
		}
		var teamID int64
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.teams (org_id, name)
			VALUES ($1, $2)
			RETURNING id`, schema),
			orgID, "Team "+marker).Scan(&teamID); err != nil {
			return fmt.Errorf("insert teams: %w", err)
		}
		if err := exec("insert team_members", fmt.Sprintf(`
			INSERT INTO %s.team_members (org_id, team_id, user_id, team_role)
			VALUES ($1, $2, $3, 'supervisor')`, schema),
			orgID, teamID, fixture.userID); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.customers (org_id, customer_code, legal_name)
			VALUES ($1, $2, $3)
			RETURNING id`, schema),
			orgID, customerCode, "Customer "+marker).Scan(&fixture.customerID); err != nil {
			return fmt.Errorf("insert customers: %w", err)
		}
		if err := exec("insert customer_addresses", fmt.Sprintf(`
			INSERT INTO %s.customer_addresses (org_id, customer_id, address, is_primary)
			VALUES ($1, $2, $3, TRUE)`, schema),
			orgID, fixture.customerID, "Address "+marker); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotations (org_id, quote_number, customer_id)
			VALUES ($1, $2, $3)
			RETURNING id`, schema),
			orgID, "Q-"+marker, fixture.customerID).Scan(&fixture.quotationID); err != nil {
			return fmt.Errorf("insert quotations: %w", err)
		}
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotation_revisions (
				org_id, quotation_id, revision_number, recipient_name, recipient_address,
				subject, incoterm, validity_days, payment_term_days, lead_time_days,
				discount_percent, tax_zone, tax_rate_bps, short_id
			) VALUES ($1, $2, 0, $3, $4, $5, 'CIF', 30, 45, 10, 0, 'FTZ', 0, $6)
			RETURNING id`, schema),
			orgID, fixture.quotationID, "Recipient "+marker, "Recipient Address "+marker,
			"Subject "+marker, shortID).Scan(&fixture.revisionID); err != nil {
			return fmt.Errorf("insert quotation_revisions: %w", err)
		}
		var quotationItemID int64
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotation_revision_items (
				org_id, revision_id, item_no, description, qty, uom, unit_price,
				margin_percent, margin_amount, original_total,
				marginalized_unit_price, marginalized_total
			) VALUES ($1, $2, 1, $3, 1, 'Pc', 100, 0, 0, 100, 100, 100)
			RETURNING id`, schema),
			orgID, fixture.revisionID, "Item "+marker).Scan(&quotationItemID); err != nil {
			return fmt.Errorf("insert quotation_revision_items: %w", err)
		}
		var quotationSubItemID int64
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotation_revision_sub_items (
				org_id, revision_item_id, sub_no, description, qty, uom, unit_cost,
				margin_percent, unit_price, margin_amount, total
			) VALUES ($1, $2, 1, $3, 1, 'Pc', 0, 0, 0, 0, 0)
			RETURNING id`, schema),
			orgID, quotationItemID, "Sub "+marker).Scan(&quotationSubItemID); err != nil {
			return fmt.Errorf("insert quotation_revision_sub_items: %w", err)
		}
		if err := exec("insert quotation_revision_sub_sub_items", fmt.Sprintf(`
			INSERT INTO %s.quotation_revision_sub_sub_items (
				org_id, revision_sub_item_id, sub_sub_no, description
			) VALUES ($1, $2, 1, $3)`, schema),
			orgID, quotationSubItemID, "Sub sub "+marker); err != nil {
			return err
		}
		if err := exec("insert quotation_revision_totals", fmt.Sprintf(`
			INSERT INTO %s.quotation_revision_totals (
				org_id, revision_id, original_subtotal, original_discount, original_grand_total,
				marginalized_subtotal, marginalized_discount, marginalized_grand_total,
				tax_amount, marginalized_grand_after_tax, profit_amount, nett_profit
			) VALUES ($1, $2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)`, schema),
			orgID, fixture.revisionID); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotation_documents (
				org_id, revision_id, html_snapshot, pdf_data, pdf_path, sha256
			) VALUES ($1, $2, $3, $4, NULL, $5)
			RETURNING id`, schema),
			orgID, fixture.revisionID, "<html>"+marker+"</html>", fixture.quotationPDF,
			orgLifecycleSHA256(fixture.quotationPDF)).Scan(&fixture.quotationDocumentID); err != nil {
			return fmt.Errorf("insert quotation_documents: %w", err)
		}
		if err := exec("insert quotation_drafts", fmt.Sprintf(`
			INSERT INTO %s.quotation_drafts (
				org_id, user_id, label, subject, customer_name, customer_id, payload
			) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`, schema),
			orgID, fixture.userID, "Draft "+marker, "Draft subject "+marker,
			"Customer "+marker, fixture.customerID,
			fmt.Sprintf(`{"marker":"%s"}`, marker)); err != nil {
			return err
		}
		if err := exec("insert quotation_closure_events", fmt.Sprintf(`
			INSERT INTO %s.quotation_closure_events (
				org_id, quotation_id, action, reason, actor_id
			) VALUES ($1, $2, 'close', $3, $4)`, schema),
			orgID, fixture.quotationID, "Closed "+marker, fixture.userID); err != nil {
			return err
		}
		if err := exec("insert quotation_superseded_verifications", fmt.Sprintf(`
			INSERT INTO %s.quotation_superseded_verifications (
				org_id, short_id, quotation_id, revision_number, quote_number,
				recipient_name, recipient_company, recipient_address, subject, incoterm,
				validity_days, payment_term_days, lead_time_days, discount_percent,
				currency, issuer_name, subtotal, discount_amount, ppn_amount, grand_total,
				items, signature, sig_key_id, canonical_sha256, issued_at,
				superseded_by, superseded_by_name, replaced_by_short_id, reason
			) VALUES (
				$1, $2, $3, 0, $4, $5, $6, $7, $8, 'CIF', 30, 45, 10, 0,
				'IDR', $9, 0, 0, 0, 0, '[]'::jsonb, $10, $11, $12, NOW(),
				$13, $14, $15, $16
			)`, schema),
			orgID, shortID, fixture.quotationID, "Q-"+marker,
			"Recipient "+marker, "Recipient Co "+marker, "Recipient Address "+marker,
			"Subject "+marker, "Issuer "+marker, "sig-"+marker, "sig-key-"+tag,
			orgLifecycleSHA256([]byte(marker)), fixture.userID, "User "+marker,
			replacedShortID, "Reason "+marker); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.purchase_orders (
				org_id, quotation_id, source_revision, state, customer_id, customer_name,
				billing_address, contact_email, received_date, currency, tax_zone,
				created_by, updated_by
			) VALUES ($1, $2, 0, 'draft', $3, $4, $5, $6, DATE '2026-01-15', 'IDR', 'FTZ', $7, $7)
			RETURNING id`, schema),
			orgID, fixture.quotationID, fixture.customerID, "Customer "+marker,
			"Billing "+marker, fixture.email, fixture.userID).Scan(&fixture.purchaseOrderID); err != nil {
			return fmt.Errorf("insert purchase_orders: %w", err)
		}
		var purchaseOrderItemID int64
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.purchase_order_items (
				org_id, purchase_order_id, line_number, description, quotation_item_no,
				quantity_scaled, uom, unit_price_minor, gross_minor, discount_minor, net_minor
			) VALUES ($1, $2, 1, $3, 1, 1, 'Pc', 100, 100, 0, 100)
			RETURNING id`, schema),
			orgID, fixture.purchaseOrderID, "PO line "+marker).Scan(&purchaseOrderItemID); err != nil {
			return fmt.Errorf("insert purchase_order_items: %w", err)
		}
		if err := exec("insert purchase_order_item_groups", fmt.Sprintf(`
			INSERT INTO %s.purchase_order_item_groups (
				org_id, purchase_order_id, display_order, title
			) VALUES ($1, $2, 1, $3)`, schema),
			orgID, fixture.purchaseOrderID, "Group "+marker); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.purchase_order_documents (
				org_id, purchase_order_id, version, pdf_data, sha256, size_bytes,
				content_type, original_filename, uploaded_by, active
			) VALUES ($1, $2, 1, $3, $4, $5, 'application/pdf', $6, $7, TRUE)
			RETURNING id`, schema),
			orgID, fixture.purchaseOrderID, fixture.purchaseOrderPDF,
			orgLifecycleSHA256(fixture.purchaseOrderPDF), len(fixture.purchaseOrderPDF),
			"po-"+marker+".pdf", fixture.userID).Scan(&fixture.purchaseOrderDocID); err != nil {
			return fmt.Errorf("insert purchase_order_documents: %w", err)
		}
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.purchase_order_corrections (
				org_id, purchase_order_id, previous_version, resulting_version,
				kind, state, reason, actor, quotation_id, source_revision,
				quote_number, customer_id, customer_name, currency, tax_zone,
				received_date
			) VALUES (
				$1, $2, 1, 2, 'correction', 'draft', $3, $4, $5, 0,
				$6, $7, $8, 'IDR', 'FTZ', DATE '2026-01-15'
			)
			RETURNING id`, schema),
			orgID, fixture.purchaseOrderID, "Correction "+marker, fixture.userID,
			fixture.quotationID, "Q-"+marker, fixture.customerID,
			"Customer "+marker).Scan(&fixture.correctionID); err != nil {
			return fmt.Errorf("insert purchase_order_corrections: %w", err)
		}
		if err := exec("insert purchase_order_correction_item_groups", fmt.Sprintf(`
			INSERT INTO %s.purchase_order_correction_item_groups (
				org_id, correction_id, display_order, title,
				ordered_quantity_scaled, ordered_uom
			) VALUES ($1, $2, 1, $3, 1, 'Pc')`, schema),
			orgID, fixture.correctionID, "Correction group "+marker); err != nil {
			return err
		}
		if err := exec("insert purchase_order_correction_items", fmt.Sprintf(`
			INSERT INTO %s.purchase_order_correction_items (
				org_id, correction_id, line_number, description, quantity_scaled, uom,
				unit_price_minor, gross_minor, discount_minor, net_minor
			) VALUES ($1, $2, 1, $3, 1, 'Pc', 100, 100, 0, 100)`, schema),
			orgID, fixture.correctionID, "Correction line "+marker); err != nil {
			return err
		}
		if err := exec("insert purchase_order_correction_allocations", fmt.Sprintf(`
			INSERT INTO %s.purchase_order_correction_allocations (
				org_id, correction_id, line_number, quotation_id, source_revision,
				source_revision_id, quotation_item_no, quantity_scaled,
				quoted_unit_price_minor, revenue_minor
			) VALUES ($1, $2, 1, $3, 0, $4, 1, 1, 100, 100)`, schema),
			orgID, fixture.correctionID, fixture.quotationID, fixture.revisionID); err != nil {
			return err
		}
		if err := exec("insert purchase_order_source_repairs", fmt.Sprintf(`
			INSERT INTO %s.purchase_order_source_repairs (
				org_id, correction_id, previous_quotation_id, previous_source_revision,
				previous_customer_id, new_quotation_id, new_source_revision, new_customer_id
			) VALUES ($1, $2, $3, 0, $4, $3, 1, $4)`, schema),
			orgID, fixture.correctionID, fixture.quotationID, fixture.customerID); err != nil {
			return err
		}
		if err := exec("insert purchase_order_source_repair_decisions", fmt.Sprintf(`
			INSERT INTO %s.purchase_order_source_repair_decisions (
				org_id, correction_id, key, choice
			) VALUES ($1, $2, 'header:paymentTerms', 'po')`, schema),
			orgID, fixture.correctionID); err != nil {
			return err
		}
		if err := exec("insert purchase_order_allocations", fmt.Sprintf(`
			INSERT INTO %s.purchase_order_allocations (
				org_id, purchase_order_id, purchase_order_item_id, quotation_id,
				source_revision, source_revision_id, quotation_item_no, quantity_scaled,
				quoted_unit_price_minor, revenue_minor
			) VALUES ($1, $2, $3, $4, 0, $5, 1, 1, 100, 100)`, schema),
			orgID, fixture.purchaseOrderID, purchaseOrderItemID, fixture.quotationID,
			fixture.revisionID); err != nil {
			return err
		}
		if err := exec("insert purchase_order_line_aliases", fmt.Sprintf(`
			INSERT INTO %s.purchase_order_line_aliases (
				org_id, purchase_order_id, client_key, owner_line_id
			) VALUES ($1, $2, $3, $4)`, schema),
			orgID, fixture.purchaseOrderID, "client:"+tag+"-line-1", purchaseOrderItemID); err != nil {
			return err
		}
		var reconciliationSessionID int64
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.purchase_order_reconciliation_sessions (
				org_id, purchase_order_id, source_quotation_id, source_revision,
				source_revision_id, generation, active, readonly, po_version,
				line_identities, created_by
			) VALUES ($1, $2, $3, 0, $4, 1, TRUE, FALSE, 1, '[]'::jsonb, $5)
			RETURNING id`, schema),
			orgID, fixture.purchaseOrderID, fixture.quotationID, fixture.revisionID,
			fixture.userID).Scan(&reconciliationSessionID); err != nil {
			return fmt.Errorf("insert purchase_order_reconciliation_sessions: %w", err)
		}
		if err := exec("insert purchase_order_reconciliation_items", fmt.Sprintf(`
			INSERT INTO %s.purchase_order_reconciliation_items (
				org_id, session_id, purchase_order_id, key, field, kind, label,
				status, actor_id, history
			) VALUES ($1, $2, $3, 'item-1', 'total', 'difference', $4, 'unresolved', $5, '[]'::jsonb)`, schema),
			orgID, reconciliationSessionID, fixture.purchaseOrderID,
			"Total "+marker, fixture.userID); err != nil {
			return err
		}
		var approvalRequestID int64
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.approval_requests (
				org_id, team_id, document_type, document_id, document_label,
				content_hash, submitted_by, status, decided_at, decided_by,
				decision_feedback
			) VALUES ($1, $2, 'purchase_order', $3, $4, $5, $6, 'approved', NOW(), $6, $7)
			RETURNING id`, schema),
			orgID, teamID, fixture.purchaseOrderID, "PO "+marker,
			orgLifecycleSHA256([]byte(marker+"-approval")), fixture.userID,
			"Approved "+marker).Scan(&approvalRequestID); err != nil {
			return fmt.Errorf("insert approval_requests: %w", err)
		}
		if err := exec("insert approval_reviews", fmt.Sprintf(`
			INSERT INTO %s.approval_reviews (
				org_id, request_id, reviewer_id, decision, feedback
			) VALUES ($1, $2, $3, 'approved', $4)`, schema),
			orgID, approvalRequestID, fixture.userID, "Reviewed "+marker); err != nil {
			return err
		}
		if err := exec("insert sessions", fmt.Sprintf(`
			INSERT INTO %s.sessions (
				org_id, user_id, token_hash, expires_at, absolute_expires_at,
				last_seen_at, remembered
			) VALUES ($1, $2, $3, NOW() + INTERVAL '1 day', NOW() + INTERVAL '2 days', NOW(), TRUE)`, schema),
			orgID, fixture.userID, fixture.sessionTokenHash); err != nil {
			return err
		}
		if err := exec("insert invite_tokens", fmt.Sprintf(`
			INSERT INTO %s.invite_tokens (org_id, user_id, token_hash, expires_at)
			VALUES ($1, $2, $3, NOW() + INTERVAL '1 day')`, schema),
			orgID, fixture.userID, fixture.inviteTokenHash); err != nil {
			return err
		}
		if err := exec("insert deletion_challenges", fmt.Sprintf(`
			INSERT INTO %s.deletion_challenges (
				org_id, target_type, target_id, scope, fingerprint,
				letters_sha256, created_by, expires_at
			) VALUES ($1, 'quotation', $2, 'chain', $3, $4, $5, NOW() + INTERVAL '1 day')`, schema),
			orgID, fixture.quotationID, fixture.challengeFingerprint,
			orgLifecycleSHA256([]byte(marker+"-letters")), fixture.userID); err != nil {
			return err
		}
		if err := exec("insert deletion_audits", fmt.Sprintf(`
			INSERT INTO %s.deletion_audits (
				org_id, target_type, target_id, target_uuid, document_number,
				source_reference, scope, reason, actor
			) VALUES ($1, 'quotation', $2, gen_random_uuid(), $3, $4, 'chain', $5, $6)`, schema),
			orgID, fixture.quotationID, "DOC-"+marker, "SRC-"+marker,
			"Reason "+marker, fixture.userID); err != nil {
			return err
		}
		if err := exec("insert deletion_requests", fmt.Sprintf(`
			INSERT INTO %s.deletion_requests (org_id, user_id)
			VALUES ($1, $2)`, schema), orgID, fixture.userID); err != nil {
			return err
		}
		if err := exec("insert email_change_requests", fmt.Sprintf(`
			INSERT INTO %s.email_change_requests (org_id, user_id, proposed_email)
			VALUES ($1, $2, $3)`, schema),
			orgID, fixture.userID, marker+"-changed@example.com"); err != nil {
			return err
		}
		if err := exec("insert auth_audit", fmt.Sprintf(`
			INSERT INTO %s.auth_audit (org_id, actor_id, action, target_user_id, details)
			VALUES ($1, $2, $3, $2, $4)`, schema),
			orgID, fixture.userID, "lifecycle."+tag, "Details "+marker); err != nil {
			return err
		}
		if err := exec("insert sequence_counters", fmt.Sprintf(`
			INSERT INTO %s.sequence_counters (org_id, name, next_value)
			VALUES ($1, $2, 1)`, schema),
			orgID, "lifecycle-"+tag); err != nil {
			return err
		}
		return tx.Commit(ctx)
	}); err != nil {
		t.Fatalf("seed org lifecycle fixture %s: %v", tag, err)
	}
	return fixture
}

func orgLifecycleCount(t *testing.T, pool *pgxpool.Pool, schema, table, orgID string) int {
	t.Helper()
	var count int
	query := fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.%s WHERE org_id = $1",
		schema, quoteIdentifier(table))
	if err := pool.QueryRow(context.Background(), query, orgID).Scan(&count); err != nil {
		t.Fatalf("count %s rows: %v", table, err)
	}
	return count
}

func orgLifecycleSnapshot(t *testing.T, pool *pgxpool.Pool, schema, table, orgID string) string {
	t.Helper()
	var snapshot string
	query := fmt.Sprintf(`
		SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text), '[]'::jsonb)::text
		FROM %s.%s t
		WHERE t.org_id = $1`, schema, quoteIdentifier(table))
	if err := pool.QueryRow(context.Background(), query, orgID).Scan(&snapshot); err != nil {
		t.Fatalf("snapshot %s: %v", table, err)
	}
	return snapshot
}

func orgLifecycleTriggerStates(t *testing.T, pool *pgxpool.Pool, schemaName string) map[string]string {
	t.Helper()
	rows, err := pool.Query(context.Background(), `
		SELECT c.relname, tr.tgname, tr.tgenabled::text
		FROM pg_trigger tr
		JOIN pg_class c ON c.oid = tr.tgrelid
		JOIN pg_namespace n ON n.oid = c.relnamespace
		WHERE n.nspname = $1 AND NOT tr.tgisinternal
		ORDER BY c.relname, tr.tgname`, schemaName)
	if err != nil {
		t.Fatalf("read user trigger states: %v", err)
	}
	defer rows.Close()
	states := map[string]string{}
	for rows.Next() {
		var table, trigger, enabled string
		if err := rows.Scan(&table, &trigger, &enabled); err != nil {
			t.Fatalf("scan user trigger state: %v", err)
		}
		states[table+"."+trigger] = enabled
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("iterate user trigger states: %v", err)
	}
	if len(states) == 0 {
		t.Fatal("schema has no user triggers")
	}
	for name, enabled := range states {
		if enabled != "O" {
			t.Errorf("trigger %s tgenabled = %q; want O", name, enabled)
		}
	}
	return states
}

func orgLifecycleAssetByPath(assets []ExportAsset, path string) (ExportAsset, bool) {
	for _, asset := range assets {
		if asset.Path == path {
			return asset, true
		}
	}
	return ExportAsset{}, false
}

func TestOrgLifecycleExportAndHardDelete(t *testing.T) {
	handle := openTestDatabase(t, "vera_org_lifecycle")
	database := handle.Store
	baseCtx := context.Background()
	orgA := testOrgID(t, database)
	seedOrgProfile(t, database, orgA, "PT Lifecycle Alpha Org")
	orgB := createIsolatedOrg(t, database, "PT Lifecycle Beta Org")
	if orgA == orgB {
		t.Fatal("second organization reused the first organization id")
	}
	ctxA := ContextWithOrg(baseCtx, orgA)
	ctxB := ContextWithOrg(baseCtx, orgB)
	pool := ownerPool(t, database)
	schema := database.configSchema()

	if _, err := pool.Exec(baseCtx, fmt.Sprintf(
		"UPDATE %s.organizations SET name = $1 WHERE id = $2", schema),
		"PT Lifecycle Alpha Org", orgA); err != nil {
		t.Fatalf("rename organization A: %v", err)
	}
	if _, err := pool.Exec(baseCtx, fmt.Sprintf(`
		INSERT INTO %s.signing_keys (key_id, public_key)
		VALUES ('lifecycle-shared-key', 'SHARED_SIGNING_KEY_SECRET')
		ON CONFLICT (key_id) DO NOTHING`, schema)); err != nil {
		t.Fatalf("seed shared signing key: %v", err)
	}

	alpha := seedOrgLifecycleFixture(
		t, database, orgA, "alpha", "lifecycle-alpha-7f3a", 61)
	beta := seedOrgLifecycleFixture(
		t, database, orgB, "beta", "lifecycle-beta-9c2e", 62)

	exportedB, err := database.ExportOrganizationData(ctxB)
	if err != nil {
		t.Fatalf("export organization B: %v", err)
	}
	if exportedB.Organization.ID != orgB || exportedB.Organization.OrgID != orgB ||
		exportedB.Organization.Name != "PT Lifecycle Beta Org" {
		t.Errorf("exported organization = %+v; want organization B", exportedB.Organization)
	}

	expectedExportTables := 0
	for _, table := range orgLifecycleTenantTables {
		if orgLifecycleExcludedExportTables[table] {
			continue
		}
		expectedExportTables++
		rows, ok := exportedB.Tables[table]
		if !ok {
			t.Errorf("export missing table %s", table)
			continue
		}
		if rows == nil {
			t.Errorf("export table %s has nil rows; want non-nil slice", table)
		}
		if len(rows) == 0 {
			t.Errorf("export table %s has 0 rows for seeded organization B", table)
		}
		wantCount := orgLifecycleCount(t, pool, schema, table, orgB)
		if len(rows) != wantCount {
			t.Errorf("export table %s rows = %d; want %d", table, len(rows), wantCount)
		}
		for _, row := range rows {
			orgValue, ok := row["org_id"].(string)
			if !ok || !strings.EqualFold(orgValue, orgB) {
				t.Errorf("export table %s row org_id = %v; want %s", table, row["org_id"], orgB)
			}
		}
	}
	if len(exportedB.Tables) != expectedExportTables {
		t.Errorf("export table count = %d; want %d", len(exportedB.Tables), expectedExportTables)
	}
	for _, excluded := range []string{
		"sessions", "invite_tokens", "deletion_challenges",
		"signing_keys", "tax_rates", "schema_migrations", "organizations",
	} {
		if _, ok := exportedB.Tables[excluded]; ok {
			t.Errorf("export unexpectedly includes table %s", excluded)
		}
	}
	for _, row := range exportedB.Tables["users"] {
		if _, ok := row["password_hash"]; ok {
			t.Error("export users row contains password_hash")
		}
		if _, ok := row["avatar"]; ok {
			t.Error("export users row contains avatar")
		}
	}
	for _, row := range exportedB.Tables["company_profile"] {
		if _, ok := row["logo_bytes"]; ok {
			t.Error("export company_profile row contains logo_bytes")
		}
		if row["logo_mime"] != "image/png" {
			t.Errorf("export company_profile logo_mime = %v; want image/png", row["logo_mime"])
		}
	}
	for _, row := range exportedB.Tables["quotation_documents"] {
		if _, ok := row["pdf_data"]; ok {
			t.Error("export quotation_documents row contains pdf_data")
		}
	}
	for _, row := range exportedB.Tables["purchase_order_documents"] {
		if _, ok := row["pdf_data"]; ok {
			t.Error("export purchase_order_documents row contains pdf_data")
		}
	}

	tablesJSONBytes, err := json.Marshal(exportedB.Tables)
	if err != nil {
		t.Fatalf("marshal exported tables: %v", err)
	}
	tablesJSON := string(tablesJSONBytes)
	if !strings.Contains(tablesJSON, beta.marker) {
		t.Errorf("exported tables JSON does not contain organization B marker %q", beta.marker)
	}
	for _, forbidden := range []string{
		alpha.marker, alpha.email, orgA,
		base64.StdEncoding.EncodeToString(beta.logoBytes),
		base64.StdEncoding.EncodeToString(beta.avatarBytes),
		hex.EncodeToString(beta.avatarBytes),
		base64.StdEncoding.EncodeToString(beta.quotationPDF),
		base64.StdEncoding.EncodeToString(beta.purchaseOrderPDF),
	} {
		if strings.Contains(tablesJSON, forbidden) {
			t.Errorf("exported tables JSON contains forbidden value %q", forbidden)
		}
	}

	fullJSONBytes, err := json.Marshal(exportedB)
	if err != nil {
		t.Fatalf("marshal full export: %v", err)
	}
	fullJSON := string(fullJSONBytes)
	for _, forbidden := range []string{
		`"password_hash"`, `"sessions"`, `"invite_tokens"`, `"deletion_challenges"`,
		`"signing_keys"`, `"tax_rates"`, `"schema_migrations"`,
		`"logo_bytes"`, `"pdf_data"`, `"avatar"`,
		beta.passwordHash, alpha.passwordHash,
		beta.sessionTokenHash, beta.inviteTokenHash, beta.challengeFingerprint,
		alpha.marker, alpha.email, orgA, "PT Lifecycle Alpha Org",
		"lifecycle-shared-key", "SHARED_SIGNING_KEY_SECRET",
	} {
		if strings.Contains(fullJSON, forbidden) {
			t.Errorf("export JSON contains forbidden value %q", forbidden)
		}
	}

	if len(exportedB.Assets) != 3 {
		t.Errorf("export assets = %d; want 3", len(exportedB.Assets))
	}
	logoAsset, ok := orgLifecycleAssetByPath(exportedB.Assets, "assets/company-logo.png")
	if !ok {
		t.Error("export assets missing assets/company-logo.png")
	} else {
		if logoAsset.MimeType != "image/png" {
			t.Errorf("logo asset mime = %q; want image/png", logoAsset.MimeType)
		}
		if !bytes.Equal(logoAsset.Data, beta.logoBytes) {
			t.Error("logo asset data does not match organization B logo bytes")
		}
	}
	quotationAssetPath := fmt.Sprintf("assets/quotations/%d.pdf", beta.quotationDocumentID)
	quotationAsset, ok := orgLifecycleAssetByPath(exportedB.Assets, quotationAssetPath)
	if !ok {
		t.Errorf("export assets missing %s", quotationAssetPath)
	} else {
		if quotationAsset.MimeType != "application/pdf" {
			t.Errorf("quotation asset mime = %q; want application/pdf", quotationAsset.MimeType)
		}
		if !bytes.Equal(quotationAsset.Data, beta.quotationPDF) {
			t.Error("quotation asset data does not match organization B quotation PDF bytes")
		}
	}
	purchaseOrderAssetPath := fmt.Sprintf(
		"assets/purchase-orders/%d-v1.pdf", beta.purchaseOrderDocID)
	purchaseOrderAsset, ok := orgLifecycleAssetByPath(exportedB.Assets, purchaseOrderAssetPath)
	if !ok {
		t.Errorf("export assets missing %s", purchaseOrderAssetPath)
	} else {
		if purchaseOrderAsset.MimeType != "application/pdf" {
			t.Errorf("purchase order asset mime = %q; want application/pdf", purchaseOrderAsset.MimeType)
		}
		if !bytes.Equal(purchaseOrderAsset.Data, beta.purchaseOrderPDF) {
			t.Error("purchase order asset data does not match organization B document bytes")
		}
	}

	repeatedB, err := database.ExportOrganizationData(ctxB)
	if err != nil {
		t.Fatalf("repeat export organization B: %v", err)
	}
	if !reflect.DeepEqual(exportedB, repeatedB) {
		t.Error("repeated organization export differs; want deterministic ordering and content")
	}

	alphaSnapshots := map[string]string{}
	for _, table := range orgLifecycleTenantTables {
		if count := orgLifecycleCount(t, pool, schema, table, orgB); count == 0 {
			t.Errorf("table %s has 0 organization B rows before delete; want seeded row", table)
		}
		if count := orgLifecycleCount(t, pool, schema, table, orgA); count == 0 {
			t.Errorf("table %s has 0 organization A rows before delete; want seeded row", table)
		}
		alphaSnapshots[table] = orgLifecycleSnapshot(t, pool, schema, table, orgA)
	}
	triggersBefore := orgLifecycleTriggerStates(t, pool, handle.Schema)

	if err := database.DeleteOrganizationData(baseCtx, orgB); err != nil {
		t.Fatalf("delete organization B: %v", err)
	}
	for _, table := range orgLifecycleTenantTables {
		if count := orgLifecycleCount(t, pool, schema, table, orgB); count != 0 {
			t.Errorf("table %s has %d organization B rows after delete; want 0", table, count)
		}
		if count := orgLifecycleCount(t, pool, schema, table, orgA); count == 0 {
			t.Errorf("table %s has 0 organization A rows after delete; want intact rows", table)
		}
		if snapshot := orgLifecycleSnapshot(t, pool, schema, table, orgA); snapshot != alphaSnapshots[table] {
			t.Errorf("table %s organization A data changed after deleting organization B", table)
		}
	}
	var organizationBCount int
	if err := pool.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.organizations WHERE id = $1", schema), orgB).Scan(&organizationBCount); err != nil {
		t.Fatalf("count deleted organization B: %v", err)
	}
	if organizationBCount != 0 {
		t.Errorf("deleted organization B rows remaining = %d; want 0", organizationBCount)
	}
	var organizationACount int
	if err := pool.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.organizations WHERE id = $1", schema), orgA).Scan(&organizationACount); err != nil {
		t.Fatalf("count organization A: %v", err)
	}
	if organizationACount != 1 {
		t.Errorf("organization A rows remaining = %d; want 1", organizationACount)
	}

	triggersAfter := orgLifecycleTriggerStates(t, pool, handle.Schema)
	if !reflect.DeepEqual(triggersBefore, triggersAfter) {
		t.Errorf("user trigger states changed after delete: before %v after %v", triggersBefore, triggersAfter)
	}

	exportedA, err := database.ExportOrganizationData(ctxA)
	if err != nil {
		t.Fatalf("export organization A after deleting organization B: %v", err)
	}
	exportedATablesJSON, err := json.Marshal(exportedA.Tables)
	if err != nil {
		t.Fatalf("marshal organization A tables: %v", err)
	}
	if !strings.Contains(string(exportedATablesJSON), alpha.marker) {
		t.Error("organization A export lost organization A data after deleting organization B")
	}
	if strings.Contains(string(exportedATablesJSON), beta.marker) {
		t.Error("organization A export contains deleted organization B data")
	}

	for _, malformed := range []string{
		"", "not-a-uuid", orgB + "0", " " + orgB, orgB + " ",
		"00000000-0000-0000-0000-00000000000g",
	} {
		if err := database.DeleteOrganizationData(baseCtx, malformed); err == nil {
			t.Errorf("DeleteOrganizationData(%q) succeeded; want error", malformed)
		}
	}
	if err := database.DeleteOrganizationData(baseCtx, orgB); err == nil {
		t.Fatal("second DeleteOrganizationData for deleted organization B succeeded; want error")
	} else if !errors.Is(err, pgx.ErrNoRows) {
		t.Errorf("second DeleteOrganizationData error = %v; want wrapped pgx.ErrNoRows", err)
	}
	triggersAfterFailure := orgLifecycleTriggerStates(t, pool, handle.Schema)
	if !reflect.DeepEqual(triggersBefore, triggersAfterFailure) {
		t.Errorf("user trigger states changed after rejected deletes: before %v after %v",
			triggersBefore, triggersAfterFailure)
	}
}
