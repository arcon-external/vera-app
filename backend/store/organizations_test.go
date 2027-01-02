package store

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestOrganizationsSeedExactlyOneMatchingProfile(t *testing.T) {
	if strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN")) == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	database := openTestSchema(t, "vera_test_orgs")
	ctx := testOrgCtx(t, database)

	profile, err := database.GetCompanyProfile(ctx)
	if err != nil {
		t.Fatalf("get company profile: %v", err)
	}

	org, err := database.DefaultOrganization(ctx)
	if err != nil {
		t.Fatalf("default organization: %v", err)
	}
	if org.ID == "" {
		t.Error("seeded organization has an empty ID")
	}
	if org.Name != profile.LegalName {
		t.Errorf("seeded organization name = %q; want profile legal name %q", org.Name, profile.LegalName)
	}

	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	var count int
	if err := pool.QueryRow(ctx, "SELECT COUNT(*) FROM "+database.configSchema()+".organizations").Scan(&count); err != nil {
		t.Fatalf("count organizations: %v", err)
	}
	if count != 1 {
		t.Errorf("organization count = %d; want exactly 1", count)
	}
}

func TestRequireOrgRefusesMissingContext(t *testing.T) {
	if strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN")) == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	database := openTestSchema(t, "vera_test_orgs_noctx")

	if _, err := database.RequireOrg(context.Background()); err == nil {
		t.Error("RequireOrg without organization context succeeded; want refusal")
	}
	if _, err := database.RequireOrg(ContextWithOrg(context.Background(), "  ")); err == nil {
		t.Error("RequireOrg with a blank organization ID succeeded; want refusal")
	}
}

func TestRequireOrgAcceptsSeededOrg(t *testing.T) {
	if strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN")) == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	ctx := context.Background()
	database := openTestSchema(t, "vera_test_orgs_ctx")

	seeded, err := database.DefaultOrganization(ctx)
	if err != nil {
		t.Fatalf("default organization: %v", err)
	}
	got, err := database.RequireOrg(ContextWithOrg(ctx, seeded.ID))
	if err != nil {
		t.Fatalf("RequireOrg with seeded org: %v", err)
	}
	if got.ID != seeded.ID || got.Name != seeded.Name {
		t.Errorf("RequireOrg = %+v; want %+v", got, seeded)
	}
	if _, err := database.RequireOrg(ContextWithOrg(ctx, "00000000-0000-0000-0000-000000000000")); err == nil {
		t.Error("RequireOrg with an unknown organization ID succeeded; want refusal")
	}
}

func TestRequireOrgRefusesSuspendedOrg(t *testing.T) {
	if strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN")) == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	ctx := context.Background()
	database := openTestSchema(t, "vera_test_orgs_susp")

	seeded, err := database.DefaultOrganization(ctx)
	if err != nil {
		t.Fatalf("default organization: %v", err)
	}
	pool, err := database.poolOrError()
	if err != nil {
		t.Fatalf("pool: %v", err)
	}
	if _, err := pool.Exec(ctx, "UPDATE "+database.configSchema()+".organizations SET suspended_at = NOW() WHERE id = $1", seeded.ID); err != nil {
		t.Fatalf("suspend organization: %v", err)
	}
	if _, err := database.RequireOrg(ContextWithOrg(ctx, seeded.ID)); err == nil {
		t.Error("RequireOrg with a suspended organization succeeded; want refusal")
	}
}

func TestOrganizationSeedFollowsProfileAndFallsBack(t *testing.T) {
	if strings.TrimSpace(os.Getenv("VERA_POSTGRES_TEST_DSN")) == "" {
		t.Skip("set VERA_POSTGRES_TEST_DSN to run Postgres integration tests")
	}
	ctx := context.Background()
	schema := "vera_test_orgs_seed"
	resetTestSchema(t, testDSN(t), schema)
	pool, err := pgxpool.New(ctx, testDSN(t))
	if err != nil {
		t.Fatalf("connect for organization seed test: %v", err)
	}
	defer pool.Close()
	quoted := quoteIdentifier(schema)
	if _, err := pool.Exec(ctx, "CREATE SCHEMA "+quoted); err != nil {
		t.Fatalf("create schema: %v", err)
	}

	migrations, err := loadMigrations(schema)
	if err != nil {
		t.Fatalf("loadMigrations: %v", err)
	}
	var seed string
	for _, migration := range migrations {
		if migration.version < 29 {
			if _, err := pool.Exec(ctx, migration.sql); err != nil {
				t.Fatalf("apply migration %d: %v", migration.version, err)
			}
		}
		if migration.version == 29 {
			seed = migration.sql
		}
	}
	if seed == "" {
		t.Fatal("migration 29 not found")
	}

	execSeed := func() {
		t.Helper()
		if _, err := pool.Exec(ctx, seed); err != nil {
			t.Fatalf("replay organization seed: %v", err)
		}
	}
	readOrgName := func() (string, int) {
		t.Helper()
		var name string
		var count int
		if err := pool.QueryRow(ctx, "SELECT COUNT(*), MIN(name) FROM "+quoted+".organizations").Scan(&count, &name); err != nil {
			t.Fatalf("read organizations: %v", err)
		}
		return name, count
	}

	execSeed()
	if _, count := readOrgName(); count != 1 {
		t.Fatalf("organization count after replay = %d; want 1", count)
	}

	if _, err := pool.Exec(ctx, "UPDATE "+quoted+".company_profile SET legal_name = $1 WHERE id = 1", "Custom Tenant Co"); err != nil {
		t.Fatalf("customize profile: %v", err)
	}
	if _, err := pool.Exec(ctx, "DELETE FROM "+quoted+".organizations"); err != nil {
		t.Fatalf("clear organizations: %v", err)
	}
	execSeed()
	if name, count := readOrgName(); count != 1 || name != "Custom Tenant Co" {
		t.Errorf("reseeded organization = %q (count %d); want %q (count 1)", name, count, "Custom Tenant Co")
	}

	if _, err := pool.Exec(ctx, "DELETE FROM "+quoted+".organizations"); err != nil {
		t.Fatalf("clear organizations: %v", err)
	}
	if _, err := pool.Exec(ctx, "DELETE FROM "+quoted+".company_profile"); err != nil {
		t.Fatalf("clear profile: %v", err)
	}
	execSeed()
	if name, count := readOrgName(); count != 1 || name != "PT Arcon Penta Persada" {
		t.Errorf("fallback organization = %q (count %d); want %q (count 1)", name, count, "PT Arcon Penta Persada")
	}
}
