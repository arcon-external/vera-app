package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"unicode/utf8"

	"vera-app/backend/poreport"
)

// Issue #657 / v0.24.0-rc3: fulfillment search is a single tokenized predicate
// over the fields staff remember. These tests drive the store seam against
// disposable Postgres and pin the contract: every field can match, tokens are
// ANDed across fields, LIKE wildcards are literal, the latest revision alone
// supplies subject and leaf text, only saved POs in this organization and
// currency match, and a match never multiplies quotation rows.

func idrQuotation(
	t *testing.T, database *Store, code int, customer, subject string,
	descriptions ...string,
) QuotationRecord {
	t.Helper()
	if len(descriptions) == 0 {
		descriptions = []string{"Plain component"}
	}
	lines := make([]reportQuotationLine, 0, len(descriptions))
	for _, description := range descriptions {
		lines = append(lines, reportQuotationLine{
			Description: description, UoM: "Pc", Qty: 2, Cost: 6_000, Sell: 10_000,
		})
	}
	return seedReportQuotation(t, database, code, customer, subject, "IDR", "FTZ", lines)
}

func searchFulfillment(
	t *testing.T, database *Store, query poreport.FulfillmentQuery,
) poreport.FulfillmentPage {
	t.Helper()
	page, err := database.ReportPurchaseOrderFulfillment(
		poContext(t, database), query, fulfillmentNow())
	if err != nil {
		t.Fatalf("ReportPurchaseOrderFulfillment(%+v): %v", query, err)
	}
	return page
}

func assertSearchHits(
	t *testing.T, database *Store, search string, want ...QuotationRecord,
) poreport.FulfillmentPage {
	t.Helper()
	page := searchFulfillment(t, database,
		fulfillmentQuery("IDR", "all", search, 1, 100))
	if page.Total != len(want) || len(page.Quotations) != len(want) {
		t.Fatalf("search %q = total %d rows %d (%+v); want %d (%v)",
			search, page.Total, len(page.Quotations), page.Quotations, len(want), want)
	}
	byNumber := make(map[string]poreport.FulfillmentQuotation, len(page.Quotations))
	for _, row := range page.Quotations {
		byNumber[row.QuoteNumber] = row
	}
	for _, quotation := range want {
		if _, ok := byNumber[quotation.QuoteNumber]; !ok {
			t.Errorf("search %q did not return %s; got %+v",
				search, quotation.QuoteNumber, page.Quotations)
		}
	}
	return page
}

func TestPurchaseOrderFulfillmentSearchMatchesEachField(t *testing.T) {
	database := openTestSchema(t, "vera_po_rc3_search_fields")
	ctx := poContext(t, database)
	user := poTestUser(t, database)

	byNumber := idrQuotation(t, database, 2, "PT. Number Search",
		"Number lookup subject", "Number lookup line")
	byCustomer := idrQuotation(t, database, 3, "PT. Angkasa Nusantara",
		"Customer lookup subject", "Customer lookup line")
	bySubject := idrQuotation(t, database, 4, "PT. Subject Search",
		"Reinforced gasket assembly", "Subject lookup line")
	byItem := idrQuotation(t, database, 5, "PT. Item Search",
		"Item lookup subject", "Centrifugal impeller")
	bySub := seedReportQuotation(t, database, 6, "PT. Sub Search",
		"Package lookup subject", "IDR", "FTZ", []reportQuotationLine{{
			Description: "Package parent hidden",
			UoM:         "Lot", Qty: 1, Cost: 100, Sell: 150,
			SubItems: []reportQuotationSub{{
				Description: "Ceramic bearing", UoM: "Pc", Qty: 2, Cost: 30, Sell: 50,
			}},
		}})
	byPO := idrQuotation(t, database, 7, "PT. PO Search",
		"PO lookup subject", "PO lookup line")
	finalizeReportPO(t, database, ctx, user, byPO, "CUST-PO-7788", "2026-03-10",
		PurchaseOrderBusinessCategoryFm, nil)

	assertSearchHits(t, database, byNumber.QuoteNumber, byNumber)
	assertSearchHits(t, database, "angkasa", byCustomer)
	assertSearchHits(t, database, "gasket", bySubject)
	assertSearchHits(t, database, "impeller", byItem)
	assertSearchHits(t, database, "bearing", bySub)
	assertSearchHits(t, database, "cust-po-7788", byPO)

	// The subject travels on the row so the screen can show what matched.
	page := assertSearchHits(t, database, "gasket", bySubject)
	if page.Quotations[0].Subject != "Reinforced gasket assembly" {
		t.Errorf("row subject = %q; want Reinforced gasket assembly",
			page.Quotations[0].Subject)
	}

	// The show_sub_prices leaf expansion means the parent package line is not
	// a leaf when its priced children print, so its hidden text is not a match.
	assertSearchHits(t, database, "package parent hidden")
}

func TestPurchaseOrderFulfillmentSearchAndsTokensAcrossFields(t *testing.T) {
	database := openTestSchema(t, "vera_po_rc3_search_and")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	quotation := idrQuotation(t, database, 2, "PT. Multi Token",
		"Hydraulic Valve", "Steel flange", "Rubber gasket")
	finalizeReportPO(t, database, ctx, user, quotation, "PO-TOKEN-9", "2026-03-10",
		PurchaseOrderBusinessCategoryFm, nil)

	assertSearchHits(t, database, "  VALVE   steel ", quotation)
	assertSearchHits(t, database, "flange hydraulic", quotation)
	assertSearchHits(t, database, "valve po-token-9", quotation)
	assertSearchHits(t, database, "valve missing")
}

func TestPurchaseOrderFulfillmentSearchEscapesLikeWildcards(t *testing.T) {
	database := openTestSchema(t, "vera_po_rc3_search_escape")
	literal := idrQuotation(t, database, 2, "PT. Escape Literal",
		"Discount 100% genuine_offer", "Plain component")
	other := idrQuotation(t, database, 3, "PT. Escape Other",
		"Discount 100 percent genuine offer", "Plain component")
	backslash := idrQuotation(t, database, 4, "PT. Escape Backslash",
		`Back\slash path`, "Plain component")

	assertSearchHits(t, database, "%", literal)
	assertSearchHits(t, database, "100%", literal)
	assertSearchHits(t, database, "_", literal)
	assertSearchHits(t, database, "genuine_", literal)
	assertSearchHits(t, database, `\`, backslash)
	assertSearchHits(t, database, "100", literal, other)
}

func TestPurchaseOrderFulfillmentSearchCapsLengthAndRefusesTooManyTokens(t *testing.T) {
	database := openTestSchema(t, "vera_po_rc3_search_limits")
	longSubject := strings.Repeat("a", 230)
	quotation := idrQuotation(t, database, 2, "PT. Limits Search", longSubject,
		"Plain component")

	page := assertSearchHits(t, database, strings.Repeat("A", 250), quotation)
	if got := utf8.RuneCountInString(page.Filter.Search); got != poreport.FulfillmentSearchMaxChars {
		t.Errorf("echoed search length = %d characters; want the %d-character cap",
			got, poreport.FulfillmentSearchMaxChars)
	}

	if _, err := database.ReportPurchaseOrderFulfillment(poContext(t, database),
		fulfillmentQuery("IDR", "all", "one two three four five six", 1, 100),
		fulfillmentNow()); !errors.Is(err, poreport.ErrInvalid) {
		t.Errorf("six-token search error = %v; want poreport.ErrInvalid", err)
	} else if !strings.Contains(err.Error(), "5") {
		t.Errorf("six-token search error = %q; want it to name the five-token limit", err)
	}
	if page := searchFulfillment(t, database,
		fulfillmentQuery("IDR", "all", "one two three four five", 1, 100)); page.Total != 0 {
		t.Errorf("five-token search total = %d; want the empty page", page.Total)
	}

	blank := searchFulfillment(t, database, fulfillmentQuery("IDR", "all", "   ", 1, 100))
	if blank.Total != 1 || blank.Filter.Search != "" {
		t.Errorf("blank search = total %d, filter %q; want every row and no filter",
			blank.Total, blank.Filter.Search)
	}
}

func TestPurchaseOrderFulfillmentSearchUsesLatestRevisionOnly(t *testing.T) {
	database := openTestSchema(t, "vera_po_rc3_search_latest")
	ctx := context.Background()
	quotation := seedReportQuotation(t, database, 2, "PT. Revision Search",
		"Legacy revision subject", "IDR", "FTZ", []reportQuotationLine{{
			Description: "Legacy piston assembly", UoM: "Pc", Qty: 2, Cost: 6_000, Sell: 10_000,
		}})

	_, err := database.SaveRevision(ctx, RevisionDraft{
		QuoteNumber:      quotation.QuoteNumber,
		RevisionNumber:   quotation.RevisionNumber + 1,
		CustomerCode:     quotation.CustomerCode,
		CustomerName:     quotation.CustomerName,
		CustomerAddress:  quotation.CustomerAddress,
		RecipientName:    quotation.RecipientName,
		RecipientAddress: quotation.RecipientAddress,
		Subject:          "Current revision subject",
		Incoterm:         quotation.Incoterm,
		ValidityDays:     quotation.ValidityDays,
		PaymentTermDays:  quotation.PaymentTermDays,
		LeadTimeDays:     quotation.LeadTimeDays,
		DiscountPercent:  0,
		TaxZone:          quotation.TaxZone,
		TaxType:          quotation.TaxType,
		Currency:         quotation.Currency,
		HTMLSnapshot:     "<html>latest search revision</html>",
		Items: []RevisionItem{{
			ItemNo:                1,
			Description:           "Current rotor assembly",
			Qty:                   2,
			UoM:                   "Pc",
			UnitPrice:             6_000,
			OriginalTotal:         12_000,
			MarginalizedUnitPrice: 10_000,
			MarginalizedTotal:     20_000,
			ListUnitPrice:         10_000,
		}},
		Totals: RevisionTotals{
			OriginalSubtotal:          12_000,
			OriginalGrand:             12_000,
			MarginalizedSubtotal:      20_000,
			MarginalizedGrand:         20_000,
			MarginalizedGrandAfterTax: 20_000,
			CustomerGrandTotal:        20_000,
		},
	})
	if err != nil {
		t.Fatalf("save the newer revision: %v", err)
	}

	assertSearchHits(t, database, "legacy")
	assertSearchHits(t, database, "piston")
	page := assertSearchHits(t, database, "current", quotation)
	if page.Quotations[0].Subject != "Current revision subject" ||
		page.Quotations[0].LatestRevision != quotation.RevisionNumber+1 {
		t.Errorf("matched row = %+v; want latest revision subject and number",
			page.Quotations[0])
	}
	assertSearchHits(t, database, "rotor", quotation)
}

func TestPurchaseOrderFulfillmentSearchIgnoresDraftPOsOtherOrgsAndCurrencies(t *testing.T) {
	database := openTestSchema(t, "vera_po_rc3_search_scope")
	ctx := poContext(t, database)
	user := poTestUser(t, database)
	org, err := database.DefaultOrganization(context.Background())
	if err != nil {
		t.Fatalf("default organization: %v", err)
	}
	firstOrgCtx := ContextWithOrg(context.Background(), org.ID)
	schema := database.configSchema()

	draftQuote := idrQuotation(t, database, 2, "PT. Draft Number",
		"Draft number subject", "Draft line")
	draft, err := database.CreatePurchaseOrderDraft(ctx, PurchaseOrderCreate{
		QuotationID:    draftQuote.ID,
		RevisionNumber: draftQuote.RevisionNumber,
		CreatedBy:      user.ID,
	})
	if err != nil {
		t.Fatalf("create draft: %v", err)
	}
	draftInput := draftUpdate(draft, user, draft.Items, nil)
	draftInput.PONumber = "DRAFT-PO-4242"
	draftInput.ExpectedVersion = draft.Version
	if _, err := database.UpdatePurchaseOrderDraft(ctx, draftInput); err != nil {
		t.Fatalf("save draft number: %v", err)
	}
	assertSearchHits(t, database, "draft-po-4242")

	currencyQuote := idrQuotation(t, database, 3, "PT. Currency Search",
		"Currency subject", "Currency line")
	if _, err := database.pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_orders (
			org_id, quotation_id, source_revision, state, customer_id, customer_name,
			po_number, po_number_key, received_date, currency, tax_zone,
			saved_at, saved_by, created_by, updated_by, business_category)
		SELECT $1, q.id, 0, 'saved', q.customer_id, $2,
		       'CURRENCY-USD-55', 'currency-usd-55', DATE '2026-03-10', 'USD', 'FTZ',
		       NOW(), $3, $3, $3, 'FM'
		FROM %s.quotations q WHERE q.id = $4`,
		schema, schema), org.ID, "PT. Currency Search", user.ID, currencyQuote.ID); err != nil {
		t.Fatalf("insert other-currency saved PO: %v", err)
	}
	assertSearchHits(t, database, "currency-usd-55")

	otherQuote := idrQuotation(t, database, 4, "PT. Other Org",
		"Other org subject", "Other org line")
	var otherOrgID string
	if err := database.pool.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.organizations (name) VALUES ('Other Organization') RETURNING id`,
		schema)).Scan(&otherOrgID); err != nil {
		t.Fatalf("create second organization: %v", err)
	}
	if _, err := database.pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_orders (
			org_id, quotation_id, source_revision, state, customer_id, customer_name,
			po_number, po_number_key, received_date, currency, tax_zone,
			saved_at, saved_by, created_by, updated_by, business_category)
		SELECT $1, q.id, 0, 'saved', q.customer_id, $2,
		       'OTHER-ORG-77', 'other-org-77', DATE '2026-03-10', 'IDR', 'FTZ',
		       NOW(), $3, $3, $3, 'FM'
		FROM %s.quotations q WHERE q.id = $4`,
		schema, schema), otherOrgID, "PT. Other Org", user.ID, otherQuote.ID); err != nil {
		t.Fatalf("insert other-organization saved PO: %v", err)
	}

	// The second organization now exists, so read with the captured first-org
	// context: DefaultOrganization would (correctly) refuse the ambiguous seed.
	page, err := database.ReportPurchaseOrderFulfillment(firstOrgCtx,
		fulfillmentQuery("IDR", "all", "other-org-77", 1, 100), fulfillmentNow())
	if err != nil {
		t.Fatalf("search other org PO: %v", err)
	}
	if page.Total != 0 {
		t.Errorf("other-org PO matched = total %d (%+v); want no match",
			page.Total, page.Quotations)
	}
	page, err = database.ReportPurchaseOrderFulfillment(firstOrgCtx,
		fulfillmentQuery("IDR", "all", "other org subject", 1, 100), fulfillmentNow())
	if err != nil {
		t.Fatalf("search other org quotation: %v", err)
	}
	if page.Total != 1 || page.Quotations[0].QuotationID != otherQuote.ID {
		t.Errorf("own quotation search = %+v; want the quotation by its subject", page)
	}
}

func TestPurchaseOrderFulfillmentSearchNoDuplicatesAndCountAcrossPages(t *testing.T) {
	database := openTestSchema(t, "vera_po_rc3_search_pages")
	ctx := poContext(t, database)
	user := poTestUser(t, database)

	records := make([]QuotationRecord, 0, 5)
	for index := 0; index < 5; index++ {
		quotation := idrQuotation(t, database, 2+index,
			fmt.Sprintf("PT. Needle %d", index),
			fmt.Sprintf("Needle subject %d", index),
			"Needle item alpha", "Needle item beta")
		finalizeReportPO(t, database, ctx, user, quotation,
			fmt.Sprintf("CUST-NEEDLE-%d", index), "2026-03-10",
			PurchaseOrderBusinessCategoryFm, nil)
		records = append(records, quotation)
	}

	seen := make(map[int64]bool, len(records))
	for pageNumber := 1; pageNumber <= 3; pageNumber++ {
		page := searchFulfillment(t, database,
			fulfillmentQuery("IDR", "all", "needle", pageNumber, 2))
		if page.Total != 5 || page.TotalPages != 3 || page.Page != pageNumber ||
			page.PageSize != 2 {
			t.Fatalf("page %d metadata = total %d pages %d page %d size %d; want 5/3/%d/2",
				pageNumber, page.Total, page.TotalPages, page.Page, page.PageSize,
				pageNumber)
		}
		wantRows := 2
		if pageNumber == 3 {
			wantRows = 1
		}
		if len(page.Quotations) != wantRows {
			t.Fatalf("page %d rows = %d; want %d", pageNumber, len(page.Quotations), wantRows)
		}
		for _, row := range page.Quotations {
			if seen[row.QuotationID] {
				t.Errorf("quotation %d repeated across pages", row.QuotationID)
			}
			seen[row.QuotationID] = true
			if row.Subject == "" {
				t.Errorf("row %s has no subject", row.QuoteNumber)
			}
		}
	}
	if len(seen) != 5 {
		t.Errorf("distinct rows across pages = %d; want 5", len(seen))
	}
	for _, record := range records {
		if !seen[record.ID] {
			t.Errorf("quotation %s missing from the paged result", record.QuoteNumber)
		}
	}

	past := searchFulfillment(t, database, fulfillmentQuery("IDR", "all", "needle", 9, 2))
	if past.Total != 5 || past.TotalPages != 3 || past.Page != 9 || len(past.Quotations) != 0 {
		t.Errorf("page past end = total %d pages %d page %d rows %d; want 5/3/9/0",
			past.Total, past.TotalPages, past.Page, len(past.Quotations))
	}
}
