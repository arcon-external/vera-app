package backend

import (
	"encoding/json"
	"net/http"
	"testing"

	"vera-app/backend/apicontract"
)

// Issue #725: desktop bindings for the paged quotation archive and drafts
// list. The wrapper always sends page and page_size (with defaults for zero
// fields) and search only when non-empty, then maps every row field and the
// page metadata the server answered.

func TestListQuotationsPageSendsParamsAndMapsFields(t *testing.T) {
	var seenQuery map[string][]string
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodGet || request.URL.Path != "/v1/quotations" {
			t.Errorf("request = %s %s; want GET /v1/quotations", request.Method, request.URL.Path)
		}
		seenQuery = request.URL.Query()
		_ = json.NewEncoder(writer).Encode(apicontract.QuotationListPageResponse{
			Quotations: []apicontract.QuotationSummaryRow{{
				ID: 9, QuoteNumber: "1502260009", RevisionNumber: 2,
				CustomerName: "PT. Buyer", Subject: "Pump skid",
				Currency: "USD", CreatedAt: "2026-12-01T10:00:00Z",
				GrandTotal: 123400, DisplayGrand: "$ 1,234.00", Closed: true,
			}},
			Page: 2, PageSize: 50, Total: 134, TotalPages: 3,
		})
	})

	q := newTestQuotation()
	page, err := q.ListQuotationsPage(ListPageQuery{
		Page: 2, PageSize: 50, Search: "  pump impeller  ",
	})
	if err != nil {
		t.Fatalf("ListQuotationsPage failed: %v", err)
	}
	if seenQuery["page"][0] != "2" || seenQuery["page_size"][0] != "50" ||
		seenQuery["search"][0] != "pump impeller" {
		t.Errorf("sent query = %v; want page=2 page_size=50 search=pump impeller", seenQuery)
	}
	if len(page.Quotations) != 1 {
		t.Fatalf("rows = %d; want 1", len(page.Quotations))
	}
	row := page.Quotations[0]
	if row.ID != 9 || row.QuoteNumber != "1502260009" || row.RevisionNumber != 2 ||
		row.CustomerName != "PT. Buyer" || row.Subject != "Pump skid" ||
		row.Currency != "USD" || row.CreatedAt != "2026-12-01T10:00:00Z" ||
		row.GrandTotal != 123400 || row.DisplayGrand != "$ 1,234.00" || !row.Closed {
		t.Errorf("mapped row = %+v; want every summary field preserved", row)
	}
	if page.Page != 2 || page.PageSize != 50 || page.Total != 134 || page.TotalPages != 3 {
		t.Errorf("page meta = %d/%d/%d/%d; want 2/50/134/3",
			page.Page, page.PageSize, page.Total, page.TotalPages)
	}
}

func TestListQuotationsPageDefaultsAndSearchOmission(t *testing.T) {
	var seenQuery map[string][]string
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		seenQuery = request.URL.Query()
		_ = json.NewEncoder(writer).Encode(apicontract.QuotationListPageResponse{
			Quotations: []apicontract.QuotationSummaryRow{},
			Page:       1, PageSize: 25, Total: 0, TotalPages: 1,
		})
	})

	q := newTestQuotation()
	page, err := q.ListQuotationsPage(ListPageQuery{Search: "   "})
	if err != nil {
		t.Fatalf("ListQuotationsPage zero query failed: %v", err)
	}
	if len(seenQuery["page"]) != 1 || seenQuery["page"][0] != "1" ||
		len(seenQuery["page_size"]) != 1 || seenQuery["page_size"][0] != "25" {
		t.Errorf("default sent query = %v; want page=1 page_size=25", seenQuery)
	}
	if _, hasSearch := seenQuery["search"]; hasSearch {
		t.Errorf("blank search was sent: %v", seenQuery)
	}
	if len(page.Quotations) != 0 || page.Page != 1 || page.TotalPages != 1 {
		t.Errorf("empty page = %+v; want empty rows and meta preserved", page)
	}
}

func TestListQuotationsPageRequiresSignIn(t *testing.T) {
	t.Setenv("VERA_NO_KEYRING", "1")
	_ = ClearSessionToken()
	q := newTestQuotation()
	if _, err := q.ListQuotationsPage(ListPageQuery{Page: 1, PageSize: 25}); err == nil {
		t.Fatal("ListQuotationsPage without a session succeeded; want denial")
	}
}

func TestListDraftsPageSendsParamsAndMapsFields(t *testing.T) {
	var seenQuery map[string][]string
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodGet || request.URL.Path != "/v1/drafts" {
			t.Errorf("request = %s %s; want GET /v1/drafts", request.Method, request.URL.Path)
		}
		seenQuery = request.URL.Query()
		_ = json.NewEncoder(writer).Encode(apicontract.DraftListPageResponse{
			Drafts: []apicontract.DraftSummaryRow{{
				ID: 7, Label: "Roof", Subject: "Roof works",
				CustomerName: "PT. Owner", ItemCount: 3,
				UpdatedAt: "2026-12-02T09:30:00Z", DisplayName: "Roof",
			}},
			Page: 3, PageSize: 10, Total: 42, TotalPages: 5,
		})
	})

	q := newTestQuotation()
	page, err := q.ListDraftsPage(ListPageQuery{
		Page: 3, PageSize: 10, Search: "  roof works  ",
	})
	if err != nil {
		t.Fatalf("ListDraftsPage failed: %v", err)
	}
	if seenQuery["page"][0] != "3" || seenQuery["page_size"][0] != "10" ||
		seenQuery["search"][0] != "roof works" {
		t.Errorf("sent query = %v; want page=3 page_size=10 search=roof works", seenQuery)
	}
	if len(page.Drafts) != 1 {
		t.Fatalf("draft rows = %d; want 1", len(page.Drafts))
	}
	row := page.Drafts[0]
	if row.ID != 7 || row.Label != "Roof" || row.Subject != "Roof works" ||
		row.CustomerName != "PT. Owner" || row.ItemCount != 3 ||
		row.UpdatedAt != "2026-12-02T09:30:00Z" || row.DisplayName != "Roof" {
		t.Errorf("mapped draft = %+v; want every summary field preserved", row)
	}
	if page.Page != 3 || page.PageSize != 10 || page.Total != 42 || page.TotalPages != 5 {
		t.Errorf("draft page meta = %d/%d/%d/%d; want 3/10/42/5",
			page.Page, page.PageSize, page.Total, page.TotalPages)
	}
}

func TestListDraftsPageDefaultsAndRequiresSignIn(t *testing.T) {
	var seenQuery map[string][]string
	stubAPIClient(t, func(writer http.ResponseWriter, request *http.Request) {
		seenQuery = request.URL.Query()
		_ = json.NewEncoder(writer).Encode(apicontract.DraftListPageResponse{
			Drafts:     []apicontract.DraftSummaryRow{},
			Page:       1,
			PageSize:   25,
			Total:      0,
			TotalPages: 1,
		})
	})
	q := newTestQuotation()
	if _, err := q.ListDraftsPage(ListPageQuery{}); err != nil {
		t.Fatalf("ListDraftsPage zero query failed: %v", err)
	}
	if seenQuery["page"][0] != "1" || seenQuery["page_size"][0] != "25" {
		t.Errorf("default draft query = %v; want page=1 page_size=25", seenQuery)
	}
	if _, hasSearch := seenQuery["search"]; hasSearch {
		t.Errorf("blank draft search was sent: %v", seenQuery)
	}

	t.Setenv("VERA_NO_KEYRING", "1")
	_ = ClearSessionToken()
	if _, err := newTestQuotation().ListDraftsPage(ListPageQuery{Page: 1, PageSize: 25}); err == nil {
		t.Fatal("ListDraftsPage without a session succeeded; want denial")
	}
}
