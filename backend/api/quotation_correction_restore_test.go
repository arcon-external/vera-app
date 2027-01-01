package api

import (
	"context"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestRestorePreservesCorrectedRevisionAndSupersededVerification(t *testing.T) {
	requireBinaries(t)
	const identity = "vera_api_restore_correction"
	resetTestSchema(t, identity)
	server, token := testQuotationServer(t, identity)
	attachedTestSigner(t, server, identity)
	database := openTestStore(t, identity)
	server.SetBackupDir(t.TempDir())
	server.SetDSN(database.DSN())

	oldShort, quoteNumber, quotationID := exportForVerification(t, server, token, identity)
	corrected := quotationInput()
	corrected["Subject"] = "Restored corrected subject"
	code, exported := doJSON(t, server, http.MethodPost, "/v1/quotations/export", token,
		correctionExportBody(corrected, quoteNumber, 0, "restore drill reason"))
	if code != http.StatusCreated {
		t.Fatalf("correction export = %d; want 201 (%v)", code, exported)
	}
	newShort, _ := exported["shortId"].(string)
	if newShort == "" || newShort == oldShort {
		t.Fatalf("corrected shortId = %q; want fresh id distinct from %q", newShort, oldShort)
	}
	if code, page := fetchVerifyPage(t, server, oldShort); code != http.StatusOK ||
		!strings.Contains(page, "Superseded") {
		t.Fatalf("old verify before dump = %d; want Superseded", code)
	}
	if code, page := fetchVerifyPage(t, server, newShort); code != http.StatusOK ||
		!strings.Contains(page, "Verified") {
		t.Fatalf("new verify before dump = %d; want Verified", code)
	}

	dumpPath := filepath.Join(t.TempDir(), "source.dump")
	if out, err := exec.Command(pgDumpBin, "-Fc", "-f", dumpPath, "-d", database.DSN()).CombinedOutput(); err != nil {
		t.Fatalf("pg_dump source: %v (%s)", err, firstLine(out))
	}
	requireScopedDump(t, dumpPath)
	dumpBytes, err := os.ReadFile(dumpPath)
	if err != nil {
		t.Fatalf("read source dump: %v", err)
	}
	body, contentType := multipartDump(t, "dump", "restore.dump", dumpBytes)
	code, response := postRestore(t, server, token, body, contentType)
	if code != http.StatusOK {
		t.Fatalf("restore = %d; want 200 (%v)", code, response["error"])
	}
	if response["quotations"] != float64(1) || response["revisions"] != float64(1) {
		t.Errorf("restore response counts = quotations %v revisions %v; want 1 and 1",
			response["quotations"], response["revisions"])
	}

	pool := correctionPool(t, identity)
	ctx := context.Background()
	var quotations, revisions, superseded int
	var archivedQuotationID int64
	var archivedRevision int16
	var replacedBy, reason string
	if err := pool.QueryRow(ctx, `
		SELECT
			(SELECT COUNT(*) FROM `+testSchemaIdent()+`.quotations),
			(SELECT COUNT(*) FROM `+testSchemaIdent()+`.quotation_revisions),
			(SELECT COUNT(*) FROM `+testSchemaIdent()+`.quotation_superseded_verifications)`).Scan(
		&quotations, &revisions, &superseded); err != nil {
		t.Fatalf("count restored rows: %v", err)
	}
	if quotations != 1 || revisions != 1 || superseded != 1 {
		t.Fatalf("restored counts = quotations %d revisions %d superseded %d; want 1/1/1",
			quotations, revisions, superseded)
	}
	if err := pool.QueryRow(ctx, `
		SELECT quotation_id, revision_number, replaced_by_short_id, reason
		FROM `+testSchemaIdent()+`.quotation_superseded_verifications
		WHERE short_id = $1`, oldShort).Scan(
		&archivedQuotationID, &archivedRevision, &replacedBy, &reason); err != nil {
		t.Fatalf("read restored superseded row: %v", err)
	}
	if archivedQuotationID != quotationID || archivedRevision != 0 ||
		replacedBy != newShort || reason != "restore drill reason" {
		t.Errorf("restored superseded row = quotation %d revision %d replaced %q reason %q",
			archivedQuotationID, archivedRevision, replacedBy, reason)
	}
	if code, page := fetchVerifyPage(t, server, oldShort); code != http.StatusOK ||
		!strings.Contains(page, "Superseded") ||
		!strings.Contains(page, "This revision is genuine, but it was corrected and replaced. Ask for the current copy.") {
		t.Errorf("old verify after restore = %d; want Superseded copy", code)
	}
	if code, page := fetchVerifyPage(t, server, newShort); code != http.StatusOK ||
		!strings.Contains(page, "Verified") {
		t.Errorf("new verify after restore = %d; want Verified", code)
	}
}
