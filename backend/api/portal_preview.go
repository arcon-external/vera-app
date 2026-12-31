package api

import (
	"net/http"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"vera-app/backend/store"
	"vera-app/backend/theme"
)

var portalPreviewVerdicts = []string{
	verdictValid,
	verdictSuperseded,
	verdictMismatch,
	verdictNotFound,
	verdictUnavailable,
}

var portalPreviewParams = map[string]bool{
	"verdict": true,
	"deep":    true,
	"accent":  true,
	"soft":    true,
	"ink":     true,
}

const portalPreviewCSP = "default-src 'none'; style-src 'unsafe-inline'; " +
	"form-action 'self'; base-uri 'none'; frame-ancestors 'self'"

func previewEvidence() store.RevisionEvidence {
	return store.RevisionEvidence{
		QuoteNumber:      "15CC260001",
		RevisionNumber:   0,
		CreatedAt:        time.Date(2026, 10, 14, 0, 0, 0, 0, time.UTC),
		RecipientName:    "Budi Santoso",
		RecipientCompany: "PT Contoh Nusantara",
		IssuerName:       "",
		Currency:         "IDR",
		GrandTotal:       150_000_000_00,
		PpnAmount:        16_500_000_00,
		ItemCount:        3,
	}
}

func verifyDisplay(view *verifyView, evidence store.RevisionEvidence) {
	view.QuoteNo = evidence.QuoteNumber
	view.Revision = "Rev " + pad2(evidence.RevisionNumber)
	view.IssueDate = evidence.CreatedAt.Format("2 January 2006")
	view.Recipient = evidence.RecipientCompany
	view.Issuer = evidence.IssuerName
	view.Total = moneyWithSymbol(evidence.Currency, evidence.GrandTotal)
	if evidence.PpnAmount > 0 {
		view.PPN = moneyWithSymbol(evidence.Currency, evidence.PpnAmount)
	}
}

func verifyBrand(view *verifyView, deep, accent, soft, ink string) {
	view.Portal = theme.Theme{Deep: deep, Accent: accent, Soft: soft, Ink: ink}.ResolvePortal()
}

func previewViewFor(verdict string, portal theme.PortalPalette, issuer, detail string) verifyView {
	view := verifyView{
		Verdict:  verdict,
		LookupID: "",
		AnyClaim: false,
		Portal:   portal,
		Detail:   detail,
	}
	verifyDisplay(&view, previewEvidence())
	if view.Issuer == "" {
		view.Issuer = issuer
	}
	return view
}

const defaultPreviewIssuer = "PT Arcon Penta Persada"

func previewColor(value, fallback string) string {
	if len(value) == 7 && value[0] == '#' {
		valid := true
		for i := 1; i < 7; i++ {
			c := value[i]
			if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')) {
				valid = false
				break
			}
		}
		if valid {
			return value
		}
	}
	return fallback
}

func isPortalPreviewVerdict(verdict string) bool {
	for _, candidate := range portalPreviewVerdicts {
		if candidate == verdict {
			return true
		}
	}
	return false
}

func (s *Server) portalPreview(context echo.Context) error {
	if !s.previewLimiter.allow(clientIP(context)) {
		return s.renderPortalPreview(context, http.StatusTooManyRequests, previewViewFor(
			verdictUnavailable, theme.DefaultTheme().ResolvePortal(), "",
			"Too many previews from this device. Please wait a moment and try again."))
	}

	query := context.QueryParams()
	for name := range query {
		if !portalPreviewParams[name] {
			return context.JSON(http.StatusBadRequest, map[string]string{
				"error": "unknown preview parameter: " + name,
			})
		}
	}

	verdict := strings.ToLower(strings.TrimSpace(context.QueryParam("verdict")))
	if !isPortalPreviewVerdict(verdict) {
		return context.JSON(http.StatusBadRequest, map[string]string{
			"error": "unknown verdict: " + verdict,
		})
	}

	themeInput := theme.Theme{
		Deep:   previewColor(context.QueryParam("deep"), theme.DefaultDeep),
		Accent: previewColor(context.QueryParam("accent"), theme.DefaultAccent),
		Soft:   previewColor(context.QueryParam("soft"), theme.DefaultSoft),
		Ink:    previewColor(context.QueryParam("ink"), theme.DefaultInk),
	}

	issuer := ""
	if profile, err := s.database.GetCompanyProfile(context.Request().Context()); err == nil {
		issuer = profile.LegalName
	}

	view := previewViewFor(verdict, themeInput.ResolvePortal(), issuer, "")
	if view.Issuer == "" {
		view.Issuer = defaultPreviewIssuer
	}
	return s.renderPortalPreview(context, http.StatusOK, view)
}

func (s *Server) renderPortalPreview(context echo.Context, status int, view verifyView) error {
	if view.Headline == "" {
		headline, detail := verifyTitles(view.Verdict)
		view.Headline = headline
		if view.Detail == "" {
			view.Detail = detail
		}
	}
	if view.Portal.Deep == "" {
		view.Portal = theme.DefaultTheme().ResolvePortal()
	}
	context.Response().Header().Set("Content-Type", "text/html; charset=utf-8")
	context.Response().Header().Set("X-Content-Type-Options", "nosniff")
	context.Response().Header().Set("X-Frame-Options", "SAMEORIGIN")
	context.Response().Header().Set("Referrer-Policy", "no-referrer")
	context.Response().Header().Set("Content-Security-Policy", portalPreviewCSP)
	context.Response().Header().Set("Cache-Control", "no-store, max-age=0")
	return context.Render(status, "verify_template.html", view)
}
