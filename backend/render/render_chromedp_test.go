//go:build chromedp

package render

import (
	"context"
	"testing"

	"vera-app/backend/render/chromedp"
	"vera-app/backend/render/gpdf"
	"vera-app/backend/render/quotation"
)

func TestTaggedRendererIsChromedp(t *testing.T) {
	if got := Active.Name(); got != "chromedp" {
		t.Errorf("renderer under -tags chromedp is %q, want chromedp.\n"+
			"The tag is meant to select the browser engine, and a build that "+
			"carries its dependency without using it is the worst of both.", got)
	}
}

func TestBothRenderersAreReachable(t *testing.T) {
	for _, tc := range []struct {
		name string
		r    quotation.Named
		want string
	}{
		{"chromedp", chromedp.New(), "chromedp"},
		{"gpdf", gpdf.New(), "gpdf"},
	} {
		if tc.r == nil {
			t.Fatalf("%s renderer is nil", tc.name)
		}
		if got := tc.r.Name(); got != tc.want {
			t.Errorf("%s renderer reports %q, want %q", tc.name, got, tc.want)
		}
	}
}

func TestRenderersAreDistinct(t *testing.T) {
	if chromedp.New().Name() == gpdf.New().Name() {
		t.Fatal("both constructors return the same renderer, so the engine line cannot mean anything")
	}
}

func TestBrowserRendererRejectsEmptyHTML(t *testing.T) {
	_, err := chromedp.New().Render(context.Background(), quotation.Input{})
	if err == nil {
		t.Fatal("expected an error for an empty document, got nil")
	}
}
