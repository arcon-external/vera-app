package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestStagingEnvironmentEmitsHeaderWithoutChangingHealth(t *testing.T) {
	t.Setenv("VERA_ENV", "staging")
	server := NewServer(nil, nil, nil)
	for _, path := range []string{"/health", "/healthz"} {
		request := httptest.NewRequest(http.MethodGet, path, nil)
		recorder := httptest.NewRecorder()
		server.ServeHTTP(recorder, request)
		if recorder.Code != http.StatusOK {
			t.Fatalf("GET %s = %d; want 200", path, recorder.Code)
		}
		if got := recorder.Header().Get("X-Vera-Environment"); got != "staging" {
			t.Errorf("GET %s X-Vera-Environment = %q; want staging", path, got)
		}
		var body map[string]string
		if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
			t.Fatalf("decode %s body: %v", path, err)
		}
		if len(body) != 1 || body["status"] != "ok" {
			t.Errorf("GET %s body = %v; want {\"status\":\"ok\"}", path, body)
		}
	}
}

func TestProductionEnvironmentOmitsStagingHeader(t *testing.T) {
	t.Setenv("VERA_ENV", "production")
	server := NewServer(nil, nil, nil)
	request := httptest.NewRequest(http.MethodGet, "/health", nil)
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("GET /health = %d; want 200", recorder.Code)
	}
	if got := recorder.Header().Get("X-Vera-Environment"); got != "" {
		t.Fatalf("X-Vera-Environment = %q in production; want empty", got)
	}
}

func TestSetEnvironmentStagingEmitsHeaderOnErrors(t *testing.T) {
	t.Setenv("VERA_ENV", "production")
	server := NewServer(nil, nil, nil)
	server.SetEnvironment("staging")
	request := httptest.NewRequest(http.MethodGet, "/v1/auth/me", nil)
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("GET /v1/auth/me = %d; want 401", recorder.Code)
	}
	if got := recorder.Header().Get("X-Vera-Environment"); got != "staging" {
		t.Fatalf("X-Vera-Environment = %q; want staging", got)
	}
}
