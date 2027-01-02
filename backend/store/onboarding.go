package store

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"vera-app/backend/currency"
)

var (
	ErrOrgCreationKeyInvalid  = errors.New("organization creation key is invalid")
	ErrOrgCreationKeyExpired  = errors.New("organization creation key has expired")
	ErrOrgCreationKeyUsed     = errors.New("organization creation key has already been redeemed")
	ErrOrgCreationKeyNotFound = errors.New("organization creation key not found")
	ErrEmailAlreadyInUse      = errors.New("email address is already in use")
	ErrInvalidCompanyName     = errors.New("invalid company name")
	ErrInvalidCurrency        = errors.New("invalid currency")
	ErrInvalidLogo            = errors.New("invalid company logo")
)

const (
	DefaultOrgCreationKeyTTL = 7 * 24 * time.Hour
	MaxOrgCreationKeyTTL     = 90 * 24 * time.Hour
	orgCreationKeyPrefix     = "vck_"
	orgCreationKeyPrefixLen  = 12
	maxOrganizationNameRunes = 160
)

var defaultOrganizationUOMs = []CompanyUnit{
	{Value: "Lot", Label: "Lot", SortOrder: 1},
	{Value: "Pc", Label: "Pc", SortOrder: 2},
	{Value: "EA", Label: "EA", SortOrder: 3},
	{Value: "LS", Label: "LS", SortOrder: 4},
	{Value: "set", Label: "set", SortOrder: 5},
	{Value: "meter", Label: "meter", SortOrder: 6},
	{Value: "m2", Label: "m2", SortOrder: 7},
	{Value: "m3", Label: "m3", SortOrder: 8},
	{Value: "Hour", Label: "Hour", SortOrder: 9},
	{Value: "Day", Label: "Day", SortOrder: 10},
	{Value: "Week", Label: "Week", SortOrder: 11},
	{Value: "Month", Label: "Month", SortOrder: 12},
	{Value: "Year", Label: "Year", SortOrder: 13},
	{Value: "Quarter", Label: "Quarter", SortOrder: 14},
}

func HashOrgCreationKey(raw string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(raw)))
	var encoded [sha256.Size * 2]byte
	hex.Encode(encoded[:], sum[:])
	return string(encoded[:])
}

type MintedOrgCreationKey struct {
	ID        int64
	Key       string
	KeyPrefix string
	Label     string
	CreatedAt time.Time
	ExpiresAt time.Time
}

type OrgCreationKeySummary struct {
	ID              int64
	KeyPrefix       string
	Label           string
	Status          string
	CreatedAt       time.Time
	ExpiresAt       time.Time
	RedeemedAt      *time.Time
	RedeemedOrgID   string
	RedeemedOrgName string
	RevokedAt       *time.Time
}

type CreateOrgWithKeyInput struct {
	CreationKey      string
	CompanyName      string
	Address          string
	Currency         string
	LogoBytes        []byte
	LogoMime         string
	AdminEmail       string
	AdminDisplayName string
	PasswordHash     string
}

type CreatedOrganization struct {
	Organization Organization
	User         AuthUser
}

func (s *Store) MintOrgCreationKey(ctx context.Context, label string, ttl time.Duration) (MintedOrgCreationKey, error) {
	if ttl <= 0 {
		ttl = DefaultOrgCreationKeyTTL
	}
	if ttl > MaxOrgCreationKeyTTL {
		return MintedOrgCreationKey{}, fmt.Errorf(
			"organization creation key TTL %s exceeds maximum %s", ttl, MaxOrgCreationKeyTTL)
	}
	random := make([]byte, 32)
	if _, err := rand.Read(random); err != nil {
		return MintedOrgCreationKey{}, fmt.Errorf("generate organization creation key: %w", err)
	}
	raw := orgCreationKeyPrefix + hex.EncodeToString(random)
	keyPrefix := raw[:orgCreationKeyPrefixLen]
	label = strings.TrimSpace(label)
	expiresAt := time.Now().UTC().Add(ttl)
	minted := MintedOrgCreationKey{
		Key:       raw,
		KeyPrefix: keyPrefix,
		Label:     label,
		ExpiresAt: expiresAt,
	}
	if err := s.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		if err := conn.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.org_creation_keys (key_hash, key_prefix, label, expires_at)
			VALUES ($1, $2, $3, $4)
			RETURNING id, created_at, expires_at`, s.configSchema()),
			HashOrgCreationKey(raw), keyPrefix, label, expiresAt).Scan(
			&minted.ID, &minted.CreatedAt, &minted.ExpiresAt); err != nil {
			return fmt.Errorf("mint organization creation key: %w", err)
		}
		return nil
	}); err != nil {
		return MintedOrgCreationKey{}, err
	}
	return minted, nil
}

func (s *Store) ListOrgCreationKeys(ctx context.Context) ([]OrgCreationKeySummary, error) {
	keys := make([]OrgCreationKeySummary, 0)
	schema := s.configSchema()
	if err := s.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		rows, err := conn.Query(ctx, fmt.Sprintf(`
			SELECT k.id, k.key_prefix, k.label,
			       CASE
			           WHEN k.revoked_at IS NOT NULL THEN 'revoked'
			           WHEN k.redeemed_at IS NOT NULL THEN 'redeemed'
			           WHEN k.expires_at <= NOW() THEN 'expired'
			           ELSE 'active'
			       END,
			       k.created_at, k.expires_at, k.redeemed_at,
			       COALESCE(k.redeemed_org_id::text, ''),
			       COALESCE(o.name, ''),
			       k.revoked_at
			FROM %s.org_creation_keys k
			LEFT JOIN %s.organizations o ON o.id = k.redeemed_org_id
			ORDER BY k.id DESC`, schema, schema))
		if err != nil {
			return fmt.Errorf("list organization creation keys: %w", err)
		}
		defer rows.Close()
		for rows.Next() {
			var key OrgCreationKeySummary
			if err := rows.Scan(
				&key.ID, &key.KeyPrefix, &key.Label, &key.Status,
				&key.CreatedAt, &key.ExpiresAt, &key.RedeemedAt,
				&key.RedeemedOrgID, &key.RedeemedOrgName, &key.RevokedAt); err != nil {
				return fmt.Errorf("scan organization creation key: %w", err)
			}
			keys = append(keys, key)
		}
		if err := rows.Err(); err != nil {
			return fmt.Errorf("iterate organization creation keys: %w", err)
		}
		return nil
	}); err != nil {
		return nil, err
	}
	return keys, nil
}

func (s *Store) RevokeOrgCreationKey(ctx context.Context, id int64) error {
	schema := s.configSchema()
	return s.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		tx, err := conn.Begin(ctx)
		if err != nil {
			return fmt.Errorf("begin organization creation key revocation: %w", err)
		}
		defer func() { _ = tx.Rollback(ctx) }()
		var redeemedAt *time.Time
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			SELECT redeemed_at FROM %s.org_creation_keys WHERE id = $1 FOR UPDATE`,
			schema), id).Scan(&redeemedAt); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrOrgCreationKeyNotFound
			}
			return fmt.Errorf("lock organization creation key %d: %w", id, err)
		}
		if redeemedAt != nil {
			return ErrOrgCreationKeyUsed
		}
		if _, err := tx.Exec(ctx, fmt.Sprintf(`
			UPDATE %s.org_creation_keys
			SET revoked_at = COALESCE(revoked_at, NOW())
			WHERE id = $1`, schema), id); err != nil {
			return fmt.Errorf("revoke organization creation key %d: %w", id, err)
		}
		if err := tx.Commit(ctx); err != nil {
			return fmt.Errorf("commit organization creation key revocation: %w", err)
		}
		return nil
	})
}

func (s *Store) CreateOrganizationWithKey(ctx context.Context, input CreateOrgWithKeyInput) (CreatedOrganization, error) {
	rawKey := strings.TrimSpace(input.CreationKey)
	if rawKey == "" {
		return CreatedOrganization{}, ErrOrgCreationKeyInvalid
	}
	companyName := strings.TrimSpace(input.CompanyName)
	if companyName == "" || utf8.RuneCountInString(companyName) > maxOrganizationNameRunes {
		return CreatedOrganization{}, ErrInvalidCompanyName
	}
	currencyCode := strings.ToUpper(strings.TrimSpace(input.Currency))
	if currencyCode == "" {
		currencyCode = currency.DefaultCode
	}
	currencyInfo, ok := currency.Lookup(currencyCode)
	if !ok {
		return CreatedOrganization{}, ErrInvalidCurrency
	}
	address := strings.TrimSpace(input.Address)
	email := strings.ToLower(strings.TrimSpace(input.AdminEmail))
	if email == "" {
		return CreatedOrganization{}, fmt.Errorf("admin email is required")
	}
	displayName := strings.TrimSpace(input.AdminDisplayName)
	if displayName == "" {
		return CreatedOrganization{}, fmt.Errorf("admin display name is required")
	}
	if strings.TrimSpace(input.PasswordHash) == "" {
		return CreatedOrganization{}, fmt.Errorf("password hash is required")
	}
	var logoBytes []byte
	logoMime := ""
	if len(input.LogoBytes) > 0 {
		if len(input.LogoBytes) > maxCompanyLogoBytes || !allowedCompanyLogoMime(input.LogoMime) {
			return CreatedOrganization{}, ErrInvalidLogo
		}
		logoBytes = input.LogoBytes
		logoMime = input.LogoMime
	}

	schema := s.configSchema()
	keyHash := HashOrgCreationKey(rawKey)
	now := time.Now().UTC()
	var created CreatedOrganization
	err := s.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		tx, err := conn.Begin(ctx)
		if err != nil {
			return fmt.Errorf("begin organization onboarding: %w", err)
		}
		defer func() { _ = tx.Rollback(ctx) }()

		var keyID int64
		var expiresAt time.Time
		var redeemedAt, revokedAt *time.Time
		err = tx.QueryRow(ctx, fmt.Sprintf(`
			SELECT id, expires_at, redeemed_at, revoked_at
			FROM %s.org_creation_keys
			WHERE key_hash = $1
			FOR UPDATE`, schema), keyHash).Scan(&keyID, &expiresAt, &redeemedAt, &revokedAt)
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrOrgCreationKeyInvalid
			}
			return fmt.Errorf("lock organization creation key: %w", err)
		}
		if revokedAt != nil {
			return ErrOrgCreationKeyInvalid
		}
		if redeemedAt != nil {
			return ErrOrgCreationKeyUsed
		}
		if !expiresAt.After(now) {
			return ErrOrgCreationKeyExpired
		}

		var org Organization
		if err := tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.organizations (name, legacy_unprefixed_objects)
			VALUES ($1, FALSE)
			RETURNING id::text, name`, schema), companyName).Scan(&org.ID, &org.Name); err != nil {
			return fmt.Errorf("create organization: %w", err)
		}
		org.OrgID = org.ID

		unitValues := make([]string, len(defaultOrganizationUOMs))
		unitLabels := make([]string, len(defaultOrganizationUOMs))
		unitSortOrders := make([]int32, len(defaultOrganizationUOMs))
		for index, unit := range defaultOrganizationUOMs {
			unitValues[index] = unit.Value
			unitLabels[index] = unit.Label
			unitSortOrders[index] = int32(unit.SortOrder)
		}
		if _, err := tx.Exec(ctx, fmt.Sprintf(`
			INSERT INTO %s.company_uom (org_id, value, label, sort_order)
			SELECT $1, unit.value, unit.label, unit.sort_order
			FROM unnest($2::text[], $3::text[], $4::int[]) AS unit(value, label, sort_order)`, schema),
			org.ID, unitValues, unitLabels, unitSortOrders); err != nil {
			return fmt.Errorf("seed organization units: %w", err)
		}

		if _, err := tx.Exec(ctx, fmt.Sprintf(`
			INSERT INTO %s.company_profile (
				org_id, legal_name, address, currency, canonical_uom,
				approval_required, logo_bytes, logo_mime
			) VALUES ($1, $2, $3, $4, 'Lot', FALSE, $5, $6)`, schema),
			org.ID, companyName, address, currencyInfo.Code,
			nilIfEmptyBytes(logoBytes), logoMime); err != nil {
			return fmt.Errorf("create company profile: %w", err)
		}

		var user AuthUser
		err = tx.QueryRow(ctx, fmt.Sprintf(`
			INSERT INTO %s.users (
				org_id, email, display_name, password_hash, role,
				is_active, must_change_password
			) VALUES ($1, $2, $3, $4, 'admin', TRUE, FALSE)
			RETURNING id, org_id::text, email, display_name, password_hash,
			          role, is_active, must_change_password`, schema),
			org.ID, email, displayName, input.PasswordHash).Scan(
			&user.ID, &user.OrgID, &user.Email, &user.DisplayName, &user.PasswordHash,
			&user.Role, &user.IsActive, &user.MustChangePassword)
		if err != nil {
			if isUniqueViolation(err) {
				return ErrEmailAlreadyInUse
			}
			return fmt.Errorf("create organization admin user: %w", err)
		}

		if _, err := tx.Exec(ctx, fmt.Sprintf(`
			UPDATE %s.org_creation_keys
			SET redeemed_at = NOW(), redeemed_org_id = $2
			WHERE id = $1`, schema), keyID, org.ID); err != nil {
			return fmt.Errorf("redeem organization creation key: %w", err)
		}

		if err := tx.Commit(ctx); err != nil {
			return fmt.Errorf("commit organization onboarding: %w", err)
		}
		created = CreatedOrganization{Organization: org, User: user}
		return nil
	})
	if err != nil {
		return CreatedOrganization{}, err
	}
	return created, nil
}
