package auth

import (
	"fmt"

	"github.com/zalando/go-keyring"
)

var (
	keyringSet    = keyring.Set
	keyringGet    = keyring.Get
	keyringDelete = keyring.Delete
)

func SaveSessionToken(token string) error {
	if err := keyringSet(keyringService, keyringAccount, token); err != nil {
		return fmt.Errorf("save session token: %w", err)
	}
	return nil
}

func LoadSessionToken() (string, error) {
	token, err := keyringGet(keyringService, keyringAccount)
	if err != nil {
		if err == keyring.ErrNotFound {
			return "", nil
		}
		return "", fmt.Errorf("load session token: %w", err)
	}
	return token, nil
}

func DeleteSessionToken() error {
	if err := keyringDelete(keyringService, keyringAccount); err != nil {
		if err == keyring.ErrNotFound {
			return nil
		}
		return fmt.Errorf("delete session token: %w", err)
	}
	return nil
}
