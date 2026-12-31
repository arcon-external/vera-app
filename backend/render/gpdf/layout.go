package gpdf

import (
	"fmt"
	"math"
	"strings"

	"github.com/gpdf-dev/gpdf/document"

	"vera-app/backend/currency"
	"vera-app/backend/labels"
	"vera-app/backend/note"
)

type box struct {
	gradient *ramp
	path     *document.Path
	clip     *clipRegion
	fill     string
	stroke   string
	x        float64
	y        float64
	w        float64
	h        float64
	lw       float64
	radius   float64
}

type ramp struct{ c0, c1 string }

type run struct {
	text     string
	color    string
	x        float64
	baseline float64
	size     float64
	tracking float64
	bold     bool
	italic   bool
}

type picture struct {
	data []byte
	x    float64
	y    float64
	w    float64
	h    float64
}

type clipRegion struct {
	x, y, w, h     float64
	tl, tr, br, bl float64
}

func (c *clipRegion) rounded() bool {
	return c.tl != 0 || c.tr != 0 || c.br != 0 || c.bl != 0
}

func even(x, y, w, h, r float64) *clipRegion {
	return &clipRegion{x: x, y: y, w: w, h: h, tl: r, tr: r, br: r, bl: r}
}

type page struct {
	prims []any
	clips []clipRegion

	bottom float64
}

func (p *page) add(b any) { p.prims = append(p.prims, b) }

const (
	cardRadiusPx    = 10
	contentPadPx    = 24
	ribbonH         = 10
	contentGapPx    = 18
	leadPadYTop     = 16
	leadPadYBot     = 14
	leadPadX        = 24
	h1SizePx        = 30
	leadPSizePx     = 12
	brandMaxW       = 380
	eyebrowPx       = 13
	eyebrowTrack    = 0.32
	eyebrowPadTop   = 14
	contentPadTop   = 14
	contentPadBot   = 26
	cardPadX        = 14
	cardPadY        = 12
	metaPadX        = 16
	metaPadY        = 14
	metaGapX        = 14
	metaMinW        = 240
	metaGapY        = 8
	subjectLblPx    = 110
	subjectLblPadPx = 12
	thPadPx         = 10
	tdPadPx         = 10
	headRowPx       = 48
	footPadPx       = 14
	footGapPx       = 14
	tncMarginH3     = 8
	tncPPGap        = 4
	totalsGap       = 8
	grandPadTop     = 8
	verifyGapPx     = 18

	noteBorderPx       = 1
	noteAccentPx       = 3
	notePadX           = 14
	notePadY           = 12
	noteLabelPx        = 12
	noteLabelGapPx     = 4
	noteListIndentPx   = 12
	noteMarkerW        = 9
	noteBulletSizePx   = 3
	noteBulletGapPx    = 3
	noteBulletCentrePx = 3.4

	metaLineBox = 16 * ptPerPx

	metaStackGap     = 12 * ptPerPx
	totalsStackGap   = 12 * ptPerPx
	totalsDecorFloor = 2 * ptPerPx
	metaDecorFloor   = 2 * ptPerPx
	bodyPx           = 11.0
	bodyLH           = 1.45
	descLH           = 1.4
	subGapPx         = 6
	liMarginPx       = 3
	subIndentPx      = 16

	subRowPadPx       = 6
	subRowIndentPx    = 30
	subBulletIndentPx = 30
	railLeftPx        = 18
	railWidthPx       = 2
	subNumPx          = 10
	parentPadTopPx    = 10
	parentPadBotPx    = 10

	radiusSmPx = 8
	qrCardPx   = 110
)

const headRowH = 36.0

func tableClip(m metrics, tableTop, bottom float64, first bool) *clipRegion {
	c := &clipRegion{x: m.tableX, y: tableTop, w: m.tableW, h: bottom - tableTop}
	if first {
		c.tl = px(cardRadiusPx)
		c.tr = px(cardRadiusPx)
	}
	return c
}

const subjectStripH = 30.0

const subjectLineBox = 16 * ptPerPx

func subjectValueW(m metrics) float64 {
	return m.innerW - px(subjectLblPx) - 2*px(1) - 2*px(cardPadX)
}

func subjectLabelW(m metrics) float64 {
	return px(subjectLblPx) - 2*px(subjectLblPadPx)
}

func (e *Engine) subjectHeight(in Input, m metrics) float64 {
	valueLines := len(e.Wrap(in.Subject, px(bodyPx), subjectValueW(m), true))
	labelLines := len(e.Wrap(in.Labels.Subject, px(bodyPx), subjectLabelW(m), false))
	lines := maxInt(valueLines, labelLines)
	if lines < 1 {
		lines = 1
	}
	return float64(lines)*subjectLineBox + 2*px(cardPadY) + 2*px(1)
}

const (
	eyebrowLineBox = 19 * ptPerPx
	eyebrowLabelW  = 85.50
)

const descLineH = 15.5 * ptPerPx

type colLayout struct {
	no, desc, qty, uom, unit, after, total, last int
}

var colOffsetsPx = [8]int{0, 45, 245, 294, 346, 446, 546, 646}

func ColumnEdgesPx() [8]int { return colOffsetsPx }

func columnEdges(tableX, tableW float64, cols colLayout) [8]float64 {
	var out [8]float64
	for i, off := range colOffsetsPx {
		out[i] = tableX + float64(off)*ptPerPx
	}
	out[cols.last] = tableX + tableW
	return out
}

func HeadLabels(set labels.DocumentLabels, currencyCode string) []string {
	code := currency.Normalize(currencyCode)
	return []string{
		set.ColumnNo, set.ColumnDescription, set.ColumnQty, set.ColumnUoM,
		set.ColumnUnitPrice + " " + code,
		set.ColumnAfterDisc + " " + code,
		set.ColumnTotal + " " + code,
	}
}

func itemColumns() colLayout {
	return colLayout{no: 0, desc: 1, qty: 2, uom: 3, unit: 4, after: 5, total: 6, last: 7}
}

type metrics struct {
	cardX, cardY, cardW, cardH float64

	innerX float64
	innerW float64
	colX   [8]float64
	cols   colLayout
	tableX float64
	tableW float64

	eyebrowTop  float64
	contentTopY float64
	subjectY    float64
	subjectH    float64
	tableTop    float64
	noteH       float64
	cardBottom  float64
	pageBottom  float64
	firstRowTop float64

	infoLeftW  float64
	infoRightW float64
	infoH      float64

	footerTncW         float64
	footerTotW         float64
	footerTncH         float64
	footerTotalsH      float64
	footerTotalsDecorH float64
	footerH            float64
	footerCardsH       float64
	closingH           float64
	verifyH            float64
}

func withEffectiveLabels(in Input) Input {
	in.Labels = in.Labels.WithDefaults()
	return in
}

func (e *Engine) derive(in Input) metrics {
	in = withEffectiveLabels(in)
	var m metrics
	m.cardX = pageMarginX
	m.cardY = pageMarginY
	m.cardW = cardWidth
	m.cardH = pageContentH
	m.cardBottom = m.cardY + m.cardH
	m.pageBottom = m.cardBottom

	m.innerX = m.cardX + px(1) + px(contentPadPx)
	m.innerW = m.cardW - 2*px(1) - 2*px(contentPadPx)
	m.tableX = m.innerX
	m.tableW = m.innerW
	m.cols = itemColumns()
	m.colX = columnEdges(m.tableX, m.tableW, m.cols)

	textBottom := m.cardY + px(1) + px(ribbonH) + px(leadPadYTop) +
		leadAddrFirstBaseline +
		float64(maxInt(0, len(in.CompanyAddress)-1))*addrPitch + px(4)
	logoBottom := m.cardY + px(1) + px(ribbonH) + px(leadPadYTop) + px(86)
	band := textBottom
	if logoBottom > band {
		band = logoBottom
	}
	m.eyebrowTop = band + px(leadPadYBot) + px(1) + px(eyebrowPadTop)
	m.contentTopY = m.eyebrowTop + eyebrowLineBox + px(contentPadTop)

	trackW := m.innerW - px(metaGapX)
	m.infoRightW = trackW * 0.9 / 2.4
	if floor := px(metaMinW); m.infoRightW < floor {
		m.infoRightW = floor
	}
	m.infoLeftW = trackW - m.infoRightW
	m.infoH = e.infoHeight(in, m)

	m.subjectY = m.contentTopY + m.infoH + px(contentGapPx)
	m.subjectH = e.subjectHeight(in, m)
	m.tableTop = m.subjectY + m.subjectH + px(contentGapPx)
	m.noteH = e.noteHeight(in, m)

	m.footerTncW = (m.innerW - px(footGapPx)) * 1.2 / 2.0
	m.footerTotW = (m.innerW - px(footGapPx)) * 0.8 / 2.0
	rows := e.totalsRows(in)
	tncH := e.tncHeight(in, m.footerTncW)
	stackH := e.totalsHeight(rows) + totalsStackGap + totalsDecorFloor
	m.footerCardsH = maxF(tncH, stackH)
	m.footerTncH = m.footerCardsH
	m.footerTotalsH = e.totalsHeight(rows)
	m.footerTotalsDecorH = m.footerCardsH - m.footerTotalsH - totalsStackGap
	m.closingH = float64(len(e.Wrap(in.Closing, px(bodyPx), m.innerW, false))) * px(bodyPx) * bodyLH
	m.verifyH = verifyHeight(in)
	m.footerH = m.footerCardsH +
		px(contentGapPx) + px(4) + m.closingH +
		px(contentGapPx) + px(verifyGapPx) + m.verifyH
	return m
}

type rowBlock struct {
	item   Item
	part   *Part
	lines  []string
	subs   []subLine
	height float64
	kind   rowKind
	stripe bool
}

type rowKind int

const (
	rowMain rowKind = iota
	rowParentTitle
	rowScope
	rowPart
)

type subLine struct {
	text  string
	first bool
}

func (e *Engine) layout(in Input) []*page {
	pages, err := e.compose(in)
	if err != nil {
		panic(err)
	}
	return pages
}

func (e *Engine) compose(in Input) ([]*page, error) {
	in = withEffectiveLabels(in)
	m := e.derive(in)
	rows := e.measureRows(in, m)
	bottom := m.cardBottom

	var pages []*page
	cur := &page{}
	e.drawPageChrome(cur, in, m)

	finish := func(p *page, bottom float64) {
		p.bottom = bottom
		p.prims = append(e.cardFor(p, m, bottom), p.prims...)
	}

	freshAvail := bottom - (m.cardY + px(1))

	tableTop := m.tableTop
	avail := bottom - tableTop
	used := 0.0
	first := 0
	cont := false
	pageFirst := true

	for {
		if pageFirst {
			e.drawTableHead(cur, m, tableClip(m, tableTop, bottom, true), tableTop, in)
			used += headRowH
		}
		for first < len(rows) {
			rb := rows[first]
			if used+rb.height <= avail {
				clip := tableClip(m, tableTop, bottom, pageFirst)
				if cont {
					e.drawTableRowCont(cur, m, clip, tableTop+used, rb, rb.stripe)
				} else {
					e.drawTableRow(cur, m, clip, tableTop+used, rb, rb.stripe)
				}
				used += rb.height
				first++
				cont = false
				continue
			}
			if rb.height <= freshAvail {
				break
			}
			nl, ns, fh, err := e.planFragment(rb.lines, rb.subs, rb.kind, !cont, avail-used)
			if err != nil {
				if freshAvail-(avail-used) > 1e-9 {
					break
				}
				return nil, fmt.Errorf("layout: row %d cannot fit on an empty page", first+1)
			}
			frag := rowBlock{
				item: rb.item, part: rb.part, kind: rb.kind, stripe: rb.stripe,
				lines: rb.lines[:nl], subs: rb.subs[:ns], height: fh,
			}
			clip := tableClip(m, tableTop, bottom, pageFirst)
			if cont {
				e.drawTableRowCont(cur, m, clip, tableTop+used, frag, rb.stripe)
			} else {
				e.drawTableRow(cur, m, clip, tableTop+used, frag, rb.stripe)
			}
			used += fh
			remPadY, remMin := fragPadMin(rb.kind, false)
			remLines := rb.lines[nl:]
			remSubs := rb.subs[ns:]
			rows[first] = rowBlock{
				item: rb.item, part: rb.part, kind: rb.kind, stripe: rb.stripe,
				lines: remLines, subs: remSubs,
				height: rowHeightWithMin(remLines, remSubs, remPadY, remMin),
			}
			if len(remLines)+len(remSubs) == 0 {
				first++
				cont = false
				continue
			}
			cont = true
		}

		if first >= len(rows) {
			ends := tableTop + used
			fit := func(top, h float64) bool { return top+h <= bottom+px(2) }
			contentTop := m.cardY + px(1)
			newTrailerPage := func() {
				finish(cur, ends)
				pages = append(pages, cur)
				cur = &page{}
				e.drawContinuationChrome(cur, m)
				ends = contentTop
			}

			if m.noteH > 0 {
				top := ends + px(contentGapPx)
				if !fit(top, m.noteH) {
					newTrailerPage()
					top = ends
				}
				e.drawNote(cur, in, m, top)
				ends = top + m.noteH
			}

			if m.footerH > 0 {
				top := ends + px(contentGapPx)
				if !fit(top, m.footerCardsH) {
					newTrailerPage()
					top = ends
				}
				e.drawFooterCards(cur, in, m, top)
				ends = top + m.footerCardsH

				top = ends + px(contentGapPx) + px(4)
				if !fit(top, m.closingH) {
					newTrailerPage()
					top = ends + px(4)
				}
				e.drawClosing(cur, in, m, top)
				ends = top + m.closingH

				top = ends + px(contentGapPx) + px(verifyGapPx)
				if !fit(top, m.verifyH) {
					newTrailerPage()
					top = ends + px(verifyGapPx)
				}
				e.drawVerify(cur, in, m, top)
				ends = top + m.verifyH
			}
			finish(cur, ends+px(contentPadBot))
			pages = append(pages, cur)
			break
		}

		finish(cur, m.cardBottom)
		pages = append(pages, cur)
		cur = &page{}
		e.drawContinuationChrome(cur, m)
		tableTop = m.cardY + px(1)
		avail = bottom - tableTop
		used = 0
		pageFirst = false
	}
	return pages, nil
}

func fragPadMin(kind rowKind, head bool) (padY, minPx float64) {
	switch kind {
	case rowParentTitle:
		return px(parentPadTopPx) + px(parentPadBotPx), 0
	case rowScope:
		return 2 * px(subRowPadPx), 0
	case rowPart:
		if head {
			return 2 * px(subRowPadPx), afterCellPx
		}
		return 2 * px(subRowPadPx), 0
	default:
		if head {
			return 2 * px(tdPadPx), afterCellPx
		}
		return 2 * px(tdPadPx), 0
	}
}

func (e *Engine) planFragment(lines []string, subs []subLine, kind rowKind, head bool, avail float64) (int, int, float64, error) {
	padY, minPx := fragPadMin(kind, head)
	height := func(nl, ns int) float64 {
		return rowHeightWithMin(lines[:nl], subs[:ns], padY, minPx)
	}
	fail := func() (int, int, float64, error) {
		return 0, 0, 0, fmt.Errorf("gpdf: no description line fits in %.2fpt", avail)
	}
	if len(lines)+len(subs) == 0 {
		return fail()
	}
	if len(lines) > 0 {
		if height(len(lines), 0) > avail {
			best := 0
			for a := 1; a <= len(lines); a++ {
				if height(a, 0) <= avail {
					best = a
				} else {
					break
				}
			}
			if best == 0 {
				return fail()
			}
			return best, 0, height(best, 0), nil
		}
		best := 0
		for b := 1; b <= len(subs); b++ {
			if height(len(lines), b) <= avail {
				best = b
			} else {
				break
			}
		}
		return len(lines), best, height(len(lines), best), nil
	}
	best := 0
	for b := 1; b <= len(subs); b++ {
		if height(0, b) <= avail {
			best = b
		} else {
			break
		}
	}
	if best == 0 {
		return fail()
	}
	return 0, best, height(0, best), nil
}

const descLinePx = 15.4

const afterCellPx = bodyPx * bodyLH

func (e *Engine) measureRows(in Input, m metrics) []rowBlock {
	descW := m.colX[m.cols.qty] - m.colX[m.cols.desc] - px(1) - 2*px(tdPadPx)
	subW := descW - px(subIndentPx)
	partW := m.colX[m.cols.qty] - m.colX[m.cols.desc] - px(1) - px(subRowIndentPx) - px(tdPadPx)
	partBulletW := partW - px(subBulletIndentPx)
	scopeW := m.colX[m.cols.last] - m.colX[m.cols.desc] - px(1) - px(subRowIndentPx) - px(tdPadPx)
	parentW := m.colX[m.cols.last] - m.colX[m.cols.desc] - px(1) - 2*px(tdPadPx)
	padY := 2 * px(tdPadPx)
	subPadY := 2 * px(subRowPadPx)
	parentPadY := px(parentPadTopPx) + px(parentPadBotPx)

	out := make([]rowBlock, 0, len(in.Items))
	for index, it := range in.Items {
		stripe := index%2 == 1
		lines := e.Wrap(it.DescMain, px(bodyPx), descW, false)
		var subs []subLine
		for _, s := range it.SubItems {
			for i, ln := range e.Wrap(s, px(bodyPx), subW, false) {
				subs = append(subs, subLine{text: ln, first: i == 0})
			}
		}

		if it.Package == nil {
			out = append(out, rowBlock{
				item: it, stripe: stripe, kind: rowMain, lines: lines, subs: subs,
				height: rowHeightWithMin(lines, subs, padY, afterCellPx),
			})
			for _, dl := range it.DescLines {
				plines := e.Wrap(dl.Text, px(bodyPx), scopeW, false)
				part := &Part{SubNo: dl.No, Desc: dl.Text}
				out = append(out, rowBlock{
					item: it, stripe: stripe, part: part, kind: rowScope, lines: plines,
					height: rowHeight(plines, nil, subPadY),
				})
			}
			continue
		}

		if it.Package.ShowPrices {
			titleLines := e.Wrap(it.DescMain, px(bodyPx), parentW, false)
			out = append(out, rowBlock{
				item: it, stripe: stripe, kind: rowParentTitle, lines: titleLines,
				height: rowHeight(titleLines, nil, parentPadY),
			})
			for i := range it.Package.Parts {
				part := &it.Package.Parts[i]
				plines := e.Wrap(part.Desc, px(bodyPx), partW, false)
				var bullets []subLine
				for _, b := range part.Bullets {
					for j, ln := range e.Wrap(b, px(bodyPx), partBulletW, false) {
						bullets = append(bullets, subLine{text: ln, first: j == 0})
					}
				}
				out = append(out, rowBlock{
					item: it, stripe: stripe, part: part, kind: rowPart, lines: plines, subs: bullets,
					height: rowHeightWithMin(plines, bullets, subPadY, afterCellPx),
				})
			}
			continue
		}

		out = append(out, rowBlock{
			item: it, stripe: stripe, kind: rowMain, lines: lines, subs: subs,
			height: rowHeightWithMin(lines, subs, padY, afterCellPx),
		})
		for i := range it.Package.Parts {
			part := &it.Package.Parts[i]
			plines := e.Wrap(part.Desc, px(bodyPx), scopeW, false)
			var bullets []subLine
			for _, b := range part.Bullets {
				for j, ln := range e.Wrap(b, px(bodyPx), scopeW-px(subBulletIndentPx), false) {
					bullets = append(bullets, subLine{text: ln, first: j == 0})
				}
			}
			out = append(out, rowBlock{
				item: it, stripe: stripe, part: part, kind: rowScope, lines: plines, subs: bullets,
				height: rowHeight(plines, bullets, subPadY),
			})
		}
	}
	return out
}

func rowHeight(lines []string, subs []subLine, padY float64) float64 {
	return rowHeightWithMin(lines, subs, padY, 0)
}

func rowHeightWithMin(lines []string, subs []subLine, padY float64, minPx float64) float64 {
	content := float64(len(lines)) * descLinePx
	if len(subs) > 0 {
		content += 6 + 3*float64(countItems(subs))
		content += float64(len(subs)) * descLinePx
	}
	if content < minPx {
		content = minPx
	}
	return math.Floor(content)*ptPerPx + padY + 2*px(1)
}

const (
	cardPadTop    = 9.75
	cardH3ToName  = 19.50
	cardNameToCpy = 12.00
	cardCpyToAddr = 16.50

	cardAfterAddr = 3.75
)

const (
	addrLineBox = 16 * ptPerPx
	addrEmpty   = 24 * ptPerPx
)

func (e *Engine) infoHeight(in Input, m metrics) float64 {
	recv := 2*px(1) + 2*px(cardPadY)
	recv += cardPadTop + cardH3ToName + cardNameToCpy + cardCpyToAddr
	n := 0
	if in.RecipientAddress != "" {
		n = len(e.Wrap(in.RecipientAddress, px(bodyPx),
			m.infoLeftW-2*px(1)-2*px(cardPadX), false))
	}
	addr := addrEmpty
	if n > 0 {
		addr = float64(n) * addrLineBox
	}
	recv += addr + cardAfterAddr
	stack := e.metaHeight(in, m) + metaStackGap + metaDecorFloor
	return maxF(recv, stack)
}

func (e *Engine) metaHeight(in Input, m metrics) float64 {
	rows := e.metaRows(in)
	if len(rows) == 0 {
		return 2*px(1) + 2*px(metaPadY)
	}
	valueX := m.infoRightW - px(1) - px(metaPadX)
	valueW := valueX - px(1) - px(metaPadX) - e.Width(longestLabel(rows), px(bodyPx), true)

	lines := 0
	for _, kv := range rows {
		n := len(e.Wrap(kv[1], px(bodyPx), valueW, false))
		if n == 0 {
			n = 1
		}
		lines += n
	}
	return 2*px(1) + 2*px(metaPadY) +
		float64(lines)*metaLineBox +
		float64(len(rows)-1)*px(metaGapY)
}

func countItems(subs []subLine) int {
	n := 0
	for _, sl := range subs {
		if sl.first {
			n++
		}
	}
	return n
}

type noteLine struct {
	spans  []note.Span
	marker string
	bullet bool
	gap    float64
}

func (e *Engine) noteLines(in Input, m metrics) []noteLine {
	doc := note.Parse(strings.TrimSpace(in.Note))
	if len(doc.Blocks) == 0 {
		return nil
	}
	w := m.innerW - px(noteAccentPx) - px(noteBorderPx) - 2*px(notePadX)

	var lines []noteLine
	var prevKind note.Kind
	for bi, block := range doc.Blocks {
		if bi > 0 {
			gap := 0.55 * float64(bodyPx)
			if prevKind == note.Paragraph && (block.Kind == note.Bullets || block.Kind == note.Numbers) {
				gap = 0.4 * float64(bodyPx)
			}
			lines = append(lines, noteLine{gap: px(gap)})
		}
		switch block.Kind {
		case note.Paragraph:
			if len(block.Items) == 0 {
				continue
			}
			for _, sourceLine := range block.Items[0].Lines {
				for _, spans := range e.wrapNoteSpans(sourceLine, w) {
					lines = append(lines, noteLine{spans: spans})
				}
			}
		case note.Bullets, note.Numbers:
			for ii, item := range block.Items {
				for li, sourceLine := range item.Lines {
					for wi, spans := range e.wrapNoteSpans(sourceLine, w-px(noteListIndentPx)) {
						line := noteLine{spans: spans}
						if li == 0 && wi == 0 {
							if block.Kind == note.Bullets {
								line.bullet = true
							} else {
								line.marker = fmt.Sprintf("%d.", block.Start+ii)
							}
						}
						lines = append(lines, line)
					}
				}
			}
		}
		prevKind = block.Kind
	}
	return lines
}

func (e *Engine) wrapNoteSpans(spans []note.Span, maxW float64) [][]note.Span {
	words := noteWords(spans)
	if len(words) == 0 {
		return [][]note.Span{{}}
	}
	spaceW := e.widthFor(" ", px(bodyPx), false, false)
	var lines [][]note.Span
	var cur []note.Span
	curW := 0.0
	for _, word := range words {
		wordW := e.noteWordWidth(word)
		if len(cur) == 0 {
			for _, span := range word {
				cur = appendNoteSpan(cur, span)
			}
			curW = wordW
			continue
		}
		if curW+spaceW+wordW <= maxW {
			cur = appendNoteSpan(cur, note.Span{Text: " "})
			for _, span := range word {
				cur = appendNoteSpan(cur, span)
			}
			curW += spaceW + wordW
			continue
		}
		lines = append(lines, cur)
		cur = nil
		for _, span := range word {
			cur = appendNoteSpan(cur, span)
		}
		curW = wordW
	}
	if len(cur) > 0 {
		lines = append(lines, cur)
	}
	if len(lines) == 0 {
		lines = append(lines, nil)
	}
	return lines
}

func noteWords(spans []note.Span) [][]note.Span {
	var words [][]note.Span
	var cur []note.Span
	flush := func() {
		if len(cur) > 0 {
			words = append(words, cur)
			cur = nil
		}
	}
	for _, span := range spans {
		parts := strings.Split(span.Text, " ")
		for i, part := range parts {
			if i > 0 {
				flush()
			}
			if part != "" {
				cur = appendNoteSpan(cur, note.Span{Text: part, Bold: span.Bold, Italic: span.Italic})
			}
		}
	}
	flush()
	return words
}

func appendNoteSpan(spans []note.Span, span note.Span) []note.Span {
	if span.Text == "" {
		return spans
	}
	if n := len(spans); n > 0 && spans[n-1].Bold == span.Bold && spans[n-1].Italic == span.Italic {
		spans[n-1].Text += span.Text
		return spans
	}
	return append(spans, span)
}

func (e *Engine) noteWordWidth(word []note.Span) float64 {
	total := 0.0
	for _, span := range word {
		total += e.widthFor(span.Text, px(bodyPx), span.Bold, span.Italic)
	}
	return total
}

func (e *Engine) noteHeight(in Input, m metrics) float64 {
	lines := e.noteLines(in, m)
	if len(lines) == 0 {
		return 0
	}
	var gaps float64
	content := 0
	for _, line := range lines {
		gaps += line.gap
		if len(line.spans) > 0 || line.marker != "" || line.bullet {
			content++
		}
	}
	return 2*px(noteBorderPx) + 2*px(notePadY) +
		px(noteLabelPx)*bodyLH + px(noteLabelGapPx) +
		gaps + float64(content)*px(bodyPx)*bodyLH
}

func (e *Engine) tncHeight(in Input, w float64) float64 {
	inner := w - 2*px(1) - 2*px(footPadPx)
	h := px(12)*bodyLH + px(tncMarginH3)
	lines := 0
	for _, t := range in.Terms {
		lines += len(e.Wrap(t, px(bodyPx), inner, false))
	}
	h += float64(lines)*px(bodyPx)*bodyLH + float64(maxInt(0, len(in.Terms)-1))*px(tncPPGap)
	h += 2*px(1) + 2*px(footPadPx)
	return h
}

func (e *Engine) totalsHeight(rows []totalRow) float64 {
	h := 2*px(1) + 2*px(footPadPx)
	for i, rw := range rows {
		if i > 0 {
			h += px(totalsGap)
		}
		if rw.grand {
			h += px(2) + px(grandPadTop) + px(12)*bodyLH
			continue
		}
		h += px(bodyPx) * bodyLH
	}
	return h
}

func maxF(a, b float64) float64 {
	if a > b {
		return a
	}
	return b
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

func verifyHeight(in Input) float64 {
	if len(in.QRPNG) == 0 {
		return px(10)*1.5 + 2*px(10) + 2*px(1)
	}
	return px(qrCardPx)
}

func (e *Engine) metaRows(in Input) [][2]string {
	return [][2]string{
		{in.Labels.MetaQuotationNo, in.QuoteNumber},
		{in.Labels.MetaIssueDate, in.Date},
		{in.Labels.MetaValidUntil, in.ValidUntil},
		{in.Labels.MetaRevision, in.Revision},
	}
}

func longestLabel(rows [][2]string) string {
	longest := ""
	for _, kv := range rows {
		if len(kv[0]) > len(longest) {
			longest = kv[0]
		}
	}
	return longest
}
