package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPlatformMintOrgKeySendsTokenAndPrintsKey(t *testing.T) {
	isolate(t)
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	var seenMethod, seenPath, seenPlatform, seenAuthorization string
	var seen map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		seenMethod = request.Method
		seenPath = request.URL.Path
		seenPlatform = request.Header.Get("X-Vera-Platform-Token")
		seenAuthorization = request.Header.Get("Authorization")
		if err := json.NewDecoder(request.Body).Decode(&seen); err != nil {
			t.Errorf("decode request body: %v", err)
		}
		writer.Header().Set("Content-Type", "application/json")
		writer.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(writer).Encode(map[string]any{
			"id": 9, "key": "vck_test_key", "keyPrefix": "vck_test_key", "label": "Pilot",
			"createdAt": "2027-01-02T10:00:00Z", "expiresAt": "2027-01-03T10:00:00Z",
		})
	}))
	defer server.Close()

	code, stdout, stderr := runCLI(t, "--api", server.URL, "platform", "mint-org-key",
		"--platform-token", "platform-secret", "--label", "Pilot", "--ttl-hours", "24", "--json")
	if code != exitOK {
		t.Fatalf("platform mint-org-key exited %d (stderr %q)", code, stderr)
	}
	if seenMethod != http.MethodPost || seenPath != "/v1/platform/org-creation-keys" {
		t.Errorf("request = %s %s; want POST /v1/platform/org-creation-keys", seenMethod, seenPath)
	}
	if seenPlatform != "platform-secret" {
		t.Errorf("X-Vera-Platform-Token = %q; want platform-secret", seenPlatform)
	}
	if seenAuthorization != "" {
		t.Errorf("Authorization = %q; want none", seenAuthorization)
	}
	if seen["label"] != "Pilot" || seen["ttlHours"] != float64(24) {
		t.Errorf("request body = %v; want label Pilot and ttlHours 24", seen)
	}
	var result PlatformMintedOrgKey
	if err := json.Unmarshal([]byte(stdout), &result); err != nil {
		t.Fatalf("--json output is not JSON: %v (%q)", err, stdout)
	}
	if result.ID != 9 || result.Key != "vck_test_key" || result.Label != "Pilot" {
		t.Errorf("minted output = %+v; want server fields", result)
	}
}

func TestPlatformMintOrgKeyDefaultsAndFallsBackToEnv(t *testing.T) {
	isolate(t)
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "  env-secret  ")
	var seenPlatform string
	var seen map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		seenPlatform = request.Header.Get("X-Vera-Platform-Token")
		if err := json.NewDecoder(request.Body).Decode(&seen); err != nil {
			t.Errorf("decode request body: %v", err)
		}
		writer.Header().Set("Content-Type", "application/json")
		writer.WriteHeader(http.StatusCreated)
		_ = json.NewEncoder(writer).Encode(map[string]any{
			"id": 12, "key": "vck_default_key", "keyPrefix": "vck_default_key", "label": "",
			"createdAt": "2027-01-02T10:00:00Z", "expiresAt": "2027-01-09T10:00:00Z",
		})
	}))
	defer server.Close()

	code, stdout, stderr := runCLI(t, "--api", server.URL, "platform", "mint-org-key")
	if code != exitOK {
		t.Fatalf("platform mint-org-key exited %d (stderr %q)", code, stderr)
	}
	if seenPlatform != "env-secret" {
		t.Errorf("X-Vera-Platform-Token = %q; want env-secret", seenPlatform)
	}
	if seen["ttlHours"] != float64(168) {
		t.Errorf("default ttlHours = %v; want 168", seen["ttlHours"])
	}
	for _, want := range []string{"vck_default_key", "2027-01-09T10:00:00Z"} {
		if !strings.Contains(stdout, want) {
			t.Errorf("human output missing %q: %q", want, stdout)
		}
	}
}

func TestPlatformListOrgKeysShowsSummaries(t *testing.T) {
	isolate(t)
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "env-secret")
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		requests++
		if request.Method != http.MethodGet || request.URL.Path != "/v1/platform/org-creation-keys" {
			t.Errorf("request = %s %s; want GET /v1/platform/org-creation-keys", request.Method, request.URL.Path)
		}
		if got := request.Header.Get("X-Vera-Platform-Token"); got != "env-secret" {
			t.Errorf("X-Vera-Platform-Token = %q; want env-secret", got)
		}
		if got := request.Header.Get("Authorization"); got != "" {
			t.Errorf("Authorization = %q; want none", got)
		}
		writer.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(writer).Encode(map[string]any{
			"keys": []map[string]any{{
				"id": 5, "keyPrefix": "vck_abcdef12", "label": "Pilot", "status": "active",
				"createdAt": "2027-01-02T10:00:00Z", "expiresAt": "2027-01-09T10:00:00Z",
				"redeemedAt": nil, "redeemedOrgId": "", "redeemedOrgName": "", "revokedAt": nil,
			}},
		})
	}))
	defer server.Close()

	code, stdout, stderr := runCLI(t, "--api", server.URL, "--json", "platform", "list-org-keys")
	if code != exitOK {
		t.Fatalf("platform list-org-keys exited %d (stderr %q)", code, stderr)
	}
	var result struct {
		Keys []PlatformOrgKeySummary `json:"keys"`
	}
	if err := json.Unmarshal([]byte(stdout), &result); err != nil {
		t.Fatalf("--json output is not JSON: %v (%q)", err, stdout)
	}
	if len(result.Keys) != 1 || result.Keys[0].ID != 5 || result.Keys[0].Status != "active" {
		t.Errorf("listed keys = %+v; want one active key 5", result.Keys)
	}
	if result.Keys[0].RedeemedAt != nil || result.Keys[0].RevokedAt != nil {
		t.Errorf("active key timestamps = %+v; want nil", result.Keys[0])
	}

	code, stdout, stderr = runCLI(t, "--api", server.URL, "platform", "list-org-keys")
	if code != exitOK {
		t.Fatalf("human list-org-keys exited %d (stderr %q)", code, stderr)
	}
	for _, want := range []string{"vck_abcdef12", "Pilot", "active"} {
		if !strings.Contains(stdout, want) {
			t.Errorf("human output missing %q: %q", want, stdout)
		}
	}
	if requests != 2 {
		t.Errorf("requests = %d; want 2", requests)
	}
}

func TestPlatformRevokeOrgKey(t *testing.T) {
	isolate(t)
	var seenMethod, seenPath, seenPlatform string
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		seenMethod = request.Method
		seenPath = request.URL.Path
		seenPlatform = request.Header.Get("X-Vera-Platform-Token")
		writer.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(writer).Encode(map[string]any{"status": "ok"})
	}))
	defer server.Close()

	code, stdout, stderr := runCLI(t, "--api", server.URL, "--json", "platform", "revoke-org-key", "42",
		"--platform-token", "platform-secret")
	if code != exitOK {
		t.Fatalf("platform revoke-org-key exited %d (stderr %q)", code, stderr)
	}
	if seenMethod != http.MethodPost || seenPath != "/v1/platform/org-creation-keys/42/revoke" {
		t.Errorf("request = %s %s; want POST /v1/platform/org-creation-keys/42/revoke", seenMethod, seenPath)
	}
	if seenPlatform != "platform-secret" {
		t.Errorf("X-Vera-Platform-Token = %q; want platform-secret", seenPlatform)
	}
	var result struct {
		ID     int64  `json:"id"`
		Status string `json:"status"`
	}
	if err := json.Unmarshal([]byte(stdout), &result); err != nil {
		t.Fatalf("--json output is not JSON: %v (%q)", err, stdout)
	}
	if result.ID != 42 || result.Status != "ok" {
		t.Errorf("revoke output = %+v; want id 42 and status ok", result)
	}
}

func TestPlatformRevokeOrgKeyRejectsBadIDAndMissingToken(t *testing.T) {
	isolate(t)
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	code, _, stderr := runCLI(t, "platform", "revoke-org-key", "not-a-number", "--platform-token", "secret")
	if code != exitUsage {
		t.Errorf("bad id exit = %d; want %d (stderr %q)", code, exitUsage, stderr)
	}
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		t.Error("missing platform token must not reach the server")
	}))
	defer server.Close()
	code, _, stderr = runCLI(t, "--api", server.URL, "platform", "list-org-keys")
	if code == exitOK {
		t.Fatal("platform list-org-keys without a token exited 0")
	}
	if !strings.Contains(stderr, "platform operator token") {
		t.Errorf("stderr = %q; want missing platform token explanation", stderr)
	}
}
