package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// encodeDecode round-trips a decoded JSON body into a typed struct, so each
// assertion names its fields instead of digging through map[string]any.
func encodeDecode(t *testing.T, from any, to any) {
	t.Helper()
	encoded, err := json.Marshal(from)
	if err != nil {
		t.Fatalf("encode decoded body: %v", err)
	}
	if err := json.Unmarshal(encoded, to); err != nil {
		t.Fatalf("decode typed body: %v", err)
	}
}

// Issue #467: the PO source selector reads issued Quotations and their
// revisions. These tests drive the authenticated HTTP surface against a real
// disposable schema: pagination, search across every promised field, the
// exclusion of unsaved drafts, the eligibility passthrough, revision listing
// and the confirm-time revalidation.
//
// They deliberately observe public behaviour only: a row's JSON, a status
// code, and a persisted outcome. The SQL behind them may change entirely.

// poSourceInput builds a minimal valid quotation input. The item text is a
// parameter because search is the behaviour under test.
func poSourceInput(subject, item string) map[string]any {
	return map[string]any{
		"Items": []map[string]any{
			{"Description": item, "Qty": 1, "UoM": "Lot", "UnitPrice": 100000},
		},
		"Subject":       subject,
		"RecipientName": "Test Recipient",
		"TaxZone":       "FTZ",
		"Validity":      30,
		"PaymentTerm":   30,
		"LeadTimeDays":  10,
		"CustomerID":    2,
		"Incoterm":      "EXW",
	}
}

// poSourcePackageInput is one line whose priced sub-item carries the text the
// search must find. Sub-items are the composition of a package line, and the
// selector promises to search them too.
func poSourcePackageInput(subject, subItem string) map[string]any {
	return map[string]any{
		"Items": []map[string]any{
			{
				"Description": "Package line",
				"Qty":         1,
				"UoM":         "Lot",
				"SubItems": []map[string]any{
					{
						"Description": subItem,
						"UoM":         "Unit",
						"UnitCost":    100000,
						"Qty":         1,
					},
				},
			},
		},
		"Subject":       subject,
		"RecipientName": "Test Recipient",
		"TaxZone":       "FTZ",
		"Validity":      30,
		"PaymentTerm":   30,
		"LeadTimeDays":  10,
		"CustomerID":    2,
		"Incoterm":      "EXW",
	}
}

func exportForSelector(t *testing.T, server *Server, token string, input map[string]any) (int64, string) {
	t.Helper()
	code, body := doJSON(t, server, http.MethodPost, "/v1/quotations/export", token, input)
	if code != http.StatusCreated {
		t.Fatalf("export = %d; want 201 (%v)", code, body)
	}
	id, _ := body["id"].(float64)
	number, _ := body["quoteNumber"].(string)
	if id < 1 || number == "" {
		t.Fatalf("export returned id %v number %q", body["id"], number)
	}
	return int64(id), number
}

func exportNextRevision(t *testing.T, server *Server, token, quoteNumber string, revision int, input map[string]any) {
	t.Helper()
	code, body := doJSON(t, server, http.MethodPost, "/v1/quotations/export", token, map[string]any{
		"input":       input,
		"quoteNumber": quoteNumber,
		"revision":    revision,
	})
	if code != http.StatusCreated {
		t.Fatalf("export revision %d = %d; want 201 (%v)", revision, code, body)
	}
}

type poSourceActivePO struct {
	ID    int64  `json:"id"`
	State string `json:"state"`
}

type poSourceRow struct {
	ID                   int64             `json:"id"`
	QuoteNumber          string            `json:"quoteNumber"`
	Subject              string            `json:"subject"`
	CustomerName         string            `json:"customerName"`
	LatestRevision       int16             `json:"latestRevision"`
	IssuedRevisionCount  int               `json:"issuedRevisionCount"`
	ActivePO             *poSourceActivePO `json:"activePO"`
	AllBought            bool              `json:"allBought"`
	LeafCount            int               `json:"leafCount"`
	RemainingLeafCount   int               `json:"remainingLeafCount"`
	SavedPOCount         int               `json:"savedPoCount"`
	DraftPOCount         int               `json:"draftPoCount"`
	LegacyHeaderDiscount bool              `json:"legacyHeaderDiscount"`
	Closed               bool              `json:"closed"`
	ClosedAt             *string           `json:"closedAt"`
	ClosedReason         string            `json:"closedReason"`
	ValidUntil           *string           `json:"validUntil"`
	ExpiredUnclosed      bool              `json:"expiredUnclosed"`
}

type poSourceList struct {
	Quotations []poSourceRow `json:"quotations"`
	Page       int           `json:"page"`
	PageSize   int           `json:"pageSize"`
	Total      int           `json:"total"`
	TotalPages int           `json:"totalPages"`
}

func decodePOList(t *testing.T, body map[string]any) poSourceList {
	t.Helper()
	var list poSourceList
	encodeDecode(t, body, &list)
	return list
}

func listPOSources(t *testing.T, server *Server, token, query string) poSourceList {
	t.Helper()
	code, body := doJSON(t, server, http.MethodGet, "/v1/po-sources"+query, token, nil)
	if code != http.StatusOK {
		t.Fatalf("GET /v1/po-sources%s = %d; want 200 (%v)", query, code, body)
	}
	return decodePOList(t, body)
}

func TestPOSourceListPaginatesIssuedQuotationsFifteenPerPage(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_sources_page")

	for i := 1; i <= 16; i++ {
		exportForSelector(t, server, token, poSourceInput(fmt.Sprintf("Bulk quotation %02d", i), "Bulk item"))
	}

	first := listPOSources(t, server, token, "?page=1")
	if first.PageSize != 15 {
		t.Errorf("pageSize = %d; want 15", first.PageSize)
	}
	if first.Total != 16 {
		t.Errorf("total = %d; want 16", first.Total)
	}
	if first.TotalPages != 2 {
		t.Errorf("totalPages = %d; want 2", first.TotalPages)
	}
	if len(first.Quotations) != 15 {
		t.Fatalf("page 1 rows = %d; want 15", len(first.Quotations))
	}
	second := listPOSources(t, server, token, "?page=2")
	if len(second.Quotations) != 1 {
		t.Fatalf("page 2 rows = %d; want 1", len(second.Quotations))
	}
	// Newest first: the page-2 row is the oldest of the sixteen, and the
	// page-1 rows descend by id.
	if second.Quotations[0].Subject != "Bulk quotation 01" {
		t.Errorf("page 2 subject = %q; want the oldest quotation", second.Quotations[0].Subject)
	}
	if first.Quotations[0].ID <= first.Quotations[1].ID {
		t.Errorf("rows are not newest-first: ids %d then %d", first.Quotations[0].ID, first.Quotations[1].ID)
	}

	row := first.Quotations[0]
	if row.QuoteNumber == "" || !strings.Contains(row.CustomerName, "Infineon") {
		t.Errorf("row identity = %+v; want a quote number and the customer name", row)
	}
	if row.LatestRevision != 0 || row.IssuedRevisionCount != 1 {
		t.Errorf("row revision facts = latest %d, count %d; want 0 and 1", row.LatestRevision, row.IssuedRevisionCount)
	}
	if row.ActivePO != nil {
		t.Errorf("row claims an active PO before one exists")
	}
}

// TestPOSourceListRejectsAnUnrepresentablePage is the regression for a page
// whose (page-1)*15 offset overflows a signed 64-bit integer. The handler used
// to accept it and Postgres answered the negative OFFSET with an error,
// turning malformed input into a 500. 614891469123651722 is
// floor(MaxInt64/15)+2: one past the largest page with a representable offset.
func TestPOSourceListRejectsAnUnrepresentablePage(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_sources_page_overflow")

	const page = "614891469123651722"
	code, body := doJSON(t, server, http.MethodGet, "/v1/po-sources?page="+page, token, nil)
	if code != http.StatusBadRequest {
		t.Fatalf("GET page=%s = %d; want 400, never 500 (%v)", page, code, body)
	}
}

// TestPOSourceListAcceptsTheLargestRepresentablePage pins the other side of
// that boundary, including the exact page echo. The guard must reject only the
// pages whose offset cannot be represented; a page past the end stays an empty
// page, not a 404 or a clamp.
func TestPOSourceListAcceptsTheLargestRepresentablePage(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_sources_page_boundary")

	// floor(MaxInt64/15)+1. Decode the typed body directly rather than through
	// doJSON: that helper's intermediate map[string]any turns the page into a
	// float64, so a 19-digit value would be rounded before the echo comparison.
	const page = int64(614891469123651721)
	request := httptest.NewRequest(http.MethodGet, "/v1/po-sources?page="+strconv.FormatInt(page, 10), nil)
	request.Header.Set("Authorization", "Bearer "+token)
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("GET page=%d = %d; want 200 (%s)", page, recorder.Code, recorder.Body.String())
	}
	var list poSourceList
	if err := json.Unmarshal(recorder.Body.Bytes(), &list); err != nil {
		t.Fatalf("decode response: %v (%s)", err, recorder.Body.String())
	}
	if int64(list.Page) != page {
		t.Errorf("page echo = %d; want exactly %d", list.Page, page)
	}
	if len(list.Quotations) != 0 {
		t.Errorf("rows = %d; want an empty page past the end", len(list.Quotations))
	}
	if list.PageSize != 15 || list.TotalPages < 1 {
		t.Errorf("page meta = %+v; want page size 15 and at least one total page", list)
	}
}

func TestPOSourceListCountsEveryIssuedRevisionAndShowsTheLatest(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_sources_revisions_count")

	id, number := exportForSelector(t, server, token, poSourceInput("First issue", "First item"))
	exportNextRevision(t, server, token, number, 1, poSourceInput("Second issue", "Second item"))

	list := listPOSources(t, server, token, "")
	if len(list.Quotations) != 1 {
		t.Fatalf("rows = %d; want 1 quotation with two revisions", len(list.Quotations))
	}
	row := list.Quotations[0]
	if row.ID != id {
		t.Errorf("row id = %d; want %d", row.ID, id)
	}
	if row.LatestRevision != 1 {
		t.Errorf("latest revision = %d; want 1", row.LatestRevision)
	}
	if row.IssuedRevisionCount != 2 {
		t.Errorf("issued revision count = %d; want 2", row.IssuedRevisionCount)
	}
	if row.Subject != "Second issue" {
		t.Errorf("subject = %q; want the latest revision's subject", row.Subject)
	}
}

func TestPOSourceSearchCoversNumberSubjectCustomerAndItemText(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_sources_search")
	_, electricalNumber := exportForSelector(t, server, token, poSourceInput("Electrical installation", "Cable tray"))
	exportForSelector(t, server, token, map[string]any{
		"Items": []map[string]any{
			{"Description": "Centrifugal pump", "Qty": 1, "UoM": "Lot", "UnitPrice": 100000},
		},
		"Subject": "Mechanical works", "RecipientName": "Test Recipient", "TaxZone": "FTZ",
		"Validity": 30, "PaymentTerm": 30, "LeadTimeDays": 10, "CustomerID": 3, "Incoterm": "EXW",
	})
	exportForSelector(t, server, token, poSourcePackageInput("Cooling package", "Chiller compressor"))
	exportForSelector(t, server, token, poSourceInput("Discount 5% for early payment", "Percent item"))
	exportForSelector(t, server, token, poSourceInput("Underscore_check subject", "Underscore item"))

	cases := []struct {
		name  string
		query string
		want  int
	}{
		{"item description, case-insensitive", "?search=CABLE%20TRAY", 1},
		{"sub-item description", "?search=chiller", 1},
		{"subject", "?search=ELECTRICAL", 1},
		{"quotation number", "?search=" + electricalNumber, 1},
		{"customer name", "?search=oilfield", 1},
		{"literal percent, not a wildcard", "?search=%25", 1},
		{"literal underscore, not a wildcard", "?search=_", 1},
		{"no match", "?search=zzzz-nothing", 0},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			list := listPOSources(t, server, token, tc.query)
			if len(list.Quotations) != tc.want {
				t.Fatalf("search %q rows = %d; want %d (%v)", tc.query, len(list.Quotations), tc.want, list.Quotations)
			}
			if list.Total != tc.want {
				t.Errorf("search %q total = %d; want %d", tc.query, list.Total, tc.want)
			}
		})
	}
}

func TestPOSourceSearchCoversEveryIssuedRevision(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_sources_search_revisions")

	id, number := exportForSelector(t, server, token, poSourceInput("Gearbox supply", "Obsolete gearbox"))
	exportNextRevision(t, server, token, number, 1, poSourceInput("Gearbox supply", "Replacement pump housing"))

	// The item text exists only in revision 0. Revision 0 is selectable in
	// step two, so searching every issued revision is what makes it findable;
	// latest-only search would answer zero rows here.
	got := listPOSources(t, server, token, "?search=obsolete")
	if len(got.Quotations) != 1 {
		t.Fatalf("search in an earlier revision rows = %d; want 1 (%v)", len(got.Quotations), got.Quotations)
	}
	if got.Total != 1 {
		t.Errorf("search in an earlier revision total = %d; want 1", got.Total)
	}
	row := got.Quotations[0]
	if row.ID != id {
		t.Errorf("row id = %d; want %d", row.ID, id)
	}
	// One row per Quotation: the match came from revision 0, but the row
	// still describes the latest issued revision.
	if row.LatestRevision != 1 || row.Subject != "Gearbox supply" {
		t.Errorf("row = %+v; want the latest revision (1) with its subject", row)
	}

	// Searching the latest revision still works, and still yields one row.
	latest := listPOSources(t, server, token, "?search=replacement%20pump")
	if len(latest.Quotations) != 1 || latest.Quotations[0].LatestRevision != 1 {
		t.Fatalf("latest-revision search = %+v; want one row at revision 1", latest.Quotations)
	}

	// The revision list still offers 0: searchable and selectable describe the
	// same set of revisions.
	code, body := doJSON(t, server, http.MethodGet, "/v1/po-sources/"+strconv.FormatInt(id, 10)+"/revisions", token, nil)
	if code != http.StatusOK {
		t.Fatalf("revisions = %d; want 200 (%v)", code, body)
	}
	var detail struct {
		Revisions []struct {
			Revision int16 `json:"revision"`
		} `json:"revisions"`
	}
	encodeDecode(t, body, &detail)
	foundZero := false
	for _, revision := range detail.Revisions {
		if revision.Revision == 0 {
			foundZero = true
		}
	}
	if !foundZero {
		t.Errorf("revisions = %+v; want revision 0 offered for selection", detail.Revisions)
	}
}

func TestPOSourceListExcludesUnsavedDrafts(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_sources_drafts")

	exportForSelector(t, server, token, poSourceInput("Issued quotation", "Issued item"))
	code, body := doJSON(t, server, http.MethodPost, "/v1/drafts", token, map[string]any{
		"label":     "Half-finished",
		"subject":   "Draft-only subject zzz",
		"itemCount": 0,
		"payload":   `{"items":[]}`,
	})
	if code != http.StatusOK {
		t.Fatalf("save draft = %d; want 200 (%v)", code, body)
	}

	list := listPOSources(t, server, token, "")
	if len(list.Quotations) != 1 || list.Total != 1 {
		t.Errorf("list includes a draft: rows %d total %d; want only the issued quotation", len(list.Quotations), list.Total)
	}
	searched := listPOSources(t, server, token, "?search=zzz")
	if len(searched.Quotations) != 0 {
		t.Errorf("search matched an unsaved draft: %v", searched.Quotations)
	}
}

func TestPOSourceListReportsTheActivePOAndHonoursTheHideFilter(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_sources_eligibility")

	quotationID, _ := exportForSelector(t, server, token, poSourceInput("Eligible quotation", "Eligible item"))

	list := listPOSources(t, server, token, "?hideUsed=true")
	if len(list.Quotations) != 1 {
		t.Fatalf("hideUsed rows = %d; want 1 while no PO exists", len(list.Quotations))
	}
	if list.Quotations[0].ActivePO != nil {
		t.Errorf("activePO = %+v; want null before a PO exists", list.Quotations[0].ActivePO)
	}

	code, body := createPODraft(t, server, token, quotationID, 0, nil)
	if code != http.StatusCreated {
		t.Fatalf("create draft = %d; want 201 (%v)", code, body)
	}
	draft := decodePurchaseOrder(t, body)

	occupied := listPOSources(t, server, token, "")
	if occupied.Quotations[0].ActivePO == nil ||
		occupied.Quotations[0].ActivePO.ID != draft.ID ||
		occupied.Quotations[0].ActivePO.State != "draft" {
		t.Errorf("activePO = %+v; want draft %d", occupied.Quotations[0].ActivePO, draft.ID)
	}
	// #651: a draft is advisory and reserves nothing, so the filter keeps it.
	if hidden := listPOSources(t, server, token, "?hideUsed=true"); len(hidden.Quotations) != 1 {
		t.Errorf("hideUsed rows = %d; want the advisory draft still selectable", len(hidden.Quotations))
	}

	// Saving the record makes its allocation count: the quotation is fully
	// bought and the filter hides it.
	setPurchaseOrderStateForTest(t, "vera_api_po_sources_eligibility", draft.ID, "saved")
	saved := listPOSources(t, server, token, "")
	if !saved.Quotations[0].AllBought || saved.Quotations[0].SavedPOCount != 1 {
		t.Errorf("saved row badges = %+v; want All bought by one saved PO", saved.Quotations[0])
	}
	if hidden := listPOSources(t, server, token, "?hideUsed=true"); len(hidden.Quotations) != 0 {
		t.Errorf("hideUsed rows = %d; want the fully bought quotation hidden", len(hidden.Quotations))
	}
}

func TestPOSourceRevisionsAreIssuedOnlyNewestFirst(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_sources_revision_list")

	id, number := exportForSelector(t, server, token, poSourceInput("Two revisions", "Item"))
	exportNextRevision(t, server, token, number, 1, poSourceInput("Two revisions", "Item"))
	soleID, _ := exportForSelector(t, server, token, poSourceInput("One revision", "Item"))

	code, body := doJSON(t, server, http.MethodGet, "/v1/po-sources/"+strconv.FormatInt(id, 10)+"/revisions", token, nil)
	if code != http.StatusOK {
		t.Fatalf("revisions = %d; want 200 (%v)", code, body)
	}
	var two struct {
		QuotationID  int64  `json:"quotationId"`
		QuoteNumber  string `json:"quoteNumber"`
		CustomerName string `json:"customerName"`
		Revisions    []struct {
			Revision int16  `json:"revision"`
			IssuedAt string `json:"issuedAt"`
		} `json:"revisions"`
	}
	encodeDecode(t, body, &two)
	if two.QuotationID != id || two.QuoteNumber != number || !strings.Contains(two.CustomerName, "Infineon") {
		t.Errorf("revision response identity = %+v; want quotation %d / %s", two, id, number)
	}
	if len(two.Revisions) != 2 {
		t.Fatalf("revisions = %d; want 2", len(two.Revisions))
	}
	if two.Revisions[0].Revision != 1 || two.Revisions[1].Revision != 0 {
		t.Errorf("revision order = %d, %d; want newest first (1, 0)", two.Revisions[0].Revision, two.Revisions[1].Revision)
	}
	for _, revision := range two.Revisions {
		if strings.TrimSpace(revision.IssuedAt) == "" {
			t.Errorf("revision %d has no issuedAt", revision.Revision)
		}
	}

	code, body = doJSON(t, server, http.MethodGet, "/v1/po-sources/"+strconv.FormatInt(soleID, 10)+"/revisions", token, nil)
	if code != http.StatusOK {
		t.Fatalf("sole revisions = %d; want 200 (%v)", code, body)
	}
	var sole struct {
		Revisions []any `json:"revisions"`
	}
	encodeDecode(t, body, &sole)
	if len(sole.Revisions) != 1 {
		t.Errorf("sole revision count = %d; want 1 so the selector can auto-select it", len(sole.Revisions))
	}

	code, _ = doJSON(t, server, http.MethodGet, "/v1/po-sources/99999999/revisions", token, nil)
	if code != http.StatusNotFound {
		t.Errorf("missing quotation revisions = %d; want 404", code)
	}
}

func TestPOSourceSelectionRevalidatesAtConfirmTime(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_sources_validate")

	id, number := exportForSelector(t, server, token, poSourceInput("Revalidated", "Item"))
	exportNextRevision(t, server, token, number, 1, poSourceInput("Revalidated", "Item"))

	code, body := doJSON(t, server, http.MethodPost, "/v1/po-sources/validate", token, map[string]any{
		"quotationId":    id,
		"revisionNumber": 1,
	})
	if code != http.StatusOK {
		t.Fatalf("validate = %d; want 200 (%v)", code, body)
	}
	if valid, _ := body["valid"].(bool); !valid {
		t.Fatalf("valid pair rejected: %v", body)
	}
	if revision, _ := body["revisionNumber"].(float64); int16(revision) != 1 {
		t.Errorf("validated revision = %v; want 1", body["revisionNumber"])
	}

	// Revision 0 is a real revision, not a missing value: supplied as zero it
	// must revalidate like any other issued revision.
	code, body = doJSON(t, server, http.MethodPost, "/v1/po-sources/validate", token, map[string]any{
		"quotationId":    id,
		"revisionNumber": 0,
	})
	if code != http.StatusOK {
		t.Fatalf("validate revision 0 = %d; want 200 (%v)", code, body)
	}
	if valid, _ := body["valid"].(bool); !valid {
		t.Errorf("issued revision 0 rejected: %v", body)
	}

	code, body = doJSON(t, server, http.MethodPost, "/v1/po-sources/validate", token, map[string]any{
		"quotationId":    id,
		"revisionNumber": 9,
	})
	if code != http.StatusOK {
		t.Fatalf("missing revision = %d; want a 200 validation answer", code)
	}
	if valid, _ := body["valid"].(bool); valid {
		t.Errorf("missing revision reported valid: %v", body)
	}
	if reason, _ := body["reason"].(string); reason != "revision_not_found" {
		t.Errorf("missing revision reason = %q; want revision_not_found", reason)
	}

	code, body = doJSON(t, server, http.MethodPost, "/v1/po-sources/validate", token, map[string]any{
		"quotationId":    99999999,
		"revisionNumber": 0,
	})
	if code != http.StatusOK {
		t.Fatalf("missing quotation = %d; want a 200 validation answer", code)
	}
	if reason, _ := body["reason"].(string); reason != "quotation_not_found" {
		t.Errorf("missing quotation reason = %q; want quotation_not_found", reason)
	}

	if err := server.database.DeleteQuotation(context.Background(), id); err != nil {
		t.Fatalf("delete quotation: %v", err)
	}
	_, body = doJSON(t, server, http.MethodPost, "/v1/po-sources/validate", token, map[string]any{
		"quotationId":    id,
		"revisionNumber": 1,
	})
	if valid, _ := body["valid"].(bool); valid {
		t.Errorf("deleted quotation reported valid: %v", body)
	}

	code, _ = doJSON(t, server, http.MethodPost, "/v1/po-sources/validate", token, map[string]any{
		"quotationId":    0,
		"revisionNumber": -1,
	})
	if code != http.StatusBadRequest {
		t.Errorf("malformed validation = %d; want 400", code)
	}
}

func TestPOSourceRevalidationRequiresAnExplicitRevision(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_sources_validate_explicit")

	id, _ := exportForSelector(t, server, token, poSourceInput("Explicit revision", "Item"))

	cases := []struct {
		name string
		body map[string]any
	}{
		{"absent revision", map[string]any{"quotationId": id}},
		{"null revision", map[string]any{"quotationId": id, "revisionNumber": nil}},
		{"negative revision", map[string]any{"quotationId": id, "revisionNumber": -1}},
		{"absent quotation", map[string]any{"revisionNumber": 0}},
		{"zero quotation", map[string]any{"quotationId": 0, "revisionNumber": 0}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			code, body := doJSON(t, server, http.MethodPost, "/v1/po-sources/validate", token, tc.body)
			if code != http.StatusBadRequest {
				t.Fatalf("validate %v = %d; want 400 (%v)", tc.body, code, body)
			}
		})
	}

	// Missing rows are answers, not malformed requests: they keep the 200
	// contract the confirm screen renders.
	code, body := doJSON(t, server, http.MethodPost, "/v1/po-sources/validate", token, map[string]any{
		"quotationId":    99999999,
		"revisionNumber": 0,
	})
	if code != http.StatusOK {
		t.Fatalf("missing quotation = %d; want 200 (%v)", code, body)
	}
	if reason, _ := body["reason"].(string); reason != "quotation_not_found" {
		t.Errorf("missing quotation reason = %q; want quotation_not_found", reason)
	}

	code, body = doJSON(t, server, http.MethodPost, "/v1/po-sources/validate", token, map[string]any{
		"quotationId":    id,
		"revisionNumber": 9,
	})
	if code != http.StatusOK {
		t.Fatalf("missing revision = %d; want 200 (%v)", code, body)
	}
	if reason, _ := body["reason"].(string); reason != "revision_not_found" {
		t.Errorf("missing revision reason = %q; want revision_not_found", reason)
	}
}

func TestPOSourceEndpointsRequireASession(t *testing.T) {
	server, _ := testQuotationServer(t, "vera_api_po_sources_auth")

	for _, request := range []struct {
		method string
		path   string
	}{
		{http.MethodGet, "/v1/po-sources"},
		{http.MethodGet, "/v1/po-sources?queue=awaiting"},
		{http.MethodGet, "/v1/po-sources/1/revisions"},
		{http.MethodPost, "/v1/po-sources/validate"},
	} {
		code, _ := doJSON(t, server, request.method, request.path, "", map[string]any{
			"quotationId": 1, "revisionNumber": 0,
		})
		if code != http.StatusUnauthorized {
			t.Errorf("%s %s without a session = %d; want 401", request.method, request.path, code)
		}
	}
}

// Issue #499: the archived Quotation detail no longer opens the general source
// selector. It asks this narrow read whether the Quotation already has its one
// PO, and offers Open PO draft / View PO instead of a second creation attempt.
// The route is per Quotation, not per revision: the PO follows every revision,
// so a displayed revision the PO did not start from keeps the same answer.
func TestPOSourceOccupancyReportsTheOneActiveRecordOverHTTP(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_occupancy")
	quotationID, number := exportForSelector(t, server, token, poSourceInput("Occupancy", "Occupancy item"))
	exportNextRevision(t, server, token, number, 1, poSourceInput("Occupancy two", "Item two"))
	path := "/v1/po-sources/" + strconv.FormatInt(quotationID, 10) + "/occupancy"

	code, body := doJSON(t, server, http.MethodGet, path, token, nil)
	if code != http.StatusOK {
		t.Fatalf("GET %s = %d; want 200 (%v)", path, code, body)
	}
	var free struct {
		ActivePO    *poSourceActivePO `json:"activePO"`
		QuotationID int64             `json:"quotationId"`
	}
	encodeDecode(t, body, &free)
	if free.QuotationID != quotationID {
		t.Errorf("free occupancy quotation = %d; want %d", free.QuotationID, quotationID)
	}
	if free.ActivePO != nil {
		t.Errorf("free quotation reports active PO %+v", free.ActivePO)
	}

	status, created := createPODraft(t, server, token, quotationID, 0, nil)
	if status != http.StatusCreated {
		t.Fatalf("create draft = %d; want 201 (%v)", status, created)
	}
	createdID, _ := created["id"].(float64)
	if createdID < 1 {
		t.Fatalf("created draft id = %v", created["id"])
	}

	// The displayed revision is irrelevant to occupancy: revision 1 is on
	// screen here and the draft started from revision 0, yet the Quotation is
	// the same occupied one.
	code, body = doJSON(t, server, http.MethodGet, path, token, nil)
	if code != http.StatusOK {
		t.Fatalf("occupied GET %s = %d; want 200 (%v)", path, code, body)
	}
	var occupied struct {
		ActivePO    *poSourceActivePO `json:"activePO"`
		QuotationID int64             `json:"quotationId"`
	}
	encodeDecode(t, body, &occupied)
	if occupied.ActivePO == nil {
		t.Fatal("occupied quotation reports no active PO")
	}
	if occupied.ActivePO.ID != int64(createdID) || occupied.ActivePO.State != "draft" {
		t.Errorf("active PO = %+v; want draft %d", occupied.ActivePO, int64(createdID))
	}

	// A missing Quotation is not a free one, and a malformed id is not a 404.
	if code, _ := doJSON(t, server, http.MethodGet,
		"/v1/po-sources/999999/occupancy", token, nil); code != http.StatusNotFound {
		t.Errorf("unknown quotation occupancy = %d; want 404", code)
	}
	if code, _ := doJSON(t, server, http.MethodGet,
		"/v1/po-sources/not-a-number/occupancy", token, nil); code != http.StatusBadRequest {
		t.Errorf("malformed quotation id occupancy = %d; want 400", code)
	}
}

// setPOSourceRevisionIssue pins a quotation's revision 0 issue instant and
// validity days, so the awaiting-queue ordering and expiry edges are exact
// without waiting for a real calendar day.
func setPOSourceRevisionIssue(
	t *testing.T, identity string, quotationID int64, createdAt time.Time, validityDays int16,
) {
	t.Helper()
	pool, err := pgxpool.New(context.Background(), testDatabase(t, identity).DSN)
	if err != nil {
		t.Fatalf("connect for issue fixture: %v", err)
	}
	defer pool.Close()
	if _, err := pool.Exec(context.Background(), fmt.Sprintf(`
		UPDATE %s.quotation_revisions
		SET created_at = $2, validity_days = $3
		WHERE quotation_id = $1 AND revision_number = 0`, testSchemaIdent()),
		quotationID, createdAt, validityDays); err != nil {
		t.Fatalf("set issue of quotation %d: %v", quotationID, err)
	}
}

func TestPOSourceAwaitingQueueFiltersAndOrders(t *testing.T) {
	const identity = "vera_api_po_sources_queue"
	server, token := testQuotationServer(t, identity)
	wib := time.FixedZone("WIB", 7*60*60)
	now := time.Now().In(wib)
	noon := time.Date(now.Year(), now.Month(), now.Day(), 12, 0, 0, 0, wib)

	// Closed: remaining leaves, no draft, but closure removes it from awaiting.
	closedID, _ := exportForSelector(t, server, token, poSourceInput("Queue closed offer", "Item"))
	code, body := doJSON(t, server, http.MethodPost,
		"/v1/quotations/"+strconv.FormatInt(closedID, 10)+"/close", token,
		map[string]any{"reason": "customer cancelled the remainder"})
	if code != http.StatusOK {
		t.Fatalf("close quotation = %d (%v); want 200", code, body)
	}

	// All bought: a saved PO consumes the only leaf.
	allBoughtID, _ := exportForSelector(t, server, token, poSourceInput("Queue bought offer", "Item"))
	code, body = createPODraft(t, server, token, allBoughtID, 0, nil)
	if code != http.StatusCreated {
		t.Fatalf("create all-bought draft = %d (%v); want 201", code, body)
	}
	allBoughtDraft := decodePurchaseOrder(t, body)
	code, body = doJSON(t, server, http.MethodPost,
		"/v1/purchase-orders/"+strconv.FormatInt(allBoughtDraft.ID, 10)+"/finalize", token,
		finalizeBody(allBoughtDraft, "PO-QUEUE-BOUGHT"))
	if code != http.StatusOK {
		t.Fatalf("finalize all-bought draft = %d (%v); want 200", code, body)
	}

	// A draft PO reserves nothing but does mean someone is already preparing
	// the order, so the queue excludes it.
	draftID, _ := exportForSelector(t, server, token, poSourceInput("Queue draft hand", "Item"))
	code, body = createPODraft(t, server, token, draftID, 0, nil)
	if code != http.StatusCreated {
		t.Fatalf("create draft hand = %d (%v); want 201", code, body)
	}

	// Two lapsed offers: both stay in the queue, oldest validUntil first.
	expiredOldID, _ := exportForSelector(t, server, token, poSourceInput("Queue expired oldest", "Item"))
	setPOSourceRevisionIssue(t, identity, expiredOldID, noon.AddDate(0, 0, -60), 30)
	expiredRecentID, _ := exportForSelector(t, server, token, poSourceInput("Queue expired recent", "Item"))
	setPOSourceRevisionIssue(t, identity, expiredRecentID, noon.AddDate(0, 0, -40), 30)

	// Live offers order by validUntil ascending; a tie orders newest issue
	// first even when the newer issue has the smaller quotation id.
	soonID, _ := exportForSelector(t, server, token, poSourceInput("Queue soon lapsing", "Item"))
	setPOSourceRevisionIssue(t, identity, soonID, noon, 5)
	laterID, _ := exportForSelector(t, server, token, poSourceInput("Queue later lapsing", "Item"))
	setPOSourceRevisionIssue(t, identity, laterID, noon, 20)
	tieOlderIssueID, _ := exportForSelector(t, server, token, poSourceInput("Queue tie older issue", "Item"))
	setPOSourceRevisionIssue(t, identity, tieOlderIssueID, noon.AddDate(0, 0, -5), 25)

	list := listPOSources(t, server, token, "?queue=awaiting")
	wantOrder := []int64{expiredOldID, expiredRecentID, soonID, laterID, tieOlderIssueID}
	if list.Total != len(wantOrder) {
		t.Errorf("awaiting total = %d; want %d (%+v)", list.Total, len(wantOrder), list.Quotations)
	}
	if len(list.Quotations) != len(wantOrder) {
		t.Fatalf("awaiting rows = %d; want %d (%+v)", len(list.Quotations), len(wantOrder), list.Quotations)
	}
	for index, wantID := range wantOrder {
		if list.Quotations[index].ID != wantID {
			t.Errorf("awaiting row %d id = %d; want %d (order %+v)",
				index, list.Quotations[index].ID, wantID, list.Quotations)
		}
	}
	if !list.Quotations[0].ExpiredUnclosed || !list.Quotations[1].ExpiredUnclosed {
		t.Errorf("lapsed rows lost expiredUnclosed: %+v / %+v", list.Quotations[0], list.Quotations[1])
	}
	for _, row := range list.Quotations[2:] {
		if row.ExpiredUnclosed {
			t.Errorf("live row %d reported expiredUnclosed: %+v", row.ID, row)
		}
	}

	// Search narrows the same waiting population and keeps its total.
	searched := listPOSources(t, server, token, "?queue=awaiting&search=later%20lapsing")
	if searched.Total != 1 || len(searched.Quotations) != 1 || searched.Quotations[0].ID != laterID {
		t.Errorf("search awaiting = total %d rows %+v; want only quotation %d",
			searched.Total, searched.Quotations, laterID)
	}
	excluded := listPOSources(t, server, token, "?queue=awaiting&search=draft%20hand")
	if excluded.Total != 0 || len(excluded.Quotations) != 0 {
		t.Errorf("search matched a quotation with a draft PO: total %d rows %+v",
			excluded.Total, excluded.Quotations)
	}
}

func TestPOSourceAwaitingQueuePagesAndCountsTheWholePopulation(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_sources_queue_page")
	for i := 1; i <= 16; i++ {
		exportForSelector(t, server, token,
			poSourceInput(fmt.Sprintf("Awaiting bulk %02d", i), "Awaiting item"))
	}
	// A closed quotation is the newest row in the ordinary list; the awaiting
	// queue must still report only the sixteen waiting ones.
	closedID, _ := exportForSelector(t, server, token,
		poSourceInput("Awaiting closed extra", "Awaiting item"))
	code, body := doJSON(t, server, http.MethodPost,
		"/v1/quotations/"+strconv.FormatInt(closedID, 10)+"/close", token,
		map[string]any{"reason": "customer cancelled the remainder"})
	if code != http.StatusOK {
		t.Fatalf("close extra quotation = %d (%v); want 200", code, body)
	}
	first := listPOSources(t, server, token, "?queue=awaiting&page=1")
	if first.Total != 16 || first.TotalPages != 2 || first.PageSize != 15 {
		t.Errorf("awaiting page 1 meta = total %d pages %d size %d; want 16/2/15",
			first.Total, first.TotalPages, first.PageSize)
	}
	if len(first.Quotations) != 15 {
		t.Fatalf("awaiting page 1 rows = %d; want 15", len(first.Quotations))
	}
	second := listPOSources(t, server, token, "?queue=awaiting&page=2")
	if second.Total != 16 || len(second.Quotations) != 1 {
		t.Fatalf("awaiting page 2 = total %d rows %d; want total 16 and one row",
			second.Total, len(second.Quotations))
	}
	if second.Quotations[0].Subject != "Awaiting bulk 01" {
		t.Errorf("awaiting page 2 subject = %q; want the oldest issue last",
			second.Quotations[0].Subject)
	}
}

func TestPOSourceAwaitingQueueRejectsInvalidQueries(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_sources_queue_invalid")
	queries := []string{
		"?queue=awaiting&hideUsed=true",
		"?queue=awaiting&hideUsed=false",
		"?queue=awaiting&excludePOId=1",
		"?queue=other",
		"?queue=",
	}
	for _, query := range queries {
		code, body := doJSON(t, server, http.MethodGet, "/v1/po-sources"+query, token, nil)
		if code != http.StatusBadRequest {
			t.Errorf("GET /v1/po-sources%s = %d (%v); want 400", query, code, body)
			continue
		}
		if body["code"] != "invalid_query" {
			t.Errorf("GET /v1/po-sources%s code = %v; want invalid_query (%v)",
				query, body["code"], body)
		}
	}
}
