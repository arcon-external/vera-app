package store

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"vera-app/backend/testdb"
)

var expectedDefaultOrganizationUOMs = []struct {
	Value string
	Label string
}{
	{"Lot", "Lot"},
	{"Pc", "Pc"},
	{"EA", "EA"},
	{"LS", "LS"},
	{"set", "set"},
	{"meter", "meter"},
	{"m2", "m2"},
	{"m3", "m3"},
	{"Hour", "Hour"},
	{"Day", "Day"},
	{"Week", "Week"},
	{"Month", "Month"},
	{"Year", "Year"},
	{"Quarter", "Quarter"},
}

func onboardingTestInput(key, companyName, companyAddress, currency, email string) CreateOrgWithKeyInput {
	return CreateOrgWithKeyInput{
		CreationKey:      key,
		CompanyName:      companyName,
		Address:          companyAddress,
		Currency:         currency,
		AdminEmail:       email,
		AdminDisplayName: "Admin " + companyName,
		PasswordHash:     "hash-" + strings.ReplaceAll(strings.ToLower(companyName), " ", "-"),
	}
}

func findOrganizationCreationKey(t *testing.T, keys []OrgCreationKeySummary, id int64) OrgCreationKeySummary {
	t.Helper()
	for _, key := range keys {
		if key.ID == id {
			return key
		}
	}
	t.Fatalf("organization creation key %d not found in %d listed keys", id, len(keys))
	return OrgCreationKeySummary{}
}

func assertDefaultOrganizationUnits(t *testing.T, units []CompanyUnit) {
	t.Helper()
	if len(units) != len(expectedDefaultOrganizationUOMs) {
		t.Fatalf("company units = %d; want %d", len(units), len(expectedDefaultOrganizationUOMs))
	}
	for index, expected := range expectedDefaultOrganizationUOMs {
		unit := units[index]
		if unit.Value != expected.Value || unit.Label != expected.Label || unit.SortOrder != index+1 {
			t.Errorf("unit %d = %+v; want value %q label %q sort %d",
				index, unit, expected.Value, expected.Label, index+1)
		}
	}
}

func TestOrgCreationKeyLifecycle(t *testing.T) {
	handle := openTestDatabase(t, "vera_test_org_creation_key_lifecycle")
	database := handle.Store
	ctx := context.Background()

	initial, err := database.ListOrgCreationKeys(ctx)
	if err != nil {
		t.Fatalf("list empty organization creation keys: %v", err)
	}
	if initial == nil {
		t.Fatal("list of organization creation keys is nil; want non-nil empty slice")
	}
	if len(initial) != 0 {
		t.Fatalf("initial organization creation keys = %d; want 0", len(initial))
	}

	if _, err := database.MintOrgCreationKey(ctx, "too long", MaxOrgCreationKeyTTL+time.Second); err == nil {
		t.Fatal("mint accepted a TTL above the maximum")
	}
	stillEmpty, err := database.ListOrgCreationKeys(ctx)
	if err != nil {
		t.Fatalf("list after rejected mint: %v", err)
	}
	if len(stillEmpty) != 0 {
		t.Fatalf("rejected mint stored %d rows; want 0", len(stillEmpty))
	}

	first, err := database.MintOrgCreationKey(ctx, "  Default TTL  ", 0)
	if err != nil {
		t.Fatalf("mint default key: %v", err)
	}
	if first.ID <= 0 {
		t.Errorf("minted key id = %d; want positive", first.ID)
	}
	if !strings.HasPrefix(first.Key, "vck_") || len(first.Key) != len("vck_")+64 {
		t.Errorf("minted key = %q; want vck_ followed by 64 hex characters", first.Key)
	}
	if first.KeyPrefix != first.Key[:12] {
		t.Errorf("minted key prefix = %q; want %q", first.KeyPrefix, first.Key[:12])
	}
	if first.Label != "Default TTL" {
		t.Errorf("minted label = %q; want trimmed label", first.Label)
	}
	if first.CreatedAt.IsZero() || first.ExpiresAt.IsZero() {
		t.Errorf("minted timestamps = %s / %s; want both set", first.CreatedAt, first.ExpiresAt)
	}
	if lifetime := first.ExpiresAt.Sub(first.CreatedAt); lifetime < DefaultOrgCreationKeyTTL-time.Minute || lifetime > DefaultOrgCreationKeyTTL+time.Minute {
		t.Errorf("default key lifetime = %s; want about %s", lifetime, DefaultOrgCreationKeyTTL)
	}

	var storedHash, storedPrefix, storedLabel string
	if err := database.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		return conn.QueryRow(ctx, fmt.Sprintf(`
			SELECT key_hash, key_prefix, label FROM %s.org_creation_keys WHERE id = $1`,
			database.configSchema()), first.ID).Scan(&storedHash, &storedPrefix, &storedLabel)
	}); err != nil {
		t.Fatalf("read stored organization creation key: %v", err)
	}
	wantHash := HashOrgCreationKey(first.Key)
	if storedHash != wantHash {
		t.Errorf("stored key_hash = %q; want %q", storedHash, wantHash)
	}
	if storedHash == first.Key {
		t.Error("stored key_hash equals the raw key")
	}
	if len(storedHash) != 64 || storedHash != strings.ToLower(storedHash) {
		t.Errorf("stored key_hash = %q; want lowercase SHA-256 hex", storedHash)
	}
	if HashOrgCreationKey("  "+first.Key+"\n") != wantHash {
		t.Error("HashOrgCreationKey does not trim whitespace")
	}
	if storedPrefix != first.KeyPrefix || storedLabel != "Default TTL" {
		t.Errorf("stored prefix/label = %q/%q; want %q/%q", storedPrefix, storedLabel, first.KeyPrefix, "Default TTL")
	}

	second, err := database.MintOrgCreationKey(ctx, "Short Key", 24*time.Hour)
	if err != nil {
		t.Fatalf("mint short key: %v", err)
	}
	if lifetime := second.ExpiresAt.Sub(second.CreatedAt); lifetime < 24*time.Hour-time.Minute || lifetime > 24*time.Hour+time.Minute {
		t.Errorf("short key lifetime = %s; want about 24h", lifetime)
	}
	if second.ID <= first.ID {
		t.Errorf("second key id = %d; want greater than first id %d", second.ID, first.ID)
	}

	listed, err := database.ListOrgCreationKeys(ctx)
	if err != nil {
		t.Fatalf("list organization creation keys: %v", err)
	}
	if len(listed) != 2 {
		t.Fatalf("listed organization creation keys = %d; want 2", len(listed))
	}
	if listed[0].ID != second.ID || listed[1].ID != first.ID {
		t.Errorf("listed key ids = %d, %d; want descending %d, %d",
			listed[0].ID, listed[1].ID, second.ID, first.ID)
	}
	if listed[0].Status != "active" || listed[1].Status != "active" {
		t.Errorf("listed statuses = %q, %q; want active, active", listed[0].Status, listed[1].Status)
	}
	if listed[0].RedeemedAt != nil || listed[0].RevokedAt != nil || listed[0].RedeemedOrgID != "" || listed[0].RedeemedOrgName != "" {
		t.Errorf("active key summary = %+v; want no redemption or revocation", listed[0])
	}

	if err := database.RevokeOrgCreationKey(ctx, second.ID); err != nil {
		t.Fatalf("revoke active key: %v", err)
	}
	if err := database.RevokeOrgCreationKey(ctx, second.ID); err != nil {
		t.Fatalf("revoke already revoked key: %v", err)
	}
	if err := database.RevokeOrgCreationKey(ctx, 999999); !errors.Is(err, ErrOrgCreationKeyNotFound) {
		t.Errorf("revoke missing key error = %v; want ErrOrgCreationKeyNotFound", err)
	}

	listed, err = database.ListOrgCreationKeys(ctx)
	if err != nil {
		t.Fatalf("list after revoke: %v", err)
	}
	revoked := findOrganizationCreationKey(t, listed, second.ID)
	if revoked.Status != "revoked" || revoked.RevokedAt == nil {
		t.Errorf("revoked key summary = %+v; want status revoked with revoked_at", revoked)
	}
	active := findOrganizationCreationKey(t, listed, first.ID)
	if active.Status != "active" {
		t.Errorf("unrevoked key status = %q; want active", active.Status)
	}

	created, err := database.CreateOrganizationWithKey(ctx, onboardingTestInput(
		first.Key, "PT Lifecycle Onboarding", "Jl. Lifecycle 1", "IDR", "lifecycle-onboarding@example.com"))
	if err != nil {
		t.Fatalf("create organization with key: %v", err)
	}
	listed, err = database.ListOrgCreationKeys(ctx)
	if err != nil {
		t.Fatalf("list after redemption: %v", err)
	}
	redeemed := findOrganizationCreationKey(t, listed, first.ID)
	if redeemed.Status != "redeemed" {
		t.Errorf("redeemed key status = %q; want redeemed", redeemed.Status)
	}
	if redeemed.RedeemedAt == nil || redeemed.RedeemedOrgID != created.Organization.ID ||
		redeemed.RedeemedOrgName != "PT Lifecycle Onboarding" {
		t.Errorf("redeemed key summary = %+v; want org %s named PT Lifecycle Onboarding",
			redeemed, created.Organization.ID)
	}
	if err := database.RevokeOrgCreationKey(ctx, first.ID); !errors.Is(err, ErrOrgCreationKeyUsed) {
		t.Errorf("revoke redeemed key error = %v; want ErrOrgCreationKeyUsed", err)
	}
	if _, err := database.CreateOrganizationWithKey(ctx, onboardingTestInput(
		first.Key, "PT Lifecycle Again", "Jl. Lifecycle 2", "IDR", "lifecycle-again@example.com")); !errors.Is(err, ErrOrgCreationKeyUsed) {
		t.Errorf("create with redeemed key error = %v; want ErrOrgCreationKeyUsed", err)
	}
}

func TestOrgCreationKeyRejections(t *testing.T) {
	handle := openTestDatabase(t, "vera_test_org_creation_key_rejections")
	database := handle.Store
	ctx := context.Background()
	schema := database.configSchema()

	unknown := "vck_" + strings.Repeat("0", 64)
	if _, err := database.CreateOrganizationWithKey(ctx, onboardingTestInput(
		unknown, "PT Unknown Key", "Jl. Unknown 1", "IDR", "unknown-key@example.com")); !errors.Is(err, ErrOrgCreationKeyInvalid) {
		t.Errorf("create with unknown key error = %v; want ErrOrgCreationKeyInvalid", err)
	}

	expiredKey, err := database.MintOrgCreationKey(ctx, "Expired", DefaultOrgCreationKeyTTL)
	if err != nil {
		t.Fatalf("mint expired key: %v", err)
	}
	if err := database.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		_, err := conn.Exec(ctx, fmt.Sprintf(
			"UPDATE %s.org_creation_keys SET expires_at = NOW() - INTERVAL '5 minutes' WHERE id = $1",
			schema), expiredKey.ID)
		return err
	}); err != nil {
		t.Fatalf("expire key: %v", err)
	}
	if _, err := database.CreateOrganizationWithKey(ctx, onboardingTestInput(
		expiredKey.Key, "PT Expired Key", "Jl. Expired 1", "IDR", "expired-key@example.com")); !errors.Is(err, ErrOrgCreationKeyExpired) {
		t.Errorf("create with expired key error = %v; want ErrOrgCreationKeyExpired", err)
	}
	listed, err := database.ListOrgCreationKeys(ctx)
	if err != nil {
		t.Fatalf("list after expired attempt: %v", err)
	}
	expiredSummary := findOrganizationCreationKey(t, listed, expiredKey.ID)
	if expiredSummary.Status != "expired" || expiredSummary.RedeemedAt != nil {
		t.Errorf("expired key summary = %+v; want status expired and unredeemed", expiredSummary)
	}

	revokedKey, err := database.MintOrgCreationKey(ctx, "Revoked", DefaultOrgCreationKeyTTL)
	if err != nil {
		t.Fatalf("mint revoked key: %v", err)
	}
	if err := database.RevokeOrgCreationKey(ctx, revokedKey.ID); err != nil {
		t.Fatalf("revoke key: %v", err)
	}
	if _, err := database.CreateOrganizationWithKey(ctx, onboardingTestInput(
		revokedKey.Key, "PT Revoked Key", "Jl. Revoked 1", "IDR", "revoked-key@example.com")); !errors.Is(err, ErrOrgCreationKeyInvalid) {
		t.Errorf("create with revoked key error = %v; want ErrOrgCreationKeyInvalid", err)
	}
	listed, err = database.ListOrgCreationKeys(ctx)
	if err != nil {
		t.Fatalf("list after revoked attempt: %v", err)
	}
	revokedSummary := findOrganizationCreationKey(t, listed, revokedKey.ID)
	if revokedSummary.Status != "revoked" || revokedSummary.RedeemedAt != nil {
		t.Errorf("revoked key summary = %+v; want status revoked and unredeemed", revokedSummary)
	}

	usedKey, err := database.MintOrgCreationKey(ctx, "Used", DefaultOrgCreationKeyTTL)
	if err != nil {
		t.Fatalf("mint used key: %v", err)
	}
	created, err := database.CreateOrganizationWithKey(ctx, onboardingTestInput(
		usedKey.Key, "PT Used Key", "Jl. Used 1", "IDR", "used-key@example.com"))
	if err != nil {
		t.Fatalf("create with fresh key: %v", err)
	}
	if _, err := database.CreateOrganizationWithKey(ctx, onboardingTestInput(
		usedKey.Key, "PT Used Key Again", "Jl. Used 2", "IDR", "used-key-again@example.com")); !errors.Is(err, ErrOrgCreationKeyUsed) {
		t.Errorf("create with used key error = %v; want ErrOrgCreationKeyUsed", err)
	}
	if created.Organization.ID == "" {
		t.Error("created organization id is empty")
	}

	var orgCount int
	if err := database.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		return conn.QueryRow(ctx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.organizations WHERE name <> 'PT Arcon Penta Persada'", schema)).Scan(&orgCount)
	}); err != nil {
		t.Fatalf("count created organizations: %v", err)
	}
	if orgCount != 1 {
		t.Errorf("created organizations = %d; want only the single successful redemption", orgCount)
	}
}

func TestOrganizationOnboardingDefaults(t *testing.T) {
	handle := openTestDatabase(t, "vera_test_onboarding_defaults")
	database := handle.Store
	ctx := context.Background()
	schema := database.configSchema()

	key, err := database.MintOrgCreationKey(ctx, "Defaults", DefaultOrgCreationKeyTTL)
	if err != nil {
		t.Fatalf("mint key: %v", err)
	}
	created, err := database.CreateOrganizationWithKey(ctx, CreateOrgWithKeyInput{
		CreationKey:      "  " + key.Key + "  ",
		CompanyName:      "  PT Onboarding Defaults  ",
		Address:          "  Jl. Default No. 1  ",
		Currency:         "",
		LogoBytes:        nil,
		LogoMime:         "",
		AdminEmail:       "  Admin.Defaults@Example.COM  ",
		AdminDisplayName: "  Defaults Admin  ",
		PasswordHash:     "hash-defaults-admin",
	})
	if err != nil {
		t.Fatalf("create organization with defaults: %v", err)
	}
	org := created.Organization
	user := created.User
	if org.ID == "" || org.OrgID != org.ID || org.Name != "PT Onboarding Defaults" {
		t.Errorf("created organization = %+v; want trimmed name and matching id fields", org)
	}
	if user.ID <= 0 || user.OrgID != org.ID || user.Email != "admin.defaults@example.com" ||
		user.DisplayName != "Defaults Admin" || user.PasswordHash != "hash-defaults-admin" ||
		user.Role != "admin" || !user.IsActive || user.MustChangePassword {
		t.Errorf("created admin = %+v; want active admin with trimmed identity and unchanged password", user)
	}

	var legacy bool
	if err := database.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		return conn.QueryRow(ctx, fmt.Sprintf(
			"SELECT legacy_unprefixed_objects FROM %s.organizations WHERE id = $1", schema), org.ID).Scan(&legacy)
	}); err != nil {
		t.Fatalf("read legacy flag: %v", err)
	}
	if legacy {
		t.Error("new organization has legacy_unprefixed_objects = true; want false")
	}

	orgCtx := ContextWithOrg(ctx, org.ID)
	profile, err := database.GetCompanyProfile(orgCtx)
	if err != nil {
		t.Fatalf("get new company profile: %v", err)
	}
	if profile.LegalName != "PT Onboarding Defaults" || profile.Address != "Jl. Default No. 1" ||
		profile.Currency != "IDR" || profile.CanonicalUoM != "Lot" ||
		profile.ApprovalRequired || profile.HasLogo || len(profile.LogoBytes) != 0 || profile.LogoMime != "" {
		t.Errorf("default company profile = %+v; want trimmed default IDR profile without logo", profile)
	}

	units, err := database.GetCompanyUnits(orgCtx)
	if err != nil {
		t.Fatalf("get new company units: %v", err)
	}
	assertDefaultOrganizationUnits(t, units)
}

func TestOrganizationOnboardingValidation(t *testing.T) {
	handle := openTestDatabase(t, "vera_test_onboarding_validation")
	database := handle.Store
	ctx := context.Background()
	schema := database.configSchema()

	key, err := database.MintOrgCreationKey(ctx, "Validation", DefaultOrgCreationKeyTTL)
	if err != nil {
		t.Fatalf("mint key: %v", err)
	}
	base := onboardingTestInput(
		key.Key, "PT Validation", "Jl. Validation 1", "IDR", "validation@example.com")

	sentinelCases := []struct {
		name   string
		want   error
		mutate func(*CreateOrgWithKeyInput)
	}{
		{
			name: "blank key", want: ErrOrgCreationKeyInvalid,
			mutate: func(in *CreateOrgWithKeyInput) { in.CreationKey = "   " },
		},
		{
			name: "empty company name", want: ErrInvalidCompanyName,
			mutate: func(in *CreateOrgWithKeyInput) { in.CompanyName = "   " },
		},
		{
			name: "long company name", want: ErrInvalidCompanyName,
			mutate: func(in *CreateOrgWithKeyInput) { in.CompanyName = strings.Repeat("a", 161) },
		},
		{
			name: "long multibyte company name", want: ErrInvalidCompanyName,
			mutate: func(in *CreateOrgWithKeyInput) { in.CompanyName = strings.Repeat("é", 161) },
		},
		{
			name: "invalid currency", want: ErrInvalidCurrency,
			mutate: func(in *CreateOrgWithKeyInput) { in.Currency = "XYZ" },
		},
		{
			name: "invalid logo mime", want: ErrInvalidLogo,
			mutate: func(in *CreateOrgWithKeyInput) {
				in.LogoBytes = []byte("logo")
				in.LogoMime = "application/pdf"
			},
		},
		{
			name: "missing logo mime", want: ErrInvalidLogo,
			mutate: func(in *CreateOrgWithKeyInput) {
				in.LogoBytes = []byte("logo")
				in.LogoMime = ""
			},
		},
		{
			name: "oversized logo", want: ErrInvalidLogo,
			mutate: func(in *CreateOrgWithKeyInput) {
				in.LogoBytes = bytes.Repeat([]byte{1}, maxCompanyLogoBytes+1)
				in.LogoMime = "image/png"
			},
		},
	}
	for _, tc := range sentinelCases {
		t.Run(tc.name, func(t *testing.T) {
			candidate := base
			tc.mutate(&candidate)
			if _, err := database.CreateOrganizationWithKey(ctx, candidate); !errors.Is(err, tc.want) {
				t.Errorf("error = %v; want %v", err, tc.want)
			}
		})
	}

	requiredCases := []struct {
		name   string
		mutate func(*CreateOrgWithKeyInput)
	}{
		{name: "empty email", mutate: func(in *CreateOrgWithKeyInput) { in.AdminEmail = "   " }},
		{name: "empty display name", mutate: func(in *CreateOrgWithKeyInput) { in.AdminDisplayName = "   " }},
		{name: "empty password hash", mutate: func(in *CreateOrgWithKeyInput) { in.PasswordHash = "   " }},
	}
	for _, tc := range requiredCases {
		t.Run(tc.name, func(t *testing.T) {
			candidate := base
			tc.mutate(&candidate)
			if _, err := database.CreateOrganizationWithKey(ctx, candidate); err == nil {
				t.Error("create succeeded; want a validation error")
			}
		})
	}

	listed, err := database.ListOrgCreationKeys(ctx)
	if err != nil {
		t.Fatalf("list after validation failures: %v", err)
	}
	summary := findOrganizationCreationKey(t, listed, key.ID)
	if summary.Status != "active" || summary.RedeemedAt != nil {
		t.Errorf("key summary after validation failures = %+v; want still active", summary)
	}
	var orgCount int
	if err := database.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		return conn.QueryRow(ctx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.organizations WHERE name <> 'PT Arcon Penta Persada'", schema)).Scan(&orgCount)
	}); err != nil {
		t.Fatalf("count organizations after validation failures: %v", err)
	}
	if orgCount != 0 {
		t.Errorf("organizations created by invalid input = %d; want 0", orgCount)
	}

	maxNameKey, err := database.MintOrgCreationKey(ctx, "Max Rune Name", DefaultOrgCreationKeyTTL)
	if err != nil {
		t.Fatalf("mint max name key: %v", err)
	}
	maxName := strings.Repeat("é", 160)
	maxCreated, err := database.CreateOrganizationWithKey(ctx, onboardingTestInput(
		maxNameKey.Key, maxName, "Jl. Max 1", "IDR", "max-runes@example.com"))
	if err != nil {
		t.Fatalf("create organization with 160-rune name: %v", err)
	}
	if maxCreated.Organization.Name != maxName {
		t.Errorf("created name rune length = %d; want 160", len([]rune(maxCreated.Organization.Name)))
	}
}

func TestOrganizationOnboardingDuplicateEmailPreservesKey(t *testing.T) {
	handle := openTestDatabase(t, "vera_test_onboarding_duplicate_email")
	database := handle.Store
	ctx := context.Background()
	schema := database.configSchema()

	firstKey, err := database.MintOrgCreationKey(ctx, "First", DefaultOrgCreationKeyTTL)
	if err != nil {
		t.Fatalf("mint first key: %v", err)
	}
	first, err := database.CreateOrganizationWithKey(ctx, onboardingTestInput(
		firstKey.Key, "PT Duplicate Owner", "Jl. Owner 1", "IDR", "owner@example.com"))
	if err != nil {
		t.Fatalf("create first organization: %v", err)
	}

	secondKey, err := database.MintOrgCreationKey(ctx, "Second", DefaultOrgCreationKeyTTL)
	if err != nil {
		t.Fatalf("mint second key: %v", err)
	}
	duplicate := onboardingTestInput(
		secondKey.Key, "PT Duplicate Attempt", "Jl. Duplicate 1", "IDR", "  OWNER@Example.COM  ")
	if _, err := database.CreateOrganizationWithKey(ctx, duplicate); !errors.Is(err, ErrEmailAlreadyInUse) {
		t.Fatalf("create with duplicate email error = %v; want ErrEmailAlreadyInUse", err)
	}

	listed, err := database.ListOrgCreationKeys(ctx)
	if err != nil {
		t.Fatalf("list after duplicate email: %v", err)
	}
	summary := findOrganizationCreationKey(t, listed, secondKey.ID)
	if summary.Status != "active" || summary.RedeemedAt != nil || summary.RedeemedOrgID != "" {
		t.Errorf("key summary after duplicate email = %+v; want active and unconsumed", summary)
	}

	var duplicateOrgs, duplicateUsers, orgCount int
	if err := database.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		if err := conn.QueryRow(ctx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.organizations WHERE name = $1", schema),
			"PT Duplicate Attempt").Scan(&duplicateOrgs); err != nil {
			return err
		}
		if err := conn.QueryRow(ctx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.users WHERE LOWER(email) = LOWER($1)", schema),
			"owner@example.com").Scan(&duplicateUsers); err != nil {
			return err
		}
		return conn.QueryRow(ctx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.organizations WHERE name <> 'PT Arcon Penta Persada'", schema)).Scan(&orgCount)
	}); err != nil {
		t.Fatalf("inspect duplicate attempt artifacts: %v", err)
	}
	if duplicateOrgs != 0 || duplicateUsers != 1 || orgCount != 1 {
		t.Errorf("after duplicate attempt orgs=%d duplicateOrgs=%d users=%d; want 0, 1, 0",
			orgCount, duplicateOrgs, duplicateUsers)
	}

	retried, err := database.CreateOrganizationWithKey(ctx, onboardingTestInput(
		secondKey.Key, "PT Duplicate Retried", "Jl. Retry 1", "IDR", "retry@example.com"))
	if err != nil {
		t.Fatalf("retry with preserved key: %v", err)
	}
	if retried.Organization.ID == first.Organization.ID {
		t.Error("retried organization reused the first organization id")
	}
	listed, err = database.ListOrgCreationKeys(ctx)
	if err != nil {
		t.Fatalf("list after retry: %v", err)
	}
	summary = findOrganizationCreationKey(t, listed, secondKey.ID)
	if summary.Status != "redeemed" || summary.RedeemedOrgID != retried.Organization.ID ||
		summary.RedeemedOrgName != "PT Duplicate Retried" {
		t.Errorf("key summary after retry = %+v; want redeemed by retried organization", summary)
	}
}

func TestOrgCreationKeyConcurrentRedemption(t *testing.T) {
	handle := openTestDatabase(t, "vera_test_org_creation_key_race")
	database := handle.Store
	ctx := context.Background()
	schema := database.configSchema()

	key, err := database.MintOrgCreationKey(ctx, "Race", DefaultOrgCreationKeyTTL)
	if err != nil {
		t.Fatalf("mint race key: %v", err)
	}
	inputs := []CreateOrgWithKeyInput{
		onboardingTestInput(key.Key, "PT Race Alpha", "Jl. Race 1", "IDR", "race-alpha@example.com"),
		onboardingTestInput(key.Key, "PT Race Beta", "Jl. Race 2", "IDR", "race-beta@example.com"),
	}
	type outcome struct {
		created CreatedOrganization
		err     error
	}
	outcomes := make([]outcome, len(inputs))
	start := make(chan struct{})
	var wait sync.WaitGroup
	wait.Add(len(inputs))
	for index := range inputs {
		go func(index int) {
			defer wait.Done()
			<-start
			created, err := database.CreateOrganizationWithKey(ctx, inputs[index])
			outcomes[index] = outcome{created: created, err: err}
		}(index)
	}
	close(start)
	wait.Wait()

	successes := 0
	winnerIndex := -1
	for index, item := range outcomes {
		switch {
		case item.err == nil:
			successes++
			winnerIndex = index
		case errors.Is(item.err, ErrOrgCreationKeyUsed):
		default:
			t.Errorf("race loser %d error = %v; want ErrOrgCreationKeyUsed", index, item.err)
		}
	}
	if successes != 1 {
		t.Fatalf("concurrent redemptions succeeded %d times; want exactly 1", successes)
	}

	winner := outcomes[winnerIndex].created
	loserIndex := 1 - winnerIndex
	loserEmail := inputs[loserIndex].AdminEmail
	loserName := inputs[loserIndex].CompanyName

	listed, err := database.ListOrgCreationKeys(ctx)
	if err != nil {
		t.Fatalf("list after race: %v", err)
	}
	summary := findOrganizationCreationKey(t, listed, key.ID)
	if summary.Status != "redeemed" || summary.RedeemedOrgID != winner.Organization.ID ||
		summary.RedeemedOrgName != winner.Organization.Name {
		t.Errorf("race key summary = %+v; want redeemed by winner %s", summary, winner.Organization.ID)
	}

	var winnerUsers, loserUsers, loserOrgs, createdOrgs int
	if err := database.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		if err := conn.QueryRow(ctx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.users WHERE LOWER(email) = LOWER($1)", schema),
			inputs[winnerIndex].AdminEmail).Scan(&winnerUsers); err != nil {
			return err
		}
		if err := conn.QueryRow(ctx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.users WHERE LOWER(email) = LOWER($1)", schema),
			loserEmail).Scan(&loserUsers); err != nil {
			return err
		}
		if err := conn.QueryRow(ctx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.organizations WHERE name = $1", schema),
			loserName).Scan(&loserOrgs); err != nil {
			return err
		}
		return conn.QueryRow(ctx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.organizations WHERE name <> 'PT Arcon Penta Persada'", schema)).Scan(&createdOrgs)
	}); err != nil {
		t.Fatalf("inspect race outcome: %v", err)
	}
	if winnerUsers != 1 || loserUsers != 0 || loserOrgs != 0 || createdOrgs != 1 {
		t.Errorf("race artifacts winnerUsers=%d loserUsers=%d loserOrgs=%d createdOrgs=%d; want 1, 0, 0, 1",
			winnerUsers, loserUsers, loserOrgs, createdOrgs)
	}
}

func TestOrganizationOnboardingIsolationUnderRLS(t *testing.T) {
	handle := openTestDatabase(t, "vera_test_onboarding_isolation")
	database := handle.Store
	baseCtx := context.Background()
	schema := database.configSchema()

	keyA, err := database.MintOrgCreationKey(baseCtx, "Org A", DefaultOrgCreationKeyTTL)
	if err != nil {
		t.Fatalf("mint key A: %v", err)
	}
	keyB, err := database.MintOrgCreationKey(baseCtx, "Org B", DefaultOrgCreationKeyTTL)
	if err != nil {
		t.Fatalf("mint key B: %v", err)
	}
	logoA := []byte("\x89PNG\r\n\x1a\nalpha-logo")
	logoB := []byte("\xff\xd8\xff\xe0beta-logo")
	inputA := onboardingTestInput(
		keyA.Key, "PT Onboarding Alpha", "Jl. Alpha 1", "USD", "alpha.onboarding@example.com")
	inputA.LogoBytes = logoA
	inputA.LogoMime = "image/png"
	inputB := onboardingTestInput(
		keyB.Key, "PT Onboarding Beta", "Jl. Beta 2", "EUR", "beta.onboarding@example.com")
	inputB.LogoBytes = logoB
	inputB.LogoMime = "image/jpeg"
	createdA, err := database.CreateOrganizationWithKey(baseCtx, inputA)
	if err != nil {
		t.Fatalf("create organization A: %v", err)
	}
	createdB, err := database.CreateOrganizationWithKey(baseCtx, inputB)
	if err != nil {
		t.Fatalf("create organization B: %v", err)
	}
	if createdA.Organization.ID == createdB.Organization.ID {
		t.Fatal("two onboarded organizations share one id")
	}
	ctxA := ContextWithOrg(baseCtx, createdA.Organization.ID)
	ctxB := ContextWithOrg(baseCtx, createdB.Organization.ID)

	profileA, err := database.GetCompanyProfile(ctxA)
	if err != nil {
		t.Fatalf("get profile A: %v", err)
	}
	profileB, err := database.GetCompanyProfile(ctxB)
	if err != nil {
		t.Fatalf("get profile B: %v", err)
	}
	if profileA.LegalName != "PT Onboarding Alpha" || profileA.Address != "Jl. Alpha 1" ||
		profileA.Currency != "USD" || !profileA.HasLogo || profileA.LogoMime != "image/png" ||
		!bytes.Equal(profileA.LogoBytes, logoA) {
		t.Errorf("profile A = %+v; want alpha identity, USD, and alpha logo", profileA)
	}
	if profileB.LegalName != "PT Onboarding Beta" || profileB.Address != "Jl. Beta 2" ||
		profileB.Currency != "EUR" || !profileB.HasLogo || profileB.LogoMime != "image/jpeg" ||
		!bytes.Equal(profileB.LogoBytes, logoB) {
		t.Errorf("profile B = %+v; want beta identity, EUR, and beta logo", profileB)
	}
	if bytes.Equal(profileA.LogoBytes, profileB.LogoBytes) {
		t.Error("two organizations expose the same logo bytes")
	}

	unitsA, err := database.GetCompanyUnits(ctxA)
	if err != nil {
		t.Fatalf("get units A: %v", err)
	}
	assertDefaultOrganizationUnits(t, unitsA)
	unitsB, err := database.GetCompanyUnits(ctxB)
	if err != nil {
		t.Fatalf("get units B: %v", err)
	}
	assertDefaultOrganizationUnits(t, unitsB)

	extendedUnits := append([]CompanyUnit{}, unitsA...)
	extendedUnits = append(extendedUnits, CompanyUnit{Value: "AlphaUnit", Label: "Alpha Unit", SortOrder: 15})
	updatedUnits, err := database.UpdateCompanyUnits(ctxA, extendedUnits, "Lot")
	if err != nil {
		t.Fatalf("update units A: %v", err)
	}
	if len(updatedUnits) != 15 || updatedUnits[14].Value != "AlphaUnit" {
		t.Errorf("updated units A = %+v; want 15 units ending in AlphaUnit", updatedUnits)
	}
	unitsB, err = database.GetCompanyUnits(ctxB)
	if err != nil {
		t.Fatalf("reload units B: %v", err)
	}
	assertDefaultOrganizationUnits(t, unitsB)

	firstSeqA, _, err := database.NextQuoteSequence(ctxA, 1, 27)
	if err != nil {
		t.Fatalf("next quote sequence A first: %v", err)
	}
	secondSeqA, _, err := database.NextQuoteSequence(ctxA, 1, 27)
	if err != nil {
		t.Fatalf("next quote sequence A second: %v", err)
	}
	firstSeqB, _, err := database.NextQuoteSequence(ctxB, 1, 27)
	if err != nil {
		t.Fatalf("next quote sequence B first: %v", err)
	}
	if firstSeqA != 1 || secondSeqA != 2 || firstSeqB != 1 {
		t.Errorf("quote sequences A=%d,%d B=%d; want 1,2 and 1", firstSeqA, secondSeqA, firstSeqB)
	}
	peekA, _, err := database.PeekQuoteSequence(ctxA, 1, 27)
	if err != nil {
		t.Fatalf("peek quote sequence A: %v", err)
	}
	peekB, _, err := database.PeekQuoteSequence(ctxB, 1, 27)
	if err != nil {
		t.Fatalf("peek quote sequence B: %v", err)
	}
	if peekA != 3 || peekB != 2 {
		t.Errorf("quote sequence peeks A=%d B=%d; want 3 and 2", peekA, peekB)
	}

	clientA, err := database.CreateClient(ctxA, 10, "PT Alpha Customer", "Alpha Road")
	if err != nil {
		t.Fatalf("create client A: %v", err)
	}
	clientB, err := database.CreateClient(ctxB, 10, "PT Beta Customer", "Beta Road")
	if err != nil {
		t.Fatalf("create client B: %v", err)
	}
	clientsA, err := database.ListClients(ctxA)
	if err != nil {
		t.Fatalf("list clients A: %v", err)
	}
	clientsB, err := database.ListClients(ctxB)
	if err != nil {
		t.Fatalf("list clients B: %v", err)
	}
	if len(clientsA) != 1 || clientsA[0].ID != clientA.ID || clientsA[0].Name != "PT Alpha Customer" {
		t.Errorf("clients A = %+v; want only alpha client", clientsA)
	}
	if len(clientsB) != 1 || clientsB[0].ID != clientB.ID || clientsB[0].Name != "PT Beta Customer" {
		t.Errorf("clients B = %+v; want only beta client", clientsB)
	}
	if _, err := database.GetClientByID(ctxA, clientB.ID); err == nil {
		t.Error("organization A read organization B customer by id")
	}
	if _, err := database.GetClientByID(ctxB, clientA.ID); err == nil {
		t.Error("organization B read organization A customer by id")
	}

	if _, err := database.CreateUser(ctxA, "alpha.extra@example.com", "Alpha Extra", "hash-extra", "staff"); err != nil {
		t.Fatalf("create extra user A: %v", err)
	}
	usersA, err := database.ListUsers(ctxA)
	if err != nil {
		t.Fatalf("list users A: %v", err)
	}
	usersB, err := database.ListUsers(ctxB)
	if err != nil {
		t.Fatalf("list users B: %v", err)
	}
	if len(usersA) != 2 {
		t.Errorf("users A = %d; want 2", len(usersA))
	}
	for _, user := range usersA {
		if user.OrgID != createdA.Organization.ID {
			t.Errorf("org A listed user %d from org %s", user.ID, user.OrgID)
		}
	}
	if len(usersB) != 1 || usersB[0].ID != createdB.User.ID || usersB[0].OrgID != createdB.Organization.ID {
		t.Errorf("users B = %+v; want only beta admin", usersB)
	}
	if _, err := database.GetUserByEmail(ctxA, "beta.onboarding@example.com"); err == nil {
		t.Error("organization A read organization B user by email")
	}
	if _, err := database.GetUserByID(ctxA, createdB.User.ID); err == nil {
		t.Error("organization A read organization B user by id")
	}
	if _, err := database.GetUserByEmail(ctxB, "alpha.onboarding@example.com"); err == nil {
		t.Error("organization B read organization A user by email")
	}

	appConn, err := pgx.Connect(baseCtx, handle.AppDSN)
	if err != nil {
		t.Fatalf("connect as runtime app role: %v", err)
	}
	defer func() { _ = appConn.Close(baseCtx) }()
	quotedSchema := quoteIdentifier(handle.Schema)
	for _, check := range []struct {
		orgID string
		other string
	}{
		{createdA.Organization.ID, createdB.Organization.ID},
		{createdB.Organization.ID, createdA.Organization.ID},
	} {
		if _, err := appConn.Exec(baseCtx, "SELECT set_config('app.org_id', $1, false)", check.orgID); err != nil {
			t.Fatalf("set app.org_id to %s: %v", check.orgID, err)
		}
		for _, table := range []string{"company_profile", "company_uom", "users", "customers", "sequence_counters"} {
			var total, foreign int
			if err := appConn.QueryRow(baseCtx, fmt.Sprintf(
				"SELECT COUNT(*), COUNT(*) FILTER (WHERE org_id <> $1) FROM %s.%s",
				quotedSchema, table), check.orgID).Scan(&total, &foreign); err != nil {
				t.Fatalf("count %s under org %s: %v", table, check.orgID, err)
			}
			if total == 0 {
				t.Errorf("org %s sees 0 rows in %s; want own rows", check.orgID, table)
			}
			if foreign != 0 {
				t.Errorf("org %s sees %d foreign rows in %s; want 0", check.orgID, foreign, table)
			}
			var otherRows int
			if err := appConn.QueryRow(baseCtx, fmt.Sprintf(
				"SELECT COUNT(*) FROM %s.%s WHERE org_id = $1",
				quotedSchema, table), check.other).Scan(&otherRows); err != nil {
				t.Fatalf("count other org rows in %s: %v", table, err)
			}
			if otherRows != 0 {
				t.Errorf("org %s sees %d rows of foreign org %s in %s; want 0",
					check.orgID, otherRows, check.other, table)
			}
		}
	}

	var profileOrgs int
	if err := database.withOwnerConn(baseCtx, func(conn *pgx.Conn) error {
		return conn.QueryRow(baseCtx, fmt.Sprintf(
			"SELECT COUNT(*) FROM %s.company_profile WHERE org_id IN ($1, $2)",
			schema), createdA.Organization.ID, createdB.Organization.ID).Scan(&profileOrgs)
	}); err != nil {
		t.Fatalf("owner count company profiles: %v", err)
	}
	if profileOrgs != 2 {
		t.Errorf("owner sees %d onboarded company profiles; want 2", profileOrgs)
	}
}

func TestOrgCreationKeyRuntimeRoleHasNoPrivileges(t *testing.T) {
	handle := openTestDatabase(t, "vera_test_org_creation_key_runtime_denied")
	baseCtx := context.Background()
	conn, err := pgx.Connect(baseCtx, handle.AppDSN)
	if err != nil {
		t.Fatalf("connect as runtime role: %v", err)
	}
	defer func() { _ = conn.Close(baseCtx) }()
	var currentUser string
	if err := conn.QueryRow(baseCtx, "SELECT current_user").Scan(&currentUser); err != nil {
		t.Fatalf("read runtime current_user: %v", err)
	}
	if currentUser != testdb.AppRole {
		t.Fatalf("current_user = %q; want %q", currentUser, testdb.AppRole)
	}
	qualified := quoteIdentifier(handle.Schema) + ".org_creation_keys"
	for _, privilege := range []string{"SELECT", "INSERT", "UPDATE", "DELETE"} {
		var allowed bool
		if err := conn.QueryRow(baseCtx, `
			SELECT has_table_privilege(current_user::text, $1::text, $2::text)`,
			qualified, privilege).Scan(&allowed); err != nil {
			t.Fatalf("check %s privilege on org_creation_keys: %v", privilege, err)
		}
		if allowed {
			t.Errorf("runtime role has %s privilege on org_creation_keys; want none", privilege)
		}
	}
	var count int
	err = conn.QueryRow(baseCtx, "SELECT COUNT(*) FROM "+qualified).Scan(&count)
	if !isSQLState(t, err, "42501") {
		t.Errorf("org_creation_keys select error = %v; want SQLSTATE 42501", err)
	}
	_, err = conn.Exec(baseCtx, "UPDATE "+qualified+" SET label = 'Tampered'")
	if !isSQLState(t, err, "42501") {
		t.Errorf("org_creation_keys update error = %v; want SQLSTATE 42501", err)
	}
	_, err = conn.Exec(baseCtx, "DELETE FROM "+qualified)
	if !isSQLState(t, err, "42501") {
		t.Errorf("org_creation_keys delete error = %v; want SQLSTATE 42501", err)
	}
	_, err = conn.Exec(baseCtx, fmt.Sprintf(
		"INSERT INTO %s (key_hash, key_prefix, expires_at) VALUES ('hash', 'vck_', NOW())",
		qualified))
	if !isSQLState(t, err, "42501") {
		t.Errorf("org_creation_keys insert error = %v; want SQLSTATE 42501", err)
	}
}

func TestMigration064IsIdempotent(t *testing.T) {
	handle := openTestDatabase(t, "vera_test_migration_064_idempotent")
	database := handle.Store
	ctx := context.Background()
	migrations, err := loadMigrations(handle.Schema)
	if err != nil {
		t.Fatalf("load migrations: %v", err)
	}
	var statement string
	for _, migration := range migrations {
		if migration.version == 64 {
			statement = migration.sql
		}
	}
	if statement == "" {
		t.Fatal("migration 064 is missing")
	}

	minted, err := database.MintOrgCreationKey(ctx, "Idempotent", DefaultOrgCreationKeyTTL)
	if err != nil {
		t.Fatalf("mint key before replay: %v", err)
	}
	if err := database.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		if _, err := conn.Exec(ctx, statement); err != nil {
			return err
		}
		_, err := conn.Exec(ctx, statement)
		return err
	}); err != nil {
		t.Fatalf("replay migration 064: %v", err)
	}

	expectedColumns := map[string]bool{
		"id": true, "key_hash": true, "key_prefix": true, "label": true,
		"created_at": true, "expires_at": true, "redeemed_at": true,
		"redeemed_org_id": true, "revoked_at": true,
	}
	if err := database.withOwnerConn(ctx, func(conn *pgx.Conn) error {
		rows, err := conn.Query(ctx, `
			SELECT column_name
			FROM information_schema.columns
			WHERE table_schema = $1 AND table_name = 'org_creation_keys'`, handle.Schema)
		if err != nil {
			return err
		}
		defer rows.Close()
		found := map[string]bool{}
		for rows.Next() {
			var name string
			if err := rows.Scan(&name); err != nil {
				return err
			}
			found[name] = true
		}
		if err := rows.Err(); err != nil {
			return err
		}
		for name := range expectedColumns {
			if !found[name] {
				t.Errorf("org_creation_keys missing column %s", name)
			}
		}
		if len(found) != len(expectedColumns) {
			t.Errorf("org_creation_keys has %d columns; want %d", len(found), len(expectedColumns))
		}
		var indexDef string
		if err := conn.QueryRow(ctx, `
			SELECT indexdef FROM pg_indexes
			WHERE schemaname = $1 AND tablename = 'org_creation_keys'
			  AND indexname = 'org_creation_keys_active_idx'`,
			handle.Schema).Scan(&indexDef); err != nil {
			return err
		}
		if !strings.Contains(indexDef, "expires_at") || !strings.Contains(indexDef, "WHERE") {
			t.Errorf("active key index definition = %q; want partial index on expires_at", indexDef)
		}
		return nil
	}); err != nil {
		t.Fatalf("inspect replayed migration 064 schema: %v", err)
	}

	listed, err := database.ListOrgCreationKeys(ctx)
	if err != nil {
		t.Fatalf("list after replay: %v", err)
	}
	summary := findOrganizationCreationKey(t, listed, minted.ID)
	if summary.KeyPrefix != minted.KeyPrefix || summary.Label != "Idempotent" || summary.Status != "active" {
		t.Errorf("key summary after replay = %+v; want preserved active key", summary)
	}
}
