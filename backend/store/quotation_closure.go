package store

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
)

type QuotationClosure struct {
	ClosedAt     time.Time
	ClosedBy     int64
	ClosedByName string
	Reason       string
}

var ErrQuotationClosed = errors.New("this quotation is closed; reopen it before ordering or revising")

var (
	ErrQuotationAlreadyClosed = errors.New("this quotation is already closed")
	ErrQuotationNotClosed     = errors.New("this quotation is not closed")
)

var ErrQuotationCloseReasonRequired = errors.New("closing a quotation needs a reason")

const MaxQuotationCloseReasonLength = 500

var ErrQuotationCloseReasonTooLong = fmt.Errorf(
	"the close reason must be at most %d characters", MaxQuotationCloseReasonLength)

var ErrQuotationCloseForbidden = errors.New("closing or reopening a quotation is an admin action")

func (s *Store) CloseQuotation(
	ctx context.Context, quotationID int64, reason string, actorID int64,
) (QuotationClosure, error) {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return QuotationClosure{}, ErrQuotationCloseReasonRequired
	}
	if utf8.RuneCountInString(reason) > MaxQuotationCloseReasonLength {
		return QuotationClosure{}, ErrQuotationCloseReasonTooLong
	}
	pool, err := s.poolOrError()
	if err != nil {
		return QuotationClosure{}, err
	}
	schema := s.configSchema()
	tx, err := pool.Begin(ctx)
	if err != nil {
		return QuotationClosure{}, fmt.Errorf("begin quotation close: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	actorName, err := requireQuotationClosureAdmin(ctx, tx, schema, actorID)
	if err != nil {
		return QuotationClosure{}, err
	}
	current, err := readQuotationClosureForUpdate(ctx, tx, schema, quotationID)
	if err != nil {
		return QuotationClosure{}, err
	}
	if current.ClosedAt != nil {
		return QuotationClosure{}, ErrQuotationAlreadyClosed
	}

	var closedAt time.Time
	if err := tx.QueryRow(ctx, fmt.Sprintf(`
		UPDATE %s.quotations
		SET closed_at = NOW(), closed_by = $2, closed_reason = $3,
		    updated_at = NOW()
		WHERE id = $1
		RETURNING closed_at`, schema),
		quotationID, actorID, reason).Scan(&closedAt); err != nil {
		return QuotationClosure{}, fmt.Errorf("close quotation %d: %w", quotationID, err)
	}
	if err := appendQuotationClosureEvent(ctx, tx, schema, quotationID, "close", reason, actorID); err != nil {
		return QuotationClosure{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return QuotationClosure{}, fmt.Errorf("commit quotation close: %w", err)
	}
	return QuotationClosure{
		ClosedAt:     closedAt,
		ClosedBy:     actorID,
		ClosedByName: actorName,
		Reason:       reason,
	}, nil
}

func (s *Store) ReopenQuotation(
	ctx context.Context, quotationID int64, actorID int64,
) (QuotationClosure, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return QuotationClosure{}, err
	}
	schema := s.configSchema()
	tx, err := pool.Begin(ctx)
	if err != nil {
		return QuotationClosure{}, fmt.Errorf("begin quotation reopen: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := requireQuotationClosureAdmin(ctx, tx, schema, actorID); err != nil {
		return QuotationClosure{}, err
	}
	current, err := readQuotationClosureForUpdate(ctx, tx, schema, quotationID)
	if err != nil {
		return QuotationClosure{}, err
	}
	if current.ClosedAt == nil {
		return QuotationClosure{}, ErrQuotationNotClosed
	}

	if _, err := tx.Exec(ctx, fmt.Sprintf(`
		UPDATE %s.quotations
		SET closed_at = NULL, closed_by = NULL, closed_reason = '',
		    updated_at = NOW()
		WHERE id = $1`, schema), quotationID); err != nil {
		return QuotationClosure{}, fmt.Errorf("reopen quotation %d: %w", quotationID, err)
	}
	if err := appendQuotationClosureEvent(ctx, tx, schema, quotationID, "reopen", "", actorID); err != nil {
		return QuotationClosure{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return QuotationClosure{}, fmt.Errorf("commit quotation reopen: %w", err)
	}
	return QuotationClosure{
		ClosedAt:     *current.ClosedAt,
		ClosedBy:     current.ClosedBy,
		ClosedByName: current.ClosedByName,
		Reason:       current.Reason,
	}, nil
}

type quotationClosureRow struct {
	ClosedAt     *time.Time
	ClosedBy     int64
	ClosedByName string
	Reason       string
}

func readQuotationClosureForUpdate(
	ctx context.Context, q purchaseOrderQuerier, schema string, quotationID int64,
) (quotationClosureRow, error) {
	var row quotationClosureRow
	err := q.QueryRow(ctx, fmt.Sprintf(`
		SELECT q.closed_at, COALESCE(q.closed_by, 0),
		       COALESCE(cb.display_name, ''), q.closed_reason
		FROM %s.quotations q
		LEFT JOIN %s.users cb ON cb.id = q.closed_by
		WHERE q.id = $1
		FOR UPDATE OF q`, schema, schema), quotationID).Scan(
		&row.ClosedAt, &row.ClosedBy, &row.ClosedByName, &row.Reason)
	if errors.Is(err, pgx.ErrNoRows) {
		return quotationClosureRow{}, ErrPOSourceNotFound
	}
	if err != nil {
		return quotationClosureRow{}, fmt.Errorf(
			"read quotation %d closure: %w", quotationID, err)
	}
	return row, nil
}

func appendQuotationClosureEvent(
	ctx context.Context, q purchaseOrderQuerier, schema string,
	quotationID int64, action, reason string, actorID int64,
) error {
	if _, err := q.Exec(ctx, fmt.Sprintf(`
		INSERT INTO %s.quotation_closure_events (quotation_id, action, reason, actor_id)
		VALUES ($1, $2, $3, $4)`, schema),
		quotationID, action, reason, actorID); err != nil {
		return fmt.Errorf("record quotation %d %s event: %w", quotationID, action, err)
	}
	return nil
}

func requireQuotationClosureAdmin(
	ctx context.Context, q purchaseOrderQuerier, schema string, userID int64,
) (string, error) {
	if userID < 1 {
		return "", ErrQuotationCloseForbidden
	}
	var displayName, role string
	var active bool
	err := q.QueryRow(ctx, fmt.Sprintf(
		`SELECT display_name, role, is_active FROM %s.users WHERE id = $1`, schema),
		userID).Scan(&displayName, &role, &active)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrQuotationCloseForbidden
	}
	if err != nil {
		return "", fmt.Errorf("read the actor of quotation closure: %w", err)
	}
	if role != "admin" || !active {
		return "", ErrQuotationCloseForbidden
	}
	return displayName, nil
}
