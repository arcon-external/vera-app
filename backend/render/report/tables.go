package report

import (
	"time"

	"vera-app/backend/poreport"
)

type tableAlign int

const (
	alignLeft tableAlign = iota
	alignRight
)

type tableColumn struct {
	title string
	width float64
	align tableAlign
}

type tableRow struct {
	cells []string
	bold  bool
	fill  *rgb
}

const (
	tableBodySize      = 8.0
	tableLineHeight    = 9.8
	tableCellPadX      = 4.0
	tableCellPadTop    = 3.0
	tableCellPadBottom = 3.0
)

func (r *reportRenderer) drawTable(title, note string, columns []tableColumn, rows []tableRow, total *tableRow) {
	c := r.canvas
	noteLines := r.faces.wrap(note, 7, contentWidth, false)
	var firstRowLayout *tableRowLayout
	firstRowHeight := 18.0
	if len(rows) > 0 {
		layout := r.tableRowLayout(columns, rows[0], false)
		firstRowLayout = &layout
		firstRowHeight = layout.height
	} else if total != nil {
		layout := r.tableRowLayout(columns, *total, true)
		firstRowLayout = &layout
		firstRowHeight = layout.height
	}
	c.ensure(15 + float64(len(noteLines))*9 + 3 + 18 + firstRowHeight)
	c.text(title, marginX, c.y+10, 9.5, true, r.pal.emphasis)
	c.y += 15
	if note != "" {
		for _, line := range noteLines {
			c.text(line, marginX, c.y+7, 7, false, r.pal.muted)
			c.y += 9
		}
	}
	c.y += 3
	r.drawTableHeader(columns)
	for index, row := range rows {
		var layout tableRowLayout
		if index == 0 && firstRowLayout != nil && len(rows) > 0 {
			layout = *firstRowLayout
		} else {
			layout = r.tableRowLayout(columns, row, false)
		}
		if c.y+layout.height > contentBot {
			c.newPage()
			c.text(title+" (continued)", marginX, c.y+9, 8.8, true, r.pal.emphasis)
			c.y += 14
			r.drawTableHeader(columns)
		}
		r.drawTableRowLayout(columns, row, false, layout)
	}
	if total != nil {
		var layout tableRowLayout
		if len(rows) == 0 && firstRowLayout != nil {
			layout = *firstRowLayout
		} else {
			layout = r.tableRowLayout(columns, *total, true)
		}
		if c.y+layout.height > contentBot {
			c.newPage()
			c.text(title+" (continued)", marginX, c.y+9, 8.8, true, r.pal.emphasis)
			c.y += 14
			r.drawTableHeader(columns)
		}
		r.drawTableRowLayout(columns, *total, true, layout)
	}
	c.y += 14
}

func (r *reportRenderer) drawTableHeader(columns []tableColumn) {
	c := r.canvas
	c.rect(marginX, c.y, contentWidth, 18, &r.pal.emphasis, nil, 0)
	x := marginX
	for _, column := range columns {
		size := fittedSize(r.faces.width, column.title, column.width-8, 6.6, 5.6, true)
		if column.align == alignRight {
			c.textRight(column.title, x+column.width-4, c.y+12.2, size, true, r.pal.paper)
		} else {
			c.text(column.title, x+4, c.y+12.2, size, true, r.pal.paper)
		}
		x += column.width
	}
	c.y += 18
}

type tableRowLayout struct {
	lines  [][]string
	height float64
}

func (r *reportRenderer) tableCellLines(cell string, width float64, bold bool) []string {
	lines := r.faces.wrapCell(cell, tableBodySize, width-2*tableCellPadX, bold)
	if len(lines) == 0 {
		return []string{""}
	}
	return lines
}

func (r *reportRenderer) tableRowLayout(columns []tableColumn, row tableRow, total bool) tableRowLayout {
	bold := row.bold || total
	lines := make([][]string, len(columns))
	maxLines := 1
	for index, column := range columns {
		cell := ""
		if index < len(row.cells) {
			cell = row.cells[index]
		}
		cellLines := r.tableCellLines(cell, column.width, bold)
		lines[index] = cellLines
		if len(cellLines) > maxLines {
			maxLines = len(cellLines)
		}
	}
	return tableRowLayout{
		lines:  lines,
		height: float64(maxLines)*tableLineHeight + tableCellPadTop + tableCellPadBottom,
	}
}

func (r *reportRenderer) tableRowHeight(columns []tableColumn, row tableRow, total bool) float64 {
	return r.tableRowLayout(columns, row, total).height
}

func (r *reportRenderer) drawTableRow(columns []tableColumn, row tableRow, total bool) {
	r.drawTableRowLayout(columns, row, total, r.tableRowLayout(columns, row, total))
}

func (r *reportRenderer) drawTableRowLayout(columns []tableColumn, row tableRow, total bool, layout tableRowLayout) {
	c := r.canvas
	if total {
		c.line(marginX, c.y, marginX+contentWidth, c.y, r.pal.emphasis, 0.8)
	}
	height := layout.height
	fill := row.fill
	if total {
		surface := r.pal.surface
		fill = &surface
	}
	if fill != nil {
		c.rect(marginX, c.y, contentWidth, height, fill, nil, 0)
	}
	x := marginX
	bold := row.bold || total
	for index, column := range columns {
		lines := layout.lines[index]
		for lineIndex, line := range lines {
			baseline := c.y + tableCellPadTop + tableBodySize + float64(lineIndex)*tableLineHeight
			if column.align == alignRight {
				c.textRight(line, x+column.width-tableCellPadX, baseline, tableBodySize, bold, r.pal.emphasis)
			} else {
				c.text(line, x+tableCellPadX, baseline, tableBodySize, bold, r.pal.emphasis)
			}
		}
		x += column.width
	}
	c.line(marginX, c.y+height, marginX+contentWidth, c.y+height, r.pal.rule, 0.3)
	c.y += height
}

func actualTableColumns(labelTitle string) []tableColumn {
	return []tableColumn{
		{title: labelTitle, width: 86, align: alignLeft},
		{title: "POs", width: 28, align: alignRight},
		{title: "AMOUNT", width: 88, align: alignRight},
		{title: "COSTED", width: 86, align: alignRight},
		{title: "CAPITAL", width: 78, align: alignRight},
		{title: "MARGIN", width: 78, align: alignRight},
		{title: "MARGIN %", width: contentWidth - 444, align: alignRight},
	}
}

func (r *reportRenderer) drawCategoryTable() {
	source := r.snapshot
	if len(source.Categories) == 0 {
		r.sectionTitle("By business category", "")
		r.emptyState("No category rows",
			"The selected range has no saved purchase orders to break down.")
		return
	}
	columns := actualTableColumns("CATEGORY")
	rows := make([]tableRow, 0, len(source.Categories))
	for index, category := range source.Categories {
		var fill *rgb
		if index%2 == 1 {
			surface := r.pal.surface
			fill = &surface
		}
		rows = append(rows, tableRow{fill: fill, cells: []string{
			categoryRowLabel(category.BusinessCategory, category.Label),
			formatCount(category.PoCount),
			r.money(category.AmountMinor),
			r.money(category.CostedMinor),
			r.money(category.CapitalMinor),
			r.signedMoney(category.MarginMinor),
			formatSignedPct(category.MarginBps),
		}})
	}
	total := r.totalRowFor(source, "Total")
	note := "All amounts in " + r.currency() + ". The category rows foot to the total for the selected filter."
	r.drawTable("By business category", note, columns, rows, &total)
}

func periodTableLimit(snapshot poreport.Report) (time.Time, bool) {
	current := snapshot.CurrentProjection
	if current.Mode != poreport.ProjectionModeDay && current.Mode != poreport.ProjectionModeMonth {
		return time.Time{}, false
	}
	asOf, err := time.Parse(time.DateOnly, snapshot.AsOf)
	if err != nil {
		return time.Time{}, false
	}
	if current.Mode == poreport.ProjectionModeMonth {
		return firstOfMonthDate(asOf), true
	}
	return asOf, true
}

func (r *reportRenderer) periodTableLimit() (time.Time, bool) {
	return periodTableLimit(r.snapshot)
}

func (r *reportRenderer) periodTablePeriods() []poreport.Period {
	limit, limited := r.periodTableLimit()
	if !limited {
		return r.snapshot.Periods
	}
	periods := make([]poreport.Period, 0, len(r.snapshot.Periods))
	for _, period := range r.snapshot.Periods {
		start, err := time.Parse(time.DateOnly, period.PeriodStart)
		if err != nil || !start.After(limit) {
			periods = append(periods, period)
		}
	}
	return periods
}

func (r *reportRenderer) periodTableNote() string {
	note := "All amounts in " + r.currency() + ". P = partial period; IP = period still in progress. " +
		"Projected periods never appear in this table and never enter the total."
	if _, limited := r.periodTableLimit(); limited {
		note += " The table stops at the period containing the as-of date."
	}
	return note
}

func (r *reportRenderer) drawPeriodTable() {
	columns := actualTableColumns("PERIOD")
	periods := r.periodTablePeriods()
	rows := make([]tableRow, 0, len(periods))
	for index, period := range periods {
		var fill *rgb
		if index%2 == 1 {
			surface := r.pal.surface
			fill = &surface
		}
		label := periodTableLabel(period.PeriodStart, r.snapshot.Filter.Bucket)
		if marker := periodMarker(period); marker != "" {
			label += " " + marker
		}
		rows = append(rows, tableRow{fill: fill, cells: []string{
			label,
			formatCount(period.PoCount),
			r.money(period.AmountMinor),
			r.money(period.CostedMinor),
			r.money(period.CapitalMinor),
			r.signedMoney(period.MarginMinor),
			formatSignedPct(period.MarginBps),
		}})
	}
	total := r.totalRow("Total")
	r.drawTable("By period", r.periodTableNote(), columns, rows, &total)
}

func (r *reportRenderer) totalRow(label string) tableRow {
	return r.totalRowFor(r.snapshot, label)
}

func (r *reportRenderer) totalRowFor(source poreport.Report, label string) tableRow {
	return tableRow{bold: true, cells: []string{
		label,
		formatCount(source.Totals.PoCount),
		r.money(source.Totals.AmountMinor),
		r.money(source.Totals.CostedMinor),
		r.money(source.Totals.CapitalMinor),
		r.signedMoney(source.Totals.MarginMinor),
		formatSignedPct(source.Totals.MarginBps),
	}}
}
