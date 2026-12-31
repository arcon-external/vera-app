package render

import "vera-app/backend/render/quotation"

type Renderer interface {
	quotation.Renderer
	quotation.Named
	NeedsHTML() bool
}
