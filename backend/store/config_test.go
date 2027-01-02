package store

import (
	"strings"
	"testing"
)

func TestLoadConfigUsesDSNAndDefaultSchema(t *testing.T) {
	config, err := LoadConfig(func(key string) string {
		if key == "VERA_POSTGRES_DSN" {
			return "postgres://vera:secret@example.test:5432/quotes?sslmode=require"
		}
		return ""
	})
	if err != nil {
		t.Fatalf("LoadConfig failed: %v", err)
	}
	if config.DSN == "" {
		t.Fatal("DSN is empty")
	}
	if config.Schema != "vera" {
		t.Errorf("schema = %q; want vera", config.Schema)
	}
	if config.RedactedDSN() == config.DSN || config.RedactedDSN() == "" {
		t.Errorf("RedactedDSN = %q; expected a redacted non-empty DSN", config.RedactedDSN())
	}
	if config.RedactedDSN() == "" || containsSecret(config.RedactedDSN(), "secret") {
		t.Errorf("RedactedDSN leaks password: %q", config.RedactedDSN())
	}
}

func TestLoadConfigBuildsDSNFromPGEnvironment(t *testing.T) {
	values := map[string]string{
		"PGHOST":     "localhost",
		"PGPORT":     "5432",
		"PGDATABASE": "quotes",
		"PGUSER":     "vera",
		"PGPASSWORD": "secret",
		"PGSSLMODE":  "disable",
	}
	config, err := LoadConfig(func(key string) string { return values[key] })
	if err != nil {
		t.Fatalf("LoadConfig failed: %v", err)
	}
	if config.DSN == "" || containsSecret(config.DSN, "secret") == false {
		t.Error("fallback DSN did not include the configured password")
	}
	if config.RedactedDSN() == config.DSN || containsSecret(config.RedactedDSN(), "secret") {
		t.Errorf("RedactedDSN leaks fallback password: %q", config.RedactedDSN())
	}
}

func TestLoadConfigRequiresConnectionSettings(t *testing.T) {
	_, err := LoadConfig(func(string) string { return "" })
	if err == nil {
		t.Fatal("expected missing Postgres configuration error")
	}
}

func TestLoadConfigRejectsUnsafeSchema(t *testing.T) {
	_, err := LoadConfig(func(key string) string {
		if key == "VERA_POSTGRES_DSN" {
			return "postgres://localhost/quotes"
		}
		if key == "VERA_POSTGRES_SCHEMA" {
			return "vera;drop table quotations"
		}
		return ""
	})
	if err == nil {
		t.Fatal("expected unsafe schema error")
	}
}

func TestLoadConfigParsesStrictPOAllocations(t *testing.T) {
	for _, testCase := range []struct {
		value string
		want  bool
	}{
		{"", false},
		{"false", false},
		{"0", false},
		{"true", true},
		{"1", true},
		{"TRUE", true},
		{" True ", true},
	} {
		t.Run("value="+testCase.value, func(t *testing.T) {
			config, err := LoadConfig(func(key string) string {
				switch key {
				case "VERA_POSTGRES_DSN":
					return "postgres://vera:secret@example.test:5432/quotes?sslmode=require"
				case "VERA_PO_ALLOCATIONS_STRICT":
					return testCase.value
				}
				return ""
			})
			if err != nil {
				t.Fatalf("LoadConfig failed for %q: %v", testCase.value, err)
			}
			if config.StrictPOAllocations != testCase.want {
				t.Errorf("StrictPOAllocations = %v for %q; want %v",
					config.StrictPOAllocations, testCase.value, testCase.want)
			}
		})
	}
}

func TestLoadConfigRefusesAnUnknownStrictPOAllocationsValue(t *testing.T) {
	_, err := LoadConfig(func(key string) string {
		switch key {
		case "VERA_POSTGRES_DSN":
			return "postgres://localhost/quotes"
		case "VERA_PO_ALLOCATIONS_STRICT":
			return "yes"
		}
		return ""
	})
	if err == nil {
		t.Fatal("LoadConfig accepted an unknown VERA_PO_ALLOCATIONS_STRICT value")
	}
	if !strings.Contains(err.Error(), "VERA_PO_ALLOCATIONS_STRICT") {
		t.Errorf("error = %q; want it to name the variable", err)
	}
	if !strings.Contains(err.Error(), `"yes"`) {
		t.Errorf("error = %q; want it to name the refused value", err)
	}
}

func TestLoadConfigReadsAppRoleAndAppDSN(t *testing.T) {
	appDSN := "postgres://vera_app:appsecret@example.test:5432/quotes?sslmode=require"
	config, err := LoadConfig(func(key string) string {
		switch key {
		case "VERA_POSTGRES_DSN":
			return "postgres://vera:secret@example.test:5432/quotes?sslmode=require"
		case "VERA_POSTGRES_APP_DSN":
			return "  " + appDSN + "  "
		case "VERA_POSTGRES_APP_ROLE":
			return "  vera_app  "
		}
		return ""
	})
	if err != nil {
		t.Fatalf("LoadConfig failed: %v", err)
	}
	if config.AppDSN != appDSN {
		t.Errorf("AppDSN = %q; want %q", config.AppDSN, appDSN)
	}
	if config.AppRole != "vera_app" {
		t.Errorf("AppRole = %q; want vera_app", config.AppRole)
	}
	if config.RedactedAppDSN() == config.AppDSN || config.RedactedAppDSN() == "" {
		t.Errorf("RedactedAppDSN = %q; expected a redacted non-empty DSN", config.RedactedAppDSN())
	}
	if containsSecret(config.RedactedAppDSN(), "appsecret") {
		t.Errorf("RedactedAppDSN leaks password: %q", config.RedactedAppDSN())
	}
	if !containsSecret(config.RedactedAppDSN(), "vera_app") {
		t.Errorf("RedactedAppDSN = %q; want it to keep the username", config.RedactedAppDSN())
	}
	if strings.Contains(config.RedactedAppDSN(), "@example.test:5432/quotes") == false {
		t.Errorf("RedactedAppDSN = %q; want it to keep host and database", config.RedactedAppDSN())
	}
}

func TestLoadConfigLeavesAppFieldsEmptyWhenUnset(t *testing.T) {
	config, err := LoadConfig(func(key string) string {
		if key == "VERA_POSTGRES_DSN" {
			return "postgres://vera:secret@example.test:5432/quotes?sslmode=require"
		}
		return ""
	})
	if err != nil {
		t.Fatalf("LoadConfig failed: %v", err)
	}
	if config.AppDSN != "" || config.AppRole != "" {
		t.Errorf("AppDSN = %q, AppRole = %q; want both empty", config.AppDSN, config.AppRole)
	}
	if config.RedactedAppDSN() != "" {
		t.Errorf("RedactedAppDSN = %q; want empty", config.RedactedAppDSN())
	}
}

func TestLoadConfigRejectsUnsafeAppRole(t *testing.T) {
	for _, role := range []string{
		"vera_app;drop table quotations",
		"Vera-App",
		`vera"app`,
		"vera app",
		"123role",
	} {
		t.Run("role="+role, func(t *testing.T) {
			_, err := LoadConfig(func(key string) string {
				switch key {
				case "VERA_POSTGRES_DSN":
					return "postgres://localhost/quotes"
				case "VERA_POSTGRES_APP_ROLE":
					return role
				}
				return ""
			})
			if err == nil {
				t.Fatalf("LoadConfig accepted unsafe app role %q", role)
			}
			if !strings.Contains(err.Error(), "VERA_POSTGRES_APP_ROLE") {
				t.Errorf("error = %q; want it to name the variable", err)
			}
		})
	}
}

func TestRedactedAppDSNHandlesInvalidURL(t *testing.T) {
	config := Config{AppDSN: "postgres://vera:secret@[::1"}
	if config.RedactedAppDSN() != "<invalid Postgres DSN>" {
		t.Errorf("RedactedAppDSN = %q; want <invalid Postgres DSN>", config.RedactedAppDSN())
	}
}

func containsSecret(value, secret string) bool {
	return len(secret) > 0 && len(value) >= len(secret) && strings.Contains(value, secret)
}
