package store

import (
	"context"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"

	"vera-app/backend/currency"
)

type CompanyProfile struct {
	ThemeQInk        string
	ThemeQDeep       string
	Phone            string
	Email            string
	TaxID            string
	LogoPath         string
	ThemePInk        string
	LogoMime         string
	Address          string
	ThemeQAccent     string
	ThemePSoft       string
	ThemeQSoft       string
	LegalName        string
	ThemePDeep       string
	ThemePAccent     string
	Currency         string
	LogoBytes        []byte
	HasLogo          bool
	ApprovalRequired bool
	CanonicalUoM     string
}

const companyProfileColumns = `legal_name, address, phone, email, tax_id, logo_path,
		logo_bytes, logo_mime, currency, canonical_uom,
		theme_q_deep, theme_q_accent, theme_q_soft, theme_q_ink,
		theme_p_deep, theme_p_accent, theme_p_soft, theme_p_ink,
		approval_required`

func scanCompanyProfile(row pgx.Row) (CompanyProfile, error) {
	var profile CompanyProfile
	err := row.Scan(
		&profile.LegalName, &profile.Address, &profile.Phone,
		&profile.Email, &profile.TaxID, &profile.LogoPath,
		&profile.LogoBytes, &profile.LogoMime, &profile.Currency, &profile.CanonicalUoM,
		&profile.ThemeQDeep, &profile.ThemeQAccent, &profile.ThemeQSoft, &profile.ThemeQInk,
		&profile.ThemePDeep, &profile.ThemePAccent, &profile.ThemePSoft, &profile.ThemePInk,
		&profile.ApprovalRequired)
	if err != nil {
		return CompanyProfile{}, err
	}
	profile.HasLogo = len(profile.LogoBytes) > 0
	return profile, nil
}

const maxCompanyLogoBytes = 512 * 1024

func allowedCompanyLogoMime(mime string) bool {
	switch mime {
	case "image/png", "image/jpeg", "image/gif", "image/webp":
		return true
	default:
		return false
	}
}

func isHexColor(value string) bool {
	if len(value) != 7 || value[0] != '#' {
		return false
	}
	for _, r := range value[1:] {
		if !(r >= '0' && r <= '9' || r >= 'a' && r <= 'f' || r >= 'A' && r <= 'F') {
			return false
		}
	}
	return true
}

func checkThemeColors(fields [][2]string) error {
	for _, field := range fields {
		if field[1] != "" && !isHexColor(field[1]) {
			return fmt.Errorf("company theme %s must be a #RRGGBB color", field[0])
		}
	}
	return nil
}

func checkTheme(profile CompanyProfile) error {
	return checkThemeColors([][2]string{
		{"quotation deep", profile.ThemeQDeep},
		{"quotation accent", profile.ThemeQAccent},
		{"quotation soft", profile.ThemeQSoft},
		{"quotation ink", profile.ThemeQInk},
		{"portal deep", profile.ThemePDeep},
		{"portal accent", profile.ThemePAccent},
		{"portal soft", profile.ThemePSoft},
		{"portal ink", profile.ThemePInk},
	})
}

func checkCurrency(profile CompanyProfile) error {
	if profile.Currency == "" {
		return nil
	}
	if _, ok := currency.Lookup(profile.Currency); !ok {
		return fmt.Errorf("company currency %q is not supported (want one of: %s)",
			profile.Currency, strings.Join(currency.Codes(), ", "))
	}
	return nil
}

func normalizeCompanyGeneral(profile CompanyProfile) (CompanyProfile, error) {
	profile.LegalName = strings.TrimSpace(profile.LegalName)
	profile.Address = strings.TrimSpace(profile.Address)
	profile.Phone = strings.TrimSpace(profile.Phone)
	profile.Email = strings.TrimSpace(profile.Email)
	profile.TaxID = strings.TrimSpace(profile.TaxID)
	if profile.LegalName == "" {
		return CompanyProfile{}, fmt.Errorf("company legal name is required")
	}
	if utf8.RuneCountInString(profile.LegalName) > 160 {
		return CompanyProfile{}, fmt.Errorf("company legal name is too long")
	}
	if profile.Email != "" && !validEmailFormat(profile.Email) {
		return CompanyProfile{}, fmt.Errorf("invalid company email address")
	}
	if len(profile.Phone) > 40 {
		return CompanyProfile{}, fmt.Errorf("company phone is too long")
	}
	if len(profile.TaxID) > 40 {
		return CompanyProfile{}, fmt.Errorf("company tax ID is too long")
	}
	profile.Currency = strings.ToUpper(strings.TrimSpace(profile.Currency))
	if profile.Currency == "" {
		profile.Currency = currency.DefaultCode
	}
	if err := checkCurrency(profile); err != nil {
		return CompanyProfile{}, err
	}
	return profile, nil
}

func (s *Store) GetCompanyProfile(ctx context.Context) (CompanyProfile, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return CompanyProfile{}, err
	}
	return s.companyProfileForOrg(ctx, org.ID)
}

func (s *Store) GetCompanyProfileForVerification(ctx context.Context) (CompanyProfile, error) {
	orgID, err := OrgIDFromContext(ctx)
	if err != nil {
		return CompanyProfile{}, err
	}
	return s.companyProfileForOrg(ctx, orgID)
}

func (s *Store) companyProfileForOrg(ctx context.Context, orgID string) (CompanyProfile, error) {
	pool, err := s.poolOrError()
	if err != nil {
		return CompanyProfile{}, err
	}
	profile, err := scanCompanyProfile(pool.QueryRow(ctx, fmt.Sprintf(`
		SELECT %s FROM %s.company_profile WHERE org_id = $1`,
		companyProfileColumns, s.configSchema()), orgID))
	if err != nil {
		return CompanyProfile{}, fmt.Errorf("get company profile: %w", err)
	}
	return profile, nil
}

func (s *Store) UpdateCompanyProfile(ctx context.Context, profile CompanyProfile) (CompanyProfile, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return CompanyProfile{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return CompanyProfile{}, err
	}
	profile, err = normalizeCompanyGeneral(profile)
	if err != nil {
		return CompanyProfile{}, err
	}
	if trimmed := strings.TrimSpace(profile.CanonicalUoM); trimmed != "" {
		profile.CanonicalUoM = trimmed
		units, err := s.GetCompanyUnits(ctx)
		if err != nil {
			return CompanyProfile{}, fmt.Errorf("validate canonical unit: %w", err)
		}
		if !unitListContains(units, profile.CanonicalUoM) {
			return CompanyProfile{}, fmt.Errorf("company canonical unit %q is not on the company's unit list", profile.CanonicalUoM)
		}
	}
	if err := checkTheme(profile); err != nil {
		return CompanyProfile{}, err
	}
	updated, err := scanCompanyProfile(pool.QueryRow(ctx, fmt.Sprintf(`
		UPDATE %s.company_profile
		SET legal_name = $1, address = $2, phone = $3, email = $4, tax_id = $5,
		    theme_q_deep = $6, theme_q_accent = $7, theme_q_soft = $8, theme_q_ink = $9,
		    theme_p_deep = $10, theme_p_accent = $11, theme_p_soft = $12, theme_p_ink = $13,
		    currency = $14,
		    canonical_uom = COALESCE(NULLIF($15, ''), canonical_uom),
		    updated_at = NOW()
		WHERE org_id = $16
		RETURNING %s`, s.configSchema(), companyProfileColumns),
		profile.LegalName, profile.Address, profile.Phone, profile.Email, profile.TaxID,
		profile.ThemeQDeep, profile.ThemeQAccent, profile.ThemeQSoft, profile.ThemeQInk,
		profile.ThemePDeep, profile.ThemePAccent, profile.ThemePSoft, profile.ThemePInk,
		profile.Currency, profile.CanonicalUoM, org.ID))
	if err != nil {
		return CompanyProfile{}, fmt.Errorf("update company profile: %w", err)
	}
	return updated, nil
}

func (s *Store) UpdateCompanyGeneral(ctx context.Context, profile CompanyProfile) (CompanyProfile, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return CompanyProfile{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return CompanyProfile{}, err
	}
	profile, err = normalizeCompanyGeneral(profile)
	if err != nil {
		return CompanyProfile{}, err
	}
	updated, err := scanCompanyProfile(pool.QueryRow(ctx, fmt.Sprintf(`
		UPDATE %s.company_profile
		SET legal_name = $1, address = $2, phone = $3, email = $4, tax_id = $5,
		    currency = $6, updated_at = NOW()
		WHERE org_id = $7
		RETURNING %s`, s.configSchema(), companyProfileColumns),
		profile.LegalName, profile.Address, profile.Phone, profile.Email,
		profile.TaxID, profile.Currency, org.ID))
	if err != nil {
		return CompanyProfile{}, fmt.Errorf("update company profile: %w", err)
	}
	return updated, nil
}

func (s *Store) SetCompanyApprovalRequired(ctx context.Context, required bool) (CompanyProfile, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return CompanyProfile{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return CompanyProfile{}, err
	}
	updated, err := scanCompanyProfile(pool.QueryRow(ctx, fmt.Sprintf(`
		UPDATE %s.company_profile
		SET approval_required = $1, updated_at = NOW()
		WHERE org_id = $2
		RETURNING %s`, s.configSchema(), companyProfileColumns),
		required, org.ID))
	if err != nil {
		return CompanyProfile{}, fmt.Errorf("set company approval required: %w", err)
	}
	return updated, nil
}

func (s *Store) UpdateQuotationTheme(ctx context.Context, deep, accent, soft, ink string) (CompanyProfile, error) {
	if err := checkThemeColors([][2]string{
		{"quotation deep", deep}, {"quotation accent", accent},
		{"quotation soft", soft}, {"quotation ink", ink},
	}); err != nil {
		return CompanyProfile{}, err
	}
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return CompanyProfile{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return CompanyProfile{}, err
	}
	updated, err := scanCompanyProfile(pool.QueryRow(ctx, fmt.Sprintf(`
		UPDATE %s.company_profile
		SET theme_q_deep = $1, theme_q_accent = $2, theme_q_soft = $3, theme_q_ink = $4,
		    updated_at = NOW()
		WHERE org_id = $5
		RETURNING %s`, s.configSchema(), companyProfileColumns),
		deep, accent, soft, ink, org.ID))
	if err != nil {
		return CompanyProfile{}, fmt.Errorf("update company quotation theme: %w", err)
	}
	return updated, nil
}

func (s *Store) UpdatePortalTheme(ctx context.Context, deep, accent, soft, ink string) (CompanyProfile, error) {
	if err := checkThemeColors([][2]string{
		{"portal deep", deep}, {"portal accent", accent},
		{"portal soft", soft}, {"portal ink", ink},
	}); err != nil {
		return CompanyProfile{}, err
	}
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return CompanyProfile{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return CompanyProfile{}, err
	}
	updated, err := scanCompanyProfile(pool.QueryRow(ctx, fmt.Sprintf(`
		UPDATE %s.company_profile
		SET theme_p_deep = $1, theme_p_accent = $2, theme_p_soft = $3, theme_p_ink = $4,
		    updated_at = NOW()
		WHERE org_id = $5
		RETURNING %s`, s.configSchema(), companyProfileColumns),
		deep, accent, soft, ink, org.ID))
	if err != nil {
		return CompanyProfile{}, fmt.Errorf("update company portal theme: %w", err)
	}
	return updated, nil
}

func (s *Store) SetCompanyLogo(ctx context.Context, data []byte, mime string) (CompanyProfile, error) {
	org, err := s.RequireOrg(ctx)
	if err != nil {
		return CompanyProfile{}, err
	}
	pool, err := s.poolOrError()
	if err != nil {
		return CompanyProfile{}, err
	}
	if len(data) > 0 {
		if !allowedCompanyLogoMime(mime) {
			return CompanyProfile{}, fmt.Errorf("logo must be PNG, JPEG, GIF, or WebP")
		}
		if len(data) > maxCompanyLogoBytes {
			return CompanyProfile{}, fmt.Errorf("logo is over 512KB")
		}
	} else {
		mime = ""
	}
	var profile CompanyProfile
	err = pool.QueryRow(ctx, fmt.Sprintf(`
		UPDATE %s.company_profile
		SET logo_bytes = $1, logo_mime = $2, updated_at = NOW()
		WHERE org_id = $3
		RETURNING legal_name, address, phone, email, tax_id, logo_path,
		    logo_bytes, logo_mime, canonical_uom`, s.configSchema()),
		nilIfEmptyBytes(data), &mime, org.ID).Scan(
		&profile.LegalName, &profile.Address, &profile.Phone,
		&profile.Email, &profile.TaxID, &profile.LogoPath,
		&profile.LogoBytes, &profile.LogoMime, &profile.CanonicalUoM)
	if err != nil {
		return CompanyProfile{}, fmt.Errorf("set company logo: %w", err)
	}
	profile.HasLogo = len(profile.LogoBytes) > 0
	return profile, nil
}
