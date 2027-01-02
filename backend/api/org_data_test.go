package api

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"vera-app/backend/store"
)

func TestOrgDataCompanyExportSlug(t *testing.T) {
	validSlug := regexp.MustCompile(`^[a-z0-9-]+$`)
	cases := []struct {
		name  string
		input string
		want  string
	}{
		{name: "words", input: "PT Beta Export 2026", want: "pt-beta-export-2026"},
		{name: "symbols", input: "  **PT//Beta__Co!!  ", want: "pt-beta-co"},
		{name: "mixed case", input: "Mixed CASE 123", want: "mixed-case-123"},
		{name: "unicode", input: "PT Café", want: "pt-caf"},
		{name: "punctuation only", input: " --- !!! ", want: "org"},
		{name: "empty", input: "   ", want: "org"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := companyExportSlug(tc.input)
			if got != tc.want {
				t.Errorf("companyExportSlug(%q) = %q; want %q", tc.input, got, tc.want)
			}
			if !validSlug.MatchString(got) {
				t.Errorf("companyExportSlug(%q) = %q; want [a-z0-9-]", tc.input, got)
			}
		})
	}
}

func companyExportRequest(t *testing.T, server *Server, token string) *httptest.ResponseRecorder {
	t.Helper()
	request := httptest.NewRequest(http.MethodGet, "/v1/admin/company/export", nil)
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	return recorder
}

func putCompanyLogoBytes(t *testing.T, server *Server, token string, data []byte) {
	t.Helper()
	body, err := json.Marshal(map[string]string{
		"logoBase64": base64.StdEncoding.EncodeToString(data),
		"logoMime":   "image/png",
	})
	if err != nil {
		t.Fatalf("marshal logo body: %v", err)
	}
	code, response := doAdminRequest(t, server, token, http.MethodPut,
		"/v1/admin/company/logo", string(body))
	if code != http.StatusOK {
		t.Fatalf("put company logo = %d (%v); want 200", code, response)
	}
}

func companyDeleteBody(t *testing.T, confirmName, password string) string {
	t.Helper()
	body, err := json.Marshal(map[string]string{
		"confirmName": confirmName,
		"password":    password,
	})
	if err != nil {
		t.Fatalf("marshal delete body: %v", err)
	}
	return string(body)
}

func orgDataPool(t *testing.T, server *Server) *pgxpool.Pool {
	t.Helper()
	pool, err := pgxpool.New(context.Background(), server.database.DSN())
	if err != nil {
		t.Fatalf("connect owner pool: %v", err)
	}
	t.Cleanup(pool.Close)
	return pool
}

func orgDataCount(t *testing.T, pool *pgxpool.Pool, table, orgID string) int {
	t.Helper()
	var count int
	query := fmt.Sprintf("SELECT COUNT(*) FROM %s.%s WHERE org_id = $1",
		testSchemaIdent(), quoteIdentForTest(table))
	if err := pool.QueryRow(context.Background(), query, orgID).Scan(&count); err != nil {
		t.Fatalf("count %s rows: %v", table, err)
	}
	return count
}

func orgDataOrganizationExists(t *testing.T, pool *pgxpool.Pool, orgID string) bool {
	t.Helper()
	var exists bool
	query := fmt.Sprintf("SELECT EXISTS (SELECT 1 FROM %s.organizations WHERE id = $1)",
		testSchemaIdent())
	if err := pool.QueryRow(context.Background(), query, orgID).Scan(&exists); err != nil {
		t.Fatalf("check organization %s: %v", orgID, err)
	}
	return exists
}

func readZipEntries(t *testing.T, body []byte) map[string][]byte {
	t.Helper()
	archive, err := zip.NewReader(bytes.NewReader(body), int64(len(body)))
	if err != nil {
		t.Fatalf("open export zip: %v", err)
	}
	entries := make(map[string][]byte, len(archive.File))
	for _, file := range archive.File {
		reader, err := file.Open()
		if err != nil {
			t.Fatalf("open zip entry %s: %v", file.Name, err)
		}
		data, readErr := io.ReadAll(reader)
		closeErr := reader.Close()
		if readErr != nil {
			t.Fatalf("read zip entry %s: %v", file.Name, readErr)
		}
		if closeErr != nil {
			t.Fatalf("close zip entry %s: %v", file.Name, closeErr)
		}
		entries[file.Name] = data
	}
	return entries
}

func recordedPrefixes(recorder *orgStoreRecorder) []string {
	recorder.mu.Lock()
	defer recorder.mu.Unlock()
	return append([]string(nil), recorder.prefixes...)
}

func TestCompanyExportHTTPIsolation(t *testing.T) {
	const identity = "vera_api_company_export"
	server, tokenA := testQuotationServer(t, identity)
	attachedTestSigner(t, server, identity)
	database := server.database
	orgA := testOrgID(t, database)
	orgB, tokenB, _ := provisionSecondAPIOrg(t, server, "PT Beta Export 2026",
		"beta-export@example.com", "beta-password")
	if orgA == orgB {
		t.Fatal("second organization reused the first organization id")
	}
	pool := orgDataPool(t, server)
	ctx := context.Background()
	schema := testSchemaIdent()
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`INSERT INTO %s.signing_keys (key_id, public_key) VALUES ($1, $2)
		 ON CONFLICT (key_id) DO NOTHING`, schema),
		"export-shared-key", "EXPORT_SIGNING_KEY_SECRET_MARKER"); err != nil {
		t.Fatalf("seed shared signing key: %v", err)
	}
	alphaLogo := []byte("\x89PNG\r\n\x1a\nALPHA_LOGO_EXPORT_MARKER")
	betaLogo := []byte("\x89PNG\r\n\x1a\nBETA_LOGO_EXPORT_MARKER")
	putCompanyLogoBytes(t, server, tokenA, alphaLogo)
	putCompanyLogoBytes(t, server, tokenB, betaLogo)
	code, _ := doAdminRequest(t, server, tokenA, http.MethodPut, "/v1/admin/company/general",
		`{"legalName":"PT Alpha Export Legal","address":"Alpha Export Address","currency":"IDR"}`)
	expectStatus(t, "alpha company general", code, http.StatusOK)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPut, "/v1/admin/company/general",
		`{"legalName":"PT Beta Export Legal","address":"Beta Export Address","currency":"IDR"}`)
	expectStatus(t, "beta company general", code, http.StatusOK)
	code, _ = doAdminRequest(t, server, tokenA, http.MethodPost, "/v1/admin/clients",
		`{"code":90,"name":"Alpha Export Client","address":"Alpha Export Client Address"}`)
	expectStatus(t, "alpha export client", code, http.StatusCreated)
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/clients",
		`{"code":2,"name":"Beta Export Client","address":"Beta Export Client Address"}`)
	expectStatus(t, "beta export client", code, http.StatusCreated)
	code, _ = doJSON(t, server, http.MethodPost, "/v1/quotations/export", tokenA,
		withQuotationSubject(quotationInput(), "ALPHA_EXPORT_QUOTE_MARKER"))
	expectStatus(t, "alpha export quotation", code, http.StatusCreated)
	code, _ = doJSON(t, server, http.MethodPost, "/v1/quotations/export", tokenB,
		withQuotationSubject(quotationInput(), "BETA_EXPORT_QUOTE_MARKER"))
	expectStatus(t, "beta export quotation", code, http.StatusCreated)
	code, createdStaff := doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/users",
		`{"email":"beta-export-staff@example.com","displayName":"Beta Export Staff","role":"staff"}`)
	expectStatus(t, "beta export staff create", code, http.StatusCreated)
	staffID := bodyInt64(createdStaff, "id")
	code, _ = doAdminRequest(t, server, tokenB, http.MethodPost,
		"/v1/admin/users/"+strconv.FormatInt(staffID, 10)+"/reset", "")
	expectStatus(t, "beta export staff reset", code, http.StatusOK)

	var passwordHash, sessionHash, inviteHash string
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT password_hash FROM %s.users WHERE org_id = $1 AND email = $2`, schema),
		orgB, "beta-export@example.com").Scan(&passwordHash); err != nil {
		t.Fatalf("read beta password hash: %v", err)
	}
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT token_hash FROM %s.sessions WHERE org_id = $1 LIMIT 1`, schema),
		orgB).Scan(&sessionHash); err != nil {
		t.Fatalf("read beta session hash: %v", err)
	}
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT token_hash FROM %s.invite_tokens WHERE org_id = $1 LIMIT 1`, schema),
		orgB).Scan(&inviteHash); err != nil {
		t.Fatalf("read beta invite hash: %v", err)
	}
	if passwordHash == "" || sessionHash == "" || inviteHash == "" {
		t.Fatal("seeded sensitive values must not be empty")
	}

	rec := companyExportRequest(t, server, "")
	expectStatus(t, "export unauthenticated", rec.Code, http.StatusUnauthorized)
	seedStaff(t, database, "export-staff@example.com", "staff-password")
	staffToken := doLogin(t, server, "export-staff@example.com", "staff-password")
	rec = companyExportRequest(t, server, staffToken)
	expectStatus(t, "export staff", rec.Code, http.StatusForbidden)

	before := time.Now().UTC()
	rec = companyExportRequest(t, server, tokenB)
	after := time.Now().UTC()
	if rec.Code != http.StatusOK {
		t.Fatalf("export beta = %d (%s); want 200", rec.Code, rec.Body.String())
	}
	if got := rec.Header().Get("Content-Type"); got != "application/zip" {
		t.Errorf("export Content-Type = %q; want application/zip", got)
	}
	if got := rec.Header().Get("Content-Length"); got != strconv.Itoa(rec.Body.Len()) {
		t.Errorf("export Content-Length = %q; want %d", got, rec.Body.Len())
	}
	disposition := rec.Header().Get("Content-Disposition")
	dateMatched := false
	for _, stamp := range []time.Time{before, after} {
		want := fmt.Sprintf(`attachment; filename="vera-company-export-pt-beta-export-2026-%s.zip"`,
			stamp.Format("20060102"))
		if disposition == want {
			dateMatched = true
		}
	}
	if !dateMatched {
		t.Errorf("export Content-Disposition = %q; want slugged dated zip filename", disposition)
	}

	entries := readZipEntries(t, rec.Body.Bytes())
	manifestBytes, ok := entries["manifest.json"]
	if !ok {
		t.Fatal("export ZIP missing manifest.json")
	}
	dataBytes, ok := entries["data.json"]
	if !ok {
		t.Fatal("export ZIP missing data.json")
	}
	logoBytes, ok := entries["assets/company-logo.png"]
	if !ok {
		t.Fatal("export ZIP missing assets/company-logo.png")
	}
	if !bytes.Equal(logoBytes, betaLogo) {
		t.Error("export ZIP company logo does not match organization B logo")
	}

	var manifest companyExportManifest
	if err := json.Unmarshal(manifestBytes, &manifest); err != nil {
		t.Fatalf("decode manifest.json: %v", err)
	}
	if manifest.Format != "vera-company-export-v1" {
		t.Errorf("manifest format = %q; want vera-company-export-v1", manifest.Format)
	}
	if _, err := time.Parse(time.RFC3339, manifest.ExportedAt); err != nil {
		t.Errorf("manifest exportedAt %q is not RFC3339: %v", manifest.ExportedAt, err)
	}
	if !strings.EqualFold(manifest.OrganizationID, orgB) {
		t.Errorf("manifest organizationId = %q; want %q", manifest.OrganizationID, orgB)
	}
	if manifest.OrganizationName != "PT Beta Export 2026" {
		t.Errorf("manifest organizationName = %q; want PT Beta Export 2026", manifest.OrganizationName)
	}
	assetEntries := 0
	for name := range entries {
		if strings.HasPrefix(name, "assets/") {
			assetEntries++
		}
	}
	if assetEntries == 0 || manifest.AssetCount != assetEntries {
		t.Errorf("manifest assetCount = %d and ZIP asset entries = %d; want equal non-zero",
			manifest.AssetCount, assetEntries)
	}

	var tables map[string][]map[string]any
	if err := json.Unmarshal(dataBytes, &tables); err != nil {
		t.Fatalf("decode data.json: %v", err)
	}
	dataJSON := string(dataBytes)
	for _, marker := range []string{
		orgB,
		"BETA_EXPORT_QUOTE_MARKER",
		"Beta Export Client",
		"beta-export@example.com",
		"PT Beta Export Legal",
	} {
		if !strings.Contains(dataJSON, marker) {
			t.Errorf("export data.json missing organization B value %q", marker)
		}
	}
	for _, table := range []string{"sessions", "invite_tokens", "signing_keys"} {
		if _, ok := tables[table]; ok {
			t.Errorf("export data.json contains forbidden table %q", table)
		}
		if _, ok := manifest.TableCounts[table]; ok {
			t.Errorf("export manifest tableCounts contains forbidden table %q", table)
		}
	}
	if len(manifest.TableCounts) != len(tables) {
		t.Errorf("manifest tableCounts len = %d; want %d", len(manifest.TableCounts), len(tables))
	}
	for table, rows := range tables {
		if manifest.TableCounts[table] != len(rows) {
			t.Errorf("manifest tableCounts[%s] = %d; want %d",
				table, manifest.TableCounts[table], len(rows))
		}
	}
	for _, row := range tables["users"] {
		if _, ok := row["password_hash"]; ok {
			t.Error("export data.json users row contains password_hash")
		}
	}

	var combined strings.Builder
	for name, data := range entries {
		combined.WriteString(name)
		combined.WriteByte('\n')
		combined.Write(data)
		combined.WriteByte('\n')
	}
	zipText := combined.String()
	for _, forbidden := range []string{
		"password_hash",
		"invite_tokens",
		"signing_keys",
		"EXPORT_SIGNING_KEY_SECRET_MARKER",
		passwordHash,
		sessionHash,
		inviteHash,
		"api-quote@example.com",
		"PT Alpha Export Legal",
		"Alpha Export Client",
		"ALPHA_EXPORT_QUOTE_MARKER",
		"ALPHA_LOGO_EXPORT_MARKER",
		orgA,
		"PT Arcon Penta Persada",
	} {
		if strings.Contains(zipText, forbidden) {
			t.Errorf("export ZIP contains forbidden value %q", forbidden)
		}
	}
	sessionsWord := regexp.MustCompile(`(^|[^a-zA-Z0-9_])sessions([^a-zA-Z0-9_]|$)`)
	if sessionsWord.MatchString(zipText) {
		t.Error("export ZIP contains forbidden table name sessions")
	}

	auditCount, err := database.AuditCount(
		store.ContextWithOrg(context.Background(), orgB), "company.export")
	if err != nil || auditCount != 1 {
		t.Errorf("company.export audit count = %d, %v; want 1, nil", auditCount, err)
	}

	if _, err := pool.Exec(ctx, fmt.Sprintf(
		`UPDATE %s.organizations SET suspended_at = NOW() WHERE id = $1`, schema), orgB); err != nil {
		t.Fatalf("suspend beta organization: %v", err)
	}
	rec = companyExportRequest(t, server, tokenB)
	expectStatus(t, "suspended export", rec.Code, http.StatusForbidden)
	var suspended map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &suspended); err != nil {
		t.Fatalf("decode suspended export response: %v", err)
	}
	if suspended["code"] != "organization_suspended" {
		t.Errorf("suspended export body = %v; want organization_suspended", suspended)
	}
}

func TestCompanyDeleteHTTPIsolation(t *testing.T) {
	const identity = "vera_api_company_delete"
	server, tokenA := testQuotationServer(t, identity)
	database := server.database
	orgA := testOrgID(t, database)
	orgB, tokenB, _ := provisionSecondAPIOrg(t, server, "PT Beta Delete",
		"beta-delete@example.com", "beta-password")
	recorder := &orgStoreRecorder{}
	server.SetOrgObjectStore(recorder)
	pool := orgDataPool(t, server)
	ctx := context.Background()
	code, _ := doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/clients",
		`{"code":2,"name":"Beta Delete Client","address":"Beta Delete Address"}`)
	expectStatus(t, "beta delete client", code, http.StatusCreated)
	code, _ = doAdminRequest(t, server, tokenA, http.MethodPut, "/v1/admin/company/general",
		`{"legalName":"PT Alpha Delete Legal","address":"Alpha Delete Address","currency":"IDR"}`)
	expectStatus(t, "alpha delete general", code, http.StatusOK)
	seedStaff(t, database, "delete-staff@example.com", "staff-password")
	staffToken := doLogin(t, server, "delete-staff@example.com", "staff-password")

	code, _ = doAdminRequest(t, server, "", http.MethodPost, "/v1/admin/company/delete",
		companyDeleteBody(t, "PT Beta Delete", "beta-password"))
	expectStatus(t, "delete unauthenticated", code, http.StatusUnauthorized)
	code, _ = doAdminRequest(t, server, staffToken, http.MethodPost, "/v1/admin/company/delete",
		companyDeleteBody(t, "PT Beta Delete", "beta-password"))
	expectStatus(t, "delete staff", code, http.StatusForbidden)

	code, body := doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/company/delete",
		companyDeleteBody(t, "Wrong Company", "beta-password"))
	expectStatus(t, "delete wrong name", code, http.StatusUnprocessableEntity)
	if body["code"] != "confirm_name_mismatch" || body["error"] != "company name does not match" {
		t.Errorf("delete wrong name body = %v; want confirm_name_mismatch", body)
	}
	if !orgDataOrganizationExists(t, pool, orgB) {
		t.Fatal("wrong confirmName deleted organization B")
	}
	if prefixes := recordedPrefixes(recorder); len(prefixes) != 0 {
		t.Errorf("wrong confirmName touched storage prefixes %q", prefixes)
	}
	code, meB := doAdminRequest(t, server, tokenB, http.MethodGet, "/v1/auth/me", "")
	expectStatus(t, "beta me after wrong name", code, http.StatusOK)
	if meB["email"] != "beta-delete@example.com" {
		t.Errorf("beta me after wrong name = %v", meB)
	}

	code, body = doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/company/delete",
		companyDeleteBody(t, "  PT Beta Delete  ", "beta-password"))
	expectStatus(t, "delete padded name", code, http.StatusUnprocessableEntity)
	if body["code"] != "confirm_name_mismatch" {
		t.Errorf("delete padded name body = %v; want confirm_name_mismatch", body)
	}
	if !orgDataOrganizationExists(t, pool, orgB) {
		t.Fatal("padded confirmName deleted organization B")
	}
	if prefixes := recordedPrefixes(recorder); len(prefixes) != 0 {
		t.Errorf("padded confirmName touched storage prefixes %q", prefixes)
	}

	code, _ = doAdminRequest(t, server, tokenB, http.MethodPut, "/v1/admin/company/general",
		`{"legalName":"PT Beta Delete Legal","address":"Beta Delete Address","currency":"IDR"}`)
	expectStatus(t, "beta delete general", code, http.StatusOK)
	code, body = doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/company/delete",
		companyDeleteBody(t, "PT Beta Delete", "beta-password"))
	expectStatus(t, "delete old org name after rename", code, http.StatusUnprocessableEntity)
	if body["code"] != "confirm_name_mismatch" {
		t.Errorf("delete old org name body = %v; want confirm_name_mismatch", body)
	}
	if !orgDataOrganizationExists(t, pool, orgB) {
		t.Fatal("old organization name deleted renamed organization B")
	}
	if prefixes := recordedPrefixes(recorder); len(prefixes) != 0 {
		t.Errorf("old organization name touched storage prefixes %q", prefixes)
	}
	code, body = doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/company/delete",
		companyDeleteBody(t, "  PT Beta Delete Legal  ", "beta-password"))
	expectStatus(t, "delete padded legal name", code, http.StatusUnprocessableEntity)
	if body["code"] != "confirm_name_mismatch" {
		t.Errorf("delete padded legal name body = %v; want confirm_name_mismatch", body)
	}
	if !orgDataOrganizationExists(t, pool, orgB) {
		t.Fatal("padded legal name deleted renamed organization B")
	}

	code, body = doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/company/delete",
		companyDeleteBody(t, "PT Beta Delete Legal", "wrong-password"))
	expectStatus(t, "delete wrong password", code, http.StatusUnauthorized)
	if body["code"] != "invalid_password" || body["error"] != "incorrect password" {
		t.Errorf("delete wrong password body = %v; want invalid_password", body)
	}
	if !orgDataOrganizationExists(t, pool, orgB) {
		t.Fatal("wrong password deleted organization B")
	}
	if prefixes := recordedPrefixes(recorder); len(prefixes) != 0 {
		t.Errorf("wrong password touched storage prefixes %q", prefixes)
	}
	code, body = doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/company/delete",
		companyDeleteBody(t, "PT Beta Delete Legal", ""))
	expectStatus(t, "delete empty password", code, http.StatusUnauthorized)
	if body["code"] != "invalid_password" {
		t.Errorf("delete empty password body = %v; want invalid_password", body)
	}
	if !orgDataOrganizationExists(t, pool, orgB) {
		t.Fatal("empty password deleted organization B")
	}

	alphaBefore, err := database.ExportOrganizationData(store.ContextWithOrg(ctx, orgA))
	if err != nil {
		t.Fatalf("export organization A before delete: %v", err)
	}
	alphaSessionsBefore := orgDataCount(t, pool, "sessions", orgA)
	if alphaSessionsBefore == 0 {
		t.Fatal("organization A has no sessions before delete")
	}
	if orgDataCount(t, pool, "sessions", orgB) == 0 {
		t.Fatal("organization B has no sessions before delete")
	}

	code, body = doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/company/delete",
		companyDeleteBody(t, "PT Beta Delete Legal", "beta-password"))
	expectStatus(t, "delete valid", code, http.StatusOK)
	if body["deleted"] != true || body["organizationId"] != orgB ||
		body["organizationName"] != "PT Beta Delete" {
		t.Errorf("delete response = %v; want deleted organization B", body)
	}
	if _, ok := body["storageWarning"]; ok {
		t.Errorf("delete response has storageWarning %v without storage failure", body["storageWarning"])
	}
	prefixes := recordedPrefixes(recorder)
	wantPrefix := "orgs/" + strings.ToLower(orgB) + "/"
	if len(prefixes) != 1 || prefixes[0] != wantPrefix {
		t.Errorf("deleted storage prefixes = %q; want only [%q]", prefixes, wantPrefix)
	}
	if wantPrefix == "orgs/"+strings.ToLower(orgA)+"/" {
		t.Fatal("organization prefixes collided")
	}

	code, _ = doAdminRequest(t, server, tokenB, http.MethodGet, "/v1/auth/me", "")
	expectStatus(t, "beta session after delete", code, http.StatusUnauthorized)
	code, meA := doAdminRequest(t, server, tokenA, http.MethodGet, "/v1/auth/me", "")
	expectStatus(t, "alpha session after delete", code, http.StatusOK)
	if meA["email"] != "api-quote@example.com" {
		t.Errorf("alpha me after delete = %v", meA)
	}
	code, clientsA := doAdminRequest(t, server, tokenA, http.MethodGet, "/v1/clients", "")
	expectStatus(t, "alpha clients after delete", code, http.StatusOK)
	foundClient := false
	for _, row := range mapList(t, clientsA, "clients") {
		if bodyInt64(row, "code") == 2 && bodyString(row, "name") == "PT. Infineon Technologies Batam" {
			foundClient = true
		}
	}
	if !foundClient {
		t.Errorf("alpha clients after delete = %v; want seeded client intact", clientsA)
	}
	alphaAfter, err := database.ExportOrganizationData(store.ContextWithOrg(ctx, orgA))
	if err != nil {
		t.Fatalf("export organization A after delete: %v", err)
	}
	if !reflect.DeepEqual(alphaBefore, alphaAfter) {
		t.Error("organization A data changed after deleting organization B")
	}
	if alphaSessionsAfter := orgDataCount(t, pool, "sessions", orgA); alphaSessionsAfter != alphaSessionsBefore {
		t.Errorf("organization A sessions = %d; want %d intact", alphaSessionsAfter, alphaSessionsBefore)
	}
	for _, table := range []string{"users", "sessions", "company_profile", "customers", "auth_audit"} {
		if count := orgDataCount(t, pool, table, orgB); count != 0 {
			t.Errorf("organization B %s rows after delete = %d; want 0", table, count)
		}
	}
	if orgDataOrganizationExists(t, pool, orgB) {
		t.Error("organization B still exists after delete")
	}
	if !orgDataOrganizationExists(t, pool, orgA) {
		t.Error("organization A disappeared after deleting organization B")
	}
}

func TestCompanyDeleteStorageWarning(t *testing.T) {
	const identity = "vera_api_company_delete_storage_warning"
	server, _ := testQuotationServer(t, identity)
	orgB, tokenB, _ := provisionSecondAPIOrg(t, server, "PT Beta Delete Warn",
		"beta-delete-warn@example.com", "beta-warn-password")
	recorder := &orgStoreRecorder{err: errors.New("storage unavailable")}
	server.SetOrgObjectStore(recorder)
	code, body := doAdminRequest(t, server, tokenB, http.MethodPost, "/v1/admin/company/delete",
		companyDeleteBody(t, "PT Beta Delete Warn", "beta-warn-password"))
	expectStatus(t, "delete with storage error", code, http.StatusOK)
	if body["deleted"] != true || body["organizationId"] != orgB ||
		body["organizationName"] != "PT Beta Delete Warn" {
		t.Errorf("delete response = %v; want deleted organization B", body)
	}
	warning, _ := body["storageWarning"].(string)
	if warning == "" || !strings.Contains(warning, "storage unavailable") {
		t.Errorf("storageWarning = %q; want storage error detail", warning)
	}
	prefixes := recordedPrefixes(recorder)
	wantPrefix := "orgs/" + strings.ToLower(orgB) + "/"
	if len(prefixes) != 1 || prefixes[0] != wantPrefix {
		t.Errorf("deleted storage prefixes = %q; want only [%q]", prefixes, wantPrefix)
	}
	pool := orgDataPool(t, server)
	if orgDataOrganizationExists(t, pool, orgB) {
		t.Error("organization B still exists after delete with storage warning")
	}
	code, _ = doAdminRequest(t, server, tokenB, http.MethodGet, "/v1/auth/me", "")
	expectStatus(t, "beta session after storage warning delete", code, http.StatusUnauthorized)
}

func platformRouteRequest(
	t *testing.T,
	server *Server,
	method, path, platformToken string,
	present bool,
	body io.Reader,
	contentType string,
) *httptest.ResponseRecorder {
	t.Helper()
	request := httptest.NewRequest(method, path, body)
	if contentType != "" {
		request.Header.Set("Content-Type", contentType)
	}
	if present {
		request.Header.Set("X-Vera-Platform-Token", platformToken)
	}
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	return recorder
}

func TestPlatformBackupRoutesRequireOperatorToken(t *testing.T) {
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	server, _ := testQuotationServer(t, "vera_api_platform_backup_routes")
	provisionSecondAPIOrg(t, server, "PT Beta Platform Routes",
		"beta-platform-routes@example.com", "beta-password")
	server.SetBackupSource(&fakeBackupSource{
		name: "vera-20260101-000000.dump",
		data: []byte("platform-route-dump"),
	})
	server.SetPlatformOperatorToken("operator-secret")

	for _, tc := range []struct {
		name    string
		method  string
		path    string
		token   string
		present bool
	}{
		{name: "latest missing", method: http.MethodGet, path: "/v1/platform/backup/latest"},
		{name: "latest wrong", method: http.MethodGet, path: "/v1/platform/backup/latest",
			token: "wrong", present: true},
		{name: "restore missing", method: http.MethodPost, path: "/v1/platform/backup/restore"},
		{name: "restore wrong", method: http.MethodPost, path: "/v1/platform/backup/restore",
			token: "wrong", present: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			rec := platformRouteRequest(t, server, tc.method, tc.path,
				tc.token, tc.present, nil, "")
			expectStatus(t, "platform guard", rec.Code, http.StatusForbidden)
			payload := decodePlatformJSON(t, rec.Body.Bytes())
			if payload["error"] != "platform operator token is required" ||
				payload["code"] != "platform_operator_required" {
				t.Errorf("platform guard body = %v; want platform_operator_required", payload)
			}
		})
	}

	rec := platformRouteRequest(t, server, http.MethodGet, "/v1/platform/backup/latest",
		"operator-secret", true, nil, "")
	if rec.Code != http.StatusOK {
		t.Fatalf("platform latest = %d (%s); want 200", rec.Code, rec.Body.String())
	}
	if rec.Body.String() != "platform-route-dump" {
		t.Errorf("platform latest body = %q; want platform-route-dump", rec.Body.String())
	}
	if disposition := rec.Header().Get("Content-Disposition"); !strings.Contains(disposition, "vera-20260101-000000.dump") {
		t.Errorf("platform latest Content-Disposition = %q", disposition)
	}

	upload, contentType := multipartDump(t, "dump", "bad.txt", []byte("not a database dump"))
	rec = platformRouteRequest(t, server, http.MethodPost, "/v1/platform/backup/restore",
		"operator-secret", true, upload, contentType)
	if rec.Code != http.StatusUnprocessableEntity {
		t.Fatalf("platform restore invalid dump = %d (%s); want 422",
			rec.Code, rec.Body.String())
	}
	payload := decodePlatformJSON(t, rec.Body.Bytes())
	if message, _ := payload["error"].(string); !strings.Contains(message, "PGDMP") {
		t.Errorf("platform restore validation body = %v; want PGDMP validation error", payload)
	}

	rec = platformRouteRequest(t, server, http.MethodPost, "/v1/platform/backup/restore",
		"operator-secret", true, strings.NewReader(""), "")
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("platform restore empty body = %d (%s); want 400",
			rec.Code, rec.Body.String())
	}
}
