package gpdf

import "github.com/gpdf-dev/gpdf/pdf"

func parseHex(s string) (uint8, uint8, uint8) {
	var v uint32
	for i := 1; i < len(s) && i <= 6; i++ {
		v <<= 4
		switch c := s[i]; {
		case c >= '0' && c <= '9':
			v |= uint32(c - '0')
		case c >= 'a' && c <= 'f':
			v |= uint32(c-'a') + 10
		case c >= 'A' && c <= 'F':
			v |= uint32(c-'A') + 10
		}
	}
	return uint8(v >> 16), uint8(v >> 8), uint8(v)
}

func rgbOf(r, g, b uint8) *pdf.Color {
	c := pdf.RGB(float64(r)/255, float64(g)/255, float64(b)/255)
	return &c
}

func colorOf(hex string) *pdf.Color {
	if hex == "" {
		return nil
	}
	r, g, b := parseHex(hex)
	return rgbOf(r, g, b)
}

func derefColor(c *pdf.Color) pdf.Color {
	if c == nil {
		return pdf.Black
	}
	return *c
}
