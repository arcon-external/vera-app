package store

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

func TestDraftCurrencyTravelsWithTheDraft(t *testing.T) {
	ctx := context.Background()
	database := draftTestStore(t)
	owner := draftTestUser(t, database, "draft-a@example.com")

	draft, err := database.CreateDraft(ctx, owner.ID, "USD draft", "Subject", "Client",
		nil, 1, "USD", json.RawMessage(`{"v":1}`))
	if err != nil {
		t.Fatalf("create draft: %v", err)
	}
	if draft.Currency != "USD" {
		t.Errorf("created currency = %q; want USD", draft.Currency)
	}

	loaded, err := database.GetDraft(ctx, draft.ID, owner.ID)
	if err != nil {
		t.Fatalf("get draft: %v", err)
	}
	if loaded.Currency != "USD" {
		t.Errorf("loaded currency = %q; want USD", loaded.Currency)
	}

	updated, err := database.UpdateDraft(ctx, draft.ID, owner.ID, "USD draft",
		"Subject", "Client", nil, 1, json.RawMessage(`{"v":2}`))
	if err != nil {
		t.Fatalf("update draft: %v", err)
	}
	if updated.Currency != "USD" {
		t.Errorf("updated currency = %q; want the original USD stamp", updated.Currency)
	}
}

func TestDraftCurrencyDefaultsToIDR(t *testing.T) {
	ctx := context.Background()
	database := draftTestStore(t)
	owner := draftTestUser(t, database, "draft-a@example.com")

	for _, code := range []string{"", "  ", "idr", "Idr "} {
		draft, err := database.CreateDraft(ctx, owner.ID, "", "", "", nil, 0,
			code, json.RawMessage(`{"v":1}`))
		if err != nil {
			t.Fatalf("create draft with currency %q: %v", code, err)
		}
		if draft.Currency != "IDR" {
			t.Errorf("created currency = %q; want IDR for %q", draft.Currency, code)
		}
		loaded, err := database.GetDraft(ctx, draft.ID, owner.ID)
		if err != nil {
			t.Fatalf("get draft: %v", err)
		}
		if loaded.Currency != "IDR" {
			t.Errorf("loaded currency = %q; want IDR for %q", loaded.Currency, code)
		}
	}
}

func TestDraftCurrencyRejectsUnknownCodes(t *testing.T) {
	ctx := context.Background()
	database := draftTestStore(t)
	owner := draftTestUser(t, database, "draft-a@example.com")

	if _, err := database.CreateDraft(ctx, owner.ID, "", "", "", nil, 0,
		"XX", json.RawMessage(`{"v":1}`)); err == nil {
		t.Fatal("create draft with currency XX succeeded; want rejection")
	} else if !strings.Contains(err.Error(), "draft currency") {
		t.Errorf("error = %v; want it to name the draft currency as the problem", err)
	}
}
