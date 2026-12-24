package report

import (
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/xuri/excelize/v2"

	"vera-app/backend/currency"
	"vera-app/backend/poreport"
)

// Issue #683: the Excel export of one purchase-order report document.
//
// RenderXLSX accepts exactly the two export payloads the PDF accepts and prints
// the same document: the overview owns the Summary, Forecast and Notes sheets,
// while the Periods and Categories sheets follow the view's own period scope
// and categories exactly as the PDF's selected sections do. It makes no network
// call, reads no clock and computes no report figure: every number in the
// workbook is a frozen server value. The workbook carries no formulas at all,
// because a spreadsheet that recalculated a server figure could disagree with
// the signed report it was exported from.

// The workbook's fixed sheet vocabulary. The order is the reading order: the
// answer first, then the evidence, then the disclosures.
const (
	xlsxSummarySheet    = "Summary"
	xlsxPeriodsSheet    = "Periods"
	xlsxCategoriesSheet = "Categories"
	xlsxForecastSheet   = "Forecast"
	xlsxNotesSheet      = "Notes"
)

// RenderXLSX renders the export document as an .xlsx workbook.
func RenderXLSX(document ExportDocument) ([]byte, error) {
	var (
		overview poreport.Report
		resolved *resolvedView
	)
	switch {
	case document.Legacy != nil:
		if err := ValidateSnapshot(*document.Legacy); err != nil {
			return nil, err
		}
		overview = *document.Legacy
	case document.View != nil:
		if err := ValidateView(*document.View); err != nil {
			return nil, err
		}
		// The same resolver the PDF prints through: the Periods and Categories
		// sheets must show the view's selection, not the overview's full range.
		view, err := resolveView(*document.View)
		if err != nil {
			return nil, err
		}
		resolved = &view
		overview = view.Overview
	default:
		return nil, fmt.Errorf("purchase order report export has no document")
	}

	book, err := newReportWorkbook(overview)
	if err != nil {
		return nil, err
	}
	if err := book.render(overview, resolved); err != nil {
		return nil, err
	}
	raw, err := book.file.WriteToBuffer()
	if err != nil {
		return nil, fmt.Errorf("write purchase order report workbook: %w", err)
	}
	return raw.Bytes(), nil
}

// workbookStyles is the fixed, reusable style table. Every cell references one
// of these few formats; no per-cell style is ever created, so the workbook's
// style part stays small however many rows a report carries.
type workbookStyles struct {
	title            int
	subtitle         int
	section          int
	headerText       int
	headerTextIndent int
	headerNumber     int
	label            int
	strong           int
	text             int
	textIndent       int
	textAlt          int
	textAltIndent    int
	meta             int
	wrapped          int
	wrapAlt          int
	money            int
	moneyAlt         int
	percent          int
	percentAlt       int
	count            int
	countAlt         int
	variance         int
	totalText        int
	totalMoney       int
	totalPct         int
	totalCount       int
}

type reportWorkbook struct {
	file        *excelize.File
	info        currency.Info
	styles      workbookStyles
	moneyFmt    string
	varianceFmt string
	percentFmt  string
	countFmt    string
	// maxWidth records the longest display text written per sheet column, so
	// table columns are content-fitted instead of a fixed sparse gulf.
	maxWidth map[string]map[int]int
	// indentColumns marks text columns whose left neighbour is numeric; their
	// cells are indented and their fitted width gains two characters.
	indentColumns map[string]map[int]bool
}

// Minimum and maximum content-fitted column width. Width is the longest
// display string in the column plus three characters, clamped into this band.
// An indented text column after a numeric column adds two more characters.
const (
	xlsxMinColumnWidth = 10
	xlsxMaxColumnWidth = 30
	xlsxColumnPadding  = 3
	xlsxIndentPadding  = 2
)

// Chart pixel sizing: each table column contributes 7px per fitted width unit
// plus 5px, clamped to a readable band, so every chart sits within the table it
// describes and never runs past the printed page's used columns.
const (
	xlsxChartMinWidth      = 480
	xlsxChartMaxWidth      = 900
	xlsxChartColumnFactor  = 7
	xlsxChartColumnPadding = 5
)

func newReportWorkbook(snapshot poreport.Report) (*reportWorkbook, error) {
	info, ok := currency.Lookup(snapshot.Filter.Currency)
	if !ok {
		return nil, fmt.Errorf("purchase order report workbook: currency %q is not in the supported catalogue",
			snapshot.Filter.Currency)
	}
	file := excelize.NewFile()
	book := &reportWorkbook{
		file:          file,
		info:          info,
		moneyFmt:      moneyNumberFormat(info),
		varianceFmt:   varianceMoneyNumberFormat(info),
		percentFmt:    "0.00%;(0.00%);\"-\"",
		countFmt:      "#,##0;(#,##0);\"-\"",
		maxWidth:      map[string]map[int]int{},
		indentColumns: map[string]map[int]bool{},
	}
	if err := file.SetSheetName("Sheet1", xlsxSummarySheet); err != nil {
		return nil, fmt.Errorf("name the summary sheet: %w", err)
	}
	for _, name := range []string{xlsxPeriodsSheet, xlsxCategoriesSheet, xlsxForecastSheet, xlsxNotesSheet} {
		if _, err := file.NewSheet(name); err != nil {
			return nil, fmt.Errorf("create the %s sheet: %w", name, err)
		}
	}
	// Document properties use the snapshot's own generation time; the renderer
	// never reads the clock, so re-rendering one snapshot is byte-stable.
	if snapshot.GeneratedAt != "" {
		if err := file.SetDocProps(&excelize.DocProperties{
			Title:          "Purchase Order Performance Report",
			Subject:        "Internal purchase order report",
			Creator:        "vera report engine",
			LastModifiedBy: "vera report engine",
			Description:    "Internal report: not a customer quotation. PPN is excluded from every figure.",
			Created:        snapshot.GeneratedAt,
			Modified:       snapshot.GeneratedAt,
		}); err != nil {
			return nil, fmt.Errorf("set workbook properties: %w", err)
		}
	}
	if err := file.SetAppProps(&excelize.AppProperties{
		Application: "Vera",
		Company:     snapshot.Company.Name,
	}); err != nil {
		return nil, fmt.Errorf("set workbook app properties: %w", err)
	}
	styles, err := book.newStyles()
	if err != nil {
		return nil, err
	}
	book.styles = styles
	if err := book.setWidths(); err != nil {
		return nil, err
	}
	return book, nil
}

// moneyNumberFormat is the workbook's currency format: the currency's own
// symbol and ISO exponent, grouping, parentheses for a loss and a dash for
// zero. The stored format code uses the invariant "," and "." placeholders;
// Excel localizes the displayed separators itself.
func moneyNumberFormat(info currency.Info) string {
	digits := "#,##0"
	if info.Exponent > 0 {
		digits += "." + strings.Repeat("0", info.Exponent)
	}
	prefix, suffix := currency.Affixes(info.Code)
	quote := func(value string) string {
		if value == "" {
			return ""
		}
		return `"` + strings.ReplaceAll(value, `"`, `""`) + `"`
	}
	positive := quote(prefix) + digits + quote(suffix)
	return positive + ";(" + positive + ");\"-\""
}

// varianceMoneyNumberFormat is the ordinary money format with negatives in
// red and a true minus (U+2212) before the symbol, the sign the Reports screen
// and PDF print for a loss. Only variance rows use it; ordinary amounts keep
// the plain parentheses.
func varianceMoneyNumberFormat(info currency.Info) string {
	digits := "#,##0"
	if info.Exponent > 0 {
		digits += "." + strings.Repeat("0", info.Exponent)
	}
	prefix, suffix := currency.Affixes(info.Code)
	quote := func(value string) string {
		if value == "" {
			return ""
		}
		return `"` + strings.ReplaceAll(value, `"`, `""`) + `"`
	}
	positive := quote(prefix) + digits + quote(suffix)
	return positive + ";[Red]\"" + trueMinus + "\"" + positive + ";\"-\""
}

func (b *reportWorkbook) newStyles() (workbookStyles, error) {
	style := func(font *excelize.Font, numFmt string, fill *excelize.Fill, border []excelize.Border, alignment *excelize.Alignment) (int, error) {
		value := &excelize.Style{Font: font, Border: border, Alignment: alignment}
		if numFmt != "" {
			value.CustomNumFmt = &numFmt
		}
		if fill != nil {
			value.Fill = *fill
		}
		return b.file.NewStyle(value)
	}
	base := func(bold bool, size float64, color string) *excelize.Font {
		return &excelize.Font{Family: "Arial", Size: size, Bold: bold, Color: color}
	}
	sectionFill := &excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{"1F2937"}}
	headerFill := &excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{"F3F4F6"}}
	altFill := &excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{"F9FAFB"}}
	totalFill := &excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{"E5E7EB"}}
	headerBorder := []excelize.Border{{Type: "bottom", Color: "9CA3AF", Style: 1}}
	rowBorder := []excelize.Border{{Type: "bottom", Color: "D1D5DB", Style: 1}}
	totalBorder := []excelize.Border{{Type: "top", Color: "9CA3AF", Style: 1}}
	left := &excelize.Alignment{Horizontal: "left", Vertical: "center"}
	right := &excelize.Alignment{Horizontal: "right", Vertical: "center"}
	wrapLeft := &excelize.Alignment{Horizontal: "left", WrapText: true, Vertical: "center"}
	wrapTopLeft := &excelize.Alignment{Horizontal: "left", WrapText: true, Vertical: "top"}

	var styles workbookStyles
	var err error
	if styles.title, err = style(base(true, 14, "111827"), "", nil, nil, left); err != nil {
		return styles, err
	}
	if styles.subtitle, err = style(&excelize.Font{Family: "Arial", Size: 9, Italic: true, Color: "6B7280"}, "", nil, nil, wrapLeft); err != nil {
		return styles, err
	}
	if styles.section, err = style(base(true, 10, "FFFFFF"), "", sectionFill, nil, left); err != nil {
		return styles, err
	}
	if styles.headerText, err = style(base(true, 10, "111827"), "", headerFill, headerBorder, wrapLeft); err != nil {
		return styles, err
	}
	if styles.headerTextIndent, err = style(base(true, 10, "111827"), "", headerFill, headerBorder,
		&excelize.Alignment{Horizontal: "left", Indent: 1, WrapText: true, Vertical: "center"}); err != nil {
		return styles, err
	}
	if styles.headerNumber, err = style(base(true, 10, "111827"), "", headerFill, headerBorder, &excelize.Alignment{Horizontal: "right", WrapText: true, Vertical: "center"}); err != nil {
		return styles, err
	}
	if styles.label, err = style(base(false, 10, "374151"), "", nil, nil, left); err != nil {
		return styles, err
	}
	if styles.strong, err = style(base(true, 10, "111827"), "", nil, nil, left); err != nil {
		return styles, err
	}
	if styles.text, err = style(base(false, 10, "111827"), "", nil, rowBorder, left); err != nil {
		return styles, err
	}
	if styles.textIndent, err = style(base(false, 10, "111827"), "", nil, rowBorder,
		&excelize.Alignment{Horizontal: "left", Indent: 1, Vertical: "center"}); err != nil {
		return styles, err
	}
	if styles.textAlt, err = style(base(false, 10, "111827"), "", altFill, rowBorder, left); err != nil {
		return styles, err
	}
	if styles.textAltIndent, err = style(base(false, 10, "111827"), "", altFill, rowBorder,
		&excelize.Alignment{Horizontal: "left", Indent: 1, Vertical: "center"}); err != nil {
		return styles, err
	}
	if styles.meta, err = style(base(false, 10, "111827"), "", nil, rowBorder, wrapLeft); err != nil {
		return styles, err
	}
	if styles.wrapped, err = style(base(false, 10, "111827"), "", nil, rowBorder, wrapTopLeft); err != nil {
		return styles, err
	}
	if styles.wrapAlt, err = style(base(false, 10, "111827"), "", altFill, rowBorder, wrapTopLeft); err != nil {
		return styles, err
	}
	if styles.money, err = style(base(false, 10, "111827"), b.moneyFmt, nil, rowBorder, right); err != nil {
		return styles, err
	}
	if styles.moneyAlt, err = style(base(false, 10, "111827"), b.moneyFmt, altFill, rowBorder, right); err != nil {
		return styles, err
	}
	if styles.percent, err = style(base(false, 10, "111827"), b.percentFmt, nil, rowBorder, right); err != nil {
		return styles, err
	}
	if styles.percentAlt, err = style(base(false, 10, "111827"), b.percentFmt, altFill, rowBorder, right); err != nil {
		return styles, err
	}
	if styles.count, err = style(base(false, 10, "111827"), b.countFmt, nil, rowBorder, right); err != nil {
		return styles, err
	}
	if styles.countAlt, err = style(base(false, 10, "111827"), b.countFmt, altFill, rowBorder, right); err != nil {
		return styles, err
	}
	if styles.variance, err = style(base(false, 10, "111827"), b.varianceFmt, nil, rowBorder, right); err != nil {
		return styles, err
	}
	if styles.totalText, err = style(base(true, 10, "111827"), "", totalFill, totalBorder, left); err != nil {
		return styles, err
	}
	if styles.totalMoney, err = style(base(true, 10, "111827"), b.moneyFmt, totalFill, totalBorder, right); err != nil {
		return styles, err
	}
	if styles.totalPct, err = style(base(true, 10, "111827"), b.percentFmt, totalFill, totalBorder, right); err != nil {
		return styles, err
	}
	if styles.totalCount, err = style(base(true, 10, "111827"), b.countFmt, totalFill, totalBorder, right); err != nil {
		return styles, err
	}
	return styles, nil
}

func (b *reportWorkbook) setWidths() error {
	// Summary and Notes B are prose panels with fixed comfortable widths; every
	// table column is content-fitted by fitColumns after its sheet is written.
	widths := []struct {
		sheet, column string
		width         float64
	}{
		{xlsxSummarySheet, "A", 38},
		{xlsxSummarySheet, "B", 46},
		{xlsxNotesSheet, "B", 110},
		{xlsxPeriodsSheet, "L", 12},
	}
	for _, item := range widths {
		if err := b.file.SetColWidth(item.sheet, item.column, item.column, item.width); err != nil {
			return fmt.Errorf("size the %s sheet: %w", item.sheet, err)
		}
	}
	// The hidden helper column feeds the margin chart so an unknown margin can
	// be blank there while the table still prints its dash.
	if err := b.file.SetColVisible(xlsxPeriodsSheet, "L", false); err != nil {
		return fmt.Errorf("hide the period chart helper column: %w", err)
	}
	return nil
}

// noteColumn records one written display string for content-fitted width.
func (b *reportWorkbook) noteColumn(sheet string, column int, display string) {
	length := utf8.RuneCountInString(display)
	if length == 0 {
		return
	}
	columns := b.maxWidth[sheet]
	if columns == nil {
		columns = map[int]int{}
		b.maxWidth[sheet] = columns
	}
	if length > columns[column] {
		columns[column] = length
	}
}

// noteColumnIndent marks a text column that immediately follows a numeric
// column: its header/data cells get horizontal indent 1 and its fitted width
// gains two characters of separation.
func (b *reportWorkbook) noteColumnIndent(sheet string, column int) {
	columns := b.indentColumns[sheet]
	if columns == nil {
		columns = map[int]bool{}
		b.indentColumns[sheet] = columns
	}
	columns[column] = true
}

// indentedTextColumns derives the text columns whose left neighbour is numeric.
func indentedTextColumns(numeric []bool) []bool {
	indents := make([]bool, len(numeric))
	for index := 1; index < len(numeric); index++ {
		if !numeric[index] && numeric[index-1] {
			indents[index] = true
		}
	}
	return indents
}

// columnWidth is the content-fitted width of one tracked column: longest
// display string (header, rows and total) + 3, plus 2 for an indented text
// column after a numeric one, clamped to 10..30.
func (b *reportWorkbook) columnWidth(sheet string, column int) float64 {
	width := float64(b.maxWidth[sheet][column] + xlsxColumnPadding)
	if b.indentColumns[sheet][column] {
		width += xlsxIndentPadding
	}
	if width < xlsxMinColumnWidth {
		width = xlsxMinColumnWidth
	}
	if width > xlsxMaxColumnWidth {
		width = xlsxMaxColumnWidth
	}
	return width
}

// fitColumns applies the content-fitted width rule to every tracked column.
func (b *reportWorkbook) fitColumns(sheet string) error {
	for column := range b.maxWidth[sheet] {
		letter := columnLetter(column)
		if err := b.file.SetColWidth(sheet, letter, letter, b.columnWidth(sheet, column)); err != nil {
			return fmt.Errorf("size %s column %s: %w", sheet, letter, err)
		}
	}
	return nil
}

// tableChartWidth converts the fitted widths of columns A..lastColumn into a
// chart pixel width, clamped to [480, 900]. It is derived from the same fitted
// widths the sheet uses, so the chart never extends past its table.
func (b *reportWorkbook) tableChartWidth(sheet string, lastColumn int) uint {
	pixels := 0.0
	for column := 0; column <= lastColumn; column++ {
		pixels += b.columnWidth(sheet, column)*xlsxChartColumnFactor + xlsxChartColumnPadding
	}
	width := int(pixels + 0.5)
	if width < xlsxChartMinWidth {
		width = xlsxChartMinWidth
	}
	if width > xlsxChartMaxWidth {
		width = xlsxChartMaxWidth
	}
	return uint(width)
}

// moneyDisplay is the string the workbook's money format shows for a minor
// amount: parentheses for a loss, the currency's own affixes for a gain, and a
// dash for zero.
func (b *reportWorkbook) moneyDisplay(minor int64) string {
	if minor == 0 {
		return "-"
	}
	if minor < 0 {
		return "(" + formatMoney(b.info.Code, -minor) + ")"
	}
	return formatMoney(b.info.Code, minor)
}

func percentDisplay(bps *int64) string {
	if bps == nil {
		return "-"
	}
	if *bps < 0 {
		return "(" + formatPct(intPtr(-*bps)) + ")"
	}
	return formatPct(bps)
}

func countDisplay(count int64) string {
	if count == 0 {
		return "-"
	}
	if count < 0 {
		return "(" + formatCount(-count) + ")"
	}
	return formatCount(count)
}

func intPtr(value int64) *int64 { return &value }

func (b *reportWorkbook) render(overview poreport.Report, resolved *resolvedView) error {
	if err := b.renderSummary(overview); err != nil {
		return err
	}
	if err := b.renderPeriods(newPeriodSection(overview, resolved)); err != nil {
		return err
	}
	if err := b.renderCategories(newCategorySection(overview, resolved)); err != nil {
		return err
	}
	if err := b.renderForecast(overview); err != nil {
		return err
	}
	if err := b.renderNotes(overview); err != nil {
		return err
	}
	summary, err := b.file.GetSheetIndex(xlsxSummarySheet)
	if err != nil {
		return fmt.Errorf("read the summary sheet index: %w", err)
	}
	b.file.SetActiveSheet(summary)
	return nil
}

func (b *reportWorkbook) set(sheet, cell string, value any, style int) error {
	if err := b.file.SetCellValue(sheet, cell, value); err != nil {
		return fmt.Errorf("write %s!%s: %w", sheet, cell, err)
	}
	if err := b.file.SetCellStyle(sheet, cell, cell, style); err != nil {
		return fmt.Errorf("style %s!%s: %w", sheet, cell, err)
	}
	return nil
}

// setTracked writes a cell and records the display string its format shows so
// the column width covers the longest actually written value.
func (b *reportWorkbook) setTracked(sheet string, column int, cell string, value any, style int, display string) error {
	if err := b.set(sheet, cell, value, style); err != nil {
		return err
	}
	b.noteColumn(sheet, column, display)
	return nil
}

func (b *reportWorkbook) setTrackedPercent(sheet string, column int, cell string, bps *int64, textStyle, percentStyle int) error {
	if bps == nil {
		if err := b.set(sheet, cell, "-", textStyle); err != nil {
			return err
		}
	} else if err := b.set(sheet, cell, float64(*bps)/10000, percentStyle); err != nil {
		return err
	}
	b.noteColumn(sheet, column, percentDisplay(bps))
	return nil
}

// writeHeaderRow writes one header band whose alignment matches each column's
// data alignment: text headers left, numeric/money/percent headers right.
func (b *reportWorkbook) writeHeaderRow(sheet string, row int, headers []string, numeric []bool) error {
	indents := indentedTextColumns(numeric)
	for index, header := range headers {
		style := b.styles.headerText
		if index < len(numeric) && numeric[index] {
			style = b.styles.headerNumber
		} else if index < len(indents) && indents[index] {
			style = b.styles.headerTextIndent
			b.noteColumnIndent(sheet, index)
		}
		if err := b.set(sheet, fmt.Sprintf("%s%d", columnLetter(index), row), header, style); err != nil {
			return err
		}
		b.noteColumn(sheet, index, header)
	}
	return nil
}

// titleBand writes the shared title/subtitle rows every sheet carries.
func (b *reportWorkbook) titleBand(sheet, title, subtitle, endColumn string, subtitleHeight float64) error {
	if err := b.set(sheet, "A1", title, b.styles.title); err != nil {
		return err
	}
	if err := b.mergeRow(sheet, 1, "A", endColumn); err != nil {
		return err
	}
	if err := b.file.SetRowHeight(sheet, 1, 24); err != nil {
		return fmt.Errorf("size the %s title row: %w", sheet, err)
	}
	if err := b.set(sheet, "A2", subtitle, b.styles.subtitle); err != nil {
		return err
	}
	if err := b.mergeRow(sheet, 2, "A", endColumn); err != nil {
		return err
	}
	if err := b.file.SetRowHeight(sheet, 2, subtitleHeight); err != nil {
		return fmt.Errorf("size the %s subtitle row: %w", sheet, err)
	}
	return nil
}

func (b *reportWorkbook) mergeRow(sheet string, row int, startColumn, endColumn string) error {
	if startColumn == endColumn {
		return nil
	}
	if err := b.file.MergeCell(sheet,
		fmt.Sprintf("%s%d", startColumn, row), fmt.Sprintf("%s%d", endColumn, row)); err != nil {
		return fmt.Errorf("merge %s row %d: %w", sheet, row, err)
	}
	return nil
}

func subtitleHeight(text string) float64 {
	switch {
	case len(text) > 180:
		return 45
	case len(text) > 80:
		return 36
	default:
		return 30
	}
}

func noteRowHeight(text string) float64 {
	switch {
	case len(text) > 220:
		return 45
	case len(text) > 110:
		return 36
	default:
		return 30
	}
}

// finishSheet applies the shared print, tab, pane and title setup. It runs
// after AutoFilter so the tab colour survives excelize resetting sheet
// properties when a filter is attached.
func (b *reportWorkbook) finishSheet(sheet, tabColor, freezeTopLeft string, freezeYSplit, printTitleRows int, printArea string) error {
	if err := b.fitColumns(sheet); err != nil {
		return err
	}
	if err := b.file.SetSheetView(sheet, 0, &excelize.ViewOptions{ShowGridLines: boolPtr(false)}); err != nil {
		return fmt.Errorf("set the %s view: %w", sheet, err)
	}
	size := 9 // A4
	orientation := "landscape"
	fitWidth := 1
	fitHeight := 0
	if err := b.file.SetPageLayout(sheet, &excelize.PageLayoutOptions{
		Size:        &size,
		Orientation: &orientation,
		FitToWidth:  &fitWidth,
		FitToHeight: &fitHeight,
	}); err != nil {
		return fmt.Errorf("set the %s page layout: %w", sheet, err)
	}
	margin := 0.4
	headerFooterMargin := 0.25
	if err := b.file.SetPageMargins(sheet, &excelize.PageLayoutMarginsOptions{
		Left: &margin, Right: &margin, Top: &margin, Bottom: &margin,
		Header: &headerFooterMargin, Footer: &headerFooterMargin, Horizontally: boolPtr(true),
	}); err != nil {
		return fmt.Errorf("set the %s page margins: %w", sheet, err)
	}
	if err := b.file.SetHeaderFooter(sheet, &excelize.HeaderFooterOptions{
		OddFooter: "&C&\"Arial,Regular\"Page &P of &N",
	}); err != nil {
		return fmt.Errorf("set the %s footer: %w", sheet, err)
	}
	if err := b.file.SetSheetProps(sheet, &excelize.SheetPropsOptions{
		FitToPage:   boolPtr(true),
		TabColorRGB: &tabColor,
	}); err != nil {
		return fmt.Errorf("set the %s sheet properties: %w", sheet, err)
	}
	if freezeYSplit > 0 && freezeTopLeft != "" {
		if err := b.file.SetPanes(sheet, &excelize.Panes{
			Freeze:      true,
			Split:       false,
			YSplit:      freezeYSplit,
			TopLeftCell: freezeTopLeft,
			ActivePane:  "bottomLeft",
		}); err != nil {
			return fmt.Errorf("freeze the %s panes: %w", sheet, err)
		}
	}
	if printTitleRows > 0 {
		if err := b.file.SetDefinedName(&excelize.DefinedName{
			Name:     "_xlnm.Print_Titles",
			RefersTo: fmt.Sprintf("%s!$1:$%d", sheet, printTitleRows),
			Scope:    sheet,
		}); err != nil {
			return fmt.Errorf("set the %s print titles: %w", sheet, err)
		}
	}
	if printArea != "" {
		if err := b.file.SetDefinedName(&excelize.DefinedName{
			Name:     "_xlnm.Print_Area",
			RefersTo: printArea,
			Scope:    sheet,
		}); err != nil {
			return fmt.Errorf("set the %s print area: %w", sheet, err)
		}
	}
	return nil
}

func boolPtr(value bool) *bool { return &value }

func (b *reportWorkbook) renderSummary(snapshot poreport.Report) error {
	const sheet = xlsxSummarySheet
	if err := b.titleBand(sheet, "Purchase Order Performance Report",
		"Internal report: not a customer quotation. PPN is excluded from every figure.", "B", 30); err != nil {
		return err
	}

	row := 4
	if err := b.labelValue(sheet, row, "Company", snapshot.Company.Name, b.styles.strong); err != nil {
		return err
	}
	if err := b.labelValue(sheet, row+1, "Address", snapshot.Company.Address, b.styles.text); err != nil {
		return err
	}
	if err := b.file.SetRowHeight(sheet, row+1, 30); err != nil {
		return fmt.Errorf("size the address row: %w", err)
	}

	row = 7
	if err := b.sectionRow(sheet, row, "Report", "B"); err != nil {
		return err
	}
	reportRows := []struct{ label, value string }{
		{"Period", snapshot.Filter.From + " → " + snapshot.Filter.To + " (exclusive)"},
		{"Bucket", bucketLabel(snapshot.Filter.Bucket)},
		{"Category", categoryFilterLabel(snapshot.Filter.Category)},
		{"Currency", snapshot.Filter.Currency},
		{"Generated", generatedLabel(snapshot.GeneratedAt)},
		{"As of", snapshot.AsOf},
	}
	for index, item := range reportRows {
		if err := b.labelValue(sheet, row+1+index, item.label, item.value, b.styles.text); err != nil {
			return err
		}
	}

	row += len(reportRows) + 2
	if err := b.sectionRow(sheet, row, "Totals", "B"); err != nil {
		return err
	}
	totals := snapshot.Totals
	if err := b.countRow(sheet, row+1, "PO count", totals.PoCount); err != nil {
		return err
	}
	if err := b.moneyRow(sheet, row+2, "PO amount", totals.AmountMinor); err != nil {
		return err
	}
	if err := b.moneyRow(sheet, row+3, "Costed amount", totals.CostedMinor); err != nil {
		return err
	}
	if err := b.moneyRow(sheet, row+4, "Capital", totals.CapitalMinor); err != nil {
		return err
	}
	if err := b.moneyRow(sheet, row+5, "PO margin", totals.MarginMinor); err != nil {
		return err
	}
	if err := b.percentRow(sheet, row+6, "PO margin %", totals.MarginBps); err != nil {
		return err
	}
	if err := b.percentRow(sheet, row+7, "Coverage %", totals.CoverageBps); err != nil {
		return err
	}
	if err := b.moneyRow(sheet, row+8, "Uncosted", totals.UncostedMinor); err != nil {
		return err
	}
	if err := b.moneyRow(sheet, row+9, "Extra expense", totals.ExtraExpenseMinor); err != nil {
		return err
	}
	row += 10
	if totals.ExtraExpenseMinor != 0 {
		if err := b.labelValue(sheet, row, "Coverage note",
			"Coverage is costed over the non-extra amount; extra expense is pass-through with no cost and no margin.",
			b.styles.wrapped); err != nil {
			return err
		}
		if err := b.mergeRow(sheet, row, "A", "B"); err != nil {
			return err
		}
		if err := b.file.SetRowHeight(sheet, row, 30); err != nil {
			return fmt.Errorf("size the coverage note row: %w", err)
		}
		row++
	}

	row += 1
	if err := b.sectionRow(sheet, row, "Pipeline", "B"); err != nil {
		return err
	}
	pipeline := snapshot.Pipeline
	if err := b.moneyRow(sheet, row+1, "Unsold amount", pipeline.UnsoldAmountMinor); err != nil {
		return err
	}
	if err := b.moneyRow(sheet, row+2, "Unsold margin", pipeline.UnsoldMarginMinor); err != nil {
		return err
	}
	if err := b.percentBpsRow(sheet, row+3, "Fulfillment %", pipeline.FulfillmentBps); err != nil {
		return err
	}
	row += 4

	row += 1
	if err := b.sectionRow(sheet, row, "Variance", "B"); err != nil {
		return err
	}
	variance := snapshot.Variance
	varianceRows := []struct {
		label string
		minor int64
	}{
		{"Quantity extra amount", variance.QuantityExtraIncomeAmountMinor},
		{"Quantity extra margin", variance.QuantityExtraIncomeMarginMinor},
		{"Price extra income", variance.PriceExtraIncomeMinor},
		// The server reports a loss as a positive magnitude; the screen shows
		// it as a negative contribution, so the cell carries that sign.
		{"Price loss", -variance.PriceLossMinor},
		{"Closed loss amount", -variance.ClosedLossAmountMinor},
		{"Closed loss margin", -variance.ClosedLossMarginMinor},
		{"Net realized amount", variance.NetRealizedVarianceAmountMinor},
		{"Net realized margin", variance.NetRealizedVarianceMarginMinor},
	}
	for index, item := range varianceRows {
		if err := b.labelValue(sheet, row+1+index, item.label, b.major(item.minor), b.styles.variance); err != nil {
			return err
		}
	}
	row += len(varianceRows) + 1

	row += 1
	if err := b.sectionRow(sheet, row, "Population", "B"); err != nil {
		return err
	}
	currencies := strings.Join(snapshot.Population.AvailableCurrencies, ", ")
	if currencies == "" {
		currencies = "-"
	}
	hasUnassigned := "No"
	if snapshot.Population.HasUnassigned {
		hasUnassigned = "Yes"
	}
	populationRows := []struct {
		label string
		value any
		style int
	}{
		{"Available currencies", currencies, b.styles.text},
		{"Has unassigned", hasUnassigned, b.styles.text},
		{"Source-missing POs", snapshot.Population.SourceMissingPoCount, b.styles.count},
		{"Unallocated POs", snapshot.Population.UnallocatedPoCount, b.styles.count},
		{"Legacy fallback POs", snapshot.Population.LegacyFallbackPoCount, b.styles.count},
		{"Expired unclosed quotations", snapshot.Population.ExpiredUnclosedQuotationCount, b.styles.count},
	}
	for index, item := range populationRows {
		if err := b.labelValue(sheet, row+1+index, item.label, item.value, item.style); err != nil {
			return err
		}
	}
	row += len(populationRows) + 1
	return b.finishSheet(sheet, "1F2937", "", 0, 2,
		fmt.Sprintf("%s!$A$1:$B$%d", sheet, row))
}

// sectionRow is the dark band that separates the Summary's blocks. Merging the
// value column into it keeps the band one continuous rule.
func (b *reportWorkbook) sectionRow(sheet string, row int, title, endColumn string) error {
	cell := fmt.Sprintf("A%d", row)
	if err := b.set(sheet, cell, title, b.styles.section); err != nil {
		return err
	}
	if err := b.mergeRow(sheet, row, "A", endColumn); err != nil {
		return err
	}
	if err := b.file.SetRowHeight(sheet, row, 20); err != nil {
		return fmt.Errorf("size the %s section header: %w", title, err)
	}
	return nil
}

func (b *reportWorkbook) labelValue(sheet string, row int, label string, value any, style int) error {
	if err := b.set(sheet, fmt.Sprintf("A%d", row), label, b.styles.label); err != nil {
		return err
	}
	return b.set(sheet, fmt.Sprintf("B%d", row), value, style)
}

// metaRow writes a labelled, merged note row (used by the Forecast metadata and
// current-month block).
func (b *reportWorkbook) metaRow(sheet string, row int, label, value, endColumn string, height float64) error {
	if err := b.set(sheet, fmt.Sprintf("A%d", row), label, b.styles.label); err != nil {
		return err
	}
	b.noteColumn(sheet, 0, label)
	if value == "" {
		value = "-"
	}
	if err := b.set(sheet, fmt.Sprintf("B%d", row), value, b.styles.meta); err != nil {
		return err
	}
	if err := b.mergeRow(sheet, row, "B", endColumn); err != nil {
		return err
	}
	if err := b.file.SetRowHeight(sheet, row, height); err != nil {
		return fmt.Errorf("size the %s row %d: %w", sheet, row, err)
	}
	return nil
}

func (b *reportWorkbook) moneyRow(sheet string, row int, label string, minor int64) error {
	return b.labelValue(sheet, row, label, b.major(minor), b.styles.money)
}

func (b *reportWorkbook) countRow(sheet string, row int, label string, count int64) error {
	return b.labelValue(sheet, row, label, count, b.styles.count)
}

func (b *reportWorkbook) percentRow(sheet string, row int, label string, bps *int64) error {
	if bps == nil {
		return b.labelValue(sheet, row, label, "-", b.styles.text)
	}
	return b.labelValue(sheet, row, label, float64(*bps)/10000, b.styles.percent)
}

func (b *reportWorkbook) percentBpsRow(sheet string, row int, label string, bps int64) error {
	return b.labelValue(sheet, row, label, float64(bps)/10000, b.styles.percent)
}

// major converts stored minor units to the major-unit number a spreadsheet
// stores, using the currency's ISO exponent. Every figure in one workbook is in
// the same currency, so nothing is converted between currencies.
func (b *reportWorkbook) major(minor int64) float64 {
	if b.info.Exponent == 0 {
		return float64(minor)
	}
	divisor := 1.0
	for index := 0; index < b.info.Exponent; index++ {
		divisor *= 10
	}
	return float64(minor) / divisor
}

// periodSection is the Periods sheet's row set and the total that belongs to
// it. A legacy snapshot or an overview-scope view prints its own visible
// periods and total; an individual view prints the selected months and keeps
// the overview's total, labelled for what it is; an aggregate view prints all
// twelve months of its annual source exactly as the PDF's aggregate table does.
// A selection with no rows prints its empty message and no total.
type periodSection struct {
	rows       []periodRow
	total      *poreport.Metrics
	totalLabel string
	note       string
	empty      string
}

// periodRow is one printed row of the Periods sheet. Label is what column A
// says: a human period label ("Jan 2026", "1 Nov 2026", "2026") matching the
// PDF period table for the legacy, overview and individual layouts, and the
// PDF's aggregate month label ("Jan", "Nov (recorded)", "Dec (no recorded
// POs)") for an aggregate. HasMetrics is false only for an aggregate month
// with no recorded purchase order, which the PDF prints as a labelled row of
// dashes and which is never a zero actual.
type periodRow struct {
	Label      string
	Metrics    poreport.Metrics
	HasMetrics bool
	Status     string
	InProgress bool
	Partial    bool
}

// newPeriodSection builds the Periods sheet's rows from the document. Both the
// legacy snapshot and an overview-scope view print the report's visible
// periods (never raw overview.Periods, so future ghost buckets are excluded);
// a selection-scope view prints its selected months or its aggregate year.
func newPeriodSection(overview poreport.Report, resolved *resolvedView) periodSection {
	if resolved == nil || resolved.PeriodsScope == ViewPeriodsScopeOverview {
		note := "Actual purchase orders in the report range. PPN is excluded; an uncosted amount is never counted as profit."
		if _, limited := periodTableLimit(overview); limited {
			note += " The table stops at the period containing the as-of date; later buckets are forecast territory."
		}
		totals := overview.Totals
		return periodSection{
			rows:       xlsxSnapshotPeriods(overview),
			total:      &totals,
			totalLabel: "Report total",
			note:       note,
			empty:      "No purchase orders in the selected range.",
		}
	}

	if resolved.Aggregate != nil {
		return xlsxAggregateSection(*resolved.Aggregate)
	}

	rows, omitted := xlsxSelectedPeriods(*resolved)
	note := "Selected months only, each read from its frozen source. PPN is excluded; an uncosted amount is never counted as profit."
	if omitted > 0 {
		note += " A selected future month with no recorded purchase order is left out rather than printed as a zero actual; its projection is on the Forecast sheet."
	}
	section := periodSection{
		rows:  rows,
		note:  note,
		empty: "No recorded purchase orders in the selected months.",
	}
	if len(resolved.View.Periods.Months) == 0 {
		section.empty = "No months selected. Choose at least one month to print a period comparison; no figure and no total are shown here."
		return section
	}
	if len(rows) == 0 {
		return section
	}
	totals := resolved.Overview.Totals
	section.total = &totals
	section.totalLabel = "Overview total"
	section.note += " The total is the overview report's own total, not a sum of the selected months."
	return section
}

// xlsxSnapshotPeriods maps a snapshot's visible periods onto the sheet.
func xlsxSnapshotPeriods(snapshot poreport.Report) []periodRow {
	periods := xlsxVisiblePeriods(snapshot)
	rows := make([]periodRow, 0, len(periods))
	for _, period := range periods {
		rows = append(rows, periodRow{
			Label:      periodTableLabel(period.PeriodStart, snapshot.Filter.Bucket),
			Metrics:    period.Metrics,
			HasMetrics: true,
			InProgress: period.InProgress,
			Partial:    period.Partial,
		})
	}
	return rows
}

// xlsxAggregateSection mirrors the PDF's drawAggregateMonths. Every month of the
// supplied year is printed, including a future month with no recorded purchase
// order: that row keeps the PDF's label and carries no figures at all, because
// the absence of evidence is not a zero. The one total is the annual source's
// own server total, labelled for what it is; no row is summed and no estimate
// enters it.
func xlsxAggregateSection(aggregate resolvedAggregate) periodSection {
	rows := make([]periodRow, 0, len(aggregate.Months))
	for _, month := range aggregate.Months {
		row := periodRow{Label: aggregateMonthLabel(month)}
		if month.Recorded && month.Row != nil {
			row.Metrics = month.Row.Metrics
			row.HasMetrics = true
		}
		rows = append(rows, row)
	}
	first := aggregate.Months[0].Month
	last := aggregate.Months[len(aggregate.Months)-1].Month
	note := fmt.Sprintf("%s – %s, read from one annual snapshot. PPN is excluded; an uncosted amount is never counted as profit. "+
		"Recorded month rows come from this annual snapshot, and a future month with no recorded purchase order prints its label and no figure rather than a zero. "+
		"The Recorded total is the server's annual total, not a sum of the printed rows; no forecast or estimate is included in this total.",
		monthHeading(first), monthHeading(last))
	for _, month := range aggregate.Months {
		if month.IsCurrent {
			note += " The current month row is the annual snapshot's recorded row, not an actual-to-date readout."
			break
		}
	}
	if aggregate.IncludesFutureDated {
		note += " Future-dated records are included as recorded evidence, never as a forecast."
	}
	totals := aggregate.Source.Totals
	return periodSection{
		rows:       rows,
		total:      &totals,
		totalLabel: "Recorded total",
		note:       note,
		empty:      "No recorded purchase orders in the selected months.",
	}
}

// xlsxSelectedPeriods reads an individual month selection. It mirrors the
// PDF's monthPrimary: a current month prints its server actual-to-date readout,
// a past month or a future month with recorded purchase orders prints its
// supplied row, and a future month with no recorded purchase order has no
// actual row at all. A month without evidence is counted in omitted, never
// printed as a zero.
func xlsxSelectedPeriods(resolved resolvedView) ([]periodRow, int) {
	rows := make([]periodRow, 0, len(resolved.Months))
	omitted := 0
	for _, month := range resolved.Months {
		row, ok := xlsxSelectedMonthRow(month)
		if !ok {
			omitted++
			continue
		}
		rows = append(rows, row)
	}
	return rows, omitted
}

// xlsxSelectedMonthRow is one resolved month as an actual row. A dashed card in
// the PDF has no row here: the absence of evidence is not a zero.
func xlsxSelectedMonthRow(month resolvedMonth) (periodRow, bool) {
	row := periodRow{Label: periodTableLabel(month.Month+"-01", poreport.BucketMonth)}
	switch {
	case month.IsCurrent:
		if month.Summary == nil {
			return periodRow{}, false
		}
		row.Metrics = month.Summary.Actual
		row.HasMetrics = true
		row.Status = "Month to date"
	case month.IsFuture:
		if month.Period == nil || month.Period.PoCount == 0 {
			return periodRow{}, false
		}
		row.Metrics = month.Period.Metrics
		row.HasMetrics = true
		row.Status = "Recorded future"
	default:
		if month.Period == nil {
			return periodRow{}, false
		}
		row.Metrics = month.Period.Metrics
		row.HasMetrics = true
		row.Partial = month.Period.Partial
		row.InProgress = month.Period.InProgress
	}
	return row, true
}

// composeStyles returns the normal and alternating variants of one data style.
func (b *reportWorkbook) alternating(base, alt int, index int) int {
	if index%2 == 1 {
		return alt
	}
	return base
}

func (b *reportWorkbook) renderPeriods(section periodSection) error {
	const sheet = xlsxPeriodsSheet
	if err := b.titleBand(sheet, "Periods", section.note, "J", subtitleHeight(section.note)); err != nil {
		return err
	}

	headerRow := 4
	headers := []string{
		"Period", "PO count", "Amount", "Costed", "Capital", "Margin", "PO margin %", "Coverage %", "Uncosted", "Status",
	}
	periodNumeric := []bool{
		false, true, true, true, true, true, true, true, true, false,
	}
	periodIndents := indentedTextColumns(periodNumeric)
	if err := b.writeHeaderRow(sheet, headerRow, headers, periodNumeric); err != nil {
		return err
	}
	if err := b.file.SetRowHeight(sheet, headerRow, 22); err != nil {
		return fmt.Errorf("size the period header row: %w", err)
	}

	if len(section.rows) == 0 {
		if err := b.set(sheet, fmt.Sprintf("A%d", headerRow+1), section.empty, b.styles.subtitle); err != nil {
			return err
		}
		if err := b.mergeRow(sheet, headerRow+1, "A", "J"); err != nil {
			return err
		}
		if err := b.file.SetRowHeight(sheet, headerRow+1, 24); err != nil {
			return fmt.Errorf("size the period empty row: %w", err)
		}
		return b.finishSheet(sheet, "C2410C", "A4", 3, 4,
			fmt.Sprintf("%s!$A$1:$J$%d", sheet, headerRow+1))
	}

	row := headerRow + 1
	firstDataRow := row
	for index, period := range section.rows {
		textStyle := b.alternating(b.styles.text, b.styles.textAlt, index)
		statusStyle := textStyle
		if periodIndents[9] {
			statusStyle = b.alternating(b.styles.textIndent, b.styles.textAltIndent, index)
		}
		moneyStyle := b.alternating(b.styles.money, b.styles.moneyAlt, index)
		percentStyle := b.alternating(b.styles.percent, b.styles.percentAlt, index)
		countStyle := b.alternating(b.styles.count, b.styles.countAlt, index)
		if err := b.setTracked(sheet, 0, fmt.Sprintf("A%d", row), period.Label, textStyle, period.Label); err != nil {
			return err
		}
		if !period.HasMetrics {
			// The PDF prints a dash in every figure for this month. The numeric
			// cells stay empty here instead: the sheet's chart skips a blank
			// ("gap"), where a text dash or a stored zero would plot as a value.
			if err := b.set(sheet, fmt.Sprintf("B%d", row), nil, countStyle); err != nil {
				return err
			}
			for column := 2; column <= 5; column++ {
				if err := b.set(sheet, fmt.Sprintf("%s%d", columnLetter(column), row), nil, moneyStyle); err != nil {
					return err
				}
			}
			if err := b.set(sheet, fmt.Sprintf("G%d", row), nil, percentStyle); err != nil {
				return err
			}
			if err := b.set(sheet, fmt.Sprintf("H%d", row), nil, percentStyle); err != nil {
				return err
			}
			if err := b.set(sheet, fmt.Sprintf("I%d", row), nil, moneyStyle); err != nil {
				return err
			}
			if err := b.setTracked(sheet, 9, fmt.Sprintf("J%d", row), period.Status, statusStyle, period.Status); err != nil {
				return err
			}
			row++
			continue
		}
		if err := b.setTracked(sheet, 1, fmt.Sprintf("B%d", row), period.Metrics.PoCount, countStyle,
			countDisplay(period.Metrics.PoCount)); err != nil {
			return err
		}
		for index, minor := range []int64{
			period.Metrics.AmountMinor, period.Metrics.CostedMinor,
			period.Metrics.CapitalMinor, period.Metrics.MarginMinor,
		} {
			column := 2 + index
			if err := b.setTracked(sheet, column, fmt.Sprintf("%s%d", columnLetter(column), row), b.major(minor), moneyStyle,
				b.moneyDisplay(minor)); err != nil {
				return err
			}
		}
		if err := b.setTrackedPercent(sheet, 6, fmt.Sprintf("G%d", row), period.Metrics.MarginBps, textStyle, percentStyle); err != nil {
			return err
		}
		if err := b.setTrackedPercent(sheet, 7, fmt.Sprintf("H%d", row), period.Metrics.CoverageBps, textStyle, percentStyle); err != nil {
			return err
		}
		if err := b.setTracked(sheet, 8, fmt.Sprintf("I%d", row), b.major(period.Metrics.UncostedMinor), moneyStyle,
			b.moneyDisplay(period.Metrics.UncostedMinor)); err != nil {
			return err
		}
		status := period.Status
		if status == "" {
			switch {
			case period.InProgress:
				status = "In progress"
			case period.Partial:
				status = "Partial"
			}
		}
		if err := b.setTracked(sheet, 9, fmt.Sprintf("J%d", row), status, statusStyle, status); err != nil {
			return err
		}
		// Hidden helper column for the margin chart: a known margin is a
		// numeric fraction, an unknown margin is a truly blank cell (never a
		// false zero).
		if period.Metrics.MarginBps != nil {
			if err := b.set(sheet, fmt.Sprintf("L%d", row), float64(*period.Metrics.MarginBps)/10000, percentStyle); err != nil {
				return err
			}
		}
		row++
	}
	lastDataRow := row - 1

	totalRow := 0
	if section.total != nil {
		total := *section.total
		totalRow = row
		if err := b.setTracked(sheet, 0, fmt.Sprintf("A%d", totalRow), section.totalLabel, b.styles.totalText, section.totalLabel); err != nil {
			return err
		}
		if err := b.setTracked(sheet, 1, fmt.Sprintf("B%d", totalRow), total.PoCount, b.styles.totalCount,
			countDisplay(total.PoCount)); err != nil {
			return err
		}
		for index, minor := range []int64{
			total.AmountMinor, total.CostedMinor, total.CapitalMinor, total.MarginMinor,
		} {
			column := 2 + index
			if err := b.setTracked(sheet, column, fmt.Sprintf("%s%d", columnLetter(column), totalRow), b.major(minor), b.styles.totalMoney,
				b.moneyDisplay(minor)); err != nil {
				return err
			}
		}
		if err := b.setTrackedPercent(sheet, 6, fmt.Sprintf("G%d", totalRow), total.MarginBps, b.styles.totalText, b.styles.totalPct); err != nil {
			return err
		}
		if err := b.setTrackedPercent(sheet, 7, fmt.Sprintf("H%d", totalRow), total.CoverageBps, b.styles.totalText, b.styles.totalPct); err != nil {
			return err
		}
		if err := b.setTracked(sheet, 8, fmt.Sprintf("I%d", totalRow), b.major(total.UncostedMinor), b.styles.totalMoney,
			b.moneyDisplay(total.UncostedMinor)); err != nil {
			return err
		}
		row++
	}

	if err := b.file.AutoFilter(sheet,
		fmt.Sprintf("A%d:J%d", headerRow, lastDataRow), nil); err != nil {
		return fmt.Errorf("add the period filter: %w", err)
	}

	lastUsedRow := lastDataRow
	if totalRow > 0 {
		lastUsedRow = totalRow
	}
	chartBottom := lastUsedRow
	if len(section.rows) > 0 {
		// Money chart: anchor + 15 rows (300px at 20px/row). Margin chart:
		// anchor + 16 + 13 rows (260px). The print area reaches one row past
		// both so neither chart is clipped in print preview.
		chartBottom = lastUsedRow + 32
		// Apply fitted widths before anchoring charts: Excelize computes the
		// drawing anchor from the column widths present at AddChart time.
		if err := b.fitColumns(sheet); err != nil {
			return err
		}
		chartWidth := b.tableChartWidth(sheet, 9)
		if err := b.addPeriodCharts(sheet, firstDataRow, lastDataRow, lastUsedRow+2, chartWidth); err != nil {
			return err
		}
	}
	return b.finishSheet(sheet, "C2410C", "A4", 3, 4,
		fmt.Sprintf("%s!$A$1:$J$%d", sheet, chartBottom))
}

// xlsxVisiblePeriods is the actual row set: the workbook stops where the PDF's
// period table stops, so a future day or month is never printed as a zero
// actual. The chart and the summary still read the snapshot's own totals.
func xlsxVisiblePeriods(snapshot poreport.Report) []poreport.Period {
	limit, hasLimit := periodTableLimit(snapshot)
	if !hasLimit {
		return snapshot.Periods
	}
	periods := make([]poreport.Period, 0, len(snapshot.Periods))
	for _, period := range snapshot.Periods {
		start, err := time.Parse(time.DateOnly, period.PeriodStart)
		if err != nil || start.After(limit) {
			break
		}
		periods = append(periods, period)
	}
	return periods
}

// addPeriodCharts draws the two native charts below the period table: one
// clustered column chart for the money and one line chart for PO margin %,
// which is a percentage and cannot share the money axis.
func (b *reportWorkbook) addPeriodCharts(sheet string, firstRow, lastRow, anchorRow int, chartWidth uint) error {
	categories := fmt.Sprintf("%s!$A$%d:$A$%d", sheet, firstRow, lastRow)
	moneyY := b.scaledMoneyAxis()
	money := &excelize.Chart{
		Type: excelize.Col,
		Series: []excelize.ChartSeries{
			{Name: fmt.Sprintf("%s!$C$4", sheet), Categories: categories,
				Values: fmt.Sprintf("%s!$C$%d:$C$%d", sheet, firstRow, lastRow)},
			{Name: fmt.Sprintf("%s!$D$4", sheet), Categories: categories,
				Values: fmt.Sprintf("%s!$D$%d:$D$%d", sheet, firstRow, lastRow)},
			{Name: fmt.Sprintf("%s!$E$4", sheet), Categories: categories,
				Values: fmt.Sprintf("%s!$E$%d:$E$%d", sheet, firstRow, lastRow)},
			{Name: fmt.Sprintf("%s!$F$4", sheet), Categories: categories,
				Values: fmt.Sprintf("%s!$F$%d:$F$%d", sheet, firstRow, lastRow)},
		},
		Title:        chartTitle("Amount, costed, capital and margin by period"),
		Legend:       excelize.ChartLegend{Position: "bottom"},
		Dimension:    excelize.ChartDimension{Width: chartWidth, Height: 300},
		XAxis:        chartAxisWithTitle("Period"),
		YAxis:        moneyY,
		ShowBlanksAs: "gap",
	}
	marginY := chartAxisWithTitle("PO margin %")
	marginY.NumFmt = excelize.ChartNumFmt{CustomNumFmt: "0.00%", SourceLinked: false}
	marginY.MajorGridLines = true
	margin := &excelize.Chart{
		Type: excelize.Line,
		Series: []excelize.ChartSeries{{
			Name:       fmt.Sprintf("%s!$G$4", sheet),
			Categories: categories,
			Values:     fmt.Sprintf("%s!$L$%d:$L$%d", sheet, firstRow, lastRow),
			Marker:     excelize.ChartMarker{Symbol: "circle", Size: 5},
		}},
		Title:        chartTitle("PO margin % by period"),
		Legend:       excelize.ChartLegend{Position: "bottom"},
		Dimension:    excelize.ChartDimension{Width: chartWidth, Height: 260},
		XAxis:        chartAxisWithTitle("Period"),
		YAxis:        marginY,
		ShowBlanksAs: "gap",
	}
	if err := b.file.AddChart(sheet, fmt.Sprintf("A%d", anchorRow), money); err != nil {
		return fmt.Errorf("add the period column chart: %w", err)
	}
	if err := b.file.AddChart(sheet, fmt.Sprintf("A%d", anchorRow+16), margin); err != nil {
		return fmt.Errorf("add the period margin chart: %w", err)
	}
	return nil
}

// categorySection is the Categories sheet's row set. A legacy snapshot prints
// every supplied row and its own total; a view prints exactly the selected
// codes in the source's supplied order. Only an aggregate selection is the whole
// supplied row set, so only that one carries the source's total: a subset with
// the source total beside it would read as a subset total.
type categorySection struct {
	rows       []poreport.Category
	total      *poreport.Metrics
	totalLabel string
	note       string
	empty      string
}

// newCategorySection builds the Categories sheet's rows from the document.
func newCategorySection(overview poreport.Report, resolved *resolvedView) categorySection {
	if resolved == nil || resolved.PeriodsScope == ViewPeriodsScopeOverview {
		totals := overview.Totals
		return categorySection{
			rows:       overview.Categories,
			total:      &totals,
			totalLabel: "Report total",
			empty:      "No purchase orders in the selected range.",
		}
	}

	section := categorySection{
		note:  "Selected business categories only, in the source's supplied order.",
		empty: "No categories selected. Choose at least one business category to print a category comparison; no figure and no total are shown here.",
	}
	if len(resolved.View.Categories.Codes) == 0 {
		return section
	}
	labels := make(map[string]string, len(resolved.Categories.Categories))
	for _, row := range resolved.Categories.Categories {
		labels[row.BusinessCategory] = row.Label
	}
	section.rows = make([]poreport.Category, 0, len(resolved.ResolvedCategories))
	for _, item := range resolved.ResolvedCategories {
		section.rows = append(section.rows, poreport.Category{
			BusinessCategory: item.Code,
			Label:            labels[item.Code],
			Metrics:          item.Metrics,
		})
	}
	if resolved.View.Categories.Layout == ViewLayoutAggregate {
		totals := resolved.Categories.Totals
		section.total = &totals
		section.totalLabel = "Source total"
		section.note += " The total is the category source's own total, not a sum of the printed rows."
	}
	return section
}

func (b *reportWorkbook) renderCategories(section categorySection) error {
	const sheet = xlsxCategoriesSheet
	subtitle := "Actual purchase orders by business category. Capital is the pinned source cost; margin is costed amount minus capital."
	if section.note != "" {
		subtitle += " " + section.note
	}
	if err := b.titleBand(sheet, "Categories", subtitle, "J", subtitleHeight(subtitle)); err != nil {
		return err
	}

	headerRow := 4
	headers := []string{
		"Code", "Category", "PO count", "Amount", "Costed", "Capital", "Margin", "PO margin %", "Coverage %", "Uncosted",
	}
	if err := b.writeHeaderRow(sheet, headerRow, headers, []bool{
		false, false, true, true, true, true, true, true, true, true,
	}); err != nil {
		return err
	}
	if err := b.file.SetRowHeight(sheet, headerRow, 22); err != nil {
		return fmt.Errorf("size the category header row: %w", err)
	}
	if len(section.rows) == 0 {
		if err := b.set(sheet, fmt.Sprintf("A%d", headerRow+1), section.empty, b.styles.subtitle); err != nil {
			return err
		}
		if err := b.mergeRow(sheet, headerRow+1, "A", "J"); err != nil {
			return err
		}
		if err := b.file.SetRowHeight(sheet, headerRow+1, 24); err != nil {
			return fmt.Errorf("size the category empty row: %w", err)
		}
		return b.finishSheet(sheet, "0F766E", "A4", 3, 4,
			fmt.Sprintf("%s!$A$1:$J$%d", sheet, headerRow+1))
	}

	row := headerRow + 1
	firstDataRow := row
	for index, category := range section.rows {
		textStyle := b.alternating(b.styles.text, b.styles.textAlt, index)
		moneyStyle := b.alternating(b.styles.money, b.styles.moneyAlt, index)
		percentStyle := b.alternating(b.styles.percent, b.styles.percentAlt, index)
		countStyle := b.alternating(b.styles.count, b.styles.countAlt, index)
		label := category.Label
		if strings.TrimSpace(label) == "" {
			label = categoryLabel(category.BusinessCategory)
		}
		if err := b.setTracked(sheet, 0, fmt.Sprintf("A%d", row), category.BusinessCategory, textStyle, category.BusinessCategory); err != nil {
			return err
		}
		if err := b.setTracked(sheet, 1, fmt.Sprintf("B%d", row), label, textStyle, label); err != nil {
			return err
		}
		if err := b.setTracked(sheet, 2, fmt.Sprintf("C%d", row), category.PoCount, countStyle,
			countDisplay(category.PoCount)); err != nil {
			return err
		}
		for index, minor := range []int64{
			category.AmountMinor, category.CostedMinor, category.CapitalMinor, category.MarginMinor,
		} {
			column := 3 + index
			if err := b.setTracked(sheet, column, fmt.Sprintf("%s%d", columnLetter(column), row), b.major(minor), moneyStyle,
				b.moneyDisplay(minor)); err != nil {
				return err
			}
		}
		if err := b.setTrackedPercent(sheet, 7, fmt.Sprintf("H%d", row), category.MarginBps, textStyle, percentStyle); err != nil {
			return err
		}
		if err := b.setTrackedPercent(sheet, 8, fmt.Sprintf("I%d", row), category.CoverageBps, textStyle, percentStyle); err != nil {
			return err
		}
		if err := b.setTracked(sheet, 9, fmt.Sprintf("J%d", row), b.major(category.UncostedMinor), moneyStyle,
			b.moneyDisplay(category.UncostedMinor)); err != nil {
			return err
		}
		row++
	}
	lastDataRow := row - 1

	totalRow := 0
	if section.total != nil {
		total := *section.total
		totalRow = row
		if err := b.setTracked(sheet, 0, fmt.Sprintf("A%d", totalRow), section.totalLabel, b.styles.totalText, section.totalLabel); err != nil {
			return err
		}
		if err := b.setTracked(sheet, 2, fmt.Sprintf("C%d", totalRow), total.PoCount, b.styles.totalCount,
			countDisplay(total.PoCount)); err != nil {
			return err
		}
		for index, minor := range []int64{
			total.AmountMinor, total.CostedMinor, total.CapitalMinor, total.MarginMinor,
		} {
			column := 3 + index
			if err := b.setTracked(sheet, column, fmt.Sprintf("%s%d", columnLetter(column), totalRow), b.major(minor), b.styles.totalMoney,
				b.moneyDisplay(minor)); err != nil {
				return err
			}
		}
		if err := b.setTrackedPercent(sheet, 7, fmt.Sprintf("H%d", totalRow), total.MarginBps, b.styles.totalText, b.styles.totalPct); err != nil {
			return err
		}
		if err := b.setTrackedPercent(sheet, 8, fmt.Sprintf("I%d", totalRow), total.CoverageBps, b.styles.totalText, b.styles.totalPct); err != nil {
			return err
		}
		if err := b.setTracked(sheet, 9, fmt.Sprintf("J%d", totalRow), b.major(total.UncostedMinor), b.styles.totalMoney,
			b.moneyDisplay(total.UncostedMinor)); err != nil {
			return err
		}
		row++
	}

	if err := b.file.AutoFilter(sheet,
		fmt.Sprintf("A%d:J%d", headerRow, lastDataRow), nil); err != nil {
		return fmt.Errorf("add the category filter: %w", err)
	}

	lastUsedRow := lastDataRow
	if totalRow > 0 {
		lastUsedRow = totalRow
	}
	anchorRow := lastUsedRow + 2
	chartBottom := anchorRow
	if len(section.rows) > 0 {
		if err := b.fitColumns(sheet); err != nil {
			return err
		}
		valueAxis := chartAxisWithTitle("Amount (" + b.info.Code + ")")
		valueAxis.NumFmt = excelize.ChartNumFmt{CustomNumFmt: b.moneyFmt, SourceLinked: false}
		valueAxis.MajorGridLines = true
		chartWidth := b.tableChartWidth(sheet, 9)
		chart := &excelize.Chart{
			Type: excelize.Col,
			Series: []excelize.ChartSeries{{
				Name:       fmt.Sprintf("%s!$D$4", sheet),
				Categories: fmt.Sprintf("%s!$B$%d:$B$%d", sheet, firstDataRow, lastDataRow),
				Values:     fmt.Sprintf("%s!$D$%d:$D$%d", sheet, firstDataRow, lastDataRow),
			}},
			Title:     chartTitle("Amount by business category"),
			Legend:    excelize.ChartLegend{Position: "bottom"},
			Dimension: excelize.ChartDimension{Width: chartWidth, Height: 300},
			XAxis:     chartAxisWithTitle("Category"),
			YAxis:     valueAxis,
			PlotArea: excelize.ChartPlotArea{
				ShowVal: true,
				NumFmt:  excelize.ChartNumFmt{CustomNumFmt: b.moneyFmt, SourceLinked: false},
			},
			ShowBlanksAs: "gap",
		}
		if err := b.file.AddChart(sheet, fmt.Sprintf("A%d", anchorRow), chart); err != nil {
			return fmt.Errorf("add the category column chart: %w", err)
		}
		chartBottom = anchorRow + 17
	}
	return b.finishSheet(sheet, "0F766E", "A4", 3, 4,
		fmt.Sprintf("%s!$A$1:$J$%d", sheet, chartBottom))
}

// columnLetter numbers columns from zero: 0 is A. The workbook never addresses a
// column past N, so the single-letter form is the whole vocabulary.
func columnLetter(index int) string {
	if index < 0 || index > 25 {
		return "A"
	}
	return string(rune('A' + index))
}

func chartTitle(text string) excelize.ChartTitle {
	return excelize.ChartTitle{Paragraph: []excelize.RichTextRun{{Text: text}}}
}

// chartAxisWithTitle is every chart axis's starting point: a readable 10pt
// dark-grey tick-label font (#4B5563) and the axis title kept.
func chartAxisWithTitle(title string) excelize.ChartAxis {
	return excelize.ChartAxis{
		Title: chartTitle(title),
		Font:  excelize.Font{Family: "Arial", Size: 10, Color: "4B5563"},
	}
}

// scaledMoneyAxis is the one money value axis every money chart shares: the
// title names the currency in millions and the number format scales ticks by
// millions, so Periods and Forecast read on the same scale.
func (b *reportWorkbook) scaledMoneyAxis() excelize.ChartAxis {
	axis := chartAxisWithTitle("Amount (" + b.info.Code + " millions)")
	axis.NumFmt = excelize.ChartNumFmt{CustomNumFmt: "#,##0,,\"M\"", SourceLinked: false}
	axis.MajorGridLines = true
	return axis
}

// forecastBucketLabel renders a projected bucket's period start as the human
// label for the projection mode: "Dec 2026" by month, "20 Nov 2026" by day.
func forecastBucketLabel(periodStart, mode string) string {
	switch mode {
	case poreport.ProjectionModeMonth:
		return periodTableLabel(periodStart, poreport.BucketMonth)
	case poreport.ProjectionModeDay:
		return periodTableLabel(periodStart, poreport.BucketDay)
	default:
		return periodStart
	}
}

func (b *reportWorkbook) renderForecast(snapshot poreport.Report) error {
	const sheet = xlsxForecastSheet
	current := snapshot.CurrentProjection
	absent := currentProjectionAbsent(current)
	hasCurrentMonthBlock := !absent &&
		current.Status == poreport.ProjectionStatusAvailable &&
		current.Mode == poreport.ProjectionModeMonth &&
		current.CurrentMonth != nil
	tableEnd := "G"
	if hasCurrentMonthBlock {
		tableEnd = "J"
	}
	subtitle := "Current-period projection only. Projections are estimates from elapsed days or complete months; they are not actual evidence and are never added to any actual table or total."
	if err := b.titleBand(sheet, "Forecast", subtitle, tableEnd, subtitleHeight(subtitle)); err != nil {
		return err
	}

	if absent {
		if err := b.metaRow(sheet, 4, "Mode", "Not recorded in this snapshot", tableEnd, 20); err != nil {
			return err
		}
		if err := b.metaRow(sheet, 5, "Status", "Unavailable", tableEnd, 20); err != nil {
			return err
		}
		if err := b.metaRow(sheet, 6, "Reason",
			"No current-period projection is available in this snapshot.", tableEnd, 30); err != nil {
			return err
		}
		return b.finishSheet(sheet, "7C3AED", "A8", 7, 7,
			fmt.Sprintf("%s!$A$1:$%s$6", sheet, tableEnd))
	}

	modeText := strings.TrimPrefix(projectionModeText(current), "Mode: ")
	if err := b.metaRow(sheet, 4, "Mode", modeText, tableEnd, 20); err != nil {
		return err
	}
	if err := b.metaRow(sheet, 5, "Status", projectionStatusLabel(current.Status), tableEnd, 20); err != nil {
		return err
	}
	if err := b.metaRow(sheet, 6, "Method", current.Method, tableEnd, 36); err != nil {
		return err
	}
	if err := b.metaRow(sheet, 7, "Basis", currentProjectionBasisText(current), tableEnd, 30); err != nil {
		return err
	}

	if current.Status != poreport.ProjectionStatusAvailable {
		reason := projectionReasonLabel(current.Reason)
		if err := b.metaRow(sheet, 8, "Reason", reason, tableEnd, noteRowHeight(reason)); err != nil {
			return err
		}
		return b.finishSheet(sheet, "7C3AED", "A8", 7, 7,
			fmt.Sprintf("%s!$A$1:$%s$8", sheet, tableEnd))
	}

	headerRow := 8
	headers := []string{"Period", "Amount low", "Amount base", "Amount high", "Capital", "Margin", "PO margin %"}
	if err := b.writeHeaderRow(sheet, headerRow, headers, []bool{
		false, true, true, true, true, true, true,
	}); err != nil {
		return err
	}
	if err := b.file.SetRowHeight(sheet, headerRow, 22); err != nil {
		return fmt.Errorf("size the forecast header row: %w", err)
	}

	row := headerRow + 1
	firstBucketRow := row
	for index, bucket := range current.Buckets {
		textStyle := b.alternating(b.styles.text, b.styles.textAlt, index)
		moneyStyle := b.alternating(b.styles.money, b.styles.moneyAlt, index)
		percentStyle := b.alternating(b.styles.percent, b.styles.percentAlt, index)
		label := forecastBucketLabel(bucket.PeriodStart, current.Mode)
		if err := b.setTracked(sheet, 0, fmt.Sprintf("A%d", row), label, textStyle, label); err != nil {
			return err
		}
		for column, minor := range []int64{
			bucket.AmountLowMinor, bucket.AmountBaseMinor, bucket.AmountHighMinor,
			bucket.CapitalMinor, bucket.MarginMinor,
		} {
			cellColumn := 1 + column
			if err := b.setTracked(sheet, cellColumn, fmt.Sprintf("%s%d", columnLetter(cellColumn), row), b.major(minor), moneyStyle,
				b.moneyDisplay(minor)); err != nil {
				return err
			}
		}
		if err := b.setTrackedPercent(sheet, 6, fmt.Sprintf("G%d", row), bucket.MarginBps, textStyle, percentStyle); err != nil {
			return err
		}
		row++
	}
	lastBucketRow := row - 1

	if len(current.Buckets) == 0 {
		message := "No projected buckets remain in the current period."
		switch current.Mode {
		case poreport.ProjectionModeDay:
			message = "No remaining days in the current period to project."
		case poreport.ProjectionModeMonth:
			message = "No remaining months in the current period to project."
		}
		if err := b.set(sheet, fmt.Sprintf("A%d", row), message, b.styles.subtitle); err != nil {
			return err
		}
		if err := b.mergeRow(sheet, row, "A", "G"); err != nil {
			return err
		}
		if err := b.file.SetRowHeight(sheet, row, 24); err != nil {
			return fmt.Errorf("size the empty forecast row: %w", err)
		}
		row++
	}

	// The current-month actual/remainder block is a proper numeric table:
	// clearly labelled, never charted and never added into any total.
	if hasCurrentMonthBlock {
		row++
		if err := b.sectionRow(sheet, row, "Current month (not charted; not part of any total)", tableEnd); err != nil {
			return err
		}
		row++
		currentHeaders := []string{
			"Current month", "PO count", "Amount", "Amount low", "Amount base", "Amount high",
			"Costed", "Capital", "Margin", "PO margin %",
		}
		if err := b.writeHeaderRow(sheet, row, currentHeaders, []bool{
			false, true, true, true, true, true, true, true, true, true,
		}); err != nil {
			return err
		}
		if err := b.file.SetRowHeight(sheet, row, 22); err != nil {
			return fmt.Errorf("size the forecast current-month header row: %w", err)
		}
		row++
		if err := b.writeCurrentMonthTable(sheet, row, current.CurrentMonth.Actual, current.CurrentMonth.Remainder); err != nil {
			return err
		}
		row += 2
	}

	if len(current.Buckets) > 0 {
		if err := b.file.AutoFilter(sheet,
			fmt.Sprintf("A%d:G%d", headerRow, lastBucketRow), nil); err != nil {
			return fmt.Errorf("add the forecast filter: %w", err)
		}
		anchorRow := row + 1
		if err := b.fitColumns(sheet); err != nil {
			return err
		}
		lastTableColumn := 6
		if hasCurrentMonthBlock {
			lastTableColumn = 9
		}
		chartWidth := b.tableChartWidth(sheet, lastTableColumn)
		if err := b.addForecastChart(sheet, firstBucketRow, lastBucketRow, anchorRow, chartWidth); err != nil {
			return err
		}
		return b.finishSheet(sheet, "7C3AED", "A8", 7, 8,
			fmt.Sprintf("%s!$A$1:$%s$%d", sheet, tableEnd, anchorRow+17))
	}
	return b.finishSheet(sheet, "7C3AED", "A8", 7, 8,
		fmt.Sprintf("%s!$A$1:$%s$%d", sheet, tableEnd, row-1))
}

// writeCurrentMonthTable writes the two numeric current-month rows below the
// bucket table: Month to date (PO count, Amount, Costed, Capital, Margin,
// PO margin %) and Current month remainder (Amount low/base/high, Capital,
// Margin, PO margin %). Every number is a numeric cell with the workbook's
// formats, never money interpolated into prose.
func (b *reportWorkbook) writeCurrentMonthTable(sheet string, startRow int, actual poreport.Metrics, remainder poreport.CurrentProjectionRemainder) error {
	writeMoney := func(row, column int, has bool, minor int64, style int) error {
		cell := fmt.Sprintf("%s%d", columnLetter(column), row)
		if !has {
			return b.set(sheet, cell, nil, style)
		}
		return b.setTracked(sheet, column, cell, b.major(minor), style, b.moneyDisplay(minor))
	}
	for index := 0; index < 2; index++ {
		row := startRow + index
		textStyle := b.alternating(b.styles.text, b.styles.textAlt, index)
		moneyStyle := b.alternating(b.styles.money, b.styles.moneyAlt, index)
		percentStyle := b.alternating(b.styles.percent, b.styles.percentAlt, index)
		countStyle := b.alternating(b.styles.count, b.styles.countAlt, index)
		if index == 0 {
			if err := b.setTracked(sheet, 0, fmt.Sprintf("A%d", row), "Month to date", textStyle, "Month to date"); err != nil {
				return err
			}
			if err := b.setTracked(sheet, 1, fmt.Sprintf("B%d", row), actual.PoCount, countStyle,
				countDisplay(actual.PoCount)); err != nil {
				return err
			}
			if err := writeMoney(row, 2, true, actual.AmountMinor, moneyStyle); err != nil {
				return err
			}
			for column := 3; column <= 5; column++ {
				if err := writeMoney(row, column, false, 0, moneyStyle); err != nil {
					return err
				}
			}
			if err := writeMoney(row, 6, true, actual.CostedMinor, moneyStyle); err != nil {
				return err
			}
			if err := writeMoney(row, 7, true, actual.CapitalMinor, moneyStyle); err != nil {
				return err
			}
			if err := writeMoney(row, 8, true, actual.MarginMinor, moneyStyle); err != nil {
				return err
			}
			if err := b.setTrackedPercent(sheet, 9, fmt.Sprintf("J%d", row), actual.MarginBps, textStyle, percentStyle); err != nil {
				return err
			}
			continue
		}
		if err := b.setTracked(sheet, 0, fmt.Sprintf("A%d", row), "Current month remainder", textStyle, "Current month remainder"); err != nil {
			return err
		}
		if err := b.set(sheet, fmt.Sprintf("B%d", row), nil, countStyle); err != nil {
			return err
		}
		if err := writeMoney(row, 2, false, 0, moneyStyle); err != nil {
			return err
		}
		if err := writeMoney(row, 3, true, remainder.LowMinor, moneyStyle); err != nil {
			return err
		}
		if err := writeMoney(row, 4, true, remainder.BaseMinor, moneyStyle); err != nil {
			return err
		}
		if err := writeMoney(row, 5, true, remainder.HighMinor, moneyStyle); err != nil {
			return err
		}
		if err := writeMoney(row, 6, false, 0, moneyStyle); err != nil {
			return err
		}
		if err := writeMoney(row, 7, true, remainder.CapitalMinor, moneyStyle); err != nil {
			return err
		}
		if err := writeMoney(row, 8, true, remainder.MarginMinor, moneyStyle); err != nil {
			return err
		}
		if err := b.setTrackedPercent(sheet, 9, fmt.Sprintf("J%d", row), remainder.MarginBps, textStyle, percentStyle); err != nil {
			return err
		}
	}
	return nil
}

// addForecastChart places the projection-only chart below the bucket table.
//
// It plots the projected buckets and nothing else. The Forecast sheet has no
// actual series at all: a current-period report materializes future days as
// zero placeholders, and a zero on this sheet would claim an actual that has
// not happened. The retired actual-versus-forecast combo also put a monthly
// projection bucket on a day-bucketed report's monthly axis beside the daily
// actual of the same date, so one row carried both.
func (b *reportWorkbook) addForecastChart(sheet string, firstRow, lastRow, anchorRow int, chartWidth uint) error {
	categories := fmt.Sprintf("%s!$A$%d:$A$%d", sheet, firstRow, lastRow)
	series := make([]excelize.ChartSeries, 0, 3)
	for _, column := range []string{"B", "C", "D"} {
		series = append(series, excelize.ChartSeries{
			Name:       fmt.Sprintf("%s!$%s$%d", sheet, column, firstRow-1),
			Categories: categories,
			Values:     fmt.Sprintf("%s!$%s$%d:$%s$%d", sheet, column, firstRow, column, lastRow),
		})
	}
	valueAxis := b.scaledMoneyAxis()
	chart := &excelize.Chart{
		Type:         excelize.Col,
		Series:       series,
		Title:        chartTitle("Forecast amount (low, base, high) by projected bucket"),
		Legend:       excelize.ChartLegend{Position: "bottom"},
		Dimension:    excelize.ChartDimension{Width: chartWidth, Height: 300},
		XAxis:        chartAxisWithTitle("Projected bucket"),
		YAxis:        valueAxis,
		ShowBlanksAs: "gap",
	}
	if err := b.file.AddChart(sheet, fmt.Sprintf("A%d", anchorRow), chart); err != nil {
		return fmt.Errorf("add the forecast chart: %w", err)
	}
	return nil
}

func (b *reportWorkbook) renderNotes(snapshot poreport.Report) error {
	const sheet = xlsxNotesSheet
	if err := b.titleBand(sheet, "Notes",
		"Internal report: not a customer quotation. PPN is excluded from every figure.", "B", 30); err != nil {
		return err
	}
	headerRow := 4
	if err := b.set(sheet, fmt.Sprintf("A%d", headerRow), "Code", b.styles.headerText); err != nil {
		return err
	}
	if err := b.set(sheet, fmt.Sprintf("B%d", headerRow), "Note", b.styles.headerText); err != nil {
		return err
	}
	b.noteColumn(sheet, 0, "Code")
	if err := b.file.SetRowHeight(sheet, headerRow, 22); err != nil {
		return fmt.Errorf("size the notes header row: %w", err)
	}
	if len(snapshot.Notes) == 0 {
		if err := b.set(sheet, fmt.Sprintf("A%d", headerRow+1), "No report notes.", b.styles.subtitle); err != nil {
			return err
		}
		if err := b.mergeRow(sheet, headerRow+1, "A", "B"); err != nil {
			return err
		}
		return b.finishSheet(sheet, "64748B", "A4", 3, 4,
			fmt.Sprintf("%s!$A$1:$B$%d", sheet, headerRow+1))
	}
	row := headerRow + 1
	for index, note := range snapshot.Notes {
		if err := b.setTracked(sheet, 0, fmt.Sprintf("A%d", row), note.Code,
			b.alternating(b.styles.text, b.styles.textAlt, index), note.Code); err != nil {
			return err
		}
		if err := b.set(sheet, fmt.Sprintf("B%d", row), note.Text, b.alternating(b.styles.wrapped, b.styles.wrapAlt, index)); err != nil {
			return err
		}
		if err := b.file.SetRowHeight(sheet, row, noteRowHeight(note.Text)); err != nil {
			return fmt.Errorf("size the note row: %w", err)
		}
		row++
	}
	lastRow := row - 1
	if err := b.file.AutoFilter(sheet, fmt.Sprintf("A%d:B%d", headerRow, lastRow), nil); err != nil {
		return fmt.Errorf("add the notes filter: %w", err)
	}
	return b.finishSheet(sheet, "64748B", "A4", 3, 4,
		fmt.Sprintf("%s!$A$1:$B$%d", sheet, lastRow))
}
