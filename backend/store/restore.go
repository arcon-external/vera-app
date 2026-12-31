package store

import (
	"context"
	"fmt"
)

func (s *Store) DSN() string {
	return s.config.DSN
}

func (s *Store) ResetSchema(ctx context.Context) error {
	pool, err := s.poolOrError()
	if err != nil {
		return err
	}
	if _, err := pool.Exec(ctx, fmt.Sprintf(
		"DROP SCHEMA %s CASCADE;", s.configSchema())); err != nil {
		return fmt.Errorf("reset schema: %w", err)
	}
	return nil
}

func (s *Store) RestoreRowCounts(ctx context.Context) (quotations, revisions int64, err error) {
	pool, err := s.poolOrError()
	if err != nil {
		return 0, 0, err
	}
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.quotations", s.configSchema())).Scan(&quotations); err != nil {
		return 0, 0, fmt.Errorf("count quotations: %w", err)
	}
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.quotation_revisions", s.configSchema())).Scan(&revisions); err != nil {
		return 0, 0, fmt.Errorf("count revisions: %w", err)
	}
	return quotations, revisions, nil
}

func (s *Store) AuditCount(ctx context.Context, action string) (int, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return 0, err
	}
	var count int
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.auth_audit WHERE action = $1", s.configSchema()),
		action).Scan(&count); err != nil {
		return 0, fmt.Errorf("count audit entries: %w", err)
	}
	return count, nil
}
