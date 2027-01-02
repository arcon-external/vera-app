package api

import (
	"errors"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/labstack/echo/v4"
	echoMiddleware "github.com/labstack/echo/v4/middleware"

	"vera-app/backend"
	"vera-app/backend/apicontract"
	"vera-app/backend/auth"
	"vera-app/backend/store"
)

type Server struct {
	backups               backupSource
	sink                  backupSink
	echo                  *echo.Echo
	database              *store.Store
	service               *auth.Service
	templates             *backend.Quotation
	signer                *backend.Signer
	verifyLimiter         *ipRateLimiter
	previewLimiter        *ipRateLimiter
	loginLimiter          *ipRateLimiter
	redeemLimiter         *ipRateLimiter
	backupDir             string
	dsn                   string
	environment           string
	gcsMu                 sync.Mutex
	gcsClients            map[string]*gcsClient
	platformOperatorToken string
	orgObjects            orgObjectStore
}

func normalizeServerEnvironment(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "staging":
		return "staging"
	case "development", "dev":
		return "development"
	default:
		return "production"
	}
}

func (s *Server) SetEnvironment(env string) {
	s.environment = normalizeServerEnvironment(env)
}

func (s *Server) SetSigner(signer *backend.Signer) {
	s.signer = signer
}

func (s *Server) SetBackupDir(dir string) {
	s.backupDir = dir
}

func (s *Server) SetPlatformOperatorToken(token string) {
	s.platformOperatorToken = token
}

func (s *Server) SetOrgObjectStore(store orgObjectStore) {
	s.orgObjects = store
}

func (s *Server) SetDSN(dsn string) {
	s.dsn = dsn
}

func (s *Server) dsnOrEmpty() string {
	if s.dsn != "" {
		return s.dsn
	}
	return s.database.DSN()
}

func (s *Server) backupDirOrDefault() string {
	if s.backupDir != "" {
		return s.backupDir
	}
	if dir := os.Getenv("VERA_BACKUP_DIR"); dir != "" {
		return dir
	}
	return "/home/tristan/backups/vera"
}

func NewServer(database *store.Store, service *auth.Service, templates *backend.Quotation) *Server {
	server := &Server{echo: echo.New(), database: database, service: service, templates: templates,
		environment:    normalizeServerEnvironment(os.Getenv("VERA_ENV")),
		verifyLimiter:  newIPRateLimiter(30, time.Minute),
		previewLimiter: newIPRateLimiter(previewsPerMinute, time.Minute),
		loginLimiter:   newIPRateLimiter(loginAttemptsPerMinute, time.Minute),
		redeemLimiter:  newIPRateLimiter(redeemAttemptsPerMinute, time.Minute),
		gcsClients:     make(map[string]*gcsClient)}
	server.echo.HideBanner = true
	server.echo.HidePort = true
	server.echo.Renderer = &verifyRenderer{}
	server.echo.Use(echoMiddleware.BodyLimitWithConfig(echoMiddleware.BodyLimitConfig{
		Limit:   "8MiB",
		Skipper: skipDefaultBodyLimit,
	}))
	server.echo.GET("/healthz", server.healthz)
	server.echo.HEAD("/healthz", server.healthz)
	server.echo.GET("/health", server.healthz)
	server.echo.HEAD("/health", server.healthz)
	server.echo.GET("/v1/app/latest", server.getAppLatest)
	server.echo.GET("/v1/app/changelog", server.getAppChangelog)
	server.echo.POST("/v1/auth/login", server.login)
	server.echo.POST("/v1/auth/create-company", server.createCompany)
	server.echo.POST("/v1/auth/logout", server.logout, server.requireSession)
	server.echo.GET("/v1/auth/me", server.me, server.requireSession)
	server.echo.POST("/v1/auth/renew", server.renew, server.requireSession)
	server.echo.POST("/v1/quotations/prepare", server.prepareEndpoint, server.requireSession)
	server.echo.POST("/v1/quotations/export", server.exportEndpoint, server.requireSession)
	server.echo.GET("/v1/quotations", server.listEndpoint, server.requireSession)
	server.echo.GET("/v1/quotations/next-sequence", server.nextSequence, server.requireSession)
	server.echo.GET("/v1/quotations/:id", server.detailEndpoint, server.requireSession)
	server.echo.GET("/v1/quotations/:id/revisions", server.revisionsEndpoint, server.requireSession)
	server.echo.GET("/v1/home/summary", server.getHomeSummary, server.requireSession)
	server.echo.POST("/v1/quotations/:id/close", server.closeQuotation,
		server.requireSession, server.requireAdminWithCode("quotation_close_forbidden"))
	server.echo.POST("/v1/quotations/:id/reopen", server.reopenQuotation,
		server.requireSession, server.requireAdminWithCode("quotation_close_forbidden"))
	server.echo.GET("/v1/po-sources", server.listPOSources, server.requireSession)
	server.echo.GET("/v1/po-sources/:id/revisions", server.listPOSourceRevisions, server.requireSession)
	server.echo.GET("/v1/po-sources/:id/occupancy", server.getPOSourceOccupancy, server.requireSession)
	server.echo.GET("/v1/po-sources/:id/availability", server.getPOSourceAvailability, server.requireSession)
	server.echo.POST("/v1/po-sources/validate", server.validatePOSource, server.requireSession)
	server.echo.GET("/v1/purchase-orders", server.listPurchaseOrders, server.requireSession)
	server.echo.GET(apicontract.PurchaseOrderReportPath, server.getPurchaseOrderReport,
		server.requireSession, server.requireAdminWithCode("reports_forbidden"))
	server.echo.GET(apicontract.PurchaseOrderFulfillmentPath, server.getPurchaseOrderFulfillment,
		server.requireSession, server.requireAdminWithCode("reports_forbidden"))
	server.echo.POST("/v1/purchase-orders", server.createPurchaseOrderDraft, server.requireSession)
	server.echo.GET("/v1/purchase-orders/:id", server.getPurchaseOrder, server.requireSession)
	server.echo.PUT("/v1/purchase-orders/:id", server.updatePurchaseOrderDraft, server.requireSession)
	server.echo.GET("/v1/purchase-orders/:id/review", server.getPurchaseOrderReview, server.requireSession)
	server.echo.POST("/v1/purchase-orders/:id/finalize", server.finalizePurchaseOrder, server.requireSession)
	server.echo.POST("/v1/purchase-orders/:id/correction", server.correctPurchaseOrder, server.requireSession)
	server.echo.POST("/v1/purchase-orders/:id/source-repair/review", server.reviewPurchaseOrderSource, server.requireSession, server.requireAdminWithCode("po_repair_forbidden"))
	server.echo.POST("/v1/purchase-orders/:id/source-repair", server.repairPurchaseOrderSource, server.requireSession, server.requireAdminWithCode("po_repair_forbidden"))
	server.echo.POST("/v1/purchase-orders/:id/source-link/review", server.previewPurchaseOrderDraftLink, server.requireSession)
	server.echo.POST("/v1/purchase-orders/:id/source-link", server.linkPurchaseOrderDraftSource, server.requireSession)
	server.echo.GET("/v1/purchase-orders/:id/history", server.getPurchaseOrderHistory, server.requireSession)
	server.echo.GET("/v1/purchase-orders/:id/reconciliation", server.getPOReconciliation, server.requireSession)
	server.echo.PUT("/v1/purchase-orders/:id/reconciliation", server.savePOReconciliation, server.requireSession)
	server.echo.GET("/v1/purchase-orders/:id/reconciliation-sessions", server.getPOReconciliationSessions, server.requireSession)
	server.echo.POST("/v1/purchase-orders/:id/confirmation-number", server.assignPurchaseOrderConfirmation, server.requireSession)
	server.echo.POST("/v1/purchase-orders/:id/document", server.uploadPurchaseOrderDocument, server.requireSession)
	server.echo.GET("/v1/purchase-orders/:id/document", server.getPurchaseOrderDocument, server.requireSession)
	server.echo.GET("/v1/purchase-orders/:id/document/content", server.getPurchaseOrderDocumentContent, server.requireSession)
	server.echo.GET("/v1/purchase-orders/:id/documents/:version/content", server.getPurchaseOrderDocumentVersionContent, server.requireSession)
	server.echo.DELETE("/v1/purchase-orders/:id/document", server.removePurchaseOrderDocument, server.requireSession)
	server.echo.POST("/v1/deletions/preview", server.previewDeletion, server.requireSession, server.requireAdmin)
	server.echo.POST("/v1/deletions/challenge", server.createDeletionChallenge, server.requireSession, server.requireAdmin)
	server.echo.POST("/v1/deletions", server.confirmDeletion, server.requireSession, server.requireAdmin)
	server.echo.PUT("/v1/quotations/:id/revisions/:rev/document", server.attachDocumentEndpoint, server.requireSession)
	server.echo.GET("/v1/admin/users", server.listUsers, server.requireSession, server.requireAdmin)
	server.echo.POST("/v1/admin/users", server.createUser, server.requireSession, server.requireAdmin)
	server.echo.PATCH("/v1/admin/users/:id/role", server.setUserRole, server.requireSession, server.requireAdmin)
	server.echo.PATCH("/v1/admin/users/:id/active", server.setUserActive, server.requireSession, server.requireAdmin)
	server.echo.POST("/v1/admin/users/:id/reset", server.resetUser, server.requireSession, server.requireAdmin)
	server.echo.DELETE("/v1/admin/users/:id", server.deleteUser, server.requireSession, server.requireAdmin)
	server.echo.GET("/v1/admin/teams", server.listTeams, server.requireSession, server.requireAdmin)
	server.echo.POST("/v1/admin/teams", server.createTeam, server.requireSession, server.requireAdmin)
	server.echo.PATCH("/v1/admin/teams/:id", server.renameTeam, server.requireSession, server.requireAdmin)
	server.echo.DELETE("/v1/admin/teams/:id", server.deleteTeam, server.requireSession, server.requireAdmin)
	server.echo.PUT("/v1/admin/teams/:id/members/:userId", server.setTeamMember, server.requireSession, server.requireAdmin)
	server.echo.DELETE("/v1/admin/teams/:id/members/:userId", server.removeTeamMember, server.requireSession, server.requireAdmin)
	server.echo.POST("/v1/auth/redeem", server.redeemInvite)
	server.echo.PATCH("/v1/auth/profile", server.updateProfile, server.requireSession)
	server.echo.PATCH("/v1/auth/password", server.changePassword, server.requireSession)
	server.echo.POST("/v1/auth/logout-everywhere", server.logoutEverywhere, server.requireSession)
	server.echo.POST("/v1/auth/deletion-request", server.requestDeletion, server.requireSession)
	server.echo.GET("/v1/auth/deletion-requests/mine", server.myDeletionRequests, server.requireSession)
	server.echo.GET("/v1/admin/deletion-requests", server.listDeletionRequests, server.requireSession, server.requireAdmin)
	server.echo.GET("/v1/platform/backup/latest", server.downloadBackup, server.requirePlatformOperator)
	server.echo.POST("/v1/platform/backup/restore", server.restoreBackup, server.requirePlatformOperator)
	server.echo.POST("/v1/platform/org-creation-keys", server.mintOrgCreationKey, server.requirePlatformOperator)
	server.echo.GET("/v1/platform/org-creation-keys", server.listOrgCreationKeys, server.requirePlatformOperator)
	server.echo.POST("/v1/platform/org-creation-keys/:id/revoke", server.revokeOrgCreationKey, server.requirePlatformOperator)
	server.echo.GET("/v1/admin/backup/latest", server.downloadBackup, server.requireSession, server.requireAdmin)
	server.echo.POST("/v1/admin/backup/restore", server.restoreBackup, server.requireSession, server.requireAdmin)
	server.echo.POST("/v1/admin/deletion-requests/:id/approve", server.decideDeletion(true), server.requireSession, server.requireAdmin)
	server.echo.POST("/v1/admin/deletion-requests/:id/reject", server.decideDeletion(false), server.requireSession, server.requireAdmin)
	server.echo.PATCH("/v1/admin/users/:id/email", server.setUserEmail, server.requireSession, server.requireAdmin)
	server.echo.POST("/v1/auth/email-change-request", server.requestEmailChange, server.requireSession)
	server.echo.GET("/v1/auth/email-change-requests/mine", server.myEmailChangeRequests, server.requireSession)
	server.echo.GET("/v1/admin/email-change-requests", server.listEmailChangeRequests, server.requireSession, server.requireAdmin)
	server.echo.POST("/v1/admin/email-change-requests/:id/approve", server.decideEmailChange(true), server.requireSession, server.requireAdmin)
	server.echo.POST("/v1/admin/email-change-requests/:id/reject", server.decideEmailChange(false), server.requireSession, server.requireAdmin)
	server.echo.GET("/v1/admin/company", server.getCompanyProfile, server.requireSession, server.requireAdmin)
	server.echo.PUT("/v1/admin/company", server.updateCompanyProfile, server.requireSession, server.requireAdmin)
	server.echo.GET("/v1/admin/company/export", server.exportCompanyData, server.requireSession, server.requireAdmin)
	server.echo.POST("/v1/admin/company/delete", server.deleteCompany, server.requireSession, server.requireAdmin)
	server.echo.PUT("/v1/admin/company/general", server.updateCompanyGeneral, server.requireSession, server.requireAdmin)
	server.echo.PUT("/v1/admin/company/theme/quotation", server.updateQuotationTheme, server.requireSession, server.requireAdmin)
	server.echo.PUT("/v1/admin/company/theme/portal", server.updatePortalTheme, server.requireSession, server.requireAdmin)
	server.echo.PUT("/v1/admin/company/approvals", server.updateCompanyApprovals, server.requireSession, server.requireAdmin)
	server.echo.GET("/v1/admin/company/logo", server.getCompanyLogo, server.requireSession)
	server.echo.PUT("/v1/admin/company/logo", server.setCompanyLogo, server.requireSession, server.requireAdmin)
	server.echo.DELETE("/v1/admin/company/logo", server.clearCompanyLogo, server.requireSession, server.requireAdmin)
	server.echo.GET("/v1/company", server.getCompanyIdentity, server.requireSession)
	server.echo.GET("/v1/company/units", server.getCompanyUnits, server.requireSession)
	server.echo.PUT("/v1/admin/company/units", server.updateCompanyUnits, server.requireSession, server.requireAdmin)
	server.echo.GET("/v1/company/labels", server.getCompanyLabels, server.requireSession)
	server.echo.PUT("/v1/admin/company/labels", server.updateCompanyLabels, server.requireSession, server.requireAdmin)
	server.echo.GET("/v1/admin/company/portal-preview", server.portalPreview, server.requireSession, server.requireAdmin)
	server.echo.GET("/v1/approvals/status", server.getApprovalStatus, server.requireSession)
	server.echo.POST("/v1/approvals/submit", server.submitApproval, server.requireSession)
	server.echo.GET("/v1/approvals/queue", server.listApprovalQueue, server.requireSession)
	server.echo.GET("/v1/approvals/mine", server.listMyApprovals, server.requireSession)
	server.echo.POST("/v1/approvals/:id/decide", server.decideApproval, server.requireSession)
	server.echo.GET("/v/:id", server.verifyPage)
	server.echo.POST("/verify", server.verifySubmit, echoMiddleware.BodyLimit("4K"))
	server.echo.GET("/v1/drafts", server.listDrafts, server.requireSession)
	server.echo.POST("/v1/drafts", server.saveDraft, server.requireSession)
	server.echo.GET("/v1/drafts/:id", server.getDraft, server.requireSession)
	server.echo.DELETE("/v1/drafts/:id", server.deleteDraft, server.requireSession)
	server.echo.GET("/v1/clients", server.listClients, server.requireSession)
	server.echo.POST("/v1/admin/clients", server.createClient, server.requireSession, server.requireAdmin)
	server.echo.PATCH("/v1/admin/clients/:id", server.updateClient, server.requireSession, server.requireAdmin)
	server.echo.DELETE("/v1/admin/clients/:id", server.deleteClient, server.requireSession, server.requireAdmin)
	return server
}

func (s *Server) ServeHTTP(writer http.ResponseWriter, request *http.Request) {
	if s.environment == "staging" {
		writer.Header().Set("X-Vera-Environment", "staging")
	}
	s.echo.ServeHTTP(writer, request)
}

func skipDefaultBodyLimit(context echo.Context) bool {
	request := context.Request()
	if request.Method != http.MethodPost {
		return false
	}
	path := request.URL.Path
	if path == "/verify" || path == "/v1/admin/backup/restore" || path == "/v1/platform/backup/restore" {
		return true
	}
	return strings.HasPrefix(path, "/v1/purchase-orders/") && strings.HasSuffix(path, "/document")
}

func (s *Server) healthz(context echo.Context) error {
	return context.JSON(http.StatusOK, map[string]string{"status": "ok"})
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Remember bool   `json:"remember"`
}

const loginAttemptsPerMinute = 60
const redeemAttemptsPerMinute = 10

const previewsPerMinute = 120

func (s *Server) login(context echo.Context) error {
	if !s.loginLimiter.allow(clientIP(context)) {
		return context.JSON(http.StatusTooManyRequests, map[string]string{
			"error": "too many sign-in attempts; try again shortly",
		})
	}

	var request loginRequest
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	token, user, err := s.service.Login(context.Request().Context(), request.Email, request.Password, request.Remember)
	if err != nil {
		if errors.Is(err, auth.ErrAuthUnavailable) {
			return context.JSON(http.StatusServiceUnavailable, map[string]string{"error": "sign-in temporarily unavailable"})
		}
		return context.JSON(http.StatusUnauthorized, map[string]string{"error": err.Error()})
	}
	return context.JSON(http.StatusOK, map[string]any{
		"token": token,
		"user": map[string]any{
			"id":                 user.ID,
			"email":              user.Email,
			"displayName":        user.DisplayName,
			"role":               user.Role,
			"mustChangePassword": user.MustChangePassword,
		},
	})
}

func (s *Server) logout(context echo.Context) error {
	token, _ := bearerToken(context.Request())
	if err := s.service.Logout(context.Request().Context(), token); err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "sign out failed"})
	}
	return context.NoContent(http.StatusNoContent)
}

func (s *Server) me(context echo.Context) error {
	user, _ := context.Get("user").(store.AuthUser)
	info, _ := context.Get("session").(store.SessionInfo)
	return context.JSON(http.StatusOK, sessionBody(user, info, time.Now()))
}

func (s *Server) renew(context echo.Context) error {
	token, _ := bearerToken(context.Request())
	user, _ := context.Get("user").(store.AuthUser)
	info, err := s.service.RenewSession(context.Request().Context(), token)
	if err != nil {
		var sessionErr *store.SessionError
		if errors.As(err, &sessionErr) {
			return context.JSON(http.StatusUnauthorized, map[string]string{
				"error": sessionErr.Message, "code": sessionErr.Code,
			})
		}
		return context.JSON(http.StatusServiceUnavailable, map[string]string{
			"error": "session renewal failed", "code": "session_check_failed",
		})
	}
	return context.JSON(http.StatusOK, sessionBody(user, info, time.Now()))
}

func sessionBody(user store.AuthUser, info store.SessionInfo, now time.Time) map[string]any {
	response := map[string]any{
		"id":                user.ID,
		"email":             user.Email,
		"displayName":       user.DisplayName,
		"role":              user.Role,
		"expiresAt":         info.ExpiresAt.UTC().Format(time.RFC3339),
		"absoluteExpiresAt": info.AbsoluteExpiresAt.UTC().Format(time.RFC3339),
		"canRenew":          info.CanRenew(now),
		"remembered":        info.Remembered,
	}
	if url := avatarURL(user); url != "" {
		response["avatarUrl"] = url
	}
	return response
}

func (s *Server) requireSession(next echo.HandlerFunc) echo.HandlerFunc {
	return func(context echo.Context) error {
		token, ok := bearerToken(context.Request())
		if !ok {
			return context.JSON(http.StatusUnauthorized, map[string]string{
				"error": "missing session", "code": "session_missing",
			})
		}
		user, info, err := s.service.ValidateSession(context.Request().Context(), token)
		if err != nil {
			if errors.Is(err, store.ErrOrganizationSuspended) {
				return context.JSON(http.StatusForbidden, map[string]string{
					"error": "organization is suspended", "code": "organization_suspended",
				})
			}
			var sessionErr *store.SessionError
			if errors.As(err, &sessionErr) {
				return context.JSON(http.StatusUnauthorized, map[string]string{
					"error": sessionErr.Message, "code": sessionErr.Code,
				})
			}
			return context.JSON(http.StatusServiceUnavailable, map[string]string{
				"error": "session check failed", "code": "session_check_failed",
			})
		}
		if user.OrgID == "" {
			return context.JSON(http.StatusUnauthorized, map[string]string{
				"error": "invalid session", "code": store.SessionCodeInvalid,
			})
		}
		orgCtx := store.ContextWithOrg(context.Request().Context(), user.OrgID)
		if _, err := s.database.RequireOrg(orgCtx); err != nil {
			if errors.Is(err, store.ErrOrganizationSuspended) {
				return context.JSON(http.StatusForbidden, map[string]string{
					"error": "organization is suspended", "code": "organization_suspended",
				})
			}
			return context.JSON(http.StatusUnauthorized, map[string]string{
				"error": "invalid session", "code": store.SessionCodeInvalid,
			})
		}
		context.SetRequest(context.Request().WithContext(orgCtx))
		context.Set("user", user)
		context.Set("session", info)
		if user.MustChangePassword {
			switch context.Path() {
			case "/v1/auth/password", "/v1/auth/logout", "/v1/auth/logout-everywhere", "/v1/auth/me", "/v1/auth/renew":
			default:
				return context.JSON(http.StatusForbidden, map[string]string{
					"error": "change your password to continue", "code": "must_change_password",
				})
			}
		}
		return next(context)
	}
}

func (s *Server) requireAdmin(next echo.HandlerFunc) echo.HandlerFunc {
	return s.requireAdminWithCode("")(next)
}

func (s *Server) requireAdminWithCode(code string) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(context echo.Context) error {
			user, _ := context.Get("user").(store.AuthUser)
			if err := auth.RequireRole(user, "admin"); err != nil {
				body := map[string]string{"error": err.Error()}
				if code != "" {
					body["code"] = code
				}
				return context.JSON(http.StatusForbidden, body)
			}
			return next(context)
		}
	}
}

func bearerToken(request *http.Request) (string, bool) {
	header := request.Header.Get("Authorization")
	token, found := strings.CutPrefix(header, "Bearer ")
	if !found || strings.TrimSpace(token) == "" {
		return "", false
	}
	return strings.TrimSpace(token), true
}
