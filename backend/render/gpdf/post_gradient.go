package gpdf

import (
	"bytes"
	"compress/zlib"
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
)

const (
	gradientSentinelR = 0xFE
	gradientSentinelG = 0xFD
	gradientSentinelB = 0xFC
)

type gradient struct {
	c0     string
	c1     string
	x0     float64
	y0     float64
	w      float64
	h      float64
	pageH  float64
	objNum int
}

var (
	errNoXref            = errors.New("gradient: no xref table")
	errShortXref         = errors.New("gradient: xref table ends early")
	errNoObj             = errors.New("gradient: malformed object")
	errNoPage            = errors.New("gradient: no page object")
	errNoStream          = errors.New("gradient: object has no stream")
	errNoResources       = errors.New("gradient: no inline /Resources dictionary")
	errNoInlineResources = errors.New("gradient: /Resources is an indirect reference")
	errNoSentinel        = errors.New("gradient: sentinel fill not found")
)

func injectGradients(doc []byte, grads []gradient, page int, sent [3]uint8) ([]byte, error) {
	if len(grads) == 0 {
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

	firstPattern := 0
	for n := range offsets {
		if n >= firstPattern {
			firstPattern = n + 1
		}
	}
	for i := range grads {
		grads[i].objNum = firstPattern + i
	}

	content, err = injectGradientPatterns(content, grads, sent)
	if err != nil {
		return nil, err
	}

	return rebuildPDF(doc, offsets, contentObj, content, firstPattern, grads, page)
}

func injectGradientPatterns(content []byte, grads []gradient, sent [3]uint8) ([]byte, error) {
	sentinelR := float64(sent[0]) / 255
	sentinelG := float64(sent[1]) / 255
	sentinelB := float64(sent[2]) / 255
	var out bytes.Buffer
	out.Grow(len(content) + len(grads)*32)
	cursor := 0
	searchFrom := 0
	for i := range grads {
		g := &grads[i]
		head := sentinelFillEnd(content, searchFrom, sentinelR, sentinelG, sentinelB)
		if head < 0 {
			return nil, fmt.Errorf("%w: no sentinel fill %.6f %.6f %.6f in content stream",
				errNoSentinel, sentinelR, sentinelG, sentinelB)
		}
		out.Write(content[cursor:head])
		fmt.Fprintf(&out, "/Pattern cs\n/Pg%d scn\n", g.objNum)
		cursor = head
		searchFrom = head
	}
	out.Write(content[cursor:])
	return out.Bytes(), nil
}

func sentinelFillEnd(content []byte, from int, r, g, b float64) int {
	const tol = 5e-4
	for i := from; ; {
		j := bytes.Index(content[i:], []byte(" rg"))
		if j < 0 {
			return -1
		}
		j += i
		start := j - 64
		if start < 0 {
			start = 0
		}
		if j+3 < len(content) && (content[j+3] == '\n' || content[j+3] == '\r') {
			if f, ok := lastThreeFloats(content[start:j]); ok &&
				near(f[0], r, tol) && near(f[1], g, tol) && near(f[2], b, tol) {
				return j + 4
			}
		}
		i = j + 1
	}
}

func isFieldSpace(c byte) bool {
	return c == ' ' || c == '\t' || c == '\n' || c == '\v' || c == '\f' || c == '\r'
}

func lastThreeFloats(s []byte) ([3]float64, bool) {
	end := len(s)
	for end > 0 && isFieldSpace(s[end-1]) {
		end--
	}
	var out [3]float64
	for k := 2; k >= 0; k-- {
		if end <= 0 {
			return [3]float64{}, false
		}
		stop := end
		for end > 0 && !isFieldSpace(s[end-1]) {
			end--
		}
		v, ok := parseFloatToken(s[end:stop])
		if !ok {
			return [3]float64{}, false
		}
		out[k] = v
		for end > 0 && isFieldSpace(s[end-1]) {
			end--
		}
	}
	return out, true
}

func parseFloatToken(tok []byte) (float64, bool) {
	if len(tok) == 0 {
		return 0, false
	}
	i := 0
	negative := false
	if tok[i] == '-' {
		negative = true
		i++
	} else if tok[i] == '+' {
		i++
	}
	var whole float64
	digits := 0
	for i < len(tok) && tok[i] >= '0' && tok[i] <= '9' {
		whole = whole*10 + float64(tok[i]-'0')
		digits++
		i++
	}
	var frac float64
	scale := 1.0
	if i < len(tok) && tok[i] == '.' {
		i++
		for i < len(tok) && tok[i] >= '0' && tok[i] <= '9' {
			frac = frac*10 + float64(tok[i]-'0')
			scale *= 10
			digits++
			i++
		}
	}
	if digits == 0 {
		return 0, false
	}
	if i != len(tok) {
		if tok[i] == 'e' || tok[i] == 'E' {
			v, err := strconv.ParseFloat(string(tok), 64)
			if err != nil {
				return 0, false
			}
			return v, true
		}
		return 0, false
	}
	v := whole + frac/scale
	if negative {
		v = -v
	}
	return v, true
}

func near(a, b, tol float64) bool { return math.Abs(a-b) <= tol }

func max(a, b int) int {
	if a > b {
		return a
	}
	return b
}

func parseXrefOffsets(doc []byte) (map[int]int, error) {
	i := bytes.Index(doc, []byte("xref"))
	if i < 0 {
		return nil, errNoXref
	}
	lines := strings.Split(string(doc[i+len("xref"):]), "\n")
	offsets := map[int]int{}
	pos := 0
	for pos < len(lines) {
		line := strings.TrimSpace(lines[pos])
		pos++
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "trailer") {
			break
		}
		var start, count int
		if _, err := fmt.Sscanf(line, "%d %d", &start, &count); err != nil {
			return nil, fmt.Errorf("gradient: xref header %q: %w", line, err)
		}
		for k := 0; k < count; k++ {
			if pos >= len(lines) {
				return nil, errShortXref
			}
			entry := strings.TrimSpace(lines[pos])
			pos++
			var off, gen int
			if _, err := fmt.Sscanf(entry, "%d %d", &off, &gen); err != nil {
				return nil, fmt.Errorf("gradient: xref entry %q: %w", entry, err)
			}
			if gen == 0 {
				offsets[start+k] = off
			}
		}
	}
	return offsets, nil
}

func objectBody(doc []byte, offset int) ([]byte, error) {
	if offset <= 0 || offset >= len(doc) {
		return nil, fmt.Errorf("%w: offset %d out of range", errNoObj, offset)
	}
	rest := doc[offset:]
	o := bytes.Index(rest, []byte("obj"))
	if o < 0 {
		return nil, errNoObj
	}
	body := rest[o+len("obj"):]
	e := bytes.Index(body, []byte("endobj"))
	if e < 0 {
		return nil, errNoObj
	}
	return body[:e], nil
}

func pageObjectNumbers(doc []byte, offsets map[int]int) []int {
	nums := make([]int, 0, len(offsets))
	for n := range offsets {
		nums = append(nums, n)
	}
	sortInts(nums)

	var pages []int
	for _, n := range nums {
		body, err := objectBody(doc, offsets[n])
		if err != nil {
			continue
		}
		s := string(body)
		if strings.Contains(s, "/Type /Page") && !strings.Contains(s, "/Type /Pages") {
			pages = append(pages, n)
		}
	}
	return pages
}

func pageContentObject(doc []byte, offsets map[int]int, page int) (int, error) {
	pages := pageObjectNumbers(doc, offsets)
	if page < 0 || page >= len(pages) {
		return 0, fmt.Errorf("%w: page index %d of %d", errNoPage, page, len(pages))
	}
	body, err := objectBody(doc, offsets[pages[page]])
	if err != nil {
		return 0, err
	}
	s := string(body)
	c := strings.Index(s, "/Contents")
	if c < 0 {
		return 0, errNoPage
	}
	fields := strings.Fields(s[c+len("/Contents"):])
	if len(fields) < 3 || fields[2] != "R" {
		return 0, errNoPage
	}
	var num int
	if _, err := fmt.Sscanf(fields[0], "%d", &num); err != nil {
		return 0, errNoPage
	}
	return num, nil
}

func decodeStream(body []byte) ([]byte, error) {
	s := bytes.Index(body, []byte("stream"))
	if s < 0 {
		return nil, errNoStream
	}
	start := s + len("stream")
	for start < len(body) && (body[start] == '\r' || body[start] == '\n') {
		start++
	}
	e := bytes.LastIndex(body, []byte("endstream"))
	if e < 0 {
		return nil, errNoStream
	}
	raw := body[start:e]
	if bytes.Contains(body[:s], []byte("/FlateDecode")) {
		return flateDecode(raw)
	}
	return raw, nil
}

func resourceObject(doc []byte, offsets map[int]int, page int) (int, error) {
	pages := pageObjectNumbers(doc, offsets)
	if page < 0 || page >= len(pages) {
		return 0, fmt.Errorf("%w: page index %d of %d", errNoResources, page, len(pages))
	}
	pageObj := pages[page]

	body, err := objectBody(doc, offsets[pageObj])
	if err != nil {
		return 0, err
	}
	s := string(body)
	ri := strings.Index(s, "/Resources")
	if ri < 0 {
		return 0, errNoResources
	}
	after := strings.TrimLeft(s[ri+len("/Resources"):], " \t\r\n")
	if strings.HasPrefix(after, "<<") {
		return pageObj, nil
	}
	fields := strings.Fields(after)
	if len(fields) >= 3 && fields[2] == "R" {
		var ref int
		if _, err := fmt.Sscanf(fields[0], "%d", &ref); err == nil {
			return ref, nil
		}
	}
	return 0, fmt.Errorf("%w: page %d has /Resources %q", errNoResources, pageObj, after)
}

func rebuildPDF(doc []byte, offsets map[int]int, contentObj int, content []byte,
	firstPattern int, grads []gradient, page int) ([]byte, error) {

	resObj := 0
	var err error
	if len(grads) > 0 {
		if resObj, err = resourceObject(doc, offsets, page); err != nil {
			return nil, err
		}
	}

	maxObj := contentObj
	for n := range offsets {
		if n > maxObj {
			maxObj = n
		}
	}
	if last := firstPattern + len(grads) - 1; last > maxObj {
		maxObj = last
	}

	var out bytes.Buffer
	out.WriteString("%PDF-1.4\n")
	newOffsets := make(map[int]int, maxObj)

	for n := 1; n <= maxObj; n++ {
		var body []byte
		switch {
		case n >= firstPattern:
			body = patternObject(grads[n-firstPattern])
		case n == contentObj:
			body = reencodeStream(content)
		case n == resObj:
			if body, err = resourcesWithPattern(doc, offsets[n], grads); err != nil {
				return nil, err
			}
		default:
			if body, err = objectBody(doc, offsets[n]); err != nil {
				return nil, err
			}
		}
		newOffsets[n] = out.Len()
		fmt.Fprintf(&out, "%d 0 obj\n", n)
		out.Write(body)
		out.WriteString("\nendobj\n")
	}

	xref := out.Len()
	fmt.Fprintf(&out, "xref\n0 %d\n", maxObj+1)
	out.WriteString("0000000000 65535 f \n")
	for n := 1; n <= maxObj; n++ {
		fmt.Fprintf(&out, "%010d 00000 n \n", newOffsets[n])
	}
	fmt.Fprintf(&out, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n",
		maxObj+1, xref)
	return out.Bytes(), nil
}

func patternObject(g gradient) []byte {
	r0, g0, b0 := parseHex(g.c0)
	r1, g1, b1 := parseHex(g.c1)
	y := g.pageH - g.y0
	return []byte(fmt.Sprintf(`<<
/Type /Pattern
/PatternType 2
/Matrix [1 0 0 1 0 0]
/Shading <<
/ColorSpace /DeviceRGB
/Coords [%s %s %s %s]
/Function <<
/C0 [%s %s %s]
/C1 [%s %s %s]
/Domain [0 1]
/FunctionType 2
/N 1
>>
/Extend [true true]
/ShadingType 2
>>
>>`,
		num(g.x0), num(y), num(g.x0+g.w), num(y),
		f4(float64(r0)/255), f4(float64(g0)/255), f4(float64(b0)/255),
		f4(float64(r1)/255), f4(float64(g1)/255), f4(float64(b1)/255)))
}

func resourcesWithPattern(doc []byte, offset int, grads []gradient) ([]byte, error) {
	body, err := objectBody(doc, offset)
	if err != nil {
		return nil, err
	}
	s := string(body)

	var start int
	if ri := strings.Index(s, "/Resources"); ri >= 0 {
		k := ri + len("/Resources")
		for k < len(s) && (s[k] == ' ' || s[k] == '\t' || s[k] == '\r' || s[k] == '\n') {
			k++
		}
		if k >= len(s) || !strings.HasPrefix(s[k:], "<<") {
			return nil, fmt.Errorf("%w: object %d has /Resources %q",
				errNoResources, offset, s[ri:k+8])
		}
		start = k + 1
	} else {
		start = strings.Index(s, "<<")
		if start < 0 {
			return nil, errNoResources
		}
		start++
	}

	depth := 1
	j := start
	for j < len(s) {
		switch {
		case strings.HasPrefix(s[j:], "<<"):
			depth++
			j += 2
		case strings.HasPrefix(s[j:], ">>"):
			depth--
			if depth == 0 {
				var entry strings.Builder
				entry.WriteString("\n/Pattern << ")
				for _, g := range grads {
					fmt.Fprintf(&entry, "/Pg%d %d 0 R ", g.objNum, g.objNum)
				}
				entry.WriteString(">>")
				return []byte(s[:j] + entry.String() + s[j:]), nil
			}
			j += 2
		default:
			j++
		}
	}
	return nil, errNoResources
}

func reencodeStream(content []byte) []byte {
	comp, err := flateEncode(content)
	if err != nil {
		return []byte(fmt.Sprintf("<<\n/Length %d\n>>\nstream\n%s\nendstream",
			len(content), content))
	}
	return []byte(fmt.Sprintf("<<\n/Filter/FlateDecode/Length %d\n>>\nstream\n%s\nendstream",
		len(comp), comp))
}

func flateDecode(b []byte) ([]byte, error) {
	r, err := zlib.NewReader(bytes.NewReader(b))
	if err != nil {
		return nil, fmt.Errorf("gradient: inflate content stream: %w", err)
	}
	defer r.Close()
	var out bytes.Buffer
	if _, err := out.ReadFrom(r); err != nil {
		return nil, fmt.Errorf("gradient: read content stream: %w", err)
	}
	return out.Bytes(), nil
}

func flateEncode(b []byte) ([]byte, error) {
	var out bytes.Buffer
	w := zlib.NewWriter(&out)
	if _, err := w.Write(b); err != nil {
		return nil, err
	}
	if err := w.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func num(v float64) string {
	s := strings.TrimRight(fmt.Sprintf("%.2f", v), "0")
	return strings.TrimRight(s, ".")
}

func gopdfCol(c uint8) string { return fmt.Sprintf("%.3f", float64(c)/255) }

func f4(v float64) string { return fmt.Sprintf("%.4f", v) }

func sortInts(a []int) {
	for i := 1; i < len(a); i++ {
		for j := i; j > 0 && a[j] < a[j-1]; j-- {
			a[j], a[j-1] = a[j-1], a[j]
		}
	}
}
