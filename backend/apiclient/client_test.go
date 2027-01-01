package apiclient

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func stubServer(t *testing.T, handler http.HandlerFunc) (*Client, *[]http.Request) {
	t.Helper()
	var seen []http.Request
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		seen = append(seen, *request.Clone(request.Context()))
		handler(writer, request)
	}))
	t.Cleanup(server.Close)
	return New(server.URL, func() string { return "test-token" }), &seen
}

func TestClientSendsBearerToken(t *testing.T) {
	client, seen := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(`{"status":"ok"}`))
	})
	if err := client.Health(); err != nil {
		t.Fatalf("Health failed: %v", err)
	}
	if len(*seen) != 1 {
		t.Fatalf("requests = %d; want 1", len(*seen))
	}
	if got := (*seen)[0].Header.Get("Authorization"); got != "Bearer test-token" {
		t.Errorf("Authorization = %q; want Bearer test-token", got)
	}
}

func TestClientSurfacesThe401CodeWithoutClearingAnything(t *testing.T) {
	client, _ := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		writer.WriteHeader(http.StatusUnauthorized)
		_, _ = writer.Write([]byte(`{"error":"session expired","code":"session_expired"}`))
	})
	err := client.Health()
	if err == nil {
		t.Fatal("expected error on 401")
	}
	if got := StatusOf(err); got != http.StatusUnauthorized {
		t.Errorf("StatusOf = %d; want 401", got)
	}
	if got := CodeOf(err); got != "session_expired" {
		t.Errorf("CodeOf = %q; want session_expired", got)
	}
}

func TestIsTransportDistinguishesAnUnansweredRequest(t *testing.T) {
	unreachable := New("http://127.0.0.1:1", func() string { return "" })
	if err := unreachable.Health(); err == nil {
		t.Fatal("expected a network error")
	} else if !IsTransport(err) {
		t.Errorf("IsTransport(%v) = false; want true for a request that never reached the server", err)
	}

	client, _ := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		writer.WriteHeader(http.StatusServiceUnavailable)
	})
	if err := client.Health(); err == nil {
		t.Fatal("expected a server error")
	} else if IsTransport(err) {
		t.Errorf("IsTransport(%v) = true; want false when the server answered", err)
	}
}

func TestClientSurfacesFriendlyNetworkError(t *testing.T) {
	client := New("http://127.0.0.1:1", func() string { return "" })
	if err := client.Health(); err == nil {
		t.Fatal("expected network error")
	} else if got := err.Error(); got == "" || len(got) > 200 {
		t.Errorf("error = %q; want short friendly message", got)
	}
}

func TestClientDecodesTypedResponses(t *testing.T) {
	client, _ := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		writer.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(writer).Encode(map[string]any{
			"id": 7, "quoteNumber": "15020007", "revision": 1, "grandTotal": 261000,
		})
	})
	var response struct {
		ID          int64  `json:"id"`
		QuoteNumber string `json:"quoteNumber"`
		Revision    int16  `json:"revision"`
		GrandTotal  uint64 `json:"grandTotal"`
	}
	if err := client.Get("/v1/quotations/7", &response); err != nil {
		t.Fatalf("Get failed: %v", err)
	}
	if response.QuoteNumber != "15020007" || response.GrandTotal != 261000 {
		t.Errorf("response = %+v; want quote 15020007 grand 261000", response)
	}
}

func TestStatusOfReadsTheCodeBack(t *testing.T) {
	client, _ := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		writer.WriteHeader(http.StatusNotFound)
		_, _ = writer.Write([]byte(`{"error":"quotation not found"}`))
	})

	err := client.Get("/v1/quotations/9", nil)
	if err == nil {
		t.Fatal("expected an error on 404")
	}
	if got := StatusOf(err); got != http.StatusNotFound {
		t.Errorf("StatusOf = %d; want %d", got, http.StatusNotFound)
	}
	if err.Error() != "quotation not found" {
		t.Errorf("error = %q; want the server's message", err.Error())
	}
}

func TestStatusOfIsZeroWithoutAResponse(t *testing.T) {
	client := New("http://127.0.0.1:1", func() string { return "" })
	err := client.Get("/v1/quotations/9", nil)
	if err == nil {
		t.Fatal("expected a network error")
	}
	if got := StatusOf(err); got != 0 {
		t.Errorf("StatusOf = %d; want 0 when the server never answered", got)
	}
}

func TestStatusOfSurvivesWrapping(t *testing.T) {
	wrapped := fmt.Errorf("export quotation: %w", &StatusError{
		StatusCode: http.StatusUnprocessableEntity,
		Message:    "subject is required",
	})
	if got := StatusOf(wrapped); got != http.StatusUnprocessableEntity {
		t.Errorf("StatusOf(wrapped) = %d; want %d", got, http.StatusUnprocessableEntity)
	}
}

func TestStatusErrorMarshalsAsTheDesktopReadsIt(t *testing.T) {
	raw, err := json.Marshal(&StatusError{StatusCode: 404, Message: "quotation not found"})
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}

	var asObject map[string]any
	if err := json.Unmarshal(raw, &asObject); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if asObject["message"] != "quotation not found" {
		t.Errorf("marshalled as %s; the desktop reads `message` and would find %v",
			raw, asObject["message"])
	}
	if _, present := asObject["StatusCode"]; present {
		t.Errorf("marshalled as %s; the status code belongs to Go callers, not the wire", raw)
	}
}

func TestPostFormPostsAForm(t *testing.T) {
	var (
		contentType string
		auth        string
		form        url.Values
	)
	client, _ := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		contentType = request.Header.Get("Content-Type")
		auth = request.Header.Get("Authorization")
		_ = request.ParseForm()
		form = request.PostForm
		_, _ = writer.Write([]byte(`<div class="verdict verdict-valid">`))
	})

	body, err := client.PostForm("/verify", map[string]string{"id": "abc123", "amount": "62100000"})
	if err != nil {
		t.Fatalf("PostForm: %v", err)
	}
	if !strings.Contains(body, "verdict-valid") {
		t.Errorf("body = %q; want the raw page back, not a decoded object", body)
	}
	if contentType != "application/x-www-form-urlencoded" {
		t.Errorf("Content-Type = %q; want form encoding", contentType)
	}
	if auth != "Bearer test-token" {
		t.Errorf("Authorization = %q; want the token attached like every other call", auth)
	}
	if form.Get("id") != "abc123" || form.Get("amount") != "62100000" {
		t.Errorf("form = %v; want both fields sent", form)
	}
}

func TestPostFormReadsTheNotFoundPage(t *testing.T) {
	client, _ := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		writer.WriteHeader(http.StatusNotFound)
		_, _ = writer.Write([]byte(`<div class="verdict verdict-notfound">`))
	})

	body, err := client.PostForm("/verify", map[string]string{"id": "00000000"})
	if err != nil {
		t.Fatalf("PostForm returned an error for a page it should have read: %v", err)
	}
	if !strings.Contains(body, "verdict-notfound") {
		t.Errorf("body = %q; want the not-found page", body)
	}
}

func TestConflictOfReadsTheStaleSaveBody(t *testing.T) {
	client, _ := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		writer.Header().Set("Content-Type", "application/json")
		writer.WriteHeader(http.StatusConflict)
		_, _ = writer.Write([]byte(`{
			"error": "purchase order was saved since it was loaded: Budi Santoso saved version 4",
			"code": "po_version_conflict",
			"currentVersion": 4,
			"currentState": "draft",
			"updatedBy": 9,
			"updatedByName": "Budi Santoso",
			"updatedAt": "2026-10-21T08:30:00+07:00"
		}`))
	})
	err := client.Put("/v1/purchase-orders/7", map[string]any{"expectedVersion": 3}, nil)
	if StatusOf(err) != http.StatusConflict {
		t.Fatalf("StatusOf = %d; want 409", StatusOf(err))
	}
	conflict := ConflictOf(err)
	if conflict == nil {
		t.Fatal("ConflictOf = nil; want the conflict details")
	}
	if conflict.CurrentVersion != 4 || conflict.CurrentState != "draft" ||
		conflict.UpdatedBy != 9 || conflict.UpdatedByName != "Budi Santoso" ||
		conflict.UpdatedAt != "2026-10-21T08:30:00+07:00" {
		t.Errorf("conflict = %+v; want version 4 by Budi Santoso", conflict)
	}
	if err.Error() == "" || !strings.Contains(err.Error(), "version 4") {
		t.Errorf("message = %q; want the server's sentence", err.Error())
	}
}

func TestConflictOfIgnoresOtherRefusals(t *testing.T) {
	client, _ := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		writer.WriteHeader(http.StatusUnprocessableEntity)
		_, _ = writer.Write([]byte(`{"error":"a correction needs a reason","code":"po_correction_reason_required"}`))
	})
	err := client.Post("/v1/purchase-orders/7/correction", map[string]any{}, nil)
	if StatusOf(err) != http.StatusUnprocessableEntity {
		t.Fatalf("StatusOf = %d; want 422", StatusOf(err))
	}
	if conflict := ConflictOf(err); conflict != nil {
		t.Errorf("ConflictOf = %+v; want nil for a non-conflict refusal", conflict)
	}
}

func TestCodeOfReadsTheRefusalCode(t *testing.T) {
	client, _ := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		writer.WriteHeader(http.StatusConflict)
		_, _ = writer.Write([]byte(`{"error":"only a draft can be edited","code":"po_not_draft"}`))
	})
	err := client.Put("/v1/purchase-orders/7", map[string]any{"expectedVersion": 5}, nil)
	if StatusOf(err) != http.StatusConflict {
		t.Fatalf("StatusOf = %d; want 409", StatusOf(err))
	}
	if code := CodeOf(err); code != "po_not_draft" {
		t.Errorf("CodeOf = %q; want po_not_draft", code)
	}
	if conflict := ConflictOf(err); conflict != nil {
		t.Errorf("ConflictOf = %+v; want nil: this is a state refusal, not a version conflict", conflict)
	}
	if code := CodeOf(fmt.Errorf("wrapped: %w", err)); code != "po_not_draft" {
		t.Errorf("CodeOf on a wrapped error = %q; want po_not_draft", code)
	}
}

func TestCodeOfIsEmptyWithoutARefusalCode(t *testing.T) {
	if code := CodeOf(fmt.Errorf("network unreachable")); code != "" {
		t.Errorf("CodeOf = %q; want empty for a non-response error", code)
	}
}

func TestDecodeStatusErrorReadsQuotationExpiredDetails(t *testing.T) {
	client, _ := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		writer.WriteHeader(http.StatusConflict)
		_, _ = writer.Write([]byte(`{"error":"this quotation has passed its validity date","code":"quotation_expired","validUntil":"2026-03-31","daysPastValidity":4}`))
	})
	err := client.Put("/v1/purchase-orders/7", map[string]any{"expectedVersion": 5}, nil)
	if err == nil {
		t.Fatal("expected a conflict error")
	}
	if StatusOf(err) != http.StatusConflict || CodeOf(err) != "quotation_expired" {
		t.Fatalf("status/code = %d/%q; want 409/quotation_expired", StatusOf(err), CodeOf(err))
	}
	expired := ExpiredOf(err)
	if expired == nil {
		t.Fatal("ExpiredOf = nil; want decoded expiry details")
	}
	if expired.ValidUntil != "2026-03-31" || expired.DaysPastValidity != 4 {
		t.Errorf("expired = %+v; want 2026-03-31 four days past", expired)
	}
	if CodeOf(fmt.Errorf("wrapped: %w", err)) != "quotation_expired" {
		t.Error("wrapped CodeOf lost quotation_expired")
	}
	if wrapped := ExpiredOf(fmt.Errorf("wrapped: %w", err)); wrapped == nil ||
		wrapped.DaysPastValidity != 4 {
		t.Errorf("wrapped ExpiredOf = %+v; want four days past", wrapped)
	}
}

func TestExpiredOfIgnoresClosedAndOtherRefusals(t *testing.T) {
	client, _ := stubServer(t, func(writer http.ResponseWriter, request *http.Request) {
		writer.WriteHeader(http.StatusConflict)
		_, _ = writer.Write([]byte(`{"error":"this quotation is closed","code":"quotation_closed"}`))
	})
	err := client.Put("/v1/purchase-orders/7", map[string]any{}, nil)
	if ExpiredOf(err) != nil {
		t.Errorf("ExpiredOf on quotation_closed = %+v; want nil", ExpiredOf(err))
	}
	if CodeOf(err) != "quotation_closed" {
		t.Errorf("CodeOf = %q; want quotation_closed", CodeOf(err))
	}
}
