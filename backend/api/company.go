package api

import (
	"encoding/base64"
	"fmt"
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"

	"vera-app/backend"
	"vera-app/backend/labels"
	"vera-app/backend/store"
)

func companyDTO(profile store.CompanyProfile) map[string]any {
	return map[string]any{
		"legalName":        profile.LegalName,
		"address":          profile.Address,
		"phone":            profile.Phone,
		"email":            profile.Email,
		"taxId":            profile.TaxID,
		"hasLogo":          profile.HasLogo,
		"currency":         profile.Currency,
		"canonicalUoM":     profile.CanonicalUoM,
		"themeQDeep":       profile.ThemeQDeep,
		"themeQAccent":     profile.ThemeQAccent,
		"themeQSoft":       profile.ThemeQSoft,
		"themeQInk":        profile.ThemeQInk,
		"themePDeep":       profile.ThemePDeep,
		"themePAccent":     profile.ThemePAccent,
		"themePSoft":       profile.ThemePSoft,
		"themePInk":        profile.ThemePInk,
		"approvalRequired": profile.ApprovalRequired,
	}
}

func (s *Server) getCompanyProfile(context echo.Context) error {
	profile, err := s.database.GetCompanyProfile(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "load company profile"})
	}
	return context.JSON(http.StatusOK, companyDTO(profile))
}

func (s *Server) getCompanyIdentity(context echo.Context) error {
	profile, err := s.database.GetCompanyProfile(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "load company profile"})
	}
	return context.JSON(http.StatusOK, companyDTO(profile))
}

func (s *Server) updateCompanyGeneral(context echo.Context) error {
	var request struct {
		LegalName string `json:"legalName"`
		Address   string `json:"address"`
		Phone     string `json:"phone"`
		Email     string `json:"email"`
		TaxID     string `json:"taxId"`
		Currency  string `json:"currency"`
	}
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	updated, err := s.database.UpdateCompanyGeneral(context.Request().Context(), store.CompanyProfile{
		LegalName: request.LegalName,
		Address:   request.Address,
		Phone:     request.Phone,
		Email:     request.Email,
		TaxID:     request.TaxID,
		Currency:  request.Currency,
	})
	if err != nil {
		switch {
		case strings.Contains(err.Error(), "required"):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "company legal name is required"})
		case strings.Contains(err.Error(), "invalid company email"),
			strings.Contains(err.Error(), "too long"),
			strings.Contains(err.Error(), "company currency"):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
		default:
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "update company profile"})
		}
	}
	me := sessionUser(context)
	actorID := me.ID
	_ = s.database.Audit(context.Request().Context(), &actorID, "company.update", nil, updated.LegalName)
	return context.JSON(http.StatusOK, companyDTO(updated))
}

func (s *Server) updateQuotationTheme(context echo.Context) error {
	var request struct {
		Deep   string `json:"deep"`
		Accent string `json:"accent"`
		Soft   string `json:"soft"`
		Ink    string `json:"ink"`
	}
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	updated, err := s.database.UpdateQuotationTheme(context.Request().Context(),
		request.Deep, request.Accent, request.Soft, request.Ink)
	if err != nil {
		if strings.Contains(err.Error(), "must be a #RRGGBB") {
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
		}
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "update company theme"})
	}
	me := sessionUser(context)
	actorID := me.ID
	_ = s.database.Audit(context.Request().Context(), &actorID, "company.quotation-theme.update", nil,
		themeAuditDetail(request.Deep, request.Accent, request.Soft, request.Ink))
	return context.JSON(http.StatusOK, companyDTO(updated))
}

func (s *Server) updatePortalTheme(context echo.Context) error {
	var request struct {
		Deep   string `json:"deep"`
		Accent string `json:"accent"`
		Soft   string `json:"soft"`
		Ink    string `json:"ink"`
	}
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	updated, err := s.database.UpdatePortalTheme(context.Request().Context(),
		request.Deep, request.Accent, request.Soft, request.Ink)
	if err != nil {
		if strings.Contains(err.Error(), "must be a #RRGGBB") {
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
		}
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "update company theme"})
	}
	me := sessionUser(context)
	actorID := me.ID
	_ = s.database.Audit(context.Request().Context(), &actorID, "company.portal-theme.update", nil,
		themeAuditDetail(request.Deep, request.Accent, request.Soft, request.Ink))
	return context.JSON(http.StatusOK, companyDTO(updated))
}

func themeAuditDetail(deep, accent, soft, ink string) string {
	values := []string{deep, accent, soft, ink}
	for i, value := range values {
		if strings.TrimSpace(value) == "" {
			values[i] = "-"
		}
	}
	return strings.Join(values, " ")
}

func (s *Server) updateCompanyProfile(context echo.Context) error {
	var request struct {
		LegalName        string `json:"legalName"`
		Address          string `json:"address"`
		Phone            string `json:"phone"`
		Email            string `json:"email"`
		TaxID            string `json:"taxId"`
		Currency         string `json:"currency"`
		CanonicalUoM     string `json:"canonicalUoM"`
		ThemeQDeep       string `json:"themeQDeep"`
		ThemeQAccent     string `json:"themeQAccent"`
		ThemeQSoft       string `json:"themeQSoft"`
		ThemeQInk        string `json:"themeQInk"`
		ThemePDeep       string `json:"themePDeep"`
		ThemePAccent     string `json:"themePAccent"`
		ThemePSoft       string `json:"themePSoft"`
		ThemePInk        string `json:"themePInk"`
		ApprovalRequired bool   `json:"approvalRequired"`
	}
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	updated, err := s.database.UpdateCompanyProfile(context.Request().Context(), store.CompanyProfile{
		LegalName:        request.LegalName,
		Address:          request.Address,
		Phone:            request.Phone,
		Email:            request.Email,
		TaxID:            request.TaxID,
		Currency:         request.Currency,
		CanonicalUoM:     request.CanonicalUoM,
		ThemeQDeep:       request.ThemeQDeep,
		ThemeQAccent:     request.ThemeQAccent,
		ThemeQSoft:       request.ThemeQSoft,
		ThemeQInk:        request.ThemeQInk,
		ThemePDeep:       request.ThemePDeep,
		ThemePAccent:     request.ThemePAccent,
		ThemePSoft:       request.ThemePSoft,
		ThemePInk:        request.ThemePInk,
		ApprovalRequired: request.ApprovalRequired,
	})
	if err != nil {
		switch {
		case strings.Contains(err.Error(), "required"):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "company legal name is required"})
		case strings.Contains(err.Error(), "invalid company email"),
			strings.Contains(err.Error(), "too long"),
			strings.Contains(err.Error(), "company currency"),
			strings.Contains(err.Error(), "canonical unit"),
			strings.Contains(err.Error(), "must be a #RRGGBB"):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
		default:
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "update company profile"})
		}
	}
	me := sessionUser(context)
	actorID := me.ID
	_ = s.database.Audit(context.Request().Context(), &actorID, "company.update", nil, updated.LegalName)
	return context.JSON(http.StatusOK, companyDTO(updated))
}

func (s *Server) updateCompanyApprovals(context echo.Context) error {
	var request struct {
		ApprovalRequired *bool `json:"approvalRequired"`
	}
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	if request.ApprovalRequired == nil {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "approvalRequired must be true or false"})
	}
	updated, err := s.database.SetCompanyApprovalRequired(context.Request().Context(), *request.ApprovalRequired)
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "update company approvals"})
	}
	me := sessionUser(context)
	actorID := me.ID
	_ = s.database.Audit(context.Request().Context(), &actorID, "company.approvals.update", nil,
		fmt.Sprintf("%t", *request.ApprovalRequired))
	return context.JSON(http.StatusOK, companyDTO(updated))
}

func (s *Server) setCompanyLogo(context echo.Context) error {
	var request struct {
		LogoBase64 string `json:"logoBase64"`
		LogoMime   string `json:"logoMime"`
	}
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	data, err := base64.StdEncoding.DecodeString(request.LogoBase64)
	if err != nil || len(data) == 0 {
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": "logo image data is required"})
	}
	profile, err := s.database.SetCompanyLogo(context.Request().Context(), data, request.LogoMime)
	if err != nil {
		switch {
		case strings.Contains(err.Error(), "must be PNG"),
			strings.Contains(err.Error(), "over 512KB"):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
		default:
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "save company logo"})
		}
	}
	me := sessionUser(context)
	actorID := me.ID
	_ = s.database.Audit(context.Request().Context(), &actorID, "company.logo.update", nil, profile.LogoMime)
	return context.JSON(http.StatusOK, map[string]any{"hasLogo": profile.HasLogo})
}

func (s *Server) clearCompanyLogo(context echo.Context) error {
	profile, err := s.database.SetCompanyLogo(context.Request().Context(), nil, "")
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "clear company logo"})
	}
	me := sessionUser(context)
	actorID := me.ID
	_ = s.database.Audit(context.Request().Context(), &actorID, "company.logo.clear", nil, "")
	return context.JSON(http.StatusOK, map[string]any{"hasLogo": profile.HasLogo})
}

func companyLabelsDTO(effective labels.DocumentLabels) map[string]any {
	declarations := labels.LabelDefaults()
	rows := make([]map[string]any, 0, len(declarations))
	for _, def := range declarations {
		rows = append(rows, map[string]any{
			"key":       string(def.Key),
			"value":     effective.Get(def.Key),
			"default":   def.Default,
			"maxLength": def.MaxLen,
			"terms":     def.Terms,
		})
	}
	return map[string]any{"labels": rows}
}

func (s *Server) getCompanyLabels(context echo.Context) error {
	effective, err := s.database.GetCompanyLabels(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "load company labels"})
	}
	return context.JSON(http.StatusOK, companyLabelsDTO(effective))
}

func (s *Server) updateCompanyLabels(context echo.Context) error {
	var request struct {
		Labels []struct {
			Key   string `json:"key"`
			Value string `json:"value"`
		} `json:"labels"`
	}
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	rows := make([]labels.CompanyLabel, 0, len(request.Labels))
	for _, label := range request.Labels {
		rows = append(rows, labels.CompanyLabel{Key: label.Key, Value: label.Value})
	}
	effective, err := s.database.UpdateCompanyLabels(context.Request().Context(), rows)
	if err != nil {
		if strings.Contains(err.Error(), "label ") {
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
		}
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "replace company labels"})
	}
	me := sessionUser(context)
	actorID := me.ID
	_ = s.database.Audit(context.Request().Context(), &actorID, "company.labels.update", nil,
		fmt.Sprintf("%d labels", len(rows)))
	return context.JSON(http.StatusOK, companyLabelsDTO(effective))
}

func companyUnitsDTO(units []store.CompanyUnit) map[string]any {
	rows := make([]map[string]any, 0, len(units))
	for _, unit := range units {
		rows = append(rows, map[string]any{"value": unit.Value, "label": unit.Label})
	}
	return map[string]any{"units": rows}
}

func (s *Server) getCompanyUnits(context echo.Context) error {
	units, err := s.database.GetCompanyUnits(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "load company units"})
	}
	return context.JSON(http.StatusOK, companyUnitsDTO(units))
}

func (s *Server) updateCompanyUnits(context echo.Context) error {
	var request struct {
		Units []struct {
			Value string `json:"value"`
			Label string `json:"label"`
		} `json:"units"`
		CanonicalUoM string `json:"canonicalUoM"`
	}
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	units := make([]store.CompanyUnit, 0, len(request.Units))
	for _, unit := range request.Units {
		units = append(units, store.CompanyUnit{Value: unit.Value, Label: unit.Label})
	}
	updated, err := s.database.UpdateCompanyUnits(context.Request().Context(), units, request.CanonicalUoM)
	if err != nil {
		switch {
		case strings.Contains(err.Error(), "at least one unit"),
			strings.Contains(err.Error(), "value is required"),
			strings.Contains(err.Error(), "is too long"),
			strings.Contains(err.Error(), "not shaped like a unit label"),
			strings.Contains(err.Error(), "label is required"),
			strings.Contains(err.Error(), "duplicates an earlier unit"),
			strings.Contains(err.Error(), "canonical unit"):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
		default:
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "replace company units"})
		}
	}
	me := sessionUser(context)
	actorID := me.ID
	detail := fmt.Sprintf("%d units", len(updated))
	if trimmed := strings.TrimSpace(request.CanonicalUoM); trimmed != "" {
		detail = fmt.Sprintf("%d units, canonical %s", len(updated), trimmed)
	}
	_ = s.database.Audit(context.Request().Context(), &actorID, "company.units.update", nil, detail)
	return context.JSON(http.StatusOK, companyUnitsDTO(updated))
}

func (s *Server) getCompanyLogo(context echo.Context) error {
	profile, err := s.database.GetCompanyProfile(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "load company logo"})
	}
	if profile.HasLogo {
		return context.JSON(http.StatusOK, map[string]any{
			"logoBase64": base64.StdEncoding.EncodeToString(profile.LogoBytes),
			"logoMime":   profile.LogoMime,
			"builtIn":    false,
		})
	}
	bakedIn, err := backend.BakedInLogo()
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "load built-in logo"})
	}
	return context.JSON(http.StatusOK, map[string]any{
		"logoBase64": base64.StdEncoding.EncodeToString(bakedIn),
		"logoMime":   "image/png",
		"builtIn":    true,
	})
}
