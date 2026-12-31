package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestExtractionRoutesAreGone(t *testing.T) {
	server := NewServer(nil, nil, nil)
	for _, route := range server.echo.Routes() {
		if strings.Contains(route.Path, "extraction") {
			t.Fatalf("%s %s is still registered; the extraction surface is deleted (#504)",
				route.Method, route.Path)
		}
	}
	for _, route := range []struct {
		method string
		path   string
	}{
		{http.MethodGet, "/v1/purchase-orders/extraction/availability"},
		{http.MethodPost, "/v1/purchase-orders/1/extractions"},
		{http.MethodGet, "/v1/purchase-orders/1/extractions/latest"},
	} {
		t.Run(route.method+" "+route.path, func(t *testing.T) {
			request := httptest.NewRequest(route.method, route.path, nil)
			recorder := httptest.NewRecorder()
			server.ServeHTTP(recorder, request)
			if recorder.Code != http.StatusNotFound {
				t.Fatalf("%s %s = %d; want 404; the extraction surface is deleted (#504)",
					route.method, route.path, recorder.Code)
			}
		})
	}
}
