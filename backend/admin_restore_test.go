package backend

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"vera-app/backend/apiclient"
)

func TestDeleteCompanySendsConfirmation(t *testing.T) {
	t.Setenv("VERA_NO_KEYRING", "1")
	var got struct {
		ConfirmName string `json:"confirmName"`
		Password    string `json:"password"`
	}
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodPost || request.URL.Path != "/v1/admin/company/delete" {
			t.Errorf("request = %s %s; want POST /v1/admin/company/delete", request.Method, request.URL.Path)
		}
		if err := json.NewDecoder(request.Body).Decode(&got); err != nil {
			t.Errorf("decode request: %v", err)
		}
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(`{"deleted":true,"organizationId":"org-1","organizationName":"PT Arcon","storageWarning":"objects left in bucket"}`))
	}))
	t.Cleanup(server.Close)

	previous := apiClient
	ConfigureAPI(apiclient.New(server.URL, SessionToken))
	t.Cleanup(func() { apiClient = previous })
	if err := SetSessionToken("test-token"); err != nil {
		t.Fatalf("set test session: %v", err)
	}
	t.Cleanup(func() { _ = ClearSessionToken() })

	result, err := NewAdminAPI().DeleteCompany("PT Arcon", "secret-password")
	if err != nil {
		t.Fatalf("DeleteCompany failed: %v", err)
	}
	if got.ConfirmName != "PT Arcon" || got.Password != "secret-password" {
		t.Errorf("request body = %+v; want confirmName and password", got)
	}
	if !result.Deleted || result.OrganizationID != "org-1" || result.OrganizationName != "PT Arcon" || result.StorageWarning != "objects left in bucket" {
		t.Errorf("result = %+v; want decoded company delete response", result)
	}
}

func TestDeleteUserReturnsRemovedEmail(t *testing.T) {
	t.Setenv("VERA_NO_KEYRING", "1")
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.Method != http.MethodDelete || request.URL.Path != "/v1/admin/users/42" {
			t.Errorf("request = %s %s; want DELETE /v1/admin/users/42", request.Method, request.URL.Path)
		}
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(`{"email":"gone@example.com"}`))
	}))
	t.Cleanup(server.Close)

	previous := apiClient
	ConfigureAPI(apiclient.New(server.URL, SessionToken))
	t.Cleanup(func() { apiClient = previous })
	if err := SetSessionToken("test-token"); err != nil {
		t.Fatalf("set test session: %v", err)
	}
	t.Cleanup(func() { _ = ClearSessionToken() })

	email, err := NewAdminAPI().DeleteUser(42)
	if err != nil {
		t.Fatalf("DeleteUser failed: %v", err)
	}
	if email != "gone@example.com" {
		t.Errorf("email = %q; want gone@example.com", email)
	}
}

func TestRedeemInviteReturnsEmail(t *testing.T) {
	t.Setenv("VERA_NO_KEYRING", "1")
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		if request.URL.Path != "/v1/auth/redeem" {
			t.Errorf("path = %s; want /v1/auth/redeem", request.URL.Path)
		}
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(`{"status":"ok","email":"newbie@example.com"}`))
	}))
	t.Cleanup(server.Close)

	previous := apiClient
	ConfigureAPI(apiclient.New(server.URL, SessionToken))
	t.Cleanup(func() { apiClient = previous })

	email, err := NewAuthAPI().RedeemInvite("some-token", "a-long-enough-password")
	if err != nil {
		t.Fatalf("RedeemInvite failed: %v", err)
	}
	if email != "newbie@example.com" {
		t.Errorf("email = %q; want newbie@example.com", email)
	}
}

func TestRedeemInviteToleratesOldServer(t *testing.T) {
	t.Setenv("VERA_NO_KEYRING", "1")
	server := httptest.NewServer(http.HandlerFunc(func(writer http.ResponseWriter, request *http.Request) {
		writer.Header().Set("Content-Type", "application/json")
		_, _ = writer.Write([]byte(`{"status":"ok"}`))
	}))
	t.Cleanup(server.Close)

	previous := apiClient
	ConfigureAPI(apiclient.New(server.URL, SessionToken))
	t.Cleanup(func() { apiClient = previous })

	email, err := NewAuthAPI().RedeemInvite("some-token", "a-long-enough-password")
	if err != nil {
		t.Fatalf("ok-without-email must succeed, got: %v", err)
	}
	if email != "" {
		t.Errorf("email = %q; want empty (generic success)", email)
	}
}
