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

// ErrListQueryInvalid is returned when a paged list request names a page size,
// search length or token count outside the #725 contract. The HTTP layer maps
// it to a 400 with a stable code; the store never silently clamps a caller's
// page size.
var ErrListQueryInvalid = errors.New("invalid list query")

// ListQuery is one paged, searchable list request shared by the quotation
// archive and the drafts list (#725). Page below 1 means the first page;
// PageSize 0 keeps the default (apicontract.ListPageSizeDefault); any other
// PageSize must be 1..apicontract.ListPageSizeMax. Search is trimmed and
// split on whitespace into at most ListSearchMaxTokens tokens.
type ListQuery struct {
	Page     int
	PageSize int
	Search   string
}

// ErrQuotationHeaderDiscountRetired refuses a new revision that carries a
// whole-order discount. Row discounts are the pricing model for new revisions;
// a stored legacy revision remains readable and is never rewritten.
var ErrQuotationHeaderDiscountRetired = errors.New("whole-order quotation discounts are retired; use row discounts")

// ErrQuotationItemIdentityReused refuses a revision that gives a line or part
// a number the previous revision used for something else (#648). Item and sub
// numbers are the stable identity purchase history, Unsold remainders and
// ghost rows point at; reusing one would move that history to a different
// product without anyone editing it. Removing a line is fine — the number
// simply stops appearing — and a genuinely new line must be numbered above
// every number the previous revision carried.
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

// RevisionSubItem is one priced part of a package line, stored as part of the
// immutable revision snapshot. The parent line's stored price is already the
// sum of these; the sub rows carry the composition.
//
// SubItems are the part's detail lines, description-only: they have no
// standalone values, so the table holds nothing to sum.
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

// RevisionSubSubItem is one detail line beneath a stored sub-item. Description
// only and numbered within its parent; there is nothing here to price.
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

// RevisionDraft is a complete immutable snapshot. QuoteNumber may be empty
// for a new quotation; the store allocates its sequence in the same
// transaction and starts that quotation at revision 0.
type RevisionDraft struct {
	TaxCategory      string
	PDFPath          string
	CustomerName     string
	CustomerAddress  string
	QuotationUUID    string
	RecipientName    string
	RecipientAddress string
	Subject          string
	// Note is the optional quotation-level note the revision printed and
	// signed. Its source is the restricted Markdown subset (#540). Empty means
	// no note; it is emitted only then in the canonical payload, which is what
	// keeps pre-note codes verifying.
	Note       string
	Incoterm   string
	IssuerName string
	// Currency is the company's ISO 4217 code at issue time, stored per
	// revision beside the issuer name: a later company change must not
	// rewrite history or break old signatures.
	Currency        string
	CanonicalSHA256 string
	SigKeyID        string
	Signature       string
	TaxZone         string
	DocumentHash    string
	ServiceCategory string
	QuoteNumber     string
	HTMLSnapshot    string
	TaxType         string
	Items           []RevisionItem
	PDFData         []byte
	Totals          RevisionTotals
	TaxRateBps      int16
	CustomerCode    int16
	DiscountPercent int16
	LeadTimeDays    int16
	LeadTimeYears   int16
	LeadTimeMonths  int16
	LeadTimeWeeks   int16
	PaymentTermDays int16
	ValidityDays    int16
	RevisionNumber  int16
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
	// Closed is the archive badge (#656). The closure itself is quotation-level,
	// so the summary reports it beside the latest revision it is showing.
	Closed bool
}

type QuotationRecord struct {
	UUID             string
	ServiceCategory  string
	PDFPath          string
	CustomerAddress  string
	RecipientName    string
	RecipientAddress string
	Incoterm         string
	CanonicalSHA256  string
	SigKeyID         string
	Signature        string
	ShortID          string
	TaxZone          string
	TaxCategory      string
	HTMLSnapshot     string
	// Note is the quotation-level note this revision printed and signed.
	// Empty for revisions issued before the note existed.
	Note string
	// HasDocument reports whether the revision has a stored document: PDF bytes
	// or a path. It is scanned from the same expression the separate
	// HasDocumentPDF query used, so the answer is identical -- including for an
	// empty-but-not-null pdf_data, which that check counted as present and
	// len(PDFData) > 0 would not. The point of carrying it is that GetQuotation
	// already selects both columns, so asking again was a round trip for a fact
	// already in hand.
	HasDocument        bool
	TaxType            string
	AvailableRevisions []int16
	// Currency is the code the revision was issued in, for money displays
	// built from this record. History, not the live profile.
	Currency string
	// Closure (#656): who closed the quotation, when and why. A reopen clears
	// all three; quotation_closure_events keeps the history.
	ClosedAt     *time.Time
	ClosedByName string
	ClosedReason string
	// ValidUntil and ExpiredUnclosed are the latest issued revision's offer
	// window (#656), not the requested revision's: a reissue resets the clock,
	// so an old page cannot declare a quotation expired after it was renewed.
	// ExpiredUnclosed is false while closed -- closure wins.
	ValidUntil      *time.Time
	ExpiredUnclosed bool
	Items           []RevisionItem
	PDFData         []byte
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
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	schema := s.configSchema()
	// One row per quotation: DISTINCT ON collapses each quotation to its
	// highest revision, so the archive shows the latest state of every quote.
	// The company name is that revision's snapshot; old rows without one keep
	// the live customer fallback.
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT DISTINCT ON (q.id)
		       q.id, q.quote_number, r.revision_number,
		       COALESCE(NULLIF(r.recipient_company, ''), c.legal_name),
		       r.subject, r.created_at, t.customer_grand_total, r.currency,
		       (q.closed_at IS NOT NULL)
		FROM %s.quotations q
		JOIN %s.customers c ON c.id = q.customer_id
		JOIN %s.quotation_revisions r ON r.quotation_id = q.id
		JOIN %s.quotation_revision_totals t ON t.revision_id = r.id
		ORDER BY q.id DESC, r.revision_number DESC`, schema, schema, schema, schema))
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

// QuotationListPage is one page of the archive plus the matching count. A
// page past the end carries no rows and still reports the true Total.
type QuotationListPage struct {
	Quotations []QuotationSummary
	Page       int
	PageSize   int
	Total      int
	TotalPages int
}

// ListQuotationsPage returns one page of the quotation archive, newest
// quotation first, optionally narrowed by a whitespace-tokenized search. The
// search is case-insensitive and ANDed across tokens; each token matches the
// quotation number, the latest revision's customer snapshot or its subject.
// Only the latest revision is searched, so an older revision's subject cannot
// surface a quotation whose current document does not match.
func (s *Store) ListQuotationsPage(ctx context.Context, query ListQuery) (QuotationListPage, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return QuotationListPage{}, err
	}
	page, pageSize, offset, err := normalizeListQuery(query)
	if err != nil {
		return QuotationListPage{}, err
	}
	args := make([]any, 0, apicontract.ListSearchMaxTokens+2)
	searchClause, err := listSearchClause(query.Search,
		[]string{"quote_number", "customer_name", "subject"}, &args)
	if err != nil {
		return QuotationListPage{}, err
	}

	schema := s.configSchema()
	// One row per quotation at its newest revision, resolved before filtering
	// so a match only ever reads the revision the archive displays.
	latest := fmt.Sprintf(`
		SELECT DISTINCT ON (q.id)
		       q.id, q.quote_number, r.revision_number,
		       COALESCE(NULLIF(r.recipient_company, ''), c.legal_name) AS customer_name,
		       r.subject, r.created_at, t.customer_grand_total, r.currency,
		       (q.closed_at IS NOT NULL) AS closed
		FROM %[1]s.quotations q
		JOIN %[1]s.customers c ON c.id = q.customer_id
		JOIN %[1]s.quotation_revisions r ON r.quotation_id = q.id
		JOIN %[1]s.quotation_revision_totals t ON t.revision_id = r.id
		ORDER BY q.id DESC, r.revision_number DESC`, schema)
	where := " WHERE TRUE" + searchClause

	var total int
	if err := pool.QueryRow(ctx, "SELECT COUNT(*) FROM ("+latest+") latest"+where, args...).
		Scan(&total); err != nil {
		return QuotationListPage{}, fmt.Errorf("count quotations: %w", err)
	}

	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT id, quote_number, revision_number, customer_name, subject,
		       created_at, customer_grand_total, currency, closed
		FROM (%s) latest%s
		ORDER BY id DESC
		LIMIT $%d OFFSET $%d`, latest, where, len(args)+1, len(args)+2),
		append(args, pageSize, offset)...)
	if err != nil {
		return QuotationListPage{}, fmt.Errorf("list quotations page: %w", err)
	}
	defer rows.Close()

	quotations := make([]QuotationSummary, 0, pageSize)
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
			return QuotationListPage{}, fmt.Errorf("scan quotation summary page: %w", err)
		}
		quotations = append(quotations, quotation)
	}
	if err := rows.Err(); err != nil {
		return QuotationListPage{}, fmt.Errorf("iterate quotation summary page: %w", err)
	}
	return QuotationListPage{
		Quotations: quotations,
		Page:       page,
		PageSize:   pageSize,
		Total:      total,
		TotalPages: listTotalPages(total, pageSize),
	}, nil
}

// normalizeListQuery resolves the shared paging rules (#725). Page below one
// means the first page, PageSize zero keeps the default, and any other size
// outside 1..ListPageSizeMax is refused rather than clamped. The offset is
// guarded before multiplying so an unrepresentably large page is a validation
// error, never a negative OFFSET from Postgres.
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

// listSearchClause turns the trimmed search into an ANDed OR-over-fields
// predicate, appending one escaped ILIKE pattern per whitespace token to args.
// More than ListSearchMaxChars characters or ListSearchMaxTokens tokens is
// refused; a blank search means no filter.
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

// listTotalPages rounds the match count up to whole pages, reporting one page
// for an empty result so a pager always has a valid current page.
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
	pool, err := s.poolOrError()
	if err != nil {
		return QuotationRecord{}, err
	}
	schema := s.configSchema()
	// The revision's own recipient_company is the company name the document
	// printed. Revisions written before the snapshot existed store an empty
	// string and fall back to the live customer row, which is how they
	// behaved before the column existed.
	filter := fmt.Sprintf(`
		SELECT q.id, q.uuid::text, q.quote_number, r.revision_number, c.customer_code,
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
		       latest.created_at, latest.validity_days
		FROM %s.quotations q
		JOIN %s.customers c ON c.id = q.customer_id
		LEFT JOIN %s.users cb ON cb.id = q.closed_by
		LEFT JOIN LATERAL (
			SELECT lr.created_at, lr.validity_days
			FROM %s.quotation_revisions lr
			WHERE lr.quotation_id = q.id
			ORDER BY lr.revision_number DESC
			LIMIT 1
		) latest ON TRUE
		LEFT JOIN LATERAL (
			SELECT address FROM %s.customer_addresses
			WHERE customer_id = c.id AND is_primary = TRUE LIMIT 1
		) ca ON TRUE
		JOIN %s.quotation_revisions r ON r.quotation_id = q.id
		JOIN %s.quotation_revision_totals t ON t.revision_id = r.id
		JOIN %s.quotation_documents d ON d.revision_id = r.id
		WHERE q.id = $1`, schema, schema, schema, schema, schema, schema, schema, schema)
	args := []any{quotationID}
	if revision == nil {
		filter += " ORDER BY r.revision_number DESC LIMIT 1"
	} else {
		filter += " AND r.revision_number = $2"
		args = append(args, *revision)
	}

	var record QuotationRecord
	var latestIssuedAt time.Time
	var latestValidityDays int16
	err = pool.QueryRow(ctx, filter, args...).Scan(
		&record.ID,
		&record.UUID,
		&record.QuoteNumber,
		&record.RevisionNumber,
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

	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT item_no, description, qty, uom, unit_price, margin_enabled,
		       margin_percent, margin_amount, original_total,
		       marginalized_unit_price, marginalized_total, show_sub_prices,
		       discount_enabled, discount_percent, list_unit_price
		FROM %s.quotation_revision_items
		WHERE revision_id = (
			SELECT r.id FROM %s.quotation_revisions r
			WHERE r.quotation_id = $1 AND ($2::SMALLINT IS NULL OR r.revision_number = $2)
			ORDER BY r.revision_number DESC LIMIT 1
		)
		ORDER BY item_no`, schema, schema), quotationID, revision)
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

	// Sub-item rows come back joined to their parent item's number. The sub
	// rows key to the storage row (revision item identity), but items within
	// one revision are unique by number, so attachment here goes by number.
	subRows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT ri.item_no, s.sub_no, s.description, s.qty, s.uom, s.unit_cost,
		       s.margin_enabled, s.margin_percent, s.unit_price, s.margin_amount, s.total,
		       s.discount_enabled, s.discount_percent, s.list_unit_price
		FROM %s.quotation_revision_sub_items s
		JOIN %s.quotation_revision_items ri ON ri.id = s.revision_item_id
		WHERE ri.revision_id = (
			SELECT r.id FROM %s.quotation_revisions r
			WHERE r.quotation_id = $1 AND ($2::SMALLINT IS NULL OR r.revision_number = $2)
			ORDER BY r.revision_number DESC LIMIT 1
		)
		ORDER BY ri.item_no, s.sub_no`, schema, schema, schema), quotationID, revision)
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

	// Detail lines walk up through both levels: sub-sub-items key to a
	// sub-item row, which keys to an item row, so the join returns the two
	// parent numbers the record's in-memory tree hangs off.
	detailRows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT ri.item_no, s.sub_no, ss.sub_sub_no, ss.description
		FROM %s.quotation_revision_sub_sub_items ss
		JOIN %s.quotation_revision_sub_items s ON s.id = ss.revision_sub_item_id
		JOIN %s.quotation_revision_items ri ON ri.id = s.revision_item_id
		WHERE ri.revision_id = (
			SELECT r.id FROM %s.quotation_revisions r
			WHERE r.quotation_id = $1 AND ($2::SMALLINT IS NULL OR r.revision_number = $2)
			ORDER BY r.revision_number DESC LIMIT 1
		)
		ORDER BY ri.item_no, s.sub_no, ss.sub_sub_no`, schema, schema, schema, schema), quotationID, revision)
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

// ListRevisionNumbers returns a quotation's revision numbers, newest first.
//
// Split out of GetQuotation because the revisions endpoint needs this and
// nothing else. It used to call GetQuotation, which selects html_snapshot and
// pdf_data -- so every click pulled the whole document out of Postgres to return
// a handful of int16s, and PDFs are the largest column in the database. The
// UNIQUE (quotation_id, revision_number) index already serves this.
//
// The result is never nil, so a caller can serialise it without a nil check
// turning into a JSON null on the wire.
func (s *Store) ListRevisionNumbers(ctx context.Context, quotationID int64) ([]int16, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT revision_number FROM %s.quotation_revisions
		WHERE quotation_id = $1
		ORDER BY revision_number DESC`, s.configSchema()), quotationID)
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

// DeleteQuotation removes a quotation and its cascade directly. It is the
// internal primitive older integration tests use; the HTTP API no longer exposes
// it (#480 replaced the unconfirmed route with POST /v1/deletions, which requires
// an admin, a reason, the typed number and -- for a chain -- the ten-letter
// challenge). Do not add a handler for this method: a deletion without the
// confirmation contract is the bypass #480 exists to close.
func (s *Store) DeleteQuotation(ctx context.Context, quotationID int64) error {
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	command, err := pool.Exec(ctx, fmt.Sprintf(
		"DELETE FROM %s.quotations WHERE id = $1", s.configSchema(),
	), quotationID)
	if err != nil {
		return fmt.Errorf("delete quotation %d: %w", quotationID, err)
	}
	if command.RowsAffected() == 0 {
		return fmt.Errorf("quotation %d not found", quotationID)
	}
	return nil
}

func (s *Store) SaveRevision(ctx context.Context, draft RevisionDraft) (QuotationRecord, error) {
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
	customerID, err := upsertCustomer(ctx, tx, schema, draft)
	if err != nil {
		return QuotationRecord{}, err
	}

	quoteID, quoteUUID, quoteNumber, revisionNumber, err := ensureQuotation(ctx, tx, schema, draft, customerID)
	if err != nil {
		return QuotationRecord{}, err
	}
	// #656: a new issued revision changes the closed population under the
	// report, so a closed quotation is revised only after an explicit reopen.
	// Only an existing quotation can be closed: a first revision creates the
	// row, and the row is already locked when it existed.
	if draft.QuoteNumber != "" {
		var closedAt *time.Time
		if err := tx.QueryRow(ctx, fmt.Sprintf(
			`SELECT closed_at FROM %s.quotations WHERE id = $1`, schema), quoteID).Scan(&closedAt); err != nil {
			return QuotationRecord{}, fmt.Errorf("read quotation %d closure: %w", quoteID, err)
		}
		if closedAt != nil {
			return QuotationRecord{}, ErrQuotationClosed
		}
	}

	// #648: item and sub numbers are the stable identity purchase history keyed
	// on, so a revision cannot hand a number the previous revision used for
	// something else to a new product. This runs inside the transaction, after
	// the quotation row is locked, and before anything is written: a refused
	// revision leaves the quotation exactly as it was.
	if err := refuseReusedIdentities(ctx, tx, schema, quoteID, draft.Items); err != nil {
		return QuotationRecord{}, err
	}

	var revisionID int64
	// An empty draft currency stores as the default, exactly like the column
	// would: revisions written before this column existed read back as IDR,
	// and so does a draft that never set one.
	currencyCode := currency.Normalize(draft.Currency)
	err = tx.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotation_revisions (
			quotation_id, revision_number, recipient_name, recipient_address,
			subject, incoterm, validity_days, payment_term_days, lead_time_days,
			lead_time_years, lead_time_months, lead_time_weeks,
			discount_percent, tax_zone, tax_category, tax_rate_bps,
			tax_type, service_category,
			short_id, signature, sig_key_id, canonical_sha256, issuer_name, currency,
			recipient_company, note
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)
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
		// The company name this revision prints. Stored beside the issuer and
		// currency snapshots so a later customer rename cannot rewrite the
		// document or the bytes its verification code recomputes.
		draft.CustomerName,
		// The quotation-level note, part of this immutable revision. Empty
		// stores as the column default and emits nothing when signed.
		draft.Note,
	).Scan(&revisionID)
	if err != nil {
		return QuotationRecord{}, fmt.Errorf("insert quotation revision %d: %w", revisionNumber, err)
	}

	for _, item := range draft.Items {
		var itemID int64
		// RETURNING id: sub-item rows key to the storage row, not the item
		// number, so the snapshot of one revision's composition hangs off the
		// same identity the totals hang off.
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotation_revision_items (
				revision_id, item_no, description, qty, uom, unit_price,
				margin_enabled, margin_percent, margin_amount, original_total,
				marginalized_unit_price, marginalized_total, show_sub_prices,
				discount_enabled, discount_percent, list_unit_price
			) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`, schema),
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
		).Scan(&itemID); err != nil {
			return QuotationRecord{}, fmt.Errorf("insert quotation revision item %d: %w", item.ItemNo, err)
		}

		for _, sub := range item.SubItems {
			var subID int64
			if err := tx.QueryRow(ctx, fmt.Sprintf(`
				INSERT INTO %s.quotation_revision_sub_items (
					revision_item_id, sub_no, description, qty, uom, unit_cost,
					margin_enabled, margin_percent, unit_price, margin_amount, total,
					discount_enabled, discount_percent, list_unit_price
				) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`, schema),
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
			).Scan(&subID); err != nil {
				return QuotationRecord{}, fmt.Errorf("insert quotation revision item %d sub-item %d: %w", item.ItemNo, sub.SubNo, err)
			}

			for _, low := range sub.SubSubItems {
				if _, err := tx.Exec(ctx, fmt.Sprintf(`
					INSERT INTO %s.quotation_revision_sub_sub_items (
						revision_sub_item_id, sub_sub_no, description
					) VALUES ($1,$2,$3)`, schema),
					subID,
					low.SubSubNo,
					low.Description,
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
			ppn_amount, customer_grand_total
		) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`, schema),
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
			revision_id, html_snapshot, pdf_data, pdf_path, sha256
		) VALUES ($1,$2,$3,$4,$5)`, schema),
		revisionID,
		draft.HTMLSnapshot,
		nilIfEmptyBytes(draft.PDFData),
		nilIfEmptyString(draft.PDFPath),
		documentHash,
	); err != nil {
		return QuotationRecord{}, fmt.Errorf("insert quotation document: %w", err)
	}

	if _, err := tx.Exec(ctx, fmt.Sprintf(
		"UPDATE %s.quotations SET updated_at = NOW() WHERE id = $1",
		schema,
	), quoteID); err != nil {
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

// refuseReusedIdentities compares a revision's submitted numbers with the
// immediately previous revision's. A submitted number that the previous
// revision did not carry, and that is not above its highest number, is a reused
// identity: some other line or part may still have history keyed on it. Numbers
// present in the previous revision are edits and are always allowed, and
// numbers above its maximum are new lines.
func refuseReusedIdentities(ctx context.Context, tx pgx.Tx, schema string, quotationID int64, items []RevisionItem) error {
	previous := make(map[int]map[int]struct{}, len(items))
	var previousTop int
	rows, err := tx.Query(ctx, fmt.Sprintf(`
		SELECT ri.item_no, s.sub_no
		FROM %s.quotation_revision_items ri
		LEFT JOIN %s.quotation_revision_sub_items s ON s.revision_item_id = ri.id
		WHERE ri.revision_id = (
			SELECT id FROM %s.quotation_revisions
			WHERE quotation_id = $1
			ORDER BY revision_number DESC LIMIT 1
		)`, schema, schema, schema), quotationID)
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
		// The first revision of this quotation has no identities to reuse.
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

func upsertCustomer(ctx context.Context, tx pgx.Tx, schema string, draft RevisionDraft) (int64, error) {
	var customerID int64
	err := tx.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.customers (customer_code, legal_name)
		VALUES ($1, $2)
		ON CONFLICT (customer_code) DO UPDATE SET legal_name = EXCLUDED.legal_name, updated_at = NOW()
		RETURNING id`, schema), draft.CustomerCode, draft.CustomerName).Scan(&customerID)
	if err != nil {
		return 0, fmt.Errorf("upsert customer: %w", err)
	}
	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.customer_addresses (customer_id, address, is_primary)
		SELECT $1, $2, TRUE
		WHERE NOT EXISTS (
			SELECT 1 FROM %s.customer_addresses WHERE customer_id = $1 AND is_primary = TRUE
		)`, schema, schema), customerID, draft.CustomerAddress); err != nil {
		return 0, fmt.Errorf("upsert customer address: %w", err)
	}
	return customerID, nil
}

func ensureQuotation(ctx context.Context, tx pgx.Tx, schema string, draft RevisionDraft, customerID int64) (int64, string, string, int16, error) {
	if draft.QuoteNumber == "" {
		if draft.RevisionNumber != 0 {
			return 0, "", "", 0, fmt.Errorf("new quotation must start at revision 0")
		}
		yy := CurrentYY()
		sequence, err := nextQuoteSequenceTx(ctx, tx, schema, int(draft.CustomerCode), yy)
		if err != nil {
			return 0, "", "", 0, err
		}
		quoteNumber := apicontract.FormatQuoteNumber(int(draft.CustomerCode), yy, sequence)
		var quoteID int64
		var quoteUUID string
		if draft.QuotationUUID != "" {
			if err := tx.QueryRow(ctx, fmt.Sprintf(`
				INSERT INTO %s.quotations (quote_number, customer_id, uuid)
				VALUES ($1, $2, $3) RETURNING id, uuid::text`, schema),
				quoteNumber, customerID, draft.QuotationUUID).Scan(&quoteID, &quoteUUID); err != nil {
				return 0, "", "", 0, fmt.Errorf("insert quotation: %w", err)
			}
			return quoteID, quoteUUID, quoteNumber, 0, nil
		}
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.quotations (quote_number, customer_id)
			VALUES ($1, $2) RETURNING id, uuid::text`, schema), quoteNumber, customerID).Scan(&quoteID, &quoteUUID); err != nil {
			return 0, "", "", 0, fmt.Errorf("insert quotation: %w", err)
		}
		return quoteID, quoteUUID, quoteNumber, 0, nil
	}

	var quoteID int64
	var quoteUUID string
	if err := tx.QueryRow(ctx, fmt.Sprintf(
		"SELECT id, uuid::text FROM %s.quotations WHERE quote_number = $1 FOR UPDATE", schema,
	), draft.QuoteNumber).Scan(&quoteID, &quoteUUID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) && draft.RevisionNumber == 0 {
			// First revision of a quotation the API already numbered: the
			// insert must reuse the caller's identity, never the column
			// default, or the printed handle and the stored handle diverge
			// (production incident: snapshot QR resolved to nothing).
			newUUID := draft.QuotationUUID
			if newUUID == "" {
				var genErr error
				newUUID, genErr = NewQuotationUUID()
				if genErr != nil {
					return 0, "", "", 0, genErr
				}
			}
			if err := tx.QueryRow(ctx, fmt.Sprintf(`
				INSERT INTO %s.quotations (quote_number, customer_id, uuid)
				VALUES ($1, $2, $3) RETURNING id, uuid::text`, schema), draft.QuoteNumber, customerID, newUUID).Scan(&quoteID, &quoteUUID); err != nil {
				return 0, "", "", 0, fmt.Errorf("insert quotation %q: %w", draft.QuoteNumber, err)
			}
			return quoteID, quoteUUID, draft.QuoteNumber, 0, nil
		}
		return 0, "", "", 0, fmt.Errorf("find quotation %q: %w", draft.QuoteNumber, err)
	}
	var expectedRevision int16
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT COALESCE(MAX(revision_number), -1) + 1
		FROM %s.quotation_revisions WHERE quotation_id = $1`, schema), quoteID).Scan(&expectedRevision); err != nil {
		return 0, "", "", 0, fmt.Errorf("find next revision for quotation %q: %w", draft.QuoteNumber, err)
	}
	if draft.RevisionNumber != expectedRevision {
		return 0, "", "", 0, fmt.Errorf("revision %d is not the next revision; want %d", draft.RevisionNumber, expectedRevision)
	}
	return quoteID, quoteUUID, draft.QuoteNumber, draft.RevisionNumber, nil
}

func nextQuoteSequenceTx(ctx context.Context, tx pgx.Tx, schema string, customerCode, yy int) (int64, error) {
	key := SequenceKey(customerCode, yy)
	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.sequence_counters (name, next_value)
		VALUES ($1, 1)
		ON CONFLICT (name) DO NOTHING`, schema), key); err != nil {
		return 0, fmt.Errorf("initialize quote sequence: %w", err)
	}
	var sequence int64
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		UPDATE %s.sequence_counters
		SET next_value = next_value + 1
		WHERE name = $1 AND next_value <= $2
		RETURNING next_value - 1`, schema), key, SequenceMax).Scan(&sequence); err != nil {
		return 0, fmt.Errorf("allocate quote sequence: %w", err)
	}
	return sequence, nil
}

// rowDiscountAmount is the money a row's discount came off, derived rather
// than stored (see migration 020) so there is only ever one copy of the truth.
//
// Gated on DiscountEnabled for a reason that is easy to miss: migration 020
// added list_unit_price with DEFAULT 0, so every revision written before it
// reads a list price of zero. Deriving unconditionally would turn those rows
// into a negative discount -- 0 - unit -- a figure that never meant anything.
// A row with no discount of its own has no discount money.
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

// AttachDocument stores PDF bytes/path for an existing revision's document
// row. It is how the desktop uploads locally rendered PDFs after a
// server-side export persisted the revision with only the HTML snapshot.
func (s *Store) AttachDocument(ctx context.Context, quotationID int64, revision int16, pdfData []byte, pdfPath string) error {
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
		  AND r.quotation_id = $3 AND r.revision_number = $4`, s.configSchema(), s.configSchema()),
		nilIfEmptyBytes(pdfData), nilIfEmptyString(pdfPath), quotationID, revision)
	if err != nil {
		return fmt.Errorf("attach quotation document: %w", err)
	}
	if command.RowsAffected() == 0 {
		return fmt.Errorf("quotation %d revision %d not found", quotationID, revision)
	}
	return nil
}
