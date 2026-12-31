package render

import (
	"os"
	"testing"
)

func RequireUsable(t testing.TB) {
	t.Helper()
	if Active.Name() != "chromedp" {
		return
	}
	if os.Getenv("VERA_RUN_CHROME_TESTS") == "" {
		t.Skip("this build carries the browser renderer and there is no Chrome to " +
			"drive; set VERA_RUN_CHROME_TESTS=1 on a machine that has one")
	}
}
