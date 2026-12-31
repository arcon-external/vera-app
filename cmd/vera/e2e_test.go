package main

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"vera-app/backend"
	"vera-app/backend/api"
	"vera-app/backend/auth"
	"vera-app/backend/render"
	"vera-app/backend/store"
)

const e2eSchema = "vera_cli_e2e"

const (
	e2eAdminEmail    = "cli-admin@example.com"
	e2eAdminName     = "CLI Admin"
	e2eAdminPassword = "cli-e2e-password"
)

func e2eServer(t *testing.T) string {
	t.Helper()
	dsn := strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN"))
	if dsn == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run the CLI end-to-end test")
	}
	ctx := context.Background()

	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("connect for the schema reset: %v", err)
	}
	if _, err := pool.Exec(ctx, `DROP SCHEMA IF EXISTS "`+e2eSchema+`" CASCADE`); err != nil {
		pool.Close()
		t.Fatalf("reset the test schema: %v", err)
	}
	pool.Close()

	database, err := store.Open(ctx, store.Config{DSN: dsn, Schema: e2eSchema})
	if err != nil {
		t.Fatalf("open the test database: %v", err)
	}
	t.Cleanup(database.Close)

	service := auth.NewService(database)
	if _, err := service.Bootstrap(ctx, e2eAdminEmail, e2eAdminName, e2eAdminPassword); err != nil {
		t.Fatalf("bootstrap the admin: %v", err)
	}

	templates := &backend.Quotation{}
	if err := backend.Startup(templates, ctx); err != nil {
		t.Fatalf("load the embedded templates: %v", err)
	}

	server := api.NewServer(database, service, templates)
	seed := make([]byte, ed25519.SeedSize)
	for i := range seed {
		seed[i] = byte(17 + i)
	}
	signer := backend.NewSigner(ed25519.NewKeyFromSeed(seed))
	if err := database.RegisterSigningKey(ctx, signer.KeyID(), signer.PublicKeyHex()); err != nil {
		t.Fatalf("register the signing key: %v", err)
	}
	server.SetSigner(signer)

	httpServer := httptest.NewServer(server)
	t.Cleanup(httpServer.Close)
	return httpServer.URL
}

func withStdin(t *testing.T, input string, fn func()) {
	t.Helper()
	original := os.Stdin
	reader, writer, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	os.Stdin = reader
	defer func() {
		os.Stdin = original
		reader.Close()
	}()
	go func() {
		_, _ = writer.WriteString(input)
		writer.Close()
	}()
	fn()
}

func mustRun(t *testing.T, args ...string) string {
	t.Helper()
	code, stdout, stderr := runCLI(t, args...)
	if code != exitOK {
		t.Fatalf("vera %s\nexit %d\nstdout: %s\nstderr: %s",
			strings.Join(args, " "), code, stdout, stderr)
	}
	return stdout
}

func decodeJSON(t *testing.T, stdout string) map[string]any {
	t.Helper()
	var payload map[string]any
	if err := json.Unmarshal([]byte(stdout), &payload); err != nil {
		t.Fatalf("output was not JSON: %v\n%s", err, stdout)
	}
	return payload
}

func TestEndToEndThroughTheCLI(t *testing.T) {
	render.RequireUsable(t)
	url := e2eServer(t)
	dir := isolate(t)
	t.Setenv("VERA_API_URL", "")
	work := t.TempDir()

	withStdin(t, e2eAdminPassword+"\n", func() {
		stdout := mustRun(t, "login", "--email", e2eAdminEmail, "--password-stdin", "--api", url, "--json")
		if payload := decodeJSON(t, stdout); payload["email"] != e2eAdminEmail {
			t.Errorf("login reported %v; want %s", payload["email"], e2eAdminEmail)
		}
	})

	sessionPath := filepath.Join(dir, "vera", "session.json")
	info, err := os.Stat(sessionPath)
	if err != nil {
		t.Fatalf("login did not write a session: %v", err)
	}
	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Errorf("session file mode = %o; want 600", perm)
	}

	me := decodeJSON(t, mustRun(t, "whoami", "--json"))
	if me["email"] != e2eAdminEmail || me["role"] != "admin" {
		t.Errorf("whoami = %v; want the admin we signed in as", me)
	}

	clients := decodeJSON(t, mustRun(t, "clients", "list", "--json"))
	if _, ok := clients["clients"]; !ok {
		t.Errorf("clients list = %v; want a clients array", clients)
	}
	added := decodeJSON(t, mustRun(t, "clients", "add",
		"--code", "7", "--name", "PT End To End", "--address", "Jl. Test 1, Batam", "--json"))
	if added["code"] != float64(7) {
		t.Fatalf("clients add = %v; want code 7", added)
	}

	input := filepath.Join(work, "quotation.json")
	body := `{
	  "customerCode": 7,
	  "subject": "E2E acceptance quotation",
	  "recipientName": "Dr. End To End",
	  "note": "Delivery is ex-works.\nInstallation by the customer.",
	  "incoterm": "DAP",
	  "taxZone": "FTZ",
	  "taxType": "Goods",
	  "items": [
	    {
	      "description": "Control panel replacement",
	      "uom": "Lot",
	      "qty": 2,
	      "unitCost": 15000000,
	      "marginEnabled": true,
	      "marginPercent": 20
	    },
	    {
	      "description": "Commissioning",
	      "uom": "LS",
	      "qty": 1,
	      "unitCost": 4000000,
	      "marginEnabled": true,
	      "marginPercent": 25,
	      "discountEnabled": true,
	      "discountPercent": 10
	    },
	    {
	      "description": "Trauma system upgrade",
	      "showSubPrices": true,
	      "subItems": [
	        {
	          "description": "Panel beds",
	          "uom": "Pc",
	          "qty": 2,
	          "unitCost": 8500000,
	          "marginEnabled": true,
	          "marginPercent": 20,
	          "details": ["Powder-coated, with mounting hardware"]
	        },
	        {
	          "description": "Monitor arms and cabling",
	          "uom": "LS",
	          "qty": 1,
	          "unitCost": 1200000
	        }
	      ]
	    }
	  ]
	}`
	if err := os.WriteFile(input, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}

	validated := decodeJSON(t, mustRun(t, "quotations", "validate", "--input", input, "--json"))
	internal, ok := validated["internal"].(map[string]any)
	if !ok {
		t.Fatalf("validate returned no internal breakdown: %v", validated)
	}
	if got := internal["DisplayMarginalizedSubtotal"]; got != "62.100.000" {
		t.Errorf("customer subtotal = %v; want 62.100.000", got)
	}
	if got := internal["DisplayOriginalSubtotal"]; got != "52.200.000" {
		t.Errorf("cost subtotal = %v; want 52.200.000", got)
	}

	if _, ok := internal["DisplayTax"]; !ok {
		t.Errorf("the internal breakdown has no tax line: %v", internal)
	}

	customerView, ok := validated["customer"].(map[string]any)
	if !ok {
		t.Fatalf("validate returned no customer preview: %v", validated)
	}
	const note = "Delivery is ex-works.\nInstallation by the customer."
	if got := customerView["Note"]; got != note {
		t.Errorf("customer preview note = %v; want %q", got, note)
	}

	peek := decodeJSON(t, mustRun(t, "quotations", "next-number", "--client", "7", "--json"))
	peeked, _ := peek["quoteNumber"].(string)
	if peeked == "" {
		t.Fatalf("next-number returned %v", peek)
	}

	pdfPath := filepath.Join(work, "quotation.pdf")
	exported := decodeJSON(t, mustRun(t, "quotations", "export",
		"--input", input, "--out", pdfPath, "--json"))

	quoteNumber, _ := exported["quoteNumber"].(string)
	if quoteNumber == "" {
		t.Fatalf("export returned no quote number: %v", exported)
	}
	if quoteNumber != peeked {
		t.Errorf("export issued %q but next-number promised %q; peeking must not consume the number",
			quoteNumber, peeked)
	}
	if !strings.HasPrefix(quoteNumber, "1507") {
		t.Errorf("quote number = %q; want the 15CCYYNNNN shape for client 7", quoteNumber)
	}

	pdf, err := os.ReadFile(pdfPath)
	if err != nil {
		t.Fatalf("export did not write a PDF: %v", err)
	}
	if !bytes.HasPrefix(pdf, []byte("%PDF-")) {
		t.Fatalf("the exported file is not a PDF: %q", pdf[:min(8, len(pdf))])
	}
	if len(pdf) < 4096 {
		t.Errorf("the PDF is only %d bytes, too small to be a rendered quotation", len(pdf))
	}

	shortID, _ := exported["shortId"].(string)
	if shortID == "" {
		t.Fatalf("export returned no verification code: %v", exported)
	}

	verdict := decodeJSON(t, mustRun(t, "verify", shortID, "--api", url, "--json"))
	if verdict["verdict"] != "valid" || verdict["valid"] != true {
		t.Fatalf("the document did not verify: %v", verdict)
	}

	code, _, stderr := runCLI(t, "verify", shortID, "--amount", "1", "--api", url, "--json")
	if code != exitValidation {
		t.Errorf("verify with a wrong amount: exit %d, stderr %q; want %d", code, stderr, exitValidation)
	}

	code, _, _ = runCLI(t, "verify", "00000000", "--api", url, "--json")
	if code != exitNotFound {
		t.Errorf("verify of an unknown code: exit %d; want %d", code, exitNotFound)
	}

	list := decodeJSON(t, mustRun(t, "quotations", "list", "--json"))
	rows, _ := list["quotations"].([]any)
	if len(rows) != 1 {
		t.Fatalf("archive has %d quotations; want 1 (%v)", len(rows), list)
	}
	first, _ := rows[0].(map[string]any)
	id := int64(first["id"].(float64))
	if first["quoteNumber"] != quoteNumber {
		t.Errorf("archive row = %v; want the exported number %q", first["quoteNumber"], quoteNumber)
	}

	detail := decodeJSON(t, mustRun(t, "quotations", "show", fmt.Sprintf("%d", id), "--json"))
	if detail["quoteNumber"] != quoteNumber {
		t.Errorf("show returned %v; want %q", detail["quoteNumber"], quoteNumber)
	}
	if detail["note"] != note {
		t.Errorf("show returned note %v; want %q", detail["note"], note)
	}

	customerHTML := mustRun(t, "quotations", "show", fmt.Sprintf("%d", id), "--html")
	for _, expected := range []string{"E2E acceptance quotation", "PT End To End", quoteNumber} {
		if !strings.Contains(customerHTML, expected) {
			t.Fatalf("the stored customer document does not contain %q, so searching it proves nothing", expected)
		}
	}
	for _, forbidden := range []string{"Nett", "nett", "PPH23", "Profit", "profit"} {
		if strings.Contains(customerHTML, forbidden) {
			t.Errorf("the customer document contains %q, which must never reach a customer", forbidden)
		}
	}
	for _, label := range []string{"DisplayProfit", "DisplayNett", "DisplayTax"} {
		figure, _ := internal[label].(string)
		if figure == "" || figure == "0" {
			continue
		}
		if strings.Contains(customerHTML, figure) {
			t.Errorf("the customer document prints %s (%s), which is internal arithmetic", figure, label)
		}
	}

	revisions := decodeJSON(t, mustRun(t, "quotations", "revisions", fmt.Sprintf("%d", id), "--json"))
	if got, _ := revisions["revisions"].([]any); len(got) != 1 {
		t.Errorf("revisions = %v; want exactly the first one", revisions)
	}

	saved := decodeJSON(t, mustRun(t, "drafts", "save", "--input", input, "--label", "E2E draft", "--json"))
	draftID := int64(saved["id"].(float64))
	drafts := decodeJSON(t, mustRun(t, "drafts", "list", "--json"))
	if got, _ := drafts["drafts"].([]any); len(got) != 1 {
		t.Errorf("drafts = %v; want the one we saved", drafts)
	}
	mustRun(t, "drafts", "rm", fmt.Sprintf("%d", draftID), "--yes", "--json")

	mustRun(t, "logout", "--api", url, "--json")
	if _, err := os.Stat(sessionPath); !os.IsNotExist(err) {
		t.Errorf("logout left the session file behind (stat err = %v)", err)
	}
	code, _, stderr = runCLI(t, "clients", "list", "--api", url)
	if code != exitAuth {
		t.Errorf("after logout, clients list: exit %d, stderr %q; want %d", code, stderr, exitAuth)
	}
}
