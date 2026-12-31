package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/labstack/echo/v4"
)

func writeDump(t *testing.T, dir, name, content string, modTime time.Time) {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatalf("write dump: %v", err)
	}
	if err := os.Chtimes(path, modTime, modTime); err != nil {
		t.Fatalf("chtimes: %v", err)
	}
}

func TestDownloadLatestBackupStreamsNewestDump(t *testing.T) {
	server, _, token := adminTestSetup(t, "vera_api_backup_dl")

	dir := t.TempDir()
	older := time.Date(2024, 1, 1, 0, 0, 0, 0, time.UTC)
	newer := time.Date(2024, 2, 1, 0, 0, 0, 0, time.UTC)
	writeDump(t, dir, "vera-20240101-000000.dump", "older-dump-bytes", older)
	writeDump(t, dir, "vera-20240201-000000.dump", "newer-dump-bytes-longer", newer)
	server.SetBackupDir(dir)

	request := httptest.NewRequest(http.MethodGet, "/v1/admin/backup/latest", nil)
	request.Header.Set("Authorization", "Bearer "+token)
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("download = %d; want 200", recorder.Code)
	}
	body, err := io.ReadAll(recorder.Body)
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	if string(body) != "newer-dump-bytes-longer" {
		t.Errorf("downloaded %q; want the newest dump", firstBytes(body))
	}
	if disposition := recorder.Header().Get("Content-Disposition"); !strings.Contains(disposition, "vera-20240201-000000.dump") {
		t.Errorf("Content-Disposition = %q; want newest filename", disposition)
	}
}

func TestDownloadBackupRequiresAdmin(t *testing.T) {
	server, database, _ := adminTestSetup(t, "vera_api_backup_auth")
	seedStaff(t, database, "backup-staff@example.com", "staff-password")
	staffToken := doLogin(t, server, "backup-staff@example.com", "staff-password")

	if code, _ := doAdminRequest(t, server, staffToken, http.MethodGet, "/v1/admin/backup/latest", ""); code != http.StatusForbidden {
		t.Fatalf("staff download = %d; want 403", code)
	}
	if code, _ := doAdminRequest(t, server, "", http.MethodGet, "/v1/admin/backup/latest", ""); code != http.StatusUnauthorized {
		t.Fatalf("anonymous download = %d; want 401", code)
	}
}

func TestDownloadBackupEmptyDirIs404(t *testing.T) {
	server, _, token := adminTestSetup(t, "vera_api_backup_empty")
	server.SetBackupDir(t.TempDir())

	code, body := doAdminRequest(t, server, token, http.MethodGet, "/v1/admin/backup/latest", "")
	if code != http.StatusNotFound {
		t.Fatalf("empty backup dir = %d; want 404", code)
	}
	if message, _ := body["error"].(string); message == "" {
		t.Error("empty backup dir should explain that no backups are available")
	}
}

func firstBytes(body []byte) string {
	if len(body) > 24 {
		return string(body[:24]) + "…"
	}
	return string(body)
}

type fakeBackupSource struct {
	name string
	data []byte
	err  error
}

func (f *fakeBackupSource) latest(_ context.Context) (string, io.ReadCloser, int64, error) {
	if f.err != nil {
		return "", nil, 0, f.err
	}
	return f.name, io.NopCloser(bytes.NewReader(f.data)), int64(len(f.data)), nil
}

func TestDownloadBackupFromSourceStreamsBytes(t *testing.T) {
	server, _, token := adminTestSetup(t, "vera_api_backup_src")
	server.SetBackupSource(&fakeBackupSource{
		name: "vera-20240101-000000.dump",
		data: []byte("bucket-dump-bytes"),
	})

	request := httptest.NewRequest(http.MethodGet, "/v1/admin/backup/latest", nil)
	request.Header.Set("Authorization", "Bearer "+token)
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("download = %d; want 200", recorder.Code)
	}
	body, err := io.ReadAll(recorder.Body)
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	if string(body) != "bucket-dump-bytes" {
		t.Errorf("downloaded %q; want source bytes", firstBytes(body))
	}
	if disposition := recorder.Header().Get("Content-Disposition"); !strings.Contains(disposition, "vera-20240101-000000.dump") {
		t.Errorf("Content-Disposition = %q; want source filename", disposition)
	}
}

func TestDownloadBackupSourceEmptyIs404(t *testing.T) {
	server, _, token := adminTestSetup(t, "vera_api_backup_srcempty")
	server.SetBackupSource(&fakeBackupSource{err: errors.New("no backups available")})

	code, body := doAdminRequest(t, server, token, http.MethodGet, "/v1/admin/backup/latest", "")
	if code != http.StatusNotFound {
		t.Fatalf("empty source = %d; want 404", code)
	}
	if message, _ := body["error"].(string); message == "" {
		t.Error("empty source should explain that no backups are available")
	}
}

func TestWriteBackupDownloadRejectsUnknownLengthOverLimit(t *testing.T) {
	request := httptest.NewRequest(http.MethodGet, "/v1/admin/backup/latest", nil)
	recorder := httptest.NewRecorder()
	context := echo.New().NewContext(request, recorder)
	err := writeBackupDownload(context, "vera-20260101-000000.dump", strings.NewReader(strings.Repeat("x", 33)), -1, 32)
	if err != nil {
		t.Fatalf("writeBackupDownload: %v", err)
	}
	if recorder.Code != http.StatusBadGateway {
		t.Fatalf("unknown-length overflow = %d; want clean 502 (body %q)", recorder.Code, recorder.Body.String())
	}
	var payload map[string]string
	if err := json.Unmarshal(recorder.Body.Bytes(), &payload); err != nil {
		t.Fatalf("decode error response: %v", err)
	}
	if !strings.Contains(payload["error"], "exceeds") {
		t.Errorf("error = %q; want size limit explanation", payload["error"])
	}
}

func TestWriteBackupDownloadStagesUnknownLengthWithinLimit(t *testing.T) {
	content := strings.Repeat("dump", 8)
	request := httptest.NewRequest(http.MethodGet, "/v1/admin/backup/latest", nil)
	recorder := httptest.NewRecorder()
	context := echo.New().NewContext(request, recorder)
	if err := writeBackupDownload(context, "vera-20260101-000000.dump", strings.NewReader(content), -1, int64(len(content))); err != nil {
		t.Fatalf("writeBackupDownload: %v", err)
	}
	if recorder.Code != http.StatusOK {
		t.Fatalf("staged unknown-length download = %d; want 200", recorder.Code)
	}
	if recorder.Body.String() != content {
		t.Errorf("staged bytes differ: got %d bytes, want %d", recorder.Body.Len(), len(content))
	}
	if got := recorder.Header().Get("Content-Length"); got != "32" {
		t.Errorf("Content-Length = %q; want 32", got)
	}
	if disposition := recorder.Header().Get("Content-Disposition"); !strings.Contains(disposition, "vera-20260101-000000.dump") {
		t.Errorf("Content-Disposition = %q; want filename", disposition)
	}
}

func TestWriteBackupDownloadAbortsKnownLengthShortBody(t *testing.T) {
	request := httptest.NewRequest(http.MethodGet, "/v1/admin/backup/latest", nil)
	recorder := httptest.NewRecorder()
	context := echo.New().NewContext(request, recorder)
	defer func() {
		if recovered := recover(); recovered != http.ErrAbortHandler {
			t.Fatalf("panic = %v; want http.ErrAbortHandler", recovered)
		}
	}()
	_ = writeBackupDownload(context, "vera-20260101-000000.dump", strings.NewReader("short"), 10, 100)
	t.Fatal("short known-length stream did not abort")
}
