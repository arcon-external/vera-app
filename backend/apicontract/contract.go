package apicontract

import (
	"encoding/json"
	"fmt"
)

const MaxNoteLength = 1000

func FormatQuoteNumber(customerCode, yy int, seq int64) string {
	return fmt.Sprintf("15%02d%02d%04d", customerCode, yy, seq)
}

const POConfirmationNumberPrefix = "23"

func FormatPOConfirmationNumber(customerCode, yy int, seq int64) string {
	return fmt.Sprintf("%s%02d%02d%04d", POConfirmationNumberPrefix, customerCode, yy, seq)
}

type ExportResponse struct {
	QuoteNumber  string `json:"quoteNumber"`
	UUID         string `json:"uuid,omitempty"`
	ShortID      string `json:"shortId"`
	ID           int64  `json:"id,omitempty"`
	GrandTotal   uint64 `json:"grandTotal"`
	Revision     int16  `json:"revision"`
	SequenceWarn bool   `json:"sequenceWarn,omitempty"`
}

type PeekNumberResponse struct {
	Number string `json:"number"`
	Warn   bool   `json:"warn"`
}

type DraftSummaryRow struct {
	Label        string `json:"label"`
	Subject      string `json:"subject"`
	CustomerName string `json:"customerName"`
	UpdatedAt    string `json:"updatedAt"`
	DisplayName  string `json:"displayName"`
	ID           int64  `json:"id"`
	ItemCount    int    `json:"itemCount"`
}

type DraftRow struct {
	Label        string          `json:"label"`
	Subject      string          `json:"subject"`
	CustomerName string          `json:"customerName"`
	UpdatedAt    string          `json:"updatedAt"`
	Payload      json.RawMessage `json:"payload"`
	CreatedAt    string          `json:"createdAt"`
	ID           int64           `json:"id"`
	ItemCount    int             `json:"itemCount"`
	CustomerID   *int64          `json:"customerId,omitempty"`
}

type QuotationSummaryRow struct {
	QuoteNumber    string `json:"quoteNumber"`
	CustomerName   string `json:"customerName"`
	Subject        string `json:"subject"`
	Currency       string `json:"currency,omitempty"`
	CreatedAt      string `json:"createdAt"`
	DisplayGrand   string `json:"displayGrand"`
	ID             int64  `json:"id"`
	GrandTotal     int64  `json:"grandTotal"`
	RevisionNumber int16  `json:"revision"`
	Closed         bool   `json:"closed"`
}

type POSourceActivePORow struct {
	ID    int64  `json:"id"`
	State string `json:"state,omitempty"`
}

type POSourceQuotationRow struct {
	ActivePO             *POSourceActivePORow `json:"activePO"`
	ID                   int64                `json:"id"`
	QuoteNumber          string               `json:"quoteNumber"`
	Subject              string               `json:"subject"`
	CustomerName         string               `json:"customerName"`
	LatestRevision       int16                `json:"latestRevision"`
	IssuedRevisionCount  int                  `json:"issuedRevisionCount"`
	AllBought            bool                 `json:"allBought"`
	LeafCount            int                  `json:"leafCount"`
	RemainingLeafCount   int                  `json:"remainingLeafCount"`
	SavedPOCount         int                  `json:"savedPoCount"`
	DraftPOCount         int                  `json:"draftPoCount"`
	LegacyHeaderDiscount bool                 `json:"legacyHeaderDiscount"`
	Closed               bool                 `json:"closed"`
	ClosedAt             *string              `json:"closedAt"`
	ClosedReason         string               `json:"closedReason"`
	ValidUntil           *string              `json:"validUntil"`
	ExpiredUnclosed      bool                 `json:"expiredUnclosed"`
}

type POSourceListResponse struct {
	Quotations []POSourceQuotationRow `json:"quotations"`
	Page       int                    `json:"page"`
	PageSize   int                    `json:"pageSize"`
	Total      int                    `json:"total"`
	TotalPages int                    `json:"totalPages"`
}

type HomeSummaryResponse struct {
	Month                  string `json:"month"`
	AsOf                   string `json:"asOf"`
	Currency               string `json:"currency"`
	QuotationsIssued       int    `json:"quotationsIssued"`
	QuotationsRevised      int    `json:"quotationsRevised"`
	QuotedAmountMinor      int64  `json:"quotedAmountMinor"`
	QuotationsPerDay       []int  `json:"quotationsPerDay"`
	PurchaseOrdersReceived int    `json:"purchaseOrdersReceived"`
}

type POSourceRevisionRow struct {
	Revision int16  `json:"revision"`
	IssuedAt string `json:"issuedAt"`
}

type POSourceRevisionsResponse struct {
	QuotationID  int64                 `json:"quotationId"`
	QuoteNumber  string                `json:"quoteNumber"`
	Subject      string                `json:"subject"`
	CustomerName string                `json:"customerName"`
	Revisions    []POSourceRevisionRow `json:"revisions"`
}

type POSourceValidateRequest struct {
	QuotationID    int64  `json:"quotationId"`
	RevisionNumber *int16 `json:"revisionNumber"`
}

type POSourceValidationResponse struct {
	Quotation      *POSourceQuotationRow `json:"quotation,omitempty"`
	Reason         string                `json:"reason,omitempty"`
	QuotationID    int64                 `json:"quotationId"`
	RevisionNumber int16                 `json:"revisionNumber"`
	Valid          bool                  `json:"valid"`
}

type POSourceOccupancyResponse struct {
	ActivePO             *POSourceActivePORow `json:"activePO"`
	QuotationID          int64                `json:"quotationId"`
	AllBought            bool                 `json:"allBought"`
	RemainingLeafCount   int                  `json:"remainingLeafCount"`
	SavedPOCount         int                  `json:"savedPoCount"`
	DraftPOCount         int                  `json:"draftPoCount"`
	LegacyHeaderDiscount bool                 `json:"legacyHeaderDiscount"`
	Closed               bool                 `json:"closed"`
	ClosedAt             *string              `json:"closedAt"`
	ClosedReason         string               `json:"closedReason"`
	ClosedByName         string               `json:"closedByName"`
	ValidUntil           *string              `json:"validUntil"`
	ExpiredUnclosed      bool                 `json:"expiredUnclosed"`
}

type POSourceAvailabilityItemRow struct {
	QuotationItemNo          int      `json:"quotationItemNo"`
	QuotationSubNo           *int     `json:"quotationSubNo"`
	Label                    string   `json:"label"`
	Description              string   `json:"description"`
	ParentDescription        string   `json:"parentDescription,omitempty"`
	GroupKey                 string   `json:"groupKey,omitempty"`
	DescriptionLines         []string `json:"descriptionLines,omitempty"`
	UoM                      string   `json:"uom"`
	QuotedQuantityScaled     int64    `json:"quotedQuantityScaled"`
	BoughtQuantityScaled     int64    `json:"boughtQuantityScaled"`
	DraftQuantityScaled      int64    `json:"draftQuantityScaled"`
	RemainingQuantityScaled  int64    `json:"remainingQuantityScaled"`
	OverBoughtQuantityScaled int64    `json:"overBoughtQuantityScaled"`
	QuotedUnitPriceMinor     int64    `json:"quotedUnitPriceMinor"`
}

type POSourceAvailabilityResponse struct {
	QuotationID          int64                         `json:"quotationId"`
	RevisionNumber       int16                         `json:"revisionNumber"`
	LatestRevision       int16                         `json:"latestRevision"`
	AllBought            bool                          `json:"allBought"`
	LegacyHeaderDiscount bool                          `json:"legacyHeaderDiscount"`
	SavedPOCount         int                           `json:"savedPoCount"`
	DraftPOCount         int                           `json:"draftPoCount"`
	Closed               bool                          `json:"closed"`
	ClosedAt             *string                       `json:"closedAt"`
	ClosedReason         string                        `json:"closedReason"`
	ValidUntil           *string                       `json:"validUntil"`
	ExpiredUnclosed      bool                          `json:"expiredUnclosed"`
	Items                []POSourceAvailabilityItemRow `json:"items"`
}

type PurchaseOrderItemRow struct {
	QuotationItemNo         *int     `json:"quotationItemNo"`
	QuotationSubNo          *int     `json:"quotationSubNo"`
	LineKind                string   `json:"lineKind"`
	ID                      int64    `json:"id"`
	ClientKey               *string  `json:"clientKey"`
	LineNumber              int      `json:"lineNumber"`
	Description             string   `json:"description"`
	QuantityScaled          int64    `json:"quantityScaled"`
	UoM                     string   `json:"uom"`
	UnitPriceMinor          int64    `json:"unitPriceMinor"`
	DiscountEnabled         bool     `json:"discountEnabled"`
	DiscountPercent         int16    `json:"discountPercent"`
	GrossMinor              int64    `json:"grossMinor"`
	DiscountMinor           int64    `json:"discountMinor"`
	NetMinor                int64    `json:"netMinor"`
	GroupKey                string   `json:"groupKey"`
	ParentDescription       string   `json:"parentDescription"`
	DescriptionLines        []string `json:"descriptionLines"`
	QuotedUnitPriceMinor    *int64   `json:"quotedUnitPriceMinor,omitempty"`
	RemainingQuantityScaled *int64   `json:"remainingQuantityScaled,omitempty"`
	AggregateGroupID        *int64   `json:"aggregateGroupId,omitempty"`
}

type PurchaseOrderAggregateGroupRow struct {
	ID                     int64  `json:"id"`
	DisplayOrder           int    `json:"displayOrder"`
	Title                  string `json:"title"`
	OrderedQuantityScaled  int64  `json:"orderedQuantityScaled"`
	OrderedUoM             string `json:"orderedUom"`
	ShowChildrenToCustomer bool   `json:"showChildrenToCustomer"`
	TotalMinor             int64  `json:"totalMinor"`
	DisplayUnitPriceMinor  *int64 `json:"displayUnitPriceMinor"`
}

type PurchaseOrderAggregateGroupInput struct {
	Title                  string `json:"title"`
	OrderedQuantityScaled  int64  `json:"orderedQuantityScaled"`
	OrderedUoM             string `json:"orderedUom"`
	ShowChildrenToCustomer bool   `json:"showChildrenToCustomer"`
}

type PurchaseOrderRow struct {
	PODate                 *string                          `json:"poDate"`
	RequestedDeliveryDate  *string                          `json:"requestedDeliveryDate"`
	UUID                   string                           `json:"uuid"`
	State                  string                           `json:"state"`
	QuoteNumber            string                           `json:"quoteNumber"`
	CustomerName           string                           `json:"customerName"`
	BillingAddress         string                           `json:"billingAddress"`
	DeliveryAddress        string                           `json:"deliveryAddress"`
	ShipToCode             string                           `json:"shipToCode"`
	ContactEmail           string                           `json:"contactEmail"`
	ContactPhone           string                           `json:"contactPhone"`
	PONumber               string                           `json:"poNumber"`
	ReceivedDate           string                           `json:"receivedDate"`
	Incoterms              string                           `json:"incoterms"`
	Currency               string                           `json:"currency"`
	TaxZone                string                           `json:"taxZone,omitempty"`
	TaxType                string                           `json:"taxType,omitempty"`
	ServiceCategory        string                           `json:"serviceCategory,omitempty"`
	TaxCategory            string                           `json:"taxCategory,omitempty"`
	AdjustmentReason       string                           `json:"adjustmentReason"`
	CreatedAt              string                           `json:"createdAt"`
	UpdatedAt              string                           `json:"updatedAt"`
	Items                  []PurchaseOrderItemRow           `json:"items"`
	AggregateGroups        []PurchaseOrderAggregateGroupRow `json:"aggregateGroups,omitempty"`
	ID                     int64                            `json:"id"`
	QuotationID            int64                            `json:"quotationId"`
	SourceRevision         int16                            `json:"sourceRevision,omitempty"`
	CustomerID             int64                            `json:"customerId"`
	PaymentTerms           string                           `json:"paymentTerms"`
	DiscountPercent        int16                            `json:"discountPercent"`
	PpnBps                 int16                            `json:"ppnBps"`
	SubtotalMinor          int64                            `json:"subtotalMinor"`
	DiscountMinor          int64                            `json:"discountMinor"`
	PpnMinor               int64                            `json:"ppnMinor"`
	AdjustmentMinor        int64                            `json:"adjustmentMinor"`
	GrandTotalMinor        int64                            `json:"grandTotalMinor"`
	PrintedSubtotalMinor   int64                            `json:"printedSubtotalMinor"`
	PrintedDiscountMinor   int64                            `json:"printedDiscountMinor"`
	PrintedPpnMinor        int64                            `json:"printedPpnMinor"`
	PrintedGrandTotalMinor int64                            `json:"printedGrandTotalMinor"`
	SavedAt                *string                          `json:"savedAt"`
	SavedBy                *int64                           `json:"savedBy"`
	PdfAbsentConfirmed     bool                             `json:"pdfAbsentConfirmed"`
	SourceMissing          bool                             `json:"sourceMissing"`
	SourceState            string                           `json:"sourceState"`
	PrintedTotalsKnown     bool                             `json:"printedTotalsKnown"`
	ConfirmationNumber     *string                          `json:"confirmationNumber"`
	ConfirmationAssignedAt *string                          `json:"confirmationAssignedAt"`
	ConfirmationWarn       bool                             `json:"confirmationWarn"`
	ConfirmationRequested  bool                             `json:"confirmationRequested"`
	Version                int64                            `json:"version"`

	LateValidityAcceptedAt   *string `json:"lateValidityAcceptedAt,omitempty"`
	LateValidityAcceptedBy   *int64  `json:"lateValidityAcceptedBy,omitempty"`
	LateValidityDaysPast     *int    `json:"lateValidityDaysPast,omitempty"`
	LateValidityNote         string  `json:"lateValidityNote,omitempty"`
	LateValidityReceivedDate *string `json:"lateValidityReceivedDate,omitempty"`
	LateValidityValidUntil   *string `json:"lateValidityValidUntil,omitempty"`

	BusinessCategory string `json:"businessCategory"`
}

type PurchaseOrderSourceLineRow struct {
	QuotationItemNo      int      `json:"quotationItemNo"`
	QuotationSubNo       *int     `json:"quotationSubNo"`
	LineLabel            string   `json:"lineLabel"`
	Description          string   `json:"description"`
	UoM                  string   `json:"uom"`
	QuantityScaled       int64    `json:"quantityScaled"`
	UnitPriceMinor       int64    `json:"unitPriceMinor"`
	DiscountEnabled      bool     `json:"discountEnabled"`
	DiscountPercent      int16    `json:"discountPercent"`
	ParentDescription    string   `json:"parentDescription"`
	DescriptionLines     []string `json:"descriptionLines"`
	QuotedUnitPriceMinor int64    `json:"quotedUnitPriceMinor"`
}

type PurchaseOrderSourceRow struct {
	QuotationID            int64                        `json:"quotationId"`
	RevisionNumber         int16                        `json:"revisionNumber"`
	QuoteNumber            string                       `json:"quoteNumber"`
	CustomerID             int64                        `json:"customerId"`
	CustomerName           string                       `json:"customerName"`
	Currency               string                       `json:"currency"`
	PaymentTerms           string                       `json:"paymentTerms"`
	Incoterms              string                       `json:"incoterms"`
	TaxZone                string                       `json:"taxZone"`
	TaxType                string                       `json:"taxType"`
	ServiceCategory        string                       `json:"serviceCategory"`
	DiscountPercent        int16                        `json:"discountPercent"`
	Lines                  []PurchaseOrderSourceLineRow `json:"lines"`
	PrintedSubtotalMinor   int64                        `json:"printedSubtotalMinor"`
	PrintedDiscountMinor   int64                        `json:"printedDiscountMinor"`
	PrintedPpnMinor        int64                        `json:"printedPpnMinor"`
	PrintedGrandTotalMinor int64                        `json:"printedGrandTotalMinor"`
}

type PurchaseOrderReviewRow struct {
	Order            PurchaseOrderRow       `json:"order"`
	Source           PurchaseOrderSourceRow `json:"source"`
	DocumentState    string                 `json:"documentState"`
	PastValidity     bool                   `json:"pastValidity"`
	ValidUntil       *string                `json:"validUntil,omitempty"`
	DaysPastValidity int                    `json:"daysPastValidity,omitempty"`
}

type PurchaseOrderDocumentRow struct {
	UUID             string  `json:"uuid"`
	SHA256           string  `json:"sha256"`
	ContentType      string  `json:"contentType"`
	OriginalFilename string  `json:"originalFilename"`
	UploadedAt       string  `json:"uploadedAt"`
	ReplacedAt       *string `json:"replacedAt"`
	RemovedAt        *string `json:"removedAt"`
	RemovedBy        *int64  `json:"removedBy"`
	ID               int64   `json:"id"`
	PurchaseOrderID  int64   `json:"purchaseOrderId"`
	Version          int32   `json:"version"`
	SizeBytes        int64   `json:"sizeBytes"`
	UploadedBy       int64   `json:"uploadedBy"`
	Active           bool    `json:"active"`
}

type PurchaseOrderDocumentStateRow struct {
	Document *PurchaseOrderDocumentRow  `json:"document"`
	Versions []PurchaseOrderDocumentRow `json:"versions"`
}

type PurchaseOrderDocumentRemovalRequest struct {
	Confirmed bool `json:"confirmed"`
}

type PurchaseOrderDecisionRequest struct {
	Key    string `json:"key"`
	Choice string `json:"choice"`
}

type PurchaseOrderFinalizeRequest struct {
	PurchaseOrderEditableRequest
	Decisions                []PurchaseOrderDecisionRequest `json:"decisions"`
	AcknowledgedMissing      []string                       `json:"acknowledgedMissing"`
	AcknowledgedExtra        []int                          `json:"acknowledgedExtra"`
	DocumentConfirmed        bool                           `json:"documentConfirmed"`
	AssignConfirmationNumber bool                           `json:"assignConfirmationNumber"`
}

type PurchaseOrderCreateRequest struct {
	QuotationID        int64                        `json:"quotationId"`
	RevisionNumber     *int16                       `json:"revisionNumber"`
	ReceivedDate       string                       `json:"receivedDate,omitempty"`
	TaxZone            string                       `json:"taxZone,omitempty"`
	TaxType            string                       `json:"taxType,omitempty"`
	ServiceCategory    string                       `json:"serviceCategory,omitempty"`
	TaxCategory        string                       `json:"taxCategory,omitempty"`
	BusinessCategory   string                       `json:"businessCategory,omitempty"`
	Items              []PurchaseOrderCreateItemRow `json:"items,omitempty"`
	AcceptPastValidity bool                         `json:"acceptPastValidity,omitempty"`
	LateValidityNote   string                       `json:"lateValidityNote,omitempty"`
}

type PurchaseOrderCreateItemRow struct {
	QuotationItemNo int  `json:"quotationItemNo"`
	QuotationSubNo  *int `json:"quotationSubNo"`
}

type PurchaseOrderItemInput struct {
	QuotationItemNo     *int     `json:"quotationItemNo"`
	QuotationSubNo      *int     `json:"quotationSubNo"`
	LineKind            string   `json:"lineKind,omitempty"`
	ID                  *int64   `json:"id"`
	ClientKey           *string  `json:"clientKey"`
	Description         string   `json:"description"`
	QuantityScaled      int64    `json:"quantityScaled"`
	UoM                 string   `json:"uom"`
	UnitPriceMinor      int64    `json:"unitPriceMinor"`
	DiscountEnabled     bool     `json:"discountEnabled"`
	DiscountPercent     int16    `json:"discountPercent"`
	GroupKey            string   `json:"groupKey"`
	ParentDescription   string   `json:"parentDescription"`
	DescriptionLines    []string `json:"descriptionLines"`
	AggregateGroupIndex int      `json:"aggregateGroupIndex,omitempty"`
}

type PurchaseOrderEditableRequest struct {
	PurchaseOrderProtectedFieldsRequest
	PODate                string                             `json:"poDate,omitempty"`
	RequestedDeliveryDate string                             `json:"requestedDeliveryDate,omitempty"`
	BillingAddress        string                             `json:"billingAddress"`
	DeliveryAddress       string                             `json:"deliveryAddress"`
	ShipToCode            string                             `json:"shipToCode"`
	ContactEmail          string                             `json:"contactEmail"`
	ContactPhone          string                             `json:"contactPhone"`
	PONumber              string                             `json:"poNumber"`
	ReceivedDate          string                             `json:"receivedDate,omitempty"`
	Incoterms             string                             `json:"incoterms"`
	AdjustmentReason      string                             `json:"adjustmentReason"`
	Items                 []PurchaseOrderItemInput           `json:"items"`
	AggregateGroups       []PurchaseOrderAggregateGroupInput `json:"aggregateGroups"`
	PaymentTerms          string                             `json:"paymentTerms"`
	DiscountPercent       int16                              `json:"discountPercent"`
	AdjustmentMinor       int64                              `json:"adjustmentMinor"`
	ExpectedVersion       int64                              `json:"expectedVersion"`
	Overwrite             bool                               `json:"overwrite"`
	AcceptPastValidity    bool                               `json:"acceptPastValidity,omitempty"`
	LateValidityNote      string                             `json:"lateValidityNote,omitempty"`

	BusinessCategory string `json:"businessCategory"`
}

type PurchaseOrderUpdateRequest struct {
	PurchaseOrderEditableRequest
	ConfirmationRequested bool `json:"confirmationRequested"`
}

type PurchaseOrderProtectedFieldsRequest struct {
	ConfirmationNumber *string `json:"confirmationNumber,omitempty"`
	ConfirmationWarn   *bool   `json:"confirmationWarn,omitempty"`
	UUID               *string `json:"uuid,omitempty"`
	CustomerID         *int64  `json:"customerId,omitempty"`
	QuotationID        *int64  `json:"quotationId,omitempty"`
	SourceRevision     *int16  `json:"sourceRevision,omitempty"`
	Currency           *string `json:"currency,omitempty"`
	TaxZone            *string `json:"taxZone,omitempty"`
	TaxType            *string `json:"taxType,omitempty"`
	ServiceCategory    *string `json:"serviceCategory,omitempty"`
	TaxCategory        *string `json:"taxCategory,omitempty"`
	OrgID              *string `json:"orgId,omitempty"`
	State              *string `json:"state,omitempty"`
	SavedAt            *string `json:"savedAt,omitempty"`
	SavedBy            *int64  `json:"savedBy,omitempty"`
	PdfAbsentConfirmed *bool   `json:"pdfAbsentConfirmed,omitempty"`
	Version            *int64  `json:"version,omitempty"`
	ID                 *int64  `json:"id,omitempty"`
	PONumberKey        *string `json:"poNumberKey,omitempty"`
}

var purchaseOrderProtectedFields = []struct {
	name    string
	present func(PurchaseOrderProtectedFieldsRequest) bool
}{
	{"confirmationNumber", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.ConfirmationNumber != nil }},
	{"confirmationWarn", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.ConfirmationWarn != nil }},
	{"uuid", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.UUID != nil }},
	{"customerId", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.CustomerID != nil }},
	{"quotationId", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.QuotationID != nil }},
	{"sourceRevision", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.SourceRevision != nil }},
	{"currency", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.Currency != nil }},
	{"taxZone", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.TaxZone != nil }},
	{"taxType", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.TaxType != nil }},
	{"serviceCategory", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.ServiceCategory != nil }},
	{"taxCategory", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.TaxCategory != nil }},
	{"orgId", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.OrgID != nil }},
	{"state", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.State != nil }},
	{"savedAt", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.SavedAt != nil }},
	{"savedBy", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.SavedBy != nil }},
	{"pdfAbsentConfirmed", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.PdfAbsentConfirmed != nil }},
	{"version", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.Version != nil }},
	{"id", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.ID != nil }},
	{"poNumberKey", func(r PurchaseOrderProtectedFieldsRequest) bool { return r.PONumberKey != nil }},
}

var purchaseOrderSourceBasisFields = map[string]struct{}{
	"currency":        {},
	"taxZone":         {},
	"taxType":         {},
	"serviceCategory": {},
	"taxCategory":     {},
}

func (request PurchaseOrderProtectedFieldsRequest) Named() string {
	return request.firstProtected(nil)
}

func (request PurchaseOrderProtectedFieldsRequest) NamedExceptSourceBasis() string {
	return request.firstProtected(purchaseOrderSourceBasisFields)
}

func (request PurchaseOrderProtectedFieldsRequest) firstProtected(excluded map[string]struct{}) string {
	for _, field := range purchaseOrderProtectedFields {
		if _, skip := excluded[field.name]; skip {
			continue
		}
		if field.present(request) {
			return field.name
		}
	}
	return ""
}

type PurchaseOrderCorrectionRequest struct {
	PurchaseOrderUpdateRequest
	Reason string `json:"reason"`
}

type PurchaseOrderSourceReviewRequest struct {
	TargetQuotationID    int64  `json:"targetQuotationId"`
	TargetRevisionNumber *int16 `json:"targetRevisionNumber"`
}

type PurchaseOrderDraftLinkReviewRequest struct {
	TargetQuotationID    int64  `json:"targetQuotationId"`
	TargetRevisionNumber *int16 `json:"targetRevisionNumber"`
}

type PurchaseOrderDraftLinkRequest struct {
	PurchaseOrderProtectedFieldsRequest
	Decisions            []PurchaseOrderDecisionRequest `json:"decisions"`
	AcknowledgedMissing  []string                       `json:"acknowledgedMissing"`
	AcknowledgedExtra    []int                          `json:"acknowledgedExtra"`
	TargetQuotationID    int64                          `json:"targetQuotationId"`
	TargetRevisionNumber *int16                         `json:"targetRevisionNumber"`
	ExpectedVersion      int64                          `json:"expectedVersion"`
	TaxChoice            string                         `json:"taxChoice"`
	AcceptPastValidity   bool                           `json:"acceptPastValidity,omitempty"`
	LateValidityNote     string                         `json:"lateValidityNote,omitempty"`
}

type PurchaseOrderDraftTaxBasisRow struct {
	TaxZone         string `json:"taxZone"`
	TaxType         string `json:"taxType"`
	ServiceCategory string `json:"serviceCategory"`
	TaxCategory     string `json:"taxCategory"`
	PpnBps          int16  `json:"ppnBps"`
}

type PurchaseOrderDraftLinkReviewRow struct {
	Order             PurchaseOrderRow              `json:"order"`
	Source            PurchaseOrderSourceRow        `json:"source"`
	DocumentState     string                        `json:"documentState"`
	DraftTax          PurchaseOrderDraftTaxBasisRow `json:"draftTax"`
	SourceTax         PurchaseOrderDraftTaxBasisRow `json:"sourceTax"`
	TaxChoiceRequired bool                          `json:"taxChoiceRequired"`
	PastValidity      bool                          `json:"pastValidity"`
	ValidUntil        *string                       `json:"validUntil,omitempty"`
	DaysPastValidity  int                           `json:"daysPastValidity,omitempty"`
}

type PurchaseOrderSourceRepairRequest struct {
	PurchaseOrderUpdateRequest
	Decisions            []PurchaseOrderDecisionRequest `json:"decisions"`
	AcknowledgedMissing  []string                       `json:"acknowledgedMissing"`
	AcknowledgedExtra    []int                          `json:"acknowledgedExtra"`
	TargetQuotationID    int64                          `json:"targetQuotationId"`
	TargetRevisionNumber *int16                         `json:"targetRevisionNumber"`
	Reason               string                         `json:"reason"`
}

type PurchaseOrderSourceRepairDecisionRow struct {
	Key    string `json:"key"`
	Choice string `json:"choice"`
}

type PurchaseOrderSourceRepairRow struct {
	PreviousQuoteNumber    string                                 `json:"previousQuoteNumber"`
	PreviousCustomerName   string                                 `json:"previousCustomerName"`
	NewQuoteNumber         string                                 `json:"newQuoteNumber"`
	NewCustomerName        string                                 `json:"newCustomerName"`
	Decisions              []PurchaseOrderSourceRepairDecisionRow `json:"decisions"`
	PreviousQuotationID    int64                                  `json:"previousQuotationId"`
	PreviousSourceRevision int16                                  `json:"previousSourceRevision"`
	PreviousCustomerID     int64                                  `json:"previousCustomerId"`
	NewQuotationID         int64                                  `json:"newQuotationId"`
	NewSourceRevision      int16                                  `json:"newSourceRevision"`
	NewCustomerID          int64                                  `json:"newCustomerId"`
}

type PurchaseOrderConflictResponse struct {
	Error          string `json:"error"`
	Code           string `json:"code"`
	CurrentState   string `json:"currentState"`
	UpdatedByName  string `json:"updatedByName"`
	UpdatedAt      string `json:"updatedAt"`
	CurrentVersion int64  `json:"currentVersion"`
	UpdatedBy      int64  `json:"updatedBy"`
}

type PurchaseOrderCorrectionAttachmentRow struct {
	SHA256   string `json:"sha256"`
	Filename string `json:"filename"`
	Version  int32  `json:"version"`
}

type PurchaseOrderCorrectionItemRow struct {
	QuotationItemNo     *int     `json:"quotationItemNo"`
	QuotationSubNo      *int     `json:"quotationSubNo"`
	LineKind            string   `json:"lineKind"`
	LineNumber          int      `json:"lineNumber"`
	Description         string   `json:"description"`
	QuantityScaled      int64    `json:"quantityScaled"`
	UoM                 string   `json:"uom"`
	UnitPriceMinor      int64    `json:"unitPriceMinor"`
	DiscountEnabled     bool     `json:"discountEnabled"`
	DiscountPercent     int16    `json:"discountPercent"`
	GrossMinor          int64    `json:"grossMinor"`
	DiscountMinor       int64    `json:"discountMinor"`
	NetMinor            int64    `json:"netMinor"`
	GroupKey            string   `json:"groupKey"`
	ParentDescription   string   `json:"parentDescription"`
	DescriptionLines    []string `json:"descriptionLines"`
	AggregateGroupOrder int      `json:"aggregateGroupOrder,omitempty"`
}

type PurchaseOrderCorrectionGroupRow struct {
	DisplayOrder           int    `json:"displayOrder"`
	Title                  string `json:"title"`
	OrderedQuantityScaled  int64  `json:"orderedQuantityScaled"`
	OrderedUoM             string `json:"orderedUom"`
	ShowChildrenToCustomer bool   `json:"showChildrenToCustomer"`
}

type PurchaseOrderCorrectionRow struct {
	Attachment            *PurchaseOrderCorrectionAttachmentRow `json:"attachment"`
	Repair                *PurchaseOrderSourceRepairRow         `json:"repair,omitempty"`
	PODate                *string                               `json:"poDate"`
	RequestedDeliveryDate *string                               `json:"requestedDeliveryDate"`
	UUID                  string                                `json:"uuid"`
	Kind                  string                                `json:"kind"`
	State                 string                                `json:"state"`
	Reason                string                                `json:"reason"`
	SourceMissing         bool                                  `json:"sourceMissing"`
	QuoteNumber           string                                `json:"quoteNumber"`
	CustomerName          string                                `json:"customerName"`
	Currency              string                                `json:"currency"`
	BillingAddress        string                                `json:"billingAddress"`
	DeliveryAddress       string                                `json:"deliveryAddress"`
	ShipToCode            string                                `json:"shipToCode"`
	ContactEmail          string                                `json:"contactEmail"`
	ContactPhone          string                                `json:"contactPhone"`
	PONumber              string                                `json:"poNumber"`
	PaymentTerms          string                                `json:"paymentTerms"`
	Incoterms             string                                `json:"incoterms"`
	TaxZone               string                                `json:"taxZone"`
	TaxCategory           string                                `json:"taxCategory"`
	BusinessCategory      string                                `json:"businessCategory"`
	AdjustmentReason      string                                `json:"adjustmentReason"`
	ActorName             string                                `json:"actorName"`
	ReceivedDate          string                                `json:"receivedDate"`
	CreatedAt             string                                `json:"createdAt"`
	Items                 []PurchaseOrderCorrectionItemRow      `json:"items"`
	Groups                []PurchaseOrderCorrectionGroupRow     `json:"groups,omitempty"`
	ID                    int64                                 `json:"id"`
	QuotationID           int64                                 `json:"quotationId"`
	SourceRevision        int16                                 `json:"sourceRevision"`
	CustomerID            int64                                 `json:"customerId"`
	PreviousVersion       int64                                 `json:"previousVersion"`
	ResultingVersion      int64                                 `json:"resultingVersion"`
	ActorID               int64                                 `json:"actorId"`
	DiscountPercent       int16                                 `json:"discountPercent"`
	SubtotalMinor         int64                                 `json:"subtotalMinor"`
	DiscountMinor         int64                                 `json:"discountMinor"`
	PpnBps                int16                                 `json:"ppnBps"`
	PpnMinor              int64                                 `json:"ppnMinor"`
	AdjustmentMinor       int64                                 `json:"adjustmentMinor"`
	GrandTotalMinor       int64                                 `json:"grandTotalMinor"`
}

type QuotationItemRow struct {
	DisplayOriginalUnit      string                `json:"displayOriginalUnit"`
	Description              string                `json:"description"`
	DisplayMarginAmount      string                `json:"displayMarginAmount"`
	UoM                      string                `json:"uom"`
	DisplayMarginalizedTotal string                `json:"displayMarginalizedTotal"`
	DisplayMarginalizedUnit  string                `json:"displayMarginalizedUnit"`
	DisplayOriginalTotal     string                `json:"displayOriginalTotal"`
	Subs                     []QuotationSubItemRow `json:"subs"`
	OriginalUnitPrice        int64                 `json:"originalUnitPrice"`
	OriginalTotal            int64                 `json:"originalTotal"`
	MarginalizedUnitPrice    int64                 `json:"marginalizedUnitPrice"`
	MarginalizedTotal        int64                 `json:"marginalizedTotal"`
	MarginAmount             int64                 `json:"marginAmount"`
	ListUnitPrice            int64                 `json:"listUnitPrice"`
	DiscountAmount           int64                 `json:"discountAmount"`
	ItemNo                   int                   `json:"itemNo"`
	Qty                      int64                 `json:"qty"`
	MarginPercent            int16                 `json:"marginPercent"`
	DiscountPercent          int16                 `json:"discountPercent"`
	MarginEnabled            bool                  `json:"marginEnabled"`
	DiscountEnabled          bool                  `json:"discountEnabled"`
	ShowSubPrices            bool                  `json:"showSubPrices"`
}

type QuotationSubItemRow struct {
	Description              string   `json:"description"`
	Details                  []string `json:"details"`
	UoM                      string   `json:"uom"`
	DisplayOriginalUnit      string   `json:"displayOriginalUnit"`
	DisplayOriginalTotal     string   `json:"displayOriginalTotal"`
	DisplayMarginalizedUnit  string   `json:"displayMarginalizedUnit"`
	DisplayMarginalizedTotal string   `json:"displayMarginalizedTotal"`
	DisplayMarginAmount      string   `json:"displayMarginAmount"`
	OriginalUnitPrice        int64    `json:"originalUnitPrice"`
	OriginalTotal            int64    `json:"originalTotal"`
	MarginalizedUnitPrice    int64    `json:"marginalizedUnitPrice"`
	MarginalizedTotal        int64    `json:"marginalizedTotal"`
	MarginAmount             int64    `json:"marginAmount"`
	ListUnitPrice            int64    `json:"listUnitPrice"`
	DiscountAmount           int64    `json:"discountAmount"`
	SubNo                    int      `json:"subNo"`
	Qty                      int64    `json:"qty"`
	MarginPercent            int16    `json:"marginPercent"`
	DiscountPercent          int16    `json:"discountPercent"`
	MarginEnabled            bool     `json:"marginEnabled"`
	DiscountEnabled          bool     `json:"discountEnabled"`
}

type QuotationDetail struct {
	DisplayMarginalizedSubtotal         string             `json:"displayMarginalizedSubtotal"`
	DisplayMarginalizedDiscount         string             `json:"displayMarginalizedDiscount"`
	UUID                                string             `json:"uuid"`
	HTMLSnapshot                        string             `json:"htmlSnapshot"`
	DisplayNett                         string             `json:"displayNett"`
	CustomerName                        string             `json:"customerName"`
	Subject                             string             `json:"subject"`
	Note                                string             `json:"note"`
	Currency                            string             `json:"currency"`
	RecipientName                       string             `json:"recipientName"`
	Incoterm                            string             `json:"incoterm"`
	DisplayProfit                       string             `json:"displayProfit"`
	TaxZone                             string             `json:"taxZone"`
	TaxCategory                         string             `json:"taxCategory"`
	TaxType                             string             `json:"taxType"`
	ServiceCategory                     string             `json:"serviceCategory"`
	TaxLabel                            string             `json:"taxLabel"`
	DisplayMarginalizedAfterTax         string             `json:"displayMarginalizedAfterTax"`
	DisplayTax                          string             `json:"displayTax"`
	DisplayPpn                          string             `json:"displayPpn"`
	DisplayMarginalizedGrand            string             `json:"displayMarginalizedGrand"`
	DisplayOriginalGrand                string             `json:"displayOriginalGrand"`
	QuoteNumber                         string             `json:"quoteNumber"`
	DisplayOriginalDiscount             string             `json:"displayOriginalDiscount"`
	DisplayOriginalSubtotal             string             `json:"displayOriginalSubtotal"`
	AvailableRevisions                  []int16            `json:"availableRevisions"`
	Items                               []QuotationItemRow `json:"items"`
	MarginalizedSubtotal                int64              `json:"marginalizedSubtotal"`
	ProfitAmount                        int64              `json:"profitAmount"`
	MarginalizedGrand                   int64              `json:"marginalizedGrand"`
	GrandTotal                          int64              `json:"grandTotal"`
	MarginalizedDiscount                int64              `json:"marginalizedDiscount"`
	TaxAmount                           int64              `json:"taxAmount"`
	ID                                  int64              `json:"id"`
	NettProfit                          int64              `json:"nettProfit"`
	OriginalGrand                       int64              `json:"originalGrand"`
	OriginalDiscount                    int64              `json:"originalDiscount"`
	OriginalSubtotal                    int64              `json:"originalSubtotal"`
	MarginalizedGrandAfterTax           int64              `json:"marginalizedGrandAfterTax"`
	PpnAmount                           int64              `json:"ppnAmount"`
	DiscountPercent                     int16              `json:"discountPercent"`
	CustomerCode                        int16              `json:"customerCode"`
	CustomerAddress                     string             `json:"customerAddress"`
	RecipientAddress                    string             `json:"recipientAddress"`
	ValidityDays                        int16              `json:"validityDays"`
	PaymentTermDays                     int16              `json:"paymentTermDays"`
	LeadTimeYears                       uint8              `json:"leadTimeYears"`
	LeadTimeMonths                      uint8              `json:"leadTimeMonths"`
	LeadTimeWeeks                       uint8              `json:"leadTimeWeeks"`
	LeadTimeDays                        uint8              `json:"leadTimeDays"`
	DisplayLeadTime                     string             `json:"displayLeadTime"`
	Revision                            int16              `json:"revision"`
	HasPDF                              bool               `json:"hasPdf"`
	Closed                              bool               `json:"closed"`
	ClosedAt                            *string            `json:"closedAt"`
	ClosedReason                        string             `json:"closedReason"`
	ClosedByName                        string             `json:"closedByName"`
	ValidUntil                          *string            `json:"validUntil"`
	ExpiredUnclosed                     bool               `json:"expiredUnclosed"`
	IssuedAt                            string             `json:"issuedAt"`
	CanCorrectSameRevision              bool               `json:"canCorrectSameRevision"`
	SameRevisionCorrectionBlockedReason string             `json:"sameRevisionCorrectionBlockedReason,omitempty"`
}

type QuotationCloseRequest struct {
	Reason string `json:"reason"`
}

type AttachDocumentRequest struct {
	PDFBase64 string `json:"pdfBase64"`
	PDFPath   string `json:"pdfPath"`
}
