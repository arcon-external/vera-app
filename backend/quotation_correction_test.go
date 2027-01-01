package backend

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"vera-app/backend/apicontract"
	"vera-app/backend/auth"
	"vera-app/backend/store"
)

func TestBuildDatesOnKeepsOriginalIssueDay(t *testing.T) {
	day := time.Date(2026, 3, 1, 0, 0, 0, 0, time.UTC)
	date, validUntil := buildDatesOn(day, 45)
	if date != "March 01, 2026" || validUntil != "April 15, 2026" {
		t.Errorf("buildDatesOn = %q / %q; want March 01, 2026 / April 15, 2026",
			date, validUntil)
	}
}

func TestSetCorrectionContextPopulatesValidatesAndClears(t *testing.T) {
	t.Setenv("VERA_NO_KEYRING", "1")
	requests := 0
	detail := apicontract.QuotationDetail{
		ID:                                  5,
		QuoteNumber:                         "15020005",
		Revision:                            2,
		IssuedAt:                            "2026-03-01",
		CanCorrectSameRevision:              true,
		SameRevisionCorrectionBlockedReason: "",
	}
	blocked := ""
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		requests++
		if request.URL.Path != "/v1/quotations/5" || request.URL.Query().Get("revision") != "2" {
			t.Errorf("request = %s?%s; want /v1/quotations/5?revision=2",
				request.URL.Path, request.URL.RawQuery)
		}
		response := detail
		if blocked != "" {
			response.CanCorrectSameRevision = false
			response.SameRevisionCorrectionBlockedReason = blocked
		}
		_ = json.NewEncoder(writer).Encode(response)
	})
	q := newTestQuotation()
	if err := q.SetCorrectionContext(5, " 15020005 ", 2, "  fix price "); err != nil {
		t.Fatalf("SetCorrectionContext: %v", err)
	}
	if !q.correctionRevision || q.correctionReason != "fix price" ||
		q.archiveQuoteNumber != "15020005" || q.archiveRevision != 2 ||
		q.Data.QuoteNumber != "15020005" || q.Data.RevisionID != 2 {
		t.Errorf("correction state = rev %v reason %q archive %q/%d data %q/%d",
			q.correctionRevision, q.correctionReason, q.archiveQuoteNumber,
			q.archiveRevision, q.Data.QuoteNumber, q.Data.RevisionID)
	}
	if !q.correctionIssuedDay.Equal(time.Date(2026, 3, 1, 0, 0, 0, 0, time.UTC)) {
		t.Errorf("issued day = %v; want 2026-03-01 UTC", q.correctionIssuedDay)
	}
	if err := q.SetRevisionContext("15020005", 3); err != nil {
		t.Fatalf("SetRevisionContext: %v", err)
	}
	if q.correctionRevision || q.correctionReason != "" || !q.correctionIssuedDay.IsZero() {
		t.Errorf("SetRevisionContext did not clear correction flags: %v %q %v",
			q.correctionRevision, q.correctionReason, q.correctionIssuedDay)
	}
	if q.archiveRevision != 3 || q.Data.RevisionID != 3 {
		t.Errorf("revision context = %d/%d; want 3/3", q.archiveRevision, q.Data.RevisionID)
	}
	if err := q.SetCorrectionContext(5, "15020005", 2, ""); err != nil {
		t.Fatalf("SetCorrectionContext second: %v", err)
	}
	q.ClearRevisionContext()
	if q.correctionRevision || q.correctionReason != "" || !q.correctionIssuedDay.IsZero() ||
		q.archiveQuoteNumber != "" || q.archiveRevision != 0 ||
		q.Data.QuoteNumber != "" || q.Data.RevisionID != 0 {
		t.Errorf("ClearRevisionContext left state: %+v", q)
	}

	tooLong := strings.Repeat("界", 501)
	if err := q.SetCorrectionContext(5, "15020005", 2, tooLong); !errors.Is(err, store.ErrQuotationCorrectionReasonTooLong) {
		t.Errorf("long reason error = %v; want ErrQuotationCorrectionReasonTooLong", err)
	}
	if requests != 2 {
		t.Errorf("detail requests = %d; want 2 before blocked checks", requests)
	}
	blocked = "quotation_closed"
	if err := q.SetCorrectionContext(5, "15020005", 2, "reason"); !errors.Is(err, store.ErrQuotationClosed) {
		t.Errorf("closed correction error = %v; want ErrQuotationClosed", err)
	}
	blocked = "revision_not_latest"
	if err := q.SetCorrectionContext(5, "15020005", 2, "reason"); !errors.Is(err, store.ErrQuotationRevisionNotLatest) {
		t.Errorf("not latest error = %v; want ErrQuotationRevisionNotLatest", err)
	}
	blocked = "revision_has_purchase_orders"
	if err := q.SetCorrectionContext(5, "15020005", 2, "reason"); !errors.Is(err, store.ErrQuotationRevisionHasPurchaseOrders) {
		t.Errorf("has POs error = %v; want ErrQuotationRevisionHasPurchaseOrders", err)
	}
	if q.correctionRevision {
		t.Error("failed SetCorrectionContext left correction mode enabled")
	}
	if err := q.SetCorrectionContext(5, "15029999", 2, "reason"); err == nil {
		t.Error("mismatched quote number was accepted")
	}
}

func TestPrepareInCorrectionModeUsesOriginalIssueDate(t *testing.T) {
	t.Setenv("VERA_NO_KEYRING", "1")
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	q.correctionRevision = true
	q.correctionIssuedDay = time.Date(2026, 3, 1, 0, 0, 0, 0, time.UTC)
	if err := q.Prepare(gatedPrepareInput()); err != nil {
		t.Fatalf("Prepare correction: %v", err)
	}
	if q.Data.Date != "March 01, 2026" || q.Data.ValidUntil != "March 31, 2026" {
		t.Errorf("correction dates = %q / %q; want March 01, 2026 / March 31, 2026",
			q.Data.Date, q.Data.ValidUntil)
	}
	q.correctionIssuedDay = time.Date(2026, 3, 1, 0, 0, 0, 0, time.UTC)
	input := gatedPrepareInput()
	input.Validity = 45
	if err := q.Prepare(input); err != nil {
		t.Fatalf("Prepare correction second: %v", err)
	}
	if q.Data.Date != "March 01, 2026" || q.Data.ValidUntil != "April 15, 2026" {
		t.Errorf("corrected validity dates = %q / %q; want March 01, 2026 / April 15, 2026",
			q.Data.Date, q.Data.ValidUntil)
	}
}

func TestExportToSendsCorrectionContextAndUsesNewShortID(t *testing.T) {
	t.Setenv("VERA_NO_KEYRING", "1")
	var exportPayload map[string]any
	var putPath string
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		switch {
		case request.Method == http.MethodGet && request.URL.Path == "/v1/quotations/5":
			_ = json.NewEncoder(writer).Encode(apicontract.QuotationDetail{
				ID: 5, QuoteNumber: "15020005", Revision: 2, IssuedAt: "2026-03-01",
				CanCorrectSameRevision: true,
			})
		case request.Method == http.MethodPost && request.URL.Path == "/v1/quotations/export":
			if err := json.NewDecoder(request.Body).Decode(&exportPayload); err != nil {
				t.Errorf("decode export payload: %v", err)
			}
			_ = json.NewEncoder(writer).Encode(apicontract.ExportResponse{
				ID: 5, QuoteNumber: "15020005", UUID: "11111111-2222-3333-4444-555555555555",
				ShortID: "abcdef0123456789", Revision: 2, GrandTotal: 1000,
			})
		case request.Method == http.MethodPut && strings.Contains(request.URL.Path, "/document"):
			putPath = request.URL.Path
			_ = json.NewEncoder(writer).Encode(map[string]any{"hasPdf": true})
		default:
			t.Errorf("unexpected request %s %s", request.Method, request.URL.Path)
			writer.WriteHeader(http.StatusNotFound)
		}
	})
	q := newTestQuotation()
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup: %v", err)
	}
	if err := q.SetCorrectionContext(5, "15020005", 2, "fix price"); err != nil {
		t.Fatalf("SetCorrectionContext: %v", err)
	}
	input := gatedPrepareInput()
	input.Validity = 45
	if err := q.Prepare(input); err != nil {
		t.Fatalf("Prepare: %v", err)
	}
	target := filepath.Join(t.TempDir(), "quotation.pdf")
	if err := q.ExportTo(target); err != nil {
		t.Fatalf("ExportTo correction: %v", err)
	}
	if exportPayload["correction"] != true || exportPayload["reason"] != "fix price" ||
		exportPayload["quoteNumber"] != "15020005" {
		t.Errorf("export payload = %v; want correction true, reason, quote number", exportPayload)
	}
	if revision, _ := exportPayload["revision"].(float64); revision != 2 {
		t.Errorf("export payload revision = %v; want 2", exportPayload["revision"])
	}
	if q.Data.VerifyShortID != "abcdef0123456789" || !strings.HasSuffix(q.Data.VerifyURL, "/v/abcdef0123456789") {
		t.Errorf("verify identity after export = %q / %q; want new short id",
			q.Data.VerifyURL, q.Data.VerifyShortID)
	}
	if putPath != "/v1/quotations/5/revisions/2/document" {
		t.Errorf("document upload path = %q; want same revision route", putPath)
	}
	info, err := os.Stat(target)
	if err != nil || info.Size() == 0 {
		t.Errorf("written PDF stat = %v size %v; want non-empty file", err, info)
	}
}
