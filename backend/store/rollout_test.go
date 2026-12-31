package store

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"vera-app/backend/poreport"
)

func strictStore(database *Store) *Store {
	strict := *database
	strict.config.StrictPOAllocations = true
	return &strict
}

func TestCompatibilityModeAcceptsTheLegacyPurchaseOrderPayload(t *testing.T) {
	database := openTestSchema(t, "vera_rollout_658_compat")
	ctx := poContext(t, database)
	user := poTestUser(t, database)

	blank := createBlankDraft(t, database, ctx, user)
	update := blankDraftUpdate(blank, blank.Version, user)
	update.DiscountPercent = 10
	update.AdjustmentMinor = 5_000
	update.AdjustmentReason = "legacy adjustment"
	update.Items[0].DiscountEnabled = true
	update.Items[0].DiscountPercent = 5
	update.Items[0].LineKind = ""

	saved, err := database.UpdatePurchaseOrderDraft(ctx, update)
	if err != nil {
		t.Fatalf("compatibility mode refused the legacy payload: %v", err)
	}
	if len(saved.Items) != 1 || saved.Items[0].QuotationItemNo != nil {
		t.Fatalf("saved items = %+v; want the free line without a reference", saved.Items)
	}
	if !saved.Items[0].DiscountEnabled || saved.Items[0].DiscountPercent != 5 {
		t.Errorf("row discount = %v/%d; want the submitted 5%%",
			saved.Items[0].DiscountEnabled, saved.Items[0].DiscountPercent)
	}

	if saved.DiscountPercent != 0 || saved.AdjustmentMinor != 0 {
		t.Errorf("retired header fields stored %d/%d; want zero",
			saved.DiscountPercent, saved.AdjustmentMinor)
	}
}

func TestStrictModeAllowsABlankPurchaseOrderDraft(t *testing.T) {
	database := openTestSchema(t, "vera_rollout_658_blank")
	strict := strictStore(database)
	ctx := poContext(t, database)
	user := poTestUser(t, database)

	draft, err := strict.CreatePurchaseOrderBlankDraft(ctx, PurchaseOrderBlankCreate{
		TaxZone:   "FTZ",
		TaxType:   "Goods",
		CreatedBy: user.ID,
	})
	if err != nil {
		t.Fatalf("strict blank draft create = %v; want it allowed", err)
	}
	if draft.ID < 1 || draft.SourceState != PurchaseOrderSourceStateNever {
		t.Fatalf("strict blank draft = %+v; want a never-linked draft", draft)
	}

	update := blankDraftUpdate(draft, draft.Version, user)
	update.Items[0].Description = "Freight"
	update.Items[0].LineKind = PurchaseOrderLineKindExtra
	saved, err := strict.UpdatePurchaseOrderDraft(ctx, update)
	if err != nil {
		t.Fatalf("strict blank draft update = %v; want it allowed", err)
	}
	if len(saved.Items) != 1 || saved.Items[0].LineKind != PurchaseOrderLineKindExtra {
		t.Fatalf("saved blank draft lines = %+v; want the extra line", saved.Items)
	}

	final := finalizeInput(saved, user, "PO-658-BLANK")
	final.DocumentConfirmed = true
	if _, err := strict.FinalizePurchaseOrder(ctx, final); !errors.Is(err, ErrPurchaseOrderSourceMissing) {
		t.Fatalf("source-less final save = %v; want ErrPurchaseOrderSourceMissing", err)
	}
}

func TestStrictModeRefusesANewFreeLineAndAcceptsAnExtra(t *testing.T) {
	database := openTestSchema(t, "vera_rollout_658_free_line")
	strict := strictStore(database)
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Rollout Buyer", "Rollout source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Quoted line", UoM: "Pc", Qty: 3, Cost: 100, Sell: 250,
		}})
	draft := createFinalizeDraft(t, database, ctx, user, quotation)

	legacy := blankDraftUpdate(draft, draft.Version, user)
	legacy.Items = []PurchaseOrderItem{
		draft.Items[0],
		{
			Description:    "Free line",
			QuantityScaled: QuantityScale,
			UoM:            "Pc",
			UnitPriceMinor: 40,
			LineKind:       PurchaseOrderLineKindQuotation,
		},
	}
	_, err := strict.UpdatePurchaseOrderDraft(ctx, legacy)
	if !errors.Is(err, ErrPurchaseOrderFreeLineRetired) {
		t.Fatalf("new free line error = %v; want ErrPurchaseOrderFreeLineRetired", err)
	}

	legacy.Items[1].LineKind = ""
	if _, err := strict.UpdatePurchaseOrderDraft(ctx, legacy); !errors.Is(err, ErrPurchaseOrderFreeLineRetired) {
		t.Fatalf("kind-less free line error = %v; want ErrPurchaseOrderFreeLineRetired", err)
	}

	extra := legacy
	extra.Items = []PurchaseOrderItem{
		draft.Items[0],
		{
			Description:    "Freight",
			QuantityScaled: QuantityScale,
			UoM:            "Lot",
			UnitPriceMinor: 40,
			LineKind:       PurchaseOrderLineKindExtra,
		},
	}
	saved, err := strict.UpdatePurchaseOrderDraft(ctx, extra)
	if err != nil {
		t.Fatalf("strict refused an extra line: %v", err)
	}
	if len(saved.Items) != 2 || saved.Items[1].LineKind != PurchaseOrderLineKindExtra {
		t.Errorf("saved items = %+v; want the quoted line and an extra", saved.Items)
	}
}

func TestStrictModeRefusesAStrippedReference(t *testing.T) {
	database := openTestSchema(t, "vera_rollout_658_stripped")
	strict := strictStore(database)
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Rollout Buyer", "Stripped source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Quoted line", UoM: "Pc", Qty: 3, Cost: 100, Sell: 250,
		}})
	draft := createFinalizeDraft(t, database, ctx, user, quotation)

	update := finalizeInput(draft, user, "").PurchaseOrderUpdate
	update.Items[0].QuotationItemNo = nil
	if _, err := strict.UpdatePurchaseOrderDraft(ctx, update); !errors.Is(err, ErrPurchaseOrderFreeLineRetired) {
		t.Fatalf("stripped reference error = %v; want ErrPurchaseOrderFreeLineRetired", err)
	}

	update.Items[0] = draft.Items[0]
	update.Items[0].Description = "Quoted line, reworded on the purchase order"
	reworded, err := strict.UpdatePurchaseOrderDraft(ctx, update)
	if err != nil {
		t.Fatalf("strict refused a referenced line edit: %v", err)
	}
	if reworded.Items[0].QuotationItemNo == nil {
		t.Errorf("the referenced line lost its reference")
	}
}

func TestStrictModeRefusesRowAndHeaderDiscounts(t *testing.T) {
	database := openTestSchema(t, "vera_rollout_658_discount")
	strict := strictStore(database)
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Rollout Buyer", "Discount source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Quoted line", UoM: "Pc", Qty: 3, Cost: 100, Sell: 250,
		}})
	draft := createFinalizeDraft(t, database, ctx, user, quotation)

	base := finalizeInput(draft, user, "").PurchaseOrderUpdate

	rowDiscount := base
	rowDiscount.Items = append([]PurchaseOrderItem(nil), base.Items...)
	rowDiscount.Items[0].DiscountEnabled = true
	rowDiscount.Items[0].DiscountPercent = 10
	if _, err := strict.UpdatePurchaseOrderDraft(ctx, rowDiscount); !errors.Is(err, ErrPurchaseOrderDiscountForbidden) {
		t.Fatalf("row discount error = %v; want ErrPurchaseOrderDiscountForbidden", err)
	}

	headerDiscount := base
	headerDiscount.DiscountPercent = 10
	if _, err := strict.UpdatePurchaseOrderDraft(ctx, headerDiscount); !errors.Is(err, ErrPurchaseOrderDiscountForbidden) {
		t.Fatalf("header discount error = %v; want ErrPurchaseOrderDiscountForbidden", err)
	}

	adjustment := base
	adjustment.AdjustmentMinor = 5_000
	adjustment.AdjustmentReason = "rounding"
	if _, err := strict.UpdatePurchaseOrderDraft(ctx, adjustment); !errors.Is(err, ErrPurchaseOrderDiscountForbidden) {
		t.Fatalf("header adjustment error = %v; want ErrPurchaseOrderDiscountForbidden", err)
	}

	if _, err := strict.UpdatePurchaseOrderDraft(ctx, base); err != nil {
		t.Fatalf("strict refused an undiscounted draft save: %v", err)
	}
}

func TestStrictModeKeepsHistoricalLegacyLinesReadableReportableAndCorrectable(t *testing.T) {
	database := openTestSchema(t, "vera_rollout_658_historical")
	strict := strictStore(database)
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Rollout Buyer", "Historical source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Quoted line", UoM: "Pc", Qty: 3, Cost: 100, Sell: 250,
		}})

	draft := createFinalizeDraft(t, database, ctx, user, quotation)
	legacy := finalizeInput(draft, user, "").PurchaseOrderUpdate
	legacy.Items = append([]PurchaseOrderItem(nil), legacy.Items...)
	legacy.Items[0].DiscountEnabled = true
	legacy.Items[0].DiscountPercent = 10
	legacy.Items = append(legacy.Items, PurchaseOrderItem{
		Description:    "Legacy free line",
		QuantityScaled: QuantityScale,
		UoM:            "Lot",
		UnitPriceMinor: 40,
	})
	updated, err := database.UpdatePurchaseOrderDraft(ctx, legacy)
	if err != nil {
		t.Fatalf("compatibility mode refused the historical shape: %v", err)
	}

	finalize := finalizeInput(updated, user, "PO-658-HISTORICAL")
	finalize.ExpectedVersion = updated.Version
	finalize.Decisions = []PurchaseOrderDecision{{
		Key: "line:1:discount", Choice: PurchaseOrderChoicePO,
	}}
	finalize.AcknowledgedExtra = []int{2}
	saved, err := database.FinalizePurchaseOrder(ctx, finalize)
	if err != nil {
		t.Fatalf("finalize the historical shape: %v", err)
	}
	if len(saved.Items) != 2 || saved.Items[1].QuotationItemNo != nil {
		t.Fatalf("saved items = %+v; want the quoted line and a nil-reference line", saved.Items)
	}

	read, err := strict.GetPurchaseOrder(ctx, saved.ID)
	if err != nil {
		t.Fatalf("strict read of the historical record: %v", err)
	}
	if read.PONumber != "PO-658-HISTORICAL" || len(read.Items) != 2 {
		t.Fatalf("strict read = %q with %d lines; want the stored identity", read.PONumber, len(read.Items))
	}

	year := saved.ReceivedDate.Year()
	report := mustReport(t, strict, ctx,
		reportQuery(fmt.Sprintf("%04d-01-01", year), fmt.Sprintf("%04d-01-01", year+1),
			poreport.BucketMonth, poreport.CategoryAll, "IDR"))
	if report.Totals.AmountMinor != 715 {
		t.Errorf("amount = %d; want the discounted 675 + free 40 = 715", report.Totals.AmountMinor)
	}
	if report.Totals.CostedMinor != 675 {
		t.Errorf("costed = %d; want the quoted line's 675", report.Totals.CostedMinor)
	}
	if report.Totals.UncostedMinor != 40 {
		t.Errorf("uncosted = %d; want the free line's 40", report.Totals.UncostedMinor)
	}

	unchanged := correctionFromSavedOrder(saved, user, "keep the historical shape")
	corrected, err := strict.CorrectPurchaseOrder(ctx, unchanged)
	if err != nil {
		t.Fatalf("strict refused an unchanged historical correction: %v", err)
	}
	if len(corrected.Items) != 2 || corrected.Items[0].DiscountPercent != 10 ||
		corrected.Items[1].QuotationItemNo != nil {
		t.Errorf("corrected items = %+v; want the historical values preserved", corrected.Items)
	}

	current, err := strict.GetPurchaseOrder(ctx, saved.ID)
	if err != nil {
		t.Fatalf("re-read after the correction: %v", err)
	}
	errata := correctionFromSavedOrder(current, user, "reword the legacy line")
	errata.Items[1].Description = "Legacy free line, reworded"
	if _, err := strict.CorrectPurchaseOrder(ctx, errata); err != nil {
		t.Fatalf("strict refused rewording a legacy free line: %v", err)
	}

	current, err = strict.GetPurchaseOrder(ctx, saved.ID)
	if err != nil {
		t.Fatalf("re-read after the reword: %v", err)
	}
	stripped := correctionFromSavedOrder(current, user, "strip the reference")
	stripped.Items[0].QuotationItemNo = nil
	if _, err := strict.CorrectPurchaseOrder(ctx, stripped); !errors.Is(err, ErrPurchaseOrderFreeLineRetired) {
		t.Fatalf("strict correction stripping a reference = %v; want ErrPurchaseOrderFreeLineRetired", err)
	}

	added := correctionFromSavedOrder(current, user, "add another free line")
	added.Items = append(added.Items, PurchaseOrderItem{
		Description:    "New free line",
		QuantityScaled: QuantityScale,
		UoM:            "Lot",
		UnitPriceMinor: 1_000,
	})
	if _, err := strict.CorrectPurchaseOrder(ctx, added); !errors.Is(err, ErrPurchaseOrderFreeLineRetired) {
		t.Fatalf("strict correction adding a free line = %v; want ErrPurchaseOrderFreeLineRetired", err)
	}

	changedDiscount := correctionFromSavedOrder(current, user, "move the historical discount")
	changedDiscount.Items[0].DiscountPercent = 5
	if _, err := strict.CorrectPurchaseOrder(ctx, changedDiscount); !errors.Is(err, ErrPurchaseOrderDiscountForbidden) {
		t.Fatalf("strict correction changing a discount = %v; want ErrPurchaseOrderDiscountForbidden", err)
	}
}

func TestStrictPOAllocationsRefusesAQuotationWithMoreThanOneLivePO(t *testing.T) {
	precheck := readRollbackPrecheck(t)
	database := openTestSchema(t, "vera_rollout_658_precheck")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := seedReportQuotation(t, database, 2, "PT. Precheck Buyer", "Precheck source",
		"IDR", "FTZ", []reportQuotationLine{{
			Description: "Quoted line", UoM: "Pc", Qty: 3, Cost: 100, Sell: 250,
		}})

	createFinalizeDraft(t, database, ctx, user, quotation)
	if rows := runRollbackPrecheck(t, database, precheck); len(rows) != 0 {
		t.Fatalf("one live PO reported as unsafe: %v", rows)
	}

	second, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    quotation.ID,
		RevisionNumber: quotation.RevisionNumber,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("second draft for one quotation: %v", err)
	}
	rows := runRollbackPrecheck(t, database, precheck)
	if len(rows) != 1 {
		t.Fatalf("precheck rows = %v; want exactly the quotation with two live POs", rows)
	}
	if rows[0].QuotationID != quotation.ID || rows[0].LivePurchaseOrders != 2 {
		t.Errorf("precheck row = %+v; want quotation %d with 2 POs", rows[0], quotation.ID)
	}

	if _, err := database.pool.Exec(ctx, fmt.Sprintf(
		`DELETE FROM %s.purchase_orders WHERE id = $1`, database.configSchema()),
		second.ID); err != nil {
		t.Fatalf("delete the second draft: %v", err)
	}
	if rows := runRollbackPrecheck(t, database, precheck); len(rows) != 0 {
		t.Fatalf("precheck still refuses after one PO remains: %v", rows)
	}
}

func TestAllocationMigrationsShipNoDownFile(t *testing.T) {
	entries, err := migrationFiles.ReadDir("migrations")
	if err != nil {
		t.Fatalf("read migrations: %v", err)
	}
	for _, entry := range entries {
		if strings.Contains(strings.ToLower(entry.Name()), "_down") {
			t.Errorf("migration %q is a down file; the runner would apply it forward", entry.Name())
		}
	}
}

func TestAllocationRolloutRunbookNamesTheFloorAndUptakeChecks(t *testing.T) {
	runbook := readRepoFile(t, ".agents", "skills", "vera-release", "SKILL.md")
	for _, want := range []string{
		"## Allocation rollout",
		"Stage A",
		"Stage B",
		"VERA_PO_ALLOCATIONS_STRICT",
		"gcloud run services update vera-api",
		"VERA_APP_MIN_SUPPORTED=v0.24.0",
		"https://api.arconpentapersada.co.id/v1/app/latest",
		"rollback",
		"correction",
	} {
		if !strings.Contains(runbook, want) {
			t.Errorf("release runbook is missing %q", want)
		}
	}

	if strings.Contains(runbook, "po_blank_draft_retired") {
		t.Error("release runbook still says strict mode retires a blank draft")
	}
	for _, want := range []string{"blank draft", "po_source_missing"} {
		if !strings.Contains(runbook, want) {
			t.Errorf("release runbook is missing the blank-draft rule %q", want)
		}
	}

	script := readRepoFile(t, "scripts", "announce-release.sh")
	if !strings.Contains(script, "VERA_APP_MIN_SUPPORTED=${LIVE_MIN}") {
		t.Error("announce-release.sh no longer carries the live minSupported forward")
	}
	if strings.Contains(script, "VERA_APP_MIN_SUPPORTED=v0.") {
		t.Error("announce-release.sh hard-codes a minimum version; the floor must be raised by hand")
	}
	if !strings.Contains(script, "refusing to guess a floor") {
		t.Error("announce-release.sh no longer refuses an unclear live floor")
	}
}

func readRepoFile(t *testing.T, parts ...string) string {
	t.Helper()
	path := filepath.Join(append([]string{"..", ".."}, parts...)...)
	contents, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", filepath.Join(parts...), err)
	}
	return string(contents)
}

type rollbackPrecheckRow struct {
	QuotationID        int64
	QuoteNumber        string
	LivePurchaseOrders int64
}

func readRollbackPrecheck(t *testing.T) string {
	t.Helper()
	return readRepoFile(t, "docs", "agents", "allocation-rollback-precheck.sql")
}

func runRollbackPrecheck(t *testing.T, database *Store, precheck string) []rollbackPrecheckRow {
	t.Helper()
	sql := strings.ReplaceAll(precheck, `:"schema"`, quoteIdentifier(database.config.Schema))
	rows, err := database.pool.Query(context.Background(), sql)
	if err != nil {
		t.Fatalf("run the rollback precheck: %v", err)
	}
	defer rows.Close()
	found := make([]rollbackPrecheckRow, 0)
	for rows.Next() {
		var row rollbackPrecheckRow
		if err := rows.Scan(&row.QuotationID, &row.QuoteNumber, &row.LivePurchaseOrders); err != nil {
			t.Fatalf("scan rollback precheck row: %v", err)
		}
		found = append(found, row)
	}
	if err := rows.Err(); err != nil {
		t.Fatalf("iterate rollback precheck rows: %v", err)
	}
	return found
}
