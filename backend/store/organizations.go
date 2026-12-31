package store

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
)

type Organization struct {
	ID   string
	Name string
}

type orgContextKey struct{}

func ContextWithOrg(ctx context.Context, orgID string) context.Context {
	return context.WithValue(ctx, orgContextKey{}, orgID)
}

func OrgIDFromContext(ctx context.Context) (string, error) {
	orgID, _ := ctx.Value(orgContextKey{}).(string)
	if strings.TrimSpace(orgID) == "" {
		return "", fmt.Errorf("organization context is required for this operation")
	}
	return orgID, nil
}

func scanOrganization(row pgx.Row) (Organization, error) {
	var org Organization
	if err := row.Scan(&org.ID, &org.Name); err != nil {
		return Organization{}, err
	}
	return org, nil
}

func (s *Store) DefaultOrganization(ctx context.Context) (Organization, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return Organization{}, err
	}
	org, err := scanOrganization(pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT id, name FROM %s.organizations`, s.configSchema())))
	if err != nil {
		return Organization{}, fmt.Errorf("default organization: %w", err)
	}
	var count int
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT COUNT(*) FROM %s.organizations`, s.configSchema())).Scan(&count); err != nil {
		return Organization{}, fmt.Errorf("count organizations: %w", err)
	}
	if count != 1 {
		return Organization{}, fmt.Errorf("want exactly 1 organization, found %d", count)
	}
	return org, nil
}

func (s *Store) RequireOrg(ctx context.Context) (Organization, error) {
	orgID, err := OrgIDFromContext(ctx)
	if err != nil {
		return Organization{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return Organization{}, err
	}
	var org Organization
	var suspended bool
	err = pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT id, name, suspended_at IS NOT NULL FROM %s.organizations WHERE id = $1`,
		s.configSchema()), orgID).Scan(&org.ID, &org.Name, &suspended)
	if err != nil {
		return Organization{}, fmt.Errorf("unknown organization: %w", err)
	}
	if suspended {
		return Organization{}, fmt.Errorf("organization is suspended")
	}
	return org, nil
}
