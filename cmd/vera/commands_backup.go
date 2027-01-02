package main

import (
	"bytes"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"vera-app/backend/apiclient"
)

func backupCommands() *command {
	return commandGroup("backup", "The server's database dump (admin).",
		backupDownloadCommand(),
		backupRestoreCommand(),
	)
}

func backupClient(a *app, platformToken, adminPath, platformPath string) (*apiclient.Client, string, error) {
	token := strings.TrimSpace(platformToken)
	if token == "" {
		token = strings.TrimSpace(os.Getenv("VERA_PLATFORM_OPERATOR_TOKEN"))
	}
	if token == "" {
		client, err := a.client()
		if err != nil {
			return nil, "", err
		}
		return client, adminPath, nil
	}
	client, err := a.anonClient()
	if err != nil {
		return nil, "", err
	}
	client.SetPlatformToken(token)
	return client, platformPath, nil
}

func backupDownloadCommand() *command {
	var out string
	var platformToken string
	return &command{
		name:    "download",
		summary: "Download the most recent database dump.",
		usage:   "vera backup download [--out backups/vera.dump] [--platform-token ...]",
		flags: func(fs *flag.FlagSet) {
			fs.StringVar(&out, "out", "", "where to write it (default: the name the server reports, in this directory)")
			fs.StringVar(&platformToken, "platform-token", "", "platform operator token (default: $VERA_PLATFORM_OPERATOR_TOKEN)")
		},
		run: func(a *app) error {
			if err := a.requireArgs(0, "no arguments"); err != nil {
				return err
			}
			client, path, err := backupClient(a, platformToken, "/v1/admin/backup/latest", "/v1/platform/backup/latest")
			if err != nil {
				return err
			}
			filename, _, body, err := client.OpenDownload(path, "vera-backup.dump")
			if err != nil {
				if strings.Contains(err.Error(), "no backups available") {
					return fmt.Errorf("the server has no backups yet")
				}
				return err
			}
			defer body.Close()
			destination := out
			if destination == "" {
				destination = filename
			}
			written, err := writeBackupStream(destination, body)
			if err != nil {
				return err
			}
			if err := a.emitJSON(map[string]any{
				"out": destination, "bytes": written, "serverFilename": filename,
			}); err != nil {
				return err
			}
			a.line("Wrote %s (%s).", destination, humanBytes(written))
			a.note("This is a Postgres custom-format dump: restore it with `vera backup restore --file %s`.", destination)
			return nil
		},
	}
}

func backupRestoreCommand() *command {
	var file string
	var force bool
	var platformToken string
	return &command{
		name:    "restore",
		summary: "Replace the server's database with a dump. Destructive, and deliberately awkward.",
		usage:   "vera backup restore --file backup.dump --yes [--platform-token ...]",
		flags: func(fs *flag.FlagSet) {
			fs.StringVar(&file, "file", "", "the dump to upload (required)")
			fs.BoolVar(&force, "force", false, "also proceed when the dump looks old or small")
			fs.StringVar(&platformToken, "platform-token", "", "platform operator token (default: $VERA_PLATFORM_OPERATOR_TOKEN)")
		},
		run: func(a *app) error {
			if err := a.requireArgs(0, "no arguments"); err != nil {
				return err
			}
			if file == "" {
				return usagef(a.cmd, "--file is required")
			}
			info, err := os.Stat(file)
			if err != nil {
				return fmt.Errorf("read %s: %w", file, err)
			}
			if info.IsDir() {
				return usagef(a.cmd, "%s is a directory", file)
			}
			upload, err := os.Open(file)
			if err != nil {
				return fmt.Errorf("read %s: %w", file, err)
			}
			defer upload.Close()
			var header [5]byte
			n, err := io.ReadFull(upload, header[:])
			if err != nil && err != io.EOF && err != io.ErrUnexpectedEOF {
				return fmt.Errorf("read %s: %w", file, err)
			}
			if n == 0 {
				return fmt.Errorf("%s is empty", file)
			}
			if !bytes.HasPrefix(header[:n], []byte("PGDMP")) {
				return fmt.Errorf("%s is not a Postgres custom-format dump (it should start with PGDMP); a plain .sql file will not restore", file)
			}
			if !force && info.Size() < 4096 {
				return fmt.Errorf("%s is only %s, too small to be a real backup; pass --force if you are sure", file, humanBytes(info.Size()))
			}
			if _, err := upload.Seek(0, io.SeekStart); err != nil {
				return fmt.Errorf("read %s: %w", file, err)
			}

			if !a.assumeYes {
				return usagef(a.cmd,
					"restoring replaces everything on %s with %s; re-run with --yes to confirm",
					a.apiBase(), file)
			}
			if err := a.confirm("Restore %s into %s? Every current record is replaced.", file, a.apiBase()); err != nil {
				return err
			}

			client, path, err := backupClient(a, platformToken, "/v1/admin/backup/restore", "/v1/platform/backup/restore")
			if err != nil {
				return err
			}
			var response struct {
				SafetySnapshot  string `json:"safetySnapshot"`
				Quotations      int    `json:"quotations"`
				Revisions       int    `json:"revisions"`
				RestoreWarnings string `json:"restoreWarnings"`
				AuditWarning    string `json:"auditWarning"`
			}
			a.note("Uploading %s…", humanBytes(info.Size()))
			if err := client.UploadFile(path, "dump", filepath.Base(file), upload, info.Size(), &response); err != nil {
				return err
			}

			if err := a.emitJSON(response); err != nil {
				return err
			}
			a.field("Restored", filepath.Base(file))
			a.field("Quotations", fmt.Sprintf("%d", response.Quotations))
			a.field("Revisions", fmt.Sprintf("%d", response.Revisions))
			if response.SafetySnapshot != "" {
				a.field("Safety snapshot", response.SafetySnapshot)
			}
			if response.RestoreWarnings != "" {
				a.warn("pg_restore reported warnings:\n%s", response.RestoreWarnings)
			}
			if response.AuditWarning != "" {
				a.warn("%s", response.AuditWarning)
			}
			return nil
		},
	}
}

func writeBackupStream(path string, reader io.Reader) (int64, error) {
	tmp, err := os.CreateTemp(filepath.Dir(path), ".vera-backup-*.tmp")
	if err != nil {
		return 0, fmt.Errorf("write %s: %w", path, err)
	}
	tmpPath := tmp.Name()
	cleanup := func() { _ = os.Remove(tmpPath) }
	mode := os.FileMode(0o600)
	if existing, err := os.Stat(path); err == nil && existing.Mode().IsRegular() && existing.Mode().Perm()&0o077 == 0 {
		mode = existing.Mode().Perm()
	}
	if err := tmp.Chmod(mode); err != nil {
		_ = tmp.Close()
		cleanup()
		return 0, fmt.Errorf("write %s: %w", path, err)
	}
	written, copyErr := io.Copy(tmp, reader)
	if copyErr != nil {
		_ = tmp.Close()
		cleanup()
		return written, fmt.Errorf("write %s: %w", path, copyErr)
	}
	if err := tmp.Close(); err != nil {
		cleanup()
		return written, fmt.Errorf("write %s: %w", path, err)
	}
	if err := os.Rename(tmpPath, path); err != nil {
		cleanup()
		return written, fmt.Errorf("write %s: %w", path, err)
	}
	return written, nil
}

func humanBytes(size int64) string {
	const unit = 1024
	if size < unit {
		return fmt.Sprintf("%d B", size)
	}
	value := float64(size)
	for _, suffix := range []string{"KB", "MB", "GB"} {
		value /= unit
		if value < unit {
			return fmt.Sprintf("%.1f %s", value, suffix)
		}
	}
	return fmt.Sprintf("%.1f TB", value/unit)
}
