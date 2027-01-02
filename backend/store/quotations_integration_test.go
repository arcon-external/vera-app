package store

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"testing"

	"vera-app/backend/apicontract"
)

func revisionList(revisions []int16) string {
	parts := make([]string, 0, len(revisions))
	for _, revision := range revisions {
		parts = append(parts, strconv.Itoa(int(revision)))
	}
	return strings.Join(parts, ",")
}

func assertRevisionSubItems(t *testing.T, label string, record QuotationRecord) {
	t.Helper()
	if len(record.Items) != 1 {
		t.Fatalf("%s: item count = %d, want 1", label, len(record.Items))
	}
	subItems := record.Items[0].SubItems
	if len(subItems) != 2 {
		t.Fatalf("%s: sub-item count = %d, want 2", label, len(subItems))
	}
	if subItems[0].SubNo != 1 || subItems[1].SubNo != 2 {
		t.Errorf("%s: sub numbering = %d, %d; want 1, 2", label, subItems[0].SubNo, subItems[1].SubNo)
	}
	if subItems[0].Description != "Main part, 25% margin" || subItems[1].Description != "Support part, no margin" {
		t.Errorf("%s: sub descriptions drifted: %q, %q", label, subItems[0].Description, subItems[1].Description)
	}
	if subItems[0].UnitCost != 80000 || subItems[0].UnitPrice != 100000 || subItems[0].Total != 100000 {
		t.Errorf("%s: sub 1 economics = cost %d sell %d total %d; want 80000/100000/100000",
			label, subItems[0].UnitCost, subItems[0].UnitPrice, subItems[0].Total)
	}
	if !subItems[0].MarginEnabled || subItems[0].MarginPercent != 25 {
		t.Errorf("%s: sub 1 margin = enabled %v at %d%%; want 25%% enabled", label, subItems[0].MarginEnabled, subItems[0].MarginPercent)
	}
	if subItems[1].UnitCost != 20000 || subItems[1].UnitPrice != 20000 {
		t.Errorf("%s: sub 2 economics = cost %d sell %d; want an unpriced part at cost", label, subItems[1].UnitCost, subItems[1].UnitPrice)
	}
	if subItems[1].MarginEnabled {
		t.Errorf("%s: sub 2 margin enabled; it was saved without margin", label)
	}

	details := subItems[0].SubSubItems
	if len(details) != 2 {
		t.Fatalf("%s: sub 1 detail count = %d, want 2", label, len(details))
	}
	if details[0].SubSubNo != 1 || details[1].SubSubNo != 2 {
		t.Errorf("%s: detail numbering = %d, %d; want 1, 2", label, details[0].SubSubNo, details[1].SubSubNo)
	}
	if details[0].Description != "Concrete pad and mounting rails" || details[1].Description != "Roof penetration and flashing kit" {
		t.Errorf("%s: detail texts drifted: %q, %q", label, details[0].Description, details[1].Description)
	}
	if len(subItems[1].SubSubItems) != 0 {
		t.Errorf("%s: sub 2 has no details; storage invented %d", label, len(subItems[1].SubSubItems))
	}
	if !record.Items[0].ShowSubPrices {
		t.Errorf("%s: the per-line sub display choice did not survive storage", label)
	}
}

func resetTestSequences(t *testing.T, database *Store) {
	t.Helper()
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	if _, err := pool.Exec(testOrgCtx(t, database), fmt.Sprintf(
		"DELETE FROM %s.sequence_counters", database.configSchema())); err != nil {
		t.Fatalf("reset sequence counters: %v", err)
	}
}

func TestQuotationRevisionPersistence(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}

	database := openTestSchema(t, "vera_test")
	ctx := testOrgCtx(t, database)
	resetTestSequences(t, database)
	if pool, err := database.poolOrError(); err != nil {
		t.Fatalf("pool: %v", err)
	} else if _, err := pool.Exec(ctx, fmt.Sprintf(
		`DELETE FROM %s.quotations WHERE quote_number = '15029999'`, database.configSchema())); err != nil {
		t.Fatalf("clean explicit quotation: %v", err)
	}

	draft := RevisionDraft{
		CustomerCode:     2,
		CustomerName:     "Test Customer",
		CustomerAddress:  "Test Address",
		RecipientName:    "Test Recipient",
		RecipientAddress: "Test Address",
		Subject:          "Initial quotation",
		Incoterm:         "EXW",
		ValidityDays:     30,
		PaymentTermDays:  30,
		LeadTimeDays:     10,
		DiscountPercent:  0,
		TaxZone:          "FTZ",
		TaxRateBps:       0,
		Items: []RevisionItem{{
			ItemNo:                1,
			Description:           "Test package",
			Qty:                   1,
			UoM:                   "Lot",
			UnitPrice:             100000,
			MarginEnabled:         false,
			MarginPercent:         0,
			MarginAmount:          20000,
			OriginalTotal:         100000,
			MarginalizedUnitPrice: 120000,
			MarginalizedTotal:     120000,
			ShowSubPrices:         true,
			SubItems: []RevisionSubItem{
				{
					SubNo:         1,
					Description:   "Main part, 25% margin",
					Qty:           1,
					UoM:           "Unit",
					UnitCost:      80000,
					MarginEnabled: true,
					MarginPercent: 25,
					UnitPrice:     100000,
					MarginAmount:  20000,
					Total:         100000,
					SubSubItems: []RevisionSubSubItem{
						{
							SubSubNo:    1,
							Description: "Concrete pad and mounting rails",
						},
						{
							SubSubNo:    2,
							Description: "Roof penetration and flashing kit",
						},
					},
				},
				{
					SubNo:       2,
					Description: "Support part, no margin",
					Qty:         1,
					UoM:         "LS",
					UnitCost:    20000,
					UnitPrice:   20000,
					Total:       20000,
				},
			},
		}},
		Totals: RevisionTotals{
			OriginalSubtotal:          100000,
			OriginalDiscount:          5000,
			OriginalGrand:             95000,
			MarginalizedSubtotal:      120000,
			MarginalizedDiscount:      6000,
			MarginalizedGrand:         114000,
			MarginalizedGrandAfterTax: 114000,
			ProfitAmount:              19000,
			NettProfit:                19000,
		},
		HTMLSnapshot: "<html>quotation</html>",
		PDFData:      []byte{1, 2, 3},
	}

	first, err := database.SaveRevision(ctx, draft)
	if err != nil {
		t.Fatalf("save revision 0: %v", err)
	}
	if first.RevisionNumber != 0 {
		t.Errorf("first revision = %d; want 0", first.RevisionNumber)
	}
	wantPrefix := apicontract.FormatQuoteNumber(2, CurrentYY(), 1)
	if first.QuoteNumber != wantPrefix {
		t.Errorf("quote number = %q; want %q", first.QuoteNumber, wantPrefix)
	}
	if first.UUID == "" {
		t.Error("saved revision has empty UUID")
	}

	draft.QuoteNumber = first.QuoteNumber
	draft.RevisionNumber = 1
	draft.Subject = "Edited quotation"
	second, err := database.SaveRevision(ctx, draft)
	if err != nil {
		t.Fatalf("save revision 1: %v", err)
	}
	if second.RevisionNumber != 1 {
		t.Errorf("second revision = %d; want 1", second.RevisionNumber)
	}

	latest, err := database.GetQuotation(ctx, first.ID, nil)
	if err != nil {
		t.Fatalf("get latest revision: %v", err)
	}
	if latest.RevisionNumber != 1 || latest.Subject != "Edited quotation" {
		t.Errorf("latest = revision %d subject %q; want revision 1 edited quotation", latest.RevisionNumber, latest.Subject)
	}
	assertRevisionSubItems(t, "latest", latest)

	evidence, err := database.GetRevisionEvidenceByShortID(ctx, ShortIDForRevision(first.UUID, 1))
	if err != nil {
		t.Fatalf("get revision evidence: %v", err)
	}
	if len(evidence.Items) != 1 {
		t.Fatalf("evidence item count = %d, want 1", len(evidence.Items))
	}
	evidenceSubs := evidence.Items[0].Subs
	if len(evidenceSubs) != 2 {
		t.Fatalf("evidence sub count = %d, want 2", len(evidenceSubs))
	}
	if evidenceSubs[0].Description != "Main part, 25% margin" || evidenceSubs[1].Description != "Support part, no margin" {
		t.Errorf("evidence sub descriptions drifted: %q, %q", evidenceSubs[0].Description, evidenceSubs[1].Description)
	}
	if evidenceSubs[0].UnitPrice != 100000 || evidenceSubs[0].Total != 100000 || evidenceSubs[1].UnitPrice != 20000 {
		t.Errorf("evidence sub economics drifted: %+v", evidenceSubs)
	}
	if len(evidenceSubs[0].Details) != 2 || evidenceSubs[0].Details[0] != "Concrete pad and mounting rails" {
		t.Errorf("evidence sub details drifted: %v", evidenceSubs[0].Details)
	}
	if len(evidenceSubs[1].Details) != 0 {
		t.Errorf("evidence invented details for sub 2: %v", evidenceSubs[1].Details)
	}

	revisionZero := int16(0)
	historical, err := database.GetQuotation(ctx, first.ID, &revisionZero)
	if err != nil {
		t.Fatalf("get historical revision: %v", err)
	}
	if historical.RevisionNumber != 0 || historical.Subject != "Initial quotation" {
		t.Errorf("historical = revision %d subject %q; want revision 0 initial quotation", historical.RevisionNumber, historical.Subject)
	}
	assertRevisionSubItems(t, "historical", historical)

	list, err := database.ListQuotations(ctx)
	if err != nil {
		t.Fatalf("list quotations: %v", err)
	}
	if len(list) != 1 || list[0].RevisionNumber != 1 {
		t.Fatalf("list = %#v; want a single row at revision 1", list)
	}
	if gaps := revisionList(latest.AvailableRevisions); gaps != "1,0" {
		t.Errorf("available revisions = %s; want 1,0", gaps)
	}

	if err := database.DeleteQuotation(ctx, first.ID); err != nil {
		t.Fatalf("delete quotation: %v", err)
	}
	if _, err := database.GetQuotation(ctx, first.ID, nil); err == nil {
		t.Fatal("expected deleted quotation lookup to fail")
	}

	draft.QuoteNumber = "15029999"
	draft.RevisionNumber = 0
	explicit, err := database.SaveRevision(ctx, draft)
	if err != nil {
		t.Fatalf("save explicitly numbered revision 0: %v", err)
	}
	if explicit.QuoteNumber != "15029999" || explicit.RevisionNumber != 0 {
		t.Errorf("explicit revision = %q/%d; want 15029999/0", explicit.QuoteNumber, explicit.RevisionNumber)
	}
	if err := database.DeleteQuotation(ctx, explicit.ID); err != nil {
		t.Fatalf("delete explicitly numbered quotation: %v", err)
	}
}

func TestPeekQuoteSequenceNeverConsumes(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}

	database := openTestSchema(t, "vera_test_peek")
	ctx := testOrgCtx(t, database)
	resetTestSequences(t, database)

	const customer, yy = 2, 26
	if got, warn, err := database.PeekQuoteSequence(ctx, customer, yy); err != nil || got != 1 || warn {
		t.Fatalf("fresh peek = %d, %v, %v; want 1, false, nil", got, warn, err)
	}
	for want := int64(1); want <= 2; want++ {
		got, warn, err := database.NextQuoteSequence(ctx, customer, yy)
		if err != nil || got != want || warn {
			t.Fatalf("allocate = %d, %v, %v; want %d, false, nil", got, warn, err, want)
		}
	}
	if got, warn, err := database.PeekQuoteSequence(ctx, customer, yy); err != nil || got != 3 || warn {
		t.Fatalf("peek after two allocations = %d, %v, %v; want 3, false, nil", got, warn, err)
	}
	if got, warn, err := database.NextQuoteSequence(ctx, customer, yy); err != nil || got != 3 || warn {
		t.Fatalf("allocate after peek = %d, %v, %v; want 3, false, nil", got, warn, err)
	}
}

func TestQuoteSequencesArePerCustomerPerYear(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}

	database := openTestSchema(t, "vera_test_cycles")
	ctx := testOrgCtx(t, database)
	resetTestSequences(t, database)

	if got, _, err := database.NextQuoteSequence(ctx, 1, 26); err != nil || got != 1 {
		t.Fatalf("Datalec first = %d, %v; want 1, nil", got, err)
	}
	if got, _, err := database.NextQuoteSequence(ctx, 2, 26); err != nil || got != 1 {
		t.Fatalf("Infineon first = %d, %v; want 1, nil", got, err)
	}
	if got, _, err := database.NextQuoteSequence(ctx, 1, 26); err != nil || got != 2 {
		t.Fatalf("Datalec second = %d, %v; want 2, nil", got, err)
	}
	if got, _, err := database.NextQuoteSequence(ctx, 1, 27); err != nil || got != 1 {
		t.Fatalf("Datalec new year = %d, %v; want 1, nil", got, err)
	}
	if _, _, err := database.NextQuoteSequence(ctx, 0, 26); err == nil {
		t.Error("customer code 0 allocated; want error")
	}
	if _, _, err := database.NextQuoteSequence(ctx, 100, 26); err == nil {
		t.Error("customer code 100 allocated; want error")
	}
	if _, _, err := database.PeekQuoteSequence(ctx, 1, 100); err == nil {
		t.Error("year 100 peeked; want error")
	}
}

func TestQuoteSequenceOverflowWidensInsteadOfWrapping(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}

	database := openTestSchema(t, "vera_test_overflow")
	ctx := testOrgCtx(t, database)
	resetTestSequences(t, database)

	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	key := SequenceKey(4, 26)
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`INSERT INTO %s.sequence_counters (org_id, name, next_value) VALUES ($2, $1, 9999)
		 ON CONFLICT (org_id, name) DO UPDATE SET next_value = 9999`, database.configSchema()),
		key, testOrgID(t, database)); err != nil {
		t.Fatalf("seed counter: %v", err)
	}
	if got, warn, err := database.NextQuoteSequence(ctx, 4, 26); err != nil || got != 9999 || !warn {
		t.Fatalf("cap allocate = %d, %v, %v; want 9999, true, nil", got, warn, err)
	}
	got, warn, err := database.NextQuoteSequence(ctx, 4, 26)
	if err != nil || got != 10000 || !warn {
		t.Fatalf("overflow allocate = %d, %v, %v; want 10000, true, nil", got, warn, err)
	}
	if number := apicontract.FormatQuoteNumber(4, 26, got); number != "15042610000" {
		t.Errorf("overflow number = %q; want 15042610000", number)
	}
}

func TestQuoteNumberCompositeUniqueness(t *testing.T) {
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}

	database := openTestSchema(t, "vera_test_uniq")
	ctx := testOrgCtx(t, database)
	orgID := testOrgID(t, database)

	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	schema := database.configSchema()
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`DELETE FROM %s.quotations WHERE quote_number = '1504260001'`, schema)); err != nil {
		t.Fatalf("clean quotations: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`DELETE FROM %s.customers WHERE customer_code IN (11, 12)`, schema)); err != nil {
		t.Fatalf("clean customers: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`INSERT INTO %s.customers (org_id, customer_code, legal_name)
		 VALUES ($1, 11, 'Uniq A'), ($1, 12, 'Uniq B')
		 ON CONFLICT DO NOTHING`, schema), orgID); err != nil {
		t.Fatalf("seed customers: %v", err)
	}
	var idA, idB int64
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT id FROM %s.customers WHERE customer_code = 11`, schema)).Scan(&idA); err != nil {
		t.Fatalf("fetch customer A: %v", err)
	}
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT id FROM %s.customers WHERE customer_code = 12`, schema)).Scan(&idB); err != nil {
		t.Fatalf("fetch customer B: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`INSERT INTO %s.quotations (org_id, quote_number, customer_id) VALUES ($1, '1504260001', $2)`, schema), orgID, idA); err != nil {
		t.Fatalf("insert first: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`INSERT INTO %s.quotations (org_id, quote_number, customer_id) VALUES ($1, '1504260001', $2)`, schema), orgID, idB); err != nil {
		t.Fatalf("same number for another customer rejected: %v", err)
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`INSERT INTO %s.quotations (org_id, quote_number, customer_id) VALUES ($1, '1504260001', $2)`, schema), orgID, idA); err == nil {
		t.Error("duplicate (customer, number) accepted; want unique violation")
	}
}
