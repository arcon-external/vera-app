package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
)

// Issue #725: the quotation archive gains a paged, searchable read beside the
// unpaged ListQuotations the desktop already calls. These tests drive the real
// store against disposable Postgres: the ordering is unchanged, the match is
// tokenized across the quote number, the latest revision's customer snapshot
// and its subject only, LIKE wildcards are literal, the bounds refuse rather
// than clamp, and a page beyond the end keeps the true total.

func listPageQuotation(
	t *testing.T, database *Store, code int16, customerName, subject string,
) QuotationRecord {
	t.Helper()
	record, err := database.SaveRevision(context.Background(), RevisionDraft{
		CustomerCode:     code,
		CustomerName:     customerName,
		CustomerAddress:  "Jl. Page " + customerName,
		RecipientName:    "Budi Santoso",
		RecipientAddress: "Jl. Recipient 9",
		Subject:          subject,
		Incoterm:         "EXW",
		ValidityDays:     30,
		PaymentTermDays:  30,
		LeadTimeDays:     10,
		TaxZone:          "NonFTZ",
		TaxCategory:      "SupplyInstall",
		Currency:         "IDR",
		HTMLSnapshot:     "<html>snapshot</html>",
		Items: []RevisionItem{{
			ItemNo:                1,
			Description:           "Page item",
			Qty:                   1,
			UoM:                   "Lot",
			UnitPrice:             1000,
			OriginalTotal:         1000,
			MarginalizedUnitPrice: 1000,
			MarginalizedTotal:     1000,
			ListUnitPrice:         1000,
		}},
		Totals: RevisionTotals{
			OriginalSubtotal:          1000,
			OriginalGrand:             1000,
			MarginalizedSubtotal:      1000,
			MarginalizedGrand:         1000,
			MarginalizedGrandAfterTax: 1000,
			CustomerGrandTotal:        1000,
		},
	})
	if err != nil {
		t.Fatalf("seed quotation %q: %v", subject, err)
	}
	return record
}

func TestListQuotationsPagePagesAndCounts(t *testing.T) {
	database := openTestSchema(t, "vera_quotation_list_page")
	ctx := context.Background()

	for index := 1; index <= 5; index++ {
		code := int16(2)
		if index%2 == 0 {
			code = 3
		}
		listPageQuotation(t, database, code, fmt.Sprintf("PT. Buyer %d", index),
			fmt.Sprintf("Quotation subject %02d", index))
	}

	unpaged, err := database.ListQuotations(ctx)
	if err != nil {
		t.Fatalf("ListQuotations: %v", err)
	}
	if len(unpaged) != 5 {
		t.Fatalf("unpaged rows = %d; want 5", len(unpaged))
	}

	first, err := database.ListQuotationsPage(ctx, ListQuery{Page: 1, PageSize: 2})
	if err != nil {
		t.Fatalf("ListQuotationsPage page 1: %v", err)
	}
	if first.Page != 1 || first.PageSize != 2 || first.Total != 5 || first.TotalPages != 3 {
		t.Errorf("page meta = %d/%d/%d/%d; want 1/2/5/3",
			first.Page, first.PageSize, first.Total, first.TotalPages)
	}
	if len(first.Quotations) != 2 {
		t.Fatalf("page 1 rows = %d; want 2", len(first.Quotations))
	}
	// Paging must not reorder: the unpaged list stays newest quotation first.
	for index, row := range first.Quotations {
		if row.ID != unpaged[index].ID {
			t.Errorf("paged row %d id = %d; want unpaged %d", index, row.ID, unpaged[index].ID)
		}
	}

	second, err := database.ListQuotationsPage(ctx, ListQuery{Page: 2, PageSize: 2})
	if err != nil {
		t.Fatalf("ListQuotationsPage page 2: %v", err)
	}
	if len(second.Quotations) != 2 || second.Quotations[0].ID != unpaged[2].ID {
		t.Errorf("page 2 rows = %+v; want rows 3 and 4", second.Quotations)
	}

	third, err := database.ListQuotationsPage(ctx, ListQuery{Page: 3, PageSize: 2})
	if err != nil {
		t.Fatalf("ListQuotationsPage page 3: %v", err)
	}
	if len(third.Quotations) != 1 || third.Total != 5 || third.TotalPages != 3 {
		t.Errorf("page 3 = %d rows meta %d/%d; want 1 row and 5/3",
			len(third.Quotations), third.Total, third.TotalPages)
	}

	beyond, err := database.ListQuotationsPage(ctx, ListQuery{Page: 4, PageSize: 2})
	if err != nil {
		t.Fatalf("ListQuotationsPage beyond the end: %v", err)
	}
	if len(beyond.Quotations) != 0 {
		t.Errorf("page past the end rows = %d; want 0", len(beyond.Quotations))
	}
	if beyond.Total != 5 || beyond.TotalPages != 3 || beyond.Page != 4 {
		t.Errorf("page past the end meta = %+v; want page 4 total 5 pages 3", beyond)
	}

	all, err := database.ListQuotationsPage(ctx, ListQuery{Page: 1, PageSize: 25})
	if err != nil {
		t.Fatalf("ListQuotationsPage unfiltered: %v", err)
	}
	if len(all.Quotations) != 5 || all.Total != 5 || all.TotalPages != 1 {
		t.Errorf("unfiltered page = %d rows total %d pages %d; want 5/5/1",
			len(all.Quotations), all.Total, all.TotalPages)
	}
}

func TestListQuotationsPageSearchesLatestRevisionFields(t *testing.T) {
	database := openTestSchema(t, "vera_quotation_list_search")
	ctx := context.Background()

	byNumber := listPageQuotation(t, database, 2, "PT. Number Buyer", "Plain subject")
	byCustomer := listPageQuotation(t, database, 3, "PT. Angkasa Nusantara", "Other subject")
	bySubject := listPageQuotation(t, database, 2, "PT. Subject Buyer", "Reinforced Gasket Assembly")
	revised := listPageQuotation(t, database, 3, "PT. Revised Buyer", "Original wording")

	// Revise one quotation: only the latest revision's subject is searchable.
	revisionDraft := RevisionDraft{
		QuoteNumber:      revised.QuoteNumber,
		RevisionNumber:   1,
		CustomerCode:     3,
		CustomerName:     "PT. Revised Buyer",
		CustomerAddress:  "Jl. Revised",
		RecipientName:    "Budi Santoso",
		RecipientAddress: "Jl. Recipient 9",
		Subject:          "Revised wording",
		Incoterm:         "EXW",
		ValidityDays:     30,
		PaymentTermDays:  30,
		LeadTimeDays:     10,
		TaxZone:          "NonFTZ",
		TaxCategory:      "SupplyInstall",
		Currency:         "IDR",
		HTMLSnapshot:     "<html>snapshot</html>",
		Items: []RevisionItem{{
			ItemNo:                1,
			Description:           "Page item",
			Qty:                   1,
			UoM:                   "Lot",
			UnitPrice:             1000,
			OriginalTotal:         1000,
			MarginalizedUnitPrice: 1000,
			MarginalizedTotal:     1000,
			ListUnitPrice:         1000,
		}},
		Totals: RevisionTotals{
			OriginalSubtotal:          1000,
			OriginalGrand:             1000,
			MarginalizedSubtotal:      1000,
			MarginalizedGrand:         1000,
			MarginalizedGrandAfterTax: 1000,
			CustomerGrandTotal:        1000,
		},
	}
	if _, err := database.SaveRevision(ctx, revisionDraft); err != nil {
		t.Fatalf("save revision 1: %v", err)
	}

	const searchPageSize = 25
	search := func(term string) []QuotationSummary {
		t.Helper()
		page, err := database.ListQuotationsPage(ctx, ListQuery{
			Page: 1, PageSize: searchPageSize, Search: term,
		})
		if err != nil {
			t.Fatalf("search %q: %v", term, err)
		}
		return page.Quotations
	}

	expectIDs := func(term string, want ...int64) {
		t.Helper()
		got := search(term)
		if len(got) != len(want) {
			t.Fatalf("search %q rows = %d (%+v); want %d", term, len(got), got, len(want))
		}
		for _, wantID := range want {
			found := false
			for _, row := range got {
				if row.ID == wantID {
					found = true
				}
			}
			if !found {
				t.Errorf("search %q did not return quotation %d", term, wantID)
			}
		}
	}

	expectIDs(byNumber.QuoteNumber, byNumber.ID)
	expectIDs("angkasa", byCustomer.ID)
	expectIDs("gasket assembly", bySubject.ID)
	expectIDs("  GASKET   reinforced ", bySubject.ID)
	expectIDs("revised wording", revised.ID)
	// The older revision's subject is not what the archive displays or searches.
	expectIDs("original wording")
	// Tokens are ANDed, and each token may match a different field.
	expectIDs("subject gasket", bySubject.ID)
	expectIDs("buyer gasket", bySubject.ID)
	expectIDs("number buyer", byNumber.ID)
	expectIDs("gasket number")

	// The total is the matching count, not the page size or all rows.
	page, err := database.ListQuotationsPage(ctx, ListQuery{
		Page: 1, PageSize: 1, Search: "buyer",
	})
	if err != nil {
		t.Fatalf("page count: %v", err)
	}
	if page.Total != 3 || page.TotalPages != 3 || len(page.Quotations) != 1 {
		t.Errorf("matched page = %d rows total %d pages %d; want 1/3/3",
			len(page.Quotations), page.Total, page.TotalPages)
	}

	// A blank or whitespace search means no filter, not a literal empty token.
	all, err := database.ListQuotationsPage(ctx, ListQuery{Page: 1, PageSize: 25, Search: "   "})
	if err != nil {
		t.Fatalf("blank search: %v", err)
	}
	if all.Total != 4 || len(all.Quotations) != 4 {
		t.Errorf("blank search total = %d rows = %d; want all 4", all.Total, len(all.Quotations))
	}
}

func TestListQuotationsPageEscapesWildcardsAndRefusesInvalidInput(t *testing.T) {
	database := openTestSchema(t, "vera_quotation_list_escape")
	ctx := context.Background()

	literal := listPageQuotation(t, database, 2, `PT. Fifty 50%_off\path`, "Literal subject")
	other := listPageQuotation(t, database, 3, "PT. Other Buyer", "Plain subject")

	search := func(term string) QuotationListPage {
		t.Helper()
		page, err := database.ListQuotationsPage(ctx, ListQuery{
			Page: 1, PageSize: 25, Search: term,
		})
		if err != nil {
			t.Fatalf("search %q: %v", term, err)
		}
		return page
	}

	exact := search(`50%_off\path`)
	if exact.Total != 1 || len(exact.Quotations) != 1 || exact.Quotations[0].ID != literal.ID {
		t.Errorf("literal wildcard search = %+v; want only quotation %d", exact, literal.ID)
	}
	wild := search("%")
	if wild.Total != 1 || len(wild.Quotations) != 1 || wild.Quotations[0].ID != literal.ID {
		t.Errorf("bare percent search = %+v; want only the literal percent row", wild)
	}
	underscore := search("_")
	if underscore.Total != 1 || underscore.Quotations[0].ID != literal.ID {
		t.Errorf("bare underscore search = %+v; want only the literal underscore row", underscore)
	}
	if got := search("plain"); got.Total != 1 || got.Quotations[0].ID != other.ID {
		t.Errorf("plain search = %+v; want the other row", got)
	}

	// The store mirrors the PO list's conventions: a missing page (zero) is
	// the first page and a zero page size keeps the 25-row default, while an
	// out-of-range size is refused rather than clamped.
	defaulted, err := database.ListQuotationsPage(ctx, ListQuery{})
	if err != nil {
		t.Fatalf("default query: %v", err)
	}
	if defaulted.Page != 1 || defaulted.PageSize != 25 || defaulted.Total != 2 {
		t.Errorf("default query meta = %+v; want page 1 size 25 total 2", defaulted)
	}

	invalid := []struct {
		name  string
		query ListQuery
	}{
		{"page size negative", ListQuery{Page: 1, PageSize: -5}},
		{"page size above bound", ListQuery{Page: 1, PageSize: 101}},
		{"search over 200 characters", ListQuery{Page: 1, PageSize: 25, Search: strings.Repeat("a", 201)}},
		{"search over five tokens", ListQuery{Page: 1, PageSize: 25, Search: "one two three four five six"}},
		// floor(MaxInt64/25)+2: the offset cannot be represented as int64.
		{"unrepresentable offset", ListQuery{Page: 368934881474191034, PageSize: 25}},
	}
	for _, tc := range invalid {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := database.ListQuotationsPage(ctx, tc.query); !errors.Is(err, ErrListQueryInvalid) {
				t.Errorf("query %+v error = %v; want ErrListQueryInvalid", tc.query, err)
			}
		})
	}

	// The boundaries themselves are accepted.
	for _, allowed := range []ListQuery{
		{Page: 1, PageSize: 1},
		{Page: 1, PageSize: 100},
		{Page: 1, PageSize: 25, Search: strings.Repeat("a", 200)},
		{Page: 1, PageSize: 25, Search: "one two three four five"},
	} {
		if _, err := database.ListQuotationsPage(ctx, allowed); err != nil {
			t.Errorf("allowed query %+v refused: %v", allowed, err)
		}
	}
}
