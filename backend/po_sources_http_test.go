package backend

import (
	"encoding/json"
	"net/http"
	"testing"

	"vera-app/backend/apicontract"
)

// Issue #467: the desktop reaches the selector through these bindings. The API
// integration suite proves the server behaviour; these tests prove the desktop
// wrapper sends the promised query and maps the answer without dropping a
// field the modal renders.

func TestListPOSourceQuotationsMapsPageAndQuery(t *testing.T) {
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/po-sources" {
			t.Errorf("path = %s; want /v1/po-sources", request.URL.Path)
		}
		query := request.URL.Query()
		if query.Get("page") != "2" {
			t.Errorf("page = %q; want 2", query.Get("page"))
		}
		if query.Get("search") != "infineon" {
			t.Errorf("search = %q; want infineon", query.Get("search"))
		}
		if query.Get("hideUsed") != "true" {
			t.Errorf("hideUsed = %q; want true", query.Get("hideUsed"))
		}
		_ = json.NewEncoder(writer).Encode(apicontract.POSourceListResponse{
			Page:       2,
			PageSize:   15,
			Total:      17,
			TotalPages: 2,
			Quotations: []apicontract.POSourceQuotationRow{{
				ID: 12, QuoteNumber: "1502260012", Subject: "Electrical",
				CustomerName:   "PT. Infineon Technologies Batam",
				LatestRevision: 2, IssuedRevisionCount: 3,
				ActivePO: &apicontract.POSourceActivePORow{ID: 7, State: "draft"},
			}},
		})
	})

	q := newTestQuotation()
	page, err := q.ListPOSourceQuotations(POSourceQuery{
		Page: 2, Search: "infineon", HideUsed: true,
	})
	if err != nil {
		t.Fatalf("ListPOSourceQuotations failed: %v", err)
	}
	if page.Page != 2 || page.PageSize != 15 || page.Total != 17 || page.TotalPages != 2 {
		t.Errorf("page metadata = %+v; want 2/15/17/2", page)
	}
	if len(page.Quotations) != 1 {
		t.Fatalf("rows = %d; want 1", len(page.Quotations))
	}
	row := page.Quotations[0]
	if row.ID != 12 || row.QuoteNumber != "1502260012" || row.LatestRevision != 2 ||
		row.IssuedRevisionCount != 3 || row.ActivePO == nil || row.ActivePO.ID != 7 ||
		row.ActivePO.State != "draft" {
		t.Errorf("row = %+v; want the full selectable shape with its active draft", row)
	}
}

func TestListPOSourceQuotationsSendsQueueOnlyWhenSet(t *testing.T) {
	var seenQuery []map[string][]string
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		seenQuery = append(seenQuery, request.URL.Query())
		_ = json.NewEncoder(writer).Encode(apicontract.POSourceListResponse{
			Quotations: []apicontract.POSourceQuotationRow{},
		})
	})

	q := newTestQuotation()
	if _, err := q.ListPOSourceQuotations(POSourceQuery{Queue: "awaiting"}); err != nil {
		t.Fatalf("ListPOSourceQuotations with queue failed: %v", err)
	}
	if _, err := q.ListPOSourceQuotations(POSourceQuery{}); err != nil {
		t.Fatalf("ListPOSourceQuotations without queue failed: %v", err)
	}
	if len(seenQuery) != 2 {
		t.Fatalf("requests = %d; want 2", len(seenQuery))
	}
	if got := seenQuery[0]["queue"]; len(got) != 1 || got[0] != "awaiting" {
		t.Errorf("queue = %v; want [awaiting]", got)
	}
	if got, present := seenQuery[1]["queue"]; present {
		t.Errorf("empty queue sent as %v; want parameter omitted", got)
	}
}

func TestListPOSourceRevisionsMapsNewestFirst(t *testing.T) {
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/po-sources/12/revisions" {
			t.Errorf("path = %s; want /v1/po-sources/12/revisions", request.URL.Path)
		}
		_ = json.NewEncoder(writer).Encode(apicontract.POSourceRevisionsResponse{
			QuotationID: 12, QuoteNumber: "1502260012", Subject: "Electrical",
			CustomerName: "PT. Infineon Technologies Batam",
			Revisions: []apicontract.POSourceRevisionRow{
				{Revision: 2, IssuedAt: "2026-10-20T10:00:00+07:00"},
				{Revision: 1, IssuedAt: "2026-10-18T10:00:00+07:00"},
			},
		})
	})

	q := newTestQuotation()
	detail, err := q.ListPOSourceRevisions(12)
	if err != nil {
		t.Fatalf("ListPOSourceRevisions failed: %v", err)
	}
	if detail.QuotationID != 12 || detail.QuoteNumber != "1502260012" {
		t.Errorf("identity = %+v; want quotation 12", detail)
	}
	if len(detail.Revisions) != 2 || detail.Revisions[0].Revision != 2 {
		t.Errorf("revisions = %+v; want newest first", detail.Revisions)
	}
}

func TestValidatePOSourcePostsTheExactPair(t *testing.T) {
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/po-sources/validate" || request.Method != http.MethodPost {
			t.Errorf("%s %s; want POST /v1/po-sources/validate", request.Method, request.URL.Path)
		}
		var body apicontract.POSourceValidateRequest
		if err := json.NewDecoder(request.Body).Decode(&body); err != nil {
			t.Errorf("decode body: %v", err)
		}
		if body.QuotationID != 12 || body.RevisionNumber == nil || *body.RevisionNumber != 2 {
			t.Errorf("body = %+v; want 12/2", body)
		}
		_ = json.NewEncoder(writer).Encode(apicontract.POSourceValidationResponse{
			Valid: false, Reason: "revision_not_found",
			QuotationID: 12, RevisionNumber: 2,
		})
	})

	q := newTestQuotation()
	validation, err := q.ValidatePOSource(POSourceSelection{QuotationID: 12, RevisionNumber: 2})
	if err != nil {
		t.Fatalf("ValidatePOSource failed: %v", err)
	}
	if validation.Valid || validation.Reason != "revision_not_found" {
		t.Errorf("validation = %+v; want an invalid revision answer", validation)
	}
}

func TestPOSourceBindingsRequireSignIn(t *testing.T) {
	t.Setenv("VERA_NO_KEYRING", "1")
	_ = ClearSessionToken()
	q := newTestQuotation()
	if _, err := q.ListPOSourceQuotations(POSourceQuery{Page: 1}); err == nil {
		t.Error("ListPOSourceQuotations without a session succeeded")
	}
	if _, err := q.ListPOSourceRevisions(1); err == nil {
		t.Error("ListPOSourceRevisions without a session succeeded")
	}
	if _, err := q.ValidatePOSource(POSourceSelection{QuotationID: 1}); err == nil {
		t.Error("ValidatePOSource without a session succeeded")
	}
	if _, err := q.GetPOSourceOccupancy(1); err == nil {
		t.Error("GetPOSourceOccupancy without a session succeeded")
	}
}

// Issue #499: the archived detail page's occupancy read. The binding sends no
// revision -- occupancy belongs to the Quotation -- and maps both the one
// active record (draft or saved) and the free answer without inventing one.
func TestGetPOSourceOccupancyMapsTheActiveRecordAndFreeAnswer(t *testing.T) {
	answers := []apicontract.POSourceOccupancyResponse{
		{QuotationID: 12, ActivePO: &apicontract.POSourceActivePORow{ID: 7, State: "saved"}},
		{QuotationID: 12},
	}
	calls := 0
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodGet || request.URL.Path != "/v1/po-sources/12/occupancy" {
			t.Errorf("%s %s; want GET /v1/po-sources/12/occupancy",
				request.Method, request.URL.Path)
		}
		if request.URL.Query().Encode() != "" {
			t.Errorf("query = %q; occupancy takes no revision", request.URL.RawQuery)
		}
		_ = json.NewEncoder(writer).Encode(answers[calls])
		calls++
	})

	q := newTestQuotation()
	occupied, err := q.GetPOSourceOccupancy(12)
	if err != nil {
		t.Fatalf("GetPOSourceOccupancy failed: %v", err)
	}
	if occupied.QuotationID != 12 || occupied.ActivePO == nil ||
		occupied.ActivePO.ID != 7 || occupied.ActivePO.State != "saved" {
		t.Errorf("occupied answer = %+v; want quotation 12 saved PO 7", occupied)
	}
	free, err := q.GetPOSourceOccupancy(12)
	if err != nil {
		t.Fatalf("second GetPOSourceOccupancy failed: %v", err)
	}
	if free.QuotationID != 12 || free.ActivePO != nil {
		t.Errorf("free answer = %+v; want quotation 12 with no active PO", free)
	}
}

// Issue #656: every selector read carries the same closure and expiry answer.
// The desktop wrapper is the only transport between the modal and the server,
// so a field dropped here is a badge (or a disabled Create PO) that never
// appears even though the server sent it.
func TestPOSourceReadsMapClosureAndExpiry(t *testing.T) {
	closedAt := "2026-11-20T03:04:05Z"
	validUntil := "2026-12-01"
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		switch request.URL.Path {
		case "/v1/po-sources":
			_ = json.NewEncoder(writer).Encode(apicontract.POSourceListResponse{
				Page: 1, PageSize: 15, Total: 1, TotalPages: 1,
				Quotations: []apicontract.POSourceQuotationRow{{
					ID: 12, QuoteNumber: "1502260012", CustomerName: "PT. Infineon",
					Closed: true, ClosedAt: &closedAt, ClosedReason: "customer cancelled",
					ValidUntil: &validUntil, ExpiredUnclosed: false,
				}},
			})
		case "/v1/po-sources/12/occupancy":
			_ = json.NewEncoder(writer).Encode(apicontract.POSourceOccupancyResponse{
				QuotationID: 12, Closed: true, ClosedAt: &closedAt,
				ClosedReason: "customer cancelled", ClosedByName: "Closure Admin",
				ValidUntil: &validUntil, ExpiredUnclosed: false,
			})
		case "/v1/po-sources/12/availability":
			_ = json.NewEncoder(writer).Encode(apicontract.POSourceAvailabilityResponse{
				QuotationID: 12, RevisionNumber: 0, LatestRevision: 0,
				Closed: true, ClosedAt: &closedAt, ClosedReason: "customer cancelled",
				ValidUntil: &validUntil, ExpiredUnclosed: false,
				Items: []apicontract.POSourceAvailabilityItemRow{
					{QuotationItemNo: 1, Label: "1", UoM: "Pc"},
				},
			})
		default:
			t.Errorf("unexpected path %s", request.URL.Path)
		}
	})

	q := newTestQuotation()
	page, err := q.ListPOSourceQuotations(POSourceQuery{Page: 1})
	if err != nil {
		t.Fatalf("ListPOSourceQuotations: %v", err)
	}
	row := page.Quotations[0]
	if !row.Closed || row.ClosedAt == nil || *row.ClosedAt != closedAt ||
		row.ClosedReason != "customer cancelled" || row.ValidUntil == nil ||
		*row.ValidUntil != validUntil || row.ExpiredUnclosed {
		t.Errorf("selector closure = %+v; want the closed row and its expiry", row)
	}

	occupancy, err := q.GetPOSourceOccupancy(12)
	if err != nil {
		t.Fatalf("GetPOSourceOccupancy: %v", err)
	}
	if !occupancy.Closed || occupancy.ClosedByName != "Closure Admin" ||
		occupancy.ClosedReason != "customer cancelled" || occupancy.ClosedAt == nil {
		t.Errorf("occupancy closure = %+v; want who/when/why", occupancy)
	}

	availability, err := q.GetQuotationAvailability(12, 0)
	if err != nil {
		t.Fatalf("GetQuotationAvailability: %v", err)
	}
	if !availability.Closed || availability.ClosedReason != "customer cancelled" ||
		availability.ValidUntil == nil || *availability.ValidUntil != validUntil {
		t.Errorf("availability closure = %+v; want the stored close", availability)
	}
}
