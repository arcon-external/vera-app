package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestGeneratedPurchaseOrderReportBindingUsesTheContractTags(t *testing.T) {
	declaration, err := os.ReadFile(filepath.Join("frontend", "wailsjs", "go", "backend", "Quotation.d.ts"))
	if err != nil {
		t.Fatalf("cannot read the Quotation declaration: %v", err)
	}
	want := "GetPurchaseOrderReport(arg1:poreport.Query):Promise<poreport.Report>;"
	if !strings.Contains(string(declaration), want) {
		t.Errorf("Quotation.d.ts does not declare %q; run: wails generate module", want)
	}

	raw, err := os.ReadFile(filepath.Join("frontend", "wailsjs", "go", "models.ts"))
	if err != nil {
		t.Fatalf("cannot read generated models: %v", err)
	}
	models := string(raw)
	if !strings.Contains(models, "export namespace poreport {") {
		t.Fatal("models.ts has no poreport namespace; run: wails generate module")
	}
	for class, fields := range map[string][]string{
		"Query": {"from: string;", "to: string;", "bucket: string;", "category: string;", "currency: string;"},
		"Metrics": {
			"poCount: number;", "amountMinor: number;", "costedMinor: number;",
			"uncostedMinor: number;", "capitalMinor: number;", "marginMinor: number;",
			"marginBps?: number;", "coverageBps?: number;",
		},
		"Period":          {"periodStart: string;", "partial: boolean;", "inProgress: boolean;"},
		"Report":          {"generatedAt: string;", "asOf: string;", "filter: Query;", "projection: Projection;"},
		"ProjectedBucket": {"amountLowMinor: number;", "amountBaseMinor: number;", "amountHighMinor: number;", "marginBps?: number;"},
	} {
		block, ok := generatedClassBlock(models, class)
		if !ok {
			t.Errorf("models.ts has no class %s; run: wails generate module", class)
			continue
		}
		for _, field := range fields {
			if !strings.Contains(block, field) {
				t.Errorf("poreport.%s is missing %q; run: wails generate module\n%s", class, field, block)
			}
		}
	}
}

func TestGeneratedPurchaseOrderReportExportUsesTheFrozenContract(t *testing.T) {
	declaration, err := os.ReadFile(filepath.Join("frontend", "wailsjs", "go", "backend", "Quotation.d.ts"))
	if err != nil {
		t.Fatalf("cannot read the Quotation declaration: %v", err)
	}
	want := "ExportPurchaseOrderReport(arg1:string):Promise<string>;"
	if !strings.Contains(string(declaration), want) {
		t.Errorf("Quotation.d.ts does not declare %q; run: wails generate module", want)
	}

	implementation, err := os.ReadFile(filepath.Join("frontend", "wailsjs", "go", "backend", "Quotation.js"))
	if err != nil {
		t.Fatalf("cannot read the Quotation implementation: %v", err)
	}
	if !strings.Contains(string(implementation), "['ExportPurchaseOrderReport'](arg1)") {
		t.Errorf("Quotation.js does not call ExportPurchaseOrderReport; run: wails generate module")
	}
}
