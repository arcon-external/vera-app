package backend

import (
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/wailsapp/wails/v2/pkg/runtime"

	"vera-app/backend/apiclient"
)

func TestExportCompanyDataWritesServerBytes(t *testing.T) {
	t.Setenv("VERA_NO_KEYRING", "1")
	payload := []byte("fake-zip-bytes")
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/admin/company/export" {
			t.Errorf("path = %s; want /v1/admin/company/export", request.URL.Path)
		}
		writer.Header().Set("Content-Disposition", `attachment; filename="vera-company-test.zip"`)
		_, _ = writer.Write(payload)
	}))
	t.Cleanup(server.Close)

	previous := apiClient
	ConfigureAPI(apiclient.New(server.URL, SessionToken))
	t.Cleanup(func() { apiClient = previous })
	if err := SetSessionToken("test-token"); err != nil {
		t.Fatalf("set test session: %v", err)
	}
	t.Cleanup(func() { _ = ClearSessionToken() })

	target := filepath.Join(t.TempDir(), "saved.zip")
	previousDialog := saveFileDialog
	var sawFilename string
	var sawFilters []runtime.FileFilter
	saveFileDialog = func(_ context.Context, options runtime.SaveDialogOptions) (string, error) {
		sawFilename = options.DefaultFilename
		sawFilters = options.Filters
		return target, nil
	}
	t.Cleanup(func() { saveFileDialog = previousDialog })

	written, err := NewAdminAPI().ExportCompanyData()
	if err != nil {
		t.Fatalf("ExportCompanyData failed: %v", err)
	}
	if written != target {
		t.Errorf("written path = %q; want %q", written, target)
	}
	if sawFilename != "vera-company-test.zip" {
		t.Errorf("default filename = %q; want vera-company-test.zip", sawFilename)
	}
	if len(sawFilters) != 1 || sawFilters[0].Pattern != "*.zip" {
		t.Errorf("filters = %+v; want *.zip", sawFilters)
	}
	content, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("read written file: %v", err)
	}
	if string(content) != string(payload) {
		t.Error("written bytes differ from server bytes")
	}
	if info, err := os.Stat(target); err != nil || info.Mode().Perm() != 0o600 {
		t.Errorf("file mode = %v; want 0600", info.Mode())
	}
}
