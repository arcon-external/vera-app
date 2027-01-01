//go:build staging && !dev

package auth

import "testing"

func TestKeyringIdentityStaging(t *testing.T) {
	if keyringService != "vera-app" {
		t.Fatalf("keyringService = %q; want \"vera-app\"", keyringService)
	}
	if keyringAccount != "session.staging" {
		t.Fatalf("keyringAccount = %q; want \"session.staging\"", keyringAccount)
	}
	if keyringAccount == "session" {
		t.Fatal("staging build still shares the production keychain account")
	}
}

func TestKeyringStagingOperationsUseStagingAccount(t *testing.T) {
	savedSet, savedGet, savedDelete := keyringSet, keyringGet, keyringDelete
	t.Cleanup(func() { keyringSet, keyringGet, keyringDelete = savedSet, savedGet, savedDelete })
	SetSessionAccount("")
	t.Cleanup(func() { SetSessionAccount("") })

	type call struct{ operation, service, account string }
	var calls []call
	record := func(operation, service, account string) {
		calls = append(calls, call{operation, service, account})
	}
	keyringSet = func(service, account, secret string) error {
		record("set", service, account)
		return nil
	}
	keyringGet = func(service, account string) (string, error) {
		record("get", service, account)
		return "stored-token", nil
	}
	keyringDelete = func(service, account string) error {
		record("delete", service, account)
		return nil
	}

	if err := SaveSessionToken("token"); err != nil {
		t.Fatalf("SaveSessionToken error: %v", err)
	}
	if token, err := LoadSessionToken(); err != nil || token != "stored-token" {
		t.Fatalf("LoadSessionToken = %q, %v", token, err)
	}
	if err := DeleteSessionToken(); err != nil {
		t.Fatalf("DeleteSessionToken error: %v", err)
	}

	if len(calls) != 3 {
		t.Fatalf("keyring calls = %d; want 3 (set, get, delete)", len(calls))
	}
	for _, call := range calls {
		if call.service != "vera-app" || call.account != "session.staging" {
			t.Fatalf("%s used %q/%q; want vera-app/session.staging", call.operation, call.service, call.account)
		}
	}
}
