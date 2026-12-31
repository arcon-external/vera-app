package api

import (
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"vera-app/backend"
	"vera-app/backend/store"
	"vera-app/backend/theme"
)

func previewHandler(t *testing.T, server *Server, path string) (int, string, http.Header) {
	t.Helper()
	request := httptest.NewRequest(http.MethodGet, path, nil)
	recorder := httptest.NewRecorder()
	context := server.echo.NewContext(request, recorder)
	context.Set("user", store.AuthUser{Role: "admin"})
	if err := server.portalPreview(context); err != nil {
		t.Fatalf("portalPreview(%s): %v", path, err)
	}
	return recorder.Code, recorder.Body.String(), recorder.Header()
}

func previewServer() *Server {
	return NewServer(&store.Store{}, nil, nil)
}

func previewPathWith(verdict, extra string) string {
	path := backend.PortalPreviewPath(verdict, "#1A237E", "#284AF3", "#D6E4FF", "#1a1a1a")
	if extra == "" {
		return path
	}
	return path + "&" + extra
}

var verdictMarks = map[string]string{
	verdictValid:       "Verified",
	verdictSuperseded:  "Superseded",
	verdictMismatch:    "Mismatch",
	verdictNotFound:    "Not found",
	verdictUnavailable: "Unavailable",
}

func goSources(t *testing.T) []string {
	t.Helper()
	entries, err := os.ReadDir(".")
	if err != nil {
		t.Fatalf("list package sources: %v", err)
	}
	var sources []string
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() || !strings.HasSuffix(name, ".go") || strings.HasSuffix(name, "_test.go") {
			continue
		}
		raw, err := os.ReadFile(name)
		if err != nil {
			t.Fatalf("read %s: %v", name, err)
		}
		sources = append(sources, string(raw))
	}
	return sources
}

func TestPreviewAcceptsTheClientPath(t *testing.T) {
	code, body, _ := previewHandler(t, previewServer(), previewPathWith(verdictValid, ""))
	if code != http.StatusOK {
		t.Fatalf("client-built path = %d; want 200 (%s)", code, body)
	}
}

func TestPreviewRefusesUnknownParameters(t *testing.T) {
	server := previewServer()
	for _, extra := range []string{
		"themePDeep=%23112233",
		"legalName=Other+Company",
		"label=Subject",
		"issuer=Someone+Else",
	} {
		code, _, _ := previewHandler(t, server, previewPathWith(verdictValid, extra))
		if code != http.StatusBadRequest {
			t.Errorf("preview with %q = %d; want 400", extra, code)
		}
	}
}

func TestPreviewRefusesUnknownVerdicts(t *testing.T) {
	server := previewServer()
	path := backend.PortalPreviewPath("tampered", "#1A237E", "#284AF3", "#D6E4FF", "#1a1a1a")
	code, _, _ := previewHandler(t, server, path)
	if code != http.StatusBadRequest {
		t.Errorf("preview with an unknown verdict = %d; want 400", code)
	}
}

func TestPreviewRendersEveryState(t *testing.T) {
	server := previewServer()
	wantClass := map[string]string{
		verdictValid:       "verdict-valid",
		verdictSuperseded:  "verdict-superseded",
		verdictMismatch:    "verdict-mismatch",
		verdictNotFound:    "verdict-notfound",
		verdictUnavailable: "verdict-unavailable",
	}
	seenHeadline := map[string]bool{}
	constant := []string{"15CC260001", "Rev 00", "14 October 2026", "PT Contoh Nusantara", "Rp"}
	for _, verdict := range portalPreviewVerdicts {
		code, body, _ := previewHandler(t, server, previewPathWith(verdict, ""))
		if code != http.StatusOK {
			t.Fatalf("preview(%s) = %d; want 200", verdict, code)
		}
		if !strings.Contains(body, wantClass[verdict]) {
			t.Errorf("preview(%s) carries no %s class", verdict, wantClass[verdict])
		}
		if !strings.Contains(body, verdictMarks[verdict]) {
			t.Errorf("preview(%s) does not show the %q mark", verdict, verdictMarks[verdict])
		}
		for _, other := range portalPreviewVerdicts {
			if other != verdict && strings.Contains(body, verdictMarks[other]) {
				t.Errorf("preview(%s) also shows the %q mark", verdict, verdictMarks[other])
			}
		}
		headline, _ := verifyTitles(verdict)
		if !strings.Contains(body, headline) {
			t.Errorf("preview(%s) is missing its headline %q", verdict, headline)
		}
		if seenHeadline[headline] {
			t.Errorf("two verdicts share the headline %q", headline)
		}
		seenHeadline[headline] = true
		hasRecord := verdict == verdictValid || verdict == verdictSuperseded || verdict == verdictMismatch
		for _, want := range constant {
			if hasRecord && !strings.Contains(body, want) {
				t.Errorf("preview(%s) missing the constant document value %q", verdict, want)
			}
			if !hasRecord && strings.Contains(body, want) {
				t.Errorf("preview(%s) shows the document value %q with no record behind it", verdict, want)
			}
		}
	}
}

func TestPreviewBrandColoursMoveEveryState(t *testing.T) {
	server := previewServer()
	const brand = "#0B3D91"
	for _, verdict := range portalPreviewVerdicts {
		path := backend.PortalPreviewPath(verdict, brand, brand, brand, brand)
		_, body, _ := previewHandler(t, server, path)
		if !strings.Contains(body, "--deep-blue: "+brand+";") {
			t.Errorf("preview(%s) did not take the typed deep colour", verdict)
		}
		if !strings.Contains(body, "--accent-blue: "+brand+";") {
			t.Errorf("preview(%s) did not take the typed accent colour", verdict)
		}
	}
}

func TestPreviewStatusColoursNeverMove(t *testing.T) {
	server := previewServer()
	for _, brand := range []string{"#1B7F3B", "#B3261E", "#9A6100", "#5b6478"} {
		_, body, _ := previewHandler(t, server, backend.PortalPreviewPath(verdictValid, brand, brand, brand, brand))
		for _, want := range []string{
			"--ok: #1B7F3B;", "--bad: #B3261E;", "--warn: #9A6100;", "--neutral: #5b6478;",
			".verdict-valid { border-color: #bfe0c8; background: var(--ok-bg); }",
			".verdict-mismatch { border-color: #f0c2be; background: var(--bad-bg); }",
		} {
			if !strings.Contains(body, want) {
				t.Errorf("brand %s restyled a verdict status: %q missing", brand, want)
			}
		}
	}
}

func TestPreviewBadColourFallsBackRatherThanBreaking(t *testing.T) {
	server := previewServer()
	for _, bad := range []string{"", "red", "#12345", "#12345g", "javascript:alert(1)", "%23zzz"} {
		_, body, _ := previewHandler(t, server, backend.PortalPreviewPath(verdictValid, bad, bad, bad, bad))
		if !strings.Contains(body, "--deep-blue: "+theme.DefaultDeep+";") {
			t.Errorf("preview with deep=%q did not fall back to the default", bad)
		}
		if !strings.Contains(body, "--accent-blue: "+theme.DefaultAccent+";") {
			t.Errorf("preview with accent=%q did not fall back to the default", bad)
		}
		if strings.Contains(body, "--deep-blue: ;") {
			t.Errorf("preview with deep=%q emitted an empty colour", bad)
		}
	}
}

func TestPreviewIsFrameableAndTheLivePortalIsNot(t *testing.T) {
	server := previewServer()
	_, _, previewHeaders := previewHandler(t, server, previewPathWith(verdictValid, ""))
	if got := previewHeaders.Get("X-Frame-Options"); got != "SAMEORIGIN" {
		t.Errorf("preview X-Frame-Options = %q; want SAMEORIGIN", got)
	}
	if csp := previewHeaders.Get("Content-Security-Policy"); !strings.Contains(csp, "frame-ancestors 'self'") {
		t.Errorf("preview CSP = %q; want frame-ancestors 'self'", csp)
	}
	if strings.Contains(previewHeaders.Get("Content-Security-Policy"), "frame-ancestors 'none'") {
		t.Error("preview CSP still carries the live page's frame-ancestors 'none'")
	}

	request := httptest.NewRequest(http.MethodGet, "/v/0123456789abcdef", nil)
	recorder := httptest.NewRecorder()
	liveContext := server.echo.NewContext(request, recorder)
	if err := server.renderVerify(liveContext, http.StatusOK, verifyView{Verdict: verdictValid}); err != nil {
		t.Fatalf("render live page: %v", err)
	}
	if got := recorder.Header().Get("X-Frame-Options"); got != "DENY" {
		t.Errorf("live X-Frame-Options = %q; want DENY", got)
	}
	if csp := recorder.Header().Get("Content-Security-Policy"); !strings.Contains(csp, "frame-ancestors 'none'") {
		t.Errorf("live CSP = %q; want frame-ancestors 'none'", csp)
	}
}

func TestPreviewIsNotCached(t *testing.T) {
	_, _, headers := previewHandler(t, previewServer(), previewPathWith(verdictValid, ""))
	if got := headers.Get("Cache-Control"); !strings.Contains(got, "no-store") {
		t.Errorf("preview Cache-Control = %q; want no-store", got)
	}
}

func TestPreviewRendersTheRealTemplate(t *testing.T) {
	templateSource, err := os.ReadFile("verify_template.html")
	if err != nil {
		t.Fatalf("read template: %v", err)
	}
	const marker = "Verification checks the signature issued with the document."
	if !strings.Contains(string(templateSource), marker) {
		t.Fatalf("marker %q is no longer in the template; pick the new one", marker)
	}
	for _, source := range goSources(t) {
		if strings.Contains(source, marker) {
			t.Fatalf("marker %q exists in Go source; it can no longer prove the template ran", marker)
		}
	}
	_, body, _ := previewHandler(t, previewServer(), previewPathWith(verdictValid, ""))
	if !strings.Contains(body, marker) {
		t.Error("preview response does not contain the template's own marker; it is not rendering the real template")
	}
}

func TestPreviewSharesTheViewBuilderWithTheLivePortal(t *testing.T) {
	server := previewServer()
	_, body, _ := previewHandler(t, server, previewPathWith(verdictValid, ""))

	live := verifyView{Verdict: verdictValid}
	verifyDisplay(&live, previewEvidence())
	live.Portal = theme.DefaultTheme().ResolvePortal()
	for _, want := range []string{live.QuoteNo, live.Revision, live.IssueDate, live.Recipient} {
		if !strings.Contains(body, want) {
			t.Errorf("preview is missing the shared field %q the live page renders", want)
		}
	}
	if !strings.Contains(body, live.Total) {
		t.Errorf("preview is missing the total %q the live page renders", live.Total)
	}
	if !strings.Contains(body, live.PPN) {
		t.Errorf("preview is missing the PPN row %q the live page renders", live.PPN)
	}
}

func previewRouteRequest(t *testing.T, server *Server, token, path string) int {
	t.Helper()
	request := httptest.NewRequest(http.MethodGet, path, nil)
	if token != "" {
		request.Header.Set("Authorization", "Bearer "+token)
	}
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	return recorder.Code
}

func TestPreviewRouteIsAdminOnly(t *testing.T) {
	server, _, token := adminTestSetup(t, "vera_api_portal_preview_auth")
	path := backend.PortalPreviewPath(verdictValid, "#1A237E", "#284AF3", "#D6E4FF", "#1a1a1a")

	staffToken := staffLogin(t, server, "vera_api_portal_preview_auth")
	if code := previewRouteRequest(t, server, staffToken, path); code != http.StatusForbidden {
		t.Errorf("staff preview = %d; want 403", code)
	}
	if code := previewRouteRequest(t, server, "", path); code != http.StatusUnauthorized {
		t.Errorf("anon preview = %d; want 401", code)
	}
	if code := previewRouteRequest(t, server, token, path); code != http.StatusOK {
		t.Errorf("admin preview = %d; want 200", code)
	}
}

func TestPreviewOwnsItsRateLimitBudget(t *testing.T) {
	server := previewServer()
	if server.previewLimiter == server.verifyLimiter {
		t.Fatal("the preview shares the public verifier's limiter")
	}
	server.previewLimiter = newIPRateLimiter(1, time.Minute)
	_, _, _ = previewHandler(t, server, previewPathWith(verdictValid, ""))
	code, _, _ := previewHandler(t, server, previewPathWith(verdictValid, ""))
	if code != http.StatusTooManyRequests {
		t.Errorf("second preview over the budget = %d; want 429", code)
	}
	request := httptest.NewRequest(http.MethodGet, "/v/0123456789abcdef", nil)
	recorder := httptest.NewRecorder()
	server.ServeHTTP(recorder, request)
	if recorder.Code == http.StatusTooManyRequests {
		t.Error("preview traffic consumed the public verifier's budget")
	}
}
