package gpdf

import (
	"bytes"
	"fmt"
	"strings"
)

const (
	clipSentinelR = 0x01
	clipSentinelG = 0x02
	clipSentinelB = 0x03
)

type clippedFill struct {
	outline string
	fill    string
	x0      float64
	y0      float64
	w       float64
	h       float64
	pageH   float64
}

func roundedOutline(c clipRegion, pageH float64) string {
	r := [4]float64{c.tl, c.tr, c.br, c.bl}
	for i := range r {
		ew, eh := c.w, c.h
		if i%2 == 1 {
			ew, eh = c.h, c.w
		}
		r[i] = minF(r[i], minF(ew/2, eh/2))
	}
	k := func(v float64) float64 { return 0.5523 * v }

	tl, tr, br, bl := r[0], r[1], r[2], r[3]
	top, bot := pageH-c.y, pageH-c.y-c.h
	right, left := c.x+c.w, c.x
	var b strings.Builder
	fmt.Fprintf(&b, "%.5f %.5f m\n", left+tl, top)
	fmt.Fprintf(&b, "%.5f %.5f l\n", right-tr, top)
	if tr > 0 {
		fmt.Fprintf(&b, "%.5f %.5f %.5f %.5f %.5f %.5f c\n",
			right-tr+k(tr), top, right, top-tr+k(tr), right, top-tr)
	}
	fmt.Fprintf(&b, "%.5f %.5f l\n", right, bot+br)
	if br > 0 {
		fmt.Fprintf(&b, "%.5f %.5f %.5f %.5f %.5f %.5f c\n",
			right, bot+br-k(br), right-br+k(br), bot, right-br, bot)
	}
	fmt.Fprintf(&b, "%.5f %.5f l\n", left+bl, bot)
	if bl > 0 {
		fmt.Fprintf(&b, "%.5f %.5f %.5f %.5f %.5f %.5f c\n",
			left+bl-k(bl), bot, left, bot+bl-k(bl), left, bot+bl)
	}
	fmt.Fprintf(&b, "%.5f %.5f l\n", left, top-tl)
	if tl > 0 {
		fmt.Fprintf(&b, "%.5f %.5f %.5f %.5f %.5f %.5f c\n",
			left, top-tl+k(tl), left+tl-k(tl), top, left+tl, top)
	}
	b.WriteString("h\n")
	return b.String()
}

func injectClippedFills(doc []byte, clips []clippedFill, page int, sent [3]uint8) ([]byte, error) {
	if len(clips) == 0 {
		return doc, nil
	}
	offsets, err := parseXrefOffsets(doc)
	if err != nil {
		return nil, err
	}
	contentObj, err := pageContentObject(doc, offsets, page)
	if err != nil {
		return nil, err
	}
	body, err := objectBody(doc, offsets[contentObj])
	if err != nil {
		return nil, err
	}
	content, err := decodeStream(body)
	if err != nil {
		return nil, err
	}
	for _, c := range clips {
		if content, err = swapSentinelForClippedRect(content, c, sent); err != nil {
			return nil, err
		}
	}

	maxObj := 0
	for n := range offsets {
		if n > maxObj {
			maxObj = n
		}
	}
	return rebuildPDF(doc, offsets, contentObj, content, maxObj+1, nil, page)
}

func swapSentinelForClippedRect(content []byte, c clippedFill, sent [3]uint8) ([]byte, error) {
	sr := float64(sent[0]) / 255
	sg := float64(sent[1]) / 255
	sb := float64(sent[2]) / 255

	head := sentinelFillEnd(content, 0, sr, sg, sb)
	if head < 0 {
		return nil, fmt.Errorf("%w: no clip sentinel fill %.6f %.6f %.6f in content stream",
			errNoSentinel, sr, sg, sb)
	}

	rgAt := strings.LastIndex(string(content[:head]), " rg")
	if rgAt < 0 {
		return nil, fmt.Errorf("%w: colour operator for clip sentinel not found",
			errNoSentinel)
	}
	lineStart := strings.LastIndex(string(content[:rgAt]), "\n")
	if lineStart < 0 {
		return nil, fmt.Errorf("%w: colour operator for clip sentinel has no line start",
			errNoSentinel)
	}

	outline := c.outline

	fr, fg, fb := parseHex(c.fill)
	var out bytes.Buffer
	out.Write(content[:lineStart+1])
	fmt.Fprintf(&out, "%.6f %.6f %.6f rg\n",
		float64(fr)/255, float64(fg)/255, float64(fb)/255)
	out.WriteString(outline)
	out.WriteString("W n\n")
	out.Write(content[head:])
	return out.Bytes(), nil
}

func patchPageContent(doc []byte, page int, fn func([]byte) ([]byte, error)) ([]byte, error) {
	offsets, err := parseXrefOffsets(doc)
	if err != nil {
		return nil, err
	}
	contentObj, err := pageContentObject(doc, offsets, page)
	if err != nil {
		return nil, err
	}
	body, err := objectBody(doc, offsets[contentObj])
	if err != nil {
		return nil, err
	}
	content, err := decodeStream(body)
	if err != nil {
		return nil, err
	}
	patched, err := fn(content)
	if err != nil {
		return nil, err
	}
	if bytes.Equal(patched, content) {
		return doc, nil
	}
	maxObj := 0
	for n := range offsets {
		if n > maxObj {
			maxObj = n
		}
	}
	return rebuildPDF(doc, offsets, contentObj, patched, maxObj+1, nil, page)
}

func applyPageClip(doc []byte, page int, x0, y0, x1, y1, pageH float64) ([]byte, error) {
	return patchPageContent(doc, page, func(c []byte) ([]byte, error) {
		if bytes.Contains(c, []byte("vera-page-clip")) {
			return c, nil
		}
		var b bytes.Buffer
		b.WriteString("% vera-page-clip\nq\n")
		fmt.Fprintf(&b, "%.5f %.5f %.5f %.5f re\nW n\n",
			x0, pageH-y1, x1-x0, y1-y0)
		b.Write(c)
		return b.Bytes(), nil
	})
}
