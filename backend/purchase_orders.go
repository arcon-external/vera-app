package backend

import (
	"encoding/base64"
	"fmt"
	"mime"
	"path"
	"strconv"
	"strings"

	"vera-app/backend/apiclient"
	"vera-app/backend/apicontract"
	"vera-app/backend/store"
)

type PurchaseOrderItemDTO struct {
	QuotationItemNo         *int
	QuotationSubNo          *int
	LineKind                string
	ID                      int64
	ClientKey               *string
	LineNumber              int
	Description             string
	QuantityScaled          int64
	UoM                     string
	UnitPriceMinor          int64
	DiscountEnabled         bool
	DiscountPercent         int16
	GrossMinor              int64
	DiscountMinor           int64
	NetMinor                int64
	GroupKey                string
	ParentDescription       string
	DescriptionLines        []string
	QuotedUnitPriceMinor    *int64
	RemainingQuantityScaled *int64
	AggregateGroupID        int64
}

type PurchaseOrderAggregateGroupDTO struct {
	ID                     int64
	DisplayOrder           int
	Title                  string
	OrderedQuantityScaled  int64
	OrderedUoM             string
	ShowChildrenToCustomer bool
	TotalMinor             int64
	DisplayUnitPriceMinor  *int64
}

type PurchaseOrderDTO struct {
	PODate                 *string
	RequestedDeliveryDate  *string
	UUID                   string
	State                  string
	QuoteNumber            string
	CustomerName           string
	BillingAddress         string
	DeliveryAddress        string
	ShipToCode             string
	ContactEmail           string
	ContactPhone           string
	PONumber               string
	ReceivedDate           string
	Incoterms              string
	Currency               string
	TaxZone                string
	TaxType                string
	ServiceCategory        string
	TaxCategory            string
	AdjustmentReason       string
	CreatedAt              string
	UpdatedAt              string
	Items                  []PurchaseOrderItemDTO
	AggregateGroups        []PurchaseOrderAggregateGroupDTO
	ID                     int64
	QuotationID            int64
	SourceRevision         int16
	CustomerID             int64
	PaymentTerms           string
	DiscountPercent        int16
	PpnBps                 int16
	SubtotalMinor          int64
	DiscountMinor          int64
	PpnMinor               int64
	AdjustmentMinor        int64
	GrandTotalMinor        int64
	PrintedSubtotalMinor   int64
	PrintedDiscountMinor   int64
	PrintedPpnMinor        int64
	PrintedGrandTotalMinor int64
	SavedAt                *string
	SavedBy                *int64
	PdfAbsentConfirmed     bool
	SourceMissing          bool
	SourceState            string
	PrintedTotalsKnown     bool
	ConfirmationNumber     *string
	ConfirmationAssignedAt *string
	ConfirmationWarn       bool
	ConfirmationRequested  bool
	Version                int64

	LateValidityAcceptedAt   *string
	LateValidityAcceptedBy   *int64
	LateValidityDaysPast     *int
	LateValidityNote         *string
	LateValidityReceivedDate *string
	LateValidityValidUntil   *string

	BusinessCategory string
}

type PurchaseOrderSourceLineDTO struct {
	QuotationItemNo      int
	QuotationSubNo       *int
	LineLabel            string
	Description          string
	UoM                  string
	QuantityScaled       int64
	UnitPriceMinor       int64
	DiscountEnabled      bool
	DiscountPercent      int16
	ParentDescription    string
	DescriptionLines     []string
	QuotedUnitPriceMinor int64
}

type PurchaseOrderSourceDTO struct {
	QuotationID            int64
	RevisionNumber         int16
	QuoteNumber            string
	CustomerID             int64
	CustomerName           string
	Currency               string
	PaymentTerms           string
	Incoterms              string
	TaxZone                string
	TaxType                string
	ServiceCategory        string
	DiscountPercent        int16
	Lines                  []PurchaseOrderSourceLineDTO
	PrintedSubtotalMinor   int64
	PrintedDiscountMinor   int64
	PrintedPpnMinor        int64
	PrintedGrandTotalMinor int64
}

type PurchaseOrderReviewDTO struct {
	Order            PurchaseOrderDTO
	Source           PurchaseOrderSourceDTO
	DocumentState    string
	PastValidity     bool
	ValidUntil       *string
	DaysPastValidity int
}

type PurchaseOrderDraftTaxBasisDTO struct {
	TaxZone         string
	TaxType         string
	ServiceCategory string
	TaxCategory     string
	PpnBps          int16
}

type PurchaseOrderDraftLinkReviewDTO struct {
	Order             PurchaseOrderDTO
	Source            PurchaseOrderSourceDTO
	DocumentState     string
	DraftTax          PurchaseOrderDraftTaxBasisDTO
	SourceTax         PurchaseOrderDraftTaxBasisDTO
	TaxChoiceRequired bool
	PastValidity      bool
	ValidUntil        *string
	DaysPastValidity  int
}

type PurchaseOrderDraftLinkInput struct {
	ID                   int64
	ExpectedVersion      int64
	TargetQuotationID    int64
	TargetRevisionNumber int16
	Decisions            []PurchaseOrderDecisionInput
	AcknowledgedMissing  []string
	AcknowledgedExtra    []int
	TaxChoice            string
	AcceptPastValidity   bool
	LateValidityNote     string
}

type PurchaseOrderDocumentDTO struct {
	UUID             string
	SHA256           string
	ContentType      string
	OriginalFilename string
	UploadedAt       string
	ReplacedAt       *string
	RemovedAt        *string
	RemovedBy        *int64
	ID               int64
	PurchaseOrderID  int64
	Version          int32
	SizeBytes        int64
	UploadedBy       int64
	Active           bool
}

type PurchaseOrderDocumentStateDTO struct {
	Document *PurchaseOrderDocumentDTO
	Versions []PurchaseOrderDocumentDTO
}

type PurchaseOrderDocumentContentDTO struct {
	DataBase64  string
	ContentType string
	Filename    string
	SHA256      string
	Version     int32
}

type PurchaseOrderDocumentUploadInput struct {
	PurchaseOrderID int64
	DataBase64      string
	Filename        string
}

type PurchaseOrderDecisionInput struct {
	Key    string
	Choice string
}

type PurchaseOrderFinalizeInput struct {
	ID                       int64
	BillingAddress           string
	DeliveryAddress          string
	ShipToCode               string
	ContactEmail             string
	ContactPhone             string
	PONumber                 string
	PODate                   string
	ReceivedDate             string
	RequestedDeliveryDate    string
	Incoterms                string
	PaymentTerms             string
	BusinessCategory         string
	AdjustmentReason         string
	Items                    []PurchaseOrderItemInput
	AggregateGroups          []PurchaseOrderAggregateGroupInput
	Decisions                []PurchaseOrderDecisionInput
	AcknowledgedMissing      []string
	AcknowledgedExtra        []int
	DiscountPercent          int16
	AdjustmentMinor          int64
	ExpectedVersion          int64
	Overwrite                bool
	DocumentConfirmed        bool
	AssignConfirmationNumber bool
	AcceptPastValidity       bool
	LateValidityNote         string
}

type PurchaseOrderCreateInput struct {
	ReceivedDate       string
	Items              []PurchaseOrderCreateItemDTO
	QuotationID        int64
	RevisionNumber     int16
	BusinessCategory   string
	AcceptPastValidity bool
	LateValidityNote   string
}

type PurchaseOrderCreateItemDTO struct {
	QuotationItemNo int
	QuotationSubNo  *int
}

type PurchaseOrderBlankCreateInput struct {
	ReceivedDate     string
	TaxZone          string
	TaxType          string
	ServiceCategory  string
	BusinessCategory string
}

type PurchaseOrderItemInput struct {
	QuotationItemNo     *int
	QuotationSubNo      *int
	LineKind            string
	ID                  *int64
	ClientKey           *string
	Description         string
	QuantityScaled      int64
	UoM                 string
	UnitPriceMinor      int64
	DiscountEnabled     bool
	DiscountPercent     int16
	GroupKey            string
	ParentDescription   string
	DescriptionLines    []string
	AggregateGroupIndex int
}

type PurchaseOrderAggregateGroupInput struct {
	Title                  string
	OrderedQuantityScaled  int64
	OrderedUoM             string
	ShowChildrenToCustomer bool
}

type PurchaseOrderUpdateInput struct {
	ID                    int64
	BillingAddress        string
	DeliveryAddress       string
	ShipToCode            string
	ContactEmail          string
	ContactPhone          string
	PONumber              string
	PODate                string
	ReceivedDate          string
	RequestedDeliveryDate string
	Incoterms             string
	PaymentTerms          string
	AdjustmentReason      string
	ConfirmationRequested bool
	Items                 []PurchaseOrderItemInput
	AggregateGroups       []PurchaseOrderAggregateGroupInput
	DiscountPercent       int16
	AdjustmentMinor       int64
	Currency              string
	TaxZone               string
	TaxType               string
	ServiceCategory       string
	BusinessCategory      string
	ExpectedVersion       int64
	Overwrite             bool
	AcceptPastValidity    bool
	LateValidityNote      string
}

type PurchaseOrderCorrectionInput struct {
	ID                    int64
	BillingAddress        string
	DeliveryAddress       string
	ShipToCode            string
	ContactEmail          string
	ContactPhone          string
	PONumber              string
	PODate                string
	ReceivedDate          string
	RequestedDeliveryDate string
	Incoterms             string
	PaymentTerms          string
	BusinessCategory      string
	AdjustmentReason      string
	Reason                string
	Items                 []PurchaseOrderItemInput
	AggregateGroups       []PurchaseOrderAggregateGroupInput
	DiscountPercent       int16
	AdjustmentMinor       int64
	ExpectedVersion       int64
	Overwrite             bool
	AcceptPastValidity    bool
	LateValidityNote      string
}

type PurchaseOrderSourceReviewInput struct {
	ID             int64
	QuotationID    int64
	RevisionNumber int16
}

type PurchaseOrderSourceRepairInput struct {
	ID                    int64
	TargetQuotationID     int64
	TargetRevisionNumber  int16
	BillingAddress        string
	DeliveryAddress       string
	ShipToCode            string
	ContactEmail          string
	ContactPhone          string
	PONumber              string
	PODate                string
	ReceivedDate          string
	RequestedDeliveryDate string
	Incoterms             string
	PaymentTerms          string
	BusinessCategory      string
	AdjustmentReason      string
	Reason                string
	Items                 []PurchaseOrderItemInput
	AggregateGroups       []PurchaseOrderAggregateGroupInput
	Decisions             []PurchaseOrderDecisionInput
	AcknowledgedMissing   []string
	AcknowledgedExtra     []int
	DiscountPercent       int16
	AdjustmentMinor       int64
	ExpectedVersion       int64
	AcceptPastValidity    bool
	LateValidityNote      string
}

type PurchaseOrderSourceRepairDecisionDTO struct {
	Key    string
	Choice string
}

type PurchaseOrderSourceRepairDTO struct {
	PreviousQuoteNumber    string
	PreviousCustomerName   string
	NewQuoteNumber         string
	NewCustomerName        string
	Decisions              []PurchaseOrderSourceRepairDecisionDTO
	PreviousQuotationID    int64
	PreviousSourceRevision int16
	PreviousCustomerID     int64
	NewQuotationID         int64
	NewSourceRevision      int16
	NewCustomerID          int64
}

type PurchaseOrderConflictDTO struct {
	CurrentState   string
	UpdatedByName  string
	UpdatedAt      string
	CurrentVersion int64
	UpdatedBy      int64
}

type PurchaseOrderExpiredDTO struct {
	ValidUntil       string
	DaysPastValidity int
}

type PurchaseOrderWriteResult struct {
	Order       *PurchaseOrderDTO
	Conflict    *PurchaseOrderConflictDTO
	Expired     *PurchaseOrderExpiredDTO
	SavedRecord bool
}

type PurchaseOrderCorrectionAttachmentDTO struct {
	SHA256   string
	Filename string
	Version  int32
}

type PurchaseOrderCorrectionItemDTO struct {
	QuotationItemNo     *int
	QuotationSubNo      *int
	LineKind            string
	LineNumber          int
	Description         string
	QuantityScaled      int64
	UoM                 string
	UnitPriceMinor      int64
	DiscountEnabled     bool
	DiscountPercent     int16
	GrossMinor          int64
	DiscountMinor       int64
	NetMinor            int64
	GroupKey            string
	ParentDescription   string
	DescriptionLines    []string
	AggregateGroupOrder int
}

type PurchaseOrderCorrectionGroupDTO struct {
	DisplayOrder           int
	Title                  string
	OrderedQuantityScaled  int64
	OrderedUoM             string
	ShowChildrenToCustomer bool
}

type PurchaseOrderCorrectionDTO struct {
	Attachment            *PurchaseOrderCorrectionAttachmentDTO
	Repair                *PurchaseOrderSourceRepairDTO
	PODate                *string
	RequestedDeliveryDate *string
	UUID                  string
	Kind                  string
	State                 string
	Reason                string
	SourceMissing         bool
	QuoteNumber           string
	CustomerName          string
	Currency              string
	BillingAddress        string
	DeliveryAddress       string
	ShipToCode            string
	ContactEmail          string
	ContactPhone          string
	PONumber              string
	PaymentTerms          string
	Incoterms             string
	TaxZone               string
	TaxCategory           string
	AdjustmentReason      string
	ActorName             string
	ReceivedDate          string
	CreatedAt             string
	Items                 []PurchaseOrderCorrectionItemDTO
	Groups                []PurchaseOrderCorrectionGroupDTO
	ID                    int64
	QuotationID           int64
	SourceRevision        int16
	CustomerID            int64
	PreviousVersion       int64
	ResultingVersion      int64
	ActorID               int64
	DiscountPercent       int16
	SubtotalMinor         int64
	DiscountMinor         int64
	PpnBps                int16
	PpnMinor              int64
	AdjustmentMinor       int64
	GrandTotalMinor       int64

	BusinessCategory string
}

func (q *Quotation) CreatePurchaseOrderDraft(input PurchaseOrderCreateInput) (PurchaseOrderDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderDTO{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderDTO{}, err
	}
	revision := input.RevisionNumber
	items := make([]apicontract.PurchaseOrderCreateItemRow, 0, len(input.Items))
	for _, item := range input.Items {
		items = append(items, apicontract.PurchaseOrderCreateItemRow{
			QuotationItemNo: item.QuotationItemNo,
			QuotationSubNo:  item.QuotationSubNo,
		})
	}
	var response apicontract.PurchaseOrderRow
	if err := client.Post("/v1/purchase-orders", apicontract.PurchaseOrderCreateRequest{
		QuotationID:        input.QuotationID,
		RevisionNumber:     &revision,
		Items:              items,
		ReceivedDate:       input.ReceivedDate,
		BusinessCategory:   input.BusinessCategory,
		AcceptPastValidity: input.AcceptPastValidity,
		LateValidityNote:   input.LateValidityNote,
	}, &response); err != nil {
		return PurchaseOrderDTO{}, err
	}
	return mapPurchaseOrderDTO(response), nil
}

func (q *Quotation) CreatePurchaseOrderBlankDraft(input PurchaseOrderBlankCreateInput) (PurchaseOrderDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderDTO{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderDTO{}, err
	}
	var response apicontract.PurchaseOrderRow
	if err := client.Post("/v1/purchase-orders", apicontract.PurchaseOrderCreateRequest{
		ReceivedDate:     input.ReceivedDate,
		TaxZone:          input.TaxZone,
		TaxType:          input.TaxType,
		ServiceCategory:  input.ServiceCategory,
		BusinessCategory: input.BusinessCategory,
	}, &response); err != nil {
		return PurchaseOrderDTO{}, err
	}
	return mapPurchaseOrderDTO(response), nil
}

func (q *Quotation) GetPurchaseOrder(id int64) (PurchaseOrderDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderDTO{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderDTO{}, err
	}
	var response apicontract.PurchaseOrderRow
	if err := client.Get("/v1/purchase-orders/"+strconv.FormatInt(id, 10), &response); err != nil {
		return PurchaseOrderDTO{}, err
	}
	return mapPurchaseOrderDTO(response), nil
}

func (q *Quotation) UpdatePurchaseOrderDraft(input PurchaseOrderUpdateInput) (PurchaseOrderWriteResult, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderWriteResult{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderWriteResult{}, err
	}
	items := make([]apicontract.PurchaseOrderItemInput, 0, len(input.Items))
	for _, item := range input.Items {
		items = append(items, apicontract.PurchaseOrderItemInput{
			QuotationItemNo:   item.QuotationItemNo,
			QuotationSubNo:    item.QuotationSubNo,
			LineKind:          item.LineKind,
			ID:                item.ID,
			ClientKey:         item.ClientKey,
			Description:       item.Description,
			QuantityScaled:    item.QuantityScaled,
			UoM:               item.UoM,
			UnitPriceMinor:    item.UnitPriceMinor,
			DiscountEnabled:   item.DiscountEnabled,
			DiscountPercent:   item.DiscountPercent,
			GroupKey:          item.GroupKey,
			ParentDescription: item.ParentDescription,
			DescriptionLines:  item.DescriptionLines,

			AggregateGroupIndex: item.AggregateGroupIndex,
		})
	}
	var response apicontract.PurchaseOrderRow
	if err := client.Put("/v1/purchase-orders/"+strconv.FormatInt(input.ID, 10),
		apicontract.PurchaseOrderUpdateRequest{
			PurchaseOrderEditableRequest: apicontract.PurchaseOrderEditableRequest{
				PurchaseOrderProtectedFieldsRequest: apicontract.PurchaseOrderProtectedFieldsRequest{
					Currency:        stringPointer(input.Currency),
					TaxZone:         stringPointer(input.TaxZone),
					TaxType:         stringPointer(input.TaxType),
					ServiceCategory: stringPointer(input.ServiceCategory),
				},
				BillingAddress:        input.BillingAddress,
				DeliveryAddress:       input.DeliveryAddress,
				ShipToCode:            input.ShipToCode,
				ContactEmail:          input.ContactEmail,
				ContactPhone:          input.ContactPhone,
				PONumber:              input.PONumber,
				PODate:                input.PODate,
				ReceivedDate:          input.ReceivedDate,
				RequestedDeliveryDate: input.RequestedDeliveryDate,
				PaymentTerms:          input.PaymentTerms,
				Incoterms:             input.Incoterms,
				BusinessCategory:      input.BusinessCategory,
				Items:                 items,
				AggregateGroups:       purchaseOrderAggregateInputs(input.AggregateGroups),
				DiscountPercent:       input.DiscountPercent,
				AdjustmentMinor:       input.AdjustmentMinor,
				AdjustmentReason:      input.AdjustmentReason,
				ExpectedVersion:       input.ExpectedVersion,
				Overwrite:             input.Overwrite,
				AcceptPastValidity:    input.AcceptPastValidity,
				LateValidityNote:      input.LateValidityNote,
			},
			ConfirmationRequested: input.ConfirmationRequested,
		}, &response); err != nil {
		return purchaseOrderWriteFailure(err)
	}
	return purchaseOrderSaved(response), nil
}

func stringPointer(value string) *string {
	if value == "" {
		return nil
	}
	return &value
}

func purchaseOrderAggregateInputs(
	inputs []PurchaseOrderAggregateGroupInput,
) []apicontract.PurchaseOrderAggregateGroupInput {
	if inputs == nil {
		return nil
	}
	groups := make([]apicontract.PurchaseOrderAggregateGroupInput, 0, len(inputs))
	for _, input := range inputs {
		groups = append(groups, apicontract.PurchaseOrderAggregateGroupInput{
			Title:                  input.Title,
			OrderedQuantityScaled:  input.OrderedQuantityScaled,
			OrderedUoM:             input.OrderedUoM,
			ShowChildrenToCustomer: input.ShowChildrenToCustomer,
		})
	}
	return groups
}

func (q *Quotation) CorrectPurchaseOrder(input PurchaseOrderCorrectionInput) (PurchaseOrderWriteResult, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderWriteResult{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderWriteResult{}, err
	}
	items := make([]apicontract.PurchaseOrderItemInput, 0, len(input.Items))
	for _, item := range input.Items {
		items = append(items, apicontract.PurchaseOrderItemInput{
			QuotationItemNo:   item.QuotationItemNo,
			QuotationSubNo:    item.QuotationSubNo,
			LineKind:          item.LineKind,
			ID:                item.ID,
			ClientKey:         item.ClientKey,
			Description:       item.Description,
			QuantityScaled:    item.QuantityScaled,
			UoM:               item.UoM,
			UnitPriceMinor:    item.UnitPriceMinor,
			DiscountEnabled:   item.DiscountEnabled,
			DiscountPercent:   item.DiscountPercent,
			GroupKey:          item.GroupKey,
			ParentDescription: item.ParentDescription,
			DescriptionLines:  item.DescriptionLines,

			AggregateGroupIndex: item.AggregateGroupIndex,
		})
	}
	var response apicontract.PurchaseOrderRow
	if err := client.Post("/v1/purchase-orders/"+strconv.FormatInt(input.ID, 10)+"/correction",
		apicontract.PurchaseOrderCorrectionRequest{
			PurchaseOrderUpdateRequest: apicontract.PurchaseOrderUpdateRequest{
				PurchaseOrderEditableRequest: apicontract.PurchaseOrderEditableRequest{
					BillingAddress:        input.BillingAddress,
					DeliveryAddress:       input.DeliveryAddress,
					ShipToCode:            input.ShipToCode,
					ContactEmail:          input.ContactEmail,
					ContactPhone:          input.ContactPhone,
					PONumber:              input.PONumber,
					PODate:                input.PODate,
					ReceivedDate:          input.ReceivedDate,
					RequestedDeliveryDate: input.RequestedDeliveryDate,
					PaymentTerms:          input.PaymentTerms,
					Incoterms:             input.Incoterms,
					BusinessCategory:      input.BusinessCategory,
					Items:                 items,
					AggregateGroups:       purchaseOrderAggregateInputs(input.AggregateGroups),
					DiscountPercent:       input.DiscountPercent,
					AdjustmentMinor:       input.AdjustmentMinor,
					AdjustmentReason:      input.AdjustmentReason,
					ExpectedVersion:       input.ExpectedVersion,
					Overwrite:             input.Overwrite,
					AcceptPastValidity:    input.AcceptPastValidity,
					LateValidityNote:      input.LateValidityNote,
				},
			},
			Reason: input.Reason,
		}, &response); err != nil {
		return purchaseOrderWriteFailure(err)
	}
	return purchaseOrderSaved(response), nil
}

func (q *Quotation) ReviewPurchaseOrderSource(input PurchaseOrderSourceReviewInput) (PurchaseOrderReviewDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderReviewDTO{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderReviewDTO{}, err
	}
	revision := input.RevisionNumber
	var response apicontract.PurchaseOrderReviewRow
	if err := client.Post("/v1/purchase-orders/"+strconv.FormatInt(input.ID, 10)+"/source-repair/review",
		apicontract.PurchaseOrderSourceReviewRequest{
			TargetQuotationID:    input.QuotationID,
			TargetRevisionNumber: &revision,
		}, &response); err != nil {
		return PurchaseOrderReviewDTO{}, err
	}
	return mapPurchaseOrderReviewDTO(response), nil
}

func (q *Quotation) RepairPurchaseOrderSource(input PurchaseOrderSourceRepairInput) (PurchaseOrderWriteResult, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderWriteResult{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderWriteResult{}, err
	}
	items := make([]apicontract.PurchaseOrderItemInput, 0, len(input.Items))
	for _, item := range input.Items {
		items = append(items, apicontract.PurchaseOrderItemInput{
			QuotationItemNo:   item.QuotationItemNo,
			QuotationSubNo:    item.QuotationSubNo,
			LineKind:          item.LineKind,
			ID:                item.ID,
			ClientKey:         item.ClientKey,
			Description:       item.Description,
			QuantityScaled:    item.QuantityScaled,
			UoM:               item.UoM,
			UnitPriceMinor:    item.UnitPriceMinor,
			DiscountEnabled:   item.DiscountEnabled,
			DiscountPercent:   item.DiscountPercent,
			GroupKey:          item.GroupKey,
			ParentDescription: item.ParentDescription,
			DescriptionLines:  item.DescriptionLines,

			AggregateGroupIndex: item.AggregateGroupIndex,
		})
	}
	decisions := make([]apicontract.PurchaseOrderDecisionRequest, 0, len(input.Decisions))
	for _, decision := range input.Decisions {
		decisions = append(decisions, apicontract.PurchaseOrderDecisionRequest{
			Key:    decision.Key,
			Choice: decision.Choice,
		})
	}
	revision := input.TargetRevisionNumber
	var response apicontract.PurchaseOrderRow
	if err := client.Post("/v1/purchase-orders/"+strconv.FormatInt(input.ID, 10)+"/source-repair",
		apicontract.PurchaseOrderSourceRepairRequest{
			PurchaseOrderUpdateRequest: apicontract.PurchaseOrderUpdateRequest{
				PurchaseOrderEditableRequest: apicontract.PurchaseOrderEditableRequest{
					BillingAddress:        input.BillingAddress,
					DeliveryAddress:       input.DeliveryAddress,
					ShipToCode:            input.ShipToCode,
					ContactEmail:          input.ContactEmail,
					ContactPhone:          input.ContactPhone,
					PONumber:              input.PONumber,
					PODate:                input.PODate,
					ReceivedDate:          input.ReceivedDate,
					RequestedDeliveryDate: input.RequestedDeliveryDate,
					PaymentTerms:          input.PaymentTerms,
					Incoterms:             input.Incoterms,
					BusinessCategory:      input.BusinessCategory,
					Items:                 items,
					AggregateGroups:       purchaseOrderAggregateInputs(input.AggregateGroups),
					DiscountPercent:       input.DiscountPercent,
					AdjustmentMinor:       input.AdjustmentMinor,
					AdjustmentReason:      input.AdjustmentReason,
					ExpectedVersion:       input.ExpectedVersion,
					AcceptPastValidity:    input.AcceptPastValidity,
					LateValidityNote:      input.LateValidityNote,
				},
			},
			TargetQuotationID:    input.TargetQuotationID,
			TargetRevisionNumber: &revision,
			Reason:               input.Reason,
			Decisions:            decisions,
			AcknowledgedMissing:  input.AcknowledgedMissing,
			AcknowledgedExtra:    input.AcknowledgedExtra,
		}, &response); err != nil {
		return purchaseOrderWriteFailure(err)
	}
	return purchaseOrderSaved(response), nil
}

func (q *Quotation) PreviewPurchaseOrderDraftLink(id, quotationID int64, revisionNumber int16) (PurchaseOrderDraftLinkReviewDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderDraftLinkReviewDTO{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderDraftLinkReviewDTO{}, err
	}
	revision := revisionNumber
	var response apicontract.PurchaseOrderDraftLinkReviewRow
	if err := client.Post("/v1/purchase-orders/"+strconv.FormatInt(id, 10)+"/source-link/review",
		apicontract.PurchaseOrderDraftLinkReviewRequest{
			TargetQuotationID:    quotationID,
			TargetRevisionNumber: &revision,
		}, &response); err != nil {
		return PurchaseOrderDraftLinkReviewDTO{}, err
	}
	return mapPurchaseOrderDraftLinkReviewDTO(response), nil
}

func (q *Quotation) LinkPurchaseOrderDraftSource(input PurchaseOrderDraftLinkInput) (PurchaseOrderWriteResult, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderWriteResult{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderWriteResult{}, err
	}
	decisions := make([]apicontract.PurchaseOrderDecisionRequest, 0, len(input.Decisions))
	for _, decision := range input.Decisions {
		decisions = append(decisions, apicontract.PurchaseOrderDecisionRequest{
			Key:    decision.Key,
			Choice: decision.Choice,
		})
	}
	revision := input.TargetRevisionNumber
	var response apicontract.PurchaseOrderRow
	if err := client.Post("/v1/purchase-orders/"+strconv.FormatInt(input.ID, 10)+"/source-link",
		apicontract.PurchaseOrderDraftLinkRequest{
			TargetQuotationID:    input.TargetQuotationID,
			TargetRevisionNumber: &revision,
			ExpectedVersion:      input.ExpectedVersion,
			TaxChoice:            input.TaxChoice,
			Decisions:            decisions,
			AcknowledgedMissing:  input.AcknowledgedMissing,
			AcknowledgedExtra:    input.AcknowledgedExtra,
			AcceptPastValidity:   input.AcceptPastValidity,
			LateValidityNote:     input.LateValidityNote,
		}, &response); err != nil {
		return purchaseOrderWriteFailure(err)
	}
	return purchaseOrderSaved(response), nil
}

func purchaseOrderSaved(row apicontract.PurchaseOrderRow) PurchaseOrderWriteResult {
	order := mapPurchaseOrderDTO(row)
	return PurchaseOrderWriteResult{Order: &order}
}

func purchaseOrderWriteFailure(err error) (PurchaseOrderWriteResult, error) {
	if expired := apiclient.ExpiredOf(err); expired != nil {
		return PurchaseOrderWriteResult{Expired: &PurchaseOrderExpiredDTO{
			ValidUntil:       expired.ValidUntil,
			DaysPastValidity: expired.DaysPastValidity,
		}}, nil
	}
	conflict := apiclient.ConflictOf(err)
	if conflict != nil {
		return PurchaseOrderWriteResult{Conflict: &PurchaseOrderConflictDTO{
			CurrentVersion: conflict.CurrentVersion,
			CurrentState:   conflict.CurrentState,
			UpdatedBy:      conflict.UpdatedBy,
			UpdatedByName:  conflict.UpdatedByName,
			UpdatedAt:      conflict.UpdatedAt,
		}}, nil
	}
	if apiclient.CodeOf(err) == "po_not_draft" {
		return PurchaseOrderWriteResult{SavedRecord: true}, nil
	}
	return PurchaseOrderWriteResult{}, err
}

func (q *Quotation) GetPurchaseOrderHistory(id int64) ([]PurchaseOrderCorrectionDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return nil, err
	}
	client, err := api()
	if err != nil {
		return nil, err
	}
	var response struct {
		History []apicontract.PurchaseOrderCorrectionRow `json:"history"`
	}
	if err := client.Get("/v1/purchase-orders/"+strconv.FormatInt(id, 10)+"/history", &response); err != nil {
		return nil, err
	}
	history := make([]PurchaseOrderCorrectionDTO, 0, len(response.History))
	for _, row := range response.History {
		history = append(history, mapPurchaseOrderCorrectionDTO(row))
	}
	return history, nil
}

func mapPurchaseOrderCorrectionDTO(row apicontract.PurchaseOrderCorrectionRow) PurchaseOrderCorrectionDTO {
	entry := PurchaseOrderCorrectionDTO{
		ID:                    row.ID,
		UUID:                  row.UUID,
		Kind:                  row.Kind,
		State:                 row.State,
		Reason:                row.Reason,
		SourceMissing:         row.SourceMissing,
		ActorID:               row.ActorID,
		ActorName:             row.ActorName,
		CreatedAt:             row.CreatedAt,
		PreviousVersion:       row.PreviousVersion,
		ResultingVersion:      row.ResultingVersion,
		QuotationID:           row.QuotationID,
		SourceRevision:        row.SourceRevision,
		QuoteNumber:           row.QuoteNumber,
		CustomerID:            row.CustomerID,
		CustomerName:          row.CustomerName,
		Currency:              row.Currency,
		TaxZone:               row.TaxZone,
		TaxCategory:           row.TaxCategory,
		BusinessCategory:      row.BusinessCategory,
		BillingAddress:        row.BillingAddress,
		DeliveryAddress:       row.DeliveryAddress,
		ShipToCode:            row.ShipToCode,
		ContactEmail:          row.ContactEmail,
		ContactPhone:          row.ContactPhone,
		PONumber:              row.PONumber,
		PODate:                row.PODate,
		ReceivedDate:          row.ReceivedDate,
		RequestedDeliveryDate: row.RequestedDeliveryDate,
		PaymentTerms:          row.PaymentTerms,
		Incoterms:             row.Incoterms,
		DiscountPercent:       row.DiscountPercent,
		SubtotalMinor:         row.SubtotalMinor,
		DiscountMinor:         row.DiscountMinor,
		PpnBps:                row.PpnBps,
		PpnMinor:              row.PpnMinor,
		AdjustmentMinor:       row.AdjustmentMinor,
		AdjustmentReason:      row.AdjustmentReason,
		GrandTotalMinor:       row.GrandTotalMinor,
		Items:                 make([]PurchaseOrderCorrectionItemDTO, 0, len(row.Items)),
	}
	if row.Attachment != nil {
		entry.Attachment = &PurchaseOrderCorrectionAttachmentDTO{
			Version:  row.Attachment.Version,
			SHA256:   row.Attachment.SHA256,
			Filename: row.Attachment.Filename,
		}
	}
	if row.Repair != nil {
		repair := &PurchaseOrderSourceRepairDTO{
			PreviousQuotationID:    row.Repair.PreviousQuotationID,
			PreviousSourceRevision: row.Repair.PreviousSourceRevision,
			PreviousQuoteNumber:    row.Repair.PreviousQuoteNumber,
			PreviousCustomerID:     row.Repair.PreviousCustomerID,
			PreviousCustomerName:   row.Repair.PreviousCustomerName,
			NewQuotationID:         row.Repair.NewQuotationID,
			NewSourceRevision:      row.Repair.NewSourceRevision,
			NewQuoteNumber:         row.Repair.NewQuoteNumber,
			NewCustomerID:          row.Repair.NewCustomerID,
			NewCustomerName:        row.Repair.NewCustomerName,
			Decisions:              make([]PurchaseOrderSourceRepairDecisionDTO, 0, len(row.Repair.Decisions)),
		}
		for _, decision := range row.Repair.Decisions {
			repair.Decisions = append(repair.Decisions, PurchaseOrderSourceRepairDecisionDTO{
				Key:    decision.Key,
				Choice: decision.Choice,
			})
		}
		entry.Repair = repair
	}
	for _, item := range row.Items {
		entry.Items = append(entry.Items, PurchaseOrderCorrectionItemDTO{
			QuotationItemNo:   item.QuotationItemNo,
			QuotationSubNo:    item.QuotationSubNo,
			LineKind:          item.LineKind,
			LineNumber:        item.LineNumber,
			Description:       item.Description,
			QuantityScaled:    item.QuantityScaled,
			UoM:               item.UoM,
			UnitPriceMinor:    item.UnitPriceMinor,
			DiscountEnabled:   item.DiscountEnabled,
			DiscountPercent:   item.DiscountPercent,
			GrossMinor:        item.GrossMinor,
			DiscountMinor:     item.DiscountMinor,
			NetMinor:          item.NetMinor,
			GroupKey:          item.GroupKey,
			ParentDescription: item.ParentDescription,
			DescriptionLines:  item.DescriptionLines,

			AggregateGroupOrder: item.AggregateGroupOrder,
		})
	}
	entry.Groups = make([]PurchaseOrderCorrectionGroupDTO, 0, len(row.Groups))
	for _, group := range row.Groups {
		entry.Groups = append(entry.Groups, PurchaseOrderCorrectionGroupDTO{
			DisplayOrder:           group.DisplayOrder,
			Title:                  group.Title,
			OrderedQuantityScaled:  group.OrderedQuantityScaled,
			OrderedUoM:             group.OrderedUoM,
			ShowChildrenToCustomer: group.ShowChildrenToCustomer,
		})
	}
	return entry
}

func purchaseOrderSourceStateOf(row apicontract.PurchaseOrderRow) string {
	switch row.SourceState {
	case "live", "never", "former":
		return row.SourceState
	}
	if row.SourceMissing {
		return "former"
	}
	if row.QuotationID > 0 {
		return "live"
	}
	return "never"
}

func mapPurchaseOrderDTO(row apicontract.PurchaseOrderRow) PurchaseOrderDTO {
	sourceState := purchaseOrderSourceStateOf(row)
	var lateValidityNote *string
	if row.LateValidityNote != "" {
		value := row.LateValidityNote
		lateValidityNote = &value
	}
	dto := PurchaseOrderDTO{
		ID:                     row.ID,
		UUID:                   row.UUID,
		State:                  row.State,
		QuotationID:            row.QuotationID,
		SourceRevision:         row.SourceRevision,
		QuoteNumber:            row.QuoteNumber,
		CustomerID:             row.CustomerID,
		CustomerName:           row.CustomerName,
		BillingAddress:         row.BillingAddress,
		DeliveryAddress:        row.DeliveryAddress,
		ShipToCode:             row.ShipToCode,
		ContactEmail:           row.ContactEmail,
		ContactPhone:           row.ContactPhone,
		PONumber:               row.PONumber,
		PODate:                 row.PODate,
		ReceivedDate:           row.ReceivedDate,
		RequestedDeliveryDate:  row.RequestedDeliveryDate,
		PaymentTerms:           row.PaymentTerms,
		Incoterms:              row.Incoterms,
		Currency:               row.Currency,
		TaxZone:                row.TaxZone,
		TaxType:                row.TaxType,
		ServiceCategory:        row.ServiceCategory,
		TaxCategory:            row.TaxCategory,
		BusinessCategory:       row.BusinessCategory,
		DiscountPercent:        row.DiscountPercent,
		PpnBps:                 row.PpnBps,
		SubtotalMinor:          row.SubtotalMinor,
		DiscountMinor:          row.DiscountMinor,
		PpnMinor:               row.PpnMinor,
		AdjustmentMinor:        row.AdjustmentMinor,
		AdjustmentReason:       row.AdjustmentReason,
		GrandTotalMinor:        row.GrandTotalMinor,
		PrintedSubtotalMinor:   row.PrintedSubtotalMinor,
		PrintedDiscountMinor:   row.PrintedDiscountMinor,
		PrintedPpnMinor:        row.PrintedPpnMinor,
		PrintedGrandTotalMinor: row.PrintedGrandTotalMinor,
		SavedAt:                row.SavedAt,
		SavedBy:                row.SavedBy,
		PdfAbsentConfirmed:     row.PdfAbsentConfirmed,
		SourceMissing:          sourceState != "live",
		SourceState:            sourceState,
		PrintedTotalsKnown:     sourceState != "never",
		Version:                row.Version,
		ConfirmationNumber:     row.ConfirmationNumber,
		ConfirmationAssignedAt: row.ConfirmationAssignedAt,
		ConfirmationWarn:       row.ConfirmationWarn,
		ConfirmationRequested:  row.ConfirmationRequested,
		CreatedAt:              row.CreatedAt,
		UpdatedAt:              row.UpdatedAt,

		LateValidityAcceptedAt:   row.LateValidityAcceptedAt,
		LateValidityAcceptedBy:   row.LateValidityAcceptedBy,
		LateValidityDaysPast:     row.LateValidityDaysPast,
		LateValidityNote:         lateValidityNote,
		LateValidityReceivedDate: row.LateValidityReceivedDate,
		LateValidityValidUntil:   row.LateValidityValidUntil,
	}
	dto.AggregateGroups = make([]PurchaseOrderAggregateGroupDTO, 0, len(row.AggregateGroups))
	for _, group := range row.AggregateGroups {
		dto.AggregateGroups = append(dto.AggregateGroups, PurchaseOrderAggregateGroupDTO{
			ID:                     group.ID,
			DisplayOrder:           group.DisplayOrder,
			Title:                  group.Title,
			OrderedQuantityScaled:  group.OrderedQuantityScaled,
			OrderedUoM:             group.OrderedUoM,
			ShowChildrenToCustomer: group.ShowChildrenToCustomer,
			TotalMinor:             group.TotalMinor,
			DisplayUnitPriceMinor:  group.DisplayUnitPriceMinor,
		})
	}
	dto.Items = make([]PurchaseOrderItemDTO, 0, len(row.Items))
	for _, item := range row.Items {
		var aggregateGroupID int64
		if item.AggregateGroupID != nil {
			aggregateGroupID = *item.AggregateGroupID
		}
		dto.Items = append(dto.Items, PurchaseOrderItemDTO{
			LineNumber:        item.LineNumber,
			Description:       item.Description,
			QuotationItemNo:   item.QuotationItemNo,
			QuotationSubNo:    item.QuotationSubNo,
			LineKind:          item.LineKind,
			ID:                item.ID,
			ClientKey:         item.ClientKey,
			QuantityScaled:    item.QuantityScaled,
			UoM:               item.UoM,
			UnitPriceMinor:    item.UnitPriceMinor,
			DiscountEnabled:   item.DiscountEnabled,
			DiscountPercent:   item.DiscountPercent,
			GrossMinor:        item.GrossMinor,
			DiscountMinor:     item.DiscountMinor,
			NetMinor:          item.NetMinor,
			GroupKey:          item.GroupKey,
			ParentDescription: item.ParentDescription,
			DescriptionLines:  item.DescriptionLines,

			QuotedUnitPriceMinor:    item.QuotedUnitPriceMinor,
			RemainingQuantityScaled: item.RemainingQuantityScaled,

			AggregateGroupID: aggregateGroupID,
		})
	}
	return dto
}

func (q *Quotation) GetPurchaseOrderReview(id int64) (PurchaseOrderReviewDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderReviewDTO{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderReviewDTO{}, err
	}
	var response apicontract.PurchaseOrderReviewRow
	if err := client.Get("/v1/purchase-orders/"+strconv.FormatInt(id, 10)+"/review", &response); err != nil {
		return PurchaseOrderReviewDTO{}, err
	}
	return mapPurchaseOrderReviewDTO(response), nil
}

func (q *Quotation) FinalizePurchaseOrder(input PurchaseOrderFinalizeInput) (PurchaseOrderWriteResult, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderWriteResult{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderWriteResult{}, err
	}
	items := make([]apicontract.PurchaseOrderItemInput, 0, len(input.Items))
	for _, item := range input.Items {
		items = append(items, apicontract.PurchaseOrderItemInput{
			QuotationItemNo:   item.QuotationItemNo,
			QuotationSubNo:    item.QuotationSubNo,
			LineKind:          item.LineKind,
			ID:                item.ID,
			ClientKey:         item.ClientKey,
			Description:       item.Description,
			QuantityScaled:    item.QuantityScaled,
			UoM:               item.UoM,
			UnitPriceMinor:    item.UnitPriceMinor,
			DiscountEnabled:   item.DiscountEnabled,
			DiscountPercent:   item.DiscountPercent,
			GroupKey:          item.GroupKey,
			ParentDescription: item.ParentDescription,
			DescriptionLines:  item.DescriptionLines,

			AggregateGroupIndex: item.AggregateGroupIndex,
		})
	}
	decisions := make([]apicontract.PurchaseOrderDecisionRequest, 0, len(input.Decisions))
	for _, decision := range input.Decisions {
		decisions = append(decisions, apicontract.PurchaseOrderDecisionRequest{
			Key:    decision.Key,
			Choice: decision.Choice,
		})
	}
	var response apicontract.PurchaseOrderRow
	if err := client.Post("/v1/purchase-orders/"+strconv.FormatInt(input.ID, 10)+"/finalize",
		apicontract.PurchaseOrderFinalizeRequest{
			PurchaseOrderEditableRequest: apicontract.PurchaseOrderEditableRequest{
				BillingAddress:        input.BillingAddress,
				DeliveryAddress:       input.DeliveryAddress,
				ShipToCode:            input.ShipToCode,
				ContactEmail:          input.ContactEmail,
				ContactPhone:          input.ContactPhone,
				PONumber:              input.PONumber,
				PODate:                input.PODate,
				ReceivedDate:          input.ReceivedDate,
				RequestedDeliveryDate: input.RequestedDeliveryDate,
				PaymentTerms:          input.PaymentTerms,
				Incoterms:             input.Incoterms,
				BusinessCategory:      input.BusinessCategory,
				Items:                 items,
				AggregateGroups:       purchaseOrderAggregateInputs(input.AggregateGroups),
				DiscountPercent:       input.DiscountPercent,
				AdjustmentMinor:       input.AdjustmentMinor,
				AdjustmentReason:      input.AdjustmentReason,
				ExpectedVersion:       input.ExpectedVersion,
				Overwrite:             input.Overwrite,
				AcceptPastValidity:    input.AcceptPastValidity,
				LateValidityNote:      input.LateValidityNote,
			},
			Decisions:                decisions,
			AcknowledgedMissing:      input.AcknowledgedMissing,
			AcknowledgedExtra:        input.AcknowledgedExtra,
			DocumentConfirmed:        input.DocumentConfirmed,
			AssignConfirmationNumber: input.AssignConfirmationNumber,
		}, &response); err != nil {
		return purchaseOrderWriteFailure(err)
	}
	return purchaseOrderSaved(response), nil
}

func (q *Quotation) AssignPurchaseOrderConfirmationNumber(id int64) (PurchaseOrderDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderDTO{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderDTO{}, err
	}
	var response apicontract.PurchaseOrderRow
	if err := client.Post(
		"/v1/purchase-orders/"+strconv.FormatInt(id, 10)+"/confirmation-number",
		struct{}{}, &response); err != nil {
		return PurchaseOrderDTO{}, err
	}
	return mapPurchaseOrderDTO(response), nil
}

func (q *Quotation) AttachPurchaseOrderDocument(input PurchaseOrderDocumentUploadInput) (PurchaseOrderDocumentDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderDocumentDTO{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderDocumentDTO{}, err
	}
	data, err := decodePurchaseOrderPDFBase64(input.DataBase64)
	if err != nil {
		return PurchaseOrderDocumentDTO{}, err
	}
	filename := strings.TrimSpace(input.Filename)
	if len(data) == 0 {
		return PurchaseOrderDocumentDTO{}, fmt.Errorf("choose a PDF to attach")
	}
	if filename == "" || filename == "." || filename == "/" {
		filename = "customer-po.pdf"
	}
	var response apicontract.PurchaseOrderDocumentRow
	if err := client.Upload(
		"/v1/purchase-orders/"+strconv.FormatInt(input.PurchaseOrderID, 10)+"/document",
		"document", filename, data, &response); err != nil {
		return PurchaseOrderDocumentDTO{}, err
	}
	return mapPurchaseOrderDocumentDTO(response), nil
}

func (q *Quotation) GetPurchaseOrderDocumentState(id int64) (PurchaseOrderDocumentStateDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderDocumentStateDTO{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderDocumentStateDTO{}, err
	}
	var response apicontract.PurchaseOrderDocumentStateRow
	if err := client.Get(
		"/v1/purchase-orders/"+strconv.FormatInt(id, 10)+"/document", &response); err != nil {
		return PurchaseOrderDocumentStateDTO{}, err
	}
	state := PurchaseOrderDocumentStateDTO{
		Versions: make([]PurchaseOrderDocumentDTO, 0, len(response.Versions)),
	}
	if response.Document != nil {
		active := mapPurchaseOrderDocumentDTO(*response.Document)
		state.Document = &active
	}
	for _, document := range response.Versions {
		state.Versions = append(state.Versions, mapPurchaseOrderDocumentDTO(document))
	}
	return state, nil
}

func (q *Quotation) GetActivePurchaseOrderDocumentContent(id int64) (PurchaseOrderDocumentContentDTO, error) {
	return q.getPurchaseOrderDocumentContent(
		"/v1/purchase-orders/" + strconv.FormatInt(id, 10) + "/document/content")
}

func (q *Quotation) GetPurchaseOrderDocumentVersionContent(id int64, version int32) (PurchaseOrderDocumentContentDTO, error) {
	if version < 1 {
		return PurchaseOrderDocumentContentDTO{}, fmt.Errorf("document version must be positive")
	}
	return q.getPurchaseOrderDocumentContent(
		"/v1/purchase-orders/" + strconv.FormatInt(id, 10) + "/documents/" +
			strconv.FormatInt(int64(version), 10) + "/content")
}

func (q *Quotation) getPurchaseOrderDocumentContent(endpoint string) (PurchaseOrderDocumentContentDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderDocumentContentDTO{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderDocumentContentDTO{}, err
	}
	data, header, err := client.GetBytes(endpoint)
	if err != nil {
		return PurchaseOrderDocumentContentDTO{}, err
	}
	content := PurchaseOrderDocumentContentDTO{
		DataBase64:  base64.StdEncoding.EncodeToString(data),
		ContentType: header.Get("Content-Type"),
		Filename:    "customer-po.pdf",
		SHA256:      header.Get("X-Document-SHA256"),
	}
	if content.ContentType == "" {
		content.ContentType = "application/pdf"
	}
	if version, parseErr := strconv.ParseInt(header.Get("X-Document-Version"), 10, 32); parseErr == nil {
		content.Version = int32(version)
	}
	if _, params, parseErr := mime.ParseMediaType(header.Get("Content-Disposition")); parseErr == nil {
		if name := params["filename"]; name != "" {
			content.Filename = path.Base(strings.ReplaceAll(name, "\\", "/"))
		}
	}
	return content, nil
}

func (q *Quotation) RemovePurchaseOrderDocument(id int64, confirmed bool) (PurchaseOrderDocumentDTO, error) {
	if err := q.requireUser(q.ctx); err != nil {
		return PurchaseOrderDocumentDTO{}, err
	}
	client, err := api()
	if err != nil {
		return PurchaseOrderDocumentDTO{}, err
	}
	var response apicontract.PurchaseOrderDocumentRow
	if err := client.DeleteWithBody(
		"/v1/purchase-orders/"+strconv.FormatInt(id, 10)+"/document",
		apicontract.PurchaseOrderDocumentRemovalRequest{Confirmed: confirmed},
		&response); err != nil {
		return PurchaseOrderDocumentDTO{}, err
	}
	return mapPurchaseOrderDocumentDTO(response), nil
}

func decodePurchaseOrderPDFBase64(encoded string) ([]byte, error) {
	trimmed := strings.TrimSpace(encoded)
	if trimmed == "" {
		return nil, nil
	}
	if int64(len(trimmed)) > int64(base64.StdEncoding.EncodedLen(int(store.MaxPurchaseOrderDocumentBytes))) {
		return nil, fmt.Errorf("the customer PO PDF is larger than 20 MB")
	}
	decoded, err := base64.StdEncoding.DecodeString(trimmed)
	if err != nil {
		return nil, fmt.Errorf("the customer PO PDF content is not valid base64: %w", err)
	}
	if int64(len(decoded)) > store.MaxPurchaseOrderDocumentBytes {
		return nil, fmt.Errorf("the customer PO PDF is larger than 20 MB")
	}
	return decoded, nil
}

func mapPurchaseOrderDocumentDTO(row apicontract.PurchaseOrderDocumentRow) PurchaseOrderDocumentDTO {
	return PurchaseOrderDocumentDTO{
		ID:               row.ID,
		UUID:             row.UUID,
		PurchaseOrderID:  row.PurchaseOrderID,
		Version:          row.Version,
		SHA256:           row.SHA256,
		SizeBytes:        row.SizeBytes,
		ContentType:      row.ContentType,
		OriginalFilename: row.OriginalFilename,
		UploadedBy:       row.UploadedBy,
		UploadedAt:       row.UploadedAt,
		Active:           row.Active,
		ReplacedAt:       row.ReplacedAt,
		RemovedAt:        row.RemovedAt,
		RemovedBy:        row.RemovedBy,
	}
}

func mapPurchaseOrderReviewDTO(row apicontract.PurchaseOrderReviewRow) PurchaseOrderReviewDTO {
	review := PurchaseOrderReviewDTO{
		Order:            mapPurchaseOrderDTO(row.Order),
		DocumentState:    row.DocumentState,
		PastValidity:     row.PastValidity,
		ValidUntil:       row.ValidUntil,
		DaysPastValidity: row.DaysPastValidity,
		Source: PurchaseOrderSourceDTO{
			QuotationID:            row.Source.QuotationID,
			RevisionNumber:         row.Source.RevisionNumber,
			QuoteNumber:            row.Source.QuoteNumber,
			CustomerID:             row.Source.CustomerID,
			CustomerName:           row.Source.CustomerName,
			Currency:               row.Source.Currency,
			PaymentTerms:           row.Source.PaymentTerms,
			Incoterms:              row.Source.Incoterms,
			TaxZone:                row.Source.TaxZone,
			TaxType:                row.Source.TaxType,
			ServiceCategory:        row.Source.ServiceCategory,
			DiscountPercent:        row.Source.DiscountPercent,
			PrintedSubtotalMinor:   row.Source.PrintedSubtotalMinor,
			PrintedDiscountMinor:   row.Source.PrintedDiscountMinor,
			PrintedPpnMinor:        row.Source.PrintedPpnMinor,
			PrintedGrandTotalMinor: row.Source.PrintedGrandTotalMinor,
			Lines:                  make([]PurchaseOrderSourceLineDTO, 0, len(row.Source.Lines)),
		},
	}
	for _, line := range row.Source.Lines {
		review.Source.Lines = append(review.Source.Lines, PurchaseOrderSourceLineDTO{
			QuotationItemNo:   line.QuotationItemNo,
			QuotationSubNo:    line.QuotationSubNo,
			LineLabel:         line.LineLabel,
			Description:       line.Description,
			UoM:               line.UoM,
			QuantityScaled:    line.QuantityScaled,
			UnitPriceMinor:    line.UnitPriceMinor,
			DiscountEnabled:   line.DiscountEnabled,
			DiscountPercent:   line.DiscountPercent,
			ParentDescription: line.ParentDescription,
			DescriptionLines:  line.DescriptionLines,

			QuotedUnitPriceMinor: line.QuotedUnitPriceMinor,
		})
	}
	return review
}

func mapPurchaseOrderDraftLinkReviewDTO(row apicontract.PurchaseOrderDraftLinkReviewRow) PurchaseOrderDraftLinkReviewDTO {
	base := mapPurchaseOrderReviewDTO(apicontract.PurchaseOrderReviewRow{
		Order:            row.Order,
		Source:           row.Source,
		DocumentState:    row.DocumentState,
		PastValidity:     row.PastValidity,
		ValidUntil:       row.ValidUntil,
		DaysPastValidity: row.DaysPastValidity,
	})
	return PurchaseOrderDraftLinkReviewDTO{
		Order:             base.Order,
		Source:            base.Source,
		DocumentState:     base.DocumentState,
		DraftTax:          mapPurchaseOrderDraftTaxBasisDTO(row.DraftTax),
		SourceTax:         mapPurchaseOrderDraftTaxBasisDTO(row.SourceTax),
		TaxChoiceRequired: row.TaxChoiceRequired,
		PastValidity:      base.PastValidity,
		ValidUntil:        base.ValidUntil,
		DaysPastValidity:  base.DaysPastValidity,
	}
}

func mapPurchaseOrderDraftTaxBasisDTO(row apicontract.PurchaseOrderDraftTaxBasisRow) PurchaseOrderDraftTaxBasisDTO {
	return PurchaseOrderDraftTaxBasisDTO{
		TaxZone:         row.TaxZone,
		TaxType:         row.TaxType,
		ServiceCategory: row.ServiceCategory,
		TaxCategory:     row.TaxCategory,
		PpnBps:          row.PpnBps,
	}
}
