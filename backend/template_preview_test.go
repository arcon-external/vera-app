package backend

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"vera-app/backend/auth"
)

func newAdminSampleQuotation(t *testing.T) *Quotation {
	t.Helper()
	q := newTestQuotation()
	q.SetAuthService(auth.AdminTestService())
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup: %v", err)
	}
	return q
}

func countSamplePages(t *testing.T, pdf []byte) int {
	t.Helper()
	pages := strings.Count(string(pdf), "/Type /Page") - strings.Count(string(pdf), "/Type /Pages")
	if pages < 1 {
		t.Fatalf("no page dictionaries in %d rendered bytes", len(pdf))
	}
	return pages
}

func prepareRealQuotation(t *testing.T, q *Quotation) []byte {
	t.Helper()
	if err := q.Prepare(QuotationInput{
		Subject: "real quotation, not the sample", RecipientName: "Siti Rahayu",
		CustomerID: 2, Incoterm: "DAP", Validity: 30, PaymentTerm: 30,
		TaxZone: TaxZoneFTZ, TaxType: TaxTypeGoods,
		Items: []QuotationItemInput{{Description: "real line", UoM: "Pc", Qty: 2, UnitPrice: 1500000}},
	}); err != nil {
		t.Fatalf("Prepare real: %v", err)
	}
	before, err := q.RenderPDF()
	if err != nil {
		t.Fatalf("render real: %v", err)
	}
	return before
}

func TestPreviewTemplateDocumentRendersTwoPageSample(t *testing.T) {
	q := newAdminSampleQuotation(t)
	pdf, err := q.PreviewTemplateDocument(nil, "", "", "", "")
	if err != nil {
		t.Fatalf("preview: %v", err)
	}
	if !strings.HasPrefix(string(pdf), "%PDF") {
		t.Errorf("sample does not start with %%PDF (%d bytes)", len(pdf))
	}
	if got := countSamplePages(t, pdf); got != 2 {
		t.Errorf("sample pages = %d, want 2: the mock must paginate so the repeated header and page numbers render", got)
	}
}

func TestPreviewTemplateDocumentIsStateless(t *testing.T) {
	q := newAdminSampleQuotation(t)
	before := prepareRealQuotation(t, q)
	lastInput := q.lastInput
	data := q.Data
	prepared := q.prepared

	first, err := q.PreviewTemplateDocument(nil, "", "", "", "")
	if err != nil {
		t.Fatalf("first preview: %v", err)
	}
	second, err := q.PreviewTemplateDocument(
		[]CompanyLabelEntry{{Key: "docTitle", Value: "PROPOSAL"}},
		"#1A237E", "#284AF3", "#D6E4FF", "#1a1a1a")
	if err != nil {
		t.Fatalf("second preview: %v", err)
	}
	if len(first) == 0 || len(second) == 0 {
		t.Fatalf("preview returned %d and %d bytes", len(first), len(second))
	}

	if !reflect.DeepEqual(q.lastInput, lastInput) {
		t.Errorf("preview rewrote lastInput: the next export would store the mock as a real signed revision")
	}
	if !reflect.DeepEqual(q.Data, data) {
		t.Errorf("preview rewrote Data: the next export would print the mock")
	}
	if q.prepared != prepared {
		t.Errorf("preview flipped prepared to %v", q.prepared)
	}
	after, err := q.RenderPDF()
	if err != nil {
		t.Fatalf("render after preview: %v", err)
	}
	if !reflect.DeepEqual(normalizePDFTimestamps(after), normalizePDFTimestamps(before)) {
		t.Errorf("RenderPDF after preview differs from before (%d vs %d bytes, ignoring PDF timestamps): the export would print the mock", len(after), len(before))
	}
}

func TestPreviewTemplateDocumentAppliesDraftWording(t *testing.T) {
	q := newAdminSampleQuotation(t)
	plain, err := q.PreviewTemplateDocument(nil, "", "", "", "")
	if err != nil {
		t.Fatalf("plain preview: %v", err)
	}
	reworded, err := q.PreviewTemplateDocument(
		[]CompanyLabelEntry{{Key: "docTitle", Value: "PROPOSAL"}}, "", "", "", "")
	if err != nil {
		t.Fatalf("reworded preview: %v", err)
	}
	if reflect.DeepEqual(normalizePDFTimestamps(plain), normalizePDFTimestamps(reworded)) {
		t.Errorf("a reworded title produced identical bytes: the preview ignores the draft")
	}
	cleared, err := q.PreviewTemplateDocument(
		[]CompanyLabelEntry{{Key: "docTitle", Value: "  "}}, "", "", "", "")
	if err != nil {
		t.Fatalf("cleared preview: %v", err)
	}
	if !reflect.DeepEqual(normalizePDFTimestamps(plain), normalizePDFTimestamps(cleared)) {
		t.Errorf("a cleared label did not fall back to the built-in default")
	}
}

func TestPreviewTemplateDocumentMarksTheSample(t *testing.T) {
	q := newAdminSampleQuotation(t)
	scratch := &Quotation{
		ctx:               q.ctx,
		auth:              q.auth,
		customerDirectory: q.customerDirectory,
	}
	identity, err := q.resolveCompanyIdentity()
	if err != nil {
		t.Fatalf("identity: %v", err)
	}
	scratch.companyIdentity = &identity
	scratch.cssTemplate = q.cssTemplate
	scratch.Data.HtmlTemplate = q.Data.HtmlTemplate
	scratch.Data.CustomCSS = q.Data.CustomCSS
	scratch.Data.LogoBase64 = q.Data.LogoBase64
	scratch.Data.FontRegularBase64 = q.Data.FontRegularBase64
	scratch.Data.FontBoldBase64 = q.Data.FontBoldBase64
	if err := scratch.Prepare(templateSampleInput(2)); err != nil {
		t.Fatalf("prepare sample: %v", err)
	}
	scratch.Data.QuoteNumber = sampleQuoteNumber
	if err := scratch.SetVerifyURL(sampleVerifyBase() + "/v/" + sampleVerifyCode); err != nil {
		t.Fatalf("sample code: %v", err)
	}
	if scratch.Data.QuoteNumber != sampleQuoteNumber {
		t.Errorf("sample number = %q, want the fake %q", scratch.Data.QuoteNumber, sampleQuoteNumber)
	}
	if !strings.HasSuffix(scratch.Data.VerifyURL, "/v/"+sampleVerifyCode) {
		t.Errorf("sample verify URL = %q, want it to carry the non-verifying code", scratch.Data.VerifyURL)
	}
	if scratch.Data.VerifyQRBase64 == "" {
		t.Errorf("sample carries no QR: the code block must still render")
	}
}

func TestPreviewTemplateDocumentRejectsBadHex(t *testing.T) {
	q := newAdminSampleQuotation(t)
	for _, colours := range [][4]string{
		{"red", "", "", ""},
		{"", "#12345", "", ""},
		{"", "", "#GGGGGG", ""},
		{"", "", "", "123456"},
	} {
		if _, err := q.PreviewTemplateDocument(nil, colours[0], colours[1], colours[2], colours[3]); err == nil {
			t.Errorf("colours %q accepted, want a field error holding the last good preview", colours)
		}
	}
	if _, err := q.PreviewTemplateDocument(nil, "", "", "", ""); err != nil {
		t.Errorf("empty colours rejected: %v", err)
	}
}

func TestPreviewTemplateDocumentRequiresAdmin(t *testing.T) {
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup: %v", err)
	}
	if _, err := q.PreviewTemplateDocument(nil, "", "", "", ""); err == nil {
		t.Errorf("staff reached the sample: the binding is company settings and must be admin-only")
	}
	if _, err := q.DownloadTemplateSample(nil, "", "", "", ""); err == nil {
		t.Errorf("staff reached the sample download: the binding is company settings and must be admin-only")
	}
}

func TestTemplateSampleCoversTheShapes(t *testing.T) {
	q := newAdminSampleQuotation(t)
	scratch := &Quotation{
		ctx:               q.ctx,
		auth:              q.auth,
		customerDirectory: q.customerDirectory,
	}
	identity, err := q.resolveCompanyIdentity()
	if err != nil {
		t.Fatalf("identity: %v", err)
	}
	scratch.companyIdentity = &identity
	scratch.cssTemplate = q.cssTemplate
	scratch.Data.HtmlTemplate = q.Data.HtmlTemplate
	scratch.Data.CustomCSS = q.Data.CustomCSS
	if err := scratch.Prepare(templateSampleInput(2)); err != nil {
		t.Fatalf("prepare sample: %v", err)
	}
	page, err := scratch.GetQuotationPreviewHTML()
	if err != nil {
		t.Fatalf("sample HTML: %v", err)
	}
	discounted := false
	for _, item := range scratch.Data.Items {
		if item.DiscountEnabled && item.DisplayUnitPrice != item.DisplayListUnitPrice {
			discounted = true
		}
	}
	if !discounted {
		t.Errorf("no discounted row in the mock: the Disc. column would print identical figures")
	}
	if !strings.Contains(page, "After Disc. IDR") {
		t.Errorf("After Disc. column header missing from the sample")
	}
	bodies := strings.Count(page, `<tbody class="item">`)
	if bodies < 2 {
		t.Errorf("package bodies = %d, want at least 2 (one B, one C)", bodies)
	}
	if got := strings.Count(page, `<ul class="desc-subitems">`); got != 2 {
		t.Errorf("detail bullet lists = %d, want 2", got)
	}
	found := false
	for _, item := range scratch.Data.Items {
		if len(item.SubItems) > 0 && item.ShowSubPrices {
			for _, sub := range item.SubItems {
				if strings.Contains(sub.SubNo, ".") {
					found = true
				}
			}
		}
	}
	if !found {
		t.Errorf("no X.Y sub numbering in the mock: the split line is missing")
	}
	if scratch.Data.PpnAmount == 0 {
		t.Errorf("sample carries no PPN: the mock must exercise the tax row")
	}
}

func sampleHTML(t *testing.T, q *Quotation, entries []CompanyLabelEntry, deep, accent, soft, ink string) string {
	t.Helper()
	page, err := q.PreviewTemplateHTML(entries, deep, accent, soft, ink)
	if err != nil {
		t.Fatalf("PreviewTemplateHTML: %v", err)
	}
	return page
}

func TestPreviewTemplateHTMLMatchesRenderInput(t *testing.T) {
	q := newAdminSampleQuotation(t)
	entries := []CompanyLabelEntry{{Key: "docTitle", Value: "PROPOSAL"}}
	page := sampleHTML(t, q, entries, "#1A237E", "#284AF3", "#D6E4FF", "#1a1a1a")

	scratch, err := q.templateSampleScratch(entries, "#1A237E", "#284AF3", "#D6E4FF", "#1a1a1a")
	if err != nil {
		t.Fatalf("templateSampleScratch: %v", err)
	}
	in, err := scratch.renderInput()
	if err != nil {
		t.Fatalf("renderInput: %v", err)
	}
	if page != in.HTML {
		t.Errorf("PreviewTemplateHTML did not return renderInput's body: %d bytes returned, %d in the renderer's input",
			len(page), len(in.HTML))
	}

	for _, want := range []string{
		"<!DOCTYPE html>",
		"<style>",
		"data:image/png;base64,",
		"data:font/ttf;base64,",
	} {
		if !strings.Contains(page, want) {
			t.Errorf("the sample HTML does not contain %q: srcDoc needs a self-contained document", want)
		}
	}
	if strings.HasPrefix(page, "%PDF") {
		t.Error("the HTML binding returned PDF bytes")
	}
}

func TestPreviewTemplateHTMLIsCompactAndSelfContained(t *testing.T) {
	q := newAdminSampleQuotation(t)
	page := sampleHTML(t, q, nil, "", "", "", "")
	if len(page) > 256<<10 {
		t.Errorf("snapshot is %d bytes; want under 256 KiB with subset fonts", len(page))
	}
	for _, want := range []string{
		"<!DOCTYPE html>",
		"<style>",
		"data:image/png;base64,",
		"data:font/ttf;base64,",
	} {
		if !strings.Contains(page, want) {
			t.Errorf("snapshot does not contain %q", want)
		}
	}
}

func TestPreviewTemplateHTMLAppliesTheDraft(t *testing.T) {
	q := newAdminSampleQuotation(t)
	plain := sampleHTML(t, q, nil, "", "", "", "")
	reworded := sampleHTML(t, q, []CompanyLabelEntry{{Key: "docTitle", Value: "PROPOSAL"}}, "", "", "", "")
	if plain == reworded {
		t.Error("a reworded title produced identical HTML: the preview ignores the draft")
	}
	if !strings.Contains(reworded, "PROPOSAL") {
		t.Error("the reworded sample does not print the draft title")
	}
	cleared := sampleHTML(t, q, []CompanyLabelEntry{{Key: "docTitle", Value: "  "}}, "", "", "", "")
	if plain != cleared {
		t.Error("a cleared label did not fall back to the built-in default")
	}

	coloured := sampleHTML(t, q, nil, "#123456", "#234567", "#345678", "#456789")
	for _, want := range []string{"--deep-blue: #123456", "--accent-blue: #234567", "--soft-blue: #345678", "--ink: #456789"} {
		if !strings.Contains(coloured, want) {
			t.Errorf("the draft colour %q is missing from the inlined stylesheet", want)
		}
	}
	for _, want := range []string{"--paper: #FFFFFF", "--green: #228B22"} {
		if !strings.Contains(coloured, want) {
			t.Errorf("fixed colour %q moved with the brand: it must not be derived from the four bases", want)
		}
	}
}

func TestPreviewTemplateHTMLIsStateless(t *testing.T) {
	q := newAdminSampleQuotation(t)
	before := prepareRealQuotation(t, q)
	lastInput := q.lastInput
	data := q.Data
	prepared := q.prepared

	first := sampleHTML(t, q, nil, "", "", "", "")
	second := sampleHTML(t, q, []CompanyLabelEntry{{Key: "docTitle", Value: "PROPOSAL"}},
		"#1A237E", "#284AF3", "#D6E4FF", "#1a1a1a")
	if len(first) == 0 || len(second) == 0 {
		t.Fatalf("previews returned %d and %d bytes", len(first), len(second))
	}

	if !reflect.DeepEqual(q.lastInput, lastInput) {
		t.Errorf("preview rewrote lastInput: the next export would store the mock as a real signed revision")
	}
	if !reflect.DeepEqual(q.Data, data) {
		t.Errorf("preview rewrote Data: the next export would print the mock")
	}
	if q.prepared != prepared {
		t.Errorf("preview flipped prepared to %v", q.prepared)
	}
	after, err := q.RenderPDF()
	if err != nil {
		t.Fatalf("render after preview: %v", err)
	}
	if !reflect.DeepEqual(normalizePDFTimestamps(after), normalizePDFTimestamps(before)) {
		t.Errorf("RenderPDF after preview differs from before (%d vs %d bytes, ignoring PDF timestamps): the export would print the mock",
			len(after), len(before))
	}
}

func TestPreviewTemplateHTMLRejectsBadHex(t *testing.T) {
	q := newAdminSampleQuotation(t)
	for _, colours := range [][4]string{
		{"red", "", "", ""},
		{"", "#12345", "", ""},
		{"", "", "#GGGGGG", ""},
		{"", "", "", "123456"},
	} {
		if _, err := q.PreviewTemplateHTML(nil, colours[0], colours[1], colours[2], colours[3]); err == nil {
			t.Errorf("colours %q accepted, want a field error holding the last good preview", colours)
		}
	}
	if _, err := q.PreviewTemplateHTML(nil, "", "", "", ""); err != nil {
		t.Errorf("empty colours rejected: %v", err)
	}
}

func TestPreviewTemplateHTMLRequiresAdmin(t *testing.T) {
	q := newTestQuotation()
	q.SetAuthService(auth.StaffTestService())
	if err := Startup(q, context.Background()); err != nil {
		t.Fatalf("startup: %v", err)
	}
	if _, err := q.PreviewTemplateHTML(nil, "", "", "", ""); err == nil {
		t.Errorf("staff reached the sample: the binding is company settings and must be admin-only")
	}
}

func TestSnapshotFontSubsetIncludesCustomUnitLabels(t *testing.T) {
	q := newAdminSampleQuotation(t)
	set, err := loadSnapshotFonts()
	if err != nil {
		t.Fatalf("loadSnapshotFonts: %v", err)
	}
	q.Data = QuotationData{}
	q.units = map[string]string{"unit": "Ω㎡"}
	if err := q.updateSnapshotFonts(); err != nil {
		t.Fatalf("updateSnapshotFonts: %v", err)
	}
	runes := make(map[rune]bool, len(set.baseRunes)+2)
	for r := range set.baseRunes {
		runes[r] = true
	}
	runes['Ω'] = true
	runes['㎡'] = true
	wantRegular := snapshotFontBase64(set.regular, runes)
	if wantRegular == set.baseRegular {
		t.Fatal("custom unit label glyphs are already in the base subset; choose glyphs outside the base set")
	}
	if q.Data.FontRegularBase64 != wantRegular {
		t.Error("regular snapshot font subset is missing custom unit label runes")
	}
	if wantBold := snapshotFontBase64(set.bold, runes); q.Data.FontBoldBase64 != wantBold {
		t.Error("bold snapshot font subset is missing custom unit label runes")
	}
}

func TestDownloadTemplateSampleWritesFile(t *testing.T) {
	q := newAdminSampleQuotation(t)
	path := filepath.Join(t.TempDir(), "sample.pdf")
	previous := saveFileDialog
	saveFileDialog = func(context.Context, runtime.SaveDialogOptions) (string, error) {
		return path, nil
	}
	defer func() { saveFileDialog = previous }()

	got, err := q.DownloadTemplateSample(nil, "", "", "", "")
	if err != nil {
		t.Fatalf("download: %v", err)
	}
	if got != path {
		t.Errorf("download path = %q, want %q", got, path)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read sample: %v", err)
	}
	if !strings.HasPrefix(string(raw), "%PDF") {
		t.Errorf("downloaded sample is not a PDF (%d bytes)", len(raw))
	}

	saveFileDialog = func(context.Context, runtime.SaveDialogOptions) (string, error) {
		return "", nil
	}
	if _, err := q.DownloadTemplateSample(nil, "", "", "", ""); err == nil {
		t.Errorf("cancelled download returned no error")
	}
}
