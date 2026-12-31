//go:build !chromedp

package render

import "testing"

func TestDefaultRendererIsGpdf(t *testing.T) {
	if got := Active.Name(); got != "gpdf" {
		t.Errorf("default renderer is %q, want gpdf.\n"+
			"Building with -tags chromedp selects the browser engine instead.\n"+
			"Changing which engine an untagged build carries changes what every "+
			"export produces.", got)
	}
}
