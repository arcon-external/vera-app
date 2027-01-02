package store

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"

	"vera-app/backend/labels"
)

func (s *Store) GetCompanyLabels(ctx context.Context) (labels.DocumentLabels, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return labels.DocumentLabels{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return labels.DocumentLabels{}, err
	}
	rows, err := pool.Query(ctx, fmt.Sprintf(
		`SELECT key, value FROM %s.company_labels WHERE org_id = $1`, s.configSchema()), org.ID)
	if err != nil {
		return labels.DocumentLabels{}, fmt.Errorf("get company labels: %w", err)
	}
	defer rows.Close()
	overrides := make(map[string]string)
	for rows.Next() {
		var key, value string
		if err := rows.Scan(&key, &value); err != nil {
			return labels.DocumentLabels{}, fmt.Errorf("scan company label: %w", err)
		}
		overrides[key] = value
	}
	if err := rows.Err(); err != nil {
		return labels.DocumentLabels{}, fmt.Errorf("get company labels: %w", err)
	}
	return labels.ResolveOverrides(overrides), nil
}

func (s *Store) UpdateCompanyLabels(ctx context.Context, rows []labels.CompanyLabel) (labels.DocumentLabels, error) {
	if err := labels.CheckOverrides(rows); err != nil {
		return labels.DocumentLabels{}, err
	}
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return labels.DocumentLabels{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return labels.DocumentLabels{}, err
	}

	tx, err := pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return labels.DocumentLabels{}, fmt.Errorf("begin company labels update: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, fmt.Sprintf(
		`DELETE FROM %s.company_labels WHERE org_id = $1`, s.configSchema()), org.ID); err != nil {
		return labels.DocumentLabels{}, fmt.Errorf("replace company labels: %w", err)
	}
	for _, row := range rows {
		value := strings.TrimSpace(row.Value)
		if value == "" {
			continue
		}
		if _, err := tx.Exec(ctx, fmt.Sprintf(
			`INSERT INTO %s.company_labels (org_id, key, value) VALUES ($1, $2, $3)`,
			s.configSchema()), org.ID, strings.TrimSpace(row.Key), value); err != nil {
			return labels.DocumentLabels{}, fmt.Errorf("replace company labels: %w", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return labels.DocumentLabels{}, fmt.Errorf("replace company labels: %w", err)
	}
	return s.GetCompanyLabels(ctx)
}
