package store

import (
	"errors"
	"testing"
	"time"

	"vera-app/backend/poreport"
)

func TestReconciliationKindBlocksOnlyDuplicateMatch(t *testing.T) {
	for _, kind := range []string{
		POReconciliationKindDifference,
		POReconciliationKindMissingLine,
		POReconciliationKindExtraLine,
		POReconciliationKindTaxBasis,
	} {
		if reconciliationKindBlocks(kind) {
			t.Errorf("reconciliationKindBlocks(%q) = true; want advisory", kind)
		}
	}
	if !reconciliationKindBlocks(POReconciliationKindDuplicateMatch) {
		t.Error("reconciliationKindBlocks(duplicate_match) = false; want blocking")
	}
}

func TestFinalizePurchaseOrderAllowsAdvisoryOutcomesAndReportsThem(t *testing.T) {
	database := openTestSchema(t, "vera_rc3_po_advisory_report")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Advisory Buyer", "Advisory report source",
		"IDR", "FTZ", []reportQuotationLine{
			{Description: "Bought line", UoM: "Pc", Qty: 5, Cost: 6_000, Sell: 10_000},
			{Description: "Unbought line", UoM: "Pc", Qty: 2, Cost: 6_000, Sell: 10_000},
		})

	saved := finalizeReportPO(t, database, ctx, user, quotation, "PO-RC3-ADVISORY", "2026-03-10",
		PurchaseOrderBusinessCategoryFm, func(input *PurchaseOrderFinalize) {
			input.PaymentTerms = "30 days after delivery"
			bought := input.Items[0]
			bought.QuantityScaled = 3 * QuantityScale
			bought.UnitPriceMinor = 9_000
			input.Items = []PurchaseOrderItem{
				bought,
				{
					Description:    "Freight surcharge",
					QuantityScaled: 2 * QuantityScale,
					UoM:            "Lot",
					UnitPriceMinor: 500_000,
					LineKind:       PurchaseOrderLineKindExtra,
				},
			}
		})
	if saved.State != PurchaseOrderStateSaved {
		t.Fatalf("saved state = %q; want saved", saved.State)
	}
	if len(saved.Items) != 2 || saved.Items[1].LineKind != PurchaseOrderLineKindExtra {
		t.Fatalf("saved lines = %+v; want the quoted line and the extra", saved.Items)
	}

	report := mustReport(t, database, ctx,
		reportQuery("2026-01-01", "2027-01-01", poreport.BucketYear, poreport.CategoryAll, "IDR"))
	if report.Totals.PoCount != 1 {
		t.Errorf("poCount = %d; want 1", report.Totals.PoCount)
	}
	if report.Totals.AmountMinor != 3*9_000+2*500_000 {
		t.Errorf("amount = %d; want %d", report.Totals.AmountMinor, 3*9_000+2*500_000)
	}
	if report.Totals.ExtraExpenseMinor != 2*500_000 {
		t.Errorf("extra expense = %d; want %d", report.Totals.ExtraExpenseMinor, 2*500_000)
	}
	if report.Pipeline.UnsoldAmountMinor != 4*10_000 || report.Pipeline.UnsoldMarginMinor != 4*(10_000-6_000) {
		t.Errorf("pipeline = %+v; want the 2 unbought + 2 missing units at 40000/16000", report.Pipeline)
	}
	if report.Variance.PriceLossMinor != 3*(10_000-9_000) {
		t.Errorf("price loss = %d; want %d", report.Variance.PriceLossMinor, 3*(10_000-9_000))
	}
}

func TestFinalizePurchaseOrderBlocksAnUnresolvedDuplicateSessionItem(t *testing.T) {
	database := openTestSchema(t, "vera_rc3_po_duplicate_item")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Duplicate Item", "Duplicate item source")
	draft := createFinalizeDraft(t, database, ctx, user, quotation)
	key := purchaseOrderLineKeyForRow(draft.Items[0].ID)
	saveLineItem(t, database, ctx, draft.ID, user.ID, lineMatchItem(t,
		"line:"+key+":match", "line:match", POReconciliationKindDuplicateMatch,
		"Line 1 match", strPointer(key), strPointer("3"), "3", nil,
		POReconciliationStatusUnresolved, ""))
	fresh, err := database.GetPurchaseOrder(ctx, draft.ID)
	if err != nil {
		t.Fatalf("reopen: %v", err)
	}
	if _, err := database.FinalizePurchaseOrder(ctx, finalizeInput(fresh, user, "PO-RC3-DUP-ITEM")); !errors.Is(err, ErrPurchaseOrderUnresolvedDifference) {
		t.Fatalf("finalize with an unresolved duplicate_match item = %v; want ErrPurchaseOrderUnresolvedDifference", err)
	}
}

func TestDraftLinkAllowsFullyBoughtAndRefusesClosedAndExpiredTargets(t *testing.T) {
	database := openTestSchema(t, "vera_rc3_po_link_safe")
	ctx := poContext(t, database)
	staff := poTestUser(t, database)

	full := seedLinkQuotation(t, database, repairQuotationOptions{
		CustomerCode: 2, CustomerName: "PT. Link Full", Subject: "Full target",
		Address: "Jl. Full", Currency: "IDR", TaxZone: "FTZ", TaxType: "Goods",
		UnitPrice: 200, PaymentTermDays: 45,
	})
	_ = savedPurchaseOrder(t, database, ctx, staff, full, "PO-RC3-FULL")
	draft := seedNeverLinkableDraft(t, database, staff, ctx, false)
	if _, err := database.PreviewPurchaseOrderDraftLink(ctx, draft.ID, full.ID, full.RevisionNumber); err != nil {
		t.Fatalf("preview a valid fully bought target = %v; want success", err)
	}
	linkedFull, err := database.LinkPurchaseOrderDraftSource(ctx, draftLinkInput(
		draft, full, staff, nil, nil, nil, ""))
	if err != nil {
		t.Fatalf("link a valid fully bought target = %v; want success", err)
	}
	if linkedFull.SourceState != PurchaseOrderSourceStateLive {
		t.Errorf("linked full source state = %q; want live", linkedFull.SourceState)
	}

	expired := seedLinkQuotation(t, database, repairQuotationOptions{
		CustomerCode: 5, CustomerName: "PT. Link Expired", Subject: "Expired target",
		Address: "Jl. Expired", Currency: "IDR", TaxZone: "FTZ", TaxType: "Goods",
		UnitPrice: 200, PaymentTermDays: 45,
	})
	setQuotationIssueWindow(t, database, expired.ID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 30)
	expiredDraft := seedNeverLinkableDraft(t, database, staff, ctx, false)
	dayAfter := time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)
	lateUpdate := blankDraftUpdate(expiredDraft, expiredDraft.Version, staff)
	lateUpdate.ReceivedDate = &dayAfter
	expiredDraft, err = database.UpdatePurchaseOrderDraft(ctx, lateUpdate)
	if err != nil {
		t.Fatalf("set late received date on draft: %v", err)
	}
	preview, err := database.PreviewPurchaseOrderDraftLink(
		ctx, expiredDraft.ID, expired.ID, expired.RevisionNumber)
	if err != nil {
		t.Fatalf("preview an expired target = %v; want a 200 warning", err)
	}
	if !preview.PastValidity || preview.ValidUntil == nil ||
		preview.ValidUntil.Format("2006-01-02") != "2026-03-31" ||
		preview.DaysPastValidity != 1 {
		t.Fatalf("expired preview warning = %+v; want 2026-03-31 one day past", preview)
	}
	_, err = database.LinkPurchaseOrderDraftSource(ctx, draftLinkInput(
		expiredDraft, expired, staff, nil, nil, nil, ""))
	var expiredErr *QuotationExpiredError
	if !errors.Is(err, ErrQuotationExpired) || !errors.As(err, &expiredErr) {
		t.Fatalf("link an expired target = %v; want *QuotationExpiredError", err)
	}
	if expiredErr.ValidUntil.Format("2006-01-02") != "2026-03-31" ||
		expiredErr.DaysPastValidity != 1 {
		t.Errorf("expired link error = %+v; want 2026-03-31 one day past", expiredErr)
	}
	unchanged, err := database.GetPurchaseOrder(ctx, expiredDraft.ID)
	if err != nil {
		t.Fatalf("re-read after the expired refusal: %v", err)
	}
	if unchanged.SourceState != PurchaseOrderSourceStateNever {
		t.Errorf("a refused expired link moved the draft to %q", unchanged.SourceState)
	}

	acceptedInput := draftLinkInput(unchanged, expired, staff, nil, nil, nil, "")
	acceptedInput.AcceptPastValidity = true
	acceptedInput.LateValidityNote = "Customer sent PO late"
	accepted, err := database.LinkPurchaseOrderDraftSource(ctx, acceptedInput)
	if err != nil {
		t.Fatalf("link an expired target with acceptance = %v; want success", err)
	}
	if accepted.SourceState != PurchaseOrderSourceStateLive ||
		accepted.LateValidityAcceptedAt == nil ||
		accepted.LateValidityAcceptedBy == nil ||
		*accepted.LateValidityAcceptedBy != staff.ID ||
		accepted.LateValidityDaysPast == nil ||
		*accepted.LateValidityDaysPast != 1 ||
		accepted.LateValidityNote != "Customer sent PO late" ||
		accepted.LateValidityReceivedDate == nil ||
		accepted.LateValidityReceivedDate.Format("2006-01-02") != "2026-04-01" ||
		accepted.LateValidityValidUntil == nil ||
		accepted.LateValidityValidUntil.Format("2006-01-02") != "2026-03-31" {
		t.Errorf("accepted expired link = %+v; want persisted late validity evidence", accepted)
	}

	boundaryBase := seedNeverLinkableDraft(t, database, staff, ctx, false)
	boundary := time.Date(2026, 3, 31, 0, 0, 0, 0, time.UTC)
	boundaryUpdate := blankDraftUpdate(boundaryBase, boundaryBase.Version, staff)
	boundaryUpdate.ReceivedDate = &boundary
	boundaryDraft, err := database.UpdatePurchaseOrderDraft(ctx, boundaryUpdate)
	if err != nil {
		t.Fatalf("set boundary received date on draft: %v", err)
	}
	if _, err := database.PreviewPurchaseOrderDraftLink(ctx, boundaryDraft.ID, expired.ID, expired.RevisionNumber); err != nil {
		t.Fatalf("preview on exact validUntil boundary = %v; want success", err)
	}
	boundaryLinked, err := database.LinkPurchaseOrderDraftSource(ctx, draftLinkInput(
		boundaryDraft, expired, staff, nil, nil, nil, ""))
	if err != nil {
		t.Fatalf("link on exact validUntil boundary = %v; want success", err)
	}
	if boundaryLinked.LateValidityDaysPast != nil || boundaryLinked.LateValidityAcceptedAt != nil ||
		boundaryLinked.LateValidityAcceptedBy != nil || boundaryLinked.LateValidityNote != "" ||
		boundaryLinked.LateValidityReceivedDate != nil || boundaryLinked.LateValidityValidUntil != nil {
		t.Errorf("boundary link carried late flags: %+v", boundaryLinked)
	}

	admin := quotationClosureAdmin(t, database)
	closed := seedLinkQuotation(t, database, repairQuotationOptions{
		CustomerCode: 3, CustomerName: "PT. Link Closed", Subject: "Closed target",
		Address: "Jl. Closed", Currency: "IDR", TaxZone: "FTZ", TaxType: "Goods",
		UnitPrice: 200, PaymentTermDays: 45,
	})
	if _, err := database.CloseQuotation(ctx, closed.ID, "customer cancelled the remainder", admin.ID); err != nil {
		t.Fatalf("close the target quotation: %v", err)
	}
	closedDraft := seedNeverLinkableDraft(t, database, staff, ctx, false)
	if _, err := database.PreviewPurchaseOrderDraftLink(ctx, closedDraft.ID, closed.ID, closed.RevisionNumber); !errors.Is(err, ErrQuotationClosed) {
		t.Fatalf("preview a closed target = %v; want ErrQuotationClosed", err)
	}
	closedInput := draftLinkInput(closedDraft, closed, staff, nil, nil, nil, "")
	closedInput.AcceptPastValidity = true
	if _, err := database.LinkPurchaseOrderDraftSource(ctx, closedInput); !errors.Is(err, ErrQuotationClosed) {
		t.Fatalf("link a closed target with acceptance = %v; want ErrQuotationClosed", err)
	}

	open := seedLinkQuotation(t, database, repairQuotationOptions{
		CustomerCode: 4, CustomerName: "PT. Link Open", Subject: "Open target",
		Address: "Jl. Open", Currency: "IDR", TaxZone: "FTZ", TaxType: "Goods",
		UnitPrice: 200, PaymentTermDays: 45,
	})
	_ = createFinalizeDraft(t, database, ctx, staff, open)
	openDraft := seedNeverLinkableDraft(t, database, staff, ctx, false)
	linked, err := database.LinkPurchaseOrderDraftSource(ctx, draftLinkInput(
		openDraft, open, staff, nil, nil, nil, ""))
	if err != nil {
		t.Fatalf("link while another draft holds allocations = %v; want success", err)
	}
	if linked.SourceState != PurchaseOrderSourceStateLive {
		t.Errorf("linked source state = %q; want live", linked.SourceState)
	}
}

func TestLegacyQuotationKindSurvivesDraftLinkFinalizeAndCorrection(t *testing.T) {
	database := openTestSchema(t, "vera_rc3_po_legacy_kind")
	ctx := poContext(t, database)
	user := poTestUser(t, database)

	draft := createBlankDraft(t, database, ctx, user)
	update := blankDraftUpdate(draft, draft.Version, user)
	update.Items[0].LineKind = ""
	saved, err := database.UpdatePurchaseOrderDraft(ctx, update)
	if err != nil {
		t.Fatalf("save legacy line: %v", err)
	}
	if len(saved.Items) != 1 || saved.Items[0].LineKind != PurchaseOrderLineKindQuotation ||
		saved.Items[0].QuotationItemNo != nil || saved.Items[0].QuotationSubNo != nil {
		t.Fatalf("saved legacy line = %+v; want quotation with null references", saved.Items)
	}

	resave := blankDraftUpdate(saved, saved.Version, user)
	resave.PONumber = "CUSTOMER-PO-LEGACY-2"
	resave.Items = saved.Items
	resaved, err := database.UpdatePurchaseOrderDraft(ctx, resave)
	if err != nil {
		t.Fatalf("resave legacy line: %v", err)
	}
	if resaved.Items[0].LineKind != PurchaseOrderLineKindQuotation {
		t.Fatalf("draft save changed the legacy kind to %q", resaved.Items[0].LineKind)
	}

	quotation := seedLinkQuotation(t, database, repairQuotationOptions{
		CustomerCode: 2, CustomerName: "PT. Legacy Kind", Subject: "Legacy link",
		Address: "Jl. Legacy", Currency: "IDR", TaxZone: "FTZ", TaxType: "Goods",
		UnitPrice: 200, PaymentTermDays: 45,
	})
	linked, err := database.LinkPurchaseOrderDraftSource(ctx, draftLinkInput(
		resaved, quotation, user, nil, nil, nil, ""))
	if err != nil {
		t.Fatalf("link legacy draft: %v", err)
	}
	if linked.Items[0].LineKind != PurchaseOrderLineKindQuotation ||
		linked.Items[0].QuotationItemNo != nil {
		t.Fatalf("link changed the legacy kind/reference: %+v", linked.Items[0])
	}

	finalized, err := database.FinalizePurchaseOrder(ctx, finalizeInput(linked, user, "PO-RC3-LEGACY"))
	if err != nil {
		t.Fatalf("finalize legacy line: %v", err)
	}
	if finalized.Items[0].LineKind != PurchaseOrderLineKindQuotation ||
		finalized.Items[0].QuotationItemNo != nil {
		t.Fatalf("finalize changed the legacy kind/reference: %+v", finalized.Items[0])
	}

	corrected, err := database.CorrectPurchaseOrder(ctx,
		correctionFromSavedOrder(finalized, user, "keep the legacy quotation line"))
	if err != nil {
		t.Fatalf("correct legacy line: %v", err)
	}
	if corrected.Items[0].LineKind != PurchaseOrderLineKindQuotation ||
		corrected.Items[0].QuotationItemNo != nil {
		t.Fatalf("correction changed the legacy kind/reference: %+v", corrected.Items[0])
	}

	report := mustReport(t, database, ctx,
		reportQuery("2026-01-01", "2027-01-01", poreport.BucketYear, poreport.CategoryAll, "IDR"))
	if report.Totals.AmountMinor != 18_750 || report.Totals.UncostedMinor != 18_750 ||
		report.Totals.ExtraExpenseMinor != 0 {
		t.Errorf("legacy report = amount %d uncosted %d extra %d; want 18750/18750/0",
			report.Totals.AmountMinor, report.Totals.UncostedMinor, report.Totals.ExtraExpenseMinor)
	}
}

func TestSourceLessDraftContributesNothingToReportOrFulfillment(t *testing.T) {
	database := openTestSchema(t, "vera_rc3_po_source_less_report")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Source Less", "Saved source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Quoted line", UoM: "Pc", Qty: 2, Cost: 6_000, Sell: 10_000,
		}})
	finalizeReportPO(t, database, ctx, user, quotation, "PO-RC3-REPORT", "2026-03-10",
		PurchaseOrderBusinessCategoryFm, nil)

	before := mustReport(t, database, ctx,
		reportQuery("2026-01-01", "2027-01-01", poreport.BucketYear, poreport.CategoryAll, "IDR"))

	draft := createBlankDraft(t, database, ctx, user)
	update := blankDraftUpdate(draft, draft.Version, user)
	update.Items[0].Description = "Draft freight"
	update.Items[0].LineKind = PurchaseOrderLineKindExtra
	update.Items[0].UnitPriceMinor = 500_000
	if _, err := database.UpdatePurchaseOrderDraft(ctx, update); err != nil {
		t.Fatalf("save the source-less draft: %v", err)
	}

	after := mustReport(t, database, ctx,
		reportQuery("2026-01-01", "2027-01-01", poreport.BucketYear, poreport.CategoryAll, "IDR"))
	if after.Totals.PoCount != before.Totals.PoCount ||
		after.Totals.AmountMinor != before.Totals.AmountMinor ||
		after.Totals.ExtraExpenseMinor != before.Totals.ExtraExpenseMinor ||
		after.Totals.CostedMinor != before.Totals.CostedMinor {
		t.Errorf("source-less draft moved the report: before %+v after %+v",
			before.Totals, after.Totals)
	}
	if after.Totals.PoCount != 1 || after.Totals.AmountMinor != 20_000 ||
		after.Totals.ExtraExpenseMinor != 0 {
		t.Errorf("report totals = %+v; want only the saved 20000 PO", after.Totals)
	}

	page := mustFulfillment(t, database, fulfillmentQuery("IDR", "all", "", 1, 100))
	if page.Total != 1 || len(page.Quotations) != 1 ||
		page.Quotations[0].QuotationID != quotation.ID {
		t.Errorf("fulfillment = total %d %+v; want only the saved quotation %d",
			page.Total, page.Quotations, quotation.ID)
	}
}
