package theme

import (
	"html/template"
	"math"
	"strconv"
)

const (
	DefaultDeep   = "#1A237E"
	DefaultAccent = "#284AF3"
	DefaultSoft   = "#D6E4FF"
	DefaultInk    = "#1a1a1a"
)

const (
	Paper = "#FFFFFF"
	Green = "#228B22"
)

type Theme struct {
	Deep   string
	Accent string
	Soft   string
	Ink    string
}

func DefaultTheme() Theme {
	return Theme{Deep: DefaultDeep, Accent: DefaultAccent, Soft: DefaultSoft, Ink: DefaultInk}
}

type Palette struct {
	Deep   string
	Accent string
	Soft   string
	Ink    string

	Surface   string
	Edge      string
	Rule      string
	Secondary string
	Emphasis  string
	SubInk    string
	SubNo     string
	Muted     string
	Rail      string
	Decor0    string
	Decor1    string
	Page0     string
	Page1     string

	Paper string
	Green string
}

type PortalPalette struct {
	Deep   string
	Accent string
	Ink    string

	Edge      string
	Secondary string
	Page0     string
	Page1     string
	Section   string
	Paper     string
	FieldRule string
	Label     string
	Strong    string

	Focus  template.CSS
	Shadow template.CSS
}

func (t Theme) Resolve() Palette {
	deep := fallback(t.Deep, DefaultDeep)
	accent := fallback(t.Accent, DefaultAccent)
	soft := fallback(t.Soft, DefaultSoft)
	ink := fallback(t.Ink, DefaultInk)
	emphasis := hslTone(deep, 0.30, 0.245)
	edge := mixFloor(soft, accent, 0.075)
	return Palette{
		Deep:   deep,
		Accent: accent,
		Soft:   soft,
		Ink:    ink,

		Surface:   mix(soft, "#FFFFFF", 0.82),
		Edge:      edge,
		Rule:      mixFloorSeparate(soft, accent, 0.015, edge),
		Secondary: hslTone(deep, 0.26, 0.315),
		Emphasis:  emphasis,
		SubInk:    hslTone(deep, 0.18, 0.37),
		SubNo:     hslTone(deep, 0.12, 0.42),
		Muted:     hslTone(deep, 0.18, 0.625),
		Rail:      mix(soft, emphasis, 0.17),
		Decor0:    mix(soft, "#FFFFFF", 0.15),
		Decor1:    mix(soft, accent, 0.065),
		Page0:     mix(soft, "#FFFFFF", 0.72),
		Page1:     mix(soft, "#FFFFFF", 0.47),

		Paper: Paper,
		Green: Green,
	}
}

func (t Theme) ResolvePortal() PortalPalette {
	deep := fallback(t.Deep, DefaultDeep)
	accent := fallback(t.Accent, DefaultAccent)
	soft := fallback(t.Soft, DefaultSoft)
	ink := fallback(t.Ink, DefaultInk)
	ar, ag, ab := channels(accent)
	dr, dg, db := channels(deep)
	return PortalPalette{
		Deep:   deep,
		Accent: accent,
		Ink:    ink,

		Edge:      mixFloor(soft, accent, 0.075),
		Secondary: hslTone(deep, 0.26, 0.315),
		Page0:     mix(soft, "#FFFFFF", 0.72),
		Page1:     mix(soft, "#FFFFFF", 0.47),
		Section:   mix(soft, "#FFFFFF", 0.55),
		Paper:     Paper,
		FieldRule: mix(soft, "#FFFFFF", 0.40),
		Label:     hslTone(deep, 0.15, 0.56),
		Strong:    hslTone(deep, 0.31, 0.235),

		Focus:  template.CSS(formatRGBA(ar, ag, ab, 0.28)),
		Shadow: template.CSS(formatRGBA(dr, dg, db, 0.08)),
	}
}

func fallback(v, def string) string {
	if isHexColor(v) {
		return v
	}
	return def
}

func isHexColor(s string) bool {
	if len(s) != 7 || s[0] != '#' {
		return false
	}
	for i := 1; i < 7; i++ {
		c := s[i]
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f' || c >= 'A' && c <= 'F') {
			return false
		}
	}
	return true
}

func channels(s string) (uint8, uint8, uint8) {
	return hexByte(s[1], s[2]), hexByte(s[3], s[4]), hexByte(s[5], s[6])
}

func hexByte(hi, lo byte) uint8 {
	return hexVal(hi)<<4 | hexVal(lo)
}

func hexVal(c byte) uint8 {
	switch {
	case c >= '0' && c <= '9':
		return c - '0'
	case c >= 'a' && c <= 'f':
		return c - 'a' + 10
	default:
		return c - 'A' + 10
	}
}

func mix(a, b string, t float64) string {
	ar, ag, ab := channels(a)
	br, bg, bb := channels(b)
	lerp := func(x, y uint8) uint8 {
		return uint8(math.Round(float64(x) + t*(float64(y)-float64(x))))
	}
	return formatHex(lerp(ar, br), lerp(ag, bg), lerp(ab, bb))
}

func hslTone(base string, s, l float64) string {
	r, g, b := channels(base)
	h, bs, _ := rgbToHSL(r, g, b)
	const achromaticThreshold = 0.15
	if bs < achromaticThreshold {
		s = s * bs / achromaticThreshold
	}
	return hslToRGB(h, s, l)
}

func rgbToHSL(r, g, b uint8) (h, s, l float64) {
	rf := float64(r) / 255
	gf := float64(g) / 255
	bf := float64(b) / 255
	max := math.Max(rf, math.Max(gf, bf))
	min := math.Min(rf, math.Min(gf, bf))
	l = (max + min) / 2
	if max == min {
		return 0, 0, l
	}
	d := max - min
	if l > 0.5 {
		s = d / (2 - max - min)
	} else {
		s = d / (max + min)
	}
	switch max {
	case rf:
		h = (gf - bf) / d
		if gf < bf {
			h += 6
		}
	case gf:
		h = (bf-rf)/d + 2
	default:
		h = (rf-gf)/d + 4
	}
	return h * 60, s, l
}

func hslToRGB(h, s, l float64) string {
	c := (1 - math.Abs(2*l-1)) * s
	x := c * (1 - math.Abs(math.Mod(h/60, 2)-1))
	m := l - c/2
	var rf, gf, bf float64
	switch {
	case h < 60:
		rf, gf, bf = c, x, 0
	case h < 120:
		rf, gf, bf = x, c, 0
	case h < 180:
		rf, gf, bf = 0, c, x
	case h < 240:
		rf, gf, bf = 0, x, c
	case h < 300:
		rf, gf, bf = x, 0, c
	default:
		rf, gf, bf = c, 0, x
	}
	toByte := func(v float64) uint8 {
		return uint8(math.Round((v + m) * 255))
	}
	return formatHex(toByte(rf), toByte(gf), toByte(bf))
}

func formatHex(r, g, b uint8) string {
	const digits = "0123456789ABCDEF"
	return string([]byte{
		'#',
		digits[r>>4], digits[r&0x0F],
		digits[g>>4], digits[g&0x0F],
		digits[b>>4], digits[b&0x0F],
	})
}

const edgeContrastFloor = 1.25

const ruleSeparation = 8

func mixFloor(soft, accent string, t0 float64) string {
	for t := t0; t < 1; t += 0.01 {
		if c := mix(soft, accent, t); contrastAgainstPaper(c) >= edgeContrastFloor {
			return c
		}
	}
	return mix(soft, accent, 1)
}

func mixFloorSeparate(soft, accent string, t0 float64, avoid string) string {
	for t := t0; t < 1; t += 0.01 {
		if c := mix(soft, accent, t); contrastAgainstPaper(c) >= edgeContrastFloor && channelSpread(c, avoid) >= ruleSeparation {
			return c
		}
	}
	return mix(soft, accent, 1)
}

func channelSpread(a, b string) int {
	ar, ag, ab := channels(a)
	br, bg, bb := channels(b)
	spread := channelDiff(ar, br)
	if d := channelDiff(ag, bg); d > spread {
		spread = d
	}
	if d := channelDiff(ab, bb); d > spread {
		spread = d
	}
	return spread
}

func channelDiff(a, b uint8) int {
	if a > b {
		return int(a - b)
	}
	return int(b - a)
}

func contrastAgainstPaper(hex string) float64 {
	r, g, b := channels(hex)
	pr, pg, pb := channels(Paper)
	la := relativeLuminance(r, g, b)
	lb := relativeLuminance(pr, pg, pb)
	if la < lb {
		la, lb = lb, la
	}
	return (la + 0.05) / (lb + 0.05)
}

func relativeLuminance(r, g, b uint8) float64 {
	linear := func(c uint8) float64 {
		v := float64(c) / 255
		if v <= 0.03928 {
			return v / 12.92
		}
		return math.Pow((v+0.055)/1.055, 2.4)
	}
	return 0.2126*linear(r) + 0.7152*linear(g) + 0.0722*linear(b)
}

func formatRGBA(r, g, b uint8, a float64) string {
	return "rgba(" + strconv.Itoa(int(r)) + ", " + strconv.Itoa(int(g)) + ", " +
		strconv.Itoa(int(b)) + ", " + strconv.FormatFloat(a, 'f', 2, 64) + ")"
}
