package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
)

const (
	orgStorageTestOrgA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
	orgStorageTestOrgB = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
)

func TestOrgStorageUUIDValidation(t *testing.T) {
	valid := "ABCDEF12-3456-7890-ABCD-EF1234567890"
	normalized := "abcdef12-3456-7890-abcd-ef1234567890"
	key, err := OrgObjectKey(valid, "nested/file.txt")
	if err != nil {
		t.Fatalf("OrgObjectKey valid uuid: %v", err)
	}
	if want := "orgs/" + normalized + "/nested/file.txt"; key != want {
		t.Errorf("OrgObjectKey = %q; want %q", key, want)
	}
	prefix, err := OrgObjectPrefix(valid)
	if err != nil {
		t.Fatalf("OrgObjectPrefix valid uuid: %v", err)
	}
	if want := "orgs/" + normalized + "/"; prefix != want {
		t.Errorf("OrgObjectPrefix = %q; want %q", prefix, want)
	}
	invalid := []string{
		"",
		"not-a-uuid",
		"11111111111111111111111111111111",
		"11111111-1111-1111-1111-11111111111",
		"11111111-1111-1111-1111-1111111111111",
		"11111111-1111-1111-1111-11111111111g",
		" 11111111-1111-1111-1111-111111111111",
		"11111111-1111-1111-1111-111111111111\n",
		"../11111111-1111-1111-1111-111111111111",
		"orgs/11111111-1111-1111-1111-111111111111",
		"11111111-1111-1111-1111-111111111111/extra",
	}
	for _, orgID := range invalid {
		if _, err := OrgObjectKey(orgID, "file.txt"); err == nil {
			t.Errorf("OrgObjectKey(%q) succeeded; want refusal", orgID)
		}
		if _, err := OrgObjectPrefix(orgID); err == nil {
			t.Errorf("OrgObjectPrefix(%q) succeeded; want refusal", orgID)
		}
	}
}

func TestOrgStorageRelPathValidation(t *testing.T) {
	invalid := []string{
		"",
		"/absolute/file.txt",
		"../escape.txt",
		"a/../b.txt",
		"./file.txt",
		"a/./b.txt",
		`a\b.txt`,
		"a\x00b.txt",
		"a\nb.txt",
		"a\x1fb.txt",
		"a\x7fb.txt",
		"a//b.txt",
		"a/",
		"orgs/" + orgStorageTestOrgB + "/secret.pdf",
		"ORGS/foo.pdf",
		"Orgs/foo.pdf",
	}
	for _, relPath := range invalid {
		if _, err := OrgObjectKey(orgStorageTestOrgA, relPath); err == nil {
			t.Errorf("OrgObjectKey(%q) succeeded; want refusal", relPath)
		}
	}
	valid := []string{
		"file.txt",
		"quotations/1.pdf",
		"nested/dir/file.bin",
	}
	for _, relPath := range valid {
		key, err := OrgObjectKey(orgStorageTestOrgA, relPath)
		if err != nil {
			t.Fatalf("OrgObjectKey(%q): %v", relPath, err)
		}
		if want := "orgs/" + orgStorageTestOrgA + "/" + relPath; key != want {
			t.Errorf("OrgObjectKey(%q) = %q; want %q", relPath, key, want)
		}
	}
}

func TestOrgObjectCandidatesLegacyFallback(t *testing.T) {
	primary, err := OrgObjectKey(orgStorageTestOrgA, "quotations/1.pdf")
	if err != nil {
		t.Fatalf("OrgObjectKey: %v", err)
	}
	candidates, err := OrgObjectCandidates(orgStorageTestOrgA, "quotations/1.pdf", false)
	if err != nil {
		t.Fatalf("OrgObjectCandidates false: %v", err)
	}
	if len(candidates) != 1 || candidates[0] != primary {
		t.Errorf("candidates without legacy = %q; want [%q]", candidates, primary)
	}
	candidates, err = OrgObjectCandidates(orgStorageTestOrgA, "quotations/1.pdf", true)
	if err != nil {
		t.Fatalf("OrgObjectCandidates true: %v", err)
	}
	if len(candidates) != 2 || candidates[0] != primary || candidates[1] != "quotations/1.pdf" {
		t.Errorf("candidates with legacy = %q; want [%q %q]", candidates, primary, "quotations/1.pdf")
	}
	if _, err := OrgObjectCandidates("not-a-uuid", "file.txt", true); err == nil {
		t.Error("OrgObjectCandidates accepted invalid org id")
	}
	if _, err := OrgObjectCandidates(orgStorageTestOrgA, "../file.txt", true); err == nil {
		t.Error("OrgObjectCandidates accepted traversal path")
	}
	for _, relPath := range []string{
		"orgs/" + orgStorageTestOrgB + "/secret.pdf",
		"ORGS/foo.pdf",
	} {
		if _, err := OrgObjectCandidates(orgStorageTestOrgA, relPath, true); err == nil {
			t.Errorf("OrgObjectCandidates(%q) succeeded; want refusal", relPath)
		}
		if _, err := OrgObjectCandidates(orgStorageTestOrgA, relPath, false); err == nil {
			t.Errorf("OrgObjectCandidates(%q) without legacy succeeded; want refusal", relPath)
		}
	}
}

type orgStoreRecorder struct {
	mu       sync.Mutex
	prefixes []string
	err      error
}

func (r *orgStoreRecorder) DeletePrefix(_ context.Context, prefix string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.prefixes = append(r.prefixes, prefix)
	return r.err
}

func TestOrgStorageDeleteOrgObjectsUsesInjectedStore(t *testing.T) {
	t.Setenv("VERA_ORG_BUCKET", "ignored-bucket")
	server := &Server{}
	recorder := &orgStoreRecorder{}
	server.SetOrgObjectStore(recorder)
	upper := strings.ToUpper(orgStorageTestOrgB)
	if err := server.deleteOrgObjects(context.Background(), upper); err != nil {
		t.Fatalf("deleteOrgObjects: %v", err)
	}
	if len(recorder.prefixes) != 1 || recorder.prefixes[0] != "orgs/"+orgStorageTestOrgB+"/" {
		t.Errorf("deleted prefixes = %q; want [%q]", recorder.prefixes, "orgs/"+orgStorageTestOrgB+"/")
	}
	if err := server.deleteOrgObjects(context.Background(), "not-a-uuid"); err == nil {
		t.Error("deleteOrgObjects accepted invalid org id")
	}
	if len(recorder.prefixes) != 1 {
		t.Errorf("invalid org id reached store: %q", recorder.prefixes)
	}
}

func TestOrgStorageDeleteOrgObjectsNoopWithoutStoreOrBucket(t *testing.T) {
	t.Setenv("VERA_ORG_BUCKET", "")
	server := &Server{}
	if err := server.deleteOrgObjects(context.Background(), orgStorageTestOrgA); err != nil {
		t.Fatalf("deleteOrgObjects without store or bucket: %v", err)
	}
	if err := server.deleteOrgObjects(context.Background(), "not-a-uuid"); err == nil {
		t.Error("deleteOrgObjects accepted invalid org id without storage")
	}
}

func TestOrgStorageRejectsBroadPrefixes(t *testing.T) {
	store := &gcsOrgObjectStore{server: &Server{}, bucket: "bucket"}
	invalid := []string{
		"",
		"orgs/",
		"orgs//",
		"orgs/not-a-uuid/",
		"orgs/" + orgStorageTestOrgA,
		"orgs/" + orgStorageTestOrgA + "/nested/",
		"orgs/" + orgStorageTestOrgA + "x/",
		"/orgs/" + orgStorageTestOrgA + "/",
	}
	for _, prefix := range invalid {
		if err := store.DeletePrefix(context.Background(), prefix); err == nil {
			t.Errorf("DeletePrefix(%q) succeeded; want refusal", prefix)
		}
	}
}

func TestOrgStorageDeleteOrgObjectsDeletesOnlyOrgPrefix(t *testing.T) {
	fastGCSRetries(t)
	keyPEM := testServiceAccountKeyPEM(t)
	tokenServer, _ := testTokenServer(t, "org-token")
	credentialsPath := writeTestServiceAccount(t, keyPEM, tokenServer.URL, "org-storage@vera.test")
	t.Setenv("GOOGLE_APPLICATION_CREDENTIALS", credentialsPath)
	const bucket = "vera-org-test-bucket"
	t.Setenv("VERA_ORG_BUCKET", bucket)
	prefixB := "orgs/" + orgStorageTestOrgB + "/"

	var mu sync.Mutex
	var listPrefixes []string
	var deleted []string
	var unexpected []string
	storageServer := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.Header.Get("Authorization") != "Bearer org-token" {
			writer.WriteHeader(http.StatusUnauthorized)
			return
		}
		listPath := "/storage/v1/b/" + bucket + "/o"
		deleteBase := "/storage/v1/b/" + bucket + "/o/"
		switch {
		case request.Method == http.MethodGet && request.URL.Path == listPath:
			prefix := request.URL.Query().Get("prefix")
			mu.Lock()
			listPrefixes = append(listPrefixes, prefix)
			mu.Unlock()
			writer.Header().Set("Content-Type", "application/json")
			switch request.URL.Query().Get("pageToken") {
			case "":
				_ = json.NewEncoder(writer).Encode(map[string]any{
					"items": []map[string]string{
						{"name": prefixB + "quotations/1.pdf"},
						{"name": "orgs/" + orgStorageTestOrgA + "/quotations/1.pdf"},
						{"name": "legacy/unprefixed.dump"},
						{"name": prefixB + "logo.png"},
					},
					"nextPageToken": "page-2",
				})
			case "page-2":
				_ = json.NewEncoder(writer).Encode(map[string]any{
					"items": []map[string]string{
						{"name": prefixB + "nested/file.bin"},
						{"name": "orgs/" + orgStorageTestOrgA + "/nested/file.bin"},
					},
				})
			default:
				writer.WriteHeader(http.StatusBadRequest)
			}
		case request.Method == http.MethodDelete && strings.HasPrefix(request.URL.EscapedPath(), deleteBase):
			escaped := strings.TrimPrefix(request.URL.EscapedPath(), deleteBase)
			if !strings.Contains(escaped, "%2F") {
				t.Errorf("delete path %q is not URL-escaped", request.URL.EscapedPath())
			}
			name, err := url.PathUnescape(escaped)
			if err != nil {
				t.Errorf("unescape delete path: %v", err)
				writer.WriteHeader(http.StatusBadRequest)
				return
			}
			mu.Lock()
			deleted = append(deleted, name)
			if !strings.HasPrefix(name, prefixB) {
				unexpected = append(unexpected, name)
			}
			mu.Unlock()
			writer.WriteHeader(http.StatusNoContent)
		default:
			writer.WriteHeader(http.StatusNotFound)
		}
	}))
	defer storageServer.Close()
	previousBaseURL := gcsDefaultBaseURL
	gcsDefaultBaseURL = storageServer.URL
	t.Cleanup(func() { gcsDefaultBaseURL = previousBaseURL })

	server := &Server{}
	if err := server.deleteOrgObjects(context.Background(), strings.ToUpper(orgStorageTestOrgB)); err != nil {
		t.Fatalf("deleteOrgObjects: %v", err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(listPrefixes) != 2 || listPrefixes[0] != prefixB || listPrefixes[1] != prefixB {
		t.Errorf("list prefixes = %q; want [%q %q]", listPrefixes, prefixB, prefixB)
	}
	if len(unexpected) != 0 {
		t.Errorf("deleted objects outside org prefix: %q", unexpected)
	}
	wantDeleted := map[string]bool{
		prefixB + "quotations/1.pdf": true,
		prefixB + "logo.png":         true,
		prefixB + "nested/file.bin":  true,
	}
	if len(deleted) != len(wantDeleted) {
		t.Fatalf("deleted = %q; want only %v", deleted, wantDeleted)
	}
	for _, name := range deleted {
		if !wantDeleted[name] {
			t.Errorf("unexpected deleted object %q", name)
		}
	}
}
