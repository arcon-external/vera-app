package store

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
)

var ErrOrganizationSuspended = errors.New("organization is suspended")

type Organization struct {
	ID    string
	OrgID string
	Name  string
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
	org.OrgID = org.ID
	return org, nil
}

func (s *Store) DefaultOrganization(ctx context.Context) (Organization, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return Organization{}, err
	}
	var org Organization
	var count int
	err = pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT id, name, COUNT(*) OVER() FROM %s.organizations`, s.configSchema())).
		Scan(&org.ID, &org.Name, &count)
	if err != nil {
		return Organization{}, fmt.Errorf("default organization: %w", err)
	}
	if count != 1 {
		return Organization{}, fmt.Errorf("want exactly 1 organization, found %d", count)
	}
	org.OrgID = org.ID
	return org, nil
}

func (s *Store) FirstOrganization(ctx context.Context) (Organization, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return Organization{}, err
	}
	org, err := scanOrganization(pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT id, name FROM %s.organizations ORDER BY created_at ASC, id ASC LIMIT 1`,
		s.configSchema())))
	if err != nil {
		return Organization{}, fmt.Errorf("first organization: %w", err)
	}
	return org, nil
}

func (s *Store) IsLegacyOrganization(ctx context.Context, orgID string) (bool, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return false, err
	}
	var legacy bool
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		`SELECT legacy_unprefixed_objects FROM %s.organizations WHERE id = $1`,
		s.configSchema()), orgID).Scan(&legacy); err != nil {
		return false, fmt.Errorf("check legacy organization: %w", err)
	}
	return legacy, nil
}

func (s *Store) CountOrganizations(ctx context.Context) (int, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return 0, err
	}
	var count int
	if err := pool.QueryRow(ctx, fmt.Sprintf(
		"SELECT COUNT(*) FROM %s.organizations", s.configSchema())).Scan(&count); err != nil {
		return 0, fmt.Errorf("count organizations: %w", err)
	}
	return count, nil
}

type queryRower interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func (s *Store) RequireOrg(ctx context.Context) (Organization, error) {
	if _, err := OrgIDFromContext(ctx); err != nil {
		return Organization{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return Organization{}, err
	}
	return s.requireOrgOn(ctx, pool)
}

func (s *Store) requireOrgOn(ctx context.Context, q queryRower) (Organization, error) {
	orgID, err := OrgIDFromContext(ctx)
	if err != nil {
		return Organization{}, err
	}
	var org Organization
	var suspended bool
	err = q.QueryRow(ctx, fmt.Sprintf(
		`SELECT id, name, suspended_at IS NOT NULL FROM %s.organizations WHERE id = $1`,
		s.configSchema()), orgID).Scan(&org.ID, &org.Name, &suspended)
	if err != nil {
		return Organization{}, fmt.Errorf("unknown organization: %w", err)
	}
	if suspended {
		return Organization{}, ErrOrganizationSuspended
	}
	org.OrgID = org.ID
	return org, nil
}

func (s *Store) OrgForLoginEmail(ctx context.Context, email string) (string, bool) {
	orgID, found, _ := s.OrgForLoginEmailWithError(ctx, email)
	return orgID, found
}

func (s *Store) OrgForLoginEmailWithError(ctx context.Context, email string) (string, bool, error) {
	return s.orgForLookup(ctx, `SELECT %s.org_id_for_login_email($1)::text`, email)
}

func (s *Store) orgForSessionToken(ctx context.Context, tokenHash string) (string, bool, error) {
	return s.orgForLookup(ctx, `SELECT %s.org_id_for_session_token($1)::text`, tokenHash)
}

func (s *Store) OrgForSessionToken(ctx context.Context, tokenHash string) (string, bool) {
	orgID, found, _ := s.orgForSessionToken(ctx, tokenHash)
	return orgID, found
}

func (s *Store) OrgForSessionTokenWithError(ctx context.Context, tokenHash string) (string, bool, error) {
	return s.orgForSessionToken(ctx, tokenHash)
}

func (s *Store) OrgForInviteToken(ctx context.Context, tokenHash string) (string, bool) {
	orgID, found, _ := s.OrgForInviteTokenWithError(ctx, tokenHash)
	return orgID, found
}

func (s *Store) OrgForInviteTokenWithError(ctx context.Context, tokenHash string) (string, bool, error) {
	return s.orgForLookup(ctx, `SELECT %s.org_id_for_invite_token($1)::text`, tokenHash)
}

func (s *Store) OrgForVerificationShortID(ctx context.Context, shortID string) (string, bool) {
	orgID, found, _ := s.OrgForVerificationShortIDWithError(ctx, shortID)
	return orgID, found
}

func (s *Store) OrgForVerificationShortIDWithError(ctx context.Context, shortID string) (string, bool, error) {
	normalized := strings.ToLower(strings.TrimSpace(shortID))
	if normalized == "" {
		return "", false, nil
	}
	return s.orgForLookup(ctx, `SELECT %s.org_id_for_verification_short_id($1)::text`, normalized)
}

func (s *Store) orgForLookup(ctx context.Context, query string, args ...any) (string, bool, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return "", false, err
	}
	schema := s.configSchema()
	count := strings.Count(query, "%s")
	formatted := query
	if count > 0 {
		values := make([]any, count)
		for index := range values {
			values[index] = schema
		}
		formatted = fmt.Sprintf(query, values...)
	}
	var orgID *string
	if err := pool.QueryRow(ctx, formatted, args...).Scan(&orgID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", false, nil
		}
		return "", false, err
	}
	if orgID == nil {
		return "", false, nil
	}
	return *orgID, true, nil
}
