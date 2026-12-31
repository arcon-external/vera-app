package gpdf

import (
	"strings"
	"sync"

	"github.com/gpdf-dev/gpdf/pdf/font"
)

const ptPerPx = 0.75

func px(v float64) float64 { return v * ptPerPx }

type Face struct {
	Regular     *font.TrueTypeFont
	Bold        *font.TrueTypeFont
	hmtxR       map[int]float64
	hmtxB       map[int]float64
	cmapR       map[rune]int
	cmapB       map[rune]int
	RegularData []byte
	BoldData    []byte
	upem        float64
}

var facesOnce sync.Once

type metricFace struct {
	cmap map[rune]int
	hmtx map[int]uint16
	numH int
	upem float64
}

func parseFace(d []byte) *metricFace {
	f := &metricFace{cmap: map[rune]int{}, hmtx: map[int]uint16{}}
	if len(d) < 12 {
		return f
	}
	n := int(be16(d[4:6]))
	tabs := map[string][2]int{}
	for i := 0; i < n; i++ {
		off := 12 + 16*i
		if off+16 > len(d) {
			break
		}
		tabs[string(d[off:off+4])] = [2]int{int(be32(d[off+8 : off+12])), int(be32(d[off+12 : off+16]))}
	}
	if h, ok := tabs["head"]; ok && h[0]+20 <= len(d) {
		f.upem = float64(be16(d[h[0]+18 : h[0]+20]))
	}
	if h, ok := tabs["hhea"]; ok && h[0]+36 <= len(d) {
		f.numH = int(be16(d[h[0]+34 : h[0]+36]))
	}
	if hm, ok := tabs["hmtx"]; ok {
		for g := 0; g < f.numH; g++ {
			p := hm[0] + 4*g
			if p+2 > len(d) {
				break
			}
			f.hmtx[g] = be16(d[p : p+2])
		}
	}
	if cm, ok := tabs["cmap"]; ok {
		f.cmap = parseCmap4(d, cm[0])
	}
	return f
}

func be16(b []byte) uint16 { return uint16(b[0])<<8 | uint16(b[1]) }
func be32(b []byte) uint32 {
	return uint32(b[0])<<24 | uint32(b[1])<<16 | uint32(b[2])<<8 | uint32(b[3])
}

func parseCmap4(d []byte, base int) map[rune]int {
	out := map[rune]int{}
	if base+4 > len(d) {
		return out
	}
	for i := 0; i < int(be16(d[base+2:base+4])); i++ {
		p := base + 4 + 8*i
		if p+8 > len(d) {
			break
		}
		sub := base + int(be32(d[p+4:p+8]))
		if sub+14 > len(d) || be16(d[sub:sub+2]) != 4 {
			continue
		}
		segX2 := int(be16(d[sub+6 : sub+8]))
		seg := segX2 / 2
		ends := sub + 14
		starts := ends + segX2 + 2
		deltas := starts + segX2
		ranges := deltas + segX2
		for k := 0; k < seg; k++ {
			e := int(be16(d[ends+2*k : ends+2*k+2]))
			s := int(be16(d[starts+2*k : starts+2*k+2]))
			delta := int(int16(be16(d[deltas+2*k : deltas+2*k+2])))
			ro := int(be16(d[ranges+2*k : ranges+2*k+2]))
			for c := s; c <= e && c <= 0xFFFF; c++ {
				var g int
				if ro == 0 {
					g = (c + delta) & 0xFFFF
				} else {
					gi := ranges + 2*k + ro + 2*(c-s)
					if gi+2 > len(d) {
						continue
					}
					g = int(be16(d[gi : gi+2]))
					if g != 0 {
						g = (g + delta) & 0xFFFF
					}
				}
				if g != 0 {
					out[rune(c)] = g
				}
			}
		}
	}
	return out
}

func (f *metricFace) advance(g int) float64 {
	if f == nil {
		return 0
	}
	if w, ok := f.hmtx[g]; ok {
		return float64(w)
	}
	if f.numH > 0 {
		if w, ok := f.hmtx[f.numH-1]; ok {
			return float64(w)
		}
	}
	return 0
}

func (f *metricFace) Width(s string, sizePt float64) float64 {
	if f == nil || f.upem == 0 {
		return 0
	}
	total := 0.0
	for _, r := range s {
		g, ok := f.cmap[r]
		if !ok {
			continue
		}
		total += f.advance(g)
	}
	return total / f.upem * sizePt
}

func (e *Engine) ShapeFor(bold bool) *shaper {
	return e.shapeFor(bold, false)
}

func (e *Engine) shapeFor(bold, italic bool) *shaper {
	if italic {
		return e.italicShape
	}
	if bold {
		return e.boldShape
	}
	return e.regularShape
}

func (e *Engine) Width(s string, sizePt float64, bold bool) float64 {
	return e.widthFor(s, sizePt, bold, false)
}

func (e *Engine) widthFor(s string, sizePt float64, bold, italic bool) float64 {
	return e.shapeFor(bold, italic).ShapeWidth(s, sizePt)
}

func (e *Engine) WidthTracked(s string, sizePt float64, bold bool, tracking float64) float64 {
	gs := e.ShapeFor(bold).Shape(s, sizePt)
	if len(gs) == 0 {
		return 0
	}
	last := gs[len(gs)-1]
	return last.dx + last.advance + tracking*float64(len(gs))
}

func (e *Engine) Wrap(s string, sizePt, maxW float64, bold bool) []string {
	if s == "" {
		return []string{""}
	}
	sh := e.ShapeFor(bold)
	var lines []string
	cur := ""
	for _, w := range strings.Fields(s) {
		cand := cur
		if cand == "" {
			cand = w
		} else {
			cand = cur + " " + w
		}
		if sh.ShapeWidth(cand, sizePt) <= maxW || cur == "" {
			cur = cand
			continue
		}
		lines = append(lines, cur)
		cur = w
	}
	if cur != "" {
		lines = append(lines, cur)
	}
	if len(lines) == 0 {
		lines = []string{""}
	}
	return lines
}
