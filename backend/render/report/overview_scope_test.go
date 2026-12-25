package report

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"vera-app/backend/poreport"
)

// overviewScopeView is the default desktop export: the report's visible
// periods and the overview's own category rows, with no month selection.
func overviewScopeView(source poreport.Report) ViewEnvelope {
	return ViewEnvelope{
		Version:  ViewVersion,
		Sources:  []poreport.Report{source},
		Overview: 0,
		Periods: ViewPeriods{
			Scope:  ViewPeriodsScopeOverview,
			Layout: ViewLayoutIndividual,
		},
		Categories: ViewCategories{
			Source: 0,
			Codes:  viewCodes(source),
			Layout: ViewLayoutAggregate,
		},
	}
}

func TestDecodeViewOverviewScopeAndRefusals(t *testing.T) {
	source := currentYearReport()
	overview := overviewScopeView(source)
	raw, err := json.Marshal(overview)
	if err != nil {
		t.Fatalf("marshal overview view: %v", err)
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(raw, &fields); err != nil {
		t.Fatalf("unmarshal overview object: %v", err)
	}
	var periods map[string]json.RawMessage
	if err := json.Unmarshal(fields["periods"], &periods); err != nil {
		t.Fatalf("unmarshal periods: %v", err)
	}
	if string(periods["scope"]) != `"overview"` {
		t.Fatalf("periods.scope = %s, want \"overview\"", periods["scope"])
	}

	decoded, err := DecodeView(raw)
	if err != nil {
		t.Fatalf("DecodeView(overview): %v", err)
	}
	if decoded.Periods.Scope != ViewPeriodsScopeOverview {
		t.Fatalf("decoded scope = %q", decoded.Periods.Scope)
	}
	resolved, err := resolveView(decoded)
	if err != nil {
		t.Fatalf("resolveView(overview): %v", err)
	}
	if resolved.PeriodsScope != ViewPeriodsScopeOverview {
		t.Errorf("resolved scope = %q, want overview", resolved.PeriodsScope)
	}
	if resolved.Months != nil || resolved.Aggregate != nil {
		t.Errorf("overview resolved months=%v aggregate=%v; want nil", resolved.Months, resolved.Aggregate)
	}

	// An absent scope is an old payload and keeps selection behaviour.
	if err := ValidateView(validPastMonthView(t)); err != nil {
		t.Fatalf("old payload refused: %v", err)
	}
	oldResolved, err := resolveView(validPastMonthView(t))
	if err != nil {
		t.Fatalf("resolve old payload: %v", err)
	}
	if oldResolved.PeriodsScope != ViewPeriodsScopeSelection {
		t.Errorf("old payload resolved scope = %q, want selection", oldResolved.PeriodsScope)
	}
	if len(oldResolved.Months) != 1 {
		t.Errorf("old payload months = %d, want 1", len(oldResolved.Months))
	}

	cases := []struct {
		name   string
		mutate func(*ViewEnvelope)
	}{
		{"unknown scope", func(view *ViewEnvelope) { view.Periods.Scope = "sideways" }},
		{"overview with months", func(view *ViewEnvelope) { view.Periods.Months = []string{"2026-10"} }},
		{"overview with sources", func(view *ViewEnvelope) { view.Periods.Sources = []int{0} }},
		{"overview with currentMonthSource", func(view *ViewEnvelope) {
			view.Periods.CurrentMonthSource = intPointer(0)
		}},
		{"selection with empty cycle is allowed", func(view *ViewEnvelope) {
			view.Periods.Scope = ViewPeriodsScopeSelection
			view.Periods.Months = nil
		}},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			view := overviewScopeView(source)
			test.mutate(&view)
			err := ValidateView(view)
			if test.name == "selection with empty cycle is allowed" {
				if err != nil {
					t.Fatalf("selection scope refused: %v", err)
				}
				return
			}
			if err == nil {
				t.Fatal("ValidateView accepted an invalid scope shape")
			}
			if strings.Contains(test.name, "scope") && !strings.Contains(err.Error(), "scope") {
				t.Errorf("error %q does not name the scope", err)
			}
		})
	}
}

func TestRenderOverviewScopeUsesVisiblePeriodsInPdfAndWorkbook(t *testing.T) {
	source := currentYearReport() // as of 2026-11-19; December is a zero ghost
	view := overviewScopeView(source)
	if err := ValidateView(view); err != nil {
		t.Fatalf("overview view refused: %v", err)
	}

	pdf, err := RenderView(view, os.DirFS("../../assets"))
	if err != nil {
		t.Fatalf("RenderView(overview): %v", err)
	}
	text := strings.Join(binaryPDFText(t, pdf), "\n")
	section := viewPeriodSectionText(text)
	if section == "" {
		t.Fatalf("overview PDF has no period section")
	}
	requireText(t, section, "Jan 2026", "Nov 2026", "Total")
	requireNoText(t, "overview period section", section, "Dec 2026")
	// The overview scope prints the legacy bucket-following table, so the
	// legacy definition applies rather than the selected-month one.
	requireText(t, text, "Partial and in-progress periods are marked in the period table.")
	requireNoText(t, "overview PDF", text, "Selected-month rows are not marked partial or in progress.")

	raw := renderXLSXView(t, view)
	workbook := openWorkbook(t, raw)
	dates := datedRows(t, workbook, "Periods")
	if len(dates) != 11 {
		t.Fatalf("overview Periods rows = %v; want the 11 visible months", dates)
	}
	if dates[0] != "2026-01-01" || dates[10] != "2026-11-01" {
		t.Errorf("overview Periods rows = %v; want 2026-01-01..2026-11-01", dates)
	}
	if rowNumberWithLabel(t, workbook, "Periods", "Report total") == 0 {
		t.Error("overview Periods sheet has no Report total row")
	}
}

func TestRenderOverviewScopeEmptyReportPrintsNoMonthsSelectedMessage(t *testing.T) {
	source := unavailableProjectionReport()
	source.Periods = nil
	source.Categories = nil
	source.CategorySeries = nil
	source.Totals = poreport.Metrics{}
	source.Notes = nil
	view := overviewScopeView(source)
	if err := ValidateView(view); err != nil {
		t.Fatalf("empty overview view refused: %v", err)
	}
	pdf, err := RenderView(view, os.DirFS("../../assets"))
	if err != nil {
		t.Fatalf("RenderView(empty overview): %v", err)
	}
	text := strings.Join(binaryPDFText(t, pdf), "\n")
	requireText(t, text, "No purchase orders in the selected range.")
	requireNoText(t, "empty overview PDF", text, "No months selected")

	raw := renderXLSXView(t, view)
	workbook := openWorkbook(t, raw)
	rows, err := workbook.GetRows("Periods")
	if err != nil {
		t.Fatalf("read Periods: %v", err)
	}
	if !sheetSays(rows, "No purchase orders in the selected range.") {
		t.Errorf("empty overview Periods sheet does not state the empty range: %v", rows)
	}
	if sheetSays(rows, "No months selected") {
		t.Errorf("empty overview Periods sheet printed the selection message: %v", rows)
	}
	if dates := datedRows(t, workbook, "Periods"); len(dates) != 0 {
		t.Errorf("empty overview Periods printed rows %v", dates)
	}
}
