package gpdf

import (
	"context"
	"fmt"
	"strconv"
	"strings"
	"sync"

	"vera-app/backend/render/quotation"
)

func New() *lazy { return &lazy{} }

type lazy struct {
	err  error
	eng  *Engine
	once sync.Once
}

func (*lazy) Name() string { return "gpdf" }

func (*lazy) NeedsHTML() bool { return false }

func SubsetTrueType(data []byte, runes map[rune]bool) ([]byte, error) {
	sh := parseShaper(data)
	return subsetFace(data, sh.cmap, runes)
}

func (l *lazy) Render(_ context.Context, in quotation.Input) ([]byte, error) {
	l.once.Do(func() {
		l.eng, l.err = NewEngine(in.Fonts, "assets/inter-medium.ttf", "assets/inter-bold.ttf", "assets/inter-italic.ttf")
	})
	if l.err != nil {
		return nil, fmt.Errorf("load render engine: %w", l.err)
	}

	eng := l.eng.WithTheme(Theme{
		Deep:   in.Theme.Deep,
		Accent: in.Theme.Accent,
		Soft:   in.Theme.Soft,
		Ink:    in.Theme.Ink,
	})

	return eng.Render(engineInput(in))
}

func engineInput(in quotation.Input) Input {
	return Input{
		CompanyName:    in.CompanyName,
		CompanyAddress: splitLines(in.CompanyAddress),
		LogoPNG:        in.LogoPNG,

		Subject:          in.Subject,
		RecipientName:    in.RecipientName,
		RecipientCompany: in.RecipientCompany,
		RecipientAddress: in.RecipientAddress,

		QuoteNumber: in.QuoteNumber,
		Date:        in.Date,
		ValidUntil:  in.ValidUntil,
		Revision:    fmt.Sprintf("%02d", in.RevisionID),

		Note: in.Note,

		Labels: in.Labels,
		Terms:  in.Terms,

		Items: engineItems(in.Items),

		ShowLineDiscounts: in.ShowLineDiscounts,

		DisplaySubTotal:   in.DisplaySubTotal,
		DisplayDiscount:   in.DisplayDiscount,
		DiscountAmount:    in.DiscountAmount,
		PpnAmount:         in.PpnAmount,
		DisplayPpn:        in.DisplayPpn,
		DisplayGrandTotal: in.DisplayGrandTotal,
		DiscountPercent:   strconv.Itoa(int(in.DiscountPercent)),
		Currency:          in.Currency,

		Closing:          in.Labels.Closing,
		VerificationCode: in.VerificationCode,
		QRPNG:            in.QRPNG,
	}
}

func engineItems(items []quotation.Item) []Item {
	out := make([]Item, 0, len(items))
	for _, it := range items {
		row := Item{
			No:        it.No,
			DescMain:  stripTags(it.DisplayDesc),
			Qty:       formatQty(it.Qty),
			UoM:       it.UoM,
			UnitPrice: it.UnitPrice,
			Total:     it.Total,
			Disc:      it.Disc,
		}
		if len(it.DescriptionLines) > 0 {
			row.DescLines = make([]DescLine, 0, len(it.DescriptionLines))
			for _, dl := range it.DescriptionLines {
				row.DescLines = append(row.DescLines, DescLine{No: dl.No, Text: dl.Text})
			}
		}
		if len(it.SubItems) > 0 {
			pkg := &Package{ShowPrices: it.ShowSubPrices, Parts: make([]Part, 0, len(it.SubItems))}
			for _, sub := range it.SubItems {
				pkg.Parts = append(pkg.Parts, Part{
					SubNo:     sub.SubNo,
					Desc:      sub.Description,
					Qty:       formatQty(sub.Qty),
					UoM:       sub.UoM,
					UnitPrice: sub.UnitPrice,
					Total:     sub.Total,
					Disc:      sub.Disc,
					Bullets:   sub.Bullets,
				})
			}
			row.Package = pkg
		}
		out = append(out, row)
	}
	return out
}

func stripTags(s string) string {
	var b strings.Builder
	depth := 0
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case '<':
			depth++
		case '>':
			if depth > 0 {
				depth--
			}
		default:
			if depth == 0 {
				b.WriteByte(s[i])
			}
		}
	}
	out := strings.TrimSpace(b.String())
	out = strings.ReplaceAll(out, "&amp;", "&")
	out = strings.ReplaceAll(out, "&lt;", "<")
	out = strings.ReplaceAll(out, "&gt;", ">")
	out = strings.ReplaceAll(out, "&#34;", `"`)
	out = strings.ReplaceAll(out, "&#39;", "'")
	out = strings.ReplaceAll(out, "&quot;", `"`)
	return out
}

func splitLines(s string) []string {
	if strings.TrimSpace(s) == "" {
		return nil
	}
	var out []string
	for _, l := range strings.Split(strings.ReplaceAll(s, "\r\n", "\n"), "\n") {
		if l = strings.TrimSpace(l); l != "" {
			out = append(out, l)
		}
	}
	return out
}

func formatQty(q uint32) string { return strconv.FormatUint(uint64(q), 10) }
