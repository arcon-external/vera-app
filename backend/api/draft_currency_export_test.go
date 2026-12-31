package api

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"vera-app/backend/store"
)

func setDraftTestProfileCurrency(t *testing.T, database *store.Store, code string) {
	t.Helper()
	if _, err := database.UpdateCompanyProfile(context.Background(), store.CompanyProfile{
		LegalName: "PT Arcon Penta Persada",
		Currency:  code,
	}); err != nil {
		t.Fatalf("set company currency %s: %v", code, err)
	}
}

func TestExportRefusesDraftCurrencyMismatch(t *testing.T) {
	server, token, _, database := draftTestServer(t, "vera_api_draft_export_currency")

	setDraftTestProfileCurrency(t, database, "IDR")
	draftID := saveDraft(t, server, token, draftSaveBody(`{"v":1}`, 1))
	setDraftTestProfileCurrency(t, database, "USD")

	code, body := doJSON(t, server, http.MethodPost, "/v1/quotations/export", token, map[string]any{
		"input":   quotationInput(),
		"draftId": draftID,
	})
	if code != http.StatusUnprocessableEntity {
		t.Fatalf("export under a switched currency = %d; want 422 (%v)", code, body)
	}
	message, _ := body["error"].(string)
	for _, want := range []string{"IDR", "USD"} {
		if !strings.Contains(message, want) {
			t.Errorf("refusal = %q; want it to name %s", message, want)
		}
	}

	code, list := doJSON(t, server, http.MethodGet, "/v1/drafts", token, nil)
	if code != http.StatusOK {
		t.Fatalf("drafts after the refusal = %d; want 200", code)
	}
	if drafts, _ := list["drafts"].([]any); len(drafts) != 1 {
		t.Fatalf("%d drafts survived the refused export; want the one kept", len(drafts))
	}
}

func TestExportProceedsUnderMatchingCurrency(t *testing.T) {
	server, token, _, database := draftTestServer(t, "vera_api_draft_export_currency_ok")

	setDraftTestProfileCurrency(t, database, "IDR")
	draftID := saveDraft(t, server, token, draftSaveBody(`{"v":1}`, 1))

	code, exported := doJSON(t, server, http.MethodPost, "/v1/quotations/export", token, map[string]any{
		"input":   quotationInput(),
		"draftId": draftID,
	})
	if code != http.StatusCreated {
		t.Fatalf("export under a matching currency = %d; want 201 (%v)", code, exported)
	}

	code, list := doJSON(t, server, http.MethodGet, "/v1/drafts", token, nil)
	if code != http.StatusOK {
		t.Fatalf("drafts = %d; want 200", code)
	}
	if drafts, _ := list["drafts"].([]any); len(drafts) != 0 {
		t.Errorf("%d drafts survived the export; want 0", len(drafts))
	}
}
