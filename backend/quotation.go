package backend

import (
	"bytes"
	"context"
	"encoding/base64"
	"fmt"
	"html/template"
	"os"
	"strconv"
	"strings"
	texttemplate "text/template"
	"time"
	"unicode/utf8"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"vera-app/backend/apicontract"
	"vera-app/backend/auth"
	"vera-app/backend/currency"
	"vera-app/backend/labels"
	notepkg "vera-app/backend/note"
	"vera-app/backend/render"
	"vera-app/backend/render/quotation"
	"vera-app/backend/store"
	"vera-app/backend/theme"
)

type QuotationInput struct {
	Incoterm        string
	Subject         string
	RecipientName   string
	Note            string
	TaxZone         string
	TaxCategory     string
	TaxType         string
	ServiceCategory string
	Items           []QuotationItemInput
	DiscountPercent uint8
	PaymentTerm     uint8
	LeadTimeYears   uint8
	LeadTimeMonths  uint8
	LeadTimeWeeks   uint8
	LeadTimeDays    uint8
	CustomerID      uint8
	Validity        uint8
}

type QuotationSubItemInput struct {
	Description     string
	UoM             string
	UnitCost        uint64
	Qty             uint32
	MarginPercent   uint16
	DiscountPercent uint16
	DiscountEnabled bool
	MarginEnabled   bool
	No              uint32
	SubSubItems     []QuotationSubSubItemInput
}

type QuotationSubSubItemInput struct {
	Description string
}

type QuotationItemInput struct {
	Description     string
	UoM             string
	SubItems        []QuotationSubItemInput
	UnitPrice       uint64
	Qty             uint32
	No              uint32
	MarginPercent   uint16
	DiscountPercent uint16
	DiscountEnabled bool
	MarginEnabled   bool
	ShowSubPrices   bool
}

type QuotationSubItem struct {
	Description         string
	SubNo               string
	UoM                 string
	SubSubItems         []QuotationSubSubItem
	DisplayUnitPrice    string
	DisplayTotal        string
	DisplayDiscount     string
	DisplayListPrice    string
	DisplayMarginAmount string
	OriginalUnitPrice   uint64
	OriginalTotal       uint64
	UnitPrice           uint64
	Total               uint64
	ListUnitPrice       uint64
	DiscountAmount      uint64
	MarginAmount        int64
	DiscountPercent     uint16
	MarginPercent       uint16
	DiscountEnabled     bool
	MarginEnabled       bool
	Qty                 uint32
	No                  uint32
}

type QuotationSubSubItem struct {
	Description string
}

type QuotationItem struct {
	Description              string
	DisplayDesc              template.HTML
	UoM                      string
	DisplayOriginalUnitPrice string
	DisplayOriginalTotal     string
	DisplayUnitPrice         string
	DisplayTotal             string
	DisplayMarginAmount      string
	SubItems                 []QuotationSubItem
	DescriptionLines         []quotation.DescriptionLine
	OriginalUnitPrice        uint64
	OriginalTotal            uint64
	MarginAmount             int64
	UnitPrice                uint64
	Total                    uint64
	ListUnitPrice            uint64
	ListTotal                uint64
	DiscountAmount           uint64
	DisplayDiscount          string
	DisplayListUnitPrice     string
	MarginPercent            uint16
	DiscountPercent          uint16
	MarginEnabled            bool
	DiscountEnabled          bool
	ShowSubPrices            bool
	No                       uint32
	Qty                      uint32
}

type QuotationData struct {
	HtmlTemplate              *template.Template
	DisplayDiscountAmount     string
	TaxZone                   string
	LogoBase64                string
	FontRegularBase64         string
	FontBoldBase64            string
	Date                      string
	ValidUntil                string
	CompanyName               string
	Incoterm                  string
	Currency                  string
	CurrencyPrefix            string
	CurrencySuffix            string
	Labels                    labels.DocumentLabels
	ThemeQDeep                string
	ThemeQAccent              string
	ThemeQSoft                string
	ThemeQInk                 string
	Palette                   theme.Palette
	RecipientName             string
	RecipientCompany          string
	RecipientAddress          string
	QuoteNumber               string
	QuoteUUID                 string
	VerifyURL                 string
	VerifyQRBase64            string
	VerifyShortID             string
	ServiceCategory           string
	Subject                   string
	Note                      string
	NoteHTML                  template.HTML
	DisplaySubTotal           string
	TaxType                   string
	CustomCSS                 template.CSS
	DisplayGrandTotal         string
	CompanyAddress            string
	TaxCategory               string
	DisplayNettProfit         string
	DisplayTaxAmount          string
	TaxLabel                  string
	DisplayPpnAmount          string
	Items                     []QuotationItem
	GrandTotal                uint64
	SellGrandTotal            uint64
	TaxAmount                 uint64
	DiscountAmount            uint64
	OriginalGrandTotal        uint64
	NettProfit                int64
	OriginalDiscountAmount    uint64
	OriginalSubTotal          uint64
	ProfitAmount              int64
	MarginalizedGrandAfterTax uint64
	PpnAmount                 uint64
	RowDiscountTotal          uint64
	SubTotal                  uint64
	TaxRateBps                uint16
	RevisionID                uint16
	DiscountPercent           uint8
	LeadTime                  string
	Terms                     []string
	LeadTimeYears             uint8
	LeadTimeMonths            uint8
	LeadTimeWeeks             uint8
	LeadTimeDays              uint8
	PaymentTerm               uint8
	CustomerID                uint8
	Validity                  uint8
}

type Quotation struct {
	ctx                 context.Context
	store               *store.Store
	auth                *auth.Service
	companyIdentity     *CompanyIdentity
	cssTemplate         *texttemplate.Template
	archiveQuoteNumber  string
	customerDirectory   []ManagedClient
	lastInput           QuotationInput
	Data                QuotationData
	units               map[string]string
	canonicalUoM        string
	archiveRevision     uint16
	prepared            bool
	activeDraftID       int64
	correctionRevision  bool
	correctionReason    string
	correctionIssuedDay time.Time
}

type CompanyIdentity struct {
	Name             string
	Address          string
	Currency         string
	CanonicalUoM     string
	ApprovalRequired bool `json:"approvalRequired"`
	Units            map[string]string
	ThemeQDeep       string
	ThemeQAccent     string
	ThemeQSoft       string
	ThemeQInk        string
	Labels           labels.DocumentLabels
}

func defaultUnitsMap() map[string]string {
	return map[string]string{
		"Lot":     "Lot",
		"Pc":      "Pc",
		"EA":      "EA",
		"LS":      "LS",
		"set":     "set",
		"meter":   "meter",
		"m2":      "m2",
		"m3":      "m3",
		"Hour":    "Hour",
		"Day":     "Day",
		"Week":    "Week",
		"Month":   "Month",
		"Year":    "Year",
		"Quarter": "Quarter",
	}
}

func completeIdentity(identity CompanyIdentity) CompanyIdentity {
	if len(identity.Units) == 0 {
		identity.Units = defaultUnitsMap()
	}
	if identity.CanonicalUoM == "" {
		identity.CanonicalUoM = "Lot"
	}
	identity.Labels = identity.Labels.WithDefaults()
	return identity
}

func DefaultCompanyIdentity() CompanyIdentity {
	return CompanyIdentity{
		Name:         "PT Arcon Penta Persada",
		Address:      "Perkantoran Graha Kadin Blk C no. 6 Jl. Engku Putri, Kel. Belian, Kec. Batam, Kota Batam 29433, Indonesia",
		CanonicalUoM: "Lot",
		Units:        defaultUnitsMap(),
	}
}

func (q *Quotation) RefreshCompanyIdentity() error {
	if err := q.requireUser(q.ctx); err != nil {
		return err
	}
	client, err := api()
	if err != nil {
		return err
	}
	var profile CompanyProfile
	if err := client.Get("/v1/company", &profile); err != nil {
		return err
	}
	var units struct {
		Units []CompanyUnit `json:"units"`
	}
	if err := client.Get("/v1/company/units", &units); err != nil {
		return err
	}
	unitMap := make(map[string]string, len(units.Units))
	for _, unit := range units.Units {
		unitMap[unit.Value] = unit.Label
	}
	var labelResponse struct {
		Labels []CompanyLabelEntry `json:"labels"`
	}
	effective := labels.DefaultLabels()
	if err := client.Get("/v1/company/labels", &labelResponse); err == nil {
		overrides := make(map[string]string, len(labelResponse.Labels))
		for _, label := range labelResponse.Labels {
			overrides[label.Key] = label.Value
		}
		effective = labels.ResolveOverrides(overrides)
	}
	q.companyIdentity = &CompanyIdentity{
		Name:             profile.LegalName,
		Address:          profile.Address,
		Currency:         profile.Currency,
		CanonicalUoM:     profile.CanonicalUoM,
		ApprovalRequired: profile.ApprovalRequired,
		Units:            unitMap,
		ThemeQDeep:       profile.ThemeQDeep,
		ThemeQAccent:     profile.ThemeQAccent,
		ThemeQSoft:       profile.ThemeQSoft,
		ThemeQInk:        profile.ThemeQInk,
		Labels:           effective,
	}
	if profile.HasLogo {
		var artwork struct {
			LogoBase64 string `json:"logoBase64"`
			LogoMime   string `json:"logoMime"`
		}
		if err := client.Get("/v1/admin/company/logo", &artwork); err != nil {
			return err
		}
		if artwork.LogoBase64 == "" {
			return fmt.Errorf("company has no uploaded logo")
		}
		q.Data.LogoBase64 = artwork.LogoBase64
	}
	return nil
}

func (q *Quotation) resolveCompanyIdentity() (CompanyIdentity, error) {
	if q.store != nil {
		profile, err := q.store.GetCompanyProfile(q.context())
		if err != nil {
			return CompanyIdentity{}, err
		}
		units, err := q.store.GetCompanyUnits(q.context())
		if err != nil {
			return CompanyIdentity{}, err
		}
		unitMap := make(map[string]string, len(units))
		for _, unit := range units {
			unitMap[unit.Value] = unit.Label
		}
		effective, err := q.store.GetCompanyLabels(q.context())
		if err != nil {
			return CompanyIdentity{}, err
		}
		return completeIdentity(CompanyIdentity{
			Name:             profile.LegalName,
			Address:          profile.Address,
			Currency:         profile.Currency,
			CanonicalUoM:     profile.CanonicalUoM,
			ApprovalRequired: profile.ApprovalRequired,
			Units:            unitMap,
			ThemeQDeep:       profile.ThemeQDeep,
			ThemeQAccent:     profile.ThemeQAccent,
			ThemeQSoft:       profile.ThemeQSoft,
			ThemeQInk:        profile.ThemeQInk,
			Labels:           effective,
		}), nil
	}
	if q.companyIdentity == nil {
		if err := q.RefreshCompanyIdentity(); err != nil {
			return DefaultCompanyIdentity(), nil
		}
	}
	identity := completeIdentity(*q.companyIdentity)
	if strings.TrimSpace(identity.Name) == "" {
		identity.Name = DefaultCompanyIdentity().Name
	}
	return identity, nil
}

func (q *Quotation) SetStore(database *store.Store) {
	q.store = database
}

func (q *Quotation) SetAuthService(service *auth.Service) {
	q.auth = service
}

func (q *Quotation) requireUser(ctx context.Context) error {
	if q.auth != nil {
		_, err := q.auth.RequireUser(ctx)
		return err
	}
	if SessionToken() == "" {
		return fmt.Errorf("not signed in")
	}
	return nil
}

func (q *Quotation) requireAdmin(ctx context.Context) error {
	if q.auth != nil {
		_, err := q.auth.RequireAdmin(ctx)
		return err
	}
	return requireAdminSession()
}

func requireAdminSession() error {
	if SessionToken() == "" {
		return fmt.Errorf("not signed in")
	}
	user, err := NewAuthAPI().CurrentUser()
	if err != nil {
		return fmt.Errorf("check admin role: %w", err)
	}
	if user.Role != "admin" {
		return fmt.Errorf("admin access required")
	}
	return nil
}

func (q *Quotation) SetRevisionContext(quoteNumber string, revision uint16) error {
	if err := q.requireUser(q.ctx); err != nil {
		return err
	}
	if strings.TrimSpace(quoteNumber) == "" {
		return fmt.Errorf("quote number is required for a revision")
	}
	q.archiveQuoteNumber = strings.TrimSpace(quoteNumber)
	q.archiveRevision = revision
	q.Data.QuoteNumber = q.archiveQuoteNumber
	q.Data.RevisionID = revision
	q.correctionRevision = false
	q.correctionReason = ""
	q.correctionIssuedDay = time.Time{}
	return nil
}

func (q *Quotation) SetCorrectionContext(id int64, quoteNumber string, revision uint16, reason string) error {
	if err := q.requireUser(q.ctx); err != nil {
		return err
	}
	trimmedNumber := strings.TrimSpace(quoteNumber)
	if id < 1 || trimmedNumber == "" {
		return fmt.Errorf("quotation and quote number are required for a correction")
	}
	trimmedReason := strings.TrimSpace(reason)
	if utf8.RuneCountInString(trimmedReason) > 500 {
		return store.ErrQuotationCorrectionReasonTooLong
	}
	if revision > 255 {
		return fmt.Errorf("invalid revision")
	}
	client, err := api()
	if err != nil {
		return err
	}
	var detail apicontract.QuotationDetail
	path := "/v1/quotations/" + strconv.FormatInt(id, 10) +
		"?revision=" + strconv.Itoa(int(revision))
	if err := client.Get(path, &detail); err != nil {
		return err
	}
	if detail.QuoteNumber != trimmedNumber || detail.Revision != int16(revision) {
		return fmt.Errorf("quotation revision not found")
	}
	if !detail.CanCorrectSameRevision {
		switch detail.SameRevisionCorrectionBlockedReason {
		case "quotation_closed":
			return store.ErrQuotationClosed
		case "revision_not_latest":
			return store.ErrQuotationRevisionNotLatest
		case "revision_has_purchase_orders":
			return store.ErrQuotationRevisionHasPurchaseOrders
		default:
			return fmt.Errorf("this revision cannot be corrected")
		}
	}
	issuedDay, err := time.Parse("2006-01-02", strings.TrimSpace(detail.IssuedAt))
	if err != nil {
		return fmt.Errorf("quotation issue date is unavailable")
	}
	q.correctionIssuedDay = time.Date(
		issuedDay.Year(), issuedDay.Month(), issuedDay.Day(), 0, 0, 0, 0, time.UTC)
	q.correctionRevision = true
	q.correctionReason = trimmedReason
	q.archiveQuoteNumber = trimmedNumber
	q.archiveRevision = revision
	q.Data.QuoteNumber = trimmedNumber
	q.Data.RevisionID = revision
	return nil
}

func (q *Quotation) SetDraftContext(draftID int64) error {
	if err := q.requireUser(q.ctx); err != nil {
		return err
	}
	q.activeDraftID = draftID
	return nil
}

func (q *Quotation) ClearDraftContext() {
	q.activeDraftID = 0
}

func (q *Quotation) ClearRevisionContext() {
	q.archiveQuoteNumber = ""
	q.archiveRevision = 0
	q.Data.QuoteNumber = ""
	q.Data.RevisionID = 0
	q.correctionRevision = false
	q.correctionReason = ""
	q.correctionIssuedDay = time.Time{}
}

func Startup(quotation *Quotation, ctx context.Context) error {
	quotation.ctx = ctx

	err := readTemplate(quotation)
	if err != nil {
		return err
	}

	return nil
}

func (q *Quotation) ListCustomers() ([]ManagedClient, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return nil, err
	}
	client, err := api()
	if err != nil {
		return nil, err
	}
	var response struct {
		Clients []ManagedClient `json:"clients"`
	}
	if err := client.Get("/v1/clients", &response); err != nil {
		return nil, err
	}
	if response.Clients == nil {
		response.Clients = []ManagedClient{}
	}
	q.customerDirectory = response.Clients
	return response.Clients, nil
}

func (q *Quotation) resolveCustomer(id uint8) (company, address string, err error) {
	if q.store != nil {
		ref, err := q.store.GetCustomerByCode(q.context(), int(id))
		if err != nil {
			return "", "", fmt.Errorf("invalid customer ID: %d", id)
		}
		return ref.Name, ref.Address, nil
	}
	lookup := func() (string, string, bool) {
		for _, entry := range q.customerDirectory {
			if int(entry.Code) == int(id) {
				return entry.Name, entry.PrimaryAddress, true
			}
		}
		return "", "", false
	}
	if company, address, ok := lookup(); ok {
		return company, address, nil
	}
	if _, err := q.ListCustomers(); err != nil {
		return "", "", fmt.Errorf("invalid customer ID: %d (refresh the client list and try again)", id)
	}
	if company, address, ok := lookup(); ok {
		return company, address, nil
	}
	return "", "", fmt.Errorf("invalid customer ID: %d", id)
}

func FormatQuoteNumber(cusID uint8, yy uint8, seq int64) string {
	return apicontract.FormatQuoteNumber(int(cusID), int(yy), seq)
}

func NewQuotationForRequest(ctx context.Context, database *store.Store, user store.AuthUser, templates *Quotation) *Quotation {
	quotation := &Quotation{}
	if ctx == nil {
		ctx = context.Background()
	}
	if _, err := store.OrgIDFromContext(ctx); err != nil && user.OrgID != "" {
		ctx = store.ContextWithOrg(ctx, user.OrgID)
	}
	quotation.ctx = ctx
	quotation.SetStore(database)
	quotation.SetAuthService(auth.NewStaticService(user, nil))
	if templates != nil {
		quotation.Data.HtmlTemplate = templates.Data.HtmlTemplate
		quotation.Data.CustomCSS = templates.Data.CustomCSS
		quotation.Data.LogoBase64 = templates.Data.LogoBase64
		quotation.Data.FontRegularBase64 = templates.Data.FontRegularBase64
		quotation.Data.FontBoldBase64 = templates.Data.FontBoldBase64
		quotation.cssTemplate = templates.cssTemplate
	}
	return quotation
}

func (q *Quotation) refreshCustomCSS() error {
	if q.cssTemplate == nil {
		return nil
	}
	q.resolvePalette()
	var cssBuf strings.Builder
	if err := q.cssTemplate.Execute(&cssBuf, q.Data); err != nil {
		return fmt.Errorf("execute css template: %w", err)
	}
	q.Data.CustomCSS = template.CSS(cssBuf.String())
	return nil
}

func (q *Quotation) resolvePalette() {
	q.Data.Palette = theme.Theme{
		Deep:   q.Data.ThemeQDeep,
		Accent: q.Data.ThemeQAccent,
		Soft:   q.Data.ThemeQSoft,
		Ink:    q.Data.ThemeQInk,
	}.Resolve()
}

func (q *Quotation) DraftRevision(htmlSnapshot string, pdfData []byte, pdfPath string) (store.RevisionDraft, error) {
	if !q.prepared {
		return store.RevisionDraft{}, fmt.Errorf("no prepared quotation: call Prepare first")
	}
	return q.revisionDraft(htmlSnapshot, pdfData, pdfPath), nil
}

func (q *Quotation) CustomerID() uint8 {
	return q.Data.CustomerID
}

func (q *Quotation) SetVerifyURL(url string) error {
	trimmed := strings.TrimSpace(url)
	if trimmed == "" {
		q.Data.VerifyURL = ""
		q.Data.VerifyQRBase64 = ""
		q.Data.VerifyShortID = ""
		return nil
	}
	encoded, err := BuildVerificationQR(trimmed)
	if err != nil {
		return err
	}
	q.Data.VerifyURL = trimmed
	q.Data.VerifyQRBase64 = encoded
	q.Data.VerifyShortID = trimmed[strings.LastIndex(trimmed, "/")+1:]
	return nil
}

func (q *Quotation) VerifyURL() string { return q.Data.VerifyURL }

func (q *Quotation) SetQuoteNumber(quoteNumber string, revision uint16) {
	q.Data.QuoteNumber = quoteNumber
	q.Data.RevisionID = revision
}

const uoMMaxLen = 12

func plausibleUoM(s string) bool {
	if s == "" || len(s) > uoMMaxLen {
		return false
	}
	for _, r := range s {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9':
		case r == '-', r == '/', r == '.':
		default:
			return false
		}
	}
	return true
}

func unitIsAccepted(uom string, units map[string]string) bool {
	folded := strings.TrimSpace(uom)
	for _, legacy := range []string{"unit", "pc", "meter"} {
		if strings.EqualFold(folded, legacy) {
			return true
		}
	}
	for value := range units {
		if strings.EqualFold(folded, value) {
			return true
		}
	}
	return false
}

func unitMatches(uom, canonical string) bool {
	return strings.EqualFold(strings.TrimSpace(uom), strings.TrimSpace(canonical))
}

const MaxMarginPercent = 1000

const MaxDiscountPercent = 100

func (q *Quotation) validateSubItems(item QuotationItemInput, itemNo int) ([]QuotationSubItemInput, error) {
	if len(item.SubItems) == 0 {
		if item.ShowSubPrices {
			return nil, fmt.Errorf("item %d: sub-item breakdown requested but no sub-items given", itemNo)
		}
		return nil, nil
	}

	if item.Qty != 1 {
		return nil, fmt.Errorf("item %d: a line with sub-items must have quantity 1 (the package is the rollup of its parts)", itemNo)
	}
	if !unitMatches(item.UoM, q.canonicalUoM) {
		return nil, fmt.Errorf("item %d: a line with sub-items must use the unit %s", itemNo, q.canonicalUoM)
	}
	if item.MarginEnabled {
		return nil, fmt.Errorf("item %d: a line with sub-items takes its margin per sub-item; clear the line margin", itemNo)
	}
	for _, line := range strings.Split(item.Description, "\n") {
		if strings.HasPrefix(strings.TrimSpace(line), "- ") {
			return nil, fmt.Errorf("item %d: bullet lines in the description duplicate the sub-items beneath; move the scope into sub-items", itemNo)
		}
	}

	normalized := make([]QuotationSubItemInput, 0, len(item.SubItems))
	for j, sub := range item.SubItems {
		description := strings.TrimSpace(sub.Description)
		if description == "" {
			return nil, fmt.Errorf("item %d sub-item %d: description is required", itemNo, j+1)
		}
		if strings.ContainsAny(description, "\n\r") {
			return nil, fmt.Errorf("item %d sub-item %d: description must be a single line", itemNo, j+1)
		}
		if sub.Qty == 0 {
			return nil, fmt.Errorf("item %d sub-item %d: quantity must be greater than zero", itemNo, j+1)
		}
		uom := strings.TrimSpace(sub.UoM)
		if uom == "" {
			return nil, fmt.Errorf("item %d sub-item %d: unit of measure is required", itemNo, j+1)
		}
		if !plausibleUoM(uom) {
			return nil, fmt.Errorf("item %d sub-item %d: unit of measure %q is not a unit", itemNo, j+1, sub.UoM)
		}
		if !unitIsAccepted(uom, q.units) {
			return nil, fmt.Errorf("item %d sub-item %d: unit of measure %q is not on the company's unit list", itemNo, j+1, sub.UoM)
		}
		if sub.MarginPercent > MaxMarginPercent {
			return nil, fmt.Errorf("item %d sub-item %d: margin percent cannot be greater than %d", itemNo, j+1, MaxMarginPercent)
		}
		if sub.DiscountPercent > MaxDiscountPercent {
			return nil, fmt.Errorf("item %d sub-item %d: discount percent cannot be greater than %d", itemNo, j+1, MaxDiscountPercent)
		}
		sub.Description = description
		sub.UoM = uom

		normalizedSubSubs := make([]QuotationSubSubItemInput, 0, len(sub.SubSubItems))
		for k, low := range sub.SubSubItems {
			lowDescription := strings.TrimSpace(low.Description)
			if lowDescription == "" {
				return nil, fmt.Errorf("item %d sub-item %d detail %d: description is required", itemNo, j+1, k+1)
			}
			if strings.ContainsAny(lowDescription, "\n\r") {
				return nil, fmt.Errorf("item %d sub-item %d detail %d: description must be a single line", itemNo, j+1, k+1)
			}
			normalizedSubSubs = append(normalizedSubSubs, QuotationSubSubItemInput{
				Description: lowDescription,
			})
		}
		sub.SubSubItems = normalizedSubSubs
		normalized = append(normalized, sub)
	}
	return normalized, nil
}

func (q *Quotation) Prepare(input QuotationInput) error {
	if err := q.requireUser(q.ctx); err != nil {
		return err
	}
	companyName, companyAddress, err := q.resolveCustomer(input.CustomerID)
	if err != nil {
		return err
	}

	identity, err := q.resolveCompanyIdentity()
	if err != nil {
		return err
	}
	q.units = identity.Units
	q.canonicalUoM = identity.CanonicalUoM

	if len(input.Items) < 1 {
		return fmt.Errorf("at least one item is required")
	}

	for i, item := range input.Items {
		if strings.TrimSpace(item.Description) == "" {
			return fmt.Errorf("item description is required")
		}

		if item.Qty == 0 {
			return fmt.Errorf("item quantity must be greater than zero")
		}

		uom := strings.TrimSpace(item.UoM)
		if uom == "" {
			return fmt.Errorf("item %d: unit of measure is required", i+1)
		}
		if !plausibleUoM(uom) {
			return fmt.Errorf("item %d: unit of measure %q is not a unit", i+1, item.UoM)
		}
		if !unitIsAccepted(uom, q.units) {
			return fmt.Errorf("item %d: unit of measure %q is not on the company's unit list", i+1, item.UoM)
		}

		if item.MarginPercent > MaxMarginPercent {
			return fmt.Errorf("item margin percent cannot be greater than %d", MaxMarginPercent)
		}
		if item.DiscountPercent > MaxDiscountPercent {
			return fmt.Errorf("item discount percent cannot be greater than %d", MaxDiscountPercent)
		}

		normalized, err := q.validateSubItems(item, i+1)
		if err != nil {
			return err
		}
		input.Items[i].SubItems = normalized
		if len(normalized) > 0 {
			input.Items[i].UoM = q.canonicalUoM
		}
	}

	if input.Subject == "" {
		return fmt.Errorf("subject is required")
	}

	note := strings.TrimSpace(input.Note)
	if utf8.RuneCountInString(note) > apicontract.MaxNoteLength {
		return fmt.Errorf("note cannot be longer than %d characters", apicontract.MaxNoteLength)
	}
	input.Note = note

	if strings.TrimSpace(input.RecipientName) == "" {
		return fmt.Errorf("recipient name are required")
	}

	if input.Validity < 1 {
		return fmt.Errorf("validity must be greater than zero")
	}

	if input.PaymentTerm < 1 {
		return fmt.Errorf("payment term must be greater than zero")
	}

	if input.DiscountPercent != 0 {
		return store.ErrQuotationHeaderDiscountRetired
	}

	if input.TaxZone == "" {
		input.TaxZone = TaxZoneFTZ
	}
	taxType, serviceCategory := input.TaxType, input.ServiceCategory
	if taxType == "" {
		if input.TaxZone == TaxZoneFTZ {
			if input.TaxCategory != "" {
				return fmt.Errorf("FTZ must not have a tax category")
			}
			taxType = TaxTypeGoods
		} else {
			var ok bool
			taxType, serviceCategory, ok = legacyTaxCategoryToNew(input.TaxCategory)
			if !ok {
				return fmt.Errorf("invalid tax category: %q", input.TaxCategory)
			}
		}
	}
	ppnBps, servicesBps, taxLabel, err := resolveTax(input.TaxZone, taxType, serviceCategory)
	if err != nil {
		return err
	}

	validIncoterms := map[string]bool{"EXW": true, "FCA": true, "FAS": true, "FOB": true, "CFR": true, "CIF": true, "CPT": true, "CIP": true, "DPU": true, "DAP": true, "DDP": true}
	if !validIncoterms[strings.ToUpper(input.Incoterm)] {
		return fmt.Errorf("invalid incoterm: %s", input.Incoterm)
	}

	q.Data.CustomerID = input.CustomerID

	q.Data.RecipientName = input.RecipientName
	q.Data.RecipientCompany = companyName
	q.Data.RecipientAddress = companyAddress

	q.Data.CompanyName = identity.Name
	q.Data.CompanyAddress = identity.Address
	q.Data.ThemeQDeep = identity.ThemeQDeep
	q.Data.ThemeQAccent = identity.ThemeQAccent
	q.Data.ThemeQSoft = identity.ThemeQSoft
	q.Data.ThemeQInk = identity.ThemeQInk
	q.Data.Labels = identity.Labels
	q.Data.Currency = currency.Normalize(identity.Currency)
	q.Data.CurrencyPrefix, q.Data.CurrencySuffix = currency.Affixes(q.Data.Currency)

	q.Data.Subject = input.Subject
	q.Data.Note = input.Note
	q.Data.NoteHTML = template.HTML(notepkg.HTML(input.Note))
	q.Data.Validity = input.Validity
	q.Data.PaymentTerm = input.PaymentTerm
	q.Data.LeadTimeYears = input.LeadTimeYears
	q.Data.LeadTimeMonths = input.LeadTimeMonths
	q.Data.LeadTimeWeeks = input.LeadTimeWeeks
	q.Data.LeadTimeDays = input.LeadTimeDays
	q.Data.LeadTime = FormatLeadTime(input.LeadTimeYears, input.LeadTimeMonths,
		input.LeadTimeWeeks, input.LeadTimeDays)
	q.Data.DiscountPercent = input.DiscountPercent
	q.Data.TaxZone = input.TaxZone
	q.Data.TaxCategory = input.TaxCategory
	q.Data.TaxType = taxType
	q.Data.ServiceCategory = serviceCategory
	q.Data.Incoterm = input.Incoterm

	q.Data.Terms = q.termsLines()

	items, err := buildItems(input.Items, q.Data.Currency)
	if err != nil {
		return err
	}
	q.Data.Items = items

	date, validUntil := buildDates(input.Validity)
	if q.correctionRevision {
		date, validUntil = buildDatesOn(q.correctionIssuedDay, input.Validity)
	}
	q.Data.Date = date
	q.Data.ValidUntil = validUntil

	pricing := buildPricing(items, input.DiscountPercent, ppnBps, servicesBps)
	q.Data.SubTotal = pricing.MarginalizedSubtotal
	q.Data.DiscountAmount = pricing.MarginalizedDiscount
	q.Data.RowDiscountTotal = pricing.RowDiscountTotal
	q.Data.GrandTotal = pricing.CustomerGrandTotal
	q.Data.SellGrandTotal = pricing.MarginalizedGrand
	q.Data.OriginalSubTotal = pricing.OriginalSubtotal
	q.Data.OriginalDiscountAmount = pricing.OriginalDiscount
	q.Data.OriginalGrandTotal = pricing.OriginalGrand
	q.Data.MarginalizedGrandAfterTax = pricing.MarginalizedGrandAfterTax
	q.Data.ProfitAmount = pricing.ProfitAmount
	q.Data.PpnAmount = pricing.PpnAmount

	q.Data.TaxRateBps = ppnBps + servicesBps
	q.Data.TaxAmount = pricing.TaxAmount
	q.Data.NettProfit = pricing.NettProfit
	q.Data.TaxLabel = taxLabel

	displaySubTotal, displayDiscountAmount, displayGrandTotal := buildViews(
		pricing.MarginalizedSubtotal,
		pricing.MarginalizedDiscount,
		pricing.CustomerGrandTotal,
		q.Data.Currency,
	)
	q.Data.DisplaySubTotal = displaySubTotal
	q.Data.DisplayDiscountAmount = displayDiscountAmount
	q.Data.DisplayGrandTotal = displayGrandTotal
	q.Data.DisplayPpnAmount = formatMoney(q.Data.Currency, pricing.PpnAmount)
	q.Data.DisplayTaxAmount = formatMoney(q.Data.Currency, pricing.TaxAmount)
	q.Data.DisplayNettProfit = formatSignedMoney(q.Data.Currency, q.Data.NettProfit)

	q.lastInput = input
	q.prepared = true

	if err := q.updateSnapshotFonts(); err != nil {
		return err
	}
	if err := q.refreshCustomCSS(); err != nil {
		return err
	}

	return nil
}

var saveFileDialog = runtime.SaveFileDialog

func (q *Quotation) PickDirectory() (string, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return "", err
	}
	return runtime.OpenDirectoryDialog(q.ctx, runtime.OpenDialogOptions{
		Title: "Choose export folder",
	})
}

func (q *Quotation) exportFilename() string {
	if q.archiveQuoteNumber != "" {
		return BuildExportFilename(q.archiveQuoteNumber, q.archiveRevision, q.lastInput.Subject)
	}
	var number string
	if client, err := api(); err == nil {
		var response struct {
			Number string `json:"number"`
		}
		if err := client.Get("/v1/quotations/next-sequence?customerId="+strconv.Itoa(int(q.lastInput.CustomerID)), &response); err == nil {
			number = response.Number
		}
	}
	if number == "" {
		return "quotation.pdf"
	}
	return BuildExportFilename(number, 0, q.lastInput.Subject)
}

func (q *Quotation) Export(defaultDir string) error {
	options := runtime.SaveDialogOptions{
		Title:           "Save Quotation",
		DefaultFilename: q.exportFilename(),
		Filters:         []runtime.FileFilter{{DisplayName: "PDF Files (*.pdf)", Pattern: "*.pdf"}},
	}
	if dir := strings.TrimSpace(defaultDir); dir != "" {
		if info, err := os.Stat(dir); err == nil && info.IsDir() {
			options.DefaultDirectory = dir
		}
	}

	filePath, err := saveFileDialog(q.ctx, options)
	if err != nil {
		return fmt.Errorf("open save dialog: %w", err)
	}
	if filePath == "" {
		return fmt.Errorf("user cancelled")
	}
	return q.ExportTo(filePath)
}

func (q *Quotation) ExportTo(filePath string) error {
	if err := q.requireUser(q.ctx); err != nil {
		return err
	}
	client, err := api()
	if err != nil {
		return err
	}

	validatedPath, err := validateSavePath(filePath)
	if err != nil {
		return fmt.Errorf("validate quotation path: %w", err)
	}

	payload := map[string]any{"input": q.lastInput}
	if q.archiveQuoteNumber != "" {
		payload["quoteNumber"] = q.archiveQuoteNumber
		payload["revision"] = q.archiveRevision
	}
	if q.correctionRevision {
		payload["correction"] = true
		payload["reason"] = q.correctionReason
	}
	if q.activeDraftID > 0 {
		payload["draftId"] = q.activeDraftID
	}
	var exported apicontract.ExportResponse
	if err := client.Post("/v1/quotations/export", payload, &exported); err != nil {
		return err
	}
	q.activeDraftID = 0
	if exported.QuoteNumber == "" {
		return fmt.Errorf("export quotation: empty quote number from server")
	}
	q.Data.QuoteNumber = exported.QuoteNumber
	q.Data.QuoteUUID = exported.UUID
	q.Data.RevisionID = uint16(exported.Revision)

	if exported.ShortID != "" {
		if err := q.SetVerifyURL(client.BaseURL() + "/v/" + exported.ShortID); err != nil {
			return fmt.Errorf("build verification code: %w", err)
		}
	}

	pdfBuf, err := q.build()
	if err != nil {
		return fmt.Errorf("build quotation: %w", err)
	}
	if err := os.WriteFile(validatedPath, pdfBuf, 0o644); err != nil {
		return fmt.Errorf("write quotation: %w", err)
	}
	var document struct {
		HasPDF bool `json:"hasPdf"`
	}
	if err := client.Put(
		"/v1/quotations/"+strconv.FormatInt(exported.ID, 10)+
			"/revisions/"+strconv.Itoa(int(exported.Revision))+"/document",
		map[string]string{
			"pdfBase64": base64.StdEncoding.EncodeToString(pdfBuf),
			"pdfPath":   validatedPath,
		},
		&document,
	); err != nil {
		return fmt.Errorf("attach quotation PDF: %w", err)
	}

	return nil
}

func (q *Quotation) RenderPDF() ([]byte, error) {
	return q.build()
}

func (q *Quotation) context() context.Context {
	if q.ctx == nil {
		return context.Background()
	}
	return q.ctx
}

func (q *Quotation) revisionDraft(htmlSnapshot string, pdfData []byte, pdfPath string) store.RevisionDraft {
	items := make([]store.RevisionItem, 0, len(q.Data.Items))
	for _, item := range q.Data.Items {
		subItems := make([]store.RevisionSubItem, 0, len(item.SubItems))
		for _, sub := range item.SubItems {
			lows := make([]store.RevisionSubSubItem, 0, len(sub.SubSubItems))
			for k, low := range sub.SubSubItems {
				lows = append(lows, store.RevisionSubSubItem{
					SubSubNo:    k + 1,
					Description: low.Description,
				})
			}
			subItems = append(subItems, store.RevisionSubItem{
				SubNo:           int(sub.No),
				Description:     sub.Description,
				Qty:             int64(sub.Qty),
				UoM:             sub.UoM,
				UnitCost:        int64(sub.OriginalUnitPrice),
				UnitPrice:       int64(sub.UnitPrice),
				MarginAmount:    sub.MarginAmount,
				Total:           int64(sub.Total),
				ListUnitPrice:   int64(sub.ListUnitPrice),
				MarginPercent:   int16(sub.MarginPercent),
				DiscountPercent: int16(sub.DiscountPercent),
				MarginEnabled:   sub.MarginEnabled,
				DiscountEnabled: sub.DiscountEnabled,
				SubSubItems:     lows,
			})
		}
		items = append(items, store.RevisionItem{
			ItemNo:                int(item.No),
			Description:           item.Description,
			Qty:                   int64(item.Qty),
			UoM:                   item.UoM,
			UnitPrice:             int64(item.OriginalUnitPrice),
			MarginEnabled:         item.MarginEnabled,
			MarginPercent:         int16(item.MarginPercent),
			MarginAmount:          item.MarginAmount,
			OriginalTotal:         int64(item.OriginalTotal),
			MarginalizedUnitPrice: int64(item.UnitPrice),
			MarginalizedTotal:     int64(item.Total),
			ShowSubPrices:         item.ShowSubPrices,
			ListUnitPrice:         int64(item.ListUnitPrice),
			DiscountPercent:       int16(item.DiscountPercent),
			DiscountEnabled:       item.DiscountEnabled,
			SubItems:              subItems,
		})
	}

	return store.RevisionDraft{
		QuoteNumber:      q.Data.QuoteNumber,
		CustomerCode:     int16(q.Data.CustomerID),
		CustomerName:     q.Data.RecipientCompany,
		CustomerAddress:  q.Data.RecipientAddress,
		RevisionNumber:   int16(q.Data.RevisionID),
		RecipientName:    q.Data.RecipientName,
		RecipientAddress: q.Data.RecipientAddress,
		Subject:          q.Data.Subject,
		Note:             q.Data.Note,
		Incoterm:         q.Data.Incoterm,
		ValidityDays:     int16(q.Data.Validity),
		PaymentTermDays:  int16(q.Data.PaymentTerm),
		LeadTimeDays:     int16(q.Data.LeadTimeDays),
		LeadTimeYears:    int16(q.Data.LeadTimeYears),
		LeadTimeMonths:   int16(q.Data.LeadTimeMonths),
		LeadTimeWeeks:    int16(q.Data.LeadTimeWeeks),
		DiscountPercent:  int16(q.Data.DiscountPercent),
		Currency:         q.Data.Currency,
		TaxZone:          q.Data.TaxZone,
		TaxCategory:      q.Data.TaxCategory,
		TaxType:          q.Data.TaxType,
		ServiceCategory:  q.Data.ServiceCategory,
		TaxRateBps:       int16(q.Data.TaxRateBps),
		Items:            items,
		Totals: store.RevisionTotals{
			OriginalSubtotal:          int64(q.Data.OriginalSubTotal),
			OriginalDiscount:          int64(q.Data.OriginalDiscountAmount),
			OriginalGrand:             int64(q.Data.OriginalGrandTotal),
			MarginalizedSubtotal:      int64(q.Data.SubTotal),
			MarginalizedDiscount:      int64(q.Data.DiscountAmount),
			MarginalizedGrand:         int64(q.Data.SellGrandTotal),
			TaxAmount:                 int64(q.Data.TaxAmount),
			MarginalizedGrandAfterTax: int64(q.Data.MarginalizedGrandAfterTax),
			ProfitAmount:              q.Data.ProfitAmount,
			NettProfit:                q.Data.NettProfit,
			PpnAmount:                 int64(q.Data.PpnAmount),
			CustomerGrandTotal:        int64(q.Data.GrandTotal),
		},
		HTMLSnapshot: htmlSnapshot,
		PDFData:      pdfData,
		PDFPath:      pdfPath,
	}
}

func (q *Quotation) uomLabel(value string) string {
	if label, ok := q.units[value]; ok {
		return label
	}
	return value
}

func (q *Quotation) displayData() QuotationData {
	data := q.Data
	data.Note = strings.TrimSpace(q.Data.Note)
	data.NoteHTML = template.HTML(notepkg.HTML(data.Note))
	data.Items = make([]QuotationItem, len(q.Data.Items))
	for i, item := range q.Data.Items {
		item.UoM = q.uomLabel(item.UoM)
		item.SubItems = make([]QuotationSubItem, len(q.Data.Items[i].SubItems))
		for j, sub := range q.Data.Items[i].SubItems {
			sub.UoM = q.uomLabel(sub.UoM)
			item.SubItems[j] = sub
		}
		item.DescriptionLines = append([]quotation.DescriptionLine(nil), q.Data.Items[i].DescriptionLines...)
		data.Items[i] = item
	}
	return data
}

func (q *Quotation) termsLines() []string {
	return q.Data.Labels.WithDefaults().Terms(labels.TermsValues{
		PaymentTerm: q.Data.PaymentTerm,
		Validity:    q.Data.Validity,
		LeadTime:    q.Data.LeadTime,
		Incoterm:    q.Data.Incoterm,
	})
}

func (q *Quotation) build() ([]byte, error) {
	in, err := q.renderInputFor(render.Active.NeedsHTML())
	if err != nil {
		return nil, err
	}
	return render.Active.Render(q.ctx, in)
}

func (q *Quotation) renderInput() (quotation.Input, error) {
	return q.renderInputFor(true)
}

func (q *Quotation) renderInputFor(includeHTML bool) (quotation.Input, error) {
	data := q.displayData()

	html := ""
	if includeHTML {
		var body bytes.Buffer
		if err := q.Data.HtmlTemplate.Execute(&body, data); err != nil {
			return quotation.Input{}, fmt.Errorf("execute quotation template: %w", err)
		}
		if body.Len() == 0 {
			return quotation.Input{}, fmt.Errorf("template executed but produced empty output")
		}
		html = body.String()
	}

	logo, err := decodeDataURL(q.Data.LogoBase64)
	if err != nil {
		return quotation.Input{}, fmt.Errorf("decode logo: %w", err)
	}
	qr, err := decodeDataURL(q.Data.VerifyQRBase64)
	if err != nil {
		return quotation.Input{}, fmt.Errorf("decode verification qr: %w", err)
	}

	items := make([]quotation.Item, 0, len(data.Items))
	for _, it := range data.Items {
		parts := make([]quotation.SubItem, 0, len(it.SubItems))
		for _, sub := range it.SubItems {
			bullets := make([]string, 0, len(sub.SubSubItems))
			for _, low := range sub.SubSubItems {
				bullets = append(bullets, low.Description)
			}
			parts = append(parts, quotation.SubItem{
				SubNo:       sub.SubNo,
				Description: sub.Description,
				Qty:         sub.Qty,
				UoM:         sub.UoM,
				UnitPrice:   sub.DisplayListPrice,
				Total:       sub.DisplayTotal,
				Disc:        sub.DisplayUnitPrice,
				Bullets:     bullets,
			})
		}
		items = append(items, quotation.Item{
			No:               int(it.No),
			DisplayDesc:      string(it.DisplayDesc),
			Qty:              it.Qty,
			UoM:              it.UoM,
			UnitPrice:        it.DisplayListUnitPrice,
			Total:            it.DisplayTotal,
			Disc:             it.DisplayUnitPrice,
			SubItems:         parts,
			DescriptionLines: it.DescriptionLines,
			ShowSubPrices:    it.ShowSubPrices,
		})
	}

	displayPpn := ""
	if q.Data.PpnAmount > 0 {
		displayPpn = q.Data.DisplayPpnAmount
	}

	return quotation.Input{
		HTML:  html,
		Fonts: backAssets,

		Theme: quotation.Theme{
			Deep:   q.Data.ThemeQDeep,
			Accent: q.Data.ThemeQAccent,
			Soft:   q.Data.ThemeQSoft,
			Ink:    q.Data.ThemeQInk,
		},
		LogoPNG: logo,
		QRPNG:   qr,

		CompanyName:    q.Data.CompanyName,
		CompanyAddress: q.Data.CompanyAddress,

		Currency: q.Data.Currency,

		Subject:          q.Data.Subject,
		Note:             data.Note,
		RecipientName:    q.Data.RecipientName,
		RecipientCompany: q.Data.RecipientCompany,
		RecipientAddress: q.Data.RecipientAddress,

		QuoteNumber: q.Data.QuoteNumber,
		Date:        q.Data.Date,
		ValidUntil:  q.Data.ValidUntil,
		RevisionID:  q.Data.RevisionID,

		Validity:        q.Data.Validity,
		PaymentTerm:     q.Data.PaymentTerm,
		DisplayLeadTime: q.Data.LeadTime,
		Incoterm:        q.Data.Incoterm,
		ServiceCategory: q.Data.ServiceCategory,

		Labels: q.Data.Labels.WithDefaults(),
		Terms:  q.termsLines(),

		Items: items,

		DisplaySubTotal:   q.Data.DisplaySubTotal,
		DisplayDiscount:   q.Data.DisplayDiscountAmount,
		DiscountAmount:    q.Data.DiscountAmount,
		DisplayPpn:        displayPpn,
		PpnAmount:         q.Data.PpnAmount,
		DisplayGrandTotal: q.Data.DisplayGrandTotal,
		DiscountPercent:   q.Data.DiscountPercent,

		ShowLineDiscounts: true,

		VerificationCode: q.Data.VerifyShortID,
	}, nil
}

func decodeDataURL(s string) ([]byte, error) {
	if s == "" {
		return nil, nil
	}
	if i := strings.Index(s, ","); strings.HasPrefix(s, "data:") && i > 0 {
		s = s[i+1:]
	}
	raw, err := base64.StdEncoding.DecodeString(s)
	if err != nil {
		return nil, fmt.Errorf("base64: %w", err)
	}
	return raw, nil
}
