package auth

import "testing"

func TestSetSessionAccountIsolatesKeyringCalls(t *testing.T) {
	savedSet, savedGet, savedDelete := keyringSet, keyringGet, keyringDelete
	t.Cleanup(func() { keyringSet, keyringGet, keyringDelete = savedSet, savedGet, savedDelete })
	SetSessionAccount("")
	t.Cleanup(func() { SetSessionAccount("") })

	var accounts []string
	keyringSet = func(service, account, secret string) error {
		accounts = append(accounts, account)
		return nil
	}
	keyringGet = func(service, account string) (string, error) {
		accounts = append(accounts, account)
		return "", nil
	}
	keyringDelete = func(service, account string) error {
		accounts = append(accounts, account)
		return nil
	}

	SetSessionAccount("session.staging")
	if err := SaveSessionToken("token"); err != nil {
		t.Fatalf("SaveSessionToken error: %v", err)
	}
	if _, err := LoadSessionToken(); err != nil {
		t.Fatalf("LoadSessionToken error: %v", err)
	}
	if err := DeleteSessionToken(); err != nil {
		t.Fatalf("DeleteSessionToken error: %v", err)
	}

	if len(accounts) != 3 {
		t.Fatalf("keyring calls = %d; want 3", len(accounts))
	}
	for _, account := range accounts {
		if account != "session.staging" {
			t.Fatalf("keyring account = %q; want session.staging", account)
		}
	}
}
