//go:build bindings

package main

import "testing"

func TestAPIBaseURLBindingsPlaceholder(t *testing.T) {
	got, err := apiBaseURL()
	if err != nil {
		t.Fatalf("apiBaseURL() error = %v", err)
	}
	if got != "https://bindings.invalid" {
		t.Fatalf("apiBaseURL() = %q; want https://bindings.invalid", got)
	}
	if env := appEnvironment(); env != "production" {
		t.Fatalf("appEnvironment() = %q; want production", env)
	}
	if title := appTitle(); title != "Vera" {
		t.Fatalf("appTitle() = %q; want Vera", title)
	}
}
