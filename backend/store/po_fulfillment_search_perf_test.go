package store

import (
	"context"
	"fmt"
	"math"
	"sort"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// TestPurchaseOrderFulfillmentSearchPerformance seeds a deterministic scale
// fixture and measures the search read over 20 runs. The budget is part of the
// rc3 contract: the multi-field search must stay under 300 ms p95 without a
// pg_trgm extension or a new migration. The test also logs an EXPLAIN (ANALYZE,
// BUFFERS) plan for the search count so a regression report carries evidence,
// not only a number.
func TestPurchaseOrderFulfillmentSearchPerformance(t *testing.T) {
	database := openTestSchema(t, "vera_po_rc3_search_perf")
	ctx := context.Background()
	org, err := database.DefaultOrganization(ctx)
	if err != nil {
		t.Fatalf("default organization: %v", err)
	}
	orgCtx := ContextWithOrg(ctx, org.ID)
	user := poTestUser(t, database)
	schema := database.configSchema()
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}

	const (
		quotationCount = 2000
		leavesPerQuote = 8
		savedPOCount   = 1000
	)
	seedFulfillmentSearchScale(t, ctx, pool, schema, org.ID, user.ID,
		quotationCount, leavesPerQuote, savedPOCount)

	query := fulfillmentQuery("IDR", "all", "pump impeller", 1, 25)
	for run := 0; run < 2; run++ {
		if _, err := database.ReportPurchaseOrderFulfillment(orgCtx, query, fulfillmentNow()); err != nil {
			t.Fatalf("warm-up fulfillment search: %v", err)
		}
	}

	// Log the actual search count plan once. The same filter CTE feeds both the
	// count and the page, so this is the plan search predicates are measured on.
	filterSQL := purchaseOrderFulfillmentFilterSQL(schema)
	explainRows, err := pool.Query(ctx,
		"EXPLAIN (ANALYZE, BUFFERS) "+filterSQL+"\nSELECT COUNT(*) FROM filtered",
		org.ID, "IDR", "all", []string{"pump", "impeller"}, "2026-11-19")
	if err != nil {
		t.Fatalf("explain fulfillment search: %v", err)
	}
	for explainRows.Next() {
		var line string
		if err := explainRows.Scan(&line); err != nil {
			explainRows.Close()
			t.Fatalf("scan explain line: %v", err)
		}
		t.Logf("EXPLAIN %s", line)
	}
	if err := explainRows.Err(); err != nil {
		explainRows.Close()
		t.Fatalf("iterate explain plan: %v", err)
	}
	explainRows.Close()

	const runs = 20
	durations := make([]time.Duration, 0, runs)
	for run := 0; run < runs; run++ {
		started := time.Now()
		page, err := database.ReportPurchaseOrderFulfillment(orgCtx, query, fulfillmentNow())
		elapsed := time.Since(started)
		if err != nil {
			t.Fatalf("fulfillment search run %d: %v", run+1, err)
		}
		if page.Total != quotationCount || len(page.Quotations) != query.PageSize {
			t.Fatalf("fulfillment search run %d = total %d rows %d; want %d/%d",
				run+1, page.Total, len(page.Quotations), quotationCount, query.PageSize)
		}
		durations = append(durations, elapsed)
	}

	sorted := append([]time.Duration(nil), durations...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i] < sorted[j] })
	percentile := func(p float64) time.Duration {
		index := int(math.Ceil(p*float64(len(sorted)))) - 1
		if index < 0 {
			index = 0
		}
		if index >= len(sorted) {
			index = len(sorted) - 1
		}
		return sorted[index]
	}
	p50 := percentile(0.50)
	p95 := percentile(0.95)
	t.Logf("fulfillment search p50=%s p95=%s over %d runs (%d quotations x %d leaves + %d saved POs)",
		p50, p95, runs, quotationCount, leavesPerQuote, savedPOCount)
	if p95 >= 300*time.Millisecond {
		t.Errorf("fulfillment search p95 = %s; want under 300ms", p95)
	}
}

func seedFulfillmentSearchScale(
	t *testing.T,
	ctx context.Context,
	pool *pgxpool.Pool,
	schema, orgID string,
	userID int64,
	quotationCount, leavesPerQuote, savedPOCount int,
) {
	t.Helper()
	exec := func(label, sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("seed fulfillment search scale (%s): %v", label, err)
		}
	}

	exec("quotations", fmt.Sprintf(`
		INSERT INTO %[1]s.quotations (quote_number, customer_id, created_at, updated_at)
		SELECT 'PERF-' || lpad(g::text, 6, '0'),
		       (SELECT id FROM %[1]s.customers WHERE customer_code = 2),
		       NOW() - g * INTERVAL '1 minute',
		       NOW() - g * INTERVAL '1 minute'
		FROM generate_series(1, $1) AS g`, schema), quotationCount)

	exec("revisions", fmt.Sprintf(`
		INSERT INTO %[1]s.quotation_revisions (
			quotation_id, revision_number, recipient_name, recipient_address,
			subject, incoterm, validity_days, payment_term_days, lead_time_days,
			discount_percent, tax_zone, tax_category, tax_rate_bps,
			tax_type, service_category, currency, recipient_company, created_at
		)
		SELECT q.id, 0, 'Perf Recipient', 'Jl. Perf 1',
		       'Performance pump assembly ' || (q.id %% 100),
		       'EXW', 30, 30, 0,
		       0, 'FTZ', '', 0,
		       'Goods', '', 'IDR', 'PT. Perf Buyer', q.created_at
		FROM %[1]s.quotations q
		WHERE q.quote_number LIKE 'PERF-%%'`, schema))

	exec("items", fmt.Sprintf(`
		INSERT INTO %[1]s.quotation_revision_items (
			revision_id, item_no, description, qty, uom, unit_price,
			margin_enabled, margin_percent, margin_amount, original_total,
			marginalized_unit_price, marginalized_total, show_sub_prices,
			discount_enabled, discount_percent, list_unit_price
		)
		SELECT r.id, leaf, 'Leaf ' || leaf || ' valve impeller ' || (r.quotation_id %% 100),
		       1, 'Pc', 1000,
		       FALSE, 0, 0, 1000, 1000, 1000, FALSE, FALSE, 0, 1000
		FROM %[1]s.quotation_revisions r
		JOIN %[1]s.quotations q ON q.id = r.quotation_id
		CROSS JOIN generate_series(1, $1) AS leaf
		WHERE q.quote_number LIKE 'PERF-%%'`, schema), leavesPerQuote)

	exec("saved purchase orders", fmt.Sprintf(`
		INSERT INTO %[1]s.purchase_orders (
			org_id, quotation_id, source_revision, state, customer_id, customer_name,
			po_number, po_number_key, received_date, currency, tax_zone,
			saved_at, saved_by, created_by, updated_by, business_category,
			subtotal_minor, grand_total_minor
		)
		SELECT $1, q.id, 0, 'saved', q.customer_id, 'PT. Perf Buyer',
		       'CUST-PO-' || lpad(g::text, 4, '0'),
		       'cust-po-' || lpad(g::text, 4, '0'),
		       DATE '2026-03-10', 'IDR', 'FTZ',
		       NOW(), $2, $2, $2, 'FM', 1000, 1000
		FROM (
			SELECT id, customer_id, row_number() OVER (ORDER BY id) AS g
			FROM %[1]s.quotations
			WHERE quote_number LIKE 'PERF-%%'
			ORDER BY id
			LIMIT $3
		) q`, schema), orgID, userID, savedPOCount)

	exec("saved PO items", fmt.Sprintf(`
		INSERT INTO %[1]s.purchase_order_items (
			purchase_order_id, line_number, description, quotation_item_no,
			quantity_scaled, uom, unit_price_minor, gross_minor, discount_minor, net_minor
		)
		SELECT po.id, 1, 'Saved line ' || po.po_number, 1,
		       10000, 'Pc', 1000, 1000, 0, 1000
		FROM %[1]s.purchase_orders po
		WHERE po.org_id = $1 AND po.po_number LIKE 'CUST-PO-%%'`, schema), orgID)

	exec("allocations", fmt.Sprintf(`
		INSERT INTO %[1]s.purchase_order_allocations (
			org_id, purchase_order_id, purchase_order_item_id, quotation_id,
			source_revision, source_revision_id, quotation_item_no, quotation_sub_no,
			quantity_scaled, source_uom, ordered_uom,
			quoted_unit_price_minor, revenue_minor, cost_unit_minor
		)
		SELECT po.org_id, po.id, poi.id, po.quotation_id,
		       0, r.id, 1, NULL,
		       10000, 'Pc', 'Pc', 1000, 1000, 500
		FROM %[1]s.purchase_orders po
		JOIN %[1]s.purchase_order_items poi ON poi.purchase_order_id = po.id
		JOIN %[1]s.quotation_revisions r
		  ON r.quotation_id = po.quotation_id AND r.revision_number = 0
		WHERE po.org_id = $1 AND po.po_number LIKE 'CUST-PO-%%'`, schema), orgID)

	// Freshly bulk-inserted tables have no planner statistics until autovacuum
	// notices them; analyze them here so the measured plan is the one a real
	// populated database plans, not a guess over empty stats.
	exec("analyze", fmt.Sprintf(`
		ANALYZE %[1]s.quotations, %[1]s.quotation_revisions,
		        %[1]s.quotation_revision_items, %[1]s.quotation_revision_sub_items,
		        %[1]s.purchase_orders, %[1]s.purchase_order_items,
		        %[1]s.purchase_order_allocations`, schema))
}
