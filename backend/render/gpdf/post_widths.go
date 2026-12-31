package gpdf

import (
	"bytes"
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

var (
	reCIDFontBase = regexp.MustCompile(`/BaseFont /([A-Za-z0-9]+)`)
	reDefaultW    = regexp.MustCompile(`/DW (\d+)`)
)

func fixGlyphWidths(doc []byte, advances map[string]map[int]float64) ([]byte, error) {
	offsets, err := parseXrefOffsets(doc)
	if err != nil {
		return nil, err
	}

	maxObj := 0
	for n := range offsets {
		if n > maxObj {
			maxObj = n
		}
	}

	edited := 0
	bodies := make(map[int][]byte, maxObj)
	for n := 1; n <= maxObj; n++ {
		body, err := objectBody(doc, offsets[n])
		if err != nil {
			continue
		}
		if fixed, ok := repairWidths(body, advances); ok {
			body = fixed
			edited++
		}
		bodies[n] = body
	}
	if edited == 0 {
		return doc, nil
	}

	var out bytes.Buffer
	out.WriteString("%PDF-1.4\n")
	newOffsets := make(map[int]int, maxObj)
	for n := 1; n <= maxObj; n++ {
		body, ok := bodies[n]
		if !ok {
			continue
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
		if _, ok := newOffsets[n]; !ok {
			out.WriteString("0000000000 65535 f \n")
			continue
		}
		fmt.Fprintf(&out, "%010d 00000 n \n", newOffsets[n])
	}
	fmt.Fprintf(&out, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n",
		maxObj+1, xref)
	return out.Bytes(), nil
}

func repairWidths(body []byte, advances map[string]map[int]float64) ([]byte, bool) {
	if !bytes.Contains(body, []byte("/CIDFontType2")) {
		return body, false
	}
	fam := reCIDFontBase.FindSubmatch(body)
	if len(fam) < 2 {
		return body, false
	}
	table, ok := advances[string(fam[1])]
	if !ok {
		return body, false
	}

	widened, changed := widenWidthsArray(body, table)
	if !changed {
		return body, false
	}

	out := reDefaultW.ReplaceAllFunc(widened, func(m []byte) []byte {
		tok := strings.TrimSpace(string(m[strings.Index(string(m), " ")+1:]))
		g, err := strconv.Atoi(tok)
		if err != nil {
			return m
		}
		w, ok := table[g]
		if !ok {
			return m
		}
		return []byte(fmt.Sprintf("/DW %.5f", w))
	})

	return out, !bytes.Equal(out, body)
}

func widenWidthsArray(body []byte, table map[int]float64) ([]byte, bool) {
	start := bytes.Index(body, []byte("/W ["))
	if start < 0 {
		return body, false
	}
	open := start + len("/W ")
	depth := 0
	end := -1
	for i := open; i < len(body); i++ {
		switch body[i] {
		case '[':
			depth++
		case ']':
			depth--
			if depth == 0 {
				end = i
			}
		}
		if end >= 0 {
			break
		}
	}
	if end < 0 {
		return body, false
	}

	inner := body[open+1 : end]

	var out bytes.Buffer
	out.WriteString("/W [ ")
	changed := false
	gid := 0
	for i := 0; i < len(inner); {
		switch {
		case inner[i] == '[':
			depth := 1
			i++
			off := 0
			out.WriteString("[ ")
			for i < len(inner) && depth > 0 {
				switch {
				case inner[i] == '[':
					depth++
				case inner[i] == ']':
					depth--
					if depth == 0 {
						out.WriteString("] ")
					}
				case inner[i] >= '0' && inner[i] <= '9':
					j := i
					for j < len(inner) && inner[j] >= '0' && inner[j] <= '9' {
						j++
					}
					g, _ := strconv.Atoi(string(inner[i:j]))
					if w, ok := table[gid+off]; ok && float64(g) != w {
						fmt.Fprintf(&out, "%.5f ", w)
						changed = true
					} else {
						fmt.Fprintf(&out, "%d ", g)
					}
					off++
					i = j
					continue
				}
				i++
			}
		case inner[i] >= '0' && inner[i] <= '9':
			j := i
			for j < len(inner) && inner[j] >= '0' && inner[j] <= '9' {
				j++
			}
			g, _ := strconv.Atoi(string(inner[i:j]))
			fmt.Fprintf(&out, "%d ", g)
			gid = g
			i = j
		default:
			i++
		}
	}
	out.WriteByte(']')

	res := make([]byte, 0, len(body)+64)
	res = append(res, body[:start]...)
	res = append(res, out.Bytes()...)
	res = append(res, body[end+1:]...)
	return res, changed
}

func (f *metricFace) advanceTable() map[int]float64 {
	if f == nil || f.upem == 0 {
		return nil
	}
	out := make(map[int]float64, len(f.hmtx))
	for gid, w := range f.hmtx {
		out[gid] = float64(w) * 1000 / f.upem
	}
	return out
}
