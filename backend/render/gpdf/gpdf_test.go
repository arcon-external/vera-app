package gpdf

import (
	"errors"
	"testing"

	"vera-app/backend/render/quotation"
)

func TestEngineInputCarriesTheNote(t *testing.T) {
	const note = "Delivery is ex-works.\nInstallation by the customer."
	in := engineInput(quotation.Input{Note: note})
	if in.Note != note {
		t.Errorf("engine note = %q; want %q", in.Note, note)
	}
	if got := engineInput(quotation.Input{}).Note; got != "" {
		t.Errorf("engine note = %q for a quotation with no note; want empty", got)
	}
}

func TestSentinelFillEndRejectsTruncatedRG(t *testing.T) {
	sent := [3]uint8{0xFE, 0xFD, 0xFC}
	r := float64(sent[0]) / 255
	g := float64(sent[1]) / 255
	b := float64(sent[2]) / 255
	truncated := []byte("0.996 0.992 0.988 rg")
	if got := sentinelFillEnd(truncated, 0, r, g, b); got != -1 {
		t.Fatalf("sentinelFillEnd(truncated) = %d; want -1", got)
	}
	if _, err := injectGradientPatterns(truncated, []gradient{{c0: "#000000", c1: "#ffffff", objNum: 2}}, sent); !errors.Is(err, errNoSentinel) {
		t.Fatalf("injectGradientPatterns(truncated) error = %v; want errNoSentinel", err)
	}
	if _, err := injectClipOutlines(truncated, []clippedFill{{outline: "h\n", fill: "#000000"}}, sent); !errors.Is(err, errNoSentinel) {
		t.Fatalf("injectClipOutlines(truncated) error = %v; want errNoSentinel", err)
	}
	valid := []byte("0.996 0.992 0.988 rg\nq")
	want := len("0.996 0.992 0.988 rg\n")
	if got := sentinelFillEnd(valid, 0, r, g, b); got != want {
		t.Fatalf("sentinelFillEnd(valid) = %d; want %d", got, want)
	}
}
