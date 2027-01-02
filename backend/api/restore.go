package api

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/labstack/echo/v4"

	"vera-app/backend/store"
)

var maxRestoreBytes int64 = 512 << 20

func maxRestoreRequestBytes() int64 {
	return maxRestoreBytes + (1 << 20)
}

const commandOutputLimit = 32 << 10

const commandFirstLineLimit = 4 << 10

var restoreDumpMagic = []byte("PGDMP")

var execCommand = exec.Command

var pgDumpBin = "pg_dump"

var pgRestoreBin = "pg_restore"

type restoreRequestError struct {
	status  int
	message string
}

func (e *restoreRequestError) Error() string { return e.message }

func requestTooLargeError(err error) bool {
	var maxBytes *http.MaxBytesError
	if errors.As(err, &maxBytes) {
		return true
	}
	if errors.Is(err, echo.ErrStatusRequestEntityTooLarge) {
		return true
	}
	return strings.Contains(strings.ToLower(err.Error()), "request body too large")
}

func stageRestoreUpload(request *http.Request) (string, error) {
	reader, err := request.MultipartReader()
	if err != nil {
		return "", &restoreRequestError{status: http.StatusBadRequest, message: "missing dump file in upload"}
	}
	for {
		part, err := reader.NextPart()
		if err == io.EOF {
			return "", &restoreRequestError{status: http.StatusBadRequest, message: "missing dump file in upload"}
		}
		if err != nil {
			if requestTooLargeError(err) {
				return "", &restoreRequestError{status: http.StatusRequestEntityTooLarge, message: "request body too large"}
			}
			return "", &restoreRequestError{status: http.StatusBadRequest, message: "read uploaded dump"}
		}
		if part.FormName() != "dump" {
			part.Close()
			continue
		}
		var header [5]byte
		n, readErr := io.ReadFull(part, header[:])
		if readErr != nil && readErr != io.EOF && readErr != io.ErrUnexpectedEOF {
			part.Close()
			if requestTooLargeError(readErr) {
				return "", &restoreRequestError{status: http.StatusRequestEntityTooLarge, message: "request body too large"}
			}
			return "", &restoreRequestError{status: http.StatusBadRequest, message: "read uploaded dump"}
		}
		if n == 0 {
			part.Close()
			return "", &restoreRequestError{status: http.StatusUnprocessableEntity, message: "backup file is empty"}
		}
		if !bytes.HasPrefix(header[:n], restoreDumpMagic) {
			part.Close()
			return "", &restoreRequestError{status: http.StatusUnprocessableEntity, message: "not a Postgres custom-format dump (missing PGDMP header)"}
		}
		temp, err := os.CreateTemp("", "vera-restore-*.dump")
		if err != nil {
			part.Close()
			return "", &restoreRequestError{status: http.StatusInternalServerError, message: "stage uploaded dump"}
		}
		path := temp.Name()
		if _, err := temp.Write(header[:n]); err != nil {
			part.Close()
			temp.Close()
			os.Remove(path)
			return "", &restoreRequestError{status: http.StatusInternalServerError, message: "stage uploaded dump"}
		}
		remaining := maxRestoreBytes - int64(n) + 1
		copied, copyErr := io.Copy(temp, io.LimitReader(part, remaining))
		closeErr := part.Close()
		if copyErr == nil {
			copyErr = closeErr
		}
		if copyErr != nil {
			temp.Close()
			os.Remove(path)
			if requestTooLargeError(copyErr) {
				return "", &restoreRequestError{status: http.StatusRequestEntityTooLarge, message: "request body too large"}
			}
			return "", &restoreRequestError{status: http.StatusBadRequest, message: "read uploaded dump"}
		}
		if int64(n)+copied > maxRestoreBytes {
			temp.Close()
			os.Remove(path)
			return "", &restoreRequestError{status: http.StatusUnprocessableEntity, message: "backup file exceeds 512MB"}
		}
		if err := temp.Close(); err != nil {
			os.Remove(path)
			return "", &restoreRequestError{status: http.StatusInternalServerError, message: "stage uploaded dump"}
		}
		return path, nil
	}
}

func (s *Server) restoreBackup(context echo.Context) error {
	if allowed, err := s.requireGlobalBackupAccess(context); !allowed {
		return err
	}
	me, _ := context.Get("user").(store.AuthUser)
	request := context.Request()
	if request.ContentLength > maxRestoreRequestBytes() {
		return context.JSON(http.StatusRequestEntityTooLarge, map[string]string{"error": "request body too large"})
	}
	request.Body = http.MaxBytesReader(context.Response(), request.Body, maxRestoreRequestBytes())

	uploadPath, err := stageRestoreUpload(request)
	if err != nil {
		var requestErr *restoreRequestError
		if errors.As(err, &requestErr) {
			return context.JSON(requestErr.status, map[string]string{"error": requestErr.message})
		}
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "read uploaded dump"})
	}
	defer os.Remove(uploadPath)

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
	output, err := runCommand(pgDumpBin, "-Fc", "-f", snapshotPath, "-d", dsn)
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{
			"error": fmt.Sprintf("safety snapshot failed, database untouched: %v (%s)", err, output.FirstLine()),
		})
	}

	snapshotRef := snapshotName
	if sink, bucket := s.snapshotSink(); sink != nil {
		requestCtx := context.Request().Context()
		snapshot, err := os.Open(snapshotPath)
		if err != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{
				"error": "safety snapshot unreadable, database untouched",
			})
		}
		info, err := snapshot.Stat()
		if err != nil {
			snapshot.Close()
			return context.JSON(http.StatusInternalServerError, map[string]string{
				"error": "safety snapshot unreadable, database untouched",
			})
		}
		putErr := sink.put(requestCtx, snapshotName, snapshot, info.Size())
		snapshot.Close()
		if putErr != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{
				"error": fmt.Sprintf("safety snapshot upload failed, database untouched: %v", putErr),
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
	restoreOutput, err := runCommand(pgRestoreBin, "--clean", "--if-exists", "--no-owner", "--no-privileges", "-d", dsn, uploadPath)
	if err != nil {
		restoreWarnings = restoreOutputTail(restoreOutput.Bytes())
	}
	if err := s.database.Migrate(requestCtx); err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{
			"error": fmt.Sprintf("migrate after restore: %v (safety snapshot: %s; restore output: %s)", err, snapshotRef, restoreWarnings),
		})
	}
	org, err := s.database.DefaultOrganization(requestCtx)
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{
			"error": fmt.Sprintf("resolve organization after restore: %v (safety snapshot: %s; restore output: %s)", err, snapshotRef, restoreWarnings),
		})
	}
	auditCtx := store.ContextWithOrg(requestCtx, org.ID)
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
	if err := s.database.Audit(auditCtx, &actorID, "backup.restore", nil, details); err != nil {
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
	if err := s.database.RevokeAllSessions(ctx); err != nil {
		return fmt.Errorf("revoke all sessions: %w", err)
	}
	return nil
}

func withRestoreWarnings(response map[string]any, restoreWarnings string) map[string]any {
	if restoreWarnings != "" {
		response["restoreWarnings"] = restoreWarnings
	}
	return response
}

type commandOutput struct {
	mu        sync.Mutex
	tail      []byte
	first     []byte
	firstDone bool
	limit     int
}

func newCommandOutput() *commandOutput {
	return &commandOutput{limit: commandOutputLimit}
}

func (o *commandOutput) Write(p []byte) (int, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if !o.firstDone && len(o.first) < commandFirstLineLimit {
		remaining := commandFirstLineLimit - len(o.first)
		chunk := p
		if len(chunk) > remaining {
			chunk = chunk[:remaining]
		}
		if index := bytes.IndexByte(chunk, '\n'); index >= 0 {
			o.first = append(o.first, chunk[:index]...)
			o.firstDone = true
		} else {
			o.first = append(o.first, chunk...)
			if len(o.first) >= commandFirstLineLimit {
				o.firstDone = true
			}
		}
	}
	if len(p) >= o.limit {
		o.tail = append(o.tail[:0], p[len(p)-o.limit:]...)
		return len(p), nil
	}
	if len(o.tail)+len(p) > o.limit {
		excess := len(o.tail) + len(p) - o.limit
		copy(o.tail, o.tail[excess:])
		o.tail = o.tail[:len(o.tail)-excess]
	}
	o.tail = append(o.tail, p...)
	return len(p), nil
}

func (o *commandOutput) Bytes() []byte {
	o.mu.Lock()
	defer o.mu.Unlock()
	return append([]byte(nil), o.tail...)
}

func (o *commandOutput) FirstLine() string {
	o.mu.Lock()
	defer o.mu.Unlock()
	if len(o.first) > 0 || o.firstDone {
		return string(o.first)
	}
	return firstLine(o.tail)
}

func runCommand(name string, args ...string) (*commandOutput, error) {
	command := execCommand(name, args...)
	output := newCommandOutput()
	command.Stdout = output
	command.Stderr = output
	err := command.Run()
	return output, err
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
