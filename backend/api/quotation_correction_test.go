package api

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"vera-app/backend"
)

func correctionExportBody(input map[string]any, quoteNumber string, revision int16, reason string) map[string]any {
	return map[string]any{
		"input":       input,
		"quoteNumber": quoteNumber,
		"revision":    revision,
		"correction":  true,
		"reason":      reason,
	}
}

func correctionDetail(t *testing.T, server *Server, token string, quotationID int64, revision *int16) map[string]any {
	t.Helper()
	path := "/v1/quotations/" + strconv.FormatInt(quotationID, 10)
	if revision != nil {
		path += "?revision=" + strconv.Itoa(int(*revision))
	}
	code, body := doJSON(t, server, http.MethodGet, path, token, nil)
	if code != http.StatusOK {
		t.Fatalf("GET %s = %d; want 200 (%v)", path, code, body)
	}
	return body
}

func correctionPool(t *testing.T, schema string) *pgxpool.Pool {
	t.Helper()
	pool, err := pgxpool.New(context.Background(), testDatabase(t, schema).DSN)
	if err != nil {
		t.Fatalf("connect correction test pool: %v", err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func TestQuotationCorrectionExportVerifyAndDetail(t *testing.T) {
	const identity = "vera_api_qc_export"
	resetTestSchema(t, identity)
	server, token := testQuotationServer(t, identity)
	attachedTestSigner(t, server, identity)

	oldShort, quoteNumber, quotationID := exportForVerification(t, server, token, identity)
	before := correctionDetail(t, server, token, quotationID, nil)
	issuedAt, _ := before["issuedAt"].(string)
	if issuedAt == "" {
		t.Fatal("detail issuedAt is empty")
	}
	if before["canCorrectSameRevision"] != true {
		t.Errorf("canCorrectSameRevision before = %v; want true", before["canCorrectSameRevision"])
	}
	if reason, present := before["sameRevisionCorrectionBlockedReason"]; present {
		t.Errorf("fresh detail blocked reason = %v; want absent", reason)
	}
	beforeGrand, _ := before["grandTotal"].(float64)
	beforeSnapshot, _ := before["htmlSnapshot"].(string)
	if !strings.Contains(beforeSnapshot, oldShort) {
		t.Errorf("old snapshot does not print old short id %q", oldShort)
	}
	beforeUUID, _ := before["uuid"].(string)

	corrected := quotationInput()
	corrected["Subject"] = "Corrected quotation"
	corrected["Validity"] = 45
	items, _ := corrected["Items"].([]map[string]any)
	items[0]["UnitPrice"] = 120000
	code, exported := doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(corrected, quoteNumber, 0, "  Fix transposed unit price  "))
	if code != http.StatusCreated {
		t.Fatalf("correction export = %d; want 201 (%v)", code, exported)
	}
	newShort, _ := exported["shortId"].(string)
	if len(newShort) != 16 || newShort == oldShort {
		t.Fatalf("corrected shortId = %q; want fresh 16 hex distinct from %q", newShort, oldShort)
	}
	if exported["revision"] != float64(0) || exported["quoteNumber"] != quoteNumber ||
		exported["id"] != float64(quotationID) || exported["uuid"] != beforeUUID {
		t.Errorf("correction response identity = %v; want id %d quote %q revision 0 uuid %q",
			exported, quotationID, quoteNumber, beforeUUID)
	}
	grandAfter, _ := exported["grandTotal"].(float64)
	if grandAfter <= beforeGrand {
		t.Errorf("corrected grand total = %v; want greater than %v after price change",
			grandAfter, beforeGrand)
	}

	after := correctionDetail(t, server, token, quotationID, nil)
	if after["issuedAt"] != issuedAt {
		t.Errorf("issuedAt after correction = %v; want original %q", after["issuedAt"], issuedAt)
	}
	if after["subject"] != "Corrected quotation" || after["validityDays"] != float64(45) {
		t.Errorf("corrected detail subject/validity = %v/%v",
			after["subject"], after["validityDays"])
	}
	if after["grandTotal"] != grandAfter {
		t.Errorf("detail grandTotal = %v; want response %v", after["grandTotal"], grandAfter)
	}
	afterSnapshot, _ := after["htmlSnapshot"].(string)
	if !strings.Contains(afterSnapshot, newShort) || strings.Contains(afterSnapshot, oldShort) {
		t.Errorf("corrected snapshot must print %q and not %q", newShort, oldShort)
	}
	if !strings.Contains(afterSnapshot, "Corrected quotation") {
		t.Error("corrected snapshot does not contain corrected subject")
	}
	issuedDay, err := time.Parse("2006-01-02", issuedAt)
	if err != nil {
		t.Fatalf("parse issuedAt %q: %v", issuedAt, err)
	}
	wantValidUntil := issuedDay.AddDate(0, 0, 45).Format("2006-01-02")
	if after["validUntil"] != wantValidUntil {
		t.Errorf("validUntil after correction = %v; want %q from original issue day",
			after["validUntil"], wantValidUntil)
	}
	if after["canCorrectSameRevision"] != true {
		t.Errorf("canCorrectSameRevision after = %v; want true", after["canCorrectSameRevision"])
	}
	code, revisions := doJSON(t, server, http.MethodGet,
		"/v1/quotations/"+strconv.FormatInt(quotationID, 10)+"/revisions", token, nil)
	if code != http.StatusOK {
		t.Fatalf("revisions = %d; want 200", code)
	}
	foundRevisions, _ := revisions["revisions"].([]any)
	if len(foundRevisions) != 1 || foundRevisions[0] != float64(0) {
		t.Errorf("revisions after correction = %v; want [0]", revisions["revisions"])
	}

	pool := correctionPool(t, identity)
	var currentOld, currentNew, archivedOld, archivedNew int
	if err := pool.QueryRow(context.Background(), fmt.Sprintf(`
		SELECT
			(SELECT COUNT(*) FROM %s.quotation_revisions WHERE short_id = $1),
			(SELECT COUNT(*) FROM %s.quotation_revisions WHERE short_id = $2),
			(SELECT COUNT(*) FROM %s.quotation_superseded_verifications WHERE short_id = $1),
			(SELECT COUNT(*) FROM %s.quotation_superseded_verifications WHERE short_id = $2)`,
		testSchemaIdent(), testSchemaIdent(), testSchemaIdent(), testSchemaIdent()),
		oldShort, newShort).Scan(&currentOld, &currentNew, &archivedOld, &archivedNew); err != nil {
		t.Fatalf("read short id placement: %v", err)
	}
	if currentOld != 0 || currentNew != 1 || archivedOld != 1 || archivedNew != 0 {
		t.Errorf("short id placement = current old/new %d/%d, archived old/new %d/%d; want 0/1 and 1/0",
			currentOld, currentNew, archivedOld, archivedNew)
	}

	oldCode, oldPage := fetchVerifyPage(t, server, oldShort)
	if oldCode != http.StatusOK {
		t.Fatalf("old verify = %d; want 200", oldCode)
	}
	if !strings.Contains(oldPage, "Superseded") {
		t.Error("old short id did not render Superseded")
	}
	if !strings.Contains(oldPage, "This revision is genuine, but it was corrected and replaced. Ask for the current copy.") {
		t.Error("old superseded page missing corrected-replaced copy")
	}
	if strings.Contains(oldPage, "Does not match") {
		t.Error("old superseded page rendered as mismatch")
	}
	newCode, newPage := fetchVerifyPage(t, server, newShort)
	if newCode != http.StatusOK {
		t.Fatalf("new verify = %d; want 200", newCode)
	}
	if !strings.Contains(newPage, "Verified") || strings.Contains(newPage, "Does not match") {
		t.Error("new corrected short id did not render Verified")
	}

	oldAmount := strconv.FormatInt(int64(beforeGrand), 10)
	requestBody := strings.NewReader("id=" + oldShort + "&number=" + quoteNumber + "&amount=" + oldAmount)
	request := httptest.NewRequest(http.MethodPost, "/verify", requestBody)
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK || !strings.Contains(recorder.Body.String(), "Superseded") ||
		strings.Contains(recorder.Body.String(), "Does not match") {
		t.Errorf("matching claims on superseded page = %d %q; want Superseded",
			recorder.Code, firstLineOf(recorder.Body.String()))
	}
	badBody := strings.NewReader("id=" + oldShort + "&number=" + quoteNumber + "&amount=1")
	badRequest := httptest.NewRequest(http.MethodPost, "/verify", badBody)
	badRequest.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	badRecorder := httptest.NewRecorder()
	server.ServeHTTP(badRecorder, badRequest)
	if badRecorder.Code != http.StatusOK ||
		!strings.Contains(badRecorder.Body.String(), "Does not match our records") ||
		!strings.Contains(badRecorder.Body.String(), "details below differ") {
		t.Errorf("mismatched claims on superseded page = %d; want mismatch copy",
			badRecorder.Code)
	}
}

func TestQuotationCorrectionRendersOriginalIssueDateAndCorrectedValidity(t *testing.T) {
	const identity = "vera_api_qc_dates"
	resetTestSchema(t, identity)
	server, token := testQuotationServer(t, identity)
	attachedTestSigner(t, server, identity)
	oldShort, quoteNumber, quotationID := exportForVerification(t, server, token, identity)
	pool := correctionPool(t, identity)
	if _, err := pool.Exec(context.Background(), fmt.Sprintf(`
		UPDATE %s.quotation_revisions
		SET created_at = '2026-03-01T05:00:00Z'
		WHERE quotation_id = $1 AND revision_number = 0`, testSchemaIdent()), quotationID); err != nil {
		t.Fatalf("set old issue date: %v", err)
	}
	corrected := quotationInput()
	corrected["Validity"] = 45
	code, exported := doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(corrected, quoteNumber, 0, "fix dates"))
	if code != http.StatusCreated {
		t.Fatalf("correction export = %d; want 201 (%v)", code, exported)
	}
	newShort, _ := exported["shortId"].(string)
	detail := correctionDetail(t, server, token, quotationID, nil)
	if detail["issuedAt"] != "2026-03-01" || detail["validUntil"] != "2026-04-15" {
		t.Errorf("corrected dates = issuedAt %v validUntil %v; want 2026-03-01/2026-04-15",
			detail["issuedAt"], detail["validUntil"])
	}
	snapshot, _ := detail["htmlSnapshot"].(string)
	for _, want := range []string{"March 01, 2026", "April 15, 2026"} {
		if !strings.Contains(snapshot, want) {
			t.Errorf("corrected snapshot missing %q", want)
		}
	}
	for label, shortID := range map[string]string{"old": oldShort, "new": newShort} {
		_, page := fetchVerifyPage(t, server, shortID)
		if !strings.Contains(page, "1 March 2026") {
			t.Errorf("%s verify page does not show original issue date 1 March 2026", label)
		}
	}
}

func TestQuotationCorrectionVerifyTamperingAndMissingKey(t *testing.T) {
	const identity = "vera_api_qc_tamper"
	resetTestSchema(t, identity)
	server, token := testQuotationServer(t, identity)
	attachedTestSigner(t, server, identity)

	oldShort, quoteNumber, quotationID := exportForVerification(t, server, token, identity)
	corrected := quotationInput()
	corrected["Subject"] = "Tamper corrected subject"
	code, exported := doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(corrected, quoteNumber, 0, "tamper target"))
	if code != http.StatusCreated {
		t.Fatalf("correction export = %d; want 201 (%v)", code, exported)
	}
	newShort, _ := exported["shortId"].(string)
	pool := correctionPool(t, identity)
	ctx := context.Background()
	var originalSignature string
	var originalGrand int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT signature, grand_total FROM %s.quotation_superseded_verifications
		WHERE short_id = $1`, testSchemaIdent()), oldShort).Scan(
		&originalSignature, &originalGrand); err != nil {
		t.Fatalf("read superseded row: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_superseded_verifications SET signature = 'tampered'
		WHERE short_id = $1`, testSchemaIdent()), oldShort); err != nil {
		t.Fatalf("tamper superseded signature: %v", err)
	}
	_, page := fetchVerifyPage(t, server, oldShort)
	if !strings.Contains(page, "Does not match our records") ||
		!strings.Contains(page, "altered after issue") {
		t.Error("tampered superseded signature did not render mismatch")
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_superseded_verifications SET signature = $2
		WHERE short_id = $1`, testSchemaIdent()), oldShort, originalSignature); err != nil {
		t.Fatalf("restore superseded signature: %v", err)
	}
	_, page = fetchVerifyPage(t, server, oldShort)
	if !strings.Contains(page, "Superseded") {
		t.Error("restored superseded row no longer renders Superseded")
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_superseded_verifications SET grand_total = $2
		WHERE short_id = $1`, testSchemaIdent()), oldShort, originalGrand+1); err != nil {
		t.Fatalf("tamper superseded total: %v", err)
	}
	_, page = fetchVerifyPage(t, server, oldShort)
	if !strings.Contains(page, "Does not match our records") ||
		!strings.Contains(page, "altered after issue") {
		t.Error("tampered superseded total did not render mismatch")
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_superseded_verifications SET grand_total = $2
		WHERE short_id = $1`, testSchemaIdent()), oldShort, originalGrand); err != nil {
		t.Fatalf("restore superseded total: %v", err)
	}
	_, page = fetchVerifyPage(t, server, newShort)
	if !strings.Contains(page, "Verified") {
		t.Error("corrected current revision did not render Verified before tampering")
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_revision_totals
		SET customer_grand_total = customer_grand_total + 1
		WHERE revision_id = (
			SELECT id FROM %s.quotation_revisions
			WHERE quotation_id = $1 AND revision_number = 0)`,
		testSchemaIdent(), testSchemaIdent()), quotationID); err != nil {
		t.Fatalf("tamper corrected revision totals: %v", err)
	}
	_, page = fetchVerifyPage(t, server, newShort)
	if !strings.Contains(page, "Does not match our records") ||
		!strings.Contains(page, "altered after issue") {
		t.Error("tampered corrected current revision did not render mismatch")
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`DELETE FROM %s.signing_keys`, testSchemaIdent())); err != nil {
		t.Fatalf("delete signing keys: %v", err)
	}
	_, oldPage := fetchVerifyPage(t, server, oldShort)
	if !strings.Contains(oldPage, "Verification unavailable") {
		t.Error("superseded page without signing key did not render unavailable")
	}
	_, newPage := fetchVerifyPage(t, server, newShort)
	if !strings.Contains(newPage, "Verification unavailable") {
		t.Error("current page without signing key did not render unavailable")
	}
}

func TestQuotationCorrectionGuardsOverHTTP(t *testing.T) {
	const identity = "vera_api_qc_guards"
	resetTestSchema(t, identity)
	server, token := testQuotationServer(t, identity)
	attachedTestSigner(t, server, identity)

	quotationID, quoteNumber := exportForSelector(t, server, token, quotationInput())
	code, body := doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(quotationInput(), quoteNumber, 0, strings.Repeat("a", 501)))
	if code != http.StatusUnprocessableEntity || body["code"] != "quotation_correction_reason_too_long" {
		t.Fatalf("long reason correction = %d (%v); want 422/quotation_correction_reason_too_long",
			code, body)
	}
	customerInput := quotationInput()
	customerInput["CustomerID"] = 3
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(customerInput, quoteNumber, 0, "wrong customer"))
	if code != http.StatusUnprocessableEntity || body["code"] != "quotation_customer_locked" {
		t.Fatalf("customer locked correction = %d (%v); want 422/quotation_customer_locked",
			code, body)
	}
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(quotationInput(), quoteNumber, 9, "missing revision"))
	if code != http.StatusNotFound || body["code"] != "revision_not_found" {
		t.Fatalf("missing revision correction = %d (%v); want 404/revision_not_found", code, body)
	}
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(quotationInput(), "15029999", 0, "missing quotation"))
	if code != http.StatusNotFound || body["code"] != "quotation_not_found" {
		t.Fatalf("missing quotation correction = %d (%v); want 404/quotation_not_found", code, body)
	}

	code, body = doJSON(t, server, http.MethodGet,
		"/v1/quotations/"+strconv.FormatInt(quotationID, 10), token, nil)
	if code != http.StatusOK {
		t.Fatalf("detail = %d; want 200", code)
	}
	if body["issuedAt"] == "" || body["canCorrectSameRevision"] != true {
		t.Errorf("detail correction fields = issuedAt %v canCorrect %v",
			body["issuedAt"], body["canCorrectSameRevision"])
	}

	olderID, olderNumber := exportForSelector(t, server, token, quotationInput())
	exportNextRevision(t, server, token, olderNumber, 1, quotationInput())
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(quotationInput(), olderNumber, 0, "older revision"))
	if code != http.StatusConflict || body["code"] != "revision_not_latest" {
		t.Fatalf("older revision correction = %d (%v); want 409/revision_not_latest", code, body)
	}
	zero := int16(0)
	olderDetail := correctionDetail(t, server, token, olderID, &zero)
	if olderDetail["canCorrectSameRevision"] != false ||
		olderDetail["sameRevisionCorrectionBlockedReason"] != "revision_not_latest" {
		t.Errorf("older detail flags = %v/%v; want false/revision_not_latest",
			olderDetail["canCorrectSameRevision"], olderDetail["sameRevisionCorrectionBlockedReason"])
	}

	poID, poNumber := exportForSelector(t, server, token, quotationInput())
	code, body = createPODraft(t, server, token, poID, 0, nil)
	if code != http.StatusCreated {
		t.Fatalf("create po draft = %d (%v); want 201", code, body)
	}
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(quotationInput(), poNumber, 0, "has po"))
	if code != http.StatusConflict || body["code"] != "revision_has_purchase_orders" {
		t.Fatalf("po guard correction = %d (%v); want 409/revision_has_purchase_orders", code, body)
	}
	poDetail := correctionDetail(t, server, token, poID, nil)
	if poDetail["canCorrectSameRevision"] != false ||
		poDetail["sameRevisionCorrectionBlockedReason"] != "revision_has_purchase_orders" {
		t.Errorf("po detail flags = %v/%v; want false/revision_has_purchase_orders",
			poDetail["canCorrectSameRevision"], poDetail["sameRevisionCorrectionBlockedReason"])
	}

	savedID, savedNumber := exportForSelector(t, server, token, quotationInput())
	savedDraft := decodePurchaseOrder(t, mustCreatePODraft(t, server, token, savedID))
	finalizePOOverAPI(t, server, token, savedDraft, "PO-QC-SAVED", false)
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(quotationInput(), savedNumber, 0, "has saved po"))
	if code != http.StatusConflict || body["code"] != "revision_has_purchase_orders" {
		t.Fatalf("saved po guard correction = %d (%v); want 409/revision_has_purchase_orders", code, body)
	}

	pool := correctionPool(t, identity)
	ctx := context.Background()
	allocationID, allocationNumber := exportForSelector(t, server, token, quotationInput())
	allocationSourceID, _ := exportForSelector(t, server, token, quotationInput())
	allocationDraft := decodePurchaseOrder(t, mustCreatePODraft(t, server, token, allocationSourceID))
	allocationSaved := finalizePOOverAPI(t, server, token, allocationDraft, "PO-QC-ALLOCATION", false)
	var allocationRevisionID int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT id FROM %s.quotation_revisions
		WHERE quotation_id = $1 AND revision_number = 0`,
		testSchemaIdent()), allocationID).Scan(&allocationRevisionID); err != nil {
		t.Fatalf("read allocation target revision: %v", err)
	}
	updated, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.purchase_order_allocations
		SET quotation_id = $2, source_revision = 0, source_revision_id = $3
		WHERE id = (
			SELECT id FROM %s.purchase_order_allocations
			WHERE purchase_order_id = $1 ORDER BY id LIMIT 1
		)`, testSchemaIdent(), testSchemaIdent()),
		allocationSaved.ID, allocationID, allocationRevisionID)
	if err != nil {
		t.Fatalf("move allocation to correction target: %v", err)
	}
	if rows := updated.RowsAffected(); rows != 1 {
		t.Fatalf("moved allocation rows = %d; want 1", rows)
	}
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(quotationInput(), allocationNumber, 0, "has allocation"))
	if code != http.StatusConflict || body["code"] != "revision_has_purchase_orders" {
		t.Fatalf("allocation guard correction = %d (%v); want 409/revision_has_purchase_orders", code, body)
	}

	reconciliationID, reconciliationNumber := exportForSelector(t, server, token, quotationInput())
	reconciliationSourceID, _ := exportForSelector(t, server, token, quotationInput())
	reconciliationDraft := decodePurchaseOrder(t, mustCreatePODraft(t, server, token, reconciliationSourceID))
	var reconciliationRevisionID int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT id FROM %s.quotation_revisions
		WHERE quotation_id = $1 AND revision_number = 0`,
		testSchemaIdent()), reconciliationID).Scan(&reconciliationRevisionID); err != nil {
		t.Fatalf("read reconciliation target revision: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.purchase_order_reconciliation_sessions
		SET source_quotation_id = $2, source_revision = 0, source_revision_id = $3
		WHERE purchase_order_id = $1`, testSchemaIdent()),
		reconciliationDraft.ID, reconciliationID, reconciliationRevisionID); err != nil {
		t.Fatalf("move reconciliation session to correction target: %v", err)
	}
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(quotationInput(), reconciliationNumber, 0, "has reconciliation"))
	if code != http.StatusConflict || body["code"] != "revision_has_purchase_orders" {
		t.Fatalf("reconciliation guard correction = %d (%v); want 409/revision_has_purchase_orders", code, body)
	}

	closedID, closedNumber := exportForSelector(t, server, token, quotationInput())
	code, body = closeQuotationOverHTTP(t, server, token, closedID, "customer cancelled")
	if code != http.StatusOK {
		t.Fatalf("close quotation = %d (%v); want 200", code, body)
	}
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(quotationInput(), closedNumber, 0, "closed"))
	if code != http.StatusConflict || body["code"] != "quotation_closed" {
		t.Fatalf("closed correction = %d (%v); want 409/quotation_closed", code, body)
	}
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(quotationInput(), closedNumber, 0, strings.Repeat("界", 501)))
	if code != http.StatusConflict || body["code"] != "quotation_closed" {
		t.Fatalf("closed long-reason correction = %d (%v); want 409/quotation_closed", code, body)
	}
	closedDetail := correctionDetail(t, server, token, closedID, nil)
	if closedDetail["canCorrectSameRevision"] != false ||
		closedDetail["sameRevisionCorrectionBlockedReason"] != "quotation_closed" {
		t.Errorf("closed detail flags = %v/%v; want false/quotation_closed",
			closedDetail["canCorrectSameRevision"], closedDetail["sameRevisionCorrectionBlockedReason"])
	}
}

func TestQuotationCorrectionCurrencyAndSignerGuardsOverHTTP(t *testing.T) {
	const identity = "vera_api_qc_guards_currency"
	resetTestSchema(t, identity)
	server, token := testQuotationServer(t, identity)
	attachedTestSigner(t, server, identity)
	database := openTestStore(t, identity)
	ctx := testOrgCtx(t, database)
	profile, err := database.GetCompanyProfile(ctx)
	if err != nil {
		t.Fatalf("company profile: %v", err)
	}
	profile.Currency = "USD"
	if _, err := database.UpdateCompanyGeneral(ctx, profile); err != nil {
		t.Fatalf("set USD currency: %v", err)
	}
	_, quoteNumber := exportForSelector(t, server, token, quotationInput())
	profile.Currency = "IDR"
	if _, err := database.UpdateCompanyGeneral(ctx, profile); err != nil {
		t.Fatalf("restore IDR currency: %v", err)
	}
	code, body := doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(quotationInput(), quoteNumber, 0, "currency changed"))
	if code != http.StatusUnprocessableEntity || body["code"] != "quotation_currency_locked" {
		t.Fatalf("currency locked correction = %d (%v); want 422/quotation_currency_locked",
			code, body)
	}

	quotationID, secondNumber := exportForSelector(t, server, token, quotationInput())
	if quotationID < 1 {
		t.Fatal("missing second quotation id")
	}
	server.SetSigner(nil)
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(quotationInput(), secondNumber, 0, "no signer"))
	if code != http.StatusServiceUnavailable || body["code"] != "signing_unavailable" {
		t.Fatalf("missing signer correction = %d (%v); want 503/signing_unavailable", code, body)
	}
}

func TestQuotationCorrectionSignsLegacyUnsignedArchivedSnapshot(t *testing.T) {
	const identity = "vera_api_qc_legacy_unsigned"
	resetTestSchema(t, identity)
	server, token := testQuotationServer(t, identity)
	signer := attachedTestSigner(t, server, identity)
	oldShort, quoteNumber, quotationID := exportForVerification(t, server, token, identity)
	pool := correctionPool(t, identity)
	ctx := context.Background()
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_revisions
		SET signature = '', sig_key_id = '', canonical_sha256 = ''
		WHERE quotation_id = $1 AND revision_number = 0`,
		testSchemaIdent()), quotationID); err != nil {
		t.Fatalf("clear legacy revision signature: %v", err)
	}
	database := openTestStore(t, identity)
	ctx = testOrgCtx(t, database)
	before, err := database.GetRevisionEvidenceByShortID(ctx, oldShort)
	if err != nil {
		t.Fatalf("read unsigned legacy evidence: %v", err)
	}
	if before.Signature != "" || before.SigKeyID != "" || before.CanonicalSHA256 != "" {
		t.Fatalf("legacy fixture signature = %q/%q/%q; want empty",
			before.Signature, before.SigKeyID, before.CanonicalSHA256)
	}
	corrected := quotationInput()
	corrected["Subject"] = "Corrected legacy unsigned snapshot"
	code, exported := doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(corrected, quoteNumber, 0, "sign legacy snapshot"))
	if code != http.StatusCreated {
		t.Fatalf("legacy unsigned correction = %d; want 201 (%v)", code, exported)
	}
	archived, err := database.GetSupersededRevisionEvidenceByShortID(ctx, oldShort)
	if err != nil {
		t.Fatalf("read archived legacy evidence: %v", err)
	}
	if archived.Subject != before.Subject || archived.ShortID != oldShort ||
		archived.GrandTotal != before.GrandTotal {
		t.Errorf("archived snapshot changed content: subject %q/%q short %q total %d/%d",
			archived.Subject, before.Subject, archived.ShortID, archived.GrandTotal, before.GrandTotal)
	}
	if archived.Signature == "" || archived.SigKeyID != signer.KeyID() {
		t.Errorf("archived signature metadata = %q/%q; want real signer %q",
			archived.Signature, archived.SigKeyID, signer.KeyID())
	}
	publicKey, err := backend.PublicKeyFromHex(signer.PublicKeyHex())
	if err != nil {
		t.Fatalf("decode test signer public key: %v", err)
	}
	if !backend.VerifyRevision(publicKey, backend.SignableFromEvidence(archived.RevisionEvidence), archived.Signature) {
		t.Error("archived legacy snapshot signature did not verify with the real Ed25519 signer")
	}
}
