package store

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
)

type CompanyUnit struct {
	Value     string
	Label     string
	SortOrder int
}

const unitColumnList = "value, label, sort_order"

const (
	uomMaxLen   = 12
	labelMaxLen = 20
)

func unitValueShape(s string) bool {
	for _, r := range s {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9':
		case r == '-', r == '/', r == '.':
		default:
			return false
		}
	}
	return true
}

func checkCompanyUnits(units []CompanyUnit) error {
	if len(units) == 0 {
		return fmt.Errorf("at least one unit of measure is required")
	}
	seen := make(map[string]bool, len(units))
	for i, unit := range units {
		value := strings.TrimSpace(unit.Value)
		if value == "" {
			return fmt.Errorf("unit %d: value is required", i+1)
		}
		if len(value) > uomMaxLen {
			return fmt.Errorf("unit %d: value %q is too long", i+1, value)
		}
		if !unitValueShape(value) {
			return fmt.Errorf("unit %d: value %q is not shaped like a unit label", i+1, unit.Value)
		}
		label := strings.TrimSpace(unit.Label)
		if label == "" {
			return fmt.Errorf("unit %d: label is required", i+1)
		}
		if len(label) > labelMaxLen {
			return fmt.Errorf("unit %d: label %q is too long", i+1, label)
		}
		folded := strings.ToLower(value)
		if seen[folded] {
			return fmt.Errorf("unit %d: value %q duplicates an earlier unit (case-insensitively)", i+1, unit.Value)
		}
		seen[folded] = true
	}
	return nil
}

func unitListContains(units []CompanyUnit, value string) bool {
	for _, unit := range units {
		if unit.Value == value {
			return true
		}
	}
	return false
}

func (s *Store) GetCompanyUnits(ctx context.Context) ([]CompanyUnit, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	rows, err := pool.Query(ctx, fmt.Sprintf(`
		SELECT %s FROM %s.company_uom WHERE org_id = $1 ORDER BY sort_order, id`,
		unitColumnList, s.configSchema()), org.ID)
	if err != nil {
		return nil, fmt.Errorf("get company units: %w", err)
	}
	defer rows.Close()
	units := []CompanyUnit{}
	for rows.Next() {
		var unit CompanyUnit
		if err := rows.Scan(&unit.Value, &unit.Label, &unit.SortOrder); err != nil {
			return nil, fmt.Errorf("scan company unit: %w", err)
		}
		units = append(units, unit)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("get company units: %w", err)
	}
	return units, nil
}

func (s *Store) UpdateCompanyUnits(ctx context.Context, units []CompanyUnit, canonicalUoM string) ([]CompanyUnit, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return nil, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return nil, err
	}
	if err := checkCompanyUnits(units); err != nil {
		return nil, err
	}
	nextCanonical := strings.TrimSpace(canonicalUoM)
	if nextCanonical != "" {
		if !unitListContains(units, nextCanonical) {
			return nil, fmt.Errorf("company canonical unit %q is not on the company's unit list", nextCanonical)
		}
	} else {
		profile, err := s.GetCompanyProfile(ctx)
		if err != nil {
			return nil, err
		}
		if !unitListContains(units, profile.CanonicalUoM) {
			return nil, fmt.Errorf("the canonical unit %q must stay on the list", profile.CanonicalUoM)
		}
	}

	tx, err := pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return nil, fmt.Errorf("begin company units update: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := tx.Exec(ctx, fmt.Sprintf(`DELETE FROM %s.company_uom WHERE org_id = $1`, s.configSchema()), org.ID); err != nil {
		return nil, fmt.Errorf("replace company units: %w", err)
	}
	for i, unit := range units {
		if _, err := tx.Exec(ctx, fmt.Sprintf(`
			INSERT INTO %s.company_uom (org_id, %s) VALUES ($1, $2, $3, $4)`,
			s.configSchema(), unitColumnList),
			org.ID, strings.TrimSpace(unit.Value), strings.TrimSpace(unit.Label), i+1); err != nil {
			return nil, fmt.Errorf("replace company units: %w", err)
		}
	}
	if nextCanonical != "" {
		if _, err := tx.Exec(ctx, fmt.Sprintf(`
			UPDATE %s.company_profile SET canonical_uom = $1, updated_at = NOW() WHERE org_id = $2`,
			s.configSchema()), nextCanonical, org.ID); err != nil {
			return nil, fmt.Errorf("replace company units: %w", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("replace company units: %w", err)
	}
	return s.GetCompanyUnits(ctx)
}
