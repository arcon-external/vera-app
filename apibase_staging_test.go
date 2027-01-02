//go:build staging && !dev && !bindings

package main

import (
	"strings"
	"testing"
)

func TestResolveStagingAPIURLRejectsUnsafeTargets(t *testing.T) {
	for _, raw := range []string{
		"",
		"   ",
		"not-a-url",
		"http://vera-api-staging-1234567890.asia-southeast1.run.app",
		"https://",
		"https:///path",
		"https://api.arconpentapersada.co.id",
		"https://API.ARCONPENTAPERSADA.CO.ID.",
		"https://api.arconpentapersada.co.id:443",
		"https://arconpentapersada.co.id",
		"https://ARCONPENTAPERSADA.CO.ID.",
		"https://verify.arconpentapersada.co.id",
		"https://VERIFY.ARCONPENTAPERSADA.CO.ID.:443",
		"https://deep.verify.arconpentapersada.co.id",
		"https://vera-api-171860943410.asia-southeast1.run.app",
		"https://VERA-API-171860943410.asia-southeast1.run.app.:443",
		"https://user:secret@vera-api-staging-1234567890.asia-southeast1.run.app",
		"https://vera-api-staging-1234567890.asia-southeast1.run.app?x=1",
		"https://vera-api-staging-1234567890.asia-southeast1.run.app#frag",
	} {
		t.Run(raw, func(t *testing.T) {
			got, err := resolveStagingAPIURL(raw)
			if err == nil {
				t.Fatalf("resolveStagingAPIURL(%q) = %q; want a refusal", raw, got)
			}
			if strings.Contains(err.Error(), "secret") {
				t.Fatalf("error leaked credentials: %v", err)
			}
		})
	}
}

func TestResolveStagingAPIURLNormalizesValidURL(t *testing.T) {
	for _, tc := range []struct {
		raw  string
		want string
	}{
		{
			raw:  "https://vera-api-staging-1234567890.asia-southeast1.run.app",
			want: "https://vera-api-staging-1234567890.asia-southeast1.run.app",
		},
		{
			raw:  "https://vera-api-staging-xyz.asia-southeast1.run.app",
			want: "https://vera-api-staging-xyz.asia-southeast1.run.app",
		},
		{
			raw:  "https://vera-api-staging-1234567890.asia-southeast1.run.app/",
			want: "https://vera-api-staging-1234567890.asia-southeast1.run.app",
		},
		{
			raw:  "https://VERA-API-STAGING-1234567890.ASIA-SOUTHEAST1.RUN.APP/",
			want: "https://vera-api-staging-1234567890.asia-southeast1.run.app",
		},
		{
			raw:  "https://arconpentapersada.co.id.evil.com/",
			want: "https://arconpentapersada.co.id.evil.com",
		},
	} {
		t.Run(tc.raw, func(t *testing.T) {
			got, err := resolveStagingAPIURL(tc.raw)
			if err != nil {
				t.Fatalf("resolveStagingAPIURL(%q) failed: %v", tc.raw, err)
			}
			if got != tc.want {
				t.Fatalf("resolveStagingAPIURL(%q) = %q; want %q", tc.raw, got, tc.want)
			}
		})
	}
}

func TestStagingAPIBaseURLUsesInjectedURL(t *testing.T) {
	previous := stagingAPIURL
	t.Cleanup(func() { stagingAPIURL = previous })

	stagingAPIURL = "https://vera-api-staging-1234567890.asia-southeast1.run.app/"
	base, err := apiBaseURL()
	if err != nil {
		t.Fatalf("apiBaseURL() error = %v", err)
	}
	if base != "https://vera-api-staging-1234567890.asia-southeast1.run.app" {
		t.Fatalf("apiBaseURL() = %q; want the normalized staging URL", base)
	}

	stagingAPIURL = ""
	if _, err := apiBaseURL(); err == nil {
		t.Fatal("apiBaseURL() accepted an empty staging URL")
	}
}

func TestStagingAppMetadata(t *testing.T) {
	if got := appEnvironment(); got != "staging" {
		t.Fatalf("appEnvironment() = %q; want staging", got)
	}
	if got := appTitle(); got != "Vera Staging" {
		t.Fatalf("appTitle() = %q; want Vera Staging", got)
	}
}
