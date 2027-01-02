package api

import (
	"archive/zip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"vera-app/backend/auth"
	"vera-app/backend/store"
)

type companyExportManifest struct {
	Format           string         `json:"format"`
	ExportedAt       string         `json:"exportedAt"`
	OrganizationID   string         `json:"organizationId"`
	OrganizationName string         `json:"organizationName"`
	TableCounts      map[string]int `json:"tableCounts"`
	AssetCount       int            `json:"assetCount"`
}

type deleteCompanyRequest struct {
	ConfirmName string `json:"confirmName"`
	Password    string `json:"password"`
}

func companyExportSlug(name string) string {
	trimmed := strings.ToLower(strings.TrimSpace(name))
	var builder strings.Builder
	lastDash := false
	for _, r := range trimmed {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			builder.WriteRune(r)
			lastDash = false
			continue
		}
		if builder.Len() > 0 && !lastDash {
			builder.WriteByte('-')
			lastDash = true
		}
	}
	slug := strings.Trim(builder.String(), "-")
	if slug == "" {
		return "org"
	}
	return slug
}

func writeCompanyExportEntries(archive *zip.Writer, manifest companyExportManifest, export store.OrganizationExport) error {
	manifestBytes, err := json.Marshal(manifest)
	if err != nil {
		return err
	}
	manifestFile, err := archive.Create("manifest.json")
	if err != nil {
		return err
	}
	if _, err := manifestFile.Write(manifestBytes); err != nil {
		return err
	}
	dataBytes, err := json.MarshalIndent(export.Tables, "", "  ")
	if err != nil {
		return err
	}
	dataFile, err := archive.Create("data.json")
	if err != nil {
		return err
	}
	if _, err := dataFile.Write(dataBytes); err != nil {
		return err
	}
	for _, asset := range export.Assets {
		if err := validateOrgRelPath(asset.Path); err != nil {
			return fmt.Errorf("invalid export asset path %q: %w", asset.Path, err)
		}
		entry, err := archive.Create(asset.Path)
		if err != nil {
			return err
		}
		if _, err := entry.Write(asset.Data); err != nil {
			return err
		}
	}
	return nil
}

func writeCompanyExportZip(writer io.Writer, manifest companyExportManifest, export store.OrganizationExport) error {
	archive := zip.NewWriter(writer)
	if err := writeCompanyExportEntries(archive, manifest, export); err != nil {
		_ = archive.Close()
		return err
	}
	return archive.Close()
}

func (s *Server) exportCompanyData(context echo.Context) error {
	requestCtx := context.Request().Context()
	me, _ := context.Get("user").(store.AuthUser)
	export, err := s.database.ExportOrganizationData(requestCtx)
	if err != nil {
		if errors.Is(err, store.ErrOrganizationSuspended) {
			return context.JSON(http.StatusForbidden, map[string]string{
				"error": "organization is suspended",
				"code":  "organization_suspended",
			})
		}
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "export company data"})
	}
	tableCounts := make(map[string]int, len(export.Tables))
	for table, rows := range export.Tables {
		tableCounts[table] = len(rows)
	}
	exportedAt := time.Now().UTC()
	manifest := companyExportManifest{
		Format:           "vera-company-export-v1",
		ExportedAt:       exportedAt.Format(time.RFC3339),
		OrganizationID:   export.Organization.ID,
		OrganizationName: export.Organization.Name,
		TableCounts:      tableCounts,
		AssetCount:       len(export.Assets),
	}
	temp, err := os.CreateTemp("", "vera-company-export-*.zip")
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "prepare company export"})
	}
	tempPath := temp.Name()
	defer os.Remove(tempPath)
	defer temp.Close()
	if err := writeCompanyExportZip(temp, manifest, export); err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "build company export"})
	}
	info, err := temp.Stat()
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "read company export"})
	}
	if _, err := temp.Seek(0, io.SeekStart); err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "read company export"})
	}
	actorID := me.ID
	_ = s.database.Audit(requestCtx, &actorID, "company.export", nil,
		fmt.Sprintf("tables=%d assets=%d", len(export.Tables), len(export.Assets)))
	slug := companyExportSlug(export.Organization.Name)
	filename := fmt.Sprintf("vera-company-export-%s-%s.zip", slug, exportedAt.Format("20060102"))
	response := context.Response()
	response.Header().Set("Content-Type", "application/zip")
	response.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, filename))
	response.Header().Set("Content-Length", strconv.FormatInt(info.Size(), 10))
	response.WriteHeader(http.StatusOK)
	written, err := io.Copy(response, temp)
	if err != nil || written != info.Size() {
		panic(http.ErrAbortHandler)
	}
	return nil
}

func (s *Server) deleteCompany(context echo.Context) error {
	var request deleteCompanyRequest
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	requestCtx := context.Request().Context()
	me, _ := context.Get("user").(store.AuthUser)
	org, err := s.database.RequireOrg(requestCtx)
	if err != nil {
		if errors.Is(err, store.ErrOrganizationSuspended) {
			return context.JSON(http.StatusForbidden, map[string]string{
				"error": "organization is suspended",
				"code":  "organization_suspended",
			})
		}
		return context.JSON(http.StatusUnauthorized, map[string]string{
			"error": "invalid session",
			"code":  store.SessionCodeInvalid,
		})
	}
	expectedName := org.Name
	if profile, profileErr := s.database.GetCompanyProfile(requestCtx); profileErr == nil &&
		strings.TrimSpace(profile.LegalName) != "" {
		expectedName = profile.LegalName
	}
	if request.ConfirmName != expectedName {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{
			"error": "company name does not match",
			"code":  "confirm_name_mismatch",
		})
	}
	if strings.TrimSpace(request.Password) == "" {
		return context.JSON(http.StatusUnauthorized, map[string]string{
			"error": "incorrect password",
			"code":  "invalid_password",
		})
	}
	user, err := s.database.GetUserByID(requestCtx, me.ID)
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "delete company failed"})
	}
	if err := auth.VerifyPassword(user.PasswordHash, request.Password); err != nil {
		return context.JSON(http.StatusUnauthorized, map[string]string{
			"error": "incorrect password",
			"code":  "invalid_password",
		})
	}
	if err := s.database.DeleteOrganizationData(requestCtx, org.ID); err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "delete company failed"})
	}
	storageErr := s.deleteOrgObjects(requestCtx, org.ID)
	response := map[string]any{
		"deleted":          true,
		"organizationId":   org.ID,
		"organizationName": org.Name,
	}
	if storageErr != nil {
		response["storageWarning"] = fmt.Sprintf(
			"organization data deleted but stored objects could not be removed: %v", storageErr)
	}
	return context.JSON(http.StatusOK, response)
}
