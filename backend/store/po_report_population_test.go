package store

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"vera-app/backend/poreport"
)

func TestPurchaseOrderReportPopulationCountsUnallocatedAndLegacyFallback(t *testing.T) {
	database := openTestSchema(t, "vera_po_report_population_unallocated")
	ctx := poContext(t, database)
	user := poTestUser(t, database)

	legacyIDs := make([]int64, 0, 3)
	for _, fixture := range productionAllocationFixtures() {
		quotation := seedReportQuotation(t, database, fixture.customerCode,
			fixture.customerName, fixture.label, "IDR", "FTZ",
			[]reportQuotationLine{{
				Description: fixture.label,
				UoM:         "Pc",
				Qty:         fixture.quoteQty,
				Cost:        fixture.cost,
				Sell:        fixture.sell,
			}})
		var mutate func(*PurchaseOrderFinalize)
		if fixture.chosenQuantity {
			mutate = func(input *PurchaseOrderFinalize) {
				input.Items[0].QuantityScaled = fixture.quantity * QuantityScale
				input.Decisions = []PurchaseOrderDecision{{
					Key: "line:1:quantity", Choice: PurchaseOrderChoicePO,
				}}
			}
		}
		saved := finalizeReportPO(t, database, ctx, user, quotation, fixture.number,
			fixture.received, PurchaseOrderBusinessCategoryFm, mutate)
		legacyizeSavedPurchaseOrder(t, database, ctx, saved.ID)
		legacyIDs = append(legacyIDs, saved.ID)
	}

	current := seedReportQuotation(t, database, 2, "PT. Population Current",
		"Current source", "IDR", "FTZ",
		[]reportQuotationLine{{
			Description: "Current line", UoM: "Pc", Qty: 2, Cost: 6_000, Sell: 10_000,
		}})
	finalizeReportPO(t, database, ctx, user, current, "PO-POP-CURRENT", "2026-03-10",
		PurchaseOrderBusinessCategoryFm, nil)
	withExtra := seedReportQuotation(t, database, 3, "PT. Population Extra",
		"Extra source", "IDR", "FTZ",
		[]reportQuotationLine{{
			Description: "Quoted line", UoM: "Pc", Qty: 2, Cost: 6_000, Sell: 10_000,
		}})
	finalizeReportPO(t, database, ctx, user, withExtra, "PO-POP-EXTRA", "2026-03-10",
		PurchaseOrderBusinessCategoryFm, func(input *PurchaseOrderFinalize) {
			input.Items = append(input.Items, extraLine())
			input.AcknowledgedExtra = []int{2}
		})

	report := mustReport(t, database, ctx,
		reportQuery("2026-01-01", "2027-01-01", poreport.BucketMonth, poreport.CategoryAll, "IDR"))
	if report.UnallocatedPoCount != 3 {
		t.Errorf("unallocated = %d; want the three pre-correction production records",
			report.UnallocatedPoCount)
	}
	if report.LegacyFallbackPoCount != 3 {
		t.Errorf("legacy fallback = %d; want the three nil-reference production lines",
			report.LegacyFallbackPoCount)
	}

	narrow := mustReport(t, database, ctx,
		reportQuery("2026-01-01", "2026-01-02", poreport.BucketMonth, poreport.CategoryAll, "IDR"))
	if narrow.Totals.PoCount != 0 {
		t.Fatalf("narrow range poCount = %d; want 0", narrow.Totals.PoCount)
	}
	if narrow.UnallocatedPoCount != 3 || narrow.LegacyFallbackPoCount != 3 {
		t.Errorf("narrow-range population = %d/%d; want 3/3 regardless of the range",
			narrow.UnallocatedPoCount, narrow.LegacyFallbackPoCount)
	}

	usd := mustReport(t, database, ctx,
		reportQuery("2026-01-01", "2027-01-01", poreport.BucketMonth, poreport.CategoryAll, "USD"))
	if usd.UnallocatedPoCount != 0 || usd.LegacyFallbackPoCount != 0 {
		t.Errorf("USD population = %d/%d; want 0/0 (the records are IDR)",
			usd.UnallocatedPoCount, usd.LegacyFallbackPoCount)
	}

	for index, orderID := range legacyIDs {
		order, err := database.GetPurchaseOrder(ctx, orderID)
		if err != nil {
			t.Fatalf("read legacy record %d: %v", index, err)
		}
		correction := correctionFromSavedOrder(order, user,
			"Backfill allocation for line 1 to Quotation item 1")
		itemNo := 1
		correction.Items[0].QuotationItemNo = &itemNo
		correction.Items[0].QuotationSubNo = nil
		if _, err := database.CorrectPurchaseOrder(ctx, correction); err != nil {
			t.Fatalf("backfill legacy record %d: %v", index, err)
		}
	}

	report = mustReport(t, database, ctx,
		reportQuery("2026-01-01", "2027-01-01", poreport.BucketMonth, poreport.CategoryAll, "IDR"))
	if report.UnallocatedPoCount != 0 || report.LegacyFallbackPoCount != 0 {
		t.Errorf("after the audited correction population = %d/%d; want 0/0",
			report.UnallocatedPoCount, report.LegacyFallbackPoCount)
	}
}

func TestPurchaseOrderReportPopulationCountsExpiredUnclosedQuotations(t *testing.T) {
	database := openTestSchema(t, "vera_po_report_population_expired")
	ctx := poContext(t, database)
	admin := quotationClosureAdmin(t, database)

	expiryQuotation := func(code int, name, subject, currency string) QuotationRecord {
		t.Helper()
		return seedReportQuotation(t, database, code, name, subject, currency, "FTZ",
			[]reportQuotationLine{{
				Description: "Expiry line", UoM: "Pc", Qty: 2, Cost: 6_000, Sell: 10_000,
			}})
	}

	boundary := expiryQuotation(2, "PT. Expiry Boundary", "Expiry boundary", "IDR")
	setQuotationIssueWindow(t, database, boundary.ID,
		time.Date(2026, 10, 19, 20, 0, 0, 0, time.UTC), 30)
	valid := expiryQuotation(3, "PT. Expiry Valid", "Expiry valid", "IDR")
	setQuotationIssueWindow(t, database, valid.ID,
		time.Date(2026, 11, 1, 3, 0, 0, 0, time.UTC), 30)
	expired := expiryQuotation(4, "PT. Expiry Expired", "Expiry expired", "IDR")
	setQuotationIssueWindow(t, database, expired.ID,
		time.Date(2026, 10, 18, 20, 0, 0, 0, time.UTC), 30)
	closed := expiryQuotation(5, "PT. Expiry Closed", "Expiry closed", "IDR")
	setQuotationIssueWindow(t, database, closed.ID,
		time.Date(2026, 10, 18, 20, 0, 0, 0, time.UTC), 30)
	if _, err := database.CloseQuotation(ctx, closed.ID, "customer cancelled the remainder", admin.ID); err != nil {
		t.Fatalf("CloseQuotation: %v", err)
	}
	usd := expiryQuotation(6, "PT. Expiry USD", "Expiry USD", "USD")
	setQuotationIssueWindow(t, database, usd.ID,
		time.Date(2026, 10, 18, 20, 0, 0, 0, time.UTC), 30)

	idr := mustReport(t, database, ctx,
		reportQuery("2026-01-01", "2027-01-01", poreport.BucketYear, poreport.CategoryAll, "IDR"))
	if idr.ExpiredUnclosedQuotationCount != 1 {
		t.Errorf("IDR expired-unclosed = %d; want only the lapsed open quotation",
			idr.ExpiredUnclosedQuotationCount)
	}
	usdReport := mustReport(t, database, ctx,
		reportQuery("2026-01-01", "2027-01-01", poreport.BucketYear, poreport.CategoryAll, "USD"))
	if usdReport.ExpiredUnclosedQuotationCount != 1 {
		t.Errorf("USD expired-unclosed = %d; want its own lapsed quotation",
			usdReport.ExpiredUnclosedQuotationCount)
	}

	nextDay, err := database.ReportPurchaseOrders(ctx,
		reportQuery("2026-01-01", "2027-01-01", poreport.BucketYear, poreport.CategoryAll, "IDR"),
		reportNow().AddDate(0, 0, 1))
	if err != nil {
		t.Fatalf("ReportPurchaseOrders one day later: %v", err)
	}
	if nextDay.ExpiredUnclosedQuotationCount != 2 {
		t.Errorf("expired-unclosed one day later = %d; want the boundary quotation included",
			nextDay.ExpiredUnclosedQuotationCount)
	}
}

func TestPurchaseOrderReportPopulationWireNames(t *testing.T) {
	population, err := json.Marshal(poreport.Population{
		UnallocatedPoCount:            3,
		LegacyFallbackPoCount:         2,
		ExpiredUnclosedQuotationCount: 1,
	})
	if err != nil {
		t.Fatalf("marshal population: %v", err)
	}
	var fields map[string]any
	if err := json.Unmarshal(population, &fields); err != nil {
		t.Fatalf("unmarshal population: %v", err)
	}
	for name, want := range map[string]float64{
		"unallocatedPoCount":            3,
		"legacyFallbackPoCount":         2,
		"expiredUnclosedQuotationCount": 1,
	} {
		if got := fields[name]; got != want {
			t.Errorf("population JSON %q = %v; want %v", name, got, want)
		}
	}

	pipeline, err := json.Marshal(poreport.PipelineSummary{FulfillmentBps: 6000})
	if err != nil {
		t.Fatalf("marshal pipeline: %v", err)
	}
	if err := json.Unmarshal(pipeline, &fields); err != nil {
		t.Fatalf("unmarshal pipeline: %v", err)
	}
	if got := fields["fulfillmentBps"]; got != float64(6000) {
		t.Errorf("pipeline JSON %q = %v; want 6000", "fulfillmentBps", got)
	}
}

func setQuotationIssueWindow(
	t *testing.T, database *Store, quotationID int64, issuedAt time.Time, validityDays int16,
) {
	t.Helper()
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	if _, err := pool.Exec(context.Background(), fmt.Sprintf(`
		UPDATE %s.quotation_revisions
		SET created_at = $2, validity_days = $3
		WHERE quotation_id = $1`, database.configSchema()),
		quotationID, issuedAt, validityDays); err != nil {
		t.Fatalf("set quotation %d issue window: %v", quotationID, err)
	}
}
