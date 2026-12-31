package gpdf

import (
	"testing"

	"vera-app/backend/currency"
	"vera-app/backend/labels"
)

func TestCurrencyHeadersFitTheirTracks(t *testing.T) {
	e := testEngine(t)
	edges := ColumnEdgesPx()
	set := labels.DefaultLabels()
	for _, code := range currency.Codes() {
		headers := HeadLabels(set, code)
		if len(headers) != 7 {
			t.Fatalf("HeadLabels(%q) = %d labels; want 7", code, len(headers))
		}
		for _, track := range []int{4, 5, 6} {
			label := headers[track]
			textW := e.Width(label, px(10), true)
			trackW := float64(edges[track+1]-edges[track]) * ptPerPx
			usable := trackW - 2*px(thPadPx)
			t.Logf("%s track %d %q: text %.2fpt, usable %.2fpt", code, track, label, textW, usable)
			if textW > usable {
				t.Errorf("HeadLabels(%q)[%d] = %q (%.2fpt) overflows its %.2fpt track",
					code, track, label, textW, trackW)
			}
		}
	}
}
