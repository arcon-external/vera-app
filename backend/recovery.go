package backend

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

const (
	recoveryPayloadLimit = 1 << 20
	recoveryDirName      = "recovery"
)

type RecoveryAPI struct {
	dir string
}

func NewRecoveryAPI() *RecoveryAPI {
	return &RecoveryAPI{}
}

func (a *RecoveryAPI) recoveryDir() (string, error) {
	if a.dir != "" {
		return a.dir, nil
	}
	base, err := os.UserConfigDir()
	if err != nil {
		return "", fmt.Errorf("locate the config directory: %w", err)
	}
	return filepath.Join(base, appConfigDirName(), recoveryDirName), nil
}

func (a *RecoveryAPI) path(userID int64) (string, error) {
	if userID <= 0 {
		return "", fmt.Errorf("recovery snapshot needs a signed-in user")
	}
	client, err := api()
	if err != nil {
		return "", fmt.Errorf("locate the recovery snapshot: %w", err)
	}
	base := strings.TrimSpace(client.BaseURL())
	if base == "" {
		return "", fmt.Errorf("locate the recovery snapshot: the API endpoint is not configured")
	}
	sum := sha256.Sum256([]byte(base))
	scope := hex.EncodeToString(sum[:])[:16]
	dir, err := a.recoveryDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, fmt.Sprintf("%s-%d.json", scope, userID)), nil
}

func (a *RecoveryAPI) SaveRecovery(userID int64, payload string) error {
	if strings.TrimSpace(payload) == "" {
		return fmt.Errorf("recovery snapshot is empty")
	}
	if len(payload) > recoveryPayloadLimit {
		return fmt.Errorf("recovery snapshot is %d bytes; the limit is %d", len(payload), recoveryPayloadLimit)
	}
	path, err := a.path(userID)
	if err != nil {
		return err
	}
	if existing, err := os.ReadFile(path); err == nil && bytes.Equal(existing, []byte(payload)) {
		return nil
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return fmt.Errorf("create %s: %w", dir, err)
	}
	tmp, err := os.CreateTemp(dir, ".recovery-*.tmp")
	if err != nil {
		return fmt.Errorf("create a snapshot in %s: %w", dir, err)
	}
	tmpPath := tmp.Name()
	cleanup := func() { _ = os.Remove(tmpPath) }
	if _, err := tmp.WriteString(payload); err != nil {
		_ = tmp.Close()
		cleanup()
		return fmt.Errorf("write %s: %w", tmpPath, err)
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		cleanup()
		return fmt.Errorf("sync %s: %w", tmpPath, err)
	}
	if err := tmp.Close(); err != nil {
		cleanup()
		return fmt.Errorf("close %s: %w", tmpPath, err)
	}
	if err := os.Rename(tmpPath, path); err != nil {
		cleanup()
		return fmt.Errorf("replace %s: %w", path, err)
	}
	return nil
}

func (a *RecoveryAPI) LoadRecovery(userID int64) (string, error) {
	path, err := a.path(userID)
	if err != nil {
		return "", err
	}
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", fmt.Errorf("read %s: %w", path, err)
	}
	if len(data) > recoveryPayloadLimit || !json.Valid(data) {
		_ = os.Remove(path)
		return "", nil
	}
	return string(data), nil
}

func (a *RecoveryAPI) ClearRecovery(userID int64) error {
	path, err := a.path(userID)
	if err != nil {
		return err
	}
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("remove %s: %w", path, err)
	}
	return nil
}
