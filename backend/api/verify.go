package api

import (
	"context"
	"crypto/ed25519"
	"embed"
	"html/template"
	"io"
	"net"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/labstack/echo/v4"

	"vera-app/backend"
	"vera-app/backend/currency"
	"vera-app/backend/store"
	"vera-app/backend/theme"
)

//go:embed verify_template.html
var verifyTemplateFS embed.FS

var verifyTemplate = template.Must(template.ParseFS(verifyTemplateFS, "verify_template.html"))

var shortIDPattern = regexp.MustCompile(`^[0-9a-f]{16}$`)

const (
	verdictValid       = "valid"
	verdictSuperseded  = "superseded"
	verdictMismatch    = "mismatch"
	verdictNotFound    = "notfound"
	verdictUnavailable = "unavailable"
)

type verifyFieldDiff struct {
	Label   string
	Claimed string
	Record  string
	Meaning string
	Matches bool
}

type verifyView struct {
	Issuer       string
	Total        string
	PPN          string
	Detail       string
	LookupID     string
	QuoteNo      string
	Revision     string
	Headline     string
	IssueDate    string
	Verdict      string
	Recipient    string
	Portal       theme.PortalPalette
	Diffs        []verifyFieldDiff
	AnyClaim     bool
	LookupFailed bool
}

func (v verifyView) IsVerified() bool   { return v.Verdict == verdictValid }
func (v verifyView) IsSuperseded() bool { return v.Verdict == verdictSuperseded }
func (v verifyView) IsMismatch() bool   { return v.Verdict == verdictMismatch }
func (v verifyView) IsNotFound() bool   { return v.Verdict == verdictNotFound }
func (v verifyView) IsUnavailable() bool {
	return v.Verdict == verdictUnavailable
}

const (
	maxLookupInput = 256
	maxClaimNumber = 32
	maxClaimAmount = 32
	maxVerifyBody  = 4096
)

const verificationCSP = "default-src 'none'; style-src 'unsafe-inline'; " +
	"form-action 'self'; base-uri 'none'; frame-ancestors 'none'"

func sanitizeLookupInput(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if len(trimmed) > maxLookupInput {
		return ""
	}
	return trimmed
}

func sanitizeClaim(field, raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	switch field {
	case "number":
		if len(trimmed) > maxClaimNumber {
			return ""
		}
		return onlyDigits(trimmed)
	case "amount":
		if len(trimmed) > maxClaimAmount {
			return ""
		}
		return trimmed
	default:
		return ""
	}
}

func normalizeLookupID(raw string) string {
	trimmed := strings.ToLower(strings.TrimSpace(raw))
	if trimmed == "" {
		return ""
	}
	if shortIDPattern.MatchString(trimmed) {
		return trimmed
	}
	for _, field := range strings.FieldsFunc(trimmed, func(r rune) bool {
		return r == '/' || r == '?' || r == '#' || r == '&' || r == '='
	}) {
		candidate := strings.TrimSpace(field)
		if shortIDPattern.MatchString(candidate) {
			return candidate
		}
	}
	return ""
}

func verifyTitles(verdict string) (headline, detail string) {
	switch verdict {
	case verdictValid:
		return "Verified", "This document matches the record issued by the company."
	case verdictSuperseded:
		return "Superseded", "This revision is genuine, but a newer revision replaced it. Ask for the current one."
	case verdictMismatch:
		return "Does not match our records", "The details on this document differ from the issued record."
	case verdictUnavailable:
		return "Verification unavailable", "This server is not configured to verify documents right now."
	default:
		return "Not found", "No quotation matches this code. Check the code, or contact us to confirm."
	}
}

func (s *Server) renderVerify(context echo.Context, status int, view verifyView) error {
	defaultHeadline, defaultDetail := verifyTitles(view.Verdict)
	if view.Headline == "" {
		view.Headline = defaultHeadline
	}
	if view.Detail == "" {
		view.Detail = defaultDetail
	}
	if view.Portal.Deep == "" {
		view.Portal = theme.DefaultTheme().ResolvePortal()
	}
	context.Response().Header().Set("Content-Type", "text/html; charset=utf-8")
	context.Response().Header().Set("X-Content-Type-Options", "nosniff")
	context.Response().Header().Set("X-Frame-Options", "DENY")
	context.Response().Header().Set("Referrer-Policy", "no-referrer")
	context.Response().Header().Set("Content-Security-Policy", verificationCSP)
	context.Response().Header().Set("Cache-Control", "no-store, max-age=0")
	return context.Render(status, "verify_template.html", view)
}

type verifyRenderer struct{}

func (r *verifyRenderer) Render(w io.Writer, name string, data interface{}, context echo.Context) error {
	return verifyTemplate.ExecuteTemplate(w, name, data)
}

func (s *Server) verifyDocument(httpContext echo.Context, lookupID string, claims map[string]string) verifyView {
	view := verifyView{
		Verdict:  verdictNotFound,
		LookupID: strings.TrimSpace(lookupID),
		AnyClaim: len(claims) > 0,
		Portal:   theme.DefaultTheme().ResolvePortal(),
	}

	normalized := normalizeLookupID(lookupID)
	if normalized == "" {
		return view
	}
	view.LookupID = normalized

	requestContext := httpContext.Request().Context()
	orgID, found, err := s.database.OrgForVerificationShortIDWithError(requestContext, normalized)
	if err != nil {
		view.Verdict = verdictUnavailable
		view.Detail = "Verification is temporarily unavailable. Please try again shortly."
		view.LookupFailed = true
		return view
	}
	if !found {
		return view
	}
	verifyContext := store.ContextWithOrg(requestContext, orgID)
	evidence, err := s.database.GetRevisionEvidenceByShortID(verifyContext, normalized)
	if err != nil {
		superseded, supersededErr := s.database.GetSupersededRevisionEvidenceByShortID(verifyContext, normalized)
		if supersededErr != nil {
			return view
		}
		return s.verifySupersededRevision(verifyContext, view, superseded.RevisionEvidence, claims)
	}

	verifyDisplay(&view, evidence)

	if profile, err := s.database.GetCompanyProfileForVerification(verifyContext); err == nil {
		verifyBrand(&view, profile.ThemePDeep, profile.ThemePAccent, profile.ThemePSoft, profile.ThemePInk)
		if view.Issuer == "" {
			view.Issuer = profile.LegalName
		}
	}

	if evidence.Signature == "" {
		if s.signer == nil {
			view.Verdict = verdictUnavailable
			return view
		}
		signature, digest := s.signer.SignRevision(backend.SignableFromEvidence(evidence))
		if err := s.database.SaveRevisionSignature(verifyContext, evidence.ShortID, signature,
			s.signer.KeyID(), digest); err != nil {
			view.Verdict = verdictUnavailable
			return view
		}
		evidence.Signature = signature
		evidence.SigKeyID = s.signer.KeyID()
	}

	publicKey, err := s.resolveSigningKey(verifyContext, evidence.SigKeyID)
	if err != nil {
		view.Verdict = verdictUnavailable
		return view
	}
	if !backend.VerifyRevision(publicKey, backend.SignableFromEvidence(evidence), evidence.Signature) {
		view.Verdict = verdictMismatch
		view.Detail = "The stored record does not match its issued signature, which means it was altered after issue."
		return view
	}

	if len(claims) > 0 {
		for _, diff := range compareClaims(claims, evidence) {
			if diff.Matches {
				continue
			}
			view.Diffs = append(view.Diffs, diff)
		}
		if len(view.Diffs) > 0 {
			view.Verdict = verdictMismatch
			view.Detail = "The details below differ from the issued record."
			return view
		}
	}

	latest, err := s.database.LatestRevisionNumber(verifyContext, evidence.QuotationID)
	if err == nil && latest > evidence.RevisionNumber {
		view.Verdict = verdictSuperseded
		view.Detail = "This revision is genuine, but " + "Rev " + pad2(latest) + " replaced it. Ask for the current revision."
		return view
	}

	view.Verdict = verdictValid
	return view
}

func (s *Server) verifySupersededRevision(
	requestContext context.Context,
	view verifyView,
	evidence store.RevisionEvidence,
	claims map[string]string,
) verifyView {
	verifyDisplay(&view, evidence)

	if profile, err := s.database.GetCompanyProfileForVerification(requestContext); err == nil {
		verifyBrand(&view, profile.ThemePDeep, profile.ThemePAccent, profile.ThemePSoft, profile.ThemePInk)
		if view.Issuer == "" {
			view.Issuer = profile.LegalName
		}
	}

	publicKey, err := s.resolveSigningKey(requestContext, evidence.SigKeyID)
	if err != nil {
		view.Verdict = verdictUnavailable
		return view
	}
	if !backend.VerifyRevision(publicKey, backend.SignableFromEvidence(evidence), evidence.Signature) {
		view.Verdict = verdictMismatch
		view.Detail = "The stored record does not match its issued signature, which means it was altered after issue."
		return view
	}

	if len(claims) > 0 {
		for _, diff := range compareClaims(claims, evidence) {
			if diff.Matches {
				continue
			}
			view.Diffs = append(view.Diffs, diff)
		}
		if len(view.Diffs) > 0 {
			view.Verdict = verdictMismatch
			view.Detail = "The details below differ from the issued record."
			return view
		}
	}

	view.Verdict = verdictSuperseded
	view.Detail = "This revision is genuine, but it was corrected and replaced. Ask for the current copy."
	return view
}

func (s *Server) resolveSigningKey(requestContext context.Context, keyID string) (ed25519.PublicKey, error) {
	record, err := s.database.GetSigningKey(requestContext, keyID)
	if err != nil {
		return nil, err
	}
	return backend.PublicKeyFromHex(record.PublicKey)
}

func compareClaims(claims map[string]string, evidence store.RevisionEvidence) []verifyFieldDiff {
	diffs := make([]verifyFieldDiff, 0, 2)
	if claimed, ok := claims["number"]; ok && strings.TrimSpace(claimed) != "" {
		normalized := strings.TrimSpace(claimed)
		diffs = append(diffs, verifyFieldDiff{
			Label: "Quotation number", Claimed: normalized, Record: evidence.QuoteNumber,
			Matches: normalized == evidence.QuoteNumber,
			Meaning: "A different number means this document is not the one it claims to be.",
		})
	}
	if claimed, ok := claims["amount"]; ok && strings.TrimSpace(claimed) != "" {
		matches := claimAmountMatches(evidence.Currency, claimed, evidence.GrandTotal)
		diffs = append(diffs, verifyFieldDiff{
			Label: "Grand total", Claimed: formatClaimAmount(evidence.Currency, claimed), Record: moneyWithSymbol(evidence.Currency, evidence.GrandTotal),
			Matches: matches,
			Meaning: "A changed amount is the most common sign of an altered document.",
		})
	}
	return diffs
}

func claimAmountMatches(code, claimed string, record int64) bool {
	if parsed, err := currency.ParseMinor(code, claimed); err == nil {
		return parsed == record
	}
	digits := onlyDigits(claimed)
	recordNumber := strconv.FormatInt(record, 10)
	return digits != "" && digits == recordNumber
}

func onlyDigits(value string) string {
	var b strings.Builder
	for _, r := range value {
		if r >= '0' && r <= '9' {
			b.WriteRune(r)
		}
	}
	return b.String()
}

func formatClaimAmount(code, value string) string {
	if parsed, err := currency.ParseMinor(code, value); err == nil {
		return moneyWithSymbol(code, parsed)
	}
	digits := onlyDigits(value)
	if digits == "" {
		return strings.TrimSpace(value)
	}
	number, err := strconv.ParseInt(digits, 10, 64)
	if err != nil {
		return strings.TrimSpace(value)
	}
	return moneyWithSymbol(code, number)
}

func pad2(n int16) string {
	if n < 10 {
		return "0" + strconv.Itoa(int(n))
	}
	return strconv.Itoa(int(n))
}

func (s *Server) verifyPage(context echo.Context) error {
	if !s.verifyLimiter.allow(clientIP(context)) {
		return s.renderVerify(context, http.StatusTooManyRequests,
			verifyView{Verdict: verdictUnavailable, LookupID: "", Detail: "Too many checks from this device. Please wait a moment and try again."})
	}
	view := s.verifyDocument(context, sanitizeLookupInput(context.Param("id")), nil)
	status := http.StatusOK
	if view.IsNotFound() {
		status = http.StatusNotFound
	}
	if view.LookupFailed {
		status = http.StatusServiceUnavailable
	}
	return s.renderVerify(context, status, view)
}

func (s *Server) verifySubmit(context echo.Context) error {
	if !s.verifyLimiter.allow(clientIP(context)) {
		return s.renderVerify(context, http.StatusTooManyRequests,
			verifyView{Verdict: verdictUnavailable, Detail: "Too many checks from this device. Please wait a moment and try again."})
	}
	id := sanitizeLookupInput(context.FormValue("id"))
	claims := map[string]string{}
	for _, field := range []string{"number", "amount"} {
		if value := sanitizeClaim(field, context.FormValue(field)); value != "" {
			claims[field] = value
		}
	}
	view := s.verifyDocument(context, id, claims)
	status := http.StatusOK
	if view.IsNotFound() {
		status = http.StatusNotFound
	}
	if view.LookupFailed {
		status = http.StatusServiceUnavailable
	}
	return s.renderVerify(context, status, view)
}

func clientIP(context echo.Context) string {
	if forwarded := context.Request().Header.Get("X-Forwarded-For"); forwarded != "" && len(forwarded) <= 512 {
		parts := strings.Split(forwarded, ",")
		for i := len(parts) - 1; i >= 0; i-- {
			candidate := strings.TrimSpace(parts[i])
			if net.ParseIP(candidate) != nil {
				return candidate
			}
		}
	}
	if host, _, err := net.SplitHostPort(context.Request().RemoteAddr); err == nil {
		if net.ParseIP(host) != nil {
			return host
		}
	}
	return "unknown"
}

type ipRateLimiter struct {
	windowEnd time.Time
	seen      map[string]int
	window    time.Duration
	limit     int
	maxKeys   int
	mu        sync.Mutex
}

const maxTrackedIPsPerWindow = 20000

func newIPRateLimiter(limit int, window time.Duration) *ipRateLimiter {
	return &ipRateLimiter{
		limit:     limit,
		window:    window,
		maxKeys:   maxTrackedIPsPerWindow,
		seen:      map[string]int{},
		windowEnd: time.Now().Add(window),
	}
}

func (l *ipRateLimiter) allow(ip string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	if now.After(l.windowEnd) || len(l.seen) >= l.maxKeys {
		l.seen = map[string]int{}
		l.windowEnd = now.Add(l.window)
	}
	l.seen[ip]++
	return l.seen[ip] <= l.limit
}
