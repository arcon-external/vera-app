package main

import (
	"bytes"
	"strings"
	"testing"
)

func TestRunStagingFlagRequiresStagingEnvironment(t *testing.T) {
	t.Setenv("VERA_ENV", "production")
	t.Setenv("VERA_POSTGRES_DSN", "postgres://vera:fake-password@ep-cool-branch-123.ap-southeast-1.aws.neon.tech/neondb?sslmode=require")
	t.Setenv("VERA_POSTGRES_SCHEMA", "vera")
	var stdout, stderr bytes.Buffer
	code := run([]string{"--staging", "--target", "neondb"}, &stdout, &stderr)
	if code == 0 {
		t.Fatalf("run --staging without VERA_ENV=staging succeeded; stderr=%s", stderr.String())
	}
	if !strings.Contains(stderr.String(), "VERA_ENV=staging") {
		t.Fatalf("stderr = %q; want a VERA_ENV=staging refusal", stderr.String())
	}
}

func TestRunWithoutStagingFlagKeepsLocalOnlyRefusal(t *testing.T) {
	t.Setenv("VERA_ENV", "staging")
	t.Setenv("VERA_POSTGRES_DSN", "postgres://vera:fake-password@ep-cool-branch-123.ap-southeast-1.aws.neon.tech/neondb?sslmode=require")
	t.Setenv("VERA_POSTGRES_SCHEMA", "vera")
	var stdout, stderr bytes.Buffer
	code := run([]string{"--target", "neondb"}, &stdout, &stderr)
	if code == 0 {
		t.Fatalf("run without --staging seeded a remote target; stderr=%s", stderr.String())
	}
	if !strings.Contains(stderr.String(), "not local") {
		t.Fatalf("stderr = %q; want the existing local-only refusal", stderr.String())
	}
	if strings.Contains(stderr.String(), "fake-password") {
		t.Fatalf("stderr leaked the DSN password: %q", stderr.String())
	}
}

func TestRunStagingFlagRefusesProductionLookingTarget(t *testing.T) {
	t.Setenv("VERA_ENV", "staging")
	t.Setenv("VERA_POSTGRES_DSN", "postgres://vera:fake-password@ep-prod-123.ap-southeast-1.aws.neon.tech/neondb?sslmode=require")
	t.Setenv("VERA_POSTGRES_SCHEMA", "vera")
	var stdout, stderr bytes.Buffer
	code := run([]string{"--staging", "--target", "neondb"}, &stdout, &stderr)
	if code == 0 {
		t.Fatalf("run --staging seeded a production-looking target; stderr=%s", stderr.String())
	}
	if !strings.Contains(stderr.String(), "production target") {
		t.Fatalf("stderr = %q; want a production target refusal", stderr.String())
	}
}
