package main

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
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
