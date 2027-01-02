package store

import (
	"context"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

var ErrPOSourceNotFound = errors.New("purchase order source quotation not found")

var ErrPOSourceInvalid = errors.New("purchase order source query is invalid")

const POSourcePageSize = 15

const POSourceQueueAwaiting = "awaiting"

const posSourceAwaitingPredicate = `q.closed_at IS NULL
	AND COALESCE(ss.remaining_leaf_count, 0) > 0
	AND COALESCE(po_counts.draft_count, 0) = 0`

type posSourceListQuery struct {
	page        int
	search      string
	hideUsed    bool
	excludePOID int64
	awaiting    bool
}

type POSourceActivePO struct {
	ID    int64
	State string
}

type POSourceOccupancy struct {
	ActivePO             *POSourceActivePO
	QuotationID          int64
	AllBought            bool
	RemainingLeafCount   int
	SavedPOCount         int
	DraftPOCount         int
	LegacyHeaderDiscount bool
	Closed               bool
	ClosedAt             *time.Time
	ClosedReason         string
	ClosedByName         string
	ValidUntil           *time.Time
	ExpiredUnclosed      bool
}

type POSourceQuotation struct {
	QuoteNumber          string
	Subject              string
	CustomerName         string
	ActivePO             *POSourceActivePO
	ID                   int64
	LatestRevision       int16
	IssuedRevisionCount  int
	LeafCount            int
	RemainingLeafCount   int
	SavedPOCount         int
	DraftPOCount         int
	AllBought            bool
	LegacyHeaderDiscount bool
	Closed               bool
	ClosedAt             *time.Time
	ClosedReason         string
	ValidUntil           *time.Time
	ExpiredUnclosed      bool
}

type POSourceRevision struct {
	IssuedAt time.Time
	Revision int16
}

type POSourceQuotationDetail struct {
	QuoteNumber  string
	Subject      string
	CustomerName string
	ID           int64
	Revisions    []POSourceRevision
}

type POSourceValidation struct {
	Quotation      POSourceQuotation
	Reason         string
	RevisionNumber int16
	Valid          bool
}

const (
	POSourceReasonQuotationNotFound = "quotation_not_found"
	POSourceReasonRevisionNotFound  = "revision_not_found"
)

func (s *Store) ListPOSourceQuotations(ctx context.Context, page int, search string, hideUsed bool, excludePOID int64) ([]POSourceQuotation, int, error) {
	return s.listPOSourceQuotations(ctx, posSourceListQuery{
		page:        page,
		search:      search,
		hideUsed:    hideUsed,
		excludePOID: excludePOID,
	})
}

func (s *Store) ListAwaitingPOSourceQuotations(ctx context.Context, page int, search string) ([]POSourceQuotation, int, error) {
	return s.listPOSourceQuotations(ctx, posSourceListQuery{
		page:     page,
		search:   search,
		awaiting: true,
	})
}

func (s *Store) listPOSourceQuotations(ctx context.Context, query posSourceListQuery) ([]POSourceQuotation, int, error) {
	page := query.page
	search := query.search
	hideUsed := query.hideUsed
	excludePOID := query.excludePOID
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return nil, 0, err
	}
	if excludePOID < 0 {
		return nil, 0, fmt.Errorf("%w: the excluded purchase order id must not be negative", ErrPOSourceInvalid)
	}
	if query.awaiting && (hideUsed || excludePOID > 0) {
		return nil, 0, fmt.Errorf("%w: queue=awaiting cannot be combined with hideUsed or excludePOId", ErrPOSourceInvalid)
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, 0, err
	}
	schema := s.configSchema()
	if excludePOID > 0 {
		var exists bool
		if err := pool.QueryRow(ctx, fmt.Sprintf(`
			SELECT EXISTS (
				SELECT 1 FROM %s.purchase_orders WHERE id = $1 AND org_id = $2
			)`, schema), excludePOID, org.ID).Scan(&exists); err != nil {
			return nil, 0, fmt.Errorf("resolve the purchase order %d to exclude: %w", excludePOID, err)
		}
		if !exists {
			return nil, 0, ErrPurchaseOrderNotFound
		}
	}
	if page < 1 {
		page = 1
	}
	if int64(page-1) > math.MaxInt64/POSourcePageSize {
		return nil, 0, fmt.Errorf(
			"%w: page %d is past the largest representable offset", ErrPOSourceInvalid, page)
	}
	offset := int64(page-1) * POSourcePageSize
	now := time.Now()

	availability := fmt.Sprintf(`
		WITH latest AS (
			SELECT DISTINCT ON (r.quotation_id)
			       r.quotation_id, r.id AS revision_id, r.revision_number, r.discount_percent
			FROM %[1]s.quotation_revisions r
			JOIN %[1]s.quotations q ON q.id = r.quotation_id AND q.org_id = $2
			WHERE r.org_id = $2
			ORDER BY r.quotation_id, r.revision_number DESC
		),
		leaves AS (
			SELECT l.quotation_id, i.item_no, NULL::integer AS sub_no,
			       i.qty * %[2]d AS quoted_qty
			FROM latest l
			JOIN %[1]s.quotation_revision_items i
			  ON i.revision_id = l.revision_id AND i.org_id = $2
			WHERE NOT i.show_sub_prices
			   OR NOT EXISTS (
			       SELECT 1 FROM %[1]s.quotation_revision_sub_items s
			       WHERE s.revision_item_id = i.id AND s.org_id = $2)
			UNION ALL
			SELECT l.quotation_id, i.item_no, s.sub_no, s.qty * %[2]d
			FROM latest l
			JOIN %[1]s.quotation_revision_items i
			  ON i.revision_id = l.revision_id AND i.org_id = $2
			JOIN %[1]s.quotation_revision_sub_items s
			  ON s.revision_item_id = i.id AND s.org_id = $2
			WHERE i.show_sub_prices
		),
		bought AS (
			SELECT a.quotation_id, a.quotation_item_no,
			       COALESCE(a.quotation_sub_no, 0) AS sub_no,
			       SUM(a.quantity_scaled) AS bought_qty
			FROM %[1]s.purchase_order_allocations a
			JOIN %[1]s.purchase_orders po ON po.id = a.purchase_order_id AND po.org_id = a.org_id
			WHERE a.org_id = $2 AND po.org_id = $2 AND po.state = 'saved'
			  AND ($3 = 0 OR po.id <> $3)
			GROUP BY 1, 2, 3
		),
		source_state AS (
			SELECT l.quotation_id,
			       COUNT(*) AS leaf_count,
			       COUNT(*) FILTER (
			           WHERE COALESCE(b.bought_qty, 0) < l.quoted_qty
			       ) AS remaining_leaf_count,
			       BOOL_AND(COALESCE(b.bought_qty, 0) >= l.quoted_qty) AS all_bought
			FROM leaves l
			LEFT JOIN bought b
			  ON b.quotation_id = l.quotation_id
			 AND b.quotation_item_no = l.item_no
			 AND b.sub_no = COALESCE(l.sub_no, 0)
			GROUP BY l.quotation_id
		)`, schema, QuantityScale)

	from := fmt.Sprintf(`
		FROM %[1]s.quotations q
		JOIN LATERAL (
			SELECT r.revision_number, r.subject, r.discount_percent,
			       r.created_at, r.validity_days
			FROM %[1]s.quotation_revisions r
			WHERE r.quotation_id = q.id AND r.org_id = $2
			ORDER BY r.revision_number DESC
			LIMIT 1
		) l ON TRUE
		JOIN %[1]s.customers c ON c.id = q.customer_id AND c.org_id = $2
		JOIN (
			SELECT r.quotation_id, COUNT(*) AS issued_revision_count
			FROM %[1]s.quotation_revisions r
			JOIN %[1]s.quotations q2 ON q2.id = r.quotation_id AND q2.org_id = $2
			WHERE r.org_id = $2
			GROUP BY r.quotation_id
		) counts ON counts.quotation_id = q.id
		LEFT JOIN source_state ss ON ss.quotation_id = q.id
		LEFT JOIN LATERAL (
			SELECT id, state
			FROM %[1]s.purchase_orders
			WHERE quotation_id = q.id AND org_id = $2
			ORDER BY (state = 'draft') DESC, id DESC
			LIMIT 1
		) active ON TRUE
		LEFT JOIN (
			SELECT quotation_id,
			       COUNT(*) FILTER (WHERE state = 'saved') AS saved_count,
			       COUNT(*) FILTER (WHERE state = 'draft') AS draft_count
			FROM %[1]s.purchase_orders
			WHERE org_id = $2 AND quotation_id IS NOT NULL
			GROUP BY quotation_id
		) po_counts ON po_counts.quotation_id = q.id`, schema)

	today := companyToday(now).Format(time.DateOnly)
	where := " WHERE q.org_id = $2 AND (NOT $1 OR q.closed_at IS NOT NULL OR (l.created_at AT TIME ZONE 'Asia/Jakarta')::date + l.validity_days >= $4::date)"
	args := []any{hideUsed, org.ID, excludePOID, today}
	if query.awaiting {
		where = " WHERE ($1 IS FALSE) AND q.org_id = $2 AND " + posSourceAwaitingPredicate
		args = []any{hideUsed, org.ID, excludePOID}
	}
	if term := strings.TrimSpace(search); term != "" {
		pattern := "%" + escapeLike(term) + "%"
		searchPlaceholder := fmt.Sprintf("$%d", len(args)+1)
		where += fmt.Sprintf(`
			AND (
				q.quote_number ILIKE %[7]s ESCAPE '\'
				OR EXISTS (
					SELECT 1 FROM %[1]s.quotation_revisions sr
					WHERE sr.quotation_id = q.id AND sr.org_id = $2
					  AND sr.subject ILIKE %[7]s ESCAPE '\'
				)
				OR c.legal_name ILIKE %[7]s ESCAPE '\'
				OR EXISTS (
					SELECT 1 FROM %[2]s.quotation_revision_items i
					JOIN %[3]s.quotation_revisions sr ON sr.id = i.revision_id
					WHERE sr.quotation_id = q.id AND sr.org_id = $2 AND i.org_id = $2
					  AND i.description ILIKE %[7]s ESCAPE '\'
				)
				OR EXISTS (
					SELECT 1 FROM %[4]s.quotation_revision_sub_items si
					JOIN %[5]s.quotation_revision_items i ON i.id = si.revision_item_id
					JOIN %[6]s.quotation_revisions sr ON sr.id = i.revision_id
					WHERE sr.quotation_id = q.id AND sr.org_id = $2 AND i.org_id = $2 AND si.org_id = $2
					  AND si.description ILIKE %[7]s ESCAPE '\'
				)
			)`, schema, schema, schema, schema, schema, schema, searchPlaceholder)
		args = append(args, pattern)
	}

	pageArgs := append([]any{}, args...)
	orderBy := "q.id DESC"
	limitPlaceholder := len(pageArgs) + 1
	offsetPlaceholder := len(pageArgs) + 2
	if query.awaiting {
		pageArgs = append(pageArgs, today)
		todayPlaceholder := fmt.Sprintf("$%d", len(pageArgs))
		issuedDay := "(l.created_at AT TIME ZONE 'Asia/Jakarta')::date"
		validUntilExpr := fmt.Sprintf("(%s + l.validity_days)", issuedDay)
		expiredExpr := fmt.Sprintf("(%s < %s::date)", validUntilExpr, todayPlaceholder)
		orderBy = fmt.Sprintf(
			"%s DESC, %s ASC NULLS LAST, l.created_at DESC, q.id DESC",
			expiredExpr, validUntilExpr)
		limitPlaceholder = len(pageArgs) + 1
		offsetPlaceholder = len(pageArgs) + 2
	}
	rows, err := pool.Query(ctx, availability+fmt.Sprintf(`
		SELECT q.id, q.quote_number, c.legal_name, l.subject,
		       l.revision_number, counts.issued_revision_count,
		       active.id, active.state,
		       COALESCE(ss.leaf_count, 0),
		       COALESCE(ss.remaining_leaf_count, 0),
		       COALESCE(po_counts.saved_count, 0),
		       COALESCE(po_counts.draft_count, 0),
		       COALESCE(ss.all_bought, FALSE),
		       (l.discount_percent > 0),
		       q.closed_at, q.closed_reason, l.created_at, l.validity_days,
		       COUNT(*) OVER() AS total_count
		%s%s
		ORDER BY %s
		LIMIT $%d OFFSET $%d`, from, where, orderBy, limitPlaceholder, offsetPlaceholder),
		append(pageArgs, POSourcePageSize, offset)...)
	if err != nil {
		return nil, 0, fmt.Errorf("list po source quotations: %w", err)
	}
	defer rows.Close()

	var total int
	quotations := make([]POSourceQuotation, 0, POSourcePageSize)
	for rows.Next() {
		var quotation POSourceQuotation
		var activeID pgtype.Int8
		var activeState pgtype.Text
		var closedAt *time.Time
		var closedReason string
		var issuedAt time.Time
		var validityDays int16
		var rowTotal int
		if err := rows.Scan(
			&quotation.ID,
			&quotation.QuoteNumber,
			&quotation.CustomerName,
			&quotation.Subject,
			&quotation.LatestRevision,
			&quotation.IssuedRevisionCount,
			&activeID,
			&activeState,
			&quotation.LeafCount,
			&quotation.RemainingLeafCount,
			&quotation.SavedPOCount,
			&quotation.DraftPOCount,
			&quotation.AllBought,
			&quotation.LegacyHeaderDiscount,
			&closedAt,
			&closedReason,
			&issuedAt,
			&validityDays,
			&rowTotal,
		); err != nil {
			return nil, 0, fmt.Errorf("scan po source quotation: %w", err)
		}
		total = rowTotal
		quotation.Closed = closedAt != nil
		quotation.ClosedAt = closedAt
		quotation.ClosedReason = closedReason
		validUntil, expired := quotationExpiryAt(issuedAt, validityDays, now)
		quotation.ValidUntil = &validUntil
		quotation.ExpiredUnclosed = expired && closedAt == nil
		if activeID.Valid {
			quotation.ActivePO = &POSourceActivePO{
				ID:    activeID.Int64,
				State: activeState.String,
			}
		}
		quotations = append(quotations, quotation)
	}
	if err := rows.Err(); err != nil {
		return nil, 0, fmt.Errorf("iterate po source quotations: %w", err)
	}
	if len(quotations) == 0 && offset > 0 {
		if err := pool.QueryRow(ctx, availability+" SELECT COUNT(*) "+from+where, args...).Scan(&total); err != nil {
			return nil, 0, fmt.Errorf("count po source quotations: %w", err)
		}
	}
	return quotations, total, nil
}

func escapeLike(term string) string {
	replacer := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return replacer.Replace(term)
}

func (s *Store) ListPOSourceRevisions(ctx context.Context, quotationID int64) (POSourceQuotationDetail, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return POSourceQuotationDetail{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return POSourceQuotationDetail{}, err
	}
	schema := s.configSchema()

	var detail POSourceQuotationDetail
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT q.id, q.quote_number, c.legal_name, l.subject
		FROM %s.quotations q
		JOIN LATERAL (
			SELECT subject FROM %s.quotation_revisions r
			WHERE r.quotation_id = q.id AND r.org_id = $2
			ORDER BY r.revision_number DESC
			LIMIT 1
		) l ON TRUE
		JOIN %s.customers c ON c.id = q.customer_id AND c.org_id = $2
		WHERE q.id = $1 AND q.org_id = $2`, schema, schema, schema), quotationID, org.ID).Scan(
		&detail.ID, &detail.QuoteNumber, &detail.CustomerName, &detail.Subject)
	if errors.Is(err, pgx.ErrNoRows) {
		return POSourceQuotationDetail{}, ErrPOSourceNotFound
	}
	if err != nil {
		return POSourceQuotationDetail{}, fmt.Errorf("load po source quotation %d: %w", quotationID, err)
	}

	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT revision_number, created_at
		FROM %s.quotation_revisions
		WHERE quotation_id = $1 AND org_id = $2
		ORDER BY revision_number DESC`, schema), quotationID, org.ID)
	if err != nil {
		return POSourceQuotationDetail{}, fmt.Errorf("list po source revisions: %w", err)
	}
	defer rows.Close()
	detail.Revisions = make([]POSourceRevision, 0, 4)
	for rows.Next() {
		var revision POSourceRevision
		if err := rows.Scan(&revision.Revision, &revision.IssuedAt); err != nil {
			return POSourceQuotationDetail{}, fmt.Errorf("scan po source revision: %w", err)
		}
		detail.Revisions = append(detail.Revisions, revision)
	}
	if err := rows.Err(); err != nil {
		return POSourceQuotationDetail{}, fmt.Errorf("iterate po source revisions: %w", err)
	}
	return detail, nil
}

func (s *Store) ValidatePOSource(ctx context.Context, quotationID int64, revision int16) (POSourceValidation, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return POSourceValidation{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return POSourceValidation{}, err
	}
	schema := s.configSchema()

	var validation POSourceValidation
	validation.RevisionNumber = revision
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT q.id, q.quote_number, c.legal_name, l.subject,
		       l.revision_number, counts.issued_revision_count
		FROM %s.quotations q
		JOIN LATERAL (
			SELECT revision_number, subject FROM %s.quotation_revisions r
			WHERE r.quotation_id = q.id AND r.org_id = $2
			ORDER BY r.revision_number DESC
			LIMIT 1
		) l ON TRUE
		JOIN %s.customers c ON c.id = q.customer_id AND c.org_id = $2
		JOIN (
			SELECT r.quotation_id, COUNT(*) AS issued_revision_count
			FROM %s.quotation_revisions r
			WHERE r.org_id = $2
			GROUP BY r.quotation_id
		) counts ON counts.quotation_id = q.id
		WHERE q.id = $1 AND q.org_id = $2`, schema, schema, schema, schema), quotationID, org.ID).Scan(
		&validation.Quotation.ID,
		&validation.Quotation.QuoteNumber,
		&validation.Quotation.CustomerName,
		&validation.Quotation.Subject,
		&validation.Quotation.LatestRevision,
		&validation.Quotation.IssuedRevisionCount,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		validation.Reason = POSourceReasonQuotationNotFound
		return validation, nil
	}
	if err != nil {
		return POSourceValidation{}, fmt.Errorf("validate po source quotation %d: %w", quotationID, err)
	}

	var issued bool
	if err := pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT TRUE FROM %s.quotation_revisions
		WHERE quotation_id = $1 AND revision_number = $2 AND org_id = $3`, schema),
		quotationID, revision, org.ID).Scan(&issued); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			validation.Reason = POSourceReasonRevisionNotFound
			return validation, nil
		}
		return POSourceValidation{}, fmt.Errorf("validate po source revision: %w", err)
	}
	validation.Valid = issued
	return validation, nil
}

func (s *Store) GetPOSourceOccupancy(ctx context.Context, quotationID int64) (POSourceOccupancy, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return POSourceOccupancy{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return POSourceOccupancy{}, err
	}
	schema := s.configSchema()
	availability, err := getQuotationAvailability(ctx, pool, schema, org.ID, quotationID, -1)
	if err != nil {
		if errors.Is(err, ErrPurchaseOrderSourceNotFound) {
			return POSourceOccupancy{}, ErrPOSourceNotFound
		}
		return POSourceOccupancy{}, err
	}
	occupancy := POSourceOccupancy{
		QuotationID:          quotationID,
		AllBought:            availability.AllBought,
		RemainingLeafCount:   availabilityRemainingLeaves(availability),
		SavedPOCount:         availability.SavedPOCount,
		DraftPOCount:         availability.DraftPOCount,
		LegacyHeaderDiscount: availability.LegacyHeaderDiscount,
		Closed:               availability.Closed,
		ClosedAt:             availability.ClosedAt,
		ClosedReason:         availability.ClosedReason,
		ClosedByName:         availability.ClosedByName,
		ValidUntil:           availability.ValidUntil,
		ExpiredUnclosed:      availability.ExpiredUnclosed,
	}
	var activeID int64
	var activeState string
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT id, state FROM %s.purchase_orders
		WHERE org_id = $1 AND quotation_id = $2
		ORDER BY (state = 'draft') DESC, id DESC
		LIMIT 1`, schema), org.ID, quotationID).Scan(&activeID, &activeState)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return POSourceOccupancy{}, fmt.Errorf(
			"read po source occupancy for quotation %d: %w", quotationID, err)
	}
	if err == nil {
		occupancy.ActivePO = &POSourceActivePO{ID: activeID, State: activeState}
	}
	return occupancy, nil
}

func availabilityRemainingLeaves(availability QuotationAvailability) int {
	remaining := 0
	for _, item := range availability.Items {
		if item.RemainingQuantityScaled > 0 {
			remaining++
		}
	}
	return remaining
}
