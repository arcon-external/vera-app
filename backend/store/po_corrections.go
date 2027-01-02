package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

const (
	PurchaseOrderCorrectionKindCorrection     = "correction"
	PurchaseOrderCorrectionKindDraftOverwrite = "draft_overwrite"
	PurchaseOrderDraftOverwriteReason         = "Draft overwritten after a concurrent save"
	maxCorrectionReasonLength                 = 500
)

var (
	ErrPurchaseOrderVersionRequired          = errors.New("purchase order version is required")
	ErrPurchaseOrderVersionConflict          = errors.New("purchase order was saved since it was loaded")
	ErrPurchaseOrderCorrectionReasonRequired = errors.New("a correction reason is required")
)

type PurchaseOrderVersionConflictError struct {
	UpdatedAt      time.Time
	CurrentState   string
	UpdatedByName  string
	CurrentVersion int64
	UpdatedBy      int64
}

func (e *PurchaseOrderVersionConflictError) Error() string {
	actor := strings.TrimSpace(e.UpdatedByName)
	if actor == "" {
		actor = fmt.Sprintf("user %d", e.UpdatedBy)
	}
	return fmt.Sprintf(
		"%s: %s saved version %d at %s",
		ErrPurchaseOrderVersionConflict, actor, e.CurrentVersion,
		e.UpdatedAt.Format(time.RFC3339))
}

func (e *PurchaseOrderVersionConflictError) Unwrap() error {
	return ErrPurchaseOrderVersionConflict
}

type PurchaseOrderCorrectionInput struct {
	PurchaseOrderUpdate
	Reason string
}

type PurchaseOrderCorrectionAttachment struct {
	SHA256   string
	Filename string
	Version  int32
}

type PurchaseOrderCorrectionItem struct {
	QuotationItemNo     *int
	QuotationSubNo      *int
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
	LineKind            string
	AggregateGroupOrder int
}

type PurchaseOrderCorrectionGroup struct {
	DisplayOrder           int
	Title                  string
	OrderedQuantityScaled  int64
	OrderedUoM             string
	ShowChildrenToCustomer bool
}

type PurchaseOrderCorrection struct {
	Attachment            *PurchaseOrderCorrectionAttachment
	Repair                *PurchaseOrderSourceRepair
	CreatedAt             time.Time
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
	Items                 []PurchaseOrderCorrectionItem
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
	PODate                *time.Time
	RequestedDeliveryDate *time.Time
	ReceivedDate          time.Time

	BusinessCategory string

	Groups []PurchaseOrderCorrectionGroup
}

type purchaseOrderWriteLock struct {
	UpdatedAt                time.Time
	ReceivedDate             time.Time
	State                    string
	CustomerName             string
	Currency                 string
	TaxZone                  string
	TaxType                  string
	ServiceCategory          string
	TaxCategory              string
	Version                  int64
	QuotationID              int64
	LiveQuotationID          int64
	CustomerID               int64
	SourceRevision           int16
	PpnBps                   int16
	UpdatedBy                int64
	SourceState              string
	SourceMissing            bool
	LateValidityAcceptedAt   *time.Time
	LateValidityAcceptedBy   *int64
	LateValidityDaysPast     *int
	LateValidityNote         string
	LateValidityReceivedDate *time.Time
	LateValidityValidUntil   *time.Time
}

func lockPurchaseOrderWrite(
	ctx context.Context,
	tx pgx.Tx,
	schema, orgID string,
	id, expectedVersion int64,
	requiredState string,
) (purchaseOrderWriteLock, error) {
	if expectedVersion < 1 {
		return purchaseOrderWriteLock{}, ErrPurchaseOrderVersionRequired
	}
	var lock purchaseOrderWriteLock
	var customerID pgtype.Int8
	var sourceRevision pgtype.Int2
	var lateAcceptedAt pgtype.Timestamptz
	var lateAcceptedBy pgtype.Int8
	var lateDaysPast pgtype.Int4
	var lateNote string
	var lateReceivedDate, lateValidUntil pgtype.Date
	err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT state, version, COALESCE(quotation_id, former_quotation_id, 0),
		       COALESCE(quotation_id, 0),
		       source_revision, customer_id,
		       customer_name, currency, tax_zone, tax_type, service_category,
		       tax_category, ppn_bps,
		       received_date, updated_by, updated_at,
		       CASE WHEN quotation_id IS NOT NULL THEN 'live'
		            WHEN former_quotation_id IS NOT NULL THEN 'former'
		            ELSE 'never' END,
		       late_validity_accepted_at, late_validity_accepted_by,
		       late_validity_days_past, late_validity_note,
		       late_validity_received_date, late_validity_valid_until
		FROM %s.purchase_orders
		WHERE id = $1 AND org_id = $2
		FOR UPDATE`, schema), id, orgID).Scan(
		&lock.State, &lock.Version, &lock.QuotationID, &lock.LiveQuotationID,
		&sourceRevision,
		&customerID, &lock.CustomerName, &lock.Currency, &lock.TaxZone,
		&lock.TaxType, &lock.ServiceCategory, &lock.TaxCategory, &lock.PpnBps,
		&lock.ReceivedDate, &lock.UpdatedBy, &lock.UpdatedAt, &lock.SourceState,
		&lateAcceptedAt, &lateAcceptedBy, &lateDaysPast, &lateNote,
		&lateReceivedDate, &lateValidUntil)
	if errors.Is(err, pgx.ErrNoRows) {
		return purchaseOrderWriteLock{}, ErrPurchaseOrderNotFound
	}
	if err != nil {
		return purchaseOrderWriteLock{}, fmt.Errorf("lock purchase order %d: %w", id, err)
	}
	if sourceRevision.Valid {
		lock.SourceRevision = sourceRevision.Int16
	}
	if customerID.Valid {
		lock.CustomerID = customerID.Int64
	}
	if lateAcceptedAt.Valid {
		value := lateAcceptedAt.Time
		lock.LateValidityAcceptedAt = &value
	}
	if lateAcceptedBy.Valid {
		value := lateAcceptedBy.Int64
		lock.LateValidityAcceptedBy = &value
	}
	if lateDaysPast.Valid {
		value := int(lateDaysPast.Int32)
		lock.LateValidityDaysPast = &value
	}
	lock.LateValidityNote = lateNote
	if lateReceivedDate.Valid {
		value := lateReceivedDate.Time
		lock.LateValidityReceivedDate = &value
	}
	if lateValidUntil.Valid {
		value := lateValidUntil.Time
		lock.LateValidityValidUntil = &value
	}
	lock.SourceMissing = lock.SourceState != PurchaseOrderSourceStateLive
	if lock.Version != expectedVersion {
		name := ""
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			SELECT COALESCE(NULLIF(btrim(display_name), ''), email)
			FROM %s.users WHERE id = $1 AND org_id = $2`, schema), lock.UpdatedBy, orgID).Scan(&name); err != nil {
			return purchaseOrderWriteLock{}, fmt.Errorf(
				"read the writer of purchase order %d: %w", id, err)
		}
		return purchaseOrderWriteLock{}, &PurchaseOrderVersionConflictError{
			CurrentVersion: lock.Version,
			CurrentState:   lock.State,
			UpdatedBy:      lock.UpdatedBy,
			UpdatedByName:  name,
			UpdatedAt:      lock.UpdatedAt,
		}
	}
	if requiredState != "" && lock.State != requiredState {
		if requiredState == PurchaseOrderStateSaved {
			return purchaseOrderWriteLock{}, ErrPurchaseOrderNotSaved
		}
		return purchaseOrderWriteLock{}, ErrPurchaseOrderNotDraft
	}
	return lock, nil
}

func requirePurchaseOrderSource(lock purchaseOrderWriteLock) error {
	if lock.SourceMissing {
		return ErrPurchaseOrderSourceMissing
	}
	return nil
}

func (s *Store) CorrectPurchaseOrder(ctx context.Context, input PurchaseOrderCorrectionInput) (PurchaseOrder, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if input.ID < 1 {
		return PurchaseOrder{}, ErrPurchaseOrderNotFound
	}
	input.PONumber = strings.TrimSpace(input.PONumber)
	input.PaymentTerms = strings.TrimSpace(input.PaymentTerms)
	input.Incoterms = strings.TrimSpace(input.Incoterms)
	input.Reason = strings.TrimSpace(input.Reason)
	if input.Reason == "" {
		return PurchaseOrder{}, ErrPurchaseOrderCorrectionReasonRequired
	}
	if utf8.RuneCountInString(input.Reason) > maxCorrectionReasonLength {
		return PurchaseOrder{}, fmt.Errorf(
			"%w: the correction reason must be at most %d characters",
			ErrPurchaseOrderInvalid, maxCorrectionReasonLength)
	}
	category, err := NormalizePurchaseOrderBusinessCategory(input.BusinessCategory)
	if err != nil {
		return PurchaseOrder{}, err
	}
	input.BusinessCategory = category
	if err := validateSavedPurchaseOrderUpdateInput(input.PurchaseOrderUpdate, true); err != nil {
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
		return PurchaseOrder{}, fmt.Errorf("begin purchase order correction: %w", err)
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
		input.ExpectedVersion, PurchaseOrderStateSaved)
	if err != nil {
		return PurchaseOrder{}, err
	}

	approvalRequired, role, err := loadApprovalSettingAndRole(
		ctx, tx, schema, org.ID, input.UpdatedBy)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if approvalRequired && role == "staff" {
		return PurchaseOrder{}, ErrApprovalRequired
	}
	if lock.LiveQuotationID != peekedQuotationID {
		return PurchaseOrder{}, ErrPurchaseOrderVersionConflict
	}
	if err := requirePurchaseOrderSource(lock); err != nil {
		return PurchaseOrder{}, err
	}
	if err := refuseLegacyAggregateOverwrite(
		ctx, tx, schema, org.ID, input.ID, input.AggregateGroups); err != nil {
		return PurchaseOrder{}, err
	}

	stored, err := getPurchaseOrder(ctx, tx, schema, org.ID, input.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := s.enforceStrictPurchaseOrderSave(ctx, tx, org.ID, input.ID, input.PurchaseOrderUpdate); err != nil {
		return PurchaseOrder{}, err
	}
	source, err := loadPurchaseOrderSourceDetail(ctx, tx, schema, org.ID, lock.QuotationID, lock.SourceRevision)
	if err != nil {
		return PurchaseOrder{}, err
	}
	availability, err := getQuotationAvailability(
		ctx, tx, schema, org.ID, lock.QuotationID, lock.SourceRevision)
	if err != nil {
		return PurchaseOrder{}, err
	}
	effectiveReceived := normalizeDate(&lock.ReceivedDate)
	if input.ReceivedDate != nil {
		effectiveReceived = normalizeDate(input.ReceivedDate)
	}
	lateState, err := resolveLateValidity(
		lateValidityStateFromLock(lock), effectiveReceived, availability,
		input.UpdatedBy, input.AcceptPastValidity, input.LateValidityNote, time.Now())
	if err != nil {
		return PurchaseOrder{}, err
	}
	correctionID, err := insertPurchaseOrderCorrection(ctx, tx, schema, stored, org.ID,
		PurchaseOrderCorrectionKindCorrection, input.Reason, input.UpdatedBy)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := snapshotPurchaseOrderCorrectionAllocations(
		ctx, tx, schema, org.ID, correctionID, input.ID); err != nil {
		return PurchaseOrder{}, err
	}
	if err := validatePurchaseOrderReferences(ctx, tx, schema, org.ID,
		lock.QuotationID, lock.SourceRevision, input.Items); err != nil {
		return PurchaseOrder{}, err
	}
	lines, calculation, err := calculatePurchaseOrderLines(
		input.Items, input.DiscountPercent, input.AdjustmentMinor,
		input.AdjustmentReason, lock.PpnBps)
	if err != nil {
		return PurchaseOrder{}, err
	}
	numberKey := PurchaseOrderNumberKey(input.PONumber)
	if err := updatePurchaseOrderEditable(ctx, tx, schema, org.ID,
		input.PurchaseOrderUpdate, calculation, basisFromLock(lock), nil, numberKey, lateState); err != nil {
		return PurchaseOrder{}, err
	}
	kept, _, err := replacePurchaseOrderItems(ctx, tx, schema, org.ID, input.ID, lines)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := replacePurchaseOrderItemGroups(
		ctx, tx, schema, org.ID, input.ID, input.AggregateGroups, kept); err != nil {
		return PurchaseOrder{}, err
	}
	if err := replacePurchaseOrderAllocations(ctx, tx, schema, org.ID, input.ID, source, kept, false); err != nil {
		return PurchaseOrder{}, err
	}

	corrected, err := getPurchaseOrder(ctx, tx, schema, org.ID, input.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return PurchaseOrder{}, fmt.Errorf("commit purchase order correction: %w", err)
	}
	return corrected, nil
}

func validatePurchaseOrderUpdateInput(input PurchaseOrderUpdate) error {
	if utf8.RuneCountInString(input.PaymentTerms) > maxPaymentTermsLength {
		return fmt.Errorf("%w: payment terms must be at most %d characters",
			ErrPurchaseOrderInvalid, maxPaymentTermsLength)
	}
	if _, err := NormalizePurchaseOrderBusinessCategory(input.BusinessCategory); err != nil {
		return err
	}
	for index, item := range input.Items {
		kind, err := normalizePurchaseOrderLineKind(item.LineKind)
		if err != nil {
			return fmt.Errorf("%w: line %d", err, index+1)
		}
		if kind == PurchaseOrderLineKindExtra &&
			(item.QuotationItemNo != nil || item.QuotationSubNo != nil) {
			return fmt.Errorf(
				"%w: line %d is an extra line and cannot name a quotation reference",
				ErrPurchaseOrderLineKindInvalid, index+1)
		}
		if item.QuantityScaled <= 0 {
			return fmt.Errorf("%w: line %d quantity must be positive", ErrPurchaseOrderInvalid, index+1)
		}
		if item.UnitPriceMinor < 0 {
			return fmt.Errorf("%w: line %d unit price must not be negative", ErrPurchaseOrderInvalid, index+1)
		}
		if item.QuotationSubNo != nil && item.QuotationItemNo == nil {
			return fmt.Errorf("%w: line %d names a sub-item without its item", ErrPurchaseOrderInvalid, index+1)
		}
		if item.ID < 0 {
			return fmt.Errorf("%w: line %d carries an invalid persisted id", ErrPurchaseOrderInvalid, index+1)
		}
		if item.ClientKey != "" && !isPurchaseOrderClientKey(item.ClientKey) {
			return fmt.Errorf("%w: line %d carries an invalid client key (want `client:<id>`)", ErrPurchaseOrderInvalid, index+1)
		}
		if utf8.RuneCountInString(item.GroupKey) > 120 {
			return fmt.Errorf("%w: line %d group key must be at most 120 characters", ErrPurchaseOrderInvalid, index+1)
		}
		if utf8.RuneCountInString(item.ParentDescription) > maxParentDescriptionLength {
			return fmt.Errorf("%w: line %d parent description must be at most %d characters",
				ErrPurchaseOrderInvalid, index+1, maxParentDescriptionLength)
		}
		if len(item.DescriptionLines) > maxDescriptionLines {
			return fmt.Errorf("%w: line %d has more than %d description lines",
				ErrPurchaseOrderInvalid, index+1, maxDescriptionLines)
		}
		for _, descriptionLine := range item.DescriptionLines {
			if utf8.RuneCountInString(descriptionLine) > maxDescriptionLineLength {
				return fmt.Errorf("%w: line %d description lines must be at most %d characters",
					ErrPurchaseOrderInvalid, index+1, maxDescriptionLineLength)
			}
		}
	}
	seenClientKeys := map[string]int{}
	for index, item := range input.Items {
		if item.ClientKey == "" {
			continue
		}
		if first, taken := seenClientKeys[item.ClientKey]; taken {
			return fmt.Errorf("%w: lines %d and %d claim the same client key %q",
				ErrPurchaseOrderInvalid, first+1, index+1, item.ClientKey)
		}
		seenClientKeys[item.ClientKey] = index
	}
	return nil
}

func isPurchaseOrderClientKey(key string) bool {
	if len(key) < 8 || len(key) > 120 {
		return false
	}
	return strings.HasPrefix(key, "client:")
}

func validateSavedPurchaseOrderUpdateInput(input PurchaseOrderUpdate, requireBusinessCategory bool) error {
	if err := validatePurchaseOrderUpdateInput(input); err != nil {
		return err
	}
	if requireBusinessCategory && strings.TrimSpace(input.BusinessCategory) == "" {
		return ErrPurchaseOrderBusinessCategoryRequired
	}
	if input.PONumber == "" {
		return fmt.Errorf(
			"%w: a saved purchase order needs its customer PO number", ErrPurchaseOrderIncomplete)
	}
	if len(input.Items) == 0 {
		return fmt.Errorf("%w: at least one valid item is required", ErrPurchaseOrderIncomplete)
	}
	return nil
}

func updatePurchaseOrderEditable(
	ctx context.Context,
	q purchaseOrderQuerier,
	schema, orgID string,
	input PurchaseOrderUpdate,
	calculation PurchaseOrderCalc,
	basis purchaseOrderBasis,
	confirmationRequested *bool,
	numberKey any,
	late lateValidityState,
) error {
	lateAcceptedAt, lateAcceptedBy, lateDaysPast, lateNote, lateReceived, lateValidUntil :=
		lateValiditySQLArgs(late)
	_, err := q.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.purchase_orders SET
			billing_address = $3,
			delivery_address = $4,
			ship_to_code = $5,
			contact_email = $6,
			contact_phone = $7,
			po_number = $8,
			po_number_key = $9,
			po_date = $10,
			received_date = COALESCE($11, received_date),
			requested_delivery_date = $12,
			payment_terms = $13,
			incoterms = $14,
			updated_by = $15,
			discount_percent = $16,
			subtotal_minor = $17,
			discount_minor = $18,
			ppn_bps = $19,
			ppn_minor = $20,
			adjustment_minor = $21,
			adjustment_reason = $22,
			grand_total_minor = $23,
			currency = $24,
			tax_zone = $25,
			tax_type = $26,
			service_category = $27,
			tax_category = $28,
			confirmation_requested = COALESCE($29::boolean, confirmation_requested),
			business_category = $30,
			late_validity_accepted_at = $31,
			late_validity_accepted_by = $32,
			late_validity_days_past = $33,
			late_validity_note = $34,
			late_validity_received_date = $35,
			late_validity_valid_until = $36,
			updated_at = NOW()
		WHERE id = $1 AND org_id = $2`, schema),
		input.ID, orgID, input.BillingAddress, input.DeliveryAddress,
		input.ShipToCode, input.ContactEmail, input.ContactPhone,
		nilIfEmptyString(input.PONumber), numberKey, dateOrNil(input.PODate),
		dateOrNil(input.ReceivedDate), dateOrNil(input.RequestedDeliveryDate),
		input.PaymentTerms, input.Incoterms, input.UpdatedBy,
		int16(0), calculation.SubtotalMinor,
		calculation.DiscountMinor, calculation.PpnBps, calculation.PpnMinor,
		int64(0), "",
		calculation.GrandTotalMinor, basis.Currency, basis.TaxZone,
		basis.TaxType, basis.ServiceCategory, basis.TaxCategory,
		confirmationRequested, input.BusinessCategory,
		lateAcceptedAt, lateAcceptedBy, lateDaysPast, lateNote,
		lateReceived, lateValidUntil,
	)
	if err != nil {
		if isSavedPurchaseOrderNumberConflict(err) {
			return ErrPurchaseOrderNumberTaken
		}
		return fmt.Errorf("update purchase order %d: %w", input.ID, err)
	}
	return nil
}

func basisFromLock(lock purchaseOrderWriteLock) purchaseOrderBasis {
	return purchaseOrderBasis{
		Currency:        lock.Currency,
		TaxZone:         lock.TaxZone,
		TaxType:         lock.TaxType,
		ServiceCategory: lock.ServiceCategory,
		TaxCategory:     lock.TaxCategory,
		PpnBps:          lock.PpnBps,
	}
}

func snapshotLineKind(kind string) string {
	if kind == PurchaseOrderLineKindExtra {
		return PurchaseOrderLineKindExtra
	}
	return PurchaseOrderLineKindQuotation
}

func insertPurchaseOrderCorrection(
	ctx context.Context,
	q purchaseOrderQuerier,
	schema string,
	order PurchaseOrder,
	orgID, kind, reason string,
	actor int64,
) (int64, error) {
	if actor < 1 {
		return 0, fmt.Errorf("%w: the actor is required", ErrPurchaseOrderInvalid)
	}
	attachment, err := loadActivePurchaseOrderAttachment(ctx, q, schema, orgID, order.ID)
	if err != nil {
		return 0, err
	}
	var attachmentVersion any
	var attachmentSHA, attachmentFilename any
	if attachment != nil {
		attachmentVersion = attachment.Version
		attachmentSHA = attachment.SHA256
		attachmentFilename = attachment.Filename
	}

	var snapshotQuotationID any = order.QuotationID
	var snapshotRevision any = order.SourceRevision
	var snapshotCustomerID any = order.CustomerID
	if order.SourceState != PurchaseOrderSourceStateLive {
		snapshotQuotationID = nil
		snapshotRevision = nil
		snapshotCustomerID = nil
	}

	var correctionID int64
	err = q.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_order_corrections (
			org_id, purchase_order_id, previous_version, resulting_version,
			kind, state, reason, actor,
			quotation_id, source_revision, quote_number, customer_id,
			customer_name, currency, tax_zone, tax_category,
			billing_address, delivery_address, ship_to_code, contact_email,
			contact_phone, po_number, po_date, received_date,
			requested_delivery_date, payment_terms, incoterms,
			discount_percent, subtotal_minor, discount_minor, ppn_bps,
			ppn_minor, adjustment_minor, adjustment_reason, grand_total_minor,
			attachment_version, attachment_sha256, attachment_filename,
			business_category
		) VALUES (
			$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,
			$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,
			$33,$34,$35,$36,$37,$38,$39
		) RETURNING id`, schema),
		orgID, order.ID, order.Version, order.Version+1, kind, order.State,
		reason, actor, snapshotQuotationID, snapshotRevision, order.QuoteNumber,
		snapshotCustomerID, order.CustomerName, order.Currency, order.TaxZone,
		order.TaxCategory, order.BillingAddress, order.DeliveryAddress,
		order.ShipToCode, order.ContactEmail, order.ContactPhone,
		nilIfEmptyString(order.PONumber), dateOrNil(order.PODate),
		order.ReceivedDate, dateOrNil(order.RequestedDeliveryDate),
		order.PaymentTerms, order.Incoterms, int16(0),
		order.SubtotalMinor, order.DiscountMinor, order.PpnBps, order.PpnMinor,
		int64(0), "", order.GrandTotalMinor,
		attachmentVersion, attachmentSHA, attachmentFilename,
		order.BusinessCategory,
	).Scan(&correctionID)
	if err != nil {
		return 0, fmt.Errorf("store purchase order correction snapshot: %w", err)
	}
	groupOrder := make(map[int64]int, len(order.AggregateGroups))
	for _, group := range order.AggregateGroups {
		if _, err := q.Exec(ctx, fmt.Sprintf(`
			INSERT INTO %s.purchase_order_correction_item_groups (
				org_id, correction_id, display_order, title, ordered_quantity_scaled,
				ordered_uom, show_children_to_customer
			) VALUES ($1,$2,$3,$4,$5,$6,$7)`, schema),
			orgID, correctionID, group.DisplayOrder, group.Title,
			group.OrderedQuantityScaled, group.OrderedUoM,
			group.ShowChildrenToCustomer,
		); err != nil {
			return 0, fmt.Errorf("store purchase order correction group %d: %w",
				group.DisplayOrder, err)
		}
		groupOrder[group.ID] = group.DisplayOrder
	}
	for index, item := range order.Items {
		lineNumber := item.LineNumber
		if lineNumber < 1 {
			lineNumber = index + 1
		}
		var aggregateGroupOrder any
		if item.AggregateGroupID != 0 {
			if displayOrder, known := groupOrder[item.AggregateGroupID]; known {
				aggregateGroupOrder = displayOrder
			}
		}
		if _, err := q.Exec(ctx, fmt.Sprintf(`
			INSERT INTO %s.purchase_order_correction_items (
				org_id, correction_id, line_number, description, quotation_item_no,
				quotation_sub_no, quantity_scaled, uom, unit_price_minor,
				discount_enabled, discount_percent, gross_minor, discount_minor,
				net_minor, group_key, parent_description, description_lines,
				aggregate_group_order, line_kind
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`, schema),
			orgID, correctionID, lineNumber, item.Description, item.QuotationItemNo,
			item.QuotationSubNo, item.QuantityScaled, item.UoM,
			item.UnitPriceMinor, item.DiscountEnabled, item.DiscountPercent,
			item.GrossMinor, item.DiscountMinor, item.NetMinor,
			item.GroupKey, item.ParentDescription,
			encodeDescriptionLines(item.DescriptionLines),
			aggregateGroupOrder,
			snapshotLineKind(item.LineKind),
		); err != nil {
			return 0, fmt.Errorf("store purchase order correction line %d: %w", lineNumber, err)
		}
	}
	return correctionID, nil
}

func loadActivePurchaseOrderAttachment(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, purchaseOrderID int64) (*PurchaseOrderCorrectionAttachment, error) {
	var attachment PurchaseOrderCorrectionAttachment
	err := q.QueryRow(ctx, fmt.Sprintf(`
		SELECT version, sha256, original_filename
		FROM %s.purchase_order_documents
		WHERE purchase_order_id = $1 AND org_id = $2 AND active`, schema), purchaseOrderID, orgID).Scan(
		&attachment.Version, &attachment.SHA256, &attachment.Filename)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read the active document of purchase order %d: %w", purchaseOrderID, err)
	}
	return &attachment, nil
}

func (s *Store) GetPurchaseOrderHistory(ctx context.Context, id int64) ([]PurchaseOrderCorrection, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	schema := s.configSchema()
	if err := requirePurchaseOrderInOrg(ctx, pool, schema, org.ID, id); err != nil {
		return nil, err
	}

	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT c.id, c.uuid::text, c.kind, c.state, c.reason, c.actor,
		       COALESCE(NULLIF(btrim(u.display_name), ''), u.email),
		       c.created_at, c.previous_version, c.resulting_version,
		       c.quotation_id, c.source_revision, c.quote_number, c.customer_id,
		       (c.quotation_id IS NULL),
		       c.customer_name, c.currency, c.tax_zone, c.tax_category,
		       c.business_category,
		       c.billing_address, c.delivery_address, c.ship_to_code,
		       c.contact_email, c.contact_phone, COALESCE(c.po_number, ''),
		       c.po_date, c.received_date, c.requested_delivery_date,
		       c.payment_terms, c.incoterms, c.discount_percent,
		       c.subtotal_minor, c.discount_minor, c.ppn_bps, c.ppn_minor,
		       c.adjustment_minor, c.adjustment_reason, c.grand_total_minor,
		       c.attachment_version, COALESCE(c.attachment_sha256, ''),
		       COALESCE(c.attachment_filename, '')
		FROM %s.purchase_order_corrections c
		JOIN %s.users u ON u.id = c.actor AND u.org_id = c.org_id
		WHERE c.purchase_order_id = $1 AND c.org_id = $2
		ORDER BY c.previous_version DESC`, schema, schema), id, org.ID)
	if err != nil {
		return nil, fmt.Errorf("load purchase order %d history: %w", id, err)
	}
	defer rows.Close()

	history := make([]PurchaseOrderCorrection, 0, 4)
	for rows.Next() {
		var entry PurchaseOrderCorrection
		var poDate, requestedDelivery pgtype.Date
		var attachmentVersion pgtype.Int4
		var quotationID pgtype.Int8
		var sourceRevision pgtype.Int2
		var customerID pgtype.Int8
		var attachmentSHA, attachmentFilename string
		if err := rows.Scan(
			&entry.ID, &entry.UUID, &entry.Kind, &entry.State, &entry.Reason,
			&entry.ActorID, &entry.ActorName, &entry.CreatedAt,
			&entry.PreviousVersion, &entry.ResultingVersion,
			&quotationID, &sourceRevision, &entry.QuoteNumber,
			&customerID, &entry.SourceMissing,
			&entry.CustomerName, &entry.Currency,
			&entry.TaxZone, &entry.TaxCategory, &entry.BusinessCategory,
			&entry.BillingAddress,
			&entry.DeliveryAddress, &entry.ShipToCode, &entry.ContactEmail,
			&entry.ContactPhone, &entry.PONumber, &poDate, &entry.ReceivedDate,
			&requestedDelivery, &entry.PaymentTerms, &entry.Incoterms,
			&entry.DiscountPercent, &entry.SubtotalMinor, &entry.DiscountMinor,
			&entry.PpnBps, &entry.PpnMinor, &entry.AdjustmentMinor,
			&entry.AdjustmentReason, &entry.GrandTotalMinor, &attachmentVersion,
			&attachmentSHA, &attachmentFilename,
		); err != nil {
			return nil, fmt.Errorf("scan purchase order %d history: %w", id, err)
		}
		if quotationID.Valid {
			entry.QuotationID = quotationID.Int64
		}
		if sourceRevision.Valid {
			entry.SourceRevision = sourceRevision.Int16
		}
		if customerID.Valid {
			entry.CustomerID = customerID.Int64
		}
		if poDate.Valid {
			value := poDate.Time
			entry.PODate = &value
		}
		if requestedDelivery.Valid {
			value := requestedDelivery.Time
			entry.RequestedDeliveryDate = &value
		}
		if attachmentVersion.Valid {
			entry.Attachment = &PurchaseOrderCorrectionAttachment{
				Version:  attachmentVersion.Int32,
				SHA256:   attachmentSHA,
				Filename: attachmentFilename,
			}
		}
		entry.Items = make([]PurchaseOrderCorrectionItem, 0, 4)
		history = append(history, entry)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate purchase order %d history: %w", id, err)
	}
	if len(history) == 0 {
		return history, nil
	}

	ids := make([]int64, len(history))
	for index := range history {
		ids[index] = history[index].ID
	}
	itemRows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT correction_id, line_number, description, quotation_item_no,
		       quotation_sub_no, quantity_scaled, uom, unit_price_minor,
		       discount_enabled, discount_percent, gross_minor, discount_minor,
		       net_minor, group_key, parent_description, description_lines,
		       aggregate_group_order, line_kind
		FROM %s.purchase_order_correction_items
		WHERE correction_id = ANY($1) AND org_id = $2
		ORDER BY correction_id, line_number`, schema), ids, org.ID)
	if err != nil {
		return nil, fmt.Errorf("load purchase order %d correction lines: %w", id, err)
	}
	defer itemRows.Close()
	byCorrection := make(map[int64][]PurchaseOrderCorrectionItem, len(history))
	for itemRows.Next() {
		var correctionID int64
		var item PurchaseOrderCorrectionItem
		var itemNo, subNo pgtype.Int4
		var groupOrder pgtype.Int4
		var descriptionLines []byte
		if err := itemRows.Scan(&correctionID, &item.LineNumber, &item.Description,
			&itemNo, &subNo, &item.QuantityScaled, &item.UoM, &item.UnitPriceMinor,
			&item.DiscountEnabled, &item.DiscountPercent, &item.GrossMinor,
			&item.DiscountMinor, &item.NetMinor, &item.GroupKey,
			&item.ParentDescription, &descriptionLines, &groupOrder,
			&item.LineKind); err != nil {
			return nil, fmt.Errorf("scan purchase order %d correction line: %w", id, err)
		}
		item.DescriptionLines = decodeDescriptionLines(descriptionLines)
		if groupOrder.Valid {
			item.AggregateGroupOrder = int(groupOrder.Int32)
		}
		if itemNo.Valid {
			value := int(itemNo.Int32)
			item.QuotationItemNo = &value
		}
		if subNo.Valid {
			value := int(subNo.Int32)
			item.QuotationSubNo = &value
		}
		byCorrection[correctionID] = append(byCorrection[correctionID], item)
	}
	if err := itemRows.Err(); err != nil {
		return nil, fmt.Errorf("iterate purchase order %d correction lines: %w", id, err)
	}
	for index := range history {
		if items, ok := byCorrection[history[index].ID]; ok {
			history[index].Items = items
		}
	}

	groupRows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT correction_id, display_order, title, ordered_quantity_scaled,
		       ordered_uom, show_children_to_customer
		FROM %s.purchase_order_correction_item_groups
		WHERE correction_id = ANY($1) AND org_id = $2
		ORDER BY correction_id, display_order`, schema), ids, org.ID)
	if err != nil {
		return nil, fmt.Errorf("load purchase order %d correction groups: %w", id, err)
	}
	defer groupRows.Close()
	groupsByCorrection := make(map[int64][]PurchaseOrderCorrectionGroup, len(history))
	for groupRows.Next() {
		var correctionID int64
		var group PurchaseOrderCorrectionGroup
		if err := groupRows.Scan(&correctionID, &group.DisplayOrder, &group.Title,
			&group.OrderedQuantityScaled, &group.OrderedUoM,
			&group.ShowChildrenToCustomer); err != nil {
			return nil, fmt.Errorf("scan purchase order %d correction group: %w", id, err)
		}
		groupsByCorrection[correctionID] = append(groupsByCorrection[correctionID], group)
	}
	if err := groupRows.Err(); err != nil {
		return nil, fmt.Errorf("iterate purchase order %d correction groups: %w", id, err)
	}
	for index := range history {
		history[index].Groups = groupsByCorrection[history[index].ID]
	}

	repairRows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT correction_id, previous_quotation_id, previous_source_revision,
		       previous_quote_number, previous_customer_id, previous_customer_name,
		       new_quotation_id, new_source_revision, new_quote_number,
		       new_customer_id, new_customer_name
		FROM %s.purchase_order_source_repairs
		WHERE correction_id = ANY($1) AND org_id = $2`, schema), ids, org.ID)
	if err != nil {
		return nil, fmt.Errorf("load purchase order %d repair links: %w", id, err)
	}
	defer repairRows.Close()
	repairs := make(map[int64]*PurchaseOrderSourceRepair, len(history))
	for repairRows.Next() {
		var correctionID int64
		var repair PurchaseOrderSourceRepair
		if err := repairRows.Scan(&correctionID,
			&repair.PreviousQuotationID, &repair.PreviousSourceRevision,
			&repair.PreviousQuoteNumber, &repair.PreviousCustomerID,
			&repair.PreviousCustomerName, &repair.NewQuotationID,
			&repair.NewSourceRevision, &repair.NewQuoteNumber,
			&repair.NewCustomerID, &repair.NewCustomerName,
		); err != nil {
			return nil, fmt.Errorf("scan purchase order %d repair link: %w", id, err)
		}
		repair.Decisions = make([]PurchaseOrderDecision, 0, 4)
		repairs[correctionID] = &repair
	}
	if err := repairRows.Err(); err != nil {
		return nil, fmt.Errorf("iterate purchase order %d repair links: %w", id, err)
	}

	if len(repairs) > 0 {
		decisionRows, err := pool.Query(ctx, fmt.Sprintf(`
			SELECT correction_id, key, choice
			FROM %s.purchase_order_source_repair_decisions
			WHERE correction_id = ANY($1) AND org_id = $2
			ORDER BY correction_id, key`, schema), ids, org.ID)
		if err != nil {
			return nil, fmt.Errorf("load purchase order %d repair choices: %w", id, err)
		}
		defer decisionRows.Close()
		for decisionRows.Next() {
			var correctionID int64
			var decision PurchaseOrderDecision
			if err := decisionRows.Scan(&correctionID, &decision.Key, &decision.Choice); err != nil {
				return nil, fmt.Errorf("scan purchase order %d repair choice: %w", id, err)
			}
			if repair, ok := repairs[correctionID]; ok {
				repair.Decisions = append(repair.Decisions, decision)
			}
		}
		if err := decisionRows.Err(); err != nil {
			return nil, fmt.Errorf("iterate purchase order %d repair choices: %w", id, err)
		}
	}
	for index := range history {
		history[index].Repair = repairs[history[index].ID]
	}
	return history, nil
}
