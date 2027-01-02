package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
)

const (
	PurchaseOrderDraftLinkTaxKeep   = "keep"
	PurchaseOrderDraftLinkTaxSource = "source"
)

var (
	ErrPurchaseOrderDraftLinkNotEligible       = errors.New("only a draft without a live source can be linked")
	ErrPurchaseOrderDraftLinkTaxChoiceRequired = errors.New("choose whether to keep the draft tax basis or use the source revision's")
)

type PurchaseOrderDraftLinkInput struct {
	ID                  int64
	ExpectedVersion     int64
	QuotationID         int64
	RevisionNumber      int16
	Decisions           []PurchaseOrderDecision
	AcknowledgedMissing []string
	AcknowledgedExtra   []int
	UpdatedBy           int64
	TaxChoice           string
	AcceptPastValidity  bool
	LateValidityNote    string
}

type PurchaseOrderDraftTaxBasis struct {
	TaxZone         string
	TaxType         string
	ServiceCategory string
	TaxCategory     string
	PpnBps          int16
}

type PurchaseOrderDraftLinkReview struct {
	PurchaseOrderReview
	DraftTax          PurchaseOrderDraftTaxBasis
	SourceTax         PurchaseOrderDraftTaxBasis
	TaxChoiceRequired bool
}

func taxBasisFromOrder(order PurchaseOrder) PurchaseOrderDraftTaxBasis {
	return PurchaseOrderDraftTaxBasis{
		TaxZone:         order.TaxZone,
		TaxType:         order.TaxType,
		ServiceCategory: order.ServiceCategory,
		TaxCategory:     order.TaxCategory,
		PpnBps:          order.PpnBps,
	}
}

func taxBasisFromSource(source PurchaseOrderSource) (PurchaseOrderDraftTaxBasis, error) {
	ppnBps, err := PurchaseOrderPPNBps(
		source.TaxZone, source.TaxType, source.ServiceCategory, source.TaxCategory)
	if err != nil {
		return PurchaseOrderDraftTaxBasis{}, err
	}
	return PurchaseOrderDraftTaxBasis{
		TaxZone:         source.TaxZone,
		TaxType:         source.TaxType,
		ServiceCategory: source.ServiceCategory,
		TaxCategory:     source.TaxCategory,
		PpnBps:          ppnBps,
	}, nil
}

func taxBasisDiffers(a, b PurchaseOrderDraftTaxBasis) bool {
	return strings.TrimSpace(a.TaxZone) != strings.TrimSpace(b.TaxZone) ||
		strings.TrimSpace(a.TaxType) != strings.TrimSpace(b.TaxType) ||
		strings.TrimSpace(a.ServiceCategory) != strings.TrimSpace(b.ServiceCategory) ||
		strings.TrimSpace(a.TaxCategory) != strings.TrimSpace(b.TaxCategory)
}

func (s *Store) PreviewPurchaseOrderDraftLink(
	ctx context.Context, id, quotationID int64, revision int16,
) (PurchaseOrderDraftLinkReview, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrderDraftLinkReview{}, err
	}
	if id < 1 {
		return PurchaseOrderDraftLinkReview{}, ErrPurchaseOrderNotFound
	}
	if quotationID < 1 || revision < 0 {
		return PurchaseOrderDraftLinkReview{}, fmt.Errorf("%w: invalid target quotation revision", ErrPurchaseOrderInvalid)
	}
	pool, err := s.poolOrError()
	if err != nil {
		return PurchaseOrderDraftLinkReview{}, err
	}
	schema := s.configSchema()

	order, err := getPurchaseOrder(ctx, pool, schema, org.ID, id)
	if err != nil {
		return PurchaseOrderDraftLinkReview{}, err
	}
	if order.State != PurchaseOrderStateDraft {
		return PurchaseOrderDraftLinkReview{}, ErrPurchaseOrderNotDraft
	}
	if order.SourceState == PurchaseOrderSourceStateLive {
		return PurchaseOrderDraftLinkReview{}, ErrPurchaseOrderDraftLinkNotEligible
	}
	source, err := loadPurchaseOrderSourceDetail(ctx, pool, schema, org.ID, quotationID, revision)
	if err != nil {
		return PurchaseOrderDraftLinkReview{}, err
	}
	if source.DiscountPercent > 0 {
		return PurchaseOrderDraftLinkReview{}, ErrPurchaseOrderLegacyHeaderDiscount
	}
	availability, err := getQuotationAvailability(
		ctx, pool, schema, org.ID, quotationID, revision)
	if err != nil {
		return PurchaseOrderDraftLinkReview{}, err
	}
	if availability.Closed {
		return PurchaseOrderDraftLinkReview{}, ErrQuotationClosed
	}
	pastValidity, validUntil, daysPastValidity :=
		lateValidityWarning(order.ReceivedDate, availability)
	documentState, err := purchaseOrderDocumentState(ctx, pool, schema, org.ID, order.ID)
	if err != nil {
		return PurchaseOrderDraftLinkReview{}, err
	}
	draftTax := taxBasisFromOrder(order)
	sourceTax, err := taxBasisFromSource(source)
	if err != nil {
		return PurchaseOrderDraftLinkReview{}, err
	}
	return PurchaseOrderDraftLinkReview{
		PurchaseOrderReview: PurchaseOrderReview{
			Order:            order,
			Source:           source,
			DocumentState:    documentState,
			PastValidity:     pastValidity,
			ValidUntil:       validUntil,
			DaysPastValidity: daysPastValidity,
		},
		DraftTax:          draftTax,
		SourceTax:         sourceTax,
		TaxChoiceRequired: taxBasisDiffers(draftTax, sourceTax),
	}, nil
}

func (s *Store) LinkPurchaseOrderDraftSource(ctx context.Context, input PurchaseOrderDraftLinkInput) (PurchaseOrder, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if input.ID < 1 {
		return PurchaseOrder{}, ErrPurchaseOrderNotFound
	}
	if input.QuotationID < 1 || input.RevisionNumber < 0 {
		return PurchaseOrder{}, fmt.Errorf("%w: invalid target quotation revision", ErrPurchaseOrderInvalid)
	}
	if input.UpdatedBy < 1 {
		return PurchaseOrder{}, fmt.Errorf("%w: the actor is required", ErrPurchaseOrderInvalid)
	}
	taxChoice := strings.TrimSpace(input.TaxChoice)

	pool, err := s.poolOrError()
	if err != nil {
		return PurchaseOrder{}, err
	}
	schema := s.configSchema()

	tx, err := pool.Begin(ctx)
	if err != nil {
		return PurchaseOrder{}, fmt.Errorf("begin draft source link: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if err := lockQuotationForAllocation(ctx, tx, schema, org.ID, input.QuotationID); err != nil {
		return PurchaseOrder{}, err
	}
	peekedQuotationID, err := peekPurchaseOrderQuotationID(ctx, tx, schema, org.ID, input.ID)
	if err != nil {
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
	if lock.SourceState == PurchaseOrderSourceStateLive {
		return PurchaseOrder{}, ErrPurchaseOrderDraftLinkNotEligible
	}
	stored, err := getPurchaseOrder(ctx, tx, schema, org.ID, input.ID)
	if err != nil {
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
	availability, err := getQuotationAvailability(
		ctx, tx, schema, org.ID, input.QuotationID, input.RevisionNumber)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if availability.Closed {
		return PurchaseOrder{}, ErrQuotationClosed
	}
	lateState, err := resolveLateValidity(
		lateValidityStateFromLock(lock), normalizeDate(&stored.ReceivedDate), availability,
		input.UpdatedBy, input.AcceptPastValidity, input.LateValidityNote, time.Now())
	if err != nil {
		return PurchaseOrder{}, err
	}
	lateAcceptedAt, lateAcceptedBy, lateDaysPast, lateNote, lateReceived, lateValidUntil :=
		lateValiditySQLArgs(lateState)
	if lock.Currency != source.Currency {
		return PurchaseOrder{}, fmt.Errorf("%w: record is %q, revision is %q",
			ErrPurchaseOrderSourceCurrencyMismatch, lock.Currency, source.Currency)
	}

	draftTax := taxBasisFromOrder(stored)
	sourceTax, err := taxBasisFromSource(source)
	if err != nil {
		return PurchaseOrder{}, err
	}
	basis := draftTax
	switch taxChoice {
	case "":
		if taxBasisDiffers(draftTax, sourceTax) {
			return PurchaseOrder{}, ErrPurchaseOrderDraftLinkTaxChoiceRequired
		}
	case PurchaseOrderDraftLinkTaxKeep:
	case PurchaseOrderDraftLinkTaxSource:
		basis = sourceTax
	default:
		return PurchaseOrder{}, fmt.Errorf(
			"%w: the tax choice must be %q or %q",
			ErrPurchaseOrderInvalid, PurchaseOrderDraftLinkTaxKeep, PurchaseOrderDraftLinkTaxSource)
	}
	ppnBps, err := PurchaseOrderPPNBps(basis.TaxZone, basis.TaxType, basis.ServiceCategory, basis.TaxCategory)
	if err != nil {
		return PurchaseOrder{}, err
	}

	if err := validatePurchaseOrderReferences(ctx, tx, schema, org.ID,
		source.QuotationID, source.RevisionNumber, stored.Items); err != nil {
		return PurchaseOrder{}, err
	}
	lines, calculation, err := calculatePurchaseOrderLines(
		stored.Items, stored.DiscountPercent, stored.AdjustmentMinor,
		stored.AdjustmentReason, ppnBps)
	if err != nil {
		return PurchaseOrder{}, err
	}
	comparison := ComparePurchaseOrder(source, PurchaseOrderReviewState{
		PaymentTerms:    stored.PaymentTerms,
		Incoterms:       stored.Incoterms,
		DiscountPercent: stored.DiscountPercent,
		Lines:           lines,
	})
	if err := ValidatePurchaseOrderDecisions(
		comparison, input.Decisions, input.AcknowledgedMissing, input.AcknowledgedExtra); err != nil {
		return PurchaseOrder{}, err
	}

	customerName := source.CustomerName
	billingAddress := stored.BillingAddress

	tag, err := tx.Exec(ctx, fmt.Sprintf(`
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
			tax_zone = $8,
			tax_type = $9,
			service_category = $10,
			tax_category = $11,
			ppn_bps = $12,
			subtotal_minor = $13,
			discount_minor = $14,
			ppn_minor = $15,
			adjustment_minor = $16,
			adjustment_reason = $17,
			grand_total_minor = $18,
			printed_subtotal_minor = $19,
			printed_discount_minor = $20,
			printed_ppn_minor = $21,
			printed_grand_total_minor = $22,
			updated_by = $23,
			late_validity_accepted_at = $24,
			late_validity_accepted_by = $25,
			late_validity_days_past = $26,
			late_validity_note = $27,
			late_validity_received_date = $28,
			late_validity_valid_until = $29,
			updated_at = NOW()
		WHERE id = $1 AND org_id = $2 AND state = 'draft' AND quotation_id IS NULL`, schema),
		stored.ID, org.ID, source.QuotationID, source.RevisionNumber,
		source.CustomerID, customerName, billingAddress,
		basis.TaxZone, basis.TaxType, basis.ServiceCategory, basis.TaxCategory,
		calculation.PpnBps, calculation.SubtotalMinor, calculation.DiscountMinor,
		calculation.PpnMinor, calculation.AdjustmentMinor,
		calculation.AdjustmentReason, calculation.GrandTotalMinor,
		source.PrintedSubtotalMinor, source.PrintedDiscountMinor,
		source.PrintedPpnMinor, source.PrintedGrandTotalMinor, input.UpdatedBy,
		lateAcceptedAt, lateAcceptedBy, lateDaysPast, lateNote,
		lateReceived, lateValidUntil,
	)
	if err != nil {
		if mapped := purchaseOrderRepairConflict(err); mapped != nil {
			return PurchaseOrder{}, mapped
		}
		return PurchaseOrder{}, fmt.Errorf("link purchase order %d source: %w", input.ID, err)
	}
	if tag.RowsAffected() != 1 {
		return PurchaseOrder{}, ErrPurchaseOrderNotDraft
	}
	if err := replacePurchaseOrderAllocations(
		ctx, tx, schema, org.ID, stored.ID, source, stored.Items, false); err != nil {
		return PurchaseOrder{}, err
	}

	generation, err := nextReconciliationGeneration(ctx, tx, schema, org.ID, stored.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := deactivateReconciliationSessionsTx(ctx, tx, schema, org.ID, stored.ID); err != nil {
		return PurchaseOrder{}, err
	}
	sessionID, err := createReconciliationSessionTx(ctx, tx, schema, org.ID, stored.ID,
		source.QuotationID, source.RevisionNumber, source.RevisionID, generation,
		input.UpdatedBy, lock.Version+1)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := seedReconciliationLineIdentitiesTx(ctx, tx, schema, org.ID, sessionID, stored.Items); err != nil {
		return PurchaseOrder{}, err
	}
	poTriple := reconciliationTaxTriple(basis.TaxZone, basis.TaxType, basis.ServiceCategory, basis.TaxCategory)
	sourceTriple := reconciliationTaxTriple(sourceTax.TaxZone, sourceTax.TaxType, sourceTax.ServiceCategory, sourceTax.TaxCategory)
	resolution := POReconciliationResolutionKeptPO
	if taxChoice == PurchaseOrderDraftLinkTaxSource {
		resolution = POReconciliationResolutionUsedQuote
	}
	if err := seedLinkTaxBasisItemTx(ctx, tx, schema, org.ID, sessionID, stored.ID,
		poTriple, sourceTriple, resolution, input.UpdatedBy); err != nil {
		return PurchaseOrder{}, err
	}

	linked, err := getPurchaseOrder(ctx, tx, schema, org.ID, input.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := markStaleApprovalsTx(ctx, tx, schema, org.ID,
		ApprovalDocPurchaseOrder, linked.ID, HashPurchaseOrder(linked)); err != nil {
		return PurchaseOrder{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return PurchaseOrder{}, fmt.Errorf("commit draft source link: %w", err)
	}
	return linked, nil
}
