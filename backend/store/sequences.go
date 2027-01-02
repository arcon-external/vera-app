package store

import (
	"context"
	"fmt"
	"time"
)

const (
	SequenceWarnAt = 8000
	SequenceMax    = 99999
	sequenceTenant = "default"
)

func SequenceKey(customerCode, yy int) string {
	return fmt.Sprintf("quotation:%s:%02d:%02d", sequenceTenant, customerCode, yy)
}

func CurrentYY() int {
	return time.Now().Year() % 100
}

func checkSequenceScope(customerCode, yy int) error {
	if customerCode < 1 || customerCode > 99 {
		return fmt.Errorf("invalid customer code %d: want 1-99", customerCode)
	}
	if yy < 0 || yy > 99 {
		return fmt.Errorf("invalid year %d: want 0-99", yy)
	}
	return nil
}

func (s *Store) PeekQuoteSequence(ctx context.Context, customerCode, yy int) (seq int64, warn bool, err error) {
	if err := checkSequenceScope(customerCode, yy); err != nil {
		return 0, false, err
	}
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return 0, false, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return 0, false, err
	}
	var next int64 = 1
	err = pool.QueryRow(ctx, fmt.Sprintf(
		"SELECT COALESCE((SELECT next_value FROM %s.sequence_counters WHERE org_id = $1 AND name = $2), 1)",
		s.configSchema()), org.ID, SequenceKey(customerCode, yy)).Scan(&next)
	if err != nil {
		return 0, false, fmt.Errorf("peek quote sequence: %w", err)
	}
	if next < 1 || next > SequenceMax {
		return 0, true, fmt.Errorf("quote sequence exhausted")
	}
	return next, next >= SequenceWarnAt, nil
}

func (s *Store) NextQuoteSequence(ctx context.Context, customerCode, yy int) (seq int64, warn bool, err error) {
	if err := checkSequenceScope(customerCode, yy); err != nil {
		return 0, false, err
	}
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return 0, false, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return 0, false, err
	}

	schema := s.configSchema()
	tx, err := pool.Begin(ctx)
	if err != nil {
		return 0, false, fmt.Errorf("begin quote sequence transaction: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	sequence, err := nextQuoteSequenceTx(ctx, tx, schema, org.ID, customerCode, yy)
	if err != nil {
		return 0, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, false, fmt.Errorf("commit quote sequence: %w", err)
	}
	return sequence, sequence >= SequenceWarnAt, nil
}
