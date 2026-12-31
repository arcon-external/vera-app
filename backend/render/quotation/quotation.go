package quotation

import (
	"context"
	"io/fs"

	"vera-app/backend/labels"
)

type Renderer interface {
	Render(ctx context.Context, in Input) ([]byte, error)
}

type Named interface {
	Renderer

	Name() string
}

type Input struct {
	Fonts            fs.FS
	Theme            Theme
	Date             string
	DisplayPpn       string
	DisplayLeadTime  string
	Labels           labels.DocumentLabels
	Terms            []string
	PpnAmount        uint64
	VerificationCode string
	CompanyName      string
	CompanyAddress   string
	Currency         string
	Subject          string

	Note string

	RecipientName     string
	RecipientCompany  string
	RecipientAddress  string
	QuoteNumber       string
	HTML              string
	ValidUntil        string
	DisplayGrandTotal string
	DisplayDiscount   string
	DisplaySubTotal   string
	ShowLineDiscounts bool
	DiscountAmount    uint64
	ServiceCategory   string
	Incoterm          string
	Items             []Item
	LogoPNG           []byte
	QRPNG             []byte
	RevisionID        uint16
	PaymentTerm       uint8
	Validity          uint8
	DiscountPercent   uint8
}

type Item struct {
	DisplayDesc      string
	UoM              string
	UnitPrice        string
	Total            string
	Disc             string
	SubItems         []SubItem
	DescriptionLines []DescriptionLine
	No               int
	Qty              uint32
	ShowSubPrices    bool
}

type DescriptionLine struct {
	No   string
	Text string
}

type SubItem struct {
	SubNo       string
	Description string
	UoM         string
	UnitPrice   string
	Total       string
	Disc        string
	Bullets     []string
	Qty         uint32
}

type Theme struct {
	Deep   string
	Accent string
	Soft   string
	Ink    string
}

func PriceSizePx(text string) float64 {
	switch n := len(text); {
	case n <= 13:
		return 11
	case n <= 14:
		return 10
	case n <= 16:
		return 9
	default:
		return 8
	}
}
