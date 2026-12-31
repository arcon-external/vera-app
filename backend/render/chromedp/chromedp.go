//go:build chromedp

package chromedp

import (
	"context"
	"fmt"
	"time"

	cdpcore "github.com/chromedp/cdproto/cdp"
	cdp "github.com/chromedp/cdproto/page"
	"github.com/chromedp/chromedp"

	"vera-app/backend/render/quotation"
)

const printTimeout = 30 * time.Second

func boolPtr(b bool) *bool { return &b }

type renderer struct{}

func New() renderer { return renderer{} }

func (renderer) Name() string { return "chromedp" }

func (renderer) NeedsHTML() bool { return true }

func (r renderer) Render(ctx context.Context, in quotation.Input) ([]byte, error) {
	if in.HTML == "" {
		return nil, fmt.Errorf("render quotation pdf: template executed but produced empty output")
	}

	if ctx == nil {
		ctx = context.Background()
	}

	ctx, cancel := chromedp.NewContext(ctx)
	defer cancel()

	ctx, cancelTimeout := context.WithTimeout(ctx, printTimeout)
	defer cancelTimeout()

	var buf []byte
	err := chromedp.Do(
		ctx,
		chromedp.Navigate("about:blank"),
		func(ctx context.Context, t *chromedp.Target) (chromedp.Void, error) {
			tree, err := cdpcore.Call(ctx, t, cdp.GetFrameTree, cdpcore.Empty{})
			if err != nil {
				return chromedp.Void{}, err
			}

			_, err = cdpcore.Call(ctx, t, cdp.SetDocumentContent, cdp.SetDocumentContentParams{
				FrameID: tree.FrameTree.Frame.ID,
				HTML:    in.HTML,
			})
			return chromedp.Void{}, err
		},
		chromedp.WaitVisible(chromedp.CSS("table")),
		func(ctx context.Context, t *chromedp.Target) (chromedp.Void, error) {
			res, err := cdpcore.Call(ctx, t, cdp.PrintToPDF, cdp.PrintToPDFParams{
				PrintBackground:     boolPtr(true),
				DisplayHeaderFooter: boolPtr(false),
				PaperWidth:          8.27,
				PaperHeight:         11.69,
			})
			buf = res.Data
			return chromedp.Void{}, err
		},
	)
	if err != nil {
		return nil, fmt.Errorf("render quotation pdf: %w", err)
	}

	if len(buf) == 0 {
		return nil, fmt.Errorf("render quotation pdf: empty output")
	}

	return buf, nil
}
