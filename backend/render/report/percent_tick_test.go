package report

import "testing"

func TestPercentTickPrintsTheTrueMinus(t *testing.T) {
	for in, want := range map[float64]string{-20: "\u221220%", -8.33: "\u22128.33%", -10_000: "\u221210K%", 12.5: "12.5%", 0: "0%"} {
		if got := percentTick(in); got != want {
			t.Errorf("percentTick(%v) = %q, want %q", in, got, want)
		}
	}
}
