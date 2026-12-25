package report

import (
	"fmt"
	"math"
	"os"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/xuri/excelize/v2"

	"vera-app/backend/currency"
	"vera-app/backend/poreport"
)

// --- helpers for the rc3 workbook spec tests -------------------------------

func worksheetXML(t *testing.T, parts map[string]string, sheet string) string {
	t.Helper()
	workbook := parts["xl/workbook.xml"]
	sheetPattern := regexp.MustCompile(`<sheet[^>]*name="` + regexp.QuoteMeta(sheet) + `"[^>]*r:id="([^"]+)"`)
	match := sheetPattern.FindStringSubmatch(workbook)
	if match == nil {
		// Some writers put r:id before name; try the other attribute order.
		sheetPattern = regexp.MustCompile(`<sheet[^>]*r:id="([^"]+)"[^>]*name="` + regexp.QuoteMeta(sheet) + `"`)
		match = sheetPattern.FindStringSubmatch(workbook)
	}
	if match == nil {
		t.Fatalf("workbook.xml has no sheet %q: %s", sheet, workbook)
	}
	rels := parts["xl/_rels/workbook.xml.rels"]
	relPattern := regexp.MustCompile(`<Relationship[^>]*Id="` + regexp.QuoteMeta(match[1]) + `"[^>]*Target="([^"]+)"`)
	rel := relPattern.FindStringSubmatch(rels)
	if rel == nil {
		relPattern = regexp.MustCompile(`<Relationship[^>]*Target="([^"]+)"[^>]*Id="` + regexp.QuoteMeta(match[1]) + `"`)
		rel = relPattern.FindStringSubmatch(rels)
	}
	if rel == nil {
		t.Fatalf("workbook rels have no target for %s (%s)", sheet, match[1])
	}
	target := strings.TrimPrefix(rel[1], "/")
	if !strings.HasPrefix(target, "xl/") {
		target = "xl/" + target
	}
	content, ok := parts[target]
	if !ok {
		t.Fatalf("workbook has no part %s for sheet %s", target, sheet)
	}
	return content
}

func autoFilterRef(t *testing.T, parts map[string]string, sheet string) string {
	t.Helper()
	xml := worksheetXML(t, parts, sheet)
	match := regexp.MustCompile(`<autoFilter ref="([^"]+)"`).FindStringSubmatch(xml)
	if match == nil {
		t.Fatalf("%s has no autoFilter element", sheet)
	}
	return match[1]
}

// findRowWithLabel is rowWithLabel without the failure: used to assert that a
// row is absent.
func findRowWithLabel(t *testing.T, workbook *excelize.File, sheet, label string) []string {
	t.Helper()
	rows, err := workbook.GetRows(sheet)
	if err != nil {
		t.Fatalf("read %s rows: %v", sheet, err)
	}
	for _, row := range rows {
		if len(row) > 0 && strings.TrimSpace(row[0]) == label {
			return row
		}
	}
	return nil
}

func chartContentForSheet(t *testing.T, parts map[string]string, sheet string) []string {
	t.Helper()
	var found []string
	for _, name := range chartParts(parts) {
		if strings.Contains(parts[name], sheet+"!") {
			found = append(found, parts[name])
		}
	}
	return found
}

// --- rc3 #715 finding 1: header alignment matches column data --------------

func cellHorizontalAlignment(t *testing.T, workbook *excelize.File, sheet, cell string) string {
	t.Helper()
	styleID, err := workbook.GetCellStyle(sheet, cell)
	if err != nil {
		t.Fatalf("GetCellStyle(%s!%s): %v", sheet, cell, err)
	}
	style, err := workbook.GetStyle(styleID)
	if err != nil {
		t.Fatalf("GetStyle(%s!%s): %v", sheet, cell, err)
	}
	if style.Alignment == nil {
		return ""
	}
	return style.Alignment.Horizontal
}

func TestXLSXHeaderAlignmentMatchesColumnData(t *testing.T) {
	book := openWorkbook(t, renderXLSXSnapshot(t, currentYearReport()))
	tables := []struct {
		sheet     string
		headerRow int
		dataRow   int
		align     map[string]string
	}{
		{
			sheet: "Periods", headerRow: 4, dataRow: 5,
			align: map[string]string{
				"A": "left", "B": "right", "C": "right", "D": "right", "E": "right",
				"F": "right", "G": "right", "H": "right", "I": "right", "J": "left",
			},
		},
		{
			sheet: "Categories", headerRow: 4, dataRow: 5,
			align: map[string]string{
				"A": "left", "B": "left", "C": "right", "D": "right", "E": "right",
				"F": "right", "G": "right", "H": "right", "I": "right", "J": "right",
			},
		},
		{
			sheet: "Forecast", headerRow: 8, dataRow: 9,
			align: map[string]string{
				"A": "left", "B": "right", "C": "right", "D": "right",
				"E": "right", "F": "right", "G": "right",
			},
		},
		{
			sheet: "Notes", headerRow: 4, dataRow: 5,
			align: map[string]string{"A": "left", "B": "left"},
		},
	}
	for _, table := range tables {
		for col, want := range table.align {
			headerCell := fmt.Sprintf("%s%d", col, table.headerRow)
			if got := cellHorizontalAlignment(t, book, table.sheet, headerCell); got != want {
				t.Errorf("%s!%s header alignment = %q; want %q (match the column's data alignment)",
					table.sheet, headerCell, got, want)
			}
			dataCell := fmt.Sprintf("%s%d", col, table.dataRow)
			if got := cellHorizontalAlignment(t, book, table.sheet, dataCell); got != want {
				t.Errorf("%s!%s data alignment = %q; want %q (same as header)",
					table.sheet, dataCell, got, want)
			}
		}
	}
}

// --- B2: widths ------------------------------------------------------------

// extremeCellValue is the boundary a signed 53-bit report figure may reach.
const extremeCellValue int64 = 9_007_199_254_740_991

func exactCellPointer(value int64) *int64 { return &value }

// extremeValuesReport is the largest-values fixture: every money, count and
// percentage cell carries an extreme positive or negative value on every
// sheet, so the content-fitted widths must accommodate the longest formatted
// strings available without reaching a fixed gulf.
func extremeValuesReport() poreport.Report {
	snapshot := currentYearReport()
	maximum, minimum := extremeCellValue, -extremeCellValue
	metrics := func(margin, costed, amount, uncosted int64) poreport.Metrics {
		return poreport.Metrics{
			PoCount:       extremeCellValue,
			AmountMinor:   amount,
			CostedMinor:   costed,
			UncostedMinor: uncosted,
			CapitalMinor:  maximum,
			MarginMinor:   margin,
			MarginBps:     exactCellPointer(minimum),
			CoverageBps:   exactCellPointer(minimum),
		}
	}
	for index := range snapshot.Periods {
		metricsValue := metrics(minimum, minimum, maximum, minimum)
		if index%2 == 1 {
			metricsValue = metrics(maximum, maximum, maximum, maximum)
		}
		snapshot.Periods[index].Metrics = metricsValue
	}
	for index := range snapshot.Categories {
		metricsValue := metrics(minimum, minimum, maximum, minimum)
		if index%2 == 1 {
			metricsValue = metrics(maximum, maximum, maximum, maximum)
		}
		snapshot.Categories[index].Metrics = metricsValue
	}
	snapshot.Totals = metrics(minimum, minimum, maximum, minimum)
	snapshot.CategorySeries = nil
	for index := range snapshot.CurrentProjection.Buckets {
		bucket := &snapshot.CurrentProjection.Buckets[index]
		bucket.AmountLowMinor = minimum
		bucket.AmountBaseMinor = maximum
		bucket.AmountHighMinor = maximum
		bucket.CapitalMinor = minimum
		bucket.MarginMinor = maximum
		bucket.MarginBps = exactCellPointer(minimum)
	}
	if snapshot.CurrentProjection.CurrentMonth != nil {
		snapshot.CurrentProjection.CurrentMonth.Actual = metrics(maximum, maximum, maximum, maximum)
		remainder := &snapshot.CurrentProjection.CurrentMonth.Remainder
		remainder.LowMinor = minimum
		remainder.BaseMinor = maximum
		remainder.HighMinor = maximum
		remainder.CapitalMinor = minimum
		remainder.MarginMinor = maximum
		remainder.MarginBps = exactCellPointer(minimum)
	}
	return snapshot
}

func displayMoneyTest(code string, minor int64) string {
	if minor == 0 {
		return "-"
	}
	if minor < 0 {
		return "(" + formatMoney(code, -minor) + ")"
	}
	return formatMoney(code, minor)
}

func displayPercentTest(bps *int64) string {
	if bps == nil {
		return "-"
	}
	if *bps < 0 {
		return "(" + formatPct(exactCellPointer(-*bps)) + ")"
	}
	return formatPct(bps)
}

func displayCountTest(count int64) string {
	if count == 0 {
		return "-"
	}
	if count < 0 {
		return "(" + formatCount(-count) + ")"
	}
	return formatCount(count)
}

// writtenDisplay reconstructs what the workbook cell shows, independently of
// the width calculator, from the stored raw value and the cell's number format.
func writtenDisplay(t *testing.T, workbook *excelize.File, sheet, col string, row int, info currency.Info) (string, bool) {
	t.Helper()
	raw, err := workbook.GetCellValue(sheet, fmt.Sprintf("%s%d", col, row), excelize.Options{RawCellValue: true})
	if err != nil {
		t.Fatalf("GetCellValue(%s!%s%d): %v", sheet, col, row, err)
	}
	text := strings.TrimSpace(raw)
	if text == "" {
		return "", false
	}
	format := cellNumberFormat(t, workbook, sheet, fmt.Sprintf("%s%d", col, row))
	if format == "" {
		return text, true
	}
	value, err := strconv.ParseFloat(text, 64)
	if err != nil {
		t.Fatalf("%s!%s%d raw value %q is not numeric for format %q: %v", sheet, col, row, text, format, err)
	}
	switch {
	case strings.Contains(format, "%"):
		bps := int64(math.Round(value * 10000))
		return displayPercentTest(&bps), true
	case strings.HasPrefix(format, "#,##0;"):
		return displayCountTest(int64(math.Round(value))), true
	default:
		scale := math.Pow10(info.Exponent)
		minor := int64(math.Round(value * scale))
		return displayMoneyTest(info.Code, minor), true
	}
}

func TestXLSXWidthsAreContentFittedAndCoverLongestWrittenValue(t *testing.T) {
	sheets := []struct {
		name     string
		columns  []string
		startRow int
	}{
		{"Periods", []string{"B", "C", "D", "E", "F", "G", "H", "I"}, 1},
		{"Categories", []string{"C", "D", "E", "F", "G", "H", "I", "J"}, 1},
		{"Forecast", []string{"B", "C", "D", "E", "F", "G", "H", "I", "J"}, 8},
	}
	check := func(t *testing.T, name string, snapshot poreport.Report) {
		t.Helper()
		info, ok := currency.Lookup(snapshot.Filter.Currency)
		if !ok {
			t.Fatalf("currency %q not supported", snapshot.Filter.Currency)
		}
		raw := renderXLSXSnapshot(t, snapshot)
		book := openWorkbook(t, raw)
		for _, sheet := range sheets {
			rows, err := book.GetRows(sheet.name)
			if err != nil {
				t.Fatalf("read %s: %v", sheet.name, err)
			}
			// A merged multi-column prose band (title, subtitle, metadata,
			// section or empty message) is not one column's data width.
			mergedWide := map[string]bool{}
			merges, err := book.GetMergeCells(sheet.name)
			if err != nil {
				t.Fatalf("GetMergeCells(%s): %v", sheet.name, err)
			}
			for _, merge := range merges {
				if len(merge) == 0 {
					continue
				}
				parts := strings.Split(merge[0], ":")
				if len(parts) != 2 {
					continue
				}
				startCol, startRow, err := excelize.CellNameToCoordinates(parts[0])
				if err != nil {
					t.Fatalf("coordinates %q: %v", parts[0], err)
				}
				endCol, endRow, err := excelize.CellNameToCoordinates(parts[1])
				if err != nil {
					t.Fatalf("coordinates %q: %v", parts[1], err)
				}
				if startCol == endCol {
					continue
				}
				for c := startCol; c <= endCol; c++ {
					for r := startRow; r <= endRow; r++ {
						mergedWide[fmt.Sprintf("%d:%d", c, r)] = true
					}
				}
			}
			for _, col := range sheet.columns {
				colNumber, err := excelize.ColumnNameToNumber(col)
				if err != nil {
					t.Fatalf("column %q: %v", col, err)
				}
				longest := 0
				longestText := ""
				for row := sheet.startRow; row <= len(rows); row++ {
					if mergedWide[fmt.Sprintf("%d:%d", colNumber, row)] {
						continue
					}
					display, written := writtenDisplay(t, book, sheet.name, col, row, info)
					if !written {
						continue
					}
					if length := len([]rune(display)); length > longest {
						longest = length
						longestText = display
					}
				}
				if longest == 0 {
					// A forecast sheet with no available projection writes no
					// numeric bucket cells; there is nothing to fit there.
					continue
				}
				width, err := book.GetColWidth(sheet.name, col)
				if err != nil {
					t.Fatalf("GetColWidth(%s, %s): %v", sheet.name, col, err)
				}
				want := math.Min(30, math.Max(10, float64(longest+3)))
				if width != want {
					t.Errorf("%s %s %s width = %v; want content-fitted %v (longest %q = %d chars + 3)",
						name, sheet.name, col, width, want, longestText, longest)
				}
				if width < float64(longest+2) {
					t.Errorf("%s %s %s width = %v < longest %q (%d chars) + 2",
						name, sheet.name, col, width, longestText, longest)
				}
			}
		}
	}

	check(t, "currentYear", currentYearReport())
	check(t, "sample", sampleReport())
	check(t, "extreme", extremeValuesReport())
	for _, code := range []string{"USD", "EUR"} {
		snapshot := extremeValuesReport()
		snapshot.Filter.Currency = code
		check(t, "extreme-"+code, snapshot)
	}

	// The ordinary fixture is no longer a sparse 28-wide gulf.
	book := openWorkbook(t, renderXLSXSnapshot(t, currentYearReport()))
	if width, err := book.GetColWidth("Periods", "C"); err != nil {
		t.Fatalf("GetColWidth Periods C: %v", err)
	} else if width >= 28 || width != 18 {
		t.Errorf("Periods C width = %v; want content-fitted 18 (was fixed 28)", width)
	}
	// The notes code column fits the longest legacy note code.
	notes := openWorkbook(t, renderXLSXSnapshot(t, sampleReport()))
	if width, err := notes.GetColWidth("Notes", "A"); err != nil {
		t.Fatalf("GetColWidth Notes A: %v", err)
	} else if width != 26 {
		t.Errorf("Notes A width = %v; want 26 (23-char code + 3)", width)
	}
	for _, sheet := range []string{"Periods", "Categories", "Forecast"} {
		if hidden, err := book.GetColVisible(sheet, "L"); err == nil && sheet == "Periods" && hidden {
			t.Errorf("Periods helper column L became visible")
		}
	}
}

// --- rc3 #715 finding 3: human period labels --------------------------------

func periodRowLabels(t *testing.T, workbook *excelize.File, sheet string, headerRow int) []string {
	t.Helper()
	rows, err := workbook.GetRows(sheet)
	if err != nil {
		t.Fatalf("read %s: %v", sheet, err)
	}
	labels := []string{}
	for index := headerRow; index < len(rows); index++ {
		row := rows[index]
		label := cellAt(row, 0)
		if label == "" {
			if len(labels) > 0 {
				break
			}
			continue
		}
		if strings.Contains(strings.ToLower(label), "total") {
			break
		}
		labels = append(labels, label)
	}
	return labels
}

// columnALabels reads exactly count rows of column A starting at firstRow.
func columnALabels(t *testing.T, workbook *excelize.File, sheet string, firstRow, count int) []string {
	t.Helper()
	rows, err := workbook.GetRows(sheet)
	if err != nil {
		t.Fatalf("read %s: %v", sheet, err)
	}
	labels := make([]string, 0, count)
	for row := firstRow; row < firstRow+count; row++ {
		if row-1 >= len(rows) {
			t.Fatalf("%s has no row %d (only %d rows)", sheet, row, len(rows))
		}
		labels = append(labels, cellAt(rows[row-1], 0))
	}
	return labels
}

func TestXLSXPeriodLabelsAreHumanReadable(t *testing.T) {
	t.Run("monthly buckets", func(t *testing.T) {
		raw := renderXLSXSnapshot(t, currentYearReport())
		book := openWorkbook(t, raw)
		labels := periodRowLabels(t, book, "Periods", 4)
		want := []string{"Jan 2026", "Feb 2026", "Mar 2026", "Apr 2026", "May 2026", "Jun 2026",
			"Jul 2026", "Aug 2026", "Sep 2026", "Oct 2026", "Nov 2026"}
		if strings.Join(labels, "|") != strings.Join(want, "|") {
			t.Errorf("Periods monthly labels = %v; want %v", labels, want)
		}
		forecast := columnALabels(t, book, "Forecast", 9, len(currentYearReport().CurrentProjection.Buckets))
		if len(forecast) != 1 || forecast[0] != "Dec 2026" {
			t.Errorf("Forecast monthly bucket label = %v; want [Dec 2026]", forecast)
		}
		// The period charts use column A as their category axis, so the chart
		// axis labels are the same human labels.
		parts := workbookParts(t, raw)
		for _, content := range chartContentForSheet(t, parts, "Periods") {
			if !strings.Contains(content, "Periods!$A$5:$A$15") {
				t.Errorf("period chart does not use the human period label column as categories")
			}
		}
	})

	t.Run("daily buckets", func(t *testing.T) {
		raw := renderXLSXSnapshot(t, dayReport())
		book := openWorkbook(t, raw)
		labels := periodRowLabels(t, book, "Periods", 4)
		if len(labels) != 19 {
			t.Fatalf("day Periods labels = %v; want 19 visible days", labels)
		}
		if labels[0] != "1 Nov 2026" || labels[10] != "11 Nov 2026" || labels[18] != "19 Nov 2026" {
			t.Errorf("day Periods labels first/mid/last = %q/%q/%q; want human daily labels",
				labels[0], labels[10], labels[18])
		}
		forecast := columnALabels(t, book, "Forecast", 9, len(dayReport().CurrentProjection.Buckets))
		if len(forecast) != 11 || forecast[0] != "20 Nov 2026" || forecast[10] != "30 Nov 2026" {
			t.Errorf("Forecast day bucket labels = %v; want 20 Nov 2026..30 Nov 2026", forecast)
		}
	})

	t.Run("yearly buckets", func(t *testing.T) {
		snapshot := currentYearReport()
		snapshot.Filter.Bucket = poreport.BucketYear
		snapshot.Periods = []poreport.Period{{
			PeriodStart: "2026-01-01",
			Metrics:     snapshot.Totals,
		}}
		snapshot.CategorySeries = nil
		snapshot.CurrentProjection = unavailableCurrentProjection(
			poreport.ProjectionModeNone, poreport.ReasonNotCurrentPeriod,
			poreport.MethodCurrentNone, poreport.CurrentProjectionBasis{AsOf: snapshot.AsOf})
		book := openWorkbook(t, renderXLSXSnapshot(t, snapshot))
		labels := periodRowLabels(t, book, "Periods", 4)
		if len(labels) != 1 || labels[0] != "2026" {
			t.Errorf("Periods yearly labels = %v; want [2026]", labels)
		}
	})

	t.Run("aggregate wording stays", func(t *testing.T) {
		book := openWorkbook(t, renderXLSXView(t, annualAggregateView(currentYearReport())))
		labels := periodLabels(t, book)
		if len(labels) != 12 || labels[0] != "Jan" || labels[10] != "Nov (recorded)" || labels[11] != "Dec (no recorded POs)" {
			t.Errorf("aggregate labels = %v; want the aggregate wording unchanged", labels)
		}
	})
}

// --- #715 round 2 finding 1: indent a text column after a numeric one -------

func TestXLSXTextColumnAfterNumericGetsIndentAndExtraWidth(t *testing.T) {
	raw := renderXLSXSnapshot(t, currentYearReport())
	book := openWorkbook(t, raw)

	// Periods: J (Status) follows I (Uncosted, right-aligned).
	for _, cell := range []string{"J4", "J5", "J15"} {
		align := cellAlignment(t, book, "Periods", cell)
		if align.Horizontal != "left" || align.Indent != 1 {
			t.Errorf("Periods!%s alignment = %+v; want left indent 1 after numeric column I", cell, align)
		}
	}
	// Text columns without a numeric left neighbour stay unindented, and
	// numeric columns stay right-aligned without indent.
	for _, sheetCell := range []struct{ sheet, cell string }{
		{"Periods", "A4"}, {"Periods", "A5"}, {"Periods", "C4"}, {"Periods", "C5"},
		{"Categories", "A4"}, {"Categories", "B4"}, {"Categories", "B5"}, {"Categories", "D4"},
		{"Forecast", "A8"}, {"Forecast", "A9"}, {"Forecast", "B8"}, {"Forecast", "B9"},
		{"Forecast", "A12"}, {"Forecast", "B12"},
		{"Notes", "A4"}, {"Notes", "B4"}, {"Notes", "B5"},
	} {
		align := cellAlignment(t, book, sheetCell.sheet, sheetCell.cell)
		if align.Indent != 0 {
			t.Errorf("%s!%s indent = %d; want 0 (no numeric column immediately to its left)",
				sheetCell.sheet, sheetCell.cell, align.Indent)
		}
	}

	// Fitted width carries +2 for the indent: "In progress" (11) + 3 + 2 = 16.
	rows, err := book.GetRows("Periods")
	if err != nil {
		t.Fatalf("read Periods: %v", err)
	}
	longest := 0
	for _, row := range rows {
		if len(row) > 9 {
			if length := len([]rune(cellAt(row, 9))); length > longest {
				longest = length
			}
		}
	}
	if longest != len("In progress") {
		t.Fatalf("longest Periods status = %d chars; want %d", longest, len("In progress"))
	}
	width, err := book.GetColWidth("Periods", "J")
	if err != nil {
		t.Fatalf("GetColWidth Periods J: %v", err)
	}
	if want := math.Min(30, math.Max(10, float64(longest+3+2))); width != want {
		t.Errorf("Periods J width = %v; want %v (longest %d + 3 + 2 indent)", width, want, longest)
	}
}

// --- #715 round 2 finding 2: chart width fits the table and page ------------

func drawingAnchorColumns(t *testing.T, parts map[string]string, sheet string) [][2]int {
	t.Helper()
	workbook := parts["xl/workbook.xml"]
	sheetPattern := regexp.MustCompile(`<sheet[^>]*name="` + regexp.QuoteMeta(sheet) + `"[^>]*r:id="([^"]+)"`)
	match := sheetPattern.FindStringSubmatch(workbook)
	if match == nil {
		sheetPattern = regexp.MustCompile(`<sheet[^>]*r:id="([^"]+)"[^>]*name="` + regexp.QuoteMeta(sheet) + `"`)
		match = sheetPattern.FindStringSubmatch(workbook)
	}
	if match == nil {
		t.Fatalf("workbook has no sheet %q", sheet)
	}
	rels := parts["xl/_rels/workbook.xml.rels"]
	relPattern := regexp.MustCompile(`<Relationship[^>]*Id="` + regexp.QuoteMeta(match[1]) + `"[^>]*Target="([^"]+)"`)
	rel := relPattern.FindStringSubmatch(rels)
	if rel == nil {
		relPattern = regexp.MustCompile(`<Relationship[^>]*Target="([^"]+)"[^>]*Id="` + regexp.QuoteMeta(match[1]) + `"`)
		rel = relPattern.FindStringSubmatch(rels)
	}
	if rel == nil {
		t.Fatalf("workbook rels have no target for %s", sheet)
	}
	sheetTarget := strings.TrimPrefix(rel[1], "/")
	if !strings.HasPrefix(sheetTarget, "xl/") {
		sheetTarget = "xl/" + sheetTarget
	}
	sheetXML := parts[sheetTarget]
	drawingRel := regexp.MustCompile(`<drawing r:id="([^"]+)"`).FindStringSubmatch(sheetXML)
	if drawingRel == nil {
		return nil
	}
	sheetBase := sheetTarget[strings.LastIndex(sheetTarget, "/")+1:]
	sheetRels := parts["xl/worksheets/_rels/"+sheetBase+".rels"]
	targetPattern := regexp.MustCompile(`<Relationship[^>]*Id="` + regexp.QuoteMeta(drawingRel[1]) + `"[^>]*Target="([^"]+)"`)
	target := targetPattern.FindStringSubmatch(sheetRels)
	if target == nil {
		targetPattern = regexp.MustCompile(`<Relationship[^>]*Target="([^"]+)"[^>]*Id="` + regexp.QuoteMeta(drawingRel[1]) + `"`)
		target = targetPattern.FindStringSubmatch(sheetRels)
	}
	if target == nil {
		t.Fatalf("%s has no drawing relationship for %s", sheet, drawingRel[1])
	}
	drawingPath := strings.TrimPrefix(target[1], "../")
	if !strings.HasPrefix(drawingPath, "xl/") {
		drawingPath = "xl/" + drawingPath
	}
	drawing := parts[drawingPath]
	anchorPattern := regexp.MustCompile(`<xdr:from>.*?<xdr:col>(\d+)</xdr:col>.*?</xdr:from>.*?<xdr:to>.*?<xdr:col>(\d+)</xdr:col>`)
	var anchors [][2]int
	for _, anchor := range anchorPattern.FindAllStringSubmatch(drawing, -1) {
		from, _ := strconv.Atoi(anchor[1])
		to, _ := strconv.Atoi(anchor[2])
		anchors = append(anchors, [2]int{from, to})
	}
	return anchors
}

func TestXLSXChartWidthsFitTheTableAndPrintSetup(t *testing.T) {
	cases := []struct {
		name        string
		snapshot    poreport.Report
		lastColumns map[string]int // zero-based last table column per charted sheet
		charts      map[string]int
	}{
		{
			name:     "current year",
			snapshot: currentYearReport(),
			// J for Periods/Categories/Forecast current-month table.
			lastColumns: map[string]int{"Periods": 9, "Categories": 9, "Forecast": 9},
			charts:      map[string]int{"Periods": 2, "Categories": 1, "Forecast": 1},
		},
		{
			name:        "day forecast ends at G",
			snapshot:    dayReport(),
			lastColumns: map[string]int{"Periods": 9, "Categories": 9, "Forecast": 6},
			charts:      map[string]int{"Periods": 2, "Categories": 1, "Forecast": 1},
		},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			raw := renderXLSXSnapshot(t, test.snapshot)
			parts := workbookParts(t, raw)
			for sheet, wantCharts := range test.charts {
				anchors := drawingAnchorColumns(t, parts, sheet)
				if len(anchors) != wantCharts {
					t.Fatalf("%s chart anchors = %v; want %d charts", sheet, anchors, wantCharts)
				}
				lastColumn := test.lastColumns[sheet]
				for _, anchor := range anchors {
					if anchor[0] != 0 {
						t.Errorf("%s chart starts at column %d; want column A", sheet, anchor[0])
					}
					if anchor[1] > lastColumn+1 {
						t.Errorf("%s chart ends at column %d; must not exceed table last column %d + 1",
							sheet, anchor[1], lastColumn)
					}
				}
			}
			book := openWorkbook(t, raw)
			for _, sheet := range []string{"Periods", "Categories", "Forecast"} {
				layout, err := book.GetPageLayout(sheet)
				if err != nil {
					t.Fatalf("GetPageLayout(%s): %v", sheet, err)
				}
				if layout.Orientation == nil || *layout.Orientation != "landscape" {
					t.Errorf("%s orientation = %v; want landscape", sheet, layout.Orientation)
				}
				if layout.FitToWidth == nil || *layout.FitToWidth != 1 {
					t.Errorf("%s FitToWidth = %v; want 1", sheet, layout.FitToWidth)
				}
				if layout.FitToHeight == nil || *layout.FitToHeight != 0 {
					t.Errorf("%s FitToHeight = %v; want 0", sheet, layout.FitToHeight)
				}
				props, err := book.GetSheetProps(sheet)
				if err != nil {
					t.Fatalf("GetSheetProps(%s): %v", sheet, err)
				}
				if props.FitToPage == nil || !*props.FitToPage {
					t.Errorf("%s FitToPage is not enabled", sheet)
				}
			}
		})
	}
}

// --- B3: chart types, axes and labels --------------------------------------

func TestXLSXChartsAreColumnsWithMoneyAxesAndPoMarginSeries(t *testing.T) {
	raw := renderXLSXSnapshot(t, currentYearReport())
	parts := workbookParts(t, raw)
	book := openWorkbook(t, raw)

	// No "Overall" wording anywhere in the workbook: cells or chart parts.
	for name, content := range parts {
		if strings.Contains(content, "Overall") {
			t.Errorf("workbook part %s contains the forbidden Overall wording", name)
		}
	}
	for _, sheet := range book.GetSheetList() {
		rows, err := book.GetRows(sheet)
		if err != nil {
			t.Fatalf("read %s: %v", sheet, err)
		}
		for index, row := range rows {
			for column, cell := range row {
				if strings.Contains(cell, "Overall") {
					t.Errorf("%s row %d col %d contains Overall: %q", sheet, index+1, column+1, cell)
				}
			}
		}
	}

	// Headers name PO margin % (the chart series name references these cells).
	if got := cellAt(rowWithLabel(t, book, "Periods", "Period"), 6); got != "PO margin %" {
		t.Errorf("Periods margin header = %q; want PO margin %%", got)
	}
	if got := cellAt(rowWithLabel(t, book, "Categories", "Code"), 7); got != "PO margin %" {
		t.Errorf("Categories margin header = %q; want PO margin %%", got)
	}
	if got := cellAt(rowWithLabel(t, book, "Forecast", "Period"), 6); got != "PO margin %" {
		t.Errorf("Forecast margin header = %q; want PO margin %%", got)
	}

	charts := chartParts(parts)
	if len(charts) == 0 {
		t.Fatal("workbook has no charts")
	}
	var periodMoney, periodMargin, category string
	for _, name := range charts {
		content := parts[name]
		if strings.Contains(content, `<barDir val="bar"`) {
			t.Errorf("chart %s is a horizontal bar chart; want a column chart", name)
		}
		if !strings.Contains(content, `<barDir val="col"`) && !strings.Contains(content, "<lineChart") {
			t.Errorf("chart %s is neither a column nor a line chart", name)
		}
		if !strings.Contains(content, `<orientation val="minMax"`) {
			t.Errorf("chart %s has no minMax orientation", name)
		}
		switch {
		case strings.Contains(content, "Periods!$L$"):
			periodMargin = content
		case strings.Contains(content, "Periods!"):
			periodMoney = content
		case strings.Contains(content, "Categories!"):
			category = content
		}
	}
	if periodMoney == "" {
		t.Fatalf("no Periods money chart in %v", charts)
	}
	if !strings.Contains(periodMoney, "Amount (IDR millions)") {
		t.Errorf("periods money chart y-axis title is not Amount (IDR millions)")
	}
	if !strings.Contains(periodMoney, "#,##0,,") {
		t.Errorf("periods money chart y-axis has no millions number format")
	}
	if !strings.Contains(periodMoney, "Periods!$C$4") || !strings.Contains(periodMoney, "Periods!$F$4") {
		t.Errorf("periods money chart does not name its series from the header cells")
	}
	if periodMargin == "" {
		t.Fatalf("no Periods margin chart in %v", charts)
	}
	if !strings.Contains(periodMargin, "Periods!$G$4") {
		t.Errorf("periods margin chart series name does not reference the PO margin %% header")
	}
	if !strings.Contains(periodMargin, "0.00%") {
		t.Errorf("periods margin chart axis has no percent format")
	}
	if category == "" {
		t.Fatalf("no Categories chart in %v", charts)
	}
	if !strings.Contains(category, `<barDir val="col"`) {
		t.Errorf("categories chart is not a column chart")
	}
	if !strings.Contains(category, "Amount (IDR)") {
		t.Errorf("categories chart y-axis title is not Amount (IDR)")
	}
	if !strings.Contains(category, "Categories!$B$") || !strings.Contains(category, "Categories!$D$") {
		t.Errorf("categories chart does not plot category label B against amount D")
	}
	if !strings.Contains(category, `<showVal val="1">`) {
		t.Errorf("categories chart has no data labels enabled")
	}
	if strings.Contains(category, "showVal val=\"1\"") && !strings.Contains(category, "Rp") {
		t.Errorf("categories chart data labels do not carry the currency number format")
	}
}

func TestXLSXChartAxisTickFontsAreReadableDarkGrey(t *testing.T) {
	raw := renderXLSXSnapshot(t, currentYearReport())
	parts := workbookParts(t, raw)
	charts := chartParts(parts)
	if len(charts) != 4 {
		t.Fatalf("charts = %d (%v); want four", len(charts), charts)
	}
	section := func(content, start, end string) string {
		begin := strings.Index(content, start)
		if begin < 0 {
			return ""
		}
		rest := content[begin:]
		finish := strings.Index(rest, end)
		if finish < 0 {
			return ""
		}
		return rest[:finish+len(end)]
	}
	for _, name := range charts {
		content := parts[name]
		for _, axis := range []struct{ open, close string }{
			{"<catAx>", "</catAx>"},
			{"<valAx>", "</valAx>"},
		} {
			block := section(content, axis.open, axis.close)
			if block == "" {
				t.Errorf("chart %s has no %s axis block", name, axis.open)
				continue
			}
			if !strings.Contains(block, `val="4B5563"`) {
				t.Errorf("chart %s %s tick labels are not dark grey #4B5563", name, axis.open)
			}
			if !strings.Contains(block, `sz="1000"`) {
				t.Errorf("chart %s %s tick labels are not 10pt", name, axis.open)
			}
		}
	}
}

func xmlBlock(content, open, close string) string {
	begin := strings.Index(content, open)
	if begin < 0 {
		return ""
	}
	rest := content[begin:]
	finish := strings.Index(rest, close)
	if finish < 0 {
		return ""
	}
	return rest[:finish+len(close)]
}

func axisNumberFormat(t *testing.T, chartContent, axis string) string {
	t.Helper()
	block := xmlBlock(chartContent, "<"+axis+">", "</"+axis+">")
	if block == "" {
		t.Fatalf("chart has no <%s> block", axis)
	}
	match := regexp.MustCompile(`<numFmt formatCode="([^"]*)"`).FindStringSubmatch(block)
	if match == nil {
		t.Fatalf("<%s> has no numFmt", axis)
	}
	return match[1]
}

func TestXLSXForecastChartUsesScaledMoneyAxis(t *testing.T) {
	raw := renderXLSXSnapshot(t, currentYearReport())
	parts := workbookParts(t, raw)
	var periodMoney, forecastChart string
	for _, name := range chartParts(parts) {
		content := parts[name]
		switch {
		case strings.Contains(content, "Forecast!"):
			forecastChart = content
		case strings.Contains(content, "Periods!") && strings.Contains(content, "Amount, costed, capital and margin by period"):
			periodMoney = content
		}
	}
	if periodMoney == "" || forecastChart == "" {
		t.Fatalf("missing period money or forecast chart")
	}
	periodFormat := axisNumberFormat(t, periodMoney, "valAx")
	forecastFormat := axisNumberFormat(t, forecastChart, "valAx")
	if periodFormat != forecastFormat {
		t.Errorf("forecast valAx numFmt = %q; want the Periods chart's %q", forecastFormat, periodFormat)
	}
	if !strings.Contains(periodFormat, "#,##0,,") {
		t.Errorf("period money valAx numFmt = %q; want the scaled millions format", periodFormat)
	}
	forecastAxis := xmlBlock(forecastChart, "<valAx>", "</valAx>")
	if !strings.Contains(forecastAxis, "Amount (IDR millions)") {
		t.Errorf("forecast valAx title is not Amount (IDR millions)")
	}

	// The same scale rule applies to other currencies: code in the title,
	// millions number format unchanged.
	for _, code := range []string{"USD", "EUR"} {
		snapshot := currentYearReport()
		snapshot.Filter.Currency = code
		otherParts := workbookParts(t, renderXLSXSnapshot(t, snapshot))
		for _, name := range chartParts(otherParts) {
			if !strings.Contains(otherParts[name], "Forecast!") {
				continue
			}
			axis := xmlBlock(otherParts[name], "<valAx>", "</valAx>")
			if !strings.Contains(axis, "Amount ("+code+" millions)") {
				t.Errorf("%s forecast valAx title = %q; want Amount (%s millions)", code, axis, code)
			}
			if got := axisNumberFormat(t, otherParts[name], "valAx"); got != periodFormat {
				t.Errorf("%s forecast valAx numFmt = %q; want %q", code, got, periodFormat)
			}
		}
	}
}

func TestXLSXUnknownMarginCell(t *testing.T) {
	raw := renderXLSXSnapshot(t, sampleReport())
	book := openWorkbook(t, raw)
	june := rowNumberWithFirstCell(t, book, "Periods", "Jun 2025")
	if got := rawCell(t, book, "Periods", june, 6); got != "-" {
		t.Errorf("June margin %% table cell = %q; want a dash", got)
	}
	// Hidden helper column L feeds the chart: an unknown margin must be blank
	// (no false zero).
	visible, err := book.GetColVisible("Periods", "L")
	if err != nil {
		t.Fatalf("GetColVisible Periods L: %v", err)
	}
	if visible {
		t.Errorf("Periods chart helper column L is visible")
	}
	if got := rawCell(t, book, "Periods", june, 11); got != "" {
		t.Errorf("June chart helper cell = %q; want blank for unknown margin", got)
	}
	january := rowNumberWithFirstCell(t, book, "Periods", "Jan 2025")
	if got := rawCell(t, book, "Periods", january, 11); got == "" {
		t.Errorf("January chart helper cell is blank; want the known margin")
	}
	unassigned := rowNumberWithLabel(t, book, "Categories", "UNASSIGNED")
	if got := rawCell(t, book, "Categories", unassigned, 7); got != "-" {
		t.Errorf("UNASSIGNED margin %% = %q; want a dash", got)
	}
}

// --- B4: forecast from CurrentProjection ------------------------------------

func cellAlignment(t *testing.T, workbook *excelize.File, sheet, cell string) *excelize.Alignment {
	t.Helper()
	styleID, err := workbook.GetCellStyle(sheet, cell)
	if err != nil {
		t.Fatalf("GetCellStyle(%s!%s): %v", sheet, cell, err)
	}
	style, err := workbook.GetStyle(styleID)
	if err != nil {
		t.Fatalf("GetStyle(%s!%s): %v", sheet, cell, err)
	}
	if style.Alignment == nil {
		return &excelize.Alignment{}
	}
	return style.Alignment
}

func TestXLSXForecastMetadataRowsCentreLabelsAndValues(t *testing.T) {
	book := openWorkbook(t, renderXLSXSnapshot(t, currentYearReport()))
	for _, label := range []string{"Mode", "Status", "Method", "Basis"} {
		row := rowNumberWithLabel(t, book, "Forecast", label)
		labelAlignment := cellAlignment(t, book, "Forecast", fmt.Sprintf("A%d", row))
		if labelAlignment.Vertical != "center" || labelAlignment.Horizontal != "left" {
			t.Errorf("Forecast %s label alignment = %+v; want left/centre", label, labelAlignment)
		}
		valueAlignment := cellAlignment(t, book, "Forecast", fmt.Sprintf("B%d", row))
		if valueAlignment.Vertical != "center" {
			t.Errorf("Forecast %s value vertical alignment = %q; want centre", label, valueAlignment.Vertical)
		}
		if !valueAlignment.WrapText || valueAlignment.Horizontal != "left" {
			t.Errorf("Forecast %s value alignment = %+v; want wrapped left-aligned", label, valueAlignment)
		}
	}
}

func TestXLSXForecastMonthModeUsesCurrentProjectionAndCurrentMonthBlock(t *testing.T) {
	snapshot := currentYearReport()
	// Give the retired monthly series a value that must never reach the sheet.
	snapshot.Projection.Monthly = poreport.ProjectionSeries{
		Status: poreport.ProjectionStatusAvailable,
		Method: poreport.MethodMonthly,
		Basis:  poreport.ProjectionBasis{AsOf: snapshot.AsOf},
		Buckets: []poreport.ProjectedBucket{{
			PeriodStart:     "2031-01-01",
			AmountLowMinor:  999_000_000,
			AmountBaseMinor: 999_000_000,
			AmountHighMinor: 999_000_000,
			CapitalMinor:    999_000_000,
			MarginMinor:     999_000_000,
			MarginBps:       fixtureRatio(1, 2),
		}},
	}
	raw := renderXLSXSnapshot(t, snapshot)
	book := openWorkbook(t, raw)

	if got := cellAt(rowWithLabel(t, book, "Forecast", "Status"), 1); got != "Available" {
		t.Errorf("forecast status = %q; want Available", got)
	}
	if got := cellAt(rowWithLabel(t, book, "Forecast", "Mode"), 1); !strings.Contains(got, "Month") || !strings.Contains(got, "month by month") {
		t.Errorf("forecast mode = %q; want month mode", got)
	}
	if got := cellAt(rowWithLabel(t, book, "Forecast", "Method"), 1); !strings.Contains(got, "Median of the complete months") {
		t.Errorf("forecast method = %q", got)
	}
	if got := cellAt(rowWithLabel(t, book, "Forecast", "Basis"), 1); !strings.Contains(got, "complete months") {
		t.Errorf("forecast basis = %q; want complete months wording", got)
	}
	header := rowWithLabel(t, book, "Forecast", "Period")
	for column, want := range []string{
		"Period", "Amount low", "Amount base", "Amount high", "Capital", "Margin", "PO margin %",
	} {
		if got := cellAt(header, column); got != want {
			t.Errorf("Forecast header column %d = %q, want %q", column, got, want)
		}
	}
	december := rowNumberWithFirstCell(t, book, "Forecast", "Dec 2026")
	assertNumber(t, "forecast low", numberAt(t, book, "Forecast", december, 1), 80_000_000)
	assertNumber(t, "forecast base", numberAt(t, book, "Forecast", december, 2), 100_000_000)
	assertNumber(t, "forecast high", numberAt(t, book, "Forecast", december, 3), 120_000_000)
	assertNumber(t, "forecast capital", numberAt(t, book, "Forecast", december, 4), 70_000_000)
	assertNumber(t, "forecast margin", numberAt(t, book, "Forecast", december, 5), 30_000_000)
	assertNumber(t, "forecast margin %", numberAt(t, book, "Forecast", december, 6), 0.4286)

	// No prose rows duplicate the table or embed money in a string.
	if row := findRowWithLabel(t, book, "Forecast", "Per future month"); row != nil {
		t.Errorf("Forecast kept the prose Per future month row: %v", row)
	}
	rows, err := book.GetRows("Forecast")
	if err != nil {
		t.Fatalf("read Forecast: %v", err)
	}
	for index, row := range rows {
		for column, cell := range row {
			if strings.Contains(cell, "999,000,000") || strings.Contains(cell, "2031-01-01") {
				t.Errorf("Forecast printed the retired Projection.Monthly series: %q", cell)
			}
			if strings.Contains(cell, "Rp") && strings.Contains(cell, "·") {
				t.Errorf("Forecast row %d column %d writes money inside prose: %q", index+1, column+1, cell)
			}
		}
	}

	// The current-month block is a real numeric table, not a prose row.
	if findRowWithLabel(t, book, "Forecast", "Current month (not charted; not part of any total)") == nil {
		t.Error("Forecast current-month block lost its section label")
	}
	monthToDateRow := rowNumberWithLabel(t, book, "Forecast", "Month to date")
	currentHeaderRow := monthToDateRow - 1
	currentHeaders := []string{
		"Current month", "PO count", "Amount", "Amount low", "Amount base", "Amount high",
		"Costed", "Capital", "Margin", "PO margin %",
	}
	for column, want := range currentHeaders {
		headerCell := fmt.Sprintf("%s%d", columnLetter(column), currentHeaderRow)
		if got := cellAt(rowWithLabel(t, book, "Forecast", "Current month"), column); got != want {
			t.Errorf("current-month header column %d = %q, want %q", column, got, want)
		}
		wantAlign := "right"
		if column == 0 {
			wantAlign = "left"
		}
		if got := cellHorizontalAlignment(t, book, "Forecast", headerCell); got != wantAlign {
			t.Errorf("current-month header %s alignment = %q; want %q", headerCell, got, wantAlign)
		}
	}
	remainderRow := rowNumberWithLabel(t, book, "Forecast", "Current month remainder")
	actual := snapshot.CurrentProjection.CurrentMonth.Actual
	remainder := snapshot.CurrentProjection.CurrentMonth.Remainder
	assertNumber(t, "month-to-date PO count", numberAt(t, book, "Forecast", monthToDateRow, 1), float64(actual.PoCount))
	assertNumber(t, "month-to-date amount", numberAt(t, book, "Forecast", monthToDateRow, 2), float64(actual.AmountMinor))
	for _, blankColumn := range []int{3, 4, 5} {
		if got := rawCell(t, book, "Forecast", monthToDateRow, blankColumn); got != "" {
			t.Errorf("month-to-date low/base/high column %d = %q; want blank", blankColumn+1, got)
		}
	}
	assertNumber(t, "month-to-date costed", numberAt(t, book, "Forecast", monthToDateRow, 6), float64(actual.CostedMinor))
	assertNumber(t, "month-to-date capital", numberAt(t, book, "Forecast", monthToDateRow, 7), float64(actual.CapitalMinor))
	assertNumber(t, "month-to-date margin", numberAt(t, book, "Forecast", monthToDateRow, 8), float64(actual.MarginMinor))
	assertNumber(t, "month-to-date margin %", numberAt(t, book, "Forecast", monthToDateRow, 9), float64(*actual.MarginBps)/10000)

	if got := rawCell(t, book, "Forecast", remainderRow, 1); got != "" {
		t.Errorf("current-month remainder PO count = %q; want blank", got)
	}
	if got := rawCell(t, book, "Forecast", remainderRow, 2); got != "" {
		t.Errorf("current-month remainder amount = %q; want blank in the actual Amount column", got)
	}
	assertNumber(t, "remainder low", numberAt(t, book, "Forecast", remainderRow, 3), float64(remainder.LowMinor))
	assertNumber(t, "remainder base", numberAt(t, book, "Forecast", remainderRow, 4), float64(remainder.BaseMinor))
	assertNumber(t, "remainder high", numberAt(t, book, "Forecast", remainderRow, 5), float64(remainder.HighMinor))
	if got := rawCell(t, book, "Forecast", remainderRow, 6); got != "" {
		t.Errorf("current-month remainder costed = %q; want blank", got)
	}
	assertNumber(t, "remainder capital", numberAt(t, book, "Forecast", remainderRow, 7), float64(remainder.CapitalMinor))
	assertNumber(t, "remainder margin", numberAt(t, book, "Forecast", remainderRow, 8), float64(remainder.MarginMinor))
	assertNumber(t, "remainder margin %", numberAt(t, book, "Forecast", remainderRow, 9), float64(*remainder.MarginBps)/10000)

	// Same number formats as the bucket table: money cells use the money
	// format, J the percent format, B the count format.
	moneyFormat := cellNumberFormat(t, book, "Forecast", fmt.Sprintf("B%d", december))
	percentFormat := cellNumberFormat(t, book, "Forecast", fmt.Sprintf("G%d", december))
	countFormat := cellNumberFormat(t, book, "Forecast", fmt.Sprintf("B%d", monthToDateRow))
	for _, column := range []int{2, 3, 4, 5, 6, 7, 8} {
		for _, row := range []int{monthToDateRow, remainderRow} {
			cell := fmt.Sprintf("%s%d", columnLetter(column), row)
			if got := cellNumberFormat(t, book, "Forecast", cell); got != moneyFormat {
				t.Errorf("current-month %s format = %q; want money format %q", cell, got, moneyFormat)
			}
		}
	}
	for _, row := range []int{monthToDateRow, remainderRow} {
		cell := fmt.Sprintf("J%d", row)
		if got := cellNumberFormat(t, book, "Forecast", cell); got != percentFormat {
			t.Errorf("current-month %s format = %q; want percent format %q", cell, got, percentFormat)
		}
	}
	if countFormat != `#,##0;(#,##0);"-"` {
		t.Errorf("current-month PO count format = %q; want count format", countFormat)
	}

	parts := workbookParts(t, raw)
	office := chartContentForSheet(t, parts, "Forecast")
	if len(office) != 1 {
		t.Fatalf("forecast charts = %d; want 1", len(office))
	}
	content := office[0]
	if !strings.Contains(content, "Forecast amount") {
		t.Errorf("forecast chart has no forecast title")
	}
	for _, column := range []string{"$B$", "$C$", "$D$"} {
		if !strings.Contains(content, "Forecast!"+column) {
			t.Errorf("forecast chart does not plot the %s bucket column", column)
		}
	}
	// Only the bucket row (9) is plotted: not the current-month table below.
	if !strings.Contains(content, "Forecast!$B$9:$B$9") || !strings.Contains(content, "Forecast!$C$9:$C$9") {
		t.Errorf("forecast chart does not plot only CurrentProjection.Buckets")
	}
	refPattern := regexp.MustCompile(`Forecast!\$[A-Z]+\$(\d+)`)
	for _, match := range refPattern.FindAllStringSubmatch(content, -1) {
		rowNumber, _ := strconv.Atoi(match[1])
		// Row 8 is the header cell a series is named from; the only plotted
		// data row is the bucket row.
		if rowNumber != 8 && rowNumber != december {
			t.Errorf("forecast chart references Forecast row %d, not only the bucket row %d", rowNumber, december)
		}
	}
	if strings.Contains(content, "Periods!") {
		t.Errorf("forecast chart plots actual rows from the Periods sheet")
	}
}

func TestXLSXForecastDayModeAndUnavailableModes(t *testing.T) {
	t.Run("day mode", func(t *testing.T) {
		raw := renderXLSXSnapshot(t, dayReport())
		book := openWorkbook(t, raw)
		if got := cellAt(rowWithLabel(t, book, "Forecast", "Mode"), 1); !strings.Contains(got, "Day") || !strings.Contains(got, "day by day") {
			t.Errorf("forecast mode = %q; want day mode", got)
		}
		if got := cellAt(rowWithLabel(t, book, "Forecast", "Status"), 1); got != "Available" {
			t.Errorf("day forecast status = %q; want Available", got)
		}
		if row := findRowWithLabel(t, book, "Forecast", "Per remaining day"); row != nil {
			t.Errorf("day forecast kept the prose Per remaining day row: %v", row)
		}
		dates := datedRows(t, book, "Forecast")
		if len(dates) != 11 || dates[0] != "2026-11-20" || dates[10] != "2026-11-30" {
			t.Errorf("day forecast rows = %v; want the 11 current-projection days", dates)
		}
		if row := findRowWithLabel(t, book, "Forecast", "Month to date"); row != nil {
			t.Errorf("day forecast printed a month-mode block: %v", row)
		}
	})

	t.Run("mode none", func(t *testing.T) {
		raw := renderXLSXSnapshot(t, sampleReport())
		book := openWorkbook(t, raw)
		if got := cellAt(rowWithLabel(t, book, "Forecast", "Status"), 1); got != "Unavailable" {
			t.Errorf("forecast status = %q; want Unavailable", got)
		}
		if got := cellAt(rowWithLabel(t, book, "Forecast", "Mode"), 1); !strings.Contains(got, "None") || !strings.Contains(got, "not the current month or year") {
			t.Errorf("forecast mode = %q; want none mode", got)
		}
		if got := cellAt(rowWithLabel(t, book, "Forecast", "Reason"), 1); !strings.Contains(got, "not the current month or year") {
			t.Errorf("forecast reason = %q", got)
		}
		if charts := chartContentForSheet(t, workbookParts(t, raw), "Forecast"); len(charts) != 0 {
			t.Errorf("mode-none forecast drew a chart")
		}
	})

	t.Run("absent", func(t *testing.T) {
		snapshot := currentYearReport()
		snapshot.CurrentProjection = poreport.CurrentProjection{}
		raw := renderXLSXSnapshot(t, snapshot)
		book := openWorkbook(t, raw)
		if got := cellAt(rowWithLabel(t, book, "Forecast", "Status"), 1); got != "Unavailable" {
			t.Errorf("absent forecast status = %q; want Unavailable", got)
		}
		if got := cellAt(rowWithLabel(t, book, "Forecast", "Reason"), 1); !strings.Contains(got, "No current-period projection is available") {
			t.Errorf("absent forecast reason = %q", got)
		}
		if charts := chartContentForSheet(t, workbookParts(t, raw), "Forecast"); len(charts) != 0 {
			t.Errorf("absent forecast drew a chart")
		}
	})

	t.Run("zero buckets remains available", func(t *testing.T) {
		snapshot := currentYearReport()
		snapshot.CurrentProjection.Buckets = nil
		raw := renderXLSXSnapshot(t, snapshot)
		book := openWorkbook(t, raw)
		if got := cellAt(rowWithLabel(t, book, "Forecast", "Status"), 1); got != "Available" {
			t.Errorf("zero-bucket forecast status = %q; want Available", got)
		}
		rows, err := book.GetRows("Forecast")
		if err != nil {
			t.Fatalf("read Forecast: %v", err)
		}
		if !sheetSays(rows, "No remaining months in the current period") {
			t.Errorf("zero-bucket forecast does not explain the empty bucket list: %v", rows)
		}
		if sheetSays(rows, "Unavailable") {
			t.Errorf("zero-bucket forecast is labelled Unavailable")
		}
		monthRow := rowNumberWithLabel(t, book, "Forecast", "Month to date")
		assertNumber(t, "zero-bucket month-to-date amount", numberAt(t, book, "Forecast", monthRow, 2), 100_000_000)
		if charts := chartContentForSheet(t, workbookParts(t, raw), "Forecast"); len(charts) != 0 {
			t.Errorf("zero-bucket forecast drew a chart")
		}
	})

	t.Run("unavailable reasons in plain words", func(t *testing.T) {
		reasons := []string{
			poreport.ReasonNoData,
			poreport.ReasonInsufficientDays,
			poreport.ReasonInsufficientMonths,
			poreport.ReasonIncompleteCostBasis,
			poreport.ReasonValueOutOfRange,
			poreport.ReasonNotCurrentPeriod,
			poreport.ReasonInvalidQuery,
		}
		for _, reason := range reasons {
			snapshot := currentYearReport()
			snapshot.CurrentProjection = unavailableCurrentProjection(
				poreport.ProjectionModeMonth, reason, poreport.MethodCurrentMonth,
				poreport.CurrentProjectionBasis{From: "2025-12-01", To: "2026-11-01", Units: 3, PoCount: 5, AsOf: snapshot.AsOf})
			book := openWorkbook(t, renderXLSXSnapshot(t, snapshot))
			if got := cellAt(rowWithLabel(t, book, "Forecast", "Reason"), 1); got != projectionReasonLabel(reason) {
				t.Errorf("reason %s label = %q, want %q", reason, got, projectionReasonLabel(reason))
			}
		}
	})
}

// --- B5/B6: styling, print, panes, autofilter, formulas ---------------------

func TestXLSXStylingPanesFiltersPrintAndDocProps(t *testing.T) {
	snapshot := currentYearReport()
	raw := renderXLSXSnapshot(t, snapshot)
	parts := workbookParts(t, raw)
	book := openWorkbook(t, raw)

	// Freeze panes: Periods/Categories row 4, Forecast row 8, Notes row 4,
	// Summary none.
	expectPanes := map[string]struct {
		topLeft string
		ySplit  int
	}{
		"Periods":    {"A4", 3},
		"Categories": {"A4", 3},
		"Forecast":   {"A8", 7},
		"Notes":      {"A4", 3},
	}
	for sheet, want := range expectPanes {
		panes, err := book.GetPanes(sheet)
		if err != nil {
			t.Fatalf("GetPanes(%s): %v", sheet, err)
		}
		if !panes.Freeze || panes.TopLeftCell != want.topLeft || panes.YSplit != want.ySplit {
			t.Errorf("%s panes = %+v; want freeze topLeft=%s ySplit=%d", sheet, panes, want.topLeft, want.ySplit)
		}
	}
	if panes, err := book.GetPanes("Summary"); err != nil {
		t.Fatalf("GetPanes(Summary): %v", err)
	} else if panes.Freeze {
		t.Errorf("Summary has freeze panes: %+v", panes)
	}

	// AutoFilter excludes the total row.
	// currentYearReport: Periods rows 5..15 (11 months), total row 16;
	// Categories rows 5..9, total row 10; Forecast bucket row 9.
	normalizeRef := func(value string) string { return strings.ReplaceAll(value, "$", "") }
	if got := normalizeRef(autoFilterRef(t, parts, "Periods")); got != "A4:J15" {
		t.Errorf("Periods autoFilter = %q; want A4:J15 (excludes the total row)", got)
	}
	if got := normalizeRef(autoFilterRef(t, parts, "Categories")); got != "A4:J9" {
		t.Errorf("Categories autoFilter = %q; want A4:J9 (excludes the total row)", got)
	}
	if got := normalizeRef(autoFilterRef(t, parts, "Forecast")); got != "A8:G9" {
		t.Errorf("Forecast autoFilter = %q; want A8:G9", got)
	}

	// Page setup: landscape fit-to-width, margins, print titles and print area.
	for _, sheet := range []string{"Periods", "Categories", "Forecast", "Notes", "Summary"} {
		layout, err := book.GetPageLayout(sheet)
		if err != nil {
			t.Fatalf("GetPageLayout(%s): %v", sheet, err)
		}
		if layout.Orientation == nil || *layout.Orientation != "landscape" {
			t.Errorf("%s orientation = %v; want landscape", sheet, layout.Orientation)
		}
		if layout.FitToWidth == nil || *layout.FitToWidth != 1 {
			t.Errorf("%s FitToWidth = %v; want 1", sheet, layout.FitToWidth)
		}
		if layout.FitToHeight == nil || *layout.FitToHeight != 0 {
			t.Errorf("%s FitToHeight = %v; want 0", sheet, layout.FitToHeight)
		}
		props, err := book.GetSheetProps(sheet)
		if err != nil {
			t.Fatalf("GetSheetProps(%s): %v", sheet, err)
		}
		if props.FitToPage == nil || !*props.FitToPage {
			t.Errorf("%s FitToPage is not enabled", sheet)
		}
		if props.TabColorRGB == nil || *props.TabColorRGB == "" {
			t.Errorf("%s has no tab colour", sheet)
		}
		footer, err := book.GetHeaderFooter(sheet)
		if err != nil || footer == nil || footer.OddFooter == "" {
			t.Errorf("%s has no print footer: %+v (%v)", sheet, footer, err)
		}
	}
	titles, areas := 0, 0
	for _, name := range book.GetDefinedName() {
		if name.Name == "_xlnm.Print_Titles" {
			titles++
		}
		if name.Name == "_xlnm.Print_Area" {
			areas++
		}
	}
	if titles == 0 {
		t.Error("workbook has no print titles defined name")
	}
	if areas == 0 {
		t.Error("workbook has no print area defined name")
	}

	// Document properties come from the snapshot's GeneratedAt, never a clock.
	docProps, err := book.GetDocProps()
	if err != nil {
		t.Fatalf("GetDocProps: %v", err)
	}
	if docProps.Title != "Purchase Order Performance Report" {
		t.Errorf("doc props title = %q", docProps.Title)
	}
	if docProps.Created != snapshot.GeneratedAt || docProps.Modified != snapshot.GeneratedAt {
		t.Errorf("doc props created/modified = %q/%q; want %q", docProps.Created, docProps.Modified, snapshot.GeneratedAt)
	}
	appProps, err := book.GetAppProps()
	if err != nil {
		t.Fatalf("GetAppProps: %v", err)
	}
	if appProps.Company != snapshot.Company.Name {
		t.Errorf("app props company = %q; want %q", appProps.Company, snapshot.Company.Name)
	}

	// Title/subtitle/section/header bands and wrapped note rows have heights.
	for _, sheet := range []string{"Summary", "Periods", "Categories", "Forecast", "Notes"} {
		height, err := book.GetRowHeight(sheet, 1)
		if err != nil {
			t.Fatalf("GetRowHeight(%s, 1): %v", sheet, err)
		}
		if height <= 15 {
			t.Errorf("%s title row height = %v; want a band taller than default", sheet, height)
		}
		merges, err := book.GetMergeCells(sheet)
		if err != nil {
			t.Fatalf("GetMergeCells(%s): %v", sheet, err)
		}
		if len(merges) == 0 {
			t.Errorf("%s has no merged title/subtitle/band cells", sheet)
		}
	}
	for _, sheet := range []string{"Periods", "Categories", "Forecast", "Notes"} {
		height, err := book.GetRowHeight(sheet, 2)
		if err != nil {
			t.Fatalf("GetRowHeight(%s, 2): %v", sheet, err)
		}
		if height < 28 {
			t.Errorf("%s subtitle row height = %v; want a wrapped note band", sheet, height)
		}
	}
	noteRows, err := book.GetRows("Notes")
	if err != nil {
		t.Fatalf("read Notes: %v", err)
	}
	noteRow := 0
	for index, row := range noteRows {
		if cellAt(row, 0) == "legacy_order_adjustment" {
			noteRow = index + 1
		}
	}
	if noteRow == 0 {
		t.Fatal("Notes sheet has no legacy_order_adjustment row")
	}
	noteHeight, err := book.GetRowHeight("Notes", noteRow)
	if err != nil {
		t.Fatalf("GetRowHeight(Notes, noteRow): %v", err)
	}
	if noteHeight < 30 || noteHeight > 45 {
		t.Errorf("wrapped note row height = %v; want 30..45", noteHeight)
	}

	// Alternating table rows use different fills, and every data cell has a
	// border. Styles are reused: a fixed small style table, not one per cell.
	first := rowNumberWithFirstCell(t, book, "Periods", "Jan 2026")
	second := first + 1
	styleA, err := book.GetCellStyle("Periods", fmt.Sprintf("A%d", first))
	if err != nil {
		t.Fatalf("style A: %v", err)
	}
	styleB, err := book.GetCellStyle("Periods", fmt.Sprintf("A%d", second))
	if err != nil {
		t.Fatalf("style B: %v", err)
	}
	if styleA == styleB {
		t.Errorf("adjacent Periods rows share style %d; want alternating fills", styleA)
	}
	recordA, err := book.GetStyle(styleA)
	if err != nil {
		t.Fatalf("GetStyle A: %v", err)
	}
	if recordA.Border == nil || len(recordA.Border) == 0 {
		t.Errorf("Periods data cell has no border")
	}
	stylesXML := parts["xl/styles.xml"]
	cellXfs := regexp.MustCompile(`<cellXfs count="(\d+)"`).FindStringSubmatch(stylesXML)
	if cellXfs == nil {
		t.Fatal("styles.xml has no cellXfs")
	}
	styleCount, _ := strconv.Atoi(cellXfs[1])
	if styleCount > 40 {
		t.Errorf("style table has %d cell formats; want a reusable small set", styleCount)
	}

	// Variance loses are red, ordinary money is not.
	varianceFormat := cellNumberFormat(t, book, "Summary",
		fmt.Sprintf("B%d", rowNumberWithLabel(t, book, "Summary", "Net realized amount")))
	if !strings.Contains(varianceFormat, "[Red]") {
		t.Errorf("variance money format = %q; want red negatives", varianceFormat)
	}
	amountFormat := cellNumberFormat(t, book, "Summary",
		fmt.Sprintf("B%d", rowNumberWithLabel(t, book, "Summary", "PO amount")))
	if strings.Contains(amountFormat, "[Red]") {
		t.Errorf("ordinary money format = %q; want no red", amountFormat)
	}

	// Charts sit below their tables (anchored at column A, past the table).
	drawingRows := regexp.MustCompile(`<xdr:from><xdr:col>(\d+)</xdr:col>.*?<xdr:row>(\d+)</xdr:row>`)
	for name, content := range parts {
		if !strings.HasPrefix(name, "xl/drawings/drawing") || !strings.HasSuffix(name, ".xml") {
			continue
		}
		for _, match := range drawingRows.FindAllStringSubmatch(content, -1) {
			col, _ := strconv.Atoi(match[1])
			row, _ := strconv.Atoi(match[2])
			if col != 0 {
				t.Errorf("%s anchors a chart at column index %d; want column A below the table", name, col)
			}
			if row < 8 {
				t.Errorf("%s anchors a chart at row index %d; want below the table header", name, row)
			}
		}
	}

	// No formulas, no cached errors.
	for name, content := range parts {
		if strings.HasPrefix(name, "xl/worksheets/") && strings.Contains(content, "<f>") {
			t.Errorf("worksheet %s carries a formula; the workbook is value-only", name)
		}
		for _, marker := range []string{"#REF!", "#VALUE!", "#DIV/0!"} {
			if strings.Contains(content, marker) {
				t.Errorf("workbook part %s contains %s", name, marker)
			}
		}
	}
}

func TestXLSX31RowWorkbookWithFourChartsIsFastAndSmall(t *testing.T) {
	snapshot := longReport(31)
	// Make the current projection available so the workbook carries four charts:
	// periods money, periods margin, categories, forecast.
	snapshot.AsOf = "2026-12-31"
	snapshot.CurrentProjection = poreport.CurrentProjection{
		Mode:   poreport.ProjectionModeMonth,
		Status: poreport.ProjectionStatusAvailable,
		Method: poreport.MethodCurrentMonth,
		Basis: poreport.CurrentProjectionBasis{
			From: "2024-01-01", To: "2026-12-01", Units: 11, PoCount: 22, AsOf: "2026-12-31",
		},
		Buckets: []poreport.ProjectedBucket{{
			PeriodStart:     "2026-12-01",
			AmountLowMinor:  80_000_000,
			AmountBaseMinor: 100_000_000,
			AmountHighMinor: 120_000_000,
			CapitalMinor:    70_000_000,
			MarginMinor:     30_000_000,
			MarginBps:       fixtureRatio(30_000_000, 70_000_000),
			SampleSize:      11,
			Source:          poreport.SourceTrailingCompleteMonths,
		}},
	}
	if err := ValidateSnapshot(snapshot); err != nil {
		t.Fatalf("31-row fixture no longer validates: %v", err)
	}
	start := time.Now()
	raw, err := RenderXLSX(ExportDocument{Legacy: &snapshot})
	elapsed := time.Since(start)
	if err != nil {
		t.Fatalf("RenderXLSX(31 rows): %v", err)
	}
	t.Logf("31-row workbook with 4 charts: %d bytes in %s", len(raw), elapsed)
	if elapsed >= time.Second {
		t.Errorf("31-row workbook took %s; want < 1s", elapsed)
	}
	if len(raw) >= 1_000_000 {
		t.Errorf("31-row workbook is %d bytes; want < 1MB", len(raw))
	}
	parts := workbookParts(t, raw)
	if charts := chartParts(parts); len(charts) != 4 {
		t.Fatalf("31-row workbook has %d charts (%v); want 4", len(charts), charts)
	}
	if dates := datedRows(t, openWorkbook(t, raw), "Periods"); len(dates) != 31 {
		t.Errorf("31-row workbook printed %d period rows; want 31", len(dates))
	}
}

// --- B4: realistic sample workbook artifact --------------------------------

// fourCategoryYearReport is a realistic current-year-November fixture with the
// four business categories, available month-mode projection and a stacked
// current-month actual/remainder.
func fourCategoryYearReport() poreport.Report {
	snapshot := currentYearReport()
	base := make([]poreport.Metrics, 0, 12)
	for month := 1; month <= 12; month++ {
		metrics := poreport.Metrics{}
		if month <= 11 {
			metrics = poreport.Metrics{
				PoCount:       2,
				AmountMinor:   100_000_000,
				CostedMinor:   90_000_000,
				UncostedMinor: 10_000_000,
				CapitalMinor:  70_000_000,
				MarginMinor:   20_000_000,
			}
		}
		base = append(base, metrics)
	}
	weights := []int64{45, 25, 20, 10}
	capitalWeights := []int64{40, 30, 20, 10}
	grid := make([][]fixtureCell, len(base))
	for index, metrics := range base {
		amount := distribute(metrics.AmountMinor, weights)
		uncosted := distribute(metrics.UncostedMinor, weights)
		capital := distribute(metrics.CapitalMinor, capitalWeights)
		cells := make([]fixtureCell, len(weights))
		for category := range weights {
			costed := amount[category] - uncosted[category]
			cells[category] = fixtureCell{
				amount: amount[category], costed: costed, uncosted: uncosted[category],
				capital: capital[category], margin: costed - capital[category],
			}
		}
		grid[index] = cells
	}
	codes := fixtureCategoryCodes[:4]
	labels := fixtureCategoryLabels[:4]
	periods := make([]poreport.Period, 0, len(base))
	for index, metrics := range base {
		periods = append(periods, poreport.Period{
			PeriodStart: monthStart(2026, time.Month(index+1)),
			InProgress:  index == 10,
			Metrics:     fixtureMetrics(metrics.PoCount, grid[index]),
		})
	}
	snapshot.Periods = periods
	counts := []int64{8, 6, 4, 4}
	categories := make([]poreport.Category, 0, len(codes))
	for category, code := range codes {
		cells := make([]fixtureCell, 0, len(grid))
		for _, row := range grid {
			cells = append(cells, row[category])
		}
		categories = append(categories, poreport.Category{
			BusinessCategory: code,
			Label:            labels[category],
			Metrics:          fixtureMetrics(counts[category], cells),
		})
	}
	snapshot.Categories = categories
	series := make([]poreport.CategorySeries, 0, len(codes))
	for category, code := range codes {
		points := make([]*int64, 0, len(grid))
		for _, row := range grid {
			points = append(points, fixtureRatio(row[category].margin, row[category].capital))
		}
		series = append(series, poreport.CategorySeries{BusinessCategory: code, MarginBps: points})
	}
	snapshot.CategorySeries = series
	totalCells := make([]fixtureCell, 0, len(grid)*len(codes))
	for _, row := range grid {
		totalCells = append(totalCells, row...)
	}
	snapshot.Totals = fixtureMetrics(22, totalCells)
	snapshot.CurrentProjection.CurrentMonth = &poreport.CurrentMonthProjection{
		Actual: periods[10].Metrics,
		Remainder: poreport.CurrentProjectionRemainder{
			LowMinor: 44_000_000, BaseMinor: 55_000_000, HighMinor: 66_000_000,
			CapitalMinor: 44_000_000, MarginMinor: 11_000_000,
			MarginBps:  fixtureRatio(11_000_000, 44_000_000),
			SampleSize: 19, Source: poreport.SourceElapsedDays,
		},
	}
	return snapshot
}

func TestWriteSampleReportWorkbook(t *testing.T) {
	path := os.Getenv("VERA_WRITE_SAMPLE_XLSX")
	if path == "" {
		t.Skip("set VERA_WRITE_SAMPLE_XLSX=/path/sample-report.xlsx to write the sample workbook")
	}
	snapshot := fourCategoryYearReport()
	if err := ValidateSnapshot(snapshot); err != nil {
		t.Fatalf("sample fixture does not validate: %v", err)
	}
	raw, err := RenderXLSX(ExportDocument{Legacy: &snapshot})
	if err != nil {
		t.Fatalf("RenderXLSX(sample): %v", err)
	}
	if err := os.WriteFile(path, raw, 0o644); err != nil {
		t.Fatalf("write sample workbook: %v", err)
	}
	t.Logf("wrote %s (%d bytes)", path, len(raw))
}
