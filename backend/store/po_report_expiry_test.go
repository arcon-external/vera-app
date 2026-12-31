package store

import (
	"testing"
	"time"

	"vera-app/backend/poreport"
)

func TestPurchaseOrderReportExpiryAgreesWithFulfillmentAtTheBoundary(t *testing.T) {
	database := openTestSchema(t, "vera_po_report_expiry_agreement")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedVarianceQuotation(t, database, 2, "PT. Expiry Boundary", "Boundary source")
	finalizeReportPO(t, database, ctx, user, quotation, "PO-EXPIRY-3", "2026-03-10",
		PurchaseOrderBusinessCategoryFm, func(input *PurchaseOrderFinalize) {
			input.Items[0].QuantityScaled = 3 * QuantityScale
			input.Decisions = []PurchaseOrderDecision{
				varianceDecision("line:1:quantity"),
			}
		})

	const validityDays int16 = 30
	cases := []struct {
		name           string
		issuedAt       time.Time
		now            time.Time
		wantValidUntil string
		wantExpired    bool
		wantStatus     string
	}{
		{
			name:           "last valid day is still valid",
			issuedAt:       time.Date(2026, 10, 19, 20, 0, 0, 0, time.UTC),
			now:            reportNow(),
			wantValidUntil: "2026-11-19",
			wantExpired:    false,
			wantStatus:     string(poreport.FulfillmentStatusOpen),
		},
		{
			name:           "the day after the last valid day lapses",
			issuedAt:       time.Date(2026, 10, 19, 20, 0, 0, 0, time.UTC),
			now:            reportNow().AddDate(0, 0, 1),
			wantValidUntil: "2026-11-19",
			wantExpired:    true,
			wantStatus:     string(poreport.FulfillmentStatusExpiredUnclosed),
		},
		{
			name:           "one WIB day earlier has already lapsed",
			issuedAt:       time.Date(2026, 10, 18, 20, 0, 0, 0, time.UTC),
			now:            reportNow(),
			wantValidUntil: "2026-11-18",
			wantExpired:    true,
			wantStatus:     string(poreport.FulfillmentStatusExpiredUnclosed),
		},
	}
	for _, testCase := range cases {
		t.Run(testCase.name, func(t *testing.T) {
			setQuotationIssueWindow(t, database, quotation.ID, testCase.issuedAt, validityDays)

			report, err := database.ReportPurchaseOrders(ctx,
				reportQuery("2026-01-01", "2027-01-01", poreport.BucketYear, poreport.CategoryAll, "IDR"),
				testCase.now)
			if err != nil {
				t.Fatalf("ReportPurchaseOrders: %v", err)
			}
			page, err := database.ReportPurchaseOrderFulfillment(ctx,
				fulfillmentQuery("IDR", "all", "", 1, 100), testCase.now)
			if err != nil {
				t.Fatalf("ReportPurchaseOrderFulfillment: %v", err)
			}
			row := fulfillmentQuotation(t, page, quotation.QuoteNumber)

			validUntil, expired := quotationExpiryAt(testCase.issuedAt, validityDays, testCase.now)
			if got := validUntil.Format(time.DateOnly); got != testCase.wantValidUntil {
				t.Fatalf("quotationExpiryAt valid-until = %s; want %s",
					got, testCase.wantValidUntil)
			}
			if expired != testCase.wantExpired {
				t.Errorf("quotationExpiryAt expired = %v; want %v", expired, testCase.wantExpired)
			}

			if row.ValidUntil != testCase.wantValidUntil {
				t.Errorf("fulfillment valid-until = %s; want %s (quotationExpiryAt says %s)",
					row.ValidUntil, testCase.wantValidUntil, validUntil.Format(time.DateOnly))
			}
			if row.Status != testCase.wantStatus {
				t.Errorf("fulfillment status = %q; want %q", row.Status, testCase.wantStatus)
			}
			if gotExpired := row.Status == string(poreport.FulfillmentStatusExpiredUnclosed); gotExpired != expired {
				t.Errorf("expiry disagreement: fulfillment expired=%v, quotationExpiryAt expired=%v",
					gotExpired, expired)
			}

			item := fulfillmentItem(t, row, 1, nil)
			if testCase.wantExpired {
				if report.Pipeline.UnsoldAmountMinor != 0 || report.Pipeline.UnsoldMarginMinor != 0 {
					t.Errorf("pipeline unsold = %d/%d; want 0/0 once expired",
						report.Pipeline.UnsoldAmountMinor, report.Pipeline.UnsoldMarginMinor)
				}
				if report.Pipeline.ExpiredUnboughtAmountMinor != 20_000 ||
					report.Pipeline.ExpiredUnboughtMarginMinor != 8_000 {
					t.Errorf("pipeline expired unbought = %d/%d; want 20000/8000",
						report.Pipeline.ExpiredUnboughtAmountMinor, report.Pipeline.ExpiredUnboughtMarginMinor)
				}
				if report.Variance.ClosedLossAmountMinor != 0 ||
					report.Variance.NetRealizedVarianceAmountMinor != 0 {
					t.Errorf("expired variance = closed %d / net %d; want 0/0",
						report.Variance.ClosedLossAmountMinor, report.Variance.NetRealizedVarianceAmountMinor)
				}
				if item.UnsoldQuantityScaled != 0 || item.UnsoldAmountMinor != 0 || item.UnsoldMarginMinor != 0 {
					t.Errorf("expired fulfillment item still reports active unsold: %+v", item)
				}
				if item.ExpiredUnboughtQuantityScaled != 2*QuantityScale ||
					item.ExpiredUnboughtAmountMinor != 20_000 ||
					item.ExpiredUnboughtMarginMinor != 8_000 {
					t.Errorf("expired fulfillment item = %+v; want expired unbought 2 / 20000 / 8000", item)
				}
			} else {
				if report.Pipeline.UnsoldAmountMinor != 20_000 ||
					report.Pipeline.UnsoldMarginMinor != 8_000 {
					t.Errorf("pipeline unsold = %d/%d; want 20000/8000 while valid",
						report.Pipeline.UnsoldAmountMinor, report.Pipeline.UnsoldMarginMinor)
				}
				if report.Pipeline.ExpiredUnboughtAmountMinor != 0 ||
					report.Pipeline.ExpiredUnboughtMarginMinor != 0 {
					t.Errorf("pipeline expired unbought = %d/%d; want 0/0 while valid",
						report.Pipeline.ExpiredUnboughtAmountMinor, report.Pipeline.ExpiredUnboughtMarginMinor)
				}
				if item.ExpiredUnboughtQuantityScaled != 0 ||
					item.ExpiredUnboughtAmountMinor != 0 ||
					item.ExpiredUnboughtMarginMinor != 0 {
					t.Errorf("valid fulfillment item reports expired unbought: %+v", item)
				}
			}
		})
	}
}
