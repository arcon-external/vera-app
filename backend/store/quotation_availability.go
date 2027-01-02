package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type QuotationAvailabilityItem struct {
	QuotationItemNo          int
	QuotationSubNo           *int
	Label                    string
	Description              string
	ParentDescription        string
	GroupKey                 string
	DescriptionLines         []string
	UoM                      string
	QuotedQuantityScaled     int64
	BoughtQuantityScaled     int64
	DraftQuantityScaled      int64
	RemainingQuantityScaled  int64
	OverBoughtQuantityScaled int64
	QuotedUnitPriceMinor     int64
}

type QuotationAvailability struct {
	QuotationID          int64
	RevisionNumber       int16
	LatestRevision       int16
	AllBought            bool
	LegacyHeaderDiscount bool
	SavedPOCount         int
	DraftPOCount         int
	Closed               bool
	ClosedAt             *time.Time
	ClosedReason         string
	ClosedByName         string
	ValidUntil           *time.Time
	ExpiredUnclosed      bool
	Items                []QuotationAvailabilityItem
}

func (s *Store) GetQuotationAvailability(ctx context.Context, quotationID int64) (QuotationAvailability, error) {
	return s.quotationAvailability(ctx, quotationID, -1)
}

func (s *Store) GetQuotationAvailabilityForRevision(
	ctx context.Context, quotationID int64, revision int16,
) (QuotationAvailability, error) {
	if revision < 0 {
		return QuotationAvailability{}, fmt.Errorf("%w: the revision must not be negative", ErrPOSourceInvalid)
	}
	return s.quotationAvailability(ctx, quotationID, revision)
}

func (s *Store) quotationAvailability(
	ctx context.Context, quotationID int64, revision int16,
) (QuotationAvailability, error) {
	return s.quotationAvailabilityAt(ctx, quotationID, revision, time.Now())
}

func (s *Store) quotationAvailabilityAt(
	ctx context.Context, quotationID int64, revision int16, now time.Time,
) (QuotationAvailability, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return QuotationAvailability{}, err
	}
	if quotationID < 1 {
		return QuotationAvailability{}, fmt.Errorf("%w: the quotation id is required", ErrPOSourceInvalid)
	}
	pool, err := s.poolOrError()
	if err != nil {
		return QuotationAvailability{}, err
	}
	return getQuotationAvailabilityAt(ctx, pool, s.configSchema(), org.ID, quotationID, revision, now)
}

func getQuotationAvailability(
	ctx context.Context,
	q purchaseOrderQuerier,
	schema, orgID string,
	quotationID int64,
	revision int16,
) (QuotationAvailability, error) {
	return getQuotationAvailabilityAt(ctx, q, schema, orgID, quotationID, revision, time.Now())
}

func getQuotationAvailabilityAt(
	ctx context.Context,
	q purchaseOrderQuerier,
	schema, orgID string,
	quotationID int64,
	revision int16,
	now time.Time,
) (QuotationAvailability, error) {
	var latestRevision, revisionNumber, discountPercent, revValidityDays pgtype.Int2
	var closedAt *time.Time
	var closedReason, closedByName string
	var revisionID pgtype.Int8
	var revIssuedAt pgtype.Timestamptz
	var savedCount, draftCount int
	err := q.QueryRow(ctx, fmt.Sprintf(`
		SELECT latest.revision_number,
		       r.id, r.revision_number, r.discount_percent,
		       r.created_at, r.validity_days,
		       q.closed_at, q.closed_reason, COALESCE(cb.display_name, ''),
		       (SELECT COUNT(*)
		        FROM %[1]s.purchase_orders po
		        WHERE po.org_id = $3 AND po.quotation_id = q.id
		          AND po.state = 'saved'),
		       (SELECT COUNT(*)
		        FROM %[1]s.purchase_orders po
		        WHERE po.org_id = $3 AND po.quotation_id = q.id
		          AND po.state = 'draft')
		FROM %[1]s.quotations q
		JOIN LATERAL (
			SELECT revision_number
			FROM %[1]s.quotation_revisions
			WHERE quotation_id = q.id AND org_id = $3
			ORDER BY revision_number DESC
			LIMIT 1
		) latest ON TRUE
		LEFT JOIN %[1]s.quotation_revisions r
		  ON r.quotation_id = q.id
		 AND r.org_id = $3
		 AND r.revision_number = CASE
		     WHEN $2::smallint < 0 THEN latest.revision_number
		     ELSE $2::smallint
		 END
		LEFT JOIN %[1]s.users cb ON cb.id = q.closed_by AND cb.org_id = $3
		WHERE q.id = $1 AND q.org_id = $3`, schema), quotationID, revision, orgID).Scan(
		&latestRevision,
		&revisionID,
		&revisionNumber,
		&discountPercent,
		&revIssuedAt,
		&revValidityDays,
		&closedAt,
		&closedReason,
		&closedByName,
		&savedCount,
		&draftCount,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return QuotationAvailability{}, ErrPOSourceNotFound
	}
	if err != nil {
		return QuotationAvailability{}, fmt.Errorf(
			"read quotation %d latest revision: %w", quotationID, err)
	}
	if !revisionID.Valid {
		return QuotationAvailability{}, ErrPurchaseOrderSourceNotFound
	}
	if revision < 0 {
		revision = latestRevision.Int16
	}

	leafRows, hasRevision, err := loadQuotationAvailabilityLeaves(
		ctx, q, schema, orgID, quotationID, revision)
	if err != nil {
		return QuotationAvailability{}, err
	}
	if !hasRevision {
		return QuotationAvailability{}, ErrPurchaseOrderSourceNotFound
	}

	validUntil, expired := quotationExpiryAt(revIssuedAt.Time, revValidityDays.Int16, now)
	availability := QuotationAvailability{
		QuotationID:          quotationID,
		RevisionNumber:       revisionNumber.Int16,
		LatestRevision:       latestRevision.Int16,
		LegacyHeaderDiscount: discountPercent.Int16 > 0,
		Closed:               closedAt != nil,
		ClosedAt:             closedAt,
		ClosedReason:         closedReason,
		ClosedByName:         closedByName,
		ValidUntil:           &validUntil,
		ExpiredUnclosed:      expired && closedAt == nil,
		Items:                make([]QuotationAvailabilityItem, 0, len(leafRows)),
		SavedPOCount:         savedCount,
		DraftPOCount:         draftCount,
	}
	availability.AllBought = len(leafRows) > 0
	for _, row := range leafRows {
		if err := validateAvailabilityLeaf(row); err != nil {
			return QuotationAvailability{}, err
		}
		quantity, err := scaledQuantity(row.Qty)
		if err != nil {
			return QuotationAvailability{}, err
		}
		var subNo *int
		var description string
		var descriptionLines []string
		var parentDescription string
		var groupKey string
		label := fmt.Sprintf("%d", row.ItemNo)
		if row.IsSub {
			value := row.SubNo
			subNo = &value
			label = fmt.Sprintf("%d.%d", row.ItemNo, row.SubNo)
			description = row.SubDescription
			descriptionLines = append([]string(nil), row.DescriptionLines...)
			parentDescription, _ = splitPurchaseOrderDescription(row.ItemDescription)
			groupKey = fmt.Sprintf("q:%d", row.ItemNo)
		} else {
			description, descriptionLines = splitPurchaseOrderDescription(row.ItemDescription)
		}
		remaining := quantity - row.Bought
		overBought := int64(0)
		if remaining < 0 {
			overBought = -remaining
			remaining = 0
		}
		availability.Items = append(availability.Items, QuotationAvailabilityItem{
			QuotationItemNo:          row.ItemNo,
			QuotationSubNo:           subNo,
			Label:                    label,
			Description:              description,
			ParentDescription:        parentDescription,
			GroupKey:                 groupKey,
			DescriptionLines:         descriptionLines,
			UoM:                      row.Uom,
			QuotedQuantityScaled:     quantity,
			BoughtQuantityScaled:     row.Bought,
			DraftQuantityScaled:      row.Draft,
			RemainingQuantityScaled:  remaining,
			OverBoughtQuantityScaled: overBought,
			QuotedUnitPriceMinor:     row.QuotedPrice,
		})
		if remaining > 0 {
			availability.AllBought = false
		}
	}
	return availability, nil
}

type availabilityLeafRow struct {
	ItemNo           int
	SubNo            int
	IsSub            bool
	ItemDescription  string
	SubDescription   string
	Qty              int64
	Uom              string
	ListPrice        int64
	QuotedPrice      int64
	CostPrice        int64
	DescriptionLines []string
	Bought           int64
	Draft            int64
}

func validateAvailabilityLeaf(row availabilityLeafRow) error {
	if row.IsSub {
		if err := checkSourceUnitPrice(row.ListPrice); err != nil {
			return fmt.Errorf("source sub-item %d: %w", row.SubNo, err)
		}
		if err := checkSourceUnitPrice(row.QuotedPrice); err != nil {
			return fmt.Errorf("source sub-item %d discounted price: %w", row.SubNo, err)
		}
		if err := checkSourceUnitPrice(row.CostPrice); err != nil {
			return fmt.Errorf("source sub-item %d cost: %w", row.SubNo, err)
		}
		return nil
	}
	if err := checkSourceUnitPrice(row.ListPrice); err != nil {
		return fmt.Errorf("source item %d: %w", row.ItemNo, err)
	}
	if err := checkSourceUnitPrice(row.QuotedPrice); err != nil {
		return fmt.Errorf("source item %d discounted price: %w", row.ItemNo, err)
	}
	if err := checkSourceUnitPrice(row.CostPrice); err != nil {
		return fmt.Errorf("source item %d cost: %w", row.ItemNo, err)
	}
	return nil
}

func loadQuotationAvailabilityLeaves(
	ctx context.Context,
	q purchaseOrderQuerier,
	schema, orgID string,
	quotationID int64,
	revision int16,
) ([]availabilityLeafRow, bool, error) {
	rows, err := q.Query(ctx, fmt.Sprintf(`
		WITH revision AS (
			SELECT id
			FROM %[1]s.quotation_revisions
			WHERE quotation_id = $1 AND revision_number = $2 AND org_id = $3
		),
		leaves AS (
			SELECT i.item_no, NULL::integer AS sub_no, FALSE AS is_sub,
			       i.description AS item_description, NULL::text AS sub_description,
			       i.qty, i.uom, i.list_unit_price AS list_price,
			       i.marginalized_unit_price AS quoted_price,
			       i.unit_price AS cost_price
			FROM revision r
			JOIN %[1]s.quotation_revision_items i ON i.revision_id = r.id AND i.org_id = $3
			WHERE NOT (i.show_sub_prices AND EXISTS (
				SELECT 1 FROM %[1]s.quotation_revision_sub_items s
				WHERE s.revision_item_id = i.id AND s.org_id = $3
			))
			UNION ALL
			SELECT i.item_no, s.sub_no, TRUE,
			       i.description, s.description,
			       s.qty, s.uom, s.list_unit_price,
			       s.unit_price, s.unit_cost
			FROM revision r
			JOIN %[1]s.quotation_revision_items i ON i.revision_id = r.id AND i.org_id = $3
			JOIN %[1]s.quotation_revision_sub_items s ON s.revision_item_id = i.id AND s.org_id = $3
			WHERE i.show_sub_prices
		),
		details AS (
			SELECT i.item_no, s.sub_no,
			       array_agg(ss.description ORDER BY ss.sub_sub_no)
			           FILTER (WHERE ss.description IS NOT NULL) AS details
			FROM revision r
			JOIN %[1]s.quotation_revision_items i ON i.revision_id = r.id AND i.org_id = $3
			JOIN %[1]s.quotation_revision_sub_items s ON s.revision_item_id = i.id AND s.org_id = $3
			JOIN %[1]s.quotation_revision_sub_sub_items ss
			  ON ss.revision_sub_item_id = s.id AND ss.org_id = $3
			WHERE i.show_sub_prices
			GROUP BY i.item_no, s.sub_no
		),
		bought AS (
			SELECT a.quotation_item_no,
			       COALESCE(a.quotation_sub_no, 0) AS sub_no,
			       COALESCE(SUM(a.quantity_scaled)
			           FILTER (WHERE po.state = 'saved'), 0)::bigint AS bought,
			       COALESCE(SUM(a.quantity_scaled)
			           FILTER (WHERE po.state = 'draft'), 0)::bigint AS draft
			FROM %[1]s.purchase_order_allocations a
			JOIN %[1]s.purchase_orders po ON po.id = a.purchase_order_id AND po.org_id = a.org_id
			WHERE a.org_id = $3 AND po.org_id = $3 AND a.quotation_id = $1
			GROUP BY a.quotation_item_no, COALESCE(a.quotation_sub_no, 0)
		)
		SELECT EXISTS (SELECT 1 FROM revision) AS has_revision,
		       COALESCE(l.item_no, 0),
		       COALESCE(l.sub_no, 0),
		       COALESCE(l.is_sub, FALSE),
		       COALESCE(l.item_description, ''),
		       COALESCE(l.sub_description, ''),
		       COALESCE(l.qty, 0),
		       COALESCE(l.uom, ''),
		       COALESCE(l.list_price, 0),
		       COALESCE(l.quoted_price, 0),
		       COALESCE(l.cost_price, 0),
		       COALESCE(d.details, ARRAY[]::text[]),
		       COALESCE(b.bought, 0),
		       COALESCE(b.draft, 0)
		FROM (SELECT 1) AS anchor
		LEFT JOIN leaves l ON TRUE
		LEFT JOIN details d
		  ON d.item_no = l.item_no AND d.sub_no = l.sub_no
		LEFT JOIN bought b
		  ON b.quotation_item_no = l.item_no
		 AND b.sub_no = COALESCE(l.sub_no, 0)
		ORDER BY l.item_no NULLS FIRST, l.sub_no NULLS FIRST`, schema),
		quotationID, revision, orgID)
	if err != nil {
		return nil, false, fmt.Errorf(
			"read quotation %d availability leaves: %w", quotationID, err)
	}
	defer rows.Close()
	out := make([]availabilityLeafRow, 0)
	hasRevision := false
	for rows.Next() {
		var row availabilityLeafRow
		var scanHasRevision bool
		var details []string
		if err := rows.Scan(
			&scanHasRevision,
			&row.ItemNo,
			&row.SubNo,
			&row.IsSub,
			&row.ItemDescription,
			&row.SubDescription,
			&row.Qty,
			&row.Uom,
			&row.ListPrice,
			&row.QuotedPrice,
			&row.CostPrice,
			&details,
			&row.Bought,
			&row.Draft,
		); err != nil {
			return nil, false, fmt.Errorf(
				"scan quotation %d availability leaf: %w", quotationID, err)
		}
		if scanHasRevision {
			hasRevision = true
		}
		if row.ItemNo == 0 {
			continue
		}
		row.DescriptionLines = details
		out = append(out, row)
	}
	if err := rows.Err(); err != nil {
		return nil, false, fmt.Errorf(
			"iterate quotation %d availability leaves: %w", quotationID, err)
	}
	return out, hasRevision, nil
}

func availabilityLeaf(availability QuotationAvailability, itemNo int, subNo *int) (QuotationAvailabilityItem, bool) {
	wantSub := 0
	if subNo != nil {
		wantSub = *subNo
	}
	for _, item := range availability.Items {
		haveSub := 0
		if item.QuotationSubNo != nil {
			haveSub = *item.QuotationSubNo
		}
		if item.QuotationItemNo == itemNo && haveSub == wantSub {
			return item, true
		}
	}
	return QuotationAvailabilityItem{}, false
}

func quotationExpiryAt(issuedAt time.Time, validityDays int16, now time.Time) (time.Time, bool) {
	issuedDay := CompanyDateOnly(issuedAt)
	validUntil := issuedDay.AddDate(0, 0, int(validityDays))
	return validUntil, companyToday(now).After(validUntil)
}
