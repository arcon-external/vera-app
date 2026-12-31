package store

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
	"time"
)

func availabilityFor(t *testing.T, database *Store, ctx context.Context, quotationID int64) QuotationAvailability {
	t.Helper()
	availability, err := database.GetQuotationAvailability(ctx, quotationID)
	if err != nil {
		t.Fatalf("GetQuotationAvailability(%d): %v", quotationID, err)
	}
	return availability
}

func availabilityItem(t *testing.T, availability QuotationAvailability, itemNo int) QuotationAvailabilityItem {
	t.Helper()
	for _, item := range availability.Items {
		if item.QuotationItemNo == itemNo && item.QuotationSubNo == nil {
			return item
		}
	}
	t.Fatalf("availability has no item %d: %+v", itemNo, availability.Items)
	return QuotationAvailabilityItem{}
}

func finalizeAvailabilityQuantity(
	t *testing.T,
	database *Store,
	ctx context.Context,
	user AuthUser,
	quotation QuotationRecord,
	number string,
	quantity int64,
) PurchaseOrder {
	t.Helper()
	draft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create draft for %s: %v", number, err)
	}
	update := PurchaseOrderUpdate{
		ID:               draft.ID,
		BillingAddress:   draft.BillingAddress,
		DeliveryAddress:  draft.DeliveryAddress,
		ShipToCode:       draft.ShipToCode,
		ContactEmail:     draft.ContactEmail,
		ContactPhone:     draft.ContactPhone,
		PONumber:         draft.PONumber,
		Incoterms:        draft.Incoterms,
		PaymentTerms:     draft.PaymentTerms,
		PODate:           draft.PODate,
		ReceivedDate:     &draft.ReceivedDate,
		BusinessCategory: PurchaseOrderBusinessCategoryFm,
		Items:            append([]PurchaseOrderItem(nil), draft.Items...),
		UpdatedBy:        user.ID,
		ExpectedVersion:  draft.Version,
	}
	update.Items[0].QuantityScaled = quantity
	ready, err := database.UpdatePurchaseOrderDraft(ctx, update)
	if err != nil {
		t.Fatalf("set the %s quantity: %v", number, err)
	}
	input := finalizeInput(ready, user, number)
	input.BusinessCategory = PurchaseOrderBusinessCategoryFm
	if quantity != draft.Items[0].QuantityScaled {
		input.Decisions = []PurchaseOrderDecision{{
			Key: "line:1:quantity", Choice: PurchaseOrderChoicePO,
		}}
	}
	saved, err := database.FinalizePurchaseOrder(ctx, input)
	if err != nil {
		t.Fatalf("finalize %s: %v", number, err)
	}
	return saved
}

func TestQuotationAvailabilityOneToManyBoughtState(t *testing.T) {
	database := openTestSchema(t, "vera_po_651_many")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Many POs", "Ten unit source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Ten unit line", UoM: "Pc", Qty: 10, Cost: 100, Sell: 250,
		}})

	fresh := availabilityFor(t, database, ctx, quotation.ID)
	item := availabilityItem(t, fresh, 1)
	if item.QuotedQuantityScaled != 100_000 || item.RemainingQuantityScaled != 100_000 ||
		item.BoughtQuantityScaled != 0 || fresh.AllBought {
		t.Fatalf("fresh availability = %+v / allBought=%v; want all ten remaining",
			item, fresh.AllBought)
	}

	finalizeAvailabilityQuantity(t, database, ctx, user, quotation, "PO-651-A", 4*QuantityScale)
	afterFirst := availabilityFor(t, database, ctx, quotation.ID)
	item = availabilityItem(t, afterFirst, 1)
	if item.BoughtQuantityScaled != 4*QuantityScale {
		t.Errorf("bought after the first PO = %d; want 4 units", item.BoughtQuantityScaled)
	}
	if item.RemainingQuantityScaled != 6*QuantityScale {
		t.Errorf("remaining after four of ten = %d; want the 6-unit ghost",
			item.RemainingQuantityScaled)
	}
	if afterFirst.AllBought || afterFirst.SavedPOCount != 1 {
		t.Errorf("after the first PO = allBought %v / saved %d; want a live partial quotation",
			afterFirst.AllBought, afterFirst.SavedPOCount)
	}

	second, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create the second PO from the six-unit ghost: %v", err)
	}
	if second.Items[0].QuantityScaled != 6*QuantityScale {
		t.Errorf("second draft quantity = %d; want the six remaining units",
			second.Items[0].QuantityScaled)
	}
	secondInput := finalizeInput(second, user, "PO-651-B")
	secondInput.Decisions = []PurchaseOrderDecision{{
		Key: "line:1:quantity", Choice: PurchaseOrderChoicePO,
	}}
	if _, err := database.FinalizePurchaseOrder(ctx, secondInput); err != nil {
		t.Fatalf("finalize the second PO: %v", err)
	}
	afterSecond := availabilityFor(t, database, ctx, quotation.ID)
	item = availabilityItem(t, afterSecond, 1)
	if item.BoughtQuantityScaled != 10*QuantityScale || item.RemainingQuantityScaled != 0 {
		t.Errorf("after ten of ten = bought %d / remaining %d; want the quotation exhausted",
			item.BoughtQuantityScaled, item.RemainingQuantityScaled)
	}
	if !afterSecond.AllBought || afterSecond.SavedPOCount != 2 {
		t.Errorf("exhausted quotation = allBought %v / saved %d; want all bought by two POs",
			afterSecond.AllBought, afterSecond.SavedPOCount)
	}

	third, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create a repurchase draft on a valid all-bought quotation: %v", err)
	}
	if len(third.Items) != 1 || third.Items[0].QuantityScaled != 10*QuantityScale {
		t.Fatalf("repurchase draft items = %+v; want all leaves pre-filled with original quoted 10 units", third.Items)
	}
	thirdInput := finalizeInput(third, user, "PO-651-C")
	if _, err := database.FinalizePurchaseOrder(ctx, thirdInput); err != nil {
		t.Fatalf("finalize the repurchase PO: %v", err)
	}
	afterThird := availabilityFor(t, database, ctx, quotation.ID)
	item = availabilityItem(t, afterThird, 1)
	if item.BoughtQuantityScaled != 20*QuantityScale || item.RemainingQuantityScaled != 0 ||
		item.OverBoughtQuantityScaled != 10*QuantityScale {
		t.Errorf("after repurchase = bought %d / remaining %d / over-bought %d; want 20/0/10 units",
			item.BoughtQuantityScaled, item.RemainingQuantityScaled, item.OverBoughtQuantityScaled)
	}
	if !afterThird.AllBought || afterThird.SavedPOCount != 3 {
		t.Errorf("after repurchase = allBought %v / saved %d; want true / 3",
			afterThird.AllBought, afterThird.SavedPOCount)
	}
	report := mustReport(t, database, ctx,
		reportQuery("2026-01-01", "2027-01-01", "year", "all", "IDR"))
	if report.Variance.QuantityExtraIncomeAmountMinor != 10*250 ||
		report.Variance.QuantityExtraIncomeMarginMinor != 10*(250-100) {
		t.Errorf("repurchase quantity extra income = %d/%d; want %d/%d",
			report.Variance.QuantityExtraIncomeAmountMinor,
			report.Variance.QuantityExtraIncomeMarginMinor,
			10*250, 10*(250-100))
	}
}

func TestQuotationAvailabilityDraftsAreAdvisory(t *testing.T) {
	database := openTestSchema(t, "vera_po_651_drafts")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Drafts", "Draft advisory",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Draft line", UoM: "Pc", Qty: 10, Cost: 100, Sell: 250,
		}})

	for index := 0; index < 2; index++ {
		if _, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
			QuotationID:    quotation.ID,
			RevisionNumber: quotation.RevisionNumber,
			CreatedBy:      user.ID,
		}); err != nil {
			t.Fatalf("create advisory draft %d: %v", index+1, err)
		}
	}
	availability := availabilityFor(t, database, ctx, quotation.ID)
	item := availabilityItem(t, availability, 1)
	if item.DraftQuantityScaled != 20*QuantityScale {
		t.Errorf("draft quantity = %d; want both drafts counted as advisory",
			item.DraftQuantityScaled)
	}
	if item.BoughtQuantityScaled != 0 || item.RemainingQuantityScaled != 10*QuantityScale {
		t.Errorf("drafts reserved quantity: bought %d / remaining %d",
			item.BoughtQuantityScaled, item.RemainingQuantityScaled)
	}
	if availability.DraftPOCount != 2 || availability.AllBought {
		t.Errorf("draft state = %d drafts / allBought %v; want two advisory drafts",
			availability.DraftPOCount, availability.AllBought)
	}
}

func TestQuotationAvailabilityAcrossRevisions(t *testing.T) {
	database := openTestSchema(t, "vera_po_651_revisions")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	revisionZero := seedReportQuotation(t, database, 2, "PT. Revision", "Revision source",
		"IDR", "FTZ", []reportQuotationLine{
			{Description: "Kept line", UoM: "Pc", Qty: 10, Cost: 100, Sell: 250},
			{Description: "Removed line", UoM: "Pc", Qty: 5, Cost: 50, Sell: 80},
		})

	finalizeAvailabilityQuantity(t, database, ctx, user, revisionZero, "PO-651-REV", 4*QuantityScale)

	if _, err := database.SaveRevision(ctx, RevisionDraft{
		CustomerCode: 2, CustomerName: "PT. Revision", CustomerAddress: "Jl. Report Billing 1",
		RecipientName: "Budi Santoso", RecipientAddress: "Jl. Report Recipient 9",
		Subject: "Revision two", Incoterm: "CIF", ValidityDays: 30,
		PaymentTermDays: 45, LeadTimeDays: 10, TaxZone: "FTZ", TaxType: "Goods",
		Currency: "IDR", RevisionNumber: 1, QuoteNumber: revisionZero.QuoteNumber,
		HTMLSnapshot: "<html>revision two</html>",
		Items: []RevisionItem{
			{ItemNo: 1, Description: "Kept line", Qty: 12, UoM: "Pc", UnitPrice: 120,
				OriginalTotal: 1440, MarginalizedUnitPrice: 300, MarginalizedTotal: 3600,
				ListUnitPrice: 300},
			{ItemNo: 3, Description: "Added line", Qty: 3, UoM: "Pc", UnitPrice: 40,
				OriginalTotal: 120, MarginalizedUnitPrice: 90, MarginalizedTotal: 270,
				ListUnitPrice: 90},
		},
		Totals: RevisionTotals{
			OriginalSubtotal: 1560, OriginalGrand: 1560,
			MarginalizedSubtotal: 3870, MarginalizedGrand: 3870,
			MarginalizedGrandAfterTax: 3870, CustomerGrandTotal: 3870,
		},
	}); err != nil {
		t.Fatalf("issue revision one: %v", err)
	}

	latest := availabilityFor(t, database, ctx, revisionZero.ID)
	if latest.RevisionNumber != 1 || latest.LatestRevision != 1 {
		t.Fatalf("availability revision = %d (latest %d); want revision one",
			latest.RevisionNumber, latest.LatestRevision)
	}
	kept := availabilityItem(t, latest, 1)
	if kept.QuotedQuantityScaled != 12*QuantityScale ||
		kept.BoughtQuantityScaled != 4*QuantityScale ||
		kept.RemainingQuantityScaled != 8*QuantityScale {
		t.Errorf("revised kept line = quoted %d / bought %d / remaining %d; want 12/4/8",
			kept.QuotedQuantityScaled, kept.BoughtQuantityScaled, kept.RemainingQuantityScaled)
	}
	if kept.QuotedUnitPriceMinor != 300 {
		t.Errorf("revised baseline = %d; want the new 300 price", kept.QuotedUnitPriceMinor)
	}
	for _, item := range latest.Items {
		if item.QuotationItemNo == 2 {
			t.Errorf("removed item 2 still appears as a ghost: %+v", item)
		}
	}
	added := availabilityItem(t, latest, 3)
	if added.QuotedQuantityScaled != 3*QuantityScale || added.BoughtQuantityScaled != 0 ||
		added.RemainingQuantityScaled != 3*QuantityScale {
		t.Errorf("added item = quoted %d / bought %d / remaining %d; want 3/0/3",
			added.QuotedQuantityScaled, added.BoughtQuantityScaled, added.RemainingQuantityScaled)
	}

	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	var frozen int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT quoted_unit_price_minor FROM %s.purchase_order_allocations
		WHERE quotation_id = $1 AND quotation_item_no = 1
		ORDER BY id LIMIT 1`, database.configSchema()), revisionZero.ID).Scan(&frozen); err != nil {
		t.Fatalf("read the frozen baseline: %v", err)
	}
	if frozen != 250 {
		t.Errorf("saved allocation baseline = %d; want the revision-zero 250", frozen)
	}
}

func TestQuotationAvailabilityDeletingASavedPORestoresTheGhost(t *testing.T) {
	database := openTestSchema(t, "vera_po_651_delete")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	admin := deletionUser(t, database, "admin")
	quotation := seedReportQuotation(t, database, 2, "PT. Delete Ghost", "Delete source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Ghost line", UoM: "Pc", Qty: 10, Cost: 100, Sell: 250,
		}})
	saved := finalizeAvailabilityQuantity(t, database, ctx, user, quotation, "PO-651-DEL", 4*QuantityScale)

	before := availabilityFor(t, database, ctx, quotation.ID)
	if got := availabilityItem(t, before, 1).RemainingQuantityScaled; got != 6*QuantityScale {
		t.Fatalf("remaining before deletion = %d; want 6 units", got)
	}
	preview := previewFor(t, database, admin, DeletionTargetPurchaseOrder, saved.ID)
	if _, err := database.ConfirmDeletion(ctx, DeletionConfirmInput{
		TargetType: DeletionTargetPurchaseOrder, TargetID: saved.ID,
		Scope: DeletionScopeRecord, Reason: "cancel the order",
		TypedNumber: preview.DocumentNumber, ExpectedFingerprint: preview.Fingerprint,
		ActorID: admin.ID,
	}); err != nil {
		t.Fatalf("delete the saved PO: %v", err)
	}
	after := availabilityFor(t, database, ctx, quotation.ID)
	item := availabilityItem(t, after, 1)
	if item.BoughtQuantityScaled != 0 || item.RemainingQuantityScaled != 10*QuantityScale {
		t.Errorf("after deletion = bought %d / remaining %d; want the full ghost back",
			item.BoughtQuantityScaled, item.RemainingQuantityScaled)
	}
	if after.SavedPOCount != 0 || after.AllBought {
		t.Errorf("after deletion = saved %d / allBought %v; want a free quotation",
			after.SavedPOCount, after.AllBought)
	}
}

func TestFinalizeAllowsConcurrentRepurchaseOfValidQuotation(t *testing.T) {
	database := openTestSchema(t, "vera_po_651_finalize_race")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Race Exhaust", "Exhaustion race",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Race line", UoM: "Pc", Qty: 10, Cost: 100, Sell: 250,
		}})

	first, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID: quotation.ID, RevisionNumber: quotation.RevisionNumber, CreatedBy: user.ID,
	})
	if err != nil {
		t.Fatalf("create first draft: %v", err)
	}
	second, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID: quotation.ID, RevisionNumber: quotation.RevisionNumber, CreatedBy: user.ID,
	})
	if err != nil {
		t.Fatalf("create second draft: %v", err)
	}

	raceCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	inputs := []PurchaseOrderFinalize{
		finalizeInput(first, user, "PO-651-RACE-A"),
		finalizeInput(second, user, "PO-651-RACE-B"),
	}
	results := make([]error, len(inputs))
	var wait sync.WaitGroup
	start := make(chan struct{})
	for index := range inputs {
		wait.Add(1)
		go func(index int) {
			defer wait.Done()
			<-start
			_, results[index] = database.FinalizePurchaseOrder(raceCtx, inputs[index])
		}(index)
	}
	close(start)
	wait.Wait()

	for index, err := range results {
		if errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("finalize %d timed out under the quotation lock: %v", index+1, err)
		}
		if err != nil {
			t.Errorf("concurrent finalize %d error = %v; want success", index+1, err)
		}
	}
	availability := availabilityFor(t, database, ctx, quotation.ID)
	item := availabilityItem(t, availability, 1)
	if !availability.AllBought || availability.SavedPOCount != 2 {
		t.Errorf("after the race = allBought %v / saved %d; want true / 2",
			availability.AllBought, availability.SavedPOCount)
	}
	if item.BoughtQuantityScaled != 20*QuantityScale || item.OverBoughtQuantityScaled != 10*QuantityScale {
		t.Errorf("after concurrent repurchase = bought %d / over-bought %d; want 20/10 units",
			item.BoughtQuantityScaled, item.OverBoughtQuantityScaled)
	}
}

func TestDraftSaveRewritesAllocationsAndSnapshotsOverwrite(t *testing.T) {
	database := openTestSchema(t, "vera_po_651_draft_save")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Draft Save", "Draft save source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Draft save line", UoM: "Pc", Qty: 10, Cost: 100, Sell: 250,
		}})
	draft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create draft: %v", err)
	}
	before := readAllocations(t, database, ctx, draft.ID)["1.0"]
	if before.QuantityScaled != 10*QuantityScale {
		t.Fatalf("initial allocation quantity = %d; want the full ten units",
			before.QuantityScaled)
	}

	update := PurchaseOrderUpdate{
		ID:               draft.ID,
		BillingAddress:   draft.BillingAddress,
		DeliveryAddress:  draft.DeliveryAddress,
		ShipToCode:       draft.ShipToCode,
		ContactEmail:     draft.ContactEmail,
		ContactPhone:     draft.ContactPhone,
		PONumber:         draft.PONumber,
		Incoterms:        draft.Incoterms,
		PaymentTerms:     draft.PaymentTerms,
		PODate:           draft.PODate,
		ReceivedDate:     &draft.ReceivedDate,
		BusinessCategory: draft.BusinessCategory,
		Items:            append([]PurchaseOrderItem(nil), draft.Items...),
		UpdatedBy:        user.ID,
		ExpectedVersion:  draft.Version,
		Overwrite:        true,
	}
	update.Items[0].QuantityScaled = 4 * QuantityScale
	saved, err := database.UpdatePurchaseOrderDraft(ctx, update)
	if err != nil {
		t.Fatalf("save the reduced draft: %v", err)
	}

	after := readAllocations(t, database, ctx, saved.ID)["1.0"]
	if after.QuantityScaled != 4*QuantityScale {
		t.Errorf("allocation after the draft save = %d; want the edited four units",
			after.QuantityScaled)
	}
	if after.RevenueMinor != saved.Items[0].NetMinor {
		t.Errorf("draft allocation revenue = %d; want the saved line net %d",
			after.RevenueMinor, saved.Items[0].NetMinor)
	}
	availability := availabilityFor(t, database, ctx, quotation.ID)
	if got := availabilityItem(t, availability, 1).DraftQuantityScaled; got != 4*QuantityScale {
		t.Errorf("advisory draft quantity = %d; want the rewritten four units", got)
	}

	var correctionID int64
	if err := database.pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT id FROM %s.purchase_order_corrections
		WHERE purchase_order_id = $1 AND kind = $2
		ORDER BY id DESC LIMIT 1`, database.configSchema()),
		draft.ID, PurchaseOrderCorrectionKindDraftOverwrite).Scan(&correctionID); err != nil {
		t.Fatalf("read the overwrite correction: %v", err)
	}
	snapshot := readCorrectionAllocations(t, database, ctx, correctionID)
	if len(snapshot) != 1 {
		t.Fatalf("overwrite allocation snapshot = %d rows; want the replaced one", len(snapshot))
	}
	if snapshot[0].QuantityScaled != 10*QuantityScale ||
		snapshot[0].RevenueMinor != before.RevenueMinor {
		t.Errorf("overwrite snapshot = %+v; want the pre-edit allocation %+v",
			snapshot[0], before)
	}
}

func TestQuotationAvailabilitySplitPackageBoughtBySubItem(t *testing.T) {
	database := openTestSchema(t, "vera_po_651_subitems")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Sub Items", "Split package source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Installed package",
			UoM:         "Lot",
			Qty:         1,
			Cost:        0,
			Sell:        0,
			SubItems: []reportQuotationSub{
				{Description: "Mounting", UoM: "Pc", Qty: 2, Cost: 100, Sell: 200},
				{Description: "Cabling", UoM: "Pc", Qty: 3, Cost: 50, Sell: 90},
			},
		}})

	available := availabilityFor(t, database, ctx, quotation.ID)
	if len(available.Items) != 2 {
		t.Fatalf("split package leaves = %d; want the two priced sub-items", len(available.Items))
	}
	firstLeaf, ok := availabilityLeaf(available, 1, intPointer(1))
	if !ok {
		t.Fatalf("no availability leaf for 1.1: %+v", available.Items)
	}
	secondLeaf, ok := availabilityLeaf(available, 1, intPointer(2))
	if !ok {
		t.Fatalf("no availability leaf for 1.2: %+v", available.Items)
	}
	if firstLeaf.QuotedQuantityScaled != 2*QuantityScale ||
		secondLeaf.QuotedQuantityScaled != 3*QuantityScale {
		t.Errorf("split quantities = %d/%d; want 2/3 units",
			firstLeaf.QuotedQuantityScaled, secondLeaf.QuotedQuantityScaled)
	}

	firstPick := PurchaseOrderCreateItem{QuotationItemNo: 1, QuotationSubNo: intPointer(1)}
	firstDraft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		Items:          []PurchaseOrderCreateItem{firstPick},
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create the sub-item draft: %v", err)
	}
	if len(firstDraft.Items) != 1 || firstDraft.Items[0].QuotationSubNo == nil ||
		*firstDraft.Items[0].QuotationSubNo != 1 {
		t.Fatalf("sub-item draft lines = %+v; want only 2.1", firstDraft.Items)
	}
	if firstDraft.Items[0].QuantityScaled != 2*QuantityScale {
		t.Errorf("sub-item draft quantity = %d; want the two remaining units",
			firstDraft.Items[0].QuantityScaled)
	}
	firstInput := finalizeInput(firstDraft, user, "PO-651-SUB-A")
	firstInput.AcknowledgedMissing = []string{"1.2"}
	if _, err := database.FinalizePurchaseOrder(ctx, firstInput); err != nil {
		t.Fatalf("finalize the 2.1 purchase order: %v", err)
	}

	afterFirst := availabilityFor(t, database, ctx, quotation.ID)
	firstLeaf, _ = availabilityLeaf(afterFirst, 1, intPointer(1))
	secondLeaf, _ = availabilityLeaf(afterFirst, 1, intPointer(2))
	if firstLeaf.RemainingQuantityScaled != 0 {
		t.Errorf("2.1 remaining = %d; want the sub-item exhausted",
			firstLeaf.RemainingQuantityScaled)
	}
	if secondLeaf.RemainingQuantityScaled != 3*QuantityScale {
		t.Errorf("2.2 remaining = %d; want the three-unit ghost",
			secondLeaf.RemainingQuantityScaled)
	}
	if afterFirst.AllBought {
		t.Error("buying 2.1 alone marked the split package All bought")
	}

	secondPick := PurchaseOrderCreateItem{QuotationItemNo: 1, QuotationSubNo: intPointer(2)}
	secondDraft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		Items:          []PurchaseOrderCreateItem{secondPick},
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create the second sub-item draft: %v", err)
	}
	if len(secondDraft.Items) != 1 || secondDraft.Items[0].QuotationSubNo == nil ||
		*secondDraft.Items[0].QuotationSubNo != 2 ||
		secondDraft.Items[0].QuantityScaled != 3*QuantityScale {
		t.Fatalf("second sub-item draft = %+v; want 2.2 x 3", secondDraft.Items)
	}
	secondInput := finalizeInput(secondDraft, user, "PO-651-SUB-B")
	secondInput.AcknowledgedMissing = []string{"1.1"}
	if _, err := database.FinalizePurchaseOrder(ctx, secondInput); err != nil {
		t.Fatalf("finalize the 2.2 purchase order: %v", err)
	}
	final := availabilityFor(t, database, ctx, quotation.ID)
	if !final.AllBought {
		t.Errorf("split package after both sub-items = %+v; want All bought", final.Items)
	}
	repurchase, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create a repurchase draft on the all-bought split package: %v", err)
	}
	if len(repurchase.Items) != 2 ||
		repurchase.Items[0].QuantityScaled != 2*QuantityScale ||
		repurchase.Items[1].QuantityScaled != 3*QuantityScale {
		t.Errorf("split package repurchase items = %+v; want 1.1 x 2 and 1.2 x 3", repurchase.Items)
	}
	pickedRepurchase, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		Items:          []PurchaseOrderCreateItem{firstPick},
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("pick an already-bought sub-item for repurchase: %v", err)
	}
	if len(pickedRepurchase.Items) != 1 || pickedRepurchase.Items[0].QuotationSubNo == nil ||
		*pickedRepurchase.Items[0].QuotationSubNo != 1 ||
		pickedRepurchase.Items[0].QuantityScaled != 2*QuantityScale {
		t.Errorf("picked sub-item repurchase = %+v; want 1.1 x 2", pickedRepurchase.Items)
	}
}

func TestQuotationAvailabilityRevisionReductionIsOverBought(t *testing.T) {
	database := openTestSchema(t, "vera_po_651_overbought")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	rev0 := seedReportQuotation(t, database, 2, "PT. Over Bought", "Over bought source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Reduced line", UoM: "Pc", Qty: 10, Cost: 100, Sell: 250,
		}})
	finalizeAvailabilityQuantity(t, database, ctx, user, rev0, "PO-651-OVER", 4*QuantityScale)

	if _, err := database.SaveRevision(ctx, RevisionDraft{
		CustomerCode: 2, CustomerName: "PT. Over Bought", CustomerAddress: "Jl. Report Billing 1",
		RecipientName: "Budi Santoso", RecipientAddress: "Jl. Report Recipient 9",
		Subject: "Reduced revision", Incoterm: "CIF", ValidityDays: 30,
		PaymentTermDays: 45, LeadTimeDays: 10, TaxZone: "FTZ", TaxType: "Goods",
		Currency: "IDR", RevisionNumber: 1, QuoteNumber: rev0.QuoteNumber,
		HTMLSnapshot: "<html>reduced revision</html>",
		Items: []RevisionItem{{
			ItemNo: 1, Description: "Reduced line", Qty: 3, UoM: "Pc",
			UnitPrice: 100, OriginalTotal: 300, MarginalizedUnitPrice: 250,
			MarginalizedTotal: 750, ListUnitPrice: 250,
		}},
		Totals: RevisionTotals{
			OriginalSubtotal: 300, OriginalGrand: 300,
			MarginalizedSubtotal: 750, MarginalizedGrand: 750,
			MarginalizedGrandAfterTax: 750, CustomerGrandTotal: 750,
		},
	}); err != nil {
		t.Fatalf("issue the reduced revision: %v", err)
	}

	available := availabilityFor(t, database, ctx, rev0.ID)
	item := availabilityItem(t, available, 1)
	if item.QuotedQuantityScaled != 3*QuantityScale {
		t.Errorf("quoted after reduction = %d; want 3 units", item.QuotedQuantityScaled)
	}
	if item.BoughtQuantityScaled != 4*QuantityScale {
		t.Errorf("bought = %d; want the historical 4 units", item.BoughtQuantityScaled)
	}
	if item.RemainingQuantityScaled != 0 {
		t.Errorf("remaining = %d; want zero after the downward revision",
			item.RemainingQuantityScaled)
	}
	if item.OverBoughtQuantityScaled != QuantityScale {
		t.Errorf("over-bought = %d; want the one excess unit",
			item.OverBoughtQuantityScaled)
	}
	if !available.AllBought {
		t.Error("a downward revision below bought did not report All bought")
	}
}

func TestQuotationAvailabilityReportsClosure(t *testing.T) {
	database := openTestSchema(t, "vera_po_656_availability_closure")
	ctx := poContext(t, database)
	admin := quotationClosureAdmin(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Closure", "Availability closure",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Five unit line", UoM: "Pc", Qty: 5, Cost: 6_000, Sell: 10_000,
		}})

	fresh := availabilityFor(t, database, ctx, quotation.ID)
	if fresh.Closed || fresh.ClosedAt != nil || fresh.ClosedReason != "" {
		t.Fatalf("fresh availability reports closure %v/%v/%q; want open",
			fresh.Closed, fresh.ClosedAt, fresh.ClosedReason)
	}
	if fresh.ValidUntil == nil {
		t.Fatal("fresh availability has no ValidUntil; the expiry badge needs it")
	}
	if fresh.ExpiredUnclosed {
		t.Error("a freshly issued quotation is already reported expired")
	}

	if _, err := database.CloseQuotation(ctx, quotation.ID, "customer cancelled the remainder", admin.ID); err != nil {
		t.Fatalf("CloseQuotation: %v", err)
	}
	closed := availabilityFor(t, database, ctx, quotation.ID)
	if !closed.Closed || closed.ClosedAt == nil {
		t.Fatalf("closed availability = closed %v at %v; want the stored close",
			closed.Closed, closed.ClosedAt)
	}
	if closed.ClosedReason != "customer cancelled the remainder" {
		t.Errorf("closed reason = %q; want the stored reason", closed.ClosedReason)
	}
	if closed.ClosedByName != admin.DisplayName {
		t.Errorf("closed by = %q; want %q", closed.ClosedByName, admin.DisplayName)
	}
	if closed.ExpiredUnclosed {
		t.Error("a closed quotation is reported as expired-unclosed")
	}
}

func TestQuotationAvailabilityExpiresOnTheWIBCalendarBoundary(t *testing.T) {
	database := openTestSchema(t, "vera_po_656_availability_expiry")
	ctx := poContext(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Expiry", "Expiry source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "One unit line", UoM: "Pc", Qty: 1, Cost: 6_000, Sell: 10_000,
		}})
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	issuedAt := time.Date(2026, 3, 10, 17, 30, 0, 0, time.UTC)
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_revisions SET created_at = $2 WHERE quotation_id = $1`,
		database.configSchema()), quotation.ID, issuedAt); err != nil {
		t.Fatalf("age the issued revision: %v", err)
	}

	boundary, err := database.quotationAvailabilityAt(ctx, quotation.ID, -1,
		time.Date(2026, 4, 10, 16, 59, 0, 0, time.UTC))
	if err != nil {
		t.Fatalf("availability on the boundary day: %v", err)
	}
	if boundary.ValidUntil == nil ||
		!boundary.ValidUntil.Equal(time.Date(2026, 4, 10, 0, 0, 0, 0, time.UTC)) {
		t.Fatalf("validUntil = %v; want 2026-04-10", boundary.ValidUntil)
	}
	if boundary.ExpiredUnclosed {
		t.Error("the last valid day is already reported expired")
	}

	expired, err := database.quotationAvailabilityAt(ctx, quotation.ID, -1,
		time.Date(2026, 4, 10, 17, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatalf("availability after the boundary: %v", err)
	}
	if !expired.ExpiredUnclosed {
		t.Error("the day after the last valid day is not reported expired")
	}

	admin := quotationClosureAdmin(t, database)
	if _, err := database.CloseQuotation(ctx, quotation.ID, "customer cancelled", admin.ID); err != nil {
		t.Fatalf("CloseQuotation: %v", err)
	}
	closed, err := database.quotationAvailabilityAt(ctx, quotation.ID, -1,
		time.Date(2026, 4, 10, 17, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatalf("availability of the closed quotation: %v", err)
	}
	if !closed.Closed || closed.ExpiredUnclosed {
		t.Errorf("closed expired quotation = closed %v / expiredUnclosed %v; want true/false",
			closed.Closed, closed.ExpiredUnclosed)
	}
}

func TestQuotationAvailabilityExpiryFollowsTheSelectedRevision(t *testing.T) {
	database := openTestSchema(t, "vera_po_656_availability_expiry_latest")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Reissued", "Reissue source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "One unit line", UoM: "Pc", Qty: 1, Cost: 6_000, Sell: 10_000,
		}})
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_revisions SET created_at = $2 WHERE quotation_id = $1`,
		database.configSchema()), quotation.ID, time.Date(2020, 1, 1, 0, 0, 0, 0, time.UTC)); err != nil {
		t.Fatalf("age the first revision: %v", err)
	}
	aged := availabilityFor(t, database, ctx, quotation.ID)
	if !aged.ExpiredUnclosed {
		t.Fatal("the aged first revision is not reported expired")
	}

	if _, err := database.SaveRevision(ctx, RevisionDraft{
		CustomerCode: 2, CustomerName: "PT. Reissued", CustomerAddress: "Jl. Billing 1",
		RecipientName: "Budi Santoso", RecipientAddress: "Jl. Recipient 9",
		Subject: "Reissued", Incoterm: "CIF", ValidityDays: 30, PaymentTermDays: 45,
		LeadTimeDays: 10, TaxZone: "FTZ", TaxType: "Goods", Currency: "IDR",
		RevisionNumber: 1, QuoteNumber: quotation.QuoteNumber,
		HTMLSnapshot: "<html>reissued</html>",
		Items: []RevisionItem{{
			ItemNo: 1, Description: "One unit line", Qty: 1, UoM: "Pc",
			UnitPrice: 6_000, OriginalTotal: 6_000, MarginalizedUnitPrice: 10_000,
			MarginalizedTotal: 10_000, ListUnitPrice: 10_000,
		}},
		Totals: RevisionTotals{
			OriginalSubtotal: 6_000, OriginalGrand: 6_000,
			MarginalizedSubtotal: 10_000, MarginalizedGrand: 10_000,
			MarginalizedGrandAfterTax: 10_000, CustomerGrandTotal: 10_000,
		},
	}); err != nil {
		t.Fatalf("issue the reissued revision: %v", err)
	}

	latest := availabilityFor(t, database, ctx, quotation.ID)
	if latest.ExpiredUnclosed {
		t.Error("a fresh reissue did not reset the validity clock")
	}
	older, err := database.GetQuotationAvailabilityForRevision(ctx, quotation.ID, 0)
	if err != nil {
		t.Fatalf("GetQuotationAvailabilityForRevision: %v", err)
	}
	if !older.ExpiredUnclosed {
		t.Error("asking for an older expired revision did not report it expired")
	}
	if older.ValidUntil == nil || !older.ValidUntil.Equal(time.Date(2020, 1, 31, 0, 0, 0, 0, time.UTC)) {
		t.Errorf("older revision validUntil = %v; want 2020-01-31", older.ValidUntil)
	}

	if _, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: 0,
		CreatedBy:      user.ID,
	}); !errors.Is(err, ErrQuotationExpired) {
		t.Fatalf("create against the expired revision 0 = %v; want ErrQuotationExpired", err)
	}
	if _, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: 1,
		CreatedBy:      user.ID,
	}); err != nil {
		t.Fatalf("create against the fresh revision 1 = %v; want success", err)
	}
}

func TestCreatePurchaseOrderDraftPreFillsPartialAndRepurchaseQuantities(t *testing.T) {
	database := openTestSchema(t, "vera_po_764_prefill")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Prefill", "Two leaf prefill",
		"IDR", "FTZ", []reportQuotationLine{
			{Description: "Leaf one", UoM: "Pc", Qty: 5, Cost: 6_000, Sell: 10_000},
			{Description: "Leaf two", UoM: "Pc", Qty: 4, Cost: 3_000, Sell: 8_000},
		})

	firstDraft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create initial draft: %v", err)
	}
	firstFinalize := finalizeInput(firstDraft, user, "PO-764-PART-1")
	firstFinalize.Items[0].QuantityScaled = 5 * QuantityScale
	firstFinalize.Items[1].QuantityScaled = 1 * QuantityScale
	firstFinalize.Decisions = []PurchaseOrderDecision{{
		Key: "line:2:quantity", Choice: PurchaseOrderChoicePO,
	}}
	if _, err := database.FinalizePurchaseOrder(ctx, firstFinalize); err != nil {
		t.Fatalf("finalize partial PO: %v", err)
	}

	autoPartial, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create auto partial draft: %v", err)
	}
	if len(autoPartial.Items) != 1 || autoPartial.Items[0].QuotationItemNo == nil ||
		*autoPartial.Items[0].QuotationItemNo != 2 ||
		autoPartial.Items[0].QuantityScaled != 3*QuantityScale {
		t.Fatalf("auto partial draft = %+v; want only item 2 with remaining 3 units", autoPartial.Items)
	}

	pickedMixed, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		Items: []PurchaseOrderCreateItem{
			{QuotationItemNo: 1},
			{QuotationItemNo: 2},
		},
		CreatedBy: user.ID,
	})
	if err != nil {
		t.Fatalf("create mixed explicit draft: %v", err)
	}
	if len(pickedMixed.Items) != 2 ||
		pickedMixed.Items[0].QuantityScaled != 5*QuantityScale ||
		pickedMixed.Items[1].QuantityScaled != 3*QuantityScale {
		t.Fatalf("mixed explicit draft = %+v; want item 1 original 5 and item 2 remaining 3", pickedMixed.Items)
	}

	secondFinalize := finalizeInput(autoPartial, user, "PO-764-PART-2")
	secondFinalize.AcknowledgedMissing = []string{"1"}
	secondFinalize.Decisions = []PurchaseOrderDecision{{
		Key: "line:1:quantity", Choice: PurchaseOrderChoicePO,
	}}
	if _, err := database.FinalizePurchaseOrder(ctx, secondFinalize); err != nil {
		t.Fatalf("finalize remaining item 2: %v", err)
	}

	autoRepurchase, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create auto repurchase draft: %v", err)
	}
	if len(autoRepurchase.Items) != 2 ||
		autoRepurchase.Items[0].QuantityScaled != 5*QuantityScale ||
		autoRepurchase.Items[1].QuantityScaled != 4*QuantityScale {
		t.Fatalf("auto repurchase draft = %+v; want all leaves with original quoted 5 and 4", autoRepurchase.Items)
	}
}

func TestPurchaseOrderValidityChecksReceivedDateAtCreateAndFinalize(t *testing.T) {
	database := openTestSchema(t, "vera_po_764_validity")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Validity Gate", "Validity source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Valid line", UoM: "Pc", Qty: 2, Cost: 6_000, Sell: 10_000,
		}})
	setQuotationIssueWindow(t, database, quotation.ID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 30)

	if _, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		CreatedBy:      user.ID,
	}); !errors.Is(err, ErrQuotationExpired) {
		t.Fatalf("create with default today on expired quotation = %v; want ErrQuotationExpired", err)
	}

	dayAfter := time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)
	if _, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		ReceivedDate:   &dayAfter,
		CreatedBy:      user.ID,
	}); !errors.Is(err, ErrQuotationExpired) {
		t.Fatalf("create with receivedDate > validUntil = %v; want ErrQuotationExpired", err)
	}

	boundary := time.Date(2026, 3, 31, 0, 0, 0, 0, time.UTC)
	draft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		ReceivedDate:   &boundary,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create on the exact validUntil boundary = %v; want success", err)
	}

	expiredFinalize := finalizeInput(draft, user, "PO-764-LATE")
	expiredFinalize.ReceivedDate = &dayAfter
	if _, err := database.FinalizePurchaseOrder(ctx, expiredFinalize); !errors.Is(err, ErrQuotationExpired) {
		t.Fatalf("finalize with receivedDate > validUntil = %v; want ErrQuotationExpired", err)
	}

	validFinalize := finalizeInput(draft, user, "PO-764-BOUNDARY")
	validFinalize.ReceivedDate = &boundary
	if _, err := database.FinalizePurchaseOrder(ctx, validFinalize); err != nil {
		t.Fatalf("finalize on exact validUntil boundary = %v; want success", err)
	}

	earlier := time.Date(2026, 3, 15, 0, 0, 0, 0, time.UTC)
	backdated, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		ReceivedDate:   &earlier,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create with backdated receivedDate < validUntil = %v; want success", err)
	}
	backdatedFinalize := finalizeInput(backdated, user, "PO-764-EARLY")
	if _, err := database.FinalizePurchaseOrder(ctx, backdatedFinalize); err != nil {
		t.Fatalf("finalize backdated PO = %v; want success", err)
	}
}
