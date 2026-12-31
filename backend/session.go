package backend

import (
	"os"
	"sync"

	"vera-app/backend/auth"
)

var (
	sessionMu    sync.RWMutex
	sessionToken string
)

var (
	keyringSave   = auth.SaveSessionToken
	keyringLoad   = auth.LoadSessionToken
	keyringDelete = auth.DeleteSessionToken
)

func keyringDisabled() bool {
	return os.Getenv("VERA_NO_KEYRING") == "1"
}

func SetSessionToken(token string) error {
	setSessionTokenMemory(token)
	if keyringDisabled() {
		return nil
	}
	return keyringSave(token)
}

func setSessionTokenMemory(token string) {
	sessionMu.Lock()
	sessionToken = token
	sessionMu.Unlock()
}

func forgetKeyringToken() error {
	if keyringDisabled() {
		return nil
	}
	return keyringDelete()
}

func SessionToken() string {
	sessionMu.RLock()
	token := sessionToken
	sessionMu.RUnlock()
	if token != "" {
		return token
	}
	if keyringDisabled() {
		return ""
	}
	stored, err := keyringLoad()
	if err != nil || stored == "" {
		return ""
	}
	sessionMu.Lock()
	sessionToken = stored
	sessionMu.Unlock()
	return stored
}

func ClearSessionToken() error {
	setSessionTokenMemory("")
	if keyringDisabled() {
		return nil
	}
	return keyringDelete()
}
