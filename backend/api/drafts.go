package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/labstack/echo/v4"

	"vera-app/backend/apicontract"
	"vera-app/backend/store"
)

type draftRequest struct {
	Label        string          `json:"label"`
	Subject      string          `json:"subject"`
	CustomerName string          `json:"customerName"`
	CustomerID   *int64          `json:"customerId"`
	Payload      json.RawMessage `json:"payload"`
	ID           int64           `json:"id"`
	ItemCount    int             `json:"itemCount"`
}

func draftDTO(draft store.DraftSummary) map[string]any {
	return map[string]any{
		"id":           draft.ID,
		"label":        draft.Label,
		"subject":      draft.Subject,
		"customerName": draft.CustomerName,
		"itemCount":    draft.ItemCount,
		"updatedAt":    draft.UpdatedAt.Format(time.RFC3339),
		"displayName":  store.DraftDisplayName(draft.Label, draft.Subject, draft.CustomerName),
	}
}

func (s *Server) listDrafts(context echo.Context) error {
	user, _ := context.Get("user").(store.AuthUser)
	query, paged, message := listPageParams(context)
	if !paged {
		drafts, err := s.database.ListDrafts(context.Request().Context(), user.ID)
		if err != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "list drafts"})
		}
		result := make([]map[string]any, 0, len(drafts))
		for _, draft := range drafts {
			result = append(result, draftDTO(draft))
		}
		return context.JSON(http.StatusOK, map[string]any{"drafts": result})
	}
	if message != "" {
		return listQueryError(context, apicontract.DraftListInvalidCode, message)
	}
	result, err := s.database.ListDraftsPage(context.Request().Context(), user.ID, query)
	if errors.Is(err, store.ErrListQueryInvalid) {
		return listQueryError(context, apicontract.DraftListInvalidCode, err.Error())
	}
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "list drafts"})
	}
	rows := make([]apicontract.DraftSummaryRow, 0, len(result.Drafts))
	for _, draft := range result.Drafts {
		rows = append(rows, apicontract.DraftSummaryRow{
			ID:           draft.ID,
			Label:        draft.Label,
			Subject:      draft.Subject,
			CustomerName: draft.CustomerName,
			ItemCount:    draft.ItemCount,
			UpdatedAt:    draft.UpdatedAt.Format(time.RFC3339),
			DisplayName:  store.DraftDisplayName(draft.Label, draft.Subject, draft.CustomerName),
		})
	}
	return context.JSON(http.StatusOK, apicontract.DraftListPageResponse{
		Drafts:     rows,
		Page:       result.Page,
		PageSize:   result.PageSize,
		Total:      result.Total,
		TotalPages: result.TotalPages,
	})
}

func (s *Server) saveDraft(context echo.Context) error {
	user, _ := context.Get("user").(store.AuthUser)
	var request draftRequest
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	if len(request.Payload) == 0 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "nothing to save"})
	}
	if request.ItemCount < 0 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid item count"})
	}
	if request.CustomerID != nil && (*request.CustomerID < 1 || *request.CustomerID > 99) {
		return context.JSON(http.StatusBadRequest, map[string]string{
			"error": "That client is no longer in the directory. Pick another one and save again."})
	}

	ctx := context.Request().Context()
	var draft store.Draft
	var err error
	if request.ID > 0 {
		draft, err = s.database.UpdateDraft(ctx, request.ID, user.ID, request.Label,
			request.Subject, request.CustomerName, request.CustomerID,
			request.ItemCount, request.Payload)
	} else {
		profile, profileErr := s.database.GetCompanyProfile(ctx)
		if profileErr != nil {
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "save draft"})
		}
		draft, err = s.database.CreateDraft(ctx, user.ID, request.Label, request.Subject,
			request.CustomerName, request.CustomerID, request.ItemCount,
			profile.Currency, request.Payload)
	}
	if err != nil {
		switch {
		case errors.Is(err, store.ErrDraftNotFound):
			return context.JSON(http.StatusNotFound, map[string]string{"error": "draft not found"})
		case errors.Is(err, store.ErrDraftCustomerUnknown):
			return context.JSON(http.StatusBadRequest, map[string]string{
				"error": "That client is no longer in the directory. Pick another one and save again."})
		default:
			return context.JSON(http.StatusInternalServerError, map[string]string{"error": "save draft"})
		}
	}

	return context.JSON(http.StatusOK, map[string]any{
		"id":        draft.ID,
		"updatedAt": draft.UpdatedAt.Format(time.RFC3339),
	})
}

func (s *Server) getDraft(context echo.Context) error {
	user, _ := context.Get("user").(store.AuthUser)
	draftID, ok := parseDraftID(context)
	if !ok {
		return nil
	}
	draft, err := s.database.GetDraft(context.Request().Context(), draftID, user.ID)
	if errors.Is(err, store.ErrDraftNotFound) {
		return context.JSON(http.StatusNotFound, map[string]string{"error": "draft not found"})
	}
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "load draft"})
	}
	return context.JSON(http.StatusOK, map[string]any{
		"id":           draft.ID,
		"label":        draft.Label,
		"subject":      draft.Subject,
		"customerName": draft.CustomerName,
		"customerId":   draft.CustomerID,
		"itemCount":    draft.ItemCount,
		"currency":     draft.Currency,
		"payload":      draft.Payload,
		"createdAt":    draft.CreatedAt.Format(time.RFC3339),
		"updatedAt":    draft.UpdatedAt.Format(time.RFC3339),
	})
}

func (s *Server) deleteDraft(context echo.Context) error {
	user, _ := context.Get("user").(store.AuthUser)
	draftID, ok := parseDraftID(context)
	if !ok {
		return nil
	}
	err := s.database.DeleteDraft(context.Request().Context(), draftID, user.ID)
	if errors.Is(err, store.ErrDraftNotFound) {
		return context.JSON(http.StatusNotFound, map[string]string{"error": "draft not found"})
	}
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "delete draft"})
	}
	return context.NoContent(http.StatusNoContent)
}

func parseDraftID(context echo.Context) (int64, bool) {
	id, err := strconv.ParseInt(context.Param("id"), 10, 64)
	if err != nil || id < 1 {
		_ = context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid draft id"})
		return 0, false
	}
	return id, true
}
