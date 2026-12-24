package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Issue #741 phase 2: the staff home month summary. It is a requireSession-only
// read with no admin fields; the money is the IDR sell grand after discount
// (PPN excluded), the day counts follow the Asia/Jakarta calendar, and saved
// POs are counted by their received date.

type homeSummaryBody struct {
	Month                  string `json:"month"`
	AsOf                   string `json:"asOf"`
	Currency               string `json:"currency"`
	QuotationsIssued       int    `json:"quotationsIssued"`
	QuotationsRevised      int    `json:"quotationsRevised"`
	QuotedAmountMinor      int64  `json:"quotedAmountMinor"`
	QuotationsPerDay       []int  `json:"quotationsPerDay"`
	PurchaseOrdersReceived int    `json:"purchaseOrdersReceived"`
}

func homeSummaryPool(t *testing.T, identity string) *pgxpool.Pool {
	t.Helper()
	pool, err := pgxpool.New(context.Background(), testDatabase(t, identity).DSN)
	if err != nil {
		t.Fatalf("connect for home fixture: %v", err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func setHomeRevisionIssue(
	t *testing.T, identity string, quotationID int64, revision int16, createdAt time.Time,
) {
	t.Helper()
	pool := homeSummaryPool(t, identity)
	if _, err := pool.Exec(context.Background(), fmt.Sprintf(`
		UPDATE %s.quotation_revisions
		SET created_at = $3
		WHERE quotation_id = $1 AND revision_number = $2`, testSchemaIdent()),
		quotationID, revision, createdAt); err != nil {
		t.Fatalf("set revision %d of quotation %d issue time: %v", revision, quotationID, err)
	}
}

func setHomeRevisionCurrency(t *testing.T, identity string, quotationID int64, currency string) {
	t.Helper()
	pool := homeSummaryPool(t, identity)
	if _, err := pool.Exec(context.Background(), fmt.Sprintf(`
		UPDATE %s.quotation_revisions
		SET currency = $2
		WHERE quotation_id = $1`, testSchemaIdent()), quotationID, currency); err != nil {
		t.Fatalf("set quotation %d currency: %v", quotationID, err)
	}
}

func homeQuotationInput(subject string, unitPrice int64, discountPercent int, taxZone string) map[string]any {
	input := map[string]any{
		"Items": []map[string]any{{
			"Description":     "Home summary line",
			"Qty":             1,
			"UoM":             "Lot",
			"UnitPrice":       unitPrice,
			"DiscountEnabled": discountPercent > 0,
			"DiscountPercent": discountPercent,
		}},
		"Subject":       subject,
		"RecipientName": "Test Recipient",
		"TaxZone":       taxZone,
		"Validity":      30,
		"PaymentTerm":   30,
		"LeadTimeDays":  10,
		"CustomerID":    2,
		"Incoterm":      "EXW",
	}
	if taxZone == "NonFTZ" {
		input["TaxType"] = "Goods"
	}
	return input
}

func finalizeHomePO(t *testing.T, server *Server, token, number, received string) {
	t.Helper()
	quotationID, _ := exportForSelector(t, server, token,
		poSourceInput("Home PO "+number, "PO line"))
	code, body := createPODraft(t, server, token, quotationID, 0, map[string]any{
		"receivedDate": received,
	})
	if code != http.StatusCreated {
		t.Fatalf("create %s draft = %d (%v); want 201", number, code, body)
	}
	draft := decodePurchaseOrder(t, body)
	code, body = doJSON(t, server, http.MethodPost,
		"/v1/purchase-orders/"+fmt.Sprintf("%d", draft.ID)+"/finalize", token,
		finalizeBody(draft, number))
	if code != http.StatusOK {
		t.Fatalf("finalize %s = %d (%v); want 200", number, code, body)
	}
}

func getHomeSummary(t *testing.T, server *Server, token, query string) homeSummaryBody {
	t.Helper()
	code, body := doJSON(t, server, http.MethodGet, "/v1/home/summary"+query, token, nil)
	if code != http.StatusOK {
		t.Fatalf("GET /v1/home/summary%s = %d (%v); want 200", query, code, body)
	}
	var summary homeSummaryBody
	encodeDecode(t, body, &summary)
	return summary
}

func TestHomeSummaryMonthBoundariesAndMath(t *testing.T) {
	const identity = "vera_api_home_summary_month"
	server, token := testQuotationServer(t, identity)
	wib := time.FixedZone("WIB", 7*60*60)

	// One quotation with two revisions in July: rev 0 opens July at 00:30 WIB
	// (still June 30 in UTC), rev 1 closes July at 23:30 WIB on the 31st. The
	// NonFTZ 10% row discount makes each sell grand 90% of the list price and
	// separates the PPN-excluded figure from the 111% customer total.
	quotationID, number := exportForSelector(t, server, token,
		homeQuotationInput("July opening", 100_000, 10, "NonFTZ"))
	exportNextRevision(t, server, token, number, 1,
		homeQuotationInput("July closing", 200_000, 10, "NonFTZ"))
	setHomeRevisionIssue(t, identity, quotationID, 0, time.Date(2026, 7, 1, 0, 30, 0, 0, wib))
	setHomeRevisionIssue(t, identity, quotationID, 1, time.Date(2026, 7, 31, 23, 30, 0, 0, wib))

	// June's last local half hour belongs to June.
	juneID, _ := exportForSelector(t, server, token,
		homeQuotationInput("June last half hour", 500_000, 0, "FTZ"))
	setHomeRevisionIssue(t, identity, juneID, 0, time.Date(2026, 6, 30, 23, 30, 0, 0, wib))

	// August's first local half hour belongs to August, not July (its UTC date
	// is still July 31).
	augustID, _ := exportForSelector(t, server, token,
		homeQuotationInput("August first half hour", 300_000, 0, "FTZ"))
	setHomeRevisionIssue(t, identity, augustID, 0, time.Date(2026, 8, 1, 0, 30, 0, 0, wib))

	// A USD revision in July is counted as issued/revised but never enters the
	// IDR quoted amount.
	usdID, _ := exportForSelector(t, server, token,
		homeQuotationInput("July USD", 200_000, 0, "FTZ"))
	setHomeRevisionIssue(t, identity, usdID, 0, time.Date(2026, 7, 15, 12, 0, 0, 0, wib))
	setHomeRevisionCurrency(t, identity, usdID, "USD")

	// Saved POs count by received date; a draft does not count at all.
	finalizeHomePO(t, server, token, "PO-HOME-JUL-01", "2026-07-01")
	finalizeHomePO(t, server, token, "PO-HOME-JUL-31", "2026-07-31")
	finalizeHomePO(t, server, token, "PO-HOME-JUN-30", "2026-06-30")
	finalizeHomePO(t, server, token, "PO-HOME-AUG-01", "2026-08-01")
	julyDraftQuotation, _ := exportForSelector(t, server, token,
		poSourceInput("Home PO draft", "PO line"))
	code, body := createPODraft(t, server, token, julyDraftQuotation, 0, map[string]any{
		"receivedDate": "2026-07-15",
	})
	if code != http.StatusCreated {
		t.Fatalf("create July draft = %d (%v); want 201", code, body)
	}

	july := getHomeSummary(t, server, token, "?month=2026-07")
	if july.Month != "2026-07" || july.Currency != "IDR" {
		t.Errorf("July header = %q/%q; want 2026-07/IDR", july.Month, july.Currency)
	}
	if _, err := time.Parse(time.RFC3339, july.AsOf); err != nil {
		t.Errorf("July asOf = %q; want RFC3339: %v", july.AsOf, err)
	}
	if july.QuotationsIssued != 2 {
		t.Errorf("July issued = %d; want 2 (IDR + USD first issues)", july.QuotationsIssued)
	}
	if july.QuotationsRevised != 1 {
		t.Errorf("July revised = %d; want 1", july.QuotationsRevised)
	}
	// 90000 (100000 less 10%) + 180000 (200000 less 10%); PPN excluded and
	// the USD quotation excluded.
	if july.QuotedAmountMinor != 270_000 {
		t.Errorf("July quoted amount = %d; want 270000 (PPN and USD excluded)",
			july.QuotedAmountMinor)
	}
	if len(july.QuotationsPerDay) != 31 {
		t.Fatalf("July per-day length = %d; want all 31 past-month days", len(july.QuotationsPerDay))
	}
	if july.QuotationsPerDay[0] != 1 || july.QuotationsPerDay[14] != 1 || july.QuotationsPerDay[30] != 1 {
		t.Errorf("July per-day = %v; want day 1, 15 and 31 each one", july.QuotationsPerDay)
	}
	if july.QuotationsPerDay[1] != 0 {
		t.Errorf("July per-day day 2 = %d; want 0", july.QuotationsPerDay[1])
	}
	if july.PurchaseOrdersReceived != 2 {
		t.Errorf("July POs received = %d; want 2 saved July records", july.PurchaseOrdersReceived)
	}

	// The same local boundaries decide June and August, so the UTC dates of
	// those instants cannot leak a neighbouring month into either total.
	june := getHomeSummary(t, server, token, "?month=2026-06")
	if june.QuotationsIssued != 1 || june.QuotationsRevised != 0 ||
		june.QuotedAmountMinor != 500_000 || june.PurchaseOrdersReceived != 1 {
		t.Errorf("June summary = %+v; want one issued 500000 and one saved PO", june)
	}
	if len(june.QuotationsPerDay) != 30 || june.QuotationsPerDay[29] != 1 {
		t.Errorf("June per-day = %v; want 30 days with day 30 one", june.QuotationsPerDay)
	}
	august := getHomeSummary(t, server, token, "?month=2026-08")
	if august.QuotationsIssued != 1 || august.QuotationsRevised != 0 ||
		august.QuotedAmountMinor != 300_000 || august.PurchaseOrdersReceived != 1 {
		t.Errorf("August summary = %+v; want one issued 300000 and one saved PO", august)
	}
	if len(august.QuotationsPerDay) != 31 || august.QuotationsPerDay[0] != 1 ||
		august.QuotationsPerDay[30] != 0 {
		t.Errorf("August per-day = %v; want 31 days with only day 1 one", august.QuotationsPerDay)
	}
}

func TestHomeSummaryDefaultsToJakartaMonthAndServesStaffWithoutAdminFields(t *testing.T) {
	server, adminToken := testQuotationServer(t, "vera_api_home_summary_staff")
	exportForSelector(t, server, adminToken,
		homeQuotationInput("Staff current month", 100_000, 0, "FTZ"))
	seedStaff(t, server.database, "home-staff@example.com", "staff-password")
	staffToken := doLogin(t, server, "home-staff@example.com", "staff-password")

	code, body := doJSON(t, server, http.MethodGet, "/v1/home/summary", staffToken, nil)
	if code != http.StatusOK {
		t.Fatalf("staff GET /v1/home/summary = %d (%v); want 200", code, body)
	}
	// The summary is exactly the eight frozen fields; no admin report figure
	// (and no awaitingPurchaseOrder duplicate) may appear.
	expectedKeys := map[string]bool{
		"month": true, "asOf": true, "currency": true,
		"quotationsIssued": true, "quotationsRevised": true,
		"quotedAmountMinor": true, "quotationsPerDay": true,
		"purchaseOrdersReceived": true,
	}
	if len(body) != len(expectedKeys) {
		t.Errorf("summary keys = %v; want exactly %d fields", body, len(expectedKeys))
	}
	for key := range expectedKeys {
		if _, ok := body[key]; !ok {
			t.Errorf("summary missing %q: %v", key, body)
		}
	}
	for _, forbidden := range []string{"awaitingPurchaseOrder", "margin", "profit", "cost", "report"} {
		if _, ok := body[forbidden]; ok {
			t.Errorf("summary carries forbidden admin/duplicate field %q", forbidden)
		}
	}
	raw, err := json.Marshal(body)
	if err != nil {
		t.Fatalf("marshal summary: %v", err)
	}
	lower := strings.ToLower(string(raw))
	for _, forbidden := range []string{"margin", "profit", "cost", "awaitingpurchaseorder"} {
		if strings.Contains(lower, forbidden) {
			t.Errorf("summary body leaked %q: %s", forbidden, raw)
		}
	}

	var summary homeSummaryBody
	encodeDecode(t, body, &summary)
	wib := time.FixedZone("WIB", 7*60*60)
	now := time.Now().In(wib)
	if summary.Month != now.Format("2006-01") {
		t.Errorf("default month = %q; want current Jakarta month %q", summary.Month, now.Format("2006-01"))
	}
	if summary.Currency != "IDR" {
		t.Errorf("currency = %q; want IDR", summary.Currency)
	}
	if !strings.HasSuffix(summary.AsOf, "+07:00") {
		t.Errorf("asOf = %q; want a +07:00 Jakarta offset", summary.AsOf)
	}
	if parsed, err := time.Parse(time.RFC3339, summary.AsOf); err != nil || parsed.IsZero() {
		t.Errorf("asOf = %q; want valid RFC3339 (%v)", summary.AsOf, err)
	}
	if len(summary.QuotationsPerDay) != now.Day() {
		t.Errorf("current-month per-day length = %d; want elapsed days %d",
			len(summary.QuotationsPerDay), now.Day())
	}
	if summary.QuotationsIssued != 1 || summary.QuotedAmountMinor != 100_000 {
		t.Errorf("staff summary month figures = %d issued / %d amount; want 1/100000",
			summary.QuotationsIssued, summary.QuotedAmountMinor)
	}
}

func TestHomeSummaryRejectsMalformedMonthAndNeedsASession(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_home_summary_invalid")
	for _, raw := range []string{
		"2026-13", "2026-00", "2026-1", "2026-7", "2026-12-01",
		"2026/12", "abc", "", " 2026-12",
	} {
		code, body := doJSON(t, server, http.MethodGet,
			"/v1/home/summary?month="+url.QueryEscape(raw), token, nil)
		if code != http.StatusBadRequest {
			t.Errorf("month %q = %d (%v); want 400", raw, code, body)
			continue
		}
		if body["code"] != "invalid_month" {
			t.Errorf("month %q code = %v; want invalid_month (%v)", raw, body["code"], body)
		}
	}
	if code, _ := doJSON(t, server, http.MethodGet, "/v1/home/summary", "", nil); code != http.StatusUnauthorized {
		t.Errorf("unauthenticated summary = %d; want 401", code)
	}
}
