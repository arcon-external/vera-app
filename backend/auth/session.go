package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"time"
)

const (
	SessionLifetimeStandard   = 8 * time.Hour
	SessionAbsoluteStandard   = 7 * 24 * time.Hour
	SessionLifetimeRemembered = 30 * 24 * time.Hour
	SessionAbsoluteRemembered = 90 * 24 * time.Hour
	tokenBytes                = 32
)

func NewSessionToken() (token, hash string, err error) {
	raw := make([]byte, tokenBytes)
	if _, err := rand.Read(raw); err != nil {
		return "", "", fmt.Errorf("generate session token: %w", err)
	}
	token = base64.RawURLEncoding.EncodeToString(raw)
	return token, HashSessionToken(token), nil
}

func HashSessionToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func IsSessionExpired(expiresAt, now time.Time) bool {
	return !expiresAt.After(now)
}
