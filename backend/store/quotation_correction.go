package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"vera-app/backend/currency"
)

var (
	ErrQuotationRevisionNotFound             = errors.New("quotation revision not found")
	ErrQuotationRevisionNotLatest            = errors.New("only the latest revision can be corrected")
	ErrQuotationRevisionHasPurchaseOrders    = errors.New("this revision is referenced by purchase orders or reconciliation records")
	ErrQuotationCorrectionCustomerLocked     = errors.New("a quotation correction cannot change the customer")
	ErrQuotationCorrectionCurrencyLocked     = errors.New("a quotation correction cannot change the currency")
	ErrQuotationCorrectionReasonTooLong      = errors.New("the correction reason must be at most 500 characters")
	ErrQuotationCorrectionShortIDCollision   = errors.New("could not allocate a unique verification code")
	ErrQuotationCorrectionSigningUnavailable = errors.New("quotation signing is not configured")
)

const correctionReasonDefault = "Corrected same revision"

type RevisionCorrectionMeta struct {
	QuotationID    int64
	QuotationUUID  string
	QuoteNumber    string
	RevisionNumber int16
	RevisionID     int64
	CreatedAt      time.Time
	Currency       string
	CustomerCode   int16
	ShortID        string
}

type RevisionCorrectionInput struct {
	QuotationID    int64
	QuoteNumber    string
	RevisionNumber int16
	ActorID        int64
	Reason         string
	NewShortID     string
	Draft          RevisionDraft
	SignOld        func(RevisionEvidence) (signature, digest, keyID string)
}

type RevisionCorrectionResult struct {
	QuotationID    int64
	QuotationUUID  string
	QuoteNumber    string
	RevisionNumber int16
	ShortID        string
	GrandTotal     int64
	CreatedAt      time.Time
}

func validCorrectedShortID(value string) bool {
	if len(value) != ShortIDLength {
		return false
	}
	for _, r := range value {
		if (r >= '0' && r <= '9') || (r >= 'a' && r <= 'f') {
			continue
		}
		return false
	}
	return true
}

func correctedShortIDAvailable(ctx context.Context, q revisionEvidenceQuerier, schema, shortID string) (bool, error) {
	var exists bool
	if err := q.QueryRow(ctx, fmt.Sprintf(`
		SELECT EXISTS (SELECT 1 FROM %s.quotation_revisions WHERE short_id = $1)
		    OR EXISTS (SELECT 1 FROM %s.quotation_superseded_verifications WHERE short_id = $1)`,
		schema, schema), shortID).Scan(&exists); err != nil {
		return false, fmt.Errorf("check verification code uniqueness: %w", err)
	}
	return !exists, nil
}

func generateCorrectedShortID(
	ctx context.Context, q revisionEvidenceQuerier, schema, quotationUUID string, revision int16,
) (string, error) {
	if revision < 0 || revision > maxEncodableRevision {
		return "", fmt.Errorf("%w: revision is outside the encodable range", ErrQuotationCorrectionShortIDCollision)
	}
	compact := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(quotationUUID), "-", ""))
	uuidPrefix := ""
	if len(compact) >= 14 {
		uuidPrefix = compact[:14]
	}
	suffix := fmt.Sprintf("%02x", revision)
	for attempt := 0; attempt < 32; attempt++ {
		raw := make([]byte, 7)
		if _, err := rand.Read(raw); err != nil {
			return "", fmt.Errorf("generate verification code: %w", err)
		}
		candidate := hex.EncodeToString(raw) + suffix
		if uuidPrefix != "" && candidate[:14] == uuidPrefix {
			continue
		}
		available, err := correctedShortIDAvailable(ctx, q, schema, candidate)
		if err != nil {
			return "", err
		}
		if available {
			return candidate, nil
		}
	}
	return "", ErrQuotationCorrectionShortIDCollision
}

func (s *Store) GenerateCorrectedShortID(ctx context.Context, quotationUUID string, revision int16) (string, error) {
	if _, err := s.RequireOrg(ctx); err != nil {
		return "", err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return "", err
	}
	return generateCorrectedShortID(ctx, pool, s.configSchema(), quotationUUID, revision)
}

func (s *Store) NewCorrectedShortIDAvailable(ctx context.Context, shortID string) (bool, error) {
	if _, err := s.RequireOrg(ctx); err != nil {
		return false, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return false, err
	}
	normalized := strings.TrimSpace(shortID)
	if !validCorrectedShortID(normalized) {
		return false, nil
	}
	return correctedShortIDAvailable(ctx, pool, s.configSchema(), normalized)
}

func quotationRevisionHasPurchaseOrders(
	ctx context.Context, q revisionEvidenceQuerier, schema, orgID string,
	quotationID int64, revisionNumber int16, revisionID int64,
) (bool, error) {
	var exists bool
	err := q.QueryRow(ctx, fmt.Sprintf(`
		SELECT
			EXISTS (
				SELECT 1 FROM %s.purchase_orders po
				WHERE po.org_id = $4
				  AND ((po.quotation_id = $1 AND po.source_revision = $2)
				   OR (po.former_quotation_id = $1 AND po.former_source_revision = $2))
			)
			OR EXISTS (
				SELECT 1 FROM %s.purchase_order_allocations a
				WHERE a.org_id = $4
				  AND (a.source_revision_id = $3
				   OR (a.quotation_id = $1 AND a.source_revision = $2))
			)
			OR EXISTS (
				SELECT 1 FROM %s.purchase_order_correction_allocations ca
				WHERE ca.org_id = $4
				  AND (ca.source_revision_id = $3
				   OR (ca.quotation_id = $1 AND ca.source_revision = $2))
			)
			OR EXISTS (
				SELECT 1 FROM %s.purchase_order_reconciliation_sessions s
				WHERE s.org_id = $4
				  AND (s.source_revision_id = $3
				   OR (s.source_quotation_id = $1 AND s.source_revision = $2))
			)
			OR EXISTS (
				SELECT 1 FROM %s.purchase_order_reconciliation_items i
				JOIN %s.purchase_order_reconciliation_sessions s
				  ON s.id = i.session_id AND s.org_id = i.org_id
				WHERE i.org_id = $4 AND s.org_id = $4
				  AND (s.source_revision_id = $3
				   OR (s.source_quotation_id = $1 AND s.source_revision = $2))
			)
			OR EXISTS (
				SELECT 1 FROM %s.purchase_order_corrections c
				WHERE c.org_id = $4 AND c.quotation_id = $1 AND c.source_revision = $2
			)
			OR EXISTS (
				SELECT 1 FROM %s.purchase_order_source_repairs sr
				WHERE sr.org_id = $4
				  AND ((sr.previous_quotation_id = $1 AND sr.previous_source_revision = $2)
				   OR (sr.new_quotation_id = $1 AND sr.new_source_revision = $2))
			)`,
		schema, schema, schema, schema, schema, schema, schema, schema),
		quotationID, revisionNumber, revisionID, orgID).Scan(&exists)
	if err != nil {
		return false, fmt.Errorf("check purchase order references: %w", err)
	}
	return exists, nil
}

func (s *Store) GetQuotationRevisionMetaByNumber(
	ctx context.Context, quoteNumber string, revision int16,
) (RevisionCorrectionMeta, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return RevisionCorrectionMeta{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return RevisionCorrectionMeta{}, err
	}
	schema := s.configSchema()
	normalizedNumber := strings.TrimSpace(quoteNumber)
	if normalizedNumber == "" {
		return RevisionCorrectionMeta{}, ErrPOSourceNotFound
	}
	var meta RevisionCorrectionMeta
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT q.id, q.uuid::text, q.quote_number
		FROM %s.quotations q
		WHERE q.quote_number = $1 AND q.org_id = $2`, schema), normalizedNumber, org.ID).Scan(
		&meta.QuotationID, &meta.QuotationUUID, &meta.QuoteNumber); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return RevisionCorrectionMeta{}, ErrPOSourceNotFound
		}
		return RevisionCorrectionMeta{}, fmt.Errorf("load quotation %q: %w", normalizedNumber, err)
	}
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT r.revision_number, r.id, r.created_at, r.currency,
		       c.customer_code, COALESCE(r.short_id, '')
		FROM %s.quotation_revisions r
		JOIN %s.quotations q ON q.id = r.quotation_id AND q.org_id = $3
		JOIN %s.customers c ON c.id = q.customer_id AND c.org_id = $3
		WHERE r.quotation_id = $1 AND r.revision_number = $2 AND r.org_id = $3`,
		schema, schema, schema), meta.QuotationID, revision, org.ID).Scan(
		&meta.RevisionNumber, &meta.RevisionID, &meta.CreatedAt,
		&meta.Currency, &meta.CustomerCode, &meta.ShortID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return RevisionCorrectionMeta{}, ErrQuotationRevisionNotFound
		}
		return RevisionCorrectionMeta{}, fmt.Errorf("load revision %d of quotation %q: %w",
			revision, normalizedNumber, err)
	}
	return meta, nil
}

func (s *Store) CorrectRevision(
	ctx context.Context, input RevisionCorrectionInput,
) (RevisionCorrectionResult, error) {
	if input.ActorID < 1 {
		return RevisionCorrectionResult{}, fmt.Errorf("correction actor is required")
	}
	if input.QuotationID < 1 {
		return RevisionCorrectionResult{}, fmt.Errorf("quotation id is required")
	}
	if input.RevisionNumber < 0 || input.RevisionNumber > maxEncodableRevision {
		return RevisionCorrectionResult{}, fmt.Errorf("revision must be between 0 and %d", maxEncodableRevision)
	}
	if err := validateRevisionDraft(input.Draft); err != nil {
		return RevisionCorrectionResult{}, err
	}
	if strings.TrimSpace(input.Draft.Signature) == "" ||
		strings.TrimSpace(input.Draft.SigKeyID) == "" ||
		strings.TrimSpace(input.Draft.CanonicalSHA256) == "" {
		return RevisionCorrectionResult{}, fmt.Errorf("%w: corrected revision must be signed",
			ErrQuotationCorrectionSigningUnavailable)
	}
	requestedShortID := strings.TrimSpace(input.NewShortID)
	if requestedShortID != "" && !validCorrectedShortID(requestedShortID) {
		return RevisionCorrectionResult{}, ErrQuotationCorrectionShortIDCollision
	}
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return RevisionCorrectionResult{}, err
	}

	pool, err := s.poolOrError()
	if err != nil {
		return RevisionCorrectionResult{}, err
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		return RevisionCorrectionResult{}, fmt.Errorf("begin quotation correction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	schema := s.configSchema()

	var (
		quoteID       int64
		quoteUUID     string
		currentNumber string
		closedAt      *time.Time
	)
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT id, uuid::text, quote_number, closed_at
		FROM %s.quotations
		WHERE id = $1 AND org_id = $2
		FOR UPDATE`, schema), input.QuotationID, org.ID).Scan(
		&quoteID, &quoteUUID, &currentNumber, &closedAt); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return RevisionCorrectionResult{}, ErrPOSourceNotFound
		}
		return RevisionCorrectionResult{}, fmt.Errorf("lock quotation %d: %w", input.QuotationID, err)
	}
	if strings.TrimSpace(input.QuoteNumber) != "" && strings.TrimSpace(input.QuoteNumber) != currentNumber {
		return RevisionCorrectionResult{}, ErrPOSourceNotFound
	}
	if closedAt != nil {
		return RevisionCorrectionResult{}, ErrQuotationClosed
	}

	var revisionID int64
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT id FROM %s.quotation_revisions
		WHERE quotation_id = $1 AND revision_number = $2 AND org_id = $3
		FOR UPDATE`, schema), quoteID, input.RevisionNumber, org.ID).Scan(&revisionID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return RevisionCorrectionResult{}, ErrQuotationRevisionNotFound
		}
		return RevisionCorrectionResult{}, fmt.Errorf("lock quotation revision %d: %w", input.RevisionNumber, err)
	}

	oldEvidence, err := loadRevisionEvidenceByRevisionID(ctx, tx, schema, org.ID, revisionID)
	if err != nil {
		return RevisionCorrectionResult{}, fmt.Errorf("load old revision evidence: %w", err)
	}

	var latest int16
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT MAX(revision_number) FROM %s.quotation_revisions
		WHERE quotation_id = $1 AND org_id = $2`,
		schema), quoteID, org.ID).Scan(&latest); err != nil {
		return RevisionCorrectionResult{}, fmt.Errorf("read latest revision: %w", err)
	}
	if input.RevisionNumber != latest {
		return RevisionCorrectionResult{}, ErrQuotationRevisionNotLatest
	}

	hasPurchaseOrders, err := quotationRevisionHasPurchaseOrders(
		ctx, tx, schema, org.ID, quoteID, input.RevisionNumber, revisionID)
	if err != nil {
		return RevisionCorrectionResult{}, err
	}
	if hasPurchaseOrders {
		return RevisionCorrectionResult{}, ErrQuotationRevisionHasPurchaseOrders
	}

	var existingCustomerCode int16
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT c.customer_code
		FROM %s.quotations q
		JOIN %s.customers c ON c.id = q.customer_id AND c.org_id = q.org_id
		WHERE q.id = $1 AND q.org_id = $2`, schema, schema), quoteID, org.ID).Scan(&existingCustomerCode); err != nil {
		return RevisionCorrectionResult{}, fmt.Errorf("load quotation customer: %w", err)
	}
	if input.Draft.CustomerCode != existingCustomerCode {
		return RevisionCorrectionResult{}, ErrQuotationCorrectionCustomerLocked
	}
	draftCurrency := currency.Normalize(input.Draft.Currency)
	if draftCurrency != currency.Normalize(oldEvidence.Currency) {
		return RevisionCorrectionResult{}, ErrQuotationCorrectionCurrencyLocked
	}

	reason := strings.TrimSpace(input.Reason)
	if reason == "" {
		reason = correctionReasonDefault
	}
	if utf8.RuneCountInString(reason) > 500 {
		return RevisionCorrectionResult{}, ErrQuotationCorrectionReasonTooLong
	}

	if oldEvidence.Signature == "" {
		if input.SignOld == nil {
			return RevisionCorrectionResult{}, ErrQuotationCorrectionSigningUnavailable
		}
		signature, digest, keyID := input.SignOld(oldEvidence)
		if strings.TrimSpace(signature) == "" ||
			strings.TrimSpace(digest) == "" ||
			strings.TrimSpace(keyID) == "" {
			return RevisionCorrectionResult{}, fmt.Errorf("%w: old revision could not be signed",
				ErrQuotationCorrectionSigningUnavailable)
		}
		oldEvidence.Signature = signature
		oldEvidence.SigKeyID = keyID
		oldEvidence.CanonicalSHA256 = digest
	}
	if strings.TrimSpace(oldEvidence.Signature) == "" ||
		strings.TrimSpace(oldEvidence.SigKeyID) == "" ||
		strings.TrimSpace(oldEvidence.CanonicalSHA256) == "" {
		return RevisionCorrectionResult{}, fmt.Errorf("%w: archived revision is missing signing metadata",
			ErrQuotationCorrectionSigningUnavailable)
	}

	newShortID := requestedShortID
	if newShortID != "" {
		if newShortID == oldEvidence.ShortID {
			return RevisionCorrectionResult{}, ErrQuotationCorrectionShortIDCollision
		}
		available, err := correctedShortIDAvailable(ctx, tx, schema, newShortID)
		if err != nil {
			return RevisionCorrectionResult{}, err
		}
		if !available {
			return RevisionCorrectionResult{}, ErrQuotationCorrectionShortIDCollision
		}
	} else {
		newShortID, err = generateCorrectedShortID(ctx, tx, schema, quoteUUID, input.RevisionNumber)
		if err != nil {
			return RevisionCorrectionResult{}, err
		}
		if newShortID == oldEvidence.ShortID {
			return RevisionCorrectionResult{}, ErrQuotationCorrectionShortIDCollision
		}
	}

	var supersededByName string
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT COALESCE(NULLIF(btrim(display_name), ''), email)
		FROM %s.users
		WHERE id = $1 AND org_id = $2`, schema), input.ActorID, org.ID).Scan(&supersededByName); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return RevisionCorrectionResult{}, fmt.Errorf("correction actor %d not found", input.ActorID)
		}
		return RevisionCorrectionResult{}, fmt.Errorf("load correction actor: %w", err)
	}

	itemsJSON, err := encodeEvidenceItems(oldEvidence.Items)
	if err != nil {
		return RevisionCorrectionResult{}, fmt.Errorf("encode superseded revision items: %w", err)
	}
	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotation_superseded_verifications (
			short_id, quotation_id, revision_number, quote_number,
			recipient_name, recipient_company, recipient_address, subject, incoterm,
			validity_days, payment_term_days, lead_time_days, lead_time_years,
			lead_time_months, lead_time_weeks, discount_percent, currency, note,
			issuer_name, subtotal, discount_amount, ppn_amount, grand_total, items,
			signature, sig_key_id, canonical_sha256, issued_at, superseded_by,
			superseded_by_name, replaced_by_short_id, reason, org_id
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33)`,
		schema),
		oldEvidence.ShortID, quoteID, oldEvidence.RevisionNumber, oldEvidence.QuoteNumber,
		oldEvidence.RecipientName, oldEvidence.RecipientCompany, oldEvidence.RecipientAddress,
		oldEvidence.Subject, oldEvidence.Incoterm, oldEvidence.ValidityDays, oldEvidence.PaymentTermDays,
		oldEvidence.LeadTimeDays, oldEvidence.LeadTimeYears, oldEvidence.LeadTimeMonths, oldEvidence.LeadTimeWeeks,
		oldEvidence.DiscountPercent, oldEvidence.Currency, oldEvidence.Note,
		oldEvidence.IssuerName, oldEvidence.Subtotal, oldEvidence.DiscountAmount, oldEvidence.PpnAmount,
		oldEvidence.GrandTotal, itemsJSON, oldEvidence.Signature, oldEvidence.SigKeyID,
		oldEvidence.CanonicalSHA256, oldEvidence.CreatedAt, input.ActorID,
		supersededByName, newShortID, reason, org.ID,
	); err != nil {
		return RevisionCorrectionResult{}, fmt.Errorf("archive superseded verification: %w", err)
	}

	command, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_revisions
		SET recipient_name = $2,
		    recipient_address = $3,
		    subject = $4,
		    incoterm = $5,
		    validity_days = $6,
		    payment_term_days = $7,
		    lead_time_days = $8,
		    lead_time_years = $9,
		    lead_time_months = $10,
		    lead_time_weeks = $11,
		    discount_percent = $12,
		    tax_zone = $13,
		    tax_category = $14,
		    tax_rate_bps = $15,
		    tax_type = $16,
		    service_category = $17,
		    short_id = $18,
		    signature = $19,
		    sig_key_id = $20,
		    canonical_sha256 = $21,
		    issuer_name = $22,
		    currency = $23,
		    recipient_company = $24,
		    note = $25
		WHERE id = $1 AND org_id = $26`, schema),
		revisionID,
		input.Draft.RecipientName,
		input.Draft.RecipientAddress,
		input.Draft.Subject,
		input.Draft.Incoterm,
		input.Draft.ValidityDays,
		input.Draft.PaymentTermDays,
		input.Draft.LeadTimeDays,
		input.Draft.LeadTimeYears,
		input.Draft.LeadTimeMonths,
		input.Draft.LeadTimeWeeks,
		input.Draft.DiscountPercent,
		input.Draft.TaxZone,
		input.Draft.TaxCategory,
		input.Draft.TaxRateBps,
		input.Draft.TaxType,
		input.Draft.ServiceCategory,
		newShortID,
		input.Draft.Signature,
		input.Draft.SigKeyID,
		input.Draft.CanonicalSHA256,
		input.Draft.IssuerName,
		draftCurrency,
		input.Draft.CustomerName,
		input.Draft.Note,
		org.ID,
	)
	if err != nil {
		return RevisionCorrectionResult{}, fmt.Errorf("update quotation revision: %w", err)
	}
	if command.RowsAffected() != 1 {
		return RevisionCorrectionResult{}, fmt.Errorf("update quotation revision: stored revision missing")
	}

	if _, err := tx.Exec(ctx, fmt.Sprintf(
		`DELETE FROM %s.quotation_revision_items WHERE revision_id = $1 AND org_id = $2`, schema),
		revisionID, org.ID); err != nil {
		return RevisionCorrectionResult{}, fmt.Errorf("delete quotation revision items: %w", err)
	}
	for _, item := range input.Draft.Items {
		var itemID int64
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotation_revision_items (
				revision_id, item_no, description, qty, uom, unit_price,
				margin_enabled, margin_percent, margin_amount, original_total,
				marginalized_unit_price, marginalized_total, show_sub_prices,
				discount_enabled, discount_percent, list_unit_price, org_id
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`, schema),
			revisionID,
			item.ItemNo,
			item.Description,
			item.Qty,
			item.UoM,
			item.UnitPrice,
			item.MarginEnabled,
			item.MarginPercent,
			item.MarginAmount,
			item.OriginalTotal,
			item.MarginalizedUnitPrice,
			item.MarginalizedTotal,
			item.ShowSubPrices,
			item.DiscountEnabled,
			item.DiscountPercent,
			item.ListUnitPrice,
			org.ID,
		).Scan(&itemID); err != nil {
			return RevisionCorrectionResult{}, fmt.Errorf("insert corrected revision item %d: %w", item.ItemNo, err)
		}
		for _, sub := range item.SubItems {
			var subID int64
			if err := tx.QueryRow(ctx, fmt.Sprintf(`
				INSERT INTO %s.quotation_revision_sub_items (
					revision_item_id, sub_no, description, qty, uom, unit_cost,
					margin_enabled, margin_percent, unit_price, margin_amount, total,
					discount_enabled, discount_percent, list_unit_price, org_id
				) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`, schema),
				itemID,
				sub.SubNo,
				sub.Description,
				sub.Qty,
				sub.UoM,
				sub.UnitCost,
				sub.MarginEnabled,
				sub.MarginPercent,
				sub.UnitPrice,
				sub.MarginAmount,
				sub.Total,
				sub.DiscountEnabled,
				sub.DiscountPercent,
				sub.ListUnitPrice,
				org.ID,
			).Scan(&subID); err != nil {
				return RevisionCorrectionResult{}, fmt.Errorf(
					"insert corrected revision item %d sub-item %d: %w", item.ItemNo, sub.SubNo, err)
			}
			for _, low := range sub.SubSubItems {
				if _, err := tx.Exec(ctx, fmt.Sprintf(`
					INSERT INTO %s.quotation_revision_sub_sub_items (
						revision_sub_item_id, sub_sub_no, description, org_id
					) VALUES ($1,$2,$3,$4)`, schema),
					subID,
					low.SubSubNo,
					low.Description,
					org.ID,
				); err != nil {
					return RevisionCorrectionResult{}, fmt.Errorf(
						"insert corrected revision item %d sub-item %d detail %d: %w",
						item.ItemNo, sub.SubNo, low.SubSubNo, err)
				}
			}
		}
	}

	if command, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_revision_totals
		SET original_subtotal = $2,
		    original_discount = $3,
		    original_grand_total = $4,
		    marginalized_subtotal = $5,
		    marginalized_discount = $6,
		    marginalized_grand_total = $7,
		    tax_amount = $8,
		    marginalized_grand_after_tax = $9,
		    profit_amount = $10,
		    nett_profit = $11,
		    ppn_amount = $12,
		    customer_grand_total = $13
		WHERE revision_id = $1 AND org_id = $14`, schema),
		revisionID,
		input.Draft.Totals.OriginalSubtotal,
		input.Draft.Totals.OriginalDiscount,
		input.Draft.Totals.OriginalGrand,
		input.Draft.Totals.MarginalizedSubtotal,
		input.Draft.Totals.MarginalizedDiscount,
		input.Draft.Totals.MarginalizedGrand,
		input.Draft.Totals.TaxAmount,
		input.Draft.Totals.MarginalizedGrandAfterTax,
		input.Draft.Totals.ProfitAmount,
		input.Draft.Totals.NettProfit,
		input.Draft.Totals.PpnAmount,
		input.Draft.Totals.CustomerGrandTotal,
		org.ID,
	); err != nil {
		return RevisionCorrectionResult{}, fmt.Errorf("update corrected revision totals: %w", err)
	} else if command.RowsAffected() != 1 {
		return RevisionCorrectionResult{}, fmt.Errorf("update corrected revision totals: stored totals missing")
	}

	documentHash := input.Draft.DocumentHash
	if documentHash == "" {
		hash := sha256.Sum256(input.Draft.PDFData)
		documentHash = hex.EncodeToString(hash[:])
	}
	if command, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_documents
		SET html_snapshot = $2, sha256 = $3, pdf_data = NULL, pdf_path = NULL
		WHERE revision_id = $1 AND org_id = $4`, schema),
		revisionID, input.Draft.HTMLSnapshot, documentHash, org.ID); err != nil {
		return RevisionCorrectionResult{}, fmt.Errorf("update corrected revision document: %w", err)
	} else if command.RowsAffected() != 1 {
		return RevisionCorrectionResult{}, fmt.Errorf("update corrected revision document: stored document missing")
	}

	if _, err := tx.Exec(ctx, fmt.Sprintf(
		"UPDATE %s.quotations SET updated_at = NOW() WHERE id = $1 AND org_id = $2", schema), quoteID, org.ID); err != nil {
		return RevisionCorrectionResult{}, fmt.Errorf("update quotation timestamp: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return RevisionCorrectionResult{}, fmt.Errorf("commit quotation correction: %w", err)
	}

	return RevisionCorrectionResult{
		QuotationID:    quoteID,
		QuotationUUID:  quoteUUID,
		QuoteNumber:    currentNumber,
		RevisionNumber: input.RevisionNumber,
		ShortID:        newShortID,
		GrandTotal:     input.Draft.Totals.CustomerGrandTotal,
		CreatedAt:      oldEvidence.CreatedAt,
	}, nil
}
