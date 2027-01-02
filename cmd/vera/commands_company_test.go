package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCompanyExportWritesServerFilename(t *testing.T) {
	isolate(t)
	work := t.TempDir()
	t.Chdir(work)
	payload := []byte("PK\x03\x04company-export-exact-bytes")
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodGet {
			t.Errorf("method = %s; want GET", request.Method)
		}
		if request.URL.Path != "/v1/admin/company/export" {
			t.Errorf("path = %s; want /v1/admin/company/export", request.URL.Path)
		}
		if got := request.Header.Get("Authorization"); got != "Bearer test-token" {
			t.Errorf("Authorization = %q; want Bearer test-token", got)
		}
		writer.Header().Set("Content-Disposition", `attachment; filename="acme-export.zip"`)
		_, _ = writer.Write(payload)
	}))
	defer server.Close()
	code, stdout, stderr := runCLI(t, "--api", server.URL, "--token", "test-token", "company", "export")
	if code != exitOK {
		t.Fatalf("company export exited %d; want 0 (stderr %q)", code, stderr)
	}
	got, err := os.ReadFile(filepath.Join(work, "acme-export.zip"))
	if err != nil {
		t.Fatalf("read export: %v", err)
	}
	if !bytes.Equal(got, payload) {
		t.Errorf("export = %q; want exact payload %q", got, payload)
	}
	if !strings.Contains(stdout, "Wrote") || !strings.Contains(stdout, "acme-export.zip") {
		t.Errorf("stdout = %q; want human summary naming out file", stdout)
	}
	entries, err := os.ReadDir(work)
	if err != nil {
		t.Fatalf("read dir: %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != "acme-export.zip" {
		t.Errorf("directory entries = %v; want only acme-export.zip with no temp leftover", entries)
	}
}

func TestCompanyExportHonorsOutAndJSON(t *testing.T) {
	isolate(t)
	work := t.TempDir()
	t.Chdir(work)
	dest := filepath.Join(t.TempDir(), "custom.zip")
	payload := []byte{0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x10}
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/admin/company/export" {
			t.Errorf("path = %s; want /v1/admin/company/export", request.URL.Path)
		}
		writer.Header().Set("Content-Disposition", `attachment; filename="server-name.zip"`)
		_, _ = writer.Write(payload)
	}))
	defer server.Close()
	code, stdout, stderr := runCLI(t, "--api", server.URL, "--token", "test-token", "--json", "company", "export", "--out", dest)
	if code != exitOK {
		t.Fatalf("company export exited %d; want 0 (stderr %q)", code, stderr)
	}
	var result struct {
		Out            string `json:"out"`
		Bytes          int64  `json:"bytes"`
		ServerFilename string `json:"serverFilename"`
	}
	if err := json.Unmarshal([]byte(stdout), &result); err != nil {
		t.Fatalf("--json output is not JSON: %v (%q)", err, stdout)
	}
	if result.Out != dest {
		t.Errorf("out = %q; want %q", result.Out, dest)
	}
	if result.Bytes != int64(len(payload)) {
		t.Errorf("bytes = %d; want %d", result.Bytes, len(payload))
	}
	if result.ServerFilename != "server-name.zip" {
		t.Errorf("serverFilename = %q; want server-name.zip", result.ServerFilename)
	}
	got, err := os.ReadFile(dest)
	if err != nil {
		t.Fatalf("read export: %v", err)
	}
	if !bytes.Equal(got, payload) {
		t.Errorf("export = %q; want exact payload %q", got, payload)
	}
	entries, err := os.ReadDir(work)
	if err != nil {
		t.Fatalf("read dir: %v", err)
	}
	if len(entries) != 0 {
		t.Errorf("working directory entries = %v; want none when --out is set", entries)
	}
}

func TestCompanyExportFallsBackToDefaultFilename(t *testing.T) {
	isolate(t)
	work := t.TempDir()
	t.Chdir(work)
	payload := []byte("PK\x03\x04default-name")
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/admin/company/export" {
			t.Errorf("path = %s; want /v1/admin/company/export", request.URL.Path)
		}
		_, _ = writer.Write(payload)
	}))
	defer server.Close()
	code, _, stderr := runCLI(t, "--api", server.URL, "--token", "test-token", "company", "export")
	if code != exitOK {
		t.Fatalf("company export exited %d; want 0 (stderr %q)", code, stderr)
	}
	got, err := os.ReadFile(filepath.Join(work, "vera-company-export.zip"))
	if err != nil {
		t.Fatalf("read default export: %v", err)
	}
	if !bytes.Equal(got, payload) {
		t.Errorf("export = %q; want exact payload %q", got, payload)
	}
}

func TestCompanyExportKeepsExistingFileOnServerError(t *testing.T) {
	isolate(t)
	work := t.TempDir()
	dest := filepath.Join(work, "kept.zip")
	if err := os.WriteFile(dest, []byte("existing-export"), 0o600); err != nil {
		t.Fatalf("seed existing export: %v", err)
	}
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		writer.WriteHeader(http.StatusInternalServerError)
		_, _ = writer.Write([]byte(`{"error":"export failed"}`))
	}))
	defer server.Close()
	code, _, _ := runCLI(t, "--api", server.URL, "--token", "test-token", "company", "export", "--out", dest)
	if code == exitOK {
		t.Fatal("failed export exited 0")
	}
	got, err := os.ReadFile(dest)
	if err != nil {
		t.Fatalf("read existing export: %v", err)
	}
	if string(got) != "existing-export" {
		t.Errorf("existing export changed to %q; want it intact", got)
	}
	entries, err := os.ReadDir(work)
	if err != nil {
		t.Fatalf("read dir: %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != "kept.zip" {
		t.Errorf("directory entries = %v; want only kept.zip with no temp leftover", entries)
	}
}
