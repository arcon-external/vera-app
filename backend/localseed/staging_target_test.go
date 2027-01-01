package localseed

import (
	"strings"
	"testing"

	"vera-app/backend/store"
)

func TestValidateStagingTargetAcceptsStagingBranchDSN(t *testing.T) {
	config := store.Config{
		DSN:    "postgres://vera:fake-password@ep-cool-branch-123456.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
		Schema: "vera",
	}
	target, err := ValidateStagingTarget(config, "neondb")
	if err != nil {
		t.Fatalf("staging branch target refused: %v", err)
	}
	if target.Database != "neondb" || target.Schema != "vera" {
		t.Fatalf("target = %+v; want neondb/vera", target)
	}
	if strings.Contains(target.String(), "fake-password") || strings.Contains(target.String(), "postgres://") {
		t.Fatalf("target string leaked credentials: %q", target.String())
	}
}

func TestValidateStagingTargetRequiresExplicitConfirmation(t *testing.T) {
	config := store.Config{
		DSN: "postgres://vera@ep-cool-branch-123456.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
	}
	if _, err := ValidateStagingTarget(config, ""); err == nil || !strings.Contains(err.Error(), "was not confirmed") {
		t.Fatalf("missing confirmation error = %v; want a refusal naming confirmation", err)
	}
	if _, err := ValidateStagingTarget(config, "other"); err == nil || !strings.Contains(err.Error(), "resolved database") {
		t.Fatalf("wrong confirmation error = %v; want a refusal naming the resolved database", err)
	}
}

func TestValidateStagingTargetRejectsProductionIndicators(t *testing.T) {
	for _, tc := range []struct {
		name string
		dsn  string
	}{
		{"api production host", "postgres://vera:fake-password@api.arconpentapersada.co.id/neondb"},
		{"run app production host", "postgres://vera:fake-password@vera-api-171860943410.asia-southeast1.run.app/neondb"},
		{"prod host token", "postgres://vera:fake-password@ep-prod-123.ap-southeast-1.aws.neon.tech/neondb"},
		{"production host token", "postgres://vera:fake-password@db.production.example.invalid/neondb"},
		{"company domain", "postgres://vera:fake-password@db.arconpentapersada.co.id/neondb"},
		{"production database", "postgres://vera:fake-password@ep-cool-branch-123.ap-southeast-1.aws.neon.tech/vera_production"},
		{"prod database", "postgres://vera:fake-password@ep-cool-branch-123.ap-southeast-1.aws.neon.tech/prod"},
		{"unparseable", "not-a-dsn"},
		{"missing database", "postgres://vera:fake-password@ep-cool-branch-123.ap-southeast-1.aws.neon.tech/"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := ValidateStagingTarget(store.Config{DSN: tc.dsn, Schema: "vera"}, "neondb")
			if err == nil {
				t.Fatal("production-looking staging target accepted")
			}
			if strings.Contains(err.Error(), "fake-password") || strings.Contains(err.Error(), "sslmode") {
				t.Fatalf("refusal leaked credential or query values: %v", err)
			}
		})
	}
}

func TestValidateTargetForEnvironmentRequiresStagingOptIn(t *testing.T) {
	remote := store.Config{
		DSN:    "postgres://vera:fake-password@ep-cool-branch-123.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
		Schema: "vera",
	}
	if _, err := ValidateTargetForEnvironment(remote, "neondb", "production", true); err == nil ||
		!strings.Contains(err.Error(), "VERA_ENV=staging") {
		t.Fatalf("--staging without VERA_ENV=staging error = %v; want a refusal naming VERA_ENV", err)
	}
	if _, err := ValidateTargetForEnvironment(remote, "neondb", "", true); err == nil {
		t.Fatal("--staging without VERA_ENV was accepted")
	}
	if _, err := ValidateTargetForEnvironment(remote, "neondb", "staging", false); err == nil ||
		!strings.Contains(err.Error(), "not local") {
		t.Fatalf("default local-only refusal changed: %v", err)
	}
	if _, err := ValidateTargetForEnvironment(remote, "neondb", "staging", true); err != nil {
		t.Fatalf("staging opt-in refused a staging target: %v", err)
	}
}
