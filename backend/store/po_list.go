package store

import (
	"context"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

const PurchaseOrderListPageSize = 15

const PurchaseOrderListMaxPageSize = 100

const (
	PurchaseOrderSourceMissingAny     = "any"
	PurchaseOrderSourceMissingOnly    = "only"
	PurchaseOrderSourceMissingExclude = "exclude"
)

type PurchaseOrderListQuery struct {
	Search           string
	State            string
	CustomerIDs      []int64
	ReceivedFrom     *time.Time
	ReceivedTo       *time.Time
	SourceMissing    string
	BusinessCategory string
	Page             int
	PageSize         int
}

type PurchaseOrderListRow struct {
	UUID             string
	State            string
	PONumber         string
	QuoteNumber      string
	CustomerName     string
	ReceivedDate     time.Time
	Currency         string
	ID               int64
	CustomerID       int64
	SourceRevision   int16
	SourceMissing    bool
	SourceState      string
	BusinessCategory string
}

type PurchaseOrderListCustomer struct {
	Name string
	ID   int64
}

type PurchaseOrderListPage struct {
	Rows       []PurchaseOrderListRow
	Customers  []PurchaseOrderListCustomer
	Page       int
	PageSize   int
	Total      int
	TotalPages int
}

func (s *Store) ListPurchaseOrders(ctx context.Context, query PurchaseOrderListQuery) (PurchaseOrderListPage, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrderListPage{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return PurchaseOrderListPage{}, err
	}

	page := query.Page
	if page < 1 {
		page = 1
	}
	pageSize, err := purchaseOrderEffectivePageSize(query.PageSize)
	if err != nil {
		return PurchaseOrderListPage{}, err
	}
	size := int64(pageSize)
	if int64(page-1) > math.MaxInt64/size {
		return PurchaseOrderListPage{}, fmt.Errorf(
			"%w: page %d is past the largest representable offset", ErrPurchaseOrderInvalid, page)
	}
	offset := int64(page-1) * size
	state := strings.TrimSpace(query.State)
	switch state {
	case "", PurchaseOrderStateDraft, PurchaseOrderStateSaved:
	default:
		return PurchaseOrderListPage{}, fmt.Errorf("%w: unknown state filter %q", ErrPurchaseOrderInvalid, query.State)
	}
	sourceMissing := strings.TrimSpace(query.SourceMissing)
	if sourceMissing == "" {
		sourceMissing = PurchaseOrderSourceMissingAny
	}
	switch sourceMissing {
	case PurchaseOrderSourceMissingAny, PurchaseOrderSourceMissingOnly, PurchaseOrderSourceMissingExclude:
	default:
		return PurchaseOrderListPage{}, fmt.Errorf("%w: unknown source-missing filter %q",
			ErrPurchaseOrderInvalid, query.SourceMissing)
	}
	from := normalizeDate(query.ReceivedFrom)
	to := normalizeDate(query.ReceivedTo)
	if !from.IsZero() && !to.IsZero() && from.After(to) {
		return PurchaseOrderListPage{}, fmt.Errorf("%w: received-from must not be after received-to", ErrPurchaseOrderInvalid)
	}
	category, err := NormalizePurchaseOrderBusinessCategory(query.BusinessCategory)
	if err != nil {
		return PurchaseOrderListPage{}, err
	}

	schema := s.configSchema()
	fromClause := fmt.Sprintf(`
		FROM %s.purchase_orders po
		LEFT JOIN %s.quotations q ON q.id = po.quotation_id AND q.org_id = po.org_id`, schema, schema)

	where := " WHERE po.org_id = $1"
	args := []any{org.ID}
	if term := strings.TrimSpace(query.Search); term != "" {
		pattern := "%" + escapeLike(term) + "%"
		args = append(args, pattern)
		placeholder := fmt.Sprintf("$%d", len(args))
		where += fmt.Sprintf(`
			AND (
				COALESCE(po.po_number, '') ILIKE %s ESCAPE '\'
				OR COALESCE(q.quote_number, po.former_quote_number, '') ILIKE %s ESCAPE '\'
				OR po.customer_name ILIKE %s ESCAPE '\'
			)`, placeholder, placeholder, placeholder)
	}
	if len(query.CustomerIDs) > 0 {
		args = append(args, query.CustomerIDs)
		where += fmt.Sprintf(" AND po.customer_id = ANY($%d)", len(args))
	}
	if state != "" {
		args = append(args, state)
		where += fmt.Sprintf(" AND po.state = $%d", len(args))
	}
	if !from.IsZero() {
		args = append(args, from.Format("2006-01-02"))
		where += fmt.Sprintf(" AND po.received_date >= $%d::date", len(args))
	}
	if !to.IsZero() {
		args = append(args, to.Format("2006-01-02"))
		where += fmt.Sprintf(" AND po.received_date <= $%d::date", len(args))
	}
	if category != PurchaseOrderBusinessCategoryUnassigned {
		args = append(args, category)
		where += fmt.Sprintf(" AND po.business_category = $%d", len(args))
	}
	switch sourceMissing {
	case PurchaseOrderSourceMissingOnly:
		where += " AND q.id IS NULL"
	case PurchaseOrderSourceMissingExclude:
		where += " AND q.id IS NOT NULL"
	}

	pageArgs := append(append([]any(nil), args...), pageSize, offset)
	batch := &pgx.Batch{}
	batch.Queue(fmt.Sprintf(`
		SELECT po.id, po.uuid::text, po.state, COALESCE(po.po_number, ''),
		       COALESCE(q.quote_number, po.former_quote_number, ''), po.source_revision,
		       po.customer_id, po.customer_name, po.received_date, po.currency,
		       (q.id IS NULL),
		       CASE WHEN po.quotation_id IS NOT NULL THEN 'live'
		            WHEN po.former_quotation_id IS NOT NULL THEN 'former'
		            ELSE 'never' END,
		       po.business_category,
		       COUNT(*) OVER() AS total_count
		%s%s
		ORDER BY po.received_date DESC, po.id DESC
		LIMIT $%d OFFSET $%d`, fromClause, where, len(args)+1, len(args)+2),
		pageArgs...)
	batch.Queue(fmt.Sprintf(`
		SELECT customer_id, customer_name FROM (
			SELECT DISTINCT ON (customer_id) customer_id, customer_name
			FROM %s.purchase_orders
			WHERE org_id = $1 AND customer_id IS NOT NULL
			ORDER BY customer_id, received_date DESC, id DESC
		) latest
		ORDER BY customer_name, customer_id`, schema), org.ID)
	batchResults := pool.SendBatch(ctx, batch)
	rows, err := batchResults.Query()
	if err != nil {
		_ = batchResults.Close()
		return PurchaseOrderListPage{}, fmt.Errorf("list purchase orders: %w", err)
	}

	var total int
	result := make([]PurchaseOrderListRow, 0, pageSize)
	for rows.Next() {
		var row PurchaseOrderListRow
		var sourceRevision pgtype.Int2
		var customerID pgtype.Int8
		var rowTotal int
		if err := rows.Scan(
			&row.ID,
			&row.UUID,
			&row.State,
			&row.PONumber,
			&row.QuoteNumber,
			&sourceRevision,
			&customerID,
			&row.CustomerName,
			&row.ReceivedDate,
			&row.Currency,
			&row.SourceMissing,
			&row.SourceState,
			&row.BusinessCategory,
			&rowTotal,
		); err != nil {
			rows.Close()
			_ = batchResults.Close()
			return PurchaseOrderListPage{}, fmt.Errorf("scan purchase order row: %w", err)
		}
		total = rowTotal
		if sourceRevision.Valid {
			row.SourceRevision = sourceRevision.Int16
		}
		if customerID.Valid {
			row.CustomerID = customerID.Int64
		}
		result = append(result, row)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		_ = batchResults.Close()
		return PurchaseOrderListPage{}, fmt.Errorf("iterate purchase orders: %w", err)
	}
	rows.Close()

	customerRows, err := batchResults.Query()
	if err != nil {
		_ = batchResults.Close()
		return PurchaseOrderListPage{}, fmt.Errorf("list purchase order customers: %w", err)
	}
	customers := make([]PurchaseOrderListCustomer, 0)
	for customerRows.Next() {
		var customer PurchaseOrderListCustomer
		if err := customerRows.Scan(&customer.ID, &customer.Name); err != nil {
			customerRows.Close()
			_ = batchResults.Close()
			return PurchaseOrderListPage{}, fmt.Errorf("scan purchase order customer: %w", err)
		}
		customers = append(customers, customer)
	}
	if err := customerRows.Err(); err != nil {
		customerRows.Close()
		_ = batchResults.Close()
		return PurchaseOrderListPage{}, fmt.Errorf("iterate purchase order customers: %w", err)
	}
	customerRows.Close()
	if err := batchResults.Close(); err != nil {
		return PurchaseOrderListPage{}, fmt.Errorf("close purchase order list batch: %w", err)
	}

	if len(result) == 0 && offset > 0 {
		if err := pool.QueryRow(ctx, "SELECT COUNT(*) "+fromClause+where, args...).Scan(&total); err != nil {
			return PurchaseOrderListPage{}, fmt.Errorf("count purchase orders: %w", err)
		}
	}

	totalPages := total / pageSize
	if total%pageSize != 0 {
		totalPages++
	}
	if totalPages < 1 {
		totalPages = 1
	}
	return PurchaseOrderListPage{
		Rows:       result,
		Customers:  customers,
		Page:       page,
		PageSize:   pageSize,
		Total:      total,
		TotalPages: totalPages,
	}, nil
}

func purchaseOrderEffectivePageSize(requested int) (int, error) {
	switch {
	case requested == 0:
		return PurchaseOrderListPageSize, nil
	case requested < 0 || requested > PurchaseOrderListMaxPageSize:
		return 0, fmt.Errorf("%w: page size %d is outside 1..%d",
			ErrPurchaseOrderInvalid, requested, PurchaseOrderListMaxPageSize)
	}
	return requested, nil
}

func listPurchaseOrderCustomers(ctx context.Context, q purchaseOrderQuerier, schema, orgID string) ([]PurchaseOrderListCustomer, error) {
	rows, err := q.Query(ctx, fmt.Sprintf(`
		SELECT customer_id, customer_name FROM (
			SELECT DISTINCT ON (customer_id) customer_id, customer_name
			FROM %s.purchase_orders
			WHERE org_id = $1 AND customer_id IS NOT NULL
			ORDER BY customer_id, received_date DESC, id DESC
		) latest
		ORDER BY customer_name, customer_id`, schema), orgID)
	if err != nil {
		return nil, fmt.Errorf("list purchase order customers: %w", err)
	}
	defer rows.Close()

	customers := make([]PurchaseOrderListCustomer, 0, 8)
	for rows.Next() {
		var customer PurchaseOrderListCustomer
		if err := rows.Scan(&customer.ID, &customer.Name); err != nil {
			return nil, fmt.Errorf("scan purchase order customer: %w", err)
		}
		customers = append(customers, customer)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate purchase order customers: %w", err)
	}
	return customers, nil
}
