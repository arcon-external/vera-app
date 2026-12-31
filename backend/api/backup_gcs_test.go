package api

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/oauth2"
)

type staticTokenSource struct {
	token string
	err   error
	calls atomic.Int32
}

func (s *staticTokenSource) Token() (*oauth2.Token, error) {
	s.calls.Add(1)
	if s.err != nil {
		return nil, s.err
	}
	return &oauth2.Token{AccessToken: s.token, TokenType: "Bearer", Expiry: time.Now().Add(time.Hour)}, nil
}

func newTestGCSClient(server *httptest.Server, bucket string, source oauth2.TokenSource) *gcsClient {
	return &gcsClient{
		bucket:      bucket,
		baseURL:     server.URL,
		httpClient:  server.Client(),
		tokenSource: source,
	}
}

func fastGCSRetries(t *testing.T) {
	t.Helper()
	previous := gcsRetryBaseDelay
	gcsRetryBaseDelay = 0
	t.Cleanup(func() { gcsRetryBaseDelay = previous })
}

func TestGCSClientPaginatesListsAndDownloadsNewestDump(t *testing.T) {
	const bucket = "vera-test-bucket"
	var pages []string
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.Header.Get("Authorization") != "Bearer test-token" {
			writer.WriteHeader(http.StatusUnauthorized)
			_, _ = writer.Write([]byte(`{"error":"bad token"}`))
			return
		}
		switch request.URL.Path {
		case "/storage/v1/b/" + bucket + "/o":
			if request.URL.Query().Get("prefix") != "vera-" {
				t.Errorf("list prefix = %q; want vera-", request.URL.Query().Get("prefix"))
			}
			pages = append(pages, request.URL.Query().Get("pageToken"))
			writer.Header().Set("Content-Type", "application/json")
			if request.URL.Query().Get("pageToken") == "" {
				_, _ = writer.Write([]byte(`{"items":[{"name":"vera-20240101-000000.dump","updated":"2024-01-01T00:00:00Z"},{"name":"vera-notes.txt","updated":"2024-03-01T00:00:00Z"}],"nextPageToken":"page-2"}`))
				return
			}
			if request.URL.Query().Get("pageToken") != "page-2" {
				t.Errorf("unexpected pageToken %q", request.URL.Query().Get("pageToken"))
			}
			_, _ = writer.Write([]byte(`{"items":[{"name":"vera-20240201-000000.dump","updated":"2024-02-01T00:00:00Z"}]}`))
		case "/download/storage/v1/b/" + bucket + "/o/" + url.PathEscape("vera-20240201-000000.dump"):
			if request.URL.Query().Get("alt") != "media" {
				t.Errorf("download alt = %q; want media", request.URL.Query().Get("alt"))
			}
			_, _ = writer.Write([]byte("newest-dump-bytes"))
		default:
			t.Errorf("unexpected request %s %s", request.Method, request.URL.String())
			writer.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()
	client := newTestGCSClient(server, bucket, &staticTokenSource{token: "test-token"})
	source := &gcsBackupSource{client: client}
	name, body, size, err := source.latest(context.Background())
	if err != nil {
		t.Fatalf("latest: %v", err)
	}
	defer body.Close()
	data, err := io.ReadAll(body)
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	if name != "vera-20240201-000000.dump" {
		t.Errorf("name = %q; want newest dump", name)
	}
	if string(data) != "newest-dump-bytes" || size != int64(len(data)) {
		t.Errorf("data = %q size=%d; want newest bytes size %d", data, size, len(data))
	}
	if len(pages) != 2 || pages[0] != "" || pages[1] != "page-2" {
		t.Errorf("list page tokens = %q; want pagination through page-2", pages)
	}
}

func TestGCSClientReportsListDownloadAndAuthErrors(t *testing.T) {
	fastGCSRetries(t)
	t.Run("no backups", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
			writer.Header().Set("Content-Type", "application/json")
			_, _ = writer.Write([]byte(`{"items":[]}`))
		}))
		defer server.Close()
		client := newTestGCSClient(server, "bucket", &staticTokenSource{token: "ok"})
		if _, _, _, err := client.download(context.Background()); err == nil || !strings.Contains(err.Error(), "no backups available") {
			t.Fatalf("download error = %v; want no backups available", err)
		}
	})
	t.Run("auth status", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
			writer.WriteHeader(http.StatusUnauthorized)
			_, _ = writer.Write([]byte(`{"error":"invalid credential"}`))
		}))
		defer server.Close()
		client := newTestGCSClient(server, "bucket", &staticTokenSource{token: "wrong"})
		if _, _, _, err := client.download(context.Background()); err == nil || !strings.Contains(err.Error(), "401") {
			t.Fatalf("download error = %v; want 401 surfaced", err)
		}
	})
	t.Run("token source", func(t *testing.T) {
		client := &gcsClient{bucket: "bucket", baseURL: "http://127.0.0.1:1", httpClient: http.DefaultClient, tokenSource: &staticTokenSource{err: errors.New("metadata down")}}
		if _, _, _, err := client.download(context.Background()); err == nil || !strings.Contains(err.Error(), "token") {
			t.Fatalf("download error = %v; want token failure", err)
		}
	})
	t.Run("download status", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
			if strings.Contains(request.URL.Path, "/o?") || request.URL.Path == "/storage/v1/b/bucket/o" {
				writer.Header().Set("Content-Type", "application/json")
				_, _ = writer.Write([]byte(`{"items":[{"name":"vera-20240101-000000.dump","updated":"2024-01-01T00:00:00Z"}]}`))
				return
			}
			writer.WriteHeader(http.StatusForbidden)
			_, _ = writer.Write([]byte(`{"error":"denied"}`))
		}))
		defer server.Close()
		client := newTestGCSClient(server, "bucket", &staticTokenSource{token: "ok"})
		if _, _, _, err := client.download(context.Background()); err == nil || !strings.Contains(err.Error(), "403") {
			t.Fatalf("download error = %v; want 403 surfaced", err)
		}
	})
}

func TestGCSClientRetriesTransientListFailures(t *testing.T) {
	fastGCSRetries(t)
	for _, status := range []int{http.StatusTooManyRequests, http.StatusServiceUnavailable} {
		t.Run(strconv.Itoa(status), func(t *testing.T) {
			var calls atomic.Int32
			server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
				if calls.Add(1) == 1 {
					writer.WriteHeader(status)
					_, _ = writer.Write([]byte(`{"error":"busy"}`))
					return
				}
				writer.Header().Set("Content-Type", "application/json")
				_, _ = writer.Write([]byte(`{"items":[{"name":"vera-20240101-000000.dump","updated":"2024-01-01T00:00:00Z"}]}`))
			}))
			defer server.Close()
			client := newTestGCSClient(server, "bucket", &staticTokenSource{token: "ok"})
			name, err := client.listNewestDump(context.Background())
			if err != nil {
				t.Fatalf("listNewestDump: %v", err)
			}
			if name != "vera-20240101-000000.dump" {
				t.Errorf("name = %q; want dump", name)
			}
			if calls.Load() != 2 {
				t.Errorf("list calls = %d; want 2 after one transient %d", calls.Load(), status)
			}
		})
	}
}

func TestGCSClientUploadsResumableStreamingChunksWithRetry(t *testing.T) {
	fastGCSRetries(t)
	const bucket = "vera-test-bucket"
	const name = "vera-20260101-000000.dump"
	payload := make([]byte, 6<<20)
	for index := range payload {
		payload[index] = byte(index*31 + 7)
	}
	var mu sync.Mutex
	var received bytes.Buffer
	var ranges []string
	var attempts atomic.Int32
	var failedSecondChunk bool
	var sessionURL string
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.Header.Get("Authorization") != "Bearer test-token" {
			writer.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch {
		case request.Method == http.MethodPost && request.URL.Path == "/upload/storage/v1/b/"+bucket+"/o":
			if request.URL.Query().Get("uploadType") != "resumable" || request.URL.Query().Get("name") != name {
				t.Errorf("init query = %q; want resumable upload named %s", request.URL.RawQuery, name)
			}
			if request.Header.Get("X-Upload-Content-Length") != strconv.Itoa(len(payload)) {
				t.Errorf("X-Upload-Content-Length = %q; want %d", request.Header.Get("X-Upload-Content-Length"), len(payload))
			}
			writer.Header().Set("Location", sessionURL)
			writer.WriteHeader(http.StatusOK)
		case request.Method == http.MethodPut && request.URL.Path == "/session/abc":
			attempts.Add(1)
			if request.Header.Get("Content-Range") == "" {
				t.Errorf("missing Content-Range")
				writer.WriteHeader(http.StatusBadRequest)
				return
			}
			var start, end, total int64
			if _, err := fmt.Sscanf(request.Header.Get("Content-Range"), "bytes %d-%d/%d", &start, &end, &total); err != nil {
				t.Errorf("bad Content-Range %q: %v", request.Header.Get("Content-Range"), err)
				writer.WriteHeader(http.StatusBadRequest)
				return
			}
			if total != int64(len(payload)) {
				t.Errorf("Content-Range total = %d; want %d", total, len(payload))
			}
			if start > 0 && !failedSecondChunk {
				failedSecondChunk = true
				writer.WriteHeader(http.StatusServiceUnavailable)
				return
			}
			body, err := io.ReadAll(request.Body)
			if err != nil {
				t.Errorf("read chunk: %v", err)
			}
			if int64(len(body)) != end-start+1 {
				t.Errorf("chunk size = %d; want %d", len(body), end-start+1)
			}
			mu.Lock()
			received.Write(body)
			ranges = append(ranges, request.Header.Get("Content-Range"))
			mu.Unlock()
			if end+1 == total {
				writer.Header().Set("Content-Type", "application/json")
				writer.WriteHeader(http.StatusOK)
				_, _ = writer.Write([]byte(`{"name":"` + name + `"}`))
				return
			}
			writer.Header().Set("Range", fmt.Sprintf("bytes=0-%d", end))
			writer.WriteHeader(http.StatusPermanentRedirect)
		default:
			t.Errorf("unexpected request %s %s (attempts %d)", request.Method, request.URL.String(), attempts.Load())
			writer.WriteHeader(http.StatusNotFound)
		}
	}))
	sessionURL = server.URL + "/session/abc"
	defer server.Close()
	client := newTestGCSClient(server, bucket, &staticTokenSource{token: "test-token"})
	sink := &gcsBackupSink{client: client}
	if err := sink.put(context.Background(), name, bytes.NewReader(payload), int64(len(payload))); err != nil {
		t.Fatalf("put: %v", err)
	}
	mu.Lock()
	defer mu.Unlock()
	if !bytes.Equal(received.Bytes(), payload) {
		t.Errorf("uploaded bytes differ: got %d bytes, want %d", received.Len(), len(payload))
	}
	if len(ranges) != 2 {
		t.Errorf("successful chunks = %d; want 2 (%v)", len(ranges), ranges)
	}
	if attempts.Load() != 3 {
		t.Errorf("PUT attempts = %d; want 3 (one 503 retry)", attempts.Load())
	}
	if len(ranges) == 2 {
		if ranges[0] != fmt.Sprintf("bytes 0-%d/%d", gcsChunkSize-1, len(payload)) {
			t.Errorf("first range = %q", ranges[0])
		}
		if ranges[1] != fmt.Sprintf("bytes %d-%d/%d", gcsChunkSize, len(payload)-1, len(payload)) {
			t.Errorf("second range = %q", ranges[1])
		}
	}
}

func TestGCSClientUploadRejectsBadSizeAndInitFailure(t *testing.T) {
	fastGCSRetries(t)
	client := &gcsClient{bucket: "bucket", baseURL: "http://127.0.0.1:1", httpClient: http.DefaultClient, tokenSource: &staticTokenSource{token: "ok"}}
	if err := client.upload(context.Background(), "vera-x.dump", bytes.NewReader(nil), -1); err == nil {
		t.Fatal("upload with missing size succeeded")
	}
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		writer.WriteHeader(http.StatusForbidden)
		_, _ = writer.Write([]byte(`{"error":"no permission"}`))
	}))
	defer server.Close()
	client = newTestGCSClient(server, "bucket", &staticTokenSource{token: "ok"})
	err := client.upload(context.Background(), "vera-x.dump", bytes.NewReader([]byte("PGDMP")), 5)
	if err == nil || !strings.Contains(err.Error(), "403") {
		t.Fatalf("upload init error = %v; want 403 surfaced", err)
	}
	var payload struct {
		Error string `json:"error"`
	}
	if err := json.Unmarshal([]byte(`{"error":"no permission"}`), &payload); err != nil {
		t.Fatal(err)
	}
}

func TestGCSClientUploadRejectsOversizedSnapshotBeforeSession(t *testing.T) {
	var requests atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		requests.Add(1)
		writer.WriteHeader(http.StatusInternalServerError)
	}))
	defer server.Close()
	client := newTestGCSClient(server, "bucket", &staticTokenSource{token: "ok"})
	for _, size := range []int64{maxBackupDownload + 1, -1} {
		if err := client.upload(context.Background(), "vera-x.dump", bytes.NewReader(nil), size); err == nil {
			t.Fatalf("upload size %d succeeded", size)
		}
		if err := (&gcsBackupSink{client: client}).put(context.Background(), "vera-x.dump", bytes.NewReader(nil), size); err == nil {
			t.Fatalf("sink put size %d succeeded", size)
		}
	}
	if requests.Load() != 0 {
		t.Fatalf("requests = %d; want no session started for invalid sizes", requests.Load())
	}
}

func TestGCSClientUploadResendsChunkWithoutRangeHeader(t *testing.T) {
	fastGCSRetries(t)
	payload := []byte("strom-data")
	var mu sync.Mutex
	var ranges []string
	var bodies [][]byte
	var initContentType string
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		switch {
		case request.Method == http.MethodPost:
			initContentType = request.Header.Get("Content-Type")
			writer.Header().Set("Location", "/session/no-range")
			writer.WriteHeader(http.StatusOK)
		case request.Method == http.MethodPut && request.URL.Path == "/session/no-range":
			body, _ := io.ReadAll(request.Body)
			mu.Lock()
			ranges = append(ranges, request.Header.Get("Content-Range"))
			bodies = append(bodies, body)
			attempt := len(ranges)
			mu.Unlock()
			if attempt == 1 {
				writer.WriteHeader(http.StatusPermanentRedirect)
				return
			}
			writer.WriteHeader(http.StatusOK)
		default:
			t.Errorf("unexpected request %s %s", request.Method, request.URL.String())
			writer.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()
	client := newTestGCSClient(server, "bucket", &staticTokenSource{token: "ok"})
	if err := client.upload(context.Background(), "vera-x.dump", bytes.NewReader(payload), int64(len(payload))); err != nil {
		t.Fatalf("upload: %v", err)
	}
	if initContentType != "" {
		t.Errorf("init Content-Type = %q; want empty metadata body without octet-stream", initContentType)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(ranges) != 2 {
		t.Fatalf("PUTs = %d; want 2", len(ranges))
	}
	wantRange := fmt.Sprintf("bytes 0-%d/%d", len(payload)-1, len(payload))
	for i := range ranges {
		if ranges[i] != wantRange {
			t.Errorf("PUT %d range = %q; want %q", i+1, ranges[i], wantRange)
		}
		if !bytes.Equal(bodies[i], payload) {
			t.Errorf("PUT %d body = %q; want full chunk resent", i+1, bodies[i])
		}
	}
}

func TestGCSClientUploadResendsOnlyUnacknowledgedTail(t *testing.T) {
	fastGCSRetries(t)
	payload := []byte("abcdefghij")
	var mu sync.Mutex
	var ranges []string
	var bodies [][]byte
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		switch {
		case request.Method == http.MethodPost:
			writer.Header().Set("Location", "/session/partial")
			writer.WriteHeader(http.StatusOK)
		case request.Method == http.MethodPut && request.URL.Path == "/session/partial":
			body, _ := io.ReadAll(request.Body)
			mu.Lock()
			ranges = append(ranges, request.Header.Get("Content-Range"))
			bodies = append(bodies, body)
			attempt := len(ranges)
			mu.Unlock()
			if attempt == 1 {
				writer.Header().Set("Range", "bytes=0-3")
				writer.WriteHeader(http.StatusPermanentRedirect)
				return
			}
			writer.WriteHeader(http.StatusOK)
		default:
			t.Errorf("unexpected request %s %s", request.Method, request.URL.String())
			writer.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()
	client := newTestGCSClient(server, "bucket", &staticTokenSource{token: "ok"})
	if err := client.upload(context.Background(), "vera-x.dump", bytes.NewReader(payload), int64(len(payload))); err != nil {
		t.Fatalf("upload: %v", err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(ranges) != 2 {
		t.Fatalf("PUTs = %d; want 2", len(ranges))
	}
	if ranges[0] != "bytes 0-9/10" || ranges[1] != "bytes 4-9/10" {
		t.Errorf("ranges = %v; want full then tail from byte 4", ranges)
	}
	if !bytes.Equal(bodies[0], payload) || !bytes.Equal(bodies[1], payload[4:]) {
		t.Errorf("bodies = [%q, %q]; want full then unacknowledged tail", bodies[0], bodies[1])
	}
}

func TestGCSClientUploadRetriesFinalChunkAfter308(t *testing.T) {
	fastGCSRetries(t)
	payload := []byte("final!")
	var mu sync.Mutex
	var ranges []string
	var bodies [][]byte
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		switch {
		case request.Method == http.MethodPost:
			writer.Header().Set("Location", "/session/final")
			writer.WriteHeader(http.StatusOK)
		case request.Method == http.MethodPut && request.URL.Path == "/session/final":
			body, _ := io.ReadAll(request.Body)
			mu.Lock()
			ranges = append(ranges, request.Header.Get("Content-Range"))
			bodies = append(bodies, body)
			attempt := len(ranges)
			mu.Unlock()
			if attempt == 1 {
				writer.Header().Set("Range", "bytes=0-2")
				writer.WriteHeader(http.StatusPermanentRedirect)
				return
			}
			writer.WriteHeader(http.StatusCreated)
		default:
			t.Errorf("unexpected request %s %s", request.Method, request.URL.String())
			writer.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()
	client := newTestGCSClient(server, "bucket", &staticTokenSource{token: "ok"})
	if err := client.upload(context.Background(), "vera-x.dump", bytes.NewReader(payload), int64(len(payload))); err != nil {
		t.Fatalf("upload: %v", err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(ranges) != 2 || ranges[0] != "bytes 0-5/6" || ranges[1] != "bytes 3-5/6" {
		t.Fatalf("ranges = %v; want final retry from byte 3", ranges)
	}
	if !bytes.Equal(bodies[1], payload[3:]) {
		t.Errorf("retry body = %q; want %q", bodies[1], payload[3:])
	}
}

func TestGCSClientUploadDoesNotFollow308Redirect(t *testing.T) {
	fastGCSRetries(t)
	payload := []byte("redirect")
	var redirectHits atomic.Int32
	var putCalls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		switch {
		case request.Method == http.MethodPost:
			writer.Header().Set("Location", "/session/redirect")
			writer.WriteHeader(http.StatusOK)
		case request.Method == http.MethodPut && request.URL.Path == "/session/redirect":
			_, _ = io.ReadAll(request.Body)
			if putCalls.Add(1) == 1 {
				writer.Header().Set("Location", "/redirect-target")
				writer.Header().Set("Range", "bytes=0-3")
				writer.WriteHeader(http.StatusPermanentRedirect)
				return
			}
			writer.WriteHeader(http.StatusOK)
		case request.URL.Path == "/redirect-target":
			redirectHits.Add(1)
			writer.WriteHeader(http.StatusOK)
		default:
			t.Errorf("unexpected request %s %s", request.Method, request.URL.String())
			writer.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()
	client := newTestGCSClient(server, "bucket", &staticTokenSource{token: "ok"})
	if err := client.upload(context.Background(), "vera-x.dump", bytes.NewReader(payload), int64(len(payload))); err != nil {
		t.Fatalf("upload: %v", err)
	}
	if redirectHits.Load() != 0 {
		t.Fatalf("redirect target hit %d times; 308 must not be followed", redirectHits.Load())
	}
	if putCalls.Load() != 2 {
		t.Errorf("session PUTs = %d; want 2", putCalls.Load())
	}
}

func TestGCSClientUploadCleansUpFailedSessionAndVerifiesLength(t *testing.T) {
	fastGCSRetries(t)
	t.Run("short body", func(t *testing.T) {
		var puts, deletes atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
			switch request.Method {
			case http.MethodPost:
				writer.Header().Set("Location", "/session/cleanup")
				writer.WriteHeader(http.StatusOK)
			case http.MethodPut:
				puts.Add(1)
				writer.WriteHeader(http.StatusOK)
			case http.MethodDelete:
				if request.URL.Path == "/session/cleanup" {
					deletes.Add(1)
				}
				writer.WriteHeader(http.StatusNoContent)
			}
		}))
		defer server.Close()
		client := newTestGCSClient(server, "bucket", &staticTokenSource{token: "ok"})
		if err := client.upload(context.Background(), "vera-x.dump", bytes.NewReader([]byte("1234")), 10); err == nil {
			t.Fatal("short body upload succeeded")
		}
		if puts.Load() != 0 {
			t.Errorf("PUTs = %d; want none for a short body", puts.Load())
		}
		if deletes.Load() != 1 {
			t.Errorf("DELETE cleanup calls = %d; want 1", deletes.Load())
		}
	})
	t.Run("excess body", func(t *testing.T) {
		var puts, deletes atomic.Int32
		server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
			switch request.Method {
			case http.MethodPost:
				writer.Header().Set("Location", "/session/cleanup")
				writer.WriteHeader(http.StatusOK)
			case http.MethodPut:
				puts.Add(1)
				writer.WriteHeader(http.StatusOK)
			case http.MethodDelete:
				if request.URL.Path == "/session/cleanup" {
					deletes.Add(1)
				}
				writer.WriteHeader(http.StatusNoContent)
			}
		}))
		defer server.Close()
		client := newTestGCSClient(server, "bucket", &staticTokenSource{token: "ok"})
		if err := client.upload(context.Background(), "vera-x.dump", bytes.NewReader([]byte("1234567890")), 4); err == nil || !strings.Contains(err.Error(), "exceeds") {
			t.Fatalf("excess body error = %v; want declared size mismatch", err)
		}
		if puts.Load() != 0 {
			t.Errorf("PUTs = %d; want none for excess bytes", puts.Load())
		}
		if deletes.Load() != 1 {
			t.Errorf("DELETE cleanup calls = %d; want 1", deletes.Load())
		}
	})
}

func TestGCSClientListRejectsRepeatedPageToken(t *testing.T) {
	fastGCSRetries(t)
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		calls.Add(1)
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(`{"items":[],"nextPageToken":"same-token"}`))
	}))
	defer server.Close()
	client := newTestGCSClient(server, "bucket", &staticTokenSource{token: "ok"})
	if _, err := client.listNewestDump(context.Background()); err == nil || !strings.Contains(err.Error(), "repeated page token") {
		t.Fatalf("list error = %v; want repeated page token rejection", err)
	}
	if calls.Load() != 2 {
		t.Errorf("list calls = %d; want 2 before rejecting loop", calls.Load())
	}
}

func testServiceAccountKeyPEM(t *testing.T) string {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate key: %v", err)
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatalf("marshal key: %v", err)
	}
	return string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
}

func writeTestServiceAccount(t *testing.T, keyPEM, tokenURL, email string) string {
	t.Helper()
	encoded, err := json.Marshal(map[string]string{
		"type":           "service_account",
		"project_id":     "vera-test",
		"private_key_id": "test-key",
		"private_key":    keyPEM,
		"client_email":   email,
		"client_id":      "1234567890",
		"auth_uri":       "https://accounts.google.com/o/oauth2/auth",
		"token_uri":      tokenURL,
	})
	if err != nil {
		t.Fatalf("encode credentials: %v", err)
	}
	path := filepath.Join(t.TempDir(), "service-account.json")
	if err := os.WriteFile(path, encoded, 0o600); err != nil {
		t.Fatalf("write credentials: %v", err)
	}
	return path
}

func testTokenServer(t *testing.T, token string) (*httptest.Server, *atomic.Int32) {
	t.Helper()
	var calls atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		calls.Add(1)
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(`{"access_token":"` + token + `","token_type":"Bearer","expires_in":3600}`))
	}))
	t.Cleanup(server.Close)
	return server, &calls
}

func TestGCSClientTokenSourceIsDetachedAndCacheTracksCredentials(t *testing.T) {
	keyPEM := testServiceAccountKeyPEM(t)
	tokenServerA, callsA := testTokenServer(t, "token-a")
	tokenServerB, callsB := testTokenServer(t, "token-b")
	pathA := writeTestServiceAccount(t, keyPEM, tokenServerA.URL, "a@vera.test")
	pathB := writeTestServiceAccount(t, keyPEM, tokenServerB.URL, "b@vera.test")
	t.Setenv("GOOGLE_APPLICATION_CREDENTIALS", pathA)
	apiServer := &Server{}
	requestCtx, cancel := context.WithCancel(context.Background())
	cancel()
	clientA, err := apiServer.gcsClient(requestCtx, "bucket")
	if err != nil {
		t.Fatalf("gcsClient: %v", err)
	}
	tokenA, err := clientA.token(context.Background())
	if err != nil {
		t.Fatalf("token after canceled first request: %v", err)
	}
	if tokenA != "token-a" {
		t.Errorf("token = %q; want token-a", tokenA)
	}
	cached, err := apiServer.gcsClient(context.Background(), "bucket")
	if err != nil {
		t.Fatalf("gcsClient cached: %v", err)
	}
	if cached != clientA {
		t.Error("same bucket and credentials did not reuse the cached client")
	}
	if _, err := clientA.token(context.Background()); err != nil {
		t.Fatalf("subsequent token call after canceled first request: %v", err)
	}
	t.Setenv("GOOGLE_APPLICATION_CREDENTIALS", pathB)
	clientB, err := apiServer.gcsClient(context.Background(), "bucket")
	if err != nil {
		t.Fatalf("gcsClient changed credentials: %v", err)
	}
	if clientB == clientA {
		t.Fatal("credential change reused the stale cached token source")
	}
	tokenB, err := clientB.token(context.Background())
	if err != nil {
		t.Fatalf("token with new credentials: %v", err)
	}
	if tokenB != "token-b" {
		t.Errorf("token = %q; want token-b", tokenB)
	}
	if callsA.Load() == 0 || callsB.Load() == 0 {
		t.Errorf("token calls = (%d, %d); want both credential servers exercised", callsA.Load(), callsB.Load())
	}
}
