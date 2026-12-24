package api

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"vera-app/backend/apicontract"
)

// Issue #725: the drafts list keeps its original {drafts:[...]} shape without
// paging parameters, adds page/pageSize/total/totalPages when any of page,
// page_size or search is named, and counts only the caller's own drafts.

func saveListDraft(
	t *testing.T, server *Server, token, label, subject, customerName string,
) int64 {
	t.Helper()
	return saveDraft(t, server, token, map[string]any{
		"label":        label,
		"subject":      subject,
		"customerName": customerName,
		"itemCount":    1,
		"payload":      json.RawMessage(`{"v":1}`),
	})
}

func TestDraftListUnparameterisedShapeIsUnchanged(t *testing.T) {
	server, ownerToken, intruderToken, _ := draftTestServer(t, "vera_api_draft_list_shape")
	saveListDraft(t, server, ownerToken, "Owner A", "Owner subject A", "PT. Owner")
	saveListDraft(t, server, ownerToken, "Owner B", "Owner subject B", "PT. Owner")
	saveListDraft(t, server, intruderToken, "Intruder", "Other subject", "PT. Intruder")

	code, body := doJSON(t, server, http.MethodGet, "/v1/drafts", ownerToken, nil)
	if code != http.StatusOK {
		t.Fatalf("unparameterised drafts = %d; want 200 (%v)", code, body)
	}
	if len(body) != 1 {
		t.Errorf("unparameterised drafts keys = %v; want only drafts", body)
	}
	for _, forbidden := range []string{"page", "pageSize", "total", "totalPages"} {
		if _, present := body[forbidden]; present {
			t.Errorf("unparameterised response carries paging key %q", forbidden)
		}
	}
	drafts, ok := body["drafts"].([]any)
	if !ok || len(drafts) != 2 {
		t.Fatalf("drafts = %#v; want 2 rows", body["drafts"])
	}
	row, _ := drafts[0].(map[string]any)
	wantKeys := []string{"id", "label", "subject", "customerName", "itemCount",
		"updatedAt", "displayName"}
	if len(row) != len(wantKeys) {
		t.Errorf("draft row keys = %v; want exactly %v", row, wantKeys)
	}
	for _, key := range wantKeys {
		if _, present := row[key]; !present {
			t.Errorf("draft row missing key %q (%v)", key, row)
		}
	}
}

func TestDraftListPagedShapeAndOwnership(t *testing.T) {
	server, ownerToken, intruderToken, _ := draftTestServer(t, "vera_api_draft_list_page")
	for index := 1; index <= 5; index++ {
		saveListDraft(t, server, ownerToken, "Owner Roof Estimate",
			"Owner subject", "PT. Owner Buyer")
		_ = index
	}
	for index := 1; index <= 3; index++ {
		saveListDraft(t, server, intruderToken, "Intruder Roof Estimate",
			"Owner subject", "PT. Owner Buyer")
	}

	_, unpagedBody := doJSON(t, server, http.MethodGet, "/v1/drafts", ownerToken, nil)
	unpaged, _ := unpagedBody["drafts"].([]any)
	if len(unpaged) != 5 {
		t.Fatalf("owner unpaged drafts = %d; want 5", len(unpaged))
	}

	code, body := doJSON(t, server, http.MethodGet, "/v1/drafts?page=1&page_size=2", ownerToken, nil)
	if code != http.StatusOK {
		t.Fatalf("paged drafts = %d; want 200 (%v)", code, body)
	}
	wantKeys := map[string]bool{"drafts": true, "page": true, "pageSize": true,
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
		t.Errorf("draft page meta = page %v size %v total %v pages %v; want 1/2/5/3",
			body["page"], body["pageSize"], body["total"], body["totalPages"])
	}
	rows, _ := body["drafts"].([]any)
	if len(rows) != 2 {
		t.Fatalf("paged drafts rows = %d; want 2", len(rows))
	}
	for index, row := range rows {
		gotID, _ := row.(map[string]any)["id"]
		wantID, _ := unpaged[index].(map[string]any)["id"]
		if gotID != wantID {
			t.Errorf("paged draft row %d id = %v; want unpaged order %v", index, gotID, wantID)
		}
	}

	code, beyond := doJSON(t, server, http.MethodGet, "/v1/drafts?page=4&page_size=2", ownerToken, nil)
	if code != http.StatusOK {
		t.Fatalf("drafts page past end = %d; want 200 (%v)", code, beyond)
	}
	pastRows, ok := beyond["drafts"].([]any)
	if !ok || len(pastRows) != 0 {
		t.Errorf("drafts page past end rows = %#v; want an empty array", beyond["drafts"])
	}
	if beyond["total"] != 5.0 || beyond["totalPages"] != 3.0 {
		t.Errorf("drafts page past end meta total %v pages %v; want 5/3",
			beyond["total"], beyond["totalPages"])
	}

	// The intruder's own list counts only their own drafts.
	code, intruderBody := doJSON(t, server, http.MethodGet, "/v1/drafts?page=1&page_size=25", intruderToken, nil)
	if code != http.StatusOK || intruderBody["total"] != 3.0 {
		t.Errorf("intruder paged drafts = %d total %v; want 200/3", code, intruderBody["total"])
	}

	// Search matches both accounts' drafts, but the owner's total counts 5.
	code, bySearch := doJSON(t, server, http.MethodGet, "/v1/drafts?search="+url.QueryEscape("roof estimate"), ownerToken, nil)
	if code != http.StatusOK {
		t.Fatalf("drafts search alone = %d; want 200 (%v)", code, bySearch)
	}
	if bySearch["page"] != 1.0 || bySearch["pageSize"] != 25.0 || bySearch["total"] != 5.0 {
		t.Errorf("drafts search alone meta = %v/%v/%v; want 1/25/5",
			bySearch["page"], bySearch["pageSize"], bySearch["total"])
	}
	// Search covers label, customer name and subject with escaped wildcards.
	marked := saveListDraft(t, server, ownerToken, `Discount 50%_off\path`, "Escape subject", "PT. Escape")
	code, escapedBody := doJSON(t, server, http.MethodGet,
		"/v1/drafts?search="+url.QueryEscape(`50%_off\path`), ownerToken, nil)
	if code != http.StatusOK {
		t.Fatalf("escaped draft search = %d; want 200 (%v)", code, escapedBody)
	}
	escapedRows, _ := escapedBody["drafts"].([]any)
	if len(escapedRows) != 1 || escapedRows[0].(map[string]any)["id"] != float64(marked) {
		t.Errorf("escaped draft search = %v; want only draft %d", escapedRows, marked)
	}
	code, percentBody := doJSON(t, server, http.MethodGet, "/v1/drafts?search=%25", ownerToken, nil)
	if code != http.StatusOK {
		t.Fatalf("percent draft search = %d; want 200 (%v)", code, percentBody)
	}
	if percentRows, _ := percentBody["drafts"].([]any); len(percentRows) != 1 {
		t.Errorf("literal percent draft search rows = %v; want only the literal row", percentRows)
	}
	if code, bySize := func() (int, map[string]any) {
		return doJSON(t, server, http.MethodGet, "/v1/drafts?page_size=2", ownerToken, nil)
	}(); code != http.StatusOK || bySize["page"] != 1.0 || bySize["total"] != 6.0 {
		t.Errorf("drafts page_size alone = %d %v; want page 1 total 6", code, bySize)
	}
}

func TestDraftListRejectsMalformedPaging(t *testing.T) {
	server, ownerToken, _, _ := draftTestServer(t, "vera_api_draft_list_validation")
	saveListDraft(t, server, ownerToken, "One", "Subject", "PT. Owner")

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
			code, body := doJSON(t, server, http.MethodGet, "/v1/drafts?"+tc.query, ownerToken, nil)
			if code != http.StatusBadRequest {
				t.Fatalf("GET /v1/drafts?%s = %d; want 400 (%v)", tc.query, code, body)
			}
			if body["code"] != apicontract.DraftListInvalidCode {
				t.Errorf("error code = %v; want %q", body["code"], apicontract.DraftListInvalidCode)
			}
			if message, _ := body["error"].(string); message == "" {
				t.Errorf("error message is empty: %v", body)
			}
		})
	}

	for _, query := range []string{
		"page=1&page_size=1",
		"page=1&page_size=100",
		"search=" + strings.Repeat("a", 200),
		"search=" + url.QueryEscape("one two three four five"),
	} {
		code, body := doJSON(t, server, http.MethodGet, "/v1/drafts?"+query, ownerToken, nil)
		if code != http.StatusOK {
			t.Errorf("boundary drafts query %q = %d; want 200 (%v)", query, code, body)
		}
	}
}
