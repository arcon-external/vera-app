package api

import (
	"context"
	"net/http"
	"strconv"
	"testing"

	"vera-app/backend/store"
)

// v0.24.0-rc3: the Staff draft link refuses a closed or fully bought target
// with the same typed HTTP codes the create path uses, so a blank draft cannot
// be linked into a state it can never be saved from.
func TestDraftLinkRefusesClosedAndFullyBoughtTargetsOverHTTP(t *testing.T) {
	server, adminToken := testQuotationServer(t, "vera_api_po_rc3_link_safe")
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
	if code != http.StatusConflict || body["code"] != "quotation_fully_bought" {
		t.Errorf("review a fully bought target = %d %v; want 409 quotation_fully_bought", code, body)
	}
	code, body = doJSON(t, server, http.MethodPost, path+"/source-link", staffToken,
		draftLinkRequestBody(linkDraft, fullID, 0, nil, nil, nil, ""))
	if code != http.StatusConflict || body["code"] != "quotation_fully_bought" {
		t.Errorf("link a fully bought target = %d %v; want 409 quotation_fully_bought", code, body)
	}

	closedID, _ := exportForSelector(t, server, adminToken, quotationInput())
	users, err := server.database.ListUsers(context.Background())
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
	org, err := server.database.DefaultOrganization(context.Background())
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
	code, body = doJSON(t, server, http.MethodPost, closedPath+"/source-link", staffToken,
		draftLinkRequestBody(closedDraft, closedID, 0, nil, nil, nil, ""))
	if code != http.StatusConflict || body["code"] != "quotation_closed" {
		t.Errorf("link a closed target = %d %v; want 409 quotation_closed", code, body)
	}
}
