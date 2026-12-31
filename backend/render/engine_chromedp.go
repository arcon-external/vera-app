//go:build chromedp

package render

import "vera-app/backend/render/chromedp"

var Active Renderer = chromedp.New()
