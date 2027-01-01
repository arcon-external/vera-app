package backend

import (
	"strings"
	"sync"

	"vera-app/backend/auth"
)

var (
	environmentMu      sync.RWMutex
	appEnvironmentName = "production"
)

func ConfigureEnvironment(env string) {
	normalized := normalizeEnvironment(env)
	environmentMu.Lock()
	appEnvironmentName = normalized
	environmentMu.Unlock()
	switch normalized {
	case "staging":
		auth.SetSessionAccount("session.staging")
	case "dev":
		auth.SetSessionAccount("session.dev")
	default:
		auth.SetSessionAccount("session")
	}
}

func currentEnvironment() string {
	environmentMu.RLock()
	env := appEnvironmentName
	environmentMu.RUnlock()
	return env
}

func normalizeEnvironment(env string) string {
	switch strings.ToLower(strings.TrimSpace(env)) {
	case "staging":
		return "staging"
	case "dev", "development":
		return "dev"
	default:
		return "production"
	}
}

func appConfigDirName() string {
	if currentEnvironment() == "staging" {
		return "vera-staging"
	}
	return "vera"
}
