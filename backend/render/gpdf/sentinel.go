package gpdf

import (
	"fmt"
	"strings"

	"vera-app/backend/theme"
)

var gradientCandidates = [][3]uint8{
	{0xFE, 0xFD, 0xFC},
	{0xFF, 0x00, 0xFF},
	{0x00, 0xFF, 0xFF},
	{0x7F, 0xFF, 0x00},
}

var clipCandidates = [][3]uint8{
	{0x01, 0x02, 0x03},
	{0x02, 0xFF, 0x01},
	{0xFF, 0x02, 0x02},
	{0x02, 0x02, 0xFF},
}

func chooseSentinels(pal theme.Palette) ([3]uint8, [3]uint8, error) {
	used := paletteColours(pal)
	var grad [3]uint8
	foundGrad := false
	for _, c := range gradientCandidates {
		if !used[sentinelKey(c)] {
			grad = c
			foundGrad = true
			break
		}
	}
	if !foundGrad {
		return grad, [3]uint8{}, fmt.Errorf("gpdf: no free gradient sentinel colour: palette collides with all %d candidates (%s)", len(gradientCandidates), describePalette(pal))
	}
	used[sentinelKey(grad)] = true
	for _, c := range clipCandidates {
		if !used[sentinelKey(c)] {
			return grad, c, nil
		}
	}
	return grad, [3]uint8{}, fmt.Errorf("gpdf: no free clip sentinel colour: palette collides with all %d candidates (%s)", len(clipCandidates), describePalette(pal))
}

type paletteRole struct {
	name  string
	value string
}

func paletteRoles(pal theme.Palette) []paletteRole {
	return []paletteRole{
		{"Deep", pal.Deep}, {"Accent", pal.Accent}, {"Soft", pal.Soft}, {"Ink", pal.Ink},
		{"Surface", pal.Surface}, {"Edge", pal.Edge}, {"Rule", pal.Rule},
		{"Secondary", pal.Secondary}, {"Emphasis", pal.Emphasis},
		{"SubInk", pal.SubInk}, {"SubNo", pal.SubNo}, {"Muted", pal.Muted},
		{"Rail", pal.Rail}, {"Decor0", pal.Decor0}, {"Decor1", pal.Decor1},
		{"Page0", pal.Page0}, {"Page1", pal.Page1},
		{"Paper", pal.Paper}, {"Green", pal.Green},
	}
}

func describePalette(pal theme.Palette) string {
	roles := paletteRoles(pal)
	parts := make([]string, 0, len(roles))
	for _, r := range roles {
		if r.value == "" {
			continue
		}
		parts = append(parts, r.name+" "+strings.ToUpper(r.value))
	}
	return strings.Join(parts, ", ")
}

func paletteColours(pal theme.Palette) map[string]bool {
	roles := paletteRoles(pal)
	out := make(map[string]bool, len(roles))
	for _, r := range roles {
		if r.value == "" {
			continue
		}
		out[strings.ToUpper(strings.TrimPrefix(r.value, "#"))] = true
	}
	return out
}

func sentinelKey(c [3]uint8) string {
	const digits = "0123456789ABCDEF"
	return string([]byte{
		digits[c[0]>>4], digits[c[0]&0x0F],
		digits[c[1]>>4], digits[c[1]&0x0F],
		digits[c[2]>>4], digits[c[2]&0x0F],
	})
}
