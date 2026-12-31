package api

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/labstack/echo/v4"

	"vera-app/backend/apicontract"
	"vera-app/backend/currency"
	"vera-app/backend/poreport"
)

const (
	reportErrorInvalid          = "report_invalid"
	reportErrorRangeTooLarge    = "report_range_too_large"
	reportErrorValueOutOfRange  = "report_value_out_of_range"
	reportErrorMonthSummary     = "report_month_summary_failed"
	reportErrorLegacyAdjustment = "legacy_order_adjustment"
)

func (s *Server) getPurchaseOrderReport(context echo.Context) error {
	requestContext, err := s.organizationContext(context.Request().Context())
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "resolve organization"})
	}
	profile, err := s.database.GetCompanyProfile(requestContext)
	if err != nil {
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "read company profile"})
	}

	raw := poreport.Query{
		From:     context.QueryParam("from"),
		To:       context.QueryParam("to"),
		Bucket:   context.QueryParam("bucket"),
		Category: context.QueryParam("category"),
		Currency: context.QueryParam("currency"),
	}
	if strings.TrimSpace(raw.Currency) == "" {
		raw.Currency = profile.Currency
	}
	query, err := poreport.NormalizeQuery(raw)
	if err != nil {
		if errors.Is(err, poreport.ErrRangeTooLarge) {
			return reportError(context, http.StatusUnprocessableEntity, reportErrorRangeTooLarge, err)
		}
		return reportError(context, http.StatusBadRequest, reportErrorInvalid, err)
	}
	info, ok := currency.Lookup(query.Currency)
	if !ok {
		return context.JSON(http.StatusBadRequest, map[string]string{
			"error": "currency " + query.Currency + " is not in the supported catalogue",
			"code":  reportErrorInvalid,
		})
	}
	query.Currency = info.Code

	now := time.Now()
	snapshot, err := s.database.ReportPurchaseOrders(requestContext, query, now)
	if err != nil {
		if errors.Is(err, poreport.ErrValueOutOfRange) {
			return reportError(context, http.StatusUnprocessableEntity, reportErrorValueOutOfRange, err)
		}
		if errors.Is(err, poreport.ErrRangeTooLarge) {
			return reportError(context, http.StatusUnprocessableEntity, reportErrorRangeTooLarge, err)
		}
		if errors.Is(err, poreport.ErrInvalid) {
			return reportError(context, http.StatusBadRequest, reportErrorInvalid, err)
		}
		return context.JSON(http.StatusInternalServerError, map[string]string{"error": "read purchase order report"})
	}

	notes := make([]poreport.Note, 0, 1)
	if snapshot.LegacyAdjustmentPoCount > 0 {
		notes = append(notes, poreport.Note{
			Code: reportErrorLegacyAdjustment,
			Text: "Some purchase orders in this range carry a retired whole-order discount or adjustment. " +
				"The amount includes it, but it is not supplier cost and no margin is inferred from it; " +
				"the uncosted figure is the part of the amount without a resolved source cost.",
		})
	}
	var projection poreport.Projection
	if snapshot.HistoryOutOfRange {
		reason := poreport.ReasonValueOutOfRange
		if snapshot.Totals.PoCount == 0 {
			reason = poreport.ReasonNoDataInRange
		}
		projection = poreport.UnavailableProjection(reason, snapshot.HistoryBasis)
	} else {
		projection = poreport.Project(
			snapshot.History, query, snapshot.AsOf, snapshot.Totals.PoCount)
	}
	currentProjection := poreport.ProjectCurrent(
		snapshot.History,
		snapshot.Daily,
		query,
		snapshot.AsOf,
		snapshot.HistoryOutOfRange,
		snapshot.DailyOutOfRange,
	)
	monthSummary, err := poreport.BuildMonthSummary(
		snapshot.Periods,
		snapshot.Daily,
		currentProjection,
		query,
		snapshot.AsOf,
		snapshot.DailyOutOfRange,
	)
	if err != nil {
		return reportMonthSummaryError(context, err)
	}
	report := poreport.Report{
		GeneratedAt: now.UTC().Format(time.RFC3339),
		AsOf:        snapshot.AsOf.Format(time.DateOnly),
		Filter:      query,
		Company: poreport.Company{
			Name:    profile.LegalName,
			Address: profile.Address,
		},
		Population: poreport.Population{
			AvailableCurrencies:           snapshot.AvailableCurrencies,
			HasUnassigned:                 snapshot.HasUnassigned,
			SourceMissingPoCount:          snapshot.SourceMissingPoCount,
			UnallocatedPoCount:            snapshot.UnallocatedPoCount,
			LegacyFallbackPoCount:         snapshot.LegacyFallbackPoCount,
			ExpiredUnclosedQuotationCount: snapshot.ExpiredUnclosedQuotationCount,
		},
		Totals:            snapshot.Totals,
		Pipeline:          snapshot.Pipeline,
		Variance:          snapshot.Variance,
		Periods:           snapshot.Periods,
		Categories:        snapshot.Categories,
		CategorySeries:    snapshot.CategorySeries,
		Projection:        projection,
		CurrentProjection: currentProjection,
		MonthSummary:      monthSummary,
		Notes:             notes,
	}
	return context.JSON(http.StatusOK, apicontract.PurchaseOrderReport(report))
}

func reportError(context echo.Context, status int, code string, err error) error {
	return context.JSON(status, map[string]string{
		"error": err.Error(),
		"code":  code,
	})
}

func reportMonthSummaryError(context echo.Context, err error) error {
	if errors.Is(err, poreport.ErrValueOutOfRange) {
		return reportError(context, http.StatusUnprocessableEntity, reportErrorValueOutOfRange, err)
	}
	return reportError(context, http.StatusInternalServerError, reportErrorMonthSummary, err)
}
