package backend

import (
	"os"
	"path/filepath"
	"testing"

	"vera-app/backend/apiclient"
)

func TestConfigureEnvironmentNormalizesValues(t *testing.T) {
	t.Cleanup(func() { ConfigureEnvironment("production") })

	for _, tc := range []struct {
		input string
		want  string
	}{
		{"production", "production"},
		{"staging", "staging"},
		{" Staging ", "staging"},
		{"dev", "dev"},
		{"development", "dev"},
		{"", "production"},
		{"unknown", "production"},
	} {
		ConfigureEnvironment(tc.input)
		if got := (&AuthAPI{}).Environment(); got != tc.want {
			t.Errorf("ConfigureEnvironment(%q).Environment() = %q; want %q", tc.input, got, tc.want)
		}
	}
}

func TestStagingRecoveryDirectoryIsIsolatedFromProduction(t *testing.T) {
	t.Cleanup(func() { ConfigureEnvironment("production") })
	configHome := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", configHome)

	previous := apiClient
	apiClient = apiclient.New("https://vera-api-staging-1234567890.asia-southeast1.run.app", nil)
	t.Cleanup(func() { apiClient = previous })

	ConfigureEnvironment("production")
	productionRecovery := NewRecoveryAPI()
	productionDir, err := productionRecovery.recoveryDir()
	if err != nil {
		t.Fatalf("production recoveryDir: %v", err)
	}
	wantProduction := filepath.Join(configHome, "vera", "recovery")
	if productionDir != wantProduction {
		t.Fatalf("production recoveryDir = %q; want %q", productionDir, wantProduction)
	}
	const productionPayload = `{"version":1,"savedAt":"2026-01-01T00:00:00Z","draft":{"items":[],"details":{},"customerId":2}}`
	if err := productionRecovery.SaveRecovery(7, productionPayload); err != nil {
		t.Fatalf("save production recovery: %v", err)
	}

	ConfigureEnvironment("staging")
	stagingRecovery := NewRecoveryAPI()
	stagingDir, err := stagingRecovery.recoveryDir()
	if err != nil {
		t.Fatalf("staging recoveryDir: %v", err)
	}
	wantStaging := filepath.Join(configHome, "vera-staging", "recovery")
	if stagingDir != wantStaging {
		t.Fatalf("staging recoveryDir = %q; want %q", stagingDir, wantStaging)
	}
	if stagingDir == productionDir {
		t.Fatal("staging shares the production recovery directory")
	}
	const stagingPayload = `{"version":1,"savedAt":"2026-01-02T00:00:00Z","draft":{"items":[],"details":{},"customerId":3}}`
	if err := stagingRecovery.SaveRecovery(7, stagingPayload); err != nil {
		t.Fatalf("save staging recovery: %v", err)
	}
	if err := stagingRecovery.ClearRecovery(7); err != nil {
		t.Fatalf("clear staging recovery: %v", err)
	}

	ConfigureEnvironment("production")
	restored, err := productionRecovery.LoadRecovery(7)
	if err != nil {
		t.Fatalf("load production recovery: %v", err)
	}
	if restored != productionPayload {
		t.Fatalf("production recovery after staging clear = %q; want the production draft intact", restored)
	}
	entries, err := os.ReadDir(stagingDir)
	if err != nil {
		t.Fatalf("read staging recovery dir: %v", err)
	}
	if len(entries) != 0 {
		t.Fatalf("staging recovery dir still holds %d entries after clear", len(entries))
	}
}

func TestStagingCheckForUpdatesDoesNotCheckProduction(t *testing.T) {
	t.Cleanup(func() { ConfigureEnvironment("production") })
	previous := apiClient
	apiClient = nil
	t.Cleanup(func() { apiClient = previous })

	ConfigureEnvironment("staging")
	info, err := (&UpdateAPI{}).CheckForUpdates()
	if err != nil {
		t.Fatalf("staging CheckForUpdates returned error: %v", err)
	}
	if info.UpdateAvailable || info.Required || info.Latest != "" {
		t.Fatalf("staging CheckForUpdates = %+v; want no update prompt", info)
	}
	if info.Current != AppVersion {
		t.Fatalf("staging CheckForUpdates Current = %q; want %q", info.Current, AppVersion)
	}
}
