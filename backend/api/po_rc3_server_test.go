package api

import (
	"context"
	"net/http"
	"strconv"
	"testing"
	"time"

	"vera-app/backend/store"
)

func TestDraftLinkAllowsFullyBoughtAndRefusesClosedAndExpiredTargetsOverHTTP(t *testing.T) {
	const identity = "vera_api_po_rc3_link_safe"
	server, adminToken := testQuotationServer(t, identity)
	seedStaff(t, server.database, "safe-link-staff@example.com", "staff-password")
	staffToken := doLogin(t, server, "safe-link-staff@example.com", "staff-password")

	fullID, _ := exportForSelector(t, server, adminToken, quotationInput())
	code, body := createPODraft(t, server, staffToken, fullID, 0, nil)
	if code != http.StatusCreated {
		t.Fatalf("create full draft = %d (%v)", code, body)
	}
	fullDraft := decodePurchaseOrder(t, body)
	code, body = doJSON(t, server, http.MethodPost,
		"/v1/purchase-orders/"+strconv.FormatInt(fullDraft.ID, 10)+"/finalize",
		staffToken, finalizeBody(fullDraft, "PO-HTTP-LINK-FULL"))
	if code != http.StatusOK {
		t.Fatalf("finalize full draft = %d (%v)", code, body)
	}

	linkDraft := prepareSourceLessDraft(t, server, staffToken, nil)
	path := "/v1/purchase-orders/" + strconv.FormatInt(linkDraft.ID, 10)
	code, body = doJSON(t, server, http.MethodPost, path+"/source-link/review", staffToken,
		draftLinkReviewRequest(fullID, 0))
	if code != http.StatusOK {
		t.Errorf("review a valid fully bought target = %d %v; want 200", code, body)
	}
	code, body = doJSON(t, server, http.MethodPost, path+"/source-link", staffToken,
		draftLinkRequestBody(linkDraft, fullID, 0, nil, nil, nil, ""))
	if code != http.StatusOK {
		t.Errorf("link a valid fully bought target = %d %v; want 200", code, body)
	}

	expiredID, _ := exportForSelector(t, server, adminToken, quotationInput())
	setPOSourceRevisionIssue(t, identity, expiredID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 30)
	expiredDraft := prepareSourceLessDraft(t, server, staffToken, map[string]any{
		"receivedDate": "2026-04-01",
	})
	expiredPath := "/v1/purchase-orders/" + strconv.FormatInt(expiredDraft.ID, 10)
	code, body = doJSON(t, server, http.MethodPost, expiredPath+"/source-link/review", staffToken,
		draftLinkReviewRequest(expiredID, 0))
	if code != http.StatusOK || body["pastValidity"] != true ||
		body["validUntil"] != "2026-03-31" || body["daysPastValidity"] != float64(1) {
		t.Errorf("review an expired target = %d %v; want 200 warning 2026-03-31 +1", code, body)
	}
	code, body = doJSON(t, server, http.MethodPost, expiredPath+"/source-link", staffToken,
		draftLinkRequestBody(expiredDraft, expiredID, 0, nil, nil, nil, ""))
	if code != http.StatusConflict || body["code"] != "quotation_expired" ||
		body["validUntil"] != "2026-03-31" || body["daysPastValidity"] != float64(1) {
		t.Errorf("link an expired target = %d %v; want 409 quotation_expired 2026-03-31 +1", code, body)
	}
	acceptedLinkBody := draftLinkRequestBody(expiredDraft, expiredID, 0, nil, nil, nil, "")
	acceptedLinkBody["acceptPastValidity"] = true
	acceptedLinkBody["lateValidityNote"] = "Late supplier confirmation"
	code, body = doJSON(t, server, http.MethodPost, expiredPath+"/source-link", staffToken, acceptedLinkBody)
	if code != http.StatusOK {
		t.Fatalf("link an expired target with acceptPastValidity = %d (%v); want 200", code, body)
	}
	linkedExpired := decodePurchaseOrder(t, body)
	if linkedExpired.LateValidityDaysPast == nil || *linkedExpired.LateValidityDaysPast != 1 ||
		linkedExpired.LateValidityNote != "Late supplier confirmation" ||
		linkedExpired.LateValidityAcceptedBy == nil {
		t.Errorf("linked expired PO = %+v; want persisted late validity evidence", linkedExpired)
	}

	closedID, _ := exportForSelector(t, server, adminToken, quotationInput())
	users, err := server.database.ListUsers(testOrgCtx(t, server.database))
	if err != nil {
		t.Fatalf("list users: %v", err)
	}
	var adminID int64
	for _, user := range users {
		if user.Role == "admin" {
			adminID = user.ID
			break
		}
	}
	if adminID < 1 {
		t.Fatal("no admin user to close the quotation")
	}
	org, err := server.database.DefaultOrganization(testOrgCtx(t, server.database))
	if err != nil {
		t.Fatalf("default organization: %v", err)
	}
	if _, err := server.database.CloseQuotation(store.ContextWithOrg(context.Background(), org.ID),
		closedID, "customer cancelled the remainder", adminID); err != nil {
		t.Fatalf("close quotation: %v", err)
	}
	closedDraft := prepareSourceLessDraft(t, server, staffToken, nil)
	closedPath := "/v1/purchase-orders/" + strconv.FormatInt(closedDraft.ID, 10)
	code, body = doJSON(t, server, http.MethodPost, closedPath+"/source-link/review", staffToken,
		draftLinkReviewRequest(closedID, 0))
	if code != http.StatusConflict || body["code"] != "quotation_closed" {
		t.Errorf("review a closed target = %d %v; want 409 quotation_closed", code, body)
	}
	closedLinkBody := draftLinkRequestBody(closedDraft, closedID, 0, nil, nil, nil, "")
	closedLinkBody["acceptPastValidity"] = true
	code, body = doJSON(t, server, http.MethodPost, closedPath+"/source-link", staffToken, closedLinkBody)
	if code != http.StatusConflict || body["code"] != "quotation_closed" {
		t.Errorf("link a closed target with acceptPastValidity = %d %v; want 409 quotation_closed", code, body)
	}
}
