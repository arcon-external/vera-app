package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestLoginLimiterRefusesBeforeDoingAnyWork(t *testing.T) {
	server := NewServer(nil, nil, nil)

	const address = "203.0.113.7"
	for i := 0; i < loginAttemptsPerMinute; i++ {
		if !server.loginLimiter.allow(address) {
			t.Fatalf("limiter refused attempt %d of %d; the budget should cover all of them",
				i+1, loginAttemptsPerMinute)
		}
	}

	request := httptest.NewRequest(http.MethodPost, "/v1/auth/login", nil)
	request.Header.Set("X-Forwarded-For", address)
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusTooManyRequests {
		t.Fatalf("GET /v1/auth/login from an exhausted address = %d; want %d",
			recorder.Code, http.StatusTooManyRequests)
	}
}

func TestLoginLimiterIsKeyedByAddressNotByEmail(t *testing.T) {
	server := NewServer(nil, nil, nil)

	for i := 0; i < loginAttemptsPerMinute; i++ {
		server.loginLimiter.allow("203.0.113.7")
	}

	if server.loginLimiter.allow("203.0.113.7") {
		t.Fatal("an exhausted address was allowed again")
	}
	if !server.loginLimiter.allow("198.51.100.9") {
		t.Fatal("a second address was refused; the limit is not per-address")
	}
}

func TestLoginLimiterRejectsSpoofedForwardedFor(t *testing.T) {
	server := NewServer(nil, nil, nil)

	const realAddress = "203.0.113.7"
	for i := 0; i < loginAttemptsPerMinute; i++ {
		server.loginLimiter.allow(realAddress)
	}

	request := httptest.NewRequest(http.MethodPost, "/v1/auth/login", nil)
	request.Header.Set("X-Forwarded-For", "10.0.0.1, "+realAddress)
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusTooManyRequests {
		t.Fatalf("a spoofed prefix changed the bucket: got %d, want %d",
			recorder.Code, http.StatusTooManyRequests)
	}
}
