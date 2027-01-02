package store

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const (
	PurchaseOrderCorrectionKindSourceRepair = "source_repair"
	maxRepairReasonLength                   = 500
)

var (
	ErrPurchaseOrderRepairForbidden            = errors.New("repairing a purchase order source link requires an administrator")
	ErrPurchaseOrderRepairReasonRequired       = errors.New("a source repair needs a reason")
	ErrPurchaseOrderSourceUnchanged            = errors.New("the purchase order already follows that quotation revision")
	ErrPurchaseOrderConfirmationCustomerLocked = errors.New("a purchase order with an assigned confirmation number cannot move to another customer")
)

type PurchaseOrderSourceRepairInput struct {
	PurchaseOrderUpdate
	Reason              string
	QuotationID         int64
	RevisionNumber      int16
	Decisions           []PurchaseOrderDecision
	AcknowledgedMissing []string
	AcknowledgedExtra   []int
}

type PurchaseOrderSourceRepair struct {
	PreviousQuoteNumber    string
	PreviousCustomerName   string
	NewQuoteNumber         string
	NewCustomerName        string
	Decisions              []PurchaseOrderDecision
	PreviousQuotationID    int64
	PreviousSourceRevision int16
	PreviousCustomerID     int64
	NewQuotationID         int64
	NewSourceRevision      int16
	NewCustomerID          int64
}

func (s *Store) RepairPurchaseOrderSource(ctx context.Context, input PurchaseOrderSourceRepairInput) (PurchaseOrder, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if input.ID < 1 {
		return PurchaseOrder{}, ErrPurchaseOrderNotFound
	}
	if input.QuotationID < 1 {
		return PurchaseOrder{}, fmt.Errorf("%w: a target quotation is required", ErrPurchaseOrderInvalid)
	}
	if input.RevisionNumber < 0 {
		return PurchaseOrder{}, fmt.Errorf("%w: the target revision must not be negative", ErrPurchaseOrderInvalid)
	}
	input.PONumber = strings.TrimSpace(input.PONumber)
	input.PaymentTerms = strings.TrimSpace(input.PaymentTerms)
	input.Incoterms = strings.TrimSpace(input.Incoterms)
	input.Reason = strings.TrimSpace(input.Reason)
	if input.Reason == "" {
		return PurchaseOrder{}, ErrPurchaseOrderRepairReasonRequired
	}
	if utf8.RuneCountInString(input.Reason) > maxRepairReasonLength {
		return PurchaseOrder{}, fmt.Errorf(
			"%w: the repair reason must be at most %d characters",
			ErrPurchaseOrderInvalid, maxRepairReasonLength)
	}
	category, err := NormalizePurchaseOrderBusinessCategory(input.BusinessCategory)
	if err != nil {
		return PurchaseOrder{}, err
	}
	input.BusinessCategory = category
	if err := validateSavedPurchaseOrderUpdateInput(input.PurchaseOrderUpdate, false); err != nil {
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
		return PurchaseOrder{}, fmt.Errorf("begin purchase order source repair: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if err := requirePurchaseOrderRepairAdmin(ctx, tx, schema, org.ID, input.UpdatedBy); err != nil {
		return PurchaseOrder{}, err
	}
	peekedQuotationID, err := peekPurchaseOrderQuotationID(ctx, tx, schema, org.ID, input.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}
	quotationIDs := make([]int64, 0, 2)
	if peekedQuotationID > 0 {
		quotationIDs = append(quotationIDs, peekedQuotationID)
	}
	if input.QuotationID > 0 && input.QuotationID != peekedQuotationID {
		quotationIDs = append(quotationIDs, input.QuotationID)
	}
	sort.Slice(quotationIDs, func(i, j int) bool { return quotationIDs[i] < quotationIDs[j] })
	for _, quotationID := range quotationIDs {
		if err := lockQuotationForAllocation(ctx, tx, schema, org.ID, quotationID); err != nil {
			return PurchaseOrder{}, err
		}
	}
	lock, err := lockPurchaseOrderWrite(ctx, tx, schema, org.ID, input.ID,
		input.ExpectedVersion, PurchaseOrderStateSaved)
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
	stored, err := getPurchaseOrder(ctx, tx, schema, org.ID, input.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if input.BusinessCategory == "" {
		input.BusinessCategory = stored.BusinessCategory
	}
	if err := s.enforceStrictPurchaseOrderSave(ctx, tx, org.ID, input.ID, input.PurchaseOrderUpdate); err != nil {
		return PurchaseOrder{}, err
	}

	source, err := loadPurchaseOrderSourceDetail(ctx, tx, schema, org.ID,
		input.QuotationID, input.RevisionNumber)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if source.DiscountPercent > 0 {
		return PurchaseOrder{}, ErrPurchaseOrderLegacyHeaderDiscount
	}
	if err := checkPurchaseOrderRepairTarget(ctx, tx, schema, org.ID, stored, source); err != nil {
		return PurchaseOrder{}, err
	}
	availability, err := getQuotationAvailability(
		ctx, tx, schema, org.ID, source.QuotationID, source.RevisionNumber)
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

	for index := range input.Items {
		input.Items[index].LineNumber = index + 1
	}
	if err := validatePurchaseOrderReferences(ctx, tx, schema, org.ID,
		source.QuotationID, source.RevisionNumber, input.Items); err != nil {
		return PurchaseOrder{}, err
	}
	ppnBps, err := PurchaseOrderPPNBps(
		source.TaxZone, source.TaxType, source.ServiceCategory, source.TaxCategory)
	if err != nil {
		return PurchaseOrder{}, err
	}
	lines, calculation, err := calculatePurchaseOrderLines(
		input.Items, input.DiscountPercent, input.AdjustmentMinor,
		input.AdjustmentReason, ppnBps)
	if err != nil {
		return PurchaseOrder{}, err
	}
	comparison := ComparePurchaseOrder(source, PurchaseOrderReviewState{
		PaymentTerms:    input.PaymentTerms,
		Incoterms:       input.Incoterms,
		DiscountPercent: input.DiscountPercent,
		Lines:           lines,
	})
	if err := validatePurchaseOrderDecisionsStrict(
		comparison, input.Decisions, input.AcknowledgedMissing, input.AcknowledgedExtra); err != nil {
		return PurchaseOrder{}, err
	}

	oldIdentities, err := loadLatestReconciliationIdentitiesTx(ctx, tx, schema, org.ID, stored.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}

	correctionID, err := insertPurchaseOrderCorrection(ctx, tx, schema, stored, org.ID,
		PurchaseOrderCorrectionKindSourceRepair, input.Reason, input.UpdatedBy)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := insertPurchaseOrderSourceRepair(ctx, tx, schema, org.ID, correctionID,
		stored, source, comparison, input.Decisions); err != nil {
		return PurchaseOrder{}, err
	}
	if err := snapshotPurchaseOrderCorrectionAllocations(
		ctx, tx, schema, org.ID, correctionID, input.ID); err != nil {
		return PurchaseOrder{}, err
	}

	customerChanged := source.CustomerID != stored.CustomerID
	customerName := stored.CustomerName
	billingAddress := input.BillingAddress
	if customerChanged {
		customerName = source.CustomerName
		billingAddress = source.BillingAddress
	}
	numberKey := PurchaseOrderNumberKey(input.PONumber)
	lateAcceptedAt, lateAcceptedBy, lateDaysPast, lateNote, lateReceived, lateValidUntil :=
		lateValiditySQLArgs(lateState)
	var resultingVersion int64
	err = tx.QueryRow(ctx, fmt.Sprintf(`
		UPDATE %s.purchase_orders SET
			quotation_id = $3,
			source_revision = $4,
			former_quotation_id = NULL,
			former_quotation_uuid = NULL,
			former_quote_number = NULL,
			former_source_revision = NULL,
			customer_id = $5,
			customer_name = $6,
			billing_address = $7,
			delivery_address = $8,
			ship_to_code = $9,
			contact_email = $10,
			contact_phone = $11,
			po_number = $12,
			po_number_key = $13,
			po_date = $14,
			received_date = COALESCE($15, received_date),
			requested_delivery_date = $16,
			payment_terms = $17,
			incoterms = $18,
			tax_zone = $19,
			tax_category = $20,
			ppn_bps = $21,
			discount_percent = $22,
			subtotal_minor = $23,
			discount_minor = $24,
			ppn_minor = $25,
			adjustment_minor = $26,
			adjustment_reason = $27,
			grand_total_minor = $28,
			printed_subtotal_minor = $29,
			printed_discount_minor = $30,
			printed_ppn_minor = $31,
			printed_grand_total_minor = $32,
			tax_type = $34,
			service_category = $35,
			business_category = $36,
			late_validity_accepted_at = $37,
			late_validity_accepted_by = $38,
			late_validity_days_past = $39,
			late_validity_note = $40,
			late_validity_received_date = $41,
			late_validity_valid_until = $42,
			updated_by = $33,
			updated_at = NOW()
		WHERE id = $1 AND org_id = $2 AND state = 'saved'
		RETURNING version`, schema),
		input.ID, org.ID, source.QuotationID, source.RevisionNumber,
		source.CustomerID, customerName,
		billingAddress, input.DeliveryAddress, input.ShipToCode,
		input.ContactEmail, input.ContactPhone, input.PONumber, numberKey,
		dateOrNil(input.PODate), dateOrNil(input.ReceivedDate),
		dateOrNil(input.RequestedDeliveryDate), input.PaymentTerms, input.Incoterms,
		source.TaxZone, source.TaxCategory, calculation.PpnBps,
		input.DiscountPercent, calculation.SubtotalMinor, calculation.DiscountMinor,
		calculation.PpnMinor, calculation.AdjustmentMinor,
		calculation.AdjustmentReason, calculation.GrandTotalMinor,
		source.PrintedSubtotalMinor, source.PrintedDiscountMinor,
		source.PrintedPpnMinor, source.PrintedGrandTotalMinor, input.UpdatedBy,
		source.TaxType, source.ServiceCategory, input.BusinessCategory,
		lateAcceptedAt, lateAcceptedBy, lateDaysPast, lateNote,
		lateReceived, lateValidUntil,
	).Scan(&resultingVersion)
	if err != nil {
		if mapped := purchaseOrderRepairConflict(err); mapped != nil {
			return PurchaseOrder{}, mapped
		}
		if errors.Is(err, pgx.ErrNoRows) {
			return PurchaseOrder{}, ErrPurchaseOrderNotSaved
		}
		return PurchaseOrder{}, fmt.Errorf("repair purchase order %d source: %w", input.ID, err)
	}
	kept, removed, err := replacePurchaseOrderItems(ctx, tx, schema, org.ID, input.ID, lines)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := replacePurchaseOrderItemGroups(
		ctx, tx, schema, org.ID, input.ID, input.AggregateGroups, kept); err != nil {
		return PurchaseOrder{}, err
	}
	if err := replacePurchaseOrderAllocations(
		ctx, tx, schema, org.ID, input.ID, source, kept, false); err != nil {
		return PurchaseOrder{}, err
	}

	now := time.Now().UTC()
	seed, err := buildRepairReconciliationSeed(
		stored, lines, kept, removed, oldIdentities, source,
		repairHeaders{
			PaymentTerms:    input.PaymentTerms,
			Incoterms:       input.Incoterms,
			DiscountPercent: input.DiscountPercent,
		},
		input.Decisions, input.AcknowledgedMissing, input.AcknowledgedExtra,
		input.UpdatedBy, now,
	)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := deactivateReconciliationSessionsTx(ctx, tx, schema, org.ID, stored.ID); err != nil {
		return PurchaseOrder{}, err
	}
	generation, err := nextReconciliationGeneration(ctx, tx, schema, org.ID, stored.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}
	sessionID, err := insertTerminalReconciliationSessionTx(ctx, tx, schema, org.ID,
		stored.ID, source, generation, resultingVersion, seed.Identities,
		correctionID, input.UpdatedBy)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := insertRepairReconciliationItemsTx(ctx, tx, schema, org.ID,
		stored.ID, sessionID, seed.Items); err != nil {
		return PurchaseOrder{}, err
	}

	repaired, err := getPurchaseOrder(ctx, tx, schema, org.ID, input.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return PurchaseOrder{}, fmt.Errorf("commit purchase order source repair: %w", err)
	}
	return repaired, nil
}

func requirePurchaseOrderRepairAdmin(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, userID int64) error {
	if userID < 1 {
		return ErrPurchaseOrderRepairForbidden
	}
	var role string
	var active bool
	err := q.QueryRow(ctx, fmt.Sprintf(
		`SELECT role, is_active FROM %s.users WHERE id = $1 AND org_id = $2`, schema), userID, orgID).Scan(&role, &active)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrPurchaseOrderRepairForbidden
	}
	if err != nil {
		return fmt.Errorf("read the actor of purchase order repair: %w", err)
	}
	if role != "admin" || !active {
		return ErrPurchaseOrderRepairForbidden
	}
	return nil
}

func checkPurchaseOrderRepairTarget(
	ctx context.Context,
	q purchaseOrderQuerier,
	schema, orgID string,
	order PurchaseOrder,
	source PurchaseOrderSource,
) error {
	if !order.SourceMissing &&
		order.QuotationID == source.QuotationID &&
		order.SourceRevision == source.RevisionNumber {
		return ErrPurchaseOrderSourceUnchanged
	}
	if order.Currency != source.Currency {
		return fmt.Errorf("%w: record is %q, revision is %q",
			ErrPurchaseOrderSourceCurrencyMismatch, order.Currency, source.Currency)
	}
	if source.CustomerID != order.CustomerID && order.ConfirmationNumber != nil {
		return ErrPurchaseOrderConfirmationCustomerLocked
	}
	return nil
}

func insertPurchaseOrderSourceRepair(
	ctx context.Context,
	q purchaseOrderQuerier,
	schema, orgID string,
	correctionID int64,
	stored PurchaseOrder,
	source PurchaseOrderSource,
	comparison PurchaseOrderComparison,
	decisions []PurchaseOrderDecision,
) error {
	if _, err := q.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.purchase_order_source_repairs (
			org_id, correction_id, previous_quotation_id, previous_source_revision,
			previous_quote_number, previous_customer_id, previous_customer_name,
			new_quotation_id, new_source_revision, new_quote_number,
			new_customer_id, new_customer_name
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, schema),
		orgID, correctionID, stored.QuotationID, stored.SourceRevision,
		stored.QuoteNumber, stored.CustomerID, stored.CustomerName,
		source.QuotationID, source.RevisionNumber, source.QuoteNumber,
		source.CustomerID, source.CustomerName,
	); err != nil {
		return fmt.Errorf("store purchase order source repair link: %w", err)
	}

	_ = comparison
	for _, decision := range decisions {
		if _, err := q.Exec(ctx, fmt.Sprintf(`
			INSERT INTO %s.purchase_order_source_repair_decisions (
				org_id, correction_id, key, choice
			) VALUES ($1,$2,$3,$4)`, schema),
			orgID, correctionID, decision.Key, decision.Choice,
		); err != nil {
			return fmt.Errorf("store purchase order source repair decision %q: %w", decision.Key, err)
		}
	}
	return nil
}

func purchaseOrderRepairConflict(err error) error {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		return nil
	}
	switch pgErr.ConstraintName {
	case "purchase_orders_saved_number_idx":
		return ErrPurchaseOrderNumberTaken
	}
	return nil
}

func (s *Store) ReviewPurchaseOrderSource(ctx context.Context, id, quotationID int64, revision int16) (PurchaseOrderReview, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrderReview{}, err
	}
	if id < 1 {
		return PurchaseOrderReview{}, ErrPurchaseOrderNotFound
	}
	if quotationID < 1 || revision < 0 {
		return PurchaseOrderReview{}, fmt.Errorf("%w: invalid target quotation revision", ErrPurchaseOrderInvalid)
	}
	pool, err := s.poolOrError()
	if err != nil {
		return PurchaseOrderReview{}, err
	}
	schema := s.configSchema()

	order, err := getPurchaseOrder(ctx, pool, schema, org.ID, id)
	if err != nil {
		return PurchaseOrderReview{}, err
	}
	if order.State != PurchaseOrderStateSaved {
		return PurchaseOrderReview{}, ErrPurchaseOrderNotSaved
	}
	source, err := loadPurchaseOrderSourceDetail(ctx, pool, schema, org.ID, quotationID, revision)
	if err != nil {
		return PurchaseOrderReview{}, err
	}
	if source.DiscountPercent > 0 {
		return PurchaseOrderReview{}, ErrPurchaseOrderLegacyHeaderDiscount
	}
	if err := checkPurchaseOrderRepairTarget(ctx, pool, schema, org.ID, order, source); err != nil {
		return PurchaseOrderReview{}, err
	}
	documentState, err := purchaseOrderDocumentState(ctx, pool, schema, org.ID, order.ID)
	if err != nil {
		return PurchaseOrderReview{}, err
	}
	review := PurchaseOrderReview{
		Order:         order,
		Source:        source,
		DocumentState: documentState,
	}
	if availability, err := getQuotationAvailability(
		ctx, pool, schema, org.ID, source.QuotationID, source.RevisionNumber); err == nil {
		review.PastValidity, review.ValidUntil, review.DaysPastValidity =
			lateValidityWarning(order.ReceivedDate, availability)
	}
	return review, nil
}
