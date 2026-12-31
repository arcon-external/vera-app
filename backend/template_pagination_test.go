package backend

import (
	"os"
	"regexp"
	"strings"
	"testing"
)

func TestItemRowsAreAtomicInTheStylesheet(t *testing.T) {
	raw, err := os.ReadFile("template/css/template-fixed.css")
	if err != nil {
		t.Fatalf("read stylesheet: %v", err)
	}

	re := regexp.MustCompile(`(?s)\.items-body-table\s+tr\s*\{([^}]*)\}`)
	m := re.FindStringSubmatch(string(raw))
	if m == nil {
		t.Fatal("no `.items-body-table tr { ... }` rule in the stylesheet; " +
			"the row-atomicity declaration is gone")
	}
	for _, decl := range []string{"break-inside: avoid", "page-break-inside: avoid"} {
		if !strings.Contains(m[1], decl) {
			t.Errorf(".items-body-table tr rule missing %q; "+
				"Chrome will split item rows across page breaks again", decl)
		}
	}
}
