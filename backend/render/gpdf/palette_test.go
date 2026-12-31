package gpdf

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func TestNoColourLiteralsInEngine(t *testing.T) {
	hex := regexp.MustCompile(`#[0-9A-Fa-f]{6}\b`)
	entries, err := os.ReadDir(".")
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		name := e.Name()
		if filepath.Ext(name) != ".go" || strings.HasSuffix(name, "_test.go") {
			continue
		}
		raw, err := os.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		for _, m := range hex.FindAll(raw, -1) {
			t.Errorf("%s contains colour literal %s; resolve it through theme.Palette", name, m)
		}
	}
}
