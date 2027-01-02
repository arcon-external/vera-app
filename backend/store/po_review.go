package store

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5/pgconn"
)

const (
	PurchaseOrderChoicePO        = "po"
	PurchaseOrderChoiceQuotation = "quotation"
)

type PurchaseOrderSourceLine struct {
	QuotationItemNo      int
	QuotationSubNo       *int
	Description          string
	UoM                  string
	QuantityScaled       int64
	UnitPriceMinor       int64
	DiscountEnabled      bool
	DiscountPercent      int16
	ParentDescription    string
	GroupKey             string
	DescriptionLines     []string
	QuotedUnitPriceMinor int64
	costUnitMinor        int64
}

func (line PurchaseOrderSourceLine) Label() string {
	if line.QuotationSubNo == nil {
		return strconv.Itoa(line.QuotationItemNo)
	}
	return fmt.Sprintf("%d.%d", line.QuotationItemNo, *line.QuotationSubNo)
}

type PurchaseOrderSource struct {
	QuoteNumber            string
	CustomerName           string
	Currency               string
	PaymentTerms           string
	Incoterms              string
	BillingAddress         string
	TaxZone                string
	TaxCategory            string
	TaxType                string
	ServiceCategory        string
	PrintedSubtotalMinor   int64
	PrintedDiscountMinor   int64
	PrintedPpnMinor        int64
	PrintedGrandTotalMinor int64
	Lines                  []PurchaseOrderSourceLine
	CustomerID             int64
	QuotationID            int64
	RevisionID             int64
	RevisionNumber         int16
	DiscountPercent        int16
}

func (source PurchaseOrderSource) SemanticTaxTriple() (zone, taxType, serviceCategory string) {
	triple := reconciliationTaxTriple(source.TaxZone, source.TaxType, source.ServiceCategory, source.TaxCategory)
	return triple.TaxZone, triple.TaxType, triple.ServiceCategory
}

type PurchaseOrderReviewState struct {
	PaymentTerms    string
	Incoterms       string
	DiscountPercent int16
	Lines           []PurchaseOrderItem
}

type PurchaseOrderDifference struct {
	Key         string
	Label       string
	POValue     string
	SourceValue string
}

type PurchaseOrderComparison struct {
	Missing              []PurchaseOrderSourceLine
	ExtraLineNumbers     []int
	DuplicateLineNumbers []int
	Differences          []PurchaseOrderDifference
	ComparableKeys       []string
}

type purchaseOrderPair struct {
	sourceIndex int
	line        PurchaseOrderItem
}

func ComparePurchaseOrder(source PurchaseOrderSource, entered PurchaseOrderReviewState) PurchaseOrderComparison {
	byRef := make(map[string]int, len(source.Lines))
	for index, line := range source.Lines {
		byRef[line.Label()] = index
	}
	claimedBy := make(map[int]int, len(source.Lines))
	comparison := PurchaseOrderComparison{
		Missing:              make([]PurchaseOrderSourceLine, 0),
		ExtraLineNumbers:     make([]int, 0),
		DuplicateLineNumbers: make([]int, 0),
		Differences:          make([]PurchaseOrderDifference, 0),
		ComparableKeys:       make([]string, 0, len(entered.Lines)*5+2),
	}
	comparison.ComparableKeys = append(comparison.ComparableKeys,
		"header:paymentTerms", "header:incoterms")

	pairs := make([]purchaseOrderPair, 0, len(entered.Lines))
	for _, line := range entered.Lines {
		if line.QuotationItemNo == nil {
			comparison.ExtraLineNumbers = append(comparison.ExtraLineNumbers, line.LineNumber)
			continue
		}
		label := strconv.Itoa(*line.QuotationItemNo)
		if line.QuotationSubNo != nil {
			label = fmt.Sprintf("%s.%d", label, *line.QuotationSubNo)
		}
		index, ok := byRef[label]
		if !ok {
			comparison.ExtraLineNumbers = append(comparison.ExtraLineNumbers, line.LineNumber)
			continue
		}
		if firstLine, taken := claimedBy[index]; taken {
			comparison.DuplicateLineNumbers = append(comparison.DuplicateLineNumbers, line.LineNumber)
			_ = firstLine
			continue
		}
		claimedBy[index] = line.LineNumber
		pairs = append(pairs, purchaseOrderPair{sourceIndex: index, line: line})
	}
	for index, line := range source.Lines {
		if _, claimed := claimedBy[index]; !claimed {
			comparison.Missing = append(comparison.Missing, line)
		}
	}

	comparison.addTextDifference("header:paymentTerms", "Payment terms",
		entered.PaymentTerms, source.PaymentTerms)
	comparison.addTextDifference("header:incoterms", "Incoterms",
		entered.Incoterms, source.Incoterms)

	for _, pair := range pairs {
		sourceLine := source.Lines[pair.sourceIndex]
		prefix := fmt.Sprintf("line:%d", pair.line.LineNumber)
		lineName := fmt.Sprintf("Line %d", pair.line.LineNumber)
		comparison.addTextDifference(prefix+":description", lineName+" description",
			pair.line.Description, sourceLine.Description)
		comparison.addTextDifference(prefix+":uom", lineName+" unit of measure",
			pair.line.UoM, sourceLine.UoM)
		comparison.addValueDifference(prefix+":quantity", lineName+" quantity",
			formatReviewQuantity(pair.line.QuantityScaled), formatReviewQuantity(sourceLine.QuantityScaled))
		comparison.addValueDifference(prefix+":unitPrice", lineName+" unit price",
			strconv.FormatInt(pair.line.UnitPriceMinor, 10), strconv.FormatInt(sourceLine.UnitPriceMinor, 10))
		comparison.addValueDifference(prefix+":discount", lineName+" discount",
			formatReviewDiscount(pair.line.DiscountEnabled, pair.line.DiscountPercent),
			formatReviewDiscount(sourceLine.DiscountEnabled, sourceLine.DiscountPercent))
	}

	sort.Ints(comparison.ExtraLineNumbers)
	sort.Ints(comparison.DuplicateLineNumbers)
	return comparison
}

func (comparison *PurchaseOrderComparison) addTextDifference(key, label, entered, source string) {
	comparison.ComparableKeys = append(comparison.ComparableKeys, key)
	if strings.TrimSpace(entered) == strings.TrimSpace(source) {
		return
	}
	comparison.Differences = append(comparison.Differences, PurchaseOrderDifference{
		Key:         key,
		Label:       label,
		POValue:     strings.TrimSpace(entered),
		SourceValue: strings.TrimSpace(source),
	})
}

func (comparison *PurchaseOrderComparison) addValueDifference(key, label, entered, source string) {
	comparison.ComparableKeys = append(comparison.ComparableKeys, key)
	if entered == source {
		return
	}
	comparison.Differences = append(comparison.Differences, PurchaseOrderDifference{
		Key:         key,
		Label:       label,
		POValue:     entered,
		SourceValue: source,
	})
}

func ValidatePurchaseOrderDecisions(
	comparison PurchaseOrderComparison,
	decisions []PurchaseOrderDecision,
	acknowledgedMissing []string,
	acknowledgedExtra []int,
) error {
	return validatePurchaseOrderDecisions(
		comparison, decisions, acknowledgedMissing, acknowledgedExtra, false)
}

func validatePurchaseOrderDecisionsStrict(
	comparison PurchaseOrderComparison,
	decisions []PurchaseOrderDecision,
	acknowledgedMissing []string,
	acknowledgedExtra []int,
) error {
	return validatePurchaseOrderDecisions(
		comparison, decisions, acknowledgedMissing, acknowledgedExtra, true)
}

func validatePurchaseOrderDecisions(
	comparison PurchaseOrderComparison,
	decisions []PurchaseOrderDecision,
	acknowledgedMissing []string,
	acknowledgedExtra []int,
	strict bool,
) error {
	if len(comparison.DuplicateLineNumbers) > 0 &&
		reconciliationKindBlocks(POReconciliationKindDuplicateMatch) {
		return fmt.Errorf(
			"%w: purchase order lines %s match the same quotation line",
			ErrPurchaseOrderUnresolvedDifference, joinInts(comparison.DuplicateLineNumbers))
	}

	known := make(map[string]bool, len(comparison.ComparableKeys))
	for _, key := range comparison.ComparableKeys {
		known[key] = true
	}
	chosen := make(map[string]string, len(decisions))
	for _, decision := range decisions {
		if !known[decision.Key] {
			return fmt.Errorf("%w: %q is not a review value", ErrPurchaseOrderUnresolvedDifference, decision.Key)
		}
		if _, duplicate := chosen[decision.Key]; duplicate {
			return fmt.Errorf("%w: %q was decided twice", ErrPurchaseOrderUnresolvedDifference, decision.Key)
		}
		if decision.Choice != PurchaseOrderChoicePO && decision.Choice != PurchaseOrderChoiceQuotation {
			return fmt.Errorf("%w: %q has no valid choice", ErrPurchaseOrderUnresolvedDifference, decision.Key)
		}
		chosen[decision.Key] = decision.Choice
	}

	problems := make([]string, 0, len(comparison.Differences))
	if strict || reconciliationKindBlocks(POReconciliationKindDifference) {
		for _, difference := range comparison.Differences {
			choice, decided := chosen[difference.Key]
			if !decided {
				problems = append(problems, fmt.Sprintf("%q still differs and has no choice", difference.Key))
				continue
			}
			if choice == PurchaseOrderChoiceQuotation {
				problems = append(problems,
					fmt.Sprintf("%q chose the quotation but the saved value still differs", difference.Key))
			}
		}
	}

	if strict || reconciliationKindBlocks(POReconciliationKindMissingLine) {
		missingWanted := make(map[string]bool, len(comparison.Missing))
		for _, line := range comparison.Missing {
			missingWanted[line.Label()] = true
		}
		missingGiven := make(map[string]bool, len(acknowledgedMissing))
		for _, label := range acknowledgedMissing {
			trimmed := strings.TrimSpace(label)
			if !missingWanted[trimmed] {
				return fmt.Errorf("%w: quotation line %q is not missing", ErrPurchaseOrderUnresolvedDifference, label)
			}
			missingGiven[trimmed] = true
		}
		for _, line := range comparison.Missing {
			if !missingGiven[line.Label()] {
				problems = append(problems,
					fmt.Sprintf("quotation line %s is not on the purchase order and was not acknowledged", line.Label()))
			}
		}
	}

	if strict || reconciliationKindBlocks(POReconciliationKindExtraLine) {
		extraWanted := make(map[int]bool, len(comparison.ExtraLineNumbers))
		for _, lineNumber := range comparison.ExtraLineNumbers {
			extraWanted[lineNumber] = true
		}
		extraGiven := make(map[int]bool, len(acknowledgedExtra))
		for _, lineNumber := range acknowledgedExtra {
			if !extraWanted[lineNumber] {
				return fmt.Errorf("%w: line %d is not an extra line", ErrPurchaseOrderUnresolvedDifference, lineNumber)
			}
			extraGiven[lineNumber] = true
		}
		for _, lineNumber := range comparison.ExtraLineNumbers {
			if !extraGiven[lineNumber] {
				problems = append(problems,
					fmt.Sprintf("line %d has no quotation match and was not acknowledged", lineNumber))
			}
		}
	}
	if len(problems) > 0 {
		return fmt.Errorf("%w: %s", ErrPurchaseOrderUnresolvedDifference, strings.Join(problems, "; "))
	}
	return nil
}

func formatReviewQuantity(scaled int64) string {
	if scaled <= 0 {
		return "0"
	}
	whole := scaled / QuantityScale
	fraction := strconv.FormatInt(scaled%QuantityScale, 10)
	for len(fraction) < 4 {
		fraction = "0" + fraction
	}
	fraction = strings.TrimRight(fraction, "0")
	if fraction == "" {
		return strconv.FormatInt(whole, 10)
	}
	return strconv.FormatInt(whole, 10) + "." + fraction
}

func formatReviewDiscount(enabled bool, percent int16) string {
	if !enabled {
		return "None"
	}
	return fmt.Sprintf("%d%%", percent)
}

func joinInts(values []int) string {
	parts := make([]string, len(values))
	for index, value := range values {
		parts[index] = strconv.Itoa(value)
	}
	return strings.Join(parts, ", ")
}

func (s *Store) GetPurchaseOrderReview(ctx context.Context, id int64) (PurchaseOrderReview, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrderReview{}, err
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
	if order.SourceState != PurchaseOrderSourceStateLive {
		return PurchaseOrderReview{}, ErrPurchaseOrderSourceMissing
	}
	source, err := loadPurchaseOrderSourceDetail(ctx, pool, schema, org.ID, order.QuotationID, order.SourceRevision)
	if err != nil {
		return PurchaseOrderReview{}, err
	}
	if err := checkPurchaseOrderSourceMatches(order, source); err != nil {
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
		ctx, pool, schema, org.ID, order.QuotationID, order.SourceRevision); err == nil {
		review.PastValidity, review.ValidUntil, review.DaysPastValidity =
			lateValidityWarning(order.ReceivedDate, availability)
	}
	return review, nil
}

func purchaseOrderDocumentState(ctx context.Context, q purchaseOrderQuerier, schema, orgID string, purchaseOrderID int64) (string, error) {
	var attached bool
	err := q.QueryRow(ctx, fmt.Sprintf(`
		SELECT EXISTS (
			SELECT 1 FROM %s.purchase_order_documents
			WHERE purchase_order_id = $1 AND org_id = $2 AND active
		)`, schema), purchaseOrderID, orgID).Scan(&attached)
	if err != nil {
		return "", fmt.Errorf("read purchase order %d document state: %w", purchaseOrderID, err)
	}
	if attached {
		return PurchaseOrderDocumentAttached, nil
	}
	return PurchaseOrderDocumentNone, nil
}

func checkPurchaseOrderSourceMatches(order PurchaseOrder, source PurchaseOrderSource) error {
	if order.Currency != source.Currency {
		return fmt.Errorf("%w: record is %q, revision is %q",
			ErrPurchaseOrderSourceCurrencyMismatch, order.Currency, source.Currency)
	}
	if order.CustomerID != source.CustomerID {
		return fmt.Errorf("%w: customer %d is not the revision's customer %d",
			ErrPurchaseOrderSourceMismatch, order.CustomerID, source.CustomerID)
	}
	return nil
}

func (s *Store) FinalizePurchaseOrder(ctx context.Context, input PurchaseOrderFinalize) (PurchaseOrder, error) {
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
	if utf8.RuneCountInString(input.PaymentTerms) > maxPaymentTermsLength {
		return PurchaseOrder{}, fmt.Errorf("%w: payment terms must be at most %d characters",
			ErrPurchaseOrderInvalid, maxPaymentTermsLength)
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
		return PurchaseOrder{}, fmt.Errorf("begin final purchase order transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var currency, customerName string
	var quotationID, customerID int64
	var sourceRevision, ppnBps int16
	var storedReceived time.Time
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
	if err := requirePurchaseOrderSource(lock); err != nil {
		return PurchaseOrder{}, err
	}
	if err := refuseLegacyAggregateOverwrite(
		ctx, tx, schema, org.ID, input.ID, input.AggregateGroups); err != nil {
		return PurchaseOrder{}, err
	}
	if err := s.enforceStrictPurchaseOrderSave(ctx, tx, org.ID, input.ID, input.PurchaseOrderUpdate); err != nil {
		return PurchaseOrder{}, err
	}
	quotationID = lock.QuotationID
	sourceRevision = lock.SourceRevision
	customerID = lock.CustomerID
	customerName = lock.CustomerName
	currency = lock.Currency
	ppnBps = lock.PpnBps
	storedReceived = lock.ReceivedDate

	source, err := loadPurchaseOrderSourceDetail(ctx, tx, schema, org.ID, quotationID, sourceRevision)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if source.DiscountPercent > 0 {
		return PurchaseOrder{}, ErrPurchaseOrderLegacyHeaderDiscount
	}
	availability, err := getQuotationAvailability(
		ctx, tx, schema, org.ID, quotationID, sourceRevision)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if availability.Closed {
		return PurchaseOrder{}, ErrQuotationClosed
	}
	if err := checkPurchaseOrderSourceMatches(PurchaseOrder{
		CustomerID: customerID,
		Currency:   currency,
	}, source); err != nil {
		return PurchaseOrder{}, err
	}

	received := normalizeDate(input.ReceivedDate)
	if received.IsZero() {
		received = normalizeDate(&storedReceived)
	}
	if received.IsZero() {
		return PurchaseOrder{}, fmt.Errorf("%w: a received date is required", ErrPurchaseOrderIncomplete)
	}
	lateState, err := resolveLateValidity(
		lateValidityStateFromLock(lock), received, availability,
		input.UpdatedBy, input.AcceptPastValidity, input.LateValidityNote, time.Now())
	if err != nil {
		return PurchaseOrder{}, err
	}
	if customerID < 1 || strings.TrimSpace(customerName) == "" {
		return PurchaseOrder{}, fmt.Errorf("%w: the customer is missing", ErrPurchaseOrderIncomplete)
	}
	if strings.TrimSpace(currency) == "" {
		return PurchaseOrder{}, fmt.Errorf("%w: the currency is missing", ErrPurchaseOrderIncomplete)
	}
	for index := range input.Items {
		input.Items[index].LineNumber = index + 1
	}
	if err := validateSavedPurchaseOrderUpdateInput(input.PurchaseOrderUpdate, true); err != nil {
		return PurchaseOrder{}, err
	}
	if err := validatePurchaseOrderAggregatePlacement(input.AggregateGroups, input.Items); err != nil {
		return PurchaseOrder{}, err
	}
	if err := validatePurchaseOrderReferences(ctx, tx, schema, org.ID, quotationID, sourceRevision, input.Items); err != nil {
		return PurchaseOrder{}, err
	}
	lines, calculation, err := calculatePurchaseOrderLines(
		input.Items, input.DiscountPercent, input.AdjustmentMinor,
		input.AdjustmentReason, ppnBps)
	if err != nil {
		return PurchaseOrder{}, err
	}

	entered := PurchaseOrderReviewState{
		PaymentTerms:    input.PaymentTerms,
		Incoterms:       input.Incoterms,
		DiscountPercent: input.DiscountPercent,
		Lines:           lines,
	}
	comparison := ComparePurchaseOrder(source, entered)
	if err := ValidatePurchaseOrderDecisions(
		comparison, input.Decisions, input.AcknowledgedMissing, input.AcknowledgedExtra); err != nil {
		return PurchaseOrder{}, err
	}
	if err := enforceReconciliationFinalGate(ctx, tx, schema, org.ID, input.ID, comparison, input.Decisions, entered, source); err != nil {
		return PurchaseOrder{}, err
	}

	documentState, err := purchaseOrderDocumentState(ctx, tx, schema, org.ID, input.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}
	recordAbsence := documentState == PurchaseOrderDocumentNone
	if recordAbsence && !input.DocumentConfirmed {
		return PurchaseOrder{}, ErrPurchaseOrderPDFConfirmationRequired
	}

	currentOrder, err := getPurchaseOrder(ctx, tx, schema, org.ID, input.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}
	prospective := purchaseOrderForFinalApproval(
		currentOrder, input, calculation, lines, received, lateState)
	if err := checkPurchaseOrderApprovalGate(
		ctx, tx, schema, org.ID, input.ID, input.UpdatedBy, HashPurchaseOrder(prospective)); err != nil {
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

	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.purchase_order_reconciliation_sessions SET
			readonly = TRUE, po_version = $3, updated_at = NOW()
		WHERE purchase_order_id = $1 AND org_id = $2 AND active AND NOT readonly`, schema),
		input.ID, org.ID, lock.Version+1,
	); err != nil {
		return PurchaseOrder{}, fmt.Errorf("freeze reconciliation session: %w", err)
	}

	confirmationRequested := input.AssignConfirmationNumber
	numberKey := PurchaseOrderNumberKey(input.PONumber)
	lateAcceptedAt, lateAcceptedBy, lateDaysPast, lateNote, lateReceived, lateValidUntil :=
		lateValiditySQLArgs(lateState)
	tag, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.purchase_orders SET
			state = $3,
			po_number = $4,
			po_number_key = $5,
			billing_address = $6,
			delivery_address = $7,
			ship_to_code = $8,
			contact_email = $9,
			contact_phone = $10,
			po_date = $11,
			received_date = $12,
			requested_delivery_date = $13,
			payment_terms = $14,
			incoterms = $15,
			discount_percent = $16,
			subtotal_minor = $17,
			discount_minor = $18,
			ppn_bps = $19,
			ppn_minor = $20,
			adjustment_minor = $21,
			adjustment_reason = $22,
			grand_total_minor = $23,
			saved_at = NOW(),
			saved_by = $24,
			pdf_absent_confirmed_at = CASE WHEN $25::boolean THEN NOW() ELSE NULL::timestamptz END,
			pdf_absent_confirmed_by = CASE WHEN $25::boolean THEN $26::bigint ELSE NULL::bigint END,
			confirmation_requested = $27,
			business_category = $28,
			late_validity_accepted_at = $29,
			late_validity_accepted_by = $30,
			late_validity_days_past = $31,
			late_validity_note = $32,
			late_validity_received_date = $33,
			late_validity_valid_until = $34,
			updated_by = $24,
			updated_at = NOW()
		WHERE id = $1 AND org_id = $2 AND state = 'draft'`, schema),
		input.ID, org.ID, PurchaseOrderStateSaved, input.PONumber, numberKey,
		input.BillingAddress, input.DeliveryAddress, input.ShipToCode,
		input.ContactEmail, input.ContactPhone, dateOrNil(input.PODate), received,
		dateOrNil(input.RequestedDeliveryDate), input.PaymentTerms, input.Incoterms,
		input.DiscountPercent, calculation.SubtotalMinor, calculation.DiscountMinor,
		calculation.PpnBps, calculation.PpnMinor, calculation.AdjustmentMinor,
		calculation.AdjustmentReason, calculation.GrandTotalMinor, input.UpdatedBy,
		recordAbsence, input.UpdatedBy, confirmationRequested,
		input.BusinessCategory,
		lateAcceptedAt, lateAcceptedBy, lateDaysPast, lateNote,
		lateReceived, lateValidUntil,
	)
	if err != nil {
		if isSavedPurchaseOrderNumberConflict(err) {
			return PurchaseOrder{}, ErrPurchaseOrderNumberTaken
		}
		return PurchaseOrder{}, fmt.Errorf("save purchase order %d: %w", input.ID, err)
	}
	if tag.RowsAffected() != 1 {
		return PurchaseOrder{}, ErrPurchaseOrderNotDraft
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

	if input.AssignConfirmationNumber {
		if err := allocatePurchaseOrderConfirmationTx(
			ctx, tx, schema, org.ID, input.ID, input.UpdatedBy, time.Now()); err != nil {
			return PurchaseOrder{}, err
		}
	}

	saved, err := getPurchaseOrder(ctx, tx, schema, org.ID, input.ID)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return PurchaseOrder{}, fmt.Errorf("commit purchase order final save: %w", err)
	}
	return saved, nil
}

func PurchaseOrderNumberKey(number string) string {
	return strings.ToLower(strings.TrimSpace(number))
}

func isSavedPurchaseOrderNumberConflict(err error) bool {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		return false
	}
	return pgErr.Code == "23505" && pgErr.ConstraintName == "purchase_orders_saved_number_idx"
}
