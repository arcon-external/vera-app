package gpdf

import (
	"math"
	"os"
	"testing"
)

func testEngine(t *testing.T) *Engine {
	t.Helper()
	e, err := NewEngine(os.DirFS("../../assets"), "inter-medium.ttf", "inter-bold.ttf", "inter-italic.ttf")
	if err != nil {
		t.Fatalf("load engine: %v", err)
	}
	return e
}

func assertNear(t *testing.T, what string, got, want, tol float64) {
	t.Helper()
	if math.Abs(got-want) > tol {
		t.Errorf("%s: got %.3f, browser renders %.3f (off by %+.3f, tolerance %.3f)",
			what, got, want, got-want, tol)
	}
}

func TestColumnEdgesOnWholePixels(t *testing.T) {
	cols := itemColumns()
	want := []float64{56.25, 90.0, 240.0, 276.75, 315.75, 390.75, 465.75, 540.75}
	names := []string{
		"table left", "No.", "Description", "Qty", "UoM", "Unit price", "After disc.", "table right",
	}

	got := columnEdges(56.25, 484.5, cols)
	if got[cols.last] != got[len(want)-1] {
		t.Fatalf("columnEdges wrote the right edge to index %d, not last (%d)",
			len(want)-1, cols.last)
	}
	for i := range want {
		tol := ptPerPx
		switch {
		case i == 0 || i == len(want)-1:
			tol = 0.001
		case names[i] == "Description":
			tol = 0.01
		}
		assertNear(t, names[i], got[i], want[i], tol)
	}
}

func TestNarrowColumnsFitTheirWorstValues(t *testing.T) {
	e := testEngine(t)
	in := sampleInput()
	m := e.derive(in)
	contentPx := func(col int) float64 {
		return (m.colX[col+1] - m.colX[col] - px(1) - 2*px(tdPadPx)) / ptPerPx
	}
	cases := []struct {
		col      int
		text     string
		size     float64
		engineW  float64
		browserW float64
	}{
		{m.cols.no, "10.10", 10, 23.79, 22.62},
		{m.cols.no, "999", 11, 20.53, 20.53},
		{m.cols.qty, "9999", 11, 27.37, 27.37},
		{m.cols.uom, "meter", 11, 30.24, 30.14},
		{m.cols.uom, "Meter", 11, 30.50, 30.39},
		{m.cols.uom, "Lot", 11, 16.42, -1},
		{m.cols.uom, "Pc", 11, 13.25, -1},
		{m.cols.uom, "EA", 11, 14.31, -1},
		{m.cols.uom, "LS", 11, 13.22, -1},
		{m.cols.uom, "set", 11, 15.88, -1},
		{m.cols.uom, "m2", 11, 16.36, -1},
		{m.cols.uom, "m3", 11, 16.53, -1},
		{m.cols.uom, "Hour", 11, 25.29, -1},
		{m.cols.uom, "Day", 11, 20.23, -1},
		{m.cols.uom, "Week", 11, 29.70, -1},
		{m.cols.uom, "Year", 11, 24.20, -1},
	}
	for _, tc := range cases {
		box := contentPx(tc.col)
		w := e.Width(tc.text, px(tc.size), false) / ptPerPx
		if w > box {
			t.Errorf("%q measures %.2fpx, wider than the %.2fpx content box", tc.text, w, box)
		}
		if tc.browserW >= 0 && tc.browserW > box {
			t.Errorf("%q measures %.2fpx in Chrome, wider than the %.2fpx content box", tc.text, tc.browserW, box)
		}
		if math.Abs(w-tc.engineW) > 0.5 {
			t.Errorf("%q at %vpx: engine now measures %.2fpx; recorded %.2fpx -- re-measure both engines",
				tc.text, tc.size, w, tc.engineW)
		}
	}
}

func TestDescriptionWrapMatchesTheBrowser(t *testing.T) {
	e := testEngine(t)
	m := e.derive(sampleInput())

	cases := []struct {
		name  string
		text  string
		width float64
		want  []string
	}{
		{
			name:  "main description",
			text:  "Supply & Install lighting sensor system (PIR Schneider) at AHU block 3, Mezzanine Front & Rear with following scopes:",
			width: m.colX[2] - m.colX[1] - px(1) - 2*px(tdPadPx),
			want: []string{
				"Supply & Install lighting sensor",
				"system (PIR Schneider) at AHU",
				"block 3, Mezzanine Front & Rear",
				"with following scopes:",
			},
		},
		{
			name:  "list item",
			text:  "6 sensors at Front AHU and 6 sensors at Rear AHU",
			width: m.colX[2] - m.colX[1] - px(1) - 2*px(tdPadPx) - px(subIndentPx),
			want: []string{
				"6 sensors at Front AHU and 6",
				"sensors at Rear AHU",
			},
		},
		{
			name:  "list item with a measurement",
			text:  "6-units batten fixtures with guard (2x 1200mm LED tubes)",
			width: m.colX[2] - m.colX[1] - px(1) - 2*px(tdPadPx) - px(subIndentPx),
			want: []string{
				"6-units batten fixtures with",
				"guard (2x 1200mm LED tubes)",
			},
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := e.Wrap(c.text, px(bodyPx), c.width, false)
			if len(got) != len(c.want) {
				t.Fatalf("wrapped into %d lines, browser wraps into %d:\n got %q\nwant %q",
					len(got), len(c.want), got, c.want)
			}
			for i := range got {
				if got[i] != c.want[i] {
					t.Errorf("line %d:\n got %q\nwant %q", i+1, got[i], c.want[i])
				}
			}
		})
	}
}

func TestRowHeightsMatchTheBrowser(t *testing.T) {
	e := testEngine(t)
	in := sampleInput()
	rows := e.measureRows(in, e.derive(in))

	want := []float64{143.25, 51.00, 51.00, 120.00, 120.00, 51.00}
	if len(rows) != len(want) {
		t.Fatalf("laid out %d rows, measured %d", len(rows), len(want))
	}
	for i, rb := range rows {
		assertNear(t, "row height", rb.height, want[i], 1.5)
	}
}

func TestListItemsAreCountedNotLines(t *testing.T) {
	e := testEngine(t)
	in := sampleInput()
	rows := e.measureRows(in, e.derive(in))

	first := rows[0]
	items := countItems(first.subs)
	if items != 3 {
		t.Errorf("first row has %d list items, the data has 3", items)
	}
	if len(first.subs) != 6 {
		t.Errorf("first row has %d list lines, want 6 at this description width", len(first.subs))
	}
	content := 10*descLinePx + 6 + 3*float64(items)
	if got, want := content, (143.25-2*px(tdPadPx)-2*px(1))/ptPerPx; math.Abs(got-want) > 1.5 {
		t.Errorf("first row content %.1fpx is more than a pixel from the measured %.1fpx", got, want)
	}
	assertNear(t, "first row height", first.height, 143.25, 1.0)
}

func TestTwoLineRowsResolveDown(t *testing.T) {
	e := testEngine(t)
	in := sampleInput()
	rows := e.measureRows(in, e.derive(in))

	const wantLo, wantHi = 51.0, 52.0
	checked := 0
	check := func(i int, rb rowBlock) {
		t.Helper()
		if len(rb.lines) != 2 || len(rb.subs) != 0 {
			return
		}
		checked++
		got := rb.height / ptPerPx
		if got < wantLo || got > wantHi {
			t.Errorf("row %d: two lines resolved to %.0fpx, the browser gives %v-%v",
				i+1, got, wantLo, wantHi)
		}
	}
	for i, rb := range rows {
		check(i, rb)
	}
	twoLine := sampleInput()
	twoLine.Items = []Item{{
		No: 1, DescMain: "Supply & install exhaust fan system at CDA block 2:",
		Qty: "1", UoM: "Lot", UnitPrice: "1.000", Total: "1.000",
	}}
	synth := e.measureRows(twoLine, e.derive(twoLine))
	if len(synth) != 1 {
		t.Fatalf("synthetic input laid out %d rows, want 1", len(synth))
	}
	if len(synth[0].lines) != 2 || len(synth[0].subs) != 0 {
		t.Fatalf("synthetic row has %d lines and %d subs, want 2 lines and none",
			len(synth[0].lines), len(synth[0].subs))
	}
	check(0, synth[0])
	if checked != 1 {
		t.Fatalf("checked %d two-line rows, want 1 (the synthetic row)", checked)
	}
}

func TestBulletsOnlyOpenListItems(t *testing.T) {
	e := testEngine(t)
	in := sampleInput()
	rows := e.measureRows(in, e.derive(in))

	var open, total int
	for _, sl := range rows[0].subs {
		total++
		if sl.first {
			open++
		}
	}
	if open != 3 || total != 6 {
		t.Errorf("%d of %d list lines open an item; 3 of 6 should", open, total)
	}
}

func TestWrapDoesNotDoubleSpace(t *testing.T) {
	e := testEngine(t)
	lines := e.Wrap("alpha beta gamma delta", px(bodyPx), 1e6, false)
	if len(lines) != 1 {
		t.Fatalf("wrapped into %d lines: %q", len(lines), lines)
	}
	if lines[0] != "alpha beta gamma delta" {
		t.Errorf("got %q, want the input back unchanged", lines[0])
	}
	whole := e.Width("alpha beta gamma delta", px(bodyPx), false)
	if d := whole - e.Width(lines[0], px(bodyPx), false); math.Abs(d) > 1e-9 {
		t.Errorf("width of the wrapped line differs from the string by %g", d)
	}
}
