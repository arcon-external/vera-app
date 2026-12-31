package theme

import (
	"strings"
	"testing"
)

func TestDerivedValuesStayWithinClaimedBounds(t *testing.T) {
	got := DefaultTheme().Resolve()
	derived := map[string]string{
		"Surface": got.Surface, "Edge": got.Edge, "Rule": got.Rule,
		"Secondary": got.Secondary, "Emphasis": got.Emphasis,
		"SubInk": got.SubInk, "SubNo": got.SubNo, "Muted": got.Muted,
		"Rail": got.Rail, "Decor0": got.Decor0, "Decor1": got.Decor1,
		"Page0": got.Page0, "Page1": got.Page1,
	}
	cases := []struct {
		role     string
		literals []string
		bound    int
	}{
		{"Surface", []string{"#F8FAFF", "#F8FBFF", "#F7FAFF", "#F9FBFF", "#F6F9FF"}, 2},
		{"Edge", []string{"#C6D4FF", "#C9D9FF", "#CCD9FF", "#CAD8FF", "#C5D5FF", "#CEDBFF"}, 5},
		{"Rule", []string{"#D8E2FF", "#CFE0FF"}, 5},
		{"Secondary", []string{"#3A4466", "#3A4466", "#364066"}, 5},
		{"Emphasis", []string{"#2F3654", "#26304D", "#2F3654"}, 7},
		{"SubInk", []string{"#4A5470"}, 4},
		{"SubNo", []string{"#5B6478"}, 3},
		{"Muted", []string{"#8A93B2"}, 4},
		{"Rail", []string{"#B7C6E2"}, 2},
		{"Decor0", []string{"#DCE8FF"}, 0},
		{"Decor1", []string{"#C9DCFF"}, 2},
		{"Page0", []string{"#F4F7FF"}, 0},
		{"Page1", []string{"#EAF0FF"}, 1},
	}
	overall := 0
	for _, tc := range cases {
		d := maxChannelDelta(derived[tc.role], tc.literals)
		if d > tc.bound {
			t.Errorf("%s = %s is %d units from its farthest literal; bound is %d",
				tc.role, derived[tc.role], d, tc.bound)
		}
		if d > overall {
			overall = d
		}
	}
	if overall > 7 {
		t.Errorf("overall max channel delta = %d; claimed ceiling is 7", overall)
	}
}

func TestPortalDerivedValuesStayWithinClaimedBounds(t *testing.T) {
	got := DefaultTheme().ResolvePortal()
	for _, tc := range []struct {
		role     string
		derived  string
		literals []string
		bound    int
	}{
		{"FieldRule", got.FieldRule, []string{"#E6ECFB"}, 4},
		{"Label", got.Label, []string{"#7A85A3"}, 4},
		{"Strong", got.Strong, []string{"#26304D"}, 3},
	} {
		if d := maxChannelDelta(tc.derived, tc.literals); d > tc.bound {
			t.Errorf("portal %s = %s is %d units from %v; bound is %d",
				tc.role, tc.derived, d, tc.literals, tc.bound)
		}
	}
}

func maxChannelDelta(derived string, literals []string) int {
	dr, dg, db := channels(normalizeHex(derived))
	max := 0
	for _, lit := range literals {
		lr, lg, lb := channels(normalizeHex(lit))
		for _, d := range []int{absDiff(dr, lr), absDiff(dg, lg), absDiff(db, lb)} {
			if d > max {
				max = d
			}
		}
	}
	return max
}

func normalizeHex(s string) string { return strings.ToUpper(s) }

func absDiff(a, b uint8) int {
	if a > b {
		return int(a - b)
	}
	return int(b - a)
}

func TestEdgeAndRuleContrastFloor(t *testing.T) {
	const floor = 1.25
	for _, soft := range []string{"#FFFFFF", "#000000", "#F7F2EC", DefaultSoft} {
		pal := Theme{Deep: DefaultDeep, Accent: DefaultAccent, Soft: soft, Ink: DefaultInk}.Resolve()
		for _, tc := range []struct{ role, value string }{
			{"Edge", pal.Edge}, {"Rule", pal.Rule},
		} {
			if c := contrastAgainstPaper(tc.value); c < floor {
				t.Errorf("soft %s %s = %s contrasts %.3f against paper; floor is %.2f",
					soft, tc.role, tc.value, c, floor)
			}
		}
	}
	portal := Theme{Deep: DefaultDeep, Accent: DefaultAccent, Soft: "#FFFFFF", Ink: DefaultInk}.ResolvePortal()
	if c := contrastAgainstPaper(portal.Edge); c < floor {
		t.Errorf("portal white-soft Edge = %s contrasts %.3f; floor is %.2f", portal.Edge, c, floor)
	}
	def := DefaultTheme().Resolve()
	if def.Edge != "#C9D8FE" || def.Rule != "#D3E2FF" {
		t.Errorf("default Edge/Rule moved to %s/%s; the floor must preserve the default", def.Edge, def.Rule)
	}
}

func TestRuleKeepsSeparationFromEdge(t *testing.T) {
	const floor = 1.25
	for _, soft := range []string{"#FFFFFF", "#FEFEFE", "#F7F2EC"} {
		pal := Theme{Deep: DefaultDeep, Accent: DefaultAccent, Soft: soft, Ink: DefaultInk}.Resolve()
		if pal.Edge == pal.Rule {
			t.Errorf("soft %s: Edge and Rule both %s; the hierarchy collapsed", soft, pal.Edge)
		}
		er, eg, eb := channels(strings.ToUpper(pal.Edge))
		rr, rg, rb := channels(strings.ToUpper(pal.Rule))
		if s := maxInt3(absDiff(er, rr), absDiff(eg, rg), absDiff(eb, rb)); s < 8 {
			t.Errorf("soft %s: Edge %s and Rule %s differ by %d; want separation >= 8",
				soft, pal.Edge, pal.Rule, s)
		}
		for _, tc := range []struct{ role, value string }{
			{"Edge", pal.Edge}, {"Rule", pal.Rule},
		} {
			if c := contrastAgainstPaper(tc.value); c < floor {
				t.Errorf("soft %s %s = %s contrasts %.3f; floor is %.2f",
					soft, tc.role, tc.value, c, floor)
			}
		}
	}
	white := Theme{Deep: DefaultDeep, Accent: DefaultAccent, Soft: "#FFFFFF", Ink: DefaultInk}.Resolve()
	if white.Edge != "#E0E5FD" || white.Rule != "#D7DEFD" {
		t.Errorf("white-soft Edge/Rule = %s/%s; want #E0E5FD/#D7DEFD", white.Edge, white.Rule)
	}
	def := DefaultTheme().Resolve()
	if def.Edge != "#C9D8FE" || def.Rule != "#D3E2FF" {
		t.Errorf("default Edge/Rule moved to %s/%s; want #C9D8FE/#D3E2FF", def.Edge, def.Rule)
	}
}

func TestLightAccentSaturatesAtAccent(t *testing.T) {
	ww := Theme{Deep: DefaultDeep, Accent: "#FFFFFF", Soft: "#FFFFFF", Ink: DefaultInk}.Resolve()
	if ww.Edge != "#FFFFFF" || ww.Rule != "#FFFFFF" {
		t.Errorf("white-soft/white-accent Edge/Rule = %s/%s; want both #FFFFFF (saturated at the accent)",
			ww.Edge, ww.Rule)
	}
	dw := Theme{Deep: DefaultDeep, Accent: "#FFFFFF", Soft: DefaultSoft, Ink: DefaultInk}.Resolve()
	if dw.Edge != "#D9E6FF" {
		t.Errorf("default-soft/white-accent Edge = %s; want #D9E6FF (floor met at t0 via the soft)", dw.Edge)
	}
	if dw.Rule != "#FFFFFF" {
		t.Errorf("default-soft/white-accent Rule = %s; want #FFFFFF (separation exhausted the segment)", dw.Rule)
	}
	if c := contrastAgainstPaper(dw.Rule); c >= 1.25 {
		t.Errorf("precondition: white-accent Rule %s contrasts %.3f; the test needs it below the floor", dw.Rule, c)
	}
}

func TestGreyBrandYieldsNeutralTextFamily(t *testing.T) {
	grey := Theme{Deep: "#808080", Accent: DefaultAccent, Soft: DefaultSoft, Ink: DefaultInk}.Resolve()
	for _, tc := range []struct {
		role  string
		value string
	}{
		{"Secondary", grey.Secondary}, {"Emphasis", grey.Emphasis},
		{"SubInk", grey.SubInk}, {"SubNo", grey.SubNo}, {"Muted", grey.Muted},
	} {
		r, g, b := channels(strings.ToUpper(tc.value))
		spread := maxInt3(absDiff(r, g), absDiff(g, b), absDiff(r, b))
		if spread > 6 {
			t.Errorf("grey brand %s = %s spreads %d across channels; want a neutral tone (spread <= 6)", tc.role, tc.value, spread)
		}
	}
	if grey.Secondary == "#653B3B" {
		t.Error("grey brand Secondary is still the old red-parked #653B3B")
	}
	offGrey := Theme{Deep: "#807F80"}.Resolve()
	if r, g, b := channels(strings.ToUpper(offGrey.Secondary)); maxInt3(absDiff(r, g), absDiff(g, b), absDiff(r, b)) > 8 {
		t.Errorf("near-neutral brand Secondary = %s; want a neutral family", offGrey.Secondary)
	}
}

func maxInt3(a, b, c int) int {
	m := a
	if b > m {
		m = b
	}
	if c > m {
		m = c
	}
	return m
}

func TestDefaultPortalPalettePinsNewRoles(t *testing.T) {
	got := DefaultTheme().ResolvePortal()
	for _, tc := range []struct{ role, got, want string }{
		{"Paper", got.Paper, "#FFFFFF"},
		{"FieldRule", got.FieldRule, "#E6EFFF"},
		{"Label", got.Label, "#7E81A0"},
		{"Strong", got.Strong, "#292D4F"},
	} {
		if tc.got != tc.want {
			t.Errorf("portal %s = %s; want %s", tc.role, tc.got, tc.want)
		}
	}
}
