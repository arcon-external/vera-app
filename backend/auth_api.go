package backend

import (
	"context"
	"fmt"
	"net/http"
	"strings"

	"vera-app/backend/apiclient"
)

type AuthUserDTO struct {
	Email              string
	DisplayName        string
	Role               string
	LastLoginAt        string
	AvatarURL          string
	ID                 int64
	IsActive           bool
	MustChangePassword bool
}

type SignedInUser = AuthUserDTO

type CreateCompanyInput struct {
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

type serverUser struct {
	Email              string `json:"email"`
	DisplayName        string `json:"displayName"`
	Role               string `json:"role"`
	AvatarURL          string `json:"avatarUrl"`
	ID                 int64  `json:"id"`
	MustChangePassword bool   `json:"mustChangePassword"`
}

type serverMe struct {
	serverUser
	ExpiresAt         string `json:"expiresAt"`
	AbsoluteExpiresAt string `json:"absoluteExpiresAt"`
	CanRenew          bool   `json:"canRenew"`
	Remembered        bool   `json:"remembered"`
}

const (
	SessionStateActive       = "active"
	SessionStateExpired      = "expired"
	SessionStateRevoked      = "revoked"
	SessionStateInactive     = "inactive"
	SessionStateInvalid      = "invalid"
	SessionStateUnreachable  = "unreachable"
	SessionStateServerError  = "server_error"
	SessionStateRateLimited  = "rate_limited"
	SessionStateIncompatible = "incompatible"
)

type SessionStatus struct {
	State     string
	User      AuthUserDTO
	Code      string
	Message   string
	ExpiresAt string
	CanRenew  bool
}

type AuthAPI struct{}

func NewAuthAPI() *AuthAPI {
	return &AuthAPI{}
}

func (a *AuthAPI) Environment() string {
	return currentEnvironment()
}

func toAuthUserDTO(user serverUser) AuthUserDTO {
	return AuthUserDTO{
		ID:                 user.ID,
		Email:              user.Email,
		DisplayName:        user.DisplayName,
		Role:               user.Role,
		IsActive:           true,
		MustChangePassword: user.MustChangePassword,
		AvatarURL:          user.AvatarURL,
	}
}

func (a *AuthAPI) Login(email, password string, remember bool) (AuthUserDTO, error) {
	client, err := api()
	if err != nil {
		return AuthUserDTO{}, err
	}
	var response struct {
		Token string     `json:"token"`
		User  serverUser `json:"user"`
	}
	if err := client.Post("/v1/auth/login", map[string]any{
		"email":    email,
		"password": password,
		"remember": remember,
	}, &response); err != nil {
		return AuthUserDTO{}, err
	}
	if response.Token == "" {
		return AuthUserDTO{}, fmt.Errorf("sign in failed")
	}
	if err := adoptSessionToken(response.Token, remember); err != nil {
		return AuthUserDTO{}, err
	}
	return toAuthUserDTO(response.User), nil
}

func adoptSessionToken(token string, remember bool) error {
	if remember {
		return SetSessionToken(token)
	}
	setSessionTokenMemory(token)
	return forgetKeyringToken()
}

func (a *AuthAPI) CreateCompany(input CreateCompanyInput) (SignedInUser, error) {
	client, err := api()
	if err != nil {
		return AuthUserDTO{}, err
	}
	var response struct {
		Token        string     `json:"token"`
		User         serverUser `json:"user"`
		Organization struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"organization"`
	}
	if err := client.Post("/v1/auth/create-company", input, &response); err != nil {
		return AuthUserDTO{}, err
	}
	if response.Token == "" {
		return AuthUserDTO{}, fmt.Errorf("company creation failed")
	}
	if err := adoptSessionToken(response.Token, input.Remember); err != nil {
		return AuthUserDTO{}, err
	}
	return toAuthUserDTO(response.User), nil
}

func (a *AuthAPI) RedeemInvite(token, newPassword string) (string, error) {
	client, err := api()
	if err != nil {
		return "", err
	}
	var response struct {
		Status string `json:"status"`
		Email  string `json:"email"`
	}
	if err := client.Post("/v1/auth/redeem", map[string]string{
		"token":       token,
		"newPassword": newPassword,
	}, &response); err != nil {
		return "", err
	}
	if response.Status != "ok" {
		return "", fmt.Errorf("invite code was not accepted")
	}
	return response.Email, nil
}

func (a *AuthAPI) Logout() error {
	if client, err := api(); err == nil {
		_ = client.Post("/v1/auth/logout", nil, nil)
	}
	return ClearSessionToken()
}

func (a *AuthAPI) RestoreSession() (AuthUserDTO, error) {
	if SessionToken() == "" {
		return AuthUserDTO{}, fmt.Errorf("no saved session")
	}
	status := a.CheckSession()
	if status.State == SessionStateActive {
		return status.User, nil
	}
	if status.Message != "" {
		return AuthUserDTO{}, fmt.Errorf("%s", status.Message)
	}
	return AuthUserDTO{}, fmt.Errorf("no saved session")
}

func (a *AuthAPI) CheckSession() SessionStatus {
	if SessionToken() == "" {
		return SessionStatus{
			State:   SessionStateInvalid,
			Code:    "session_missing",
			Message: "no saved session",
		}
	}
	client, err := api()
	if err != nil {
		return SessionStatus{
			State:   SessionStateIncompatible,
			Code:    "session_check_unavailable",
			Message: err.Error(),
		}
	}

	var me serverMe
	if err := client.Get("/v1/auth/me", &me); err != nil {
		return classifySessionError(err)
	}
	if me.ID == 0 || strings.TrimSpace(me.Email) == "" {
		return SessionStatus{
			State:   SessionStateIncompatible,
			Code:    "session_incompatible",
			Message: "the server's session response was not understood",
		}
	}
	return SessionStatus{
		State:     SessionStateActive,
		User:      toAuthUserDTO(me.serverUser),
		Code:      "session_active",
		ExpiresAt: me.ExpiresAt,
		CanRenew:  me.CanRenew,
	}
}

func (a *AuthAPI) RenewSession() SessionStatus {
	if SessionToken() == "" {
		return SessionStatus{
			State:   SessionStateInvalid,
			Code:    "session_missing",
			Message: "no saved session",
		}
	}
	client, err := api()
	if err != nil {
		return SessionStatus{
			State:   SessionStateIncompatible,
			Code:    "session_check_unavailable",
			Message: err.Error(),
		}
	}

	var me serverMe
	if err := client.Post("/v1/auth/renew", nil, &me); err != nil {
		return classifySessionError(err)
	}
	if me.ID == 0 || strings.TrimSpace(me.Email) == "" {
		return SessionStatus{
			State:   SessionStateIncompatible,
			Code:    "session_incompatible",
			Message: "the server's session response was not understood",
		}
	}
	return SessionStatus{
		State:     SessionStateActive,
		User:      toAuthUserDTO(me.serverUser),
		Code:      "session_active",
		ExpiresAt: me.ExpiresAt,
		CanRenew:  me.CanRenew,
	}
}

func classifySessionError(err error) SessionStatus {
	status := apiclient.StatusOf(err)
	code := apiclient.CodeOf(err)

	if status == http.StatusUnauthorized {
		state := SessionStateInvalid
		switch code {
		case "session_expired":
			state = SessionStateExpired
		case "session_revoked":
			state = SessionStateRevoked
		case "session_inactive":
			state = SessionStateInactive
		}
		if code == "" {
			code = "session_invalid"
		}
		_ = ClearSessionToken()
		return SessionStatus{State: state, Code: code, Message: err.Error()}
	}

	switch {
	case status == http.StatusTooManyRequests:
		return SessionStatus{State: SessionStateRateLimited, Code: "rate_limited", Message: err.Error()}
	case status >= http.StatusInternalServerError:
		return SessionStatus{State: SessionStateServerError, Code: "session_check_failed", Message: err.Error()}
	case status == http.StatusNotFound:
		return SessionStatus{State: SessionStateIncompatible, Code: "session_incompatible", Message: err.Error()}
	case status == 0 && apiclient.IsTransport(err):
		return SessionStatus{State: SessionStateUnreachable, Code: "session_unreachable", Message: err.Error()}
	case status == 0:
		return SessionStatus{State: SessionStateIncompatible, Code: "session_incompatible", Message: err.Error()}
	default:
		return SessionStatus{State: SessionStateServerError, Code: "session_check_failed", Message: err.Error()}
	}
}

func (a *AuthAPI) CurrentUser() (AuthUserDTO, error) {
	client, err := api()
	if err != nil {
		return AuthUserDTO{}, err
	}
	var user serverUser
	if err := client.Get("/v1/auth/me", &user); err != nil {
		return AuthUserDTO{}, err
	}
	return toAuthUserDTO(user), nil
}

func (a *AuthAPI) ChangePassword(currentPassword, newPassword string) error {
	client, err := api()
	if err != nil {
		return err
	}
	return client.Patch("/v1/auth/password", map[string]string{
		"currentPassword": currentPassword,
		"newPassword":     newPassword,
	}, nil)
}

func (a *AuthAPI) LogoutEverywhere() error {
	client, err := api()
	if err != nil {
		return err
	}
	if err := client.Post("/v1/auth/logout-everywhere", nil, nil); err != nil {
		return err
	}
	return ClearSessionToken()
}

type DeletionRequest struct {
	Email       string
	DisplayName string
	Status      string
	RequestedAt string
	ID          int64
	UserID      int64
}

func (a *AuthAPI) RequestDeletion(confirmed bool) (DeletionRequest, error) {
	client, err := api()
	if err != nil {
		return DeletionRequest{}, err
	}
	var response struct {
		Status string `json:"status"`
		ID     int64  `json:"id"`
	}
	if err := client.Post("/v1/auth/deletion-request", map[string]bool{
		"confirm": confirmed,
	}, &response); err != nil {
		return DeletionRequest{}, err
	}
	return DeletionRequest{ID: response.ID, Status: response.Status}, nil
}

type OwnDeletionRequest struct {
	Status string
	ID     int64
}

func (a *AuthAPI) MyDeletionRequests() ([]OwnDeletionRequest, error) {
	client, err := api()
	if err != nil {
		return nil, err
	}
	var response []struct {
		Status string `json:"status"`
		ID     int64  `json:"id"`
	}
	if err := client.Get("/v1/auth/deletion-requests/mine", &response); err != nil {
		return nil, err
	}
	requests := make([]OwnDeletionRequest, 0, len(response))
	for _, item := range response {
		requests = append(requests, OwnDeletionRequest{ID: item.ID, Status: item.Status})
	}
	return requests, nil
}

type EmailChangeRequest struct {
	ProposedEmail string
	Status        string
	RequestedAt   string
	ID            int64
}

func (a *AuthAPI) RequestEmailChange(proposedEmail string) (EmailChangeRequest, error) {
	client, err := api()
	if err != nil {
		return EmailChangeRequest{}, err
	}
	var response struct {
		ProposedEmail string `json:"proposedEmail"`
		Status        string `json:"status"`
		ID            int64  `json:"id"`
	}
	if err := client.Post("/v1/auth/email-change-request", map[string]string{
		"proposedEmail": proposedEmail,
	}, &response); err != nil {
		return EmailChangeRequest{}, err
	}
	return EmailChangeRequest{ID: response.ID, ProposedEmail: response.ProposedEmail, Status: response.Status}, nil
}

func (a *AuthAPI) MyEmailChangeRequests() ([]EmailChangeRequest, error) {
	client, err := api()
	if err != nil {
		return nil, err
	}
	var response struct {
		Requests []EmailChangeRequest `json:"requests"`
	}
	if err := client.Get("/v1/auth/email-change-requests/mine", &response); err != nil {
		return nil, err
	}
	if response.Requests == nil {
		response.Requests = []EmailChangeRequest{}
	}
	return response.Requests, nil
}

func (a *AuthAPI) GetCompany() (CompanyProfile, error) {
	client, err := api()
	if err != nil {
		return CompanyProfile{}, err
	}
	var profile CompanyProfile
	if err := client.Get("/v1/company", &profile); err != nil {
		return CompanyProfile{}, err
	}
	return profile, nil
}

func (a *AuthAPI) UpdateProfile(displayName, avatarBase64, avatarMime string, removeAvatar bool) (AuthUserDTO, error) {
	client, err := api()
	if err != nil {
		return AuthUserDTO{}, err
	}
	var response struct {
		DisplayName string `json:"displayName"`
		AvatarURL   string `json:"avatarUrl"`
	}
	if err := client.Patch("/v1/auth/profile", map[string]any{
		"displayName":  displayName,
		"avatarBase64": avatarBase64,
		"avatarMime":   avatarMime,
		"removeAvatar": removeAvatar,
	}, &response); err != nil {
		return AuthUserDTO{}, err
	}
	return a.CurrentUser()
}

func EnsureBootstrap(ctx context.Context, email, displayName, password string) error {
	return nil
}
