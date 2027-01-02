package store

import (
	"context"
	"fmt"
	"math"
	"time"

	"github.com/jackc/pgx/v5"

	"vera-app/backend/poreport"
)

func (s *Store) ReportPurchaseOrderFulfillment(
	ctx context.Context, query poreport.FulfillmentQuery, now time.Time,
) (poreport.FulfillmentPage, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return poreport.FulfillmentPage{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return poreport.FulfillmentPage{}, err
	}
	query, err = poreport.NormalizeFulfillmentQuery(query)
	if err != nil {
		return poreport.FulfillmentPage{}, err
	}

	size := int64(query.PageSize)
	if int64(query.Page-1) > math.MaxInt64/size {
		return poreport.FulfillmentPage{}, fmt.Errorf(
			"%w: page %d is past the largest representable offset",
			poreport.ErrInvalid, query.Page)
	}
	offset := int64(query.Page-1) * size
	asOf := companyToday(now)
	asOfText := asOf.Format(time.DateOnly)
	tokens, err := poreport.FulfillmentSearchTokens(query.Search)
	if err != nil {
		return poreport.FulfillmentPage{}, err
	}
	searchTokens := make([]string, 0, len(tokens))
	for _, token := range tokens {
		searchTokens = append(searchTokens, escapeLike(token))
	}

	tx, err := pool.BeginTx(ctx, pgx.TxOptions{
		IsoLevel:   pgx.RepeatableRead,
		AccessMode: pgx.ReadOnly,
	})
	if err != nil {
		return poreport.FulfillmentPage{}, fmt.Errorf("begin purchase order fulfillment read: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	filterSQL := purchaseOrderFulfillmentFilterSQL(s.configSchema())
	filterArgs := []any{org.ID, query.Currency, query.Status, searchTokens, asOfText}

	page := poreport.FulfillmentPage{
		AsOf:       asOfText,
		Filter:     query,
		Quotations: []poreport.FulfillmentQuotation{},
		Page:       query.Page,
		PageSize:   query.PageSize,
	}
	rows, err := tx.Query(ctx, filterSQL+`
SELECT quotation_id, quote_number, customer_name, subject, currency, latest_revision,
       issued_at, valid_until, status, COUNT(*) OVER() AS total_count
FROM filtered
ORDER BY issued_at DESC, quotation_id DESC
LIMIT $6 OFFSET $7`, append(filterArgs, query.PageSize, offset)...)
	if err != nil {
		return poreport.FulfillmentPage{}, fmt.Errorf("read purchase order fulfillment page: %w", err)
	}
	var quotationIDs []int64
	var total int
	for rows.Next() {
		var row fulfillmentQuotationRow
		var rowTotal int
		if err := rows.Scan(&row.QuotationID, &row.QuoteNumber, &row.CustomerName,
			&row.Subject, &row.Currency, &row.LatestRevision, &row.IssuedAt,
			&row.ValidUntil, &row.Status, &rowTotal); err != nil {
			rows.Close()
			return poreport.FulfillmentPage{}, fmt.Errorf("scan purchase order fulfillment quotation: %w", err)
		}
		total = rowTotal
		page.Quotations = append(page.Quotations, poreport.FulfillmentQuotation{
			QuotationID:    row.QuotationID,
			QuoteNumber:    row.QuoteNumber,
			CustomerName:   row.CustomerName,
			Subject:        row.Subject,
			Currency:       row.Currency,
			LatestRevision: row.LatestRevision,
			IssuedAt:       row.IssuedAt.Format(time.DateOnly),
			ValidUntil:     row.ValidUntil.Format(time.DateOnly),
			Status:         row.Status,
			Items:          []poreport.FulfillmentItem{},
			ExtraExpenses:  []poreport.FulfillmentExtraExpense{},
		})
		quotationIDs = append(quotationIDs, row.QuotationID)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return poreport.FulfillmentPage{}, fmt.Errorf("iterate purchase order fulfillment quotations: %w", err)
	}
	rows.Close()
	if len(page.Quotations) == 0 && offset > 0 {
		if err := tx.QueryRow(ctx, filterSQL+`
SELECT COUNT(*) FROM filtered`, filterArgs...).Scan(&total); err != nil {
			return poreport.FulfillmentPage{}, fmt.Errorf("count purchase order fulfillment: %w", err)
		}
	}
	page.Total = total
	page.TotalPages = total / query.PageSize
	if total%query.PageSize != 0 {
		page.TotalPages++
	}
	if page.TotalPages < 1 {
		page.TotalPages = 1
	}
	if total == 0 || offset >= int64(total) {
		return page, nil
	}
	if err := s.fillPurchaseOrderFulfillment(ctx, tx, org.ID, query.Currency, quotationIDs, page.Quotations); err != nil {
		return poreport.FulfillmentPage{}, err
	}
	return page, nil
}

type fulfillmentQuotationRow struct {
	QuotationID    int64
	QuoteNumber    string
	CustomerName   string
	Subject        string
	Currency       string
	LatestRevision int16
	IssuedAt       time.Time
	ValidUntil     time.Time
	Status         string
}

type fulfillmentLeafKey struct {
	QuotationID int64
	ItemNo      int
	SubNo       int
}

type fulfillmentItemRow struct {
	QuotationID          int64
	ItemNo               int
	SubNo                int
	QuotedQuantityScaled *int64
	QuotedUnitPriceMinor *int64
	CostUnitMinor        *int64
	Description          string
	BoughtQuantityScaled int64
	RevenueMinor         int64
	CostedRevenueMinor   int64
	CapitalScaled        int64
	BoughtAtQuotedMinor  int64
	Removed              bool
}

type fulfillmentContributionRow struct {
	QuotationID             int64
	ItemNo                  int
	SubNo                   int
	ID                      int64
	PONumber                string
	State                   string
	ReceivedDate            time.Time
	AllocatedQuantityScaled int64
	GroupTitle              string
	Description             string
}

type fulfillmentExtraRow struct {
	QuotationID     int64
	PurchaseOrderID int64
	PONumber        string
	LineNumber      int
	Description     string
	QuantityScaled  int64
	UoM             string
	AmountMinor     int64
	GroupTitle      string
}

func (s *Store) fillPurchaseOrderFulfillment(
	ctx context.Context,
	tx pgx.Tx,
	orgID string,
	currency string,
	quotationIDs []int64,
	quotations []poreport.FulfillmentQuotation,
) error {
	schema := s.configSchema()
	index := make(map[int64]int, len(quotations))
	for position := range quotations {
		index[quotations[position].QuotationID] = position
	}

	contributions := make(map[fulfillmentLeafKey][]poreport.FulfillmentContribution)
	groupTitles := make(map[fulfillmentLeafKey]string)
	descriptions := make(map[fulfillmentLeafKey]string)

	batch := &pgx.Batch{}
	batch.Queue(purchaseOrderFulfillmentContributionsSQL(schema), orgID, currency, quotationIDs)
	batch.Queue(purchaseOrderFulfillmentItemsSQL(schema), orgID, currency, quotationIDs)
	batch.Queue(purchaseOrderFulfillmentExtrasSQL(schema), orgID, currency, quotationIDs)
	batchResults := tx.SendBatch(ctx, batch)

	rows, err := batchResults.Query()
	if err != nil {
		_ = batchResults.Close()
		return fmt.Errorf("read purchase order fulfillment contributions: %w", err)
	}
	for rows.Next() {
		var row fulfillmentContributionRow
		if err := rows.Scan(&row.QuotationID, &row.ItemNo, &row.SubNo,
			&row.ID, &row.PONumber, &row.State, &row.ReceivedDate,
			&row.AllocatedQuantityScaled, &row.GroupTitle,
			&row.Description); err != nil {
			rows.Close()
			_ = batchResults.Close()
			return fmt.Errorf("scan purchase order fulfillment contribution: %w", err)
		}
		key := fulfillmentLeafKey{QuotationID: row.QuotationID, ItemNo: row.ItemNo, SubNo: row.SubNo}
		if err := checkFulfillmentExact("contribution quantity", row.AllocatedQuantityScaled); err != nil {
			rows.Close()
			_ = batchResults.Close()
			return err
		}
		contributions[key] = append(contributions[key], poreport.FulfillmentContribution{
			ID:                      row.ID,
			PONumber:                row.PONumber,
			State:                   row.State,
			ReceivedDate:            row.ReceivedDate.Format(time.DateOnly),
			AllocatedQuantityScaled: row.AllocatedQuantityScaled,
		})
		if row.GroupTitle != "" && groupTitles[key] == "" {
			groupTitles[key] = row.GroupTitle
		}
		if row.Description != "" && descriptions[key] == "" {
			descriptions[key] = row.Description
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		_ = batchResults.Close()
		return fmt.Errorf("iterate purchase order fulfillment contributions: %w", err)
	}
	rows.Close()

	itemRows, err := batchResults.Query()
	if err != nil {
		_ = batchResults.Close()
		return fmt.Errorf("read purchase order fulfillment items: %w", err)
	}
	for itemRows.Next() {
		var row fulfillmentItemRow
		if err := itemRows.Scan(&row.QuotationID, &row.ItemNo, &row.SubNo,
			&row.QuotedQuantityScaled, &row.QuotedUnitPriceMinor, &row.CostUnitMinor,
			&row.Description,
			&row.BoughtQuantityScaled, &row.RevenueMinor, &row.CostedRevenueMinor,
			&row.CapitalScaled, &row.BoughtAtQuotedMinor, &row.Removed); err != nil {
			itemRows.Close()
			_ = batchResults.Close()
			return fmt.Errorf("scan purchase order fulfillment item: %w", err)
		}
		position, ok := index[row.QuotationID]
		if !ok {
			continue
		}
		key := fulfillmentLeafKey{QuotationID: row.QuotationID, ItemNo: row.ItemNo, SubNo: row.SubNo}
		item, err := buildFulfillmentItem(row, key, quotations[position].Status,
			contributions[key], groupTitles[key], descriptions[key])
		if err != nil {
			itemRows.Close()
			_ = batchResults.Close()
			return err
		}
		quotations[position].Items = append(quotations[position].Items, item)
	}
	if err := itemRows.Err(); err != nil {
		itemRows.Close()
		_ = batchResults.Close()
		return fmt.Errorf("iterate purchase order fulfillment items: %w", err)
	}
	itemRows.Close()

	extraRows, err := batchResults.Query()
	if err != nil {
		_ = batchResults.Close()
		return fmt.Errorf("read purchase order fulfillment extra expenses: %w", err)
	}
	for extraRows.Next() {
		var row fulfillmentExtraRow
		if err := extraRows.Scan(&row.QuotationID, &row.PurchaseOrderID,
			&row.PONumber, &row.LineNumber, &row.Description,
			&row.QuantityScaled, &row.UoM, &row.AmountMinor, &row.GroupTitle); err != nil {
			extraRows.Close()
			_ = batchResults.Close()
			return fmt.Errorf("scan purchase order fulfillment extra expense: %w", err)
		}
		position, ok := index[row.QuotationID]
		if !ok {
			continue
		}
		if err := checkFulfillmentExact("extra expense amount", row.AmountMinor); err != nil {
			extraRows.Close()
			_ = batchResults.Close()
			return err
		}
		if err := checkFulfillmentExact("extra expense quantity", row.QuantityScaled); err != nil {
			extraRows.Close()
			_ = batchResults.Close()
			return err
		}
		quotations[position].ExtraExpenses = append(quotations[position].ExtraExpenses,
			poreport.FulfillmentExtraExpense{
				PurchaseOrderID: row.PurchaseOrderID,
				PONumber:        row.PONumber,
				LineNumber:      row.LineNumber,
				Description:     row.Description,
				QuantityScaled:  row.QuantityScaled,
				UoM:             row.UoM,
				AmountMinor:     row.AmountMinor,
				GroupTitle:      row.GroupTitle,
			})
	}
	if err := extraRows.Err(); err != nil {
		extraRows.Close()
		_ = batchResults.Close()
		return fmt.Errorf("iterate purchase order fulfillment extra expenses: %w", err)
	}
	extraRows.Close()
	if err := batchResults.Close(); err != nil {
		return fmt.Errorf("close purchase order fulfillment batch: %w", err)
	}
	return nil
}

func buildFulfillmentItem(
	row fulfillmentItemRow,
	key fulfillmentLeafKey,
	status string,
	contributions []poreport.FulfillmentContribution,
	groupTitle, fallbackDescription string,
) (poreport.FulfillmentItem, error) {
	quoted := int64(0)
	quotedUnitPrice := int64(0)
	costUnit := int64(0)
	if row.QuotedQuantityScaled != nil {
		quoted = *row.QuotedQuantityScaled
	}
	if row.QuotedUnitPriceMinor != nil {
		quotedUnitPrice = *row.QuotedUnitPriceMinor
	}
	if row.CostUnitMinor != nil {
		costUnit = *row.CostUnitMinor
	}

	description := row.Description
	if description == "" {
		description = fallbackDescription
	}
	item := poreport.FulfillmentItem{
		QuotationItemNo:       row.ItemNo,
		Label:                 fulfillmentLabel(row.ItemNo, key.SubNo),
		Description:           description,
		GroupTitle:            groupTitle,
		Removed:               row.Removed,
		QuotedQuantityScaled:  quoted,
		BoughtQuantityScaled:  row.BoughtQuantityScaled,
		RealizedAmountMinor:   row.RevenueMinor,
		PriceExtraIncomeMinor: max(row.RevenueMinor-row.BoughtAtQuotedMinor, 0),
		PriceLossMinor:        max(row.BoughtAtQuotedMinor-row.RevenueMinor, 0),
		PurchaseOrders:        contributions,
	}
	if key.SubNo != 0 {
		subNo := key.SubNo
		item.QuotationSubNo = &subNo
	}
	if item.PurchaseOrders == nil {
		item.PurchaseOrders = []poreport.FulfillmentContribution{}
	}

	capital, err := fulfillmentMulDiv(row.CapitalScaled, 1, QuantityScale)
	if err != nil {
		return poreport.FulfillmentItem{}, fmt.Errorf(
			"%w: realized capital of %s: %v", poreport.ErrValueOutOfRange, item.Label, err)
	}
	item.RealizedMarginMinor = row.CostedRevenueMinor - capital

	if !row.Removed {
		switch {
		case row.BoughtQuantityScaled > quoted:
			over := row.BoughtQuantityScaled - quoted
			amount, err := fulfillmentMulDiv(over, quotedUnitPrice, QuantityScale)
			if err != nil {
				return poreport.FulfillmentItem{}, fmt.Errorf(
					"%w: quantity extra amount of %s: %v",
					poreport.ErrValueOutOfRange, item.Label, err)
			}
			cost, err := fulfillmentMulDiv(over, costUnit, QuantityScale)
			if err != nil {
				return poreport.FulfillmentItem{}, fmt.Errorf(
					"%w: quantity extra cost of %s: %v",
					poreport.ErrValueOutOfRange, item.Label, err)
			}
			item.OverBoughtQuantityScaled = over
			item.QuantityExtraIncomeAmountMinor = amount
			item.QuantityExtraIncomeMarginMinor = amount - cost
		case row.BoughtQuantityScaled < quoted:
			unbought := quoted - row.BoughtQuantityScaled
			amount, err := fulfillmentMulDiv(unbought, quotedUnitPrice, QuantityScale)
			if err != nil {
				return poreport.FulfillmentItem{}, fmt.Errorf(
					"%w: remainder amount of %s: %v",
					poreport.ErrValueOutOfRange, item.Label, err)
			}
			cost, err := fulfillmentMulDiv(unbought, costUnit, QuantityScale)
			if err != nil {
				return poreport.FulfillmentItem{}, fmt.Errorf(
					"%w: remainder cost of %s: %v",
					poreport.ErrValueOutOfRange, item.Label, err)
			}
			switch status {
			case string(poreport.FulfillmentStatusClosed):
				item.ClosedLossAmountMinor = amount
				item.ClosedLossMarginMinor = amount - cost
			case string(poreport.FulfillmentStatusExpiredUnclosed):
				item.ExpiredUnboughtQuantityScaled = unbought
				item.ExpiredUnboughtAmountMinor = amount
				item.ExpiredUnboughtMarginMinor = amount - cost
			default:
				item.UnsoldQuantityScaled = unbought
				item.UnsoldAmountMinor = amount
				item.UnsoldMarginMinor = amount - cost
			}
		}
	}

	checks := [...]struct {
		field string
		value int64
	}{
		{"quoted quantity", item.QuotedQuantityScaled},
		{"bought quantity", item.BoughtQuantityScaled},
		{"unsold quantity", item.UnsoldQuantityScaled},
		{"expired unbought quantity", item.ExpiredUnboughtQuantityScaled},
		{"over-bought quantity", item.OverBoughtQuantityScaled},
		{"realized amount", item.RealizedAmountMinor},
		{"realized margin", item.RealizedMarginMinor},
		{"unsold amount", item.UnsoldAmountMinor},
		{"unsold margin", item.UnsoldMarginMinor},
		{"expired unbought amount", item.ExpiredUnboughtAmountMinor},
		{"expired unbought margin", item.ExpiredUnboughtMarginMinor},
		{"quantity extra income amount", item.QuantityExtraIncomeAmountMinor},
		{"quantity extra income margin", item.QuantityExtraIncomeMarginMinor},
		{"price extra income", item.PriceExtraIncomeMinor},
		{"price loss", item.PriceLossMinor},
		{"closed loss amount", item.ClosedLossAmountMinor},
		{"closed loss margin", item.ClosedLossMarginMinor},
	}
	for _, check := range checks {
		if err := checkFulfillmentItemExact(check.field, item.Label, check.value); err != nil {
			return poreport.FulfillmentItem{}, err
		}
	}
	return item, nil
}

func fulfillmentLabel(itemNo, subNo int) string {
	if subNo == 0 {
		return fmt.Sprintf("%d", itemNo)
	}
	return fmt.Sprintf("%d.%d", itemNo, subNo)
}

func fulfillmentMulDiv(left, right, denominator int64) (int64, error) {
	return poMulDiv(left, right, denominator, true)
}

func checkFulfillmentExact(field string, value int64) error {
	if err := poreport.CheckExact(value); err != nil {
		return fmt.Errorf("purchase order fulfillment %s: %w", field, err)
	}
	return nil
}

func checkFulfillmentItemExact(field, label string, value int64) error {
	if err := poreport.CheckExact(value); err != nil {
		return fmt.Errorf("purchase order fulfillment %s of %s: %w", field, label, err)
	}
	return nil
}

func purchaseOrderFulfillmentFilterSQL(schema string) string {
	return fmt.Sprintf(`
WITH latest_revision AS (
    -- The true latest issued revision, selected before any currency or search
    -- filter: a quotation whose latest revision is USD must not answer an IDR
    -- page from an older IDR revision.
    SELECT DISTINCT ON (r.quotation_id)
           r.id AS revision_id, r.quotation_id, r.revision_number,
           r.currency, r.created_at, r.validity_days, r.subject,
           q.quote_number, q.closed_at,
           COALESCE(NULLIF(r.recipient_company, ''), c.legal_name) AS customer_name
    FROM %[1]s.quotation_revisions r
    JOIN %[1]s.quotations q ON q.id = r.quotation_id
    JOIN %[1]s.customers c ON c.id = q.customer_id AND c.org_id = q.org_id
    WHERE q.org_id = $1 AND r.org_id = $1
    ORDER BY r.quotation_id, r.revision_number DESC
),
candidates AS (
    SELECT * FROM latest_revision
    WHERE currency = $2
      AND NOT EXISTS (
          SELECT 1
          FROM unnest($4::text[]) AS t(token)
          WHERE NOT (
              quote_number ILIKE '%%' || t.token || '%%' ESCAPE '\'
              OR customer_name ILIKE '%%' || t.token || '%%' ESCAPE '\'
              OR subject ILIKE '%%' || t.token || '%%' ESCAPE '\'
              OR EXISTS (
                  SELECT 1
                  FROM %[1]s.quotation_revision_items i
                  WHERE i.revision_id = latest_revision.revision_id AND i.org_id = $1
                    AND NOT (i.show_sub_prices AND EXISTS (
                        SELECT 1 FROM %[1]s.quotation_revision_sub_items s
                        WHERE s.revision_item_id = i.id AND s.org_id = $1
                    ))
                    AND i.description ILIKE '%%' || t.token || '%%' ESCAPE '\'
              )
              OR EXISTS (
                  SELECT 1
                  FROM %[1]s.quotation_revision_items i
                  WHERE i.revision_id = latest_revision.revision_id AND i.org_id = $1
                    AND i.show_sub_prices
                    AND EXISTS (
                        SELECT 1
                        FROM %[1]s.quotation_revision_sub_items s
                        WHERE s.revision_item_id = i.id AND s.org_id = $1
                          AND s.description ILIKE '%%' || t.token || '%%' ESCAPE '\'
                    )
              )
              OR EXISTS (
                  SELECT 1
                  FROM %[1]s.purchase_orders po
                  WHERE po.quotation_id = latest_revision.quotation_id
                    -- The equality above already implies non-null; this explicit
                    -- predicate lets the planner prove the partial-index
                    -- predicate of purchase_orders_source_lookup_idx, keeping
                    -- this lookup indexed instead of a per-candidate PO scan.
                    AND po.quotation_id IS NOT NULL
                    AND po.org_id = $1
                    AND po.state = 'saved'
                    AND po.currency = $2
                    AND po.po_number ILIKE '%%' || t.token || '%%' ESCAPE '\'
              )
          )
      )
),
leaves AS (
    -- A plain line is one leaf; a package whose parts print with prices is its
    -- parts. Exactly the report pipeline's leaf expansion, kept local so the
    -- report and fulfillment may evolve independently.
    SELECT c.quotation_id, i.item_no, NULL::integer AS sub_no,
           i.qty::numeric * 10000 AS quoted_qty_scaled
    FROM candidates c
    JOIN %[1]s.quotation_revision_items i ON i.revision_id = c.revision_id AND i.org_id = $1
    WHERE NOT (i.show_sub_prices AND EXISTS (
        SELECT 1 FROM %[1]s.quotation_revision_sub_items s
        WHERE s.revision_item_id = i.id AND s.org_id = $1
    ))
    UNION ALL
    SELECT c.quotation_id, i.item_no, s.sub_no,
           s.qty::numeric * 10000
    FROM candidates c
    JOIN %[1]s.quotation_revision_items i ON i.revision_id = c.revision_id AND i.org_id = $1
    JOIN %[1]s.quotation_revision_sub_items s ON s.revision_item_id = i.id AND s.org_id = $1
    WHERE i.show_sub_prices
),
bought AS (
    SELECT a.quotation_id, a.quotation_item_no AS item_no,
           COALESCE(a.quotation_sub_no, 0) AS sub_no,
           SUM(a.quantity_scaled::numeric) AS bought_qty_scaled
    FROM %[1]s.purchase_order_allocations a
    JOIN %[1]s.purchase_orders po ON po.id = a.purchase_order_id AND po.org_id = a.org_id
    JOIN candidates c ON c.quotation_id = a.quotation_id
    WHERE a.org_id = $1
      AND po.org_id = $1
      AND po.state = 'saved'
      AND po.currency = $2
    GROUP BY 1, 2, 3
),
leaf_state AS (
    SELECT l.quotation_id,
           COUNT(*) AS leaf_count,
           COUNT(*) FILTER (
               WHERE COALESCE(b.bought_qty_scaled, 0) < l.quoted_qty_scaled
           ) AS unbought_count
    FROM leaves l
    LEFT JOIN bought b
      ON b.quotation_id = l.quotation_id
     AND b.item_no = l.item_no
     AND b.sub_no = COALESCE(l.sub_no, 0)
    GROUP BY l.quotation_id
),
statused AS (
    SELECT c.quotation_id, c.quote_number, c.customer_name, c.subject, c.currency,
           c.revision_number AS latest_revision,
           (c.created_at AT TIME ZONE 'Asia/Jakarta')::date AS issued_at,
           (c.created_at AT TIME ZONE 'Asia/Jakarta')::date + c.validity_days
               AS valid_until,
           CASE
               WHEN c.closed_at IS NOT NULL THEN 'closed'
               WHEN COALESCE(s.leaf_count, 0) > 0
                    AND COALESCE(s.unbought_count, 0) = 0 THEN 'all_bought'
               WHEN (c.created_at AT TIME ZONE 'Asia/Jakarta')::date
                    + c.validity_days < $5::date THEN 'expired_unclosed'
               ELSE 'open'
           END AS status
    FROM candidates c
    LEFT JOIN leaf_state s ON s.quotation_id = c.quotation_id
),
filtered AS (
    SELECT * FROM statused WHERE $3 = 'all' OR status = $3
)
`, schema)
}

func purchaseOrderFulfillmentItemsSQL(schema string) string {
	return fmt.Sprintf(`
WITH latest_revision AS (
    SELECT DISTINCT ON (r.quotation_id)
           r.id AS revision_id, r.quotation_id, r.currency
    FROM %[1]s.quotation_revisions r
    JOIN %[1]s.quotations q ON q.id = r.quotation_id AND q.org_id = $1
    WHERE r.org_id = $1 AND r.quotation_id = ANY($3)
    ORDER BY r.quotation_id, r.revision_number DESC
),
leaves AS (
    SELECT lr.quotation_id, i.item_no, NULL::integer AS sub_no,
           i.qty::numeric * 10000 AS quoted_qty_scaled,
           i.marginalized_unit_price::numeric AS quoted_unit_price_minor,
           i.unit_price::numeric AS cost_unit_minor,
           i.description
    FROM latest_revision lr
    JOIN %[1]s.quotation_revision_items i ON i.revision_id = lr.revision_id AND i.org_id = $1
    WHERE lr.currency = $2
      AND NOT (i.show_sub_prices AND EXISTS (
          SELECT 1 FROM %[1]s.quotation_revision_sub_items s
          WHERE s.revision_item_id = i.id AND s.org_id = $1
      ))
    UNION ALL
    SELECT lr.quotation_id, i.item_no, s.sub_no,
           s.qty::numeric * 10000,
           s.unit_price::numeric,
           s.unit_cost::numeric,
           s.description
    FROM latest_revision lr
    JOIN %[1]s.quotation_revision_items i ON i.revision_id = lr.revision_id AND i.org_id = $1
    JOIN %[1]s.quotation_revision_sub_items s ON s.revision_item_id = i.id AND s.org_id = $1
    WHERE lr.currency = $2 AND i.show_sub_prices
),
bought AS (
    SELECT a.quotation_id, a.quotation_item_no AS item_no,
           COALESCE(a.quotation_sub_no, 0) AS sub_no,
           SUM(a.quantity_scaled::numeric) AS bought_qty_scaled,
           SUM(a.revenue_minor::numeric) AS revenue_minor,
           COALESCE(SUM(a.revenue_minor::numeric)
                    FILTER (WHERE a.cost_unit_minor IS NOT NULL), 0)
               AS costed_revenue_minor,
           COALESCE(SUM(a.quantity_scaled::numeric * a.cost_unit_minor), 0)
               AS capital_scaled,
           COALESCE(SUM(ROUND(a.quantity_scaled::numeric
                              * a.quoted_unit_price_minor / 10000)), 0)
               AS bought_at_quoted_minor
    FROM %[1]s.purchase_order_allocations a
    JOIN %[1]s.purchase_orders po ON po.id = a.purchase_order_id AND po.org_id = a.org_id
    WHERE a.org_id = $1 AND po.org_id = $1 AND po.state = 'saved' AND po.currency = $2
      AND a.quotation_id = ANY($3)
    GROUP BY a.quotation_id, a.quotation_item_no, COALESCE(a.quotation_sub_no, 0)
)
SELECT COALESCE(l.quotation_id, b.quotation_id) AS quotation_id,
       COALESCE(l.item_no, b.item_no) AS item_no,
       COALESCE(l.sub_no, b.sub_no, 0) AS sub_no,
       l.quoted_qty_scaled, l.quoted_unit_price_minor, l.cost_unit_minor,
       COALESCE(l.description, ''),
       COALESCE(b.bought_qty_scaled, 0)::bigint,
       COALESCE(b.revenue_minor, 0)::bigint,
       COALESCE(b.costed_revenue_minor, 0)::bigint,
       COALESCE(b.capital_scaled, 0)::bigint,
       COALESCE(b.bought_at_quoted_minor, 0)::bigint,
       (l.quoted_qty_scaled IS NULL) AS removed
FROM leaves l
FULL OUTER JOIN bought b
  ON b.quotation_id = l.quotation_id
 AND b.item_no = l.item_no
 AND b.sub_no = COALESCE(l.sub_no, 0)
ORDER BY quotation_id, item_no, sub_no
`, schema)
}

func purchaseOrderFulfillmentContributionsSQL(schema string) string {
	return fmt.Sprintf(`
SELECT a.quotation_id, a.quotation_item_no,
       COALESCE(a.quotation_sub_no, 0),
       po.id, po.po_number, po.state, po.received_date,
       a.quantity_scaled,
       COALESCE(g.title, ''),
       poi.description
FROM %[1]s.purchase_order_allocations a
JOIN %[1]s.purchase_orders po ON po.id = a.purchase_order_id AND po.org_id = a.org_id
JOIN %[1]s.purchase_order_items poi ON poi.id = a.purchase_order_item_id AND poi.org_id = po.org_id
LEFT JOIN %[1]s.purchase_order_item_groups g ON g.id = poi.aggregate_group_id AND g.org_id = po.org_id
WHERE a.org_id = $1 AND po.org_id = $1 AND po.state = 'saved' AND po.currency = $2
  AND a.quotation_id = ANY($3)
ORDER BY po.received_date, po.id, poi.line_number
`, schema)
}

func purchaseOrderFulfillmentExtrasSQL(schema string) string {
	return fmt.Sprintf(`
SELECT po.quotation_id, po.id, po.po_number, poi.line_number,
       poi.description, poi.quantity_scaled, poi.uom, poi.net_minor,
       COALESCE(g.title, '')
FROM %[1]s.purchase_order_items poi
JOIN %[1]s.purchase_orders po ON po.id = poi.purchase_order_id AND po.org_id = poi.org_id
LEFT JOIN %[1]s.purchase_order_item_groups g ON g.id = poi.aggregate_group_id AND g.org_id = po.org_id
WHERE poi.org_id = $1 AND po.org_id = $1 AND po.state = 'saved' AND po.currency = $2
  AND poi.line_kind = 'extra'
  AND po.quotation_id = ANY($3)
ORDER BY po.received_date, po.id, poi.line_number
`, schema)
}
