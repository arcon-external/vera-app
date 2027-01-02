package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
)

func approvalTestUser(t *testing.T, database *Store, ctx context.Context, email, name, role string) AuthUser {
	t.Helper()
	user, err := database.CreateUser(ctx, email, name, "hash", role)
	if err != nil {
		t.Fatalf("create approval user %s: %v", email, err)
	}
	return user
}

func approvalAddMember(t *testing.T, database *Store, ctx context.Context, teamID, userID int64, role string) {
	t.Helper()
	if _, err := database.SetTeamMember(ctx, teamID, userID, role); err != nil {
		t.Fatalf("add team member %d to team %d: %v", userID, teamID, err)
	}
}

func approvalCreateDraft(t *testing.T, database *Store, ctx context.Context, userID int64, label, payload string) Draft {
	t.Helper()
	draft, err := database.CreateDraft(ctx, userID, label, "Subject "+label, "Customer "+label,
		nil, 1, "IDR", json.RawMessage(payload))
	if err != nil {
		t.Fatalf("create approval quotation draft %q: %v", label, err)
	}
	return draft
}

func approvalFindRequest(t *testing.T, requests []ApprovalRequest, id int64) ApprovalRequest {
	t.Helper()
	for _, request := range requests {
		if request.ID == id {
			return request
		}
	}
	t.Fatalf("approval request %d was not found in %d rows", id, len(requests))
	return ApprovalRequest{}
}

func approvalSeedDraftApproval(
	t *testing.T,
	database *Store,
	ctx context.Context,
	tag string,
) ApprovalRequest {
	t.Helper()
	staff := approvalTestUser(t, database, ctx,
		fmt.Sprintf("approval-%s-staff@example.com", tag), "Staff "+tag, "staff")
	supervisor := approvalTestUser(t, database, ctx,
		fmt.Sprintf("approval-%s-supervisor@example.com", tag), "Supervisor "+tag, "supervisor")
	team, err := database.CreateTeam(ctx, "Approval Team "+tag)
	if err != nil {
		t.Fatalf("create team %s: %v", tag, err)
	}
	approvalAddMember(t, database, ctx, team.ID, staff.ID, "member")
	approvalAddMember(t, database, ctx, team.ID, supervisor.ID, "supervisor")
	draft := approvalCreateDraft(t, database, ctx, staff.ID,
		"Draft "+tag, fmt.Sprintf(`{"tag":"%s","version":1}`, tag))
	request, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocQuotationDraft, draft.ID, nil)
	if err != nil {
		t.Fatalf("submit approval %s: %v", tag, err)
	}
	approved, err := database.DecideApprovalRequest(ctx, request.ID, supervisor.ID,
		ApprovalStatusApproved, "Approved "+tag)
	if err != nil {
		t.Fatalf("approve request %s: %v", tag, err)
	}
	return approved
}

func TestApprovalCompanyProfileFlag(t *testing.T) {
	database := openTestSchema(t, "vera_approval_profile_flag")
	ctx := testOrgCtx(t, database)

	profile, err := database.GetCompanyProfile(ctx)
	if err != nil {
		t.Fatalf("get company profile: %v", err)
	}
	if profile.ApprovalRequired {
		t.Fatal("fresh company profile has approval_required = true; want false")
	}
	updated, err := database.SetCompanyApprovalRequired(ctx, true)
	if err != nil {
		t.Fatalf("enable approval required: %v", err)
	}
	if !updated.ApprovalRequired {
		t.Error("SetCompanyApprovalRequired(true) returned approval_required = false")
	}
	stored, err := database.GetCompanyProfile(ctx)
	if err != nil {
		t.Fatalf("reload company profile: %v", err)
	}
	if !stored.ApprovalRequired {
		t.Error("stored approval_required = false after enabling")
	}
	general, err := database.UpdateCompanyGeneral(ctx, CompanyProfile{
		LegalName: "PT Approval Preserve",
		Currency:  "IDR",
	})
	if err != nil {
		t.Fatalf("update company general: %v", err)
	}
	if !general.ApprovalRequired {
		t.Error("UpdateCompanyGeneral cleared approval_required")
	}
	whole, err := database.UpdateCompanyProfile(ctx, CompanyProfile{
		LegalName: "PT Approval Preserve Whole",
		Currency:  "IDR",
	})
	if err != nil {
		t.Fatalf("update company profile: %v", err)
	}
	if !whole.ApprovalRequired {
		t.Error("UpdateCompanyProfile cleared approval_required")
	}
	disabled, err := database.SetCompanyApprovalRequired(ctx, false)
	if err != nil {
		t.Fatalf("disable approval required: %v", err)
	}
	if disabled.ApprovalRequired {
		t.Error("SetCompanyApprovalRequired(false) returned approval_required = true")
	}
}

func TestApprovalCanonicalJSONHash(t *testing.T) {
	first, err := HashCanonicalJSON(json.RawMessage(`{"b":2,"a":{"z":1,"y":[3,{"q":true,"p":null}]}}`))
	if err != nil {
		t.Fatalf("hash first json: %v", err)
	}
	second, err := HashCanonicalJSON(json.RawMessage(`{ "a" : { "y" : [3, { "p": null, "q": true }], "z": 1 }, "b": 2 }`))
	if err != nil {
		t.Fatalf("hash second json: %v", err)
	}
	if first != second {
		t.Errorf("canonical hashes differ: %s vs %s", first, second)
	}
	if len(first) != 64 || strings.Trim(first, "0123456789abcdef") != "" {
		t.Errorf("hash %q is not a lowercase 64-character hex string", first)
	}
	changed, err := HashCanonicalJSON(json.RawMessage(`{"b":2,"a":{"z":1,"y":[3,{"q":true,"p":false}]}}`))
	if err != nil {
		t.Fatalf("hash changed json: %v", err)
	}
	if changed == first {
		t.Error("hash did not change when a nested value changed")
	}
	reordered, err := HashCanonicalJSON(json.RawMessage(`{"a":[1,2]}`))
	if err != nil {
		t.Fatalf("hash ordered array: %v", err)
	}
	reorderedAgain, err := HashCanonicalJSON(json.RawMessage(`{"a":[2,1]}`))
	if err != nil {
		t.Fatalf("hash reordered array: %v", err)
	}
	if reordered == reorderedAgain {
		t.Error("hash did not change when an array order changed")
	}
	if _, err := HashCanonicalJSON(json.RawMessage(`{"a":`)); err == nil {
		t.Error("invalid JSON hashed without error")
	}
}

func TestApprovalCanonicalJSONRejectsTrailingData(t *testing.T) {
	for _, raw := range []string{`{"a":1}`, `{"a":1}   `} {
		if _, err := HashCanonicalJSON(json.RawMessage(raw)); err != nil {
			t.Errorf("hash valid JSON %q: %v", raw, err)
		}
	}
	for _, raw := range []string{
		`{"a":1}garbage`,
		`{"a":1}{"b":2}`,
		`{"a":1} 1`,
		`{"a":1},`,
	} {
		if _, err := HashCanonicalJSON(json.RawMessage(raw)); err == nil {
			t.Errorf("hash JSON with trailing data %q succeeded; want error", raw)
		}
	}
}

func TestApprovalPurchaseOrderHashTracksCommercialEdits(t *testing.T) {
	database := openTestSchema(t, "vera_approval_po_hash")
	ctx := poContext(t, database)
	staff := poTestUser(t, database)
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Hash Buyer", "Hash")
	draft := createFinalizeDraft(t, database, ctx, staff, quotation)

	first := HashPurchaseOrder(draft)
	if second := HashPurchaseOrder(draft); first != second || first == "" {
		t.Fatalf("stable hash = %q / %q; want equal non-empty", first, second)
	}
	edit := draftUpdate(draft, staff, draft.Items, nil)
	edit.PONumber = "PO-HASH-1"
	edited, err := updateDraft(t, database, ctx, edit)
	if err != nil {
		t.Fatalf("edit PO number: %v", err)
	}
	if next := HashPurchaseOrder(edited); next == first {
		t.Error("PO hash did not change after editing the PO number")
	}
	items := append([]PurchaseOrderItem(nil), edited.Items...)
	items[0].Description = items[0].Description + " revised"
	itemEdit := draftUpdate(edited, staff, items, nil)
	itemEdit.PONumber = edited.PONumber
	itemEdited, err := updateDraft(t, database, ctx, itemEdit)
	if err != nil {
		t.Fatalf("edit PO line: %v", err)
	}
	if HashPurchaseOrder(itemEdited) == HashPurchaseOrder(edited) {
		t.Error("PO hash did not change after editing a line")
	}
}

func TestApprovalDisabledAllowsStaffFinalize(t *testing.T) {
	database := openTestSchema(t, "vera_approval_disabled")
	ctx := poContext(t, database)
	staff := poTestUser(t, database)
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Approval Off", "Approval off")
	draft := createFinalizeDraft(t, database, ctx, staff, quotation)

	saved, err := database.FinalizePurchaseOrder(ctx, finalizeInput(draft, staff, "PO-OFF-1"))
	if err != nil {
		t.Fatalf("finalize with approval disabled: %v", err)
	}
	if saved.State != PurchaseOrderStateSaved {
		t.Errorf("saved state = %q; want saved", saved.State)
	}
	status, err := database.GetDocumentApprovalStatus(ctx, staff.ID, ApprovalDocPurchaseOrder, draft.ID)
	if err != nil {
		t.Fatalf("document approval status: %v", err)
	}
	if status.ApprovalRequired || status.EffectiveStatus != "none" || status.Latest != nil ||
		status.CurrentContentHash == "" {
		t.Errorf("approval status = %+v; want disabled none with hash and no latest", status)
	}
	queue, err := database.ListApprovalQueue(ctx, staff.ID, true)
	if err != nil {
		t.Fatalf("list approval queue: %v", err)
	}
	if queue == nil || len(queue) != 0 {
		t.Errorf("approval queue = %#v; want non-nil empty", queue)
	}
	mine, err := database.ListMyApprovalRequests(ctx, staff.ID, 0)
	if err != nil {
		t.Fatalf("list my approvals: %v", err)
	}
	if mine == nil || len(mine) != 0 {
		t.Errorf("my approvals = %#v; want non-nil empty", mine)
	}
}

func TestApprovalRequiredPurchaseOrderLifecycle(t *testing.T) {
	database := openTestSchema(t, "vera_approval_po_lifecycle")
	ctx := poContext(t, database)
	if _, err := database.SetCompanyApprovalRequired(ctx, true); err != nil {
		t.Fatalf("enable approval required: %v", err)
	}
	staff := approvalTestUser(t, database, ctx, "lifecycle-staff@example.com", "Lifecycle Staff", "staff")
	supervisor1 := approvalTestUser(t, database, ctx, "lifecycle-sup1@example.com", "Lifecycle Supervisor One", "supervisor")
	supervisor2 := approvalTestUser(t, database, ctx, "lifecycle-sup2@example.com", "Lifecycle Supervisor Two", "supervisor")
	outsider := approvalTestUser(t, database, ctx, "lifecycle-outsider@example.com", "Lifecycle Outsider", "staff")
	loneSupervisor := approvalTestUser(t, database, ctx, "lifecycle-lone-sup@example.com", "Lifecycle Lone Supervisor", "supervisor")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Lifecycle Buyer", "Lifecycle")
	draft := createFinalizeDraft(t, database, ctx, staff, quotation)

	if _, err := database.FinalizePurchaseOrder(ctx, finalizeInput(draft, staff, "PO-FLOW")); !errors.Is(err, ErrApprovalRequired) {
		t.Fatalf("finalize without request = %v; want ErrApprovalRequired", err)
	}
	if _, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, draft.ID, nil); !errors.Is(err, ErrApprovalNoSupervisor) {
		t.Fatalf("submit without team = %v; want ErrApprovalNoSupervisor", err)
	}
	team, err := database.CreateTeam(ctx, "Lifecycle Ops")
	if err != nil {
		t.Fatalf("create ops team: %v", err)
	}
	approvalAddMember(t, database, ctx, team.ID, staff.ID, "member")
	approvalAddMember(t, database, ctx, team.ID, supervisor1.ID, "supervisor")
	approvalAddMember(t, database, ctx, team.ID, supervisor2.ID, "supervisor")
	unsupervisedTeam, err := database.CreateTeam(ctx, "Lifecycle Unsupervised")
	if err != nil {
		t.Fatalf("create unsupervised team: %v", err)
	}
	approvalAddMember(t, database, ctx, unsupervisedTeam.ID, staff.ID, "member")
	if _, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, draft.ID, &unsupervisedTeam.ID); !errors.Is(err, ErrApprovalNoSupervisor) {
		t.Fatalf("submit with unsupervised team = %v; want ErrApprovalNoSupervisor", err)
	}

	request, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, draft.ID, nil)
	if err != nil {
		t.Fatalf("submit approval request: %v", err)
	}
	if request.Status != ApprovalStatusPending || request.TeamID == nil || *request.TeamID != team.ID ||
		request.TeamName != team.Name || request.DocumentType != ApprovalDocPurchaseOrder ||
		request.DocumentID != draft.ID || request.DocumentLabel == "" ||
		request.ContentHash != HashPurchaseOrder(draft) ||
		request.SubmittedBy != staff.ID || request.SubmitterEmail != staff.Email ||
		request.SubmitterName != staff.DisplayName || request.SubmittedAt.IsZero() {
		t.Fatalf("submitted approval request = %+v", request)
	}
	if request.Reviews == nil || len(request.Reviews) != 0 {
		t.Errorf("submitted reviews = %#v; want non-nil empty", request.Reviews)
	}
	queue1, err := database.ListApprovalQueue(ctx, supervisor1.ID, false)
	if err != nil {
		t.Fatalf("supervisor 1 queue: %v", err)
	}
	if len(queue1) != 1 || queue1[0].ID != request.ID || queue1[0].Reviews == nil || len(queue1[0].Reviews) != 0 {
		t.Fatalf("supervisor 1 queue = %+v; want the pending request with empty reviews", queue1)
	}
	queue2, err := database.ListApprovalQueue(ctx, supervisor2.ID, false)
	if err != nil || len(queue2) != 1 || queue2[0].ID != request.ID {
		t.Fatalf("supervisor 2 queue = %+v, %v; want the pending request", queue2, err)
	}
	outsiderQueue, err := database.ListApprovalQueue(ctx, outsider.ID, false)
	if err != nil || outsiderQueue == nil || len(outsiderQueue) != 0 {
		t.Fatalf("outsider queue = %#v, %v; want non-nil empty", outsiderQueue, err)
	}
	loneQueue, err := database.ListApprovalQueue(ctx, loneSupervisor.ID, false)
	if err != nil || loneQueue == nil || len(loneQueue) != 0 {
		t.Fatalf("lone supervisor queue = %#v, %v; want non-nil empty", loneQueue, err)
	}
	mine, err := database.ListMyApprovalRequests(ctx, staff.ID, 0)
	if err != nil {
		t.Fatalf("list my approval requests: %v", err)
	}
	if len(mine) != 1 || mine[0].ID != request.ID || mine[0].Reviews == nil || len(mine[0].Reviews) != 0 {
		t.Fatalf("my approval requests = %+v; want the submitted request", mine)
	}
	limited, err := database.ListMyApprovalRequests(ctx, staff.ID, 1)
	if err != nil || limited == nil || len(limited) != 1 {
		t.Fatalf("limited my approvals = %#v, %v; want 1 row", limited, err)
	}
	noneMine, err := database.ListMyApprovalRequests(ctx, supervisor1.ID, 0)
	if err != nil || noneMine == nil || len(noneMine) != 0 {
		t.Fatalf("supervisor my approvals = %#v, %v; want non-nil empty", noneMine, err)
	}
	status, err := database.GetDocumentApprovalStatus(ctx, staff.ID, ApprovalDocPurchaseOrder, draft.ID)
	if err != nil {
		t.Fatalf("document approval status pending: %v", err)
	}
	if !status.ApprovalRequired || status.EffectiveStatus != ApprovalStatusPending ||
		status.CurrentContentHash != request.ContentHash ||
		status.Latest == nil || status.Latest.ID != request.ID {
		t.Errorf("pending document status = %+v", status)
	}
	if _, err := database.DecideApprovalRequest(ctx, request.ID, staff.ID, ApprovalStatusApproved, "self"); !errors.Is(err, ErrApprovalForbidden) {
		t.Fatalf("self decision = %v; want ErrApprovalForbidden", err)
	}
	if _, err := database.DecideApprovalRequest(ctx, request.ID, loneSupervisor.ID, ApprovalStatusApproved, "no team"); !errors.Is(err, ErrApprovalForbidden) {
		t.Fatalf("non-team supervisor decision = %v; want ErrApprovalForbidden", err)
	}
	if _, err := database.DecideApprovalRequest(ctx, request.ID, supervisor1.ID, "maybe", "x"); !errors.Is(err, ErrApprovalInvalidDecision) {
		t.Fatalf("invalid decision = %v; want ErrApprovalInvalidDecision", err)
	}

	rejected, err := database.DecideApprovalRequest(ctx, request.ID, supervisor1.ID, ApprovalStatusRejected, "  revise pricing  ")
	if err != nil {
		t.Fatalf("reject request: %v", err)
	}
	if rejected.Status != ApprovalStatusRejected || rejected.DecidedAt == nil ||
		rejected.DecidedBy == nil || *rejected.DecidedBy != supervisor1.ID ||
		rejected.DeciderName != supervisor1.DisplayName || rejected.DecisionFeedback != "revise pricing" {
		t.Fatalf("rejected request = %+v", rejected)
	}
	if len(rejected.Reviews) != 1 {
		t.Fatalf("rejected reviews = %+v; want 1", rejected.Reviews)
	}
	review := rejected.Reviews[0]
	if review.RequestID != request.ID || review.ReviewerID != supervisor1.ID ||
		review.ReviewerName != supervisor1.DisplayName || review.ReviewerEmail != supervisor1.Email ||
		review.Decision != ApprovalStatusRejected || review.Feedback != "revise pricing" ||
		review.ReviewedAt.IsZero() {
		t.Errorf("rejected review = %+v", review)
	}
	if _, err := database.FinalizePurchaseOrder(ctx, finalizeInput(draft, staff, "PO-FLOW")); !errors.Is(err, ErrApprovalRejected) {
		t.Fatalf("finalize after rejection = %v; want ErrApprovalRejected", err)
	}
	rejectedQueue, err := database.ListApprovalQueue(ctx, supervisor1.ID, false)
	if err != nil || rejectedQueue == nil || len(rejectedQueue) != 0 {
		t.Fatalf("pending queue after rejection = %#v, %v; want non-nil empty", rejectedQueue, err)
	}
	decidedQueue, err := database.ListApprovalQueue(ctx, supervisor1.ID, true)
	if err != nil || len(decidedQueue) != 1 || decidedQueue[0].ID != request.ID || decidedQueue[0].Status != ApprovalStatusRejected {
		t.Fatalf("decided queue after rejection = %+v, %v", decidedQueue, err)
	}
	if status, err = database.GetDocumentApprovalStatus(ctx, staff.ID, ApprovalDocPurchaseOrder, draft.ID); err != nil ||
		status.EffectiveStatus != ApprovalStatusRejected {
		t.Fatalf("rejected document status = %+v, %v", status, err)
	}

	second, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, draft.ID, nil)
	if err != nil {
		t.Fatalf("resubmit after rejection: %v", err)
	}
	if second.ID <= request.ID || second.Status != ApprovalStatusPending {
		t.Fatalf("resubmitted request = %+v; want a newer pending row", second)
	}
	if _, err := database.FinalizePurchaseOrder(ctx, finalizeInput(draft, staff, "PO-FLOW")); !errors.Is(err, ErrApprovalPending) {
		t.Fatalf("finalize while pending = %v; want ErrApprovalPending", err)
	}
	approvedSecond, err := database.DecideApprovalRequest(ctx, second.ID, supervisor2.ID, ApprovalStatusApproved, "  looks good  ")
	if err != nil {
		t.Fatalf("approve second request: %v", err)
	}
	if approvedSecond.Status != ApprovalStatusApproved || approvedSecond.DecidedBy == nil ||
		*approvedSecond.DecidedBy != supervisor2.ID || approvedSecond.DecisionFeedback != "looks good" ||
		len(approvedSecond.Reviews) != 1 || approvedSecond.Reviews[0].Decision != ApprovalStatusApproved ||
		approvedSecond.Reviews[0].Feedback != "looks good" {
		t.Fatalf("approved second request = %+v", approvedSecond)
	}
	if _, err := database.FinalizePurchaseOrder(ctx, finalizeInput(draft, staff, "PO-INLINE-CHANGE")); !errors.Is(err, ErrApprovalStale) {
		t.Fatalf("finalize with changed inline content = %v; want ErrApprovalStale", err)
	}

	edit1 := draftUpdate(draft, staff, draft.Items, nil)
	edit1.PONumber = "PO-EDITED-1"
	edited1, err := updateDraft(t, database, ctx, edit1)
	if err != nil {
		t.Fatalf("edit draft after approval: %v", err)
	}
	mine, err = database.ListMyApprovalRequests(ctx, staff.ID, 10)
	if err != nil {
		t.Fatalf("list my approvals after edit: %v", err)
	}
	if got := approvalFindRequest(t, mine, second.ID); got.Status != ApprovalStatusStale {
		t.Errorf("prior approved request status = %q after edit; want stale", got.Status)
	}
	if status, err = database.GetDocumentApprovalStatus(ctx, staff.ID, ApprovalDocPurchaseOrder, edited1.ID); err != nil ||
		status.EffectiveStatus != ApprovalStatusStale || status.Latest == nil || status.Latest.Status != ApprovalStatusStale {
		t.Fatalf("stale document status = %+v, %v", status, err)
	}
	if _, err := database.FinalizePurchaseOrder(ctx, finalizeInput(edited1, staff, "PO-EDITED-1")); !errors.Is(err, ErrApprovalStale) {
		t.Fatalf("finalize after approved edit = %v; want ErrApprovalStale", err)
	}

	third, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, edited1.ID, nil)
	if err != nil {
		t.Fatalf("resubmit after edit: %v", err)
	}
	if third.ID <= second.ID || third.DocumentLabel != "PO-EDITED-1" || third.Status != ApprovalStatusPending {
		t.Fatalf("third request = %+v", third)
	}
	if _, err := database.DecideApprovalRequest(ctx, third.ID, supervisor1.ID, ApprovalStatusApproved, "ok"); err != nil {
		t.Fatalf("approve third request: %v", err)
	}

	edit2 := draftUpdate(edited1, staff, edited1.Items, nil)
	edit2.PONumber = "PO-EDITED-2"
	edited2, err := updateDraft(t, database, ctx, edit2)
	if err != nil {
		t.Fatalf("second edit after approval: %v", err)
	}
	mine, err = database.ListMyApprovalRequests(ctx, staff.ID, 10)
	if err != nil {
		t.Fatalf("list my approvals after second edit: %v", err)
	}
	if got := approvalFindRequest(t, mine, third.ID); got.Status != ApprovalStatusStale {
		t.Errorf("third request status = %q after edit; want stale", got.Status)
	}
	if _, err := database.FinalizePurchaseOrder(ctx, finalizeInput(edited2, staff, "PO-EDITED-2")); !errors.Is(err, ErrApprovalStale) {
		t.Fatalf("finalize after second edit = %v; want ErrApprovalStale", err)
	}

	fourth, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, edited2.ID, nil)
	if err != nil {
		t.Fatalf("second resubmit: %v", err)
	}
	if _, err := database.DecideApprovalRequest(ctx, fourth.ID, supervisor2.ID, ApprovalStatusApproved, "final ok"); err != nil {
		t.Fatalf("approve fourth request: %v", err)
	}
	saved, err := database.FinalizePurchaseOrder(ctx, finalizeInput(edited2, staff, "PO-EDITED-2"))
	if err != nil {
		t.Fatalf("finalize after reapproval: %v", err)
	}
	if saved.State != PurchaseOrderStateSaved || saved.PONumber != "PO-EDITED-2" {
		t.Errorf("saved purchase order = %+v; want saved with PO-EDITED-2", saved)
	}
}

func TestApprovalPendingEditMarksStale(t *testing.T) {
	database := openTestSchema(t, "vera_approval_pending_edit")
	ctx := poContext(t, database)
	if _, err := database.SetCompanyApprovalRequired(ctx, true); err != nil {
		t.Fatalf("enable approval required: %v", err)
	}
	staff := approvalTestUser(t, database, ctx, "pending-edit-staff@example.com", "Pending Edit Staff", "staff")
	supervisor := approvalTestUser(t, database, ctx, "pending-edit-sup@example.com", "Pending Edit Supervisor", "supervisor")
	team, err := database.CreateTeam(ctx, "Pending Edit Team")
	if err != nil {
		t.Fatalf("create team: %v", err)
	}
	approvalAddMember(t, database, ctx, team.ID, staff.ID, "member")
	approvalAddMember(t, database, ctx, team.ID, supervisor.ID, "supervisor")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Pending Edit", "Pending edit")
	draft := createFinalizeDraft(t, database, ctx, staff, quotation)
	request, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, draft.ID, nil)
	if err != nil {
		t.Fatalf("submit request: %v", err)
	}
	edit := draftUpdate(draft, staff, draft.Items, nil)
	edit.PONumber = "PO-PENDING-EDIT"
	edited, err := updateDraft(t, database, ctx, edit)
	if err != nil {
		t.Fatalf("edit pending draft: %v", err)
	}
	mine, err := database.ListMyApprovalRequests(ctx, staff.ID, 0)
	if err != nil {
		t.Fatalf("list my approvals: %v", err)
	}
	if got := approvalFindRequest(t, mine, request.ID); got.Status != ApprovalStatusStale {
		t.Fatalf("pending request status = %q after edit; want stale", got.Status)
	}
	if _, err := database.DecideApprovalRequest(ctx, request.ID, supervisor.ID, ApprovalStatusApproved, "late"); !errors.Is(err, ErrApprovalStale) {
		t.Fatalf("decide stale pending request = %v; want ErrApprovalStale", err)
	}
	if _, err := database.FinalizePurchaseOrder(ctx, finalizeInput(edited, staff, "PO-PENDING-EDIT")); !errors.Is(err, ErrApprovalStale) {
		t.Fatalf("finalize stale draft = %v; want ErrApprovalStale", err)
	}
	second, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, edited.ID, nil)
	if err != nil {
		t.Fatalf("resubmit edited draft: %v", err)
	}
	if _, err := database.DecideApprovalRequest(ctx, second.ID, supervisor.ID, ApprovalStatusApproved, "ok"); err != nil {
		t.Fatalf("approve edited draft: %v", err)
	}
	if _, err := database.FinalizePurchaseOrder(ctx, finalizeInput(edited, staff, "PO-PENDING-EDIT")); err != nil {
		t.Fatalf("finalize reapproved draft: %v", err)
	}
}

func TestApprovalSupervisorsAndAdminsBypassGate(t *testing.T) {
	database := openTestSchema(t, "vera_approval_bypass")
	ctx := poContext(t, database)
	if _, err := database.SetCompanyApprovalRequired(ctx, true); err != nil {
		t.Fatalf("enable approval required: %v", err)
	}
	supervisor := approvalTestUser(t, database, ctx, "bypass-sup@example.com", "Bypass Supervisor", "supervisor")
	admin := approvalTestUser(t, database, ctx, "bypass-admin@example.com", "Bypass Admin", "admin")
	firstQuote := seedFinalizeQuotation(t, database, 2, "PT. Bypass Supervisor", "Bypass supervisor")
	secondQuote := seedFinalizeQuotation(t, database, 3, "PT. Bypass Admin", "Bypass admin")
	supervisorDraft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    firstQuote.ID,
		RevisionNumber: firstQuote.RevisionNumber,
		CreatedBy:      supervisor.ID,
	})
	if err != nil {
		t.Fatalf("create supervisor draft: %v", err)
	}
	adminDraft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    secondQuote.ID,
		RevisionNumber: secondQuote.RevisionNumber,
		CreatedBy:      admin.ID,
	})
	if err != nil {
		t.Fatalf("create admin draft: %v", err)
	}
	savedBySupervisor, err := database.FinalizePurchaseOrder(ctx, finalizeInput(supervisorDraft, supervisor, "PO-SUP-BYPASS"))
	if err != nil {
		t.Fatalf("supervisor finalize: %v", err)
	}
	if savedBySupervisor.State != PurchaseOrderStateSaved {
		t.Errorf("supervisor saved state = %q", savedBySupervisor.State)
	}
	savedByAdmin, err := database.FinalizePurchaseOrder(ctx, finalizeInput(adminDraft, admin, "PO-ADMIN-BYPASS"))
	if err != nil {
		t.Fatalf("admin finalize: %v", err)
	}
	if savedByAdmin.State != PurchaseOrderStateSaved {
		t.Errorf("admin saved state = %q", savedByAdmin.State)
	}
	for _, userID := range []int64{supervisor.ID, admin.ID} {
		mine, err := database.ListMyApprovalRequests(ctx, userID, 0)
		if err != nil || mine == nil || len(mine) != 0 {
			t.Errorf("bypass user %d approval requests = %#v, %v; want none", userID, mine, err)
		}
	}
}

func TestApprovalDecisionPermissions(t *testing.T) {
	database := openTestSchema(t, "vera_approval_permissions")
	ctx := poContext(t, database)
	if _, err := database.SetCompanyApprovalRequired(ctx, true); err != nil {
		t.Fatalf("enable approval required: %v", err)
	}
	staff := approvalTestUser(t, database, ctx, "perm-staff@example.com", "Perm Staff", "staff")
	supervisor1 := approvalTestUser(t, database, ctx, "perm-sup1@example.com", "Perm Supervisor One", "supervisor")
	supervisor2 := approvalTestUser(t, database, ctx, "perm-sup2@example.com", "Perm Supervisor Two", "supervisor")
	admin := approvalTestUser(t, database, ctx, "perm-admin@example.com", "Perm Admin", "admin")
	team, err := database.CreateTeam(ctx, "Permission Team")
	if err != nil {
		t.Fatalf("create team: %v", err)
	}
	approvalAddMember(t, database, ctx, team.ID, staff.ID, "member")
	approvalAddMember(t, database, ctx, team.ID, supervisor1.ID, "supervisor")
	approvalAddMember(t, database, ctx, team.ID, supervisor2.ID, "supervisor")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Permissions", "Permissions")
	draft := createFinalizeDraft(t, database, ctx, staff, quotation)
	if _, err := database.DecideApprovalRequest(ctx, 999999999, supervisor1.ID, ApprovalStatusApproved, "x"); !errors.Is(err, ErrApprovalNotFound) {
		t.Fatalf("decide missing request = %v; want ErrApprovalNotFound", err)
	}
	selfSubmitted, err := database.SubmitApprovalRequest(ctx, supervisor1.ID, ApprovalDocPurchaseOrder, draft.ID, nil)
	if err != nil {
		t.Fatalf("submit as supervisor: %v", err)
	}
	if _, err := database.DecideApprovalRequest(ctx, selfSubmitted.ID, supervisor1.ID, ApprovalStatusApproved, "self"); !errors.Is(err, ErrApprovalForbidden) {
		t.Fatalf("self approval = %v; want ErrApprovalForbidden", err)
	}
	if _, err := database.DecideApprovalRequest(ctx, selfSubmitted.ID, admin.ID, ApprovalStatusApproved, "not a member"); !errors.Is(err, ErrApprovalForbidden) {
		t.Fatalf("non-member admin approval = %v; want ErrApprovalForbidden", err)
	}
	approved, err := database.DecideApprovalRequest(ctx, selfSubmitted.ID, supervisor2.ID, ApprovalStatusApproved, "allowed")
	if err != nil {
		t.Fatalf("team supervisor approval = %v", err)
	}
	if approved.Status != ApprovalStatusApproved {
		t.Errorf("approved status = %q", approved.Status)
	}
	if _, err := database.DecideApprovalRequest(ctx, selfSubmitted.ID, supervisor2.ID, ApprovalStatusApproved, "again"); !errors.Is(err, ErrApprovalStale) {
		t.Fatalf("decide decided request = %v; want ErrApprovalStale", err)
	}
	approvalAddMember(t, database, ctx, team.ID, admin.ID, "supervisor")
	second, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, draft.ID, nil)
	if err != nil {
		t.Fatalf("submit second request: %v", err)
	}
	adminApproved, err := database.DecideApprovalRequest(ctx, second.ID, admin.ID, ApprovalStatusApproved, "admin ok")
	if err != nil {
		t.Fatalf("team admin supervisor approval: %v", err)
	}
	if adminApproved.DecidedBy == nil || *adminApproved.DecidedBy != admin.ID {
		t.Errorf("admin approved request = %+v", adminApproved)
	}
}

func TestApprovalDecisionStalesFinalizedPurchaseOrder(t *testing.T) {
	database := openTestSchema(t, "vera_approval_decide_finalized")
	ctx := poContext(t, database)
	if _, err := database.SetCompanyApprovalRequired(ctx, true); err != nil {
		t.Fatalf("enable approval required: %v", err)
	}
	staff := approvalTestUser(t, database, ctx, "finalized-staff@example.com", "Finalized Staff", "staff")
	supervisor := approvalTestUser(t, database, ctx, "finalized-sup@example.com", "Finalized Supervisor", "supervisor")
	team, err := database.CreateTeam(ctx, "Finalized Team")
	if err != nil {
		t.Fatalf("create team: %v", err)
	}
	approvalAddMember(t, database, ctx, team.ID, staff.ID, "member")
	approvalAddMember(t, database, ctx, team.ID, supervisor.ID, "supervisor")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Finalized While Pending", "Finalized while pending")
	draft := createFinalizeDraft(t, database, ctx, staff, quotation)
	edit := draftUpdate(draft, staff, draft.Items, nil)
	edit.PONumber = "PO-FINALIZED-WHILE-PENDING"
	edited, err := updateDraft(t, database, ctx, edit)
	if err != nil {
		t.Fatalf("edit draft: %v", err)
	}
	request, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, edited.ID, nil)
	if err != nil {
		t.Fatalf("submit approval request: %v", err)
	}
	if request.ContentHash != HashPurchaseOrder(edited) {
		t.Fatalf("request content hash = %s; want %s", request.ContentHash, HashPurchaseOrder(edited))
	}
	if _, err := database.SetCompanyApprovalRequired(ctx, false); err != nil {
		t.Fatalf("disable approval required: %v", err)
	}
	saved, err := database.FinalizePurchaseOrder(ctx, finalizeInput(edited, staff, "PO-FINALIZED-WHILE-PENDING"))
	if err != nil {
		t.Fatalf("finalize purchase order while pending: %v", err)
	}
	if saved.State != PurchaseOrderStateSaved {
		t.Fatalf("saved state = %q; want saved", saved.State)
	}
	status, err := database.GetDocumentApprovalStatus(ctx, staff.ID, ApprovalDocPurchaseOrder, edited.ID)
	if err != nil {
		t.Fatalf("document status after finalize: %v", err)
	}
	if status.CurrentContentHash != request.ContentHash {
		t.Fatalf("finalized hash = %s; want unchanged %s", status.CurrentContentHash, request.ContentHash)
	}
	pending, err := database.ListMyApprovalRequests(ctx, staff.ID, 0)
	if err != nil {
		t.Fatalf("list my approvals before stale decision: %v", err)
	}
	if got := approvalFindRequest(t, pending, request.ID); got.Status != ApprovalStatusPending {
		t.Fatalf("request status after finalize = %q; want pending", got.Status)
	}
	if _, err := database.DecideApprovalRequest(ctx, request.ID, supervisor.ID, ApprovalStatusApproved, "late"); !errors.Is(err, ErrApprovalStale) {
		t.Fatalf("decide finalized purchase order = %v; want ErrApprovalStale", err)
	}
	mine, err := database.ListMyApprovalRequests(ctx, staff.ID, 0)
	if err != nil {
		t.Fatalf("list my approvals after stale decision: %v", err)
	}
	stale := approvalFindRequest(t, mine, request.ID)
	if stale.Status != ApprovalStatusStale || len(stale.Reviews) != 0 ||
		stale.DecidedAt != nil || stale.DecidedBy != nil {
		t.Errorf("stale finalized request = %+v; want stale with no decision or reviews", stale)
	}
	queue, err := database.ListApprovalQueue(ctx, supervisor.ID, false)
	if err != nil || queue == nil || len(queue) != 0 {
		t.Errorf("pending queue after stale decision = %#v, %v; want non-nil empty", queue, err)
	}
}

func TestApprovalSubmitSupersedesPendingRequest(t *testing.T) {
	database := openTestSchema(t, "vera_approval_supersede_pending")
	ctx := poContext(t, database)
	if _, err := database.SetCompanyApprovalRequired(ctx, true); err != nil {
		t.Fatalf("enable approval required: %v", err)
	}
	staff := approvalTestUser(t, database, ctx, "supersede-staff@example.com", "Supersede Staff", "staff")
	supervisor := approvalTestUser(t, database, ctx, "supersede-sup@example.com", "Supersede Supervisor", "supervisor")
	team, err := database.CreateTeam(ctx, "Supersede Team")
	if err != nil {
		t.Fatalf("create team: %v", err)
	}
	approvalAddMember(t, database, ctx, team.ID, staff.ID, "member")
	approvalAddMember(t, database, ctx, team.ID, supervisor.ID, "supervisor")
	unsupervised, err := database.CreateTeam(ctx, "Supersede Unsupervised")
	if err != nil {
		t.Fatalf("create unsupervised team: %v", err)
	}
	approvalAddMember(t, database, ctx, unsupervised.ID, staff.ID, "member")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Supersede Pending", "Supersede pending")
	draft := createFinalizeDraft(t, database, ctx, staff, quotation)
	first, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, draft.ID, nil)
	if err != nil {
		t.Fatalf("submit first request: %v", err)
	}
	if first.Status != ApprovalStatusPending {
		t.Fatalf("first request = %+v; want pending", first)
	}
	if _, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, draft.ID, &unsupervised.ID); !errors.Is(err, ErrApprovalNoSupervisor) {
		t.Fatalf("submit with unsupervised team = %v; want ErrApprovalNoSupervisor", err)
	}
	mine, err := database.ListMyApprovalRequests(ctx, staff.ID, 0)
	if err != nil {
		t.Fatalf("list my approvals after failed supersede: %v", err)
	}
	if got := approvalFindRequest(t, mine, first.ID); got.Status != ApprovalStatusPending {
		t.Fatalf("first request status = %q after failed supersede; want pending", got.Status)
	}
	second, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, draft.ID, nil)
	if err != nil {
		t.Fatalf("submit second request: %v", err)
	}
	if second.ID <= first.ID || second.Status != ApprovalStatusPending ||
		second.ContentHash != first.ContentHash || len(second.Reviews) != 0 {
		t.Fatalf("second request = %+v; want newer pending request", second)
	}
	mine, err = database.ListMyApprovalRequests(ctx, staff.ID, 0)
	if err != nil {
		t.Fatalf("list my approvals after supersede: %v", err)
	}
	if got := approvalFindRequest(t, mine, first.ID); got.Status != ApprovalStatusStale || len(got.Reviews) != 0 {
		t.Errorf("first request = %+v; want stale without reviews", got)
	}
	if got := approvalFindRequest(t, mine, second.ID); got.Status != ApprovalStatusPending || len(got.Reviews) != 0 {
		t.Errorf("second request = %+v; want pending without reviews", got)
	}
	queue, err := database.ListApprovalQueue(ctx, supervisor.ID, false)
	if err != nil {
		t.Fatalf("list pending queue: %v", err)
	}
	if len(queue) != 1 || queue[0].ID != second.ID || queue[0].Status != ApprovalStatusPending {
		t.Errorf("pending queue = %+v; want only the superseding request", queue)
	}
}

func TestApprovalDecisionCatchesStaleDocument(t *testing.T) {
	database := openTestSchema(t, "vera_approval_stale_race")
	ctx := poContext(t, database)
	if _, err := database.SetCompanyApprovalRequired(ctx, true); err != nil {
		t.Fatalf("enable approval required: %v", err)
	}
	staff := approvalTestUser(t, database, ctx, "race-staff@example.com", "Race Staff", "staff")
	supervisor := approvalTestUser(t, database, ctx, "race-sup@example.com", "Race Supervisor", "supervisor")
	team, err := database.CreateTeam(ctx, "Race Team")
	if err != nil {
		t.Fatalf("create team: %v", err)
	}
	approvalAddMember(t, database, ctx, team.ID, staff.ID, "member")
	approvalAddMember(t, database, ctx, team.ID, supervisor.ID, "supervisor")
	schema := database.configSchema()
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Stale Race", "Stale race")
	draft := createFinalizeDraft(t, database, ctx, staff, quotation)
	poRequest, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, draft.ID, nil)
	if err != nil {
		t.Fatalf("submit PO request: %v", err)
	}
	if _, err := database.pool.Exec(ctx, fmt.Sprintf(
		"UPDATE %s.purchase_orders SET po_number = $3 WHERE id = $1 AND org_id = $2", schema),
		draft.ID, testOrgID(t, database), "PO-DIRECT-EDIT"); err != nil {
		t.Fatalf("direct PO edit: %v", err)
	}
	if _, err := database.DecideApprovalRequest(ctx, poRequest.ID, supervisor.ID, ApprovalStatusApproved, "ok"); !errors.Is(err, ErrApprovalStale) {
		t.Fatalf("decide PO with edited document = %v; want ErrApprovalStale", err)
	}
	mine, err := database.ListMyApprovalRequests(ctx, staff.ID, 0)
	if err != nil {
		t.Fatalf("list my approvals after stale decision: %v", err)
	}
	stalePO := approvalFindRequest(t, mine, poRequest.ID)
	if stalePO.Status != ApprovalStatusStale || len(stalePO.Reviews) != 0 {
		t.Errorf("stale PO request = %+v; want stale without a review", stalePO)
	}

	quoteDraft := approvalCreateDraft(t, database, ctx, staff.ID,
		"Race Draft", `{"version":1}`)
	draftRequest, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocQuotationDraft, quoteDraft.ID, nil)
	if err != nil {
		t.Fatalf("submit draft request: %v", err)
	}
	if _, err := database.pool.Exec(ctx, fmt.Sprintf(
		"UPDATE %s.quotation_drafts SET payload = $3::jsonb WHERE id = $1 AND org_id = $2", schema),
		quoteDraft.ID, testOrgID(t, database), `{"version":2}`); err != nil {
		t.Fatalf("direct draft edit: %v", err)
	}
	if _, err := database.DecideApprovalRequest(ctx, draftRequest.ID, supervisor.ID, ApprovalStatusApproved, "ok"); !errors.Is(err, ErrApprovalStale) {
		t.Fatalf("decide draft with edited payload = %v; want ErrApprovalStale", err)
	}
	status, err := database.GetDocumentApprovalStatus(ctx, staff.ID, ApprovalDocQuotationDraft, quoteDraft.ID)
	if err != nil {
		t.Fatalf("draft status after stale decision: %v", err)
	}
	if status.EffectiveStatus != ApprovalStatusStale || status.Latest == nil ||
		status.Latest.Status != ApprovalStatusStale || len(status.Latest.Reviews) != 0 {
		t.Errorf("stale draft status = %+v", status)
	}
}

func TestApprovalQuotationDraftChecksAndStatus(t *testing.T) {
	database := openTestSchema(t, "vera_approval_draft_flow")
	ctx := poContext(t, database)
	staff := approvalTestUser(t, database, ctx, "draftflow-staff@example.com", "Draft Flow Staff", "staff")
	supervisor := approvalTestUser(t, database, ctx, "draftflow-sup@example.com", "Draft Flow Supervisor", "supervisor")
	admin := approvalTestUser(t, database, ctx, "draftflow-admin@example.com", "Draft Flow Admin", "admin")
	team, err := database.CreateTeam(ctx, "Draft Flow Team")
	if err != nil {
		t.Fatalf("create team: %v", err)
	}
	approvalAddMember(t, database, ctx, team.ID, staff.ID, "member")
	approvalAddMember(t, database, ctx, team.ID, supervisor.ID, "supervisor")
	if _, err := database.SetCompanyApprovalRequired(ctx, true); err != nil {
		t.Fatalf("enable approval required: %v", err)
	}
	payload1 := `{"b":2,"a":{"y":1,"z":2}}`
	hash1, err := HashCanonicalJSON(json.RawMessage(payload1))
	if err != nil {
		t.Fatalf("hash payload 1: %v", err)
	}
	draft := approvalCreateDraft(t, database, ctx, staff.ID, "Draft One", payload1)
	status, err := database.GetDocumentApprovalStatus(ctx, staff.ID, ApprovalDocQuotationDraft, draft.ID)
	if err != nil {
		t.Fatalf("initial draft status: %v", err)
	}
	if !status.ApprovalRequired || status.EffectiveStatus != "none" ||
		status.CurrentContentHash != hash1 || status.Latest != nil {
		t.Errorf("initial draft status = %+v", status)
	}
	if err := database.CheckQuotationDraftApproval(ctx, staff.ID, draft.ID, hash1); !errors.Is(err, ErrApprovalRequired) {
		t.Fatalf("check draft without request = %v; want ErrApprovalRequired", err)
	}
	if err := database.CheckQuotationDraftApproval(ctx, supervisor.ID, draft.ID, hash1); err != nil {
		t.Fatalf("supervisor check draft = %v; want nil", err)
	}
	if err := database.CheckQuotationDraftApproval(ctx, admin.ID, draft.ID, hash1); err != nil {
		t.Fatalf("admin check draft = %v; want nil", err)
	}
	if _, err := database.SubmitApprovalRequest(ctx, supervisor.ID, ApprovalDocQuotationDraft, draft.ID, nil); !errors.Is(err, ErrApprovalNotFound) {
		t.Fatalf("submit another user's draft = %v; want ErrApprovalNotFound", err)
	}
	if _, err := database.SubmitApprovalRequest(ctx, staff.ID, "other_doc", draft.ID, nil); !errors.Is(err, ErrApprovalInvalidDocument) {
		t.Fatalf("submit invalid document type = %v; want ErrApprovalInvalidDocument", err)
	}
	first, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocQuotationDraft, draft.ID, nil)
	if err != nil {
		t.Fatalf("submit draft request: %v", err)
	}
	if first.ContentHash != hash1 || first.DocumentLabel != "Draft One" || first.Status != ApprovalStatusPending {
		t.Fatalf("first draft request = %+v", first)
	}
	if err := database.CheckQuotationDraftApproval(ctx, staff.ID, draft.ID, hash1); !errors.Is(err, ErrApprovalPending) {
		t.Fatalf("check pending draft = %v; want ErrApprovalPending", err)
	}
	status, err = database.GetDocumentApprovalStatus(ctx, staff.ID, ApprovalDocQuotationDraft, draft.ID)
	if err != nil || status.EffectiveStatus != ApprovalStatusPending || status.Latest == nil ||
		status.Latest.ID != first.ID || len(status.Latest.Reviews) != 0 {
		t.Fatalf("pending draft status = %+v, %v", status, err)
	}
	if _, err := database.DecideApprovalRequest(ctx, first.ID, supervisor.ID, ApprovalStatusRejected, "fix it"); err != nil {
		t.Fatalf("reject draft request: %v", err)
	}
	if err := database.CheckQuotationDraftApproval(ctx, staff.ID, draft.ID, hash1); !errors.Is(err, ErrApprovalRejected) {
		t.Fatalf("check rejected draft = %v; want ErrApprovalRejected", err)
	}
	if status, err = database.GetDocumentApprovalStatus(ctx, staff.ID, ApprovalDocQuotationDraft, draft.ID); err != nil ||
		status.EffectiveStatus != ApprovalStatusRejected {
		t.Fatalf("rejected draft status = %+v, %v", status, err)
	}
	second, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocQuotationDraft, draft.ID, nil)
	if err != nil {
		t.Fatalf("resubmit draft: %v", err)
	}
	if _, err := database.DecideApprovalRequest(ctx, second.ID, supervisor.ID, ApprovalStatusApproved, "ok"); err != nil {
		t.Fatalf("approve draft: %v", err)
	}
	if err := database.CheckQuotationDraftApproval(ctx, staff.ID, draft.ID, hash1); err != nil {
		t.Fatalf("check approved draft = %v; want nil", err)
	}
	otherHash, err := HashCanonicalJSON(json.RawMessage(`{"a":1}`))
	if err != nil {
		t.Fatalf("hash other payload: %v", err)
	}
	if err := database.CheckQuotationDraftApproval(ctx, staff.ID, draft.ID, otherHash); !errors.Is(err, ErrApprovalStale) {
		t.Fatalf("check approved draft with other hash = %v; want ErrApprovalStale", err)
	}
	if status, err = database.GetDocumentApprovalStatus(ctx, staff.ID, ApprovalDocQuotationDraft, draft.ID); err != nil ||
		status.EffectiveStatus != ApprovalStatusApproved {
		t.Fatalf("approved draft status = %+v, %v", status, err)
	}
	payload2 := `{"a":1,"b":3}`
	hash2, err := HashCanonicalJSON(json.RawMessage(payload2))
	if err != nil {
		t.Fatalf("hash payload 2: %v", err)
	}
	updated, err := database.UpdateDraft(ctx, draft.ID, staff.ID, draft.Label, draft.Subject,
		draft.CustomerName, nil, draft.ItemCount, json.RawMessage(payload2))
	if err != nil {
		t.Fatalf("update draft payload: %v", err)
	}
	if err := database.CheckQuotationDraftApproval(ctx, staff.ID, updated.ID, hash2); !errors.Is(err, ErrApprovalStale) {
		t.Fatalf("check edited draft = %v; want ErrApprovalStale", err)
	}
	status, err = database.GetDocumentApprovalStatus(ctx, staff.ID, ApprovalDocQuotationDraft, updated.ID)
	if err != nil || status.EffectiveStatus != ApprovalStatusStale || status.CurrentContentHash != hash2 ||
		status.Latest == nil || status.Latest.Status != ApprovalStatusStale {
		t.Fatalf("stale draft status = %+v, %v", status, err)
	}
	third, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocQuotationDraft, updated.ID, nil)
	if err != nil {
		t.Fatalf("resubmit edited draft: %v", err)
	}
	if err := database.CheckQuotationDraftApproval(ctx, staff.ID, updated.ID, hash2); !errors.Is(err, ErrApprovalPending) {
		t.Fatalf("check pending edited draft = %v; want ErrApprovalPending", err)
	}
	if _, err := database.DecideApprovalRequest(ctx, third.ID, supervisor.ID, ApprovalStatusApproved, "ok again"); err != nil {
		t.Fatalf("approve edited draft: %v", err)
	}
	if err := database.CheckQuotationDraftApproval(ctx, staff.ID, updated.ID, hash2); err != nil {
		t.Fatalf("check reapproved draft = %v; want nil", err)
	}
	equivalent, err := database.UpdateDraft(ctx, updated.ID, staff.ID, updated.Label, updated.Subject,
		updated.CustomerName, nil, updated.ItemCount,
		json.RawMessage(`{ "b": 3, "a": 1 }`))
	if err != nil {
		t.Fatalf("update equivalent payload: %v", err)
	}
	if err := database.CheckQuotationDraftApproval(ctx, staff.ID, equivalent.ID, hash2); err != nil {
		t.Fatalf("check equivalent payload draft = %v; want nil", err)
	}
	if status, err = database.GetDocumentApprovalStatus(ctx, staff.ID, ApprovalDocQuotationDraft, equivalent.ID); err != nil ||
		status.EffectiveStatus != ApprovalStatusApproved {
		t.Fatalf("equivalent payload status = %+v, %v", status, err)
	}
	if _, err := database.GetDocumentApprovalStatus(ctx, staff.ID, ApprovalDocQuotationDraft, 999999999); !errors.Is(err, ErrApprovalNotFound) {
		t.Fatalf("missing draft status = %v; want ErrApprovalNotFound", err)
	}
	if _, err := database.GetDocumentApprovalStatus(ctx, supervisor.ID, ApprovalDocQuotationDraft, draft.ID); !errors.Is(err, ErrApprovalNotFound) {
		t.Fatalf("other user draft status = %v; want ErrApprovalNotFound", err)
	}
	if _, err := database.GetDocumentApprovalStatus(ctx, staff.ID, "other_doc", draft.ID); !errors.Is(err, ErrApprovalInvalidDocument) {
		t.Fatalf("invalid document status = %v; want ErrApprovalInvalidDocument", err)
	}
}

func TestApprovalSubmitValidation(t *testing.T) {
	database := openTestSchema(t, "vera_approval_submit_validation")
	ctx := poContext(t, database)
	staff := approvalTestUser(t, database, ctx, "submit-val-staff@example.com", "Submit Validation Staff", "staff")
	if _, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, 999999999, nil); !errors.Is(err, ErrApprovalNotFound) {
		t.Fatalf("submit missing PO = %v; want ErrApprovalNotFound", err)
	}
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Submit Validation", "Submit validation")
	draft := createFinalizeDraft(t, database, ctx, staff, quotation)
	if _, err := database.FinalizePurchaseOrder(ctx, finalizeInput(draft, staff, "PO-SUBMIT-VAL")); err != nil {
		t.Fatalf("finalize draft: %v", err)
	}
	if _, err := database.SubmitApprovalRequest(ctx, staff.ID, ApprovalDocPurchaseOrder, draft.ID, nil); !errors.Is(err, ErrApprovalNotFound) {
		t.Fatalf("submit finalized PO = %v; want ErrApprovalNotFound", err)
	}
}

func TestApprovalRLSIsolation(t *testing.T) {
	handle := openTestDatabase(t, "vera_approval_rls")
	database := handle.Store
	baseCtx := context.Background()
	orgA := testOrgID(t, database)
	orgB := createIsolatedOrg(t, database, "PT Approval RLS Beta")
	ctxA := ContextWithOrg(baseCtx, orgA)
	ctxB := ContextWithOrg(baseCtx, orgB)
	requestA := approvalSeedDraftApproval(t, database, ctxA, "alpha")
	requestB := approvalSeedDraftApproval(t, database, ctxB, "beta")

	conn, err := pgx.Connect(baseCtx, handle.AppDSN)
	if err != nil {
		t.Fatalf("connect as app role: %v", err)
	}
	defer func() { _ = conn.Close(baseCtx) }()
	schema := quoteIdentifier(handle.Schema)
	for _, table := range []string{"approval_requests", "approval_reviews"} {
		var count int
		if err := conn.QueryRow(baseCtx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.%s", schema, table)).Scan(&count); err != nil {
			t.Fatalf("count %s without org: %v", table, err)
		}
		if count != 0 {
			t.Errorf("%s visible without app.org_id = %d; want 0", table, count)
		}
	}
	_, err = conn.Exec(baseCtx, fmt.Sprintf(`
		INSERT INTO %s.approval_requests (
			org_id, document_type, document_id, content_hash, submitted_by, status
		) VALUES ($1, 'quotation_draft', 1, 'hash', $2, 'pending')`, schema),
		orgA, requestA.SubmittedBy)
	if !isSQLState(t, err, "42501") {
		t.Errorf("approval_requests insert without app.org_id error = %v; want 42501", err)
	}

	if _, err := conn.Exec(baseCtx, "SELECT set_config('app.org_id', $1, false)", orgA); err != nil {
		t.Fatalf("set app.org_id org A: %v", err)
	}
	for _, table := range []string{"approval_requests", "approval_reviews"} {
		var total, foreign int
		if err := conn.QueryRow(baseCtx, fmt.Sprintf(`
			SELECT COUNT(*), COUNT(*) FILTER (WHERE org_id <> $1)
			FROM %s.%s`, schema, table), orgA).Scan(&total, &foreign); err != nil {
			t.Fatalf("count org A %s: %v", table, err)
		}
		if total != 1 || foreign != 0 {
			t.Errorf("org A %s total=%d foreign=%d; want 1 and 0", table, total, foreign)
		}
	}
	var visible int
	if err := conn.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.approval_requests WHERE id = $1", schema),
		requestB.ID).Scan(&visible); err != nil {
		t.Fatalf("probe org B request: %v", err)
	}
	if visible != 0 {
		t.Errorf("org A sees %d org B approval requests; want 0", visible)
	}
	if err := conn.QueryRow(baseCtx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.approval_reviews WHERE request_id = $1", schema),
		requestB.ID).Scan(&visible); err != nil {
		t.Fatalf("probe org B review: %v", err)
	}
	if visible != 0 {
		t.Errorf("org A sees %d org B approval reviews; want 0", visible)
	}
	tag, err := conn.Exec(baseCtx, fmt.Sprintf(
		"UPDATE %s.approval_requests SET status = 'rejected' WHERE id = $1", schema), requestB.ID)
	if err != nil {
		t.Fatalf("cross-org approval update: %v", err)
	}
	if tag.RowsAffected() != 0 {
		t.Errorf("cross-org approval update rows = %d; want 0", tag.RowsAffected())
	}
	tag, err = conn.Exec(baseCtx, fmt.Sprintf(
		"DELETE FROM %s.approval_reviews WHERE request_id = $1", schema), requestB.ID)
	if err != nil {
		t.Fatalf("cross-org review delete: %v", err)
	}
	if tag.RowsAffected() != 0 {
		t.Errorf("cross-org review delete rows = %d; want 0", tag.RowsAffected())
	}
	_, err = conn.Exec(baseCtx, fmt.Sprintf(`
		INSERT INTO %s.approval_requests (
			org_id, document_type, document_id, content_hash, submitted_by, status
		) VALUES ($1, 'quotation_draft', 1, 'hash', $2, 'pending')`, schema),
		orgB, requestB.SubmittedBy)
	if !isSQLState(t, err, "42501") {
		t.Errorf("cross-org approval insert error = %v; want 42501", err)
	}
	_, err = conn.Exec(baseCtx, fmt.Sprintf(`
		INSERT INTO %s.approval_reviews (
			org_id, request_id, reviewer_id, decision, feedback
		) VALUES ($1, $2, $3, 'approved', 'spoof')`, schema),
		orgB, requestB.ID, requestB.SubmittedBy)
	if !isSQLState(t, err, "42501") {
		t.Errorf("cross-org review insert error = %v; want 42501", err)
	}
	owner, err := pgx.Connect(baseCtx, handle.DSN)
	if err != nil {
		t.Fatalf("connect owner: %v", err)
	}
	defer func() { _ = owner.Close(baseCtx) }()
	for _, orgID := range []string{orgA, orgB} {
		for _, table := range []string{"approval_requests", "approval_reviews"} {
			var count int
			if err := owner.QueryRow(baseCtx, fmt.Sprintf(
				"SELECT COUNT(*) FROM %s.%s WHERE org_id = $1", schema, table), orgID).Scan(&count); err != nil {
				t.Fatalf("owner count %s: %v", table, err)
			}
			if count != 1 {
				t.Errorf("owner %s rows for org %s = %d; want 1", table, orgID, count)
			}
		}
	}
}

func TestApprovalOrganizationExportAndDelete(t *testing.T) {
	database := openTestSchema(t, "vera_approval_export_delete")
	baseCtx := context.Background()
	orgA := testOrgID(t, database)
	orgB := createIsolatedOrg(t, database, "PT Approval Export Beta")
	ctxA := ContextWithOrg(baseCtx, orgA)
	ctxB := ContextWithOrg(baseCtx, orgB)
	approvalSeedDraftApproval(t, database, ctxA, "alpha")
	approvalSeedDraftApproval(t, database, ctxB, "beta")

	exportedB, err := database.ExportOrganizationData(ctxB)
	if err != nil {
		t.Fatalf("export organization B: %v", err)
	}
	for _, table := range []string{"approval_requests", "approval_reviews"} {
		rows, ok := exportedB.Tables[table]
		if !ok || rows == nil || len(rows) != 1 {
			t.Fatalf("export %s = %#v; want 1 row", table, rows)
		}
		orgValue, ok := rows[0]["org_id"].(string)
		if !ok || !strings.EqualFold(orgValue, orgB) {
			t.Errorf("export %s org_id = %v; want %s", table, rows[0]["org_id"], orgB)
		}
	}
	if fields, ok := exportedB.Tables["approval_requests"][0]["status"]; !ok || fields != ApprovalStatusApproved {
		t.Errorf("export approval_requests status = %v; want approved", fields)
	}
	repeated, err := database.ExportOrganizationData(ctxB)
	if err != nil {
		t.Fatalf("repeat export organization B: %v", err)
	}
	if !reflect.DeepEqual(exportedB, repeated) {
		t.Error("repeated approval organization export differs")
	}
	exportedA, err := database.ExportOrganizationData(ctxA)
	if err != nil {
		t.Fatalf("export organization A: %v", err)
	}
	if len(exportedA.Tables["approval_requests"]) != 1 || len(exportedA.Tables["approval_reviews"]) != 1 {
		t.Errorf("org A export approvals = %d/%d; want 1/1",
			len(exportedA.Tables["approval_requests"]), len(exportedA.Tables["approval_reviews"]))
	}
	if err := database.DeleteOrganizationData(baseCtx, orgB); err != nil {
		t.Fatalf("delete organization B: %v", err)
	}
	pool := ownerPool(t, database)
	schema := database.configSchema()
	for _, table := range []string{"approval_requests", "approval_reviews"} {
		var deletedOrg, survivingOrg int
		if err := pool.QueryRow(baseCtx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.%s WHERE org_id = $1", schema, table), orgB).Scan(&deletedOrg); err != nil {
			t.Fatalf("count deleted %s: %v", table, err)
		}
		if err := pool.QueryRow(baseCtx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.%s WHERE org_id = $1", schema, table), orgA).Scan(&survivingOrg); err != nil {
			t.Fatalf("count surviving %s: %v", table, err)
		}
		if deletedOrg != 0 || survivingOrg != 1 {
			t.Errorf("after delete %s org B=%d org A=%d; want 0 and 1", table, deletedOrg, survivingOrg)
		}
	}
	exportedAAfter, err := database.ExportOrganizationData(ctxA)
	if err != nil {
		t.Fatalf("export organization A after delete: %v", err)
	}
	if len(exportedAAfter.Tables["approval_requests"]) != 1 ||
		len(exportedAAfter.Tables["approval_reviews"]) != 1 {
		t.Errorf("org A approvals after deleting B = %d/%d; want 1/1",
			len(exportedAAfter.Tables["approval_requests"]),
			len(exportedAAfter.Tables["approval_reviews"]))
	}
}

func TestMigration062ApprovalWorkflowIdempotent(t *testing.T) {
	handle := openTestDatabase(t, "vera_approval_mig_062")
	migrations, err := loadMigrations(handle.Schema)
	if err != nil {
		t.Fatalf("load migrations: %v", err)
	}
	var statement string
	for _, migration := range migrations {
		if migration.version == 62 {
			statement = migration.sql
		}
	}
	if statement == "" {
		t.Fatal("migration 062 is missing")
	}
	baseCtx := context.Background()
	for run := 0; run < 2; run++ {
		if err := handle.Store.withOwnerConn(baseCtx, func(conn *pgx.Conn) error {
			_, execErr := conn.Exec(baseCtx, statement)
			return execErr
		}); err != nil {
			t.Fatalf("re-execute migration 062 run %d: %v", run+1, err)
		}
	}
	schema := quoteIdentifier(handle.Schema)
	if err := handle.Store.withOwnerConn(baseCtx, func(conn *pgx.Conn) error {
		var approvalColumn int
		if err := conn.QueryRow(baseCtx, fmt.Sprintf(`
			SELECT COUNT(*)
			FROM information_schema.columns
			WHERE table_schema = '%s'
			  AND table_name = 'company_profile'
			  AND column_name = 'approval_required'`, strings.ReplaceAll(handle.Schema, "'", "''"))).
			Scan(&approvalColumn); err != nil {
			return err
		}
		if approvalColumn != 1 {
			return fmt.Errorf("company_profile.approval_required columns = %d; want 1", approvalColumn)
		}
		var constraintChecks int
		if err := conn.QueryRow(baseCtx, fmt.Sprintf(`
			SELECT COUNT(*)
			FROM pg_constraint
			WHERE conrelid = '%s.approval_requests'::regclass
			  AND contype IN ('c', 'u', 'f')`, schema)).Scan(&constraintChecks); err != nil {
			return err
		}
		if constraintChecks != 8 {
			return fmt.Errorf("approval_requests constraints = %d; want 8", constraintChecks)
		}
		var reviewConstraints int
		if err := conn.QueryRow(baseCtx, fmt.Sprintf(`
			SELECT COUNT(*)
			FROM pg_constraint
			WHERE conrelid = '%s.approval_reviews'::regclass
			  AND contype IN ('c', 'f')`, schema)).Scan(&reviewConstraints); err != nil {
			return err
		}
		if reviewConstraints != 4 {
			return fmt.Errorf("approval_reviews constraints = %d; want 4", reviewConstraints)
		}
		var indexCount int
		if err := conn.QueryRow(baseCtx, fmt.Sprintf(`
			SELECT COUNT(*)
			FROM pg_indexes
			WHERE schemaname = '%s'
			  AND indexname IN (
				'approval_requests_org_doc_idx',
				'approval_requests_org_status_team_idx',
				'approval_requests_org_submitter_idx',
				'approval_reviews_org_request_idx'
			  )`, strings.ReplaceAll(handle.Schema, "'", "''"))).Scan(&indexCount); err != nil {
			return err
		}
		if indexCount != 4 {
			return fmt.Errorf("approval indexes = %d; want 4", indexCount)
		}
		return nil
	}); err != nil {
		t.Fatalf("verify migration 062 schema: %v", err)
	}
}
