package main

import (
	"errors"
	"strings"
	"testing"
)

func TestServerEnvironmentValidation(t *testing.T) {
	if got, err := serverEnvironment(envLookup(nil)); err != nil || got != "production" {
		t.Fatalf("default serverEnvironment = %q, %v; want production, nil", got, err)
	}
	for input, want := range map[string]string{
		"production":  "production",
		"staging":     "staging",
		"development": "development",
		" STAGING ":   "staging",
	} {
		got, err := serverEnvironment(envLookup(map[string]string{"VERA_ENV": input}))
		if err != nil || got != want {
			t.Errorf("serverEnvironment(%q) = %q, %v; want %q, nil", input, got, err, want)
		}
	}
	if _, err := serverEnvironment(envLookup(map[string]string{"VERA_ENV": "qa"})); err == nil {
		t.Fatal("unknown VERA_ENV was accepted")
	} else if !strings.Contains(err.Error(), "VERA_ENV") {
		t.Fatalf("error %q does not name VERA_ENV", err)
	}
}

func TestStagingRefusesProductionPublicBaseURLBeforeOpen(t *testing.T) {
	for _, base := range []string{
		"https://api.arconpentapersada.co.id",
		"https://API.ARCONPENTAPERSADA.CO.ID.",
		"https://api.arconpentapersada.co.id:443",
		"https://arconpentapersada.co.id",
		"https://ARCONPENTAPERSADA.CO.ID.",
		"https://verify.arconpentapersada.co.id",
		"https://VERIFY.ARCONPENTAPERSADA.CO.ID.:443",
		"https://deep.verify.arconpentapersada.co.id",
		"https://vera-api-171860943410.asia-southeast1.run.app",
		"https://VERA-API-171860943410.ASIA-SOUTHEAST1.RUN.APP.:443",
	} {
		t.Run(base, func(t *testing.T) {
			openCalled := false
			err := runWith(nil, envLookup(map[string]string{
				"VERA_ENV":             "staging",
				"VERA_PUBLIC_BASE_URL": base,
				"VERA_POSTGRES_DSN":    "postgres://vera@staging.example.test:5432/neondb",
				"VERA_API_ADDR":        "127.0.0.1:8081",
			}), storeSpy(&openCalled, errors.New("open must not be reached")), 1, 0)
			if err == nil {
				t.Fatal("staging accepted a production public base URL")
			}
			if openCalled {
				t.Fatal("store open was reached before the staging public base URL was refused")
			}
			if !strings.Contains(err.Error(), "VERA_ENV=staging") {
				t.Fatalf("refusal does not name the staging policy: %v", err)
			}
		})
	}
}

func TestStagingRefusesInvalidPublicBaseURLBeforeOpen(t *testing.T) {
	for _, base := range []string{
		"",
		"   ",
		"not-a-url",
		"http://vera-api-staging-1234567890.asia-southeast1.run.app",
		"https://user:secret@vera-api-staging-1234567890.asia-southeast1.run.app",
		"https://vera-api-staging-1234567890.asia-southeast1.run.app?x=1",
		"https://vera-api-staging-1234567890.asia-southeast1.run.app?",
		"https://vera-api-staging-1234567890.asia-southeast1.run.app#frag",
	} {
		t.Run(base, func(t *testing.T) {
			openCalled := false
			err := runWith(nil, envLookup(map[string]string{
				"VERA_ENV":             "staging",
				"VERA_PUBLIC_BASE_URL": base,
				"VERA_POSTGRES_DSN":    "postgres://vera@staging.example.test:5432/neondb",
				"VERA_API_ADDR":        "127.0.0.1:8081",
			}), storeSpy(&openCalled, errors.New("open must not be reached")), 1, 0)
			if err == nil {
				t.Fatal("staging accepted an invalid public base URL")
			}
			if openCalled {
				t.Fatal("store open was reached before the staging public base URL was refused")
			}
			if !strings.Contains(err.Error(), "VERA_ENV=staging") {
				t.Fatalf("refusal does not name the staging policy: %v", err)
			}
			if strings.Contains(err.Error(), "secret") {
				t.Fatalf("refusal leaked credentials: %v", err)
			}
		})
	}
}

func TestStagingRefusesUnknownEnvironmentBeforeOpen(t *testing.T) {
	openCalled := false
	err := runWith(nil, envLookup(map[string]string{
		"VERA_ENV":          "qa",
		"VERA_POSTGRES_DSN": "postgres://vera@127.0.0.1:5432/vera_local",
	}), storeSpy(&openCalled, errors.New("open must not be reached")), 1, 0)
	if err == nil {
		t.Fatal("unknown VERA_ENV was accepted")
	}
	if openCalled {
		t.Fatal("store open was reached before VERA_ENV validation")
	}
}

func TestStagingAcceptsNonProductionPublicBaseURL(t *testing.T) {
	openCalled := false
	err := runWith(nil, envLookup(map[string]string{
		"VERA_ENV":             "staging",
		"VERA_PUBLIC_BASE_URL": "https://vera-api-staging-1234567890.asia-southeast1.run.app",
		"VERA_POSTGRES_DSN":    "postgres://vera@127.0.0.1:5432/vera_local",
	}), storeSpy(&openCalled, errors.New("open must not be reached")), 1, 0)
	if !openCalled {
		t.Fatalf("staging refused a valid public base URL before store open: %v", err)
	}
}
