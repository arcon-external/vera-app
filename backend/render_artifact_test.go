//go:build chromedp

package backend

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"vera-app/backend/render"
	chromedprenderer "vera-app/backend/render/chromedp"
)

func TestWriteSubItemRenderArtifact(t *testing.T) {
	dir := os.Getenv("VERA_VISUAL_ARTIFACT_DIR")
	if dir == "" {
		t.Skip("set VERA_VISUAL_ARTIFACT_DIR to write the render artifact")
	}
	q := prepareMixedStates(t)

	page, err := q.GetQuotationPreviewHTML()
	if err != nil {
		t.Fatalf("render html: %v", err)
	}
	htmlPath := filepath.Join(dir, "mixed-states.html")
	if err := os.WriteFile(htmlPath, []byte(page), 0o644); err != nil {
		t.Fatalf("write %s: %v", htmlPath, err)
	}

	in, err := q.renderInput()
	if err != nil {
		t.Fatalf("renderer input: %v", err)
	}
	browserPDF, err := chromedprenderer.New().Render(context.Background(), in)
	if err != nil {
		t.Fatalf("browser render: %v", err)
	}
	browserPath := filepath.Join(dir, "mixed-states-browser.pdf")
	if err := os.WriteFile(browserPath, browserPDF, 0o644); err != nil {
		t.Fatalf("write %s: %v", browserPath, err)
	}

	nativePDF, err := render.Active.Render(context.Background(), in)
	if err != nil {
		t.Fatalf("native render: %v", err)
	}
	nativePath := filepath.Join(dir, "mixed-states-native.pdf")
	if err := os.WriteFile(nativePath, nativePDF, 0o644); err != nil {
		t.Fatalf("write %s: %v", nativePath, err)
	}
	t.Logf("artifacts: %s, %s, %s", htmlPath, browserPath, nativePath)
}
