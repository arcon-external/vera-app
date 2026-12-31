//go:build chromedp

package backend

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"vera-app/backend/auth"
	"vera-app/backend/render"
	chromedprenderer "vera-app/backend/render/chromedp"
	"vera-app/backend/store"
)

func TestExportMockQuotation(t *testing.T) {
	if os.Getenv("VERA_MOCK_EXPORT") != "1" {
		t.Skip("set VERA_MOCK_EXPORT=1 (with VERA_POSTGRES_DSN, VERA_SIGNING_KEY, VERA_VISUAL_ARTIFACT_DIR) to export a real {TEST} mock")
	}
	dsn := os.Getenv("VERA_POSTGRES_DSN")
	signingKey := os.Getenv("VERA_SIGNING_KEY")
	dir := os.Getenv("VERA_VISUAL_ARTIFACT_DIR")
	if dsn == "" || signingKey == "" || dir == "" {
		t.Fatal("VERA_POSTGRES_DSN, VERA_SIGNING_KEY and VERA_VISUAL_ARTIFACT_DIR are all required")
	}
	base := os.Getenv("VERA_MOCK_BASE_URL")
	if base == "" {
		base = "https://api.arconpentapersada.co.id"
	}
	ctx := context.Background()

	database, err := store.Open(ctx, store.Config{DSN: dsn, Schema: os.Getenv("VERA_POSTGRES_SCHEMA")})
	if err != nil {
		t.Fatalf("open database: %v", err)
	}
	defer database.Close()
	key, err := LoadSigningKey(signingKey)
	if err != nil {
		t.Fatalf("load signing key: %v", err)
	}
	signer := NewSigner(key)

	stored, err := database.ListClients(ctx)
	if err != nil {
		t.Fatalf("list clients: %v", err)
	}
	if len(stored) == 0 {
		t.Fatal("database has no clients; a mock must name a real recipient")
	}
	directory := make([]ManagedClient, 0, len(stored))
	for _, c := range stored {
		directory = append(directory, ManagedClient{
			Name: c.Name, PrimaryAddress: c.PrimaryAddress,
			ID: c.ID, QuotationCount: c.QuotationCount, Code: c.Code,
		})
	}

	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	q.customerDirectory = directory
	q.SetStore(database)
	if err := Startup(q, ctx); err != nil {
		t.Fatalf("startup: %v", err)
	}

	customer := directory[0]
	for _, c := range directory {
		if c.Code == 2 {
			customer = c
			break
		}
	}
	input := mockMixedInput()
	input.Subject = "{TEST} MEP and controls package: lighting, HVAC automation, exhaust and preventive maintenance"
	input.CustomerID = uint8(customer.Code)

	if err := q.Prepare(input); err != nil {
		t.Fatalf("prepare: %v", err)
	}

	yy := store.CurrentYY()
	sequence, warn, err := database.NextQuoteSequence(ctx, int(input.CustomerID), yy)
	if err != nil {
		t.Fatalf("allocate quote number: %v", err)
	}
	quoteNumber := FormatQuoteNumber(input.CustomerID, uint8(yy), sequence)
	q.SetQuoteNumber(quoteNumber, 0)
	uuid, err := store.NewQuotationUUID()
	if err != nil {
		t.Fatalf("allocate quotation identity: %v", err)
	}
	shortID := store.ShortIDForRevision(uuid, 0)
	if err := q.SetVerifyURL(base + "/v/" + shortID); err != nil {
		t.Fatalf("build verification code: %v", err)
	}

	snapshot, err := q.GetQuotationPreviewHTML()
	if err != nil {
		t.Fatalf("render snapshot: %v", err)
	}
	draft, err := q.DraftRevision(snapshot, nil, "")
	if err != nil {
		t.Fatalf("build revision draft: %v", err)
	}
	draft.QuotationUUID = uuid
	signature, digest := signer.SignRevision(SignableFromData(q.Data))
	draft.Signature = signature
	draft.SigKeyID = signer.KeyID()
	draft.CanonicalSHA256 = digest
	draft.IssuerName = q.Data.CompanyName

	if got := q.Data.Subject; len(got) < 6 || got[:6] != "{TEST}" {
		t.Fatalf("refusing to save: subject %q lost the {TEST} prefix", got)
	}

	record, err := database.SaveRevision(ctx, draft)
	if err != nil {
		t.Fatalf("save revision: %v", err)
	}

	evidence, err := database.GetRevisionEvidenceByShortID(ctx, shortID)
	if err != nil {
		t.Fatalf("load evidence back: %v", err)
	}
	signedCanonical := string(CanonicalRevision(SignableFromData(q.Data)))
	storedCanonical := string(CanonicalRevision(SignableFromEvidence(evidence)))
	if signedCanonical != storedCanonical {
		t.Errorf("signed and stored canonical payloads disagree:\n--- signed at export ---\n%s\n--- recomputed from storage ---\n%s",
			signedCanonical, storedCanonical)
	}

	in, err := q.renderInput()
	if err != nil {
		t.Fatalf("renderer input: %v", err)
	}
	nativePDF, err := render.Active.Render(ctx, in)
	if err != nil {
		t.Fatalf("native render: %v", err)
	}
	browserPDF, err := chromedprenderer.New().Render(ctx, in)
	if err != nil {
		t.Fatalf("browser render: %v", err)
	}

	nativePath := filepath.Join(dir, "mock-"+record.QuoteNumber+"-native.pdf")
	browserPath := filepath.Join(dir, "mock-"+record.QuoteNumber+"-browser.pdf")
	if err := os.WriteFile(nativePath, nativePDF, 0o644); err != nil {
		t.Fatalf("write native: %v", err)
	}
	if err := os.WriteFile(browserPath, browserPDF, 0o644); err != nil {
		t.Fatalf("write browser: %v", err)
	}
	if err := database.AttachDocument(ctx, record.ID, record.RevisionNumber, nativePDF, nativePath); err != nil {
		t.Fatalf("attach document: %v", err)
	}

	if warn {
		t.Logf("sequence warning: this customer's numbering is approaching the 4-digit cap")
	}
	t.Logf("exported {TEST} quotation %s revision %d, verify at %s/v/%s",
		record.QuoteNumber, record.RevisionNumber, base, shortID)
	t.Logf("artifacts: %s and %s", nativePath, browserPath)
}

func TestDeleteMockQuotations(t *testing.T) {
	if os.Getenv("VERA_MOCK_CLEANUP") != "1" {
		t.Skip("set VERA_MOCK_CLEANUP=1 (with VERA_POSTGRES_DSN) to delete the {TEST} mock quotations")
	}
	dsn := os.Getenv("VERA_POSTGRES_DSN")
	if dsn == "" {
		t.Fatal("VERA_POSTGRES_DSN is required")
	}
	var only map[string]bool
	if raw := strings.TrimSpace(os.Getenv("VERA_MOCK_NUMBERS")); raw != "" {
		only = make(map[string]bool)
		for _, number := range strings.Split(raw, ",") {
			if number = strings.TrimSpace(number); number != "" {
				only[number] = true
			}
		}
	}
	ctx := context.Background()
	database, err := store.Open(ctx, store.Config{DSN: dsn, Schema: os.Getenv("VERA_POSTGRES_SCHEMA")})
	if err != nil {
		t.Fatalf("open database: %v", err)
	}
	defer database.Close()

	list, err := database.ListQuotations(ctx)
	if err != nil {
		t.Fatalf("list quotations: %v", err)
	}
	deleted := 0
	for _, q := range list {
		if only != nil && !only[q.QuoteNumber] {
			continue
		}
		if only == nil && !strings.HasPrefix(q.Subject, "{TEST}") {
			continue
		}
		if !strings.HasPrefix(q.Subject, "{TEST}") {
			t.Errorf("quotation %s was named for deletion but its subject %q is not a {TEST} mock; refusing to touch it", q.QuoteNumber, q.Subject)
			continue
		}
		if err := database.DeleteQuotation(ctx, q.ID); err != nil {
			t.Fatalf("delete %s: %v", q.QuoteNumber, err)
		}
		t.Logf("deleted {TEST} quotation %s (id %d)", q.QuoteNumber, q.ID)
		deleted++
	}

	remaining, err := database.ListQuotations(ctx)
	if err != nil {
		t.Fatalf("re-list quotations: %v", err)
	}
	for _, q := range remaining {
		if only != nil {
			if only[q.QuoteNumber] {
				t.Errorf("quotation %s still present after deletion", q.QuoteNumber)
			}
			continue
		}
		if strings.HasPrefix(q.Subject, "{TEST}") {
			t.Errorf("quotation %s still present after deletion", q.QuoteNumber)
		}
	}
	t.Logf("deleted %d {TEST} quotation(s)", deleted)
}
