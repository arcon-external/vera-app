package main_test

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestNoFloatInMoneyPaths(t *testing.T) {
	targets := []string{
		"backend/builder.go",
		"backend/tax.go",
		"backend/quotation.go",
		"backend/preview.go",
		"backend/format.go",
	}
	for _, pattern := range []string{
		"backend/po_*.go",
		"backend/store/*.go",
		"backend/poreport/*.go",
		"backend/currency/*.go",
	} {
		matches, err := filepath.Glob(pattern)
		if err != nil {
			t.Fatalf("glob %s: %v", pattern, err)
		}
		targets = append(targets, matches...)
	}
	if _, err := os.Stat("backend/purchase_orders.go"); err == nil {
		targets = append(targets, "backend/purchase_orders.go")
	}

	fset := token.NewFileSet()
	var violations []string
	for _, p := range targets {
		if strings.HasSuffix(p, "_test.go") {
			continue
		}
		file, err := parser.ParseFile(fset, p, nil, 0)
		if err != nil {
			t.Fatalf("parse %s: %v", p, err)
		}
		ast.Inspect(file, func(n ast.Node) bool {
			switch node := n.(type) {
			case *ast.Ident:
				if node.Name == "float32" || node.Name == "float64" {
					pos := fset.Position(node.Pos())
					violations = append(violations, pos.String()+": "+node.Name)
				}
			case *ast.BasicLit:
				if node.Kind == token.FLOAT {
					pos := fset.Position(node.Pos())
					violations = append(violations, pos.String()+": float literal "+node.Value)
				}
			}
			return true
		})
	}
	if len(violations) > 0 {
		t.Fatalf("float types/literals forbidden in money paths:\n%s", strings.Join(violations, "\n"))
	}
}

func TestNoEnsembleArtifacts(t *testing.T) {
	banned := []string{
		"ensemble:start",
		"ensemble:end",
		"ensemble_dispatch",
		"ensemble_delegate",
		"ensemble_handoff",
		"ensemble_review",
		"ensemble_turn",
		"ensemble_remember",
		"ensemble_share",
		"ensemble_task_status",
		"ensemble_ask_person",
		".ensemble",
	}
	var violations []string
	for _, p := range trackedFiles(t) {
		if p == "CHANGELOG.md" || p == "backend/api/changelog.md" || p == "standards_lint_test.go" || p == ".github/workflows/pr.yml" {
			continue
		}
		data, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		text := string(data)
		for _, tok := range banned {
			if strings.Contains(text, tok) {
				violations = append(violations, p+": contains "+tok)
			}
		}
	}
	if len(violations) > 0 {
		t.Fatalf("legacy Ensemble artifacts found:\n%s", strings.Join(violations, "\n"))
	}
}
