package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/labstack/echo/v4"
)

func TestPlatformTokenMatch(t *testing.T) {
	cases := []struct {
		name     string
		provided string
		expected string
		want     bool
	}{
		{name: "empty expected", provided: "token", expected: "", want: false},
		{name: "empty provided", provided: "", expected: "token", want: false},
		{name: "both empty", provided: "", expected: "", want: false},
		{name: "wrong token", provided: "wrong", expected: "secret", want: false},
		{name: "different length", provided: "secret-extra", expected: "secret", want: false},
		{name: "matching token", provided: "secret", expected: "secret", want: true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := platformTokenMatch(tc.provided, tc.expected); got != tc.want {
				t.Errorf("platformTokenMatch(%q, %q) = %v; want %v", tc.provided, tc.expected, got, tc.want)
			}
		})
	}
}

func platformOperatorRouter(server *Server) *echo.Echo {
	router := echo.New()
	router.GET("/platform-check", func(context echo.Context) error {
		return context.JSON(http.StatusOK, map[string]string{"status": "ok"})
	}, server.requirePlatformOperator)
	return router
}

func doPlatformCheck(t *testing.T, handler http.Handler, headers map[string]string) (int, map[string]any) {
	t.Helper()
	request := httptest.NewRequest(http.MethodGet, "/platform-check", nil)
	for name, value := range headers {
		request.Header.Set(name, value)
	}
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	var payload map[string]any
	if recorder.Body.Len() > 0 {
		if err := json.Unmarshal(recorder.Body.Bytes(), &payload); err != nil {
			t.Fatalf("decode response: %v (%s)", err, recorder.Body.String())
		}
	}
	return recorder.Code, payload
}

func requirePlatformRejection(t *testing.T, label string, code int, payload map[string]any) {
	t.Helper()
	if code != http.StatusForbidden {
		t.Errorf("%s = %d; want 403", label, code)
	}
	if payload["error"] != "platform operator token is required" {
		t.Errorf("%s error = %v; want platform operator token is required", label, payload["error"])
	}
	if payload["code"] != "platform_operator_required" {
		t.Errorf("%s code = %v; want platform_operator_required", label, payload["code"])
	}
}

func TestPlatformRequireOperatorMiddleware(t *testing.T) {
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	server := &Server{}
	router := platformOperatorRouter(server)

	code, payload := doPlatformCheck(t, router, nil)
	requirePlatformRejection(t, "unset token, missing header", code, payload)
	code, payload = doPlatformCheck(t, router, map[string]string{"X-Vera-Platform-Token": "anything"})
	requirePlatformRejection(t, "unset token, supplied header", code, payload)

	server.SetPlatformOperatorToken("operator-secret")
	code, payload = doPlatformCheck(t, router, nil)
	requirePlatformRejection(t, "missing header", code, payload)
	code, payload = doPlatformCheck(t, router, map[string]string{"X-Vera-Platform-Token": ""})
	requirePlatformRejection(t, "empty header", code, payload)
	code, payload = doPlatformCheck(t, router, map[string]string{"X-Vera-Platform-Token": "wrong"})
	requirePlatformRejection(t, "wrong token", code, payload)
	code, payload = doPlatformCheck(t, router, map[string]string{"X-Vera-Platform-Token": "operator-secret"})
	if code != http.StatusOK || payload["status"] != "ok" {
		t.Fatalf("valid token = %d (%v); want 200 ok", code, payload)
	}

	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "env-secret")
	envServer := &Server{}
	envRouter := platformOperatorRouter(envServer)
	code, payload = doPlatformCheck(t, envRouter, map[string]string{"X-Vera-Platform-Token": "env-secret"})
	if code != http.StatusOK {
		t.Fatalf("env token = %d (%v); want 200", code, payload)
	}
	code, payload = doPlatformCheck(t, envRouter, map[string]string{"X-Vera-Platform-Token": "wrong"})
	requirePlatformRejection(t, "env token wrong", code, payload)
	envServer.SetPlatformOperatorToken("server-secret")
	code, payload = doPlatformCheck(t, envRouter, map[string]string{"X-Vera-Platform-Token": "env-secret"})
	requirePlatformRejection(t, "server token overrides env", code, payload)
	code, payload = doPlatformCheck(t, envRouter, map[string]string{"X-Vera-Platform-Token": "server-secret"})
	if code != http.StatusOK {
		t.Fatalf("server token over env = %d (%v); want 200", code, payload)
	}
}

func platformBackupRequest(t *testing.T, server *Server, sessionToken, platformToken string, present bool) (int, []byte) {
	t.Helper()
	request := httptest.NewRequest(http.MethodGet, "/v1/admin/backup/latest", nil)
	request.Header.Set("Authorization", "Bearer "+sessionToken)
	if present {
		request.Header.Set("X-Vera-Platform-Token", platformToken)
	}
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	return recorder.Code, recorder.Body.Bytes()
}

func decodePlatformJSON(t *testing.T, body []byte) map[string]any {
	t.Helper()
	var payload map[string]any
	if err := json.Unmarshal(body, &payload); err != nil {
		t.Fatalf("decode response: %v (%s)", err, body)
	}
	return payload
}

func TestPlatformGlobalBackupAccessMultiTenant(t *testing.T) {
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	server, tokenA := testQuotationServer(t, "vera_api_platform_backup_access")
	server.SetBackupSource(&fakeBackupSource{
		name: "vera-20240101-000000.dump",
		data: []byte("platform-dump"),
	})
	_, tokenB, _ := provisionSecondAPIOrg(t, server, "PT Beta Platform",
		"beta-platform@example.com", "beta-password")

	code, body := platformBackupRequest(t, server, tokenA, "", false)
	if code != http.StatusForbidden {
		t.Fatalf("multi-tenant backup without platform token = %d; want 403", code)
	}
	if payload := decodePlatformJSON(t, body); payload["code"] != "global_backup_forbidden" {
		t.Errorf("multi-tenant denial body = %v; want global_backup_forbidden", payload)
	}

	server.SetPlatformOperatorToken("operator-secret")
	for _, tc := range []struct {
		name          string
		sessionToken  string
		platformToken string
		present       bool
	}{
		{name: "primary org missing", sessionToken: tokenA},
		{name: "primary org wrong", sessionToken: tokenA, platformToken: "wrong", present: true},
		{name: "second org missing", sessionToken: tokenB},
		{name: "second org wrong", sessionToken: tokenB, platformToken: "wrong", present: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			code, body := platformBackupRequest(t, server, tc.sessionToken, tc.platformToken, tc.present)
			if code != http.StatusForbidden {
				t.Fatalf("backup = %d; want 403", code)
			}
			payload := decodePlatformJSON(t, body)
			if payload["code"] != "platform_operator_required" {
				t.Errorf("body = %v; want platform_operator_required", payload)
			}
		})
	}
	for _, tc := range []struct {
		name         string
		sessionToken string
	}{
		{name: "primary org valid", sessionToken: tokenA},
		{name: "second org valid", sessionToken: tokenB},
	} {
		t.Run(tc.name, func(t *testing.T) {
			code, body := platformBackupRequest(t, server, tc.sessionToken, "operator-secret", true)
			if code != http.StatusOK {
				t.Fatalf("backup with platform token = %d (%s); want 200", code, body)
			}
			if string(body) != "platform-dump" {
				t.Errorf("backup body = %q; want platform-dump", body)
			}
		})
	}

	server.SetPlatformOperatorToken("")
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "env-operator-secret")
	code, body = platformBackupRequest(t, server, tokenA, "", false)
	if code != http.StatusForbidden {
		t.Fatalf("env token missing header = %d; want 403", code)
	}
	if payload := decodePlatformJSON(t, body); payload["code"] != "platform_operator_required" {
		t.Errorf("missing env token body = %v; want platform_operator_required", payload)
	}
	code, body = platformBackupRequest(t, server, tokenA, "env-operator-secret", true)
	if code != http.StatusOK || string(body) != "platform-dump" {
		t.Fatalf("env token backup = %d (%q); want 200 platform-dump", code, body)
	}
}

func TestPlatformRestoreMultiTenantRevokesSessionsAndAudits(t *testing.T) {
	requireBinaries(t)
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	server, tokenA := testQuotationServer(t, "vera_api_platform_restore_multi_tenant")
	ctx := testOrgCtx(t, server.database)
	orgA := testOrgID(t, server.database)
	orgB, tokenB, _ := provisionSecondAPIOrg(t, server, "PT Beta Restore",
		"beta-restore@example.com", "beta-password")
	if orgB == orgA {
		t.Fatal("second organization reused the first organization id")
	}
	server.SetBackupDir(t.TempDir())
	server.SetDSN(server.database.DSN())
	server.SetPlatformOperatorToken("operator-secret")

	for _, tc := range []struct {
		name  string
		token string
	}{
		{name: "org a session before restore", token: tokenA},
		{name: "org b session before restore", token: tokenB},
	} {
		code, _ := doAdminRequest(t, server, tc.token, http.MethodGet, "/v1/auth/me", "")
		if code != http.StatusOK {
			t.Fatalf("%s = %d; want 200", tc.name, code)
		}
	}

	dumpPath := filepath.Join(t.TempDir(), "source.dump")
	if out, err := exec.Command(pgDumpBin, "-Fc", "-f", dumpPath, "-d", server.database.DSN()).CombinedOutput(); err != nil {
		t.Fatalf("pg_dump source: %v (%s)", err, firstLine(out))
	}
	dumpBytes, err := os.ReadFile(dumpPath)
	if err != nil {
		t.Fatalf("read source dump: %v", err)
	}
	requireScopedDump(t, dumpPath)

	body, contentType := multipartDump(t, "dump", "restore.dump", dumpBytes)
	rec := platformRouteRequest(t, server, http.MethodPost, "/v1/platform/backup/restore",
		"operator-secret", true, body, contentType)
	if rec.Code != http.StatusOK {
		t.Fatalf("multi-tenant platform restore = %d (%s); want 200", rec.Code, rec.Body.String())
	}
	payload := decodePlatformJSON(t, rec.Body.Bytes())
	if warning, _ := payload["auditWarning"].(string); warning != "" {
		t.Errorf("auditWarning = %q; want none", warning)
	}
	if warning, _ := payload["sessionWarning"].(string); warning != "" {
		t.Errorf("sessionWarning = %q; want none", warning)
	}
	if _, present := payload["quotations"]; !present {
		t.Error("response has no quotations count")
	}
	if _, present := payload["revisions"]; !present {
		t.Error("response has no revisions count")
	}

	for _, tc := range []struct {
		name  string
		token string
	}{
		{name: "org a session after restore", token: tokenA},
		{name: "org b session after restore", token: tokenB},
	} {
		code, _ := doAdminRequest(t, server, tc.token, http.MethodGet, "/v1/auth/me", "")
		if code != http.StatusUnauthorized {
			t.Errorf("%s = %d; want 401", tc.name, code)
		}
	}

	count, err := server.database.AuditCount(ctx, "backup.restore")
	if err != nil {
		t.Fatalf("audit count: %v", err)
	}
	if count != 1 {
		t.Errorf("backup.restore audit entries = %d; want 1", count)
	}
}
