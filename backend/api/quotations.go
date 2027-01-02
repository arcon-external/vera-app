package api

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"

	"github.com/labstack/echo/v4"

	"vera-app/backend"
	"vera-app/backend/apicontract"
	"vera-app/backend/currency"
	"vera-app/backend/store"
)

func decodeInput(raw map[string]any) (backend.QuotationInput, error) {
	var input backend.QuotationInput
	encoded, err := json.Marshal(raw)
	if err != nil {
		return input, fmt.Errorf("encode quotation input: %w", err)
	}
	decoder := json.NewDecoder(bytes.NewReader(encoded))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil {
		return input, fmt.Errorf("decode quotation input: %w", err)
	}
	return input, nil
}

func (s *Server) prepareQuotation(ctx context.Context, user store.AuthUser, input backend.QuotationInput) (*backend.Quotation, error) {
	quotation := backend.NewQuotationForRequest(ctx, s.database, user, s.templates)
	if err := quotation.Prepare(input); err != nil {
		return nil, err
	}
	if profile, err := s.database.GetCompanyProfile(ctx); err == nil && profile.HasLogo {
		quotation.Data.LogoBase64 = base64.StdEncoding.EncodeToString(profile.LogoBytes)
	}
	return quotation, nil
}

func requestUser(context echo.Context) store.AuthUser {
	user, _ := context.Get("user").(store.AuthUser)
	return user
}

func (s *Server) prepareEndpoint(context echo.Context) error {
	var raw map[string]any
	if err := context.Bind(&raw); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	input, err := decodeInput(raw)
	if err != nil {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
	}
	quotation, err := s.prepareQuotation(context.Request().Context(), requestUser(context), input)
	if err != nil {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
	}
	customer, err := quotation.GetCustomerPreview()
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "build customer preview"})
	}
	internal, err := quotation.GetInternalBreakdown()
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "build internal breakdown"})
	}
	return context.JSON(http.StatusOK, map[string]any{"customer": customer, "internal": internal})
}

func draftExportCurrencyBlock(draft store.Draft, profile store.CompanyProfile) string {
	stored := currency.Normalize(draft.Currency)
	live := currency.Normalize(profile.Currency)
	if stored == live {
		return ""
	}
	name := strings.TrimSpace(draft.Label)
	if name == "" {
		name = "This draft"
	} else {
		name = fmt.Sprintf("Draft %q", name)
	}
	return fmt.Sprintf(
		"%s was saved in %s, but the company currency is now %s. "+
			"Its amounts would be reinterpreted, so it cannot be exported. "+
			"Switch the company currency back to %s to export it.",
		name, stored, live, stored)
}

type quotationDraftSnapshot struct {
	CustomerID *int64                        `json:"customerId"`
	Items      []quotationDraftSnapshotItem  `json:"items"`
	Details    quotationDraftSnapshotDetails `json:"details"`
}

type quotationDraftSnapshotItem struct {
	Description     *string                         `json:"description"`
	Bullets         []string                        `json:"bullets"`
	Qty             *string                         `json:"qty"`
	UoM             *string                         `json:"uom"`
	UnitPrice       *string                         `json:"unitPrice"`
	MarginEnabled   bool                            `json:"marginEnabled"`
	MarginPercent   *string                         `json:"marginPercent"`
	DiscountEnabled bool                            `json:"discountEnabled"`
	DiscountPercent *string                         `json:"discountPercent"`
	SubItems        []quotationDraftSnapshotSubItem `json:"subItems"`
	ShowSubPrices   bool                            `json:"showSubPrices"`
	No              uint32                          `json:"no"`
}

type quotationDraftSnapshotSubItem struct {
	Description     *string  `json:"description"`
	Qty             *string  `json:"qty"`
	UoM             *string  `json:"uom"`
	UnitCost        *string  `json:"unitCost"`
	MarginEnabled   bool     `json:"marginEnabled"`
	MarginPercent   *string  `json:"marginPercent"`
	DiscountEnabled bool     `json:"discountEnabled"`
	DiscountPercent *string  `json:"discountPercent"`
	Bullets         []string `json:"bullets"`
	No              uint32   `json:"no"`
}

type quotationDraftSnapshotDetails struct {
	Subject         *string `json:"subject"`
	RecipientName   *string `json:"recipientName"`
	Validity        *int    `json:"validity"`
	PaymentTerm     *int    `json:"paymentTerm"`
	LeadTimeYears   *int    `json:"leadTimeYears"`
	LeadTimeMonths  *int    `json:"leadTimeMonths"`
	LeadTimeWeeks   *int    `json:"leadTimeWeeks"`
	LeadTimeDays    *int    `json:"leadTimeDays"`
	LeadTime        *int    `json:"leadTime"`
	DiscountPercent *int    `json:"discountPercent"`
	Incoterm        *string `json:"incoterm"`
	TaxZone         *string `json:"taxZone"`
	TaxType         *string `json:"taxType"`
	ServiceCategory *string `json:"serviceCategory"`
	TaxCategory     *string `json:"taxCategory"`
	Note            *string `json:"note"`
}

func quotationDraftString(value *string, fallback string) string {
	if value == nil {
		return fallback
	}
	return *value
}

func quotationDraftInt(value *int, fallback int) int {
	if value == nil {
		return fallback
	}
	return *value
}

func quotationDraftParseInt(value string) int64 {
	text := strings.TrimSpace(value)
	if text == "" {
		return 0
	}
	negative := false
	if text[0] == '+' || text[0] == '-' {
		negative = text[0] == '-'
		text = text[1:]
	}
	end := 0
	for end < len(text) && text[end] >= '0' && text[end] <= '9' {
		end++
	}
	if end == 0 {
		return 0
	}
	parsed, err := strconv.ParseInt(text[:end], 10, 64)
	if err != nil {
		return 0
	}
	if negative {
		return -parsed
	}
	return parsed
}

func quotationDraftDescription(description string, bullets []string) string {
	parts := make([]string, 0, len(bullets)+1)
	parts = append(parts, description)
	for _, line := range bullets {
		parts = append(parts, "- "+line)
	}
	return strings.Join(parts, "\n")
}

func quotationDraftItemHasContent(item quotationDraftSnapshotItem) bool {
	if strings.TrimSpace(quotationDraftString(item.Description, "")) != "" {
		return true
	}
	for _, line := range item.Bullets {
		if strings.TrimSpace(line) != "" {
			return true
		}
	}
	for _, sub := range item.SubItems {
		if strings.TrimSpace(quotationDraftString(sub.Description, "")) != "" {
			return true
		}
	}
	return false
}

func quotationDraftEffectiveNumbers(submitted []uint32) ([]uint32, bool) {
	seen := make(map[uint32]struct{}, len(submitted))
	var highest uint32
	for _, no := range submitted {
		if no == 0 {
			continue
		}
		if _, duplicate := seen[no]; duplicate {
			return nil, false
		}
		seen[no] = struct{}{}
		if no > highest {
			highest = no
		}
	}
	assigned := make([]uint32, len(submitted))
	next := highest
	for index, no := range submitted {
		if no != 0 {
			assigned[index] = no
			continue
		}
		next++
		if next == 0 {
			return nil, false
		}
		assigned[index] = next
	}
	return assigned, true
}

func draftPayloadMatchesQuotationInput(payload json.RawMessage, input backend.QuotationInput) bool {
	var snapshot quotationDraftSnapshot
	if err := json.Unmarshal(payload, &snapshot); err != nil {
		return false
	}
	customerID := int64(0)
	if snapshot.CustomerID != nil {
		customerID = *snapshot.CustomerID
	}
	if customerID != int64(input.CustomerID) {
		return false
	}
	details := snapshot.Details
	if input.Subject != quotationDraftString(details.Subject, "") {
		return false
	}
	if input.RecipientName != quotationDraftString(details.RecipientName, "") {
		return false
	}
	if input.Note != quotationDraftString(details.Note, "") {
		return false
	}
	if int64(input.Validity) != int64(quotationDraftInt(details.Validity, 30)) {
		return false
	}
	if int64(input.PaymentTerm) != int64(quotationDraftInt(details.PaymentTerm, 90)) {
		return false
	}
	if int64(input.LeadTimeYears) != int64(quotationDraftInt(details.LeadTimeYears, 0)) {
		return false
	}
	if int64(input.LeadTimeMonths) != int64(quotationDraftInt(details.LeadTimeMonths, 0)) {
		return false
	}
	if int64(input.LeadTimeWeeks) != int64(quotationDraftInt(details.LeadTimeWeeks, 0)) {
		return false
	}
	if int64(input.LeadTimeDays) != int64(quotationDraftInt(details.LeadTimeDays,
		quotationDraftInt(details.LeadTime, 0))) {
		return false
	}
	if int64(input.DiscountPercent) != int64(quotationDraftInt(details.DiscountPercent, 0)) {
		return false
	}
	if input.Incoterm != quotationDraftString(details.Incoterm, "EXW") {
		return false
	}
	zone := quotationDraftString(details.TaxZone, "FTZ")
	if zone == "" {
		zone = "FTZ"
	}
	inputZone := input.TaxZone
	if inputZone == "" {
		inputZone = "FTZ"
	}
	if zone != inputZone {
		return false
	}
	rawTaxType := quotationDraftString(details.TaxType, "Goods")
	expectedService := ""
	if rawTaxType == "Services" {
		expectedService = quotationDraftString(details.ServiceCategory, "")
	}
	if input.ServiceCategory != expectedService {
		return false
	}
	taxType := rawTaxType
	if taxType == "" && zone == "FTZ" {
		taxType = "Goods"
	}
	inputTaxType := input.TaxType
	if inputTaxType == "" && inputZone == "FTZ" {
		inputTaxType = "Goods"
	}
	if taxType != inputTaxType {
		return false
	}
	if input.TaxCategory != quotationDraftString(details.TaxCategory, "") {
		return false
	}
	items := make([]quotationDraftSnapshotItem, 0, len(snapshot.Items))
	for _, item := range snapshot.Items {
		if quotationDraftItemHasContent(item) {
			items = append(items, item)
		}
	}
	if len(items) != len(input.Items) {
		return false
	}
	draftItemNumbers := make([]uint32, len(items))
	for index := range items {
		draftItemNumbers[index] = items[index].No
	}
	inputItemNumbers := make([]uint32, len(input.Items))
	for index := range input.Items {
		inputItemNumbers[index] = input.Items[index].No
	}
	effectiveDraftItemNumbers, ok := quotationDraftEffectiveNumbers(draftItemNumbers)
	if !ok {
		return false
	}
	effectiveInputItemNumbers, ok := quotationDraftEffectiveNumbers(inputItemNumbers)
	if !ok {
		return false
	}
	for index := range items {
		if effectiveDraftItemNumbers[index] != effectiveInputItemNumbers[index] {
			return false
		}
	}
	for index, raw := range items {
		expected := input.Items[index]
		if len(raw.SubItems) == 0 {
			if expected.Description != quotationDraftDescription(
				quotationDraftString(raw.Description, ""), raw.Bullets) {
				return false
			}
			if int64(expected.Qty) != quotationDraftParseInt(quotationDraftString(raw.Qty, "1")) {
				return false
			}
			if expected.UoM != quotationDraftString(raw.UoM, "Lot") {
				return false
			}
			if int64(expected.UnitPrice) != quotationDraftParseInt(quotationDraftString(raw.UnitPrice, "")) {
				return false
			}
			if expected.MarginEnabled != raw.MarginEnabled {
				return false
			}
			if int64(expected.MarginPercent) != quotationDraftParseInt(quotationDraftString(raw.MarginPercent, "0")) {
				return false
			}
			if expected.DiscountEnabled != raw.DiscountEnabled {
				return false
			}
			if int64(expected.DiscountPercent) != quotationDraftParseInt(quotationDraftString(raw.DiscountPercent, "0")) {
				return false
			}
			if expected.ShowSubPrices || len(expected.SubItems) != 0 {
				return false
			}
			continue
		}
		if expected.Description != quotationDraftString(raw.Description, "") {
			return false
		}
		if expected.UoM != quotationDraftString(raw.UoM, "Lot") {
			return false
		}
		if expected.Qty != 1 || expected.UnitPrice != 0 ||
			expected.MarginEnabled || expected.MarginPercent != 0 ||
			expected.DiscountEnabled || expected.DiscountPercent != 0 {
			return false
		}
		if expected.ShowSubPrices != raw.ShowSubPrices {
			return false
		}
		if len(expected.SubItems) != len(raw.SubItems) {
			return false
		}
		draftSubNumbers := make([]uint32, len(raw.SubItems))
		for subIndex := range raw.SubItems {
			draftSubNumbers[subIndex] = raw.SubItems[subIndex].No
		}
		inputSubNumbers := make([]uint32, len(expected.SubItems))
		for subIndex := range expected.SubItems {
			inputSubNumbers[subIndex] = expected.SubItems[subIndex].No
		}
		effectiveDraftSubNumbers, ok := quotationDraftEffectiveNumbers(draftSubNumbers)
		if !ok {
			return false
		}
		effectiveInputSubNumbers, ok := quotationDraftEffectiveNumbers(inputSubNumbers)
		if !ok {
			return false
		}
		for subIndex := range raw.SubItems {
			if effectiveDraftSubNumbers[subIndex] != effectiveInputSubNumbers[subIndex] {
				return false
			}
		}
		for subIndex, rawSub := range raw.SubItems {
			expectedSub := expected.SubItems[subIndex]
			if expectedSub.Description != quotationDraftString(rawSub.Description, "") {
				return false
			}
			if int64(expectedSub.Qty) != quotationDraftParseInt(quotationDraftString(rawSub.Qty, "1")) {
				return false
			}
			if expectedSub.UoM != quotationDraftString(rawSub.UoM, "Lot") {
				return false
			}
			if int64(expectedSub.UnitCost) != quotationDraftParseInt(quotationDraftString(rawSub.UnitCost, "")) {
				return false
			}
			if expectedSub.MarginEnabled != rawSub.MarginEnabled {
				return false
			}
			if int64(expectedSub.MarginPercent) != quotationDraftParseInt(quotationDraftString(rawSub.MarginPercent, "0")) {
				return false
			}
			if expectedSub.DiscountEnabled != rawSub.DiscountEnabled {
				return false
			}
			if int64(expectedSub.DiscountPercent) != quotationDraftParseInt(quotationDraftString(rawSub.DiscountPercent, "0")) {
				return false
			}
			lines := make([]string, 0, len(rawSub.Bullets))
			for _, line := range rawSub.Bullets {
				if strings.TrimSpace(line) != "" {
					lines = append(lines, line)
				}
			}
			if len(expectedSub.SubSubItems) != len(lines) {
				return false
			}
			for lineIndex, line := range lines {
				if expectedSub.SubSubItems[lineIndex].Description != line {
					return false
				}
			}
		}
	}
	return true
}

func (s *Server) exportEndpoint(context echo.Context) error {
	var envelope map[string]any
	if err := context.Bind(&envelope); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	rawInput := envelope
	var quoteNumber string
	var revision int16
	var revisionValue float64
	var revisionPresent bool
	var sourceDraftID int64
	correction, _ := envelope["correction"].(bool)
	reason, _ := envelope["reason"].(string)
	nestedInput, hasNestedInput := envelope["input"].(map[string]any)
	if hasNestedInput {
		rawInput = nestedInput
		quoteNumber, _ = envelope["quoteNumber"].(string)
		if value, ok := envelope["revision"].(float64); ok {
			revisionValue = value
			revisionPresent = true
			revision = int16(value)
		}
		if value, ok := envelope["draftId"].(float64); ok {
			sourceDraftID = int64(value)
		}
	}
	if correction {
		return s.exportCorrection(context, rawInput, quoteNumber, revision, revisionValue,
			revisionPresent, hasNestedInput, reason)
	}
	profile, err := s.database.GetCompanyProfile(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "load company profile"})
	}
	user := requestUser(context)
	var sourceDraft store.Draft
	draftFound := false
	if sourceDraftID > 0 {
		loaded, err := s.database.GetDraft(context.Request().Context(), sourceDraftID, user.ID)
		switch {
		case errors.Is(err, store.ErrDraftNotFound):
		case err != nil:
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "load draft"})
		default:
			sourceDraft = loaded
			draftFound = true
			if blocked := draftExportCurrencyBlock(sourceDraft, profile); blocked != "" {
				return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": blocked})
			}
		}
	}
	input, err := decodeInput(rawInput)
	if err != nil {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
	}
	if profile.ApprovalRequired && user.Role == "staff" {
		if sourceDraftID <= 0 || !draftFound {
			return approvalGateError(context, store.ErrApprovalRequired)
		}
		draftHash, err := store.HashCanonicalJSON(sourceDraft.Payload)
		if err != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "hash draft"})
		}
		if !draftPayloadMatchesQuotationInput(sourceDraft.Payload, input) {
			return approvalGateError(context, store.ErrApprovalStale)
		}
		if err := s.database.CheckQuotationDraftApproval(
			context.Request().Context(), user.ID, sourceDraftID, draftHash); err != nil {
			return approvalGateError(context, err)
		}
	}
	quotation, err := s.prepareQuotation(context.Request().Context(), user, input)
	if err != nil {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
	}

	sequenceWarn := false
	if quoteNumber != "" {
		quotation.SetQuoteNumber(quoteNumber, uint16(revision))
	} else {
		yy := store.CurrentYY()
		sequence, warn, err := s.database.NextQuoteSequence(context.Request().Context(), int(input.CustomerID), yy)
		if err != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "allocate quote number"})
		}
		sequenceWarn = warn
		quotation.SetQuoteNumber(backend.FormatQuoteNumber(input.CustomerID, uint8(yy), sequence), 0)
	}

	var draftUUID string
	shortID := ""
	if quoteNumber != "" {
		uuid, err := s.database.GetQuotationUUIDByNumber(context.Request().Context(), quoteNumber)
		if err != nil {
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "unknown quotation number"})
		}
		shortID = store.ShortIDForRevision(uuid, int16(revision))
	} else {
		uuid, err := store.NewQuotationUUID()
		if err != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "allocate quotation identity"})
		}
		draftUUID = uuid
		shortID = store.ShortIDForRevision(uuid, 0)
	}
	if shortID != "" {
		if err := quotation.SetVerifyURL(s.publicBaseURL() + "/v/" + shortID); err != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "build verification code"})
		}
	}

	snapshot, err := quotation.GetQuotationPreviewHTML()
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "render quotation snapshot"})
	}
	draft, err := quotation.DraftRevision(snapshot, nil, "")
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "build revision draft"})
	}
	draft.QuotationUUID = draftUUID
	if s.signer != nil {
		signature, digest := s.signer.SignRevision(backend.SignableFromData(quotation.Data))
		draft.Signature = signature
		draft.SigKeyID = s.signer.KeyID()
		draft.CanonicalSHA256 = digest
		draft.IssuerName = quotation.Data.CompanyName
	}
	record, err := s.database.SaveRevision(context.Request().Context(), draft)
	if err != nil {
		if errors.Is(err, store.ErrQuotationHeaderDiscountRetired) {
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{
				"error": err.Error(),
				"code":  "quotation_header_discount_retired",
			})
		}
		if errors.Is(err, store.ErrQuotationClosed) {
			return context.JSON(http.StatusConflict, map[string]string{
				"error": err.Error(),
				"code":  "quotation_closed",
			})
		}
		if errors.Is(err, store.ErrQuotationItemIdentityReused) {
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{
				"error": err.Error(),
				"code":  "quotation_item_identity_reused",
			})
		}
		return context.JSON(http.StatusConflict, map[string]string{"error": err.Error()})
	}
	if sourceDraftID > 0 {
		if err := s.database.DeleteDraft(context.Request().Context(), sourceDraftID, requestUser(context).ID); err != nil &&
			!errors.Is(err, store.ErrDraftNotFound) {
			log.Printf("consume draft %d after export: %v", sourceDraftID, err)
		}
	}
	return context.JSON(http.StatusCreated, apicontract.ExportResponse{
		ID:           record.ID,
		QuoteNumber:  record.QuoteNumber,
		UUID:         record.UUID,
		ShortID:      record.ShortID,
		Revision:     record.RevisionNumber,
		GrandTotal:   uint64(record.Totals.MarginalizedGrand),
		SequenceWarn: sequenceWarn,
	})
}

func (s *Server) exportCorrection(
	context echo.Context,
	rawInput map[string]any,
	quoteNumber string,
	revision int16,
	revisionValue float64,
	revisionPresent bool,
	hasInput bool,
	reason string,
) error {
	requestContext := context.Request().Context()
	if requestUser(context).Role == "staff" {
		profile, err := s.database.GetCompanyProfile(requestContext)
		if err != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "load company profile"})
		}
		if profile.ApprovalRequired {
			return approvalGateError(context, store.ErrApprovalRequired)
		}
	}
	trimmedNumber := strings.TrimSpace(quoteNumber)
	if !hasInput || trimmedNumber == "" || !revisionPresent ||
		revisionValue < 0 || revisionValue > 32767 ||
		revisionValue != float64(int16(revisionValue)) {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{
			"error": "quoteNumber, revision and input are required for a correction",
		})
	}
	trimmedReason := strings.TrimSpace(reason)
	if s.signer == nil {
		return context.JSON(http.StatusServiceUnavailable, map[string]string{
			"error": store.ErrQuotationCorrectionSigningUnavailable.Error(),
			"code":  "signing_unavailable",
		})
	}
	input, err := decodeInput(rawInput)
	if err != nil {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
	}
	meta, err := s.database.GetQuotationRevisionMetaByNumber(requestContext, trimmedNumber, revision)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrPOSourceNotFound):
			return context.JSON(http.StatusNotFound, map[string]string{
				"error": err.Error(),
				"code":  "quotation_not_found",
			})
		case errors.Is(err, store.ErrQuotationRevisionNotFound):
			return context.JSON(http.StatusNotFound, map[string]string{
				"error": err.Error(),
				"code":  "revision_not_found",
			})
		default:
			return context.JSON(http.StatusInternalServerError, map[string]string{
				"error": "load quotation revision",
			})
		}
	}
	if int16(input.CustomerID) != meta.CustomerCode {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{
			"error": store.ErrQuotationCorrectionCustomerLocked.Error(),
			"code":  "quotation_customer_locked",
		})
	}
	quotation, err := s.prepareQuotation(requestContext, requestUser(context), input)
	if err != nil {
		if errors.Is(err, store.ErrQuotationHeaderDiscountRetired) {
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{
				"error": err.Error(),
				"code":  "quotation_header_discount_retired",
			})
		}
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
	}
	if currency.Normalize(quotation.Data.Currency) != currency.Normalize(meta.Currency) {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{
			"error": store.ErrQuotationCorrectionCurrencyLocked.Error(),
			"code":  "quotation_currency_locked",
		})
	}
	issuedDay := store.CompanyDateOnly(meta.CreatedAt)
	quotation.SetQuoteNumber(meta.QuoteNumber, uint16(revision))
	quotation.Data.Date = issuedDay.Format("January 02, 2006")
	quotation.Data.ValidUntil = issuedDay.AddDate(0, 0, int(input.Validity)).Format("January 02, 2006")
	actorID := requestUser(context).ID
	for attempt := 0; attempt < 8; attempt++ {
		candidate, err := s.database.GenerateCorrectedShortID(
			requestContext, meta.QuotationUUID, revision)
		if err != nil {
			if errors.Is(err, store.ErrQuotationCorrectionShortIDCollision) {
				continue
			}
			return context.JSON(http.StatusInternalServerError, map[string]string{
				"error": "allocate verification code",
			})
		}
		if err := quotation.SetVerifyURL(s.publicBaseURL() + "/v/" + candidate); err != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{
				"error": "build verification code",
			})
		}
		snapshot, err := quotation.GetQuotationPreviewHTML()
		if err != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{
				"error": "render quotation snapshot",
			})
		}
		draft, err := quotation.DraftRevision(snapshot, nil, "")
		if err != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{
				"error": "build revision draft",
			})
		}
		signature, digest := s.signer.SignRevision(backend.SignableFromData(quotation.Data))
		draft.Signature = signature
		draft.SigKeyID = s.signer.KeyID()
		draft.CanonicalSHA256 = digest
		draft.IssuerName = quotation.Data.CompanyName
		signOld := func(evidence store.RevisionEvidence) (string, string, string) {
			oldSignature, oldDigest := s.signer.SignRevision(backend.SignableFromEvidence(evidence))
			return oldSignature, oldDigest, s.signer.KeyID()
		}
		result, err := s.database.CorrectRevision(requestContext, store.RevisionCorrectionInput{
			QuotationID:    meta.QuotationID,
			QuoteNumber:    meta.QuoteNumber,
			RevisionNumber: revision,
			ActorID:        actorID,
			Reason:         trimmedReason,
			NewShortID:     candidate,
			Draft:          draft,
			SignOld:        signOld,
		})
		if err != nil {
			if errors.Is(err, store.ErrQuotationCorrectionShortIDCollision) {
				continue
			}
			return writeCorrectionFailure(context, err)
		}
		return context.JSON(http.StatusCreated, apicontract.ExportResponse{
			ID:           result.QuotationID,
			QuoteNumber:  result.QuoteNumber,
			UUID:         result.QuotationUUID,
			ShortID:      result.ShortID,
			Revision:     result.RevisionNumber,
			GrandTotal:   uint64(result.GrandTotal),
			SequenceWarn: false,
		})
	}
	return context.JSON(http.StatusInternalServerError, map[string]string{
		"error": store.ErrQuotationCorrectionShortIDCollision.Error(),
	})
}

func writeCorrectionFailure(context echo.Context, err error) error {
	switch {
	case errors.Is(err, store.ErrQuotationClosed):
		return context.JSON(http.StatusConflict, map[string]string{
			"error": err.Error(),
			"code":  "quotation_closed",
		})
	case errors.Is(err, store.ErrQuotationRevisionNotLatest):
		return context.JSON(http.StatusConflict, map[string]string{
			"error": err.Error(),
			"code":  "revision_not_latest",
		})
	case errors.Is(err, store.ErrQuotationRevisionHasPurchaseOrders):
		return context.JSON(http.StatusConflict, map[string]string{
			"error": err.Error(),
			"code":  "revision_has_purchase_orders",
		})
	case errors.Is(err, store.ErrQuotationRevisionNotFound):
		return context.JSON(http.StatusNotFound, map[string]string{
			"error": err.Error(),
			"code":  "revision_not_found",
		})
	case errors.Is(err, store.ErrPOSourceNotFound):
		return context.JSON(http.StatusNotFound, map[string]string{
			"error": err.Error(),
			"code":  "quotation_not_found",
		})
	case errors.Is(err, store.ErrQuotationCorrectionCustomerLocked):
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{
			"error": err.Error(),
			"code":  "quotation_customer_locked",
		})
	case errors.Is(err, store.ErrQuotationCorrectionCurrencyLocked):
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{
			"error": err.Error(),
			"code":  "quotation_currency_locked",
		})
	case errors.Is(err, store.ErrQuotationCorrectionReasonTooLong):
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{
			"error": err.Error(),
			"code":  "quotation_correction_reason_too_long",
		})
	case errors.Is(err, store.ErrQuotationCorrectionSigningUnavailable):
		return context.JSON(http.StatusServiceUnavailable, map[string]string{
			"error": err.Error(),
			"code":  "signing_unavailable",
		})
	case errors.Is(err, store.ErrQuotationHeaderDiscountRetired):
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{
			"error": err.Error(),
			"code":  "quotation_header_discount_retired",
		})
	default:
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{
			"error": err.Error(),
		})
	}
}

const defaultPublicBaseURL = "https://verify.arconpentapersada.co.id"

func (s *Server) publicBaseURL() string {
	if base := strings.TrimSpace(os.Getenv("VERA_PUBLIC_BASE_URL")); base != "" {
		return strings.TrimRight(base, "/")
	}
	return defaultPublicBaseURL
}

func (s *Server) nextSequence(context echo.Context) error {
	customerID, err := strconv.Atoi(context.QueryParam("customerId"))
	if err != nil || customerID < 1 || customerID > 99 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "valid customerId is required"})
	}
	if _, err := s.database.GetCustomerByCode(context.Request().Context(), customerID); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "unknown customer"})
	}
	yy := store.CurrentYY()
	sequence, warn, err := s.database.PeekQuoteSequence(context.Request().Context(), customerID, yy)
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "preview quote number"})
	}
	return context.JSON(http.StatusOK, apicontract.PeekNumberResponse{
		Number: backend.FormatQuoteNumber(uint8(customerID), uint8(yy), sequence),
		Warn:   warn,
	})
}

func (s *Server) listEndpoint(context echo.Context) error {
	query, paged, message := listPageParams(context)
	if !paged {
		rows, err := s.database.ListQuotations(context.Request().Context())
		if err != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "list quotations"})
		}
		return context.JSON(http.StatusOK, map[string]any{"quotations": mapSummaryRows(rows)})
	}
	if message != "" {
		return listQueryError(context, apicontract.QuotationListInvalidCode, message)
	}
	result, err := s.database.ListQuotationsPage(context.Request().Context(), query)
	if errors.Is(err, store.ErrListQueryInvalid) {
		return listQueryError(context, apicontract.QuotationListInvalidCode, err.Error())
	}
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "list quotations"})
	}
	return context.JSON(http.StatusOK, apicontract.QuotationListPageResponse{
		Quotations: mapSummaryRows(result.Quotations),
		Page:       result.Page,
		PageSize:   result.PageSize,
		Total:      result.Total,
		TotalPages: result.TotalPages,
	})
}

func listPageParams(context echo.Context) (query store.ListQuery, present bool, message string) {
	params := context.QueryParams()
	if !params.Has(apicontract.ListPageParam) &&
		!params.Has(apicontract.ListPageSizeParam) &&
		!params.Has(apicontract.ListSearchParam) {
		return store.ListQuery{}, false, ""
	}
	page := 1
	if params.Has(apicontract.ListPageParam) {
		parsed, err := strconv.Atoi(strings.TrimSpace(params.Get(apicontract.ListPageParam)))
		if err != nil || parsed < 1 {
			return store.ListQuery{}, true, "invalid page"
		}
		page = parsed
	}
	pageSize := apicontract.ListPageSizeDefault
	if params.Has(apicontract.ListPageSizeParam) {
		parsed, err := strconv.Atoi(strings.TrimSpace(params.Get(apicontract.ListPageSizeParam)))
		if err != nil || parsed < 1 || parsed > apicontract.ListPageSizeMax {
			return store.ListQuery{}, true, "invalid page_size"
		}
		pageSize = parsed
	}
	return store.ListQuery{
		Page:     page,
		PageSize: pageSize,
		Search:   params.Get(apicontract.ListSearchParam),
	}, true, ""
}

func listQueryError(context echo.Context, code, message string) error {
	return context.JSON(http.StatusBadRequest, map[string]string{
		"error": message,
		"code":  code,
	})
}

func mapSummaryRows(rows []store.QuotationSummary) []apicontract.QuotationSummaryRow {
	summaries := make([]apicontract.QuotationSummaryRow, 0, len(rows))
	for _, row := range rows {
		summaries = append(summaries, mapSummaryRow(row))
	}
	return summaries
}

func mapSummaryRow(row store.QuotationSummary) apicontract.QuotationSummaryRow {
	return apicontract.QuotationSummaryRow{
		ID:             row.ID,
		QuoteNumber:    row.QuoteNumber,
		RevisionNumber: row.RevisionNumber,
		CustomerName:   row.CustomerName,
		Subject:        row.Subject,
		Currency:       currency.Normalize(row.Currency),
		CreatedAt:      row.CreatedAt.Format("2006-01-02T15:04:05Z07:00"),
		GrandTotal:     row.GrandTotal,
		DisplayGrand:   formatMoney(row.Currency, row.GrandTotal),
		Closed:         row.Closed,
	}
}

func (s *Server) detailEndpoint(context echo.Context) error {
	id, err := strconv.ParseInt(context.Param("id"), 10, 64)
	if err != nil || id < 1 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid quotation id"})
	}
	var revision *int16
	if raw := context.QueryParam("revision"); raw != "" {
		parsed, err := strconv.ParseInt(raw, 10, 16)
		if err != nil || parsed < 0 {
			return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid revision"})
		}
		value := int16(parsed)
		revision = &value
	}
	record, err := s.database.GetQuotation(context.Request().Context(), id, revision)
	if err != nil {
		return context.JSON(http.StatusNotFound, map[string]string{"error": "quotation not found"})
	}
	return context.JSON(http.StatusOK, mapDetail(record, record.HasDocument))
}

func (s *Server) revisionsEndpoint(context echo.Context) error {
	id, err := strconv.ParseInt(context.Param("id"), 10, 64)
	if err != nil || id < 1 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid quotation id"})
	}
	revisions, err := s.database.ListRevisionNumbers(context.Request().Context(), id)
	if err != nil {
		return context.JSON(http.StatusNotFound, map[string]string{"error": "quotation not found"})
	}
	return context.JSON(http.StatusOK, map[string]any{"revisions": revisions})
}

func (s *Server) attachDocumentEndpoint(context echo.Context) error {
	id, err := strconv.ParseInt(context.Param("id"), 10, 64)
	if err != nil || id < 1 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid quotation id"})
	}
	revision, err := strconv.ParseInt(context.Param("rev"), 10, 16)
	if err != nil || revision < 0 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid revision"})
	}
	var request apicontract.AttachDocumentRequest
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	var pdfData []byte
	if request.PDFBase64 != "" {
		pdfData, err = base64.StdEncoding.DecodeString(request.PDFBase64)
		if err != nil {
			return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid pdfBase64"})
		}
	}
	if err := s.database.AttachDocument(context.Request().Context(), id, int16(revision), pdfData, request.PDFPath); err != nil {
		return context.JSON(http.StatusNotFound, map[string]string{"error": "quotation revision not found"})
	}
	return context.JSON(http.StatusOK, map[string]any{"hasPdf": true})
}

func mapDetail(record store.QuotationRecord, hasPDF bool) apicontract.QuotationDetail {
	items := make([]apicontract.QuotationItemRow, 0, len(record.Items))
	for _, item := range record.Items {
		subs := make([]apicontract.QuotationSubItemRow, 0, len(item.SubItems))
		for _, sub := range item.SubItems {
			details := make([]string, 0, len(sub.SubSubItems))
			for _, detail := range sub.SubSubItems {
				details = append(details, detail.Description)
			}
			subs = append(subs, apicontract.QuotationSubItemRow{
				SubNo:                    sub.SubNo,
				Description:              sub.Description,
				Details:                  details,
				Qty:                      sub.Qty,
				UoM:                      sub.UoM,
				OriginalUnitPrice:        sub.UnitCost,
				MarginEnabled:            sub.MarginEnabled,
				MarginPercent:            sub.MarginPercent,
				MarginAmount:             sub.MarginAmount,
				DiscountEnabled:          sub.DiscountEnabled,
				DiscountPercent:          sub.DiscountPercent,
				ListUnitPrice:            sub.ListUnitPrice,
				DiscountAmount:           sub.DiscountAmount,
				OriginalTotal:            sub.Qty * sub.UnitCost,
				MarginalizedUnitPrice:    sub.UnitPrice,
				MarginalizedTotal:        sub.Total,
				DisplayOriginalUnit:      formatMoney(record.Currency, sub.UnitCost),
				DisplayOriginalTotal:     formatMoney(record.Currency, sub.Qty*sub.UnitCost),
				DisplayMarginalizedUnit:  formatMoney(record.Currency, sub.UnitPrice),
				DisplayMarginalizedTotal: formatMoney(record.Currency, sub.Total),
				DisplayMarginAmount:      formatMoney(record.Currency, sub.MarginAmount),
			})
		}
		items = append(items, apicontract.QuotationItemRow{
			ItemNo:                   item.ItemNo,
			Description:              item.Description,
			Qty:                      item.Qty,
			UoM:                      item.UoM,
			OriginalUnitPrice:        item.UnitPrice,
			MarginEnabled:            item.MarginEnabled,
			MarginPercent:            int16(item.MarginPercent),
			MarginAmount:             item.MarginAmount,
			DiscountEnabled:          item.DiscountEnabled,
			DiscountPercent:          item.DiscountPercent,
			ListUnitPrice:            item.ListUnitPrice,
			DiscountAmount:           item.DiscountAmount,
			OriginalTotal:            item.OriginalTotal,
			MarginalizedUnitPrice:    item.MarginalizedUnitPrice,
			MarginalizedTotal:        item.MarginalizedTotal,
			ShowSubPrices:            item.ShowSubPrices,
			Subs:                     subs,
			DisplayOriginalUnit:      formatMoney(record.Currency, item.UnitPrice),
			DisplayOriginalTotal:     formatMoney(record.Currency, item.OriginalTotal),
			DisplayMarginalizedUnit:  formatMoney(record.Currency, item.MarginalizedUnitPrice),
			DisplayMarginalizedTotal: formatMoney(record.Currency, item.MarginalizedTotal),
			DisplayMarginAmount:      formatMoney(record.Currency, item.MarginAmount),
		})
	}
	return apicontract.QuotationDetail{
		ID:                 record.ID,
		QuoteNumber:        record.QuoteNumber,
		UUID:               record.UUID,
		Revision:           record.RevisionNumber,
		AvailableRevisions: record.AvailableRevisions,
		CustomerName:       record.CustomerName,
		Subject:            record.Subject,
		Note:               record.Note,
		Currency:           currency.Normalize(record.Currency),
		RecipientName:      record.RecipientName,
		RecipientAddress:   record.RecipientAddress,
		CustomerCode:       record.CustomerCode,
		CustomerAddress:    record.CustomerAddress,
		ValidityDays:       record.ValidityDays,
		PaymentTermDays:    record.PaymentTermDays,
		Incoterm:           record.Incoterm,
		DiscountPercent:    record.DiscountPercent,
		LeadTimeYears:      uint8(record.LeadTimeYears),
		LeadTimeMonths:     uint8(record.LeadTimeMonths),
		LeadTimeWeeks:      uint8(record.LeadTimeWeeks),
		LeadTimeDays:       uint8(record.LeadTimeDays),
		DisplayLeadTime: backend.FormatLeadTime(
			uint8(record.LeadTimeYears), uint8(record.LeadTimeMonths),
			uint8(record.LeadTimeWeeks), uint8(record.LeadTimeDays)),
		TaxZone:                             record.TaxZone,
		TaxCategory:                         record.TaxCategory,
		TaxType:                             record.TaxType,
		ServiceCategory:                     record.ServiceCategory,
		OriginalSubtotal:                    record.Totals.OriginalSubtotal,
		OriginalDiscount:                    record.Totals.OriginalDiscount,
		OriginalGrand:                       record.Totals.OriginalGrand,
		MarginalizedSubtotal:                record.Totals.MarginalizedSubtotal,
		MarginalizedDiscount:                record.Totals.MarginalizedDiscount,
		MarginalizedGrand:                   record.Totals.MarginalizedGrand,
		GrandTotal:                          record.Totals.CustomerGrandTotal,
		PpnAmount:                           record.Totals.PpnAmount,
		TaxAmount:                           record.Totals.TaxAmount,
		MarginalizedGrandAfterTax:           record.Totals.MarginalizedGrandAfterTax,
		ProfitAmount:                        record.Totals.ProfitAmount,
		NettProfit:                          record.Totals.NettProfit,
		DisplayOriginalSubtotal:             formatMoney(record.Currency, record.Totals.OriginalSubtotal),
		DisplayOriginalDiscount:             formatMoney(record.Currency, record.Totals.OriginalDiscount),
		DisplayOriginalGrand:                formatMoney(record.Currency, record.Totals.OriginalGrand),
		DisplayMarginalizedSubtotal:         formatMoney(record.Currency, record.Totals.MarginalizedSubtotal),
		DisplayMarginalizedDiscount:         formatMoney(record.Currency, record.Totals.MarginalizedDiscount),
		DisplayMarginalizedGrand:            formatMoney(record.Currency, record.Totals.MarginalizedGrand),
		DisplayPpn:                          formatMoney(record.Currency, record.Totals.PpnAmount),
		DisplayTax:                          formatMoney(record.Currency, record.Totals.TaxAmount),
		DisplayMarginalizedAfterTax:         formatMoney(record.Currency, record.Totals.MarginalizedGrandAfterTax),
		DisplayProfit:                       formatSignedMoney(record.Currency, record.Totals.ProfitAmount),
		DisplayNett:                         formatSignedMoney(record.Currency, record.Totals.NettProfit),
		Items:                               items,
		HTMLSnapshot:                        record.HTMLSnapshot,
		HasPDF:                              hasPDF,
		Closed:                              record.ClosedAt != nil,
		ClosedAt:                            optionalRFC3339(record.ClosedAt),
		ClosedReason:                        record.ClosedReason,
		ClosedByName:                        record.ClosedByName,
		ValidUntil:                          optionalDate(record.ValidUntil),
		ExpiredUnclosed:                     record.ExpiredUnclosed,
		IssuedAt:                            record.IssuedAt,
		CanCorrectSameRevision:              record.CanCorrectSameRevision,
		SameRevisionCorrectionBlockedReason: record.SameRevisionCorrectionBlockedReason,
	}
}
