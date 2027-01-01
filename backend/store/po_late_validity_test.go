package store

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestMigration057LateValidityColumnsDefaultsAndShapeCheck(t *testing.T) {
	database := openTestSchema(t, "vera_po_057_migration")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedFinalizeQuotation(t, database, 2, "PT. Migration 057", "Late validity columns")
	saved := savedPurchaseOrder(t, database, ctx, user, quotation, "PO-057-MIGRATION")
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	schema := database.configSchema()
	var nullCount int
	var note string
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT (late_validity_accepted_at IS NULL)::int +
		       (late_validity_accepted_by IS NULL)::int +
		       (late_validity_days_past IS NULL)::int +
		       (late_validity_received_date IS NULL)::int +
		       (late_validity_valid_until IS NULL)::int,
		       late_validity_note
		FROM %s.purchase_orders WHERE id = $1`, schema), saved.ID).Scan(&nullCount, &note); err != nil {
		t.Fatalf("read default late validity columns: %v", err)
	}
	if nullCount != 5 || note != "" {
		t.Fatalf("default late validity columns = %d nulls / note %q; want all null and empty", nullCount, note)
	}
	shapeSQL := fmt.Sprintf(`
		UPDATE %s.purchase_orders SET
			late_validity_accepted_at = NOW(),
			late_validity_accepted_by = $2,
			late_validity_days_past = $3,
			late_validity_note = $4,
			late_validity_received_date = $5,
			late_validity_valid_until = $6
		WHERE id = $1`, schema)
	assertShapeViolation := func(name string, days int, note, received, valid string) {
		t.Helper()
		_, err := pool.Exec(ctx, shapeSQL, saved.ID, user.ID, days, note, received, valid)
		if err == nil {
			t.Fatalf("%s: shape check accepted the invalid row", name)
		}
		var pgErr *pgconn.PgError
		if !errors.As(err, &pgErr) || pgErr.ConstraintName != "purchase_orders_late_validity_shape_check" {
			t.Fatalf("%s: error = %v; want shape check violation", name, err)
		}
	}
	_, err = pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.purchase_orders SET late_validity_accepted_at = NOW()
		WHERE id = $1`, schema), saved.ID)
	if err == nil {
		t.Fatal("partial acceptance passed the shape check")
	}
	assertShapeViolation("days mismatch", 5, "late", "2026-04-01", "2026-03-31")
	assertShapeViolation("date order", 1, "late", "2026-03-31", "2026-03-31")
	validShape := fmt.Sprintf(`
		UPDATE %s.purchase_orders SET
			late_validity_accepted_at = NOW(),
			late_validity_accepted_by = $2,
			late_validity_days_past = 1,
			late_validity_note = 'late note',
			late_validity_received_date = '2026-04-01',
			late_validity_valid_until = '2026-03-31'
		WHERE id = $1`, schema)
	if _, err := pool.Exec(ctx, validShape, saved.ID, user.ID); err != nil {
		t.Fatalf("valid late validity shape: %v", err)
	}
	zeroShape := fmt.Sprintf(`
		UPDATE %s.purchase_orders SET
			late_validity_accepted_at = NULL,
			late_validity_accepted_by = NULL,
			late_validity_days_past = NULL,
			late_validity_note = '',
			late_validity_received_date = NULL,
			late_validity_valid_until = NULL
		WHERE id = $1`, schema)
	if _, err := pool.Exec(ctx, zeroShape, saved.ID); err != nil {
		t.Fatalf("zero late validity shape: %v", err)
	}
	reloaded, err := database.GetPurchaseOrder(ctx, saved.ID)
	if err != nil {
		t.Fatalf("reload had no late flags: %v", err)
	}
	if reloaded.LateValidityAcceptedAt != nil || reloaded.LateValidityAcceptedBy != nil ||
		reloaded.LateValidityDaysPast != nil || reloaded.LateValidityNote != "" ||
		reloaded.LateValidityReceivedDate != nil || reloaded.LateValidityValidUntil != nil {
		t.Fatalf("zero state reload = %+v; want no late flags", reloaded)
	}
}

func TestCreatePurchaseOrderDraftLateValidityOverrideAndBoundaries(t *testing.T) {
	database := openTestSchema(t, "vera_po_057_create")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Late Create", "Late create source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Late line", UoM: "Pc", Qty: 2, Cost: 6_000, Sell: 10_000,
		}})
	setQuotationIssueWindow(t, database, quotation.ID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 30)
	dayAfter := time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)
	_, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		ReceivedDate:   &dayAfter,
		CreatedBy:      user.ID,
	})
	var expired *QuotationExpiredError
	if !errors.Is(err, ErrQuotationExpired) || !errors.As(err, &expired) {
		t.Fatalf("late create error = %v; want *QuotationExpiredError", err)
	}
	if expired.ValidUntil.Format("2006-01-02") != "2026-03-31" ||
		expired.DaysPastValidity != 1 ||
		expired.QuotationID != quotation.ID ||
		expired.RevisionNumber != quotation.RevisionNumber {
		t.Errorf("late create error = %+v; want 2026-03-31 one day past", expired)
	}
	accepted, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:        quotation.ID,
		RevisionNumber:     quotation.RevisionNumber,
		ReceivedDate:       &dayAfter,
		CreatedBy:          user.ID,
		AcceptPastValidity: true,
		LateValidityNote:   "  Customer sent PO late  ",
	})
	if err != nil {
		t.Fatalf("accepted late create: %v", err)
	}
	if accepted.LateValidityAcceptedAt == nil || accepted.LateValidityAcceptedBy == nil ||
		*accepted.LateValidityAcceptedBy != user.ID ||
		accepted.LateValidityDaysPast == nil || *accepted.LateValidityDaysPast != 1 ||
		accepted.LateValidityNote != "Customer sent PO late" ||
		accepted.LateValidityReceivedDate == nil ||
		accepted.LateValidityReceivedDate.Format("2006-01-02") != "2026-04-01" ||
		accepted.LateValidityValidUntil == nil ||
		accepted.LateValidityValidUntil.Format("2006-01-02") != "2026-03-31" {
		t.Fatalf("accepted late create = %+v; want persisted late evidence", accepted)
	}
	reloaded, err := database.GetPurchaseOrder(ctx, accepted.ID)
	if err != nil {
		t.Fatalf("reload accepted late draft: %v", err)
	}
	if reloaded.LateValidityAcceptedAt == nil ||
		!reloaded.LateValidityAcceptedAt.Equal(*accepted.LateValidityAcceptedAt) ||
		reloaded.LateValidityNote != "Customer sent PO late" {
		t.Errorf("reloaded late fields = %+v; want round-trip", reloaded)
	}
	boundary := time.Date(2026, 3, 31, 0, 0, 0, 0, time.UTC)
	boundaryDraft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		ReceivedDate:   &boundary,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("boundary create: %v", err)
	}
	if boundaryDraft.LateValidityAcceptedAt != nil || boundaryDraft.LateValidityAcceptedBy != nil ||
		boundaryDraft.LateValidityDaysPast != nil || boundaryDraft.LateValidityNote != "" ||
		boundaryDraft.LateValidityReceivedDate != nil || boundaryDraft.LateValidityValidUntil != nil {
		t.Errorf("boundary create carried late flags: %+v", boundaryDraft)
	}
	earlier := time.Date(2026, 3, 15, 0, 0, 0, 0, time.UTC)
	earlierDraft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		ReceivedDate:   &earlier,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("backdated create: %v", err)
	}
	if earlierDraft.LateValidityAcceptedAt != nil || earlierDraft.LateValidityDaysPast != nil {
		t.Errorf("backdated create carried late flags: %+v", earlierDraft)
	}
	longNote := strings.Repeat("x", 501)
	if _, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:      quotation.ID,
		RevisionNumber:   quotation.RevisionNumber,
		ReceivedDate:     &dayAfter,
		CreatedBy:        user.ID,
		LateValidityNote: longNote,
	}); !errors.Is(err, ErrPurchaseOrderInvalid) {
		t.Fatalf("long note create error = %v; want ErrPurchaseOrderInvalid", err)
	}
}

func TestUpdatePurchaseOrderDraftLateValidityRequiresFreshAcceptanceAndClears(t *testing.T) {
	database := openTestSchema(t, "vera_po_057_update")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Late Update", "Late update source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Update line", UoM: "Pc", Qty: 2, Cost: 6_000, Sell: 10_000,
		}})
	setQuotationIssueWindow(t, database, quotation.ID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 30)
	boundary := time.Date(2026, 3, 31, 0, 0, 0, 0, time.UTC)
	draft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		ReceivedDate:   &boundary,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("boundary draft: %v", err)
	}
	dayAfter := time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)
	updateFor := func(order PurchaseOrder, version int64) PurchaseOrderUpdate {
		update := draftUpdate(order, user, order.Items, nil)
		update.ExpectedVersion = version
		return update
	}
	lateUpdate := updateFor(draft, draft.Version)
	lateUpdate.ReceivedDate = &dayAfter
	lateUpdate.PONumber = "PO-LATE-UPDATE"
	_, err = database.UpdatePurchaseOrderDraft(ctx, lateUpdate)
	var expired *QuotationExpiredError
	if !errors.Is(err, ErrQuotationExpired) || !errors.As(err, &expired) {
		t.Fatalf("late update error = %v; want *QuotationExpiredError", err)
	}
	if expired.ValidUntil.Format("2006-01-02") != "2026-03-31" || expired.DaysPastValidity != 1 {
		t.Errorf("late update error = %+v; want 2026-03-31 one day past", expired)
	}
	unchanged, err := database.GetPurchaseOrder(ctx, draft.ID)
	if err != nil {
		t.Fatalf("reload after refused update: %v", err)
	}
	if unchanged.Version != draft.Version || unchanged.LateValidityAcceptedAt != nil ||
		unchanged.PONumber == "PO-LATE-UPDATE" {
		t.Errorf("refused late update changed the row: %+v", unchanged)
	}
	acceptUpdate := updateFor(unchanged, unchanged.Version)
	acceptUpdate.ReceivedDate = &dayAfter
	acceptUpdate.PONumber = "PO-LATE-UPDATE"
	acceptUpdate.AcceptPastValidity = true
	acceptUpdate.LateValidityNote = "First late date"
	accepted, err := database.UpdatePurchaseOrderDraft(ctx, acceptUpdate)
	if err != nil {
		t.Fatalf("accepted late update: %v", err)
	}
	if accepted.Version != draft.Version+1 {
		t.Errorf("accepted update version = %d; want one bump to %d", accepted.Version, draft.Version+1)
	}
	if accepted.LateValidityAcceptedAt == nil || accepted.LateValidityAcceptedBy == nil ||
		*accepted.LateValidityAcceptedBy != user.ID ||
		accepted.LateValidityDaysPast == nil || *accepted.LateValidityDaysPast != 1 ||
		accepted.LateValidityNote != "First late date" ||
		accepted.LateValidityReceivedDate == nil ||
		accepted.LateValidityReceivedDate.Format("2006-01-02") != "2026-04-01" ||
		accepted.LateValidityValidUntil == nil ||
		accepted.LateValidityValidUntil.Format("2006-01-02") != "2026-03-31" {
		t.Fatalf("accepted late update = %+v; want persisted late evidence", accepted)
	}
	acceptedAt := *accepted.LateValidityAcceptedAt
	sameDate := updateFor(accepted, accepted.Version)
	sameDate.ReceivedDate = &dayAfter
	sameDate.PONumber = "PO-LATE-UPDATE-2"
	sameDate.LateValidityNote = "Changed note without new date"
	reaccepted, err := database.UpdatePurchaseOrderDraft(ctx, sameDate)
	if err != nil {
		t.Fatalf("same late date update: %v", err)
	}
	if reaccepted.Version != accepted.Version+1 {
		t.Errorf("same-date update version = %d; want %d", reaccepted.Version, accepted.Version+1)
	}
	if reaccepted.LateValidityAcceptedAt == nil ||
		!reaccepted.LateValidityAcceptedAt.Equal(acceptedAt) ||
		reaccepted.LateValidityNote != "First late date" ||
		reaccepted.LateValidityAcceptedBy == nil ||
		*reaccepted.LateValidityAcceptedBy != user.ID {
		t.Errorf("same late date rewrote acceptance evidence: %+v", reaccepted)
	}
	secondLate := time.Date(2026, 4, 2, 0, 0, 0, 0, time.UTC)
	otherLate := updateFor(reaccepted, reaccepted.Version)
	otherLate.ReceivedDate = &secondLate
	_, err = database.UpdatePurchaseOrderDraft(ctx, otherLate)
	if !errors.As(err, &expired) || !errors.Is(err, ErrQuotationExpired) {
		t.Fatalf("different late date error = %v; want fresh *QuotationExpiredError", err)
	}
	if expired.DaysPastValidity != 2 {
		t.Errorf("different late date days past = %d; want 2", expired.DaysPastValidity)
	}
	acceptSecond := updateFor(reaccepted, reaccepted.Version)
	acceptSecond.ReceivedDate = &secondLate
	acceptSecond.AcceptPastValidity = true
	acceptSecond.LateValidityNote = "Second late date"
	secondAccepted, err := database.UpdatePurchaseOrderDraft(ctx, acceptSecond)
	if err != nil {
		t.Fatalf("accept second late date: %v", err)
	}
	if secondAccepted.LateValidityDaysPast == nil || *secondAccepted.LateValidityDaysPast != 2 ||
		secondAccepted.LateValidityNote != "Second late date" {
		t.Errorf("second accepted late date = %+v; want two days past and new note", secondAccepted)
	}
	clearUpdate := updateFor(secondAccepted, secondAccepted.Version)
	clearUpdate.ReceivedDate = &boundary
	cleared, err := database.UpdatePurchaseOrderDraft(ctx, clearUpdate)
	if err != nil {
		t.Fatalf("clear late validity update: %v", err)
	}
	if cleared.Version != secondAccepted.Version+1 {
		t.Errorf("clearing update version = %d; want one bump to %d", cleared.Version, secondAccepted.Version+1)
	}
	if cleared.LateValidityAcceptedAt != nil || cleared.LateValidityAcceptedBy != nil ||
		cleared.LateValidityDaysPast != nil || cleared.LateValidityNote != "" ||
		cleared.LateValidityReceivedDate != nil || cleared.LateValidityValidUntil != nil {
		t.Errorf("clearing update left late flags: %+v", cleared)
	}
}

func TestUpdatePurchaseOrderDraftLateValidityNonLiveNoteBoundary(t *testing.T) {
	database := openTestSchema(t, "vera_po_057_nonlive_note")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	draft := createBlankDraft(t, database, ctx, user)
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.purchase_orders SET
			late_validity_accepted_at = NOW(),
			late_validity_accepted_by = $2,
			late_validity_days_past = 1,
			late_validity_note = 'historical late note',
			late_validity_received_date = '2026-04-01',
			late_validity_valid_until = '2026-03-31'
		WHERE id = $1`, database.configSchema()), draft.ID, user.ID); err != nil {
		t.Fatalf("seed historical late state: %v", err)
	}
	seeded, err := database.GetPurchaseOrder(ctx, draft.ID)
	if err != nil {
		t.Fatalf("reload seeded draft: %v", err)
	}
	update := blankDraftUpdate(seeded, seeded.Version, user)
	update.ReceivedDate = datePointer(time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC))
	update.LateValidityNote = strings.Repeat("é", 501)
	if _, err := database.UpdatePurchaseOrderDraft(ctx, update); !errors.Is(err, ErrPurchaseOrderInvalid) {
		t.Fatalf("long non-live late note error = %v; want ErrPurchaseOrderInvalid", err)
	}
	reloaded, err := database.GetPurchaseOrder(ctx, draft.ID)
	if err != nil {
		t.Fatalf("reload after refused non-live update: %v", err)
	}
	if reloaded.Version != seeded.Version ||
		reloaded.LateValidityAcceptedAt == nil || reloaded.LateValidityAcceptedBy == nil ||
		reloaded.LateValidityDaysPast == nil || *reloaded.LateValidityDaysPast != 1 ||
		reloaded.LateValidityNote != "historical late note" ||
		reloaded.LateValidityReceivedDate == nil ||
		reloaded.LateValidityReceivedDate.Format("2006-01-02") != "2026-04-01" ||
		reloaded.LateValidityValidUntil == nil ||
		reloaded.LateValidityValidUntil.Format("2006-01-02") != "2026-03-31" {
		t.Fatalf("refused non-live update changed the row: %+v", reloaded)
	}
	update.ExpectedVersion = reloaded.Version
	update.LateValidityNote = "  Updated late note  "
	saved, err := database.UpdatePurchaseOrderDraft(ctx, update)
	if err != nil {
		t.Fatalf("short non-live late note update: %v", err)
	}
	if saved.Version != reloaded.Version+1 ||
		saved.LateValidityAcceptedAt == nil || saved.LateValidityAcceptedBy == nil ||
		saved.LateValidityDaysPast == nil || *saved.LateValidityDaysPast != 1 ||
		saved.LateValidityNote != "historical late note" ||
		saved.LateValidityReceivedDate == nil ||
		saved.LateValidityReceivedDate.Format("2006-01-02") != "2026-04-01" ||
		saved.LateValidityValidUntil == nil ||
		saved.LateValidityValidUntil.Format("2006-01-02") != "2026-03-31" {
		t.Fatalf("non-live update rewrote historical late state: %+v", saved)
	}
}

func TestFinalizePurchaseOrderLateValidityOverrideBoundaryAndClosedWin(t *testing.T) {
	database := openTestSchema(t, "vera_po_057_finalize")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	admin := quotationClosureAdmin(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Late Finalize", "Late finalize source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Final line", UoM: "Pc", Qty: 2, Cost: 6_000, Sell: 10_000,
		}})
	boundary := time.Date(2026, 3, 31, 0, 0, 0, 0, time.UTC)
	dayAfter := time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)
	draft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		ReceivedDate:   &boundary,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create boundary draft: %v", err)
	}
	setQuotationIssueWindow(t, database, quotation.ID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 30)
	lateFinalize := finalizeInput(draft, user, "PO-LATE-FINALIZE")
	lateFinalize.ReceivedDate = &dayAfter
	_, err = database.FinalizePurchaseOrder(ctx, lateFinalize)
	var expired *QuotationExpiredError
	if !errors.Is(err, ErrQuotationExpired) || !errors.As(err, &expired) {
		t.Fatalf("late finalize error = %v; want *QuotationExpiredError", err)
	}
	if expired.ValidUntil.Format("2006-01-02") != "2026-03-31" || expired.DaysPastValidity != 1 {
		t.Errorf("late finalize error = %+v; want 2026-03-31 one day past", expired)
	}
	unsaved, err := database.GetPurchaseOrder(ctx, draft.ID)
	if err != nil {
		t.Fatalf("reload after refused finalize: %v", err)
	}
	if unsaved.State != PurchaseOrderStateDraft || unsaved.Version != draft.Version ||
		unsaved.LateValidityDaysPast != nil {
		t.Errorf("refused finalize changed the row: %+v", unsaved)
	}
	acceptFinalize := finalizeInput(unsaved, user, "PO-LATE-FINALIZE")
	acceptFinalize.ReceivedDate = &dayAfter
	acceptFinalize.AcceptPastValidity = true
	acceptFinalize.LateValidityNote = "Accepted at finalize"
	saved, err := database.FinalizePurchaseOrder(ctx, acceptFinalize)
	if err != nil {
		t.Fatalf("accepted late finalize: %v", err)
	}
	if saved.State != PurchaseOrderStateSaved || saved.Version != draft.Version+1 ||
		saved.LateValidityAcceptedAt == nil || saved.LateValidityAcceptedBy == nil ||
		*saved.LateValidityAcceptedBy != user.ID ||
		saved.LateValidityDaysPast == nil || *saved.LateValidityDaysPast != 1 ||
		saved.LateValidityNote != "Accepted at finalize" ||
		saved.LateValidityReceivedDate == nil ||
		saved.LateValidityReceivedDate.Format("2006-01-02") != "2026-04-01" ||
		saved.LateValidityValidUntil == nil ||
		saved.LateValidityValidUntil.Format("2006-01-02") != "2026-03-31" {
		t.Fatalf("accepted late finalize = %+v; want saved with persisted late evidence", saved)
	}
	lateDraft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:        quotation.ID,
		RevisionNumber:     quotation.RevisionNumber,
		ReceivedDate:       &dayAfter,
		CreatedBy:          user.ID,
		AcceptPastValidity: true,
		LateValidityNote:   "Stale late acceptance",
	})
	if err != nil {
		t.Fatalf("create late accepted draft: %v", err)
	}
	clearFinalize := finalizeInput(lateDraft, user, "PO-LATE-CLEARED")
	clearFinalize.ReceivedDate = &boundary
	cleared, err := database.FinalizePurchaseOrder(ctx, clearFinalize)
	if err != nil {
		t.Fatalf("finalize back on boundary: %v", err)
	}
	if cleared.LateValidityAcceptedAt != nil || cleared.LateValidityAcceptedBy != nil ||
		cleared.LateValidityDaysPast != nil || cleared.LateValidityNote != "" ||
		cleared.LateValidityReceivedDate != nil || cleared.LateValidityValidUntil != nil {
		t.Errorf("boundary finalize left stale late flags: %+v", cleared)
	}
	closedDraft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		ReceivedDate:   &boundary,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create draft before close: %v", err)
	}
	if _, err := database.CloseQuotation(ctx, quotation.ID, "customer cancelled the remainder", admin.ID); err != nil {
		t.Fatalf("close quotation: %v", err)
	}
	closedFinalize := finalizeInput(closedDraft, user, "PO-CLOSED-WINS")
	closedFinalize.ReceivedDate = &dayAfter
	closedFinalize.AcceptPastValidity = true
	if _, err := database.FinalizePurchaseOrder(ctx, closedFinalize); !errors.Is(err, ErrQuotationClosed) {
		t.Fatalf("closed finalize with acceptance = %v; want ErrQuotationClosed", err)
	}
	if _, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:        quotation.ID,
		RevisionNumber:     quotation.RevisionNumber,
		ReceivedDate:       &dayAfter,
		CreatedBy:          user.ID,
		AcceptPastValidity: true,
	}); !errors.Is(err, ErrQuotationClosed) {
		t.Fatalf("closed create with acceptance = %v; want ErrQuotationClosed", err)
	}
}

func TestReviewRepairAndCorrectionLateValidity(t *testing.T) {
	database := openTestSchema(t, "vera_po_057_repair_correct")
	ctx := poContext(t, database)
	staff := poTestUser(t, database)
	admin := poRepairAdmin(t, database)
	boundary := time.Date(2026, 3, 31, 0, 0, 0, 0, time.UTC)
	dayAfter := time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)
	original := seedRepairQuotation(t, database, 2, "PT. Late Repair", "Original", "Jl. Late", 100, 45)
	setQuotationIssueWindow(t, database, original.ID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 60)
	draft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    original.ID,
		RevisionNumber: original.RevisionNumber,
		ReceivedDate:   &dayAfter,
		CreatedBy:      staff.ID,
	})
	if err != nil {
		t.Fatalf("create repair base draft: %v", err)
	}
	saved, err := database.FinalizePurchaseOrder(ctx, finalizeInput(draft, staff, "PO-LATE-REPAIR"))
	if err != nil {
		t.Fatalf("save repair base PO: %v", err)
	}
	expiredTarget := seedRepairQuotation(t, database, 2, "PT. Late Repair", "Expired target", "Jl. Late", 100, 45)
	setQuotationIssueWindow(t, database, expiredTarget.ID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 30)
	review, err := database.ReviewPurchaseOrderSource(ctx, saved.ID, expiredTarget.ID, expiredTarget.RevisionNumber)
	if err != nil {
		t.Fatalf("review expired repair target = %v; want 200 warning", err)
	}
	if !review.PastValidity || review.ValidUntil == nil ||
		review.ValidUntil.Format("2006-01-02") != "2026-03-31" ||
		review.DaysPastValidity != 1 {
		t.Fatalf("repair review warning = %+v; want 2026-03-31 one day past", review)
	}
	lateRepair := repairInput(t, saved, admin, expiredTarget, "move to expired target")
	_, err = database.RepairPurchaseOrderSource(ctx, lateRepair)
	var expired *QuotationExpiredError
	if !errors.Is(err, ErrQuotationExpired) || !errors.As(err, &expired) {
		t.Fatalf("late repair error = %v; want *QuotationExpiredError", err)
	}
	if expired.DaysPastValidity != 1 || expired.ValidUntil.Format("2006-01-02") != "2026-03-31" {
		t.Errorf("late repair error details = %+v; want 2026-03-31 one day past", expired)
	}
	acceptRepair := repairInput(t, saved, admin, expiredTarget, "move to expired target")
	acceptRepair.AcceptPastValidity = true
	acceptRepair.LateValidityNote = "Admin accepted late source"
	repaired, err := database.RepairPurchaseOrderSource(ctx, acceptRepair)
	if err != nil {
		t.Fatalf("accepted late repair: %v", err)
	}
	if repaired.QuotationID != expiredTarget.ID ||
		repaired.LateValidityAcceptedAt == nil || repaired.LateValidityAcceptedBy == nil ||
		*repaired.LateValidityAcceptedBy != admin.ID ||
		repaired.LateValidityDaysPast == nil || *repaired.LateValidityDaysPast != 1 ||
		repaired.LateValidityNote != "Admin accepted late source" ||
		repaired.LateValidityReceivedDate == nil ||
		repaired.LateValidityReceivedDate.Format("2006-01-02") != "2026-04-01" ||
		repaired.LateValidityValidUntil == nil ||
		repaired.LateValidityValidUntil.Format("2006-01-02") != "2026-03-31" {
		t.Fatalf("accepted late repair = %+v; want persisted late evidence", repaired)
	}
	validTarget := seedRepairQuotation(t, database, 2, "PT. Late Repair", "Valid target", "Jl. Late", 100, 45)
	setQuotationIssueWindow(t, database, validTarget.ID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 60)
	clearRepair := repairInput(t, repaired, admin, validTarget, "move to valid target")
	cleared, err := database.RepairPurchaseOrderSource(ctx, clearRepair)
	if err != nil {
		t.Fatalf("repair back within validity: %v", err)
	}
	if cleared.LateValidityAcceptedAt != nil || cleared.LateValidityAcceptedBy != nil ||
		cleared.LateValidityDaysPast != nil || cleared.LateValidityNote != "" ||
		cleared.LateValidityReceivedDate != nil || cleared.LateValidityValidUntil != nil {
		t.Errorf("repair within validity left late flags: %+v", cleared)
	}

	correctionSource := seedRepairQuotation(t, database, 2, "PT. Late Correct", "Correction", "Jl. Correct", 100, 45)
	correctionDraft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    correctionSource.ID,
		RevisionNumber: correctionSource.RevisionNumber,
		ReceivedDate:   &boundary,
		CreatedBy:      staff.ID,
	})
	if err != nil {
		t.Fatalf("create correction draft: %v", err)
	}
	correctionSaved, err := database.FinalizePurchaseOrder(ctx, finalizeInput(correctionDraft, staff, "PO-LATE-CORRECT"))
	if err != nil {
		t.Fatalf("save correction PO: %v", err)
	}
	setQuotationIssueWindow(t, database, correctionSource.ID,
		time.Date(2026, 3, 1, 5, 0, 0, 0, time.UTC), 30)
	lateCorrection := correctionInput(correctionSaved, staff, "late correction", correctionSaved.Version)
	lateCorrection.ReceivedDate = &dayAfter
	_, err = database.CorrectPurchaseOrder(ctx, lateCorrection)
	if !errors.Is(err, ErrQuotationExpired) || !errors.As(err, &expired) {
		t.Fatalf("late correction error = %v; want *QuotationExpiredError", err)
	}
	if expired.DaysPastValidity != 1 {
		t.Errorf("late correction days past = %d; want 1", expired.DaysPastValidity)
	}
	acceptCorrection := correctionInput(correctionSaved, staff, "late correction", correctionSaved.Version)
	acceptCorrection.ReceivedDate = &dayAfter
	acceptCorrection.AcceptPastValidity = true
	acceptCorrection.LateValidityNote = "Correction accepted late"
	corrected, err := database.CorrectPurchaseOrder(ctx, acceptCorrection)
	if err != nil {
		t.Fatalf("accepted late correction: %v", err)
	}
	if corrected.Version != correctionSaved.Version+1 ||
		corrected.LateValidityAcceptedAt == nil || corrected.LateValidityAcceptedBy == nil ||
		*corrected.LateValidityAcceptedBy != staff.ID ||
		corrected.LateValidityDaysPast == nil || *corrected.LateValidityDaysPast != 1 ||
		corrected.LateValidityNote != "Correction accepted late" ||
		corrected.LateValidityReceivedDate == nil ||
		corrected.LateValidityReceivedDate.Format("2006-01-02") != "2026-04-01" ||
		corrected.LateValidityValidUntil == nil ||
		corrected.LateValidityValidUntil.Format("2006-01-02") != "2026-03-31" {
		t.Fatalf("accepted late correction = %+v; want persisted late evidence", corrected)
	}
	clearCorrection := correctionInput(corrected, staff, "back within validity", corrected.Version)
	clearCorrection.ReceivedDate = &boundary
	clearedCorrection, err := database.CorrectPurchaseOrder(ctx, clearCorrection)
	if err != nil {
		t.Fatalf("correction back within validity: %v", err)
	}
	if clearedCorrection.LateValidityAcceptedAt != nil || clearedCorrection.LateValidityAcceptedBy != nil ||
		clearedCorrection.LateValidityDaysPast != nil || clearedCorrection.LateValidityNote != "" ||
		clearedCorrection.LateValidityReceivedDate != nil || clearedCorrection.LateValidityValidUntil != nil {
		t.Errorf("correction within validity left late flags: %+v", clearedCorrection)
	}
	roundTrip, err := database.GetPurchaseOrder(ctx, clearedCorrection.ID)
	if err != nil {
		t.Fatalf("reload cleared correction: %v", err)
	}
	if roundTrip.LateValidityAcceptedAt != nil || roundTrip.LateValidityNote != "" {
		t.Errorf("reloaded cleared correction = %+v; want no late flags", roundTrip)
	}
}
