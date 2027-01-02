//go:build staging && !dev && !bindings

package main

import (
	"fmt"
	"net/url"
	"strings"
)

var stagingAPIURL string

const stagingAPIURLVariable = "VERA_STAGING_API_URL"

func resolveStagingAPIURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", fmt.Errorf("configure staging API endpoint: %s was not injected at build time", stagingAPIURLVariable)
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" || parsed.Hostname() == "" {
		return "", fmt.Errorf("configure staging API endpoint: %s must be a valid https URL", stagingAPIURLVariable)
	}
	if parsed.User != nil {
		return "", fmt.Errorf("configure staging API endpoint: %s must not contain credentials", stagingAPIURLVariable)
	}
	if !strings.EqualFold(parsed.Scheme, "https") {
		return "", fmt.Errorf("configure staging API endpoint: %s must use https", stagingAPIURLVariable)
	}
	if parsed.RawQuery != "" || parsed.ForceQuery || parsed.Fragment != "" || parsed.RawFragment != "" {
		return "", fmt.Errorf("configure staging API endpoint: %s must not contain a query or fragment", stagingAPIURLVariable)
	}
	host := strings.ToLower(strings.TrimRight(parsed.Hostname(), "."))
	if host == "" {
		return "", fmt.Errorf("configure staging API endpoint: %s must include a host", stagingAPIURLVariable)
	}
	if isProductionAPIHost(host) {
		return "", fmt.Errorf("configure staging API endpoint: %s must not point at the production API host", stagingAPIURLVariable)
	}
	normalized := *parsed
	normalized.Scheme = "https"
	normalized.Host = strings.ToLower(parsed.Host)
	normalized.Path = strings.TrimRight(parsed.Path, "/")
	normalized.RawPath = ""
	return normalized.String(), nil
}

func isProductionAPIHost(host string) bool {
	host = strings.ToLower(strings.TrimRight(strings.TrimSpace(host), "."))
	return host == "arconpentapersada.co.id" ||
		strings.HasSuffix(host, ".arconpentapersada.co.id") ||
		host == "vera-api-171860943410.asia-southeast1.run.app"
}

func apiBaseURL() (string, error) {
	return resolveStagingAPIURL(stagingAPIURL)
}

func appEnvironment() string {
	return "staging"
}

func appTitle() string {
	return "Vera Staging"
}
