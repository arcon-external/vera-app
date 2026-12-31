package api

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"vera-app/backend/store"
)

const maxRestoreBytes = 512 << 20

var restoreDumpMagic = []byte("PGDMP")

var execCommand = exec.Command

var pgDumpBin = "pg_dump"
var pgRestoreBin = "pg_restore"

func validateRestoreDump(data []byte) error {
	if len(data) == 0 {
		return fmt.Errorf("backup file is empty")
	}
	if len(data) > maxRestoreBytes {
		return fmt.Errorf("backup file exceeds 512MB")
	}
	if !bytes.HasPrefix(data, restoreDumpMagic) {
		return fmt.Errorf("not a Postgres custom-format dump (missing PGDMP header)")
	}
	return nil
}

func (s *Server) restoreBackup(context echo.Context) error {
	me, _ := context.Get("user").(store.AuthUser)

	file, _, err := context.Request().FormFile("dump")
	if err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "missing dump file in upload"})
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxRestoreBytes+1))
	if err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "read uploaded dump"})
	}
	if err := validateRestoreDump(data); err != nil {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
	}

	upload, err := os.CreateTemp("", "vera-restore-*.dump")
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "stage uploaded dump"})
	}
	uploadPath := upload.Name()
	defer os.Remove(uploadPath)
	if _, err := upload.Write(data); err != nil {
		upload.Close()
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "stage uploaded dump"})
	}
	upload.Close()

	dsn := s.dsnOrEmpty()
	if dsn == "" {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "server database is not configured for restore"})
	}

	stamp := time.Now().UTC().Format("20060102-150405")
	snapshotName := "vera-pre-restore-" + stamp + ".dump"
	snapshotPath := filepath.Join(s.backupDirOrDefault(), snapshotName)
	if err := os.MkdirAll(s.backupDirOrDefault(), 0o755); err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "prepare backup directory"})
	}
	if out, err := execCommand(pgDumpBin, "-Fc", "-f", snapshotPath, "-d", dsn).CombinedOutput(); err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{
			"error": fmt.Sprintf("safety snapshot failed, database untouched: %v (%s)", err, firstLine(out)),
		})
	}

	snapshotRef := snapshotName
	if sink, bucket := s.snapshotSink(); sink != nil {
		requestCtx := context.Request().Context()
		snapshotBytes, err := os.ReadFile(snapshotPath)
		if err != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{
				"error": "safety snapshot unreadable, database untouched",
			})
		}
		if err := sink.put(requestCtx, snapshotName, snapshotBytes); err != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{
				"error": fmt.Sprintf("safety snapshot upload failed, database untouched: %v", err),
			})
		}
		_ = os.Remove(snapshotPath)
		if bucket != "" {
			snapshotRef = "gs://" + bucket + "/" + snapshotName
		}
	}

	requestCtx := context.Request().Context()
	if err := s.database.ResetSchema(requestCtx); err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{
			"error": fmt.Sprintf("reset schema: %v (safety snapshot: %s)", err, snapshotRef),
		})
	}
	var restoreWarnings string
	if out, err := execCommand(pgRestoreBin, "--clean", "--if-exists", "--no-owner", "--no-privileges", "-d", dsn, uploadPath).CombinedOutput(); err != nil {
		restoreWarnings = restoreOutputTail(out)
	}
	if err := s.database.Migrate(requestCtx); err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{
			"error": fmt.Sprintf("migrate after restore: %v (safety snapshot: %s; restore output: %s)", err, snapshotRef, restoreWarnings),
		})
	}
	quotations, revisions, err := s.database.RestoreRowCounts(requestCtx)
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{
			"error": fmt.Sprintf("verify after restore: %v (safety snapshot: %s; restore output: %s)", err, snapshotRef, restoreWarnings),
		})
	}
	var sessionWarning string
	if err := s.revokeRestoredSessions(requestCtx); err != nil {
		sessionWarning = fmt.Sprintf("restore succeeded but sessions could not all be revoked: %v", err)
	}

	actorID := me.ID
	details := fmt.Sprintf("safety snapshot %s; quotations=%d revisions=%d", snapshotRef, quotations, revisions)
	if restoreWarnings != "" {
		details += "; restore warnings: " + restoreWarnings
	}
	if sessionWarning != "" {
		details += "; " + sessionWarning
	}
	auditWarning := ""
	if err := s.database.Audit(requestCtx, &actorID, "backup.restore", nil, details); err != nil {
		auditWarning = "restore succeeded but the audit entry could not be written"
	}
	response := map[string]any{
		"safetySnapshot": snapshotRef,
		"quotations":     quotations,
		"revisions":      revisions,
	}
	if auditWarning != "" {
		response["auditWarning"] = auditWarning
	}
	if sessionWarning != "" {
		response["sessionWarning"] = sessionWarning
	}
	return context.JSON(http.StatusOK, withRestoreWarnings(response, restoreWarnings))
}

func (s *Server) revokeRestoredSessions(ctx context.Context) error {
	users, err := s.database.ListUsers(ctx)
	if err != nil {
		return fmt.Errorf("list users: %w", err)
	}
	for _, user := range users {
		if err := s.database.RevokeUserSessions(ctx, user.ID); err != nil {
			return fmt.Errorf("revoke sessions for user %d: %w", user.ID, err)
		}
	}
	return nil
}

func withRestoreWarnings(response map[string]any, restoreWarnings string) map[string]any {
	if restoreWarnings != "" {
		response["restoreWarnings"] = restoreWarnings
	}
	return response
}

func restoreOutputTail(out []byte) string {
	const maxTailBytes = 2000
	const maxTailLines = 10
	text := string(out)
	if len(text) > maxTailBytes {
		text = text[len(text)-maxTailBytes:]
		if i := strings.IndexByte(text, '\n'); i >= 0 {
			text = text[i+1:]
		}
	}
	lines := strings.Split(text, "\n")
	if len(lines) > maxTailLines {
		lines = lines[len(lines)-maxTailLines:]
	}
	return strings.TrimSpace(strings.Join(lines, "\n"))
}

func firstLine(out []byte) string {
	if i := bytes.IndexByte(out, '\n'); i >= 0 {
		return string(out[:i])
	}
	return string(out)
}
