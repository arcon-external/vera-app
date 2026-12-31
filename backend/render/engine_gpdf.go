//go:build !chromedp

package render

import "vera-app/backend/render/gpdf"

var Active Renderer = gpdf.New()
