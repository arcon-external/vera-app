package api

import (
	"errors"
	"net/http"
	"time"

	"github.com/labstack/echo/v4"

	"vera-app/backend/apicontract"
	"vera-app/backend/store"
)

// getHomeSummary serves the staff home month card (issue #741 phase 2). It is
// deliberately requireSession-only and carries no admin report figure: its
// fields are the month's quotation counts and IDR quoted amount, the daily
// revision counts, and the saved purchase orders received in the month.
func (s *Server) getHomeSummary(context echo.Context) error {
	month := ""
	if values, present := context.QueryParams()["month"]; present {
		if len(values) != 1 || values[0] == "" {
			return invalidHomeMonth(context)
		}
		month = values[0]
	}
	now := time.Now()
	if _, _, err := store.ParseHomeMonth(month, now); err != nil {
		return invalidHomeMonth(context)
	}
	requestContext, err := s.organizationContext(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "resolve organization"})
	}
	summary, err := s.database.GetHomeSummary(requestContext, month, now)
	if errors.Is(err, store.ErrHomeMonthInvalid) {
		return invalidHomeMonth(context)
	}
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "read home summary"})
	}
	return context.JSON(http.StatusOK, apicontract.HomeSummaryResponse{
		Month:                  summary.Month,
		AsOf:                   summary.AsOf.Format(time.RFC3339),
		Currency:               summary.Currency,
		QuotationsIssued:       summary.QuotationsIssued,
		QuotationsRevised:      summary.QuotationsRevised,
		QuotedAmountMinor:      summary.QuotedAmountMinor,
		QuotationsPerDay:       summary.QuotationsPerDay,
		PurchaseOrdersReceived: summary.PurchaseOrdersReceived,
	})
}

func invalidHomeMonth(context echo.Context) error {
	return context.JSON(http.StatusBadRequest, map[string]string{
		"error": "month must be YYYY-MM",
		"code":  "invalid_month",
	})
}
