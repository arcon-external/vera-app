package backend

import (
	"encoding/json"
	"fmt"
	"net/http"
	"runtime"
	"time"
)

type UpdateInfo struct {
	Current         string
	Latest          string
	NotesURL        string
	DownloadURL     string
	UpdateAvailable bool
	Required        bool
}

type serverRelease struct {
	Downloads    map[string]string `json:"downloads"`
	Latest       string            `json:"latest"`
	MinSupported string            `json:"minSupported"`
	NotesURL     string            `json:"notesUrl"`
}

type ServerRelease = serverRelease

func FetchServerRelease(client *http.Client, endpoint string) (ServerRelease, error) {
	return fetchServerRelease(client, endpoint)
}

var updateHTTPClient = &http.Client{Timeout: 15 * time.Second}

const staticManifestURL = "https://storage.googleapis.com/vera-downloads-508411/latest.json"

func FetchUpdateInfo(httpClient *http.Client, baseURL, fallbackURL, current, goos, goarch string, allowPrerelease bool) (UpdateInfo, error) {
	info := UpdateInfo{Current: current}
	if httpClient == nil {
		httpClient = updateHTTPClient
	}
	release, err := fetchServerRelease(httpClient, baseURL+"/v1/app/latest")
	if err != nil {
		if fallbackURL == "" {
			return info, err
		}
		staticRelease, staticErr := fetchServerRelease(httpClient, fallbackURL)
		if staticErr != nil {
			return info, fmt.Errorf("%w (the static manifest at %s was unavailable too)", err, fallbackURL)
		}
		release = staticRelease
	}
	info.Latest = release.Latest
	info.NotesURL = release.NotesURL
	info.DownloadURL = downloadForPlatform(release.Downloads, goos, goarch)
	info.UpdateAvailable = IsUpdateAvailable(current, release.Latest, allowPrerelease)
	if minSupported := release.MinSupported; minSupported != "" {
		if currentVersion, err := ParseSemver(current); err == nil {
			if minVersion, err := ParseSemver(minSupported); err == nil {
				info.Required = CompareSemver(currentVersion, minVersion) < 0
			}
		}
	}
	return info, nil
}

func fetchServerRelease(client *http.Client, endpoint string) (serverRelease, error) {
	request, err := http.NewRequest(http.MethodGet, endpoint, nil)
	if err != nil {
		return serverRelease{}, fmt.Errorf("check for updates: %w", err)
	}
	response, err := client.Do(request)
	if err != nil {
		return serverRelease{}, fmt.Errorf("reach the update service: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return serverRelease{}, fmt.Errorf("update service returned %d", response.StatusCode)
	}
	var release serverRelease
	if err := json.NewDecoder(response.Body).Decode(&release); err != nil {
		return serverRelease{}, fmt.Errorf("read release state: %w", err)
	}
	return release, nil
}

func downloadForPlatform(downloads map[string]string, goos, goarch string) string {
	switch goos {
	case "windows":
		switch goarch {
		case "amd64":
			return downloads["windows"]
		case "arm64":
			return downloads["windows-arm64"]
		}
	case "darwin":
		if goarch == "amd64" || goarch == "arm64" {
			return downloads["macos"]
		}
	}
	return ""
}

type UpdateAPI struct{}

func NewUpdateAPI() *UpdateAPI {
	return &UpdateAPI{}
}

func (u *UpdateAPI) Version() (string, error) {
	return AppVersion, nil
}

func (u *UpdateAPI) GetChangelog() (string, error) {
	client, err := api()
	if err != nil {
		return "", err
	}
	var response struct {
		Changelog string `json:"changelog"`
	}
	if err := client.Get("/v1/app/changelog", &response); err != nil {
		return "", err
	}
	return response.Changelog, nil
}

func (u *UpdateAPI) CheckForUpdates() (UpdateInfo, error) {
	if currentEnvironment() == "staging" {
		return UpdateInfo{Current: AppVersion}, nil
	}
	client, err := api()
	if err != nil {
		return UpdateInfo{Current: AppVersion}, err
	}
	return FetchUpdateInfo(nil, client.BaseURL(), staticManifestURL, AppVersion, runtime.GOOS, runtime.GOARCH, false)
}
