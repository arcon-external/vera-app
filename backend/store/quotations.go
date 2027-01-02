package store

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"vera-app/backend/apicontract"
	"vera-app/backend/currency"
)

var ErrListQueryInvalid = errors.New("invalid list query")

type ListQuery struct {
	Page     int
	PageSize int
	Search   string
}

var ErrQuotationHeaderDiscountRetired = errors.New("whole-order quotation discounts are retired; use row discounts")

var ErrQuotationItemIdentityReused = errors.New("quotation item and sub-item numbers must not be reused from an earlier revision")

type RevisionItem struct {
	Description           string
	UoM                   string
	ItemNo                int
	Qty                   int64
	UnitPrice             int64
	MarginAmount          int64
	OriginalTotal         int64
	MarginalizedUnitPrice int64
	MarginalizedTotal     int64
	ListUnitPrice         int64
	DiscountAmount        int64
	MarginPercent         int16
	DiscountPercent       int16
	MarginEnabled         bool
	DiscountEnabled       bool
	ShowSubPrices         bool
	SubItems              []RevisionSubItem
}

type RevisionSubItem struct {
	SubNo           int
	Description     string
	UoM             string
	UnitCost        int64
	UnitPrice       int64
	MarginAmount    int64
	Total           int64
	Qty             int64
	ListUnitPrice   int64
	DiscountAmount  int64
	MarginPercent   int16
	DiscountPercent int16
	MarginEnabled   bool
	DiscountEnabled bool
	SubSubItems     []RevisionSubSubItem
}

type RevisionSubSubItem struct {
	SubSubNo    int
	Description string
}

type RevisionTotals struct {
	OriginalSubtotal          int64
	OriginalDiscount          int64
	OriginalGrand             int64
	MarginalizedSubtotal      int64
	MarginalizedDiscount      int64
	MarginalizedGrand         int64
	TaxAmount                 int64
	MarginalizedGrandAfterTax int64
	ProfitAmount              int64
	NettProfit                int64
	PpnAmount                 int64
	CustomerGrandTotal        int64
}

type RevisionDraft struct {
	TaxCategory      string
	PDFPath          string
	CustomerName     string
	CustomerAddress  string
	QuotationUUID    string
	RecipientName    string
	RecipientAddress string
	Subject          string
	Note             string
	Incoterm         string
	IssuerName       string
	Currency         string
	CanonicalSHA256  string
	SigKeyID         string
	Signature        string
	TaxZone          string
	DocumentHash     string
	ServiceCategory  string
	QuoteNumber      string
	HTMLSnapshot     string
	TaxType          string
	Items            []RevisionItem
	PDFData          []byte
	Totals           RevisionTotals
	TaxRateBps       int16
	CustomerCode     int16
	DiscountPercent  int16
	LeadTimeDays     int16
	LeadTimeYears    int16
	LeadTimeMonths   int16
	LeadTimeWeeks    int16
	PaymentTermDays  int16
	ValidityDays     int16
	RevisionNumber   int16
}

type QuotationSummary struct {
	CreatedAt      time.Time
	QuoteNumber    string
	CustomerName   string
	Subject        string
	Currency       string
	ID             int64
	GrandTotal     int64
	RevisionNumber int16
	Closed         bool
}

type QuotationRecord struct {
	UUID                                string
	ServiceCategory                     string
	PDFPath                             string
	CustomerAddress                     string
	RecipientName                       string
	RecipientAddress                    string
	Incoterm                            string
	CanonicalSHA256                     string
	SigKeyID                            string
	Signature                           string
	ShortID                             string
	TaxZone                             string
	TaxCategory                         string
	HTMLSnapshot                        string
	Note                                string
	HasDocument                         bool
	TaxType                             string
	AvailableRevisions                  []int16
	Currency                            string
	ClosedAt                            *time.Time
	ClosedByName                        string
	ClosedReason                        string
	ValidUntil                          *time.Time
	ExpiredUnclosed                     bool
	IssuedAt                            string
	CanCorrectSameRevision              bool
	SameRevisionCorrectionBlockedReason string
	Items                               []RevisionItem
	PDFData                             []byte
	QuotationSummary
	Totals          RevisionTotals
	CustomerCode    int16
	TaxRateBps      int16
	DiscountPercent int16
	LeadTimeDays    int16
	LeadTimeYears   int16
	LeadTimeMonths  int16
	LeadTimeWeeks   int16
	PaymentTermDays int16
	ValidityDays    int16
}

func (s *Store) ListQuotations(ctx context.Context) ([]QuotationSummary, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	schema := s.configSchema()
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		WITH qs AS MATERIALIZED (
			SELECT q.id, q.quote_number, q.customer_id, q.closed_at
			FROM %[1]s.quotations q WHERE q.org_id = $1
		), cs AS MATERIALIZED (
			SELECT c.id, c.legal_name
			FROM %[1]s.customers c WHERE c.org_id = $1
		), rs AS MATERIALIZED (
			SELECT r.id, r.quotation_id, r.revision_number, r.recipient_company,
			       r.subject, r.created_at, r.currency
			FROM %[1]s.quotation_revisions r WHERE r.org_id = $1
		), ts AS MATERIALIZED (
			SELECT t.revision_id, t.customer_grand_total
			FROM %[1]s.quotation_revision_totals t WHERE t.org_id = $1
		)
		SELECT DISTINCT ON (q.id)
		       q.id, q.quote_number, r.revision_number,
		       COALESCE(NULLIF(r.recipient_company, ''), c.legal_name),
		       r.subject, r.created_at, t.customer_grand_total, r.currency,
		       (q.closed_at IS NOT NULL)
		FROM qs q
		JOIN cs c ON c.id = q.customer_id
		JOIN rs r ON r.quotation_id = q.id
		JOIN ts t ON t.revision_id = r.id
		ORDER BY q.id DESC, r.revision_number DESC`, schema), org.ID)
	if err != nil {
		return nil, fmt.Errorf("list quotations: %w", err)
	}
	defer rows.Close()

	quotations := make([]QuotationSummary, 0)
	for rows.Next() {
		var quotation QuotationSummary
		if err := rows.Scan(
			&quotation.ID,
			&quotation.QuoteNumber,
			&quotation.RevisionNumber,
			&quotation.CustomerName,
			&quotation.Subject,
			&quotation.CreatedAt,
			&quotation.GrandTotal,
			&quotation.Currency,
			&quotation.Closed,
		); err != nil {
			return nil, fmt.Errorf("scan quotation summary: %w", err)
		}
		quotations = append(quotations, quotation)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate quotation summaries: %w", err)
	}
	return quotations, nil
}

type QuotationListPage struct {
	Quotations []QuotationSummary
	Page       int
	PageSize   int
	Total      int
	TotalPages int
}

func (s *Store) ListQuotationsPage(ctx context.Context, query ListQuery) (QuotationListPage, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return QuotationListPage{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return QuotationListPage{}, err
	}
	page, pageSize, offset, err := normalizeListQuery(query)
	if err != nil {
		return QuotationListPage{}, err
	}
	args := make([]any, 0, apicontract.ListSearchMaxTokens+3)
	args = append(args, org.ID)
	searchClause, err := listSearchClause(query.Search,
		[]string{"quote_number", "customer_name", "subject"}, &args)
	if err != nil {
		return QuotationListPage{}, err
	}

	schema := s.configSchema()
	latest := fmt.Sprintf(`
		WITH qs AS MATERIALIZED (
			SELECT q.id, q.quote_number, q.customer_id, q.closed_at
			FROM %[1]s.quotations q WHERE q.org_id = $1
		), cs AS MATERIALIZED (
			SELECT c.id, c.legal_name
			FROM %[1]s.customers c WHERE c.org_id = $1
		), rs AS MATERIALIZED (
			SELECT r.id, r.quotation_id, r.revision_number, r.recipient_company,
			       r.subject, r.created_at, r.currency
			FROM %[1]s.quotation_revisions r WHERE r.org_id = $1
		), ts AS MATERIALIZED (
			SELECT t.revision_id, t.customer_grand_total
			FROM %[1]s.quotation_revision_totals t WHERE t.org_id = $1
		)
		SELECT DISTINCT ON (q.id)
		       q.id, q.quote_number, r.revision_number,
		       COALESCE(NULLIF(r.recipient_company, ''), c.legal_name) AS customer_name,
		       r.subject, r.created_at, t.customer_grand_total, r.currency,
		       (q.closed_at IS NOT NULL) AS closed
		FROM qs q
		JOIN cs c ON c.id = q.customer_id
		JOIN rs r ON r.quotation_id = q.id
		JOIN ts t ON t.revision_id = r.id
		ORDER BY q.id DESC, r.revision_number DESC`, schema)
	where := " WHERE TRUE" + searchClause

	pageArgs := append(append([]any(nil), args...), pageSize, offset)
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT id, quote_number, revision_number, customer_name, subject,
		       created_at, customer_grand_total, currency, closed,
		       COUNT(*) OVER() AS total_count
		FROM (%s) latest%s
		ORDER BY id DESC
		LIMIT $%d OFFSET $%d`, latest, where, len(args)+1, len(args)+2),
		pageArgs...)
	if err != nil {
		return QuotationListPage{}, fmt.Errorf("list quotations page: %w", err)
	}
	defer rows.Close()

	var total int
	quotations := make([]QuotationSummary, 0, pageSize)
	for rows.Next() {
		var quotation QuotationSummary
		var rowTotal int
		if err := rows.Scan(
			&quotation.ID,
			&quotation.QuoteNumber,
			&quotation.RevisionNumber,
			&quotation.CustomerName,
			&quotation.Subject,
			&quotation.CreatedAt,
			&quotation.GrandTotal,
			&quotation.Currency,
			&quotation.Closed,
			&rowTotal,
		); err != nil {
			return QuotationListPage{}, fmt.Errorf("scan quotation summary page: %w", err)
		}
		total = rowTotal
		quotations = append(quotations, quotation)
	}
	if err := rows.Err(); err != nil {
		return QuotationListPage{}, fmt.Errorf("iterate quotation summary page: %w", err)
	}
	if len(quotations) == 0 && offset > 0 {
		if err := pool.QueryRow(ctx, "SELECT COUNT(*) FROM ("+latest+") latest"+where, args...).
			Scan(&total); err != nil {
			return QuotationListPage{}, fmt.Errorf("count quotations: %w", err)
		}
	}
	return QuotationListPage{
		Quotations: quotations,
		Page:       page,
		PageSize:   pageSize,
		Total:      total,
		TotalPages: listTotalPages(total, pageSize),
	}, nil
}

func normalizeListQuery(query ListQuery) (int, int, int64, error) {
	page := query.Page
	if page < 1 {
		page = 1
	}
	pageSize := query.PageSize
	switch {
	case pageSize == 0:
		pageSize = apicontract.ListPageSizeDefault
	case pageSize < 0 || pageSize > apicontract.ListPageSizeMax:
		return 0, 0, 0, fmt.Errorf("%w: page size %d is outside 1..%d",
			ErrListQueryInvalid, query.PageSize, apicontract.ListPageSizeMax)
	}
	size := int64(pageSize)
	if int64(page-1) > math.MaxInt64/size {
		return 0, 0, 0, fmt.Errorf("%w: page %d is past the largest representable offset",
			ErrListQueryInvalid, page)
	}
	return page, pageSize, int64(page-1) * size, nil
}

func listSearchClause(search string, fields []string, args *[]any) (string, error) {
	trimmed := strings.TrimSpace(search)
	if trimmed == "" {
		return "", nil
	}
	if count := utf8.RuneCountInString(trimmed); count > apicontract.ListSearchMaxChars {
		return "", fmt.Errorf("%w: search is %d characters; at most %d are allowed",
			ErrListQueryInvalid, count, apicontract.ListSearchMaxChars)
	}
	tokens := strings.Fields(trimmed)
	if len(tokens) > apicontract.ListSearchMaxTokens {
		return "", fmt.Errorf("%w: search has %d tokens; at most %d are allowed",
			ErrListQueryInvalid, len(tokens), apicontract.ListSearchMaxTokens)
	}
	clause := ""
	for _, token := range tokens {
		*args = append(*args, "%"+escapeLike(token)+"%")
		placeholder := fmt.Sprintf("$%d", len(*args))
		matches := make([]string, 0, len(fields))
		for _, field := range fields {
			matches = append(matches, fmt.Sprintf("%s ILIKE %s ESCAPE '\\'", field, placeholder))
		}
		clause += " AND (" + strings.Join(matches, " OR ") + ")"
	}
	return clause, nil
}

func listTotalPages(total, pageSize int) int {
	totalPages := total / pageSize
	if total%pageSize != 0 {
		totalPages++
	}
	if totalPages < 1 {
		totalPages = 1
	}
	return totalPages
}

func (s *Store) GetQuotation(ctx context.Context, quotationID int64, revision *int16) (QuotationRecord, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return QuotationRecord{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return QuotationRecord{}, err
	}
	schema := s.configSchema()
	filter := fmt.Sprintf(`
		SELECT q.id, q.uuid::text, q.quote_number, r.revision_number, r.id, c.customer_code,
		       COALESCE(NULLIF(r.recipient_company, ''), c.legal_name), ca.address,
		       r.recipient_name, r.recipient_address,
		       r.subject, r.incoterm, r.validity_days, r.payment_term_days,
		       r.lead_time_days, r.lead_time_years, r.lead_time_months,
		       r.lead_time_weeks,
		       r.discount_percent, r.tax_zone, r.tax_category,
		       r.tax_rate_bps, r.tax_type, r.service_category, r.created_at,
		       r.currency,
		       r.note,
		       d.html_snapshot, d.pdf_data,
		       (d.pdf_data IS NOT NULL OR d.pdf_path IS NOT NULL) AS has_document,
		       COALESCE(d.pdf_path, ''),
		       t.original_subtotal, t.original_discount, t.original_grand_total,
		       t.marginalized_subtotal, t.marginalized_discount,
		       t.marginalized_grand_total, t.tax_amount,
		       t.marginalized_grand_after_tax, t.profit_amount, t.nett_profit,
		       t.ppn_amount, t.customer_grand_total,
		       q.closed_at, q.closed_reason, COALESCE(cb.display_name, ''),
		       latest.revision_number, latest.created_at, latest.validity_days
		FROM %s.quotations q
		JOIN %s.customers c ON c.id = q.customer_id AND c.org_id = q.org_id
		LEFT JOIN %s.users cb ON cb.id = q.closed_by AND cb.org_id = q.org_id
		LEFT JOIN LATERAL (
			SELECT lr.revision_number, lr.created_at, lr.validity_days
			FROM %s.quotation_revisions lr
			WHERE lr.quotation_id = q.id AND lr.org_id = q.org_id
			ORDER BY lr.revision_number DESC
			LIMIT 1
		) latest ON TRUE
		LEFT JOIN LATERAL (
			SELECT address FROM %s.customer_addresses
			WHERE customer_id = c.id AND org_id = c.org_id AND is_primary = TRUE LIMIT 1
		) ca ON TRUE
		JOIN %s.quotation_revisions r ON r.quotation_id = q.id AND r.org_id = q.org_id
		JOIN %s.quotation_revision_totals t ON t.revision_id = r.id AND t.org_id = r.org_id
		JOIN %s.quotation_documents d ON d.revision_id = r.id AND d.org_id = r.org_id
		WHERE q.id = $1 AND q.org_id = $2`, schema, schema, schema, schema, schema, schema, schema, schema)
	args := []any{quotationID, org.ID}
	if revision == nil {
		filter += " ORDER BY r.revision_number DESC LIMIT 1"
	} else {
		filter += " AND r.revision_number = $3"
		args = append(args, *revision)
	}

	var record QuotationRecord
	var revisionID int64
	var latestRevisionNumber int16
	var latestIssuedAt time.Time
	var latestValidityDays int16
	err = pool.QueryRow(ctx, filter, args...).Scan(
		&record.ID,
		&record.UUID,
		&record.QuoteNumber,
		&record.RevisionNumber,
		&revisionID,
		&record.CustomerCode,
		&record.CustomerName,
		&record.CustomerAddress,
		&record.RecipientName,
		&record.RecipientAddress,
		&record.Subject,
		&record.Incoterm,
		&record.ValidityDays,
		&record.PaymentTermDays,
		&record.LeadTimeDays,
		&record.LeadTimeYears,
		&record.LeadTimeMonths,
		&record.LeadTimeWeeks,
		&record.DiscountPercent,
		&record.TaxZone,
		&record.TaxCategory,
		&record.TaxRateBps,
		&record.TaxType,
		&record.ServiceCategory,
		&record.CreatedAt,
		&record.Currency,
		&record.Note,
		&record.HTMLSnapshot,
		&record.PDFData,
		&record.HasDocument,
		&record.PDFPath,
		&record.Totals.OriginalSubtotal,
		&record.Totals.OriginalDiscount,
		&record.Totals.OriginalGrand,
		&record.Totals.MarginalizedSubtotal,
		&record.Totals.MarginalizedDiscount,
		&record.Totals.MarginalizedGrand,
		&record.Totals.TaxAmount,
		&record.Totals.MarginalizedGrandAfterTax,
		&record.Totals.ProfitAmount,
		&record.Totals.NettProfit,
		&record.Totals.PpnAmount,
		&record.Totals.CustomerGrandTotal,
		&record.ClosedAt,
		&record.ClosedReason,
		&record.ClosedByName,
		&latestRevisionNumber,
		&latestIssuedAt,
		&latestValidityDays,
	)
	if err != nil {
		return QuotationRecord{}, fmt.Errorf("get quotation %d: %w", quotationID, err)
	}
	record.GrandTotal = record.Totals.CustomerGrandTotal
	validUntil, expired := quotationExpiryAt(latestIssuedAt, latestValidityDays, time.Now())
	record.ValidUntil = &validUntil
	record.ExpiredUnclosed = expired && record.ClosedAt == nil
	record.IssuedAt = CompanyDateOnly(record.CreatedAt).Format("2006-01-02")
	switch {
	case record.ClosedAt != nil:
		record.CanCorrectSameRevision = false
		record.SameRevisionCorrectionBlockedReason = "quotation_closed"
	case record.RevisionNumber != latestRevisionNumber:
		record.CanCorrectSameRevision = false
		record.SameRevisionCorrectionBlockedReason = "revision_not_latest"
	default:
		hasPurchaseOrders, err := quotationRevisionHasPurchaseOrders(
			ctx, pool, schema, org.ID, quotationID, record.RevisionNumber, revisionID)
		if err != nil {
			return QuotationRecord{}, err
		}
		if hasPurchaseOrders {
			record.CanCorrectSameRevision = false
			record.SameRevisionCorrectionBlockedReason = "revision_has_purchase_orders"
		} else {
			record.CanCorrectSameRevision = true
			record.SameRevisionCorrectionBlockedReason = ""
		}
	}

	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT item_no, description, qty, uom, unit_price, margin_enabled,
		       margin_percent, margin_amount, original_total,
		       marginalized_unit_price, marginalized_total, show_sub_prices,
		       discount_enabled, discount_percent, list_unit_price
		FROM %s.quotation_revision_items
		WHERE org_id = $3 AND revision_id = (
			SELECT r.id FROM %s.quotation_revisions r
			WHERE r.quotation_id = $1 AND r.org_id = $3
			  AND ($2::SMALLINT IS NULL OR r.revision_number = $2)
			ORDER BY r.revision_number DESC LIMIT 1
		)
		ORDER BY item_no`, schema, schema), quotationID, revision, org.ID)
	if err != nil {
		return QuotationRecord{}, fmt.Errorf("get quotation items: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var item RevisionItem
		if err := rows.Scan(
			&item.ItemNo,
			&item.Description,
			&item.Qty,
			&item.UoM,
			&item.UnitPrice,
			&item.MarginEnabled,
			&item.MarginPercent,
			&item.MarginAmount,
			&item.OriginalTotal,
			&item.MarginalizedUnitPrice,
			&item.MarginalizedTotal,
			&item.ShowSubPrices,
			&item.DiscountEnabled,
			&item.DiscountPercent,
			&item.ListUnitPrice,
		); err != nil {
			return QuotationRecord{}, fmt.Errorf("scan quotation item: %w", err)
		}
		item.DiscountAmount = rowDiscountAmount(item.DiscountEnabled, item.ListUnitPrice,
			item.UnitPrice, item.Qty)
		record.Items = append(record.Items, item)
	}
	if err := rows.Err(); err != nil {
		return QuotationRecord{}, fmt.Errorf("iterate quotation items: %w", err)
	}

	subRows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT ri.item_no, s.sub_no, s.description, s.qty, s.uom, s.unit_cost,
		       s.margin_enabled, s.margin_percent, s.unit_price, s.margin_amount, s.total,
		       s.discount_enabled, s.discount_percent, s.list_unit_price
		FROM %s.quotation_revision_sub_items s
		JOIN %s.quotation_revision_items ri ON ri.id = s.revision_item_id AND ri.org_id = s.org_id
		WHERE s.org_id = $3 AND ri.revision_id = (
			SELECT r.id FROM %s.quotation_revisions r
			WHERE r.quotation_id = $1 AND r.org_id = $3
			  AND ($2::SMALLINT IS NULL OR r.revision_number = $2)
			ORDER BY r.revision_number DESC LIMIT 1
		)
		ORDER BY ri.item_no, s.sub_no`, schema, schema, schema), quotationID, revision, org.ID)
	if err != nil {
		return QuotationRecord{}, fmt.Errorf("get quotation sub-items: %w", err)
	}
	defer subRows.Close()
	for subRows.Next() {
		var (
			itemNo int
			sub    RevisionSubItem
		)
		if err := subRows.Scan(
			&itemNo,
			&sub.SubNo,
			&sub.Description,
			&sub.Qty,
			&sub.UoM,
			&sub.UnitCost,
			&sub.MarginEnabled,
			&sub.MarginPercent,
			&sub.UnitPrice,
			&sub.MarginAmount,
			&sub.Total,
			&sub.DiscountEnabled,
			&sub.DiscountPercent,
			&sub.ListUnitPrice,
		); err != nil {
			return QuotationRecord{}, fmt.Errorf("scan quotation sub-item: %w", err)
		}
		sub.DiscountAmount = rowDiscountAmount(sub.DiscountEnabled, sub.ListUnitPrice,
			sub.UnitPrice, sub.Qty)
		attached := false
		for i := range record.Items {
			if record.Items[i].ItemNo == itemNo {
				record.Items[i].SubItems = append(record.Items[i].SubItems, sub)
				attached = true
				break
			}
		}
		if !attached {
			return QuotationRecord{}, fmt.Errorf("quotation sub-item %d.%d has no parent item", itemNo, sub.SubNo)
		}
	}
	if err := subRows.Err(); err != nil {
		return QuotationRecord{}, fmt.Errorf("iterate quotation sub-items: %w", err)
	}

	detailRows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT ri.item_no, s.sub_no, ss.sub_sub_no, ss.description
		FROM %s.quotation_revision_sub_sub_items ss
		JOIN %s.quotation_revision_sub_items s ON s.id = ss.revision_sub_item_id AND s.org_id = ss.org_id
		JOIN %s.quotation_revision_items ri ON ri.id = s.revision_item_id AND ri.org_id = s.org_id
		WHERE ss.org_id = $3 AND ri.revision_id = (
			SELECT r.id FROM %s.quotation_revisions r
			WHERE r.quotation_id = $1 AND r.org_id = $3
			  AND ($2::SMALLINT IS NULL OR r.revision_number = $2)
			ORDER BY r.revision_number DESC LIMIT 1
		)
		ORDER BY ri.item_no, s.sub_no, ss.sub_sub_no`, schema, schema, schema, schema), quotationID, revision, org.ID)
	if err != nil {
		return QuotationRecord{}, fmt.Errorf("get quotation sub-item details: %w", err)
	}
	defer detailRows.Close()
	for detailRows.Next() {
		var (
			itemNo, subNo int
			low           RevisionSubSubItem
		)
		if err := detailRows.Scan(
			&itemNo,
			&subNo,
			&low.SubSubNo,
			&low.Description,
		); err != nil {
			return QuotationRecord{}, fmt.Errorf("scan quotation sub-item detail: %w", err)
		}
		attached := false
		for i := range record.Items {
			if record.Items[i].ItemNo != itemNo {
				continue
			}
			for j := range record.Items[i].SubItems {
				if record.Items[i].SubItems[j].SubNo == subNo {
					record.Items[i].SubItems[j].SubSubItems = append(record.Items[i].SubItems[j].SubSubItems, low)
					attached = true
					break
				}
			}
			break
		}
		if !attached {
			return QuotationRecord{}, fmt.Errorf("quotation detail %d.%d.%d has no parent sub-item", itemNo, subNo, low.SubSubNo)
		}
	}
	if err := detailRows.Err(); err != nil {
		return QuotationRecord{}, fmt.Errorf("iterate quotation sub-item details: %w", err)
	}

	revisions, err := s.ListRevisionNumbers(ctx, quotationID)
	if err != nil {
		return QuotationRecord{}, err
	}
	record.AvailableRevisions = revisions

	return record, nil
}

func (s *Store) ListRevisionNumbers(ctx context.Context, quotationID int64) ([]int16, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT revision_number FROM %s.quotation_revisions
		WHERE quotation_id = $1 AND org_id = $2
		ORDER BY revision_number DESC`, s.configSchema()), quotationID, org.ID)
	if err != nil {
		return nil, fmt.Errorf("list quotation revisions: %w", err)
	}
	defer rows.Close()

	revisions := []int16{}
	for rows.Next() {
		var revisionNumber int16
		if err := rows.Scan(&revisionNumber); err != nil {
			return nil, fmt.Errorf("scan quotation revision: %w", err)
		}
		revisions = append(revisions, revisionNumber)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate quotation revisions: %w", err)
	}
	return revisions, nil
}

func (s *Store) DeleteQuotation(ctx context.Context, quotationID int64) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	command, err := pool.Exec(ctx, fmt.Sprintf(
		"DELETE FROM %s.quotations WHERE id = $1 AND org_id = $2", s.configSchema(),
	), quotationID, org.ID)
	if err != nil {
		return fmt.Errorf("delete quotation %d: %w", quotationID, err)
	}
	if command.RowsAffected() == 0 {
		return fmt.Errorf("quotation %d not found", quotationID)
	}
	return nil
}

func (s *Store) SaveRevision(ctx context.Context, draft RevisionDraft) (QuotationRecord, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return QuotationRecord{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return QuotationRecord{}, err
	}
	if err := validateRevisionDraft(draft); err != nil {
		return QuotationRecord{}, err
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return QuotationRecord{}, fmt.Errorf("begin quotation revision transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	schema := s.configSchema()
	customerID, err := upsertCustomer(ctx, tx, schema, org.ID, draft)
	if err != nil {
		return QuotationRecord{}, err
	}

	quoteID, quoteUUID, quoteNumber, revisionNumber, err := ensureQuotation(ctx, tx, schema, org.ID, draft, customerID)
	if err != nil {
		return QuotationRecord{}, err
	}
	if draft.QuoteNumber != "" {
		var closedAt *time.Time
		if err := tx.QueryRow(ctx, fmt.Sprintf(
			`SELECT closed_at FROM %s.quotations WHERE id = $1 AND org_id = $2`, schema), quoteID, org.ID).Scan(&closedAt); err != nil {
			return QuotationRecord{}, fmt.Errorf("read quotation %d closure: %w", quoteID, err)
		}
		if closedAt != nil {
			return QuotationRecord{}, ErrQuotationClosed
		}
	}

	if err := refuseReusedIdentities(ctx, tx, schema, org.ID, quoteID, draft.Items); err != nil {
		return QuotationRecord{}, err
	}

	var revisionID int64
	currencyCode := currency.Normalize(draft.Currency)
	err = tx.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotation_revisions (
			quotation_id, revision_number, recipient_name, recipient_address,
			subject, incoterm, validity_days, payment_term_days, lead_time_days,
			lead_time_years, lead_time_months, lead_time_weeks,
			discount_percent, tax_zone, tax_category, tax_rate_bps,
			tax_type, service_category,
			short_id, signature, sig_key_id, canonical_sha256, issuer_name, currency,
			recipient_company, note, org_id
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)
		RETURNING id`, schema),
		quoteID,
		revisionNumber,
		draft.RecipientName,
		draft.RecipientAddress,
		draft.Subject,
		draft.Incoterm,
		draft.ValidityDays,
		draft.PaymentTermDays,
		draft.LeadTimeDays,
		draft.LeadTimeYears,
		draft.LeadTimeMonths,
		draft.LeadTimeWeeks,
		draft.DiscountPercent,
		draft.TaxZone,
		draft.TaxCategory,
		draft.TaxRateBps,
		draft.TaxType,
		draft.ServiceCategory,
		ShortIDForRevision(quoteUUID, revisionNumber),
		draft.Signature,
		draft.SigKeyID,
		draft.CanonicalSHA256,
		draft.IssuerName,
		currencyCode,
		draft.CustomerName,
		draft.Note,
		org.ID,
	).Scan(&revisionID)
	if err != nil {
		return QuotationRecord{}, fmt.Errorf("insert quotation revision %d: %w", revisionNumber, err)
	}

	for _, item := range draft.Items {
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
			return QuotationRecord{}, fmt.Errorf("insert quotation revision item %d: %w", item.ItemNo, err)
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
				return QuotationRecord{}, fmt.Errorf("insert quotation revision item %d sub-item %d: %w", item.ItemNo, sub.SubNo, err)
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
					return QuotationRecord{}, fmt.Errorf("insert quotation revision item %d sub-item %d detail %d: %w", item.ItemNo, sub.SubNo, low.SubSubNo, err)
				}
			}
		}
	}

	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotation_revision_totals (
			revision_id, original_subtotal, original_discount, original_grand_total,
			marginalized_subtotal, marginalized_discount, marginalized_grand_total,
			tax_amount, marginalized_grand_after_tax, profit_amount, nett_profit,
			ppn_amount, customer_grand_total, org_id
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`, schema),
		revisionID,
		draft.Totals.OriginalSubtotal,
		draft.Totals.OriginalDiscount,
		draft.Totals.OriginalGrand,
		draft.Totals.MarginalizedSubtotal,
		draft.Totals.MarginalizedDiscount,
		draft.Totals.MarginalizedGrand,
		draft.Totals.TaxAmount,
		draft.Totals.MarginalizedGrandAfterTax,
		draft.Totals.ProfitAmount,
		draft.Totals.NettProfit,
		draft.Totals.PpnAmount,
		draft.Totals.CustomerGrandTotal,
		org.ID,
	); err != nil {
		return QuotationRecord{}, fmt.Errorf("insert quotation revision totals: %w", err)
	}

	documentHash := draft.DocumentHash
	if documentHash == "" {
		hash := sha256.Sum256(draft.PDFData)
		documentHash = hex.EncodeToString(hash[:])
	}
	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotation_documents (
			revision_id, html_snapshot, pdf_data, pdf_path, sha256, org_id
		) VALUES ($1,$2,$3,$4,$5,$6)`, schema),
		revisionID,
		draft.HTMLSnapshot,
		nilIfEmptyBytes(draft.PDFData),
		nilIfEmptyString(draft.PDFPath),
		documentHash,
		org.ID,
	); err != nil {
		return QuotationRecord{}, fmt.Errorf("insert quotation document: %w", err)
	}

	if _, err := tx.Exec(ctx, fmt.Sprintf(
		"UPDATE %s.quotations SET updated_at = NOW() WHERE id = $1 AND org_id = $2",
		schema,
	), quoteID, org.ID); err != nil {
		return QuotationRecord{}, fmt.Errorf("update quotation timestamp: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return QuotationRecord{}, fmt.Errorf("commit quotation revision: %w", err)
	}

	return QuotationRecord{
		QuotationSummary: QuotationSummary{
			ID:             quoteID,
			QuoteNumber:    quoteNumber,
			RevisionNumber: revisionNumber,
			CustomerName:   draft.CustomerName,
			Subject:        draft.Subject,
			GrandTotal:     draft.Totals.MarginalizedGrand,
		},
		UUID:             quoteUUID,
		ShortID:          ShortIDForRevision(quoteUUID, revisionNumber),
		CustomerCode:     draft.CustomerCode,
		CustomerAddress:  draft.CustomerAddress,
		RecipientName:    draft.RecipientName,
		RecipientAddress: draft.RecipientAddress,
		Incoterm:         draft.Incoterm,
		Note:             draft.Note,
		ValidityDays:     draft.ValidityDays,
		PaymentTermDays:  draft.PaymentTermDays,
		LeadTimeDays:     draft.LeadTimeDays,
		LeadTimeYears:    draft.LeadTimeYears,
		LeadTimeMonths:   draft.LeadTimeMonths,
		LeadTimeWeeks:    draft.LeadTimeWeeks,
		DiscountPercent:  draft.DiscountPercent,
		TaxZone:          draft.TaxZone,
		TaxCategory:      draft.TaxCategory,
		TaxRateBps:       draft.TaxRateBps,
		Items:            draft.Items,
		Totals:           draft.Totals,
		HTMLSnapshot:     draft.HTMLSnapshot,
		PDFData:          draft.PDFData,
		PDFPath:          draft.PDFPath,
	}, nil
}

func refuseReusedIdentities(ctx context.Context, tx pgx.Tx, schema, orgID string, quotationID int64, items []RevisionItem) error {
	previous := make(map[int]map[int]struct{}, len(items))
	var previousTop int
	rows, err := tx.Query(ctx, fmt.Sprintf(`
		SELECT ri.item_no, s.sub_no
		FROM %s.quotation_revision_items ri
		LEFT JOIN %s.quotation_revision_sub_items s ON s.revision_item_id = ri.id AND s.org_id = ri.org_id
		WHERE ri.org_id = $2 AND ri.revision_id = (
			SELECT id FROM %s.quotation_revisions
			WHERE quotation_id = $1 AND org_id = $2
			ORDER BY revision_number DESC LIMIT 1
		)`, schema, schema, schema), quotationID, orgID)
	if err != nil {
		return fmt.Errorf("read previous revision identity: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var itemNo int
		var subNo *int
		if err := rows.Scan(&itemNo, &subNo); err != nil {
			return fmt.Errorf("scan previous revision identity: %w", err)
		}
		subs, ok := previous[itemNo]
		if !ok {
			subs = make(map[int]struct{})
			previous[itemNo] = subs
		}
		if subNo != nil {
			subs[*subNo] = struct{}{}
		}
		if itemNo > previousTop {
			previousTop = itemNo
		}
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate previous revision identity: %w", err)
	}
	if len(previous) == 0 {
		return nil
	}

	for _, item := range items {
		subs, existed := previous[item.ItemNo]
		if !existed {
			if item.ItemNo <= previousTop {
				return fmt.Errorf("%w: item %d was not in the previous revision and is not above its highest item number %d",
					ErrQuotationItemIdentityReused, item.ItemNo, previousTop)
			}
			continue
		}
		subTop := 0
		for subNo := range subs {
			if subNo > subTop {
				subTop = subNo
			}
		}
		for _, sub := range item.SubItems {
			if _, exists := subs[sub.SubNo]; exists {
				continue
			}
			if sub.SubNo <= subTop {
				return fmt.Errorf("%w: item %d sub-item %d was not in the previous revision and is not above that item's highest sub-item number %d",
					ErrQuotationItemIdentityReused, item.ItemNo, sub.SubNo, subTop)
			}
		}
	}
	return nil
}

func validateRevisionDraft(draft RevisionDraft) error {
	if draft.CustomerCode < 1 || draft.CustomerName == "" {
		return fmt.Errorf("customer code and name are required")
	}
	if draft.Subject == "" || draft.RecipientName == "" || draft.RecipientAddress == "" {
		return fmt.Errorf("recipient and subject are required")
	}
	if utf8.RuneCountInString(draft.Note) > apicontract.MaxNoteLength {
		return fmt.Errorf("note cannot be longer than %d characters", apicontract.MaxNoteLength)
	}
	if len(draft.Items) == 0 {
		return fmt.Errorf("at least one quotation item is required")
	}
	if draft.DiscountPercent != 0 {
		return ErrQuotationHeaderDiscountRetired
	}
	if draft.HTMLSnapshot == "" {
		return fmt.Errorf("quotation HTML snapshot is required")
	}
	return nil
}

func upsertCustomer(ctx context.Context, tx pgx.Tx, schema, orgID string, draft RevisionDraft) (int64, error) {
	var customerID int64
	err := tx.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.customers (org_id, customer_code, legal_name)
		VALUES ($1, $2, $3)
		ON CONFLICT (org_id, customer_code) DO UPDATE SET legal_name = EXCLUDED.legal_name, updated_at = NOW()
		RETURNING id`, schema), orgID, draft.CustomerCode, draft.CustomerName).Scan(&customerID)
	if err != nil {
		return 0, fmt.Errorf("upsert customer: %w", err)
	}
	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.customer_addresses (org_id, customer_id, address, is_primary)
		SELECT $3, $1, $2, TRUE
		WHERE NOT EXISTS (
			SELECT 1 FROM %s.customer_addresses WHERE customer_id = $1 AND org_id = $3 AND is_primary = TRUE
		)`, schema, schema), customerID, draft.CustomerAddress, orgID); err != nil {
		return 0, fmt.Errorf("upsert customer address: %w", err)
	}
	return customerID, nil
}

func ensureQuotation(ctx context.Context, tx pgx.Tx, schema, orgID string, draft RevisionDraft, customerID int64) (int64, string, string, int16, error) {
	if draft.QuoteNumber == "" {
		if draft.RevisionNumber != 0 {
			return 0, "", "", 0, fmt.Errorf("new quotation must start at revision 0")
		}
		yy := CurrentYY()
		sequence, err := nextQuoteSequenceTx(ctx, tx, schema, orgID, int(draft.CustomerCode), yy)
		if err != nil {
			return 0, "", "", 0, err
		}
		quoteNumber := apicontract.FormatQuoteNumber(int(draft.CustomerCode), yy, sequence)
		var quoteID int64
		var quoteUUID string
		if draft.QuotationUUID != "" {
			if err := tx.QueryRow(ctx, fmt.Sprintf(`
				INSERT INTO %s.quotations (org_id, quote_number, customer_id, uuid)
				VALUES ($1, $2, $3, $4) RETURNING id, uuid::text`, schema),
				orgID, quoteNumber, customerID, draft.QuotationUUID).Scan(&quoteID, &quoteUUID); err != nil {
				return 0, "", "", 0, fmt.Errorf("insert quotation: %w", err)
			}
			return quoteID, quoteUUID, quoteNumber, 0, nil
		}
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotations (org_id, quote_number, customer_id)
			VALUES ($1, $2, $3) RETURNING id, uuid::text`, schema), orgID, quoteNumber, customerID).Scan(&quoteID, &quoteUUID); err != nil {
			return 0, "", "", 0, fmt.Errorf("insert quotation: %w", err)
		}
		return quoteID, quoteUUID, quoteNumber, 0, nil
	}

	var quoteID int64
	var quoteUUID string
	if err := tx.QueryRow(ctx, fmt.Sprintf(
		"SELECT id, uuid::text FROM %s.quotations WHERE quote_number = $1 AND org_id = $2 FOR UPDATE", schema,
	), draft.QuoteNumber, orgID).Scan(&quoteID, &quoteUUID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) && draft.RevisionNumber == 0 {
			newUUID := draft.QuotationUUID
			if newUUID == "" {
				var genErr error
				newUUID, genErr = NewQuotationUUID()
				if genErr != nil {
					return 0, "", "", 0, genErr
				}
			}
			if err := tx.QueryRow(ctx, fmt.Sprintf(`
				INSERT INTO %s.quotations (org_id, quote_number, customer_id, uuid)
				VALUES ($1, $2, $3, $4) RETURNING id, uuid::text`, schema), orgID, draft.QuoteNumber, customerID, newUUID).Scan(&quoteID, &quoteUUID); err != nil {
				return 0, "", "", 0, fmt.Errorf("insert quotation %q: %w", draft.QuoteNumber, err)
			}
			return quoteID, quoteUUID, draft.QuoteNumber, 0, nil
		}
		return 0, "", "", 0, fmt.Errorf("find quotation %q: %w", draft.QuoteNumber, err)
	}
	var expectedRevision int16
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT COALESCE(MAX(revision_number), -1) + 1
		FROM %s.quotation_revisions WHERE quotation_id = $1 AND org_id = $2`, schema), quoteID, orgID).Scan(&expectedRevision); err != nil {
		return 0, "", "", 0, fmt.Errorf("find next revision for quotation %q: %w", draft.QuoteNumber, err)
	}
	if draft.RevisionNumber != expectedRevision {
		return 0, "", "", 0, fmt.Errorf("revision %d is not the next revision; want %d", draft.RevisionNumber, expectedRevision)
	}
	return quoteID, quoteUUID, draft.QuoteNumber, draft.RevisionNumber, nil
}

func nextQuoteSequenceTx(ctx context.Context, tx pgx.Tx, schema, orgID string, customerCode, yy int) (int64, error) {
	key := SequenceKey(customerCode, yy)
	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.sequence_counters (org_id, name, next_value)
		VALUES ($1, $2, 1)
		ON CONFLICT (org_id, name) DO NOTHING`, schema), orgID, key); err != nil {
		return 0, fmt.Errorf("initialize quote sequence: %w", err)
	}
	var sequence int64
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		UPDATE %s.sequence_counters
		SET next_value = next_value + 1
		WHERE org_id = $1 AND name = $2 AND next_value <= $3
		RETURNING next_value - 1`, schema), orgID, key, SequenceMax).Scan(&sequence); err != nil {
		return 0, fmt.Errorf("allocate quote sequence: %w", err)
	}
	return sequence, nil
}

func rowDiscountAmount(enabled bool, listUnit, unit int64, qty int64) int64 {
	if !enabled {
		return 0
	}
	return (listUnit - unit) * qty
}

func nilIfEmptyBytes(value []byte) []byte {
	if len(value) == 0 {
		return nil
	}
	return value
}

func nilIfEmptyString(value string) *string {
	if value == "" {
		return nil
	}
	return &value
}

func (s *Store) AttachDocument(ctx context.Context, quotationID int64, revision int16, pdfData []byte, pdfPath string) error {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	if len(pdfData) == 0 && pdfPath == "" {
		return fmt.Errorf("pdf bytes or path are required")
	}
	command, err := pool.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotation_documents d
		SET pdf_data = $1, pdf_path = $2
		FROM %s.quotation_revisions r
		WHERE d.revision_id = r.id
		  AND d.org_id = $3 AND r.org_id = $3
		  AND r.quotation_id = $4 AND r.revision_number = $5`, s.configSchema(), s.configSchema()),
		nilIfEmptyBytes(pdfData), nilIfEmptyString(pdfPath), org.ID, quotationID, revision)
	if err != nil {
		return fmt.Errorf("attach quotation document: %w", err)
	}
	if command.RowsAffected() == 0 {
		return fmt.Errorf("quotation %d revision %d not found", quotationID, revision)
	}
	return nil
}
