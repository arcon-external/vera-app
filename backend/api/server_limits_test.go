package api

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v4"

	"vera-app/backend/store"
)

func TestDefaultJSONRoutesRejectBodiesOver8MiB(t *testing.T) {
	server := NewServer(nil, nil, nil)
	request := httptest.NewRequest(http.MethodPost, "/v1/auth/login", strings.NewReader("{}"))
	request.ContentLength = 8<<20 + 1
	request.Header.Set("Content-Type", "application/json")
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized login body = %d; want 413", recorder.Code)
	}
}

func TestVerifyRouteKeeps4KBodyLimit(t *testing.T) {
	server := NewServer(nil, nil, nil)
	request := httptest.NewRequest(http.MethodPost, "/verify", strings.NewReader("x"))
	request.ContentLength = 4<<10 + 1
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized verify body = %d; want 413", recorder.Code)
	}
}

func TestBodyLimitSkipsStreamingUploadRoutes(t *testing.T) {
	for _, path := range []string{
		"/v1/admin/backup/restore",
		"/v1/purchase-orders/7/document",
		"/verify",
	} {
		request := httptest.NewRequest(http.MethodPost, path, nil)
		context := echo.New().NewContext(request, httptest.NewRecorder())
		if !skipDefaultBodyLimit(context) {
			t.Errorf("skipDefaultBodyLimit(%s) = false; want true", path)
		}
	}
	request := httptest.NewRequest(http.MethodPost, "/v1/quotations/export", nil)
	context := echo.New().NewContext(request, httptest.NewRecorder())
	if skipDefaultBodyLimit(context) {
		t.Error("skipDefaultBodyLimit(exports) = true; want default 8MiB limit")
	}
}

func streamingMultipartRequest(t *testing.T, path, fieldName, filename string, dataSize int64, chunked bool) *http.Request {
	t.Helper()
	writer := multipart.NewWriter(io.Discard)
	boundary := writer.Boundary()
	prefix := "--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + fieldName + "\"; filename=\"" + filename + "\"\r\nContent-Type: application/octet-stream\r\n\r\n"
	suffix := "\r\n--" + boundary + "--\r\n"
	total := int64(len(prefix)) + dataSize + int64(len(suffix))
	body := io.MultiReader(strings.NewReader(prefix), io.LimitReader(zeroReader{}, dataSize), strings.NewReader(suffix))
	request := httptest.NewRequest(http.MethodPost, path, body)
	if chunked {
		request.ContentLength = -1
		request.TransferEncoding = []string{"chunked"}
	} else {
		request.ContentLength = total
	}
	request.Header.Set("Content-Type", "multipart/form-data; boundary="+boundary)
	return request
}

func TestPurchaseOrderDocumentUploadLimitReturnsStructured413(t *testing.T) {
	server, token := testQuotationServer(t, "vera_api_limits_po_document")
	limit := store.MaxPurchaseOrderDocumentBytes + (1 << 20)
	for _, chunked := range []bool{false, true} {
		name := "known content length"
		if chunked {
			name = "chunked"
		}
		t.Run(name, func(t *testing.T) {
			request := streamingMultipartRequest(t,
				"/v1/purchase-orders/7/document", "document", "huge.pdf", limit+1024, chunked)
			request.Header.Set("Authorization", "Bearer "+token)
			recorder := httptest.NewRecorder()
			server.ServeHTTP(recorder, request)
			if recorder.Code != http.StatusRequestEntityTooLarge {
				t.Fatalf("oversized PO upload = %d; want 413 (%s)", recorder.Code, recorder.Body.String())
			}
			var payload map[string]any
			if err := json.Unmarshal(recorder.Body.Bytes(), &payload); err != nil {
				t.Fatalf("decode response: %v (%s)", err, recorder.Body.String())
			}
			if code, _ := payload["code"].(string); code != "po_document_too_large" {
				t.Errorf("code = %q; want po_document_too_large (body %s)", code, recorder.Body.String())
			}
			if message, _ := payload["error"].(string); !strings.Contains(message, "20 MB") {
				t.Errorf("error = %q; want the 20 MB explanation", message)
			}
		})
	}
}

func TestOversizedRestoreReturnsStructured422(t *testing.T) {
	server, _, token := adminTestSetup(t, "vera_api_limits_restore")
	previous := maxRestoreBytes
	maxRestoreBytes = 1024
	t.Cleanup(func() { maxRestoreBytes = previous })
	dump := append([]byte("PGDMP"), bytes.Repeat([]byte("x"), 2048)...)
	for _, chunked := range []bool{false, true} {
		name := "known content length"
		if chunked {
			name = "chunked"
		}
		t.Run(name, func(t *testing.T) {
			body, contentType := multipartDump(t, "dump", "huge.dump", dump)
			request := httptest.NewRequest(http.MethodPost, "/v1/admin/backup/restore", body)
			if chunked {
				request.ContentLength = -1
				request.TransferEncoding = []string{"chunked"}
			}
			request.Header.Set("Content-Type", contentType)
			request.Header.Set("Authorization", "Bearer "+token)
			recorder := httptest.NewRecorder()
			server.ServeHTTP(recorder, request)
			if recorder.Code != http.StatusUnprocessableEntity {
				t.Fatalf("oversized restore = %d; want 422 (%s)", recorder.Code, recorder.Body.String())
			}
			var payload map[string]any
			if err := json.Unmarshal(recorder.Body.Bytes(), &payload); err != nil {
				t.Fatalf("decode response: %v (%s)", err, recorder.Body.String())
			}
			if message, _ := payload["error"].(string); message != "backup file exceeds 512MB" {
				t.Errorf("error = %q; want backup file exceeds 512MB", message)
			}
		})
	}
}
