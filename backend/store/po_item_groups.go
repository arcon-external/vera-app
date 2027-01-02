package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

const (
	maxAggregateGroupTitleLength = 500
	maxAggregateGroupUoMLength   = 80
)

var (
	ErrPurchaseOrderAggregateInvalid = errors.New("purchase order aggregate line is invalid")
	ErrPurchaseOrderClientOutdated   = errors.New("purchase order client cannot represent newer purchase order lines")
)

type PurchaseOrderAggregateGroup struct {
	ID                     int64
	DisplayOrder           int
	Title                  string
	OrderedQuantityScaled  int64
	OrderedUoM             string
	ShowChildrenToCustomer bool
	TotalMinor             int64
	DisplayUnitPriceMinor  *int64
}

type PurchaseOrderAggregateGroupInput struct {
	Title                  string
	OrderedQuantityScaled  int64
	OrderedUoM             string
	ShowChildrenToCustomer bool
}

func (input PurchaseOrderAggregateGroupInput) normalize() PurchaseOrderAggregateGroupInput {
	input.Title = strings.TrimSpace(input.Title)
	input.OrderedUoM = strings.TrimSpace(input.OrderedUoM)
	return input
}

func purchaseOrderDisplayGroupKey(item PurchaseOrderItem) string {
	if item.GroupKey != "" {
		return item.GroupKey
	}
	if item.QuotationItemNo != nil && item.QuotationSubNo != nil {
		return fmt.Sprintf("q:%d", *item.QuotationItemNo)
	}
	return ""
}

func validatePurchaseOrderAggregatePlacement(
	groups []PurchaseOrderAggregateGroupInput,
	items []PurchaseOrderItem,
) error {
	if groups == nil {
		for index, item := range items {
			if item.AggregateGroupIndex != 0 {
				return fmt.Errorf(
					"%w: line %d names aggregate group %d but the request carries no groups",
					ErrPurchaseOrderAggregateInvalid, index+1, item.AggregateGroupIndex)
			}
		}
		return nil
	}

	for index, group := range groups {
		position := index + 1
		title := strings.TrimSpace(group.Title)
		if count := utf8.RuneCountInString(title); count < 1 || count > maxAggregateGroupTitleLength {
			return fmt.Errorf("%w: group %d needs a title of 1 to %d characters",
				ErrPurchaseOrderAggregateInvalid, position, maxAggregateGroupTitleLength)
		}
		if group.OrderedQuantityScaled < 1 || group.OrderedQuantityScaled > MaxExactMinor {
			return fmt.Errorf("%w: group %d display quantity must be between 1 and %d (scaled by %d)",
				ErrPurchaseOrderAggregateInvalid, position, MaxExactMinor, QuantityScale)
		}
		uom := strings.TrimSpace(group.OrderedUoM)
		if count := utf8.RuneCountInString(uom); count < 1 || count > maxAggregateGroupUoMLength {
			return fmt.Errorf("%w: group %d needs a unit label of 1 to %d characters",
				ErrPurchaseOrderAggregateInvalid, position, maxAggregateGroupUoMLength)
		}
	}

	firstPosition := make([]int, len(groups)+1)
	lastPosition := make([]int, len(groups)+1)
	displayGroupIndex := make(map[string]int, len(items))
	for index, item := range items {
		position := index + 1
		groupIndex := item.AggregateGroupIndex
		if groupKey := purchaseOrderDisplayGroupKey(item); groupKey != "" {
			if first, seen := displayGroupIndex[groupKey]; seen && first != groupIndex {
				return fmt.Errorf(
					"%w: line %d splits display group %q between aggregate group %d and %d",
					ErrPurchaseOrderAggregateInvalid, position, groupKey, first, groupIndex)
			}
			displayGroupIndex[groupKey] = groupIndex
		}
		if groupIndex < 0 || groupIndex > len(groups) {
			return fmt.Errorf("%w: line %d names aggregate group %d; the request carries %d groups",
				ErrPurchaseOrderAggregateInvalid, position, groupIndex, len(groups))
		}
		if groupIndex == 0 {
			continue
		}
		if firstPosition[groupIndex] == 0 {
			firstPosition[groupIndex] = position
			lastPosition[groupIndex] = position
			continue
		}
		if position != lastPosition[groupIndex]+1 {
			return fmt.Errorf("%w: group %d is not contiguous (line %d follows line %d)",
				ErrPurchaseOrderAggregateInvalid, groupIndex, position, lastPosition[groupIndex])
		}
		lastPosition[groupIndex] = position
	}
	for groupIndex := 1; groupIndex <= len(groups); groupIndex++ {
		if firstPosition[groupIndex] == 0 {
			return fmt.Errorf("%w: group %d has no child lines",
				ErrPurchaseOrderAggregateInvalid, groupIndex)
		}
	}
	return nil
}

func replacePurchaseOrderItemGroups(
	ctx context.Context,
	tx pgx.Tx,
	schema, orgID string,
	orderID int64,
	groups []PurchaseOrderAggregateGroupInput,
	items []PurchaseOrderItem,
) error {
	if err := validatePurchaseOrderAggregatePlacement(groups, items); err != nil {
		return err
	}
	if groups == nil {
		return nil
	}
	if _, err := tx.Exec(ctx, fmt.Sprintf(
		`DELETE FROM %s.purchase_order_item_groups
		 WHERE purchase_order_id = $1 AND org_id = $2`, schema),
		orderID, orgID); err != nil {
		return fmt.Errorf("clear purchase order %d aggregate groups: %w", orderID, err)
	}
	if len(groups) == 0 {
		return nil
	}

	firstLine := make([]int, len(groups)+1)
	for index, item := range items {
		groupIndex := item.AggregateGroupIndex
		if groupIndex == 0 || firstLine[groupIndex] != 0 {
			continue
		}
		lineNumber := item.LineNumber
		if lineNumber < 1 {
			lineNumber = index + 1
		}
		firstLine[groupIndex] = lineNumber
	}
	groupIDs := make([]int64, len(groups)+1)
	for index, group := range groups {
		position := index + 1
		normalized := group.normalize()
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.purchase_order_item_groups (
				org_id, purchase_order_id, display_order, title,
				ordered_quantity_scaled, ordered_uom, show_children_to_customer
			) VALUES ($1,$2,$3,$4,$5,$6,$7)
			RETURNING id`, schema),
			orgID, orderID, firstLine[position], normalized.Title,
			normalized.OrderedQuantityScaled, normalized.OrderedUoM,
			group.ShowChildrenToCustomer,
		).Scan(&groupIDs[position]); err != nil {
			return fmt.Errorf("store purchase order %d aggregate group %d: %w",
				orderID, position, err)
		}
	}

	itemIDs := make([]int64, 0, len(items))
	childGroupIDs := make([]int64, 0, len(items))
	for index, item := range items {
		if item.AggregateGroupIndex == 0 {
			continue
		}
		if item.ID < 1 {
			return fmt.Errorf("%w: line %d has no persisted id for its aggregate group",
				ErrPurchaseOrderAggregateInvalid, index+1)
		}
		itemIDs = append(itemIDs, item.ID)
		childGroupIDs = append(childGroupIDs, groupIDs[item.AggregateGroupIndex])
	}
	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.purchase_order_items poi
		SET aggregate_group_id = v.group_id
		FROM unnest($2::bigint[], $3::bigint[]) AS v(item_id, group_id)
		WHERE poi.purchase_order_id = $1 AND poi.id = v.item_id AND poi.org_id = $4`, schema),
		orderID, itemIDs, childGroupIDs, orgID); err != nil {
		return fmt.Errorf("attach purchase order %d aggregate children: %w", orderID, err)
	}

	rows, err := tx.Query(ctx, fmt.Sprintf(`
		SELECT g.id, count(poi.id)
		FROM %s.purchase_order_item_groups g
		LEFT JOIN %s.purchase_order_items poi
		       ON poi.purchase_order_id = g.purchase_order_id
		      AND poi.aggregate_group_id = g.id
		      AND poi.org_id = g.org_id
		WHERE g.purchase_order_id = $1 AND g.org_id = $2
		GROUP BY g.id`, schema, schema), orderID, orgID)
	if err != nil {
		return fmt.Errorf("verify purchase order %d aggregate groups: %w", orderID, err)
	}
	defer rows.Close()
	verified := 0
	for rows.Next() {
		var id, children int64
		if err := rows.Scan(&id, &children); err != nil {
			return fmt.Errorf("scan purchase order %d aggregate group child count: %w", orderID, err)
		}
		if children < 1 {
			return fmt.Errorf("purchase order %d aggregate group %d has no children after the write", orderID, id)
		}
		verified++
	}
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate purchase order %d aggregate group child counts: %w", orderID, err)
	}
	if verified != len(groups) {
		return fmt.Errorf("purchase order %d stored %d of %d aggregate groups", orderID, verified, len(groups))
	}
	return nil
}

func loadPurchaseOrderItemGroups(
	ctx context.Context,
	q purchaseOrderQuerier,
	schema, orgID string,
	orderID int64,
) ([]PurchaseOrderAggregateGroup, error) {
	rows, err := q.Query(ctx, fmt.Sprintf(`
		SELECT g.id, g.display_order, g.title, g.ordered_quantity_scaled,
		       g.ordered_uom, g.show_children_to_customer,
		       COALESCE(SUM(poi.net_minor), 0)::bigint AS total_minor
		FROM %s.purchase_order_item_groups g
		LEFT JOIN %s.purchase_order_items poi
		       ON poi.purchase_order_id = g.purchase_order_id
		      AND poi.aggregate_group_id = g.id
		      AND poi.org_id = g.org_id
		WHERE g.purchase_order_id = $1 AND g.org_id = $2
		GROUP BY g.id
		ORDER BY g.display_order`, schema, schema), orderID, orgID)
	if err != nil {
		return nil, fmt.Errorf("load purchase order %d aggregate groups: %w", orderID, err)
	}
	defer rows.Close()
	var groups []PurchaseOrderAggregateGroup
	for rows.Next() {
		var group PurchaseOrderAggregateGroup
		if err := rows.Scan(&group.ID, &group.DisplayOrder, &group.Title,
			&group.OrderedQuantityScaled, &group.OrderedUoM,
			&group.ShowChildrenToCustomer, &group.TotalMinor); err != nil {
			return nil, fmt.Errorf("scan purchase order %d aggregate group: %w", orderID, err)
		}
		group.DisplayUnitPriceMinor = aggregateDisplayUnitPriceMinor(
			group.TotalMinor, group.OrderedQuantityScaled)
		groups = append(groups, group)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate purchase order %d aggregate groups: %w", orderID, err)
	}
	return groups, nil
}

func loadPurchaseOrderItemGroupsForApproval(
	ctx context.Context,
	q purchaseOrderQuerier,
	schema, orgID string,
	orderID int64,
) ([]PurchaseOrderAggregateGroup, error) {
	rows, err := q.Query(ctx, fmt.Sprintf(`
		SELECT g.id, g.display_order, g.title, g.ordered_quantity_scaled,
		       g.ordered_uom, g.show_children_to_customer
		FROM %s.purchase_order_item_groups g
		WHERE g.purchase_order_id = $1 AND g.org_id = $2
		ORDER BY g.display_order`, schema), orderID, orgID)
	if err != nil {
		return nil, fmt.Errorf("load purchase order %d aggregate groups: %w", orderID, err)
	}
	defer rows.Close()
	var groups []PurchaseOrderAggregateGroup
	for rows.Next() {
		var group PurchaseOrderAggregateGroup
		if err := rows.Scan(&group.ID, &group.DisplayOrder, &group.Title,
			&group.OrderedQuantityScaled, &group.OrderedUoM,
			&group.ShowChildrenToCustomer); err != nil {
			return nil, fmt.Errorf("scan purchase order %d aggregate group: %w", orderID, err)
		}
		groups = append(groups, group)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate purchase order %d aggregate groups: %w", orderID, err)
	}
	return groups, nil
}

func aggregateDisplayUnitPriceMinor(totalMinor, quantityScaled int64) *int64 {
	value, err := poMulDiv(totalMinor, QuantityScale, quantityScaled, true)
	if err != nil {
		return nil
	}
	return &value
}
