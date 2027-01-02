package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"vera-app/backend/apicontract"
)

const (
	POConfirmationWarnAt      = SequenceWarnAt
	POConfirmationSequenceMax = SequenceMax
)

var (
	ErrPOConfirmationExhausted = errors.New("purchase order confirmation sequence is exhausted")
	ErrPurchaseOrderNotSaved   = errors.New("purchase order is not saved")
)

func POConfirmationSequenceKey(customerCode, yy int) string {
	return fmt.Sprintf("po-confirmation:%s:%02d:%02d", sequenceTenant, customerCode, yy)
}

func poAssignmentYY(now time.Time) int {
	return companyToday(now).Year() % 100
}

func checkPOConfirmationScope(customerCode, yy int) error {
	if customerCode < 1 || customerCode > 99 {
		return fmt.Errorf("invalid customer code %d: want 1-99", customerCode)
	}
	if yy < 0 || yy > 99 {
		return fmt.Errorf("invalid year %d: want 0-99", yy)
	}
	return nil
}

func nextPOConfirmationSequenceTx(ctx context.Context, tx pgx.Tx, schema, orgID string, customerCode, yy int) (sequence int64, warn bool, err error) {
	if err := checkPOConfirmationScope(customerCode, yy); err != nil {
		return 0, false, err
	}
	err = tx.QueryRow(ctx, fmt.Sprintf(`
		INSERT INTO %s.sequence_counters (org_id, name, next_value)
		VALUES ($1, $2, 2)
		ON CONFLICT (org_id, name) DO UPDATE
			SET next_value = sequence_counters.next_value + 1
			WHERE sequence_counters.next_value <= $3
		RETURNING next_value - 1`, schema),
		orgID, POConfirmationSequenceKey(customerCode, yy), POConfirmationSequenceMax).Scan(&sequence)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, true, fmt.Errorf("%w: customer %d year %d reached %d",
			ErrPOConfirmationExhausted, customerCode, yy, POConfirmationSequenceMax)
	}
	if err != nil {
		return 0, false, fmt.Errorf("allocate purchase order confirmation sequence: %w", err)
	}
	return sequence, sequence >= POConfirmationWarnAt, nil
}

func allocatePurchaseOrderConfirmationTx(ctx context.Context, tx pgx.Tx, schema, orgID string,
	orderID, assignedBy int64, now time.Time) error {
	var state string
	var existing pgtype.Text
	var customerID pgtype.Int8
	err := tx.QueryRow(ctx, fmt.Sprintf(`
		SELECT state, confirmation_number, customer_id
		FROM %s.purchase_orders
		WHERE id = $1 AND org_id = $2
		FOR UPDATE`, schema), orderID, orgID).Scan(&state, &existing, &customerID)
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrPurchaseOrderNotFound
	}
	if err != nil {
		return fmt.Errorf("lock purchase order %d for confirmation: %w", orderID, err)
	}
	if existing.Valid {
		return nil
	}
	if state != PurchaseOrderStateSaved {
		return ErrPurchaseOrderNotSaved
	}
	if !customerID.Valid {
		return fmt.Errorf(
			"%w: a saved purchase order needs its customer for a confirmation number",
			ErrPurchaseOrderIncomplete)
	}

	var customerCode int16
	if err := tx.QueryRow(ctx, fmt.Sprintf(
		`SELECT customer_code FROM %s.customers WHERE id = $1 AND org_id = $2`, schema),
		customerID.Int64, orgID).Scan(&customerCode); err != nil {
		return fmt.Errorf("read customer %d for confirmation: %w", customerID.Int64, err)
	}
	yy := poAssignmentYY(now)
	sequence, _, err := nextPOConfirmationSequenceTx(ctx, tx, schema, orgID, int(customerCode), yy)
	if err != nil {
		return err
	}
	number := apicontract.FormatPOConfirmationNumber(int(customerCode), yy, sequence)

	tag, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.purchase_orders SET
			confirmation_number = $3,
			confirmation_customer_code = $4,
			confirmation_year = $5,
			confirmation_sequence = $6,
			confirmation_assigned_at = $7,
			confirmation_assigned_by = $8,
			updated_at = NOW()
		WHERE id = $1 AND org_id = $2 AND confirmation_number IS NULL`, schema),
		orderID, orgID, number, customerCode, yy, sequence, now, assignedBy)
	if err != nil {
		return fmt.Errorf("assign purchase order %d confirmation number: %w", orderID, err)
	}
	if tag.RowsAffected() != 1 {
		return fmt.Errorf("assign purchase order %d confirmation number: %w", orderID, ErrPurchaseOrderNotSaved)
	}
	return nil
}

func (s *Store) AssignPurchaseOrderConfirmationNumber(ctx context.Context, id, assignedBy int64) (PurchaseOrder, error) {
	return s.assignPurchaseOrderConfirmation(ctx, id, assignedBy, time.Now())
}

func (s *Store) assignPurchaseOrderConfirmation(ctx context.Context, id, assignedBy int64, now time.Time) (PurchaseOrder, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if id < 1 {
		return PurchaseOrder{}, ErrPurchaseOrderNotFound
	}
	if assignedBy < 1 {
		return PurchaseOrder{}, fmt.Errorf("%w: the assigning user is required", ErrPurchaseOrderInvalid)
	}
	pool, err := s.poolOrError()
	if err != nil {
		return PurchaseOrder{}, err
	}
	schema := s.configSchema()

	tx, err := pool.Begin(ctx)
	if err != nil {
		return PurchaseOrder{}, fmt.Errorf("begin confirmation assignment: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if err := allocatePurchaseOrderConfirmationTx(
		ctx, tx, schema, org.ID, id, assignedBy, now); err != nil {
		return PurchaseOrder{}, err
	}
	order, err := getPurchaseOrder(ctx, tx, schema, org.ID, id)
	if err != nil {
		return PurchaseOrder{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return PurchaseOrder{}, fmt.Errorf("commit confirmation assignment: %w", err)
	}
	return order, nil
}
