package auth

import (
	"fmt"
	"sync"

	"github.com/zalando/go-keyring"
)

var (
	keyringSet    = keyring.Set
	keyringGet    = keyring.Get
	keyringDelete = keyring.Delete

	sessionAccountMu       sync.RWMutex
	sessionAccountOverride string
)

func SetSessionAccount(account string) {
	sessionAccountMu.Lock()
	sessionAccountOverride = account
	sessionAccountMu.Unlock()
}

func effectiveSessionAccount() string {
	sessionAccountMu.RLock()
	account := sessionAccountOverride
	sessionAccountMu.RUnlock()
	if account == "" {
		return keyringAccount
	}
	return account
}

func SaveSessionToken(token string) error {
	if err := keyringSet(keyringService, effectiveSessionAccount(), token); err != nil {
		return fmt.Errorf("save session token: %w", err)
	}
	return nil
}

func LoadSessionToken() (string, error) {
	token, err := keyringGet(keyringService, effectiveSessionAccount())
	if err != nil {
		if err == keyring.ErrNotFound {
			return "", nil
		}
		return "", fmt.Errorf("load session token: %w", err)
	}
	return token, nil
}

func DeleteSessionToken() error {
	if err := keyringDelete(keyringService, effectiveSessionAccount()); err != nil {
		if err == keyring.ErrNotFound {
			return nil
		}
		return fmt.Errorf("delete session token: %w", err)
	}
	return nil
}
