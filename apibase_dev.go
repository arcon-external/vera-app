//go:build dev && !production && !bindings

package main

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strings"
)

const (
	devAPIURLVariable = "VERA_API_URL"
	devEnvFile        = ".env"
)

func apiBaseURL() (string, error) {
	return resolveDevAPIBaseURL(os.Getenv, devEnvFile)
}

func appEnvironment() string {
	return "dev"
}

func appTitle() string {
	return "Vera (Dev)"
}

func resolveDevAPIBaseURL(getenv func(string) string, path string) (string, error) {
	raw := strings.TrimSpace(getenv(devAPIURLVariable))
	if raw == "" {
		fromFile, err := readAllowlistedAPIURL(path)
		if err != nil {
			return "", err
		}
		raw = fromFile
	}
	if raw == "" {
		return "", fmt.Errorf("configure development API endpoint: %s is not set in the environment or %s", devAPIURLVariable, path)
	}
	if err := validateDevAPIBaseURL(raw); err != nil {
		return "", err
	}
	return strings.TrimRight(raw, "/"), nil
}

func readAllowlistedAPIURL(path string) (string, error) {
	content, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", nil
		}
		return "", fmt.Errorf("read development API configuration %s: %w", path, err)
	}
	value := ""
	for _, line := range strings.Split(string(content), "\n") {
		key, parsed, ok := parseEnvLine(line)
		if ok && key == devAPIURLVariable {
			value = parsed
		}
	}
	return value, nil
}

func parseEnvLine(line string) (key, value string, ok bool) {
	line = strings.TrimSpace(line)
	if line == "" || strings.HasPrefix(line, "#") {
		return "", "", false
	}
	line = strings.TrimSpace(strings.TrimPrefix(line, "export "))
	separator := strings.IndexByte(line, '=')
	if separator <= 0 {
		return "", "", false
	}
	key = strings.TrimSpace(line[:separator])
	value = strings.TrimSpace(line[separator+1:])
	if len(value) >= 2 {
		first, last := value[0], value[len(value)-1]
		if (first == '"' && last == '"') || (first == '\'' && last == '\'') {
			value = value[1 : len(value)-1]
		}
	}
	return key, value, true
}

func validateDevAPIBaseURL(raw string) error {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Host == "" {
		return fmt.Errorf("configure development API endpoint: %s must be a valid http(s) URL", devAPIURLVariable)
	}
	if parsed.User != nil {
		return fmt.Errorf("configure development API endpoint: %s must not contain credentials", devAPIURLVariable)
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return fmt.Errorf("configure development API endpoint: %s must use http or https", devAPIURLVariable)
	}
	switch strings.ToLower(parsed.Hostname()) {
	case "localhost", "127.0.0.1", "::1":
		return nil
	}
	return fmt.Errorf("configure development API endpoint: %s must point at a loopback host (localhost, 127.0.0.1 or ::1)", devAPIURLVariable)
}
