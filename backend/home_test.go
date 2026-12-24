package backend

import (
	"encoding/json"
	"net/http"
	"testing"

	"vera-app/backend/apiclient"
	"vera-app/backend/apicontract"
)

// Issue #741 phase 2: the desktop reads the staff month card through this
// binding. The API suite proves the server figures and month validation; these
// tests prove the wrapper sends the month, maps every field the card renders,
// and keeps the server's typed refusals.

func TestGetHomeSummarySendsMonthAndMapsResponse(t *testing.T) {
	var seenQuery map[string][]string
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodGet || request.URL.Path != "/v1/home/summary" {
			t.Errorf("request = %s %s; want GET /v1/home/summary",
				request.Method, request.URL.Path)
		}
		seenQuery = request.URL.Query()
		_ = json.NewEncoder(writer).Encode(apicontract.HomeSummaryResponse{
			Month:                  "2026-12",
			AsOf:                   "2026-12-25T10:00:00+07:00",
			Currency:               "IDR",
			QuotationsIssued:       25,
			QuotationsRevised:      6,
			QuotedAmountMinor:      3418250000,
			QuotationsPerDay:       []int{2, 1, 0},
			PurchaseOrdersReceived: 31,
		})
	})

	q := newTestQuotation()
	summary, err := q.GetHomeSummary("2026-12")
	if err != nil {
		t.Fatalf("GetHomeSummary failed: %v", err)
	}
	if got := seenQuery["month"]; len(got) != 1 || got[0] != "2026-12" {
		t.Errorf("month = %v; want [2026-12]", got)
	}
	if summary.Month != "2026-12" || summary.AsOf != "2026-12-25T10:00:00+07:00" ||
		summary.Currency != "IDR" || summary.QuotationsIssued != 25 ||
		summary.QuotationsRevised != 6 || summary.QuotedAmountMinor != 3418250000 ||
		summary.PurchaseOrdersReceived != 31 {
		t.Errorf("summary = %+v; want every contract field preserved", summary)
	}
	if len(summary.QuotationsPerDay) != 3 || summary.QuotationsPerDay[0] != 2 ||
		summary.QuotationsPerDay[1] != 1 || summary.QuotationsPerDay[2] != 0 {
		t.Errorf("quotationsPerDay = %v; want [2 1 0]", summary.QuotationsPerDay)
	}
}

func TestGetHomeSummaryOmitsEmptyMonth(t *testing.T) {
	var seenQuery map[string][]string
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		seenQuery = request.URL.Query()
		_ = json.NewEncoder(writer).Encode(apicontract.HomeSummaryResponse{})
	})

	q := newTestQuotation()
	if _, err := q.GetHomeSummary(""); err != nil {
		t.Fatalf("GetHomeSummary with no month failed: %v", err)
	}
	if got, present := seenQuery["month"]; present {
		t.Errorf("empty month sent as %v; want parameter omitted so the server defaults it", got)
	}
}

func TestGetHomeSummaryKeepsInvalidMonthRefusal(t *testing.T) {
	stubAPIClient(t, func(writer http.ResponseWriter, _ *http.Request) {
		writer.WriteHeader(http.StatusBadRequest)
		_, _ = writer.Write([]byte(
			`{"error":"month must be YYYY-MM","code":"invalid_month"}`))
	})

	q := newTestQuotation()
	_, err := q.GetHomeSummary("2026-13")
	if err == nil {
		t.Fatal("malformed month succeeded; want the server refusal")
	}
	if got := apiclient.StatusOf(err); got != http.StatusBadRequest {
		t.Errorf("status = %d; want 400", got)
	}
	if got := apiclient.CodeOf(err); got != "invalid_month" {
		t.Errorf("refusal code = %q; want invalid_month", got)
	}
	if got := err.Error(); got != "month must be YYYY-MM" {
		t.Errorf("message = %q; want month must be YYYY-MM", got)
	}
}

func TestGetHomeSummaryKeepsUnauthorizedRefusal(t *testing.T) {
	stubAPIClient(t, func(writer http.ResponseWriter, _ *http.Request) {
		writer.WriteHeader(http.StatusUnauthorized)
		_, _ = writer.Write([]byte(
			`{"error":"missing session","code":"session_missing"}`))
	})

	q := newTestQuotation()
	_, err := q.GetHomeSummary("2026-12")
	if err == nil {
		t.Fatal("unauthorized summary succeeded; want the server refusal")
	}
	if got := apiclient.StatusOf(err); got != http.StatusUnauthorized {
		t.Errorf("status = %d; want 401", got)
	}
	if got := apiclient.CodeOf(err); got != "session_missing" {
		t.Errorf("refusal code = %q; want session_missing", got)
	}
	if got := err.Error(); got != "missing session" {
		t.Errorf("message = %q; want missing session", got)
	}
}

func TestGetHomeSummaryRequiresSignIn(t *testing.T) {
	t.Setenv("VERA_NO_KEYRING", "1")
	_ = ClearSessionToken()
	q := newTestQuotation()
	if _, err := q.GetHomeSummary("2026-12"); err == nil {
		t.Fatal("GetHomeSummary without a session succeeded; want denial")
	}
}
