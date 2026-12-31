package gpdf

import (
	"fmt"
	"strings"

	"github.com/gpdf-dev/gpdf/document"
	"github.com/gpdf-dev/gpdf/document/render"
	"github.com/gpdf-dev/gpdf/pdf"

	"vera-app/backend/currency"
	"vera-app/backend/labels"
	"vera-app/backend/render/quotation"
)

const (
	bodyBaselineOffset    = 9.0
	subNumBaselineOffset  = 9.0 * 10.0 / 11.0
	h1BaselineOffset      = 19.5
	addrBaselineOffset    = 9.0
	addrPitch             = 12.75
	eyebrowBaselineOffset = 9.75
	centerBaselineOffset  = 2.44

	verifyLastBaseline = 9.915

	headBaselineOffset = 21.19
)

const (
	bulletSize   = 3.0
	bulletGap    = 7.5
	bulletCentre = 2.6
)

func (e *Engine) drawPage(r *render.PDFRenderer, pg *page, gradSent, clipSent [3]uint8) ([]gradient, error) {
	var grads []gradient
	for _, p := range pg.prims {
		switch v := p.(type) {
		case box:
			g, err := e.drawBox(r, v, gradSent, clipSent)
			if err != nil {
				return nil, err
			}
			if g != nil {
				grads = append(grads, *g)
			}
		case run:
			if err := e.drawRun(r, v); err != nil {
				return nil, err
			}
		case picture:
			if err := drawPicture(r, v); err != nil {
				return nil, err
			}
		}
	}
	return grads, nil
}

func (e *Engine) drawBox(r *render.PDFRenderer, b box, gradSent, clipSent [3]uint8) (*gradient, error) {
	fill := colorOf(b.fill)
	stroke := colorOf(b.stroke)

	clipped := b.clip != nil
	if clipped {
		fill = rgbOf(clipSent[0], clipSent[1], clipSent[2])
	}

	var g *gradient
	if b.gradient != nil {
		fill = rgbOf(gradSent[0], gradSent[1], gradSent[2])
		g = &gradient{
			x0: b.x, y0: b.y, w: b.w, h: b.h,
			c0: b.gradient.c0, c1: b.gradient.c1, pageH: PageH,
		}
	}
	if fill == nil && stroke == nil {
		return g, nil
	}

	if b.path != nil || b.radius > 0 {
		path := roundedPath(b.x, b.y, b.w, b.h, b.radius, b.radius, b.radius, b.radius)
		if b.path != nil {
			path = *b.path
		}
		if err := r.RenderPath(path, render.PathStyle{
			FillColor:   fill,
			StrokeColor: stroke,
			StrokeWidth: b.lw,
		}); err != nil {
			return nil, fmt.Errorf("rounded box: %w", err)
		}
	} else {
		if err := r.RenderRect(
			document.Rectangle{X: b.x, Y: b.y, Width: b.w, Height: b.h},
			render.RectStyle{
				FillColor:   fill,
				StrokeColor: stroke,
				StrokeWidth: b.lw,
			}); err != nil {
			return nil, fmt.Errorf("rect: %w", err)
		}
	}
	return g, nil
}

func (e *Engine) drawRun(r *render.PDFRenderer, ru run) error {
	if ru.text == "" {
		return nil
	}
	family := "inter"
	if ru.bold {
		family = "interb"
	}
	if ru.italic {
		family = "interi"
	}
	col := derefColor(colorOf(ru.color))

	if ru.tracking == 0 {
		return r.RenderText(ru.text,
			document.Point{X: ru.x, Y: ru.baseline - ru.size},
			document.Style{
				FontFamily: family,
				FontSize:   ru.size,
				Color:      col,
			})
	}

	for i, g := range e.shapeFor(ru.bold, ru.italic).Shape(ru.text, ru.size) {
		if g.text == "" {
			continue
		}
		if err := r.RenderText(g.text,
			document.Point{X: ru.x + g.dx + ru.tracking*float64(i), Y: ru.baseline - ru.size},
			document.Style{
				FontFamily: family,
				FontSize:   ru.size,
				Color:      col,
			}); err != nil {
			return fmt.Errorf("glyph %q: %w", g.text, err)
		}
	}
	return nil
}

func drawPicture(r *render.PDFRenderer, im picture) error {
	if len(im.data) == 0 {
		return nil
	}
	w, h := pngSize(im.data)
	return r.RenderImage(document.ImageSource{
		Data:   im.data,
		Format: document.ImagePNG,
		Width:  w,
		Height: h,
	}, document.Point{X: im.x, Y: im.y}, document.Size{Width: im.w, Height: im.h})
}

func roundedPath(x, y, w, h float64, tl, tr, br, bl float64) document.Path {
	r := [4]float64{tl, tr, br, bl}
	for i := range r {
		ew, eh := w, h
		if i%2 == 1 {
			ew, eh = h, w
		}
		r[i] = minF(r[i], minF(ew/2, eh/2))
	}
	k := func(v float64) float64 { return 0.5523 * v }
	left, right, top, bot := x, x+w, y, y+h

	pt := func(a, b float64) document.Point { return document.Point{X: a, Y: b} }
	seg := func(op document.PathOp, ps ...document.Point) document.PathSegment {
		return document.PathSegment{Op: op, Points: ps}
	}
	corner := func(op document.PathOp, c1, c2, end document.Point) document.PathSegment {
		return seg(op, c1, c2, end)
	}

	segs := []document.PathSegment{seg(document.PathMoveTo, pt(left+r[0], top))}
	segs = append(segs, seg(document.PathLineTo, pt(right-r[1], top)))
	if r[1] > 0 {
		segs = append(segs, corner(document.PathCurveTo,
			pt(right-r[1]+k(r[1]), top), pt(right, top+r[1]-k(r[1])), pt(right, top+r[1])))
	}
	segs = append(segs, seg(document.PathLineTo, pt(right, bot-r[2])))
	if r[2] > 0 {
		segs = append(segs, corner(document.PathCurveTo,
			pt(right, bot-r[2]+k(r[2])), pt(right-r[2]+k(r[2]), bot), pt(right-r[2], bot)))
	}
	segs = append(segs, seg(document.PathLineTo, pt(left+r[3], bot)))
	if r[3] > 0 {
		segs = append(segs, corner(document.PathCurveTo,
			pt(left+r[3]-k(r[3]), bot), pt(left, bot-r[3]+k(r[3])), pt(left, bot-r[3])))
	}
	segs = append(segs, seg(document.PathLineTo, pt(left, top+r[0])))
	if r[0] > 0 {
		segs = append(segs, corner(document.PathCurveTo,
			pt(left, top+r[0]-k(r[0])), pt(left+r[0]-k(r[0]), top), pt(left+r[0], top)))
	}
	segs = append(segs, seg(document.PathClose))
	return document.Path{Segments: segs}
}

func discPath(cx, cy, d float64) *document.Path {
	r := d / 2
	k := 0.5523 * r
	pt := func(x, y float64) document.Point { return document.Point{X: x, Y: y} }
	seg := func(op document.PathOp, ps ...document.Point) document.PathSegment {
		return document.PathSegment{Op: op, Points: ps}
	}
	return &document.Path{Segments: []document.PathSegment{
		seg(document.PathMoveTo, pt(cx-r, cy)),
		seg(document.PathCurveTo, pt(cx-r, cy-k), pt(cx-k, cy-r), pt(cx, cy-r)),
		seg(document.PathCurveTo, pt(cx+k, cy-r), pt(cx+r, cy-k), pt(cx+r, cy)),
		seg(document.PathCurveTo, pt(cx+r, cy+k), pt(cx+k, cy+r), pt(cx, cy+r)),
		seg(document.PathCurveTo, pt(cx-k, cy+r), pt(cx-r, cy+k), pt(cx-r, cy)),
		seg(document.PathClose),
	}}
}

func minF(a, b float64) float64 {
	if a < b {
		return a
	}
	return b
}

func (e *Engine) drawPageChrome(p *page, in Input, m metrics) {
	e.drawRibbon(p, m)
	e.drawBrand(p, in, m)
	e.drawEyebrow(p, in, m)
	e.drawInfoRow(p, in, m)
	e.drawSubject(p, in, m)
}

func (e *Engine) drawContinuationChrome(p *page, m metrics) {}

func (e *Engine) cardFor(p *page, m metrics, bottom float64) []any {
	h := bottom - m.cardY
	return []any{
		box{x: m.cardX, y: m.cardY, w: m.cardW, h: h, fill: e.pal.Paper},
		box{x: m.cardX, y: m.cardY, w: m.cardW, h: px(1), fill: e.pal.Edge},
		box{x: m.cardX, y: bottom - px(1), w: m.cardW, h: px(1), fill: e.pal.Edge},
		box{x: m.cardX, y: m.cardY, w: px(1), h: h, fill: e.pal.Edge},
		box{x: m.cardX + m.cardW - px(1), y: m.cardY, w: px(1), h: h, fill: e.pal.Edge},
	}
}

func (e *Engine) drawRibbon(p *page, m metrics) {
	p.add(box{
		x: m.cardX + px(1), y: m.cardY + px(1),
		w: m.cardW - 2*px(1), h: px(ribbonH),
		gradient: &ramp{c0: e.pal.Deep, c1: e.pal.Accent},
	})
}

func (e *Engine) drawBrand(p *page, in Input, m metrics) {
	top := m.cardY + px(1) + px(ribbonH) + px(leadPadYTop)

	h1W := m.innerW - px(86) - px(16)
	by := top + h1BaselineOffset
	for _, line := range e.Wrap(in.CompanyName, px(h1SizePx), h1W, false) {
		p.add(run{
			x: m.innerX, baseline: by,
			size: px(h1SizePx), text: line, bold: true, color: e.pal.Accent,
		})
		by += px(h1SizePx) * 1.05
	}
	addrLines := e.Wrap(strings.Join(in.CompanyAddress, " "), px(leadPSizePx), px(brandMaxW), false)
	for i, line := range addrLines {
		p.add(run{
			x:        m.innerX,
			baseline: top + leadAddrFirstBaseline + float64(i)*addrPitch,
			size:     px(leadPSizePx), text: line, color: e.pal.Secondary,
		})
	}
	if len(in.LogoPNG) > 0 {
		size := px(86)
		p.add(picture{
			x: m.innerX + m.innerW - size, y: top,
			w: size, h: size, data: in.LogoPNG,
		})
	}

	headingLines := len(e.Wrap(in.CompanyName, px(h1SizePx), h1W, false))
	textBottom := top + leadAddrFirstBaseline +
		float64(maxInt(0, headingLines-1))*px(h1SizePx)*1.05 +
		float64(maxInt(0, len(addrLines)-1))*addrPitch + px(4)
	logoBottom := top + px(86)
	band := textBottom
	if logoBottom > band {
		band = logoBottom
	}
	p.add(box{
		x: m.cardX + px(1), y: band + px(leadPadYBot),
		w: m.cardW - 2*px(1), h: px(1), fill: e.pal.Rule,
	})
}

const leadAddrFirstBaseline = 39.75

func (e *Engine) drawEyebrow(p *page, in Input, m metrics) {
	top := m.eyebrowTop
	title := in.Labels.DocTitle
	p.add(run{
		x: m.innerX, baseline: top + eyebrowBaselineOffset,
		size: px(eyebrowPx), text: title, bold: true,
		color: e.pal.Deep, tracking: px(eyebrowTrack * eyebrowPx),
	})
	labelW := e.eyebrowLabelWidth(title)
	ruleX := m.innerX + labelW + px(12)
	if w := m.innerX + m.innerW - ruleX; w > 0 {
		p.add(box{
			x: ruleX, y: top + (eyebrowLineBox-px(1))/2,
			w: w, h: px(1), fill: e.pal.Edge,
		})
	}
}

func (e *Engine) eyebrowLabelWidth(title string) float64 {
	if title == labels.DefaultLabels().DocTitle {
		return eyebrowLabelW
	}
	track := px(eyebrowTrack * eyebrowPx)
	return eyebrowLabelW + e.WidthTracked(title, px(eyebrowPx), true, track) -
		e.WidthTracked(labels.DefaultLabels().DocTitle, px(eyebrowPx), true, track)
}

func (e *Engine) drawInfoRow(p *page, in Input, m metrics) {
	top := m.contentTopY
	leftW := m.infoLeftW
	rightW := m.infoRightW
	rightX := m.innerX + leftW + px(metaGapX)
	h := m.infoH

	p.add(box{
		x: m.innerX, y: top, w: leftW, h: h,
		fill: e.pal.Surface, stroke: e.pal.Edge, lw: px(1), radius: px(cardRadiusPx),
	})
	ix := m.innerX + px(1) + px(cardPadX)
	by := top + px(1) + px(cardPadY) + cardPadTop
	p.add(run{x: ix, baseline: by, size: px(12), text: in.Labels.RecipientHeading, bold: true, color: e.pal.Accent})
	by += cardH3ToName
	p.add(run{x: ix, baseline: by, size: px(13), text: in.RecipientName, bold: true, color: e.pal.Deep})
	by += cardNameToCpy
	p.add(run{x: ix, baseline: by, size: px(bodyPx), text: in.RecipientCompany, bold: true, color: e.pal.Ink})
	by += cardCpyToAddr
	p.add(run{x: ix, baseline: by, size: px(bodyPx), text: "Address:", bold: true, color: e.pal.Ink})
	if in.RecipientAddress != "" {
		by += addrLineBox
		for _, line := range e.Wrap(in.RecipientAddress, px(bodyPx),
			leftW-2*px(1)-2*px(cardPadX), false) {
			p.add(run{x: ix, baseline: by, size: px(bodyPx), text: line, color: e.pal.Ink})
			by += addrLineBox
		}
	}

	metaH := e.metaHeight(in, m)
	p.add(box{
		x: rightX, y: top, w: rightW, h: metaH,
		fill: e.pal.Surface, stroke: e.pal.Edge, lw: px(1), radius: px(cardRadiusPx),
	})
	mx := rightX + px(1) + px(metaPadX)
	my := top + px(1) + px(metaPadY)
	valueX := rightX + rightW - px(1) - px(metaPadX)
	rows := e.metaRows(in)
	valueW := valueX - mx - e.Width(longestLabel(rows), px(bodyPx), true)
	for i, kv := range rows {
		lines := e.Wrap(kv[1], px(bodyPx), valueW, false)
		if len(lines) == 0 {
			lines = []string{""}
		}
		p.add(run{x: mx, baseline: my + bodyBaselineOffset, size: px(bodyPx), text: kv[0], bold: true, color: e.pal.Deep})
		for j, line := range lines {
			vw := e.Width(line, px(bodyPx), true)
			p.add(run{x: valueX - vw, baseline: my + float64(j)*metaLineBox + bodyBaselineOffset,
				size: px(bodyPx), text: line, bold: true, color: e.pal.Emphasis})
		}
		my += float64(len(lines)) * metaLineBox
		if i < len(rows)-1 {
			my += px(metaGapY)
		}
	}

	if d := h - metaH - metaStackGap; d > 0 {
		p.add(box{
			x: rightX, y: top + metaH + metaStackGap, w: rightW, h: d,
			stroke: e.pal.Edge, lw: px(1), radius: px(cardRadiusPx),
			gradient: &ramp{c0: e.pal.Decor0, c1: e.pal.Decor1},
		})
	}
}

func (e *Engine) drawSubject(p *page, in Input, m metrics) {
	y := m.subjectY + px(1)
	h := m.subjectH - 2*px(1)
	lblW := px(subjectLblPx)
	clip := even(m.innerX+px(1), y, m.innerW-2*px(1), h, px(cardRadiusPx))

	p.add(box{
		x: m.innerX, y: m.subjectY, w: m.innerW, h: m.subjectH,
		fill: e.pal.Surface, stroke: e.pal.Edge, lw: px(1), radius: px(cardRadiusPx),
	})
	p.add(box{x: m.innerX + px(1), y: y, w: lblW, h: h, fill: e.pal.Deep, clip: clip})
	p.add(box{x: m.innerX + px(1) + lblW, y: y, w: m.innerW - 2*px(1) - lblW, h: h,
		fill: e.pal.Surface, clip: clip})

	midY := m.subjectY + m.subjectH/2

	lbl := in.Labels.Subject
	lblLines := e.Wrap(lbl, px(bodyPx), subjectLabelW(m), false)
	lblTop := midY + centerBaselineOffset -
		float64(len(lblLines)-1)*px(bodyPx)*bodyLH/2
	for i, line := range lblLines {
		p.add(run{
			x:        m.innerX + px(1) + (lblW-e.Width(line, px(bodyPx), true))/2,
			baseline: lblTop + float64(i)*px(bodyPx)*bodyLH,
			size:     px(bodyPx), text: line, bold: true, color: e.pal.Paper,
		})
	}
	valX := m.innerX + px(1) + lblW + px(cardPadX)
	valW := subjectValueW(m)
	lines := e.Wrap(in.Subject, px(bodyPx), valW, true)
	top := midY + centerBaselineOffset -
		float64(len(lines)-1)*px(bodyPx)*bodyLH/2
	for i, line := range lines {
		p.add(run{
			x:        valX,
			baseline: top + float64(i)*px(bodyPx)*bodyLH,
			size:     px(bodyPx), text: line, bold: true, color: e.pal.Emphasis,
		})
	}
}

func (e *Engine) drawTableHead(p *page, m metrics, clip *clipRegion, top float64, in Input) {
	h := headRowH

	p.add(box{x: m.tableX, y: top, w: m.tableW, h: h, fill: e.pal.Deep, clip: clip})
	for i := 0; i < m.cols.last; i++ {
		x := m.colX[i]
		if i > 0 {
			x += px(1)
		}
		p.add(box{x: x, y: top, w: m.colX[i+1] - x, h: px(1), fill: e.pal.Edge, clip: clip})
	}
	for i := 1; i < m.cols.last; i++ {
		p.add(box{x: m.colX[i], y: top, w: px(1), h: h, fill: e.pal.Rule, clip: clip})
	}
	tableSides(p, m, clip, top, h, e.pal.Edge)
	headers := HeadLabels(in.Labels, in.Currency)
	for i, lbl := range headers {
		p.add(run{
			x:        m.colX[i] + (m.colX[i+1]-m.colX[i]-e.Width(lbl, px(10), true))/2,
			baseline: top + headBaselineOffset,
			size:     px(10), text: lbl, bold: true, color: e.pal.Paper,
		})
	}
	p.add(box{x: m.tableX, y: top + h, w: m.tableW, h: px(1), fill: e.pal.Rule, clip: clip})
}

func tableSides(p *page, m metrics, clip *clipRegion, top, h float64, colour string) {
	p.add(box{x: m.tableX, y: top, w: px(1), h: h, fill: colour, clip: clip})
	p.add(box{x: m.tableX + m.tableW - px(1), y: top, w: px(1), h: h, fill: colour, clip: clip})
}

func (e *Engine) drawTableRow(p *page, m metrics, clip *clipRegion, top float64, rb rowBlock, isEven bool) {
	switch rb.kind {
	case rowParentTitle:
		e.drawMergedRow(p, m, clip, top, rb, isEven, parentPadTopPx, true)
	case rowScope:
		e.drawMergedRow(p, m, clip, top, rb, isEven, subRowPadPx, false)
	case rowPart:
		e.drawPartRow(p, m, clip, top, rb, isEven)
	default:
		e.drawMainRow(p, m, clip, top, rb, isEven)
	}
}

func (e *Engine) drawTableRowCont(p *page, m metrics, clip *clipRegion, top float64, rb rowBlock, isEven bool) {
	switch rb.kind {
	case rowParentTitle:
		e.drawMergedRowCont(p, m, clip, top, rb, isEven, parentPadTopPx, true)
	case rowScope:
		e.drawMergedRowCont(p, m, clip, top, rb, isEven, subRowPadPx, false)
	case rowPart:
		e.drawPartRowCont(p, m, clip, top, rb, isEven)
	default:
		e.drawMainRowCont(p, m, clip, top, rb, isEven)
	}
}

func (e *Engine) drawMainRowCont(p *page, m metrics, clip *clipRegion, top float64, rb rowBlock, isEven bool) {
	h := rb.height
	bodyH := h - px(1)
	if isEven {
		for i := 0; i < m.cols.last; i++ {
			p.add(box{
				x: m.colX[i] + px(1), y: top,
				w: m.colX[i+1] - m.colX[i] - px(1), h: bodyH,
				fill: e.pal.Surface, clip: clip,
			})
		}
	}
	for i := 1; i < m.cols.last; i++ {
		p.add(box{x: m.colX[i], y: top, w: px(1), h: bodyH, fill: e.pal.Rule, clip: clip})
	}
	tableSides(p, m, clip, top, bodyH, e.pal.Rule)
	p.add(box{x: m.tableX, y: top + bodyH, w: m.tableW, h: px(1), fill: e.pal.Rule, clip: clip})

	dx := m.colX[1] + px(tdPadPx)
	subTextX := dx + px(subIndentPx)
	dy := top + px(tdPadPx) + bodyBaselineOffset
	for _, line := range rb.lines {
		p.add(run{x: dx, baseline: dy, size: px(bodyPx), text: line, color: e.pal.Ink})
		dy += descLineH
	}
	e.drawBullets(p, subTextX, dy, rb.subs, e.pal.Ink)
}

func (e *Engine) drawPartRowCont(p *page, m metrics, clip *clipRegion, top float64, rb rowBlock, isEven bool) {
	h := rb.height
	bodyH := h - px(1)

	if isEven {
		for i := 0; i < m.cols.last; i++ {
			p.add(box{
				x: m.colX[i] + px(1), y: top,
				w: m.colX[i+1] - m.colX[i] - px(1), h: bodyH,
				fill: e.pal.Surface, clip: clip,
			})
		}
	}
	for i := 1; i < m.cols.last; i++ {
		p.add(box{x: m.colX[i], y: top, w: px(1), h: bodyH, fill: e.pal.Rule, clip: clip})
	}
	tableSides(p, m, clip, top, bodyH, e.pal.Rule)
	p.add(box{x: m.tableX, y: top + bodyH, w: m.tableW, h: px(1), fill: e.pal.Rule, clip: clip})

	p.add(box{
		x: m.colX[1] + px(1) + px(railLeftPx), y: top + px(1),
		w: px(railWidthPx), h: bodyH - px(1),
		fill: e.pal.Rail, clip: clip,
	})

	dx := m.colX[1] + px(1) + px(subRowIndentPx)
	bulletX := dx + px(subBulletIndentPx)
	dy := top + px(subRowPadPx) + bodyBaselineOffset
	for _, line := range rb.lines {
		p.add(run{x: dx, baseline: dy, size: px(bodyPx), text: line, color: e.pal.SubInk})
		dy += descLineH
	}
	e.drawBullets(p, bulletX, dy, rb.subs, e.pal.SubInk)
}

func (e *Engine) drawMergedRowCont(p *page, m metrics, clip *clipRegion, top float64, rb rowBlock, isEven bool, padTopPx float64, title bool) {
	bodyH := rb.height - px(1)

	if isEven {
		p.add(box{
			x: m.tableX + px(1), y: top,
			w: m.tableW - 2*px(1), h: bodyH,
			fill: e.pal.Surface, clip: clip,
		})
	}
	tableSides(p, m, clip, top, bodyH, e.pal.Rule)
	p.add(box{x: m.tableX, y: top + bodyH, w: m.tableW, h: px(1), fill: e.pal.Rule, clip: clip})
	p.add(box{x: m.colX[1], y: top, w: px(1), h: bodyH, fill: e.pal.Rule, clip: clip})

	if !title {
		p.add(box{
			x: m.colX[1] + px(1) + px(railLeftPx), y: top + px(1),
			w: px(railWidthPx), h: bodyH - px(1),
			fill: e.pal.Rail, clip: clip,
		})
	}

	textColor := e.pal.Ink
	indent := float64(tdPadPx)
	if !title {
		textColor = e.pal.SubInk
		indent = subRowIndentPx
	}
	dx := m.colX[1] + px(1) + px(indent)
	dy := top + px(padTopPx) + bodyBaselineOffset
	for _, line := range rb.lines {
		p.add(run{x: dx, baseline: dy, size: px(bodyPx), text: line, color: textColor})
		dy += descLineH
	}
	if !title {
		e.drawBullets(p, dx+px(subBulletIndentPx), dy, rb.subs, e.pal.SubInk)
	}
}

func (e *Engine) drawBullets(p *page, textX, dy float64, subs []subLine, color string) {
	if len(subs) == 0 {
		return
	}
	markerX := textX - bulletGap - bulletSize
	dy += px(subGapPx)
	for i, sl := range subs {
		if sl.first {
			p.add(box{
				x: markerX, y: dy - bulletCentre,
				w: bulletSize, h: bulletSize,
				fill: color, path: discPath(markerX+bulletSize/2, dy-bulletCentre+bulletSize/2, bulletSize),
			})
		}
		p.add(run{
			x: textX, baseline: dy, size: px(bodyPx),
			text: sl.text, color: color,
		})
		if i > 0 && sl.first {
			dy += px(liMarginPx)
		}
		dy += descLineH
	}
}

func (e *Engine) drawMergedRow(p *page, m metrics, clip *clipRegion, top float64, rb rowBlock, isEven bool, padTopPx float64, title bool) {
	bodyH := rb.height - px(1)

	if isEven {
		p.add(box{
			x: m.tableX + px(1), y: top,
			w: m.tableW - 2*px(1), h: bodyH,
			fill: e.pal.Surface, clip: clip,
		})
	}
	tableSides(p, m, clip, top, bodyH, e.pal.Rule)
	p.add(box{x: m.tableX, y: top + bodyH, w: m.tableW, h: px(1), fill: e.pal.Rule, clip: clip})
	p.add(box{x: m.colX[1], y: top, w: px(1), h: bodyH, fill: e.pal.Rule, clip: clip})

	if title {
		num := itoa(rb.item.No)
		p.add(run{
			x:        m.colX[0] + (m.colX[1]-m.colX[0]-e.Width(num, px(bodyPx), false))/2,
			baseline: centeredBlockTop(top, bodyH, px(padTopPx), 1) + bodyBaselineOffset,
			size:     px(bodyPx), text: num, color: e.pal.Ink,
		})
	} else {
		e.drawSubNumber(p, m, top, bodyH, px(padTopPx), rb.part.SubNo)
		p.add(box{
			x: m.colX[1] + px(1) + px(railLeftPx), y: top + px(1),
			w: px(railWidthPx), h: bodyH - px(1),
			fill: e.pal.Rail, clip: clip,
		})
	}

	textColor := e.pal.Ink
	indent := float64(tdPadPx)
	if !title {
		textColor = e.pal.SubInk
		indent = subRowIndentPx
	}
	dx := m.colX[1] + px(1) + px(indent)
	dy := top + px(padTopPx) + bodyBaselineOffset
	for _, line := range rb.lines {
		p.add(run{x: dx, baseline: dy, size: px(bodyPx), text: line, color: textColor})
		dy += descLineH
	}
	if !title {
		e.drawBullets(p, dx+px(subBulletIndentPx), dy, rb.subs, e.pal.SubInk)
	}
}

func centeredBlockTop(top, bodyH, padY, lineCount float64) float64 {
	inner := bodyH - 2*padY
	block := lineCount * descLineH
	offset := (inner - block) / 2
	if offset < 0 {
		offset = 0
	}
	return top + padY + offset
}

func (e *Engine) drawSubNumber(p *page, m metrics, top, bodyH, padY float64, number string) {
	p.add(run{
		x:        m.colX[0] + (m.colX[1]-m.colX[0]-e.Width(number, px(subNumPx), false))/2,
		baseline: centeredBlockTop(top, bodyH, padY, 1) + subNumBaselineOffset,
		size:     px(subNumPx), text: number, color: e.pal.SubNo,
	})
}

func (e *Engine) drawPriceCell(p *page, m metrics, col int, top, bodyH float64, text, ink string) {
	if text == "" {
		return
	}
	trackW := m.colX[col+1] - m.colX[col] - px(1) - 2*px(tdPadPx)
	sizePx := quotation.PriceSizePx(text)
	w := e.Width(text, px(sizePx), false)
	p.add(run{
		x:        m.colX[col] + px(1) + px(tdPadPx) + (trackW-w)/2,
		baseline: centeredBlockTop(top, bodyH, px(tdPadPx), 1) + bodyBaselineOffset*sizePx/bodyPx,
		size:     px(sizePx), text: text, color: ink,
	})
}

func (e *Engine) drawPartRow(p *page, m metrics, clip *clipRegion, top float64, rb rowBlock, isEven bool) {
	h := rb.height
	bodyH := h - px(1)

	if isEven {
		for i := 0; i < m.cols.last; i++ {
			p.add(box{
				x: m.colX[i] + px(1), y: top,
				w: m.colX[i+1] - m.colX[i] - px(1), h: bodyH,
				fill: e.pal.Surface, clip: clip,
			})
		}
	}
	for i := 1; i < m.cols.last; i++ {
		p.add(box{x: m.colX[i], y: top, w: px(1), h: bodyH, fill: e.pal.Rule, clip: clip})
	}
	tableSides(p, m, clip, top, bodyH, e.pal.Rule)
	p.add(box{x: m.tableX, y: top + bodyH, w: m.tableW, h: px(1), fill: e.pal.Rule, clip: clip})

	e.drawSubNumber(p, m, top, bodyH, px(subRowPadPx), rb.part.SubNo)

	p.add(box{
		x: m.colX[1] + px(1) + px(railLeftPx), y: top + px(1),
		w: px(railWidthPx), h: bodyH - px(1),
		fill: e.pal.Rail, clip: clip,
	})

	dx := m.colX[1] + px(1) + px(subRowIndentPx)
	bulletX := dx + px(subBulletIndentPx)
	dy := top + px(subRowPadPx) + bodyBaselineOffset
	for _, line := range rb.lines {
		p.add(run{x: dx, baseline: dy, size: px(bodyPx), text: line, color: e.pal.SubInk})
		dy += descLineH
	}
	e.drawBullets(p, bulletX, dy, rb.subs, e.pal.SubInk)

	cell := func(i int, text, colour string) {
		if text == "" {
			return
		}
		trackW := m.colX[i+1] - m.colX[i] - px(1) - 2*px(tdPadPx)
		lines := e.Wrap(text, px(bodyPx), trackW, false)
		cy := centeredBlockTop(top, bodyH, px(subRowPadPx), float64(len(lines))) + bodyBaselineOffset
		for _, line := range lines {
			p.add(run{
				x:        m.colX[i] + px(1) + px(tdPadPx) + (trackW-e.Width(line, px(bodyPx), false))/2,
				baseline: cy,
				size:     px(bodyPx), text: line, color: colour,
			})
			cy += descLineH
		}
	}
	cell(m.cols.qty, rb.part.Qty, e.pal.SubInk)
	cell(m.cols.uom, rb.part.UoM, e.pal.SubInk)
	e.drawPriceCell(p, m, m.cols.unit, top, bodyH, rb.part.UnitPrice, e.pal.SubInk)
	e.drawPriceCell(p, m, m.cols.after, top, bodyH, rb.part.Disc, e.pal.SubInk)
	e.drawPriceCell(p, m, m.cols.total, top, bodyH, rb.part.Total, e.pal.SubInk)
}

func (e *Engine) drawMainRow(p *page, m metrics, clip *clipRegion, top float64, rb rowBlock, isEven bool) {
	h := rb.height

	bodyH := h - px(1)
	if isEven {
		for i := 0; i < m.cols.last; i++ {
			p.add(box{
				x: m.colX[i] + px(1), y: top,
				w: m.colX[i+1] - m.colX[i] - px(1), h: bodyH,
				fill: e.pal.Surface, clip: clip,
			})
		}
	}
	for i := 1; i < m.cols.last; i++ {
		p.add(box{x: m.colX[i], y: top, w: px(1), h: bodyH, fill: e.pal.Rule, clip: clip})
	}
	tableSides(p, m, clip, top, bodyH, e.pal.Rule)
	p.add(box{x: m.tableX, y: top + bodyH, w: m.tableW, h: px(1), fill: e.pal.Rule, clip: clip})

	num := itoa(rb.item.No)
	p.add(run{
		x:        m.colX[0] + (m.colX[1]-m.colX[0]-e.Width(num, px(bodyPx), false))/2,
		baseline: centeredBlockTop(top, bodyH, px(tdPadPx), 1) + bodyBaselineOffset,
		size:     px(bodyPx), text: num, color: e.pal.Ink,
	})

	dx := m.colX[1] + px(tdPadPx)
	subTextX := dx + px(subIndentPx)
	dy := top + px(tdPadPx) + bodyBaselineOffset
	for _, line := range rb.lines {
		p.add(run{x: dx, baseline: dy, size: px(bodyPx), text: line, color: e.pal.Ink})
		dy += descLineH
	}
	e.drawBullets(p, subTextX, dy, rb.subs, e.pal.Ink)

	cell := func(i int, text, colour string) {
		if text == "" {
			return
		}
		trackW := m.colX[i+1] - m.colX[i] - px(1) - 2*px(tdPadPx)
		lines := e.Wrap(text, px(bodyPx), trackW, false)
		cy := centeredBlockTop(top, bodyH, px(tdPadPx), float64(len(lines))) + bodyBaselineOffset
		for _, line := range lines {
			p.add(run{
				x:        m.colX[i] + px(1) + px(tdPadPx) + (trackW-e.Width(line, px(bodyPx), false))/2,
				baseline: cy,
				size:     px(bodyPx), text: line, color: colour,
			})
			cy += descLineH
		}
	}
	cell(m.cols.qty, rb.item.Qty, e.pal.Ink)
	cell(m.cols.uom, rb.item.UoM, e.pal.Ink)
	e.drawPriceCell(p, m, m.cols.unit, top, bodyH, rb.item.UnitPrice, e.pal.Ink)
	e.drawPriceCell(p, m, m.cols.after, top, bodyH, rb.item.Disc, e.pal.Ink)
	e.drawPriceCell(p, m, m.cols.total, top, bodyH, rb.item.Total, e.pal.Ink)
}

func (e *Engine) drawNote(p *page, in Input, m metrics, top float64) {
	if m.noteH <= 0 {
		return
	}
	x, w, h := m.innerX, m.innerW, m.noteH

	p.add(box{x: x, y: top, w: w, h: h, fill: e.pal.Surface})
	p.add(box{x: x, y: top, w: px(noteAccentPx), h: h, fill: e.pal.Deep})
	p.add(box{x: x, y: top, w: w, h: h, stroke: e.pal.Edge, lw: px(noteBorderPx)})

	tx := x + px(noteAccentPx) + px(notePadX)
	ty := top + px(noteBorderPx) + px(notePadY)
	p.add(run{x: tx, baseline: ty + addrBaselineOffset, size: px(noteLabelPx),
		text: in.Labels.Note, bold: true, color: e.pal.Accent})
	ty += px(noteLabelPx)*bodyLH + px(noteLabelGapPx)
	for _, line := range e.noteLines(in, m) {
		ty += line.gap
		if len(line.spans) == 0 && line.marker == "" && !line.bullet {
			continue
		}
		lineX := tx
		if line.bullet || line.marker != "" {
			lineX = tx + px(noteListIndentPx)
			markerX := lineX - px(noteBulletGapPx) - px(noteMarkerW)
			if line.bullet {
				bulletTop := ty + bodyBaselineOffset - px(noteBulletCentrePx) - px(noteBulletSizePx)/2
				p.add(box{
					x: markerX, y: bulletTop,
					w: px(noteBulletSizePx), h: px(noteBulletSizePx),
					fill: e.pal.Ink,
					path: discPath(markerX+px(noteBulletSizePx)/2, bulletTop+px(noteBulletSizePx)/2, px(noteBulletSizePx)),
				})
			} else {
				p.add(run{
					x:        markerX,
					baseline: ty + bodyBaselineOffset, size: px(bodyPx),
					text: line.marker, color: e.pal.Ink,
				})
			}
		}
		runX := lineX
		for _, span := range line.spans {
			if span.Text == "" {
				continue
			}
			p.add(run{
				x: runX, baseline: ty + bodyBaselineOffset, size: px(bodyPx),
				text: span.Text, bold: span.Bold, italic: span.Italic, color: e.pal.Ink,
			})
			runX += e.widthFor(span.Text, px(bodyPx), span.Bold, span.Italic)
		}
		ty += px(bodyPx) * bodyLH
	}
}

func termsCardCorners(r float64) (tl, tr, br, bl float64) { return 0, r, r, r }

func totalsCardCorners(r float64) (tl, tr, br, bl float64) { return r, 0, r, r }

func (e *Engine) drawFooterCards(p *page, in Input, m metrics, top float64) {
	tncW := m.footerTncW
	totW := m.footerTotW
	totX := m.innerX + tncW + px(footGapPx)
	rows := e.totalsRows(in)

	tl, tr, br, bl := termsCardCorners(px(cardRadiusPx))
	termsPath := roundedPath(m.innerX, top, tncW, m.footerTncH, tl, tr, br, bl)
	p.add(box{
		x: m.innerX, y: top, w: tncW, h: m.footerTncH,
		fill: e.pal.Soft, stroke: e.pal.Edge, lw: px(1), path: &termsPath,
	})
	tnx := m.innerX + px(1) + px(footPadPx)
	ty := top + px(1) + px(footPadPx)
	p.add(run{x: tnx, baseline: ty + addrBaselineOffset,
		size: px(12), text: in.Labels.TermsHeading, bold: true, color: e.pal.Deep})
	ty += px(12)*bodyLH + px(tncMarginH3)
	for i, term := range in.Terms {
		for _, line := range e.Wrap(term, px(bodyPx), tncW-2*px(1)-2*px(footPadPx), false) {
			p.add(run{x: tnx, baseline: ty + bodyBaselineOffset, size: px(bodyPx),
				text: line, color: e.pal.Ink})
			ty += px(bodyPx) * bodyLH
		}
		if i < len(in.Terms)-1 {
			ty += px(tncPPGap)
		}
	}

	tl, tr, br, bl = totalsCardCorners(px(cardRadiusPx))
	totalsPath := roundedPath(totX, top, totW, m.footerTotalsH, tl, tr, br, bl)
	p.add(box{
		x: totX, y: top, w: totW, h: m.footerTotalsH,
		fill: e.pal.Surface, stroke: e.pal.Edge, lw: px(1), path: &totalsPath,
	})
	ry := top + px(1) + px(footPadPx)
	labelX := totX + px(1) + px(footPadPx)
	valueX := totX + totW - px(1) - px(footPadPx)
	for i, rw := range rows {
		if i > 0 {
			ry += px(totalsGap)
		}
		if rw.grand {
			p.add(box{
				x: totX + px(1) + px(footPadPx), y: ry,
				w: totW - 2*(px(1)+px(footPadPx)), h: px(2), fill: e.pal.Deep,
			})
			ry += px(2) + px(grandPadTop)
			p.add(run{x: labelX, baseline: ry + bodyBaselineOffset, size: px(12),
				text: rw.label, bold: true, color: e.pal.Deep})
			vw := e.Width(rw.value, px(12), true)
			p.add(run{x: valueX - vw, baseline: ry + bodyBaselineOffset, size: px(12),
				text: rw.value, bold: true, color: e.pal.Deep})
			ry += px(12) * bodyLH
			continue
		}
		ink := e.pal.Emphasis
		if rw.colour != "" {
			ink = rw.colour
		}
		p.add(run{x: labelX, baseline: ry + bodyBaselineOffset, size: px(bodyPx),
			text: rw.label, bold: true, color: ink})
		vw := e.Width(rw.value, px(bodyPx), true)
		p.add(run{x: valueX - vw, baseline: ry + bodyBaselineOffset, size: px(bodyPx),
			text: rw.value, bold: true, color: ink})
		ry += px(bodyPx) * bodyLH
	}

	if d := m.footerTotalsDecorH; d > 0 {
		p.add(box{
			x: totX, y: top + m.footerTotalsH + totalsStackGap, w: totW, h: d,
			stroke: e.pal.Edge, lw: px(1), radius: px(cardRadiusPx),
			gradient: &ramp{c0: e.pal.Decor0, c1: e.pal.Decor1},
		})
	}
}

func (e *Engine) drawClosing(p *page, in Input, m metrics, top float64) {
	inner := m.innerW
	cy := top
	for _, line := range e.Wrap(in.Closing, px(bodyPx), inner, false) {
		w := e.Width(line, px(bodyPx), false)
		p.add(run{x: m.innerX + (inner-w)/2, baseline: cy + bodyBaselineOffset,
			size: px(bodyPx), text: line, color: e.pal.Secondary})
		cy += px(bodyPx) * bodyLH
	}
}

type totalRow struct {
	label  string
	value  string
	colour string
	grand  bool
}

func (e *Engine) totalsRows(in Input) []totalRow {
	rows := []totalRow{
		{label: in.Labels.TotalSubTotal, value: currency.Decorate(in.Currency, in.DisplaySubTotal)},
	}
	if in.DiscountAmount > 0 {
		rows = append(rows, totalRow{
			label:  in.Labels.TotalDiscount + " (" + in.DiscountPercent + "%)",
			value:  currency.Decorate(in.Currency, in.DisplayDiscount),
			colour: e.pal.Green,
		})
	}
	if in.PpnAmount > 0 {
		rows = append(rows, totalRow{label: in.Labels.TotalPpn, value: currency.Decorate(in.Currency, in.DisplayPpn)})
	}
	rows = append(rows, totalRow{label: in.Labels.TotalGrandTotal, value: currency.Decorate(in.Currency, in.DisplayGrandTotal), grand: true})
	return rows
}

func (e *Engine) drawVerify(p *page, in Input, m metrics, top float64) {
	rx := m.innerX + m.innerW

	if len(in.QRPNG) == 0 {
		rx = m.innerX + m.innerW
		p.add(run{x: rx - e.Width(in.CompanyName, px(11), true),
			baseline: top + bodyBaselineOffset, size: px(11),
			text: in.CompanyName, bold: true, color: e.pal.Accent})
		note := "Verification code is added when you export"
		p.add(box{
			x: rx - e.Width(note, px(10), false) - 2*px(cardPadX) - 2*px(1),
			y: top - px(9), w: e.Width(note, px(10), false) + 2*px(cardPadX) + 2*px(1),
			h:    px(10)*1.5 + 2*px(10) + 2*px(1),
			fill: e.pal.Surface, stroke: e.pal.Edge, lw: px(1), radius: px(radiusSmPx),
		})
		p.add(run{x: rx - px(cardPadX) - px(1) - e.Width(note, px(10), false),
			baseline: top + px(10) + bodyBaselineOffset, size: px(10),
			text: note, color: e.pal.Muted})
		return
	}

	card := px(qrCardPx)
	img := card - 2*px(1) - 2*px(4)
	qrX := rx - card
	p.add(box{
		x: qrX, y: top, w: card, h: card,
		fill: e.pal.Paper, stroke: e.pal.Edge, lw: px(1), radius: px(radiusSmPx),
	})
	p.add(picture{x: qrX + px(1) + px(4), y: top + px(1) + px(4),
		w: img, h: img, data: in.QRPNG})

	cx := qrX - px(14)
	captionW := cx - m.innerX
	last := top + card - verifyLastBaseline

	nameLines := e.Wrap(in.CompanyName, px(11), captionW, false)
	if len(nameLines) == 0 {
		nameLines = []string{""}
	}
	nameTop := last - px(14.97) - px(17.96) - float64(len(nameLines)-1)*px(11)*1.5
	for i, line := range nameLines {
		p.add(run{x: cx - e.Width(line, px(11), true),
			baseline: nameTop + float64(i)*px(11)*1.5,
			size:     px(11), text: line, bold: true, color: e.pal.Accent})
	}
	p.add(run{x: cx - e.Width(in.Labels.VerifyScan, px(10), false),
		baseline: last - px(14.97), size: px(10),
		text: in.Labels.VerifyScan, color: e.pal.Secondary})
	code := in.Labels.VerifyCode + " " + in.VerificationCode
	for i, line := range e.Wrap(code, px(9), captionW, false) {
		_ = i
		p.add(run{x: cx - e.WidthTracked(line, px(9), false, px(0.02*9)),
			baseline: last, size: px(9),
			text: line, color: e.pal.Muted, tracking: px(0.02 * 9)})
	}
}

func itoa(v int) string {
	if v == 0 {
		return "0"
	}
	neg := v < 0
	if neg {
		v = -v
	}
	var b []byte
	for v > 0 {
		b = append([]byte{byte('0' + v%10)}, b...)
		v /= 10
	}
	if neg {
		b = append([]byte{'-'}, b...)
	}
	return string(b)
}

var _ = strings.TrimSpace
var _ pdf.Color
