package store

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
)

func seedFinalizeQuotation(t *testing.T, database *Store, customerCode int, customerName, subject string) QuotationRecord {
	t.Helper()
	record, err := database.SaveRevision(testOrgCtx(t, database), RevisionDraft{
		CustomerCode:     int16(customerCode),
		CustomerName:     customerName,
		CustomerAddress:  "Jl. Billing 1",
		RecipientName:    "Budi Santoso",
		RecipientAddress: "Jl. Recipient 9",
		Subject:          subject,
		Incoterm:         "CIF",
		ValidityDays:     30,
		PaymentTermDays:  45,
		LeadTimeDays:     10,
		DiscountPercent:  0,
		TaxZone:          "FTZ",
		TaxType:          "Goods",
		Currency:         "USD",
		HTMLSnapshot:     "<html>finalize snapshot</html>",
		Items: []RevisionItem{
			{
				ItemNo:                1,
				Description:           "Priced widget",
				Qty:                   2,
				UoM:                   "Pc",
				UnitPrice:             100,
				MarginPercent:         0,
				MarginAmount:          0,
				OriginalTotal:         200,
				MarginalizedUnitPrice: 100,
				MarginalizedTotal:     200,
				ListUnitPrice:         100,
			},
			{
				ItemNo:                3,
				Description:           "Zero-value line",
				Qty:                   1,
				UoM:                   "Lot",
				UnitPrice:             0,
				MarginPercent:         0,
				MarginAmount:          0,
				OriginalTotal:         0,
				MarginalizedUnitPrice: 0,
				MarginalizedTotal:     0,
				ListUnitPrice:         0,
			},
		},
		Totals: RevisionTotals{
			OriginalSubtotal:          200,
			OriginalGrand:             200,
			MarginalizedSubtotal:      200,
			MarginalizedGrand:         200,
			MarginalizedGrandAfterTax: 200,
			CustomerGrandTotal:        200,
		},
	})
	if err != nil {
		t.Fatalf("seed finalize quotation %q: %v", subject, err)
	}
	return record
}

func createFinalizeDraft(t *testing.T, database *Store, ctx context.Context, user AuthUser, quotation QuotationRecord) PurchaseOrder {
	t.Helper()
	draft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create draft: %v", err)
	}
	return draft
}

func finalizeInput(draft PurchaseOrder, user AuthUser, number string) PurchaseOrderFinalize {
	items := make([]PurchaseOrderItem, len(draft.Items))
	for index, item := range draft.Items {
		item.LineNumber = index + 1
		items[index] = item
	}
	category := draft.BusinessCategory
	if category == "" {
		category = PurchaseOrderBusinessCategoryOthers
	}
	return PurchaseOrderFinalize{
		PurchaseOrderUpdate: PurchaseOrderUpdate{
			ID:                    draft.ID,
			BillingAddress:        draft.BillingAddress,
			DeliveryAddress:       draft.DeliveryAddress,
			ShipToCode:            draft.ShipToCode,
			ContactEmail:          draft.ContactEmail,
			ContactPhone:          draft.ContactPhone,
			PONumber:              number,
			PODate:                draft.PODate,
			ReceivedDate:          &draft.ReceivedDate,
			RequestedDeliveryDate: draft.RequestedDeliveryDate,
			PaymentTerms:          draft.PaymentTerms,
			Incoterms:             draft.Incoterms,
			BusinessCategory:      category,
			UpdatedBy:             user.ID,
			ExpectedVersion:       draft.Version,
			Items:                 items,
			DiscountPercent:       draft.DiscountPercent,
			AdjustmentMinor:       draft.AdjustmentMinor,
			AdjustmentReason:      draft.AdjustmentReason,
		},
		DocumentConfirmed: true,
	}
}

func revisionFingerprint(t *testing.T, database *Store, ctx context.Context, quotationID int64, revision int16) string {
	t.Helper()
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	var fingerprint string
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT md5(r::text)
		       || ':' || COALESCE((
		           SELECT md5(string_agg(i::text, ',' ORDER BY i.id))
		           FROM %s.quotation_revision_items i WHERE i.revision_id = r.id), '')
		       || ':' || COALESCE((
		           SELECT d.sha256 FROM %s.quotation_documents d WHERE d.revision_id = r.id), '')
		FROM %s.quotation_revisions r
		WHERE r.quotation_id = $1 AND r.revision_number = $2`,
		database.configSchema(), database.configSchema(), database.configSchema()),
		quotationID, revision).Scan(&fingerprint); err != nil {
		t.Fatalf("fingerprint revision: %v", err)
	}
	return fingerprint
}

func TestFinalizePurchaseOrderSavesTheRecordAndKeepsTheQuotation(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "Finalize")
	user := poTestUser(t, database)
	ctx := poContext(t, database)
	draft := createFinalizeDraft(t, database, ctx, user, quotation)
	before := revisionFingerprint(t, database, ctx, quotation.ID, quotation.RevisionNumber)

	input := finalizeInput(draft, user, "  PO-471  ")
	saved, err := database.FinalizePurchaseOrder(ctx, input)
	if err != nil {
		t.Fatalf("finalize: %v", err)
	}

	if saved.State != PurchaseOrderStateSaved {
		t.Errorf("state = %q; want saved", saved.State)
	}
	if saved.PONumber != "PO-471" {
		t.Errorf("number = %q; want the trimmed PO-471", saved.PONumber)
	}
	if saved.SavedAt == nil || saved.SavedBy == nil || *saved.SavedBy != user.ID {
		t.Errorf("saved actor/time = %v/%v; want %d with a time", saved.SavedAt, saved.SavedBy, user.ID)
	}
	if !saved.PDFAbsentConfirmed {
		t.Error("the no-PDF confirmation was not recorded")
	}
	if saved.GrandTotalMinor != 200 {
		t.Errorf("grand = %d; want the printed 200", saved.GrandTotalMinor)
	}

	if after := revisionFingerprint(t, database, ctx, quotation.ID, quotation.RevisionNumber); after != before {
		t.Errorf("the final save rewrote the quotation revision:\nbefore %s\nafter  %s", before, after)
	}

	if _, err := updateDraft(t, database, ctx, PurchaseOrderUpdate{
		ID: draft.ID, UpdatedBy: user.ID, Items: input.Items,
	}); !errors.Is(err, ErrPurchaseOrderNotDraft) {
		t.Errorf("update after save = %v; want ErrPurchaseOrderNotDraft", err)
	}
	if _, err := database.FinalizePurchaseOrder(ctx, input); !errors.Is(err, ErrPurchaseOrderVersionConflict) {
		t.Errorf("stale finalize = %v; want ErrPurchaseOrderVersionConflict", err)
	}
	current := input
	current.ExpectedVersion = saved.Version
	if _, err := database.FinalizePurchaseOrder(ctx, current); !errors.Is(err, ErrPurchaseOrderNotDraft) {
		t.Errorf("second finalize = %v; want ErrPurchaseOrderNotDraft", err)
	}
}

func TestFinalizePurchaseOrderRequiresTheFinalSaveMinimum(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize_min")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "Minimum")
	user := poTestUser(t, database)
	ctx := poContext(t, database)

	draft := createFinalizeDraft(t, database, ctx, user, quotation)
	blankNumber := finalizeInput(draft, user, "   \t ")
	if _, err := database.FinalizePurchaseOrder(ctx, blankNumber); !errors.Is(err, ErrPurchaseOrderIncomplete) {
		t.Fatalf("blank number error = %v; want ErrPurchaseOrderIncomplete", err)
	}

	emptyDraft, err := updateDraft(t, database, ctx, PurchaseOrderUpdate{
		ID: draft.ID, UpdatedBy: user.ID, PONumber: "PO-EMPTY", Items: []PurchaseOrderItem{},
	})
	if err != nil {
		t.Fatalf("empty draft update: %v", err)
	}
	if _, err := database.FinalizePurchaseOrder(ctx, finalizeInput(emptyDraft, user, "PO-EMPTY")); !errors.Is(err, ErrPurchaseOrderIncomplete) {
		t.Fatalf("zero lines error = %v; want ErrPurchaseOrderIncomplete", err)
	}

	reloaded, err := database.GetPurchaseOrder(ctx, draft.ID)
	if err != nil {
		t.Fatalf("reload: %v", err)
	}
	if reloaded.State != PurchaseOrderStateDraft || reloaded.SavedAt != nil {
		t.Errorf("a refused final save changed the record: %+v", reloaded)
	}
	if len(reloaded.Items) != 0 {
		t.Errorf("zero-line draft reopened with %d lines; want 0", len(reloaded.Items))
	}
}

func TestFinalizePurchaseOrderRequiresAUniqueNumberPerCustomer(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize_number")
	firstQuote := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "First")
	secondQuote := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "Second")
	otherQuote := seedFinalizeQuotation(t, database, 3, "PT. Other Buyer", "Other customer")
	user := poTestUser(t, database)
	ctx := poContext(t, database)

	first := createFinalizeDraft(t, database, ctx, user, firstQuote)
	second := createFinalizeDraft(t, database, ctx, user, secondQuote)
	other := createFinalizeDraft(t, database, ctx, user, otherQuote)

	secondSavedDraft, err := updateDraft(t, database, ctx, PurchaseOrderUpdate{
		ID: second.ID, UpdatedBy: user.ID, PONumber: "PO-471", Items: second.Items,
	})
	if err != nil {
		t.Fatalf("draft number: %v", err)
	}
	savedFirst, err := database.FinalizePurchaseOrder(ctx, finalizeInput(first, user, " PO-471 "))
	if err != nil {
		t.Fatalf("first finalize: %v", err)
	}
	if savedFirst.PONumber != "PO-471" {
		t.Fatalf("first number = %q", savedFirst.PONumber)
	}

	secondInput := finalizeInput(second, user, "po-471")
	secondInput.ExpectedVersion = secondSavedDraft.Version
	if _, err := database.FinalizePurchaseOrder(ctx, secondInput); !errors.Is(err, ErrPurchaseOrderNumberTaken) {
		t.Fatalf("case variant error = %v; want ErrPurchaseOrderNumberTaken", err)
	}
	reloaded, err := database.GetPurchaseOrder(ctx, second.ID)
	if err != nil {
		t.Fatalf("reload second: %v", err)
	}
	if reloaded.State != PurchaseOrderStateDraft || reloaded.SavedAt != nil {
		t.Errorf("refused duplicate changed the draft: %+v", reloaded)
	}

	if _, err := database.FinalizePurchaseOrder(ctx, finalizeInput(other, user, "PO-471")); err != nil {
		t.Fatalf("different customer finalize: %v", err)
	}
}

func TestFinalizePurchaseOrderNumberRaceHasOneWinner(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize_race")
	firstQuote := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "Race one")
	secondQuote := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "Race two")
	user := poTestUser(t, database)
	ctx := poContext(t, database)
	first := createFinalizeDraft(t, database, ctx, user, firstQuote)
	second := createFinalizeDraft(t, database, ctx, user, secondQuote)

	inputs := []PurchaseOrderFinalize{
		finalizeInput(first, user, "PO-RACE"),
		finalizeInput(second, user, "po-race"),
	}
	errs := make([]error, len(inputs))
	var wait sync.WaitGroup
	for index := range inputs {
		wait.Add(1)
		go func(index int) {
			defer wait.Done()
			_, errs[index] = database.FinalizePurchaseOrder(ctx, inputs[index])
		}(index)
	}
	wait.Wait()

	successes, refused := 0, 0
	for _, err := range errs {
		switch {
		case err == nil:
			successes++
		case errors.Is(err, ErrPurchaseOrderNumberTaken):
			refused++
		default:
			t.Fatalf("race error = %v; want a success or ErrPurchaseOrderNumberTaken", err)
		}
	}
	if successes != 1 || refused != 1 {
		t.Fatalf("race = %d successes / %d refusals; want exactly one winner", successes, refused)
	}

	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	var saved int
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.purchase_orders WHERE state = 'saved' AND po_number_key = 'po-race'",
		database.configSchema())).Scan(&saved); err != nil {
		t.Fatalf("count saved: %v", err)
	}
	if saved != 1 {
		t.Errorf("saved rows with the key = %d; want 1", saved)
	}
}

func TestFinalizePurchaseOrderTreatsDifferenceChoicesAsAdvisory(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize_diff")
	user := poTestUser(t, database)
	ctx := poContext(t, database)

	quotation := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "Differences")
	draft := createFinalizeDraft(t, database, ctx, user, quotation)
	changedTerms := finalizeInput(draft, user, "PO-DIFF")
	changedTerms.PaymentTerms = "30 days after delivery"
	saved, err := database.FinalizePurchaseOrder(ctx, changedTerms)
	if err != nil {
		t.Fatalf("advisory difference finalize: %v", err)
	}
	if saved.PaymentTerms != "30 days after delivery" {
		t.Errorf("saved terms = %q; want the entered wording", saved.PaymentTerms)
	}

	badQuotation := seedFinalizeQuotation(t, database, 3, "PT. Buyer Two", "Differences bad")
	bad := createFinalizeDraft(t, database, ctx, user, badQuotation)
	malformed := finalizeInput(bad, user, "PO-DIFF-BAD")
	malformed.PaymentTerms = "30 days after delivery"
	malformed.Decisions = []PurchaseOrderDecision{
		{Key: "header:paymentTerms", Choice: "bogus"},
	}
	if _, err := database.FinalizePurchaseOrder(ctx, malformed); !errors.Is(err, ErrPurchaseOrderUnresolvedDifference) {
		t.Fatalf("malformed choice error = %v; want ErrPurchaseOrderUnresolvedDifference", err)
	}

	legacyQuotation := seedFinalizeQuotation(t, database, 4, "PT. Buyer Three", "Differences legacy")
	legacy := createFinalizeDraft(t, database, ctx, user, legacyQuotation)
	legacyInput := finalizeInput(legacy, user, "PO-DIFF-LEGACY")
	legacyInput.PaymentTerms = "30 days after delivery"
	legacyInput.Decisions = []PurchaseOrderDecision{
		{Key: "header:paymentTerms", Choice: PurchaseOrderChoiceQuotation},
		{Key: "header:incoterms", Choice: PurchaseOrderChoicePO},
	}
	if _, err := database.FinalizePurchaseOrder(ctx, legacyInput); err != nil {
		t.Fatalf("stale legacy decision finalize: %v", err)
	}
}

func TestFinalizePurchaseOrderTreatsMissingExtraAndStaleAcknowledgementsAsAdvisory(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize_lines")
	user := poTestUser(t, database)
	ctx := poContext(t, database)

	lines := []PurchaseOrderItem{{
		LineNumber:      1,
		QuotationItemNo: intPointer(1),
		Description:     "Priced widget",
		QuantityScaled:  20000,
		UoM:             "Pc",
		UnitPriceMinor:  100,
	}, {
		LineNumber:     2,
		Description:    "Freight",
		QuantityScaled: 10000,
		UoM:            "Lot",
		UnitPriceMinor: 0,
	}}

	quotation := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "Lines")
	draft := createFinalizeDraft(t, database, ctx, user, quotation)
	input := finalizeInput(draft, user, "PO-LINES")
	input.Items = lines
	if _, err := database.FinalizePurchaseOrder(ctx, input); err != nil {
		t.Fatalf("advisory missing/extra lines finalize: %v", err)
	}

	staleQuotation := seedFinalizeQuotation(t, database, 3, "PT. Buyer Two", "Lines stale")
	stale := createFinalizeDraft(t, database, ctx, user, staleQuotation)
	staleInput := finalizeInput(stale, user, "PO-LINES-STALE")
	staleInput.Items = lines
	staleInput.AcknowledgedMissing = []string{"99"}
	staleInput.AcknowledgedExtra = []int{99}
	if _, err := database.FinalizePurchaseOrder(ctx, staleInput); err != nil {
		t.Fatalf("stale acknowledgements finalize: %v", err)
	}
}

func TestFinalizePurchaseOrderRefusesDuplicateMatches(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize_dupe")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "Duplicate")
	user := poTestUser(t, database)
	ctx := poContext(t, database)
	draft := createFinalizeDraft(t, database, ctx, user, quotation)

	input := finalizeInput(draft, user, "PO-DUPE")
	input.Items = []PurchaseOrderItem{{
		LineNumber:      1,
		QuotationItemNo: intPointer(1),
		Description:     "Priced widget",
		QuantityScaled:  20000,
		UoM:             "Pc",
		UnitPriceMinor:  100,
	}, {
		LineNumber:      2,
		QuotationItemNo: intPointer(1),
		Description:     "Priced widget again",
		QuantityScaled:  10000,
		UoM:             "Pc",
		UnitPriceMinor:  0,
	}}
	input.AcknowledgedMissing = []string{"3"}
	if _, err := database.FinalizePurchaseOrder(ctx, input); !errors.Is(err, ErrPurchaseOrderUnresolvedDifference) {
		t.Fatalf("duplicate match error = %v; want refusal", err)
	}
}

func TestFinalizePurchaseOrderKeepsThePurchaseOrdersOwnTotal(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize_own_total")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "Own total")
	user := poTestUser(t, database)
	ctx := poContext(t, database)
	draft := createFinalizeDraft(t, database, ctx, user, quotation)

	input := finalizeInput(draft, user, "PO-OWN-TOTAL")
	input.Items = append(input.Items, PurchaseOrderItem{
		LineNumber:     3,
		Description:    "Freight",
		QuantityScaled: 10000,
		UoM:            "Lot",
		UnitPriceMinor: 50,
	})
	input.AcknowledgedExtra = []int{3}
	saved, err := database.FinalizePurchaseOrder(ctx, input)
	if err != nil {
		t.Fatalf("finalize with an acknowledged extra line: %v", err)
	}
	if saved.GrandTotalMinor != 250 {
		t.Errorf("saved grand = %d; want the purchase order's own 250", saved.GrandTotalMinor)
	}
	if saved.AdjustmentMinor != 0 || saved.AdjustmentReason != "" {
		t.Errorf("adjustment = %d/%q; want none",
			saved.AdjustmentMinor, saved.AdjustmentReason)
	}
}

func TestFinalizePurchaseOrderIgnoresARetiredDocumentAdjustment(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize_document_adjustment")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "Document adjustment")
	user := poTestUser(t, database)
	ctx := poContext(t, database)
	draft := createFinalizeDraft(t, database, ctx, user, quotation)

	input := finalizeInput(draft, user, "PO-DOC-ADJUSTMENT")
	input.Items = append(input.Items, PurchaseOrderItem{
		LineNumber:     3,
		Description:    "Freight",
		QuantityScaled: 10000,
		UoM:            "Lot",
		UnitPriceMinor: 50,
	})
	input.AcknowledgedExtra = []int{3}
	input.AdjustmentMinor = 10
	input.AdjustmentReason = "Customer PO document printed 260.00"
	saved, err := database.FinalizePurchaseOrder(ctx, input)
	if err != nil {
		t.Fatalf("finalize with a retired adjustment: %v", err)
	}
	if saved.GrandTotalMinor != 250 || saved.AdjustmentMinor != 0 {
		t.Errorf("saved total = %d adjustment = %d; want the order's own 250 and no adjustment",
			saved.GrandTotalMinor, saved.AdjustmentMinor)
	}
	if saved.AdjustmentReason != "" {
		t.Errorf("saved reason = %q; want it discarded", saved.AdjustmentReason)
	}
}

func TestFinalizePurchaseOrderRequiresTheNoPDFConfirmation(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize_pdf")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "PDF")
	user := poTestUser(t, database)
	ctx := poContext(t, database)
	draft := createFinalizeDraft(t, database, ctx, user, quotation)

	input := finalizeInput(draft, user, "PO-PDF")
	input.DocumentConfirmed = false
	if _, err := database.FinalizePurchaseOrder(ctx, input); !errors.Is(err, ErrPurchaseOrderPDFConfirmationRequired) {
		t.Fatalf("unconfirmed error = %v; want ErrPurchaseOrderPDFConfirmationRequired", err)
	}
	stillDraft, err := database.GetPurchaseOrder(ctx, draft.ID)
	if err != nil {
		t.Fatalf("reload: %v", err)
	}
	if stillDraft.State != PurchaseOrderStateDraft || stillDraft.PDFAbsentConfirmed {
		t.Errorf("the unconfirmed save wrote something: %+v", stillDraft)
	}

	input.DocumentConfirmed = true
	saved, err := database.FinalizePurchaseOrder(ctx, input)
	if err != nil {
		t.Fatalf("confirmed finalize: %v", err)
	}
	if !saved.PDFAbsentConfirmed {
		t.Error("the confirmation is not recorded on the saved record")
	}
}

func TestGetPurchaseOrderReviewReturnsTheExactSource(t *testing.T) {
	database := openTestSchema(t, "vera_po_review_load")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "Review")
	user := poTestUser(t, database)
	ctx := poContext(t, database)
	draft := createFinalizeDraft(t, database, ctx, user, quotation)

	review, err := database.GetPurchaseOrderReview(ctx, draft.ID)
	if err != nil {
		t.Fatalf("review: %v", err)
	}
	if review.Order.ID != draft.ID || review.Order.State != PurchaseOrderStateDraft {
		t.Errorf("review order = %+v; want the draft", review.Order)
	}
	if review.Source.Currency != "USD" || review.Source.PaymentTerms != "45 days" ||
		review.Source.Incoterms != "CIF" {
		t.Errorf("source header = %q/%q/%q; want USD/45 days/CIF",
			review.Source.Currency, review.Source.PaymentTerms, review.Source.Incoterms)
	}
	if review.Source.PrintedGrandTotalMinor != 200 ||
		review.Source.PrintedSubtotalMinor != 200 ||
		review.Source.PrintedPpnMinor != 0 {
		t.Errorf("printed totals = %d/%d/%d; want 200/200/0",
			review.Source.PrintedSubtotalMinor, review.Source.PrintedPpnMinor,
			review.Source.PrintedGrandTotalMinor)
	}
	if len(review.Source.Lines) != 2 {
		t.Fatalf("source lines = %+v; want 2", review.Source.Lines)
	}
	if review.Source.Lines[0].Label() != "1" || review.Source.Lines[0].QuantityScaled != 20000 ||
		review.Source.Lines[0].UnitPriceMinor != 100 || review.Source.Lines[0].Description != "Priced widget" {
		t.Errorf("source line 1 = %+v", review.Source.Lines[0])
	}
	if review.Source.Lines[1].Label() != "3" || review.Source.Lines[1].UnitPriceMinor != 0 {
		t.Errorf("source line 3 = %+v", review.Source.Lines[1])
	}
	if review.DocumentState != PurchaseOrderDocumentNone {
		t.Errorf("document state = %q; want %q", review.DocumentState, PurchaseOrderDocumentNone)
	}

	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	var otherOrg string
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		"INSERT INTO %s.organizations (name) VALUES ('Review Other') RETURNING id::text",
		database.configSchema())).Scan(&otherOrg); err != nil {
		t.Fatalf("insert other org: %v", err)
	}
	if _, err := database.GetPurchaseOrderReview(
		ContextWithOrg(testOrgCtx(t, database), otherOrg), draft.ID); !errors.Is(err, ErrPurchaseOrderNotFound) {
		t.Errorf("org B review = %v; want ErrPurchaseOrderNotFound", err)
	}
}

func TestFinalizePurchaseOrderIsOrganizationScoped(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize_org")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "Scoped")
	user := poTestUser(t, database)
	ctx := poContext(t, database)
	draft := createFinalizeDraft(t, database, ctx, user, quotation)

	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	var otherOrg string
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		"INSERT INTO %s.organizations (name) VALUES ('Finalize Other') RETURNING id::text",
		database.configSchema())).Scan(&otherOrg); err != nil {
		t.Fatalf("insert other org: %v", err)
	}
	input := finalizeInput(draft, user, "PO-ORG")
	if _, err := database.FinalizePurchaseOrder(
		ContextWithOrg(testOrgCtx(t, database), otherOrg), input); !errors.Is(err, ErrPurchaseOrderNotFound) {
		t.Errorf("org B finalize = %v; want ErrPurchaseOrderNotFound", err)
	}
	if reloaded, err := database.GetPurchaseOrder(ctx, draft.ID); err != nil ||
		reloaded.State != PurchaseOrderStateDraft {
		t.Errorf("a refused cross-org save changed the draft: %+v / %v", reloaded, err)
	}
}

func TestFinalizePurchaseOrderRefusesACorruptedSourceLink(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize_corrupt")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "Corrupt")
	user := poTestUser(t, database)
	ctx := poContext(t, database)
	draft := createFinalizeDraft(t, database, ctx, user, quotation)
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(
		"UPDATE %s.purchase_orders SET currency = 'EUR' WHERE id = $1",
		database.configSchema()), draft.ID); err != nil {
		t.Fatalf("corrupt currency: %v", err)
	}
	corrupted, err := database.GetPurchaseOrder(ctx, draft.ID)
	if err != nil {
		t.Fatalf("reopen corrupted record: %v", err)
	}
	if _, err := database.GetPurchaseOrderReview(ctx, draft.ID); !errors.Is(err, ErrPurchaseOrderSourceCurrencyMismatch) {
		t.Fatalf("review currency mismatch = %v; want ErrPurchaseOrderSourceCurrencyMismatch", err)
	}
	if _, err := database.FinalizePurchaseOrder(ctx, finalizeInput(corrupted, user, "PO-EUR")); !errors.Is(err, ErrPurchaseOrderSourceCurrencyMismatch) {
		t.Fatalf("finalize currency mismatch = %v; want ErrPurchaseOrderSourceCurrencyMismatch", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		"UPDATE %s.purchase_orders SET currency = 'USD' WHERE id = $1",
		database.configSchema()), draft.ID); err != nil {
		t.Fatalf("restore currency: %v", err)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(
		"UPDATE %s.purchase_orders SET source_revision = 99 WHERE id = $1",
		database.configSchema()), draft.ID); err != nil {
		t.Fatalf("corrupt revision: %v", err)
	}
	missing, err := database.GetPurchaseOrder(ctx, draft.ID)
	if err != nil {
		t.Fatalf("reopen missing-revision record: %v", err)
	}
	if _, err := database.GetPurchaseOrderReview(ctx, draft.ID); !errors.Is(err, ErrPurchaseOrderSourceNotFound) {
		t.Fatalf("review missing revision = %v; want ErrPurchaseOrderSourceNotFound", err)
	}
	if _, err := database.FinalizePurchaseOrder(ctx, finalizeInput(missing, user, "PO-REV")); !errors.Is(err, ErrPurchaseOrderSourceNotFound) {
		t.Fatalf("finalize missing revision = %v; want ErrPurchaseOrderSourceNotFound", err)
	}
}

func TestPurchaseOrderDraftCopiesTheRowDiscountedBaseline(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize_seed")
	record, err := database.SaveRevision(testOrgCtx(t, database), RevisionDraft{
		CustomerCode:     2,
		CustomerName:     "PT. Buyer",
		CustomerAddress:  "Jl. Billing 1",
		RecipientName:    "Budi Santoso",
		RecipientAddress: "Jl. Recipient 9",
		Subject:          "Discounted source",
		Incoterm:         "CIF",
		ValidityDays:     30,
		PaymentTermDays:  45,
		LeadTimeDays:     10,
		DiscountPercent:  0,
		TaxZone:          "FTZ",
		TaxType:          "Goods",
		Currency:         "USD",
		HTMLSnapshot:     "<html>discount snapshot</html>",
		Items: []RevisionItem{{
			ItemNo:                1,
			Description:           "Discounted widget",
			Qty:                   2,
			UoM:                   "Pc",
			UnitPrice:             100,
			OriginalTotal:         200,
			MarginalizedUnitPrice: 114,
			MarginalizedTotal:     228,
			ListUnitPrice:         120,
			DiscountEnabled:       true,
			DiscountPercent:       5,
		}},
		Totals: RevisionTotals{
			OriginalSubtotal:          200,
			OriginalGrand:             200,
			MarginalizedSubtotal:      240,
			MarginalizedDiscount:      12,
			MarginalizedGrand:         228,
			MarginalizedGrandAfterTax: 228,
			CustomerGrandTotal:        228,
		},
	})
	if err != nil {
		t.Fatalf("seed discounted quotation: %v", err)
	}
	user := poTestUser(t, database)
	ctx := poContext(t, database)
	draft := createFinalizeDraft(t, database, ctx, user, record)

	if draft.DiscountPercent != 0 || draft.DiscountMinor != 0 {
		t.Errorf("whole-PO discount = %d (%d minor); want the retired zero",
			draft.DiscountPercent, draft.DiscountMinor)
	}
	if draft.SubtotalMinor != 228 || draft.GrandTotalMinor != 228 {
		t.Errorf("PO totals = subtotal %d / grand %d; want 228/228",
			draft.SubtotalMinor, draft.GrandTotalMinor)
	}
	if draft.PrintedSubtotalMinor != 240 || draft.PrintedDiscountMinor != 12 ||
		draft.PrintedGrandTotalMinor != 228 {
		t.Errorf("printed snapshot = %d/%d/%d; want 240/12/228",
			draft.PrintedSubtotalMinor, draft.PrintedDiscountMinor,
			draft.PrintedGrandTotalMinor)
	}
	if len(draft.Items) != 1 {
		t.Fatalf("lines = %d; want 1", len(draft.Items))
	}
	if draft.Items[0].DiscountEnabled || draft.Items[0].DiscountPercent != 0 {
		t.Errorf("row discount = %v/%d; want none copied",
			draft.Items[0].DiscountEnabled, draft.Items[0].DiscountPercent)
	}
	if draft.Items[0].UnitPriceMinor != 114 {
		t.Errorf("unit price = %d; want the row-discounted baseline 114",
			draft.Items[0].UnitPriceMinor)
	}
	if draft.Items[0].QuotedUnitPriceMinor == nil || *draft.Items[0].QuotedUnitPriceMinor != 114 {
		t.Errorf("quoted baseline = %v; want 114", draft.Items[0].QuotedUnitPriceMinor)
	}
}

func seedLegacyHeaderQuotation(t *testing.T, database *Store, customerName, subject string) QuotationRecord {
	t.Helper()
	record, err := database.SaveRevision(testOrgCtx(t, database), RevisionDraft{
		CustomerCode:     2,
		CustomerName:     customerName,
		CustomerAddress:  "Jl. Billing 1",
		RecipientName:    "Budi Santoso",
		RecipientAddress: "Jl. Recipient 9",
		Subject:          subject,
		Incoterm:         "CIF",
		ValidityDays:     30,
		PaymentTermDays:  45,
		LeadTimeDays:     10,
		DiscountPercent:  0,
		TaxZone:          "FTZ",
		TaxType:          "Goods",
		Currency:         "USD",
		HTMLSnapshot:     "<html>legacy header snapshot</html>",
		Items: []RevisionItem{{
			ItemNo:                1,
			Description:           "Legacy widget",
			Qty:                   2,
			UoM:                   "Pc",
			UnitPrice:             100,
			OriginalTotal:         200,
			MarginalizedUnitPrice: 100,
			MarginalizedTotal:     200,
			ListUnitPrice:         100,
		}},
		Totals: RevisionTotals{
			OriginalSubtotal:          200,
			OriginalGrand:             200,
			MarginalizedSubtotal:      200,
			MarginalizedGrand:         200,
			MarginalizedGrandAfterTax: 200,
			CustomerGrandTotal:        200,
		},
	})
	if err != nil {
		t.Fatalf("seed row-only revision for the legacy fixture: %v", err)
	}
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	if _, err := pool.Exec(testOrgCtx(t, database), fmt.Sprintf(`
		UPDATE %s.quotation_revisions
		SET discount_percent = 10
		WHERE quotation_id = $1 AND revision_number = $2`,
		database.configSchema()), record.ID, record.RevisionNumber); err != nil {
		t.Fatalf("write the legacy header discount: %v", err)
	}
	if _, err := pool.Exec(testOrgCtx(t, database), fmt.Sprintf(`
		UPDATE %s.quotation_revision_totals
		SET marginalized_discount = 20,
		    marginalized_grand_total = 180,
		    marginalized_grand_after_tax = 180,
		    customer_grand_total = 180
		WHERE revision_id = (
			SELECT id FROM %s.quotation_revisions
			WHERE quotation_id = $1 AND revision_number = $2)`,
		database.configSchema(), database.configSchema()),
		record.ID, record.RevisionNumber); err != nil {
		t.Fatalf("write the legacy printed totals: %v", err)
	}
	record.DiscountPercent = 10
	record.Totals.MarginalizedDiscount = 20
	record.Totals.MarginalizedGrand = 180
	record.Totals.MarginalizedGrandAfterTax = 180
	record.Totals.CustomerGrandTotal = 180
	return record
}

func TestQuotationAvailabilityReportsALegacyWholeOrderDiscount(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize_legacy_header")
	record := seedLegacyHeaderQuotation(t, database, "PT. Legacy Header", "Legacy header discount")
	ctx := poContext(t, database)
	availability, err := database.GetQuotationAvailability(ctx, record.ID)
	if err != nil {
		t.Fatalf("read legacy availability: %v", err)
	}
	if !availability.LegacyHeaderDiscount {
		t.Error("availability did not flag the stored whole-order discount")
	}
}

func TestLegacyHeaderRevisionRemainsReadable(t *testing.T) {
	database := openTestSchema(t, "vera_store_legacy_header_read")
	qctx := poContext(t, database)
	record := seedLegacyHeaderQuotation(t, database, "PT. Legacy Read", "Legacy readable")

	first, err := database.GetQuotation(qctx, record.ID, nil)
	if err != nil {
		t.Fatalf("read the legacy quotation: %v", err)
	}
	if first.DiscountPercent != 10 {
		t.Errorf("stored header discount = %d; want the historical 10", first.DiscountPercent)
	}
	if first.Totals.MarginalizedDiscount != 20 ||
		first.Totals.MarginalizedGrand != 180 ||
		first.Totals.CustomerGrandTotal != 180 {
		t.Errorf("stored totals = %d/%d/%d; want the historical 20/180/180",
			first.Totals.MarginalizedDiscount, first.Totals.MarginalizedGrand,
			first.Totals.CustomerGrandTotal)
	}
	second, err := database.GetQuotation(qctx, record.ID, nil)
	if err != nil {
		t.Fatalf("re-read the legacy quotation: %v", err)
	}
	if second.DiscountPercent != first.DiscountPercent ||
		second.Totals != first.Totals {
		t.Errorf("reading rewrote the historical revision: %+v -> %+v", first, second)
	}
}

func TestRowOnlyRevisionTotalsAreTheSumOfRows(t *testing.T) {
	database := openTestSchema(t, "vera_store_row_only_sums")
	qctx := poContext(t, database)
	saved, err := database.SaveRevision(testOrgCtx(t, database), RevisionDraft{
		CustomerCode:     2,
		CustomerName:     "PT. Row Only",
		CustomerAddress:  "Jl. Sum 1",
		RecipientName:    "Budi Santoso",
		RecipientAddress: "Jl. Recipient 1",
		Subject:          "Row-only sums",
		Incoterm:         "CIF",
		ValidityDays:     30,
		PaymentTermDays:  45,
		LeadTimeDays:     10,
		DiscountPercent:  0,
		TaxZone:          "FTZ",
		TaxType:          "Goods",
		Currency:         "USD",
		HTMLSnapshot:     "<html>row-only sums snapshot</html>",
		Items: []RevisionItem{
			{
				ItemNo: 1, Description: "Margined and discounted", Qty: 2, UoM: "Pc",
				UnitPrice: 150, MarginAmount: 35,
				OriginalTotal: 200, MarginalizedUnitPrice: 135, MarginalizedTotal: 270,
				ListUnitPrice: 150, DiscountAmount: 30,
				DiscountEnabled: true, DiscountPercent: 10,
			},
			{
				ItemNo: 2, Description: "Plain", Qty: 1, UoM: "Pc",
				UnitPrice: 50, OriginalTotal: 50,
				MarginalizedUnitPrice: 50, MarginalizedTotal: 50, ListUnitPrice: 50,
			},
		},
		Totals: RevisionTotals{
			OriginalSubtotal:          250,
			OriginalGrand:             250,
			MarginalizedSubtotal:      320,
			MarginalizedGrand:         320,
			MarginalizedGrandAfterTax: 320,
			ProfitAmount:              70,
			NettProfit:                70,
			CustomerGrandTotal:        320,
		},
	})
	if err != nil {
		t.Fatalf("save the row-only revision: %v", err)
	}
	record, err := database.GetQuotation(qctx, saved.ID, nil)
	if err != nil {
		t.Fatalf("read the row-only revision: %v", err)
	}

	var sell, cost, margin int64
	for _, item := range record.Items {
		sell += item.MarginalizedTotal
		cost += item.OriginalTotal
		margin += item.MarginAmount * item.Qty
	}
	if record.Totals.MarginalizedSubtotal != sell || record.Totals.MarginalizedGrand != sell {
		t.Errorf("stored sell = %d / grand %d; want the summed rows %d",
			record.Totals.MarginalizedSubtotal, record.Totals.MarginalizedGrand, sell)
	}
	if record.Totals.OriginalSubtotal != cost || record.Totals.OriginalGrand != cost {
		t.Errorf("stored cost = %d / grand %d; want the summed rows %d",
			record.Totals.OriginalSubtotal, record.Totals.OriginalGrand, cost)
	}
	if record.Totals.ProfitAmount != margin || record.Totals.NettProfit != margin {
		t.Errorf("stored profit = %d / nett %d; want the summed row margins %d",
			record.Totals.ProfitAmount, record.Totals.NettProfit, margin)
	}
	if record.Totals.MarginalizedDiscount != 0 || record.Totals.OriginalDiscount != 0 {
		t.Errorf("stored whole-order discounts = %d / %d; want the retired zero",
			record.Totals.MarginalizedDiscount, record.Totals.OriginalDiscount)
	}
}

func TestFinalizePurchaseOrderPersistsCorrectedMatches(t *testing.T) {
	database := openTestSchema(t, "vera_po_finalize_match")
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Buyer", "Matches")
	user := poTestUser(t, database)
	ctx := poContext(t, database)
	draft := createFinalizeDraft(t, database, ctx, user, quotation)

	one, three := 1, 3
	input := finalizeInput(draft, user, "PO-MATCH")
	input.Items = []PurchaseOrderItem{
		{
			LineNumber:      1,
			QuotationItemNo: &three,
			Description:     "Zero-value line",
			QuantityScaled:  10000,
			UoM:             "Lot",
			UnitPriceMinor:  0,
		},
		{
			LineNumber:      2,
			QuotationItemNo: &one,
			Description:     "Priced widget",
			QuantityScaled:  20000,
			UoM:             "Pc",
			UnitPriceMinor:  100,
		},
	}
	saved, err := database.FinalizePurchaseOrder(ctx, input)
	if err != nil {
		t.Fatalf("finalize corrected matches: %v", err)
	}
	if len(saved.Items) != 2 {
		t.Fatalf("saved lines = %d; want 2", len(saved.Items))
	}
	if saved.Items[0].LineNumber != 1 || saved.Items[0].QuotationItemNo == nil ||
		*saved.Items[0].QuotationItemNo != 3 || saved.Items[0].Description != "Zero-value line" {
		t.Errorf("saved line 1 = %+v; want line 1 matched to item 3", saved.Items[0])
	}
	if saved.Items[1].LineNumber != 2 || saved.Items[1].QuotationItemNo == nil ||
		*saved.Items[1].QuotationItemNo != 1 || saved.Items[1].Description != "Priced widget" {
		t.Errorf("saved line 2 = %+v; want line 2 matched to item 1", saved.Items[1])
	}
}
