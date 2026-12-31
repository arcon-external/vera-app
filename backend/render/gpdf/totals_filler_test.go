package gpdf

import (
	"math"
	"testing"
)

func fourTerms() []string {
	return []string{
		"1. Payment terms agreed for this quotation is 90 days.",
		"2. This quotation is valid for 30 days.",
		"3. Lead time is 60 Days.",
		"4. Incoterms: FOB",
	}
}

func noPPNInput() Input {
	in := sampleInput()
	in.Terms = fourTerms()
	in.PpnAmount = 0
	in.DisplayPpn = ""
	in.DisplayGrandTotal = "270.000"
	return in
}

func ppnInput() Input {
	in := sampleInput()
	in.Terms = fourTerms()
	return in
}

func ppnDiscountInput() Input {
	in := ppnInput()
	in.DiscountAmount = 5000000
	in.DisplayDiscount = "13.500"
	in.DiscountPercent = "5"
	return in
}

func footerBoxes(e *Engine, in Input, m metrics, top float64) []box {
	p := &page{}
	e.drawFooterCards(p, in, m, top)
	var out []box
	for _, pr := range p.prims {
		if b, ok := pr.(box); ok {
			out = append(out, b)
		}
	}
	return out
}

func footerRuns(e *Engine, in Input, m metrics, top float64) []run {
	p := &page{}
	e.drawFooterCards(p, in, m, top)
	var out []run
	for _, pr := range p.prims {
		if r, ok := pr.(run); ok {
			out = append(out, r)
		}
	}
	return out
}

func baselineOf(runs []run, text string) (float64, bool) {
	for _, r := range runs {
		if r.text == text {
			return r.baseline, true
		}
	}
	return 0, false
}

func TestTotalsCardHugsItsContent(t *testing.T) {
	e := testEngine(t)
	in := noPPNInput()
	m := e.derive(in)
	rows := e.totalsRows(in)

	if len(rows) != 2 {
		t.Fatalf("no-PPN totals card has %d rows, want 2 (Sub Total, Grand Total)", len(rows))
	}
	content := e.totalsHeight(rows)
	if m.footerTotalsH != content {
		t.Errorf("totals card is %.3fpt, content height is %.3fpt: the card is not hugging its rows",
			m.footerTotalsH, content)
	}
	if m.footerTotalsH >= m.footerCardsH {
		t.Errorf("totals card %.3fpt fills the %.3fpt footer row: no gap case to fill",
			m.footerTotalsH, m.footerCardsH)
	}
	tncH := e.tncHeight(in, m.footerTncW)
	if want := maxF(tncH, content+totalsStackGap+totalsDecorFloor); m.footerCardsH != want {
		t.Errorf("footer row is %.3fpt, max of the terms card and the stack is %.3fpt: pagination moved",
			m.footerCardsH, want)
	}
	if m.footerTncH != m.footerCardsH {
		t.Errorf("terms card is %.3fpt, footer row is %.3fpt: the grid must stretch it",
			m.footerTncH, m.footerCardsH)
	}
	wantDecor := m.footerCardsH - m.footerTotalsH - totalsStackGap
	if m.footerTotalsDecorH != wantDecor {
		t.Errorf("filler is %.3fpt, row minus card minus gap is %.3fpt",
			m.footerTotalsDecorH, wantDecor)
	}
	if m.footerTotalsDecorH <= 0 {
		t.Errorf("filler is %.3fpt, not positive: nothing would draw below the card",
			m.footerTotalsDecorH)
	}
	t.Logf("  card %.3fpt, row %.3fpt, filler %.3fpt (gap %.3fpt)",
		m.footerTotalsH, m.footerCardsH, m.footerTotalsDecorH, float64(totalsStackGap))
}

func TestTotalsFillerClosesTheRow(t *testing.T) {
	e := testEngine(t)
	in := noPPNInput()
	m := e.derive(in)

	const top = 100.0
	totX := m.innerX + m.footerTncW + px(footGapPx)
	var filler *box
	var card *box
	for _, b := range footerBoxes(e, in, m, top) {
		if b.gradient == nil || b.x != totX {
			continue
		}
		b := b
		filler = &b
	}
	for _, b := range footerBoxes(e, in, m, top) {
		if b.gradient != nil || b.fill != e.pal.Surface || b.x != totX {
			continue
		}
		b := b
		card = &b
	}
	if card == nil {
		t.Fatal("no totals card box at the totals column")
	}
	if card.h != m.footerTotalsH {
		t.Errorf("drawn card is %.3fpt, derived card height is %.3fpt",
			card.h, m.footerTotalsH)
	}
	if filler == nil {
		t.Fatal("no filler drawn below the totals card")
	}
	if filler.y != top+m.footerTotalsH+totalsStackGap {
		t.Errorf("filler starts at %.3f, card plus gap ends at %.3f",
			filler.y, top+m.footerTotalsH+totalsStackGap)
	}
	if bottom := filler.y + filler.h; math.Abs(bottom-(top+m.footerCardsH)) > 1e-9 {
		t.Errorf("filler ends at %.3f, footer row ends at %.3f: the column does not close",
			bottom, top+m.footerCardsH)
	}
	if filler.w != m.footerTotW {
		t.Errorf("filler is %.3fpt wide, totals track is %.3fpt", filler.w, m.footerTotW)
	}
	t.Logf("  filler y=%.3f h=%.3f ends %.3f, row ends %.3f",
		filler.y, filler.h, filler.y+filler.h, top+m.footerCardsH)
}

func TestTotalsFillerIsTheMetadataFillersTwin(t *testing.T) {
	if totalsStackGap != metaStackGap {
		t.Errorf("totals stack gap %.3fpt != metadata stack gap %.3fpt",
			float64(totalsStackGap), float64(metaStackGap))
	}

	e := testEngine(t)
	in := noPPNInput()
	m := e.derive(in)

	const top = 100.0
	totX := m.innerX + m.footerTncW + px(footGapPx)
	var filler *box
	for _, b := range footerBoxes(e, in, m, top) {
		if b.gradient != nil && b.x == totX {
			b := b
			filler = &b
		}
	}
	if filler == nil {
		t.Fatal("no filler drawn below the totals card")
	}
	if filler.stroke != e.pal.Edge {
		t.Errorf("filler border %q, metadata filler border %q (Edge)", filler.stroke, e.pal.Edge)
	}
	if filler.radius != px(cardRadiusPx) {
		t.Errorf("filler radius %.3f, metadata filler radius %.3f", filler.radius, px(cardRadiusPx))
	}
	if filler.gradient == nil {
		t.Fatal("filler carries no gradient")
	}
	if filler.gradient.c0 != e.pal.Decor0 || filler.gradient.c1 != e.pal.Decor1 {
		t.Errorf("filler gradient %v, metadata filler gradient {%s %s}",
			filler.gradient, e.pal.Decor0, e.pal.Decor1)
	}
}

func TestTotalsRowsDrawAtNaturalPitch(t *testing.T) {
	e := testEngine(t)
	in := noPPNInput()
	m := e.derive(in)

	const top = 100.0
	runs := footerRuns(e, in, m, top)
	sub, ok := baselineOf(runs, "Sub Total")
	if !ok {
		t.Fatal(`no "Sub Total" run drawn`)
	}
	grand, ok := baselineOf(runs, "Grand Total")
	if !ok {
		t.Fatal(`no "Grand Total" run drawn`)
	}
	want := px(bodyPx)*bodyLH + px(totalsGap) + px(2) + px(grandPadTop)
	if got := grand - sub; math.Abs(got-want) > 0.01 {
		t.Errorf("Sub Total -> Grand Total spans %.3fpt, natural pitch is %.3fpt: rows are spreading",
			got, want)
	}
}

func TestTotalsWithPPNLeavesAFiller(t *testing.T) {
	e := testEngine(t)
	in := ppnInput()
	m := e.derive(in)
	rows := e.totalsRows(in)

	if len(rows) != 3 {
		t.Fatalf("PPN totals card has %d rows, want 3 (Sub Total, PPN 11%%, Grand Total)", len(rows))
	}
	content := e.totalsHeight(rows)
	if m.footerTotalsH != content {
		t.Errorf("totals card is %.3fpt, content height is %.3fpt", m.footerTotalsH, content)
	}
	tncH := e.tncHeight(in, m.footerTncW)
	if want := maxF(tncH, content+totalsStackGap+totalsDecorFloor); m.footerCardsH != want {
		t.Errorf("footer row is %.3fpt, max of the terms card and the stack is %.3fpt", m.footerCardsH, want)
	}
	if m.footerCardsH != tncH {
		t.Errorf("footer row is %.3fpt, terms card is %.3fpt: the terms side must decide this state",
			m.footerCardsH, tncH)
	}
	if m.footerTotalsDecorH <= 0 {
		t.Fatalf("three-row production shape leaves a %.3fpt filler: nothing would draw below the card",
			m.footerTotalsDecorH)
	}

	const top = 100.0
	totX := m.innerX + m.footerTncW + px(footGapPx)
	var filler *box
	for _, b := range footerBoxes(e, in, m, top) {
		if b.gradient != nil && b.x == totX {
			b := b
			filler = &b
		}
	}
	if filler == nil {
		t.Fatal("no filler drawn below the three-row totals card")
	}
	if bottom := filler.y + filler.h; math.Abs(bottom-(top+m.footerCardsH)) > 1e-9 {
		t.Errorf("filler ends at %.3f, footer row ends at %.3f: the column does not close",
			bottom, top+m.footerCardsH)
	}
	t.Logf("  card %.3fpt, row %.3fpt, filler %.3fpt: filler paints, as drawn",
		m.footerTotalsH, m.footerCardsH, m.footerTotalsDecorH)
}

func TestTotalsWithPPNAndDiscountLeavesFloorFiller(t *testing.T) {
	e := testEngine(t)
	in := ppnDiscountInput()
	m := e.derive(in)
	rows := e.totalsRows(in)

	if len(rows) != 4 {
		t.Fatalf("PPN-plus-discount totals card has %d rows, want 4", len(rows))
	}
	content := e.totalsHeight(rows)
	if m.footerTotalsH != content {
		t.Errorf("totals card is %.3fpt, content height is %.3fpt", m.footerTotalsH, content)
	}
	tncH := e.tncHeight(in, m.footerTncW)
	stack := content + totalsStackGap + totalsDecorFloor
	if stack <= tncH {
		t.Fatalf("four-row stack %.3fpt does not exceed the terms card %.3fpt: not the state that split",
			stack, tncH)
	}
	if m.footerCardsH != stack {
		t.Errorf("footer row is %.3fpt, the stack is %.3fpt: the row must follow the stack here",
			m.footerCardsH, stack)
	}
	if m.footerTncH != m.footerCardsH {
		t.Errorf("terms card is %.3fpt, footer row is %.3fpt: the grid must stretch it",
			m.footerTncH, m.footerCardsH)
	}
	if m.footerTotalsDecorH != totalsDecorFloor {
		t.Errorf("filler is %.3fpt, the decoration floor is %.3fpt",
			m.footerTotalsDecorH, float64(totalsDecorFloor))
	}

	const top = 100.0
	totX := m.innerX + m.footerTncW + px(footGapPx)
	var filler *box
	for _, b := range footerBoxes(e, in, m, top) {
		if b.gradient != nil && b.x == totX {
			b := b
			filler = &b
		}
	}
	if filler == nil {
		t.Fatal("no floor filler drawn below the four-row totals card")
	}
	if filler.y != top+m.footerTotalsH+totalsStackGap {
		t.Errorf("filler starts at %.3f, card plus gap ends at %.3f",
			filler.y, top+m.footerTotalsH+totalsStackGap)
	}
	if bottom := filler.y + filler.h; math.Abs(bottom-(top+m.footerCardsH)) > 1e-9 {
		t.Errorf("filler ends at %.3f, footer row ends at %.3f: the column does not close",
			bottom, top+m.footerCardsH)
	}
	t.Logf("  card %.3fpt, row %.3fpt, filler %.3fpt (floor): sliver paints, as drawn",
		m.footerTotalsH, m.footerCardsH, m.footerTotalsDecorH)
}

func TestTotalsPPNRowFollowsTheNumeric(t *testing.T) {
	e := testEngine(t)

	hasPPNRow := func(rows []totalRow) bool {
		for _, r := range rows {
			if r.label == "PPN 11%" {
				return true
			}
		}
		return false
	}
	ppnPainted := func(in Input) bool {
		m := e.derive(in)
		const top = 100.0
		for _, r := range footerRuns(e, in, m, top) {
			if r.text == "PPN 11%" {
				return true
			}
		}
		return false
	}

	t.Run("no PPN charged draws no row even with a display string", func(t *testing.T) {
		in := sampleInput()
		in.PpnAmount = 0
		in.DisplayPpn = "0"
		rows := e.totalsRows(in)
		if len(rows) != 2 {
			t.Errorf("totals card has %d rows, want 2 (Sub Total, Grand Total)", len(rows))
		}
		if hasPPNRow(rows) {
			t.Errorf("PPN row drawn from display string %q with PpnAmount 0: the browser prints no such row", in.DisplayPpn)
		}
		if ppnPainted(in) {
			t.Error("drawFooterCards painted a PPN 11% run the template never prints")
		}
	})

	t.Run("PPN charged draws the row", func(t *testing.T) {
		in := sampleInput()
		rows := e.totalsRows(in)
		if len(rows) != 3 {
			t.Errorf("totals card has %d rows, want 3 (Sub Total, PPN 11%%, Grand Total)", len(rows))
		}
		if !hasPPNRow(rows) {
			t.Error("PpnAmount > 0 dropped the PPN row the template prints")
		}
		if !ppnPainted(in) {
			t.Error("drawFooterCards drew no PPN 11% run for a quotation with PPN charged")
		}
	})
}
