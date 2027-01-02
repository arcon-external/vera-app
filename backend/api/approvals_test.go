package api

import (
	"encoding/json"
	"net/http"
	"strconv"
	"testing"
	"time"

	"vera-app/backend"
)

func approvalSetRequired(t *testing.T, server *Server, token string, required bool) {
	t.Helper()
	body := `{"approvalRequired":false}`
	if required {
		body = `{"approvalRequired":true}`
	}
	code, response := doAdminRequest(t, server, token, http.MethodPut, "/v1/admin/company/approvals", body)
	if code != http.StatusOK {
		t.Fatalf("set approvalRequired %v = %d (%v); want 200", required, code, response)
	}
	if response["approvalRequired"] != required {
		t.Errorf("set approvalRequired %v returned %v", required, response["approvalRequired"])
	}
}

func approvalAddMember(t *testing.T, server *Server, token string, teamID, userID int64, role string) {
	t.Helper()
	code, body := doAdminRequest(t, server, token, http.MethodPut,
		"/v1/admin/teams/"+strconv.FormatInt(teamID, 10)+"/members/"+strconv.FormatInt(userID, 10),
		`{"teamRole":`+strconv.Quote(role)+`}`)
	if code != http.StatusOK {
		t.Fatalf("add team member %d to team %d as %s = %d (%v); want 200",
			userID, teamID, role, code, body)
	}
}

func approvalQuotationDraftPayload() map[string]any {
	return map[string]any{
		"customerId": 2,
		"details": map[string]any{
			"subject":         "Test quotation",
			"recipientName":   "Test Recipient",
			"validity":        30,
			"paymentTerm":     30,
			"leadTimeYears":   0,
			"leadTimeMonths":  0,
			"leadTimeWeeks":   0,
			"leadTimeDays":    10,
			"discountPercent": 0,
			"incoterm":        "EXW",
			"taxZone":         "FTZ",
			"taxType":         "Goods",
			"serviceCategory": "",
			"note":            "",
		},
		"items": []map[string]any{
			{
				"key":             0,
				"no":              1,
				"description":     "Test item",
				"bullets":         []string{},
				"qty":             "2",
				"uom":             "Lot",
				"unitPrice":       "100000",
				"marginEnabled":   true,
				"marginPercent":   "20",
				"discountEnabled": true,
				"discountPercent": "10",
				"subItems":        []map[string]any{},
				"showSubPrices":   false,
			},
			{
				"key":             1,
				"no":              2,
				"description":     "Plain item",
				"bullets":         []string{},
				"qty":             "1",
				"uom":             "Unit",
				"unitPrice":       "50000",
				"marginEnabled":   false,
				"marginPercent":   "0",
				"discountEnabled": true,
				"discountPercent": "10",
				"subItems":        []map[string]any{},
				"showSubPrices":   false,
			},
		},
	}
}

func approvalQuotationExportBody(input map[string]any, draftID int64) map[string]any {
	body := map[string]any{"input": input}
	if draftID > 0 {
		body["draftId"] = draftID
	}
	return body
}

func TestApprovalCompanyToggle(t *testing.T) {
	server, database, adminToken := adminTestSetup(t, "vera_api_approval_toggle")
	seedRoleUser(t, server, "approval-toggle-staff@example.com", "Toggle Staff", "staff-password", "staff")
	seedRoleUser(t, server, "approval-toggle-supervisor@example.com", "Toggle Supervisor", "supervisor-password", "supervisor")
	staffToken := doLogin(t, server, "approval-toggle-staff@example.com", "staff-password")
	supervisorToken := doLogin(t, server, "approval-toggle-supervisor@example.com", "supervisor-password")

	code, profile := doAdminRequest(t, server, adminToken, http.MethodGet, "/v1/admin/company", "")
	expectStatus(t, "default admin profile", code, http.StatusOK)
	if profile["approvalRequired"] != false {
		t.Errorf("fresh approvalRequired = %v; want false", profile["approvalRequired"])
	}
	code, identity := doAdminRequest(t, server, staffToken, http.MethodGet, "/v1/company", "")
	expectStatus(t, "default company identity", code, http.StatusOK)
	if identity["approvalRequired"] != false {
		t.Errorf("fresh identity approvalRequired = %v; want false", identity["approvalRequired"])
	}

	for _, actor := range []struct{ name, token string }{
		{"staff", staffToken},
		{"supervisor", supervisorToken},
	} {
		code, body := doAdminRequest(t, server, actor.token, http.MethodPut,
			"/v1/admin/company/approvals", `{"approvalRequired":true}`)
		if code != http.StatusForbidden {
			t.Errorf("%s toggle = %d (%v); want 403", actor.name, code, body)
		}
	}

	approvalSetRequired(t, server, adminToken, true)
	code, identity = doAdminRequest(t, server, staffToken, http.MethodGet, "/v1/company", "")
	expectStatus(t, "enabled company identity", code, http.StatusOK)
	if identity["approvalRequired"] != true {
		t.Errorf("identity approvalRequired = %v; want true", identity["approvalRequired"])
	}
	code, profile = doAdminRequest(t, server, adminToken, http.MethodGet, "/v1/admin/company", "")
	expectStatus(t, "enabled admin profile", code, http.StatusOK)
	if profile["approvalRequired"] != true {
		t.Errorf("admin profile approvalRequired = %v; want true", profile["approvalRequired"])
	}
	if count, err := database.AuditCount(testOrgCtx(t, database), "company.approvals.update"); err != nil || count != 1 {
		t.Errorf("audit company.approvals.update = %d, %v; want 1, nil", count, err)
	}

	approvalSetRequired(t, server, adminToken, false)
	code, identity = doAdminRequest(t, server, staffToken, http.MethodGet, "/v1/company", "")
	expectStatus(t, "disabled company identity", code, http.StatusOK)
	if identity["approvalRequired"] != false {
		t.Errorf("identity approvalRequired = %v; want false", identity["approvalRequired"])
	}
	if count, err := database.AuditCount(testOrgCtx(t, database), "company.approvals.update"); err != nil || count != 2 {
		t.Errorf("audit company.approvals.update = %d, %v; want 2, nil", count, err)
	}
}

func TestApprovalQuotationExportGate(t *testing.T) {
	const identity = "vera_api_approval_quotation_gate"
	server, adminToken := testQuotationServer(t, identity)
	staffID := seedRoleUser(t, server, "approval-quote-staff@example.com", "Approval Quote Staff", "staff-password", "staff")
	supervisorID := seedRoleUser(t, server, "approval-quote-supervisor@example.com", "Approval Quote Supervisor", "supervisor-password", "supervisor")
	staffToken := doLogin(t, server, "approval-quote-staff@example.com", "staff-password")
	supervisorToken := doLogin(t, server, "approval-quote-supervisor@example.com", "supervisor-password")

	team := createTeamHTTP(t, server, adminToken, "Quotation Approvals")
	teamID := bodyInt64(team, "id")
	approvalAddMember(t, server, adminToken, teamID, staffID, "member")
	approvalAddMember(t, server, adminToken, teamID, supervisorID, "supervisor")

	code, body := doJSON(t, server, http.MethodPost, "/v1/quotations/export", staffToken, quotationInput())
	expectStatus(t, "approval off staff export", code, http.StatusCreated)
	if code != http.StatusCreated {
		t.Fatalf("approval off staff export = %d (%v); want 201", code, body)
	}

	approvalSetRequired(t, server, adminToken, true)

	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", staffToken, quotationInput())
	if code != http.StatusConflict || body["code"] != "approval_required" {
		t.Fatalf("staff export without draft = %d %v; want 409 approval_required", code, body)
	}

	draftID := saveDraft(t, server, staffToken, map[string]any{
		"label":        "Approval draft",
		"subject":      "Test quotation",
		"customerName": "PT. Infineon Technologies Batam",
		"itemCount":    2,
		"payload":      approvalQuotationDraftPayload(),
	})

	statusPath := "/v1/approvals/status?documentType=quotation_draft&documentId=" + strconv.FormatInt(draftID, 10)
	code, status := doJSON(t, server, http.MethodGet, statusPath, staffToken, nil)
	expectStatus(t, "initial approval status", code, http.StatusOK)
	if status["approvalRequired"] != true || status["effectiveStatus"] != "none" || status["latest"] != nil {
		t.Errorf("initial approval status = %v; want required/none/no latest", status)
	}

	code, submitted := doJSON(t, server, http.MethodPost, "/v1/approvals/submit", staffToken, map[string]any{
		"documentType": "quotation_draft",
		"documentId":   draftID,
	})
	if code != http.StatusCreated {
		t.Fatalf("submit draft = %d (%v); want 201", code, submitted)
	}
	requestID := bodyInt64(submitted, "id")
	if submitted["status"] != "pending" || bodyInt64(submitted, "teamId") != teamID {
		t.Errorf("submitted request = %v; want pending on team %d", submitted, teamID)
	}
	if reviews, ok := submitted["reviews"].([]any); !ok || len(reviews) != 0 {
		t.Errorf("submitted reviews = %v; want non-nil empty array", submitted["reviews"])
	}

	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", staffToken,
		approvalQuotationExportBody(quotationInput(), draftID))
	if code != http.StatusConflict || body["code"] != "approval_pending" {
		t.Fatalf("staff export while pending = %d %v; want 409 approval_pending", code, body)
	}

	code, rejected := doJSON(t, server, http.MethodPost,
		"/v1/approvals/"+strconv.FormatInt(requestID, 10)+"/decide", supervisorToken,
		map[string]any{"decision": "rejected", "feedback": "fix it"})
	expectStatus(t, "reject request", code, http.StatusOK)
	if rejected["status"] != "rejected" || rejected["decisionFeedback"] != "fix it" {
		t.Errorf("rejected request = %v", rejected)
	}
	if decidedBy, ok := rejected["decidedBy"].(float64); !ok || int64(decidedBy) != supervisorID {
		t.Errorf("rejected decidedBy = %v; want %d", rejected["decidedBy"], supervisorID)
	}
	if stamp, _ := rejected["decidedAt"].(string); stamp == "" {
		t.Error("rejected decidedAt is empty")
	} else if _, err := time.Parse(time.RFC3339, stamp); err != nil {
		t.Errorf("decidedAt = %q; want RFC3339: %v", stamp, err)
	}
	if reviews, ok := rejected["reviews"].([]any); !ok || len(reviews) != 1 {
		t.Errorf("rejected reviews = %v; want one review", rejected["reviews"])
	}

	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", staffToken,
		approvalQuotationExportBody(quotationInput(), draftID))
	if code != http.StatusConflict || body["code"] != "approval_rejected" {
		t.Fatalf("staff export after rejection = %d %v; want 409 approval_rejected", code, body)
	}

	code, resubmitted := doJSON(t, server, http.MethodPost, "/v1/approvals/submit", staffToken, map[string]any{
		"documentType": "quotation_draft",
		"documentId":   draftID,
	})
	expectStatus(t, "resubmit draft", code, http.StatusCreated)
	resubmittedID := bodyInt64(resubmitted, "id")
	code, approved := doJSON(t, server, http.MethodPost,
		"/v1/approvals/"+strconv.FormatInt(resubmittedID, 10)+"/decide", supervisorToken,
		map[string]any{"decision": "approved", "feedback": "ok"})
	expectStatus(t, "approve draft", code, http.StatusOK)
	if approved["status"] != "approved" {
		t.Errorf("approved status = %v; want approved", approved["status"])
	}

	tamperedSubject := quotationInput()
	tamperedSubject["Subject"] = "Tampered quotation"
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", staffToken,
		approvalQuotationExportBody(tamperedSubject, draftID))
	if code != http.StatusConflict || body["code"] != "approval_stale" {
		t.Fatalf("tampered subject export = %d %v; want 409 approval_stale", code, body)
	}
	tamperedPrice := quotationInput()
	tamperedPrice["Items"].([]map[string]any)[0]["UnitPrice"] = 100001
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", staffToken,
		approvalQuotationExportBody(tamperedPrice, draftID))
	if code != http.StatusConflict || body["code"] != "approval_stale" {
		t.Fatalf("tampered price export = %d %v; want 409 approval_stale", code, body)
	}

	editedPayload := approvalQuotationDraftPayload()
	editedPayload["items"].([]map[string]any)[0]["unitPrice"] = "100001"
	editedInput := quotationInput()
	editedInput["Items"].([]map[string]any)[0]["UnitPrice"] = 100001
	code, updated := doJSON(t, server, http.MethodPost, "/v1/drafts", staffToken, map[string]any{
		"id":           draftID,
		"label":        "Approval draft",
		"subject":      "Test quotation",
		"customerName": "PT. Infineon Technologies Batam",
		"itemCount":    2,
		"payload":      editedPayload,
	})
	expectStatus(t, "edit approved draft", code, http.StatusOK)
	if updated["id"] != float64(draftID) {
		t.Errorf("updated draft id = %v; want %d", updated["id"], draftID)
	}
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", staffToken,
		approvalQuotationExportBody(editedInput, draftID))
	if code != http.StatusConflict || body["code"] != "approval_stale" {
		t.Fatalf("export edited draft after approval = %d %v; want 409 approval_stale", code, body)
	}

	code, reedited := doJSON(t, server, http.MethodPost, "/v1/approvals/submit", staffToken, map[string]any{
		"documentType": "quotation_draft",
		"documentId":   draftID,
	})
	expectStatus(t, "resubmit edited draft", code, http.StatusCreated)
	reeeditedID := bodyInt64(reedited, "id")
	code, approvedEdited := doJSON(t, server, http.MethodPost,
		"/v1/approvals/"+strconv.FormatInt(reeeditedID, 10)+"/decide", supervisorToken,
		map[string]any{"decision": "approved", "feedback": "ok now"})
	expectStatus(t, "approve edited draft", code, http.StatusOK)
	if approvedEdited["status"] != "approved" {
		t.Errorf("approved edited status = %v; want approved", approvedEdited["status"])
	}
	code, exported := doJSON(t, server, http.MethodPost, "/v1/quotations/export", staffToken,
		approvalQuotationExportBody(editedInput, draftID))
	if code != http.StatusCreated {
		t.Fatalf("export approved matching draft = %d (%v); want 201", code, exported)
	}

	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", staffToken, map[string]any{
		"correction":  true,
		"quoteNumber": "99999999",
		"revision":    0,
		"reason":      "fix",
		"input":       quotationInput(),
	})
	if code != http.StatusConflict || body["code"] != "approval_required" {
		t.Fatalf("staff correction with approvals on = %d %v; want 409 approval_required", code, body)
	}

	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", supervisorToken, quotationInput())
	expectStatus(t, "supervisor direct export", code, http.StatusCreated)
	if code != http.StatusCreated {
		t.Fatalf("supervisor direct export = %d (%v); want 201", code, body)
	}
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", adminToken, quotationInput())
	expectStatus(t, "admin direct export", code, http.StatusCreated)
	if code != http.StatusCreated {
		t.Fatalf("admin direct export = %d (%v); want 201", code, body)
	}
}

func TestApprovalPurchaseOrderFinalizeGate(t *testing.T) {
	const identity = "vera_api_approval_po_gate"
	server, adminToken := testQuotationServer(t, identity)
	staffID := seedRoleUser(t, server, "approval-po-staff@example.com", "Approval PO Staff", "staff-password", "staff")
	supervisorID := seedRoleUser(t, server, "approval-po-supervisor@example.com", "Approval PO Supervisor", "supervisor-password", "supervisor")
	staffToken := doLogin(t, server, "approval-po-staff@example.com", "staff-password")
	supervisorToken := doLogin(t, server, "approval-po-supervisor@example.com", "supervisor-password")

	team := createTeamHTTP(t, server, adminToken, "Purchase Order Approvals")
	teamID := bodyInt64(team, "id")
	approvalAddMember(t, server, adminToken, teamID, staffID, "member")
	approvalAddMember(t, server, adminToken, teamID, supervisorID, "supervisor")
	approvalSetRequired(t, server, adminToken, true)

	quotationID, _ := exportForSelector(t, server, adminToken, quotationInput())
	code, body := createPODraft(t, server, staffToken, quotationID, 0, nil)
	if code != http.StatusCreated {
		t.Fatalf("create PO draft = %d (%v); want 201", code, body)
	}
	draft := decodePurchaseOrder(t, body)
	path := "/v1/purchase-orders/" + strconv.FormatInt(draft.ID, 10)

	code, body = doJSON(t, server, http.MethodPost, path+"/finalize", staffToken,
		finalizeBody(draft, "PO-APPROVAL-1"))
	if code != http.StatusConflict || body["code"] != "approval_required" {
		t.Fatalf("staff unapproved finalize = %d %v; want 409 approval_required", code, body)
	}

	code, body = doJSON(t, server, http.MethodPut, path, staffToken, finalizeBody(draft, "PO-APPROVAL-1"))
	if code != http.StatusOK {
		t.Fatalf("save PO draft with number = %d (%v); want 200", code, body)
	}
	savedDraft := decodePurchaseOrder(t, body)

	code, submitted := doJSON(t, server, http.MethodPost, "/v1/approvals/submit", staffToken, map[string]any{
		"documentType": "purchase_order",
		"documentId":   savedDraft.ID,
	})
	if code != http.StatusCreated {
		t.Fatalf("submit PO approval = %d (%v); want 201", code, submitted)
	}
	requestID := bodyInt64(submitted, "id")
	code, approved := doJSON(t, server, http.MethodPost,
		"/v1/approvals/"+strconv.FormatInt(requestID, 10)+"/decide", supervisorToken,
		map[string]any{"decision": "approved", "feedback": "ok"})
	expectStatus(t, "approve PO request", code, http.StatusOK)
	if approved["status"] != "approved" {
		t.Errorf("approved PO request = %v; want approved", approved)
	}

	code, body = doJSON(t, server, http.MethodPost, path+"/finalize", staffToken,
		finalizeBody(savedDraft, "PO-APPROVAL-EDITED"))
	if code != http.StatusConflict || body["code"] != "approval_stale" {
		t.Fatalf("staff inline edit finalize = %d %v; want 409 approval_stale", code, body)
	}

	code, finalized := doJSON(t, server, http.MethodPost, path+"/finalize", staffToken,
		finalizeBody(savedDraft, "PO-APPROVAL-1"))
	if code != http.StatusOK {
		t.Fatalf("staff approved matching finalize = %d (%v); want 200", code, finalized)
	}
	if finalized["state"] != "saved" {
		t.Errorf("finalized state = %v; want saved", finalized["state"])
	}
}

func TestApprovalQueueDecisionPermissionsAndIsolation(t *testing.T) {
	const identity = "vera_api_approval_queue_isolation"
	server, adminToken := testQuotationServer(t, identity)
	staffID := seedRoleUser(t, server, "approval-queue-staff@example.com", "Queue Staff", "staff-password", "staff")
	supervisorOneID := seedRoleUser(t, server, "approval-queue-sup-one@example.com", "Queue Supervisor One", "supervisor-password", "supervisor")
	supervisorTwoID := seedRoleUser(t, server, "approval-queue-sup-two@example.com", "Queue Supervisor Two", "supervisor-password", "supervisor")
	seedRoleUser(t, server, "approval-queue-loner@example.com", "Queue Loner", "loner-password", "staff")
	staffToken := doLogin(t, server, "approval-queue-staff@example.com", "staff-password")
	supervisorOneToken := doLogin(t, server, "approval-queue-sup-one@example.com", "supervisor-password")
	supervisorTwoToken := doLogin(t, server, "approval-queue-sup-two@example.com", "supervisor-password")
	lonerToken := doLogin(t, server, "approval-queue-loner@example.com", "loner-password")

	team := createTeamHTTP(t, server, adminToken, "Shared Approval Queue")
	teamID := bodyInt64(team, "id")
	approvalAddMember(t, server, adminToken, teamID, staffID, "member")
	approvalAddMember(t, server, adminToken, teamID, supervisorOneID, "supervisor")
	approvalAddMember(t, server, adminToken, teamID, supervisorTwoID, "supervisor")
	approvalSetRequired(t, server, adminToken, true)

	draftID := saveDraft(t, server, staffToken, map[string]any{
		"label":        "Queue draft",
		"subject":      "Queue draft",
		"customerName": "PT. Infineon Technologies Batam",
		"itemCount":    1,
		"payload":      map[string]any{"v": 1},
	})
	code, submitted := doJSON(t, server, http.MethodPost, "/v1/approvals/submit", staffToken, map[string]any{
		"documentType": "quotation_draft",
		"documentId":   draftID,
	})
	if code != http.StatusCreated {
		t.Fatalf("submit queue draft = %d (%v); want 201", code, submitted)
	}
	requestID := bodyInt64(submitted, "id")

	for name, token := range map[string]string{
		"supervisor one": supervisorOneToken,
		"supervisor two": supervisorTwoToken,
	} {
		code, queue := doJSON(t, server, http.MethodGet, "/v1/approvals/queue?includeDecided=false", token, nil)
		expectStatus(t, name+" queue", code, http.StatusOK)
		rows := mapList(t, queue, "requests")
		found := false
		for _, row := range rows {
			if bodyInt64(row, "id") == requestID {
				found = true
			}
		}
		if !found || len(rows) != 1 {
			t.Errorf("%s queue = %v; want only request %d", name, rows, requestID)
		}
		if bodyInt64(queue, "pendingCount") != 1 {
			t.Errorf("%s pendingCount = %v; want 1", name, queue["pendingCount"])
		}
	}

	code, mine := doJSON(t, server, http.MethodGet, "/v1/approvals/mine", staffToken, nil)
	expectStatus(t, "staff mine", code, http.StatusOK)
	if rows := mapList(t, mine, "requests"); len(rows) != 1 || bodyInt64(rows[0], "id") != requestID {
		t.Errorf("staff mine = %v; want request %d", rows, requestID)
	}

	supervisorDraftID := saveDraft(t, server, supervisorOneToken, map[string]any{
		"label":        "Supervisor draft",
		"subject":      "Supervisor draft",
		"customerName": "PT. Infineon Technologies Batam",
		"itemCount":    1,
		"payload":      map[string]any{"v": 1},
	})
	code, selfSubmitted := doJSON(t, server, http.MethodPost, "/v1/approvals/submit", supervisorOneToken,
		map[string]any{"documentType": "quotation_draft", "documentId": supervisorDraftID})
	if code != http.StatusCreated {
		t.Fatalf("supervisor submit own draft = %d (%v); want 201", code, selfSubmitted)
	}
	selfRequestID := bodyInt64(selfSubmitted, "id")
	code, selfDecision := doJSON(t, server, http.MethodPost,
		"/v1/approvals/"+strconv.FormatInt(selfRequestID, 10)+"/decide", supervisorOneToken,
		map[string]any{"decision": "approved", "feedback": "self"})
	if code != http.StatusForbidden || selfDecision["code"] != "approval_forbidden" {
		t.Fatalf("self approval = %d %v; want 403 approval_forbidden", code, selfDecision)
	}

	code, decided := doJSON(t, server, http.MethodPost,
		"/v1/approvals/"+strconv.FormatInt(requestID, 10)+"/decide", supervisorOneToken,
		map[string]any{"decision": "approved", "feedback": "looks good"})
	expectStatus(t, "supervisor one approve staff request", code, http.StatusOK)
	if decided["status"] != "approved" {
		t.Errorf("decided staff request = %v; want approved", decided)
	}
	code, queueTwo := doJSON(t, server, http.MethodGet, "/v1/approvals/queue?includeDecided=true", supervisorTwoToken, nil)
	expectStatus(t, "supervisor two decided queue", code, http.StatusOK)
	foundDecided := false
	for _, row := range mapList(t, queueTwo, "requests") {
		if bodyInt64(row, "id") == requestID {
			foundDecided = row["status"] == "approved"
		}
	}
	if !foundDecided {
		t.Errorf("supervisor two decided queue = %v; want staff request approved", queueTwo)
	}
	if bodyInt64(queueTwo, "pendingCount") != 1 {
		t.Errorf("supervisor two pendingCount = %v; want 1 pending self request", queueTwo["pendingCount"])
	}

	lonerDraftID := saveDraft(t, server, lonerToken, map[string]any{
		"label":        "Loner draft",
		"subject":      "Loner draft",
		"customerName": "PT. Infineon Technologies Batam",
		"itemCount":    1,
		"payload":      map[string]any{"v": 1},
	})
	code, noSupervisor := doJSON(t, server, http.MethodPost, "/v1/approvals/submit", lonerToken,
		map[string]any{"documentType": "quotation_draft", "documentId": lonerDraftID})
	if code != http.StatusUnprocessableEntity || noSupervisor["code"] != "no_team_supervisor" {
		t.Fatalf("submit without team supervisor = %d %v; want 422 no_team_supervisor", code, noSupervisor)
	}

	code, invalidBody := doJSON(t, server, http.MethodPost, "/v1/approvals/submit", staffToken,
		map[string]any{"documentType": "other_doc", "documentId": draftID})
	if code != http.StatusUnprocessableEntity {
		t.Errorf("submit invalid document type = %d (%v); want 422", code, invalidBody)
	}
	code, _ = doJSON(t, server, http.MethodPost, "/v1/approvals/submit", staffToken,
		map[string]any{"documentType": "quotation_draft", "documentId": 999999999})
	if code != http.StatusNotFound {
		t.Errorf("submit missing draft = %d; want 404", code)
	}
	code, _ = doJSON(t, server, http.MethodPost, "/v1/approvals/abc/decide", supervisorOneToken,
		map[string]any{"decision": "approved"})
	if code != http.StatusBadRequest {
		t.Errorf("decide bad id = %d; want 400", code)
	}
	code, _ = doJSON(t, server, http.MethodPost,
		"/v1/approvals/"+strconv.FormatInt(selfRequestID, 10)+"/decide", supervisorTwoToken,
		map[string]any{"decision": "maybe"})
	if code != http.StatusUnprocessableEntity {
		t.Errorf("decide invalid decision = %d; want 422", code)
	}
	code, _ = doJSON(t, server, http.MethodPost, "/v1/approvals/999999999/decide", supervisorOneToken,
		map[string]any{"decision": "approved"})
	if code != http.StatusNotFound {
		t.Errorf("decide missing request = %d; want 404", code)
	}
	code, _ = doJSON(t, server, http.MethodGet, "/v1/approvals/status", staffToken, nil)
	if code != http.StatusBadRequest {
		t.Errorf("status without params = %d; want 400", code)
	}
	code, _ = doJSON(t, server, http.MethodGet,
		"/v1/approvals/status?documentType=other_doc&documentId=1", staffToken, nil)
	if code != http.StatusUnprocessableEntity {
		t.Errorf("status invalid document type = %d; want 422", code)
	}
	code, _ = doJSON(t, server, http.MethodGet,
		"/v1/approvals/status?documentType=quotation_draft&documentId=999999999", staffToken, nil)
	if code != http.StatusNotFound {
		t.Errorf("status missing draft = %d; want 404", code)
	}
	code, _ = doJSON(t, server, http.MethodGet, "/v1/approvals/queue?includeDecided=maybe", staffToken, nil)
	if code != http.StatusBadRequest {
		t.Errorf("queue invalid includeDecided = %d; want 400", code)
	}

	orgB, betaToken, _ := provisionSecondAPIOrg(t, server, "PT Beta Approvals",
		"beta-approvals@example.com", "beta-password")
	if orgB == testOrgID(t, server.database) {
		t.Fatal("second organization reused the first organization id")
	}
	code, _ = doJSON(t, server, http.MethodGet, statusPathForDraft(draftID), betaToken, nil)
	if code != http.StatusNotFound {
		t.Errorf("cross-org status = %d; want 404", code)
	}
	code, betaQueue := doJSON(t, server, http.MethodGet, "/v1/approvals/queue?includeDecided=true", betaToken, nil)
	expectStatus(t, "beta queue", code, http.StatusOK)
	if rows := mapList(t, betaQueue, "requests"); len(rows) != 0 || bodyInt64(betaQueue, "pendingCount") != 0 {
		t.Errorf("beta queue = %v; want empty", betaQueue)
	}
	code, _ = doJSON(t, server, http.MethodPost,
		"/v1/approvals/"+strconv.FormatInt(requestID, 10)+"/decide", betaToken,
		map[string]any{"decision": "approved"})
	if code != http.StatusNotFound && code != http.StatusForbidden {
		t.Errorf("cross-org decide = %d; want 404/403", code)
	}
	code, _ = doJSON(t, server, http.MethodPost, "/v1/approvals/submit", betaToken,
		map[string]any{"documentType": "quotation_draft", "documentId": draftID})
	if code != http.StatusNotFound {
		t.Errorf("cross-org submit = %d; want 404", code)
	}
}

func statusPathForDraft(draftID int64) string {
	return "/v1/approvals/status?documentType=quotation_draft&documentId=" + strconv.FormatInt(draftID, 10)
}

func TestApprovalDraftPayloadMatchingSubItems(t *testing.T) {
	input := backend.QuotationInput{
		Subject:         "Package",
		RecipientName:   "Buyer",
		Note:            "Delivery note",
		TaxZone:         "FTZ",
		TaxType:         "Goods",
		Incoterm:        "DAP",
		Validity:        30,
		PaymentTerm:     45,
		LeadTimeYears:   1,
		LeadTimeMonths:  2,
		LeadTimeWeeks:   3,
		LeadTimeDays:    4,
		DiscountPercent: 0,
		CustomerID:      2,
		Items: []backend.QuotationItemInput{
			{
				Description:   "Panel",
				Qty:           1,
				UoM:           "Lot",
				UnitPrice:     0,
				ShowSubPrices: true,
				SubItems: []backend.QuotationSubItemInput{
					{
						Description:     "Enclosure",
						Qty:             2,
						UoM:             "Pc",
						UnitCost:        3500000,
						MarginEnabled:   true,
						MarginPercent:   20,
						DiscountEnabled: true,
						DiscountPercent: 10,
						SubSubItems:     []backend.QuotationSubSubItemInput{{Description: "Powder coated"}},
					},
					{
						Description: "Wiring",
						Qty:         1,
						UoM:         "LS",
						UnitCost:    1200000,
					},
				},
			},
			{
				Description:     "Desc\n- Bullet",
				Qty:             2,
				UoM:             "Lot",
				UnitPrice:       1000,
				DiscountEnabled: true,
				DiscountPercent: 5,
			},
		},
	}
	payload := map[string]any{
		"customerId": 2,
		"details": map[string]any{
			"subject":         "Package",
			"recipientName":   "Buyer",
			"validity":        30,
			"paymentTerm":     45,
			"leadTimeYears":   1,
			"leadTimeMonths":  2,
			"leadTimeWeeks":   3,
			"leadTimeDays":    4,
			"discountPercent": 0,
			"incoterm":        "DAP",
			"taxZone":         "FTZ",
			"taxType":         "Goods",
			"serviceCategory": "",
			"note":            "Delivery note",
		},
		"items": []map[string]any{
			{
				"description": "Panel",
				"bullets":     []string{},
				"qty":         "1",
				"uom":         "Lot",
				"unitPrice":   "0",
				"subItems": []map[string]any{
					{
						"description":     "Enclosure",
						"qty":             "2",
						"uom":             "Pc",
						"unitCost":        "3500000",
						"marginEnabled":   true,
						"marginPercent":   "20",
						"discountEnabled": true,
						"discountPercent": "10",
						"bullets":         []string{"Powder coated"},
					},
					{
						"description": "Wiring",
						"qty":         "1",
						"uom":         "LS",
						"unitCost":    "1200000",
						"bullets":     []string{},
					},
				},
				"showSubPrices": true,
			},
			{
				"description":     "Desc",
				"bullets":         []string{"Bullet"},
				"qty":             "2",
				"uom":             "Lot",
				"unitPrice":       "1000",
				"marginEnabled":   false,
				"marginPercent":   "0",
				"discountEnabled": true,
				"discountPercent": "5",
				"subItems":        []map[string]any{},
				"showSubPrices":   false,
			},
		},
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		t.Fatalf("marshal draft payload: %v", err)
	}
	if !draftPayloadMatchesQuotationInput(encoded, input) {
		t.Fatal("matching sub-item draft did not match its input")
	}
	payload["details"].(map[string]any)["note"] = "Changed note"
	changed, _ := json.Marshal(payload)
	if draftPayloadMatchesQuotationInput(changed, input) {
		t.Error("draft with changed details matched")
	}
	payload["details"].(map[string]any)["note"] = "Delivery note"
	sub := payload["items"].([]map[string]any)[0]["subItems"].([]map[string]any)[0]
	sub["bullets"] = []string{"Different coating"}
	changedSub, _ := json.Marshal(payload)
	if draftPayloadMatchesQuotationInput(changedSub, input) {
		t.Error("draft with changed sub-item detail matched")
	}

	sub["bullets"] = []string{"Powder coated"}
	input.Items[0].No = 1
	input.Items[1].No = 2
	input.Items[0].SubItems[0].No = 1
	input.Items[0].SubItems[1].No = 2
	if !draftPayloadMatchesQuotationInput(encoded, input) {
		t.Error("draft without numbers did not match the same assigned numbers")
	}
	payloadItem := payload["items"].([]map[string]any)[0]
	payloadItem["no"] = 1
	payload["items"].([]map[string]any)[1]["no"] = 2
	payloadSub := payloadItem["subItems"].([]map[string]any)[0]
	payloadSub["no"] = 1
	payloadItem["subItems"].([]map[string]any)[1]["no"] = 2
	numbered, _ := json.Marshal(payload)
	if !draftPayloadMatchesQuotationInput(numbered, input) {
		t.Error("numbered draft did not match the same numbered input")
	}
	payloadItem["no"] = 3
	changedItemNo, _ := json.Marshal(payload)
	if draftPayloadMatchesQuotationInput(changedItemNo, input) {
		t.Error("draft with changed item number matched")
	}
	payloadItem["no"] = 1
	payloadSub["no"] = 3
	changedSubNo, _ := json.Marshal(payload)
	if draftPayloadMatchesQuotationInput(changedSubNo, input) {
		t.Error("draft with changed sub-item number matched")
	}
	payloadSub["no"] = 1
	payloadItem["uom"] = "Pc"
	changedSubUoM, _ := json.Marshal(payload)
	if draftPayloadMatchesQuotationInput(changedSubUoM, input) {
		t.Error("draft with changed bundled uom matched")
	}
}

func TestApprovalPurchaseOrderCorrectionGate(t *testing.T) {
	const identity = "vera_api_approval_po_correction_gate"
	server, adminToken := testQuotationServer(t, identity)
	seedRoleUser(t, server, "approval-po-corr-staff@example.com", "Approval PO Correction Staff", "staff-password", "staff")
	seedRoleUser(t, server, "approval-po-corr-supervisor@example.com", "Approval PO Correction Supervisor", "supervisor-password", "supervisor")
	staffToken := doLogin(t, server, "approval-po-corr-staff@example.com", "staff-password")
	supervisorToken := doLogin(t, server, "approval-po-corr-supervisor@example.com", "supervisor-password")

	quotationID, _ := exportForSelector(t, server, adminToken, quotationInput())
	saved := savedPOOverAPI(t, server, adminToken, quotationID)
	path := "/v1/purchase-orders/" + strconv.FormatInt(saved.ID, 10)

	approvalSetRequired(t, server, adminToken, true)
	code, body := doJSON(t, server, http.MethodPost, path+"/correction", staffToken,
		correctionBody(saved, "Staff correction while approvals are on"))
	if code != http.StatusConflict || body["code"] != "approval_required" {
		t.Fatalf("staff correction with approvals on = %d %v; want 409 approval_required", code, body)
	}
	code, response := doJSON(t, server, http.MethodGet, path, adminToken, nil)
	if code != http.StatusOK {
		t.Fatalf("reopen after refused correction = %d (%v); want 200", code, response)
	}
	if unchanged := decodePurchaseOrder(t, response); unchanged.Version != saved.Version {
		t.Errorf("refused staff correction changed version to %d; want %d", unchanged.Version, saved.Version)
	}

	code, response = doJSON(t, server, http.MethodPost, path+"/correction", supervisorToken,
		correctionBody(saved, "Supervisor correction"))
	if code != http.StatusOK {
		t.Fatalf("supervisor correction = %d (%v); want 200", code, response)
	}
	supervised := decodePurchaseOrder(t, response)

	code, response = doJSON(t, server, http.MethodPost, path+"/correction", adminToken,
		correctionBody(supervised, "Admin correction"))
	if code != http.StatusOK {
		t.Fatalf("admin correction = %d (%v); want 200", code, response)
	}
	corrected := decodePurchaseOrder(t, response)

	approvalSetRequired(t, server, adminToken, false)
	code, response = doJSON(t, server, http.MethodPost, path+"/correction", staffToken,
		correctionBody(corrected, "Staff correction with approvals off"))
	if code != http.StatusOK {
		t.Fatalf("staff correction with approvals off = %d (%v); want 200", code, response)
	}
}

func approvalBundledQuotationInput() map[string]any {
	return map[string]any{
		"Items": []map[string]any{
			{
				"No":            1,
				"Description":   "Panel",
				"Qty":           1,
				"UoM":           "Lot",
				"UnitPrice":     0,
				"ShowSubPrices": true,
				"SubItems": []map[string]any{
					{
						"No":          1,
						"Description": "Enclosure",
						"Qty":         2,
						"UoM":         "Pc",
						"UnitCost":    3500000,
					},
					{
						"No":          2,
						"Description": "Wiring",
						"Qty":         1,
						"UoM":         "LS",
						"UnitCost":    1200000,
					},
				},
			},
			{
				"No":          2,
				"Description": "Plain item",
				"Qty":         1,
				"UoM":         "Lot",
				"UnitPrice":   50000,
			},
		},
		"Subject":         "Bundled quotation",
		"RecipientName":   "Test Recipient",
		"DiscountPercent": 0,
		"TaxZone":         "FTZ",
		"Validity":        30,
		"PaymentTerm":     30,
		"LeadTimeDays":    10,
		"CustomerID":      2,
		"Incoterm":        "EXW",
	}
}

func approvalBundledQuotationPayload() map[string]any {
	return map[string]any{
		"customerId": 2,
		"details": map[string]any{
			"subject":         "Bundled quotation",
			"recipientName":   "Test Recipient",
			"validity":        30,
			"paymentTerm":     30,
			"leadTimeYears":   0,
			"leadTimeMonths":  0,
			"leadTimeWeeks":   0,
			"leadTimeDays":    10,
			"discountPercent": 0,
			"incoterm":        "EXW",
			"taxZone":         "FTZ",
			"taxType":         "Goods",
			"serviceCategory": "",
			"note":            "",
		},
		"items": []map[string]any{
			{
				"no":              1,
				"description":     "Panel",
				"bullets":         []string{},
				"qty":             "1",
				"uom":             "Lot",
				"unitPrice":       "0",
				"marginEnabled":   false,
				"marginPercent":   "0",
				"discountEnabled": false,
				"discountPercent": "0",
				"showSubPrices":   true,
				"subItems": []map[string]any{
					{
						"no":              1,
						"description":     "Enclosure",
						"qty":             "2",
						"uom":             "Pc",
						"unitCost":        "3500000",
						"marginEnabled":   false,
						"marginPercent":   "0",
						"discountEnabled": false,
						"discountPercent": "0",
						"bullets":         []string{},
					},
					{
						"no":              2,
						"description":     "Wiring",
						"qty":             "1",
						"uom":             "LS",
						"unitCost":        "1200000",
						"marginEnabled":   false,
						"marginPercent":   "0",
						"discountEnabled": false,
						"discountPercent": "0",
						"bullets":         []string{},
					},
				},
			},
			{
				"no":              2,
				"description":     "Plain item",
				"bullets":         []string{},
				"qty":             "1",
				"uom":             "Lot",
				"unitPrice":       "50000",
				"marginEnabled":   false,
				"marginPercent":   "0",
				"discountEnabled": false,
				"discountPercent": "0",
				"subItems":        []map[string]any{},
				"showSubPrices":   false,
			},
		},
	}
}

func TestApprovalQuotationExportNumberAndBundledUoMStaleness(t *testing.T) {
	const identity = "vera_api_approval_payload_numbers"
	server, adminToken := testQuotationServer(t, identity)
	staffID := seedRoleUser(t, server, "approval-payload-staff@example.com", "Approval Payload Staff", "staff-password", "staff")
	supervisorID := seedRoleUser(t, server, "approval-payload-supervisor@example.com", "Approval Payload Supervisor", "supervisor-password", "supervisor")
	staffToken := doLogin(t, server, "approval-payload-staff@example.com", "staff-password")
	supervisorToken := doLogin(t, server, "approval-payload-supervisor@example.com", "supervisor-password")

	team := createTeamHTTP(t, server, adminToken, "Payload Approval Team")
	teamID := bodyInt64(team, "id")
	approvalAddMember(t, server, adminToken, teamID, staffID, "member")
	approvalAddMember(t, server, adminToken, teamID, supervisorID, "supervisor")
	approvalSetRequired(t, server, adminToken, true)

	draftID := saveDraft(t, server, staffToken, map[string]any{
		"label":        "Bundled approval draft",
		"subject":      "Bundled quotation",
		"customerName": "PT. Infineon Technologies Batam",
		"itemCount":    2,
		"payload":      approvalBundledQuotationPayload(),
	})
	code, submitted := doJSON(t, server, http.MethodPost, "/v1/approvals/submit", staffToken, map[string]any{
		"documentType": "quotation_draft",
		"documentId":   draftID,
	})
	if code != http.StatusCreated {
		t.Fatalf("submit bundled draft = %d (%v); want 201", code, submitted)
	}
	requestID := bodyInt64(submitted, "id")
	code, approved := doJSON(t, server, http.MethodPost,
		"/v1/approvals/"+strconv.FormatInt(requestID, 10)+"/decide", supervisorToken,
		map[string]any{"decision": "approved", "feedback": "ok"})
	if code != http.StatusOK {
		t.Fatalf("approve bundled draft = %d (%v); want 200", code, approved)
	}

	itemNoInput := approvalBundledQuotationInput()
	itemNoInput["Items"].([]map[string]any)[0]["No"] = 3
	code, body := doJSON(t, server, http.MethodPost, "/v1/quotations/export", staffToken,
		approvalQuotationExportBody(itemNoInput, draftID))
	if code != http.StatusConflict || body["code"] != "approval_stale" {
		t.Fatalf("changed item number export = %d %v; want 409 approval_stale", code, body)
	}

	subNoInput := approvalBundledQuotationInput()
	subNoInput["Items"].([]map[string]any)[0]["SubItems"].([]map[string]any)[0]["No"] = 3
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", staffToken,
		approvalQuotationExportBody(subNoInput, draftID))
	if code != http.StatusConflict || body["code"] != "approval_stale" {
		t.Fatalf("changed sub-item number export = %d %v; want 409 approval_stale", code, body)
	}

	uoMInput := approvalBundledQuotationInput()
	uoMInput["Items"].([]map[string]any)[0]["UoM"] = "Pc"
	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", staffToken,
		approvalQuotationExportBody(uoMInput, draftID))
	if code != http.StatusConflict || body["code"] != "approval_stale" {
		t.Fatalf("changed bundled uom export = %d %v; want 409 approval_stale", code, body)
	}

	code, body = doJSON(t, server, http.MethodPost, "/v1/quotations/export", staffToken,
		approvalQuotationExportBody(approvalBundledQuotationInput(), draftID))
	if code != http.StatusCreated {
		t.Fatalf("matching bundled export = %d (%v); want 201", code, body)
	}
}
