package gpdf

import (
	"bytes"
	"fmt"
	"image"
	_ "image/png"
	"io/fs"

	"github.com/gpdf-dev/gpdf/document"
	"github.com/gpdf-dev/gpdf/document/render"
	"github.com/gpdf-dev/gpdf/pdf"
	"github.com/gpdf-dev/gpdf/pdf/font"

	"vera-app/backend/labels"
	"vera-app/backend/theme"
)

const (
	PageW = 595.91998
	PageH = 841.91998

	pageMarginX = 37.50
	pageMarginY = 36.75

	cardWidth = 522.00

	pageContentH = 768.75
)

type Input struct {
	CompanyName    string
	CompanyAddress []string
	LogoPNG        []byte

	Subject          string
	RecipientName    string
	RecipientCompany string
	RecipientAddress string

	QuoteNumber string
	Date        string
	ValidUntil  string
	Revision    string

	Note string

	Terms []string

	Items []Item

	Labels labels.DocumentLabels

	DisplaySubTotal   string
	DisplayDiscount   string
	DiscountAmount    uint64
	PpnAmount         uint64
	DisplayPpn        string
	DisplayGrandTotal string
	DiscountPercent   string
	Currency          string
	ShowLineDiscounts bool

	Closing             string
	VerificationCaption string
	VerificationCode    string
	QRPNG               []byte
}

type Item struct {
	DescMain  string
	Qty       string
	UoM       string
	UnitPrice string
	Total     string
	Disc      string
	SubItems  []string
	DescLines []DescLine
	Package   *Package
	No        int
}

type DescLine struct {
	No   string
	Text string
}

type Package struct {
	Parts      []Part
	ShowPrices bool
}

type Part struct {
	SubNo     string
	Desc      string
	Qty       string
	UoM       string
	UnitPrice string
	Total     string
	Disc      string
	Bullets   []string
}

type Engine struct {
	regular      *font.TrueTypeFont
	bold         *font.TrueTypeFont
	italic       *font.TrueTypeFont
	regularShape *shaper
	boldShape    *shaper
	italicShape  *shaper
	pal          theme.Palette
	regularData  []byte
	boldData     []byte
	italicData   []byte
}

type Theme = theme.Theme

func NewEngine(fonts fs.FS, regularName, boldName, italicName string) (*Engine, error) {
	rd, err := fs.ReadFile(fonts, regularName)
	if err != nil {
		return nil, fmt.Errorf("load regular face %q: %w", regularName, err)
	}
	bd, err := fs.ReadFile(fonts, boldName)
	if err != nil {
		return nil, fmt.Errorf("load bold face %q: %w", boldName, err)
	}
	id, err := fs.ReadFile(fonts, italicName)
	if err != nil {
		return nil, fmt.Errorf("load italic face %q: %w", italicName, err)
	}
	rm, err := font.ParseTrueType(rd)
	if err != nil {
		return nil, fmt.Errorf("parse regular face: %w", err)
	}
	bm, err := font.ParseTrueType(bd)
	if err != nil {
		return nil, fmt.Errorf("parse bold face: %w", err)
	}
	im, err := font.ParseTrueType(id)
	if err != nil {
		return nil, fmt.Errorf("parse italic face: %w", err)
	}
	e := &Engine{
		regular: rm, bold: bm, italic: im,
		regularData: rd, boldData: bd, italicData: id,
		regularShape: parseShaper(rd), boldShape: parseShaper(bd), italicShape: parseShaper(id),
		pal: theme.DefaultTheme().Resolve(),
	}
	return e, nil
}

func (e *Engine) Render(in Input) ([]byte, error) {
	gradSent, clipSent, err := chooseSentinels(e.pal)
	if err != nil {
		return nil, err
	}
	pages, err := e.compose(in)
	if err != nil {
		return nil, err
	}

	var buf bytes.Buffer
	w := pdf.NewWriter(&buf)
	r := render.NewPDFRenderer(w)

	used := collectRunes(pages)
	regular, err := embeddable(e.regularData, e.regularShape, used.regular)
	if err != nil {
		return nil, fmt.Errorf("subset regular face: %w", err)
	}
	boldFont, err := embeddable(e.boldData, e.boldShape, used.bold)
	if err != nil {
		return nil, fmt.Errorf("subset bold face: %w", err)
	}
	italicFont, err := embeddable(e.italicData, e.italicShape, used.italic)
	if err != nil {
		return nil, fmt.Errorf("subset italic face: %w", err)
	}
	r.RegisterTTFont("inter", regular, regular.Data())
	r.RegisterTTFont("interb", boldFont, boldFont.Data())
	r.RegisterTTFont("interi", italicFont, italicFont.Data())

	meta := document.DocumentMetadata{
		Title:    "Quotation",
		Creator:  "vera pdfengine",
		Producer: "vera pdfengine",
	}
	if err := r.BeginDocument(meta); err != nil {
		return nil, err
	}

	perPageGrad := make([][]gradient, len(pages))
	perPageClip := make([][]clippedFill, len(pages))
	for i, pg := range pages {
		if err := r.BeginPage(document.Size{Width: PageW, Height: PageH}); err != nil {
			return nil, err
		}
		grads, err := e.drawPage(r, pg, gradSent, clipSent)
		if err != nil {
			return nil, err
		}
		perPageGrad[i] = grads
		perPageClip[i] = collectClips(pg)
		if err := r.EndPage(); err != nil {
			return nil, err
		}
	}
	if err := r.EndDocument(); err != nil {
		return nil, err
	}

	data := buf.Bytes()

	for i, clips := range perPageClip {
		if len(clips) == 0 {
			continue
		}
		if data, err = injectClippedFills(data, clips, i, clipSent); err != nil {
			return nil, fmt.Errorf("page %d clips: %w", i+1, err)
		}
	}
	for i, grads := range perPageGrad {
		if len(grads) == 0 {
			continue
		}
		if data, err = injectGradients(data, grads, i, gradSent); err != nil {
			return nil, fmt.Errorf("page %d gradient: %w", i+1, err)
		}
	}

	advances := map[string]map[int]float64{}
	if t := e.regularShape.advanceTable(); t != nil {
		advances["inter"] = t
	}
	if t := e.boldShape.advanceTable(); t != nil {
		advances["interb"] = t
	}
	if t := e.italicShape.advanceTable(); t != nil {
		advances["interi"] = t
	}
	if data, err = fixGlyphWidths(data, advances); err != nil {
		return nil, fmt.Errorf("glyph widths: %w", err)
	}
	return data, nil
}

func collectClips(p *page) []clippedFill {
	var out []clippedFill
	for _, prim := range p.prims {
		b, ok := prim.(box)
		if !ok || b.clip == nil || b.fill == "" {
			continue
		}
		out = append(out, clippedFill{
			outline: roundedOutline(*b.clip, PageH),
			x0:      b.x, y0: b.y, w: b.w, h: b.h,
			pageH: PageH, fill: b.fill,
		})
	}
	return out
}

func pngSize(b []byte) (int, int) {
	cfg, _, err := image.DecodeConfig(bytes.NewReader(b))
	if err != nil {
		return 0, 0
	}
	return cfg.Width, cfg.Height
}

func (e *Engine) SetTheme(t Theme) {
	e.pal = theme.Theme{
		Deep:   t.Deep,
		Accent: t.Accent,
		Soft:   t.Soft,
		Ink:    t.Ink,
	}.Resolve()
}

func (e *Engine) WithTheme(t Theme) *Engine {
	c := *e
	c.pal = theme.Theme{
		Deep:   t.Deep,
		Accent: t.Accent,
		Soft:   t.Soft,
		Ink:    t.Ink,
	}.Resolve()
	return &c
}
