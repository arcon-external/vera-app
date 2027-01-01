//go:build (!dev || production) && !staging

package auth

const (
	keyringService = "vera-app"
	keyringAccount = "session"
)
