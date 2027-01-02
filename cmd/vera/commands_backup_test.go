package main

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"vera-app/backend/apiclient"
)

type failingBackupReader struct {
	data   []byte
	offset int
}

func (r *failingBackupReader) Read(p []byte) (int, error) {
	if r.offset < len(r.data) {
		n := copy(p, r.data[r.offset:])
		r.offset += n
		return n, nil
	}
	return 0, errors.New("connection reset")
}

func TestWriteBackupStreamKeepsExistingFileOnReadError(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "backup.dump")
	if err := os.WriteFile(path, []byte("existing-good-backup"), 0o600); err != nil {
		t.Fatalf("seed existing backup: %v", err)
	}
	if _, err := writeBackupStream(path, &failingBackupReader{data: []byte("partial-new")}); err == nil {
		t.Fatal("failing reader succeeded")
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read existing backup: %v", err)
	}
	if string(got) != "existing-good-backup" {
		t.Errorf("existing backup changed to %q; want it intact", got)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("read dir: %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != "backup.dump" {
		t.Errorf("directory entries = %v; want only backup.dump with no temp leftover", entries)
	}
}

func TestWriteBackupStreamReplacesFileWithOwnerOnlyMode(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "backup.dump")
	if err := os.WriteFile(path, []byte("old"), 0o600); err != nil {
		t.Fatalf("seed existing backup: %v", err)
	}
	written, err := writeBackupStream(path, strings.NewReader("new-dump-bytes"))
	if err != nil {
		t.Fatalf("writeBackupStream: %v", err)
	}
	if written != int64(len("new-dump-bytes")) {
		t.Errorf("written = %d; want %d", written, len("new-dump-bytes"))
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read replaced backup: %v", err)
	}
	if string(got) != "new-dump-bytes" {
		t.Errorf("backup = %q; want new-dump-bytes", got)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat replaced backup: %v", err)
	}
	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Errorf("backup mode = %o; want 600", perm)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("read dir: %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != "backup.dump" {
		t.Errorf("directory entries = %v; want only backup.dump", entries)
	}
}

func TestBackupDownloadKeepsExistingFileWhenServerTruncates(t *testing.T) {
	isolate(t)
	work := t.TempDir()
	dest := filepath.Join(work, "kept.dump")
	if err := os.WriteFile(dest, []byte("existing-good-backup"), 0o600); err != nil {
		t.Fatalf("seed existing backup: %v", err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/admin/backup/latest" {
			t.Errorf("path = %s; want /v1/admin/backup/latest", request.URL.Path)
		}
		hijacker, ok := writer.(http.Hijacker)
		if !ok {
			t.Error("response writer cannot hijack")
			return
		}
		conn, buffered, err := hijacker.Hijack()
		if err != nil {
			t.Errorf("hijack: %v", err)
			return
		}
		_, _ = buffered.WriteString("HTTP/1.1 200 OK\r\nContent-Disposition: attachment; filename=\"vera-truncated.dump\"\r\nContent-Length: 64\r\nConnection: close\r\n\r\npartial-dump")
		_ = buffered.Flush()
		_ = conn.Close()
	}))
	defer server.Close()
	code, _, stderr := runCLI(t, "--api", server.URL, "--token", "test-token", "backup", "download", "--out", dest)
	if code == exitOK {
		t.Fatalf("truncated download exited 0 (stderr %q)", stderr)
	}
	got, err := os.ReadFile(dest)
	if err != nil {
		t.Fatalf("read existing backup: %v", err)
	}
	if string(got) != "existing-good-backup" {
		t.Errorf("existing backup changed to %q; want it intact", got)
	}
	entries, err := os.ReadDir(work)
	if err != nil {
		t.Fatalf("read dir: %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != "kept.dump" {
		t.Errorf("directory entries = %v; want only kept.dump with no temp leftover", entries)
	}
}

func writeRestoreDump(t *testing.T, dir, name string) string {
	t.Helper()
	data := append([]byte("PGDMP"), bytes.Repeat([]byte{0x2a}, 5000)...)
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatalf("write dump: %v", err)
	}
	return path
}

func TestBackupDownloadLegacyUsesAdminEndpoint(t *testing.T) {
	isolate(t)
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	dest := filepath.Join(t.TempDir(), "legacy.dump")
	payload := []byte("legacy-dump-bytes")
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/admin/backup/latest" {
			t.Errorf("path = %s; want /v1/admin/backup/latest", request.URL.Path)
		}
		if got := request.Header.Get("Authorization"); got != "Bearer test-token" {
			t.Errorf("Authorization = %q; want Bearer test-token", got)
		}
		if got := request.Header.Get("X-Vera-Platform-Token"); got != "" {
			t.Errorf("X-Vera-Platform-Token = %q; want none", got)
		}
		writer.Header().Set("Content-Disposition", `attachment; filename="legacy.dump"`)
		_, _ = writer.Write(payload)
	}))
	defer server.Close()
	code, _, stderr := runCLI(t, "--api", server.URL, "--token", "test-token", "backup", "download", "--out", dest)
	if code != exitOK {
		t.Fatalf("legacy download exited %d; want 0 (stderr %q)", code, stderr)
	}
	got, err := os.ReadFile(dest)
	if err != nil {
		t.Fatalf("read download: %v", err)
	}
	if !bytes.Equal(got, payload) {
		t.Errorf("download = %q; want %q", got, payload)
	}
}

func TestBackupDownloadPlatformTokenUsesPlatformEndpointWithoutSession(t *testing.T) {
	isolate(t)
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	dest := filepath.Join(t.TempDir(), "platform.dump")
	payload := []byte("platform-dump-bytes")
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		requests++
		if request.URL.Path != "/v1/platform/backup/latest" {
			t.Errorf("path = %s; want /v1/platform/backup/latest", request.URL.Path)
		}
		if got := request.Header.Get("X-Vera-Platform-Token"); got != "platform-secret" {
			t.Errorf("X-Vera-Platform-Token = %q; want platform-secret", got)
		}
		if got := request.Header.Get("Authorization"); got != "" {
			t.Errorf("Authorization = %q; want none without a session", got)
		}
		writer.Header().Set("Content-Disposition", `attachment; filename="platform.dump"`)
		_, _ = writer.Write(payload)
	}))
	defer server.Close()
	code, _, stderr := runCLI(t, "--api", server.URL, "backup", "download", "--platform-token", "platform-secret", "--out", dest)
	if code != exitOK {
		t.Fatalf("platform download exited %d; want 0 (stderr %q)", code, stderr)
	}
	if requests != 1 {
		t.Errorf("requests = %d; want 1", requests)
	}
	got, err := os.ReadFile(dest)
	if err != nil {
		t.Fatalf("read download: %v", err)
	}
	if !bytes.Equal(got, payload) {
		t.Errorf("download = %q; want %q", got, payload)
	}
}

func TestBackupDownloadPlatformTokenFallsBackToEnv(t *testing.T) {
	isolate(t)
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "  env-secret  ")
	dest := filepath.Join(t.TempDir(), "env.dump")
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/platform/backup/latest" {
			t.Errorf("path = %s; want /v1/platform/backup/latest", request.URL.Path)
		}
		if got := request.Header.Get("X-Vera-Platform-Token"); got != "env-secret" {
			t.Errorf("X-Vera-Platform-Token = %q; want env-secret", got)
		}
		if got := request.Header.Get("Authorization"); got != "" {
			t.Errorf("Authorization = %q; want none without a session", got)
		}
		_, _ = writer.Write([]byte("env-dump"))
	}))
	defer server.Close()
	code, _, stderr := runCLI(t, "--api", server.URL, "backup", "download", "--out", dest)
	if code != exitOK {
		t.Fatalf("env download exited %d; want 0 (stderr %q)", code, stderr)
	}
	got, err := os.ReadFile(dest)
	if err != nil {
		t.Fatalf("read download: %v", err)
	}
	if string(got) != "env-dump" {
		t.Errorf("download = %q; want env-dump", got)
	}
}

func TestBackupRestoreLegacyUsesAdminEndpoint(t *testing.T) {
	isolate(t)
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	dump := writeRestoreDump(t, t.TempDir(), "legacy.dump")
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/admin/backup/restore" {
			t.Errorf("path = %s; want /v1/admin/backup/restore", request.URL.Path)
		}
		if got := request.Header.Get("Authorization"); got != "Bearer test-token" {
			t.Errorf("Authorization = %q; want Bearer test-token", got)
		}
		if got := request.Header.Get("X-Vera-Platform-Token"); got != "" {
			t.Errorf("X-Vera-Platform-Token = %q; want none", got)
		}
		_, _ = io.Copy(io.Discard, request.Body)
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(`{"safetySnapshot":"snap-1","quotations":2,"revisions":3}`))
	}))
	defer server.Close()
	code, stdout, stderr := runCLI(t, "--api", server.URL, "--token", "test-token", "backup", "restore", "--file", dump, "--yes")
	if code != exitOK {
		t.Fatalf("legacy restore exited %d; want 0 (stderr %q)", code, stderr)
	}
	if !strings.Contains(stdout, "Restored") {
		t.Errorf("stdout = %q; want restored summary", stdout)
	}
}

func TestBackupRestorePlatformTokenUsesPlatformEndpointWithoutSession(t *testing.T) {
	isolate(t)
	t.Setenv("VERA_PLATFORM_OPERATOR_TOKEN", "")
	dump := writeRestoreDump(t, t.TempDir(), "platform.dump")
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/platform/backup/restore" {
			t.Errorf("path = %s; want /v1/platform/backup/restore", request.URL.Path)
		}
		if got := request.Header.Get("X-Vera-Platform-Token"); got != "platform-secret" {
			t.Errorf("X-Vera-Platform-Token = %q; want platform-secret", got)
		}
		if got := request.Header.Get("Authorization"); got != "" {
			t.Errorf("Authorization = %q; want none without a session", got)
		}
		_, _ = io.Copy(io.Discard, request.Body)
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(`{"safetySnapshot":"snap-2","quotations":4,"revisions":5}`))
	}))
	defer server.Close()
	code, stdout, stderr := runCLI(t, "--api", server.URL, "backup", "restore", "--file", dump, "--yes", "--platform-token", "platform-secret")
	if code != exitOK {
		t.Fatalf("platform restore exited %d; want 0 (stderr %q)", code, stderr)
	}
	if !strings.Contains(stdout, "snap-2") {
		t.Errorf("stdout = %q; want safety snapshot snap-2", stdout)
	}
}

func TestPlatformTokenClientSendsHeaderOnEveryRequest(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		requests++
		if got := request.Header.Get("X-Vera-Platform-Token"); got != "platform-token" {
			t.Errorf("%s %s X-Vera-Platform-Token = %q; want platform-token", request.Method, request.URL.Path, got)
		}
		if got := request.Header.Get("Authorization"); got != "" {
			t.Errorf("%s %s Authorization = %q; want none for an empty session token", request.Method, request.URL.Path, got)
		}
		switch request.URL.Path {
		case "/get":
			writer.Header().Set("Content-Type", "application/json")
			_, _ = writer.Write([]byte(`{}`))
		case "/uploadfile":
			_, _ = io.Copy(io.Discard, request.Body)
			writer.Header().Set("Content-Type", "application/json")
			_, _ = writer.Write([]byte(`{}`))
		default:
			_, _ = writer.Write([]byte("ok"))
		}
	}))
	defer server.Close()
	client := apiclient.New(server.URL, func() string { return "" })
	client.SetPlatformToken("  platform-token  ")
	var out struct{}
	if err := client.Get("/get", &out); err != nil {
		t.Fatalf("Get: %v", err)
	}
	if _, err := client.PostForm("/form", map[string]string{"a": "b"}); err != nil {
		t.Fatalf("PostForm: %v", err)
	}
	if _, err := client.GetBody("/body"); err != nil {
		t.Fatalf("GetBody: %v", err)
	}
	if err := client.Upload("/upload", "file", "x.txt", []byte("data"), nil); err != nil {
		t.Fatalf("Upload: %v", err)
	}
	if _, _, err := client.GetBytes("/bytes"); err != nil {
		t.Fatalf("GetBytes: %v", err)
	}
	_, _, body, err := client.OpenDownload("/download", "x.bin")
	if err != nil {
		t.Fatalf("OpenDownload: %v", err)
	}
	_, _ = io.Copy(io.Discard, body)
	_ = body.Close()
	if err := client.UploadFile("/uploadfile", "file", "x.txt", strings.NewReader("data"), 4, &out); err != nil {
		t.Fatalf("UploadFile: %v", err)
	}
	if requests != 7 {
		t.Errorf("requests = %d; want 7", requests)
	}
}

func TestPlatformTokenBlankSendsNoHeader(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if _, ok := request.Header["X-Vera-Platform-Token"]; ok {
			t.Errorf("X-Vera-Platform-Token present = %q; want absent", request.Header.Get("X-Vera-Platform-Token"))
		}
		if _, ok := request.Header["Authorization"]; ok {
			t.Errorf("Authorization present = %q; want absent", request.Header.Get("Authorization"))
		}
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(`{}`))
	}))
	defer server.Close()
	client := apiclient.New(server.URL, func() string { return "" })
	client.SetPlatformToken("   ")
	if err := client.Get("/get", nil); err != nil {
		t.Fatalf("Get: %v", err)
	}
}
