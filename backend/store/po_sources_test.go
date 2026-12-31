package store

import (
	"context"
	"errors"
	"fmt"
	"testing"
	"time"
)

func TestListPOSourceQuotationsRejectsAPageWhoseOffsetOverflows(t *testing.T) {
	database := openTestSchema(t, "vera_po_source_page_overflow")
	ctx := poContext(t, database)

	if _, _, err := database.ListPOSourceQuotations(ctx, 614891469123651722, "", false, 0); !errors.Is(err, ErrPOSourceInvalid) {
		t.Errorf("overflowing page error = %v; want ErrPOSourceInvalid", err)
	}

	rows, total, err := database.ListPOSourceQuotations(ctx, 614891469123651721, "", false, 0)
	if err != nil {
		t.Fatalf("largest representable page: %v", err)
	}
	if len(rows) != 0 || total != 0 {
		t.Errorf("boundary page = %d rows, total %d; want an empty page past the end",
			len(rows), total)
	}
}

func TestPOSourcePageOverflowErrorIsNotNotFound(t *testing.T) {
	database := openTestSchema(t, "vera_po_source_page_overflow_kind")
	ctx := poContext(t, database)

	_, _, err := database.ListPOSourceQuotations(ctx, 614891469123651722, "", false, 0)
	if errors.Is(err, ErrPOSourceNotFound) {
		t.Fatalf("overflowing page error = %v; must not be ErrPOSourceNotFound", err)
	}
}

func TestPOSourceOccupancyAnswersBoughtStateAcrossRevisions(t *testing.T) {
	database := openTestSchema(t, "vera_po_source_occupancy")
	quotation := seedPOQuotation(t, database, "PT. Buyer", "Occupancy")
	user := poTestUser(t, database)
	ctx := poContext(t, database)

	occupancy, err := database.GetPOSourceOccupancy(ctx, quotation.ID)
	if err != nil {
		t.Fatalf("get free occupancy: %v", err)
	}
	if occupancy.QuotationID != quotation.ID {
		t.Errorf("occupancy quotation = %d; want %d", occupancy.QuotationID, quotation.ID)
	}
	if occupancy.ActivePO != nil {
		t.Errorf("free quotation reported active PO %+v; want none", occupancy.ActivePO)
	}

	draft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create PO draft: %v", err)
	}
	occupancy, err = database.GetPOSourceOccupancy(ctx, quotation.ID)
	if err != nil {
		t.Fatalf("get draft occupancy: %v", err)
	}
	if occupancy.ActivePO == nil {
		t.Fatal("occupied quotation reported no active PO")
	}
	if occupancy.ActivePO.ID != draft.ID || occupancy.ActivePO.State != PurchaseOrderStateDraft {
		t.Errorf("active PO = %+v; want draft %d", occupancy.ActivePO, draft.ID)
	}

	if _, err := database.SaveRevision(ctx, RevisionDraft{
		CustomerCode: 2, CustomerName: "PT. Buyer", CustomerAddress: "Jl. Billing 1",
		RecipientName: "Budi Santoso", RecipientAddress: "Jl. Recipient 9",
		Subject: "Occupancy revision one", Incoterm: "CIF", ValidityDays: 30,
		PaymentTermDays: 45, LeadTimeDays: 10, TaxZone: "FTZ", TaxType: "Goods",
		Currency: "USD", RevisionNumber: 1, QuoteNumber: quotation.QuoteNumber,
		HTMLSnapshot: "<html>revision one</html>",
		Items: []RevisionItem{{
			ItemNo: 1, Description: "Priced widget", Qty: 2, UoM: "Pc",
			UnitPrice: 100, OriginalTotal: 200, MarginalizedUnitPrice: 100,
			MarginalizedTotal: 200, ListUnitPrice: 100,
		}},
		Totals: RevisionTotals{
			OriginalSubtotal: 200, OriginalGrand: 200,
			MarginalizedSubtotal: 200, MarginalizedGrand: 200,
			MarginalizedGrandAfterTax: 200, CustomerGrandTotal: 200,
		},
	}); err != nil {
		t.Fatalf("seed second revision: %v", err)
	}
	occupancy, err = database.GetPOSourceOccupancy(ctx, quotation.ID)
	if err != nil {
		t.Fatalf("get occupancy at revision one: %v", err)
	}
	if occupancy.ActivePO == nil || occupancy.ActivePO.ID != draft.ID {
		t.Errorf("active PO after a second revision = %+v; want the same draft %d",
			occupancy.ActivePO, draft.ID)
	}

	second, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: 1,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create the second draft: %v", err)
	}
	occupancy, err = database.GetPOSourceOccupancy(ctx, quotation.ID)
	if err != nil {
		t.Fatalf("get multi-draft occupancy: %v", err)
	}
	if occupancy.SavedPOCount != 0 || occupancy.DraftPOCount != 2 {
		t.Errorf("occupancy counts = %d saved / %d draft; want 0/2",
			occupancy.SavedPOCount, occupancy.DraftPOCount)
	}
	if occupancy.AllBought {
		t.Error("two advisory drafts made the quotation look fully bought")
	}
	if occupancy.ActivePO == nil || occupancy.ActivePO.ID != second.ID ||
		occupancy.ActivePO.State != PurchaseOrderStateDraft {
		t.Errorf("active PO = %+v; want the newest draft %d", occupancy.ActivePO, second.ID)
	}

	firstUpdate := PurchaseOrderUpdate{
		ID:                    draft.ID,
		BillingAddress:        draft.BillingAddress,
		DeliveryAddress:       draft.DeliveryAddress,
		ShipToCode:            draft.ShipToCode,
		ContactEmail:          draft.ContactEmail,
		ContactPhone:          draft.ContactPhone,
		PONumber:              draft.PONumber,
		Incoterms:             draft.Incoterms,
		PaymentTerms:          draft.PaymentTerms,
		PODate:                draft.PODate,
		RequestedDeliveryDate: draft.RequestedDeliveryDate,
		ReceivedDate:          &draft.ReceivedDate,
		BusinessCategory:      draft.BusinessCategory,
		Items:                 append([]PurchaseOrderItem(nil), draft.Items...),
		DiscountPercent:       draft.DiscountPercent,
		AdjustmentMinor:       draft.AdjustmentMinor,
		AdjustmentReason:      draft.AdjustmentReason,
		UpdatedBy:             user.ID,
	}
	firstUpdate.Items[0].QuantityScaled = QuantityScale
	if _, err := updateDraft(t, database, ctx, firstUpdate); err != nil {
		t.Fatalf("reduce the first draft: %v", err)
	}

	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`UPDATE %s.purchase_orders
		 SET state = 'saved', po_number = 'PO-499', po_number_key = 'po-499',
		     saved_at = NOW(), saved_by = $2
		 WHERE id = $1`, database.configSchema()),
		draft.ID, user.ID); err != nil {
		t.Fatalf("mark saved: %v", err)
	}
	occupancy, err = database.GetPOSourceOccupancy(ctx, quotation.ID)
	if err != nil {
		t.Fatalf("get saved occupancy: %v", err)
	}
	if occupancy.SavedPOCount != 1 || occupancy.DraftPOCount != 1 {
		t.Errorf("occupancy counts = %d saved / %d draft; want 1/1",
			occupancy.SavedPOCount, occupancy.DraftPOCount)
	}
	if occupancy.AllBought {
		t.Error("one saved partial PO made the quotation fully bought")
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`UPDATE %s.purchase_orders
		 SET state = 'saved', po_number = 'PO-499-B', po_number_key = 'po-499-b',
		     saved_at = NOW(), saved_by = $2
		 WHERE id = $1`, database.configSchema()),
		second.ID, user.ID); err != nil {
		t.Fatalf("mark the second saved: %v", err)
	}
	occupancy, err = database.GetPOSourceOccupancy(ctx, quotation.ID)
	if err != nil {
		t.Fatalf("get two-saved occupancy: %v", err)
	}
	if occupancy.SavedPOCount != 2 || occupancy.DraftPOCount != 0 {
		t.Errorf("occupancy counts = %d saved / %d draft; want 2/0",
			occupancy.SavedPOCount, occupancy.DraftPOCount)
	}
	if occupancy.ActivePO == nil || occupancy.ActivePO.ID != second.ID ||
		occupancy.ActivePO.State != PurchaseOrderStateSaved {
		t.Errorf("active PO = %+v; want the newest saved %d", occupancy.ActivePO, second.ID)
	}

}

func TestPOSourceOccupancyIsOrganizationScopedAndNamesAMissingQuotation(t *testing.T) {
	database := openTestSchema(t, "vera_po_source_occupancy_org")
	quotation := seedPOQuotation(t, database, "PT. Buyer", "Scoped occupancy")
	user := poTestUser(t, database)
	ctxA := poContext(t, database)
	if _, err := database.CreatePurchaseOrderDraft(ctxA, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		CreatedBy:      user.ID,
	}); err != nil {
		t.Fatalf("create in org A: %v", err)
	}

	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	var orgB string
	if err := pool.QueryRow(context.Background(), fmt.Sprintf(
		`INSERT INTO %s.organizations (name) VALUES ('Other Org') RETURNING id::text`,
		database.configSchema())).Scan(&orgB); err != nil {
		t.Fatalf("insert second org: %v", err)
	}
	ctxB := ContextWithOrg(context.Background(), orgB)

	occupancy, err := database.GetPOSourceOccupancy(ctxB, quotation.ID)
	if err != nil {
		t.Fatalf("get org B occupancy: %v", err)
	}
	if occupancy.ActivePO != nil {
		t.Errorf("org B saw org A's active PO: %+v", occupancy.ActivePO)
	}
	if occupancy.QuotationID != quotation.ID {
		t.Errorf("org B occupancy quotation = %d; want %d", occupancy.QuotationID, quotation.ID)
	}

	if _, err := database.GetPOSourceOccupancy(ctxA, quotation.ID+9999); !errors.Is(err, ErrPOSourceNotFound) {
		t.Errorf("unknown quotation error = %v; want ErrPOSourceNotFound", err)
	}
}

func TestMigration053ReplacesTheOneActivePOIndex(t *testing.T) {
	database := openTestSchema(t, "vera_po_651_index")
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	var oldExists, lookupExists bool
	if err := pool.QueryRow(context.Background(), `
		SELECT EXISTS (
			SELECT 1 FROM pg_indexes
			WHERE schemaname = $1 AND indexname = 'purchase_orders_active_quotation_idx'
		)`, database.config.Schema).Scan(&oldExists); err != nil {
		t.Fatalf("check the old index: %v", err)
	}
	if oldExists {
		t.Error("migration 053 left the one-active-PO unique index in place")
	}
	if err := pool.QueryRow(context.Background(), `
		SELECT EXISTS (
			SELECT 1 FROM pg_indexes
			WHERE schemaname = $1 AND indexname = 'purchase_orders_source_lookup_idx'
		)`, database.config.Schema).Scan(&lookupExists); err != nil {
		t.Fatalf("check the lookup index: %v", err)
	}
	if !lookupExists {
		t.Error("migration 053 did not create the source lookup index")
	}
}

func TestPOSourceRepairModeExcludesTheRepairedPOsAllocations(t *testing.T) {
	database := openTestSchema(t, "vera_po_651_repair_selector")
	ctx := poContext(t, database)
	staff := poTestUser(t, database)
	repairedQuotation := seedReportQuotation(t, database, 2, "PT. Repair Mode", "Repair mode source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Repair line", UoM: "Pc", Qty: 2, Cost: 100, Sell: 250,
		}})
	repairedPO := savedPurchaseOrder(t, database, ctx, staff, repairedQuotation, "PO-651-REPAIR-MODE")

	normal, _, err := database.ListPOSourceQuotations(ctx, 1, "", false, 0)
	if err != nil {
		t.Fatalf("normal selector: %v", err)
	}
	if len(normal) != 1 || !normal[0].AllBought {
		t.Fatalf("normal rows = %+v; want the quotation All bought", normal)
	}
	if visible, _, err := database.ListPOSourceQuotations(ctx, 1, "", true, 0); err != nil {
		t.Fatalf("normal hideUsed selector: %v", err)
	} else if len(visible) != 1 {
		t.Fatalf("normal hideUsed rows = %d; want the valid all-bought quotation visible", len(visible))
	}

	repair, _, err := database.ListPOSourceQuotations(ctx, 1, "", false, repairedPO.ID)
	if err != nil {
		t.Fatalf("repair-mode selector: %v", err)
	}
	if len(repair) != 1 {
		t.Fatalf("repair-mode rows = %d; want the repaired quotation", len(repair))
	}
	row := repair[0]
	if row.AllBought || row.RemainingLeafCount != row.LeafCount {
		t.Errorf("repair-mode row = %+v; want the quoted quantity restored", row)
	}
	if row.ActivePO == nil || row.ActivePO.ID != repairedPO.ID {
		t.Errorf("repair-mode active PO = %+v; want the record being repaired", row.ActivePO)
	}
	if visible, _, err := database.ListPOSourceQuotations(ctx, 1, "", true, repairedPO.ID); err != nil {
		t.Fatalf("repair-mode hidden selector: %v", err)
	} else if len(visible) != 1 {
		t.Errorf("repair-mode hideUsed rows = %d; want the repaired quotation visible", len(visible))
	}

	otherQuotation := seedReportQuotation(t, database, 3, "PT. Other Bought", "Other bought source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Other line", UoM: "Pc", Qty: 1, Cost: 100, Sell: 250,
		}})
	savedPurchaseOrder(t, database, ctx, staff, otherQuotation, "PO-651-OTHER-BOUGHT")
	repair, _, err = database.ListPOSourceQuotations(ctx, 1, "", false, repairedPO.ID)
	if err != nil {
		t.Fatalf("repair-mode selector with another PO: %v", err)
	}
	byID := map[int64]POSourceQuotation{}
	for _, candidate := range repair {
		byID[candidate.ID] = candidate
	}
	if row, ok := byID[repairedQuotation.ID]; !ok || row.AllBought {
		t.Errorf("repaired quotation = %+v; want it selectable", row)
	}
	if row, ok := byID[otherQuotation.ID]; !ok || !row.AllBought {
		t.Errorf("other bought quotation = %+v; want it still All bought", row)
	}
}

func posourceRowByID(t *testing.T, rows []POSourceQuotation, quotationID int64) POSourceQuotation {
	t.Helper()
	for _, row := range rows {
		if row.ID == quotationID {
			return row
		}
	}
	t.Fatalf("selector page has no quotation %d: %+v", quotationID, rows)
	return POSourceQuotation{}
}

func TestPOSourceOccupancyPropagatesClosureAndExpiry(t *testing.T) {
	database := openTestSchema(t, "vera_po_656_occupancy")
	ctx := poContext(t, database)
	admin := quotationClosureAdmin(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Occupancy", "Occupancy closure",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "One unit line", UoM: "Pc", Qty: 1, Cost: 6_000, Sell: 10_000,
		}})
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_revisions SET created_at = $2 WHERE quotation_id = $1`,
		database.configSchema()), quotation.ID, time.Now().AddDate(0, 0, -45)); err != nil {
		t.Fatalf("age the issued revision: %v", err)
	}

	expired, err := database.GetPOSourceOccupancy(ctx, quotation.ID)
	if err != nil {
		t.Fatalf("GetPOSourceOccupancy: %v", err)
	}
	if expired.Closed {
		t.Error("an open quotation reports Closed in the occupancy read")
	}
	if !expired.ExpiredUnclosed {
		t.Error("a revision 45 days past a 30-day validity is not reported expired-unclosed")
	}
	if expired.ValidUntil == nil {
		t.Error("the occupancy read has no ValidUntil; the badge needs it")
	}

	if _, err := database.CloseQuotation(ctx, quotation.ID, "customer cancelled", admin.ID); err != nil {
		t.Fatalf("CloseQuotation: %v", err)
	}
	closed, err := database.GetPOSourceOccupancy(ctx, quotation.ID)
	if err != nil {
		t.Fatalf("GetPOSourceOccupancy after close: %v", err)
	}
	if !closed.Closed || closed.ClosedAt == nil || closed.ClosedReason != "customer cancelled" {
		t.Errorf("occupancy closure = %v/%v/%q; want the stored close",
			closed.Closed, closed.ClosedAt, closed.ClosedReason)
	}
	if closed.ClosedByName != admin.DisplayName {
		t.Errorf("occupancy closed by = %q; want %q", closed.ClosedByName, admin.DisplayName)
	}
	if closed.ExpiredUnclosed {
		t.Error("a closed quotation still reports expired-unclosed in occupancy")
	}

	if _, err := database.ReopenQuotation(ctx, quotation.ID, admin.ID); err != nil {
		t.Fatalf("ReopenQuotation: %v", err)
	}
	reopened, err := database.GetPOSourceOccupancy(ctx, quotation.ID)
	if err != nil {
		t.Fatalf("GetPOSourceOccupancy after reopen: %v", err)
	}
	if reopened.Closed || !reopened.ExpiredUnclosed {
		t.Errorf("reopened occupancy = closed %v / expired %v; want the aged open state back",
			reopened.Closed, reopened.ExpiredUnclosed)
	}
}

func TestListPOSourceQuotationsPropagatesClosureAndExpiry(t *testing.T) {
	database := openTestSchema(t, "vera_po_656_selector")
	ctx := poContext(t, database)
	admin := quotationClosureAdmin(t, database)
	closedQuotation := seedReportQuotation(t, database, 2, "PT. Closed", "Closed selector row",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Five unit line", UoM: "Pc", Qty: 5, Cost: 6_000, Sell: 10_000,
		}})
	expiredQuotation := seedReportQuotation(t, database, 3, "PT. Expired", "Expired selector row",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Three unit line", UoM: "Pc", Qty: 3, Cost: 6_000, Sell: 10_000,
		}})
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_revisions SET created_at = $2 WHERE quotation_id = $1`,
		database.configSchema()), expiredQuotation.ID, time.Now().AddDate(0, 0, -45)); err != nil {
		t.Fatalf("age the expired revision: %v", err)
	}
	if _, err := database.CloseQuotation(ctx, closedQuotation.ID, "customer cancelled", admin.ID); err != nil {
		t.Fatalf("CloseQuotation: %v", err)
	}

	rows, _, err := database.ListPOSourceQuotations(ctx, 1, "", false, 0)
	if err != nil {
		t.Fatalf("ListPOSourceQuotations: %v", err)
	}
	closedRow := posourceRowByID(t, rows, closedQuotation.ID)
	if !closedRow.Closed || closedRow.ClosedAt == nil || closedRow.ClosedReason != "customer cancelled" {
		t.Errorf("closed selector row = %v/%v/%q; want the stored close",
			closedRow.Closed, closedRow.ClosedAt, closedRow.ClosedReason)
	}
	if closedRow.ExpiredUnclosed {
		t.Error("closed selector row is also reported expired-unclosed")
	}
	if closedRow.ValidUntil == nil {
		t.Error("closed selector row has no ValidUntil")
	}

	expiredRow := posourceRowByID(t, rows, expiredQuotation.ID)
	if expiredRow.Closed {
		t.Error("an open selector row is reported closed")
	}
	if !expiredRow.ExpiredUnclosed {
		t.Error("a revision 45 days past a 30-day validity is not reported expired-unclosed in the selector")
	}
	if expiredRow.ValidUntil == nil {
		t.Error("expired selector row has no ValidUntil")
	}

	filtered, _, err := database.ListPOSourceQuotations(ctx, 1, "", true, 0)
	if err != nil {
		t.Fatalf("ListPOSourceQuotations hideUsed: %v", err)
	}
	if len(filtered) != 1 || filtered[0].ID != closedQuotation.ID {
		t.Errorf("hideUsed rows = %+v; want only the closed quotation (expired-unclosed hidden)", filtered)
	}
}
