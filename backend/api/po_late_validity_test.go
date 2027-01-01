package api

import (
	"net/http"
	"strconv"
	"testing"
	"time"
)

func TestPurchaseOrderLateValidityUpdateCorrectionRepairOverHTTP(t *testing.T) {
	const identity = "vera_api_po_057_override"
	server, token := testQuotationServer(t, identity)
	quotationID, _ := exportForSelector(t, server, token, quotationInput())
	code, body := createPODraft(t, server, token, quotationID, 0, map[string]any{
		"receivedDate": "2026-03-31",
	})
	if code != http.StatusCreated {
		t.Fatalf("create boundary draft = %d (%v); want 201", code, body)
	}
	draft := decodePurchaseOrder(t, body)
	path := "/v1/purchase-orders/" + strconv.FormatInt(draft.ID, 10)
	setPOSourceRevisionIssue(t, identity, quotationID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 30)
	lateUpdate := draftUpdateBody(draft)
	lateUpdate["receivedDate"] = "2026-04-01"
	lateUpdate["poNumber"] = "PO-LATE-HTTP"
	code, body = doJSON(t, server, http.MethodPut, path, token, lateUpdate)
	if code != http.StatusConflict || body["code"] != "quotation_expired" ||
		body["validUntil"] != "2026-03-31" || body["daysPastValidity"] != float64(1) {
		t.Fatalf("late draft update = %d (%v); want 409 quotation_expired 2026-03-31 +1", code, body)
	}
	acceptedUpdate := draftUpdateBody(draft)
	acceptedUpdate["receivedDate"] = "2026-04-01"
	acceptedUpdate["poNumber"] = "PO-LATE-HTTP"
	acceptedUpdate["acceptPastValidity"] = true
	acceptedUpdate["lateValidityNote"] = "Customer sent PO late"
	code, body = doJSON(t, server, http.MethodPut, path, token, acceptedUpdate)
	if code != http.StatusOK {
		t.Fatalf("accepted draft update = %d (%v); want 200", code, body)
	}
	acceptedDraft := decodePurchaseOrder(t, body)
	if acceptedDraft.Version != draft.Version+1 ||
		acceptedDraft.LateValidityDaysPast == nil || *acceptedDraft.LateValidityDaysPast != 1 ||
		acceptedDraft.LateValidityAcceptedAt == nil || acceptedDraft.LateValidityAcceptedBy == nil ||
		acceptedDraft.LateValidityNote != "Customer sent PO late" ||
		acceptedDraft.LateValidityReceivedDate == nil || *acceptedDraft.LateValidityReceivedDate != "2026-04-01" ||
		acceptedDraft.LateValidityValidUntil == nil || *acceptedDraft.LateValidityValidUntil != "2026-03-31" {
		t.Fatalf("accepted draft update = %+v; want persisted late evidence", acceptedDraft)
	}
	clearUpdate := draftUpdateBody(acceptedDraft)
	clearUpdate["receivedDate"] = "2026-03-31"
	code, body = doJSON(t, server, http.MethodPut, path, token, clearUpdate)
	if code != http.StatusOK {
		t.Fatalf("clearing draft update = %d (%v); want 200", code, body)
	}
	clearedDraft := decodePurchaseOrder(t, body)
	if clearedDraft.LateValidityAcceptedAt != nil || clearedDraft.LateValidityAcceptedBy != nil ||
		clearedDraft.LateValidityDaysPast != nil || clearedDraft.LateValidityNote != "" ||
		clearedDraft.LateValidityReceivedDate != nil || clearedDraft.LateValidityValidUntil != nil {
		t.Fatalf("clearing draft update left late fields: %+v", clearedDraft)
	}

	correctionQuotationID, _ := exportForSelector(t, server, token, quotationInput())
	code, body = createPODraft(t, server, token, correctionQuotationID, 0, map[string]any{
		"receivedDate": "2026-03-31",
	})
	if code != http.StatusCreated {
		t.Fatalf("create correction draft = %d (%v); want 201", code, body)
	}
	correctionDraft := decodePurchaseOrder(t, body)
	correctionPath := "/v1/purchase-orders/" + strconv.FormatInt(correctionDraft.ID, 10)
	code, body = doJSON(t, server, http.MethodPost, correctionPath+"/finalize", token,
		finalizeBody(correctionDraft, "PO-CORRECT-LATE"))
	if code != http.StatusOK {
		t.Fatalf("finalize correction base = %d (%v); want 200", code, body)
	}
	correctionSaved := decodePurchaseOrder(t, body)
	setPOSourceRevisionIssue(t, identity, correctionQuotationID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 30)
	lateCorrection := correctionBody(correctionSaved, "Late received date correction")
	lateCorrection["receivedDate"] = "2026-04-01"
	code, body = doJSON(t, server, http.MethodPost, correctionPath+"/correction", token, lateCorrection)
	if code != http.StatusConflict || body["code"] != "quotation_expired" ||
		body["validUntil"] != "2026-03-31" || body["daysPastValidity"] != float64(1) {
		t.Fatalf("late correction = %d (%v); want 409 quotation_expired 2026-03-31 +1", code, body)
	}
	acceptedCorrection := correctionBody(correctionSaved, "Late received date correction")
	acceptedCorrection["receivedDate"] = "2026-04-01"
	acceptedCorrection["acceptPastValidity"] = true
	acceptedCorrection["lateValidityNote"] = "Correction accepted late"
	code, body = doJSON(t, server, http.MethodPost, correctionPath+"/correction", token, acceptedCorrection)
	if code != http.StatusOK {
		t.Fatalf("accepted correction = %d (%v); want 200", code, body)
	}
	correctedSaved := decodePurchaseOrder(t, body)
	if correctedSaved.LateValidityDaysPast == nil || *correctedSaved.LateValidityDaysPast != 1 ||
		correctedSaved.LateValidityNote != "Correction accepted late" {
		t.Fatalf("accepted correction late fields = %+v; want persisted evidence", correctedSaved)
	}
	clearCorrection := correctionBody(correctedSaved, "Back within validity")
	clearCorrection["receivedDate"] = "2026-03-31"
	code, body = doJSON(t, server, http.MethodPost, correctionPath+"/correction", token, clearCorrection)
	if code != http.StatusOK {
		t.Fatalf("clearing correction = %d (%v); want 200", code, body)
	}
	clearedCorrection := decodePurchaseOrder(t, body)
	if clearedCorrection.LateValidityAcceptedAt != nil || clearedCorrection.LateValidityDaysPast != nil ||
		clearedCorrection.LateValidityNote != "" || clearedCorrection.LateValidityReceivedDate != nil {
		t.Fatalf("clearing correction left late fields: %+v", clearedCorrection)
	}

	originalID, _ := exportForSelector(t, server, token, quotationInput())
	setPOSourceRevisionIssue(t, identity, originalID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 60)
	code, body = createPODraft(t, server, token, originalID, 0, map[string]any{
		"receivedDate": "2026-04-01",
	})
	if code != http.StatusCreated {
		t.Fatalf("create repair base draft = %d (%v); want 201", code, body)
	}
	repairDraft := decodePurchaseOrder(t, body)
	repairPath := "/v1/purchase-orders/" + strconv.FormatInt(repairDraft.ID, 10)
	code, body = doJSON(t, server, http.MethodPost, repairPath+"/finalize", token,
		finalizeBody(repairDraft, "PO-REPAIR-LATE"))
	if code != http.StatusOK {
		t.Fatalf("finalize repair base = %d (%v); want 200", code, body)
	}
	repairSaved := decodePurchaseOrder(t, body)
	targetID, _ := exportForSelector(t, server, token, quotationInput())
	setPOSourceRevisionIssue(t, identity, targetID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 30)
	code, body = doJSON(t, server, http.MethodPost, repairPath+"/source-repair/review", token,
		reviewBody(targetID, 0))
	if code != http.StatusOK || body["pastValidity"] != true ||
		body["validUntil"] != "2026-03-31" || body["daysPastValidity"] != float64(1) {
		t.Fatalf("repair review expired target = %d (%v); want 200 warning 2026-03-31 +1", code, body)
	}
	lateRepair := repairBody(repairSaved, targetID, 0, "move to expired target")
	lateRepair["receivedDate"] = "2026-04-01"
	code, body = doJSON(t, server, http.MethodPost, repairPath+"/source-repair", token, lateRepair)
	if code != http.StatusConflict || body["code"] != "quotation_expired" ||
		body["validUntil"] != "2026-03-31" || body["daysPastValidity"] != float64(1) {
		t.Fatalf("late repair = %d (%v); want 409 quotation_expired 2026-03-31 +1", code, body)
	}
	acceptRepair := repairBody(repairSaved, targetID, 0, "move to expired target")
	acceptRepair["receivedDate"] = "2026-04-01"
	acceptRepair["acceptPastValidity"] = true
	acceptRepair["lateValidityNote"] = "Admin accepted late repair"
	code, body = doJSON(t, server, http.MethodPost, repairPath+"/source-repair", token, acceptRepair)
	if code != http.StatusOK {
		t.Fatalf("accepted repair = %d (%v); want 200", code, body)
	}
	repaired := decodePurchaseOrder(t, body)
	if repaired.LateValidityDaysPast == nil || *repaired.LateValidityDaysPast != 1 ||
		repaired.LateValidityNote != "Admin accepted late repair" {
		t.Fatalf("accepted repair late fields = %+v; want persisted evidence", repaired)
	}
	validTargetID, _ := exportForSelector(t, server, token, quotationInput())
	setPOSourceRevisionIssue(t, identity, validTargetID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 60)
	clearRepair := repairBody(repaired, validTargetID, 0, "move to valid target")
	clearRepair["receivedDate"] = "2026-04-01"
	code, body = doJSON(t, server, http.MethodPost, repairPath+"/source-repair", token, clearRepair)
	if code != http.StatusOK {
		t.Fatalf("clearing repair = %d (%v); want 200", code, body)
	}
	clearedRepair := decodePurchaseOrder(t, body)
	if clearedRepair.LateValidityAcceptedAt != nil || clearedRepair.LateValidityDaysPast != nil ||
		clearedRepair.LateValidityNote != "" || clearedRepair.LateValidityReceivedDate != nil {
		t.Fatalf("clearing repair left late fields: %+v", clearedRepair)
	}
}

func TestPurchaseOrderClosedWinsOverAcceptPastValidityOverHTTP(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_po_057_closed")
	quotationID, _ := exportForSelector(t, server, token, quotationInput())
	code, body := createPODraft(t, server, token, quotationID, 0, map[string]any{
		"receivedDate": "2026-03-31",
	})
	if code != http.StatusCreated {
		t.Fatalf("create draft before close = %d (%v); want 201", code, body)
	}
	draft := decodePurchaseOrder(t, body)
	code, body = doJSON(t, server, http.MethodPost,
		"/v1/quotations/"+strconv.FormatInt(quotationID, 10)+"/close", token,
		map[string]any{"reason": "customer cancelled the remainder"})
	if code != http.StatusOK {
		t.Fatalf("close quotation = %d (%v); want 200", code, body)
	}
	code, body = createPODraft(t, server, token, quotationID, 0, map[string]any{
		"receivedDate":       "2026-04-01",
		"acceptPastValidity": true,
	})
	if code != http.StatusConflict || body["code"] != "quotation_closed" {
		t.Fatalf("closed create with acceptance = %d (%v); want 409 quotation_closed", code, body)
	}
	if _, hasValidUntil := body["validUntil"]; hasValidUntil {
		t.Errorf("closed create 409 carried expired details: %v", body)
	}
	path := "/v1/purchase-orders/" + strconv.FormatInt(draft.ID, 10)
	finalize := finalizeBody(draft, "PO-CLOSED-ACCEPT")
	finalize["receivedDate"] = "2026-04-01"
	finalize["acceptPastValidity"] = true
	code, body = doJSON(t, server, http.MethodPost, path+"/finalize", token, finalize)
	if code != http.StatusConflict || body["code"] != "quotation_closed" {
		t.Fatalf("closed finalize with acceptance = %d (%v); want 409 quotation_closed", code, body)
	}
	if _, hasValidUntil := body["validUntil"]; hasValidUntil {
		t.Errorf("closed finalize 409 carried expired details: %v", body)
	}
}
