package store

import (
	"context"
	"fmt"
	"math"
	"sort"
	"testing"
	"time"
)

// Issue #725: the paged archive search must stay a quick interactive read.
// This seeds 2,000 quotations (test-only direct SQL, never a product path) and
// measures ListQuotationsPage over 20 runs. The budget is part of the ticket:
// a two-token search over the archive p95 under 50 ms.
func TestListQuotationsPageSearchPerformance(t *testing.T) {
	database := openTestSchema(t, "vera_quotation_list_perf")
	ctx := context.Background()
	schema := database.configSchema()
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}

	const quotationCount = 2000
	exec := func(label, sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("seed quotation list perf (%s): %v", label, err)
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
			tax_type, service_category, currency, recipient_company
		)
		SELECT q.id, 0, 'Perf Recipient', 'Jl. Perf 1',
		       'Performance pump assembly ' || (q.id %% 100)
		       || CASE WHEN q.id %% 2 = 0 THEN ' impeller' ELSE ' valve' END,
		       'EXW', 30, 30, 10,
		       0, 'FTZ', '', 0,
		       'Goods', '', 'IDR', 'PT. Perf Buyer ' || (q.id %% 50)
		FROM %[1]s.quotations q
		WHERE q.quote_number LIKE 'PERF-%%'`, schema))

	exec("totals", fmt.Sprintf(`
		INSERT INTO %[1]s.quotation_revision_totals (
			revision_id, original_subtotal, original_discount, original_grand_total,
			marginalized_subtotal, marginalized_discount, marginalized_grand_total,
			tax_amount, marginalized_grand_after_tax, profit_amount, nett_profit,
			ppn_amount, customer_grand_total
		)
		SELECT r.id, 1000, 0, 1000, 1000, 0, 1000, 0, 1000, 0, 0, 0, 1000
		FROM %[1]s.quotation_revisions r
		JOIN %[1]s.quotations q ON q.id = r.quotation_id
		WHERE q.quote_number LIKE 'PERF-%%'`, schema))

	query := ListQuery{Page: 1, PageSize: 25, Search: "pump impeller"}
	// 1,000 even-numbered quotations carry "impeller" beside "pump".
	const wantTotal = quotationCount / 2
	for run := 0; run < 2; run++ {
		page, err := database.ListQuotationsPage(ctx, query)
		if err != nil {
			t.Fatalf("warm-up quotation page search: %v", err)
		}
		if page.Total != wantTotal || len(page.Quotations) != query.PageSize {
			t.Fatalf("warm-up search = total %d rows %d; want %d/%d",
				page.Total, len(page.Quotations), wantTotal, query.PageSize)
		}
	}

	const runs = 20
	durations := make([]time.Duration, 0, runs)
	for run := 0; run < runs; run++ {
		started := time.Now()
		page, err := database.ListQuotationsPage(ctx, query)
		elapsed := time.Since(started)
		if err != nil {
			t.Fatalf("quotation page search run %d: %v", run+1, err)
		}
		if page.Total != wantTotal || len(page.Quotations) != query.PageSize {
			t.Fatalf("quotation page search run %d = total %d rows %d; want %d/%d",
				run+1, page.Total, len(page.Quotations), wantTotal, query.PageSize)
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
	t.Logf("quotation list search p50=%s p95=%s over %d runs (%d seeded quotations)",
		p50, p95, runs, quotationCount)
	if p95 >= 50*time.Millisecond {
		t.Errorf("quotation list search p95 = %s; want under 50ms", p95)
	}
}
