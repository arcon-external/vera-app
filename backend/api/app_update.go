package api

import (
	_ "embed"
	"net/http"
	"os"
	"strings"

	"github.com/labstack/echo/v4"
)

//go:embed changelog.md
var changelogRaw string

type appRelease struct {
	Downloads    map[string]string `json:"downloads"`
	Latest       string            `json:"latest"`
	MinSupported string            `json:"minSupported"`
	NotesURL     string            `json:"notesUrl"`
}

func latestRelease() appRelease {
	downloads := map[string]string{}
	if windows := strings.TrimSpace(os.Getenv("VERA_APP_DOWNLOAD_WINDOWS")); windows != "" {
		downloads["windows"] = windows
	}
	if windowsARM64 := strings.TrimSpace(os.Getenv("VERA_APP_DOWNLOAD_WINDOWS_ARM64")); windowsARM64 != "" {
		downloads["windows-arm64"] = windowsARM64
	}
	if macos := strings.TrimSpace(os.Getenv("VERA_APP_DOWNLOAD_MACOS")); macos != "" {
		downloads["macos"] = macos
	}
	return appRelease{
		Latest:       strings.TrimSpace(os.Getenv("VERA_APP_LATEST")),
		MinSupported: strings.TrimSpace(os.Getenv("VERA_APP_MIN_SUPPORTED")),
		NotesURL:     strings.TrimSpace(os.Getenv("VERA_APP_NOTES_URL")),
		Downloads:    downloads,
	}
}

func (s *Server) getAppLatest(context echo.Context) error {
	return context.JSON(http.StatusOK, latestRelease())
}

func (s *Server) getAppChangelog(context echo.Context) error {
	return context.JSON(http.StatusOK, map[string]string{
		"changelog": strings.TrimSpace(changelogRaw),
	})
}
