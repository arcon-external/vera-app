package backend

import (
	"context"
	"fmt"
	"net/url"
	"os"

	"vera-app/backend/currency"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type ManagedUser struct {
	Email              string
	DisplayName        string
	Role               string
	LastLoginAt        string
	ID                 int64
	IsActive           bool
	MustChangePassword bool
}

type ManagedTeamMember struct {
	Email       string `json:"email"`
	DisplayName string `json:"displayName"`
	UserRole    string `json:"userRole"`
	TeamRole    string `json:"teamRole"`
	AssignedAt  string `json:"assignedAt"`
	TeamID      int64  `json:"teamId"`
	UserID      int64  `json:"userId"`
	IsActive    bool   `json:"isActive"`
}

type ManagedTeam struct {
	Name      string              `json:"name"`
	CreatedAt string              `json:"createdAt"`
	UpdatedAt string              `json:"updatedAt"`
	Members   []ManagedTeamMember `json:"members"`
	ID        int64               `json:"id"`
}

type ManagedClient struct {
	Name           string
	PrimaryAddress string
	ID             int64
	QuotationCount int64
	Code           int16
}

type AdminAPI struct {
	ctx context.Context
}

func NewAdminAPI() *AdminAPI {
	return &AdminAPI{}
}

func (a *AdminAPI) SetContext(ctx context.Context) {
	a.ctx = ctx
}

func (a *AdminAPI) ListUsers() ([]ManagedUser, error) {
	client, err := api()
	if err != nil {
		return nil, err
	}
	var response struct {
		Users []ManagedUser `json:"users"`
	}
	if err := client.Get("/v1/admin/users", &response); err != nil {
		return nil, err
	}
	if response.Users == nil {
		response.Users = []ManagedUser{}
	}
	return NonNilList(response.Users), nil
}

func (a *AdminAPI) CreateUser(email, displayName, role string) (ManagedUser, error) {
	client, err := api()
	if err != nil {
		return ManagedUser{}, err
	}
	var user ManagedUser
	if err := client.Post("/v1/admin/users", map[string]string{
		"email":       email,
		"displayName": displayName,
		"role":        role,
	}, &user); err != nil {
		return ManagedUser{}, err
	}
	return user, nil
}

func normalizeManagedTeam(team ManagedTeam) ManagedTeam {
	team.Members = NonNilList(team.Members)
	return team
}

func (a *AdminAPI) ListTeams() ([]ManagedTeam, error) {
	client, err := api()
	if err != nil {
		return nil, err
	}
	var response struct {
		Teams []ManagedTeam `json:"teams"`
	}
	if err := client.Get("/v1/admin/teams", &response); err != nil {
		return nil, err
	}
	teams := make([]ManagedTeam, 0, len(response.Teams))
	for _, team := range response.Teams {
		teams = append(teams, normalizeManagedTeam(team))
	}
	return teams, nil
}

func (a *AdminAPI) CreateTeam(name string) (ManagedTeam, error) {
	client, err := api()
	if err != nil {
		return ManagedTeam{}, err
	}
	var team ManagedTeam
	if err := client.Post("/v1/admin/teams", map[string]string{"name": name}, &team); err != nil {
		return ManagedTeam{}, err
	}
	return normalizeManagedTeam(team), nil
}

func (a *AdminAPI) RenameTeam(id int64, name string) (ManagedTeam, error) {
	client, err := api()
	if err != nil {
		return ManagedTeam{}, err
	}
	var team ManagedTeam
	if err := client.Patch("/v1/admin/teams/"+itoa(id), map[string]string{"name": name}, &team); err != nil {
		return ManagedTeam{}, err
	}
	return normalizeManagedTeam(team), nil
}

func (a *AdminAPI) DeleteTeam(id int64) error {
	client, err := api()
	if err != nil {
		return err
	}
	return client.Delete("/v1/admin/teams/"+itoa(id), nil)
}

func (a *AdminAPI) SetTeamMember(teamID, userID int64, teamRole string) (ManagedTeamMember, error) {
	client, err := api()
	if err != nil {
		return ManagedTeamMember{}, err
	}
	var member ManagedTeamMember
	if err := client.Put("/v1/admin/teams/"+itoa(teamID)+"/members/"+itoa(userID), map[string]string{
		"teamRole": teamRole,
	}, &member); err != nil {
		return ManagedTeamMember{}, err
	}
	return member, nil
}

func (a *AdminAPI) RemoveTeamMember(teamID, userID int64) error {
	client, err := api()
	if err != nil {
		return err
	}
	return client.Delete("/v1/admin/teams/"+itoa(teamID)+"/members/"+itoa(userID), nil)
}

func (a *AdminAPI) SetUserRole(id int64, role string) error {
	client, err := api()
	if err != nil {
		return err
	}
	return client.Patch("/v1/admin/users/"+itoa(id)+"/role", map[string]string{
		"role": role,
	}, nil)
}

func (a *AdminAPI) SetUserActive(id int64, active bool) error {
	client, err := api()
	if err != nil {
		return err
	}
	return client.Patch("/v1/admin/users/"+itoa(id)+"/active", map[string]bool{
		"active": active,
	}, nil)
}

func (a *AdminAPI) DeleteUser(id int64) (string, error) {
	client, err := api()
	if err != nil {
		return "", err
	}
	var response struct {
		Email string `json:"email"`
	}
	if err := client.Delete("/v1/admin/users/"+itoa(id), &response); err != nil {
		return "", err
	}
	return response.Email, nil
}

func (a *AdminAPI) IssuePasswordReset(id int64) (string, error) {
	client, err := api()
	if err != nil {
		return "", err
	}
	var response struct {
		Token string `json:"token"`
	}
	if err := client.Post("/v1/admin/users/"+itoa(id)+"/reset", nil, &response); err != nil {
		return "", err
	}
	return response.Token, nil
}

type EmailChangeResult struct {
	Email         string
	PreviousEmail string
}

func (a *AdminAPI) SetUserEmail(id int64, email string) (EmailChangeResult, error) {
	client, err := api()
	if err != nil {
		return EmailChangeResult{}, err
	}
	var response struct {
		Email         string `json:"email"`
		PreviousEmail string `json:"previousEmail"`
	}
	if err := client.Patch("/v1/admin/users/"+itoa(id)+"/email", map[string]string{
		"email": email,
	}, &response); err != nil {
		return EmailChangeResult{}, err
	}
	return EmailChangeResult{Email: response.Email, PreviousEmail: response.PreviousEmail}, nil
}

type EmailChangeRow struct {
	Email         string
	DisplayName   string
	ProposedEmail string
	Status        string
	RequestedAt   string
	ID            int64
	UserID        int64
}

func (a *AdminAPI) ListEmailChangeRequests() ([]EmailChangeRow, error) {
	client, err := api()
	if err != nil {
		return nil, err
	}
	var response struct {
		Requests []EmailChangeRow `json:"requests"`
	}
	if err := client.Get("/v1/admin/email-change-requests", &response); err != nil {
		return nil, err
	}
	if response.Requests == nil {
		response.Requests = []EmailChangeRow{}
	}
	return response.Requests, nil
}

func (a *AdminAPI) DecideEmailChange(id int64, approve bool) error {
	client, err := api()
	if err != nil {
		return err
	}
	action := "reject"
	if approve {
		action = "approve"
	}
	return client.Post("/v1/admin/email-change-requests/"+itoa(id)+"/"+action, nil, nil)
}

type CompanyProfile struct {
	ThemeQDeep       string
	ThemePSoft       string
	Phone            string
	Email            string
	TaxID            string
	ThemePInk        string
	ThemeQSoft       string
	LegalName        string
	Address          string
	ThemeQInk        string
	ThemePDeep       string
	ThemePAccent     string
	ThemeQAccent     string
	Currency         string
	CanonicalUoM     string
	ApprovalRequired bool `json:"approvalRequired"`
	HasLogo          bool
}

type CompanyUnit struct {
	Value string
	Label string
}

type CompanyLabelEntry struct {
	Key       string
	Value     string
	Default   string
	MaxLength int
	Terms     bool
}

func (a *AdminAPI) GetCompanyLabels() ([]CompanyLabelEntry, error) {
	client, err := api()
	if err != nil {
		return nil, err
	}
	var response struct {
		Labels []CompanyLabelEntry `json:"labels"`
	}
	if err := client.Get("/v1/company/labels", &response); err != nil {
		return nil, err
	}
	if response.Labels == nil {
		response.Labels = []CompanyLabelEntry{}
	}
	return NonNilList(response.Labels), nil
}

func (a *AdminAPI) UpdateCompanyLabels(entries []CompanyLabelEntry) ([]CompanyLabelEntry, error) {
	client, err := api()
	if err != nil {
		return nil, err
	}
	if entries == nil {
		entries = []CompanyLabelEntry{}
	}
	var response struct {
		Labels []CompanyLabelEntry `json:"labels"`
	}
	if err := client.Put("/v1/admin/company/labels", map[string]any{
		"labels": entries,
	}, &response); err != nil {
		return nil, err
	}
	if response.Labels == nil {
		response.Labels = []CompanyLabelEntry{}
	}
	return NonNilList(response.Labels), nil
}

func (a *AdminAPI) GetPortalPreviewHTML(verdict, deep, accent, soft, ink string) (string, error) {
	client, err := api()
	if err != nil {
		return "", err
	}
	return client.GetBody(PortalPreviewPath(verdict, deep, accent, soft, ink))
}

func PortalPreviewPath(verdict, deep, accent, soft, ink string) string {
	values := url.Values{}
	values.Set("verdict", verdict)
	for _, pair := range [][2]string{{"deep", deep}, {"accent", accent}, {"soft", soft}, {"ink", ink}} {
		values.Set(pair[0], pair[1])
	}
	return "/v1/admin/company/portal-preview?" + values.Encode()
}

func (a *AdminAPI) GetCompanyProfile() (CompanyProfile, error) {
	client, err := api()
	if err != nil {
		return CompanyProfile{}, err
	}
	var profile CompanyProfile
	if err := client.Get("/v1/admin/company", &profile); err != nil {
		return CompanyProfile{}, err
	}
	return profile, nil
}

func (a *AdminAPI) UpdateCompanyProfile(profile CompanyProfile) (CompanyProfile, error) {
	client, err := api()
	if err != nil {
		return CompanyProfile{}, err
	}
	var updated CompanyProfile
	if err := client.Put("/v1/admin/company", map[string]any{
		"legalName":        profile.LegalName,
		"address":          profile.Address,
		"phone":            profile.Phone,
		"email":            profile.Email,
		"taxId":            profile.TaxID,
		"currency":         profile.Currency,
		"canonicalUoM":     profile.CanonicalUoM,
		"approvalRequired": profile.ApprovalRequired,
		"themeQDeep":       profile.ThemeQDeep,
		"themeQAccent":     profile.ThemeQAccent,
		"themeQSoft":       profile.ThemeQSoft,
		"themeQInk":        profile.ThemeQInk,
		"themePDeep":       profile.ThemePDeep,
		"themePAccent":     profile.ThemePAccent,
		"themePSoft":       profile.ThemePSoft,
		"themePInk":        profile.ThemePInk,
	}, &updated); err != nil {
		return CompanyProfile{}, err
	}
	return updated, nil
}

func (a *AdminAPI) SetCompanyApprovalRequired(required bool) (CompanyProfile, error) {
	client, err := api()
	if err != nil {
		return CompanyProfile{}, err
	}
	var updated CompanyProfile
	if err := client.Put("/v1/admin/company/approvals", map[string]bool{
		"approvalRequired": required,
	}, &updated); err != nil {
		return CompanyProfile{}, err
	}
	return updated, nil
}

func (a *AdminAPI) UpdateCompanyGeneral(legalName, address, phone, email, taxID, currency string) (CompanyProfile, error) {
	client, err := api()
	if err != nil {
		return CompanyProfile{}, err
	}
	var updated CompanyProfile
	if err := client.Put("/v1/admin/company/general", map[string]string{
		"legalName": legalName,
		"address":   address,
		"phone":     phone,
		"email":     email,
		"taxId":     taxID,
		"currency":  currency,
	}, &updated); err != nil {
		return CompanyProfile{}, err
	}
	return updated, nil
}

func (a *AdminAPI) UpdateQuotationTheme(deep, accent, soft, ink string) (CompanyProfile, error) {
	return a.updateTheme("/v1/admin/company/theme/quotation", deep, accent, soft, ink)
}

func (a *AdminAPI) UpdatePortalTheme(deep, accent, soft, ink string) (CompanyProfile, error) {
	return a.updateTheme("/v1/admin/company/theme/portal", deep, accent, soft, ink)
}

func (a *AdminAPI) updateTheme(path, deep, accent, soft, ink string) (CompanyProfile, error) {
	client, err := api()
	if err != nil {
		return CompanyProfile{}, err
	}
	var updated CompanyProfile
	if err := client.Put(path, map[string]string{
		"deep": deep, "accent": accent, "soft": soft, "ink": ink,
	}, &updated); err != nil {
		return CompanyProfile{}, err
	}
	return updated, nil
}

func (a *AdminAPI) GetCompanyUnits() ([]CompanyUnit, error) {
	client, err := api()
	if err != nil {
		return nil, err
	}
	var response struct {
		Units []CompanyUnit `json:"units"`
	}
	if err := client.Get("/v1/company/units", &response); err != nil {
		return nil, err
	}
	if response.Units == nil {
		response.Units = []CompanyUnit{}
	}
	return NonNilList(response.Units), nil
}

func (a *AdminAPI) UpdateCompanyUnits(units []CompanyUnit, canonicalUoM string) ([]CompanyUnit, error) {
	client, err := api()
	if err != nil {
		return nil, err
	}
	var updated struct {
		Units []CompanyUnit `json:"units"`
	}
	if err := client.Put("/v1/admin/company/units", map[string]any{
		"units":        units,
		"canonicalUoM": canonicalUoM,
	}, &updated); err != nil {
		return nil, err
	}
	if updated.Units == nil {
		updated.Units = []CompanyUnit{}
	}
	return NonNilList(updated.Units), nil
}

func (a *AdminAPI) GetCurrencyCatalogue() []currency.CurrencyInfo {
	return currency.Catalogue()
}

type CompanyLogo struct {
	LogoBase64 string
	LogoMime   string
	BuiltIn    bool
}

func (a *AdminAPI) GetCompanyLogo() (CompanyLogo, error) {
	client, err := api()
	if err != nil {
		return CompanyLogo{}, err
	}
	var logo CompanyLogo
	if err := client.Get("/v1/admin/company/logo", &logo); err != nil {
		return CompanyLogo{}, err
	}
	return logo, nil
}

func (a *AdminAPI) SetCompanyLogo(logoBase64, logoMime string) error {
	client, err := api()
	if err != nil {
		return err
	}
	return client.Put("/v1/admin/company/logo", map[string]string{
		"logoBase64": logoBase64,
		"logoMime":   logoMime,
	}, nil)
}

func (a *AdminAPI) ClearCompanyLogo() error {
	client, err := api()
	if err != nil {
		return err
	}
	return client.Delete("/v1/admin/company/logo", nil)
}

func (a *AdminAPI) ListClients() ([]ManagedClient, error) {
	client, err := api()
	if err != nil {
		return nil, err
	}
	var response struct {
		Clients []ManagedClient `json:"clients"`
	}
	if err := client.Get("/v1/clients", &response); err != nil {
		return nil, err
	}
	if response.Clients == nil {
		response.Clients = []ManagedClient{}
	}
	return NonNilList(response.Clients), nil
}

func (a *AdminAPI) CreateClient(code int64, name, address string) (ManagedClient, error) {
	client, err := api()
	if err != nil {
		return ManagedClient{}, err
	}
	var created ManagedClient
	if err := client.Post("/v1/admin/clients", map[string]any{
		"code": code, "name": name, "address": address,
	}, &created); err != nil {
		return ManagedClient{}, err
	}
	return created, nil
}

func (a *AdminAPI) UpdateClient(id int64, name, address string) (ManagedClient, error) {
	client, err := api()
	if err != nil {
		return ManagedClient{}, err
	}
	var updated ManagedClient
	if err := client.Patch("/v1/admin/clients/"+itoa(id), map[string]string{
		"name": name, "address": address,
	}, &updated); err != nil {
		return ManagedClient{}, err
	}
	return updated, nil
}

func (a *AdminAPI) DeleteClient(id int64) (string, error) {
	client, err := api()
	if err != nil {
		return "", err
	}
	var response struct {
		Name string `json:"name"`
	}
	if err := client.Delete("/v1/admin/clients/"+itoa(id), &response); err != nil {
		return "", err
	}
	return response.Name, nil
}

func (a *AdminAPI) ListDeletionRequests() ([]DeletionRequest, error) {
	client, err := api()
	if err != nil {
		return nil, err
	}
	var response struct {
		Requests []DeletionRequest `json:"requests"`
	}
	if err := client.Get("/v1/admin/deletion-requests", &response); err != nil {
		return nil, err
	}
	if response.Requests == nil {
		response.Requests = []DeletionRequest{}
	}
	return response.Requests, nil
}

func (a *AdminAPI) DecideDeletion(id int64, approve bool) error {
	client, err := api()
	if err != nil {
		return err
	}
	action := "reject"
	if approve {
		action = "approve"
	}
	return client.Post("/v1/admin/deletion-requests/"+itoa(id)+"/"+action, nil, nil)
}

func itoa(n int64) string {
	if n == 0 {
		return "0"
	}
	negative := n < 0
	if negative {
		n = -n
	}
	var digits []byte
	for n > 0 {
		digits = append([]byte{byte('0' + n%10)}, digits...)
		n /= 10
	}
	if negative {
		return "-" + string(digits)
	}
	return string(digits)
}

func (a *AdminAPI) ExportCompanyData() (string, error) {
	client, err := api()
	if err != nil {
		return "", err
	}
	filename, data, err := client.Download("/v1/admin/company/export", "vera-company-export.zip")
	if err != nil {
		return "", err
	}
	filePath, err := saveFileDialog(a.ctx, runtime.SaveDialogOptions{
		Title:           "Save Company Data Export",
		DefaultFilename: filename,
		Filters:         []runtime.FileFilter{{DisplayName: "ZIP Archive (*.zip)", Pattern: "*.zip"}},
	})
	if err != nil {
		return "", fmt.Errorf("open save dialog: %w", err)
	}
	if filePath == "" {
		return "", fmt.Errorf("user cancelled")
	}
	if err := os.WriteFile(filePath, data, 0o600); err != nil {
		return "", fmt.Errorf("write export: %w", err)
	}
	return filePath, nil
}

type CompanyDeleteResult struct {
	Deleted          bool
	OrganizationID   string
	OrganizationName string
	StorageWarning   string
}

func (a *AdminAPI) DeleteCompany(confirmName, password string) (CompanyDeleteResult, error) {
	client, err := api()
	if err != nil {
		return CompanyDeleteResult{}, err
	}
	var result CompanyDeleteResult
	if err := client.Post("/v1/admin/company/delete", map[string]string{
		"confirmName": confirmName,
		"password":    password,
	}, &result); err != nil {
		return CompanyDeleteResult{}, err
	}
	return result, nil
}
