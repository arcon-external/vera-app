package main

import (
	"os"
	"strings"
	"testing"
)

const verdictTemplateAction = `{{if .IsVerified}}verdict-valid{{else if .IsSuperseded}}verdict-superseded{{else if .IsMismatch}}verdict-mismatch{{else if .IsUnavailable}}verdict-unavailable{{else}}verdict-notfound{{end}}`

func renderedPage(t *testing.T, verdict string) string {
	t.Helper()
	raw, err := os.ReadFile("../../backend/api/verify_template.html")
	if err != nil {
		t.Fatalf("read the verification template: %v", err)
	}
	if !strings.Contains(string(raw), verdictTemplateAction) {
		t.Fatal("backend/api/verify_template.html no longer states its verdict in the " +
			"shape cmd/vera/commands_verify.go parses; update verdictMarker and these tests together")
	}
	return strings.Replace(string(raw), verdictTemplateAction, "verdict-"+verdict, 1)
}

func TestParseVerdictReadsTheRealTemplate(t *testing.T) {
	for _, verdict := range []string{"valid", "superseded", "mismatch", "unavailable", "notfound"} {
		t.Run(verdict, func(t *testing.T) {
			page := renderedPage(t, verdict)
			got, err := parseVerdict(page)
			if err != nil {
				t.Fatalf("parseVerdict(%s page): %v", verdict, err)
			}
			if got != verdict {
				t.Errorf("parseVerdict = %q; want %q", got, verdict)
			}
		})
	}
}

func TestParseVerdictIsNotFooledByTheStylesheet(t *testing.T) {
	page := renderedPage(t, "notfound")
	for _, decoy := range []string{".verdict-valid", ".verdict-mismatch", ".verdict-superseded"} {
		if !strings.Contains(page, decoy) {
			t.Fatalf("expected %s in the stylesheet as a decoy; the page changed", decoy)
		}
	}
	if strings.Index(page, ".verdict-valid") > strings.Index(page, `class="verdict verdict-notfound"`) {
		t.Fatal("the stylesheet decoy no longer precedes the verdict element; " +
			"this test would pass even with the buggy parser")
	}

	got, err := parseVerdict(page)
	if err != nil {
		t.Fatalf("parseVerdict: %v", err)
	}
	if got != "notfound" {
		t.Fatalf("parseVerdict = %q; want notfound -- a missing document was reported as %q", got, got)
	}
}

func TestParseVerdictRefusesAmbiguity(t *testing.T) {
	cases := map[string]string{
		"no verdict at all":        `<html><body><p>Server error</p></body></html>`,
		"a stylesheet only":        `<html><head><style>.verdict-valid{color:green}</style></head><body></body></html>`,
		"two verdict elements":     `<div class="verdict verdict-valid"></div><div class="verdict verdict-mismatch"></div>`,
		"the word without a class": `<p>verdict-mismatch</p>`,
	}
	for name, page := range cases {
		t.Run(name, func(t *testing.T) {
			verdict, err := parseVerdict(page)
			if err == nil {
				t.Fatalf("parseVerdict accepted a page it cannot read, returning %q", verdict)
			}
			if verdict != "" {
				t.Errorf("parseVerdict returned %q alongside an error; it must return nothing", verdict)
			}
		})
	}
}

func TestParseVerdictToleratesExtraClasses(t *testing.T) {
	page := `<div class="verdict  verdict-superseded  raised">`
	got, err := parseVerdict(page)
	if err != nil {
		t.Fatalf("parseVerdict: %v", err)
	}
	if got != "superseded" {
		t.Errorf("parseVerdict = %q; want superseded", got)
	}
}
