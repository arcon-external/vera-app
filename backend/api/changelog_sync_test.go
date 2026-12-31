package api

import (
	"os"
	"path/filepath"
	"testing"
)

func TestChangelogCopyMatchesRoot(t *testing.T) {
	embedded, err := os.ReadFile(filepath.Join("changelog.md"))
	if err != nil {
		t.Fatalf("read embedded copy: %v", err)
	}
	root, err := os.ReadFile(filepath.Join("..", "..", "CHANGELOG.md"))
	if err != nil {
		t.Fatalf("read root CHANGELOG.md: %v", err)
	}
	if string(embedded) != string(root) {
		t.Error("backend/api/changelog.md differs from root CHANGELOG.md; copy it over")
	}
}
