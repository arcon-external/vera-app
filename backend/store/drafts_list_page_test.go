package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
)

// Issue #725: the drafts list gains a paged, searchable read beside the
// unpaged ListDrafts. These tests drive the real store against disposable
// Postgres: paging keeps the newest-changed-first order, totals count only the
// caller's own drafts, search tokens cover label, customer name and subject
// with wildcards escaped, and the shared bounds refuse rather than clamp.

func listPageDraft(
	t *testing.T, database *Store, ownerID int64, label, customerName, subject string,
) Draft {
	t.Helper()
	draft, err := database.CreateDraft(context.Background(), ownerID, label, subject,
		customerName, nil, 1, "IDR", json.RawMessage(`{"v":1}`))
	if err != nil {
		t.Fatalf("create draft %q: %v", label, err)
	}
	return draft
}

func TestListDraftsPageIsolatesOwnersAndPages(t *testing.T) {
	ctx := context.Background()
	database := draftTestStore(t)
	owner := draftTestUser(t, database, "draft-a@example.com")
	intruder := draftTestUser(t, database, "draft-b@example.com")

	created := make([]Draft, 0, 5)
	for index := 1; index <= 5; index++ {
		created = append(created, listPageDraft(t, database, owner.ID,
			fmt.Sprintf("Owner draft %02d", index), "PT. Owner Buyer", "Owner subject"))
	}
	for index := 1; index <= 3; index++ {
		listPageDraft(t, database, intruder.ID,
			fmt.Sprintf("Intruder draft %02d", index), "PT. Intruder", "Secret subject")
	}

	// Change the oldest draft last: it must move to the front of the listing.
	updated, err := database.UpdateDraft(ctx, created[0].ID, owner.ID,
		"Owner draft 01 revised", "Owner subject", "PT. Owner Buyer", nil, 2,
		json.RawMessage(`{"v":2}`))
	if err != nil {
		t.Fatalf("revise oldest draft: %v", err)
	}

	unpaged, err := database.ListDrafts(ctx, owner.ID)
	if err != nil {
		t.Fatalf("ListDrafts: %v", err)
	}
	if len(unpaged) != 5 {
		t.Fatalf("owner unpaged drafts = %d; want 5", len(unpaged))
	}
	if unpaged[0].ID != updated.ID {
		t.Errorf("newest-changed draft = %d; want the revised %d", unpaged[0].ID, updated.ID)
	}

	first, err := database.ListDraftsPage(ctx, owner.ID, ListQuery{Page: 1, PageSize: 2})
	if err != nil {
		t.Fatalf("ListDraftsPage page 1: %v", err)
	}
	if first.Page != 1 || first.PageSize != 2 || first.Total != 5 || first.TotalPages != 3 {
		t.Errorf("drafts page meta = %d/%d/%d/%d; want 1/2/5/3",
			first.Page, first.PageSize, first.Total, first.TotalPages)
	}
	if len(first.Drafts) != 2 {
		t.Fatalf("drafts page 1 rows = %d; want 2", len(first.Drafts))
	}
	for index, row := range first.Drafts {
		if row.ID != unpaged[index].ID {
			t.Errorf("drafts page row %d id = %d; want unpaged %d",
				index, row.ID, unpaged[index].ID)
		}
	}

	beyond, err := database.ListDraftsPage(ctx, owner.ID, ListQuery{Page: 4, PageSize: 2})
	if err != nil {
		t.Fatalf("drafts page past end: %v", err)
	}
	if len(beyond.Drafts) != 0 || beyond.Total != 5 || beyond.TotalPages != 3 {
		t.Errorf("drafts past end = %d rows total %d pages %d; want 0/5/3",
			len(beyond.Drafts), beyond.Total, beyond.TotalPages)
	}

	// Another account's drafts never appear or count for the owner.
	intruderPage, err := database.ListDraftsPage(ctx, intruder.ID, ListQuery{Page: 1, PageSize: 25})
	if err != nil {
		t.Fatalf("intruder ListDraftsPage: %v", err)
	}
	if intruderPage.Total != 3 || len(intruderPage.Drafts) != 3 {
		t.Fatalf("intruder page = %d rows total %d; want 3", len(intruderPage.Drafts), intruderPage.Total)
	}
	for _, row := range intruderPage.Drafts {
		if strings.HasPrefix(row.Label, "Owner") {
			t.Errorf("owner draft %q leaked into intruder list", row.Label)
		}
	}

	// A search matching both accounts counts only the caller's rows.
	secret, err := database.ListDraftsPage(ctx, owner.ID,
		ListQuery{Page: 1, PageSize: 25, Search: "subject"})
	if err != nil {
		t.Fatalf("owner subject search: %v", err)
	}
	if secret.Total != 5 || len(secret.Drafts) != 5 {
		t.Errorf("owner subject search = %d rows total %d; want 5", len(secret.Drafts), secret.Total)
	}
	intruderSecret, err := database.ListDraftsPage(ctx, intruder.ID,
		ListQuery{Page: 1, PageSize: 25, Search: "subject"})
	if err != nil {
		t.Fatalf("intruder subject search: %v", err)
	}
	if intruderSecret.Total != 3 {
		t.Errorf("intruder subject search total = %d; want 3 (own only)", intruderSecret.Total)
	}
}

func TestListDraftsPageSearchesLabelCustomerAndSubject(t *testing.T) {
	ctx := context.Background()
	database := draftTestStore(t)
	owner := draftTestUser(t, database, "draft-a@example.com")
	other := draftTestUser(t, database, "draft-b@example.com")

	byLabel := listPageDraft(t, database, owner.ID, "Factory roof estimate", "PT. Satu", "Plain")
	byCustomer := listPageDraft(t, database, owner.ID, "", "PT. Angkasa Nusantara", "Plain")
	bySubject := listPageDraft(t, database, owner.ID, "", "PT. Tiga", "Reinforced Gasket Assembly")
	escaped := listPageDraft(t, database, owner.ID, `Discount 50%_off\path`, "PT. Empat", "Escapes")
	// Another user's draft with every search field matching must not be counted.
	listPageDraft(t, database, other.ID, "Factory roof estimate", "PT. Angkasa Nusantara",
		"Reinforced Gasket Assembly")

	search := func(term string) DraftListPage {
		t.Helper()
		page, err := database.ListDraftsPage(ctx, owner.ID, ListQuery{
			Page: 1, PageSize: 25, Search: term,
		})
		if err != nil {
			t.Fatalf("draft search %q: %v", term, err)
		}
		return page
	}
	expectIDs := func(term string, want ...int64) {
		t.Helper()
		page := search(term)
		if len(page.Drafts) != len(want) || page.Total != len(want) {
			t.Fatalf("draft search %q = %d rows total %d (%+v); want %d",
				term, len(page.Drafts), page.Total, page.Drafts, len(want))
		}
		for _, wantID := range want {
			found := false
			for _, row := range page.Drafts {
				if row.ID == wantID {
					found = true
				}
			}
			if !found {
				t.Errorf("draft search %q did not return draft %d", term, wantID)
			}
		}
	}

	expectIDs("roof", byLabel.ID)
	expectIDs("angkasa", byCustomer.ID)
	expectIDs("gasket assembly", bySubject.ID)
	// Tokens are ANDed and may match different fields.
	expectIDs("  ROOF   factory ", byLabel.ID)
	expectIDs("angkasa plain", byCustomer.ID)
	expectIDs("angkasa gasket")
	expectIDs("angkasa roof")
	expectIDs(`50%_off\path`, escaped.ID)
	expectIDs("%", escaped.ID)
	expectIDs("_", escaped.ID)

	blank := search("   ")
	if blank.Total != 4 || len(blank.Drafts) != 4 {
		t.Errorf("blank draft search total = %d rows = %d; want all 4", blank.Total, len(blank.Drafts))
	}

	invalid := []ListQuery{
		{Page: 1, PageSize: -1},
		{Page: 1, PageSize: 101},
		{Page: 1, PageSize: 25, Search: strings.Repeat("a", 201)},
		{Page: 1, PageSize: 25, Search: "one two three four five six"},
	}
	for _, query := range invalid {
		if _, err := database.ListDraftsPage(ctx, owner.ID, query); !errors.Is(err, ErrListQueryInvalid) {
			t.Errorf("draft query %+v error = %v; want ErrListQueryInvalid", query, err)
		}
	}
	defaulted, err := database.ListDraftsPage(ctx, owner.ID, ListQuery{})
	if err != nil {
		t.Fatalf("draft default query: %v", err)
	}
	if defaulted.Page != 1 || defaulted.PageSize != 25 || defaulted.Total != 4 {
		t.Errorf("draft default query meta = %+v; want page 1 size 25 total 4", defaulted)
	}
}
