package gpdf

import (
	"math"
	"testing"

	"vera-app/backend/labels"
	"vera-app/backend/render/quotation"
)

func afterDiscInput() Input {
	return Input{
		CompanyName: "C", CompanyAddress: []string{"A"},
		RecipientName: "R", RecipientCompany: "RC", RecipientAddress: "RA",
		Subject: "S", QuoteNumber: "1", Date: "d", ValidUntil: "v",
		Terms: []string{"1. a"}, Closing: "c",
		Labels: labels.DefaultLabels(),
		Items: []Item{
			{No: 1, DescMain: "Widget", Qty: "2", UoM: "Lot",
				UnitPrice: "120.000", Total: "216.000", Disc: "108.000"},
		},
	}
}

func runsOnFirstPage(e *Engine, in Input) []run {
	pages := e.layout(in)
	var out []run
	for _, prim := range pages[0].prims {
		if r, ok := prim.(run); ok {
			out = append(out, r)
		}
	}
	return out
}

func findRuns(t *testing.T, runs []run, text string) []run {
	t.Helper()
	var out []run
	for _, r := range runs {
		if r.text == text {
			out = append(out, r)
		}
	}
	if len(out) == 0 {
		t.Fatalf("no run prints %q", text)
	}
	return out
}

func TestAfterDiscDrawsTheNetPrice(t *testing.T) {
	e := testEngine(t)
	runs := runsOnFirstPage(e, afterDiscInput())

	price := findRuns(t, runs, "108.000")
	if len(price) != 1 {
		t.Fatalf("want 1 run printing the net price, got %d", len(price))
	}
	wantSize := px(quotation.PriceSizePx("108.000"))
	if price[0].size != wantSize {
		t.Errorf("net price size %.3fpt; want %.3fpt (PriceSizePx)", price[0].size, wantSize)
	}

	for _, r := range runs {
		if r.text == "10%" || r.text == "0%" || r.text == "-" {
			t.Errorf("second-line run %q still drawn in the After Disc. cell", r.text)
		}
	}

	m := e.derive(afterDiscInput())
	col := m.cols.after
	trackW := m.colX[col+1] - m.colX[col] - px(1) - 2*px(tdPadPx)
	w := e.Width("108.000", wantSize, false)
	wantX := m.colX[col] + px(1) + px(tdPadPx) + (trackW-w)/2
	if d := math.Abs(price[0].x - wantX); d > 0.01 {
		t.Errorf("net price x %.3f; want centred at %.3f (d %.3f)", price[0].x, wantX, d)
	}
}

func TestRowHeightsFitTheAfterCell(t *testing.T) {
	e := testEngine(t)

	in := afterDiscInput()
	m := e.derive(in)
	rows := e.measureRows(in, m)
	if len(rows) != 1 {
		t.Fatalf("laid out %d rows, want 1", len(rows))
	}
	wantPx := math.Floor(afterCellPx)
	want := wantPx*ptPerPx + 2*px(tdPadPx) + 2*px(1)
	assertNear(t, "one-line main row height", rows[0].height, want, 0.001)

	part := afterDiscInput()
	part.Items[0].Package = &Package{ShowPrices: true, Parts: []Part{
		{SubNo: "1.1", Desc: "part a", Qty: "1", UoM: "Pc",
			UnitPrice: "220.000", Total: "209.000", Disc: "209.000"},
	}}
	mp := e.derive(part)
	prows := e.measureRows(part, mp)
	if len(prows) != 2 {
		t.Fatalf("laid out %d blocks, want title + part", len(prows))
	}
	wantPart := wantPx*ptPerPx + 2*px(subRowPadPx) + 2*px(1)
	assertNear(t, "one-line part row height", prows[1].height, wantPart, 0.001)
}

func TestPriceSizeStepsFitTheColumn(t *testing.T) {
	e := testEngine(t)
	in := afterDiscInput()
	m := e.derive(in)
	col := m.cols.unit
	content := m.colX[col+1] - m.colX[col] - px(1) - 2*px(tdPadPx)

	cases := []struct {
		text     string
		wantPx   float64
		engineW  float64
		browserW float64
	}{
		{"999.999.999,9", 11, 77.89, 76.71},
		{"1.234.567.890", 11, 74.92, 72.83},
		{"999.999.999,99", 10, 77.03, 75.96},
		{"9.999.999.999.99", 9, 77.50, 76.22},
		{"1.234.567.890.12", 9, 72.99, 70.22},
		{"9.999.999.999.999", 8, 73.87, 72.73},
		{"999.999.999.999.99", 8, 78.84, 77.70},
	}
	for _, tc := range cases {
		if got := quotation.PriceSizePx(tc.text); got != tc.wantPx {
			t.Errorf("PriceSizePx(%q) = %v; want %v", tc.text, got, tc.wantPx)
		}
		w := e.Width(tc.text, px(tc.wantPx), false)
		if w > content {
			t.Errorf("PriceSizePx(%q) at %vpx measures %.2fpx, wider than the %.2fpx content box",
				tc.text, tc.wantPx, w/ptPerPx, content/ptPerPx)
		}
		if got := w / ptPerPx; math.Abs(got-tc.engineW) > 0.5 {
			t.Errorf("%q at %vpx: engine now measures %.2fpx; the calibration recorded %.2fpx -- re-measure both engines",
				tc.text, tc.wantPx, got, tc.engineW)
		}
		if tc.browserW > content/ptPerPx {
			t.Errorf("%q at %vpx measures %.2fpx in Chrome, wider than the %.2fpx content box",
				tc.text, tc.wantPx, tc.browserW, content/ptPerPx)
		}
		if bodyW := e.Width(tc.text, px(bodyPx), false); bodyW <= content && tc.wantPx != bodyPx {
			t.Errorf("%q fits at body size (%.2fpx) but steps down to %vpx", tc.text, bodyW/ptPerPx, tc.wantPx)
		}
	}
}
