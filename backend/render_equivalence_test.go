//go:build chromedp && !windows

package backend

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/xml"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"github.com/skip2/go-qrcode"
	"html/template"

	"vera-app/backend/currency"
	"vera-app/backend/labels"
	chromedprender "vera-app/backend/render/chromedp"
	gpdfrender "vera-app/backend/render/gpdf"
	"vera-app/backend/render/quotation"
)

func TestRenderersAgreeOnPagination(t *testing.T) {
	requireChrome(t)
	ctx := context.Background()
	in := equivalenceQuotation(t)

	browser, err := chromedprender.New().Render(ctx, in)
	if err != nil {
		t.Fatalf("browser render: %v", err)
	}
	native, err := gpdfrender.New().Render(ctx, in)
	if err != nil {
		t.Fatalf("native render: %v", err)
	}

	bPages, bFirst := pageShape(t, browser)
	nPages, nFirst := pageShape(t, native)

	if bPages != nPages {
		t.Errorf("page count differs: browser %d, native %d.\n"+
			"The two renderers are producing different documents, not the same document\n"+
			"drawn slightly differently.", bPages, nPages)
	}
	for i := range bFirst {
		if bFirst[i] != nFirst[i] {
			t.Errorf("page %d begins at item %d in the browser and %d in the native renderer",
				i+1, bFirst[i], nFirst[i])
		}
	}
	if bPages < 2 {
		t.Fatalf("the fixture paginated to %d page(s); it has to span two to test anything", bPages)
	}
}

func TestRenderersAgreeOnQuotationNumber(t *testing.T) {
	requireChrome(t)
	ctx := context.Background()
	in := equivalenceQuotation(t)

	for _, tc := range []struct {
		name string
		r    quotation.Renderer
	}{
		{"browser", chromedprender.New()},
		{"native", gpdfrender.New()},
	} {
		pdf, err := tc.r.Render(ctx, in)
		if err != nil {
			t.Fatalf("%s render: %v", tc.name, err)
		}
		if text := pdfText(t, pdf); !strings.Contains(text, in.QuoteNumber) {
			t.Errorf("%s render does not print the quotation number %s", tc.name, in.QuoteNumber)
		}
	}
}

func TestRenderersAgreeOnRewordedLabels(t *testing.T) {
	requireChrome(t)
	ctx := context.Background()
	in := equivalenceFixture(t, func(q *Quotation) {
		q.Data.Labels.DocTitle = "PROPOSAL"
		q.Data.Labels.Subject = "Scope"
	})

	browser, err := chromedprender.New().Render(ctx, in)
	if err != nil {
		t.Fatalf("browser render: %v", err)
	}
	native, err := gpdfrender.New().Render(ctx, in)
	if err != nil {
		t.Fatalf("native render: %v", err)
	}

	for _, tc := range []struct {
		name string
		pdf  []byte
	}{
		{"browser", browser},
		{"native", native},
	} {
		text := pdfText(t, tc.pdf)
		if !strings.Contains(text, "PROPOSAL") {
			t.Errorf("%s render does not print the reworded title PROPOSAL; "+
				"a wording edit reached one renderer and not the other", tc.name)
		}
		if !strings.Contains(text, "Scope") {
			t.Errorf("%s render does not print the reworded subject label Scope", tc.name)
		}
		if strings.Contains(text, "QUOTATION") {
			t.Errorf("%s render still prints the built-in title QUOTATION", tc.name)
		}
	}
}

func TestRenderersAgreeOnTheNote(t *testing.T) {
	requireChrome(t)
	ctx := context.Background()
	const note = "Please schedule delivery after 09:00.\n" +
		"- **Confirm** *site* access\n" +
		"- Keep the **loading bay** *clear*\n" +
		"1. Notify security\n" +
		"2. Log the visit"
	in := equivalenceFixture(t, func(q *Quotation) {
		q.Data.Note = note
	})

	browser, err := chromedprender.New().Render(ctx, in)
	if err != nil {
		t.Fatalf("browser render: %v", err)
	}
	native, err := gpdfrender.New().Render(ctx, in)
	if err != nil {
		t.Fatalf("native render: %v", err)
	}

	bPages, bFirst := pageShape(t, browser)
	nPages, nFirst := pageShape(t, native)
	if bPages != nPages {
		t.Errorf("page count differs with a note: browser %d, native %d", bPages, nPages)
	}
	for i := range bFirst {
		if bFirst[i] != nFirst[i] {
			t.Errorf("page %d begins at item %d in the browser and %d in the native renderer with a note",
				i+1, bFirst[i], nFirst[i])
		}
	}

	for _, tc := range []struct {
		name string
		pdf  []byte
	}{
		{"browser", browser},
		{"native", native},
	} {
		text := pdfText(t, tc.pdf)
		for _, word := range []string{"09:00", "site", "loading", "security", "visit"} {
			if got := strings.Count(text, word); got != 1 {
				t.Errorf("%s render prints the note word %q %d times; want once", tc.name, word, got)
			}
		}

		pages := extractPages(t, tc.pdf)
		notePage, noteY, ok := wordAt(pages, "Please")
		if !ok {
			t.Errorf("%s render does not print the note", tc.name)
			continue
		}
		termsPage, termsY, ok := wordAt(pages, "Conditions")
		if !ok {
			t.Errorf("%s render does not print the terms heading", tc.name)
			continue
		}
		if notePage > termsPage || (notePage == termsPage && noteY >= termsY) {
			t.Errorf("%s render prints the note below the terms: note page %d y %.2f, terms page %d y %.2f",
				tc.name, notePage+1, noteY, termsPage+1, termsY)
		}
	}
}

func wordAt(pages [][]pdftotextWord, want string) (int, float64, bool) {
	for i, words := range pages {
		for _, w := range words {
			if w.text == want {
				return i, w.y, true
			}
		}
	}
	return -1, 0, false
}

func TestEquivalenceFixtureCarriesCurrency(t *testing.T) {
	in := equivalenceQuotation(t)
	if in.Currency != "IDR" {
		t.Errorf("seam currency = %q; want IDR", in.Currency)
	}
	if !strings.Contains(in.HTML, "Unit Price IDR") {
		t.Errorf("fixture HTML does not carry an IDR unit-price header; " +
			"the browser would render a different document than the native renderer")
	}
}

const noColumnMaxX = 90.0

type pdftotextWord struct {
	text string
	x    float64
	y    float64
}

func pageShape(t *testing.T, pdf []byte) (pages int, firstPerPage []int) {
	t.Helper()
	for _, words := range extractPages(t, pdf) {
		pages++

		lowest := 0
		for _, w := range words {
			if w.x >= noColumnMaxX || !bareInt(w.text) {
				continue
			}
			n, err := strconv.Atoi(w.text)
			if err != nil || n < 1 {
				continue
			}
			if lowest == 0 || n < lowest {
				lowest = n
			}
		}
		firstPerPage = append(firstPerPage, lowest)
	}
	return pages, firstPerPage
}

func extractPages(t *testing.T, pdf []byte) [][]pdftotextWord {
	t.Helper()
	path := filepath.Join(t.TempDir(), "out.pdf")
	if err := os.WriteFile(path, pdf, 0o644); err != nil {
		t.Fatal(err)
	}
	out, err := exec.Command("pdftotext", "-bbox-layout", path, "-").Output()
	if err != nil {
		t.Skipf("pdftotext unavailable, cannot compare the renderers: %v", err)
	}

	var pages [][]pdftotextWord
	dec := xml.NewDecoder(bytes.NewReader(out))
	var word *pdftotextWord
	var text strings.Builder
	for {
		tok, err := dec.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatalf("parse pdftotext output: %v", err)
		}
		switch t := tok.(type) {
		case xml.StartElement:
			switch t.Name.Local {
			case "page":
				pages = append(pages, nil)
			case "word":
				word = &pdftotextWord{}
				for _, a := range t.Attr {
					switch a.Name.Local {
					case "xMin":
						word.x, _ = strconv.ParseFloat(a.Value, 64)
					case "yMin":
						word.y, _ = strconv.ParseFloat(a.Value, 64)
					}
				}
				text.Reset()
			}
		case xml.CharData:
			if word != nil {
				text.Write(t)
			}
		case xml.EndElement:
			switch t.Name.Local {
			case "word":
				if word != nil && len(pages) > 0 {
					word.text = strings.TrimSpace(text.String())
					pages[len(pages)-1] = append(pages[len(pages)-1], *word)
				}
				word, text = nil, strings.Builder{}
			case "page":
				word = nil
			}
		}
	}
	return pages
}

func bareInt(s string) bool {
	if s == "" || len(s) > 3 {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

func pdfText(t *testing.T, pdf []byte) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "out.pdf")
	if err := os.WriteFile(path, pdf, 0o644); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	cmd := exec.Command("pdftotext", "-layout", path, "-")
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		t.Skipf("pdftotext unavailable, cannot compare the renderers: %v", err)
	}
	return out.String()
}

func requireChrome(t *testing.T) {
	t.Helper()
	if os.Getenv("VERA_RUN_CHROME_TESTS") == "" {
		t.Skip("set VERA_RUN_CHROME_TESTS=1; comparing the renderers needs a real browser")
	}
}

type fixtureItem struct {
	No        int
	Qty       string
	UoM       string
	DescMain  string
	SubItems  []string
	UnitPrice string
	Total     string
}

func refItems() []fixtureItem {
	return []fixtureItem{
		{
			No:  1,
			Qty: "1", UoM: "Lot",
			DescMain: "Supply & Install lighting sensor system (PIR Schneider) at AHU block 3, " +
				"Mezzanine Front & Rear with following scopes:",
			SubItems: []string{
				"6 sensors at Front AHU and 6 sensors at Rear AHU",
				"6-units batten fixtures with guard (2x 1200mm LED tubes)",
				"Rewiring with Auto-Manual selector and lighting switch",
			},
			UnitPrice: "133.083.750", Total: "133.083.750",
		},
		{
			No:  2,
			Qty: "1", UoM: "Lot",
			DescMain: "Supply & Install lighting sensor system (PIR Schneider) 14 sensors " +
				"at CDA block 4.3",
			UnitPrice: "68.965.500", Total: "68.965.500",
		},
		{
			No:  3,
			Qty: "1", UoM: "Lot",
			DescMain: "Supply & Install lighting sensor system (PIR Schneider) 5 sensors " +
				"at office block 9",
			UnitPrice: "25.495.500", Total: "25.495.500",
		},
		{
			No:  4,
			Qty: "1", UoM: "Lot",
			DescMain:  "Supply and install aircond automation system at Mesjid Batam 1:",
			SubItems:  []string{"Metal enclosure panel with timers", "Zelio Schneider programmable controller", "Wiring and commissioning"},
			UnitPrice: "38.136.000", Total: "38.136.000",
		},
		{
			No:  5,
			Qty: "2", UoM: "Lot",
			DescMain: "Supply & install exhaust fan system at CDA block 2:",
			SubItems: []string{
				"4 units axial exhaust fan 18 1.5HP",
				"Galvanized ducting complete with damper and grille",
				"Electrical wiring and control panel",
			},
			UnitPrice: "31.625.000", Total: "63.250.000",
		},
		{
			No:  6,
			Qty: "12", UoM: "Lot",
			DescMain:  "Monthly preventive maintenance for HVAC system at main office building",
			UnitPrice: "9.180.000", Total: "110.160.000",
		},
		{
			No:  7,
			Qty: "48", UoM: "EA",
			DescMain: "Supply and delivery of LED batten light fixture 2x18W complete with:",
			SubItems: []string{
				"Emergency battery backup", "Surface mounting bracket",
				"3-year manufacturer warranty",
			},
			UnitPrice: "560.500", Total: "26.904.000",
		},
		{
			No:  8,
			Qty: "1", UoM: "Lot",
			DescMain: "Electrical installation and rewiring for production line extension:",
			SubItems: []string{
				"Main distribution board upgrade (200A)",
				"Cable tray and trunking installation",
				"Power point and lighting circuit wiring",
				"Testing and certification",
			},
			UnitPrice: "86.350.000", Total: "86.350.000",
		},
		{
			No:  9,
			Qty: "85", UoM: "Meter",
			DescMain:  "Supply, fabrication, and installation of cable ladder system:",
			SubItems:  []string{"Hot-dip galvanized steel, 600mm width", "Wall brackets and support arms", "Expansion joints and coupler plates"},
			UnitPrice: "476.000", Total: "40.460.000",
		},
		{
			No:  10,
			Qty: "1", UoM: "Lot",
			DescMain:  "Testing and commissioning services for entire electrical installation scope",
			UnitPrice: "16.830.000",
			Total:     "16.830.000",
		},
		{
			No:  11,
			Qty: "120", UoM: "PC",
			DescMain:  "Schneider MCB 1P 16A single pole circuit breaker",
			UnitPrice: "97.750",
			Total:     "11.730.000",
		},
		{
			No:  12,
			Qty: "250", UoM: "Meter",
			DescMain:  "PVC conduit pipe 25mm complete with fittings and saddles",
			UnitPrice: "20.700",
			Total:     "5.175.000",
		},
		{
			No:  13,
			Qty: "2", UoM: "Set",
			DescMain:  "Fire alarm control panel addressable 4-loop complete with battery backup",
			UnitPrice: "53.200.000",
			Total:     "106.400.000",
		},
	}
}

func descHTML(f fixtureItem) string {
	return `<div class="desc-main">` + f.DescMain + `</div>`
}

func descLines(f fixtureItem) []quotation.DescriptionLine {
	if len(f.SubItems) == 0 {
		return nil
	}
	out := make([]quotation.DescriptionLine, 0, len(f.SubItems))
	for i, s := range f.SubItems {
		out = append(out, quotation.DescriptionLine{
			No:   fmt.Sprintf("%d.%d", f.No, i+1),
			Text: s,
		})
	}
	return out
}

func equivalenceQuotation(t *testing.T) quotation.Input {
	t.Helper()
	return equivalenceFixture(t, nil)
}

func equivalenceFixture(t *testing.T, edit func(*Quotation)) quotation.Input {
	t.Helper()

	logo, err := backAssets.ReadFile("assets/arcon-logo.png")
	if err != nil {
		t.Fatal(err)
	}
	const verifyURL = "https://verify.example.invalid/v/2e51f59464af4b00"
	qrPNG, err := qrcode.Encode(verifyURL, qrcode.Medium, 256)
	if err != nil {
		t.Fatal(err)
	}

	q := &Quotation{}
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup: %v", err)
	}
	quotationDataFromEngineInput(t, q, logo, qrPNG)
	if edit != nil {
		edit(q)
		q.Data.Terms = q.termsLines()
	}

	in, err := q.renderInput()
	if err != nil {
		t.Fatalf("build renderer input: %v", err)
	}
	return in
}

func quotationDataFromEngineInput(t *testing.T, q *Quotation, logo, qrPNG []byte) {
	t.Helper()

	d := &q.Data
	d.Subject = "Supply & Installation of Electrical and Mechanical Systems at PT Example Plant"
	d.Date = "September 23, 2026"
	d.ValidUntil = "October 23, 2026"
	d.CompanyName = "PT. Arcon Penta Persada"
	d.CompanyAddress = "Komp. Ruko Legenda Gemilang, Blok D. NO 12, Baloi Permai, Batam\n" +
		"Kota, Kota Batam, Provinsi Kepulauan Riau, 29431, Indonesia"
	d.LogoBase64 = "data:image/png;base64," + base64.StdEncoding.EncodeToString(logo)
	d.VerifyQRBase64 = "data:image/png;base64," + base64.StdEncoding.EncodeToString(qrPNG)

	d.RecipientName = "Budi Santoso"
	d.RecipientCompany = "PT. Infineon Technologies Batam"
	d.RecipientAddress = "Komp. Ruko Legenda Gemilang, Blok D. NO 12, Baloi Permai, Batam\n" +
		"Kota, Kota Batam, Provinsi Kepulauan Riau, 29431, Indonesia"

	d.QuoteNumber = "1502260002"
	d.RevisionID = 0
	d.VerifyShortID = "2e51f59464af4b00"
	d.VerifyURL = verifyURLForTest

	d.Validity = 30
	d.PaymentTerm = 90
	d.LeadTime = "60 Days"
	d.LeadTimeDays = 60
	d.DiscountPercent = 5
	d.Incoterm = "FOB"

	d.Labels = labels.DefaultLabels()
	d.Terms = d.Labels.Terms(labels.TermsValues{
		PaymentTerm: d.PaymentTerm,
		Validity:    d.Validity,
		LeadTime:    d.LeadTime,
		Incoterm:    d.Incoterm,
	})

	d.Currency = currency.Normalize("IDR")
	d.CurrencyPrefix, d.CurrencySuffix = currency.Affixes(d.Currency)

	d.DisplaySubTotal = "732.939.750"
	d.DisplayDiscountAmount = "36.646.987"
	d.DisplayPpnAmount = "76.592.203"
	d.DisplayGrandTotal = "772.884.966"

	for _, f := range refItems() {
		d.Items = append(d.Items, QuotationItem{
			No:               uint32(f.No),
			DisplayDesc:      template.HTML(descHTML(f)),
			DescriptionLines: descLines(f),
			UoM:              f.UoM,
			DisplayUnitPrice: f.UnitPrice,
			DisplayTotal:     f.Total,
			Qty:              mustAtoi(t, f.Qty),
		})
	}
}

const verifyURLForTest = "https://verify.example.invalid/v/2e51f59464af4b00"

func mustAtoi(t *testing.T, s string) uint32 {
	t.Helper()
	var n uint32
	if _, err := fmt.Sscanf(s, "%d", &n); err != nil {
		t.Fatalf("bad fixture quantity %q: %v", s, err)
	}
	return n
}
