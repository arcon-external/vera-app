package api

import (
	"context"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"vera-app/backend/auth"
	"vera-app/backend/store"
)

func provisionSecondAPIOrg(
	t *testing.T,
	server *Server,
	name, email, password string,
) (orgID, token string, adminID int64) {
	t.Helper()
	pool, err := pgxpool.New(context.Background(), server.database.DSN())
	if err != nil {
		t.Fatalf("connect for second organization: %v", err)
	}
	t.Cleanup(pool.Close)
	ctx := context.Background()
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`INSERT INTO %s.organizations (name) VALUES ($1) RETURNING id::text`,
		testSchemaIdent()), name).Scan(&orgID); err != nil {
		t.Fatalf("create second organization: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`INSERT INTO %s.company_uom (org_id, value, label, sort_order)
		 VALUES ($1, 'Lot', 'Lot', 1)`, testSchemaIdent()), orgID); err != nil {
		t.Fatalf("seed second organization units: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`INSERT INTO %s.company_profile (org_id, legal_name, canonical_uom)
		 VALUES ($1, $2, 'Lot')`, testSchemaIdent()), orgID, name); err != nil {
		t.Fatalf("seed second organization profile: %v", err)
	}
	ctxB := store.ContextWithOrg(context.Background(), orgID)
	hash, err := auth.HashPassword(password)
	if err != nil {
		t.Fatalf("hash second organization admin password: %v", err)
	}
	admin, err := server.database.CreateUser(ctxB, email, name+" Admin", hash, "admin")
	if err != nil {
		t.Fatalf("create second organization admin: %v", err)
	}
	token = doLogin(t, server, email, password)
	return orgID, token, admin.ID
}

func mapList(t *testing.T, body map[string]any, key string) []map[string]any {
	t.Helper()
	raw, _ := body[key].([]any)
	rows := make([]map[string]any, 0, len(raw))
	for _, entry := range raw {
		row, ok := entry.(map[string]any)
		if !ok {
			t.Fatalf("%s entry %v is not an object", key, entry)
		}
		rows = append(rows, row)
	}
	return rows
}

func bodyInt64(row map[string]any, key string) int64 {
	value, _ := row[key].(float64)
	return int64(value)
}

func bodyString(row map[string]any, key string) string {
	value, _ := row[key].(string)
	return value
}

func expectStatus(t *testing.T, label string, got, want int) {
	t.Helper()
	if got != want {
		t.Errorf("%s = %d; want %d", label, got, want)
	}
}

func TestTwoTenantHTTPIsolation(t *testing.T) {
	const identity = "vera_api_multi_tenant_isolation"
	server, tokenA := testQuotationServer(t, identity)
	attachedTestSigner(t, server, identity)
	database := server.database
	ctxA := testOrgCtx(t, database)
	orgA := testOrgID(t, database)
	orgB, tokenB, adminBID := provisionSecondAPIOrg(t, server, "PT Beta Testing",
		"beta-admin@example.com", "beta-password")
	if orgB == orgA {
		t.Fatal("second organization reused the first organization id")
	}
	ctxB := store.ContextWithOrg(context.Background(), orgB)
	adminA, err := database.GetUserByEmail(ctxA, "api-quote@example.com")
	if err != nil {
		t.Fatalf("load alpha admin: %v", err)
	}

	code, body := doAdminRequest(t, server, tokenA, http.MethodGet, "/v1/auth/me", "")
	expectStatus(t, "alpha me", code, http.StatusOK)
	if body["email"] != "api-quote@example.com" {
		t.Errorf("alpha me = %v", body)
	}
	code, body = doAdminRequest(t, server, tokenB, http.MethodGet, "/v1/auth/me", "")
	expectStatus(t, "beta me", code, http.StatusOK)
	if body["email"] != "beta-admin@example.com" {
		t.Errorf("beta me = %v", body)
	}

	code, _ = doAdminRequest(t, server, tokenA, http.MethodPut, "/v1/admin/company/general",
		`{"legalName":"PT Alpha Testing","address":"Alpha Address","currency":"IDR"}`)
	expectStatus(t, "alpha company general", code, http.StatusOK)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPut, "/v1/admin/company/general",
		`{"legalName":"PT Beta Testing","address":"Beta Address","currency":"IDR"}`)
	expectStatus(t, "beta company general", code, http.StatusOK)
	code, _ = doAdminRequest(t, server, tokenA, http.MethodPut, "/v1/admin/company/theme/portal",
		`{"deep":"#112233","accent":"#223344","soft":"#334455","ink":"#111111"}`)
	expectStatus(t, "alpha portal theme", code, http.StatusOK)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPut, "/v1/admin/company/theme/portal",
		`{"deep":"#AABBCC","accent":"#BBCCDD","soft":"#CCDDEE","ink":"#222222"}`)
	expectStatus(t, "beta portal theme", code, http.StatusOK)
	code, alphaProfile := doAdminRequest(t, server, tokenA, http.MethodGet, "/v1/admin/company", "")
	expectStatus(t, "alpha company profile", code, http.StatusOK)
	if alphaProfile["legalName"] != "PT Alpha Testing" || alphaProfile["themePDeep"] != "#112233" {
		t.Errorf("alpha profile = %v; beta updates leaked", alphaProfile)
	}
	code, betaProfile := doAdminRequest(t, server, tokenB, http.MethodGet, "/v1/admin/company", "")
	expectStatus(t, "beta company profile", code, http.StatusOK)
	if betaProfile["legalName"] != "PT Beta Testing" || betaProfile["themePDeep"] != "#AABBCC" {
		t.Errorf("beta profile = %v", betaProfile)
	}

	code, unitsBefore := doAdminRequest(t, server, tokenA, http.MethodGet, "/v1/company/units", "")
	expectStatus(t, "alpha units before", code, http.StatusOK)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPut, "/v1/admin/company/units",
		`{"units":[{"value":"Lot","label":"Lot Beta"},{"value":"Pc","label":"Pc Beta"}],"canonicalUoM":"Lot"}`)
	expectStatus(t, "beta units update with shared keys", code, http.StatusOK)
	code, unitsAfter := doAdminRequest(t, server, tokenA, http.MethodGet, "/v1/company/units", "")
	expectStatus(t, "alpha units after", code, http.StatusOK)
	if fmt.Sprint(unitsBefore) != fmt.Sprint(unitsAfter) {
		t.Errorf("beta unit update altered alpha units: %v -> %v", unitsBefore, unitsAfter)
	}
	code, betaUnits := doAdminRequest(t, server, tokenB, http.MethodGet, "/v1/company/units", "")
	expectStatus(t, "beta units read", code, http.StatusOK)
	if len(mapList(t, betaUnits, "units")) != 2 {
		t.Errorf("beta units = %v; want two units", betaUnits)
	}
	code, _ = doAdminRequest(t, server, tokenA, http.MethodPut, "/v1/admin/company/labels",
		`{"labels":[{"key":"docTitle","value":"ALPHA"}]}`)
	expectStatus(t, "alpha labels update", code, http.StatusOK)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPut, "/v1/admin/company/labels",
		`{"labels":[{"key":"docTitle","value":"BETA"}]}`)
	expectStatus(t, "beta labels update with shared key", code, http.StatusOK)
	labelsA, err := database.GetCompanyLabels(ctxA)
	if err != nil || labelsA.DocTitle != "ALPHA" {
		t.Errorf("alpha labels = %+v, %v; want ALPHA", labelsA, err)
	}
	labelsB, err := database.GetCompanyLabels(ctxB)
	if err != nil || labelsB.DocTitle != "BETA" {
		t.Errorf("beta labels = %+v, %v; want BETA", labelsB, err)
	}

	code, clientABody := doAdminRequest(t, server, tokenA, http.MethodPost, "/v1/admin/clients",
		`{"code":90,"name":"Alpha Client","address":"Alpha Street"}`)
	expectStatus(t, "alpha client code 90", code, http.StatusCreated)
	clientAID := bodyInt64(clientABody, "id")
	code, clientB2Body := doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/clients",
		`{"code":2,"name":"PT. Infineon Technologies Batam","address":"Beta Address"}`)
	expectStatus(t, "beta client code 2", code, http.StatusCreated)
	if bodyInt64(clientB2Body, "code") != 2 {
		t.Errorf("beta code 2 = %v", clientB2Body)
	}
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/clients",
		`{"code":90,"name":"Beta Client","address":"Beta Street"}`)
	expectStatus(t, "beta client code 90", code, http.StatusCreated)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPatch,
		"/v1/admin/clients/"+strconv.FormatInt(clientAID, 10),
		`{"name":"Hijacked","address":"Nowhere"}`)
	expectStatus(t, "beta update alpha client", code, http.StatusNotFound)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodDelete,
		"/v1/admin/clients/"+strconv.FormatInt(clientAID, 10), "")
	expectStatus(t, "beta delete alpha client", code, http.StatusNotFound)
	code, clientsA := doAdminRequest(t, server, tokenA, http.MethodGet, "/v1/clients", "")
	expectStatus(t, "alpha list clients", code, http.StatusOK)
	code, clientsB := doAdminRequest(t, server, tokenB, http.MethodGet, "/v1/clients", "")
	expectStatus(t, "beta list clients", code, http.StatusOK)
	foundAlpha := false
	for _, row := range mapList(t, clientsA, "clients") {
		if bodyInt64(row, "code") == 90 && bodyString(row, "name") == "Alpha Client" {
			foundAlpha = true
		}
		if bodyInt64(row, "code") == 90 && bodyString(row, "name") == "Beta Client" {
			t.Errorf("alpha clients carried beta client: %v", clientsA)
		}
	}
	if !foundAlpha {
		t.Errorf("alpha clients = %v; want its own code 90", clientsA)
	}
	for _, row := range mapList(t, clientsB, "clients") {
		if bodyInt64(row, "code") == 90 && bodyString(row, "name") == "Alpha Client" {
			t.Errorf("beta clients carried alpha client: %v", clientsB)
		}
	}

	code, exportedA := doJSON(t, server, http.MethodPost, "/v1/quotations/export", tokenA,
		withQuotationSubject(quotationInput(), "Alpha quote"))
	expectStatus(t, "alpha export", code, http.StatusCreated)
	code, exportedB := doJSON(t, server, http.MethodPost, "/v1/quotations/export", tokenB,
		withQuotationSubject(quotationInput(), "Beta quote"))
	expectStatus(t, "beta export", code, http.StatusCreated)
	idA := bodyInt64(exportedA, "id")
	idB := bodyInt64(exportedB, "id")
	numberA := bodyString(exportedA, "quoteNumber")
	numberB := bodyString(exportedB, "quoteNumber")
	shortA := bodyString(exportedA, "shortId")
	shortB := bodyString(exportedB, "shortId")
	if numberA == "" || numberA != numberB {
		t.Errorf("same customer quote numbers = %q/%q; want independent equal sequences", numberA, numberB)
	}
	if shortA == "" || shortB == "" || shortA == shortB || idA == idB {
		t.Errorf("quotation identities = %d/%q vs %d/%q; want distinct", idA, shortA, idB, shortB)
	}
	code, exportedA3 := doJSON(t, server, http.MethodPost, "/v1/quotations/export", tokenA,
		withQuotationSubjectAndCustomer(quotationInput(), "Alpha second", 3))
	expectStatus(t, "alpha second export", code, http.StatusCreated)
	idA3 := bodyInt64(exportedA3, "id")
	numberA3 := bodyString(exportedA3, "quoteNumber")

	code, _ = doJSON(t, server, http.MethodGet, "/v1/quotations/"+strconv.FormatInt(idB, 10), tokenA, nil)
	expectStatus(t, "alpha read beta quotation", code, http.StatusNotFound)
	code, _ = doJSON(t, server, http.MethodGet, "/v1/quotations/"+strconv.FormatInt(idA, 10), tokenB, nil)
	expectStatus(t, "beta read alpha quotation", code, http.StatusNotFound)
	code, revisionsAForB := doJSON(t, server, http.MethodGet,
		"/v1/quotations/"+strconv.FormatInt(idA, 10)+"/revisions", tokenB, nil)
	if raw, _ := revisionsAForB["revisions"].([]any); code == http.StatusOK && len(raw) != 0 {
		t.Errorf("beta read alpha revisions = %v", revisionsAForB)
	}
	code, _ = doJSON(t, server, http.MethodPost, "/v1/quotations/"+strconv.FormatInt(idA, 10)+"/close",
		tokenB, map[string]any{"reason": "cross tenant"})
	if code != http.StatusNotFound && code != http.StatusForbidden {
		t.Errorf("beta close alpha quotation = %d; want 404/403", code)
	}
	code, _ = doJSON(t, server, http.MethodPut,
		"/v1/quotations/"+strconv.FormatInt(idA, 10)+"/revisions/0/document", tokenB,
		map[string]any{"pdfPath": "/tmp/cross-tenant.pdf"})
	expectStatus(t, "beta attach alpha document", code, http.StatusNotFound)
	code, _ = doJSON(t, server, http.MethodPost, "/v1/quotations/export", tokenB, map[string]any{
		"correction": true, "quoteNumber": numberA3, "revision": 0, "reason": "cross",
		"input": withQuotationSubject(quotationInput(), "Cross correction"),
	})
	if code != http.StatusNotFound && code != http.StatusUnprocessableEntity {
		t.Errorf("beta correct alpha quotation = %d; want 404/422", code)
	}
	code, crossNumber := doJSON(t, server, http.MethodPost, "/v1/quotations/export", tokenB, map[string]any{
		"quoteNumber": numberA3, "revision": 1,
		"input": withQuotationSubjectAndCustomer(quotationInput(), "Cross revision", 3),
	})
	if code != http.StatusUnprocessableEntity {
		t.Errorf("beta export alpha quote number = %d (%v); want 422", code, crossNumber)
	}
	code, listA := doJSON(t, server, http.MethodGet, "/v1/quotations", tokenA, nil)
	expectStatus(t, "alpha list quotations", code, http.StatusOK)
	code, listB := doJSON(t, server, http.MethodGet, "/v1/quotations", tokenB, nil)
	expectStatus(t, "beta list quotations", code, http.StatusOK)
	if len(mapList(t, listA, "quotations")) != 2 || len(mapList(t, listB, "quotations")) != 1 {
		t.Errorf("quotation list counts = %d/%d; want 2/1",
			len(mapList(t, listA, "quotations")), len(mapList(t, listB, "quotations")))
	}
	for _, row := range mapList(t, listB, "quotations") {
		if bodyInt64(row, "id") != idB {
			t.Errorf("beta list leaked quotation %v", row)
		}
	}
	code, nextA := doJSON(t, server, http.MethodGet, "/v1/quotations/next-sequence?customerId=2", tokenA, nil)
	expectStatus(t, "alpha next sequence", code, http.StatusOK)
	code, nextB := doJSON(t, server, http.MethodGet, "/v1/quotations/next-sequence?customerId=2", tokenB, nil)
	expectStatus(t, "beta next sequence", code, http.StatusOK)
	if bodyString(nextA, "number") == "" || bodyString(nextA, "number") != bodyString(nextB, "number") {
		t.Errorf("next sequence isolation failed: %v / %v", nextA, nextB)
	}
	code, _ = doJSON(t, server, http.MethodGet, "/v1/quotations/next-sequence?customerId=3", tokenB, nil)
	expectStatus(t, "beta unknown customer sequence", code, http.StatusBadRequest)
	code, _ = doJSON(t, server, http.MethodGet, "/v1/quotations/next-sequence?customerId=3", tokenA, nil)
	expectStatus(t, "alpha known customer sequence", code, http.StatusOK)

	code, draftABody := doJSON(t, server, http.MethodPost, "/v1/drafts", tokenA, map[string]any{
		"label": "Alpha draft", "subject": "Alpha", "customerName": "PT. Infineon Technologies Batam",
		"customerId": 2, "itemCount": 1, "payload": map[string]any{"org": "A"},
	})
	expectStatus(t, "alpha draft create", code, http.StatusOK)
	draftAID := bodyInt64(draftABody, "id")
	code, draftBBody := doJSON(t, server, http.MethodPost, "/v1/drafts", tokenB, map[string]any{
		"label": "Beta draft", "subject": "Beta", "customerName": "PT. Infineon Technologies Batam",
		"customerId": 2, "itemCount": 1, "payload": map[string]any{"org": "B"},
	})
	expectStatus(t, "beta draft create", code, http.StatusOK)
	draftBID := bodyInt64(draftBBody, "id")
	code, _ = doJSON(t, server, http.MethodPost, "/v1/drafts", tokenB, map[string]any{
		"label": "Bad", "subject": "Bad", "customerName": "Alpha Client",
		"customerId": 3, "itemCount": 1, "payload": map[string]any{"org": "B"},
	})
	expectStatus(t, "beta draft with alpha-only client", code, http.StatusBadRequest)
	code, _ = doJSON(t, server, http.MethodGet, "/v1/drafts/"+strconv.FormatInt(draftAID, 10), tokenB, nil)
	expectStatus(t, "beta read alpha draft", code, http.StatusNotFound)
	code, _ = doJSON(t, server, http.MethodDelete, "/v1/drafts/"+strconv.FormatInt(draftAID, 10), tokenB, nil)
	expectStatus(t, "beta delete alpha draft", code, http.StatusNotFound)
	code, draftsB := doJSON(t, server, http.MethodGet, "/v1/drafts", tokenB, nil)
	expectStatus(t, "beta list drafts", code, http.StatusOK)
	for _, row := range mapList(t, draftsB, "drafts") {
		if bodyInt64(row, "id") == draftAID {
			t.Errorf("beta drafts leaked alpha draft %v", row)
		}
	}
	code, draftsA := doJSON(t, server, http.MethodGet, "/v1/drafts", tokenA, nil)
	expectStatus(t, "alpha list drafts", code, http.StatusOK)
	if len(mapList(t, draftsA, "drafts")) != 1 || mapList(t, draftsA, "drafts")[0]["id"] != float64(draftAID) {
		t.Errorf("alpha drafts = %v", draftsA)
	}
	_ = draftBID

	today := time.Now().Format(time.DateOnly)
	code, poADraftBody := createPODraft(t, server, tokenA, idA, 0, map[string]any{"receivedDate": today})
	expectStatus(t, "alpha PO draft", code, http.StatusCreated)
	savedPOA := finalizePOOverAPI(t, server, tokenA, decodePurchaseOrder(t, poADraftBody), "PO-ALPHA-API", false)
	code, poBDraftBody := createPODraft(t, server, tokenB, idB, 0, map[string]any{"receivedDate": today})
	expectStatus(t, "beta PO draft", code, http.StatusCreated)
	savedPOB := finalizePOOverAPI(t, server, tokenB, decodePurchaseOrder(t, poBDraftBody), "PO-BETA-API", false)

	code, _ = doJSON(t, server, http.MethodGet,
		"/v1/purchase-orders/"+strconv.FormatInt(savedPOA.ID, 10), tokenB, nil)
	expectStatus(t, "beta read alpha purchase order", code, http.StatusNotFound)
	code, _ = doJSON(t, server, http.MethodPut,
		"/v1/purchase-orders/"+strconv.FormatInt(savedPOA.ID, 10), tokenB, draftUpdateBody(savedPOA))
	expectStatus(t, "beta update alpha purchase order", code, http.StatusNotFound)
	code, _ = doJSON(t, server, http.MethodGet,
		"/v1/purchase-orders/"+strconv.FormatInt(savedPOA.ID, 10)+"/document", tokenB, nil)
	expectStatus(t, "beta read alpha purchase order document", code, http.StatusNotFound)
	code, _ = doJSON(t, server, http.MethodGet,
		"/v1/purchase-orders/"+strconv.FormatInt(savedPOA.ID, 10)+"/document/content", tokenB, nil)
	expectStatus(t, "beta read alpha purchase order document content", code, http.StatusNotFound)
	code, _ = uploadPurchaseOrderDocument(t, server, tokenB, savedPOA.ID, "beta.pdf",
		documentTestPDF("cross-tenant"))
	expectStatus(t, "beta upload alpha purchase order document", code, http.StatusNotFound)
	code, _ = doJSON(t, server, http.MethodDelete,
		"/v1/purchase-orders/"+strconv.FormatInt(savedPOA.ID, 10)+"/document", tokenB,
		map[string]any{"confirmed": true})
	expectStatus(t, "beta remove alpha purchase order document", code, http.StatusNotFound)
	code, betaPOList := doJSON(t, server, http.MethodGet, "/v1/purchase-orders", tokenB, nil)
	expectStatus(t, "beta purchase order list", code, http.StatusOK)
	var betaPOSummary poListResponse
	encodeDecode(t, betaPOList, &betaPOSummary)
	if betaPOSummary.Total != 1 || len(betaPOSummary.PurchaseOrders) != 1 ||
		betaPOSummary.PurchaseOrders[0].ID != savedPOB.ID {
		t.Errorf("beta purchase orders = %+v; want only %d", betaPOSummary, savedPOB.ID)
	}
	code, alphaPOList := doJSON(t, server, http.MethodGet, "/v1/purchase-orders", tokenA, nil)
	expectStatus(t, "alpha purchase order list", code, http.StatusOK)
	var alphaPOSummary poListResponse
	encodeDecode(t, alphaPOList, &alphaPOSummary)
	if alphaPOSummary.Total != 1 || alphaPOSummary.PurchaseOrders[0].ID != savedPOA.ID {
		t.Errorf("alpha purchase orders = %+v; want only %d", alphaPOSummary, savedPOA.ID)
	}
	code, sourcesA := doJSON(t, server, http.MethodGet, "/v1/po-sources", tokenA, nil)
	expectStatus(t, "alpha po sources", code, http.StatusOK)
	code, sourcesB := doJSON(t, server, http.MethodGet, "/v1/po-sources", tokenB, nil)
	expectStatus(t, "beta po sources", code, http.StatusOK)
	if total, _ := sourcesA["total"].(float64); int(total) != 2 {
		t.Errorf("alpha po sources total = %v; want 2", sourcesA["total"])
	}
	if total, _ := sourcesB["total"].(float64); int(total) != 1 {
		t.Errorf("beta po sources total = %v; want 1", sourcesB["total"])
	}
	for _, row := range mapList(t, sourcesB, "quotations") {
		if bodyInt64(row, "id") != idB {
			t.Errorf("beta po sources leaked %v", row)
		}
	}
	code, _ = doJSON(t, server, http.MethodPost, "/v1/po-sources/validate", tokenB, map[string]any{
		"quotationId": idA, "revisionNumber": 0,
	})
	expectStatus(t, "beta validate alpha po source", code, http.StatusOK)
	code, occupancy := doJSON(t, server, http.MethodGet,
		"/v1/po-sources/"+strconv.FormatInt(idA, 10)+"/occupancy", tokenB, nil)
	expectStatus(t, "beta occupancy alpha po source", code, http.StatusNotFound)
	if code == http.StatusOK {
		t.Errorf("beta occupancy alpha = %v", occupancy)
	}

	tomorrow := time.Now().AddDate(0, 0, 1).Format(time.DateOnly)
	reportParams := reportQueryParams(today, tomorrow, "month", "all", "IDR")
	code, reportA := doJSON(t, server, http.MethodGet, reportURL(reportParams), tokenA, nil)
	expectStatus(t, "alpha report", code, http.StatusOK)
	code, reportB := doJSON(t, server, http.MethodGet, reportURL(reportParams), tokenB, nil)
	expectStatus(t, "beta report", code, http.StatusOK)
	if decoded := decodeReport(t, reportA); decoded.Totals.PoCount != 1 || decoded.Totals.AmountMinor <= 0 {
		t.Errorf("alpha report totals = %+v; want only own PO", decoded.Totals)
	}
	if decoded := decodeReport(t, reportB); decoded.Totals.PoCount != 1 || decoded.Totals.AmountMinor <= 0 {
		t.Errorf("beta report totals = %+v; want only own PO", decoded.Totals)
	}
	fulfillmentParams := fulfillmentParams("IDR", "all", "", 1, 100)
	code, fulfillA := doJSON(t, server, http.MethodGet, fulfillmentURL(fulfillmentParams), tokenA, nil)
	expectStatus(t, "alpha fulfillment", code, http.StatusOK)
	code, fulfillB := doJSON(t, server, http.MethodGet, fulfillmentURL(fulfillmentParams), tokenB, nil)
	expectStatus(t, "beta fulfillment", code, http.StatusOK)
	if decoded := decodeFulfillment(t, fulfillA); decoded.Total != 2 {
		t.Errorf("alpha fulfillment total = %d; want 2", decoded.Total)
	}
	if decoded := decodeFulfillment(t, fulfillB); decoded.Total != 1 || len(decoded.Quotations) != 1 ||
		decoded.Quotations[0].QuotationID != idB {
		t.Errorf("beta fulfillment = %+v; want only %d", decoded, idB)
	}
	code, summaryA := doJSON(t, server, http.MethodGet, "/v1/home/summary", tokenA, nil)
	expectStatus(t, "alpha home summary", code, http.StatusOK)
	code, summaryB := doJSON(t, server, http.MethodGet, "/v1/home/summary", tokenB, nil)
	expectStatus(t, "beta home summary", code, http.StatusOK)
	if count, _ := summaryA["quotationsIssued"].(float64); int(count) != 2 {
		t.Errorf("alpha home quotationsIssued = %v; want 2", summaryA["quotationsIssued"])
	}
	if count, _ := summaryB["quotationsIssued"].(float64); int(count) != 1 {
		t.Errorf("beta home quotationsIssued = %v; want 1", summaryB["quotationsIssued"])
	}
	if count, _ := summaryB["purchaseOrdersReceived"].(float64); int(count) != 1 {
		t.Errorf("beta home purchaseOrdersReceived = %v; want 1", summaryB["purchaseOrdersReceived"])
	}

	code, _ = doJSON(t, server, http.MethodPost, "/v1/deletions/preview", tokenB, map[string]any{
		"targetType": "quotation", "targetId": idA,
	})
	expectStatus(t, "beta preview delete alpha quotation", code, http.StatusNotFound)
	code, _ = doJSON(t, server, http.MethodPost, "/v1/deletions/challenge", tokenB, map[string]any{
		"targetType": "quotation", "targetId": idA, "scope": "chain",
		"expectedFingerprint": "v1",
	})
	expectStatus(t, "beta challenge delete alpha quotation", code, http.StatusNotFound)
	code, confirmB := doJSON(t, server, http.MethodPost, "/v1/deletions", tokenB, map[string]any{
		"targetType": "quotation", "targetId": idA, "scope": "record",
		"reason": "cross tenant", "typedNumber": numberA, "expectedFingerprint": "v1",
	})
	if code != http.StatusNotFound && code != http.StatusUnprocessableEntity {
		t.Errorf("beta confirm delete alpha quotation = %d (%v); want 404/422", code, confirmB)
	}

	code, createdStaff := doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/users",
		`{"email":"beta-staff@example.com","displayName":"Beta Staff","role":"staff"}`)
	expectStatus(t, "beta create staff", code, http.StatusCreated)
	betaStaffID := bodyInt64(createdStaff, "id")
	code, resetBody := doAdminRequest(t, server, tokenB, http.MethodPost,
		"/v1/admin/users/"+strconv.FormatInt(betaStaffID, 10)+"/reset", "")
	expectStatus(t, "beta reset staff", code, http.StatusOK)
	inviteToken := bodyString(resetBody, "token")
	code, redeemBody := doJSON(t, server, http.MethodPost, "/v1/auth/redeem", "", map[string]any{
		"token": inviteToken, "newPassword": "beta-staff-password",
	})
	expectStatus(t, "beta staff redeem", code, http.StatusOK)
	if redeemBody["email"] != "beta-staff@example.com" {
		t.Errorf("redeem body = %v", redeemBody)
	}
	betaStaffToken := doLogin(t, server, "beta-staff@example.com", "beta-staff-password")
	code, _ = doJSON(t, server, http.MethodGet, "/v1/auth/me", betaStaffToken, nil)
	expectStatus(t, "beta staff me", code, http.StatusOK)
	code, usersA := doAdminRequest(t, server, tokenA, http.MethodGet, "/v1/admin/users", "")
	expectStatus(t, "alpha list users", code, http.StatusOK)
	for _, row := range mapList(t, usersA, "users") {
		if bodyString(row, "email") == "beta-staff@example.com" ||
			bodyString(row, "email") == "beta-admin@example.com" {
			t.Errorf("alpha user list leaked beta user %v", row)
		}
	}
	code, usersB := doAdminRequest(t, server, tokenB, http.MethodGet, "/v1/admin/users", "")
	expectStatus(t, "beta list users", code, http.StatusOK)
	for _, row := range mapList(t, usersB, "users") {
		if bodyString(row, "email") == "api-quote@example.com" {
			t.Errorf("beta user list leaked alpha user %v", row)
		}
	}
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPatch,
		"/v1/admin/users/"+strconv.FormatInt(adminA.ID, 10)+"/role", `{"role":"staff"}`)
	expectStatus(t, "beta change alpha role", code, http.StatusNotFound)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPatch,
		"/v1/admin/users/"+strconv.FormatInt(adminA.ID, 10)+"/active", `{"active":false}`)
	expectStatus(t, "beta change alpha active", code, http.StatusNotFound)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPost,
		"/v1/admin/users/"+strconv.FormatInt(adminA.ID, 10)+"/reset", "")
	expectStatus(t, "beta reset alpha user", code, http.StatusNotFound)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPatch,
		"/v1/admin/users/"+strconv.FormatInt(adminA.ID, 10)+"/email", `{"email":"hijack@example.com"}`)
	expectStatus(t, "beta change alpha email", code, http.StatusNotFound)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPatch,
		"/v1/admin/users/"+strconv.FormatInt(adminBID, 10)+"/active", `{"active":false}`)
	expectStatus(t, "beta deactivate last admin", code, http.StatusConflict)

	seedStaff(t, database, "alpha-staff@example.com", "staff-password")
	alphaStaffToken := doLogin(t, server, "alpha-staff@example.com", "staff-password")
	alphaStaff, err := database.GetUserByEmail(ctxA, "alpha-staff@example.com")
	if err != nil || alphaStaff.OrgID != orgA {
		t.Fatalf("load alpha staff = %+v, %v", alphaStaff, err)
	}
	code, emailReqBody := doJSON(t, server, http.MethodPost, "/v1/auth/email-change-request",
		alphaStaffToken, map[string]any{"proposedEmail": "alpha-staff-new@example.com"})
	expectStatus(t, "alpha email change request", code, http.StatusAccepted)
	emailRequestID := bodyInt64(emailReqBody, "id")
	code, emailListB := doAdminRequest(t, server, tokenB, http.MethodGet,
		"/v1/admin/email-change-requests", "")
	expectStatus(t, "beta list email change requests", code, http.StatusOK)
	for _, row := range mapList(t, emailListB, "requests") {
		if bodyInt64(row, "id") == emailRequestID {
			t.Errorf("beta email change list leaked alpha request %v", row)
		}
	}
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPost,
		"/v1/admin/email-change-requests/"+strconv.FormatInt(emailRequestID, 10)+"/approve", "")
	expectStatus(t, "beta approve alpha email change", code, http.StatusNotFound)
	code, emailListA := doAdminRequest(t, server, tokenA, http.MethodGet,
		"/v1/admin/email-change-requests", "")
	expectStatus(t, "alpha list email change requests", code, http.StatusOK)
	if len(mapList(t, emailListA, "requests")) != 1 {
		t.Errorf("alpha email change requests = %v; want 1", emailListA)
	}
	code, _ = doAdminRequest(t, server, tokenA, http.MethodPost,
		"/v1/admin/email-change-requests/"+strconv.FormatInt(emailRequestID, 10)+"/approve", "")
	expectStatus(t, "alpha approve email change", code, http.StatusOK)
	alphaStaffToken = doLogin(t, server, "alpha-staff-new@example.com", "staff-password")

	code, deletionReqBody := doJSON(t, server, http.MethodPost, "/v1/auth/deletion-request",
		alphaStaffToken, map[string]any{"confirm": true})
	expectStatus(t, "alpha deletion request", code, http.StatusAccepted)
	deletionRequestID := bodyInt64(deletionReqBody, "id")
	code, deletionListB := doAdminRequest(t, server, tokenB, http.MethodGet,
		"/v1/admin/deletion-requests", "")
	expectStatus(t, "beta list deletion requests", code, http.StatusOK)
	for _, row := range mapList(t, deletionListB, "requests") {
		if bodyInt64(row, "id") == deletionRequestID {
			t.Errorf("beta deletion list leaked alpha request %v", row)
		}
	}
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPost,
		"/v1/admin/deletion-requests/"+strconv.FormatInt(deletionRequestID, 10)+"/approve", "")
	expectStatus(t, "beta approve alpha deletion", code, http.StatusNotFound)
	code, deletionListA := doAdminRequest(t, server, tokenA, http.MethodGet,
		"/v1/admin/deletion-requests", "")
	expectStatus(t, "alpha list deletion requests", code, http.StatusOK)
	if len(mapList(t, deletionListA, "requests")) != 1 {
		t.Errorf("alpha deletion requests = %v; want 1", deletionListA)
	}
	code, _ = doAdminRequest(t, server, tokenA, http.MethodPost,
		"/v1/admin/deletion-requests/"+strconv.FormatInt(deletionRequestID, 10)+"/approve", "")
	expectStatus(t, "alpha approve deletion", code, http.StatusOK)

	code, pageA := fetchVerifyPage(t, server, shortA)
	expectStatus(t, "alpha public verify", code, http.StatusOK)
	if !strings.Contains(pageA, "PT Alpha Testing") ||
		!strings.Contains(pageA, "--deep-blue: #112233;") ||
		strings.Contains(pageA, "PT Beta Testing") {
		t.Errorf("alpha verification page does not render alpha branding")
	}
	code, pageB := fetchVerifyPage(t, server, shortB)
	expectStatus(t, "beta public verify", code, http.StatusOK)
	if !strings.Contains(pageB, "PT Beta Testing") ||
		!strings.Contains(pageB, "--deep-blue: #AABBCC;") ||
		strings.Contains(pageB, "PT Alpha Testing") {
		t.Errorf("beta verification page does not render beta branding")
	}

	pool, err := pgxpool.New(context.Background(), database.DSN())
	if err != nil {
		t.Fatalf("connect for suspension: %v", err)
	}
	defer pool.Close()
	if _, err := pool.Exec(context.Background(), fmt.Sprintf(
		`UPDATE %s.organizations SET suspended_at = NOW() WHERE id = $1`, testSchemaIdent()), orgB); err != nil {
		t.Fatalf("suspend beta organization: %v", err)
	}
	code, suspendedBody := doAdminRequest(t, server, tokenB, http.MethodGet, "/v1/auth/me", "")
	expectStatus(t, "beta suspended me", code, http.StatusForbidden)
	if suspendedBody["code"] != "organization_suspended" {
		t.Errorf("beta suspended body = %v; want organization_suspended", suspendedBody)
	}
	code, _ = doAdminRequest(t, server, tokenB, http.MethodGet, "/v1/quotations", "")
	expectStatus(t, "beta suspended quotations", code, http.StatusForbidden)
	code, pageB = fetchVerifyPage(t, server, shortB)
	expectStatus(t, "suspended beta public verify", code, http.StatusOK)
	if !strings.Contains(pageB, "Verified") || !strings.Contains(pageB, "PT Beta Testing") ||
		!strings.Contains(pageB, "--deep-blue: #AABBCC;") {
		t.Errorf("suspended organization verification page lost verification or branding")
	}
	code, _ = doAdminRequest(t, server, tokenA, http.MethodGet, "/v1/quotations", "")
	expectStatus(t, "alpha after beta suspension", code, http.StatusOK)
	_ = adminA
	_ = idA3
}

func TestGlobalBackupForbiddenWithMultipleOrganizations(t *testing.T) {
	const identity = "vera_api_global_backup_multi"
	server, tokenA := testQuotationServer(t, identity)
	server.SetBackupDir(t.TempDir())
	_, tokenB, _ := provisionSecondAPIOrg(t, server, "PT Beta Testing",
		"beta-backup-admin@example.com", "beta-password")
	for _, tc := range []struct {
		name  string
		token string
	}{
		{name: "primary org admin", token: tokenA},
		{name: "second org admin", token: tokenB},
	} {
		t.Run(tc.name, func(t *testing.T) {
			code, body := doAdminRequest(t, server, tc.token, http.MethodGet,
				"/v1/admin/backup/latest", "")
			expectStatus(t, "backup download", code, http.StatusForbidden)
			if body["code"] != "global_backup_forbidden" {
				t.Errorf("backup download body = %v; want global_backup_forbidden", body)
			}
			upload, contentType := multipartDump(t, "dump", "x.dump", []byte("PGDMPfake"))
			code, body = postRestore(t, server, tc.token, upload, contentType)
			expectStatus(t, "backup restore", code, http.StatusForbidden)
			if body["code"] != "global_backup_forbidden" {
				t.Errorf("backup restore body = %v; want global_backup_forbidden", body)
			}
		})
	}
}

func TestSuspendedOrganizationInviteRedemptionRefusedWithoutMutation(t *testing.T) {
	const identity = "vera_api_suspended_invite"
	server, _ := testQuotationServer(t, identity)
	orgB, tokenB, _ := provisionSecondAPIOrg(t, server, "PT Beta Testing",
		"beta-invite-admin@example.com", "beta-password")
	code, created := doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/users",
		`{"email":"beta-invite@example.com","displayName":"Beta Invite","role":"staff"}`)
	expectStatus(t, "beta create invitee", code, http.StatusCreated)
	userID := bodyInt64(created, "id")
	code, reset := doAdminRequest(t, server, tokenB, http.MethodPost,
		"/v1/admin/users/"+strconv.FormatInt(userID, 10)+"/reset", "")
	expectStatus(t, "beta reset invitee", code, http.StatusOK)
	inviteToken := bodyString(reset, "token")
	if inviteToken == "" {
		t.Fatal("reset did not issue an invite token")
	}

	pool, err := pgxpool.New(context.Background(), server.database.DSN())
	if err != nil {
		t.Fatalf("connect for invite state: %v", err)
	}
	defer pool.Close()
	ctx := context.Background()
	readUserHash := func() string {
		t.Helper()
		var hash string
		if err := pool.QueryRow(ctx, fmt.Sprintf(
			`SELECT password_hash FROM %s.users WHERE id = $1`, testSchemaIdent()),
			userID).Scan(&hash); err != nil {
			t.Fatalf("read invitee password hash: %v", err)
		}
		return hash
	}
	readUsedAt := func() *time.Time {
		t.Helper()
		var usedAt *time.Time
		if err := pool.QueryRow(ctx, fmt.Sprintf(
			`SELECT used_at FROM %s.invite_tokens WHERE org_id = $1 AND user_id = $2 AND token_hash = $3`,
			testSchemaIdent()), orgB, userID, store.HashInviteToken(inviteToken)).Scan(&usedAt); err != nil {
			t.Fatalf("read invite token usage: %v", err)
		}
		return usedAt
	}
	hashBefore := readUserHash()
	if usedBefore := readUsedAt(); usedBefore != nil {
		t.Fatalf("invite token used before redemption: %v", usedBefore)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`UPDATE %s.organizations SET suspended_at = NOW() WHERE id = $1`, testSchemaIdent()), orgB); err != nil {
		t.Fatalf("suspend beta organization: %v", err)
	}
	code, body := doJSON(t, server, http.MethodPost, "/v1/auth/redeem", "", map[string]any{
		"token": inviteToken, "newPassword": "beta-new-password",
	})
	expectStatus(t, "suspended invite redemption", code, http.StatusForbidden)
	if body["code"] != "organization_suspended" {
		t.Errorf("suspended invite redemption body = %v; want organization_suspended", body)
	}
	if hashAfter := readUserHash(); hashAfter != hashBefore {
		t.Error("suspended organization invite redemption changed the password hash")
	}
	if usedAfter := readUsedAt(); usedAfter != nil {
		t.Error("suspended organization invite redemption consumed the invite token")
	}
}

func withQuotationSubject(input map[string]any, subject string) map[string]any {
	input["Subject"] = subject
	return input
}

func withQuotationSubjectAndCustomer(input map[string]any, subject string, customerCode int) map[string]any {
	input["Subject"] = subject
	input["CustomerID"] = customerCode
	return input
}
