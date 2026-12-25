package api

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"vera-app/backend/apicontract"
	"vera-app/backend/store"
)

// Issue #725: the quotation archive's HTTP contract stays byte-shape
// compatible without paging parameters, gains page/pageSize/total/totalPages
// beside the rows when any of page, page_size or search is named, and refuses
// malformed values with a 400 and a stable code.

func seedListPageQuotation(
	t *testing.T, server *Server, code int16, customerName, subject string,
) store.QuotationRecord {
	t.Helper()
	if code != 2 {
		seedQuotationClient(t, server.database, int(code), customerName)
	}
	record, err := server.database.SaveRevision(context.Background(), store.RevisionDraft{
		CustomerCode:     code,
		CustomerName:     customerName,
		CustomerAddress:  "Jl. List " + customerName,
		RecipientName:    "Budi Santoso",
		RecipientAddress: "Jl. Recipient 9",
		Subject:          subject,
		Incoterm:         "EXW",
		ValidityDays:     30,
		PaymentTermDays:  30,
		LeadTimeDays:     10,
		TaxZone:          "NonFTZ",
		TaxCategory:      "SupplyInstall",
		Currency:         "IDR",
		HTMLSnapshot:     "<html>snapshot</html>",
		Items: []store.RevisionItem{{
			ItemNo:                1,
			Description:           "List item",
			Qty:                   1,
			UoM:                   "Lot",
			UnitPrice:             1000,
			OriginalTotal:         1000,
			MarginalizedUnitPrice: 1000,
			MarginalizedTotal:     1000,
			ListUnitPrice:         1000,
		}},
		Totals: store.RevisionTotals{
			OriginalSubtotal:          1000,
			OriginalGrand:             1000,
			MarginalizedSubtotal:      1000,
			MarginalizedGrand:         1000,
			MarginalizedGrandAfterTax: 1000,
			CustomerGrandTotal:        1000,
		},
	})
	if err != nil {
		t.Fatalf("seed quotation %q: %v", subject, err)
	}
	return record
}

func TestQuotationListUnparameterisedShapeIsUnchanged(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_quote_list_shape")
	seedListPageQuotation(t, server, 2, "PT. Shape A", "Shape subject A")
	seedListPageQuotation(t, server, 3, "PT. Shape B", "Shape subject B")

	code, body := doJSON(t, server, http.MethodGet, "/v1/quotations", token, nil)
	if code != http.StatusOK {
		t.Fatalf("unparameterised list = %d; want 200 (%v)", code, body)
	}
	if len(body) != 1 {
		t.Errorf("unparameterised list keys = %v; want only quotations", body)
	}
	quotations, ok := body["quotations"].([]any)
	if !ok || len(quotations) != 2 {
		t.Fatalf("quotations = %#v; want 2 rows", body["quotations"])
	}
	for _, forbidden := range []string{"page", "pageSize", "total", "totalPages"} {
		if _, present := body[forbidden]; present {
			t.Errorf("unparameterised response carries paging key %q", forbidden)
		}
	}
	first, _ := quotations[0].(map[string]any)
	wantKeys := []string{"id", "quoteNumber", "revision", "customerName", "subject",
		"currency", "createdAt", "displayGrand", "grandTotal", "closed"}
	if len(first) != len(wantKeys) {
		t.Errorf("row keys = %v; want exactly %v", first, wantKeys)
	}
	for _, key := range wantKeys {
		if _, present := first[key]; !present {
			t.Errorf("row missing key %q (%v)", key, first)
		}
	}
}

func TestQuotationListPagedShapeAndPagination(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_quote_list_page")
	for index := 1; index <= 5; index++ {
		code := int16(2)
		if index%2 == 0 {
			code = 3
		}
		seedListPageQuotation(t, server, code, fmt.Sprintf("PT. Page Buyer %d", index),
			fmt.Sprintf("Page subject %02d", index))
	}

	_, unpagedBody := doJSON(t, server, http.MethodGet, "/v1/quotations", token, nil)
	unpaged, _ := unpagedBody["quotations"].([]any)
	if len(unpaged) != 5 {
		t.Fatalf("unpaged rows = %d; want 5", len(unpaged))
	}

	code, body := doJSON(t, server, http.MethodGet, "/v1/quotations?page=1&page_size=2", token, nil)
	if code != http.StatusOK {
		t.Fatalf("paged list = %d; want 200 (%v)", code, body)
	}
	wantKeys := map[string]bool{"quotations": true, "page": true, "pageSize": true,
		"total": true, "totalPages": true}
	if len(body) != len(wantKeys) {
		t.Errorf("paged response keys = %v; want exactly %v", body, wantKeys)
	}
	for key := range wantKeys {
		if _, present := body[key]; !present {
			t.Errorf("paged response missing key %q (%v)", key, body)
		}
	}
	if body["page"] != 1.0 || body["pageSize"] != 2.0 ||
		body["total"] != 5.0 || body["totalPages"] != 3.0 {
		t.Errorf("page meta = page %v size %v total %v pages %v; want 1/2/5/3",
			body["page"], body["pageSize"], body["total"], body["totalPages"])
	}
	rows, _ := body["quotations"].([]any)
	if len(rows) != 2 {
		t.Fatalf("paged rows = %d; want 2", len(rows))
	}
	for index, row := range rows {
		gotID, _ := row.(map[string]any)["id"]
		wantID, _ := unpaged[index].(map[string]any)["id"]
		if gotID != wantID {
			t.Errorf("paged row %d id = %v; want unpaged order %v", index, gotID, wantID)
		}
	}

	code, beyond := doJSON(t, server, http.MethodGet, "/v1/quotations?page=4&page_size=2", token, nil)
	if code != http.StatusOK {
		t.Fatalf("page past end = %d; want 200 (%v)", code, beyond)
	}
	pastRows, ok := beyond["quotations"].([]any)
	if !ok || len(pastRows) != 0 {
		t.Errorf("page past end rows = %#v; want an empty array", beyond["quotations"])
	}
	if beyond["total"] != 5.0 || beyond["totalPages"] != 3.0 {
		t.Errorf("page past end meta total %v pages %v; want 5/3",
			beyond["total"], beyond["totalPages"])
	}

	// Any single parameter opens the paged shape and defaults the rest.
	code, bySearch := doJSON(t, server, http.MethodGet, "/v1/quotations?search=Page", token, nil)
	if code != http.StatusOK {
		t.Fatalf("search alone = %d; want 200 (%v)", code, bySearch)
	}
	if bySearch["page"] != 1.0 || bySearch["pageSize"] != 25.0 || bySearch["total"] != 5.0 {
		t.Errorf("search alone meta = %v/%v/%v; want 1/25/5",
			bySearch["page"], bySearch["pageSize"], bySearch["total"])
	}
	code, bySize := doJSON(t, server, http.MethodGet, "/v1/quotations?page_size=2", token, nil)
	if code != http.StatusOK || bySize["page"] != 1.0 || bySize["totalPages"] != 3.0 {
		t.Errorf("page_size alone = %d %v; want page 1 and 3 total pages", code, bySize)
	}
	code, byPage := doJSON(t, server, http.MethodGet, "/v1/quotations?page=2", token, nil)
	if code != http.StatusOK || byPage["pageSize"] != 25.0 || byPage["total"] != 5.0 {
		t.Errorf("page alone = %d %v; want default size 25 and total 5", code, byPage)
	}
}

func TestQuotationListSearchAndValidation(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_quote_list_validation")
	byNumber := seedListPageQuotation(t, server, 2, "PT. Search Buyer", "Plain subject")
	byCustomer := seedListPageQuotation(t, server, 3, "PT. Angkasa Nusantara", "Other subject")
	bySubject := seedListPageQuotation(t, server, 2, "PT. Third Buyer", "Reinforced Gasket Assembly")
	escaped := seedListPageQuotation(t, server, 3, "PT. Escape Buyer", `Discount 50%_off\path`)

	searchRows := func(query string) []any {
		t.Helper()
		code, body := doJSON(t, server, http.MethodGet, "/v1/quotations?"+query, token, nil)
		if code != http.StatusOK {
			t.Fatalf("GET /v1/quotations?%s = %d; want 200 (%v)", query, code, body)
		}
		rows, _ := body["quotations"].([]any)
		return rows
	}

	if rows := searchRows("search=" + byNumber.QuoteNumber); len(rows) != 1 {
		t.Errorf("quote number search rows = %d; want 1", len(rows))
	}
	if rows := searchRows("search=" + url.QueryEscape("  ANGKASA  ")); len(rows) != 1 ||
		rows[0].(map[string]any)["id"] != float64(byCustomer.ID) {
		t.Errorf("customer search = %v; want only quotation %d", rows, byCustomer.ID)
	}
	if rows := searchRows("search=" + url.QueryEscape("buyer gasket")); len(rows) != 1 ||
		rows[0].(map[string]any)["id"] != float64(bySubject.ID) {
		t.Errorf("token AND search = %v; want only quotation %d", rows, bySubject.ID)
	}
	if rows := searchRows("search=" + url.QueryEscape(`50%_off\path`)); len(rows) != 1 ||
		rows[0].(map[string]any)["id"] != float64(escaped.ID) {
		t.Errorf("escaped wildcard search = %v; want only quotation %d", rows, escaped.ID)
	}
	if rows := searchRows("search=%25"); len(rows) != 1 ||
		rows[0].(map[string]any)["id"] != float64(escaped.ID) {
		t.Errorf("literal percent search = %v; want only the literal percent row", rows)
	}

	invalid := []struct {
		name  string
		query string
	}{
		{"page zero", "page=0"},
		{"page negative", "page=-1"},
		{"page not a number", "page=one"},
		{"page empty", "page="},
		{"page size zero", "page_size=0"},
		{"page size negative", "page_size=-1"},
		{"page size above bound", "page_size=101"},
		{"page size not a number", "page_size=one"},
		{"page size empty", "page_size="},
		{"search over 200 characters", "search=" + strings.Repeat("a", 201)},
		{"search over five tokens", "search=" + url.QueryEscape("one two three four five six")},
		{"unrepresentable page", "page=368934881474191034&page_size=25"},
	}
	for _, tc := range invalid {
		t.Run(tc.name, func(t *testing.T) {
			code, body := doJSON(t, server, http.MethodGet, "/v1/quotations?"+tc.query, token, nil)
			if code != http.StatusBadRequest {
				t.Fatalf("GET ?%s = %d; want 400 (%v)", tc.query, code, body)
			}
			if body["code"] != apicontract.QuotationListInvalidCode {
				t.Errorf("error code = %v; want %q", body["code"], apicontract.QuotationListInvalidCode)
			}
			if message, _ := body["error"].(string); message == "" {
				t.Errorf("error message is empty: %v", body)
			}
		})
	}

	// The boundaries themselves are accepted.
	for _, query := range []string{
		"page=1&page_size=1",
		"page=1&page_size=100",
		"search=" + strings.Repeat("a", 200),
		"search=" + url.QueryEscape("one two three four five"),
	} {
		code, body := doJSON(t, server, http.MethodGet, "/v1/quotations?"+query, token, nil)
		if code != http.StatusOK {
			t.Errorf("boundary query %q = %d; want 200 (%v)", query, code, body)
		}
	}
}

func TestQuotationListPagedRequiresSession(t *testing.T) {
	server, _ := testQuotationServer(t, "vera_api_quote_list_auth")
	code, _ := doJSON(t, server, http.MethodGet, "/v1/quotations?page=1", "", nil)
	if code != http.StatusUnauthorized {
		t.Errorf("unauthenticated paged list = %d; want 401", code)
	}
}
