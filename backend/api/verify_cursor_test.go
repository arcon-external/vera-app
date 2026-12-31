package api

import (
	"os"
	"strings"
	"testing"

	"vera-app/backend/theme"
)

func TestWritePortalPageForCursorAudit(t *testing.T) {
	out := os.Getenv("VERA_PORTAL_HTML_OUT")
	if out == "" {
		t.Skip("VERA_PORTAL_HTML_OUT not set")
	}
	var b strings.Builder
	view := verifyView{Verdict: verdictNotFound, Portal: theme.DefaultTheme().ResolvePortal()}
	if err := verifyTemplate.ExecuteTemplate(&b, "verify_template.html", view); err != nil {
		t.Fatalf("execute: %v", err)
	}
	if err := os.WriteFile(out, []byte(b.String()), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
}
