package api

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/labstack/echo/v4"

	"vera-app/backend/apicontract"
	"vera-app/backend/store"
)

func (s *Server) closeQuotation(context echo.Context) error {
	id, err := strconv.ParseInt(context.Param("id"), 10, 64)
	if err != nil || id < 1 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid quotation id"})
	}
	var request apicontract.QuotationCloseRequest
	if err := context.Bind(&request); err != nil {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid request body"})
	}
	reason := strings.TrimSpace(request.Reason)
	if reason == "" {
		return quotationClosureError(context, store.ErrQuotationCloseReasonRequired)
	}
	if utf8.RuneCountInString(reason) > store.MaxQuotationCloseReasonLength {
		return quotationClosureError(context, store.ErrQuotationCloseReasonTooLong)
	}
	if _, err := s.database.CloseQuotation(
		context.Request().Context(), id, reason, requestUser(context).ID); err != nil {
		return quotationClosureError(context, err)
	}
	return s.quotationAfterClosure(context, id)
}

func (s *Server) reopenQuotation(context echo.Context) error {
	id, err := strconv.ParseInt(context.Param("id"), 10, 64)
	if err != nil || id < 1 {
		return context.JSON(http.StatusBadRequest, map[string]string{"error": "invalid quotation id"})
	}
	if _, err := s.database.ReopenQuotation(
		context.Request().Context(), id, requestUser(context).ID); err != nil {
		return quotationClosureError(context, err)
	}
	return s.quotationAfterClosure(context, id)
}

func (s *Server) quotationAfterClosure(context echo.Context, id int64) error {
	record, err := s.database.GetQuotation(context.Request().Context(), id, nil)
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{
			"error": "read the quotation after closing it",
		})
	}
	return context.JSON(http.StatusOK, mapDetail(record, record.HasDocument))
}

func quotationClosureError(context echo.Context, err error) error {
	switch {
	case errors.Is(err, store.ErrPOSourceNotFound):
		return context.JSON(http.StatusNotFound, map[string]string{
			"error": "quotation not found",
			"code":  "quotation_not_found",
		})
	case errors.Is(err, store.ErrQuotationCloseForbidden):
		return context.JSON(http.StatusForbidden, map[string]string{
			"error": err.Error(),
			"code":  "quotation_close_forbidden",
		})
	case errors.Is(err, store.ErrQuotationCloseReasonRequired):
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{
			"error": "closing a quotation needs a reason",
			"code":  "quotation_close_reason_required",
		})
	case errors.Is(err, store.ErrQuotationCloseReasonTooLong):
		return context.JSON(http.StatusUnprocessableEntity, map[string]string{
			"error": err.Error(),
			"code":  "quotation_close_reason_too_long",
		})
	case errors.Is(err, store.ErrQuotationClosed):
		return context.JSON(http.StatusConflict, map[string]string{
			"error": err.Error(),
			"code":  "quotation_closed",
		})
	case errors.Is(err, store.ErrQuotationAlreadyClosed):
		return context.JSON(http.StatusConflict, map[string]string{
			"error": err.Error(),
			"code":  "quotation_already_closed",
		})
	case errors.Is(err, store.ErrQuotationNotClosed):
		return context.JSON(http.StatusConflict, map[string]string{
			"error": err.Error(),
			"code":  "quotation_not_closed",
		})
	default:
		return context.JSON(http.StatusInternalServerError, map[string]string{
			"error": "the quotation closure could not be saved",
		})
	}
}

func optionalRFC3339(value *time.Time) *string {
	if value == nil {
		return nil
	}
	formatted := value.Format(time.RFC3339)
	return &formatted
}

func optionalDate(value *time.Time) *string {
	if value == nil {
		return nil
	}
	formatted := value.Format("2006-01-02")
	return &formatted
}
