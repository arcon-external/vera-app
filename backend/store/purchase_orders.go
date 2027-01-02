package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
)

const (
	PurchaseOrderStateDraft = "draft"
	PurchaseOrderStateSaved = "saved"
)

const (
	PurchaseOrderSourceStateLive   = "live"
	PurchaseOrderSourceStateNever  = "never"
	PurchaseOrderSourceStateFormer = "former"
)

const QuantityScale int64 = 10000

const (
	PurchaseOrderLineKindQuotation = "quotation"
	PurchaseOrderLineKindExtra     = "extra"
)

const maxPaymentTermsLength = 500

const (
	maxParentDescriptionLength = 500
	maxDescriptionLines        = 50
	maxDescriptionLineLength   = 500
)

var (
	ErrPurchaseOrderNotFound                 = errors.New("purchase order not found")
	ErrQuotationExpired                      = errors.New("this quotation has passed its validity date")
	ErrPurchaseOrderLegacyHeaderDiscount     = errors.New("this quotation revision carries a legacy whole-order discount; reissue it with row-only discounts")
	ErrPurchaseOrderNotDraft                 = errors.New("purchase order is not a draft")
	ErrPurchaseOrderSourceNotFound           = errors.New("purchase order source quotation or revision not found")
	ErrPurchaseOrderSourceIncomplete         = errors.New("purchase order source revision is incomplete")
	ErrPurchaseOrderSourceOutOfRange         = errors.New("purchase order source amount is outside the supported amount range")
	ErrPurchaseOrderBadReference             = errors.New("purchase order line references an unknown quotation item")
	ErrPurchaseOrderLineKindInvalid          = errors.New("purchase order line kind is invalid")
	ErrPurchaseOrderInvalid                  = errors.New("purchase order draft is invalid")
	ErrPurchaseOrderIncomplete               = errors.New("purchase order is not ready to be saved")
	ErrPurchaseOrderNumberTaken              = errors.New("this customer already has a purchase order with that number")
	ErrPurchaseOrderUnresolvedDifference     = errors.New("purchase order differences are unresolved")
	ErrPurchaseOrderPDFConfirmationRequired  = errors.New("confirm saving the purchase order without its customer PDF")
	ErrPurchaseOrderSourceCurrencyMismatch   = errors.New("purchase order currency does not match its source revision")
	ErrPurchaseOrderSourceMismatch           = errors.New("purchase order source does not match the record")
	ErrPurchaseOrderSourceMissing            = errors.New("purchase order has no live source quotation; link a quotation before this action")
	ErrPurchaseOrderBusinessCategoryRequired = errors.New("a business category is required to save a purchase order")
	ErrPurchaseOrderFreeLineRetired          = errors.New("a purchase order line must name a quotation item; add an extra line for a pass-through charge")
	ErrPurchaseOrderDiscountForbidden        = errors.New("purchase order discounts are retired; the quotation's price is the price")
)

type PurchaseOrderDecision struct {
	Key    string
	Choice string
}

type QuotationExpiredError struct {
	ValidUntil       time.Time
	DaysPastValidity int
	QuotationID      int64
	RevisionNumber   int16
}

func (e *QuotationExpiredError) Error() string { return ErrQuotationExpired.Error() }
func (e *QuotationExpiredError) Unwrap() error { return ErrQuotationExpired }

type lateValidityState struct {
	AcceptedAt   *time.Time
	AcceptedBy   *int64
	DaysPast     *int
	Note         string
	ReceivedDate *time.Time
	ValidUntil   *time.Time
}

type PurchaseOrderItem struct {
	QuotationItemNo         *int
	QuotationSubNo          *int
	ID                      int64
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
	LineKind                string
	ClientKey               string
	GroupKey                string
	ParentDescription       string
	DescriptionLines        []string
	QuotedUnitPriceMinor    *int64
	RemainingQuantityScaled *int64
	hasAllocation           bool
	AggregateGroupID        int64
	AggregateGroupIndex     int
	quotedUnitPriceMinor    int64
}

type PurchaseOrder struct {
	UUID                     string
	OrgID                    string
	QuoteNumber              string
	State                    string
	CustomerName             string
	BillingAddress           string
	DeliveryAddress          string
	ShipToCode               string
	ContactEmail             string
	ContactPhone             string
	PONumber                 string
	Incoterms                string
	Currency                 string
	TaxZone                  string
	TaxType                  string
	ServiceCategory          string
	TaxCategory              string
	AdjustmentReason         string
	Items                    []PurchaseOrderItem
	PrintedSubtotalMinor     int64
	PrintedDiscountMinor     int64
	PrintedPpnMinor          int64
	PrintedGrandTotalMinor   int64
	SubtotalMinor            int64
	DiscountMinor            int64
	PpnMinor                 int64
	GrandTotalMinor          int64
	AdjustmentMinor          int64
	ID                       int64
	QuotationID              int64
	SourceRevision           int16
	CustomerID               int64
	PaymentTerms             string
	CreatedBy                int64
	UpdatedBy                int64
	DiscountPercent          int16
	PpnBps                   int16
	PODate                   *time.Time
	RequestedDeliveryDate    *time.Time
	ReceivedDate             time.Time
	CreatedAt                time.Time
	UpdatedAt                time.Time
	Version                  int64
	SourceMissing            bool
	SourceState              string
	PrintedTotalsKnown       bool
	SavedAt                  *time.Time
	SavedBy                  *int64
	PDFAbsentConfirmed       bool
	ConfirmationNumber       *string
	ConfirmationSequence     *int64
	ConfirmationYear         *int16
	ConfirmationCustomerCode *int16
	ConfirmationAssignedAt   *time.Time
	ConfirmationAssignedBy   *int64
	ConfirmationWarn         bool
	ConfirmationRequested    bool

	LateValidityAcceptedAt   *time.Time
	LateValidityAcceptedBy   *int64
	LateValidityDaysPast     *int
	LateValidityNote         string
	LateValidityReceivedDate *time.Time
	LateValidityValidUntil   *time.Time

	BusinessCategory string

	AggregateGroups []PurchaseOrderAggregateGroup
}

type PurchaseOrderReview struct {
	Order            PurchaseOrder
	Source           PurchaseOrderSource
	DocumentState    string
	PastValidity     bool
	ValidUntil       *time.Time
	DaysPastValidity int
}

const (
	PurchaseOrderDocumentNone     = "none"
	PurchaseOrderDocumentAttached = "attached"
)

type PurchaseOrderFinalize struct {
	PurchaseOrderUpdate
	Decisions                []PurchaseOrderDecision
	AcknowledgedMissing      []string
	AcknowledgedExtra        []int
	DocumentConfirmed        bool
	AssignConfirmationNumber bool
}

type PurchaseOrderCreate struct {
	ReceivedDate       *time.Time
	Items              []PurchaseOrderCreateItem
	QuotationID        int64
	RevisionNumber     int16
	BusinessCategory   string
	CreatedBy          int64
	AcceptPastValidity bool
	LateValidityNote   string
}

type PurchaseOrderCreateItem struct {
	QuotationItemNo int
	QuotationSubNo  *int
}

type PurchaseOrderBlankCreate struct {
	ReceivedDate     *time.Time
	TaxZone          string
	TaxType          string
	ServiceCategory  string
	TaxCategory      string
	BusinessCategory string
	CreatedBy        int64
}

type PurchaseOrderUpdate struct {
	ID                    int64
	BillingAddress        string
	DeliveryAddress       string
	ShipToCode            string
	ContactEmail          string
	ContactPhone          string
	PONumber              string
	Incoterms             string
	AdjustmentReason      string
	ConfirmationRequested bool
	UpdatedBy             int64
	PaymentTerms          string
	PODate                *time.Time
	ReceivedDate          *time.Time
	RequestedDeliveryDate *time.Time
	Items                 []PurchaseOrderItem
	DiscountPercent       int16
	AdjustmentMinor       int64
	Currency              string
	TaxZone               string
	TaxType               string
	ServiceCategory       string
	TaxCategory           string
	BusinessCategory      string
	ExpectedVersion       int64
	Overwrite             bool
	AggregateGroups       []PurchaseOrderAggregateGroupInput
	AcceptPastValidity    bool
	LateValidityNote      string
}

type purchaseOrderQuerier interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
	Query(context.Context, string, ...any) (pgx.Rows, error)
	QueryRow(context.Context, string, ...any) pgx.Row
}

func (s *Store) CreatePurchaseOrderDraft(ctx context.Context, input PurchaseOrderCreate) (PurchaseOrder, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if input.QuotationID < 1 {
		return PurchaseOrder{}, fmt.Errorf("%w: quotation id is required", ErrPurchaseOrderInvalid)
	}
	if input.RevisionNumber < 0 {
		return PurchaseOrder{}, fmt.Errorf("%w: revision must not be negative", ErrPurchaseOrderInvalid)
	}
	category, err := NormalizePurchaseOrderBusinessCategory(input.BusinessCategory)
	if err != nil {
		return PurchaseOrder{}, err
	}
	input.BusinessCategory = category
	pool, err := s.poolOrError()
	if err != nil {
		return PurchaseOrder{}, err
	}
	schema := s.configSchema()

	tx, err := pool.Begin(ctx)
	if err != nil {
		return PurchaseOrder{}, fmt.Errorf("begin purchase order transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if err := lockQuotationForAllocation(ctx, tx, schema, org.ID, input.QuotationID); err != nil {
		return PurchaseOrder{}, err
	}

	source, err := loadPurchaseOrderSourceDetail(ctx, tx, schema, org.ID, input.QuotationID, input.RevisionNumber)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if source.DiscountPercent > 0 {
		return PurchaseOrder{}, ErrPurchaseOrderLegacyHeaderDiscount
	}
	received := normalizeDate(input.ReceivedDate)
	if received.IsZero() {
		received = companyToday(time.Now())
	}

	availability, err := getQuotationAvailability(
		ctx, tx, schema, org.ID, input.QuotationID, input.RevisionNumber)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if availability.Closed {
		return PurchaseOrder{}, ErrQuotationClosed
	}
	lateState, err := resolveLateValidity(
		lateValidityState{}, received, availability, input.CreatedBy,
		input.AcceptPastValidity, input.LateValidityNote, time.Now())
	if err != nil {
		return PurchaseOrder{}, err
	}

	byLeaf := make(map[string]PurchaseOrderSourceLine, len(source.Lines))
	for _, line := range source.Lines {
		byLeaf[allocationSourceKey(line.QuotationItemNo, line.QuotationSubNo)] = line
	}
	selected := make([]PurchaseOrderSourceLine, 0, len(source.Lines))
	selectedQuantities := make([]int64, 0, len(source.Lines))
	if len(input.Items) == 0 {
		if availability.AllBought {
			for _, line := range source.Lines {
				selected = append(selected, line)
				selectedQuantities = append(selectedQuantities, line.QuantityScaled)
			}
		} else {
			for _, line := range source.Lines {
				leaf, ok := availabilityLeaf(availability, line.QuotationItemNo, line.QuotationSubNo)
				if !ok || leaf.RemainingQuantityScaled <= 0 {
					continue
				}
				selected = append(selected, line)
				selectedQuantities = append(selectedQuantities, leaf.RemainingQuantityScaled)
			}
		}
	} else {
		seen := make(map[string]bool, len(input.Items))
		for _, pick := range input.Items {
			key := allocationSourceKey(pick.QuotationItemNo, pick.QuotationSubNo)
			line, ok := byLeaf[key]
			if !ok {
				return PurchaseOrder{}, fmt.Errorf(
					"%w: quotation item %s is not a line of revision %d",
					ErrPurchaseOrderInvalid, key, input.RevisionNumber)
			}
			if seen[key] {
				return PurchaseOrder{}, fmt.Errorf(
					"%w: quotation item %s is selected twice; one leaf may appear once",
					ErrPurchaseOrderInvalid, key)
			}
			seen[key] = true
			qty := line.QuantityScaled
			if leaf, ok := availabilityLeaf(availability, pick.QuotationItemNo, pick.QuotationSubNo); ok && leaf.RemainingQuantityScaled > 0 {
				qty = leaf.RemainingQuantityScaled
			}
			selected = append(selected, line)
			selectedQuantities = append(selectedQuantities, qty)
		}
	}
	if len(selected) == 0 {
		return PurchaseOrder{}, ErrPurchaseOrderSourceIncomplete
	}

	source.Lines = selected
	ppnBps, err := PurchaseOrderPPNBps(
		source.TaxZone, source.TaxType, source.ServiceCategory, source.TaxCategory)
	if err != nil {
		return PurchaseOrder{}, err
	}
	items := make([]PurchaseOrderItem, len(selected))
	for index, line := range selected {
		items[index] = line.PurchaseOrderItem()
		items[index].QuantityScaled = selectedQuantities[index]
	}
	items, calculation, err := calculatePurchaseOrderLines(items, source.DiscountPercent, 0, "", ppnBps)
	if err != nil {
		return PurchaseOrder{}, err
	}

	lateAcceptedAt, lateAcceptedBy, lateDaysPast, lateNote, lateReceived, lateValidUntil :=
		lateValiditySQLArgs(lateState)
	var id int64
	var uuid string
	err = tx.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_orders (
			org_id, quotation_id, source_revision, state, customer_id,
			customer_name, billing_address, delivery_address, ship_to_code,
			contact_email, contact_phone, po_number, po_date, received_date,
			requested_delivery_date, payment_terms, incoterms, currency,
			tax_zone, tax_category, discount_percent, subtotal_minor,
			discount_minor, ppn_bps, ppn_minor, adjustment_minor,
			adjustment_reason, grand_total_minor, printed_subtotal_minor,
			printed_discount_minor, printed_ppn_minor, printed_grand_total_minor,
			created_by, updated_by, tax_type, service_category, business_category,
			late_validity_accepted_at, late_validity_accepted_by,
			late_validity_days_past, late_validity_note,
			late_validity_received_date, late_validity_valid_until
		) VALUES (
			$1,$2,$3,$4,$5,$6,$7,$8,'','','',NULL,NULL,$9,NULL,
			$10,$11,$12,$13,$14,
			$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,
			$27,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36)
		RETURNING id, uuid::text`, schema),
		org.ID, input.QuotationID, input.RevisionNumber, PurchaseOrderStateDraft,
		source.CustomerID, source.CustomerName, source.BillingAddress,
		source.BillingAddress, received, source.PaymentTerms,
		source.Incoterms, source.Currency, source.TaxZone, source.TaxCategory,
		0, calculation.SubtotalMinor,
		calculation.DiscountMinor, calculation.PpnBps, calculation.PpnMinor,
		calculation.AdjustmentMinor, calculation.AdjustmentReason,
		calculation.GrandTotalMinor, source.PrintedSubtotalMinor,
		source.PrintedDiscountMinor, source.PrintedPpnMinor,
		source.PrintedGrandTotalMinor, input.CreatedBy,
		source.TaxType, source.ServiceCategory, input.BusinessCategory,
		lateAcceptedAt, lateAcceptedBy, lateDaysPast, lateNote,
		lateReceived, lateValidUntil,
	).Scan(&id, &uuid)
	if err != nil {
		if isMissingQuotationConflict(err) {
			return PurchaseOrder{}, ErrPurchaseOrderSourceNotFound
		}
		return PurchaseOrder{}, fmt.Errorf("insert purchase order: %w", err)
	}

	kept, _, err := replacePurchaseOrderItems(ctx, tx, schema, org.ID, id, items)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := replacePurchaseOrderAllocations(ctx, tx, schema, org.ID, id, source, kept, false); err != nil {
		return PurchaseOrder{}, err
	}
	sessionID, err := createReconciliationSessionTx(ctx, tx, schema, org.ID, id,
		source.QuotationID, source.RevisionNumber, source.RevisionID, 1,
		input.CreatedBy, 1)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := seedReconciliationLineIdentitiesTx(ctx, tx, schema, org.ID, sessionID, kept); err != nil {
		return PurchaseOrder{}, err
	}
	adopted := reconciliationTaxTriple(source.TaxZone, source.TaxType, source.ServiceCategory, source.TaxCategory)
	if err := seedLinkTaxBasisItemTx(ctx, tx, schema, org.ID, sessionID, id,
		adopted, adopted, POReconciliationResolutionUsedQuote, input.CreatedBy); err != nil {
		return PurchaseOrder{}, err
	}

	created, err := getPurchaseOrder(ctx, tx, schema, org.ID, id)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return PurchaseOrder{}, fmt.Errorf("commit purchase order draft: %w", err)
	}
	return created, nil
}

func (s *Store) CreatePurchaseOrderBlankDraft(ctx context.Context, input PurchaseOrderBlankCreate) (PurchaseOrder, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if input.CreatedBy < 1 {
		return PurchaseOrder{}, fmt.Errorf("%w: the creator is required", ErrPurchaseOrderInvalid)
	}
	category, err := NormalizePurchaseOrderBusinessCategory(input.BusinessCategory)
	if err != nil {
		return PurchaseOrder{}, err
	}
	input.BusinessCategory = category
	pool, err := s.poolOrError()
	if err != nil {
		return PurchaseOrder{}, err
	}
	schema := s.configSchema()

	profile, err := s.GetCompanyProfile(ctx)
	if err != nil {
		return PurchaseOrder{}, err
	}
	basis, err := resolveBlankPurchaseOrderBasis(profile.Currency, input)
	if err != nil {
		return PurchaseOrder{}, err
	}

	received := normalizeDate(input.ReceivedDate)
	if received.IsZero() {
		received = companyToday(time.Now())
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return PurchaseOrder{}, fmt.Errorf("begin blank purchase order transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var id int64
	var uuid string
	err = tx.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_orders (
			org_id, quotation_id, source_revision, state, customer_id,
			customer_name, billing_address, delivery_address, ship_to_code,
			contact_email, contact_phone, po_number, po_date, received_date,
			requested_delivery_date, payment_terms, incoterms, currency,
			tax_zone, tax_category, discount_percent, subtotal_minor,
			discount_minor, ppn_bps, ppn_minor, adjustment_minor,
			adjustment_reason, grand_total_minor, printed_subtotal_minor,
			printed_discount_minor, printed_ppn_minor, printed_grand_total_minor,
			created_by, updated_by, tax_type, service_category, business_category
		) VALUES (
			$1,NULL,NULL,$2,NULL,
			'','','','','','',NULL,NULL,$3,
			NULL,'','',$4,
			$5,$10,0,0,
			0,$6,0,0,
			'',0,0,0,0,0,
			$7,$7,$8,$9,$11)
		RETURNING id, uuid::text`, schema),
		org.ID, PurchaseOrderStateDraft, received, basis.Currency,
		basis.TaxZone, basis.PpnBps, input.CreatedBy,
		basis.TaxType, basis.ServiceCategory, basis.TaxCategory,
		input.BusinessCategory,
	).Scan(&id, &uuid)
	if err != nil {
		return PurchaseOrder{}, fmt.Errorf("insert blank purchase order: %w", err)
	}

	if _, _, err := replacePurchaseOrderItems(ctx, tx, schema, org.ID, id, nil); err != nil {
		return PurchaseOrder{}, err
	}

	created, err := getPurchaseOrder(ctx, tx, schema, org.ID, id)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return PurchaseOrder{}, fmt.Errorf("commit blank purchase order draft: %w", err)
	}
	return created, nil
}

type purchaseOrderBasis struct {
	Currency        string
	TaxZone         string
	TaxType         string
	ServiceCategory string
	TaxCategory     string
	PpnBps          int16
}

func resolveBlankPurchaseOrderBasis(companyCurrency string, input PurchaseOrderBlankCreate) (purchaseOrderBasis, error) {
	currencyCode, err := checkDraftCurrency(companyCurrency)
	if err != nil {
		return purchaseOrderBasis{}, err
	}
	zone := strings.TrimSpace(input.TaxZone)
	taxType := strings.TrimSpace(input.TaxType)
	serviceCategory := strings.TrimSpace(input.ServiceCategory)
	legacyCategory := strings.TrimSpace(input.TaxCategory)
	if zone == "" && taxType == "" && serviceCategory == "" && legacyCategory == "" {
		zone, taxType = "FTZ", "Goods"
	}
	if zone == "" {
		zone = "FTZ"
	}
	ppnBps, err := PurchaseOrderPPNBps(zone, taxType, serviceCategory, legacyCategory)
	if err != nil {
		return purchaseOrderBasis{}, err
	}
	return purchaseOrderBasis{
		Currency:        currencyCode,
		TaxZone:         zone,
		TaxType:         taxType,
		ServiceCategory: serviceCategory,
		TaxCategory:     legacyCategory,
		PpnBps:          ppnBps,
	}, nil
}

func keepsFormerLegacyPopulation(lock purchaseOrderWriteLock, input PurchaseOrderUpdate) bool {
	if lock.SourceState != PurchaseOrderSourceStateFormer || strings.TrimSpace(lock.TaxType) != "" {
		return false
	}
	if strings.TrimSpace(input.TaxType) != "" {
		return false
	}
	if input.Currency != "" && !strings.EqualFold(strings.TrimSpace(input.Currency), lock.Currency) {
		return false
	}
	if input.TaxZone != "" && strings.TrimSpace(input.TaxZone) != lock.TaxZone {
		return false
	}
	if legacyCategory := strings.TrimSpace(input.TaxCategory); legacyCategory != "" &&
		legacyCategory != lock.TaxCategory {
		return false
	}
	return true
}

func sameFormerCommercialBasis(lock purchaseOrderWriteLock, submitted purchaseOrderBasis) bool {
	zone := strings.TrimSpace(lock.TaxZone)
	if zone == "" {
		zone = "FTZ"
	}
	taxType := strings.TrimSpace(lock.TaxType)
	serviceCategory := strings.TrimSpace(lock.ServiceCategory)
	if taxType == "" {
		derivedType, derivedService, ok := legacyBasisFor(lock.TaxCategory)
		if !ok {
			return false
		}
		taxType = derivedType
		if serviceCategory == "" {
			serviceCategory = derivedService
		}
	}
	return zone == strings.TrimSpace(submitted.TaxZone) &&
		taxType == strings.TrimSpace(submitted.TaxType) &&
		serviceCategory == strings.TrimSpace(submitted.ServiceCategory) &&
		strings.TrimSpace(lock.TaxCategory) == strings.TrimSpace(submitted.TaxCategory)
}

func resolvePurchaseOrderUpdateBasis(lock purchaseOrderWriteLock, input PurchaseOrderUpdate) (purchaseOrderBasis, error) {
	if lock.SourceState == PurchaseOrderSourceStateLive || keepsFormerLegacyPopulation(lock, input) {
		if input.Currency != "" && !strings.EqualFold(strings.TrimSpace(input.Currency), lock.Currency) {
			return purchaseOrderBasis{}, fmt.Errorf(
				"%w: the currency is fixed while a source is linked", ErrPurchaseOrderInvalid)
		}
		if input.TaxZone != "" && strings.TrimSpace(input.TaxZone) != lock.TaxZone {
			return purchaseOrderBasis{}, fmt.Errorf(
				"%w: the tax zone is fixed while a source is linked", ErrPurchaseOrderInvalid)
		}
		legacyCategory := strings.TrimSpace(input.TaxCategory)
		if legacyCategory != "" && legacyCategory != lock.TaxCategory {
			return purchaseOrderBasis{}, fmt.Errorf(
				"%w: the tax category is fixed while a source is linked", ErrPurchaseOrderInvalid)
		}

		basis := basisFromLock(lock)
		submittedType := strings.TrimSpace(input.TaxType)
		submittedService := strings.TrimSpace(input.ServiceCategory)
		if lock.TaxType == "" {
			expectedType, expectedService, ok := legacyBasisFor(lock.TaxCategory)
			if !ok {
				if submittedType != "" || submittedService != "" {
					return purchaseOrderBasis{}, fmt.Errorf(
						"%w: the tax type is fixed while a source is linked", ErrPurchaseOrderInvalid)
				}
			} else {
				if submittedType != "" && submittedType != expectedType {
					return purchaseOrderBasis{}, fmt.Errorf(
						"%w: the tax type is fixed while a source is linked", ErrPurchaseOrderInvalid)
				}
				if submittedService != "" && submittedService != expectedService {
					return purchaseOrderBasis{}, fmt.Errorf(
						"%w: the service category is fixed while a source is linked", ErrPurchaseOrderInvalid)
				}
				basis.TaxType = expectedType
				if lock.ServiceCategory == "" {
					basis.ServiceCategory = expectedService
				}
			}
		} else {
			if submittedType != "" && submittedType != lock.TaxType {
				return purchaseOrderBasis{}, fmt.Errorf(
					"%w: the tax type is fixed while a source is linked", ErrPurchaseOrderInvalid)
			}
			if lock.ServiceCategory != "" {
				if submittedService != "" && submittedService != lock.ServiceCategory {
					return purchaseOrderBasis{}, fmt.Errorf(
						"%w: the service category is fixed while a source is linked", ErrPurchaseOrderInvalid)
				}
			} else if submittedService != "" {
				if lock.TaxType == "Goods" {
					return purchaseOrderBasis{}, fmt.Errorf(
						"%w: the service category is fixed while a source is linked", ErrPurchaseOrderInvalid)
				}
				basis.ServiceCategory = submittedService
			}
		}
		if lock.ServiceCategory != "" && submittedService != "" &&
			submittedService != lock.ServiceCategory {
			return purchaseOrderBasis{}, fmt.Errorf(
				"%w: the service category is fixed while a source is linked", ErrPurchaseOrderInvalid)
		}
		if _, err := PurchaseOrderPPNBps(
			basis.TaxZone, basis.TaxType, basis.ServiceCategory, basis.TaxCategory); err != nil {
			return purchaseOrderBasis{}, err
		}
		basis.PpnBps = lock.PpnBps
		return basis, nil
	}

	currencyCode := lock.Currency
	if strings.TrimSpace(input.Currency) != "" {
		validated, err := checkDraftCurrency(input.Currency)
		if err != nil {
			return purchaseOrderBasis{}, err
		}
		currencyCode = validated
	}
	zone := strings.TrimSpace(input.TaxZone)
	if zone == "" {
		zone = lock.TaxZone
	}
	if zone == "" {
		zone = "FTZ"
	}
	taxType := strings.TrimSpace(input.TaxType)
	if taxType == "" {
		taxType = lock.TaxType
	}
	serviceCategory := strings.TrimSpace(input.ServiceCategory)
	if serviceCategory == "" && taxType == "Services" {
		serviceCategory = lock.ServiceCategory
		if serviceCategory == "" {
			serviceCategory = "NonConstruction"
		}
	}
	if taxType == "Goods" {
		serviceCategory = ""
	}
	legacyCategory := strings.TrimSpace(input.TaxCategory)
	if legacyCategory == "" {
		legacyCategory = lock.TaxCategory
	}
	basis := purchaseOrderBasis{
		Currency:        currencyCode,
		TaxZone:         zone,
		TaxType:         taxType,
		ServiceCategory: serviceCategory,
		TaxCategory:     legacyCategory,
	}
	if lock.SourceState == PurchaseOrderSourceStateFormer && sameFormerCommercialBasis(lock, basis) {
		basis.PpnBps = lock.PpnBps
		return basis, nil
	}
	ppnBps, err := PurchaseOrderPPNBps(zone, taxType, serviceCategory, legacyCategory)
	if err != nil {
		return purchaseOrderBasis{}, err
	}
	basis.PpnBps = ppnBps
	return basis, nil
}

func legacyBasisFor(category string) (taxType, serviceCategory string, ok bool) {
	if strings.TrimSpace(category) == "" {
		return "Goods", "", true
	}
	return legacyPOToTaxType(strings.TrimSpace(category))
}

func (s *Store) GetPurchaseOrder(ctx context.Context, id int64) (PurchaseOrder, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrder{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return PurchaseOrder{}, err
	}
	return getPurchaseOrder(ctx, pool, s.configSchema(), org.ID, id)
}

func (s *Store) UpdatePurchaseOrderDraft(ctx context.Context, input PurchaseOrderUpdate) (PurchaseOrder, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if input.ID < 1 {
		return PurchaseOrder{}, ErrPurchaseOrderNotFound
	}
	if input.ExpectedVersion < 1 {
		return PurchaseOrder{}, ErrPurchaseOrderVersionRequired
	}
	input.PONumber = strings.TrimSpace(input.PONumber)
	input.PaymentTerms = strings.TrimSpace(input.PaymentTerms)
	category, err := NormalizePurchaseOrderBusinessCategory(input.BusinessCategory)
	if err != nil {
		return PurchaseOrder{}, err
	}
	input.BusinessCategory = category
	if err := validatePurchaseOrderUpdateInput(input); err != nil {
		return PurchaseOrder{}, err
	}
	if err := validatePurchaseOrderAggregatePlacement(input.AggregateGroups, input.Items); err != nil {
		return PurchaseOrder{}, err
	}

	pool, err := s.poolOrError()
	if err != nil {
		return PurchaseOrder{}, err
	}
	schema := s.configSchema()

	tx, err := pool.Begin(ctx)
	if err != nil {
		return PurchaseOrder{}, fmt.Errorf("begin purchase order transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	peekedQuotationID, err := peekPurchaseOrderQuotationID(ctx, tx, schema, org.ID, input.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := lockQuotationForAllocation(ctx, tx, schema, org.ID, peekedQuotationID); err != nil {
		return PurchaseOrder{}, err
	}
	lock, err := lockPurchaseOrderWrite(ctx, tx, schema, org.ID, input.ID,
		input.ExpectedVersion, PurchaseOrderStateDraft)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if lock.LiveQuotationID != peekedQuotationID {
		return PurchaseOrder{}, ErrPurchaseOrderVersionConflict
	}
	if err := refuseLegacyAggregateOverwrite(
		ctx, tx, schema, org.ID, input.ID, input.AggregateGroups); err != nil {
		return PurchaseOrder{}, err
	}
	if err := s.enforceStrictPurchaseOrderSave(ctx, tx, org.ID, input.ID, input); err != nil {
		return PurchaseOrder{}, err
	}
	lateState := lateValidityStateFromLock(lock)
	if lock.SourceState == PurchaseOrderSourceStateLive {
		availability, err := getQuotationAvailability(
			ctx, tx, schema, org.ID, lock.QuotationID, lock.SourceRevision)
		if err != nil {
			return PurchaseOrder{}, err
		}
		effectiveReceived := normalizeDate(&lock.ReceivedDate)
		if input.ReceivedDate != nil {
			effectiveReceived = normalizeDate(input.ReceivedDate)
		}
		lateState, err = resolveLateValidity(
			lateValidityStateFromLock(lock), effectiveReceived, availability,
			input.UpdatedBy, input.AcceptPastValidity, input.LateValidityNote, time.Now())
		if err != nil {
			return PurchaseOrder{}, err
		}
	} else {
		if _, err := normalizeLateValidityNote(input.LateValidityNote); err != nil {
			return PurchaseOrder{}, err
		}
	}
	basis, err := resolvePurchaseOrderUpdateBasis(lock, input)
	if err != nil {
		return PurchaseOrder{}, err
	}

	if input.Overwrite {
		stored, err := getPurchaseOrder(ctx, tx, schema, org.ID, input.ID)
		if err != nil {
			return PurchaseOrder{}, err
		}
		correctionID, err := insertPurchaseOrderCorrection(ctx, tx, schema, stored, org.ID,
			PurchaseOrderCorrectionKindDraftOverwrite, PurchaseOrderDraftOverwriteReason,
			input.UpdatedBy)
		if err != nil {
			return PurchaseOrder{}, err
		}
		if err := snapshotPurchaseOrderCorrectionAllocations(
			ctx, tx, schema, org.ID, correctionID, input.ID); err != nil {
			return PurchaseOrder{}, err
		}
	}

	if lock.SourceState == PurchaseOrderSourceStateLive {
		if err := validatePurchaseOrderReferences(ctx, tx, schema, org.ID,
			lock.QuotationID, lock.SourceRevision, input.Items); err != nil {
			return PurchaseOrder{}, err
		}
	}
	lines, calculation, err := calculatePurchaseOrderLines(
		input.Items, input.DiscountPercent, input.AdjustmentMinor,
		input.AdjustmentReason, basis.PpnBps)
	if err != nil {
		return PurchaseOrder{}, err
	}

	if err := updatePurchaseOrderEditable(ctx, tx, schema, org.ID, input, calculation, basis,
		&input.ConfirmationRequested, nil, lateState); err != nil {
		return PurchaseOrder{}, err
	}
	kept, removed, err := replacePurchaseOrderItems(ctx, tx, schema, org.ID, input.ID, lines)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := replacePurchaseOrderItemGroups(
		ctx, tx, schema, org.ID, input.ID, input.AggregateGroups, kept); err != nil {
		return PurchaseOrder{}, err
	}
	var source PurchaseOrderSource
	if lock.SourceState == PurchaseOrderSourceStateLive {
		source, err = loadPurchaseOrderSourceDetail(
			ctx, tx, schema, org.ID, lock.QuotationID, lock.SourceRevision)
		if err != nil {
			return PurchaseOrder{}, err
		}
	}
	if err := replacePurchaseOrderAllocations(
		ctx, tx, schema, org.ID, input.ID, source, kept, true); err != nil {
		return PurchaseOrder{}, err
	}
	if err := syncReconciliationLineStateTx(ctx, tx, schema, org.ID, input.ID, kept, removed, input.UpdatedBy); err != nil {
		return PurchaseOrder{}, err
	}
	if err := syncReconciliationVersionTx(ctx, tx, schema, org.ID, input.ID); err != nil {
		return PurchaseOrder{}, err
	}

	updated, err := getPurchaseOrder(ctx, tx, schema, org.ID, input.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := markStaleApprovalsTx(ctx, tx, schema, org.ID,
		ApprovalDocPurchaseOrder, updated.ID, HashPurchaseOrder(updated)); err != nil {
		return PurchaseOrder{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return PurchaseOrder{}, fmt.Errorf("commit purchase order draft: %w", err)
	}
	return updated, nil
}

func loadPurchaseOrderSource(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, quotationID int64, revision int16) (PurchaseOrderSource, error) {
	source := PurchaseOrderSource{QuotationID: quotationID, RevisionNumber: revision}
	var paymentTermDays int16
	var printedSubtotal, printedDiscount, printedPpn, printedGrand pgtype.Int8
	err := q.QueryRow(ctx, fmt.Sprintf(`
		SELECT q.quote_number, c.id, c.legal_name, r.id, r.recipient_address,
		       r.incoterm, r.payment_term_days, r.tax_zone, r.tax_category, r.currency,
		       r.tax_type, r.service_category, r.discount_percent,
		       t.marginalized_subtotal,
		       t.marginalized_discount,
		       t.ppn_amount,
		       t.customer_grand_total
		FROM %s.quotations q
		JOIN %s.customers c ON c.id = q.customer_id AND c.org_id = $3
		JOIN %s.quotation_revisions r
		  ON r.quotation_id = q.id AND r.revision_number = $2 AND r.org_id = $3
		LEFT JOIN %s.quotation_revision_totals t
		  ON t.revision_id = r.id AND t.org_id = $3
		WHERE q.id = $1 AND q.org_id = $3`, schema, schema, schema, schema),
		quotationID, revision, orgID).Scan(
		&source.QuoteNumber,
		&source.CustomerID,
		&source.CustomerName,
		&source.RevisionID,
		&source.BillingAddress,
		&source.Incoterms,
		&paymentTermDays,
		&source.TaxZone,
		&source.TaxCategory,
		&source.Currency,
		&source.TaxType,
		&source.ServiceCategory,
		&source.DiscountPercent,
		&printedSubtotal,
		&printedDiscount,
		&printedPpn,
		&printedGrand,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return PurchaseOrderSource{}, ErrPurchaseOrderSourceNotFound
	}
	if err != nil {
		return PurchaseOrderSource{}, fmt.Errorf("load purchase order source %d/%d: %w", quotationID, revision, err)
	}
	if !printedSubtotal.Valid || !printedDiscount.Valid || !printedPpn.Valid || !printedGrand.Valid {
		return PurchaseOrderSource{}, fmt.Errorf(
			"%w: revision %d has no printed totals to copy",
			ErrPurchaseOrderSourceIncomplete, revision)
	}
	source.PrintedSubtotalMinor = printedSubtotal.Int64
	source.PrintedDiscountMinor = printedDiscount.Int64
	source.PrintedPpnMinor = printedPpn.Int64
	source.PrintedGrandTotalMinor = printedGrand.Int64
	for _, printed := range []struct {
		name  string
		value int64
	}{
		{"subtotal", source.PrintedSubtotalMinor},
		{"discount", source.PrintedDiscountMinor},
		{"PPN", source.PrintedPpnMinor},
		{"grand total", source.PrintedGrandTotalMinor},
	} {
		if printed.value < 0 || printed.value > MaxExactMinor {
			return PurchaseOrderSource{}, fmt.Errorf(
				"%w: printed %s %d is outside 0..%d",
				ErrPurchaseOrderSourceOutOfRange, printed.name, printed.value, MaxExactMinor)
		}
	}
	source.PaymentTerms = quotationPaymentTerms(paymentTermDays)
	return source, nil
}

func quotationPaymentTerms(days int16) string {
	if days <= 0 {
		return ""
	}
	if days == 1 {
		return "1 day"
	}
	return fmt.Sprintf("%d days", days)
}

type purchaseOrderSourceSub struct {
	Description          string
	UoM                  string
	Quantity             int64
	UnitPriceMinor       int64
	QuotedUnitPriceMinor int64
	CostUnitMinor        int64
	SubNo                int
	DiscountPercent      int16
	DiscountEnabled      bool
	Details              []string
}

func loadPurchaseOrderSourceLines(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, revisionID int64) ([]PurchaseOrderSourceLine, error) {
	rows, err := q.Query(ctx, fmt.Sprintf(`
		SELECT id, item_no, description, qty, uom, list_unit_price, show_sub_prices,
		       discount_enabled, discount_percent, marginalized_unit_price, unit_price
		FROM %s.quotation_revision_items
		WHERE revision_id = $1 AND org_id = $2
		ORDER BY item_no`, schema), revisionID, orgID)
	if err != nil {
		return nil, fmt.Errorf("load purchase order source items: %w", err)
	}
	defer rows.Close()

	type sourceItem struct {
		Description           string
		UoM                   string
		ID                    int64
		ItemNo                int
		Quantity              int64
		UnitPriceMinor        int64
		MarginalizedUnitPrice int64
		CostUnitMinor         int64
		DiscountPercent       int16
		ShowSubPrices         bool
		DiscountEnabled       bool
	}
	var items []sourceItem
	for rows.Next() {
		var item sourceItem
		if err := rows.Scan(&item.ID, &item.ItemNo, &item.Description, &item.Quantity,
			&item.UoM, &item.UnitPriceMinor, &item.ShowSubPrices,
			&item.DiscountEnabled, &item.DiscountPercent,
			&item.MarginalizedUnitPrice, &item.CostUnitMinor); err != nil {
			return nil, fmt.Errorf("scan purchase order source item: %w", err)
		}
		if err := checkSourceUnitPrice(item.UnitPriceMinor); err != nil {
			return nil, fmt.Errorf("source item %d: %w", item.ItemNo, err)
		}
		if err := checkSourceUnitPrice(item.MarginalizedUnitPrice); err != nil {
			return nil, fmt.Errorf("source item %d discounted price: %w", item.ItemNo, err)
		}
		if err := checkSourceUnitPrice(item.CostUnitMinor); err != nil {
			return nil, fmt.Errorf("source item %d cost: %w", item.ItemNo, err)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate purchase order source items: %w", err)
	}

	subRows, err := q.Query(ctx, fmt.Sprintf(`
		SELECT s.revision_item_id, s.sub_no, s.description, s.qty, s.uom,
		       s.list_unit_price, s.discount_enabled, s.discount_percent,
		       s.unit_price, s.unit_cost
		FROM %s.quotation_revision_sub_items s
		JOIN %s.quotation_revision_items i ON i.id = s.revision_item_id AND i.org_id = s.org_id
		WHERE i.revision_id = $1 AND i.org_id = $2
		ORDER BY i.item_no, s.sub_no`, schema, schema), revisionID, orgID)
	if err != nil {
		return nil, fmt.Errorf("load purchase order source sub-items: %w", err)
	}
	defer subRows.Close()
	subs := map[int64][]purchaseOrderSourceSub{}
	for subRows.Next() {
		var itemID int64
		var sub purchaseOrderSourceSub
		if err := subRows.Scan(&itemID, &sub.SubNo, &sub.Description, &sub.Quantity,
			&sub.UoM, &sub.UnitPriceMinor, &sub.DiscountEnabled, &sub.DiscountPercent,
			&sub.QuotedUnitPriceMinor, &sub.CostUnitMinor); err != nil {
			return nil, fmt.Errorf("scan purchase order source sub-item: %w", err)
		}
		if err := checkSourceUnitPrice(sub.UnitPriceMinor); err != nil {
			return nil, fmt.Errorf("source sub-item %d: %w", sub.SubNo, err)
		}
		if err := checkSourceUnitPrice(sub.QuotedUnitPriceMinor); err != nil {
			return nil, fmt.Errorf("source sub-item %d discounted price: %w", sub.SubNo, err)
		}
		if err := checkSourceUnitPrice(sub.CostUnitMinor); err != nil {
			return nil, fmt.Errorf("source sub-item %d cost: %w", sub.SubNo, err)
		}
		subs[itemID] = append(subs[itemID], sub)
	}
	if err := subRows.Err(); err != nil {
		return nil, fmt.Errorf("iterate purchase order source sub-items: %w", err)
	}

	detailRows, err := q.Query(ctx, fmt.Sprintf(`
		SELECT i.item_no, s.sub_no, ss.description
		FROM %s.quotation_revision_sub_sub_items ss
		JOIN %s.quotation_revision_sub_items s ON s.id = ss.revision_sub_item_id AND s.org_id = ss.org_id
		JOIN %s.quotation_revision_items i ON i.id = s.revision_item_id AND i.org_id = s.org_id
		WHERE i.revision_id = $1 AND i.org_id = $2
		ORDER BY i.item_no, s.sub_no, ss.sub_sub_no`, schema, schema, schema), revisionID, orgID)
	if err != nil {
		return nil, fmt.Errorf("load purchase order source sub-sub items: %w", err)
	}
	defer detailRows.Close()
	details := map[[2]int][]string{}
	for detailRows.Next() {
		var itemNo, subNo int
		var description string
		if err := detailRows.Scan(&itemNo, &subNo, &description); err != nil {
			return nil, fmt.Errorf("scan purchase order source sub-sub item: %w", err)
		}
		key := [2]int{itemNo, subNo}
		details[key] = append(details[key], description)
	}
	if err := detailRows.Err(); err != nil {
		return nil, fmt.Errorf("iterate purchase order source sub-sub items: %w", err)
	}
	itemNoByID := make(map[int64]int, len(items))
	for _, item := range items {
		itemNoByID[item.ID] = item.ItemNo
	}
	for itemID, itemSubs := range subs {
		itemNo := itemNoByID[itemID]
		for index := range itemSubs {
			itemSubs[index].Details = details[[2]int{itemNo, itemSubs[index].SubNo}]
		}
		subs[itemID] = itemSubs
	}

	lines := make([]PurchaseOrderSourceLine, 0, len(items))
	for _, item := range items {
		if item.ShowSubPrices && len(subs[item.ID]) > 0 {
			for _, sub := range subs[item.ID] {
				quantity, err := scaledQuantity(sub.Quantity)
				if err != nil {
					return nil, err
				}
				subNo := sub.SubNo
				parentDescription, _ := splitPurchaseOrderDescription(item.Description)
				lines = append(lines, PurchaseOrderSourceLine{
					QuotationItemNo:      item.ItemNo,
					QuotationSubNo:       &subNo,
					Description:          sub.Description,
					QuantityScaled:       quantity,
					UoM:                  sub.UoM,
					UnitPriceMinor:       sub.QuotedUnitPriceMinor,
					QuotedUnitPriceMinor: sub.QuotedUnitPriceMinor,
					ParentDescription:    parentDescription,
					GroupKey:             fmt.Sprintf("q:%d", item.ItemNo),
					DescriptionLines:     append([]string(nil), sub.Details...),
					costUnitMinor:        sub.CostUnitMinor,
				})
			}
			continue
		}
		quantity, err := scaledQuantity(item.Quantity)
		if err != nil {
			return nil, err
		}
		description, descriptionLines := splitPurchaseOrderDescription(item.Description)
		lines = append(lines, PurchaseOrderSourceLine{
			QuotationItemNo:      item.ItemNo,
			Description:          description,
			QuantityScaled:       quantity,
			UoM:                  item.UoM,
			UnitPriceMinor:       item.MarginalizedUnitPrice,
			QuotedUnitPriceMinor: item.MarginalizedUnitPrice,
			DescriptionLines:     descriptionLines,
			costUnitMinor:        item.CostUnitMinor,
		})
	}
	return lines, nil
}

func loadPurchaseOrderSourceDetail(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, quotationID int64, revision int16) (PurchaseOrderSource, error) {
	source, err := loadPurchaseOrderSource(ctx, q, schema, orgID, quotationID, revision)
	if err != nil {
		return PurchaseOrderSource{}, err
	}
	source.Lines, err = loadPurchaseOrderSourceLines(ctx, q, schema, orgID, source.RevisionID)
	if err != nil {
		return PurchaseOrderSource{}, err
	}
	return source, nil
}

func (line PurchaseOrderSourceLine) PurchaseOrderItem() PurchaseOrderItem {
	itemNo := line.QuotationItemNo
	item := PurchaseOrderItem{
		QuotationItemNo:   &itemNo,
		LineKind:          PurchaseOrderLineKindQuotation,
		Description:       line.Description,
		QuantityScaled:    line.QuantityScaled,
		UoM:               line.UoM,
		UnitPriceMinor:    line.UnitPriceMinor,
		DiscountEnabled:   line.DiscountEnabled,
		DiscountPercent:   line.DiscountPercent,
		GroupKey:          line.GroupKey,
		ParentDescription: line.ParentDescription,
		DescriptionLines:  append([]string(nil), line.DescriptionLines...),
	}
	if line.QuotationSubNo != nil {
		subNo := *line.QuotationSubNo
		item.QuotationSubNo = &subNo
	}
	return item
}

func scaledQuantity(quantity int64) (int64, error) {
	if quantity <= 0 {
		return 0, fmt.Errorf("%w: source quantity must be positive", ErrPurchaseOrderInvalid)
	}
	if quantity > MaxExactMinor/QuantityScale {
		return 0, fmt.Errorf(
			"%w: source quantity %d exceeds the supported amount range",
			ErrPurchaseOrderSourceOutOfRange, quantity)
	}
	return quantity * QuantityScale, nil
}

func checkSourceUnitPrice(value int64) error {
	if value < 0 || value > MaxExactMinor {
		return fmt.Errorf(
			"%w: source unit price %d is outside 0..%d",
			ErrPurchaseOrderSourceOutOfRange, value, MaxExactMinor)
	}
	return nil
}

func validatePurchaseOrderReferences(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, quotationID int64, revision int16, items []PurchaseOrderItem) error {
	rows, err := q.Query(ctx, fmt.Sprintf(`
		SELECT ri.item_no, 0 AS sub_no
		FROM %s.quotation_revision_items ri
		JOIN %s.quotation_revisions r ON r.id = ri.revision_id AND r.org_id = ri.org_id
		JOIN %s.quotations q ON q.id = r.quotation_id AND q.org_id = r.org_id
		WHERE r.quotation_id = $1 AND r.revision_number = $2 AND q.org_id = $3 AND ri.org_id = $3
		UNION ALL
		SELECT ri.item_no, s.sub_no
		FROM %s.quotation_revision_sub_items s
		JOIN %s.quotation_revision_items ri ON ri.id = s.revision_item_id AND ri.org_id = s.org_id
		JOIN %s.quotation_revisions r ON r.id = ri.revision_id AND r.org_id = ri.org_id
		JOIN %s.quotations q ON q.id = r.quotation_id AND q.org_id = r.org_id
		WHERE r.quotation_id = $1 AND r.revision_number = $2 AND q.org_id = $3 AND s.org_id = $3`,
		schema, schema, schema, schema, schema, schema, schema),
		quotationID, revision, orgID)
	if err != nil {
		return fmt.Errorf("load purchase order source references: %w", err)
	}
	defer rows.Close()
	known := map[int]map[int]bool{}
	for rows.Next() {
		var itemNo, subNo int
		if err := rows.Scan(&itemNo, &subNo); err != nil {
			return fmt.Errorf("scan purchase order source reference: %w", err)
		}
		if known[itemNo] == nil {
			known[itemNo] = map[int]bool{}
		}
		known[itemNo][subNo] = true
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate purchase order source references: %w", err)
	}

	for index, item := range items {
		if item.QuotationItemNo == nil {
			continue
		}
		subs := known[*item.QuotationItemNo]
		if subs == nil {
			return fmt.Errorf("%w: line %d names item %d", ErrPurchaseOrderBadReference, index+1, *item.QuotationItemNo)
		}
		if item.QuotationSubNo == nil {
			if !subs[0] {
				return fmt.Errorf("%w: line %d names item %d, which is not a line of the revision",
					ErrPurchaseOrderBadReference, index+1, *item.QuotationItemNo)
			}
			continue
		}
		if !subs[*item.QuotationSubNo] {
			return fmt.Errorf("%w: line %d names item %d sub-item %d",
				ErrPurchaseOrderBadReference, index+1, *item.QuotationItemNo, *item.QuotationSubNo)
		}
	}
	return nil
}

func normalizePurchaseOrderLineKind(kind string) (string, error) {
	switch kind {
	case "", PurchaseOrderLineKindQuotation:
		return PurchaseOrderLineKindQuotation, nil
	case PurchaseOrderLineKindExtra:
		return PurchaseOrderLineKindExtra, nil
	default:
		return "", fmt.Errorf("%w: %q is not a purchase order line kind",
			ErrPurchaseOrderLineKindInvalid, kind)
	}
}

func calculatePurchaseOrderLines(items []PurchaseOrderItem, _ int16, _ int64, _ string, ppnBps int16) ([]PurchaseOrderItem, PurchaseOrderCalc, error) {
	input := PurchaseOrderCalcInput{
		Lines:  make([]PurchaseOrderCalcLine, len(items)),
		PpnBps: ppnBps,
	}
	for index, item := range items {
		input.Lines[index] = PurchaseOrderCalcLine{
			QuantityScaled:  item.QuantityScaled,
			UnitPriceMinor:  item.UnitPriceMinor,
			DiscountEnabled: item.DiscountEnabled,
			DiscountPercent: item.DiscountPercent,
		}
	}
	calculation, err := CalculatePurchaseOrder(input)
	if err != nil {
		return nil, PurchaseOrderCalc{}, err
	}
	lines := make([]PurchaseOrderItem, len(items))
	for index, item := range items {
		kind, err := normalizePurchaseOrderLineKind(item.LineKind)
		if err != nil {
			return nil, PurchaseOrderCalc{}, fmt.Errorf("%w: line %d", err, index+1)
		}
		if kind == PurchaseOrderLineKindExtra &&
			(item.QuotationItemNo != nil || item.QuotationSubNo != nil) {
			return nil, PurchaseOrderCalc{}, fmt.Errorf(
				"%w: line %d is an extra line and cannot name a quotation reference",
				ErrPurchaseOrderLineKindInvalid, index+1)
		}
		calculated := calculation.Lines[index]
		item.GrossMinor = calculated.GrossMinor
		item.DiscountMinor = calculated.DiscountMinor
		item.NetMinor = calculated.NetMinor
		lines[index] = item
	}
	return lines, calculation, nil
}

type purchaseOrderStoredLine struct {
	item      PurchaseOrderItem
	clientKey string
}

func replacePurchaseOrderItems(ctx context.Context, tx pgx.Tx, schema, orgID string, orderID int64, items []PurchaseOrderItem) (kept []PurchaseOrderItem, removed []int64, err error) {
	legacyKind := make([]bool, len(items))
	for index := range items {
		legacyKind[index] = items[index].LineKind == ""
		kind, kindErr := normalizePurchaseOrderLineKind(items[index].LineKind)
		if kindErr != nil {
			return nil, nil, fmt.Errorf("%w: line %d", kindErr, index+1)
		}
		items[index].LineKind = kind
	}
	var parentOrg string
	if err := tx.QueryRow(ctx, fmt.Sprintf(
		`SELECT org_id::text FROM %s.purchase_orders WHERE id = $1 AND org_id = $2`, schema),
		orderID, orgID).Scan(&parentOrg); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, ErrPurchaseOrderNotFound
		}
		return nil, nil, fmt.Errorf("verify purchase order %d organisation: %w", orderID, err)
	}
	if parentOrg != orgID {
		return nil, nil, ErrPurchaseOrderNotFound
	}
	rows, err := tx.Query(ctx, fmt.Sprintf(`
		SELECT id, COALESCE(client_key, ''), description, quotation_item_no,
		       quotation_sub_no, quantity_scaled, uom, unit_price_minor,
		       discount_enabled, discount_percent, group_key,
		       parent_description, description_lines, line_kind
		FROM %s.purchase_order_items
		WHERE purchase_order_id = $1 AND org_id = $2
		ORDER BY line_number`, schema), orderID, orgID)
	if err != nil {
		return nil, nil, fmt.Errorf("load purchase order lines: %w", err)
	}
	existing := make([]purchaseOrderStoredLine, 0, len(items)+2)
	for rows.Next() {
		var line purchaseOrderStoredLine
		var itemNo, subNo pgtype.Int4
		var descriptionLines []byte
		if err := rows.Scan(&line.item.ID, &line.clientKey, &line.item.Description,
			&itemNo, &subNo, &line.item.QuantityScaled, &line.item.UoM,
			&line.item.UnitPriceMinor, &line.item.DiscountEnabled,
			&line.item.DiscountPercent, &line.item.GroupKey,
			&line.item.ParentDescription, &descriptionLines,
			&line.item.LineKind); err != nil {
			rows.Close()
			return nil, nil, fmt.Errorf("scan purchase order line: %w", err)
		}
		line.item.DescriptionLines = decodeDescriptionLines(descriptionLines)
		if itemNo.Valid {
			value := int(itemNo.Int32)
			line.item.QuotationItemNo = &value
		}
		if subNo.Valid {
			value := int(subNo.Int32)
			line.item.QuotationSubNo = &value
		}
		existing = append(existing, line)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, nil, fmt.Errorf("iterate purchase order lines: %w", err)
	}
	liveIDs := make(map[int64]bool, len(existing))
	for _, line := range existing {
		liveIDs[line.item.ID] = true
	}

	claims, err := loadLineAliasClaimsTx(ctx, tx, schema, orgID, orderID)
	if err != nil {
		return nil, nil, err
	}
	for _, line := range existing {
		if line.clientKey == "" {
			continue
		}
		owner, found := claims[line.clientKey]
		switch {
		case !found:
			if err := acquireLineAliasClaimTx(ctx, tx, schema, orgID, orderID, line.clientKey, line.item.ID, liveIDs); err != nil {
				return nil, nil, err
			}
			claims[line.clientKey] = &line.item.ID
		case owner == nil:
			return nil, nil, fmt.Errorf("%w: client alias %q is reserved by retained history and cannot identify a new row",
				ErrPurchaseOrderInvalid, line.clientKey)
		case *owner != line.item.ID:
			return nil, nil, refusedLineAliasClaim(line.clientKey, *owner, liveIDs)
		}
	}

	byID := make(map[int64]int, len(existing))
	byClientKey := make(map[string]int, len(existing))
	for index, line := range existing {
		byID[line.item.ID] = index
		if line.clientKey != "" {
			byClientKey[line.clientKey] = index
		}
	}
	plannedClaims := make(map[string]int64, len(items))
	claimed := make([]bool, len(existing))
	resolved := make([]int, len(items))
	for index, item := range items {
		match := -1
		switch {
		case item.ID > 0:
			found, ok := byID[item.ID]
			if !ok {
				return nil, nil, fmt.Errorf("%w: line %d names an unknown purchase order line",
					ErrPurchaseOrderInvalid, index+1)
			}
			if item.ClientKey != "" {
				owner, known := claims[item.ClientKey]
				switch {
				case !known:
				case owner == nil:
					return nil, nil, fmt.Errorf("%w: client alias %q is reserved by retained history and cannot identify a new row",
						ErrPurchaseOrderInvalid, item.ClientKey)
				case *owner != item.ID:
					return nil, nil, refusedLineAliasClaim(item.ClientKey, *owner, liveIDs)
				}
				if planned, taken := plannedClaims[item.ClientKey]; taken && planned != item.ID {
					return nil, nil, fmt.Errorf("%w: line %d claims a client key owned by another line",
						ErrPurchaseOrderInvalid, index+1)
				}
				plannedClaims[item.ClientKey] = item.ID
			}
			match = found
		case item.ClientKey != "":
			owner, known := claims[item.ClientKey]
			switch {
			case !known:
			case owner == nil:
				return nil, nil, fmt.Errorf("%w: client alias %q is reserved by retained history and cannot identify a new row",
					ErrPurchaseOrderInvalid, item.ClientKey)
			default:
				ownerIndex, live := byID[*owner]
				if !live {
					return nil, nil, fmt.Errorf("%w: client alias %q belongs to a removed line and cannot identify a new row",
						ErrPurchaseOrderInvalid, item.ClientKey)
				}
				match = ownerIndex
			}
			if _, taken := plannedClaims[item.ClientKey]; taken {
				return nil, nil, fmt.Errorf("%w: line %d claims a client key owned by another line",
					ErrPurchaseOrderInvalid, index+1)
			}
			plannedClaims[item.ClientKey] = 0
		default:
			for candidate, line := range existing {
				if !claimed[candidate] && purchaseOrderLineValuesEqual(line.item, item) {
					match = candidate
					break
				}
			}
		}
		if match >= 0 {
			if claimed[match] {
				return nil, nil, fmt.Errorf("%w: lines %d and %d claim the same purchase order line",
					ErrPurchaseOrderInvalid, resolvedClaim(resolved, index, match)+1, index+1)
			}
			claimed[match] = true
			resolved[index] = match
		} else {
			resolved[index] = -1
		}
	}

	removed = make([]int64, 0)
	for index, line := range existing {
		if !claimed[index] {
			removed = append(removed, line.item.ID)
		}
	}
	if err := refuseLegacyExtraReclassification(items, legacyKind, existing, claimed, resolved); err != nil {
		return nil, nil, err
	}
	if len(removed) > 0 {
		if _, err := tx.Exec(ctx, fmt.Sprintf(`
			DELETE FROM %s.purchase_order_items
			WHERE purchase_order_id = $1 AND id = ANY($2) AND org_id = $3`, schema),
			orderID, removed, orgID); err != nil {
			return nil, nil, fmt.Errorf("clear removed purchase order lines: %w", err)
		}
	}

	kept = make([]PurchaseOrderItem, len(items))
	for index, item := range items {
		lineNumber := index + 1
		item.LineNumber = lineNumber
		if resolved[index] >= 0 {
			row := existing[resolved[index]]
			clientKey := row.clientKey
			if item.ClientKey != "" {
				clientKey = item.ClientKey
			}
			if item.ClientKey != "" && row.clientKey != item.ClientKey {
				if err := acquireLineAliasClaimTx(ctx, tx, schema, orgID, orderID, item.ClientKey, row.item.ID, liveIDs); err != nil {
					return nil, nil, err
				}
				claims[item.ClientKey] = &row.item.ID
			}
			if _, err := tx.Exec(ctx, fmt.Sprintf(`
				UPDATE %s.purchase_order_items SET
					line_number = $2, description = $3, quotation_item_no = $4,
					quotation_sub_no = $5, quantity_scaled = $6, uom = $7,
					unit_price_minor = $8, discount_enabled = $9,
					discount_percent = $10, gross_minor = $11,
					discount_minor = $12, net_minor = $13, client_key = $14,
					group_key = $15, parent_description = $16,
					description_lines = $17, line_kind = $18
				WHERE id = $1 AND org_id = $19`, schema),
				row.item.ID, lineNumber, item.Description, item.QuotationItemNo,
				item.QuotationSubNo, item.QuantityScaled, item.UoM, item.UnitPriceMinor,
				item.DiscountEnabled, item.DiscountPercent, item.GrossMinor,
				item.DiscountMinor, item.NetMinor, nilIfEmptyString(clientKey),
				item.GroupKey, item.ParentDescription,
				encodeDescriptionLines(item.DescriptionLines), item.LineKind, orgID,
			); err != nil {
				return nil, nil, fmt.Errorf("update purchase order line %d: %w", lineNumber, err)
			}
			item.ID = row.item.ID
			item.ClientKey = clientKey
			kept[index] = item
			continue
		}
		var id int64
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.purchase_order_items (
				purchase_order_id, line_number, description, quotation_item_no,
				quotation_sub_no, quantity_scaled, uom, unit_price_minor,
				discount_enabled, discount_percent, gross_minor,
				discount_minor, net_minor, client_key, group_key,
				parent_description, description_lines, line_kind, org_id
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
			RETURNING id`, schema),
			orderID, lineNumber, item.Description, item.QuotationItemNo,
			item.QuotationSubNo, item.QuantityScaled, item.UoM, item.UnitPriceMinor,
			item.DiscountEnabled, item.DiscountPercent, item.GrossMinor,
			item.DiscountMinor, item.NetMinor, nilIfEmptyString(item.ClientKey),
			item.GroupKey, item.ParentDescription,
			encodeDescriptionLines(item.DescriptionLines), item.LineKind, orgID,
		).Scan(&id); err != nil {
			return nil, nil, fmt.Errorf("insert purchase order line %d: %w", lineNumber, err)
		}
		if item.ClientKey != "" {
			if err := acquireLineAliasClaimTx(ctx, tx, schema, orgID, orderID, item.ClientKey, id, liveIDs); err != nil {
				return nil, nil, err
			}
		}
		item.ID = id
		kept[index] = item
	}
	return kept, removed, nil
}

func loadLineAliasClaimsTx(ctx context.Context, tx pgx.Tx, schema, orgID string, orderID int64) (map[string]*int64, error) {
	rows, err := tx.Query(ctx, fmt.Sprintf(`
		SELECT client_key, owner_line_id
		FROM %s.purchase_order_line_aliases
		WHERE purchase_order_id = $1 AND org_id = $2`, schema), orderID, orgID)
	if err != nil {
		return nil, fmt.Errorf("load line alias claims: %w", err)
	}
	defer rows.Close()
	claims := map[string]*int64{}
	for rows.Next() {
		var alias string
		var owner pgtype.Int8
		if err := rows.Scan(&alias, &owner); err != nil {
			return nil, fmt.Errorf("scan line alias claim: %w", err)
		}
		if owner.Valid {
			id := owner.Int64
			claims[alias] = &id
		} else {
			claims[alias] = nil
		}
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate line alias claims: %w", err)
	}
	return claims, nil
}

func acquireLineAliasClaimTx(ctx context.Context, tx pgx.Tx, schema, orgID string, orderID int64, alias string, owner int64, liveIDs map[int64]bool) error {
	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_order_line_aliases
			(org_id, purchase_order_id, client_key, owner_line_id)
		VALUES ($1, $2, $3, $4)
		ON CONFLICT DO NOTHING`, schema),
		orgID, orderID, alias, owner); err != nil {
		return fmt.Errorf("acquire line alias claim: %w", err)
	}
	var recorded pgtype.Int8
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT owner_line_id
		FROM %s.purchase_order_line_aliases
		WHERE purchase_order_id = $1 AND org_id = $3 AND client_key = $2`, schema),
		orderID, alias, orgID).Scan(&recorded); err != nil {
		return fmt.Errorf("read line alias claim: %w", err)
	}
	if !recorded.Valid {
		return fmt.Errorf("%w: client alias %q is reserved by retained history and cannot identify a new row",
			ErrPurchaseOrderInvalid, alias)
	}
	if recorded.Int64 != owner {
		return refusedLineAliasClaim(alias, recorded.Int64, liveIDs)
	}
	return nil
}

func refusedLineAliasClaim(alias string, owner int64, liveIDs map[int64]bool) error {
	if liveIDs[owner] {
		return fmt.Errorf("%w: line claims a client key owned by another line",
			ErrPurchaseOrderInvalid)
	}
	return fmt.Errorf("%w: client alias %q belongs to a removed line and cannot identify a new row",
		ErrPurchaseOrderInvalid, alias)
}

func resolvedClaim(resolved []int, index, match int) int {
	for position := 0; position < index; position++ {
		if resolved[position] == match {
			return position
		}
	}
	return index
}

func refuseLegacyExtraReclassification(
	items []PurchaseOrderItem,
	legacyKind []bool,
	existing []purchaseOrderStoredLine,
	claimed []bool,
	resolved []int,
) error {
	for index, item := range items {
		if !legacyKind[index] {
			continue
		}
		match := resolved[index]
		if match < 0 {
			for candidate, line := range existing {
				if claimed[candidate] {
					continue
				}
				stored := line.item
				stored.LineKind = item.LineKind
				if purchaseOrderLineValuesEqual(stored, item) {
					match = candidate
					break
				}
			}
		}
		if match >= 0 && existing[match].item.LineKind == PurchaseOrderLineKindExtra {
			return fmt.Errorf(
				"%w: line %d keeps an extra line this client cannot represent; update Vera to edit it",
				ErrPurchaseOrderClientOutdated, index+1)
		}
	}
	return nil
}

func purchaseOrderLineValuesEqual(stored, entered PurchaseOrderItem) bool {
	if stored.Description != entered.Description || stored.UoM != entered.UoM ||
		stored.QuantityScaled != entered.QuantityScaled ||
		stored.UnitPriceMinor != entered.UnitPriceMinor ||
		stored.DiscountEnabled != entered.DiscountEnabled ||
		stored.DiscountPercent != entered.DiscountPercent {
		return false
	}
	storedKind, storedErr := normalizePurchaseOrderLineKind(stored.LineKind)
	enteredKind, enteredErr := normalizePurchaseOrderLineKind(entered.LineKind)
	if storedErr != nil || enteredErr != nil || storedKind != enteredKind {
		return false
	}
	if (stored.QuotationItemNo == nil) != (entered.QuotationItemNo == nil) {
		return false
	}
	if stored.QuotationItemNo != nil && *stored.QuotationItemNo != *entered.QuotationItemNo {
		return false
	}
	if (stored.QuotationSubNo == nil) != (entered.QuotationSubNo == nil) {
		return false
	}
	if stored.QuotationSubNo != nil && *stored.QuotationSubNo != *entered.QuotationSubNo {
		return false
	}
	return true
}

func refuseLegacyAggregateOverwrite(
	ctx context.Context,
	q purchaseOrderQuerier,
	schema, orgID string,
	orderID int64,
	groups []PurchaseOrderAggregateGroupInput,
) error {
	if groups != nil {
		return nil
	}
	var grouped bool
	if err := q.QueryRow(ctx, fmt.Sprintf(`
		SELECT EXISTS (
			SELECT 1 FROM %s.purchase_order_item_groups
			WHERE purchase_order_id = $1 AND org_id = $2
		)`, schema), orderID, orgID).Scan(&grouped); err != nil {
		return fmt.Errorf("check purchase order %d aggregate groups: %w", orderID, err)
	}
	if !grouped {
		return nil
	}
	return fmt.Errorf("%w: this purchase order uses aggregate lines saved by a newer Vera; update Vera to edit it",
		ErrPurchaseOrderClientOutdated)
}

func getPurchaseOrder(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, id int64) (PurchaseOrder, error) {
	return loadPurchaseOrder(ctx, q, schema, orgID, id, true)
}

func getPurchaseOrderForApproval(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, id int64) (PurchaseOrder, error) {
	return loadPurchaseOrder(ctx, q, schema, orgID, id, false)
}

func loadPurchaseOrder(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, id int64, includeBaselines bool) (PurchaseOrder, error) {
	var order PurchaseOrder
	var poDate, requestedDelivery pgtype.Date
	var savedAt pgtype.Timestamptz
	var savedBy pgtype.Int8
	var confirmationNumber pgtype.Text
	var confirmationSequence pgtype.Int8
	var confirmationYear, confirmationCustomerCode pgtype.Int2
	var confirmationAssignedAt pgtype.Timestamptz
	var confirmationAssignedBy pgtype.Int8
	var customerID pgtype.Int8
	var sourceRevision pgtype.Int2
	var lateAcceptedAt pgtype.Timestamptz
	var lateAcceptedBy pgtype.Int8
	var lateDaysPast pgtype.Int4
	var lateReceivedDate, lateValidUntil pgtype.Date
	err := q.QueryRow(ctx, fmt.Sprintf(`
		SELECT po.id, po.version, po.uuid::text, po.org_id::text,
		       COALESCE(po.quotation_id, po.former_quotation_id, 0),
		       po.source_revision, COALESCE(q.quote_number, po.former_quote_number, ''),
		       po.state, po.customer_id,
		       po.customer_name, po.billing_address, po.delivery_address,
		       po.ship_to_code, po.contact_email, po.contact_phone,
		       COALESCE(po.po_number, ''), po.po_date, po.received_date,
		       po.requested_delivery_date, po.payment_terms, po.incoterms,
		       po.currency, po.tax_zone, po.tax_type, po.service_category,
		       po.tax_category, po.business_category, po.created_by,
		       po.updated_by, po.created_at, po.updated_at,
		       po.subtotal_minor, po.discount_minor, po.ppn_bps, po.ppn_minor,
		       po.adjustment_minor, po.adjustment_reason, po.grand_total_minor,
		       po.discount_percent, po.printed_subtotal_minor,
		       po.printed_discount_minor, po.printed_ppn_minor,
		       po.printed_grand_total_minor, po.saved_at, po.saved_by,
		       (po.pdf_absent_confirmed_at IS NOT NULL
		        AND po.pdf_absent_confirmed_by IS NOT NULL),
		       po.confirmation_number, po.confirmation_sequence,
		       po.confirmation_year, po.confirmation_customer_code,
		       po.confirmation_assigned_at, po.confirmation_assigned_by,
		       po.confirmation_requested,
		       po.late_validity_accepted_at, po.late_validity_accepted_by,
		       po.late_validity_days_past, po.late_validity_note,
		       po.late_validity_received_date, po.late_validity_valid_until,
		       CASE WHEN po.quotation_id IS NOT NULL THEN 'live'
		            WHEN po.former_quotation_id IS NOT NULL THEN 'former'
		            ELSE 'never' END
		FROM %s.purchase_orders po
		LEFT JOIN %s.quotations q ON q.id = po.quotation_id AND q.org_id = po.org_id
		WHERE po.id = $1 AND po.org_id = $2`, schema, schema), id, orgID).Scan(
		&order.ID,
		&order.Version,
		&order.UUID,
		&order.OrgID,
		&order.QuotationID,
		&sourceRevision,
		&order.QuoteNumber,
		&order.State,
		&customerID,
		&order.CustomerName,
		&order.BillingAddress,
		&order.DeliveryAddress,
		&order.ShipToCode,
		&order.ContactEmail,
		&order.ContactPhone,
		&order.PONumber,
		&poDate,
		&order.ReceivedDate,
		&requestedDelivery,
		&order.PaymentTerms,
		&order.Incoterms,
		&order.Currency,
		&order.TaxZone,
		&order.TaxType,
		&order.ServiceCategory,
		&order.TaxCategory,
		&order.BusinessCategory,
		&order.CreatedBy,
		&order.UpdatedBy,
		&order.CreatedAt,
		&order.UpdatedAt,
		&order.SubtotalMinor,
		&order.DiscountMinor,
		&order.PpnBps,
		&order.PpnMinor,
		&order.AdjustmentMinor,
		&order.AdjustmentReason,
		&order.GrandTotalMinor,
		&order.DiscountPercent,
		&order.PrintedSubtotalMinor,
		&order.PrintedDiscountMinor,
		&order.PrintedPpnMinor,
		&order.PrintedGrandTotalMinor,
		&savedAt,
		&savedBy,
		&order.PDFAbsentConfirmed,
		&confirmationNumber,
		&confirmationSequence,
		&confirmationYear,
		&confirmationCustomerCode,
		&confirmationAssignedAt,
		&confirmationAssignedBy,
		&order.ConfirmationRequested,
		&lateAcceptedAt,
		&lateAcceptedBy,
		&lateDaysPast,
		&order.LateValidityNote,
		&lateReceivedDate,
		&lateValidUntil,
		&order.SourceState,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return PurchaseOrder{}, ErrPurchaseOrderNotFound
	}
	if err != nil {
		return PurchaseOrder{}, fmt.Errorf("load purchase order %d: %w", id, err)
	}
	if sourceRevision.Valid {
		order.SourceRevision = sourceRevision.Int16
	}
	if customerID.Valid {
		order.CustomerID = customerID.Int64
	}
	order.SourceMissing = order.SourceState != PurchaseOrderSourceStateLive
	order.PrintedTotalsKnown = order.SourceState != PurchaseOrderSourceStateNever
	if savedAt.Valid {
		value := savedAt.Time
		order.SavedAt = &value
	}
	if savedBy.Valid {
		value := savedBy.Int64
		order.SavedBy = &value
	}
	if confirmationNumber.Valid {
		value := confirmationNumber.String
		order.ConfirmationNumber = &value
	}
	if confirmationSequence.Valid {
		value := confirmationSequence.Int64
		order.ConfirmationSequence = &value
		order.ConfirmationWarn = value >= POConfirmationWarnAt
	}
	if confirmationYear.Valid {
		value := confirmationYear.Int16
		order.ConfirmationYear = &value
	}
	if confirmationCustomerCode.Valid {
		value := confirmationCustomerCode.Int16
		order.ConfirmationCustomerCode = &value
	}
	if confirmationAssignedAt.Valid {
		value := confirmationAssignedAt.Time
		order.ConfirmationAssignedAt = &value
	}
	if confirmationAssignedBy.Valid {
		value := confirmationAssignedBy.Int64
		order.ConfirmationAssignedBy = &value
	}
	if poDate.Valid {
		value := poDate.Time
		order.PODate = &value
	}
	if requestedDelivery.Valid {
		value := requestedDelivery.Time
		order.RequestedDeliveryDate = &value
	}
	if lateAcceptedAt.Valid {
		value := lateAcceptedAt.Time
		order.LateValidityAcceptedAt = &value
	}
	if lateAcceptedBy.Valid {
		value := lateAcceptedBy.Int64
		order.LateValidityAcceptedBy = &value
	}
	if lateDaysPast.Valid {
		value := int(lateDaysPast.Int32)
		order.LateValidityDaysPast = &value
	}
	if lateReceivedDate.Valid {
		value := lateReceivedDate.Time
		order.LateValidityReceivedDate = &value
	}
	if lateValidUntil.Valid {
		value := lateValidUntil.Time
		order.LateValidityValidUntil = &value
	}

	var itemsQuery string
	if includeBaselines {
		itemsQuery = fmt.Sprintf(`
			SELECT poi.id, poi.line_number, poi.description, poi.quotation_item_no,
			       poi.quotation_sub_no, poi.quantity_scaled, poi.uom,
			       poi.unit_price_minor, poi.discount_enabled, poi.discount_percent,
			       poi.gross_minor, poi.discount_minor, poi.net_minor, poi.client_key,
			       poi.group_key, poi.parent_description, poi.description_lines,
			       poi.aggregate_group_id, poi.line_kind,
			       (a.id IS NOT NULL) AS has_allocation,
			       COALESCE(a.quoted_unit_price_minor, 0) AS quoted_unit_price_minor
			FROM %s.purchase_order_items poi
			LEFT JOIN %s.purchase_order_allocations a
			  ON a.purchase_order_item_id = poi.id AND a.org_id = poi.org_id
			WHERE poi.purchase_order_id = $1 AND poi.org_id = $2
			ORDER BY poi.line_number`, schema, schema)
	} else {
		itemsQuery = fmt.Sprintf(`
			SELECT poi.id, poi.line_number, poi.description, poi.quotation_item_no,
			       poi.quotation_sub_no, poi.quantity_scaled, poi.uom,
			       poi.unit_price_minor, poi.discount_enabled, poi.discount_percent,
			       poi.gross_minor, poi.discount_minor, poi.net_minor, poi.client_key,
			       poi.group_key, poi.parent_description, poi.description_lines,
			       poi.aggregate_group_id, poi.line_kind,
			       FALSE AS has_allocation,
			       0::bigint AS quoted_unit_price_minor
			FROM %s.purchase_order_items poi
			WHERE poi.purchase_order_id = $1 AND poi.org_id = $2
			ORDER BY poi.line_number`, schema)
	}
	rows, err := q.Query(ctx, itemsQuery, id, orgID)
	if err != nil {
		return PurchaseOrder{}, fmt.Errorf("load purchase order lines: %w", err)
	}
	defer rows.Close()
	order.Items = make([]PurchaseOrderItem, 0, 8)
	for rows.Next() {
		var item PurchaseOrderItem
		var itemNo, subNo pgtype.Int4
		var clientKey pgtype.Text
		var aggregateGroupID pgtype.Int8
		var descriptionLines []byte
		if err := rows.Scan(&item.ID, &item.LineNumber, &item.Description, &itemNo,
			&subNo, &item.QuantityScaled, &item.UoM, &item.UnitPriceMinor,
			&item.DiscountEnabled, &item.DiscountPercent, &item.GrossMinor,
			&item.DiscountMinor, &item.NetMinor, &clientKey, &item.GroupKey,
			&item.ParentDescription, &descriptionLines, &aggregateGroupID,
			&item.LineKind, &item.hasAllocation, &item.quotedUnitPriceMinor); err != nil {
			return PurchaseOrder{}, fmt.Errorf("scan purchase order line: %w", err)
		}
		item.DescriptionLines = decodeDescriptionLines(descriptionLines)
		item.AggregateGroupID = aggregateGroupID.Int64
		if clientKey.Valid {
			item.ClientKey = clientKey.String
		}
		if itemNo.Valid {
			value := int(itemNo.Int32)
			item.QuotationItemNo = &value
		}
		if subNo.Valid {
			value := int(subNo.Int32)
			item.QuotationSubNo = &value
		}
		order.Items = append(order.Items, item)
	}
	if err := rows.Err(); err != nil {
		return PurchaseOrder{}, fmt.Errorf("iterate purchase order lines: %w", err)
	}
	rows.Close()
	if includeBaselines {
		if err := attachPurchaseOrderLineBaselines(ctx, q, schema, orgID, &order); err != nil {
			return PurchaseOrder{}, err
		}
		groups, err := loadPurchaseOrderItemGroups(ctx, q, schema, orgID, order.ID)
		if err != nil {
			return PurchaseOrder{}, err
		}
		order.AggregateGroups = groups
		return order, nil
	}
	groups, err := loadPurchaseOrderItemGroupsForApproval(ctx, q, schema, orgID, order.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}
	order.AggregateGroups = groups
	return order, nil
}

func attachPurchaseOrderLineBaselines(
	ctx context.Context,
	q purchaseOrderQuerier,
	schema, orgID string,
	order *PurchaseOrder,
) error {
	if order.SourceState != PurchaseOrderSourceStateLive {
		for index := range order.Items {
			item := &order.Items[index]
			if !item.hasAllocation {
				continue
			}
			baseline := item.quotedUnitPriceMinor
			item.QuotedUnitPriceMinor = &baseline
		}
		return nil
	}
	leafRows, hasRevision, err := loadQuotationAvailabilityLeaves(
		ctx, q, schema, orgID, order.QuotationID, order.SourceRevision)
	if err != nil {
		return fmt.Errorf("load purchase order %d source availability: %w", order.ID, err)
	}
	if !hasRevision {
		for index := range order.Items {
			item := &order.Items[index]
			if !item.hasAllocation {
				continue
			}
			baseline := item.quotedUnitPriceMinor
			item.QuotedUnitPriceMinor = &baseline
		}
		return nil
	}
	type baselineLeaf struct {
		quotedQuantity int64
		quotedPrice    int64
		bought         int64
	}
	leaves := make(map[[2]int]baselineLeaf, len(leafRows))
	for _, row := range leafRows {
		if err := validateAvailabilityLeaf(row); err != nil {
			return fmt.Errorf("load purchase order %d source availability: %w", order.ID, err)
		}
		quantity, err := scaledQuantity(row.Qty)
		if err != nil {
			return fmt.Errorf("load purchase order %d source availability: %w", order.ID, err)
		}
		subNo := 0
		if row.IsSub {
			subNo = row.SubNo
		}
		leaves[[2]int{row.ItemNo, subNo}] = baselineLeaf{
			quotedQuantity: quantity,
			quotedPrice:    row.QuotedPrice,
			bought:         row.Bought,
		}
	}
	for index := range order.Items {
		item := &order.Items[index]
		if item.QuotationItemNo == nil {
			continue
		}
		subNo := 0
		if item.QuotationSubNo != nil {
			subNo = *item.QuotationSubNo
		}
		leaf, ok := leaves[[2]int{*item.QuotationItemNo, subNo}]
		if !ok {
			continue
		}
		baseline := leaf.quotedPrice
		if item.hasAllocation {
			baseline = item.quotedUnitPriceMinor
		}
		item.QuotedUnitPriceMinor = &baseline
		otherBought := leaf.bought
		if order.State == PurchaseOrderStateSaved && item.hasAllocation {
			otherBought -= item.QuantityScaled
		}
		if otherBought < 0 {
			otherBought = 0
		}
		remaining := leaf.quotedQuantity - otherBought
		if remaining < 0 {
			remaining = 0
		}
		item.RemainingQuantityScaled = &remaining
	}
	return nil
}

func normalizeDate(value *time.Time) time.Time {
	if value == nil {
		return time.Time{}
	}
	return time.Date(value.Year(), value.Month(), value.Day(), 0, 0, 0, 0, time.UTC)
}

func normalizeLateValidityNote(note string) (string, error) {
	trimmed := strings.TrimSpace(note)
	if utf8.RuneCountInString(trimmed) > 500 {
		return "", fmt.Errorf("%w: late validity note must be at most 500 characters", ErrPurchaseOrderInvalid)
	}
	return trimmed, nil
}

func resolveLateValidity(
	existing lateValidityState,
	received time.Time,
	availability QuotationAvailability,
	actorID int64,
	accept bool,
	note string,
	now time.Time,
) (lateValidityState, error) {
	trimmed, err := normalizeLateValidityNote(note)
	if err != nil {
		return lateValidityState{}, err
	}
	effective := normalizeDate(&received)
	if availability.ValidUntil == nil {
		return existing, nil
	}
	validUntil := normalizeDate(availability.ValidUntil)
	if !effective.After(validUntil) {
		return lateValidityState{}, nil
	}
	daysPast := int(effective.Sub(validUntil).Hours() / 24)
	if existing.AcceptedAt != nil &&
		existing.ReceivedDate != nil &&
		normalizeDate(existing.ReceivedDate).Equal(effective) &&
		existing.DaysPast != nil &&
		*existing.DaysPast == daysPast {
		return existing, nil
	}
	if !accept {
		return lateValidityState{}, &QuotationExpiredError{
			ValidUntil:       validUntil,
			DaysPastValidity: daysPast,
			QuotationID:      availability.QuotationID,
			RevisionNumber:   availability.RevisionNumber,
		}
	}
	acceptedAt := now
	acceptedBy := actorID
	days := daysPast
	receivedDate := effective
	validDate := validUntil
	return lateValidityState{
		AcceptedAt:   &acceptedAt,
		AcceptedBy:   &acceptedBy,
		DaysPast:     &days,
		Note:         trimmed,
		ReceivedDate: &receivedDate,
		ValidUntil:   &validDate,
	}, nil
}

func lateValidityStateFromLock(lock purchaseOrderWriteLock) lateValidityState {
	return lateValidityState{
		AcceptedAt:   lock.LateValidityAcceptedAt,
		AcceptedBy:   lock.LateValidityAcceptedBy,
		DaysPast:     lock.LateValidityDaysPast,
		Note:         lock.LateValidityNote,
		ReceivedDate: lock.LateValidityReceivedDate,
		ValidUntil:   lock.LateValidityValidUntil,
	}
}

func lateValiditySQLArgs(state lateValidityState) (any, any, any, string, any, any) {
	var acceptedAt any
	if state.AcceptedAt != nil {
		acceptedAt = *state.AcceptedAt
	}
	var acceptedBy any
	if state.AcceptedBy != nil {
		acceptedBy = *state.AcceptedBy
	}
	var daysPast any
	if state.DaysPast != nil {
		daysPast = int32(*state.DaysPast)
	}
	var receivedDate any
	if state.ReceivedDate != nil {
		receivedDate = normalizeDate(state.ReceivedDate)
	}
	var validUntil any
	if state.ValidUntil != nil {
		validUntil = normalizeDate(state.ValidUntil)
	}
	return acceptedAt, acceptedBy, daysPast, state.Note, receivedDate, validUntil
}

func lateValidityWarning(received time.Time, availability QuotationAvailability) (bool, *time.Time, int) {
	if availability.ValidUntil == nil {
		return false, nil, 0
	}
	validUntil := normalizeDate(availability.ValidUntil)
	effective := normalizeDate(&received)
	if !effective.After(validUntil) {
		return false, &validUntil, 0
	}
	return true, &validUntil, int(effective.Sub(validUntil).Hours() / 24)
}

func encodeDescriptionLines(lines []string) []byte {
	if len(lines) == 0 {
		return []byte("[]")
	}
	raw, err := json.Marshal(lines)
	if err != nil {
		return []byte("[]")
	}
	return raw
}

func decodeDescriptionLines(value []byte) []string {
	if len(value) == 0 {
		return nil
	}
	var lines []string
	if err := json.Unmarshal(value, &lines); err != nil {
		return nil
	}
	return lines
}

func splitPurchaseOrderDescription(raw string) (string, []string) {
	clean := strings.ReplaceAll(raw, "\r\n", "\n")
	mainParts := make([]string, 0)
	bullets := make([]string, 0)
	for _, line := range strings.Split(clean, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		if strings.HasPrefix(trimmed, "- ") {
			item := strings.TrimSpace(strings.TrimPrefix(trimmed, "- "))
			if item != "" {
				bullets = append(bullets, item)
			}
			continue
		}
		mainParts = append(mainParts, trimmed)
	}
	return strings.Join(mainParts, " "), bullets
}

func dateOrNil(value *time.Time) any {
	if value == nil {
		return nil
	}
	return normalizeDate(value)
}

func isMissingQuotationConflict(err error) bool {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		return false
	}
	return pgErr.Code == "23503" && pgErr.ConstraintName == "purchase_orders_quotation_id_fkey"
}
