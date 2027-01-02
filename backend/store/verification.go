package store

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const ShortIDLength = 16

const maxEncodableRevision = 255

func ShortIDForRevision(uuid string, revision int16) string {
	compact := strings.ReplaceAll(strings.TrimSpace(uuid), "-", "")
	if len(compact) < 14 {
		return ""
	}
	if revision < 0 || revision > maxEncodableRevision {
		return ""
	}
	return strings.ToLower(compact[:14]) + fmt.Sprintf("%02x", revision)
}

type SigningKeyRecord struct {
	CreatedAt time.Time
	RetiredAt *time.Time
	KeyID     string
	PublicKey string
	Active    bool
}

func (s *Store) RegisterSigningKey(ctx context.Context, keyID, publicKey string) error {
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	if strings.TrimSpace(keyID) == "" || strings.TrimSpace(publicKey) == "" {
		return fmt.Errorf("signing key id and public key are required")
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.signing_keys (key_id, public_key)
		VALUES ($1, $2)
		ON CONFLICT (key_id) DO NOTHING`, s.configSchema()),
		keyID, publicKey); err != nil {
		return fmt.Errorf("register signing key: %w", err)
	}
	return nil
}

func (s *Store) GetSigningKey(ctx context.Context, keyID string) (SigningKeyRecord, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return SigningKeyRecord{}, err
	}
	var record SigningKeyRecord
	var retiredAt *time.Time
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT key_id, public_key, active, created_at, retired_at
		FROM %s.signing_keys WHERE key_id = $1`, s.configSchema()),
		keyID).Scan(&record.KeyID, &record.PublicKey, &record.Active, &record.CreatedAt, &retiredAt)
	if err != nil {
		return SigningKeyRecord{}, fmt.Errorf("signing key %q not found", keyID)
	}
	record.RetiredAt = retiredAt
	return record, nil
}

type RevisionEvidence struct {
	CreatedAt        time.Time
	RecipientAddress string
	QuoteNumber      string
	ShortID          string
	RecipientName    string
	RecipientCompany string
	IssuerName       string
	Currency         string
	Subject          string
	Note             string
	Incoterm         string
	CanonicalSHA256  string
	SigKeyID         string
	Signature        string
	Items            []EvidenceItem
	Subtotal         int64
	DiscountAmount   int64
	PpnAmount        int64
	GrandTotal       int64
	ItemCount        int
	QuotationID      int64
	OrgID            string
	DiscountPercent  int16
	LeadTimeDays     int16
	LeadTimeYears    int16
	LeadTimeMonths   int16
	LeadTimeWeeks    int16
	PaymentTermDays  int16
	ValidityDays     int16
	RevisionNumber   int16
}

type EvidenceItem struct {
	Description     string
	UoM             string
	Qty             int64
	UnitPrice       int64
	Total           int64
	DiscountPercent int16
	Subs            []EvidenceSub
	ItemNo          int
}

type EvidenceSub struct {
	Description     string
	UoM             string
	Qty             int64
	UnitPrice       int64
	Total           int64
	DiscountPercent int16
	Details         []string
	SubNo           int
}

type SupersededVerification struct {
	RevisionEvidence
	SupersededAt      time.Time
	SupersededBy      *int64
	SupersededByName  string
	ReplacedByShortID string
	Reason            string
}

type supersededEvidenceItem struct {
	ItemNo          int                     `json:"itemNo"`
	Description     string                  `json:"description"`
	Qty             int64                   `json:"qty"`
	UoM             string                  `json:"uom"`
	UnitPrice       int64                   `json:"unitPrice"`
	Total           int64                   `json:"total"`
	DiscountPercent int16                   `json:"discountPercent"`
	Subs            []supersededEvidenceSub `json:"subs"`
}

type supersededEvidenceSub struct {
	SubNo           int      `json:"subNo"`
	Description     string   `json:"description"`
	Qty             int64    `json:"qty"`
	UoM             string   `json:"uom"`
	UnitPrice       int64    `json:"unitPrice"`
	Total           int64    `json:"total"`
	DiscountPercent int16    `json:"discountPercent"`
	Details         []string `json:"details"`
}

func encodeEvidenceItems(items []EvidenceItem) ([]byte, error) {
	wire := make([]supersededEvidenceItem, 0, len(items))
	for _, item := range items {
		subs := make([]supersededEvidenceSub, 0, len(item.Subs))
		for _, sub := range item.Subs {
			details := make([]string, 0, len(sub.Details))
			details = append(details, sub.Details...)
			subs = append(subs, supersededEvidenceSub{
				SubNo:           sub.SubNo,
				Description:     sub.Description,
				Qty:             sub.Qty,
				UoM:             sub.UoM,
				UnitPrice:       sub.UnitPrice,
				Total:           sub.Total,
				DiscountPercent: sub.DiscountPercent,
				Details:         details,
			})
		}
		wire = append(wire, supersededEvidenceItem{
			ItemNo:          item.ItemNo,
			Description:     item.Description,
			Qty:             item.Qty,
			UoM:             item.UoM,
			UnitPrice:       item.UnitPrice,
			Total:           item.Total,
			DiscountPercent: item.DiscountPercent,
			Subs:            subs,
		})
	}
	return json.Marshal(wire)
}

func decodeEvidenceItems(raw []byte) ([]EvidenceItem, error) {
	var wire []supersededEvidenceItem
	if err := json.Unmarshal(raw, &wire); err != nil {
		return nil, err
	}
	items := make([]EvidenceItem, 0, len(wire))
	for _, item := range wire {
		var subs []EvidenceSub
		if len(item.Subs) > 0 {
			subs = make([]EvidenceSub, 0, len(item.Subs))
		}
		for _, sub := range item.Subs {
			var details []string
			if len(sub.Details) > 0 {
				details = make([]string, 0, len(sub.Details))
				details = append(details, sub.Details...)
			}
			subs = append(subs, EvidenceSub{
				SubNo:           sub.SubNo,
				Description:     sub.Description,
				Qty:             sub.Qty,
				UoM:             sub.UoM,
				UnitPrice:       sub.UnitPrice,
				Total:           sub.Total,
				DiscountPercent: sub.DiscountPercent,
				Details:         details,
			})
		}
		items = append(items, EvidenceItem{
			ItemNo:          item.ItemNo,
			Description:     item.Description,
			Qty:             item.Qty,
			UoM:             item.UoM,
			UnitPrice:       item.UnitPrice,
			Total:           item.Total,
			DiscountPercent: item.DiscountPercent,
			Subs:            subs,
		})
	}
	return items, nil
}

type revisionEvidenceQuerier interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
	QueryRow(context.Context, string, ...any) pgx.Row
}

func (s *Store) GetRevisionEvidenceByShortID(ctx context.Context, shortID string) (RevisionEvidence, error) {
	orgID, err := OrgIDFromContext(ctx)
	if err != nil {
		return RevisionEvidence{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return RevisionEvidence{}, err
	}
	normalized := strings.ToLower(strings.TrimSpace(shortID))
	if len(normalized) != ShortIDLength {
		return RevisionEvidence{}, fmt.Errorf("revision not found")
	}
	return loadRevisionEvidence(ctx, pool, s.configSchema(), orgID, "r.short_id = $1", normalized)
}

func (s *Store) GetSupersededRevisionEvidenceByShortID(ctx context.Context, shortID string) (SupersededVerification, error) {
	orgID, err := OrgIDFromContext(ctx)
	if err != nil {
		return SupersededVerification{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return SupersededVerification{}, err
	}
	normalized := strings.ToLower(strings.TrimSpace(shortID))
	if len(normalized) != ShortIDLength {
		return SupersededVerification{}, fmt.Errorf("revision not found")
	}
	schema := s.configSchema()
	var result SupersededVerification
	var itemsRaw []byte
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT s.short_id, s.quotation_id, q.org_id::text, s.revision_number, s.quote_number,
		       s.recipient_name, s.recipient_company, s.recipient_address, s.subject, s.incoterm,
		       s.validity_days, s.payment_term_days, s.lead_time_days, s.lead_time_years,
		       s.lead_time_months, s.lead_time_weeks, s.discount_percent, s.currency, s.note,
		       s.issuer_name, s.subtotal, s.discount_amount, s.ppn_amount, s.grand_total,
		       s.items, s.signature, s.sig_key_id, s.canonical_sha256, s.issued_at,
		       s.superseded_at, s.superseded_by, s.superseded_by_name, s.replaced_by_short_id, s.reason
		FROM %s.quotation_superseded_verifications s
		JOIN %s.quotations q ON q.id = s.quotation_id AND q.org_id = $2
		WHERE s.short_id = $1 AND s.org_id = $2`, schema, schema), normalized, orgID).Scan(
		&result.ShortID, &result.QuotationID, &result.OrgID, &result.RevisionNumber, &result.QuoteNumber,
		&result.RecipientName, &result.RecipientCompany, &result.RecipientAddress, &result.Subject, &result.Incoterm,
		&result.ValidityDays, &result.PaymentTermDays, &result.LeadTimeDays, &result.LeadTimeYears,
		&result.LeadTimeMonths, &result.LeadTimeWeeks, &result.DiscountPercent, &result.Currency, &result.Note,
		&result.IssuerName, &result.Subtotal, &result.DiscountAmount, &result.PpnAmount, &result.GrandTotal,
		&itemsRaw, &result.Signature, &result.SigKeyID, &result.CanonicalSHA256, &result.CreatedAt,
		&result.SupersededAt, &result.SupersededBy, &result.SupersededByName, &result.ReplacedByShortID, &result.Reason,
	)
	if err != nil {
		return SupersededVerification{}, fmt.Errorf("revision not found")
	}
	items, err := decodeEvidenceItems(itemsRaw)
	if err != nil {
		return SupersededVerification{}, fmt.Errorf("decode superseded revision items: %w", err)
	}
	result.Items = items
	result.ItemCount = len(items)
	return result, nil
}

func loadRevisionEvidenceByRevisionID(
	ctx context.Context, q revisionEvidenceQuerier, schema, orgID string, revisionID int64,
) (RevisionEvidence, error) {
	return loadRevisionEvidence(ctx, q, schema, orgID, "r.id = $1", revisionID)
}

func loadRevisionEvidence(
	ctx context.Context, q revisionEvidenceQuerier, schema, orgID, filter string, arg any,
) (RevisionEvidence, error) {
	var evidence RevisionEvidence
	err := q.QueryRow(ctx, fmt.Sprintf(`
		SELECT r.short_id, q.id, q.org_id::text, q.quote_number, r.revision_number,
		       r.recipient_name, r.recipient_address,
		       COALESCE(NULLIF(r.recipient_company, ''), c.legal_name),
		       r.subject, r.incoterm, r.currency, r.note,
		       r.validity_days, r.payment_term_days, r.lead_time_days,
		       r.lead_time_years, r.lead_time_months, r.lead_time_weeks,
		       r.discount_percent, r.created_at,
		       r.signature, r.sig_key_id, r.canonical_sha256, r.issuer_name,
		       t.marginalized_subtotal, t.marginalized_discount,
		       t.ppn_amount, t.customer_grand_total
		FROM %s.quotation_revisions r
		JOIN %s.quotations q ON q.id = r.quotation_id AND q.org_id = $2
		JOIN %s.customers c ON c.id = q.customer_id AND c.org_id = $2
		JOIN %s.quotation_revision_totals t ON t.revision_id = r.id AND t.org_id = $2
		WHERE (%s) AND r.org_id = $2`, schema, schema, schema, schema, filter), arg, orgID).Scan(
		&evidence.ShortID, &evidence.QuotationID, &evidence.OrgID, &evidence.QuoteNumber, &evidence.RevisionNumber,
		&evidence.RecipientName, &evidence.RecipientAddress, &evidence.RecipientCompany,
		&evidence.Subject, &evidence.Incoterm, &evidence.Currency, &evidence.Note,
		&evidence.ValidityDays, &evidence.PaymentTermDays, &evidence.LeadTimeDays,
		&evidence.LeadTimeYears, &evidence.LeadTimeMonths, &evidence.LeadTimeWeeks,
		&evidence.DiscountPercent, &evidence.CreatedAt,
		&evidence.Signature, &evidence.SigKeyID, &evidence.CanonicalSHA256, &evidence.IssuerName,
		&evidence.Subtotal, &evidence.DiscountAmount, &evidence.PpnAmount, &evidence.GrandTotal,
	)
	if err != nil {
		return RevisionEvidence{}, fmt.Errorf("revision not found")
	}

	rows, err := q.Query(ctx, fmt.Sprintf(`
		SELECT i.item_no, i.description, i.qty, i.uom,
		       i.marginalized_unit_price, i.marginalized_total, i.discount_percent
		FROM %s.quotation_revision_items i
		WHERE i.org_id = $2 AND i.revision_id = (
			SELECT id FROM %s.quotation_revisions r
			WHERE (%s) AND r.org_id = $2)
		ORDER BY i.item_no`, schema, schema, filter), arg, orgID)
	if err != nil {
		return RevisionEvidence{}, fmt.Errorf("get revision items: %w", err)
	}
	defer rows.Close()
	itemNos := make([]int, 0, len(evidence.Items))
	for rows.Next() {
		var (
			itemNo int
			item   EvidenceItem
		)
		if err := rows.Scan(&itemNo, &item.Description, &item.Qty, &item.UoM,
			&item.UnitPrice, &item.Total, &item.DiscountPercent); err != nil {
			return RevisionEvidence{}, fmt.Errorf("scan revision item: %w", err)
		}
		item.ItemNo = itemNo
		itemNos = append(itemNos, itemNo)
		evidence.Items = append(evidence.Items, item)
	}
	if err := rows.Err(); err != nil {
		return RevisionEvidence{}, fmt.Errorf("iterate revision items: %w", err)
	}

	subRows, err := q.Query(ctx, fmt.Sprintf(`
		SELECT s.id, ri.item_no, s.sub_no, s.description, s.qty, s.uom, s.unit_price, s.total,
		       s.discount_percent
		FROM %s.quotation_revision_sub_items s
		JOIN %s.quotation_revision_items ri ON ri.id = s.revision_item_id AND ri.org_id = s.org_id
		WHERE s.org_id = $2 AND ri.revision_id = (
			SELECT id FROM %s.quotation_revisions r
			WHERE (%s) AND r.org_id = $2)
		ORDER BY ri.item_no, s.sub_no`, schema, schema, schema, filter), arg, orgID)
	if err != nil {
		return RevisionEvidence{}, fmt.Errorf("get revision sub-items: %w", err)
	}
	defer subRows.Close()
	subAt := make(map[int64][2]int)
	for subRows.Next() {
		var (
			subID  int64
			itemNo int
			sub    EvidenceSub
		)
		if err := subRows.Scan(&subID, &itemNo, &sub.SubNo, &sub.Description, &sub.Qty, &sub.UoM,
			&sub.UnitPrice, &sub.Total, &sub.DiscountPercent); err != nil {
			return RevisionEvidence{}, fmt.Errorf("scan revision sub-item: %w", err)
		}
		attached := false
		for i, no := range itemNos {
			if no == itemNo {
				subAt[subID] = [2]int{i, len(evidence.Items[i].Subs)}
				evidence.Items[i].Subs = append(evidence.Items[i].Subs, sub)
				attached = true
				break
			}
		}
		if !attached {
			return RevisionEvidence{}, fmt.Errorf("revision sub-item %d has no parent item", itemNo)
		}
	}
	if err := subRows.Err(); err != nil {
		return RevisionEvidence{}, fmt.Errorf("iterate revision sub-items: %w", err)
	}

	detailRows, err := q.Query(ctx, fmt.Sprintf(`
		SELECT ss.revision_sub_item_id, ss.description
		FROM %s.quotation_revision_sub_sub_items ss
		JOIN %s.quotation_revision_sub_items s ON s.id = ss.revision_sub_item_id AND s.org_id = ss.org_id
		JOIN %s.quotation_revision_items ri ON ri.id = s.revision_item_id AND ri.org_id = s.org_id
		WHERE ss.org_id = $2 AND ri.revision_id = (
			SELECT id FROM %s.quotation_revisions r
			WHERE (%s) AND r.org_id = $2)
		ORDER BY ss.revision_sub_item_id, ss.sub_sub_no`, schema, schema, schema, schema, filter), arg, orgID)
	if err != nil {
		return RevisionEvidence{}, fmt.Errorf("get revision sub-item details: %w", err)
	}
	defer detailRows.Close()
	for detailRows.Next() {
		var (
			subID  int64
			detail string
		)
		if err := detailRows.Scan(&subID, &detail); err != nil {
			return RevisionEvidence{}, fmt.Errorf("scan revision sub-item detail: %w", err)
		}
		at, ok := subAt[subID]
		if !ok {
			return RevisionEvidence{}, fmt.Errorf("revision sub-item detail for unknown sub %d", subID)
		}
		sub := &evidence.Items[at[0]].Subs[at[1]]
		sub.Details = append(sub.Details, detail)
	}
	if err := detailRows.Err(); err != nil {
		return RevisionEvidence{}, fmt.Errorf("iterate revision sub-item details: %w", err)
	}
	evidence.ItemCount = len(evidence.Items)
	return evidence, nil
}

func (s *Store) LatestRevisionNumber(ctx context.Context, quotationID int64) (int16, error) {
	orgID, err := OrgIDFromContext(ctx)
	if err != nil {
		return 0, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return 0, err
	}
	var latest int16
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT MAX(revision_number) FROM %s.quotation_revisions WHERE quotation_id = $1 AND org_id = $2`,
		s.configSchema()), quotationID, orgID).Scan(&latest); err != nil {
		return 0, fmt.Errorf("latest revision: %w", err)
	}
	return latest, nil
}

func (s *Store) SaveRevisionSignature(ctx context.Context, shortID, signature, keyID, canonicalSHA256 string) error {
	orgID, err := OrgIDFromContext(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	command, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_revisions
		SET signature = $2, sig_key_id = $3, canonical_sha256 = $4
		WHERE short_id = $1 AND org_id = $5 AND signature = ''`, s.configSchema()),
		shortID, signature, keyID, canonicalSHA256, orgID)
	if err != nil {
		return fmt.Errorf("save revision signature: %w", err)
	}
	if command.RowsAffected() == 0 {
		return fmt.Errorf("revision %q already signed or missing", shortID)
	}
	return nil
}
