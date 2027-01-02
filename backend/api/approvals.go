package api

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"vera-app/backend/store"
)

type approvalReviewDTO struct {
	ID            int64  `json:"id"`
	RequestID     int64  `json:"requestId"`
	ReviewerID    int64  `json:"reviewerId"`
	ReviewerName  string `json:"reviewerName"`
	ReviewerEmail string `json:"reviewerEmail"`
	Decision      string `json:"decision"`
	Feedback      string `json:"feedback"`
	ReviewedAt    string `json:"reviewedAt"`
}

type approvalRequestDTO struct {
	ID               int64               `json:"id"`
	TeamID           *int64              `json:"teamId"`
	TeamName         string              `json:"teamName"`
	DocumentType     string              `json:"documentType"`
	DocumentID       int64               `json:"documentId"`
	DocumentLabel    string              `json:"documentLabel"`
	ContentHash      string              `json:"contentHash"`
	SubmittedBy      int64               `json:"submittedBy"`
	SubmitterName    string              `json:"submitterName"`
	SubmitterEmail   string              `json:"submitterEmail"`
	SubmittedAt      string              `json:"submittedAt"`
	Status           string              `json:"status"`
	DecidedAt        string              `json:"decidedAt"`
	DecidedBy        *int64              `json:"decidedBy"`
	DeciderName      string              `json:"deciderName"`
	DecisionFeedback string              `json:"decisionFeedback"`
	Reviews          []approvalReviewDTO `json:"reviews"`
}

type documentApprovalStatusDTO struct {
	ApprovalRequired   bool                `json:"approvalRequired"`
	EffectiveStatus    string              `json:"effectiveStatus"`
	CurrentContentHash string              `json:"currentContentHash"`
	Latest             *approvalRequestDTO `json:"latest"`
}

type approvalQueueDTO struct {
	Requests     []approvalRequestDTO `json:"requests"`
	PendingCount int                  `json:"pendingCount"`
}

func approvalReviewDTOFrom(review store.ApprovalReview) approvalReviewDTO {
	return approvalReviewDTO{
		ID:            review.ID,
		RequestID:     review.RequestID,
		ReviewerID:    review.ReviewerID,
		ReviewerName:  review.ReviewerName,
		ReviewerEmail: review.ReviewerEmail,
		Decision:      review.Decision,
		Feedback:      review.Feedback,
		ReviewedAt:    review.ReviewedAt.Format(time.RFC3339),
	}
}

func approvalRequestDTOFrom(request store.ApprovalRequest) approvalRequestDTO {
	reviews := make([]approvalReviewDTO, 0, len(request.Reviews))
	for _, review := range request.Reviews {
		reviews = append(reviews, approvalReviewDTOFrom(review))
	}
	decidedAt := ""
	if request.DecidedAt != nil {
		decidedAt = request.DecidedAt.Format(time.RFC3339)
	}
	return approvalRequestDTO{
		ID:               request.ID,
		TeamID:           request.TeamID,
		TeamName:         request.TeamName,
		DocumentType:     request.DocumentType,
		DocumentID:       request.DocumentID,
		DocumentLabel:    request.DocumentLabel,
		ContentHash:      request.ContentHash,
		SubmittedBy:      request.SubmittedBy,
		SubmitterName:    request.SubmitterName,
		SubmitterEmail:   request.SubmitterEmail,
		SubmittedAt:      request.SubmittedAt.Format(time.RFC3339),
		Status:           request.Status,
		DecidedAt:        decidedAt,
		DecidedBy:        request.DecidedBy,
		DeciderName:      request.DeciderName,
		DecisionFeedback: request.DecisionFeedback,
		Reviews:          reviews,
	}
}

func documentApprovalStatusDTOFrom(status store.DocumentApprovalStatus) documentApprovalStatusDTO {
	var latest *approvalRequestDTO
	if status.Latest != nil {
		dto := approvalRequestDTOFrom(*status.Latest)
		latest = &dto
	}
	return documentApprovalStatusDTO{
		ApprovalRequired:   status.ApprovalRequired,
		EffectiveStatus:    status.EffectiveStatus,
		CurrentContentHash: status.CurrentContentHash,
		Latest:             latest,
	}
}

func approvalGateError(context echo.Context, err error) error {
	code := ""
	switch {
	case errors.Is(err, store.ErrApprovalRequired):
		code = "approval_required"
	case errors.Is(err, store.ErrApprovalPending):
		code = "approval_pending"
	case errors.Is(err, store.ErrApprovalRejected):
		code = "approval_rejected"
	case errors.Is(err, store.ErrApprovalStale):
		code = "approval_stale"
	}
	if code == "" {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "check approval"})
	}
	return context.JSON(http.StatusConflict, map[string]string{
		"error": err.Error(),
		"code":  code,
	})
}

func (s *Server) getApprovalStatus(context echo.Context) error {
	documentType := strings.TrimSpace(context.QueryParam("documentType"))
	documentID, err := strconv.ParseInt(strings.TrimSpace(context.QueryParam("documentId")), 10, 64)
	if documentType == "" || err != nil || documentID < 1 {
		return context.JSON(http.StatusBadRequest, map[string]string{
			"error": "documentType and documentId are required",
		})
	}
	status, err := s.database.GetDocumentApprovalStatus(
		context.Request().Context(), requestUser(context).ID, documentType, documentID)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrApprovalInvalidDocument):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
		case errors.Is(err, store.ErrApprovalNotFound):
			return context.JSON(http.StatusNotFound, map[string]string{"error": err.Error()})
		default:
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "load approval status"})
		}
	}
	return context.JSON(http.StatusOK, documentApprovalStatusDTOFrom(status))
}

func (s *Server) submitApproval(context echo.Context) error {
	var request struct {
		DocumentType string `json:"documentType"`
		DocumentID   int64  `json:"documentId"`
		TeamID       *int64 `json:"teamId"`
	}
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	if request.TeamID != nil && *request.TeamID <= 0 {
		request.TeamID = nil
	}
	approval, err := s.database.SubmitApprovalRequest(
		context.Request().Context(), requestUser(context).ID,
		strings.TrimSpace(request.DocumentType), request.DocumentID, request.TeamID)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrApprovalNoSupervisor):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{
				"error": err.Error(),
				"code":  "no_team_supervisor",
			})
		case errors.Is(err, store.ErrApprovalNotFound):
			return context.JSON(http.StatusNotFound, map[string]string{"error": err.Error()})
		case errors.Is(err, store.ErrApprovalInvalidDocument):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
		default:
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "submit approval request"})
		}
	}
	return context.JSON(http.StatusCreated, approvalRequestDTOFrom(approval))
}

func (s *Server) listApprovalQueue(context echo.Context) error {
	includeDecided := false
	switch strings.ToLower(strings.TrimSpace(context.QueryParam("includeDecided"))) {
	case "", "false":
	case "true":
		includeDecided = true
	default:
		return context.JSON(http.StatusBadRequest, map[string]string{
			"error": "includeDecided must be true or false",
		})
	}
	requests, err := s.database.ListApprovalQueue(
		context.Request().Context(), requestUser(context).ID, includeDecided)
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "list approval queue"})
	}
	rows := make([]approvalRequestDTO, 0, len(requests))
	pendingCount := 0
	for _, request := range requests {
		if request.Status == store.ApprovalStatusPending {
			pendingCount++
		}
		rows = append(rows, approvalRequestDTOFrom(request))
	}
	return context.JSON(http.StatusOK, approvalQueueDTO{Requests: rows, PendingCount: pendingCount})
}

func (s *Server) listMyApprovals(context echo.Context) error {
	requests, err := s.database.ListMyApprovalRequests(
		context.Request().Context(), requestUser(context).ID, 0)
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "list approval requests"})
	}
	rows := make([]approvalRequestDTO, 0, len(requests))
	for _, request := range requests {
		rows = append(rows, approvalRequestDTOFrom(request))
	}
	return context.JSON(http.StatusOK, map[string]any{"requests": rows})
}

func (s *Server) decideApproval(context echo.Context) error {
	requestID, err := strconv.ParseInt(context.Param("id"), 10, 64)
	if err != nil || requestID < 1 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid approval request id"})
	}
	var request struct {
		Decision string `json:"decision"`
		Feedback string `json:"feedback"`
	}
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	approval, err := s.database.DecideApprovalRequest(
		context.Request().Context(), requestID, requestUser(context).ID,
		request.Decision, request.Feedback)
	if err != nil {
		switch {
		case errors.Is(err, store.ErrApprovalForbidden):
			return context.JSON(http.StatusForbidden, map[string]string{
				"error": err.Error(),
				"code":  "approval_forbidden",
			})
		case errors.Is(err, store.ErrApprovalStale):
			return context.JSON(http.StatusConflict, map[string]string{
				"error": err.Error(),
				"code":  "approval_stale",
			})
		case errors.Is(err, store.ErrApprovalNotFound):
			return context.JSON(http.StatusNotFound, map[string]string{"error": err.Error()})
		case errors.Is(err, store.ErrApprovalInvalidDecision):
			return context.JSON(http.StatusUnprocessableEntity, map[string]string{"error": err.Error()})
		default:
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "decide approval request"})
		}
	}
	return context.JSON(http.StatusOK, approvalRequestDTOFrom(approval))
}
