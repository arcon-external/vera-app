package api

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"vera-app/backend/auth"
	"vera-app/backend/store"
)

const (
	defaultOrgCreationKeyTTLHours = int(store.DefaultOrgCreationKeyTTL / time.Hour)
	maxOrgCreationKeyTTLHours     = int(store.MaxOrgCreationKeyTTL / time.Hour)
	maxOnboardingLogoBytes        = 512 * 1024
)

type createCompanyRequest struct {
	CreationKey      string `json:"creationKey"`
	CompanyName      string `json:"companyName"`
	Address          string `json:"address"`
	Currency         string `json:"currency"`
	LogoBase64       string `json:"logoBase64"`
	LogoMime         string `json:"logoMime"`
	AdminEmail       string `json:"adminEmail"`
	AdminDisplayName string `json:"adminDisplayName"`
	Password         string `json:"password"`
	Remember         bool   `json:"remember"`
}

func onboardingTime(value time.Time) string {
	return value.UTC().Format(time.RFC3339)
}

func onboardingOptionalTime(value *time.Time) any {
	if value == nil {
		return nil
	}
	return onboardingTime(*value)
}

func allowedOnboardingLogoMime(mime string) bool {
	switch mime {
	case "image/png", "image/jpeg", "image/gif", "image/webp":
		return true
	default:
		return false
	}
}

func (s *Server) mintOrgCreationKey(context echo.Context) error {
	var request struct {
		Label    string `json:"label"`
		TTLHours *int   `json:"ttlHours"`
	}
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	ttl := store.DefaultOrgCreationKeyTTL
	if request.TTLHours != nil {
		hours := *request.TTLHours
		if hours <= 0 || hours > maxOrgCreationKeyTTLHours {
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{
				"error": fmt.Sprintf("ttlHours must be between 1 and %d", maxOrgCreationKeyTTLHours),
			})
		}
		ttl = time.Duration(hours) * time.Hour
	}
	minted, err := s.database.MintOrgCreationKey(context.Request().Context(), request.Label, ttl)
	if err != nil {
		if strings.Contains(err.Error(), "exceeds maximum") {
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{
				"error": fmt.Sprintf("ttlHours must be between 1 and %d", maxOrgCreationKeyTTLHours),
			})
		}
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "mint organization creation key"})
	}
	return context.JSON(http.StatusCreated, map[string]any{
		"id":        minted.ID,
		"key":       minted.Key,
		"keyPrefix": minted.KeyPrefix,
		"label":     minted.Label,
		"createdAt": onboardingTime(minted.CreatedAt),
		"expiresAt": onboardingTime(minted.ExpiresAt),
	})
}

func (s *Server) listOrgCreationKeys(context echo.Context) error {
	keys, err := s.database.ListOrgCreationKeys(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "list organization creation keys"})
	}
	result := make([]map[string]any, 0, len(keys))
	for _, key := range keys {
		result = append(result, map[string]any{
			"id":              key.ID,
			"keyPrefix":       key.KeyPrefix,
			"label":           key.Label,
			"status":          key.Status,
			"createdAt":       onboardingTime(key.CreatedAt),
			"expiresAt":       onboardingTime(key.ExpiresAt),
			"redeemedAt":      onboardingOptionalTime(key.RedeemedAt),
			"redeemedOrgId":   key.RedeemedOrgID,
			"redeemedOrgName": key.RedeemedOrgName,
			"revokedAt":       onboardingOptionalTime(key.RevokedAt),
		})
	}
	return context.JSON(http.StatusOK, map[string]any{"keys": result})
}

func (s *Server) revokeOrgCreationKey(context echo.Context) error {
	id, err := strconv.ParseInt(context.Param("id"), 10, 64)
	if err != nil || id < 1 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid organization creation key id"})
	}
	if err := s.database.RevokeOrgCreationKey(context.Request().Context(), id); err != nil {
		switch {
		case errors.Is(err, store.ErrOrgCreationKeyNotFound):
			return context.JSON(http.StatusNotFound, map[string]string{"error": "organization creation key not found"})
		case errors.Is(err, store.ErrOrgCreationKeyUsed):
			return context.JSON(http.StatusConflict, map[string]string{"error": "organization creation key has already been redeemed"})
		default:
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "revoke organization creation key"})
		}
	}
	return context.JSON(http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) createCompany(context echo.Context) error {
	if !s.redeemLimiter.allow(clientIP(context)) {
		return context.JSON(http.StatusTooManyRequests, map[string]string{
			"error": "too many company creation attempts; try again shortly",
		})
	}
	var request createCompanyRequest
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	email := strings.TrimSpace(request.AdminEmail)
	if email == "" || !validLoginEmail(email) {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "invalid email address"})
	}
	displayName := strings.TrimSpace(request.AdminDisplayName)
	if displayName == "" {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "admin display name is required"})
	}
	if len(request.Password) < 10 {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "a password of at least 10 characters is required"})
	}
	var logoBytes []byte
	logoMime := ""
	if encodedLogo := strings.TrimSpace(request.LogoBase64); encodedLogo != "" {
		decoded, err := base64.StdEncoding.DecodeString(encodedLogo)
		if err != nil || len(decoded) == 0 {
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "invalid company logo"})
		}
		if len(decoded) > maxOnboardingLogoBytes {
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "company logo is over 512KB"})
		}
		mime := strings.TrimSpace(request.LogoMime)
		if !allowedOnboardingLogoMime(mime) {
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "logo must be PNG, JPEG, GIF, or WebP"})
		}
		logoBytes = decoded
		logoMime = mime
	}
	passwordHash, err := hashPassword(request.Password)
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "create company failed"})
	}
	requestContext := context.Request().Context()
	created, err := s.database.CreateOrganizationWithKey(requestContext, store.CreateOrgWithKeyInput{
		CreationKey:      request.CreationKey,
		CompanyName:      request.CompanyName,
		Address:          request.Address,
		Currency:         request.Currency,
		LogoBytes:        logoBytes,
		LogoMime:         logoMime,
		AdminEmail:       email,
		AdminDisplayName: displayName,
		PasswordHash:     passwordHash,
	})
	if err != nil {
		switch {
		case errors.Is(err, store.ErrOrgCreationKeyInvalid):
			return context.JSON(http.StatusUnauthorized, map[string]string{"error": "invalid organization creation key"})
		case errors.Is(err, store.ErrOrgCreationKeyExpired):
			return context.JSON(http.StatusUnauthorized, map[string]string{"error": "organization creation key has expired"})
		case errors.Is(err, store.ErrOrgCreationKeyUsed):
			return context.JSON(http.StatusConflict, map[string]string{"error": "organization creation key has already been used"})
		case errors.Is(err, store.ErrEmailAlreadyInUse):
			return context.JSON(http.StatusConflict, map[string]string{"error": "email address is already in use"})
		case errors.Is(err, store.ErrInvalidCompanyName):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "invalid company name"})
		case errors.Is(err, store.ErrInvalidCurrency):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "invalid currency"})
		case errors.Is(err, store.ErrInvalidLogo):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "invalid company logo"})
		default:
			if strings.Contains(err.Error(), "required") {
				return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
			}
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "create company failed"})
		}
	}
	orgCtx := store.ContextWithOrg(requestContext, created.Organization.ID)
	now := time.Now()
	token, tokenHash, err := auth.NewSessionToken()
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "create company failed"})
	}
	idle, absolute := auth.SessionLifetimeStandard, auth.SessionAbsoluteStandard
	if request.Remember {
		idle, absolute = auth.SessionLifetimeRemembered, auth.SessionAbsoluteRemembered
	}
	if err := s.database.CreateSession(orgCtx, created.User.ID, tokenHash, now.Add(idle), now.Add(absolute), request.Remember); err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "create company failed"})
	}
	_ = s.database.TouchLogin(orgCtx, created.User.ID, now)
	actorID := created.User.ID
	_ = s.database.Audit(orgCtx, &actorID, "organization.create", &actorID, created.Organization.Name)
	if objects := s.resolveOrgObjectStore(); objects != nil && len(logoBytes) > 0 {
		key, keyErr := OrgObjectKey(created.Organization.ID, "logo")
		if keyErr != nil {
			fmt.Fprintf(os.Stderr, "onboarding logo upload failed for organization %s: %v\n", created.Organization.ID, keyErr)
		} else if uploadErr := uploadOnboardingLogo(orgCtx, objects, key, logoBytes, logoMime); uploadErr != nil {
			fmt.Fprintf(os.Stderr, "onboarding logo upload failed for organization %s: %v\n", created.Organization.ID, uploadErr)
		}
	}
	return context.JSON(http.StatusCreated, map[string]any{
		"token": token,
		"user": map[string]any{
			"id":                 created.User.ID,
			"email":              created.User.Email,
			"displayName":        created.User.DisplayName,
			"role":               created.User.Role,
			"isActive":           created.User.IsActive,
			"mustChangePassword": created.User.MustChangePassword,
		},
		"organization": map[string]any{
			"id":   created.Organization.ID,
			"name": created.Organization.Name,
		},
	})
}

func uploadOnboardingLogo(ctx context.Context, objects orgObjectStore, key string, data []byte, mime string) error {
	switch uploader := objects.(type) {
	case interface {
		PutObject(context.Context, string, []byte, string) error
	}:
		return uploader.PutObject(ctx, key, data, mime)
	case interface {
		UploadObject(context.Context, string, []byte, string) error
	}:
		return uploader.UploadObject(ctx, key, data, mime)
	case interface {
		Put(context.Context, string, []byte, string) error
	}:
		return uploader.Put(ctx, key, data, mime)
	case interface {
		Upload(context.Context, string, []byte, string) error
	}:
		return uploader.Upload(ctx, key, data, mime)
	case interface {
		PutObject(context.Context, string, []byte) error
	}:
		return uploader.PutObject(ctx, key, data)
	case interface {
		UploadObject(context.Context, string, []byte) error
	}:
		return uploader.UploadObject(ctx, key, data)
	case interface {
		Put(context.Context, string, []byte) error
	}:
		return uploader.Put(ctx, key, data)
	case interface {
		Upload(context.Context, string, []byte) error
	}:
		return uploader.Upload(ctx, key, data)
	}
	return fmt.Errorf("upload organization object: storage does not support uploads")
}

func (g *gcsOrgObjectStore) PutObject(ctx context.Context, key string, data []byte, mime string) error {
	if g == nil || g.server == nil {
		return fmt.Errorf("upload organization object: storage server is not configured")
	}
	if g.bucket == "" {
		return fmt.Errorf("upload organization object: bucket is not configured")
	}
	client, err := g.server.gcsClient(ctx, g.bucket)
	if err != nil {
		return err
	}
	return client.upload(ctx, key, bytes.NewReader(data), int64(len(data)), mime)
}
